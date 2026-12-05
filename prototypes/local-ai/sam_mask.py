# SPDX-License-Identifier: GPL-3.0-or-later
# Upstream references segmentation.c and object.c are both
# Copyright (C) 2026 darktable developers.
# This adapter is free software under the GNU General Public License,
# version 3 or (at your option) any later version. It is distributed
# WITHOUT ANY WARRANTY, including implied MERCHANTABILITY or FITNESS FOR A
# PARTICULAR PURPOSE. See https://www.gnu.org/licenses/gpl-3.0.html.
"""Standalone CPU adapter for darktable's released SAM 2.1 Tiny ONNX pair.

Independent NumPy/SciPy implementation of the observed inference behavior:
https://github.com/darktable-org/darktable/blob/release-5.6.2/src/common/ai/segmentation.c
https://github.com/darktable-org/darktable/blob/release-5.6.2/src/develop/masks/object.c
Model contract: https://github.com/darktable-org/darktable-ai/tree/release-5.6.0/models/mask-object-sam21-tiny
No darktable source or model weights are bundled here. DenseCRF, preview-pipe
color processing and conversion to editable vector paths are outside this adapter.
"""

from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image
from scipy import ndimage


_INPUT_SIZE = 1024
_MEAN = np.array([123.675, 116.28, 103.53], dtype=np.float32)
_STD = np.array([58.395, 57.12, 57.375], dtype=np.float32)
_FEATURES = ("image_embed", "high_res_feats_0", "high_res_feats_1")
_OUTPUTS = ("masks", "iou_predictions")


def _axis(positions, length):
    positions = np.clip(positions, 0, length - 1)
    lo = positions.astype(np.intp)
    return lo, np.minimum(lo + 1, length - 1), positions - lo.astype(np.float32)


def _encoder_input(rgb, scale, width, height):
    def center_grid(length):
        return (np.arange(length, dtype=np.float32) + 0.5) / scale - 0.5

    # Interpolate floating-point RGB before normalization to avoid quantizing the
    # upscaled proxy. The space outside the resized image is normalized zero.
    x0, x1, dx = _axis(center_grid(width), rgb.shape[1])
    y0, y1, dy = _axis(center_grid(height), rgb.shape[0])
    rows = rgb[:, x0] * (1 - dx[None, :, None]) + rgb[:, x1] * dx[None, :, None]
    resized = rows[y0] * (1 - dy[:, None, None]) + rows[y1] * dy[:, None, None]
    batch = np.zeros((1, 3, _INPUT_SIZE, _INPUT_SIZE), dtype=np.float32)
    batch[0, :, :height, :width] = ((resized - _MEAN) / _STD).transpose(2, 0, 1)
    return batch


def _restore_logits(logits, luma, valid_width, valid_height):
    """Crop bottom/right padding and resample logits on the RGB guide grid."""
    height, width = luma.shape
    logits = logits[:valid_height, :valid_width]
    if logits.shape == luma.shape:
        return logits

    def grid(dst, src):
        return np.arange(dst, dtype=np.float32) * (src - 1) / max(dst - 1, 1)

    x0, x1, dx = _axis(grid(width, valid_width), valid_width)
    y0, y1, dy = _axis(grid(height, valid_height), valid_height)
    guide_x = (grid(valid_width, width) + 0.5).astype(np.intp)
    guide_y = (grid(valid_height, height) + 0.5).astype(np.intp)
    sigma = np.float32(0.1 * 255)
    similarity = np.exp(-0.5 * (np.arange(256, dtype=np.float32) / sigma) ** 2)
    total = np.zeros((height, width), dtype=np.float32)
    weights = np.zeros_like(total)
    linear = np.zeros_like(total)
    for iy, wy in ((y0, 1 - dy), (y1, dy)):
        for ix, wx in ((x0, 1 - dx), (x1, dx)):
            pixels = logits[np.ix_(iy, ix)]
            spatial = wy[:, None] * wx[None, :]
            corners = luma[np.ix_(guide_y[iy], guide_x[ix])]
            combined = spatial * similarity[np.abs(luma - corners)]
            weights += combined
            total += combined * pixels
            linear += spatial * pixels
    return np.divide(total, weights, out=linear, where=weights > 1e-6)


def _smart_prompts(logits, prompts):
    mask = logits > 0
    yy, xx = np.nonzero(mask)
    if not xx.size:
        return []
    height, width = mask.shape
    additions = []
    interior = logits >= 0
    if not interior.all():
        depth = ndimage.distance_transform_edt(interior)
    else:
        # No background sample exists inside the image.
        depth = np.full(mask.shape, np.inf)
    for x, y, label in prompts:
        if label != 1:
            continue
        left, right = max(0, x - 8), min(width, x + 9)
        top, bottom = max(0, y - 8), min(height, y + 9)
        sy, sx = np.ogrid[top:bottom, left:right]
        patch = depth[top:bottom, left:right]
        patch[(sx - x) ** 2 + (sy - y) ** 2 < 64] = 0
    y, x = np.unravel_index(depth.argmax(), mask.shape)
    if depth[y, x] > 4:
        additions.append((int(x), int(y), 1))

    left, right, top, bottom = int(xx.min()), int(xx.max()), int(yy.min()), int(yy.max())
    padx, pady = (right - left) // 20 + 1, (bottom - top) // 20 + 1
    return additions + [
        (max(0, left - padx), max(0, top - pady), 2),
        (min(width - 1, right + padx), min(height - 1, bottom + pady), 3),
    ]


def _seed_component(mask, points):
    components, count = ndimage.label(mask)
    if not count:
        return mask, "empty"
    seed = next(((x, y) for x, y, label in reversed(points) if label == 1), (0, 0))
    selected = components[seed[1], seed[0]]
    if selected:
        return components == selected, "seed"
    counts = np.bincount(components.ravel())
    return components == (1 + counts[1:].argmax()), "largest"


def predict(
    image: Image.Image, model_dir: Path, points: list[tuple[int, int, int]]
) -> tuple[np.ndarray, dict]:
    """Return a bool (H, W) mask and JSON-safe per-click diagnostics.

    Supply proxy-space points in click order as (x, y, label), with foreground
    label 1 and background label 0. The given RGB image is already oriented.
    Each call starts a fresh interaction and replays the supplied click history.
    """
    width, height = image.size
    if image.mode != "RGB" or not (0 < width <= _INPUT_SIZE and 0 < height <= _INPUT_SIZE):
        raise ValueError("SAM needs an oriented RGB proxy no larger than 1024×1024")
    if not points or points[0][2] != 1:
        raise ValueError("SAM needs an initial foreground point")
    for x, y, label in points:
        if not (0 <= x < width and 0 <= y < height and label in (0, 1)):
            raise ValueError("SAM points must be inside the proxy with labels 0 or 1")
    points = [(int(x), int(y), int(label)) for x, y, label in points]

    model_dir = Path(model_dir)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    options.inter_op_num_threads = 1
    providers = ["CPUExecutionProvider"]
    encoder = ort.InferenceSession(str(model_dir / "encoder.onnx"), options, providers=providers)
    decoder = ort.InferenceSession(str(model_dir / "decoder.onnx"), options, providers=providers)

    rgb = np.asarray(image)
    scale = np.float32(_INPUT_SIZE / max(width, height))
    valid_w, valid_h = (int(np.float32(n) * scale + np.float32(0.5)) for n in (width, height))
    sample_scale = scale / np.float32(4)
    sample_w, sample_h = (
        max(1, int(np.float32(n) * sample_scale + np.float32(0.5))) for n in (width, height)
    )
    encoder_input = _encoder_input(rgb, scale, valid_w, valid_h)
    features = dict(zip(_FEATURES, encoder.run(list(_FEATURES), {"image": encoder_input})))
    luma = ((rgb @ np.array([54, 183, 19], dtype=np.int32)) >> 8).astype(np.int16)
    previous = np.zeros((1, 1, 256, 256), dtype=np.float32)
    has_previous = False
    clicks = []
    for point_count in range(1, len(points) + 1):
        prompts = points[:point_count]
        passes = []
        for pass_index in range(2):
            tokens = np.asarray(prompts + [(0, 0, -1)], dtype=np.float32)
            # Unlike the model README, the released decoder emits 256² logits
            # directly and has no separate low_res_masks output.
            masks, scores = decoder.run(list(_OUTPUTS), {
                **features,
                "point_coords": tokens[None, :, :2].copy() * scale,
                "point_labels": tokens[None, :, 2].copy(),
                "mask_input": previous,
                "has_mask_input": np.array([has_previous], dtype=np.float32),
            })
            if not np.isfinite(scores).all():
                raise RuntimeError("SAM returned non-finite IoU predictions")
            winner = int(scores[0].argmax())
            passes.append({
                "used_mask_feedback": has_previous,
                "candidate_iou_predictions": scores[0].tolist(),
                "selected_candidate": winner,
                "prompt_count": len(prompts),
            })
            previous = masks[:, winner:winner + 1].copy()
            if previous.shape != (1, 1, 256, 256) or not np.isfinite(previous).all():
                raise RuntimeError("SAM returned invalid selected 256×256 logits")
            has_previous = True
            logits = _restore_logits(previous[0, 0], luma, sample_w, sample_h)
            if not np.isfinite(logits).all():
                raise RuntimeError("SAM returned non-finite proxy logits")
            # sigmoid(logit) > 0.5 is equivalent to logit > 0.
            mask = logits > 0
            if pass_index == 0:
                added = _smart_prompts(logits, prompts)
                if not added:
                    break
                prompts += added
        clicks.append(passes)

    mask, component_rule = _seed_component(mask, points)
    return mask, {
        "model": "mask-object-sam21-tiny",
        "execution_provider": decoder.get_providers()[0],
        "proxy_size": [width, height],
        "encoder_content_size": [valid_w, valid_h],
        "decoder_logit_size": [256, 256],
        "scale": float(scale),
        "click_passes": clicks,
        "component_selection": component_rule,
        "dense_crf": False,
    }
