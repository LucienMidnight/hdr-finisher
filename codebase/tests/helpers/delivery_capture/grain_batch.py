"""V1-081 only. Exercise BatchExports and Proof in an unpackaged disposable sidecar."""
from contextlib import contextmanager
from pathlib import Path
from threading import Thread
from time import monotonic, sleep, time
from types import SimpleNamespace
import hashlib
import json
import os
import sys
import traceback

QUEUES = {name + suffix: count for name in ("queue", "queue-rows", "queue-cpu")
          for suffix, count in (("", 20), ("-smoke", 2))}
QUEUES["queue-socket-smoke"] = 2
SHAPE = (5784, 8660, 3)
CPU = "d45e6135fd3807ee243e746771350c2e50f8e1aacb1a8611b0a8f999dae7f16f"
GPU = "dbd071d819ff5b7665c8a5ac6e16321a2f43df7ed55e0a19bda332b112d907cd"
DEFAULT = "9d3cf155aefc861bc380043e344a9c17ef36166d0f8189ed60b53ae595ced9f7"


def save(path, value):
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(value), encoding="utf-8")
    temp.replace(path)


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def wait(path, seconds, cancelled=lambda: False):
    end = monotonic() + seconds
    while not path.exists():
        if cancelled():
            raise InterruptedError("Batch cancelled")
        if monotonic() > end:
            raise TimeoutError(path.name)
        sleep(.02)
    return load(path)


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def instrument(folder, mode, cancelled):
    from hdr_finisher import exporters, export_timing
    from grain_native_readback import assemble
    import numpy as np

    decode = exporters._decoded_jpegxl_channel_nits
    finish = exporters._render_delivery_files
    resolve = exporters._resolve_export_denoise
    publish = exporters.publish_export_exclusive
    peaks, ticks = [], []

    def record_peak(payload):
        nits = decode(payload)
        peaks.append(float(nits.max()))
        save(folder / "peaks.json", peaks)
        return nits

    def capture(session, settings, adjustments, directory, **options):
        frames = finish(session, settings, adjustments, directory, **options)
        assert settings._last_cpu_strips and frames[0].shape == SHAPE
        # Hold the actual encoder input without copying it during the measurement.
        os.link(frames[0].path, folder / "finished.rgb")
        return frames

    def published(staged, destination):
        result = publish(staged, destination)
        if Path(destination).parent.samefile(folder):
            save(folder / "published.json", time())
        return result

    @export_timing.timed("denoise")
    def gpu(image, model, controls, render_grain):
        session = exporters._delivery_grain.get().session
        assert image.shape == SHAPE and np.shares_memory(image, session.image)
        assert controls.method == "clean_grain" and controls.color_splotches == 1
        assert session.hdr_reference_white_nits == 203
        assert not (folder / "request.json").exists(), "Unexpected repeat"
        request = dict(id="delivery-" + os.urandom(12).hex(), model=model.as_dict(),
                       controls=vars(controls), adjustments=session.adjustments.model_dump(mode="json"),
                       cancel=mode == "cancel")
        start_request = monotonic()
        save(folder / "request.json", dict(request, source=str(session.image.filename)))
        try:
            reply = wait(folder / "reply.json", 60, cancelled)
            if cancelled():
                raise InterruptedError("Batch cancelled")
            if reply.get("error"):
                raise ValueError(reply["error"])
            assert reply["id"] == request["id"]
            if mode == "reject":
                # Deliberately poison one alpha value in the disposable return.
                with (folder / "native.rgba").open("r+b") as stream:
                    stream.seek(6)
                    stream.write(b"\0\0")
            start = monotonic()
            native = assemble(folder, reply)
            save(folder / "route.json", dict(grain="gpu", attempts=1, assembly_s=monotonic()-start, total_s=monotonic()-start_request))
            return np.memmap(native.path, mode="r", dtype=np.float32, shape=SHAPE)
        except InterruptedError:
            save(folder / "route.json", dict(grain="cancelled", attempts=1))
            raise
        except (ValueError, AssertionError, TimeoutError, OSError) as error:
            save(folder / "route.json", dict(grain="cpu", attempts=1, reason=repr(error)))
            return cpu(image, model, controls, render_grain)

    original_tick = export_timing.tick

    def tick(done, total):
        if total == 204:
            ticks.append([time(), done, export_timing._clock.get() is not None])
        return original_tick(done, total)

    def cpu(*args, **kwargs):
        result = resolve(*args, **kwargs)
        save(folder / "ticks.json", sorted(ticks))
        return result

    exporters._decoded_jpegxl_channel_nits = record_peak
    exporters._render_delivery_files = capture
    exporters.publish_export_exclusive = published
    if mode in {"cpu", "reject"}:
        export_timing.tick = tick
    if mode == "cpu":
        exporters._resolve_export_denoise = cpu
    elif mode != "default":
        exporters._resolve_export_denoise = gpu


@contextmanager
def serve(folder, request):
    """Expose the worker's read-only mapping to the real bounded source tile route."""
    from hdr_finisher import gpu_delivery
    from hdr_finisher.color_context import RenderColorContext
    from hdr_finisher.models import AdjustmentState
    from hdr_finisher.render_cache import SessionRenderCache
    import numpy as np

    identity = request["id"]
    pixels = np.memmap(request.pop("source"), mode="r", dtype=np.float32, shape=SHAPE)
    frame = SimpleNamespace(session_id=identity, edit_revision=0, image=pixels,
        adjustments=AdjustmentState.model_validate(request["adjustments"]),
        render_cache=SessionRenderCache(pixels, None, color_context=RenderColorContext(203)))
    with gpu_delivery._lock:
        gpu_delivery._sessions[identity] = frame
    try:
        save(folder / "ready.json", request)
        yield
    finally:
        with gpu_delivery._lock:
            del gpu_delivery._sessions[identity]


def inspect(folder, mode, path, renderer, reason):
    from hdr_finisher.jpegxl import inspect_jpegxl
    from hdr_finisher.delivery_frames import DeliveryFrame
    from hdr_finisher.hdr_ceiling import channel_nits
    facts = inspect_jpegxl(path)
    assert (facts["width"], facts["height"], facts["bits_per_sample"],
            facts["app_metadata"]["transfer_function"]) == (8660, 5784, 16, "PQ")
    frame = DeliveryFrame(folder / "finished.rgb", SHAPE)
    import numpy as np
    peak = 0.
    for rgb in frame.bands(32):
        assert np.isfinite(rgb).all()
        peak = max(peak, float(channel_nits(rgb).max()))
    peaks = load(folder / "peaks.json")
    sha = digest(path)
    route = load(folder / "route.json") if (folder / "route.json").exists() else {}
    save(folder / "delivery.json", dict(sha256=sha, finished=digest(frame.path), renderer=renderer,
        fallback_reason=reason, route=route, peak=peak, decoded=peaks, width=8660, height=5784, bits=16))
    assert renderer == "cpu" and reason, (renderer, reason)
    if mode == "default":
        assert not route and sha == DEFAULT and 0 < peak <= 10000 and len(peaks) == 1 and 0 < peaks[0] <= 10000
    else:
        assert 0 < peak <= 1000 and len(peaks) == 2 and peaks[0] > 1000 >= peaks[1] > 0
        if mode == "reject":
            assert route["grain"] == "cpu" and route["attempts"] == 1 and "Non-opaque GPU grain section" in route["reason"]
        if mode in ("gpu", "proof"):
            assert route["grain"] == "gpu" and route["attempts"] == 1, route
        assert sha == (GPU if mode in ("gpu", "proof") else CPU), sha


@contextmanager
def observe_workers(folder, mode):
    from hdr_finisher import batch_export
    original = batch_export.subprocess

    class TrialWorker:
        def __getattr__(self, name):
            return getattr(original, name)

        def Popen(self, command, **options):
            assert command[1:3] == ["-m", "hdr_finisher.batch_export_worker"]
            env = options["env"]
            env["PYTHONPATH"] = str(Path(__file__).parent) + os.pathsep + env["PYTHONPATH"]
            env["HDR_FINISHER_TEST_GRAIN_WORKER"] = mode
            child = original.Popen(command, **options)
            save(folder / "pid.json", child.pid)
            return child

    batch_export.subprocess = TrialWorker()
    try:
        yield
    finally:
        batch_export.subprocess = original


def batch(folder, mode, source, grade, preset):
    from hdr_finisher import batch_export
    from contextlib import ExitStack
    assert batch_export.BatchExports._parallel() == 1
    queue = batch_export.BatchExports(lambda path: dict(path=path, source_path=path, name=source.name,
        grade=grade), record_path=folder / "records.json")
    with observe_workers(folder, mode), ExitStack() as cleanup:
        cleanup.callback(queue.close)
        progress, estimates = [], []
        start = time()
        job = queue.start([str(source)], preset, str(folder))
        with ExitStack() as stack:
            serving = stopping = False
            while True:
                job = queue.status(job["id"])
                values = [job["stage"], job["progress"], job["completed"]]
                if not progress or values != progress[-1][1:]:
                    progress.append([time()-start, *values])
                    estimates.append([job["photo_progress"], job["estimated_seconds"]])
                if job["state"] in {"finished", "cancelled", "failed"}:
                    break
                if not serving and (folder / "request.json").exists():
                    stack.enter_context(serve(folder, load(folder / "request.json")))
                    serving = True
                if serving and (folder / "reply.json").exists():
                    stack.close()
                if not stopping and (folder / "stop").exists():
                    queue.control(job["id"], "cancel")
                    stopping = True
                if time()-start > 240:
                    raise TimeoutError("Batch")
                sleep(.025)
        published = folder / "published.json"
        save(folder / "queue.json", dict(start=start, elapsed=time()-start, job=job, progress=progress, estimates=estimates,
             publication_s=load(published)-start if published.exists() else None))
        assert all(a[2] <= b[2] for a, b in zip(progress, progress[1:]))
        assert all(fraction < 1 or (completed and stamp >= load(published)-start)
                   for stamp, _, fraction, completed in progress)
        assert all((photo is None or photo == fraction) and eta != 0
                   for (_, _, fraction, completed), (photo, eta) in zip(progress, estimates) if not completed)
        if mode == "cancel":
            assert job["progress"] < 1 and job["estimated_seconds"] is None
            assert job["state"] == "cancelled" and not job["results"] and not list(folder.glob("*.jxl"))
            assert not published.exists() and load(folder / "route.json")["grain"] == "cancelled"
            assert not list(folder.glob(".hdr-export-*"))
            return
        assert job["state"] == "finished" and job["completed"] == 1, job
        assert job["progress"] == 1 and job["estimated_seconds"] == 0
        if mode in {"cpu", "reject"}:
            ticks = load(folder / "ticks.json")
            assert sorted(n for _, n, _ in ticks) == list(range(1, 205)) and all(t[2] for t in ticks)
            first, last = ticks[0][0]-start, ticks[-1][0]-start
            changes = [b[0] for a, b in zip(progress, progress[1:]) if first < b[0] < last and b[2] > a[2]]
            gap = max(b-a for a, b in zip([first, *changes], [*changes, last]))
            save(folder / "progress.json", dict(changes=len(changes), max_gap_s=gap, first_s=first, last_s=last))
            assert changes and gap <= 2, gap
            assert any(eta and eta > 0 for _, eta in estimates)
            if mode == "cpu":
                halfway = ticks[len(ticks)//2 - 1][0]-start
                index = next(i for i, row in enumerate(progress) if row[0] >= halfway)
                remaining = load(published)-start-progress[index][0]
                eta = estimates[index][1]
                assert eta and abs(eta-remaining) <= remaining * .25, (eta, remaining)
        row, = job["results"]
        assert row["outcome"] == "exported" and published.exists(), row
        inspect(folder, mode, Path(row["output_path"]), row["renderer"], row.get("fallback_reason"))


def proof(folder, source, grade, preset):
    from hdr_finisher.projects import open_document, validate_saved_document
    from hdr_finisher.sessions import SessionStore
    from hdr_finisher.capabilities import probe_capabilities
    from hdr_finisher.exporters import build_export_backends
    from hdr_finisher.proofing import ProofArtifactStore
    from hdr_finisher.models import ProofArtifactRequest
    store, proofs = SessionStore(grade_import_parallel=True, file_back_sources=True), ProofArtifactStore()
    instrument(folder, "proof", lambda: False)
    try:
        session = open_document(store, validate_saved_document(grade), source)
        settings = preset.versions[0].settings.model_dump()
        request = ProofArtifactRequest(**{k:v for k,v in settings.items() if k in ProofArtifactRequest.model_fields},
            adjustments=session.adjustments, full_size=True, force=True)
        backend = build_export_backends(probe_capabilities())[request.format]
        start = time()
        def expose():
            work = wait(folder / "request.json", 90)
            with serve(folder, work):
                wait(folder / "reply.json", 65)
        thread = Thread(target=expose, daemon=True)
        thread.start()
        result = proofs.create(session, request, backend)
        save(folder / "proof.json", dict(elapsed=time()-start, sha256=result.sha256))
        thread.join(2)
        assert not thread.is_alive() and result.full_size and (result.width, result.height) == (8660, 5784)
        path = proofs.artifact(result.artifact_id).path
        inspect(folder, "proof", path, result.renderer, result.fallback_reason)
        assert result.sha256 == digest(path)
    finally:
        proofs.clear()
        store.clear()


def coordinate(root):
    from hdr_finisher.export_presets import ExportPreset
    from grain_native_readback import delivery_settings, compare_bands
    from hdr_finisher.delivery_frames import DeliveryFrame
    try:
        command = wait(root / "start.json", 90)
        source = Path(command["source"])
        grade = None if command["modes"][0] in QUEUES else load(root / "grade.json")
        preset = ExportPreset(name="Sony", versions=[dict(name="HDR", settings=delivery_settings())])
        for mode in command["modes"]:
            folder = root / mode
            folder.mkdir()
            if mode in QUEUES:
                import raw_queue
                raw_queue.run(folder, source, preset, QUEUES[mode])
            elif mode == "proof":
                proof(folder, source, grade, preset)
            else:
                batch(folder, mode, source, grade, preset)
            save(folder / "done.json", True)
        if command["modes"] == ["cpu", "gpu"]:
            peaks, diff = compare_bands(*(DeliveryFrame(root / mode / "finished.rgb", SHAPE) for mode in ("cpu","gpu")))
            save(root / "comparison.json", dict(pixels=SHAPE[0]*SHAPE[1], peaks=peaks, mean=diff.mean, p999=diff.p999))
            assert diff.passed and diff.mean <= .5 and diff.p999 <= 3
        save(root / "complete.json", True)
    except Exception:
        save(root / "error.json", traceback.format_exc())


def install(directory):
    root = Path(directory)
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    if mode := os.getenv("HDR_FINISHER_TEST_GRAIN_WORKER"):
        task = load(Path(sys.orig_argv[-2]))
        assert not task.get("shared_source")
        if mode in QUEUES:
            import raw_queue
            raw_queue.instrument(root / mode, task)
        else:
            instrument(root / mode, mode, lambda: Path(task["cancel"]).exists())
    else:
        root.mkdir()
        Thread(target=coordinate, args=(root,), daemon=True).start()


if __name__ == "__main__":
    # Build the saved edit in a separate, short-lived process. The measured
    # worker must still develop the original itself, with no shared session.
    from hdr_finisher.sessions import SessionStore
    from hdr_finisher.models import DenoiseDocumentSettings
    from hdr_finisher.projects import validate_saved_document
    destination, raw, mode = sys.argv[1:]
    store = SessionStore(grade_import_parallel=True, file_back_sources=True)
    try:
        session = store.prepare_session(Path(raw), eager_peak_candidates=False)
        grade = session.edit_document().model_dump(mode="json")
        grade["source"]["durable_path"] = None
        if mode != "default":
            grade["denoise"] = DenoiseDocumentSettings(enabled=True).model_dump(mode="json")
            grade["global_adjustments"]["hdr"].update(exposure=.25, highlight_section_enabled=True,
                highlight_compression_target_nits=1000)
        validate_saved_document(grade)
        save(Path(destination) / "grade.json", grade)
    finally:
        store.clear()
