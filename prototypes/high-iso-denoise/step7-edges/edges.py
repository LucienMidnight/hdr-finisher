"""Offline edge candidates on top of the Step 5 smooth recipe."""

from functools import partial
from pathlib import Path
import sys
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "step5-ahd"))
import review as step5

step1 = step5.step1
np, cv2 = step5.np, step5.cv2
split, ad, grain = step1.split, step1.ad, step1.grain
pits = step5.pits

CHROMA_KEEP = "base+edge-chroma-keep"
CLAMP = "base+ahd-rb-clamp"
ZERO_Y = "base+edge-zero-y"
ALL = "base+edges-all"
CANDIDATES = (CHROMA_KEEP, CLAMP, ZERO_Y, ALL)
LEAKAGE_Y = split.CHROMA @ split.LUMA


def joint_edge(power, variance, model):
    sigma = np.asarray(model.band_sigmas, np.float32)[:, 2]
    noise_power = variance[..., None] * (sigma * sigma)
    snr = np.sum(power / np.maximum(noise_power, 1e-20), axis=-1)
    return split.ramp(snr, 10., 24.)


def wavelet(rgb, model, controls, fit, *, separate_evenness=False, keep=False, zero_y=False):
    """Split Clean Grain at Evenness 0, with changes only at L2–L4."""
    if fit is not None:
        raise ValueError("The edge trial requires Evenness 0")
    rgb = np.ascontiguousarray(rgb, dtype=np.float32)
    values = rgb @ ad.OPPONENT.T
    y = rgb @ split.LUMA
    smooth = split._b3(values, 1)
    fine_base = split._b3(smooth, 2)
    # The Step 4 coarse guide is identical to Step 5's base.
    variance = pits.STOCK_VARIANCE(pits.guide_y(y, True), model)
    first, second = values - smooth, smooth - fine_base
    g0 = split._gain(first, variance, controls, model, 0, 1)
    g1 = split._gain(second, variance, controls, model, 1, 1)
    fine = first * (g0 - 1) + second * (g1 - 1)

    half = split.pool(fine_base, 2)
    smooth = split._b3(half, 2)
    band = half - smooth
    hvar = split.pool(variance, 2)
    g2 = split._gain(band, hvar, controls, model, 2, 2)
    if keep or zero_y:
        # Neon used a 3×3 box on the half grid for joint power, separate
        # from the stock Wiener gain window. Leave all fine gains alone.
        edge = joint_edge(split.box(band * band, 1), hvar, model)
    if keep:
        np.maximum(g2[..., 1:], (.90 * edge)[..., None], out=g2[..., 1:])

    quarter = split.pool(smooth, 2)
    qy, qvar = split.pool(y, 4), split.pool(variance, 4)
    qstd = split.sample(np.sqrt(qvar), y.shape, 4)
    light = np.maximum(split.box(y, 1), 0) + 2 * qstd + 1e-7
    native_c = (rgb @ split.CHROMA.T) / light[..., None]
    qc, hc = split.pool(native_c, 4), split.pool(native_c, 2)
    noise = np.maximum(1.25 * split.box(grain._magnitude(qc - split.box(qc, 1)), 4), .004)
    hnoise = split.sample(noise, hc.shape[:2], 2)
    hy = split.pool(y, 2)
    coarse = np.zeros_like(quarter)
    for level, step in ((3, 2), (4, 4)):
        low = split._b3(quarter, step)
        band_q = quarter - low
        gain = split._gain(band_q, qvar, controls, model, level, 4)
        coarse += band_q * (gain - 1)
        quarter = low

    half_fix = band * (g2 - 1)
    luma = (fine[..., 0] + split.sample(half_fix[..., 0], y.shape, 2)
            + split.sample(coarse[..., 0], y.shape, 4)) * np.float32(1 / np.sqrt(3))
    l2 = split._lift(half_fix[..., 1:], y, native_c, hy, hc, hnoise, 2)
    l34 = split._lift(coarse[..., 1:], y, native_c, qy, qc, noise, 4)
    base = rgb + luma[..., None] + (fine[..., 1:] + l2 + l34) @ split.CHROMA
    if zero_y:
        weight = split.sample(cv2.GaussianBlur(edge, (3, 3), .7), y.shape, 2)
        # A neutral subtraction removes only the fitted-Y component of the
        # lifted coarse chroma, leaving its R−B and R−2G+B axes intact.
        base -= (weight * ((l2 + l34) @ LEAKAGE_Y))[..., None]
    return (base, y, qvar, None) if separate_evenness else (base, y, qvar)


def render(frame, rect, model, name, *, wave_only=False):
    keep = name in (CHROMA_KEEP, ALL)
    zero_y = name in (ZERO_Y, ALL)
    trial = partial(wavelet, keep=keep, zero_y=zero_y)
    if wave_only:
        source, core = step1.crop_region(frame, rect, split.WAVELET_MARGIN)
        return trial(source, model, step5.SMOOTH, None)[0][core].copy()
    if not (keep or zero_y):
        return step5.render_base(frame, rect, model)
    padded, core = step1.crop_region(frame, rect, step5.gate.halo((1,)))
    x, y = rect[0] - core[1].start, rect[1] - core[0].start
    with patch.object(split, "wavelet", trial):
        smoothed = pits.render(frame, (x, y, padded.shape[1], padded.shape[0]),
                               pits.Trial(step1.Variant(step5.SMOOTH, model)))
    target = (core[1].start, core[0].start, core[1].stop, core[0].stop)
    result, = step5.gate.tile(smoothed, (y, x), target)
    return result
