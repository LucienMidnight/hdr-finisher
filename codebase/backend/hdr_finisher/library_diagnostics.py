"""Searchable library events, bounded recent problems and grouped batch failures."""
from collections import deque
from contextlib import contextmanager
from contextvars import ContextVar
from functools import wraps
import json
import os
from pathlib import Path
import sys
from threading import RLock
import time

from .diagnostics import current_action

_lock = RLock()
_recent = deque(maxlen=50)
_batch = ContextVar("library_diagnostics_batch", default=None)
_sink = None


def log(event, **fields):
    if event.startswith(("picture_", "page_picture_")):
        fields = dict(fields)
        edge = fields.pop("edge", None)
        fields.setdefault("picture_size", "detail preview" if edge == 100000 else "thumbnail" if edge and edge <= 640 else "screen preview" if edge else "camera preview" if "camera_preview" in event else "thumbnail,screen preview,detail preview")
        fields.setdefault("view", "grid,filmstrip" if "camera_preview" in event or "raw_browse" in event else "grid,filmstrip,single,fullscreen,compare")
        fields.setdefault("scope", "shared" if "," in fields["view"] else "view")
        key = fields.pop("key", None)
        if key:
            fields["scene_key" if str(key).startswith("live-") else "picture_key"] = str(key)[5:] if str(key).startswith("live-") else key
    if current_action():
        fields.setdefault("action_id", current_action())
    record = {"event": event, "time": time.time(), **fields}
    with _lock:
        if ("reason" in fields
                and (event, fields["reason"]) != ("highlight_edge_colour", "no_clipped_pixels")
                and event not in {"writer_pause", "writer_resume", "helper_pause", "helper_resume", "kept_picture_replaced",
                                  "kept_picture_cancelled", "grade_resolution_outcome"}):
            _recent.append(record)
    if _sink is not None:
        _sink(record)
    else:
        # A single locked write includes the newline.
        # A packaged windowed process has no stderr, and it closes on shutdown.
        stream = sys.stderr
        if stream is None:
            return
        with _lock:
            try:
                stream.write("[library] " + event + " " + json.dumps({"time": record["time"], **fields}, ensure_ascii=False, default=str) + "\n")
                stream.flush()
            except (OSError, ValueError):
                pass


def recent():
    with _lock:
        return list(_recent)


def problem(event, path, error, action):
    group = _batch.get()
    if group is None:
        log(event, path=str(path), reason=str(error.__cause__ or error), action=action)
        return
    key = (event, str(Path(path).parent), action)
    item = group.setdefault(key, {"count": 0, "examples": []})
    item["count"] += 1
    if len(item["examples"]) < 3:
        item["examples"].append({"path": str(path), "reason": str(error.__cause__ or error)})


@contextmanager
def batch():
    if _batch.get() is not None:
        yield
        return
    groups = {}
    token = _batch.set(groups)
    try:
        yield
    finally:
        _batch.reset(token)
        for (event, folder, action), fields in groups.items():
            log(event, folder=folder, reason=fields["examples"][0]["reason"], action=action, **fields)


def audited(operation, *, milestone=False):
    def decorate(function):
        @wraps(function)
        def call(*args, **kwargs):
            started = time.monotonic()
            values = args[1:] if args and any(hasattr(args[0], key) for key in ("database", "root", "marks")) else args
            context = [([str(item) for item in value[:3]] if isinstance(value, (list, tuple)) else str(value)[:500]) for value in values]
            if milestone:
                log("command_start", operation=operation, context=context, count=len(values[0]) if values and isinstance(values[0], (list, tuple)) else 0)
            with batch():
                try:
                    result = function(*args, **kwargs)
                except Exception as error:
                    from concurrent.futures import CancelledError
                    if not isinstance(error, CancelledError) and not getattr(error, "_library_control", False):
                        log(operation + "_failed", context=context, path=getattr(error, "filename", None), reason=str(error.__cause__ or error), action="request stopped; saved marks retained")
                    raise
            if milestone:
                log("command_end", operation=operation, changed=len(result.get("photos", [])) if isinstance(result, dict) else len(result[0]),
                    skipped=result.get("offline", result.get("skipped", 0)) if isinstance(result, dict) else 0, duration=round(time.monotonic() - started, 3))
            return result
        return call
    return decorate


_lock_samples = {}


def _log_lock_timing(operation, wait_ms, hold_ms):
    # Preserve every slow lock; summarize cheap hot-path acquisitions per minute.
    now = time.monotonic()
    with _lock:
        sample = _lock_samples.setdefault(operation, dict(since=now, count=0, max_wait_ms=0, max_hold_ms=0))
        sample["count"] += 1
        sample["max_wait_ms"] = max(sample["max_wait_ms"], wait_ms)
        sample["max_hold_ms"] = max(sample["max_hold_ms"], hold_ms)
        summary = None
        if now-sample["since"] >= 60:
            summary = dict(sample)
            summary["interval_seconds"] = now-summary.pop("since")
            del _lock_samples[operation]
    if wait_ms >= 10 or hold_ms >= 10:
        log("lock_timing", operation=operation, wait_ms=wait_ms, hold_ms=hold_ms)
    if summary:
        log("lock_timing_summary", operation=operation, **summary)


@contextmanager
def timed_lock(lock, operation):
    """Measure the existing lock scope without changing lock ownership/order."""
    started = time.monotonic()
    lock.acquire()
    acquired = time.monotonic()
    try:
        yield
    finally:
        held = time.monotonic() - acquired
        lock.release()
        _log_lock_timing(operation,
            wait_ms=round((acquired-started)*1000, 3), hold_ms=round(held*1000, 3))


def _startup_progress(phase):
    if os.environ.get("HDR_FINISHER_DESKTOP_PID"):
        print("HDR_FINISHER_PROGRESS " + json.dumps({"phase": phase}), flush=True)


@contextmanager
def startup_phase(phase):
    started = time.perf_counter()
    log("startup_phase_started", phase=phase)
    _startup_progress(phase + " starting")
    try:
        yield
    finally:
        log("startup_phase", phase=phase, duration_ms=round((time.perf_counter()-started)*1000, 2))
        _startup_progress(phase + " completed")


@contextmanager
def startup_imports():
    """Expose slow imports while loading the backend; restore before serving."""
    import builtins
    original = builtins.__import__
    def measured(name, *args, **kwargs):
        started = time.perf_counter()
        try:
            return original(name, *args, **kwargs)
        finally:
            elapsed = (time.perf_counter()-started)*1000
            if elapsed >= 100:
                log("startup_import", module=name, duration_ms=round(elapsed, 2))
                _startup_progress("Imported " + name)
    builtins.__import__ = measured
    try:
        yield
    finally:
        builtins.__import__ = original


class MarksLock:
    """RLock with the outer owner's call site, including unlabelled callers."""
    def __init__(self):
        # Lock order: marks, then the session lock. Never take marks while
        # holding the session lock; an edit must not wait for Library work.
        # Serialize whole-record database updates with the recovery writer,
        # which owns only this lane and never takes the marks lock.
        self.database_lane = RLock()
        self._lock = RLock()
        self._depth = 0
        self._owner = None
        self._longest_hold = {"hold_ms":0,"holder":None}

    def assert_recovery_can_wait(self):
        assert not (self._lock._is_owned() or self.database_lane._is_owned()), (
            "Drain Grade recovery before taking the marks lock or database lane.")

    def metrics(self, reset=False):
        with self._lock:
            value = dict(self._longest_hold)
            if reset: self._longest_hold = {"hold_ms":0,"holder":None}
            return value

    def acquire(self, blocking=True, timeout=-1):
        import threading
        started = time.monotonic()
        previous = self._owner
        if not self._lock.acquire(blocking, timeout):
            return False
        remaining = max(0, timeout - (time.monotonic() - started)) if timeout >= 0 else -1
        if not self.database_lane.acquire(blocking, remaining):
            self._lock.release()
            return False
        if not self._depth:
            # Read frame metadata only; traceback/linecache can read source
            # files from disk, which would itself extend this critical section.
            frame, stack = sys._getframe(1), []
            for _ in range(6):
                if frame is None: break
                stack.append(f"{Path(frame.f_code.co_filename).name}:{frame.f_lineno}:{frame.f_code.co_name}")
                frame = frame.f_back
            del frame
            self._owner = {"thread":threading.current_thread().name,
                "stack":stack,"since":time.monotonic()}
        self._depth += 1
        waited = time.monotonic()-started
        if waited >= .25:
            log("marks_lock_wait",wait_ms=round(waited*1000,3),holder=previous)
        return True

    def release(self):
        self._depth -= 1
        owner = self._owner if not self._depth else None
        if owner: self._owner = None
        held = time.monotonic()-owner["since"] if owner else 0
        if owner and held*1000 > self._longest_hold["hold_ms"]:
            self._longest_hold = {"hold_ms":round(held*1000,3),"holder":owner}
        self.database_lane.release()
        self._lock.release()
        if owner and held >= .25:
            log("marks_lock_hold",hold_ms=round(held*1000,3),holder=owner)

    @contextmanager
    def photo_io(self):
        # Keep competing marks/settings revisions excluded across replace.
        # The recovery writer can progress because this region never writes DB.
        assert self._depth == 1
        self.database_lane.release()
        try:
            yield
        finally:
            self.database_lane.acquire()

    def __enter__(self):
        self.acquire()
        return self

    def __exit__(self, *args):
        self.release()
