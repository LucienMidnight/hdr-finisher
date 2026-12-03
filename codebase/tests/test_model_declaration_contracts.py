from __future__ import annotations


from hdr_finisher.color_context import RenderColorContext
from hdr_finisher.models import AdjustmentState, ExportSettings, ProofArtifactRequest
from hdr_finisher.proofing import ProofArtifactStore
from hdr_finisher.render_cache import adjustment_signature


HDR_FIELD_ORDER = (
    "tone_section_enabled", "highlight_section_enabled", "tone_equalizer_section_enabled",
    "color_section_enabled", "hsl_section_enabled", "hsl", "curves_section_enabled",
    "detail_section_enabled", "black_and_white_section_enabled", "film_look_section_enabled",
    "color_grading_section_enabled", "bloom_section_enabled", "vignette_section_enabled", "film_look", "color_grading",
    "bloom", "vignette", "detail", "black_and_white", "exposure", "highlight_compression_start_nits",
    "highlight_compression_target_nits", "highlight_compression_softness",
    "highlight_compression_mode", "highlight_compression_peak_measurement",
    "highlight_compression_source_peak_nits", "highlight_compression_manual_peak_nits",
    "highlight_compression_peak_detail", "highlight_compression_bias",
    "highlight_compression_color_handling", "highlight_compression_attenuation",
    "tone_equalizer_nodes",
    "tone_equalizer_influence_radius", "tone_equalizer_smoothing",
    "blacks", "whites", "shadows", "midtones", "highlights", "shadows_center", "shadows_width",
    "midtones_center", "midtones_width", "highlights_center", "highlights_width",
    "contrast", "contrast_pivot", "white_balance_kelvin", "tint", "saturation", "vibrance",
    "highlight_desaturation", "highlight_desaturation_start", "shadow_desaturation", "shadow_desaturation_start",
    "red_hue", "red_purity", "green_hue", "green_purity", "blue_hue", "blue_purity",
    "tint_hue", "tint_purity", "luma_curve", "red_curve", "green_curve", "blue_curve",
)
SDR_FIELD_ORDER = (
    "use_authored_base", "linked_to_hdr", "output_exposure", "tone_section_enabled",
    "highlight_section_enabled", "tone_equalizer_section_enabled", "color_section_enabled",
    "hsl_section_enabled", "hsl", "curves_section_enabled", "detail_section_enabled",
    "black_and_white_section_enabled", "film_look_section_enabled",
    "color_grading_section_enabled", "bloom_section_enabled", "vignette_section_enabled", "film_look", "color_grading",
    "bloom", "vignette", "detail", "black_and_white", "exposure",
    "highlight_compression_start_percent", "highlight_compression_softness",
    "highlight_compression_mode", "highlight_compression_peak_measurement",
    "highlight_compression_source_peak_percent", "highlight_compression_manual_peak_percent",
    "highlight_compression_peak_detail", "highlight_compression_bias",
    "highlight_compression_color_handling", "highlight_compression_attenuation",
    "tone_equalizer_nodes", "tone_equalizer_influence_radius", "tone_equalizer_smoothing",
    "blacks", "whites", "shadows", "midtones", "highlights", "shadows_center", "shadows_width",
    "midtones_center", "midtones_width", "highlights_center", "highlights_width", "contrast", "contrast_pivot", "white_balance_kelvin", "tint",
    "saturation", "vibrance",
    "highlight_desaturation", "highlight_desaturation_start", "shadow_desaturation", "shadow_desaturation_start", "red_hue", "red_purity", "green_hue", "green_purity",
    "blue_hue", "blue_purity", "tint_hue", "tint_purity", "luma_curve",
    "red_curve", "green_curve", "blue_curve",
)


def test_branch_serialization_order_and_adjustment_signature_are_stable() -> None:
    adjustments = AdjustmentState()

    assert tuple(adjustments.hdr.model_dump()) == HDR_FIELD_ORDER
    assert tuple(adjustments.sdr.model_dump()) == SDR_FIELD_ORDER
    signature = adjustment_signature(adjustments)
    assert adjustment_signature(AdjustmentState.model_validate_json(adjustments.model_dump_json())) == signature
    adjustments.hdr.hsl.channels[1].recipe.hue = 30
    active = adjustment_signature(adjustments)
    assert active != signature
    adjustments.hdr.hsl_section_enabled = False
    assert adjustment_signature(adjustments) != active
    assert AdjustmentState.model_validate(adjustments.model_dump(mode="json")) == adjustments


def test_proof_request_order_signature_and_export_conversion_are_stable(tmp_path, monkeypatch) -> None:
    request = ProofArtifactRequest()
    assert tuple(request.model_dump()) == (
        "adjustments", "edit_revision", "format", "quality", "jpeg_gain_map_quality",
        "jpeg_gain_map_scale", "jpeg_chroma_subsampling", "avif_bit_depth",
        "avif_chroma_subsampling", "avif_gain_map_chroma_subsampling",
        "avif_gain_map_quality", "avif_gain_map_scale", "jpegxl_precision", "jpegxl_high_fidelity", "dithering",
        "long_edge", "full_size", "output_finishing", "watermark", "export_with_frame", "guarantee_hdr_peak", "force", "editing_measurements",
    )
    # Cache identity follows rendering policy, while a forced refresh keeps the
    # same pixels and identity. Check this behaviour instead of pinning a hash.
    from hdr_finisher import delivery
    monkeypatch.setattr(delivery, "PREFERENCES_PATH", tmp_path / "delivery.json")
    monkeypatch.delenv(delivery.FORCE_CPU_ENV, raising=False)
    signature = ProofArtifactStore._request_signature
    context = RenderColorContext(203)
    gpu_key = signature("session", request, context)
    marked = request.model_copy(deep=True)
    marked.watermark.mode = "rendition_test"
    assert signature("session", marked, context) != gpu_key
    assert signature("session", request.model_copy(update={"guarantee_hdr_peak": True}), context) != gpu_key
    assert signature("session", request.model_copy(update={"force": True}), context) == gpu_key
    monkeypatch.setenv(delivery.FORCE_CPU_ENV, "1")
    cpu_key = signature("session", request, context)
    assert cpu_key != gpu_key
    monkeypatch.delenv(delivery.FORCE_CPU_ENV)
    assert signature("session", request, context) == gpu_key

    converted = request.to_export_settings("proof.jpg")
    for name in (
        "format", "quality", "jpeg_gain_map_quality", "jpeg_gain_map_scale",
        "jpeg_chroma_subsampling", "avif_bit_depth", "avif_chroma_subsampling",
        "avif_gain_map_chroma_subsampling", "avif_gain_map_quality", "avif_gain_map_scale",
        "jpegxl_precision", "jpegxl_high_fidelity", "dithering", "output_finishing", "watermark", "guarantee_hdr_peak",
    ):
        assert getattr(converted, name) == getattr(request, name)
    assert converted.output_path == "proof.jpg"
    assert converted.overwrite is True
    assert ExportSettings.model_validate(converted.model_dump(mode="json")) == converted
