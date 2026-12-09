"""Step 36 CPU oracle for the two experimental Bayer range guides."""

import cv2
import numpy as np


def gaussian(radius, sigma):
    return cv2.getGaussianKernel(2 * radius + 1, sigma).ravel().astype(np.float32)


def anchor(raw, noise):
    padded = cv2.copyMakeBorder(raw, 1, 1, 1, 1, cv2.BORDER_REFLECT_101)
    median = cv2.medianBlur(padded, 3)[1:-1, 1:-1]
    var = np.maximum(median, 0) * noise[:, 0] + noise[:, 1]
    difference = raw - median
    return (median + np.sign(difference) * np.maximum(np.abs(difference) - 3.5 * np.sqrt(var), 0),
            np.float32(1 / (8 * 3.5**2)) / var)


def bilateral(raw, guide, inv, fine, coarse=None):
    """Apply two spatial radii with the same separable, centre-led range weight."""
    h, w = raw.shape[:2]
    kernels = (fine,) if coarse is None else (fine, coarse)
    radius = len(kernels[-1]) // 2
    values = [raw] * len(kernels)
    for axis in (1, 0):
        border = (0, 0, radius, radius) if axis == 1 else (radius, radius, 0, 0)
        padded_guide = cv2.copyMakeBorder(guide, *border, cv2.BORDER_REFLECT_101)
        padded = [cv2.copyMakeBorder(v, *border, cv2.BORDER_REFLECT_101) for v in values]
        sums = [np.zeros_like(raw) for _ in kernels]
        normalizers = [np.zeros_like(raw[..., 0]) for _ in kernels]
        for offset in range(-radius, radius + 1):
            at = offset + radius
            roi = np.s_[:, at:at+w] if axis == 1 else np.s_[at:at+h, :]
            diff = padded_guide[roi] - guide
            range_weight = np.exp(-np.sum(diff * diff * inv, axis=2))
            for k, (source, kernel) in enumerate(zip(padded, kernels)):
                r = len(kernel) // 2
                if abs(offset) <= r:
                    weight = kernel[offset+r] * range_weight
                    sums[k] += source[roi] * weight[..., None]
                    normalizers[k] += weight
        values = [value / weight[..., None] for value, weight in zip(sums, normalizers)]
    return values


def prepare(raw, noise, mode):
    guide, inv = anchor(raw, noise)
    if mode == "fix1":
        fine, coarse = gaussian(8, 2), gaussian(9, 3)
        variance, pilot = bilateral(raw, guide, inv, fine, coarse)
    elif mode == "fix2":
        coarse = gaussian(6, 2)
        pilot, = bilateral(raw, guide, inv, coarse)
        variance = pilot
    else:
        raise ValueError(f"Unknown experimental Bayer pilot {mode}")
    return np.maximum(variance, 0) * noise[:, 0] + noise[:, 1], pilot, float(np.sum(coarse**2))**2
