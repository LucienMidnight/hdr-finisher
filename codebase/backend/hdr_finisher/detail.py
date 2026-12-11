from __future__ import annotations

from .export_timing import timed as _timed_stage
import math
from contextlib import ExitStack
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from .detail_size import (CLARITY_GAIN, CLARITY_SMOOTH, CLARITY_SMOOTH_OVERLAP, TEXTURE_GAIN,
                          clarity_band, quarter_detail_guide, sample_clarity, texture_band)
from .models import DetailAdjustments, PreviewKind
from .pixel_rows import render_rows, sep_filter_frame_columns


_ACESCG_LUMA = np.array([0.2722287, 0.6740818, 0.0536895], dtype=np.float32)
_SRGB_LUMA = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
# Log luminance needs a floor well above zero. A floor at the edge of float
# precision makes the local neighbourhood range around any near-black sample
# span twenty stops or more, which the sharpening halo fence reads as licence
# for an unbounded excursion.
_DETAIL_LUMA_FLOOR = np.float32(1e-4)
# Absolute ceiling on how far a sharpened sample may travel past its local
# neighbourhood. The fence stays range-relative for ordinary structure and only
# this cap engages at high-contrast edges.
_SHARPEN_HALO_ALLOWANCE_EV = np.float32(0.25)

# Four half-grid taps, the paired luma sample and the interpolating read.
# Keep in sync with TEXTURE_COMPACT_REACH in frontend/graph-scale.js.
TEXTURE_COMPACT_REACH = 11


def detail_is_neutral(detail: DetailAdjustments) -> bool:
    return (
        float(detail.texture_amount) == 0.0
        and float(detail.clarity_amount) == 0.0
        and float(detail.sharpen_amount) == 0.0
    )


def highlight_detail_baseline(adjustments, kind, locals_):
    """Return the Peak Fit measurement recipe, if contrast Detail affects it."""
    output = getattr(adjustments, kind.value)
    if (not output.highlight_section_enabled or output.highlight_compression_mode != "peak_fit"
            or output.highlight_compression_peak_measurement == "manual"):
        return None
    lane = "hdr" if kind == PreviewKind.HDR or output.linked_to_hdr else "sdr"
    branch = getattr(adjustments, lane)

    def neutral(detail):
        if not (detail.texture_amount or detail.clarity_amount):
            return detail
        return detail.model_copy(update={"texture_amount": 0., "clarity_amount": 0.})

    baseline = adjustments
    if branch.detail_section_enabled and (value := neutral(branch.detail)) is not branch.detail:
        baseline = adjustments.model_copy(update={lane: branch.model_copy(update={"detail": value})})
    local_key = f"{lane}_grade"
    locals_out = None
    for index, local in enumerate(locals_ or ()):
        recipe = getattr(local, local_key)
        if local.enabled and local.opacity > 0 and recipe.enabled and (value := neutral(recipe.detail)) is not recipe.detail:
            if locals_out is None:
                locals_out = list(locals_)
            locals_out[index] = local.model_copy(update={local_key: recipe.model_copy(update={"detail": value})})
    if baseline is adjustments and locals_out is None:
        return None
    return baseline, locals_ if locals_out is None else locals_out


@_timed_stage("detail")
def apply_detail(
    image: np.ndarray,
    detail: DetailAdjustments,
    kind: PreviewKind,
    *,
    source_pixel_scale: float = 1.0,
    frame_window=None,
) -> np.ndarray:
    """Apply band-limited luminance detail while preserving RGB hue ratios."""
    if detail_is_neutral(detail):
        return image
    log_luma = _detail_log_luma(image, kind)
    texture = (_texture_compact(log_luma, False, frame_window=frame_window)
               if detail.texture_amount < 0 else None)
    sharp_sigma = max(.3, float(detail.sharpen_radius_px) * max(.05, float(source_pixel_scale)))
    sharpen = _gaussian_blur(log_luma, sharp_sigma) if detail.sharpen_amount else None
    clarity = _detail_clarity(log_luma, frame_window) if detail.clarity_amount else None

    result = np.empty_like(image, dtype=np.float32)
    for top in range(0, len(image), 128):
        bottom = min(len(image), top + 128)
        result[top:bottom] = _detail_band(image, log_luma, detail, texture, sharpen, clarity, top, bottom, frame_window)
    return result


def _detail_log_luma(image, kind):
    weights = _ACESCG_LUMA if kind == PreviewKind.HDR else _SRGB_LUMA
    # Keep accumulation independent of band size and the platform BLAS kernel.
    original_luma = np.maximum(
        np.einsum("...c,c->...", image[..., :3], weights, optimize=False), _DETAIL_LUMA_FLOOR
    )
    # Log luminance makes equal local contrast changes read consistently in
    # shadows and highlights.  Values below black remain clamped and finite.
    return np.log2(original_luma)


def _finish_detail(image, log_luma, detail, texture, clarity, sharpen):
    adjusted = log_luma.copy()

    if texture is not None:
        gain = TEXTURE_GAIN if detail.texture_amount > 0 else np.float32(1)
        adjusted += texture * (gain * np.float32(detail.texture_amount / 100.0))

    if clarity is not None:
        # Leave a floor for fine detail in the overlap when both smooth.
        texture_smoothing = np.float32(max(0., -detail.texture_amount / 100.))
        gain = (CLARITY_GAIN if detail.clarity_amount > 0
                else CLARITY_SMOOTH * (1 - CLARITY_SMOOTH_OVERLAP * texture_smoothing))
        adjusted += clarity * (gain * np.float32(detail.clarity_amount / 100.0))

    if detail.sharpen_amount:
        edge = log_luma - sharpen
        threshold = np.float32(float(detail.sharpen_threshold) / 100.0 * 0.50)
        if threshold <= 1e-8:
            qualification = np.ones_like(edge, dtype=np.float32)
        else:
            qualification = np.clip((np.abs(edge) - threshold) / np.float32(0.04), 0.0, 1.0)
            qualification = qualification * qualification * (np.float32(3.0) - np.float32(2.0) * qualification)
        qualified = edge * qualification
        sharpened = adjusted + qualified * np.float32(float(detail.sharpen_amount) / 100.0)
        local_min, local_max = _local_extrema(log_luma)
        # A strict local-extrema fence pins the brightest and darkest edge
        # samples at every non-zero Amount, which makes sharpening behave like
        # an on/off switch. Permit a small, range-relative excursion while
        # retaining a firm halo bound. The absolute cap keeps that excursion
        # bounded where the local range is itself large, so a specular edge
        # cannot be sharpened into a value the picture never contained.
        allowance = np.minimum(np.float32(0.12) * (local_max - local_min), _SHARPEN_HALO_ALLOWANCE_EV)
        # Limit only Sharpen's contribution. An already adjusted sample may
        # move toward the fence but must not be snapped back by switching on
        # Sharpen (including when the threshold suppresses its contribution).
        local_min -= allowance
        local_max += allowance
        np.minimum(local_min, adjusted, out=local_min)
        np.maximum(local_max, adjusted, out=local_max)
        adjusted = np.clip(sharpened, local_min, local_max)
        del edge, qualification, qualified, sharpened, local_min, local_max, allowance

    def finish(part, rows):
        delta = np.clip(adjusted[rows] - log_luma[rows], -16.0, 16.0).astype(np.float32, copy=False)
        gain = np.exp2(delta)
        result = part.astype(np.float32, copy=False) * gain[..., None]
        return np.where((np.abs(delta) > 1e-7)[..., None], result, part).astype(np.float32, copy=False)

    return render_rows(image, finish)


@_timed_stage("detail")
def apply_detail_to_frame(src_frame, dst_frame, detail, kind, source_pixel_scale=1.0, *, rows=128, finish_band=None):
    from .delivery_frames import DeliveryFrame, transform_lines
    from .export_timing import tick

    if detail_is_neutral(detail):
        dst_frame.write(src_frame.bands(rows))
        return dst_frame
    height, width = src_frame.shape[:2]
    shape = (height, width)
    with TemporaryDirectory(prefix="detail-", dir=dst_frame.path.parent) as directory, ExitStack() as stack:
        def plane(name):
            return DeliveryFrame(Path(directory) / name, shape)

        sharpen_sigma = max(.3, float(detail.sharpen_radius_px) * max(.05, float(source_pixel_scale)))
        total_steps = 2 + 6 * int(bool(detail.sharpen_amount and sharpen_sigma >= .35)) + int(bool(detail.clarity_amount))
        completed_steps = 0

        def report_step(done, total=height):
            if total > 0:
                tick(completed_steps * 1000 + int(1000 * min(total, done) / total), total_steps * 1000)

        def log_bands():
            for index, band in enumerate(src_frame.bands(rows), start=1):
                yield _detail_log_luma(band, kind)
                report_step(index * rows)

        log_frame = plane("log")
        log_frame.write(log_bands())
        completed_steps += 1
        log_luma = stack.enter_context(log_frame.map("r"))
        scratch = plane("scratch")
        sharpen = log_luma
        if detail.sharpen_amount and sharpen_sigma >= .35:
            radius = _gaussian_box_radius(sharpen_sigma)
            base = plane("sharpen")
            previous = log_frame
            for _ in range(3):
                transform_lines(previous, scratch, 1, lambda part: _box_blur_axis(part, radius, 1), progress=report_step)
                completed_steps += 1
                transform_lines(scratch, base, 0, lambda part: _box_blur_axis(part, radius, 0), progress=report_step)
                completed_steps += 1
                previous = base
            sharpen = stack.enter_context(base.map("r"))

        texture = _texture_compact(log_luma, False) if detail.texture_amount < 0 else None
        clarity = _detail_clarity(log_luma) if detail.clarity_amount else None
        completed_steps += int(clarity is not None)

        source = stack.enter_context(src_frame.map("r"))

        def bands():
            for top in range(0, height, rows):
                bottom = min(height, top + rows)
                interior = _detail_band(source, log_luma, detail, texture, sharpen, clarity, top, bottom)
                yield interior if finish_band is None else finish_band(interior, top)
                report_step(bottom)

        dst_frame.write(bands())
    return dst_frame


def _detail_clarity(log_luma, frame_window=None):
    phase = (frame_window.left % 4, frame_window.top % 4) if frame_window else (0, 0)
    if any(phase):
        log_luma = np.pad(log_luma, ((phase[1], 0), (phase[0], 0)), mode="edge")
    guide = quarter_detail_guide(log_luma)
    return guide, clarity_band(guide), phase


def _detail_band(source, log_luma, detail, texture, sharpen, clarity, top, bottom, frame_window=None):
    height, width = log_luma.shape
    halo = int(bool(detail.sharpen_amount))
    start, stop = max(0, top - halo), min(height, bottom + halo)
    region = slice(start, stop)
    luma = log_luma[region]
    if detail.texture_amount > 0:
        texture = texture_band(log_luma, start, stop, frame_window=frame_window)
    elif texture is not None:
        texture = _sample_texture(texture, 2, luma.shape, top=start)
    if clarity is not None:
        guide, field, phase = clarity
        clarity = sample_clarity(guide, field, luma, top=start, phase=phase)
    result = _finish_detail(source[region], luma, detail, texture, clarity,
                            sharpen[region] if sharpen is not None else None)
    return result[top - start:bottom - start]


def _pool_rows(values, scale, progress=None):
    """Pool frame-aligned cells with at most 128 native rows of scratch."""
    if scale == 1:
        return values
    height, width = values.shape
    result = np.empty((-(-height // scale), -(-width // scale)), np.float32)
    for top in range(0, height, 128):
        bottom = min(height, top + 128)
        result[top // scale:-(-bottom // scale)] = _block_mean(values[top:bottom], scale)
        if progress is not None:
            progress(bottom)
    return result


# Half-texel kernel weights and derivative are mirrored by the two compact
# GPU passes. Luma processing stays in stops and both separable axes extend
# by repeating the frame edge.
_TEXTURE_BLUR = np.array([.02763055, .06628225, .12383154, .18017382, .20416369,
                          .18017382, .12383154, .06628225, .02763055], np.float32)
_TEXTURE_FINE = np.array([.25, .5, .25], np.float32)


def _texture_compact(log_luma, positive, *, frame_window=None):
    import cv2

    level = _pool_rows(log_luma, 2)
    result = np.empty_like(level)
    left = frame_window.left // 2 if frame_window else 0
    width = -(-frame_window.width // 2) if frame_window else level.shape[1]
    kernel = np.ones((9, 9), np.uint8)  # rectangular: separable extrema
    # Bound scratch to 128 compact rows plus four taps at either end.
    for top in range(0, len(level), 128):
        bottom = min(len(level), top + 128)
        start, stop = max(0, top - 4), min(len(level), bottom + 4)
        rows = slice(top - start, bottom - start)
        part = level[start:stop]

        def filt(x, y):
            return sep_filter_frame_columns(part, x, y, cv2.BORDER_REPLICATE, left, width)[rows]

        fine = filt(_TEXTURE_FINE, _TEXTURE_FINE)
        band = np.clip(fine - filt(_TEXTURE_BLUR, _TEXTURE_BLUR), -.12, .12)
        low = cv2.erode(part, kernel, borderType=cv2.BORDER_REPLICATE)[rows]
        high = cv2.dilate(part, kernel, borderType=cv2.BORDER_REPLICATE)[rows]
        edges = 1 - _texture_smooth(.80, 2.00, high - low)
        if positive:
            edges *= _texture_smooth(.003, .016, np.abs(band))
            edges *= .35 + .65 * _texture_smooth(-9., -5., fine)
        result[top:bottom] = band * edges
    return result


def _texture_smooth(a, b, values):
    t = np.clip((values - np.float32(a)) / np.float32(b - a), 0, 1)
    return t * t * (3 - 2*t)


def _sample_texture(values, scale, shape, *, top=0, left=0):
    result = np.zeros(shape, np.float32)
    axes = [(np.arange(start, start + size, dtype=np.float32) + .5) / scale - .5
            for start, size in zip((top, left), shape)]
    lows = [np.floor(axis).astype(np.int32) for axis in axes]
    y, x = lows
    fy, fx = [axis - low.astype(np.float32) for axis, low in zip(axes, lows)]
    for dy in (0, 1):
        iy = np.clip(y + dy, 0, values.shape[0] - 1)
        wy = fy if dy else 1 - fy
        for dx in (0, 1):
            ix = np.clip(x + dx, 0, values.shape[1] - 1)
            wx = fx if dx else 1 - fx
            result += values[iy[:, None], ix[None, :]] * (wy[:, None] * wx[None, :])
    return result


def _block_mean(values: np.ndarray, block: int) -> np.ndarray:
    """Average ``block`` x ``block`` cells, repeating the edge where one runs off."""
    if block <= 1:
        return values
    height, width = values.shape
    rows, columns = -(-height // block), -(-width // block)
    padded = np.pad(values, ((0, rows * block - height), (0, columns * block - width)), mode="edge")
    return padded.reshape(rows, block, columns, block).mean(axis=(1, 3), dtype=np.float32)


def _gaussian_blur(values: np.ndarray, sigma: float) -> np.ndarray:
    if sigma < 0.35:
        return values.astype(np.float32, copy=False)
    radius = _gaussian_box_radius(sigma)
    result = values.astype(np.float32, copy=True)
    for _ in range(3):
        result = _box_blur_axis(result, radius, 1)
        result = _box_blur_axis(result, radius, 0)
    return result


def _gaussian_box_radius(sigma):
    return min(2048, max(3, int(round(math.sqrt(4.0 * sigma * sigma + 1.0)))) // 2)


def _box_blur_axis(values: np.ndarray, radius: int, axis: int) -> np.ndarray:
    from .export_parallel import blur_axis_in_blocks
    return blur_axis_in_blocks(_box_blur_axis_lines, values, radius, axis)


def _box_blur_axis_lines(values: np.ndarray, radius: int, axis: int) -> np.ndarray:
    if radius <= 0:
        return values
    from .box_blur import prefix_box_blur
    return prefix_box_blur(values, radius, axis)


def _local_extrema(values: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    padded = np.pad(values, ((1, 1), (1, 1)), mode="edge")
    samples = [padded[y:y + values.shape[0], x:x + values.shape[1]] for y in range(3) for x in range(3)]
    return np.minimum.reduce(samples), np.maximum.reduce(samples)
