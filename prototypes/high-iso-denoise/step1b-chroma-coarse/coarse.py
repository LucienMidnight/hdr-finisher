"""Offline chroma-only extension of the stock split-resolution wavelet."""

from unittest.mock import patch

import numpy as np

from hdr_finisher import denoise_adaptive as ad, denoise_clean_split as split


CHROMA_RADII = (3, 3, 4, 5, 6)
COARSE_DECAY = .56
MARGIN = 112
SHIP_WAVELET = split.wavelet


def wavelet(rgb, model, controls, fit, *, separate_evenness=False, strength=1.):
    """Add only the difference between the candidate and stock chroma gains."""
    chroma_strength = controls.strengths()[1]
    if chroma_strength == 0:
        return SHIP_WAVELET(rgb, model, controls, fit, separate_evenness=separate_evenness)
    stock_gain, stock_lift = split._gain, split._lift
    native_delta = None
    pending = {}

    def gain(band, variance, controls, model, level, scale):
        original = stock_gain(band, variance, controls, model, level, scale)
        # The first two radii are already 3 in shipping. Leave their gains,
        # thresholds, and optional brightness evenness fit precisely alone.
        if level < 2:
            return original
        chroma = band[..., 1:]
        power = split.box(chroma * chroma, CHROMA_RADII[level])
        weight = chroma_strength * controls.size_multiplier(level) * strength
        delta = np.empty_like(chroma)
        for i in range(2):
            sigma = model.band_sigmas[i + 1][1] * COARSE_DECAY ** (level - 1)
            g = ad._band_gain(power[..., i], variance, weight,
                              sigma * split.BAND_SIGMA_RATIO[level], level,
                              controls.fine_band_multiplier(), controls.fine_band_floor())
            delta[..., i] = chroma[..., i] * (g - original[..., i + 1])
        if scale in pending:
            pending[scale] += delta
        else:
            pending[scale] = delta
        return original

    def lift(coarse, fine_y, fine_c, y, c, sigma, scale):
        nonlocal native_delta
        # The stock guides use source RGB and noise, not the coefficients
        # being lifted. Their weighted lift is linear in those coefficients.
        delta = stock_lift(pending.pop(scale), fine_y, fine_c, y, c, sigma, scale)
        if native_delta is None:
            native_delta = delta
        else:
            native_delta += delta
        return stock_lift(coarse, fine_y, fine_c, y, c, sigma, scale)

    with patch.object(split, "_gain", gain), patch.object(split, "_lift", lift):
        base, *rest = SHIP_WAVELET(rgb, model, controls, fit, separate_evenness=separate_evenness)
    if pending or native_delta is None:
        raise RuntimeError("Stock split wavelet no longer lifts the expected coarse bands")
    # Stock OPPONENT chroma axes are not ACEScg Y-orthogonal. Applying the
    # whole new chroma correction directly would change actual brightness.
    # Project only the extra RGB correction to zero Y. This leaves its two
    # opponent chroma components intact and keeps the stock RGB base signed.
    correction = native_delta @ split.CHROMA
    correction -= (correction @ split.LUMA)[..., None]
    base += correction
    return (base, *rest)
