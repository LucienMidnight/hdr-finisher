"""Library-only decoded RGB boundary. Grade/export/Proof keep their loader."""
from pathlib import Path
from time import perf_counter

import numpy as np
from PIL import Image

from . import loader
from .color import _LINEAR_SRGB_TO_ACESCG, _ACESCG_TO_LINEAR_SRGB, _ACESCG_TO_LINEAR_BT2020
from .library_gpu_raw import NotEligible, _identity
from .models import SourceInterpretationOverride, SourceImageDescriptor, SourceReference, EditDocument, HDRAnalysis
from .import_defaults import starting_adjustments
from .source_luminance import describe_source_luminance

VERSION = "library-rgb-reduced-v6"



# Steve, November 2, 2026: the Library assumes a starting interpretation for
# untagged or unrecognised colour instead of refusing the photo. Integer
# samples are taken as sRGB, floating-point samples as linear Rec.709. A colour
# space chosen in Grade always wins. Nothing is saved for an assumption.
ASSUMED_SRGB = {"color_space": "sRGB", "transfer_function": "sRGB", "label": "sRGB"}
ASSUMED_LINEAR = {"color_space": "sRGB", "transfer_function": "LINEAR", "label": "linear Rec.709"}


def assumed_for(floating, override=None, declared=None):
    """The assumption for decoded samples whose primaries are unresolved.
    A recognised but unsupported profile (ProPhoto RGB) is named for the note."""
    if (override or {}).get("color_space"):
        return None
    return dict(ASSUMED_LINEAR if floating else ASSUMED_SRGB,
                unsupported=declared if declared == loader.PROPHOTO else None)


def assumed_interpretation(path, override=None):
    """Header-only: what the Library assumes for this file, or None when the
    file states its colour (or Grade chose one). TIFF and EXR only."""
    if (override or {}).get("color_space"):
        return None
    from .file_gate import decode_suffix
    suffix = decode_suffix(Path(path))
    if suffix in {".tif", ".tiff"}:
        import tifffile
        with tifffile.TiffFile(path) as tif:
            page = tif.pages[0]
            tag = page.tags.get("InterColorProfile") or page.tags.get("ICCProfile")
            if tag is not None and np.dtype(page.dtype) in (np.dtype("uint8"), np.dtype("uint16")):
                try:
                    from PIL import ImageCms
                    from io import BytesIO
                    if ImageCms.ImageCmsProfile(BytesIO(tag.value)).profile.xcolor_space.strip() == "RGB":
                        return None
                except (OSError, ValueError):
                    pass
            declared = loader._classify_icc_profile_name(loader._read_icc_profile_name(tag.value)) if tag is not None else None
            return assumed_for(np.dtype(page.dtype).kind == "f", declared=declared)
    if suffix == ".exr":
        import OpenEXR
        file = OpenEXR.InputFile(str(path))
        try:
            header = file.header()
        finally:
            file.close()
        name, _, confident = loader._infer_exr_chromaticities(header.get("chromaticities"))
        interop, _, interop_confident = loader._infer_exr_color_interop_id(header.get("colorInteropID"))
        _, _, resolved, _ = loader._resolve_exr_color_space(name, confident, interop, interop_confident)
        return None if resolved else assumed_for(True)
    return None


def decoded(path, inputs, edge=2560, cancelled=None):
    from .file_gate import decode_suffix
    path = Path(path).resolve(strict=True)
    suffix = decode_suffix(path)  # by contents when they differ from the extension
    if suffix in {".exr", ".hdr", ".pfm", ".tif", ".tiff", ".jxl", ".avif", ".heic", ".heif"}:
        return decoded_precision(path, inputs, edge=edge, cancelled=cancelled)
    if suffix not in {".jpg", ".jpeg", ".png"}:
        raise NotEligible("RGB preparation currently supports ordinary JPEG/PNG only")
    if SourceInterpretationOverride.model_validate(inputs["interpretation_override"]) != SourceInterpretationOverride():
        raise NotEligible("RGB interpretation overrides retain Grade's CPU loader")
    if suffix != ".png" and loader.is_ultrahdr_jpeg(path):
        return decoded_precision(path, inputs, edge=edge)
    identity = _identity(path)
    start = perf_counter()
    from .library_reduced import jpeg_open
    from PIL import JpegImagePlugin, PngImagePlugin
    # Header-only inspection does not allocate a decoded image.
    opener = PngImagePlugin.PngImageFile if suffix == ".png" else JpegImagePlugin.JpegImageFile
    with opener(path) as image:
        orientation = int(image.getexif().get(274, 1))
        original_size = image.size[::-1] if orientation in {5,6,7,8} else image.size
        original_mode = image.mode
        icc = image.info.get("icc_profile")
    # This is the very same CPU orientation/ICC boundary used by Grade.
    if edge <= 2560 and suffix == ".png":
        from .library_reduced import png
        pixels, metadata = png(path)
    else:
        pixels, metadata = loader._load_with_pillow(path, encoded_samples=True,
            draft_edge=5120 if edge <= 2560 else None,
            image_factory=jpeg_open if edge <= 2560 and suffix != ".png" else None)
    if metadata.get("needs_color_override") or metadata.get("color_space") != "sRGB":
        raise NotEligible("ICC interpretation is unresolved or not representable as sRGB")
    if _identity(path) != identity:
        raise ValueError("Photo changed during RGB decode.")
    height, width = pixels.shape[:2]
    return {
        "rgb": True, "adapter_version": VERSION, "path": str(path), "identity": identity,
        "width": width, "height": height, "flip": 0,
        "mosaic_bytes": pixels.nbytes, "sample_stride": max(1, int(np.ceil(np.sqrt(width * height / 2_000_000)))),
        "layout": {"order": "HWC", "channels": ["R", "G", "B"], "row_stride": pixels.strides[0],
                   "dtype": str(pixels.dtype), "effective_bits": 8, "code_range": [0, 255],
                   "alpha": "discarded by Grade decoder", "ownership": "request-owned", "original_mode": original_mode,
                   "data_window": [0, 0, width, height], "display_window": [0, 0, width, height], "origin": [0, 0]},
        "orientation": {"original": orientation, "applied": True},
        "colour": {"primaries": "sRGB", "transfer": "sRGB", "original_dimensions":list(original_size), "icc_present": bool(icc),
                   "icc_applied_cpu": bool(metadata.get("icc_converted_to_srgb")),
                   "original_profile": metadata.get("source_icc_profile_name"), "decoder_normalized": False,
                   "eotf_applied": False, "reference_white_nits": inputs["hdr_reference_white_nits"],
                   "linear_reference": "scene_0_18", "authored_sdr": True},
        "rgb_to_acescg": _LINEAR_SRGB_TO_ACESCG.T.tolist(),
        "acescg_to_srgb": _ACESCG_TO_LINEAR_SRGB.T.tolist(),
        "acescg_to_bt2020": _ACESCG_TO_LINEAR_BT2020.T.tolist(),
        "decode_ms": (perf_counter() - start) * 1000,
        "decoder_version": loader.SOURCE_DECODER_VERSION,
        "colour_version": loader.SOURCE_COLOR_TRANSFORM_VERSION,
    }, [memoryview(np.ascontiguousarray(pixels)).cast("B")]


def decoded_precision(path, inputs, edge=2560, cancelled=None):
    """Use decoder-owned float32 samples, before transfer/gamut preparation."""
    from . import color
    from .file_gate import decode_suffix
    identity = _identity(path)
    start = perf_counter()
    suffix = decode_suffix(path)
    facts = {}
    reference = None
    if suffix in {".jpg", ".jpeg"}:
        try:
            pixels, reference, metadata = loader.decode_ultrahdr_jpeg(path, encoded_samples=True)
        except loader.GainMapDecodeError as error:
            raise NotEligible(str(error)) from error
        facts.update(effective_bits=16, orientation=metadata["orientation"])
    elif suffix == ".jxl":
        from .jpegxl import inspect_jpegxl, _standard_data_interpretation, _rgb_profile
        info = inspect_jpegxl(path)
        colour = info.get("app_metadata") or _standard_data_interpretation(info)
        override = inputs["interpretation_override"]
        manual = any(value is not None for value in override.values())
        unresolved = "Not supported: JPEG XL source colour is unresolved. Open it in Grade to choose its source interpretation."
        complete = ((override.get("color_space") or colour.get("color_space"))
                    and (override.get("transfer_function") or colour.get("transfer_function")))
        if not complete and (manual or not _rgb_profile(info)):
            raise NotEligible(unresolved)
        pixels, metadata = loader.decode_jpegxl(path, encoded_samples=True, apply_icc=not manual)
        if metadata.get("needs_color_override") and not (override.get("color_space") and override.get("transfer_function")):
            raise NotEligible(unresolved)
        if manual and metadata.get("sample_color_space"):
            # Overrides interpret encoded samples once, as in Grade's loader.
            metadata["color_space"] = metadata["sample_color_space"]
            metadata["transfer_function"] = metadata["sample_transfer_function"]
            metadata.pop("decoder_normalized_to_acescg", None)
            metadata.pop("decoder_reference_white_nits", None)
        facts.update(orientation=None, effective_bits=int(metadata["bit_depth"]), sample_type=metadata["sample_type"], jpegxl_info=metadata["jpegxl_info"])
    elif suffix == ".avif":
        try:
            pixels, reference, metadata = loader.decode_avif(
                path, encoded_samples=True, library_preview=True, cancelled=cancelled
            )
        except loader.GainMapDecodeError as error:
            raise NotEligible(str(error)) from error
        facts.update(effective_bits=int(metadata["bit_depth"]), intermediate_bits=16, orientation=metadata["orientation"])
    elif suffix in {".heic", ".heif"}:
        try:
            pixels, metadata = loader._load_heif(path, library_samples=True)
        except loader.LoaderError as error:
            raise NotEligible(str(error)) from error
        reference = metadata.pop("sdr_reference_image", None)
        if reference is not None:
            metadata.update(sdr_sample_color_space="sRGB", sdr_sample_transfer_function="LINEAR")
        facts.update(orientation=None, effective_bits=32 if metadata["bit_depth"] == "32f" else int(metadata["bit_depth"]), primary_index=metadata["heif_primary_index"])
    elif suffix == ".exr":
        pixels, metadata = loader._load_exr(path, combined_channels=True)
        import OpenEXR
        file = OpenEXR.InputFile(str(path))
        try:
            exr = file.header()
            for name in ("dataWindow", "displayWindow"):
                box = exr[name]
                facts[name] = [box.min.x, box.min.y, box.max.x + 1, box.max.y + 1]
            facts["compression"] = str(exr.get("compression"))
            facts["white_luminance"] = exr.get("whiteLuminance")
            facts["channel_types"] = {name: str(exr["channels"][name].type) for name in metadata["selected_rgb_channels"]}
            facts["effective_bits"] = [16 if kind == "HALF" else 32 for kind in facts["channel_types"].values()]
        finally:
            file.close()
    elif suffix in {".tif", ".tiff"}:
        pixels, metadata = loader._load_tiff(path, library_edge=5120 if edge <= 2560 else None, cancelled=cancelled)
        import tifffile
        with tifffile.TiffFile(path) as tif:
            page = tif.pages[0]
            tag = page.tags.get("Orientation")
            facts["orientation"] = int(tag.value) if tag else 1
            facts["bits_per_sample"] = page.bitspersample
            facts["sample_format"] = str(page.sampleformat)
        # The shared TIFF loader has applied orientation to the decoded samples.
    else:
        try:
            pixels, metadata = loader._load_hdr_like(path)
        except Exception as error:
            raise NotEligible("HDR/PFM imageio decoder unavailable: " + str(error)) from error
    decode_ms = (perf_counter() - start) * 1000
    from .library_diagnostics import log
    from .cpu_budget import logical_cpus
    log("picture_rgb_decode", path=str(path), route="decoded-samples-to-gpu",
        format=suffix, workers=logical_cpus(), duration_ms=decode_ms,
        has_reference=reference is not None)
    original_interpretation = {key:metadata.get(key) for key in ("color_space","transfer_function","needs_color_override")}
    override = {k: v for k, v in inputs["interpretation_override"].items() if v is not None}
    if reference is not None and override:
        raise NotEligible("Gain-map interpretation overrides retain the CPU loader")
    decoder_normalized = bool(metadata.get("decoder_normalized_to_acescg"))
    sample_space = metadata.get("sample_color_space")
    sample_transfer = metadata.get("sample_transfer_function")
    if decoder_normalized and override:
        # Grade applies overrides AFTER decoder normalization at 203 nits.
        # Keep this less common first transform CPU-owned, then use the shared GPU.
        pixels = color.normalize_to_acescg_bounded(pixels, sample_space, sample_transfer)
    for key in ("color_space", "transfer_function"):
        if override.get(key):
            metadata[key] = override[key]
            label = "source_" + key + "_label"
            if label in metadata:
                metadata[label] = override[key]
    if override.get("color_space") and (metadata.get("transfer_function") or color.detect_transfer_function(metadata, suffix)):
        metadata["needs_color_override"] = False
    if override: metadata["user_override"] = override
    metadata["color_space"] = color.detect_color_space(metadata, suffix)
    metadata["transfer_function"] = metadata.get("transfer_function") or color.detect_transfer_function(metadata, suffix)
    assumed = None
    if metadata.get("needs_color_override") or metadata["color_space"] is None:
        if decoder_normalized or reference is not None:
            raise NotEligible("Not supported: this photo does not say which colour space it uses. Open it in Grade to choose one.")
        assumed = assumed_for(str(metadata.get("bit_depth", "")).startswith("float") or suffix == ".exr", override,
            declared=original_interpretation.get("color_space"))
        metadata.update(color_space=assumed["color_space"], needs_color_override=False,
            transfer_function=override.get("transfer_function") or assumed["transfer_function"],
            assumed_interpretation=assumed["label"])
    operation_space = sample_space if decoder_normalized and not override else metadata["color_space"]
    operation_transfer = sample_transfer if decoder_normalized and not override else metadata["transfer_function"]
    transfer = color._canonical_transfer_function(operation_transfer)
    space = color._canonical_colourspace(operation_space, transfer)
    if transfer is None:
        transfer = "sRGB" if space in {color.SRGB_COLOURSPACE, color.DISPLAY_P3_COLOURSPACE} else "LINEAR"
    if transfer not in {"LINEAR", "ACEScg", "sRGB", "BT.709", "PQ", "HLG"}:
        raise NotEligible("RGB transfer " + str(transfer) + " retains Grade's CPU normalization")
    if transfer in {"PQ", "HLG"} and suffix not in {".jxl", ".avif", ".heic", ".heif"}:
        raise NotEligible("PQ/HLG preparation is qualified only for Batch 3 codecs")
    if space == color.ACESCG_COLOURSPACE and transfer not in {"BT.709", "PQ", "HLG"}: transfer = "LINEAR"
    linear_reference = override.get("linear_reference") or "scene_0_18"
    if linear_reference == "diffuse_white_1_0" and str(metadata["transfer_function"]).upper() != "LINEAR":
        raise loader.LoaderError("The 1.0 diffuse-white reference is only valid for linear sources.")
    if pixels.ndim == 2: pixels = pixels[..., None]
    if pixels.ndim != 3 or pixels.shape[-1] == 2:
        raise NotEligible("Unsupported decoded RGB sample layout")
    if pixels.shape[-1] == 1: pixels = np.repeat(pixels, 3, axis=2)
    pixels = np.ascontiguousarray(pixels[..., :3], dtype="<f4")
    # Same finite boundary as normalize_to_acescg; band temporaries stay bounded.
    from .color import sanitize_finite_array
    for row in range(0, pixels.shape[0], 128):
        band = pixels[row:row+128]
        if not np.isfinite(band).all():
            band[:] = sanitize_finite_array(band)
    h, w = pixels.shape[:2]
    authored = not decoder_normalized and (color.display_referred_sdr(metadata["color_space"], metadata["transfer_function"], suffix)
        or (metadata.get("icc_converted_to_linear_srgb") and not override))
    matrix_space = color.hdr_source_colourspace(operation_space, transfer) if transfer in {"PQ", "HLG"} else operation_space
    matrix = color.normalize_to_acescg(np.eye(3, dtype=np.float32), matrix_space, "LINEAR").T
    # Grade asks the source colourspace to decode "sRGB"; BT.2020 uses
    # its own (BT.709-coefficient) curve, without clipping float highlights.
    if transfer == "sRGB" and space == color.BT2020_COLOURSPACE:
        transfer = "BT.2020"
    scale = .18 if linear_reference == "diffuse_white_1_0" else 1.
    if metadata.get("sample_reference_white_nits"):
        scale *= metadata["sample_reference_white_nits"] / inputs["hdr_reference_white_nits"]
    descriptor = SourceImageDescriptor(filename=path.name, suffix=suffix, width=metadata.get("source_width",w), height=metadata.get("source_height",h), channels=3,
        dtype="float32", source_color_space=metadata.get("source_color_space_label",metadata["color_space"]),
        transfer_function=metadata.get("source_transfer_function_label",metadata["transfer_function"]), linear_reference=linear_reference,
        interpretation_mode="manual" if override else "auto", color_space_confident=True)
    if _identity(path) != identity: raise ValueError("Photo changed during RGB decode.")
    header = {"rgb": True, "adapter_version": VERSION, "path": str(path), "identity": identity,
        "width": w, "height": h, "flip": 0, "mosaic_bytes": pixels.nbytes,
        "sample_stride": max(1,int(np.ceil(np.sqrt(w*h/2_000_000)))),
        "layout": {"order":"HWC", "channels":metadata.get("selected_rgb_channels",["R","G","B"]),
            "dtype":"float32", "effective_bits":facts.get("bits_per_sample",facts.get("effective_bits",32)),
            "decoder_dtype":metadata.get("bit_depth"), "row_stride":pixels.strides[0],
            "decoder_code_range": [int(np.iinfo(metadata["bit_depth"]).min),int(np.iinfo(metadata["bit_depth"]).max)] if str(metadata.get("bit_depth","")).startswith(("uint","int")) else None,
            "code_range":None, "ownership":"request-owned", "alpha":"discarded by Grade decoder",
            "data_window":facts.get("dataWindow",[0,0,w,h]), "display_window":facts.get("displayWindow",[0,0,w,h]),
            "origin":facts.get("dataWindow",[0,0])[:2], "decoder_facts":facts},
        "orientation":{"original":facts.get("orientation",1), "applied":suffix in {".jpg", ".jpeg", ".jxl", ".avif", ".heic", ".heif", ".tif", ".tiff"}},
        "colour":{"primaries":operation_space, "transfer":transfer, "decoder_normalized":bool(decoder_normalized and override),
            "grade_decoder_normalized":decoder_normalized,
            "eotf_applied":bool(decoder_normalized and override), "matrix_applied":bool(decoder_normalized and override), "reference_scale_applied":False,
            "original_interpretation":original_interpretation, "reference_white_nits":inputs["hdr_reference_white_nits"],
            "linear_reference":linear_reference, "authored_sdr":authored, "scale":scale,
            "clip_working_negative":bool(metadata.get("clip_working_negative")),
            "decoder_metadata":metadata, "descriptor":descriptor.model_dump(mode="json"), "override":override,
            "assumed":assumed["label"] if assumed else None,
            "unsupported":assumed["unsupported"] if assumed else None},
        "hlg_luminance_weights":color.hlg_luminance_weights(color._canonical_colourspace(matrix_space, transfer)).tolist(),
        "rgb_to_acescg":matrix.tolist(), "acescg_to_srgb":_ACESCG_TO_LINEAR_SRGB.T.tolist(),
        "acescg_to_bt2020":_ACESCG_TO_LINEAR_BT2020.T.tolist(), "decode_ms":decode_ms,
        "decoder_version":loader.SOURCE_DECODER_VERSION, "colour_version":loader.SOURCE_COLOR_TRANSFORM_VERSION,
    }
    parts = [memoryview(pixels).cast("B")]
    if reference is not None:
        reference = np.ascontiguousarray(reference, dtype="<f4")
        if reference.shape != pixels.shape:
            raise NotEligible("Gain-map AVIF renditions disagree on dimensions")
        reference_matrix = color.normalize_to_acescg(np.eye(3,dtype=np.float32),
            metadata["sdr_sample_color_space"], "LINEAR").T
        header["sdr_reference"] = dict(offset=pixels.nbytes, bytes=reference.nbytes,
            width=w,height=h,dtype="float32",transfer=metadata["sdr_sample_transfer_function"],
            rgb_to_acescg=reference_matrix.tolist(), direct_srgb=bool(metadata.get("jpeg_ultrahdr")))
        parts.append(memoryview(reference).cast("B"))
    return header, parts


def compact_gain_map(header, parts, cancelled):
    """Send integer codes only when they reproduce every float32 bit."""
    from .library_reduced import Cancelled
    metadata = header["colour"]["decoder_metadata"]
    if not metadata.get("avif_gain_map") or len(parts) != 2:
        return
    bits = int(metadata["avif_info"].get("bit_depth") or 0) if metadata["sdr_base_preserved"] else 16
    if not 1 <= bits <= 16:
        return
    for index, depth in enumerate((16, bits)):
        maximum = (1 << depth) - 1
        scale = np.float32(1) / np.float32(maximum)
        samples = np.frombuffer(parts[index], "<f4")
        codes = np.empty(samples.size, "<u2")
        for start in range(0, samples.size, 256 * 1024):
            if cancelled():
                raise Cancelled("AVIF transfer cancelled")
            band = slice(start, start + 256 * 1024)
            values = samples[band]
            if not (values.min() >= 0 and values.max() <= 1):
                break
            codes[band] = np.rint(values * maximum)
            restored = codes[band].astype(np.float32) * scale
            if not np.array_equal(restored.view("u4"), values.view("u4")):
                break
        else:
            parts[index] = memoryview(codes).cast("B")
            target = header if index == 0 else header["sdr_reference"]
            target.update(wire_bytes=codes.nbytes, wire_maximum=maximum)
        del samples, codes, values
    header["sdr_reference"]["offset"] = len(parts[0])


def developed(cache, path, header, payload):
    from .sessions import _sha256_file
    path = Path(path).resolve(strict=True)
    if _identity(path) != header["identity"]:
        raise ValueError("Photo changed during RGB preparation.")
    h, w = int(header["height"]), int(header["width"])
    authored = header["colour"].get("authored_sdr", True)
    reference_present = authored or header.get("has_sdr_reference", False)
    plane_count = 6 if reference_present else 3
    pixels = reference = None
    if payload is not None:
        sample_bytes = header.get('sample_bytes', 4)
        if sample_bytes not in (2, 4):
            raise ValueError('Unsupported RGB preview precision.')
        if len(payload) != h * w * plane_count * sample_bytes:
            raise ValueError("Incomplete RGB preview data.")
        planes = np.frombuffer(payload, dtype="<f2" if sample_bytes == 2 else "<f4").reshape(plane_count, h, w)
        # Check and pass on the received planes in place. The scene store makes
        # its half-float copy in row bands, so full-size interleaved float
        # copies here only added memory (+1.5 GB for a 48 MP TIFF at 100%,
        # November 5). The stored values are unchanged.
        for row in range(0, h, 128):
            if not np.all(np.isfinite(planes[:, row:row + 128])):
                raise ValueError("RGB GPU preparation produced invalid samples.")
        pixels = planes[:3].transpose(1, 2, 0)
        reference = planes[3:].transpose(1, 2, 0) if reference_present else None
    peak, robust = header["peaks"], header["robust"]
    # SDR JPEG/PNG cannot gain HDR headroom through a colour matrix.
    analysis = HDRAnalysis(classification="SDR_ONLY", badge_message="Authored SDR file rendition.",
        peak_stops_above_diffuse_white=max(0.0,float(np.log2(max(peak["peak"],1e-20)/.18))), peak_linear=peak["peak"], robust_peak_linear=robust["channel"],
        peak_luma_linear=peak["peak_luma"], robust_peak_luma_linear=robust["luma"],
        peak_bt2020_linear=peak["peak_bt2020"], robust_peak_bt2020_linear=robust["bt2020"])
    white = header["colour"]["reference_white_nits"]
    # A one-value reference supplies the exact full-source SDR peak to defaults.
    colour = header["colour"]
    authored = colour.get("authored_sdr", True)
    if colour.get("descriptor"):
        from .analysis import classify_hdr
        # Classification depends on the exact full-source peak and decoder facts.
        analysis = classify_hdr(np.full((1,1,3),peak["peak"],dtype=np.float32), colour["decoder_metadata"], path.suffix.lower())
        analysis = analysis.model_copy(update={"peak_luma_linear":peak["peak_luma"],
            "peak_bt2020_linear":peak["peak_bt2020"], "robust_peak_linear":robust["channel"],
            "robust_peak_luma_linear":robust["luma"], "robust_peak_bt2020_linear":robust["bt2020"]})
    if not reference_present: reference = None
    look = starting_adjustments(analysis, np.array([peak["sdr"]], dtype=np.float32) if reference_present else None, white)
    source = SourceImageDescriptor(filename=path.name, suffix=path.suffix.lower(),
        width=header["source_width"], height=header["source_height"], channels=3, dtype="float32",
        source_color_space="sRGB", transfer_function="sRGB")
    if colour.get("descriptor"): source = SourceImageDescriptor.model_validate(colour["descriptor"])
    if colour.get("original_dimensions"):
        source=source.model_copy(update=dict(zip(("width","height"),colour["original_dimensions"])))
    from .library_source_jobs import shared_fingerprint
    fingerprint = shared_fingerprint(header.get("source_job"), path, header["identity"], lambda: _sha256_file(path))
    document = EditDocument(hdr_reference_white_nits=white, global_adjustments=look,
        interpretation_override=SourceInterpretationOverride.model_validate(colour.get("override",{})),
        source=SourceReference(filename=path.name, durable_path=str(path), byte_size=path.stat().st_size,
            fingerprint_sha256=fingerprint,
            **({"raw_import_settings":header["raw_import_settings"]} if header.get("raw_import_settings") else {}),
            luminance=describe_source_luminance(source, {**colour.get("decoder_metadata",{}), "sdr_file_rendition": authored}, has_authored_sdr=reference_present)))
    if _identity(path) != header["identity"]:
        raise ValueError("Photo changed during RGB preparation.")
    metadata = {"route": "library-live", "renderer": "gpu", "rgb_adapter": VERSION,
        "starting_look": document.global_adjustments.model_dump(mode="json"), "default_document": document.model_dump(mode="json"),
        "source_width": source.width, "source_height": source.height,
        "source_fingerprint_sha256": fingerprint, "gpu_memory_peak_bytes": header["memory_peak_bytes"],
        "source_analysis": analysis.model_dump(mode="json"), "rgb_contract": {"colour": header["colour"], "layout": header.get("layout"), "orientation": header.get("orientation")},
        **({"assumed_interpretation": colour["assumed"]} if colour.get("assumed") else {}),
        **({"unsupported_colour": colour["unsupported"]} if colour.get("unsupported") else {}),
        **({"dng_tiles": header["dng_diagnostics"]} if header.get("dng_diagnostics") else {}),
        "source_timings_ms": header.get("timing_ms")}
    return cache.build(path, header["edge"], header["source_quality"], decoded=(pixels, reference, metadata))
