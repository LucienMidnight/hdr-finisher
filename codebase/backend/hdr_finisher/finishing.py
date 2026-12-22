from __future__ import annotations

from .export_timing import timed as _timed_stage
import math
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from collections import deque

import numpy as np

from .models import GeometryAdjustments, OutputFinishingSettings, PerspectiveGuideLine, PreviewKind
from .pixel_rows import render_rows, resize_plane, row_slices


@_timed_stage("geometry")
def apply_geometry(image: np.ndarray, geometry: GeometryAdjustments, *, screen: bool = False) -> np.ndarray:
    """Apply the one shared, destructive geometry stage without inventing pixels."""
    crop = geometry.crop
    neutral_crop = crop.x == 0.0 and crop.y == 0.0 and crop.width == 1.0 and crop.height == 1.0
    # Straighten (owned by Crop & Rotate) and perspective_rotate (owned by the
    # guided Perspective correction) are two independently-authored rotations
    # that compose into a single roll, the same way darktable and Lightroom
    # keep their manual straighten and guided-upright rotation separate but
    # apply them as one combined transform.
    total_roll = geometry.straighten_angle + geometry.perspective_rotate
    if (
        geometry.rotation == 0
        and not geometry.flip_horizontal
        and not geometry.flip_vertical
        and total_roll == 0.0
        and geometry.perspective_horizontal == 0.0
        and geometry.perspective_vertical == 0.0
        and neutral_crop
    ):
        return image

    result = image.astype(np.float32, copy=True)
    if geometry.rotation:
        # Persist positive quarter turns as clockwise, matching the editor labels.
        result = np.rot90(result, k=(-geometry.rotation // 90) % 4).copy()
    if geometry.flip_horizontal:
        result = np.flip(result, axis=1).copy()
    if geometry.flip_vertical:
        result = np.flip(result, axis=0).copy()
    if geometry.perspective_horizontal or geometry.perspective_vertical:
        result = _warp_perspective_to_valid_pixels(
            result,
            total_roll,
            geometry.perspective_horizontal,
            geometry.perspective_vertical,
            screen=screen,
        )
    elif total_roll:
        result = _rotate_to_valid_pixels(result, total_roll)

    height, width = result.shape[:2]
    left = int(np.clip(round(crop.x * width), 0, width - 1))
    top = int(np.clip(round(crop.y * height), 0, height - 1))
    right = int(np.clip(round((crop.x + crop.width) * width), left + 1, width))
    bottom = int(np.clip(round((crop.y + crop.height) * height), top + 1, height))
    return np.ascontiguousarray(result[top:bottom, left:right], dtype=np.float32)


def geometry_is_identity(geometry: GeometryAdjustments) -> bool:
    """Whether ``apply_geometry`` returns its input unchanged."""
    crop = geometry.crop
    return (geometry.rotation == 0 and not geometry.flip_horizontal and not geometry.flip_vertical
            and geometry.straighten_angle + geometry.perspective_rotate == 0.0
            and geometry.perspective_horizontal == 0.0 and geometry.perspective_vertical == 0.0
            and crop.x == 0.0 and crop.y == 0.0 and crop.width == 1.0 and crop.height == 1.0)


@_timed_stage("geometry")
def apply_geometry_to_frame(source, geometry: GeometryAdjustments, path):
    from contextlib import nullcontext
    from .delivery_frames import DeliveryFrame
    from .export_timing import tick

    source_map = source.map("r") if isinstance(source, DeliveryFrame) else nullcontext(source)
    with source_map as pixels:
        width, height = geometry_output_dimensions(pixels.shape[1], pixels.shape[0], geometry)
        frame = DeliveryFrame(path, (height, width, pixels.shape[2]))
        if geometry_resample_stage(geometry) == "index":
            oriented = _oriented_view(pixels, geometry)
            left, top, right, bottom = _crop_bounds(oriented.shape[1], oriented.shape[0], geometry)

            def bands():
                for rows in row_slices(height):
                    end = rows.stop or height
                    yield oriented[top + (rows.start or 0):top + end, left:right]
                    tick(end, height)

            frame.write(bands())
        else:
            with frame.map("w+") as output:
                for channel in range(pixels.shape[2]):
                    output[..., channel:channel + 1] = apply_geometry(pixels[..., channel:channel + 1], geometry)
                    tick(channel + 1, pixels.shape[2])
    return frame


def _oriented_view(image: np.ndarray, geometry: GeometryAdjustments) -> np.ndarray:
    """Return the quarter-turn and flip stage as a view, allocating nothing.

    ``apply_geometry`` copies after each of these steps. The values are the
    same either way, so a region extraction can stay lazy here and copy only
    the window it was asked for.
    """
    result = image
    if geometry.rotation:
        result = np.rot90(result, k=(-geometry.rotation // 90) % 4)
    if geometry.flip_horizontal:
        result = np.flip(result, axis=1)
    if geometry.flip_vertical:
        result = np.flip(result, axis=0)
    return result


def _crop_bounds(width: int, height: int, geometry: GeometryAdjustments) -> tuple[int, int, int, int]:
    """The same crop rounding ``apply_geometry`` applies to its final stage."""
    crop = geometry.crop
    left = int(np.clip(round(crop.x * width), 0, width - 1))
    top = int(np.clip(round(crop.y * height), 0, height - 1))
    right = int(np.clip(round((crop.x + crop.width) * width), left + 1, width))
    bottom = int(np.clip(round((crop.y + crop.height) * height), top + 1, height))
    return left, top, right, bottom


def _quarter_roll_view(oriented: np.ndarray, angle: float) -> np.ndarray:
    height, width = oriented.shape[:2]
    rotated = np.rot90(oriented, k=int(angle / 90) % 4)
    rotated_height, rotated_width = rotated.shape[:2]
    safe_width, safe_height = _largest_rotated_rectangle(width, height, math.radians(abs(angle)))
    safe_width = max(1, min(math.floor(safe_width) - 4, rotated_width))
    safe_height = max(1, min(math.floor(safe_height) - 4, rotated_height))
    left = (rotated_width - safe_width) // 2
    top = (rotated_height - safe_height) // 2
    return rotated[top:top + safe_height, left:left + safe_width]


def geometry_resample_stage(geometry: GeometryAdjustments) -> str:
    """Name the resampling stage a region extraction has to cross.

    ``index`` needs no resampling at all, so a region is pure slicing.
    ``perspective`` is a projective map and ``roll`` an affine one; both are
    evaluated for one window.
    """
    if geometry.perspective_horizontal or geometry.perspective_vertical:
        return "perspective"
    if geometry.straighten_angle + geometry.perspective_rotate:
        return "roll"
    return "index"


def apply_geometry_region(
    image: np.ndarray,
    geometry: GeometryAdjustments,
    rect: tuple[int, int, int, int] | None = None,
    range_cache: dict | None = None,
    range_cache_key: object | None = None,
    *,
    parallel: bool = False,
) -> np.ndarray:
    """Extract one post-geometry output rectangle.

    ``rect`` is ``(left, top, right, bottom)`` in the coordinate space of
    ``apply_geometry(image, geometry)``; ``None`` means the whole output. The
    result is required to equal the corresponding slice of the full-frame path,
    which ``tests/test_geometry_region.py`` asserts directly.

    PRD 5.4: the backend must extract a post-geometry output region without
    first constructing the complete transformed frame. Every stage meets that:
    ``roll`` and ``perspective`` resample only the window, from only the source
    pixels the window samples.

    The full-frame path clips each resampled channel to the range of the whole
    source channel, so a window needs those two numbers per channel.
    ``range_cache`` holds them for one source across requests; without it every
    tile scans the whole source again. ``range_cache_key`` names the source.

    ``parallel`` shares the cores, for the interactive preview: channels at
    once, and a wide window in narrow pieces (equal within float32 rounding).
    Export strips already run beside each other.
    """
    oriented = _oriented_view(image, geometry)
    stage = geometry_resample_stage(geometry)
    total_roll = geometry.straighten_angle + geometry.perspective_rotate

    if stage == "index":
        left, top, right, bottom = _crop_bounds(oriented.shape[1], oriented.shape[0], geometry)
        window = _clamp_rect(rect, right - left, bottom - top)
        return np.ascontiguousarray(
            oriented[top + window[1] : top + window[3], left + window[0] : left + window[2]],
            dtype=np.float32,
        )

    if stage == "roll":
        height, width = oriented.shape[:2]
        roll = _roll_stage(width, height, total_roll)
        if roll is None:
            rotated = _quarter_roll_view(oriented, total_roll)
            left, top, right, bottom = _crop_bounds(rotated.shape[1], rotated.shape[0], geometry)
            window = _clamp_rect(rect, right - left, bottom - top)
            return np.ascontiguousarray(
                rotated[top + window[1] : top + window[3], left + window[0] : left + window[2]],
                dtype=np.float32,
            )
        matrix, safe_left, safe_top, safe_width, safe_height = roll
        left, top, right, bottom = _crop_bounds(safe_width, safe_height, geometry)
        window = _clamp_rect(rect, right - left, bottom - top)
        offset_x = safe_left + left + window[0]
        offset_y = safe_top + top + window[1]
        xx, xy, cx, yx, yy, cy = matrix
        coefficients = (xx, xy, xx * offset_x + xy * offset_y + cx,
                        yx, yy, yx * offset_x + yy * offset_y + cy, 0.0, 0.0)
        return _resample_window(
            oriented,
            coefficients,
            (window[2] - window[0], window[3] - window[1]),
            _channel_ranges(image, range_cache, range_cache_key),
            projective=False,
            parallel=parallel,
        )

    return _warp_perspective_region(
        oriented, geometry, total_roll, rect, _channel_ranges(image, range_cache, range_cache_key), parallel
    )


def _channel_ranges(
    image: np.ndarray,
    cache: dict | None = None,
    key: object | None = None,
) -> tuple[tuple[float, float], ...]:
    """Each channel's minimum and maximum over the whole source.

    The entry holds the array it was measured on and is accepted only for the
    same memory: a source level can be a new view of the same pixels on every
    request, and scanning a 42 MP photo for each tile cost 90 ms. A key describes the request, but two different bases can share
    one -- an SDR-matched base and an authored SDR reference are both
    "linear-srgb" at the same epoch -- and clipping one to the other's range
    would be silent corruption. Holding the base also keeps it alive, so
    neither test can meet recycled memory. Single entry: it is replaced, not
    accumulated.
    """
    def pixels(array: np.ndarray) -> tuple:
        return array.__array_interface__["data"][0], array.shape, array.strides, array.dtype

    cacheable = cache is not None and key is not None
    cached = cache.get(key) if cacheable else None
    if cached is not None and (cached[0] is image or pixels(cached[0]) == pixels(image)):
        return cached[1]
    lows = np.full(image.shape[2], np.inf)
    highs = np.full(image.shape[2], -np.inf)
    for top in range(0, len(image), 256):
        band = image[top:top + 256]
        for index in range(image.shape[2]):
            lows[index] = np.minimum(lows[index], np.min(band[..., index]))
            highs[index] = np.maximum(highs[index], np.max(band[..., index]))
    ranges = tuple((float(low), float(high)) for low, high in zip(lows, highs))
    if cacheable:
        cache.clear()
        cache[key] = (image, ranges)
    return ranges


def _roll_stage(
    width: int, height: int, angle_degrees: float
) -> tuple[tuple[float, ...], int, int, int, int] | None:
    """``Image.rotate(expand=True)`` and the safe inset, as arithmetic.

    Returns Pillow's output-pixel to input-pixel affine for the expanded
    frame, and the inset rectangle ``_rotate_to_valid_pixels`` keeps of it as
    ``(left, top, width, height)``. ``None`` for a multiple of a quarter turn,
    which Pillow transposes instead of resampling.
    """
    angle = angle_degrees % 360.0
    if angle in (0.0, 90.0, 180.0, 270.0):
        return None
    radians = -math.radians(angle)
    matrix = [
        round(math.cos(radians), 15), round(math.sin(radians), 15), 0.0,
        round(-math.sin(radians), 15), round(math.cos(radians), 15), 0.0,
    ]

    def transform(x: float, y: float) -> tuple[float, float]:
        a, b, c, d, e, f = matrix
        return a * x + b * y + c, d * x + e * y + f

    center_x, center_y = width / 2.0, height / 2.0
    matrix[2], matrix[5] = transform(-center_x, -center_y)
    matrix[2] += center_x
    matrix[5] += center_y
    corners = [transform(x, y) for x, y in ((0, 0), (width, 0), (width, height), (0, height))]
    xs = [corner[0] for corner in corners]
    ys = [corner[1] for corner in corners]
    expanded_width = math.ceil(max(xs)) - math.floor(min(xs))
    expanded_height = math.ceil(max(ys)) - math.floor(min(ys))
    matrix[2], matrix[5] = transform(-(expanded_width - width) / 2.0, -(expanded_height - height) / 2.0)
    safe_width, safe_height = _largest_rotated_rectangle(width, height, math.radians(abs(angle_degrees)))
    safe_width = max(1, min(int(math.floor(safe_width)) - 4, expanded_width))
    safe_height = max(1, min(int(math.floor(safe_height)) - 4, expanded_height))
    return (
        tuple(matrix),
        (expanded_width - safe_width) // 2,
        (expanded_height - safe_height) // 2,
        safe_width,
        safe_height,
    )


_PARALLEL_WINDOW_WIDTH = 1024


def _resample_window(
    oriented: np.ndarray,
    coefficients: tuple[float, ...],
    size: tuple[int, int],
    ranges: tuple[tuple[float, float], ...],
    *,
    projective: bool,
    parallel: bool = False,
) -> np.ndarray:
    """Pillow's bicubic for one output window, from the source it samples.

    ``coefficients`` are Pillow's eight output-to-input terms for the window
    (the last two zero for an affine map). A projective image of a rectangle
    is bounded by its corners, so only that part of the source, with the
    kernel's reach, is handed to Pillow rather than every channel whole.
    """
    try:
        from PIL import Image
    except ImportError as exc:  # pragma: no cover - Pillow is required
        raise RuntimeError("Pillow is required for geometry resampling") from exc

    width, height = size
    k = coefficients
    if parallel and width > _PARALLEL_WINDOW_WIDTH:
        # Narrow pieces read a smaller source block each and share the cores.
        step = math.ceil(width / math.ceil(width / _PARALLEL_WINDOW_WIDTH))

        def piece(left: int) -> None:
            right = min(width, left + step)
            divisor = k[6] * left + 1.0
            moved = (k[0], k[1], k[0] * left + k[2], k[3], k[4], k[3] * left + k[5], k[6], k[7])
            result[:, left:right] = _resample_window(
                oriented, tuple(value / divisor for value in moved), (right - left, height), ranges, projective=projective
            )

        result = np.empty((height, width, oriented.shape[2]), dtype=np.float32)
        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(piece, range(0, width, step)))
        return result
    xs: list[float] = []
    ys: list[float] = []
    for x, y in ((0.5, 0.5), (width - 0.5, 0.5), (0.5, height - 0.5), (width - 0.5, height - 0.5)):
        divisor = k[6] * x + k[7] * y + 1.0
        xs.append((k[0] * x + k[1] * y + k[2]) / divisor)
        ys.append((k[3] * x + k[4] * y + k[5]) / divisor)
    source_height, source_width = oriented.shape[:2]
    left = top = 0
    right, bottom = source_width, source_height
    if all(math.isfinite(value) for value in (*xs, *ys)):
        # Four pixels clear the kernel, so an interior edge of this block is
        # never clamped to or treated as outside the image.
        block_left = max(0, math.floor(min(xs)) - 4)
        block_top = max(0, math.floor(min(ys)) - 4)
        block_right = min(source_width, math.ceil(max(xs)) + 4)
        block_bottom = min(source_height, math.ceil(max(ys)) + 4)
        if block_right > block_left and block_bottom > block_top:
            left, top, right, bottom = block_left, block_top, block_right, block_bottom
    if left or top:
        k = (
            k[0] - left * k[6], k[1] - left * k[7], k[2] - left,
            k[3] - top * k[6], k[4] - top * k[7], k[5] - top,
            k[6], k[7],
        )
    method = Image.Transform.PERSPECTIVE if projective else Image.Transform.AFFINE
    data = tuple(k) if projective else tuple(k[:6])

    def resample(index: int) -> np.ndarray:
        source = np.ascontiguousarray(oriented[top:bottom, left:right, index], dtype=np.float32)
        transformed = Image.fromarray(source).transform(
            (width, height),
            method,
            data,
            resample=Image.Resampling.BICUBIC,
            fillcolor=0.0,
        )
        # The full-frame path clips against the whole channel's range, so the
        # window must use the same bounds rather than its own local extremes.
        low, high = ranges[index]
        return np.clip(np.asarray(transformed, dtype=np.float32), low, high)

    count = oriented.shape[2]
    channels = _each_channel(oriented[top:bottom, left:right], resample) if parallel else [resample(i) for i in range(count)]
    return np.ascontiguousarray(np.stack(channels, axis=-1), dtype=np.float32)


def _clamp_rect(
    rect: tuple[int, int, int, int] | None,
    width: int,
    height: int,
) -> tuple[int, int, int, int]:
    if rect is None:
        return 0, 0, width, height
    left = int(np.clip(int(rect[0]), 0, max(0, width - 1)))
    top = int(np.clip(int(rect[1]), 0, max(0, height - 1)))
    right = int(np.clip(int(rect[2]), left + 1, width))
    bottom = int(np.clip(int(rect[3]), top + 1, height))
    return left, top, right, bottom


def _warp_perspective_region(
    oriented: np.ndarray,
    geometry: GeometryAdjustments,
    total_roll: float,
    rect: tuple[int, int, int, int] | None,
    ranges: tuple[tuple[float, float], ...],
    parallel: bool = False,
) -> np.ndarray:
    """Evaluate the projective map for one output window only."""
    height, width = oriented.shape[:2]
    inverse = _perspective_inverse_matrix(
        width, height, total_roll, geometry.perspective_horizontal, geometry.perspective_vertical
    )
    safe_left, safe_top, safe_right, safe_bottom = _perspective_safe_rectangle(
        width,
        height,
        round(float(total_roll), 6),
        round(float(geometry.perspective_horizontal), 6),
        round(float(geometry.perspective_vertical), 6),
    )
    crop_left, crop_top, crop_right, crop_bottom = _crop_bounds(
        safe_right - safe_left, safe_bottom - safe_top, geometry
    )
    window = _clamp_rect(rect, crop_right - crop_left, crop_bottom - crop_top)

    # Translate the output origin into the homography so Pillow renders only
    # this window. Output pixel (0, 0) of the window is warped-frame pixel
    # (offset_x, offset_y).
    offset_x = safe_left + crop_left + window[0]
    offset_y = safe_top + crop_top + window[1]
    if offset_x == 0 and offset_y == 0:
        # Composing with an identity translation and renormalizing perturbs the
        # coefficients in the last float bits. Skip it so a window anchored at
        # the warped origin stays bit-identical to the full-frame path.
        shifted = inverse
    else:
        translation = np.array(
            [[1.0, 0.0, float(offset_x)], [0.0, 1.0, float(offset_y)], [0.0, 0.0, 1.0]],
            dtype=np.float64,
        )
        shifted = inverse @ translation
        shifted = shifted / shifted[2, 2]
    coefficients = tuple(float(value) for value in shifted.ravel()[:8])
    return _resample_window(
        oriented, coefficients, (window[2] - window[0], window[3] - window[1]), ranges, projective=True,
        parallel=parallel,
    )


def geometry_coordinate_map(
    width: int,
    height: int,
    geometry: GeometryAdjustments,
) -> tuple[tuple[float, ...], tuple[float, ...], int, int]:
    """Return normalized output/source homographies from the exact geometry path."""
    indexed = geometry_resample_stage(geometry) == "index"
    if indexed:
        oriented_width, oriented_height = (height, width) if geometry.rotation in (90, 270) else (width, height)
        left, top, right, bottom = _crop_bounds(oriented_width, oriented_height, geometry)
        output_width, output_height = right - left, bottom - top
    else:
        output_width, output_height = geometry_output_dimensions(width, height, geometry)

    # Fit a projective map against interior pixel centers after running the
    # coordinate ramps through the real image operation. This keeps Pillow's
    # pixel-center convention, safe inset, crop rounding, flips, and quarter
    # turns in the same contract as the rendered frame.
    sample_x = np.unique(np.linspace(1, max(1, output_width - 2), 7).round().astype(int))
    sample_y = np.unique(np.linspace(1, max(1, output_height - 2), 7).round().astype(int))
    sample_x = np.clip(sample_x, 0, output_width - 1)
    sample_y = np.clip(sample_y, 0, output_height - 1)
    grid_x, grid_y = np.meshgrid(sample_x, sample_y)
    output_u = (grid_x.ravel().astype(np.float64) + 0.5) / max(output_width, 1)
    output_v = (grid_y.ravel().astype(np.float64) + 0.5) / max(output_height, 1)
    if indexed:
        # Select the same float32 coordinate-ramp values as the full image
        # operation, without constructing or copying its whole coordinate frame.
        x, y = grid_x.ravel() + left, grid_y.ravel() + top
        if geometry.flip_horizontal:
            x = oriented_width - 1 - x
        if geometry.flip_vertical:
            y = oriented_height - 1 - y
        if geometry.rotation == 90:
            x, y = y, height - 1 - x
        elif geometry.rotation == 180:
            x, y = width - 1 - x, height - 1 - y
        elif geometry.rotation == 270:
            x, y = width - 1 - y, x
        samples = np.column_stack(((x.astype(np.float32) + np.float32(.5)) / max(width, 1),
                                   (y.astype(np.float32) + np.float32(.5)) / max(height, 1))).astype(np.float64)
    else:
        samples = _coordinate_ramp_samples(width, height, geometry, grid_x.ravel(), grid_y.ravel())
    source_u = samples[:, 0]
    source_v = samples[:, 1]
    zeros = np.zeros_like(output_u)
    ones = np.ones_like(output_u)
    design = np.vstack(
        (
            np.column_stack((output_u, output_v, ones, zeros, zeros, zeros, -source_u * output_u, -source_u * output_v)),
            np.column_stack((zeros, zeros, zeros, output_u, output_v, ones, -source_v * output_u, -source_v * output_v)),
        )
    )
    targets = np.concatenate((source_u, source_v))
    coefficients, *_ = np.linalg.lstsq(design, targets, rcond=None)
    output_to_source_matrix = np.array(
        [
            [coefficients[0], coefficients[1], coefficients[2]],
            [coefficients[3], coefficients[4], coefficients[5]],
            [coefficients[6], coefficients[7], 1.0],
        ],
        dtype=np.float64,
    )
    source_to_output_matrix = np.linalg.inv(output_to_source_matrix)
    output_to_source_matrix /= output_to_source_matrix[2, 2]
    source_to_output_matrix /= source_to_output_matrix[2, 2]
    output_to_source = tuple(float(value) for value in output_to_source_matrix.ravel())
    source_to_output = tuple(float(value) for value in source_to_output_matrix.ravel())
    return output_to_source, source_to_output, output_width, output_height


def _coordinate_ramp_samples(
    width: int, height: int, geometry: GeometryAdjustments, xs: np.ndarray, ys: np.ndarray
) -> np.ndarray:
    """Source coordinates at the given output pixels, read through the real
    resample one pixel at a time.

    Running whole coordinate ramps through the geometry cost as much as
    correcting the photograph (2.5 s at 42 MP) for the 49 pixels the fit reads.
    The ramps are broadcast views, so nothing image-sized is allocated either.
    """
    ramp_x = (np.arange(width, dtype=np.float32) + np.float32(0.5)) / max(width, 1)
    ramp_y = (np.arange(height, dtype=np.float32) + np.float32(0.5)) / max(height, 1)
    total_roll = geometry.straighten_angle + geometry.perspective_rotate
    if geometry_resample_stage(geometry) == "roll" and total_roll % 90.0 == 0.0:
        def sample(ramp: np.ndarray) -> np.ndarray:
            oriented = _oriented_view(np.broadcast_to(ramp, (height, width)), geometry)
            rotated = _quarter_roll_view(oriented, total_roll)
            left, top, _, _ = _crop_bounds(rotated.shape[1], rotated.shape[0], geometry)
            return rotated[ys + top, xs + left]

        return np.column_stack((sample(ramp_x), sample(ramp_y[:, None]))).astype(np.float64)
    samples = np.empty((xs.size, 2), dtype=np.float64)
    for channel, (values, shape) in enumerate(((ramp_x, (1, width, 1)), (ramp_y, (height, 1, 1)))):
        ramp = np.broadcast_to(values.reshape(shape), (height, width, 1))
        # The resample clips to the whole channel's range, which a ramp states.
        ranges = {"ramp": (ramp, ((float(values.min()), float(values.max())),))}
        for row, (x, y) in enumerate(zip(xs.tolist(), ys.tolist())):
            samples[row, channel] = apply_geometry_region(ramp, geometry, (x, y, x + 1, y + 1), ranges, "ramp")[0, 0, 0]
    return samples


def geometry_output_dimensions(width: int, height: int, geometry: GeometryAdjustments) -> tuple[int, int]:
    """Resolve full-resolution geometry dimensions without allocating an image."""
    if geometry.rotation in (90, 270):
        width, height = height, width
    total_roll = geometry.straighten_angle + geometry.perspective_rotate
    if geometry.perspective_horizontal or geometry.perspective_vertical:
        left, top, right, bottom = _perspective_safe_rectangle(
            width, height, round(total_roll, 6),
            round(geometry.perspective_horizontal, 6), round(geometry.perspective_vertical, 6),
        )
        width, height = right - left, bottom - top
    elif total_roll:
        safe_width, safe_height = _largest_rotated_rectangle(width, height, math.radians(abs(total_roll)))
        width, height = max(1, math.floor(safe_width) - 4), max(1, math.floor(safe_height) - 4)
    crop = geometry.crop
    left = min(width - 1, max(0, round(crop.x * width)))
    top = min(height - 1, max(0, round(crop.y * height)))
    right = min(width, max(left + 1, round((crop.x + crop.width) * width)))
    bottom = min(height, max(top + 1, round((crop.y + crop.height) * height)))
    return right - left, bottom - top


def _perspective_solve_dimensions(width: int, height: int) -> tuple[int, int]:
    scale = min(1.0, 256 / max(width, height, 1))
    return max(32, int(round(width * scale))), max(32, int(round(height * scale)))


def perspective_guide_transform(
    width: int, height: int, before: GeometryAdjustments, after: GeometryAdjustments,
) -> tuple[float, ...]:
    """Keep applied guides anchored to the same source lines after a solve."""
    width, height = _perspective_solve_dimensions(width, height)
    inverse, _, _, _ = geometry_coordinate_map(width, height, before)
    _, forward, _, _ = geometry_coordinate_map(width, height, after)
    transform = np.asarray(forward).reshape(3, 3) @ np.asarray(inverse).reshape(3, 3)
    transform /= transform[2, 2]
    return tuple(float(value) for value in transform.ravel())


def solve_perspective_guides(
    width: int,
    height: int,
    geometry: GeometryAdjustments,
    vertical_guides: list[PerspectiveGuideLine],
    horizontal_guides: list[PerspectiveGuideLine],
) -> tuple[float, float, float, float]:
    """Solve bounded perspective and roll values for user-authored guide pairs."""
    solve_width, solve_height = _perspective_solve_dimensions(width, height)
    base_output_to_source, _base_source_to_output, _base_width, _base_height = geometry_coordinate_map(
        solve_width, solve_height, geometry
    )
    base_inverse = np.asarray(base_output_to_source, dtype=np.float64).reshape(3, 3)

    source_guides: list[tuple[str, np.ndarray, np.ndarray]] = []
    for orientation, guides in (("vertical", vertical_guides), ("horizontal", horizontal_guides)):
        for guide in guides:
            start = _homogeneous_point(base_inverse, guide.start.x, guide.start.y)
            end = _homogeneous_point(base_inverse, guide.end.x, guide.end.y)
            source_guides.append((orientation, start, end))

    variable_names = []
    if horizontal_guides:
        variable_names.append("perspective_horizontal")
    if vertical_guides:
        variable_names.append("perspective_vertical")
    variable_names.append("perspective_rotate")
    keystone_names = {"perspective_horizontal", "perspective_vertical"}
    values = np.array([float(getattr(geometry, name)) for name in variable_names], dtype=np.float64)
    bounds = np.array([100.0 if name in keystone_names else 45.0 for name in variable_names])
    steps = np.array([0.25 if name in keystone_names else 0.05 for name in variable_names])

    def residuals(candidate_values: np.ndarray) -> np.ndarray:
        candidate = geometry.model_copy(deep=True)
        for name, value in zip(variable_names, candidate_values, strict=True):
            setattr(candidate, name, float(value))
        _candidate_output_to_source, candidate_source_to_output, output_width, output_height = geometry_coordinate_map(
            solve_width, solve_height, candidate
        )
        forward = np.asarray(candidate_source_to_output, dtype=np.float64).reshape(3, 3)
        result: list[float] = []
        for orientation, source_start, source_end in source_guides:
            start = _homogeneous_point(forward, source_start[0], source_start[1])
            end = _homogeneous_point(forward, source_end[0], source_end[1])
            dx = (end[0] - start[0]) * output_width
            dy = (end[1] - start[1]) * output_height
            angle = math.degrees(math.atan2(dx, dy)) if orientation == "vertical" else math.degrees(math.atan2(dy, dx))
            result.append((angle + 90.0) % 180.0 - 90.0)
        return np.asarray(result, dtype=np.float64)

    damping = 1e-3
    for _iteration in range(18):
        residual = residuals(values)
        if float(np.max(np.abs(residual))) <= 0.25:
            break
        jacobian = np.empty((residual.size, values.size), dtype=np.float64)
        for index, step in enumerate(steps):
            shifted = values.copy()
            shifted[index] = np.clip(shifted[index] + step, -bounds[index], bounds[index])
            actual_step = shifted[index] - values[index]
            if abs(actual_step) < 1e-9:
                shifted[index] = np.clip(values[index] - step, -bounds[index], bounds[index])
                actual_step = shifted[index] - values[index]
            jacobian[:, index] = (residuals(shifted) - residual) / actual_step
        normal = jacobian.T @ jacobian + np.eye(values.size) * damping
        try:
            delta = np.linalg.solve(normal, -(jacobian.T @ residual))
        except np.linalg.LinAlgError as exc:
            raise ValueError("Perspective guides do not define a stable correction.") from exc
        trial = np.clip(values + delta, -bounds, bounds)
        if np.linalg.norm(residuals(trial)) < np.linalg.norm(residual):
            values = trial
            damping = max(1e-6, damping * 0.5)
        else:
            damping = min(1e3, damping * 8.0)

    final_residual = residuals(values)
    maximum_residual = float(np.max(np.abs(final_residual)))
    if not np.all(np.isfinite(values)) or maximum_residual > 0.25:
        raise ValueError("The selected guides cannot be aligned within the supported correction range.")
    solved = {name: float(value) for name, value in zip(variable_names, values, strict=True)}
    return (
        solved.get("perspective_horizontal", float(geometry.perspective_horizontal)),
        solved.get("perspective_vertical", float(geometry.perspective_vertical)),
        solved["perspective_rotate"],
        maximum_residual,
    )


def _homogeneous_point(matrix: np.ndarray, x: float, y: float) -> np.ndarray:
    mapped = matrix @ np.array([float(x), float(y), 1.0], dtype=np.float64)
    if abs(mapped[2]) < 1e-10:
        raise ValueError("Perspective correction maps a guide outside the finite image plane.")
    return mapped[:2] / mapped[2]


def _warp_perspective_to_valid_pixels(
    image: np.ndarray,
    straighten_angle: float,
    horizontal: float,
    vertical: float,
    *, screen: bool = False,
) -> np.ndarray:
    """Apply one float32 projective resample and discard every padded edge."""
    try:
        from PIL import Image
    except ImportError as exc:  # pragma: no cover - Pillow is required
        raise RuntimeError("Pillow is required for perspective correction") from exc

    height, width = image.shape[:2]
    inverse = _perspective_inverse_matrix(width, height, straighten_angle, horizontal, vertical)
    coefficients = tuple(float(value) for value in inverse.ravel()[:8])

    def warp(index: int) -> np.ndarray:
        source = image[..., index].astype(np.float32, copy=False)
        transformed = Image.fromarray(source).transform(
            (width, height),
            Image.Transform.PERSPECTIVE,
            coefficients,
            resample=Image.Resampling.BICUBIC,
            fillcolor=0.0,
        )
        channel = np.asarray(transformed, dtype=np.float32)
        return np.clip(channel, float(np.min(source)), float(np.max(source)))

    if screen and width * height <= 6_000_000:
        # Screen images and their masks use disjoint output bands on all cores.
        # Export retains the original serial/channel path and memory behavior.
        from .cpu_budget import CpuExecutor, logical_cpus
        bands = max(1, min(height, (logical_cpus() + image.shape[2] - 1) // image.shape[2]))
        result = np.empty(image.shape, dtype=np.float32)
        sources = [image[..., index].astype(np.float32, copy=False) for index in range(image.shape[2])]
        pictures = [Image.fromarray(source) for source in sources]
        ranges = [(float(np.min(source)), float(np.max(source))) for source in sources]
        def band(item):
            index, top, bottom = item
            shifted = inverse.copy()
            shifted[:, 2] += inverse[:, 1] * top
            shifted /= shifted[2, 2]
            transformed = pictures[index].transform((width, bottom-top), Image.Transform.PERSPECTIVE,
                tuple(float(value) for value in shifted.ravel()[:8]), resample=Image.Resampling.BICUBIC, fillcolor=0.0)
            result[top:bottom, :, index] = np.clip(np.asarray(transformed, dtype=np.float32), *ranges[index])
        with CpuExecutor() as pool:
            list(pool.map(band, [(index, height*i//bands, height*(i+1)//bands)
                for index in range(image.shape[2]) for i in range(bands)]))
    else:
        result = np.stack(_each_channel(image, warp), axis=-1)
    left, top, right, bottom = _perspective_safe_rectangle(
        width,
        height,
        round(float(straighten_angle), 6),
        round(float(horizontal), 6),
        round(float(vertical), 6),
    )
    return np.ascontiguousarray(result[top:bottom, left:right], dtype=np.float32)


def _perspective_inverse_matrix(
    width: int,
    height: int,
    straighten_angle: float,
    horizontal: float,
    vertical: float,
) -> np.ndarray:
    """Return Pillow's output-pixel to input-pixel homography."""
    width_scale = max(float(width), 1.0)
    height_scale = max(float(height), 1.0)
    to_normalized = np.array([[1.0 / width_scale, 0.0, 0.0], [0.0, 1.0 / height_scale, 0.0], [0.0, 0.0, 1.0]])
    to_pixels = np.array([[width_scale, 0.0, 0.0], [0.0, height_scale, 0.0], [0.0, 0.0, 1.0]])
    center = np.array([[1.0, 0.0, -0.5], [0.0, 1.0, -0.5], [0.0, 0.0, 1.0]])
    uncenter = np.array([[1.0, 0.0, 0.5], [0.0, 1.0, 0.5], [0.0, 0.0, 1.0]])

    # Screen coordinates have positive Y downward. Match Pillow's positive
    # counter-clockwise editor semantics used by the existing Straighten path.
    angle = math.radians(float(straighten_angle))
    cosine = math.cos(angle)
    sine = math.sin(angle)
    # Normalized X/Y have different pixel scales on a non-square image.
    # Compensate them so roll remains a rigid rotation in pixel coordinates.
    rotation = np.array([
        [cosine, sine * height_scale / width_scale, 0.0],
        [-sine * width_scale / height_scale, cosine, 0.0],
        [0.0, 0.0, 1.0],
    ])
    projective = np.array(
        [
            [1.0, 0.0, 0.0],
            [0.0, 1.0, 0.0],
            [0.45 * float(horizontal) / 100.0, 0.45 * float(vertical) / 100.0, 1.0],
        ]
    )
    forward = to_pixels @ uncenter @ projective @ rotation @ center @ to_normalized
    inverse = np.linalg.inv(forward)
    inverse /= inverse[2, 2]
    return inverse


@lru_cache(maxsize=128)
def _perspective_safe_rectangle(
    width: int,
    height: int,
    straighten_angle: float,
    horizontal: float,
    vertical: float,
) -> tuple[int, int, int, int]:
    """Find a conservative maximal valid rectangle on a bounded mask proxy."""
    try:
        from PIL import Image
    except ImportError as exc:  # pragma: no cover
        raise RuntimeError("Pillow is required for perspective correction") from exc

    scale = min(1.0, 512.0 / max(width, height, 1))
    proxy_width = max(8, int(round(width * scale)))
    proxy_height = max(8, int(round(height * scale)))
    inverse = _perspective_inverse_matrix(proxy_width, proxy_height, straighten_angle, horizontal, vertical)
    coefficients = tuple(float(value) for value in inverse.ravel()[:8])
    mask = Image.new("F", (proxy_width, proxy_height), 1.0).transform(
        (proxy_width, proxy_height),
        Image.Transform.PERSPECTIVE,
        coefficients,
        resample=Image.Resampling.BICUBIC,
        fillcolor=0.0,
    )
    valid = np.asarray(mask, dtype=np.float32) >= np.float32(0.99999)
    proxy_rect = _largest_true_rectangle(valid)
    if proxy_rect is None:
        raise ValueError("Perspective correction is too strong to retain a valid image area.")
    left, top, right, bottom = proxy_rect
    # A three-proxy-pixel inset is deliberately conservative: bicubic support
    # must never sample the padded exterior in a full-resolution export.
    inset = 3
    left = min(right - 1, left + inset)
    top = min(bottom - 1, top + inset)
    right = max(left + 1, right - inset)
    bottom = max(top + 1, bottom - inset)
    x_scale = width / proxy_width
    y_scale = height / proxy_height
    full_left = min(width - 1, max(0, int(math.ceil(left * x_scale))))
    full_top = min(height - 1, max(0, int(math.ceil(top * y_scale))))
    full_right = min(width, max(full_left + 1, int(math.floor(right * x_scale))))
    full_bottom = min(height, max(full_top + 1, int(math.floor(bottom * y_scale))))
    return full_left, full_top, full_right, full_bottom


def _largest_true_rectangle(mask: np.ndarray) -> tuple[int, int, int, int] | None:
    """Return the largest all-true axis-aligned rectangle as exclusive bounds."""
    if mask.ndim != 2 or not np.any(mask):
        return None
    heights = np.zeros(mask.shape[1], dtype=np.int32)
    best_area = 0
    best: tuple[int, int, int, int] | None = None
    for row in range(mask.shape[0]):
        heights = np.where(mask[row], heights + 1, 0)
        stack: list[tuple[int, int]] = []
        for column in range(mask.shape[1] + 1):
            current = int(heights[column]) if column < mask.shape[1] else 0
            start = column
            while stack and stack[-1][1] > current:
                start_index, bar_height = stack.pop()
                area = bar_height * (column - start_index)
                if area > best_area:
                    best_area = area
                    best = (start_index, row + 1 - bar_height, column, row + 1)
                start = start_index
            if not stack or stack[-1][1] < current:
                stack.append((start, current))
    return best


def _each_channel(image: np.ndarray, resample) -> list[np.ndarray]:
    """Resample colour channels at once; Pillow releases the GIL, so the
    values are the same as one at a time, only computed on more cores.

    Screen-sized pictures only: a full-size export keeps one channel's Pillow
    copies in flight at a time, so its peak memory does not grow."""
    count = image.shape[2]
    if count == 1 or image.shape[0] * image.shape[1] > 6_000_000:
        return [resample(index) for index in range(count)]
    with ThreadPoolExecutor(max_workers=count) as pool:
        return list(pool.map(resample, range(count)))


def _rotate_to_valid_pixels(image: np.ndarray, angle_degrees: float) -> np.ndarray:
    try:
        from PIL import Image
    except ImportError as exc:  # pragma: no cover - Pillow is a required runtime dependency
        raise RuntimeError("Pillow is required for straightening") from exc

    height, width = image.shape[:2]

    def rotate(index: int) -> np.ndarray:
        source = image[..., index].astype(np.float32, copy=False)
        rotated = Image.fromarray(source).rotate(
            float(angle_degrees), resample=Image.Resampling.BICUBIC, expand=True, fillcolor=0.0
        )
        channel = np.asarray(rotated, dtype=np.float32)
        return np.clip(channel, float(np.min(source)), float(np.max(source)))

    result = np.stack(_each_channel(image, rotate), axis=-1)
    safe_width, safe_height = _largest_rotated_rectangle(width, height, math.radians(abs(angle_degrees)))
    # Bicubic support reaches two samples beyond the nominal coordinate. Keep a
    # two-pixel inset on each edge so even the resampling kernel sees source
    # pixels only; this is what guarantees there are no synthesized corners.
    safe_width = max(1, min(int(math.floor(safe_width)) - 4, result.shape[1]))
    safe_height = max(1, min(int(math.floor(safe_height)) - 4, result.shape[0]))
    left = (result.shape[1] - safe_width) // 2
    top = (result.shape[0] - safe_height) // 2
    return np.ascontiguousarray(result[top : top + safe_height, left : left + safe_width], dtype=np.float32)


def _largest_rotated_rectangle(width: int, height: int, angle: float) -> tuple[float, float]:
    """Largest centered axis-aligned rectangle containing only rotated source pixels."""
    if width <= 0 or height <= 0:
        return 0.0, 0.0
    sin_a = abs(math.sin(angle))
    cos_a = abs(math.cos(angle))
    if sin_a < 1e-9:
        return float(width), float(height)
    width_is_longer = width >= height
    side_long = float(width if width_is_longer else height)
    side_short = float(height if width_is_longer else width)
    if side_short <= 2.0 * sin_a * cos_a * side_long or abs(sin_a - cos_a) < 1e-9:
        half_short = 0.5 * side_short
        safe_width = half_short / sin_a if width_is_longer else half_short / cos_a
        safe_height = half_short / cos_a if width_is_longer else half_short / sin_a
    else:
        cos_2a = cos_a * cos_a - sin_a * sin_a
        safe_width = (width * cos_a - height * sin_a) / cos_2a
        safe_height = (height * cos_a - width * sin_a) / cos_2a
    return abs(safe_width), abs(safe_height)


def resolve_output_dimensions(
    width: int, height: int, settings: OutputFinishingSettings
) -> tuple[int, int]:
    if settings.resize_mode == "original":
        return width, height
    if settings.resize_mode == "long_edge":
        scale = float(settings.long_edge) / max(width, height)
    else:
        scale = min(float(settings.width) / width, float(settings.height) / height)
    if settings.prevent_enlargement:
        scale = min(1.0, scale)
    return max(1, int(round(width * scale))), max(1, int(round(height * scale)))


@_timed_stage("output_finishing")
def apply_output_finishing(
    image: np.ndarray, settings: OutputFinishingSettings, kind: PreviewKind,
    *, target_size: tuple[int, int] | None = None,
) -> np.ndarray:
    height, width = image.shape[:2]
    target_width, target_height = target_size or resolve_output_dimensions(width, height, settings)
    result = image
    if (target_width, target_height) != (width, height):
        result = _resize_lanczos(result, target_width, target_height)
    if settings.sharpening != "off":
        result = _edge_aware_multiscale_sharpen(result, settings.sharpening, kind)
    # The caller's final HDR limiter / SDR gamut mapper owns the ceiling.
    return render_rows(result, lambda part, _: np.nan_to_num(part, nan=0.0, posinf=0.0, neginf=0.0)
                       .astype(np.float32, copy=False))


def _resize_lanczos(image: np.ndarray, width: int, height: int) -> np.ndarray:
    result = np.empty((height, width, image.shape[2]), dtype=np.float32)
    for index in range(image.shape[2]):
        _resize_lanczos_channel(image[..., index], width, height, out=result[..., index])
    return result


def _resize_lanczos_channel(source, width, height, *, out=None):
    try:
        from PIL import Image
    except ImportError as exc:  # pragma: no cover
        raise RuntimeError("Pillow is required for export resizing") from exc
    source = source.astype(np.float32, copy=False)
    resized = resize_plane(Image.fromarray(source), (width, height), Image.Resampling.LANCZOS)
    return np.clip(np.asarray(resized, dtype=np.float32), float(np.min(source)), float(np.max(source)), out=out)


def _edge_aware_multiscale_sharpen(image: np.ndarray, strength: str, kind: PreviewKind) -> np.ndarray:
    if float(np.max(image) - np.min(image)) <= 1e-7:
        return image
    output = np.empty(image.shape, dtype=np.float32)
    changed = False
    for rows, pixels, active in _multiscale_sharpen_bands(image, strength, kind):
        output[rows] = pixels
        changed |= active
    return output if changed else image


def _multiscale_sharpen_bands(image, strength, kind):
    amounts = {
        "subtle": (0.22, 0.08),
        "standard": (0.38, 0.14),
        "strong": (0.58, 0.22),
    }
    fine_amount, medium_amount = amounts[strength]
    if image.flags.c_contiguous:
        luma = (_luminance(image[rows], kind) for rows in row_slices(len(image)))
    else:
        luma_plane = _luminance(image, kind)
        luma = (luma_plane[rows] for rows in row_slices(len(image)))
    source_luma, signal_luma = _fork_bands(luma, 2)
    signal, next_signal, blur_source, fine_source = _fork_bands((_sharpen_signal(part, kind) for part in signal_luma), 4)
    fine_base, medium_input, medium_source = _fork_bands(_sharpen_box_bands(blur_source, 1), 3)
    fine, residual_source = _fork_bands((source - base for source, base in zip(fine_source, fine_base)), 2)
    medium_base, next_medium = _fork_bands(_sharpen_box_bands(medium_source, 2), 2)
    next(next_medium, None)
    next(next_signal, None)
    residual = _sharpen_box_bands((np.abs(part) for part in residual_source), 1)
    top = 0
    previous = None
    for luma_part, signal_part, fine_part, medium_in, medium_out, residual_part in zip(
        source_luma, signal, fine, medium_input, medium_base, residual,
    ):
        following_medium = next(next_medium, None)
        following_signal = next(next_signal, None)
        bottom = top + len(signal_part)
        detail, active = _sharpen_detail(signal_part, fine_part, medium_in, medium_out, residual_part,
            fine_amount, medium_amount, medium_out[-1:] if following_medium is None else following_medium[:1])
        extent = np.concatenate((signal_part[:1] if previous is None else previous, signal_part,
                                 signal_part[-1:] if following_signal is None else following_signal[:1]))
        local_min, local_max = _local_extrema(extent)
        rows = slice(top, bottom)
        yield rows, _finish_sharpen_rows(image[rows], luma_part, signal_part, detail,
                                         kind, strength, local_min[1:-1], local_max[1:-1]), active
        previous = signal_part[-1:].copy()
        top = bottom


@_timed_stage("output_finishing")
def finish_delivery_frame(source, settings, kind, directory, target_size):
    """Run the same finishing kernels with file-backed intermediate frames."""
    from contextlib import ExitStack
    from .delivery_frames import DeliveryFrame
    from .export_timing import tick

    width, height = target_size
    resize = source.shape[:2] != (height, width)
    sharpen = settings.sharpening != "off"
    passes = (4 if resize else 0) + (2 if sharpen else 0) + 1
    done = 0
    if resize:
        result = DeliveryFrame(directory / "resized.rgb", (height, width, 3))
        planes = []
        with source.map("r") as pixels:
            for channel in range(3):
                plane = DeliveryFrame(directory / f"resized-{channel}.f32", (height, width))
                plane.check_space()
                _resize_lanczos_channel(pixels[..., channel], width, height).tofile(plane.path)
                planes.append(plane)
                done += 1
                tick(done, passes)

        def interleave():
            with ExitStack() as maps:
                channels = [maps.enter_context(plane.map("r")) for plane in planes]
                for rows in row_slices(height):
                    yield np.stack([channel[rows] for channel in channels], axis=-1)
                    tick(done * height + rows.stop, passes * height)

        result.write(interleave())
        for plane in planes:
            plane.path.unlink()
        source.path.unlink()
        source = result
        done += 1

    if sharpen:
        low, high = np.float32(np.inf), np.float32(-np.inf)
        with source.map("r") as pixels:
            for rows in row_slices(height):
                low = np.minimum(low, np.min(pixels[rows]))
                high = np.maximum(high, np.max(pixels[rows]))
                tick(done * height + rows.stop, passes * height)
            done += 1
            if not float(high - low) <= 1e-7:
                changed = False

                def sharpened():
                    nonlocal changed
                    for rows, band, active in _multiscale_sharpen_bands(pixels, settings.sharpening, kind):
                        changed |= active
                        yield band
                        tick(done * height + rows.stop, passes * height)

                result = DeliveryFrame(directory / "sharpened.rgb", source.shape)
                result.write(sharpened())
            else:
                result, changed = source, False
        if changed:
            source.path.unlink()
            source = result
        elif result is not source:
            result.path.unlink()
        done += 1

    with source.map("r+") as pixels:
        for rows in row_slices(height):
            np.nan_to_num(pixels[rows], copy=False, nan=0.0, posinf=0.0, neginf=0.0)
            tick(done * height + rows.stop, passes * height)
    return source


def _sharpen_signal(source_luma, kind):
    if kind == PreviewKind.HDR:
        return np.log2(np.maximum(source_luma, 1e-7) / np.float32(0.18))
    return _srgb_encode(np.maximum(source_luma, 0.0))


def _sharpen_detail(signal, fine, fine_base, medium_base, residual, fine_amount, medium_amount, middle_next):
    medium = fine_base - medium_base
    gradient_x = np.abs(np.diff(medium_base, axis=1, append=medium_base[:, -1:]))
    gradient_y = np.abs(np.diff(medium_base, axis=0, append=middle_next))
    structure = np.sqrt(gradient_x * gradient_x + gradient_y * gradient_y)
    # Coherent structure wins over stochastic residuals, while ordinary texture
    # retains a conservative floor. Flat fields remain exactly unchanged.
    mask = np.clip(0.18 + 2.8 * structure / (structure + residual + 1e-6), 0.0, 1.0)
    mask = np.where((np.abs(fine) + np.abs(medium)) > 1e-7, mask, 0.0).astype(np.float32)
    detail = mask * (np.float32(fine_amount) * fine + np.float32(medium_amount) * medium)
    return detail, bool(np.any(np.abs(detail) > 1e-7))


def _finish_sharpen_rows(image, source_luma, signal, detail, kind, strength, local_min, local_max):
    allowance = np.float32(0.12 if strength != "strong" else 0.18) * (local_max - local_min)
    sharpened = np.clip(signal + detail, local_min - allowance, local_max + allowance)
    if kind == PreviewKind.HDR:
        target_luma = np.float32(0.18) * np.exp2(np.clip(sharpened, -32.0, 16.0))
    else:
        target_luma = _srgb_decode(np.maximum(sharpened, 0.0))
    gain = np.ones_like(source_luma, dtype=np.float32)
    # A flat pixel has no sharpening correction. Preserve its headroom even
    # when other pixels do have detail (same per-pixel rule as GPU finishing).
    np.divide(target_luma, source_luma, out=gain,
              where=(source_luma > 1e-7) & (np.abs(sharpened - signal) > 1e-7))
    return image.astype(np.float32, copy=False) * gain[..., None]


def _luminance(image: np.ndarray, kind: PreviewKind) -> np.ndarray:
    weights = np.array([0.2722287, 0.6740818, 0.0536895], dtype=np.float32) if kind == PreviewKind.HDR else np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    return np.einsum("...c,c->...", image[..., :3], weights, optimize=False).astype(np.float32)


def _fork_bands(source, count):
    """Share streaming inputs, releasing each band once every consumer reads it."""
    waiting = tuple(deque() for _ in range(count))

    def consume(own):
        while True:
            if own:
                yield own.popleft()
            else:
                band = next(source, None)
                if band is None:
                    return
                for other in waiting:
                    if other is not own:
                        other.append(band)
                yield band

    return tuple(consume(queue) for queue in waiting)


def _sharpen_box_bands(bands, radius):
    """Keep the original float32 vertical prefix, including at strip seams."""
    current = next(bands)
    history = np.zeros((radius + 1, current.shape[1]), dtype=np.float32)
    history[1:] = current[:1]
    np.cumsum(history, axis=0, out=history)
    width = 2 * radius + 1
    while current is not None:
        following = next(bands, None)
        ahead = current[:0] if following is None else following[:radius]
        if len(ahead) < radius:
            edge = current[-1:] if following is None else following[-1:]
            ahead = np.concatenate((ahead, np.repeat(edge, radius - len(ahead), axis=0)))
        prefix = np.concatenate((history, current, ahead))
        np.cumsum(prefix[radius:], axis=0, out=prefix[radius:])
        history = prefix[len(current):len(current) + radius + 1].copy()
        vertical = (prefix[width:] - prefix[:-width]) / np.float32(width)
        padded = np.pad(vertical, ((0, 0), (radius, radius)), mode="edge")
        horizontal = np.empty((len(vertical), padded.shape[1] + 1), dtype=np.float32)
        horizontal[:, 0] = 0
        np.cumsum(padded, axis=1, out=horizontal[:, 1:])
        yield (horizontal[:, width:] - horizontal[:, :-width]) / np.float32(width)
        current = following


def _local_extrema(signal: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    padded = np.pad(signal, 1, mode="edge")
    neighborhoods = [padded[y : y + signal.shape[0], x : x + signal.shape[1]] for y in range(3) for x in range(3)]
    return np.minimum.reduce(neighborhoods), np.maximum.reduce(neighborhoods)


def _srgb_encode(value: np.ndarray) -> np.ndarray:
    clipped = np.maximum(value, 0.0)
    return np.where(clipped <= 0.0031308, clipped * 12.92, 1.055 * np.power(clipped, 1.0 / 2.4) - 0.055).astype(np.float32)


def _srgb_decode(value: np.ndarray) -> np.ndarray:
    clipped = np.maximum(value, 0.0)
    return np.where(clipped <= 0.04045, clipped / 12.92, np.power((clipped + 0.055) / 1.055, 2.4)).astype(np.float32)
