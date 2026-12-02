"""Half-resolution Fast Guided Filter for the Global HSL mask."""

import math

import cv2
import numpy as np

from hdr_finisher import hsl, hsl_selection as ship
from .pyramid import gaussian, pool, sample

FIT_SCALE = 2
# Moment and coefficient kernels are tuned separately. The coefficient
# kernel is narrower to offset the blur from half-grid bilinear reconstruction.
_MOMENT_KERNEL = np.array([4, 8, 5, 8, 4], np.float32) / 29
_COEFF_KERNEL = np.array([1, 4, 1, 4, 1], np.float32) / 11
_FIT_EPSILON = .023


def prepare(rgb, origin=(0, 0)):
    if any(value % 8 for value in origin):
        raise ValueError("Read frame-aligned HSL windows")
    data = ship.prepare(rgb, origin=origin)
    return data, (pool(data.guide, 2), pool(np.square(data.guide), 2))


def _fit(data, guide, low, edge_detail):
    def avg(field, kernel=_MOMENT_KERNEL):
        return cv2.sepFilter2D(field, -1, kernel, kernel, borderType=cv2.BORDER_REFLECT)

    i, ii = guide
    p = sample(low, i.shape, ship.CELL_SOURCE_PIXELS // FIT_SCALE)
    ip = pool(data.guide * sample(low, data.shape, ship.CELL_SOURCE_PIXELS), FIT_SCALE)
    mean_i, mean_p = avg(i), avg(p)
    variance = np.maximum(avg(ii) - mean_i * mean_i, 0)
    epsilon = np.float32(_FIT_EPSILON * 10 ** ((50 - edge_detail) / 25))
    a = (avg(ip) - mean_i * mean_p) / (variance + epsilon) if edge_detail else np.zeros_like(mean_i)
    return avg(a, _COEFF_KERNEL), avg(mean_p - a * mean_i, _COEFF_KERNEL)


def _shift(field, edge):
    radius = abs(edge)
    lo, hi = math.floor(radius), math.ceil(radius)
    fraction = np.float32(radius - lo)
    op = cv2.dilate if edge >= 0 else cv2.erode
    for axis in (0, 1):
        def morph(r):
            kernel = np.ones((1, 2*r+1) if axis == 0 else (2*r+1, 1), np.uint8)
            return op(field, kernel, borderType=cv2.BORDER_REFLECT)
        field = morph(lo) if lo == hi else morph(lo) * (1 - fraction) + morph(hi) * fraction
    return field


def _allowed(chroma, ranges):
    permitted = hsl._smooth(.02, .06, np.linalg.norm(chroma, axis=-1))
    if any(r.subtract for r in ranges):
        hue = np.degrees(np.arctan2(chroma[..., 1], chroma[..., 0]))
        ignore = np.zeros_like(hue)
        for r in ranges:
            if r.subtract:
                ignore = np.maximum(ignore, 1 - hsl._smooth(
                    r.width, r.width + r.feather, np.abs(hsl._delta(hue, r.center))))
        permitted *= 1 - ignore
    return permitted


def coverage(data, guide, recipe):
    low = ship._qualify(data.chroma, recipe.ranges, .02)
    a, b = _fit(data, guide, low, recipe.edge_detail)
    # He & Sun: interpolate the fitted coefficients, not a coarse output mask.
    refined = np.clip(sample(a, data.shape, FIT_SCALE) * data.guide +
                      sample(b, data.shape, FIT_SCALE), 0, 1)
    if not (recipe.edge or recipe.edge_feather):
        return refined
    if recipe.edge:
        refined = _shift(refined, recipe.edge)
    # Keep subtract/neutral gating at native resolution BEFORE the spatial fade.
    chroma = sample(data.chroma, data.shape, ship.CELL_SOURCE_PIXELS)
    refined = np.minimum(refined, _allowed(chroma, recipe.ranges))
    feather = recipe.edge_feather
    if feather <= 12:
        return gaussian(refined, feather / 2)
    scale = 8 if feather > 24 else 4
    spread = feather / 2
    sigma = math.sqrt(max(.25, spread**2 - (scale**2-1)/12 - scale**2/6)) / scale
    return sample(gaussian(pool(refined, scale), sigma), data.shape, scale)


def edit(rgb, recipe, data, guide):
    if not hsl.recipe_active(recipe):
        return rgb.copy(), np.zeros(rgb.shape[:2], np.float32)
    w = coverage(data, guide, recipe)
    # Same edit math and intermediate precision as shipping; only coverage varies.
    original = rgb.astype(np.float64)
    _, target, lab, hue, chroma = hsl.selection(original, recipe.ranges)
    angle = np.radians(hue + hsl._delta(target, hue) * recipe.uniformity / 100 + recipe.hue)
    gain = 2 ** (recipe.luminance / 3)
    c = chroma * (1 + recipe.saturation / 100) * gain
    changed = hsl.from_lab(np.stack((lab[..., 0] * gain, c * np.cos(angle), c * np.sin(angle)), axis=-1))
    return (original + w[..., None].astype(np.float64) * recipe.opacity * (changed - original)).astype(np.float32), w
