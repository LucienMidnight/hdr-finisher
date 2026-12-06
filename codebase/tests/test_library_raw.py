from threading import Thread
import time
import multiprocessing

import pytest

from hdr_finisher.library_raw import RawBrowsing, allowances, identity, MIB


def test_minimum_machine_uses_the_same_4gb_retained_limits():
    small, large = allowances(8 * 1024**3), allowances(64 * 1024**3)
    assert large["raw_files"] == 12 and large["gpu_pictures"] == 10
    assert small == large
    assert small["gpu_pictures"] == 10
    assert small["raw_bytes"] == 768_000_000


def test_windows_priority_promotion_uses_a_real_process_handle():
    process = multiprocessing.get_context("spawn").Process(target=time.sleep, args=(.3,))
    process.start()
    try:
        RawBrowsing._promote(process)
        RawBrowsing._promote(process, False)
    finally:
        process.join(timeout=3)


def test_promoting_inflight_decode_reuses_future(tmp_path, monkeypatch):
    source = tmp_path / "a.arw"
    source.write_bytes(b"raw")
    service = RawBrowsing(tmp_path)
    monkeypatch.setattr(service, "start", lambda: None)
    promoted = []
    monkeypatch.setattr(service, "_promote", lambda process: promoted.append(process))
    future = service.request(source, 50)
    job = service.jobs[identity(source)[0]]
    job.update(active=True, process="background")
    assert service.request(source, 0) is future
    assert job["priority"] == 0 and promoted == ["background"]
    service.close()
    assert future.cancelled()


def test_full_size_disk_eviction_cannot_remove_thumbnail(tmp_path, monkeypatch):
    import numpy as np
    from hdr_finisher.library_pictures import LibraryPictureCache
    from PIL import Image
    source = tmp_path / "photo.png"
    Image.new("RGB", (8, 8)).save(source)
    cache = LibraryPictureCache(tmp_path / "cache")
    monkeypatch.setattr("hdr_finisher.library_pictures.decode_picture", lambda *args: (
        np.ones((8, 8, 3), dtype=np.float32), None, {"route": "test"}))
    thumb = cache.build(source, 128)
    full = cache.build(source, 2560)
    assert cache.file(full["key"]).parent == cache.full_root
    assert cache.file(thumb["key"]).parent == cache.root
    cache.managed.trim(limit_bytes=full["stored_bytes"] - 1, allowance="full_size")
    assert not (cache.full_root / (full["key"] + ".npz")).exists()
    assert cache.file(thumb["key"]).is_file()


def test_one_reader_bounds_foreground_raw_bytes(tmp_path, monkeypatch):
    files = []
    for i in range(5):
        path = tmp_path / f"{i}.arw"
        path.write_bytes(bytes([i]) * (MIB + 9))
        files.append(path)
    service = RawBrowsing(tmp_path)
    service.limits.update(raw_files=2, raw_bytes=3*MIB)
    monkeypatch.setattr(service, "start", lambda: None)
    service.request(files[4], 0)
    reader = Thread(target=service._read, daemon=True)
    service.threads.append(reader)
    reader.start()
    deadline = time.monotonic() + 5
    while identity(files[4])[0] not in service.raw and time.monotonic() < deadline:
        time.sleep(.01)
    key = identity(files[4])[0]
    assert key in service.raw
    # macOS rounds shared memory up to a whole page; the photo is the recorded length.
    memory, size = service.raw[key]
    assert bytes(memory.buf[:size]) == files[4].read_bytes()
    with service.cv:
        assert service._trim_raw(2*MIB)
        assert sum(item[1] for item in service.raw.values()) + 2*MIB <= service.limits["raw_bytes"]
    service.close()
    assert not service.raw and service.partial is None


def test_small_display_keeps_full_preview_tier_and_one_size(tmp_path):
    service = RawBrowsing(tmp_path)
    service.screen = (1280, 720)
    meta = {"raw_width": 3000, "raw_height": 2000, "transport_key": "source"}
    full = service.metadata(meta, 2560)
    assert (full["width"], full["height"]) == (1080, 720)
    assert full["edge"] >= 1280
    assert full["key"] == service.metadata(meta, 1280)["key"]
    assert service.metadata(meta, 512)["edge"] == 512
    service.close()


def test_pause_prevents_disk_work_and_changed_source_changes_identity(tmp_path, monkeypatch):
    path = tmp_path / "a.arw"
    path.write_bytes(b"before")
    before = identity(path)[0]
    path.write_bytes(b"after")
    assert identity(path)[0] != before
    service = RawBrowsing(tmp_path, paused=lambda: True)
    monkeypatch.setattr(service, "start", lambda: None)
    service.request(path)
    reader = Thread(target=service._read, daemon=True)
    service.threads.append(reader)
    reader.start()
    time.sleep(.05)
    assert service.partial is None and not service.raw
    service.close()


def test_raw_larger_than_readahead_share_uses_uncached_disk_lane(tmp_path,monkeypatch):
    path=tmp_path/'large.arw';path.write_bytes(b'raw too large')
    service=RawBrowsing(tmp_path);service.limits['raw_bytes']=2
    monkeypatch.setattr(service,'start',lambda:None)
    service.request(path)
    reader=Thread(target=service._read,daemon=True);service.threads.append(reader);reader.start()
    try:
        until=time.monotonic()+2
        while not service.jobs[identity(path)[0]].get('uncached') and time.monotonic()<until:time.sleep(.01)
        assert service.jobs[identity(path)[0]]['uncached']
        assert not service.raw and service.partial is None
    finally:service.close()

def test_refused_raw_share_with_nothing_to_evict_uses_uncached_disk_lane(tmp_path,monkeypatch):
    # A whole-app memory refusal must not leave the request waiting forever.
    from hdr_finisher import app_memory
    path=tmp_path/'refused.arw';path.write_bytes(b'raw refused')
    service=RawBrowsing(tmp_path)
    monkeypatch.setattr(service,'start',lambda:None)
    monkeypatch.setattr(app_memory,'claim',lambda *args:False)
    service.request(path)
    reader=Thread(target=service._read,daemon=True);service.threads.append(reader);reader.start()
    try:
        until=time.monotonic()+2
        while not service.jobs[identity(path)[0]].get('uncached') and time.monotonic()<until:time.sleep(.01)
        assert service.jobs[identity(path)[0]]['uncached']
        assert not service.raw and service.partial is None
    finally:service.close()


def test_disappearing_raw_disposes_decode_and_leaves_lane_running(tmp_path, monkeypatch):
    from types import SimpleNamespace
    from hdr_finisher import library_raw, library_scheduler

    vanished, remaining = (tmp_path / name for name in ('gone.arw', 'remaining.arw'))
    for path in (vanished, remaining):
        path.write_bytes(b'RAW fixture')

    class Buffer:
        size = 4096

        def __init__(self):
            self.closed = self.unlinked = False

        def close(self):
            self.closed = True

        def unlink(self):
            self.unlinked = True

    finished, next_decoded = Buffer(), Buffer()
    source = None
    accepted = []

    def send(message):
        nonlocal source
        if message.get('accepted'):
            accepted.append(source)
        else:
            source = message['path']

    def recv():
        if source is None:
            return {'ready': True}
        if source == str(vanished):
            vanished.unlink()
        return {'name': source, 'meta': dict(decode_ms=1, unpack_ms=1, native_threads=1)}

    pipe = SimpleNamespace(send=send, recv=recv, poll=lambda _: True, close=lambda: None)
    process = SimpleNamespace(start=lambda: None, is_alive=lambda: False, join=lambda **_: None)
    context = SimpleNamespace(Pipe=lambda: (pipe, pipe), Process=lambda **_: process)
    admitted = {}
    monkeypatch.setattr(library_raw.multiprocessing, 'get_context', lambda _: context)
    monkeypatch.setattr(library_raw, 'SharedMemory', lambda *, name: finished if name == str(vanished) else next_decoded)
    monkeypatch.setattr(library_scheduler, 'scheduler', SimpleNamespace(
        jobs=admitted, ask=lambda key, *_a, **_kw: admitted.update({key: SimpleNamespace(granted=True)}),
        change=lambda *_: None, finish=lambda key, **_: admitted.pop(key, None), disconnect=lambda _: None))
    monkeypatch.setattr('hdr_finisher.library_estimates.estimate_details', lambda *_: (1, 'test'))
    service = RawBrowsing(tmp_path / 'cache')
    monkeypatch.setattr(service, 'start', lambda: None)
    monkeypatch.setattr(service, '_promote', lambda *_: None)
    service._decoder_lanes = 1
    first, second = (service.request(path) for path in (vanished, remaining))
    for job in service.jobs.values():
        job['uncached'] = True
    lane = Thread(target=service._lane, args=(0,), daemon=True)
    service.threads.append(lane)
    lane.start()
    try:
        with pytest.raises(ValueError, match='Photo changed'):
            first.result(timeout=2)
        assert second.result(timeout=2)['path'] == str(remaining)
        with service.cv:
            assert finished.closed and finished.unlinked
            assert not next_decoded.closed and not next_decoded.unlinked
            assert accepted == [str(vanished), str(remaining)]
            assert service.failure is None and not admitted
    finally:
        service.close()
