from __future__ import annotations

from contextlib import contextmanager, suppress
from contextvars import ContextVar
from copy import deepcopy
from dataclasses import dataclass, replace
from functools import lru_cache
import hashlib
from pathlib import Path
from sqlite3 import Error as SqliteError
from typing import TYPE_CHECKING, Any, Callable
from weakref import finalize

import numpy as np

from .import_bands import run_bands

from .color import aces2065_to_acescg, transform_float32_bounded
from .delivery_frames import empty_lens_array, empty_source_array, source_float32
from .dng_color import D60_XYZ, XYZ_D60_TO_ACESCG, chromatic_adaptation_matrix
from .lens_correction import correct_frame, native_lens_database
from .models import LensCorrectionSettings, RawImportSettings

if TYPE_CHECKING:
    from .linear_dng import LinearDngInspection


RAW_EXTENSIONS = {
    ".dng", ".arw", ".cr2", ".cr3", ".nef", ".nrw", ".raf",
    ".rw2", ".orf", ".ori", ".pef", ".srw",
}

# Parameter-neutralization audits on both supplied DJI sources proved that
# this decoder build ignores OpcodeList3 in both the raw buffer and developed
# output. New LibRaw versions must be audited before mandatory operations run.
VERIFIED_LIBRAW_IGNORES_OPCODE_LIST3 = {(0, 22, 1)}

# LibRaw 0.22.1's cam_xyz_coeff() multiplies cam_xyz (XYZ -> camera rows)
# by its sRGB -> XYZ matrix, normalizes those rows so D65 maps to camera
# unity, and then pseudoinverts the result. Keep this value local and explicit
# so the bridge's interpretation is reviewable without depending on a display
# RGB colourspace helper.
LIBRAW_MATRIX_REFERENCE_WHITE_D65 = np.asarray(
    [0.95047, 1.0, 1.08883], dtype=np.float64
)
CAMERA_LINEAR_PIPELINE = "camera_linear_signed_ahd_opposed_v3"
LEGACY_RAW_PIPELINE = "legacy_libraw_aces_fallback_v1"
OPPOSED_COLOR_METHOD = "opposed_color_v1"
# Prototype: opposed colour, then edge-colour recolouring of clipped areas.
EDGE_COLOUR_METHOD = "edge_colour_v1"
OPPOSED_COLOR_ALGORITHM_VERSION = "hdr-finisher-opposed-color-v1"
OPPOSED_COLOR_THRESHOLD_SAFETY = 0.987


def raw_decode_recipe(settings):
    """Auto Lensfun ignores the profile and database labels it reports back."""
    if settings.lens.mode != "auto":
        return settings
    return settings.model_copy(update={"lens": settings.lens.model_copy(update={"profile_id": None, "database_version": None})})


class RawImportError(RuntimeError):
    """Raised when deterministic RAW development cannot be completed."""


class _CameraLinearUnsupported(ValueError):
    """Internal capability-gate result for the inspectable legacy fallback."""


@dataclass(frozen=True)
class CameraLinearMetadata:
    """Validated metadata needed after LibRaw's camera-RGB transport.

    Development subtracts black before camera-RGB transport (signed native AHD
    for Bayer, LibRaw for X-Trans). Normalization divides by the usable
    white-minus-black range and deliberately does not subtract black again.
    """

    black_level: np.ndarray
    white_level: np.ndarray
    raw_black_level: np.ndarray
    raw_white_level: np.ndarray
    raw_pattern: np.ndarray
    raw_channel_to_rgb: np.ndarray
    as_shot_wb: np.ndarray
    camera_to_xyz_d65: np.ndarray
    camera_to_acescg: np.ndarray
    color_description: str
    normalization_basis: str
    matrix_source: str
    matrix_reference_white: str
    white_level_source: str
    wb_channel_sources: tuple[str, str, str]


@dataclass(frozen=True)
class LensProfileRecord:
    id: str
    camera_maker: str
    camera_model: str
    lens_maker: str
    lens_model: str
    mount: str | None
    crop_factor: float
    distortion: bool
    chromatic_aberration: bool
    vignetting: bool

    def as_dict(self) -> dict[str, object]:
        return self.__dict__.copy()


@dataclass(frozen=True)
class _RawInspection:
    exif: dict[str, Any]
    exif_warning: dict[str, Any] | None
    dng_inspection: LinearDngInspection | None
    opcode_plan: bool


@dataclass(frozen=True)
class _RawDecodePlan:
    rawpy: Any
    opcode_plan: bool


@dataclass
class _RawDecodeResult:
    developed: np.ndarray
    exif: dict[str, Any]
    is_mosaiced: bool
    camera_white_balance: list[float] | None
    daylight_white_balance: list[float] | None
    sizes: Any
    bridge_metadata: CameraLinearMetadata | None = None
    legacy_fallback_reason: str | None = None
    bridge_transport_diagnostics: dict[str, list[int]] | None = None
    highlight_reconstruction_diagnostics: dict[str, Any] | None = None
    pixel_cleanup_diagnostics: dict[str, Any] | None = None


@dataclass(frozen=True)
class _RawCorrectionResult:
    image: np.ndarray
    lens_settings: LensCorrectionSettings
    lens_metadata: dict[str, Any]
    opcode_audit: dict[str, Any] | None


class RawLensCheckpoint:
    """An immutable pre-Lensfun scene in Grade's existing disk scratch allowance."""

    def __init__(self, key, handle, close, image, inspection, plan, decoded):
        self.key = key
        self.path = Path(handle.name)
        self.shape = image.shape
        self.inspection = inspection
        self.plan = plan
        self.decoded = deepcopy(replace(decoded, developed=np.empty((0,), dtype=np.uint16)))
        self._close = finalize(self, close)

    def read(self, cancelled):
        result = empty_source_array(self.shape)
        # The private scratch frame never reaches Lensfun or the loader,
        # either of which may mutate the working pixels.
        with self.path.open("rb", buffering=0) as stored:
            for top in range(0, len(result), 128):
                _raise_if_cancelled(cancelled)
                band = memoryview(result[top:top + 128]).cast("B")
                if stored.readinto(band) != len(band):
                    raise OSError("Incomplete RAW lens checkpoint.")
        return result


@dataclass
class RawLensWork:
    stat: tuple[int, ...]
    fingerprint: Callable[[], str]
    previous: RawLensCheckpoint | None
    result: RawLensCheckpoint | None = None

    def key(self, path, settings, plan):
        from .denoise_quality import enabled
        from .raw_pixel_cleanup import source_stamp

        if (source_stamp(path) != self.stat or
                (settings.highlight_reconstruction.enabled and settings.highlight_reconstruction.method == EDGE_COLOUR_METHOD)):
            return None
        return (str(path.resolve()), self.stat, self.fingerprint(),
                getattr(plan.rawpy, "__version__", None), tuple(getattr(plan.rawpy, "libraw_version", ())),
                CAMERA_LINEAR_PIPELINE, enabled("RAW_LEVELS"), raw_lens_inputs(settings))

    def store(self, key, image, inspection, plan, decoded, cancelled):
        from .config import APP_DATA_DIR
        from .library_cache import LibraryCache

        close = None
        try:
            handle, close = LibraryCache(APP_DATA_DIR).open_grade_scratch(image.nbytes, preallocate=False)
            for top in range(0, len(image), 128):
                _raise_if_cancelled(cancelled)
                data = memoryview(np.ascontiguousarray(image[top:top + 128])).cast("B")
                if handle.write(data) != len(data):
                    raise OSError("Incomplete RAW lens checkpoint.")
            self.result = RawLensCheckpoint(key, handle, close, image, inspection, plan, decoded)
            close = None
        except (OSError, SqliteError):
            pass  # No scratch room or I/O error: the normal decode is still usable.
        finally:
            if close is not None:
                with suppress(OSError, SqliteError):
                    close()


def raw_lens_inputs(settings):
    return settings.model_dump_json(exclude={"lens"})


_raw_lens_work: ContextVar[RawLensWork | None] = ContextVar("raw_lens_work", default=None)


@contextmanager
def raw_lens_work(work):
    token = _raw_lens_work.set(work)
    try:
        yield
    finally:
        _raw_lens_work.reset(token)


def decode_raw(
    path: Path,
    settings: RawImportSettings,
    *,
    progress: Callable[[str, str], None] | None = None,
    cancelled: Callable[[], bool] | None = None,
    dng_inspection: LinearDngInspection | None = None,
) -> tuple[np.ndarray, dict[str, Any]]:
    from .diagnostics import log as diagnostic
    from time import perf_counter

    started = perf_counter()
    photo = {"id": str(path), "name": path.name}
    try:
        image, metadata = _decode_raw(path, settings, progress=progress, cancelled=cancelled, dng_inspection=dng_inspection)
    except Exception as error:
        is_cancelled = cancelled is not None and cancelled()
        diagnostic("raw", "development_finished", photo=photo, route="refused",
                   reason="raw_development_cancelled" if is_cancelled else "raw_development_failed",
                   level="info" if is_cancelled else "error", error_type=type(error).__name__,
                   duration_ms=round((perf_counter() - started) * 1000))
        raise
    diagnostic("raw", "development_finished", photo=photo, route="cpu", reason="raw_developed",
               width_px=image.shape[1], height_px=image.shape[0], duration_ms=round((perf_counter() - started) * 1000))
    return image, metadata


def _decode_raw(path, settings, *, progress, cancelled, dng_inspection):
    from .raw_pixel_cleanup import source_stamp

    work = _raw_lens_work.get() if dng_inspection is None and path.suffix.lower() != ".dng" else None
    key, pre_lens = None, None
    previous = work.previous if work is not None else None
    if previous is not None and raw_lens_inputs(settings) == previous.key[-1]:
        key = work.key(path, settings, previous.plan)
        if key == previous.key and source_stamp(path) == work.stat:
            try:
                if progress:
                    progress("raw_lens_checkpoint", "Developing RAW image")
                pre_lens = previous.read(cancelled)
            except (OSError, ValueError):
                pass  # Missing or incomplete scratch: repeat the normal decode.

    if pre_lens is None:
        inspection = _inspect_raw(path, dng_inspection=dng_inspection, progress=progress, cancelled=cancelled)
        plan = _build_raw_decode_plan(settings, inspection)
        decoded = _execute_raw_decode(path, settings, inspection, plan, progress=progress, cancelled=cancelled)
        if work is not None and decoded.bridge_metadata is not None:
            key = work.key(path, settings, plan)
    else:
        inspection, plan = previous.inspection, previous.plan
        decoded = deepcopy(previous.decoded)
        work.result = previous
    corrected = _apply_raw_corrections(
        path,
        settings,
        inspection,
        plan,
        decoded,
        progress=progress,
        cancelled=cancelled,
        pre_lens=pre_lens,
        checkpoint_work=work if pre_lens is None else None,
        checkpoint_key=key,
    )
    metadata = _build_raw_provenance(path, settings, inspection, plan, decoded, corrected)
    return corrected.image, metadata


def _inspect_raw(
    path: Path,
    *,
    dng_inspection: LinearDngInspection | None,
    progress: Callable[[str, str], None] | None,
    cancelled: Callable[[], bool] | None,
) -> _RawInspection:
    _raise_if_cancelled(cancelled)
    if progress:
        progress("raw_metadata", "Reading camera and lens metadata")
    exif, exif_warning = _read_raw_exif(path)
    _raise_if_cancelled(cancelled)
    opcode_plan = bool(dng_inspection and dng_inspection.required_opcodes)
    return _RawInspection(exif, exif_warning, dng_inspection, opcode_plan)


def _build_raw_decode_plan(
    settings: RawImportSettings,
    inspection: _RawInspection,
) -> _RawDecodePlan:
    if inspection.opcode_plan and settings.lens.mode == "manual" and (
        settings.lens.distortion or settings.lens.chromatic_aberration or settings.lens.vignetting
    ):
        raise RawImportError(
            "Manual Lensfun correction cannot be combined with mandatory DNG GainMap/WarpRectilinear; "
            "disable Lensfun to avoid applying equivalent corrections twice."
        )
    try:
        import rawpy
    except ImportError as exc:
        raise RawImportError("RAW/DNG input requires the bundled rawpy/LibRaw decoder.") from exc
    return _RawDecodePlan(rawpy, inspection.opcode_plan)


def _execute_raw_decode(
    path: Path,
    settings: RawImportSettings,
    inspection: _RawInspection,
    plan: _RawDecodePlan,
    *,
    progress: Callable[[str, str], None] | None,
    cancelled: Callable[[], bool] | None,
) -> _RawDecodeResult:
    from .raw_pixel_cleanup import apply_raw, source_stamp

    rawpy = plan.rawpy
    exif = inspection.exif
    bridge_metadata: CameraLinearMetadata | None = None
    legacy_fallback_reason: str | None = None
    bridge_transport_diagnostics: dict[str, list[int]] | None = None
    highlight_reconstruction_diagnostics: dict[str, Any] | None = None
    pixel_cleanup_diagnostics: dict[str, Any] | None = None
    try:
        if progress:
            progress("developing_raw", "Developing RAW with AHD demosaic")
        pixel = settings.pixel_cleanup
        cleanup_stamp = source_stamp(path) if pixel.remove_hot_pixels or pixel.even_out_specks else None
        with rawpy.imread(str(path)) as raw:
            exif = _merge_missing_metadata(exif, _read_libraw_metadata(raw))
            raw_pattern = getattr(raw, "raw_pattern", None)
            is_mosaiced = raw_pattern is not None
            camera_white_balance = _float_list(getattr(raw, "camera_whitebalance", None))
            daylight_white_balance = _float_list(getattr(raw, "daylight_whitebalance", None))
            sizes = getattr(raw, "sizes", None)
            if plan.opcode_plan:
                version = tuple(int(item) for item in rawpy.libraw_version)
                if version not in VERIFIED_LIBRAW_IGNORES_OPCODE_LIST3:
                    raise RawImportError(
                        "This mosaiced Experimental DNG requires mandatory OpcodeList3 corrections, "
                        f"but bundled LibRaw {'.'.join(map(str, version))} has not been audited for exactly-once behavior."
                    )
                from .signed_raw import demosaic
                # DNGs may provide LibRaw's prepared camera-to-RGB coefficients
                # without an ordinary camera XYZ table. Use that same AHD colour
                # basis; DNG metadata still owns the later output conversion.
                rgb_cam = np.asarray(raw.color_matrix, dtype=np.float32)[:, :3]
                camera = _camera_linear_metadata_from_libraw(raw, camera_rgb_matrix=rgb_cam)
                if camera.raw_pattern.shape != (2, 2):
                    raise RawImportError("Mandatory DNG opcode signed development requires a Bayer sensor.")
                pattern = camera.raw_pattern
                pixel_cleanup_diagnostics = apply_raw(raw, camera, settings, cancelled=cancelled,
                    source_path=path, original_stamp=cleanup_stamp)
                developed = demosaic(raw.raw_image_visible, camera.raw_channel_to_rgb[pattern],
                    camera.raw_black_level[pattern], _ahd_lab_matrix(raw, camera_rgb_matrix=rgb_cam), cancelled=cancelled)
                developed *= (65535.0 / (camera.white_level - camera.black_level)).astype(np.float32)
            else:
                try:
                    bridge_metadata = _camera_linear_metadata_from_libraw(raw)
                except _CameraLinearUnsupported as exc:
                    legacy_fallback_reason = str(exc)
                if bridge_metadata is not None:
                    pixel_cleanup_diagnostics = apply_raw(raw, bridge_metadata, settings, cancelled=cancelled,
                        source_path=path, original_stamp=cleanup_stamp)
                    highlight_reconstruction_diagnostics = _apply_raw_highlight_reconstruction(
                        raw,
                        bridge_metadata,
                        settings,
                        cancelled=cancelled,
                    )
                    developed = _develop_libraw_camera_rgb(raw, rawpy, cancelled=cancelled)
                    bridge_transport_diagnostics = _transport_diagnostics(
                        developed, cancelled=cancelled
                    )
                else:
                    developed = raw.postprocess(
                        demosaic_algorithm=rawpy.DemosaicAlgorithm.AHD,
                        use_camera_wb=True,
                        no_auto_bright=True,
                        output_color=rawpy.ColorSpace.ACES,
                        gamma=(1.0, 1.0),
                        output_bps=16,
                        highlight_mode=rawpy.HighlightMode.Clip,
                    )
    except RawImportError:
        raise
    except Exception as exc:
        raise RawImportError(f"LibRaw could not develop {path.suffix.upper()} input: {exc}") from exc
    return _RawDecodeResult(
        developed=developed,
        exif=exif,
        is_mosaiced=is_mosaiced,
        camera_white_balance=camera_white_balance,
        daylight_white_balance=daylight_white_balance,
        sizes=sizes,
        bridge_metadata=bridge_metadata,
        legacy_fallback_reason=legacy_fallback_reason,
        bridge_transport_diagnostics=bridge_transport_diagnostics,
        highlight_reconstruction_diagnostics=highlight_reconstruction_diagnostics,
        pixel_cleanup_diagnostics=pixel_cleanup_diagnostics,
    )


def _apply_raw_corrections(
    path: Path,
    settings: RawImportSettings,
    inspection: _RawInspection,
    plan: _RawDecodePlan,
    decoded: _RawDecodeResult,
    *,
    progress: Callable[[str, str], None] | None,
    cancelled: Callable[[], bool] | None,
    pre_lens: np.ndarray | None = None,
    checkpoint_work: RawLensWork | None = None,
    checkpoint_key: tuple | None = None,
) -> _RawCorrectionResult:
    rawpy = plan.rawpy
    _raise_if_cancelled(cancelled)
    opcode_audit: dict[str, Any] | None = None
    if pre_lens is not None:
        image = pre_lens
    elif plan.opcode_plan:
        from .dng_color import build_color_transform, transform_normalized_to_acescg_in_place
        from .dng_opcodes import apply_opcode_list3
        from .linear_dng import color_metadata_from_mapping, crop_and_orient

        dng_inspection = inspection.dng_inspection
        if dng_inspection is None:
            raise RawImportError("Mandatory DNG operation plan is missing its inspection metadata.")
        camera_linear = np.asarray(decoded.developed, dtype=np.float32)
        camera_linear *= np.float32(1.0 / 65535.0)
        decoded.developed = np.empty((0,), dtype=np.uint16)
        if progress:
            progress("dng_opcodes", "Experimental DNG Import: applying mandatory DNG operations")
        from .dng_gpu import correct as correct_gpu
        image, gpu_diagnostics = correct_gpu(camera_linear, dng_inspection, cancelled)
        _raise_if_cancelled(cancelled)
        if image is None:
            # Abandoning GPU correction leaves this buffer solely owned by
            # CPU import, so GainMap can update it without a full-image copy.
            camera_linear, opcode_diagnostics = apply_opcode_list3(
                camera_linear,
                sorted(
                    (*dng_inspection.required_opcodes, *dng_inspection.optional_opcodes),
                    key=lambda opcode: opcode.index,
                ),
                cancelled=cancelled, progress=progress, consume_input=True,
            )
            if progress: progress("dng_colour", "Converting DNG colour")
            color_metadata = color_metadata_from_mapping(dng_inspection.metadata)
            transform = build_color_transform(color_metadata)
            transform_normalized_to_acescg_in_place(
                camera_linear, transform, color_metadata.baseline_exposure, cancelled=cancelled
            )
            image = np.ascontiguousarray(
                crop_and_orient(camera_linear, dng_inspection.metadata), dtype=np.float32
            )
        else:
            opcode_diagnostics = gpu_diagnostics["operations"]
        from .library_diagnostics import log
        log("dng_correction", **gpu_diagnostics)
        opcode_audit = {
            "rawpy_version": str(getattr(rawpy, "__version__", "unknown")),
            "libraw_version": ".".join(map(str, rawpy.libraw_version)),
            "decoder_behavior": "verified_ignores_opcode_list3",
            "application_stage": "camera_linear_after_demosaic_before_dng_color_transform",
            "operations": list(opcode_diagnostics),
            "gpu_correction": gpu_diagnostics,
        }
    elif decoded.bridge_metadata is not None:
        camera_linear = _normalize_camera_rgb_float32(
            decoded.developed, decoded.bridge_metadata, cancelled=cancelled
        )
        decoded.developed = np.empty((0,), dtype=np.uint16)
        highlights = settings.highlight_reconstruction
        edge_colour = highlights.enabled and highlights.method == EDGE_COLOUR_METHOD
        # Measured before conversion, which happens in place: the brightest
        # camera channel against the opposed-colour clipping level.
        clip_ratio = (
            _edge_clip_ratio(camera_linear, highlights.clipping_threshold, cancelled)
            if edge_colour
            else None
        )
        if progress:
            progress("color_conversion", "Applying RAW white balance and converting camera RGB to ACEScg")
        image = _camera_rgb_to_acescg_float32(
            camera_linear, decoded.bridge_metadata, cancelled=cancelled
        )
        # Conversion owns the same buffer until reconstruction returns a new one.
        # Drop the extra reference so that old full-size pixels can then be freed.
        del camera_linear
        if edge_colour:
            from .highlight_edge_colour import reconstruct_edge_colour

            _raise_if_cancelled(cancelled)
            if progress:
                progress("highlight_edge_colour", "Blending clipped highlights into their surroundings")
            from .highlight_edge_gpu import reconstruct as reconstruct_gpu

            gpu_image, gpu_diagnostics = reconstruct_gpu(
                image, clip_ratio, highlights.edge_colour_expand_percent, cancelled
            )
            _raise_if_cancelled(cancelled)
            if gpu_image is None:
                from .library_edge_fallback import reconstruction, work_planes
                with reconstruction(progress, cancelled) as checkpoint, work_planes() as allocate_plane:
                    image, edge_diagnostics = reconstruct_edge_colour(
                        image, clip_ratio, highlights.edge_colour_expand_percent, cancelled=checkpoint,
                        allocate_plane=allocate_plane, consume_input=allocate_plane is not None,
                    )
                edge_diagnostics.update(gpu_diagnostics)
            else:
                image, edge_diagnostics = gpu_image, gpu_diagnostics
            from .library_diagnostics import log
            log("highlight_edge_colour", **edge_diagnostics)
            del clip_ratio
            if decoded.highlight_reconstruction_diagnostics is not None:
                decoded.highlight_reconstruction_diagnostics["edge_colour"] = edge_diagnostics
    else:
        aces2065 = source_float32(np.asarray(decoded.developed))
        aces2065 *= np.float32(1.0 / 65535.0)
        decoded.developed = np.empty((0,), dtype=np.uint16)
    if checkpoint_work is not None and checkpoint_key is not None and decoded.bridge_metadata is not None:
        if progress:
            progress("raw_lens_checkpoint_store", "Applying RAW white balance and converting camera RGB to ACEScg")
        checkpoint_work.store(checkpoint_key, image, inspection, plan, decoded, cancelled)
    lens_metadata: dict[str, Any] = {}
    lens_settings = settings.lens
    if plan.opcode_plan and lens_settings.mode == "auto":
        lens_settings = lens_settings.model_copy(update={"mode": "off"})
        lens_metadata = {
            "mode": "off",
            "requested_mode": "auto",
            "applied": False,
            "reason": "Automatic Lensfun correction was disabled because mandatory DNG corrections were applied.",
        }
    elif path.suffix.lower() == ".dng" and not decoded.is_mosaiced and lens_settings.mode == "auto":
        lens_settings = lens_settings.model_copy(update={"mode": "off"})
    lens_settings = lens_settings.model_copy(
        update={
            "focal_length_mm": lens_settings.focal_length_mm or decoded.exif.get("focal_length_mm"),
            "aperture": lens_settings.aperture or decoded.exif.get("aperture"),
            "focus_distance_m": lens_settings.focus_distance_m or decoded.exif.get("focus_distance_m"),
        }
    )
    if lens_settings.mode != "off":
        if progress:
            progress("lens_correction", "Applying selected Lensfun corrections")
        legacy_aces = not plan.opcode_plan and decoded.bridge_metadata is None
        lens_input = aces2065 if legacy_aces else image
        from .diagnostics import log as diagnostic
        from time import perf_counter

        lens_started = perf_counter()
        lens_output, lens_metadata = apply_lens_correction(
            lens_input,
            lens_settings,
            camera_maker=decoded.exif.get("camera_maker"),
            camera_model=decoded.exif.get("camera_model"),
            lens_maker=decoded.exif.get("lens_maker"),
            lens_name=decoded.exif.get("lens_model") or decoded.exif.get("lens_name"),
            cancelled=cancelled,
            consume_input=True,
            progress=progress,
            allocate_output=empty_lens_array,
            to_acescg=aces2065_to_acescg if legacy_aces else None,
        )
        diagnostic("raw", "development_lens", photo={"id": str(path), "name": path.name},
                   route="cpu", applied=lens_metadata.get("applied", False),
                   duration_ms=round((perf_counter() - lens_started) * 1000, 2))
        if not plan.opcode_plan and decoded.bridge_metadata is None:
            aces2065 = lens_output
        else:
            image = lens_output
    _raise_if_cancelled(cancelled)
    if not plan.opcode_plan and decoded.bridge_metadata is None:
        if progress:
            progress("color_conversion", "Converting linear ACES2065-1 to ACEScg")
        image = transform_float32_bounded(
            aces2065, aces2065_to_acescg, cancelled=cancelled
        )
    if inspection.dng_inspection is not None and not plan.opcode_plan:
        # Opcode route already applies this in its DNG colour transform.
        baseline = float(inspection.dng_inspection.metadata.get("baseline_exposure", 0.0))
        gain = np.float32(2.0 ** baseline)
        image *= gain
        scale_lens_noise_floor(lens_metadata, gain)
    return _RawCorrectionResult(image, lens_settings, lens_metadata, opcode_audit)


def _build_raw_provenance(
    path: Path,
    settings: RawImportSettings,
    inspection: _RawInspection,
    plan: _RawDecodePlan,
    decoded: _RawDecodeResult,
    corrected: _RawCorrectionResult,
) -> dict[str, Any]:
    rawpy = plan.rawpy
    rawpy_version = str(getattr(rawpy, "__version__", "unknown"))
    libraw_version_value = getattr(rawpy, "libraw_version", ())
    libraw_version = ".".join(map(str, libraw_version_value)) if libraw_version_value else "unknown"
    if plan.opcode_plan:
        bit_depth = "signed float32 camera-RGB development"
        raw_development: dict[str, Any] = {
            "white_balance": settings.white_balance,
            "demosaic": settings.demosaic,
            "auto_bright": False,
            "highlight_mode": "clip",
            "output_space": "ACES2065-1",
        }
    elif decoded.bridge_metadata is not None:
        bit_depth = "signed float32 camera-RGB development" if decoded.bridge_metadata.raw_pattern.shape == (2, 2) else "16-bit LibRaw X-Trans development"
        raw_development = _bridge_provenance(
            decoded.bridge_metadata,
            rawpy_version=rawpy_version,
            libraw_version=libraw_version,
            transport_diagnostics=decoded.bridge_transport_diagnostics or {},
            highlight_reconstruction=decoded.highlight_reconstruction_diagnostics or {},
        )
    else:
        bit_depth = "16-bit LibRaw linear development; float32 ACEScg conversion"
        raw_development = {
            "pipeline": LEGACY_RAW_PIPELINE,
            "fallback_reason": decoded.legacy_fallback_reason or "camera-linear bridge qualification unavailable",
            "decoder": "LibRaw",
            "rawpy_version": rawpy_version,
            "libraw_version": libraw_version,
            "white_balance": settings.white_balance,
            "demosaic": settings.demosaic,
            "auto_bright": False,
            "highlight_mode": "clip",
            "output_space": "ACES2065-1",
        }
    metadata: dict[str, Any] = {
        "bit_depth": bit_depth,
        "color_space": "ACEScg",
        "transfer_function": "LINEAR",
        "raw_input": True,
        "dng_input": path.suffix.lower() == ".dng",
        "raw_convenience_beta": True,
        "raw_mosaiced": decoded.is_mosaiced,
        "raw_pixel_cleanup": decoded.pixel_cleanup_diagnostics or {"supported": False, "enabled": settings.pixel_cleanup.remove_hot_pixels},
        "raw_development": raw_development,
        "camera_white_balance": decoded.camera_white_balance,
        "daylight_white_balance": decoded.daylight_white_balance,
        "raw_sizes": _sizes_payload(decoded.sizes),
        "raw_exif": decoded.exif,
        "lens_correction": corrected.lens_metadata or {"mode": corrected.lens_settings.mode, "applied": False},
        "decoder_normalized_to_acescg": True,
    }
    if inspection.exif_warning is not None:
        metadata["raw_exif_warning"] = inspection.exif_warning
    if not plan.opcode_plan:
        metadata["raw_pipeline"] = str(raw_development["pipeline"])
        if decoded.legacy_fallback_reason is not None:
            metadata["raw_fallback_reason"] = decoded.legacy_fallback_reason
    metadata.update(
        {
            key: value
            for key, value in {
                "camera_maker": decoded.exif.get("camera_maker"),
                "camera_model": decoded.exif.get("camera_model"),
                "lens_maker": decoded.exif.get("lens_maker"),
                "lens": decoded.exif.get("lens_model") or decoded.exif.get("lens_name"),
                "iso": decoded.exif.get("iso"),
                "shutter_speed": decoded.exif.get("shutter_speed"),
                "focal_length_mm": decoded.exif.get("focal_length_mm"),
                "aperture": decoded.exif.get("aperture"),
            }.items()
            if value not in (None, "")
        }
    )
    if corrected.opcode_audit is not None:
        metadata.update(
            {
                "experimental_dng_import": True,
                "experimental_dng_label": "Experimental DNG Import",
                "dng_route": "mosaiced_raw_dng",
                "dng_color_path": "camera_linear_after_libraw_demosaic",
                "dng_operations": " → ".join(item["name"] for item in corrected.opcode_audit["operations"]),
                "dng_warnings": "Automatic Lensfun disabled to prevent duplicate correction.",
                "dng_opcode_audit": corrected.opcode_audit,
            }
        )
    return metadata


def _ahd_lab_matrix(raw: Any, *, camera_rgb_matrix: np.ndarray | None = None) -> np.ndarray:
    from .library_gpu_raw import XYZ_RGB, D65_WHITE

    if camera_rgb_matrix is None:
        camera = np.asarray(raw.rgb_xyz_matrix, dtype=np.float64)[:3] @ XYZ_RGB
        camera /= camera.sum(axis=1, keepdims=True)
        inverse = np.linalg.inv(camera).astype(np.float32)
    else:
        _validate_camera_matrix(camera_rgb_matrix, "LibRaw DNG camera-to-RGB matrix")
        inverse = np.asarray(camera_rgb_matrix, dtype=np.float32)
    matrix = np.zeros((3, 3), dtype=np.float32)
    for channel in range(3):
        matrix += (XYZ_RGB[:, channel, None] * inverse[channel] / D65_WHITE[:, None]).astype(np.float32)
    return matrix


def _develop_libraw_camera_rgb(raw: Any, rawpy: Any, *, half_size=False, cancelled=None) -> np.ndarray:
    from .signed_raw import demosaic, orient

    metadata = _camera_linear_metadata_from_libraw(raw)
    if metadata.raw_pattern.shape == (2, 2):
        pattern = metadata.raw_pattern
        developed = demosaic(
            raw.raw_image_visible, metadata.raw_channel_to_rgb[pattern],
            metadata.raw_black_level[pattern], _ahd_lab_matrix(raw), half_size=half_size, cancelled=cancelled,
        )
        return orient(developed, int(raw.sizes.flip))
    return raw.postprocess(
        half_size=half_size,
        demosaic_algorithm=rawpy.DemosaicAlgorithm.AHD,
        use_camera_wb=False,
        use_auto_wb=False,
        user_wb=[1.0, 1.0, 1.0, 1.0],
        no_auto_bright=True,
        no_auto_scale=True,
        output_color=rawpy.ColorSpace.raw,
        gamma=(1.0, 1.0),
        output_bps=16,
        highlight_mode=rawpy.HighlightMode.Clip,
    )


def _camera_linear_metadata_from_libraw(raw: Any, *, camera_rgb_matrix: np.ndarray | None = None) -> CameraLinearMetadata:
    """Capability-gate an ordinary Bayer/X-Trans RAW using metadata only.

    rawpy exposes ``rgb_xyz_matrix`` as LibRaw's ``cam_xyz[4][3]``. Despite
    the wrapper's historical "Camera RGB - XYZ" label, LibRaw 0.22.1 source
    uses each row as XYZ -> camera: cam_xyz_coeff() multiplies it by the
    linear-sRGB -> XYZ(D65) matrix, normalizes each row against D65, then
    pseudoinverts it to obtain camera -> output RGB. Repeating those exact
    orientation/reference-white steps here produces a camera -> XYZ(D65)
    matrix suitable for our own float32 development. Mandatory-opcode DNG may
    instead supply LibRaw's prepared camera-to-RGB matrix; DNG metadata still
    owns the later colour conversion.
    """
    pattern_value = getattr(raw, "raw_pattern", None)
    if pattern_value is None:
        raise _CameraLinearUnsupported("unsupported non-mosaiced or layered sensor data")
    try:
        pattern = np.asarray(pattern_value)
    except (TypeError, ValueError):
        raise _CameraLinearUnsupported("missing or invalid CFA topology") from None
    if pattern.shape not in {(2, 2), (6, 6)}:
        raise _CameraLinearUnsupported(
            f"unsupported CFA topology {tuple(int(item) for item in pattern.shape)}"
        )
    if not np.issubdtype(pattern.dtype, np.integer):
        raise _CameraLinearUnsupported("CFA channel indices are not integral")
    observed = np.asarray(raw.raw_colors_visible)[:pattern.shape[0], :pattern.shape[1]].copy()
    if observed.shape != pattern.shape or not np.issubdtype(observed.dtype, np.integer):
        raise _CameraLinearUnsupported("Invalid visible CFA topology")
    pattern = observed

    try:
        color_description = bytes(getattr(raw, "color_desc", None)).decode("ascii").rstrip("\x00")
    except (TypeError, ValueError, UnicodeDecodeError):
        raise _CameraLinearUnsupported("missing or invalid LibRaw color description") from None
    if len(color_description) < 3:
        raise _CameraLinearUnsupported("LibRaw color description has fewer than three channels")
    used_indices = tuple(sorted(int(item) for item in np.unique(pattern)))
    if any(index < 0 or index >= len(color_description) for index in used_indices):
        raise _CameraLinearUnsupported("CFA references a channel outside LibRaw color_desc")
    used_colors = {color_description[index] for index in used_indices}
    if used_colors != {"R", "G", "B"}:
        raise _CameraLinearUnsupported(
            f"unsupported non-RGB CFA color model {color_description!r}"
        )
    try:
        num_colors = int(getattr(raw, "num_colors", 3))
    except (TypeError, ValueError, OverflowError):
        raise _CameraLinearUnsupported("missing or invalid LibRaw color count") from None
    if num_colors != 3:
        raise _CameraLinearUnsupported("unsupported materially distinct four-color sensor model")

    black_raw = _finite_vector(getattr(raw, "black_level_per_channel", None), 4, "black levels")
    if np.any(black_raw < 0.0):
        raise _CameraLinearUnsupported("black levels must be non-negative")
    black = _map_libraw_channels(
        black_raw, color_description, used_indices, "black levels", require_positive=False
    )

    per_channel_white_value = getattr(raw, "camera_white_level_per_channel", None)
    white_level_source = "camera_white_level_per_channel"
    try:
        white_raw = _finite_vector(per_channel_white_value, 4, "camera white levels")
        white = _map_libraw_channels(
            white_raw, color_description, used_indices, "camera white levels", require_positive=True
        )
        if np.any(white <= black):
            raise _CameraLinearUnsupported("camera white levels must exceed black levels")
    except _CameraLinearUnsupported:
        global_white = _positive_finite_scalar(getattr(raw, "white_level", None), "global white level")
        white_raw = np.full(4, global_white, dtype=np.float64)
        white = np.full(3, global_white, dtype=np.float64)
        white_level_source = "libraw_global_white_fallback"
        if np.any(white <= black):
            raise _CameraLinearUnsupported("global white level must exceed black levels") from None

    wb_raw = _finite_vector(getattr(raw, "camera_whitebalance", None), 4, "as-shot white balance")
    wb, wb_sources = _map_white_balance(wb_raw, color_description, used_indices)
    green = float(wb[1])
    if not np.isfinite(green) or green <= 0.0:
        raise _CameraLinearUnsupported("as-shot white balance has no positive green reference")
    wb = wb / green

    if camera_rgb_matrix is not None:
        from .library_gpu_raw import XYZ_RGB
        _validate_camera_matrix(camera_rgb_matrix, "LibRaw DNG camera-to-RGB matrix")
        camera_to_xyz_d65 = XYZ_RGB @ np.asarray(camera_rgb_matrix, dtype=np.float64)
    else:
        try:
            raw_matrix = np.asarray(getattr(raw, "rgb_xyz_matrix", None), dtype=np.float64)
        except (TypeError, ValueError, OverflowError):
            raise _CameraLinearUnsupported("missing or invalid LibRaw camera matrix") from None
        if raw_matrix.shape != (4, 3) or not np.all(np.isfinite(raw_matrix)):
            raise _CameraLinearUnsupported("LibRaw camera matrix must be finite with shape 4x3")
        xyz_to_camera = np.empty((3, 3), dtype=np.float64)
        for output_index, color in enumerate("RGB"):
            rows = [
                raw_matrix[index]
                for index, item in enumerate(color_description[:4])
                if item == color and np.linalg.norm(raw_matrix[index]) > 1e-12
            ]
            if not rows:
                raise _CameraLinearUnsupported(f"LibRaw camera matrix has no {color} row")
            if len(rows) > 1 and any(
                not np.allclose(rows[0], row, rtol=1e-3, atol=1e-6) for row in rows[1:]
            ):
                raise _CameraLinearUnsupported(
                    f"LibRaw camera matrix has materially different {color} channel rows"
                )
            xyz_to_camera[output_index] = np.mean(rows, axis=0)
        _validate_camera_matrix(xyz_to_camera, "LibRaw XYZ-to-camera matrix")
        d65_response = xyz_to_camera @ LIBRAW_MATRIX_REFERENCE_WHITE_D65
        if not np.all(np.isfinite(d65_response)) or np.any(d65_response <= 1e-12):
            raise _CameraLinearUnsupported("LibRaw camera matrix has an invalid D65 response")
        normalized_xyz_to_camera = xyz_to_camera / d65_response[:, None]
        _validate_camera_matrix(normalized_xyz_to_camera, "D65-normalized XYZ-to-camera matrix")
        try:
            camera_to_xyz_d65 = np.linalg.inv(normalized_xyz_to_camera)
        except np.linalg.LinAlgError:
            raise _CameraLinearUnsupported("D65-normalized XYZ-to-camera matrix is singular") from None
    d65_to_d60 = chromatic_adaptation_matrix(LIBRAW_MATRIX_REFERENCE_WHITE_D65, D60_XYZ)
    camera_to_acescg = XYZ_D60_TO_ACESCG @ d65_to_d60 @ camera_to_xyz_d65
    _validate_camera_matrix(camera_to_acescg, "camera-to-ACEScg matrix")

    raw_channel_to_rgb = np.full(4, -1, dtype=np.int8)
    for index in used_indices:
        raw_channel_to_rgb[index] = "RGB".index(color_description[index])

    return CameraLinearMetadata(
        black_level=black,
        white_level=white,
        raw_black_level=black_raw,
        raw_white_level=white_raw,
        raw_pattern=pattern.astype(np.uint8, copy=True),
        raw_channel_to_rgb=raw_channel_to_rgb,
        as_shot_wb=wb,
        camera_to_xyz_d65=camera_to_xyz_d65,
        camera_to_acescg=camera_to_acescg,
        color_description=color_description,
        normalization_basis="camera_white_minus_black",
        matrix_source="rawpy.rgb_xyz_matrix / LibRaw cam_xyz[4][3]",
        matrix_reference_white="D65 (LibRaw cam_xyz_coeff row-normalization convention)",
        white_level_source=white_level_source,
        wb_channel_sources=wb_sources,
    )


def _apply_raw_highlight_reconstruction(
    raw: Any,
    metadata: CameraLinearMetadata,
    settings: RawImportSettings,
    *,
    cancelled: Callable[[], bool] | None = None,
) -> dict[str, Any]:
    """Repair clipped CFA photosites with a local opposed-color estimate.

    The method follows darktable's GPLv3+ opposed highlight reconstruction:
    local channel averages are measured in cube-root space, a clipped channel
    is estimated from the two opposing channels, and a global chrominance
    residual is learned from nearby unclipped samples. This NumPy version runs
    before AHD because CFA channel identity is unavailable after demosaic.
    """
    configuration = settings.highlight_reconstruction
    threshold = float(configuration.clipping_threshold)
    effective_threshold = threshold * OPPOSED_COLOR_THRESHOLD_SAFETY
    diagnostics: dict[str, Any] = {
        "enabled": bool(configuration.enabled),
        "method": str(configuration.method),
        "algorithm_version": OPPOSED_COLOR_ALGORITHM_VERSION,
        "clipping_threshold": threshold,
        "effective_threshold": effective_threshold,
        "effective_threshold_per_rgb_after_white_balance": [],
        "stage": "float32_normalized_raw_mosaic_before_ahd",
        "applied": False,
        "clipped_photosites_per_rgb": [0, 0, 0],
        "reconstructed_photosites_per_rgb": [0, 0, 0],
        "chrominance_correction_per_rgb": [0.0, 0.0, 0.0],
        "chrominance_sample_count_per_rgb": [0, 0, 0],
        "uint16_transport_overflow_count": 0,
    }
    if not configuration.enabled:
        diagnostics["reason"] = "bypassed_in_raw_recipe"
        return diagnostics
    if configuration.method not in (OPPOSED_COLOR_METHOD, EDGE_COLOUR_METHOD):
        raise RawImportError(
            f"Unsupported RAW highlight reconstruction method {configuration.method!r}."
        )

    mosaic_value = getattr(raw, "raw_image_visible", None)
    if mosaic_value is None:
        raise RawImportError(
            "Opposed-color highlight reconstruction requires LibRaw's visible RAW mosaic."
        )
    mosaic = np.asarray(mosaic_value)
    if mosaic.dtype != np.uint16 or mosaic.ndim != 2 or not mosaic.flags.writeable:
        raise RawImportError(
            "LibRaw's visible RAW mosaic must be a writable uint16 two-dimensional array."
        )

    rgb_pattern = metadata.raw_channel_to_rgb[metadata.raw_pattern]
    pattern_height, pattern_width = rgb_pattern.shape
    wb = metadata.as_shot_wb.astype(np.float32)
    channel_thresholds = wb * np.float32(effective_threshold)
    diagnostics["effective_threshold_per_rgb_after_white_balance"] = (
        channel_thresholds.astype(float).tolist()
    )
    if not _mosaic_can_clip(mosaic, metadata, wb, channel_thresholds, cancelled):
        diagnostics["applied"] = True
        diagnostics["reason"] = "no_photosites_at_or_above_threshold"
        return diagnostics
    normalized = _normalize_raw_mosaic_float32(mosaic, metadata, cancelled=cancelled)
    # darktable's RAW opposed method receives the white-balanced mosaic and
    # scales each clipping threshold by the same coefficient. Do that in this
    # temporary float domain, then divide repaired values by WB when returning
    # them to LibRaw's unity-WB mosaic.
    for row_offset in range(pattern_height):
        for column_offset in range(pattern_width):
            rgb_channel = int(rgb_pattern[row_offset, column_offset])
            normalized[row_offset::pattern_height, column_offset::pattern_width] *= wb[
                rgb_channel
            ]
    clipped = np.zeros(normalized.shape, dtype=bool)
    clipped_counts = np.zeros(3, dtype=np.int64)
    for row_offset in range(pattern_height):
        for column_offset in range(pattern_width):
            rgb_channel = int(rgb_pattern[row_offset, column_offset])
            selected = normalized[
                row_offset::pattern_height, column_offset::pattern_width
            ] >= channel_thresholds[rgb_channel]
            clipped[row_offset::pattern_height, column_offset::pattern_width] = selected
            clipped_counts[rgb_channel] += np.count_nonzero(selected)
    diagnostics["clipped_photosites_per_rgb"] = clipped_counts.astype(int).tolist()
    if not np.any(clipped):
        diagnostics["applied"] = True
        diagnostics["reason"] = "no_photosites_at_or_above_threshold"
        return diagnostics

    _raise_if_cancelled(cancelled)
    chrominance, chrominance_counts = _estimate_opposed_chrominance(
        normalized,
        clipped,
        rgb_pattern,
        channel_thresholds,
        cancelled=cancelled,
    )
    diagnostics["chrominance_correction_per_rgb"] = chrominance.astype(float).tolist()
    diagnostics["chrominance_sample_count_per_rgb"] = chrominance_counts.astype(int).tolist()

    reconstructed_counts = np.zeros(3, dtype=np.int64)
    overflow_count = 0
    chunk_size = 250_000
    for rows, columns in _nonzero_chunks(clipped, chunk_size):
        _raise_if_cancelled(cancelled)
        target_rgb = rgb_pattern[rows % pattern_height, columns % pattern_width]
        reference = _opposed_reference(normalized, rows, columns, target_rgb, rgb_pattern)
        original = normalized[rows, columns]
        repaired_wb = np.maximum(original, reference + chrominance[target_rgb])
        repaired = repaired_wb / wb[target_rgb]
        raw_channels = metadata.raw_pattern[rows % pattern_height, columns % pattern_width]
        raw_black = metadata.raw_black_level[raw_channels]
        raw_range = metadata.raw_white_level[raw_channels] - raw_black
        encoded_float = repaired.astype(np.float64) * raw_range + raw_black
        overflow_count += int(np.count_nonzero(encoded_float > 65535.0))
        encoded = np.clip(np.rint(encoded_float), 0.0, 65535.0).astype(np.uint16)
        changed = encoded != mosaic[rows, columns]
        mosaic[rows, columns] = encoded
        for rgb_channel in range(3):
            reconstructed_counts[rgb_channel] += np.count_nonzero(
                changed & (target_rgb == rgb_channel)
            )

    diagnostics["applied"] = True
    diagnostics["reconstructed_photosites_per_rgb"] = reconstructed_counts.astype(int).tolist()
    diagnostics["uint16_transport_overflow_count"] = overflow_count
    return diagnostics


def _mosaic_can_clip(mosaic, metadata, wb, thresholds, cancelled):
    """The same monotone float32 operations on each CFA phase's largest DN."""
    pattern = metadata.raw_pattern
    height, width = pattern.shape
    phases = []
    for row in range(height):
        for column in range(width):
            raw_channel = int(pattern[row, column])
            rgb = metadata.raw_channel_to_rgb[raw_channel]
            black = np.float32(metadata.raw_black_level[raw_channel])
            span = np.float32(metadata.raw_white_level[raw_channel] - metadata.raw_black_level[raw_channel])
            phases.append((row, column, black, np.float32(1.0) / span, wb[rgb], thresholds[rgb]))
    rows = 64 * height  # Stay phase-aligned and stop at the first clipped strip.
    for top in range(0, len(mosaic), rows):
        _raise_if_cancelled(cancelled)
        strip = mosaic[top:top + rows]
        for row, column, black, inverse_span, gain, threshold in phases:
            part = strip[row::height, column::width]
            if part.size and (np.float32(part.max()) - black) * inverse_span * gain >= threshold:
                return True
    return False


def _normalize_raw_mosaic_float32(
    mosaic: np.ndarray,
    metadata: CameraLinearMetadata,
    *,
    cancelled: Callable[[], bool] | None = None,
) -> np.ndarray:
    """Black-subtract and white-normalize each CFA photosite exactly once."""
    output = np.empty(mosaic.shape, dtype=np.float32)
    pattern_height, pattern_width = metadata.raw_pattern.shape
    for row_offset in range(pattern_height):
        _raise_if_cancelled(cancelled)
        for column_offset in range(pattern_width):
            raw_channel = int(metadata.raw_pattern[row_offset, column_offset])
            black = np.float32(metadata.raw_black_level[raw_channel])
            usable_range = np.float32(
                metadata.raw_white_level[raw_channel] - metadata.raw_black_level[raw_channel]
            )
            source = mosaic[row_offset::pattern_height, column_offset::pattern_width]
            destination = output[row_offset::pattern_height, column_offset::pattern_width]
            np.subtract(source, black, out=destination, casting="unsafe")
            destination *= np.float32(1.0) / usable_range
    return output


def _nonzero_chunks(mask, size=250_000):
    """Bound coordinate storage even when every sensor sample is clipped."""
    flat = mask.reshape(-1)
    for start in range(0, flat.size, size):
        indices = np.flatnonzero(flat[start:start+size]) + start
        if indices.size:
            yield indices // mask.shape[1], indices % mask.shape[1]


def _estimate_opposed_chrominance(
    normalized: np.ndarray,
    clipped: np.ndarray,
    rgb_pattern: np.ndarray,
    channel_thresholds: np.ndarray,
    *,
    cancelled: Callable[[], bool] | None = None,
) -> tuple[np.ndarray, np.ndarray]:
    """Estimate per-channel color residuals close to clipped image regions."""
    height, width = normalized.shape
    pattern_height, pattern_width = rgb_pattern.shape
    coarse_height = (height + 2) // 3
    coarse_width = (width + 2) // 3
    near_clipping = np.zeros((3, coarse_height, coarse_width), dtype=bool)
    for clipped_rows, clipped_columns in _nonzero_chunks(clipped):
        clipped_rgb = rgb_pattern[clipped_rows % pattern_height, clipped_columns % pattern_width]
        for rgb_channel in range(3):
            selected = clipped_rgb == rgb_channel
            near_clipping[rgb_channel, clipped_rows[selected] // 3, clipped_columns[selected] // 3] = True
    for rgb_channel in range(3):
        near_clipping[rgb_channel] = _dilate_boolean_mask(near_clipping[rgb_channel], radius=3)

    residual_sum = np.zeros(3, dtype=np.float64)
    residual_count = np.zeros(3, dtype=np.int64)
    chunk_size = 250_000
    for row_offset in range(pattern_height):
        _raise_if_cancelled(cancelled)
        global_rows = np.arange(row_offset, height, pattern_height, dtype=np.int64)
        coarse_rows = global_rows // 3
        for column_offset in range(pattern_width):
            rgb_channel = int(rgb_pattern[row_offset, column_offset])
            global_columns = np.arange(column_offset, width, pattern_width, dtype=np.int64)
            coarse_columns = global_columns // 3
            values = normalized[row_offset::pattern_height, column_offset::pattern_width]
            candidate = near_clipping[rgb_channel][
                coarse_rows[:, None], coarse_columns[None, :]
            ]
            candidate &= values >= np.float32(0.2) * channel_thresholds[rgb_channel]
            candidate &= values < channel_thresholds[rgb_channel]
            for local_rows, local_columns in _nonzero_chunks(candidate, chunk_size):
                _raise_if_cancelled(cancelled)
                rows = global_rows[local_rows]
                columns = global_columns[local_columns]
                targets = np.full(rows.shape, rgb_channel, dtype=np.int8)
                reference = _opposed_reference(
                    normalized, rows, columns, targets, rgb_pattern
                )
                residual = normalized[rows, columns] - reference
                finite = np.isfinite(residual)
                residual_sum[rgb_channel] += float(np.sum(residual[finite], dtype=np.float64))
                residual_count[rgb_channel] += int(np.count_nonzero(finite))

    correction = np.zeros(3, dtype=np.float32)
    reliable = residual_count > 100
    correction[reliable] = (
        residual_sum[reliable] / residual_count[reliable]
    ).astype(np.float32)
    return correction, residual_count


def _dilate_boolean_mask(mask: np.ndarray, radius: int) -> np.ndarray:
    padded = np.pad(mask, radius, mode="constant", constant_values=False)
    output = np.zeros_like(mask)
    height, width = mask.shape
    for row_shift in range(2 * radius + 1):
        for column_shift in range(2 * radius + 1):
            row_delta = row_shift - radius
            column_delta = column_shift - radius
            if row_delta * row_delta + column_delta * column_delta > radius * radius + 4:
                continue
            output |= padded[
                row_shift : row_shift + height,
                column_shift : column_shift + width,
            ]
    return output


def _opposed_reference(
    normalized: np.ndarray,
    rows: np.ndarray,
    columns: np.ndarray,
    target_rgb: np.ndarray,
    rgb_pattern: np.ndarray,
) -> np.ndarray:
    """Return the cube-root-domain mean of the two opposing CFA channels."""
    count = rows.size
    if count == 0:
        return np.empty(0, dtype=np.float32)
    height, width = normalized.shape
    pattern_height, pattern_width = rgb_pattern.shape
    channel_sum = np.zeros((count, 3), dtype=np.float32)
    channel_count = np.zeros((count, 3), dtype=np.uint8)
    for row_delta in (-1, 0, 1):
        neighbor_rows = rows + row_delta
        valid_rows = (neighbor_rows >= 0) & (neighbor_rows < height)
        for column_delta in (-1, 0, 1):
            neighbor_columns = columns + column_delta
            valid = valid_rows & (neighbor_columns >= 0) & (neighbor_columns < width)
            indices = np.flatnonzero(valid)
            if indices.size == 0:
                continue
            neighbor_channels = rgb_pattern[
                neighbor_rows[indices] % pattern_height,
                neighbor_columns[indices] % pattern_width,
            ]
            neighbor_values = np.maximum(
                normalized[neighbor_rows[indices], neighbor_columns[indices]],
                np.float32(0.0),
            )
            for rgb_channel in range(3):
                selected = neighbor_channels == rgb_channel
                selected_indices = indices[selected]
                channel_sum[selected_indices, rgb_channel] += neighbor_values[selected]
                channel_count[selected_indices, rgb_channel] += 1

    channel_average = np.divide(
        channel_sum,
        channel_count,
        out=np.zeros_like(channel_sum),
        where=channel_count > 0,
    )
    np.cbrt(channel_average, out=channel_average)
    opposing_average = np.empty(count, dtype=np.float32)
    opposing_average[target_rgb == 0] = np.mean(
        channel_average[target_rgb == 0, 1:3], axis=1
    )
    opposing_average[target_rgb == 1] = np.mean(
        channel_average[target_rgb == 1][:, (0, 2)], axis=1
    )
    opposing_average[target_rgb == 2] = np.mean(
        channel_average[target_rgb == 2, 0:2], axis=1
    )
    return opposing_average * opposing_average * opposing_average


def _normalize_camera_rgb_float32(
    transport: np.ndarray,
    metadata: CameraLinearMetadata,
    *,
    rows: int = 128,
    cancelled: Callable[[], bool] | None = None,
) -> np.ndarray:
    source = np.asarray(transport)
    if source.dtype not in (np.dtype(np.uint16), np.dtype(np.float32)) or source.ndim != 3 or source.shape[2] != 3:
        raise RawImportError("Camera-RGB transport must be a signed float32 H×W×3 image.")
    output = source if source.dtype == np.float32 and source.flags.writeable else source_float32(source)
    inverse_range = (1.0 / (metadata.white_level - metadata.black_level)).astype(np.float32)
    def band(start):
        _raise_if_cancelled(cancelled)
        output[start:start + rows] *= inverse_range
    for _ in run_bands(band, range(0, output.shape[0], rows)):
        pass
    return output


def _edge_clip_ratio(camera_rgb, clipping_threshold, cancelled):
    """Form the brightest pre-white-balance channel's ratio in one output plane."""
    ratio = np.empty(camera_rgb.shape[:2], dtype=np.float32)
    level = np.float32(clipping_threshold * OPPOSED_COLOR_THRESHOLD_SAFETY)
    for start in range(0, camera_rgb.shape[0], 128):
        _raise_if_cancelled(cancelled)
        pixels = camera_rgb[start:start + 128]
        part = ratio[start:start + 128]
        np.maximum(pixels[..., 0], pixels[..., 1], out=part)
        np.maximum(part, pixels[..., 2], out=part)
        part /= level
    return ratio


def _camera_rgb_to_acescg_float32(
    camera_rgb: np.ndarray,
    metadata: CameraLinearMetadata,
    *,
    rows: int = 128,
    cancelled: Callable[[], bool] | None = None,
) -> np.ndarray:
    if camera_rgb.dtype != np.float32 or camera_rgb.ndim != 3 or camera_rgb.shape[2] != 3:
        raise RawImportError("Camera color conversion requires an H×W×3 float32 image.")
    wb = metadata.as_shot_wb.astype(np.float32)
    matrix = metadata.camera_to_acescg.astype(np.float32)
    def band(start):
        _raise_if_cancelled(cancelled)
        end = min(camera_rgb.shape[0], start + rows)
        strip = camera_rgb[start:end]
        strip *= wb
        strip[:] = strip @ matrix.T
    for _ in run_bands(band, range(0, camera_rgb.shape[0], rows)):
        pass
    return np.ascontiguousarray(camera_rgb, dtype=np.float32)


def _map_white_balance(
    values: np.ndarray,
    color_description: str,
    used_indices: tuple[int, ...],
) -> tuple[np.ndarray, tuple[str, str, str]]:
    mapped = np.empty(3, dtype=np.float64)
    sources: list[str] = []
    for output_index, color in enumerate("RGB"):
        direct_indices = [index for index in used_indices if color_description[index] == color]
        direct = [float(values[index]) for index in direct_indices if values[index] > 0.0]
        source = "+".join(f"color_desc[{index}]" for index in direct_indices)
        if len(direct) != len(direct_indices):
            fallback = [
                float(values[index])
                for index, item in enumerate(color_description[:4])
                if item == color and values[index] > 0.0
            ]
            if not fallback:
                raise _CameraLinearUnsupported(
                    f"as-shot white balance has no positive {color} coefficient"
                )
            direct = fallback
            source += "_same-color-fallback"
        if any(not np.isclose(direct[0], item, rtol=1e-3, atol=1e-6) for item in direct[1:]):
            raise _CameraLinearUnsupported(
                f"as-shot white balance has materially different dual-{color} coefficients"
            )
        mapped[output_index] = float(np.mean(direct))
        sources.append(source)
    if not np.all(np.isfinite(mapped)) or np.any(mapped <= 0.0):
        raise _CameraLinearUnsupported("as-shot white balance must be finite and positive")
    return mapped, (sources[0], sources[1], sources[2])


def _map_libraw_channels(
    values: np.ndarray,
    color_description: str,
    used_indices: tuple[int, ...],
    name: str,
    *,
    require_positive: bool,
) -> np.ndarray:
    result = np.empty(3, dtype=np.float64)
    for output_index, color in enumerate("RGB"):
        selected = [float(values[index]) for index in used_indices if color_description[index] == color]
        if not selected:
            raise _CameraLinearUnsupported(f"{name} have no {color} channel")
        if require_positive and any(item <= 0.0 for item in selected):
            raise _CameraLinearUnsupported(f"{name} contain a non-positive {color} value")
        result[output_index] = float(np.mean(selected))
    return result


def _finite_vector(value: Any, size: int, name: str) -> np.ndarray:
    try:
        result = np.asarray(value, dtype=np.float64).reshape(-1)
    except (TypeError, ValueError):
        raise _CameraLinearUnsupported(f"missing or invalid {name}") from None
    if result.size != size or not np.all(np.isfinite(result)):
        raise _CameraLinearUnsupported(f"{name} must contain {size} finite values")
    return result


def _positive_finite_scalar(value: Any, name: str) -> float:
    try:
        result = float(value)
    except (TypeError, ValueError):
        raise _CameraLinearUnsupported(f"missing or invalid {name}") from None
    if not np.isfinite(result) or result <= 0.0:
        raise _CameraLinearUnsupported(f"{name} must be finite and positive")
    return result


def _validate_camera_matrix(matrix: np.ndarray, name: str) -> None:
    if matrix.shape != (3, 3) or not np.all(np.isfinite(matrix)):
        raise _CameraLinearUnsupported(f"{name} must be a finite 3x3 matrix")
    try:
        condition = float(np.linalg.cond(matrix))
    except np.linalg.LinAlgError:
        raise _CameraLinearUnsupported(f"{name} is singular or ill-conditioned") from None
    if not np.isfinite(condition) or condition > 1e10:
        raise _CameraLinearUnsupported(f"{name} is singular or ill-conditioned")


def _transport_diagnostics(
    transport: np.ndarray,
    *,
    rows: int = 256,
    cancelled: Callable[[], bool] | None = None,
) -> dict[str, list[int]]:
    source = np.asarray(transport)
    if source.ndim != 3 or source.shape[2] != 3:
        return {}
    maximum = np.full(3, -np.inf, dtype=np.float32)
    ceiling_count = np.zeros(3, dtype=np.int64)
    def band(start):
        _raise_if_cancelled(cancelled)
        strip = source[start:start + rows]
        # Reduce each channel directly instead of accumulating interleaved
        # triples. There is nothing to count below the transport ceiling.
        channels = [strip[..., index] for index in range(3)]
        peaks = [np.max(channel) for channel in channels]
        counts = [0 if peak < 65535 else np.count_nonzero(channel == 65535)
                  for channel, peak in zip(channels, peaks)]
        return peaks, counts
    for band_maximum, band_count in run_bands(band, range(0, source.shape[0], rows)):
        maximum = np.maximum(maximum, band_maximum)
        ceiling_count += band_count
    return {
        "channel_maximum": maximum.astype(int).tolist(),
        "exact_65535_count": ceiling_count.astype(int).tolist(),
    }


def _bridge_provenance(
    metadata: CameraLinearMetadata,
    *,
    rawpy_version: str,
    libraw_version: str,
    transport_diagnostics: dict[str, list[int]],
    highlight_reconstruction: dict[str, Any],
) -> dict[str, Any]:
    signed = metadata.raw_pattern.shape == (2, 2)
    return {
        "pipeline": CAMERA_LINEAR_PIPELINE,
        "signed_sensor_samples": signed,
        "decoder": "LibRaw",
        "rawpy_version": rawpy_version,
        "libraw_version": libraw_version,
        "demosaic": "AHD",
        "libraw_output_space": "camera RGB",
        "libraw_output_bps": None if signed else 16,
        "libraw_auto_scale": False,
        "white_balance_stage": "float32_after_libraw",
        "color_transform_stage": "float32_after_libraw",
        "libraw_highlight_mode_requested": "clip",
        "libraw_highlight_processing": "bypassed_by_no_auto_scale",
        "highlight_reconstruction": highlight_reconstruction,
        "normalization_basis": metadata.normalization_basis,
        "black_subtraction_stage": "signed_float_before_ahd" if signed else "LibRaw_before_no_auto_scale",
        "black_subtracted_exactly_once": True,
        "black_level_per_output_channel": metadata.black_level.tolist(),
        "camera_white_level_per_output_channel": metadata.white_level.tolist(),
        "camera_white_level_source": metadata.white_level_source,
        "as_shot_wb_green_normalized": metadata.as_shot_wb.tolist(),
        "white_balance_channel_sources": list(metadata.wb_channel_sources),
        "color_description": metadata.color_description,
        "matrix_qualification": "qualified",
        "matrix_source": metadata.matrix_source,
        "matrix_orientation": "raw rows are XYZ-to-camera; inverted after D65 row normalization",
        "matrix_reference_white": metadata.matrix_reference_white,
        "camera_to_xyz_d65": metadata.camera_to_xyz_d65.tolist(),
        "camera_to_acescg": metadata.camera_to_acescg.tolist(),
        "transport_channel_maximum": transport_diagnostics.get("channel_maximum", []),
        "transport_exact_65535_count": transport_diagnostics.get("exact_65535_count", []),
        "libraw_transport_ceiling": 65535,
    }


def list_lens_profiles(query: str | None = None, limit: int = 250) -> list[LensProfileRecord]:
    records = _lens_profile_catalog()
    needle = (query or "").strip().casefold()
    if needle:
        records = tuple(
            record for record in records
            if needle in " ".join(
                (record.camera_maker, record.camera_model, record.lens_maker, record.lens_model, record.mount or "")
            ).casefold()
        )
    return list(records[: max(1, min(limit, 1000))])


@lru_cache(maxsize=1)
def _lens_profile_catalog() -> tuple[LensProfileRecord, ...]:
    database = _lens_database()
    if database is None:
        return ()
    cameras = list(getattr(database, "cameras", []) or [])
    lenses = list(getattr(database, "lenses", []) or [])
    camera_by_mount: dict[str, list[Any]] = {}
    for camera in cameras:
        mount = str(getattr(camera, "mount", "") or "")
        camera_by_mount.setdefault(mount, []).append(camera)
    records: dict[str, LensProfileRecord] = {}
    for lens in lenses:
        mounts = list(getattr(lens, "mounts", []) or []) or [str(getattr(lens, "mount", "") or "")]
        compatible = [camera for mount in mounts for camera in camera_by_mount.get(str(mount), [])]
        for camera in compatible:
            mount = str(getattr(camera, "mount", "") or "")
            record = _lens_record(camera, lens, mount)
            records.setdefault(record.id, record)
    ordered = sorted(
        records.values(),
        key=lambda item: (
            item.camera_maker.casefold(), item.camera_model.casefold(), (item.mount or "").casefold(),
            item.lens_maker.casefold(), item.lens_model.casefold(),
        ),
    )
    return tuple(ordered)


def apply_lens_correction(
    image: np.ndarray,
    settings: LensCorrectionSettings,
    *,
    camera_maker: str | None = None,
    camera_model: str | None = None,
    lens_maker: str | None = None,
    lens_name: str | None = None,
    cancelled: Callable[[], bool] | None = None,
    consume_input: bool = False,
    progress: Callable[[str, str], None] | None = None,
    allocate_output: Callable[[tuple[int, ...]], np.ndarray] | None = None,
    to_acescg: Callable[[np.ndarray], np.ndarray] | None = None,
    measure_noise_floor: bool = True,
) -> tuple[np.ndarray, dict[str, Any]]:
    _raise_if_cancelled(cancelled)
    if settings.mode == "off":
        return image, {"mode": "off", "applied": False}
    if progress: progress("lens_profile", "Selecting Lensfun profile")
    try:
        modifier, metadata = _lens_modifier(
            image.shape[:2], settings, camera_maker=camera_maker, camera_model=camera_model,
            lens_maker=lens_maker, lens_name=lens_name, progress=progress,
        )
        if modifier is None:
            return image, metadata
        # RAW development owns this buffer exclusively; vignette it before
        # remapping instead of retaining an untouched third full-size plane.
        if progress: progress("lens_vignette", "Applying Lensfun vignetting")
        if image.ndim != 3 or image.shape[2] != 3 or not all(image.shape[:2]):
            raise ValueError("Lensfun needs a nonempty RGB frame")
        corrected = np.require(image, dtype=np.float32, requirements=("C", "A"))
        if not consume_input or not corrected.flags.writeable:
            corrected = corrected.copy()
        if metadata["vignetting"] and metadata["profile"]["vignetting"]:
            _apply_signed_vignetting(modifier, corrected, cancelled=cancelled)
        _raise_if_cancelled(cancelled)
        if progress: progress("lens_coordinates", "Calculating exact Lensfun coordinates")
        chromatic = settings.chromatic_aberration
        if chromatic or settings.distortion:
            import lensfunpy
            def start_remap():
                if progress:
                    progress("lens_remap", "Remapping Lensfun pixels")
                # The resampler calls this only after Lensfun supplies live
                # coordinates, and before it reads any source pixels.
                if (measure_noise_floor and chromatic and min(corrected.shape[:2]) >= 16
                        and metadata["profile"]["chromatic_aberration"] and active_tca(modifier)):
                    def read(y0, x0, y1, x1):
                        _raise_if_cancelled(cancelled)
                        window = corrected[y0:y1, x0:x1]
                        return to_acescg(window) if to_acescg is not None else window

                    metadata["pre_tca_noise_model"] = measure_pre_tca_noise(*corrected.shape[:2], read).as_dict()
                    _raise_if_cancelled(cancelled)

            corrected = correct_frame(
                corrected, modifier, chromatic=chromatic, flags=_lens_flags(settings, lensfunpy),
                target_geometry=lensfunpy.LensType.RECTILINEAR.value,
                check=lambda: _raise_if_cancelled(cancelled), allocate_output=allocate_output,
                start_remap=start_remap,
            )
    except RawImportError:
        raise
    except Exception as exc:
        raise RawImportError(f"Lensfun could not apply the selected profile: {exc}") from exc
    if progress: progress("lens_complete", "Lensfun corrections complete")
    return corrected, metadata


def active_tca(modifier) -> bool:
    # Unlike combined subpixel geometry, this probe returns None for a
    # distortion/scale-only modifier, even if TCA was requested.
    return modifier.apply_subpixel_distortion(width=1, height=1) is not None


def measure_pre_tca_noise(height, width, read):
    from .denoise_adaptive import estimate_adaptive_model_from_windows, measurement_usage

    with measurement_usage("RAW before Lensfun TCA"):
        return estimate_adaptive_model_from_windows(height, width, read, grid=4)


def scale_lens_noise_floor(lens_metadata, gain):
    if gain != 1 and (value := lens_metadata.get("pre_tca_noise_model")) is not None:
        from .denoise_adaptive import AdaptiveNoiseModel

        lens_metadata["pre_tca_noise_model"] = AdaptiveNoiseModel.from_dict(value).with_gain(float(gain)).as_dict()


def _lens_modifier(shape, settings, *, camera_maker, camera_model, lens_maker, lens_name, progress=None):
    height, width = shape
    try:
        import lensfunpy
    except ImportError as exc:
        if settings.mode == "auto":
            return None, {
                "mode": "auto",
                "applied": False,
                "reason": "Lensfun is unavailable; RAW development continued without lens correction.",
            }
        raise RawImportError("Lens correction was requested, but lensfunpy is not installed.") from exc

    database = _lens_database()
    if database is None:
        if settings.mode == "auto":
            return None, {
                "mode": "auto",
                "applied": False,
                "reason": "Lensfun's database is unavailable; RAW development continued without lens correction.",
            }
        raise RawImportError("Lensfun's correction database is unavailable.")
    database_identity = _lens_database_identity()
    if (
        settings.mode == "manual"
        and settings.database_version
        and settings.database_version != database_identity
    ):
        return None, {
            "mode": "off",
            "requested_mode": "manual",
            "applied": False,
            "warning": "The saved Lensfun database identity does not match; correction fell back to Off without substitution.",
            "database_version": database_identity,
        }
    profile = _resolve_lens_profile(
        database,
        settings,
        camera_maker=camera_maker,
        camera_model=camera_model,
        lens_maker=lens_maker,
        lens_name=lens_name,
    )
    if profile is None:
        if settings.mode == "auto":
            return None, {"mode": "auto", "applied": False, "reason": "No unique Lensfun profile match."}
        return None, {
            "mode": "off",
            "requested_mode": "manual",
            "applied": False,
            "warning": "The saved Lensfun profile is unavailable; correction fell back to Off without substitution.",
        }

    camera, lens, record = profile
    focal = settings.focal_length_mm
    if focal is None:
        focal = _first_calibration_focal(lens)
    if focal is None:
        raise RawImportError("Lens correction needs a focal length from metadata or manual input.")
    aperture = settings.aperture or 0.0
    distance = settings.focus_distance_m or 1000.0
    crop = float(getattr(camera, "crop_factor", 1.0) or 1.0)
    if progress: progress("lens_setup", "Preparing Lensfun modifier")
    modifier = lensfunpy.Modifier(lens, crop, width, height)
    modifier.initialize(
        float(focal), float(aperture), float(distance), scale=0.0, pixel_format=np.float32,
        flags=_lens_flags(settings, lensfunpy),
    )
    return modifier, {
        "mode": settings.mode,
        "applied": True,
        "profile": record.as_dict(),
        "distortion": settings.distortion,
        "chromatic_aberration": settings.chromatic_aberration,
        "vignetting": settings.vignetting and aperture > 0,
        "focal_length_mm": float(focal),
        "aperture": float(aperture) if aperture > 0 else None,
        "focus_distance_m": float(distance),
        "database_version": database_identity,
    }


def _lens_flags(settings, lensfunpy):
    flags = lensfunpy.ModifyFlags.SCALE
    if settings.distortion:
        flags |= lensfunpy.ModifyFlags.DISTORTION
    if settings.chromatic_aberration:
        flags |= lensfunpy.ModifyFlags.TCA
    if settings.vignetting:
        flags |= lensfunpy.ModifyFlags.VIGNETTING
    return flags


def _resolve_lens_profile(
    database: Any,
    settings: LensCorrectionSettings,
    *,
    camera_maker: str | None,
    camera_model: str | None,
    lens_maker: str | None,
    lens_name: str | None,
) -> tuple[Any, Any, LensProfileRecord] | None:
    if settings.mode == "manual" and settings.profile_id:
        parts = settings.profile_id.split("|")
        if len(parts) == 5:
            camera_maker_value, camera_model_value, mount_value, lens_maker_value, lens_model_value = parts
        elif len(parts) == 4:
            camera_maker_value, camera_model_value, lens_maker_value, lens_model_value = parts
            mount_value = None
        else:
            return None
        cameras = [
            camera for camera in database.find_cameras(camera_maker_value, camera_model_value)
            if str(getattr(camera, "maker", "") or "") == camera_maker_value
            and str(getattr(camera, "model", "") or "") == camera_model_value
            and (mount_value is None or str(getattr(camera, "mount", "") or "") == mount_value)
        ]
        if len(cameras) != 1:
            return None
        camera = cameras[0]
        candidates = [
            candidate for candidate in database.find_lenses(camera, lens_maker_value, lens_model_value)
            if str(getattr(candidate, "maker", "") or "") == lens_maker_value
            and str(getattr(candidate, "model", "") or "") == lens_model_value
        ]
        if len(candidates) != 1:
            return None
        lens = candidates[0]
        mount = str(getattr(camera, "mount", "") or "")
        record = _lens_record(camera, lens, mount)
        if mount_value is not None and record.id != settings.profile_id:
            return None
        return camera, lens, record
    elif settings.mode == "auto" and camera_model and lens_name:
        cameras = database.find_cameras(camera_maker, camera_model)
        if len(cameras) != 1:
            return None
        camera = cameras[0]
        lenses = database.find_lenses(camera, maker=lens_maker, lens=lens_name)
        if len(lenses) != 1:
            return None
        lens = lenses[0]
        mount = (list(getattr(lens, "mounts", []) or []) or [getattr(camera, "mount", None)])[0]
        return camera, lens, _lens_record(camera, lens, mount)
    else:
        return None




def _apply_signed_vignetting(modifier, image, *, cancelled=None):
    signs = []
    for start in range(0, len(image), 256):
        _raise_if_cancelled(cancelled)
        strip = image[start:start + 256]
        signs.append(np.packbits(np.signbit(strip), axis=None))
    try:
        np.abs(image, out=image)
        modifier.apply_color_modification(image)
    finally:
        for start, packed in zip(range(0, len(image), 256), signs):
            strip = image[start:start + 256]
            negative = np.unpackbits(packed, count=strip.size).reshape(strip.shape).astype(bool)
            np.negative(strip, out=strip, where=negative)
    _raise_if_cancelled(cancelled)


def _raise_if_cancelled(cancelled: Callable[[], bool] | None) -> None:
    if cancelled is not None and cancelled():
        raise RawImportError("Import cancelled")


def _lens_record(camera: Any, lens: Any, mount: str | None) -> LensProfileRecord:
    maker = str(getattr(camera, "maker", "") or "")
    model = str(getattr(camera, "model", "") or "")
    return LensProfileRecord(
        id=_profile_id(camera, lens, mount),
        camera_maker=maker,
        camera_model=model,
        lens_maker=str(getattr(lens, "maker", "") or ""),
        lens_model=str(getattr(lens, "model", "") or ""),
        mount=str(mount) if mount else None,
        crop_factor=float(getattr(camera, "crop_factor", 1.0) or 1.0),
        distortion=bool(getattr(lens, "calib_distortion", None)),
        chromatic_aberration=bool(getattr(lens, "calib_tca", None)),
        vignetting=bool(getattr(lens, "calib_vignetting", None)),
    )


def _profile_id(camera: Any, lens: Any, mount: str | None = None) -> str:
    parts = (
        getattr(camera, "maker", ""), getattr(camera, "model", ""),
        mount if mount is not None else getattr(camera, "mount", ""),
        getattr(lens, "maker", ""), getattr(lens, "model", ""),
    )
    return "|".join(str(part or "").strip().replace("|", "/") for part in parts)


def _first_calibration_focal(lens: Any) -> float | None:
    for attribute in ("calib_distortion", "calib_tca", "calib_vignetting"):
        for calibration in list(getattr(lens, attribute, []) or []):
            value = getattr(calibration, "focal", None)
            if value:
                return float(value)
    return None


def _float_list(value: Any) -> list[float] | None:
    if value is None:
        return None
    try:
        return [float(item) for item in value]
    except (TypeError, ValueError):
        return None


def _sizes_payload(sizes: Any) -> dict[str, int]:
    if sizes is None:
        return {}
    names = ("raw_width", "raw_height", "width", "height", "top_margin", "left_margin")
    return {name: int(getattr(sizes, name)) for name in names if getattr(sizes, name, None) is not None}


def _read_raw_exif(path: Path) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """Read exact EXIF identity, plus a structured warning when that fails.

    A missing reader, an unreadable file, or a malformed tag block must not
    look like an ordinary "no metadata" result: the caller keeps its soft
    fallback, and the warning travels into provenance so a skipped automatic
    lens match can be told apart from one that never had the identity.
    """
    try:
        import exifread
    except ImportError as exc:
        return {}, {
            "code": "exif_unavailable",
            "reason": "missing_dependency",
            "message": f"exifread is not installed: {exc}",
        }
    try:
        with path.open("rb") as handle:
            tags = exifread.process_file(handle, details=False, extract_thumbnail=False)
    except OSError as exc:
        return {}, {
            "code": "exif_unavailable",
            "reason": "io_error",
            "message": f"Could not read {path.name}: {exc}",
        }
    except Exception as exc:
        return {}, {
            "code": "exif_unavailable",
            "reason": "parse_error",
            "message": f"Could not parse EXIF in {path.name}: {exc}",
        }

    def text(*names: str) -> str | None:
        for name in names:
            value = tags.get(name)
            if value is not None and str(value).strip():
                return str(value).strip()
        return None

    def number(*names: str) -> float | None:
        for name in names:
            value = tags.get(name)
            values = getattr(value, "values", None)
            candidate = values[0] if isinstance(values, list) and values else value
            try:
                numerator = getattr(candidate, "num", None)
                denominator = getattr(candidate, "den", None)
                return float(numerator) / float(denominator) if denominator else float(candidate)
            except (TypeError, ValueError, ZeroDivisionError):
                continue
        return None

    return {
        key: value
        for key, value in {
            "camera_maker": text("Image Make"),
            "camera_model": text("Image Model"),
            "lens_maker": text("EXIF LensMake", "Image LensMake", "MakerNote LensMake"),
            "lens_model": text("EXIF LensModel", "Image LensModel", "MakerNote LensModel", "MakerNote LensType"),
            "iso": text(
                "EXIF PhotographicSensitivity",
                "EXIF ISOSpeedRatings",
                "EXIF RecommendedExposureIndex",
            ),
            "shutter_speed": text("EXIF ExposureTime", "Image ExposureTime"),
            "focal_length_mm": number("EXIF FocalLength"),
            "aperture": number("EXIF FNumber"),
            "focus_distance_m": number("EXIF SubjectDistance"),
        }.items()
        if value is not None
    }, None


def _read_libraw_metadata(raw: Any) -> dict[str, Any]:
    """Return vendor-aware LibRaw metadata as a fallback for missing EXIF.

    Exact EXIF identity wins wherever it exists; this fills the camera and lens
    fields that a failed or partial EXIF read leaves behind, so Lensfun's
    automatic match can still qualify.
    """
    lens = getattr(raw, "lens", None)
    other = getattr(raw, "other", None)
    return {
        key: value
        for key, value in {
            "camera_maker": _clean_metadata_text(getattr(raw, "camera_manufacturer", None)),
            "camera_model": _clean_metadata_text(getattr(raw, "camera_model", None)),
            "lens_maker": _clean_metadata_text(getattr(lens, "make", None)),
            "lens_model": _clean_metadata_text(getattr(lens, "model", None)),
            "focal_length_mm": _positive_float(getattr(other, "focal_length", None)),
            "aperture": _positive_float(getattr(other, "aperture", None)),
            "iso": _positive_float(getattr(other, "iso_speed", None)),
            "shutter_speed": _positive_float(getattr(other, "shutter_speed", None)),
        }.items()
        if value is not None
    }


def _merge_missing_metadata(primary: dict[str, Any], fallback: dict[str, Any]) -> dict[str, Any]:
    merged = dict(primary)
    for key, value in fallback.items():
        if merged.get(key) in (None, ""):
            merged[key] = value
    return merged


def _clean_metadata_text(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip().strip("\x00")
    return text or None


def _positive_float(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number > 0 else None


@lru_cache(maxsize=1)
def _lens_database() -> Any | None:
    try:
        return native_lens_database()
    except (ImportError, OSError, RuntimeError):
        return None


@lru_cache(maxsize=1)
def _lens_database_identity() -> str | None:
    return _read_lens_database_identity()


def _read_lens_database_identity() -> str | None:
    try:
        import lensfunpy

        database_directory = Path(lensfunpy.__file__).resolve().parent / "db_files"
        files = sorted(database_directory.glob("*.xml"))
        if not files:
            return None
        digest = hashlib.sha256()
        for path in files:
            digest.update(path.name.encode("utf-8"))
            digest.update(b"\0")
            digest.update(path.read_bytes())
        return f"sha256:{digest.hexdigest()}"
    except (ImportError, OSError):
        return None


def raw_apply_matches(requested: RawImportSettings, decoded: RawImportSettings,
                      accepted: RawImportSettings, lens_result: dict) -> bool:
    """Check editable settings and that a new decode would save the same recipe."""
    def editable(settings):
        lens = settings.lens
        return settings.model_copy(update={"lens": lens.model_copy(update={
            "database_version": None,
            "profile_id": None if lens.mode == "auto" else lens.profile_id,
        })})

    if requested.lens.database_version is not None or requested != editable(accepted) or requested != editable(decoded):
        return False
    if requested.lens.mode == "off":
        return requested == accepted

    # An Auto match supplies provenance, not editable values. An unresolved
    # lens must not leave stale provenance in the saved recipe on reuse.
    expected = requested
    if lens_result.get("applied"):
        expected = requested.model_copy(update={"lens": requested.lens.model_copy(update={
            "profile_id": lens_result.get("profile", {}).get("id") or requested.lens.profile_id,
            "database_version": lens_result.get("database_version"),
        })})
    if expected != accepted:
        return False
    loaded_identity = _lens_database_identity()
    if (not loaded_identity or loaded_identity != _read_lens_database_identity()
            or (lens_result.get("applied") and lens_result.get("database_version") != loaded_identity)):
        return False
    # The saved identity covers the bundled XML only. Lensfun can override
    # it from system/user databases, whose exact identity we don't have. Use
    # its own loader to rule out those profiles at decode time and now.
    loaded = _lens_database()
    if loaded is None or loaded.has_common_profiles:
        return False
    common = native_lens_database(load_bundled=False)
    return common is not None and not common.has_common_profiles
