"""Quarter-grid Global HSL. The shipping colour edit consumes prototype coverage."""

import cv2
import numpy as np

from hdr_finisher import hsl, hsl_selection as ship
from .pyramid import box, gaussian, neighbours, pool, sample


def prepare(rgb, origin=(0, 0)):
    if any(value % 4 for value in origin):
        raise ValueError("Read frame-aligned HSL windows")
    data = ship.prepare(rgb, origin=origin)
    return data, pool(data.guide, 4)


def coverage(data, guide, recipe):
    low = ship._qualify(data.chroma, recipe.ranges, .02)
    mean_i, mean_p = box(guide, 1), box(low, 1)
    variance = box(guide * guide, 1) - mean_i * mean_i
    epsilon = ship.GUIDE_EPSILON * 10 ** ((50 - recipe.edge_detail) / 25)
    a = (box(guide * low, 1) - mean_i * mean_p) / np.maximum(variance + epsilon, epsilon)
    if not recipe.edge_detail:
        a.fill(0)
    a, b = box(a, 1), box(mean_p - a * mean_i, 1)
    refined = np.clip(a * guide + b, 0, 1)
    scale = 4
    if recipe.edge or recipe.edge_feather:
        # Do signed morphology on the half grid. At quarter resolution a
        # four-pixel shift moves one whole mask cell and overshoots thin edges.
        shape = tuple((n+1)//2 for n in data.shape)
        refined = sample(refined, shape, 2)
        chroma = sample(data.chroma, shape, 2)
        radius = abs(recipe.edge) / 2
        lo = int(radius)
        op = cv2.dilate if recipe.edge >= 0 else cv2.erode
        for axis in (0, 1):
            def morph(r):
                kernel = np.ones((1, 2*r+1) if axis == 0 else (2*r+1, 1), np.uint8)
                return op(refined, kernel, borderType=cv2.BORDER_REFLECT)
            refined = morph(lo) if lo == radius else morph(lo) * (1 - (radius-lo)) + morph(lo+1) * (radius-lo)
        hue = np.degrees(np.arctan2(chroma[..., 1], chroma[..., 0]))
        ignore = np.zeros_like(hue)
        for r in recipe.ranges:
            if r.subtract:
                ignore = np.maximum(ignore, 1-hsl._smooth(r.width, r.width+r.feather, np.abs(hsl._delta(hue, r.center))))
        allowed = (1-ignore)*hsl._smooth(.02, .06, np.linalg.norm(chroma, axis=-1))
        refined = np.minimum(refined, allowed).astype(np.float32)
        if recipe.edge_feather:
            scale = 8 if recipe.edge_feather > 24 else 4
            spread = recipe.edge_feather / 2
            sigma = np.sqrt(max(.25, spread**2 - (scale**2-1)/12 - scale**2/6))
            refined = gaussian(pool(refined, scale//2), sigma / scale)
            # Keep native guide reconstruction from re-sharpening a deliberate feather.
            a *= np.float32(1 / (1 + recipe.edge_feather / 2))
        else:
            scale = 2
            a *= .5
        work_shape = refined.shape
        if scale == 2:
            a, guide = sample(a, work_shape, 2), sample(guide, work_shape, 2)
        elif scale == 8:
            a, guide = pool(a, 2), pool(guide, 2)

    numerator, denominator = np.zeros_like(data.guide), np.zeros_like(data.guide)
    guide_scale = np.float32(.3 + recipe.edge_feather / 24)
    for idx, linear in neighbours(data.shape, guide, scale):
        dg = data.guide - guide[idx]
        w = linear / (1 + (dg / guide_scale)**2)
        numerator += (refined[idx] + a[idx] * dg) * w
        denominator += w
    return np.clip(numerator / np.maximum(denominator, 1e-12), 0, 1)


def edit(rgb, recipe, data, guide):
    if not hsl.recipe_active(recipe):
        return rgb.copy(), np.zeros(rgb.shape[:2], np.float32)
    w = coverage(data, guide, recipe)
    _, target, lab, hue, chroma = hsl.selection(rgb, recipe.ranges)
    angle = np.radians(hue + hsl._delta(target, hue) * recipe.uniformity / 100 + recipe.hue)
    gain = 2 ** (recipe.luminance / 3)
    c = chroma * (1 + recipe.saturation / 100) * gain
    changed = hsl.from_lab(np.stack((lab[..., 0] * gain, c * np.cos(angle), c * np.sin(angle)), axis=-1))
    return (rgb + w[..., None] * recipe.opacity * (changed - rgb)).astype(np.float32), w
