from __future__ import annotations

import atexit
import asyncio
from contextlib import ExitStack, asynccontextmanager, contextmanager
from dataclasses import dataclass
from threading import Condition, Event, Lock, Timer
import base64
import binascii
import json
import os
import secrets
import struct
import time
from time import perf_counter
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Callable, Iterator, Literal

import uvicorn
import numpy as np
from fastapi import Body, FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.background import BackgroundTasks
from starlette.datastructures import MutableHeaders
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, ValidationError

from . import denoise_adaptive, denoise_quality
from .capabilities import probe_capabilities
from .config import APP_NAME, APP_VERSION, DEFAULT_HOST, DEFAULT_PORT, DOCS_DIR, EXPORTS_DIR, FRONTEND_DIR, SAMPLES_DIR
from .desktop_security import DesktopPathGrants, secret_matches
from .exporters import ExportOverwriteRequired, build_export_backends, denoise_settings_for_export
from .export_presets import SUFFIXES as _EXPORT_SUFFIXES
from .film_stock import (
    available_film_stocks, film_stock_path, read_film_stock_payload, controlled_stock_payload, stock_print_curves,
)
from .folder_picker import pick_directory
from .loader import LoaderError
from .media_browser import MediaBrowserError, MediaBrowserInterpretationRequired, MediaBrowserStore
from .library_worker import LibraryWorker
from .library_api import create_library_router
from .import_jobs import ImportJobManager
from .import_opening import add_opening_routes
from .local_adjustments import has_hue_mask, spatial_mask_signature
from .hsl_sampling import HSLSampleRequest, sample_stage
from .mask_softness import SOFT_ESTIMATE_LIMIT, bitmap_frame_rect, gpu_bitmap_soft_verdict, soft_mask_verdict
from .raw_import import list_lens_profiles
from .models import (
    DirectoryPickRequest,
    DirectoryPickResponse,
    DesktopPathGrantRequest,
    DesktopPathGrantResponse,
    GeometryAdjustments,
    DesktopProjectOpenRequest,
    DesktopProjectSaveRequest,
    DesktopSessionOpenRequest,
    EditCommandBatch,
    EditDocument,
    EditStateResponse,
    ExportSettings,
    ExportResponse,
    ExportTargetIdentity,
    FavoritePathRequest,
    GeometryMapRequest,
    GeometryMapResponse,
    MAX_MASK_TILE_BATCH_BYTES,
    PerspectiveSolveRequest,
    PerspectiveSolveResponse,
    ImportJobRequest,
    RawApplyReuseRequest,
    LocalLuminanceSampleRequest,
    LocalLuminanceSampleResponse,
    LocalMaskPreviewRequest,
    LocalMaskBitmapVerdictRequest,
    LocalMaskTileBatchRequest,
    MaskExpression,
    PreviewKind,
    PreviewRequest,
    ProofArtifactRequest,
    ProofArtifactResponse,
    ProofMatrixRequest,
    ProofMatrixResponse,
    ProofReconstructionRequest,
    ProofReconstructionResponse,
    ProjectOpenRequest,
    ProjectResponse,
    ProjectSaveRequest,
    ScopeMode,
    ScopeMaxNits,
    SdrMatchActionRequest,
    SessionSummary,
    SourceInterpretationOverride,
)
from .instrument_work import InstrumentWork

from .overlay import encode_processed_overlay_bytes
from .preview import (
    RGBA8_PREVIEW_BAND_ROWS, encode_processed_preview_bytes, encode_processed_rgba8,
    encode_processed_rgba8_banded,
)
from .cpu_strips import DEFAULT_STRIP_BUDGET_BYTES, StripExecutionRefused, strip_execution_refusals
from .render_cache import StaleRender, TileUnavailableError, downsample_target_dimensions, encode_rgba_proxy, encode_rgba_proxy_rows, rgba_proxy_pixel_format
from .render_cache import MicroScopeSourceUnavailable
from .finishing import geometry_is_identity, geometry_output_dimensions, perspective_guide_transform, solve_perspective_guides
from .display_probe import probe_displays
from .proofing import ProofArtifactStore
from .projects import ProjectError, ProjectSourceRelinkRequired, open_project, save_project
from .resource_preflight import (
    FULL_PREVIEW_BASELINE_DIMENSION,
    detect_memory_resources,
    estimate_native_raw_strip_preview_resources,
    estimate_native_source_stream_resources,
    estimate_preview_resources,
)
from .sdr_match_remote import bridge_for, close_bridge, open_bridge
from .sessions import EditCommandError, RevisionConflictError, SessionStore
from .test_pattern import build_delivery_proof_pattern


@asynccontextmanager
async def library_lifecycle(_app):
    from .library_diagnostics import startup_phase
    async def start_helper():
        from .config import APP_DATA_DIR
        from .library_cache import LibraryCache
        try:
            await run_in_threadpool(LibraryCache(APP_DATA_DIR).remove_abandoned_grade_scratch)
        except (OSError, ValueError) as error:
            from .library_diagnostics import log
            log("grade_scratch_cleanup_failed", reason=str(error))
        try:
            with startup_phase("helper_start"):
                await run_in_threadpool(library_worker.start)
        except Exception as error:
            from .library_diagnostics import log
            log("helper_start_failed", reason=str(error))
    # Cached thumbnails and the page do not wait for the decoder. A real
    # helper request still calls start() and waits for readiness.
    starting = asyncio.create_task(start_helper())
    try:
        yield
    finally:
        await run_in_threadpool(close_library)
        await starting


app = FastAPI(title=APP_NAME, version=APP_VERSION, lifespan=library_lifecycle)
desktop_authoring_secret = os.environ.get("HDR_FINISHER_DESKTOP_SECRET")
desktop_control_secret = os.environ.get("HDR_FINISHER_DESKTOP_CONTROL_SECRET")
desktop_path_grants = DesktopPathGrants()
# One row strip of the streaming proxy route. Matches the frontend staging
# ring's chunk budget (16 MiB) so the client copies each strip without
# re-splitting it while the next strip is still being encoded.
PROXY_STREAM_CHUNK_BYTES = 16 * 1024 * 1024
# How long an aborted mask request's work survives with nobody waiting on it.
MASK_ABANDON_GRACE_SECONDS = 0.15
_MASK_BATCH_CAPACITY = Condition()
_MASK_BATCH_SERIAL_LIMIT_BYTES = 512 * 1024**2
_mask_batch_reserved_bytes = 0
_mask_batch_serial_active = False


def _preview_resource_payload(session, max_dimension: int) -> dict[str, object]:
    estimate = estimate_preview_resources(
        width=int(session.source.width),
        height=int(session.source.height),
        max_dimension=int(max_dimension),
        resources=detect_memory_resources(),
    )
    return {
        "allowed": estimate.allowed,
        "reason": estimate.reason,
        "requested_max_dimension": estimate.requested_max_dimension,
        "width": estimate.width,
        "height": estimate.height,
        "pixel_count": estimate.pixel_count,
        "estimated_peak_bytes": estimate.estimated_peak_bytes,
        "safely_available_bytes": estimate.safely_available_bytes,
        "advisories": list(estimate.advisories),
        "decides_gpu_viability": estimate.decides_gpu_viability,
    }


def _guard_preview_resources(session, max_dimension: int) -> None:
    """Reject only on host constraints the backend owns and can measure.

    PRD 5.1: the backend does not decide GPU viability. ``allowed`` is already
    limited to measured host working memory and the hard request-dimension
    bound, and advisories never gate, so a preview is no longer refused because
    a generic estimate assumed a monolithic GPU graph.
    """
    if int(max_dimension) <= FULL_PREVIEW_BASELINE_DIMENSION:
        return
    payload = _preview_resource_payload(session, max_dimension)
    if not payload["allowed"]:
        from .diagnostics import log as diagnostic
        diagnostic("grade", "preview_refused", level="warn", route="refused",
                   reason="preview_resource_limit", requested_edge_px=max_dimension,
                   requested_bytes=payload.get("estimated_peak_bytes"), budget_bytes=payload.get("safely_available_bytes"))
        raise HTTPException(status_code=507, detail=payload["reason"])


def _checked_edit_session(session_id: str, edit_revision: int | None):
    """Session lookup and revision check with the mask endpoints' error shape."""
    try:
        session = store.get(session_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    try:
        _check_revision(session.edit_revision, edit_revision)
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc
    return session


def _cancellable_mask_request(endpoint):
    """Poll disconnects outside the CPU worker; never change mask arithmetic."""
    import inspect
    from functools import wraps
    from threading import Event
    import anyio
    from starlette.concurrency import run_in_threadpool
    from .mask_work import request_work

    @wraps(endpoint)
    async def wrapped(*args, **kwargs):
        http_request = kwargs.pop("http_request")
        disconnected = Event()
        disconnected_at = 0.0
        queued_at = perf_counter()
        queue_ms = 0.0
        response = None
        def abandon():
            # A client that aborts usually asks again at once under a newer
            # request. Give that request a moment to join the shared compile
            # before treating the work as unwanted.
            if disconnected.is_set() and perf_counter() - disconnected_at >= MASK_ABANDON_GRACE_SECONDS:
                raise HTTPException(status_code=409, detail="Disconnected local mask work cancelled.")
        def work():
            nonlocal queue_ms, response
            queue_ms = (perf_counter() - queued_at) * 1000
            with request_work(None, None, abandon=abandon):
                response = endpoint(*args, **kwargs)
        async def watch():
            nonlocal disconnected_at
            while True:
                if await http_request.is_disconnected():
                    disconnected_at = perf_counter()
                    disconnected.set()
                    return
                await anyio.sleep(.05)
        error = None
        try:
            async with anyio.create_task_group() as group:
                group.start_soon(watch)
                try:
                    await run_in_threadpool(work)
                except Exception as exc:
                    error = exc
                finally:
                    group.cancel_scope.cancel()
            if error is not None:
                raise error
            response.headers["X-Mask-Worker-Queue-Ms"] = f"{queue_ms:.3f}"
            return response
        except BaseException:
            if isinstance(response, _ReservedMaskBatchResponse):
                response.release()
            raise
    signature = inspect.signature(endpoint)
    wrapped.__signature__ = signature.replace(parameters=[*signature.parameters.values(),
        inspect.Parameter("http_request", inspect.Parameter.KEYWORD_ONLY, annotation=Request)])
    return wrapped


def _committed_mask_identity(session, local_id: str, mask_path: str | None):
    """What a committed mask's pixels depend on, or None when it is gone."""
    try:
        local = next(item for item in session.local_adjustments if item.id == local_id)
        expression = _mask_expression_at_path(local.mask, mask_path)
    except (StopIteration, HTTPException):
        return None
    adjustments = session.adjustments
    return (session.render_cache.source_epoch, adjustments.shared.geometry.model_dump_json(),
            spatial_mask_signature(expression), adjustments.hdr.model_dump_json() if has_hue_mask(expression) else None)


def _compile_current_mask(session, method, *args, timing=None, expected_revision=None, identity=None, **kwargs):
    """Run mask work that stops once the session no longer wants its result.

    ``identity`` returns what the mask's pixels depend on. An edit that leaves
    it unchanged (a grade slider, another local) does not make the work
    obsolete: its result is the mask the next request will ask for. Without
    ``identity`` (an uncommitted draft) any newer revision is obsolete.
    """
    # Snapshot the revision even for compatibility clients omitting it.
    from .mask_work import request_work
    revision = session.edit_revision if expected_revision is None else expected_revision
    wanted = identity() if identity is not None else None
    def check():
        nonlocal revision
        current = session.edit_revision
        if current == revision:
            return
        if wanted is not None and identity() == wanted:
            revision = current
            return
        raise HTTPException(status_code=409, detail="Obsolete local mask work cancelled.")
    with request_work(check, timing):
        return method(*args, **kwargs)


def _mask_timing_headers(timing):
    return {f"X-Mask-{name.replace('_', '-')}-Ms": f"{value:.3f}" for name, value in timing.items()}


# A bitmap larger than this is never stretched: the renderer asks for the
# frame's own size above it.
SOFT_MASK_MAX_LONG_EDGE = 3200


def _mask_softness_headers(session, adjustments, expression, bitmap, long_edge: int, spatial: bool,
                           *, gpu_bitmap: bool = False) -> dict[str, str]:
    """Tell the renderer whether this bitmap may stand in for the mask at every zoom."""
    if not spatial:
        return {}
    if int(long_edge) > SOFT_MASK_MAX_LONG_EDGE:
        return {}
    # The source at the bitmap's scale, which the mask was compiled on.
    width, height = downsample_target_dimensions(session.source.width, session.source.height, long_edge)
    geometry = adjustments.shared.geometry
    rect = bitmap_frame_rect(
        int(session.source.width), int(session.source.height), width, height, geometry,
    )
    classify = gpu_bitmap_soft_verdict if gpu_bitmap else soft_mask_verdict
    verdict = classify(expression, bitmap, width, height, rect=rect)
    return {
        "X-Mask-Soft": "1" if verdict.soft else "0",
        "X-Mask-Soft-Reason": verdict.reason,
        "X-Mask-Soft-Estimate": f"{verdict.estimate:.3f}",
        "X-Mask-Soft-Terms": json.dumps(verdict.terms, separators=(",", ":")),
        "X-Mask-Soft-Limit": f"{SOFT_ESTIMATE_LIMIT:.3f}",
        "X-Mask-Frame-Rect": ",".join(f"{value:.9f}" for value in (rect or (0.0, 0.0, 1.0, 1.0))),
    }


def _check_mask_geometry(session, geometry_signature: str | None) -> None:
    """Reject a mask request whose geometry no longer matches the session."""
    if geometry_signature is None:
        return
    try:
        requested_geometry = json.loads(geometry_signature)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail="Invalid geometry signature.") from exc
    if requested_geometry != session.adjustments.shared.geometry.model_dump(mode="json"):
        raise HTTPException(status_code=409, detail="Stale local mask geometry request dropped.")


def _checked_mask_local(session, local_id: str):
    """The session's local adjustment with ``local_id``, or a 404."""
    try:
        return next(item for item in session.local_adjustments if item.id == local_id)
    except StopIteration as exc:
        raise HTTPException(status_code=404, detail=f"Local adjustment '{local_id}' was not found.") from exc


class DesktopRequestBoundary:
    """Desktop authorization and response hardening, as plain ASGI.

    This was an ``@app.middleware("http")`` function. That wrapper hands the
    route a substitute ``receive``, through which ``Request.is_disconnected()``
    never reports the client closing the connection, so an aborted mask
    request kept its worker computing to the end. Passing ``receive`` through
    untouched is what lets the mask endpoints notice a client that left.
    """

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        request = Request(scope)
        if desktop_authoring_secret and request.url.path.startswith("/api/"):
            if request.url.path == "/api/desktop/grant":
                allowed = secret_matches(request.headers.get("x-hdr-finisher-control"), desktop_control_secret)
            else:
                allowed = secret_matches(request.headers.get("x-hdr-finisher-token"), desktop_authoring_secret)
            if not allowed:
                response = JSONResponse(status_code=401, content={"detail": "Desktop authorization is required."})
                await response(scope, receive, send)
                return

        # Revisioned pixel transfers reuse the app's source and GPU caches,
        # not Chromium's profile disk. Library's immutable tiles are distinct.
        route = request.url.path.split("/", 5)
        session_pixels = len(route) >= 5 and route[1:3] == ["api", "session"] and route[4] in {
            "proxy", "proxy-stream", "source-tile", "source-luminance", "local-mask",
            "local-mask-tile", "local-mask-tiles", "denoise-grain", "denoise-measurement",
            "denoise-micro", "preview", "preview-raw",
        }

        async def send_hardened(message) -> None:
            if message["type"] == "http.response.start" and session_pixels:
                MutableHeaders(scope=message)["Cache-Control"] = "no-store"
            if message["type"] == "http.response.start" and desktop_authoring_secret:
                headers = MutableHeaders(scope=message)
                ancestor_policy = "'self'" if request.url.path == "/library" else "'none'"
                headers["Content-Security-Policy"] = (
                    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                    "img-src 'self' blob: data:; connect-src 'self'; worker-src 'self' blob:; "
                    f"object-src 'none'; base-uri 'none'; frame-ancestors {ancestor_policy}"
                )
                headers["X-Content-Type-Options"] = "nosniff"
            await send(message)

        # Delivery has its own GPU priority/budget admission. Holding the old
        # blanket Library pause while export waits would prevent visible pictures
        # from reaching that queue. Grade/import still pause the decode helper.
        delivery_request = (request.url.path.startswith("/api/session/") and
            request.url.path.endswith(("/export", "/proof/artifact")))
        # Settings checks/autosaves continue for an open Grade session while
        # browsing. Actual Grade loads acquire busy() inside their route.
        library_read = (request.url.path.startswith("/api/session/live-") or
            request.url.path.startswith("/api/library/grade/") or
            request.url.path.startswith("/api/library/grade-picture") or
            request.url.path == "/api/library/grade-reverts" or
            (request.method == "GET" and request.url.path.startswith("/api/library/grade")))
        if not delivery_request and not library_read and (request.url.path == "/api/session" or request.url.path.startswith("/api/session/") or request.url.path.startswith("/api/library/grade")):
            with library_worker.busy(f"{request.method} {request.url.path}", grade=request.url.path != "/api/session"):
                await self.app(scope, receive, send_hardened)
        else:
            await self.app(scope, receive, send_hardened)


from .diagnostics import RequestAction

app.add_middleware(DesktopRequestBoundary)
app.add_middleware(RequestAction)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
instrument_work = InstrumentWork()
proof_store = ProofArtifactStore()
store = SessionStore(grade_import_parallel=True, file_back_sources=True,
                     on_session_retired=lambda session: proof_store.retire_session(session))
# Lifespan owns the bounded recovery drain. Do not wait on the disk again at exit.
atexit.register(store.clear, drain_recovery=False)
capabilities = None
export_backends = None
_capability_lock = Lock()


def get_capabilities():
    global capabilities
    with _capability_lock:
        if capabilities is None:
            from .library_diagnostics import startup_phase
            with startup_phase("codec_capabilities"):
                capabilities = probe_capabilities()
    return capabilities


def get_export_backends():
    global export_backends
    if export_backends is None:
        export_backends = build_export_backends(get_capabilities())
    return export_backends
library_worker = LibraryWorker(MediaBrowserStore().root)
def close_library():
    from .library_scheduler import scheduler
    library_worker.close()
    scheduler.flush_upkeep_log()

atexit.register(close_library)
media_browser_store = MediaBrowserStore(thumbnail_worker=library_worker)
from .library_diagnostics import startup_phase
with startup_phase("library_routes_and_recovery"):
    app.include_router(create_library_router(library_worker, media_browser_store, store))
from .batch_export_api import create_batch_router
app.include_router(create_batch_router(store, desktop_path_grants, bool(desktop_authoring_secret)))
from .delivery import create_delivery_router
app.include_router(create_delivery_router())
from .gpu_delivery import create_gpu_delivery_router
app.include_router(create_gpu_delivery_router())
from .denoise_measurement import create_router as create_denoise_measurement_router, proxy_model, scene_noise_floor, with_noise_floor
app.include_router(create_denoise_measurement_router(store))
import_jobs = ImportJobManager(store, media_browser_store, workers=1)
add_opening_routes(app, import_jobs)
atexit.register(import_jobs.close)


@dataclass(frozen=True)
class ExternalProofLink:
    path: Path
    format: str
    media_type: str
    expires: float
    retain: Callable[[], Callable[[], None]]
    release: Callable[[], None]


external_proof_tokens: dict[str, ExternalProofLink] = {}
_external_proof_lock = Lock()
_external_proof_timer: Timer | None = None
_external_proof_now = time.monotonic
SAMPLES_DIR.mkdir(parents=True, exist_ok=True)

app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")
if DOCS_DIR.is_dir():
    app.mount("/docs", StaticFiles(directory=str(DOCS_DIR)), name="docs")
app.mount("/samples", StaticFiles(directory=str(SAMPLES_DIR)), name="samples")


def _check_revision(actual_revision: int, expected_revision: int | None) -> None:
    if expected_revision is not None and expected_revision != actual_revision:
        raise RevisionConflictError(expected_revision, actual_revision)


def _matches_approved_export_target(
    path: Path,
    approved: ExportTargetIdentity,
    *,
    platform_name: str | None = None,
) -> bool:
    try:
        stat = path.stat()
    except OSError:
        return False
    current = {
        "device": str(stat.st_dev),
        "inode": str(stat.st_ino),
        "size": str(stat.st_size),
        "modifiedNs": str(stat.st_mtime_ns),
    }
    expected = approved.model_dump()
    # Node and Python expose different st_dev values for the same Windows
    # volume. The file ID, size, and timestamp are stable across both runtimes.
    keys = ("inode", "size", "modifiedNs") if (platform_name or os.name) == "nt" else tuple(current)
    return all(current[key] == expected[key] for key in keys)


def _resolve_edit_request(
    session_id: str,
    adjustments,
    edit_revision: int | None,
    *,
    transient_adjustments: bool = False,
):
    session = store.get(session_id)
    _check_revision(session.edit_revision, edit_revision)
    if adjustments is not None:
        adjustments = adjustments.with_source_grain(session.source_fingerprint_sha256)
        if transient_adjustments:
            return session, adjustments
        # Compatibility bridge while global controls migrate to edit commands.
        # Revision checking still guarantees that locals are never rendered from
        # a stale ordered document.
        if adjustments != session.adjustments:
            session = store.update_adjustments(session_id, adjustments)
            session.render_cache.clear_adjusted()
    return session, session.adjustments


def _revision_conflict(exc: RevisionConflictError) -> HTTPException:
    return HTTPException(
        status_code=409,
        detail={
            "code": "edit_revision_mismatch",
            "message": str(exc),
            "expected_revision": exc.expected,
            "current_revision": exc.actual,
        },
    )


def _mask_expression_at_path(expression: MaskExpression, mask_path: str | None) -> MaskExpression:
    """Return a retained mask-graph node addressed by dot-separated child indexes."""
    if not mask_path:
        return expression
    current = expression
    try:
        indexes = [int(part) for part in mask_path.split(".")]
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Mask path must contain child indexes.") from exc
    for index in indexes:
        if index < 0 or index >= len(current.children):
            raise HTTPException(status_code=422, detail=f"Mask path '{mask_path}' is outside the expression graph.")
        current = current.children[index]
    return current


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "version": APP_VERSION, "protocol_version": "1"}


@app.post("/api/desktop/grant", response_model=DesktopPathGrantResponse)
def grant_desktop_path(request: DesktopPathGrantRequest) -> DesktopPathGrantResponse:
    try:
        grant, path = desktop_path_grants.issue(request.path, request.intent)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return DesktopPathGrantResponse(grant=grant, path=str(path))


@app.post("/api/desktop/session", response_model=SessionSummary)
def create_desktop_session(request: DesktopSessionOpenRequest) -> SessionSummary:
    try:
        source_path = desktop_path_grants.consume(request.grant, "source-open")
        payload = store.create_session(
            source_path,
            original_filename=source_path.name,
            owns_source_path=False,
            raw_import_settings=request.raw_import_settings,
        )
    except (ValueError, LoaderError, OSError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return SessionSummary(session=payload)


@app.post("/api/import-jobs", status_code=202)
def create_import_job(request: ImportJobRequest) -> dict[str, object]:
    try:
        source_path = desktop_path_grants.consume(request.grant, "source-open")
        if request.replace_session_id is not None:
            current = store.get(request.replace_session_id)
            if current.source_path.resolve() != source_path.resolve():
                raise ValueError("RAW re-development must use the active session source.")
        return import_jobs.start(
            source_path, request.raw_import_settings, replace_session_id=request.replace_session_id,
            grade=store.library_grades.open_settings(source_path, request.item_key, recovery=request.recovery) if request.replace_session_id is None else None,
            opening_owner=request.opening_owner,
        ).payload()
    except (KeyError, ValueError, OSError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/session/{session_id}/raw-apply-reuse", response_model=SessionSummary)
def reuse_raw_apply(session_id: str, request: RawApplyReuseRequest) -> SessionSummary:
    try:
        # Keep the one-use grant valid for the normal job if reuse is refused.
        path = desktop_path_grants.resolve(request.grant, "source-open")
    except ValueError:
        return SessionSummary(session=None)
    try:
        return SessionSummary(session=store.reuse_raw_apply(
            session_id, path, request.raw_import_settings, request.expected_revision,
            lambda: desktop_path_grants.consume(request.grant, "source-open"),
        ))
    except OSError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@app.post("/api/import-jobs/presented")
def import_picture_presented(session_id: str, job_id: str | None = None) -> dict[str, bool]:
    return {"released": import_jobs.presented(session_id, job_id)}


@app.get("/api/import-jobs/{job_id}")
def get_import_job(job_id: str) -> dict[str, object]:
    try:
        return import_jobs.get(job_id).payload()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.delete("/api/import-jobs/{job_id}")
def cancel_import_job(job_id: str) -> dict[str, object]:
    try:
        return import_jobs.cancel(job_id).payload()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/import-jobs/{job_id}/preview")
def import_job_preview(job_id: str) -> FileResponse:
    try:
        job = import_jobs.get(job_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    with job.state_lock:
        preview_path = job.preview_path
    if preview_path is None or not preview_path.is_file():
        raise HTTPException(status_code=404, detail="The import preview is not ready.")
    return FileResponse(preview_path, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@app.post("/api/desktop/project/open", response_model=SessionSummary)
def open_desktop_project(request: DesktopProjectOpenRequest) -> SessionSummary:
    try:
        project_path = desktop_path_grants.resolve(request.project_grant, "project-open")
        source_path = (
            desktop_path_grants.consume(request.source_grant, "source-relink")
            if request.source_grant else None
        )
        session = open_project(store, project_path, source_path)
    except ProjectSourceRelinkRequired as exc:
        raise HTTPException(
            status_code=409,
            detail={"code": "source_relink_required", "message": str(exc)},
        ) from exc
    except (ValueError, ProjectError, LoaderError, OSError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return SessionSummary(session=session.to_payload())


@app.post("/api/desktop/session/{session_id}/project/save", response_model=ProjectResponse)
def save_desktop_project(session_id: str, request: DesktopProjectSaveRequest) -> ProjectResponse:
    try:
        project_path = desktop_path_grants.consume(request.project_grant, "project-save")
        return save_project(store.get(session_id), project_path)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except (ValueError, ProjectError, OSError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/capabilities")
def api_capabilities() -> dict[str, object]:
    from .app_memory import machine_memory
    return {"capabilities": get_capabilities(), "ram_bytes": machine_memory()}


@app.get("/api/film-stocks")
def api_film_stocks() -> list[dict[str, str]]:
    return available_film_stocks()


@app.get("/api/film-stocks/{stock_id}")
def api_film_stock(stock_id: str, paper: str | None = None,
                   contrast: float = Query(0, ge=-100, le=100),
                   shadows: float = Query(0, ge=-100, le=100),
                   highlights: float = Query(0, ge=-100, le=100),
                   lab_levels: bool = False) -> dict:
    if stock_id == "none":
        payload = controlled_stock_payload(stock_id, paper, contrast, shadows, highlights, lab_levels)
        if payload is None:
            raise HTTPException(status_code=404, detail="Unknown Neutral paper.")
        return payload
    # Only the fixed stock ids resolve to a file, so no other path is served.
    path = film_stock_path(stock_id, paper)
    if path is None:
        raise HTTPException(status_code=404, detail=f"Film stock '{stock_id}' was not found.")
    if contrast or shadows or highlights or lab_levels:
        return controlled_stock_payload(stock_id, paper, contrast, shadows, highlights, lab_levels)
    return read_film_stock_payload(path)


@app.get("/api/film-stocks/{stock_id}/print-curve")
def api_film_stock_print_curve(stock_id: str, paper: str | None = None,
                               contrast: float = Query(0, ge=-100, le=100),
                               shadows: float = Query(0, ge=-100, le=100),
                               highlights: float = Query(0, ge=-100, le=100)) -> Response:
    curves = stock_print_curves(stock_id, paper, contrast, shadows, highlights)
    if curves is None:
        raise HTTPException(status_code=404, detail=f"Film stock or paper '{stock_id}' was not found.")
    return Response(curves.astype("<f4", copy=False).tobytes(),
                    media_type="application/octet-stream", headers={"Cache-Control": "no-store"})


@app.post("/api/session")
def create_session(file: UploadFile = File(...)) -> SessionSummary:
    suffix = Path(file.filename or "").suffix
    temp_path: Path | None = None
    transferred = False
    try:
        with NamedTemporaryFile(delete=False, suffix=suffix) as temp:
            temp_path = Path(temp.name)
            while chunk := file.file.read(1024 * 1024):
                temp.write(chunk)
        payload = store.create_session(
            temp_path,
            original_filename=file.filename,
            owns_source_path=True,
        )
        transferred = True
    except LoaderError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        if temp_path is not None and not transferred:
            temp_path.unlink(missing_ok=True)
    return SessionSummary(session=payload)


@app.get("/api/session/current")
def get_current_session() -> SessionSummary:
    session = store.current()
    if session is None:
        raise HTTPException(status_code=404, detail="No active session.")
    return SessionSummary(session=session.to_payload())


@app.get("/api/session/{session_id}")
def get_session(session_id: str) -> SessionSummary:
    try:
        session = store.get(session_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return SessionSummary(session=session.to_payload())


@app.delete("/api/session/current")
def clear_session() -> dict[str, str]:
    import_jobs.retire()
    try:
        store.clear()
    except OSError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    library_worker.grade_active(False)
    return {"status": "cleared"}


@app.post("/api/session/{session_id}/interpretation")
def update_interpretation(session_id: str, override: SourceInterpretationOverride) -> SessionSummary:
    try:
        session = store.update_source_interpretation(session_id, override)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except LoaderError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return SessionSummary(session=session.to_payload())


@app.get("/api/session/{session_id}/starting-adjustments")
def get_starting_adjustments(session_id: str) -> dict[str, object]:
    """The grade this file had when it was imported: the Before of Before / After."""
    try:
        return store.get(session_id).starting_adjustments().model_dump(mode="json")
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/session/{session_id}/edit-state", response_model=EditStateResponse)
def get_edit_state(session_id: str) -> EditStateResponse:
    try:
        return store.edit_state(session_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.put("/api/session/{session_id}/edit-state", response_model=EditStateResponse)
def put_edit_state(
    session_id: str,
    document: EditDocument,
    expected_revision: int = Query(ge=0),
) -> EditStateResponse:
    try:
        return store.replace_edit_document(session_id, document, expected_revision)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc
    except (EditCommandError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/session/{session_id}/edit-commands", response_model=EditStateResponse)
def post_edit_commands(session_id: str, batch: EditCommandBatch) -> EditStateResponse:
    try:
        return store.apply_edit_commands(session_id, batch.commands)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc
    except (EditCommandError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/session/{session_id}/retouch/cancel")
def cancel_retouch(session_id: str, payload: dict = Body(default={})) -> dict:
    try:
        store.cancel_repair(session_id, str(payload.get("request_id", ""))[:128])
        return {"cancelled": True}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/session/{session_id}/sdr-match/candidate")
def get_sdr_match_candidate(session_id: str, wait_ms: int = Query(default=500, ge=0, le=2000)) -> Response:
    """Hand the page the next Match candidate to render, or 204 when none is waiting."""
    bridge = bridge_for(session_id)
    if bridge is None:
        return Response(status_code=204, headers={"X-Match-Active": "0"})
    if bridge.closed:
        return Response(status_code=204, headers={"X-Match-Active": "closed"})
    job = bridge.next_job(wait_ms / 1000.0)
    if job is None:
        return Response(status_code=204, headers={"X-Match-Active": "closed" if bridge.closed else "1"})
    return JSONResponse(job)


@app.post("/api/session/{session_id}/sdr-match/candidate/{job_id}")
async def post_sdr_match_candidate(
    session_id: str,
    job_id: int,
    request: Request,
    width: int = Query(default=0, ge=0, le=4096),
    height: int = Query(default=0, ge=0, le=4096),
    anchor: float | None = Query(default=None),
) -> Response:
    """Receive one rendered candidate as half-float RGB; an empty body declines it."""
    bridge = bridge_for(session_id)
    if bridge is None:
        return Response(status_code=204)
    body = await request.body()
    bridge.submit(job_id, body or None, width, height, anchor)
    return Response(status_code=204)


@app.post("/api/session/{session_id}/local/{target_id}/sdr-match")
def post_local_sdr_match(session_id: str, target_id: str, request: SdrMatchActionRequest):
    try:
        result, message, changed = store.apply_local_sdr_match_action(
            session_id, expected_revision=request.expected_revision, target_id=target_id)
        from .diagnostics import log as diagnostic
        diagnostic("match", "local_match_route", route="cpu", reason="local_match_cpu", changed=changed)
        return {**result.model_dump(mode="json"), "message": message, "changed": changed}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc
    except (EditCommandError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/session/{session_id}/sdr-match", response_model=EditStateResponse)
def post_sdr_match(session_id: str, request: SdrMatchActionRequest, response: Response) -> EditStateResponse:
    timing: dict[str, object] = {}
    started = perf_counter()
    bridge = open_bridge(session_id) if request.gpu_candidates else None
    if bridge is not None and request.verify_gpu_candidates:
        timing["verify_gpu_candidates"] = True
    try:
        try:
            result = store.apply_sdr_match_action(
                session_id,
                expected_revision=request.expected_revision,
                authored_sdr_override_consent=request.authored_sdr_override_consent,
                timing=timing,
                candidate_bridge=bridge,
                section=request.section,
            )
        finally:
            if bridge is not None:
                close_bridge(session_id, bridge)
        timing["request_total_ms"] = round((perf_counter() - started) * 1000.0, 3)
        from .diagnostics import log as diagnostic
        route = timing.get("candidate_renderer", "cpu")
        fallback = timing.get("gpu_candidate_fallback")
        reason = timing.get("gpu_candidate_skip") or (
            "gpu_candidate_unavailable" if fallback else
            "gpu_candidates_completed" if route == "gpu" else "cpu_candidates_selected"
        )
        diagnostic("match", "candidate_result", route=route, reason=reason,
                   candidate_count=timing.get("gpu_candidates"), duration_ms=timing["request_total_ms"],
                   gpu_fallback_detail=fallback, stage_ms=timing.get("stage_ms"),
                   source_proxy_ms=timing.get("source_proxy_ms"),
                   source_geometry_ms=timing.get("source_geometry_ms"),
                   source_denoise_ms=timing.get("source_denoise_ms"),
                   cpu_creative_passes=timing.get("cpu_creative_passes"),
                   candidate_passes=timing.get("candidate_passes"),
                   cpu_fit_cache_hit=timing.get("cpu_fit_cache_hit", False))
        response.headers["X-SDR-Match-Timing"] = json.dumps(timing, separators=(",", ":"))
        return result
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc
    except (EditCommandError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/saved-grade/read")
def read_saved_grade(request: dict):
    from .projects import validate_saved
    from .models import AdjustmentState, DenoiseDocumentSettings
    from .saved_grades import notice
    models = {"adjustments": AdjustmentState, "denoise": DenoiseDocumentSettings}
    model = models.get(request.get("model"))
    if model is None: raise HTTPException(400, "Choose a saved grade type.")
    try:
        from .models import EditDocument
        key = "denoise" if request.get("model") == "denoise" else "global_adjustments"
        saved = validate_saved(EditDocument, {"source":{"filename":"Preset", "luminance":{"luminance_semantics":"scene_relative","transfer_function":"unknown"}},
            "hdr_reference_white_nits":203, key:request.get("value"),
            "app_version":request.get("app_version"), "section_versions":request.get("section_versions", {})})
        return {"value": getattr(saved, key).model_dump(mode="json"), "notice": notice(saved),
                "app_version":saved.app_version, "section_versions":saved.section_versions}
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@app.post("/api/session/{session_id}/grade-read-choice")
def grade_read_choice(session_id: str, request: dict):
    try:
        from .projects import choose_saved_grade
        return choose_saved_grade(store, session_id, request.get("action", "leave"))
    except (KeyError, ProjectError, OSError) as exc:
        raise HTTPException(400, str(exc)) from exc


@app.post("/api/session/{session_id}/project/save", response_model=ProjectResponse)
def save_project_file(session_id: str, request: ProjectSaveRequest) -> ProjectResponse:
    try:
        session = store.get(session_id)
        return save_project(
            session,
            Path(request.path),
            Path(request.source_path) if request.source_path else None,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except (ProjectError, OSError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/project/open", response_model=SessionSummary)
def open_project_file(request: ProjectOpenRequest) -> SessionSummary:
    try:
        session = open_project(
            store,
            Path(request.path),
            Path(request.source_path) if request.source_path else None,
        )
    except ProjectSourceRelinkRequired as exc:
        raise HTTPException(
            status_code=409,
            detail={"code": "source_relink_required", "message": str(exc)},
        ) from exc
    except (ProjectError, LoaderError, OSError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return SessionSummary(session=session.to_payload())


def _render_selected_execution(
    session, request, kind, adjustments, preview_long_edge, is_current, *, navigation=False, require_strips=False,
):
    """Render one preview frame through the route the request asked for.

    ``execution="strips"`` selects the bounded CPU path. A request it cannot
    serve is answered 409 with the refusal list rather than quietly rendering
    whole-frame, because a caller measuring the bounded path needs to know it
    did not run. The engineering-only Full selector requests this route for
    CPU previews; public tiers continue to use whole-frame execution.
    """
    local_adjustments = adjustments.enabled_locals(
        (
            request.local_adjustments
            if request.local_adjustments is not None
            else session.local_adjustments
        )
        if request.include_locals
        else []
    )
    denoise = denoise_settings_for_export(session, kind)
    micro = _preview_micro_controls(session, kind, request, adjustments)
    settings = session.denoise
    if settings.enabled and settings.controls.method == "micro_grain":
        denoise = None
    if require_strips and (denoise is not None or micro is not None):
        # Denoise may have been enabled after the memory preflight. Do not
        # silently start a whole-frame render with the smaller strip estimate.
        raise StaleRender("Denoise changed after bounded preview admission.")
    if request.execution == "strips" and denoise is None and micro is None:
        processed, report = session.render_cache.adjusted_frame_in_strips(
            adjustments,
            kind,
            preview_long_edge,
            is_current=is_current,
            local_adjustments=local_adjustments,
        )
        return processed, report
    kwargs = {"denoise_controls": denoise.controls, "bloom_frame": session} if denoise is not None else {}
    if micro is not None and navigation:
        from .denoise_micro_grain import unavailable_reason

        if not unavailable_reason(session, check_source=False):
            cached_micro = session.render_cache.cached_micro_preview_source(session, micro, preview_long_edge)
            preview_long_edge = min(preview_long_edge, cached_micro[1][-1])
            kwargs.update(cached_micro=cached_micro, scope_source=True)
    elif micro is not None:
        kwargs.update(micro_preview=(session, micro), prioritize_micro=not request.background_preview)
    processed = session.render_cache.adjusted_frame(
        adjustments,
        kind,
        preview_long_edge,
        is_current=is_current,
        local_adjustments=local_adjustments,
        **kwargs,
    )
    return processed, None


def _preview_micro_controls(session, kind, request, adjustments):
    if request.micro_grain_original:
        return None
    return _eligible_preview_micro_controls(session, kind, adjustments, request.micro_grain_controls)


def _eligible_preview_micro_controls(session, kind, adjustments, controls):
    settings = session.denoise
    if not settings.enabled or settings.controls.method != "micro_grain":
        return None
    controls = controls or settings.controls
    authored = (kind == PreviewKind.SDR and session.sdr_reference_image is not None
                and adjustments.sdr.use_authored_base and not adjustments.sdr.linked_to_hdr)
    if not authored and (controls.micro_luminance or controls.micro_color):
        return controls
    return None


def _strip_report_headers(report) -> dict[str, str]:
    """Carry the bounded render's own account of itself back to the caller."""
    if report is None:
        return {}
    headers = {"X-Strip-Execution": json.dumps(report.payload(), separators=(",", ":"))}
    if report.scope_peak_value is not None:
        headers["X-Scope-Peak"] = repr(float(report.scope_peak_value))
    return headers


def _cpu_preview_edge(session, kind, request, requested_edge):
    if requested_edge > FULL_PREVIEW_BASELINE_DIMENSION and denoise_settings_for_export(session, kind):
        if request.execution == "strips" or not _preview_resource_payload(session, requested_edge)["allowed"]:
            return FULL_PREVIEW_BASELINE_DIMENSION
    return requested_edge


def _admit_native_raw_preview(session, kind, request, adjustments, edge):
    """A native CPU canvas can still fit after a whole-frame request is refused."""
    width, height = session.image.shape[1], session.image.shape[0]
    if not (
        edge == max(width, height) > FULL_PREVIEW_BASELINE_DIMENSION
        and geometry_is_identity(adjustments.shared.geometry)
        and denoise_settings_for_export(session, kind) is None
    ):
        return None
    resources = detect_memory_resources()
    whole = estimate_preview_resources(width=width, height=height, max_dimension=edge, resources=resources)
    if whole.allowed:
        return "whole"
    # Native Auto can already request strips after the first preview. Its
    # explicit strip request should not be charged the whole-frame estimate.
    locals_ = request.local_adjustments if request.local_adjustments is not None else session.local_adjustments
    if strip_execution_refusals(
        adjustments, kind, local_adjustments=adjustments.enabled_locals(locals_) if request.include_locals else [],
        source_width=width, source_height=height, long_edge=edge,
    ):
        return None
    bounded = estimate_native_raw_strip_preview_resources(
        width=width, height=height, max_dimension=edge, resources=resources,
        strip_budget=DEFAULT_STRIP_BUDGET_BYTES, band_rows=RGBA8_PREVIEW_BAND_ROWS,
        mapped_input_bytes=sum(pixels.nbytes for pixels in (session.image, session.sdr_reference_image)
                               if isinstance(pixels, np.memmap)),
    )
    return "strips" if bounded.allowed else None


def _strip_execution_conflict(exc: StripExecutionRefused) -> JSONResponse:
    from .diagnostics import log as diagnostic

    diagnostic("grade", "preview_refused", level="warn", route="refused", reason="strip_execution_refused")
    return JSONResponse(
        status_code=409,
        content={
            "detail": "Bounded strip execution refused this graph.",
            "code": "strip_execution_refused",
            "refusals": list(exc.reasons),
        },
    )


_preview_work = InstrumentWork(background=False)


def _cancellable_preview(endpoint):
    import inspect
    from functools import wraps
    @wraps(endpoint)
    async def wrapped(*args, **kwargs):
        http_request = kwargs.pop("http_request")
        purpose = "navigation" if kwargs.get("purpose") == "navigation" else "preview"
        key = (kwargs["session_id"], kwargs["kind"], purpose)
        try:
            return await _preview_work.run(key, http_request, lambda current: endpoint(*args, **kwargs))
        except StaleRender:
            from .diagnostics import log as diagnostic
            diagnostic("grade", "preview_cancelled", route="refused", reason="superseded")
            return JSONResponse(status_code=409, content={"detail": "Stale preview request dropped."})
    signature = inspect.signature(endpoint)
    wrapped.__signature__ = signature.replace(parameters=[*signature.parameters.values(),
        inspect.Parameter("http_request", inspect.Parameter.KEYWORD_ONLY, annotation=Request)])
    return wrapped


def _log_cpu_preview(session, kind, edge, request, requested_edge):
    from .library_diagnostics import log
    from .diagnostics import log as diagnostic
    h, w = session.image.shape[:2]
    source_path = str(getattr(session, "source_path", "") or "")
    reported = (request.cpu_fallback_reason or "").partition(":")[0]
    reasons = {
        "user-selected-cpu": "user_selected_cpu", "gpu-unavailable": "gpu_unavailable",
        "gpu-disabled-after-session-failure": "prior_failure_latched",
        "unsupported-local-adjustments": "unsupported_local_adjustments",
        "gpu-failed": "gpu_render_failed", "gpu-retry-scheduled": "gpu_retry_scheduled",
    }
    diagnostic("grade", "preview_route", lane=kind.value, photo={"id": source_path, "name": Path(source_path).name},
               route="cpu_reduced" if edge < requested_edge else "cpu",
               reason="preview_edge_reduced" if edge < requested_edge else reasons.get(reported, "backend_preview_requested"),
               requested_edge_px=requested_edge, rendered_edge_px=edge, requested_execution=request.execution)
    scale = min(1.0, edge / max(h, w))
    log("grade_preview_cpu", path=source_path, lane=kind.value,
        width=round(w * scale), height=round(h * scale), long_edge=edge,
        reason=request.cpu_fallback_reason or "CPU preview requested without renderer reason")


@app.post("/api/session/{session_id}/preview/{kind}")
@_cancellable_preview
def preview(session_id: str, kind: PreviewKind, request: PreviewRequest, purpose: str | None = None) -> Response:
    if request.transient_adjustments and request.adjustments is None:
        raise HTTPException(status_code=422, detail="Transient preview adjustments are required.")
    try:
        session, adjustments = _resolve_edit_request(
            session_id,
            request.adjustments,
            request.edit_revision,
            transient_adjustments=request.transient_adjustments,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc

    requested_edge = request.long_edge or session.preview.long_edge
    preview_long_edge = _cpu_preview_edge(session, kind, request, requested_edge)
    _guard_preview_resources(session, preview_long_edge)
    _log_cpu_preview(session, kind, preview_long_edge, request, requested_edge)
    navigation = purpose == "navigation"
    if navigation:
        from .grain_work import current_check

        source_epoch = session.render_cache.source_epoch
        edit_revision = session.edit_revision
        caller_current = current_check()

        def is_current():
            return (caller_current is None or caller_current()) and (
                session.edit_revision == edit_revision and store.is_source_current(session_id, source_epoch)
            )
    else:
        token = store.next_preview_token(session_id, kind)

        def is_current():
            return session.preview_tokens[kind] == token

    try:
        processed, strip_report = _render_selected_execution(
            session,
            request,
            kind,
            adjustments,
            preview_long_edge,
            is_current,
            navigation=navigation,
        )
        started = perf_counter()
        body, media_type = encode_processed_preview_bytes(
            processed,
            kind,
            hdr_display=request.hdr_display,
            reference_white_nits=session.hdr_reference_white_nits,
        )
        if _preview_micro_controls(session, kind, request, adjustments) is not None:
            from .diagnostics import log as diagnostic

            diagnostic("grade", "micro_preview_encoded", lane=kind.value, edge_px=preview_long_edge,
                       duration_ms=round((perf_counter() - started) * 1000, 2))
    except StripExecutionRefused as exc:
        return _strip_execution_conflict(exc)
    except MicroScopeSourceUnavailable:
        return JSONResponse(status_code=409, content={"detail": {"code": "micro_navigation_source_unavailable"}})
    except StaleRender:
        return JSONResponse(status_code=409, content={"detail": "Stale preview request dropped."})
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    if not (is_current() if navigation else store.is_preview_current(session_id, kind, token)):
        return JSONResponse(status_code=409, content={"detail": "Stale preview request dropped."})
    headers = _strip_report_headers(strip_report)
    if preview_long_edge < requested_edge:
        headers["X-Preview-Reduced-Edge"] = str(preview_long_edge)
    return Response(content=body, media_type=media_type, headers=headers)


@app.get("/api/session/{session_id}/preview-preflight")
def preview_preflight(
    session_id: str,
    max_dimension: int = Query(ge=256, le=100_000),
) -> dict[str, object]:
    try:
        session = store.get(session_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return _preview_resource_payload(session, max_dimension)


@app.post("/api/session/{session_id}/preview-raw/{kind}")
@_cancellable_preview
def preview_raw(session_id: str, kind: PreviewKind, request: PreviewRequest) -> Response:
    """Render ordinary CPU fallback grading directly into a browser canvas."""
    try:
        session, adjustments = _resolve_edit_request(session_id, request.adjustments, request.edit_revision)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc

    requested_edge = request.long_edge or (768 if kind == PreviewKind.SDR else 960)
    if request.micro_grain_viewport is not None:
        try:
            region = _micro_preview_raw(session_id, session, kind, request, adjustments)
        except StaleRender:
            return JSONResponse(status_code=409, content={"detail": "Stale raw preview request dropped."})
        return region if region is not None else Response(status_code=204)

    preview_long_edge = _cpu_preview_edge(session, kind, request, requested_edge)
    execution = _admit_native_raw_preview(session, kind, request, adjustments, preview_long_edge)
    use_bounded = execution == "strips"
    if use_bounded:
        request = request.model_copy(update={"execution": "strips"})
    elif execution is None:
        _guard_preview_resources(session, preview_long_edge)
    _log_cpu_preview(session, kind, preview_long_edge, request, requested_edge)
    token = store.next_preview_token(session_id, kind)
    try:
        processed, strip_report = _render_selected_execution(
            session,
            request,
            kind,
            adjustments,
            preview_long_edge,
            lambda: session.preview_tokens[kind] == token,
            require_strips=use_bounded,
        )
        encode = encode_processed_rgba8_banded if use_bounded else encode_processed_rgba8
        body = encode(processed, kind)
    except StripExecutionRefused as exc:
        return _strip_execution_conflict(exc)
    except StaleRender:
        return JSONResponse(status_code=409, content={"detail": "Stale raw preview request dropped."})
    if not store.is_preview_current(session_id, kind, token):
        return JSONResponse(status_code=409, content={"detail": "Stale raw preview request dropped."})
    height, width = processed.shape[:2]
    return Response(
        content=body,
        media_type="application/octet-stream",
        headers={
            "X-Image-Width": str(width),
            "X-Image-Height": str(height),
            "X-Generation": str(request.generation if request.generation is not None else token),
            "X-Preview-Lane": kind.value,
            "X-Display-Interpretation": "srgb-rgba8",
            "X-Cache-Identity": f"{session_id}:{kind.value}:{token}",
            **({"X-Preview-Reduced-Edge": str(preview_long_edge)} if preview_long_edge < requested_edge else {}),
            **_strip_report_headers(strip_report),
        },
    )


def _micro_preview_raw(session_id, session, kind, request, adjustments):
    from .denoise_micro_grain import MicroGrainControls, MicroRegionRefused
    from .diagnostics import log

    controls = _preview_micro_controls(session, kind, request, adjustments)
    if controls is None:
        return None
    locals_for_preview = adjustments.enabled_locals(
        (request.local_adjustments if request.local_adjustments is not None else session.local_adjustments)
        if request.include_locals else []
    )
    token = store.next_preview_token(session_id, kind)
    current = lambda: store.is_preview_current(session_id, kind, token)
    try:
        pixels, (left, top, frame_width, frame_height) = session.render_cache.micro_preview_region(
            session, MicroGrainControls.from_settings(controls), adjustments, kind,
            request.micro_grain_viewport, locals_for_preview, current,
        )
    except MicroRegionRefused as error:
        source_path = str(getattr(session, "source_path", "") or "")
        log("denoise", "micro_cpu_region", photo={"id": source_path, "name": Path(source_path).name},
            route="cpu_reduced", reason=str(error))
        return None
    # Ordinary bounded whole-picture underlayer for offscreen pixels, panning
    # and Fit. The native detail is returned separately and kept at its pitch.
    underlayer = session.render_cache.adjusted_frame(
        adjustments, kind, 960, is_current=current, local_adjustments=locals_for_preview,
    )
    encoded_headers = {}
    if kind == PreviewKind.HDR and request.hdr_display:
        def encode(image):
            return encode_processed_preview_bytes(
                image, kind, hdr_display=True, reference_white_nits=session.hdr_reference_white_nits
            )
        detail, media_type = encode(pixels)
        if not current():
            raise StaleRender("The CPU Micro Grain preview was replaced.")
        base, _ = encode(underlayer)
        encoded_headers = {"X-Micro-Media-Type": media_type, "X-Micro-Detail-Bytes": str(len(detail))}
        body = detail + base
    else:
        body = encode_processed_rgba8(pixels, kind) + encode_processed_rgba8(underlayer, kind)
    if not current():
        raise StaleRender("The CPU Micro Grain preview was replaced.")
    height, width = pixels.shape[:2]
    return Response(
        content=body, media_type="application/octet-stream",
        headers={
            "X-Image-Width": str(width),
            "X-Image-Height": str(height),
            "X-Generation": str(request.generation if request.generation is not None else token),
            "X-Micro-Region": f"{left},{top},{frame_width},{frame_height}",
            "X-Micro-Underlayer": f"{underlayer.shape[1]},{underlayer.shape[0]}",
            **encoded_headers,
        },
    )


@app.post("/api/session/{session_id}/overlay/{kind}")
async def overlay(session_id: str, kind: PreviewKind, request: PreviewRequest, http_request: Request) -> Response:
    try:
        session, adjustments = await run_in_threadpool(_resolve_edit_request, session_id, request.adjustments, request.edit_revision)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc

    if adjustments.shared.overlay_mode == "off":
        return Response(status_code=204)

    preview_long_edge = request.long_edge or session.preview.long_edge
    _guard_preview_resources(session, preview_long_edge)
    # Exposure instruments measure the grade, not random film-grain excursions.
    adjustments = adjustments.model_copy(deep=True)
    adjustments.hdr.film_look.grain_enabled = False
    adjustments.sdr.film_look.grain_enabled = False

    def render(is_current):
        processed = session.render_cache.adjusted_frame(
            adjustments,
            kind,
            preview_long_edge,
            is_current=is_current,
            local_adjustments=adjustments.enabled_locals((
                request.local_adjustments
                if request.local_adjustments is not None
                else session.local_adjustments
            ) if request.include_locals else []),
        )
        return encode_processed_overlay_bytes(processed, adjustments, kind, session.color_context)
    try:
        body, media_type = await instrument_work.run((session_id, kind, "overlay"), http_request, render)
    except StaleRender:
        return JSONResponse(status_code=409, content={"detail": "Stale overlay request dropped."})
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    return Response(content=body, media_type=media_type)


def _scope_render_options(session, kind, request, adjustments):
    from .denoise_micro_grain import unavailable_reason

    if request.micro_grain_original:
        return {}
    denoise = denoise_settings_for_export(session, kind)
    if denoise is not None and denoise.controls.method == "clean_grain":
        return {"denoise_controls": denoise.controls, "bloom_frame": session}
    controls = _preview_micro_controls(session, kind, request, adjustments)
    return {"micro_preview": (session, controls)} if controls is not None and not unavailable_reason(session, check_source=False) else {}


def _micro_scope_unavailable():
    return JSONResponse(status_code=409, content={"detail": {"code": "micro_scope_source_unavailable"}})


async def _run_scope_instrument(session, kind, http_request, render):
    from .grain_work import render_work

    # An edit can supersede a scope before the browser asks for another one.
    # Keep the same cancellation check through source, grade, and scope math.
    revision = session.edit_revision

    def same_edit():
        return session.edit_revision == revision

    def scoped_render(connected):
        def current():
            return connected() and same_edit()

        with render_work(current):
            return render(current)

    result = await instrument_work.run((session.session_id, kind, "scopes"), http_request, scoped_render)
    if not same_edit():
        raise StaleRender("A newer edit replaced this scope.")
    return result


@app.get("/api/session/{session_id}/scopes")
async def scopes(
    session_id: str,
    http_request: Request,
    kind: PreviewKind = PreviewKind.HDR,
    mode: ScopeMode = ScopeMode.HISTOGRAM,
    bins: int | None = Query(default=None, ge=32, le=384),
    columns: int = Query(default=512, ge=64, le=1024),
    long_edge: int = Query(default=960, ge=256, le=2000),
    max_nits: ScopeMaxNits = Query(default=ScopeMaxNits.NITS_4000),
    channels: str = Query(default="all", pattern="^(all|rgb|luma)$"),
    display_peak_nits: float = Query(default=1000.0, gt=0, allow_inf_nan=False),
    edit_revision: int | None = Query(default=None, ge=0),
):
    try:
        session = await run_in_threadpool(store.get, session_id)
        _check_revision(session.edit_revision, edit_revision)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc

    def render(is_current):
        return session.render_cache.scope_result(
            session.adjustments,
            kind,
            long_edge,
            mode.value,
            bins or 256,
            columns,
            int(max_nits.value),
            is_current=is_current,
            display_peak_nits=display_peak_nits,
            local_adjustments=session.adjustments.enabled_locals(session.local_adjustments),
            channel_names=("R", "G", "B") if channels == "rgb" else (("Y",) if channels == "luma" else None),
            **_scope_render_options(session, kind, PreviewRequest(), session.adjustments),
        )
    try:
        return await _run_scope_instrument(session, kind, http_request, render)
    except StaleRender:
        return JSONResponse(status_code=409, content={"detail": "Stale scope request dropped."})
    except MicroScopeSourceUnavailable:
        return _micro_scope_unavailable()


@app.post("/api/session/{session_id}/scopes")
async def scopes_for_adjustments(
    session_id: str,
    request: PreviewRequest,
    http_request: Request,
    kind: PreviewKind = PreviewKind.HDR,
    mode: ScopeMode = ScopeMode.HISTOGRAM,
    bins: int | None = Query(default=None, ge=32, le=384),
    columns: int = Query(default=512, ge=64, le=1024),
    long_edge: int = Query(default=960, ge=256, le=2000),
    max_nits: ScopeMaxNits = Query(default=ScopeMaxNits.NITS_4000),
    channels: str = Query(default="all", pattern="^(all|rgb|luma)$"),
    display_peak_nits: float = Query(default=1000.0, gt=0, allow_inf_nan=False),
):
    try:
        session, adjustments = await run_in_threadpool(_resolve_edit_request, session_id, request.adjustments, request.edit_revision)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc

    def render(is_current):
        return session.render_cache.scope_result(
            adjustments,
            kind,
            long_edge,
            mode.value,
            bins or 256,
            columns,
            int(max_nits.value),
            is_current=is_current,
            display_peak_nits=display_peak_nits,
            local_adjustments=adjustments.enabled_locals((
                request.local_adjustments
                if request.local_adjustments is not None
                else session.local_adjustments
            ) if request.include_locals else []),
            channel_names=("R", "G", "B") if channels == "rgb" else (("Y",) if channels == "luma" else None),
            scope_region=(
                request.scope_region.x,
                request.scope_region.y,
                request.scope_region.width,
                request.scope_region.height,
            ) if request.scope_region is not None else None,
            **_scope_render_options(session, kind, request, adjustments),
        )
    try:
        result = await _run_scope_instrument(session, kind, http_request, render)
    except StaleRender:
        return JSONResponse(status_code=409, content={"detail": "Stale scope request dropped."})
    except MicroScopeSourceUnavailable:
        return _micro_scope_unavailable()
    result.tier = request.tier
    result.generation = request.generation
    return result


@app.get("/api/session/{session_id}/source-mip-progress")
def source_mip_progress(session_id: str) -> dict[str, object]:
    try:
        session = store.get(session_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    mip_store = session.render_cache.mip_store
    identities = {
        identity.digest()
        for identity in (session.render_cache.source_identity, session.render_cache.sdr_identity)
        if identity is not None
    }
    builds = mip_store.build_progress() if mip_store is not None else []
    return {"active_builds": [build for build in builds if build["identity"] in identities]}


@app.get("/api/session/{session_id}/peak-candidates/{kind}")
def webgpu_peak_candidates(session_id: str, kind: PreviewKind, edit_revision: int | None = Query(default=None, ge=0)) -> dict:
    try:
        session = store.get(session_id)
        _check_revision(session.edit_revision, edit_revision)
        return session.render_cache.peak_candidates(kind, session.adjustments)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc
    except TileUnavailableError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


def _perspective_draft_base(session, long_edge: int):
    """A bounded, uncommitted base for the interactive GPU perspective warp."""
    if long_edge > 1024:
        raise HTTPException(status_code=422, detail="Perspective draft base is limited to 1024 pixels.")
    adjustments = session.adjustments.model_copy(deep=True)
    geometry = adjustments.shared.geometry
    geometry.perspective_horizontal = 0
    geometry.perspective_vertical = 0
    geometry.perspective_rotate = 0
    geometry.straighten_angle = 0
    geometry.crop = geometry.crop.model_copy(update={"x": 0, "y": 0, "width": 1, "height": 1})
    return adjustments


@app.get("/api/session/{session_id}/proxy/{kind}")
def webgpu_proxy(
    session_id: str,
    kind: PreviewKind,
    long_edge: int = Query(default=1600, ge=256, le=16384),
    format: str = Query(default="rgba16f", pattern="^(rgba16f|rgba32f)$"),
    edit_revision: int | None = Query(default=None, ge=0),
    geometry_signature: str | None = Query(default=None),
    perspective_draft_base: bool = Query(default=False),
    hsl_frame_source: bool = False,
    bloom_frame_source: bool = False,
    bloom_denoise_controls: str | None = Query(default=None, max_length=2048),
) -> Response:
    try:
        session = store.get(session_id)
        revision = session.edit_revision
        _check_revision(revision, edit_revision)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc
    epoch = session.render_cache.source_epoch
    adjustments = _perspective_draft_base(session, long_edge) if perspective_draft_base else session.adjustments
    _guard_preview_resources(session, long_edge)
    try:
        current = lambda: session.edit_revision == revision and session.render_cache.source_epoch == epoch
        if bloom_frame_source:
            from .models import DenoiseLiveControls

            controls = None
            if bloom_denoise_controls is not None:
                try:
                    controls = DenoiseLiveControls.model_validate_json(bloom_denoise_controls)
                except ValueError as exc:
                    raise HTTPException(status_code=422, detail="Invalid Bloom Denoise controls.") from exc
            proxy, working_space, authoritative_geometry_signature = session.render_cache.compact_bloom_source(
                kind, adjustments, current, frame=session, controls=controls,
            )
        elif hsl_frame_source:
            proxy, working_space, authoritative_geometry_signature = session.render_cache.compact_hsl_source(
                kind, adjustments, current,
            )
        else:
            proxy, working_space, authoritative_geometry_signature = session.render_cache.geometry_source_proxy(
                kind, long_edge, adjustments, is_current=current, persist_mips=False,
            )
    except StaleRender:
        return JSONResponse(status_code=409, content={"detail": "Stale source mip request dropped."})
    if geometry_signature is not None:
        try:
            requested_geometry = json.loads(geometry_signature)
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=400, detail="Invalid geometry signature.") from exc
        authoritative_geometry = adjustments.shared.geometry.model_dump(mode="json")
        if requested_geometry != authoritative_geometry:
            raise HTTPException(status_code=409, detail="Stale geometry proxy request dropped.")
        accepted_geometry_signature = geometry_signature
    else:
        accepted_geometry_signature = authoritative_geometry_signature
    body, bytes_per_row, pixel_format = encode_rgba_proxy(proxy, prefer_half=format == "rgba16f")
    if session.edit_revision != revision or session.render_cache.source_epoch != epoch:
        return JSONResponse(status_code=409, content={"detail": "Stale source mip request dropped."})
    height, width = proxy.shape[:2]
    native_width, native_height = session.render_cache.native_geometry_size(kind, adjustments)
    source_state = None if hsl_frame_source or bloom_frame_source else session.render_cache.source_level_state(long_edge)
    # ASGI sends the complete picture body before running these tasks. They
    # carry only store + identity/epoch metadata, never session/image owners.
    background = BackgroundTasks()
    mip_store = session.render_cache.mip_store
    identity = (session.render_cache.sdr_identity if working_space == "linear-srgb"
                else session.render_cache.source_identity)
    if not hsl_frame_source and mip_store is not None and identity is not None:
        background.add_task(mip_store.persist_cached, identity, long_edge,
                            is_current=lambda: store.is_source_current(session_id, epoch))
    return Response(
        background=background,
        content=body,
        media_type="application/octet-stream",
        headers={
            "X-Native-Output-Width": str(native_width),
            "X-Native-Output-Height": str(native_height),
            "X-Image-Width": str(width),
            "X-Image-Height": str(height),
            "X-Bytes-Per-Row": str(bytes_per_row),
            "X-Working-Space": working_space,
            "X-Pixel-Format": pixel_format,
            "X-Geometry-Signature": accepted_geometry_signature,
            "X-Edit-Revision": str(revision),
            "X-Source-Epoch": str(epoch),
            "X-Source-Level-State": source_state or "unknown",
        },
    )


@app.get("/api/session/{session_id}/clarity-field/{kind}")
def webgpu_clarity_field(
    session_id: str, kind: PreviewKind, geometry_signature: str,
    radius: float = Query(ge=.2, le=3.0), authored: bool = False,
) -> Response:
    try:
        session = store.get(session_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    try:
        geometry = json.loads(geometry_signature)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail="Invalid geometry signature.") from exc
    adjustments = session.adjustments
    cache = session.render_cache
    epoch = cache.source_epoch

    def current():
        return cache.source_epoch == epoch and session.adjustments.shared.geometry.model_dump(mode="json") == geometry

    if not current():
        raise HTTPException(status_code=409, detail="Clarity source changed.")
    _guard_preview_resources(session, 768)
    try:
        field = cache.clarity_field(kind, adjustments, radius=radius, authored=authored, is_current=current)
    except StaleRender as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    height, width = field.shape
    return Response(content=field.tobytes(), media_type="application/octet-stream", headers={
        "X-Image-Width": str(width), "X-Image-Height": str(height), "X-Source-Epoch": str(epoch),
    })


@app.get("/api/session/{session_id}/denoise-model/{kind}")
def adaptive_denoise_model(
    session_id: str,
    kind: PreviewKind,
    long_edge: int = Query(default=1600, ge=256, le=16384),
    edit_revision: int | None = Query(default=None, ge=0),
    geometry_signature: str | None = Query(default=None),
) -> dict:
    if session_id.startswith("live-"):
        from .library_live import metadata as live_metadata
        metadata = live_metadata(session_id)
        if metadata is None:
            raise HTTPException(404, "Stored Library scene is unavailable.")
        if edit_revision is not None and edit_revision != 0:
            raise HTTPException(409, "Stale Library denoise revision dropped.")
        geometry = metadata["adjustments"].get("shared", {}).get("geometry", {})
        if geometry_signature is not None:
            try:
                if json.loads(geometry_signature) != geometry:
                    raise HTTPException(409, "Stale geometry denoise request dropped.")
            except json.JSONDecodeError as exc:
                raise HTTPException(400, "Invalid geometry signature.") from exc
        # Finishing grades share noise measurements; source scene, lane, size,
        # authored SDR choice and geometry distinguish the measured pixels.
        authored = (kind == PreviewKind.SDR and metadata.get("has_reference", False)
                    and metadata["adjustments"].get("sdr", {}).get("use_authored_base", True))
        floor = scene_noise_floor(metadata=metadata, authored=authored, edge=long_edge)
        key = ("library", metadata["source_key"], kind.value, long_edge,
            metadata["adjustments"].get("sdr", {}).get("use_authored_base", True), json.dumps(geometry, sort_keys=True), floor)
        def measure_library():
            from .cpu_budget import logical_cpus
            from .library_diagnostics import log
            from .library_live import native_exr_denoise_windows, reduced_tiff_denoise_pixels, session as library_session
            started = time.perf_counter()
            if ("native_exr_interpretation" in metadata and not authored
                    and long_edge >= max(metadata["scene_width"], metadata["scene_height"])):
                windows = native_exr_denoise_windows(metadata)
                model = denoise_adaptive.estimate_adaptive_model_from_windows(*windows, workers=logical_cpus())
                log("picture_denoise_model", path=metadata.get("path"), route="library-native-exr-float32",
                    edge=long_edge, workers=logical_cpus(), duration_ms=(time.perf_counter()-started)*1000)
                return model.as_dict()
            if ("reduced_tiff_interpretation" in metadata and not authored
                    and long_edge >= max(metadata["scene_width"], metadata["scene_height"])):
                with reduced_tiff_denoise_pixels(metadata) as pixels:
                    if pixels is not None:
                        model = denoise_adaptive.estimate_adaptive_model(pixels, workers=logical_cpus())
                        log("picture_denoise_model", path=metadata.get("path"), route="library-reduced-tiff-float32",
                            edge=long_edge, workers=logical_cpus(), duration_ms=(time.perf_counter()-started)*1000)
                        return model.as_dict()
            frame = library_session(session_id)
            if frame is None:
                raise HTTPException(404, "Stored Library scene is unavailable.")
            request = (kind, long_edge, frame.adjustments)
            native = frame.render_cache.native_denoise_source(*request)
            if native is not None:
                model = denoise_adaptive.estimate_adaptive_model(native[0], workers=logical_cpus())
            else:
                windows = frame.render_cache.geometry_source_windows(*request)
                if windows is not None:
                    model = denoise_adaptive.estimate_adaptive_model_from_windows(*windows, workers=logical_cpus())
                else:
                    proxy, _, _ = frame.render_cache.geometry_source_proxy(*request)
                    model = denoise_adaptive.estimate_adaptive_model(proxy, workers=logical_cpus())
            log("picture_denoise_model", path=metadata.get("path"), route="library-exact-all-cores",
                edge=long_edge, workers=logical_cpus(), duration_ms=(time.perf_counter()-started)*1000)
            return with_noise_floor(model, floor).as_dict()
        return proxy_model(key, measure_library)
    return _adaptive_denoise_model(session_id, kind, long_edge, edit_revision, geometry_signature)


def _adaptive_denoise_model(session_id, kind, long_edge, edit_revision, geometry_signature, cached=True):
    """The adaptive denoise noise model: the source's own at full size, and
    below that measured on the proxy the WebGPU preview denoises at this size
    and geometry."""
    try:
        session = store.get(session_id)
        _check_revision(session.edit_revision, edit_revision)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc
    _guard_preview_resources(session, long_edge)
    authoritative_geometry = session.adjustments.shared.geometry.model_dump(mode="json")
    if geometry_signature is not None:
        try:
            requested_geometry = json.loads(geometry_signature)
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=400, detail="Invalid geometry signature.") from exc
        if requested_geometry != authoritative_geometry:
            raise HTTPException(status_code=409, detail="Stale geometry denoise request dropped.")
    request = (kind, long_edge, session.adjustments)
    authored = (kind == PreviewKind.SDR and session.render_cache.sdr_reference_image is not None
                and session.adjustments.sdr.use_authored_base)
    floor = scene_noise_floor(session, authored=authored, edge=long_edge)
    # At full size the picture's noise is the source's own, whatever the
    # geometry: one model per source, the one export measures, so a rotation or
    # a crop costs no new measurement and cannot move the result.
    native = session.render_cache.native_denoise_source(*request)
    if native is not None:
        image, source_epoch = native
        key = (session_id, "native", source_epoch, floor)
        measure = lambda: with_noise_floor(denoise_adaptive.estimate_adaptive_model(image), floor).as_dict()
        return proxy_model(key, measure) if cached else measure()
    # A smaller level is measured on the proxy the preview denoises, at this
    # size and geometry, so the picture never depends on which geometry was
    # seen first.
    source_epoch = session.render_cache.source_epoch
    key = (session_id, kind.value, long_edge, source_epoch, session.adjustments.sdr.use_authored_base,
           json.dumps(authoritative_geometry, sort_keys=True), floor)

    def measure() -> dict:
        revision = session.edit_revision
        is_current = lambda: session.edit_revision == revision and session.render_cache.source_epoch == source_epoch  # noqa: E731
        windows = session.render_cache.geometry_source_windows(*request, is_current=is_current)
        if windows is not None:
            model = denoise_adaptive.estimate_adaptive_model_from_windows(*windows)
        else:
            proxy, _working_space, _signature = session.render_cache.geometry_source_proxy(
                *request, is_current=is_current
            )
            model = denoise_adaptive.estimate_adaptive_model(np.asarray(proxy))
        return with_noise_floor(model, floor).as_dict()

    try:
        return proxy_model(key, measure) if cached else measure()
    except StaleRender:
        return JSONResponse(status_code=409, content={"detail": "Stale source mip request dropped."})



@app.get("/api/session/{session_id}/proxy-stream/{kind}")
def webgpu_proxy_stream(
    session_id: str,
    kind: PreviewKind,
    long_edge: int = Query(default=1600, ge=256, le=16384),
    format: str = Query(default="rgba16f", pattern="^(rgba16f|rgba32f)$"),
    edit_revision: int | None = Query(default=None, ge=0),
    geometry_signature: str | None = Query(default=None),
    perspective_draft_base: bool = Query(default=False),
) -> Response:
    """Stream one whole-frame GPU proxy as bounded row strips.

    The bytes are exactly those ``/proxy`` returns for the same request, so a
    client can choose the streaming route without changing what it uploads.
    Streaming exists for the transport, not the pixels: the first strip is
    encoded and sent while the rest of the frame is still being encoded, so the
    client's bounded staging ring can start copying immediately and the frame
    never has to exist as one image-sized response body on either side.
    """
    try:
        session = store.get(session_id)
        revision = session.edit_revision
        _check_revision(revision, edit_revision)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc
    epoch = session.render_cache.source_epoch
    adjustments = _perspective_draft_base(session, long_edge) if perspective_draft_base else session.adjustments
    native_stream = session.render_cache.native_source_stream(kind, long_edge, adjustments)
    if native_stream is None:
        _guard_preview_resources(session, long_edge)
    elif long_edge > FULL_PREVIEW_BASELINE_DIMENSION:
        source = native_stream[0]
        estimate = estimate_native_source_stream_resources(
            width=source.shape[1], height=source.shape[0], max_dimension=long_edge,
            resources=detect_memory_resources(), chunk_bytes=PROXY_STREAM_CHUNK_BYTES,
        )
        if not estimate.allowed:
            raise HTTPException(status_code=507, detail=estimate.reason)
    try:
        proxy, working_space, authoritative_geometry_signature = native_stream or session.render_cache.geometry_source_proxy(
            kind,
            long_edge,
            adjustments,
            is_current=lambda: session.edit_revision == revision and session.render_cache.source_epoch == epoch,
        )
    except StaleRender:
        return JSONResponse(status_code=409, content={"detail": "Stale source mip request dropped."})
    if geometry_signature is not None:
        try:
            requested_geometry = json.loads(geometry_signature)
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=400, detail="Invalid geometry signature.") from exc
        authoritative_geometry = adjustments.shared.geometry.model_dump(mode="json")
        if requested_geometry != authoritative_geometry:
            raise HTTPException(status_code=409, detail="Stale geometry proxy request dropped.")
        accepted_geometry_signature = geometry_signature
    else:
        accepted_geometry_signature = authoritative_geometry_signature

    height, width = proxy.shape[:2]
    pixel_format = rgba_proxy_pixel_format(proxy, prefer_half=format == "rgba16f")
    itemsize = 2 if pixel_format == "rgba16float" else 4
    bytes_per_row = ((width * 4 * itemsize + 255) // 256) * 256
    rows_per_chunk = max(1, min(height, PROXY_STREAM_CHUNK_BYTES // bytes_per_row))
    prefer_half = format == "rgba16f"

    def row_strips() -> Iterator[bytes]:
        for top in range(0, height, rows_per_chunk):
            # A superseded edit ends the body early; the client sees a short
            # stream and treats it as recoverable rather than as pixels.
            if session.edit_revision != revision or session.render_cache.source_epoch != epoch:
                return
            body, _stride = encode_rgba_proxy_rows(
                proxy,
                top,
                min(height, top + rows_per_chunk),
                prefer_half=prefer_half,
                pixel_format=pixel_format,
            )
            yield body

    source_state = "native" if native_stream is not None else session.render_cache.source_level_state(long_edge)
    if session.edit_revision != revision or session.render_cache.source_epoch != epoch:
        return JSONResponse(status_code=409, content={"detail": "Stale source mip request dropped."})
    native_width, native_height = session.render_cache.native_geometry_size(kind, adjustments)
    return StreamingResponse(
        row_strips(),
        media_type="application/octet-stream",
        headers={
            "X-Native-Output-Width": str(native_width),
            "X-Native-Output-Height": str(native_height),
            "X-Image-Width": str(width),
            "X-Image-Height": str(height),
            "X-Bytes-Per-Row": str(bytes_per_row),
            "X-Rows-Per-Chunk": str(rows_per_chunk),
            "X-Working-Space": working_space,
            "X-Pixel-Format": pixel_format,
            "X-Geometry-Signature": accepted_geometry_signature,
            "X-Edit-Revision": str(revision),
            "X-Source-Epoch": str(epoch),
            "X-Source-Level-State": source_state or "unknown",
        },
    )


@app.get("/api/session/{session_id}/source-tile/{kind}")
def webgpu_source_tile(
    session_id: str,
    kind: PreviewKind,
    x: int = Query(default=0, ge=0),
    y: int = Query(default=0, ge=0),
    width: int = Query(default=512, ge=1, le=8192),
    height: int = Query(default=512, ge=1, le=8192),
    halo: int = Query(default=0, ge=0, le=256),
    long_edge: int = Query(default=1600, ge=256),
    format: str = Query(default="rgba16f", pattern="^(rgba16f|rgba32f)$"),
    edit_revision: int | None = Query(default=None, ge=0),
    geometry_signature: str | None = Query(default=None),
    source_epoch: int | None = Query(default=None, ge=0),
    display_window: bool = Query(default=False),
) -> Response:
    """Serve one bounded post-geometry source tile.

    PRD 5.4: the request names a source epoch, a lane, a tier, a geometry
    signature, a core output rectangle, a halo, and a pixel format, and the
    response is bounded by the rectangle rather than by the image. There is no
    ``long_edge`` ceiling here because the response size no longer follows it.
    """
    try:
        session = store.get(session_id)
        _check_revision(session.edit_revision, edit_revision)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc

    if geometry_signature is not None:
        try:
            requested_geometry = json.loads(geometry_signature)
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=400, detail="Invalid geometry signature.") from exc
        if requested_geometry != session.adjustments.shared.geometry.model_dump(mode="json"):
            raise HTTPException(status_code=409, detail="Stale geometry tile request dropped.")

    revision = session.edit_revision
    # Bound a display-window request by the existing upload chunk, including
    # the caller's halo. The normal tile API retains its existing contract.
    if display_window and (width + 2 * halo) * (height + 2 * halo) * 8 > PROXY_STREAM_CHUNK_BYTES:
        raise HTTPException(status_code=422, detail="The display source window exceeds one upload chunk.")
    try:
        tile, working_space, authoritative_signature, placement = session.render_cache.geometry_source_tile(
            kind,
            long_edge,
            session.adjustments,
            (x, y, x + width, y + height),
            halo,
            is_current=lambda: session.edit_revision == revision,
            display_window=display_window,
        )
    except StaleRender:
        raise HTTPException(status_code=409, detail="Stale source tile request dropped.")
    except TileUnavailableError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    # A stale source must not be answered with pixels from the new one. The
    # epoch is read inside the cache alongside the image it produced.
    if source_epoch is not None and int(source_epoch) != int(placement["source_epoch"]):
        raise HTTPException(status_code=409, detail="Stale source epoch tile request dropped.")

    body, bytes_per_row, pixel_format = encode_rgba_proxy(tile, prefer_half=format == "rgba16f")
    delivered = placement["delivered"]
    core = placement["core"]
    source_state = "display-window" if placement["display_window"] else session.render_cache.source_level_state(long_edge)
    native_width, native_height = session.render_cache.native_geometry_size(kind, session.adjustments)
    return Response(
        content=body,
        media_type="application/octet-stream",
        headers={
            "X-Native-Output-Width": str(native_width),
            "X-Native-Output-Height": str(native_height),
            "X-Tile-X": str(delivered[0]),
            "X-Tile-Y": str(delivered[1]),
            "X-Tile-Width": str(delivered[2] - delivered[0]),
            "X-Tile-Height": str(delivered[3] - delivered[1]),
            "X-Core-X": str(core[0]),
            "X-Core-Y": str(core[1]),
            "X-Core-Width": str(core[2] - core[0]),
            "X-Core-Height": str(core[3] - core[1]),
            "X-Halo": str(placement["halo"]),
            "X-Output-Width": str(placement["output_width"]),
            "X-Output-Height": str(placement["output_height"]),
            "X-Resample-Stage": placement["resample_stage"],
            "X-Source-Epoch": str(placement["source_epoch"]),
            "X-Bytes-Per-Row": str(bytes_per_row),
            "X-Working-Space": working_space,
            "X-Pixel-Format": pixel_format,
            "X-Geometry-Signature": geometry_signature or authoritative_signature,
            "X-Edit-Revision": str(session.edit_revision),
            "X-Source-Level-State": source_state or "unknown",
        },
    )


@app.get("/api/session/{session_id}/source-luminance")
def webgpu_source_luminance(
    session_id: str,
    x: int = Query(default=0, ge=0),
    y: int = Query(default=0, ge=0),
    width: int = Query(default=512, ge=1, le=4096),
    height: int = Query(default=512, ge=1, le=4096),
    long_edge: int = Query(default=1600, ge=256),
    rotation: int = Query(default=0),
    flip_horizontal: bool = Query(default=False),
    flip_vertical: bool = Query(default=False),
    source_epoch: int | None = Query(default=None, ge=0),
) -> Response:
    """Serve scene luminance for one rectangle of the un-resampled source.

    A mask under straighten or perspective is finished in source space and
    then warped, as export does it. This is the source-space luminance that
    needs: quarter turn and flips only, one half-float per pixel, tight rows.
    """
    try:
        session = store.get(session_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if rotation not in (0, 90, 180, 270):
        raise HTTPException(status_code=400, detail="Invalid rotation.")
    geometry = GeometryAdjustments(
        rotation=rotation, flip_horizontal=flip_horizontal, flip_vertical=flip_vertical
    )
    luminance, delivered, size, epoch = session.render_cache.oriented_source_luminance(
        long_edge, geometry, (x, y, x + width, y + height)
    )
    # A stale source must not be answered with luminance from the new one.
    if source_epoch is not None and int(source_epoch) != int(epoch):
        raise HTTPException(status_code=409, detail="Stale source epoch luminance request dropped.")
    limit = float(np.finfo(np.float16).max)
    body = np.clip(luminance, -limit, limit).astype("<f2").tobytes()
    return Response(
        content=body,
        media_type="application/octet-stream",
        headers={
            "X-Tile-X": str(delivered[0]),
            "X-Tile-Y": str(delivered[1]),
            "X-Tile-Width": str(delivered[2] - delivered[0]),
            "X-Tile-Height": str(delivered[3] - delivered[1]),
            "X-Output-Width": str(size[0]),
            "X-Output-Height": str(size[1]),
            "X-Source-Epoch": str(epoch),
            "X-Pixel-Format": "r16float",
        },
    )


MASK_TILE_BATCH_MAGIC = b"HDRMTB1\n"


def _slice_mask_tile(
    mask: np.ndarray,
    x: int,
    y: int,
    width: int,
    height: int,
    halo: int,
    *,
    output_size: tuple[int, int] | None = None,
    origin: tuple[int, int] = (0, 0),
) -> tuple[dict[str, int], bytes] | None:
    """Slice one globally anchored tile out of a compiled mask.

    Returns the clamped tile/core geometry and the r8 payload, or ``None``
    when the requested rectangle lies entirely outside the compiled mask.
    Single-tile and batch transport share this so both answer with identical
    geometry for identical requests. ``mask`` may be a block of the output
    starting at ``origin``; ``output_size`` is then the whole output's
    ``(width, height)`` and the block must cover the tile and its halo.
    """
    output_height, output_width = mask.shape if output_size is None else (output_size[1], output_size[0])
    core_x0 = min(x, output_width)
    core_y0 = min(y, output_height)
    core_x1 = min(output_width, x + width)
    core_y1 = min(output_height, y + height)
    if core_x1 <= core_x0 or core_y1 <= core_y0:
        return None
    tile_x0 = max(0, core_x0 - halo)
    tile_y0 = max(0, core_y0 - halo)
    tile_x1 = min(output_width, core_x1 + halo)
    tile_y1 = min(output_height, core_y1 + halo)
    tile = np.ascontiguousarray(mask[tile_y0 - origin[1]:tile_y1 - origin[1], tile_x0 - origin[0]:tile_x1 - origin[0]])
    if tile.shape != (tile_y1 - tile_y0, tile_x1 - tile_x0):
        return None
    geometry = {
        "output_width": output_width,
        "output_height": output_height,
        "tile_x": tile_x0,
        "tile_y": tile_y0,
        "tile_width": tile_x1 - tile_x0,
        "tile_height": tile_y1 - tile_y0,
        "core_x": core_x0,
        "core_y": core_y0,
        "core_width": core_x1 - core_x0,
        "core_height": core_y1 - core_y0,
    }
    return geometry, tile.tobytes(order="C")


@app.get("/api/session/{session_id}/local-mask/{local_id}")
@_cancellable_mask_request
def local_mask_proxy(
    session_id: str,
    local_id: str,
    long_edge: int = Query(default=1600, ge=256, le=16384),
    edit_revision: int | None = Query(default=None, ge=0),
    geometry_signature: str | None = Query(default=None),
    spatial_only: bool = Query(default=False),
    mask_path: str | None = Query(default=None, pattern=r"^\d+(?:\.\d+)*$"),
) -> Response:
    session = _checked_edit_session(session_id, edit_revision)
    local = _checked_mask_local(session, local_id)
    _check_mask_geometry(session, geometry_signature)
    _guard_preview_resources(session, long_edge)
    selected_mask = _mask_expression_at_path(local.mask, mask_path)
    mask_source = local.model_copy(
        update={
            "id": f"{local.id}:{mask_path}" if mask_path else local.id,
            "mask": selected_mask,
        },
        deep=True,
    )
    timing = {}
    started = perf_counter()
    mask = _compile_current_mask(session, session.render_cache.compiled_local_mask,
        session.adjustments,
        mask_source,
        long_edge,
        spatial_only=spatial_only, timing=timing, expected_revision=edit_revision,
        identity=lambda: _committed_mask_identity(session, local_id, mask_path),
    )
    cpu_mask_ms = (perf_counter() - started) * 1000.0
    height, width = mask.shape
    return Response(
        content=mask.tobytes(order="C"),
        media_type="application/octet-stream",
        headers={
            **_mask_timing_headers(timing),
            **_mask_softness_headers(session, session.adjustments, selected_mask, mask, long_edge, spatial_only),
            "X-Image-Width": str(width),
            "X-Image-Height": str(height),
            "X-Pixel-Format": "r8unorm",
            "X-Local-Adjustment": local.id,
            "X-Mask-Path": mask_path or "root",
            "X-Geometry-Signature": geometry_signature or session.adjustments.shared.geometry.model_dump_json(),
            "X-CPU-Mask-Ms": f"{cpu_mask_ms:.3f}",
            "X-Mask-Content": "spatial" if spatial_only else "influence",
        },
    )


@app.get("/api/session/{session_id}/local-mask-tile/{local_id}")
@_cancellable_mask_request
def local_mask_tile_proxy(
    session_id: str,
    local_id: str,
    x: int = Query(default=0, ge=0),
    y: int = Query(default=0, ge=0),
    width: int = Query(default=512, ge=1, le=8192),
    height: int = Query(default=512, ge=1, le=8192),
    halo: int = Query(default=0, ge=0, le=2048),
    long_edge: int = Query(default=1600, ge=256, le=16384),
    edit_revision: int | None = Query(default=None, ge=0),
    geometry_signature: str | None = Query(default=None),
) -> Response:
    """Serve one globally anchored, bounded local-mask tile.

    Mask compilation remains authoritative and whole-image so feather peak
    normalization and Boolean graphs cannot change at tile edges.  Only the
    requested haloed rectangle crosses the browser boundary; this retires the
    old endpoint's 16,384-pixel transport ceiling without approximating mask
    semantics. Compilation is still bounded by the same hard request-dimension
    bound and resource guard as the whole-mask endpoint.
    """
    session = _checked_edit_session(session_id, edit_revision)
    local = _checked_mask_local(session, local_id)
    _check_mask_geometry(session, geometry_signature)
    _guard_preview_resources(session, long_edge)

    timing = {}
    started = perf_counter()
    mask = _compile_current_mask(session, session.render_cache.compiled_local_mask,
        session.adjustments,
        local,
        long_edge,
        spatial_only=True, timing=timing, expected_revision=edit_revision,
        identity=lambda: _committed_mask_identity(session, local_id, None),
    )
    sliced = _slice_mask_tile(mask, x, y, width, height, halo)
    if sliced is None:
        raise HTTPException(status_code=416, detail="Mask tile rectangle is outside the output.")
    geometry, payload = sliced
    cpu_mask_ms = (perf_counter() - started) * 1000.0
    return Response(
        content=payload,
        media_type="application/octet-stream",
        headers={
            **_mask_timing_headers(timing),
            "X-Tile-X": str(geometry["tile_x"]),
            "X-Tile-Y": str(geometry["tile_y"]),
            "X-Tile-Width": str(geometry["tile_width"]),
            "X-Tile-Height": str(geometry["tile_height"]),
            "X-Core-X": str(geometry["core_x"]),
            "X-Core-Y": str(geometry["core_y"]),
            "X-Core-Width": str(geometry["core_width"]),
            "X-Core-Height": str(geometry["core_height"]),
            "X-Halo": str(halo),
            "X-Output-Width": str(geometry["output_width"]),
            "X-Output-Height": str(geometry["output_height"]),
            "X-Pixel-Format": "r8unorm",
            "X-Local-Adjustment": local.id,
            "X-Geometry-Signature": geometry_signature or session.adjustments.shared.geometry.model_dump_json(),
            "X-Edit-Revision": str(session.edit_revision),
            "X-CPU-Mask-Ms": f"{cpu_mask_ms:.3f}",
            "X-Mask-Content": "spatial",
        },
    )


@contextmanager
def _reserve_mask_batch(working_bytes, available_bytes, check, read_headroom, *, allow_serial=False):
    global _mask_batch_reserved_bytes, _mask_batch_serial_active
    serial = False

    def keep_response(response_bytes):
        nonlocal working_bytes, serial
        global _mask_batch_reserved_bytes, _mask_batch_serial_active
        with _MASK_BATCH_CAPACITY:
            _mask_batch_reserved_bytes += response_bytes - working_bytes
            working_bytes = response_bytes
            if serial:
                _mask_batch_serial_active = serial = False
            _MASK_BATCH_CAPACITY.notify_all()

    with _MASK_BATCH_CAPACITY:
        while True:
            check()
            if not _mask_batch_serial_active:
                if _mask_batch_reserved_bytes + working_bytes <= (available_bytes or 0):
                    break
                if not _mask_batch_reserved_bytes:
                    if not allow_serial or working_bytes > _MASK_BATCH_SERIAL_LIMIT_BYTES:
                        raise HTTPException(status_code=507, detail="Not enough host memory for this mask batch.")
                    _mask_batch_serial_active = serial = True
                    break
            _MASK_BATCH_CAPACITY.wait(timeout=.05)
            available_bytes = read_headroom()
        _mask_batch_reserved_bytes += working_bytes
    try:
        yield keep_response
    finally:
        with _MASK_BATCH_CAPACITY:
            _mask_batch_reserved_bytes -= working_bytes
            if serial:
                _mask_batch_serial_active = False
            _MASK_BATCH_CAPACITY.notify_all()


class _ReservedMaskBatchResponse(Response):
    chunk_size = 256 * 1024

    def __init__(self, response):
        super().__init__(response.body, status_code=response.status_code, headers=response.headers)

    def release(self):
        self.body = b""
        self.reservation.close()

    async def __call__(self, scope, receive, send):
        try:
            await send({"type": "http.response.start", "status": self.status_code, "headers": self.raw_headers})
            for offset in range(0, len(self.body), self.chunk_size):
                await send({"type": "http.response.body", "body": self.body[offset:offset + self.chunk_size], "more_body": True})
            await send({"type": "http.response.body", "body": b""})
        finally:
            self.release()


@app.post("/api/session/{session_id}/local-mask-tiles")
@_cancellable_mask_request
def local_mask_tiles_batch_proxy(session_id: str, request: LocalMaskTileBatchRequest) -> Response:
    from .local_adjustments import brush_mask_working_bytes

    session = _checked_edit_session(session_id, request.edit_revision)
    _check_mask_geometry(session, request.geometry_signature)
    revision, epoch = session.edit_revision, session.render_cache.source_epoch
    adjustments = session.adjustments
    bounded_geometry = request.bounded_geometry and not geometry_is_identity(adjustments.shared.geometry)
    locals_by_id = {item.id: item for item in session.local_adjustments}
    bounds: dict[tuple[str, str | None], list[int]] = {}
    for tile in request.tiles:
        box = bounds.setdefault((tile.local_id, tile.mask_path), [tile.x - tile.halo, tile.y - tile.halo,
                                                                  tile.x + tile.width + tile.halo,
                                                                  tile.y + tile.height + tile.halo])
        box[0] = min(box[0], tile.x - tile.halo)
        box[1] = min(box[1], tile.y - tile.halo)
        box[2] = max(box[2], tile.x + tile.width + tile.halo)
        box[3] = max(box[3], tile.y + tile.height + tile.halo)
    plans = {}
    invalid = {}
    retained_bytes = retained_region_bytes = peak_scratch = 0
    estimate = _preview_resource_payload(session, request.long_edge)
    guarded_full_compile = False
    for identity, box in bounds.items():
        local_id, mask_path = identity
        local = locals_by_id.get(local_id)
        if local is None:
            continue
        try:
            expression = _mask_expression_at_path(local.mask, mask_path)
        except HTTPException as exc:
            invalid[identity] = str(exc.detail)
            continue
        rect = (max(0, box[0]), max(0, box[1]), box[2], box[3])
        plan = session.render_cache.local_mask_region_plan(adjustments, expression, request.long_edge, rect,
                                                          bounded_fallback=bounded_geometry)
        if plan is None:
            if not guarded_full_compile:
                _guard_preview_resources(session, request.long_edge)
                guarded_full_compile = True
            area = estimate["pixel_count"]
            scratch = estimate["estimated_peak_bytes"]
        else:
            size = plan[0]
            area = max(0, min(size[0], rect[2]) - rect[0]) * max(0, min(size[1], rect[3]) - rect[1])
            retained_region_bytes += area
            if retained_region_bytes > MAX_MASK_TILE_BATCH_BYTES:
                raise HTTPException(status_code=422, detail="The mask tiles span too much of the output.")
            scratch = max(0, plan[-1] - area)
        retained_bytes += area
        brush_scratch = brush_mask_working_bytes(expression) if area else 0
        peak_scratch = max(peak_scratch, scratch + brush_scratch)
        plans[identity] = (local.model_copy(update={"id": f"{local_id}:{mask_path}" if mask_path else local_id,
                                                    "mask": expression}), rect, plan)
    payload_bytes = sum((tile.width + 2 * tile.halo) * (tile.height + 2 * tile.halo) for tile in request.tiles)
    from .mask_work import checkpoint, request_work

    def check():
        if ((request.edit_revision is not None and request.edit_revision != revision)
                or session.edit_revision != revision or session.render_cache.source_epoch != epoch):
            raise HTTPException(status_code=409, detail="The edit or source changed while preparing mask tiles.")

    timing = {}
    with ExitStack() as reservation:
        with request_work(check, timing):
            keep_response = reservation.enter_context(_reserve_mask_batch(
                retained_bytes + peak_scratch + 4 * payload_bytes, estimate["safely_available_bytes"],
                checkpoint, lambda: _preview_resource_payload(session, request.long_edge)["safely_available_bytes"],
                allow_serial=request.long_edge <= FULL_PREVIEW_BASELINE_DIMENSION or not guarded_full_compile,
            ))
            response = _assemble_mask_tile_batch(session, request, adjustments, revision, locals_by_id, plans, invalid, timing)
        held_response = _ReservedMaskBatchResponse(response)
        # The compute scratch and compiled masks are gone. Keep charging the
        # body and one streaming slice until send finishes or disconnects.
        body_bytes = len(held_response.body)
        keep_response(body_bytes + min(body_bytes, held_response.chunk_size))
        held_response.reservation = reservation.pop_all()
        return held_response


def _assemble_mask_tile_batch(session, request, adjustments, revision, locals_by_id, plans, invalid, timing):
    compiled = {}
    regions = {}
    entries: list[dict[str, object]] = []
    payloads: list[bytes] = []
    started = perf_counter()
    for index, tile in enumerate(request.tiles):
        entry: dict[str, object] = {
            "index": index,
            "local_id": tile.local_id,
            "mask_path": tile.mask_path,
            "status": "ok",
            "error": None,
            "halo": tile.halo,
            "payload_length": 0,
        }
        local = locals_by_id.get(tile.local_id)
        if local is None:
            entry["status"] = "missing"
            entry["error"] = f"Local adjustment '{tile.local_id}' was not found."
            entries.append(entry)
            payloads.append(b"")
            continue
        identity = (tile.local_id, tile.mask_path)
        mask = compiled.get(identity)
        if mask is None and identity not in regions:
            if identity not in plans:
                entry["status"] = "invalid"
                entry["error"] = invalid[identity]
                entries.append(entry)
                payloads.append(b"")
                continue
            mask_source, rect, plan = plans[identity]
            if plan is not None:
                try:
                    region = session.render_cache.compiled_local_mask_region(
                        adjustments, mask_source, request.long_edge, rect, plan=plan)
                except StaleRender as exc:
                    raise HTTPException(status_code=409, detail=str(exc)) from exc
                regions[identity] = (region[0], region[1], rect[:2])
            else:
                mask = session.render_cache.compiled_local_mask(
                    adjustments, mask_source, request.long_edge, spatial_only=True)
                compiled[identity] = mask
        region = regions.get(identity)
        if region is not None:
            sliced = _slice_mask_tile(region[0], tile.x, tile.y, tile.width, tile.height, tile.halo,
                                      output_size=region[1], origin=region[2])
        else:
            sliced = _slice_mask_tile(mask, tile.x, tile.y, tile.width, tile.height, tile.halo)
        if sliced is None:
            entry["status"] = "outside"
            entry["error"] = "Mask tile rectangle is outside the output."
            entries.append(entry)
            payloads.append(b"")
            continue
        geometry, payload = sliced
        entry.update(geometry)
        entry["payload_length"] = len(payload)
        entries.append(entry)
        payloads.append(payload)

    manifest = {
        "version": 1,
        "long_edge": request.long_edge,
        "edit_revision": revision,
        "entries": entries,
    }
    manifest_bytes = json.dumps(manifest, separators=(",", ":")).encode("utf-8")
    frames = b"".join(struct.pack("<I", len(payload)) + payload for payload in payloads)
    body = MASK_TILE_BATCH_MAGIC + struct.pack("<II", len(entries), len(manifest_bytes)) + manifest_bytes + frames
    cpu_mask_ms = (perf_counter() - started) * 1000.0
    return Response(
        content=body,
        media_type="application/octet-stream",
        headers={
            **_mask_timing_headers(timing),
            "X-Mask-Batch-Entries": str(len(entries)),
            "X-Mask-Batch-Bytes": str(len(body)),
            "X-Mask-Batch-Compiles": str(len(compiled)),
            "X-Mask-Batch-Regions": str(sum(1 for region in regions.values() if region is not None)),
            "X-Edit-Revision": str(revision),
            "X-CPU-Mask-Ms": f"{cpu_mask_ms:.3f}",
        },
    )


@app.post("/api/session/{session_id}/local-mask/{local_id}/bitmap-verdict")
def local_mask_bitmap_verdict(session_id: str, local_id: str, request: LocalMaskBitmapVerdictRequest) -> Response:
    """Judge one small GPU bitmap; never prepare image pixels or compile a mask."""
    try:
        data = base64.b64decode(request.bitmap, validate=True)
    except (ValueError, binascii.Error) as exc:
        raise HTTPException(status_code=400, detail="Invalid GPU mask bitmap.") from exc
    return _gpu_bitmap_verdict(session_id, local_id, request, data)


@app.post("/api/session/{session_id}/local-mask/{local_id}/bitmap-verdict-raw")
async def local_mask_bitmap_verdict_raw(session_id: str, local_id: str, request: Request) -> Response:
    """Length-prefixed UTF-8 metadata followed by bounded unencoded R8 bytes."""
    chunks = bytearray()
    async for chunk in request.stream():
        chunks.extend(chunk)
        if len(chunks) > 3200 * 3200 + 1024 * 1024 + 4:
            raise HTTPException(status_code=413, detail="GPU mask payload exceeds its bounded budget.")
    if len(chunks) < 4:
        raise HTTPException(status_code=400, detail="Missing GPU mask metadata.")
    size = struct.unpack_from("<I", chunks)[0]
    if not 0 < size <= 1024 * 1024 or size + 4 > len(chunks):
        raise HTTPException(status_code=400, detail="Invalid GPU mask metadata length.")
    try:
        metadata = json.loads(chunks[4:4 + size])
        verdict = LocalMaskBitmapVerdictRequest.model_validate({**metadata, "bitmap": ""})
    except (ValueError, TypeError, ValidationError) as exc:
        raise HTTPException(status_code=400, detail="Invalid GPU mask metadata.") from exc
    return await run_in_threadpool(_gpu_bitmap_verdict, session_id, local_id, verdict, bytes(chunks[4 + size:]))


def _gpu_bitmap_verdict(session_id: str, local_id: str, request: LocalMaskBitmapVerdictRequest, data: bytes) -> Response:
    session = _checked_edit_session(session_id, request.edit_revision)
    _checked_mask_local(session, local_id)
    _check_mask_geometry(session, request.geometry_signature)
    width, height = downsample_target_dimensions(session.source.width, session.source.height, request.long_edge)
    expected = geometry_output_dimensions(width, height, session.adjustments.shared.geometry)
    if expected != (request.width, request.height):
        raise HTTPException(status_code=400, detail="GPU mask bitmap dimensions do not match the source.")
    if len(data) != request.width * request.height:
        raise HTTPException(status_code=400, detail="GPU mask bitmap byte count does not match its dimensions.")
    bitmap = np.frombuffer(data, dtype=np.uint8).reshape(request.height, request.width)
    classification_started = time.perf_counter()
    headers = _mask_softness_headers(session, session.adjustments, request.mask, bitmap, request.long_edge, True,
                                     gpu_bitmap=True)
    return Response(headers={**headers, "X-Geometry-Signature": request.geometry_signature,
                             "X-Mask-Classification-Ms": f"{(time.perf_counter()-classification_started)*1000:.3f}"})


@app.post("/api/session/{session_id}/local-mask/{local_id}/preview")
@_cancellable_mask_request
def local_mask_preview_proxy(
    session_id: str,
    local_id: str,
    request: LocalMaskPreviewRequest,
) -> Response:
    """Compile a live mask-control draft without changing edit history."""
    session = _checked_edit_session(session_id, request.edit_revision)
    _checked_mask_local(session, local_id)
    if request.adjustments is None:
        _check_mask_geometry(session, request.geometry_signature)
    _guard_preview_resources(session, request.long_edge)
    timing = {}
    started = perf_counter()
    mask = _compile_current_mask(session, session.render_cache.compiled_mask_draft,
        request.adjustments or session.adjustments,
        request.mask,
        request.long_edge, timing=timing, expected_revision=request.edit_revision,
    )
    cpu_mask_ms = (perf_counter() - started) * 1000.0
    height, width = mask.shape
    return Response(
        content=mask.tobytes(order="C"),
        media_type="application/octet-stream",
        headers={
            **_mask_timing_headers(timing),
            **_mask_softness_headers(
                session, request.adjustments or session.adjustments, request.mask, mask, request.long_edge, True,
            ),
            "X-Image-Width": str(width),
            "X-Image-Height": str(height),
            "X-Pixel-Format": "r8unorm",
            "X-Local-Adjustment": local_id,
            "X-Mask-Preview": "draft",
            "X-Geometry-Signature": request.geometry_signature
            or (request.adjustments or session.adjustments).shared.geometry.model_dump_json(),
            "X-CPU-Mask-Ms": f"{cpu_mask_ms:.3f}",
        },
    )


@app.post(
    "/api/session/{session_id}/geometry-map",
    response_model=GeometryMapResponse,
)
def geometry_map(session_id: str, request: GeometryMapRequest) -> GeometryMapResponse:
    """Calculate frame dimensions and two small matrices without fetching pixels."""
    try:
        session = store.get(session_id)
        _check_revision(session.edit_revision, request.edit_revision)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc
    adjustments = request.adjustments or session.adjustments
    output_to_source, source_to_output, width, height = session.render_cache.geometry_map(
        adjustments,
        request.long_edge,
    )
    full_width, full_height = geometry_output_dimensions(session.source.width, session.source.height, adjustments.shared.geometry)
    return GeometryMapResponse(
        geometry_signature=adjustments.shared.geometry.model_dump_json(),
        output_to_source=list(output_to_source),
        source_to_output=list(source_to_output),
        output_width=width,
        output_height=height,
        full_output_width=full_width,
        full_output_height=full_height,
    )


@app.post(
    "/api/session/{session_id}/perspective-solve",
    response_model=PerspectiveSolveResponse,
)
def perspective_solve(session_id: str, request: PerspectiveSolveRequest) -> PerspectiveSolveResponse:
    """Solve a manual guided correction without mutating session state."""
    try:
        session = store.get(session_id)
        _check_revision(session.edit_revision, request.edit_revision)
        source, _working_space = session.render_cache.source_proxy(PreviewKind.HDR, 512)
        horizontal, vertical, perspective_rotate, residual = solve_perspective_guides(
            source.shape[1],
            source.shape[0],
            request.adjustments.shared.geometry,
            request.vertical_guides,
            request.horizontal_guides,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    solved_geometry = request.adjustments.shared.geometry.model_copy(update={
        "perspective_horizontal": horizontal,
        "perspective_vertical": vertical,
        "perspective_rotate": perspective_rotate,
    })
    return PerspectiveSolveResponse(
        perspective_horizontal=horizontal,
        perspective_vertical=vertical,
        perspective_rotate=perspective_rotate,
        residual_degrees=residual,
        guide_transform=list(perspective_guide_transform(
            source.shape[1], source.shape[0], request.adjustments.shared.geometry, solved_geometry,
        )),
    )


@app.post(
    "/api/session/{session_id}/local-luminance-sample",
    response_model=LocalLuminanceSampleResponse,
)
def local_luminance_sample(
    session_id: str,
    request: LocalLuminanceSampleRequest,
) -> LocalLuminanceSampleResponse:
    try:
        session = store.get(session_id)
        _check_revision(session.edit_revision, request.edit_revision)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc
    _guard_preview_resources(session, request.long_edge)
    low, high, center, count = session.render_cache.sample_luminance(
        session.adjustments,
        request.points,
        request.long_edge,
    )
    return LocalLuminanceSampleResponse(
        low_ev=low,
        high_ev=high,
        center_ev=center,
        sample_count=count,
    )


@app.post("/api/session/{session_id}/local-hue-sample")
def local_hue_sample(session_id: str, request: LocalLuminanceSampleRequest):
    try:
        session = store.get(session_id)
        _check_revision(session.edit_revision, request.edit_revision)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc
    _guard_preview_resources(session, request.long_edge)
    try:
        return session.render_cache.sample_hue(session.adjustments, request.points, request.long_edge, request.lane)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/api/session/{session_id}/hsl-sample")
def hsl_sample(session_id: str, request: HSLSampleRequest):
    try:
        session = store.get(session_id)
        _check_revision(session.edit_revision, request.edit_revision)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc
    _guard_preview_resources(session, request.long_edge)
    try:
        micro = None
        if request.denoise_controls is not None and request.denoise_controls.method == "micro_grain":
            controls = _eligible_preview_micro_controls(session, request.lane, request.adjustments,
                                                       request.denoise_controls)
            if controls is not None:
                micro = (session, controls)
        return sample_stage(session.render_cache, request, micro_preview=micro)
    except StaleRender as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/session/{session_id}/diagnostics")
def session_diagnostics(session_id: str) -> dict[str, object]:
    try:
        session = store.get(session_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"render_cache": session.render_cache.diagnostics()}


# The clock of each running single-photo export, for its progress bar.
_live_exports: dict[str, object] = {}
_live_exports_lock = Lock()


@app.get("/api/session/{session_id}/export/progress")
def export_progress(session_id: str) -> dict:
    """Fraction, stage label and seconds left of this photo's running export."""
    with _live_exports_lock:
        clock = _live_exports.get(session_id)
    progress = getattr(clock, "progress", None)
    if progress is None:
        return {"running": clock is not None, "fraction": 0.0, "label": None, "eta_s": None}
    return {"running": True, **progress.snapshot()}


@app.post("/api/session/{session_id}/export")
def export(session_id: str, settings: ExportSettings):
    try:
        session = store.get(session_id)
        _check_revision(session.edit_revision, settings.edit_revision)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc

    backend = get_export_backends().get(settings.format)
    if backend is None:
        raise HTTPException(status_code=400, detail=f"Unsupported export format: {settings.format}")
    if session.metadata.get("experimental_dng_import"):
        from .resource_preflight import detect_memory_resources, estimate_resources

        height, width = session.image.shape[:2]
        finishing = settings.output_finishing
        if finishing.resize_mode == "long_edge" and finishing.long_edge:
            scale = min(1.0, float(finishing.long_edge) / max(width, height))
            width, height = max(1, round(width * scale)), max(1, round(height * scale))
        elif finishing.resize_mode == "fit" and finishing.width and finishing.height:
            scale = min(1.0, finishing.width / width, finishing.height / height)
            width, height = max(1, round(width * scale)), max(1, round(height * scale))
        estimate = estimate_resources(
            width=width,
            height=height,
            samples=3,
            bytes_per_sample=4,
            resources=detect_memory_resources(),
        )
        error = estimate.export_error(width, height)
        if error is not None:
            return JSONResponse(
                status_code=507,
                content=ExportResponse(
                    accepted=False,
                    backend=getattr(backend, "name", settings.format),
                    message=error,
                    output_path=settings.output_path,
                ).model_dump(),
            )
    if desktop_authoring_secret:
        try:
            if not settings.path_grant:
                raise ValueError("Choose an export filename using the desktop Save dialog.")
            granted_path = desktop_path_grants.resolve(settings.path_grant, "export-file")
            if settings.output_path and Path(settings.output_path).expanduser().resolve(strict=False) != granted_path:
                raise ValueError("The export filename does not match the desktop selection.")
            expected_suffix = _EXPORT_SUFFIXES.get(settings.format)
            if expected_suffix is not None and granted_path.suffix.lower() != expected_suffix:
                raise ValueError(
                    f"The selected filename must end in {expected_suffix} for {settings.format} export."
                )
            settings = settings.model_copy(update={"output_path": str(granted_path)})
            if settings.overwrite and settings.overwrite_target is not None and granted_path.exists():
                if not _matches_approved_export_target(granted_path, settings.overwrite_target):
                    # Native approval applied to a different file. Let the
                    # exporter raise the normal authoritative overwrite prompt.
                    settings = settings.model_copy(update={"overwrite": False, "overwrite_target": None})
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    try:
        export_started = perf_counter()
        from .delivery import delivery_diagnostics
        from .export_timing import export_clock
        with delivery_diagnostics("export", session.source_path), export_clock() as clock:
            with _live_exports_lock:
                _live_exports[session_id] = clock
            try:
                result = backend.export(session, settings)
            finally:
                with _live_exports_lock:
                    if _live_exports.get(session_id) is clock:
                        _live_exports.pop(session_id)
        from .batch_export import _log_export_timing
        _log_export_timing(clock, result, {"path": str(session.source_path)}, settings.format)
    except ExportOverwriteRequired as exc:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "overwrite_required",
                "message": f"A file named {exc.output_path.name} already exists. Replace it?",
                "output_path": str(exc.output_path),
                "overwrite_target": exc.overwrite_target.model_dump() if exc.overwrite_target is not None else None,
            },
        ) from exc
    result.timings_ms.setdefault("total", round((perf_counter() - export_started) * 1000.0, 3))
    from .diagnostics import log as diagnostic
    diagnostic("export", "delivery_result", route=result.renderer if result.accepted else "refused",
               reason=("delivery_completed" if result.accepted else "encoding_failed"),
               level="info" if result.accepted else "error", format=settings.format, duration_ms=result.timings_ms["total"])
    if not result.accepted:
        return JSONResponse(status_code=501, content=result.model_dump())
    return result


@app.post("/api/session/{session_id}/proof/artifact", response_model=ProofArtifactResponse)
def create_proof_artifact(session_id: str, request: ProofArtifactRequest) -> ProofArtifactResponse:
    try:
        session, adjustments = _resolve_edit_request(session_id, request.adjustments, request.edit_revision)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RevisionConflictError as exc:
        raise _revision_conflict(exc) from exc
    backend = get_export_backends().get(request.format)
    if backend is None:
        raise HTTPException(status_code=400, detail=f"Unsupported proof format: {request.format}")
    try:
        from .delivery import delivery_diagnostics
        with delivery_diagnostics("proof", session.source_path):
            result = proof_store.create(session, request.model_copy(update={"adjustments": adjustments}), backend)
        from .diagnostics import log as diagnostic
        diagnostic("proof", "delivery_result", route=result.renderer,
                   reason="proof_artifact_available", format=request.format)
        return result
    except KeyError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=501, detail=str(exc)) from exc


class ProofFileResponse(FileResponse):
    def __init__(self, path: Path, release: Callable[[], None], **kwargs):
        super().__init__(path, **kwargs)
        self._release = release

    async def __call__(self, scope, receive, send):
        try:
            # A server-side path handoff could open the file after this lease
            # releases. Stream it directly, including for ranged requests.
            if "http.response.pathsend" in scope.get("extensions", {}):
                scope = {**scope, "extensions": {key: value for key, value in scope["extensions"].items()
                                                 if key != "http.response.pathsend"}}
            await super().__call__(scope, receive, send)
        finally:
            self._release()


@app.get("/api/proof/artifact/{artifact_name}")
def proof_artifact(artifact_name: str, mime: str | None = Query(default=None)) -> FileResponse:
    artifact_id = Path(artifact_name).stem
    try:
        artifact, release = proof_store.lease_artifact(artifact_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    media_type = "application/octet-stream" if mime == "wrong" else artifact.media_type
    return ProofFileResponse(
        artifact.path,
        release,
        media_type=media_type,
        headers={
            "Cache-Control": "public, max-age=31536000, immutable",
            "ETag": f'"{artifact.sha256}"',
            "X-Content-SHA256": artifact.sha256,
            "X-HDR-Finisher-Format": artifact.format,
        },
    )


@app.post("/api/proof/external/{artifact_id}")
def create_external_proof_url(artifact_id: str) -> dict[str, str]:
    owner = proof_store
    try:
        artifact, release = owner.lease_artifact(artifact_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    token = secrets.token_urlsafe(24)
    path = artifact.path
    with _external_proof_lock:
        external_proof_tokens[token] = ExternalProofLink(
            path, artifact.format, artifact.media_type, _external_proof_now() + 15 * 60,
            lambda: owner.lease_file(path), release,
        )
        _schedule_proof_link_expiry()
    return {"url": f"/proof/{token}"}


def _schedule_proof_link_expiry():
    global _external_proof_timer
    if _external_proof_timer is None and external_proof_tokens:
        next_expiry = min(link.expires for link in external_proof_tokens.values())
        _external_proof_timer = Timer(max(0, next_expiry - _external_proof_now()), _expire_external_proof_links)
        _external_proof_timer.daemon = True
        _external_proof_timer.start()


def _expire_external_proof_links():
    global _external_proof_timer
    with _external_proof_lock:
        _external_proof_timer = None
        now = _external_proof_now()
        for token, link in list(external_proof_tokens.items()):
            if link.expires <= now:
                external_proof_tokens.pop(token).release()
        _schedule_proof_link_expiry()


def _external_proof_link(token: str) -> ExternalProofLink:
    # Call under the token lock so expiry cannot release the parent lease
    # between checking a link and acquiring a download lease from it.
    link = external_proof_tokens.get(token)
    if link is not None and link.expires > _external_proof_now():
        return link
    if link is not None:
        external_proof_tokens.pop(token).release()
    raise HTTPException(status_code=404, detail="This proof link has expired.")


@app.get("/proof/{token}")
def external_proof_page(token: str) -> HTMLResponse:
    with _external_proof_lock:
        link = _external_proof_link(token)
    label = "AVIF gain map" if link.format == "avif_gain_map" else "JPEG Ultra HDR"
    html = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>HDR Finisher Delivery Proof</title><style>
html,body{{margin:0;min-height:100%;background:#0d1011;color:#eef2f2;font:14px system-ui,sans-serif}}
main{{display:grid;min-height:100vh;place-items:center;padding:24px;box-sizing:border-box}}
figure{{margin:0;max-width:100%;text-align:center}}img{{display:block;max-width:100%;max-height:calc(100vh - 90px);object-fit:contain}}
figcaption{{padding-top:12px;color:#b9c3c3}}
</style></head><body><main><figure><img src="/proof/{token}/media" alt="HDR Finisher delivery proof">
<figcaption>{label} · read-only browser proof · link expires after 15 minutes</figcaption></figure></main></body></html>"""
    return HTMLResponse(html, headers={"Cache-Control": "no-store"})


@app.get("/proof/{token}/media")
def external_proof_media(token: str) -> FileResponse:
    with _external_proof_lock:
        link = _external_proof_link(token)
        release = link.retain()
    return ProofFileResponse(link.path, release, media_type=link.media_type, filename=link.path.name,
                             headers={"Cache-Control": "no-store"})


@app.post("/api/proof/matrix", response_model=ProofMatrixResponse)
def proof_matrix(request: ProofMatrixRequest) -> ProofMatrixResponse:
    try:
        return proof_store.matrix(request.artifact_id, request.display_headroom)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=501, detail=str(exc)) from exc


@app.post("/api/proof/reconstruction", response_model=ProofReconstructionResponse)
def proof_reconstruction(request: ProofReconstructionRequest) -> ProofReconstructionResponse:
    telemetry = probe_displays()
    displays = telemetry.get("displays")
    try:
        return proof_store.reconstruction(request, displays if isinstance(displays, list) else [])
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=501, detail=str(exc)) from exc


@app.get("/api/proof/tile/{tile_name}")
def proof_tile(tile_name: str) -> FileResponse:
    tile_id = Path(tile_name).stem
    try:
        tile, release = proof_store.lease_tile(tile_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return ProofFileResponse(
        tile.path,
        release,
        media_type=tile.media_type,
        headers={"Cache-Control": "public, max-age=31536000, immutable", "ETag": f'"{tile.tile_id}"'},
    )


@app.get("/api/display")
def display_telemetry() -> dict[str, object]:
    return probe_displays()


@app.get("/api/proof/test-pattern")
def delivery_test_pattern() -> Response:
    try:
        import tifffile
        from io import BytesIO

        buffer = BytesIO()
        tifffile.imwrite(buffer, build_delivery_proof_pattern(), photometric="rgb")
        return Response(
            content=buffer.getvalue(),
            media_type="image/tiff",
            headers={"Content-Disposition": 'inline; filename="hdr_delivery_proof_pattern.tiff"'},
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not generate the delivery test pattern: {exc}") from exc


@app.post("/api/export-directory")
def export_directory(request: DirectoryPickRequest) -> DirectoryPickResponse:
    try:
        directory = pick_directory(request.initial_directory)
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    return DirectoryPickResponse(directory=directory)


@app.get("/api/export-directory/default", response_model=DirectoryPickResponse)
def default_export_directory() -> DirectoryPickResponse:
    EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
    return DirectoryPickResponse(directory=str(EXPORTS_DIR.resolve()))


@app.get("/api/export-directories")
def list_export_directories(path: str | None = Query(default=None)) -> dict[str, object]:
    requested = Path(path).expanduser() if path else EXPORTS_DIR
    try:
        current = requested.resolve(strict=True)
    except (OSError, RuntimeError) as exc:
        raise HTTPException(status_code=400, detail=f"Folder is not available: {requested}") from exc
    if not current.is_dir():
        raise HTTPException(status_code=400, detail=f"Not a folder: {current}")
    try:
        entries = []
        for child in sorted(current.iterdir(), key=lambda candidate: (not candidate.is_dir(), candidate.name.casefold())):
            if child.is_dir():
                entries.append({"name": child.name, "path": str(child.resolve()), "kind": "directory"})
            elif child.is_file():
                entries.append({"name": child.name, "path": str(child.resolve()), "kind": "file"})
    except OSError as exc:
        raise HTTPException(status_code=400, detail=f"Could not read folder: {current}") from exc
    parent = None if current.parent == current else str(current.parent)
    directories = [entry for entry in entries if entry["kind"] == "directory"]
    return {"current": str(current), "parent": parent, "entries": entries, "directories": directories}


@app.get("/api/media-browser")
def media_browser(path: str | None = Query(default=None), mode: str = Query(default="source")) -> dict[str, object]:
    try:
        return media_browser_store.list_directory(path, mode)
    except MediaBrowserError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


class LibraryPauseRequest(BaseModel):
    reason: Literal["grading", "export", "manual", "grade-foreground"]
    paused: bool
    action: str = "client hold changed"
    grade_active: bool | None = None
    owner: str | None = None
    version: int | None = None


@app.get("/api/library-worker/status")
def library_worker_status() -> dict[str, object]:
    return library_worker.status()


@app.post("/api/library-worker/pause")
def pause_library_worker(request: LibraryPauseRequest) -> dict[str, object]:
    if request.reason == "grade-foreground":
        from .library_scheduler import scheduler
        try:
            scheduler.update_foreground(request.owner, request.version, request.paused)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        return scheduler.foreground_snapshot()
    if request.reason == "grading" and request.grade_active is not None:
        library_worker.grade_active(request.grade_active)
    library_worker.pause(f"client:{request.reason}", request.paused, action=request.action)
    return library_worker.status()


@app.get("/api/media-browser/folder-peek")
async def media_browser_folder_peek(request: Request, path: str = Query()) -> dict[str, object]:
    cancel_event = Event()
    task = asyncio.create_task(run_in_threadpool(media_browser_store.folder_peek, path, cancel_event=cancel_event))
    try:
        while not task.done():
            await asyncio.wait([task], timeout=0.1)
            if await request.is_disconnected():
                cancel_event.set()
                await asyncio.gather(task, return_exceptions=True)
                raise HTTPException(status_code=499, detail="Folder peek cancelled.")
        return task.result()
    except (MediaBrowserError, OSError, RuntimeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        cancel_event.set()


@app.get("/api/media-browser/thumbnail")
async def media_browser_thumbnail(request: Request, path: str = Query(), size: int = Query(default=256, ge=64, le=512), embedded_only: bool = Query(default=False)) -> Response:
    cancel_event = Event()
    task = asyncio.create_task(run_in_threadpool(media_browser_store.thumbnail, path, size, embedded_only=embedded_only, cancel_event=cancel_event))
    try:
        while not task.done():
            done, _pending = await asyncio.wait([task], timeout=0.1)
            if not done and library_worker.status()["paused"]:
                # A paused request must not occupy all six browser connections
                # and prevent the grading request that would release the pause.
                cancel_event.set()
                await asyncio.gather(task, return_exceptions=True)
                return JSONResponse(status_code=202, content={"detail": "thumbnail_pending"},
                                    headers={"Retry-After": "0.1", "Cache-Control": "no-store"})
            if not done and await request.is_disconnected():
                cancel_event.set()
                await asyncio.gather(task, return_exceptions=True)
                raise HTTPException(status_code=499, detail="Thumbnail request cancelled.")
        thumbnail = task.result()
    except MediaBrowserInterpretationRequired as exc:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "interpretation_required",
                "message": str(exc),
                "reason": exc.reason,
                "profile_name": exc.profile_name,
            },
        ) from exc
    except (MediaBrowserError, OSError, RuntimeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        cancel_event.set()
        if not task.done():
            task.cancel()
    return FileResponse(thumbnail, media_type="image/jpeg", headers={"Cache-Control": "private, no-cache"})


# Saved browser locations are shortcuts in the file browsers only. Library
# pinned folders change through /api/library/pins, which also updates the
# Library's photo membership.
@app.get("/api/media-browser/locations")
def media_browser_saved_locations() -> dict[str, object]:
    return {"saved_locations": media_browser_store.saved_locations()}


@app.post("/api/media-browser/locations")
def add_media_browser_location(request: FavoritePathRequest) -> dict[str, object]:
    try:
        return {"saved_locations": media_browser_store.add_location(request.path)}
    except MediaBrowserError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/media-browser/locations/remove")
def remove_media_browser_location(request: FavoritePathRequest) -> dict[str, object]:
    return {"saved_locations": media_browser_store.remove_location(request.path)}


@app.post("/api/media-browser/recents")
def record_media_browser_import(request: FavoritePathRequest) -> dict[str, object]:
    try:
        return {"recents": media_browser_store.record_import(request.path)}
    except MediaBrowserError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/lens-profiles")
def lens_profiles(q: str | None = Query(default=None), limit: int = Query(default=250, ge=1, le=1000)) -> dict[str, object]:
    profiles = [profile.as_dict() for profile in list_lens_profiles(q, limit)]
    return {"profiles": profiles, "available": get_capabilities()["lens_correction"].status == "available"}


def _asset_version() -> str:
    """Version the static asset URLs by content timestamp.

    Pinning the query to APP_VERSION alone meant an edited stylesheet or script
    kept the same URL, so browsers served the previous copy from cache until the
    app version changed. Folding in the newest frontend mtime gives every edit a
    fresh URL without touching the release version.
    """
    newest = 0.0
    for asset in FRONTEND_DIR.glob("*"):
        if asset.suffix in {".css", ".js"}:
            try:
                newest = max(newest, asset.stat().st_mtime)
            except OSError:
                continue
    return f"{APP_VERSION}-{int(newest)}" if newest else APP_VERSION


@app.get("/")
def root() -> HTMLResponse:
    html = (FRONTEND_DIR / "index.html").read_text(encoding="utf-8")
    html = html.replace("__HDR_FINISHER_ASSET_VERSION__", _asset_version())
    return HTMLResponse(content=html, headers={"Cache-Control": "no-store"})


@app.get("/library")
def library_page() -> HTMLResponse:
    html = (FRONTEND_DIR / "photo-library.html").read_text(encoding="utf-8")
    return HTMLResponse(content=html.replace("__HDR_FINISHER_ASSET_VERSION__", _asset_version()),
                        headers={"Cache-Control": "no-store"})


@app.get("/denoise-quality.js")
def denoise_quality_script() -> Response:
    options = json.dumps({"colourReference": denoise_quality.colour_reference()})
    return Response(f"window.HDRDenoiseQuality = Object.freeze({options});", media_type="application/javascript",
                    headers={"Cache-Control": "no-store"})


@app.get("/launcher")
def launcher() -> HTMLResponse:
    html = (FRONTEND_DIR / "launcher.html").read_text(encoding="utf-8")
    return HTMLResponse(content=html.replace("__HDR_FINISHER_VERSION__", APP_VERSION))


def run() -> None:
    uvicorn.run("hdr_finisher.main:app", host=DEFAULT_HOST, port=DEFAULT_PORT, reload=False)


if __name__ == "__main__":
    run()
