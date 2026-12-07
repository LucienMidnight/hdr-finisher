"""Estimate Sony Bayer row offsets using disjoint strips and a withheld crop."""

import cv2
import numpy as np


from hdr_finisher.denoise_high_iso import estimate_rows as estimate, smooth


def highpass(profile):
    return (profile - smooth(profile, 8))[16:-16]


def measure(plane, offsets, heldout_rows, heldout_columns):
    top, bottom = heldout_rows
    left, right = heldout_columns
    ordered = np.sort(plane[top:bottom, left:right], axis=1)
    line = ordered[:, 12:-12].mean(axis=1, dtype=np.float64)
    before, after = [float(np.sqrt(np.mean(highpass(v) ** 2)))
                     for v in (line, line - offsets[top:bottom])]
    return {"before_DN": before, "after_DN": after, "reduction_pct": 100 * (1 - after / before)}


def port(sensor, black, rect):
    """Fit the original Sony exposure, independent of the later cleanup and NLM."""
    x, y, width, height = rect
    heldout_columns = x // 2, (x + width) // 2
    heldout_rows = y // 2, (y + height) // 2
    offsets, evidence = [], {}
    for k, (name, (dy, dx)) in enumerate(zip(("R", "G1", "G2", "B"), np.ndindex(2, 2), strict=True)):
        plane = sensor[dy::2, dx::2].astype(np.float32) - black[k]
        profile, fit = estimate(plane, heldout_columns)
        offsets.append(profile)
        evidence[name] = fit | measure(plane, profile, heldout_rows, heldout_columns)
    return np.stack(offsets, axis=1), evidence
