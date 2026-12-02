"""Frame-aligned float32 work planes, with replicated partial edge cells."""

import cv2
import numpy as np


def pool(values, scale, *, maximum=False):
    h, w = values.shape[:2]
    pad = ((0, -h % scale), (0, -w % scale)) + ((0, 0),) * (values.ndim - 2)
    cells = np.pad(values, pad, mode="edge").reshape(
        (-(h // -scale), scale, -(w // -scale), scale) + values.shape[2:]
    )
    return cells.max((1, 3)) if maximum else cells.mean((1, 3), dtype=np.float32)


def box(values, radius):
    return cv2.boxFilter(values, -1, (2 * radius + 1,) * 2, borderType=cv2.BORDER_REPLICATE)


def gaussian(values, sigma, *, taps=None):
    if sigma <= 1e-6:
        return values
    radius = int(np.ceil(4 * sigma)) if taps is None else taps
    x = np.arange(-radius, radius + 1)
    weights = np.exp(-.5 * (x / sigma)**2)
    weights = (weights / weights.sum()).astype(np.float32)
    return cv2.sepFilter2D(values, -1, weights, weights, borderType=cv2.BORDER_REFLECT)


def neighbours(shape, coarse, scale, origin=(0, 0)):
    """Four samples from cell centres. Origin is (y, x) in the coarse map's frame."""
    axes = [(np.arange(n, dtype=np.float32) + offset + .5) / scale - .5
            for n, offset in zip(shape, origin)]
    lo = [np.floor(axis).astype(np.int32) for axis in axes]
    fractions = [axis - index.astype(np.float32) for axis, index in zip(axes, lo)]
    for dy in (0, 1):
        yy = np.clip(lo[0] + dy, 0, coarse.shape[0] - 1)
        wy = fractions[0] if dy else 1 - fractions[0]
        for dx in (0, 1):
            xx = np.clip(lo[1] + dx, 0, coarse.shape[1] - 1)
            wx = fractions[1] if dx else 1 - fractions[1]
            yield (yy[:, None], xx[None, :]), wy[:, None] * wx[None, :]


def sample(values, shape, scale, origin=(0, 0)):
    result = np.zeros(shape + values.shape[2:], np.float32)
    for idx, area in neighbours(shape, values, scale, origin):
        result += values[idx] * (area if values.ndim == 2 else area[..., None])
    return result


def ramp(x, low, high):
    return np.clip((x - low) / (high - low), 0, 1)
