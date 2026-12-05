# SPDX-License-Identifier: GPL-3.0-or-later
"""CPU SAM click path with a cheap proposal and crop-first final refinement.

The full semantic path reuses the round-one darktable-derived helpers.
"""
from dataclasses import asdict, dataclass
from time import perf_counter

from inputs import LAB  # Adds the two existing lab locations to imports.
import cv2
import numpy as np
import onnxruntime as ort
from candidates import Sam
from refine import full_refine, guided
from sam_mask import _FEATURES, _OUTPUTS, _restore_logits, _seed_component, _smart_prompts
from trial import overlay


def elapsed(start):
    return (perf_counter() - start) * 1000


@dataclass(frozen=True)
class Config:
    encoder_threads: int = 4
    decoder_threads: int = 4
    spinning: bool = False
    arena: bool = True

    def session(self, path, threads):
        options = ort.SessionOptions()
        options.intra_op_num_threads = threads
        options.inter_op_num_threads = 1
        options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
        options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        options.enable_cpu_mem_arena = self.arena
        options.enable_mem_pattern = self.arena
        options.add_session_config_entry('session.intra_op.allow_spinning', str(int(self.spinning)))
        return ort.InferenceSession(str(path), options, providers=['CPUExecutionProvider'])


class Metered:
    def __init__(self, session):
        self.session = session
        self.calls = 0
        self.last_ms = None

    def run(self, *args):
        self.calls += 1
        t = perf_counter()
        outputs = self.session.run(*args)
        self.last_ms = elapsed(t)
        return outputs


def paint(rgb, coverage):
    return overlay(rgb, coverage)


def u16(mask):
    return mask.astype(np.uint16) * np.uint16(65535)


def crop_refine(rgb, proposal, rect, radius=8):
    """Calculate exactly one source-grid viewport, with round-one global map and halo."""
    x, y, x1, y1 = rect
    h, w = rgb.shape[:2]
    ph, pw = proposal.shape
    halo = 2 * radius
    xa, xb = max(0, x - halo), min(w, x1 + halo)
    ya, yb = max(0, y - halo), min(h, y1 + halo)
    mx = (np.arange(xa, xb, dtype=np.float32) + .5) * (pw / w) - .5
    my = (np.arange(ya, yb, dtype=np.float32) + .5) * (ph / h) - .5
    area = proposal[max(0, int(np.floor(my[0]))):min(ph, int(np.floor(my[-1])) + 2),
                    max(0, int(np.floor(mx[0]))):min(pw, int(np.floor(mx[-1])) + 2)]
    first = area[0, 0]
    if np.all(area == first):
        return np.full((y1-y, x1-x), np.uint16(np.rint(first * 65535)))
    interp = cv2.remap(proposal, *np.meshgrid(mx, my), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    if radius:
        gray = cv2.cvtColor(rgb[ya:yb, xa:xb], cv2.COLOR_RGB2GRAY).astype(np.float32) / 255
        interp = guided(gray, interp, radius)
    return np.rint(interp[y-ya:y1-ya, x-xa:x1-xa] * 65535).astype(np.uint16)


def priority_tiles(size, viewport, tile=512):
    """Visit viewport tiles first, once each, without moving the canonical grid."""
    w, h = size
    vx, vy, vx1, vy1 = viewport
    near, rest = [], []
    for y in range(0, h, tile):
        for x in range(0, w, tile):
            x1, y1 = min(w, x + tile), min(h, y + tile)
            first = x < vx1 and x1 > vx and y < vy1 and y1 > vy
            (near if first else rest).append((x, y, x1, y1))
    return near, rest


def fill_tiles(coverage, rgb, proposal, rects, radius=8):
    for rect in rects:
        x, y, x1, y1 = rect
        coverage[y:y1, x:x1] = crop_refine(rgb, proposal, rect, radius=radius)


class Session(Sam):
    def __init__(self, path, config):
        t = perf_counter()
        self.encoder = Metered(config.session(path / 'encoder.onnx', config.encoder_threads))
        self.decoder = Metered(config.session(path / 'decoder.onnx', config.decoder_threads))
        self.startup_ms = elapsed(t)
        self.config = asdict(config)
        self.encode_times = None

    def prepare(self, fit):
        t = perf_counter()
        super().encode(fit)
        self.encode_times = {'total_ms': elapsed(t), 'encoder_onnx_ms': self.encoder.last_ms,
                             'encoder_call_id': self.encoder.calls}
        self.fit_rgb = np.asarray(fit)
        h, w = self.fit_rgb.shape[:2]
        self.fast_grid = np.meshgrid(np.linspace(0, self.sw - 1, w, dtype=np.float32),
                                     np.linspace(0, self.sh - 1, h, dtype=np.float32))
        self.encode_times['total_ms'] = elapsed(t)

    def start_object(self):
        self.previous.fill(0)
        self.has_previous = False

    def decode(self, prompts):
        tokens = np.asarray(list(prompts) + [(0, 0, -1)], dtype=np.float32)
        feedback = self.has_previous
        masks, scores = self.decoder.run(list(_OUTPUTS), {
            **self.features, 'point_coords': tokens[None, :, :2].copy() * self.scale,
            'point_labels': tokens[None, :, 2].copy(), 'mask_input': self.previous,
            'has_mask_input': np.array([feedback], dtype=np.float32),
        })
        if not np.isfinite(scores).all():
            raise ValueError('Invalid decoder scores')
        winner = int(scores[0].argmax())
        self.previous = masks[:, winner:winner+1].copy()
        if self.previous.shape != (1, 1, 256, 256) or not np.isfinite(self.previous).all():
            raise ValueError('Invalid decoder logits')
        self.has_previous = True
        return {'onnx_ms': self.decoder.last_ms, 'feedback': feedback, 'winner': winner,
                'model_scores': scores[0].tolist(), 'prompt_count': len(prompts)}

    def restore(self, fast=False):
        logits = self.previous[0, 0]
        if fast:
            return cv2.remap(logits[:self.sh, :self.sw], *self.fast_grid, cv2.INTER_LINEAR,
                             borderMode=cv2.BORDER_REPLICATE)
        restored = _restore_logits(logits, self.luma, self.sw, self.sh)
        if not np.isfinite(restored).all():
            raise ValueError('Invalid restored logits')
        return restored

    def step(self, points, rgb, viewport, mode, first=False, after_encode=None):
        """Yield display buffers to the harness clock, then return committed coverage.

        A single sequential replay, not a claim about app paint or cancellation.
        Only progressive publishes immediate Fit and magnified buffers. Full/one
        materialize their Fit proposal before native refinement as a comparator.
        """
        t = perf_counter()
        enc_id = self.encoder.calls
        passes = [self.decode(points)]
        stage = {}
        x, y, x1, y1 = viewport
        native_view = rgb[y:y1, x:x1]
        if mode == 'progressive' and not first:
            q = perf_counter()
            preview, preview_rule = _seed_component(self.restore(fast=True) > 0, points)
            stage['cheap_proxy_restore_component_ms'] = elapsed(q)
            q = perf_counter()
            fit_preview = paint(self.fit_rgb, u16(preview))
            stage['quick_fit_compose_ms'] = elapsed(q)
            stage['quick_fit_display_ready_ms'] = elapsed(t)
            q = perf_counter()
            cheap_native = crop_refine(rgb, preview.astype(np.float32), viewport, radius=0)
            stage['quick_crop_upsample_ms'] = elapsed(q)
            q = perf_counter()
            crop_preview = paint(native_view, cheap_native)
            stage['quick_crop_compose_ms'] = elapsed(q)
            stage['quick_crop_display_ready_ms'] = elapsed(t)
            assert fit_preview.shape == self.fit_rgb.shape and crop_preview.shape == native_view.shape
        else:
            preview, preview_rule = None, None
        q = perf_counter()
        logits = self.restore()
        restoration = elapsed(q)
        smart_ms = 0.0
        if mode != 'one' or first:
            q = perf_counter()
            additions = _smart_prompts(logits, points)
            smart_ms = elapsed(q)
            if additions:
                passes.append(self.decode(list(points) + additions))
                q = perf_counter()
                logits = self.restore()
                restoration += elapsed(q)
        q = perf_counter()
        proposal, final_rule = _seed_component(logits > 0, points)
        stage['guided_proxy_component_ms'] = elapsed(q)
        stage['guided_proxy_restore_ms'] = restoration
        stage['smart_prompts_ms'] = smart_ms
        stage['decode_onnx_total_ms'] = sum(p['onnx_ms'] for p in passes)
        if mode != 'progressive':
            q = perf_counter()
            final_fit = paint(self.fit_rgb, u16(proposal))
            stage['guided_fit_compose_ms'] = elapsed(q)
            stage['guided_fit_display_ready_ms'] = elapsed(t)
            assert final_fit.shape == self.fit_rgb.shape
        proposal_f32 = proposal.astype(np.float32)
        if mode == 'progressive':
            q = perf_counter()
            accepted = np.empty(rgb.shape[:2], dtype=np.uint16)
            near, rest = priority_tiles(rgb.shape[:2][::-1], viewport)
            fill_tiles(accepted, rgb, proposal_f32, near)
            stage['guided_crop_refine_ms'] = elapsed(q)
            stage['guided_crop_tiles'] = len(near)
            q = perf_counter()
            visible_frame = paint(native_view, accepted[y:y1, x:x1])
            stage['guided_crop_compose_ms'] = elapsed(q)
            stage['guided_crop_display_ready_ms'] = elapsed(t)
            assert visible_frame.shape == native_view.shape
            q = perf_counter()
            fill_tiles(accepted, rgb, proposal_f32, rest)
            stage['remaining_source_refine_ms'] = elapsed(q)
            stage['full_source_upsample_refine_ms'] = stage['guided_crop_refine_ms'] + stage['remaining_source_refine_ms']
        else:
            q = perf_counter()
            accepted = full_refine(rgb, proposal_f32)
            stage['full_source_upsample_refine_ms'] = elapsed(q)
        q = perf_counter()
        fit_h, fit_w = proposal.shape
        final_display = paint(self.fit_rgb, cv2.resize(accepted, (fit_w, fit_h), interpolation=cv2.INTER_AREA))
        stage['committed_fit_compose_ms'] = elapsed(q)
        stage['committed_display_ready_since_decode_start_ms'] = elapsed(t)
        if after_encode is not None:
            stage['warm_first_final_ms'] = elapsed(after_encode)
        assert final_display.shape == self.fit_rgb.shape
        if self.encoder.calls != enc_id:
            raise AssertionError('Click re-ran the encoder')
        return {'proxy': proposal, 'preview': preview, 'accepted': accepted,
                'timing': {**stage, 'passes': passes, 'encoder_calls_during_click': self.encoder.calls - enc_id,
                           'preview_component_rule': preview_rule, 'final_component_rule': final_rule}}
