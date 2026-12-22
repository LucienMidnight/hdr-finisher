from pathlib import Path
import pytest
from fastapi import FastAPI, APIRouter
from fastapi.testclient import TestClient
from hdr_finisher import library_grants
from hdr_finisher.library_scheduler import Scheduler
from PIL import Image


def test_channel_queues_once_promotes_finishes_and_cleans_up_two_windows(tmp_path,monkeypatch):
    scheduler=Scheduler(2_500_000_000)
    scheduler.update(grade_bytes=4_000_000_000,grade_name="scan.dng",available=20_000_000_000,ram=32_000_000_000)
    monkeypatch.setattr(library_grants,"scheduler",scheduler)
    monkeypatch.delenv("HDR_FINISHER_DESKTOP_SECRET",raising=False)
    class Marks:
        def source_path(self,path):return Path(path)
    app=FastAPI();router=APIRouter();library_grants.add_routes(router,Marks());app.include_router(router)
    damaged=tmp_path/"damaged.jpg";damaged.write_bytes(b"bad header")
    small=tmp_path/"small.jpg";Image.new("RGB",(20,20)).save(small)
    with TestClient(app) as client,client.websocket_connect("/grants") as first:
        assert first.receive_json()["name"]=="scan.dng"
        assert first.receive_json()=={"type":"grade-opening", "active":False}
        assert first.receive_json()=={"type":"grade-foreground", "tickets":[]}
        first.send_json(dict(type="ask",id="large",path=str(damaged),priority=10))
        assert first.receive_json()["reason"]=="paused for Grade"
        with client.websocket_connect("/grants") as second:
            second.receive_json()
            assert second.receive_json()=={"type":"grade-opening", "active":False}
            assert second.receive_json()=={"type":"grade-foreground", "tickets":[]}
            second.send_json(dict(type="ask",id="small",path=str(small),priority=10))
            assert second.receive_json()["type"]=="granted"
            assert scheduler.jobs["small"].floor
            second.send_json(dict(type="heartbeat"));assert second.receive_json()["type"]=="heartbeat"
            second.send_json(dict(type="finish",id="small"))
            second.send_json(dict(type="heartbeat"));second.receive_json()
            assert "small" not in scheduler.jobs
        first.send_json(dict(type="cancel",id="large"))
        first.send_json(dict(type="heartbeat"));first.receive_json()
        assert not scheduler.jobs


def test_channel_reports_gpu_too_large_only_after_configured_budget_arrives(tmp_path, monkeypatch):
    from hdr_finisher import gpu_delivery, library_scheduler
    s = Scheduler()
    s.update(available=4_290_000_000, ram=8_000_000_000)
    monkeypatch.setattr(library_scheduler, 'scheduler', s)
    monkeypatch.setattr(library_grants, 'scheduler', s)
    monkeypatch.setattr(gpu_delivery, '_clients', {})
    monkeypatch.setattr(gpu_delivery, '_activity', dict(gpu_delivery._activity))
    monkeypatch.setenv(gpu_delivery.ROOT_ENV, '')
    monkeypatch.delenv('HDR_FINISHER_DESKTOP_SECRET', raising=False)
    monkeypatch.setattr(library_grants, 'estimate_details',
                        lambda path, kind, ceiling, edge: (1_059_955_200 if kind == 'cpu' else 295_000_000, ''))
    app = FastAPI()
    app.include_router(gpu_delivery.create_gpu_delivery_router())
    router = APIRouter()
    library_grants.add_routes(router, type('Marks', (), {'source_path': staticmethod(Path)})())
    app.include_router(router)
    path = str(tmp_path / 'DSC04375.ARW')
    with TestClient(app) as client, client.websocket_connect('/grants') as window:
        assert window.receive_json()['type'] == 'grade'
        assert window.receive_json()['type'] == 'grade-opening'
        assert window.receive_json() == {'type':'grade-foreground', 'tickets':[]}
        assert client.get('/api/delivery/gpu/permit').json()['budget'] == 512*1024**2
        window.send_json(dict(type='ask', id='gpu', path=path, gpu_bytes=2_109_988_864, gpu_unified=True))
        assert window.receive_json()['reason'] == 'system reserve'
        for payload in ({'id': 'grade'}, {'id': 'grade', 'budget': 0}):
            assert client.post('/api/delivery/gpu/activity', json=payload).status_code == 200
            window.send_json(dict(type='heartbeat'))
            assert window.receive_json()['type'] == 'heartbeat' and 'gpu' in s.jobs
        assert client.post('/api/delivery/gpu/activity', json={'id': 'grade', 'budget': 2**31, 'bytes': 17}).status_code == 200
        refusal = window.receive_json()
        assert (refusal['type'], refusal['id']) == ('gpu-too-large', 'gpu')
        assert 'gpu' not in s.jobs and s.gpu_reserved() == 0
        window.send_json(dict(type='ask', id='cpu', path=path, kind='cpu'))
        granted = window.receive_json()
        assert (granted['type'], granted['id'], granted['estimate'], granted['gpu_bytes']) == ('granted', 'cpu', 1_059_955_200, 0)
        window.send_json(dict(type='finish', id='cpu'))
        window.send_json(dict(type='heartbeat'))
        assert window.receive_json()['type'] == 'heartbeat' and not s.jobs
        gpu_delivery._clients['grade']['expires'] = 0
        assert client.get('/api/delivery/gpu/permit').json()['budget'] == 512*1024**2
        window.send_json(dict(type='ask', id='new-gpu', path=path, gpu_bytes=2_109_988_864, gpu_unified=True))
        assert window.receive_json()['reason'] == 'system reserve' and 'new-gpu' in s.jobs
def test_grade_retention_does_not_trigger_own_target_trims_but_os_pressure_does(monkeypatch):
    from hdr_finisher import app_memory
    monkeypatch.setattr(app_memory,"grade_bytes_provider",lambda:5_000_000_000)
    monkeypatch.setattr(app_memory,"process_tree",lambda root:[dict(workingSetBytes=6_000_000_000,chargedBytes=6_000_000_000)])
    monkeypatch.setattr(app_memory,"system_pressure",lambda:"none")
    assert app_memory.snapshot(refresh=True)["level"]=="none"
    monkeypatch.setattr(app_memory,"system_pressure",lambda:"critical")
    assert app_memory.snapshot(refresh=True)["level"]=="critical"


def test_measurement_failure_logs_once_and_keeps_estimate_admission(monkeypatch):
    from types import SimpleNamespace
    scheduler=Scheduler(2_500_000_000)
    monkeypatch.setattr(library_grants,"scheduler",scheduler)
    events=[]
    monkeypatch.setattr(library_grants,"log",lambda event,**fields:events.append((event,fields)))
    def unavailable(**kwargs):raise OSError("measurement unavailable")
    monkeypatch.setattr(library_grants.app_memory,"snapshot",unavailable)
    monkeypatch.setattr(library_grants.app_memory,"cache_snapshot",lambda:{})
    monkeypatch.setattr(library_grants,"detect_memory_resources",lambda:SimpleNamespace(available_ram_bytes=20_000_000_000,total_ram_bytes=32_000_000_000))
    runtime=library_grants.Runtime()
    runtime.sample();runtime.sample()
    job=scheduler.ask("small","window","photo.jpg","source",64_000_000,"now")
    assert job.granted is not None
    assert len(events)==1 and events[0][0]=="library_memory_unavailable"


def test_changed_source_response_is_not_logged_as_a_request_failure(monkeypatch):
    from fastapi import HTTPException
    from hdr_finisher import library_api
    events=[]
    monkeypatch.setattr(library_api,"log",lambda event,**fields:events.append(event))
    app=FastAPI();router=APIRouter(route_class=library_api.LibraryRoute)
    @router.post("/changed")
    def changed():raise HTTPException(409,"Photo or source settings changed during development.")
    app.include_router(router)
    with TestClient(app) as client:
        response=client.post("/changed")
    assert response.status_code==409 and response.json()["changed"]
    assert events==["request_changed"]

def test_backend_request_holds_cancelled_mezzanine_until_exit(monkeypatch):
    import asyncio
    import pytest
    s = Scheduler()
    s.update(available=20_000_000_000, ram=32_000_000_000)
    monkeypatch.setattr(library_grants, "scheduler", s)

    async def run():
        first = s.ask("first", "window", "first.tif", "source", 100_000_000)
        with pytest.raises(ValueError, match="decode stopped"):
            async with library_grants.backend_grant("first.tif", token=first.id):
                following = s.ask("following", "other-window", "following.tif", "cpu", 100_000_000)
                s.finish(first.id, "window", "cancelled")
                assert not s.valid(first.id, first.path)
                assert following.granted is None
                raise ValueError("decode stopped")
        assert following.granted is not None
        assert first.id not in s.jobs

    asyncio.run(run())


def test_independent_census_retries_a_complete_walk_and_keeps_observing(tmp_path, monkeypatch, capsys):
    import runpy
    import sys
    import time
    from hdr_finisher import app_memory, resource_preflight

    row = dict(pid=12, parentPid=11, name='app', chargedBytes=123, workingSetBytes=456)
    outcomes = iter([PermissionError('child exited'), [row], [row], []])
    def census(root):
        value = next(outcomes)
        if isinstance(value, Exception):
            raise value
        return value
    monkeypatch.setattr(app_memory, 'process_tree', census)
    readings = iter([
        resource_preflight.ResourceSnapshot(8_000_000_000, 4_000_000_000, "sysctl/memorystatus", 1),
        resource_preflight.ResourceSnapshot(8_000_000_000, 1_500_000_000, "mach/sysctl", 2),
    ])
    monkeypatch.setattr(resource_preflight, 'detect_memory_resources', lambda: next(readings))
    monkeypatch.setattr(time, 'sleep', lambda delay: None)
    monkeypatch.setattr(sys, 'argv', ['measure-library-processes.py', '11', '.25'])
    runpy.run_path(str(Path(__file__).resolve().parents[1] / 'tools/measure-library-processes.py'))
    import json
    output = capsys.readouterr()
    samples = [json.loads(line) for line in output.out.splitlines()]
    assert [sample['censusRetries'] for sample in samples] == [1, 0]
    assert [(s["availableSource"], s["macPressureLevel"], s["availableBytes"]) for s in samples] == [
        ("sysctl/memorystatus", 1, 4_000_000_000), ("mach/sysctl", 2, 1_500_000_000)]
    assert all(s["systemReserveBytes"] == 2_000_000_000 for s in samples)
    assert all(sample['totalBytes'] == 123 for sample in samples)
    assert not output.err


def test_staged_source_keeps_decode_gpu_and_reserve_guards(monkeypatch):
    from hdr_finisher import gpu_delivery, library_scheduler
    from hdr_finisher.library_estimates import source_payload_bound
    pixels = 42_000_000
    gpu = 1_420_000_000
    for suffix, rate, channels in [(".exr", 38, 3), (".avif", 50, 6)]:
        path = "test" + suffix
        amount = pixels * rate
        body = source_payload_bound(path, "source", 2560, amount, "")
        assert body == pixels * channels * 4
        assert not source_payload_bound(path, "source", 100000, amount, "")
        assert not source_payload_bound(path, "cpu", 640, amount, "")
        assert not source_payload_bound(path, "source", 640, amount, "unknown size")
        peak = body + gpu + 64_000_000
        s = Scheduler()
        s.update(available=2_000_000_000 + peak - 1, ram=8_000_000_000)
        s.gpu_budget = 2_000_000_000
        job = s.ask("test", "window", path, "source", amount, gpu_bytes=gpu,
                    gpu_unified=True, payload_bound=body)
        assert job.estimate == peak and job.decoder_bytes == amount
        assert job.granted is None and job.reason == "system reserve"
        s.update(available=2_000_000_000 + peak, ram=8_000_000_000)
        assert job.granted is not None and s.gpu_reserved() == gpu
        assert not s.gpu_refine(job.id, gpu + 1)

    monkeypatch.setattr(library_scheduler, "scheduler", s)
    monkeypatch.setenv(gpu_delivery.ROOT_ENV, "")
    monkeypatch.setattr(gpu_delivery, "_clients", {})
    monkeypatch.setattr(gpu_delivery, "_activity", dict(gpu_delivery._activity))
    app = FastAPI()
    app.include_router(gpu_delivery.create_gpu_delivery_router())
    url = "/api/delivery/gpu/raw-budget/staged"
    payload = dict(bytes=gpu, background=True, grant=job.id)
    with TestClient(app) as client:
        client.post("/api/delivery/gpu/activity", json=dict(bytes=0, budget=2_000_000_000))
        assert s.hold_decode(job.id, all_kinds=True)
        assert client.post(url, json=payload).json() == {"granted": False, "waiting": "source"}
        s.release_decode(job.id)
        assert client.post(url, json=payload).json()["granted"]
        assert client.post(url, json=payload).json()["granted"]  # renewal
        client.delete(url)
        assert job.decode_holds == 0


def test_staged_reservation_cannot_reopen_while_transferring_or_after_gpu_start(monkeypatch):
    import asyncio
    import pytest
    from fastapi import HTTPException

    s = Scheduler()
    monkeypatch.setattr(library_grants, "scheduler", s)
    s.gpu_budget = 1_000_000_000
    job = s.ask("test", "window", "picture.exr", "source", 380_000_000, gpu_bytes=400_000_000,
                gpu_unified=True, payload_bound=120_000_000)

    async def refused(edge=640):
        with pytest.raises(HTTPException) as failure:
            async with library_grants.backend_grant(job.path, token=job.id, edge=edge):
                pytest.fail("Two reservations must never share the same working room")
        assert failure.value.status_code == 409

    async def run():
        await refused(100000)
        async with library_grants.backend_grant(job.path, token=job.id):
            await refused()
        assert s.gpu_refine(job.id, job.gpu_bytes)
        await refused()

    asyncio.run(run())


def test_native_heic_waits_for_reserve_and_last_source_chunk(tmp_path, monkeypatch):
    import asyncio
    import pytest
    from fastapi import HTTPException
    from hdr_finisher import gpu_delivery, library_estimates, library_scheduler

    path = str(tmp_path / "photo.HEIC")
    pixels = 4284 * 5712
    gpu = 1_828_963_840
    peak = 64_000_000 + 24 * pixels + gpu
    monkeypatch.setattr(library_estimates, "dimensions", lambda path: (4284, 5712))
    s = Scheduler()
    s.update(available=2_000_000_000 + peak - 1, ram=8_000_000_000)
    monkeypatch.setattr(library_scheduler, "scheduler", s)
    monkeypatch.setattr(library_grants, "scheduler", s)
    monkeypatch.setenv(gpu_delivery.ROOT_ENV, "")
    monkeypatch.delenv("HDR_FINISHER_DESKTOP_SECRET", raising=False)
    monkeypatch.setattr(gpu_delivery, "_clients", {})
    monkeypatch.setattr(gpu_delivery, "_activity", dict(gpu_delivery._activity))
    app = FastAPI()
    app.include_router(gpu_delivery.create_gpu_delivery_router())
    router = APIRouter()
    library_grants.add_routes(router, type("Marks", (), {"source_path": staticmethod(Path)})())
    app.include_router(router)
    url = "/api/delivery/gpu/raw-budget/heic"
    payload = dict(bytes=gpu, background=True, grant="native")

    async def transfer():
        with pytest.raises(HTTPException, match="fresh transfer"):
            async with library_grants.backend_grant(path, token="native", edge=2560):
                pytest.fail("Native grant was reused for a screen preview")
        async with library_grants.backend_grant(path, token="native", edge=100000):
            # The streaming response holds a second reference after the handler exits.
            assert s.hold_decode("native", all_kinds=True)

    with TestClient(app) as client, client.websocket_connect("/grants") as window:
        for kind in ("grade", "grade-opening", "grade-foreground"):
            assert window.receive_json()["type"] == kind
        client.post("/api/delivery/gpu/activity", json=dict(bytes=0, budget=2_000_000_000))
        window.send_json(dict(type="ask", id="native", path=path, edge=100000,
                              gpu_bytes=gpu, gpu_unified=True))
        assert window.receive_json()["reason"] == "system reserve"
        job = s.jobs["native"]
        assert job.decoder_bytes == 52 * pixels and job.estimate == peak
        assert job.payload_bound == 24 * pixels and job.granted is None
        s.update(available=2_000_000_000 + peak, ram=8_000_000_000)
        assert window.receive_json()["type"] == "granted" and s.gpu_reserved() == gpu
        asyncio.run(transfer())
        assert client.post(url, json=payload).json() == {"granted": False, "waiting": "source"}
        s.release_decode("native")
        assert client.post(url, json=payload).json()["granted"]
        client.delete(url)
        assert job.decode_holds == 0


def test_native_dng_waits_for_fresh_import_headroom_without_charging_reserve_to_app(monkeypatch):
    from types import SimpleNamespace
    from hdr_finisher import linear_dng
    from hdr_finisher.resource_preflight import ResourceSnapshot, estimate_resources

    ram = 8 * 1024**3
    estimate = estimate_resources(width=7954, height=5304, samples=3, bytes_per_sample=2,
        resources=ResourceSnapshot(ram, 3_500_000_000, "test"), full_float_intermediates=3)
    peak = estimate.conservative_import_peak_bytes
    reserve = estimate.safety_reserve_bytes
    assert reserve == 2 * 1024**3 and peak > estimate.safely_available_bytes
    inspection = SimpleNamespace(resource_estimate=estimate, rejection=SimpleNamespace(code="unsafe_resources"))
    monkeypatch.setattr(linear_dng, "inspect_dng", lambda path: inspection)
    normal = 7954 * 5304 * 25
    monkeypatch.setattr(library_grants, "estimate_details", lambda *args: (normal, ""))
    s = Scheduler()
    def plan(edge=100000, kind="cpu"):
        return library_grants.grant_estimate("photo.DNG", kind, s.ceiling, edge)
    assert plan() == (peak, "", reserve)
    assert plan(kind="edge-cpu") == plan()
    assert plan(2560) == plan(kind="source") == (normal, "", 0)
    s.update(available=ram, ram=ram)
    job = s.ask("native", "window", "photo.DNG", "cpu", peak, host_reserve=reserve)
    assert job.granted is None  # the apparently ample reading predates navigation
    s.update(available=peak + reserve - 1, ram=ram)
    assert job.granted is None and job.reason == "system reserve"
    s.update(available=peak + reserve, ram=ram)
    assert job.granted is not None and job.estimate == peak
    other = s.ask("other", "window", "photo.jpg", "quick", 64_000_000)
    assert other.granted is None and other.reason == "system reserve"
    s.finish("native")
    assert other.granted is not None
    inspection.rejection.code = "invalid_linearization_table"
    assert plan() == (normal, "", 0)


def test_linear_dng_preview_waits_for_full_import_and_preserves_gpu_charge(tmp_path, monkeypatch):
    from dataclasses import replace
    import numpy as np
    from hdr_finisher import library_dng, library_estimates, linear_dng
    from hdr_finisher.resource_preflight import ResourceSnapshot, estimate_resources
    from test_linear_dng import _write_linear

    path = tmp_path / "preview.dng"
    _write_linear(path, np.zeros((8, 12, 3), np.uint16))
    original = linear_dng.inspect_dng(path)
    w, h = 7954, 5304
    ram = 8 * 1024**3
    estimate = estimate_resources(width=w, height=h, samples=3, bytes_per_sample=2,
        resources=ResourceSnapshot(ram, 3_500_000_000, "test"), full_float_intermediates=3)
    peak, reserve = estimate.conservative_import_peak_bytes, estimate.safety_reserve_bytes
    source = replace(original, width=w, height=h, route=linear_dng.DngRoute.UNSUPPORTED_DNG,
        metadata=dict(original.metadata, sdr_preview_series_index=1), resource_estimate=estimate,
        rejection=linear_dng.DngRejection("unsafe_resources", "busy"))
    monkeypatch.setattr(linear_dng, "inspect_dng", lambda path: source)
    monkeypatch.setattr(library_estimates, "dimensions", lambda path: (w, h))
    assert library_dng.for_estimate(source).route is linear_dng.DngRoute.LINEAR_DNG
    with pytest.raises(library_dng.ImportHeadroomChanged):
        library_dng.decoded(path, {}, edge=640)
    for kind in ("cpu", "edge-cpu", "source"):
        for edge in (640, 2560):
            assert library_grants.grant_estimate(path, kind, 4_000_000_000, edge) == (peak, "", reserve)
    for gpu in (0, 500_000_000, 1_100_000_000):
        scheduler = Scheduler()
        scheduler.update(available=ram, ram=ram)
        scheduler.update_gpu(3_000_000_000)
        amount, reason, floor = library_grants.grant_estimate(path, "source", scheduler.ceiling, 640, gpu)
        job = scheduler.ask("preview", "window", str(path), "source", amount, host_reserve=floor,
                            gpu_bytes=gpu, gpu_unified=True, size_reason=reason)
        expected = max(peak, 28*w*h + gpu)
        assert job.estimate == expected and job.granted is None
        scheduler.update(available=expected + reserve - 1, ram=ram)
        assert job.granted is None and job.reason == "system reserve"
        cancelled = scheduler.ask("cancel", "window", str(path), "cpu", peak, host_reserve=floor)
        assert cancelled.granted is None
        scheduler.finish("cancel", outcome="cancelled")
        scheduler.update(available=expected + reserve, ram=ram)
        assert "cancel" not in scheduler.jobs
        assert job.granted is not None and scheduler.gpu_reserved() == gpu

    # An operation-free root image that really reduces keeps its smaller grant.
    source = replace(source, width=24000, height=6000,
                     metadata=dict(source.metadata, sdr_preview_series_index=None))
    monkeypatch.setattr(library_estimates, "dimensions", lambda path: (24000, 6000))
    assert library_grants.grant_estimate(path, "source", 4_000_000_000, 640) == (6*24000*6000, "", 0)
    source = replace(source, width=w, height=h,
                     rejection=linear_dng.DngRejection("unsupported_layout", "invalid"))
    assert library_grants.grant_estimate(path, "cpu", 4_000_000_000, 640)[2] == 0
    assert library_dng.for_estimate(source) is source


def test_camera_dng_waits_for_import_headroom_even_at_thumbnail_size(tmp_path, monkeypatch):
    from dataclasses import replace
    import tifffile
    from hdr_finisher import library_dng, library_estimates, linear_dng
    from hdr_finisher.resource_preflight import ResourceSnapshot, estimate_resources
    from test_library_dng import inspection

    path = tmp_path / "camera.dng"
    tifffile.imwrite(path, shape=(20, 30), dtype="uint16", photometric=32803)
    w, h = 8000, 6000
    monkeypatch.setattr(library_estimates, "dimensions", lambda path: (w, h))
    estimate = estimate_resources(width=w, height=h, samples=3, bytes_per_sample=2,
        resources=ResourceSnapshot(8 * 1024**3, 3_500_000_000, "test"), full_float_intermediates=2)
    source = linear_dng.LinearDngInspection(linear_dng.DngRoute.UNSUPPORTED_DNG, w, h, 1,
        "uint16", 1, 0, 0, 0, None, inspection().required_opcodes, (), (),
        linear_dng.DngRejection("unsafe_resources", "busy"), estimate,
        linear_dng.DngFingerprint(1, 1, 1, w, h, 1), {})
    monkeypatch.setattr(linear_dng, "inspect_dng", lambda path: source)
    assert library_estimates.estimate_details(path) == (28*w*h, "")
    peak = estimate.conservative_import_peak_bytes
    assert peak > 28*w*h
    for kind in ("source", "cpu"):
        assert library_grants.grant_estimate(path, kind, 4_000_000_000, 640) == (peak, "", 2*1024**3)
    assert library_estimates.source_payload_bound(path, "source", 640, peak, "") == 12*w*h
    assert not library_estimates.source_payload_bound(path, "source", 640, 7*w*h, "")
    with pytest.raises(library_dng.ImportHeadroomChanged):
        library_dng.decoded(path, {})
    source = replace(source, rejection=linear_dng.DngRejection("bad_metadata", "invalid"))
    assert library_estimates.estimate_details(path) == (7*w*h, "")
    assert library_grants.grant_estimate(path, "source", 4_000_000_000, 640)[2] == 0


@pytest.mark.parametrize("promote", [False, True])
def test_selected_reserve_wait_holds_large_background_development(tmp_path, monkeypatch, promote):
    scheduler = Scheduler()
    scheduler.update(available=3_730_000_000, ram=8 * 1024**3)
    monkeypatch.setattr(library_grants, "scheduler", scheduler)
    monkeypatch.delenv("HDR_FINISHER_DESKTOP_SECRET", raising=False)
    # The 42 MP Sony fits by 6 MB. The selected DJI is 15 MB short.
    sizes = {"dji.dng": 1_745_000_000, "sony.arw": 1_724_000_000}
    monkeypatch.setattr(library_grants, "grant_estimate",
                        lambda path, *args: (sizes[Path(path).name], "", 0))
    app = FastAPI()
    router = APIRouter()
    library_grants.add_routes(router, type("Marks", (), {"source_path": staticmethod(Path)})())
    app.include_router(router)
    with TestClient(app) as client, client.websocket_connect("/grants") as window:
        for _ in range(3):
            window.receive_json()
        window.send_json(dict(type="ask", id="dji", path=str(tmp_path / "dji.dng"),
                              priority=80 if promote else 0))
        assert window.receive_json()["reason"] == "system reserve"
        if promote:
            window.send_json(dict(type="priority", id="dji", priority=0))
        window.send_json(dict(type="ask", id="sony", path=str(tmp_path / "sony.arw"), priority=80))
        notice = window.receive_json()
        assert (notice["type"], notice["id"]) == ("waiting", "sony")
        # An ordinary visible grid picture carries the same 'now' class,
        # but lets the waiting filmstrip use otherwise idle space.
        window.send_json(dict(type="priority", id="dji", priority=10))
        notice = window.receive_json()
        assert (notice["type"], notice["id"]) == ("granted", "sony")
