"""Whole-sensor preparation for the bounded high-ISO WebGPU recipe."""

from pathlib import Path
from time import perf_counter

import cv2
import numpy as np

from . import denoise_adaptive as wave, raw_import
from .denoise_micro_grain import MicroSourceUnavailable, prepare_bayer_sensor, read_unfiltered_bayer
from .raw_pixel_cleanup import source_stamp


def current_raw_file(session):
    """Bind every new RAW read to the file that Grade originally decoded."""
    path = Path(session.source_path)
    stamp = source_stamp(path)
    if stamp is None:
        raise MicroSourceUnavailable("The High ISO RAW source is unavailable.")
    decoded = session.source_decode
    if decoded is None or stamp != decoded.stat_key:
        raise MicroSourceUnavailable("The source photo has changed. Reopen the original photo before using High ISO.")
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


def estimate_rows(plane, heldout_columns=None):
    """Estimate signed-DN offsets for one Bayer phase from flat working samples."""
    slow = cv2.GaussianBlur(plane, (0, 0), 8.)
    dy, dx = np.gradient(slow)
    positive = np.maximum(slow, 0)
    flat = (np.hypot(dy, dx) < 1.7 + positive * .012) & (slow >= -100) & (slow < 500)
    prediction = cv2.GaussianBlur(plane, (1, 49), sigmaX=0, sigmaY=8.)
    cap = 120 + 2 * np.sqrt(positive)
    residual = np.clip(plane - prediction, -cap, cap)
    x = np.arange(plane.shape[1])
    train = np.ones(x.shape, dtype=bool)
    if heldout_columns is not None:
        left, right = heldout_columns
        train = (x < left - 16) | (x >= right + 16)
    banks = (x // 128) % 2
    masks = [flat & (train & (banks == bank))[None, :] for bank in (0, 1)]
    counts = np.array([mask.sum(axis=1) for mask in masks])
    sums = np.array([(residual * mask).sum(axis=1, dtype=np.float64) for mask in masks])
    support = counts.min(axis=0)
    reliable = support >= 48
    reliable[:20] = reliable[-20:] = False
    offsets = np.zeros(plane.shape[0], np.float32)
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
    high-ISO processing, just as for Fine Grain.
    """
    def __init__(self, path, settings, *, cancelled=None, row_holdout=None, raw_exif=None):
        started = perf_counter()
        if raw_exif is None:
            raw_exif, _ = raw_import._read_raw_exif(path)
        sony = (raw_exif.get("camera_maker") or "").casefold() == "sony"
        self.rows = None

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
            if sony:
                start = perf_counter()
                offsets = []
                self.row_fits = []
                for k, (dy, dx) in enumerate(np.ndindex(2, 2)):
                    if cancelled and cancelled():
                        raise InterruptedError("High-ISO row fitting cancelled")
                    # Preserve the Step 13 fit's NumPy promotion from the
                    # integer black level. It uses a float64 train plane.
                    plane = sensor[dy::2, dx::2].astype(np.float32) - black[k]
                    offset, report = estimate_rows(plane, row_holdout)
                    offsets.append(offset)
                    self.row_fits.append(report)
                self.rows = np.stack(offsets, axis=1)
                self.row_fit_ms = (perf_counter()-start)*1000

        self.row_fit_ms = 0.
        self.row_fits = []
        self.sensor, profile, self.flip = prepare_bayer_sensor(
            path, settings, cancelled=cancelled, observe_original=observe_original)
        self.frame = self.sensor.shape[1]//2, self.sensor.shape[0]//2
        self.decode_ms = (perf_counter()-started)*1000 - self.row_fit_ms
        started = perf_counter()
        h, w = self.sensor.shape
        if self.flip in (5, 6):
            h, w = w, h
        noise = self.noise
        # Same stock signed AHD as Step 13, but only the measured windows
        # are developed. This avoids holding a full-resolution RGB picture.
        model = wave.estimate_adaptive_model_from_windows(
            h, w, lambda *rect: read_unfiltered_bayer(self.sensor, profile, self.flip, *rect,
                                                      cancelled=cancelled), workers=1)
        luma = wave.ACESCG_LUMINANCE.tolist()
        self.calibration = {
            "cfa": profile.cfa.ravel().tolist(), "noiseA": noise[:, 0].tolist(),
            "noiseB": noise[:, 1].tolist(), "project": self.project.tolist(), "neutral": self.neutral.tolist(),
            "lab": profile.lab.tolist(), "whiteBalance": profile.white_balance.tolist(),
            "inverseRange": profile.inverse_range.tolist(), "acescg": profile.acescg.tolist(),
            "luma": luma, "opponent": wave.OPPONENT[1:].tolist(), "varianceLuma": luma,
            "variance": [model.a, model.b, model.c],
            "bandSigma": float(np.float32(np.linalg.norm(np.array(model.band_sigmas)[1:, 0]))),
            "readSigmaY": float(np.sqrt(np.sum(self.project**2 * noise[:, 1]))),
        }
        self.model_fit_ms = (perf_counter()-started)*1000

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

    def stream(self, prefix):
        """Send small sequential bands without staging a second whole sensor."""
        yield prefix
        if self.rows is not None:
            yield self.rows.astype("<f4", copy=False).tobytes()
        width, height = self.frame
        for top in range(0, height, 32):
            packed, _ = self.packed_region((0, top, width, min(top+32, height)))
            yield packed.astype("<f4", copy=False).tobytes()
