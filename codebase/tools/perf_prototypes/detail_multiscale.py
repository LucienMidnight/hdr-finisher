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
    return ship._finish_detail(
        image, _log(image), settings, math.hypot(*original_shape), 1.0,
        read_base=lambda name, sigma: _clarity_win(layer, rect) if name == "clarity"
        else ship._gaussian_blur(_log(image), sigma),
    )


def resolve(image, rect, original_shape, settings, layer):
    log = _log(image)
    h, w = log.shape
    diagonal = math.hypot(*original_shape)
    adjusted = log.copy()
    if settings.texture_amount:
        fine_sigma = max(.35, diagonal * .0003)
        coarse_sigma = max(.7, diagonal * .0012)
        half = pool(log, 2)
        quarter = pool(half, 2)
        def effective(sigma, scale):
            r = ship._gaussian_box_radius(sigma)
            # Three native box passes have this total variance. Deduct the
            # coarse cell mean and the average linear reconstruction spread.
            return math.sqrt(max(.01, r*(r+1) - (scale*scale-1)/12 - scale*scale/6)) / scale
        fine = gaussian(half, effective(fine_sigma, 2))
        coarse = gaussian(quarter, effective(coarse_sigma, 4))
        coarse_native = sample(coarse, (h, w), 4)
        weight = ship._texture_edge_weight(log, coarse_native, coarse_sigma)
        adjusted += (sample(fine, (h, w), 2) - coarse_native) * weight * np.float32(settings.texture_amount / 100)
    if settings.clarity_amount:
        band = log - _clarity_win(layer, rect)
        adjusted += band * np.exp(-np.square(band / np.float32(.75))) * np.float32(settings.clarity_amount / 125)
    if settings.sharpen_amount:
        sigma = max(.3, settings.sharpen_radius_px)
        base = gaussian(log, sigma, taps=1 if sigma <= .65 else 2)
        edge = log - base
        threshold = settings.sharpen_threshold * .005
        q = np.clip((np.abs(edge) - threshold) / .04, 0, 1) if threshold else np.ones_like(edge)
        sharpened = adjusted + edge * (q * q * (3 - 2 * q)) * np.float32(settings.sharpen_amount / 100)
        low, high = ship._local_extrema(log)
        allowance = np.minimum(.12 * (high - low), .25)
        adjusted = np.clip(sharpened, np.minimum(low - allowance, adjusted), np.maximum(high + allowance, adjusted))
    return image * np.exp2(np.clip(adjusted - log, -16, 16))[..., None]
