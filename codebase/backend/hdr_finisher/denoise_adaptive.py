"""Adaptive denoise: a shift-invariant wavelet against a measured noise model.

The picture is split into five undecimated B3-spline ("a trous") bands in an
orthonormal luminance/opponent-colour basis. Each band coefficient is scaled by
a local Wiener gain -- how much of its neighbourhood's energy exceeds the noise
expected there -- so texture well above the noise survives and flat areas are
cleaned.

The noise expected at a pixel comes from a model measured on the picture
itself:

    variance(y) = c * y^2 + a * y + b          (y = scene-linear luminance)

``a`` is shot noise, ``b`` read noise and ``c`` relative noise, which is how
Monte Carlo render noise scales. Per band and per colour component a factor
turns that per-pixel sigma into the band's own noise level, which is what lets
one model describe sharpened exports, demosaiced raws and renders alike.

Everything is done in linear light against a per-pixel noise map rather than
through a variance-stabilising transform. That keeps the filter exactly neutral
where it removes nothing: at zero strength the output is the input.

Tiling is exact. The coarsest band reaches ``2 * (1 + 2 + 4 + 8 + 16)`` = 62
pixels and the Wiener window three more, so a tile computed from a scratch
region ``TILE_MARGIN`` wider on every side, with reflection applied only at the
frame's own edges, equals the whole-frame result over the tile. The WebGPU
preview implements the same arithmetic and the same edge rule.
"""

from __future__ import annotations

from .denoise_defaults import CLEAN_GRAIN_STRONGER_MOTTLE_DEFAULT
from .export_timing import timed as _timed_stage
import os
from .cpu_budget import CpuExecutor, native_threads
from dataclasses import dataclass
from math import copysign, isfinite, sqrt
from statistics import NormalDist
from threading import Lock
from contextvars import ContextVar

_ESTIMATION_WORKERS = ContextVar("denoise_estimation_workers", default=None)

import numpy as np

from . import denoise_filters

ALGORITHM_VERSION = "adaptive-atrous-v1"
MEASUREMENT_VERSION = "adaptive-measure-informative-v4"
CALIBRATION_RULES = {
    "zero_relative": float(32 * np.finfo(np.float32).eps),
    "zero_fraction": 0.25,
    "min_blocks": 8,
    "variance_floor": 0.02,
    "fit_tie_epsilon": 1e-12,
    "flat_quantile": 0.25,
    "band_quantile": 0.10,
}
ACESCG_LUMINANCE = np.asarray((0.2722287, 0.6740818, 0.0536895), dtype=np.float32)
LEVELS = 5
WIENER_RADIUS = 3
TILE_SIZE = 512
TILE_MARGIN = 66
B3 = np.asarray((1.0, 4.0, 6.0, 4.0, 1.0), dtype=np.float32) / np.float32(16.0)
OPPONENT = np.asarray(
    (
        (1.0 / np.sqrt(3.0), 1.0 / np.sqrt(3.0), 1.0 / np.sqrt(3.0)),
        (1.0 / np.sqrt(2.0), 0.0, -1.0 / np.sqrt(2.0)),
        (1.0 / np.sqrt(6.0), -2.0 / np.sqrt(6.0), 1.0 / np.sqrt(6.0)),
    ),
    dtype=np.float32,
)
# Band 1 relative to band 0 ranges from ~0.17 (sharpened exports) through 0.23
# (white noise) to ~0.5-0.6 (demosaiced raw); it is measured and clamped to this
# range. Beyond band 1, noise decays per band by about the larger of 0.45 and
# that ratio: white noise and exports at 0.45, clumpy raw noise more slowly
# (DSC00264's colour noise at ~0.6), which is why a fixed 0.45 left its
# 8-16 px patches under-treated.
BAND_RATIO_RANGE = (0.15, 0.6)
COARSE_DECAY_RANGE = (0.45, 0.65)
# Noise that clumps -- a demosaic's maze in deep shadow above all -- reads at
# the same typical level as grain but has many more neighbourhoods far above
# it, and the Wiener gain keeps those whole, as scattered crosses. So bands 0
# and 1 are raised by how far the top of their local noise energy reaches in
# flat areas compared with white noise read the same way. Plain grain reads 1.
# Clumping can only be told from texture where the picture is flat, so the
# correction fades out when too little of the frame is: a busy scene keeps the
# base estimate rather than having its texture read as noise.
TAIL_QUANTILE = 0.99
TAIL_FACTOR_RANGE = (1.0, 4.0)
TAIL_EVIDENCE_RANGE = (0.005, 0.02)
TAIL_MIN_SAMPLES = 2000
TAIL_QUIET_QUANTILE = 0.9
# Estimation reads at most this many pixels, as evenly spaced tiles, so the
# analysis cost of a 42 MP export is bounded like that of a preview.
ESTIMATION_TILE = 256
ESTIMATION_MAX_TILES = 64


@dataclass(frozen=True)
class AdaptiveNoiseModel:
    a: float
    b: float
    c: float
    # [component (Y, C1, C2)][band], in units of the per-pixel model sigma.
    band_sigmas: tuple[tuple[float, ...], ...]

    def as_dict(self) -> dict:
        return {
            "algorithm_version": ALGORITHM_VERSION,
            "a": self.a,
            "b": self.b,
            "c": self.c,
            "band_sigmas": [list(row) for row in self.band_sigmas],
        }

    @classmethod
    def from_dict(cls, value: dict) -> AdaptiveNoiseModel:
        if value["algorithm_version"] != ALGORITHM_VERSION:
            raise ValueError("Unknown adaptive noise algorithm.")
        model = cls(*(float(value[name]) for name in ("a", "b", "c")),
                    tuple(tuple(float(sigma) for sigma in row) for row in value["band_sigmas"]))
        model._check()
        return model

    def _check(self):
        if (len(self.band_sigmas) != 3 or any(len(row) != LEVELS for row in self.band_sigmas)
                or not all(isfinite(value) and value >= 0 for value in
                           (self.a, self.b, self.c, *(s for row in self.band_sigmas for s in row)))):
            raise ValueError("Invalid adaptive noise model.")

    def with_gain(self, gain: float) -> AdaptiveNoiseModel:
        # Y' = gain * Y and variance' = gain² * variance.
        return AdaptiveNoiseModel(self.a * gain, self.b * gain * gain, self.c, self.band_sigmas)


def _max_variance_ratio(curve, basis):
    """Conservative bound for the ratio of two variance curves on Y >= 0."""
    if curve == basis:
        return 1.0
    low = next(i for i, value in enumerate(basis) if value)
    high = max(i for i, value in enumerate(basis) if value)
    if any(curve[:low]) or any(curve[high+1:]):
        return float("inf")
    size = max(*curve, *basis)
    n, d = [tuple(value / size for value in row) for row in (curve, basis)]

    def ratio_at(y):
        return ((n[2]*y + n[1])*y + n[0]) / ((d[2]*y + d[1])*y + d[0])

    # Use Y in [0, 1] and 1/Y in [0, 1] so evaluation never squares a
    # huge luminance. Endpoints use the first nonzero term of the basis.
    # The filter clamps variance just above zero. When only the numerator
    # is clamped, its ratio cannot exceed its value at zero; clamping only
    # the denominator can only reduce the ratio.
    best = max(curve[0], 1e-20) / max(basis[0], 1e-20)
    for _ in range(2):
        endpoint = next(i for i, value in enumerate(d) if value)
        best = max(best, n[endpoint] / d[endpoint], ratio_at(1.0))
        # The cubic terms cancel in the derivative of n(Y) / d(Y).
        a = n[2]*d[1] - n[1]*d[2]
        b = 2*(n[2]*d[0] - n[0]*d[2])
        c = n[1]*d[0] - n[0]*d[1]
        scale = max(abs(a), abs(b), abs(c))
        if scale:
            a, b, c = a/scale, b/scale, c/scale
            if a == 0:
                roots = (-c/b,) if b else ()
            elif (discriminant := b*b - 4*a*c) >= 0:
                q = -.5 * (b + copysign(sqrt(discriminant), b))
                roots = (q/a, c/q) if q else ()
            else:
                roots = ()
            best = max((best, *(ratio_at(y) for y in roots if 0 < y < 1)))
        n, d = n[::-1], d[::-1]
    return best


def apply_pre_tca_noise_floor(model: AdaptiveNoiseModel, floor: AdaptiveNoiseModel) -> AdaptiveNoiseModel:
    """Keep the pre-warp curve and bound both effective variances in every band."""
    model._check()
    floor._check()
    pre, post = (floor.b, floor.a, floor.c), (model.b, model.a, model.c)
    if not any(pre) or not any(map(any, floor.band_sigmas)):
        return model
    if not any(post) or not any(map(any, model.band_sigmas)):
        return floor

    # A reduced proxy can already be noisier than every band of its scaled
    # floor. Leave its own fit intact in that case, rather than change the
    # curve and inadvertently increase its denoising.
    floor_scale = sqrt(_max_variance_ratio(pre, post))
    if all(not before or before * floor_scale <= after
           for p, q in zip(floor.band_sigmas, model.band_sigmas) for before, after in zip(p, q)):
        return model

    # If the pre-warp fit has no term at a required asymptote, no finite band
    # factor can cover the post-warp curve there. Add just the missing terms
    # that dominate at zero or infinity. Otherwise keep the pre-warp basis.
    basis = list(pre)
    terms = [index for index, value in enumerate(post) if value]
    low, high = terms[0], terms[-1]
    if not any(basis[:low+1]):
        basis[low] = post[low]
    if not any(basis[high:]):
        basis[high] = post[high]
    basis = tuple(basis)
    pre_scale = sqrt(_max_variance_ratio(pre, basis))
    post_scale = sqrt(_max_variance_ratio(post, basis))
    rows = tuple(tuple(max(before * pre_scale, after * post_scale) for before, after in zip(p, q))
                 for p, q in zip(floor.band_sigmas, model.band_sigmas))
    result = AdaptiveNoiseModel(basis[1], basis[0], basis[2], rows)
    result._check()
    return result


@dataclass(frozen=True)
class AdaptiveControls:
    """Shipping live controls; 0.5 everywhere maps to the measured result.

    ``amount`` 0.5 removes the measured noise and 1.0 twice that. ``luminance``
    and ``color_noise`` scale their own components the same way. Detail
    Recovery below 0.5 cleans the two finest bands harder; above 0.5 it keeps a
    floor of those bands, grain included, which is what crisp edges need.

    ``finest_noise``, ``fine_noise``, ``medium_noise`` and ``coarse_noise``
    scale by noise size the same way, for both components: finest is band 0
    (~1-2 px), fine band 1 (~2-4 px), medium band 2 (~8 px), coarse bands 3-4
    (~16-32 px). 0 leaves that size alone.
    """

    amount: float = 0.75
    luminance: float = 0.5
    color_noise: float = 0.75
    detail_recovery: float = 0.5
    finest_noise: float = 0.5
    fine_noise: float = 0.5
    medium_noise: float = 0.5
    coarse_noise: float = 0.5
    # The low-level wavelet baseline also serves reduced Fine Grain previews
    # and research. Authored settings default to Clean Grain in models.py.
    method: str = "standard"
    grain_evenness: float = 1.0
    clean_splotches: bool = True
    clean_fringes: bool = True
    stronger_fringe_repair: bool = False
    stronger_mottle_removal: bool = CLEAN_GRAIN_STRONGER_MOTTLE_DEFAULT
    protect_color_edges: bool = False
    color_splotches: float = 1.0
    splotch_size: str = "small"
    micro_luminance: float = 0.5
    micro_color: float = 0.5
    micro_detail: float = 0.5
    high_iso_luminance: float = 1.0
    high_iso_color: float = 1.0
    high_iso_grain: float = 0.15
    high_iso_shadow_color: float = 0.0
    high_iso_stronger_halo_cleanup: bool = False

    def size_multiplier(self, level: int) -> float:
        value = (self.finest_noise, self.fine_noise, self.medium_noise)[level] if level < 3 else self.coarse_noise
        return 2.0 * float(value)

    def strengths(self) -> tuple[float, float]:
        overall = 2.0 * float(self.amount)
        return overall * 2.0 * float(self.luminance), overall * 2.0 * float(self.color_noise)

    def fine_band_multiplier(self) -> float:
        return 1.0 + max(0.0, 0.5 - float(self.detail_recovery))

    def fine_band_floor(self) -> float:
        return max(0.0, float(self.detail_recovery) - 0.5) * 0.6


# --------------------------------------------------------------------------
# Filters with frame-edge semantics


def _pad_axis(values: np.ndarray, axis: int, reach: int, frame_low: bool, frame_high: bool, frame_extent: int) -> np.ndarray:
    """Pad one axis by ``reach``: reflect at a frame edge, replicate at a tile edge.

    A tile edge is interior to the frame; what lies beyond it only affects the
    margin that the caller discards. Reflection needs the frame to be wider
    than the reach, as numpy's does, and falls back to replication otherwise.
    """
    reflect = frame_extent > reach
    pads = []
    for is_frame, side in ((frame_low, "low"), (frame_high, "high")):
        pads.append("reflect" if is_frame and reflect else "edge")
    width = [(0, 0)] * values.ndim
    if pads[0] == pads[1]:
        width[axis] = (reach, reach)
        return np.pad(values, width, mode=pads[0])
    width[axis] = (reach, 0)
    values = np.pad(values, width, mode=pads[0])
    width[axis] = (0, reach)
    return np.pad(values, width, mode=pads[1])


@dataclass(frozen=True)
class _Edges:
    top: bool
    bottom: bool
    left: bool
    right: bool
    frame_height: int
    frame_width: int


def _atrous(values: np.ndarray, level: int, edges: _Edges) -> np.ndarray:
    step = 2 ** level
    reach = 2 * step
    native = denoise_filters.library()
    if (native is not None and denoise_filters.supports(values)
            and isinstance(step, int) and min(values.shape[:2]) > reach):
        return denoise_filters.apply(
            native.atrous, values, step,
            edges.top and edges.frame_height > reach, edges.bottom and edges.frame_height > reach,
            edges.left and edges.frame_width > reach, edges.right and edges.frame_width > reach,
        )
    out = values
    for axis, low, high, extent in ((0, edges.top, edges.bottom, edges.frame_height), (1, edges.left, edges.right, edges.frame_width)):
        padded = _pad_axis(out, axis, reach, low, high, extent)
        size = out.shape[axis]
        acc = np.zeros_like(out)
        for tap, weight in enumerate(B3):
            index = [slice(None)] * out.ndim
            index[axis] = slice(tap * step, tap * step + size)
            acc += weight * padded[tuple(index)]
        out = acc
    return out


def _box(values: np.ndarray, radius: int) -> np.ndarray:
    """Mean over a (2r+1)^2 window, edge-replicated at every boundary."""
    native = denoise_filters.library()
    if radius == 3 and native is not None and denoise_filters.supports(values):
        return denoise_filters.apply(native.box7, values)
    out = values
    width = 2 * radius + 1
    for axis in (0, 1):
        pad = [(0, 0)] * out.ndim
        pad[axis] = (radius, radius)
        padded = np.pad(out, pad, mode="edge")
        acc = np.zeros_like(out)
        for tap in range(width):
            index = [slice(None)] * out.ndim
            index[axis] = slice(tap, tap + out.shape[axis])
            acc += padded[tuple(index)]
        out = acc / np.float32(width)
    return out


def _noise_variance(luminance: np.ndarray, model: AdaptiveNoiseModel, edges: _Edges) -> np.ndarray:
    smooth = _atrous(_atrous(luminance, 0, edges), 1, edges)
    y = np.maximum(smooth, 0.0)
    return np.maximum(np.float32(model.c) * y * y + np.float32(model.a) * y + np.float32(model.b), np.float32(1e-20))


def _band_gain(energy, variance, strength, sigma, level, fine_multiplier, fine_floor):
    if level < 2:
        strength *= fine_multiplier
    gain = np.float32((strength * sigma) ** 2) * variance
    np.subtract(energy, gain, out=gain)
    np.maximum(gain, 0.0, out=gain)
    np.divide(gain, np.maximum(energy, np.float32(1e-20)), out=gain)
    if level < 2 and fine_floor > 0:
        np.maximum(gain, fine_floor, out=gain)
    return gain


def _bands(rgb, model, controls, edges):
    luma_strength, chroma_strength = controls.strengths()
    fine_multiplier = controls.fine_band_multiplier()
    fine_floor = np.float32(controls.fine_band_floor())
    variance = _noise_variance(rgb @ ACESCG_LUMINANCE, model, edges)
    current = rgb @ OPPONENT.T
    for level in range(LEVELS):
        smooth = _atrous(current, level, edges)
        band = current - smooth
        energy = _box(band * band, WIENER_RADIUS)
        gains = []
        for component in range(3):
            strength = (luma_strength if component == 0 else chroma_strength) * controls.size_multiplier(level)
            gains.append(_band_gain(energy[..., component], variance, strength, model.band_sigmas[component][level],
                                    level, fine_multiplier, fine_floor))
        yield band, gains, smooth
        current = smooth


def _filter_region(rgb: np.ndarray, model: AdaptiveNoiseModel, controls: AdaptiveControls, edges: _Edges,
                   evenness=0.0, grain_fit=None) -> np.ndarray:
    out = np.zeros_like(rgb)
    for level, (band, gains, current) in enumerate(_bands(rgb, model, controls, edges)):
        for component, gain in enumerate(gains):
            if grain_fit is not None and evenness and component == 0 and level in (1, 2):
                from .denoise_grain import grain_gain
                gain = grain_gain(gain, evenness, grain_fit[level - 1])
            component_band = band[..., component]
            np.multiply(component_band, gain, out=component_band)
            out[..., component] += component_band
    out += current
    return (out @ OPPONENT).astype(np.float32)


@_timed_stage("denoise")
def resolve_adaptive(image: np.ndarray, model: AdaptiveNoiseModel, controls: AdaptiveControls = AdaptiveControls(),
                     *, allocate_output=None) -> np.ndarray:
    """Denoise ``image`` tile by tile; alpha, if present, passes through."""
    source = np.asarray(image, dtype=np.float32)
    if source.ndim != 3 or source.shape[2] not in (3, 4):
        raise ValueError("Denoise input must be an H x W scene-linear RGB or RGBA array.")
    if controls.method in ("micro_grain", "high_iso"):
        return source
    if controls.method != "standard":
        from .denoise_grain import resolve_grain
        return resolve_grain(source, model, controls, allocate_output=allocate_output)
    return _resolve_standard(source, model, controls, allocate_output=allocate_output)


def _denoise_output(source, allocate_output, *, copy_source=False):
    if allocate_output is None:
        return source.copy()
    result = allocate_output(source.shape)
    if copy_source:
        np.copyto(result, source)
    elif source.shape[2] > 3:
        result[..., 3:] = source[..., 3:]
    return result


def _denoise_is_finite(result):
    return all(np.isfinite(result[top:top + 128]).all() for top in range(0, len(result), 128))


def _resolve_standard(source, model, controls, *, allocate_output=None):
    disabled = controls.amount <= 0.0 or (controls.luminance <= 0.0 and controls.color_noise <= 0.0)
    result = _denoise_output(source, allocate_output, copy_source=disabled)
    if disabled:
        return result
    height, width = source.shape[:2]

    def run(origin: tuple[int, int]) -> None:
        y0, x0 = origin
        y1 = min(height, y0 + TILE_SIZE)
        x1 = min(width, x0 + TILE_SIZE)
        sy0, sy1 = max(0, y0 - TILE_MARGIN), min(height, y1 + TILE_MARGIN)
        sx0, sx1 = max(0, x0 - TILE_MARGIN), min(width, x1 + TILE_MARGIN)
        edges = _Edges(sy0 == 0, sy1 == height, sx0 == 0, sx1 == width, height, width)
        filtered = _filter_region(source[sy0:sy1, sx0:sx1, :3], model, controls, edges)
        result[y0:y1, x0:x1, :3] = filtered[y0 - sy0:y1 - sy0, x0 - sx0:x1 - sx0]

    origins = [(y0, x0) for y0 in range(0, height, TILE_SIZE) for x0 in range(0, width, TILE_SIZE)]
    # Tiles read only the source and write disjoint rectangles, and numpy
    # releases the GIL for array arithmetic, so threads divide the work.
    workers = max(1, min(len(origins), int(os.environ.get("HDR_CPU_THREADS", max(1, os.cpu_count() or 1)))))
    if workers == 1:
        for origin in origins:
            run(origin)
    else:
        with CpuExecutor() as pool:
            list(pool.map(run, origins))
    if not _denoise_is_finite(result):
        raise FloatingPointError("Adaptive denoise produced a non-finite value.")
    return result


# --------------------------------------------------------------------------
# Estimation


_IMMERKAER = np.asarray(((1, -2, 1), (-2, 4, -2), (1, -2, 1)), dtype=np.float32)
_SOBEL_X = np.asarray(((-1, 0, 1), (-2, 0, 2), (-1, 0, 1)), dtype=np.float32)
_BLOCK = 16
# Blocks with the least fine luminance structure that noise is read from.
FLAT_BLOCK_QUANTILE = CALIBRATION_RULES["flat_quantile"]


def _conv3(values: np.ndarray, kernel: np.ndarray) -> np.ndarray:
    padded = np.pad(values, 1, mode="reflect" if min(values.shape) > 1 else "edge")
    height, width = values.shape
    return sum(kernel[i, j] * padded[i:i + height, j:j + width] for i in range(3) for j in range(3))


def _sample_tiles(height: int, width: int, *, grid=None) -> list[tuple[int, int, int, int]]:
    """Evenly spaced estimation windows; the whole frame when it is small."""
    limit = ESTIMATION_MAX_TILES if grid is None else grid ** 2
    if height * width <= ESTIMATION_TILE ** 2 * limit:
        return [(0, 0, height, width)]
    grid = int(sqrt(limit))
    th, tw = min(height, ESTIMATION_TILE), min(width, ESTIMATION_TILE)
    ys = np.linspace(0, height - th, grid).astype(int)
    xs = np.linspace(0, width - tw, grid).astype(int)
    return [(int(y), int(x), int(y) + th, int(x) + tw) for y in ys for x in xs]


def serial_estimation_scratch_bytes(height: int, width: int) -> int:
    areas = [(y1 - y0) * (x1 - x0) for y0, x0, y1, x1 in _sample_tiles(height, width)]
    # The variance fit collects three float planes and joined/filtered copies.
    # The tail fit may keep six quiet-energy planes across all windows, plus
    # the one window's overlapping wavelet, energy and selection temporaries.
    return 56 * sum(areas) + 128 * max(areas)


def _map_estimation_windows(function, windows):
    # Windows are independent; join in the original order so all quantiles and
    # fitting arithmetic see exactly the same samples as serial measurement.
    workers = min(len(windows), max(1, int(_ESTIMATION_WORKERS.get() or os.environ.get('HDR_CPU_THREADS', native_threads()))))
    if workers <= 1:
        return [function(window) for window in windows]
    results = [None] * len(windows)
    def run(worker):
        for index in range(worker, len(windows), workers):
            results[index] = function(windows[index])
    with CpuExecutor() as pool:
        list(pool.map(run, range(workers)))
    return results


def _fit_variance(xs: np.ndarray, vs: np.ndarray, ws: np.ndarray) -> tuple[float, float, float]:
    """Non-negative least squares for (c, a, b) by trying every subset of terms.

    Residuals are relative, so dark and bright bins count equally rather than
    the brightest variance dominating the fit.
    """
    weight = np.sqrt(ws) / np.maximum(vs, 1e-20)
    columns = {"c": xs * xs, "a": xs, "b": np.ones_like(xs)}
    best = None
    for mask in range(1, 8):
        names = [name for bit, name in enumerate("cab") if mask >> bit & 1]
        design = np.stack([columns[name] for name in names], axis=1) * weight[:, None]
        coef, *_ = np.linalg.lstsq(design, vs * weight, rcond=None)
        if np.any(coef < 0):
            continue
        residual = float(np.sum((design @ coef - vs * weight) ** 2))
        if best is None or residual < best[0] - 1e-9:
            best = (residual, dict(zip(names, coef)))
    terms = best[1] if best else {"b": float(np.median(vs))}
    b = max(float(terms.get("b", 0.0)), float(np.min(vs)) * 0.02, 1e-20)
    return float(terms.get("a", 0.0)), b, float(terms.get("c", 0.0))


def _estimate_variance_model(image: np.ndarray, windows) -> tuple[float, float, float]:
    """Immerkaer's mask cancels constant and linear structure; edges are dropped
    by the gradient of a smoothed copy; each brightness bin keeps the low end of
    the remaining spread. Only the *shape* of the model matters downstream."""
    def measure(window):
        y0, x0, y1, x1 = window
        y = image[y0:y1, x0:x1, :3] @ ACESCG_LUMINANCE
        smooth = _conv3(y, np.full((3, 3), 1.0 / 9.0, dtype=np.float32))
        return (smooth.ravel(), _conv3(y, _IMMERKAER).ravel(),
            np.hypot(_conv3(smooth, _SOBEL_X), _conv3(smooth, _SOBEL_X.T)).ravel())
    ms, rs, gs = zip(*_map_estimation_windows(measure, windows))
    m, r, g = np.concatenate(ms), np.concatenate(rs), np.concatenate(gs)
    keep = m > 0
    m, r, g = m[keep], r[keep], g[keep]
    if m.size < 1000:
        return 0.0, 1e-8, 0.0
    spread_quantile = 0.25
    z = NormalDist().inv_cdf(0.5 + spread_quantile / 2.0)
    edges = np.quantile(m, np.linspace(0.02, 0.98, 13))
    xs, vs, ws = [], [], []
    for low, high in zip(edges[:-1], edges[1:]):
        selected = (m >= low) & (m < high)
        if selected.sum() < 500:
            continue
        flat = selected & (g <= np.quantile(g[selected], 0.3))
        std = np.quantile(np.abs(r[flat]), spread_quantile) / z / 6.0
        xs.append(float(np.median(m[flat])))
        vs.append(float(std * std))
        ws.append(float(flat.sum()))
    if len(xs) < 2:
        return 0.0, float(vs[0]) if vs else 1e-8, 0.0
    return _fit_variance(np.asarray(xs), np.asarray(vs), np.asarray(ws))


def _variance_observations(source, windows):
    def measure(window):
        top, left, bottom, right = window
        luminance = source[top:bottom, left:right, :3] @ ACESCG_LUMINANCE
        smooth = _conv3(luminance, np.full((3, 3), 1 / 9, dtype=np.float32))
        residual = _conv3(luminance, _IMMERKAER)
        gradient = np.hypot(_conv3(smooth, _SOBEL_X), _conv3(smooth, _SOBEL_X.T))
        floor = CALIBRATION_RULES["zero_relative"] * np.maximum(np.abs(luminance), 1e-20)
        informative = _block_means(np.abs(residual) <= floor) < CALIBRATION_RULES["zero_fraction"]
        return smooth.ravel(), residual.ravel(), gradient.ravel(), informative
    measurements = _map_estimation_windows(measure, windows)
    brightness, residual, gradient, informative = (np.concatenate(parts) for parts in zip(*measurements))
    positive = brightness > 0
    brightness, residual, gradient = (values[positive] for values in (brightness, residual, gradient))
    observations = []
    if brightness.size >= 1000:
        boundaries = np.quantile(brightness, np.linspace(.02, .98, 13))
        calibration = NormalDist().inv_cdf(.625) * 6
        for low, high in zip(boundaries[:-1], boundaries[1:]):
            selected = (brightness >= low) & (brightness < high)
            if selected.sum() < 500:
                continue
            flat = selected & (gradient <= np.quantile(gradient[selected], .3))
            deviation = float(np.quantile(np.abs(residual[flat]), .25) / calibration)
            observations.append(dict(signal=float(np.median(brightness[flat])), variance=deviation**2,
                                     pixels=int(flat.sum()), zero_fraction=float(np.mean(residual[flat] == 0))))
    return observations, informative


def _fit_informative_variance(observations):
    informative = [row for row in observations if row["variance"] > 0
                   and row["zero_fraction"] < CALIBRATION_RULES["zero_fraction"]]
    if not informative:
        return None
    signal = np.asarray([row["signal"] for row in informative], dtype=float)
    variance = np.asarray([row["variance"] for row in informative], dtype=float)
    weights = np.sqrt([row["pixels"] for row in informative])
    signal_scale, variance_scale = max(float(signal.max()), 1e-20), float(np.median(variance))
    signal, variance = signal / signal_scale, variance / variance_scale
    weights /= np.maximum(variance, CALIBRATION_RULES["variance_floor"])
    columns = dict(c=signal**2, a=signal, b=np.ones_like(signal))
    best_error, terms = float("inf"), None
    for names in ("c", "a", "b", "ca", "cb", "ab", "cab"):
        design = np.column_stack([columns[name] for name in names])
        coefficients = np.linalg.lstsq(design * weights[:, None], variance * weights, rcond=None)[0]
        if np.any(coefficients < 0):
            continue
        error = float(np.sum(((design @ coefficients - variance) * weights)**2))
        if error < best_error - CALIBRATION_RULES["fit_tie_epsilon"]:
            best_error, terms = error, dict(zip(names, coefficients))
    return (float(terms.get("a", 0) * variance_scale / signal_scale),
            float(max(terms.get("b", 0) * variance_scale, min(row["variance"] for row in informative) * CALIBRATION_RULES["variance_floor"])),
            float(terms.get("c", 0) * variance_scale / signal_scale**2))


def _block_means(values):
    height, width = values.shape
    return values[:height // _BLOCK * _BLOCK, :width // _BLOCK * _BLOCK].reshape(
        height // _BLOCK, _BLOCK, width // _BLOCK, _BLOCK).mean(axis=(1, 3)).ravel()


def _calibration_blocks(spreads, informative):
    candidates = spreads[informative]
    return informative & (spreads <= np.quantile(candidates, CALIBRATION_RULES["flat_quantile"]))


def _block_stds(values: np.ndarray) -> np.ndarray:
    bh, bw = values.shape[0] // _BLOCK, values.shape[1] // _BLOCK
    return values[:bh * _BLOCK, :bw * _BLOCK].reshape(bh, _BLOCK, bw, _BLOCK).std(axis=(1, 3)).ravel()


# Unit white noise, seed 11, measured through the flat-block selection.
BAND_QUANTILE_CALIBRATION = 1.096484132980239


def _quantile_calibration(quantile: float) -> float:
    if quantile != CALIBRATION_RULES["band_quantile"]:
        raise ValueError("No calibration for this band quantile.")
    return BAND_QUANTILE_CALIBRATION


def _window_energies(source: np.ndarray, windows, model: AdaptiveNoiseModel):
    """Per estimation window, the Wiener window energy of every component in
    units of the model's own noise: bands 2-3, then bands 0-1."""
    height, width = source.shape[:2]
    for y0, x0, y1, x1 in windows:
        rgb = source[y0:y1, x0:x1, :3]
        edges = _Edges(y0 == 0, y1 == height, x0 == 0, x1 == width, height, width)
        sigma = np.sqrt(_noise_variance(rgb @ ACESCG_LUMINANCE, model, edges))[..., None]
        current = rgb @ OPPONENT.T
        coarse, fine = [], []
        for level in range(4):
            smooth = _atrous(current, level, edges)
            band = (current - smooth) / sigma
            current = smooth
            energy = _box(band * band, WIENER_RADIUS)
            normalised = [energy[..., component] / _noise_power(model, component, level) for component in range(3)]
            if level < 2:
                fine.append(normalised)
            else:
                coarse.extend(normalised)
        yield coarse, fine


def _noise_power(model: AdaptiveNoiseModel, component: int, level: int) -> np.float32:
    # A band measured as noiseless (a clean JPEG) reads as NaN and is not scaled.
    power = model.band_sigmas[component][level] ** 2
    return np.float32(power) if power > 1e-12 else np.float32(np.nan)


def _energy_tails(source: np.ndarray, windows, model: AdaptiveNoiseModel, quiet_limits) -> tuple[list[list[float]], float]:
    """``TAIL_QUANTILE`` of the band 0 and 1 window energy per component, read
    only where bands 2-3 of every component are no busier than white noise
    usually is, and the fraction of the picture that qualified.

    Texture has energy across sizes, so requiring the coarser bands to look
    like noise keeps it out. Selecting on bands 0-1 themselves would keep only
    the places where clumps happen not to be.
    """
    def measure(window):
        coarse, fine = next(_window_energies(source, [window], model))
        with np.errstate(invalid="ignore"):
            quiet = np.logical_and.reduce([energy <= limit for energy, limit in zip(coarse, quiet_limits)])
        return int(quiet.sum()), quiet.size, [[fine[level][component][quiet] for level in (0, 1)] for component in range(3)]
    kept: list[list[list[np.ndarray]]] = [[[], []] for _ in range(3)]
    count = total = 0
    for window_count, window_total, values in _map_estimation_windows(measure, windows):
        count += window_count
        total += window_total
        for level in (0, 1):
            for component in range(3):
                kept[component][level].append(values[component][level])
    tails = []
    for component in range(3):
        row = []
        for level in (0, 1):
            values = np.concatenate(kept[component][level])
            values = values[np.isfinite(values)]
            row.append(float(np.quantile(values, TAIL_QUANTILE)) if values.size >= TAIL_MIN_SAMPLES else float("nan"))
        tails.append(row)
    return tails, count / max(total, 1)


# White-noise energy limits and 99th-percentile tails, seed 3. Kept in
# step with the GPU measurement; tests recompute both calibrations.
_TAIL_LIMITS = (1.9266645908355713, 1.9007071256637573, 1.8868334293365479,
                2.7170934677124023, 2.666938304901123, 2.5905818939208984)
_TAIL_REFERENCE = ((1.583670735359192, 2.354907751083374),
                   (1.468549370765686, 2.3227500915527344),
                   (1.4817520380020142, 2.290879726409912))


def _tail_reference():
    return _TAIL_LIMITS, _TAIL_REFERENCE


def _tail_confidence(fraction: float) -> float:
    """How much of a measured clumping to apply, from how much of the picture
    was flat enough to measure it in."""
    low, high = TAIL_EVIDENCE_RANGE
    return float(np.clip((fraction - low) / (high - low), 0.0, 1.0))


class _WindowSource:
    """A frame known only through the estimation windows read from it.

    Estimation slices nothing but ``_sample_tiles`` windows, each several
    times, so a window is fetched once and kept.
    """

    def __init__(self, height: int, width: int, read) -> None:
        self.shape = (int(height), int(width), 3)
        self._read = read
        self._windows: dict[tuple[int, int, int, int], np.ndarray] = {}
        self._locks: dict[tuple[int, int, int, int], Lock] = {}
        self._lock = Lock()

    def __getitem__(self, key) -> np.ndarray:
        rows, columns = key[0], key[1]
        window = (rows.start, columns.start, rows.stop, columns.stop)
        with self._lock:
            lock = self._locks.get(window)
            if lock is None:
                lock = self._locks[window] = Lock()
        # Fetch each window once while letting other windows read in parallel.
        with lock:
            with self._lock:
                pixels = self._windows.get(window)
            if pixels is None:
                pixels = np.asarray(self._read(*window), dtype=np.float32)[..., :3]
                if pixels.shape[:2] != (window[2] - window[0], window[3] - window[1]):
                    raise ValueError("Denoise estimation window was read at the wrong size.")
                with self._lock:
                    self._windows[window] = pixels
        return pixels


from contextvars import ContextVar
from contextlib import contextmanager
_MEASUREMENT_USAGE = ContextVar("denoise_measurement_usage", default="CPU path")

@contextmanager
def measurement_usage(usage):
    token = _MEASUREMENT_USAGE.set(usage)
    try:
        yield
    finally:
        _MEASUREMENT_USAGE.reset(token)


def estimate_adaptive_model(image: np.ndarray, *, workers=None) -> AdaptiveNoiseModel:
    from time import perf_counter
    from .library_diagnostics import log
    started = perf_counter()
    token = _ESTIMATION_WORKERS.set(workers)
    try:
        return _estimate(np.asarray(image, dtype=np.float32))
    finally:
        _ESTIMATION_WORKERS.reset(token)
        log("denoise_measurement", route="CPU fallback", usage=_MEASUREMENT_USAGE.get(), width=image.shape[1], height=image.shape[0],
            duration_ms=(perf_counter()-started)*1000)


def estimate_adaptive_model_from_windows(height: int, width: int, read, *, workers=None, grid=None) -> AdaptiveNoiseModel:
    """``estimate_adaptive_model`` of a ``height`` x ``width`` frame that is not
    built: ``read(y0, x0, y1, x1)`` returns that rectangle of it."""
    from time import perf_counter
    from .library_diagnostics import log
    started = perf_counter()
    token = _ESTIMATION_WORKERS.set(workers)
    try:
        return _estimate(_WindowSource(height, width, read), grid=grid)
    finally:
        _ESTIMATION_WORKERS.reset(token)
        log("denoise_measurement", route="CPU fallback", usage=_MEASUREMENT_USAGE.get(), width=width, height=height,
            duration_ms=(perf_counter()-started)*1000)


def _estimate(source, *, grid=None) -> AdaptiveNoiseModel:
    model, windows = _measure_model(source, grid=grid)
    limits, reference = _tail_reference()
    tails, fraction = _energy_tails(source, windows, model, limits)
    confidence = _tail_confidence(fraction)
    rows = []
    for component, row in enumerate(model.band_sigmas):
        factors = []
        for level in (0, 1):
            measured = tails[component][level] / reference[component][level]
            measured = float(np.clip(measured, *TAIL_FACTOR_RANGE)) if np.isfinite(measured) else 1.0
            factors.append(1.0 + confidence * (measured - 1.0))
        rows.append(tuple(float(sigma * np.sqrt(factors[level])) if level < 2 else sigma for level, sigma in enumerate(row)))
    return AdaptiveNoiseModel(a=model.a, b=model.b, c=model.c, band_sigmas=tuple(rows))


def _measure_model(source: np.ndarray, *, informative=True, grid=None) -> tuple[AdaptiveNoiseModel, list[tuple[int, int, int, int]]]:
    """The noise level and band factors, before the clumping correction."""
    height, width = source.shape[:2]
    windows = _sample_tiles(height, width, grid=grid)
    eligible = None
    shape = None
    if informative:
        observations, eligible = _variance_observations(source, windows)
        if eligible.sum() >= CALIBRATION_RULES["min_blocks"]:
            shape = _fit_informative_variance(observations)
    if shape is None:
        eligible = None
        shape = _estimate_variance_model(source, windows)
    a, b, c = shape
    partial = AdaptiveNoiseModel(a=a, b=b, c=c, band_sigmas=((0.0,) * LEVELS,) * 3)
    def measure(window):
        y0, x0, y1, x1 = window
        rgb = source[y0:y1, x0:x1, :3]
        edges = _Edges(y0 == 0, y1 == height, x0 == 0, x1 == width, height, width)
        sigma = np.sqrt(_noise_variance(rgb @ ACESCG_LUMINANCE, partial, edges))[..., None]
        current = rgb @ OPPONENT.T
        smooth0 = _atrous(current, 0, edges)
        smooth1 = _atrous(smooth0, 1, edges)
        band0 = (current - smooth0) / sigma
        band1 = (smooth0 - smooth1) / sigma
        return _block_stds(band0[..., 0]), [_block_stds(band0[..., component]) for component in range(3)], [_block_stds(band1[..., component]) for component in range(3)]
    luma0, fine, coarse = [], [[], [], []], [[], [], []]
    for luminance, window_fine, window_coarse in _map_estimation_windows(measure, windows):
        luma0.append(luminance)
        for component in range(3):
            fine[component].append(window_fine[component])
            coarse[component].append(window_coarse[component])
    luma0_all = np.concatenate(luma0)
    flat = (_calibration_blocks(luma0_all, eligible) if eligible is not None
            else luma0_all <= np.quantile(luma0_all, FLAT_BLOCK_QUANTILE))
    quantile = CALIBRATION_RULES["band_quantile"]
    calibration = _quantile_calibration(quantile)
    rows = []
    for component in range(3):
        s0 = float(np.quantile(np.concatenate(fine[component])[flat], quantile) * calibration)
        s1 = float(np.quantile(np.concatenate(coarse[component])[flat], quantile) * calibration)
        ratio = float(np.clip(s1 / max(s0, 1e-12), *BAND_RATIO_RANGE))
        decay = float(np.clip(ratio, *COARSE_DECAY_RANGE))
        rows.append(tuple([s0] + [s0 * ratio * decay ** (level - 1) for level in range(1, LEVELS)]))
    return AdaptiveNoiseModel(a=a, b=b, c=c, band_sigmas=tuple(rows)), windows
