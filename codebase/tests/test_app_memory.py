import os
import subprocess
import sys
from types import SimpleNamespace
import pytest

@pytest.fixture(autouse=True)
def reset_budget(monkeypatch):
    monkeypatch.setattr(app_memory,'_sample',(0,None))
    monkeypatch.setattr(app_memory,'_caches',{})
    monkeypatch.setattr(app_memory,'_reservations',{})
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from hdr_finisher import app_memory
from hdr_finisher.library_marks import LibraryMarks


def test_memory_includes_full_tree_and_reservations(monkeypatch):
    monkeypatch.setenv('HDR_FINISHER_DESKTOP_PID','123')
    roots=[]
    def tree(root):
        roots.append(root)
        return [{'pid':1,'workingSetBytes':1_000_000_000},{'pid':2,'workingSetBytes':app_memory.CEILING-3_000_000_000}]
    monkeypatch.setattr(app_memory,'process_tree',tree)
    monkeypatch.setattr(app_memory,'_reservations',{})
    assert app_memory.snapshot()['totalBytes']==app_memory.CEILING-2_000_000_000
    assert roots==[123]
    assert app_memory.admit('a',700_000_000)['granted']
    assert app_memory.admit('b',700_000_000)['granted']
    assert not app_memory.admit('c',700_000_000)['granted']
    app_memory.admit('a',0,True)
    assert app_memory.admit('b',700_000_000)['granted']
    app_memory.admit('b',0,True)


@pytest.mark.parametrize("platform,gb,model,eligible", [
    ("darwin", 8, b"Mac17,5", True),
    ("darwin", 16, b"Mac17,5", False),
    ("darwin", 8, b"MacBookAir10,1", False),
    ("darwin", 8, None, False),
    ("win32", 8, b"Mac17,5", False),
    ("linux", 8, b"Mac17,5", False),
])
def test_neo_delivery_requires_measured_hardware(monkeypatch, platform, gb, model, eligible):
    def read_model(name, buffer, *args):
        if name != b"hw.model" or model is None:
            return -1
        buffer.value = model
        return 0

    monkeypatch.setattr(app_memory, "sys", SimpleNamespace(platform=platform))
    monkeypatch.setattr(app_memory, "unified_memory", lambda: True)
    monkeypatch.setattr(app_memory, "machine_memory", lambda: gb * 1024**3)
    monkeypatch.setattr(app_memory.ctypes, "CDLL", lambda path: SimpleNamespace(sysctlbyname=read_model))
    assert app_memory.is_8gb_neo() is eligible


def test_unified_profile_counts_grade_and_gates_background_fill(monkeypatch):
    from hdr_finisher.grain_work import background_fill_allowed

    monkeypatch.setenv("HDR_FINISHER_MEMORY_PROFILE", "unified-8gb")
    monkeypatch.setattr(app_memory, "TARGET", app_memory.budgets()[0] - app_memory.WORKING)
    total = 3_200_000_000
    retained = 500_000_000
    pressure = "none"
    monkeypatch.setattr(app_memory, "process_tree", lambda root: [{"workingSetBytes": total}])
    monkeypatch.setattr(app_memory, "system_pressure", lambda: pressure)
    monkeypatch.setattr(app_memory, "grade_bytes_provider", lambda: retained)
    assert app_memory.machine_memory() == 8 * 1024**3
    assert app_memory.snapshot()["unifiedMemory"]
    assert background_fill_allowed()
    assert app_memory.admit("ongoing", 300_000_000)["granted"]
    assert not background_fill_allowed()
    app_memory.admit("ongoing", 0, release=True)
    total = 3_600_000_000
    value = app_memory.snapshot(refresh=True)
    assert value["level"] == "none"
    assert value["gradePressure"] == "moderate"
    assert not background_fill_allowed()
    limit = app_memory.LIMITS
    for share in ("thumbnails", "sharp", "camera", "raw"):
        assert value["caches"][share]["limitBytes"] == limit[share] // 2
    targets = []
    app_memory.register("raw-test", "raw", lambda value: targets.append(value))
    app_memory.report("raw-test", "raw", limit["raw"])
    app_memory.trim_library_shares()
    assert targets == [limit["raw"] // 2]
    retained = 0
    value = app_memory.snapshot()
    assert not value["gradeCacheTrim"]
    for neo in (True, False):
        monkeypatch.setattr(app_memory, "is_8gb_neo", lambda: neo)
        assert app_memory.snapshot()["compactGrainFit"] is neo
    assert value["caches"]["raw"]["limitBytes"] == limit["raw"]
    total = 3_200_000_000
    pressure = "critical"
    app_memory.snapshot(refresh=True)
    assert not background_fill_allowed()


def test_slow_conflict_disk_read_does_not_own_marks_lock(tmp_path,monkeypatch):
    marks=LibraryMarks(tmp_path/'app')
    photo=tmp_path/'photo.png';photo.write_bytes(b'original')
    entered,release=Event(),Event()
    def scan(paths):
        entered.set();assert release.wait(5)
    monkeypatch.setattr(marks.conflicts,'scan',scan)
    with ThreadPoolExecutor(1) as pool:
        task=pool.submit(marks.read,[photo])
        try:
            assert entered.wait(5)
            assert marks._lock.acquire(timeout=.2)
            marks._lock.release()
        finally:release.set()
        assert task.result()['photos'][0]['storage']=='none'


def test_process_sampler_counts_current_process():
    rows=app_memory.process_tree(os.getpid())
    assert any(row['pid']==os.getpid() and row['workingSetBytes']>0 for row in rows)
    if os.name == 'nt':
        assert next(row for row in rows if row['pid']==os.getpid())['privateBytes'] > 0
    heap = app_memory.backend_heap()
    assert heap['pythonAllocatedBlocks'] > 0
    assert heap['liveBytes'] is None or heap['liveBytes'] >= 0

def test_recovery_disk_publication_does_not_own_marks_lock(tmp_path,monkeypatch):
    import hdr_finisher.library_membership as module
    from test_library_membership import library
    folder,photos,browser,marks,index=library(tmp_path)
    entered,release=Event(),Event()
    original=module.atomic_json
    def slow(path,value):
        entered.set();assert release.wait(5)
        return original(path,value)
    monkeypatch.setattr(module,'atomic_json',slow)
    index.membership._saved=None
    with ThreadPoolExecutor(1) as pool:
        task=pool.submit(index.membership.reconcile,[str(photos[0])])
        try:
            assert entered.wait(5)
            assert marks._lock.acquire(timeout=.2)
            marks._lock.release()
        finally:release.set()
        task.result()


def test_one_source_can_progress_above_parallel_admission_floor(monkeypatch):
    monkeypatch.setattr(app_memory,'process_tree',lambda root:[{'pid':1,'workingSetBytes':app_memory.CEILING-1_100_000_000}])
    monkeypatch.setattr(app_memory,'_reservations',{})
    assert app_memory.admit('visible',700_000_000)['granted']
    assert not app_memory.admit('nearby',700_000_000)['granted']
    app_memory.admit('visible',0,True)


def test_status_database_reads_do_not_own_marks_lock(tmp_path,monkeypatch):
    marks=LibraryMarks(tmp_path/'app')
    entered,release=Event(),Event()
    query=marks._query
    def slow(statement,*args):
        entered.set();assert release.wait(5)
        return query(statement,*args)
    monkeypatch.setattr(marks,'_query',slow)
    with ThreadPoolExecutor(1) as pool:
        task=pool.submit(marks.writer.status)
        try:
            assert entered.wait(5)
            assert marks._lock.acquire(timeout=.2)
            marks._lock.release()
        finally:release.set()
        assert task.result()['waiting']==0


@pytest.mark.parametrize("platform", ["darwin", "linux", "windows-unified"])
def test_fixed_shares_and_small_machine_ceiling(monkeypatch, platform):
    windows = platform == "windows-unified"
    monkeypatch.setattr(app_memory, "os", SimpleNamespace(name="nt" if windows else "posix", environ=os.environ))
    monkeypatch.setattr(app_memory, "sys", SimpleNamespace(platform="win32" if windows else platform))
    if windows:
        monkeypatch.setenv("HDR_FINISHER_MEMORY_PROFILE", "unified-8gb")
    else:
        monkeypatch.delenv("HDR_FINISHER_MEMORY_PROFILE", raising=False)
    ceiling,shares=app_memory.budgets(64*1024**3)
    assert ceiling==4_000_000_000
    assert shares['raw']==768_000_000
    assert shares['handoff']==256_000_000
    assert shares['working']==600_000_000
    small,cache=app_memory.budgets(8*1024**3)
    assert small==4_000_000_000
    assert cache['working']==shares['working']
    assert cache['thumbnails']==shares['thumbnails']
    assert cache == shares
    minimum, clamped = app_memory.budgets(8*1024**3, chosen=2_500_000_000)
    assert minimum == 4_000_000_000
    assert clamped == shares
    assert app_memory.memory_options(8*1024**3)['maximumBytes'] == 8*1024**3 - 2_000_000_000
    assert app_memory.memory_options(3*1024**3)['defaultBytes'] == 4_000_000_000
    raised, raised_shares = app_memory.budgets(8*1024**3, chosen=6_000_000_000)
    assert raised == 6_000_000_000
    assert raised_shares == dict(thumbnails=512*1024**2, sharp=1_167_096_247,
                                camera=145_887_030, raw=1_750_644_371,
                                handoff=583_548_123, working=600_000_000)
    for gib in (8, 16, 32, 64):
        options = app_memory.memory_options(gib*1024**3)
        assert options['minimumBytes'] == options['defaultBytes'] == 4_000_000_000
        assert options['maximumBytes'] == gib*1024**3 - max(2_000_000_000, (gib*1024**3)//10)


def test_windows_default_keeps_existing_cache_shares(monkeypatch):
    monkeypatch.delenv("HDR_FINISHER_MEMORY_PROFILE", raising=False)
    monkeypatch.setattr(app_memory, "os", SimpleNamespace(name="nt", environ=os.environ))
    ram = 16 * 1024**3
    options = app_memory.memory_options(ram)
    assert options == dict(minimumBytes=6_000_000_000, defaultBytes=6_000_000_000,
                          maximumBytes=ram-2_000_000_000, ramBytes=ram)
    default, shares = app_memory.budgets(ram)
    assert (default, shares) == (6_000_000_000, {
        "thumbnails": 512 * 1024**2, "sharp": 512_000_000, "camera": 64_000_000,
        "raw": 768_000_000, "handoff": 256_000_000, "working": 600_000_000,
    })
    assert app_memory.budgets(ram, chosen=4_000_000_000) == (default, shares)
    raised, raised_shares = app_memory.budgets(ram, chosen=8_000_000_000)
    assert raised == 8_000_000_000
    assert raised_shares['thumbnails'] == shares['thumbnails']
    assert raised_shares['raw'] > shares['raw']


@pytest.mark.windows_only
@pytest.mark.skipif(os.name != "nt", reason="Windows private commit and EmptyWorkingSet")
def test_windows_child_commit_survives_working_set_trim(monkeypatch):
    size = 128 * 1024**2
    child_script = """
import ctypes, os, sys
from ctypes import wintypes

kernel = ctypes.WinDLL("kernel32", use_last_error=True)
kernel.GetCurrentProcess.restype = wintypes.HANDLE
kernel.VirtualAlloc.argtypes = [ctypes.c_void_p, ctypes.c_size_t, wintypes.DWORD, wintypes.DWORD]
kernel.VirtualAlloc.restype = ctypes.c_void_p
trim = ctypes.WinDLL("psapi", use_last_error=True).EmptyWorkingSet
trim.argtypes = [wintypes.HANDLE]
process = kernel.GetCurrentProcess()
size = int(sys.argv[1])

print(os.getpid(), flush=True)
input()
memory = kernel.VirtualAlloc(None, size, 0x3000, 4)  # Reserve and commit private read/write pages.
if not memory:
    raise ctypes.WinError(ctypes.get_last_error())
ctypes.memset(memory, 1, size)
print("allocated", flush=True)
input()
if not trim(process):
    raise ctypes.WinError(ctypes.get_last_error())
print("trimmed", flush=True)
sys.stdin.readline()
"""
    monkeypatch.setenv("HDR_FINISHER_DESKTOP_PID", str(os.getpid()))
    with subprocess.Popen([sys.executable, "-u", "-c", child_script, str(size)],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as child:
        def sample():
            value = app_memory.snapshot(refresh=True)
            assert value["measurement"] == "private-commit"
            assert value["totalBytes"] == sum(row["privateBytes"] for row in value["processes"])
            return next(row for row in value["processes"] if row["pid"] == child_pid)
        def advance():
            child.stdin.write("\n")
            child.stdin.flush()
        try:
            child_pid = int(child.stdout.readline())
            before = sample()
            advance()
            assert child.stdout.readline().strip() == "allocated"
            after = sample()
            advance()
            assert child.stdout.readline().strip() == "trimmed"
            trimmed = sample()
        finally:
            child.stdin.close()
            child.wait(timeout=10)
        # Allow 1 MiB for interpreter/pipe allocations around the handshake.
        assert after["chargedBytes"] - before["chargedBytes"] == pytest.approx(size, abs=1024**2)
        assert trimmed["chargedBytes"] == pytest.approx(after["chargedBytes"], abs=1024**2)
        assert trimmed["workingSetBytes"] < after["workingSetBytes"] - size//2
        assert trimmed["peakPrivateBytes"] >= after["privateBytes"]
        print(f"Child commit bytes: {before['chargedBytes']} before, "
              f"{after['chargedBytes']} allocated, {trimmed['chargedBytes']} trimmed. "
              f"Working set: {after['workingSetBytes']} to {trimmed['workingSetBytes']} bytes.")


def test_snapshot_sums_process_charges_and_limits_aggregate_cache(monkeypatch):
    monkeypatch.setattr(app_memory,'process_tree',lambda root:[dict(pid=1,workingSetBytes=200,chargedBytes=150),dict(pid=2,workingSetBytes=200,chargedBytes=150)])
    assert app_memory.snapshot()['totalBytes']==300
    assert app_memory.claim('a','handoff',200_000_000)
    assert not app_memory.claim('b','handoff',100_000_000)
    assert app_memory.claim('a','handoff',0)
    assert app_memory.claim('b','handoff',100_000_000)


def test_pressure_trims_old_entries_to_half_then_zero():
    class Cache:
        def __init__(self):self.bytes=100
        def trim(self,target):self.bytes=target;app_memory.claim('cache','camera',target)
    cache=Cache();app_memory.register('cache','camera',cache.trim)
    assert app_memory.claim('cache','camera',100)
    app_memory.reclaim('moderate');assert cache.bytes==50
    app_memory.reclaim('critical');assert cache.bytes==0


def test_parallel_work_uses_free_total_without_reclaiming_pictures(monkeypatch):
    monkeypatch.setattr(app_memory,'process_tree',lambda root:[{'pid':1,'workingSetBytes':1_800_000_000}])
    monkeypatch.setattr(app_memory,'system_pressure',lambda:'none')
    monkeypatch.setattr(app_memory,'_waiting_until',0)
    assert app_memory.admit('drawing',app_memory.WORKING)['granted']
    assert app_memory.admit('queued',app_memory.WORKING)['granted']
    assert app_memory.admit('third',app_memory.WORKING)['granted']
    assert not app_memory.snapshot()['reclaim']


def test_refused_admission_is_not_memory_pressure(monkeypatch):
    # 2 GB measured is under the target; a request too big for the ceiling is
    # refused, and that refusal alone must not report pressure or a reclaim.
    monkeypatch.setattr(app_memory,'process_tree',lambda root:[{'pid':1,'workingSetBytes':2_000_000_000}])
    monkeypatch.setattr(app_memory,'system_pressure',lambda:'none')
    assert not app_memory.admit('huge',app_memory.CEILING)['granted']
    value=app_memory.snapshot()
    assert value['waiting'] and value['level']=='none'
    assert not value['budgetPressure'] and not value['reclaim']


def test_pressure_level_comes_from_measurement_and_os_only(monkeypatch):
    level=app_memory.pressure_level
    assert level(app_memory.TARGET)=='none'
    assert level(app_memory.TARGET+1)=='moderate'
    # Over our own ceiling stays moderate: pictures dropped then can't be remade.
    assert level(app_memory.CEILING+1_000_000_000)=='moderate'
    assert level(0,'moderate')=='moderate'
    assert level(0,'critical')=='critical'
    monkeypatch.setattr(app_memory,'process_tree',lambda root:[{'pid':1,'workingSetBytes':app_memory.TARGET+1}])
    monkeypatch.setattr(app_memory,'system_pressure',lambda:'none')
    monkeypatch.setattr(app_memory,'_waiting_until',0)
    value=app_memory.snapshot(refresh=True)
    assert value['level']=='moderate' and value['reclaim'] and not value['waiting']


def test_grade_sessions_share_working_room_and_pressure_discards_frames(monkeypatch):
    import numpy as np
    from hdr_finisher.render_cache import SessionRenderCache
    from hdr_finisher.models import AdjustmentState, PreviewKind
    monkeypatch.setattr(app_memory, 'LIMITS', dict(app_memory.LIMITS, working=130_000))
    a = SessionRenderCache(np.full((64,64,3), .18, dtype=np.float32), None)
    b = SessionRenderCache(np.full((64,64,3), .18, dtype=np.float32), None)
    a.adjusted_frame(AdjustmentState(), PreviewKind.HDR, 256)
    b.adjusted_frame(AdjustmentState(), PreviewKind.HDR, 256)
    assert 0 < app_memory.cache_snapshot()['working']['bytes'] <= 130_000
    app_memory.reclaim('critical')
    assert app_memory.cache_snapshot()['working']['bytes'] == 0
    assert not a._frames and not b._frames
    assert a.adjusted_frame(AdjustmentState(), PreviewKind.HDR, 256).shape == (64,64,3)


def test_jobs_do_not_evict_grade_cache_when_total_has_room(monkeypatch):
    monkeypatch.setattr(app_memory,'process_tree',lambda root:[dict(pid=1,workingSetBytes=1_800_000_000)])
    class Cache:
        def trim(self,target):
            pytest.fail("Free total RAM must preserve retained Grade levels")
    cache=Cache()
    app_memory.register('grade','working',cache.trim)
    assert app_memory.claim('grade','working',100_000_000)
    assert app_memory.admit('first',700_000_000)['granted']
    assert app_memory.admit('second',700_000_000)['granted']
    assert app_memory.admit('first',700_000_000)['granted']
    assert app_memory.cache_snapshot()['working']['bytes']==100_000_000


def test_concurrent_memory_requests_share_one_process_census(monkeypatch):
    entered, release = Event(), Event()
    calls = []
    def tree(root):
        calls.append(root); entered.set()
        assert release.wait(2)
        return [dict(pid=1, workingSetBytes=100)]
    monkeypatch.setattr(app_memory, 'process_tree', tree)
    with ThreadPoolExecutor(8) as pool:
        first = pool.submit(app_memory.snapshot)
        assert entered.wait(2)
        rest = [pool.submit(app_memory.snapshot) for _ in range(7)]
        release.set()
        assert all(task.result(timeout=2)['totalBytes'] == 100 for task in [first, *rest])
    assert len(calls) == 1


@pytest.fixture
def memory_app(tmp_path, monkeypatch):
    from fastapi import FastAPI
    from hdr_finisher.library_api import create_library_router
    from hdr_finisher.library_worker import LibraryWorker
    from hdr_finisher.media_browser import MediaBrowserStore

    monkeypatch.setattr(app_memory, 'process_tree', lambda root: [dict(pid=1, workingSetBytes=100)])
    worker = LibraryWorker(tmp_path)
    monkeypatch.setattr(worker, '_send', lambda command: None)
    app = FastAPI()
    app.include_router(create_library_router(worker, MediaBrowserStore(tmp_path)))
    return app


def test_memory_endpoint_answers_while_default_request_workers_are_full(memory_app):
    import asyncio
    import anyio
    import httpx
    async def run():
        limiter = anyio.to_thread.current_default_thread_limiter()
        previous = limiter.total_tokens
        limiter.total_tokens = 1
        entered, release = Event(), Event()
        def blocked():
            entered.set(); assert release.wait(2)
        task = asyncio.create_task(anyio.to_thread.run_sync(blocked))
        try:
            assert await asyncio.to_thread(entered.wait, 2)
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=memory_app), base_url='http://test') as client:
                sample = await asyncio.wait_for(client.get('/api/library/memory'), .5)
                assert sample.json()['totalBytes'] == 100
        finally:
            release.set()
            try:
                await task
            finally:
                limiter.total_tokens = previous
    asyncio.run(run())


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_memory_endpoint_answers_during_coalesced_slow_reclaim(memory_app, monkeypatch):
    import asyncio
    import httpx
    entered, release = Event(), Event()
    calls = []
    def reclaim(level):
        calls.append(level); entered.set(); assert release.wait(3)
    monkeypatch.setattr(app_memory, 'reclaim', reclaim)
    async def run():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=memory_app), base_url='http://test') as client:
            try:
                result = await asyncio.wait_for(client.post('/api/library/memory-reclaim', json={}), .5)
                assert result.json() == {'reclaiming': True}
                assert await asyncio.to_thread(entered.wait, 2)
                for _ in range(5):
                    assert (await client.post('/api/library/memory-reclaim', json={})).is_success
                sample = await asyncio.wait_for(client.get('/api/library/memory'), .5)
                assert sample.json()['totalBytes'] == 100
                assert calls == ['moderate']
            finally:
                release.set()
                await asyncio.sleep(.05)
    asyncio.run(run())


@pytest.mark.parametrize("has_headroom", [False, True])
def test_refresh_after_scratch_rechecks_existing_admission(monkeypatch, has_headroom):
    size = 1_000_000
    before = app_memory.TARGET
    after = before - 2 * size if has_headroom else before
    monkeypatch.setattr(app_memory, "_sample", (0, [{"workingSetBytes": before}]))
    monkeypatch.setattr(app_memory, "process_tree", lambda root: [{"workingSetBytes": after}])
    assert not app_memory.claim("preview", "working", size)
    assert app_memory.refresh_after_scratch(size) == (before, after)
    assert app_memory.claim("preview", "working", size) is has_headroom
    if has_headroom:
        assert app_memory.refresh_after_scratch(size) is None


def test_memory_reader_uses_completed_census_during_refresh(monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    import time
    entered, release = Event(), Event()
    old = [dict(pid=1, workingSetBytes=100, chargedBytes=100)]
    monkeypatch.setattr(app_memory, '_sample', (0, old))
    monkeypatch.setattr(app_memory, 'system_pressure', lambda: 'none')
    def census(root):
        entered.set()
        assert release.wait(2)
        return [dict(pid=1, workingSetBytes=200, chargedBytes=200)]
    monkeypatch.setattr(app_memory, 'process_tree', census)
    with ThreadPoolExecutor() as pool:
        future = pool.submit(app_memory.snapshot, refresh=True)
        try:
            assert entered.wait(1)
            started = time.monotonic()
            assert app_memory.snapshot()['totalBytes'] == 100
            assert time.monotonic() - started < .5
        finally: release.set()
        assert future.result()['totalBytes'] == 200


def test_memory_telemetry_does_not_start_a_slow_census(monkeypatch):
    monkeypatch.setattr(app_memory, '_sample', (0, [dict(workingSetBytes=100)]))
    monkeypatch.setattr(app_memory, 'system_pressure', lambda: 'none')
    def forbidden(root):
        raise AssertionError('Telemetry must use the scheduler census')
    monkeypatch.setattr(app_memory, 'process_tree', forbidden)
    assert app_memory.snapshot(cached_only=True)['totalBytes'] == 100


def test_waiting_job_reclamation_releases_decoded_caches_without_camera_or_visible_surfaces(monkeypatch):
    from hdr_finisher import app_memory
    monkeypatch.setattr(app_memory, "_caches", {})
    calls = []
    for share in ("raw", "handoff", "working", "camera", "thumbnails", "sharp"):
        app_memory.register(share, share, lambda target, share=share: calls.append((share, target)))
        app_memory.report(share, share, 100)
    app_memory.reclaim("shortage")
    assert calls == [("raw", 0), ("handoff", 0), ("working", 0)]


def test_shortage_releases_only_needed_bytes_and_stops_before_next_owner(monkeypatch):
    from hdr_finisher import app_memory
    monkeypatch.setattr(app_memory, "_caches", {})
    released = []
    def owner(name, share, size):
        def trim(target):
            released.append((name, target))
            app_memory.report(name, share, target)
        app_memory.register(name, share, trim)
        app_memory.report(name, share, size)
        return trim
    callbacks = [owner("raw", "raw", 500), owner("working", "working", 200)]
    assert app_memory.reclaim("shortage", 100) == 100
    assert released == [("working", 100)]
    assert app_memory.cache_snapshot()["raw"]["bytes"] == 500


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_memory_polls_never_wait_for_grade_lock(tmp_path, monkeypatch):
    import asyncio, httpx, time
    import numpy as np
    from types import SimpleNamespace
    from fastapi import FastAPI
    from hdr_finisher.sessions import SessionStore
    from hdr_finisher.render_cache import SessionRenderCache
    from hdr_finisher.library_api import create_library_router
    from hdr_finisher.library_worker import LibraryWorker
    from hdr_finisher.media_browser import MediaBrowserStore
    store = SessionStore()
    pixels = np.ones((4, 4, 3), dtype=np.float32)
    session = SimpleNamespace(image=pixels, retouch_original=pixels, sdr_reference_image=None,
                              source=SimpleNamespace(filename='test.raw'), to_payload=lambda: None,
                              render_cache=SessionRenderCache(pixels, None),
                              owns_source_path=False, retouch_worker=None)
    store.activate_session(session)
    assert store._retained_session_bytes() == pixels.nbytes
    monkeypatch.setattr(app_memory, 'grade_bytes_provider', store._retained_session_bytes)
    monkeypatch.setattr(app_memory, 'process_tree', lambda root: [dict(pid=1, workingSetBytes=100)])
    worker = LibraryWorker(tmp_path)
    app = FastAPI(); app.include_router(create_library_router(worker, MediaBrowserStore(tmp_path)))
    entered, release = Event(), Event()
    def hold():
        with store._lock:
            entered.set(); assert release.wait(5)
    async def run():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test') as client:
            for _ in range(8):
                at = time.monotonic()
                response = await asyncio.wait_for(client.get('/api/library/memory'), .5)
                assert response.is_success
                assert response.json()['gradeBytes'] == pixels.nbytes
                assert time.monotonic()-at < .5
                await asyncio.sleep(.3)
    with ThreadPoolExecutor(1) as pool:
        task = pool.submit(hold)
        try:
            assert entered.wait(1)
            asyncio.run(run())
        finally: release.set()
        task.result()
    store.clear()
    assert store._retained_session_bytes() == 0


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_memory_endpoint_coalesces_a_stuck_sample(tmp_path, monkeypatch):
    import asyncio, httpx
    from fastapi import FastAPI
    from hdr_finisher.library_api import create_library_router
    from hdr_finisher.library_worker import LibraryWorker
    from hdr_finisher.media_browser import MediaBrowserStore
    entered, release = Event(), Event()
    calls = []
    def sample(**kwargs):
        calls.append(1)
        if len(calls)>1: entered.set(); assert release.wait(4)
        return {'totalBytes': 100, 'gradeCacheTrim': False}
    monkeypatch.setattr(app_memory, 'snapshot', sample)
    app = FastAPI(); app.include_router(create_library_router(LibraryWorker(tmp_path), MediaBrowserStore(tmp_path)))
    async def run():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test') as client:
            try:
                assert (await client.get('/api/library/memory')).json()['totalBytes'] == 100
                for _ in range(10):
                    assert (await asyncio.wait_for(client.get('/api/library/memory'), .3)).is_success
                    await asyncio.sleep(.01)
                assert entered.is_set()
                assert len(calls) == 2
            finally:
                release.set(); await asyncio.sleep(.05)
    asyncio.run(run())


def test_loop_lag_heartbeat_reports_delayed_loop(monkeypatch):
    import asyncio, time
    from hdr_finisher import library_api
    logs = []
    monkeypatch.setattr(library_api, 'log', lambda stage, **fields: logs.append((stage, fields)))
    async def run():
        task = asyncio.create_task(library_api.loop_lag_heartbeat())
        try:
            await asyncio.sleep(.02)
            time.sleep(.4)
            await asyncio.sleep(.02)
        finally:
            task.cancel(); await asyncio.gather(task, return_exceptions=True)
    asyncio.run(run())
    assert len(logs) == 1
    assert logs[0][0] == 'event_loop_lag'
    assert logs[0][1]['lag_ms'] > 250


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_preview_acceptance_does_not_block_memory_poll(tmp_path, monkeypatch):
    import asyncio, httpx
    from fastapi import FastAPI
    from hdr_finisher.library_api import create_library_router
    from hdr_finisher.library_worker import LibraryWorker
    from hdr_finisher.media_browser import MediaBrowserStore
    from hdr_finisher.library_live import LivePictures
    from hdr_finisher.library_pictures import LibraryPictureCache
    photo = tmp_path/'test.raw'; photo.write_bytes(b'test')
    entered, release = Event(), Event()
    def accept(self, result):
        entered.set(); assert release.wait(3)
    monkeypatch.setattr(LivePictures, 'document', lambda *args, **kwargs: None)
    monkeypatch.setattr(LivePictures, 'describe', lambda *args: {'key': 'accepted'})
    monkeypatch.setattr(LibraryPictureCache, 'cached', lambda *args: {'key': 'cached'})
    monkeypatch.setattr(LibraryPictureCache, 'accept_transient', accept)
    monkeypatch.setattr(app_memory, 'process_tree', lambda root: [dict(pid=1, workingSetBytes=100)])
    app = FastAPI(); app.include_router(create_library_router(LibraryWorker(tmp_path), MediaBrowserStore(tmp_path)))
    async def run():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test') as client:
            task = asyncio.create_task(client.post('/api/library/live-scene', json={'path':str(photo), 'edge':640}))
            try:
                for _ in range(100):
                    if entered.is_set(): break
                    await asyncio.sleep(.005)
                assert entered.is_set()
                response = await asyncio.wait_for(client.get('/api/library/memory'), .5)
                assert response.is_success
            finally: release.set()
            assert (await task).json()['key'] == 'accepted'
    asyncio.run(run())


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_memory_controller_and_scheduler_do_not_wait_for_album_marks_lock(tmp_path, monkeypatch):
    """A slow album owner must not hold up the independent memory lane."""
    import asyncio
    import httpx
    from types import SimpleNamespace
    from fastapi import FastAPI
    from hdr_finisher import library_api, library_grants
    from hdr_finisher.library_scheduler import Scheduler
    from hdr_finisher.library_worker import LibraryWorker
    from hdr_finisher.media_browser import MediaBrowserStore

    marks = LibraryMarks(tmp_path)
    monkeypatch.setattr(library_api, 'LibraryMarks', lambda root: marks)
    scheduler = Scheduler()
    monkeypatch.setattr(library_grants, 'scheduler', scheduler)
    monkeypatch.setattr(app_memory, 'process_tree', lambda root: [dict(pid=1, workingSetBytes=100)])
    monkeypatch.setattr(app_memory, 'system_pressure', lambda: 'none')
    monkeypatch.setattr(library_grants, 'detect_memory_resources', lambda: SimpleNamespace(
        available_ram_bytes=20_000_000_000, total_ram_bytes=32_000_000_000))
    app = FastAPI()
    app.include_router(library_api.create_library_router(LibraryWorker(tmp_path), MediaBrowserStore(tmp_path)))
    entered, release = Event(), Event()

    def hold_album_lock():
        with marks._lock:
            entered.set()
            assert release.wait(5)

    async def run():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test') as client:
            # Exercise a fresh census and actual grant admission, not only a
            # successful HTTP response backed by an old sample.
            await asyncio.wait_for(asyncio.to_thread(library_grants.Runtime().sample), 1)
            job = scheduler.ask('album-memory-test', 'window', 'test.jpg', 'quick', 64_000_000, 'now')
            assert job.granted is not None
            for _ in range(3):
                response = await asyncio.wait_for(client.get('/api/library/memory'), 1)
                assert response.is_success
                assert response.json()['totalBytes'] == 100
                assert response.json()['level'] == 'none'
            scheduler.finish(job.id)

    with ThreadPoolExecutor(1) as pool:
        owner = pool.submit(hold_album_lock)
        try:
            assert entered.wait(1)
            asyncio.run(run())
        finally:
            release.set()
        owner.result()


@pytest.mark.parametrize("unreadable_live", [False, True])
def test_mac_sampler_skips_exited_children_but_rejects_unreadable_live(monkeypatch, unreadable_live):
    import ctypes
    import errno
    import subprocess
    from types import SimpleNamespace
    # A zombie can return EPERM from libproc, while still listed by ps.
    rows = "100 1 S app\n101 100 Z <defunct>\n102 100 S helper with spaces\n"
    monkeypatch.setattr(subprocess, "check_output", lambda *args, **kwargs: rows)
    queried = []
    def rusage(pid, flavor, pointer):
        queried.append(pid)
        assert pid != 101, "An exited child must not invalidate the census"
        if pid == 102 and unreadable_live:
            ctypes.set_errno(errno.EPERM)
            return -1
        pointer._obj.resident = 10
        pointer._obj.footprint = 20
        return 0
    monkeypatch.setattr(ctypes, "CDLL", lambda *args, **kwargs: SimpleNamespace(proc_pid_rusage=rusage))
    if unreadable_live:
        with pytest.raises(OSError, match="memory gate unavailable"):
            app_memory.mac_process_tree(100)
    else:
        result = app_memory.mac_process_tree(100)
        assert {row["pid"] for row in result} == {100, 102}
        assert sum(row["chargedBytes"] for row in result) == 40
        assert next(row for row in result if row["pid"] == 102)["name"] == "helper with spaces"
    assert 101 not in queried


def test_memory_transports_order_caps_even_with_same_process_sample(tmp_path, monkeypatch):
    import asyncio
    import httpx
    from fastapi import FastAPI
    from hdr_finisher.library_api import create_library_router
    from hdr_finisher.library_worker import LibraryWorker
    from hdr_finisher.media_browser import MediaBrowserStore

    monkeypatch.setenv("HDR_FINISHER_MEMORY_PROFILE", "unified-8gb")
    monkeypatch.setattr(app_memory, "_sample", (123, []))
    monkeypatch.setattr(app_memory, "system_pressure", lambda: "none")
    held = 0
    monkeypatch.setattr(app_memory, "grade_bytes_provider", lambda: held)
    entered, release = Event(), Event()
    real_snapshot = app_memory.snapshot

    def snapshot(**kwargs):
        result = real_snapshot(**kwargs)
        if kwargs.get("refresh") is False:
            entered.set()
            assert release.wait(5)
        return result

    monkeypatch.setattr(app_memory, "snapshot", snapshot)
    app = FastAPI()
    app.include_router(create_library_router(LibraryWorker(tmp_path), MediaBrowserStore(tmp_path)))

    async def check():
        nonlocal held
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            desktop = asyncio.create_task(client.get("/api/library/memory"))
            try:
                assert await asyncio.to_thread(entered.wait, 4)
                held = app_memory.LARGE_GRADE_BYTES
                report = (await client.post("/api/library/memory-report", json={"sharp": 0})).json()
            finally:
                release.set()
                relay = (await desktop).json()
            assert relay["sampleId"] == report["sampleId"] == 123
            assert relay["cacheRevision"] < report["cacheRevision"]
            assert relay["caches"]["sharp"]["limitBytes"] == app_memory.LIMITS["sharp"]
            assert report["caches"]["sharp"]["limitBytes"] == app_memory.LIMITS["sharp"] // 2

    asyncio.run(check())


def test_desktop_gets_current_pressure_on_the_first_poll(tmp_path, monkeypatch):
    import asyncio
    import httpx
    from fastapi import FastAPI
    from hdr_finisher.library_api import create_library_router
    from hdr_finisher.library_worker import LibraryWorker
    from hdr_finisher.media_browser import MediaBrowserStore

    monkeypatch.setattr(app_memory, '_sample', (123, [dict(workingSetBytes=100)]))
    level = 'none'
    monkeypatch.setattr(app_memory, 'system_pressure', lambda: level)
    app = FastAPI()
    app.include_router(create_library_router(LibraryWorker(tmp_path), MediaBrowserStore(tmp_path)))

    async def run():
        nonlocal level
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test') as client:
            for level in ('none', 'moderate', 'critical', 'none'):
                response = (await client.get('/api/library/memory')).json()
                assert response['sampleId'] == 123
                assert response['pressure'] == response['gradePressure'] == response['level'] == level
    asyncio.run(run())


def test_fresh_grade_census_cannot_be_satisfied_by_inflight_telemetry(tmp_path, monkeypatch):
    import asyncio
    import httpx
    from fastapi import FastAPI
    from hdr_finisher.library_api import create_library_router
    from hdr_finisher.library_worker import LibraryWorker
    from hdr_finisher.media_browser import MediaBrowserStore

    entered, release = Event(), Event()
    calls = []

    def sample(*, refresh, cached_only):
        calls.append(refresh)
        if cached_only:
            entered.set()
            assert release.wait(3)
        return dict(totalBytes=200 if refresh else 100, gradeCacheTrim=False)

    monkeypatch.setattr(app_memory, 'snapshot', sample)
    app = FastAPI()
    app.include_router(create_library_router(LibraryWorker(tmp_path), MediaBrowserStore(tmp_path)))

    async def run():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test') as client:
            desktop = asyncio.create_task(client.get('/api/library/memory'))
            try:
                assert await asyncio.to_thread(entered.wait, 2)
                refresh = [asyncio.create_task(client.get('/api/library/memory?fresh=true')) for _ in range(2)]
                await asyncio.sleep(0)
            finally:
                release.set()
            responses = await asyncio.gather(desktop, *refresh)
            assert [r.json()['totalBytes'] for r in responses] == [100, 200, 200]
            assert calls == [False, True]
    asyncio.run(run())


def test_shared_reserve_limits_new_work_and_keeps_renewals(monkeypatch):
    from hdr_finisher import resource_preflight
    gb = 1_000_000_000
    monkeypatch.setattr(app_memory, 'unified_memory', lambda: True)
    monkeypatch.setattr(app_memory, 'CEILING', 4*gb)
    monkeypatch.setattr(app_memory, 'process_tree', lambda root: [dict(workingSetBytes=gb)])
    available = 2_800_000_000
    monkeypatch.setattr(resource_preflight, 'detect_memory_resources',
                        lambda: resource_preflight.ResourceSnapshot(8*gb, available, 'test'))
    assert app_memory.admit('transfer', 300_000_000)['granted']
    assert not app_memory.admit('later', 500_000_001)['granted']
    assert app_memory.admit('later', gb, minimum=500_000_000)['grantedBytes'] == 500_000_000
    available = 1_270_000_000
    assert app_memory.admit('transfer', 300_000_000)['granted']
    assert not app_memory.admit('other', 1)['granted']
    assert app_memory.snapshot()['reservedBytes'] == 800_000_000
    available = 6*gb
    assert app_memory.admit('later', 3*gb, minimum=1, refresh=True)['grantedBytes'] == 2_700_000_000
