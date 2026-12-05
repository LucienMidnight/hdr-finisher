"""Spatial support for the Local hue mask and optional Global HSL Feather.

Local hue masks retain the guided selection in ``frontend/hsl-selection-gpu.js``.
The coarse grids are anchored to the frame origin so a padded Local tile can
reproduce the whole-frame result.

Global HSL uses independent colour weights from ``hsl.py``. Here we only
build and sample its optional blurred whole-photo weights. Preview and export
use the same post-geometry coordinates and source-pixel Feather distance.
"""
from contextlib import contextmanager
from dataclasses import dataclass
import math
import cv2
import numpy as np
from .hsl import to_lab, _smooth, _delta
from .pixel_rows import sep_filter_frame_columns

# Same spatial contract as hsl-selection-gpu.js. All work planes are f32.
CELL_SOURCE_PIXELS = 4
FIT_SCALE = 2
FIT_EPSILON = .023
MIN_SCALE = .05
_MOMENT = np.array([4, 8, 5, 8, 4], np.float32) / 29
_COEFF = np.array([1, 4, 1, 4, 1], np.float32) / 11


def _round(value):
    return int(math.floor(value + .5))


@dataclass(frozen=True)
class SelectionGeometry:
    cell: int
    sigma: float
    taps: int
    fit_scale: int
    shift: float
    feather_scale: int
    feather_sigma: float
    feather_taps: int
    feather_mix: float
    shape_mix: float
    detail_gain: float
    reach: int


def _smooth_unit(x):
    x = min(1., max(0., x))
    return x * x * (3 - 2 * x)


def geometry(scale=1.0, *, edge=0, edge_feather=0):
    s = min(1., max(MIN_SCALE, float(scale)))
    cell = max(1, _round(CELL_SOURCE_PIXELS * s))
    sigma = CELL_SOURCE_PIXELS * s / cell
    taps = max(1, math.ceil(4 * sigma))
    shift = float(np.float32(edge * s / FIT_SCALE))
    feather = edge_feather * s
    level = (8 if edge_feather > 24 else 4) if feather > 0 else 0
    spread = feather / 2
    # The input box and the output bilinear tent already spread the mask.
    # For sub-grid fades, mix in only as much of that variance as requested.
    variance = (level**2 - 1) / 12 + level**2 / 6 if level else 0
    feather_sigma = math.sqrt(max(.25, spread**2 - variance)) / level if level else 0.
    feather_taps = math.ceil(4 * feather_sigma)
    feather_mix = min(1., spread**2 / (variance + .25)) if level else 0.
    shape_mix = _smooth_unit(abs(edge) * s + feather)
    detail_gain = 1. - _smooth_unit(feather / 4)

    # Trace a 1D native pixel back through the two coefficient/moment
    # kernels, optional Shift and Feather, and the coarse chroma blur.
    # Periodic on the common lattice; the same bound applies to both axes.
    reach = 0
    for x in range(cell * (level or FIT_SCALE)):
        lo = (2 * x + 1 - FIT_SCALE) // (2 * FIT_SCALE)
        hi = lo + 1
        if level:
            fl = (2 * x + 1 - level) // (2 * level)
            ratio = level // FIT_SCALE
            lo = min(lo, (fl - feather_taps) * ratio)
            hi = max(hi, (fl + 2 + feather_taps) * ratio - 1)
        radius = math.ceil(abs(shift)) + 4
        left, right = FIT_SCALE * (lo - radius), FIT_SCALE * (hi + radius + 1) - 1
        clo = (2 * left + 1 - cell) // (2 * cell) - taps
        chi = (2 * right + 1 - cell) // (2 * cell) + 1 + taps
        reach = max(reach, x - cell * clo, cell * (chi + 1) - 1 - x)
    return SelectionGeometry(cell, sigma, taps, FIT_SCALE, shift, level, feather_sigma,
                             feather_taps, feather_mix, shape_mix, detail_gain, reach)


@dataclass(frozen=True)
class PreparedSelection:
    chroma: np.ndarray       # smoothed coarse relative chroma (a/L, b/L)
    guide: np.ndarray        # log2 Oklab lightness, full resolution
    geometry: SelectionGeometry
    origin: tuple
    scale: float
    frame_width: int | None

    @property
    def shape(self):
        return self.guide.shape


def _cells(length, origin, cell):
    starts = [0] + [i for i in range(1, length) if (origin + i) % cell == 0]
    return np.asarray(starts)


def _coarse_mean(values, origin, cell):
    ys = _cells(values.shape[0], origin[1], cell)
    xs = _cells(values.shape[1], origin[0], cell)
    sums = np.add.reduceat(np.add.reduceat(values, ys, axis=0, dtype=np.float64), xs, axis=1)
    rows = np.diff(np.append(ys, values.shape[0]))
    cols = np.diff(np.append(xs, values.shape[1]))
    return (sums / (rows[:, None] * cols[None, :])[..., None]).astype(np.float32)


def _grid_indices(length, origin, step):
    return np.arange(origin // step, (origin + length - 1) // step + 1)


def _sample(coarse, x, y, step, first):
    """Bilinear from frame cell centres, clamping the outermost samples."""
    def indices(axis, start, size):
        position = axis / step - .5 - start
        base = np.floor(position).astype(np.int64)
        frac = (position - base).astype(np.float32)
        return np.clip(base, 0, size - 1), np.clip(base + 1, 0, size - 1), frac

    y0, y1, fy = indices(y, first[1], coarse.shape[0])
    x0, x1, fx = indices(x, first[0], coarse.shape[1])
    fx = fx[None, :, None] if coarse.ndim == 3 else fx[None, :]
    fy = fy[:, None, None] if coarse.ndim == 3 else fy[:, None]
    top = coarse[y0[:, None], x0] * (1 - fx) + coarse[y0[:, None], x1] * fx
    bottom = coarse[y1[:, None], x0] * (1 - fx) + coarse[y1[:, None], x1] * fx
    return top * (1 - fy) + bottom * fy


def _interpolate(coarse, shape, origin, cell):
    return _sample(coarse, np.arange(shape[1]) + origin[0] + .5,
                   np.arange(shape[0]) + origin[1] + .5, cell,
                   (origin[0] // cell, origin[1] // cell))


def prepare(rgb, scale=1.0, origin=(0, 0), *, frame_width=None):
    """Selection data that depends only on the stage input, not the controls."""
    origin = (int(origin[0]), int(origin[1]))
    lab = to_lab(np.asarray(rgb, dtype=np.float32)[..., :3]).astype(np.float32)
    light = np.maximum(np.abs(lab[..., 0]), 1e-6)
    ab = (lab[..., 1:3] / light[..., None]).astype(np.float32)
    guide = np.log2(np.maximum(light, 1e-4)).astype(np.float32)
    return prepare_fields(ab, guide, scale, origin, frame_width=frame_width)


def prepare_fields(ab, guide, scale=1.0, origin=(0, 0), *, frame_width=None):
    """``prepare`` from relative chroma (a/L, b/L) and log2 lightness."""
    geo = geometry(scale)
    origin = (int(origin[0]), int(origin[1]))
    coarse = _coarse_mean(ab, origin, geo.cell)
    kernel = np.exp(-.5 * (np.arange(-geo.taps, geo.taps + 1) / geo.sigma) ** 2)
    kernel = (kernel / kernel.sum()).astype(np.float32)
    coarse = _filter_columns(coarse, kernel, origin[0], frame_width, geo.cell)
    # No bright-spot protection: small bright spots follow their surroundings
    # (Steve, 2026-10-27; excluding them left harsh dots when darkening).
    return PreparedSelection(coarse, guide, geo, origin, min(1, max(MIN_SCALE, float(scale))), frame_width)


def _filter_columns(field, kernel, left, width, step):
    if width is None:
        return cv2.sepFilter2D(field, -1, kernel, kernel, borderType=cv2.BORDER_REFLECT)
    return sep_filter_frame_columns(field, kernel, kernel, cv2.BORDER_REFLECT,
                                    left // step, -(-width // step))


def _qualify(chroma, ranges, floor):
    hue = np.degrees(np.arctan2(chroma[..., 1], chroma[..., 0]))
    inc = np.zeros_like(hue)
    exc = np.zeros_like(hue)
    for r in ranges:
        w = 1 - _smooth(r.width, r.width + r.feather, np.abs(_delta(hue, r.center)))
        if r.subtract:
            exc = np.maximum(exc, w)
        else:
            inc = np.maximum(inc, w)
    return (inc * (1 - exc) * _smooth(floor, floor + .04, np.linalg.norm(chroma, axis=-1))).astype(np.float32)


def _fit(prepared, qualified, edge_detail):
    guide, (ox, oy), cell = prepared.guide, prepared.origin, prepared.geometry.cell
    gy = _grid_indices(guide.shape[0], oy, FIT_SCALE)
    gx = _grid_indices(guide.shape[1], ox, FIT_SCALE)
    first = (ox // cell, oy // cell)
    p = _sample(qualified, gx * 2 + 1, gy * 2 + 1, cell, first)
    i, ii, ip = (np.zeros_like(p) for _ in range(3))
    for dy in range(2):
        y = np.clip(gy * 2 + dy, oy, oy + guide.shape[0] - 1)
        for dx in range(2):
            x = np.clip(gx * 2 + dx, ox, ox + guide.shape[1] - 1)
            light = guide[(y - oy)[:, None], x - ox]
            i += light
            ii += light * light
            ip += light * _sample(qualified, x + .5, y + .5, cell, first)
    i *= .25
    ii *= .25
    ip *= .25

    def average(field, kernel):
        return _filter_columns(field, kernel, ox, prepared.frame_width, FIT_SCALE)

    mean_i, mean_p = average(i, _MOMENT), average(p, _MOMENT)
    variance = np.maximum(average(ii, _MOMENT) - mean_i * mean_i, 0)
    eps = np.float32(FIT_EPSILON * 10 ** ((50 - edge_detail) / 25))
    a = ((average(ip, _MOMENT) - mean_i * mean_p) / (variance + eps)
         if edge_detail else np.zeros_like(mean_i))
    b = mean_p - a * mean_i
    return i, average(a, _COEFF), average(b, _COEFF), gx, gy


def _shift(field, edge):
    radius = abs(edge)
    lo, hi = math.floor(radius), math.ceil(radius)
    fraction = np.float32(radius - lo)
    op = cv2.dilate if edge >= 0 else cv2.erode
    for axis in (0, 1):
        def morph(r):
            kernel = np.ones((1, 2*r+1) if axis == 0 else (2*r+1, 1), np.uint8)
            return op(field, kernel, borderType=cv2.BORDER_REFLECT)
        field = morph(lo) if lo == hi else morph(lo) * (1 - fraction) + morph(hi) * fraction
    return field


def _gate(chroma, ranges, floor):
    permitted = _smooth(floor, floor + .04, np.linalg.norm(chroma, axis=-1))
    excluded = [r for r in ranges if r.subtract]
    if excluded:
        hue = np.degrees(np.arctan2(chroma[..., 1], chroma[..., 0]))
        ignore = np.zeros_like(hue)
        for r in excluded:
            ignore = np.maximum(ignore, 1 - _smooth(
                r.width, r.width + r.feather, np.abs(_delta(hue, r.center))))
        permitted *= 1 - ignore
    return permitted


def _feather(field, gx, gy, geo, frame_width):
    ratio = geo.feather_scale // FIT_SCALE
    xf = _grid_indices(len(gx), gx[0], ratio) * ratio
    yf = _grid_indices(len(gy), gy[0], ratio) * ratio
    pooled = np.zeros((len(yf), len(xf)), np.float32)
    for dy in range(ratio):
        y = np.clip(yf + dy, gy[0], gy[-1]) - gy[0]
        for dx in range(ratio):
            x = np.clip(xf + dx, gx[0], gx[-1]) - gx[0]
            pooled += field[y[:, None], x]
    pooled *= 1 / ratio**2
    x = np.arange(-geo.feather_taps, geo.feather_taps + 1)
    kernel = np.exp(-.5 * (x / geo.feather_sigma)**2)
    kernel = (kernel / kernel.sum()).astype(np.float32)
    return _filter_columns(pooled, kernel, gx[0] * FIT_SCALE, frame_width, geo.feather_scale)


def select(prepared, ranges, floor=.02, *, edge=0, edge_feather=0, edge_detail=50):
    """Fit on the half grid, shape coverage there, and reconstruct once."""
    geo = geometry(prepared.scale, edge=edge, edge_feather=edge_feather)
    guide, origin = prepared.guide, prepared.origin
    qualified = _qualify(prepared.chroma, ranges, floor)
    i, a, b, gx, gy = _fit(prepared, qualified, edge_detail)
    blurred = None
    if geo.shape_mix:
        fitted = np.clip(a * i + b, 0, 1)
        shifted = _shift(fitted, geo.shift) if geo.shift else fitted
        cell = geo.cell
        ab = _sample(prepared.chroma, gx * 2 + 1, gy * 2 + 1, cell,
                     (origin[0] // cell, origin[1] // cell))
        gated = np.minimum(shifted, _gate(ab, ranges, floor))
        # Anchor the shaped fit at the shifted/gated value. On the edge of
        # the allowed range (and as Feather widens), drop its native slope.
        gain = geo.detail_gain * _smooth(0., .04, gated) * _smooth(0., .04, 1 - gated)
        shaped_a = a * gain
        t = np.float32(geo.shape_mix)
        a = a * (1 - t) + shaped_a * t
        b = b * (1 - t) + (gated - shaped_a * i) * t
        if geo.feather_scale:
            blurred = _feather(gated, gx, gy, geo, prepared.frame_width)

    # Bounded row bands avoid several native-sized temporary arrays.
    out = np.empty_like(guide)
    nx = np.arange(guide.shape[1]) + origin[0] + .5
    for top in range(0, len(guide), 128):
        bottom = min(len(guide), top + 128)
        ny = np.arange(top, bottom) + origin[1] + .5
        first = (gx[0], gy[0])
        value = _sample(a, nx, ny, FIT_SCALE, first) * guide[top:bottom]
        value += _sample(b, nx, ny, FIT_SCALE, first)
        if blurred is not None:
            level = geo.feather_scale
            smooth = _sample(blurred, nx, ny, level, (origin[0] // level, origin[1] // level))
            value += np.float32(geo.feather_mix) * (smooth - _sample(gated, nx, ny, FIT_SCALE, first))
        out[top:bottom] = np.clip(value, 0, 1)
    return out


def hue_ranges(leaf):
    """Local hue-mask controls as one ordinary HSL range (the only adapter)."""
    from .hsl import HSLRange
    return [HSLRange(center=leaf.hue_center, width=leaf.hue_width, feather=leaf.hue_smoothness)]


def select_hue(prepared, leaf):
    """Local hue controls; combine/invert/opacity belongs to the mask owner."""
    if leaf.hue_center is None:
        return np.zeros(prepared.shape, np.float32)
    return select(prepared, hue_ranges(leaf), leaf.saturation_floor, edge=leaf.edge,
                  edge_feather=leaf.edge_feather, edge_detail=leaf.edge_detail)


# Feather extends only the low-frequency weight; the native weight stays exact.
# The fixed whole-photo edge is independent of the current zoom or delivery tile.
FRAME_MAP_EDGE = 1024


def frame_map_recipes(branch):
    from .hsl import recipe_active

    active = [channel.recipe for channel in branch.hsl.channels
              if branch.hsl_section_enabled and recipe_active(channel.recipe)]
    return active if any(r.edge_feather > 0 for r in active) else []


@contextmanager
def native_frame_source(source, geometry, *, is_current=None):
    """Borrow an indexed view, or spool warped native pixels in bounded rows."""
    from .finishing import (
        _crop_bounds, _oriented_view, apply_geometry_region, geometry_output_dimensions,
        geometry_resample_stage,
    )
    if geometry is None:
        yield source
        return
    if geometry_resample_stage(geometry) == "index":
        oriented = _oriented_view(source, geometry)
        left, top, right, bottom = _crop_bounds(oriented.shape[1], oriented.shape[0], geometry)
        yield oriented[top:bottom, left:right]
        return

    # Rotated/warped pictures need native geometry samples before filtering as
    # well. Spool bounded bands instead of holding a second native frame in RAM.
    from tempfile import TemporaryDirectory
    from pathlib import Path
    from .config import proof_scratch_root
    from .delivery_frames import DeliveryFrame
    from .preview import ResizeCancelled

    width, height = geometry_output_dimensions(source.shape[1], source.shape[0], geometry)
    ranges = {}

    def bands():
        for top in range(0, height, 64):
            if is_current is not None and not is_current():
                raise ResizeCancelled("A newer source replaced this resize.")
            yield apply_geometry_region(source, geometry, (0, top, width, min(top + 64, height)),
                                        range_cache=ranges, range_cache_key="hsl-map")

    with TemporaryDirectory(prefix="hsl-frame-map-", dir=proof_scratch_root()) as directory:
        frame = DeliveryFrame(Path(directory) / "geometry.rgb", (height, width, source.shape[2]))
        frame.write(bands())
        with frame.map("r") as pixels:
            yield pixels


def compact_frame_source(source, geometry=None, *, long_edge=FRAME_MAP_EDGE, is_current=None):
    """Resize the native, post-geometry picture without copying a native RGB frame."""
    from .finishing import geometry_resample_stage
    from .preview import downsample_image

    with native_frame_source(source, geometry, is_current=is_current) as pixels:
        result = downsample_image(pixels, long_edge, is_current=is_current, bounded=True)
        if result is pixels and geometry is not None and geometry_resample_stage(geometry) != "index":
            return result.copy()  # The temporary mapped frame closes here.
        return result


def build_frame_maps(source, reference, adjustments, kind, color_context, source_pixel_scale, *,
                     geometry_fixed=True, source_filter=None, is_current=None):
    from .finishing import geometry_output_dimensions
    from .models import PreviewKind
    from .hsl_sampling import capture_stage_input

    creative = PreviewKind.HDR if kind == PreviewKind.SDR and adjustments.sdr.linked_to_hdr else kind
    recipes = frame_map_recipes(getattr(adjustments, creative.value))
    if not recipes:
        return None
    authored = creative == PreviewKind.SDR and adjustments.sdr.use_authored_base and reference is not None
    geometry = None if geometry_fixed else adjustments.shared.geometry
    pixels = reference if authored else source
    height, width = pixels.shape[:2]
    edge = max(width, height) if geometry is None else max(geometry_output_dimensions(width, height, geometry))
    small = compact_frame_source(pixels, geometry, is_current=is_current)
    if source_filter is not None:
        small = source_filter(small, authored)
    scale = source_pixel_scale * max(small.shape[:2]) / edge
    stage = capture_stage_input(small, adjustments, creative, reference=small if authored else None,
                                color_context=color_context, source_pixel_scale=scale, geometry_fixed=True)
    return maps_from_stage(stage, recipes, creative, scale)


def maps_from_stage(stage, recipes, creative, scale):
    from .color import acescg_to_linear_srgb
    from .models import PreviewKind

    pixels = acescg_to_linear_srgb(stage) if creative == PreviewKind.HDR else stage
    from .hsl import _selection_from_lab, to_lab

    lab = to_lab(pixels[..., :3])
    return tuple(blur_feather(_selection_from_lab(lab, recipe.ranges, True)[0], recipe.edge_feather * scale)
                 if recipe.edge_feather > 0 else None for recipe in recipes)


def blur_feather(weight, radius):
    """Separable fractional box, with a gentle onset below one map pixel."""
    field = weight.astype(np.float32)
    whole = math.floor(radius)
    fraction = np.float32(radius - whole)
    count = np.float32(1 + 2 * radius)
    for axis in (1, 0):
        offsets = np.arange(field.shape[axis], dtype=np.intp)
        total = field.copy()
        for distance in range(1, whole + 2):
            w = fraction if distance > whole else np.float32(1)
            if w == 0:
                break
            total += (np.take(field, (offsets - distance).clip(0, len(offsets) - 1), axis=axis)
                      + np.take(field, (offsets + distance).clip(0, len(offsets) - 1), axis=axis)) * w
        field = total / count
    return field * np.float32(min(1, radius))


def sample_frame_map(field, shape, frame_shape, origin):
    """Bilinear coverage at frame-relative pixel centres, including strips."""
    h, w = shape
    frame_h, frame_w = frame_shape
    mh, mw = field.shape
    left, top = origin
    def axis(count, offset, full, size):
        position = (np.arange(offset, offset + count, dtype=np.float32) + np.float32(.5)) * np.float32(size / full) - np.float32(.5)
        start = np.floor(position).astype(np.intp)
        weight = position - start.astype(np.float32)
        return start.clip(0, size - 1), (start + 1).clip(0, size - 1), weight
    x0, x1, xw = axis(w, left, frame_w, mw)
    y0, y1, yw = axis(h, top, frame_h, mh)
    upper = field[y0[:, None], x0] * (1 - xw) + field[y0[:, None], x1] * xw
    lower = field[y1[:, None], x0] * (1 - xw) + field[y1[:, None], x1] * xw
    return upper * (1 - yw[:, None]) + lower * yw[:, None]
