from hdr_finisher import library_diagnostics as d


def test_fast_locks_summarized_and_slow_locks_preserved(monkeypatch):
    events = []
    clock = [0]
    monkeypatch.setattr(d.time, 'monotonic', lambda: clock[0])
    monkeypatch.setattr(d, 'log', lambda event, **fields: events.append((event, fields)))
    monkeypatch.setattr(d, '_lock_samples', {})
    for _ in range(100):
        d._log_lock_timing('test', 1, 2)
    assert not events
    clock[0] = 61
    d._log_lock_timing('test', 15, 20)
    assert events[0][0] == 'lock_timing'
    assert events[1][0] == 'lock_timing_summary'
    assert events[1][1]['count'] == 101
    assert events[1][1]['max_wait_ms'] == 15
    assert events[1][1]['max_hold_ms'] == 20


def test_helper_hold_only_logs_owner_changes(monkeypatch):
    from threading import RLock
    from hdr_finisher import library_worker as w
    worker = w.LibraryWorker.__new__(w.LibraryWorker)
    worker._lock = RLock()
    worker._paused = set()
    worker._full_hold_log = False
    worker._tile_hold_starts = {}
    worker._tile_hold_sample = None
    worker._requests = {}
    worker._native_caches = []
    commands, events = [], []
    worker._send = commands.append
    monkeypatch.setattr(w, 'log', lambda event, **fields: events.append((event, fields)))
    for active in (False, True, True, False, False):
        worker.pause('test', active)
    assert [fields['acquired'] for event, fields in events if event == 'helper_hold'] == [True, False]
    assert [event for event, _ in events if event != 'helper_hold'] == ['helper_pause', 'helper_resume']
    assert len(commands) == 5


def test_source_tile_holds_fold_only_fast_nested_work(monkeypatch):
    from hdr_finisher import library_worker as w
    worker = w.LibraryWorker.__new__(w.LibraryWorker)
    worker._paused = {"Grade"}
    worker._full_hold_log = False
    worker._tile_hold_starts = {}
    worker._tile_hold_sample = None
    clock, events = [0.0], []
    monkeypatch.setattr(w.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(w, "log", lambda event, **fields: events.append((event, fields)))
    key = "GET /api/session/1/source-tile/hdr:request"
    worker._log_hold(key, True, "request started", False)
    clock[0] = 0.02
    worker._log_hold(key, False, "request finished", False)
    assert not events
    clock[0] = 11
    worker._log_hold(key, True, "request started", False)
    clock[0] = 11.2
    worker._log_hold(key, False, "request finished", False)
    assert events[0][0] == "helper_tile_hold_summary"
    assert events[0][1]["count"] == 1
    assert events[1][0] == "helper_hold"
    assert events[1][1]["hold_ms"] == 200


def test_only_fast_uncontended_upkeep_grants_are_aggregated(monkeypatch):
    from hdr_finisher import library_scheduler as g
    clock, events = [0.0], []
    monkeypatch.setattr(g, "log", lambda event, **fields: events.append((event, fields)))
    scheduler = g.Scheduler(clock=lambda: clock[0])
    scheduler.full_grant_log = False
    job = g.Job("id", "owner", "path", "upkeep", 100, "eventually", 0, 0, granted=0)
    scheduler._log(job, "completed", outcome="finished")
    assert not events
    clock[0] = 11
    scheduler.update()
    assert events[0][0] == "library_upkeep_summary"
    assert events[0][1]["count"] == 1
    scheduler._log(job, "completed", outcome="finished")
    scheduler._log(job, "completed", outcome="failed")
    assert [event for event, _ in events[1:]] == ["library_grant_completed"] * 2
    clock[0] = 0
    scheduler.full_grant_log = True
    scheduler._log(job, "completed", outcome="finished")
    assert events[-1][0] == "library_grant_completed"


def test_shutdown_flushes_partial_upkeep_and_helper_hold_windows(monkeypatch):
    from pathlib import Path
    from hdr_finisher import library_scheduler as g, library_worker as w

    clock, events = [0.0], []
    monkeypatch.setattr(w.time, "monotonic", lambda: clock[0])
    for module in (g, w):
        monkeypatch.setattr(module, "log", lambda event, **fields: events.append((event, fields)))

    scheduler = g.Scheduler(clock=lambda: clock[0])
    scheduler.full_grant_log = False
    job = g.Job("id", "owner", "path", "upkeep", 100, "eventually", 0, 0, granted=0)
    worker = w.LibraryWorker(Path.cwd())
    worker._full_hold_log = False
    worker.pause("Grade", True)
    events.clear()
    key = "GET /api/session/1/source-tile/hdr:request"
    worker.pause(key, True)
    clock[0] = .025
    worker.pause(key, False)
    scheduler._log(job, "completed", outcome="finished")
    worker.pause(key, True)  # unfinished, not counted
    assert not events

    clock[0] = .5
    worker.close()
    worker.close()
    scheduler.flush_upkeep_log()
    scheduler.flush_upkeep_log()
    assert not worker._tile_hold_starts
    assert [fields for name, fields in events if name == "helper_tile_hold_summary"] == [
        dict(count=1, max_hold_ms=25, interval_seconds=.47)]
    assert [fields for name, fields in events if name == "library_upkeep_summary"] == [
        dict(count=1, max_wait_ms=0, max_run_ms=25, interval_seconds=.47)]
