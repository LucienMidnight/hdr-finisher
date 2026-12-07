"""Measure native edge profiles, shadow regressions and the reference speck."""

import cv2
import numpy as np

from stages import BASE, DXO, LUMA, OPP, step10


# Short strokes on the two inner turns of the registered blue S. A ±12 px
# profile avoids the opposite rim. Coordinates are crop-local (x, y).
RIMS = {"inner-left": ((201, 217), (198, 230)),
        "inner-right": ((300, 248), (332, 245))}
OFFSETS = np.arange(-12, 13, dtype=np.float32)
SHADOW_CSR_REL = .05
SHADOW_FINE_REL = .05
SHADOW_CDF_PP = .05
EDGE_WIDTH_PX = 1.


def rim_profile(lab, endpoints):
    start, end = np.array(endpoints, np.float32)
    tangent = end-start
    length = np.linalg.norm(tangent)
    normal = np.array([-tangent[1], tangent[0]], np.float32)/length
    points = np.linspace(start, end, round(float(length)))
    grid = points[:, None, :] + OFFSETS[None, :, None]*normal
    return cv2.remap(lab, grid[..., 0], grid[..., 1], cv2.INTER_LINEAR)


def excursion(lab):
    """Off-segment Lab chroma and dark undershoot, on averaged edge profiles."""
    curve = lab.mean(axis=0)
    left, right = curve[:4].mean(axis=0), curve[-4:].mean(axis=0)
    chord = right[1:]-left[1:]
    chroma = curve[:, 1:]-left[1:]
    t = np.clip(chroma @ chord / max(float(chord @ chord), 1e-9), 0, 1)
    distance = np.linalg.norm(chroma-t[:, None]*chord, axis=-1)
    interior = np.s_[4:-4]
    dark = max(0., min(left[0], right[0]) - float(np.min(curve[interior, 0])))
    colour_error = chroma - t[:, None]*chord
    cyan = max(0., -float(np.min(colour_error[interior, 0])))
    return float(np.max(distance[interior])), cyan, float(dark)


def rim_scores(pixels):
    fields = {label: step10.scores.metrics.lab(im) for label, im in pixels.items()}
    result = {}
    for name, ends in RIMS.items():
        values = {label: excursion(rim_profile(lab, ends)) for label, lab in fields.items()}
        result[name] = {"line_xy": ends, "scores": {
            label: {"peak_chroma_excursion_ab": chroma,
                    "chroma_excess_vs_xd3_ab": chroma-values[DXO][0],
                    "peak_green_excursion_astar": cyan,
                    "green_excess_vs_xd3_astar": cyan-values[DXO][1],
                    "dark_undershoot_Lstar": dark}
            for label, (chroma, cyan, dark) in values.items()}}
    return result


def shadow_guard(scores, variants):
    initial = scores[BASE]
    limits = {
        "CDF_dark_area_pct": SHADOW_CDF_PP,
        "CDF_bright_area_pct": SHADOW_CDF_PP,
        "CSR_8_40": initial["CSR_8_40"]*SHADOW_CSR_REL,
        "CSR_20_64": initial["CSR_20_64"]*SHADOW_CSR_REL,
        "flat_fine_chroma_rms_pct_of_median_Y": initial["flat_fine_chroma_rms_pct_of_median_Y"]*SHADOW_FINE_REL,
    }
    return {
        label: {field: {"rise": float(values[field]-initial[field]), "limit": float(limit),
                        "pass": bool(values[field] <= initial[field]+limit)}
                for field, limit in limits.items()}
        for label, values in scores.items() if label in variants
    }


def width_guard(traces, variants):
    result = {}
    for name, measurement in traces.items():
        spans = measurement["scores"]
        baseline = spans.get(BASE)
        if baseline is None or baseline["width_10_90_px"] is None:
            continue
        rows = {}
        for label in variants:
            row = spans.get(label)
            if row is None or row["width_10_90_px"] is None:
                rows[label] = None
                continue
            change = row["width_10_90_px"]-baseline["width_10_90_px"]
            rows[label] = {"change_px": change, "pass": abs(change) <= EDGE_WIDTH_PX}
        result[name] = rows
    return result


def face_speck(views, pixels):
    result = step10.scores.face_speck(pixels)
    x, y = result["centre_xy"]
    for label, rgb in views.items():
        sample = rgb[y, x]
        c = rgb[y-4:y+5, x-4:x+5] @ OPP.T
        yy, xx = np.mgrid[-4:5, -4:5]
        surrounding = np.median(c[(xx*xx+yy*yy >= 10) & (xx*xx+yy*yy <= 17)], axis=0)
        result["scores"][label].update({
            "centre_rgb_bytes": pixels[label][y, x].tolist(),
            "centre_luminance": float(sample @ LUMA),
            "centre_chroma_departure": float(np.linalg.norm((sample @ OPP.T)-surrounding)),
        })
    return result


def catchlight(pixels, detected):
    """Track the coloured eye reflection in a fixed crop-local window."""
    window = np.s_[54:101, 308:367]
    reference = pixels[BASE][window]
    result = {}
    for label, mask in detected.items():
        delta = np.abs(pixels[label][window].astype(np.int16)-reference)
        result[label] = {
            "speck_pixels": int(np.count_nonzero(mask[window])),
            "display_pixels_changed": int(np.count_nonzero(np.any(delta, axis=-1))),
            "max_byte_change": int(delta.max()),
        }
    return {"window_yx": [[54, 101], [308, 367]], "scores": result}
