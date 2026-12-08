"""Split-resolution coarse chroma repair and High ISO slider endpoints."""
import cv2
import numpy as np

from cleanup import sample
from controls import smoothstep
from hdr_finisher import denoise_adaptive as ad
from hdr_finisher import denoise_clean_split as split


from hdr_finisher.denoise_high_iso import coarse_band_sigmas


def smooth_tangent(y, sigma, structure, *, strength):
    slope, coherence, nx, ny = structure
    amount = strength * smoothstep((slope - .12) / .20) * smoothstep((coherence - .30) / .35)
    amount *= 1 - .95 * smoothstep((slope - .55) / .35)
    x, yy = np.meshgrid(np.arange(y.shape[1], dtype=np.float32),
                        np.arange(y.shape[0], dtype=np.float32))
    offsets = (-2.2, -1.1, 0, 1.1, 2.2)
    taps = [sample(y, x, yy, -ny * s, nx * s) if s else y for s in offsets]
    median = np.median(taps, axis=0)
    scale = np.maximum(1.8 * sigma, .025 * np.abs(y) + 1e-5)
    numerator = np.zeros_like(y)
    density = np.zeros_like(y)
    for s, tap in zip(offsets, taps, strict=True):
        weight = np.exp(-.5 * ((s / (2.2 * .65)) ** 2 + ((tap - median) / scale) ** 2))
        numerator += weight * tap
        density += weight
    return y + amount * (numerator / density - y)


def chroma_lowpass(values, guide, noise, step):
    """Separable 5-tap B3 with the same chromaticity guide on both axes."""
    scale2 = (.08 + 3 * noise) ** 2
    for axis, size in enumerate(values.shape[:2][::-1]):
        positions = np.arange(size)
        numerator = np.zeros_like(values)
        density = np.zeros(values.shape[:2], dtype=np.float32)
        for offset, space in zip(range(-2, 3), ad.B3, strict=True):
            q = np.abs(positions + offset * step)
            q = np.minimum(q, 2 * (size - 1) - q)
            diff = np.take(guide, q, axis=1-axis) - guide
            weight = space / (1 + np.sum(diff * diff, axis=-1) / scale2) ** 2
            numerator += weight[..., None] * np.take(values, q, axis=1-axis)
            density += weight
        values = numerator / density[..., None]
    return values


def repair_colour(rgb, denoised, model, luma, opponent, *, step4=4, extras=False, tangents=None):
    y = rgb @ luma
    c = rgb @ opponent.T
    variance = split._variance(split._b3(split._b3(denoised @ luma, 1), 2), model)
    qvar = split.pool(variance, 4)
    sigmas = coarse_band_sigmas(model)

    def correction(band, var, level, radius):
        power = split.box(band * band, radius)
        noise = (2 * sigmas[level - 2]) ** 2 * var[..., None]
        den = np.maximum(power, 1e-20)
        full = np.maximum(power - noise, 0) / den
        delta = band * (full - 1)
        extra = band * (np.maximum(power - 4 * noise, 0) / den - full) if extras else None
        return delta, extra

    light = np.maximum(split.box(y, 1), 0) + 2 * split.sample(np.sqrt(qvar), y.shape, 4) + 1e-7
    native_c = c / light[..., None]
    hy, qy = split.pool(y, 2), split.pool(y, 4)
    hc, qc = split.pool(native_c, 2), split.pool(native_c, 4)
    residual = qc - split.box(qc, 1)
    noise = np.maximum(1.25 * split.box(np.hypot(residual[..., 0], residual[..., 1]), 4), .004)
    hnoise = split.sample(noise, hc.shape[:2], 2)

    half = split.pool(c, 2)
    low = chroma_lowpass(half, hc, hnoise, 2)
    half_delta, half_extra = correction(half - low, split.pool(variance, 2), 2, 2)
    quarter = split.pool(low, 2)
    low = chroma_lowpass(quarter, qc, noise, 2)
    q3, q3_extra = correction(quarter - low, qvar, 3, 1)
    q4, q4_extra = correction(low - chroma_lowpass(low, qc, noise, step4), qvar, 4, 1)

    def lift(h, q):
        return (split._lift(h, y, native_c, hy, hc, hnoise, 2)
                + split._lift(q, y, native_c, qy, qc, noise, 4))

    def chroma_rgb(delta):
        result = delta @ opponent
        return result - ((result @ luma) / luma.sum())[..., None]

    clean = split._bounded(rgb, chroma_rgb(lift(half_delta, q3 + q4)), rgb >= 0)
    if tangents is not None:
        default_y, refined_y = tangents
        clean += ((default_y - y) / luma.sum())[..., None]
    if not extras:
        return clean
    # The extra smooth is a small guided spatial pass on native values, with
    # separate weights so strong colour edges do not soften with luminance.
    values = np.dstack((y, c))
    guide = np.dstack((y, native_c))
    pad = lambda v: cv2.copyMakeBorder(v, 2, 2, 2, 2, cv2.BORDER_REPLICATE)
    padded, padded_guide = pad(values), pad(guide)
    scale = np.maximum(2.5 * np.sqrt(split._variance(y, model)), .01 * np.abs(y) + 1e-5)
    h, w = y.shape
    if tangents is None:
        default_y = refined_y = y
    refined_pad = pad(refined_y)
    refined_scale = np.maximum(2.5 * np.sqrt(split._variance(refined_y, model)), .01 * np.abs(refined_y) + 1e-5)
    chroma_sum = np.zeros_like(c)
    chroma_density = np.zeros_like(y)
    y_sum = np.zeros_like(y)
    y_density = np.zeros_like(y)
    best = np.zeros_like(y)
    for row, wy in enumerate(ad.B3):
        for col, wx in enumerate(ad.B3):
            diff = padded_guide[row:row+h, col:col+w] - guide
            dy, dc = diff[..., 0] / scale, diff[..., 1:] / .08
            yw = wy * wx / (1 + dy * dy) ** 2
            cw = yw / (1 + np.sum(dc * dc, axis=-1))
            chroma_density += cw
            chroma_sum += cw[..., None] * padded[row:row+h, col:col+w, 1:]
            if tangents is None or (row, col) != (2, 2):
                sample_y = refined_pad[row:row+h, col:col+w]
                diff_y = (sample_y - refined_y) / refined_scale
                weight_y = wy * wx / (1 + diff_y * diff_y) ** 2
                y_density += weight_y
                y_sum += weight_y * sample_y
                np.maximum(best, weight_y, out=best)
    if tangents is not None:
        center = np.minimum(ad.B3[2] ** 2, np.maximum(best, 1e-12))
        y_density += center
        y_sum += center * refined_y
    extra_y = (refined_y - default_y + .85 * (y_sum / y_density - refined_y)) / luma.sum()
    extra_c = chroma_rgb(.65 * (chroma_sum / chroma_density[..., None] - c) + lift(half_extra, q3_extra + q4_extra))
    return clean, extra_y, split._bounded(clean, extra_c, clean >= 0) - clean
