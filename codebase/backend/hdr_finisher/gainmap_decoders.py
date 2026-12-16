from __future__ import annotations

from contextlib import contextmanager
import math
import json
import mmap
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
from typing import Any, Callable
from time import perf_counter

import numpy as np

import os
from .cpu_budget import logical_cpus
from .avif_info import AVIFInfoError, inspect_avif
from .binaries import bundled_binary_dir, resolve_binary
from .subprocess_utils import hidden_window_options
from .color import (
    acescg_to_linear_srgb,
    linear_bt2020_to_acescg,
    linear_srgb_to_acescg,
    sanitize_array,
    normalize_to_acescg,
    normalize_to_acescg_bounded,
    transform_float32_bounded,
)
from .models import JPEGGainMapProofMetadata


class GainMapDecodeError(RuntimeError):
    """Raised when a gain-map rendition cannot be reconstructed faithfully."""


def is_ultrahdr_jpeg(path: Path) -> bool:
    """Detect a JPEG gain-map container without accepting it as ordinary SDR."""
    if path.stat().st_size == 0:
        return False
    with path.open("rb") as handle, mmap.mmap(handle.fileno(), 0, access=mmap.ACCESS_READ) as payload:
        return (
            payload.find(b"http://ns.adobe.com/hdr-gain-map/1.0/") >= 0
            or payload.find(b"urn:iso:std:iso:ts:21496:-1") >= 0
        )


def inspect_jpeg_gain_map(path: Path, *, strict: bool = True) -> JPEGGainMapProofMetadata:
    ultrahdr = resolve_binary("ultrahdr_app")
    if ultrahdr is None:
        raise GainMapDecodeError(
            "JPEG Ultra HDR input requires the bundled ultrahdr_app decoder; "
            "refusing to silently open only the SDR fallback."
        )
    probe = _run([str(ultrahdr), "-m", "1", "-j", str(path), "-P"])
    text = f"{probe.stdout}\n{probe.stderr}"
    if "Ultra HDR Image: Yes" not in text:
        raise GainMapDecodeError("The JPEG advertises a gain map, but libultrahdr rejected its metadata.")

    return parse_jpeg_gain_map_probe(text, strict=strict)


def parse_jpeg_gain_map_probe(text: str, *, strict: bool = True) -> JPEGGainMapProofMetadata:
    """Parse libultrahdr's probe output without coupling callers to process execution."""

    def scalar(name: str, default: float) -> float:
        match = re.search(
            rf"{re.escape(name)}\s+([-+]?[0-9]*\.?[0-9]+(?:[eE][-+]?[0-9]+)?)",
            text,
            flags=re.IGNORECASE,
        )
        if match:
            return float(match.group(1))
        if strict:
            raise GainMapDecodeError(f"libultrahdr did not report required metadata field {name}.")
        return default

    use_base = bool(round(scalar("--useBaseColorSpace", 1.0)))
    return JPEGGainMapProofMetadata(
        use_base_color_space=use_base,
        base_gamut="sRGB / BT.709",
        alternate_gamut="BT.2020",
        reconstruction_gamut="sRGB / BT.709" if use_base else "BT.2020",
        min_content_boost=max(scalar("--minContentBoost", 1.0), 1e-8),
        max_content_boost=max(scalar("--maxContentBoost", 1.0), 1e-8),
        gamma=max(scalar("--gamma", 1.0), 1e-8),
        hdr_capacity_min=max(scalar("--hdrCapacityMin", 1.0), 1e-8),
        hdr_capacity_max=max(scalar("--hdrCapacityMax", 1.0), 1.0),
        offset_sdr=max(scalar("--offsetSdr", 1.0 / 64.0), 0.0),
        offset_hdr=max(scalar("--offsetHdr", 1.0 / 64.0), 0.0),
    )


@contextmanager
def reconstructed_ultrahdr_rgba(path, width, height, *, cancelled=None):
    """Open the native decoder's half-float HDR plane without loading it."""
    ultrahdr = resolve_binary("ultrahdr_app")
    if ultrahdr is None:
        raise GainMapDecodeError("JPEG Ultra HDR input requires the bundled ultrahdr_app decoder.")
    # Bundled libultrahdr 1.4.0 CLI has no jobs option; retain its native scheduler.
    with TemporaryDirectory(prefix="hdr_finisher_ultrahdr_decode_") as temp_name:
        raw_path = Path(temp_name) / "hdr-linear-rgba-f16.raw"
        _run([str(ultrahdr), "-m", "1", "-j", str(path), "-o", "0", "-O", "4", "-z", str(raw_path)],
             cancelled=cancelled)
        expected_values = width * height * 4
        with raw_path.open("rb") as raw:
            actual_size = raw_path.stat().st_size
            if actual_size != expected_values * 2:
                raise GainMapDecodeError(
                    f"libultrahdr returned {actual_size // 2} half-float values; expected {expected_values}."
                )
            yield raw


def decode_ultrahdr_jpeg(
    path: Path,
    *,
    progress: Callable[[str, str], None] | None = None,
    cancelled: Callable[[], bool] | None = None,
    encoded_samples: bool = False,
) -> tuple[np.ndarray, np.ndarray, dict[str, Any]]:
    """Return canonical renditions, or pre-colour samples for Library GPU preparation."""
    try:
        from PIL import Image, ImageCms, ImageOps
    except ImportError as exc:
        raise GainMapDecodeError("Pillow is required for JPEG Ultra HDR input.") from exc

    if progress:
        progress("metadata", "Inspecting JPEG Ultra HDR gain-map metadata")
    gain = inspect_jpeg_gain_map(path)

    with Image.open(path) as image:
        raw_width, raw_height = image.size
        orientation = int(image.getexif().get(274, 1))
        icc_profile = image.info.get("icc_profile")
        profile_name = "sRGB"
        base = ImageOps.exif_transpose(image)
        if icc_profile:
            try:
                source_profile = ImageCms.ImageCmsProfile(_bytes_io(icc_profile))
                profile_name = ImageCms.getProfileName(source_profile).strip() or "unknown"
                base = ImageCms.profileToProfile(
                    base,
                    source_profile,
                    ImageCms.createProfile("sRGB"),
                    outputMode="RGB",
                )
            except Exception:
                base = base.convert("RGB")
                profile_name = "unknown"
        else:
            base = base.convert("RGB")
        encoded_sdr = np.asarray(base).astype(np.float32)
        encoded_sdr *= np.float32(1.0 / 255.0)
    linear_sdr = encoded_sdr if encoded_samples else transform_float32_bounded(
        encoded_sdr, _srgb_eotf, cancelled=cancelled
    )

    if progress:
        progress("hdr_reconstruction", "Reconstructing JPEG Ultra HDR gain map")
    with reconstructed_ultrahdr_rgba(path, raw_width, raw_height, cancelled=cancelled) as raw:
        decoded = np.fromfile(raw, dtype="<f2")
        decoded = decoded.astype(np.float32).reshape(raw_height, raw_width, 4)[..., :3]

    # libultrahdr's linear output uses 1.0 == 203 nits. Normalize once into
    # the shared 203-nit decoder scale; the loader then converts that decoded
    # scale to the selected project context without reapplying codec semantics.
    decoded *= np.float32(0.18)
    if progress:
        progress("color_conversion", "Converting JPEG Ultra HDR to the working space")
    transform = linear_srgb_to_acescg if gain.use_base_color_space else linear_bt2020_to_acescg
    hdr = decoded if encoded_samples else transform_float32_bounded(decoded, transform, cancelled=cancelled)
    hdr = _apply_exif_orientation(hdr, orientation)
    if hdr.shape[:2] != linear_sdr.shape[:2]:
        raise GainMapDecodeError(
            f"Ultra HDR renditions disagree on oriented dimensions: HDR {hdr.shape[:2]}, SDR {linear_sdr.shape[:2]}."
        )

    metadata = {
        "bit_depth": "16f decoded from 8-bit JPEG + gain map",
        "color_space": "ACEScg",
        "transfer_function": "LINEAR",
        "jpeg_ultrahdr": True,
        "gain_map_applied": True,
        "sdr_base_preserved": True,
        "reference_white_nits": None,
        "decoder_reference_white_nits": 203.0,
        "hdr_capacity_stops": float(math.log2(max(gain.hdr_capacity_max, 1.0))),
        "gain_map_metadata": gain.model_dump(mode="json"),
        "orientation": orientation,
        "icc_profile_name": profile_name,
        "decoder_normalized_to_acescg": True,
    }
    if encoded_samples:
        metadata.update(sample_color_space="sRGB" if gain.use_base_color_space else "BT.2020",
            sample_transfer_function="LINEAR", sample_reference_white_nits=203.0,
            sdr_sample_color_space="sRGB", sdr_sample_transfer_function="sRGB",
            clip_working_negative=True)
        return hdr, linear_sdr, metadata
    return np.clip(hdr, 0.0, None).astype(np.float32), linear_sdr.astype(np.float32), metadata


def decode_avif(
    path: Path,
    *,
    progress: Callable[[str, str], None] | None = None,
    cancelled: Callable[[], bool] | None = None,
    library_preview: bool = False,
    encoded_samples: bool = False,
) -> tuple[np.ndarray, np.ndarray | None, dict[str, Any]]:
    """Decode plain, direct-HDR, or ISO 21496-1 gain-map AVIF to ACEScg."""
    avifdec = resolve_binary("avifdec")
    if avifdec is None:
        raise GainMapDecodeError("AVIF input requires the bundled avifdec decoder.")
    inspect_started = perf_counter()
    if progress:
        progress("metadata", "Inspecting AVIF gain-map metadata")
    try:
        info = inspect_avif(path)
    except AVIFInfoError as exc:
        raise GainMapDecodeError(f"Could not inspect AVIF input: {exc}") from exc

    inspect_ms = (perf_counter() - inspect_started) * 1000.0
    if info.get("gain_map_present"):
        image, sdr, metadata = _decode_avif_gain_map(
            path, info, progress=progress, cancelled=cancelled, encoded_samples=encoded_samples,
            mac_library=library_preview and sys.platform == "darwin",
        )
        metadata.setdefault("decode_timings_ms", {})["inspect"] = round(inspect_ms, 3)
        return image, sdr, metadata

    if encoded_samples and info.get("icc_profile") not in {None, "Absent"}:
        raise GainMapDecodeError("AVIF ICC interpretation retains Grade's CPU loader.")
    if progress:
        progress("decoding_avif", "Decoding full-resolution AVIF")
    encoded = _decode_avif_pixels(path, avifdec, cancelled=cancelled, uncompressed_png=encoded_samples)
    color_space = _cicp_color_space(info.get("color_primaries"))
    transfer = _cicp_transfer(info.get("transfer_char"))
    if transfer is None:
        raise GainMapDecodeError(
            f"Unsupported or missing AVIF transfer characteristic {info.get('transfer_char')!r}; "
            "manual interpretation after an irreversible decode would be unsafe."
        )
    hdr = encoded if encoded_samples else normalize_to_acescg_bounded(
        encoded, color_space, transfer, cancelled=cancelled
    )
    metadata = {
        "bit_depth": str(info.get("bit_depth", "unknown")),
        "color_space": "ACEScg",
        "transfer_function": "LINEAR",
        "avif_input": True,
        "avif_direct_hdr": transfer in {"PQ", "HLG"},
        "gain_map_applied": False,
        "source_cicp": _cicp_payload(info),
        "orientation": info.get("transformations", "None"),
        "avif_info": _without_raw(info),
        "decode_timings_ms": {"inspect": round(inspect_ms, 3)},
        "decoder_normalized_to_acescg": True,
    }
    if transfer in {"PQ", "HLG"}:
        metadata["decoder_reference_white_nits"] = 203.0
    if encoded_samples:
        metadata["sample_color_space"] = color_space
        metadata["sample_transfer_function"] = transfer
    return hdr.astype(np.float32, copy=False), None, metadata


def decode_avif_preview(path: Path) -> np.ndarray:
    """Decode only the primary AVIF rendition for a fast, color-aware preview.

    Gain-map reconstruction is intentionally reserved for the full import. The
    primary rendition is sufficient for a browser/import thumbnail, but its
    CICP metadata still has to be honored before the image enters ACEScg.
    """
    try:
        info = inspect_avif(path)
    except AVIFInfoError as exc:
        raise GainMapDecodeError(f"Could not inspect AVIF input: {exc}") from exc

    color_space = _cicp_color_space(info.get("color_primaries"))
    transfer = _cicp_transfer(info.get("transfer_char"))
    if transfer is None:
        raise GainMapDecodeError(
            f"Unsupported or missing AVIF transfer characteristic {info.get('transfer_char')!r}; "
            "a color-safe preview cannot be generated."
        )
    if color_space is None and transfer not in {"PQ", "HLG"}:
        raise GainMapDecodeError(
            f"Unsupported or missing AVIF color primaries {info.get('color_primaries')!r}; "
            "a color-safe preview cannot be generated."
        )

    encoded = _decode_avif_primary_pixels(path, bit_depth=int(info.get("bit_depth", 8)))
    return normalize_to_acescg_bounded(encoded, color_space, transfer).astype(np.float32)


def _avif_gain_map_headrooms(info: dict[str, Any]) -> tuple[float, float]:
    gain = info.get("gain_map") or {}
    headrooms = [gain.get("base_headroom"), gain.get("alternate_headroom")]
    if any(value is None for value in headrooms):
        raise GainMapDecodeError("AVIF gain-map metadata is missing base or alternate HDR headroom.")
    hdr_headroom = max(float(value) for value in headrooms)
    sdr_headroom = min(float(value) for value in headrooms)
    if hdr_headroom <= sdr_headroom + 1e-6:
        raise GainMapDecodeError("AVIF gain-map metadata does not define distinct SDR and HDR renditions.")
    return hdr_headroom, sdr_headroom


def _native_avif_route(mac_library: bool) -> str:
    # On Mac only AV1 tile decoding uses workers. Gain-map rows are serial.
    return "native-tile-decode" if mac_library else "native-parallel-rows"


def _reconstruct_avif_hdr(path, temp_dir, utility, hdr_headroom, *, cancelled=None,
                          mac_library=False, resolution=None):
    # Preserve the import decoder's choice of transport and its libavif
    # gain-map math, including the 10-bit YUV to 16-bit RGB boundary.
    # The dedicated Mac preview tool must never be discovered by Grade,
    # Proof or delivery checks. Only trust the copy inside this installation.
    if mac_library:
        native = bundled_binary_dir() / "hdrf-library-avif-decode"
        if not native.is_file():
            native = None
    else:
        native = resolve_binary("hdrf-avif-decode")
    if native is not None:
        raw_path = temp_dir / "hdr.rgb16"
        try:
            decoded = _run([str(native), str(path), str(raw_path), _format_float(hdr_headroom)], cancelled=cancelled)
            dimensions = json.loads(decoded.stdout)
            width, height = int(dimensions["width"]), int(dimensions["height"])
            if mac_library and resolution != f"{width}x{height}":
                raise ValueError("Native AVIF rendition dimensions disagree with the source")
            if width <= 0 or height <= 0 or raw_path.stat().st_size != width * height * 6:
                raise ValueError("Incomplete native AVIF rendition")
        except (GainMapDecodeError, OSError, ValueError, KeyError, TypeError, OverflowError):
            if cancelled is not None and cancelled():
                raise GainMapDecodeError("Import cancelled")
        else:
            from .library_diagnostics import log
            match = re.search(r"threads=(\d+) decode_ms=([\d.]+) reconstruction_ms=([\d.]+)", decoded.stderr)
            if match:
                log("picture_avif_native_stages", path=str(path), route=_native_avif_route(mac_library),
                    workers=int(match[1]), decode_ms=float(match[2]), reconstruction_ms=float(match[3]),
                    duration_ms=float(match[2])+float(match[3]))
            return raw_path, (height, width)

    hdr_png = temp_dir / "hdr.png"
    _run(
        [
            str(utility),
            "tonemap",
            str(path),
            str(hdr_png),
            "--headroom",
            _format_float(hdr_headroom),
            "--cicp-output",
            "9/16/9",
            "-d",
            "10",
        ],
        cancelled=cancelled,
    )
    return hdr_png, None


@contextmanager
def avif_delivery_hdr_bands(path: Path, rows: int):
    """Read the import-equivalent HDR rendition in bands for a delivery check."""
    avifdec = resolve_binary("avifdec")
    utility = resolve_binary("avifgainmaputil")
    try:
        # --info actually decodes both AV1 items. One worker avoids AOM's
        # per-superblock scratch for row threading, while validating both items.
        info = inspect_avif(path, jobs=1)
    except AVIFInfoError as exc:
        raise GainMapDecodeError(f"Could not inspect AVIF input: {exc}") from exc

    with TemporaryDirectory(prefix="hdr_finisher_avif_ceiling_") as directory:
        temp_dir = Path(directory)
        if info.get("gain_map_present"):
            if utility is None:
                raise GainMapDecodeError("AVIF gain-map input requires both avifgainmaputil and avifdec.")
            # Validate first so missing metadata stays a GainMapDecodeError.
            hdr_headroom, sdr_headroom = _avif_gain_map_headrooms(info)
            gain = info["gain_map"]
            if gain["base_headroom"] > sdr_headroom + 1e-6 or _cicp_transfer(info.get("transfer_char")) is None:
                raise GainMapDecodeError("AVIF Gain Map delivery requires a supported SDR base rendition.")
            raw_path, shape = _reconstruct_avif_hdr(path, temp_dir, utility, hdr_headroom)
            color_space, transfer = "BT.2020", "PQ"
        else:
            color_space = _cicp_color_space(info.get("color_primaries"))
            transfer = _cicp_transfer(info.get("transfer_char"))
            if transfer is None:
                raise GainMapDecodeError(f"Unsupported or missing AVIF transfer characteristic {info.get('transfer_char')!r}.")
            raw_path = temp_dir / "hdr.png"
            _run([str(avifdec), "--jobs", "1", "-d", "16", str(path), str(raw_path)])
            shape = None

        channels, dtype = 3, np.dtype("<u2")
        if shape is None:
            raw_path, shape, channels, dtype = _spool_avif_png_samples(raw_path)
        height, width = shape
        if info.get("resolution") != f"{width}x{height}":
            raise GainMapDecodeError("AVIF reconstruction does not match the primary dimensions.")

        maximum = np.float32(np.iinfo(dtype).max)
        with raw_path.open("rb") as raw:
            def bands():
                for top in range(0, height, rows):
                    band_rows = min(rows, height - top)
                    samples = np.fromfile(raw, dtype=dtype, count=band_rows * width * channels)
                    if samples.size != band_rows * width * channels:
                        raise GainMapDecodeError("Incomplete AVIF HDR rendition.")
                    encoded = samples.reshape(band_rows, width, channels).astype(np.float32)
                    encoded *= np.float32(1.0) / maximum
                    rgb = np.repeat(encoded, 3, axis=2) if channels == 1 else encoded[..., :3]
                    yield normalize_to_acescg(rgb, color_space, transfer).astype(np.float32, copy=False)

            yield shape, bands()


def _spool_avif_png_samples(path: Path) -> tuple[Path, tuple[int, int], int, np.dtype]:
    # libvips reads libavif's PNG sequentially and writes native-endian
    # integers to disk, preserving the 16-bit samples without a full RGB array.
    import pyvips

    # As in library_reduced: no unaccounted libvips operation cache.
    pyvips.cache_set_max(0)
    target = path.with_suffix(".raw")
    try:
        source = pyvips.Image.new_from_file(str(path), access="sequential", fail_on="error")
        dtype = {"uchar": np.dtype("u1"), "ushort": np.dtype("u2")}.get(source.format)
        if dtype is None or source.bands not in {1, 3, 4}:
            raise GainMapDecodeError("avifdec returned an unsupported pixel layout.")
        shape, channels = (source.height, source.width), source.bands
        source.rawsave(str(target))
    except pyvips.Error as exc:
        raise GainMapDecodeError(f"Could not read reconstructed AVIF pixels: {exc}") from exc
    return target, shape, channels, dtype


def _decode_avif_gain_map(
    path: Path,
    info: dict[str, Any],
    *,
    progress: Callable[[str, str], None] | None = None,
    cancelled: Callable[[], bool] | None = None,
    mac_library: bool = False,
    encoded_samples: bool = False,
) -> tuple[np.ndarray, np.ndarray, dict[str, Any]]:
    utility = resolve_binary("avifgainmaputil")
    avifdec = resolve_binary("avifdec")
    if utility is None or avifdec is None:
        raise GainMapDecodeError(
            "AVIF gain-map input requires both avifgainmaputil and avifdec; "
            "refusing to return only the base rendition."
        )
    # Validate first so missing metadata stays a GainMapDecodeError.
    hdr_headroom, sdr_headroom = _avif_gain_map_headrooms(info)
    gain = info["gain_map"]

    timings: dict[str, float] = {}
    with TemporaryDirectory(prefix="hdr_finisher_avif_gainmap_decode_") as temp_name:
        temp_dir = Path(temp_name)
        if progress:
            progress("hdr_reconstruction", "Reconstructing full-resolution HDR gain map")
        phase_started = perf_counter()
        hdr_path, shape = _reconstruct_avif_hdr(
            path, temp_dir, utility, hdr_headroom, cancelled=cancelled,
            mac_library=mac_library, resolution=info.get("resolution"),
        )
        if shape is None:
            reconstruction_route = "serial-utility"
            encoded_hdr = _decode_png_pixels(hdr_path)
        else:
            reconstruction_route = _native_avif_route(mac_library)
            encoded_hdr = np.fromfile(hdr_path, dtype="<u2").reshape(*shape, 3).astype(np.float32)
            encoded_hdr *= np.float32(1.0) / np.float32(65535)
        timings["hdr_reconstruction"] = round((perf_counter() - phase_started) * 1000.0, 3)
        from .library_diagnostics import log
        log("picture_avif_reconstruction", path=str(path), route=reconstruction_route,
            duration_ms=timings["hdr_reconstruction"])

        if progress:
            progress("sdr_decode", "Decoding the AVIF SDR base rendition")
        phase_started = perf_counter()
        base_is_sdr = float(gain["base_headroom"]) <= float(gain["alternate_headroom"])
        if base_is_sdr and abs(float(gain["base_headroom"]) - sdr_headroom) <= 1e-6:
            encoded_sdr = _decode_avif_primary_pixels(path, bit_depth=int(info.get("bit_depth", 8)))
            sdr_color = _cicp_color_space(info.get("color_primaries"))
            sdr_transfer = _cicp_transfer(info.get("transfer_char"))
            exact_sdr_base = True
        else:
            sdr_avif = temp_dir / "sdr-rendition.avif"
            _run(
                [
                    str(utility),
                    "tonemap",
                    str(path),
                    str(sdr_avif),
                    "--headroom",
                    _format_float(sdr_headroom),
                    "--cicp-output",
                    "1/13/0",
                    "-y",
                    "444",
                    "-d",
                    "8",
                    "-q",
                    "100",
                ],
                cancelled=cancelled,
            )
            encoded_sdr = _decode_avif_pixels(
                sdr_avif, avifdec, temp_dir / "sdr.png", cancelled=cancelled
            )
            sdr_color, sdr_transfer, exact_sdr_base = "sRGB", "sRGB", False
        timings["sdr_rendition"] = round((perf_counter() - phase_started) * 1000.0, 3)

        phase_started = perf_counter()
        metadata_text = _run(
            [str(utility), "printmetadata", str(path)], cancelled=cancelled
        ).stdout
        timings["metadata"] = round((perf_counter() - phase_started) * 1000.0, 3)

    if progress:
        progress("color_conversion", "Converting AVIF renditions to the working space")
    phase_started = perf_counter()
    hdr = encoded_hdr if encoded_samples else _normalize_to_acescg_in_strips(
        encoded_hdr, "BT.2020", "PQ", cancelled=cancelled
    )
    if sdr_transfer is None:
        raise GainMapDecodeError("The AVIF SDR rendition has no supported transfer characteristic.")
    linear_sdr = encoded_sdr if encoded_samples else _normalize_sdr_reference_in_strips(
        encoded_sdr, sdr_color, sdr_transfer, cancelled=cancelled
    )
    timings["color_conversion"] = round((perf_counter() - phase_started) * 1000.0, 3)
    if hdr.shape[:2] != linear_sdr.shape[:2]:
        raise GainMapDecodeError(
            f"AVIF gain-map renditions disagree on dimensions: HDR {hdr.shape[:2]}, SDR {linear_sdr.shape[:2]}."
        )

    metadata = {
        "bit_depth": str((info.get("alternate_image") or {}).get("bit_depth", "10")),
        "color_space": "ACEScg",
        "transfer_function": "LINEAR",
        "avif_input": True,
        "avif_gain_map": True,
        "gain_map_applied": True,
        "sdr_base_preserved": exact_sdr_base,
        "reference_white_nits": None,
        "decoder_reference_white_nits": 203.0,
        "hdr_capacity_stops": hdr_headroom,
        "hdr_capacity_ratio": float(2.0**hdr_headroom),
        "source_cicp": _cicp_payload(info),
        "alternate_cicp": _cicp_payload(info.get("alternate_image") or {}),
        "gain_map_metadata": _parse_avif_gain_map_metadata(metadata_text),
        "orientation": info.get("transformations", "None"),
        "avif_info": _without_raw(info),
        "decode_timings_ms": timings,
        "decoder_normalized_to_acescg": True,
    }
    if encoded_samples:
        metadata.update(sample_color_space="BT.2020", sample_transfer_function="PQ",
            sdr_sample_color_space=sdr_color, sdr_sample_transfer_function=sdr_transfer)
    return hdr.astype(np.float32, copy=False), linear_sdr.astype(np.float32, copy=False), metadata


def _decode_avif_pixels(
    path: Path,
    avifdec: Path,
    output: Path | None = None,
    *,
    cancelled: Callable[[], bool] | None = None,
    uncompressed_png: bool = False,
) -> np.ndarray:
    if output is not None:
        png_path = output
        png_path.parent.mkdir(parents=True, exist_ok=True)
        _run(
            [str(avifdec), "--jobs", str(os.environ.get("HDR_CPU_THREADS", logical_cpus())), "-d", "16", *(["--png-compress", "0"] if uncompressed_png else []), str(path), str(png_path)],
            cancelled=cancelled,
        )
        return _decode_png_pixels(png_path)

    with TemporaryDirectory(prefix="hdr_finisher_avif_decode_") as temp_name:
        png_path = Path(temp_name) / "decoded.png"
        _run(
            [str(avifdec), "--jobs", str(os.environ.get("HDR_CPU_THREADS", logical_cpus())), "-d", "16", *(["--png-compress", "0"] if uncompressed_png else []), str(path), str(png_path)],
            cancelled=cancelled,
        )
        return _decode_png_pixels(png_path)


def _decode_avif_primary_pixels(path: Path, *, bit_depth: int = 8) -> np.ndarray:
    """Decode the primary AVIF item directly, retaining its integer precision."""
    try:
        import imagecodecs
    except ImportError as exc:
        raise GainMapDecodeError("imagecodecs is required for direct AVIF base decoding.") from exc
    try:
        array = np.asarray(imagecodecs.avif_decode(path.read_bytes()))
    except Exception as exc:
        raise GainMapDecodeError(f"Could not decode the AVIF base rendition: {exc}") from exc
    if array.ndim == 2:
        array = np.repeat(array[..., None], 3, axis=2)
    if array.ndim != 3 or array.shape[2] < 3:
        raise GainMapDecodeError(f"AVIF base decode returned an unsupported pixel layout {array.shape}.")
    if np.issubdtype(array.dtype, np.integer):
        storage_bits = int(np.iinfo(array.dtype).bits)
        if bit_depth < 1 or bit_depth > storage_bits:
            raise GainMapDecodeError(
                f"AVIF declares an invalid {bit_depth}-bit primary in {storage_bits}-bit storage."
            )
        maximum = np.float32((1 << bit_depth) - 1)
        if int(array.max(initial=0)) > int(maximum):
            raise GainMapDecodeError(
                f"AVIF primary samples exceed the declared {bit_depth}-bit range."
            )
        array = array.astype(np.float32)
        array *= np.float32(1.0) / maximum
    else:
        array = array.astype(np.float32)
    return array[..., :3]

def _decode_png_pixels(path: Path) -> np.ndarray:
    try:
        import imagecodecs
    except ImportError as exc:
        raise GainMapDecodeError("imagecodecs is required to retain 10/12-bit AVIF decoder output.") from exc

    decoded = imagecodecs.png_decode(path.read_bytes())
    array = np.asarray(decoded)
    if array.ndim == 2:
        array = np.repeat(array[..., None], 3, axis=2)
    if array.ndim != 3 or array.shape[2] < 3:
        raise GainMapDecodeError(f"avifdec returned an unsupported pixel layout {array.shape}.")
    if np.issubdtype(array.dtype, np.integer):
        maximum = np.float32(np.iinfo(array.dtype).max)
        array = array.astype(np.float32)
        array *= np.float32(1.0) / maximum
    else:
        array = array.astype(np.float32)
    return array[..., :3]


def _normalize_to_acescg_in_strips(
    image: np.ndarray,
    color_space: str | None,
    transfer: str | None,
    *,
    rows: int = 128,
    cancelled: Callable[[], bool] | None = None,
) -> np.ndarray:
    """Compatibility wrapper around the shared bounded normalizer."""
    return normalize_to_acescg_bounded(
        image, color_space, transfer, rows=rows, cancelled=cancelled
    )


def _normalize_sdr_reference_in_strips(
    image: np.ndarray,
    color_space: str | None,
    transfer: str | None,
    *,
    rows: int = 128,
    cancelled: Callable[[], bool] | None = None,
) -> np.ndarray:
    """Convert an encoded SDR rendition to linear sRGB in bounded memory."""
    result = image.astype(np.float32, copy=False)
    strip_rows = max(1, int(rows))
    for start in range(0, result.shape[0], strip_rows):
        if cancelled is not None and cancelled():
            raise GainMapDecodeError("Import cancelled")
        stop = min(start + strip_rows, result.shape[0])
        acescg = sanitize_array(normalize_to_acescg(result[start:stop], color_space, transfer))
        linear_srgb = acescg_to_linear_srgb(acescg)
        result[start:stop] = np.clip(linear_srgb, 0.0, 1.0)
    return result


def _parse_avif_gain_map_metadata(output: str) -> dict[str, Any]:
    metadata: dict[str, Any] = {}
    for line in output.splitlines():
        match = re.match(r"\s*\*\s*([^:]+):\s*(.*)$", line)
        if not match:
            continue
        key = match.group(1).strip().lower().replace(" ", "_")
        value = match.group(2).strip()
        leading = re.match(r"([-+]?[0-9]*\.?[0-9]+)", value)
        metadata[key] = float(leading.group(1)) if leading else value
    return metadata


def _cicp_payload(info: dict[str, Any]) -> dict[str, Any]:
    return {
        "color_primaries": info.get("color_primaries"),
        "transfer_characteristics": info.get("transfer_char"),
        "matrix_coefficients": info.get("matrix_coeffs"),
    }


def _cicp_color_space(value: Any) -> str | None:
    mapping = {1: "sRGB", 9: "BT.2020", 12: "Display P3"}
    return mapping.get(value)


def _cicp_transfer(value: Any) -> str | None:
    mapping = {1: "BT.709", 8: "LINEAR", 13: "sRGB", 16: "PQ", 18: "HLG"}
    return mapping.get(value)


def _without_raw(info: dict[str, Any]) -> dict[str, Any]:
    return {key: value for key, value in info.items() if key != "raw"}


def _srgb_eotf(image: np.ndarray) -> np.ndarray:
    encoded = np.clip(image.astype(np.float32, copy=False), 0.0, 1.0)
    return np.where(
        encoded <= np.float32(0.04045),
        encoded / np.float32(12.92),
        np.power((encoded + np.float32(0.055)) / np.float32(1.055), np.float32(2.4)),
    ).astype(np.float32)


def _apply_exif_orientation(image: np.ndarray, orientation: int) -> np.ndarray:
    if orientation == 2:
        return np.flip(image, axis=1).copy()
    if orientation == 3:
        return np.flip(image, axis=(0, 1)).copy()
    if orientation == 4:
        return np.flip(image, axis=0).copy()
    if orientation == 5:
        return np.transpose(image, (1, 0, 2)).copy()
    if orientation == 6:
        return np.rot90(image, k=3).copy()
    if orientation == 7:
        return np.flip(np.transpose(image, (1, 0, 2)), axis=(0, 1)).copy()
    if orientation == 8:
        return np.rot90(image, k=1).copy()
    return image


def _bytes_io(payload: bytes):
    from io import BytesIO

    return BytesIO(payload)


def _format_float(value: float) -> str:
    return f"{value:.8f}".rstrip("0").rstrip(".")


def _run(
    command: list[str], *, cancelled: Callable[[], bool] | None = None
) -> subprocess.CompletedProcess[str]:
    try:
        process = subprocess.Popen(
            command,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            **hidden_window_options(),
        )
    except OSError as exc:
        raise GainMapDecodeError(f"Could not start {Path(command[0]).name}: {exc}") from exc
    while True:
        try:
            stdout, stderr = process.communicate(timeout=0.1)
            break
        except subprocess.TimeoutExpired:
            if cancelled is None or not cancelled():
                continue
            process.terminate()
            try:
                stdout, stderr = process.communicate(timeout=1.0)
            except subprocess.TimeoutExpired:
                process.kill()
                stdout, stderr = process.communicate()
            raise GainMapDecodeError("Import cancelled")
    result = subprocess.CompletedProcess(command, process.returncode, stdout, stderr)
    if result.returncode != 0:
        detail = result.stderr.strip() or result.stdout.strip() or f"Command failed with exit code {result.returncode}."
        raise GainMapDecodeError(detail)
    return result
