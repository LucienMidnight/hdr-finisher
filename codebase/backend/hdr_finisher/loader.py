from __future__ import annotations

from pathlib import Path
from typing import Any, Callable
from io import BytesIO
from time import perf_counter

import numpy as np

from .import_defaults import calibrate_camera_raw
from .import_bands import map_import_negative

from .analysis import classify_hdr
from .denoise_quality import raw_cache_suffix
from .delivery_frames import empty_source_array, mapped_source_array, source_float32
from .color import (
    display_referred_sdr,
    sdr_file_renditions,
    detect_color_space,
    map_negative_acescg,
    detect_transfer_function,
    normalize_to_acescg_bounded,
    transform_float32_bounded,
)
from .gainmap_decoders import GainMapDecodeError, decode_avif, decode_ultrahdr_jpeg, is_ultrahdr_jpeg
from .models import SourceImageDescriptor
from .models import RawImportSettings
from .jpegxl import JPEGXLError, decode_jpegxl
from .raw_import import RAW_EXTENSIONS, RawImportError, decode_raw
from .linear_dng import DngRoute, LinearDngError, decode_linear_dng, inspect_dng
from .dng_opcodes import DngImportCancelled, DngOpcodeError


EXR_COLOR_INTEROP_SPACES = {
    # OpenColorIO color space interoperability IDs emitted by Blender 5.2.
    # Keep this allowlist exact: an unknown ID must continue to require review.
    "lin_rec709_scene": "sRGB",
    "lin_rec2020_scene": "BT.2020",
    "lin_p3d65_scene": "Display P3",
    "lin_ap1_scene": "ACEScg",
}

# Provenance for the persistent source mip cache (PRD 5.3). A recipe-specific
# change can version just the affected source identities.
SOURCE_DECODER_VERSION = "hdr-finisher-loader-tiff-icc-v9"
SOURCE_COLOR_TRANSFORM_VERSION = "acescg-signed-raw-source-v4"
BAYER_NOISE_FIT_CACHE_SUFFIX = ":bayer-noise-fit-v1"

# Display-P3 and sRGB share D65, so the hot-path linear conversion is a fixed
# float32 matrix and does not require a general-purpose colour transform.
DISPLAY_P3_TO_SRGB = np.asarray(
    [
        [1.2247453, -0.2249044, -0.0000000],
        [-0.0420581, 1.0420810, -0.0000790],
        [-0.0196423, -0.0786549, 1.0985372],
    ],
    dtype=np.float32,
)


def source_decoder_version(even_out_specks: bool, *, bayer_cleanup: bool) -> str:
    """Version the cached source pixels and measurements affected by RAW cleanup."""
    speck_suffix = ":speck-light-v1" if even_out_specks else ""
    fit_suffix = BAYER_NOISE_FIT_CACHE_SUFFIX if bayer_cleanup else ""
    return SOURCE_DECODER_VERSION + speck_suffix + fit_suffix + raw_cache_suffix()


class LoaderError(RuntimeError):
    """Raised when an image cannot be loaded."""


def load_image(
    path: Path,
    overrides: dict[str, str | None] | None = None,
    raw_import_settings: RawImportSettings | None = None,
    progress: Callable[[str, str], None] | None = None,
    cancelled: Callable[[], bool] | None = None,
    retained_session_bytes: int = 0,
    hdr_reference_white_nits: int = 203,
    library_edge: int | None = None,
    analyze_hdr: bool = True,
    exr_window: tuple[int, int, int, int] | None = None,
) -> tuple[np.ndarray, SourceImageDescriptor, dict[str, Any], Any, np.ndarray | None]:
    from .file_gate import decode_suffix
    suffix = decode_suffix(path)  # by contents when they differ from the extension
    if exr_window is not None and (suffix != ".exr" or analyze_hdr):
        raise ValueError("EXR sample windows require source-only EXR loading.")
    total_started = perf_counter()
    decode_started = perf_counter()
    try:
        _raise_if_cancelled(cancelled)
        if progress:
            progress("metadata", "Reading source metadata")
        if suffix in {".jpg", ".jpeg"} and is_ultrahdr_jpeg(path):
            image, sdr_reference_image, metadata = decode_ultrahdr_jpeg(
                path, progress=progress, cancelled=cancelled
            )
            metadata["sdr_reference_image"] = sdr_reference_image
        elif suffix == ".avif":
            image, sdr_reference_image, metadata = decode_avif(
                path, progress=progress, cancelled=cancelled
            )
            if sdr_reference_image is not None:
                metadata["sdr_reference_image"] = sdr_reference_image
        elif suffix in {".png", ".jpg", ".jpeg", ".bmp"}:
            if progress:
                progress("decoding_bitmap", "Decoding full-resolution bitmap")
            if library_edge is not None and suffix == ".png":
                from .library_reduced import png
                samples, metadata = png(path)
                image = samples.astype(np.float32)
                del samples
                image *= np.float32(1.0 / 255.0)
            elif library_edge is not None and suffix in {".jpg", ".jpeg"}:
                from .library_reduced import jpeg_open
                image, metadata = _load_with_pillow(path, draft_edge=5120, image_factory=jpeg_open)
            else:
                image, metadata = _load_with_pillow(path)
        elif suffix in {".tif", ".tiff"}:
            if progress:
                progress("decoding_tiff", "Decoding full-resolution TIFF")
            image, metadata = _load_tiff(path, library_edge=library_edge, cancelled=cancelled)
        elif suffix == ".exr":
            if progress:
                progress("decoding_exr", "Decoding full-resolution OpenEXR")
            image, metadata = _load_exr(path, cancelled=cancelled) if exr_window is None else _load_exr(
                path, cancelled=cancelled, window=exr_window)
        elif suffix in {".hdr", ".pfm"}:
            if progress:
                progress("decoding_hdr", "Decoding full-resolution floating-point image")
            image, metadata = _load_hdr_like(path)
        elif suffix in {".heic", ".heif"}:
            if progress:
                progress("decoding_heif", "Decoding full-resolution HEIF")
            image, metadata = _load_heif(path, cancelled=cancelled)
        elif suffix == ".jxl":
            if progress:
                progress("decoding_jpegxl", "Decoding full-resolution JPEG XL")
            # Manual interpretation must start from encoded samples, not from an
            # already normalized working-space image returned by the decoder.
            raw_samples = any(value is not None for value in (overrides or {}).values())
            image, metadata = decode_jpegxl(path, cancelled=cancelled, encoded_samples=raw_samples, apply_icc=not raw_samples)
            if raw_samples and metadata.get("sample_color_space"):
                metadata["color_space"] = metadata["sample_color_space"]
                metadata["transfer_function"] = metadata["sample_transfer_function"]
                metadata.pop("decoder_normalized_to_acescg", None)
                metadata.pop("decoder_reference_white_nits", None)
        elif suffix == ".dng":
            inspection = inspect_dng(path, retained_session_bytes=retained_session_bytes)
            if inspection.route is DngRoute.LINEAR_DNG:
                image, metadata = decode_linear_dng(
                    path, inspection, progress=progress, cancelled=cancelled, **({"library_edge":library_edge} if library_edge is not None else {})
                )
            elif inspection.route is DngRoute.MOSAICED_RAW_DNG:
                image, metadata = decode_raw(
                    path,
                    raw_import_settings or RawImportSettings(),
                    progress=progress,
                    cancelled=cancelled,
                    dng_inspection=inspection,
                )
            else:
                detail = inspection.rejection.message if inspection.rejection else "Unsupported DNG topology."
                raise LoaderError(detail)
        elif suffix in RAW_EXTENSIONS:
            image, metadata = decode_raw(
                path,
                raw_import_settings or RawImportSettings(),
                progress=progress,
                cancelled=cancelled,
            )
        else:
            raise LoaderError(f"Unsupported input format: {suffix}")
        _raise_if_cancelled(cancelled)
    except LoaderError:
        raise
    except GainMapDecodeError as exc:
        raise LoaderError(str(exc)) from exc
    except (JPEGXLError, RawImportError, LinearDngError, DngOpcodeError, DngImportCancelled) as exc:
        raise LoaderError(str(exc)) from exc
    except MemoryError as exc:
        if suffix == ".dng":
            raise LoaderError(
                "Experimental DNG import ran out of memory. The open document was not changed."
            ) from exc
        raise LoaderError("Image import ran out of memory. The open document was not changed.") from exc
    except Exception as exc:
        detail = str(exc).strip() or exc.__class__.__name__
        label = "TIFF" if suffix in {".tif", ".tiff"} else suffix.removeprefix(".").upper() or "image"
        raise LoaderError(f"Could not decode {label} input: {detail}") from exc

    decode_ms = (perf_counter() - decode_started) * 1000.0

    if image.ndim == 2:
        image = image[..., None]
    if image.ndim != 3:
        raise LoaderError(f"Decoded image has unsupported dimensions {image.shape}; expected a single 2D image.")
    if image.shape[2] == 1:
        rgb = mapped_source_array((*image.shape[:2], 3), image.dtype)
        if rgb is None:
            image = np.repeat(image, 3, axis=2)
        else:
            rgb[:] = image
            image = rgb
        del rgb
    if image.shape[2] > 3:
        image = image[..., :3]

    overrides = overrides or {}
    for key in ("color_space", "transfer_function"):
        if overrides.get(key):
            metadata[key] = overrides[key]
            label = "source_" + key + "_label"
            if label in metadata:
                metadata[label] = overrides[key]
    if overrides:
        metadata["user_override"] = {key: value for key, value in overrides.items() if value is not None}
        # Unknown samples need primaries AND a known transfer before this gate
        # can clear. A primaries-only choice cannot resolve encoded code values.
        if metadata["user_override"].get("color_space") and (metadata.get("transfer_function") or detect_transfer_function(metadata, suffix)):
            metadata["needs_color_override"] = False

    metadata["color_space"] = detect_color_space(metadata, suffix)
    metadata["transfer_function"] = metadata.get("transfer_function") or detect_transfer_function(metadata, suffix)
    sdr_reference_image = metadata.pop("sdr_reference_image", None)
    if progress:
        progress("color_conversion", "Converting source color to ACEScg")
    normalize_started = perf_counter()
    if metadata.get("decoder_normalized_to_acescg") and not metadata.get("user_override"):
        normalized = image.astype(np.float32, copy=False)
    else:
        normalized = normalize_to_acescg_bounded(
            image,
            metadata.get("color_space"),
            metadata.get("transfer_function"),
            hdr_reference_white_nits,
            cancelled=cancelled,
        )
    if metadata.get("decoder_normalized_to_acescg") and not metadata.get("user_override"):
        decoded_reference = metadata.get("decoder_reference_white_nits", metadata.get("reference_white_nits"))
        if decoded_reference is not None and float(decoded_reference) != float(hdr_reference_white_nits):
            normalized = normalized * np.float32(float(decoded_reference) / float(hdr_reference_white_nits))
            metadata["project_normalization"] = {
                "source_reference_white_nits": float(decoded_reference),
                "project_reference_white_nits": int(hdr_reference_white_nits),
                "preserves_absolute_luminance": True,
            }
    linear_reference = (overrides or {}).get("linear_reference") or "scene_0_18"
    if linear_reference == "diffuse_white_1_0":
        if str(metadata.get("transfer_function") or "").upper() != "LINEAR":
            raise LoaderError("The 1.0 diffuse-white reference is only valid for linear sources.")
        normalized *= np.float32(0.18)
        metadata["linear_reference_note"] = (
            "Source 1.0 diffuse white normalized to HDR Finisher scene-linear 0.18 diffuse white."
        )
    # A plain SDR file is a finished picture (Steve, 2026-10-19): the file is
    # the SDR rendition, as a gain-map file's base is, and HDR shows it with
    # its white at reference white. No generated SDR, no extra brightening.
    reference_started = perf_counter()
    if (sdr_reference_image is None and not metadata.get("needs_color_override")
            and not metadata.get("decoder_normalized_to_acescg")
            and (display_referred_sdr(metadata.get("color_space"), metadata.get("transfer_function"), suffix)
                 or (metadata.get("icc_converted_to_linear_srgb") and not metadata.get("user_override")))):
        sdr_reference_image = mapped_source_array(normalized.shape)
        if sdr_reference_image is None:
            normalized, sdr_reference_image = sdr_file_renditions(normalized)
        else:
            for top in range(0, len(normalized), 128):
                _raise_if_cancelled(cancelled)
                band = slice(top, top + 128)
                scene, reference = sdr_file_renditions(normalized[band])
                normalized[band] = scene
                sdr_reference_image[band] = reference
        metadata["sdr_file_rendition"] = True
    reference_ms = (perf_counter()-reference_started)*1000
    # Unknown/conflicting primaries must be resolved before an irreversible
    # AP1 gamut operation. Resolved non-RAW routes share this boundary;
    # RAW and DNG scenes remain signed through source analysis and Denoise.
    if not metadata.get("raw_input") and not metadata.get("needs_color_override") and metadata.get("color_space") is not None:
        normalized = map_import_negative(
            normalized, map_negative_acescg, cancelled=cancelled
        )
    if metadata.get("raw_input"):
        metadata["raw_start_brightness"] = calibrate_camera_raw(normalized, path)
        lens_metadata = metadata.get("lens_correction") or {}
        if "pre_tca_noise_model" in lens_metadata:
            from .raw_import import scale_lens_noise_floor

            brightness = metadata["raw_start_brightness"]
            gain = np.float32(2.0 ** (brightness["calibration_ev"] + brightness["recorded_brightness_ev"]))
            if linear_reference == "diffuse_white_1_0":
                gain *= np.float32(0.18)
            scale_lens_noise_floor(lens_metadata, gain)
    normalize_ms = (perf_counter() - normalize_started) * 1000.0
    descriptor = SourceImageDescriptor(
        filename=path.name,
        suffix=suffix,
        width=int(metadata.get("source_width",normalized.shape[1])) if library_edge is not None else int(normalized.shape[1]),
        height=int(metadata.get("source_height",normalized.shape[0])) if library_edge is not None else int(normalized.shape[0]),
        channels=int(normalized.shape[2]),
        dtype=str(normalized.dtype),
        source_color_space=metadata.get("source_color_space_label", metadata.get("color_space")),
        transfer_function=metadata.get("source_transfer_function_label", metadata.get("transfer_function")),
        linear_reference=linear_reference,
        interpretation_mode="manual" if metadata.get("user_override") else "auto",
        color_space_confident=not bool(metadata.get("needs_color_override")),
    )
    if progress and analyze_hdr:
        progress("analysis", "Analyzing source HDR range")
    _raise_if_cancelled(cancelled)
    analysis_started = perf_counter()
    # Source-only consumers need the same pixels, without the document analysis.
    analysis = classify_hdr(normalized, metadata, suffix, cancelled=cancelled) if analyze_hdr else None
    metadata["import_timings_ms"] = {
        "decode": round(decode_ms, 3),
        "normalize_to_acescg": round(normalize_ms, 3),
        "sdr_reference": round(reference_ms, 3),
        "measurements": metadata.get("analysis_timings_ms"),
        "analysis": round((perf_counter() - analysis_started) * 1000.0, 3),
        "total": round((perf_counter() - total_started) * 1000.0, 3),
    }
    return normalized, descriptor, metadata, analysis, sdr_reference_image


def _linear_dng_library_exposure_ev(image: np.ndarray) -> float:
    """Preserve the existing non-camera linear-DNG Library start."""
    if image.ndim != 3 or image.shape[2] < 3 or image.size == 0:
        return 0.0
    height, width = image.shape[:2]
    stride = max(1, int(np.ceil(np.sqrt((height * width) / 1_000_000))))
    sample = np.asarray(image[::stride, ::stride, :3], dtype=np.float32)
    luma = sample @ np.asarray([0.2722287, 0.6740818, 0.0536895], dtype=np.float32)
    luma = luma[np.isfinite(luma) & (luma > 1e-6)]
    if luma.size < 16:
        return 0.0
    median, upper = np.quantile(luma, [0.5, 0.9])
    if median <= 0.0 or upper <= 0.0:
        return 0.0
    # A typical photographic render places a scene's median near 10% display
    # linear and its broad highlights near 32%. Combining both anchors avoids
    # letting a small specular peak or a large dark border drive exposure.
    median_ev = np.log2(0.10 / median)
    upper_ev = np.log2(0.32 / upper)
    metered_exposure_ev = float(np.clip((median_ev + upper_ev) * 0.5, -2.0, 4.0))
    # Camera RAW starts that need a lift were consistently too hot in both
    # renditions. Reduce only that automatic lift by up to 1.5 EV so sources
    # the meter already holds or darkens are not pushed down unnecessarily.
    if metered_exposure_ev > 0.0:
        metered_exposure_ev = max(0.0, metered_exposure_ev - 1.5)
    return round(metered_exposure_ev, 3)


def _load_with_pillow(path: Path, *, encoded_samples: bool = False, draft_edge: int | None = None, image_factory=None) -> tuple[np.ndarray, dict[str, Any]]:
    try:
        from PIL import Image, ImageOps
    except ImportError as exc:
        raise LoaderError("Pillow is required for bitmap input formats.") from exc

    with (image_factory or Image.open)(path) as img:
        metadata = dict(img.info)
        if draft_edge is not None:
            width,height=img.size
            if img.getexif().get(274) in {5,6,7,8}: width,height=height,width
            metadata.update(source_width=width,source_height=height)
        if draft_edge is not None and img.format == "JPEG":
            if image_factory is not None:
                from .library_reduced import jpeg_draft
                jpeg_draft(img, draft_edge)
            else:
                img.draft("RGB",(draft_edge,draft_edge))
        oriented = ImageOps.exif_transpose(img)
        icc_profile = metadata.get("icc_profile")
        if icc_profile:
            profile_name = _read_icc_profile_name(icc_profile)
            metadata["icc_profile_name"] = profile_name
            try:
                from PIL import ImageCms

                image = ImageCms.profileToProfile(
                    oriented,
                    ImageCms.ImageCmsProfile(BytesIO(icc_profile)),
                    ImageCms.createProfile("sRGB"),
                    outputMode="RGB",
                )
                metadata["source_icc_profile_name"] = profile_name
                metadata["color_space"] = "sRGB"
                metadata["transfer_function"] = "sRGB"
                metadata["icc_converted_to_srgb"] = True
            except Exception:
                image = oriented.convert("RGB")
                metadata["color_space"] = _classify_icc_profile_name(profile_name)
                metadata["needs_color_override"] = metadata["color_space"] in UNRESOLVED_PROFILES
        else:
            image = oriented.convert("RGB")
            metadata["color_space"] = "sRGB"
        array = np.asarray(image)
        metadata["bit_depth"] = str(array.dtype)
        if encoded_samples:
            return np.array(array, copy=True), metadata
        normalized = array.astype(np.float32)
        normalized *= np.float32(1.0 / 255.0)
        del array
    return normalized, metadata


def _decode_tiff_integer_segments(page, shape, dtype, workers, cancelled):
    pixels = empty_source_array(shape)
    scale = np.float32(1.0 / float(np.iinfo(dtype).max))
    for segment, (_, _, top, left, _), (_, rows, columns, _) in page.segments(maxworkers=workers):
        _raise_if_cancelled(cancelled)
        band = pixels[top:top + rows, left:left + columns]
        band[:] = page.nodata if segment is None else segment[0, :band.shape[0], :band.shape[1]]
        band *= scale
    return pixels


def _load_tiff(path: Path, *, library_edge: int | None = None, cancelled=None) -> tuple[np.ndarray, dict[str, Any]]:
    try:
        import tifffile
    except ImportError as exc:
        raise LoaderError("tifffile is required for TIFF input.") from exc

    profile_data = None
    with tifffile.TiffFile(path) as tif:
        series = tif.series[0]
        dtype = series.dtype
        from .cpu_budget import logical_cpus
        if library_edge is not None:
            from .library_reduced import read
            array, _ = read(path, edge=library_edge, cancelled=cancelled)
            dtype = array.dtype
        else:
            page = series.keyframe
            def read_series():
                return series.asarray(out=mapped_source_array(series.shape, dtype), maxworkers=logical_cpus())

            if page.is_memmappable and dtype != np.dtype(np.float32):
                try:
                    array = tifffile.memmap(path, series=0, mode="r")
                except ValueError:
                    array = read_series()
            elif (len(series.pages) == 1 and series.axes == "YXS" and np.issubdtype(dtype, np.integer)
                  and page.shaped == (1, 1, *series.shape) and len(page.dataoffsets) > 1
                  and not page.is_subsampled):
                array = _decode_tiff_integer_segments(page, series.shape, dtype, logical_cpus(), cancelled)
            else:
                array = read_series()
        if library_edge is None:
            array = _normalize_tiff_layout(array, getattr(series, "axes", None))
        page = tif.pages[0]
        orientation = int(page.tags["Orientation"].value) if "Orientation" in page.tags else 1
        array = _orient_tiff(array, orientation)
        source_width, source_height = int(page.imagewidth), int(page.imagelength)
        if orientation in {5, 6, 7, 8}:
            source_width, source_height = source_height, source_width
        metadata = {
            "bit_depth": str(dtype),
            "color_space": "unknown",
            "transfer_function": None,
            "photometric": str(getattr(page, "photometric", "unknown")),
            "series_axes": str(getattr(series, "axes", "")),
            **({"source_width":source_width,"source_height":source_height} if library_edge is not None else {}),
            "needs_color_override": True,
        }
        if getattr(page, "tags", None) is not None:
            color_profile = page.tags.get("InterColorProfile") or page.tags.get("ICCProfile")
            if color_profile is not None:
                profile_data = color_profile.value
                metadata["icc_profile_name"] = _read_icc_profile_name(profile_data)

    if np.issubdtype(array.dtype, np.integer):
        max_value = float(np.iinfo(array.dtype).max)
        normalized = source_float32(array)
        normalized *= np.float32(1.0 / max_value)
    else:
        normalized = source_float32(array, copy=False)
    del array
    if profile_data is not None:
        # Use the profile's transform, never its human-readable name. libvips
        # imports through LittleCMS to float XYZ, then linear sRGB; no 8-bit hop.
        # Float/HDR device encodings are not defined by the integer TIFF route.
        if np.dtype(dtype) in (np.dtype("uint8"), np.dtype("uint16")):
            try:
                converted = _tiff_icc_to_linear_srgb(normalized, profile_data, cancelled)
            except LoaderError as error:
                metadata["icc_interpretation_error"] = str(error)
            else:
                normalized = converted
                metadata.update(color_space="sRGB", transfer_function="LINEAR",
                                source_icc_profile_name=metadata["icc_profile_name"],
                                icc_converted_to_linear_srgb=True, needs_color_override=False)
        else:
            metadata["icc_interpretation_error"] = "Floating-point TIFF ICC encoding requires a source colour choice."
    return normalized, metadata


def _orient_tiff(image, orientation):
    if orientation == 2: return image[:, ::-1]
    if orientation == 3: return image[::-1, ::-1]
    if orientation == 4: return image[::-1]
    if orientation == 5: return np.swapaxes(image, 0, 1)
    if orientation == 6: return np.rot90(image, -1)
    if orientation == 7: return np.swapaxes(image, 0, 1)[::-1, ::-1]
    if orientation == 8: return np.rot90(image, 1)
    return image


def _tiff_icc_to_linear_srgb(image, profile, cancelled=None):
    import pyvips
    from PIL import ImageCms
    # libvips can silently substitute sRGB for a corrupt embedded profile.
    # Validate it before evaluating any transform, so that cannot resolve colour.
    try:
        parsed = ImageCms.ImageCmsProfile(BytesIO(profile))
        if parsed.profile.xcolor_space.strip() != "RGB":
            raise ValueError("TIFF samples and ICC device space differ")
    except (OSError, ValueError) as error:
        raise LoaderError("The TIFF ICC profile is invalid or is not RGB. Choose a source colour interpretation.") from error
    if image.ndim != 3 or image.shape[2] not in {3, 4}:
        raise LoaderError("Embedded TIFF ICC conversion requires RGB samples.")
    output = empty_source_array(image.shape)
    # Bound ICC scratch independently of the source size and honour cancellation.
    for row in range(0, image.shape[0], 128):
        _raise_if_cancelled(cancelled)
        band = np.ascontiguousarray(np.rint(np.clip(image[row:row+128, :, :3], 0, 1)*65535), dtype=np.uint16)
        source = pyvips.Image.new_from_memory(band.data, band.shape[1], band.shape[0], 3, "ushort").copy(interpretation="rgb16")
        source.set_type(pyvips.GValue.blob_type, "icc-profile-data", profile)
        try:
            converted = source.icc_import(embedded=True, pcs="xyz", intent="relative").colourspace("scrgb")
            output[row:row+128, :, :3] = np.frombuffer(converted.write_to_memory(), np.float32).reshape(band.shape)
        except pyvips.Error as error:
            raise LoaderError("The embedded TIFF ICC profile could not be applied. Choose a source colour interpretation.") from error
        if image.shape[2] == 4:
            output[row:row+128, :, 3] = image[row:row+128, :, 3]
    return output


def _normalize_tiff_layout(array: np.ndarray, axes: str | None) -> np.ndarray:
    """Return the first TIFF image as HxWxC regardless of page/sample layout."""
    result = np.asarray(array)
    labels = list(str(axes or "").upper())

    if labels and len(labels) == result.ndim and "Y" in labels and "X" in labels:
        channel_axis = next((index for index, label in enumerate(labels) if label in {"S", "C"}), None)
        keep = {labels.index("Y"), labels.index("X")}
        if channel_axis is not None:
            keep.add(channel_axis)
        for axis in range(result.ndim - 1, -1, -1):
            if axis not in keep:
                result = np.take(result, 0, axis=axis)
                labels.pop(axis)
                keep = {index - (1 if index > axis else 0) for index in keep if index != axis}
        y_axis = labels.index("Y")
        x_axis = labels.index("X")
        channel_axis = next((index for index, label in enumerate(labels) if label in {"S", "C"}), None)
        order = [y_axis, x_axis] + ([channel_axis] if channel_axis is not None else [])
        result = np.transpose(result, order)
    elif result.ndim == 3 and result.shape[0] in {1, 2, 3, 4} and result.shape[-1] not in {1, 2, 3, 4}:
        result = np.moveaxis(result, 0, -1)
    elif result.ndim > 3:
        while result.ndim > 3:
            result = result[0]

    if result.ndim not in {2, 3}:
        raise LoaderError(f"Unsupported TIFF sample layout {array.shape} with axes '{axes or 'unknown'}'.")
    return result


def _read_icc_profile_name(profile_data: bytes) -> str:
    try:
        from PIL import ImageCms

        profile = ImageCms.ImageCmsProfile(BytesIO(profile_data))
        return ImageCms.getProfileName(profile).strip()
    except Exception:
        return "unknown"


def _classify_icc_profile_name(profile_name: str) -> str:
    text = profile_name.strip().lower()
    if "acescg" in text:
        return "ACEScg"
    if "2020" in text:
        return "BT.2020"
    if "display p3" in text or "p3d65" in text:
        return "Display P3"
    if "srgb" in text or "rec.709" in text or "bt.709" in text:
        return "sRGB"
    if "prophoto" in text or "romm" in text:
        # Recognised but not supported: the photo still needs a colour choice.
        return PROPHOTO
    return "unknown"


PROPHOTO = "ProPhoto RGB"
UNRESOLVED_PROFILES = {"unknown", PROPHOTO}


EXR_BAND_ROWS = 256


def configure_exr_threads():
    """Set the shared Mac EXR pool once before the desktop accepts reads."""
    import sys
    if sys.platform != "darwin":
        return
    from .cpu_budget import native_threads
    try:
        import OpenEXR
        workers = native_threads()
        if workers > 1 and OpenEXR.global_thread_count() == 0:
            OpenEXR.set_global_thread_count(workers)
    except (ImportError, AttributeError, OSError, RuntimeError):
        # EXR is optional. Retain ordinary reads if the pool is unavailable.
        return


def _load_exr(
    path: Path, *, cancelled: Callable[[], bool] | None = None, combined_channels: bool = False,
    window: tuple[int, int, int, int] | None = None,
) -> tuple[np.ndarray, dict[str, Any]]:
    try:
        import OpenEXR
        import Imath
    except ImportError as exc:
        raise LoaderError("OpenEXR bindings are required for EXR input.") from exc

    file = OpenEXR.InputFile(str(path))
    try:
        header = file.header()
        dw = header["dataWindow"]
        width = dw.max.x - dw.min.x + 1
        height = dw.max.y - dw.min.y + 1
        float_type = Imath.PixelType(Imath.PixelType.FLOAT)
        channel_names = _select_exr_rgb_channels(header.get("channels", {}).keys())
        left, first_row, right, last_row = window or (0, 0, width, height)
        if not (0 <= left < right <= width and 0 <= first_row < last_row <= height):
            raise LoaderError("EXR sample window is outside its data window.")
        image = empty_source_array((last_row - first_row, right - left, 3))
        read_timings = None
        if combined_channels:
            read_ms = interleave_ms = 0.0
            for top in range(first_row, last_row, EXR_BAND_ROWS):
                _raise_if_cancelled(cancelled)
                bottom = min(last_row, top + EXR_BAND_ROWS)
                started = perf_counter()
                channels = file.channels(list(channel_names), float_type, dw.min.y + top, dw.min.y + bottom - 1)
                read_ms += (perf_counter() - started) * 1000
                started = perf_counter()
                for index, channel in enumerate(channels):
                    image[top-first_row:bottom-first_row, :, index] = (
                        np.frombuffer(channel, dtype=np.float32).reshape(bottom - top, width)[:, left:right])
                del channels, channel
                interleave_ms += (perf_counter() - started) * 1000
            read_timings = {"channels": read_ms, "interleave": interleave_ms}
        else:
            for top in range(first_row, last_row, EXR_BAND_ROWS):
                _raise_if_cancelled(cancelled)
                bottom = min(last_row, top + EXR_BAND_ROWS)
                for index, name in enumerate(channel_names):
                    channel = np.frombuffer(file.channel(name, float_type, dw.min.y + top, dw.min.y + bottom - 1),
                                            dtype=np.float32)
                    image[top-first_row:bottom-first_row, :, index] = channel.reshape(bottom - top, width)[:, left:right]
                    del channel
    finally:
        close = getattr(file, "close", None)
        if callable(close):
            close()
    chromaticities_name, chromaticities_raw, chromaticities_confident = _infer_exr_chromaticities(header.get("chromaticities"))
    interop_name, interop_id, interop_confident = _infer_exr_color_interop_id(header.get("colorInteropID"))

    color_space, color_space_source, color_space_confident, metadata_conflict = _resolve_exr_color_space(
        chromaticities_name,
        chromaticities_confident,
        interop_name,
        interop_confident,
    )

    metadata = {
        "bit_depth": "32f",
        "color_space": color_space,
        "transfer_function": "LINEAR",
        "header_keys": [str(key) for key in header.keys()],
        "selected_rgb_channels": list(channel_names),
        "chromaticities_name": chromaticities_name,
        "chromaticities_raw": chromaticities_raw,
        "color_interop_id": interop_id,
        "color_interop_name": interop_name,
        "color_space_source": color_space_source,
        "needs_color_override": not color_space_confident,
    }
    if read_timings is not None:
        metadata["library_exr_timings_ms"] = read_timings
    if metadata_conflict:
        metadata["color_space_note"] = (
            "EXR chromaticities and colorInteropID disagree. Manual source interpretation is required."
        )
    elif interop_confident and not chromaticities_confident:
        metadata["color_space_note"] = (
            f"EXR color space recognized from colorInteropID '{interop_id}'."
        )
    elif not color_space_confident:
        metadata["color_space_note"] = "EXR chromaticities missing or ambiguous. Manual source interpretation is recommended."
    return image, metadata


def _select_exr_rgb_channels(channel_names: Any) -> tuple[str, str, str]:
    names = [str(name) for name in channel_names]
    by_lower = {name.lower(): name for name in names}
    if all(channel in by_lower for channel in ("r", "g", "b")):
        return by_lower["r"], by_lower["g"], by_lower["b"]

    groups: dict[str, dict[str, str]] = {}
    for name in names:
        if "." not in name:
            continue
        prefix, component = name.rsplit(".", 1)
        component = component.lower()
        if component in {"r", "g", "b"}:
            groups.setdefault(prefix, {})[component] = name
    complete = [(prefix, group) for prefix, group in groups.items() if all(channel in group for channel in ("r", "g", "b"))]
    if complete:
        prefix, group = sorted(complete, key=lambda item: ("combined" not in item[0].lower(), item[0].lower()))[0]
        _ = prefix
        return group["r"], group["g"], group["b"]
    raise LoaderError(f"EXR does not contain an RGB channel set. Available channels: {', '.join(sorted(names))}")


def _load_hdr_like(path: Path) -> tuple[np.ndarray, dict[str, Any]]:
    try:
        import imageio.v3 as iio
    except ImportError as exc:
        raise LoaderError("imageio is required for HDR/PFM input.") from exc

    image = iio.imread(path).astype(np.float32)
    metadata = {
        "bit_depth": "32f",
        "color_space": "scene-linear",
        "transfer_function": "LINEAR",
    }
    return image, metadata


APPLE_HDR_GAINMAP_AUX_TYPES = (
    "urn:com:apple:photo:2020:aux:hdrgainmap",
)


def _select_apple_gainmap_aux_type(aux: dict[str, Any]) -> str | None:
    """Return the auxiliary image type holding the Apple HDR gain map.

    Modern iPhone captures carry many auxiliary images -- semantic mattes, a
    style delta map, a linear thumbnail -- alongside the gain map, so the
    auxiliary set cannot be indexed positionally.
    """
    for known in APPLE_HDR_GAINMAP_AUX_TYPES:
        if known in aux and aux[known]:
            return known
    for aux_type, ids in sorted(aux.items()):
        if ids and "hdrgainmap" in aux_type.lower():
            return aux_type
    return None


def _load_heif(
    path: Path, *, cancelled: Callable[[], bool] | None = None, primary_samples_only: bool = False,
    library_samples: bool = False
) -> tuple[np.ndarray, dict[str, Any]]:
    try:
        from pillow_heif import open_heif
        from PIL import Image
        from PIL import ImageCms
    except ImportError as exc:
        raise LoaderError("pillow-heif is required for HEIC/HEIF input.") from exc

    from .cpu_budget import logical_cpus
    from pillow_heif import options
    # libheif takes this value when creating each context. It is a stable
    # machine-wide choice, never temporarily changed around concurrent calls.
    options.DECODE_THREADS = logical_cpus()
    heif_file = open_heif(path, convert_hdr_to_8bit=False)
    primary = heif_file[heif_file.primary_index]
    info = dict(primary.info)
    if primary_samples_only and info.get("aux"):
        raise LoaderError("HEIF auxiliary images retain their existing reconstruction route.")
    if primary_samples_only and info.get("icc_profile"):
        raise LoaderError("HEIF ICC interpretation retains Grade's CPU loader.")
    array = np.asarray(heif_file)
    bit_depth = int(info.get("bit_depth", 8))
    profile_desc = _heif_profile_description(info)
    apple_hdr = _read_apple_hdr_metadata(path)
    metadata = {
        "bit_depth": str(bit_depth),
        "color_space": profile_desc or _heif_color_space_from_info(info),
        "transfer_function": _heif_transfer_from_info(info),
        "heif_primary_mode": primary.mode,
        "heif_aux_types": sorted((info.get("aux") or {}).keys()),
        "heif_aux_count": sum(len(value) for value in (info.get("aux") or {}).values()),
        "heif_has_aux": bool(info.get("aux")),
        "heif_container_mimetype": heif_file.mimetype,
    }
    if primary_samples_only or library_samples:
        metadata["heif_primary_index"] = heif_file.primary_index
        metadata["heif_icc_present"] = bool(info.get("icc_profile"))
    if apple_hdr:
        metadata.update(apple_hdr)
    if "nclx_profile" in info:
        metadata["nclx_profile"] = info["nclx_profile"]
    if "metadata" in info:
        metadata["heif_metadata_blocks"] = len(info["metadata"])

    aux_type = _select_apple_gainmap_aux_type(info.get("aux") or {})
    if aux_type is not None:
        metadata["heif_gainmap_aux_type"] = aux_type
    aux_array: np.ndarray | None = None
    if aux_type is not None and metadata.get("apple_hdr_headroom") is not None:
        aux_id = info["aux"][aux_type][0]
        try:
            aux_image = primary.get_aux_image(aux_id)
        except Exception as exc:  # pragma: no cover - depends on pillow-heif build
            # Some pillow-heif builds refuse auxiliary images deeper than 8 bits.
            # A gain map we cannot read is not a reason to reject the photo; fall
            # back to the SDR base image and record why HDR was not reconstructed.
            metadata["apple_hdr_gainmap_error"] = str(exc)
        else:
            aux_array = _normalize_integer_image(np.asarray(aux_image))

    if aux_array is not None:
        base_array = _normalize_integer_image(array)
        base_linear_p3 = transform_float32_bounded(
            base_array, _srgb_eotf_float32, cancelled=cancelled
        )
        metadata["sdr_reference_image"] = transform_float32_bounded(
            base_linear_p3.copy(), _linear_display_p3_to_linear_srgb, cancelled=cancelled
        )
        resized_gainmap = np.asarray(
            Image.fromarray(np.clip(aux_array, 0.0, 1.0)).resize(
                (base_array.shape[1], base_array.shape[0]),
                resample=Image.Resampling.LANCZOS,
            ),
            dtype=np.float32,
        )
        array = _apply_apple_hdr_gainmap_linear_in_place(
            base_linear_p3,
            resized_gainmap,
            float(metadata["apple_hdr_headroom"]),
            cancelled=cancelled,
        )
        metadata["color_space"] = profile_desc or "Display P3"
        metadata["transfer_function"] = "LINEAR"
        metadata["bit_depth"] = "32f"
        metadata["apple_hdr_gainmap_applied"] = True
    else:
        array = _normalize_integer_image(array)
    return array, metadata


def _heif_color_space_from_info(info: dict[str, Any]) -> str:
    profile = info.get("nclx_profile")
    primaries = _profile_value(profile, 0, "color_primaries")
    if primaries == 9:
        return "BT.2020"
    if primaries == 1:
        return "sRGB"
    return "BT.2020"


def _heif_transfer_from_info(info: dict[str, Any]) -> str | None:
    profile = info.get("nclx_profile")
    transfer = _profile_value(profile, 1, "transfer_characteristics")
    if transfer == 16:
        return "PQ"
    if transfer == 18:
        return "HLG"
    if transfer == 13:
        return "sRGB"
    return info.get("transfer_function")


def _heif_profile_description(info: dict[str, Any]) -> str | None:
    icc_profile = info.get("icc_profile")
    if not icc_profile:
        return None
    try:
        from PIL import ImageCms

        profile = ImageCms.getOpenProfile(BytesIO(icc_profile))
        return str(ImageCms.getProfileDescription(profile)).strip()
    except Exception:
        return None


def _profile_value(profile: Any, index: int, key: str) -> int | None:
    if profile is None:
        return None
    if isinstance(profile, dict):
        value = profile.get(key)
        return int(value) if value is not None else None
    if isinstance(profile, (list, tuple)) and len(profile) > index:
        return int(profile[index])
    return None


def _normalize_integer_image(array: np.ndarray) -> np.ndarray:
    if np.issubdtype(array.dtype, np.integer):
        max_value = float(np.iinfo(array.dtype).max)
        normalized = array.astype(np.float32)
        normalized *= np.float32(1.0 / max_value)
        return normalized
    return array.astype(np.float32, copy=False)


def _raise_if_cancelled(cancelled: Callable[[], bool] | None) -> None:
    if cancelled is not None and cancelled():
        raise LoaderError("Import cancelled")


def _apply_apple_hdr_gainmap(dp3_sdr: np.ndarray, hdrgainmap: np.ndarray, headroom: float) -> np.ndarray:
    dp3_sdr_linear = _srgb_eotf_float32(dp3_sdr)
    return _apply_apple_hdr_gainmap_linear(dp3_sdr_linear, hdrgainmap, headroom)


def _apply_apple_hdr_gainmap_linear(dp3_sdr_linear: np.ndarray, hdrgainmap: np.ndarray, headroom: float) -> np.ndarray:
    return _apply_apple_hdr_gainmap_linear_in_place(
        dp3_sdr_linear.astype(np.float32, copy=True), hdrgainmap, headroom
    )


def _apply_apple_hdr_gainmap_linear_in_place(
    dp3_sdr_linear: np.ndarray,
    hdrgainmap: np.ndarray,
    headroom: float,
    *,
    rows: int = 128,
    cancelled: Callable[[], bool] | None = None,
) -> np.ndarray:
    result = dp3_sdr_linear.astype(np.float32, copy=False)
    strip_rows = max(1, int(rows))
    for start in range(0, result.shape[0], strip_rows):
        _raise_if_cancelled(cancelled)
        stop = min(start + strip_rows, result.shape[0])
        gain_linear = _srgb_eotf_float32(hdrgainmap[start:stop])
        scale = np.float32(1.0) + np.float32(max(headroom, 1.0) - 1.0) * gain_linear
        result[start:stop] *= scale[..., None]
    return result


def _display_p3_to_linear_srgb(image: np.ndarray) -> np.ndarray:
    return _linear_display_p3_to_linear_srgb(_srgb_eotf_float32(image))


def _linear_display_p3_to_linear_srgb(dp3_linear: np.ndarray) -> np.ndarray:
    srgb_linear = np.matmul(dp3_linear.astype(np.float32, copy=False), DISPLAY_P3_TO_SRGB.T)
    return np.clip(srgb_linear, 0.0, 1.0).astype(np.float32, copy=False)


def _srgb_eotf_float32(image: np.ndarray) -> np.ndarray:
    encoded = np.clip(image.astype(np.float32, copy=False), 0.0, 1.0)
    return np.where(
        encoded <= np.float32(0.04045),
        encoded / np.float32(12.92),
        np.power((encoded + np.float32(0.055)) / np.float32(1.055), np.float32(2.4)),
    ).astype(np.float32, copy=False)


def _read_apple_hdr_metadata(path: Path) -> dict[str, Any]:
    try:
        import exifread
    except ImportError:
        return {}

    with path.open("rb") as handle:
        tags = exifread.process_file(handle, details=True)

    maker33 = _parse_exifread_ratio(tags.get("MakerNote Tag 0x0021"), fallback=1.0)
    maker48 = _parse_exifread_ratio(tags.get("MakerNote Tag 0x0030"))
    if maker48 is None:
        return {}

    headroom = _compute_apple_headroom(maker33 if maker33 is not None else 1.0, maker48)
    return {
        "apple_hdr_maker_33": maker33,
        "apple_hdr_maker_48": maker48,
        "apple_hdr_headroom": headroom,
    }


def _parse_exifread_ratio(tag: Any, fallback: float | None = None) -> float | None:
    if tag is None:
        return fallback
    values = getattr(tag, "values", None)
    if not values:
        return fallback
    value = values[0]
    numerator = getattr(value, "num", None)
    denominator = getattr(value, "den", None)
    if denominator == 0:
        return fallback
    try:
        return float(value)
    except Exception:
        return fallback


def _compute_apple_headroom(maker33: float, maker48: float) -> float:
    if maker33 < 1.0:
        if maker48 <= 0.01:
            stops = -20.0 * maker48 + 1.8
        else:
            stops = -0.101 * maker48 + 1.601
    else:
        if maker48 <= 0.01:
            stops = -70.0 * maker48 + 3.0
        else:
            stops = -0.303 * maker48 + 2.303
    return float(2.0 ** max(stops, 0.0))


def _infer_exr_chromaticities(value: Any) -> tuple[str | None, dict[str, tuple[float, float]] | None, bool]:
    raw = _read_exr_chromaticities(value)
    if raw is None:
        return None, None, False

    known = {
        "ACEScg": {
            "red": (0.713, 0.293),
            "green": (0.165, 0.830),
            "blue": (0.128, 0.044),
            "white": (0.32168, 0.33767),
        },
        "BT.2020": {
            "red": (0.708, 0.292),
            "green": (0.170, 0.797),
            "blue": (0.131, 0.046),
            "white": (0.3127, 0.3290),
        },
        "sRGB": {
            "red": (0.640, 0.330),
            "green": (0.300, 0.600),
            "blue": (0.150, 0.060),
            "white": (0.3127, 0.3290),
        },
        "Display P3": {
            "red": (0.680, 0.320),
            "green": (0.265, 0.690),
            "blue": (0.150, 0.060),
            "white": (0.3127, 0.3290),
        },
    }

    best_name = None
    best_error = float("inf")
    for name, reference in known.items():
        error = sum(
            abs(raw[key][0] - reference[key][0]) + abs(raw[key][1] - reference[key][1])
            for key in ("red", "green", "blue", "white")
        )
        if error < best_error:
            best_error = error
            best_name = name

    return best_name, raw, best_error < 0.08


def _infer_exr_color_interop_id(value: Any) -> tuple[str | None, str | None, bool]:
    interop_id = _read_exr_text(value)
    if not interop_id:
        return None, None, False
    color_space = EXR_COLOR_INTEROP_SPACES.get(interop_id)
    return color_space, interop_id, color_space is not None


def _resolve_exr_color_space(
    chromaticities_name: str | None,
    chromaticities_confident: bool,
    interop_name: str | None,
    interop_confident: bool,
) -> tuple[str | None, str | None, bool, bool]:
    conflict = bool(
        chromaticities_confident
        and interop_confident
        and chromaticities_name != interop_name
    )
    if conflict:
        return None, "conflict", False, True
    if chromaticities_confident:
        return chromaticities_name, "chromaticities", True, False
    if interop_confident:
        return interop_name, "colorInteropID", True, False
    return None, None, False, False


def _read_exr_text(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace").strip("\x00") or None
    if isinstance(value, str):
        return value.strip("\x00") or None
    nested = getattr(value, "value", None)
    if nested is not None and nested is not value:
        return _read_exr_text(nested)
    text = str(value).strip("\x00")
    return text or None


def _read_exr_chromaticities(value: Any) -> dict[str, tuple[float, float]] | None:
    if value is None:
        return None
    try:
        red = getattr(value, "red")
        green = getattr(value, "green")
        blue = getattr(value, "blue")
        white = getattr(value, "white")
        return {
            "red": (float(red.x), float(red.y)),
            "green": (float(green.x), float(green.y)),
            "blue": (float(blue.x), float(blue.y)),
            "white": (float(white.x), float(white.y)),
        }
    except Exception:
        return None
