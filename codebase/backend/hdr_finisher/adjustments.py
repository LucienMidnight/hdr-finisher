from __future__ import annotations

from .export_timing import timed as _timed_stage
from .cpu_budget import CpuExecutor
from dataclasses import dataclass, replace
from typing import Callable

import numpy as np

from .color import (
    acescg_to_linear_bt2020,
    acescg_to_linear_srgb,
    linear_bt2020_to_acescg,
    linear_srgb_to_acescg,
    rgb_primaries_adjustment_matrix,
)
from .color_context import RenderColorContext, nits_to_scene_linear, scene_linear_to_nits
from .finishing import apply_geometry
from .models import AdjustmentState, LocalAdjustment, PreviewKind
from .detail import apply_detail
from .global_clarity import global_clarity_field
from . import film_grain
from .film_stock import controlled_film_stock, measured_push_stock, render_film_stock, render_film_stock_with_grey, stock_parameters
from .sdr_gamut import compress_to_srgb_gamut
from .tone import apply_tone, reference_grey
from .pixel_rows import PIXEL_ROWS, render_rows, row_slices


TONE_EQUALIZER_MIN_EV = -6
TONE_EQUALIZER_MAX_EV = 6
TONE_EQUALIZER_MAX_ADJUSTMENT_EV = 2.0
_TONE_EQUALIZER_MIN_TARGET_STEP = np.float32(1e-3)
SDR_DISPLAY_REFERENCE_WHITE = np.float32(100.0 / 203.0)
SDR_SCENE_MIDDLE_GRAY = np.float32(0.18)
SDR_SCENE_TO_DISPLAY_SCALE = np.float32(SDR_DISPLAY_REFERENCE_WHITE / SDR_SCENE_MIDDLE_GRAY)
# Stops of brightest-channel compression over which SDR Smooth color rolloff
# moves from per-channel mapping to its hue-keeping form. Shared with WGSL.
SDR_ROLLOFF_HUE_KEEP_START_STOPS = 0.5
SDR_ROLLOFF_HUE_KEEP_FULL_STOPS = 2.0
# Luminance weights of each lane's delivery primaries, used by the AgX-style
# Attenuate colour handling. Mirrored as literals in WGSL.
BT2020_LUMA_WEIGHTS = np.array([0.2627, 0.6780, 0.0593], dtype=np.float32)
REC709_LUMA_WEIGHTS = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
FILM_GRAIN_GATE_DIMENSIONS_MM: dict[str, tuple[float, float]] = {
    "65mm": (52.63, 23.01),
    "35mm": (36.0, 24.0),
    "super35": (24.89, 18.66),
    "super16": (12.52, 7.41),
    "16mm": (10.26, 7.49),
    "super8": (5.79, 4.01),
}
FILM_SPATIAL_REFERENCE_DIAGONAL_MM = float(np.hypot(36.0, 24.0))
# Grain renders in row chunks on a few threads; NumPy releases the GIL for
# the heavy array work, and each chunk is exact on its own.
GRAIN_CHUNK_ROWS = 128
# Export renders Film Grain in smaller chunks on several workers (same bytes).
EXPORT_GRAIN_CHUNK_ROWS = 32
# Peak scratch of one Film Grain chunk, bytes per pixel: 370 MB for a
# 128 x 7206 colour-negative chunk on the MacBook Neo (November 22).
GRAIN_SCRATCH_BYTES_PER_PIXEL = 400
MAX_GRAIN_SCRATCH_BYTES = 192 * 1024 * 1024
# HDR reference white (scene 0.18) onto SDR's (100 of 203 nits), for grain
# development; mirrored in the shader.
GRAIN_DEVELOP_HDR_SCALE = np.float32((100.0 / 203.0) / 0.18)
# Encoded SDR signal at which every grain has developed. Measured 2026-09-26
# on a 0.003-3.0 scene gradient: 0.45 leaves 0.0005 stops RMS of grain
# difference between HDR and SDR (the first grain left 0.0004); 1.0 left 0.011.
GRAIN_DEVELOP_FULL = 0.45


@dataclass(frozen=True)
class FrameWindow:
    """Where a rendered region sits in the whole output frame.

    A strip is not a small picture. A vignette is placed against the frame and
    grain is a fixed field over it, so both have to ask where they are in the
    frame rather than where they are in the region they happen to be rendered
    in. Without this a strip would draw its own small vignette and restart the
    grain field at its own first row.

    ``None`` everywhere on the ordinary whole-frame path, where the region is
    the frame and the offsets are zero.
    """

    left: int
    top: int
    width: int
    height: int

    @staticmethod
    def resolve(window: "FrameWindow | None", region: np.ndarray) -> tuple[int, int, int, int]:
        """This region's origin and the frame's size.

        With no window the region is the frame: the origin is zero and the
        frame is whatever was handed in, which is what the whole-frame path
        has always computed.
        """
        if window is None:
            height, width = region.shape[:2]
            return 0, 0, int(width), int(height)
        return int(window.left), int(window.top), int(window.width), int(window.height)


@dataclass(frozen=True)
class HighlightAnchor:
    """Whole-frame reductions the highlight stages cannot measure from a strip.

    Peak Fit fits its shoulder to the brightest pixel in the *image*, and
    ``_clip_to_output_target`` chooses between two branches that differ once a
    delivery channel is negative. A strip that measured either for itself would
    get its own shoulder and its own branch, so the bounded CPU path measures
    them once over the whole frame and injects them here.

    Every field is ``None`` on the ordinary whole-frame path, which keeps
    measuring exactly as before.
    """

    hdr_source_peak_nits: float | None = None
    hdr_clip_transport_max: float | None = None
    hdr_output_transport_max: float | None = None
    sdr_peak: float | None = None


def apply_adjustments(
    image: np.ndarray,
    adjustments: AdjustmentState,
    kind: PreviewKind,
    sdr_reference_image: np.ndarray | None = None,
    *,
    include_grain: bool = True,
    include_output_highlight_compression: bool = True,
    local_adjustments: list[LocalAdjustment] | None = None,
    compiled_local_masks: dict[str, np.ndarray] | None = None,
    color_context: RenderColorContext | None = None,
    source_pixel_scale: float = 1.0,
    highlight_anchor: HighlightAnchor | None = None,
    apply_output_clamp: bool = True,
    source_filter: Callable[[np.ndarray, bool], np.ndarray] | None = None,
    bloom_map: np.ndarray | None = None,
    hsl_map: tuple[np.ndarray, ...] | None = None,
    clarity_field: np.ndarray | None = None,
) -> np.ndarray:
    color_context = color_context or RenderColorContext()
    geometry = adjustments.shared.geometry
    if clarity_field is None:
        clarity_field = global_clarity_field(image, sdr_reference_image, adjustments, kind, geometry_fixed=False)
    fixed_reference = (
        apply_geometry(sdr_reference_image, geometry)
        if kind == PreviewKind.SDR
        and sdr_reference_image is not None
        and adjustments.sdr.use_authored_base
        else None
    )
    filters_reference = fixed_reference is not None and not adjustments.sdr.linked_to_hdr
    if (source_filter is not None and not filters_reference
            and getattr(source_filter, "resolved", lambda: False)()):
        # A shared export source already holds the filtered, geometry-fixed
        # pixels; warping this frame again would only be thrown away.
        fixed_source = source_filter(None, False)
        source_filter = None
    else:
        fixed_source = apply_geometry(image, geometry)
    if local_adjustments and compiled_local_masks is None:
        from .local_adjustments import compile_geometry_fixed_mask, has_hue_mask

        # Hue masks select from this frame's HSL stage input, so the local
        # stack evaluates them during the render (``_local_hue_stage``).
        compiled_local_masks = {
            local.id: compile_geometry_fixed_mask(image, local.mask, geometry, spatial_only=True)
            for local in local_adjustments
            if local.enabled and local.opacity > 0.0 and not has_hue_mask(local.mask)
        }
    if source_filter is not None:
        if filters_reference:
            fixed_reference = source_filter(fixed_reference, True)
        else:
            fixed_source = source_filter(fixed_source, False)
    return apply_fixed_source_adjustments(
        fixed_source,
        adjustments,
        kind,
        fixed_sdr_reference=fixed_reference,
        include_grain=include_grain,
        include_output_highlight_compression=include_output_highlight_compression,
        local_adjustments=local_adjustments,
        compiled_local_masks=compiled_local_masks,
        color_context=color_context,
        source_pixel_scale=source_pixel_scale,
        highlight_anchor=highlight_anchor,
        apply_output_clamp=apply_output_clamp,
        bloom_map=bloom_map, hsl_map=hsl_map, clarity_field=clarity_field,
    )


@_timed_stage("tone_colour")
def apply_fixed_source_adjustments(
    fixed_source: np.ndarray,
    adjustments: AdjustmentState,
    kind: PreviewKind,
    *,
    fixed_sdr_reference: np.ndarray | None = None,
    include_grain: bool = True,
    include_output_highlight_compression: bool = True,
    local_adjustments: list[LocalAdjustment] | None = None,
    compiled_local_masks: dict[str, np.ndarray] | None = None,
    color_context: RenderColorContext | None = None,
    source_pixel_scale: float = 1.0,
    highlight_anchor: HighlightAnchor | None = None,
    apply_output_clamp: bool = True,
    frame_window: FrameWindow | None = None,
    selection_origin: tuple[int, int] = (0, 0),
    bloom_map: np.ndarray | None = None,
    hsl_map: tuple[np.ndarray, ...] | None = None,
    clarity_field: np.ndarray | None = None,
) -> np.ndarray:
    """Grade an already geometry-fixed frame, or one bounded region of one.

    ``apply_adjustments`` is this function preceded by the geometry stage. The
    bounded CPU path extracts its own post-geometry region and enters here, so
    it must not pay for, or re-apply, a whole-frame geometry pass.
    """
    color_context = color_context or RenderColorContext()
    from .hsl_sampling import capturing
    if hsl_map is not None and frame_window is not None:
        selection_origin = (frame_window.left, frame_window.top)
    if capturing():
        # The stage tap stops before either finishing operation.
        resolved_bloom = None
    else:
        from .hsl_selection import build_frame_maps
        if clarity_field is None and frame_window is None:
            clarity_field = global_clarity_field(fixed_source, fixed_sdr_reference, adjustments, kind)
        if hsl_map is None and frame_window is None:
            hsl_map = build_frame_maps(fixed_source, fixed_sdr_reference, adjustments, kind,
                                       color_context, source_pixel_scale)
        resolved_bloom = _resolve_bloom_map(
            fixed_source, fixed_sdr_reference, adjustments, kind,
            local_adjustments, compiled_local_masks, color_context, source_pixel_scale, bloom_map, hsl_map,
        )
    if kind == PreviewKind.HDR:
        return _apply_hdr_adjustments(
            fixed_source,
            adjustments,
            include_grain,
            include_output_highlight_compression=include_output_highlight_compression,
            local_adjustments=local_adjustments,
            fixed_source=fixed_source,
            compiled_local_masks=compiled_local_masks,
            color_context=color_context,
            source_pixel_scale=source_pixel_scale,
            highlight_anchor=highlight_anchor,
            apply_output_clamp=apply_output_clamp,
            frame_window=frame_window,
            selection_origin=selection_origin,
            bloom_map=resolved_bloom, hsl_map=hsl_map, clarity_field=clarity_field,
        )
    if adjustments.sdr.linked_to_hdr:
        # HDR creatives, source-anchored locals and Film run once; never apply
        # the independent SDR creative/local stack on top of this scene frame.
        common = _apply_hdr_adjustments(
            fixed_source, adjustments, include_grain,
            include_output_highlight_compression=False, apply_output_clamp=False,
            local_adjustments=local_adjustments, fixed_source=fixed_source,
            compiled_local_masks=compiled_local_masks, color_context=color_context,
            source_pixel_scale=source_pixel_scale, frame_window=frame_window,
            selection_origin=selection_origin, bloom_map=resolved_bloom, hsl_map=hsl_map, clarity_field=clarity_field,
        )
        result = acescg_to_linear_srgb(common) * SDR_SCENE_TO_DISPLAY_SCALE
        result = apply_sdr_output_exposure(result, adjustments.sdr.output_exposure, out=result)
        if include_output_highlight_compression:
            return apply_sdr_output_highlight_compression(result, adjustments, anchor=highlight_anchor)
        return result.astype(np.float32, copy=False)
    if fixed_sdr_reference is not None:
        return _apply_sdr_adjustments_to_reference(
            fixed_sdr_reference,
            adjustments,
            include_grain,
            include_output_highlight_compression=include_output_highlight_compression,
            local_adjustments=local_adjustments,
            fixed_source=fixed_source,
            compiled_local_masks=compiled_local_masks,
            source_pixel_scale=source_pixel_scale,
            highlight_anchor=highlight_anchor,
            frame_window=frame_window,
            selection_origin=selection_origin,
            bloom_map=resolved_bloom, hsl_map=hsl_map, clarity_field=clarity_field,
        )
    return _apply_sdr_adjustments(
        fixed_source,
        adjustments,
        include_grain,
        include_output_highlight_compression=include_output_highlight_compression,
        local_adjustments=local_adjustments,
        fixed_source=fixed_source,
        compiled_local_masks=compiled_local_masks,
        source_pixel_scale=source_pixel_scale,
        highlight_anchor=highlight_anchor,
        frame_window=frame_window,
        selection_origin=selection_origin,
        bloom_map=resolved_bloom, hsl_map=hsl_map, clarity_field=clarity_field,
    )


def _film_diagnostic_map_active(branch: object) -> bool:
    look = branch.film_look
    if not (branch.film_look_section_enabled and float(look.look_strength) > 0.0):
        return False
    return bool((look.halation_enabled and look.halation_view_map) or (look.grain_enabled and look.grain_view_map))


def _resolve_bloom_map(
    fixed_source: np.ndarray,
    fixed_sdr_reference: np.ndarray | None,
    adjustments: AdjustmentState,
    kind: PreviewKind,
    local_adjustments: list[LocalAdjustment] | None,
    compiled_local_masks: dict[str, np.ndarray] | None,
    color_context: RenderColorContext,
    source_pixel_scale: float,
    bloom_map: np.ndarray | None,
    hsl_map: tuple[np.ndarray, ...] | None,
) -> np.ndarray | None:
    from .bloom import (
        BLOOM_SOURCE_LONG_EDGE, bloom_is_active, bloom_prefix_adjustments,
        build_bloom_map, downsample_local_masks,
    )
    from .preview import downsample_image

    lane = PreviewKind.HDR if kind == PreviewKind.HDR or adjustments.sdr.linked_to_hdr else PreviewKind.SDR
    branch = getattr(adjustments, lane.value)
    if not bloom_is_active(branch) or _film_diagnostic_map_active(branch):
        return None
    if bloom_map is not None:
        return bloom_map
    small_source = downsample_image(fixed_source, BLOOM_SOURCE_LONG_EDGE)
    small_h, small_w = small_source.shape[:2]
    src_h, src_w = fixed_source.shape[:2]
    small_ref = (
        downsample_image(fixed_sdr_reference, BLOOM_SOURCE_LONG_EDGE)
        if fixed_sdr_reference is not None and lane == PreviewKind.SDR else None
    )
    small_scale = min(1.0, (max(small_w, small_h) / max(1, max(src_w, src_h))) * source_pixel_scale)
    small_masks = downsample_local_masks(compiled_local_masks, small_w, small_h)
    prefix = bloom_prefix_adjustments(adjustments, lane)
    pre_bloom = apply_fixed_source_adjustments(
        small_source,
        prefix,
        lane,
        fixed_sdr_reference=small_ref,
        include_grain=False,
        include_output_highlight_compression=False,
        local_adjustments=local_adjustments,
        compiled_local_masks=small_masks,
        color_context=color_context,
        source_pixel_scale=small_scale,
        apply_output_clamp=False,
        hsl_map=hsl_map,
    )
    return build_bloom_map(pre_bloom, branch.bloom, lane)


def _apply_hdr_adjustments(
    image: np.ndarray,
    adjustments: AdjustmentState,
    include_grain: bool = True,
    *,
    include_output_highlight_compression: bool = True,
    local_adjustments: list[LocalAdjustment] | None = None,
    fixed_source: np.ndarray | None = None,
    compiled_local_masks: dict[str, np.ndarray] | None = None,
    color_context: RenderColorContext | None = None,
    source_pixel_scale: float = 1.0,
    highlight_anchor: HighlightAnchor | None = None,
    apply_output_clamp: bool = True,
    frame_window: FrameWindow | None = None,
    selection_origin: tuple[int, int] = (0, 0),
    bloom_map: np.ndarray | None = None,
    hsl_map: tuple[np.ndarray, ...] | None = None,
    clarity_field: np.ndarray | None = None,
) -> np.ndarray:
    color_context = color_context or RenderColorContext()
    hdr = adjustments.hdr
    result = _hdr_before_black_and_white(image.astype(np.float32, copy=False), adjustments)
    if hdr.black_and_white_section_enabled:
        result = _apply_black_and_white(
            result,
            hdr.black_and_white,
            guide=_black_and_white_guide(image, hdr.black_and_white, _hdr_before_black_and_white, adjustments),
        )
    if hdr.tone_equalizer_section_enabled:
        result = _apply_hdr_tone_equalizer(result, hdr)
    if hdr.tone_section_enabled:
        result = apply_tone(result, hdr, True, color_context.hdr_reference_white_nits)
    from .hsl_sampling import tap
    tap(result, PreviewKind.HDR)
    hue_stage = _local_hue_stage(result, local_adjustments, PreviewKind.HDR, source_pixel_scale)
    if hdr.hsl_section_enabled:
        from .hsl import apply_stage
        result = apply_stage(result, [c.recipe for c in hdr.hsl.channels], PreviewKind.HDR,
                             selection_origin=selection_origin,
                             selection_map=hsl_map, frame_shape=(frame_window.height, frame_window.width) if frame_window else None)
    if hdr.curves_section_enabled:
        result = _apply_curves(result, adjustments, PreviewKind.HDR)
    if hdr.color_grading_section_enabled:
        result = _apply_color_grading(result, hdr.color_grading, PreviewKind.HDR)
    if hdr.detail_section_enabled:
        result = apply_detail(result, hdr.detail, PreviewKind.HDR, source_pixel_scale=source_pixel_scale,
                              clarity_field=clarity_field, frame_window=frame_window)
    if local_adjustments:
        from .hue_mask import stage
        from .local_adjustments import apply_local_stack

        with stage(hue_stage):
            result = apply_local_stack(
                result,
                image if fixed_source is None else fixed_source,
                local_adjustments,
                PreviewKind.HDR,
                adjustments.shared.geometry,
                compiled_masks=compiled_local_masks,
                source_pixel_scale=source_pixel_scale,
                reference_white_nits=color_context.hdr_reference_white_nits,
                target_peak_nits=hdr.highlight_compression_target_nits,
            )
    if hdr.film_look_section_enabled or _structure_is_active(hdr):
        result = _apply_film_look(result, adjustments, PreviewKind.HDR, include_grain=include_grain, frame_window=frame_window, source_pixel_scale=source_pixel_scale)
    if bloom_map is not None and hdr.bloom_section_enabled and hdr.bloom.amount > 0.0 and not _film_diagnostic_map_active(hdr):
        from .bloom import apply_bloom
        result = apply_bloom(result, bloom_map, hdr.bloom, PreviewKind.HDR, frame_window=frame_window)
    if hdr.vignette_section_enabled:
        result = _apply_vignette(result, hdr.vignette, PreviewKind.HDR, frame_window=frame_window)
    if include_output_highlight_compression:
        result = apply_hdr_output_highlight_compression(
            result, adjustments, color_context=color_context, anchor=highlight_anchor
        )
    if not apply_output_clamp:
        # The bounded strip path retains this exact value and runs the output
        # stage over it afterwards. Clamping here would feed the shoulder a
        # different picture than the whole-frame path gives it.
        return result
    return np.clip(result, 0.0, None)


def _local_hue_stage(result, local_adjustments, kind, source_pixel_scale):
    """The shared selection prepared from this frame's HSL stage input, when a
    local's mask has a hue leaf; Local hue masks select from it like Global HSL."""
    from .local_adjustments import has_hue_mask
    if not any(local.enabled and local.opacity > 0.0 and has_hue_mask(local.mask)
               for local in (local_adjustments or [])):
        return None
    from .hue_mask import prepare_stage_input
    return prepare_stage_input(result, kind, source_pixel_scale)


@_timed_stage("highlight_compression")
def apply_hdr_output_highlight_compression(
    image: np.ndarray,
    adjustments: AdjustmentState,
    *,
    color_context: RenderColorContext | None = None,
    anchor: HighlightAnchor | None = None,
) -> np.ndarray:
    """Apply the HDR output limiter after all creative and finishing operations.

    The shoulder shapes the picture and the ceiling guarantees the delivery
    spec. Anchoring the shoulder on a measured peak alone cannot promise the
    target, because a single ringing or grain sample sits far above the picture
    the shoulder was fitted to.
    """
    hdr = adjustments.hdr
    if not hdr.highlight_section_enabled:
        return image
    color_context = color_context or RenderColorContext()
    compressed = compress_hdr_output_highlights(
        image, adjustments, color_context=color_context, anchor=anchor
    )
    return clip_hdr_output_target(compressed, adjustments, color_context=color_context, anchor=anchor)


def compress_hdr_output_highlights(
    image: np.ndarray,
    adjustments: AdjustmentState,
    *,
    color_context: RenderColorContext | None = None,
    anchor: HighlightAnchor | None = None,
    source_peak_nits: float | None = None,
) -> np.ndarray:
    """The shoulder half of the HDR output stage, without the delivery ceiling.

    Exposed separately because the ceiling measures the *compressed* frame,
    so a bounded path has to reduce between the two halves.
    """
    hdr = adjustments.hdr
    color_context = color_context or RenderColorContext()
    if source_peak_nits is None:
        source_peak_nits = anchor.hdr_source_peak_nits if anchor is not None else None
    if source_peak_nits is None and hdr.highlight_compression_mode != "peak_fit":
        source_peak_nits = hdr.highlight_compression_source_peak_nits
    if source_peak_nits is None:
        source_peak_nits = _tone_adjusted_source_peak_nits(
            image, hdr, tone_enabled=False, color_context=color_context
        )
    return _compress_scene_highlights(
        image,
        hdr.highlight_compression_start_nits,
        hdr.highlight_compression_target_nits,
        hdr.highlight_compression_softness,
        mode=hdr.highlight_compression_mode,
        source_peak_nits=source_peak_nits,
        peak_detail=hdr.highlight_compression_peak_detail,
        bias=hdr.highlight_compression_bias,
        color_handling=hdr.highlight_compression_color_handling,
        reference_white_nits=color_context.hdr_reference_white_nits,
        clip_transport_max=anchor.hdr_clip_transport_max if anchor is not None else None,
        attenuation=hdr.highlight_compression_attenuation,
    )


def clip_hdr_output_target(
    image: np.ndarray,
    adjustments: AdjustmentState,
    *,
    color_context: RenderColorContext | None = None,
    anchor: HighlightAnchor | None = None,
) -> np.ndarray:
    """The delivery-ceiling half of the HDR output stage."""
    color_context = color_context or RenderColorContext()
    clipped = _clip_to_output_target(
        image,
        adjustments.hdr.highlight_compression_target_nits,
        color_context.hdr_reference_white_nits,
        transport_max=anchor.hdr_output_transport_max if anchor is not None else None,
    )
    return _enforce_exact_hdr_output_target(clipped, adjustments.hdr.highlight_compression_target_nits,
        color_context.hdr_reference_white_nits)


def hdr_output_transport_signal(image: np.ndarray) -> np.ndarray:
    """The BT.2020 delivery signal ``clip_hdr_output_target`` takes its maximum of."""
    return acescg_to_linear_bt2020(image)


def _clip_to_output_target(
    image: np.ndarray,
    target_nits: float,
    reference_white_nits: int,
    *,
    transport_max: float | None = None,
) -> np.ndarray:
    """Bound every delivery channel at the authored output target.

    Clipping happens in the delivery primaries so the selected target is also a
    hard per-channel ceiling in the encoded BT.2020 HDR signal.
    """
    target = np.float32(nits_to_scene_linear(max(target_nits, 1.0), reference_white_nits))
    transport = acescg_to_linear_bt2020(image)
    # The two branches are not interchangeable once a delivery channel is
    # negative, so a strip has to use the whole frame's maximum, not its own.
    measured_max = float(np.max(transport)) if transport_max is None else float(transport_max)
    if measured_max <= float(target):
        return np.clip(image, 0.0, None).astype(np.float32, copy=False)
    np.clip(transport, np.float32(0.0), target, out=transport)
    return np.clip(linear_bt2020_to_acescg(transport), 0.0, None).astype(np.float32, copy=False)


def hdr_output_peak_nits(image: np.ndarray, reference_white_nits: int) -> np.ndarray:
    """Brightest BT.2020 channel per pixel, using the exact delivery-ceiling math."""
    transport = hdr_output_transport_signal(image)
    # Exactly three channels. Two elementwise maxima avoid the general
    # short-axis reduction overhead on every pixel without changing the
    # matrix, nits conversion, or exact result used by either caller.
    peak = np.maximum(transport[..., 0], transport[..., 1])
    np.maximum(peak, transport[..., 2], out=peak)
    return scene_linear_to_nits(peak, reference_white_nits)


def _enforce_exact_hdr_output_target(image: np.ndarray, target_nits: float, reference_white_nits: int) -> np.ndarray:
    # A float32 target and the delivery-primary round trip can each round up.
    # Recheck the finished value in nits, changing only overshooting pixels;
    # all already-compliant images retain their exact previous bytes.
    peak = hdr_output_peak_nits(image, reference_white_nits)
    over = peak.astype(np.float64) > float(target_nits)
    if not np.any(over):
        return image
    image = image.copy()
    active = image[over]
    active_peak = peak[over]
    while np.any(active_peak.astype(np.float64) > float(target_nits)):
        gain = np.minimum(np.float32(1.0), (float(target_nits) / active_peak.astype(np.float64)).astype(np.float32))
        gain = np.nextafter(gain, np.float32(0.0))
        active *= gain[:, None]
        active_peak = hdr_output_peak_nits(active, reference_white_nits)
    image[over] = active
    return image


def _hdr_before_black_and_white(image: np.ndarray, adjustments: AdjustmentState) -> np.ndarray:
    """HDR Tone and Color: every stage before Black & White. All pointwise."""
    hdr = adjustments.hdr
    if hdr.tone_section_enabled:
        image = render_rows(image, lambda part, _: _hdr_prefix_rows(part, adjustments), preserve_order=True)
    return _apply_hdr_color(image, hdr, owned=hdr.tone_section_enabled) if hdr.color_section_enabled else image


def _hdr_prefix_rows(image, adjustments):
    return _apply_luminance_section_controls(_apply_hdr_base_adjustments(image, adjustments),
        adjustments.hdr, PreviewKind.HDR, apply_primaries=False, apply_contrast=True)


def _apply_hdr_color(image: np.ndarray, hdr, kind: PreviewKind = PreviewKind.HDR, *, owned=False) -> np.ndarray:
    """Keep the primaries multiply whole-frame: BLAS tile shapes can change rounding."""
    if _color_settings_are_neutral(hdr):
        return image
    result = _apply_white_balance(image, hdr.white_balance_kelvin, hdr.tint,
                                  out=image if owned and image.dtype == np.float32 else None)
    primary_matrix = rgb_primaries_adjustment_matrix(
        hdr.red_hue,
        hdr.red_purity,
        hdr.green_hue,
        hdr.green_purity,
        hdr.blue_hue,
        hdr.blue_purity,
        hdr.tint_hue,
        hdr.tint_purity,
    )
    result = np.einsum("...c,dc->...d", result, primary_matrix, optimize=True).astype(np.float32, copy=False)
    if not (hdr.saturation or hdr.vibrance or hdr.highlight_desaturation or hdr.shadow_desaturation):
        return result
    for rows in row_slices(len(result)):
        part = _apply_saturation_vibrance(result[rows], hdr.saturation, hdr.vibrance)
        result[rows] = _apply_color_desaturation(part, hdr, kind)
    return result


def _color_settings_are_neutral(settings: object) -> bool:
    return int(getattr(settings, "white_balance_kelvin", 6500)) == 6500 and all(
        float(getattr(settings, field, 0.0)) == 0.0
        for field in (
            "tint",
            "saturation",
            "vibrance",
            "highlight_desaturation",
            "shadow_desaturation",
            "red_hue",
            "red_purity",
            "green_hue",
            "green_purity",
            "blue_hue",
            "blue_purity",
            "tint_hue",
            "tint_purity",
        )
    )


def _apply_color_desaturation(image, settings, kind=PreviewKind.HDR):
    """COLOR-DESAT-01: neutral-axis mixing retains AP1 luminance and extrema."""
    high = settings.highlight_desaturation / 100.0
    low = settings.shadow_desaturation / 100.0
    if high == 0.0 and low == 0.0:
        return image
    y = _acescg_luma(image)
    white = 0.18 if kind == PreviewKind.HDR else 1.0
    start = settings.highlight_desaturation_start * white
    end = start * 4.0
    if kind == PreviewKind.SDR:
        start = min(start, 0.99)
        end = 1.0
    shadow = settings.shadow_desaturation_start * white
    amount = np.clip(high * _smoothstep(start, end, y)
                     + low * (1.0 - _smoothstep(shadow / 4.0, shadow, y)), 0.0, 1.0)
    return (image + (y[..., None] - image) * amount[..., None]).astype(np.float32)


def _apply_saturation_vibrance(image: np.ndarray, saturation: float, vibrance: float) -> np.ndarray:
    if saturation == 0 and vibrance == 0:
        return image
    luma = _acescg_luma(image)[..., None]
    chroma = image - luma
    maximum = np.max(image, axis=-1, keepdims=True)
    minimum = np.min(image, axis=-1, keepdims=True)
    denominator = np.maximum.reduce((np.abs(maximum), np.abs(minimum), np.abs(luma), np.full_like(luma, 1e-6)))
    relative_chroma = np.clip((maximum - minimum) / denominator, 0.0, 1.0)
    vibrance_weight = np.square(1.0 - relative_chroma)
    vibrance_factor = np.maximum(0.0, 1.0 + np.float32(vibrance) * vibrance_weight)
    saturation_factor = max(0.0, 1.0 + float(saturation))
    return (luma + chroma * vibrance_factor * np.float32(saturation_factor)).astype(np.float32)


# BW-01 Black & White. Hue and relative chroma are read in Oklab, whose cone
# response is reached from ACEScg in one matrix (Oklab's M1 after ACEScg to
# linear sRGB). Both are exposure-invariant, so HDR and SDR, dark and bright,
# see the same colour. The WebGPU shader carries the same constants.
BW_ACESCG_TO_LMS = np.array(
    [
        [0.6317629967, 0.3488996982, 0.0193373050],
        [0.2700628984, 0.6309344642, 0.0990026374],
        [0.0987429103, 0.1852327013, 0.7160243884],
    ],
    dtype=np.float32,
)
BW_LMS_TO_OKLAB = np.array(
    [
        [0.2104542553, 0.7936177850, -0.0040720468],
        [1.9779984951, -2.4285922050, 0.4505937099],
        [0.0259040371, 0.7827717662, -0.8086757660],
    ],
    dtype=np.float32,
)
# Oklab hue of #FF0000, #FF8000, #FFFF00, #00FF00, #00FFFF, #0000FF, #8000FF
# and #FF00FF, one per slider.
BW_HUE_CENTRES_DEG = (29.0, 53.0, 110.0, 143.0, 195.0, 264.0, 294.0, 328.0)
BW_SLIDERS = ("reds", "oranges", "yellows", "greens", "aquas", "blues", "purples", "magentas")
# A slider at +/-100 moves a fully coloured pixel this many stops.
BW_RESPONSE_STOPS = 2.0
# Relative chroma (C / L in Oklab) at which a colour takes its slider in full.
# Skin sits near 0.09 and a blue sky near 0.19; greys near 0.
BW_CHROMA_FULL = 0.12
# Added to Oklab L before dividing, so near-black noise, whose chroma is large
# only because L is tiny, is not pushed around by the sliders.
BW_LIGHTNESS_FLOOR = 0.05
# Oklab lightness over which the sliders fade in (scene-linear ~0.0017 to
# ~0.016, about 7 to 3.5 stops under mid grey). Hue in deep shadow is mostly
# colour noise, and giving each noise speckle its own slider multiplied it:
# 3.5x the plain conversion's noise at -7 stops without this, 1.0x with it.
BW_SHADOW_FADE = (0.12, 0.25)


def _bw_hue_response(hue_deg: np.ndarray, sliders: np.ndarray) -> np.ndarray:
    """Blend the two sliders either side of each hue with a smoothstep.

    The weights of the two neighbours always sum to one and never overshoot,
    so there is no step at a hue boundary and no value beyond a slider's own.
    """
    centres = np.array(BW_HUE_CENTRES_DEG + (BW_HUE_CENTRES_DEG[0] + 360.0,), dtype=np.float32)
    values = np.concatenate([sliders, sliders[:1]]).astype(np.float32)
    hue = np.where(hue_deg < centres[0], hue_deg + np.float32(360.0), hue_deg).astype(np.float32)
    index = np.clip(np.searchsorted(centres, hue, side="right") - 1, 0, len(BW_SLIDERS) - 1)
    t = (hue - centres[index]) / (centres[index + 1] - centres[index])
    t = t * t * (np.float32(3.0) - np.float32(2.0) * t)
    return (values[index] * (np.float32(1.0) - t) + values[index + 1] * t).astype(np.float32)


# Which colour a pixel takes its slider from is read from its neighbourhood:
# the mean of a 5x5 lattice of source pixels BW_GUIDE_STEP apart (a 9x9
# footprint), taken through the same pointwise stages as the pixel. Per-pixel
# hue in a noisy, strongly coloured area jumps between neighbouring sliders
# and turned colour noise into brightness noise: 3.6x Saturation -100's noise
# on a high-ISO frame with Oranges +100 beside Greens -53, 1.26x with this.
BW_GUIDE_STEP = 2
BW_GUIDE_TAPS = 2  # each side, so offsets -4, -2, 0, 2, 4
BW_GUIDE_REACH = BW_GUIDE_STEP * BW_GUIDE_TAPS


def black_and_white_needs_guide(bw: object) -> bool:
    return any(float(getattr(bw, name)) != 0.0 for name in BW_SLIDERS)


def _bw_lattice_mean(image: np.ndarray) -> np.ndarray:
    """Mean of the 5x5 lattice around each pixel, edges clamped (as the shader does)."""
    reach = BW_GUIDE_REACH
    padded = np.pad(image.astype(np.float32), ((reach, reach), (reach, reach), (0, 0)), mode="edge")
    height, width = image.shape[:2]
    offsets = range(0, 2 * reach + 1, BW_GUIDE_STEP)
    rows = sum(padded[offset:offset + height] for offset in offsets)
    total = sum(rows[:, offset:offset + width] for offset in offsets)
    return (total / np.float32(len(offsets) ** 2)).astype(np.float32)


def _black_and_white_guide(image: np.ndarray, bw: object, before, adjustments: AdjustmentState) -> np.ndarray | None:
    """The neighbourhood colour each pixel's slider is chosen from, or None when no slider is set."""
    if not black_and_white_needs_guide(bw):
        return None
    def render(part, rows):
        if rows.start is None:
            return _bw_lattice_mean(part)
        bottom = min(rows.stop, len(image))
        first = max(0, rows.start - BW_GUIDE_REACH)
        last = min(len(image), bottom + BW_GUIDE_REACH)
        return _bw_lattice_mean(image[first:last])[rows.start - first:bottom - first]

    return before(render_rows(image, render, preserve_order=True), adjustments)


def _apply_black_and_white(image: np.ndarray, bw: object, *, guide: np.ndarray | None = None) -> np.ndarray:
    """Monochrome from scene-linear ACEScg, with each colour's grey set by its slider.

    All sliders at 0 give ACEScg luminance, pixel for pixel what Saturation
    -100 gives. A slider scales a pixel's grey by up to BW_RESPONSE_STOPS,
    in proportion to how coloured it is, so neutrals never move. Hue, chroma
    and lightness are read from ``guide`` (the neighbourhood colour, see
    BW_GUIDE_STEP) when given, else from the pixel itself.
    """
    sliders = np.array([float(getattr(bw, name)) / 100.0 for name in BW_SLIDERS], dtype=np.float32)
    active = np.any(sliders != 0.0)
    return render_rows(image, lambda part, rows: _black_and_white_rows(
        part, sliders, active, None if guide is None else guide[rows]))


def _black_and_white_rows(image, sliders, active, guide):
    luma = _acescg_luma(image).astype(np.float32, copy=False)
    if active:
        colour = image if guide is None else guide
        lms = np.cbrt(colour.astype(np.float32, copy=False) @ BW_ACESCG_TO_LMS.T)
        lab = lms @ BW_LMS_TO_OKLAB.T
        lightness, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
        hue = np.degrees(np.arctan2(b, a)).astype(np.float32) % np.float32(360.0)
        relative_chroma = np.hypot(a, b) / (np.maximum(lightness, 0.0) + np.float32(BW_LIGHTNESS_FLOOR))
        weight = _smoothstep(0.0, BW_CHROMA_FULL, relative_chroma) * _smoothstep(
            BW_SHADOW_FADE[0], BW_SHADOW_FADE[1], lightness
        )
        stops = np.float32(BW_RESPONSE_STOPS) * weight * _bw_hue_response(hue, sliders)
        luma = (luma * np.exp2(stops)).astype(np.float32)
    return np.repeat(luma[..., None], 3, axis=-1)


def black_and_white_neutral_film_look(look: object) -> object:
    """Film Look with the colour it would add to a mono picture taken out.

    Halation's warm tint, grain's colour, the per-channel print response and
    the film stock's colour would tint a black & white picture; real B&W film
    has none of them. The film stock's tone is kept. The saved values are left
    as they are.
    """
    return look.model_copy(update={
        "halation_saturation": 0.0,
        "grain_chroma": 0.0,
        "stock_color": 0.0,
    })


def _apply_hdr_base_adjustments(image: np.ndarray, adjustments: AdjustmentState) -> np.ndarray:
    hdr = adjustments.hdr
    result = image.astype(np.float32, copy=True)
    result *= np.float32(2.0 ** hdr.exposure)
    return result


def _tone_adjusted_source_peak_nits(
    tone_adjusted_image: np.ndarray,
    hdr: object,
    *,
    tone_enabled: bool = True,
    color_context: RenderColorContext | None = None,
) -> float:
    """Measure the signal entering Peak Fit in its selected operating domain.

    Automatic peak modes must measure the already tone-adjusted pixels.  A
    scalar source peak cannot be transformed accurately for either channel-peak
    mode: HDR contrast is driven by ACEScg luminance, while those modes anchor
    their shoulders on the brightest ACEScg or BT.2020 channel. Saturated peak
    pixels therefore do not receive the gain predicted by treating their
    maximum channel as luma.

    Manual mode remains an authored source-domain estimate and is transformed
    with the legacy scalar calculation, since no corresponding source pixel is
    available for measurement.
    """
    context = color_context or RenderColorContext()
    measurement = str(getattr(hdr, "highlight_compression_peak_measurement", "maximum"))
    if measurement != "manual":
        signal = hdr_highlight_peak_signal(tone_adjusted_image, hdr)
        if signal is not None and signal.size:
            measured = float(np.quantile(signal, 0.9999)) if measurement == "robust" else float(np.max(signal))
            return hdr_peak_nits_from_measured(measured, context)

    peak = max(
        float(
            getattr(
                hdr,
                "highlight_compression_manual_peak_nits",
                getattr(hdr, "highlight_compression_source_peak_nits", 1000.0),
            )
        ),
        1.0,
    )
    if not tone_enabled:
        return peak
    peak_linear = float(nits_to_scene_linear(peak, context.hdr_reference_white_nits)) * (2.0 ** float(getattr(hdr, "exposure", 0.0)))
    contrast = float(getattr(hdr, "contrast", 0.0))
    if contrast != 0.0 and peak_linear > 1e-8:
        pivot = max(float(getattr(hdr, "contrast_pivot", 0.1845)), 1e-6)
        stops = np.log2(max(peak_linear, 1e-8) / pivot)
        peak_linear = pivot * float(np.exp2(np.clip(stops * (2.0 ** contrast), -32.0, 32.0)))
    return max(1.0, float(scene_linear_to_nits(peak_linear, context.hdr_reference_white_nits)))


def hdr_highlight_peak_signal(tone_adjusted_image: np.ndarray, hdr: object) -> np.ndarray | None:
    """Return the per-pixel signal Peak Fit reduces, or ``None`` for a manual peak.

    Shared so the bounded strip path reduces exactly the array the whole-frame
    path reduces, rather than a second copy of this selection that could drift.
    """
    measurement = str(getattr(hdr, "highlight_compression_peak_measurement", "maximum"))
    if getattr(hdr, "highlight_compression_mode", "peak_fit") != "peak_fit" or measurement == "manual":
        return None
    color_handling = str(getattr(hdr, "highlight_compression_color_handling", "smooth_rolloff"))
    if color_handling in ("smooth_rolloff", "agx_attenuate"):
        transport = acescg_to_linear_bt2020(tone_adjusted_image)
        signal = np.max(transport, axis=-1)
        np.maximum(signal, np.float32(0.0), out=signal)
        return signal
    if color_handling == "path_to_white":
        return np.max(np.clip(tone_adjusted_image, 0.0, None), axis=-1)
    return np.clip(_acescg_luma(tone_adjusted_image), 0.0, None)


def hdr_peak_nits_from_measured(measured: float, context: RenderColorContext) -> float:
    """Convert a reduced peak signal into the nits Peak Fit anchors on."""
    return max(1.0, float(scene_linear_to_nits(measured, context.hdr_reference_white_nits)))


@_timed_stage("highlight_compression")
def apply_sdr_output_highlight_compression(
    image: np.ndarray,
    adjustments: AdjustmentState,
    *,
    anchor: HighlightAnchor | None = None,
) -> np.ndarray:
    """Apply the SDR shoulder after finishing, then the unconditional gamut boundary."""
    result = image
    if adjustments.sdr.highlight_section_enabled:
        result = _compress_sdr_highlights(
            result, adjustments.sdr, peak_override=None if anchor is None else anchor.sdr_peak
        )
    return _compress_to_srgb_gamut(result)


def apply_sdr_output_exposure(pixels: np.ndarray, exposure: float, *, out=None) -> np.ndarray:
    """Gain in finished display-linear SDR, before measuring/compressing peaks."""
    if exposure == 0.0:
        return pixels
    return np.multiply(pixels, np.float32(2.0 ** exposure), out=out)


def _apply_sdr_adjustments(
    image: np.ndarray,
    adjustments: AdjustmentState,
    include_grain: bool = True,
    *,
    include_output_highlight_compression: bool = True,
    local_adjustments: list[LocalAdjustment] | None = None,
    fixed_source: np.ndarray | None = None,
    compiled_local_masks: dict[str, np.ndarray] | None = None,
    source_pixel_scale: float = 1.0,
    highlight_anchor: HighlightAnchor | None = None,
    frame_window: FrameWindow | None = None,
    selection_origin: tuple[int, int] = (0, 0),
    bloom_map: np.ndarray | None = None,
    hsl_map: tuple[np.ndarray, ...] | None = None,
    clarity_field: np.ndarray | None = None,
) -> np.ndarray:
    sdr = adjustments.sdr
    result = _sdr_pre_highlight(image, adjustments)
    return _apply_sdr_post_highlight_tail(
        result,
        image,
        adjustments,
        include_grain=include_grain,
        include_output_highlight_compression=include_output_highlight_compression,
        local_adjustments=local_adjustments,
        fixed_source=fixed_source,
        compiled_local_masks=compiled_local_masks,
        source_pixel_scale=source_pixel_scale,
        frame_window=frame_window,
        color_after_tone_controls=False,
        highlight_anchor=highlight_anchor,
        selection_origin=selection_origin,
        bloom_map=bloom_map, hsl_map=hsl_map, clarity_field=clarity_field,
    )


def _apply_sdr_color_stage(result: np.ndarray, adjustments: AdjustmentState) -> np.ndarray:
    """Color on the authored-reference path, after contrast.

    The generated path applies Color earlier, in scene-linear ACEScg inside
    ``_sdr_before_black_and_white``; the authored reference applies it here, in
    display-linear sRGB, and returns to that space after the grade.
    """
    if not _sdr_color_is_enabled(adjustments):
        return result
    return acescg_to_linear_srgb(_apply_hdr_color(linear_srgb_to_acescg(result), adjustments.sdr, PreviewKind.SDR, owned=True))


def _apply_sdr_post_highlight_tail(
    result: np.ndarray,
    image: np.ndarray,
    adjustments: AdjustmentState,
    *,
    include_grain: bool,
    include_output_highlight_compression: bool,
    local_adjustments: list[LocalAdjustment] | None,
    fixed_source: np.ndarray | None,
    compiled_local_masks: dict[str, np.ndarray] | None,
    source_pixel_scale: float,
    frame_window: FrameWindow | None,
    color_after_tone_controls: bool,
    highlight_anchor: HighlightAnchor | None = None,
    selection_origin: tuple[int, int] = (0, 0),
    bloom_map: np.ndarray | None = None,
    hsl_map: tuple[np.ndarray, ...] | None = None,
    clarity_field: np.ndarray | None = None,
) -> np.ndarray:
    """The shared display-linear SDR creative and final-output tail.

    Both SDR entry points share this tail so a stage or a fix lands once. The
    only branch difference inside it is where Color runs: the authored
    reference applies it here, between the tone controls and Primaries, while
    the generated path applies it in its scene-linear prefix.
    """
    sdr = adjustments.sdr
    if sdr.tone_equalizer_section_enabled:
        result = _apply_sdr_tone_equalizer(result, sdr)
    if sdr.tone_section_enabled:
        result = _apply_luminance_section_controls(
            result, sdr, PreviewKind.SDR, apply_primaries=False, apply_contrast=True
        )
    if color_after_tone_controls:
        result = _apply_sdr_color_stage(result, adjustments)
    if sdr.tone_section_enabled:
        result = apply_tone(result, sdr, False)
    from .hsl_sampling import tap
    tap(result, PreviewKind.SDR)
    hue_stage = _local_hue_stage(result, local_adjustments, PreviewKind.SDR, source_pixel_scale)
    if sdr.hsl_section_enabled:
        from .hsl import apply_stage
        result = apply_stage(result, [c.recipe for c in sdr.hsl.channels], PreviewKind.SDR,
                             selection_origin=selection_origin,
                             selection_map=hsl_map, frame_shape=(frame_window.height, frame_window.width) if frame_window else None)
    if sdr.curves_section_enabled:
        result = _apply_curves(result, adjustments, PreviewKind.SDR)
    if sdr.color_grading_section_enabled:
        result = _apply_color_grading(result, sdr.color_grading, PreviewKind.SDR)
    if sdr.detail_section_enabled:
        result = apply_detail(result, sdr.detail, PreviewKind.SDR, source_pixel_scale=source_pixel_scale,
                              clarity_field=clarity_field, frame_window=frame_window)
    if local_adjustments:
        from .hue_mask import stage
        from .local_adjustments import apply_local_stack

        with stage(hue_stage):
            result = apply_local_stack(
                result,
                image if fixed_source is None else fixed_source,
                local_adjustments,
                PreviewKind.SDR,
                adjustments.shared.geometry,
                compiled_masks=compiled_local_masks,
                source_pixel_scale=source_pixel_scale,
            )
    if sdr.film_look_section_enabled or _structure_is_active(sdr):
        result = _apply_film_look(result, adjustments, PreviewKind.SDR, include_grain=include_grain, frame_window=frame_window, source_pixel_scale=source_pixel_scale)
    if bloom_map is not None and sdr.bloom_section_enabled and sdr.bloom.amount > 0.0 and not _film_diagnostic_map_active(sdr):
        from .bloom import apply_bloom
        result = apply_bloom(result, bloom_map, sdr.bloom, PreviewKind.SDR, frame_window=frame_window)
    if sdr.vignette_section_enabled:
        result = _apply_vignette(result, sdr.vignette, PreviewKind.SDR, frame_window=frame_window)
    result = apply_sdr_output_exposure(result, sdr.output_exposure)
    if include_output_highlight_compression:
        return apply_sdr_output_highlight_compression(result, adjustments, anchor=highlight_anchor)
    # Delivery resizes/sharpens before applying the same final gamut boundary.
    return result.astype(np.float32, copy=False)


def _sdr_pre_highlight(image: np.ndarray, adjustments: AdjustmentState) -> np.ndarray:
    """Place the scene in display-linear sRGB, retaining uncompressed headroom.

    Tone, locals, Film Look and finishing follow this prefix. Peak Fit measures
    their finished result at the final output stage.
    """
    sdr = adjustments.sdr
    result = _sdr_before_black_and_white(image.astype(np.float32, copy=False), adjustments)
    if sdr.black_and_white_section_enabled:
        # Before the highlight stage measures the picture (BW-01).
        result = _apply_black_and_white(
            result,
            sdr.black_and_white,
            guide=_black_and_white_guide(image, sdr.black_and_white, _sdr_before_black_and_white, adjustments),
        )
    # Neutral SDR placement: scene 0.18 is the 100-nit diffuse-white anchor
    # on the normalized 203-nit SDR canvas. The explicit highlight stage is
    # solely responsible for fitting the remaining scene headroom.
    return render_rows(result, lambda part, _: acescg_to_linear_srgb(part * SDR_SCENE_TO_DISPLAY_SCALE))


def _sdr_before_black_and_white(image: np.ndarray, adjustments: AdjustmentState) -> np.ndarray:
    """SDR exposure, Blacks and Color in scene-linear ACEScg. All pointwise."""
    sdr = adjustments.sdr
    if sdr.tone_section_enabled:
        image = image * np.float32(2.0 ** sdr.exposure)
    return _apply_hdr_color(image, sdr, PreviewKind.SDR, owned=sdr.tone_section_enabled) if _sdr_color_is_enabled(adjustments) else image


def _sdr_reference_before_black_and_white(image: np.ndarray, adjustments: AdjustmentState) -> np.ndarray:
    """The authored-reference path up to Black & White, in display-linear sRGB."""
    sdr = adjustments.sdr
    result = image
    result = np.clip(result, 0.0, None)
    if sdr.tone_section_enabled:
        result *= np.float32(2.0 ** sdr.exposure)
    return result


def _sdr_reference_pre_highlight(image: np.ndarray, adjustments: AdjustmentState) -> np.ndarray:
    """The authored-SDR-base equivalent of ``_sdr_pre_highlight``."""
    sdr = adjustments.sdr
    result = _sdr_reference_before_black_and_white(image.astype(np.float32, copy=False), adjustments)
    if sdr.black_and_white_section_enabled:
        # On this path Color runs after the highlight stage, but B&W must come
        # before it, so the stage measures and shapes the grey picture (BW-01).
        guide = _black_and_white_guide(image, sdr.black_and_white, _sdr_reference_before_black_and_white, adjustments)
        result = render_rows(result, lambda part, rows: acescg_to_linear_srgb(_apply_black_and_white(
            linear_srgb_to_acescg(part), sdr.black_and_white,
            guide=None if guide is None else linear_srgb_to_acescg(guide[rows]))))
    return result


def sdr_highlight_stage_input(
    image: np.ndarray, adjustments: AdjustmentState, *, authored_reference: bool
) -> np.ndarray:
    """Render the finished pre-cap SDR picture for diagnostics/measurement."""
    render = _apply_sdr_adjustments_to_reference if authored_reference else _apply_sdr_adjustments
    return render(image, adjustments, include_output_highlight_compression=False)


def _apply_sdr_adjustments_to_reference(
    image: np.ndarray,
    adjustments: AdjustmentState,
    include_grain: bool = True,
    *,
    include_output_highlight_compression: bool = True,
    local_adjustments: list[LocalAdjustment] | None = None,
    fixed_source: np.ndarray | None = None,
    compiled_local_masks: dict[str, np.ndarray] | None = None,
    source_pixel_scale: float = 1.0,
    highlight_anchor: HighlightAnchor | None = None,
    frame_window: FrameWindow | None = None,
    selection_origin: tuple[int, int] = (0, 0),
    bloom_map: np.ndarray | None = None,
    hsl_map: tuple[np.ndarray, ...] | None = None,
    clarity_field: np.ndarray | None = None,
) -> np.ndarray:
    sdr = adjustments.sdr
    result = _sdr_reference_pre_highlight(image, adjustments)
    return _apply_sdr_post_highlight_tail(
        result,
        image,
        adjustments,
        include_grain=include_grain,
        include_output_highlight_compression=include_output_highlight_compression,
        local_adjustments=local_adjustments,
        fixed_source=fixed_source,
        compiled_local_masks=compiled_local_masks,
        source_pixel_scale=source_pixel_scale,
        frame_window=frame_window,
        color_after_tone_controls=True,
        highlight_anchor=highlight_anchor,
        selection_origin=selection_origin,
        bloom_map=bloom_map, hsl_map=hsl_map, clarity_field=clarity_field,
    )


def _sdr_color_is_enabled(adjustments: AdjustmentState) -> bool:
    if not adjustments.sdr.color_section_enabled:
        return False
    return not _color_settings_are_neutral(adjustments.sdr)


def _apply_white_balance(image: np.ndarray, kelvin: int, tint: float, *, out=None) -> np.ndarray:
    temperature_offset = (kelvin - 6500) / 6500.0
    red_gain = 1.0 + (temperature_offset * 0.15)
    blue_gain = 1.0 - (temperature_offset * 0.15)
    green_gain = 1.0 + (tint * 0.08)
    gains = np.array([red_gain, green_gain, blue_gain], dtype=np.float32)
    return np.multiply(image, gains.reshape((1, 1, 3)), out=out)


def _apply_luminance_section_controls(
    image: np.ndarray,
    branch_adjustments: object,
    kind: PreviewKind,
    *,
    apply_primaries: bool = True,
    apply_contrast: bool = True,
) -> np.ndarray:
    """Tone's contrast (``apply_contrast``) or its zones (``apply_primaries``),
    each at its own place in the pipeline."""
    if apply_primaries:
        image = apply_tone(image, branch_adjustments, kind == PreviewKind.HDR)
    contrast = float(getattr(branch_adjustments, "contrast", 0.0)) if apply_contrast else 0.0
    if contrast == 0.0:
        return image

    if kind == PreviewKind.HDR:
        return render_rows(image, lambda part, _: _apply_scene_luminance_controls(part, branch_adjustments))

    pivot = np.float32(np.clip(getattr(branch_adjustments, "contrast_pivot", 0.5), 0.0, 1.0))
    return render_rows(image, lambda part, _: _apply_sdr_contrast_rows(part, contrast, pivot))


def _apply_sdr_contrast_rows(image, contrast, pivot):
    # SDR contrast should feel perceptually uniform even though the pipeline
    # stores linear-light pixels. Work on an encoded luma signal, then scale
    # linear RGB together so the adjustment remains hue preserving.
    working = image.astype(np.float32, copy=True)
    linear_luma = np.maximum(_linear_luma(working), 0.0)
    luma = _srgb_encode(linear_luma, preserve_headroom=True)
    # A full slider unit is one half-stop of contrast slope. The previous
    # one-stop mapping was excessively strong for scene-linear sources.
    slope = np.float32(2.0 ** (contrast * 0.5))
    target_luma = (luma - pivot) * slope + pivot

    target_linear_luma = _srgb_decode(target_luma, preserve_headroom=True)
    luma_ratio = np.where(
        linear_luma > 1e-6,
        target_linear_luma / np.maximum(linear_luma, 1e-6),
        0.0,
    ).astype(np.float32)
    return np.where(
        linear_luma[..., None] > 1e-6,
        working * luma_ratio[..., None],
        target_linear_luma[..., None],
    )


def _apply_scene_luminance_controls(
    image: np.ndarray,
    branch_adjustments: object,
    *,
    apply_contrast: bool = True,
) -> np.ndarray:
    """Apply HDR contrast as a stop slope about the pivot, in scene-linear light."""
    result = image.astype(np.float32, copy=True)
    luma = _acescg_luma(result)
    positive_luma = np.clip(luma, 0.0, None)
    pivot = np.float32(max(float(getattr(branch_adjustments, "contrast_pivot", 0.1845)), 1e-6))
    stops = np.log2(np.maximum(positive_luma, 1e-8) / pivot)
    target_stops = stops.copy()

    contrast = float(getattr(branch_adjustments, "contrast", 0.0)) if apply_contrast else 0.0
    if contrast != 0.0:
        target_stops *= np.float32(2.0 ** contrast)


    target_luma = pivot * np.exp2(np.clip(target_stops, -32.0, 32.0))
    ratio = np.where(positive_luma > 1e-8, target_luma / np.maximum(positive_luma, 1e-8), 1.0).astype(np.float32)
    return np.where(positive_luma[..., None] > 1e-8, result * ratio[..., None], result)


def _apply_hdr_tone_equalizer(image: np.ndarray, hdr_adjustments: object) -> np.ndarray:
    """Apply fixed scene-referred EV-band exposure corrections without clipping HDR headroom."""
    return _apply_tone_equalizer(image, hdr_adjustments, _acescg_luma)


def _apply_sdr_tone_equalizer(image: np.ndarray, sdr_adjustments: object) -> np.ndarray:
    """Apply independent display-linear exposure bands to the SDR rendition."""
    return _apply_tone_equalizer(image, sdr_adjustments, _linear_luma)


def _apply_tone_equalizer(image, controls, luminance):
    node_ev, corrections = _tone_equalizer_nodes(controls)
    if not np.any(corrections):
        return image
    smoothing = float(getattr(controls, "tone_equalizer_smoothing", 0.5))
    return render_rows(image, lambda part, _: _tone_equalizer_rows(part, luminance, node_ev, corrections, smoothing))


def _tone_equalizer_rows(image, luminance, node_ev, corrections, smoothing):
    result = image.astype(np.float32, copy=False)
    luma = luminance(result)
    positive_luma = np.clip(luma, 0.0, None)
    input_ev = np.log2(np.maximum(positive_luma, 1e-8) / np.float32(0.18))
    target_ev = _sample_tone_equalizer_target_ev(
        input_ev,
        node_ev,
        corrections,
        smoothing,
    )
    target_luma = np.float32(0.18) * np.exp2(np.clip(target_ev, -32.0, 32.0))
    ratio = np.where(positive_luma > 1e-8, target_luma / np.maximum(positive_luma, 1e-8), 1.0).astype(np.float32)
    return np.where(positive_luma[..., None] > 1e-8, result * ratio[..., None], result)


def _tone_equalizer_nodes(hdr_adjustments: object) -> tuple[np.ndarray, np.ndarray]:
    nodes = getattr(hdr_adjustments, "tone_equalizer_nodes", [])
    if not 2 <= len(nodes) <= 16:
        positions = np.array([TONE_EQUALIZER_MIN_EV, TONE_EQUALIZER_MAX_EV], dtype=np.float32)
        return positions, np.zeros(2, dtype=np.float32)
    positions = np.asarray([float(getattr(node, "input_ev", 0.0)) for node in nodes], dtype=np.float32)
    corrections = np.asarray([float(getattr(node, "adjustment_ev", 0.0)) for node in nodes], dtype=np.float32)
    order = np.argsort(positions)
    positions = positions[order]
    corrections = np.clip(corrections[order], -TONE_EQUALIZER_MAX_ADJUSTMENT_EV, TONE_EQUALIZER_MAX_ADJUSTMENT_EV)
    positions[0] = np.float32(TONE_EQUALIZER_MIN_EV)
    positions[-1] = np.float32(TONE_EQUALIZER_MAX_EV)
    return positions, corrections


def _tone_equalizer_targets(node_ev: np.ndarray, corrections: np.ndarray) -> np.ndarray:
    targets = node_ev + corrections.astype(np.float32, copy=False)
    # API clients can bypass the graph's drag constraints. Keep their mappings
    # ordered as a final safety guard so tonal values never reverse.
    for index in range(1, targets.size):
        targets[index] = max(targets[index], targets[index - 1] + _TONE_EQUALIZER_MIN_TARGET_STEP)
    return targets


def _sample_tone_equalizer_target_ev(
    input_ev: np.ndarray,
    node_ev: np.ndarray,
    corrections: np.ndarray,
    smoothing: float,
) -> np.ndarray:
    targets = _tone_equalizer_targets(node_ev, corrections)
    clipped_ev = np.clip(input_ev, TONE_EQUALIZER_MIN_EV, TONE_EQUALIZER_MAX_EV)
    segment = np.clip(np.searchsorted(node_ev, clipped_ev, side="right") - 1, 0, len(node_ev) - 2)
    widths = np.maximum(np.diff(node_ev), np.float32(1e-4))
    local = (clipped_ev - node_ev[segment]) / widths[segment]

    deltas = np.diff(targets) / widths
    slopes = np.empty_like(targets)
    slopes[0] = deltas[0]
    slopes[-1] = deltas[-1]
    for index in range(1, targets.size - 1):
        previous = deltas[index - 1]
        following = deltas[index]
        slopes[index] = (
            np.float32(0.0)
            if previous <= 0.0 or following <= 0.0
            else np.float32(2.0) * previous * following / (previous + following)
        )

    y0 = targets[segment]
    y1 = targets[segment + 1]
    segment_width = widths[segment]
    m0 = slopes[segment] * segment_width
    m1 = slopes[segment + 1] * segment_width
    local2 = local * local
    local3 = local2 * local
    cubic = (
        ((np.float32(2.0) * local3) - (np.float32(3.0) * local2) + np.float32(1.0)) * y0
        + (local3 - (np.float32(2.0) * local2) + local) * m0
        + ((-np.float32(2.0) * local3) + (np.float32(3.0) * local2)) * y1
        + (local3 - local2) * m1
    )
    linear = y0 + (y1 - y0) * local
    amount = np.float32(np.clip(smoothing, 0.0, 1.0))
    mapped = linear * (np.float32(1.0) - amount) + cubic * amount

    # Outside the editable range, continue the nearest band's exposure offset.
    lower_correction = targets[0] - node_ev[0]
    upper_correction = targets[-1] - node_ev[-1]
    mapped = np.where(input_ev < TONE_EQUALIZER_MIN_EV, input_ev + lower_correction, mapped)
    mapped = np.where(input_ev > TONE_EQUALIZER_MAX_EV, input_ev + upper_correction, mapped)
    return mapped.astype(np.float32, copy=False)



def sdr_highlight_peak_signal(display_linear: np.ndarray, sdr: object) -> np.ndarray | None:
    """Return the per-pixel signal SDR Peak Fit reduces, or ``None`` when it does not measure.

    ``display_linear`` is the picture as it reaches the highlight stage. Shared
    with ``_compress_sdr_highlights`` so the bounded strip path reduces exactly
    the array the whole-frame path reduces.
    """
    if str(getattr(sdr, "highlight_compression_mode", "peak_fit")) != "peak_fit":
        return None
    if str(getattr(sdr, "highlight_compression_peak_measurement", "maximum")) == "manual":
        return None
    color_handling = str(getattr(sdr, "highlight_compression_color_handling", "smooth_rolloff"))
    if color_handling in ("smooth_rolloff", "path_to_white", "agx_attenuate"):
        return np.max(np.clip(display_linear, 0.0, None), axis=-1)
    return np.clip(_linear_luma(display_linear), 0.0, None)


@dataclass(frozen=True)
class _PeakFitParameters:
    """The stop-domain shoulder numbers both highlight lanes fit."""

    effective_start: np.float32
    effective_start_stop: float
    stop_span: float
    source_span: float
    normalized_start_slope: float
    normalized_end_slope: float
    curve_bias: float


def _peak_fit_parameters(
    start_stop: float,
    target_stop: float,
    peak_stop: float,
    detail: float,
    curve_bias: float,
) -> _PeakFitParameters:
    """Compute the Peak Fit shoulder's shared stop-domain parameters.

    Both lanes build their shoulder from these numbers, so a fix to the
    effective start, the spans, or the endpoint slopes reaches HDR and SDR
    together. ``detail`` and ``curve_bias`` arrive already clamped because the
    lanes keep their own scalar types; each lane's evaluation form stays local
    to preserve its exact rounding.
    """
    required_ratio = min(
        max((1.0 / (1.0 + curve_bias) + detail / (1.0 - curve_bias)) / 3.0, 0.001),
        0.95,
    )
    requested_ratio = (target_stop - start_stop) / max(peak_stop - start_stop, 1e-6)
    effective_start_stop = start_stop
    if requested_ratio < required_ratio:
        effective_start_stop = (target_stop - required_ratio * peak_stop) / (1.0 - required_ratio)
    stop_span = target_stop - effective_start_stop
    source_span = max(peak_stop - effective_start_stop, 1e-6)
    return _PeakFitParameters(
        effective_start=np.float32(2.0 ** effective_start_stop),
        effective_start_stop=effective_start_stop,
        stop_span=stop_span,
        source_span=source_span,
        normalized_start_slope=source_span / max(stop_span * (1.0 + curve_bias), 1e-6),
        normalized_end_slope=detail * source_span / max(stop_span * (1.0 - curve_bias), 1e-6),
        curve_bias=curve_bias,
    )


def _peak_fit_activation(peak_stop: float, target_stop: float) -> np.float32:
    """Fade Peak Fit continuously from identity over the first quarter stop."""
    position = np.float32(min(max((peak_stop - target_stop) / 0.25, 0.0), 1.0))
    return position * position * (np.float32(3.0) - np.float32(2.0) * position)


def _peak_fit_progress(signal: np.ndarray, params: _PeakFitParameters) -> tuple[np.ndarray, np.ndarray]:
    """The shoulder's 0..1 position and biased blend weight for a signal."""
    input_stop = np.log2(np.maximum(signal, params.effective_start))
    u = np.clip((input_stop - params.effective_start_stop) / params.source_span, 0.0, 1.0)
    w = np.clip(u + params.curve_bias * u * (1.0 - u), 0.0, 1.0)
    return u, w


def _peak_fit_map(signal: np.ndarray, params: _PeakFitParameters) -> np.ndarray:
    """The Peak Fit shoulder for any signal; identity at or below the effective start."""
    _, w = _peak_fit_progress(signal, params)
    mapped_normalized = (
        w * (1.0 - w) * (1.0 - w) * params.normalized_start_slope
        + w * w * (3.0 - 2.0 * w)
        + w * w * (w - 1.0) * params.normalized_end_slope
    )
    mapped = np.exp2(params.effective_start_stop + params.stop_span * mapped_normalized)
    return np.where(signal > params.effective_start, mapped, signal).astype(np.float32, copy=False)


CONCAVE_END_SLOPE_MARGIN = 0.9


def _concave_shoulder(params: _PeakFitParameters, detail: float) -> _PeakFitParameters:
    """Keep a per-channel shoulder concave in stops: its slope only ever falls.

    Per-channel modes run each channel through the shoulder separately. If the
    slope rises again near the peak (high Highlight Detail), a bright channel
    on that steep end gains on a dimmer one still in the flat middle, so the
    hue turns back on itself: orange, magenta, orange bands around the sun
    (Steve, October 22, 2026). A cubic Hermite from 0 to 1 is concave when
    3 - 2*m0 <= m1 <= (3 - m0) / 2; Detail picks a point in that range (with a
    small margin off the top), so 0% is the flattest top and 100% the most
    contrast that still keeps hue moving one way.
    """
    m0 = float(params.normalized_start_slope)
    low = max(0.0, 3.0 - 2.0 * m0)
    high = max(low, CONCAVE_END_SLOPE_MARGIN * (3.0 - m0) / 2.0)
    detail = min(max(float(detail), 0.0), 1.0)
    return replace(params, normalized_end_slope=low + detail * (high - low))


def _agx_attenuate(
    working: np.ndarray,
    luminance_weights: np.ndarray,
    attenuation_percent: float,
    params: _PeakFitParameters,
    compression_span_stops: float,
) -> np.ndarray:
    """AgX-style highlight attenuation (prototype, October 2026).

    Mix each channel part of the way toward the pixel's luminance (the
    "inset"), run the Peak Fit shoulder on each channel there, then undo the
    mix ("outset") only where the pixel was barely compressed. Channels then
    approach the shoulder together, so bright colours fade gradually toward
    white instead of stepping through hue bands, while uncompressed pixels
    come back exactly as they were.

    ``working`` is linear RGB in the lane's delivery primaries and
    ``compression_span_stops`` is the measured peak's distance above target.
    """
    # Up to 90%: the restore divides by (1 - inset).
    inset = np.float32(min(max(float(attenuation_percent) / 100.0, 0.0), 0.9))
    weights = luminance_weights.astype(np.float32)
    luma = np.einsum("...c,c->...", working, weights)[..., None]
    mixed = working * (np.float32(1.0) - inset) + inset * luma
    # Keep the brightest channel where it was, so the measured peak still
    # lands exactly on target; the restore below divides this gain back out.
    working_peak = np.max(working, axis=-1, keepdims=True)
    gain = np.where(
        working_peak > 0.0,
        working_peak / np.maximum(np.max(mixed, axis=-1, keepdims=True), np.float32(1e-12)),
        np.float32(1.0),
    ).astype(np.float32)
    mixed *= gain
    mapped = np.empty_like(mixed)
    for channel in range(3):
        mapped[..., channel] = _peak_fit_map(mixed[..., channel], params)
    mixed_peak = np.maximum(np.max(mixed, axis=-1), np.float32(1e-12))
    mapped_peak = np.maximum(np.max(mapped, axis=-1), np.float32(1e-12))
    compression = np.log2(mixed_peak / mapped_peak)
    restore = np.float32(1.0) - _smoothstep(0.0, max(float(compression_span_stops), 1e-6), compression)
    if inset > 0.0:
        mapped_luma = np.einsum("...c,c->...", mapped, weights)[..., None]
        outset = (mapped - inset * mapped_luma) / ((np.float32(1.0) - inset) * gain)
        mapped = mapped + restore[..., None] * (outset - mapped)
    return mapped.astype(np.float32, copy=False)


def _peak_fit_ratio_application(
    result: np.ndarray, compression_signal: np.ndarray, target_signal: np.ndarray, active: np.ndarray
) -> np.ndarray:
    """Apply the shoulder's mapped signal back onto the RGB result."""
    ratio = np.where(
        compression_signal > 1e-8,
        target_signal / np.maximum(compression_signal, 1e-8),
        1.0,
    ).astype(np.float32)
    return np.where(active, result * ratio[..., None], result)


def _peak_fit_group_channels(
    mapped: np.ndarray, neutral: np.ndarray, progress: np.ndarray, active: np.ndarray
) -> np.ndarray:
    """Converge grouped channels toward the neutral shoulder end.

    ``progress`` is the shoulder's 0..1 position; the smoothstep keeps the
    colour blend continuous at both ends of the fit.
    """
    blend = progress * progress * (np.float32(3.0) - np.float32(2.0) * progress)
    return np.where(
        active,
        neutral + (mapped - neutral) * (np.float32(1.0) - blend[..., None]),
        mapped,
    )


def _soft_ceiling_exponent(softness: float) -> np.float32:
    """The generalized soft ceiling's power, from the Softness control."""
    clamped = min(max(float(softness), 0.0), 100.0)
    return np.float32(2.0 ** (5.0 * (1.0 - clamped / 100.0)))


def _soft_ceiling_curve(normalized: np.ndarray, exponent: np.float32) -> np.ndarray:
    """The generalized soft-ceiling response for the normalized excess.

    A generalized soft ceiling preserves unit slope at the start and approaches
    the selected target without clipping. Higher softness makes the shoulder
    engage earlier; lower values keep more contrast until close to the target.
    """
    compressed_normalized = np.zeros_like(normalized, dtype=np.float32)
    lower = (normalized > 0.0) & (normalized <= 1.0)
    upper = normalized > 1.0
    with np.errstate(over="ignore", under="ignore", invalid="ignore"):
        compressed_normalized[lower] = normalized[lower] / np.power(
            1.0 + np.power(normalized[lower], exponent), 1.0 / exponent
        )
        compressed_normalized[upper] = 1.0 / np.power(
            1.0 + np.power(1.0 / normalized[upper], exponent), 1.0 / exponent
        )
    return compressed_normalized


def _soft_ceiling_activation(softness: float) -> np.float32:
    """How much of the ceiling curve engages, as a smoothstep of Softness."""
    activation = np.float32(min(max(float(softness) / 10.0, 0.0), 1.0))
    return activation * activation * (np.float32(3.0) - np.float32(2.0) * activation)


def _fixed_cap(image: np.ndarray, start: float, target: float) -> np.ndarray:
    """Fixed linear-light knee, C1 join, non-expanding common RGB gain.

    C(x) = k + (P-k) * (1-exp(-(x-k)/(P-k))) above k; identity below.
    The positive maximum channel is the signal; signed channels share its gain.
    """
    result = np.asarray(image, dtype=np.float32)
    knee = np.float32(start)
    ceiling = np.float32(target)
    span = ceiling - knee
    signal = np.maximum(np.max(result, axis=-1), np.float32(0.0))
    delta = np.maximum(signal - knee, np.float32(0.0))
    mapped = np.minimum(knee - span * np.expm1(-delta / span), ceiling)
    gain = np.ones_like(signal)
    np.divide(mapped, signal, out=gain, where=signal > knee)
    return (result * gain[..., None]).astype(np.float32, copy=False)


def _compress_sdr_highlights(
    image: np.ndarray, sdr: object, *, peak_override: float | None = None
) -> np.ndarray:
    """Fit display-linear sRGB highlights into the normalized SDR canvas.

    Peak Fit uses the same stop-domain Hermite shoulder as HDR, but its target
    is fixed at display white (1.0) and Smooth Color Rolloff operates directly
    on the SDR delivery primaries. This prevents saturated channel crossings
    from turning into abrupt magenta/green highlight boundaries.
    """
    mode = str(getattr(sdr, "highlight_compression_mode", "peak_fit"))
    softness = float(getattr(sdr, "highlight_compression_softness", 0.0))
    if mode == "soft_ceiling" and softness <= 0.0:
        return image

    result = image.astype(np.float32, copy=True)
    start = np.float32(np.clip(float(getattr(sdr, "highlight_compression_start_percent", 50.0)) / 100.0, 0.01, 0.99))
    target = np.float32(1.0)
    if mode == "fixed_cap":
        return _fixed_cap(result, start, target)
    if mode == "clip":
        return np.clip(result, 0.0, target).astype(np.float32, copy=False)
    if mode == "peak_fit":
        color_handling = str(getattr(sdr, "highlight_compression_color_handling", "smooth_rolloff"))
        smooth_rolloff = color_handling == "smooth_rolloff"
        grouped_channels = color_handling == "path_to_white"
        attenuate = color_handling == "agx_attenuate"
        measurement = str(getattr(sdr, "highlight_compression_peak_measurement", "maximum"))
        if measurement == "manual":
            peak = np.float32(
                max(float(getattr(sdr, "highlight_compression_manual_peak_percent", 100.0)) / 100.0, 0.01)
            )
            if bool(getattr(sdr, "tone_section_enabled", True)):
                peak *= np.float32(2.0 ** float(getattr(sdr, "exposure", 0.0)))
            if not getattr(sdr, "linked_to_hdr", False):
                peak *= np.float32(2.0 ** float(getattr(sdr, "output_exposure", 0.0)))
        elif peak_override is not None:
            peak = np.float32(peak_override)
        else:
            measured_signal = sdr_highlight_peak_signal(result, sdr)
            if measured_signal is not None and measured_signal.size:
                peak = np.float32(
                    np.quantile(measured_signal, 0.9999)
                    if measurement == "robust"
                    else np.max(measured_signal)
                )
            else:
                peak = np.float32(
                    max(float(getattr(sdr, "highlight_compression_source_peak_percent", 100.0)) / 100.0, 0.01)
                )
        if peak <= target:
            return image

        start_stop = float(np.log2(start))
        target_stop = 0.0
        peak_stop = float(np.log2(peak))
        detail = np.clip(float(getattr(sdr, "highlight_compression_peak_detail", 35.0)) / 100.0, 0.0, 1.0)
        curve_bias = np.clip(float(getattr(sdr, "highlight_compression_bias", 0.0)) / 100.0, -1.0, 1.0) * 0.6
        params = _peak_fit_parameters(start_stop, target_stop, peak_stop, detail, curve_bias)
        # Per-channel modes keep hue moving one way near the peak (Steve,
        # October 22, 2026): Attenuate with a concave shoulder throughout,
        # Smooth color rolloff with concave ratios under its own brightness.
        concave = _concave_shoulder(params, float(detail))
        if attenuate:
            params = concave

        def map_signal(signal: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
            u, w = _peak_fit_progress(signal, params)
            mapped_normalized = w * (
                params.normalized_start_slope
                + w
                * (
                    -2.0 * params.normalized_start_slope
                    + 3.0
                    - params.normalized_end_slope
                    + w * (params.normalized_start_slope - 2.0 + params.normalized_end_slope)
                )
            )
            mapped = np.exp2(
                params.effective_start_stop + params.stop_span * mapped_normalized
            ).astype(np.float32)
            return np.where(signal > params.effective_start, mapped, signal), u

        if attenuate:
            compression_signal = np.max(np.clip(result, 0.0, None), axis=-1)
            mapped = _agx_attenuate(
                result,
                REC709_LUMA_WEIGHTS,
                float(getattr(sdr, "highlight_compression_attenuation", 20.0)),
                params,
                peak_stop - target_stop,
            )
            active = compression_signal[..., None] > params.effective_start
            return np.where(active, mapped, result).astype(np.float32, copy=False)

        if smooth_rolloff:
            # Each channel takes the shoulder alone. That leaves a small
            # secondary channel untouched while its primary shrinks, so once
            # the primary is compressed many-fold a saturated red has turned
            # magenta. As the brightest channel's compression grows, move to a
            # hue-keeping form: the middle channel holds its relative position
            # between the mapped brightest and weakest, and a below-zero
            # (outside-sRGB) channel shrinks with the brightest. Mild
            # compression stays purely per-channel, so channels under the
            # shoulder are untouched there and both lanes develop one grain.
            high = np.max(result, axis=-1, keepdims=True)
            active = high[..., 0] > params.effective_start
            if not np.any(active):
                return result
            full = result
            if not np.all(active):
                result = result[active]
                high = high[active]
            low = np.min(result, axis=-1, keepdims=True)
            safe_high = np.maximum(high, np.float32(1e-8))
            # Brightest channel on the shoulder as set; the others keep their
            # ratio to it as the concave shoulder sets it (no hue reversal).
            mapped_high, _ = map_signal(high)
            scale = mapped_high / _peak_fit_map(safe_high, concave)
            per_channel = np.where(result > 0.0, _peak_fit_map(result, concave) * scale, result)
            mapped_low = _peak_fit_map(low, concave) * scale
            mapped_low = np.where(low < 0.0, low * mapped_high / safe_high, mapped_low)
            position = (result - low) / np.maximum(high - low, np.float32(1e-8))
            hue_kept = np.clip(mapped_low + position * (mapped_high - mapped_low), mapped_low, mapped_high)
            compression_stops = np.log2(safe_high / np.maximum(mapped_high, np.float32(1e-8)))
            hue_weight = _smoothstep(
                SDR_ROLLOFF_HUE_KEEP_START_STOPS, SDR_ROLLOFF_HUE_KEEP_FULL_STOPS, compression_stops
            )
            mapped = per_channel + hue_weight * (hue_kept - per_channel)
            if full is result:
                return mapped.astype(np.float32, copy=False)
            full[active] = mapped
            return full

        compression_signal = (
            np.max(np.clip(result, 0.0, None), axis=-1)
            if grouped_channels else np.clip(_linear_luma(result), 0.0, None)
        )
        target_signal, progress = map_signal(compression_signal)
        active = compression_signal[..., None] > params.effective_start
        mapped = _peak_fit_ratio_application(result, compression_signal, target_signal, active)
        if grouped_channels:
            mapped = _peak_fit_group_channels(mapped, target_signal[..., None], progress, active)
        return mapped.astype(np.float32, copy=False)

    positive_luma = np.clip(_linear_luma(result), 0.0, None)
    span = target - start
    excess = np.maximum(positive_luma - start, 0.0)
    normalized = excess / span
    compressed_normalized = _soft_ceiling_curve(normalized, _soft_ceiling_exponent(softness))
    activation = _soft_ceiling_activation(softness)
    compressed_excess = excess + activation * (span * compressed_normalized - excess)
    target_luma = np.where(positive_luma > start, start + compressed_excess, positive_luma)
    ratio = np.where(positive_luma > 1e-8, target_luma / np.maximum(positive_luma, 1e-8), 1.0).astype(np.float32)
    return np.where(positive_luma[..., None] > start, result * ratio[..., None], result)


def _compress_scene_highlights(
    image: np.ndarray,
    start_nits: float = 400.0,
    target_nits: float = 1000.0,
    softness: float = 0.0,
    *,
    mode: str = "soft_ceiling",
    source_peak_nits: float = 1000.0,
    peak_detail: float = 35.0,
    bias: float = 0.0,
    color_handling: str = "smooth_rolloff",
    reference_white_nits: int = 203,
    clip_transport_max: float | None = None,
    attenuation: float = 20.0,
) -> np.ndarray:
    """Compress luminance above ``start_nits`` smoothly toward ``target_nits``."""
    if mode == "soft_ceiling" and softness <= 0.0:
        return image
    result = image.astype(np.float32, copy=False)
    if mode == "fixed_cap":
        start = nits_to_scene_linear(max(start_nits, 1.0), reference_white_nits)
        target = nits_to_scene_linear(max(target_nits, start_nits + 1.0), reference_white_nits)
        transport = acescg_to_linear_bt2020(result)
        capped = _fixed_cap(transport, start, target)
        # Apply its gain in ACEScg too: exact identity below knee, no round trip.
        signal = np.maximum(np.max(transport, axis=-1), np.float32(0.0))
        mapped = np.max(capped, axis=-1)
        gain = np.ones_like(signal)
        np.divide(mapped, signal, out=gain, where=signal > start)
        return (result * gain[..., None]).astype(np.float32, copy=False)
    luma = _acescg_luma(result)
    positive_luma = np.clip(luma, 0.0, None)
    if mode == "clip":
        return _clip_to_output_target(
            result, target_nits, reference_white_nits, transport_max=clip_transport_max
        )
    attenuate = mode == "peak_fit" and color_handling == "agx_attenuate"
    # Attenuate measures and qualifies on the same BT.2020 channel peak.
    smooth_rolloff = mode == "peak_fit" and color_handling == "smooth_rolloff" or attenuate
    grouped_channels = mode == "peak_fit" and color_handling == "path_to_white"
    transport = acescg_to_linear_bt2020(result) if smooth_rolloff else None
    compression_signal = (
        np.maximum(np.max(transport, axis=-1), np.float32(0.0))
        if smooth_rolloff
        else np.max(np.clip(result, 0.0, None), axis=-1)
        if grouped_channels
        else positive_luma
    )
    start = np.float32(nits_to_scene_linear(max(start_nits, 1.0), reference_white_nits))
    target = np.float32(nits_to_scene_linear(max(target_nits, start_nits + 1.0), reference_white_nits))
    if mode == "peak_fit":
        peak = np.float32(nits_to_scene_linear(max(source_peak_nits, target_nits), reference_white_nits))
        if peak <= target:
            return image
        start_stop = float(np.log2(start))
        target_stop = float(np.log2(target))
        peak_stop = float(np.log2(peak))
        peak_fit_activation = _peak_fit_activation(peak_stop, target_stop)
        detail = min(max(float(peak_detail) / 100.0, 0.0), 1.0)
        curve_bias = min(max(float(bias) / 100.0, -1.0), 1.0) * 0.6
        params = _peak_fit_parameters(start_stop, target_stop, peak_stop, detail, curve_bias)
        if attenuate:
            # Attenuate keeps its whole shoulder concave so hue never turns back.
            params = _concave_shoulder(params, detail)
            active = compression_signal[..., None] > params.effective_start
            mapped_transport = _agx_attenuate(
                transport, BT2020_LUMA_WEIGHTS, attenuation, params, peak_stop - target_stop
            )
            mapped_result = np.where(active, linear_bt2020_to_acescg(mapped_transport), result)
            return (result + peak_fit_activation * (mapped_result - result)).astype(np.float32, copy=False)
        if smooth_rolloff:
            # The brightest BT.2020 channel follows the Peak Fit shoulder as
            # set, so brightness, Highlight Detail and every grey are as
            # before. The other channels keep their ratio to it as a concave
            # shoulder would set it, so hue never turns back near the peak
            # (orange-magenta bands at high Detail, Steve, October 22, 2026).
            concave = _concave_shoulder(params, detail)
            brightest = np.maximum(compression_signal, np.float32(1e-12))
            scale = (_peak_fit_map(brightest, params) / _peak_fit_map(brightest, concave)).astype(np.float32)
            # One channel at a time keeps full-resolution temporaries few.
            for channel_index in range(3):
                channel = transport[..., channel_index]
                active = channel > 0.0
                if not np.any(active):
                    continue
                mapped = _peak_fit_map(channel, concave) * scale
                channel[active] = mapped[active]
            mapped_acescg = linear_bt2020_to_acescg(transport)
            mapped_result = np.where(
                compression_signal[..., None] > params.effective_start,
                mapped_acescg,
                result,
            )
            return (result + peak_fit_activation * (mapped_result - result)).astype(np.float32, copy=False)
        curve_input = compression_signal
        u, w = _peak_fit_progress(curve_input, params)
        h10 = w * (1.0 - w) * (1.0 - w)
        h01 = w * w * (3.0 - 2.0 * w)
        h11 = w * w * (w - 1.0)
        mapped_normalized = h10 * params.normalized_start_slope + h01 + h11 * params.normalized_end_slope
        mapped_stop = params.effective_start_stop + params.stop_span * mapped_normalized
        target_luma = np.where(
            curve_input > params.effective_start,
            np.exp2(mapped_stop).astype(np.float32),
            curve_input,
        )
        active = compression_signal[..., None] > params.effective_start
        mapped = _peak_fit_ratio_application(result, compression_signal, target_luma, active)
        if grouped_channels:
            # Qualify and anchor on the brightest RGB channel, then converge the
            # grouped channels toward white through the Peak Fit shoulder.
            mapped = _peak_fit_group_channels(mapped, target_luma[..., None], u, active)
        return (result + peak_fit_activation * (mapped - result)).astype(np.float32, copy=False)

    span = np.float32(target - start)
    excess = np.maximum(positive_luma - start, 0.0)
    normalized = excess / span
    compressed_normalized = _soft_ceiling_curve(normalized, _soft_ceiling_exponent(softness))
    compressed_normalized = np.where(compressed_normalized > 0.99999, 1.0, compressed_normalized)
    activation = _soft_ceiling_activation(softness)
    compressed_excess = (
        span * compressed_normalized
        if activation >= 1.0
        else excess + activation * (span * compressed_normalized - excess)
    )
    target_luma = np.where(positive_luma > start, start + compressed_excess, positive_luma)
    ratio = np.where(positive_luma > 1e-8, target_luma / np.maximum(positive_luma, 1e-8), 1.0).astype(np.float32)
    return np.where(positive_luma[..., None] > start, result * ratio[..., None], result)


def _compress_to_srgb_gamut(image: np.ndarray) -> np.ndarray:
    """Map out-of-gamut linear sRGB with the shared perceptual clipper."""
    return compress_to_srgb_gamut(image)


def _linear_luma(image: np.ndarray) -> np.ndarray:
    return 0.2126 * image[..., 0] + 0.7152 * image[..., 1] + 0.0722 * image[..., 2]


def _acescg_luma(image: np.ndarray) -> np.ndarray:
    return 0.2722287 * image[..., 0] + 0.6740818 * image[..., 1] + 0.0536895 * image[..., 2]


def _srgb_encode(value: np.ndarray, *, preserve_headroom: bool = False) -> np.ndarray:
    positive = np.clip(value.astype(np.float32, copy=False), 0.0, None if preserve_headroom else 1.0)
    return np.where(
        positive <= 0.0031308,
        positive * np.float32(12.92),
        np.float32(1.055) * np.power(positive, np.float32(1.0 / 2.4)) - np.float32(0.055),
    ).astype(np.float32)


def _srgb_decode(value: np.ndarray, *, preserve_headroom: bool = False) -> np.ndarray:
    encoded = np.clip(value.astype(np.float32, copy=False), 0.0, None if preserve_headroom else 1.0)
    return np.where(
        encoded <= 0.04045,
        encoded / np.float32(12.92),
        np.power((encoded + np.float32(0.055)) / np.float32(1.055), np.float32(2.4)),
    ).astype(np.float32)


def _smoothstep(edge0: float, edge1: float, value: np.ndarray) -> np.ndarray:
    t = np.clip((value - edge0) / max(edge1 - edge0, 1e-6), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def _apply_curves(image: np.ndarray, adjustments: AdjustmentState, kind: PreviewKind) -> np.ndarray:
    branch = adjustments.hdr if kind == PreviewKind.HDR else adjustments.sdr
    if not branch.curves_section_enabled:
        return image
    return _apply_curve_set(image, branch, kind)


def _apply_film_look(
    image: np.ndarray, adjustments: AdjustmentState, kind: PreviewKind, *, include_grain: bool = True,
    frame_window: FrameWindow | None = None, source_pixel_scale: float = 1.0,
) -> np.ndarray:
    """Lens -> scatter -> halation -> negative/grain -> print -> scan.

    Look Strength mixes the completed module once. Detail structure remains
    an independent finishing operation, followed by the caller's Bloom and Vignette.
    """
    branch = adjustments.hdr if kind == PreviewKind.HDR else adjustments.sdr
    look = branch.film_look
    if branch.black_and_white_section_enabled:
        look = black_and_white_neutral_film_look(look)
    strength = np.float32(look.look_strength / 100.0)
    halation_active = look.halation_enabled and (
        (look.halation_amount > 0.0 and look.halation_radius > 0.0) or look.halation_view_map
    )
    module_active = branch.film_look_section_enabled and strength > 0.0 and (
        _film_stock_is_active(look) or look.scan_sharpening > 0 or halation_active
        or look.film_resolution < 100.0
        or (include_grain and look.grain_enabled and (look.grain_amount > 0.0 or look.grain_view_map))
    )
    if not module_active and not _structure_is_active(branch):
        return image
    result = image.astype(np.float32, copy=False)
    if module_active:
        full = np.float32(1.0)
        if look.film_resolution < 100.0:
            result = _apply_film_resolution(result, look, full)
        if halation_active:
            result, halation_map = _apply_halation(result, look, kind, full, with_map=look.halation_view_map)
            if look.halation_view_map:
                return halation_map
        grain = include_grain and look.grain_enabled and look.grain_amount > 0.0
        if include_grain and look.grain_enabled and look.grain_view_map:
            return _apply_density_grain(result, look, kind, adjustments.shared.film_grain_seed,
                                        strength, view_map=True, frame_window=frame_window, preview_scale=source_pixel_scale)
        if _film_stock_is_active(look):
            if result is image:
                result = result.copy()
            if grain:
                stock_render = _film_stock_renderer(look, kind, full)
                if stock_render is not None:
                    result = np.ascontiguousarray(result, dtype=np.float32)
                    result = _apply_density_grain(
                        result, look, kind, adjustments.shared.film_grain_seed, full,
                        frame_window=frame_window, preview_scale=source_pixel_scale, density_delta=True,
                        stock_render=stock_render,
                    )
            else:
                result = _apply_film_stock(result, look, kind, full)
        elif grain:
            # Neutral's straight response preserves the existing density field.
            result = _apply_density_grain(result, look, kind, adjustments.shared.film_grain_seed,
                                         full, frame_window=frame_window, preview_scale=source_pixel_scale, clip_output=False)
        if look.scan_sharpening > 0:
            result = _apply_scan_sharpening(result, look.scan_sharpening / 100, source_pixel_scale)
        if image.dtype != np.float32:
            result = image + (result - image) * strength
        else:
            if result is image:
                result = result.copy()
            for top in range(0, len(result), PIXEL_ROWS):
                part = result[top:top + PIXEL_ROWS]
                source = image[top:top + PIXEL_ROWS]
                part[:] = source + (part - source) * strength
    if _structure_is_active(branch):
        result = _apply_image_structure(result, branch.detail, kind)
    # Keep SDR headroom through the strength mix; output gamut mapping runs last.
    return result.astype(np.float32, copy=False)


def _apply_color_grading(image: np.ndarray, grading: object, kind: PreviewKind) -> np.ndarray:
    """Keep the luminance reduction order on frames whose rows are interleaved."""
    wheels = (grading.shadows, grading.midtones, grading.highlights)
    if all(wheel.saturation == 0.0 and wheel.luminance_ev == 0.0 for wheel in wheels):
        return image
    if image.ndim == 3 and abs(image.strides[0]) < abs(image.strides[1]):
        return _color_grading_rows(image, grading, kind, wheels)
    return render_rows(image, lambda part, _: _color_grading_rows(part, grading, kind, wheels))


def _color_grading_rows(image, grading, kind, wheels):
    weights = np.array([0.2722287, 0.6740818, 0.0536895], dtype=np.float32) if kind == PreviewKind.HDR else np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    source_luma = np.maximum(_acescg_luma(image) if kind == PreviewKind.HDR else _linear_luma(image), 0.0)
    zone_signal = np.log2(np.maximum(source_luma, 1e-7) / np.float32(reference_grey(kind == PreviewKind.HDR)))
    balance = np.float32(-grading.balance / 50.0)
    width = np.float32(0.55 + 3.45 * grading.blending / 100.0)
    shadow = 1.0 - _smoothstep(float(-1.0 + balance - width * 0.5), float(-1.0 + balance + width * 0.5), zone_signal)
    highlight = _smoothstep(float(1.0 + balance - width * 0.5), float(1.0 + balance + width * 0.5), zone_signal)
    midtone = np.maximum(0.0, 1.0 - shadow - highlight)
    masks = np.stack((shadow, midtone, highlight), axis=-1).astype(np.float32)
    masks /= np.maximum(np.sum(masks, axis=-1, keepdims=True), 1e-6)

    tint = np.zeros_like(image, dtype=np.float32)
    luminance_ev = np.zeros_like(source_luma, dtype=np.float32)
    for index, wheel in enumerate(wheels):
        angle = np.deg2rad(np.float32(wheel.hue))
        vector = np.array(
            [np.cos(angle), np.cos(angle - 2.0 * np.pi / 3.0), np.cos(angle + 2.0 * np.pi / 3.0)],
            dtype=np.float32,
        )
        vector -= np.dot(vector, weights)
        vector /= max(float(np.max(np.abs(vector))), 1e-6)
        tint += masks[..., index, None] * vector * np.float32(wheel.saturation / 400.0)
        luminance_ev += masks[..., index] * np.float32(wheel.luminance_ev)
    tinted = image.astype(np.float32, copy=False) + tint * source_luma[..., None]
    tinted_luma = np.maximum(np.einsum("...c,c->...", tinted, weights, optimize=False), 1e-7)
    tinted *= np.where(source_luma > 1e-7, source_luma / tinted_luma, 1.0)[..., None]
    tinted *= np.exp2(luminance_ev)[..., None]
    # A wheel must never limit pixels, including those outside its range.
    active = np.array([w.saturation != 0.0 or w.luminance_ev != 0.0 for w in wheels])
    affected = np.any(masks[..., active] > 0.0, axis=-1)
    return np.where(affected[..., None], tinted, image).astype(np.float32)


@_timed_stage("vignette")
def _apply_vignette(
    image: np.ndarray,
    vignette: object,
    kind: PreviewKind,
    *,
    frame_window: FrameWindow | None = None,
) -> np.ndarray:
    if vignette.amount == 0.0:
        return image
    # `image` is the geometry-fixed frame produced by apply_geometry(), or one
    # region of it. Build the vignette in that output space so its center,
    # radius, and roundness follow the crop rather than the uncropped source
    # dimensions -- and, when this is a region, against the whole frame's size
    # at this region's place in it rather than against the region itself.
    region_height, region_width = image.shape[:2]
    left, top, width, height = FrameWindow.resolve(frame_window, image)
    scale = np.float32(max(1.0, 0.5 * min(width, height)))
    x = np.arange(left, left + region_width, dtype=np.float32)[None, :]
    dx = np.abs((x - np.float32(vignette.center_x * max(width - 1, 1))) / scale)
    # Horizontal and Vertical Scale stretch the shape about its center. 100%
    # divides by exactly one, so an unscaled vignette keeps its pixels.
    dx /= np.float32(vignette.scale_x / 100.0)
    roundness = float(vignette.roundness) / 100.0
    exponent = 2.0 + 6.0 * roundness if roundness >= 0.0 else 2.0 + roundness
    dx_power = np.power(dx, exponent)
    midpoint = np.float32(0.15 + 1.40 * vignette.midpoint / 100.0)
    feather_width = np.float32(0.02 + 0.98 * vignette.feather / 100.0)
    ev = np.float32(2.0 * vignette.amount / 100.0)

    def render(part, rows):
        first = top + (rows.start or 0)
        y = np.arange(first, first + len(part), dtype=np.float32)[:, None]
        dy = np.abs((y - np.float32(vignette.center_y * max(height - 1, 1))) / scale)
        dy /= np.float32(vignette.scale_y / 100.0)
        radius = np.power(dx_power + np.power(dy, exponent), 1.0 / exponent)
        mask = _smoothstep(float(midpoint), float(midpoint + feather_width), radius)
        if ev < 0.0 and vignette.highlight_protection > 0.0:
            luma = np.maximum(_film_luma(part, kind), 0.0)
            highlight = _smoothstep(0.55, 0.95, _film_encode_luma(luma, kind))
            mask *= 1.0 - highlight * np.float32(vignette.highlight_protection / 100.0)
        gain = np.exp2(ev * mask)
        return (part.astype(np.float32, copy=False) * gain[..., None]).astype(np.float32, copy=False)

    return render_rows(image, render)


def _film_luma(image: np.ndarray, kind: PreviewKind) -> np.ndarray:
    return _acescg_luma(image) if kind == PreviewKind.HDR else _linear_luma(image)


# Keep the historical film response independent of the editable Curves stage.
FILM_HDR_REFERENCE_WHITE = np.float32(0.18)
FILM_HDR_MAX_NITS = np.float32(10000.0)
FILM_HDR_STOP_SPAN = np.float32(np.log2(FILM_HDR_MAX_NITS / 100.0))
# Match the derivative of the highlight log branch at reference white. The old
# linear shadow branch was 4.6x flatter there, creating a visible kink whenever
# the default middle control point moved away from the identity line.
FILM_HDR_SHADOW_POWER = np.float32(np.log(FILM_HDR_MAX_NITS / 100.0))


def _film_hdr_encode_luma(image: np.ndarray) -> np.ndarray:
    value = image.astype(np.float32, copy=False)
    positive = np.maximum(value, 0.0)
    below_white = np.float32(0.5) * np.power(
        positive / FILM_HDR_REFERENCE_WHITE,
        np.float32(1.0) / FILM_HDR_SHADOW_POWER,
    )
    above_white = np.float32(0.5) + np.float32(0.5) * (
        np.log2(np.maximum(positive, FILM_HDR_REFERENCE_WHITE) / FILM_HDR_REFERENCE_WHITE)
        / FILM_HDR_STOP_SPAN
    )
    encoded = np.where(positive <= FILM_HDR_REFERENCE_WHITE, below_white, above_white)
    return np.where(value >= 0.0, encoded, value / (np.float32(2.0) * FILM_HDR_REFERENCE_WHITE))


def _film_hdr_decode_luma(image: np.ndarray) -> np.ndarray:
    value = image.astype(np.float32, copy=False)
    below_white = FILM_HDR_REFERENCE_WHITE * np.power(
        np.maximum(value * np.float32(2.0), 0.0),
        FILM_HDR_SHADOW_POWER,
    )
    above_white = FILM_HDR_REFERENCE_WHITE * np.exp2(
        (value - np.float32(0.5)) * np.float32(2.0) * FILM_HDR_STOP_SPAN
    )
    decoded = np.where(value <= np.float32(0.5), below_white, above_white)
    return np.where(value >= 0.0, decoded, value * np.float32(2.0) * FILM_HDR_REFERENCE_WHITE)


def _film_encode_luma(luma: np.ndarray, kind: PreviewKind) -> np.ndarray:
    if kind == PreviewKind.HDR:
        return _film_hdr_encode_luma(luma)
    return _srgb_encode(np.clip(luma, 0.0, 1.0))


def _film_decode_luma(signal: np.ndarray, kind: PreviewKind) -> np.ndarray:
    if kind == PreviewKind.HDR:
        return _film_hdr_decode_luma(signal)
    return _srgb_decode(np.clip(signal, 0.0, 1.0))


FILM_STOCK_REFERENCE_WHITE = np.float32(1.0)
FILM_STOCK_MIDDLE_GREY = np.float32(0.18)
FILM_STOCK_CHUNK_PIXELS = 1 << 18


def _film_stock_is_active(look: object) -> bool:
    """Film stock renders unless no stock is chosen or both its mixes are zero.

    With Stock colour and Stock tone both at zero the stage is the identity
    (bar pixels darker than 1e-7, which it would round towards black), so it is
    skipped outright. Callers have already applied the Black & White override.
    """
    neutral_active = any(float(getattr(look, key, 0)) != 0 for key in (
        "stock_exposure", "stock_separation", "stock_print_warmth", "stock_print_tint", "stock_preflash",
        "push_pull", "print_exposure", "print_contrast", "shadow_contrast", "highlight_contrast", "lab_levels")) or getattr(look, "print_paper", "default") != "default"
    return (getattr(look, "film_stock", "none") != "none" or neutral_active) and (
        float(look.stock_color) > 0.0 or float(look.stock_tone) > 0.0
    )


@_timed_stage("film_stock")
def _apply_film_stock(image: np.ndarray, look: object, kind: PreviewKind, master: np.float32,
                      *, density_delta: np.ndarray | None = None) -> np.ndarray:
    """Render the chosen film stock's colour and tone, per pixel, in place.

    ``image`` must be a private, C-contiguous float32 frame in the branch's
    working space (ACEScg for HDR, linear sRGB for SDR); it is overwritten and
    returned. The stock chain F runs in linear sRGB. Above reference white the
    colour is evaluated at reference white and the stock's tone gain is held
    there, so HDR highlights keep their ratios instead of meeting paper white.
    """
    render = _film_stock_renderer(look, kind, master)
    if render is None:
        return image
    image = np.ascontiguousarray(image, dtype=np.float32)
    flat = image.reshape(-1, 3)
    delta = None if density_delta is None else density_delta.reshape(-1, 3)

    def render_span(span):
        start, stop = span
        render(flat[start:stop], None if delta is None else delta[start:stop])

    spans = [(start, min(start + FILM_STOCK_CHUNK_PIXELS, len(flat)))
             for start in range(0, len(flat), FILM_STOCK_CHUNK_PIXELS)]
    if len(spans) <= 1:
        for span in spans:
            render_span(span)
    else:
        with CpuExecutor() as pool:
            list(pool.map(render_span, spans))
    return image


def _film_stock_renderer(look, kind, master):
    if master <= 0.0 or not _film_stock_is_active(look):
        return None
    stock = controlled_film_stock(measured_push_stock(look.film_stock, look.push_pull),
        None if look.print_paper == "default" else look.print_paper,
        look.print_contrast, look.shadow_contrast, look.highlight_contrast, look.lab_levels)
    if stock is None:
        return None
    parameters = stock_parameters(look)
    tone = np.float32(float(look.stock_tone) / 100.0)
    color = np.float32(float(look.stock_color) / 100.0)
    if kind == PreviewKind.HDR:
        # HDR keeps reference white at 0.18; the generated SDR is the same
        # scene times SDR_SCENE_TO_DISPLAY_SCALE. The film is exposed on the
        # SDR scale so both lanes meet the stock at the same exposure.
        lane_scale = SDR_SCENE_TO_DISPLAY_SCALE

        def to_srgb(rgb):
            return acescg_to_linear_srgb(rgb) * lane_scale

        def from_srgb(rgb):
            return linear_srgb_to_acescg(rgb) / lane_scale
    else:
        lane_scale = np.float32(1.0)
        to_srgb = from_srgb = lambda rgb: rgb  # noqa: E731
    reference_white = FILM_STOCK_REFERENCE_WHITE / lane_scale
    lane_middle_grey = FILM_STOCK_MIDDLE_GREY / lane_scale
    middle_grey = to_srgb(np.full((1, 3), lane_middle_grey, dtype=np.float32))
    # Calibrate the stock at zero camera/print EV. Re-exposing this reference
    # with the picture cancels Film Exposure and can reverse its direction.
    middle = from_srgb(render_film_stock(stock, middle_grey, replace(
        parameters, exposure_gain=np.float32(1), print_exposure_gain=np.float32(1))))
    tone_gain = np.float32(1) if stock.type.startswith("neutral") else lane_middle_grey / np.maximum(_film_luma(middle, kind)[0], np.float32(1e-6))

    # What the film and paper show for no exposure at all.
    black = from_srgb(render_film_stock(stock, to_srgb(np.zeros((1, 3), dtype=np.float32)), parameters))
    floor = np.maximum(tone_gain * np.maximum(_film_luma(black, kind)[0], np.float32(0)) * tone, np.float32(0))

    def render(rgb, density_delta):
        raw_luma = _film_luma(rgb, kind)
        luma = np.maximum(raw_luma, np.float32(0.0))
        # sc = Yw / Y above reference white, else 1.
        highlight_scale = reference_white / np.maximum(luma, reference_white)
        clamped = rgb * highlight_scale[:, None]
        grey_level = luma * highlight_scale
        rendered = render_film_stock_with_grey(
            stock,
            to_srgb(clamped) if color > 0.0 else None,
            to_srgb(np.repeat(grey_level[:, None], 3, axis=1)),
            parameters,
            density_delta,
        )
        film, grey = rendered[:2]
        grey_luma = np.maximum(_film_luma(from_srgb(grey), kind), np.float32(1e-6))
        target = luma + (tone_gain * grey_luma / highlight_scale - luma) * tone
        # Film black is light, not photo colour. A photo black lifted to it must
        # not have the trace of colour in its noise multiplied thousands of times.
        # Fade the floor guard out by source luminance so highlights at or above
        # paper white always keep their exact channel ratios, and subtract signed
        # luminance so signed shadow noise keeps the intended target luminance.
        divisor = np.maximum(luma, np.float32(1e-7))
        shadow_floor = floor * np.maximum(np.float32(1.0) - luma / reference_white, np.float32(0.0))
        gain = np.minimum(target / divisor, np.maximum(np.float32(2) * (target - shadow_floor) / divisor, np.float32(1)))
        result = rgb * gain[:, None] + (target - raw_luma * gain)[:, None]
        if density_delta is not None:
            grained_luma = np.maximum(_film_luma(from_srgb(rendered[2]), kind), np.float32(1e-6))
            grain = grained_luma / grey_luma
            target *= grain
            result *= grain[:, None]
            grey_luma = grained_luma
        if film is not None:
            stocked = from_srgb(film) * (target / grey_luma)[:, None]
            result += (stocked - result) * color
        rgb[:] = rgb + (result - rgb) * master

    return render


def _radius_pixels(image: np.ndarray, percent_diagonal: float, maximum: int = 256) -> int:
    """Return an output-relative radius for optical/display-space effects.

    Bloom and image-structure diffusion intentionally use rendered-frame units;
    they describe the finished optical image rather than a film-plane distance.
    """
    diagonal = float(np.hypot(image.shape[0], image.shape[1]))
    return int(np.clip(round(diagonal * max(0.0, percent_diagonal) / 100.0), 0, maximum))


def _film_gate_dimensions_mm(look: object) -> tuple[float, float]:
    if look.grain_film_format == "custom":
        return float(look.grain_custom_width_mm), float(look.grain_custom_height_mm)
    return FILM_GRAIN_GATE_DIMENSIONS_MM.get(
        look.grain_film_format, FILM_GRAIN_GATE_DIMENSIONS_MM["35mm"]
    )


def _film_pixels_per_mm(width: int, height: int, look: object) -> float:
    """Map film-plane millimetres to pixels using the selected capture geometry.

    Strip captures anchor their scale to the cross-scan dimension, so a stitched
    panorama or line scan does not acquire an enormous effect radius merely
    because its scanned axis is unusually long.
    """
    gate_width, gate_height = _film_gate_dimensions_mm(look)
    geometry = look.grain_capture_geometry
    if geometry == "horizontal_strip":
        return float(height) / gate_height
    if geometry == "vertical_strip":
        return float(width) / gate_width
    return max(float(width) / gate_width, float(height) / gate_height)


def _film_radius_pixels(
    image: np.ndarray, look: object, percent_35mm_diagonal: float, maximum: int = 256
) -> int:
    """Return a film-plane radius calibrated to the legacy 35mm control scale."""
    radius_mm = FILM_SPATIAL_REFERENCE_DIAGONAL_MM * max(0.0, percent_35mm_diagonal) / 100.0
    return int(np.clip(round(_film_pixels_per_mm(image.shape[1], image.shape[0], look) * radius_mm), 0, maximum))


def _box_blur_axis(image: np.ndarray, radius: int, axis: int) -> np.ndarray:
    from .export_parallel import blur_axis_in_blocks
    return blur_axis_in_blocks(_box_blur_axis_lines, image, radius, axis)


def _box_blur_axis_lines(image: np.ndarray, radius: int, axis: int) -> np.ndarray:
    if radius <= 0:
        return image
    from .box_blur import prefix_box_blur
    return prefix_box_blur(image, radius, axis)


def _box_blur(image: np.ndarray, radius: int) -> np.ndarray:
    if radius <= 0:
        return image
    return _box_blur_axis(_box_blur_axis(image, radius, 0), radius, 1)


# Above this radius the exact tap-by-tap kernel costs more than the frame is
# worth and the box cascade below stands in for it. The threshold is in output
# pixels and is generous: a 17-tap pass is still cheap.
_DIFFUSION_EXACT_RADIUS = 8


def _diffusion_kernel(radius: int) -> tuple[np.ndarray, np.ndarray]:
    """Return the offsets and weights of the optical kernel at ``radius``.

    The shape is the truncated Gaussian the WebGPU preview uses,
    ``exp(-4.5 * (offset / radius) ** 2)`` out to +/- the radius. The taps sit
    one pixel apart. Spacing is the whole point: a separable pass whose taps
    are further apart than a pixel does not blur, it reprints the source once
    per tap, and the two axes multiply those copies into a grid of echoes. The
    old kernel used nine taps whatever the radius, so the spacing grew with the
    frame and Full echoed where a draft did not.
    """
    extent = max(1, int(np.ceil(radius)))
    offsets = np.arange(-extent, extent + 1, dtype=np.float32)
    normalized = offsets / np.float32(max(radius, 1))
    weights = np.exp(np.float32(-4.5) * normalized * normalized).astype(np.float32)
    weights /= np.sum(weights, dtype=np.float32)
    return offsets, weights


def _box_cascade_radii(variance: float, passes: int = 3) -> list[int]:
    """Return box radii whose cascade carries ``variance``.

    Three successive box blurs converge on a Gaussian closely enough that the
    difference does not survive an 8-bit view, and each one is O(1) in the
    radius through the cumulative sums in :func:`_box_blur_axis`. That is what
    makes a 256-pixel export radius affordable: sampling it tap by tap costs
    half a minute per axis on a 24-megapixel frame.

    A box of radius ``r`` has variance ``(r * r + r) / 3``. Mixing two adjacent
    integer radii lets the cascade land on the requested variance rather than
    on the nearest whole box.
    """
    if variance <= 0.0 or passes <= 0:
        return []
    ideal = (-1.0 + float(np.sqrt(1.0 + 12.0 * variance / passes))) / 2.0
    lower = int(np.floor(ideal))
    carried = lambda count: (
        count * (lower * lower + lower) + (passes - count) * ((lower + 1) ** 2 + (lower + 1))
    ) / 3.0
    wide = min(range(passes + 1), key=lambda count: abs(carried(count) - variance))
    return [lower] * wide + [lower + 1] * (passes - wide)


def _diffusion_blur(image: np.ndarray, radius: int) -> np.ndarray:
    """Apply the separable optical kernel used by the WebGPU preview."""
    if radius <= 0:
        return image
    offsets, weights = _diffusion_kernel(radius)
    if radius <= _DIFFUSION_EXACT_RADIUS:
        return _weighted_blur_axis(_weighted_blur_axis(image, offsets, weights, 1), offsets, weights, 0)
    variance = float(np.sum(weights * offsets * offsets, dtype=np.float64))
    result = image
    for box in _box_cascade_radii(variance):
        result = _box_blur_axis(_box_blur_axis(result, box, 1), box, 0)
    return result.astype(np.float32, copy=False)


def _weighted_blur_axis(
    image: np.ndarray, offsets: np.ndarray, weights: np.ndarray, axis: int
) -> np.ndarray:
    """Accumulate whole-pixel taps along one clamped axis.

    Both kernels that use this sample at whole pixels, so a tap is a shift of
    the frame rather than an interpolation of it. Padding once and taking
    slices keeps every read contiguous; addressing the same taps through
    ``np.take`` costs about eleven times as much at export sizes, because
    fancy indexing rebuilds the frame per tap.
    """
    extent = int(np.max(np.abs(offsets))) if len(offsets) else 0
    if extent <= 0:
        return image.astype(np.float32, copy=True)
    pads = [(0, 0)] * image.ndim
    pads[axis] = (extent, extent)
    padded = np.pad(image, pads, mode="edge")
    length = image.shape[axis]
    result = np.zeros_like(image, dtype=np.float32)
    window = [slice(None)] * image.ndim
    for offset, weight in zip(offsets, weights, strict=True):
        start = extent + int(round(float(offset)))
        window[axis] = slice(start, start + length)
        result += padded[tuple(window)] * weight
    return result


FILM_DETAIL_SIGMA_SCALE = np.float32(0.7)


def _film_detail_blur(image: np.ndarray, radius: int) -> np.ndarray:
    """Apply the detail low-pass used by WebGPU preview.

    Image Softness, Microcontrast and Film Resolution all read this. It was a
    nine-sample star -- a centre plus eight taps on the axes and diagonals --
    which left the space between the taps empty, so a bright point came back
    as itself plus eight separate copies at 8.3%: a faint cross rather than a
    blur. The kernel is now a Gaussian sampled at every pixel it spans.

    Sigma is 0.7 of the radius, measured: at that width Image Softness,
    Microcontrast and Film Resolution move a frame within 0.3% of what the
    star moved it, so the presets keep their tuning. Matching the star's
    variance instead would mean a value that wobbles with the radius, because
    ``max(1, radius // 2)`` placed its diagonal taps differently for odd and
    even radii, and it would still not match the strength.

    Truncation stays on the same +/- radius the halo already reserves, which
    leaves about a third of the peak weight at the boundary. That is the cost
    of holding the star's width on the star's support: the star carried its
    width by putting weight at exactly +/- radius, and no kernel that tapers
    to nothing by then is as wide. The response still falls monotonically, so
    the cutoff reads as a glow that ends rather than as a rim.

    The preview walks the square directly because its fragment shader has no
    second pass to hand the axes to. Here the two axes are separable, which is
    the same kernel for 2 * (2r + 1) reads per pixel instead of (2r + 1) ** 2.
    The radii stay small by construction -- 0.06% of the output diagonal and
    at most 0.12% of the film gate -- so the taps are counted rather than
    approximated the way the much wider :func:`_diffusion_blur` has to.
    """
    if radius <= 0:
        return image
    offsets = np.arange(-radius, radius + 1, dtype=np.float32)
    sigma = np.float32(max(radius, 1)) * FILM_DETAIL_SIGMA_SCALE
    weights = np.exp(-(offsets * offsets) / (np.float32(2.0) * sigma * sigma)).astype(np.float32)
    weights /= np.sum(weights, dtype=np.float32)
    return _weighted_blur_axis(_weighted_blur_axis(image, offsets, weights, 1), offsets, weights, 0)


def _highlight_mask(image: np.ndarray, kind: PreviewKind, sensitivity: float) -> np.ndarray:
    signal = _film_encode_luma(np.maximum(_film_luma(image, kind), 0.0), kind)
    threshold = np.float32(0.92 - 0.50 * np.clip(sensitivity / 100.0, 0.0, 1.0))
    return _smoothstep(float(threshold), float(threshold + 0.16), signal).astype(np.float32)


def _halation_edge_source(
    image: np.ndarray, kind: PreviewKind, sensitivity: float, edge_radius: int = 1
) -> np.ndarray:
    """Extract bright-side exposed boundaries instead of whole highlight areas.

    Real anti-halation failure is driven most visibly where a strongly exposed
    region meets a darker neighbour.  A relative, one-pixel cross gradient
    keeps broad uniform highlights from becoming a generic warm bloom and is
    sampled at a fraction of the authored physical extent, so smooth 4K edges
    qualify as reliably as the same edge in a smaller preview.
    """
    edge_radius = max(1, min(int(edge_radius), 16))

    def render(part, rows):
        if rows.start is None:
            return _halation_edge_rows(part, kind, sensitivity, edge_radius)
        bottom = min(len(image), rows.stop)
        first = max(0, rows.start - edge_radius)
        last = min(len(image), bottom + edge_radius)
        return _halation_edge_rows(image[first:last], kind, sensitivity, edge_radius)[rows.start - first:bottom - first]

    return render_rows(image, render)


def _halation_edge_rows(image, kind, sensitivity, edge_radius):
    qualified = np.maximum(_film_luma(image, kind), 0.0) * _highlight_mask(image, kind, sensitivity)
    padded = np.pad(qualified, ((edge_radius, edge_radius), (edge_radius, edge_radius)), mode="edge")
    neighbour_mean = (
        padded[edge_radius:-edge_radius, :-2 * edge_radius]
        + padded[edge_radius:-edge_radius, 2 * edge_radius:]
        + padded[:-2 * edge_radius, edge_radius:-edge_radius]
        + padded[2 * edge_radius:, edge_radius:-edge_radius]
    ) * np.float32(0.25)
    bright_edge = np.maximum(qualified - neighbour_mean, 0.0)
    relative_edge = bright_edge / (qualified + np.float32(0.02))
    edge_gate = _smoothstep(0.004, 0.12, relative_edge)
    return (qualified * edge_gate).astype(np.float32, copy=False)


def _halation_tint(hue_offset: float, saturation: float, kind: PreviewKind) -> np.ndarray:
    """Return one canonical linear-sRGB tint in the branch working space."""
    # Halation is light that passes the emulsion, reflects off the film base
    # and re-exposes mostly the bottom, red-sensitive layer, a little of the
    # green and none of the blue (spektrafilm's default layer strengths are
    # 0.05 : 0.015 : 0). Hue 0 is that red; positive hue warms it towards
    # orange, negative hue leans it towards magenta.
    angle = np.deg2rad(np.float32(0.45 * hue_offset))
    warm = np.array(
        [1.0, 0.30 + 0.20 * np.sin(angle), 0.08 * np.maximum(-np.sin(angle), 0.0)],
        dtype=np.float32,
    )
    neutral = np.full(3, np.dot(warm, np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)), dtype=np.float32)
    canonical_srgb = neutral + (warm - neutral) * np.float32(np.clip(saturation / 100.0, 0.0, 1.0))
    if kind == PreviewKind.HDR:
        return linear_srgb_to_acescg(canonical_srgb.reshape(1, 1, 3))[0, 0]
    return canonical_srgb


@_timed_stage("halation")
def _apply_halation(
    image: np.ndarray, look: object, kind: PreviewKind, master: np.float32, *, with_map: bool = True,
) -> tuple[np.ndarray, np.ndarray | None]:
    """Add the halation glow; build the grey diagnostic map only when shown."""
    radius = _film_radius_pixels(image, look, look.halation_radius)
    source = _halation_edge_source(
        image, kind, 75.0, edge_radius=max(1, radius // 4)
    )
    blurred = _diffusion_blur(source, max(1, radius))
    edge_scatter = np.maximum(blurred - source * np.float32(0.15), 0.0)
    del blurred, source
    tint = _halation_tint(look.halation_hue_offset, look.halation_saturation, kind)
    amount = np.float32(0.42 * look.halation_amount / 100.0) * master
    result = render_rows(image, lambda part, rows:
                         (part + (edge_scatter[rows][..., None] * tint) * amount).astype(np.float32, copy=False))
    if not with_map:
        return result, None
    return result, _halation_map(edge_scatter, kind)


def _halation_map(edge_scatter, kind):
    map_signal = np.clip(_film_encode_luma(np.maximum(edge_scatter, 0.0), kind), 0.0, 1.0)
    if kind == PreviewKind.HDR:
        # The map is a 0-1 signal shown as grey. HDR scene values place SDR
        # white at 0.18 / (100 / 203), so an unscaled map lit the HDR view
        # several times brighter than white and read as solid white shapes.
        map_signal = map_signal * (SDR_SCENE_MIDDLE_GRAY / SDR_DISPLAY_REFERENCE_WHITE)
    halation_map = np.repeat(map_signal[..., None], 3, axis=-1).astype(np.float32, copy=False)
    return halation_map


def _structure_is_active(branch: object) -> bool:
    """Whether Detail's Softness or Microcontrast has anything to do."""
    detail = branch.detail
    return bool(branch.detail_section_enabled) and (detail.softness != 0.0 or detail.microcontrast != 0.0)


def _apply_image_structure(
    image: np.ndarray,
    detail: object,
    kind: PreviewKind,
    *,
    spatial_source: np.ndarray | None = None,
    radius: int | None = None,
) -> np.ndarray:
    softness = np.float32(detail.softness / 100.0)
    microcontrast = np.float32(detail.microcontrast / 100.0)
    if softness == 0.0 and microcontrast == 0.0:
        return image
    if radius is None:
        radius = max(1, _radius_pixels(image, 0.06, maximum=24))
    source = image if spatial_source is None else spatial_source
    low_pass = _film_detail_blur(source, radius)
    result = image + (low_pass - image) * softness * np.float32(0.65)
    result += (image - low_pass) * microcontrast * np.float32(0.5)
    return result.astype(np.float32)


def _apply_film_resolution(
    image: np.ndarray,
    look: object,
    master: np.float32,
    *,
    spatial_source: np.ndarray | None = None,
    radius: int | None = None,
) -> np.ndarray:
    loss = np.float32((100.0 - look.film_resolution) / 100.0) * master
    if loss <= 0.0:
        return image
    if radius is None:
        radius = max(1, _film_radius_pixels(image, look, 0.04 + 0.08 * float(loss), maximum=32))
    source = image if spatial_source is None else spatial_source
    low_pass = _film_detail_blur(source, radius)
    fine_detail = source - low_pass
    relative_detail = np.max(np.abs(fine_detail), axis=-1) / (
        np.max(np.abs(source), axis=-1) + np.float32(0.02)
    )
    edge_protection = _smoothstep(0.025, 0.20, relative_detail)
    attenuation = loss * np.float32(0.85) * (np.float32(1.0) - edge_protection)
    # Attenuate low-contrast high frequencies while retaining decisive edges;
    # this reads as finite film MTF rather than a conventional Gaussian blur.
    return (image - fine_detail * attenuation[..., None]).astype(np.float32)


@_timed_stage("film_grain")
def _apply_density_grain(
    image: np.ndarray,
    look: object,
    kind: PreviewKind,
    seed: int,
    master: np.float32,
    *,
    view_map: bool = False,
    frame_window: FrameWindow | None = None,
    density_delta: bool = False,
    clip_output: bool = True,
    preview_scale: float = 1.0,
    stock_render=None,
    output=None,
) -> np.ndarray:
    """Modulate the frame by the film grain density field.

    ``view_map`` substitutes a neutral mid-grey card for the picture after the
    grain has been developed and qualified by it, so the viewer sees the grain
    field alone at exactly the density it is contributing to a mid-grey
    subject, still carrying the shadow/midtone/highlight qualification and the
    grain texture the image drives.

    The frame is rendered in row chunks with one grain allocation owner. Grain is a fixed
    field over the frame, so a chunk is exactly the same rows of a whole-frame
    render and the chunking never shows.
    """
    region_height = image.shape[0]
    left, top, width, height = FrameWindow.resolve(frame_window, image)
    physical_pitch = float(_grain_pitch_pixels(width, height, look))
    pixel_coverage = np.float32(min(1.0, physical_pitch / min(1.0, max(0.05, preview_scale))))
    amount = np.float32(0.18 * look.grain_amount / 100.0) * master * pixel_coverage
    neutral = _film_decode_luma(np.float32(0.5), kind)
    apply_stock = None if stock_render is None else _grain_stock_chunks(image, stock_render)

    def render(first_row: int, last_row: int) -> np.ndarray:
        part = image[first_row:last_row]
        signal = np.clip(_film_encode_luma(np.maximum(_film_luma(part, kind), 0.0), kind), 0.0, 1.0).astype(np.float32)
        develop_rgb, develop_luma = _grain_development_signals(part, kind)
        shadow_weight = np.square(np.float32(1.0) - signal)
        highlight_weight = np.square(signal)
        midtone_weight = np.maximum(np.float32(0.0), np.float32(1.0) - shadow_weight - highlight_weight)
        response = (
            shadow_weight * np.float32(look.grain_shadow_response / 100.0)
            + midtone_weight * np.float32(look.grain_midtone_response / 100.0)
            + highlight_weight * np.float32(look.grain_highlight_response / 100.0)
        )
        # Dye-cloud color variation becomes objectionable pinhole color at the
        # display boundary. Film grain remains present there, but converges to
        # monochrome as the highlight approaches clipping.
        chroma = np.float32(look.grain_chroma / 100.0) * (
            np.float32(1.0) - np.float32(0.8) * _smoothstep(0.88, 1.0, signal)
        )
        noise = film_grain.preview_grain_noise(
            develop_rgb, develop_luma, (0.2126, 0.7152, 0.0722), left, top + first_row, physical_pitch, seed,
            look.grain_film_type, float(look.grain_softness) / 100.0, chroma, preview_scale=preview_scale,
        )
        if density_delta:
            # Convert the renderer's log2 transmission field to optical density.
            delta = -np.float32(np.log10(2.0)) * noise * (response * amount)[..., None]
            if apply_stock is None:
                return delta
            apply_stock(first_row * image.shape[1], delta.astype(np.float32, copy=False).reshape(-1, 3))
            return part
        base = np.full_like(part, neutral) if view_map else part
        return np.maximum(base, 0.0) * np.exp2(noise * (response * amount)[..., None])

    from .export_timing import active_clock, tick
    from .grain_work import grain_allocation, checkpoint
    if active_clock() is not None and region_height > EXPORT_GRAIN_CHUNK_ROWS:
        result = _render_grain_chunks_in_parallel(
            render, region_height, width=image.shape[1], in_place=image if stock_render is not None else None,
            output=output,
        )
    else:
        bounds = list(range(0, region_height, GRAIN_CHUNK_ROWS)) + [region_height]
        spans = list(zip(bounds[:-1], bounds[1:]))
        parts = []
        for done, (first, last) in enumerate(spans, 1):
            checkpoint()
            with grain_allocation():
                part = render(first, last)
                if output is not None:
                    output[first:last] = part
                elif stock_render is None:
                    parts.append(part)
            tick(done, len(spans))
        result = output if output is not None else (
            image if stock_render is not None else parts[0] if len(parts) == 1 else np.concatenate(parts, axis=0))
    if density_delta or not clip_output:
        return result.astype(np.float32, copy=False)
    if result.dtype == np.float32:
        return np.clip(result, 0.0, None if kind == PreviewKind.HDR else 1.0, out=result)
    return np.clip(result, 0.0, None if kind == PreviewKind.HDR else 1.0).astype(np.float32)


def _grain_stock_chunks(image, stock_render):
    """Gather crossing grain bands without changing the stock math's batch shapes."""
    from threading import Lock

    rgb = image.reshape(-1, 3)
    partial = {}
    lock = Lock()

    def consume(start, density):
        stop = start + len(density)
        for block in range(start // FILM_STOCK_CHUNK_PIXELS, (stop - 1) // FILM_STOCK_CHUNK_PIXELS + 1):
            left = block * FILM_STOCK_CHUNK_PIXELS
            right = min(len(rgb), left + FILM_STOCK_CHUNK_PIXELS)
            first, last = max(start, left), min(stop, right)
            part = density[first - start:last - start]
            if first != left or last != right:
                with lock:
                    if block not in partial:
                        partial[block] = np.empty((right - left, 3), dtype=np.float32), 0
                    buffer, count = partial[block]
                    buffer[first - left:last - left] = part
                    count += len(part)
                    if count != len(buffer):
                        partial[block] = buffer, count
                        continue
                    del partial[block]
                    part = buffer
            stock_render(rgb[left:right], part)

    return consume


def grain_export_workers(height: int, rows: int, channels: int = 3, width: int | None = None) -> int:
    """Concurrent Film Grain chunks an export may run.

    The serial loop held its chunks, their concatenation and two more
    whole-frame copies. The parallel path holds one preallocated frame, so it
    budgets the smaller of two float32 frames or 192 MiB for concurrent
    chunks. At least one chunk can run, even if it exceeds that budget.
    """
    from .cpu_budget import logical_cpus
    frame_bytes_per_column = height * channels * 4
    chunk_bytes_per_column = rows * GRAIN_SCRATCH_BYTES_PER_PIXEL
    if width is None:
        workers = 1 + (2 * frame_bytes_per_column) // chunk_bytes_per_column
    else:
        budget = min(2 * width * frame_bytes_per_column, MAX_GRAIN_SCRATCH_BYTES)
        workers = budget // (width * chunk_bytes_per_column)
    return max(1, min(logical_cpus(), workers))


def _render_grain_chunks_in_parallel(render, height: int, *, width: int | None = None, in_place=None, output=None) -> np.ndarray:
    """Render the same fixed grain field in row chunks on several workers.

    Grain is a fixed field over the frame, so any row chunk is exactly those
    rows of a whole-frame render (checked byte for byte across chunk sizes);
    only the order in time changes. Each chunk writes into one preallocated
    output instead of a list that is concatenated afterwards.
    """
    from concurrent.futures import FIRST_COMPLETED, wait
    from functools import partial
    from itertools import count, islice
    from threading import Event, Lock
    from .cpu_budget import logical_cpus
    from .export_timing import tick
    from .grain_work import grain_allocation, checkpoint
    rows = EXPORT_GRAIN_CHUNK_ROWS
    if width is not None and width > 0:
        # Shrink the row band before dropping CPU cores so wide frames still use
        # the whole pool inside the fixed scratch cap.
        budget = min(2 * width * height * 3 * 4, MAX_GRAIN_SCRATCH_BYTES)
        per_worker_rows = budget // max(1, logical_cpus() * width * GRAIN_SCRATCH_BYTES_PER_PIXEL)
        rows = max(4, min(EXPORT_GRAIN_CHUNK_ROWS, int(per_worker_rows)))
    spans = [(top, min(top + rows, height)) for top in range(0, height, rows)]
    checkpoint()
    with grain_allocation():
        first = render(*spans[0])
    result = in_place
    if result is None:
        result = output if output is not None else np.empty((height, *first.shape[1:]), dtype=first.dtype)
        result[:spans[0][1]] = first
    del first
    workers = min(grain_export_workers(height, rows, result.shape[-1], width=result.shape[1]), len(spans) - 1)
    following, finished, lock = iter(spans[1:]), count(2), Lock()
    failed = Event()

    def run_span(top, bottom):
        try:
            with grain_allocation(slots=workers):
                part = render(top, bottom)
                if in_place is None:
                    result[top:bottom] = part
            with lock:
                done = next(finished)
            tick(done, len(spans))
        except BaseException:
            failed.set()
            raise

    tick(1, len(spans))
    with CpuExecutor() as pool:
        pending, available = set(), workers
        while available:
            for span in islice(following, available):
                if failed.is_set():
                    break
                # Give queued Grade work a chance to run between export spans.
                pending.add(pool.submit_background(partial(run_span, *span)))
            if not pending:
                break
            completed, pending = wait(pending, return_when=FIRST_COMPLETED)
            for future in completed:
                future.result()
            available = workers - len(pending)
    return result


def _grain_development_signals(image: np.ndarray, kind: PreviewKind) -> tuple[np.ndarray, np.ndarray]:
    """The exposure that decides which grains develop, the same in both lanes.

    HDR and SDR must carry the same grain, or the gain map between them fills
    with grain. Each lane's own tone curve places a pixel differently, so both
    develop from an SDR-scaled signal: HDR is brought to sRGB primaries and
    scaled so its reference white lands on SDR's, then encoded as SDR is.
    Shadows and lower midtones then match. Above them the two tone curves
    part, so development is complete by ``GRAIN_DEVELOP_FULL``: shadows keep
    their sparse grains and everything brighter shares the dense layer, as
    the dense parts of a negative do. Grain strength still follows each
    lane's own tones through the response sliders.
    """
    if kind == PreviewKind.HDR:
        linear = acescg_to_linear_srgb(image) * GRAIN_DEVELOP_HDR_SCALE
    else:
        linear = image
    full = np.float32(1.0 / GRAIN_DEVELOP_FULL)
    rgb = np.clip(_srgb_encode(np.clip(linear, 0.0, 1.0)) * full, 0.0, 1.0).astype(np.float32)
    luma = np.clip(_srgb_encode(np.clip(_linear_luma(linear), 0.0, 1.0)) * full, 0.0, 1.0).astype(np.float32)
    return rgb, luma


def _grain_pitch_pixels(width: int, height: int, look: object) -> float:
    """Return the physical grain correlation pitch at this render resolution."""
    # Use the shader's float32 pitch arithmetic. A rounding difference
    # here is magnified when the full-frame coordinate is divided by pitch.
    f = np.float32
    gate_width, gate_height = _film_gate_dimensions_mm(look)
    x, y = f(width) / f(gate_width), f(height) / f(gate_height)
    geometry = look.grain_capture_geometry
    pixels_per_mm = y if geometry == "horizontal_strip" else x if geometry == "vertical_strip" else max(x, y)
    return float(pixels_per_mm * (f(6) + f(24) * f(float(look.grain_size) / 100.0)) / f(1000))


def _curve_is_neutral_points(curve: np.ndarray) -> bool:
    return bool(np.allclose(curve[:, 0], curve[:, 1], rtol=0.0, atol=1e-7))


CURVE_C = np.float32(0.004)
CURVE_VMAX = 3.6
CURVE_LOG_SPAN = np.float32(np.log2(1.0 + CURVE_VMAX / 0.004))
_CURVE_LN_SPAN = np.float32(CURVE_LOG_SPAN * np.log(2.0))
_CURVE_TOE = CURVE_C * _CURVE_LN_SPAN


def _curve_domain_encode(image: np.ndarray) -> np.ndarray:
    value = np.asarray(image, dtype=np.float32)
    return np.where(value < 0.0, value / _CURVE_TOE,
                    np.log1p(np.maximum(value, 0.0) / CURVE_C) / _CURVE_LN_SPAN)


def _curve_domain_decode(image: np.ndarray) -> np.ndarray:
    value = np.asarray(image, dtype=np.float32)
    return np.where(value < 0.0, value * _CURVE_TOE,
                    CURVE_C * np.expm1(np.maximum(value, 0.0) * _CURVE_LN_SPAN))


def _apply_curve_set(image: np.ndarray, curve_source: object, kind: PreviewKind) -> np.ndarray:
    def prepare(name):
        curve = _normalize_curve_points(getattr(curve_source, name))
        return None if _curve_is_neutral_points(curve) else _build_curve_lut(curve)

    luma_curve = prepare("luma_curve")
    rgb_curves = tuple((index, parameters) for index, name in enumerate(("red_curve", "green_curve", "blue_curve"))
                       if (parameters := prepare(name)) is not None)
    if luma_curve is None and not rgb_curves:
        return image
    black = 0.0 if luma_curve is None else float(_curve_domain_decode(luma_curve[1][0]))
    return render_rows(image, lambda part, _: _curve_rows(part, kind, luma_curve, rgb_curves, black))


def _curve_rows(image, kind, luma_curve, rgb_curves, black):
    if kind == PreviewKind.HDR:
        result = image.astype(np.float32, copy=True)
    else:
        result = linear_srgb_to_acescg(image) / SDR_SCENE_TO_DISPLAY_SCALE

    if luma_curve is not None:
        luma = _acescg_luma(result)
        mapped = _curve_domain_decode(_sample_curve_extended(_curve_domain_encode(luma), *luma_curve))
        # Add the black floor instead of multiplying it into shadow noise.
        # Signed/near-zero luma gets an additive correction, never a negative gain.
        floor = np.maximum(0.0, np.minimum(black, mapped))
        scale = np.ones_like(luma)
        positive = luma > 1e-5
        np.divide(mapped - floor, luma, out=scale, where=positive)
        offset = np.where(positive, floor, mapped - luma)
        result *= scale[..., None]
        result += offset[..., None]

    for index, curve in rgb_curves:
        encoded = _curve_domain_encode(result[..., index])
        result[..., index] = _curve_domain_decode(_sample_curve_extended(encoded, *curve))

    return result if kind == PreviewKind.HDR else acescg_to_linear_srgb(result) * SDR_SCENE_TO_DISPLAY_SCALE


def _normalize_curve_points(points: list[list[float]]) -> np.ndarray:
    curve = np.asarray(points, dtype=np.float64)
    if curve.ndim != 2 or curve.shape[1] != 2 or curve.shape[0] < 2 or curve.shape[0] > 16:
        raise ValueError("Curves must contain between 2 and 16 [x, y] control points.")
    curve = curve[np.argsort(curve[:, 0])]
    curve[:, 0] = np.clip(curve[:, 0], 0.0, 1.0)
    curve[:, 1] = np.clip(curve[:, 1], 0.0, 1.0)
    curve[0, 0] = 0.0
    curve[-1, 0] = 1.0
    for index in range(1, curve.shape[0] - 1):
        curve[index, 0] = np.clip(curve[index, 0], curve[index - 1, 0] + 0.02, curve[index + 1, 0] - 0.02)
    return curve


def _build_curve_lut(points: np.ndarray, samples: int = 1024) -> tuple[np.ndarray, np.ndarray]:
    # Match the JS sampler's double-precision evaluation before quantizing
    # to float32. A one-ULP LUT difference is amplified by endpoint slopes.
    sample_x = np.arange(samples, dtype=np.float64) / (samples - 1)
    sample_y = _monotone_cubic_interpolate(points[:, 0], points[:, 1], sample_x)
    return sample_x, np.clip(sample_y, 0.0, 1.0).astype(np.float32)


def _sample_curve_extended(values: np.ndarray, lut_x: np.ndarray, lut_y: np.ndarray) -> np.ndarray:
    sampled = np.interp(values, lut_x, lut_y).astype(np.float32)
    span = np.float32(len(lut_y) - 1)
    lower_slope = (lut_y[1] - lut_y[0]) * span
    upper_slope = (lut_y[-1] - lut_y[-2]) * span
    sampled = np.where(values < 0.0, lut_y[0] + values * lower_slope, sampled)
    return np.where(values > 1.0, lut_y[-1] + (values - 1.0) * upper_slope, sampled)


def _monotone_cubic_interpolate(x: np.ndarray, y: np.ndarray, sample_x: np.ndarray) -> np.ndarray:
    h = np.diff(x)
    delta = np.diff(y) / np.maximum(h, 1e-6)
    slopes = np.zeros_like(y)
    slopes[0] = delta[0]
    slopes[-1] = delta[-1]

    for index in range(1, len(y) - 1):
        if delta[index - 1] == 0.0 or delta[index] == 0.0 or np.sign(delta[index - 1]) != np.sign(delta[index]):
            slopes[index] = 0.0
        else:
            w1 = 2.0 * h[index] + h[index - 1]
            w2 = h[index] + 2.0 * h[index - 1]
            slopes[index] = (w1 + w2) / ((w1 / delta[index - 1]) + (w2 / delta[index]))

    indices = np.clip(np.searchsorted(x, sample_x, side="right") - 1, 0, len(x) - 2)
    x0 = x[indices]
    x1 = x[indices + 1]
    y0 = y[indices]
    y1 = y[indices + 1]
    m0 = slopes[indices]
    m1 = slopes[indices + 1]
    segment = np.maximum(x1 - x0, 1e-6)
    t = (sample_x - x0) / segment
    t2 = t * t
    t3 = t2 * t

    h00 = 2.0 * t3 - 3.0 * t2 + 1.0
    h10 = t3 - 2.0 * t2 + t
    h01 = -2.0 * t3 + 3.0 * t2
    h11 = t3 - t2
    return h00 * y0 + h10 * segment * m0 + h01 * y1 + h11 * segment * m1


def _scan_sharpening_kernel(source_pixel_scale: float) -> tuple[float, int]:
    sigma = 0.7 * max(0.05, min(1, source_pixel_scale))
    return sigma, int(4 * sigma + 0.5)


def _apply_scan_sharpening(image: np.ndarray, amount: float, source_pixel_scale: float = 1) -> np.ndarray:
    """Scanner RGB unsharp mask (sigma 0.7 source pixels), before Look Strength.

    Unlike Detail this has no edge threshold, luma-only mask or texture band.
    The finite Gaussian uses upstream's four-sigma support, at most 3 pixels.
    """
    sigma, radius = _scan_sharpening_kernel(source_pixel_scale)
    if amount <= 0 or radius == 0:
        return image
    offsets = np.arange(-radius, radius + 1)
    weights = np.exp(-0.5 * (offsets / sigma) ** 2)
    weights = (weights / weights.sum()).astype(np.float32)
    blurred = image.astype(np.float32, copy=False)
    for axis in (1, 0):
        pad = [(0, 0)] * 3
        pad[axis] = (radius, radius)
        padded = np.pad(blurred, pad, mode="edge")
        result = np.zeros_like(blurred)
        for index, weight in enumerate(weights):
            slices = [slice(None)] * 3
            slices[axis] = slice(index, index + image.shape[axis])
            result += padded[tuple(slices)] * weight
        blurred = result
    return image + np.float32(amount) * (image - blurred)
