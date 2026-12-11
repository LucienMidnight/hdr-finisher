"""The fixed-scale Detail curve on log luminance, before the output shoulder.

The positive Texture band spans two Gaussian scales. Clarity starts at the
shared quarter-scale level and is the sum of four progressively broader
octaves. The range weight changes the surround, never gates the result.
"""
from __future__ import annotations

import numpy as np

# Endpoint gains, mirrored by DETAIL_SIZE_* in webgpu-shaders.js.
TEXTURE_GAIN = np.float32(.865)
CLARITY_GAIN = np.float32(1.52)
CLARITY_SMOOTH = np.float32(.70)
CLARITY_SMOOTH_OVERLAP = np.float32(.30)
CLARITY_RANGE = np.float32(.87)  # soft fourth-power range scale in stops
CLARITY_STRIDES = (1, 2, 4, 8)
CLARITY_REACH = 68  # four octaves, quarter cell pool and interpolation

_FINE = np.array([1, 4, 6, 4, 1], np.float32) / 16
_COARSE = np.exp(-.5 * (np.arange(-7, 8, dtype=np.float64) / 2.45) ** 2)
_COARSE = (_COARSE / _COARSE.sum()).astype(np.float32)


def texture_band(log_luma, top, bottom, *, frame_window=None):
    """Round 3's ungated positive band, with bounded row scratch."""
    import cv2

    from .pixel_rows import sep_filter_frame_columns

    start, stop = max(0, top - 7), min(len(log_luma), bottom + 7)
    part = log_luma[start:stop]
    rows = slice(top - start, bottom - start)
    left = frame_window.left if frame_window else 0
    width = frame_window.width if frame_window else part.shape[1]

    def blur(kernel):
        return sep_filter_frame_columns(part, kernel, kernel, cv2.BORDER_REPLICATE, left, width)[rows]

    delta = blur(_FINE) - blur(_COARSE)
    # The pair of OpenCV filters can round a constant differently. Match the
    # GPU's centered accumulation and leave flat pixels bit-exact.
    delta[np.abs(delta) < np.float32(4e-6)] = 0
    return delta


def quarter_detail_guide(log_luma):
    """Pool with a similar-luma reference so a quarter cell never bridges cliffs."""
    h, w = log_luma.shape
    rows, cols = -(-h // 4), -(-w // 4)
    result = np.empty((rows, cols), np.float32)
    offsets = [np.minimum(np.arange(cols) * 4 + d, w - 1) for d in range(4)]
    for top in range(0, rows, 128):
        bottom = min(rows, top + 128)
        y = np.arange(top, bottom) * 4
        center = log_luma[np.minimum(y + 1, h - 1)[:, None], offsets[1][None, :]]
        total = np.zeros_like(center)
        weights = np.zeros_like(center)
        for dy in range(4):
            yy = np.minimum(y + dy, h - 1)
            for xx in offsets:
                d = log_luma[yy[:, None], xx[None, :]] - center
                q = _range_weight(d)
                total += q * d
                weights += q
        result[top:bottom] = center + total / weights
    return result


def clarity_band(guide):
    """Joint bilateral à trous surround, guided at every level by the same luma."""
    base = guide
    height, width = guide.shape
    for stride in CLARITY_STRIDES:
        result = np.empty_like(guide)
        ys = np.arange(height)
        xs = np.arange(width)
        offsets = [np.clip(xs + d * stride, 0, width - 1) for d in (-1, 0, 1)]
        for top in range(0, height, 128):
            bottom = min(height, top + 128)
            center = guide[top:bottom]
            current = base[top:bottom]
            total = np.zeros_like(center)
            weight_sum = np.full_like(center, .25)
            for dy in (-1, 0, 1):
                y = np.clip(ys[top:bottom] + dy * stride, 0, height - 1)
                for dx, x in zip((-1, 0, 1), offsets):
                    if not dx and not dy:
                        continue
                    i = (y[:, None], x[None, :])
                    weight = _range_weight(guide[i] - center) * np.float32(.0625 if dx and dy else .125)
                    total += weight * (base[i] - current)
                    weight_sum += weight
            result[top:bottom] = current + total / weight_sum
        base = result
    return guide - base


def _range_weight(delta):
    distance2 = np.square(delta / CLARITY_RANGE)
    return np.exp(np.float32(-.5) * np.square(distance2))


def sample_clarity(guide, delta, native, *, top, phase=(0, 0)):
    """Lift the coarse field with a continuous joint range weight at edges."""
    height, width = native.shape
    left, phase_y = phase
    x = (np.arange(left, left + width, dtype=np.float32) + .5) * .25 - .5
    y = (np.arange(top + phase_y, top + phase_y + height, dtype=np.float32) + .5) * .25 - .5
    ix, iy = np.floor(x).astype(int), np.floor(y).astype(int)
    fx = x - ix.astype(np.float32)
    fy = y - iy.astype(np.float32)
    result = np.zeros_like(native)
    weight_sum = np.zeros_like(native)
    for dy in (0, 1):
        yy = np.clip(iy + dy, 0, guide.shape[0] - 1)
        for dx in (0, 1):
            xx = np.clip(ix + dx, 0, guide.shape[1] - 1)
            i = (yy[:, None], xx[None, :])
            # Reconstruction avoids interpolating through a mixed edge cell.
            weight = ((fy if dy else 1 - fy)[:, None] * (fx if dx else 1 - fx)
                      * _range_weight((guide[i] - native) * np.float32(1.25)))
            result += weight * delta[i]
            weight_sum += weight
    return result / np.maximum(weight_sum, np.float32(.001))
