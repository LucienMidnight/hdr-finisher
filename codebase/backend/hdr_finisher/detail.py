from __future__ import annotations

from .export_timing import timed as _timed_stage
import math
from contextlib import ExitStack
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from .models import DetailAdjustments, PreviewKind
from .pixel_rows import render_rows


_ACESCG_LUMA = np.array([0.2722287, 0.6740818, 0.0536895], dtype=np.float32)
_SRGB_LUMA = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
_TEXTURE_EDGE_THRESHOLD_EV = np.float32(0.20)
# Log luminance needs a floor well above zero. A floor at the edge of float
# precision makes the local neighbourhood range around any near-black sample
# span twenty stops or more, which the sharpening halo fence reads as licence
# for an unbounded excursion.
_DETAIL_LUMA_FLOOR = np.float32(1e-4)
# Absolute ceiling on how far a sharpened sample may travel past its local
# neighbourhood. The fence stays range-relative for ordinary structure and only
# this cap engages at high-contrast edges.
_SHARPEN_HALO_ALLOWANCE_EV = np.float32(0.25)


def detail_is_neutral(detail: DetailAdjustments) -> bool:
    return (
        float(detail.texture_amount) == 0.0
        and float(detail.clarity_amount) == 0.0
        and float(detail.sharpen_amount) == 0.0
    )


@_timed_stage("detail")
def apply_detail(
    image: np.ndarray,
    detail: DetailAdjustments,
    kind: PreviewKind,
    *,
    source_pixel_scale: float = 1.0,
) -> np.ndarray:
    """Apply band-limited luminance detail while preserving RGB hue ratios."""
    if detail_is_neutral(detail):
        return image
    log_luma = _detail_log_luma(image, kind)
    diagonal = math.hypot(*image.shape[:2])
    texture = _texture_pyramid(log_luma, diagonal) if detail.texture_amount else {}
    sharp_sigma = max(.3, float(detail.sharpen_radius_px) * max(.05, float(source_pixel_scale)))
    sharpen = _gaussian_blur(log_luma, sharp_sigma) if detail.sharpen_amount else None
    plan = clarity_map_plan(diagonal * detail.clarity_radius_percent / 100.0) if detail.clarity_amount else None
    clarity = _clarity_field(log_luma, plan) if plan else None

    result = np.empty_like(image, dtype=np.float32)
    for top in range(0, len(image), 128):
        bottom = min(len(image), top + 128)
        result[top:bottom] = _detail_band(image, log_luma, detail, diagonal, source_pixel_scale,
                                          texture, sharpen, clarity, plan, top, bottom)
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


def _finish_detail(image, log_luma, detail, diagonal, source_pixel_scale, read_base):
    adjusted = log_luma.copy()

    if detail.texture_amount:
        fine_radius = max(0.35, diagonal * 0.0003)
        coarse_radius = max(0.70, diagonal * 0.0012)
        fine = read_base("fine", fine_radius)
        coarse = read_base("coarse", coarse_radius)
        band = fine - coarse
        # A difference of blurs rings around narrow, high-contrast structure.
        # Qualify the band with contrast measured across the coarse filter's
        # support so wires and hard edges do not acquire light/dark outlines,
        # while low-amplitude, non-coherent surface texture remains active.
        edge_weight = _texture_edge_weight(log_luma, coarse, coarse_radius)
        adjusted += band * edge_weight * np.float32(float(detail.texture_amount) / 100.0)
        del fine, coarse, band, edge_weight

    if detail.clarity_amount:
        radius = max(0.5, diagonal * float(detail.clarity_radius_percent) / 100.0)
        base = read_base("clarity", radius)
        band = log_luma - base
        # Suppress cross-edge bleeding while keeping texture inside surfaces.
        edge_weight = np.exp(-np.square(band / np.float32(0.75))).astype(np.float32)
        adjusted += band * edge_weight * np.float32(float(detail.clarity_amount) / 125.0)
        del base, band, edge_weight

    if detail.sharpen_amount:
        radius = max(0.3, float(detail.sharpen_radius_px) * max(0.05, float(source_pixel_scale)))
        base = read_base("sharpen", radius)
        edge = log_luma - base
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
        del base, edge, qualification, qualified, sharpened, local_min, local_max, allowance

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
    diagonal = math.hypot(height, width)
    with TemporaryDirectory(prefix="detail-", dir=dst_frame.path.parent) as directory, ExitStack() as stack:
        def plane(name):
            return DeliveryFrame(Path(directory) / name, shape)

        sharpen_sigma = max(.3, float(detail.sharpen_radius_px) * max(.05, float(source_pixel_scale)))
        clarity_plan = clarity_map_plan(diagonal * float(detail.clarity_radius_percent) / 100.0) if detail.clarity_amount else None
        total_steps = 2 + (6 if detail.sharpen_amount and sharpen_sigma >= .35 else 0) + (
            0 if clarity_plan is None else 2 if clarity_plan["scale"] == 1 else 1
        )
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

        texture = _texture_pyramid(log_luma, diagonal) if detail.texture_amount else {}

        clarity = None
        if clarity_plan is not None:
            scale = clarity_plan["scale"]
            kernel = _clarity_kernel(clarity_plan["dense_sigma"], clarity_plan["taps"])
            if scale == 1:
                base = plane("clarity")
                transform_lines(log_frame, scratch, 1, lambda part: _dense_blur_axis(part, kernel, 1), progress=report_step)
                completed_steps += 1
                transform_lines(scratch, base, 0, lambda part: _dense_blur_axis(part, kernel, 0), progress=report_step)
                completed_steps += 1
                clarity = stack.enter_context(base.map("r"))
            else:
                clarity = _clarity_field(log_luma, clarity_plan, report_step)
                completed_steps += 1

        source = stack.enter_context(src_frame.map("r"))

        def bands():
            for top in range(0, height, rows):
                bottom = min(height, top + rows)
                interior = _detail_band(source, log_luma, detail, diagonal, source_pixel_scale,
                                        texture, sharpen, clarity, clarity_plan, top, bottom)
                yield interior if finish_band is None else finish_band(interior, top)
                report_step(bottom)

        dst_frame.write(bands())
    return dst_frame


def _detail_band(source, log_luma, detail, diagonal, source_pixel_scale,
                 texture, sharpen, clarity, clarity_plan, top, bottom):
    # The full-frame compact planes are already filtered. A strip only
    # overlaps its neighbours for the Texture gate and Sharpen extrema.
    height, width = log_luma.shape
    coarse_sigma = max(.70, diagonal * .0012)
    halo = max(int(bool(detail.sharpen_amount)), _texture_gate_reach(coarse_sigma) if texture else 0)
    halo_top, halo_end = max(0, top - halo), min(height, bottom + halo)
    region = slice(halo_top, halo_end)

    def read_base(name, radius):
        if name == "sharpen":
            return sharpen[region]
        if name != "clarity":
            level, step = texture[name]
            return _sample_texture(level, step, (halo_end - halo_top, width), top=halo_top)
        scale = clarity_plan["scale"]
        if scale == 1:
            return clarity[region]
        first = max(0, halo_top // scale - 2)
        last = min(len(clarity), -(-halo_end // scale) + 3)
        horizontal = _bspline_upsample_axis(clarity[first:last], scale, width, 1)
        return _bspline_upsample_axis(horizontal, scale, halo_end - halo_top, 0,
                                     start=halo_top - first * scale)

    result = _finish_detail(source[region], log_luma[region], detail, diagonal, source_pixel_scale, read_base)
    return result[top - halo_top:bottom - halo_top]


# Clarity's base is built on a brightness pyramid: box-average the log
# luminance down by 2**level until sigma is CLARITY_MAP_MIN_TEXELS to twice
# that, blur densely there, and upsample with a cubic B-spline. The box and the
# B-spline blur a little themselves and the dense blur takes exactly the rest.
# Sampling the full-resolution picture sparsely instead turns a smooth fade
# into a staircase. `clarityMapPlan` in graph-scale.js is the same arithmetic,
# and the WebGPU preview runs the same three steps.
CLARITY_MAP_MIN_TEXELS = 3.0
CLARITY_MAP_TAP_REACH = 3.0
# The Clarity Radius slider's lower bound, in percent of the diagonal. The
# picture is first averaged to that radius's block size, then further for
# wider radii, so a radius change never re-reads the picture in the preview.
CLARITY_RADIUS_MIN_PERCENT = 0.2


def clarity_map_plan(sigma: float) -> dict:
    target = max(0.5, float(sigma))
    level = 0 if target < 2.0 * CLARITY_MAP_MIN_TEXELS else int(math.floor(math.log2(target / CLARITY_MAP_MIN_TEXELS)))
    level = min(5, level)  # Tier F starts at 1/8 and never blurs below 1/32.
    scale = 2 ** level
    inherent = 0.0 if level == 0 else (1.0 - 4.0 ** -level) / 12.0 + 1.0 / 3.0
    dense_sigma = math.sqrt(max((target / scale) ** 2 - inherent, 0.0))
    taps = int(math.ceil(CLARITY_MAP_TAP_REACH * dense_sigma)) if dense_sigma > 1e-6 else 0
    reach = taps if level == 0 else int(math.ceil((taps + 2.5) * scale))
    return {"sigma": target, "level": level, "scale": scale, "dense_sigma": dense_sigma, "taps": taps, "reach": reach}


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


def _clarity_field(log_luma, plan, progress=None):
    scale = plan["scale"]
    base_scale = min(8, scale)
    values = _pool_rows(log_luma, base_scale, progress)
    values = _block_mean(values, scale // base_scale)
    kernel = _clarity_kernel(plan["dense_sigma"], plan["taps"])
    return _dense_blur_axis(_dense_blur_axis(values, kernel, 1), kernel, 0)


def clarity_base(log_luma: np.ndarray, sigma: float) -> np.ndarray:
    plan = clarity_map_plan(sigma)
    scale = plan["scale"]
    height, width = log_luma.shape
    field = _clarity_field(log_luma.astype(np.float32, copy=False), plan)
    if scale == 1:
        return field
    return _bspline_upsample_axis(_bspline_upsample_axis(field, scale, width, 1), scale, height, 0)


def _texture_pyramid(log_luma, diagonal):
    half = _pool_rows(log_luma, 2)
    quarter = _pool_rows(half, 2)
    return {
        "fine": (_texture_blur(half, max(.35, diagonal * .0003), 2), 2),
        "coarse": (_texture_blur(quarter, max(.70, diagonal * .0012), 4), 4),
    }


def _texture_blur(values, sigma, scale):
    import cv2

    radius = _gaussian_box_radius(sigma)
    # Match the variance of the three shipping boxes, after deducting the
    # blur already supplied by cell pooling and bilinear reconstruction.
    dense = math.sqrt(max(.01, radius * (radius + 1) - (scale * scale - 1) / 12 - scale * scale / 6)) / scale
    offsets = np.arange(-math.ceil(4 * dense), math.ceil(4 * dense) + 1, dtype=np.float64)
    weights = np.exp(-.5 * (offsets / dense) ** 2)
    weights = (weights / weights.sum()).astype(np.float32)
    return cv2.sepFilter2D(values, -1, weights, weights, borderType=cv2.BORDER_REFLECT)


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


def _texture_gate_reach(coarse_sigma):
    return max(1, int(math.floor(2 * coarse_sigma + .5)))


def _block_mean(values: np.ndarray, block: int) -> np.ndarray:
    """Average ``block`` x ``block`` cells, repeating the edge where one runs off."""
    if block <= 1:
        return values
    height, width = values.shape
    rows, columns = -(-height // block), -(-width // block)
    padded = np.pad(values, ((0, rows * block - height), (0, columns * block - width)), mode="edge")
    return padded.reshape(rows, block, columns, block).mean(axis=(1, 3), dtype=np.float32)


def _clarity_kernel(sigma: float, taps: int) -> np.ndarray:
    if taps <= 0:
        return np.ones(1, dtype=np.float32)
    offsets = np.arange(-taps, taps + 1, dtype=np.float32)
    kernel = np.exp(np.float32(-0.5) * np.square(offsets / np.float32(sigma)))
    return (kernel / kernel.sum(dtype=np.float32)).astype(np.float32)


def _dense_blur_axis(values: np.ndarray, kernel: np.ndarray, axis: int) -> np.ndarray:
    taps = kernel.size // 2
    if taps == 0:
        return values
    padding = [(0, 0), (0, 0)]
    padding[axis] = (taps, taps)
    padded = np.pad(values, padding, mode="edge")
    size = values.shape[axis]
    result = np.zeros_like(values, dtype=np.float32)
    for tap, weight in enumerate(kernel):
        window = [slice(None), slice(None)]
        window[axis] = slice(tap, tap + size)
        result += padded[tuple(window)] * weight
    return result


def _bspline_upsample_axis(coarse: np.ndarray, scale: int, size: int, axis: int, *, start=0) -> np.ndarray:
    # Pixel centre x sits at (x + 0.5) / scale - 0.5 in coarse texel units.
    position = (np.arange(start, start + size, dtype=np.float64) + 0.5) / scale - 0.5
    base = np.floor(position).astype(np.int64)
    t = (position - base).astype(np.float32)
    weights = (
        (1 - t) ** 3 / 6,
        (3 * t ** 3 - 6 * t ** 2 + 4) / 6,
        (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6,
        t ** 3 / 6,
    )
    shape = [1, 1]
    shape[axis] = -1
    limit = coarse.shape[axis] - 1
    result = np.zeros(coarse.shape[:axis] + (size,) + coarse.shape[axis + 1:], dtype=np.float32)
    for offset, weight in enumerate(weights):
        result += np.take(coarse, np.clip(base - 1 + offset, 0, limit), axis=axis) * weight.reshape(shape)
    return result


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


def _texture_edge_weight(log_luma: np.ndarray, coarse: np.ndarray, coarse_radius: float) -> np.ndarray:
    guide = np.abs(log_luma - coarse).astype(np.float32)
    shifted = np.empty_like(coarse, dtype=np.float32)
    requested_reach = _texture_gate_reach(coarse_radius)

    for axis in (1, 0):
        reach = min(requested_reach, log_luma.shape[axis] - 1)
        if reach <= 0:
            continue
        for direction in (-1, 1):
            if axis == 1 and direction < 0:
                shifted[:, reach:] = coarse[:, :-reach]
                shifted[:, :reach] = coarse[:, :1]
            elif axis == 1:
                shifted[:, :-reach] = coarse[:, reach:]
                shifted[:, -reach:] = coarse[:, -1:]
            elif direction < 0:
                shifted[reach:, :] = coarse[:-reach, :]
                shifted[:reach, :] = coarse[:1, :]
            else:
                shifted[:-reach, :] = coarse[reach:, :]
                shifted[-reach:, :] = coarse[-1:, :]
            np.subtract(coarse, shifted, out=shifted)
            np.abs(shifted, out=shifted)
            np.maximum(guide, shifted, out=guide)

    np.divide(guide, _TEXTURE_EDGE_THRESHOLD_EV, out=guide)
    np.square(guide, out=guide)
    np.negative(guide, out=guide)
    np.exp(guide, out=guide)
    return guide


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
