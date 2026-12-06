"""Offline Clean Grain ingredients. No persistent changes to backend modules."""

from dataclasses import replace
from functools import lru_cache
from unittest.mock import patch

import numpy as np

from hdr_finisher import denoise_adaptive as ad
from hdr_finisher import denoise_clean_split as split
from hdr_finisher import denoise_grain as grain


LUMA = ad.ACESCG_LUMINANCE
Y_BASIS = np.vstack((LUMA, ad.OPPONENT[1:]))
# Each row converts a unit coefficient back to RGB.
Y_INVERSE = np.linalg.inv(Y_BASIS).T
WINDOW = (3, 6, 5, 5, 7)
MILD_WINDOW = (3, 4, 4, 4, 5)
FIXED_DECAY = (.52, .56, .56)
MARGIN = 112


def y_model(frame, current):
    # The adaptive measurement uses OPPONENT for both band calibration and
    # clumping detection. Apply the replacement only during the serial fit.
    with patch.object(ad, "OPPONENT", Y_BASIS):
        measured = ad.estimate_adaptive_model(frame, workers=1)
    # Isolate the luma change. The chroma transform itself is unchanged.
    return replace(current, band_sigmas=(measured.band_sigmas[0], *current.band_sigmas[1:]))


def split_bands(values):
    low = split._b3(values, 1)
    yield values - low, 1
    current = split._b3(low, 2)
    yield low - current, 1
    current = split.pool(current, 2)
    low = split._b3(current, 2)
    yield current - low, 2
    current = split.pool(low, 2)
    for step in (2, 4):
        low = split._b3(current, step)
        yield current - low, 4
        current = low


@lru_cache(maxsize=1)
def coarse_rms_factors():
    # A 16px block can contain less than one L4 grain feature. The RMS must
    # retain its block mean, then correct the median for finite block support.
    rng = np.random.default_rng(713)
    ratios = [[], [], []]
    for _ in range(24):
        for i, (band, _) in enumerate(split_bands(rng.standard_normal((256, 256), dtype=np.float32))):
            if i < 2:
                continue
            inset = 64 // (2 if i == 2 else 4)
            core = band[inset:-inset, inset:-inset]
            block = ad._BLOCK // (2 if i == 2 else 4)
            power = np.square(core)
            powers = power.reshape(len(core)//block, block, core.shape[1]//block, block)
            local = np.sqrt(powers.mean(axis=(1, 3))) / np.sqrt(power.mean())
            ratios[i - 2].extend(local.ravel())
    return np.median(ratios, axis=1)


def measure_coarse(frame, current):
    """Direct split-lattice measurements on the stock flat estimation blocks."""
    height, width = frame.shape[:2]
    windows = ad._sample_tiles(height, width)
    _, eligible = ad._variance_observations(frame, windows)
    observed = []
    for y, x, b, r in windows:
        pixels = frame[y:b, x:r, :3]
        edges = ad._Edges(y == 0, b == height, x == 0, r == width, height, width)
        luma = pixels @ LUMA
        opp = pixels @ ad.OPPONENT.T
        sigma = np.sqrt(ad._noise_variance(luma, current, edges))
        spreads = ad._block_stds((opp[..., 0] - ad._atrous(opp[..., 0], 0, edges)) / sigma)
        variance = split._variance(split._b3(split._b3(luma, 1), 2), current)
        # Measure stock chroma, stock luma, and true Y on exactly the same blocks.
        planes = np.concatenate((opp, luma[..., None]), axis=-1)
        powers = []
        for level, (band, scale) in enumerate(split_bands(planes)):
            if level < 2:
                continue
            power = np.square(band) / split.pool(variance, scale)[..., None]
            block = ad._BLOCK // scale
            rows, cols = len(luma) // ad._BLOCK, luma.shape[1] // ad._BLOCK
            core = power[:rows * block, :cols * block]
            powers.append(core.reshape(rows, block, cols, block, 4).mean(axis=(1, 3)).reshape(-1, 4))
        rows, cols = len(luma) // ad._BLOCK, luma.shape[1] // ad._BLOCK
        inner = np.zeros((rows, cols), dtype=bool)
        inner[4:-4, 4:-4] = True
        observed.append((spreads, np.stack(powers, axis=-1), inner.ravel()))

    spreads, power, interior = (np.concatenate(parts) for parts in zip(*observed))
    flat = (ad._calibration_blocks(spreads, eligible) if eligible.sum() >= ad.CALIBRATION_RULES["min_blocks"]
            else spreads <= np.quantile(spreads, ad.FLAT_BLOCK_QUANTILE))
    selected = flat & interior
    if selected.sum() < ad.CALIBRATION_RULES["min_blocks"]:
        raise ValueError("Too few interior flat estimation blocks")
    measured = np.median(np.sqrt(power[selected]), axis=0) / coarse_rms_factors()
    return measured, int(selected.sum())


def with_coarse(model, measured, *, exact_y=False):
    effective = measured[[3, 1, 2] if exact_y else [0, 1, 2]]
    # split._gain applies its stock native-to-split conversion; measured
    # sigmas are already in split units, so undo the conversion here.
    band_sigmas = tuple((*row[:2], *map(float, sigmas / split.BAND_SIGMA_RATIO[2:]))
                        for row, sigmas in zip(model.band_sigmas, effective))
    return replace(model, band_sigmas=band_sigmas)


def with_fixed_decay(model):
    rows = tuple((*row[:2], *(row[1] * decay ** n for n in (1, 2, 3)))
                 for row, decay in zip(model.band_sigmas, FIXED_DECAY))
    return replace(model, band_sigmas=rows)


def fit_grain(frame, model, controls, *, exact_y=False, radii=None):
    """Stock two-band fit, with each squared coefficient weighted by 1/var(Y)."""
    height, width = frame.shape[:2]
    def read(y, x, b, r):
        return frame[y:b, x:r]

    axis = LUMA if exact_y else ad.OPPONENT[0]
    strengths = controls.strengths()
    total = np.zeros((2, 4), np.float64)
    for origin in grain._origins(height, width, ad.TILE_SIZE):
        margin = 40 if radii is None else 48
        pixels, core, edges = grain._region(read, height, width, origin, ad.TILE_SIZE, margin)
        values = pixels @ axis
        y = values if exact_y else pixels @ LUMA
        if radii is None:
            variance = ad._noise_variance(y, model, edges)
            current = ad._atrous(values, 0, edges)
            l1 = ad._atrous(current, 1, edges)
            l2 = ad._atrous(l1, 2, edges)
            bands = [(current - l1, variance, core), (l1 - l2, variance, core)]
        else:
            variance = split._variance(split._b3(split._b3(y, 1), 2), model)
            current = split._b3(values, 1)
            l1 = split._b3(current, 2)
            half = split.pool(l1, 2)
            half_core = tuple(slice(path.start // 2, -(-path.stop // 2)) for path in core)
            bands = [(current - l1, variance, core),
                     (half - split._b3(half, 2), split.pool(variance, 2), half_core)]
        for level, (band, var, inner) in enumerate(bands, 1):
            if radii is None:
                energy = ad._box(np.square(band), ad.WIENER_RADIUS)
                sigma = model.band_sigmas[0][level]
            else:
                energy = split.box(np.square(band), radii[level])
                sigma = model.band_sigmas[0][level] * split.BAND_SIGMA_RATIO[level]
            gains = ad._band_gain(energy, var, strengths[0] * controls.size_multiplier(level),
                                 sigma, level, controls.fine_band_multiplier(), controls.fine_band_floor())
            if radii is None:
                smoothed = grain._box(gains, grain.GRAIN_RADIUS)
            elif level == 1:
                smoothed = split.sample(split.box(split.pool(gains, 4), 4), gains.shape, 4)
            else:
                smoothed = split.box(gains, 9)
            power = np.square(band[inner], dtype=np.float64) / var[inner]
            original = gains[inner]
            averaged = smoothed[inner]
            total[level - 1] += (power.sum(), np.sum(power * original * original),
                                 np.sum(power * averaged), np.sum(power * averaged * averaged))

    fit = []
    for power, target, first, second in total:
        scale = np.sqrt(target / max(second, 1e-30))
        linear = 2 * (first - second)
        square = max(power - 2 * first + second, 0)
        increase = max(target - second, 0)
        offset = (2 * increase) / max(linear + np.sqrt(linear**2 + 4 * square * increase), 1e-30)
        fit.append((float(np.float32(min(1, scale) * (1 - offset))), float(np.float32(offset))))
    return tuple(fit)


def gain(band, variance, controls, model, level, scale, radii):
    if radii is None:
        return split._gain(band, variance, controls, model, level, scale)
    power = split.box(band * band, radii[level])
    luma, chroma = controls.strengths()
    return np.stack([
        ad._band_gain(power[..., c], variance, strength * controls.size_multiplier(level),
                      model.band_sigmas[c][level] * split.BAND_SIGMA_RATIO[level], level,
                      controls.fine_band_multiplier(), controls.fine_band_floor())
        for c, strength in enumerate((luma, chroma, chroma))
    ], axis=-1)


def wavelet(rgb, model, controls, fit, *, exact_y=False, radii=None):
    # Prototype copy of split.wavelet. Keep its guide and pooling unchanged.
    if not exact_y and radii is None:
        return split.wavelet(rgb, model, controls, fit, separate_evenness=True)
    rgb = np.ascontiguousarray(rgb, dtype=np.float32)
    basis = Y_BASIS if exact_y else ad.OPPONENT
    inverse = Y_INVERSE if exact_y else ad.OPPONENT
    values = rgb @ basis.T
    y = values[..., 0].copy() if exact_y else rgb @ LUMA
    smooth = split._b3(values, 1)
    fine_base = split._b3(smooth, 2)
    variance = split._variance(split._b3(split._b3(y, 1), 2), model)
    first, second = values - smooth, smooth - fine_base
    g0 = gain(first, variance, controls, model, 0, 1, radii)
    g1 = gain(second, variance, controls, model, 1, 1, radii)
    y_shift = None
    if fit is not None:
        m, b = fit[0]
        even = split.sample(split.box(split.pool(g1[..., 0], 4), 4), y.shape, 4)
        y_shift = second[..., 0] * (np.clip(m * even + b, 0, 1) - g1[..., 0])
    fine = first * (g0 - 1) + second * (g1 - 1)

    half = split.pool(fine_base, 2)
    smooth = split._b3(half, 2)
    band = half - smooth
    g2 = gain(band, split.pool(variance, 2), controls, model, 2, 2, radii)
    if fit is not None:
        m, b = fit[1]
        even = np.clip(m * split.box(g2[..., 0], 9) + b, 0, 1)
        y_shift += split.sample(band[..., 0] * (even - g2[..., 0]), y.shape, 2)
        y_shift *= inverse[0, 0]
    quarter = split.pool(smooth, 2)
    qy = split.pool(y, 4)
    qvar = split.pool(variance, 4)
    shape = y.shape
    qstd = split.sample(np.sqrt(qvar), shape, 4)
    light = np.maximum(split.box(y, 1), 0) + 2 * qstd + 1e-7
    native_c = values[..., 1:] / light[..., None]
    qc, hc = split.pool(native_c, 4), split.pool(native_c, 2)
    noise = np.maximum(1.25 * split.box(grain._magnitude(qc - split.box(qc, 1)), 4), .004)
    hnoise = split.sample(noise, hc.shape[:2], 2)
    hy = split.pool(y, 2)
    coarse = np.zeros_like(quarter)
    for level, step in ((3, 2), (4, 4)):
        low = split._b3(quarter, step)
        band_q = quarter - low
        amplitude = gain(band_q, qvar, controls, model, level, 4, radii)
        coarse += band_q * (amplitude - 1)
        quarter = low

    half_fix = band * (g2 - 1)
    luma = fine[..., 0] + split.sample(half_fix[..., 0], shape, 2) + split.sample(coarse[..., 0], shape, 4)
    chroma = (fine[..., 1:] + split._lift(half_fix[..., 1:], y, native_c, hy, hc, hnoise, 2)
              + split._lift(coarse[..., 1:], y, native_c, qy, qc, noise, 4))
    base = rgb + luma[..., None] * inverse[0] + chroma @ inverse[1:]
    return base, y, qvar, y_shift
