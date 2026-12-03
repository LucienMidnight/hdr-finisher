"""Finite-support native Clean Grain candidates. Nothing in the app imports this."""
from dataclasses import dataclass

import cv2
import numpy as np

from hdr_finisher import denoise_clean_split as split

LUMA, CHROMA = split.LUMA, split.CHROMA
box, ramp = split.box, split.ramp
DIRECTIONS = ((0, 1), (1, 0), (1, 1), (1, -1))
SPECK_HALO = 36
MOTTLE_HALO = 136
HALO = MOTTLE_HALO + 2 * SPECK_HALO


@dataclass(frozen=True)
class Settings:
    color: float = 0
    mottle: float = 0
    light: float = 0
    dark: float = 0
    mottle_scale: int = 0  # 0 = balanced 1/4 and 1/8. Expose grids only to the tests.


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


def mix(reference, endpoint, amount):
    # Exact bypass. Interpolation of bounded endpoints cannot introduce a
    # negative from a nonnegative channel and makes the slider predictable.
    if amount == 0:
        return reference
    if amount == 1:
        return endpoint
    return reference + (endpoint - reference) * np.float32(amount)


def color_endpoint(rgb):
    y, light, gy, c = coordinates(rgb)
    target = median(c, 5)  # a compact 3×3 occupies only nine of 25 taps
    residual = c - target
    peak = length(residual)
    sigma = np.maximum(1.2533 * box(length(c - median(c, 3)), 8), .001)
    clean_midtone = ramp(light, .048, .085)
    strength = ramp(peak / sigma, 1.6, 3.6) * ramp(
        peak, .008 + .045 * clean_midtone, .026 + .11 * clean_midtone)
    unit = residual / np.maximum(peak, 1e-8)[..., None]
    continuation = np.zeros_like(peak)
    y_edge = np.zeros_like(peak)
    for radius in (2, 3, 5):
        for a, b in pairs(c, radius):
            pa = np.sum((a - target) * unit, axis=-1)
            pb = np.sum((b - target) * unit, axis=-1)
            along = np.minimum(pa, pb) if radius < 5 else np.maximum(pa, pb)
            continuation = np.maximum(continuation, along)
    for a, b in pairs(y, 3):
        y_edge = np.maximum(y_edge, np.abs(a - b))
    # Three cells catches a line through the core, but a one-sided
    # neighbor counts only at the far end of the ring.
    strength *= 1 - ramp(continuation / np.maximum(peak, 1e-8), .38, .84)
    strength *= 1 - ramp(y_edge / (gy + .03 * light), 2.5, 6.0)
    return zero_y(rgb, -residual * (np.float32(.96) * strength * light)[..., None])


def grid(field, scale, origin):
    oy, ox = (p % scale for p in origin)
    pad = ((oy, 0), (ox, 0)) + ((0, 0),) * (field.ndim - 2)
    return split.pool(np.pad(field, pad, mode="edge"), scale)


def boundary_guides(y, c, light, grain, chroma_noise, scale):
    """Adjacent-cell barriers. Tangent averaging rewards long color edges."""
    barriers = []
    for axis in (0, 1):
        dy, dx = (1, 0) if axis == 0 else (0, 1)
        colour_step = c - shift(c, dy, dx)
        # Average signed steps perpendicular to their derivative direction.
        # Irregular specks cancel while chromatic edges continue along the line.
        k = (max(3, 24 // scale | 1), 1) if axis == 0 else (1, max(3, 24 // scale | 1))
        coherent = length(cv2.blur(colour_step, k, borderType=cv2.BORDER_REPLICATE))
        luma_step = np.abs(cv2.blur(y - shift(y, dy, dx), k, borderType=cv2.BORDER_REPLICATE))
        luma_step /= light * .06 + grain + 1e-7
        fraction = np.float32(scale / 8)
        barriers.append(np.maximum(ramp(luma_step, 1.0 * fraction, 2.8 * fraction),
                                   ramp(coherent, (.038 + .20 * chroma_noise) * fraction, (.105 + .60 * chroma_noise) * fraction)))
    return barriers


def guided_b3(field, step, barriers):
    """Five-tap B3 with weights stopped by intervening adjacent-cell edges."""
    for axis, barrier in enumerate(barriers):
        dy, dx = (1, 0) if axis == 0 else (0, 1)
        value = field * np.float32(6)
        total = np.full(field.shape[:2], 6, np.float32)
        for sign in (-1, 1):
            blocked = np.zeros_like(barrier)
            for i in range(1, 2 * step + 1):
                edge = i - 1 if sign == 1 else -i
                blocked = np.maximum(blocked, shift(barrier, edge * dy, edge * dx))
                if i % step == 0:
                    weight = np.float32(4 if i == step else 1) * (1 - blocked)
                    value += weight[..., None] * shift(field, i * sign * dy, i * sign * dx)
                    total += weight
        field = value / total[..., None]
    return field


def coarse_band(y, light, gy, c, scale, origin):
    fine_noise = box(length(c - box(c, 2)), 4)
    guides = grid(np.dstack((y, light, gy, fine_noise, c)), scale, origin)
    sy, sl, sg, noise, sc = guides[..., 0], guides[..., 1], guides[..., 2], guides[..., 3], guides[..., 4:]
    barriers = boundary_guides(sy, sc, sl, sg, noise, scale)
    fine = guided_b3(sc, 8 // scale, barriers)
    broad = guided_b3(fine, 36 // scale if scale == 4 else 4, barriers)
    # Leave pixel chroma and the very broad color/illumination field alone.
    # Suppress the correction at a real edge, not at a large band value.
    edges = cv2.dilate(np.maximum(*barriers), np.ones((5, 5), np.uint8))
    # A long brightness slope can mark a face or a shaped object even
    # without a sharp edge. Test it over native 24 px on either side.
    sy_long = box(sy, 12 // scale)
    slope = np.maximum.reduce([np.abs(a-b) for a, b in pairs(sy_long, 24 // scale)])
    shape = ramp(slope / (sl + 3 * sg + 1e-7), .09, .25)
    band = (fine - broad) * ((1 - edges) * (1 - shape))[..., None]
    offset = tuple(p % scale for p in origin)
    summed = np.zeros_like(c)
    norm = np.zeros_like(y)
    for idx, area in split.neighbours(y.shape, sc, scale, offset):
        yd = (y - sy[idx]) / (.09 * sl[idx] + 2.5 * sg[idx] + 1e-7)
        cd = length(c - sc[idx]) / .26
        weight = area / ((1 + yd * yd) * (1 + cd * cd))
        summed += weight[..., None] * band[idx]
        norm += weight
    return summed / np.maximum(norm, 1e-10)[..., None]


def mottle_endpoint(rgb, scale=0, origin=(0, 0)):
    if scale not in (0, 4, 8):
        raise ValueError(scale)
    y, light, gy, c = coordinates(rgb)
    if scale:
        band = coarse_band(y, light, gy, c, scale, origin)
    else:
        band = np.float32(.30) * coarse_band(y, light, gy, c, 4, origin)
        band += np.float32(.70) * coarse_band(y, light, gy, c, 8, origin)
    # Compensate for the two overlapping B3 transition bands. The native
    # unfiltered grain rides through untouched and the channel guard is exact.
    # A normalized opponent band on a colored surface is more attenuated by
    # the guide and the existing scene chroma. Cap the gain on neutral smooth
    # surfaces to avoid inverting an already small broad color fluctuation.
    saturation = length(box(c, 8))
    gain = 1.45 + 1.35 * ramp(saturation, .09, .49) * ramp(light, .0016, .016)
    gain += .42 * ramp(light, .065, .17) * (1 - ramp(saturation, .12, .35))
    return zero_y(rgb, band * (-gain * light)[..., None])


def mono_endpoint(rgb):
    y = rgb @ LUMA
    target = median(y, 5)
    local = median(y, 3)
    sigma = np.maximum(1.38 * box(np.abs(y - local), 8), 1e-7)
    residual = y - target
    sign = np.sign(residual)
    excursion = np.abs(residual) / (sigma + .002 * np.maximum(target, 0))
    contrast = np.arcsinh(excursion)
    strength = ramp(contrast, np.float32(np.arcsinh(3.05)), np.float32(np.arcsinh(5.35)))
    continuation = np.zeros_like(y)
    pair_spread = np.zeros_like(y)
    for a, b in pairs(y, 2):
        continuation = np.maximum(continuation, np.minimum((a-target)*sign, (b-target)*sign))
    for a, b in pairs(y, 3):
        continuation = np.maximum(continuation, np.maximum((a-target)*sign, (b-target)*sign))
        pair_spread = np.maximum(pair_spread, np.abs(a-b))
    peak = np.maximum(np.abs(residual), 1e-8)
    strength *= 1 - ramp(continuation / peak, .37, .85)
    # A change in the surrounding rank reference is structure, not a
    # one-pixel impulse. This distinguishes brow/lash and leaf details
    # from an isolated colored or monochrome pit on a flat surface.
    edge = np.maximum.reduce([np.abs(a-b) for a, b in pairs(target, 3)])
    strength *= 1 - ramp(edge / (2.5 * sigma + .008 * np.abs(target)), .85, 2.7)
    strength *= 1 - ramp(pair_spread / (3 * sigma + peak), .75, 2.1)
    # A truly extreme glint is worth retaining. A normal unresolved light
    # point is not identifiable from this frame and may still be removed.
    glint = ramp(y, .22, .55) * ramp(residual / np.maximum(target, .006), 2., 5.)
    near = np.maximum.reduce([np.maximum(a-target, b-target) for a,b in pairs(y, 1)])
    supported = ramp(y, .18, .65) * ramp(near / peak, .55, .82)
    strength *= 1 - np.maximum(glint, np.where(residual > 0, supported, 0))
    delta = -residual * np.float32(.95) * strength
    # Limit overlapping repairs when their combined effect would remove
    # too much of the surrounding high-pass energy. Solve the local
    # quadratic for an RMS floor without classifying regions by brightness.
    fine = y - box(y, 1)
    correction = delta - box(delta, 1)
    var = box(fine*fine, 12)
    power = box(correction*correction, 12)
    opposing = -box(fine*correction, 12)
    allowed = np.float32(1 - .865**2) * var
    reduce = 2*opposing - power > allowed
    root = np.sqrt(np.maximum(opposing*opposing - power*allowed, 0))
    budget = np.where(reduce, np.minimum(allowed / np.maximum(opposing + root, 1e-15), 1), 1)
    # The largest truly isolated impulse can dominate a quiet window's
    # energy. Do not preserve the defect by counting it as ordinary grain.
    strong = ramp(excursion, 7, 14) * ramp(strength, .55, .93)
    isolated = 1 - ramp(box(strong, 8), .014, .06)
    delta *= np.maximum(budget, strong * isolated)
    return split._bounded(rgb, np.broadcast_to(delta[..., None], rgb.shape), rgb >= 0), residual > 0


def mix_mono(rgb, endpoint, is_light, light, dark):
    if light == dark:
        return mix(rgb, endpoint, light)
    amount = np.where(is_light, np.float32(light), np.float32(dark))
    return rgb + (endpoint - rgb) * amount[..., None]


def resolve(rgb, settings, *, origin=(0, 0)):
    if any(p % 4 for p in origin):
        raise ValueError("Native window must start on the 4-pixel grid")
    if any(not 0 <= v <= 1 for v in (settings.color, settings.mottle, settings.light, settings.dark)):
        raise ValueError("Slider values must be in [0, 1]")
    out = rgb
    if settings.color:
        out = mix(rgb, color_endpoint(rgb), settings.color)
    if settings.mottle:
        out = mix(out, mottle_endpoint(out, settings.mottle_scale, origin), settings.mottle)
    if settings.light or settings.dark:
        endpoint, is_light = mono_endpoint(out)
        out = mix_mono(out, endpoint, is_light, settings.light, settings.dark)
    return out


def invariants(reference, image):
    y_error = np.abs(image @ LUMA - reference @ LUMA)
    bound = 8 * np.finfo(np.float32).eps * ((np.abs(reference) + np.abs(image)) @ LUMA)
    return dict(y_max=float(y_error.max()), y_outside_roundoff=int(np.count_nonzero(y_error > bound)),
                new_negatives=int(np.count_nonzero((reference >= 0) & (image < 0))),
                finite=bool(np.isfinite(image).all()))
