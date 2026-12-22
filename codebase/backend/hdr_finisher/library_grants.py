"""One grant channel per window, and condition waits for backend-owned work."""
import asyncio
from contextlib import asynccontextmanager
import os
import inspect
import time
from pathlib import Path
from threading import Event, Thread
from uuid import uuid4
from fastapi import HTTPException, WebSocket, WebSocketDisconnect
from . import app_memory
from .desktop_security import secret_matches
from .library_diagnostics import log
from .library_estimates import estimate_details, exposure_reservation, source_payload_bound
from .library_scheduler import scheduler, priority_class
from .resource_preflight import detect_memory_resources


def grant_estimate(path, kind, ceiling, edge, unified_gpu_bytes=0):
    """Pair the working estimate with any stricter import reserve."""
    amount, reason = estimate_details(path, kind, ceiling, edge)
    if reason or kind not in {"source", "cpu", "edge-cpu"} or Path(path).suffix.lower() != ".dng":
        return amount, reason, 0
    from .linear_dng import LINEAR_RAW, LinearDngError, inspect_dng
    from .library_dng import bounded_linear_read
    try:
        inspection = inspect_dng(Path(path))
    except (LinearDngError, OSError, ValueError):
        return amount, reason, 0
    # A temporary shortage still supplies the decoder's actual header-based
    # estimate. Preserve the ordinary error path for invalid files.
    estimate = inspection.resource_estimate
    if (estimate is None or estimate.safety_reserve_bytes is None
            or (inspection.rejection and inspection.rejection.code != "unsafe_resources")):
        return amount, reason, 0
    peak = estimate.conservative_import_peak_bytes
    if kind == "source" or edge != 100000:
        samples = getattr(inspection, "samples_per_pixel", None)
        if samples == 3 and inspection.metadata.get("photometric") == LINEAR_RAW:
            if bounded_linear_read(inspection, edge):
                return amount, reason, 0
            # The scheduler adds the entire unified GPU reservation to the
            # linear source charge. Keep that sum and require at least the
            # import peak before decode, without counting the GPU twice.
            if kind == "source":
                peak -= unified_gpu_bytes
        elif not (samples == 1 and inspection.required_opcodes):
            return amount, reason, 0
    return max(amount, peak), reason, estimate.safety_reserve_bytes


class Runtime:
    def __init__(self, store=None):
        self.store = store
        self.stop = Event()
        self.thread = None
        self.measurement_logged = False
        self.reclaim = lambda amount: app_memory.reclaim("shortage", amount)
        self.reclaimer = None

    def sample(self):
        grade_bytes = self.store._retained_session_bytes() if self.store is not None else 0
        grade_name = self.store._published_grade_name if self.store is not None else ""
        with scheduler.lock:
            sampled = {j.id for j in scheduler.jobs.values() if j.granted is not None}
        sample_started = time.monotonic()
        try:
            value = app_memory.snapshot(refresh=True)
            total, pressure = value["totalBytes"], value["pressure"]
        except Exception as error:
            total, pressure = None, "none"
            if not self.measurement_logged:
                self.measurement_logged = True
                log("library_memory_unavailable", reason=str(error), action="scheduling continues on estimates")
        resources = detect_memory_resources()
        caches = sum(min(v["bytes"],v["limitBytes"]) for v in app_memory.cache_snapshot().values())
        scheduler.update(caches=caches, grade_bytes=grade_bytes, grade_name=grade_name,
            total=total, pressure=pressure, available=resources.available_ram_bytes,
            ram=resources.total_ram_bytes, sampled_grants=sampled, sample_started=sample_started)
        scheduler.expire()
        request = scheduler.reclamation_request()
        if request:
            action = request.get("action", "reclaim")
            log("library_collect_owner" if action == "collect" else "library_reclaim_owner", request=request["id"], epoch=request["epoch"],
                owner=request["owner"] or "backend/helper", needed_bytes=request["bytes"])
            if request["owner"] is not None:
                with scheduler.lock:
                    for notify in scheduler.listeners:
                        notify(dict(type=action, id=request["id"], epoch=request["epoch"],
                                    owner=request["owner"], bytes=request["bytes"]))
                return
            def release():
                try:
                    released = self.reclaim(request["bytes"])
                    scheduler.reclaimed(request["epoch"], released=released)
                except Exception as error:
                    log("library_reclaim_failed", reason=str(error))
            self.reclaimer = Thread(target=release, name="library-reclaim-waiting", daemon=True)
            self.reclaimer.start()

    def start(self):
        # Grade's exact retained source is not a reconstructible cache share.
        app_memory.grade_bytes_provider = self.store._retained_session_bytes if self.store is not None else lambda:0
        def run():
            while not self.stop.is_set():
                try:
                    self.sample()
                except Exception as error:
                    if not self.measurement_logged:
                        self.measurement_logged = True
                        log("library_memory_unavailable", reason=str(error), action="scheduling continues on estimates")
                self.stop.wait(.5)
        self.thread = Thread(target=run, name="library-grants", daemon=True)
        self.thread.start()

    def close(self):
        app_memory.grade_bytes_provider = lambda:0
        self.stop.set()
        if self.thread:
            self.thread.join(timeout=3)
        with scheduler.lock:
            for owner in {job.owner for job in scheduler.jobs.values()}:
                scheduler.disconnect(owner)
            scheduler.update()


@asynccontextmanager
async def backend_grant(path, kind="source", priority=10, token=None, cancelled=lambda:False, edge=2560):
    """Reuse a window's grant; never reserve the same decode a second time."""
    own = token is None
    if own:
        token = uuid4().hex
        reserve = 0
        if kind == "exposure":
            kind, amount, reason = await asyncio.to_thread(exposure_reservation,path,scheduler.ceiling)
        else:
            amount, reason, reserve = await asyncio.to_thread(grant_estimate, path, kind, scheduler.ceiling, edge)
        job = scheduler.ask(token, "backend", str(path), kind, amount, priority_class(priority),
                            size_reason=reason, host_reserve=reserve, selected=priority == 0)
        try:
            while job.granted is None:
                if job.outcome == "needs more memory" or job.reason == "needs more memory":
                    raise HTTPException(409, f"Needs about {job.estimate/1e9:.1f} GB. Raise Memory the app may use in Settings.")
                stopped = await cancelled() if inspect.iscoroutinefunction(cancelled) else cancelled()
                if stopped:
                    raise HTTPException(499, "Library request cancelled.")
                await asyncio.sleep(.05)
        except BaseException:
            scheduler.finish(token, outcome="cancelled")
            raise
    with scheduler.lock:
        if not own and not scheduler.valid(token, str(path), kind):
            raise HTTPException(409, "Library grant expired; request it again.")
        job = scheduler.jobs[token]
        wrong_tier = edge != 100000 if job.native_transfer else edge > 2560
        if job.payload_bound and (job.decode_holds or getattr(job, "gpu_started", False) or wrong_tier):
            raise HTTPException(409, "Library source needs a fresh transfer reservation.")
        held = scheduler.hold_decode(token, all_kinds=True)
    outcome = "finished"
    try:
        yield token
    except BaseException as error:
        outcome = "changed" if "chang" in str(error).lower() or "invalidat" in str(error).lower() else "cancelled" if isinstance(error,asyncio.CancelledError) else "finished"
        raise
    finally:
        if own:
            scheduler.finish(token, outcome=outcome)
        if held:
            scheduler.release_decode(token)


def add_routes(router, marks):
    @router.websocket("/grants")
    async def grants(socket: WebSocket):
        secret = os.environ.get("HDR_FINISHER_DESKTOP_SECRET")
        if secret and not secret_matches(socket.headers.get("x-hdr-finisher-token"), secret):
            await socket.close(code=1008)
            return
        origin = socket.headers.get("origin")
        if origin and origin.split("://",1)[-1] != socket.headers.get("host"):
            await socket.close(code=1008)
            return
        await socket.accept()
        owner = uuid4().hex
        scheduler.heartbeat(owner)
        loop = asyncio.get_running_loop()
        outgoing = asyncio.Queue()
        def notify(message):
            if message.get("type") == "reclaim" and message.get("owner") != owner:
                return
            loop.call_soon_threadsafe(outgoing.put_nowait, message)
        with scheduler.lock:
            scheduler.listeners.add(notify)
        async def send():
            while True:
                await socket.send_json(await outgoing.get())
        sender = asyncio.create_task(send())
        notify(dict(type="grade",name=scheduler.grade_name,bytes=scheduler.grade_bytes))
        notify(dict(type="grade-opening",active=scheduler.opening))
        notify(scheduler.foreground_snapshot())
        try:
            while True:
                command = await asyncio.wait_for(socket.receive_json(),timeout=15)
                action = command.get("type")
                id = command.get("id", "")
                if action == "heartbeat":
                    scheduler.heartbeat(owner)
                    notify(dict(type="heartbeat"))
                elif action == "grade-foreground":
                    scheduler.update_foreground(owner, command.get("version"), command.get("active"))
                elif action == "visibility":
                    if type(command.get("visible")) is not bool:
                        raise ValueError("Invalid window visibility")
                    scheduler.set_visible(owner, command["visible"])
                elif action == "ask":
                    if not isinstance(id,str) or not 1 <= len(id) <= 96:
                        raise ValueError("Invalid grant identifier")
                    path = str(await asyncio.to_thread(marks.source_path, command["path"]))
                    kind = command.get("kind", "source")
                    if kind not in {"source","cpu","edge-cpu","quick","sensor"}:
                        raise ValueError("Invalid Library job")
                    edge = int(command.get("edge", 2560))
                    gpu = max(0, int(command.get("gpu_bytes", 0)))
                    unified = bool(command.get("gpu_unified"))
                    amount, reason, reserve = await asyncio.to_thread(
                        grant_estimate, path, kind, scheduler.ceiling, edge, gpu if unified else 0)
                    payload = await asyncio.to_thread(source_payload_bound, path, kind, edge, amount, reason) if gpu and unified else 0
                    # Single and Compare use zero. Visible grid cells also
                    # have class "now", but must not hold spare capacity.
                    priority = int(command.get("priority", 10))
                    scheduler.ask(id,owner,path,kind,amount,
                        "now" if kind=="quick" and amount>64_000_000 else priority_class(priority),notify,reason,order=command.get("order"),
                        gpu_bytes=gpu, gpu_unified=unified, payload_bound=payload, native_transfer=edge == 100000,
                        host_reserve=reserve, selected=priority == 0)
                elif action == "reclaimed":
                    scheduler.reclaimed(command.get("epoch"), owner, command.get("released", 0))
                elif action == "gpu-done":
                    scheduler.gpu_done(id, owner)
                elif action in {"finish","cancel"}:
                    scheduler.finish(id,owner,command.get("outcome","finished") if action=="finish" else "cancelled")
                elif action == "priority":
                    priority = int(command["priority"])
                    scheduler.change(id, owner, priority_class(priority), order=command.get("order"), selected=priority == 0)
        except (WebSocketDisconnect,asyncio.TimeoutError):
            pass
        except (KeyError,ValueError,TypeError) as error:
            log("library_grant_channel_invalid",reason=str(error))
            await socket.close(code=1008)
        finally:
            with scheduler.lock:
                scheduler.listeners.discard(notify)
            scheduler.disconnect(owner)
            sender.cancel()
            await asyncio.gather(sender,return_exceptions=True)
