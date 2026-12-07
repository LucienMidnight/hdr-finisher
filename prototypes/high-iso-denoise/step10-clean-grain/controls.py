"""Offline controls on the Bayer estimate and on developed scene-linear RGB."""

import cv2
import numpy as np


MATCH_KEEP = {"off": 0., "low": .12, "high": .25}
MATCH_RAMP = (24, 256)
COLOUR = {"median3": (3, .65), "median5": (5, 1.),
          "guided-low": (2, 2.2), "guided-high": (4, 3.5),
          "edge-low": (.55, .55, 2), "edge-high": (.90, 2., 5)}


def smoothstep(x):
    x = np.clip(x, 0, 1)
    return x*x*(3-2*x)


def weak_match_keep(count, setting):
    """Restore more of the clean input where the colour fit had few matches."""
    low, high = MATCH_RAMP
    return np.float32(MATCH_KEEP[setting]) * (1 - smoothstep((count-low)/(high-low)))


def rgb_with_chroma(rgb, original, target, luma, opponent):
    correction = (target - original) @ opponent
    correction -= ((correction @ luma)/luma.sum())[..., None]
    return rgb + correction


def median_chroma(c, size):
    return np.stack([cv2.medianBlur(channel, size) for channel in c.transpose(2, 0, 1)], axis=-1)


def guided_chroma(y, c, noise, radius, range_sigma):
    """Joint bilateral over a small window with luma and median chroma guides."""
    # A little pooling keeps high-frequency Y grain out of the colour weights.
    guide_y = cv2.GaussianBlur(y, (0, 0), .7)
    guide_c = median_chroma(c, 3)
    guide = np.dstack((guide_y, guide_c))
    inv_sigma = 1 / np.maximum(noise[..., None] * np.array([range_sigma, 4., 4.], np.float32), 1e-10)
    border = cv2.BORDER_REFLECT_101
    padded = cv2.copyMakeBorder(guide, radius, radius, radius, radius, border)
    padded_c = cv2.copyMakeBorder(c, radius, radius, radius, radius, border)
    weight_sum = np.zeros_like(y)
    total = np.zeros_like(c)
    h, w = y.shape
    for j in range(2*radius+1):
        for i in range(2*radius+1):
            other = padded[j:j+h, i:i+w]
            distance = (other-guide)*inv_sigma
            spatial = ((i-radius)**2 + (j-radius)**2) / (radius*.67)**2
            weight = np.exp(-.5*(np.sum(distance*distance, axis=-1) + spatial))
            total += weight[..., None]*padded_c[j:j+h, i:i+w]
            weight_sum += weight
    return total/weight_sum[..., None]


def edge_chroma(c, noise, suppress, boost, shoulder_sigma):
    """Shrink fine colour and steepen spatially supported chroma transitions."""
    pilot = median_chroma(c, 3)
    guide = cv2.GaussianBlur(pilot, (0, 0), .625*shoulder_sigma)
    dx = cv2.Sobel(guide, -1, 1, 0, ksize=3, scale=1/8)
    dy = cv2.Sobel(guide, -1, 0, 1, ksize=3, scale=1/8)
    slope = np.sqrt(np.sum(dx*dx + dy*dy, axis=-1)) * (shoulder_sigma/2) / np.maximum(noise, 1e-10)
    edge = smoothstep((slope-.45)/1.15)[..., None]
    # Leave 40% of the fine residual at a strong edge and confine the
    # steepening to the local colour range of the median pilot.
    clean = c + np.float32(suppress)*(1-.6*edge)*(pilot-c)
    shoulder = pilot - cv2.GaussianBlur(pilot, (0, 0), shoulder_sigma)
    element = np.ones((4*shoulder_sigma+1,)*2, np.uint8)
    sharpened = np.clip(pilot + boost*edge*shoulder,
                        cv2.erode(pilot, element), cv2.dilate(pilot, element))
    return clean + (sharpened - pilot)


def clean_colour(rgb, style, noise, luma, opponent):
    y, c = rgb @ luma, rgb @ opponent.T
    params = COLOUR[style]
    if style.startswith("median"):
        size, amount = params
        target = c + np.float32(amount)*(median_chroma(c, size)-c)
    elif style.startswith("guided"):
        target = guided_chroma(y, c, noise, *params)
    else:
        target = edge_chroma(c, noise, *params)
    return rgb_with_chroma(rgb, c, target, luma, opponent)
