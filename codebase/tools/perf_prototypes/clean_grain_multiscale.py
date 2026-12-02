"""Split-resolution Clean Grain experiment. Not imported by the app."""

import cv2
import numpy as np

from hdr_finisher import denoise_adaptive as ad, denoise_grain as ship
from .pyramid import box, neighbours, pool, ramp, sample

LUMA, CHROMA = ship.LUMA, ship.CHROMA
# Standard-deviation ratios of the decimated and undecimated band impulse
# responses (interior white noise). Native bands 0–1 have the same response.
BAND_SIGMA_RATIO = (1., 1., .963727, .956410, .988937)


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


def _equalise(gain, band, limit, chroma, noise, scale, protect_edges):
    """Remove excess chroma gain relative to the unweighted local floor."""
    floor = box(gain, round(14 / scale))
    correction = -.85 * band * np.maximum(gain - floor, 0) * limit[..., None]
    if protect_edges:
        correction = ship._protect_splotch_edges(correction, chroma, noise)
    return correction


def _lift(coarse, fine_y, fine_c, y, c, sigma, scale):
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


def resolve(rgb, model, controls, fit, *, even_colour=False):
    """Resolve a frame or a four-aligned native crop with coarse-plane padding.

    The native Wiener neighbourhood stops at radius 9. Evenness is read
    from a quarter-resolution box with the shipping frame energy fit.
    """
    if not controls.amount or not (controls.luminance or controls.color_noise):
        return rgb.copy(), {"y_error": 0., "y_nonidentical": 0, "y_beyond_roundoff": 0, "new_negative": 0}
    if controls.method != "clean_grain":
        raise ValueError("This experiment only implements Clean Grain")
    rgb = np.ascontiguousarray(rgb, dtype=np.float32)
    values = rgb @ ad.OPPONENT.T
    y = rgb @ LUMA
    smooth = _b3(values, 1)
    fine_base = _b3(smooth, 2)
    variance = _variance(_b3(_b3(y, 1), 2), model)
    first, second = values - smooth, smooth - fine_base
    g0 = _gain(first, variance, controls, model, 0, 1)
    g1 = _gain(second, variance, controls, model, 1, 1)
    if fit is not None:
        m, b = fit[0]
        even = sample(box(pool(g1[..., 0], 4), 4), y.shape, 4)
        gain = np.clip(m * even + b, 0, 1)
        g1[..., 0] += controls.grain_evenness * (gain - g1[..., 0])
    fine = first * (g0 - 1) + second * (g1 - 1)

    half = pool(fine_base, 2)
    smooth = _b3(half, 2)
    band = half - smooth
    g2 = _gain(band, pool(variance, 2), controls, model, 2, 2)
    if fit is not None:
        m, b = fit[1]
        gain = np.clip(m * box(g2[..., 0], 9) + b, 0, 1)
        g2[..., 0] += controls.grain_evenness * (gain - g2[..., 0])
    quarter = pool(smooth, 2)
    qy = pool(y, 4)
    qvar = pool(variance, 4)
    peak = cv2.dilate(pool(y, 4, maximum=True), np.ones((11, 11), np.uint8))
    local_l = np.maximum(box(qy, 3), 0)
    texture = box(np.abs(qy - box(qy, 1)), 1)
    structure = ramp(texture / np.maximum(local_l + 3 * np.sqrt(qvar), 1e-6), .045, .15)
    shape = y.shape
    qstd = sample(np.sqrt(qvar), shape, 4)
    light = np.maximum(box(y, 1), 0) + 2 * qstd + 1e-7
    native_c = (rgb @ CHROMA.T) / light[..., None]
    qc, hc = pool(native_c, 4), pool(native_c, 2)
    noise = np.maximum(1.25 * box(ship._magnitude(qc - box(qc, 1)), 4), .004)
    hnoise = sample(noise, hc.shape[:2], 2)
    hy = pool(y, 2)
    hi = ramp(peak, .065, .125)
    even_limit = (1 - structure) * (1 - hi)
    coarse = np.zeros_like(quarter)
    even_delta = np.zeros_like(quarter[..., 1:])
    for level, step in ((3, 2), (4, 4)):
        low = _b3(quarter, step)
        band_q = quarter - low
        gain = _gain(band_q, qvar, controls, model, level, 4)
        if even_colour:
            even_delta += _equalise(gain[..., 1:], band_q[..., 1:], even_limit, qc, noise, 4,
                                    controls.protect_color_edges)
        coarse += band_q * (gain - 1)
        quarter = low

    limit = (1 - .97 * hi) * (1 - structure * ramp(local_l, .004, .015))
    l = g2 - 1
    half_fix = band * l
    native_luma_delta = (
        fine[..., 0] + sample(half_fix[..., 0], shape, 2) + sample(coarse[..., 0], shape, 4)
    ) * np.float32(1 / np.sqrt(3))
    native_chroma_delta = (fine[..., 1:] + _lift(
        half_fix[..., 1:], y, native_c, hy, hc, hnoise, 2
    ) + _lift(coarse[..., 1:], y, native_c, qy, qc, noise, 4))
    # Start spot cleanup on the wavelet result, not on the raw noisy signal.
    # Shipping adaptive reconstruction is signed. Presence of a near-zero
    # channel must not veto the brightness correction. Bound only the subsequent
    # zero-Y correction, relative to its actual (possibly signed) input.
    adaptive = rgb + native_luma_delta[..., None] + native_chroma_delta @ CHROMA
    extra = np.zeros_like(native_chroma_delta)
    if even_colour:
        half_even = _equalise(g2[..., 1:], band[..., 1:], sample(even_limit, hc.shape[:2], 2),
                              hc, hnoise, 2, controls.protect_color_edges)
        extra = (_lift(even_delta, y, native_c, qy, qc, noise, 4) +
                 _lift(half_even, y, native_c, hy, hc, hnoise, 2))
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
    if even_colour:
        noise = (1 - structure) * np.minimum(noise, box(noise, 9)) + structure * noise
    hy, qy = pool(y, 2), pool(y, 4)
    dark = 1 - ramp(qy, .006, .014)
    if controls.clean_fringes:
        median = np.stack([cv2.medianBlur(np.ascontiguousarray(native_c[..., k]), 5) for k in (0, 1)], axis=-1)
        residual = native_c - median
        sharp = np.abs(box(y, 1) - box(box(y, 1), 3))
        edge = .45 * sample(hi, shape, 4)
        edge *= ramp(sharp / np.maximum(light + 2 * sample(np.sqrt(qvar), shape, 4), 1e-6), .06, .24)
        edge *= ramp(ship._magnitude(residual) / sample(noise, shape, 4), 3, 8)
        extra -= residual * (edge * light)[..., None]
    if controls.clean_splotches and controls.color_splotches:
        small = ship._colour_pass(hc, sample(noise, hc.shape[:2], 2), sample(limit, hc.shape[:2], 2),
                                  sample(dark, hc.shape[:2], 2), 6, 1, 1)
        if controls.protect_color_edges:
            small = ship._protect_splotch_edges(small, hc, sample(noise, hc.shape[:2], 2))
        relative = _lift(small, y, native_c, hy, hc, sample(noise, hc.shape[:2], 2), 2)
        if controls.splotch_size == "large":
            after_small = qc - pool(small, 2)
            large = ship._colour_pass(after_small, noise, limit, dark, 7, 1, 1)
            if controls.protect_color_edges:
                large = ship._protect_splotch_edges(large, after_small, noise)
            relative += _lift(large, y, native_c, qy, qc, noise, 4)
        extra -= relative * (light * controls.color_splotches)[..., None]

    colour = extra @ CHROMA
    colour -= (colour @ LUMA)[..., None]
    result = _bounded(adaptive, colour, adaptive >= 0)
    error = result @ LUMA - y
    # Signed RGB can cancel almost to zero. Roundoff is relative to the
    # component magnitudes, not the potentially cancelled scene Y itself.
    bound = 8 * np.finfo(np.float32).eps * ((np.abs(adaptive) + np.abs(result)) @ LUMA)
    return result, {
        "y_error": float(np.abs(error).max()),
        "y_nonidentical": int(np.count_nonzero(error)),
        "y_beyond_roundoff": int(np.count_nonzero(np.abs(error) > bound)),
        "new_negative": int(np.count_nonzero((adaptive >= 0) & (result < 0))),
    }


def shipping_crop(rgb, rect, model, controls, fit):
    """Read exactly the CPU shipping tile cores that intersect a native rectangle."""
    h, w = rgb.shape[:2]
    l, t, r, b = rect
    read = lambda y, x, end_y, end_x: rgb[y:end_y, x:end_x]
    splotches, fringe = ship._colour_controls(controls)
    splotches = splotches and controls.color_splotches > 0
    broad = splotches and controls.splotch_size == "large"
    margin = ship._colour_margin(splotches, fringe, broad)
    size = ad.TILE_SIZE - 2 * margin
    out = np.empty((b - t, r - l, 3), np.float32)
    for y in range(t // size * size, b, size):
        for x in range(l // size * size, r, size):
            base, core = ship._resolved_tile(read, h, w, (y, x), size, margin, model, controls, fit)
            if splotches or fringe:
                f, delta = ship.colour_delta(base, broad, splotches=splotches, fringes=fringe,
                                             separate=True, protect_edges=controls.protect_color_edges)
                if fringe:
                    base = ship.apply_colour(base, f, 1)
                if delta is not None:
                    base = ship.apply_colour(base, delta, controls.color_splotches)
            y0, x0, y1, x1 = max(y, t), max(x, l), min(y + size, b), min(x + size, r)
            out[y0-t:y1-t, x0-l:x1-l] = base[core][y0-y:y1-y, x0-x:x1-x]
    return out
