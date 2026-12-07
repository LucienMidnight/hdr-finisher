"""Measure Neon's fixed railing and eye profiles on the rendered crops."""

import numpy as np


RAILING_ROWS = (150, 290)
RAILING_SLOPE = .050
POSTS = (98, 191, 291, 388, 484)
EYE_COLS = (448, 504)
EYE_BANDS = ((0, 12), (12, 24), (24, 36), (36, 48), (48, 64), (64, 80))


def aligned_profile(y, start, stop, slope):
    x = np.arange(y.shape[1], dtype=np.float64)
    mid = (start + stop)/2
    aligned = np.zeros_like(x)
    for row in range(start, stop):
        aligned += np.interp(x + (row-mid)*slope, x, y[row])
    return aligned / (stop-start)


def measure_gap(profile, start, stop):
    q = profile[start:stop+1]
    valley = int(np.argmin(q))
    left = int(np.argmax(q[:max(valley, 1)]))
    right_start = min(valley+1, len(q)-1)
    right = right_start + int(np.argmax(q[right_start:]))
    peak = float((q[left]+q[right])/2)
    low = float(q[valley])
    half = (low+peak)/2
    # Find the crossings bounding the valley, linearly interpolated.
    xl, xr = float(left), float(right)
    for j in range(valley, left, -1):
        if q[j-1] >= half >= q[j]:
            xl = j - (half-q[j])/max(q[j-1]-q[j], 1e-12)
            break
    for j in range(valley, right):
        if q[j+1] >= half >= q[j]:
            xr = j + (half-q[j])/max(q[j+1]-q[j], 1e-12)
            break
    return {"gap_fwhm_px": xr-xl, "depth_pct": 100*(peak-low)/max(peak, 1e-12),
            "post_width_px": right-left-(xr-xl), "post_pitch_px": right-left, "peak_Y": peak,
            "min_Y": low, "positions_px": [start+i for i in (left, valley, right)]}


def railing(rgb, luma):
    profile = aligned_profile(rgb @ luma, *RAILING_ROWS, RAILING_SLOPE)
    gaps = [measure_gap(profile, a, b) for a, b in zip(POSTS, POSTS[1:])]
    names = ("gap_fwhm_px", "depth_pct", "post_width_px")
    return {**{name: float(np.mean([g[name] for g in gaps])) for name in names}, "gaps": gaps}


def warmth(pixels):
    rgb = pixels[:, slice(*EYE_COLS)].astype(np.int16)
    rb = rgb[..., 0] - rgb[..., 2]
    bands = {f"y{a:02}-{b:02}": float(np.mean(rb[a:b])) for a, b in EYE_BANDS}
    return {**bands, "lid_minus_eye": bands["y00-12"] - bands["y48-64"]}
