"""Fade scene-linear chroma with a denoised brightness guide."""

from dataclasses import dataclass

import cv2
import numpy as np


@dataclass(frozen=True)
class Gate:
    full_colour_sigma: float = 1.
    floor: float = 0.


ASTRA = Gate()
GENTLE = Gate(floor=.30)
PROTECTED = Gate(floor=.13)
COLOUR_CONTRAST_SIGMA = (.015, .051)
COLOUR_RELATIVE_CONTRAST = (.13, .25)
COLOUR_SIGNAL_SIGMA = (.10, .16)
OUTLINE_SIGMA = (1., 1.25)
OUTLINE_RADIUS_PX = 44
OUTLINE_FEATHER_PX = 12.


def guide_for(rgb, luma, project, noise):
    sigma_y = float(np.sqrt(np.sum(project ** 2 * noise[:, 1])))
    return cv2.GaussianBlur(rgb @ luma, (0, 0), 3.) / sigma_y, sigma_y


def smoothstep(value, start, end):
    k = np.clip((value - start) / (end - start), 0, 1)
    return k * k * (3 - 2 * k)


def keep_map(guide, gate):
    blend = smoothstep(guide, .25 * gate.full_colour_sigma, gate.full_colour_sigma)
    return gate.floor + (1 - gate.floor) * blend


def protect_colour(rgb, guide, luma, opponent, read_sigma_y):
    """Protect a coherent tint that exceeds its brightness-matched surroundings."""
    # The 96 px surround and 32 px taper fit the existing crop halo.
    fields = np.dstack((rgb @ luma, rgb @ opponent.T)) / read_sigma_y
    local = cv2.GaussianBlur(fields, (0, 0), 12.)
    surround = cv2.GaussianBlur(fields, (193, 193), 64.)
    y_scale = np.clip(local[..., 0] / np.maximum(surround[..., 0], .10), 0, 3)
    chroma = local[..., 1:]
    surround_chroma = surround[..., 1:] * y_scale[..., None]
    residual = chroma - surround_chroma
    magnitude = np.linalg.norm(chroma, axis=-1)
    # Count excess along the local hue. A warm cast proportional to Y
    # has little excess, and a change toward neutral gets no protection.
    excess = (residual * chroma).sum(axis=-1) / np.maximum(magnitude, 1e-6)
    relative_excess = excess / np.maximum(np.linalg.norm(surround_chroma, axis=-1), .06)
    support = (smoothstep(excess, *COLOUR_CONTRAST_SIGMA)
               * smoothstep(relative_excess, *COLOUR_RELATIVE_CONTRAST)
               * smoothstep(magnitude, *COLOUR_SIGNAL_SIGMA))
    support = cv2.GaussianBlur(support, (65, 65), 18.)

    # Give the gate a softer transition around a brighter feature so the
    # shadow-side shoulder of its chroma outline survives the fade.
    diameter = 2 * OUTLINE_RADIUS_PX + 1
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (diameter, diameter))
    bright = cv2.dilate(smoothstep(guide, *OUTLINE_SIGMA), kernel)
    outline = cv2.GaussianBlur(bright, (0, 0), OUTLINE_FEATHER_PX)
    return np.clip(support + (1 - support) * outline, 0., 1.)


def apply(rgb, guide, gate, luma, *, protection=None):
    keep = keep_map(guide, gate)
    if protection is not None:
        keep = keep + (1 - keep) * protection
    light = ((rgb @ luma) / luma.sum())[..., None]
    corrected = light + keep[..., None] * (rgb - light)
    return np.where(keep[..., None] < 1., corrected, rgb)
