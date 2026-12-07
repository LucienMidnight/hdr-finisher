"""Estimate Sony Bayer row offsets using disjoint strips and a withheld crop."""

import cv2
import numpy as np


def smooth(profile, sigma):
    width = int(8 * sigma + 1) | 1
    return cv2.GaussianBlur(profile[None, :], (width, 1), sigmaX=sigma).ravel()


def row_curve(totals, counts):
    valid = np.flatnonzero(counts >= 48)
    if not valid.size:
        return np.zeros_like(totals)
    curve = np.interp(np.arange(totals.size), valid, totals[valid] / counts[valid])
    return curve - smooth(curve, 14)


def estimate(plane, heldout_columns):
    """Estimate signed-DN offsets for one Bayer phase from flat working samples."""
    slow = cv2.GaussianBlur(plane, (0, 0), 8.)
    dy, dx = np.gradient(slow)
    positive = np.maximum(slow, 0)
    flat = (np.hypot(dy, dx) < 1.7 + positive * .012) & (slow >= -100) & (slow < 500)
    prediction = cv2.GaussianBlur(plane, (1, 49), sigmaX=0, sigmaY=8.)
    cap = 120 + 2 * np.sqrt(positive)
    residual = np.clip(plane - prediction, -cap, cap)
    x = np.arange(plane.shape[1])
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
