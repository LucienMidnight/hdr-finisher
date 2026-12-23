"""Whole-sensor preparation for the bounded high-ISO WebGPU recipe."""

from concurrent.futures import ThreadPoolExecutor
from functools import cached_property
from pathlib import Path
import struct
from time import perf_counter

import cv2
import numpy as np

from . import denoise_adaptive as wave, denoise_clean_split as split, raw_import
from .denoise_bayer import BayerSourceUnavailable, prepare_bayer_sensor, read_unfiltered_bayer
from .raw_pixel_cleanup import source_stamp


def delivery_refusal(frame, adjustments):
    """Deep Clean cannot be substituted by a developed-RGB denoiser."""
    owner = getattr(frame, "delivery_owner", frame)
    metadata = getattr(owner, "metadata", {})
    if not metadata.get("raw_development", {}).get("signed_sensor_samples") or metadata.get("dng_input"):
        return "Deep Clean needs an ordinary Bayer RAW."
    if any(edge % 2 for edge in owner.image.shape[:2]):
        return "Deep Clean needs complete Bayer cells at the sensor edges."
    highlights = owner.raw_import_settings.highlight_reconstruction
    if highlights.enabled and highlights.method == "edge_colour_v1":
        return "Deep Clean is unavailable with Edge Colour highlight reconstruction."
    if getattr(owner, "repairs", None):
        return "Deep Clean is unavailable with retouch repairs."
    if (getattr(owner, "sdr_reference_image", None) is not None
            and adjustments.sdr.use_authored_base and not adjustments.sdr.linked_to_hdr):
        return "Deep Clean needs sensor data, not an authored SDR image."
    try:
        current_raw_file(owner)
    except BayerSourceUnavailable as error:
        return str(error)
    return None


def preview_source_header(source, owner):
    """One Bayer wire format and one Lensfun calibration for Grade and delivery."""
    from .import_defaults import RAW_CALIBRATION_EV
    from .library_gpu_raw import _lens_grid, frame as pack_frame

    packed_width, packed_height = source.frame
    width, height = 2 * packed_width, 2 * packed_height
    if source.flip in (5, 6):
        width, height = height, width
    metadata = owner.metadata
    recorded_ev = metadata.get("raw_start_brightness", {}).get("recorded_brightness_ev", 0.)
    header = {"width": width, "height": height, "frame": source.frame, "flip": source.flip,
              "calibration": source.sensor_calibration, "hasRows": source.has_rows,
              "gain": float(2 ** (RAW_CALIBRATION_EV + recorded_ev)),
              "cpuMs": {"decode": source.decode_ms}}
    values = b""
    if metadata.get("lens_correction", {}).get("applied"):
        lens = _lens_grid(metadata.get("raw_exif", {}), width, height, 0, owner.raw_import_settings.lens)
        if lens is not None:
            header["lens"], values = lens
    return pack_frame(header, values)


def write_delivery_source(owner, destination, cancelled):
    """Publish the same packed Bayer stream as Grade without holding a float mosaic."""
    from .library_gpu_raw import frame as pack_frame

    path, _ = current_raw_file(owner)
    source = HighIsoBayerSource(path, owner.raw_import_settings, cancelled=cancelled,
                                raw_exif=owner.metadata.get("raw_exif"))
    with destination.open("wb") as output:
        output.write(preview_source_header(source, owner))
        for band in source.packed_bands():
            if cancelled():
                raise InterruptedError("Deep Clean delivery cancelled.")
            output.write(band)
        if source.has_rows:
            output.write(source.rows[:source.frame[1]].astype("<f4", copy=False).tobytes())
            output.write(struct.pack("<d", source.row_fit_ms))
        model = source.fit_scene(cancelled)
        current_raw_file(owner)
        output.write(pack_frame({"model": model, "modelMs": source.model_fit_ms}))


def coarse_band_sigmas(model):
    """Opponent-channel noise amplitudes on the half/quarter wavelet lattice."""
    return (np.asarray(model.band_sigmas, dtype=np.float32)[1:, 2:5].T
            * np.asarray(split.BAND_SIGMA_RATIO[2:], dtype=np.float32)[:, None])


def current_raw_file(session):
    """Bind every new RAW read to the file that Grade originally decoded."""
    path = Path(session.source_path)
    stamp = source_stamp(path)
    if stamp is None:
        raise BayerSourceUnavailable("The Deep Clean RAW source is unavailable.")
    decoded = session.source_decode
    if decoded is None or stamp != decoded.stat_key:
        raise BayerSourceUnavailable("The source photo has changed. Reopen the original photo before using Deep Clean.")
    return path, stamp


def smooth(profile, sigma):
    width = int(8 * sigma + 1) | 1
    return cv2.GaussianBlur(profile[None, :], (width, 1), sigmaX=sigma).ravel()


def row_curve(totals, counts):
    valid = np.flatnonzero(counts >= 48)
    if not valid.size:
        return np.zeros_like(totals)
    curve = np.interp(np.arange(totals.size), valid, totals[valid] / counts[valid])
    return curve - smooth(curve, 14)


def _row_evidence(plane, heldout_columns, cancelled, *, first=0, stop=None):
    def check():
        if cancelled and cancelled():
            raise InterruptedError("High-ISO row fitting cancelled")

    check()
    slow = cv2.GaussianBlur(plane, (0, 0), 8.)
    check()
    prediction = cv2.GaussianBlur(plane, (1, 49), sigmaX=0, sigmaY=8.)
    height, width = plane.shape
    x = np.arange(width)
    train = np.ones(x.shape, dtype=bool)
    if heldout_columns is not None:
        left, right = heldout_columns
        train = (x < left - 16) | (x >= right + 16)
    banks = (x // 128) % 2
    bank_masks = [train & (banks == bank) for bank in (0, 1)]
    stop = height if stop is None else stop
    counts = np.empty((2, stop-first), dtype=np.int64)
    sums = np.empty((2, stop-first), dtype=np.float64)
    # Vote only on the requested rows, retaining one adjacent blurred row
    # for the gradient. Sum full contiguous rows including masked zeros.
    for y in range(first, stop, 64):
        check()
        bottom = min(stop, y + 64)
        top = max(0, y - 1)
        dy = np.gradient(slow[top:min(height, bottom + 1)], axis=0)[y-top:bottom-top]
        rows = slow[y:bottom]
        dx = np.gradient(rows, axis=1)
        positive = np.maximum(rows, 0)
        flat = (np.hypot(dy, dx) < 1.7 + positive * .012) & (rows >= -100) & (rows < 500)
        cap = 120 + 2 * np.sqrt(positive)
        residual = np.clip(plane[y:bottom] - prediction[y:bottom], -cap, cap)
        for bank, train_mask in enumerate(bank_masks):
            mask = flat & train_mask[None, :]
            counts[bank, y-first:bottom-first] = mask.sum(axis=1)
            sums[bank, y-first:bottom-first] = (residual * mask).sum(axis=1, dtype=np.float64)
    return counts, sums


def _sensor_row_evidence(phase, black, holdout, cancelled):
    # Grade uploads the Bayer texture while fitting the Sony row offsets.
    # Keep the full row width and original float promotion, but never hold
    # two full-size float blurs per worker alongside the upload. The sigma-8
    # blur reads 32 rows on each side, the gradient one more. This also
    # covers the 24-row prediction radius. Only real edges use reflection.
    height = phase.shape[0]
    counts = np.empty((2, height), dtype=np.int64)
    sums = np.empty((2, height), dtype=np.float64)
    step, border = 512, 33
    for y in range(0, height, step):
        if cancelled and cancelled():
            raise InterruptedError("High-ISO row fitting cancelled")
        end = min(height, y + step)
        top = max(0, y - border)
        plane = phase[top:end + border].astype(np.float32) - black
        counts[:, y:end], sums[:, y:end] = _row_evidence(
            plane, holdout, cancelled, first=y-top, stop=end-top)
    return counts, sums


def estimate_rows(plane, heldout_columns=None, *, cancelled=None):
    """Estimate signed-DN offsets for one Bayer phase from flat working samples."""
    return _row_offsets(*_row_evidence(plane, heldout_columns, cancelled))


def _row_offsets(counts, sums):
    support = counts.min(axis=0)
    reliable = support >= 48
    reliable[:20] = reliable[-20:] = False
    offsets = np.zeros(support.size, np.float32)
    if reliable.sum() < 20:
        return offsets, {"reliable_rows": int(reliable.sum()), "gain": 0.}

    a, b = (row_curve(s, n)[reliable] for s, n in zip(sums, counts, strict=True))
    pooled = row_curve(sums.sum(axis=0), counts.sum(axis=0))
    power = np.mean(pooled[reliable] ** 2)
    cross_power = np.mean(a * b)
    corr = float(np.corrcoef(a, b)[0, 1]) if a.std() and b.std() else 0.
    gain = float(np.clip(cross_power / max(power, 1e-8), 0, 1)) if corr > .15 else 0.
    offsets[:] = np.clip(support / 128., 0, 1) * gain * pooled
    return offsets, {"reliable_rows": int(reliable.sum()), "split_correlation": corr, "gain": gain}


class HighIsoBayerSource:
    """One cleaned photo and calibration, with bounded packed reads.

    Coordinates are absolute in the unrotated sensor with a trailing incomplete
    2×2 cell omitted. Apply orientation, lens remap and RAW calibration after
    Deep Clean processing.
    """
    def __init__(self, path, settings, *, cancelled=None, row_holdout=None, raw_exif=None, defer_rows=False):
        started = perf_counter()
        if raw_exif is None:
            raw_exif, _ = raw_import._read_raw_exif(path)
        self.has_rows = (raw_exif.get("camera_maker") or "").casefold() == "sony"
        self.rows = None
        self._row_input = None

        def observe_original(sensor, camera, fit):
            colours = camera.raw_channel_to_rgb[camera.raw_pattern].ravel()
            black = camera.raw_black_level[camera.raw_pattern].ravel()
            self.black = np.asarray(black, np.float32)
            spans = fit["spans"]
            noise = np.asarray([[phase["a"] * span, phase["b"] * span**2]
                                for phase, span in zip(fit["noise"], spans, strict=True)],
                               dtype=np.float32)
            gain = camera.as_shot_wb / (camera.white_level - camera.black_level)
            transform = camera.camera_to_acescg * gain
            project = (wave.ACESCG_LUMINANCE @ transform)[colours] / np.bincount(colours, minlength=3)[colours]
            neutral = np.linalg.solve(transform, np.ones(3))[colours]
            self.noise = noise
            self.project = project.astype(np.float32)
            self.neutral = (neutral / (project @ neutral)).astype(np.float32)
            if self.has_rows:
                if defer_rows:
                    # Cleanup mutates LibRaw's mosaic in place. Keep only an
                    # untreated uint16 copy until the upload's row fit ends.
                    self._row_input = sensor.copy(), black, row_holdout
                else:
                    self._fit_rows(sensor, black, row_holdout, cancelled)

        self.row_fit_ms = 0.
        self.row_fits = []
        self.sensor, self.profile, self.flip = prepare_bayer_sensor(
            path, settings, cancelled=cancelled, observe_original=observe_original)
        self.frame = self.sensor.shape[1]//2, self.sensor.shape[0]//2
        self.decode_ms = (perf_counter()-started)*1000 - self.row_fit_ms
        profile = self.profile
        noise = self.noise
        luma = wave.ACESCG_LUMINANCE.tolist()
        self.sensor_calibration = {
            "cfa": profile.cfa.ravel().tolist(), "noiseA": noise[:, 0].tolist(),
            "noiseB": noise[:, 1].tolist(), "project": self.project.tolist(), "neutral": self.neutral.tolist(),
            "lab": profile.lab.tolist(), "whiteBalance": profile.white_balance.tolist(),
            "inverseRange": profile.inverse_range.tolist(), "acescg": profile.acescg.tolist(),
            "luma": luma, "opponent": wave.OPPONENT[1:].tolist(), "varianceLuma": luma,
            "readSigmaY": float(np.sqrt(np.sum(self.project**2 * noise[:, 1]))),
        }

    def _fit_rows(self, sensor, black, holdout, cancelled, *, streaming=False):
        started = perf_counter()

        def phase(item):
            k, (dy, dx) = item
            if cancelled and cancelled():
                raise InterruptedError("High-ISO row fitting cancelled")
            if streaming:
                return _row_offsets(*_sensor_row_evidence(sensor[dy::2, dx::2], black[k], holdout, cancelled))
            # Preserve the Step 13 promotion from the integer black level.
            plane = sensor[dy::2, dx::2].astype(np.float32) - black[k]
            return estimate_rows(plane, holdout, cancelled=cancelled)

        # Independent Bayer phases may finish out of order, but their row
        # tables are joined in sensor phase order. Two phases bound scratch.
        with ThreadPoolExecutor(max_workers=2) as pool:
            offsets, reports = zip(*pool.map(phase, enumerate(np.ndindex(2, 2))), strict=True)
        self.row_fits = list(reports)
        self.rows = np.stack(offsets, axis=1)
        self.row_fit_ms = (perf_counter()-started)*1000

    def finish_rows(self, cancelled):
        if self._row_input is not None:
            original, self._row_input = self._row_input, None
            self._fit_rows(*original, cancelled, streaming=True)
        return self.rows

    def fit_scene_model(self, cancelled=None):
        started = perf_counter()
        h, w = self.sensor.shape
        if self.flip in (5, 6):
            h, w = w, h
        # Same stock signed AHD as Step 13, but only the measured windows
        # are developed. This avoids holding a full-resolution RGB picture.
        # The estimator joins independent windows in their original order.
        # Two workers overlap the window work and bound the extra scratch.
        model = wave.estimate_adaptive_model_from_windows(
            h, w, lambda *rect: read_unfiltered_bayer(self.sensor, self.profile, self.flip, *rect,
                                                      cancelled=cancelled), workers=2)
        self.model_fit_ms = (perf_counter()-started)*1000
        return model

    def fit_scene(self, cancelled=None):
        model = self.fit_scene_model(cancelled)
        return {
            "variance": [model.a, model.b, model.c],
            "bandSigma": float(np.float32(np.linalg.norm(np.array(model.band_sigmas)[1:, 0]))),
            "coarseSigma": coarse_band_sigmas(model).tolist(),
        }

    @cached_property
    def calibration(self):
        """Complete synchronous calibration for the offline source verifier."""
        return {**self.sensor_calibration, **self.fit_scene()}

    @property
    def prepared_nbytes(self):
        return self.sensor.nbytes + self.black.nbytes + self.noise.nbytes + self.project.nbytes + self.neutral.nbytes + (
            0 if self.rows is None else self.rows.nbytes)

    def packed_region(self, bounds):
        x, y, r, b = bounds
        if not (0 <= x < r <= self.frame[0] and 0 <= y < b <= self.frame[1]):
            raise ValueError("High-ISO packed region outside the sensor")
        packed = np.empty((b-y, r-x, 4), dtype=np.float32)
        for k, (dy, dx) in enumerate(np.ndindex(2, 2)):
            np.subtract(self.sensor[2*y+dy:2*b:2, 2*x+dx:2*r:2], self.black[k], out=packed[..., k])
        return packed, None if self.rows is None else self.rows[y:b]

    def packed_bands(self):
        """Pack small sequential bands without staging a second Bayer copy."""
        width, height = self.frame
        for top in range(0, height, 32):
            packed, _ = self.packed_region((0, top, width, min(top+32, height)))
            yield packed.astype("<f4", copy=False).tobytes()
