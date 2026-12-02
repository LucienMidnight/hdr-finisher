"""Offline residual cleanup after Phase 4 Clean Grain. No app imports this module.

Windows start on the native 4-pixel lattice. For scale 8 the extra phase is
derived from the global origin, not the current tile. Crop margins are in
native pixels, and all guide/threshold calculations have finite support.
"""
from dataclasses import dataclass

import cv2
import numpy as np

from hdr_finisher import denoise_clean_split as split

LUMA, CHROMA = split.LUMA, split.CHROMA
box, ramp = split.box, split.ramp
DIRECTIONS = ((0, 1), (1, 0), (1, 1), (1, -1))
SPECK_HALO = 24
MOTTLE_HALO = 104
HALO = MOTTLE_HALO + 2 * SPECK_HALO  # sequential color -> mottle -> mono


@dataclass(frozen=True)
class Settings:
    color: float = 0
    mottle: float = 0
    light: float = 0
    dark: float = 0
    color_method: str = "multi"  # or "rank", a 3×3 median-only comparator
    mottle_scale: int = 8        # or 4, same native passband but denser grid
    protect_light: bool = True   # False is a destructive stress comparator


def length(c):
    return np.sqrt(np.sum(c * c, axis=-1))


def shift(field, dy, dx):
    y = np.clip(np.arange(field.shape[0]) + dy, 0, field.shape[0] - 1)
    x = np.clip(np.arange(field.shape[1]) + dx, 0, field.shape[1] - 1)
    return field[y[:, None], x[None, :]]


def pairs(field, distance):
    for dy, dx in DIRECTIONS:
        yield shift(field, distance * dy, distance * dx), shift(field, -distance * dy, -distance * dx)


def median(field, size):
    if field.ndim == 2:
        return cv2.medianBlur(np.ascontiguousarray(field), size)
    return np.stack([median(p, size) for p in np.moveaxis(field, -1, 0)], axis=-1)


def coordinates(rgb):
    y = rgb @ LUMA
    local = box(y, 2)
    grain = np.maximum(1.2533 * box(np.abs(y - local), 8), 1e-7)
    light = np.maximum(local, 0) + 2 * grain + 1e-7
    return y, light, grain, (rgb @ CHROMA.T) / light[..., None]


def zero_y(rgb, delta):
    colour = delta @ CHROMA
    colour -= (colour @ LUMA)[..., None]
    return split._bounded(rgb, colour, rgb >= 0)


def color_specks(rgb, amount, method="multi"):
    if not amount:
        return rgb
    y, light, gy, c = coordinates(rgb)
    small = median(c, 3)
    core = length(c - small)
    sigma = np.maximum(1.45 * box(core, 8), .0025)
    target = small
    strength = ramp(core / sigma, 2.6, 5.2)
    if method == "multi":
        wide = median(c, 5)
        residual = c - wide
        peak = length(residual)
        # Estimate one-sided agreement in the center's color direction. A
        # connected 2×2 gets a second chance if it does not reach radius two.
        unit = residual / np.maximum(peak, 1e-7)[..., None]
        bridge = np.zeros_like(peak)
        disagreement = np.zeros_like(peak)
        for a, b in pairs(c, 2):
            side_a = np.sum((a - wide) * unit, axis=-1)
            side_b = np.sum((b - wide) * unit, axis=-1)
            bridge = np.maximum(bridge, np.maximum(side_a, side_b))
            disagreement = np.maximum(disagreement, length(a - b))
        for a, b in pairs(c, 1):
            side_a = np.sum((a - wide) * unit, axis=-1)
            side_b = np.sum((b - wide) * unit, axis=-1)
            bridge = np.maximum(bridge, np.minimum(side_a, side_b))
        strength = ramp(peak / sigma, 2.25, 4.7)
        strength *= 1 - ramp(bridge / np.maximum(peak, 1e-7), .32, .78)
        strength *= 1 - ramp(disagreement, .065 + 4 * sigma, .16 + 7 * sigma)
        # Preserve colour attached to a real brightness edge or point light.
        luma_edge = np.maximum.reduce([np.abs(a-b) for a, b in pairs(y, 2)])
        luma_core = np.abs(y - median(y, 5))
        strength *= 1 - ramp(np.maximum(luma_edge, luma_core) / (gy + .035 * light), 2.5, 6)
        target = wide
    elif method != "rank":
        raise ValueError(method)
    return zero_y(rgb, (target - c) * (np.float32(amount * .9) * strength * light)[..., None])


def grid(field, scale, origin):
    oy, ox = (p % scale for p in origin)
    pad = ((oy, 0), (ox, 0)) + ((0, 0),) * (field.ndim - 2)
    return split.pool(np.pad(field, pad, mode="edge"), scale)


def guided_b3(field, step, guide_y, guide_c, light, gy, gc):
    """Separable five-tap range-weighted B3, guided by the same pooled input."""
    dy_scale = .045 * light + 2 * gy + 1e-7
    dc_scale = .055 + .20 * gc
    for axis in (0, 1):
        value = field * np.float32(6)
        total = np.full(field.shape[:2], 6, np.float32)
        for i, base in ((-2, 1), (-1, 4), (1, 4), (2, 1)):
            dy, dx = (i * step, 0) if axis == 0 else (0, i * step)
            yd = (guide_y - shift(guide_y, dy, dx)) / dy_scale
            cd = length(guide_c - shift(guide_c, dy, dx)) / dc_scale
            w = np.float32(base) / (1 + (yd * yd + cd * cd)**2)
            value += w[..., None] * shift(field, dy, dx)
            total += w
        field = value / total[..., None]
    return field


def background_mottle(rgb, amount, scale=8, origin=(0, 0)):
    if not amount:
        return rgb
    if scale not in (4, 8):
        raise ValueError(scale)
    y, light, gy, c = coordinates(rgb)
    fine_color = length(c - box(c, 2))
    guides = grid(np.dstack((y, c, gy, light, fine_color)), scale, origin)
    sy, sc, sg, sl = guides[..., 0], guides[..., 1:3], guides[..., 3], guides[..., 4]
    # The same nominal native spacing at 1/4 and 1/8. Keep the residual
    # below the 16 px reference and above the 128–160 px drift unmodified.
    noise = box(guides[..., 5], 1)
    fine = guided_b3(sc, 8 // scale, sy, sc, sl, sg, noise)
    wide = guided_b3(fine, 32 // scale, sy, sc, sl, sg, noise)
    band = fine - wide
    # Compare slope over the same native distance on both grids. A flat
    # color cloud should not become an edge just because cells grew.
    ye = np.maximum.reduce([np.abs(a-b) for a, b in pairs(sy, 1)]) * np.float32(4/scale)
    ce = np.maximum.reduce([length(a-b) for a, b in pairs(sc, 1)]) * np.float32(4/scale)
    structure = np.maximum(ramp(ye / np.maximum(.035 * sl + 1.3 * sg, 1e-7), 1.3, 3.4),
                           ramp(ce, .019 + .32 * noise, .053 + .55 * noise))
    structure = cv2.dilate(structure, np.ones((3, 3), np.uint8))
    # Uniform saturation is not an edge. Only trim the cleanup a little on
    # such surfaces, and strongly veto large, coherent hue changes.
    gate = (1 - structure) * (1 - .35 * ramp(length(fine), .17, .55))
    gate *= 1 - ramp(length(band), .05 + .3 * noise, .12 + .55 * noise)
    offset = tuple(p % scale for p in origin)
    summed = np.zeros_like(c)
    norm = np.zeros_like(y)
    for idx, area in split.neighbours(y.shape, sc, scale, offset):
        yd = (y - sy[idx]) / (.06 * sl[idx] + 2.5 * sg[idx] + 1e-7)
        cd = length(c - sc[idx]) / .12
        weight = area / ((1 + yd * yd) * (1 + cd * cd))
        summed += (weight * gate[idx])[..., None] * band[idx]
        norm += weight
    delta = summed * (-np.float32(amount * .95) * light / np.maximum(norm, 1e-10))[..., None]
    return zero_y(rgb, delta)


def mono_specks(rgb, light_amount, dark_amount, protect_light=True):
    if not (light_amount or dark_amount):
        return rgb
    y, light, gy, c = coordinates(rgb)
    # A local signed asinh VST, used as a soft range requirement rather than a
    # log clamp that would discard negative RAW samples. Local noise is
    # shared by the center and reference so contrast ordering stays monotone.
    target = median(y, 5)
    small = median(y, 3)
    gy = np.maximum(1.46 * box(np.abs(y - small), 8), .000045)
    contrast = np.arcsinh((y - target) / (gy + .011 * np.maximum(target, 0)))
    d = np.sign(y - target)
    peak = np.abs(y - target)
    continuity = np.zeros_like(y)
    variation = np.zeros_like(y)
    for a, b in pairs(y, 2):
        continuity = np.maximum(continuity, np.maximum((a-target)*d, (b-target)*d))
        variation = np.maximum(variation, np.abs(a-b))
    for a, b in pairs(y, 1):
        continuity = np.maximum(continuity, np.minimum((a-target)*d, (b-target)*d))
    strength = ramp(np.abs(contrast), np.float32(np.arcsinh(2.15)), np.float32(np.arcsinh(4.9)))
    strength *= 1 - ramp(continuity/np.maximum(peak, 1e-7), .34, .80)
    strength *= 1 - ramp(variation / (gy + .04 * light), 2.7, 6.3)
    chroma = median(c, 5)
    strength *= 1 - ramp(length(chroma), .095, .24)
    strength *= 1 - ramp(length(c - chroma), .075, .22)
    if protect_light:
        # An unresolved star and a hot pixel can be identical. Give quiet
        # dark fields and their point-light neighborhoods the benefit of the
        # doubt, for BOTH polarities. Anchor to source light, not grade EV.
        surround = median(target, 5)
        bright_point = (y - target > np.maximum(7 * gy, .23 * np.maximum(surround, .002)))
        point_halo = cv2.dilate(bright_point.astype(np.uint8), np.ones((5, 5), np.uint8))
        quiet_night = box(surround, 4) < .017
        protect = quiet_night & (point_halo > 0)
        strength *= np.where(d > 0, ramp(surround, .007, .023), 1)
        strength *= 1 - protect
        # Keep bright-peak cores and the surroundings of speculars.
        bright = cv2.dilate(y, np.ones((5, 5), np.uint8))
        strength *= 1 - ramp(bright, .18, .46)
    amount = np.where(d > 0, np.float32(light_amount), np.float32(dark_amount))
    delta = (target - y) * np.float32(.90) * strength * amount
    return split._bounded(rgb, np.broadcast_to(delta[..., None], rgb.shape), rgb >= 0)


def resolve(rgb, settings, *, origin=(0, 0)):
    if any(p % 4 for p in origin):
        raise ValueError("Native window must start on the 4-pixel grid")
    if any(not 0 <= v <= 1 for v in (settings.color, settings.mottle, settings.light, settings.dark)):
        raise ValueError("Slider values must be in [0, 1]")
    out = color_specks(rgb, settings.color, settings.color_method)
    out = background_mottle(out, settings.mottle, settings.mottle_scale, origin)
    return mono_specks(out, settings.light, settings.dark, settings.protect_light)


def invariants(reference, image):
    y_error = np.abs(image @ LUMA - reference @ LUMA)
    bound = 8 * np.finfo(np.float32).eps * ((np.abs(reference) + np.abs(image)) @ LUMA)
    return dict(y_max=float(y_error.max()), y_outside_roundoff=int(np.count_nonzero(y_error > bound)),
                new_negatives=int(np.count_nonzero((reference >= 0) & (image < 0))),
                finite=bool(np.isfinite(image).all()))
