from __future__ import annotations

from concurrent.futures import CancelledError
import os
from pathlib import Path
from threading import Event
import time

import pytest
from PIL import Image

from hdr_finisher.library_worker import LibraryWorker
from hdr_finisher.media_browser import MediaBrowserError, MediaBrowserStore


@pytest.fixture
def worker(tmp_path):
    helper = LibraryWorker(tmp_path / "cache")
    try:
        yield helper
    finally:
        helper.close()


def source(tmp_path, name="photo.png", color=(80, 120, 160)):
    output = tmp_path / name
    Image.new("RGB", (320, 160), color).save(output)
    return output


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_thumbnail_runs_in_low_priority_process_and_cache_survives_pause(worker, tmp_path, monkeypatch):
    image = source(tmp_path)
    browser = MediaBrowserStore(worker.root, thumbnail_worker=worker)
    monkeypatch.setattr("hdr_finisher.media_browser._read_thumbnail_source",
                        lambda *a, **k: pytest.fail("Thumbnail decoded in grading process"))
    output = browser.thumbnail(str(image), 128)
    assert output.is_file()
    assert Image.open(output).size == (128, 64)
    assert worker.info["pid"] != os.getpid()
    assert worker.info["priority"] in {"below_normal", "nice_10"}
    assert worker.info["decode_workers"] >= 1
    assert worker.info["decode_workers"] * worker.info["native_threads"] <= (os.cpu_count() or 1)
    worker.pause("grading", True)
    assert browser.thumbnail(str(image), 128) == output
    worker.pause("grading", False)


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_paused_jobs_prioritize_visible_work_and_cancel_without_decoding(worker, tmp_path):
    worker.pause("grading", True)
    worker.pause("export", True)
    background = source(tmp_path, "background.png")
    visible = source(tmp_path, "visible.png")
    cancelled = source(tmp_path, "cancelled.png")
    order = []
    _one, first = worker.submit_thumbnail(str(background), priority=100)
    _two, second = worker.submit_thumbnail(str(visible), priority=10)
    third_id, third = worker.submit_thumbnail(str(cancelled), priority=1)
    first.add_done_callback(lambda f: order.append("background"))
    second.add_done_callback(lambda f: order.append("visible"))
    assert worker.cancel(third_id)
    assert third.cancelled()
    assert not worker.cancel(third_id)
    worker.pause("grading", False)
    time.sleep(0.15)
    assert not first.done() and not second.done()  # Export still holds its pause.
    worker.pause("export", False)
    assert second.result(timeout=10).is_file()
    assert first.result(timeout=10).is_file()
    deadline = time.monotonic() + 1
    while len(order) < 2 and time.monotonic() < deadline:
        time.sleep(0.01)
    assert set(order) == {"visible", "background"}
    assert len(list((worker.root / "thumbnails").glob("*.jpg"))) == 2


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_waiting_thumbnail_observes_import_cancellation(worker, tmp_path):
    worker.pause("grading", True)
    cancelled = Event()
    cancelled.set()
    with pytest.raises(CancelledError):
        worker.thumbnail(str(source(tmp_path)), cancel_event=cancelled)
    assert not worker._pending


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_worker_reports_decode_errors_and_continues(worker, tmp_path):
    broken = tmp_path / "broken.jpg"
    broken.write_bytes(b"not an image")
    with pytest.raises(MediaBrowserError):
        worker.thumbnail(str(broken))
    assert worker.thumbnail(str(source(tmp_path))).is_file()


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_process_failure_restarts_and_recovers_pending_jobs(worker, tmp_path, capsys):
    worker.pause("grading", True)
    _job_id, future = worker.submit_thumbnail(str(source(tmp_path)))
    old = worker._process
    old.terminate()
    old.join(timeout=5)
    deadline = time.monotonic() + 10
    while worker.status()["restarts"] < 1 and time.monotonic() < deadline:
        time.sleep(.05)
    worker.start()
    assert worker.status()["restarts"] == 1
    assert worker.status()["paused"]
    assert not future.done()
    worker.pause("grading", False)
    assert future.result(timeout=10).is_file()
    assert worker.info["pid"] != old.pid
    logs = capsys.readouterr().err
    assert "helper_stopped" in logs and "helper_restart" in logs


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_close_stops_process_and_cancels_pending_work(worker, tmp_path):
    worker.pause("grading", True)
    _job_id, future = worker.submit_thumbnail(str(source(tmp_path)))
    worker.close()
    assert future.cancelled()
    assert not worker._process.is_alive()
    worker.close()


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_paused_http_thumbnail_releases_connection_and_retries(worker, tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from hdr_finisher import main
    monkeypatch.setattr(main, "library_worker", worker)
    monkeypatch.setattr(main, "media_browser_store", MediaBrowserStore(worker.root, thumbnail_worker=worker))
    image = source(tmp_path)
    client = TestClient(main.app)
    worker.pause("test", True)
    response = client.get("/api/media-browser/thumbnail", params={"path": str(image), "size": 128})
    assert response.status_code == 202
    assert response.json()["detail"] == "thumbnail_pending"
    assert worker.status()["pending"] == 0
    worker.pause("test", False)
    response = client.get("/api/media-browser/thumbnail", params={"path": str(image), "size": 128})
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/jpeg"


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_native_helper_retention_is_charged_to_parent_owner_and_pressure_releases_it(worker,tmp_path):
    from hdr_finisher import app_memory
    image=source(tmp_path)
    _,future=worker.submit_library('native',path=str(image),center_x=.5,center_y=.5,width=100,height=100)
    future.result(timeout=15)
    prefix='helper-'+str(worker._process.pid)+'-'
    def retained():
        with app_memory._lock:
            return sum(v['bytes'] for k,v in app_memory._caches.items() if k.startswith(prefix))
    assert retained()>0
    worker._send(dict(command='memory-pressure',level='critical'))
    until=time.monotonic()+5
    while retained() and time.monotonic()<until:time.sleep(.01)
    assert retained()==0


def _faulting_decoder_stub(connection, root, parent_pid, paused):
    """Disposable native-decoder boundary: crafted bytes crash or hang."""
    import os
    connection.send({'event': 'ready', 'pid': os.getpid()})
    while True:
        message = connection.recv()
        if message.get('command') == 'stop': return
        if message.get('command') != 'thumbnail': continue
        path = Path(message['path'])
        connection.send({'event': 'job-started', 'id': message['id']})
        connection.send({'event': 'work', 'id': message['id'], 'path': str(path), 'stage': 'Reading photo'})
        if path.read_bytes() == b'CRAFTED-CRASH': os._exit(17)
        if path.read_bytes() == b'HANG':
            while True: time.sleep(1)
        connection.send({'event': 'work', 'id': message['id'], 'done': True})
        connection.send({'id': message['id'], 'path': str(path)})


@pytest.mark.slow
@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
@pytest.mark.parametrize('payload', [b'CRAFTED-CRASH', b'HANG'])
def test_identified_bad_decoder_is_not_replayed_and_next_file_recovers(tmp_path, monkeypatch, payload):
    from hdr_finisher import library_worker
    monkeypatch.setattr(library_worker, '_worker_main', _faulting_decoder_stub)
    monkeypatch.setattr(library_worker.LibraryWorker, 'decoder_timeout', staticmethod(lambda path: .1))
    bad = tmp_path / 'bad.jpg'; bad.write_bytes(payload)
    good = tmp_path / 'good.jpg'; good.write_bytes(b'good')
    helper = library_worker.LibraryWorker(tmp_path / 'profile')
    try:
        bad_id, failed = helper.submit_thumbnail(str(bad))
        good_id, recovered = helper.submit_thumbnail(str(good))
        with pytest.raises(ValueError, match='took too long' if payload == b'HANG' else 'set aside'):
            failed.result(timeout=10)
        assert recovered.result(timeout=10) == good
        assert bad_id not in helper._requests
        assert helper.status()['restarts'] == 1
    finally:
        helper.close()


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_decoder_deadline_does_not_count_queued_or_grade_pause_time(tmp_path, monkeypatch):
    from concurrent.futures import Future
    from hdr_finisher.library_worker import LibraryWorker
    helper = LibraryWorker(tmp_path)
    helper._requests = {'queued': {'command': 'thumbnail', 'path': 'a.jpg'},
                        'active': {'command': 'thumbnail', 'path': 'b.jpg'}}
    helper._pending = {key: Future() for key in helper._requests}
    helper._work['active'] = {'elapsed': 0}
    helper._paused.add('Grade')
    helper._deadline_sample -= 1000
    helper._check_deadlines()
    assert helper._work['active']['elapsed'] == 0
    assert not any(f.done() for f in helper._pending.values())


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_retouch_replay_allowance_cancels_only_the_timed_out_job(tmp_path, monkeypatch):
    from concurrent.futures import Future
    from hdr_finisher.library_worker import DecoderTimeout, retouch_replay_allowance

    assert retouch_replay_allowance(84) > retouch_replay_allowance(4)
    assert retouch_replay_allowance(1000) == retouch_replay_allowance(2000)
    helper = LibraryWorker(tmp_path)
    messages = []
    monkeypatch.setattr(helper, '_send', messages.append)
    waiting, replay = Future(), Future()
    helper._requests = {'waiting':dict(command='live-scene'), 'replay':dict(command='live-scene')}
    helper._pending = {'waiting':waiting, 'replay':replay}
    helper._work['replay'] = dict(phase='retouch_replay', repair_count=4, retouch_elapsed=2)
    helper._deadline_sample -= .5
    helper._check_deadlines()
    assert not replay.done()
    helper._deadline_sample -= .6
    helper._check_deadlines()
    with pytest.raises(DecoderTimeout,match='Retouch replay'):
        replay.result()
    assert messages == [dict(command='cancel', id='replay')]
    assert not waiting.done()
    assert not helper._identified_failure


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_foreground_scene_gates_cpu_pictures_only_while_reading(worker, tmp_path):
    photo = source(tmp_path, 'cpu-photo.png')
    source(tmp_path, 'background.png')
    worker.foreground_source('gpu-photo', True)
    worker.reading_source('gpu-photo', True)
    _, picture = worker.submit_library('live-scene', path=str(photo), edge=640)
    background_id, indexing = worker.submit_library('scan', path=str(tmp_path), background=True)
    try:
        with pytest.raises(TimeoutError):
            picture.result(timeout=.2)
        worker.reading_source('gpu-photo', False)
        assert picture.result(timeout=15)['renderer'] == 'cpu'
        assert worker.status()['source_busy']
        assert not indexing.done()
    finally:
        worker.cancel(background_id)
        worker.reading_source('gpu-photo', False)
        worker.foreground_source('gpu-photo', False)


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_helper_attaches_another_tier_to_the_active_source(worker, tmp_path):
    from hdr_finisher.library_live import quality
    image=source(tmp_path); before=image.read_bytes()
    _,small=worker.submit_library('live-scene',path=str(image),edge=640)
    worker.require_scene_tier(str(image),quality(None),2560)
    assert small.result(timeout=30)['edge']==640
    _,large=worker.submit_library('live-scene',path=str(image),edge=2560)
    result=large.result(timeout=30)
    assert result['edge']==2560 and result['cache_hit']
    assert image.read_bytes()==before and not Path(str(image)+'.hdrf').exists()


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_grade_view_revokes_render_holds_without_releasing_other_owners(worker):
    worker.pause("export:delivery", True)
    with worker.busy("POST /api/session/photo/scopes", grade=True):
        worker.pause("client:grading", True)
        assert len(worker.status()["pause_owners"]) == 3
        assert worker.status()["writer_pause_owners"] == ["export:delivery"]
        worker.grade_active(False)
        assert worker.status()["pause_owners"] == ["export:delivery"]
        worker.grade_active(True)
        assert worker.status()["pause_owners"] == ["export:delivery"]
    worker.pause("export:delivery", False)
    assert not worker.status()["paused"]


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_hidden_grade_requests_and_errors_cannot_strand_holds(worker):
    worker.grade_active(False)
    with worker.busy("late hidden scope", grade=True):
        assert not worker.status()["paused"]
    worker.grade_active(True)
    with pytest.raises(RuntimeError):
        with worker.busy("scope failure", grade=True):
            assert worker.status()["paused"]
            assert not worker.status()["writer_pause_owners"]
            raise RuntimeError("scope failed")
    assert not worker.status()["paused"]


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_jpegxl_cpu_scene_in_helper_preserves_decoded_pixels(worker, tmp_path):
    import numpy as np
    from hdr_finisher.jpegxl import encode_sdr_jpegxl, decode_jpegxl
    from hdr_finisher.library_pictures import LibraryPictureCache
    path = tmp_path / "photo.jxl"
    values = np.linspace(0, 1, 96*64*3, dtype=np.float32).reshape(64,96,3)
    path.write_bytes(encode_sdr_jpegxl(values, 100))
    expected, _ = decode_jpegxl(path)
    before = path.read_bytes()
    _, future = worker.submit_library("live-scene", path=str(path), document=None, edge=640)
    result = future.result(timeout=15)
    assert result["renderer"] == "cpu"
    assert (result["width"], result["height"]) == (96,64)
    cache = LibraryPictureCache(worker.root)
    cache.accept_transient(result)
    with np.load(cache.open(result["key"])) as stored:
        np.testing.assert_array_equal(stored["pixels"], expected.astype(np.float16))
    assert worker.status()["restarts"] == 0
    assert path.read_bytes() == before


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_idle_result_reader_does_not_retain_delivered_scene(tmp_path):
    from concurrent.futures import Future
    from threading import Thread
    from types import SimpleNamespace
    import weakref
    class Pixels:
        pass
    idle, release = Event(), Event()
    class Pipe:
        delivered = False
        reference = None
        def poll(self, timeout):
            if not self.delivered:
                return True
            idle.set()
            release.wait(2)
            return False
        def recv(self):
            self.delivered = True
            pixels = Pixels()
            self.reference = weakref.ref(pixels)
            return {'id': 'scene', 'result': pixels}
    helper = LibraryWorker(tmp_path / 'cache')
    helper._pending['scene'] = Future()
    helper._process = SimpleNamespace(pid=0, is_alive=lambda: True)
    helper._check_deadlines = lambda: None
    pipe = Pipe()
    reader = Thread(target=helper._read_results, args=(pipe,))
    reader.start()
    try:
        assert idle.wait(2)
        assert pipe.reference() is None
    finally:
        helper._stop.set()
        release.set()
        reader.join(2)
    assert not reader.is_alive()


def test_async_scan_cancellation_does_not_stop_result_delivery(tmp_path):
    import asyncio
    from concurrent.futures import Future, ThreadPoolExecutor
    from types import SimpleNamespace

    checked, release = Event(), Event()

    class GatedFuture(Future):
        def done(self):
            done = super().done()
            checked.set()
            assert release.wait(2)
            return done

    helper = LibraryWorker(tmp_path / 'cache')
    scan, next_job = GatedFuture(), Future()
    helper._pending.update(scan=scan, next_job=next_job)
    helper._process = SimpleNamespace(pid=0)
    messages = iter([{'id': 'scan', 'result': {'photos': [], 'done': True}},
                     {'id': 'next_job', 'result': {'photos': ['next.jpg'], 'done': True}}])

    def recv():
        message = next(messages)
        if message['id'] == 'next_job':
            helper._stop.set()
        return message

    pipe = SimpleNamespace(poll=lambda _: True, recv=recv)

    async def cancel_scan():
        wrapped = asyncio.wrap_future(scan)
        with ThreadPoolExecutor(max_workers=1) as pool:
            reading = pool.submit(helper._read_results, pipe)
            try:
                assert await asyncio.to_thread(checked.wait, 2)
                assert wrapped.cancel()
                await asyncio.sleep(0)  # Propagate cancellation to the reader's Future.
                assert scan.cancelled()
            finally:
                release.set()
            await asyncio.wait_for(asyncio.wrap_future(reading), 2)
        assert next_job.result(timeout=0)['photos'] == ['next.jpg']

    asyncio.run(cancel_scan())


def _cpu_progress_stub(connection, root, parent_pid, paused=False):
    import time
    connection.send({'event':'ready','pid':0})
    while True:
        job=connection.recv()
        if job['command']=='close': return
        if 'path' not in job: continue
        connection.send({'event':'job-started','id':job['id']})
        for i in range(12):
            connection.send({'event':'work','id':job['id'],'stage':'Developing bands',
                             'phase':'demosaic','cpu':True})
            time.sleep(.05)
        if job['path'].endswith('hang.arw'):
            while True: time.sleep(1)
        connection.send({'event':'work','id':job['id'],'done':True})
        connection.send({'id':job['id'],'path':job['path']})


@pytest.mark.slow
@pytest.mark.serial
def test_cpu_progress_outlives_decoder_deadline_but_a_stall_still_recovers(tmp_path,monkeypatch):
    from hdr_finisher import library_worker
    monkeypatch.setattr(library_worker,'_worker_main',_cpu_progress_stub)
    monkeypatch.setattr(library_worker.LibraryWorker,'decoder_timeout',staticmethod(lambda path:.01))
    monkeypatch.setattr(library_worker.LibraryWorker,'cpu_stall_timeout',staticmethod(lambda path:.3))
    helper=library_worker.LibraryWorker(tmp_path/'profile')
    try:
        _,good=helper.submit_library('live-scene',path=str(tmp_path/'good.arw'),priority=0)
        assert good.result(timeout=10)==tmp_path/'good.arw'
        assert helper.status()['restarts']==0
        _,bad=helper.submit_library('live-scene',path=str(tmp_path/'hang.arw'),priority=0)
        with pytest.raises(library_worker.DecoderTimeout): bad.result(timeout=10)
        _,next_photo=helper.submit_library('live-scene',path=str(tmp_path/'next.arw'),priority=0)
        assert next_photo.result(timeout=10)==tmp_path/'next.arw'
        assert helper.status()['restarts']==1
    finally: helper.close()


def test_cpu_stall_budget_excludes_grade_pauses_and_queueing(tmp_path,monkeypatch):
    from hdr_finisher.library_worker import LibraryWorker
    from concurrent.futures import Future
    helper=LibraryWorker(tmp_path)
    monkeypatch.setattr(helper,'decoder_timeout',lambda path:5)
    helper._requests={'active':dict(command='live-scene',path='a.arw'),
                      'queued':dict(command='live-scene',path='b.arw')}
    helper._pending={key:Future() for key in helper._requests}
    helper._work={'active':dict(cpu=True,phase='demosaic',elapsed=119)}
    helper._paused.add('Grade')
    helper._deadline_sample-=600
    helper._check_deadlines()
    assert helper._work['active']['elapsed']==119
    assert not any(f.done() for f in helper._pending.values())
    helper._paused.clear()
    helper._deadline_sample-=2
    with pytest.raises(RuntimeError,match='decoder time limit'):helper._check_deadlines()
    assert helper._pending['queued'].done() is False
    assert helper._restarts==0  # supervisor alone owns actual restart counting


def _concurrent_recovery_worker(connection,root,parent_pid,paused=False):
    from hdr_finisher import library_live,library_worker,cpu_budget
    from pathlib import Path
    import time
    cpu_budget.photo_lanes=lambda:2
    def develop(root,path,*args,**kwargs):
        marker=Path(path);marker.write_text('started')
        deadline=time.monotonic()+3
        while len(list(marker.parent.glob('*.started')))<2:
            if time.monotonic()>deadline:raise RuntimeError('CPU recoveries were serialized')
            time.sleep(.01)
        return {'path':path}
    library_live.develop_cpu=develop
    library_worker._worker_main_impl(connection,root,parent_pid,paused)


@pytest.mark.serial
def test_admitted_cpu_recoveries_share_available_cpu_partition(tmp_path,monkeypatch):
    from hdr_finisher import library_worker
    monkeypatch.setattr(library_worker,'_worker_main',_concurrent_recovery_worker)
    helper=library_worker.LibraryWorker(tmp_path/'profile')
    try:
        futures=[helper.submit_library('live-scene',path=str(tmp_path/f'{i}.started'),
                    edge=640,priority=0,gpu_invalid_pixels=True)[1] for i in range(2)]
        assert all(f.result(timeout=10)['path'].endswith('.started') for f in futures)
        assert helper.status()['restarts']==0
    finally: helper.close()


def test_cancel_waits_for_helpers_real_completion_before_grant_release(worker):
    from concurrent.futures import Future
    from hdr_finisher.library_scheduler import Scheduler
    scheduler = Scheduler(expiry_timer=None)
    job = scheduler.ask("raw", "window", "photo", "cpu", 128_000_000)
    assert scheduler.hold_decode(job.id, all_kinds=True)
    completion = worker.completion(lambda: scheduler.release_decode(job.id))
    worker._completions["native"] = completion
    worker._submitted.add("native")
    worker._pending["native"] = Future()
    assert worker.cancel("native")
    scheduler.finish(job.id, outcome="yielded")
    assert job.id in scheduler.jobs
    worker._acknowledge("native")
    assert job.id not in scheduler.jobs


@pytest.mark.serial
def test_foreground_yields_before_helper_decode_and_leaves_manual_pause(worker, tmp_path):
    from hdr_finisher.library_worker import ForegroundYield
    worker.pause("manual", True)
    worker.pause("grade-foreground", True)
    image = source(tmp_path)
    ack = Event()
    _, work = worker.submit_library("live-scene", path=str(image), edge=640,
        document=None, completion=worker.completion(ack.set))
    with pytest.raises(ForegroundYield):
        work.result(timeout=10)
    assert ack.wait(2), "The helper acknowledges separately after releasing its work"
    worker.pause("grade-foreground", False)
    assert worker.status()["pause_owners"] == ["manual"]
    _, pending = worker.submit_thumbnail(str(image))
    assert not pending.done()
    worker.pause("manual", False)
    assert pending.result(timeout=10).is_file()


@pytest.mark.serial
def test_paged_walk_keeps_its_cursor_through_repeated_foreground_holds(worker, tmp_path):
    folder = tmp_path / "photos"
    folder.mkdir()
    for number in range(600):
        (folder / f"{number}.jpg").write_bytes(b"photo" * 256)
    def page(**extra):
        return worker.submit_library("scan-page", token="walk", path=str(folder), **extra)[1]
    paths = {row["path"] for row in page().result(timeout=10)["photos"]}
    assert len(paths) == 256
    for _ in range(2):
        worker.pause("grade-foreground", True)
        queued = page()
        assert not queued.done()
        worker.pause("grade-foreground", False)
        result = queued.result(timeout=10)
        rows = {row["path"] for row in result["photos"]}
        assert rows and not paths.intersection(rows)
        paths.update(rows)
    assert result["done"] and len(paths) == 600
