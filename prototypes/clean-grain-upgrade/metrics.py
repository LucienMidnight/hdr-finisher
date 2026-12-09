"""Fixed-coordinate, paired Phase 1 render and scene-linear crop measures."""
import colour
import cv2
import numpy as np

from baseline import blurred_lab
from hdr_finisher.color import acescg_to_linear_srgb
from hdr_finisher import denoise_clean_split as split


def gaussian(a, sigma):
    return cv2.GaussianBlur(a, (0, 0), sigma, borderType=cv2.BORDER_REFLECT_101)


def rms(pixels):
    value = pixels ** 2
    return float(np.sqrt(np.mean(value.sum(-1) if value.ndim == 3 else value)))


def dist(pixels, reference, sigma=2.):
    d = colour.delta_E(blurred_lab(pixels, sigma), blurred_lab(reference, sigma), method="CIE 2000")
    return {"mean": float(d.mean()), "p95": float(np.percentile(d, 95))}


def interior(a):
    # A common inset limits any difference in boundary padding in the DoG.
    m = min(64, min(a.shape[:2]) // 4)
    return a[m:-m, m:-m]


def residuals(scene, stock, flat=False):
    c = scene @ split.CHROMA.T
    y = scene @ split.LUMA
    reference_y = stock @ split.LUMA
    dark = reference_y <= np.percentile(reference_y, 25)
    delta = y[dark] - reference_y[dark]
    return {
        "broad_chroma_rms_6_27": rms(interior(gaussian(c, 6) - gaussian(c, 27))),
        "fine_chroma_rms_sigma1_5": rms(interior(c - gaussian(c, 1.5))),
        "fine_y_grain_rms_sigma1_5": rms(interior(y - gaussian(y, 1.5))),
        "signed_shadow_y": float(delta.mean()),
        "shadow_current_y": float(reference_y[dark].mean()),
        "flat_measurement": flat,
    }


def vivid(scene, current):
    """Retention in a fixed vivid interior chosen from the current frame."""
    a = gaussian(scene @ split.CHROMA.T, 3.)
    b = gaussian(current @ split.CHROMA.T, 3.)
    power = np.sum(b * b, axis=-1)
    sel = power > np.percentile(power, 85.)
    if not np.any(sel):
        return None
    return float(np.sum((a * b)[sel]) / max(np.sum(power[sel]), 1e-20))


# Native pixels in the Phase 0 registered crops. Each line starts near the
# indicated edge and points from the background towards the subject.
def edge_lines(crop_id):
    if crop_id == "s7":
        i = np.arange(150, 220, dtype=np.float32)
        j = np.arange(83, 113, dtype=np.float32)
        return {
            "blue_S": (i, np.full_like(i, 76), 0., -1., "blue"),
            "metal_7_gap": (j + 3, j, 1., 0., "y"),
        }
    if crop_id == "logo":
        i = np.arange(46, 70, dtype=np.float32)
        return {"red_logo": (np.full_like(i, 126), i, -1., 0., "red")}
    return {}


OFFSETS = np.arange(-16., 17., dtype=np.float32)


def profile(a, line):
    x, y, dx, dy, component = line
    rgb = acescg_to_linear_srgb(a)
    plane = {"blue": rgb[..., 2] - rgb[..., 0],
             "red": rgb[..., 0] - rgb[..., 1],
             "y": a @ split.LUMA}[component]
    return cv2.remap(gaussian(plane, .75),
                     x[:, None] + dx * OFFSETS,
                     y[:, None] + dy * OFFSETS,
                     cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101)


def edge_anchor(reference, line):
    p = gaussian(profile(reference, line).mean(axis=0)[None, :], 1.)[0]
    # Reference is fixed before variants. Restrict the search to this marked
    # transition so another feature cannot silently become the edge.
    return int(np.argmax(np.diff(p)[10:23]) + 11)


def edge_measure(a, reference, line):
    p = profile(a, line).mean(axis=0)
    j = edge_anchor(reference, line)
    outside = float(p[:5].mean())
    inside = float(p[-5:].mean())
    g = max(inside - outside, 1e-8)
    norm = (p - outside) / g
    # Find the first ascending crossing around the fixed transition.
    def crossing(target):
        hits = np.flatnonzero((norm[:-1] <= target) & (norm[1:] > target))
        if not len(hits):
            return None
        i = min(hits, key=lambda x: abs(x - j))
        return float(i + (target - norm[i]) / (norm[i+1] - norm[i]))
    lo, hi = crossing(.2), crossing(.8)
    return {
        "width_20_80_px": hi - lo if lo is not None and hi is not None and hi >= lo else None,
        "outside_at_4px": float(p[j-4]),
        "outside_spill_above_far": float(p[j-4] - outside),
        "inside_minus_far": inside - outside,
        "fixed_reference_transition_offset_px": int(OFFSETS[j]),
    }
