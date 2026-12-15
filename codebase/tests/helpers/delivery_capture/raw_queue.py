"""Neo-only default-grade queue. Observe the normal desktop workers and files."""
from pathlib import Path
from time import monotonic, sleep, time
import hashlib
import os

from grain_batch import DEFAULT, digest, load, save

# Interleave larger and smaller originals. Reuse only hash-matched test media.
NAMES = (
    "DSC00636.ARW", "IMG_7723.CR3", "DSC00264.ARW", "DSC_3931.NEF",
    "DSC00512.ARW", "IMG_0114.CR2", "DSC01212.ARW", "P1010004.ORF",
    "A7R00619.ARW", "DSCF6495.RAF", "DSC04375.ARW", "IMG_0790.CR2",
    "DSC05622.ARW", "P1150601.RW2", "DSC00786.ARW", "IMG_3129.CR2",
    "2025_0730_1331_3.arw", "DSC06615.ARW", "DSC05293.ARW", "_DSC7970.ARW",
)


def sources(folder, sony, count):
    base = Path(__file__).resolve().parents[3]
    cache = (base / "output/test-photos").resolve()
    manifest = {item["name"]: item for item in load(base / "tests/test-photos.manifest.json")["files"]}
    inputs = folder / "inputs"
    inputs.mkdir()
    expected = {}
    for name in NAMES[:count]:
        entry = manifest[name]
        candidates = [sony] if name == NAMES[0] else sorted(cache.glob("*/" + name)) + [cache / name]
        source = next((p for p in candidates if p.is_file() and p.resolve().is_relative_to(cache)
                       and p.stat().st_size == entry["bytes"] and digest(p) == entry["sha256"]), None)
        if source is None:
            raise FileNotFoundError(f"Missing hash-matched RAW in {cache}: {name}")
        # A fresh directory of links keeps saved grades entirely out of the run.
        os.link(source, inputs / name)
        expected[str((inputs / name).resolve())] = entry["sha256"]
    assert len(expected) == len(set(expected.values())) == count
    save(folder / "inputs.json", expected)
    return expected


def instrument(folder, task):
    """Observe validation and the exclusive destination claim in this worker."""
    from hdr_finisher import exporters
    from hdr_finisher.hdr_ceiling import channel_nits
    import numpy as np
    if folder.name in {"queue-rows", "queue-rows-smoke", "queue-socket-smoke"}:
        # Only after the regular native-size budget decision. The same
        # renderer executes the job with the existing file-backed row path.
        from hdr_finisher import gpu_delivery
        from unittest.mock import patch
        pair = gpu_delivery._render_pair

        def bounded(frame, owner, settings, adjustments):
            if getattr(settings, "_bounded_cpu_delivery", False):
                return pair(frame, owner, settings, adjustments)
            assert settings.format == "jpegxl_hdr" and settings.output_finishing.sharpening == "off"
            with patch.object(gpu_delivery, "streamed_delivery_enabled", return_value=True):
                return pair(frame, owner, settings, adjustments)

        gpu_delivery._render_pair = bounded
        if folder.name == "queue-socket-smoke":
            # Use the existing acknowledged 32-row transfer in the test only.
            publish_request = gpu_delivery._atomic

            def socket_request(path, value):
                if path.name == "request.json" and value.get("streamed"):
                    assert value["row_file_upload"] and not value["socket_rows"]
                    value = dict(value, row_file_upload=False)
                return publish_request(path, value)

            gpu_delivery._atomic = socket_request

    render = exporters._render_delivery_files
    decode = exporters._decoded_jpegxl_channel_nits
    validate = exporters.validate_jpegxl
    publish = exporters.publish_export_exclusive
    seq = task["sequence"]
    receipt = dict(pid=os.getpid(), sequence=seq, source=task["photo"]["path"], peaks=[])
    assert task["photo"]["grade"] is None and not task.get("shared_source")

    def capture(session, settings, adjustments, directory, **options):
        assert not adjustments.hdr.highlight_section_enabled and not session.denoise.enabled
        assert settings.quality == 100 and settings.guarantee_hdr_peak and settings.jpegxl_precision == "uint16"
        receipt.update(shape=list(session.image.shape), fingerprint=session.source_fingerprint_sha256,
                       white=session.hdr_reference_white_nits)
        frames = render(session, settings, adjustments, directory, **options)
        frame, = frames
        assert list(frame.shape) == receipt["shape"]
        # Never pin a large backing file into the next worker's GPU turn.
        started = monotonic()
        peak = 0.
        for rgb in frame.bands(32):
            assert np.isfinite(rgb).all()
            peak = max(peak, float(channel_nits(rgb, receipt["white"]).max()))
        receipt.update(peak=peak, audit_s=monotonic()-started)
        assert 0 < peak <= 10000
        receipt["strips"] = settings._last_cpu_strips
        return frames

    def checked(payload):
        result = decode(payload)
        receipt["peaks"].append(float(result.max()))
        return result

    def validated(payload, shape, precision):
        result = validate(payload, shape, precision)
        receipt.update(validated_sha256=hashlib.sha256(payload).hexdigest(), validation=result)
        return result

    def published(staged, destination):
        result = publish(staged, destination)
        if Path(destination).parent.samefile(folder):
            receipt.update(published=monotonic(), epoch=time(), output=str(destination))
            save(folder / f"{seq}.json", receipt)
        return result

    exporters._render_delivery_files = capture
    exporters._decoded_jpegxl_channel_nits = checked
    exporters.validate_jpegxl = validated
    exporters.publish_export_exclusive = published


def verify(folder, expected, rows, start):
    from hdr_finisher.jpegxl import inspect_jpegxl
    previous = start
    results = []
    for seq, (source, row) in enumerate(zip(expected, rows, strict=True), 1):
        record = load(folder / f"{seq}.json")
        path = Path(row["output_path"])
        assert source == record["source"] == row["photo"] and expected[source] == record["fingerprint"]
        assert path.samefile(record["output"]) and path.parent.samefile(folder)
        assert path.name == Path(source).stem + "_HDR.jxl"
        sha = digest(path)
        assert sha == record["validated_sha256"]
        if seq == 1:
            assert sha == DEFAULT
        elif seq == 2 and folder.name == "queue-socket-smoke":
            # First verified file-backed GPU result, batch-queue-rows-smoke-QOAkHq.
            assert sha == "356d3a389cc96325d596b1121f7b133fc45dada1f43c3a60330808ffb650fb8b", sha
        info = inspect_jpegxl(path)
        shape = tuple(record["shape"])
        assert (info["height"], info["width"], 3) == shape
        assert info["bits_per_sample"] == 16 and not info.get("exponent_bits_per_sample")
        assert info["app_metadata"]["transfer_function"] == "PQ"
        peak = record["peak"]
        assert 0 < peak <= 10000 and 0 < record["peaks"][-1] <= 10000
        assert record["published"] > previous
        results.append(dict(name=Path(source).name, pid=record["pid"], shape=shape, sha256=sha,
                            peak=peak, decoded=record["peaks"], renderer=row["renderer"],
                            reason=row.get("fallback_reason"), publication_s=record["published"]-start,
                            interval_s=record["published"]-previous))
        previous = record["published"]
    save(folder / "delivery.json", results)
    assert len(set(r["sha256"] for r in results)) == len(expected)
    assert len(list(folder.glob("*.jxl"))) == len(expected) and not list(folder.glob(".hdr-export-*"))
    for item in results:
        if folder.name in {"queue-cpu", "queue-cpu-smoke"}:
            assert item["renderer"] == "cpu" and item["reason"] == "CPU forced by HDR_FINISHER_FORCE_CPU_DELIVERY.", item
            continue
        assert ((item["renderer"] == "gpu" and not item["reason"]) or
                (item["renderer"] == "cpu" and item["reason"] ==
                 "GPU delivery working set does not fit the existing app memory ceiling; using bounded CPU strips.")), item


def run(folder, source, preset, count):
    from hdr_finisher.main import store
    from hdr_finisher.delivery import preferences
    from grain_batch import observe_workers
    assert preferences()["effective_force_cpu"] == (folder.name in {"queue-cpu", "queue-cpu-smoke"})
    queue = store.batch_exports
    assert queue._parallel() == 1
    expected = sources(folder, source, count)
    progress = []
    with observe_workers(folder, folder.name):
        epoch, start = time(), monotonic()
        job = queue.start(list(expected), preset, str(folder))
        while True:
            job = queue.status(job["id"])
            state = [job["completed"], job["stage"], job["progress"]]
            if not progress or progress[-1][1:] != state:
                progress.append([monotonic()-start, *state])
            if job["state"] in {"finished", "cancelled", "failed"}:
                break
            if (folder / "stop").exists() or monotonic()-start > 1500:
                queue.control(job["id"], "cancel")
            sleep(.1)
        save(folder / "queue.json", dict(start=epoch, clock=start, elapsed=monotonic()-start,
                                          job=job, progress=progress))
    assert job["state"] == "finished" and job["completed"] == count, (job["state"], job["completed"],
        (folder / "stop").read_text() if (folder / "stop").exists() else None)
    assert all(row["outcome"] == "exported" for row in job["results"]), job["results"]
    assert all(a[3] <= b[3] for a, b in zip(progress, progress[1:]))
    assert job["progress"] == 1 and all(row[3] < 1 or row[1] == count for row in progress)
    verify(folder, expected, job["results"], start)
