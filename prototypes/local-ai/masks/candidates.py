# SPDX-License-Identifier: GPL-3.0-or-later
"""Model sessions, prompt replay and transparent classical controls.

SAM prompting is adapted from ../sam_mask.py, which credits darktable
developers' segmentation.c and object.c (Copyright 2026).
"""
import os
from pathlib import Path
import sys

import cv2
import numpy as np
import onnxruntime as ort
from PIL import Image
from scipy.special import expit

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import sam_mask
import sky_mask

from prepare import MODELS

THREADS = int(os.getenv("MASK_CPU_THREADS", "2"))
cv2.setNumThreads(THREADS)
cv2.setRNGSeed(0)


def session(path, low_memory=False):
    options = ort.SessionOptions()
    options.intra_op_num_threads = THREADS
    options.inter_op_num_threads = 1
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    if low_memory:
        options.enable_cpu_mem_arena = False
        options.enable_mem_pattern = False
    return ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])


class Efficient:
    def __init__(self, monolithic=False):
        tag = "efficient_sam_vitt"
        self.decoder = session(MODELS / (tag + (".onnx" if monolithic else "_decoder.onnx")))
        self.encoder = None if monolithic else session(MODELS / (tag + "_encoder.onnx"))

    def encode(self, image):
        self.image = np.ascontiguousarray(np.asarray(image).transpose(2, 0, 1)[None], dtype=np.float32) / 255
        if self.encoder is not None:
            self.embedding, = self.encoder.run(None, {"batched_images": self.image})
        self.size = np.array(self.image.shape[2:], dtype=np.int64)

    def predict(self, points):
        tokens = np.asarray(points, dtype=np.float32)[None, None, :, :]
        feed = {"batched_point_coords": np.ascontiguousarray(tokens[..., :2]),
                "batched_point_labels": np.ascontiguousarray(tokens[..., 2])}
        if self.encoder is None:
            feed["batched_images"] = self.image
        else:
            feed.update(image_embeddings=self.embedding, orig_im_size=self.size)
        masks, scores, *_ = self.decoder.run(None, feed)
        winner = int(scores[0, 0].argmax())
        if not np.isfinite(masks[0, 0, winner]).all():
            raise ValueError("Nonfinite EfficientSAM output")
        self.score = float(scores[0, 0, winner])
        return masks[0, 0, winner] >= 0


class Sam:
    """Stateful form of the existing GPL adapter, with its helpers reused.

    Only the session/encode lifecycle is split for first and repeated click
    timings. Automatic internal prompts and feedback match the original.
    """
    def __init__(self):
        root = MODELS.parent / "sam"
        self.encoder = session(root / "encoder.onnx")
        self.decoder = session(root / "decoder.onnx")

    def encode(self, image):
        rgb = np.asarray(image)
        self.scale = scale = np.float32(1024 / max(image.size))
        w, h = (int(np.float32(n)*scale + np.float32(.5)) for n in image.size)
        self.sw, self.sh = (max(1, int(np.float32(n) * (scale/np.float32(4)) + np.float32(.5))) for n in image.size)
        source = sam_mask._encoder_input(rgb, scale, w, h)
        features = sam_mask._FEATURES
        self.features = dict(zip(features, self.encoder.run(list(features), {"image": source})))
        self.luma = ((rgb @ np.array([54, 183, 19], dtype=np.int32)) >> 8).astype(np.int16)
        self.previous = np.zeros((1, 1, 256, 256), dtype=np.float32)
        self.has_previous = False

    def predict(self, points):
        prompts = list(points)
        for pass_index in range(2):
            tokens = np.asarray(prompts + [(0, 0, -1)], dtype=np.float32)
            masks, scores = self.decoder.run(list(sam_mask._OUTPUTS), {
                **self.features,
                "point_coords": tokens[None, :, :2].copy() * self.scale,
                "point_labels": tokens[None, :, 2].copy(),
                "mask_input": self.previous,
                "has_mask_input": np.array([self.has_previous], dtype=np.float32),
            })
            winner = int(scores[0].argmax())
            self.score = float(scores[0, winner])
            self.previous = masks[:, winner:winner+1].copy()
            self.has_previous = True
            logits = sam_mask._restore_logits(self.previous[0, 0], self.luma, self.sw, self.sh)
            if not np.isfinite(logits).all():
                raise ValueError("Nonfinite SAM output")
            if pass_index == 0:
                adds = sam_mask._smart_prompts(logits, prompts)
                if not adds:
                    break
                prompts += adds
        return sam_mask._seed_component(logits > 0, points)[0]


def grabcut(image, box, points=(), center_prior=False):
    rgb = np.asarray(image)
    width, height = image.size
    # Think-time is excluded, but each candidate receives the same click list.
    # GrabCut also receives a manually pre-fixed bounding box for object runs.
    x0, y0, x1, y1 = box
    work = np.full((height, width), cv2.GC_BGD, np.uint8)
    work[y0:y1, x0:x1] = cv2.GC_PR_FGD
    if center_prior:
        cv2.ellipse(work, (width//2, height//2), (max(4, width//11), max(4, height//12)),
                    0, 0, 360, cv2.GC_FGD, -1)
    for x, y, fg in points:
        cv2.circle(work, (x, y), 7, cv2.GC_FGD if fg else cv2.GC_BGD, -1)
    bg_model, fg_model = (np.zeros((1, 65), np.float64) for _ in range(2))
    cv2.setRNGSeed(0)
    cv2.grabCut(rgb, work, None, bg_model, fg_model, 3, cv2.GC_INIT_WITH_MASK)
    return ((work & 1) != 0)


def auto_grabcut(image):
    w, h = image.size
    return grabcut(image, (w//12, h//14, w-w//12, h-h//14), center_prior=True)


def skywater(image):
    return sky_mask.predict(image, MODELS.parent / "sky")[0]


def horizon(image):
    """One strongest median row step in the upper part of the frame."""
    gray = cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2GRAY).astype(np.float32)
    h, w = gray.shape
    band = cv2.GaussianBlur(gray, (0, 0), sigmaX=3, sigmaY=3)
    diff = np.median(np.abs(band[4:] - band[:-4]), axis=1)
    a, b = int(.12 * h), int(.58 * h)
    cut = a + int(diff[a:b].argmax()) + 2
    return np.broadcast_to((np.arange(h) < cut)[:, None], (h, w)).copy()


def hue(image):
    """Top-connected blue or high-luma neutral pixels, with no photo hints."""
    hsv = cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2HSV)
    h, s, v = hsv.transpose(2, 0, 1)
    candidate = (((h >= 85) & (h <= 130) & (s >= 17) & (v >= 95)) |
                 ((s <= 58) & (v >= 170)))
    candidate[int(image.height*.65):] = False
    _, labels = cv2.connectedComponents(candidate.astype(np.uint8), connectivity=8)
    seeds = np.unique(labels[:max(1, image.height//30)])
    return np.isin(labels, seeds[seeds != 0])


class Biref:
    def __init__(self):
        self.sess = session(MODELS / "birefnet_lite.onnx", low_memory=True)

    def predict(self, image):
        x = np.ascontiguousarray(np.asarray(image.resize((1024, 1024), Image.Resampling.BILINEAR)).transpose(2, 0, 1),
                                 dtype=np.float32) / 255
        x = (x - sky_mask._MEAN[:, None, None]) / sky_mask._STD[:, None, None]
        (logits,) = self.sess.run(None, {self.sess.get_inputs()[0].name: x[None]})
        if logits.ndim != 4 or logits.shape[:2] != (1, 1) or not np.isfinite(logits).all():
            raise ValueError(f"Unexpected BiRefNet logits {logits.shape}")
        return cv2.resize(expit(logits[0, 0]), image.size, interpolation=cv2.INTER_LINEAR)


class PersonEfficient:
    def __init__(self):
        self.detector = session(MODELS / "yolox_nano.onnx")
        self.segmenter = Efficient()

    def predict(self, image):
        # Official Nano export at 416 px, pre-NMS and pre-grid decode.
        side = 416
        w, h = image.size
        ratio = min(side/w, side/h)
        x = np.full((side, side, 3), 114, np.uint8)
        sw, sh = int(ratio*w), int(ratio*h)
        x[:sh, :sw] = cv2.resize(np.asarray(image)[:, :, ::-1], (sw, sh))
        (raw,) = self.detector.run(None, {
            self.detector.get_inputs()[0].name: np.ascontiguousarray(x.transpose(2, 0, 1)[None], dtype=np.float32),
        })
        boxes = raw[0]
        assert boxes.shape == (3549, 85), boxes.shape
        scores = boxes[:, 4] * boxes[:, 5]  # COCO class zero: person
        index = int(scores.argmax())
        self.box = None
        if scores[index] < .30:
            return np.zeros((h, w), bool)
        row = index
        for stride in (8, 16, 32):
            dim = side//stride
            if row < dim*dim:
                break
            row -= dim*dim
        box = boxes[index, :4]
        cx, cy = (box[:2] + (row % dim, row // dim)) * stride / ratio
        bw, bh = np.exp(box[2:]) * stride / ratio
        x0, y0, x1, y1 = np.rint([cx-bw/2, cy-bh/2, cx+bw/2, cy+bh/2]).astype(int)
        self.box = (max(0, int(x0)), max(0, int(y0)), min(w-1, int(x1)), min(h-1, int(y1)))
        x0, y0, x1, y1 = self.box
        if x0 >= x1 or y0 >= y1:
            return np.zeros((h, w), bool)
        self.segmenter.encode(image)
        return self.segmenter.predict([(x0, y0, 2), (x1, y1, 3)])
