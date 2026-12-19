"""Photographic Tone, mirrored by tone-engine.js and toneZonesWgsl."""

from functools import lru_cache

import numpy as np

from .pixel_rows import render_rows


ZONES = ("shadows", "midtones", "highlights")
SDR_REFERENCE_WHITE = 100.0 / 203.0
# Stops from photographic grey. The shelves continue beyond their outer ends.
BLACK_START, BLACK_SPAN = -4.5, 3.5
WHITE_START, WHITE_SPAN = 1.0, 2.25
# Ease the gain on glints so raising a white surface does not push the
# measured peak up just as hard and pull nearby highlights back down.
SPECULAR_START, SPECULAR_SPAN, SPECULAR_EASE = WHITE_START + WHITE_SPAN, 5., .5
BLACK_STOPS = 1.2
ZONE_STOPS = (1.3, 1.2, 1.2)


def reference_grey(hdr: bool) -> float:
    return 0.18 * (0.18 if hdr else SDR_REFERENCE_WHITE)


def _smooth(value):
    clipped = np.clip(value, 0, 1)
    return clipped * clipped * (3 - 2 * clipped)


@lru_cache(maxsize=128)
def _parameters(grey, blacks, whites, shapes):
    """Bound the slope of the combined curve, including between knots.

    For y * 2**delta(z), z = log2(y / grey), the linear slope is
    2**delta * (1 + delta'). On each interval bound both factors using
    the ends and the smoothstep derivative's interior maximum. A common
    blend toward identity keeps slope >= 0.1 before intentional black crush.
    No image measurement or assumption about RGB channel ratios is needed.
    """
    knee = grey / 8
    amounts = tuple(strength * min(limit, .6 * half)
                    for (strength, _, half), limit in zip(shapes, ZONE_STOPS))
    ramps = [(BLACK_START, BLACK_SPAN, -BLACK_STOPS * blacks),
             (WHITE_START, WHITE_SPAN, whites),
             (SPECULAR_START, SPECULAR_SPAN, -SPECULAR_EASE * whites)]
    for amount, (_, center, half) in zip(amounts, shapes):
        ramps.extend(((center - half, half, amount), (center, half, -amount)))
    ramps = [ramp for ramp in ramps if ramp[2]]
    if not ramps:
        return (*amounts, 1., knee)

    edges = [edge for start, span, _ in ramps for edge in (start, start + span)]
    knots = np.unique(np.r_[edges, np.arange(np.floor(min(edges) * 16), np.ceil(max(edges) * 16) + 1) / 16])
    lower = upper = BLACK_STOPS * blacks
    slope = 1.
    for start, span, amount in ramps:
        position = np.clip((knots - start) / span, 0, 1)
        value = amount * _smooth(position)
        lower = lower + np.minimum(value[:-1], value[1:])
        upper = upper + np.maximum(value[:-1], value[1:])
        derivative = (amount / span) * 6 * position * (1 - position)
        minimum = np.minimum(derivative[:-1], derivative[1:])
        if amount < 0:
            minimum = np.where((position[:-1] <= .5) & (position[1:] >= .5), 1.5 * amount / span, minimum)
        slope = slope + minimum
    response = np.exp2(np.where(slope < 0, upper, lower)) * slope
    floor_slope = -.9 * max(blacks, 0) * np.maximum(1 - grey * np.exp2(knots[:-1]) / knee, 0)
    lowest = min(2 ** (BLACK_STOPS * blacks) - .9 * max(blacks, 0), float(np.min(response + floor_slope)))
    limiter = 1. if lowest >= .1 else .9 / (1 - lowest)
    return (*amounts, limiter, knee)


def parameters(branch, hdr: bool):
    shapes = tuple((float(getattr(branch, zone)) / 100, float(getattr(branch, f"{zone}_center")),
                    float(getattr(branch, f"{zone}_width")) / 2) for zone in ZONES)
    return _parameters(reference_grey(hdr), float(branch.blacks) / 100, float(branch.whites) / 100, shapes)


def apply_tone(image, branch, hdr: bool):
    if not any(float(getattr(branch, name)) for name in ("blacks", *ZONES, "whites")):
        return image
    amounts = parameters(branch, hdr)
    grey = reference_grey(hdr)
    weights = np.array([0.2722287, 0.6740818, 0.0536895] if hdr else [0.2126, 0.7152, 0.0722], np.float32)
    return render_rows(image, lambda part, _: _apply_tone_rows(part, branch, amounts, grey, weights))


def _apply_tone_rows(image, branch, amounts, grey, weights):
    luminance = np.maximum(np.sum(image * weights, axis=-1), 0)
    stops = np.log2(np.maximum(luminance, 1e-30) / grey)
    blacks = float(branch.blacks) / 100
    delta = BLACK_STOPS * blacks * (1 - _smooth((stops - BLACK_START) / BLACK_SPAN))
    if branch.whites:
        white = _smooth((stops - WHITE_START) / WHITE_SPAN)
        white -= SPECULAR_EASE * _smooth((stops - SPECULAR_START) / SPECULAR_SPAN)
        delta += float(branch.whites) / 100 * white
    for amount, zone in zip(amounts[:3], ZONES):
        if amount:
            half = float(getattr(branch, f"{zone}_width")) / 2
            delta += amount * (1 - _smooth(np.abs(stops - float(getattr(branch, f"{zone}_center"))) / half))
    # The shelf changes contrast in dark fabric. Only the toe moves true black.
    floor = .45 * blacks * amounts[4] * np.maximum(1 - luminance / amounts[4], 0) ** 2
    result = image * np.exp2(delta)[..., None]
    result += floor[..., None]
    result -= image
    result *= np.float32(amounts[3])
    result += image
    if blacks < 0:
        np.maximum(result, 0, out=result, where=(floor < 0)[..., None])
    return result.astype(np.float32, copy=False)
