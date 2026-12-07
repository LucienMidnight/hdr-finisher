"""Flat-patch chroma and local edge profiles for the Step 10 review."""

import numpy as np
import cv2

from run_sweep import DXO, LUMA, OPP, SHADOWS, metrics


# Fixed crop-local (x, y) line endpoints from the registered XD3 sheets.
# Sample short sections of the outline, away from endpoints and junctions.
TRACES = {
    "786-redT": {"stem-left": ((113, 200), (105, 244)),
                 "stem-right": ((180, 206), (175, 252))},
    "786-blueS": {"left-bend": ((148, 211), (145, 238)),
                  "top-bend": ((280, 213), (324, 210))},
}
OFFSETS = np.arange(-23, 24, dtype=np.float32)


def trace(field, endpoints):
    a, b = np.array(endpoints, np.float32)
    tangent = b-a
    length = np.linalg.norm(tangent)
    normal = np.array([-tangent[1], tangent[0]])/length
    centre = np.linspace(a, b, round(float(length)))
    grid = (centre[:, None, :] + OFFSETS[None, :, None]*normal).astype(np.float32)
    samples = cv2.remap(field, grid[..., 0], grid[..., 1], cv2.INTER_LINEAR)
    return samples.mean(axis=0)


def edge_profile(curve, direction, anchor):
    plateaus = np.array([curve[:6].mean(axis=0), curve[-6:].mean(axis=0)])
    span = float((plateaus[1]-plateaus[0]) @ direction)
    if span <= 1e-10:
        return None
    profile = ((curve-plateaus[0]) @ direction)/span
    # A subpixel estimate from the rising crossing nearest the reference.
    # Strong ringing or crossings reaching the plateau windows are suspect.
    def crossing(level):
        hits = np.flatnonzero((profile[:-1] <= level) & (profile[1:] > level))
        if not hits.size:
            return None
        points = OFFSETS[hits] + (level-profile[hits])/(profile[hits+1]-profile[hits])
        nearest = float(points[np.argmin(np.abs(points-anchor))])
        return nearest if abs(nearest) < OFFSETS[-6] else None

    low, mid, high = (crossing(level) for level in (.1, .5, .9))
    if mid is None:
        return None
    halo = np.maximum(-profile, profile-1)
    width = high-low if low is not None and high is not None and low < mid < high else None
    return {"width_10_90_px": width, "midpoint_px": mid, "plateau_span": span,
            "peak_excursion_fraction": float(np.maximum(halo, 0).max())}


def edges(key, pixels):
    if key not in TRACES:
        return {}
    fields = {label: metrics.lab(rgb)[..., 1:] for label, rgb in pixels.items()}
    out = {}
    for name, coordinates in TRACES[key].items():
        curves = {label: trace(field, coordinates) for label, field in fields.items()}
        ref = curves[DXO]
        delta = ref[-6:].mean(axis=0) - ref[:6].mean(axis=0)
        direction = delta/max(np.linalg.norm(delta), 1e-10)
        reference = edge_profile(ref, direction, 0.)
        results = {}
        if reference is not None:
            for label, curve in curves.items():
                row = edge_profile(curve, direction, reference["midpoint_px"])
                if row is not None:
                    shift = row["midpoint_px"] - reference["midpoint_px"]
                    row["midpoint_shift_vs_xd3_px"] = shift
                    width, ref_width = row["width_10_90_px"], reference["width_10_90_px"]
                    row["width_vs_xd3_px"] = width-ref_width if width is not None and ref_width is not None else None
                    row["registered_within_4px"] = abs(shift) <= 4
                results[label] = row
        out[name] = {"line_xy": coordinates, "space": "display Lab a*, b*", "scores": results}
    return out


def score(key, views, pixels):
    lab = metrics.lab(pixels[DXO])
    mask = metrics.tile_mask(lab.shape[:2], metrics.reference_tiles(lab, 32))
    dark = metrics.score(views, pixels, LUMA, OPP)["scores"] if key in SHADOWS else {}
    result = {}
    for label, rgb in views.items():
        c, y = rgb @ OPP.T, rgb @ LUMA
        fine = c - metrics.blur(c, 1.25)
        result[label] = {
            "flat_fine_chroma_rms_pct_of_median_Y": 100*metrics.vector_rms(fine[mask])/max(
                float(np.median(y[mask])), 1e-15),
        }
        if label in dark:
            row = dark[label]
            result[label].update(CDF_dark_area_pct=row["dark"]["area_pct"],
                                 CDF_bright_area_pct=row["bright"]["area_pct"],
                                 CSR_8_40=row["csr"]["8_40"], CSR_20_64=row["csr"]["20_64"],
                                 flat_fine_Y_rms_pct=100*row["fine_y_rms_per_median_y"])
    return result, edges(key, pixels), int(np.count_nonzero(mask))


def face_speck(pixels):
    """Track the strongest magenta display excursion around the marked speck."""
    x, y = 143, 254
    scores = {}
    for label, image in pixels.items():
        patch = image[y-3:y+4, x-3:x+4].astype(np.int16)
        excess = patch[..., 2] - patch[..., 1]
        j, i = np.unravel_index(np.argmax(excess), excess.shape)
        scores[label] = {"peak_blue_minus_green_byte": int(excess[j, i]),
                         "peak_xy": [int(x+i-3), int(y+j-3)], "rgb_bytes": patch[j, i].tolist()}
    return {"centre_xy": [x, y], "window_px": 7, "scores": scores}
