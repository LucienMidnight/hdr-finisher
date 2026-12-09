"""CPU-only Clean Grain candidates for the Phase 1 offline sheet.

Guided B3, L2 keep, coarse Wiener and guarded fringe are adapted from the
cg-0 Neon ablation; the 2/1.8 coefficient is from Astra's probe. The
quarter-grid variance guide is the Dec 7 Step 4 math, already in that ablation.
"""
from dataclasses import dataclass, replace

import cv2
import numpy as np

from hdr_finisher import denoise_adaptive as ad, denoise_clean_split as split
from hdr_finisher import denoise_grain as grain


@dataclass(frozen=True)
class Candidate:
    edge_keep: bool = False
    boost: float = 1.
    taper: bool = False
    guided: bool = False
    variance_guide: bool = False
    midtones: bool = False
    guarded: bool = False


AB = Candidate(edge_keep=True, boost=1.6)
CANDIDATES = {
    "A": Candidate(edge_keep=True),
    "B-1.5": Candidate(boost=1.5),
    "B-1.6": Candidate(boost=1.6),
    "B-2.0": Candidate(boost=2/1.8),
    "C": Candidate(boost=1.6, taper=True),
    "D": Candidate(guided=True),
    "E": Candidate(variance_guide=True),
    "F": Candidate(midtones=True),
    "AB": AB,
    "ABC": replace(AB, taper=True),
    "ABD": replace(AB, guided=True),
}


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

def coarse_b3_guided(values: np.ndarray, guide_c: np.ndarray, guide_noise: np.ndarray, step: int) -> np.ndarray:
    """Exact Step 30 coarseBlur on chroma channels (.1:) while keeping luma (.0) linear B3."""
    luma_low = split._b3(values[..., 0], step)
    chroma = values[..., 1:].copy()
    scale = (0.08 + 3.0 * guide_noise)[..., None]
    w_b3 = ad.B3  # (1, 4, 6, 4, 1) / 16
    h, w = chroma.shape[:2]
    for axis in (1, 0):  # x then y (matches WGSL axis=0 then axis=1)
        out = np.zeros_like(chroma)
        wsum = np.zeros((h, w), dtype=np.float32)
        for idx_i, i in enumerate((-2, -1, 0, 1, 2)):
            shift = i * step
            if axis == 1:
                xs = np.abs(np.arange(w) + shift)
                xs = np.minimum(xs, 2 * (w - 1) - xs)
                xs = np.clip(xs, 0, w - 1)
                c_tap = chroma[:, xs, :]
                g_tap = guide_c[:, xs, :]
            else:
                ys = np.abs(np.arange(h) + shift)
                ys = np.minimum(ys, 2 * (h - 1) - ys)
                ys = np.clip(ys, 0, h - 1)
                c_tap = chroma[ys, :, :]
                g_tap = guide_c[ys, :, :]
            diff = (g_tap - guide_c) / scale
            density = 1.0 + np.sum(diff * diff, axis=-1)
            wt = np.float32(w_b3[idx_i]) / (density * density)
            out += wt[..., None] * c_tap
            wsum += wt
        chroma = out / np.maximum(wsum, 1e-12)[..., None]
    return np.concatenate([luma_low[..., None], chroma], axis=-1)

def guarded_fringe_cpu(rgb: np.ndarray, qvar: np.ndarray):
    """Exact Step 35b guarded +/-7px fringe repair (fringe-clean-grain.wgsl / fringe.wgsl) (no tangent luma)."""
    h, w = rgb.shape[:2]
    y = rgb @ split.LUMA
    uv = rgb @ split.CHROMA.T
    feats = np.concatenate([y[..., None], uv], axis=-1)
    f_blur = sep_gauss(feats, K125)
    # Sobel matching splitFringeSobel: (b - a) * [1.5, 1, 1] * 0.125
    dx = cv2.Sobel(f_blur, cv2.CV_32F, 1, 0, ksize=3, borderType=cv2.BORDER_REFLECT_101) * (0.125 * np.array([1.5, 1.0, 1.0], np.float32))
    dy = cv2.Sobel(f_blur, cv2.CV_32F, 0, 1, ksize=3, borderType=cv2.BORDER_REFLECT_101) * (0.125 * np.array([1.5, 1.0, 1.0], np.float32))
    tens = np.stack([np.sum(dx * dx, axis=-1), np.sum(dx * dy, axis=-1), np.sum(dy * dy, axis=-1)], axis=-1)
    g = sep_gauss(tens, K14)
    shoulders = sep_gauss(feats, K085)

    sigma = np.maximum(split.sample(np.sqrt(qvar), (h, w), 4), 1e-7)
    strength = np.hypot(g[..., 0] - g[..., 2], 2.0 * g[..., 1])
    coherence = strength / np.maximum(g[..., 0] + g[..., 2], 1e-20)
    slope = np.sqrt(np.maximum(0.5 * (g[..., 0] + g[..., 2] + strength), 0.0)) / sigma
    theta = 0.5 * np.arctan2(2.0 * g[..., 1], g[..., 0] - g[..., 2])
    nx, ny = np.cos(theta), np.sin(theta)
    amount = smoothstep(0.16, 0.40, slope) * smoothstep(0.45, 0.75, coherence)

    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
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


def coarse_gain(band, variance, controls, model, level, scale, chromaticity, variant):
    if variant.boost == 1. or controls.color_noise == 0:
        return split._gain(band, variance, controls, model, level, scale)
    if not variant.taper:
        coarse = replace(controls, color_noise=controls.color_noise * variant.boost)
        return split._gain(band, variance, coarse, model, level, scale)

    # Screen out pooled chroma noise before judging how vivid the surface is.
    saturation = grain._magnitude(split.box(chromaticity, 1))
    boost = 1. + (variant.boost - 1.) * (1. - smoothstep(.06, .24, saturation))
    energy = split.box(band * band, max(1, round(3 / scale)))
    size = controls.size_multiplier(level)
    luma, chroma = controls.strengths()
    chroma_variance = variance * (boost * boost)
    return np.stack([
        ad._band_gain(energy[..., c], variance if c == 0 else chroma_variance,
                      size * (luma if c == 0 else chroma),
                      model.band_sigmas[c][level] * split.BAND_SIGMA_RATIO[level],
                      level, controls.fine_band_multiplier(), controls.fine_band_floor())
        for c in range(3)
    ], axis=-1)


def wavelet(rgb, model, controls, fit, variant, *, project_guided=True):
    """Keep stock's pre-Evenness colour input and separate brightness term."""
    if (not any((variant.edge_keep, variant.boost != 1., variant.guided,
                 variant.variance_guide)) or controls.amount == 0):
        return split.wavelet(rgb, model, controls, fit, separate_evenness=True)
    if controls.color_noise == 0 or not any((controls.medium_noise, controls.coarse_noise)):
        variant = replace(variant, edge_keep=False, boost=1., guided=False)
    rgb = np.ascontiguousarray(rgb, dtype=np.float32)
    values = rgb @ ad.OPPONENT.T
    y = rgb @ split.LUMA
    smooth = split._b3(values, 1)
    fine_base = split._b3(smooth, 2)
    if variant.variance_guide:
        y_guide = split.sample(split.box(split.pool(y, 4), 1), y.shape, 4)
        variance = split._variance(y_guide, model)
    else:
        variance = split._variance(split._b3(split._b3(y, 1), 2), model)
    first, second = values - smooth, smooth - fine_base
    g0 = split._gain(first, variance, controls, model, 0, 1)
    g1 = split._gain(second, variance, controls, model, 1, 1)
    y_shift = None
    if fit is not None:
        m, b = fit[0]
        even = split.sample(split.box(split.pool(g1[..., 0], 4), 4), y.shape, 4)
        gain = np.clip(m * even + b, 0, 1)
        y_shift = second[..., 0] * (gain - g1[..., 0])
    fine = first * (g0 - 1) + second * (g1 - 1)

    qvar = split.pool(variance, 4)
    shape = y.shape
    qstd = split.sample(np.sqrt(qvar), shape, 4)
    light = np.maximum(split.box(y, 1), 0) + 2 * qstd + 1e-7
    native_c = (rgb @ split.CHROMA.T) / light[..., None]
    qc, hc = split.pool(native_c, 4), split.pool(native_c, 2)
    noise = np.maximum(1.25 * split.box(grain._magnitude(qc - split.box(qc, 1)), 4), .004)
    hnoise = split.sample(noise, hc.shape[:2], 2)
    hy, qy = split.pool(y, 2), split.pool(y, 4)

    half = split.pool(fine_base, 2)
    if variant.guided:
        smooth_h = coarse_b3_guided(half, hc, hnoise, 2)
    else:
        smooth_h = split._b3(half, 2)
    band = half - smooth_h
    hvar = split.pool(variance, 2)
    g2 = coarse_gain(band, hvar, controls, model, 2, 2, hc, variant)
    if variant.edge_keep and controls.medium_noise > 0:
        sig2 = np.asarray(model.band_sigmas, np.float32)[:, 2]
        p2 = split.box(band * band, 1)
        snr = np.sum(p2 / np.maximum(hvar[..., None] * (sig2 * sig2), 1e-20), axis=-1)
        edge2 = split.ramp(snr, 10.0, 24.0)
        np.maximum(g2[..., 1:], (0.90 * edge2)[..., None], out=g2[..., 1:])
    if fit is not None:
        m, b = fit[1]
        gain = np.clip(m * split.box(g2[..., 0], 9) + b, 0, 1)
        y_shift += split.sample(band[..., 0] * (gain - g2[..., 0]), shape, 2)
        y_shift *= np.float32(1 / np.sqrt(3))

    quarter = split.pool(smooth_h, 2)
    coarse = np.zeros_like(quarter)
    for level, step in ((3, 2), (4, 4)):
        if variant.guided:
            low = coarse_b3_guided(quarter, qc, noise, step)
        else:
            low = split._b3(quarter, step)
        band_q = quarter - low
        gain = coarse_gain(band_q, qvar, controls, model, level, 4, qc, variant)
        coarse += band_q * (gain - 1)
        quarter = low

    half_fix = band * (g2 - 1)
    native_luma_delta = (
        fine[..., 0] + split.sample(half_fix[..., 0], shape, 2) + split.sample(coarse[..., 0], shape, 4)
    ) * np.float32(1 / np.sqrt(3))
    half_delta = split._lift(half_fix[..., 1:], y, native_c, hy, hc, hnoise, 2)
    quarter_delta = split._lift(coarse[..., 1:], y, native_c, qy, qc, noise, 4)
    if variant.guided and project_guided:
        coarse_chroma = half_delta + quarter_delta
        c_rgb = coarse_chroma @ split.CHROMA
        c_rgb -= (c_rgb @ split.LUMA)[..., None]
        pre = rgb + native_luma_delta[..., None] + fine[..., 1:] @ split.CHROMA
        base = split._bounded(pre, c_rgb, pre >= 0)
    else:
        base = rgb + native_luma_delta[..., None] + (fine[..., 1:] + half_delta + quarter_delta) @ split.CHROMA
    return base, y, qvar, y_shift

def relaxed_splotches(adaptive, source_y, qvar, controls):
    """The stock Small/Large splotch endpoint with 50%, not 97%, peak suppression.

    This leaves the original structure and darkness terms and does not
    affect the independently calculated stock or guarded fringe endpoint.
    """
    qy = split.pool(source_y, 4)
    peak = cv2.dilate(split.pool(source_y, 4, maximum=True), np.ones((11, 11), np.uint8))
    hi = split.ramp(peak, .065, .125)
    local_l = np.maximum(split.box(qy, 3), 0)
    texture = split.box(np.abs(qy - split.box(qy, 1)), 1)
    structure = split.ramp(texture / np.maximum(local_l + 3 * np.sqrt(qvar), 1e-6), .045, .15)
    limit = (1 - .50 * hi) * (1 - structure * split.ramp(local_l, .004, .015))
    y = adaptive @ split.LUMA
    local = split.box(y, 1)
    luma_noise = np.maximum(1.25 * split.box(np.abs(y - split.box(y, 2)), 16), 1e-7)
    light = np.maximum(local, 0) + 2 * luma_noise
    native_c = (adaptive @ split.CHROMA.T) / light[..., None]
    hc = split.pool(native_c, 2)
    qc = split.pool(hc, 2)
    # Measure high-frequency residual before pooling, but use only a coarse
    # noise map for the spot search. B borrows a wider, protected noise envelope.
    native_noise = split.pool(grain._magnitude(native_c - split.box(native_c, 2)), 4)
    noise = np.maximum(1.25 * split.box(native_noise, 4), 1e-7)
    hy, qy = split.pool(y, 2), split.pool(y, 4)
    dark = 1 - split.ramp(qy, .006, .014)
    half_noise = split.sample(noise, hc.shape[:2], 2)
    small = grain._colour_pass(hc, half_noise, split.sample(limit, hc.shape[:2], 2),
                              split.sample(dark, hc.shape[:2], 2), 6, 1, 1)
    if controls.protect_color_edges:
        small = grain._protect_splotch_edges(small, hc, half_noise)
    relative = split._lift(small, y, native_c, hy, hc, half_noise, 2)
    if controls.splotch_size == "large":
        after_small = qc - split.pool(small, 2)
        large = grain._colour_pass(after_small, noise, limit, dark, 7, 1, 1)
        if controls.protect_color_edges:
            large = grain._protect_splotch_edges(large, after_small, noise)
        relative += split._lift(large, y, native_c, qy, qc, noise, 4)
    spots = -relative * light[..., None]

    return spots
