"""Fast, zero-halo whole-frame Bloom (Blender-style highlight spread).

Builds a deterministic float32 six-level Gaussian pyramid from a canonical
1024-pixel pre-Bloom copy of the edited image, then applies energy-conserving
highlight spread per pixel at any resolution or strip window. Direct, Tiled,
CPU whole-frame, CPU strip export, and Proof all share the same equations.
"""
from __future__ import annotations

import math
import numpy as np

from .pixel_rows import resize_plane
from .color import acescg_to_linear_srgb
from .delivery_frames import DeliveryFrame
from .models import PreviewKind


BLOOM_SOURCE_LONG_EDGE = 1024
BLOOM_LEVELS = 6
BLOOM_MAX_AMOUNT = 0.75
_BINOMIAL_WEIGHTS = (
    np.float32(1.0 / 16.0),
    np.float32(4.0 / 16.0),
    np.float32(6.0 / 16.0),
    np.float32(4.0 / 16.0),
    np.float32(1.0 / 16.0),
)


def bloom_is_active(branch: object) -> bool:
    return bool(getattr(branch, "bloom_section_enabled", True) and float(branch.bloom.amount) > 0.0)


def bloom_white_reference(kind: PreviewKind) -> float:
    return 0.18 if kind == PreviewKind.HDR else 1.0


def bloom_clamp_max(kind: PreviewKind) -> float:
    return 64.0 * bloom_white_reference(kind)


def bloom_amount_scale(amount: float) -> float:
    return BLOOM_MAX_AMOUNT * max(0.0, min(1.0, float(amount) / 100.0))


def bloom_threshold_linear(threshold: float, kind: PreviewKind) -> float:
    t = max(0.0, min(1.0, float(threshold) / 100.0))
    if t <= 0.0:
        return 0.0
    return bloom_white_reference(kind) * (0.85 * t + 5.15 * t * t * t)


def bloom_level_weights(radius: float) -> tuple[float, ...]:
    r = max(0.0, min(1.0, float(radius) / 100.0))
    center = 0.5 + 4.5 * r
    raw = [math.exp(-0.5 * ((level - center) / 1.15) ** 2) for level in range(BLOOM_LEVELS)]
    total = sum(raw)
    return tuple(value / total for value in raw)


def bloom_brightness(rgb: np.ndarray, kind: PreviewKind) -> np.ndarray:
    metric_rgb = acescg_to_linear_srgb(rgb) if kind == PreviewKind.HDR else rgb
    return np.maximum(np.max(metric_rgb, axis=-1), np.float32(0.0)).astype(np.float32, copy=False)


def bloom_threshold_rgb(rgb: np.ndarray, threshold: float, kind: PreviewKind) -> np.ndarray:
    clamp_max = np.float32(bloom_clamp_max(kind))
    safe = np.clip(rgb.astype(np.float32, copy=False), np.float32(0.0), clamp_max)
    thresh = np.float32(max(0.0, float(threshold)))
    if thresh <= 0.0:
        return safe
    br = bloom_brightness(safe, kind)
    knee = np.float32(0.5) * thresh
    rq = np.clip(br - thresh + knee, np.float32(0.0), np.float32(2.0) * knee)
    soft = (rq * rq) / np.maximum(np.float32(4.0) * knee, np.float32(1e-6))
    contrib = np.maximum(soft, br - thresh) / np.maximum(br, np.float32(1e-6))
    return (safe * contrib[..., None]).astype(np.float32, copy=False)


def _prefilter_karis(pre_bloom_rgb: np.ndarray, threshold: float, kind: PreviewKind) -> np.ndarray:
    height, width = pre_bloom_rgb.shape[:2]
    out_h = max(1, (height + 1) // 2)
    out_w = max(1, (width + 1) // 2)
    white_ref = np.float32(bloom_white_reference(kind))
    ys0 = np.arange(out_h, dtype=np.int32) * 2
    xs0 = np.arange(out_w, dtype=np.int32) * 2
    ys1 = np.minimum(ys0 + 1, height - 1)
    xs1 = np.minimum(xs0 + 1, width - 1)

    accum = np.zeros((out_h, out_w, 3), dtype=np.float32)
    weight_sum = np.zeros((out_h, out_w), dtype=np.float32)
    for ys in (ys0, ys1):
        for xs in (xs0, xs1):
            sample = bloom_threshold_rgb(pre_bloom_rgb[ys[:, None], xs[None, :]], threshold, kind)
            br = bloom_brightness(sample, kind)
            weight = np.float32(1.0) / (np.float32(1.0) + br / white_ref)
            accum += sample * weight[..., None]
            weight_sum += weight
    return (accum / np.maximum(weight_sum, np.float32(1e-6))[..., None]).astype(np.float32, copy=False)


def _downsample_binomial(level: np.ndarray) -> np.ndarray:
    height, width = level.shape[:2]
    out_w = max(1, (width + 1) // 2)
    out_h = max(1, (height + 1) // 2)
    cx = np.arange(out_w, dtype=np.int32) * 2
    horiz = np.zeros((height, out_w, 3), dtype=np.float32)
    for offset, weight in zip((-2, -1, 0, 1, 2), _BINOMIAL_WEIGHTS):
        idx = np.clip(cx + offset, 0, width - 1)
        horiz += level[:, idx, :] * weight

    cy = np.arange(out_h, dtype=np.int32) * 2
    vert = np.zeros((out_h, out_w, 3), dtype=np.float32)
    for offset, weight in zip((-2, -1, 0, 1, 2), _BINOMIAL_WEIGHTS):
        idx = np.clip(cy + offset, 0, height - 1)
        vert += horiz[idx, :, :] * weight
    return vert


def _sample_bilinear(
    source: np.ndarray,
    frame_width: int,
    frame_height: int,
    left: int,
    top: int,
    width: int,
    height: int,
) -> np.ndarray:
    src_h, src_w = source.shape[:2]
    fx = (np.arange(left, left + width, dtype=np.float32) + np.float32(0.5)) * np.float32(src_w / max(frame_width, 1)) - np.float32(0.5)
    fy = (np.arange(top, top + height, dtype=np.float32) + np.float32(0.5)) * np.float32(src_h / max(frame_height, 1)) - np.float32(0.5)

    x0 = np.clip(np.floor(fx).astype(np.int32), 0, src_w - 1)
    y0 = np.clip(np.floor(fy).astype(np.int32), 0, src_h - 1)
    x1 = np.minimum(x0 + 1, src_w - 1)
    y1 = np.minimum(y0 + 1, src_h - 1)
    tx = np.clip(fx - x0.astype(np.float32), np.float32(0.0), np.float32(1.0))[None, :, None]
    ty = np.clip(fy - y0.astype(np.float32), np.float32(0.0), np.float32(1.0))[:, None, None]

    c00 = source[y0[:, None], x0[None, :]]
    c10 = source[y0[:, None], x1[None, :]]
    c01 = source[y1[:, None], x0[None, :]]
    c11 = source[y1[:, None], x1[None, :]]
    top_row = c00 + (c10 - c00) * tx
    bottom_row = c01 + (c11 - c01) * tx
    return (top_row + (bottom_row - top_row) * ty).astype(np.float32, copy=False)


def build_bloom_map(pre_bloom_rgb: np.ndarray, bloom: object, kind: PreviewKind) -> np.ndarray:
    threshold = bloom_threshold_linear(bloom.threshold, kind)
    weights = bloom_level_weights(bloom.radius)
    levels = [_prefilter_karis(pre_bloom_rgb, threshold, kind)]
    for _ in range(1, BLOOM_LEVELS):
        levels.append(_downsample_binomial(levels[-1]))

    acc = levels[-1] * np.float32(weights[-1])
    for index in range(BLOOM_LEVELS - 2, -1, -1):
        dst_h, dst_w = levels[index].shape[:2]
        acc = _sample_bilinear(acc, dst_w, dst_h, 0, 0, dst_w, dst_h) + levels[index] * np.float32(weights[index])
    return acc.astype(np.float32, copy=False)


def apply_bloom(
    image: np.ndarray,
    bloom_map: np.ndarray | None,
    bloom: object,
    kind: PreviewKind,
    *,
    frame_window: object | None = None,
) -> np.ndarray:
    amount = np.float32(bloom_amount_scale(bloom.amount))
    if amount <= 0.0 or bloom_map is None:
        return image
    height, width = image.shape[:2]
    if frame_window is None:
        left, top, frame_width, frame_height = 0, 0, width, height
    else:
        left = int(frame_window.left)
        top = int(frame_window.top)
        frame_width = int(frame_window.width)
        frame_height = int(frame_window.height)
    threshold = bloom_threshold_linear(bloom.threshold, kind)
    # Process in row bands so full-size native frames stay memory-bounded.
    output = np.empty_like(image, dtype=np.float32)
    band_rows = 256
    for row in range(0, height, band_rows):
        end = min(height, row + band_rows)
        part = image[row:end].astype(np.float32, copy=False)
        blurred = _sample_bilinear(bloom_map, frame_width, frame_height, left, top + row, width, end - row)
        extracted = bloom_threshold_rgb(part, threshold, kind)
        output[row:end] = part + amount * (blurred - extracted)
    return output


def bloom_prefix_adjustments(adjustments: object, kind: PreviewKind) -> object:
    """Clone adjustments with fine-detail/post-Bloom stages off for the 1024px Bloom source."""
    from .models import GeometryAdjustments

    lane = PreviewKind.HDR if kind == PreviewKind.HDR or adjustments.sdr.linked_to_hdr else PreviewKind.SDR
    branch = getattr(adjustments, lane.value)
    look = branch.film_look.model_copy(update={
        "halation_enabled": False,
        "halation_amount": 0.0,
        "halation_view_map": False,
        "grain_enabled": False,
        "grain_amount": 0.0,
        "grain_view_map": False,
        "film_resolution": 100.0,
        "scan_sharpening": 0.0,
    })
    prefix_branch = branch.model_copy(update={
        "detail_section_enabled": False,
        "film_look": look,
        "bloom_section_enabled": False,
        "vignette_section_enabled": False,
        "highlight_section_enabled": False,
    })
    if lane == PreviewKind.SDR:
        prefix_branch.output_exposure = 0.0
    return adjustments.model_copy(update={
        lane.value: prefix_branch,
        "shared": adjustments.shared.model_copy(update={"geometry": GeometryAdjustments()}),
    })


def downsample_local_masks(
    compiled_masks: dict[str, np.ndarray | DeliveryFrame] | None,
    width: int,
    height: int,
) -> dict[str, np.ndarray] | None:
    if not compiled_masks:
        return compiled_masks
    from PIL import Image

    def reduce_mask(mask: np.ndarray) -> np.ndarray:
        if mask.shape == (height, width):
            return mask
        pil = Image.fromarray(np.asarray(mask, dtype=np.uint8))
        return np.asarray(resize_plane(pil, (width, height), Image.Resampling.BILINEAR), dtype=np.uint8)

    resized: dict[str, np.ndarray] = {}
    for key, mask in compiled_masks.items():
        if isinstance(mask, DeliveryFrame):
            with mask.map("r") as pixels:
                resized[key] = reduce_mask(pixels).copy()
        else:
            resized[key] = reduce_mask(mask)
    return resized


def downsample_frame_for_bloom(frame: object, long_edge: int = BLOOM_SOURCE_LONG_EDGE) -> np.ndarray:
    """Downsample a DeliveryFrame or ndarray to the canonical 1024px Bloom source."""
    from .preview import downsample_image

    if isinstance(frame, np.ndarray):
        return downsample_image(frame, long_edge)
    with frame.map("r") as pixels:
        reduced = downsample_image(pixels, long_edge, bounded=True)
        return np.array(reduced, dtype=np.float32, copy=True) if isinstance(reduced, np.memmap) or np.shares_memory(reduced, pixels) else reduced


def compact_bloom_source(source, geometry, *, is_current=None):
    """Geometry at native size, then the bounded delivery resize; never a crop of a mip."""
    from .hsl_selection import compact_frame_source

    return compact_frame_source(source, geometry, long_edge=BLOOM_SOURCE_LONG_EDGE, is_current=is_current)
