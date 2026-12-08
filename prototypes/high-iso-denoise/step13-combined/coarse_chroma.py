"""Split-resolution coarse chroma repair and High ISO slider endpoints."""
import cv2
import numpy as np

from hdr_finisher import denoise_adaptive as ad
from hdr_finisher import denoise_clean_split as split


from hdr_finisher.denoise_high_iso import coarse_band_sigmas


def repair_colour(rgb, denoised, model, luma, opponent, *, step4=4, extras=False):
    y = rgb @ luma
    c = rgb @ opponent.T
    variance = split._variance(split._b3(split._b3(denoised @ luma, 1), 2), model)
    half = split.pool(c, 2)
    low = split._b3(half, 2)
    quarter = split.pool(low, 2)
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

    half_delta, half_extra = correction(half - low, split.pool(variance, 2), 2, 2)
    low = split._b3(quarter, 2)
    q3, q3_extra = correction(quarter - low, qvar, 3, 1)
    q4, q4_extra = correction(low - split._b3(low, step4), qvar, 4, 1)

    light = np.maximum(split.box(y, 1), 0) + 2 * split.sample(np.sqrt(qvar), y.shape, 4) + 1e-7
    native_c = c / light[..., None]
    hy, qy = split.pool(y, 2), split.pool(y, 4)
    hc, qc = split.pool(native_c, 2), split.pool(native_c, 4)
    residual = qc - split.box(qc, 1)
    noise = np.maximum(1.25 * split.box(np.hypot(residual[..., 0], residual[..., 1]), 4), .004)
    hnoise = split.sample(noise, hc.shape[:2], 2)

    def lift(h, q):
        return (split._lift(h, y, native_c, hy, hc, hnoise, 2)
                + split._lift(q, y, native_c, qy, qc, noise, 4))

    def chroma_rgb(delta):
        result = delta @ opponent
        return result - ((result @ luma) / luma.sum())[..., None]

    clean = rgb + chroma_rgb(lift(half_delta, q3 + q4))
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
    sums = np.zeros_like(values)
    weights = np.zeros_like(values)
    for row, wy in enumerate(ad.B3):
        for col, wx in enumerate(ad.B3):
            diff = padded_guide[row:row+h, col:col+w] - guide
            dy, dc = diff[..., 0] / scale, diff[..., 1:] / .08
            yw = wy * wx / (1 + dy * dy) ** 2
            cw = yw / (1 + np.sum(dc * dc, axis=-1))
            weight = np.stack((yw, cw, cw), axis=-1)
            weights += weight
            sums += weight * padded[row:row+h, col:col+w]
    smooth = sums / weights - values
    extra_y = smooth[..., 0] * (.85 / luma.sum())
    extra_c = chroma_rgb(.65 * smooth[..., 1:] + lift(half_extra, q3_extra + q4_extra))
    return clean, extra_y, extra_c
