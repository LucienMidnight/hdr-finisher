from __future__ import annotations

from typing import Any, Callable
from time import perf_counter

import numpy as np

from .import_bands import run_bands

from .color import acescg_to_linear_bt2020, compute_peak_stops, detect_transfer_function
from .models import HDRAnalysis, HDRClassification, SourceLatitude


def classify_hdr(
    image: np.ndarray,
    metadata: dict[str, Any],
    suffix: str,
    *,
    cancelled: Callable[[], bool] | None = None,
) -> HDRAnalysis:
    measured_at = perf_counter()
    peak = float(np.max(image)) if image.size else 0.0
    timings = {"maximum": (perf_counter()-measured_at)*1000}
    if image.size and image.ndim >= 3 and image.shape[-1] >= 3:
        measured_at = perf_counter()
        peak_luma, robust_peak_luma = _luma_peaks(image, cancelled=cancelled)
        timings["luminance"] = (perf_counter()-measured_at)*1000
        measured_at = perf_counter()
        robust_peak = _robust_channel_peak(image)
        timings["robust_channel"] = (perf_counter()-measured_at)*1000
        measured_at = perf_counter()
        peak_bt2020, robust_peak_bt2020 = _bt2020_channel_peaks(image, cancelled=cancelled)
        timings["bt2020"] = (perf_counter()-measured_at)*1000
    else:
        peak_luma = peak
        robust_peak_luma = peak
        robust_peak = peak
        peak_bt2020 = peak
        robust_peak_bt2020 = peak
    metadata["analysis_timings_ms"] = timings
    transfer = detect_transfer_function(metadata, suffix)
    linear_hint = transfer == "LINEAR"
    encoded_hint = transfer in {"PQ", "HLG"}
    needs_override = bool(metadata.get("needs_color_override"))
    # The loader clears this flag only after accepting a manual interpretation.
    # Confirmation heuristics must not undo it; decode failures below still gate.
    manual_interpretation_accepted = bool(
        (metadata.get("user_override") or {}).get("color_space")
        and (metadata.get("transfer_function") or transfer)
        and metadata.get("needs_color_override") is False
    )
    developed_camera_raw = bool(
        metadata.get("raw_input") and metadata.get("decoder_normalized_to_acescg")
    )
    heif_aux_types = metadata.get("heif_aux_types") or []
    gainmap_applied = bool(
        metadata.get("apple_hdr_gainmap_applied") or metadata.get("gain_map_applied")
    )
    # Captures carry semantic mattes, style delta maps and linear thumbnails
    # next to the gain map, so the presence of auxiliary images says nothing
    # about HDR on its own.
    heif_gainmap_present = any(
        "hdrgainmap" in str(aux_type).lower() for aux_type in heif_aux_types
    )
    gainmap_error = metadata.get("apple_hdr_gainmap_error")

    if gainmap_applied and peak > 1.0:
        classification = HDRClassification.HDR_TRUE
        badge = f"Apple HDR gain map applied, peak {compute_peak_stops(image):.2f} stops above diffuse white."
        latitude = SourceLatitude.MEDIUM
    elif suffix in {".heic", ".heif"} and heif_gainmap_present and not gainmap_applied:
        # A gain map is present but was not applied. Name the reason rather than
        # implying the feature is missing.
        classification = HDRClassification.HDR_ENCODED
        if gainmap_error:
            badge = (
                "HEIC gain map could not be decoded, so the SDR base image is shown. "
                f"Decoder reported: {gainmap_error}"
            )
        elif metadata.get("apple_hdr_headroom") is None:
            badge = (
                "HEIC gain map found, but the Apple headroom metadata required to "
                "apply it is missing. Showing the SDR base image."
            )
        else:
            badge = (
                "HEIC gain map found but not applied. Showing the SDR base image."
            )
        needs_override = True
        latitude = SourceLatitude.NARROW
    elif suffix in {".jpg", ".jpeg"} and not encoded_hint:
        # Baseline JPEG samples are display-referred SDR. Converting saturated
        # sRGB colors to ACEScg can create tiny matrix excursions above 1.0;
        # those are gamut math, not HDR headroom. Ultra HDR JPEGs take the
        # explicit gain-map branch above.
        classification = HDRClassification.SDR_ONLY
        badge = "No HDR gain map or transfer metadata detected. Treating this JPEG as SDR."
        latitude = SourceLatitude.MEDIUM
    elif metadata.get("icc_converted_to_linear_srgb") and not metadata.get("user_override"):
        # The ICC transform produces linear samples for a
        # finished display-referred picture, not an ambiguous scene-linear file.
        classification = HDRClassification.SDR_ONLY
        kind = "JPEG XL" if metadata.get("jpegxl_input") else "TIFF"
        badge = f"Embedded {kind} ICC profile applied. Treating this picture as SDR."
        needs_override = False
        latitude = SourceLatitude.NARROW
    elif peak > 1.0:
        classification = HDRClassification.HDR_TRUE
        badge = f"True HDR detected, peak {compute_peak_stops(image):.2f} stops above diffuse white."
        latitude = SourceLatitude.WIDE
        if needs_override:
            badge += " Source color space is ambiguous; review source settings."
    elif encoded_hint:
        classification = HDRClassification.HDR_ENCODED
        badge = f"HDR encoded input detected via {transfer} metadata, peak linear value {peak:.3f}."
        latitude = SourceLatitude.WIDE
    elif linear_hint and developed_camera_raw:
        classification = HDRClassification.HDR_LINEAR_UNCONFIRMED
        badge = (
            "Camera RAW developed to scene-linear ACEScg. "
            f"Current source peak is {peak:.3f}; no color interpretation override is required."
        )
        needs_override = False
        latitude = SourceLatitude.WIDE
    elif linear_hint:
        classification = HDRClassification.HDR_LINEAR_UNCONFIRMED
        if manual_interpretation_accepted:
            badge = "Scene-linear interpretation confirmed manually; no values above 1.0 detected."
        else:
            badge = "Scene-linear file detected with no values above 1.0. Confirm whether this should be treated as HDR."
        needs_override = not manual_interpretation_accepted
        latitude = SourceLatitude.WIDE
    else:
        classification = HDRClassification.SDR_ONLY
        badge = "No HDR headroom or transfer metadata detected. Treating this file as SDR."
        latitude = SourceLatitude.NARROW if suffix in {".tif", ".tiff", ".heic", ".heif"} else SourceLatitude.MEDIUM
        if suffix in {".tif", ".tiff", ".heic", ".heif"}:
            resolved_sdr_icc = (
                transfer == "sRGB" and bool(metadata.get("icc_profile_name"))
                and metadata.get("needs_color_override") is False
                and metadata.get("color_space") in {"sRGB", "Display P3"}
            )
            needs_override = not (manual_interpretation_accepted or resolved_sdr_icc)

    return HDRAnalysis(
        classification=classification,
        peak_linear=peak,
        robust_peak_linear=robust_peak,
        peak_luma_linear=peak_luma,
        robust_peak_luma_linear=robust_peak_luma,
        peak_bt2020_linear=peak_bt2020,
        robust_peak_bt2020_linear=robust_peak_bt2020,
        peak_stops_above_diffuse_white=compute_peak_stops(image),
        source_latitude=latitude,
        needs_color_override=needs_override,
        badge_message=badge,
    )


def _luma_peaks(
    image: np.ndarray,
    *,
    maximum_quantile_samples: int = 2_000_000,
    rows: int = 256,
    cancelled: Callable[[], bool] | None = None,
) -> tuple[float, float]:
    """Return exact peak luma and a bounded-memory robust percentile."""
    coefficients = np.array([0.2722287, 0.6740818, 0.0536895], dtype=np.float32)
    height, width = image.shape[:2]
    pixels = height * width
    if pixels <= maximum_quantile_samples:
        luma = np.tensordot(image[..., :3], coefficients, axes=([-1], [0]))
        np.maximum(luma, np.float32(0.0), out=luma)
        return float(np.max(luma)), float(np.quantile(luma, 0.9999))

    stride = max(1, int(np.ceil(np.sqrt(pixels / maximum_quantile_samples))))
    sample = image[::stride, ::stride, :3]
    sample_luma = np.tensordot(sample, coefficients, axes=([-1], [0]))
    np.maximum(sample_luma, np.float32(0.0), out=sample_luma)
    robust_peak = float(np.quantile(sample_luma, 0.9999))

    exact_peak = 0.0
    strip_rows = max(1, int(rows))
    def band(start):
        if cancelled is not None and cancelled():
            raise RuntimeError("Import cancelled")
        stop = min(start + strip_rows, height)
        strip_luma = np.tensordot(
            image[start:stop, :, :3], coefficients, axes=([-1], [0])
        )
        return float(np.max(strip_luma, initial=0.0))
    for band_peak in run_bands(band, range(0, height, strip_rows)):
        exact_peak = max(exact_peak, band_peak)
    return exact_peak, robust_peak


def _robust_channel_peak(
    image: np.ndarray,
    *,
    maximum_quantile_samples: int = 2_000_000,
) -> float:
    """Return a bounded-memory robust peak of the brightest RGB channel."""
    height, width = image.shape[:2]
    pixels = height * width
    stride = max(1, int(np.ceil(np.sqrt(pixels / maximum_quantile_samples))))
    sample = image[::stride, ::stride, :3]
    channel_peak = np.max(sample, axis=-1)
    np.maximum(channel_peak, np.float32(0.0), out=channel_peak)
    return float(np.quantile(channel_peak, 0.9999))


def _bt2020_channel_peaks(
    image: np.ndarray,
    *,
    maximum_quantile_samples: int = 2_000_000,
    rows: int = 256,
    cancelled: Callable[[], bool] | None = None,
) -> tuple[float, float]:
    """Return exact and robust brightest-channel peaks in linear BT.2020."""
    height, width = image.shape[:2]
    pixels = height * width
    stride = max(1, int(np.ceil(np.sqrt(pixels / maximum_quantile_samples))))
    sample = acescg_to_linear_bt2020(image[::stride, ::stride, :3])
    sample_peak = np.max(sample, axis=-1)
    np.maximum(sample_peak, np.float32(0.0), out=sample_peak)
    robust_peak = float(np.quantile(sample_peak, 0.9999))

    exact_peak = 0.0
    strip_rows = max(1, int(rows))
    def band(start):
        if cancelled is not None and cancelled():
            raise RuntimeError("Import cancelled")
        stop = min(start + strip_rows, height)
        strip = acescg_to_linear_bt2020(image[start:stop, :, :3])
        return float(np.max(strip, initial=0.0))
    for band_peak in run_bands(band, range(0, height, strip_rows)):
        exact_peak = max(exact_peak, band_peak)
    return exact_peak, robust_peak
