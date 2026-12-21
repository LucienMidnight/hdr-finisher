"""V1-081 only. Exercise BatchExports and Proof in an unpackaged disposable sidecar."""
from contextlib import contextmanager
from dataclasses import replace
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
DEFAULT_MODES = {"default", "default-sample"}
SAMPLE_MODES = {"gpu-sample", "gpu-miss", "cancel-predict"}
PREDICTION_MODES = SAMPLE_MODES | {"gpu-predict"}
GPU_CONTROLS = PREDICTION_MODES | {"gpu"}
SHAPE = (5784, 8660, 3)
SHAPES = {"DSC00636.ARW": SHAPE, "IMG_7723.CR3": (4020, 6024, 3),
          "P1010004.ORF": (3472, 4640, 3), "DSC00512.ARW": (2648, 3936, 3)}


# Neo DSC00636 after b32d137a neutral support. See the December 21
# progress controls for the historical and current exact comparisons.
CPU = "d8567917b257ccf6a43feaff6c0668edea12c1a13085ff806573a00a128d563a"
GPU = "ae1ca0498a84b384ec682930ff3c91fd9629294fe6744d2fdd1bddc372ea260e"
# Both full channel maps checked against real encodes and decodes.
FIRST_MAP = "b912e0201dd45989fe647a45cb86f19438191d1875329a3c7bd66501722f9a6b"
FINAL_MAP = "5209a504fb7527349b74cfbf32d98a4e35613080dc3d7507f73bd5cd9ce2cdba"
DEFAULT = "9d3cf155aefc861bc380043e344a9c17ef36166d0f8189ed60b53ae595ced9f7"


def tile_count(shape, columns=512):
    return ((shape[0] + 511) // 512) * ((shape[1] + columns - 1) // columns)


def save(path, value):
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(value), encoding="utf-8")
    temp.replace(path)


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def wait(path, seconds, cancelled=lambda: False, poll=lambda: None):
    end = monotonic() + seconds
    while not path.exists():
        if cancelled():
            raise InterruptedError("Batch cancelled")
        if monotonic() > end:
            raise TimeoutError(path.name)
        poll()
        sleep(.02)
    poll()
    return load(path)


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def rounded_nits(pixels, white):
    from hdr_finisher import color, hdr_ceiling as hc, jpegxl
    import numpy as np
    samples = jpegxl.quantized_hdr_samples(pixels, "uint16", white)
    rgb = samples.astype(np.float32) * np.float32(1 / 65535)
    return hc.channel_nits(color.normalize_to_acescg(rgb, "BT.2020", "PQ"))


def sample_peak(frame, white, ceiling, cancelled, *, first_group_only=False):
    """Look for one actual rounded overshoot. Absence says nothing about other pixels."""
    import numpy as np
    count, peak = 0, 0.
    # Search the already finished floats cheaply. Only round the brightest
    # candidate from each short span. A different channel can win in BT.2020,
    # so this selects witnesses only and never certifies a clean image.
    with frame.map("r") as image:
        pixels = image.reshape(-1, 3)
        span = 256
        group = 4096 * span
        for start in range(0, len(pixels), group):
            if cancelled():
                raise InterruptedError("Batch cancelled")
            band = pixels[start:start+group]
            length = len(band) // span * span
            indices = np.argmax(band[:length].reshape(-1, span*3), axis=1) // 3
            indices += np.arange(len(indices)) * span
            if length < len(band):
                indices = np.append(indices, length + np.argmax(band[length:]) // 3)
            values = rounded_nits(band[indices][None, ...], white)
            assert np.isfinite(values).all()
            peak = max(peak, float(values.max()))
            count += values.size
            if peak > ceiling or first_group_only:
                break
    return dict(pixels=count, peak=peak, hit=peak > ceiling)


def predict_first_peak(frame, white, ceiling, cancelled, after_band=None):
    """Reproduce the first lossless decode, keeping only one band and the correction grid."""
    from concurrent.futures import ThreadPoolExecutor
    from hdr_finisher import hdr_ceiling as hc
    import numpy as np

    height, width = frame.shape[:2]
    grid = np.ones((-(-height // hc.BLOCK), -(-width // hc.BLOCK)), dtype=np.float32)
    band = np.empty((hc.BAND_ROWS, width), np.float32)
    digest = hashlib.sha256()
    peak = 0.
    # Three short spans in flight, preserving the original row order for the digest.
    with frame.map("r") as image, ThreadPoolExecutor(max_workers=3) as pool:
        def block(y):
            return rounded_nits(image[y:min(y+7, end)], white)

        for top in range(0, height, hc.BAND_ROWS):
            if cancelled():
                raise InterruptedError("Batch cancelled")
            end = min(top + hc.BAND_ROWS, height)
            values = band[:end-top]
            for first in range(top, end, 21):
                starts = range(first, min(first+21, end), 7)
                for y, nits in zip(starts, pool.map(block, starts), strict=True):
                    values[y-top:y-top+len(nits)] = nits
            assert np.isfinite(values).all()
            digest.update(values)
            maximum = float(values.max())
            peak = max(peak, maximum)
            if maximum > ceiling:
                hc._fill_block_maxima(grid, top, values, ceiling)
            if top == 0 and after_band:
                after_band()
    return hc._DecodedCeiling((height, width), peak, grid), digest.hexdigest()


PRODUCTION = {"production", "production-proof", "production-yield"}
RECOVERY = {"production-reject", "production-refuse"}


def observe_broker(folder, mode):
    from hdr_finisher import app_memory, gpu_delivery

    write, admit = gpu_delivery._write_grain_tile, app_memory.admit
    turns, ticks = [], []
    target = folder

    def reserve(key, *args, **kwargs):
        nonlocal target
        if str(key).startswith("delivery-") and kwargs.get("refresh"):
            turns.append(key)
            if mode == "production-six":
                # One serial worker per output. Record all admissions as well
                # as the current turn so an unexpected retry fails the run.
                target = folder / str(len(turns))
                save(folder / "admissions.json", turns)
                save(target / "turns.json", [key])
            else:
                save(folder / "turns.json", turns)
            if mode == "production-refuse":
                return {"granted": False}
        return admit(key, *args, **kwargs)

    def receive(job, body, x, y, rows, columns, stride):
        if x == y == 0:
            ticks.clear()
        if mode == "production-reject" and len(ticks) == 2:
            body[6:8] = b"\0\0"
        write(job, body, x, y, rows, columns, stride)
        ticks.append([time(), job.get("grain_pixels", 0) + rows * columns])
        assert job["id"] == turns[-1]
        save(target / "section-ticks.json", ticks)
        if len(ticks) == 1 and mode == "production-cancel":
            (folder / "stop").touch()

    app_memory.admit = reserve
    gpu_delivery._write_grain_tile = receive


def observe_prediction(folder):
    from hdr_finisher import jxl_prediction as prediction
    witness, band, predict = prediction.correction_witness, prediction._record_band, prediction.predict_correction
    sha = hashlib.sha256()

    def sample(*args):
        start = monotonic()
        hit = witness(*args)
        save(folder / "sample.json", dict(hit=bool(hit), seconds=monotonic()-start))
        return hit

    def record(grid, top, values, ceiling):
        sha.update(values)
        return band(grid, top, values, ceiling)

    def observed(*args):
        start = monotonic()
        result = predict(*args)
        if result is not None:
            save(folder / "prediction.json", dict(peak=result.peak, sha256=sha.hexdigest(), seconds=monotonic()-start))
        return result

    prediction.correction_witness, prediction._record_band, prediction.predict_correction = sample, record, observed


def instrument(folder, mode, cancelled, shape=SHAPE, *, output=None):
    from hdr_finisher import exporters, export_progress, export_timing
    from grain_native_readback import assemble
    import numpy as np

    if mode.startswith("production"):
        observe_prediction(folder)
        from hdr_finisher import gpu_delivery
        render = gpu_delivery.render_pair

        def recorded(session, settings, adjustments):
            result = render(session, settings, adjustments)
            save(folder / "renderer.json", dict(session._delivery_record, tiled=settings._neo_grain_tiles))
            if mode in PRODUCTION:
                assert session._delivery_record["renderer"] == "gpu+cpu", session._delivery_record
            return result

        gpu_delivery.render_pair = recorded
    elif mode not in DEFAULT_MODES:
        # Preserve the pre-integration CPU and experimental comparison routes.
        exporters._neo_grain_tiles = lambda *_: False
    original_plan = export_progress.plan_export
    normal = exporters.encode_within_ceiling
    validate = exporters.validate_jpegxl
    decode = exporters._decoded_jpegxl_channel_nits
    finish = exporters._render_delivery_files
    resolve = exporters._resolve_export_denoise
    publish = exporters.publish_export_exclusive
    peaks, ticks = [], []

    cpu_plan = None
    recovery_start = 0.

    def assisted_plan(session, settings, adjustments, **kwargs):
        nonlocal cpu_plan
        cpu_plan = original_plan(session, settings, adjustments, **kwargs)
        plan = replace(cpu_plan, items=cpu_plan.items.copy())
        # The approved linked grade can share Grain between lanes.
        key, = (key for key in plan.items if key[1] == "denoise")
        scale = shape[0]*shape[1] / (SHAPE[0]*SHAPE[1])
        if mode == "cpu":
            # Additional survey only. Budget between one and two encodes.
            # Leave the stock 50 MP CPU control on its shipping plan.
            plan.items["encode", "encode"] = 30. * scale
            return plan
        plan.items[key] = 11. * scale
        if shape != SHAPE:
            # Estimate only. The source peak cannot certify the finished pixels.
            hdr = adjustments.hdr
            bright = hdr.highlight_compression_source_peak_nits * 2**hdr.exposure >= hdr.highlight_compression_target_nits
            plan.items[key] = 10. * scale
            encode = 40. if mode == "gpu" else 28.
            plan.items["encode", "encode"] = (encode if bright else 21.) * scale
        elif mode in SAMPLE_MODES:
            # At the last GPU section the number of encodes is still unknown.
            # Allow for both the 26 s predicted and 40 s ordinary paths.
            plan.items["encode", "encode"] = 32.
        elif mode == "gpu-predict":
            plan.items["encode", "encode"] = 26.55
        return plan

    def predict(frame, white, encode, check, ceiling, notes, *, encoding_allowance):
        assert frame.shape == shape and (white, encoding_allowance) == (203, 0)
        assert ceiling == (10000 if mode == "default-sample" else 1000)
        if mode != "gpu-predict":
            start = monotonic()
            # A deliberately short sample exercises a genuine miss on the
            # Sony, including the real first decode and correction retry.
            sample = sample_peak(frame, white, ceiling, cancelled, first_group_only=mode == "gpu-miss")
            save(folder / "sample.json", dict(seconds=monotonic()-start, **sample))
            if not sample["hit"]:
                return normal(frame, white, encode, check, ceiling, notes, encoding_allowance=encoding_allowance)
        start = monotonic()
        stop = (folder / "stop").touch if mode == "cancel-predict" else None
        first, sha = predict_first_peak(frame, white, ceiling, cancelled, stop)
        save(folder / "prediction.json", dict(seconds=monotonic()-start, sha256=sha, peak=first.peak))
        assert first.peak > ceiling
        # Let the real correction loop own every margin and retry. Only its first
        # pass uses the predicted plane. Every corrected payload is real.
        marker = object()
        result = normal(frame, white, lambda image: marker if image is frame else encode(image),
                        lambda data: first if data is marker else check(data),
                        ceiling, notes, encoding_allowance=encoding_allowance)
        assert result is not marker
        return result

    def validated(payload, shape, precision):
        message = validate(payload, shape, precision)
        save(folder / "validated.json", dict(sha256=hashlib.sha256(payload).hexdigest(), message=message))
        return message

    def record_peak(payload):
        start = monotonic()
        nits = decode(payload)
        save(folder / f"decode-{len(peaks)+1}.json", dict(seconds=monotonic()-start,
             sha256=hashlib.sha256(nits).hexdigest(), peak=float(nits.max())))
        peaks.append(float(nits.max()))
        save(folder / "peaks.json", peaks)
        return nits

    def capture(session, settings, adjustments, directory, **options):
        frames = finish(session, settings, adjustments, directory, **options)
        assert settings._last_cpu_strips and frames[0].shape == shape
        if mode == "default-sample" or (mode in PREDICTION_MODES
                                         and load(folder / "route.json")["grain"] == "gpu"):
            exporters.encode_within_ceiling = predict
            assert settings.jpegxl_precision == "uint16" and settings.quality == 100 and settings.guarantee_hdr_peak
        # Hold the actual encoder input without copying it during the measurement.
        os.link(frames[0].path, folder / "finished.rgb")
        return frames

    def published(staged, destination):
        result = publish(staged, destination)
        if Path(destination).parent.samefile(output or folder):
            save(folder / "published.json", time())
        return result

    @export_timing.timed("denoise")
    def gpu(image, model, controls, render_grain):
        nonlocal recovery_start
        session = exporters._delivery_grain.get().session
        assert image.shape == shape and np.shares_memory(image, session.image)
        assert controls.method == "clean_grain" and controls.color_splotches == 1
        assert session.hdr_reference_white_nits == 203
        assert not (folder / "request.json").exists(), "Unexpected repeat"
        request = dict(id="delivery-" + os.urandom(12).hex(), model=model.as_dict(),
                       controls=vars(controls), adjustments=session.adjustments.model_dump(mode="json"),
                       width=shape[1], height=shape[0], cancel=mode == "cancel")
        start_request = monotonic()
        source = getattr(session.image, "filename", None)
        if source is None:
            # Below the app's spill threshold the worker has no shared mapping.
            # Charge this test transfer to the complete wait.
            assert shape != SHAPE
            source = folder / "source.rgb"
            image.tofile(source)
        save(folder / "request.json", dict(request, source=str(source)))
        sections = folder / "sections.json"
        completed = []
        pixels = 0

        def report():
            nonlocal pixels
            if not sections.exists():
                return
            record = load(sections)
            assert record["id"] == request["id"]
            for tile in record["sections"][len(completed):]:
                pixels += tile["width"] * tile["height"]
                assert 0 < pixels <= shape[0]*shape[1]
                completed.append([time(), pixels])
                # Credit cold preparation once a section is back. Reserve the
                # last second of the measured eleven for checked assembly.
                total = shape[0]*shape[1]
                export_timing.tick(2*total + 8*pixels, 11*total)

        try:
            reply = wait(folder / "reply.json", 60, cancelled, report)
            if cancelled():
                raise InterruptedError("Batch cancelled")
            if reply.get("error"):
                raise ValueError(reply["error"])
            assert reply["id"] == request["id"]
            assert pixels == shape[0]*shape[1]
            assert load(sections)["sections"] == [
                {k: chunk[k] for k in ("x", "y", "width", "height")} for chunk in reply["chunks"]]
            if mode == "reject":
                # Deliberately poison one alpha value in the disposable return.
                with (folder / "native.rgba").open("r+b") as stream:
                    stream.seek(6)
                    stream.write(b"\0\0")
            start = monotonic()
            native = assemble(folder, reply, shape[:2])
            export_timing.tick(1, 1)
            save(folder / "route.json", dict(grain="gpu", attempts=1, assembly_s=monotonic()-start, total_s=monotonic()-start_request))
            return np.memmap(native.path, mode="r", dtype=np.float32, shape=shape)
        except InterruptedError:
            save(folder / "route.json", dict(grain="cancelled", attempts=1))
            raise
        except (ValueError, AssertionError, TimeoutError, OSError) as error:
            save(folder / "route.json", dict(grain="cpu", attempts=1, reason=repr(error)))
            # Rebase CPU tile progress from the share already spent on the GPU.
            clock = export_timing.active_clock()
            if cpu_plan and clock and clock.progress:
                cost, = (cost for key, cost in cpu_plan.items.items() if key[1] == "denoise")
                recovery_start = clock.progress.fraction() * cpu_plan.total / cost
                export_progress.ExportProgress(clock, cpu_plan)
            return cpu(image, model, controls, render_grain)
        finally:
            save(folder / "section-ticks.json", completed)

    original_tick = export_timing.tick

    def tick(done, total):
        if total == tile_count(shape):
            ticks.append([time(), done, export_timing._clock.get() is not None])
            if recovery_start:
                return original_tick(recovery_start + (1-recovery_start)*done/total, 1)
        return original_tick(done, total)

    def cpu(*args, **kwargs):
        result = resolve(*args, **kwargs)
        save(folder / "ticks.json", sorted(ticks))
        return result

    if (mode in GPU_CONTROLS | {"cancel", "reject"}
            or (mode == "cpu" and shape != SHAPE)):
        export_progress.plan_export = assisted_plan
    exporters.validate_jpegxl = validated
    exporters._decoded_jpegxl_channel_nits = record_peak
    exporters._render_delivery_files = capture
    exporters.publish_export_exclusive = published
    if mode not in DEFAULT_MODES:
        export_timing.tick = tick
    if mode.startswith("production"):
        if mode in RECOVERY:
            exporters._resolve_export_denoise = cpu
        return
    if mode == "cpu":
        exporters._resolve_export_denoise = cpu
    elif mode not in DEFAULT_MODES:
        exporters._resolve_export_denoise = gpu


@contextmanager
def serve(folder, request, shape=SHAPE):
    """Expose the worker's read-only mapping to the real bounded source tile route."""
    from hdr_finisher import gpu_delivery
    from hdr_finisher.color_context import RenderColorContext
    from hdr_finisher.models import AdjustmentState
    from hdr_finisher.render_cache import SessionRenderCache
    import numpy as np

    identity = request["id"]
    assert (request["height"], request["width"]) == shape[:2]
    pixels = np.memmap(request.pop("source"), mode="r", dtype=np.float32, shape=shape)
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


def inspect(folder, mode, path, renderer, reason, shape=SHAPE):
    from hdr_finisher.jpegxl import inspect_jpegxl
    from hdr_finisher.delivery_frames import DeliveryFrame
    from hdr_finisher.hdr_ceiling import channel_nits
    facts = inspect_jpegxl(path)
    assert (facts["width"], facts["height"], facts["bits_per_sample"],
            facts["app_metadata"]["transfer_function"]) == (shape[1], shape[0], 16, "PQ")
    frame = DeliveryFrame(folder / "finished.rgb", shape)
    import numpy as np
    peak = 0.
    for rgb in frame.bands(32):
        assert np.isfinite(rgb).all()
        peak = max(peak, float(channel_nits(rgb).max()))
    peaks = load(folder / "peaks.json")
    sha = digest(path)
    route = load(folder / "route.json") if (folder / "route.json").exists() else {}
    production = mode in PRODUCTION
    if production or mode in RECOVERY:
        turns = load(folder / "turns.json")
        assert len(turns) == (2 if mode == "production-yield" else 1)
        route = dict(grain="gpu" if production else "cpu", attempts=len(turns), reason=reason)
        if production:
            assert renderer == "gpu+cpu" and not reason
            sample = load(folder / "sample.json")
            assert sample["seconds"] <= .5 and sample["hit"] == (folder / "prediction.json").exists()
            mode = "gpu-sample"
        elif mode == "production-refuse":
            assert "memory ceiling" in reason and not (folder / "section-ticks.json").exists()
        else:
            assert "non-opaque" in reason and len(load(folder / "section-ticks.json")) == 2
    stages = dict(clean_grain=route.get("grain", "off" if mode in DEFAULT_MODES else "cpu"),
                  finish="cpu", encode="cpu")
    finished = digest(frame.path)
    prediction = folder / "prediction.json"
    save(folder / "delivery.json", dict(sha256=sha, finished=finished, renderer=renderer, stages=stages,
        prediction=load(prediction) if prediction.exists() else None,
        fallback_reason=reason, route=route, peak=peak, decoded=peaks, width=shape[1], height=shape[0], bits=16))
    assert load(folder / "validated.json")["sha256"] == sha
    if mode in SAMPLE_MODES:
        assert route.get("grain") == "gpu", route
    if mode in SAMPLE_MODES | {"default-sample"}:
        sample = load(folder / "sample.json")
        assert sample["seconds"] <= .5 and sample["hit"] == prediction.exists(), sample
    if not production:
        assert renderer == "cpu" and reason, (renderer, reason)
    if shape != SHAPE:
        assert 0 < peak <= 1000 and 0 < peaks[-1] <= 1000
        assert all(value > 1000 for value in peaks[:-1])
        if mode == "cpu":
            assert not route
        else:
            assert route["grain"] == "gpu" and route["attempts"] == 1
        return
    if mode in DEFAULT_MODES:
        assert load(folder / "decode-1.json")["sha256"] == "81c0bce0f46197a67bef9c3e2b7bce282b35f31b1ed7804fdcb3ee63bf7393f8"
        from hdr_finisher.gpu_delivery import NEO_STRIPS_REASON
        assert reason == NEO_STRIPS_REASON and not prediction.exists()
        assert not route and sha == DEFAULT and 0 < peak <= 10000 and len(peaks) == 1 and 0 < peaks[0] <= 10000
    else:
        assert 0 < peak <= 1000
        if mode in GPU_CONTROLS:
            predicted = prediction.exists()
            if mode == "gpu-miss":
                assert not predicted
            elif mode in {"gpu-predict", "gpu-sample"}:
                assert predicted
            first = load(folder / ("prediction.json" if predicted else "decode-1.json"))
            final = load(folder / ("decode-1.json" if predicted else "decode-2.json"))
            assert first["sha256"] == FIRST_MAP and final["sha256"] == FINAL_MAP
            assert len(peaks) == (1 if predicted else 2)
            assert first["peak"] > 1000 >= final["peak"] == peaks[-1] > 0
        else:
            assert len(peaks) == 2 and peaks[0] > 1000 >= peaks[1] > 0
        if mode == "cpu":
            assert finished == "bc39269f0700c872e937a0a6dc2dfa7f50fb5cd6cdcd5ef6142432330820a78e"
            assert load(folder / "decode-1.json")["sha256"] == "1c3230ee7107000d537d29c21573f5c5e607803d9d105108125328e1f17ad56e"
            assert load(folder / "decode-2.json")["sha256"] == "f1249ed5f3ec86d1bbbbd5c1a9abe1828df0143db169a40da63cf88147d3b05c"
        if mode == "reject":
            assert route["grain"] == "cpu" and route["attempts"] == 1 and "Non-opaque GPU grain section" in route["reason"]
        if mode in GPU_CONTROLS | {"proof"}:
            assert route["grain"] == "gpu" and (production or route["attempts"] == 1), route
            # Independently captured full-size Proof before JPEG XL correction.
            assert finished == "5054314d7d1ac21875f55877a6ff812cd6336f4a443dd8f03d896d90800f0ab2"
        assert sha == (GPU if mode in GPU_CONTROLS | {"proof"} else CPU), sha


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
            target = folder / str(load(Path(command[-2]))["sequence"]) if mode in {"six", "production-six"} else folder
            save(target / "pid.json", child.pid)
            return child

    batch_export.subprocess = TrialWorker()
    try:
        yield
    finally:
        batch_export.subprocess = original


def batch(folder, mode, source, grade, preset):
    from hdr_finisher import batch_export
    from contextlib import ExitStack
    shape = SHAPES[source.name]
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
                    stack.enter_context(serve(folder, load(folder / "request.json"), shape))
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
        if mode == "production-cancel":
            assert stopping and job["state"] == "cancelled" and not job["results"]
            assert 0 < len(load(folder / "section-ticks.json")) < tile_count(shape, 4096)
            assert job["progress"] < 1 and not published.exists() and not list(folder.glob("*.jxl"))
            assert not list(folder.glob(".hdr-export-*"))
            return
        if mode in {"cancel", "cancel-predict"}:
            if mode == "cancel-predict":
                assert load(folder / "sample.json")["hit"] and stopping
                assert len(load(folder / "sections.json")["sections"]) == 36
                assert not any((folder / name).exists() for name in ("prediction.json", "decode-1.json", "validated.json"))
            else:
                assert len(load(folder / "sections.json")["sections"]) == 1
            assert job["progress"] < 1 and job["estimated_seconds"] is None
            assert job["state"] == "cancelled" and not job["results"] and not list(folder.glob("*.jxl"))
            assert not published.exists()
            assert load(folder / "route.json")["grain"] == ("cancelled" if mode == "cancel" else "gpu")
            assert not list(folder.glob(".hdr-export-*"))
            return
        assert job["state"] == "finished" and job["completed"] == 1, job
        assert job["progress"] == 1 and job["estimated_seconds"] == 0
        if mode not in DEFAULT_MODES:
            if mode in {"cpu", "reject"} | RECOVERY:
                ticks = load(folder / "ticks.json")
                assert sorted(n for _, n, _ in ticks) == list(range(1, tile_count(shape)+1)) and all(t[2] for t in ticks)
            else:
                ticks = load(folder / "section-ticks.json")
                assert len(ticks) == tile_count(shape, 4096) and ticks[-1][1] == shape[0]*shape[1]
            first, last = ticks[0][0]-start, ticks[-1][0]-start
            changes = [b[0] for a, b in zip(progress, progress[1:]) if first < b[0] < last and b[2] > a[2]]
            gap = max(b-a for a, b in zip([first, *changes], [*changes, last]))
            save(folder / "progress.json", dict(changes=len(changes), max_gap_s=gap, first_s=first, last_s=last))
            assert changes and gap <= 2, gap
            assert any(eta and eta > 0 for _, eta in estimates)
            if mode not in RECOVERY | {"reject", "production-yield"}:
                checkpoint = ticks[len(ticks)//2 - 1][0]-start if mode == "cpu" else last
                index = next(i for i, row in enumerate(progress) if row[0] >= checkpoint)
                remaining = load(published)-start-progress[index][0]
                eta = estimates[index][1]
                save(folder / "estimate.json", dict(seconds=eta, actual=remaining))
                if shape == SHAPE or mode == "production":
                    assert eta and abs(eta-remaining) <= remaining * .25, (eta, remaining)
        row, = job["results"]
        assert row["outcome"] == "exported" and published.exists(), row
        inspect(folder, mode, Path(row["output_path"]), row["renderer"], row.get("fallback_reason"), shape)
        if mode == "production" and shape != SHAPE:
            from grain_sustained import REFERENCES
            record = load(folder / "delivery.json")
            maps = [record["prediction"]["sha256"]] if record["prediction"] else []
            maps += [load(folder / f"decode-{n+1}.json")["sha256"] for n in range(len(record["decoded"]))]
            assert (record["finished"], record["sha256"], maps) == REFERENCES[source.name]


def proof(folder, source, grade, preset, mode):
    from hdr_finisher.projects import open_document, validate_saved_document
    from hdr_finisher.sessions import SessionStore
    from hdr_finisher.capabilities import probe_capabilities
    from hdr_finisher.exporters import build_export_backends
    from hdr_finisher.proofing import ProofArtifactStore
    from hdr_finisher.models import ProofArtifactRequest
    store, proofs = SessionStore(grade_import_parallel=True, file_back_sources=True), ProofArtifactStore()
    instrument(folder, mode, lambda: False)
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
        if mode == "proof":
            thread.start()
        result = proofs.create(session, request, backend)
        save(folder / "proof.json", dict(elapsed=time()-start, sha256=result.sha256))
        if mode == "proof":
            thread.join(2)
        assert not thread.is_alive() and result.full_size and (result.width, result.height) == (8660, 5784)
        path = proofs.artifact(result.artifact_id).path
        inspect(folder, mode, path, result.renderer, result.fallback_reason)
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
        preset = ExportPreset(name="Sony", versions=[dict(name="HDR", settings=delivery_settings())])
        if command.get("six"):
            from grain_sustained import run
            production = command.get("productionSix", False)
            if production:
                observe_broker(root, "production-six")
            run(root, preset, production=production)
            save(root / "complete.json", True)
            return
        grade = None if command["modes"][0] in QUEUES else load(root / "grade.json")
        for mode in command["modes"]:
            folder = root / mode
            folder.mkdir()
            if mode.startswith("production"):
                observe_broker(folder, mode)
            if mode in QUEUES:
                import raw_queue
                raw_queue.run(folder, source, preset, QUEUES[mode])
            elif mode in {"proof", "production-proof"}:
                proof(folder, source, grade, preset, mode)
            else:
                batch(folder, mode, source, grade, preset)
            save(folder / "done.json", True)
        if command["modes"] == ["cpu", "gpu", "gpu-sample"]:
            assert source.name != "DSC00636.ARW"
            control, sampled = root / "gpu", root / "gpu-sample"
            a, b = load(control / "delivery.json"), load(sampled / "delivery.json")
            assert a["sha256"] == b["sha256"] and a["finished"] == b["finished"]
            def maps(folder, record):
                planes = [record["prediction"]] if record["prediction"] else []
                planes.extend(load(folder / f"decode-{i+1}.json") for i in range(len(record["decoded"])))
                return [(plane["sha256"], plane["peak"]) for plane in planes]
            assert maps(control, a) == maps(sampled, b)
        if command["modes"][:2] == ["cpu", "gpu"]:
            shape = SHAPES[source.name]
            peaks, diff = compare_bands(*(DeliveryFrame(root / mode / "finished.rgb", shape) for mode in ("cpu","gpu")))
            save(root / "comparison.json", dict(pixels=shape[0]*shape[1], peaks=peaks, mean=diff.mean, p999=diff.p999))
            assert diff.passed and diff.mean <= .5 and diff.p999 <= 3
        if command["modes"] == ["cpu", "gpu", "gpu-sample"]:
            # Keep all image and progress evidence if a new workload misses
            # the Sony estimate target. Apply the same error bound.
            errors = {}
            for mode in command["modes"]:
                estimate = load(root / mode / "estimate.json")
                actual = estimate["actual"]
                if not estimate["seconds"] or abs(estimate["seconds"]-actual) > actual * .25:
                    errors[mode] = estimate
            assert not errors, errors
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
        elif mode in {"six", "production-six"}:
            trial = "production" if mode == "production-six" else "gpu-sample"
            instrument(root / str(task["sequence"]), trial, lambda: Path(task["cancel"]).exists(),
                       SHAPES[Path(task["photo"]["source_path"]).name], output=root)
        else:
            instrument(root / mode, mode, lambda: Path(task["cancel"]).exists(),
                       SHAPES[Path(task["photo"]["path"]).name])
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
        if mode not in DEFAULT_MODES:
            grade["denoise"] = DenoiseDocumentSettings(enabled=True).model_dump(mode="json")
            grade["global_adjustments"]["hdr"].update(exposure=.25, highlight_section_enabled=True,
                highlight_compression_target_nits=1000)
        validate_saved_document(grade)
        if mode in {"six", "production-six"}:
            folder = Path(destination) / Path(raw).name
            folder.mkdir()
            save(folder / "photo.json", dict(grade=grade, source_path=raw))
        else:
            save(Path(destination) / "grade.json", grade)
    finally:
        store.clear()
