"""Inputs that stay fixed while one SDR Match explores editable candidates."""
from __future__ import annotations

from contextvars import ContextVar
from functools import wraps
from hashlib import sha256
from threading import RLock
from time import perf_counter

import numpy as np

from .adjustments import (
    apply_adjustments, apply_fixed_source_adjustments,
    apply_sdr_output_exposure, apply_sdr_output_highlight_compression,
)
from .color_context import RenderColorContext
from .finishing import apply_geometry
from .local_adjustments import compile_geometry_fixed_mask, has_hue_mask, spatial_mask_signature
from .models import PreviewKind


class _MatchInputs:
    def __init__(self, source, sdr_reference, reference_white_nits, source_filter, timing):
        self.source = source
        self.sdr_reference = sdr_reference
        self.source_filter = source_filter
        self.timing = timing
        self.reference_geometry = {}
        self.color_context = RenderColorContext(reference_white_nits)
        self.fixed_sources = {}
        self.masks = {}
        self.lock = RLock()  # Parallel searches share these fills.

    def mask(self, expression, geometry):
        key = (geometry.model_dump_json(), spatial_mask_signature(expression))
        if key not in self.masks:
            value = compile_geometry_fixed_mask(self.source, expression, geometry, spatial_only=True)
            value.setflags(write=False)
            self.masks[key] = value
        return self.masks[key]

    def fixed_source(self, geometry, key):
        if key not in self.fixed_sources:
            started = perf_counter()
            fixed = apply_geometry(self.source, geometry)
            shape = fixed.shape[:2]
            if self.timing is not None:
                self.timing["source_geometry_ms"] = round((perf_counter() - started) * 1000, 3)
            if self.source_filter is not None:
                started = perf_counter()
                fixed = self.source_filter(fixed, False)
                if self.timing is not None:
                    self.timing["source_denoise_ms"] = round((perf_counter() - started) * 1000, 3)
            self.fixed_sources[key] = fixed, shape
        return self.fixed_sources[key]

    def prepared(self, adjustments, locals, kind):
        geometry = adjustments.shared.geometry
        key = geometry.model_dump_json()
        with self.lock:
            fixed, _shape = self.fixed_source(geometry, key)
            reference = None
            if kind == PreviewKind.SDR and adjustments.sdr.use_authored_base and self.sdr_reference is not None:
                if key not in self.reference_geometry:
                    self.reference_geometry[key] = apply_geometry(self.sdr_reference, geometry)
                reference = self.reference_geometry[key]
            # Hue masks select from the graded frame, so the local stack
            # evaluates them during the render, as apply_adjustments does.
            masks = {local.id: self.mask(local.mask, geometry) for local in locals
                     if local.enabled and local.opacity > 0.0 and not has_hue_mask(local.mask)}
        return fixed, reference, masks

    def render(self, adjustments, locals, source_pixel_scale, *, kind=PreviewKind.SDR, color_context=None,
               include_output_highlight_compression=True):
        fixed, reference, masks = self.prepared(adjustments, locals, kind)
        return apply_fixed_source_adjustments(
            fixed, adjustments, kind,
            include_output_highlight_compression=include_output_highlight_compression,
            fixed_sdr_reference=reference,
            include_grain=False, local_adjustments=locals,
            compiled_local_masks=masks, source_pixel_scale=source_pixel_scale,
            color_context=color_context or self.color_context,
        )


_INPUTS = ContextVar("sdr_match_inputs", default=None)


def reuse_match_render_inputs(function):
    @wraps(function)
    def scoped(source, *args, **kwargs):
        source = np.asarray(source, dtype=np.float32)
        token = _INPUTS.set(_MatchInputs(source, kwargs.get("sdr_reference"),
                                         kwargs.get("reference_white_nits", 203),
                                         kwargs.get("source_filter"), kwargs.get("timing")))
        try:
            return function(source, *args, **kwargs)
        finally:
            _INPUTS.reset(token)
    return scoped


def render_match_candidate(source, adjustments, locals, source_pixel_scale):
    inputs = _INPUTS.get()
    if inputs is not None and inputs.source is source:
        return inputs.render(adjustments, locals, source_pixel_scale)
    return apply_adjustments(source, adjustments, PreviewKind.SDR, include_grain=False,
                             local_adjustments=locals, source_pixel_scale=source_pixel_scale)


def render_match_target(source, adjustments, locals, source_pixel_scale, color_context):
    """Render the exact CPU HDR target using this fit's fixed inputs."""
    inputs = _INPUTS.get()
    if inputs is not None and inputs.source is source:
        return inputs.render(adjustments, locals, source_pixel_scale,
                             kind=PreviewKind.HDR, color_context=color_context)
    return apply_adjustments(source, adjustments, PreviewKind.HDR, include_grain=False,
                             local_adjustments=locals, source_pixel_scale=source_pixel_scale,
                             color_context=color_context)


def match_geometry_shape(source, geometry):
    inputs = _INPUTS.get()
    if inputs is not None and inputs.source is source:
        _fixed, shape = inputs.fixed_source(geometry, geometry.model_dump_json())
        return shape
    return apply_geometry(source, geometry).shape[:2]


def match_picture_signature(source, geometry, settled_hdr):
    """Identify the exact geometry-fixed, filtered input and settled HDR picture."""
    inputs = _INPUTS.get()
    if inputs is None or inputs.source is not source:
        return None
    fixed, _ = inputs.fixed_source(geometry, geometry.model_dump_json())

    def signature(pixels):
        return pixels.shape, pixels.dtype.str, sha256(np.ascontiguousarray(pixels)).digest()

    return signature(fixed), signature(settled_hdr)


def cpu_match_candidate_renderer(source, adjustments, locals, source_pixel_scale, *, timing=None):
    """Reuse one finished pre-exposure picture while only the SDR output tail changes.

    Scoped to one search: the source, geometry and locals never change. A new
    creative recipe replaces the single saved frame. Certification uses the
    ordinary renderer, independently of this search shortcut.
    """
    inputs = _INPUTS.get()
    if inputs is None or inputs.source is not source:
        return lambda: render_match_candidate(source, adjustments, locals, source_pixel_scale)
    if timing is None:
        timing = inputs.timing
    key = frame = None
    exclude = {"output_exposure", "highlight_section_enabled"}
    exclude.update(name for name in type(adjustments.sdr).model_fields if name.startswith("highlight_compression_"))

    def render():
        nonlocal key, frame
        sdr = adjustments.sdr
        signature = sdr.model_dump_json(exclude=exclude)
        if signature != key:
            unexposed = adjustments.model_copy(update={"sdr": sdr.model_copy(update={"output_exposure": 0.0})})
            frame = inputs.render(unexposed, locals, source_pixel_scale, include_output_highlight_compression=False)
            key = signature
            if timing is not None:
                timing["cpu_creative_passes"] = timing.get("cpu_creative_passes", 0) + 1
        exposed = apply_sdr_output_exposure(frame, sdr.output_exposure)
        return apply_sdr_output_highlight_compression(exposed, adjustments)

    return render


def match_spatial_mask(source, expression, geometry):
    inputs = _INPUTS.get()
    if inputs is not None and inputs.source is source:
        return inputs.mask(expression, geometry)
    return compile_geometry_fixed_mask(source, expression, geometry, spatial_only=True)
