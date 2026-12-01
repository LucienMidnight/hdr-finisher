"""Local resampling bounds for reduced GPU sources, separate from export."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

import numpy as np

from .finishing import (
    _crop_bounds,
    _oriented_view,
    _perspective_inverse_matrix,
    _perspective_safe_rectangle,
    _roll_stage,
    geometry_resample_stage,
)
from .models import GeometryAdjustments


def limit_geometry_overshoot(
    source: np.ndarray,
    geometry: GeometryAdjustments,
    result: np.ndarray,
    origin: tuple[int, int] = (0, 0),
) -> np.ndarray:
    """Bound each output by the 4x4 source samples its bicubic kernel uses.

    The map uses full-output coordinates even for a window, so adjacent tiles
    take the same bounds as the full frame. Real source negatives are retained.
    Call only for reduced levels; native geometry and export stay untouched.
    """
    stage = geometry_resample_stage(geometry)
    if stage == "index":
        return result
    oriented = _oriented_view(source, geometry)
    height, width = oriented.shape[:2]
    roll = geometry.straighten_angle + geometry.perspective_rotate
    if stage == "roll":
        mapping = _roll_stage(width, height, roll)
        if mapping is None:  # Pillow transposes exact quarter turns.
            return result
        terms, left, top, safe_width, safe_height = mapping
        inverse = np.array((*terms, 0.0, 0.0, 1.0), dtype=np.float64).reshape(3, 3)
    else:
        inverse = _perspective_inverse_matrix(
            width, height, roll, geometry.perspective_horizontal, geometry.perspective_vertical
        )
        left, top, right, bottom = _perspective_safe_rectangle(
            width, height, round(float(roll), 6),
            round(float(geometry.perspective_horizontal), 6),
            round(float(geometry.perspective_vertical), 6),
        )
        safe_width, safe_height = right - left, bottom - top
    crop_left, crop_top, _, _ = _crop_bounds(safe_width, safe_height, geometry)
    offset_x = left + crop_left + origin[0]
    offset_y = top + crop_top + origin[1]
    output = result.copy()
    columns = np.arange(result.shape[1], dtype=np.float64)[None, :] + offset_x + 0.5
    # Bound temporary arrays by tile, rather than allocating full frames.
    def limit(corner: tuple[int, int]) -> None:
        start, first = corner
        stop, last = min(start + 128, result.shape[0]), min(first + 512, result.shape[1])
        y = np.arange(start, stop, dtype=np.float64)[:, None] + offset_y + 0.5
        x = columns[:, first:last]
        divisor = inverse[2, 0] * x + inverse[2, 1] * y + inverse[2, 2]
        sample_x = np.floor((inverse[0, 0] * x + inverse[0, 1] * y + inverse[0, 2]) / divisor - 0.5).astype(np.intp)
        sample_y = np.floor((inverse[1, 0] * x + inverse[1, 1] * y + inverse[1, 2]) / divisor - 0.5).astype(np.intp)
        # Past these the whole kernel sits on the edge sample, so nothing changes.
        np.clip(sample_x, -2, width, out=sample_x)
        np.clip(sample_y, -2, height, out=sample_y)
        # Every output pixel of the tile shares this block of source, so take
        # each 4x4 minimum and maximum once, rows then columns.
        left_x, right_x = int(sample_x.min()), int(sample_x.max())
        top_y, bottom_y = int(sample_y.min()), int(sample_y.max())
        block = oriented[
            np.clip(np.arange(top_y - 1, bottom_y + 3), 0, height - 1)[:, None],
            np.clip(np.arange(left_x - 1, right_x + 3), 0, width - 1),
        ]
        index = ((sample_y - top_y) * (right_x - left_x + 1) + (sample_x - left_x)).ravel()
        bounds = []
        for pick in (np.minimum, np.maximum):
            rows = pick(block[:-1], block[1:])
            rows = pick(rows[:-2], rows[2:])
            pairs = pick(rows[:, :-1], rows[:, 1:])
            reach = pick(pairs[:, :-2], pairs[:, 2:])
            bounds.append(reach.reshape(-1, reach.shape[2])[index].reshape(stop - start, last - first, -1))
        tile = output[start:stop, first:last]
        np.clip(tile, bounds[0], bounds[1], out=tile)

    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(limit, [(y, x) for y in range(0, result.shape[0], 128)
                              for x in range(0, result.shape[1], 512)]))
    return output
