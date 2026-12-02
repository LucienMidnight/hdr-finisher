"""Half/quarter texture, frame-anchored Tier-F Clarity, native Sharpen."""

import math
import numpy as np

from hdr_finisher import detail as ship
from hdr_finisher.models import PreviewKind
from .pyramid import gaussian, pool, sample


def tier_f(image):
    """One full-image 1/8 log-luma level, with 128 native rows live at a time."""
    h, w = image.shape[:2]
    height = -(-h // 8)
    result = np.empty((height, -(-w // 8)), np.float32)
    for y in range(0, h, 128):
        values = _log(image[y:y+128])
        coarse = pool(values, 8)
        result[y//8:y//8+len(coarse)] = coarse
    return result


def _log(image):
    return ship._detail_log_luma(image, PreviewKind.HDR)


def clarity_layer(tier, diagonal, percent, *, reference=False):
    sigma = max(.5, diagonal * percent / 100)
    plan = ship.clarity_map_plan(sigma)
    scale = plan["scale"] if reference else min(32, max(8, plan["scale"]))
    if scale < 8:
        raise ValueError("Use a native clarity input for radii below the 1/8 Tier-F layer")
    field = ship._block_mean(tier, scale // 8)
    if reference:
        kernel = ship._clarity_kernel(plan["dense_sigma"], plan["taps"])
    else:
        # The review uses a B-spline at output, as shipping Clarity does.
        dense = math.sqrt(max((sigma / scale)**2 - ((1 - 4 ** -math.log2(scale)) / 12 + 1/3), 0))
        kernel = ship._clarity_kernel(dense, math.ceil(3 * dense))
    return ship._dense_blur_axis(ship._dense_blur_axis(field, kernel, 1), kernel, 0), scale


def _clarity_win(layer, rect):
    field, scale = layer
    left, top, right, bottom = rect
    sampled_x = ship._bspline_upsample_axis(field, scale, right-left, 1, start=left)
    return ship._bspline_upsample_axis(sampled_x, scale, bottom-top, 0, start=top)


def reference(image, rect, original_shape, settings, layer):
    log = _log(image)
    return ship._finish_detail(
        image, log, settings, math.hypot(*original_shape), 1.0,
        read_base=lambda name, sigma: _clarity_win(layer, rect) if name == "clarity"
        else ship._gaussian_blur(log, sigma),
    )


def resolve(image, rect, original_shape, settings, layer):
    log = _log(image)
    diagonal = math.hypot(*original_shape)
    half = pool(log, 2) if settings.texture_amount else None

    def read_base(name, sigma):
        if name == "clarity":
            return _clarity_win(layer, rect)
        if name == "sharpen":
            return ship._gaussian_blur(log, sigma)
        scale, source = (2, half) if name == "fine" else (4, pool(half, 2))
        r = ship._gaussian_box_radius(sigma)
        # Deduct the cell mean and linear reconstruction from native variance.
        effective = math.sqrt(max(.01, r*(r+1) - (scale*scale-1)/12 - scale*scale/6)) / scale
        return sample(gaussian(source, effective), log.shape, scale)

    return ship._finish_detail(image, log, settings, diagonal, 1.0, read_base)
