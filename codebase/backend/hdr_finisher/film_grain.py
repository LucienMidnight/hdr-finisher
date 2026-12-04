"""Film grain as a field of developed grains.

Grains are scattered over the frame as a Poisson process: every lattice cell
holds a random number of them (mean ``POISSON_MEAN``) at random positions,
each with its own radius and sensitivity. A grain develops where the picture's
exposure passes its sensitivity, so shadows carry a few distinct grains and
highlights a dense, merged layer. A slow mottle shifts development locally to
clump grains together. Developed grains overlap as a union: the coverage at a
pixel is one minus the product of what each grain lets through.

Colour negative stacks three dye layers of different grain sizes, each
developed by its own channel; black-and-white film has one layer of sharper,
denser silver grains developed by luminance.

The coverage is compared with its expected value at that exposure, which has a
closed form for a Poisson field, and divided by its spread, so Amount means the
same strength whatever the grain size or exposure. The WebGPU shader computes
the same field by gathering the grains around each pixel; this module splats
each grain onto the pixels it covers, which is much cheaper in NumPy. Every
pixel sums its grains in the same order however the frame is cut into strips,
so a strip render matches the whole-frame render exactly.
"""

from __future__ import annotations

from dataclasses import dataclass

from functools import lru_cache
from math import exp, floor, sqrt

import numpy as np
from .grain_work import checkpoint

# The lattice is just bookkeeping. A 0.7-pitch cell has 0.49 times the
# original area, so it holds 2.94 grains on average. Radius at most one
# cell gives a 3x3 gather at native size. The same CDF is used in WGSL.
CELL_SCALE = 0.7
MAX_GRAINS_PER_CELL = 9
POISSON_CDF = np.array([
    0.052865729, 0.208290971, 0.436766078, 0.660671682,
    0.825242301, 0.922009825, 0.969425912, 0.989340669,
    0.996659342,
], dtype=np.float32)
POISSON_MEAN = 6.0  # per square of original pitch, for the coverage formula
RADIUS_MIN = 0.3
RADIUS_SPAN = 0.4
RADIUS_MAX = RADIUS_MIN + RADIUS_SPAN
MEAN_RADIUS_SQUARED = (RADIUS_MAX**3 - RADIUS_MIN**3) / (3.0 * RADIUS_SPAN)
FOG = 0.06
DENSITY_MAX = 0.94
DEVELOP_RAMP = 0.04
MOTTLE_CELLS = 5.0
# The first grain field's RMS: keeps Amount at the strength it always had.
UNIT_RMS = 0.37
CHROMA_SPREAD = 0.6

MOTTLE_SALT = 101
GOLDEN = 0x9E3779B9
RAND_STEP = 0x85EBCA6B
MASK32 = 0xFFFFFFFF
F32 = np.float32
U32 = np.uint32


@dataclass(frozen=True)
class GrainLayer:
    channel: int | None  # None: developed by luminance
    size: float
    salt: int


@dataclass(frozen=True)
class FilmType:
    layers: tuple[GrainLayer, ...]
    opacity: float
    clumping: float
    edge_hard: float  # how much of a grain's radius is solid at zero softness


FILM_TYPES: dict[str, FilmType] = {
    # Dye clouds: bell-shaped, three layers, the blue-sensitive one coarsest.
    "color_negative": FilmType(
        layers=(GrainLayer(0, 0.9, 211), GrainLayer(1, 1.0, 223), GrainLayer(2, 1.3, 227)),
        opacity=0.45,
        clumping=0.12,
        edge_hard=0.25,
    ),
    # Silver: one layer of firmer, denser grains, stronger clumping.
    "black_and_white": FilmType(
        layers=(GrainLayer(None, 1.0, 239),),
        opacity=0.55,
        clumping=0.20,
        edge_hard=0.45,
    ),
}


def film_type(name: str) -> FilmType:
    return FILM_TYPES.get(name, FILM_TYPES["color_negative"])


def edge_start(kind: FilmType, softness: float) -> float:
    """Fraction of a grain's radius that is solid before its edge falls off."""
    return F32(kind.edge_hard) * (F32(1) - F32(softness))


# --- hashing: 32-bit integer mixing, identical to the shader's u32 arithmetic.

def _mix(value):
    x = np.asarray(value, dtype=U32)
    x = (x ^ (x >> U32(16))) * U32(0x7FEB352D)
    x = (x ^ (x >> U32(15))) * U32(0x846CA68B)
    return x ^ (x >> U32(16))


def seed_hash(seed: int, salt: int):
    return _mix(np.array([(int(seed) + salt * GOLDEN) & MASK32], dtype=U32))[0]


def cell_hash(cx, cy, seeded):
    x, y = np.asarray(cx, dtype=U32), np.asarray(cy, dtype=U32)
    return _mix(((x * U32(0x9E3779B1)) ^ (y * U32(0x85EBCA77))) + seeded)


def grain_bits(hashed, slot):
    x = hashed + (slot.astype(U32) + U32(1)) * U32(RAND_STEP)
    x = (x ^ (x >> U32(16))) * U32(0x045D9F3B)
    return x ^ (x >> U32(16))


def _uniform(bits):
    return (bits >> U32(8)).astype(F32) * F32(1 / 16777216)


def _value_noise(x: np.ndarray, y: np.ndarray, seeded: np.uint64) -> np.ndarray:
    """Smooth lattice noise over the grid of columns ``x`` and rows ``y``.

    The lattice is far coarser than the pixels, so its values are hashed once
    per lattice point and gathered, rather than hashed at every pixel.
    """
    x0 = np.floor(x)
    y0 = np.floor(y)
    tx = x - x0
    ty = y - y0
    tx = (tx * tx * (3.0 - 2.0 * tx))[None, :]
    ty = (ty * ty * (3.0 - 2.0 * ty))[:, None]
    xi, yi = x0.astype(np.int32), y0.astype(np.int32)
    lx = np.arange(xi.min(), xi.max() + 2, dtype=np.int32)
    ly = np.arange(yi.min(), yi.max() + 2, dtype=np.int32)
    # Keep the original mottle hash and spacing. Grain cells changed, not
    # the slow exposure variation that makes grains clump together.
    keys = _mix(seeded ^ lx.astype(U32))
    lattice = _uniform(_mix(_mix(keys[None, :] ^ ly[:, None].astype(U32)))) * F32(2) - F32(1)
    cols = (xi - lx[0])[None, :]
    rows = (yi - ly[0])[:, None]
    top = lattice[rows, cols] + (lattice[rows, cols + 1] - lattice[rows, cols]) * tx
    bottom = lattice[rows + 1, cols] + (lattice[rows + 1, cols + 1] - lattice[rows + 1, cols]) * tx
    return top + (bottom - top) * ty


# --- expected coverage of a Poisson grain field (Campbell's theorem).

def _profile_integrals(edge: float) -> tuple[float, float]:
    """Area integrals of a unit-radius grain's profile and its square."""
    run = 1.0 - edge
    first = 2.0 * np.pi * (edge * edge / 2.0 + run * (edge / 2.0 + 0.15 * run))
    second = 2.0 * np.pi * (edge * edge / 2.0 + run * (edge * 13.0 / 35.0 + run * 3.0 / 35.0))
    return first, second


def coverage_statistics(develop: np.ndarray, kind: FilmType, edge: float) -> tuple[np.ndarray, np.ndarray]:
    """Mean and standard deviation of coverage for a flat exposure."""
    first, second = _profile_integrals(edge)
    opacity = kind.opacity
    developed = develop
    developed_squared = develop - DEVELOP_RAMP / 6.0
    single = POISSON_MEAN * MEAN_RADIUS_SQUARED * opacity * developed * first
    double = POISSON_MEAN * MEAN_RADIUS_SQUARED * (
        2.0 * opacity * developed * first - opacity * opacity * developed_squared * second
    )
    transmit = np.exp(-single)
    transmit_squared = np.exp(-double)
    variance = np.maximum(transmit_squared - transmit * transmit, 0.0)
    return 1.0 - transmit, np.sqrt(variance)


def develop_level(signal: np.ndarray) -> np.ndarray:
    return FOG + (DENSITY_MAX - FOG) * np.clip(signal, 0.0, 1.0)


# --- reduced-pixel strength, mirrored by grainVarianceGain in gpu-params.js.

@lru_cache(maxsize=128)
def variance_gain(pitch: float, scale: float, edge: float, silver: bool) -> np.float32:
    if scale >= 0.5:
        return F32(1)
    width = 1.0 / pitch
    n = 1.0 / scale
    lower = floor(n)
    fraction = n - lower
    # Pair separations on a discrete native grid. Interpolate continuously
    # for fractional footprints. The fitted correlation separates the grain
    # itself from the lower-frequency mottle, not from a second grain field.
    def axis(count, sigma):
        step = width / (count * sigma)
        total = count
        for d in range(1, count):
            total += 2 * (count - d) * exp(-0.5 * (d * step) ** 2)
        return total / (count * count)

    def grid(sigma):
        native = axis(lower, sigma) * (1.0 - fraction) + axis(lower + 1, sigma) * fraction
        return native ** 2, axis(2, sigma) ** 2

    native, sampled = grid(0.278 + 0.055 * edge)
    native_mottle, sampled_mottle = grid(2.5)
    mottle = 0.032 if silver else 0.012
    return F32(sqrt(((1.0 - mottle) * native + mottle * native_mottle)
                    / ((1.0 - mottle) * sampled + mottle * sampled_mottle)))


def _axis_cells(first, count, cell_pitch, offsets):
    pixels = np.arange(first, first + count, dtype=F32)
    # At small pitch enumerate only cells around the actual sample sites.
    # No need to visit the space between samples even at deep reductions.
    if cell_pitch < 1:
        sites = np.floor((pixels[None, :] + offsets[:, None]) / cell_pitch).astype(np.int32)
        return np.unique(sites[..., None] + np.arange(-1, 2, dtype=np.int32))
    return np.arange(int(np.floor((pixels[0] + offsets[0]) / cell_pitch)) - 1,
                     int(np.floor((pixels[-1] + offsets[-1]) / cell_pitch)) + 2, dtype=np.int32)


def _band_grains(x_cells, y_cells, seeded, develop_max):
    hashed = cell_hash(x_cells[None, :], y_cells[:, None], seeded).ravel()
    count = np.searchsorted(POISSON_CDF, _uniform(hashed), side="left")
    cell, slot = np.nonzero(np.arange(MAX_GRAINS_PER_CELL)[None, :] < count[:, None])
    bits = grain_bits(hashed[cell], slot)
    sensitivity = (bits >> U32(24)).astype(F32) * F32(1 / 255)
    keep = (develop_max - sensitivity) * F32(1 / DEVELOP_RAMP) + F32(0.5) > F32(0)
    bits, cell, sensitivity = bits[keep], cell[keep], sensitivity[keep]
    x = x_cells[cell % x_cells.size].astype(F32)
    y = y_cells[cell // x_cells.size].astype(F32)
    fx = (bits & U32(511)).astype(F32) * F32(1 / 512)
    fy = ((bits >> U32(9)) & U32(511)).astype(F32) * F32(1 / 512)
    r = F32(3 / 7) + ((bits >> U32(18)) & U32(63)).astype(F32) * F32(4 / (7 * 63))
    return x, y, fx, fy, r, sensitivity


def _splat_sample(develop, left, top, cell_pitch, offset_x, offset_y, grains, opacity, edge):
    """Splat one sample of a band, accumulating log transmission in f64."""
    height, width = develop.shape
    x, y, fx, fy, radius, sensitivity = grains
    # Be conservative at box edges. Profile and radius tests below use the
    # same full-frame f32 sample coordinates as the shader.
    slop = F32(0.002) + F32(np.finfo(F32).eps * 4) * max(np.max(np.abs(x), initial=0), np.max(np.abs(y), initial=0))
    x0 = np.maximum(np.ceil((x + fx - radius - slop) * cell_pitch - offset_x).astype(np.int32), left)
    x1 = np.minimum(np.floor((x + fx + radius + slop) * cell_pitch - offset_x).astype(np.int32), left + width - 1)
    y0 = np.maximum(np.ceil((y + fy - radius - slop) * cell_pitch - offset_y).astype(np.int32), top)
    y1 = np.minimum(np.floor((y + fy + radius + slop) * cell_pitch - offset_y).astype(np.int32), top + height - 1)
    keep = (x1 >= x0) & (y1 >= y0)
    x0, y0 = x0[keep], y0[keep]
    box_width = x1[keep] - x0 + 1
    area = box_width * (y1[keep] - y0 + 1)
    x, y, fx, fy, radius, sensitivity = (arr[keep] for arr in grains)
    grain = np.repeat(np.arange(x.size, dtype=np.int32), area)
    within = np.arange(grain.size, dtype=np.int32) - np.repeat(np.cumsum(area, dtype=np.int32) - area, area)
    px = x0[grain] + within % box_width[grain]
    py = y0[grain] + within // box_width[grain]
    flat = (py - top) * width + (px - left)
    dev = (develop.ravel()[flat] - sensitivity[grain]) * F32(1 / DEVELOP_RAMP) + F32(0.5)
    active = dev > F32(0)
    grain, flat, dev = grain[active], flat[active], dev[active]
    dx = ((px[active].astype(F32) + offset_x) / cell_pitch - x[grain]) - fx[grain]
    dy = ((py[active].astype(F32) + offset_y) / cell_pitch - y[grain]) - fy[grain]
    distance = dx * dx + dy * dy
    radius = radius[grain]
    inside = distance < radius * radius
    rho = np.sqrt(distance[inside]) / radius[inside]
    t = np.clip((rho - F32(edge)) * F32(1.0 / (1.0 - edge)), F32(0), F32(1))
    profile = F32(1) - t * t * (F32(3) - F32(2) * t)
    weight = np.log1p(F32(-opacity) * np.minimum(dev[inside], F32(1)) * profile)
    log_transmit = np.bincount(flat[inside], weights=weight, minlength=height * width)
    return np.exp(log_transmit.astype(F32)).reshape(height, width)


def _layer_coverage(signals, left, top, pitch, seed, layer, kind, edge, *, scale=1.0):
    """Coverage for one or two sparse knot planes with shared geometry."""
    pitch, scale = F32(pitch), F32(scale)
    cell_pitch = F32(CELL_SCALE) * pitch
    shift = F32(0.5) * (F32(1) - scale)
    # The original's 2x2 spacing at every reduced scale. Narrowing it toward
    # 100% made grain up to 40% too strong against a shrunk export.
    spread = F32(0.25)
    offsets = np.array([shift - spread, shift + spread] if scale < 1 else [0], dtype=F32)
    seeded = seed_hash(seed, layer.salt)
    mottle_seed = seed_hash(seed, layer.salt + MOTTLE_SALT)
    mottle_pitch = F32(MOTTLE_CELLS) * pitch
    height, width = signals[0].shape
    results = [np.empty((height, width), dtype=F32) for _ in signals]
    # Fixed-size scratch even in a one-row panorama or at minimum pitch.
    # At less than one cell per pixel the sparse grid can have six cells
    # per axis per pixel. Use smaller bands where that density is possible.
    band_rows = 32 if cell_pitch >= 1 else 8
    band_cols = 384 if cell_pitch >= 1 else 96
    for x0 in range(0, width, band_cols):
        x1 = min(x0 + band_cols, width)
        cols = (np.arange(left + x0, left + x1, dtype=F32) + shift) / mottle_pitch
        x_cells = _axis_cells(left + x0, x1 - x0, cell_pitch, offsets)
        for y0 in range(0, height, band_rows):
            checkpoint()
            y1 = min(y0 + band_rows, height)
            rows = (np.arange(top + y0, top + y1, dtype=F32) + shift) / mottle_pitch
            mottle = _value_noise(cols, rows, mottle_seed)
            mottle *= F32(kind.clumping)
            doses = [develop_level(signal[y0:y1, x0:x1] + mottle) for signal in signals]
            split = len(doses) == 2 and not np.array_equal(doses[0], doses[1])
            y_cells = _axis_cells(top + y0, y1 - y0, cell_pitch, offsets)
            grains = _band_grains(x_cells, y_cells, seeded, (doses[-1] if split else doses[0]).max())
            for k, develop in enumerate(doses if split else doses[:1]):
                transmit = np.zeros_like(develop)
                for oy in offsets:
                    for ox in offsets:
                        checkpoint()
                        transmit += _splat_sample(develop, left + x0, top + y0, cell_pitch,
                                                  ox, oy, grains, kind.opacity, edge)
                results[k][y0:y1, x0:x1] = F32(1) - transmit * F32(1 / offsets.size**2)
            if len(results) == 2 and not split:
                results[1][y0:y1, x0:x1] = results[0][y0:y1, x0:x1]

    checkpoint()
    return results


def layer_coverage(signal, left, top, pitch, seed, layer, kind, edge, *, scale=1.0):
    """Direct Poisson coverage, also used as the grain-field oracle in tests."""
    return _layer_coverage((signal,), left, top, pitch, seed, layer, kind, edge, scale=scale)[0]


_GRAIN_KNOTS = np.square(np.arange(8, dtype=F32) / F32(7))


def _grain_interval(signal):
    i = np.minimum((np.sqrt(signal) * F32(7)).astype(np.uint8), 6)
    low = _GRAIN_KNOTS[i]
    high = _GRAIN_KNOTS[i + 1]
    t = np.clip((signal - low) / (high - low), F32(0), F32(1))
    rho = np.sqrt(develop_level(low) / develop_level(high))
    correction = F32(1) / np.sqrt(F32(1) - F32(2) * t * (F32(1) - t) * (F32(1) - rho))
    # Only one knot for exact endpoint pixels (notably the bright plateau).
    low = np.where(t >= F32(1), high, low)
    high = np.where(t <= F32(0), low, high)
    return low, high, t, correction


def _quantize_grain_knot(values):
    """The atlas's byte encoding, with finer spacing near zero."""
    # The two implementations round ties away from zero. The offset comes
    # afterwards in the middle range to keep both signs symmetric.
    middle = np.copysign(np.floor(np.abs(values) * F32(64) + F32(0.5)), values) * F32(1 / 64)
    low = np.floor(np.maximum(F32(0), (values + F32(3.5)) * F32(8)) + F32(0.5)) * F32(0.125) - F32(3.5)
    high = np.floor(np.minimum(F32(47), (values - F32(1.5)) * F32(8)) + F32(0.5)) * F32(0.125) + F32(1.5)
    return np.where(values < F32(-1.5), low, np.where(values > F32(1.5), high, middle))


def _lookup_layer(signal, left, top, pitch, seed, layer, kind, edge, scale, mid_std):
    """Realise the two requested atlas knots in this bounded CPU region.

    An export visits each region once. Hash absolute coordinates like WebGPU,
    but bake only the requested knots and retain no full-frame table. Round
    each knot before interpolation just like the GPU's packed byte planes.
    """
    low, high, t, correction = _grain_interval(signal)
    gamma = variance_gain(float(pitch), float(scale), float(edge), layer.channel is None)
    a, b = _layer_coverage((low, high), left, top, pitch, seed, layer, kind, edge, scale=scale)
    for coverage, knot in ((a, low), (b, high)):
        mean, std = coverage_statistics(develop_level(knot), kind, edge)
        coverage[...] = _quantize_grain_knot(gamma * ((coverage - mean) / np.sqrt(np.maximum(std, F32(1e-4)) * mid_std)))
    return (a * (F32(1) - t) + b * t) * correction


def preview_grain_noise(signals, luma_signal, luma_weights, left, top, physical_pitch,
                        seed, film_type_name, softness, chroma, *, preview_scale=1.0):
    """Per-channel grain before Amount and the Shadow/Midtone/Highlight response."""
    scale = F32(min(1.0, max(0.05, preview_scale)))
    kind = film_type(film_type_name)
    edge = edge_start(kind, F32(softness))
    mid_std = F32(coverage_statistics(F32(0.5), kind, edge)[1])
    noises = []
    for layer in kind.layers:
        signal = luma_signal if layer.channel is None else signals[..., layer.channel]
        signal = signal.astype(F32, copy=False)
        pitch = max(scale, F32(physical_pitch) * F32(layer.size))
        noises.append(_lookup_layer(signal, left, top, pitch, seed, layer, kind, edge, scale, mid_std))
    if len(noises) == 1:
        return np.repeat((noises[0] * F32(UNIT_RMS))[..., None], 3, axis=-1)
    stacked = np.stack(noises, axis=-1)
    weights = np.asarray(luma_weights, dtype=F32)
    mono = ((stacked[..., 0] * weights[0] + stacked[..., 1] * weights[1]) +
            stacked[..., 2] * weights[2]) / F32(np.linalg.norm(weights))
    spread = np.asarray(chroma, dtype=F32)[..., None] * F32(CHROMA_SPREAD)
    return (mono[..., None] + spread * (stacked - mono[..., None])) * F32(UNIT_RMS)
