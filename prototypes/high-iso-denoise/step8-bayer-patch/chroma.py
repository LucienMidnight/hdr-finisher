"""Wide shoulder, zero-Y colour correction. Work on padded, 8-aligned crops."""

import cv2
import numpy as np


def blur(a, sigma):
    return cv2.GaussianBlur(a, (0, 0), sigma)


def box(a, radius):
    return cv2.boxFilter(a, -1, (2*radius+1,)*2)


def guide_filter(y, c, radius, eps):
    my = box(y, radius)
    mc = box(c, radius)
    var = np.maximum(box(y*y, radius) - my*my, 0)
    cov = box(y[..., None]*c, radius) - my[..., None]*mc
    a = cov / (var + eps)[..., None]
    return box(a, radius), box(mc - my[..., None]*a, radius)


def wide_chroma(rgb, luma, opponent):
    """Return filtered RGB and the two native-resolution colour estimates."""
    y = rgb @ luma
    c = rgb @ opponent.T

    def estimate(field, grid, native_radius):
        width, height = y.shape[1] // grid, y.shape[0] // grid
        yg = cv2.resize(y, (width, height), interpolation=cv2.INTER_AREA)
        cg = cv2.resize(field, (width, height), interpolation=cv2.INTER_AREA)
        # A fractional-luminance regularizer responds to shadow brightness,
        # not to the amplitude of any particular colour blob.
        local = np.maximum(box(yg, native_radius//grid), .001)
        eps = (.14 * local)**2 + (.0007)**2
        a, b = guide_filter(yg, cg, native_radius//grid, eps)
        size = (y.shape[1], y.shape[0])
        # Guide from pooled Y to avoid transferring Bayer grid or fine luma
        # noise into colour. Coarse real luminance edges still guide the fit.
        native_guide = cv2.resize(yg, size, interpolation=cv2.INTER_LINEAR)
        return (cv2.resize(a, size, interpolation=cv2.INTER_LINEAR)*native_guide[..., None]
                + cv2.resize(b, size, interpolation=cv2.INTER_LINEAR))

    quarter = estimate(c, 4, 24)
    eighth = estimate(quarter, 8, 112)
    # Gating only on independent, smoothed luminance contrast. The current
    # opponent colour cannot veto flattening (including a large noisy blob).
    support = blur(y, 5)
    surround = blur(y, 24)
    structure = np.abs(support - surround) / np.maximum(np.abs(surround), .002)
    keep = np.clip((structure-.045)/.18, 0, 1)
    keep = keep*keep*(3-2*keep)
    clean = eighth + keep[..., None]*(quarter-eighth)
    delta = (clean - c) @ opponent
    delta -= ((delta @ luma)/float(luma.sum()))[..., None]
    return rgb + delta, quarter, eighth
