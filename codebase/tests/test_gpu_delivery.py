"""Fast broker checks; the Electron driver checks real decoded GPU pixels."""
from concurrent.futures import ThreadPoolExecutor
import os
from types import SimpleNamespace
import time
import numpy as np
import pytest
from fastapi import FastAPI, WebSocketDisconnect
from fastapi.testclient import TestClient
from hdr_finisher import app_memory, gpu_delivery, delivery
from hdr_finisher.models import AdjustmentState, DenoiseDocumentSettings, ExportSettings, OutputFinishingSettings


@pytest.fixture(autouse=True)
def legacy_host_by_default(monkeypatch):
    # The full-frame broker protocol tests should not depend on host hardware.
    monkeypatch.setattr(app_memory, "unified_memory", lambda: False)


@pytest.mark.parametrize("worker_ready_at_first_request", [True, False])
@pytest.mark.parametrize("mode", ["native", "grain", "resized"])
def test_paired_handoff_reuses_compatible_versions_and_proof_owner(tmp_path, monkeypatch, worker_ready_at_first_request, mode):
    monkeypatch.setattr(delivery, "PREFERENCES_PATH", tmp_path / "policy.json")
    monkeypatch.delenv(delivery.FORCE_CPU_ENV, raising=False)
    monkeypatch.setattr(gpu_delivery, "_clients", {})
    monkeypatch.setenv(gpu_delivery.ROOT_ENV, "")
    app = FastAPI(); app.include_router(gpu_delivery.create_gpu_delivery_router())
    frame = SimpleNamespace(image=np.full((4,6,3), .18, dtype=np.float32), local_adjustments=[],
        adjustments=AdjustmentState(), denoise=DenoiseDocumentSettings())
    if mode == "grain":
        frame.denoise.enabled = True
        frame.denoise.controls.method = "clean_grain"
        monkeypatch.setenv("HDR_FINISHER_TEST_MODE", "1")
        monkeypatch.setenv(gpu_delivery.GRAIN_TRIAL_ENV, "1")
        monkeypatch.setattr(app_memory, "snapshot", lambda: {"totalBytes": 0, "reservedBytes": 0})
    # Check the actual shared mappings while the detached RGB pictures
    # are validated, including when receiver and owner share a process.
    outputs = []
    allocate = gpu_delivery.DeliveryMemory.allocate
    validate = gpu_delivery._validate_delivery_rgb

    def track(memory, shape, pixels=None):
        result = allocate(memory, shape, pixels)
        if len(shape) == 3 and shape[2] == 4:
            outputs.append(memory.owned[-1])
        return result

    def check_detached(image, lane, *args, **kwargs):
        assert len(outputs) == 2
        assert [h.buf is not None for h in outputs] == [False, lane == "hdr"]
        assert image.flags.c_contiguous and image.flags.owndata
        return validate(image, lane, *args, **kwargs)

    monkeypatch.setattr(gpu_delivery.DeliveryMemory, "allocate", track)
    monkeypatch.setattr(gpu_delivery, "_validate_delivery_rgb", check_detached)
    settings=ExportSettings()
    if mode == "resized":
        settings.output_finishing = OutputFinishingSettings(resize_mode="long_edge", long_edge=3)
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        if not worker_ready_at_first_request:
            assert gpu_delivery.render_pair(frame, settings, frame.adjustments) is None
            assert frame._delivery_record["fallback_reason"] == "The GPU delivery renderer is unavailable."
        client.get("/api/delivery/gpu/permit")
        gpu_cap = 2 * 1024**3
        resident = 1792 * 1024**2
        client.post("/api/delivery/gpu/activity", json={"id": "grade", "active": False,
                                                       "budget": gpu_cap, "bytes": resident})
        pending=worker.submit(gpu_delivery.render_pair, frame, settings, frame.adjustments)
        deadline=time.monotonic()+5
        while True:
            job=client.get("/api/delivery/gpu/next").json()
            if job is not None: break
            assert time.monotonic()<deadline
            time.sleep(.01)
        assert job["gpu_budget_cap"] == gpu_cap
        assert job["budget"] == gpu_cap - resident
        width, height = (3, 2) if mode == "resized" else (6, 4)
        first_rows = height // 2
        cut = first_rows * width * 16
        for lane, value in (("hdr", .18), ("sdr", .3)):
            pixels=np.full((height,width,4), value, dtype="<f4").tobytes()
            endpoint = f"/api/delivery/gpu/{job['id']}/pixels/{lane}"
            if mode != "native":
                assert client.post(endpoint, content=pixels).status_code == 400
                second = f"{endpoint}?row={first_rows}&rows={height - first_rows}"
                assert client.post(second, content=pixels[cut:]).status_code == 400
                assert client.post(f"{endpoint}?row=0&rows={first_rows}", content=pixels[:cut]).status_code == 204
                assert client.post(second, content=pixels[cut:]).status_code == 204
            else:
                assert client.post(endpoint, content=pixels).status_code == 204
        assert client.post(f"/api/delivery/gpu/{job['id']}/complete", json={}).status_code==200
        pair=pending.result(timeout=5)
        assert pair["hdr"].shape == (height, width, 3)
        np.testing.assert_allclose(pair["hdr"], .18)
        np.testing.assert_allclose(pair["sdr"], .3)
        proof=SimpleNamespace(**vars(frame)); proof.delivery_owner=frame
        # Full-size Proof supplies native framing dimensions even without a frame.
        proof.framing_source_size=(6,4); proof.framing_output_limit=None
        compatible=ExportSettings(format="sdr_png", output_finishing=settings.output_finishing)
        assert gpu_delivery.render_pair(proof, compatible, frame.adjustments) is pair
        assert proof._delivery_record=={"renderer":"gpu", "fallback_reason":None}
        assert client.get("/api/delivery/gpu/next").json() is None


@pytest.mark.parametrize("input_kind", ["grade", "mutable", "other_process", "authored"])
@pytest.mark.parametrize("native_jpeg", [False, True])
def test_row_delivery_borrows_only_local_immutable_grade_pixels(tmp_path, monkeypatch, input_kind, native_jpeg):
    from hdr_finisher import delivery_frames

    app = _broker(tmp_path, monkeypatch)
    frame = _frame()
    if input_kind != "mutable":
        monkeypatch.setattr(delivery_frames, "SOURCE_SPILL_BYTES", 1)
        frame.image = delivery_frames.DeliveryFrame.spill_grade_source(frame.image)
    if input_kind == "other_process":
        monkeypatch.setattr(gpu_delivery, "_router_pid", None)
    if input_kind == "authored":
        frame.sdr_reference_image = np.full_like(frame.image, .35)
    if native_jpeg:
        monkeypatch.setattr(app_memory, "unified_memory", lambda: True)
        monkeypatch.setattr(app_memory, "machine_memory", lambda: app_memory.NEO_RAM)
        monkeypatch.setattr(gpu_delivery, "STREAMED_DEFAULT_MAX_PIXELS", 23)
        monkeypatch.setattr(gpu_delivery, "GAIN_MAP_ROW_PIXELS", 24)
        settings = ExportSettings(format="jpeg_ultrahdr")
    else:
        settings = ExportSettings(output_finishing=OutputFinishingSettings(resize_mode="long_edge", long_edge=3))
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        pending = worker.submit(gpu_delivery.render_pair, frame, settings, frame.adjustments)
        deadline = time.monotonic() + 5
        while (job := client.get("/api/delivery/gpu/next").json()) is None:
            assert time.monotonic() < deadline and not pending.done()
            time.sleep(.01)
        identity = job["id"]
        try:
            assert not job["streamed"] and job["row_upload"]
            assert job["retire_before_finish"] is (input_kind != "mutable")
            assert job["direct_rows"] is native_jpeg
            assert job["rgb_rows"] is native_jpeg
            assert job["socket_rows"] is (input_kind == "grade" and not native_jpeg)
            assert {"file_sources", "memory"}.isdisjoint(job)
            session = gpu_delivery.session(identity)
            assert (session.image is frame.image) == (input_kind == "grade")
            np.testing.assert_array_equal(session.image, frame.image)
            if input_kind == "grade":
                assert not session.image.flags.writeable
                original = frame.image
                frame.image = np.zeros_like(original)
                np.testing.assert_array_equal(session.image, original)
            if input_kind == "authored":
                np.testing.assert_array_equal(session.sdr_reference_image, frame.sdr_reference_image)
        finally:
            client.post(f"/api/delivery/gpu/{identity}/complete", json={"error": "test rejection"})
        assert pending.result(timeout=5) is None
        assert gpu_delivery.session(identity) is None
        assert identity not in gpu_delivery._borrowed_sources


@pytest.mark.parametrize("format_name,threshold,resize,rows,socket", [
    ("avif_gain_map", 24, False, os.name == "nt", False),
    ("jpeg_ultrahdr", 24, False, os.name == "nt", False),
    ("avif_gain_map", 25, False, False, False),
    ("jpeg_ultrahdr", 25, False, False, False),
    ("jpegxl_hdr", 24, False, False, False),
    ("sdr_jpeg", 24, False, False, False),
    ("avif_gain_map", 6, True, True, False),
])
def test_native_gain_map_transfer_scope(tmp_path, monkeypatch, format_name, threshold, resize, rows, socket):
    # Exercise real broker requests on a 6 x 4 image without reserving hundreds
    # of MB per case. A resized mutable source already uses HTTP row uploads.
    app = _broker(tmp_path, monkeypatch)
    monkeypatch.setattr(gpu_delivery, "GAIN_MAP_ROW_PIXELS", threshold)
    frame = _frame()
    settings = ExportSettings(format=format_name)
    if resize:
        settings.output_finishing = OutputFinishingSettings(resize_mode="long_edge", long_edge=3)
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        pending = worker.submit(gpu_delivery.render_pair, frame, settings, frame.adjustments)
        deadline = time.monotonic() + 5
        while (job := client.get("/api/delivery/gpu/next").json()) is None:
            assert time.monotonic() < deadline and not pending.done()
            time.sleep(.01)
        try:
            assert job["output"] == ([3, 2] if resize else [6, 4])
            assert not job["streamed"]
            assert job["row_upload"] is rows
            assert job["direct_rows"] is (rows and not resize)
            assert not job["rgb_rows"]
            assert job["socket_rows"] is socket
            assert job["lanes"] == ["hdr", "sdr"]
        finally:
            client.post(f"/api/delivery/gpu/{job['id']}/complete", json={"error": "end of transfer check"})
        assert pending.result(timeout=5) is None
        assert gpu_delivery.session(job["id"]) is None


@pytest.mark.parametrize("resize", [True, False])
def test_only_resized_second_lane_waits_for_measured_room(tmp_path, monkeypatch, resize):
    from hdr_finisher import main
    from hdr_finisher.render_cache import encode_rgba_proxy
    from hdr_finisher.resource_preflight import GIB, ResourceSnapshot

    app = _broker(tmp_path, monkeypatch)
    app.get("/source/{session_id}/{kind}")(main.webgpu_proxy_stream)
    frame = _frame()
    frame.image = np.linspace(0, 1, 8 * 5000 * 3, dtype=np.float32).reshape(8, 5000, 3)
    settings = ExportSettings()
    if resize:
        settings.output_finishing = OutputFinishingSettings(resize_mode="long_edge", long_edge=2500)
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        pending = worker.submit(gpu_delivery.render_pair, frame, settings, frame.adjustments)
        deadline = time.monotonic() + 5
        while (job := client.get("/api/delivery/gpu/next").json()) is None:
            assert time.monotonic() < deadline and not pending.done()
            time.sleep(.01)
        identity = job["id"]
        try:
            low = ResourceSnapshot(8 * GIB, 2 * GIB, "test")
            high = ResourceSnapshot(8 * GIB, 3 * GIB, "test")
            readings = iter([low, low, low, high])
            monkeypatch.setattr(main, "detect_memory_resources", lambda: next(readings))
            source = f"/source/{identity}/sdr?long_edge=5000"
            assert client.get(source).status_code == 507  # HDR still outstanding
            width, height = job["output"]
            pixels = np.full((height, width, 4), .18, dtype="<f4").tobytes()
            endpoint = f"/api/delivery/gpu/{identity}/pixels/hdr"
            if resize:
                endpoint += f"?row=0&rows={height}"
            assert client.post(endpoint, content=pixels).status_code == 204
            assert client.get(f"/source/{identity}/hdr?long_edge=5000").status_code == 507
            response = client.get(source)
            if resize:
                assert response.status_code == 200
                assert response.content == encode_rgba_proxy(frame.image)[0]
            else:
                assert response.status_code == 507
                assert next(readings) is high
        finally:
            client.post(f"/api/delivery/gpu/{identity}/complete", json={"error": "end of stream check"})
        assert pending.result(timeout=5) is None


@pytest.mark.parametrize("bad", [False, True])
def test_resized_socket_rows_reassemble_exact_rgba_and_keep_validation(tmp_path, monkeypatch, bad):
    from hdr_finisher import delivery_frames

    app = _broker(tmp_path, monkeypatch)
    monkeypatch.setattr(delivery_frames, "SOURCE_SPILL_BYTES", 1)
    monkeypatch.setenv("HDR_FINISHER_DESKTOP_SECRET", "delivery-test-secret")
    frame = _frame()
    frame.image = delivery_frames.DeliveryFrame.spill_grade_source(frame.image)
    settings = ExportSettings(output_finishing=OutputFinishingSettings(resize_mode="long_edge", long_edge=3))
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        pending = worker.submit(gpu_delivery.render_pair, frame, settings, frame.adjustments)
        deadline = time.monotonic() + 5
        while (job := client.get("/api/delivery/gpu/next").json()) is None:
            assert time.monotonic() < deadline and not pending.done()
            time.sleep(.01)
        assert job["socket_rows"]
        url = f"/api/delivery/gpu/{job['id']}"
        headers = {"x-hdr-finisher-token": "delivery-test-secret"}
        expected = {}
        for index, lane in enumerate(job["lanes"]):
            path = f"{url}/rows/{lane}"
            data = np.arange(24, dtype="<f4").reshape(2, 3, 4) / 100 + index * .1
            if bad and lane == "sdr":
                data[-1, -1, 1] = np.nan
            expected[lane] = data[..., :3]
            assert client.post(f"{url}/pixels/{lane}?row=0&rows=2", content=data.tobytes()).status_code == 400
            with pytest.raises(WebSocketDisconnect), client.websocket_connect(path):
                pytest.fail("Accepted an unauthenticated stream")
            with client.websocket_connect(path, headers=headers) as socket:
                socket.send_bytes((1).to_bytes(4, "little") + data[1].tobytes())
                assert socket.receive()["type"] == "websocket.close"
            with client.websocket_connect(path, headers=headers) as socket:
                for row, band in enumerate(data):
                    socket.send_bytes(row.to_bytes(4, "little") + band.tobytes())
                    assert socket.receive_text() == ""
        assert client.post(f"{url}/complete", json={}).status_code == 200
        pair = pending.result(timeout=5)
        if bad:
            assert pair is None and "invalid SDR" in frame._delivery_record["fallback_reason"]
        else:
            for lane in expected:
                np.testing.assert_array_equal(pair[lane], expected[lane])
        assert job["id"] not in gpu_delivery._borrowed_sources


def test_a_submitted_gpu_failure_is_not_retried(tmp_path, monkeypatch):
    monkeypatch.setattr(delivery, "PREFERENCES_PATH", tmp_path / "policy.json")
    monkeypatch.delenv(delivery.FORCE_CPU_ENV, raising=False)
    monkeypatch.setenv(gpu_delivery.ROOT_ENV, "")
    app = FastAPI()
    app.include_router(gpu_delivery.create_gpu_delivery_router())
    attempts = []
    def invalid_result(*args):
        attempts.append(True)
        return {"error": "GPU delivery returned invalid pixels."}
    monkeypatch.setattr(gpu_delivery, "_wait_for_result", invalid_result)
    frame = SimpleNamespace(image=np.full((4, 6, 3), .18, dtype=np.float32),
        local_adjustments=[], adjustments=AdjustmentState(), denoise=DenoiseDocumentSettings())
    with TestClient(app) as client:
        client.get("/api/delivery/gpu/permit")
        for request in range(2):
            assert gpu_delivery.render_pair(frame, ExportSettings(), frame.adjustments) is None
            assert frame._delivery_record["fallback_reason"] == "GPU delivery returned invalid pixels."
        assert attempts == [True]
        assert client.get("/api/delivery/gpu/next").json() is None


def _neo_batch(monkeypatch):
    from hdr_finisher.models import PhotoFraming, RawImportSettings, SourceInterpretationOverride

    monkeypatch.setattr(app_memory, "is_8gb_neo", lambda: True)
    frame = _frame()
    frame.batch_delivery = True
    frame.metadata = {"raw_input": True}
    frame.hdr_reference_white_nits = 203
    frame.sdr_reference_image = frame.grade_notice = None
    frame.framing = PhotoFraming()
    frame.repairs = []
    frame.raw_import_settings = RawImportSettings()
    frame.raw_import_settings.lens.profile_id = "auto-resolved"
    frame.interpretation_override = SourceInterpretationOverride()
    frame.starting_adjustments = AdjustmentState
    settings = ExportSettings(format="jpegxl_hdr", quality=100, jpegxl_precision="uint16",
                              guarantee_hdr_peak=True, dithering="off")
    return frame, settings


@pytest.mark.parametrize("outside", [
    "other_machine", "standalone", "reduced_proof", "non_raw", "exposure", "clean_grain", "raw_lens",
    "repair", "local", "framing", "reference_white", "watermark", "resize", "quality", "precision",
    "highlight_check_off", "other_format",
])
def test_neo_delivery_preserves_other_routes(monkeypatch, tmp_path, outside):
    from hdr_finisher.exporters import _neo_jxl_strips

    frame, settings = _neo_batch(monkeypatch)
    assert _neo_jxl_strips(frame, settings, frame.adjustments)
    if outside == "other_machine":
        monkeypatch.setattr(app_memory, "is_8gb_neo", lambda: False)
    elif outside == "standalone":
        frame.batch_delivery = False
    elif outside == "reduced_proof":
        frame = SimpleNamespace(delivery_owner=frame, adjustments=frame.adjustments, framing_output_limit=1200)
        object.__setattr__(settings, "_proof_endpoint_directory", tmp_path)
    elif outside == "non_raw":
        frame.metadata.clear()
    elif outside == "exposure":
        frame.adjustments.hdr.exposure = .25
    elif outside == "clean_grain":
        frame.denoise.enabled = True
    elif outside == "raw_lens":
        frame.raw_import_settings.lens.mode = "off"
    elif outside == "repair":
        frame.repairs.append(object())
    elif outside == "local":
        frame.local_adjustments.append(object())
    elif outside == "framing":
        frame.framing.enabled = True
    elif outside == "reference_white":
        frame.hdr_reference_white_nits = 100
    elif outside == "watermark":
        settings.watermark.mode = "text"
    elif outside == "resize":
        settings.output_finishing = OutputFinishingSettings(resize_mode="long_edge", long_edge=6)
    elif outside == "quality":
        settings.quality = 99
    elif outside == "precision":
        settings.jpegxl_precision = "uint12"
    elif outside == "highlight_check_off":
        settings.guarantee_hdr_peak = False
    elif outside == "other_format":
        settings.format = "sdr_jpegxl"
    assert not _neo_jxl_strips(frame, settings, frame.adjustments)


def test_neo_strips_and_gpu_pair_never_reuse_each_others_pixels(tmp_path, monkeypatch):
    from hdr_finisher.exporters import _render_export_branch
    from hdr_finisher.models import PreviewKind

    app = _broker(tmp_path, monkeypatch)
    frame, settings = _neo_batch(monkeypatch)

    def render(recipe):
        return _render_export_branch(frame, recipe, PreviewKind.HDR, frame.adjustments)

    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        with monkeypatch.context() as forced:
            forced.setenv(delivery.FORCE_CPU_ENV, "1")
            reference = render(settings)
            assert frame._delivery_record == delivery.renderer_record()

        def check_automatic_cpu():
            np.testing.assert_array_equal(render(settings), reference)
            assert settings._last_cpu_strips
            assert frame._delivery_record == {"renderer": "cpu", "fallback_reason": gpu_delivery.NEO_STRIPS_REASON}
            assert client.get("/api/delivery/gpu/next").json() is None

        check_automatic_cpu()
        pending = worker.submit(render, ExportSettings(format="jpeg_ultrahdr"))
        deadline = time.monotonic() + 5
        while (job := client.get("/api/delivery/gpu/next").json()) is None:
            assert not pending.done() and time.monotonic() < deadline
            time.sleep(.01)
        url = f"/api/delivery/gpu/{job['id']}"
        for lane in ("hdr", "sdr"):
            body = np.full((4, 6, 4), .3, dtype="<f4").tobytes()
            assert client.post(f"{url}/pixels/{lane}", content=body).status_code == 204
        assert client.post(f"{url}/complete", json={}).status_code == 200
        np.testing.assert_allclose(pending.result(timeout=5), .3)
        assert frame._delivery_record == {"renderer": "gpu", "fallback_reason": None}
        check_automatic_cpu()


def test_full_size_proof_and_export_share_one_delivery_decision(tmp_path, monkeypatch):
    # Proof states the native size and passes only enabled locals; export
    # leaves both to be derived. The same render must be decided once.
    monkeypatch.setattr(delivery, "PREFERENCES_PATH", tmp_path / "policy.json")
    monkeypatch.setenv(delivery.FORCE_CPU_ENV, "1")
    decisions=[]
    original=delivery.renderer_record
    monkeypatch.setattr(delivery, "renderer_record", lambda: decisions.append(1) or original())
    adjustments=AdjustmentState()
    adjustments.shared.local_adjustments_enabled=False
    export=SimpleNamespace(image=np.zeros((4,6,3), dtype=np.float32), local_adjustments=["disabled local"],
        denoise=DenoiseDocumentSettings())
    settings=ExportSettings()
    assert gpu_delivery.render_pair(export, settings, adjustments) is None
    proof=SimpleNamespace(**vars(export)); proof.delivery_owner=export
    proof.local_adjustments=adjustments.enabled_locals(export.local_adjustments)
    proof.framing_source_size=(6,4); proof.framing_output_limit=None
    assert gpu_delivery.render_pair(proof, settings, adjustments) is None
    assert len(decisions)==1
    # A reduced Proof of the same source is a different render.
    reduced=SimpleNamespace(**vars(proof)); reduced.image=np.zeros((2,3,3), dtype=np.float32)
    gpu_delivery.render_pair(reduced, settings, adjustments)
    assert len(decisions)==2
    # So is a different native size for the same pixels.
    proof.framing_source_size=(12,8)
    gpu_delivery.render_pair(proof, settings, adjustments)
    assert len(decisions)==3


@pytest.mark.parametrize("visits", [
    ("proof", "export", "export"), ("export", "proof", "export"), ("export", "export"), ("proof", "proof"),
])
@pytest.mark.parametrize("preempted", [False, True], ids=["memory-refusal", "preempted-twice"])
def test_temporary_gpu_fallback_is_shared_by_matching_proof_and_export_then_retried(
        tmp_path, monkeypatch, visits, preempted):
    import json
    from hdr_finisher.exporters import _render_delivery_files

    app = _broker(tmp_path, monkeypatch)
    export = _frame()
    proof = SimpleNamespace(**vars(export), delivery_owner=export, framing_source_size=(6, 4))
    attempts = []
    renderers = []
    refused_attempts = 2 if preempted else 1

    def reply(directory, *_):
        attempts.append(directory.name)
        if len(attempts) <= refused_attempts:
            if preempted:
                return {"error": "A higher-priority delivery needs the GPU."}
            return {"error": "Not enough app memory right now.", "memory_refused": True}
        job = json.loads((directory / "request.json").read_text(encoding="utf-8"))
        with gpu_delivery.DeliveryMemory() as memory:
            for lane in job["lanes"]:
                memory.attach(job["memory"][lane])[...] = .25
        return {}

    def render(frame, settings, kind, adjustments, **_):
        pair = gpu_delivery.render_pair(frame, settings, adjustments)
        renderers.append(frame._delivery_record["renderer"])
        return frame.image if pair is None else pair[kind.value]

    monkeypatch.setattr(gpu_delivery, "_wait_for_result", reply)
    with TestClient(app) as client:
        client.get("/api/delivery/gpu/permit")
        for index, role in enumerate(visits):
            frame = proof if role == "proof" else export
            directory = tmp_path / f"{index}-{role}"
            directory.mkdir()
            outputs = _render_delivery_files(frame, ExportSettings(), frame.adjustments, directory, render=render)
            for output in outputs:
                with output.map("r") as pixels:
                    expected = np.full_like(frame.image, .25) if index == len(visits) - 1 else frame.image
                    np.testing.assert_array_equal(pixels, expected)
    assert renderers == ["cpu"] * (2 * (len(visits) - 1)) + ["gpu", "gpu"]
    assert len(attempts) == refused_attempts + 1
    assert len(set(attempts[:refused_attempts])) == 1
    assert attempts[-1] != attempts[0]


def test_foreground_residency_is_shared_and_pause_is_priority(tmp_path, monkeypatch):
    monkeypatch.setattr(gpu_delivery, "_clients", {})
    monkeypatch.setenv(gpu_delivery.ROOT_ENV, "")
    app=FastAPI();app.include_router(gpu_delivery.create_gpu_delivery_router())
    with TestClient(app) as client:
        client.post("/api/delivery/gpu/activity",json={"id":"library", "bytes":20,"budget":1000,"active":False})
        value=client.post("/api/delivery/gpu/activity",json={"id":"grade", "bytes":30,"budget":1000,"active":True}).json()
        assert value["budget"]==980
        permit=client.get("/api/delivery/gpu/permit").json()
        assert permit["budget"]==950 and permit["preempt"] and not permit["ready"]
        client.post("/api/delivery/gpu/activity",json={"id":"grade", "bytes":30,"budget":1000,"active":False})
        assert client.get("/api/delivery/gpu/permit").json()["ready"]


def test_visible_picture_preempts_export_and_cancelled_requests_are_skipped(monkeypatch):
    import json
    from pathlib import Path
    monkeypatch.setattr(gpu_delivery, "_clients", {})
    monkeypatch.setenv(gpu_delivery.ROOT_ENV, "")
    app = FastAPI(); app.include_router(gpu_delivery.create_gpu_delivery_router())
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        frame = SimpleNamespace(image=np.full((4,6,3), .18, dtype=np.float32),
            local_adjustments=[], adjustments=AdjustmentState(), denoise=DenoiseDocumentSettings())
        pending = worker.submit(gpu_delivery.render_pair, frame, ExportSettings(), frame.adjustments)
        deadline = time.monotonic()+5
        while True:
            job = client.get("/api/delivery/gpu/next").json()
            if job is not None: break
            assert time.monotonic()<deadline
            time.sleep(.01)
        root = Path(gpu_delivery.os.environ[gpu_delivery.ROOT_ENV])
        visible = root / "delivery-visible"; visible.mkdir()
        (visible / "request.json").write_text(json.dumps({"priority":15,"created":0}))
        permit = client.get("/api/delivery/gpu/permit", params={"identity":job["id"]}).json()
        assert permit["preempt"] and "higher-priority" in permit["reason"]
        (visible / "cancelled").touch()
        assert not client.get("/api/delivery/gpu/permit", params={"identity":job["id"]}).json()["preempt"]
        client.post(f"/api/delivery/gpu/{job['id']}/complete", json={"error":"Released for visible picture."})
        assert pending.result(timeout=5) is None
        assert frame._delivery_record["fallback_reason"] == "Released for visible picture."
        assert client.get("/api/delivery/gpu/next").json() is None


def test_delivery_does_not_hold_the_blanket_library_pause(monkeypatch):
    from contextlib import contextmanager
    from hdr_finisher import main
    pauses=[]
    @contextmanager
    def busy(owner, *, grade=False):
        pauses.append((owner, grade))
        yield
    monkeypatch.setattr(main, "library_worker", SimpleNamespace(busy=busy))
    monkeypatch.setattr(main, "desktop_authoring_secret", "")
    app=FastAPI()
    app.add_middleware(main.DesktopRequestBoundary)
    @app.post("/api/session/{identity}/{operation:path}")
    def operation(identity, operation): return {}
    @app.post("/api/library/grade/{identity}")
    def settings(identity): return {}
    with TestClient(app) as client:
        assert client.post("/api/session/photo/export").status_code==200
        assert client.post("/api/session/photo/proof/artifact").status_code==200
        assert client.post("/api/session/live-library-picture/denoise-model").status_code==200
        assert client.post("/api/session/live-library-picture/local-masks").status_code==200
        assert client.post("/api/library/grade/photo", json={"action":"check"}).status_code==200
        assert client.post("/api/library/grade/photo", json={"action":"save"}).status_code==200
        assert pauses==[]
        assert client.post("/api/session/photo/adjustments").status_code==200
        assert pauses==[("POST /api/session/photo/adjustments", True)]


def _broker(tmp_path, monkeypatch):
    monkeypatch.setattr(delivery, "PREFERENCES_PATH", tmp_path / "policy.json")
    monkeypatch.delenv(delivery.FORCE_CPU_ENV, raising=False)
    monkeypatch.setattr(gpu_delivery, "_clients", {})
    monkeypatch.setenv(gpu_delivery.ROOT_ENV, "")
    app = FastAPI(); app.include_router(gpu_delivery.create_gpu_delivery_router())
    return app


def _frame(priority=20):
    return SimpleNamespace(image=np.full((4,6,3), .18, dtype=np.float32), local_adjustments=[],
        adjustments=AdjustmentState(), denoise=DenoiseDocumentSettings(), delivery_priority=priority)


@pytest.mark.parametrize("format,method,size,amount,dimensions,expected", [
    ("sdr_jpeg", "clean_grain", "large", .75, (3464, 5202), True),
    ("sdr_jpeg", "clean_grain", "large", .75, (3465, 5202), False),
    ("sdr_jpeg", "clean_grain", "large", 0, (3464, 5202), False),
    ("sdr_jpeg", "clean_grain", "small", .75, (3464, 5202), False),
    ("sdr_jpeg", "clean_grain", "small", .75, (3464, 5202), False),
    ("jpeg_ultrahdr", "clean_grain", "large", .75, (3464, 5202), False),
])
def test_streamed_delivery_default_selection(monkeypatch, format, method, size, amount, dimensions, expected):
    monkeypatch.delenv(gpu_delivery.STREAMED_TRIAL_ENV, raising=False)
    frame = _frame()
    frame.image = np.broadcast_to(np.float32(.18), (*dimensions, 3))
    frame.denoise = DenoiseDocumentSettings(**{"enabled": True,
        "controls": {"method": method, "splotch_size": size, "amount": amount}})
    settings = ExportSettings(format=format)
    assert gpu_delivery.streamed_delivery_enabled(frame, settings, frame.adjustments) is expected


@pytest.mark.parametrize("ram,dimensions,active_lane,expected", [
    (8, (5202, 3464), None, True),
    (8, (3464, 5202), None, True),
    (8, (3465, 5202), None, False),
    (8, (3464, 5202), "hdr", False),
    (8, (3464, 5202), "sdr", False),
    (16, (3464, 5202), None, False),
])
def test_denoise_off_ultrahdr_streams_on_the_minimum_unified_host(
    monkeypatch, ram, dimensions, active_lane, expected,
):
    monkeypatch.delenv(gpu_delivery.STREAMED_TRIAL_ENV, raising=False)
    monkeypatch.setattr(app_memory, "unified_memory", lambda: True)
    monkeypatch.setattr(app_memory, "machine_memory", lambda: ram * 1024**3)
    frame = _frame()
    frame.image = np.broadcast_to(np.float32(.18), (*dimensions, 3))
    if active_lane:
        frame.denoise.enabled = True
    assert gpu_delivery.streamed_delivery_enabled(
        frame, ExportSettings(format="jpeg_ultrahdr"), frame.adjustments,
    ) is expected


def test_normal_launch_ignores_experimental_delivery_overrides(monkeypatch):
    monkeypatch.delenv("HDR_FINISHER_TEST_MODE", raising=False)
    monkeypatch.setenv(gpu_delivery.GRAIN_TRIAL_ENV, "1")
    monkeypatch.setenv(gpu_delivery.STREAMED_TRIAL_ENV, "1")
    frame = _frame()
    frame.denoise.enabled = True
    frame.denoise.controls.method = "clean_grain"
    settings = ExportSettings(format="jpeg_ultrahdr")
    assert not gpu_delivery.grain_delivery_enabled(frame)
    assert not gpu_delivery.streamed_delivery_enabled(frame, settings, frame.adjustments)
    monkeypatch.setenv("HDR_FINISHER_TEST_MODE", "1")
    assert gpu_delivery.grain_delivery_enabled(frame)
    assert gpu_delivery.streamed_delivery_enabled(frame, settings, frame.adjustments)


def test_opt_in_native_clean_grain_gain_map_uses_bounded_transfer(monkeypatch):
    monkeypatch.setenv("HDR_FINISHER_TEST_MODE", "1")
    monkeypatch.delenv(gpu_delivery.STREAMED_TRIAL_ENV, raising=False)
    monkeypatch.setenv(gpu_delivery.GRAIN_TRIAL_ENV, "1")
    monkeypatch.setattr(app_memory, "unified_memory", lambda: True)
    monkeypatch.setattr(app_memory, "machine_memory", lambda: app_memory.NEO_RAM)
    frame = _frame()
    frame.image = np.broadcast_to(np.float32(.18), (3464, 5202, 3))
    frame.denoise = DenoiseDocumentSettings(**{"enabled": True, "controls": {"method": "clean_grain"}})
    settings = ExportSettings(format="jpeg_ultrahdr")
    assert gpu_delivery.streamed_delivery_enabled(frame, settings, frame.adjustments)
    monkeypatch.delenv(gpu_delivery.GRAIN_TRIAL_ENV)
    assert not gpu_delivery.streamed_delivery_enabled(frame, settings, frame.adjustments)
    monkeypatch.setenv(gpu_delivery.GRAIN_TRIAL_ENV, "1")
    frame.denoise.controls.method = "standard"
    assert not gpu_delivery.streamed_delivery_enabled(frame, settings, frame.adjustments)


@pytest.mark.parametrize("same_process", [True, False])
@pytest.mark.parametrize("format,lanes", [("jpeg_ultrahdr", ("hdr", "sdr")), ("sdr_jpeg", ("sdr",))])
def test_streamed_delivery_returns_encoder_rgb_without_shared_arrays(tmp_path, monkeypatch, same_process, format, lanes):
    from hdr_finisher import config, exporters
    from hdr_finisher.hdr_ceiling import channel_nits, delivery_ceiling_nits

    app = _broker(tmp_path, monkeypatch)
    monkeypatch.setattr(config, "APP_DATA_DIR", tmp_path)
    monkeypatch.delenv(gpu_delivery.STREAMED_TRIAL_ENV, raising=False)
    monkeypatch.setattr(app_memory, "unified_memory", lambda: True)
    monkeypatch.setattr(app_memory, "machine_memory", lambda: app_memory.NEO_RAM)
    monkeypatch.setenv("HDR_FINISHER_DESKTOP_SECRET", "delivery-test-secret")
    if not same_process:
        monkeypatch.setattr(gpu_delivery, "_router_pid", None)
    monkeypatch.setattr(app_memory, "snapshot", lambda: {"totalBytes": 0, "reservedBytes": 0})
    reservations = []
    def admit(identity, size, *, release=False, refresh=False, minimum=None):
        if not release:
            reservations.append((identity, size))
        return {"granted": True, "grantedBytes": size}
    monkeypatch.setattr(app_memory, "admit", admit)
    monkeypatch.setattr(gpu_delivery.DeliveryMemory, "allocate", lambda *args: pytest.fail("Allocated shared pixels"))
    frame = _frame()
    if format == "sdr_jpeg":
        frame.denoise = DenoiseDocumentSettings(**{"enabled": True,
            "controls": {"method": "clean_grain", "splotch_size": "large"}})
    input_pixels = np.arange(96, dtype="<f4").reshape(4, 6, 4) / 100
    hdr_pixels = input_pixels.copy()
    hdr_pixels[0, 0, :3] = 12
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        pending = worker.submit(gpu_delivery.render_pair, frame, ExportSettings(format=format), frame.adjustments)
        deadline = time.monotonic() + 5
        while (job := client.get("/api/delivery/gpu/next").json()) is None:
            assert time.monotonic() < deadline and not pending.done()
            time.sleep(.01)
        assert job["lanes"] == list(lanes)
        assert job["gpu_budget_cap"] is None, "an unreported allowance is not a fixed limit"
        assert {"file_sources", "memory"}.isdisjoint(job)
        assert (gpu_delivery.session(job["id"]).image is frame.image) == same_process
        np.testing.assert_array_equal(gpu_delivery.session(job["id"]).image, frame.image)
        file_upload = format == "jpeg_ultrahdr"
        assert job["row_file_upload"] == file_upload
        assert client.post(f"/api/delivery/gpu/{job['id']}/reserve",
                           json={"bytes": job["budget"]}).status_code == 200
        assert reservations == [(job["id"], job["budget"] + gpu_delivery.STREAMED_HOST_BYTES
                                 + (4 * 6 * 16 * len(lanes) if file_upload else 0))]
        for lane in lanes:
            pixels = hdr_pixels if lane == "hdr" else input_pixels
            if file_upload:
                path = f"/api/delivery/gpu/{job['id']}/pixels/{lane}"
                def upload(row, strip):
                    return client.post(path, params={"row": row, "rows": len(strip)}, content=strip.tobytes())
                assert upload(2, pixels[2:]).status_code == 400
                assert client.post(path, params={"row": 0, "rows": 2}, content=b"short").status_code == 400
                for row in (0, 2):
                    assert upload(row, pixels[row:row + 2]).status_code == 204
                continue
            path = f"/api/delivery/gpu/{job['id']}/rows/{lane}"
            headers = {"x-hdr-finisher-token": "delivery-test-secret"}
            with pytest.raises(WebSocketDisconnect), client.websocket_connect(path):
                pytest.fail("Accepted an unauthenticated stream")
            with pytest.raises(WebSocketDisconnect), client.websocket_connect(path,
                    headers={**headers, "origin": "http://outside.invalid"}):
                pytest.fail("Accepted a cross-origin stream")
            with client.websocket_connect(path, headers=headers) as socket:
                socket.send_bytes((2).to_bytes(4, "little") + pixels[2:].tobytes())
                assert socket.receive() == {"type": "websocket.close", "code": 1008, "reason": ""}
            with client.websocket_connect(path, headers=headers) as socket:
                for row in (0, 2):
                    socket.send_bytes(row.to_bytes(4, "little") + pixels[row:row + 2].tobytes())
                    assert socket.receive_text() == ""
        client.post(f"/api/delivery/gpu/{job['id']}/complete", json={})
        pair = pending.result(timeout=5)
        assert set(pair) == set(lanes)
        for lane in lanes:
            assert isinstance(pair[lane], np.memmap)
            assert not pair[lane].flags.writeable
            if lane == "hdr":
                peak = float(channel_nits(pair[lane]).max())
                ceiling = delivery_ceiling_nits(frame.adjustments)
                assert ceiling - .01 < peak <= ceiling
                np.testing.assert_array_equal(pair[lane].reshape(-1, 3)[1:], input_pixels[..., :3].reshape(-1, 3)[1:])
            else:
                np.testing.assert_array_equal(pair[lane], input_pixels[..., :3])
        if file_upload:
            duplicate = tmp_path / "second-sdr-copy.rgb"
            encoder_frame = exporters._render_branch_to_file(duplicate, lambda _: pair["sdr"])
            assert not duplicate.exists()
            frame._delivery_cache = None
            del pair, pending
            output = encoder_frame.path
            with encoder_frame.map("r") as mapped:
                np.testing.assert_array_equal(mapped, input_pixels[..., :3])
            del encoder_frame
            assert not output.exists()


@pytest.mark.parametrize("transformed", [False, True])
def test_deep_clean_streams_larger_ordered_bands_to_encoder(tmp_path, monkeypatch, transformed):
    from hdr_finisher import config, denoise_high_iso

    app = _broker(tmp_path, monkeypatch)
    monkeypatch.setattr(config, "APP_DATA_DIR", tmp_path)
    monkeypatch.setattr(denoise_high_iso, "write_delivery_source", lambda owner, path, cancelled: path.touch())
    monkeypatch.setattr(app_memory, "snapshot", lambda: {"totalBytes": 0, "reservedBytes": 0})
    monkeypatch.setattr(app_memory, "admit", lambda key, size, **kwargs: {"granted": True, "grantedBytes": size})
    frame = _frame()
    if transformed:
        frame.adjustments.shared.geometry.rotation = 90
        frame.adjustments.shared.geometry.crop.width = .75
    frame.image = np.full((8, 60, 3) if transformed else (60, 6, 3), .18, np.float32)
    frame.render_cache = SimpleNamespace(source_identity=None, source_epoch=0)
    frame.source_path = None
    frame.source_decode = None
    frame.metadata = {}
    from hdr_finisher.models import RawImportSettings
    frame.raw_import_settings = RawImportSettings()
    frame.denoise.enabled = True
    frame.denoise.controls.method = "high_iso"
    expected = (np.arange(60*6*3, dtype=np.float32).reshape(60, 6, 3) % 64)/64

    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        pending = worker.submit(gpu_delivery.render_pair, frame, ExportSettings(format="sdr_png"), frame.adjustments)
        deadline = time.monotonic() + 5
        while (job := client.get("/api/delivery/gpu/next").json()) is None:
            assert time.monotonic() < deadline and not pending.done()
            time.sleep(.01)
        url = f"/api/delivery/gpu/{job['id']}"
        assert (job["width"], job["height"]) == frame.image.shape[1::-1]
        assert job["native"] == job["output"] == [6, 60]
        with client.websocket_connect(f"{url}/rows/sdr") as socket:
            for top, bottom in ((0, 48), (48, 60)):
                socket.send_bytes(top.to_bytes(4, "little") + expected[top:bottom].tobytes())
                assert socket.receive_text() == ""
        assert client.post(f"{url}/complete", json={}).status_code == 200
        np.testing.assert_array_equal(pending.result(timeout=5)["sdr"], expected)


@pytest.mark.skipif(os.name != "nt", reason="Windows result-file sharing")
@pytest.mark.parametrize("outcome", ["released", "locked", "cancelled"])
def test_delivery_result_briefly_locked_after_publication(tmp_path, monkeypatch, outcome):
    from pathlib import Path

    result = tmp_path / "result.json"
    result.write_text('{"error":"bad pixels","invalid_delivery":true}', encoding="utf-8")
    read = Path.read_text
    attempts = 0

    def locked(path, *args, **kwargs):
        nonlocal attempts
        if path == result:
            attempts += 1
            if attempts == 1 or outcome == "locked":
                raise PermissionError("result still locked")
        return read(path, *args, **kwargs)

    monkeypatch.setattr(Path, "read_text", locked)
    frame = SimpleNamespace(delivery_cancelled=lambda: outcome == "cancelled" and attempts > 0)
    if outcome == "released":
        assert gpu_delivery._wait_for_result(tmp_path, tmp_path, frame) == {
            "error": "bad pixels", "invalid_delivery": True,
        }
    else:
        with pytest.raises(PermissionError if outcome == "locked" else gpu_delivery.CancelledError):
            gpu_delivery._wait_for_result(tmp_path, tmp_path, frame)
    assert attempts == (1 if outcome == "cancelled" else 2)


@pytest.mark.parametrize("transport,lane,bad_value,capped", [
    ("shared", "hdr", 1e38, False),
    ("shared", "sdr", 1.01, False),
    ("rgb", "hdr", .91, True),
    ("rgb", "sdr", np.nan, False),
    ("http", "hdr", .91, True),
    ("http", "sdr", np.nan, False),
    ("websocket", "hdr", -1e-6, False),
    ("websocket", "sdr", 1.01, False),
])
def test_invalid_delivery_discards_both_lanes_and_only_this_job(
    tmp_path, monkeypatch, capsys, transport, lane, bad_value, capped,
):
    import json

    app = _broker(tmp_path, monkeypatch)
    frame = _frame()
    if capped:
        frame.adjustments.hdr.highlight_section_enabled = True
    if transport == "websocket":
        frame.denoise = DenoiseDocumentSettings(**{"enabled": True, "controls": {"method": "clean_grain"}})
    streamed = transport in {"http", "websocket"}
    rgb_rows = transport == "rgb"
    if rgb_rows:
        monkeypatch.setattr(app_memory, "unified_memory", lambda: True)
        monkeypatch.setattr(app_memory, "machine_memory", lambda: app_memory.NEO_RAM)
        monkeypatch.setattr(gpu_delivery, "GAIN_MAP_ROW_PIXELS", 24)
    monkeypatch.setattr(gpu_delivery, "streamed_delivery_enabled", lambda *args: streamed)
    monkeypatch.setattr(app_memory, "snapshot", lambda: {"totalBytes": 0, "reservedBytes": 0})
    monkeypatch.setattr(app_memory, "admit", lambda *a, **k: {"granted": True, "grantedBytes": 1 << 30})

    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        identities = set()
        for corrupt in (True, False):
            settings = ExportSettings(format="jpeg_ultrahdr")
            pending = worker.submit(gpu_delivery.render_pair, frame, settings, frame.adjustments)
            deadline = time.monotonic() + 5
            while (job := client.get("/api/delivery/gpu/next").json()) is None:
                assert time.monotonic() < deadline and not pending.done()
                time.sleep(.01)
            assert job["id"] not in identities
            identities.add(job["id"])
            endpoint = f"/api/delivery/gpu/{job['id']}"
            assert job["row_file_upload"] == (transport == "http")
            clean = np.full((4, 6, 4), .18, dtype="<f4")
            if rgb_rows:
                clean[..., :3] = np.linspace(.05, .18, 4 * 6 * 3, dtype=np.float32).reshape(4, 6, 3)
            clean[..., 3] = np.nan  # The encoder only consumes the RGB channels.
            for name in job["lanes"]:
                invalid = corrupt and name == lane
                pixels = clean.copy()
                if invalid:
                    pixels[3, 2, 0] = bad_value
                    pixels[3, 3, 0] = bad_value
                if transport == "shared":
                    assert client.post(f"{endpoint}/pixels/{name}", content=pixels.tobytes()).status_code == 204
                    continue

                if rgb_rows:
                    assert job["rgb_rows"]
                    url = f"{endpoint}/pixels/{name}"
                    # Refuse a fourth channel, truncation and out-of-order strips.
                    for row, body in ((0, pixels[:2]), (0, pixels[:1, :, :3]), (2, pixels[:2, :, :3])):
                        assert client.post(url, params={"row": row, "rows": 2}, content=body.tobytes()).status_code == 400
                    for row in (0, 2):
                        body = pixels[row:row+2, :, :3].tobytes()
                        assert client.post(url, params={"row": row, "rows": 2}, content=body).status_code == 204
                    continue
                if transport == "http":
                    for row in (0, 2):
                        resp = client.post(f"{endpoint}/pixels/{name}", params={"row": row, "rows": 2},
                                           content=pixels[row:row+2].tobytes())
                        assert resp.status_code == (400 if invalid and row == 2 else 204)
                    if invalid:
                        assert client.post(f"{endpoint}/pixels/{name}", params={"row": 2, "rows": 2},
                                           content=clean[2:].tobytes()).status_code == 400
                else:
                    with client.websocket_connect(f"{endpoint}/rows/{name}") as socket:
                        for row in (0, 2):
                            socket.send_bytes(row.to_bytes(4, "little") + pixels[row:row+2].tobytes())
                            if invalid and row == 2:
                                assert socket.receive()["code"] == 1008
                            else:
                                assert socket.receive_text() == ""
                    if invalid:
                        with pytest.raises(WebSocketDisconnect), client.websocket_connect(f"{endpoint}/rows/{name}"):
                            pytest.fail("Reopened a lane rejected for bad pixels")
                if invalid:
                    break
            # A scheduler message must not retry a frame already rejected by
            # the streamed validator, even if it races with the worker error.
            reply = {"error": "A higher-priority delivery needs the GPU."} if corrupt and streamed else {}
            assert client.post(f"{endpoint}/complete", json=reply).status_code == 200
            pair = pending.result(timeout=5)
            if corrupt:
                assert pair is None
                assert frame._delivery_record["renderer"] == "cpu"
                assert frame._delivery_record["fallback_reason"] == f"GPU delivery returned invalid {lane.upper()} pixels."
                assert gpu_delivery.render_pair(frame, settings, frame.adjustments) is None
                assert client.get("/api/delivery/gpu/next").json() is None
            else:
                assert set(pair) == {"hdr", "sdr"}
                for image in pair.values():
                    np.testing.assert_array_equal(image, clean[..., :3])
                frame._delivery_cache = None
                del image, pair, pending

    events = [json.loads(line) for line in capsys.readouterr().err.splitlines() if line.startswith("{")]
    rejected, = [event for event in events if event.get("event") == "gpu_delivery_rejected"]
    assert (rejected["lane"], rejected["count"], rejected["first_xy"]) == (lane, 2, [2, 3])
    assert rejected["max_value"] >= .18 - 1e-7
    if capped:
        assert rejected["max_nits"] > 1000
    assert not any(event.get("event") == "delivery_retry" for event in events)


@pytest.mark.parametrize("white", [100, 203])
def test_gpu_ceiling_uses_exact_bt2020_peak_and_keeps_compliant_bytes(white):
    from hdr_finisher.adjustments import _enforce_exact_hdr_output_target, hdr_output_peak_nits
    from hdr_finisher.color import acescg_to_linear_bt2020
    from hdr_finisher.color_context import scene_linear_to_nits

    # The channel-wise reduction must give the same float32 nits as the
    # previous short-axis reduction, including signed wide-gamut colors.
    samples = np.random.default_rng(51).uniform(-4, 4, (135, 61, 3)).astype(np.float32)
    samples[0, 0] = [-0.0, 0.0, -0.0]
    legacy = scene_linear_to_nits(np.max(acescg_to_linear_bt2020(samples), axis=-1), white)
    np.testing.assert_array_equal(hdr_output_peak_nits(samples, white).view(np.uint32), legacy.view(np.uint32))

    job = {"id": "test", "white": white, "finishing": {"sharpening": "off"}}
    target = 1000
    image = np.array([[[2, .16, .078], [.15, 2.1, .09]]], dtype=np.float32)
    valid = _enforce_exact_hdr_output_target(image, target, white)
    assert float(hdr_output_peak_nits(valid, white).max()) <= target
    original = valid.tobytes()
    gpu_delivery._validate_delivery_rgb(valid, "hdr", job, ceiling=target)
    assert valid.tobytes() == original

    # A sub-millinit overshoot still fails. No encoder allowance at this gate.
    above = valid.copy()
    while float(hdr_output_peak_nits(above, white).max()) <= target:
        above = np.nextafter(above, np.float32(np.inf))
    assert float(hdr_output_peak_nits(above, white).max()) < target + .001
    with pytest.raises(gpu_delivery.InvalidDeliveryPixels):
        gpu_delivery._validate_delivery_rgb(above, "hdr", job, ceiling=target)


@pytest.mark.parametrize("lane,sharpening,valid,invalid", [
    ("sdr", "off", 1.0, np.nextafter(np.float32(1), np.float32(np.inf))),
    ("hdr", "off", np.float32(65504.0 ** 2), np.nextafter(np.float32(65504.0 ** 2), np.float32(np.inf))),
    ("hdr", "strong", 5e20, 6e20),
])
def test_gpu_finish_accepts_extreme_but_possible_pixels(lane, sharpening, valid, invalid):
    job = {"id": "test", "white": 203, "finishing": {"sharpening": sharpening}}
    image = np.full((131, 4, 3), valid, dtype=np.float32)
    original = image.tobytes()
    gpu_delivery._validate_delivery_rgb(image, lane, job)
    assert image.tobytes() == original
    image[-1, 2, 1] = invalid
    with pytest.raises(gpu_delivery.InvalidDeliveryPixels):
        gpu_delivery._validate_delivery_rgb(image, lane, job)


def test_streamed_reservation_rechecks_memory_after_job_sizing(tmp_path, monkeypatch):
    app = _broker(tmp_path, monkeypatch)
    monkeypatch.setattr(gpu_delivery, "streamed_delivery_enabled", lambda *args: True)
    monkeypatch.setattr(app_memory, "CEILING", 4_000_000_000)
    monkeypatch.setattr(app_memory, "_reservations", {})
    monkeypatch.setattr(app_memory, "_caches", {})
    monkeypatch.setattr(app_memory, "_waiting_until", 0)
    initial = [{"workingSetBytes": 3_000_000_000}]
    charged = 3_000_000_000
    monkeypatch.setattr(app_memory, "_sample", (time.monotonic(), initial))
    monkeypatch.setattr(app_memory, "process_tree", lambda root: [{"workingSetBytes": charged}])
    monkeypatch.setattr(app_memory, "system_pressure", lambda: "none")
    frame = _frame()
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        pending = worker.submit(gpu_delivery.render_pair, frame, ExportSettings(), frame.adjustments)
        deadline = time.monotonic() + 5
        while (job := client.get("/api/delivery/gpu/next").json()) is None:
            assert time.monotonic() < deadline and not pending.done()
            time.sleep(.01)
        path = f"/api/delivery/gpu/{job['id']}"
        # The last census is still fresh enough to be reused by telemetry.
        charged = 3_350_000_000
        assert app_memory.snapshot(cached_only=True)["totalBytes"] == 3_000_000_000
        try:
            assert client.post(f"{path}/reserve", json={"bytes": job["budget"]}).status_code == 507
            assert app_memory.snapshot(cached_only=True)["reservedBytes"] == 0
            elastic = client.post(f"{path}/reserve", json={"bytes": job["budget"], "minimum_bytes": 400_000_000})
            assert elastic.status_code == 200
            host = gpu_delivery.STREAMED_HOST_BYTES + 4 * 6 * 16 * len(job["lanes"])
            assert elastic.json()["bytes"] == app_memory.CEILING - charged - host
            assert app_memory.snapshot(cached_only=True)["totalBytes"] == charged
            assert app_memory.snapshot(cached_only=True)["reservedBytes"] == elastic.json()["bytes"] + host
            assert client.post(f"{path}/reserve", json={"bytes": job["budget"]}).status_code == 507
        finally:
            client.post(f"{path}/complete", json={"error": "Test finished."})
            assert pending.result(timeout=5) is None


def test_raw_reservation_yields_without_releasing_live_memory(tmp_path, monkeypatch):
    app = _broker(tmp_path, monkeypatch)
    with TestClient(app) as client:
        post = lambda name, **extra: client.post('/api/delivery/gpu/raw-budget/' + name,
            json={"bytes": 400, **extra}).json()
        client.post('/api/delivery/gpu/activity', json={"bytes":100,"budget":1000})
        assert post('first')["granted"]
        assert not post('second')["granted"]
        status = client.post('/api/delivery/gpu/activity', json={"active":True,"bytes":100,"budget":1000}).json()
        assert status == {"reserved":400,"budget":600}
        assert post('first')["preempt"]
        # The frontend releases only after all submitted work and buffers end.
        assert client.post('/api/delivery/gpu/activity', json={"bytes":100,"budget":1000}).json()["reserved"] == 400
        assert not post('first', release=True)["granted"]
        assert post('first')["granted"]  # Keeps its original place in the queue.
        client.delete('/api/delivery/gpu/raw-budget/first')
        assert post('second')["granted"]
        client.delete('/api/delivery/gpu/raw-budget/second')
        assert client.post('/api/delivery/gpu/raw-budget/large', json={"bytes":901}).json()["waiting"] == "memory"
        assert client.post('/api/delivery/gpu/activity', json={"bytes":100,"budget":1000}).json()["reserved"] == 0


@pytest.mark.skipif(os.name != "nt", reason="Windows private-commit admission")
@pytest.mark.parametrize("brokered", [False, True])
def test_edge_colour_waits_for_fresh_app_room_and_keeps_it_through_yield(tmp_path, monkeypatch, brokered):
    from hdr_finisher.library_scheduler import Job, scheduler

    app = _broker(tmp_path, monkeypatch)
    charged = app_memory.CEILING - 399
    readings = []

    def snapshot(*, refresh=False):
        readings.append(refresh)
        return {"totalBytes": charged, "caches": {"working": {"bytes": 0}}, "pressure": "none"}

    monkeypatch.setattr(app_memory, "snapshot", snapshot)
    job = Job(id="edge-admission", owner="test", path="photo.raw", kind="source",
              estimate=300, cls="now", sequence=1, asked=0, granted=1, gpu_bytes=400)
    if brokered:
        monkeypatch.setitem(scheduler.jobs, job.id, job)
    payload = {"bytes": 400, "edgeColour": True}
    if brokered:
        payload.update(grant=job.id, background=True)
    url = "/api/delivery/gpu/raw-budget/edge-admission"
    activity = "/api/delivery/gpu/activity"
    key = ("library-edge-colour", "edge-admission")
    with TestClient(app) as client:
        client.post(activity, json={"bytes": 0, "budget": 1000})
        try:
            assert client.post(url, json=payload).json()["waiting"] == "memory"
            assert key not in app_memory._reservations
            charged -= 1
            assert client.post(url, json=payload).json()["granted"]
            assert app_memory._reservations[key][0] == 400
            charged += 400  # This attempt's GPU commit has now appeared in the census.
            assert client.post(url, json=payload).json()["granted"]
            assert readings == [True, True]
            client.post(activity, json={"active": True, "bytes": 0, "budget": 1000})
            assert client.post(url, json=payload).json()["preempt"]
            assert app_memory._reservations[key][0] == 400
        finally:
            assert client.delete(url).status_code == 200
        assert key not in app_memory._reservations


def test_library_developments_share_memory_and_selected_draw_stays_first(tmp_path, monkeypatch):
    app = _broker(tmp_path, monkeypatch)
    with TestClient(app) as client:
        def post(name, size=400, priority=5, **extra):
            return client.post('/api/delivery/gpu/raw-budget/' + name,
                json={'bytes': size, 'background': True, 'concurrent': True, 'priority': priority, **extra}).json()
        client.post('/api/delivery/gpu/activity', json={'bytes':100,'budget':1000})
        assert post('ahead1')['granted']
        assert post('selected', priority=0)['granted']
        assert not post('ahead2')['granted']
        assert not post('ahead1')['preempt'], 'Spare capacity does not restart useful development'
        assert client.post('/api/delivery/gpu/activity', json={'bytes':100,'budget':1000}).json()['reserved'] == 800
        assert not post('draw', size=100, priority=0, concurrent=False)['granted']
        assert post('ahead1')['preempt'], 'Selected draw gets the next exclusive turn'
        client.delete('/api/delivery/gpu/raw-budget/ahead1')
        client.delete('/api/delivery/gpu/raw-budget/selected')
        assert post('draw', size=100, priority=0, concurrent=False)['granted']
        assert not post('ahead2')['granted'], 'A draw never overlaps development'
        client.delete('/api/delivery/gpu/raw-budget/draw')
        assert post('ahead2')['granted']
        assert not post('new-selected', size=600, priority=0)['granted']
        assert post('ahead2')['preempt'], 'Full memory yields to selected development'
        client.delete('/api/delivery/gpu/raw-budget/ahead2')
        assert post('new-selected', size=600, priority=0)['granted']
        client.post('/api/delivery/gpu/activity', json={'bytes':100,'budget':1000,'active':True})
        assert post('new-selected', size=600, priority=0)['preempt'], 'Grade still preempts Library'


def test_old_export_is_not_starved_by_new_raw_thumbnails(tmp_path, monkeypatch):
    app = _broker(tmp_path, monkeypatch)
    with TestClient(app) as client, gpu_delivery.DeliveryMemory() as memory:
        client.post('/api/delivery/gpu/activity', json={"bytes":0,"budget":1000})
        assert client.post('/api/delivery/gpu/raw-budget/raw',json={"bytes":400}).json()["granted"]
        root = gpu_delivery.Path(gpu_delivery.os.environ[gpu_delivery.ROOT_ENV])
        directory = root / 'delivery-export'; directory.mkdir()
        description, _ = memory.allocate((4,6,3), np.zeros((4,6,3), np.float32))
        gpu_delivery._atomic(directory / 'request.json', {"memory":{"source":description,"reference":None},
            "id":"export", "width":6,"height":4,"output":[6,4],"white":203,
            "adjustments":AdjustmentState().model_dump(mode='json'),"locals":[],
            "denoise":DenoiseDocumentSettings().model_dump(mode='json'),"finishing":{},
            "priority":20,"created":time.time()-60})
        assert client.get('/api/delivery/gpu/next').json() is None
        assert client.post('/api/delivery/gpu/raw-budget/raw',json={"bytes":400}).json()["preempt"]
        client.post('/api/delivery/gpu/raw-budget/raw',json={"bytes":400,"release":True})
        assert client.get('/api/delivery/gpu/next').json()["id"] == 'export'
        assert not client.post('/api/delivery/gpu/raw-budget/new',json={"bytes":400}).json()["granted"]


@pytest.mark.serial  # Preserve the 200 ms fake-render deadline without CPU contention.
def test_a_queued_job_waits_past_the_render_deadline_and_still_uses_the_gpu(tmp_path, monkeypatch):
    # Waiting behind other delivery work is not a GPU failure (Steve's batch
    # fell back to the CPU while visible Library pictures held the queue).
    app = _broker(tmp_path, monkeypatch)
    monkeypatch.setattr(gpu_delivery, "RENDER_IDLE_SECONDS", .2)
    frame = _frame()
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        pending = worker.submit(gpu_delivery.render_pair, frame, ExportSettings(), frame.adjustments)
        end = time.monotonic() + .6
        while time.monotonic() < end:
            client.get("/api/delivery/gpu/permit")
            time.sleep(.05)
        assert not pending.done()
        job = client.get("/api/delivery/gpu/next").json()
        for lane in ("hdr", "sdr"):
            client.post(f"/api/delivery/gpu/{job['id']}/pixels/{lane}", content=np.full((4,6,4), .18, dtype="<f4").tobytes())
        client.post(f"/api/delivery/gpu/{job['id']}/complete", json={})
        assert pending.result(timeout=5) is not None
        assert frame._delivery_record == {"renderer": "gpu", "fallback_reason": None}


@pytest.mark.serial  # Preserve the 200 ms fake-render deadline without CPU contention.
def test_a_claimed_job_past_the_render_deadline_falls_back(tmp_path, monkeypatch):
    app = _broker(tmp_path, monkeypatch)
    monkeypatch.setattr(gpu_delivery, "RENDER_IDLE_SECONDS", .2)
    frame = _frame()
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        pending = worker.submit(gpu_delivery.render_pair, frame, ExportSettings(), frame.adjustments)
        while client.get("/api/delivery/gpu/next").json() is None: time.sleep(.01)
        end = time.monotonic() + 3
        while not pending.done() and time.monotonic() < end:
            client.get("/api/delivery/gpu/permit"); time.sleep(.05)
        assert pending.result(timeout=1) is None
        assert frame._delivery_record["renderer"] == "cpu"


def test_waiting_export_gets_the_gpu_before_newer_visible_library_pictures(tmp_path, monkeypatch):
    app = _broker(tmp_path, monkeypatch)
    with TestClient(app) as client, gpu_delivery.DeliveryMemory() as memory:
        client.get("/api/delivery/gpu/permit")
        root = gpu_delivery.Path(gpu_delivery.os.environ[gpu_delivery.ROOT_ENV])
        now = time.time()
        for name, priority, created in (("delivery-export", 20, now - 60), ("delivery-library", 15, now)):
            directory = root / name; directory.mkdir()
            description, _ = memory.allocate((4,6,3), np.zeros((4,6,3), np.float32))
            gpu_delivery._atomic(directory / "request.json", {"memory": {"source": description, "reference": None}, "id": name, "width": 6, "height": 4, "output": [6, 4], "white": 203,
                "adjustments": AdjustmentState().model_dump(mode="json"), "locals": [], "denoise": DenoiseDocumentSettings().model_dump(mode="json"),
                "finishing": {}, "priority": priority, "created": created})
        assert client.get("/api/delivery/gpu/next").json()["id"] == "delivery-export"


def test_disconnected_row_body_cannot_complete_a_delivery(tmp_path, monkeypatch):
    app = _broker(tmp_path, monkeypatch)
    frame = _frame()
    settings = ExportSettings(format="avif_gain_map")
    settings.output_finishing = OutputFinishingSettings(resize_mode="long_edge", long_edge=3)
    row = np.full((1, 3, 4), .18, dtype="<f4").tobytes()

    async def with_interrupted_body(scope, receive, send):
        if (b"x-test-disconnect", b"1") not in scope.get("headers", ()):
            await app(scope, receive, send)
            return
        messages = iter([
            {"type": "http.request", "body": row[:16], "more_body": True},
            {"type": "http.disconnect"},
        ])

        async def receive_partial():
            return next(messages)

        await app(scope, receive_partial, send)

    with (
        TestClient(with_interrupted_body, raise_server_exceptions=False) as client,
        ThreadPoolExecutor(max_workers=1) as worker,
    ):
        client.get("/api/delivery/gpu/permit")
        pending = worker.submit(gpu_delivery.render_pair, frame, settings, frame.adjustments)
        deadline = time.monotonic() + 5
        while (job := client.get("/api/delivery/gpu/next").json()) is None:
            assert time.monotonic() < deadline and not pending.done()
            time.sleep(.01)
        delivery_url = f"/api/delivery/gpu/{job['id']}"
        try:
            assert client.post(f"{delivery_url}/pixels/hdr?row=0&rows=1", content=row).is_success
            aborted = client.post(f"{delivery_url}/pixels/hdr?row=1&rows=1",
                                  headers={"x-test-disconnect": "1"})
            assert aborted.status_code == 409
            assert client.post(f"{delivery_url}/pixels/sdr?row=0&rows=2", content=row * 2).is_success
        finally:
            assert client.post(f"{delivery_url}/complete", json={}).is_success
        assert pending.result(timeout=5) is None
        assert "incomplete lanes" in frame._delivery_record["fallback_reason"]
        assert client.get("/api/delivery/gpu/next").json() is None
        root = gpu_delivery.Path(os.environ[gpu_delivery.ROOT_ENV])
        assert not (root / job["id"]).exists()


@pytest.mark.skipif(os.name != "nt", reason="Windows open readers deny deletion of the request file")
def test_busy_completed_request_cannot_reenter_the_gpu_queue(tmp_path, monkeypatch):
    app = _broker(tmp_path, monkeypatch)
    frame = _frame()
    root = gpu_delivery.Path(os.environ[gpu_delivery.ROOT_ENV])
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        pending = worker.submit(gpu_delivery.render_pair, frame, ExportSettings(), frame.adjustments)
        deadline = time.monotonic() + 5
        while (job := client.get("/api/delivery/gpu/next").json()) is None:
            assert time.monotonic() < deadline and not pending.done()
            time.sleep(.01)
        directory = root / job["id"]
        with (directory / "request.json").open("rb"):
            for lane in job["lanes"]:
                data = np.full((4, 6, 4), .18, dtype="<f4")
                assert client.post(f"/api/delivery/gpu/{job['id']}/pixels/{lane}", content=data.tobytes()).is_success
            assert client.post(f"/api/delivery/gpu/{job['id']}/complete", json={}).is_success
            assert pending.result(timeout=5) is not None
            assert (directory / "request.json").exists()
            assert client.get("/api/delivery/gpu/next").json() is None
            assert client.get("/api/delivery/gpu/permit").json()["idle"]
            old = time.time() - 3600
            os.utime(directory / "result.json", (old, old))
            assert client.get("/api/delivery/gpu/next").json() is None
        assert client.get("/api/delivery/gpu/next").json() is None
        assert not directory.exists()


def test_finished_and_stale_spools_are_removed(tmp_path, monkeypatch):
    app = _broker(tmp_path, monkeypatch)
    import os
    with TestClient(app) as client:
        client.get("/api/delivery/gpu/permit")
        root = gpu_delivery.Path(gpu_delivery.os.environ[gpu_delivery.ROOT_ENV])
        old = time.time() - 3600
        finished = root / "delivery-finished"; finished.mkdir()
        (finished / "result.json").write_text("{}"); (finished / "hdr.bin").write_bytes(b"x" * 16)
        os.utime(finished / "result.json", (old, old))
        fresh = root / "delivery-fresh"; fresh.mkdir(); (fresh / "result.json").write_text("{}")
        client.get("/api/delivery/gpu/permit")
        assert not finished.exists() and fresh.exists()
    stale = root.parent / "hdr-gpu-delivery-stale-test"; stale.mkdir(exist_ok=True)
    (stale / "heartbeat").touch(); os.utime(stale / "heartbeat", (old, old))
    _broker(tmp_path, monkeypatch)
    assert not stale.exists()


def test_a_preempted_job_returns_to_the_queue_instead_of_falling_back(tmp_path, monkeypatch):
    # Steve's batch photos were rendered on the CPU whenever a visible Library
    # picture arrived; giving the GPU up is not a GPU failure.
    app = _broker(tmp_path, monkeypatch)
    frame = _frame()
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        pending = worker.submit(gpu_delivery.render_pair, frame, ExportSettings(), frame.adjustments)
        while (job := client.get("/api/delivery/gpu/next").json()) is None: time.sleep(.01)
        client.post(f"/api/delivery/gpu/{job['id']}/complete", json={"error": "A higher-priority delivery needs the GPU."})
        deadline = time.monotonic() + 5
        while (again := client.get("/api/delivery/gpu/next").json()) is None:
            assert time.monotonic() < deadline and not pending.done()
            client.get("/api/delivery/gpu/permit"); time.sleep(.01)
        assert again["id"] == job["id"]
        for lane in ("hdr", "sdr"):
            client.post(f"/api/delivery/gpu/{again['id']}/pixels/{lane}", content=np.full((4,6,4), .18, dtype="<f4").tobytes())
        client.post(f"/api/delivery/gpu/{again['id']}/complete", json={})
        assert pending.result(timeout=5) is not None
        assert frame._delivery_record == {"renderer": "gpu", "fallback_reason": None}


@pytest.mark.parametrize("timing", ["before_attach", "after_attach", "live_error"])
def test_shared_upload_rejects_retired_jobs_only(tmp_path, monkeypatch, timing):
    from concurrent.futures import CancelledError
    from threading import Event

    app = _broker(tmp_path, monkeypatch)
    frame = _frame()
    cancel = Event()
    frame.delivery_cancelled = cancel.is_set
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        pending = worker.submit(gpu_delivery.render_pair, frame, ExportSettings(), frame.adjustments)
        try:
            deadline = time.monotonic() + 5
            while (job := client.get("/api/delivery/gpu/next").json()) is None:
                assert time.monotonic() < deadline
                time.sleep(.01)
            attach = gpu_delivery.DeliveryMemory.attach

            def racing_attach(memory, description):
                if timing == "live_error":
                    raise FileNotFoundError("live mapping lost")
                if timing == "after_attach":
                    pixels = attach(memory, description)
                cancel.set()
                with pytest.raises(CancelledError):
                    pending.result(timeout=5)
                if timing == "after_attach":
                    return pixels
                return attach(memory, description)

            monkeypatch.setattr(gpu_delivery.DeliveryMemory, "attach", racing_attach)
            url = f"/api/delivery/gpu/{job['id']}/pixels/hdr"
            data = np.full((4, 6, 4), .18, dtype="<f4").tobytes()
            if timing == "live_error":
                with pytest.raises(FileNotFoundError, match="live mapping lost"):
                    client.post(url, content=data)
                assert not pending.done()
            else:
                assert client.post(url, content=data).status_code == 404
                assert client.get("/api/delivery/gpu/permit", params={"identity": job["id"]}).json()["cancelled"]
                assert gpu_delivery.session(job["id"]) is None
                assert client.get("/api/delivery/gpu/next").json() is None
        finally:
            cancel.set()


def test_memory_job_has_no_pixel_files_and_rejects_incomplete_lanes(tmp_path, monkeypatch):
    import json
    from multiprocessing.shared_memory import SharedMemory
    import pytest
    app = _broker(tmp_path, monkeypatch)
    frame = _frame()
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        pending = worker.submit(gpu_delivery.render_pair, frame, ExportSettings(), frame.adjustments)
        while (job := client.get("/api/delivery/gpu/next").json()) is None:
            time.sleep(.01)
        assert "memory" not in job
        directory = gpu_delivery.Path(gpu_delivery.os.environ[gpu_delivery.ROOT_ENV]) / job["id"]
        record = json.loads((directory / "request.json").read_text())
        assert {path.name for path in directory.iterdir()} == {"request.json", "claimed"}
        np.testing.assert_array_equal(gpu_delivery.session(job["id"]).image, frame.image)
        assert client.post(f"/api/delivery/gpu/{job['id']}/pixels/hdr", content=b"short").status_code == 400
        client.post(f"/api/delivery/gpu/{job['id']}/complete", json={})
        assert pending.result(timeout=5) is None
        assert "incomplete lanes" in frame._delivery_record["fallback_reason"]
        assert not directory.exists()
        for description in record["memory"].values():
            if description:
                with pytest.raises(FileNotFoundError):
                    SharedMemory(name=description["name"])


def test_live_background_draw_does_not_age_ahead_of_export(tmp_path, monkeypatch):
    app = _broker(tmp_path, monkeypatch)
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        url = "/api/delivery/gpu/raw-budget/live"
        assert client.post(url, json={"bytes":400,"background":True}).json()["granted"]
        frame = _frame()
        pending = worker.submit(gpu_delivery.render_pair, frame, ExportSettings(), frame.adjustments)
        root = gpu_delivery.Path(gpu_delivery.os.environ[gpu_delivery.ROOT_ENV])
        deadline = time.monotonic()+5
        while not list(root.glob("delivery-*/request.json")):
            assert time.monotonic()<deadline
            time.sleep(.01)
        value = client.post(url,json={"bytes":400,"background":True}).json()
        assert value["preempt"]
        client.delete(url)
        assert not client.post(url,json={"bytes":400,"background":True}).json()["granted"]
        job = client.get("/api/delivery/gpu/next").json()
        assert job and not client.get("/api/delivery/gpu/permit",params={"identity":job["id"]}).json()["preempt"]
        for lane in ("hdr","sdr"):
            client.post(f"/api/delivery/gpu/{job['id']}/pixels/{lane}",content=np.full((4,6,4),.18,dtype="<f4").tobytes())
        client.post(f"/api/delivery/gpu/{job['id']}/complete",json={})
        assert pending.result(timeout=5) is not None
        assert client.post(url,json={"bytes":400,"background":True}).json()["granted"]


def test_full_size_denoise_does_not_measure_on_cpu_before_the_gpu_turn(tmp_path, monkeypatch):
    """GPU delivery queues original pixels without waiting for CPU estimation."""
    import json
    from hdr_finisher import denoise_adaptive
    def forbidden(*args, **kwargs):
        raise AssertionError("GPU delivery measured noise on the CPU")
    monkeypatch.setattr(denoise_adaptive, "estimate_adaptive_model", forbidden)
    monkeypatch.setenv("HDR_FINISHER_TEST_MODE", "1")
    monkeypatch.setenv(gpu_delivery.GRAIN_TRIAL_ENV, "1")
    monkeypatch.setattr(app_memory, "snapshot", lambda: {"totalBytes": 0, "reservedBytes": 0})
    from hdr_finisher.render_cache import SessionRenderCache
    app = _broker(tmp_path, monkeypatch)
    image = np.random.default_rng(7).uniform(.05, .6, (96, 128, 3)).astype(np.float32)
    denoise = DenoiseDocumentSettings(**{"enabled": True})
    frame = SimpleNamespace(image=image, local_adjustments=[], adjustments=AdjustmentState(),
        denoise=denoise, delivery_priority=20, render_cache=SessionRenderCache(image, None))
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        pending = worker.submit(gpu_delivery.render_pair, frame, ExportSettings(), frame.adjustments)
        for _ in range(500):
            job = client.get("/api/delivery/gpu/next").json()
            if job is not None or pending.done():
                break
            time.sleep(.01)
        assert job, getattr(frame, "_delivery_record", None)
        assert gpu_delivery.session(job["id"]).denoise_source_identity == job["denoise_source_identity"]
        assert "denoise_models" not in job
        assert job["authored_sdr"] is False
        client.post(f"/api/delivery/gpu/{job['id']}/complete", json={"error": "stop"})
        assert pending.result(timeout=5) is None


def test_cached_draw_passes_older_development_waiting_for_memory(tmp_path, monkeypatch):
    with TestClient(_broker(tmp_path, monkeypatch)) as client:
        client.post('/api/delivery/gpu/activity', json={"bytes":100,"budget":1000})
        def post(name, size):
            return client.post('/api/delivery/gpu/raw-budget/' + name,
                json={"bytes":size,"background":True,"priority":10}).json()
        assert post('development', 1200)['waiting'] == 'memory'
        assert post('cached-thumbnail', 100)['granted']
        assert not post('development', 1200)['granted']
        client.delete('/api/delivery/gpu/raw-budget/cached-thumbnail')
        client.post('/api/delivery/gpu/activity', json={"bytes":0,"budget":2000})
        assert post('development', 1200)['granted']


def test_lost_atomic_reservation_requeues_instead_of_entering_cpu_fallback(tmp_path, monkeypatch):
    app = _broker(tmp_path, monkeypatch)
    with TestClient(app) as client:
        value = client.post('/api/delivery/gpu/raw-budget/lost',
            json={"bytes":400, "background":True, "grant":"gone"}).json()
        assert value["retry"] and value["preempt"] and not value["granted"]
        assert "fallback" not in value


def test_foreground_preempts_gpu_at_checkpoint_but_disconnect_waits_for_fence(tmp_path, monkeypatch):
    from hdr_finisher.library_scheduler import scheduler, Job
    app = _broker(tmp_path, monkeypatch)
    job = Job(id="bounded-gpu", owner="library-window", path="photo", kind="source",
        estimate=300, cls="now", sequence=1, asked=0, granted=1, gpu_bytes=600)
    monkeypatch.setitem(scheduler.jobs, job.id, job)
    activity = '/api/delivery/gpu/activity'
    url = '/api/delivery/gpu/raw-budget/bounded'
    data = {"grant":job.id,"bytes":400,"background":True}
    with TestClient(app) as client:
        assert client.post(activity, json={"bytes":100,"budget":1000}).json()["reserved"] == 600
        assert client.post(url, json=data).json()["granted"]
        scheduler.update_foreground("grade-gpu-test", 1, True)
        try:
            assert client.post(url, json=data).json()["foreground_yield"]
            scheduler.disconnect(job.owner)
            assert scheduler.jobs[job.id].finish_pending == "cancelled"
            assert client.post(activity, json={"bytes":100,"budget":1000}).json()["reserved"] == 400
            # DELETE is sent only after the renderer's queue fence and scratch cleanup.
            assert client.delete(url).status_code == 200
            assert job.id not in scheduler.jobs
            assert client.post(activity, json={"bytes":100,"budget":1000}).json()["reserved"] == 0
        finally:
            scheduler.disconnect("grade-gpu-test")


def test_selected_scene_transfers_atomic_gpu_ownership_and_yields(tmp_path, monkeypatch):
    import json, os
    from pathlib import Path
    from hdr_finisher.library_scheduler import scheduler, Job
    app = _broker(tmp_path, monkeypatch)
    job = Job(id="selected-transfer", owner="test", path="photo", kind="source",
        estimate=0, cls="now", sequence=1, asked=0, granted=1, gpu_bytes=600)
    monkeypatch.setitem(scheduler.jobs, job.id, job)
    # Other jobs and machine memory cannot influence this broker-only example.
    monkeypatch.setattr(scheduler, "gpu_reserved", lambda: job.gpu_bytes)
    with TestClient(app) as client:
        client.post('/api/delivery/gpu/activity', json={"bytes":100,"budget":1000})
        url='/api/delivery/gpu/raw-budget/selected-scene'
        refused=client.post(url,json={"grant":job.id,"bytes":601,"retain":True}).json()
        assert not refused["granted"] and job.gpu_bytes == 600
        accepted=client.post(url,json={"grant":job.id,"bytes":300,"retain":True}).json()
        assert accepted["granted"] and job.gpu_bytes == 0
        activity=client.post('/api/delivery/gpu/activity',json={"bytes":100,"budget":1000}).json()
        assert activity["reserved"] == 300
        # The retained scene is the Library's own picture: the GPU still reads as
        # idle, so the Library keeps its shown picture instead of redrawing it.
        assert client.get('/api/delivery/gpu/permit').json()["idle"]
        room=client.post('/api/delivery/gpu/raw-budget/view',json={"bytes":0,"background":True}).json()
        assert room["available"] == 600
        assert not client.get('/api/delivery/gpu/permit').json()["idle"]
        client.post('/api/delivery/gpu/activity',json={"id":"grade","bytes":100,"budget":1000,"active":True})
        assert client.post(url,json={"bytes":300,"background":True,"concurrent":True,"draw":True}).json()["preempt"]
        # Pending Proof/export work yields even before it can claim the GPU.
        client.post('/api/delivery/gpu/activity',json={"id":"grade","bytes":100,"budget":1000,"active":False})
        pending=Path(os.environ[gpu_delivery.ROOT_ENV]) / "delivery-retained-test"
        pending.mkdir()
        try:
            (pending / "request.json").write_text(json.dumps({"priority":99,"created":time.time()}))
            assert client.post(url,json={"bytes":300,"background":True,"concurrent":True,"draw":True}).json()["preempt"]
        finally:
            (pending / "request.json").unlink();pending.rmdir()
        client.delete(url)
        activity=client.post('/api/delivery/gpu/activity',json={"bytes":100,"budget":1000}).json()
        assert activity["reserved"] == 0


def test_deleted_spool_is_recreated_and_gpu_delivery_stays_available(monkeypatch):
    # Simulate removal between renderer polls while the app stays open.
    import os, shutil
    from pathlib import Path
    monkeypatch.setenv(gpu_delivery.ROOT_ENV, "")
    app = FastAPI(); app.include_router(gpu_delivery.create_gpu_delivery_router())
    root = Path(os.environ[gpu_delivery.ROOT_ENV])
    with TestClient(app) as client:
        shutil.rmtree(root)
        assert client.get("/api/delivery/gpu/permit").status_code == 200
        assert (root / "heartbeat").exists()
        shutil.rmtree(root)
        assert client.get("/api/delivery/gpu/next").status_code == 200
        assert (root / "heartbeat").exists()


def test_spool_deleted_mid_delivery_ends_the_wait_and_retries_gpu_next_time(tmp_path, monkeypatch):
    import os, shutil, threading
    from pathlib import Path

    app = _broker(tmp_path, monkeypatch)
    frame = _frame()
    settings = ExportSettings()
    root = Path(os.environ[gpu_delivery.ROOT_ENV])
    waiting = threading.Event()
    restored = threading.Event()
    cancel = threading.Event()
    frame.delivery_cancelled = cancel.is_set
    wait_for_result = gpu_delivery._wait_for_result

    def wait_after_restore(*args):
        # Stop the first worker after publishing its request. In particular,
        # don't race rmtree against another thread touching the heartbeat:
        # Windows can refuse that deletion, leaving a live, unclaimed job.
        waiting.set()
        assert restored.wait(5), "The renderer did not restore the spool."
        return wait_for_result(*args)

    monkeypatch.setattr(gpu_delivery, "_wait_for_result", wait_after_restore)
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        assert client.get("/api/delivery/gpu/permit").status_code == 200
        pending = worker.submit(gpu_delivery.render_pair, frame, settings, frame.adjustments)
        try:
            assert waiting.wait(5), "The worker did not publish its request."
            assert len(list(root.glob("delivery-*/request.json"))) == 1
            shutil.rmtree(root)
            assert client.get("/api/delivery/gpu/permit").status_code == 200
            assert (root / "heartbeat").exists()
            if os.name != "nt":  # Windows ignores POSIX mode bits.
                assert oct(root.stat().st_mode & 0o777) == "0o700"
            restored.set()
            assert pending.result(timeout=5) is None
            assert frame._delivery_record["renderer"] == "cpu"
            assert frame._delivery_cache is None
            assert not list(root.glob("delivery-*/request.json"))

            waiting.clear()
            pending = worker.submit(gpu_delivery.render_pair, frame, settings, frame.adjustments)
            assert waiting.wait(5), "The next delivery did not try the GPU."
            response = client.get("/api/delivery/gpu/next")
            assert response.status_code == 200
            job = response.json()
            assert job is not None
            for lane, value in (("hdr", .18), ("sdr", .3)):
                packed = np.full((4, 6, 4), value, dtype="<f4")
                endpoint = f"/api/delivery/gpu/{job['id']}/pixels/{lane}"
                assert client.post(endpoint, content=packed.tobytes()).status_code == 204
            assert client.post(f"/api/delivery/gpu/{job['id']}/complete", json={}).status_code == 200
            pair = pending.result(timeout=5)
            assert frame._delivery_record["renderer"] == "gpu"
            np.testing.assert_array_equal(pair["hdr"], np.full_like(frame.image, .18))
            np.testing.assert_array_equal(pair["sdr"], np.full_like(frame.image, .3))
        finally:
            # Even a failed assertion must let the executor close promptly.
            cancel.set()
            restored.set()


@pytest.mark.serial
def test_claimed_export_with_activity_has_no_total_duration_limit(tmp_path, monkeypatch):
    app = _broker(tmp_path, monkeypatch)
    monkeypatch.setattr(gpu_delivery, "RENDER_IDLE_SECONDS", .5)
    frame = _frame()
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        pending = worker.submit(gpu_delivery.render_pair, frame, ExportSettings(), frame.adjustments)
        job = None
        while job is None:
            job = client.get("/api/delivery/gpu/next").json()
            time.sleep(.01)
        end = time.monotonic() + 1.6
        while time.monotonic() < end:
            client.post(f"/api/delivery/gpu/{job['id']}/progress")
            client.get("/api/delivery/gpu/permit")
            time.sleep(.04)
        assert not pending.done()
        monkeypatch.setattr(gpu_delivery, "RENDER_IDLE_SECONDS", 60.)
        for lane in ("hdr", "sdr"):
            client.post(f"/api/delivery/gpu/{job['id']}/pixels/{lane}", content=np.full((4,6,4), .18, dtype="<f4").tobytes())
        client.post(f"/api/delivery/gpu/{job['id']}/complete", json={})
        assert pending.result(timeout=5) is not None


def test_deep_clean_delivery_reads_only_matching_grade_terms(tmp_path, monkeypatch):
    from hashlib import sha256
    from hdr_finisher import config, denoise_high_iso, denoise_high_iso_cache
    from hdr_finisher.models import RawImportSettings
    from hdr_finisher.library_cache import LibraryCache
    from hdr_finisher.render_cache import SourceMipIdentity

    app = _broker(tmp_path, monkeypatch)
    monkeypatch.setattr(config, "APP_DATA_DIR", tmp_path)
    monkeypatch.setattr(app_memory, "snapshot", lambda **kw: {"totalBytes": 0, "reservedBytes": 0})
    monkeypatch.setattr(app_memory, "admit", lambda key, size, **kw: {"granted": True, "grantedBytes": size})
    monkeypatch.setattr(denoise_high_iso, "write_delivery_source",
                        lambda frame, path, cancelled: path.write_bytes(b"signed Bayer test transport"))
    frame = _frame()
    frame.denoise.enabled = True
    frame.denoise.controls.method = "high_iso"
    frame.metadata = {"raw_development": {"signed_sensor_samples": True}}
    frame.raw_import_settings = RawImportSettings.model_validate({"lens": {"mode": "off"}})
    frame.source_path = tmp_path / "sensor.arw"
    frame.source_path.write_bytes(b"disposable Bayer identity")
    frame.source_decode = SimpleNamespace(stat_key=denoise_high_iso.source_stamp(frame.source_path))
    identity = SourceMipIdentity("test-content", frame.source_path.stat().st_size, 6, 4, "RAW test", "ACEScg test")
    frame.render_cache = SimpleNamespace(source_identity=identity)
    dims = {"width": 3, "height": 2, "adapter": "halo-dual:guarded-fringes:fixture"}
    key, _, _ = denoise_high_iso_cache.cache_identity(frame, **dims)
    cache = LibraryCache(tmp_path)
    cache.prepare()
    payload = np.arange(3*2*20, dtype="<f4").tobytes()
    seed = cache.directory("library-full-pictures") / f"high-iso-fit-{key}.f32"
    seed.parent.mkdir(parents=True, exist_ok=True)
    seed.write_bytes(sha256(payload).digest() + payload)

    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        future = worker.submit(gpu_delivery.render_pair, frame, ExportSettings(format="jpeg_ultrahdr"),
                               frame.adjustments)
        deadline = time.monotonic() + 5
        while (job := client.get("/api/delivery/gpu/next").json()) is None:
            assert time.monotonic() < deadline and not future.done(), getattr(frame, "_delivery_record", None)
            time.sleep(.01)
        endpoint = f"/api/delivery/gpu/{job['id']}/deep-clean-source"
        assert client.get(endpoint).content == b"signed Bayer test transport"
        response = client.get(endpoint+"/fit-cache",params=dims)
        assert response.status_code == 200 and response.content == payload
        assert client.get(endpoint+"/fit-cache",params={**dims, "adapter":"other recipe"}).status_code == 204
        assert client.get(endpoint+"/fit-cache",params={**dims, "width":4}).status_code == 204
        client.post(f"/api/delivery/gpu/{job['id']}/complete",json={"error":"test releases the turn"})
        assert future.result(timeout=5) is None
        assert client.get(endpoint+"/fit-cache",params=dims).status_code == 204


@pytest.mark.parametrize("outcome", ["accepted", "alpha", "nan", "short", "order", "refused"])
def test_native_grain_requires_complete_reserved_tiles(tmp_path, monkeypatch, outcome):
    from hdr_finisher import config, denoise_measurement, exporters

    app = _broker(tmp_path, monkeypatch)
    frame, settings = _neo_batch(monkeypatch)
    frame.denoise.enabled = True
    assert exporters._neo_grain_tiles(frame, settings, frame.adjustments)
    object.__setattr__(settings, "_neo_grain_tiles", True)
    monkeypatch.setattr(config, "APP_DATA_DIR", tmp_path)
    monkeypatch.setattr(denoise_measurement, "cpu_delivery_model", lambda _: SimpleNamespace(as_dict=lambda: {"test": 1}))
    monkeypatch.setattr(app_memory, "snapshot", lambda: {"totalBytes": 0, "reservedBytes": 0})
    leases = []
    def reserve(key, size, **options):
        leases.append(size)
        return {"granted": outcome != "refused", "grantedBytes": size}
    monkeypatch.setattr(app_memory, "admit", reserve)
    monkeypatch.setattr(gpu_delivery.DeliveryMemory, "allocate", lambda *_: pytest.fail("Full-size shared memory"))
    rgba = np.full((4, 32, 4), 1, dtype="<f2")
    rgba[:, :6, 0] = -.02
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as worker:
        client.get("/api/delivery/gpu/permit")
        pending = worker.submit(gpu_delivery.render_pair, frame, settings, frame.adjustments)
        deadline = time.monotonic() + 5
        while (job := client.get("/api/delivery/gpu/next").json()) is None:
            assert time.monotonic() < deadline and not pending.done()
            time.sleep(.01)
        base = f"/api/delivery/gpu/{job['id']}"
        assert job["lanes"] == ["grain"] and not {"file_sources", "memory"}.intersection(job)
        assert client.post(base + "/grain?x=0&y=0", content=rgba.tobytes()).status_code == 409
        grant = client.post(base + "/reserve", json={"bytes": job["budget"]})
        assert leases == [job["budget"] + gpu_delivery.STREAMED_HOST_BYTES + 4 * 256]
        if outcome == "refused":
            assert grant.status_code == 507
            reply = {"error": "memory refused"}
        else:
            assert grant.status_code == 200
            if outcome == "alpha":
                rgba[3, 5, 3] = 0
            if outcome == "nan":
                rgba[3, 5, 0] = np.nan
            body = rgba.tobytes()
            endpoint = base + ("/grain?x=1&y=0" if outcome == "order" else "/grain?x=0&y=0")
            result = client.post(endpoint, content=body[:-1] if outcome == "short" else body)
            assert result.status_code == (204 if outcome == "accepted" else 422)
            reply = {}
        assert client.post(base + "/complete", json=reply).status_code == 200
        pair = pending.result(timeout=5)
        assert leases[-1] == 0
        if outcome == "accepted":
            np.testing.assert_array_equal(pair["grain"], rgba[:, :6, :3])
            assert frame._delivery_record == {"renderer": "gpu+cpu", "fallback_reason": None}
        else:
            assert pair is None and frame._delivery_record["renderer"] == "cpu"
            assert gpu_delivery.render_pair(frame, settings, frame.adjustments) is None
        assert client.get("/api/delivery/gpu/next").json() is None


def test_neo_native_grain_keeps_manual_cpu_and_other_recipes(monkeypatch, tmp_path):
    from hdr_finisher import exporters

    frame, settings = _neo_batch(monkeypatch)
    frame.denoise.enabled = True
    assert exporters._neo_grain_tiles(frame, settings, frame.adjustments)
    assert not exporters._neo_jxl_strips(frame, settings, frame.adjustments)
    frame.denoise.controls.color_splotches = .5
    assert not exporters._neo_grain_tiles(frame, settings, frame.adjustments)
    frame.denoise.controls.color_splotches = 1
    for change in ({"quality": 95}, {"guarantee_hdr_peak": False}, {"format": "sdr_jpegxl"},
                   {"jpegxl_high_fidelity": True}, {"jpegxl_precision": "uint12"}):
        assert not exporters._neo_grain_tiles(frame, settings.model_copy(update=change), frame.adjustments)
    proxy = SimpleNamespace(**vars(frame), delivery_owner=frame, framing_output_limit=512)
    assert not exporters._neo_grain_tiles(proxy, settings, frame.adjustments)
    object.__setattr__(settings, "_proof_endpoint_directory", tmp_path)
    proxy.framing_output_limit = None
    assert exporters._neo_grain_tiles(proxy, settings, frame.adjustments)
    object.__setattr__(settings, "_neo_grain_tiles", True)
    monkeypatch.setenv(delivery.FORCE_CPU_ENV, "1")
    assert gpu_delivery.render_pair(proxy, settings, frame.adjustments) is None
    assert proxy._delivery_record == delivery.renderer_record()
    monkeypatch.setattr(app_memory, "is_8gb_neo", lambda: False)
    assert not exporters._neo_grain_tiles(frame, settings, frame.adjustments)
