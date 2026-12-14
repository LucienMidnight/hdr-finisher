"""Split-resolution Clean Grain, in scene-linear float32.

Input windows start on a multiple of four in the (possibly geometry-corrected)
frame. Only the physical right and bottom edges may have partial pool cells.
The caller trims the support of each stage before publishing a tile.
"""

from contextlib import contextmanager
from contextvars import ContextVar

import cv2
import numpy as np

from . import denoise_adaptive as ad
from . import denoise_grain as ship
from . import denoise_filters

LUMA, CHROMA = ship.LUMA, ship.CHROMA
BAND_SIGMA_RATIO = (1., 1., .963727, .956410, .988937)
ALIGNMENT = 4
WAVELET_MARGIN = 76


# Preview and Deep Clean also use these functions. Only the delivery tile
# currently being reconstructed opts into the compiled loops.
_delivery_tile = ContextVar("clean_grain_delivery_tile", default=False)


@contextmanager
def delivery_tile():
    token = _delivery_tile.set(True)
    try:
        yield
    finally:
        _delivery_tile.reset(token)


def colour_margin(splotches, fringes, large, protect):
    # Native support, including the four adjacent-cell lifts. Protecting an
    # edge tests continuity as far as 21 coarse cells away. Large protection
    # reads the *Small-corrected* plane, so the two reaches must add.
    if splotches:
        return (152 if protect else 100) if large else (68 if protect else 52)
    return 48 if fringes else 0


def pool(values, scale, *, maximum=False):
    h, w = values.shape[:2]
    pad = ((0, -h % scale), (0, -w % scale)) + ((0, 0),) * (values.ndim - 2)
    cells = np.pad(values, pad, mode="edge").reshape(
        (-(h // -scale), scale, -(w // -scale), scale) + values.shape[2:]
    )
    return cells.max((1, 3)) if maximum else cells.mean((1, 3), dtype=np.float32)


def box(values, radius):
    return cv2.boxFilter(values, -1, (2 * radius + 1,) * 2, borderType=cv2.BORDER_REPLICATE)


def neighbours(shape, coarse, scale, origin=(0, 0)):
    """Four samples from cell centres. Origin is (y, x) in the coarse map's frame."""
    axes = [(np.arange(n, dtype=np.float32) + offset + .5) / scale - .5
            for n, offset in zip(shape, origin)]
    lo = [np.floor(axis).astype(np.int32) for axis in axes]
    fractions = [axis - index.astype(np.float32) for axis, index in zip(axes, lo)]
    for dy in (0, 1):
        yy = np.clip(lo[0] + dy, 0, coarse.shape[0] - 1)
        wy = fractions[0] if dy else 1 - fractions[0]
        for dx in (0, 1):
            xx = np.clip(lo[1] + dx, 0, coarse.shape[1] - 1)
            wx = fractions[1] if dx else 1 - fractions[1]
            yield (yy[:, None], xx[None, :]), wy[:, None] * wx[None, :]


def sample(values, shape, scale, origin=(0, 0)):
    if _delivery_tile.get() and origin == (0, 0):
        native = denoise_filters.grain_resample(values, shape, scale)
        if native is not None:
            return native
    result = np.zeros(shape + values.shape[2:], np.float32)
    for idx, area in neighbours(shape, values, scale, origin):
        result += values[idx] * (area if values.ndim == 2 else area[..., None])
    return result


def ramp(x, low, high):
    return np.clip((x - low) / (high - low), 0, 1)


def _b3(values, step):
    kernel = np.zeros(4 * step + 1, np.float32)
    kernel[::step] = ad.B3
    return cv2.sepFilter2D(values, -1, kernel, kernel, borderType=cv2.BORDER_REFLECT_101)


def _gain(band, variance, controls, model, level, scale):
    power = box(band * band, max(1, round(3 / scale)))
    gains = []
    luma, chroma = controls.strengths()
    for c, strength in enumerate((luma, chroma, chroma)):
        gains.append(ad._band_gain(
            power[..., c], variance, strength * controls.size_multiplier(level),
            model.band_sigmas[c][level] * BAND_SIGMA_RATIO[level], level, controls.fine_band_multiplier(),
            controls.fine_band_floor(),
        ))
    return np.stack(gains, axis=-1)


def _variance(y, model):
    y = np.maximum(y, 0)
    return np.maximum(model.c * y * y + model.a * y + model.b, 1e-20)


def _lift(coarse, fine_y, fine_c, y, c, sigma, scale):
    if _delivery_tile.get():
        native = denoise_filters.grain_resample(coarse, fine_y.shape, scale, (fine_y, fine_c, y, c, sigma))
        if native is not None:
            return native
    result = np.zeros(fine_y.shape + (2,), np.float32)
    density = np.zeros_like(fine_y)
    for idx, w in neighbours(fine_y.shape, coarse, scale):
        dy = (fine_y - y[idx]) / np.maximum(.005 + .16 * np.maximum(y[idx], 0), 1e-6)
        dc = (fine_c - c[idx]) / (.13 + 2 * sigma[idx])[..., None]
        w = w / ((1 + dy * dy) * (1 + np.sum(dc * dc, axis=-1)))
        density += w
        result += coarse[idx] * w[..., None]
    return result / np.maximum(density, 1e-12)[..., None]


def _bounded(rgb, total, protect):
    bounds = np.full_like(total, np.inf)
    np.divide(rgb, -total, out=bounds, where=protect & (total < 0))
    scale = np.minimum(np.min(bounds, axis=-1) * np.float32(.999999), 1)
    return rgb + scale[..., None] * total


def wavelet(rgb, model, controls, fit, *, separate_evenness=False, band_core=None):
    rgb = np.ascontiguousarray(rgb, dtype=np.float32)
    values = rgb @ ad.OPPONENT.T
    y = rgb @ LUMA
    smooth = _b3(values, 1)
    fine_base = _b3(smooth, 2)
    variance = _variance(_b3(_b3(y, 1), 2), model)
    first, second = values - smooth, smooth - fine_base
    g0 = _gain(first, variance, controls, model, 0, 1)
    g1 = _gain(second, variance, controls, model, 1, 1)
    y_shift = None
    if fit is not None:
        m, b = fit[0]
        even = sample(box(pool(g1[..., 0], 4), 4), y.shape, 4)
        gain = np.clip(m * even + b, 0, 1)
        if separate_evenness:
            y_shift = second[..., 0] * (gain - g1[..., 0])
        else:
            g1[..., 0] += controls.grain_evenness * (gain - g1[..., 0])
    fine = first * (g0 - 1) + second * (g1 - 1)

    half = pool(fine_base, 2)
    smooth = _b3(half, 2)
    band = half - smooth
    g2 = _gain(band, pool(variance, 2), controls, model, 2, 2)
    if fit is not None:
        m, b = fit[1]
        gain = np.clip(m * box(g2[..., 0], 9) + b, 0, 1)
        if separate_evenness:
            y_shift += sample(band[..., 0] * (gain - g2[..., 0]), y.shape, 2)
            y_shift *= np.float32(1 / np.sqrt(3))
        else:
            g2[..., 0] += controls.grain_evenness * (gain - g2[..., 0])
    quarter = pool(smooth, 2)
    qy = pool(y, 4)
    qvar = pool(variance, 4)
    shape = y.shape
    qstd = sample(np.sqrt(qvar), shape, 4)
    light = np.maximum(box(y, 1), 0) + 2 * qstd + 1e-7
    native_c = (rgb @ CHROMA.T) / light[..., None]
    qc, hc = pool(native_c, 4), pool(native_c, 2)
    noise = np.maximum(1.25 * box(ship._magnitude(qc - box(qc, 1)), 4), .004)
    hnoise = sample(noise, hc.shape[:2], 2)
    hy = pool(y, 2)
    coarse = np.zeros_like(quarter)
    for level, step in ((3, 2), (4, 4)):
        low = _b3(quarter, step)
        band_q = quarter - low
        gain = _gain(band_q, qvar, controls, model, level, 4)
        coarse += band_q * (gain - 1)
        quarter = low

    l = g2 - 1
    half_fix = band * l
    half_uv = _lift(half_fix[..., 1:], y, native_c, hy, hc, hnoise, 2)
    coarse_uv = _lift(coarse[..., 1:], y, native_c, qy, qc, noise, 4)
    native_chroma_delta = fine[..., 1:] + half_uv + coarse_uv
    half_y = sample(half_fix[..., 0], shape, 2)
    coarse_y = sample(coarse[..., 0], shape, 4)
    native_luma_delta = (fine[..., 0] + half_y + coarse_y) * np.float32(1 / np.sqrt(3))
    # Start spot cleanup on the wavelet result, not on the raw noisy signal.
    # Shipping adaptive reconstruction is signed. Presence of a near-zero
    # channel must not veto the brightness correction. Bound only the subsequent
    # zero-Y correction, relative to its actual (possibly signed) input.
    base = rgb + native_luma_delta[..., None] + native_chroma_delta @ CHROMA
    if band_core is not None:
        # Only the colour analysis needs the fixed solve's halo. Keep four
        # independent brightness corrections for the output core alone.
        # Project each complete band onto scene luminance. The arithmetic
        # mean alone leaves the Y component of green/magenta noise behind
        # when the live colour control is constrained to preserve Y.
        weights = ad.OPPONENT @ LUMA
        bands = np.stack((
            (first[band_core] * (g0[band_core] - 1)) @ weights,
            (second[band_core] * (g1[band_core] - 1)) @ weights,
            half_y[band_core] * weights[0] + half_uv[band_core] @ weights[1:],
            coarse_y[band_core] * weights[0] + coarse_uv[band_core] @ weights[1:],
        ), axis=-1)
        return base, y, qvar, y_shift, bands
    return (base, y, qvar, y_shift) if separate_evenness else (base, y, qvar)


def gauss_kernel_1d(sigma: float, radius: int) -> np.ndarray:
    xs = np.arange(-radius, radius + 1, dtype=np.float32)
    k = np.exp(-0.5 * (xs / sigma) ** 2)
    return (k / k.sum()).astype(np.float32)

K125 = gauss_kernel_1d(1.25, 5)
K14  = gauss_kernel_1d(1.40, 6)
K085 = gauss_kernel_1d(0.85, 4)

def sep_gauss(img: np.ndarray, k: np.ndarray) -> np.ndarray:
    return cv2.sepFilter2D(img, -1, k, k, borderType=cv2.BORDER_REFLECT_101)

def smoothstep(e0: float, e1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)

def _guarded_fringe(rgb: np.ndarray, qvar: np.ndarray):
    """Step 35b shoulder repair used by fringe-clean-grain.wgsl, without tangent smoothing."""
    h, w = rgb.shape[:2]
    y = rgb @ LUMA
    uv = rgb @ CHROMA.T
    feats = np.concatenate([y[..., None], uv], axis=-1)
    f_blur = sep_gauss(feats, K125)
    # Sobel matching splitFringeSobel: (b - a) * [1.5, 1, 1] * 0.125
    gradient_scale = np.float32(.125) * np.array([1.5, 1., 1.], np.float32)
    dx = cv2.Sobel(f_blur, cv2.CV_32F, 1, 0, ksize=3, borderType=cv2.BORDER_REFLECT_101) * (gradient_scale)
    dy = cv2.Sobel(f_blur, cv2.CV_32F, 0, 1, ksize=3, borderType=cv2.BORDER_REFLECT_101) * (gradient_scale)
    tens = np.stack([np.sum(dx * dx, axis=-1), np.sum(dx * dy, axis=-1), np.sum(dy * dy, axis=-1)], axis=-1)
    del f_blur, dx, dy
    g = sep_gauss(tens, K14)
    del tens
    shoulders = sep_gauss(feats, K085)

    sigma = np.maximum(sample(np.sqrt(qvar), (h, w), 4), 1e-7)
    strength = np.hypot(g[..., 0] - g[..., 2], 2.0 * g[..., 1])
    coherence = strength / np.maximum(g[..., 0] + g[..., 2], 1e-20)
    slope = np.sqrt(np.maximum(0.5 * (g[..., 0] + g[..., 2] + strength), 0.0)) / sigma
    theta = 0.5 * np.arctan2(2.0 * g[..., 1], g[..., 0] - g[..., 2])
    nx, ny = np.cos(theta), np.sin(theta)
    amount = smoothstep(0.16, 0.40, slope) * smoothstep(0.45, 0.75, coherence)

    yy = np.arange(h, dtype=np.float32)[:, None]
    xx = np.arange(w, dtype=np.float32)[None, :]
    def remap_shoulder(sign: float):
        mx = xx + sign * 7.0 * nx
        my = yy + sign * 7.0 * ny
        return cv2.remap(shoulders, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101)

    left = remap_shoulder(-1.0)
    right = remap_shoulder(1.0)
    chord = right[..., 1:] - left[..., 1:]
    t = np.clip(np.sum((uv - left[..., 1:]) * chord, axis=-1) / np.maximum(np.sum(chord * chord, axis=-1), 1e-20), 0.0, 1.0)
    proj = left[..., 1:] + t[..., None] * chord

    c_mag = np.hypot(uv[..., 0], uv[..., 1])
    p_mag = np.hypot(proj[..., 0], proj[..., 1])
    shrink = smoothstep(0.0, 1.0, (c_mag - p_mag) / np.maximum(0.05 * c_mag + 0.08 * sigma, 1e-6))
    pilot_y = shoulders[..., 0]
    light_floor = 2.0 * sigma + 1e-6
    sat = c_mag / (np.maximum(pilot_y, 0.0) + light_floor)
    sat_l = np.hypot(left[..., 1], left[..., 2]) / (np.maximum(left[..., 0], 0.0) + light_floor)
    sat_r = np.hypot(right[..., 1], right[..., 2]) / (np.maximum(right[..., 0], 0.0) + light_floor)
    lower_sh = np.minimum(sat_l, sat_r)
    shoulder_ok = smoothstep(0.0, 1.0, (sat - lower_sh) / np.maximum(0.10 * sat, 1e-4))
    high_y = np.maximum(left[..., 0], right[..., 0])
    ridge_ok = 1.0 - smoothstep(0.0, 1.0, (pilot_y - high_y) / np.maximum(0.25 * high_y + 2.0 * sigma, 1e-5))
    delta = proj - uv
    d_mag = np.hypot(delta[..., 0], delta[..., 1])
    excess = np.maximum(1.0 - 0.08 * sigma / np.maximum(d_mag, 1e-12), 0.0)
    fringe_uv = (amount * shrink * shoulder_ok * ridge_ok * excess)[..., None] * delta

    return fringe_uv


def colour_deltas(adaptive, source_y, qvar, controls, *, splotches, fringes):
    guarded = fringes and controls.stronger_fringe_repair
    fringe = _guarded_fringe(adaptive, qvar) if guarded else None
    if guarded and not splotches:
        return fringe, None
    qy = pool(source_y, 4)
    peak = cv2.dilate(pool(source_y, 4, maximum=True), np.ones((11, 11), np.uint8))
    hi = ramp(peak, .065, .125)
    local_l = np.maximum(box(qy, 3), 0)
    texture = box(np.abs(qy - box(qy, 1)), 1)
    structure = ramp(texture / np.maximum(local_l + 3 * np.sqrt(qvar), 1e-6), .045, .15)
    limit = (1 - .97 * hi) * (1 - structure * ramp(local_l, .004, .015))
    shape = source_y.shape
    y = adaptive @ LUMA
    local = box(y, 1)
    luma_noise = np.maximum(1.25 * box(np.abs(y - box(y, 2)), 16), 1e-7)
    light = np.maximum(local, 0) + 2 * luma_noise
    native_c = (adaptive @ CHROMA.T) / light[..., None]
    hc = pool(native_c, 2)
    qc = pool(hc, 2)
    # Measure high-frequency residual before pooling, but use only a coarse
    # noise map for the spot search. B borrows a wider, protected noise envelope.
    native_noise = pool(ship._magnitude(native_c - box(native_c, 2)), 4)
    noise = np.maximum(1.25 * box(native_noise, 4), 1e-7)
    hy, qy = pool(y, 2), pool(y, 4)
    dark = 1 - ramp(qy, .006, .014)
    spots = None
    if fringes and not guarded:
        median = np.stack([cv2.medianBlur(np.ascontiguousarray(native_c[..., k]), 5) for k in (0, 1)], axis=-1)
        residual = native_c - median
        sharp = np.abs(local - box(local, 3))
        edge = .45 * sample(hi, shape, 4)
        edge *= ramp(sharp / np.maximum(light + 2 * sample(np.sqrt(qvar), shape, 4), 1e-6), .06, .24)
        edge *= ramp(ship._magnitude(residual) / sample(noise, shape, 4), 3, 8)
        fringe = -residual * (edge * light)[..., None]
    if splotches:
        half_noise = sample(noise, hc.shape[:2], 2)
        small = ship._colour_pass(hc, half_noise, sample(limit, hc.shape[:2], 2),
                                  sample(dark, hc.shape[:2], 2), 6, 1, 1)
        if controls.protect_color_edges:
            small = ship._protect_splotch_edges(small, hc, half_noise)
        relative = _lift(small, y, native_c, hy, hc, half_noise, 2)
        if controls.splotch_size == "large":
            after_small = qc - pool(small, 2)
            large = ship._colour_pass(after_small, noise, limit, dark, 7, 1, 1)
            if controls.protect_color_edges:
                large = ship._protect_splotch_edges(large, after_small, noise)
            relative += _lift(large, y, native_c, qy, qc, noise, 4)
        spots = -relative * light[..., None]

    return fringe, spots


def mix_prepared(rgb, uv):
    """Keep brightness and each channel's floor at the live slider weights."""
    delta = uv @ CHROMA
    delta -= (delta @ LUMA)[..., None]
    # A common scale selected by the first channel to cross zero can
    # abruptly change the other two when a cached sample rounds across
    # zero. Limit each decrease, then fund the increases with exactly
    # the brightness removed. Preserve negative inputs without deepening them.
    decrease = np.minimum(np.maximum(rgb, 0), np.maximum(-delta, 0))
    increase = np.maximum(delta, 0)
    scale = (decrease @ LUMA) / np.maximum(increase @ LUMA, np.float32(1e-30))
    return (rgb - decrease) + increase * scale[..., None]


def apply(rgb, fringe, spots, amount):
    if fringe is None and (spots is None or amount == 0):
        return rgb
    total = spots * np.float32(amount) if spots is not None else fringe
    if fringe is not None and spots is not None:
        total = fringe + total
    colour = total @ CHROMA
    colour -= (colour @ LUMA)[..., None]
    return _bounded(rgb, colour, rgb >= 0)
