"""Source-referred local contrast for Global Clarity."""
from __future__ import annotations

import math

import numpy as np

from .models import PreviewKind

CLARITY_EDGE = 768
_ACESCG_LUMA = np.array([0.2722287, 0.6740818, 0.0536895], dtype=np.float32)
_SRGB_LUMA = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)


def build_clarity_structure(source, radius_percent, *, authored=False, geometry=None, is_current=None):
    guide = build_clarity_guide(source, authored=authored, geometry=geometry, is_current=is_current)
    return clarity_structure_from_guide(guide, radius_percent)


def build_clarity_guide(source, *, authored=False, geometry=None, is_current=None):
    """Reduce native source structure before any grading or working Denoise."""
    from .hsl_selection import native_frame_source
    from .preview import downsample_image

    with native_frame_source(source, geometry, is_current=is_current) as fixed:
        small = downsample_image(fixed, CLARITY_EDGE, is_current=is_current, bounded=True)
        luma = np.einsum("...c,c->...", small[..., :3], _SRGB_LUMA if authored else _ACESCG_LUMA,
                         optimize=False)
    return np.log2(np.maximum(luma, np.float32(1e-4)))


def clarity_structure_from_guide(guide, radius_percent):
    from .detail import _box_blur_axis

    sigma = math.hypot(*guide.shape) * min(3.0, max(.2, radius_percent)) / 100.0
    radius = max(1, round(sigma * math.sqrt(3)))

    def box(values):
        return _box_blur_axis(_box_blur_axis(values, radius, 1), radius, 0)

    # A plain broad blur leaves a second rim away from a strong edge, even
    # when the edge envelope below suppresses the brightest adjacent pixels.
    # Fit a self-guided brightness base once on the small frame. Low-contrast
    # structure is still boosted; a true step is mostly part of the base.
    mean = box(guide)
    variance = np.maximum(box(guide * guide) - mean * mean, 0)
    slope = variance / (variance + np.float32(.18 ** 2))
    base = box(slope) * guide + box(mean * (1 - slope))
    band = guide - base
    # Leave the strongest edges alone rather than paint a rim around them.
    return (band * np.exp(-np.square(band / np.float32(.75)))).astype("<f2")


def global_clarity_field(source, reference, adjustments, kind, *, geometry_fixed=True, is_current=None):
    creative = PreviewKind.HDR if kind == PreviewKind.SDR and adjustments.sdr.linked_to_hdr else kind
    branch = getattr(adjustments, creative.value)
    if not branch.detail_section_enabled or not branch.detail.clarity_amount:
        return None
    authored = creative == PreviewKind.SDR and adjustments.sdr.use_authored_base and reference is not None
    return build_clarity_structure(reference if authored else source, branch.detail.clarity_radius_percent,
        authored=authored, geometry=None if geometry_fixed else adjustments.shared.geometry, is_current=is_current)


def sample_clarity_structure(field, shape, *, left=0, top=0, width, height):
    """Use the same clamp-to-edge, pixel-centred bilinear coordinates as WebGPU."""
    def axis(origin, count, full, length):
        pos = (np.arange(origin, origin + count, dtype=np.float32) + .5) * np.float32(length / full) - .5
        i = np.floor(pos).astype(np.intp)
        return np.clip(i, 0, length - 1), np.clip(i + 1, 0, length - 1), pos - i.astype(np.float32)

    rows, cols = shape
    x0, x1, fx = axis(left, cols, width, field.shape[1])
    y0, y1, fy = axis(top, rows, height, field.shape[0])
    a, b = field[y0[:, None], x0].astype(np.float32), field[y0[:, None], x1].astype(np.float32)
    c, d = field[y1[:, None], x0].astype(np.float32), field[y1[:, None], x1].astype(np.float32)
    across0 = a + (b - a) * fx
    across1 = c + (d - c) * fx
    return across0 + (across1 - across0) * fy[:, None]


def clarity_midtone_weight(log_luma):
    def smooth(a, b):
        t = np.clip((log_luma - np.float32(a)) / np.float32(b - a), 0, 1)
        return t * t * (np.float32(3) - np.float32(2) * t)
    return smooth(-9, -4.5) * (1 - smooth(-1.5, 2))
