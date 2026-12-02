"""Same-pixel, fixed-view metrics used by the offline page."""
import cv2
import colour
import numpy as np

from hdr_finisher.color import acescg_to_linear_bt2020, acescg_to_linear_srgb
from hdr_finisher.denoise_grain import CHROMA, LUMA
from tools.denoise_eval import marking_page as marking
from .pyramid import gaussian


def display(rgb, lift):
    return marking.display_pixels(acescg_to_linear_srgb(rgb), lift)


def _hdr(rgb, lift):
    rgb = acescg_to_linear_bt2020(rgb) * (203 * 2**lift)
    y = np.maximum(rgb @ np.array([.2627, .6780, .0593], np.float32), 0)
    low = np.minimum(rgb.min(axis=-1), 0)
    sat = np.divide(y, y - low, out=np.ones_like(y), where=low < 0)
    rgb = np.maximum(y[..., None] + (rgb - y[..., None]) * sat[..., None], 0)
    peak = rgb.max(axis=-1)
    high = np.maximum(peak - 203, 0)
    rgb *= ((203 + 797 * high / (797 + high)) / np.maximum(peak, 203))[..., None]
    return colour.RGB_to_ICtCp(rgb, method="ITU-R BT.2100-2 PQ")


def _lab(pixels):
    return colour.XYZ_to_Lab(colour.RGB_to_XYZ(
        pixels / 255., colour.RGB_COLOURSPACES["sRGB"], apply_cctf_decoding=True
    ))


def stats(field):
    return {"mean": float(np.mean(field)), "p99": float(np.percentile(field, 99))}


def delta(current, prototype, lift):
    ref, got = display(current, lift), display(prototype, lift)
    sdr = colour.difference.delta_E_CIE2000(_lab(ref), _lab(got))
    hdr = colour.difference.delta_E_ITP(_hdr(current, lift), _hdr(prototype, lift))
    magnitude = np.minimum(255, 5 * np.abs(ref.astype(np.int16) - got).max(axis=-1)).astype(np.uint8)
    heat = cv2.cvtColor(cv2.applyColorMap(magnitude, cv2.COLORMAP_INFERNO), cv2.COLOR_BGR2RGB)
    return {"dE00": stats(sdr), "dEITP": stats(hdr)}, heat


def _rms(v):
    return float(np.sqrt(np.mean(np.square(v, dtype=np.float64))))


def grain(rgb):
    y = rgb @ LUMA
    c = rgb @ CHROMA.T
    c = c / np.maximum(gaussian(y, 2) + .005, .005)[..., None]
    fine = y - gaussian(y, 2)
    mid = gaussian(c, 8 / (2*np.pi)) - gaussian(c, 32 / (2*np.pi))
    window = np.outer(np.hanning(y.shape[0]), np.hanning(y.shape[1]))
    power = np.abs(np.fft.rfft2(fine * window))**2
    freq = np.hypot(np.fft.fftfreq(y.shape[0])[:, None], np.fft.rfftfreq(y.shape[1])[None, :])
    usable = (freq >= 1/16) & (freq <= .5)
    wavelength = power[usable].sum() / max((power[usable] * freq[usable]).sum(), 1e-30)
    return {"chroma_8_32_rms": _rms(mid), "luma_grain_rms": _rms(fine), "wavelength_px": float(wavelength)}


def safety(rgb, off):
    y, y0 = rgb @ LUMA, off @ LUMA
    c, c0 = rgb @ CHROMA.T, off @ CHROMA.T
    peak = y0 >= np.percentile(y0, 99.5)
    bg = y0 <= np.percentile(y0, 25)
    hi = np.maximum(y0 - gaussian(y0, 2), 0)
    points = (hi >= np.percentile(hi, 99.5)) & (hi > 0)
    point_flux = np.maximum(y - gaussian(y, 2), 0)[points]
    return {
        "peak_y_pct": 100 * float(y[peak].sum()) / max(float(y0[peak].sum()), 1e-20),
        "point_contrast_pct": 100 * float(point_flux.sum()) / max(float(hi[points].sum()), 1e-20),
        "colour_rms_pct": 100 * _rms(c - c.mean((0, 1))) / max(_rms(c0 - c0.mean((0, 1))), 1e-20),
        "low_y_chroma_change": _rms((c - c0)[bg]),
        "new_negative": int(np.count_nonzero((off >= 0) & (rgb < 0))),
    }


def strongest_edge(image, rect, *, point=False):
    """Pick an explainable high-contrast crop inside a human-labelled area."""
    x, y, r, b = rect
    rgb = image[y:b, x:r]
    luma = rgb @ LUMA
    if point:
        signal = luma - gaussian(luma, 2)
    else:
        signal = np.abs(cv2.Sobel(luma, -1, 1, 0)) + np.abs(cv2.Sobel(luma, -1, 0, 1))
    top, left = np.unravel_index(np.argmax(signal), signal.shape)
    return x + int(left), y + int(top)
