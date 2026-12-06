"""Display and measurement helpers adapted from Astra's offline probes."""

from pathlib import Path
import struct

import colour
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
import tifffile

from hdr_finisher.color import acescg_to_linear_srgb
from hdr_finisher.denoise_clean_split import CHROMA, LUMA
from hdr_finisher.dng_color import D50_XYZ, D60_XYZ, XYZ_D60_TO_ACESCG


INNER = np.s_[32:-32, 32:-32]
CAT02 = np.array([[.7328, .4296, -.1624], [-.7036, 1.6975, .0061], [.003, .0136, .9834]])
GLYPH = ImageFont.load_default(size=16)


class Reference:
    def __init__(self, path):
        self.image = tifffile.memmap(path, mode="r")
        with Image.open(path) as image:
            icc = image.info["icc_profile"]
        tags = {}
        for i in range(struct.unpack_from(">I", icc, 128)[0]):
            signature, offset, length = struct.unpack_from(">4sII", icc, 132 + 12 * i)
            tags[signature] = icc[offset:offset + length]
        trc = tags[b"rTRC"]
        assert trc == tags[b"gTRC"] == tags[b"bTRC"]
        assert trc[:4] == b"para" and struct.unpack_from(">H", trc, 8)[0] == 3
        self.g, self.a, self.b, self.c, self.d = np.asarray(struct.unpack_from(">5i", trc, 12)) / 65536
        pcs = np.array([struct.unpack_from(">iii", tags[t], 8) for t in (b"rXYZ", b"gXYZ", b"bXYZ")]).T / 65536
        adaptation = np.linalg.inv(CAT02) @ np.diag((CAT02 @ D60_XYZ) / (CAT02 @ D50_XYZ)) @ CAT02
        self.matrix = (XYZ_D60_TO_ACESCG @ adaptation @ pcs).astype(np.float32)

    def read(self, x, y, width, height):
        data = self.image[y:y + height, x:x + width].astype(np.float32) / 65535
        if data.shape != (height, width, 3):
            raise ValueError("The requested reference crop falls outside the image")
        return np.where(data >= self.d, (self.a * data + self.b)**self.g, self.c * data) @ self.matrix.T


def blur(values, sigma):
    return cv2.GaussianBlur(values, (0, 0), sigma)


def rms(values):
    return float(np.sqrt(np.mean(np.square(values, dtype=np.float64))))


def noise_metrics(rgb):
    y, c = rgb @ LUMA, rgb @ CHROMA.T
    hp = (y - blur(y, 3))[INNER]
    wave = median_wavelength((y - blur(y, 14))[INNER])
    mid = blur(c, 3)
    return dict(mean_y=float(y[INNER].mean()), fine_luma=rms(hp),
                luma_p01_p99=[float(v) for v in np.percentile(hp, [1, 99])],
                fine_colour=rms((c - mid)[INNER]), broad_colour=rms((mid - blur(c, 18))[INNER]),
                wavelength_px=wave, signed_fraction=float(np.mean(y[INNER] < 0)))


def median_wavelength(residual):
    h, w = residual.shape
    window = np.hanning(h)[:, None] * np.hanning(w)[None, :]
    power = np.abs(np.fft.rfft2(window * residual))**2
    power[:, 1:-1] *= 2
    frequency = np.hypot(np.fft.fftfreq(h)[:, None], np.fft.rfftfreq(w)[None, :])
    mask = (frequency >= 1 / 48) & (frequency <= .5)
    order = np.argsort(frequency[mask])
    integrated = np.cumsum(power[mask][order])
    if integrated[-1] <= 0:
        return None
    return float(1 / frequency[mask][order][np.searchsorted(integrated, integrated[-1] * .5)])


def gradients(rgb):
    y = blur(rgb @ LUMA, 1)
    return np.stack((cv2.Sobel(y, -1, 1, 0), cv2.Sobel(y, -1, 0, 1)), axis=-1)[INNER]


def detail_metrics(ref, baseline, variants):
    # Astra's detail_probe.py projection onto the top 10% of XD3 edges.
    anchor = gradients(ref)
    edge_power = np.sum(anchor**2, axis=-1)
    mask = edge_power >= np.percentile(edge_power, 90)
    direction = anchor[mask]
    denominator = np.sum(gradients(baseline)[mask] * direction, dtype=np.float64)
    return {key: float(np.sum(gradients(v)[mask] * direction, dtype=np.float64) / denominator)
            for key, v in variants.items()}


def sdr_linear(rgb, ev):
    return np.clip(acescg_to_linear_srgb(rgb) * np.float32(2**ev), 0, 1)


def pixel_bytes(rgb, ev):
    linear = sdr_linear(rgb, ev)
    encoded = np.where(linear <= .0031308, 12.92 * linear, 1.055 * linear**(1 / 2.4) - .055)
    return np.rint(255 * encoded).astype(np.uint8)


def skin_metrics(baseline, variants, ev):
    def lab(rgb):
        return colour.XYZ_to_Lab(colour.RGB_to_XYZ(sdr_linear(blur(rgb, 3)[INNER], ev),
                                                   colour.RGB_COLOURSPACES["sRGB"]))
    lab0 = lab(baseline)
    results = {}
    for key, frame in variants.items():
        difference = colour.difference.delta_E_CIE2000(lab0, lab(frame))
        results[key] = [float(np.mean(difference)), float(np.percentile(difference, 95))]
    return results


def point_metrics(source, baseline, variants):
    # Freeze source-defined connected bright objects and compare the top of each
    # against current delivery. Set a relative floor for sub-white light points.
    source_y = source @ LUMA
    source_max = float(source_y.max())
    mask = source_y >= min(1., source_max * .7)
    _, labels, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8)
    cores = []
    for label, (x, y, w, h, _) in enumerate(stats[1:], 1):
        region = np.s_[y:y+h, x:x+w]
        local = np.where(labels[region] == label, source_y[region], -np.inf)
        iy, ix = np.unravel_index(local.argmax(), local.shape)
        if 2 <= y+iy < source_y.shape[0] - 2 and 2 <= x+ix < source_y.shape[1] - 2:
            cores.append((float(local[iy, ix]), y+iy, x+ix))
    cores = sorted(cores, reverse=True)[:12]
    if not cores:
        raise ValueError("No bright point cores in the designated crop")
    baseline_y = baseline @ LUMA
    report = {}
    for key, frame in variants.items():
        current_y = frame @ LUMA
        shifts = []
        for _, y, x in cores:
            region = np.s_[y-1:y+2, x-1:x+2]
            shifts.append(float(current_y[region].max() / baseline_y[region].max() - 1))
        report[key] = dict(max_y=float(current_y.max()), y_over_one=int((current_y > 1).sum()),
                           worst_core_pct=100 * min(shifts), n_cores=len(cores), n_dimmed_over_2_pct=sum(v < -.02 for v in shifts))
    return report


def make_sheet(destination, panels, header, *, zoom=1):
    panels = [(label, Image.fromarray(pixels)) for label, pixels in panels]
    if zoom != 1:
        panels = [(label, img.resize((round(img.width * zoom), round(img.height * zoom)),
                                     Image.Resampling.NEAREST)) for label, img in panels]
    width, height = panels[0][1].size
    cols = min(3, len(panels))
    gutter, title_h, row_h = 12, 44, height + 40
    rows = (len(panels) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * (width + gutter) + gutter, title_h + rows * row_h), "#202225")
    draw = ImageDraw.Draw(sheet)
    path = Path(destination)
    column_dir = path.parent / "columns" / path.stem
    column_dir.mkdir(parents=True, exist_ok=True)
    draw.text((gutter, 13), header, fill="white", font=GLYPH)
    for i, (label, image) in enumerate(panels):
        x = gutter + (i % cols) * (width + gutter)
        y = title_h + (i // cols) * row_h
        draw.text((x, y), label, fill="white", font=GLYPH)
        sheet.paste(image, (x, y + 24))
        image.save(column_dir / f"{label}.png")
    sheet.save(path)
