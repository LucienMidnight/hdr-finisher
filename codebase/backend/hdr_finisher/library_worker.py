"""Low-priority Library CPU lanes; Grade never decodes their jobs."""
from __future__ import annotations

from concurrent.futures import CancelledError, Future, TimeoutError
from contextlib import contextmanager
import heapq
import multiprocessing
import os
from pathlib import Path
from threading import Condition, Event, RLock, Thread
import time
from uuid import uuid4
from weakref import WeakSet
from .library_diagnostics import log, problem


class ForegroundYield(CancelledError):
    """An intentional checkpoint yield, not a failed photo."""


class DecoderTimeout(ValueError):
    """A retryable deadline, never a broken-photo receipt."""


def _claim_result(future):
    # asyncio.wrap_future can cancel even after a request leaves _pending.
    return future is not None and not future.done() and future.set_running_or_notify_cancel()


def retouch_replay_allowance(repair_count):
    """Base setup and per-repair allowance, with a fixed ceiling per job."""
    return min(30, 2 + 0.25 * repair_count)


class LibraryWorker:
    def __init__(self, root: Path) -> None:
        self.root = Path(root).resolve()
        self._lock = RLock()
        self._connection = None
        self._process = None
        self._reader = None
        self._ready = Event()
        self._pending: dict[str, Future] = {}
        self._reclaims = {}
        self._requests = {}
        self._completions = {}
        self._submitted = set()
        self._work = {}
        self._active = set()
        self._deadline_sample = time.monotonic()
        self._identified_failure = False
        self._stop = Event()
        self._restarts = 0
        self._recovering = False
        self._restart_limit = 3
        self._paused: set[str] = set()
        self._tile_hold_starts = {}
        self._tile_hold_sample = None
        self._full_hold_log = os.environ.get("HDR_FINISHER_TEST_MODE") == "1"
        self._grade_holds: set[str] = set()
        self._grade_active = True
        self._native_caches = WeakSet()
        self._source_foreground = set()
        self._source_reading = set()
        self._closed = False
        self._failure: str | None = None
        self.info: dict = {}

    def start(self) -> None:
        with self._lock:
            if self._closed:
                raise RuntimeError("Library helper is closed.")
            if self._failure:
                raise RuntimeError(self._failure)
            if self._recovering:
                return  # Queue reads without occupying a backend request thread.
            if self._reader is None:
                self._reader = Thread(target=self._supervise, name="hdr-library-results", daemon=True)
                self._reader.start()
        if not self._ready.wait(32):
            raise RuntimeError("Library helper is restarting; try again in a moment.")
        if self._failure:
            raise RuntimeError(self._failure)

    def _launch(self):
        with self._lock:
            if self._closed:
                return None
            context = multiprocessing.get_context("spawn")
            parent, child = context.Pipe()
            process = context.Process(target=_worker_main,
                    args=(child, str(self.root), os.getpid(), bool(self._paused)),
                    name="hdr-library", daemon=False)
            self._connection = parent
            self._process = process
            try:
                process.start()
            except Exception:
                parent.close()
                self._process = None
                self._connection = None
                raise
            finally:
                child.close()
            log("helper_process_started", pid=process.pid)
            return parent

    def _supervise(self):
        while not self._stop.is_set():
            connection = None
            try:
                connection = self._launch()
                if connection is None:
                    return
                self._read_results(connection)
                return
            except (EOFError, OSError, KeyError, RuntimeError) as error:
                with self._lock:
                    if self._closed:
                        return
                    self._ready.clear()
                    self._recovering = True
                    self._flush_tile_hold_log(time.monotonic(), force=True)
                    self._tile_hold_starts.clear()
                    active = list(self._active)
                    process = self._process
                    self._connection = None
                # EOF can arrive just before Windows reports the process exit.
                # Observe natural exit before attributing a crash; a protocol
                # error in a still-live helper must not accuse an active photo.
                if process is not None:
                    process.join(timeout=3)
                with self._lock:
                    if (not self._identified_failure and len(active) == 1
                            and active[0] in self._pending
                            and self._requests[active[0]].get("command") in {"thumbnail", "picture", "native", "live-scene", "live-fallback"}
                            and process is not None and process.exitcode not in (None, 0)):
                        self._set_aside(active[0], "The photo decoder stopped while reading this file. The file was set aside; other photos continue.")
                    self._work.clear()
                    self._active.clear()
                    self._identified_failure = False
                    log("helper_stopped", reason=repr(error), pending=len(self._pending), action="waiting requests retained; Grade unaffected")
                # Dispose the failed generation before launching another. Never
                # hold the control lock during process joins or restart backoff.
                if process is not None:
                    if process.is_alive():
                        process.terminate()
                    process.join(timeout=3)
                    if process.is_alive():
                        process.kill()
                        process.join()
                if connection is not None:
                    connection.close()
                with self._lock:
                    self._submitted.clear()
                    stopped = [key for key in self._completions if key not in self._requests]
                for key in stopped:
                    self._acknowledge(key)
                with self._lock:
                    if self._closed:
                        return
                    if self._restarts >= self._restart_limit:
                        self._failure = "Library helper stopped after repeated problems."
                        self._recovering = False
                        pending = list(self._pending.values())
                        self._pending.clear()
                        self._requests.clear()
                        log("helper_restart_exhausted", reason=repr(error), restarts=self._restarts, action="automatic attempts stopped; restart app; Grade unaffected")
                    else:
                        pending = None
                        self._restarts += 1
                        log("helper_restart", reason=repr(error), restarts=self._restarts, action="restart automatically; replay read-only waiting requests")
                if pending is not None:
                    for key in list(self._completions):
                        self._acknowledge(key)
                    for future in pending:
                        if _claim_result(future):
                            future.set_exception(RuntimeError(self._failure))
                    self._ready.set()
                    return
                if self._stop.wait(min(2, .5 * self._restarts)):
                    return

    def submit_thumbnail(self, value: str, size: int = 256, *, fast_only: bool = False, embedded_only: bool = False,
                         priority: int = 10) -> tuple[str, Future]:
        self.start()
        job_id = uuid4().hex
        future = Future()
        with self._lock:
            if self._closed or self._failure:
                raise RuntimeError(self._failure or "Library helper is closed.")
            # Bound requests as well as decoder concurrency; no unbounded RAM
            # growth when several clients browse very large folders.
            if len(self._pending) >= 256:
                raise RuntimeError("Library helper queue is full.")
            self._pending[job_id] = future
            try:
                self._requests[job_id] = {"command": "thumbnail", "id": job_id,
                    "path": str(value), "size": int(size), "fast_only": bool(fast_only), "embedded_only": bool(embedded_only), "priority": int(priority)}
                if self._connection is not None and not self._recovering:
                    self._connection.send(self._requests[job_id])
            except (EOFError, OSError) as exc:
                problem("helper_send_failed", value, exc, "request retained for automatic helper restart")
        return job_id, future

    @staticmethod
    def completion(release):
        done = Future()
        done.add_done_callback(lambda _: release())
        return done

    def _acknowledge(self, job_id):
        with self._lock:
            self._submitted.discard(job_id)
            completion = self._completions.pop(job_id, None)
        if completion is not None and not completion.done():
            completion.set_result(None)

    def submit_library(self, command: str, *, priority: int = 10, completion=None, **arguments) -> tuple[str, Future]:
        if command not in {"picture", "native", "scan", "scan-page", "tree", "metadata", "kept-check", "overlay", "live-scene", "live-fallback", "stored-screen-write", "stored-screen-build"}:
            raise ValueError("Unknown library helper command.")
        self.start()
        job_id = uuid4().hex
        future = Future()
        with self._lock:
            if self._closed or self._failure:
                raise RuntimeError(self._failure or "Library helper is closed.")
            if len(self._pending) >= 256:
                raise RuntimeError("Library helper queue is full.")
            self._pending[job_id] = future
            try:
                self._requests[job_id] = {**arguments, "command": command, "id": job_id, "priority": priority,
                    "foreground_yield": completion is not None}
                if completion is not None:
                    self._completions[job_id] = completion
                if self._connection is not None and not self._recovering:
                    if completion is not None:
                        self._submitted.add(job_id)
                    self._connection.send(self._requests[job_id])
            except (EOFError, OSError) as exc:
                problem("helper_send_failed", arguments.get("path", arguments.get("paths", [])), exc, "request retained for automatic helper restart")
        return job_id, future

    def require_scene_tier(self, path, source_quality, edge):
        from .library_live import quality
        with self._lock:
            for job in self._requests.values():
                if job.get("command") == "live-scene" and job.get("path") == path and quality(job.get("document")) == source_quality:
                    edges = job.setdefault("edges", [job["edge"]])
                    if edge not in edges: edges.append(edge)
                    self._send(dict(command="scene-tier", id=job["id"], edge=edge))

    def prioritize(self, job_id, priority):
        with self._lock:
            request = self._requests.get(job_id)
            if request and priority < request["priority"]:
                request["priority"] = priority
                self._send({"command": "prioritize", "id": job_id, "priority": priority})

    def submit_browse_picture(self, *, completion=None, **arguments) -> tuple[str, Future]:
        """Non-RAW browsing owns its job, independently of HTTP waiters."""
        from .library_pictures import picture_key
        key = picture_key(arguments["path"], arguments["edge"], arguments["quality"])
        self.start()
        with self._lock:
            for job_id, request in self._requests.items():
                if request.get("browse_key") == key:
                    priority = min(request["priority"], arguments.get("priority", 10))
                    request["priority"] = priority
                    self._send({"command": "prioritize", "id": job_id, "priority": priority})
                    break
            else:
                return self.submit_library("picture", browse_key=key, completion=completion, **arguments)
            pending = self._pending[job_id]
        # The existing helper job already owns a reservation.
        if completion is not None:
            completion.cancel()
        return job_id, pending

    def thumbnail(self, value: str, size: int = 256, *, fast_only: bool = False, embedded_only: bool = False,
                  cancel_event: Event | None = None) -> Path:
        job_id, future = self.submit_thumbnail(value, size, fast_only=fast_only, embedded_only=embedded_only,
                                              priority=0 if fast_only else 10)
        try:
            while True:
                if cancel_event is not None and cancel_event.is_set():
                    raise CancelledError("Thumbnail job was cancelled.")
                try:
                    return future.result(timeout=0.1)
                except TimeoutError:
                    continue
        except BaseException:
            self.cancel(job_id)
            raise

    def cancel(self, job_id: str) -> bool:
        with self._lock:
            future = self._pending.pop(job_id, None)
            self._requests.pop(job_id, None)
            if job_id in self._work:
                self._work[job_id]["state"] = "stopping"
            if future is None:
                return False
            future.cancel()
            self._send({"command": "cancel", "id": job_id})
            unsent = job_id in self._completions and job_id not in self._submitted
        if unsent:
            self._acknowledge(job_id)
        return True

    def watch_native(self, cache):
        """Backend native owners yield at the same gate as helper owners."""
        with self._lock:
            self._native_caches.add(cache)
            cache.pause_native(bool(self._paused), trim=bool(self._paused - {"grade-foreground"}))

    def pause(self, reason: str, paused: bool, *, action: str = "hold changed") -> None:
        with self._lock:
            was_paused = bool(self._paused)
            owner_was_paused = reason in self._paused
            if paused:
                self._paused.add(reason)
            else:
                self._paused.discard(reason)
            if owner_was_paused != paused:
                self._log_hold(reason, paused, action, was_paused != bool(self._paused))
            if bool(self._paused) != was_paused:
                log("helper_pause" if self._paused else "helper_resume", reason="Grade/import/export" if reason != "manual" else "manual", owner=reason, owners=sorted(self._paused), action=action)
            if paused and reason != "grade-foreground":
                for key, request in list(self._requests.items()):
                    if request.get("gpu_invalid_pixels"):
                        self.cancel(key)
            for cache in self._native_caches:
                cache.pause_native(bool(self._paused), trim=reason != "grade-foreground")
            self._send({"command": "pause", "paused": bool(self._paused), "grade_foreground": "grade-foreground" in self._paused,
                        "trim_native": reason != "grade-foreground"})

    def _flush_tile_hold_log(self, now, *, force=False):
        sample = self._tile_hold_sample
        if sample and (force or now - sample["since"] >= 10):
            self._tile_hold_sample = None
            log("helper_tile_hold_summary", count=sample["count"], max_hold_ms=sample["max_ms"],
                interval_seconds=round(now - sample["since"], 2))

    def _log_hold(self, owner, paused, action, gate_changed):
        # Source chunks often borrow an already-held gate. Preserve actual gate
        # changes and long holds; the individual fast nested chunks add no wait.
        now = time.monotonic()
        self._flush_tile_hold_log(now)
        if not self._full_hold_log and owner.startswith("GET /api/session/") and "/source-tile/" in owner:
            if paused:
                self._tile_hold_starts[owner] = now
            else:
                started = self._tile_hold_starts.pop(owner, None)
                if not gate_changed and started is not None:
                    held_ms = round((now - started) * 1000)
                    if held_ms >= 100:
                        log("helper_hold", owner=owner, action=action, acquired=False, hold_ms=held_ms, owners=sorted(self._paused))
                    else:
                        if self._tile_hold_sample is None:
                            self._tile_hold_sample = dict(since=now, count=0, max_ms=0)
                        sample = self._tile_hold_sample
                        sample["count"] += 1
                        sample["max_ms"] = max(sample["max_ms"], held_ms)
            # helper_pause / helper_resume already records real transitions.
            return
        log("helper_hold", owner=owner, action=action, acquired=paused, owners=sorted(self._paused))

    def foreground_source(self, key, active):
        # Source reads/LibRaw run outside this helper; indexing must see them too.
        with self._lock:
            if active:
                self._source_foreground.add(key)
            else:
                self._source_foreground.discard(key)
            self._send({"command": "source-busy", "active": bool(self._source_foreground)})

    def reading_source(self, key, active):
        with self._lock:
            if active:
                self._source_reading.add(key)
            else:
                self._source_reading.discard(key)
            self._send({"command": "source-reading", "active": bool(self._source_reading)})

    def grade_active(self, active):
        """Revoke this view's leases; an old request cannot reacquire on return."""
        with self._lock:
            self._grade_active = bool(active)
            if not active:
                for reason in tuple(self._grade_holds) + ("client:grading",):
                    self.pause(reason, False, action="Grade view left")
                self._grade_holds.clear()

    @contextmanager
    def busy(self, owner="Grade operation", *, grade=False):
        reason = f"{owner}:{uuid4().hex}"
        with self._lock:
            if not grade or self._grade_active:
                if grade:
                    self._grade_holds.add(reason)
                self.pause(reason, True, action="request started")
        try:
            yield
        finally:
            with self._lock:
                self.pause(reason, False, action="request finished or cancelled")
                self._grade_holds.discard(reason)

    def _send(self, message: dict) -> None:
        if self._connection is not None and not self._closed and not self._failure:
            try:
                self._connection.send(message)
            except (EOFError, OSError) as error:
                log("helper_control_failed", operation=message["command"], reason=str(error), action="reader fails waiting requests when pipe closes")

    def reclaim_waiting(self, needed):
        token, done = uuid4().hex, Event()
        with self._lock:
            if self._connection is None or self._closed or self._failure: return 0
            self._reclaims[token] = done
            self._send(dict(command="memory-pressure", level="shortage", request=token, needed=needed))
        try:
            while not done.wait(.25):
                if self._stop.is_set() or not self._process.is_alive():
                    raise RuntimeError("Helper stopped during cache reclamation")
            return done.released
        finally:
            with self._lock: self._reclaims.pop(token, None)

    @staticmethod
    def decoder_timeout(path):
        # Steve approved per-type baselines scaled by source size, capped at
        # five minutes of active work. Queueing and Grade pauses are excluded.
        suffix = Path(path or "").suffix.lower()
        baseline = {".dng": 135, ".avif": 81, ".exr": 16, ".png": 15,
                ".jxl": 6, ".raf": 17, ".heic": 9, ".heif": 9,
                ".jpg": 5, ".jpeg": 5, ".tif": 5, ".tiff": 5,
                ".arw": 5, ".cr2": 5, ".cr3": 5, ".orf": 5,
                ".rw2": 5, ".nef": 5, ".hdr": 5, ".pfm": 5}.get(suffix, 135)
        try:
            from .library_estimates import dimensions
            width,height=dimensions(path)
            return min(300., baseline * max(1., width*height/24_000_000))
        except Exception:
            return baseline

    @staticmethod
    def cpu_stall_timeout(path):
        # 50 MP DSC00636 measured 56.4 s before reduction optimization on PC.
        # Allow at least twice that whole decode without progress; preserve
        # longer existing codec allowances. Real band progress renews this.
        return max(120., LibraryWorker.decoder_timeout(path))

    def _set_aside(self, key, reason, timed_out=False):
        request = self._requests.pop(key, {})
        future = self._pending.pop(key, None)
        self._work.pop(key, None)
        if _claim_result(future):
            from .media_browser import MediaBrowserError
            future.set_exception(DecoderTimeout(reason) if timed_out else MediaBrowserError(reason))
        log("helper_file_set_aside", path=request.get("path"), reason=reason,
            action="file not replayed; remaining requests recover")

    def _check_deadlines(self):
        now = time.monotonic()
        with self._lock:
            elapsed = now - self._deadline_sample
            self._deadline_sample = now
            for key, work in list(self._work.items()):
                request = self._requests.get(key, {})
                if request.get("command") not in {"thumbnail", "picture", "native", "live-scene", "live-fallback"}:
                    continue
                if work.get("phase") == "retouch_replay":
                    work["retouch_elapsed"] += elapsed
                    if work["retouch_elapsed"] > retouch_replay_allowance(work["repair_count"]):
                        self._send({"command": "cancel", "id": key})
                        self._set_aside(key, "Library Retouch replay took too long. Try again.", timed_out=True)
                    continue
                if request.get("gpu_invalid_pixels") and work.get("phase") == "cpu_edge_fallback":
                    from .library_edge_fallback import RECONSTRUCTION_TIMEOUT_SECONDS
                    work["edge_elapsed"] = work.get("edge_elapsed", 0) + elapsed
                    if work["edge_elapsed"] > RECONSTRUCTION_TIMEOUT_SECONDS:
                        self._send({"command":"cancel", "id":key})
                        self._set_aside(key, "Library CPU edge colour reconstruction timed out. Try again.", timed_out=True)
                    continue
                if not self._paused:
                    work["elapsed"] = work.get("elapsed", 0) + elapsed
                limit = self.cpu_stall_timeout(request.get("path")) if work.get("cpu") else self.decoder_timeout(request.get("path"))
                if work.get("elapsed", 0) > limit:
                    self._identified_failure = True
                    self._set_aside(key, "This photo took too long. Try again.", timed_out=True)
                    # The native decoder may not honour cancellation. Restart the
                    # disposable helper; the timed-out request is never replayed.
                    raise RuntimeError("Library decoder time limit exceeded")

    def _read_results(self, connection) -> None:
        started = time.monotonic()
        ready = False
        try:
            while not self._stop.is_set():
                # The consumer now owns the completed future. An idle result
                # reader must not keep its last full portable scene or traceback.
                message = future = exception = None
                self._check_deadlines()
                if not connection.poll(.25):
                    if not self._process.is_alive():
                        raise RuntimeError(f"helper exited with code {self._process.exitcode}")
                    if not ready and time.monotonic() - started > 30:
                        raise RuntimeError("helper did not report ready within 30 seconds")
                    continue
                message = connection.recv()
                if message.get('event') == 'memory-reclaimed':
                    with self._lock:
                        done = self._reclaims.get(message['request'])
                        if done:
                            done.released = message.get('released', 0)
                            done.set()
                    continue
                if message.get('event')=='memory-claim':
                    from . import app_memory
                    key='helper-'+str(self._process.pid)+'-'+message['key']
                    granted=app_memory.claim(key,message['share'],message['bytes'])
                    if message.get('request'):
                        with self._lock:
                            self._send(dict(command='memory-result',request=message['request'],granted=granted))
                    continue
                if message.get('event')=='memory':
                    continue
                if message.get("event") == "diagnostic":
                    record = message["record"]
                    log(record.pop("event"), **record)
                    continue
                if message.get("event") == "job-started":
                    with self._lock:
                        self._active.add(message["id"])
                    continue
                if message.get("event") == "work":
                    if message.get("done"):
                        self._acknowledge(message["id"])
                    with self._lock:
                        if message.get("done"):
                            self._work.pop(message["id"], None)
                            self._active.discard(message["id"])
                        else:
                            previous = self._work.get(message["id"], {})
                            self._work[message["id"]] = dict(path=message.get("path"), stage=message["stage"],
                                state=previous.get("state", "running" if message["id"] in self._pending else "stopping"),
                                cpu=message.get("cpu", False),
                                elapsed=0 if message.get("cpu") else previous.get("elapsed", 0), edge_elapsed=previous.get("edge_elapsed", 0),
                                retouch_elapsed=previous.get("retouch_elapsed", 0),
                                repair_count=previous.get("repair_count") or message.get("repair_count", 0),
                                phase=message.get("phase"))
                    continue
                if message.get("event") == "ready":
                    log("helper_ready", pid=message.get("pid"))
                    log("helper_start", pid=message.get("pid"), action="helper ready")
                    with self._lock:
                        self._work.clear()
                        self._active.clear()
                        self.info = message
                        ready = True
                        self._recovering = False
                        connection.send({"command":"pause", "paused":bool(self._paused),
                            "grade_foreground":"grade-foreground" in self._paused,
                            "trim_native":bool(self._paused - {"grade-foreground"})})
                        connection.send({"command": "source-busy", "active": bool(self._source_foreground)})
                        connection.send({"command": "source-reading", "active": bool(self._source_reading)})
                        for job in self._requests.values():
                            if job["id"] in self._completions:
                                self._submitted.add(job["id"])
                            connection.send(job)
                        self._ready.set()
                    continue
                with self._lock:
                    future = self._pending.pop(message["id"], None)
                    self._requests.pop(message["id"], None)
                if not _claim_result(future):
                    continue
                if "result" in message:
                    future.set_result(message["result"])
                elif message.get("foreground_yield"):
                    future.set_exception(ForegroundYield("Library yielded to Grade"))
                elif "path" in message:
                    future.set_result(Path(message["path"]))
                else:
                    from .media_browser import MediaBrowserError, MediaBrowserInterpretationRequired
                    error = message.get("error", "Library job failed.")
                    if message.get("errno") is not None or message.get("winerror") is not None:
                        exception = OSError(message.get("errno"), error)
                        if message.get("winerror") is not None:
                            exception.winerror = message["winerror"]
                    elif message.get("reason"):
                        exception = MediaBrowserInterpretationRequired(error,
                            reason=message["reason"], profile_name=message.get("profile_name"))
                    else:
                        exception = MediaBrowserError(error)
                    future.set_exception(exception)
        finally:
            from . import app_memory
            prefix='helper-'+str(self._process.pid)+'-'
            with app_memory._lock:
                for key in list(app_memory._caches):
                    if key.startswith(prefix):app_memory.forget(key)
            if self._closed:
                self._ready.set()

    def status(self) -> dict:
        with self._lock:
            return {**self.info, "running": bool(self._process and self._process.is_alive()),
                    "jobs": list(self._work.values()) + [dict(path=r.get("path"),stage="Waiting to develop photo",state="waiting") for k,r in self._requests.items() if k not in self._work and r.get("command") in {"live-scene","live-fallback"}],
                    "pending": len(self._pending), "source_busy": bool(self._source_foreground), "paused": bool(self._paused), "pause_owners": sorted(self._paused), "writer_pause_owners": sorted(self._paused - self._grade_holds - {"client:grading"}), "manual_paused": "manual" in self._paused,
                    "failure": self._failure, "restarts": self._restarts, "recovering": self._recovering}

    def close(self) -> None:
        with self._lock:
            if self._closed:
                return
            self._flush_tile_hold_log(time.monotonic(), force=True)
            self._tile_hold_starts.clear()
            self._send({"command": "stop"})
            log("helper_stop", pending=len(self._pending), action="app closing; pending requests cancelled")
            self._closed = True
            self._stop.set()
            self._ready.set()
            process, connection = self._process, self._connection
            pending = list(self._pending.values())
            self._pending.clear()
            self._requests.clear()
            self._work.clear()
            self._active.clear()
        for future in pending:
            future.cancel()
        if process is not None:
            process.join(timeout=3)
            if process.is_alive():
                process.terminate()
                process.join(timeout=3)
            if process.is_alive():
                process.kill()
                process.join()
        if connection is not None:
            connection.close()
        for key in list(self._completions):
            self._acknowledge(key)


def _lower_priority() -> str:
    if os.name == "nt":
        import ctypes
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.GetCurrentProcess.restype = ctypes.c_void_p
        kernel32.SetPriorityClass.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
        if not kernel32.SetPriorityClass(kernel32.GetCurrentProcess(), 0x00004000):
            raise OSError(ctypes.get_last_error(), "Could not lower library process priority")
        return "below_normal"
    os.nice(10)
    return "nice_10"


def _worker_main(connection, root: str, parent_pid: int, paused: bool) -> None:
    try:
        _worker_main_impl(connection, root, parent_pid, paused)
    except Exception as error:
        from . import library_diagnostics
        library_diagnostics._sink = None
        log("helper_boot_failed", root=root, reason=repr(error), action="helper exits; parent fails waiting requests; Grade unaffected")
        raise


def helper_lane(job):
    if job.get("gpu_invalid_pixels") and job["command"] == "live-scene":
        return "edge-cpu"
    if job["command"] in {"stored-screen-write", "stored-screen-build"}:
        return "stored"
    if job["command"] in {"picture", "native", "live-scene", "live-fallback"}:
        return "picture"
    if job["command"] == "overlay":
        return "main" if job.get("quality")=="camera" or (job.get("kind")=="exposure" and job.get("priority",85)<50) else "kept"
    if job.get("checking"):
        return "check"
    return "index" if job.get("background") else "main"


def _worker_main_impl(connection, root: str, parent_pid: int, paused: bool) -> None:
    # Partition CPU capacity between simultaneous photos and native libraries.
    # OS priority and pause/yield gates, rather than reserved cores, protect Grade.
    from .cpu_budget import native_threads as thread_budget, photo_lanes, logical_cpus
    native_threads = thread_budget()
    lanes = photo_lanes()
    for name in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[name] = str(native_threads)
    os.environ["HDR_CPU_THREADS"] = str(native_threads)
    priority = _lower_priority()
    from .media_browser import MediaBrowserStore, MediaBrowserInterpretationRequired
    from .launcher import _parent_is_alive
    from .library_pictures import LibraryPictureCache
    from .library_folders import scan_folder, folder_tree
    pictures = LibraryPictureCache(root)
    browser = MediaBrowserStore(Path(root))
    condition = Condition()
    write_lock = RLock()
    queue: list[tuple[int, int, dict]] = []
    jobs: dict[str, Event] = {}
    stopping = Event()
    sequence = 0
    scene_edges = {}
    state = {"paused": paused, "grade_foreground": False, "foreground": 0, "checking": 0, "source_busy": False,
             "source_reading": False, "developing": 0, "scanning": 0}

    lane = helper_lane

    def reply(message):
        with write_lock:
            connection.send(message)

    from . import app_memory
    memory_waiters={}
    memory_lock=RLock()
    def remote_claim(key,share,size):
        # Reductions never wait for a response; pressure callbacks can run on
        # the helper's message thread. Growth is admitted by the backend owner.
        if size<=app_memory._caches.get(key,{}).get('bytes',0):
            reply(dict(event='memory-claim',key=key,share=share,bytes=size))
            return True
        request=uuid4().hex;done=Event();value={}
        with memory_lock:memory_waiters[request]=(done,value)
        try:
            reply(dict(event='memory-claim',key=key,share=share,bytes=size,request=request))
            return done.wait(5) and value.get('granted',False)
        finally:
            with memory_lock:memory_waiters.pop(request,None)
    previous_claim=app_memory._remote_claim
    app_memory._remote_claim=remote_claim
    from . import library_diagnostics
    library_diagnostics._sink = lambda record: reply({"event": "diagnostic", "record": record})

    def decode(kind="main"):
        while not stopping.is_set():
            with condition:
                while not stopping.is_set():
                    candidates = [(item, index) for index, item in enumerate(queue) if lane(item[2]) == kind
                                  and (not state["paused"] or item[2].get("close") or
                                       (state["grade_foreground"] and item[2].get("foreground_yield")))]
                    blocked = state["source_reading"] if kind in {"picture", "edge-cpu"} else state["source_busy"]
                    if candidates and (kind in {"main", "stored"} or not blocked or any(item[0][2].get("close") for item in candidates)) and (kind not in {"picture", "edge-cpu"} or state["foreground"] < lanes):
                        _, index = min(candidates)
                        _priority, _sequence, job = queue.pop(index)
                        heapq.heapify(queue)
                        break
                    condition.wait(timeout=0.25)
                if stopping.is_set():
                    return
                started = time.perf_counter()
                log("picture_helper_job_started" if kind == "picture" else "helper_job_started", job=job["id"], request=job.get("trace_id"), operation=job["command"], edge=job.get("edge"), path=job.get("path"), queue_ms=round((time.time()-job["queued_at"])*1000, 2))
                cancelled = jobs.get(job["id"])
                if cancelled is None or cancelled.is_set():
                    continue
                if kind == "check":
                    state["checking"] += 1
                elif kind in {"picture", "edge-cpu"}:
                    state["foreground"] += 1
                if kind in {"picture", "edge-cpu"}: state["developing"] += 1
                if job["command"] == "scan-page": state["scanning"] += 1

                from .library_metadata import pause_readers
                pause_readers(state["paused"] or state["source_busy"] or bool(state["developing"]) or bool(state["scanning"]))
            reply({"event": "job-started", "id": job["id"]})
            waited = [0.]
            def yielding():
                wait_started = time.perf_counter()
                # Background indexing waits for visible work, grading and export.
                while not cancelled.is_set() and not stopping.is_set():
                    with condition:
                        if job.get("foreground_yield") and state["grade_foreground"]:
                            raise ForegroundYield()
                        # Maps outrank folder checks. Only checks
                        # wait for that lane, never the reverse (including a
                        # second queued map while the first one is running).
                        allowed = {"index", "check", "stored"} if kind == "check" else {"index", "kept", "stored"}
                        if kind == "kept":
                            allowed.add("check")
                        if (not state["paused"] and (kind == "stored" or not state["source_busy"]) and (
                                not state["foreground"]
                                and (kind in {"check", "kept"} or not state["checking"])
                                and all(lane(item[2]) in allowed for item in queue))):
                            break
                        condition.wait(timeout=0.05)
                waited[0] += time.perf_counter()-wait_started
                return cancelled.is_set() or stopping.is_set()

            def checkpoint():
                if job.get("foreground_yield") and state["grade_foreground"]:
                    raise ForegroundYield()
                return cancelled.is_set()

            last_stage = [None, time.perf_counter()]
            def progress(stage, text):
                if checkpoint(): raise CancelledError()
                if stage == last_stage[0] and time.perf_counter()-last_stage[1] < 1: return
                now = time.perf_counter()
                log("picture_preparation_stage", edge=job.get("edge"), job=job["id"], path=job.get("path"), stage=stage,
                    previous_stage=last_stage[0], duration_ms=(now-last_stage[1])*1000)
                last_stage[:] = [stage, now]
                message = {"event":"work", "id":job["id"], "path":job.get("path"), "stage":text, "phase":stage, "cpu":True}
                if stage == "retouch_replay":
                    message["repair_count"] = sum(
                        isinstance(record, dict) and record.get("enabled", True) is not False
                        for record in (job.get("document") or {}).get("repairs", []))
                reply(message)
            check = yielding if kind in {"index", "check", "kept", "stored"} else checkpoint
            try:
                if job["command"] in {"thumbnail", "picture", "native", "live-scene", "live-fallback"}:
                    progress("reading", "Reading photo")
                if job.get("foreground_yield") and checkpoint():
                    raise CancelledError()
                if job["command"] == "stored-screen-build":
                    from .library_build_previews import build_cpu
                    output=build_cpu(root,job['path'],job.get('document'),job['display_width'],job['display_height'],check)
                    result={"id":job['id'],"result":output}
                elif job["command"] == "stored-screen-write":
                    from .library_screen_previews import StoredScreenPreviews
                    if check(): raise CancelledError()
                    output = StoredScreenPreviews(root).write(job['identity'], Path(job['body_path']).read_bytes(),
                        job['width'], job['height'], job['stride'], check,
                        source_width=job['source_width'], source_height=job['source_height'], protected=job.get('protected',False))
                    result = {"id": job['id'], "result": output}
                elif job["command"] == "overlay":
                    from .library_overlays import OverlayMaps
                    output = OverlayMaps(root).build(job["path"],job["kind"],job["quality"],cancelled=check)
                    result = {"id":job["id"],"result":output}
                elif job["command"] == "live-fallback":
                    from .library_live import fallback_picture
                    output = fallback_picture(root, job["path"], job.get("document"), job["edge"], checkpoint, progress=progress)
                    result = {"id": job["id"], "result": output}
                elif job["command"] == "live-scene":
                    from .library_live import develop_cpu
                    from .library_edge_fallback import rejected_gpu_pixels
                    with rejected_gpu_pixels(job.get("gpu_invalid_pixels", False)):
                        output = develop_cpu(root, job["path"], job.get("document"), job["edge"], checkpoint, progress=progress, draw_first=job.get("draw_first", False), edges=job.get("edges"))
                    result = {"id": job["id"], "result": output}
                elif job["command"] == "picture":
                    output = pictures.build(job["path"], job["edge"], job["quality"], checkpoint)
                    result = {"id": job["id"], "result": output}
                elif job["command"] == "native":
                    output = pictures.build_native(job["path"], job["center_x"], job["center_y"], job["width"], job["height"], checkpoint)
                    result = {"id": job["id"], "result": output}
                elif job["command"] == "kept-check":
                    from .library_folders import check_kept
                    result = {"id": job["id"], "result": check_kept(job["paths"], check)}
                elif job["command"] == "metadata":
                    from .library_metadata import read_metadata
                    result = {"id": job["id"], "result": read_metadata(job["paths"], check, parallel=bool(job.get("background")), allow_cloud=job.get("priority") == 0)}
                elif job["command"] == "scan-page":
                    from .library_folders import scan_page
                    output = scan_page(job["token"], job["path"], cancelled.is_set,
                        before_page=check, close=job.get("close",False), restart=job.get("restart",False))
                    result = {"id":job["id"],"result":output}
                elif job["command"] in {"scan", "tree"}:
                    output = scan_folder(job["path"], check, fingerprints=True) if job["command"] == "scan" else folder_tree(job["path"], check)
                    result = {"id": job["id"], "result": output}
                else:
                    output = browser.thumbnail(job["path"], job["size"], fast_only=job["fast_only"], embedded_only=job.get("embedded_only", False), cancel_event=cancelled)
                    result = {"id": job["id"], "path": str(output)}
            except ForegroundYield:
                result = {"id": job["id"], "foreground_yield": True}
            except MediaBrowserInterpretationRequired as exc:
                log("picture_helper_interpretation_required" if kind == "picture" else "helper_interpretation_required", path=job.get("path"), reason=str(exc), action="interpretation requested; photo untouched")
                result = {"id": job["id"], "error": str(exc), "reason": exc.reason,
                          "profile_name": exc.profile_name}
            except Exception as exc:
                if not isinstance(exc, CancelledError) and not cancelled.is_set():
                    log("picture_helper_job_failed" if kind == "picture" else "helper_job_failed", operation=job["command"], paths=job.get("path", job.get("paths")), reason=repr(exc), action="request failed; saved marks retained")
                result = {"id": job["id"], "error": str(exc)}
                if isinstance(exc, OSError):
                    result.update(errno=exc.errno, winerror=getattr(exc, "winerror", None))
            log(("picture_" if kind == "picture" else "") + ("helper_job_cancelled" if cancelled.is_set() or stopping.is_set() else "helper_job_finished"), job=job["id"], request=job.get("trace_id"), operation=job["command"], edge=job.get("edge"), path=job.get("path"), outcome="cancelled" if cancelled.is_set() or stopping.is_set() else "yielded" if result.get("foreground_yield") else "failed" if "error" in result else "completed", last_stage=last_stage[0], stage_ms=round((time.perf_counter()-last_stage[1])*1000,2), work_ms=round((time.perf_counter()-started-waited[0])*1000, 2), yield_ms=round(waited[0]*1000, 2))
            with condition:
                jobs.pop(job["id"], None)
                scene_edges.pop(job["id"], None)
                if kind == "check":
                    state["checking"] -= 1
                elif kind in {"picture", "edge-cpu"}:
                    state["foreground"] -= 1
                if kind in {"picture", "edge-cpu"}: state["developing"] -= 1
                if job["command"] == "scan-page": state["scanning"] -= 1
                pause_readers(state["paused"] or state["source_busy"] or bool(state["developing"]) or bool(state["scanning"]))
                condition.notify_all()
            job_id = job["id"]
            if not cancelled.is_set() and not stopping.is_set():
                try:
                    reply(result)
                    from . import app_memory
                    # The pipe has delivered these bytes; retain source caches until
                    # their working share or an explicit pressure event trims them.
                    pictures.trim_memory(0)
                    reply(dict(event='memory',bytes={k:v['bytes'] for k,v in app_memory.cache_snapshot().items()}))
                except (EOFError, OSError) as error:
                    library_diagnostics._sink = None
                    log("picture_helper_reply_failed" if kind == "picture" else "helper_reply_failed", operation=job["command"], edge=job.get("edge"), path=job.get("path"), reason=str(error), action="lane exits; parent detects closed helper")
                    return
            # Idle decoder threads must not retain their last portable scene.
            # Its base64 handoffs have already crossed the pipe; cache ownership
            # is separate and is reclaimed through app_memory above.
            output = result = job = candidates = None
            reply({"event":"work", "id":job_id, "done":True})

    for index in range(lanes):
        Thread(target=decode, name=f"hdr-library-decode-{index}", daemon=True).start()
    # Main and picture lanes share the foreground admission count, so their
    # native teams together stay within the machine partition.
    for index in range(lanes):
        Thread(target=decode, args=("picture",), name=f"hdr-library-picture-{index}", daemon=True).start()
    # Recovery keeps its separate GPU development/save admission, but shares
    # the CPU foreground partition. Do not hold admitted memory reservations
    # idle behind one recovery thread while other CPU slots are free.
    for index in range(lanes):
        Thread(target=decode, args=("edge-cpu",), name=f"hdr-library-edge-cpu-{index}", daemon=True).start()
    # Unvisited pinned folders are indexed on their own lane, so a long
    # background scan never queues ahead of the folder the user just clicked.
    Thread(target=decode, args=("index",), name="hdr-library-index", daemon=True).start()
    Thread(target=decode, args=("stored",), name="hdr-library-stored-screen", daemon=True).start()
    Thread(target=decode, args=("check",), name="hdr-library-check", daemon=True).start()
    # Map work yields at checkpoints to foreground work and all pause gates.
    for index in range(lanes):
        Thread(target=decode, args=("kept",), name=f"hdr-library-kept-{index}", daemon=True).start()
    reply({"event": "ready", "pid": os.getpid(), "priority": priority, "decode_workers": lanes, "picture_workers": lanes, "index_workers": min(logical_cpus(), 61) if os.name == "nt" else logical_cpus(), "native_threads": native_threads})
    try:
        while _parent_is_alive(parent_pid):
            if not connection.poll(0.25):
                continue
            message = connection.recv()
            if message['command']=='memory-result':
                with memory_lock:waiting=memory_waiters.get(message['request'])
                if waiting:
                    waiting[1]['granted']=message['granted'];waiting[0].set()
                continue
            with condition:
                if message["command"] == "stop":
                    break
                if message['command']=='memory-budget':
                    from . import app_memory
                    app_memory.configure(message['bytes'])
                    continue
                if message['command']=='grade-cache-trim':
                    from . import app_memory
                    Thread(target=app_memory.trim_library_shares, args=(message['caps'],), daemon=True).start()
                    continue
                if message['command']=='memory-pressure':
                    from . import app_memory
                    # Keep receiving owner replies while a cache waits for its lock.
                    def reclaim(command):
                        released = app_memory.reclaim(command['level'], command.get('needed'))
                        if command.get('request'):
                            reply(dict(event='memory-reclaimed', request=command['request'], released=released))
                    Thread(target=reclaim,args=(message,),daemon=True).start()
                elif message["command"] == "pause":
                    state["paused"] = message["paused"]
                    state["grade_foreground"] = message.get("grade_foreground", False)
                    pictures.pause_native(message["paused"], trim=message.get("trim_native", True))
                elif message["command"] == "source-busy":
                    state["source_busy"] = message["active"]
                elif message["command"] == "source-reading":
                    state["source_reading"] = message["active"]
                elif message["command"] == "scene-tier":
                    edges = scene_edges.get(message["id"])
                    if edges is not None and message["edge"] not in edges: edges.append(message["edge"])
                elif message["command"] == "prioritize":
                    queue[:] = [(message["priority"] if item[2]["id"] == message["id"] else item[0], item[1], item[2]) for item in queue]
                    heapq.heapify(queue)
                elif message["command"] == "cancel":
                    scene_edges.pop(message["id"], None)
                    event = jobs.pop(message["id"], None)
                    if event is not None:
                        event.set()
                    queued = any(item[2]["id"] == message["id"] for item in queue)
                    queue[:] = [item for item in queue if item[2]["id"] != message["id"]]
                    if queued:
                        reply({"event":"work", "id":message["id"], "done":True})
                    heapq.heapify(queue)
                elif message["command"] in {"thumbnail", "picture", "native", "scan", "scan-page", "tree", "metadata", "kept-check", "overlay", "live-scene", "live-fallback", "stored-screen-write", "stored-screen-build"}:
                    if message["command"] == "live-scene":
                        scene_edges[message["id"]] = message.setdefault("edges", [message["edge"]])
                    message["queued_at"] = time.time()
                    sequence += 1
                    jobs[message["id"]] = Event()
                    heapq.heappush(queue, (message["priority"], sequence, message))
                from .library_metadata import pause_readers
                pause_readers(state["paused"] or state["source_busy"] or bool(state["developing"]) or bool(state["scanning"]))
                condition.notify_all()
    except (EOFError, OSError) as error:
        library_diagnostics._sink = None
        log("helper_pipe_closed", reason=str(error), action="helper exits")
    finally:
        stopping.set()
        app_memory._remote_claim=previous_claim
        from .library_metadata import close_readers
        close_readers()
        with condition:
            condition.notify_all()
        connection.close()
