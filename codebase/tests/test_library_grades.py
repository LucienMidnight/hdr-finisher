"""Slice 3 Stage A: real grade documents, disposable files, writer/recovery boundaries."""
from copy import deepcopy
import errno
import json
from pathlib import Path

import numpy as np
from PIL import Image
import pytest

from hdr_finisher.library_grades import LibraryGrades, grade_key, same_saved_snapshot
from hdr_finisher.library_marks import LibraryMarks, MarkChange
from hdr_finisher.models import EditDocument, EditCommand, CropRectangle
from hdr_finisher.projects import open_document, open_project, save_project
from hdr_finisher.sessions import SessionStore
from test_proof_export_identity import _four_mask_locals


@pytest.fixture
def setup(tmp_path):
    photo = tmp_path / "photo.png"
    rng = np.random.default_rng(21)
    Image.fromarray(rng.integers(1, 240, (64, 96, 3), dtype=np.uint8)).save(photo)
    store = SessionStore()
    session = store.get(store.create_session(photo, owns_source_path=False).session_id)
    marks = LibraryMarks(tmp_path / "app")
    grades = LibraryGrades(marks, store)
    grades.attach(str(session.session_id))
    yield photo, store, session, marks, grades
    grades.recovery.close()
    store.clear(drain_recovery=False)


def edit(store, session, exposure=1):
    document = session.edit_document().model_copy(deep=True)
    document.global_adjustments.hdr.exposure = exposure
    document.global_adjustments.sdr.exposure = -.25
    document.global_adjustments.shared.geometry.crop = CropRectangle(x=.1, y=.1, width=.8, height=.8)
    document.local_adjustments = _four_mask_locals()
    store.replace_edit_document(str(session.session_id), document, session.edit_revision)
    return session.edit_document().model_dump(mode="json")


def settings(photo):
    return json.loads(Path(str(photo) + ".hdrf").read_text(encoding="utf-8"))


def outside(photo, document):
    Path(str(photo) + ".hdrf").write_text(json.dumps(document), encoding="utf-8")


def saved(setup):
    photo, store, session, marks, grades = setup
    edit(store, session)
    grades.save(str(session.session_id))
    marks.writer.drain()
    return settings(photo)["grade"]


def resolve_review(grades, session_id, choice, review=None):
    if review is None:
        review = grades.status(session_id)
    return grades.resolve(session_id, choice, review.get("external_fingerprint"), review["revision"])


def test_grain_pattern_starts_from_source_and_survives_project_reopen(setup):
    from hashlib import sha256
    from hdr_finisher.models import AdjustmentState, SharedAdjustments

    photo, store, session, _, _ = setup
    seed = int(sha256(photo.read_bytes()).hexdigest()[:8], 16) & 0x7fffffff
    assert session.adjustments.shared.film_grain_seed == seed
    assert session.starting_adjustments().shared.film_grain_seed == seed
    document = session.edit_document().model_dump(mode="json")
    del document["global_adjustments"]["shared"]["film_grain_seed"]
    document["source"]["filename"] = "relocated.png"
    assert EditDocument.model_validate(document).global_adjustments.shared.film_grain_seed == seed

    for override in (0, 271828, 2_147_483_647):
        document["global_adjustments"]["shared"]["film_grain_seed"] = override
        assert EditDocument.model_validate(document).global_adjustments.shared.film_grain_seed == override
    for invalid in (-1, 2_147_483_648, 1.5, True, "12"):
        with pytest.raises(ValueError, match="film_grain_seed"):
            SharedAdjustments(film_grain_seed=invalid)
    assert AdjustmentState().with_source_grain("ffffffff" + "0" * 56).shared.film_grain_seed == 2_147_483_647

    path = photo.with_suffix(".hdrfinisher")
    session.adjustments.shared.film_grain_seed = 271828
    save_project(session, path)
    renamed = photo.with_name("renamed.png")
    photo.rename(renamed)
    reopened = open_project(store, path, renamed)
    assert reopened.adjustments.shared.film_grain_seed == 271828
    assert reopened.starting_adjustments().shared.film_grain_seed == seed


def test_browsing_and_attaching_write_no_settings(setup):
    photo, store, session, marks, grades = setup
    grades.check(str(session.session_id))
    assert not Path(str(photo) + ".hdrf").exists()
    assert not grades._get(str(photo)).get("recovery")


@pytest.mark.needs_native_helper  # avifenc
def test_stalled_full_commit_leaves_edit_preview_tile_and_loop_responsive(setup, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    import sqlite3
    from threading import Event, current_thread
    from time import perf_counter
    from fastapi.testclient import TestClient
    from hdr_finisher import main
    photo, store, session, marks, grades = setup
    ready, resume, latest_ready, latest_resume = Event(), Event(), Event(), Event()
    connection = marks._connect()
    connection_type = type(connection)
    connection.close()
    original_exit = connection_type.__exit__
    commits = []
    def stalled_commit(connection, *exc):
        if current_thread().name == "grade-recovery":
            assert connection.execute("PRAGMA synchronous").fetchone()[0] == 2
            assert not store._lock._is_owned()
            assert not marks._lock._lock._is_owned()
            commits.append(connection)
            entered, released = (ready, resume) if len(commits) == 1 else (latest_ready, latest_resume)
            entered.set()
            assert released.wait(30), "injected recovery commit never released"
        return original_exit(connection, *exc)
    monkeypatch.setattr(connection_type, "__exit__", stalled_commit)
    monkeypatch.setattr(main, "store", store)
    monkeypatch.setattr(grades, "status", lambda *_: pytest.fail("edit acknowledgement did a save-status lookup"))
    client = TestClient(main.app)
    url = f"/api/session/{session.session_id}"
    def apply(revision, exposure):
        adjustments = session.adjustments.model_dump(mode="json")
        adjustments["hdr"]["exposure"] = exposure
        response = client.post(url + "/edit-commands", json={"commands": [{
            "command_type": "set_global_adjustments", "expected_revision": revision,
            "payload": {"adjustments": adjustments},
        }]})
        assert response.status_code == 200, response.text
        return response.json()

    def restart_recovery():
        # Reopen SQLite with the live writer/transaction still open. This is
        # the state a crash restart would see, not a clean worker shutdown.
        with sqlite3.connect(marks.database) as db:
            row = db.execute("SELECT state FROM photo_grades WHERE path=?", (str(photo),)).fetchone()
            return json.loads(row[0]).get("recovery")

    with ThreadPoolExecutor(max_workers=2) as threads:
        try:
            first = threads.submit(apply, 0, 1).result(timeout=6)
            assert ready.wait(3) and not first["recovery_durable"]
            assert restart_recovery() is None
            waiting = threads.submit(grades.wait_session, str(session.session_id))
            started = perf_counter()
            middle = apply(1, 2)
            latest = apply(2, 3)
            assert first["recovery_ticket"] < middle["recovery_ticket"] < latest["recovery_ticket"]
            assert not latest["recovery_durable"] and not waiting.done()
            assert client.post(url + "/overlay/hdr", json={"edit_revision": 3}).status_code == 204
            assert client.get(url + "/source-tile/hdr", params={"left": 0, "top": 0, "width": 32, "height": 32,
                "source_epoch": latest["source_epoch"], "edit_revision": 3}).status_code == 200
            assert client.post(url + "/preview/hdr", json={"long_edge": 256, "edit_revision": 3}).status_code == 200
            assert client.get("/health").status_code == 200
            assert not resume.is_set()
            print(f"Two edits, async overlay, tile, preview and health while commit blocked: {perf_counter() - started:.3f} s")
            resume.set()
            assert latest_ready.wait(5)
            assert restart_recovery() == first["document"]
        finally:
            resume.set()
            latest_resume.set()
        assert waiting.result(timeout=5) == {"recovery_ticket": latest["recovery_ticket"], "recovery_durable": True}
    assert len(commits) == 2 and commits[0] is commits[1]
    assert restart_recovery() == latest["document"]
    assert not Path(str(photo) + ".hdrf").exists()


@pytest.mark.parametrize("barrier", ["attach", "save", "switch", "quit", "project"])
def test_photo_barriers_wait_without_locking_edits(setup, monkeypatch, barrier):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    photo, store, session, marks, grades = setup
    session_id = str(session.session_id)
    ready, release, waiting = Event(), Event(), Event()
    write = grades.recovery._write
    wait = grades.recovery.wait
    def stall(*args):
        ready.set()
        assert release.wait(30)
        return write(*args)
    def observed(*args):
        waiting.set()
        return wait(*args)
    monkeypatch.setattr(grades.recovery, "_write", stall)
    monkeypatch.setattr(grades.recovery, "wait", observed)
    replacement = store.prepare_session(photo)
    action = {"attach": lambda: grades.attach(session_id), "save": lambda: grades.save(session_id),
        "switch": lambda: store.activate_session(replacement), "quit": store.clear,
        "project": lambda: save_project(session, photo.with_suffix(".hdrfinisher"))}[barrier]
    with ThreadPoolExecutor(max_workers=2) as pool:
        try:
            edit(store, session)
            assert ready.wait(5)
            transition = pool.submit(action)
            assert waiting.wait(5) and not transition.done()
            assert pool.submit(store.edit_state, session_id).result(timeout=5).revision == 1
        finally:
            release.set()
        transition.result(timeout=5)
    assert grades._get(str(photo)).get("recovery") == session.edit_document().model_dump(mode="json")


def test_failed_recovery_keeps_latest_draft_queued_until_retry(setup, monkeypatch):
    import sqlite3
    from threading import Event
    photo, store, session, marks, grades = setup
    session_id = str(session.session_id)
    failed, retry = Event(), Event()
    write = grades.recovery._write
    def fail_once(db, path, document, *args):
        if not failed.is_set():
            failed.set()
            raise sqlite3.OperationalError("database or disk is full")
        assert retry.wait(30)
        return write(db, path, document, *args)
    monkeypatch.setattr(grades.recovery, "_write", fail_once)
    try:
        edit(store, session)
        assert failed.wait(5)
        with pytest.raises(OSError, match="disk is full"):
            grades.check(session_id)
        latest = edit(store, session, 2)
        assert not store.edit_state(session_id).recovery_durable
    finally:
        retry.set()
    with grades.recovery.changed:
        assert grades.recovery.changed.wait_for(lambda: not grades.recovery.pending, timeout=5)
    assert grades.wait_session(session_id)["recovery_durable"]
    assert grades._get(str(photo))["recovery"] == latest



def test_shutdown_retries_failed_drafts_within_its_budget(setup, monkeypatch):
    from hdr_finisher import library_recovery_writer
    photo, store, session, _, grades = setup
    writer = grades.recovery
    calls, logs = [], []
    monkeypatch.setattr(writer, "RETRY_DELAY", .01)
    monkeypatch.setattr(library_recovery_writer, "log", lambda event, **data: logs.append((event, data)))

    def disk_full(*args):
        calls.append(args[1])
        raise OSError("disk full")

    monkeypatch.setattr(writer, "_write", disk_full)
    with writer.changed:
        ticket = writer.submit(str(photo), {}, {}, "test")
        assert writer.changed.wait_for(lambda: str(photo) in writer.errors, timeout=2)
    writer.close(timeout=.12)
    assert len(calls) >= 2 and writer.pending[str(photo)][0] == ticket
    assert not writer.info(str(photo), ticket)["recovery_durable"]
    assert [event for event, _ in logs].count("grade_recovery_failed") == 1
    assert logs[-1][1]["drafts"] == {str(photo): ticket}
    with pytest.raises(OSError, match="disk full"):
        writer.wait({str(photo)}.__contains__)


def test_stalled_shutdown_is_bounded_and_worker_accepts_later_submits(setup, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event, current_thread
    photo, _, _, marks, grades = setup
    writer = grades.recovery
    writing, release_write, closing, release_close = Event(), Event(), Event(), Event()
    write = writer._write
    db = marks._connect()
    cls, close = type(db), type(db).close
    db.close()

    def stall_write(*args):
        if not writing.is_set():
            writing.set()
            assert release_write.wait(5)
        return write(*args)

    def stall_close(connection):
        if current_thread().name == "grade-recovery" and not closing.is_set():
            closing.set()
            assert release_close.wait(5)
        return close(connection)

    monkeypatch.setattr(writer, "_write", stall_write)
    monkeypatch.setattr(cls, "close", stall_close)
    other = str(photo.with_name("other.png"))
    writer.submit(str(photo), {"draft": 1}, {}, "test")
    with ThreadPoolExecutor(max_workers=1) as threads:
        try:
            assert writing.wait(2)
            threads.submit(writer.close, .03).result(timeout=2)
            assert not closing.is_set()
            release_write.set()
            assert closing.wait(2)
            ticket = writer.submit(other, {"draft": 2}, {}, "test")
        finally:
            release_write.set()
            release_close.set()
        threads.submit(writer.wait, {other}.__contains__).result(timeout=2)
    assert writer.info(other, ticket)["recovery_durable"]
    assert grades._get(other)["recovery"] == {"draft": 2}


def test_recovery_failure_and_close_error_do_not_starve_other_photos(setup, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event, current_thread
    photo, _, _, marks, grades = setup
    writer = grades.recovery
    db = marks._connect()
    cls, close = type(db), type(db).close
    db.close()
    failed, close_failed = Event(), Event()
    write = writer._write

    def write_one(db, path, *args):
        if path == str(photo):
            failed.set()
            raise OSError("invalid row")
        return write(db, path, *args)

    def fail_close(connection):
        close(connection)
        if current_thread().name == "grade-recovery" and failed.is_set() and not close_failed.is_set():
            close_failed.set()
            raise OSError("connection close failed")

    monkeypatch.setattr(writer, "_write", write_one)
    monkeypatch.setattr(cls, "close", fail_close)
    writer.submit(str(photo), {}, {}, "test")
    assert close_failed.wait(2)
    other = str(photo.with_name("healthy.png"))
    ticket = writer.submit(other, {"draft": 3}, {}, "test")
    with ThreadPoolExecutor(max_workers=1) as threads:
        threads.submit(writer.wait, {other}.__contains__).result(timeout=2)
    assert writer.info(other, ticket)["recovery_durable"]
    assert grades._get(other)["recovery"] == {"draft": 3}
    with pytest.raises(OSError, match="invalid row"):
        grades.wait_path(photo)


def test_error_for_superseded_recovery_ticket_does_not_fail_the_next_wait(setup, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    photo, _, _, _, grades = setup
    writer = grades.recovery
    older, newer, release_old, release_new = Event(), Event(), Event(), Event()
    write = writer._write

    def inject(db, path, doc, *args):
        if doc["draft"] == 1:
            older.set()
            assert release_old.wait(5)
            raise OSError("old write failed")
        newer.set()
        assert release_new.wait(5)
        return write(db, path, doc, *args)

    monkeypatch.setattr(writer, "_write", inject)
    with ThreadPoolExecutor(max_workers=1) as threads:
        try:
            writer.submit(str(photo), {"draft": 1}, {}, "test")
            assert older.wait(2)
            ticket = writer.submit(str(photo), {"draft": 2}, {}, "test")
            release_old.set()
            assert newer.wait(2)
            assert not writer.errors
            future = threads.submit(grades.wait_path, photo)
        finally:
            release_old.set()
            release_new.set()
        future.result(timeout=2)
    assert writer.info(str(photo), ticket)["recovery_durable"]


def test_failed_recovery_does_not_gate_unrelated_undo_copy_history_or_switch(setup, monkeypatch):
    from hdr_finisher.library_copies import LibraryCopies
    photo, store, session, marks, grades = setup
    other = photo.with_name("other.png")
    other.write_bytes(photo.read_bytes())
    copies = LibraryCopies(marks)
    marks.change([other], MarkChange(rating=3))
    writer = grades.recovery
    write = writer._write

    # Also queue a non-active draft to check the scope of session clearing.
    detached = str(photo.with_name("detached.png"))

    def fail_selected(db, path, *args):
        if path in {str(photo), detached}:
            raise OSError("unwritable recovery")
        return write(db, path, *args)

    monkeypatch.setattr(writer, "_write", fail_selected)
    writer.submit(detached, {}, {}, "test")
    edit(store, session)
    with pytest.raises(OSError, match="unwritable recovery"):
        grades.wait_session(session.session_id)
    assert marks.undo()["photos"][0]["marks"]["rating"] == 0
    virtual = copies.create(other)["path"]
    copies.rename(virtual, "Renamed")
    assert copies.document(virtual)["name"] == "Renamed"
    marks.undo()
    assert copies.document(virtual)["name"] != "Renamed"
    assert grades.history.available([other])["counts"]["original"] == 0
    with pytest.raises(OSError, match="unwritable recovery"):
        store.clear()
    grades.discard_recovery(session.session_id)
    store.clear()
    assert writer.has_pending({detached}.__contains__)


def test_discard_after_disk_full_needs_no_write_if_no_recovery_committed(setup, monkeypatch):
    photo, store, session, _, grades = setup
    writer = grades.recovery

    def full(*args):
        raise OSError("disk full")

    with monkeypatch.context() as injection:
        injection.setattr(writer, "_write", full)
        injection.setattr(grades, "_put", full)
        edit(store, session)
        with pytest.raises(OSError, match="disk full"):
            grades.wait_session(session.session_id)
        grades.discard_recovery(session.session_id)
        assert grades.wait_session(session.session_id)["recovery_ticket"] is None
    assert "recovery" not in grades._get(str(photo))
    latest = edit(store, session, 2)
    assert grades.wait_session(session.session_id)["recovery_durable"]
    assert grades._get(str(photo))["recovery"] == latest


def test_discard_serializes_with_in_flight_recovery_and_does_not_resurrect(setup, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    photo, store, session, _, grades = setup
    writer = grades.recovery
    writing, release, discarding = Event(), Event(), Event()
    write = writer._write

    def stall(*args):
        writing.set()
        assert release.wait(5)
        return write(*args)

    def discard():
        discarding.set()
        grades.discard_recovery(session.session_id)

    monkeypatch.setattr(writer, "_write", stall)
    edit(store, session)
    with ThreadPoolExecutor(max_workers=1) as threads:
        try:
            assert writing.wait(2)
            result = threads.submit(discard)
            assert discarding.wait(2) and not result.done()
        finally:
            release.set()
        result.result(timeout=2)
    assert grades.wait_session(session.session_id)["recovery_ticket"] is None
    assert "recovery" not in grades._get(str(photo))



def test_edit_during_discard_retains_the_newer_draft(setup, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    photo, store, session, _, grades = setup
    edit(store, session, 1)
    assert grades.wait_session(session.session_id)["recovery_durable"]
    removing, release = Event(), Event()
    remove = grades._remove_stored_recovery

    def stall(path):
        removing.set()
        assert release.wait(5)
        remove(path)

    monkeypatch.setattr(grades, "_remove_stored_recovery", stall)
    with ThreadPoolExecutor(max_workers=2) as threads:
        result = threads.submit(grades.discard_recovery, session.session_id)
        try:
            assert removing.wait(2)
            latest = threads.submit(edit, store, session, 2).result(timeout=2)
        finally:
            release.set()
        with pytest.raises(ValueError, match="grade changed while discarding"):
            result.result(timeout=2)
    assert grades.wait_session(session.session_id)["recovery_durable"]
    assert grades._get(str(photo))["recovery"] == latest


def test_discard_fails_safely_if_an_existing_recovery_cannot_be_removed(setup, monkeypatch):
    photo, store, session, _, grades = setup
    durable = edit(store, session, 1)
    assert grades.wait_session(session.session_id)["recovery_durable"]

    def disk_full(*args):
        raise OSError("disk full")

    monkeypatch.setattr(grades, "_put", disk_full)
    with pytest.raises(OSError, match="disk full"):
        grades.discard_recovery(session.session_id)
    assert store.edit_state(session.session_id).recovery_durable
    assert grades._get(str(photo))["recovery"] == durable


def test_unrelated_library_history_io_does_not_hold_the_grade_session_lock(setup, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    photo, store, session, marks, grades = setup
    other = photo.with_name("other.png")
    other.write_bytes(photo.read_bytes())
    reading, release = Event(), Event()
    documents = marks._documents

    def stall(paths):
        if paths == [str(other)]:
            reading.set()
            assert release.wait(5)
        return documents(paths)

    monkeypatch.setattr(marks, "_documents", stall)
    with ThreadPoolExecutor(max_workers=2) as threads:
        result = threads.submit(grades.history.available, [other])
        try:
            assert reading.wait(2)
            latest = threads.submit(edit, store, session, 2).result(timeout=2)
            assert not store.edit_state(session.session_id).recovery_durable
        finally:
            release.set()
        assert result.result(timeout=2)["counts"]["original"] == 0
    assert grades.wait_session(session.session_id)["recovery_durable"]
    assert grades._get(str(photo))["recovery"] == latest

def test_idle_writer_releases_the_sqlite_handle_and_reopens_on_edit(setup, monkeypatch):
    from threading import Event, current_thread
    photo, store, session, marks, grades = setup
    closed = Event()
    db = marks._connect()
    cls, close = type(db), type(db).close
    db.close()

    def observe_close(connection):
        close(connection)
        if current_thread().name == "grade-recovery":
            closed.set()

    monkeypatch.setattr(cls, "close", observe_close)
    monkeypatch.setattr(grades.recovery, "IDLE_CLOSE", .02)
    edit(store, session)
    assert grades.wait_session(session.session_id)["recovery_durable"]
    assert closed.wait(2)
    latest = edit(store, session, 3)
    assert grades.wait_session(session.session_id)["recovery_durable"]
    assert grades._get(str(photo))["recovery"] == latest


def test_wait_under_marks_or_database_lane_asserts_only_for_matching_draft(setup):
    photo, _, _, marks, grades = setup
    writer = grades.recovery
    for lock in (marks._lock, marks._lock.database_lane):
        with lock:
            writer.submit(str(photo), {}, {}, "test")
            grades.wait_path(photo.with_name("other.png"))
            with pytest.raises(AssertionError, match="before taking the marks lock"):
                grades.wait_path(photo)
    grades.wait_path(photo)


def test_source_payload_reports_pending_recovery_for_redevelopment_and_interpretation(setup, monkeypatch):
    from threading import Event
    from hdr_finisher.models import SourceInterpretationOverride
    photo, store, session, _, grades = setup
    developed = store.prepare_session(photo)
    release = Event()
    write = grades.recovery._write

    def stall(*args):
        assert release.wait(8)
        return write(*args)

    monkeypatch.setattr(grades.recovery, "_write", stall)
    try:
        first = store.redevelop_session(session.session_id, developed)
        assert first.recovery_ticket is not None and not first.recovery_durable
        current = store.update_source_interpretation(session.session_id, SourceInterpretationOverride())
        latest = current.to_payload()
        assert latest.recovery_ticket > first.recovery_ticket and not latest.recovery_durable
    finally:
        release.set()
    assert grades.wait_session(session.session_id)["recovery_durable"]
    assert grades._get(str(photo))["recovery"] == latest.edit_document.model_dump(mode="json")

def test_restart_offers_newer_recovery_even_with_an_older_pending_sidecar(setup):
    photo, store, session, marks, grades = setup
    session_id = str(session.session_id)
    old = edit(store, session)
    assert grades.save(session_id)["pending"]
    latest = edit(store, session, 2)
    grades.wait_session(session_id)
    reopened = SessionStore()
    fresh = reopened.create_session(photo, owns_source_path=False)
    restarted = LibraryGrades(LibraryMarks(marks.database.parent), reopened)
    try:
        result = restarted.attach(str(fresh.session_id))
        assert same_saved_snapshot(result["grade"], old)
        assert result["recovery"] == latest
        assert restarted.open_settings(photo, recovery=True).model_dump(mode="json") == latest
    finally:
        reopened.clear()


def test_rename_revalidates_against_recovery_and_carries_the_durable_grade(setup, monkeypatch):
    from hdr_finisher.library_file_commands import FILE_COMMANDS_SUPPORTED, FileCommands, FileRequest
    from hdr_finisher.library_index import LibraryIndex
    from hdr_finisher.media_browser import MediaBrowserStore
    if not FILE_COMMANDS_SUPPORTED:
        pytest.skip("File commands require Windows or macOS.")
    photo, store, session, marks, grades = setup
    browser = MediaBrowserStore(marks.database.parent)
    service = FileCommands(marks, browser, LibraryIndex(marks, browser, None), store=store)
    request = FileRequest(action="rename", paths=[str(photo)], name="new")
    store.clear()
    stale = service.plan(request)["token"]
    store.activate_session(session)
    expected = edit(store, session, 2)
    # Close is the first barrier, and the old plan must not retarget its
    # stale grade snapshot after that barrier has persisted the edit.
    store.clear()
    with pytest.raises(ValueError, match="Marks or grades changed"):
        service.execute(stale)
    calls = []
    wait = grades.wait_path
    def observe(path, **options):
        calls.append((path, options))
        wait(path, **options)
    monkeypatch.setattr(grades, "wait_path", observe)
    assert service.execute(service.plan(request)["token"])["count"] == 1
    new = photo.with_name("new.png")
    expected["source"].update(durable_path=str(new), filename=new.name)
    assert calls and all(options["descendants"] for _, options in calls)
    assert not grades._get(str(photo))
    assert grades._get(str(new))["recovery"] == expected


def test_recovery_commits_while_atomic_sidecar_replace_waits(setup, monkeypatch):
    import os
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    photo, store, session, marks, grades = setup
    ready, resume = Event(), Event()
    original = os.replace
    def block(source, target):
        if Path(target) == marks._sidecar(photo):
            ready.set()
            assert resume.wait(30)
        return original(source, target)
    monkeypatch.setattr(os, "replace", block)
    first = edit(store, session)
    session_id = str(session.session_id)
    grades.save(session_id)
    with ThreadPoolExecutor(max_workers=2) as pool:
        writer = pool.submit(marks.writer.drain)
        try:
            assert ready.wait(5)
            latest = edit(store, session, 2)
            assert pool.submit(grades.wait_session, session_id).result(timeout=5)["recovery_durable"]
        finally:
            resume.set()
        writer.result(timeout=5)
    assert same_saved_snapshot(settings(photo)["grade"], first)
    assert grades._get(str(photo))["recovery"] == latest


def test_autosave_reuses_the_already_durable_edit_recovery(setup, monkeypatch):
    photo, store, session, marks, grades = setup
    desired = edit(store, session)
    grades.wait_session(str(session.session_id))
    assert grades._get(str(photo))["recovery"] == desired
    # The autosave registers the sidecar queue through marks._save, which
    # includes the grade row in the same transaction as the queue.
    with monkeypatch.context() as patch:
        patch.setattr(grades, "_put", lambda *_: pytest.fail("duplicate recovery transaction"))
        assert grades.save(str(session.session_id))["pending"]
    marks.writer.drain()
    assert same_saved_snapshot(settings(photo)["grade"], desired)


def test_new_edit_supersedes_an_autosave_waiting_on_the_photo_drive(setup, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    photo, store, session, marks, grades = setup
    session_id = str(session.session_id)
    edit(store, session)
    original = marks._document
    ready, resume = Event(), Event()
    def slow_read(path):
        ready.set()
        assert resume.wait(5)
        return original(path)
    with monkeypatch.context() as patch, ThreadPoolExecutor(max_workers=2) as thread:
        patch.setattr(marks, "_document", slow_read)
        save = thread.submit(grades.save, session_id)
        try:
            assert ready.wait(5)
            desired = thread.submit(edit, store, session, 2).result(timeout=1)
        finally:
            resume.set()
        result = save.result(timeout=5)
    assert result["dirty"] and not result["pending"] and "picture" not in result
    grades.wait_session(session_id)
    assert grades._get(str(photo))["recovery"] == desired
    assert not Path(str(photo) + ".hdrf").exists()
    grades.save(session_id)
    marks.writer.drain()
    assert same_saved_snapshot(settings(photo)["grade"], desired)


def test_stalled_sidecar_fsync_leaves_latest_edit_recoverable(setup, monkeypatch):
    import os
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event, current_thread
    photo, store, session, marks, grades = setup
    session_id = str(session.session_id)
    original = os.fsync
    ready, resume = Event(), Event()
    def slow_flush(fd):
        if current_thread().name.startswith("slow-sidecar"):
            ready.set()
            assert resume.wait(5)
        return original(fd)
    monkeypatch.setattr(os, "fsync", slow_flush)
    edit(store, session)
    grades.save(session_id)
    with ThreadPoolExecutor(max_workers=1, thread_name_prefix="slow-sidecar") as writer:
        write = writer.submit(marks.writer.drain)
        try:
            assert ready.wait(5)
            with ThreadPoolExecutor(max_workers=1) as editor:
                newer = editor.submit(edit, store, session, 2).result(timeout=1)
            grades.wait_session(session_id)
            assert grades._get(str(photo))["recovery"] == newer
        finally:
            resume.set()
        write.result(timeout=5)
    assert grades._get(str(photo))["recovery"] == newer


def test_settings_poll_and_save_do_not_pause_helper_but_loading_grade_does(setup, monkeypatch):
    from contextlib import contextmanager
    from fastapi import APIRouter, FastAPI
    from fastapi.testclient import TestClient
    from hdr_finisher.main import library_worker
    from hdr_finisher.library_grade_api import add_grade_routes
    photo, store, session, marks, grades = setup
    pauses = []
    @contextmanager
    def busy(*args, **kwargs):
        pauses.append(True)
        yield
    monkeypatch.setattr(library_worker, "busy", busy)
    app = FastAPI()
    router = APIRouter(prefix="/api/library")
    add_grade_routes(router, marks, store)
    app.include_router(router)
    with TestClient(app) as client:
        url = f"/api/library/grade/{session.session_id}"
        for action in ("attach", "check", "save"):
            assert client.post(url, json={"action": action}).status_code == 200
        assert pauses == []
        assert client.post(url, json={"action": "load", "reuse_source": True}).status_code == 200
        assert pauses == [True]
    marks.writer.drain()


def test_round_trip_complete_document_keeps_latest_marks_albums_unknown_fields(setup):
    photo, store, session, marks, grades = setup
    marks.change([photo], MarkChange(rating=3, add_tag="Sea"))
    marks.writer.drain()
    document = settings(photo)
    document.update(albums=["Portfolio"], future={"something": [1, 2, 3]})
    outside(photo, document)
    expected = edit(store, session)
    assert grades.save(str(session.session_id))["pending"]
    marks.change([photo], MarkChange(rating=5, pick="pick"))
    marks.writer.drain()
    result = settings(photo)
    assert same_saved_snapshot(result["grade"], expected)
    assert result["marks"]["rating"] == 5 and result["marks"]["tags"] == ["Sea"]
    assert result["albums"] == ["Portfolio"] and result["future"] == {"something": [1, 2, 3]}
    reopened = open_document(store, EditDocument.model_validate(result["grade"]), photo)
    assert reopened.edit_document().model_dump(mode="json") == expected


def test_outside_non_grade_changes_never_conflict_or_get_lost(setup):
    photo, store, session, marks, grades = setup
    saved(setup)
    edit(store, session, 2)
    document = settings(photo)
    document["marks"].update(rating=4, tags=["External"])
    document.update(albums=["Outside"], future="keep")
    outside(photo, document)
    assert not grades.save(str(session.session_id))["conflict"]
    marks.writer.drain()
    assert settings(photo)["marks"]["tags"] == ["External"]
    assert settings(photo)["albums"] == ["Outside"] and settings(photo)["future"] == "keep"


@pytest.mark.parametrize("choice", ["mine", "file", "cancel"])
def test_grade_conflict_preserves_both_choices_and_cancel_pauses(setup, choice):
    photo, store, session, marks, grades = setup
    saved(setup)
    mine = edit(store, session, 2)
    document = settings(photo)
    external = deepcopy(document["grade"])
    external["global_adjustments"]["hdr"]["exposure"] = 3
    document["grade"] = external
    outside(photo, document)
    assert grades.save(str(session.session_id))["conflict"]
    assert settings(photo)["grade"] == external
    assert grades._get(str(photo))["recovery"] == mine
    result = resolve_review(grades, str(session.session_id), choice)
    if choice == "cancel":
        assert result["conflict"]
        assert grades.check(str(session.session_id))["conflict"]
        assert marks.writer.status()["attention"][0]["reason"] == "grade_conflict"
    else:
        previous = grades._get(str(photo))["previous_grade"]
        if choice == "mine":
            assert previous == external
        else:
            assert same_saved_snapshot(previous, mine)
        if choice == "mine":
            marks.writer.drain()
            assert same_saved_snapshot(settings(photo)["grade"], mine)
        else:
            assert result["reload"] and result["grade"] == external
            assert settings(photo)["grade"] == external


def test_external_grade_changed_again_while_notice_open_does_not_choose_silently(setup):
    photo, store, session, marks, grades = setup
    saved(setup)
    edit(store, session, 2)
    document = settings(photo)
    document["grade"]["global_adjustments"]["hdr"]["exposure"] = 3
    outside(photo, document)
    grades.save(str(session.session_id))
    review = grades.status(str(session.session_id))
    document["grade"]["global_adjustments"]["hdr"]["exposure"] = 4
    outside(photo, document)
    assert resolve_review(grades, str(session.session_id), "mine", review)["changed_again"]
    assert settings(photo)["grade"] == document["grade"]


@pytest.mark.parametrize("held", [False, True])
def test_conflict_checks_only_write_and_log_exact_transitions(setup, monkeypatch, held):
    photo, store, session, marks, grades = setup
    baseline = saved(setup)
    edit(store, session, 2)
    sid = str(session.session_id)
    if held:
        assert grades.save(sid)["pending"]
    events, writes = [], []
    monkeypatch.setattr("hdr_finisher.library_grades.log", lambda event, **fields:
                        events.append((fields["transition"], fields["caller"])) if event == "grade_conflict" else None)
    put = grades._put

    def count_write(*args):
        writes.append(args[0])
        return put(*args)

    monkeypatch.setattr(grades, "_put", count_write)
    disk = settings(photo)
    disk["grade"]["global_adjustments"]["hdr"].update(exposure=3.0, contrast=0)
    outside(photo, disk)
    if held:
        marks.writer.drain()
    for _ in range(5):
        assert grades.check(sid)["conflict"]
    assert writes == [str(photo)]
    assert events == [("opened", "writer" if held else "check")]

    def review_change():
        outside(photo, disk)
        for _ in range(5):
            assert grades.check(sid)["conflict"]
        state = grades._get(str(photo))
        assert marks.writer.fingerprint(state["external"]) == marks.writer.fingerprint(disk["grade"])

    disk["grade"]["global_adjustments"]["hdr"]["contrast"] = 0.0
    review_change()
    disk["grade"]["saved_at"] = "2026-12-09T00:00:00+00:00"
    review_change()
    assert events[-2:] == [("external_changed", "check")] * 2
    assert len(writes) == 3
    disk["grade"] = grades._get(str(photo))["held_grade"] if held else baseline
    outside(photo, disk)
    for _ in range(5):
        assert not grades.check(sid)["conflict"]
    assert events[-1] == ("cleared", "check") and len(events) == 4
    assert len(writes) == 4


def test_queued_autosave_rechecks_grade_before_write(setup):
    photo, store, session, marks, grades = setup
    saved(setup)
    mine = edit(store, session, 2)
    grades.save(str(session.session_id))
    document = settings(photo)
    document["grade"]["global_adjustments"]["hdr"]["exposure"] = 4
    outside(photo, document)
    marks.writer.drain()
    assert settings(photo)["grade"] == document["grade"]
    assert grades.status(str(session.session_id))["conflict"]
    assert grades._get(str(photo))["recovery"] == mine


def test_clean_grade_picks_up_external_grade_without_question(setup):
    photo, store, session, marks, grades = setup
    saved(setup)
    document = settings(photo)
    document["grade"]["global_adjustments"]["hdr"]["exposure"] = 3
    outside(photo, document)
    result = grades.check(str(session.session_id))
    assert result["reload"] and not result["conflict"]
    assert result["grade"] == document["grade"]


def test_autosave_off_recovery_and_conflict_survive_restart_without_applying(setup):
    photo, store, session, marks, grades = setup
    initial = saved(setup)
    mine = edit(store, session, 2)
    grades.wait_session(str(session.session_id))
    assert same_saved_snapshot(settings(photo)["grade"], initial)
    restarted_store = SessionStore()
    restarted_session = restarted_store.get(restarted_store.create_session(photo).session_id)
    restarted = LibraryGrades(LibraryMarks(marks.database.parent), restarted_store)
    result = restarted.attach(str(restarted_session.session_id))
    assert result["recovery"] == mine and same_saved_snapshot(result["grade"], initial)
    assert restarted_session.edit_document().model_dump(mode="json") != mine
    restarted_store.clear()


@pytest.mark.parametrize("failure", [errno.EACCES, errno.ENOSPC, errno.EBUSY])
def test_write_failure_retains_grade_and_recovers(setup, monkeypatch, failure):
    photo, store, session, marks, grades = setup
    expected = edit(store, session)
    grades.save(str(session.session_id))
    original = marks._write_sidecar
    def blocked(*args, **kwargs):
        raise OSError(failure, "test interruption")
    monkeypatch.setattr(marks, "_write_sidecar", blocked)
    marks.writer.drain()
    assert grades.status(str(session.session_id))["pending"]
    assert grades._get(str(photo))["recovery"] == expected
    monkeypatch.setattr(marks, "_write_sidecar", original)
    marks.writer.retry(str(photo.parent), grades.status(str(session.session_id))["reason"])
    marks.writer.drain()
    assert same_saved_snapshot(settings(photo)["grade"], expected)
    assert not grades.status(str(session.session_id))["pending"]


def test_unreadable_file_is_untouched_then_recovers(setup):
    photo, store, session, marks, grades = setup
    initial = saved(setup)
    expected = edit(store, session, 2)
    Path(str(photo) + ".hdrf").write_bytes(b"invalid settings")
    grades.save(str(session.session_id))
    marks.writer.drain()
    assert Path(str(photo) + ".hdrf").read_bytes() == b"invalid settings"
    restored = marks._new_document(marks._rows([str(photo)])[str(photo)])
    restored["grade"] = initial
    outside(photo, restored)
    marks.writer.retry(str(photo.parent), "unreadable")
    marks.writer.drain()
    assert same_saved_snapshot(settings(photo)["grade"], expected)


def test_external_change_during_temporary_preparation_keeps_whole_file(setup, monkeypatch):
    photo, store, session, marks, grades = setup
    saved(setup)
    edit(store, session, 2)
    grades.save(str(session.session_id))
    original = marks.writer.is_current
    def change_before_replace(path, revision):
        document = settings(photo)
        document["grade"]["global_adjustments"]["hdr"]["exposure"] = 4
        outside(photo, document)
        return original(path, revision)
    monkeypatch.setattr(marks.writer, "is_current", change_before_replace)
    marks.writer.drain()
    assert settings(photo)["grade"]["global_adjustments"]["hdr"]["exposure"] == 4
    monkeypatch.setattr(marks.writer, "is_current", original)
    marks.writer.drain()
    assert grades.status(str(session.session_id))["conflict"]


def test_disconnected_folder_queues_grade_without_false_conflict_and_recovers(setup, tmp_path):
    import os
    photo, store, session, marks, grades = setup
    saved(setup)
    expected = edit(store, session, 2)
    # Move just this disposable photo's folder, never an owner's folder.
    disconnected = tmp_path / "disconnected"
    connected = tmp_path / "connected"
    connected.mkdir()
    # The fixture photo is in tmp_path itself; give it a private folder first.
    new_photo = connected / photo.name
    photo.replace(new_photo)
    Path(str(photo) + ".hdrf").replace(Path(str(new_photo) + ".hdrf"))
    session.durable_source_path = new_photo
    grades.sessions[str(session.session_id)] = str(new_photo)
    state = grades._get(str(photo))
    state["baseline"]["source"]["durable_path"] = str(new_photo)
    grades._put(str(new_photo), state)
    os.rename(connected, disconnected)
    result = grades.save(str(session.session_id))
    assert result["pending"] and not result["conflict"]
    marks.writer.drain()
    assert grades.status(str(session.session_id))["reason"] == "offline"
    os.rename(disconnected, connected)
    marks.writer.retry(str(connected), "offline")
    marks.writer.drain()
    assert grade_key(settings(new_photo)["grade"]) == grade_key(expected)


def test_opened_sidecar_and_project_produce_identical_reference_branches(setup, tmp_path):
    from hdr_finisher.exporters import _render_export_branch
    from hdr_finisher.models import PreviewKind, ExportSettings
    photo, store, session, marks, grades = setup
    expected = saved(setup)
    project = tmp_path / "same.hdrfinisher"
    save_project(session, project)
    from_project = open_project(store, project)
    project_frames = [_render_export_branch(from_project, ExportSettings(), lane, from_project.adjustments) for lane in PreviewKind]
    from_settings = open_document(store, EditDocument.model_validate(settings(photo)["grade"]), photo)
    assert same_saved_snapshot(from_settings.edit_document().model_dump(mode="json"), expected)
    for lane, reference in zip(PreviewKind, project_frames):
        actual = _render_export_branch(from_settings, ExportSettings(), lane, from_settings.adjustments)
        np.testing.assert_array_equal(actual, reference)


@pytest.mark.slow
@pytest.mark.needs_native_helper
@pytest.mark.parametrize("format_name", ["jpeg_ultrahdr", "avif_gain_map", "jpegxl_hdr"])
def test_sidecar_and_project_export_and_proof_are_byte_identical(setup, tmp_path, format_name):
    import hashlib
    from hdr_finisher.capabilities import probe_capabilities
    from hdr_finisher.exporters import build_export_backends
    from hdr_finisher.models import CapabilityStatus, ExportSettings, ProofArtifactRequest
    from hdr_finisher.proofing import ProofArtifactStore
    from helpers.avif_test_settings import agreement_encoding
    from test_proof_export_identity import FORMATS
    capability, suffix = FORMATS[format_name]
    capabilities = probe_capabilities()
    if capabilities[capability].status != CapabilityStatus.AVAILABLE:
        pytest.skip(f"{capability} is not available")
    backend = build_export_backends(capabilities)[format_name]
    photo, store, session, marks, grades = setup
    saved(setup)
    project = tmp_path / "reference.hdrfinisher"
    save_project(session, project)
    opened = [open_project(store, project), open_document(store, EditDocument.model_validate(settings(photo)["grade"]), photo)]
    encoding = agreement_encoding(format_name, quality=ExportSettings().quality)
    hashes = []
    proofs = ProofArtifactStore()
    try:
        for index, graded in enumerate(opened):
            result = backend.export(graded, ExportSettings(**encoding,
                output_path=str(tmp_path / f"export-{index}{suffix}"), overwrite=True))
            assert result.accepted, result.message
            digest = hashlib.sha256(Path(result.output_path).read_bytes()).hexdigest()
            proof = proofs.create(graded, ProofArtifactRequest(adjustments=graded.adjustments,
                **encoding, full_size=True), backend)
            assert proof.sha256 == digest
            hashes.append(digest)
        assert hashes[0] == hashes[1]
    finally:
        proofs.clear()


def test_indexing_many_large_saved_grades_does_not_lock_the_library(setup, tmp_path):
    """A big indexing write must not wait on its own reads (October 18, 2026)."""
    _, _, _, marks, grades = setup
    folder = tmp_path / "shoot"
    folder.mkdir()
    paths = [str(folder / f"DSC{n:05}.ARW") for n in range(45)]
    bulky = {"history": ["x" * 4000] * 40}
    for path in paths:
        grades._put(path, {"default": bulky, "previous_grade": bulky})
    documents = [{"grade": {"exposure": n}, "grade_history": {}} for n in range(45)]
    grades.observe_documents(paths, documents)
    assert [grades._get(path)["indexed_grade"] for path in paths] == [{"exposure": n} for n in range(45)]


def test_conflict_clears_when_the_file_returns_to_the_saved_grade(setup):
    """Steve, October 18, 2026: a stale conflict reopened its dialog on every close."""
    photo, store, session, marks, grades = setup
    saved(setup)
    edit(store, session, 2)
    document = settings(photo)
    baseline = deepcopy(document["grade"])
    external = deepcopy(baseline)
    external["global_adjustments"]["hdr"]["exposure"] = 3
    document["grade"] = external
    outside(photo, document)
    assert grades.save(str(session.session_id))["conflict"]
    document["grade"] = baseline
    outside(photo, document)

    assert not grades.check(str(session.session_id), unsaved=True)["conflict"]
    assert grades._get(str(photo))["previous_grade"] == external
    assert "changed_again" not in resolve_review(grades, str(session.session_id), "mine")


def test_resolving_a_rival_that_reverted_after_review_does_not_save_the_open_draft(setup):
    photo, store, session, _, grades = setup
    saved(setup)
    baseline = settings(photo)
    sid = str(session.session_id)
    edit(store, session, 2)
    rival = deepcopy(baseline)
    rival["grade"]["global_adjustments"]["hdr"]["exposure"] = 3.0
    outside(photo, rival)
    review = grades.check(sid)
    assert review["conflict"]

    outside(photo, baseline)
    reply = resolve_review(grades, sid, "mine", review)
    assert not reply["conflict"] and reply["resolution_retry"] and reply["resolution_message"]
    assert reply["dirty"] and session.adjustments.hdr.exposure == 2
    assert settings(photo) == baseline


@pytest.mark.serial  # Native helper/process startup deadlines need uncontended CPU.
def test_grade_save_reaches_disk_while_grade_scope_and_gesture_hold_helper(setup):
    from hdr_finisher.library_worker import LibraryWorker
    photo, store, session, marks, grades = setup
    worker = LibraryWorker(photo.parent / "worker")
    marks.writer._busy = lambda: worker.status()["writer_pause_owners"]
    try:
        with worker.busy("POST /api/session/photo/scopes", grade=True):
            worker.pause("client:grading", True)
            expected = edit(store, session)
            assert grades.save(str(session.session_id))["pending"]
            marks.writer.drain()
            assert worker.status()["paused"]
            assert not grades.status(str(session.session_id))["pending"]
            assert same_saved_snapshot(settings(photo)["grade"], expected)
    finally:
        worker.close()
