"""Stored scene transport shared by live Library and batch Export pictures.

Finishing edits never enter the scene identity. Grade's ordinary mask and
Denoise endpoints see a read-only view of the stored scene, not another RAW
import or a finished-picture file.
"""
from collections import OrderedDict
from contextlib import contextmanager
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
from time import perf_counter
from threading import RLock, Condition
from types import SimpleNamespace
from weakref import WeakValueDictionary

import numpy as np

from .color_context import RenderColorContext
from .library_pictures import LibraryPictureCache, reduce_picture, picture_key
from .models import AdjustmentState, DenoiseDocumentSettings, LocalAdjustment, RawImportSettings, SourceInterpretationOverride
from .projects import validate_saved
from .render_cache import INITIAL_SOURCE_EPOCH, SessionRenderCache, encode_rgba_proxy_rows

_LENS_RESAMPLER_VERSION = "keys-a075-signed-2x2"
_LENS_NOISE_MEASUREMENT_VERSION = "pre-tca-v1"
_TONE_VERSION = ":photographic-tone-v1"
_INPAINT_TEXTURE_VERSION = ":inpaint-texture-v1"
_UNSET = object()
_registry = OrderedDict()
_registry_lock = RLock()


def recipe(document, *, validated=False):
    if document is not None and not validated:
        from .models import EditDocument
        document = validate_saved(EditDocument, document).model_dump(mode="json")
    document = document or {}
    return {
        "raw_import_settings": document.get("source", {}).get("raw_import_settings") or RawImportSettings().model_dump(mode="json"),
        "interpretation_override": document.get("interpretation_override") or SourceInterpretationOverride().model_dump(mode="json"),
        "hdr_reference_white_nits": document.get("hdr_reference_white_nits", 203),
        "repairs": document.get("repairs", []),
    }


def document_payload(saved):
    if saved is None:
        return None
    from .saved_grades import notice, whole_grade_fallback
    result = saved.model_dump(mode="json")
    if whole_grade_fallback(notice(saved)):
        result.pop("global_adjustments", None)
    return result


def _saved_setting(document, *fields):
    for field in fields:
        if not isinstance(document, dict):
            return None
        document = document.get(field)
    return document


def library_denoise_notice(document):
    if (_saved_setting(document, "denoise", "enabled")
            and _saved_setting(document, "denoise", "controls", "method") == "high_iso"):
        return "Denoise not applied"
    return None


def uses_raw_pixel_cleanup(document):
    from .raw_import import RAW_EXTENSIONS

    # Stored Library scenes must be addressable with the source drive offline.
    filename = _saved_setting(document, "source", "filename")
    if not isinstance(filename, str) or Path(filename).suffix.lower() not in RAW_EXTENSIONS:
        return False
    cleanup = _saved_setting(document, "source", "raw_import_settings", "pixel_cleanup")
    return isinstance(cleanup, dict) and bool(cleanup.get("remove_hot_pixels") or cleanup.get("even_out_specks"))


def retired_denoise_thumbnail_suffix(document):
    # Indexed thumbnails are keyed from the raw sidecar rather than the
    # validated recipe. Don't serve pixels made with the retired filter.
    if (_saved_setting(document, "denoise", "enabled")
            and _saved_setting(document, "denoise", "controls", "method") in (None, "standard")):
        return ":simple-retired"
    return ""


def finished_clean_grain_suffix(document):
    """Invalidate finished Clean Grain pixels without redeveloping the RAW."""
    controls = _saved_setting(document, "denoise", "controls") or {}
    if (not _saved_setting(document, "denoise", "enabled") or not isinstance(controls, dict)
            or controls.get("method") not in (None, "standard", "clean_grain") or not controls.get("amount", 1)
            or not (controls.get("luminance", 1) or controls.get("color_noise", 1))):
        return ""
    return ":clean-grain-prepared-v4"


def finished_tone_suffix(document, lane):
    """Refresh only finished pictures that use the revised Tone curve."""
    def active(grade):
        return isinstance(grade, dict) and any(grade.get(field) for field in
            ("blacks", "shadows", "midtones", "highlights", "whites"))

    # Linked SDR renders the HDR creative stack, including its local grades.
    if lane == "sdr" and _saved_setting(document, "global_adjustments", "sdr", "linked_to_hdr"):
        lane = "hdr"
    branch = _saved_setting(document, "global_adjustments", lane)
    if active(branch) and branch.get("tone_section_enabled", True):
        return _TONE_VERSION
    if _saved_setting(document, "global_adjustments", "shared", "local_adjustments_enabled") is False:
        return ""
    for layer in _saved_setting(document, "local_adjustments") or ():
        grade = _saved_setting(layer, lane + "_grade")
        if (active(grade) and grade.get("enabled", True) and layer.get("enabled", True)
                and layer.get("opacity", 1)):
            return _TONE_VERSION
    return ""


def inpaint_texture_suffix(document):
    """Both indexed sidecars and canonical scene inputs can omit defaults."""
    repairs = _saved_setting(document, "repairs")
    if isinstance(repairs, list):
        for record in repairs:
            recipe = _saved_setting(record, "recipe")
            if (isinstance(recipe, dict) and record.get("enabled", True)
                    and recipe.get("mode", "inpaint") == "inpaint"
                    and recipe.get("method", "standard") == "standard"):
                return _INPAINT_TEXTURE_VERSION
    return ""


def _quality(inputs, *, bayer_cleanup=False, raw_document=False):
    from .loader import SOURCE_COLOR_TRANSFORM_VERSION, source_decoder_version
    from .library_rgb import VERSION as rgb_adapter_version
    specks_enabled = inputs["raw_import_settings"].get("pixel_cleanup", {}).get("even_out_specks", False)
    identity = {"recipe": inputs, "decoder": source_decoder_version(specks_enabled, bayer_cleanup=bayer_cleanup),
                "colour": SOURCE_COLOR_TRANSFORM_VERSION, "rgb_adapter": rgb_adapter_version}
    if texture_version := inpaint_texture_suffix(inputs):
        identity["inpaint"] = texture_version
    # A stored bilinear scene cannot satisfy the same recipe after a kernel
    # change. Leave lens-off and vignetting-only recipes on their existing keys.
    lens = inputs["raw_import_settings"]["lens"]
    if lens["mode"] != "off" and (lens["distortion"] or lens["chromatic_aberration"]):
        identity["lens_resampler"] = _LENS_RESAMPLER_VERSION
    if raw_document and lens["mode"] != "off" and lens["chromatic_aberration"]:
        # Stored scenes made before the floor was captured cannot add it
        # after remap. Invalidate saved RAW TCA recipes, not other formats.
        identity["lens_noise_measurement"] = _LENS_NOISE_MEASUREMENT_VERSION
    return "live-scene-v2:" + sha256(json.dumps(identity, sort_keys=True).encode()).hexdigest()


_quality_aliases = OrderedDict()


def equivalent_qualities(value):
    with _registry_lock:
        return _quality_aliases.get(value, (value,))


def quality(document, *, inputs=None):
    inputs = recipe(document) if inputs is None else inputs
    bayer_cleanup = uses_raw_pixel_cleanup(document)
    from .raw_import import RAW_EXTENSIONS
    filename = _saved_setting(document, "source", "filename")
    raw_document = isinstance(filename, str) and Path(filename).suffix.lower() in RAW_EXTENSIONS
    canonical = deepcopy(inputs)
    highlights = canonical["raw_import_settings"]["highlight_reconstruction"]
    # Opposed colour never reads this Edge colour-only control. Use the
    # established pre-prototype encoding for its default in every recipe.
    if highlights["method"] != "edge_colour_v1" or highlights["edge_colour_expand_percent"] == 0.5:
        highlights.pop("edge_colour_expand_percent", None)
    if not highlights["enabled"]:
        canonical["raw_import_settings"]["highlight_reconstruction"] = {"enabled": False}
    lens = canonical["raw_import_settings"]["lens"]
    if lens["mode"] == "off":
        canonical["raw_import_settings"]["lens"] = {"mode": "off"}
    # Record labels and disabled strokes never alter the reconstructed source.
    canonical["repairs"] = [{"recipe": r["recipe"]} for r in inputs["repairs"] if r["enabled"]]
    value = _quality(canonical, bayer_cleanup=bayer_cleanup, raw_document=raw_document)
    variants = [value, _quality(inputs, bayer_cleanup=bayer_cleanup, raw_document=raw_document)]
    # Exact historical encodings of the SAME developed pixels, never a broad
    # cache search or fallback to a different recipe/decoder/file version.
    old = deepcopy(inputs)
    h = old["raw_import_settings"]["highlight_reconstruction"]
    if h["method"] != "edge_colour_v1" or h["edge_colour_expand_percent"] == 0.5:
        h.pop("edge_colour_expand_percent", None)
        variants.append(_quality(old, bayer_cleanup=bayer_cleanup, raw_document=raw_document))
    with _registry_lock:
        previous = _quality_aliases.pop(value, ())
        _quality_aliases[value] = tuple(dict.fromkeys((*variants, *previous)))[:16]
        while len(_quality_aliases) > 1024:
            _quality_aliases.popitem(last=False)
    return value


def _develop_cpu(root, path, document, edge, cancelled=None, cache=None, progress=None, draw_first=False, prepared=None):
    """Develop only the requested scene size; no CPU finishing."""
    from .sessions import SessionStore
    from .models import EditDocument
    cache = cache or LibraryPictureCache(root)
    source_quality = quality(document)
    cache_epoch = cache.managed.publication_epoch(path)
    if prepared is not None:
        cache_epoch = prepared.setdefault("cache_epoch", cache_epoch)
    cached = cache.cached(path, edge, source_quality)
    if cached:
        return cached
    inputs = recipe(document)
    highlights = inputs["raw_import_settings"].get("highlight_reconstruction", {})
    if (not (prepared and prepared.get("source")) and Path(path).suffix.lower() == ".arw" and edge <= 2560 and not inputs.get("repairs")
            and highlights.get("method", "opposed_color_v1") == "opposed_color_v1"):
        from .library_cpu_bands import develop
        return develop(root, path, document, edge, cancelled, cache, progress, draw_first, prepared)
    from .highlight_edge_gpu import source_work
    prepared_at = perf_counter()
    from .library_gpu_raw import xtrans_cpu
    from .cpu_budget import raw_threads, logical_cpus, native_threads
    xtrans = xtrans_cpu(path)
    # Untagged colour gets the Library's starting assumption (Steve, Nov 2);
    # the assumption is never written into the photo's document.
    from .library_rgb import assumed_interpretation
    assumed = assumed_interpretation(path, inputs["interpretation_override"])
    interpretation = dict(inputs["interpretation_override"])
    if assumed:
        interpretation.update(color_space=assumed["color_space"],
            transfer_function=interpretation.get("transfer_function") or assumed["transfer_function"])
    source = prepared.get("source") if prepared is not None else None
    repaired = prepared.get("repaired_pixels") if prepared is not None else None
    saved = validate_saved(EditDocument, document) if document else None
    native_dng = edge == 100000 and Path(path).suffix.lower() == ".dng"
    if source is None:
        if xtrans: raw_threads(logical_cpus())
        try:
            from .library_edge_fallback import _active as rejected_gpu_pixels
            with source_work(priority=15, cancelled=cancelled, cpu_only=True):
                source = SessionStore(grade_import_parallel=True).prepare_session(Path(path), owns_source_path=False, cancelled=cancelled, progress=progress,
                    raw_import_settings=RawImportSettings.model_validate(inputs["raw_import_settings"]),
                    interpretation_override=SourceInterpretationOverride.model_validate(interpretation),
                    hdr_reference_white_nits=inputs["hdr_reference_white_nits"],
                    library_edge=5120 if edge <= 2560 and not inputs.get("repairs") else None,
                    **({"eager_peak_candidates":False} if native_dng or rejected_gpu_pixels.get() or inputs.get("repairs") else {}))
        finally:
            if xtrans:
                raw_threads(native_threads())
        if document:
            wanted = saved.source.fingerprint_sha256
            if wanted and wanted != source.source_fingerprint_sha256:
                raise ValueError("The source photo changed; its saved grade cannot be shown.")
            if saved.repairs:
                from .saved_grades import recover_repairs
                source.repairs = saved.repairs
                from concurrent.futures import CancelledError
                def checkpoint():
                    if cancelled is not None and cancelled():
                        raise CancelledError("Library repair cancelled")
                try:
                    if progress and any(record.enabled for record in saved.repairs):
                        progress("retouch_replay", "Replaying saved repairs")
                    with source_work(priority=15, cancelled=cancelled, cpu_only=True):
                        pixels = recover_repairs(saved, source, checkpoint)
                        source.repairs = saved.repairs
                        # Only the reduction consumes these pixels. Publishing to
                        # Grade's render cache would index both native frames for
                        # a peak search that this Library session never requests.
                        repaired = source.retain_source_pixels(pixels)
                        if prepared is not None:
                            prepared["repaired_pixels"] = repaired
                finally:
                    if source.retouch_worker is not None:
                        source.retouch_worker.close()
                        source.retouch_worker = None
        if prepared is not None: prepared["source"] = source
    preparation_ms = (perf_counter() - prepared_at) * 1000
    if progress: progress("reduction", "Preparing thumbnail and screen preview")
    result = None
    reduction_at = perf_counter()
    # X-Trans uses the same filtered source level as Grade, including its
    # overshoot guard. Other Library routes retain their existing pixels.
    reduce = reduce_picture
    if xtrans:
        from .preview import downsample_image
        def reduce(image, size):
            return downsample_image(image, size, is_current=lambda: not (cancelled and cancelled()))
    for size in [edge]:
        metadata = {"route": "library-live", "renderer": "cpu", "raw_input": True,
            "starting_look": source.starting_adjustments().model_dump(mode="json"),
            "source_width": source.source.width, "source_height": source.source.height,
            "source_fingerprint_sha256": source.source_fingerprint_sha256,
            "source_timings_ms": source.metadata.get("import_timings_ms")}
        if (value := (source.metadata.get("lens_correction") or {}).get("pre_tca_noise_model")) is not None:
            metadata["lens_correction"] = {"pre_tca_noise_model": value}
            metadata["pre_tca_native_edge"] = max(source.source.width, source.source.height)
        from .retouch_routes import records, notice
        metadata["repair_rendering"] = records(source)
        metadata["repair_fallback_reason"] = notice(source)
        if document and getattr(saved, "_saved_grade_notice", None):
            metadata["grade_notice"] = saved._saved_grade_notice
        if assumed:
            metadata["assumed_interpretation"] = assumed["label"]
            if assumed.get("unsupported"):
                metadata["unsupported_colour"] = assumed["unsupported"]
        if not document:
            default = source.edit_document()
            if assumed:
                default.interpretation_override = SourceInterpretationOverride.model_validate(inputs["interpretation_override"])
            metadata["default_document"] = default.model_dump(mode="json")
        # The DNG decoder already supplies display-linear half samples.
        # Avoid a full float32 copy before the cache's bounded conversion.
        reference = source.sdr_reference_image
        if reference is not None and not (native_dng and reference.dtype == np.float16 and max(reference.shape[:2]) <= size):
            reference = reduce(reference, size)
        item = cache.build(path, size, source_quality, cancelled,
            (reduce(source.image if repaired is None else repaired, size),
             reference, metadata), defer_store=draw_first, cache_epoch=cache_epoch)
        if size == edge:
            result = item
    from .library_diagnostics import log
    log("picture_cpu_stages", path=str(path), prepare_session_ms=preparation_ms,
        import_ms=source.metadata.get("import_timings_ms"),
        reduction_pack_ms=(perf_counter()-reduction_at)*1000)
    return result


_cpu_flights = {}
_cpu_condition = Condition()


def develop_cpu(root, path, document, edge, cancelled=None, progress=None, draw_first=False, edges=None):
    """Share a preparation across active scene tiers, with independent cancellation."""
    from .library_pictures import picture_key, check_cancelled
    from .library_cache import LibraryCache
    cache_epoch = LibraryCache(root).publication_epoch(path)
    key = (str(root), picture_key(path, 100000 if edge == 100000 else 0, quality(document)), cache_epoch)
    demand = cancelled or (lambda: False)
    with _cpu_condition:
        flight = _cpu_flights.get(key)
        owner = flight is None or (flight["done"] and edge not in flight["results"])
        if owner:
            flight = {"users": [], "edges": [], "results": {}, "prepared": {"cache_epoch": cache_epoch}, "done": False, "cache": LibraryPictureCache(root)}
            _cpu_flights[key] = flight
        flight["users"].append(demand)
        if edge not in flight["edges"]: flight["edges"].append(edge)
    try:
        if owner:
            try:
                def all_cancelled():
                    with _cpu_condition:
                        return all(user() for user in flight["users"])
                while True:
                    with _cpu_condition:
                        for size in edges or []:
                            if size not in flight["edges"]: flight["edges"].append(size)
                        pending = [size for size in flight["edges"] if size not in flight["results"]]
                        if not pending:
                            flight["done"] = True
                            break
                    size = pending[0]
                    flight["results"][size] = _develop_cpu(root, path, document, size, all_cancelled,
                        flight["cache"], progress, draw_first, flight["prepared"])
            except BaseException as error:
                flight["error"] = error
            finally:
                with _cpu_condition:
                    flight["done"] = True
                    _cpu_condition.notify_all()
        else:
            with _cpu_condition:
                while not flight["done"]:
                    check_cancelled(cancelled)
                    _cpu_condition.wait(.05)
        check_cancelled(cancelled)
        if "error" in flight:
            raise flight["error"]
        result = dict(flight["results"][edge])
        if not result:
            raise ValueError("Source changed during Library preparation.")
        if draw_first:
            cache = flight["cache"]
            scenes = []
            with cache.transient_lock:
                pending = list(cache.pending_stores.items())
            for _store_key, (source, size, source_quality, default, _, epoch) in pending:
                if source == str(Path(path).resolve()):
                    item = cache.cached(source, size, source_quality)
                    if item:
                        scenes.append(dict(item, _default_document=default, _cache_epoch=epoch))
            result["_pending_scenes"] = scenes
        return result
    finally:
        with _cpu_condition:
            flight["users"].remove(demand)
            if not flight["users"]:
                if _cpu_flights.get(key) is flight:
                    del _cpu_flights[key]
                # The exception traceback points back to this flight and can
                # keep the cancelled decoder's native frames alive until GC.
                flight.pop("error", None)
                # Finished cancellation callbacks may still close over this flight.
                # They must not retain its full decoded source or packed results.
                flight["prepared"].clear()
                flight["results"].clear()


class _NativeFrame(SimpleNamespace):
    """Weakly shared while drawing requests own the scene."""


class _StoredDngCache(SessionRenderCache):
    """Read each immutable native rendition once, when a draw actually asks for it."""

    def __init__(self, archive, shape, **kwargs):
        self._archive = archive
        self._shape = shape
        super().__init__(None, None, eager_peak_candidates=False, **kwargs)

    def _read(self, name):
        with self._lock:
            field = "_pixels" if name == "pixels" else "_reference"
            pixels = getattr(self, field)
            if pixels is None:
                with np.load(self._archive, allow_pickle=False) as stored:
                    pixels = stored[name]
                    if pixels.shape != self._shape:
                        raise ValueError("Stored DNG dimensions changed.")
                    pixels = pixels.astype(np.float32)
                setattr(self, field, pixels)
            return pixels

    @property
    def image(self):
        return self._read("pixels")

    @image.setter
    def image(self, pixels):
        self._pixels = pixels

    @property
    def sdr_reference_image(self):
        return self._read("reference")

    @sdr_reference_image.setter
    def sdr_reference_image(self, pixels):
        self._reference = pixels

    def resident_sources(self):
        return self._pixels, self._reference


class _StoredDngFrame(_NativeFrame):
    @property
    def image(self):
        return self.render_cache.image

    @property
    def sdr_reference_image(self):
        return self.render_cache.sdr_reference_image


class LivePictures:
    def __init__(self, root, marks, documents=None):
        self.cache = LibraryPictureCache(root)
        self.root, self.marks, self.documents = root, marks, documents
        self._native_frames = WeakValueDictionary()
        self._native_frames_lock = RLock()
        self._held = None
        self._held_timer = None
        self._held_token = None

    def document(self, path, *, validated=False):
        raw = self.documents.request(path)["grade"] if self.documents else None
        if raw is None:
            return None
        from .models import EditDocument
        from .saved_grades import notice
        saved = validate_saved(EditDocument, raw)
        errors = getattr(self.marks, "picture_errors", None)
        if errors: errors.observe_grade(path, notice(saved))
        if validated:
            return saved
        return document_payload(saved)

    def describe(self, path, metadata, *, document=_UNSET, source_identity=None):
        document = (self.document(path) if document is _UNSET else document) or {}
        if metadata["quality"] != quality(document):
            raise ValueError("The source settings changed while the preview was prepared.")
        if metadata.get("grade_notice"):
            errors = getattr(self.marks, "picture_errors", None)
            if errors:
                old = errors.get(path)
                report = deepcopy(metadata["grade_notice"])
                if old and old.get("notice"):
                    report["issues"] = list({json.dumps(i, sort_keys=True):i for i in old["notice"]["issues"] + report["issues"]}.values())
                    report["sections"] = list(dict.fromkeys(i["section"] for i in report["issues"]))
                    report["reason"] = " ".join(dict.fromkeys(i["reason"] for i in report["issues"]))
                errors.observe_grade(path, report)
        # Transport/draw identity includes the finishing pixels, not document
        # versions, filenames, source measurements or materialised RAW defaults.
        # Source development already has its own identity in metadata["key"].
        finishing = {"global_adjustments": document.get("global_adjustments") or metadata["adjustments"],
            "local_adjustments": document.get("local_adjustments", []),
            "denoise": document.get("denoise", {}), "framing": document.get("framing"),
            "hdr_reference_white_nits": document.get("hdr_reference_white_nits", 203)}
        from .library_grades import grade_key
        grade_id = sha256(json.dumps(grade_key(finishing), sort_keys=True).encode()).hexdigest()
        source_identity = source_identity or picture_key(metadata["path"], metadata["edge"], quality(document))
        identity = "live-" + sha256((source_identity + grade_id).encode()).hexdigest()[:59]
        # This identity refers to one immutable source and finishing recipe.
        # A different source is registered under a different key, not replaced in-place.
        result = dict(metadata, route="library-live", source_key=metadata["key"], key=identity,
            source_epoch=INITIAL_SOURCE_EPOCH,
            path=str(path), adjustments=document.get("global_adjustments") or metadata["adjustments"],
            locals=document.get("local_adjustments", []), denoise=document.get("denoise", {}),
            framing=document.get("framing"),
            white=document.get("hdr_reference_white_nits", 203), grade_identity=grade_id,
            screen_grade_identity=sha256(json.dumps(document, sort_keys=True).encode()).hexdigest())
        if denoise_notice := library_denoise_notice(document):
            result["denoise_notice"] = denoise_notice
        from .finishing import geometry_output_dimensions
        adjustments = validate_saved(AdjustmentState, result["adjustments"])
        result["scene_width"], result["scene_height"] = metadata["width"], metadata["height"]
        result["width"], result["height"] = geometry_output_dimensions(metadata["width"], metadata["height"], adjustments.shared.geometry)
        result["source_width"], result["source_height"] = geometry_output_dimensions(metadata["source_width"], metadata["source_height"], adjustments.shared.geometry)
        internal = deepcopy(result)
        suffix = Path(path).suffix.lower()
        precision_exr = suffix == ".exr" and (metadata["width"], metadata["height"]) == (
            metadata["source_width"], metadata["source_height"])
        precision_tiff = suffix in {".tif", ".tiff"} and metadata["edge"] <= 2560
        if precision_exr or precision_tiff:
            from .file_gate import decode_suffix

            inputs = recipe(document, validated=True)
            if decode_suffix(path) == suffix and not any(repair.get("enabled", True) for repair in inputs["repairs"]):
                field = "native_exr_interpretation" if precision_exr else "reduced_tiff_interpretation"
                internal[field] = inputs["interpretation_override"]
        with _registry_lock:
            _registry[identity] = (self, internal)
            _registry.move_to_end(identity)
            while len(_registry) > 512:
                _registry.popitem(last=False)
        return result

    def pixels(self, identity, lane):
        with _registry_lock:
            owner, metadata = _registry[identity]
        if owner is not self:
            raise ValueError("Preview data belongs to another Library.")
        from .models import GeometryAdjustments
        adjustments = validate_saved(AdjustmentState, metadata["adjustments"])
        if adjustments.shared.geometry == GeometryAdjustments():
            # Stored scenes already have this edge. Pack the chosen half-float lane
            # directly; avoid float32 expansion and loading an unused SDR reference.
            with np.load(self.cache.open(metadata["source_key"]), allow_pickle=False) as stored:
                authored = lane == "sdr" and adjustments.sdr.use_authored_base and "reference" in stored
                pixels = stored["reference" if authored else "pixels"]
            if max(pixels.shape[:2]) <= max(256, metadata["edge"]) and pixels.dtype == np.float16:
                height, width = pixels.shape[:2]
                stride = ((width * 8 + 255) // 256) * 256
                packed = np.zeros((height, stride // 2), dtype="<f2")
                rgba = packed[:, :width * 4].reshape(height, width, 4)
                rgba[..., :3] = pixels[..., :3]
                rgba[..., 3] = 1
                return packed.tobytes(), width, height, stride, "linear-srgb" if authored else "acescg", metadata["source_epoch"]
        frame = self.frame(metadata)
        from .models import PreviewKind
        pixels, space, _ = frame.render_cache.geometry_source_proxy(PreviewKind(lane), metadata["edge"], frame.adjustments)
        body, stride = encode_rgba_proxy_rows(pixels, 0, pixels.shape[0], prefer_half=True, pixel_format="rgba16float")
        return body, pixels.shape[1], pixels.shape[0], stride, space, frame.render_cache.source_epoch

    def frame(self, metadata):
        # Overlapping requests share one source read, with no resident pool.
        # A sharp draw asks again within a second (pixels, then masks or
        # denoise; a native zoom asks for its Fit proxy, then tile batches), so
        # the latest frame alone is held for a few seconds. Without the hold a
        # 42 MP zoom rebuilt its native frame from disk four times, 0.55 s
        # each (November 5); holding adds no peak, only those few seconds.
        native = metadata["edge"] == 100000
        with self._native_frames_lock:
            frame = self._native_frames.get(metadata["key"])
            if frame is None and native:
                # A stored scene bypasses source admission. Drop the old
                # drawing hold before expanding a different scene.
                self._drop_hold()
                frame = self._native_frames[metadata["key"]] = self._frame(metadata)
        if frame is None:
            # Reduced frames of different photos (grid thumbnails) build in parallel.
            started = perf_counter()
            built = self._frame(metadata)
            with self._native_frames_lock:
                frame = self._native_frames.setdefault(metadata["key"], built)
            from .library_diagnostics import log
            log("library_scene_frame", path=metadata.get("path"), edge=metadata["edge"],
                duration_ms=round((perf_counter()-started)*1000, 1))
        if native or metadata["edge"] >= 1280:
            with self._native_frames_lock:
                self._hold(frame)
        return frame

    def held_frame_memory(self):
        with self._native_frames_lock:
            frame = self._held
            if isinstance(frame, _StoredDngFrame):
                return dict(key=frame.session_id, path=frame.source.path,
                    bytes=sum(a.nbytes for a in frame.render_cache.resident_sources() if a is not None))
            return dict(key=frame.session_id, path=frame.source.path,
                bytes=frame.image.nbytes + (frame.sdr_reference_image.nbytes
                    if frame.sdr_reference_image is not None else 0)) if frame else None

    def release_other_frame(self, path):
        """A previous photo's short drawing hold must not block selected detail."""
        with self._native_frames_lock:
            held = self.held_frame_memory()
            if held is None or held["path"] == str(path):
                return None
            self._drop_hold()
            return held

    def _drop_hold(self):
        if self._held_timer is not None:
            self._held_timer.cancel()
        self._held = self._held_timer = self._held_token = None

    def _hold(self, frame, seconds=5.0):
        from threading import Timer
        if self._held_timer is not None:
            self._held_timer.cancel()
        self._held = frame
        # The timer must not keep the frame alive itself: a fired Timer stays
        # referenced until the next hold, and a native frame is ~1 GB.
        token = self._held_token = object()
        def release():
            with self._native_frames_lock:
                if self._held_token is token:
                    self._held = self._held_timer = None
        self._held_timer = Timer(seconds, release)
        self._held_timer.daemon = True
        self._held_timer.start()

    def _frame(self, metadata):
        from .denoise_measurement import scene_noise_floor
        archive = self.cache.open(metadata["source_key"])
        context = RenderColorContext(metadata["white"])
        if (metadata["edge"] == 100000 and metadata.get("has_reference")
                and Path(metadata["path"]).suffix.lower() == ".dng" and isinstance(archive, Path)):
            width, height = metadata["scene_width"], metadata["scene_height"]
            render_cache = _StoredDngCache(archive, (height, width, 3), color_context=context,
                pre_tca_noise_floor=scene_noise_floor(metadata=metadata, edge=max(width, height)))
            frame_type, sources = _StoredDngFrame, {}
        else:
            with np.load(archive, allow_pickle=False) as stored:
                pixels = stored["pixels"].astype(np.float32)
                reference = stored["reference"].astype(np.float32) if "reference" in stored else None
            height, width = pixels.shape[:2]
            render_cache = SessionRenderCache(pixels, reference, color_context=context,
                pre_tca_noise_floor=scene_noise_floor(metadata=metadata, edge=max(width, height)))
            frame_type, sources = _NativeFrame, dict(image=pixels, sdr_reference_image=reference)
        render_cache.library_screen = metadata["edge"] != 100000
        return frame_type(session_id=metadata["key"], **sources,
            source=SimpleNamespace(width=width, height=height, path=metadata["path"]),
            adjustments=validate_saved(AdjustmentState, metadata["adjustments"]),
            local_adjustments=[validate_saved(LocalAdjustment, item) for item in metadata["locals"]],
            denoise=validate_saved(DenoiseDocumentSettings, metadata["denoise"]),
            hdr_reference_white_nits=metadata["white"], color_context=context, edit_revision=0,
            render_cache=render_cache, metadata=metadata)


def metadata(identity):
    with _registry_lock:
        entry = _registry.get(identity)
        return deepcopy(entry[1]) if entry else None


def native_exr_denoise_windows(meta):
    """Measure an unreduced, unrepaired EXR before the scene's half-float storage."""
    interpretation = meta.get("native_exr_interpretation")
    if interpretation is None:
        return None
    from fastapi import HTTPException

    from .library_rgb import assumed_interpretation
    from .loader import LoaderError, load_image

    path = Path(meta["path"])
    expected = meta["source_key"]
    qualities = equivalent_qualities(meta["quality"])

    def check_source():
        try:
            matches = any(picture_key(path, meta["edge"], quality) == expected for quality in qualities)
        except OSError as exc:
            raise HTTPException(409, "The EXR source is no longer available.") from exc
        if not matches:
            raise HTTPException(409, "The EXR source changed before Denoise measurement.")

    check_source()
    interpretation = dict(interpretation)
    assumed = assumed_interpretation(path, interpretation)
    if assumed:
        interpretation.update(color_space=assumed["color_space"],
            transfer_function=interpretation.get("transfer_function") or assumed["transfer_function"])

    def read(top, left, bottom, right):
        try:
            pixels, *_ = load_image(path, overrides=interpretation, hdr_reference_white_nits=meta["white"],
                                    analyze_hdr=False, exr_window=(left, top, right, bottom))
        except LoaderError as exc:
            raise HTTPException(422, str(exc)) from exc
        check_source()
        return pixels

    return meta["scene_height"], meta["scene_width"], read


@contextmanager
def reduced_tiff_denoise_pixels(meta):
    """Use float32 for measurement without changing the stored half-float scene."""
    from uuid import uuid4

    from fastapi import HTTPException

    from .library_estimates import full_import_estimate
    from .library_reduced import SAMPLE_EDGE
    from .library_rgb import assumed_interpretation
    from .library_scheduler import scheduler
    from .loader import LoaderError, load_image

    path = Path(meta["path"])
    qualities = equivalent_qualities(meta["quality"])

    def check_source():
        try:
            if any(picture_key(path, meta["edge"], quality) == meta["source_key"] for quality in qualities):
                return
        except OSError:
            pass
        raise HTTPException(409, "The TIFF source changed before Denoise measurement.")

    check_source()
    token = "tiff-denoise-" + uuid4().hex
    # Reserve the existing full-import estimate even though the normal TIFF
    # reader reduces large inputs before conversion. Do not queue a second
    # decode while there is no headroom for it.
    amount = full_import_estimate(path)
    grant = scheduler.ask(token, "backend", str(path), "cpu", amount, "now")
    held = False
    try:
        if grant.granted is None:
            yield None
            return
        held = scheduler.hold_decode(token)
        interpretation = dict(meta["reduced_tiff_interpretation"])
        assumed = assumed_interpretation(path, interpretation)
        if assumed:
            interpretation.update(color_space=assumed["color_space"],
                transfer_function=interpretation.get("transfer_function") or assumed["transfer_function"])

        def cancelled():
            return not scheduler.valid(token, str(path), "cpu")

        try:
            pixels, *_ = load_image(path, overrides=interpretation, hdr_reference_white_nits=meta["white"],
                                    analyze_hdr=False, library_edge=SAMPLE_EDGE, cancelled=cancelled)
            pixels = reduce_picture(pixels, meta["edge"])
        except LoaderError as exc:
            if not cancelled():
                raise HTTPException(422, str(exc)) from exc
            pixels = None
        check_source()
        if pixels is not None and pixels.shape[:2] != (meta["scene_height"], meta["scene_width"]):
            raise HTTPException(409, "The TIFF source dimensions changed before Denoise measurement.")
        yield pixels
    finally:
        scheduler.finish(token)
        if held:
            scheduler.release_decode(token)


def native_denoise_pixels(identity):
    """Read stored native scene pixels without unrelated peak/grade setup."""
    with _registry_lock:
        entry = _registry.get(identity)
    if entry is None:
        raise ValueError("Stored Library scene is unavailable.")
    owner, meta = entry
    with np.load(owner.cache.open(meta["source_key"]), allow_pickle=False) as stored:
        return stored["pixels"]


def session(identity):
    if not identity.startswith("live-"):
        return None
    with _registry_lock:
        entry = _registry.get(identity)
    return entry[0].frame(entry[1]) if entry else None


def fallback_picture(root, path, document, edge, cancelled=None, progress=None):
    """Visible request only: the existing numerical renderer and JPEG codec.

    Return the CPU picture to its requester; no durable work or output queue.
    """
    import base64
    from .library_pictures import check_cancelled
    from .library_thumbnail_codec import encode
    from .adjustments import apply_adjustments, apply_hdr_output_highlight_compression, apply_sdr_output_highlight_compression
    from .exporters import delivery_denoise_inputs
    from .models import PreviewKind
    cache = LibraryPictureCache(root)
    metadata = develop_cpu(root, path, document, edge, cancelled, progress=progress)
    cache.accept_transient(metadata)
    service = LivePictures(root, None)
    service.cache = cache
    service.document = lambda _: document
    frame = service.frame(service.describe(path, metadata))
    adjustments = frame.adjustments
    def render(kind):
        check_cancelled(cancelled)
        source, reference, source_filter = delivery_denoise_inputs(frame, kind, adjustments)
        image = apply_adjustments(source, adjustments, kind,
            sdr_reference_image=reference, include_grain=True,
            include_output_highlight_compression=False,
            local_adjustments=adjustments.enabled_locals(frame.local_adjustments), color_context=frame.color_context,
            source_filter=source_filter)
        check_cancelled(cancelled)
        return (apply_hdr_output_highlight_compression(image, adjustments, color_context=frame.color_context)
            if kind == PreviewKind.HDR else apply_sdr_output_highlight_compression(image, adjustments))
    body = encode(render(PreviewKind.HDR), render(PreviewKind.SDR), frame.hdr_reference_white_nits)
    check_cancelled(cancelled)
    return {"url":"data:image/jpeg;base64," + base64.b64encode(body).decode(),
        "repair_fallback_reason": metadata.get("repair_fallback_reason"),
        "denoise_notice": library_denoise_notice(document)}
