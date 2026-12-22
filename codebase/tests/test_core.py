from __future__ import annotations

import numpy as np
import pytest

from hdr_finisher.adjustments import apply_adjustments
from hdr_finisher.analysis import _bt2020_channel_peaks, _luma_peaks, _robust_channel_peak, classify_hdr
from hdr_finisher.color import detect_transfer_function, linear_bt2020_to_acescg, normalize_to_acescg, sanitize_array
from hdr_finisher.exporters import _linear_to_bt2020_pq_yuv10, _linear_to_pq_rgb10, _linear_to_srgb8
from hdr_finisher.loader import _apply_apple_hdr_gainmap_linear_in_place, _compute_apple_headroom, _srgb_eotf_float32
from hdr_finisher.models import AdjustmentState, ExportSettings, HDRAdjustments, HDRClassification, PreviewKind, SDRAdjustments
from hdr_finisher.overlay import build_overlay_rgba
from hdr_finisher.preview import downsample_image
from hdr_finisher.models import ScopeMode
from hdr_finisher.color_context import RenderColorContext
from hdr_finisher.scopes import _rgb_to_reference_nits, build_scope, build_scope_from_processed


def test_sanitize_array_replaces_invalid_values() -> None:
    image = np.array([[[np.nan, np.inf, -1.0]]], dtype=np.float32)
    sanitized = sanitize_array(image)
    assert sanitized.dtype == np.float32
    assert sanitized[0, 0, 0] == 0.0
    assert sanitized[0, 0, 1] > 1.0
    assert sanitized[0, 0, 2] == 0.0


def test_hdr_true_classification_when_values_exceed_one() -> None:
    image = np.ones((2, 2, 3), dtype=np.float32) * 2.0
    analysis = classify_hdr(image, {"color_space": "ACEScg"}, ".exr")
    assert analysis.classification == HDRClassification.HDR_TRUE


def test_binary_jpeg_metadata_cannot_false_detect_pq_transfer() -> None:
    metadata = {
        "exif": b"opaque-jpeg-metadata-with-pq-by-chance",
        "icc_profile": b"another-pq-byte-sequence",
        "color_space": "sRGB",
        "bit_depth": "uint8",
    }

    assert detect_transfer_function(metadata, ".jpg") is None


def test_textual_transfer_metadata_still_detects_pq() -> None:
    assert detect_transfer_function({"transfer_description": "SMPTE2084 PQ"}, ".tif") == "PQ"


def test_baseline_jpeg_matrix_excursion_is_not_hdr_headroom() -> None:
    image = np.ones((2, 2, 3), dtype=np.float32) * 1.0001

    analysis = classify_hdr(image, {"color_space": "sRGB"}, ".jpg")

    assert analysis.classification == HDRClassification.SDR_ONLY
    assert "JPEG as SDR" in analysis.badge_message


def test_ultrahdr_jpeg_gain_map_remains_true_hdr() -> None:
    image = np.ones((2, 2, 3), dtype=np.float32) * 2.0

    analysis = classify_hdr(image, {"gain_map_applied": True}, ".jpg")

    assert analysis.classification == HDRClassification.HDR_TRUE


def test_large_frame_analysis_keeps_exact_peak_with_bounded_robust_sample() -> None:
    image = np.full((1500, 1500, 3), 0.18, dtype=np.float32)
    image[1499, 1499] = 4.0

    peak, robust_peak = _luma_peaks(image, maximum_quantile_samples=250_000, rows=64)

    assert peak == pytest.approx(4.0, abs=1e-6)
    assert robust_peak == pytest.approx(0.18, abs=1e-6)


def test_robust_channel_peak_ignores_isolated_saturated_channel() -> None:
    image = np.full((1500, 1500, 3), 0.18, dtype=np.float32)
    image[1499, 1499] = [0.1, 0.1, 8.0]

    robust_peak = _robust_channel_peak(image, maximum_quantile_samples=250_000)

    assert robust_peak == pytest.approx(0.18, abs=1e-6)
    assert classify_hdr(image, {}, ".exr").robust_peak_linear == pytest.approx(0.18, abs=1e-6)


def test_bt2020_channel_peaks_use_the_transport_primaries() -> None:
    transport = np.array([[[0.1, 0.2, 3.0], [0.5, 0.25, 0.125]]], dtype=np.float32)
    image = linear_bt2020_to_acescg(transport)

    peak, robust = _bt2020_channel_peaks(image)
    analysis = classify_hdr(image, {}, ".exr")

    assert peak == pytest.approx(3.0, rel=2e-6)
    assert robust == pytest.approx(np.quantile([3.0, 0.5], 0.9999), rel=2e-6)
    assert analysis.peak_bt2020_linear == pytest.approx(peak, rel=2e-6)
    assert analysis.robust_peak_bt2020_linear == pytest.approx(robust, rel=2e-6)


def test_hdr_headroom_classification_uses_strict_one_point_zero_boundary() -> None:
    at_boundary = np.full((1, 1, 3), 1.0, dtype=np.float32)
    above_boundary = np.full((1, 1, 3), np.nextafter(np.float32(1.0), np.float32(2.0)), dtype=np.float32)

    assert classify_hdr(at_boundary, {}, ".png").classification == HDRClassification.SDR_ONLY
    analysis = classify_hdr(above_boundary, {}, ".png")
    assert analysis.classification == HDRClassification.HDR_TRUE
    assert analysis.peak_linear > 1.0


def test_linear_unconfirmed_when_linear_metadata_has_no_headroom() -> None:
    image = np.ones((2, 2, 3), dtype=np.float32) * 0.9
    analysis = classify_hdr(image, {"transfer_function": "LINEAR"}, ".tif")
    assert analysis.classification == HDRClassification.HDR_LINEAR_UNCONFIRMED
    assert analysis.needs_color_override is True


def test_developed_camera_raw_does_not_request_color_override_when_peak_is_below_one() -> None:
    image = np.ones((2, 2, 3), dtype=np.float32) * 0.9
    analysis = classify_hdr(
        image,
        {
            "transfer_function": "LINEAR",
            "raw_input": True,
            "decoder_normalized_to_acescg": True,
        },
        ".arw",
    )

    assert analysis.classification == HDRClassification.HDR_LINEAR_UNCONFIRMED
    assert analysis.needs_color_override is False
    assert "Camera RAW developed to scene-linear ACEScg" in analysis.badge_message


def test_sdr_adjustments_return_display_safe_range() -> None:
    image = np.ones((4, 4, 3), dtype=np.float32) * 3.0
    output = apply_adjustments(image, AdjustmentState(), PreviewKind.SDR)
    assert output.max() <= 1.0


@pytest.mark.parametrize("shape", [(200, 400), (400, 200), (400, 400)])
def test_preview_downsample_hard_caps_both_dimensions(shape: tuple[int, int]) -> None:
    image = np.zeros((*shape, 3), dtype=np.float32)
    result = downsample_image(image, 100)
    assert max(result.shape[:2]) == 100
    assert result.shape[0] <= 100 and result.shape[1] <= 100


def test_preview_downsample_filters_high_frequency_detail_without_losing_hdr_range() -> None:
    checker = (np.indices((256, 256)).sum(axis=0) % 2).astype(np.float32)
    image = np.stack([checker * 4.0, checker * 2.0, checker], axis=-1)

    result = downsample_image(image, 32)

    assert result.shape == (32, 32, 3)
    assert result.dtype == np.float32
    assert np.all(np.isfinite(result))
    assert float(np.min(result)) >= 0.0
    assert float(np.max(result[..., 0])) <= 4.0
    assert np.allclose(np.mean(result, axis=(0, 1)), [2.0, 1.0, 0.5], atol=0.03)
    assert float(np.std(result[..., 0])) < 0.1


def test_preview_downsample_local_range_matches_the_plain_definition() -> None:
    # The range each output pixel is limited to is the darkest and brightest
    # source value in its block and the eight blocks around it. The production
    # code computes that in whole-array steps for speed; this is the same thing
    # written out, including short last blocks and non-finite values.
    from hdr_finisher.preview import _local_range

    rng = np.random.default_rng(23)
    for _ in range(60):
        height, width = int(rng.integers(1, 40)), int(rng.integers(1, 40))
        target_h, target_w = int(rng.integers(1, height + 1)), int(rng.integers(1, width + 1))
        channel = (rng.standard_normal((height, width)) * 3).astype(np.float32)
        if rng.random() < 0.3:
            channel[rng.random((height, width)) < 0.1] = np.nan
        block = max(1, int(np.ceil(max(height / target_h, width / target_w))))
        block_rows, block_columns = -(-height // block), -(-width // block)
        expected = []
        for reduce in (np.minimum, np.maximum):
            coarse = np.empty((block_rows, block_columns), dtype=np.float32)
            for row in range(block_rows):
                for column in range(block_columns):
                    cell = channel[row * block:(row + 1) * block, column * block:(column + 1) * block]
                    coarse[row, column] = reduce.reduce(cell, axis=None)
            padded = np.pad(coarse, 1, mode="edge")
            spread = coarse.copy()
            for row_shift in range(3):
                for column_shift in range(3):
                    spread = reduce(spread, padded[row_shift:row_shift + block_rows, column_shift:column_shift + block_columns])
            rows = np.minimum(((np.arange(target_h) + 0.5) * height / target_h).astype(np.intp) // block, block_rows - 1)
            columns = np.minimum(((np.arange(target_w) + 0.5) * width / target_w).astype(np.intp) // block, block_columns - 1)
            expected.append(spread[np.ix_(rows, columns)])

        low, high = _local_range(channel, target_w, target_h)

        np.testing.assert_array_equal(low, expected[0])
        np.testing.assert_array_equal(high, expected[1])


def test_preview_downsample_parallel_channels_match_the_sequential_path(monkeypatch: pytest.MonkeyPatch) -> None:
    # Phase 5 carry-over: a large cold level resizes its three channels on a
    # small thread pool, because the first progress tick otherwise waits for a
    # whole channel. The result must be bit-identical either way.
    import hdr_finisher.preview as preview_module

    rng = np.random.default_rng(11)
    image = rng.random((1600, 1400, 3), dtype=np.float32)
    observed: list[tuple[int, int]] = []

    parallel = downsample_image(image, 512, progress=lambda done, total: observed.append((done, total)))

    monkeypatch.setattr(preview_module, "PARALLEL_CHANNEL_MIN_PIXELS", 10**12)
    sequential = downsample_image(image, 512)

    np.testing.assert_array_equal(parallel, sequential)
    assert sorted(observed) == [(1, 3), (2, 3), (3, 3)]
    assert observed[-1] == (3, 3)


def test_sdr_export_quantization_returns_uint8() -> None:
    image = np.ones((2, 2, 3), dtype=np.float32) * 0.5
    quantized = _linear_to_srgb8(image)
    assert quantized.dtype == np.uint8
    assert quantized.max() <= 255


def test_hdr_export_quantization_returns_10bit() -> None:
    image = np.ones((2, 2, 3), dtype=np.float32) * 4.0
    quantized = _linear_to_pq_rgb10(image)
    assert quantized.dtype == np.uint16
    assert quantized.max() <= 1023
    assert quantized.min() >= 0


def test_hdr_yuv_conversion_keeps_gray_chroma_neutral() -> None:
    image = np.ones((2, 2, 3), dtype=np.float32) * 0.5
    quantized = _linear_to_bt2020_pq_yuv10(image)
    assert quantized.dtype == np.uint16
    assert np.all(quantized[..., 0] >= 64)
    assert np.all(quantized[..., 0] <= 940)
    assert np.all(quantized[..., 1] == 512)
    assert np.all(quantized[..., 2] == 512)


def test_normalize_srgb_to_acescg_applies_real_transform() -> None:
    image = np.array([[[1.0, 0.0, 0.0]]], dtype=np.float32)
    normalized = normalize_to_acescg(image, "sRGB", None)
    assert normalized.dtype == np.float32
    assert normalized[0, 0, 0] < 1.0
    assert normalized[0, 0, 1] > 0.0


def test_explicit_srgb_transfer_is_decoded_before_acescg_conversion() -> None:
    image = np.full((1, 1, 3), 0.5, dtype=np.float32)
    implicit = normalize_to_acescg(image, "sRGB", None)
    explicit = normalize_to_acescg(image, "sRGB", "sRGB")

    np.testing.assert_allclose(explicit, implicit, rtol=1e-6, atol=1e-6)
    assert float(explicit.mean()) == pytest.approx(0.214, abs=0.002)


def test_unidentified_linear_pixels_are_not_assumed_to_be_srgb() -> None:
    image = np.array([[[0.25, 0.5, 2.0]]], dtype=np.float32)
    normalized = normalize_to_acescg(image, None, "LINEAR")
    np.testing.assert_array_equal(normalized, image)


def test_normalize_pq_bt2020_to_acescg_creates_hdr_headroom() -> None:
    image = np.ones((1, 1, 3), dtype=np.float32) * 0.75
    normalized = normalize_to_acescg(image, "BT.2020", "PQ")
    assert normalized.dtype == np.float32
    # PQ is absolute: 0.75 is about 983 nits, normalized against 203-nit white.
    assert normalized[0, 0, 0] == pytest.approx(0.872, abs=0.002)


def test_normalize_acescg_linear_is_passthrough() -> None:
    image = np.array([[[0.25, 0.5, 1.0]]], dtype=np.float32)
    normalized = normalize_to_acescg(image, "ACEScg", "LINEAR")
    assert np.allclose(normalized, image)


def test_heif_aux_metadata_flags_encoded_warning() -> None:
    image = np.ones((2, 2, 3), dtype=np.float32) * 0.3
    analysis = classify_hdr(image, {"heif_aux_types": ["urn:com:apple:photo:2020:aux:hdrgainmap"]}, ".heic")
    assert analysis.classification == HDRClassification.HDR_ENCODED
    assert analysis.needs_color_override is True


APPLE_GAINMAP_AUX = "urn:com:apple:photo:2020:aux:hdrgainmap"


def test_heic_without_a_gain_map_is_not_reported_as_probable_hdr() -> None:
    # Semantic mattes and linear thumbnails ride along with ordinary SDR
    # portraits, so auxiliary images alone must not imply HDR content.
    image = np.ones((2, 2, 3), dtype=np.float32) * 0.5
    analysis = classify_hdr(
        image,
        {
            "heif_aux_types": [
                "urn:com:apple:photo:2020:aux:semanticskymatte",
                "tag:apple.com,2023:photo:aux:linearthumbnail",
            ]
        },
        ".heic",
    )
    assert analysis.classification == HDRClassification.SDR_ONLY


def test_undecodable_heic_gain_map_reports_the_decoder_reason() -> None:
    image = np.ones((2, 2, 3), dtype=np.float32) * 0.5
    analysis = classify_hdr(
        image,
        {
            "heif_aux_types": [APPLE_GAINMAP_AUX],
            "apple_hdr_headroom": 4.3,
            "apple_hdr_gainmap_error": "Only 8-bit AUX images are currently supported.",
        },
        ".heic",
    )
    assert analysis.classification == HDRClassification.HDR_ENCODED
    assert "Only 8-bit AUX images" in analysis.badge_message
    assert "not implemented" not in analysis.badge_message


@pytest.mark.parametrize("manual", [False, True])
def test_heic_gain_map_without_headroom_metadata_names_the_missing_metadata(manual) -> None:
    image = np.ones((2, 2, 3), dtype=np.float32) * 0.5
    metadata = {"heif_aux_types": [APPLE_GAINMAP_AUX]}
    if manual:
        metadata.update(user_override={"color_space": "sRGB", "transfer_function": "sRGB"},
                        transfer_function="sRGB", needs_color_override=False)
    analysis = classify_hdr(image, metadata, ".heic")
    assert analysis.classification == HDRClassification.HDR_ENCODED
    assert analysis.needs_color_override is True
    assert "headroom metadata" in analysis.badge_message


def test_applied_gain_map_on_a_dark_frame_is_never_called_unimplemented() -> None:
    # The HDR_TRUE branch requires a peak above 1.0, so a correctly processed
    # dark capture falls past it and must not claim the gain map was skipped.
    image = np.ones((2, 2, 3), dtype=np.float32) * 0.5
    analysis = classify_hdr(
        image,
        {
            "heif_aux_types": [APPLE_GAINMAP_AUX],
            "apple_hdr_headroom": 4.3,
            "apple_hdr_gainmap_applied": True,
            "transfer_function": "LINEAR",
        },
        ".heic",
    )
    assert analysis.classification == HDRClassification.HDR_LINEAR_UNCONFIRMED
    assert "not implemented" not in analysis.badge_message


def test_compute_apple_headroom_returns_hdr_scale() -> None:
    headroom = _compute_apple_headroom(1.0, 0.3405120511)
    assert headroom > 4.0


def test_apply_apple_hdr_gainmap_increases_highlight_energy() -> None:
    base = np.ones((2, 2, 3), dtype=np.float32) * 0.5
    gainmap = np.ones((2, 2), dtype=np.float32)
    combined = _apply_apple_hdr_gainmap_linear_in_place(_srgb_eotf_float32(base), gainmap, 4.5)
    assert combined.shape == base.shape
    assert combined.max() > 0.5


def test_sdr_curves_apply_only_to_sdr_branch() -> None:
    image = np.ones((1, 1, 3), dtype=np.float32) * 0.5
    adjustments = AdjustmentState.model_validate(
        {
            "hdr": {"exposure": 0, "highlight_section_enabled": False, "blacks": 0, "white_balance_kelvin": 6500, "tint": 0},
            "sdr": {
                "exposure": 0,
                "blacks": 0,
                "contrast": 0,
                "luma_curve": [[0.0, 0.0], [0.18, 0.2], [0.45, 0.35], [0.72, 0.55], [1.0, 0.8]],
                "red_curve": [[0.0, 0.0], [0.25, 0.25], [0.5, 0.5], [0.75, 0.75], [1.0, 1.0]],
                "green_curve": [[0.0, 0.0], [0.25, 0.25], [0.5, 0.5], [0.75, 0.75], [1.0, 1.0]],
                "blue_curve": [[0.0, 0.0], [0.25, 0.25], [0.5, 0.5], [0.75, 0.75], [1.0, 1.0]],
            },
        }
    )

    sdr_output = apply_adjustments(image, adjustments, PreviewKind.SDR, include_output_highlight_compression=False)
    baseline_sdr_adjustments = adjustments.model_copy(deep=True)
    baseline_sdr_adjustments.sdr.luma_curve = SDRAdjustments().luma_curve
    baseline_sdr = apply_adjustments(image, baseline_sdr_adjustments, PreviewKind.SDR, include_output_highlight_compression=False)
    hdr_output = apply_adjustments(image, adjustments, PreviewKind.HDR)
    baseline_hdr = apply_adjustments(image, AdjustmentState(), PreviewKind.HDR)

    assert float(np.max(np.abs(sdr_output - baseline_sdr))) > 0.02
    assert np.allclose(hdr_output, baseline_hdr)


def test_hdr_curves_can_bias_individual_channels() -> None:
    image = np.array([[[2.0, 1.0, 1.0]]], dtype=np.float32)
    adjustments = AdjustmentState.model_validate(
        {
            "hdr": {
                "exposure": 0,
                "highlight_section_enabled": False,
                "blacks": 0,
                "white_balance_kelvin": 6500,
                "tint": 0,
                "luma_curve": [[0.0, 0.0], [0.25, 0.25], [0.5, 0.5], [0.75, 0.75], [1.0, 1.0]],
                "red_curve": [[0.0, 0.0], [0.2, 0.3], [0.45, 0.65], [0.7, 0.9], [1.0, 1.0]],
                "green_curve": [[0.0, 0.0], [0.2, 0.2], [0.45, 0.45], [0.7, 0.65], [1.0, 0.9]],
                "blue_curve": [[0.0, 0.0], [0.2, 0.2], [0.45, 0.45], [0.7, 0.65], [1.0, 0.9]],
            },
            "sdr": {"exposure": 0, "blacks": 0, "contrast": 0},
        }
    )

    output = apply_adjustments(image, adjustments, PreviewKind.HDR)
    assert output[0, 0, 0] > output[0, 0, 1]


def test_hdr_branch_curves_do_not_affect_sdr_branch() -> None:
    image = np.ones((2, 2, 3), dtype=np.float32) * 0.5
    baseline = apply_adjustments(image, AdjustmentState(), PreviewKind.SDR)
    adjustments = AdjustmentState.model_validate(
        {
            "hdr": {
                "luma_curve": [[0.0, 0.0], [0.4, 0.08], [1.0, 0.08]],
            },
        }
    )

    output = apply_adjustments(image, adjustments, PreviewKind.SDR)
    assert np.allclose(output, baseline)


def test_all_hdr_lane_controls_are_isolated_from_manual_sdr_fallback() -> None:
    image = np.array([[[0.05, 0.18, 0.5], [1.0, 4.0, 20.0]]], dtype=np.float32)
    baseline = apply_adjustments(image, AdjustmentState(), PreviewKind.SDR)
    adjustments = AdjustmentState.model_validate(
        {
            "hdr": {
                "exposure": 1.5,
                "highlight_compression_mode": "soft_ceiling",
                "highlight_compression_softness": 75,
                "blacks": 20,
                "shadows": 20,
                "midtones": -30,
                "highlights": 25,
                "contrast": 0.5,
                "contrast_pivot": 0.3,
                "white_balance_kelvin": 11000,
                "tint": 0.8,
                "luma_curve": [[0.0, 0.0], [0.5, 0.1], [1.0, 0.3]],
            }
        }
    )

    output = apply_adjustments(image, adjustments, PreviewKind.SDR)

    np.testing.assert_allclose(output, baseline, rtol=0.0, atol=0.0)


def test_all_hdr_lane_controls_are_isolated_from_manual_embedded_sdr_reference() -> None:
    scene = np.ones((1, 3, 3), dtype=np.float32) * 4.0
    reference = np.repeat(np.array([0.1, 0.5, 0.9], dtype=np.float32).reshape(1, -1, 1), 3, axis=2)
    baseline = apply_adjustments(scene, AdjustmentState(), PreviewKind.SDR, sdr_reference_image=reference)
    adjustments = AdjustmentState.model_validate(
        {
            "hdr": {
                "exposure": -2.0,
                "highlight_compression_mode": "soft_ceiling",
                "highlight_compression_softness": 100,
                "blacks": -25,
                "shadows": -40,
                "midtones": 60,
                "highlights": -30,
                "contrast": -0.7,
                "white_balance_kelvin": 2500,
                "tint": -0.9,
            }
        }
    )

    output = apply_adjustments(scene, adjustments, PreviewKind.SDR, sdr_reference_image=reference)

    np.testing.assert_allclose(output, baseline, rtol=0.0, atol=0.0)


def test_sdr_branch_curves_do_not_affect_hdr_branch() -> None:
    image = np.ones((2, 2, 3), dtype=np.float32) * 0.5
    baseline = apply_adjustments(image, AdjustmentState(), PreviewKind.HDR)
    adjustments = AdjustmentState.model_validate(
        {
            "sdr": {
                "luma_curve": [[0.0, 0.0], [0.4, 0.08], [1.0, 0.08]],
            },
        }
    )

    output = apply_adjustments(image, adjustments, PreviewKind.HDR)
    assert np.allclose(output, baseline)


def test_variable_point_curves_are_supported() -> None:
    image = np.ones((2, 2, 3), dtype=np.float32) * 0.5
    adjustments = AdjustmentState.model_validate(
        {
            "sdr": {
                "luma_curve": [[0.0, 0.0], [0.2, 0.12], [0.5, 0.35], [0.7, 0.55], [0.9, 0.72], [1.0, 0.85]],
            }
        }
    )

    output = apply_adjustments(image, adjustments, PreviewKind.SDR)
    assert output.mean() < apply_adjustments(image, AdjustmentState(), PreviewKind.SDR).mean()


def test_sdr_shadows_and_highlights_target_their_tones() -> None:
    # Highlight compression is off and the brightest grey stays below display
    # white: otherwise that grey is the measured peak, Peak Fit pins it at white
    # with or without Gain, and the comparison is left to float rounding.
    image = np.array([[[0.01, 0.01, 0.01], [0.06, 0.06, 0.06], [0.12, 0.12, 0.12]]], dtype=np.float32)
    off = {"highlight_section_enabled": False}
    lifted = apply_adjustments(image, AdjustmentState.model_validate({"sdr": {**off, "shadows": 40}}), PreviewKind.SDR)
    gained = apply_adjustments(image, AdjustmentState.model_validate({"sdr": {**off, "highlights": 60}}), PreviewKind.SDR)
    baseline = apply_adjustments(image, AdjustmentState.model_validate({"sdr": off}), PreviewKind.SDR)

    assert lifted[0, 0].mean() - baseline[0, 0].mean() > lifted[0, 2].mean() - baseline[0, 2].mean()
    assert gained[0, 2].mean() - baseline[0, 2].mean() > gained[0, 0].mean() - baseline[0, 0].mean()


def test_hdr_contrast_pivot_keeps_middle_gray_near_stable() -> None:
    image = np.array([[[0.1845, 0.1845, 0.1845], [2.0, 2.0, 2.0]]], dtype=np.float32)
    output = apply_adjustments(image, AdjustmentState.model_validate({"hdr": {"contrast": 0.5, "contrast_pivot": 0.1845}}), PreviewKind.HDR)

    assert abs(float(output[0, 0].mean()) - 0.1845) < 0.02
    assert output[0, 1].mean() > image[0, 1].mean()


def test_false_color_overlay_returns_rgba_pixels() -> None:
    image = np.ones((4, 4, 3), dtype=np.float32) * 2.0
    adjustments = AdjustmentState.model_validate(
        {
            "shared": {
                "overlay_mode": "false_color",
                "overlay_opacity": 0.7,
            }
        }
    )

    overlay = build_overlay_rgba(image, adjustments, PreviewKind.HDR)
    assert overlay.shape == (4, 4, 4)
    assert overlay.dtype == np.uint8
    assert overlay[..., 3].max() > 0


@pytest.mark.parametrize(("opacity", "expected_alpha"), [(0.1, 26), (0.5, 128), (1.0, 255)])
def test_false_color_alpha_is_uniform_at_requested_opacity(opacity: float, expected_alpha: int) -> None:
    image = np.array([[[0.001, 0.001, 0.001], [40.0, 40.0, 40.0]]], dtype=np.float32)
    adjustments = AdjustmentState.model_validate(
        {"shared": {"overlay_mode": "false_color", "overlay_opacity": opacity}}
    )

    overlay = build_overlay_rgba(image, adjustments, PreviewKind.HDR)

    assert np.all(overlay[..., 3] == expected_alpha)


def test_false_color_at_full_opacity_fully_replaces_image_including_edges() -> None:
    image = np.array(
        [
            [[0.001, 0.001, 0.001], [0.05, 0.05, 0.05], [0.2, 0.2, 0.2], [1.0, 1.0, 1.0]],
            [[2.0, 2.0, 2.0], [4.0, 4.0, 4.0], [10.0, 10.0, 10.0], [40.0, 40.0, 40.0]],
        ],
        dtype=np.float32,
    )
    overlay = build_overlay_rgba(
        image,
        AdjustmentState.model_validate({"shared": {"overlay_mode": "false_color", "overlay_opacity": 1.0}}),
        PreviewKind.HDR,
    )
    base = np.arange(image.size, dtype=np.uint8).reshape(image.shape)
    alpha = overlay[..., 3:4].astype(np.uint16)
    composited = (
        (
            overlay[..., :3].astype(np.uint16) * alpha
            + base.astype(np.uint16) * (255 - alpha)
            + 127
        )
        // 255
    ).astype(np.uint8)

    assert np.all(overlay[..., 3] == 255)
    assert np.array_equal(composited, overlay[..., :3])
    assert np.array_equal(composited[0, 0], overlay[0, 0, :3])
    assert np.array_equal(composited[-1, -1], overlay[-1, -1, :3])


def test_new_projects_use_half_opacity_without_overriding_saved_values() -> None:
    assert AdjustmentState().shared.overlay_opacity == 0.5
    restored = AdjustmentState.model_validate({"shared": {"overlay_opacity": 0.72}})
    assert restored.shared.overlay_opacity == 0.72


def test_zebra_overlay_is_transparent_below_threshold() -> None:
    image = np.ones((4, 4, 3), dtype=np.float32) * 0.17
    adjustments = AdjustmentState.model_validate(
        {
            "shared": {
                "overlay_mode": "zebra",
                "overlay_opacity": 0.8,
                "overlay_threshold": 200.0,
            }
        }
    )

    overlay = build_overlay_rgba(image, adjustments, PreviewKind.HDR)
    assert overlay.shape == (4, 4, 4)
    assert np.all(overlay[..., 3] == 0)


def test_overlay_opacity_step_changes_alpha_gradually() -> None:
    image = np.ones((4, 4, 3), dtype=np.float32) * 2.0
    baseline = build_overlay_rgba(
        image,
        AdjustmentState.model_validate({"shared": {"overlay_mode": "zebra", "overlay_opacity": 0.72}}),
        PreviewKind.HDR,
    )
    stepped = build_overlay_rgba(
        image,
        AdjustmentState.model_validate({"shared": {"overlay_mode": "zebra", "overlay_opacity": 0.73}}),
        PreviewKind.HDR,
    )

    assert 1 <= int(stepped[..., 3].max()) - int(baseline[..., 3].max()) <= 4


def test_zebra_threshold_step_moves_cutoff_without_invalid_alpha() -> None:
    levels = np.linspace(0.15, 0.25, 32, dtype=np.float32)
    image = np.repeat(levels.reshape(1, -1, 1), 3, axis=2)
    baseline = build_overlay_rgba(
        image,
        AdjustmentState.model_validate({"shared": {"overlay_mode": "zebra", "overlay_threshold": 100.0}}),
        PreviewKind.HDR,
    )
    stepped = build_overlay_rgba(
        image,
        AdjustmentState.model_validate({"shared": {"overlay_mode": "zebra", "overlay_threshold": 105.0}}),
        PreviewKind.HDR,
    )

    assert np.count_nonzero(stepped[..., 3]) <= np.count_nonzero(baseline[..., 3])
    assert stepped[..., 3].dtype == np.uint8


def test_export_quality_slider_bounds_are_enforced() -> None:
    assert ExportSettings(quality=1).quality == 1
    assert ExportSettings(quality=100).quality == 100
    with pytest.raises(ValueError):
        ExportSettings(quality=0)
    with pytest.raises(ValueError):
        ExportSettings(quality=101)


def test_jpegxl_precision_defaults_to_twelve_bit_and_excludes_eight_bit() -> None:
    assert ExportSettings().jpegxl_precision == "uint12"
    for precision in ("uint10", "uint12", "uint16", "float16", "float32"):
        assert ExportSettings(jpegxl_precision=precision).jpegxl_precision == precision
    with pytest.raises(ValueError):
        ExportSettings(jpegxl_precision="uint8")


def test_hdr_scope_reports_reference_nits_and_stats() -> None:
    image = np.ones((8, 8, 3), dtype=np.float32) * 1.8
    scope = build_scope(image, AdjustmentState(), PreviewKind.HDR)
    assert scope.scope_type == "reference_nits_histogram"
    assert scope.x_axis == "reference_nits_log10"
    assert len(scope.guides) >= 5
    assert any(stat.label == "Peak (preview)" for stat in scope.stats)
    assert len(scope.bin_edges) == 257
    assert any(channel.name == "Y" for channel in scope.channels)


def test_hdr_scope_zoom_defaults_to_4000_nits_and_can_cover_full_pq_range() -> None:
    levels_nits = np.array([4000.0, 6000.0, 10000.0], dtype=np.float32)
    levels = levels_nits * np.float32(0.18 / 203.0)
    image = np.repeat(levels.reshape(1, 3, 1), 3, axis=2)
    default_scope = build_scope(
        image,
        AdjustmentState(hdr=HDRAdjustments()),
        PreviewKind.HDR,
    )
    scope = build_scope(
        image,
        AdjustmentState(hdr=HDRAdjustments()),
        PreviewKind.HDR,
        max_nits=10000,
    )
    luma = next(channel for channel in scope.channels if channel.name == "Y")
    populated_bins = np.flatnonzero(np.asarray(luma.bins))

    assert default_scope.bin_edges[-1] == pytest.approx(4000.0, rel=1e-5)
    assert all(guide.value <= 4000.0 for guide in default_scope.guides)
    assert scope.bin_edges[-1] == pytest.approx(10000.0, rel=1e-5)
    assert len(populated_bins) == 3
    assert any(guide.value == 10000.0 for guide in scope.guides)


def test_hdr_scope_can_zoom_to_1000_nits() -> None:
    levels_nits = np.array([100.0, 203.0, 1000.0, 4000.0], dtype=np.float32)
    levels = levels_nits * np.float32(0.18 / 203.0)
    image = np.repeat(levels.reshape(1, 4, 1), 3, axis=2)

    scope = build_scope(
        image,
        AdjustmentState(hdr=HDRAdjustments()),
        PreviewKind.HDR,
        max_nits=1000,
    )

    assert scope.bin_edges[-1] == pytest.approx(1000.0, rel=1e-5)
    assert all(guide.value <= 1000.0 for guide in scope.guides)
    assert any(guide.value == 1000.0 for guide in scope.guides)


def test_reference_nits_anchor_matches_prd_values() -> None:
    image = np.array([[[0.18, 0.18, 0.18], [1.8, 1.8, 1.8]]], dtype=np.float32)
    nits = _rgb_to_reference_nits(image)
    assert np.allclose(nits[0, 0], 203.0)
    assert np.allclose(nits[0, 1], 2030.0)


def test_reference_nits_uses_acescg_ap1_luminance_coefficients() -> None:
    image = np.array([[[0.18, 0.0, 0.0]]], dtype=np.float32)
    nits = _rgb_to_reference_nits(image)
    assert nits[0, 0] == pytest.approx(0.2722287 * 203.0, rel=1e-6)


def test_hdr_scope_threshold_percentages_for_known_luminance() -> None:
    levels_nits = np.array([50.0, 150.0, 500.0, 2000.0], dtype=np.float32)
    image = np.repeat((levels_nits * np.float32(0.18 / 203.0)).reshape(2, 2, 1), 3, axis=2)
    adjustments = AdjustmentState(hdr=HDRAdjustments())
    scope = build_scope(image, adjustments, PreviewKind.HDR)
    stats = {stat.label: stat.value for stat in scope.stats}
    assert stats["Peak (preview)"] == "2000 nit"
    assert stats["Brightest 1%"] == "1955 nit"
    assert stats["Median brightness"] == "325.0 nit"
    assert stats["Above reference white"] == "50.00%"
    assert stats["% > 1000 nit"] == "25.00%"
    assert len(stats) == 5


def test_hdr_scope_thresholds_exclude_values_exactly_on_each_guide() -> None:
    guide_nits = np.array([100.0, 203.0, 1000.0], dtype=np.float32)
    levels = guide_nits * np.float32(0.18 / 203.0)
    image = np.repeat(levels.reshape(1, 3, 1), 3, axis=2)
    scope = build_scope(
        image,
        AdjustmentState(hdr=HDRAdjustments()),
        PreviewKind.HDR,
    )
    stats = {stat.label: stat.value for stat in scope.stats}

    assert stats["Above reference white"] == "33.33%"
    assert stats["% > 1000 nit"] == "0.00%"


@pytest.mark.parametrize("mode", list(ScopeMode))
def test_scope_readouts_use_project_white_and_reported_display_peak(mode) -> None:
    nits = np.array([50, 150, 300, 450, 1200], dtype=np.float32)
    image = np.repeat((nits * np.float32(0.18 / 100)).reshape(1, 5, 1), 3, axis=2)
    scope = build_scope_from_processed(
        image, PreviewKind.HDR, mode, bins=64, color_context=RenderColorContext(100),
        display_peak_nits=445.25,
    )
    stats = {stat.label: stat.value for stat in scope.stats}
    assert stats["Above reference white"] == "80.00%"
    assert stats["% > 445.25 nit"] == "40.00%"

    sdr_image = np.ones((1, 101, 3), dtype=np.float32) * 0.1
    sdr_image[:, -3:] = 0.5
    sdr = build_scope_from_processed(sdr_image, PreviewKind.SDR, mode, bins=64)
    sdr_stats = {stat.label: stat.value for stat in sdr.stats}
    assert list(sdr_stats) == ["Peak (preview)", "Brightest 1%", "Median brightness"]
    assert sdr_stats["Brightest 1%"] == ("0.500" if mode == ScopeMode.VECTORSCOPE else "0.735")
    assert sdr_stats["Median brightness"] == ("0.100" if mode == ScopeMode.VECTORSCOPE else "0.349")


def test_sdr_scope_reports_normalized_histogram() -> None:
    image = np.ones((8, 8, 3), dtype=np.float32) * 0.5
    scope = build_scope(image, AdjustmentState(), PreviewKind.SDR)
    assert scope.scope_type == "normalized_histogram"
    assert scope.x_axis == "normalized"
    assert len(scope.guides) == 3
    assert any(channel.name == "Y" for channel in scope.channels)


def test_hdr_waveform_reports_density_grid() -> None:
    image = np.linspace(0.18, 3.6, 32, dtype=np.float32)
    image = np.tile(image, (16, 1))
    image = np.stack([image, image, image], axis=-1)
    scope = build_scope(image, AdjustmentState(), PreviewKind.HDR, ScopeMode.WAVEFORM)
    assert scope.scope_type == "reference_nits_waveform"
    assert scope.channels[0].bins == []
    assert len(scope.channels[0].grid) == 256
    assert len(scope.channels[0].grid[0]) > 0
    assert any(channel.name == "Y" for channel in scope.channels)


def test_hdr_waveform_places_bright_columns_higher_than_dark_columns() -> None:
    image = np.ones((8, 8, 3), dtype=np.float32) * 0.18
    image[:, 4:, :] = 1.8
    adjustments = AdjustmentState(hdr=HDRAdjustments())
    scope = build_scope(image, adjustments, PreviewKind.HDR, ScopeMode.WAVEFORM, bins=16, waveform_columns=8)
    y_grid = np.array(next(channel.grid for channel in scope.channels if channel.name == "Y"))
    first_half_row = int(np.argmax(y_grid[:, :4].sum(axis=1)))
    second_half_row = int(np.argmax(y_grid[:, 4:].sum(axis=1)))
    assert second_half_row > first_half_row


def test_waveform_aggregates_every_source_pixel_into_horizontal_strips() -> None:
    image = np.ones((12, 100, 3), dtype=np.float32) * 0.18
    scope = build_scope(
        image,
        AdjustmentState(hdr=HDRAdjustments()),
        PreviewKind.HDR,
        ScopeMode.WAVEFORM,
        bins=16,
        waveform_columns=10,
    )
    red_grid = np.array(next(channel.grid for channel in scope.channels if channel.name == "R"))
    assert red_grid.shape == (16, 10)
    assert int(red_grid.sum()) == image.shape[0] * image.shape[1]


def test_vectorscope_aggregates_every_pixel_into_compact_chroma_grid() -> None:
    image = np.zeros((12, 16, 3), dtype=np.float32)
    image[:, :8, 0] = 0.8
    image[:, 8:, 2] = 0.8
    scope = build_scope(image, AdjustmentState(), PreviewKind.SDR, ScopeMode.VECTORSCOPE, bins=32)
    grid = np.asarray(scope.channels[0].grid)
    assert scope.scope_type == "vectorscope"
    assert grid.shape == (32, 32)
    assert int(grid.sum()) == image.shape[0] * image.shape[1]
    assert np.count_nonzero(grid) >= 2


def _vectorscope_target_cell(kr: float, kb: float, channel: str, bins: int) -> tuple[int, int]:
    signal = {
        "R": np.array([1.0, 0.0, 0.0]),
        "G": np.array([0.0, 1.0, 0.0]),
        "B": np.array([0.0, 0.0, 1.0]),
    }[channel]
    y = kr * signal[0] + (1.0 - kr - kb) * signal[1] + kb * signal[2]
    u = np.clip(0.5 + (signal[2] - y) / (2.0 * (1.0 - kb)), 0.0, 1.0)
    v = np.clip(0.5 + (signal[0] - y) / (2.0 * (1.0 - kr)), 0.0, 1.0)
    return min(bins - 1, int(v * bins)), min(bins - 1, int(u * bins))


def test_sdr_vectorscope_places_encoded_primaries_on_standard_rec709_targets() -> None:
    bins = 256
    image = np.array([[[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]]], dtype=np.float32)
    scope = build_scope_from_processed(image, PreviewKind.SDR, ScopeMode.VECTORSCOPE, bins=bins)
    grid = np.asarray(scope.channels[0].grid)

    for channel in ("R", "G", "B"):
        row, column = _vectorscope_target_cell(0.2126, 0.0722, channel, bins)
        assert grid[row, column] == 1


def test_hdr_vectorscope_uses_pq_rec2020_signal_and_standard_primary_targets() -> None:
    bins = 256
    # One scene-linear unit is project reference white / 0.18. This value maps
    # to 10,000 nits and therefore PQ code value 1.0.
    pq_peak_linear = np.float32(10000.0 * 0.18 / 203.0)
    linear_bt2020 = np.eye(3, dtype=np.float32)[None, ...] * pq_peak_linear
    acescg = linear_bt2020_to_acescg(linear_bt2020)
    scope = build_scope_from_processed(acescg, PreviewKind.HDR, ScopeMode.VECTORSCOPE, bins=bins)
    grid = np.asarray(scope.channels[0].grid)

    for channel in ("R", "G", "B"):
        row, column = _vectorscope_target_cell(0.2627, 0.0593, channel, bins)
        assert grid[row, column] == 1


def test_hdr_vectorscope_compands_ordinary_scene_linear_exr_chroma_out_of_center() -> None:
    bins = 256
    linear_bt2020 = np.array([[[0.18, 0.0, 0.0]]], dtype=np.float32)
    acescg = linear_bt2020_to_acescg(linear_bt2020)
    scope = build_scope_from_processed(acescg, PreviewKind.HDR, ScopeMode.VECTORSCOPE, bins=bins)
    grid = np.asarray(scope.channels[0].grid)
    row, column = np.argwhere(grid > 0)[0]

    assert row / (bins - 1) > 0.75
    assert column / (bins - 1) < 0.45


def test_sdr_source_has_predictable_internal_hdr_scope_anchor() -> None:
    image = np.ones((4, 4, 3), dtype=np.float32) * 0.18
    analysis = classify_hdr(image, {}, ".png")
    scope = build_scope(image, AdjustmentState(), PreviewKind.HDR)
    stats = {stat.label: stat.value for stat in scope.stats}
    assert analysis.classification == HDRClassification.SDR_ONLY
    assert stats["Peak (preview)"] == "203.0 nit"
