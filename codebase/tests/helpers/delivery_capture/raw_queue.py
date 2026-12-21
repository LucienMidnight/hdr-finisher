"""Neo-only default-grade queue. Observe the normal desktop workers and files."""
from pathlib import Path
from time import monotonic, sleep, time
import hashlib
import os

from grain_batch import DEFAULT, digest, load, save

# Interleave larger and smaller originals. Reuse only hash-matched test media.
# Published, independently decoded files from the original Neo CPU control
# batch-queue-cpu-UgI4ye. Keep the order and compare every file, including the smoke pair.
CPU_FILES = {
    "DSC00636.ARW": DEFAULT,
    "IMG_7723.CR3": "03eb57f7297ba9a4e3f1ce06a8ed2b116b0ccb74d1b6183014986a83ee9d9e50",
    "DSC00264.ARW": "aa8c27ee3ccbb689cc576bdaa52df2f4024c9c96f233df1c7bfc01a470b4a78b",
    "DSC_3931.NEF": "3a8b0d4ab6c3195dbd72b812cbdc32be84976cc276de818cdc7552b1d65b71ad",
    "DSC00512.ARW": "53bacf3c6d47b1ad30cdfbbecb2448a59f61489781ab0ae35bf6f2cfff3a308d",
    "IMG_0114.CR2": "2110ba9018d161cee1c45dcc80e890a552dada347379bf6d0452cb3f20c9757b",
    "DSC01212.ARW": "dde7d637e10a452e52a8f1a42f40a369cdbd7f2dfc3afe49aaa3c0f02b7ccc82",
    "P1010004.ORF": "9c59646cf300413cd410758d32bc1d5acf5b437113d9c83de31d1fc90e6a010c",
    "A7R00619.ARW": "e8cca19ac5f8cb60d00af789b7abad5f6461cb898f9b5f038bf59b9dfb63f5b3",
    "DSCF6495.RAF": "02ab78ce3ba1fd966414eea70824bc7b6ebf2bb39a2a401ad4a4fa888730a3c5",
    "DSC04375.ARW": "966a18a31fdfb9f2684810e3500959c7d01c69671e962aaa8ea4e5e1f887eba4",
    "IMG_0790.CR2": "edff8891f25f4768a2f108fa9bdf3270daa0e6aa8ccf6eb5287d04b12f6b3301",
    "DSC05622.ARW": "4d4040e5a6d51c261439b33d34651bba2c7a9142efc2356dd2ae6e3dcbac48b9",
    "P1150601.RW2": "909d2f52541b9e74fcb69365e92dad83ab38ecd7dc3ccc23bfbd1d931d86c571",
    "DSC00786.ARW": "80e326ae2654c67cb67167c81fe665f417c359e5aaea5794ba733d9187ee82a3",
    "IMG_3129.CR2": "fceebd289f9fd424115ca6801fe19f9f726c5c2c53135bcc242a352ef1237714",
    "2025_0730_1331_3.arw": "d72218ef85543475e2bf20cfe38b542f229dea756446e8a1ea452a840f610d1e",
    "DSC06615.ARW": "e21fa64a4609cb736fc50987858220f876a2fd3d288c82d443a58da0a0148c90",
    "DSC05293.ARW": "356058e905d41dac1ddc2bb8fe577b2fdc02304fac163029572ea956ab5785dd",
    "_DSC7970.ARW": "b14763b2d605af8782ce131f1190da1e68619d77acb9eab87ef3deec180639f3",
}
NAMES = tuple(CPU_FILES)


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
            # Replay the pre-policy GPU trial, retaining the original size refusal.
            object.__setattr__(settings, "_neo_jxl_strips", False)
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
                       white=session.hdr_reference_white_nits,
                       source_backing=Path(getattr(session.image, "filename", None) or "memory").name)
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
    from hdr_finisher.gpu_delivery import NEO_STRIPS_REASON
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
        if seq == 1 or folder.name in {"queue", "queue-smoke", "queue-cpu", "queue-cpu-smoke"}:
            assert sha == CPU_FILES[Path(source).name], (source, sha)
            assert record["strips"], source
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
        if folder.name in {"queue", "queue-smoke"}:
            assert item["renderer"] == "cpu" and item["reason"] == NEO_STRIPS_REASON, item
            continue
        if folder.name in {"queue-cpu", "queue-cpu-smoke"}:
            assert item["renderer"] == "cpu" and item["reason"] == "CPU forced by HDR_FINISHER_FORCE_CPU_DELIVERY.", item
            continue
        assert ((item["renderer"] == "gpu" and not item["reason"]) or
                (item["renderer"] == "cpu" and item["reason"] ==
                 "GPU delivery working set does not fit the existing app memory ceiling; using bounded CPU strips.")), item


def verify_full_proof(folder, source, settings, sequence):
    """Build a fresh file-backed session after the measured queue has finished."""
    from hdr_finisher.gpu_delivery import NEO_STRIPS_REASON
    from hdr_finisher.capabilities import probe_capabilities
    from hdr_finisher.exporters import build_export_backends
    from hdr_finisher.models import ProofArtifactRequest
    from hdr_finisher.proofing import ProofArtifactStore
    from hdr_finisher.sessions import SessionStore

    receipt = load(folder / f"{sequence}.json")
    sessions = SessionStore(grade_import_parallel=True, file_back_sources=True)
    proofs = ProofArtifactStore()
    try:
        session = sessions.prepare_session(Path(source))
        sessions.activate_session(session)
        assert session.source_fingerprint_sha256 == receipt["fingerprint"]
        fields = {k: v for k, v in settings.model_dump().items() if k in ProofArtifactRequest.model_fields}
        request = ProofArtifactRequest(**fields, adjustments=session.adjustments, full_size=True, force=True)
        backend = build_export_backends(probe_capabilities())[request.format]
        started = monotonic()
        result = proofs.create(session, request, backend)
        save(folder / f"proof-{sequence}.json", dict(elapsed=monotonic()-started, sha256=result.sha256,
             renderer=result.renderer, reason=result.fallback_reason, width=result.width, height=result.height))
        assert result.full_size and [result.height, result.width, 3] == receipt["shape"]
        assert result.renderer == "cpu" and result.fallback_reason == NEO_STRIPS_REASON
        assert result.sha256 == receipt["validated_sha256"] == digest(proofs.artifact(result.artifact_id).path)
    finally:
        proofs.clear()
        sessions.clear()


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
    if folder.name == "queue-smoke":
        for sequence, path in enumerate(expected, 1):
            assert not (folder / "stop").exists(), "Reserve failure before Proof"
            verify_full_proof(folder, path, preset.versions[0].settings, sequence)
