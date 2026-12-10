"""GPU noise-measurement transport. No finishing grade enters the identity.

The browser measures bounded source windows on its own GPU, so Grade and a
running delivery never wait for another turn on the hidden delivery renderer.
"""
from .export_timing import timed as _timed_stage
import asyncio
from collections import OrderedDict
from concurrent.futures import Future
from contextlib import aclosing
from dataclasses import asdict, dataclass
from hashlib import sha256
import json
import struct
from threading import Event, RLock, Timer
from pathlib import Path
from tempfile import NamedTemporaryFile
from time import perf_counter
from uuid import uuid4

import numpy as np
from anyio import CancelScope
from fastapi import APIRouter, HTTPException, Query, Body, Request
from fastapi.responses import Response, StreamingResponse
from starlette.concurrency import run_in_threadpool
from .models import DenoiseLiveControls, PreviewKind
from .library_diagnostics import log
from .denoise_adaptive import (
    AdaptiveNoiseModel, CALIBRATION_RULES, MEASUREMENT_VERSION, _sample_tiles,
    apply_pre_tca_noise_floor,
)

VERSION = MEASUREMENT_VERSION
_models = OrderedDict()
_model_flights = {}
_MODEL_LIMIT = 512
_lock = RLock()


class _HighIsoResponse(StreamingResponse):
    async def stream_response(self, send):
        # Close the fit owner even if sending a Bayer band disconnects.
        async with aclosing(self.body_iterator):
            await super().stream_response(send)


@dataclass
class _GrainPreparation:
    signature: tuple
    fit_signature: tuple
    authored_sdr: bool
    token: str
    fit: tuple[tuple[float, float], ...] | None
    corrections: object | None

    def close(self):
        if self.corrections is not None:
            self.corrections.close()


def _uses_authored_sdr(frame, kind):
    return (
        kind == PreviewKind.SDR
        and frame.sdr_reference_image is not None
        and frame.adjustments.sdr.use_authored_base
    )


def lens_noise_floor(metadata):
    """Optional source evidence, absent on older or non-TCA scenes."""
    if not metadata:
        return None
    try:
        return AdaptiveNoiseModel.from_dict(metadata["lens_correction"]["pre_tca_noise_model"])
    except (KeyError, TypeError, ValueError, OverflowError):
        return None


def scene_noise_floor(frame=None, *, metadata=None, authored=False, edge=None):
    if authored:
        return None
    if frame is not None:
        owner = getattr(frame, "delivery_owner", frame)
        metadata = getattr(owner, "metadata", {})
    floor = lens_noise_floor(metadata)
    if floor is None:
        return None
    if frame is not None:
        native_edge = max(owner.image.shape[:2])
        edge = min(edge or native_edge, max(frame.image.shape[:2]))
    else:
        native_edge = max(metadata.get("scene_width", 0), metadata.get("scene_height", 0))
        if native_edge:
            edge = min(edge or native_edge, native_edge)
    native_edge = metadata.get("pre_tca_native_edge", native_edge)
    return preview_noise_floor(floor, edge, native_edge)


def preview_noise_floor(floor, edge, native_edge):
    # A reduced scene averages native pixels. A native-pixel sigma on a small
    # Fit proxy would treat real texture as noise. Scale sigma by the linear
    # sample ratio (variance by the area ratio); keep the luminance curve.
    if floor is None or edge is None or not native_edge or edge >= native_edge:
        return floor
    from dataclasses import replace

    ratio = edge / native_edge
    return replace(floor, band_sigmas=tuple(tuple(sigma * ratio for sigma in row) for row in floor.band_sigmas))


def with_noise_floor(model, floor):
    return apply_pre_tca_noise_floor(model, floor) if floor is not None else model


def _measurement_key(identity, floor):
    if floor is not None:
        # Only sources carrying a TCA floor leave their former cache identity.
        identity["pre_tca_noise_model"] = floor.as_dict()
    return sha256(json.dumps(identity, sort_keys=True).encode()).hexdigest()


def source_identity(frame):
    explicit = getattr(frame, "denoise_source_identity", None)
    if explicit is not None:
        return explicit
    owner = getattr(frame, "delivery_owner", None)
    if owner is not None and owner is not frame:
        parent = source_identity(owner)
        if frame.image is owner.image:
            return parent
        return {"parent": parent, "proof_size": list(frame.image.shape[:2])}
    render_cache = getattr(frame, "render_cache", None)
    if render_cache is None:
        # Lightweight callers have neither a source identity nor an epoch.
        # A session label alone must not let different arrays share a model.
        image = np.ascontiguousarray(frame.image)
        return {"pixels": sha256(image.view(np.uint8)).hexdigest(), "shape": list(image.shape)}
    epoch = getattr(render_cache, "source_epoch", 0)
    identity = getattr(render_cache, "source_identity", None)
    if identity is not None:
        return {"identity":asdict(identity),"epoch":epoch}
    return {"session": getattr(frame, "session_id", str(id(frame.image))), "epoch": epoch}


def _context(store, session_id, kind, long_edge, edit_revision, geometry_signature):
    from .library_live import metadata, session
    meta = metadata(session_id) if session_id.startswith("live-") else None
    if session_id.startswith("live-") and meta is None:
        raise HTTPException(404, "Stored Library scene is unavailable.")
    frame = None
    if meta:
        geometry = meta["adjustments"].get("shared", {}).get("geometry", {})
        revision = 0
        authored = kind == PreviewKind.SDR and meta.get("has_reference", False) and meta["adjustments"].get("sdr", {}).get("use_authored_base", True)
        native = long_edge >= max(meta["scene_width"], meta["scene_height"]) and not authored
        source = {"scene": meta["source_key"]}
        if native and "native_exr_interpretation" in meta:
            source["measurement_pixels"] = "native-exr-float32-v1"
        elif native and "reduced_tiff_interpretation" in meta:
            source["measurement_pixels"] = "reduced-tiff-float32-v1"
        path = meta.get("path")
        usage = "Library"
    else:
        try:
            from .gpu_delivery import session as delivery_session
            frame = delivery_session(session_id) or store.get(session_id)
        except KeyError as exc:
            raise HTTPException(404, str(exc)) from exc
        geometry = frame.adjustments.shared.geometry.model_dump(mode="json")
        revision = frame.edit_revision
        authored = _uses_authored_sdr(frame, kind)
        native = long_edge >= max(frame.image.shape[:2]) and not authored
        source = source_identity(frame)
        path = str(getattr(frame, "source_path", ""))
        usage = "export/Proof" if session_id.startswith("delivery-") else "Grade"
    if edit_revision is not None and edit_revision != revision:
        raise HTTPException(409, "Stale Denoise revision dropped.")
    if geometry_signature is not None:
        try:
            requested = json.loads(geometry_signature)
        except ValueError as exc:
            raise HTTPException(400, "Invalid geometry signature.") from exc
        if requested != geometry:
            raise HTTPException(409, "Stale geometry Denoise request dropped.")
    identity = {"version": VERSION, "source": source,
        "pixels": "authored-sdr" if authored else "scene", "size": "native" if native else long_edge,
        "geometry": None if native else geometry}
    floor = scene_noise_floor(frame, metadata=meta, authored=authored, edge=long_edge)
    if frame is not None:
        # Unmarked legacy entries may have come from either estimator.
        identity["estimator"] = "webgpu"
    return _measurement_key(identity, floor), frame, meta, dict(path=path, usage=usage, rendition=kind.value,
                                                               edge=long_edge), floor


def _browser_cpu_fallback_key(key):
    return sha256(f"browser-cpu-fallback:{key}".encode()).hexdigest()


def _cache():
    from .config import APP_DATA_DIR
    from .library_cache import LibraryCache
    return LibraryCache(APP_DATA_DIR)


def _file(cache, key):
    return cache.directory("library-pictures") / (key + ".denoise.json")


def _remember(key, value):
    _models[key] = value
    _models.move_to_end(key)
    while len(_models) > _MODEL_LIMIT:
        _models.popitem(last=False)


def _get_in_memory(key):
    value = _models.get(key)
    if value is not None:
        _models.move_to_end(key)
    return value


def measured_model(key, measure, *, observe=None, persistent=False):
    """Share one CPU fit per measurement identity, including concurrent requests."""
    with _lock:
        cached = _get(key) if persistent else _get_in_memory(key)
        pending = _model_flights.get(key)
        owner = cached is None and pending is None
        if owner:
            pending = _model_flights[key] = Future()
    if cached is not None:
        if observe is not None:
            observe("model_cache_hit")
        return cached
    if not owner:
        if observe is not None:
            observe("model_in_flight")
        return pending.result()
    try:
        if observe is not None:
            observe("model_cache_miss")
        value = measure()
        if persistent:
            _put(key, value)
        else:
            with _lock:
                _remember(key, value)
        pending.set_result(value)
        return value
    except BaseException as error:
        pending.set_exception(error)
        raise
    finally:
        with _lock:
            del _model_flights[key]


def proxy_model(key, measure):
    # Keep the full-source, proxy and authored source semantics of this route.
    return measured_model(("proxy-request", VERSION, *key), measure)


def _get(key):
    with _lock:
        value = _get_in_memory(key)
        if value is None:
            try:
                cache = _cache()
                if cache.preferences()["enabled"]:
                    candidate = json.loads(_file(cache,key).read_text(encoding="utf-8"))
                    _validate(candidate["model"])
                    value = candidate
                    _remember(key, value)
            except (OSError, ValueError, KeyError, HTTPException):
                pass
        return value


def _put(key, model):
    with _lock:
        _remember(key, model)
    cache = _cache()
    if not cache.preferences()["enabled"]:
        return
    temporary = None
    try:
        cache.prepare()
        target = _file(cache,key)
        target.parent.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(dir=target.parent,suffix=".tmp",delete=False) as handle:
            temporary = Path(handle.name)
            handle.write(json.dumps(model,allow_nan=False).encode("utf-8"))
        temporary.replace(target)
        cache.record(target)
    except (OSError, ValueError) as error:
        log("denoise_measurement_store_failed", reason=str(error))
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def _validate(model):
    try:
        return AdaptiveNoiseModel.from_dict(model)
    except (ValueError, TypeError, KeyError, OverflowError) as exc:
        raise HTTPException(400, "Invalid GPU noise model.") from exc


@_timed_stage("denoise")
def cpu_delivery_model(frame, *, authored_image=None, geometry=None):
    """Retain the CPU estimate for CPU delivery, independently of Grade/GPU."""
    from .denoise_adaptive import estimate_adaptive_model, measurement_usage
    started = perf_counter()
    image = frame.image if authored_image is None else authored_image
    if authored_image is None:
        identity = {"version": VERSION, "source": source_identity(frame),
            "pixels": "scene", "size": "native", "geometry": None}
    else:
        native_edge = max(frame.image.shape[:2])
        geometry = (geometry if geometry is not None else frame.adjustments.shared.geometry).model_dump(mode="json")
        identity = {"version": VERSION, "source": source_identity(frame),
            "pixels": "authored-sdr", "size": max(256, native_edge), "geometry": geometry}
    identity["estimator"] = "cpu-delivery"
    floor = scene_noise_floor(frame, authored=authored_image is not None)
    key = _measurement_key(identity, floor)
    reused = True

    def measure():
        nonlocal reused
        reused = False
        with measurement_usage("export/Proof"):
            model = with_noise_floor(estimate_adaptive_model(image), floor)
        height, width = image.shape[:2]
        return {"model": model.as_dict(), "measurement": {
            "width": width, "height": height, "measured_pixels": min(width*height,4*1024*1024)}}

    cached = measured_model(key, measure, persistent=True)
    if reused:
        log("denoise_measurement", usage="export/Proof", route="reused", measurement_key=key,
            duration_ms=(perf_counter()-started)*1000, **cached["measurement"])
    return AdaptiveNoiseModel.from_dict(cached["model"])


def _pack_measurement_source(key, height, width, read):
    # At most 1 MP of original samples, without resizing/noise smoothing.
    # Small pictures use every pixel; larger ones use an even 4x4 grid.
    rectangles = _sample_tiles(height, width, grid=4)
    packed=[]; descriptions=[]
    for y0,x0,y1,x1 in rectangles:
        rgb=np.asarray(read(y0,x0,y1,x1),dtype=np.float32)
        rgba=np.ones((*rgb.shape[:2],4),dtype="<f4");rgba[...,:3]=rgb[...,:3]
        packed.append(rgba.tobytes())
        descriptions.append({"edges":[y0==0,y1==height,x0==0,x1==width]})
    description={"key":key,"width":rectangles[0][3]-rectangles[0][1],"height":rectangles[0][2]-rectangles[0][0],
        "windows":descriptions,"source_width":width,"source_height":height,"version":VERSION,
        "calibration":CALIBRATION_RULES}
    header=json.dumps(description).encode();header+=b" "*((-len(header))%4)
    return Response(struct.pack("<I",len(header))+header+b"".join(packed),media_type="application/octet-stream")


def create_router(store):
    from .instrument_work import InstrumentWork
    from .render_cache import StaleRender

    router = APIRouter()
    work = InstrumentWork(background=False)
    library_draws = {}
    micro_work = InstrumentWork(background=False)
    high_iso_work = InstrumentWork(capacity=1, background=False)
    high_iso_fits = asyncio.Semaphore(1)

    @router.get("/api/session/{session_id}/denoise-micro")
    async def prepare_micro(request: Request, session_id: str):
        from .denoise_adaptive import measurement_usage
        from .denoise_micro_grain import MicroGrainUnavailable, prepare_source
        from .library_gpu_raw import NotEligible, _lens_grid, frame as pack_frame

        def build(current):
            frame = store.get(session_id)
            with measurement_usage("Grade Micro Grain Bayer source"):
                source = prepare_source(frame, cancelled=lambda: not current())
            height, width = source.shape
            header = {"width": width, "height": height, "gain": float(source.gain), "model": source.model.as_dict()}
            if frame.metadata.get("lens_correction", {}).get("applied"):
                # Micro RGB is already oriented. Evaluate Lensfun in that
                # native picture's coordinates, not in the preview's size.
                grid = _lens_grid(frame.metadata.get("raw_exif", {}), width, height, 0, frame.raw_import_settings.lens)
                if grid is not None:
                    header["lens"], values = grid
                    return pack_frame(header, values)
            return pack_frame(header)

        try:
            body = await micro_work.run(session_id, request, build)
            return Response(body, media_type="application/octet-stream")
        except KeyError as error:
            raise HTTPException(404, str(error)) from error
        except (StaleRender, InterruptedError) as error:
            raise HTTPException(409, str(error)) from error
        except MicroGrainUnavailable as error:
            raise HTTPException(422, str(error)) from error
        except NotEligible as error:
            raise HTTPException(422, f"Micro Grain lens correction could not use the GPU: {error}") from error

    @router.post("/api/session/{session_id}/denoise-micro/region")
    async def micro_region(request: Request, session_id: str, controls: DenoiseLiveControls,
                           x: int, y: int, width: int, height: int, revision: int, retain: bool = True):
        from .denoise_micro_grain import MicroGrainControls, MicroGrainUnavailable, prepare_source

        if min(x, y) < 0 or min(width, height) < 1 or width * height > 4 * 1024 * 1024:
            raise HTTPException(400, "Invalid Micro Grain region size.")

        def build(current):
            frame = store.get(session_id)
            if frame.edit_revision != revision:
                raise StaleRender("A newer edit replaced Micro Grain.")
            source = prepare_source(frame, cancelled=lambda: not current())
            right, bottom = x+width, y+height
            if bottom > source.shape[0] or right > source.shape[1]:
                raise HTTPException(400, "Micro Grain region exceeds the Bayer source.")
            with _lock:
                return source.gpu_region((x, y, right, bottom), MicroGrainControls.from_settings(controls), retain=retain)

        try:
            body = await micro_work.run(session_id, request, build)
            return Response(body, media_type="application/octet-stream")
        except KeyError as error:
            raise HTTPException(404, str(error)) from error
        except (StaleRender, InterruptedError) as error:
            raise HTTPException(409, str(error)) from error
        except MicroGrainUnavailable as error:
            raise HTTPException(422, str(error)) from error

    @router.get("/api/session/{session_id}/denoise-high-iso")
    async def prepare_high_iso(request: Request, session_id: str):
        from .denoise_high_iso import HighIsoBayerSource, current_raw_file
        from .denoise_micro_grain import MicroGrainUnavailable, unavailable_reason
        from .finishing import geometry_is_identity
        from .import_defaults import RAW_CALIBRATION_EV
        from .library_gpu_raw import NotEligible, _lens_grid, frame as pack_frame

        def build(current):
            session = store.get(session_id)
            epoch = session.render_cache.source_epoch
            settings = session.raw_import_settings
            if reason := unavailable_reason(session, check_source=False):
                raise MicroGrainUnavailable(reason.replace("Micro Grain", "High ISO"))
            if not geometry_is_identity(session.adjustments.shared.geometry):
                raise MicroGrainUnavailable("High ISO is unavailable with a crop or geometry adjustment.")
            path, _ = current_raw_file(session)
            source = HighIsoBayerSource(path, settings, cancelled=lambda: not current(),
                                        raw_exif=session.metadata.get("raw_exif"), defer_rows=True)
            if store.get(session_id) is not session or session.render_cache.source_epoch != epoch:
                raise StaleRender("A newer edit replaced High ISO preparation.")
            current_raw_file(session)
            packed_width, packed_height = source.frame
            width, height = 2 * packed_width, 2 * packed_height
            if source.flip in (5, 6):
                width, height = height, width
            recorded_ev = session.metadata.get("raw_start_brightness", {}).get("recorded_brightness_ev", 0.)
            header = {"width": width, "height": height, "frame": source.frame, "flip": source.flip,
                      "calibration": source.sensor_calibration, "hasRows": source.has_rows,
                      "gain": float(2 ** (RAW_CALIBRATION_EV + recorded_ev)),
                      "cpuMs": {"decode": source.decode_ms}}
            values = b""
            if session.metadata.get("lens_correction", {}).get("applied"):
                grid = _lens_grid(session.metadata.get("raw_exif", {}), width, height, 0, settings.lens)
                if grid is not None:
                    header["lens"], values = grid
            current_raw_file(session)
            return source, pack_frame(header, values), session

        async def stream(source, prefix, session):
            stopped = Event()
            cancelled = stopped.is_set

            async def fit(work):
                async with high_iso_fits:
                    if cancelled():
                        raise InterruptedError("Superseded High ISO source.")
                    return await run_in_threadpool(work, cancelled)

            rows = asyncio.create_task(fit(source.finish_rows)) if source.has_rows else None
            try:
                yield prefix
                bands = source.packed_bands()
                while (band := await run_in_threadpool(next, bands, None)) is not None:
                    yield band
                # Bayer upload doesn't need the untreated row offsets. The
                # search does, so deliver that table before the late scene fit.
                if rows is not None:
                    offsets = (await asyncio.shield(rows))[:source.frame[1]]
                    yield offsets.astype("<f4", copy=False).tobytes() + struct.pack("<d", source.row_fit_ms)
                model = await fit(source.fit_scene)
                current_raw_file(session)
                yield pack_frame({"model": model, "modelMs": source.model_fit_ms})
            except (InterruptedError, MicroGrainUnavailable):
                # No footer means the renderer must discard the preparation.
                return
            finally:
                stopped.set()
                if rows is not None:
                    # Never release the worker's scratch slot while it still
                    # holds the original sensor.
                    with CancelScope(shield=True):
                        await asyncio.gather(rows, return_exceptions=True)

        try:
            prepared = await high_iso_work.run(session_id, request, build)
            return _HighIsoResponse(stream(*prepared), media_type="application/octet-stream")
        except KeyError as error:
            raise HTTPException(404, str(error)) from error
        except (StaleRender, InterruptedError) as error:
            raise HTTPException(409, str(error)) from error
        except (MicroGrainUnavailable, NotEligible) as error:
            raise HTTPException(422, str(error)) from error

    from .denoise_high_iso_cache import mount as mount_high_iso_fit_cache
    mount_high_iso_fit_cache(router, store, _cache)

    @router.get("/api/session/{session_id}/denoise-high-iso/lens")
    def high_iso_lens(session_id: str):
        from .denoise_high_iso import current_raw_file
        from .denoise_micro_grain import MicroSourceUnavailable
        from .library_gpu_raw import NotEligible, _lens_grid, frame as pack_frame

        try:
            session = store.get(session_id)
            current_raw_file(session)
            height, width = session.image.shape[:2]
            header = {"width": width, "height": height}
            if session.metadata.get("lens_correction", {}).get("applied"):
                grid = _lens_grid(session.metadata.get("raw_exif", {}), width, height, 0, session.raw_import_settings.lens)
                if grid is not None:
                    header["lens"], values = grid
                    return Response(pack_frame(header, values), media_type="application/octet-stream")
            return Response(pack_frame(header), media_type="application/octet-stream")
        except KeyError as error:
            raise HTTPException(404, str(error)) from error
        except (MicroSourceUnavailable, NotEligible) as error:
            raise HTTPException(422, str(error)) from error

    def release_draw(key, owner=None):
        with _lock:
            held = library_draws.get(key)
            if held is None or (owner is not None and held[1] is not owner):
                return
            preparation, timer = library_draws.pop(key)
            timer.cancel()
        preparation.close()

    def hold_draw(key, preparation):
        timer = Timer(30, lambda: release_draw(key, timer))
        timer.daemon = True
        with _lock:
            previous = library_draws.get(key)
            if previous is not None:
                previous[1].cancel()
            library_draws[key] = preparation, timer
        timer.start()

    @router.post("/api/session/{session_id}/denoise-grain/{kind}")
    async def prepare_grain(request: Request, session_id: str, kind: PreviewKind, controls: DenoiseLiveControls,
                      long_edge: int = Query(ge=256, le=16384), edit_revision: int | None = None,
                      geometry_signature: str | None = None, refresh: int = 0):
        draw_key = None
        action = request.headers.get("x-hdr-action-id") or uuid4().hex

        def build(current):
            nonlocal draw_key
            preparation = _prepare_grain(session_id, kind, controls, long_edge, edit_revision,
                                         geometry_signature, refresh, current, action)
            if session_id.startswith("live-") and preparation.corrections is not None:
                draw_key = session_id, kind, preparation.token
                hold_draw(draw_key, preparation)
            corrections = preparation.corrections
            return {"fit": preparation.fit, "token": preparation.token if corrections else None,
                    "width": corrections.width if corrections else None, "height": corrections.height if corrections else None}

        try:
            return await work.run((session_id, kind), request, build)
        except (StaleRender, InterruptedError) as error:
            release_draw(draw_key)
            log("denoise_grain_prepare_cancelled", area="denoise", route="cpu", reason="preparation_replaced",
                action=action)
            raise HTTPException(409, str(error)) from error
        except BaseException:
            release_draw(draw_key)
            raise

    def _prepare_grain(session_id, kind, controls, long_edge, edit_revision, geometry_signature, refresh,
                       current, action):
        from .denoise_adaptive import AdaptiveControls
        from .denoise_grain import GrainPreparation, fit_grain
        from .library_live import native_exr_denoise_windows, session as library_session

        started = perf_counter()
        _, frame, meta, _, _ = _context(store, session_id, kind, long_edge, edit_revision, geometry_signature)
        frame = frame if frame is not None else library_session(session_id)
        if frame is None:
            raise HTTPException(404, "The Denoise source is unavailable.")
        authored_sdr = _uses_authored_sdr(frame, kind)
        image = frame.sdr_reference_image if authored_sdr else frame.image
        native_edge = max(256, *image.shape[:2])
        key, _, _, fields, floor = _context(store, session_id, kind, native_edge, edit_revision, geometry_signature)
        fields.update(action=action, photo={"identity": key, "path": fields["path"]})
        cached_model = _get(key)
        cache = frame.render_cache
        epoch = cache.source_epoch
        geometry = frame.adjustments.shared.geometry

        def grade_source_current():
            if cache.source_epoch != epoch or frame.adjustments.shared.geometry != geometry:
                return False
            if _uses_authored_sdr(frame, kind) != authored_sdr:
                return False
            if session_id.startswith("delivery-"):
                from .gpu_delivery import session as delivery_session
                return delivery_session(session_id) is frame
            return store.current() is frame

        # A Library draw owns its scratch through release_draw or the expiry
        # timer. Once its tiles finish it need not retain the decoded frame.
        source_current = (lambda: True) if meta is not None else grade_source_current

        def is_current():
            return current() and source_current()

        options = controls.model_dump(exclude={"color_splotches", "micro_luminance", "micro_color", "micro_detail"})
        if controls.method == "clean_grain":
            options.pop("grain_evenness")
        if not (controls.method == "clean_grain" and controls.clean_fringes and controls.stronger_fringe_repair):
            options.pop("stronger_fringe_repair")
        if not (controls.method == "clean_grain" and controls.clean_splotches and controls.stronger_mottle_removal):
            options.pop("stronger_mottle_removal")
        model_signature = json.dumps(cached_model["model"], sort_keys=True) if cached_model else None
        base_signature = (key, epoch, geometry.model_dump_json(), refresh, model_signature)
        signature = (*base_signature, tuple(options.items()))
        fit_signature = (*base_signature, tuple((k, v) for k, v in options.items()
                                               if k not in {"method", "grain_evenness", "clean_splotches", "clean_fringes", "stronger_fringe_repair", "stronger_mottle_removal", "protect_color_edges", "splotch_size"}))
        with cache.grain_preparation_lock:
            if not is_current():
                raise InterruptedError("A newer edit replaced the Denoise preparation.")
            previous = cache.grain_preparation_for(kind)
            matching = cache.matching_grain_preparation(signature)
            if matching is not None and (matching.corrections is None or matching.corrections.usable):
                if not cache.retain_grain_preparation(kind, matching, epoch):
                    raise HTTPException(409, "A newer edit replaced the Denoise preparation.")
                return matching
            request = (kind, native_edge, frame.adjustments)
            direct = cache.native_source_stream(*request)
            if direct is not None:
                pixels = direct[0]
                height, width = pixels.shape[:2]
                read = lambda y, x, b, r: pixels[y:b, x:r]
            else:
                windows = cache.geometry_source_windows(*request, is_current=is_current, native=True)
                height, width, read = windows
            if cached_model is None:
                from .denoise_adaptive import estimate_adaptive_model_from_windows
                model_windows = native_exr_denoise_windows(meta) if meta is not None and not authored_sdr else None
                model = cache.cpu_denoise_model(
                    epoch=epoch, authored=authored_sdr, geometry=geometry, size=(height, width),
                    processing_size=("native", native_edge),
                    measure=lambda: estimate_adaptive_model_from_windows(*(model_windows or (height, width, read))),
                    usage=fields["usage"], log_fields=fields, floor=floor,
                )
            else:
                model = AdaptiveNoiseModel.from_dict(cached_model["model"])
            settings = AdaptiveControls(**controls.model_dump())
            tile_log_fields = {**fields, "method": settings.method}
            fit = None
            fit_started = perf_counter()
            if (settings.method == "clean_grain" or settings.grain_evenness) and settings.amount and settings.luminance:
                if previous is not None and previous.fit_signature == fit_signature and previous.fit is not None:
                    fit = previous.fit
                else:
                    if not is_current():
                        raise InterruptedError("A newer edit replaced the Denoise preparation.")
                    fit = fit_grain(height, width, read, model, settings, is_current)
            if not is_current():
                raise InterruptedError("A newer edit replaced the Denoise preparation.")
            fitted = perf_counter()
            corrections = None
            try:
                cache.discard_grain_preparation(kind)
                if settings.amount and (settings.luminance or settings.color_noise):
                    source_path = (fields["path"] or "") if fields["usage"] == "Grade" else None
                    corrections = GrainPreparation(height, width, read, model, settings, fit,
                                                   source_current, _cache(), source_path=source_path,
                                                   log_fields=tile_log_fields)
            except InterruptedError:
                raise
            except OSError as error:
                log("denoise_grain_scratch_refused", **fields, area="denoise", route="refused",
                    reason="scratch_unavailable", requested_bytes=width * height * 16)
                raise HTTPException(507, str(error)) from error
            if not current() or not source_current():
                if corrections is not None:
                    corrections.close()
                raise InterruptedError("A newer edit replaced the Denoise preparation.")
            preparation = _GrainPreparation(signature, fit_signature, authored_sdr,
                                            uuid4().hex, fit, corrections)
            if meta is None:
                if not cache.retain_grain_preparation(kind, preparation, epoch):
                    preparation.close()
                    raise HTTPException(409, "A newer edit replaced the Denoise preparation.")
                if not current() or not source_current():
                    cache.discard_grain_preparation(kind, expected=preparation)
                    raise InterruptedError("A newer edit replaced the Denoise preparation.")
        finished = perf_counter()
        log("denoise_grain_prepared", **fields, area="denoise", route="cpu",
            method=settings.method, width=width, height=height,
            duration_ms=(finished-started)*1000, fit_ms=(fitted-fit_started)*1000,
            scratch_setup_ms=(finished-fitted)*1000,
            disk_bytes=width * height * 16 if corrections else 0)
        return preparation

    @router.get("/api/session/{session_id}/denoise-grain/{kind}/{token}")
    def grain_region(session_id: str, kind: PreviewKind, token: str, x: int, y: int,
                     width: int, height: int, frame_width: int = Query(gt=0, le=32768),
                     frame_height: int = Query(gt=0, le=32768), warm_only: bool = False):
        if min(width, height) < 1 or (not warm_only and width * height > 1024 * 1024):
            raise HTTPException(400, "Invalid Clean Grain region size.")
        if session_id.startswith("live-"):
            draw_key = session_id, kind, token
            with _lock:
                held = library_draws.get(draw_key)
                preparation = held[0] if held is not None else None
                if preparation is not None:
                    hold_draw(draw_key, preparation)
        else:
            _, frame, _, _, _ = _context(store, session_id, kind, 1600, None, None)
            preparation = frame.render_cache.grain_preparation_for(kind)
            if preparation is not None and preparation.authored_sdr != _uses_authored_sdr(frame, kind):
                preparation = None
        if preparation is None or preparation.token != token or preparation.corrections is None:
            raise HTTPException(409, "The Clean Grain preparation was replaced.")
        try:
            body = preparation.corrections.region(y, x, height, width, frame_height, frame_width,
                                                 warm_only=warm_only)
        except ValueError as error:
            raise HTTPException(400, str(error)) from error
        except InterruptedError as error:
            raise HTTPException(409, str(error)) from error
        except OSError as error:
            raise HTTPException(507, str(error)) from error
        return Response(status_code=204) if warm_only else Response(body, media_type="application/octet-stream")

    @router.delete("/api/session/{session_id}/denoise-grain/{kind}/{token}", status_code=204)
    def release_grain(session_id: str, kind: PreviewKind, token: str):
        release_draw((session_id, kind, token))
        return Response(status_code=204)

    @router.get("/api/session/{session_id}/denoise-measurement/{kind}")
    def measurement(session_id: str, kind: PreviewKind,
                    long_edge: int = Query(default=1600, ge=256, le=16384),
                    edit_revision: int | None = None, geometry_signature: str | None = None,
                    source: bool = False):
        started = perf_counter()
        key, frame, meta, fields, _ = _context(store, session_id, kind, long_edge, edit_revision, geometry_signature)
        cached = _get(key)
        if cached is None and fields["usage"] == "Grade":
            # Grade can still reuse its fallback; GPU delivery needs a GPU fit.
            cached = _get(_browser_cpu_fallback_key(key))
        if cached is not None:
            log("denoise_measurement", **fields, route="reused", measurement_key=key,
                duration_ms=(perf_counter()-started)*1000, **cached["measurement"])
            return cached["model"]
        if not source:
            return Response(status_code=204,headers={"X-Denoise-Measurement-Key":key})
        native = None
        precision_windows = None
        if frame is None:
            authored = kind == PreviewKind.SDR and meta.get("has_reference", False) and meta["adjustments"].get("sdr", {}).get("use_authored_base", True)
            if not authored and long_edge >= max(meta["scene_width"],meta["scene_height"]):
                from .library_live import native_denoise_pixels, native_exr_denoise_windows, reduced_tiff_denoise_pixels
                if "reduced_tiff_interpretation" in meta:
                    with reduced_tiff_denoise_pixels(meta) as pixels:
                        if pixels is not None:
                            height, width = pixels.shape[:2]
                            return _pack_measurement_source(key, height, width, lambda y0,x0,y1,x1: pixels[y0:y1,x0:x1,:3])
                    # On memory refusal retain the old model without publishing
                    # the half-based measurement under the float32 identity.
                    from .denoise_adaptive import estimate_adaptive_model
                    from .cpu_budget import logical_cpus
                    log("picture_denoise_model", path=meta["path"], route="library-tiff-half-memory-fallback")
                    return estimate_adaptive_model(native_denoise_pixels(session_id), workers=logical_cpus()).as_dict()
                precision_windows = native_exr_denoise_windows(meta)
                if precision_windows is None:
                    native = (native_denoise_pixels(session_id), 0)
            else:
                from .library_live import session
                frame = session(session_id)
        if frame is not None:
            request = (kind, long_edge, frame.adjustments)
            native = frame.render_cache.native_denoise_source(*request)
        if precision_windows is not None:
            height, width, read = precision_windows
        elif native is not None:
            image = native[0]
            height, width = image.shape[:2]
            read = lambda y0,x0,y1,x1: image[y0:y1,x0:x1,:3]
        else:
            windows = frame.render_cache.geometry_source_windows(*request)
            if windows is not None:
                height, width, read = windows
            else:
                image, _, _ = frame.render_cache.geometry_source_proxy(*request)
                height, width = image.shape[:2]
                read = lambda y0,x0,y1,x1: image[y0:y1,x0:x1,:3]
        return _pack_measurement_source(key, height, width, read)

    @router.post("/api/session/{session_id}/denoise-measurement/{kind}")
    def accept(session_id: str, kind: PreviewKind, value: dict = Body(...),
               long_edge: int = Query(default=1600,ge=256,le=16384),
               edit_revision: int | None = None, geometry_signature: str | None = None):
        key, _, _, fields, floor = _context(store, session_id, kind, long_edge, edit_revision, geometry_signature)
        if value.get("key") != key or value.get("version") != VERSION:
            raise HTTPException(409,"Stale GPU Denoise measurement dropped.")
        model = _validate(value.get("model", {}))
        try:
            model = with_noise_floor(model, floor).as_dict()
        except (ValueError, ArithmeticError) as exc:
            raise HTTPException(400, "Invalid GPU noise model.") from exc
        measurement={name:int(value[name]) for name in ("width","height","measured_pixels")}
        if min(measurement.values())<1 or measurement["measured_pixels"]>4*1024*1024:
            raise HTTPException(400,"Invalid measurement size.")
        cpu_fallback = value.get("route") == "CPU fallback"
        if cpu_fallback and fields["usage"] != "Library":
            key = _browser_cpu_fallback_key(key)
        _put(key,{"model":model,"measurement":measurement})
        log("denoise_measurement",**fields,route="CPU fallback" if cpu_fallback else "GPU",measurement_key=key,**measurement,
            duration_ms=value.get("duration_ms"),gpu_ms=value.get("gpu_ms"),reason=value.get("reason"))
        return model

    return router
