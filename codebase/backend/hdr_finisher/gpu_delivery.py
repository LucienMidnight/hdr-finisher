"""Memory pixel handoff between workers and the hidden Electron renderer.

Only the backend creates the spool. HTTP clients get opaque job IDs, never
filesystem paths. A worker publishes complete inputs atomically; both lanes
succeed together or the ordinary CPU graph renders both.
"""
from __future__ import annotations
import atexit
import asyncio
from collections import OrderedDict
from concurrent.futures import CancelledError
from contextlib import ExitStack
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import tempfile
import time
from types import SimpleNamespace
from typing import NamedTuple
from uuid import uuid4
from threading import RLock
from functools import wraps
from weakref import finalize
import numpy as np
from fastapi import APIRouter, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, StreamingResponse
from starlette.requests import ClientDisconnect
from .color_context import RenderColorContext
from .desktop_security import secret_matches
from .export_timing import stage as _timed_stage
from .models import AdjustmentState, DenoiseDocumentSettings, LocalAdjustment
from .projects import validate_saved
from .render_cache import SessionRenderCache
from .delivery_memory import DeliveryMemory

ROOT_ENV = "HDR_FINISHER_GPU_DELIVERY_SPOOL"
GRAIN_TRIAL_ENV = "HDR_FINISHER_GPU_GRAIN_DELIVERY"
STREAMED_TRIAL_ENV = "HDR_FINISHER_GPU_STREAMED_DELIVERY"
NEO_STRIPS_REASON = "CPU strips selected to limit memory use on this 8 GB MacBook Neo."
STREAMED_HOST_BYTES = 160 * 1024**2
STREAMED_WRITE_ROWS = 32
# Each native 18 MP RGBA32F upload is 288 MB. Electron
# can retain several of these bodies across consecutive saves and Proof.
GAIN_MAP_ROW_PIXELS = 18_000_000
GRAIN_COLUMNS, GRAIN_ROWS = 4096, 512
DEEP_CLEAN_STREAM_ROWS = 64
ROW_FILE_MAX_BYTES = 16 * 1024**2
ROW_FILE_MAX_ROWS = 256
VALIDATION_ROWS = 128
# Finish unpacks RGB * alpha from RGBA16F. The second resize pass clamps
# each channel back to that input range. An uncapped output only floors
# at zero, and framing uses a picker color (at most diffuse white).
HDR_FINISH_MAX = 65504.0 ** 2
# HDR sharpen scales the signed channels by targetY/y only for y > 1e-7.
# targetY <= .18 * 2^16. Round the bound outward for WGSL f32: exp2 at
# +16 allows 35 ULP, then one multiply, divide (2.5 ULP) and final multiply.
HDR_SHARP_FINISH_MAX = HDR_FINISH_MAX * (.18 * 2**16 / 1e-7) * (1 + 2**-17)
INVALID_ANCHOR = "GPU delivery returned an invalid SDR Peak Fit anchor."
STREAMED_DEFAULT_MAX_PIXELS = 5202 * 3464
_sessions = {}
_borrowed_sources = {}
_deep_clean_fit_sources = {}
_router_pid = None
_lock = RLock()
_clients = {}
_activity = {"until": 0., "bytes": 0, "budget": 536870912}


class _CachedPair(NamedTuple):
    signature: bytes
    images: dict | None
    record: dict
    memory_refused: bool
    mate_is_proof: bool | None
    invalid_delivery: bool = False
    preempted: bool = False

    @property
    def temporary_fallback(self) -> bool:
        return self.memory_refused or self.preempted


# One priority step per this many seconds of waiting. Visible Library pictures
# (15) still go before export (20), but an export waits at most about 25 s.
AGING_SECONDS_PER_STEP = 5.
# A claimed job must report progress; total render duration is unbounded.
RENDER_IDLE_SECONDS = 60.
# A finished job's directory is read within moments; an unclaimed one belongs
# to a worker that may have died. Both are removed after these ages.
FINISHED_SPOOL_SECONDS = 120.
ABANDONED_SPOOL_SECONDS = 1800.


# The renderer's messages when it gives the GPU up to Grade or to a more
# urgent delivery. Those jobs go back in the queue; they are not GPU failures.
PREEMPTED_REASONS = {
    "A higher-priority delivery needs the GPU.",
    "GPU delivery released the shared memory budget for Grade.",
    "Grade needs the shared GPU memory budget.",
}


def _effective_priority(value, now=None):
    if value.get("background"):
        return float("inf")
    now = time.time() if now is None else now
    return value["priority"] - max(0., now - value["created"]) / AGING_SECONDS_PER_STEP


def _age(path):
    try: return time.time() - path.stat().st_mtime
    except OSError: return 0.


def _remove_delivery_directory(directory):
    if os.name == "nt":
        # A sharing violation can leave request.json behind while rmtree
        # deletes claimed and cancelled. A later poll would then claim the
        # retired job and open shared memory that no longer exists. Withdraw
        # the request first or leave its markers intact for the next sweep.
        try:
            (directory / "request.json").unlink(missing_ok=True)
        except OSError:
            return
    shutil.rmtree(directory, ignore_errors=True)


def _sweep(root, active):
    for directory in root.glob("delivery-*"):
        if directory.name in active:
            continue
        finished = (directory / "result.json").exists() or (directory / "cancelled").exists()
        if (finished and _age(directory / ("result.json" if (directory / "result.json").exists() else "cancelled")) > FINISHED_SPOOL_SECONDS) \
                or _age(directory) > ABANDONED_SPOOL_SECONDS:
            with _lock: _sessions.pop(directory.name, None)
            _remove_delivery_directory(directory)


def _remove_stale_roots(current):
    # Spools from earlier launches lose their heartbeat when that app exits.
    for other in current.parent.glob("hdr-gpu-delivery-*"):
        if other == current or not other.is_dir():
            continue
        beat = other / "heartbeat"
        if _age(beat if beat.exists() else other) > 300:
            shutil.rmtree(other, ignore_errors=True)


def session(identity):
    with _lock:
        return _sessions.get(identity)


def wait_for_resized_sdr_memory(frame, refused, measure):
    """Recheck admission before sending any SDR bytes, within the same GPU turn."""
    from .library_diagnostics import log
    from .resource_preflight import FULL_PREVIEW_MAX_DIMENSION

    handoff = getattr(frame, "_resize_handoff", None)
    if (handoff is None or max(refused.width, refused.height) > FULL_PREVIEW_MAX_DIMENSION
            or refused.safely_available_bytes is None
            or refused.safely_available_bytes >= refused.estimated_peak_bytes):
        return refused
    directory, job = handoff

    def pending():
        return (job.get("received") == ["hdr"] and not job.get("invalid_pixels")
                and session(frame.session_id) is frame and time.monotonic() >= _activity["until"]
                and directory.exists() and not (directory / "cancelled").exists())

    # Large resizes release the native texture before finishing HDR. The OS
    # may still charge it when SDR requests the source again. Never hold the
    # broker lock during sleep or let an unknown reading undo a measured low.
    if not pending():
        return refused
    start = time.monotonic()
    deadline = start + 2.0
    result = refused
    while (remaining := deadline - time.monotonic()) > 0:
        time.sleep(min(0.1, remaining))
        if not pending() or time.monotonic() >= deadline:
            break
        current = measure()
        if current.safely_available_bytes is None or time.monotonic() > deadline or not pending():
            break
        result = current
        if current.allowed:
            break
    log("gpu_delivery_resized_sdr_wait", duration_ms=round((time.monotonic() - start) * 1000),
        admitted=result.allowed)
    return result


def _atomic(path, value):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(value), encoding="utf-8")
    temporary.replace(path)


def render_pair(frame, settings, adjustments):
    owner = getattr(frame, "delivery_owner", frame)
    with _lock:
        if not hasattr(owner, "_delivery_lock"): owner._delivery_lock = RLock()
    # Proof and export may arrive concurrently. One render and one decision
    # belong to this source/grade/finishing, including a failed GPU attempt.
    with owner._delivery_lock:
        return _render_pair(frame, owner, settings, adjustments)


def record_completed_delivery(frame, settings, response):
    """Keep a small record of what was actually published, not the pixels."""
    signature = getattr(settings, "_delivery_signature", None)
    if signature is None:
        return
    completed = time.monotonic_ns(), response.renderer, response.fallback_reason
    owner = getattr(frame, "delivery_owner", frame)
    with owner._delivery_lock:
        if not hasattr(owner, "_completed_deliveries"):
            owner._completed_deliveries = OrderedDict()
        records = owner._completed_deliveries
        previous = records.get(signature)
        if previous is not None and previous[0] > completed[0]:
            return
        records[signature] = completed
        records.move_to_end(signature)
        if len(records) > 32:
            records.popitem(last=False)


def reuse_proof_delivery(owner, signature, renderer, fallback_reason):
    """Check a cached full-size Proof without reviving its old GPU decision."""
    if signature is None:
        return True  # No shared delivery route took part in this artifact.
    lock = getattr(owner, "_delivery_lock", None)
    if lock is None:
        return False
    with lock:
        completed = getattr(owner, "_completed_deliveries", {}).get(signature)
        if completed is None or completed[1:] != (renderer, fallback_reason):
            return False
        pair = getattr(owner, "_delivery_cache", None)
        if (pair is not None and pair.signature == signature and pair.memory_refused
                and renderer == "cpu" and pair.record["fallback_reason"] == fallback_reason):
            # Pair only the current fallback. A subsequent independent Export
            # can retry, and reading old Proof bytes never restores a decision.
            owner._delivery_cache = pair._replace(mate_is_proof=False)
        return True


def _test_trial(name):
    return os.environ.get("HDR_FINISHER_TEST_MODE") == "1" and os.environ.get(name) == "1"


def grain_delivery_trial():
    return _test_trial(GRAIN_TRIAL_ENV)


def grain_delivery_enabled(frame):
    return grain_delivery_trial() and _uses_grain_reconstruction(frame)


def streamed_delivery_enabled(frame, settings, adjustments):
    from . import app_memory
    from .exporters import deep_clean_delivery, denoise_settings_for_export
    from .finishing import resolve_output_dimensions
    from .models import GeometryAdjustments, PreviewKind
    from .photo_framing import delivery_layout

    deep_clean = deep_clean_delivery(frame) is not None
    if deep_clean:
        # The renderer builds its own Bayer scene. Only the small-row output
        # transfer belongs to the spool, including resized/framed outputs.
        return frame.image.dtype == np.float32 and not getattr(frame, "raw_development", None)
    if (settings.format not in {"jpeg_ultrahdr", "sdr_jpeg"} or
            adjustments.shared.geometry != GeometryAdjustments() or
            settings.output_finishing.sharpening != "off" or getattr(frame, "raw_development", None)):
        return False
    watermark = settings.watermark
    if watermark.mode != "off" and watermark.opacity and (watermark.text.strip() or watermark.mode == "rendition_test"):
        return False
    height, width = frame.image.shape[:2]
    if not _test_trial(STREAMED_TRIAL_ENV):
        if width * height > STREAMED_DEFAULT_MAX_PIXELS:
            return False
        if settings.format == "jpeg_ultrahdr":
            # On the 8 GiB unified-memory machine, two full-frame RGBA
            # readbacks and Blob uploads can overlap across Export and Proof.
            # Use the bounded handoff for native JPEGs within the verified
            # image size. The opt-in Clean Grain GPU trial uses the same
            # bounded transfer: Proof may follow Export before its native
            # shared arrays leave the process footprint.
            methods = {lane.controls.method for kind in (PreviewKind.HDR, PreviewKind.SDR)
                       if (lane := denoise_settings_for_export(frame, kind)) is not None}
            clean_trial = methods == {"clean_grain"} and grain_delivery_trial()
            if (not app_memory.unified_memory() or app_memory.machine_memory() > app_memory.NEO_RAM
                    or (methods and not clean_trial)):
                return False
        else:
            lane = denoise_settings_for_export(frame, PreviewKind.SDR)
            if (lane is None or lane.controls.method != "clean_grain" or not lane.controls.clean_splotches
                    or lane.controls.splotch_size != "large"):
                return False
    reference = getattr(frame, "sdr_reference_image", None)
    return (frame.image.dtype == np.float32
            and (reference is None or reference.dtype == np.float32)
            and getattr(frame, "framing_source_size", None) in (None, (width, height))
            and max(width, height) <= 16384
            and resolve_output_dimensions(width, height, settings.output_finishing) == (width, height)
            and delivery_layout(frame, settings, adjustments, streaming=True) is None)


def _open_delivery_file(shape):
    from .config import APP_DATA_DIR
    from .library_cache import LibraryCache

    handle, release = LibraryCache(APP_DATA_DIR).open_grade_scratch(int(np.prod(shape)) * 4)
    return {"file": str(handle.name), "shape": shape}, handle, release


def _stage_delivery_source(image, resources):
    if image is None:
        return None
    description, handle, release = _open_delivery_file(image.shape)
    resources.append(release)
    for top in range(0, image.shape[0], STREAMED_WRITE_ROWS):
        band = np.ascontiguousarray(image[top:top + STREAMED_WRITE_ROWS], dtype="<f4")
        if handle.write(memoryview(band).cast("B")) != band.nbytes:
            raise OSError("Incomplete GPU source staging write.")
    return description


def _map_delivery_output(description, release, *, lend_file=False):
    pixels = np.memmap(description["file"], mode="r", dtype="<f4", shape=tuple(description["shape"]))
    if lend_file:
        from .delivery_frames import DeliveryFrame

        pixels._delivery_frame = DeliveryFrame(Path(description["file"]), pixels.shape, pixels.dtype)
    mapping = pixels._mmap

    def cleanup():
        mapping.close()
        release()

    finalize(pixels, cleanup)
    return pixels


class InvalidDeliveryPixels(ValueError):
    pass


def _log_gpu_rejection(job, lane, **fields):
    from .diagnostics import log

    log("gpu", "gpu_delivery_rejected", level="warn", action=job.get("action"),
        job=job["id"], lane=lane, **fields)


def _log_value(value):
    return value if math.isfinite(value) else str(value)


def _validate_delivery_rgb(rgb, lane, job, *, top=0, ceiling=None):
    """Reject a finished lane without modifying it. Report frame-space coordinates."""
    from .adjustments import hdr_output_peak_nits

    limit = 1.0 if lane == "sdr" else (
        HDR_FINISH_MAX if job["finishing"]["sharpening"] == "off" else HDR_SHARP_FINISH_MAX)
    # NumPy compares an array to a Python scalar in the array's dtype.
    # Use the greatest float32 <= the proven limit there, too.
    band_limit = np.float32(limit)
    if float(band_limit) > limit:
        band_limit = np.nextafter(band_limit, np.float32(0))
    count, first, maximum, peak_nits = 0, None, -math.inf, -math.inf
    capped = lane == "hdr" and ceiling is not None
    for start in range(0, len(rgb), VALIDATION_ROWS):
        band = rgb[start:start + VALIDATION_ROWS]
        high, low = float(band.max()), float(band.min())
        range_ok = low >= 0 and math.isfinite(high) and (capped or high <= limit)
        if capped:
            with np.errstate(over="ignore", invalid="ignore"):
                peak = hdr_output_peak_nits(band, job["white"])
            nits = float(peak.max())
            peak_nits = max(peak_nits, nits)
            if range_ok and math.isfinite(nits) and nits <= ceiling:
                maximum = max(maximum, high)
                continue
        elif range_ok:
            maximum = max(maximum, high)
            continue
        invalid = ~np.isfinite(band) | (band < 0)
        if capped:
            bad = invalid.any(axis=-1) | ~np.isfinite(peak) | (peak.astype(np.float64) > ceiling)
        else:
            invalid |= band > band_limit
            bad = invalid.any(axis=-1)
        count += int(np.count_nonzero(bad))
        if first is None:
            y, x = divmod(int(bad.argmax()), band.shape[1])
            first = [x, top + start + y]
        if not math.isnan(high):
            maximum = max(maximum, high)
        elif not np.isnan(band).all():
            maximum = max(maximum, float(np.nanmax(band)))
    if count:
        _log_gpu_rejection(job, lane, count=count, first_xy=first,
            max_value=_log_value(maximum), max_nits=_log_value(peak_nits) if capped else None,
            limit=ceiling if capped else limit, row_start=top, row_count=len(rgb))
        raise InvalidDeliveryPixels(f"GPU delivery returned invalid {lane.upper()} pixels.")


def _write_delivery_rows(stream, body, rows, width, lane, job, frame, *, row, offset=0, channels=4):
    from .adjustments import _enforce_exact_hdr_output_target
    from .hdr_ceiling import delivery_ceiling_nits

    pixels = np.frombuffer(body, dtype="<f4", offset=offset).reshape(rows, width, channels)
    rgb = pixels if channels == 3 else np.ascontiguousarray(pixels[..., :3])
    ceiling = delivery_ceiling_nits(frame.adjustments) if lane == "hdr" else None
    active_ceiling = ceiling if frame.adjustments.hdr.highlight_section_enabled else None
    _validate_delivery_rgb(rgb, lane, job, top=row, ceiling=active_ceiling)
    # For an active target the preceding exact check already proved that
    # correction is a no-op. Preserve the separate inactive codec ceiling.
    if ceiling is not None and active_ceiling is None:
        rgb = _enforce_exact_hdr_output_target(rgb, ceiling, job["white"])
    if stream.write(memoryview(rgb).cast("B")) != rgb.nbytes:
        raise OSError("Incomplete GPU encoder input write.")


def _write_grain_tile(job, body, x, y, rows, columns, stride):
    # Native ACEScg may be signed. The half-float transfer must be finite,
    # opaque and complete before the CPU can use any of this source.
    rgba = np.frombuffer(body, dtype="<f2").reshape(rows, stride, 4)[:, :columns]
    if not np.isfinite(rgba).all() or not np.all(rgba[..., 3] == 1):
        raise InvalidDeliveryPixels("Invalid or non-opaque GPU Clean Grain section.")
    with open(job["memory"]["grain"]["file"], "r+b") as stream:
        for offset, row in enumerate(rgba):
            rgb = np.ascontiguousarray(row[:, :3], dtype="<f4")
            stream.seek(((y + offset) * job["width"] + x) * 12)
            if stream.write(memoryview(rgb).cast("B")) != rgb.nbytes:
                raise OSError("Incomplete Clean Grain source write.")


def _streamed_host_bytes(job):
    # Electron can retain the HTTP request-body storage after acknowledging
    # each band. Reserve one job's complete RGBA transfer in addition to the
    # existing strip workspace. Previously retained bytes are in the census.
    if job.get("grain_tiles"):
        # Host conversion and source transfer, plus every padded half-float
        # HTTP body in case Electron retains them until this turn ends.
        return STREAMED_HOST_BYTES + ((job["width"] + 31) // 32 * 256) * job["height"]
    width, height = job["output"] if job.get("deep_clean") else (job["width"], job["height"])
    return STREAMED_HOST_BYTES + (width * height * 16 * len(job["lanes"])
                                  if job.get("row_file_upload") else 0)


def _uses_grain_reconstruction(frame):
    from .exporters import denoise_settings_for_export
    from .models import PreviewKind

    for kind in (PreviewKind.HDR, PreviewKind.SDR):
        lane = denoise_settings_for_export(frame, kind)
        if lane is not None and lane.controls.method == "clean_grain":
            return True
    return False


def _render_pair(frame, owner, settings, adjustments):
    from . import app_memory
    from .delivery import log_delivery, preferences, renderer_record
    from .diagnostics import current_action
    from .exporters import deep_clean_delivery

    try:
        policy = preferences()
    except (OSError, ValueError, AttributeError):
        log_delivery("delivery_route", route="cpu", reason="delivery_policy_unreadable", level="warn", format=settings.format)
        frame._delivery_record = renderer_record()
        return None
    from .finishing import geometry_output_dimensions
    native_size = getattr(frame, "framing_source_size", None) or geometry_output_dimensions(
        frame.image.shape[1], frame.image.shape[0], adjustments.shared.geometry)
    deep_clean = deep_clean_delivery(frame) is not None
    grain_reconstruction = _uses_grain_reconstruction(frame)
    tiled = grain_reconstruction and getattr(settings, "_neo_grain_tiles", False)
    streamed = tiled or streamed_delivery_enabled(frame, settings, adjustments)
    grain_trial = grain_reconstruction and (streamed or grain_delivery_trial())
    sdr_only = settings.format in {"sdr_jpeg", "sdr_png", "sdr_jpegxl"} if deep_clean else (
        streamed and settings.format == "sdr_jpeg")
    lanes = ("grain",) if tiled else (("sdr",) if sdr_only else ("hdr", "sdr"))
    # Full-size Proof states this size and passes only enabled locals; export
    # derives the same size and passes all locals. Key on what is rendered so
    # both share one finished pair and one CPU fallback decision.
    from .exporters import denoise_delivery_key
    # The same grade can also be requested by a GPU-eligible format or a
    # standalone export. Do not reuse a paired result across that boundary.
    neo_strips = getattr(settings, "_neo_jxl_strips", False) and not policy["effective_force_cpu"]
    inputs = (neo_strips, id(frame.image), id(getattr(frame, "sdr_reference_image", None)),
        getattr(getattr(owner, "render_cache", None), "source_epoch", 0),
        adjustments.model_dump_json(), repr(adjustments.enabled_locals(getattr(frame, "local_adjustments", None))),
        denoise_delivery_key(frame), getattr(frame, "hdr_reference_white_nits", 203),
        settings.output_finishing.model_dump_json(), policy["effective_force_cpu"],
        settings.export_with_frame, repr(getattr(frame, "framing", None)),
        native_size, getattr(frame, "framing_output_limit", None), grain_trial, streamed, lanes)
    signature = hashlib.sha256(repr(inputs).encode("utf-8")).digest()
    object.__setattr__(settings, "_delivery_signature", signature)
    is_proof = frame is not owner
    local_cache = getattr(settings, "_delivery_memory_decision", None)
    local_hit = local_cache is not None and local_cache.signature == signature
    cached = local_cache if local_hit else getattr(owner, "_delivery_cache", None)
    if cached and cached[0] == signature and getattr(cached, "temporary_fallback", False) and not local_hit:
        # A temporary fallback applies to both lanes and one matching
        # request of the opposite kind. Otherwise this is a new attempt.
        if cached.mate_is_proof == is_proof:
            cached = owner._delivery_cache = cached._replace(mate_is_proof=None)
            object.__setattr__(settings, "_delivery_memory_decision", cached)
        else:
            cached = None
    if cached and cached[0] == signature:
        if not cached.invalid_delivery:
            frame._delivery_cache = cached
        frame._delivery_record = cached[2]
        log_delivery("delivery_route", route=cached[2]["renderer"], reason="delivery_cache_hit", format=settings.format)
        return cached[1]
    result = None
    record = renderer_record()
    reason = "gpu_delivery_unavailable"
    root = Path(os.environ[ROOT_ENV]) if os.environ.get(ROOT_ENV) else None
    directory = None
    cacheable = True
    invalid_delivery = False
    memory_refused = False
    memory = DeliveryMemory()
    transfers = {}
    resources = []
    try:
        if policy["effective_force_cpu"]:
            reason = "cpu_delivery_policy"
            return None
        if neo_strips:
            reason = "cpu_delivery_policy"
            record = {"renderer": "cpu", "fallback_reason": NEO_STRIPS_REASON}
            return None
        if getattr(settings, "_bounded_cpu_delivery", False):
            reason = "app_memory_ceiling"
            memory_refused = True
            record = {"renderer": "cpu", "fallback_reason":
                "GPU delivery working set does not fit the existing app memory ceiling; using bounded CPU strips."}
            return None
        if grain_reconstruction and not grain_trial:
            # The log keeps the reason code; the export result says it in plain words.
            reason = "cpu_delivery_policy"
            record = {"renderer": "cpu", "fallback_reason":
                "This Clean Grain recipe uses CPU delivery."}
            return None
        try: beat_age = time.time() - (root / "heartbeat").stat().st_mtime if root is not None else None
        except FileNotFoundError: beat_age = None
        if beat_age is None or beat_age > 5:
            cacheable = False
            raise RuntimeError("The GPU delivery renderer is unavailable.")
        reference = getattr(frame, "sdr_reference_image", None)
        from .delivery_frames import DeliveryFrame, SOURCE_SPILL_BYTES
        from .finishing import resolve_output_dimensions
        height, width = frame.image.shape[:2]
        native = geometry_output_dimensions(width, height, adjustments.shared.geometry)
        output = resolve_output_dimensions(*native, settings.output_finishing)
        from .photo_framing import delivery_layout, layer_colors
        from .hdr_ceiling import delivery_ceiling_nits
        layout = delivery_layout(frame, settings, adjustments)
        photo_output = list(layout.photo[2:]) if layout else list(output)
        resized = tuple(photo_output) != native
        if layout:
            output = (layout.width, layout.height)
        full_finish = deep_clean and (resized or layout is not None or settings.output_finishing.sharpening != "off")
        raw = getattr(frame, "raw_development", None)
        if grain_trial and not streamed:
            census = app_memory.snapshot()
            starting = max(app_memory.STARTING, census["totalBytes"] + census["reservedBytes"])
            required = (frame.image.nbytes + 288 * 1024**2
                        + 76 * max(width * height, output[0] * output[1])
                        + (reference.nbytes if reference is not None else 0)
                        + (len(raw["body"]) if raw else 0))
            if starting + required > app_memory.CEILING:
                reason = "app_memory_ceiling"
                memory_refused = app_memory.STARTING + required <= app_memory.CEILING
                record = {"renderer": "cpu", "fallback_reason":
                    "GPU Grain delivery working set does not fit the app memory ceiling."}
                return None
        reason = "gpu_delivery_failed"
        identity = "delivery-" + uuid4().hex
        directory = root / identity
        try: directory.mkdir()
        except FileNotFoundError as error: raise SpoolRemovedError(str(error)) from error
        output_releases = {}
        file_sources = None
        if tiled:
            from .denoise_measurement import cpu_delivery_model
            model = cpu_delivery_model(frame).as_dict()
        if deep_clean:
            from copy import deepcopy
            from .denoise_high_iso import write_delivery_source
            preparation = ("delivery-bayer", identity)
            # Two rows-fit phase workers, the sensor, sparse cleanup and
            # one packed transfer band. No native floating RGB staging.
            scratch_bytes = width * height * 14 + 64 * 1024**2
            if not app_memory.admit(preparation, scratch_bytes, refresh=True, scoped=True)["granted"]:
                reason = "app_memory_ceiling"
                memory_refused = True
                record = {"renderer": "cpu", "fallback_reason":
                          "Deep Clean Bayer preparation does not fit the app memory ceiling."}
                return None
            try:
                # Use one snapshot for Bayer preparation and the optional
                # Grade cache lookup. Later edits must not change either.
                kept = SimpleNamespace(image=SimpleNamespace(shape=owner.image.shape),
                    source_path=owner.source_path, source_decode=owner.source_decode,
                    metadata=deepcopy(owner.metadata), raw_import_settings=owner.raw_import_settings.model_copy(deep=True),
                    render_cache=SimpleNamespace(source_identity=owner.render_cache.source_identity),
                    adjustments=adjustments)
                with _timed_stage("deep_clean_bayer_preparation"):
                    write_delivery_source(kept, directory / "bayer.bin", lambda: bool(
                        getattr(owner, "proof_retired", False) or getattr(frame, "delivery_cancelled", False)))
            finally:
                app_memory.admit(preparation, 0, release=True)
            if _router_pid == os.getpid():
                with _lock:
                    _deep_clean_fit_sources[identity] = kept
        row_upload = grain_trial or deep_clean or resized
        # Only replace whole-image uploads. Keep streamed files, resize
        # and the dedicated denoise transfers on their existing paths.
        small_mac_jpeg = (settings.format == "jpeg_ultrahdr" and app_memory.unified_memory()
                          and app_memory.machine_memory() <= app_memory.NEO_RAM)
        direct_rows = ((os.name == "nt" or small_mac_jpeg) and not streamed and not row_upload
                       and settings.format in {"avif_gain_map", "jpeg_ultrahdr"}
                       and output[0] * output[1] >= GAIN_MAP_ROW_PIXELS)
        # Two native RGBA transfers retain an unused channel through the
        # final SDR upload (194 MB at 24 MP). Keep the float32 RGB planes
        # and their usual validation, including the exact HDR ceiling.
        rgb_rows = small_mac_jpeg and direct_rows
        # Release the creative source before finishing. Upload SDR afresh.
        release_source = resized or rgb_rows
        # Keep Grade's immutable file-backed source until both uploads finish
        # instead of copying a 42 MP image into 509 MB of shared memory.
        # Raw development needs a writable destination. Separate workers
        # still need a cross-process transfer.
        borrow = _router_pid == os.getpid() and (streamed or (
            release_source and not raw and reference is None
            and DeliveryFrame.grade_source_frame(frame.image) is not None
            and frame.image.dtype == np.float32 and not frame.image.flags.writeable))
        if borrow:
            with _lock: _borrowed_sources[identity] = (frame.image, reference)
            source_memory = reference_memory = None
        elif streamed:
            file_sources = [_stage_delivery_source(image, resources) for image in (frame.image, reference)]
            source_memory = reference_memory = None
        else:
            source_memory, _ = memory.allocate(frame.image.shape, None if raw else frame.image)
            reference_memory = memory.allocate(reference.shape, reference)[0] if reference is not None else None
        if streamed:
            lane_memory = {}
            for lane in lanes:
                lane_memory[lane], _, release = _open_delivery_file((output[1], output[0], 3))
                resources.append(release)
                output_releases[lane] = release
        else:
            # Each transfer has its own lifetime. Keep the owner's view
            # instead of attaching the same mapping again on receipt.
            lane_memory = {}
            for lane in lanes:
                owner_memory = DeliveryMemory()
                resources.append(owner_memory.close)
                lane_memory[lane], transfers[lane] = owner_memory.allocate((output[1], output[0], 3 if rgb_rows else 4))
                output_releases[lane] = owner_memory.close
        raw_memory = None
        if raw:
            sensor_body = raw["body"]
            raw_memory, data = memory.allocate((len(sensor_body) // 4,))
            data.view(np.uint8)[:] = np.frombuffer(sensor_body, dtype=np.uint8)
        framing = None if layout is None else dict(layout.as_dict(), colors={
            lane: [color.tolist() for color in layer_colors(frame.framing, lane,
                getattr(frame, "hdr_reference_white_nits", 203), delivery_ceiling_nits(adjustments))]
            for lane in ("hdr", "sdr")})
        denoise = getattr(frame, "denoise", None) or DenoiseDocumentSettings()
        from .denoise_measurement import scene_noise_floor, source_identity
        floor = scene_noise_floor(frame)
        request = {
            "memory": {"source": source_memory, "reference": reference_memory, "raw": raw_memory, **lane_memory},
            "file_sources": file_sources, "streamed": streamed, "lanes": lanes,
            "raw": {key: value for key, value in raw.items() if key != "body"} if raw else None,
            "id": identity, "action": current_action(), "width": width, "height": height, "output": output,
            # The Bayer reader needs the original width/height. The creative
            # graph starts with the native picture after geometry and crop.
            "native": native, "photo_output": photo_output, "framing": framing,
            # With an authored SDR base the SDR lane has its own source pixels.
            "authored_sdr": reference is not None,
            "white": getattr(frame, "hdr_reference_white_nits", 203), "adjustments": adjustments.model_dump(mode="json"),
            "locals": [v.model_dump(mode="json") for v in adjustments.enabled_locals(getattr(frame, "local_adjustments", []))],
            "denoise": denoise.model_dump(mode="json"), "denoise_source_identity": source_identity(frame),
            **({"pre_tca_noise_model": floor.as_dict()} if floor is not None else {}),
            "grain_reconstruction": grain_trial,
            **({"grain_tiles": {"columns": GRAIN_COLUMNS, "rows": GRAIN_ROWS, "model": model}} if tiled else {}),
            "deep_clean": deep_clean,
            "full_finish": full_finish,
            "row_file_upload": streamed and not grain_trial and (not deep_clean or full_finish),
            "row_upload": row_upload or direct_rows,
            "direct_rows": direct_rows,
            "rgb_rows": rgb_rows,
            "socket_rows": borrow and not streamed and not direct_rows,
            "retire_before_finish": release_source and frame.image.nbytes >= SOURCE_SPILL_BYTES,
            "finishing": settings.output_finishing.model_dump(mode="json"),
            "priority": getattr(frame, "delivery_priority", 20), "created": time.time()}
        _atomic(directory / "request.json", request)
        reply = _wait_for_result(directory, root, frame)
        if reply.get("error") in PREEMPTED_REASONS:
            log_delivery("delivery_retry", level="warn", route="gpu", reason="gpu_preempted", retry_count=1)
            # Give the GPU back, then wait for another turn with the same
            # request (and its original queue time).
            for name in ("result.json", "grain-progress", "claimed"):
                (directory / name).unlink(missing_ok=True)
            reply = _wait_for_result(directory, root, frame)
        if reply.get("error"):
            if reply.get("invalid_delivery"):
                raise InvalidDeliveryPixels(reply["error"])
            if reply.get("memory_refused"):
                reason = "app_memory_ceiling"
                memory_refused = True
            elif reply["error"] in PREEMPTED_REASONS:
                reason = "gpu_preempted"
            raise RuntimeError(reply["error"])
        images = {}
        for lane in lanes:
            if streamed:
                release = output_releases[lane]
                image = _map_delivery_output(lane_memory[lane], release, lend_file=not grain_trial)
                resources.remove(release)
            else:
                # Detach before validation. The other lane must not need
                # room for two full transfer mappings plus both RGB copies.
                image = transfers.pop(lane)[..., :3].copy()
                release = output_releases[lane]
                release()
                resources.remove(release)
                ceiling = delivery_ceiling_nits(adjustments) if adjustments.hdr.highlight_section_enabled else None
                _validate_delivery_rgb(image, lane, request, ceiling=ceiling)
            images[lane] = image
        result = images
        frame._delivery_timings = reply.get("timings_ms", {})
        frame._raw_measurements = reply.get("raw_measurements")
        record = {"renderer": "gpu+cpu" if tiled else "gpu", "fallback_reason": None}
        reason = "gpu_delivery_succeeded"
        from .library_diagnostics import log
        log("gpu_delivery_rendered", width=output[0], height=output[1], priority=getattr(frame, "delivery_priority", 20),
            total_ms=reply.get("total_ms"), **{k: round(v, 1) for k, v in reply.get("timings_ms", {}).items()})
    except CancelledError:
        cacheable = False
        raise
    except (OSError, ValueError, RuntimeError) as error:
        record = {"renderer": "cpu", "fallback_reason": str(error)}
        if isinstance(error, InvalidDeliveryPixels):
            reason = "gpu_delivery_invalid"
            invalid_delivery = True
        if isinstance(error, SpoolRemovedError) or (directory is not None and not directory.exists()):
            # The spool vanished mid-request (while staging, waiting or
            # reading the result); the renderer restores it, so the next
            # export of this grade should try the GPU again.
            cacheable = False
    finally:
        if tiled and directory is not None:
            from .export_timing import active_clock
            clock = active_clock()
            if clock and clock.progress:
                clock.progress.finish_grain_gpu(result is not None)
        if directory is not None:
            with _lock:
                _sessions.pop(directory.name, None)
                _borrowed_sources.pop(directory.name, None)
                _deep_clean_fit_sources.pop(directory.name, None)
            try: (directory / "cancelled").touch()
            except OSError: pass
            _remove_delivery_directory(directory)
        # Drop any views left by a failed or cancelled job before unmapping.
        transfers.clear()
        memory.close()
        for release in resources:
            release()
        log_delivery("delivery_route", route=record["renderer"], reason=reason, format=settings.format,
                   level="warn" if reason in {"gpu_delivery_unavailable", "gpu_delivery_failed", "gpu_delivery_invalid", "gpu_preempted"} else "info",
                   width_px=native_size[0], height_px=native_size[1])
        frame._delivery_record = record
        owner._delivery_record = record
        preempted = reason == "gpu_preempted"
        mate = not is_proof if memory_refused or preempted else None
        pair = (_CachedPair(signature, result, record, memory_refused, mate, invalid_delivery, preempted)
                if cacheable else None)
        # Both lanes of this export share the rejection. A separate job
        # must make a fresh GPU attempt, not revive this failed result.
        frame._delivery_cache = owner._delivery_cache = None if invalid_delivery else pair
        if pair is not None and (pair.temporary_fallback or invalid_delivery):
            object.__setattr__(settings, "_delivery_memory_decision", pair)
    return result



class SpoolRemovedError(FileNotFoundError):
    """The delivery spool vanished mid-request; the renderer recreates it."""


def _wait_for_result(directory, root, frame):
    # Queue time is not render time: a job waiting behind Library pictures
    # or another export keeps waiting while the renderer is alive. Only a
    # claimed job has an inactivity deadline.
    last_activity = time.monotonic()
    activity_stamp = None
    reported_pixels = 0
    result = directory / "result.json"
    while not result.exists():
        if getattr(frame, "delivery_cancelled", lambda: False)():
            raise CancelledError("Delivery cancelled.")
        if not directory.exists():
            # Spool deleted from outside while waiting. The renderer recreates
            # the root and its heartbeat, so the heartbeat check alone would
            # wait forever for a request that no longer exists.
            raise SpoolRemovedError("The GPU delivery spool was removed while waiting.")
        claimed = directory / "claimed"
        if claimed.exists():
            stamp = claimed.stat().st_mtime_ns
            if stamp != activity_stamp:
                activity_stamp = stamp
                last_activity = time.monotonic()
        if (directory / "grain-progress").exists():
            from .export_timing import active_clock
            clock = active_clock()
            if clock and clock.progress:
                done = int((directory / "grain-progress").read_text(encoding="utf-8"))
                if done > reported_pixels:
                    reported_pixels = done
                    clock.progress.grain_pixels(done, frame.image.shape[0] * frame.image.shape[1])
        if claimed.exists() and time.monotonic() - last_activity > RENDER_IDLE_SECONDS:
            raise RuntimeError("GPU export stopped after 60 seconds without progress. Retrying on the CPU.")
        if not (root / "heartbeat").exists() or time.time() - (root / "heartbeat").stat().st_mtime > 10:
            raise RuntimeError("The GPU delivery renderer stopped or timed out.")
        time.sleep(.03)
    try:
        reply = result.read_text(encoding="utf-8")
    except PermissionError:
        if os.name != "nt":
            raise
        # On Windows the published name can be visible just before the
        # file opens for reading. Wait one poll for the same reply so an
        # invalid-pixel rejection stays scoped to its original job.
        time.sleep(.03)
        if getattr(frame, "delivery_cancelled", lambda: False)():
            raise CancelledError("Delivery cancelled.")
        reply = result.read_text(encoding="utf-8")
    return json.loads(reply)


def create_gpu_delivery_router():
    # Set before any Library/batch children are spawned; they inherit this one
    # app-owned spool, including in frozen builds.
    global _router_pid
    _router_pid = os.getpid()
    root = Path(tempfile.mkdtemp(prefix="hdr-gpu-delivery-"))
    os.environ[ROOT_ENV] = str(root)
    _remove_stale_roots(root)
    atexit.register(shutil.rmtree, root, ignore_errors=True)
    router = APIRouter(prefix="/api/delivery/gpu")
    active = {}
    raw_jobs = {}
    raw_grants = {}  # GPU attempts pin the window's atomic grant through their fence.
    from . import app_memory
    from .library_scheduler import scheduler
    budget_lock = scheduler.lock
    scheduler.gpu_draw_room = 640*640*64 + 64*1024*1024

    def beat():
        # Temporary storage can be purged while the app is running. Restore
        # the spool before polling so exports can still use the GPU.
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
        (root / "heartbeat").touch()

    def budget_locked(function):
        @wraps(function)
        def call(*args, **kwargs):
            with budget_lock: return function(*args, **kwargs)
        return call

    def waiting_deliveries():
        for path in root.glob("delivery-*/request.json"):
            if (path.parent / "claimed").exists() or (path.parent / "cancelled").exists(): continue
            try: yield json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError): continue

    def raw_reserved():
        return sum(v["bytes"] for v in raw_jobs.values() if v["granted"])

    def raw_app_admit(identity, payload, *, amount):
        # On Windows the independent GPU process adds private commit during
        # this stage. The broker's VRAM grant does not reserve that app RAM.
        if os.name != "nt" or app_memory.unified_memory() or not payload.get("edgeColour"):
            return True
        key = ("library-edge-colour", identity)
        # Renewal keeps the original lease. Run a fresh census only before
        # the first allocation, not while the same bytes are already live.
        if identity in raw_grants or raw_jobs.get(identity, {}).get("granted"):
            return app_memory.admit(key, amount)["granted"]
        return app_memory.admit(key, amount, refresh=True)["granted"]

    def release_raw_app_memory(identity):
        app_memory.admit(("library-edge-colour", identity), 0, release=True)

    def accounting():
        now = time.monotonic()
        for key, value in list(raw_jobs.items()):
            if value["expires"] < now:
                raw_jobs.pop(key, None)
                release_raw_app_memory(key)
        for key, (grant, expires) in list(raw_grants.items()):
            if expires < now:
                raw_grants.pop(key)
                release_raw_app_memory(key)
                scheduler.release_decode(grant)
        for key in list(_clients):
            if _clients[key]["expires"] < now: _clients.pop(key, None)
        values = list(_clients.values())
        _activity.update(until=max((v["until"] for v in values), default=0.),
            bytes=sum(v["bytes"] for v in values),
            budget=min((v["budget"] for v in values), default=536870912))
        # Cancelled workers remove their spool. Never retain its session/mmap.
        for key, (directory, value) in list(active.items()):
            if not directory.exists() or (directory / "cancelled").exists():
                active.pop(key, None)
                with _lock: _sessions.pop(key, None)
                if value.get("streamed"):
                    app_memory.admit(key, 0, release=True)
        _sweep(root, active)
        deliveries = list(waiting_deliveries())
        if deliveries or active or time.monotonic() < _activity["until"]:
            scheduler.preempt_gpu()
        scheduler.update_gpu(_activity["budget"], _activity["bytes"] + raw_reserved()
                             + sum(v[1].get("reservation", 0) for v in active.values()),
                             bool(deliveries or active or time.monotonic() < _activity["until"]),
                             # A missing or expired client leaves a placeholder,
                             # not proof that the configured GPU cannot fit a job.
                             budget_known=bool(values) and all(v["budget_reported"] for v in values)
                             and _activity["budget"] > 0)

    @router.post("/activity")
    async def activity(request: Request):
        value = await request.json()
        with budget_lock:
            key = str(value.get("id", "grade"))[:80]
            _clients[key] = {"expires": time.monotonic() + 2,
                "until": time.monotonic() + .25 if value.get("active") else 0.,
                "bytes": max(0, int(value.get("bytes", 0))),
                "budget_reported": "budget" in value,
                "budget": max(0, int(value.get("budget", 536870912)))}
            accounting()
            reserved = scheduler.gpu_reserved() + raw_reserved() + sum(v[1].get("reservation", 0) for v in active.values())
            return {"reserved": reserved,
                "budget": max(0, _activity["budget"] - _activity["bytes"] + _clients[key]["bytes"] - reserved)}

    @router.post("/raw-budget/{identity}")
    async def raw_budget(identity: str, request: Request):
        payload = await request.json()
        with budget_lock:
            accounting()
            now = time.time()
            if scheduler.foreground_active() and (payload.get("background") or payload.get("grant")) and not payload.get("release"):
                # Owners keep their existing reservation until their GPU fence.
                job = raw_jobs.get(identity)
                if job and job.get("retained"):
                    job["expires"] = time.monotonic() + 30
                return {"granted": bool(job and job["granted"]), "preempt": True,
                        "foreground_yield": True, "budget": scheduler.gpu_budget}
            if payload.get("grant"):
                amount = max(0, int(payload["bytes"]))
                grant = str(payload["grant"])
                with scheduler.lock:
                    job = scheduler.jobs.get(grant)
                    pinned = raw_grants.get(identity)
                    if job is None or job.granted is None or job.finish_pending or not job.gpu_bytes or (pinned and pinned[0] != grant):
                        return {"granted": False, "preempt": True, "retry": True}
                    if job.payload_bound and not pinned and job.decode_holds:
                        # Content-Length can complete at the client just before
                        # the server releases its final reference to the body.
                        return {"granted": False, "waiting": "source"}
                    if payload.get("retain"):
                        # Transfer the completed native scene into its own lease.
                        if amount > job.gpu_bytes:
                            return {"granted": False, "preempt": True}
                        raw_jobs[identity] = {"priority": 15, "created": now,
                            "granted": True, "bytes": amount, "background": True,
                            "library_priority": 0, "concurrent": True, "draw": True, "retained": True,
                            "expires": time.monotonic() + 30}
                        job.gpu_bytes = 0
                        release_raw_app_memory(identity)
                        if raw_grants.pop(identity, None):
                            scheduler.release_decode(grant)
                    else:
                        if not raw_app_admit(identity, payload, amount=amount):
                            return {"granted": False, "waiting": "memory"}
                        if not scheduler.gpu_refine(grant, amount):
                            if not pinned:
                                release_raw_app_memory(identity)
                            return {"granted": False, "preempt": True,
                                    "fallback": "GPU descriptor exceeded or lost its atomic reservation"}
                        if pinned or scheduler.hold_decode(grant, all_kinds=True):
                            raw_grants[identity] = (grant, time.monotonic() + 30)
                if payload.get("retain"):
                    accounting()
                    return {"granted": True, "budget": scheduler.gpu_budget}
                waiting = bool(list(waiting_deliveries()) or active or time.monotonic() < _activity["until"]
                               or scheduler.gpu_reserved()+scheduler.gpu_external > scheduler.gpu_budget)
                if waiting and not hasattr(job, "gpu_preempted_at"):
                    job.gpu_preempted_at = time.monotonic()
                return {"granted": True, "preempt": waiting, "budget": scheduler.gpu_budget,
                        "reason": "Grade or export needs the GPU" if waiting else None}
            value = raw_jobs.setdefault(identity, {"priority": 15, "created": now,
                "granted": False, "bytes": 0})
            value.update(expires=time.monotonic() + 30, bytes=max(0, int(payload["bytes"])),
                background=bool(payload.get("background")),
                library_priority=max(0, min(100, int(payload.get('priority', 15)))),
                concurrent=bool(payload.get('concurrent') and payload.get('background')), draw=bool(payload.get("draw")))
            if payload.get("release"):
                value["granted"] = False
                release_raw_app_memory(identity)
            available = max(0, _activity["budget"] - _activity["bytes"])
            if value["bytes"] > available:
                # Resident Grade resources count even when its controls are idle.
                return {"granted": False, "preempt": True, "budget": available, "waiting": "memory"}
            priority = _effective_priority(value, now)
            higher = any(_effective_priority(v, now) < priority for v in waiting_deliveries())
            order = lambda job: (_effective_priority(job, now), job['library_priority'], job['created'])
            reserved = raw_reserved() + scheduler.gpu_reserved()
            # Only Library developments share spare memory. Selected work gets
            # the next reservation when sharing cannot fit; draws stay exclusive.
            for other in raw_jobs.values():
                # A development that cannot fit owns no reservation and must
                # not block a smaller cached draw that can fit now.
                if not other['granted'] and other['bytes'] > available: continue
                if other is value or order(other) >= order(value): continue
                can_share = value['draw'] or (value['concurrent'] and (other['concurrent'] or other.get('draw')))
                if not can_share or (not other['granted'] and (not value['granted'] or reserved + other['bytes'] > available)):
                    higher = True
            preempt = (time.monotonic() < _activity["until"] or higher
                       or (value.get("retained") and (list(waiting_deliveries())
                           or reserved > available)))
            sharing = value['draw'] or (value['concurrent'] and all(v['concurrent'] or v.get('draw') for v in raw_jobs.values() if v['granted']))
            if not value["granted"] and not payload.get("release") and not preempt and not active and value['bytes'] + reserved <= available and (not reserved or sharing):
                if not raw_app_admit(identity, payload, amount=value["bytes"]):
                    return {"granted": False, "budget": available, "waiting": "memory"}
                value["granted"] = True
            elif value["granted"] and payload.get("edgeColour"):
                raw_app_admit(identity, payload, amount=value["bytes"])
            return {"granted": value["granted"], "preempt": preempt or bool(active), "budget": available,
                    "available": max(0, available - reserved + (value["bytes"] if value["granted"] else 0))}

    @router.delete("/raw-budget/{identity}")
    @budget_locked
    def raw_release(identity: str):
        raw_jobs.pop(identity, None)
        release_raw_app_memory(identity)
        pinned = raw_grants.pop(identity, None)
        if pinned:
            scheduler.release_decode(pinned[0])
        return {}

    @router.get("/permit")
    @budget_locked
    def permit(identity: str | None = None):
        beat()
        accounting()
        higher = False
        priority_reason = None
        if identity in active:
            (active[identity][0] / "claimed").touch()
            # Compare waiting-adjusted priorities, so a job that waited its
            # turn is not interrupted by each newly queued Library picture.
            now = time.time()
            current_priority = _effective_priority(active[identity][1], now)
            if any(_effective_priority(v, now) < current_priority for v in raw_jobs.values()):
                higher = True
                priority_reason = "A higher-priority delivery needs the GPU."
            for path in root.glob("delivery-*/request.json"):
                if (path.parent / "claimed").exists() or (path.parent / "cancelled").exists(): continue
                try:
                    if _effective_priority(json.loads(path.read_text(encoding="utf-8")), now) < current_priority:
                        higher = True
                        priority_reason = "A higher-priority delivery needs the GPU."
                        break
                except (OSError, ValueError, KeyError): continue
        preempt = time.monotonic() < _activity["until"] or higher
        if identity in active and active[identity][1].get("streamed") and active[identity][1].get("reservation"):
            value = active[identity][1]
            app_memory.admit(identity, value["reservation"] + _streamed_host_bytes(value))
        return {"cancelled": bool(identity and identity not in active),
            "reason": priority_reason if higher else "GPU delivery released the shared memory budget for Grade.",
            "preempt": preempt, "ready": not preempt,
            # The selected photo's retained scene is the Library's own picture,
            # not other GPU work. Counting it kept the Library dropping and
            # redrawing its picture in a loop while zoomed.
            "idle": not active and not any(not job.get("retained") for job in raw_jobs.values())
                # A retired Windows request can outlive its worker while a reader holds it.
                and not any(os.name != "nt" or not (p.parent / "cancelled").exists()
                            for p in root.glob("delivery-*/request.json")),
            "budget": max(0, _activity["budget"] - _activity["bytes"])}

    @router.post("/{identity}/progress")
    @budget_locked
    def progress(identity: str):
        if identity not in active:
            raise HTTPException(404, "GPU delivery job no longer active.")
        (active[identity][0] / "claimed").touch()
        return {}

    @router.get("/next")
    @budget_locked
    def next_job():
        beat()
        accounting()
        if time.monotonic() < _activity["until"] or active or raw_reserved() or scheduler.gpu_reserved():
            return None
        candidates = []
        for path in root.glob("delivery-*/request.json"):
            if not (path.parent / "claimed").exists() and not (path.parent / "cancelled").exists():
                try: candidates.append((json.loads(path.read_text(encoding="utf-8")), path.parent))
                except (OSError, ValueError): continue
        if not candidates:
            return None
        now = time.time()
        value, directory = min(candidates, key=lambda pair: (_effective_priority(pair[0], now), pair[0]["created"]))
        try: (directory / "claimed").touch()
        except FileNotFoundError: return None
        if value.get("operation") in {"edge_colour", "dng_correction", "retouch"}:
            active[value["id"]] = (directory, value)
            value["budget"] = max(0, _activity["budget"] - _activity["bytes"])
            return {key: item for key, item in value.items() if key != "memory"}
        memory = DeliveryMemory()
        if value["memory"]["source"] is None:
            if value.get("file_sources"):
                image, reference = (np.memmap(source["file"], mode="r", dtype="<f4", shape=tuple(source["shape"]))
                                    if source else None for source in value["file_sources"])
            else:
                with _lock: borrowed = _borrowed_sources.get(value["id"])
                if borrowed is None:  # Cancelled between selection and claim.
                    return None
                image, reference = borrowed
        else:
            image = memory.attach(value["memory"]["source"])
            reference = memory.attach(value["memory"]["reference"]) if value["memory"]["reference"] else None
        context = RenderColorContext(value["white"])
        from .models import EditDocument
        saved = validate_saved(EditDocument, {
            "source": {"filename": "Queued photo", "luminance": {"luminance_semantics": "scene_relative", "transfer_function": "linear"}},
            "hdr_reference_white_nits": value["white"], "global_adjustments": value["adjustments"],
            "local_adjustments": value["locals"], "denoise": value["denoise"]})
        if getattr(saved, "_saved_grade_notice", None):
            value["grade_notice"] = saved._saved_grade_notice
        value.update(adjustments=saved.global_adjustments.model_dump(mode="json"),
                     locals=[item.model_dump(mode="json") for item in saved.local_adjustments],
                     denoise=saved.denoise.model_dump(mode="json"))
        frame = SimpleNamespace(_delivery_memory=memory, session_id=value["id"], image=image, sdr_reference_image=reference,
            source=SimpleNamespace(width=value["width"], height=value["height"]),
            adjustments=validate_saved(AdjustmentState, value["adjustments"]),
            local_adjustments=[validate_saved(LocalAdjustment, v) for v in value["locals"]],
            denoise=validate_saved(DenoiseDocumentSettings, value["denoise"]),
            hdr_reference_white_nits=value["white"], color_context=context, edit_revision=0,
            denoise_source_identity=value.get("denoise_source_identity"),
            metadata={"lens_correction": {"pre_tca_noise_model": value["pre_tca_noise_model"]}}
            if "pre_tca_noise_model" in value else {},
            render_cache=SessionRenderCache(image, reference, color_context=context))
        # Compare the photo itself, excluding any added frame or border.
        if (value.get("photo_output") and value.get("native") and value["photo_output"] != value["native"]
                and value.get("lanes") == ["hdr", "sdr"]):
            frame._resize_handoff = (directory, value)
        with _lock: _sessions[value["id"]] = frame
        active[value["id"]] = (directory, value)
        # The worker needs both the fixed limit and what is free right now.
        # Grade's idle textures count against this turn, not every later job.
        value["gpu_budget_cap"] = _activity["budget"] if scheduler.gpu_budget_known else None
        value["budget"] = max(0, _activity["budget"] - _activity["bytes"])
        if value.get("streamed"):
            census = app_memory.snapshot()
            starting = max(app_memory.STARTING, census["totalBytes"] + census["reservedBytes"])
            host_bytes = _streamed_host_bytes(value)
            value["budget"] = min(value["budget"], max(0, app_memory.CEILING - starting - host_bytes))
            from .library_diagnostics import log
            log("gpu_delivery_streamed_admission", starting_bytes=starting, host_transfer_bytes=host_bytes,
                gpu_budget_bytes=value["budget"], ceiling_bytes=app_memory.CEILING)
        return {key: item for key, item in value.items() if key not in {"memory", "file_sources"}}

    @router.get("/{identity}/deep-clean-source")
    def deep_clean_source(identity: str):
        item = active.get(identity)
        if item is None or not item[1].get("deep_clean"):
            raise HTTPException(404, "Deep Clean delivery job expired.")
        return FileResponse(item[0] / "bayer.bin", media_type="application/octet-stream")

    @router.get("/{identity}/deep-clean-source/fit-cache")
    def deep_clean_fit_cache(identity: str, width: int = Query(ge=1), height: int = Query(ge=1),
                             adapter: str = Query(min_length=1, max_length=512)):
        from .config import APP_DATA_DIR
        from .denoise_high_iso_cache import GAIN, KEY, TERMS_BYTES, _stream, cache_identity, read_fit
        from .library_cache import LibraryCache
        from .library_gpu_raw import NotEligible

        with _lock:
            frame = _deep_clean_fit_sources.get(identity)
        if identity in active and frame is not None:
            cache = LibraryCache(APP_DATA_DIR)
            try:
                key, _, gain = cache_identity(frame, width, height, adapter)
                size = width * height * TERMS_BYTES
                if cache.preferences()["enabled"]:
                    file = cache.directory("library-full-pictures") / f"high-iso-fit-{key}.f32"
                    if (handle := read_fit(file, size)) is not None:
                        return StreamingResponse(_stream(handle), media_type="application/octet-stream",
                            headers={KEY: key, GAIN: repr(gain), "Cache-Control": "no-store", "Content-Length": str(size)})
            except (ValueError, OSError, NotEligible):
                pass  # A missing, changed or invalid optional cache is not a GPU failure.
        return Response(status_code=204, headers={"Cache-Control": "no-store"})

    @router.get("/{identity}/dng-source")
    def dng_source(identity: str):
        item = active.get(identity)
        if item is None or item[1].get("operation") != "dng_correction":
            raise HTTPException(404, "GPU DNG job expired.")
        with DeliveryMemory() as memory:
            body = memory.attach(item[1]["memory"]["dng_input"]).tobytes()
        return Response(body, media_type="application/octet-stream")

    @router.get("/{identity}/retouch-source")
    def retouch_source(identity: str):
        item = active.get(identity)
        if item is None or item[1].get("operation") != "retouch":
            raise HTTPException(404, "GPU repair job expired.")
        with DeliveryMemory() as memory:
            body = memory.attach(item[1]["memory"]["retouch_input"]).tobytes()
        return Response(body, media_type="application/octet-stream")

    @router.get("/{identity}/edge-source/{plane}")
    def edge_source(identity: str, plane: int):
        item = active.get(identity)
        if item is None or item[1].get("operation") != "edge_colour":
            raise HTTPException(404, "GPU edge-colour job expired.")
        if not 0 <= plane < 4:
            raise HTTPException(400, "Incorrect edge-colour source plane.")
        with DeliveryMemory() as memory:
            body = memory.attach(item[1]["memory"]["edge_input"])[plane].tobytes()
        return Response(body, media_type="application/octet-stream")

    @router.get("/{identity}/raw-sensor")
    def raw_sensor(identity: str):
        item = active.get(identity)
        if item is None or not item[1].get("raw"):
            raise HTTPException(404, "GPU RAW job expired.")
        with DeliveryMemory() as memory:
            body = memory.attach(item[1]["memory"]["raw"]).tobytes()
        return Response(body, media_type="application/octet-stream")

    @router.post("/{identity}/raw-developed")
    async def raw_developed(identity: str, request: Request):
        item = active.get(identity)
        frame = session(identity)
        if item is None or frame is None or not item[1].get("raw"):
            raise HTTPException(404, "GPU RAW job expired.")
        from .library_gpu_raw import unframe, _orient
        header, body = unframe(await request.body())
        height, width = item[1]["height"], item[1]["width"]
        flip = item[1]["raw"]["flip"]
        sensor_shape = (width, height) if flip in (5, 6) else (height, width)
        if len(body) != height * width * 12:
            raise HTTPException(400, "Incorrect developed RAW size.")
        planes = np.frombuffer(body, dtype="<f4").reshape(3, *sensor_shape)
        pixels = _orient(planes.transpose(1, 2, 0), flip)
        if not np.isfinite(pixels).all():
            raise HTTPException(400, "Invalid developed RAW pixels.")
        np.copyto(frame.image, pixels)
        item[1]["raw_measurements"] = header
        return Response(status_code=204)

    @router.post("/{identity}/reserve")
    def reserve(identity: str, body: dict):
        requested = max(0, int(body["bytes"]))
        minimum = max(0, int(body.get("minimum_bytes", requested)))
        if minimum > requested:
            raise HTTPException(400, "Minimum reservation exceeds the request.")
        with budget_lock:
            accounting()
            if identity not in active: raise HTTPException(404, "GPU delivery job expired.")
            if requested > max(0, _activity["budget"] - _activity["bytes"]):
                raise HTTPException(409, "Grade needs the shared GPU budget.")
            value = active[identity][1]
            if value.get("streamed"):
                # The queue's budget is a planning hint. Other app processes
                # can grow between that estimate and the actual reservation.
                # Give the renderer the smaller safe budget when its graph
                # can still fit, including the whole existing host allowance.
                host = _streamed_host_bytes(value)
                grant = None
                try:
                    if requested <= value["budget"]:
                        grant = app_memory.admit(identity, requested + host, refresh=True,
                                                 minimum=minimum + host)
                except OSError:
                    pass  # An unavailable census is not a grant.
                if not grant or not grant["granted"]:
                    value["memory_refused"] = True
                    raise HTTPException(507, "GPU delivery working set does not fit the app memory ceiling.")
                value.pop("memory_refused", None)
                granted = grant["grantedBytes"] - host
                if granted < requested:
                    from .library_diagnostics import log
                    log("gpu_delivery_streamed_resized_reservation", starting_bytes=grant["totalBytes"],
                        host_transfer_bytes=host, requested_bytes=requested, gpu_budget_bytes=granted)
                requested = granted
            value["reservation"] = requested
            return {"bytes": requested}

    @router.post("/{identity}/grain")
    async def grain_pixels(identity: str, request: Request, x: int, y: int):
        item = active.get(identity)
        if not item or not item[1].get("grain_tiles") or not item[1].get("reservation"):
            raise HTTPException(409, "No active Clean Grain reservation.")
        directory, job = item
        if job.get("receiving_grain") or job.get("invalid_pixels"):
            raise HTTPException(409, "Clean Grain delivery is already in progress or refused.")
        def require_owner():
            if (active.get(identity) is not item or not directory.exists()
                    or (directory / "cancelled").exists()):
                raise HTTPException(409, "Clean Grain job expired.")

        require_owner()
        job["receiving_grain"] = True
        try:
            width, height = job["width"], job["height"]
            if (x, y) != job.get("next_grain", (0, 0)) or y >= height:
                raise InvalidDeliveryPixels("Out-of-order Clean Grain section.")
            columns, rows = min(GRAIN_COLUMNS, width - x), min(GRAIN_ROWS, height - y)
            stride = (columns + 31) // 32 * 32
            body = bytearray()
            async for part in request.stream():
                if len(body) + len(part) > rows * stride * 8:
                    raise InvalidDeliveryPixels("Oversized Clean Grain section.")
                body.extend(part)
            require_owner()
            if len(body) != rows * stride * 8:
                raise InvalidDeliveryPixels("Incomplete Clean Grain section.")
            await asyncio.to_thread(_write_grain_tile, job, body, x, y, rows, columns, stride)
            require_owner()
            job["next_grain"] = (x + columns, y) if x + columns < width else (0, y + rows)
            job["grain_pixels"] = job.get("grain_pixels", 0) + rows * columns
            _atomic(directory / "grain-progress", job["grain_pixels"])
            if job["grain_pixels"] == width * height:
                job["received"] = ["grain"]
        except FileNotFoundError:
            require_owner()
            raise
        except InvalidDeliveryPixels as error:
            job["invalid_pixels"] = str(error)
            _log_gpu_rejection(job, "grain", first_xy=[x, y], stage="native_grain")
            raise HTTPException(422, str(error)) from error
        finally:
            job.pop("receiving_grain", None)
        return Response(status_code=204)

    @router.websocket("/{identity}/rows/{lane}")
    async def stream_pixels(identity: str, lane: str, socket: WebSocket):
        secret = os.environ.get("HDR_FINISHER_DESKTOP_SECRET")
        origin = socket.headers.get("origin")
        item = active.get(identity)
        frame = session(identity)
        if ((secret and not secret_matches(socket.headers.get("x-hdr-finisher-token"), secret))
                or (origin and origin.split("://", 1)[-1] != socket.headers.get("host"))
                or not item or frame is None or not (item[1].get("streamed") or item[1].get("socket_rows"))
                or item[1].get("grain_tiles") or item[1].get("row_file_upload") or lane not in item[1]["lanes"]):
            await socket.close(code=1008)
            return
        _, value = item
        received = value.setdefault("received", [])
        if value.get("invalid_pixels") or value.get("uploading") or value["lanes"][len(received):len(received) + 1] != [lane]:
            await socket.close(code=1008)
            return
        value["uploading"] = lane
        try:
            await socket.accept()
            width, height = value["output"]
            next_row = 0
            deep_clean = value.get("deep_clean")
            max_rows = DEEP_CLEAN_STREAM_ROWS if deep_clean else STREAMED_WRITE_ROWS
            channels = 3 if deep_clean else 4
            with ExitStack() as stack:
                if value.get("socket_rows"):
                    memory = stack.enter_context(DeliveryMemory())
                    output = memory.attach(value["memory"][lane])
                else:
                    stream = stack.enter_context(open(value["memory"][lane]["file"], "r+b", buffering=0))
                while next_row < height:
                    body = await asyncio.wait_for(socket.receive_bytes(), timeout=20)
                    rows, remainder = divmod(len(body) - 4, width * channels * 4)
                    row = int.from_bytes(body[:4], "little")
                    if (identity not in active or remainder or row != next_row
                            or not 1 <= rows <= max_rows or row + rows > height):
                        raise ValueError("Incorrect delivery pixel rows.")
                    if value.get("socket_rows"):
                        output[row:row + rows] = np.frombuffer(body, dtype="<f4", offset=4).reshape(rows, width, 4)
                    else:
                        _write_delivery_rows(stream, body, rows, width, lane, value, frame, row=row, offset=4, channels=channels)
                    next_row += rows
                    if next_row == height:
                        received.append(lane)
                        value["uploading"] = None
                    await socket.send_text("")
            await socket.close()
        except WebSocketDisconnect:
            pass
        except InvalidDeliveryPixels as error:
            value["invalid_pixels"] = str(error)
            await socket.close(code=1008)
        except (KeyError, OSError, ValueError):
            await socket.close(code=1008)
        finally:
            if value.get("uploading") == lane:
                value["uploading"] = None

    async def copy_pixel_body(request: Request, pixels):
        offset = 0
        try:
            async for body in request.stream():
                if offset + len(body) > pixels.size:
                    raise HTTPException(400, "Incorrect delivery pixel size.")
                pixels[offset:offset + len(body)] = np.frombuffer(body, dtype=np.uint8)
                offset += len(body)
        except ClientDisconnect as error:
            from .diagnostics import log

            log("gpu", "gpu_delivery_upload_disconnected", job=request.path_params["identity"],
                lane=request.path_params["lane"], row=request.query_params.get("row"),
                received_bytes=offset, expected_bytes=pixels.size)
            raise HTTPException(409, "GPU delivery upload disconnected.") from error
        if offset != pixels.size:
            raise HTTPException(400, "Incorrect delivery pixel size.")

    @router.post("/{identity}/pixels/{lane}")
    async def pixels(identity: str, lane: str, request: Request, row: int | None = None,
                     rows: int | None = None, plane: int | None = None):
        item = active.get(identity)
        if item is None or lane not in {"hdr", "sdr", "edge", "dng", "retouch"}:
            raise HTTPException(404, "GPU delivery job expired.")
        directory, value = item

        def require_owner():
            # The worker can retire its spool and unlink its mappings before
            # the next accounting pass removes this job from the broker.
            if (active.get(identity) is not item or not directory.exists()
                    or (directory / "cancelled").exists()):
                raise HTTPException(404, "GPU delivery job expired.")

        async def copy_shared(start=0, stop=None):
            with DeliveryMemory() as memory:
                try:
                    target = memory.attach(value["memory"][lane])
                except FileNotFoundError:
                    require_owner()
                    raise
                if plane is not None:
                    target = target[plane]
                await copy_pixel_body(request, target.view(np.uint8).reshape(-1)[start:stop])
            require_owner()

        if lane == "edge":
            if (value.get("operation") != "edge_colour" or plane is None or not 0 <= plane < 3
                    or plane != value.get("next_edge_plane", 0) or value.get("uploading")
                    or row is not None or rows is not None):
                raise HTTPException(400, "Incorrect edge-colour result plane.")
            value["uploading"] = "edge"
            try:
                await copy_shared()
                value["next_edge_plane"] = plane + 1
                if plane == 2:
                    value.setdefault("received", []).append("edge")
            finally:
                value["uploading"] = None
            return Response(status_code=204)
        if plane is not None:
            raise HTTPException(400, "Unexpected delivery plane.")
        if value.get("row_file_upload"):
            frame = session(identity)
            width, height = value["output"]
            received = value.setdefault("received", [])
            if (frame is None or value.get("invalid_pixels") or value.get("uploading") or
                    value["lanes"][len(received):len(received) + 1] != [lane] or
                    row != value.get("next_file_row", 0) or rows is None or
                    not 1 <= rows <= ROW_FILE_MAX_ROWS or row + rows > height or
                    (length := rows * width * 16) > ROW_FILE_MAX_BYTES):
                raise HTTPException(400, "Incorrect delivery pixel rows.")
            value["uploading"] = lane
            try:
                pixels = bytearray(length)
                offset = 0
                async for chunk in request.stream():
                    if offset + len(chunk) > length:
                        raise ValueError("Incorrect delivery pixel size.")
                    pixels[offset:offset + len(chunk)] = chunk
                    offset += len(chunk)
                if offset != length or identity not in active:
                    raise ValueError("Incorrect delivery pixel size.")
                with open(value["memory"][lane]["file"], "r+b", buffering=0) as stream:
                    stream.seek(row * width * 12)
                    _write_delivery_rows(stream, pixels, rows, width, lane, value, frame, row=row)
                if row + rows == height:
                    received.append(lane)
                    value["next_file_row"] = 0
                else:
                    value["next_file_row"] = row + rows
            except (OSError, ValueError) as error:
                if isinstance(error, InvalidDeliveryPixels):
                    value["invalid_pixels"] = str(error)
                raise HTTPException(400, str(error)) from error
            finally:
                value["uploading"] = None
            return Response(status_code=204)
        if value.get("streamed") or value.get("socket_rows") or lane not in value["memory"]:
            raise HTTPException(400, "Unexpected delivery lane.")
        if (row is not None or rows is not None) != bool(value.get("row_upload")):
            raise HTTPException(400, "Incorrect delivery pixel transport.")
        if row is not None or rows is not None:
            width, height = value["output"]
            next_rows = value.setdefault("next_rows", {})
            if (lane not in {"hdr", "sdr"} or row is None or rows is None
                or row != next_rows.get(lane, 0) or not (1 <= rows <= 32) or row + rows > height):
                raise HTTPException(400, "Incorrect delivery pixel rows.")
            stride = width * (12 if value.get("rgb_rows") else 16)
            start, stop = row * stride, (row + rows) * stride
        else:
            start, stop = 0, None
        await copy_shared(start, stop)
        if row is not None:
            next_rows[lane] = row + rows
        if row is None or next_rows[lane] == height:
            value.setdefault("received", []).append(lane)
        return Response(status_code=204)

    @router.post("/{identity}/complete")
    def complete(identity: str, reply: dict):
        # Serialize release with the final census/grant. A renderer watchdog
        # can complete while the reserve request is still running.
        with budget_lock:
            item = active.pop(identity, None)
            if item:
                with _lock: _sessions.pop(identity, None)
                if item[1].get("streamed"):
                    app_memory.admit(identity, 0, release=True)
        if item:
            directory, value = item
            if (error := value.get("invalid_pixels")) is not None:
                reply = {**reply, "error": error, "invalid_delivery": True}
            if reply.get("error") == INVALID_ANCHOR:
                anchor = reply.get("invalid_anchor")
                if not isinstance(anchor, dict):
                    anchor = {}
                _log_gpu_rejection(value, "sdr", count=1, first_xy=None,
                    max_value=anchor.get("value"), limit=anchor.get("limit"),
                    stage="peak_fit_anchor", measurement=anchor.get("measurement"))
                reply["invalid_delivery"] = True
            if reply.get("error") and value.get("memory_refused"):
                reply["memory_refused"] = True
            if value.get("raw") and not reply.get("error"):
                if not value.get("raw_measurements"):
                    reply = {"error": "GPU RAW development was incomplete."}
                else:
                    reply["raw_measurements"] = value["raw_measurements"]
            expected = {"retouch"} if value.get("operation") == "retouch" else {"dng"} if value.get("operation") == "dng_correction" else {"edge"} if value.get("operation") == "edge_colour" else set(value.get("lanes", ("hdr", "sdr")))
            if not reply.get("error") and set(value.get("received", [])) != expected:
                reply = {"error": "GPU delivery returned incomplete lanes."}
            # Batch workers are separate processes whose log lines don't reach
            # backend.log, so the GPU turn of every job is recorded here.
            from .library_diagnostics import log
            log("gpu_delivery_turn", priority=value.get("priority"), error=reply.get("error"),
                total_ms=reply.get("total_ms"), **{k: round(v, 1) for k, v in (reply.get("timings_ms") or {}).items()
                    if isinstance(v, (int, float))})
            try: _atomic(directory / "result.json", reply)
            except FileNotFoundError: pass  # The waiting worker already gave up.
        return {}
    return router
