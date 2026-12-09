"""Grade review is index-only, and the writer never replaces a stale review."""
from copy import deepcopy
from datetime import timedelta
import errno
import json
import os
from pathlib import Path
from weakref import ref

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

from hdr_finisher.library_copies import LibraryCopies, SEPARATOR
from hdr_finisher.library_grade_api import add_grade_routes
from hdr_finisher.library_grades import LibraryGrades, grade_saved_at, same_saved_snapshot
from hdr_finisher.library_marks import LibraryMarks, MarkChange
from hdr_finisher.projects import open_document
from hdr_finisher.sessions import SessionStore
from test_library_grades import edit, outside, resolve_review, saved, settings, setup


def grade_client(marks, store):
    app, router = FastAPI(), APIRouter()
    add_grade_routes(router, marks, store)
    app.include_router(router)
    return TestClient(app)


def grade_command(client, session_id, action, **detail):
    response = client.post(f"/grade/{session_id}", json={"action": action, **detail})
    assert response.status_code == 200, response.text
    return response.json()


def restore_draft(client, store, grades, photo, key, draft):
    opened = open_document(store, grades.open_settings(photo, key), photo)
    attached = grade_command(client, opened.session_id, "attach", item_key=key)
    assert attached["recovery"] == draft
    return grade_command(client, opened.session_id, "load", document=attached["recovery"],
                         recovery=True, reuse_source=True)["session"]


def python_rival(setup):
    photo, store, session, marks, grades = setup
    saved(setup)
    edit(store, session, 2)
    document = settings(photo)
    document["grade"]["global_adjustments"]["hdr"].update(exposure=3.0, contrast=0.0)
    outside(photo, document)
    return document


@pytest.mark.parametrize("choice", ["mine", "file", "both"])
def test_grade_choice_uses_exact_server_fingerprint_for_python_rival(setup, choice):
    photo, store, session, marks, grades = setup
    document = python_rival(setup)
    client = grade_client(marks, store)
    sid = str(session.session_id)
    imported = document["grade"]
    checked = grade_command(client, sid, "check", unsaved=True)
    exact = grades.manage.signature(imported)
    assert checked["external_fingerprint"] == exact and "external" not in checked
    # A browser reserializes 0.0 (and 3.0) as integers.
    normalized = json.loads(json.dumps(imported), parse_float=lambda n: int(float(n)) if float(n).is_integer() else float(n))
    assert grades.manage.signature(normalized) != exact
    result = grade_command(client, sid, "resolve", choice=choice, external_fingerprint=exact,
                           expected_revision=checked["revision"])
    assert not result["conflict"]

    if choice == "file":
        assert result["reload"] and settings(photo) == document
        loaded = grade_command(client, sid, "load", document=normalized, expected_revision=result["revision"])
        assert grades.manage.signature(grades._get(str(photo))["baseline"]) == exact
        assert grades.manage.signature(grades._get(str(photo))["indexed_grade"]) == exact
        current = store.get(loaded["session"]["session_id"])
        assert current.adjustments.hdr.exposure == 3
        sid = str(current.session_id)
        assert not grade_command(client, sid, "check").get("reload")
        edit(store, current, 4)
        document["grade"]["global_adjustments"]["hdr"]["exposure"] = 5.0
        outside(photo, document)
        second = grade_command(client, sid, "check")
        assert second["conflict"] and second["external_fingerprint"] != exact
        assert not grade_command(client, sid, "resolve", choice="mine", expected_revision=second["revision"],
                                 external_fingerprint=second["external_fingerprint"])["conflict"]
        assert settings(photo)["grade"]["global_adjustments"]["hdr"]["exposure"] == 4
    else:
        written = settings(photo)
        assert written["grade"]["global_adjustments"]["hdr"]["exposure"] == 2
        assert grades.manage.signature(written["grade_history"]["previous_grade"]) == exact
        if choice == "both":
            assert grades.manage.signature(written["virtual_copies"][0]["grade"]) == exact


@pytest.mark.parametrize("bad_review,outcome", [
    ("missing", "rejected"), ("malformed", "rejected"), ("stale", "changed_again"), ("edited", "rejected"),
])
def test_grade_choice_rejects_invalid_or_stale_review(setup, monkeypatch, bad_review, outcome):
    photo, store, session, marks, grades = setup
    document = python_rival(setup)
    client = grade_client(marks, store)
    sid = str(session.session_id)
    reviewed = grade_command(client, sid, "check", unsaved=True)
    detail = {"external_fingerprint": reviewed["external_fingerprint"], "expected_revision": reviewed["revision"]}
    if bad_review == "missing":
        del detail["external_fingerprint"]
    elif bad_review == "malformed":
        detail["external_fingerprint"] = "not-a-fingerprint"
    elif bad_review == "stale":
        document["grade"]["global_adjustments"]["hdr"]["contrast"] = 0
        outside(photo, document)
        assert grade_command(client, sid, "check")["external_fingerprint"] != detail["external_fingerprint"]
    else:
        edit(store, session, 4)
    disk = Path(str(photo) + ".hdrf").read_bytes()
    events = []
    monkeypatch.setattr("hdr_finisher.library_manage_grades.log", lambda event, **fields: events.append((event, fields)))
    reply = grade_command(client, sid, "resolve", choice="mine", **detail)
    assert reply["conflict"] and reply["resolution_message"]
    assert reply.get("changed_again") if outcome == "changed_again" else reply["resolution_retry"]
    assert Path(str(photo) + ".hdrf").read_bytes() == disk
    assert session.adjustments.hdr.exposure == (4 if bad_review == "edited" else 2)
    assert [(event, fields["outcome"], fields["revision"]) for event, fields in events] == [
        ("grade_resolution_outcome", outcome, reviewed["revision"]),
    ]


def test_saving_open_copy_after_folder_observes_removal_keeps_grade_for_review(setup):
    photo, store, _, marks, grades = setup
    original = saved(setup)
    copies = LibraryCopies(marks)
    key = copies.create(photo)["path"]
    marks.writer.drain()
    opened = open_document(store, grades.open_settings(photo, key), photo)
    sid = str(opened.session_id)
    grades.attach(sid, key)
    draft = edit(store, opened, 2)
    document = settings(photo)
    document["virtual_copies"] = []
    outside(photo, document)
    marks.read([str(photo)], canonical=True)

    result = grades.save(sid)
    marks.writer.drain()
    assert result["conflict"] and result["dirty"] and not result["pending"]
    assert grades.status(sid)["conflict"] and not marks.writer._snapshot(str(photo))
    assert any(key in group["photos"] for group in grades.attention())
    assert grades.manage.review([key])["rows"]
    assert settings(photo) == document

    client = grade_client(marks, store)
    checked = grade_command(client, sid, "check")
    assert checked["external_fingerprint"] == grades.manage.signature(None)
    assert not grade_command(client, sid, "resolve", choice="restore_copy",
                             external_fingerprint=checked["external_fingerprint"], expected_revision=checked["revision"])["conflict"]
    restored = settings(photo)
    assert restored["grade"] == original
    assert restored["virtual_copies"][0]["photo_id"] == key.split(SEPARATOR)[1]
    assert restored["virtual_copies"][0]["grade"]["global_adjustments"] == draft["global_adjustments"]


@pytest.mark.parametrize("observation", ["grade check", "autosave", "another folder check", "open settings", "restart"])
def test_removed_copy_detected_after_clean_folder_check(setup, observation):
    photo, store, _, marks, grades = setup
    saved(setup)
    copies = LibraryCopies(marks)
    key = copies.create(photo)["path"]
    sibling = copies.create(photo)["path"]
    marks.writer.drain()
    sibling_session = open_document(store, grades.open_settings(photo, sibling), photo)
    grades.attach(str(sibling_session.session_id), sibling)
    edit(store, sibling_session, 3)
    grades.wait_session(str(sibling_session.session_id))

    opened = open_document(store, grades.open_settings(photo, key), photo)
    sid = str(opened.session_id)
    grades.attach(sid, key)
    document = settings(photo)
    document["virtual_copies"] = [item for item in document["virtual_copies"]
                                  if item["photo_id"] != key.split(SEPARATOR)[1]]
    outside(photo, document)
    marks.read([str(photo)], canonical=True)
    assert not grades.status(sid)["copy_removed"]
    edit(store, opened, 2)
    grades.wait_session(sid)

    with grade_client(marks, store) as client:
        if observation == "grade check":
            assert grades.check(sid, unsaved=True)["copy_removed"]
        elif observation == "autosave":
            assert grades.save(sid)["copy_removed"]
        elif observation == "another folder check":
            marks.read([str(photo)], canonical=True)
            assert grades.status(sid)["copy_removed"]
        elif observation == "open settings":
            opened_again = client.post("/open-settings", json={"path": str(photo), "item_key": key})
            assert opened_again.status_code == 200
            assert opened_again.json()["copy_removed"]
        store.clear(drain_recovery=False)
        # No save/check in the crash case. Reopen the database with a fresh store.
        if observation == "restart":
            restarted_store = SessionStore()
            restarted_marks = LibraryMarks(marks.database.parent)
            try:
                with grade_client(restarted_marks, restarted_store) as restarted:
                    rows = {row["path"]: row for row in restarted.get("/grade-recovery").json()["photos"]}
                    assert rows[key]["copy_removed"]
                    assert not rows[sibling].get("copy_removed")
                assert any(group["reason"] == "grade_copy_removed" and group["photos"] == [key]
                           for group in restarted_marks.grades.attention())
            finally:
                restarted_marks.grades.recovery.close()
        rows = {row["path"]: row for row in client.get("/grade-recovery").json()["photos"]}
        assert rows[key]["copy_removed"]
        assert not rows[sibling].get("copy_removed")
        assert any(group["reason"] == "grade_copy_removed" and group["photos"] == [key]
                   for group in grades.attention())
        assert settings(photo) == document
        restored = client.post("/restore-removed-copy", json={"paths": [key]})
        assert restored.status_code == 200 and restored.json()["queued"] == 1
        marks.writer.drain()
        copies = {item["photo_id"]: item for item in settings(photo)["virtual_copies"]}
        assert copies[key.split(SEPARATOR)[1]]["grade"]["global_adjustments"]["hdr"]["exposure"] == 2
        assert copies[sibling.split(SEPARATOR)[1]] == document["virtual_copies"][0]
        assert client.get("/grade-recovery").json()["photos"] == [{"path": sibling}]


@pytest.mark.parametrize("save_again", [False, True])
def test_restore_copy_from_activity_uses_edits_after_removed_notice(setup, save_again):
    photo, store, _, marks, grades = setup
    saved(setup)
    copies = LibraryCopies(marks)
    key = copies.create(photo)["path"]
    marks.writer.drain()
    opened = open_document(store, grades.open_settings(photo, key), photo)
    sid = str(opened.session_id)
    grades.attach(sid, key)
    edit(store, opened, 2)
    document = settings(photo)
    document["virtual_copies"] = []
    outside(photo, document)
    assert grades.save(sid)["copy_removed"]

    edit(store, opened, 4)
    grades.wait_session(sid)
    if save_again:
        assert grades.save(sid)["copy_removed"]
    store.clear()
    assert grades.manage.restore_copy(key)["queued"] == 1
    marks.writer.drain()

    restored = settings(photo)
    assert restored["grade"] == document["grade"]
    assert restored["virtual_copies"][0]["grade"]["global_adjustments"]["hdr"]["exposure"] == 4
    assert not grades.attention()
    assert grades.attach(str(open_document(store, grades.open_settings(photo, key), photo).session_id), key)["recovery"] is None

@pytest.mark.parametrize("reapply_draft", [False, True])
def test_restore_orders_library_grade_and_independent_draft(setup, reapply_draft):
    photo, store, _, marks, grades = setup
    original = saved(setup)
    copies = LibraryCopies(marks)
    key = copies.create(photo)["path"]
    marks.writer.drain()
    opened = open_document(store, grades.open_settings(photo, key), photo)
    grades.attach(str(opened.session_id), key)
    draft = edit(store, opened, 3)
    grades.wait_session(str(opened.session_id))
    store.clear()
    choice = deepcopy(original)
    choice["global_adjustments"]["hdr"]["exposure"] = 4
    # A later Library operation does not consume an independent earlier draft.
    grades.history.rewrite([key], targets={key: choice}, preserve_dates=True)
    if reapply_draft:
        # Opening the earlier draft again is a fresh choice even if it hasn't
        # changed. It's now newer than the queued Library grade.
        with grade_client(marks, store) as client:
            assert restore_draft(client, store, grades, photo, key, draft)["dirty"]
        store.clear()
    document = settings(photo)
    document["virtual_copies"] = []
    outside(photo, document)
    marks.writer.drain()
    assert grades.manage.restore_copy(key)["queued"] == 1
    marks.writer.drain()
    written = settings(photo)["virtual_copies"][0]["grade"]
    expected = draft if reapply_draft else choice
    assert written["global_adjustments"] == expected["global_adjustments"]
    reopened = open_document(store, grades.open_settings(photo, key), photo)
    assert grades.attach(str(reopened.session_id), key)["recovery"] == (None if reapply_draft else draft)


@pytest.mark.parametrize("autosave", [False, True], ids=["autosave-off", "autosave-on"])
@pytest.mark.parametrize("restore_from", ["Grade", "Activity", "restart"])
@pytest.mark.parametrize("held", [False, True], ids=["queued", "held"])
def test_removed_copy_restores_explicitly_reopened_draft(setup, autosave, restore_from, held):
    photo, store, _, marks, grades = setup
    original = saved(setup)
    key = LibraryCopies(marks).create(photo)["path"]
    marks.writer.drain()
    opened = open_document(store, grades.open_settings(photo, key), photo)
    grades.attach(str(opened.session_id), key)
    draft = edit(store, opened, 3)
    store.clear()
    choice = deepcopy(original)
    choice["global_adjustments"]["hdr"]["exposure"] = 4
    grades.history.rewrite([key], targets={key: choice})
    if held:
        conflict = settings(photo)
        conflict["virtual_copies"][0]["grade"]["global_adjustments"]["hdr"]["exposure"] = 5
        outside(photo, conflict)
        marks.writer.drain()

    with grade_client(marks, store) as client:
        restored = restore_draft(client, store, grades, photo, key, draft)
        sid = restored["session_id"]
        assert restored["dirty"] and same_saved_snapshot(store.get(sid).edit_document().model_dump(mode="json"), draft)
        document = settings(photo)
        document["virtual_copies"] = []
        outside(photo, document)
        # Grade polls for conflicts before it considers idle autosave.
        checked = grade_command(client, sid, "check", unsaved=restored["dirty"])
        if autosave and not checked["conflict"]:
            checked = grade_command(client, sid, "save")
        assert checked["copy_removed"] and checked["dirty"]
        if restore_from == "Grade":
            marks.writer.drain()
            resolved = grade_command(client, sid, "resolve", choice="restore_copy", expected_revision=checked["revision"],
                                     external_fingerprint=checked["external_fingerprint"])
            assert not resolved["conflict"] and not resolved["dirty"]
            assert same_saved_snapshot(settings(photo)["virtual_copies"][0]["grade"],
                                       store.get(sid).edit_document().model_dump(mode="json"))
        else:
            store.clear(drain_recovery=restore_from == "Activity")
            marks.writer.drain()
            if restore_from == "restart":
                grades.recovery.close()
                store, marks = SessionStore(), LibraryMarks(marks.database.parent)
            with grade_client(marks, store) as recovery_client:
                assert recovery_client.get("/grade-recovery").json()["photos"] == [{"path": key, "copy_removed": True}]
                response = recovery_client.post("/restore-removed-copy", json={"paths": [key]})
                assert response.status_code == 200 and response.json()["queued"] == 1
                marks.writer.drain()
                assert not recovery_client.get("/grade-recovery").json()["photos"]
    written = settings(photo)
    assert written["grade"] == original
    assert written["virtual_copies"][0]["photo_id"] == key.split(SEPARATOR)[1]
    assert same_saved_snapshot(written["virtual_copies"][0]["grade"], draft)


def test_live_copy_restore_prefers_open_document_over_stored_intent(setup):
    photo, store, _, marks, grades = setup
    original = saved(setup)
    key = LibraryCopies(marks).create(photo)["path"]
    marks.writer.drain()
    # Grade prepared this snapshot just before a Library write was queued.
    shown = grades.open_settings(photo, key)
    choice = deepcopy(original)
    choice["global_adjustments"]["hdr"]["exposure"] = 4
    store.clear()
    grades.history.rewrite([key], targets={key: choice})
    opened = open_document(store, shown, photo)
    document = settings(photo)
    document["virtual_copies"] = []
    with grade_client(marks, store) as client:
        grade_command(client, opened.session_id, "attach", item_key=key)
        outside(photo, document)
        checked = grade_command(client, opened.session_id, "check")
        assert checked["copy_removed"]
        marks.writer.drain()
        resolved = grade_command(client, opened.session_id, "resolve", choice="restore_copy", expected_revision=checked["revision"],
                                 external_fingerprint=checked["external_fingerprint"])
        assert not resolved["conflict"] and not resolved["dirty"]
    assert same_saved_snapshot(settings(photo)["virtual_copies"][0]["grade"],
                               opened.edit_document().model_dump(mode="json"))


@pytest.mark.parametrize("edit_again", [False, True])
def test_use_file_keeps_old_screen_dirty_until_loaded(setup, edit_again):
    photo, store, session, marks, grades = setup
    saved(setup)
    sid = str(session.session_id)
    mine = edit(store, session, 2)
    document = settings(photo)
    document["grade"]["global_adjustments"]["hdr"]["exposure"] = 3
    outside(photo, document)
    with grade_client(marks, store) as client:
        checked = grade_command(client, sid, "check", unsaved=True)
        result = grade_command(client, sid, "resolve", choice="file", expected_revision=checked["revision"],
                               external_fingerprint=checked["external_fingerprint"])
        assert result["reload"] and result["dirty"]
        assert same_saved_snapshot(store.get(sid).edit_document().model_dump(mode="json"), mine)
        detail = {"document": result["grade"], "expected_revision": result["revision"]}
        if edit_again:
            latest = edit(store, session, 4)
            response = client.post(f"/grade/{sid}", json={"action": "load", **detail})
            assert response.status_code == 409
            assert store.get(sid).dirty and store.get(sid).edit_document().model_dump(mode="json") == latest
            assert settings(photo) == document
            return
        loaded = grade_command(client, sid, "load", **detail)["session"]
        assert not loaded["dirty"]
        assert same_saved_snapshot(settings(photo)["grade"],
                                   store.get(loaded["session_id"]).edit_document().model_dump(mode="json"))


@pytest.mark.parametrize("later_draft", [False, True])
def test_drain_surfaces_pending_grade_of_copy_absent_from_indexed_baseline(setup, later_draft):
    photo, store, _, marks, grades = setup
    saved(setup)
    copies = LibraryCopies(marks)
    key = copies.create(photo)["path"]
    marks.writer.drain()
    opened = open_document(store, grades.open_settings(photo, key), photo)
    sid = str(opened.session_id)
    grades.attach(sid, key)
    authored = edit(store, opened, 2)
    assert grades.save(sid)["pending"]
    if later_draft:
        authored = edit(store, opened, 3)
        grades.wait_session(sid)
    store.clear()
    document = settings(photo)
    document["virtual_copies"] = []
    outside(photo, document)
    # Reproduce a queued grade that predates the removal guard, with the
    # copy already forgotten by the folder index.
    with marks._connect() as db:
        copies.put(db, str(photo), {"baseline": []})

    marks.writer.drain()
    assert not grades._get(key)["pending"] and not marks.writer._snapshot(str(photo))
    assert key in grades.import_paths()
    assert settings(photo)["virtual_copies"] == []
    assert grades.manage.restore_copy(key)["queued"] == 1
    marks.writer.drain()
    assert not grades.manage.status()["skipped"]
    assert settings(photo)["virtual_copies"][0]["grade"]["global_adjustments"] == authored["global_adjustments"]


@pytest.mark.parametrize("choice,interrupt", [("file", False), ("mine", False), ("mine", True)])
@pytest.mark.parametrize("separate_draft", [False, True])
def test_batch_resolution_retires_only_the_matching_draft(setup, monkeypatch, choice, interrupt, separate_draft):
    photo, store, session, marks, grades = setup
    saved(setup)
    sid = str(session.session_id)
    edit(store, session, 2)
    assert grades.save(sid)["pending"]
    document = settings(photo)
    document["grade"]["global_adjustments"]["hdr"]["exposure"] = 3
    outside(photo, document)
    marks.writer.drain()
    draft = edit(store, session, 4) if separate_draft else None
    grades.wait_session(sid)
    store.clear()
    grades.manage.enqueue(grades.manage.review([str(photo)])["rows"], choice, False)
    if interrupt:
        class Interrupted(BaseException):
            pass

        with monkeypatch.context() as crash:
            crash.setattr(grades.manage, "_finish", lambda *_: (_ for _ in ()).throw(Interrupted()))
            with pytest.raises(Interrupted):
                marks.writer.drain()
        assert grades.manage.status()["waiting"] == 1
    marks.writer.drain()

    assert settings(photo)["grade"]["global_adjustments"]["hdr"]["exposure"] == (3 if choice == "file" else 2)
    reopened = open_document(store, grades.open_settings(photo), photo)
    assert grades.attach(str(reopened.session_id))["recovery"] == draft


@pytest.mark.parametrize("protected", [False, True])
def test_unwritten_grade_stays_flagged_when_disk_matches_its_baseline(setup, protected):
    photo, store, session, marks, grades = setup
    saved(setup)
    baseline = settings(photo)
    authored = edit(store, session, 2)
    assert grades.save(str(session.session_id))["pending"]
    changed = deepcopy(baseline)
    if protected:
        changed["grade"]["app_version"] = "99.0.0"
    else:
        changed["grade"]["global_adjustments"]["hdr"]["exposure"] = 3
    outside(photo, changed)
    marks.writer.drain()
    if not protected:
        outside(photo, baseline)
    store.clear()
    marks.read([str(photo)], canonical=True)
    reopened = open_document(store, grades.open_settings(photo), photo)
    sid = str(reopened.session_id)
    attached = grades.attach(sid)
    status = grades.check(sid)
    assert attached["grade"]["global_adjustments"] == authored["global_adjustments"]
    assert status["conflict"] and grades.describe([str(photo)])[str(photo)]["import_waiting"]
    assert settings(photo) == (changed if protected else baseline)
    assert resolve_review(grades, sid, "mine")["conflict"] is False
    assert settings(photo)["grade"]["global_adjustments"] == authored["global_adjustments"]


def test_virtual_grade_write_reports_the_physical_file_failure(setup, monkeypatch):
    photo, store, _, marks, grades = setup
    saved(setup)
    copies = LibraryCopies(marks)
    copies.create(str(photo))
    marks.writer.drain()
    key = str(photo) + SEPARATOR + settings(photo)["virtual_copies"][0]["photo_id"]
    opened = open_document(store, grades.open_settings(photo, key), photo)
    sid = str(opened.session_id)
    grades.attach(sid, key)
    edit(store, opened, 4)
    grades.save(sid)
    monkeypatch.setattr(marks, "_write_sidecar", lambda *a, **k: (_ for _ in ()).throw(OSError(errno.EBUSY, "Busy")))
    marks.writer.drain()
    assert grades.status(sid)["reason"] == "locked"


@pytest.mark.parametrize("rename_queued", [False, True])
def test_rival_copy_grade_does_not_block_the_sidecar_writer(setup, rename_queued):
    photo, store, _, marks, grades = setup
    original_grade = saved(setup)
    copies = LibraryCopies(marks)
    copies.create(str(photo))
    marks.writer.drain()
    document = settings(photo)
    copy = document["virtual_copies"][0]
    key = str(photo) + SEPARATOR + copy["photo_id"]
    opened = open_document(store, grades.open_settings(photo, key), photo)
    sid = str(opened.session_id)
    grades.attach(sid, key)
    authored = edit(store, opened, 2)
    assert grades.save(sid)["pending"]
    store.clear()
    if rename_queued:
        copies.rename(key, "New name")
    copy["grade"]["global_adjustments"]["hdr"]["exposure"] = 3
    outside(photo, document)
    marks.writer.drain()
    assert not marks.writer._snapshot(str(photo))
    written = settings(photo)
    assert written["grade"] == original_grade
    assert written["virtual_copies"][0]["grade"] == copy["grade"]
    if rename_queued:
        assert written["virtual_copies"][0]["name"] == "New name"
    review = grades.manage.review([str(photo), key])
    assert [row["path"] for row in review["rows"]] == [key]
    grades.manage.enqueue(review["rows"], "mine", True)
    marks.writer.drain()
    copy = settings(photo)["virtual_copies"][0]
    assert copy["grade"]["global_adjustments"] == authored["global_adjustments"]
    assert copy["grade_history"]["previous_grade"]["global_adjustments"]["hdr"]["exposure"] == 3


@pytest.mark.parametrize("action", ["save", "resolve"])
def test_offline_grade_queue_does_not_replace_unread_marks_or_albums(setup, monkeypatch, action):
    photo, store, session, marks, grades = setup
    saved(setup)
    document = settings(photo)
    document["marks"] = {"rating": 5, "pick": "pick", "tags": ["keepers"]}
    document["albums"] = ["On disk"]
    if action == "resolve":
        document["grade"]["global_adjustments"]["hdr"]["exposure"] = 3
    outside(photo, document)
    local = edit(store, session, 2)
    sid = str(session.session_id)
    if action == "resolve":
        assert grades.save(sid)["conflict"]
    db = marks._connect()
    try:
        with db:
            db.execute("DELETE FROM photos WHERE path=?", (str(photo),))
    finally:
        db.close()
    with monkeypatch.context() as offline:
        is_file, is_dir = Path.is_file, Path.is_dir
        offline.setattr(Path, "is_file", lambda p: False if p == photo else is_file(p))
        offline.setattr(Path, "is_dir", lambda p: False if p == photo.parent else is_dir(p))
        offline.setattr(marks, "_document", lambda *a: None)
        result = grades.save(sid) if action == "save" else resolve_review(grades, sid, "mine")
        assert result["pending"] and result["reason"] == "offline"
    marks.writer.drain()
    written = settings(photo)
    assert written["marks"] == document["marks"] and written["albums"] == document["albums"]
    assert written["grade"]["global_adjustments"] == local["global_adjustments"]
    assert marks._rows([str(photo)])[str(photo)]["photo_id"] == document["photo_id"]


def test_file_rename_plan_does_not_stale_itself_when_merging_a_conflict(setup):
    from hdr_finisher.library_file_commands import FileCommands, FileRequest
    from hdr_finisher.library_index import LibraryIndex
    from hdr_finisher.media_browser import MediaBrowserStore

    photo, store, session, marks, grades = setup
    saved(setup)
    local = edit(store, session, 2)
    assert grades.save(str(session.session_id))["pending"]
    document = settings(photo)
    document["grade"]["global_adjustments"]["hdr"]["exposure"] = 3
    outside(photo, document)
    store.clear()
    browser = MediaBrowserStore(marks.database.parent)
    service = FileCommands(marks, browser, LibraryIndex(marks, browser, None), store=store)
    plan = service.plan(FileRequest(action="rename", paths=[str(photo)], name="renamed"))
    service.execute(plan["token"])
    renamed = photo.with_name("renamed.png")
    assert renamed.exists() and not photo.exists()
    assert settings(renamed)["grade"]["global_adjustments"] == document["grade"]["global_adjustments"]
    assert grades.manage.review([str(renamed)])["rows"]
    assert grades._get(str(renamed))["held_grade"]["global_adjustments"] == local["global_adjustments"]


def conflict(setup, *, local_time=None, imported_time=None):
    photo, store, _, marks, grades = setup
    LibraryCopies(marks)
    saved(setup)
    document = settings(photo)
    if local_time is not None:
        if local_time == "unknown":
            document["grade"].pop("saved_at")
        else:
            document["grade"]["saved_at"] = local_time
        outside(photo, document)
        grades.observe_documents([str(photo)], [document])
    local = deepcopy(document["grade"])
    imported = document["grade"]
    imported["global_adjustments"]["hdr"]["exposure"] = 3
    if imported_time == "unknown":
        imported.pop("saved_at", None)
    elif imported_time is not None:
        imported["saved_at"] = imported_time
    outside(photo, document)
    store.clear()
    marks.read([str(photo)], canonical=True)
    return photo, marks, grades, local, imported


def test_grade_save_date_follows_only_authored_changes_and_copies(setup):
    photo, store, session, marks, grades = setup
    copies = LibraryCopies(marks)
    saved(setup)
    first = settings(photo)["grade"]
    assert grade_saved_at(first).utcoffset() == timedelta(0)
    marks.change([str(photo)], MarkChange(rating=2, add_tag="trees"))
    marks.album_create("Field notes", [str(photo)])
    marks.writer.drain()
    assert settings(photo)["grade"] == first
    grades.save(str(session.session_id))
    marks.writer.drain()
    assert grade_saved_at(settings(photo)["grade"]) == grade_saved_at(first)
    made = copies.create(str(photo))
    key = made["photos"][0]["path"]
    marks.writer.drain()
    assert settings(photo)["virtual_copies"][0]["grade"] == first
    copy_session = store.get(store.create_session(photo, owns_source_path=False).session_id)
    grades.attach(str(copy_session.session_id), key)
    edit(store, copy_session, 2)
    grades.save(str(copy_session.session_id))
    marks.writer.drain()
    document = settings(photo)
    assert document["grade"] == first
    assert grade_saved_at(document["virtual_copies"][0]["grade"]) > grade_saved_at(first)


@pytest.mark.parametrize("choice,retain", [("mine", True), ("file", True), ("both", True), ("mine", False)])
def test_choices_and_guarded_undo_leave_other_photos_untouched(setup, monkeypatch, choice, retain):
    photo, marks, grades, local, imported = conflict(setup)
    other = photo.with_name("other.png")
    other.write_bytes(photo.read_bytes())
    marks.read([str(other)], canonical=True)
    drive_read = marks._document
    with monkeypatch.context() as no_reads:
        no_reads.setattr(marks, "_document", lambda *_: pytest.fail("review consulted the photo drive"))
        review = grades.manage.review([str(photo), str(other)])
        assert grades.history.indexed_availability([str(photo), str(other)])["counts"]["original"] == 1
    assert review["selected"] == 2
    assert [row["path"] for row in review["rows"]] == [str(photo)]
    assert not other.with_suffix(".png.hdrf").exists()
    assert grades.manage.enqueue(review["rows"], choice, retain)["queued"] == 1
    assert drive_read(photo)["grade"] == imported
    marks.writer.drain()
    data = settings(photo)
    assert grades.manage.status()["skipped"] == 0
    assert not grades.describe([str(photo)])[str(photo)]["import_waiting"]
    assert not other.with_suffix(".png.hdrf").exists()
    assert data["grade"] == (imported if choice == "file" else local)
    if retain:
        assert grades._get(str(photo))["previous_grade"] == (local if choice == "file" else imported)
        if choice != "file":
            assert data["grade_history"]["previous_grade"] == imported
    else:
        assert "previous_grade" not in grades._get(str(photo))
    if choice == "both":
        assert len(data["virtual_copies"]) == 1
        assert data["virtual_copies"][0]["grade"] == imported
    else:
        assert not data.get("virtual_copies")
    marks.undo()
    marks.writer.drain()
    assert settings(photo)["grade"] == (local if choice == "file" else imported)
    assert not settings(photo).get("virtual_copies")


@pytest.mark.parametrize('change', ['queued grade', 'recovery draft', 'queued rename'])
def test_keep_both_undo_preserves_a_copy_with_later_local_changes(setup, change):
    photo, marks, grades, local, _ = conflict(setup)
    store = grades.store
    copies = marks.copies
    sibling = copies.create(photo, start='clean')['path']
    marks.writer.drain()
    grades.manage.enqueue(grades.manage.review([str(photo)])['rows'], 'both', True)
    marks.writer.drain()
    before = settings(photo)
    assert before['grade'] == local
    assert len(before['virtual_copies']) == 2
    created = next(copy for copy in before['virtual_copies'] if not sibling.endswith(SEPARATOR + copy['photo_id']))
    key = str(photo) + SEPARATOR + created['photo_id']

    marks.writer.pause(True)
    if change == 'queued rename':
        copies.rename(key, 'Retouched copy', undo=False)
    else:
        opened = open_document(store, grades.open_settings(photo, key), photo)
        sid = str(opened.session_id)
        grades.attach(sid, key)
        authored = edit(store, opened, 2)
        if change == 'queued grade':
            assert grades.save(sid)['pending']
        store.clear()

    grade_state = grades._get(key)
    copy_state = copies.state(photo)
    if change == 'queued grade':
        assert grade_state['pending'] and same_saved_snapshot(grade_state['desired'], authored)
    elif change == 'recovery draft':
        assert grade_state['recovery'] == authored and not grade_state.get('pending')
    else:
        assert copy_state['pending']

    with pytest.raises(ValueError):
        marks.undo()
    assert settings(photo) == before
    assert grades._get(key) == grade_state and copies.state(photo) == copy_state
    marks.writer.pause(False)
    marks.writer.drain()
    written = settings(photo)
    assert written['grade'] == local
    assert len(written['virtual_copies']) == 2
    copy = next(copy for copy in written['virtual_copies'] if copy['photo_id'] == created['photo_id'])
    if change == 'queued grade':
        assert same_saved_snapshot(copy['grade'], authored)
    elif change == 'recovery draft':
        assert grades._get(key)['recovery'] == authored
    else:
        assert copy['name'] == 'Retouched copy'


@pytest.mark.parametrize("local_date,import_date,expected", [
    ("2026-12-01T00:00:00+00:00", "2026-12-02T00:00:00Z", "file"),
    ("2026-12-03T00:00:00+00:00", "2026-12-02T23:59:59Z", "mine"),
    ("2026-12-03T00:00:00+00:00", "2026-12-03T07:00:00+07:00", None),
    ("unknown", "2026-12-03T00:00:00Z", None),
    ("2026-12-03T00:00:00Z", "unknown", None),
])
def test_newer_compares_grade_dates_only(setup, local_date, import_date, expected):
    photo, marks, grades, local, imported = conflict(setup, local_time=local_date, imported_time=import_date)
    review = grades.manage.review([str(photo)])
    assert review["rows"][0]["newer"] == expected
    grades.manage.enqueue(review["rows"], "newer", True)
    marks.writer.drain()
    assert settings(photo)["grade"] == (local if expected == "mine" else imported)
    assert grades.describe([str(photo)])[str(photo)]["import_waiting"] == (expected is None)
    assert grades.manage.status()["skipped"] == (expected is None)


@pytest.mark.parametrize("when", ["before-apply", "during-preparation"])
def test_grade_changed_again_is_skipped_and_remote_bytes_survive(setup, monkeypatch, when):
    photo, marks, grades, local, imported = conflict(setup)
    reviewed = grades.manage.review([str(photo)])["rows"]
    rival = settings(photo)
    rival["grade"]["global_adjustments"]["hdr"]["exposure"] = 4
    if when == "before-apply":
        outside(photo, rival)
    else:
        fsync = os.fsync
        def modify(fd):
            fsync(fd)
            outside(photo, rival)
        monkeypatch.setattr(os, "fsync", modify)
    grades.manage.enqueue(reviewed, "mine", True)
    marks.writer.drain()
    assert settings(photo) == rival
    status = grades.manage.status()
    assert status["done"] == status["skipped"] == 1
    assert status["recent"][0]["path"] == str(photo)
    assert grades.describe([str(photo)])[str(photo)]["import_waiting"]


def test_batch_stays_queued_during_grade_and_restart_never_duplicates_copies(setup, monkeypatch):
    photo, marks, grades, local, imported = conflict(setup)
    grades.manage.enqueue(grades.manage.review([str(photo)])["rows"], "both", True)
    marks.writer._busy = lambda: ["Grade"]
    marks.writer.drain()
    assert grades.manage.status()["waiting"] == 1
    assert settings(photo)["grade"] == imported
    marks.writer._busy = lambda: []
    # A hard stop after the file was replaced but before its queue record was removed.
    class Interrupted(BaseException):
        pass
    monkeypatch.setattr(grades.manage, "_finish", lambda *_: (_ for _ in ()).throw(Interrupted()))
    with pytest.raises(Interrupted):
        marks.writer.drain()
    changed = settings(photo)
    assert changed["grade"] == local
    assert len(changed["virtual_copies"]) == 1
    changed["marks"]["rating"] = 4
    outside(photo, changed)
    restarted = LibraryMarks(marks.database.parent)
    recovered = LibraryGrades(restarted, SessionStore())
    LibraryCopies(restarted)
    try:
        restarted.writer.drain()
        assert recovered.manage.status()["waiting"] == 0
        assert recovered.manage.status()["skipped"] == 0
        assert settings(photo) == changed
        assert grades._get(str(photo))["previous_grade"] == imported
    finally:
        recovered.recovery.close()


def test_external_grade_on_virtual_copy_does_not_change_original(setup):
    photo, marks, grades, local, imported = conflict(setup)
    grades.manage.enqueue(grades.manage.review([str(photo)])["rows"], "both", True)
    marks.writer.drain()
    old = settings(photo)
    key = str(photo) + SEPARATOR + old["virtual_copies"][0]["photo_id"]
    changed = deepcopy(old)
    changed["virtual_copies"][0]["grade"]["global_adjustments"]["hdr"]["exposure"] = 7
    outside(photo, changed)
    marks.read([str(photo)], canonical=True)
    review = grades.manage.review([str(photo), key])
    assert [row["path"] for row in review["rows"]] == [key]
    grades.manage.enqueue(review["rows"], "mine", True)
    marks.writer.drain()
    assert settings(photo)["grade"] == local
    assert settings(photo)["virtual_copies"][0]["grade"] == imported

def test_opening_a_known_import_in_grade_keeps_the_conflict_choice(setup):
    photo, _, _, _, _ = setup
    _, marks, grades, local, imported = conflict(setup)
    opening = grades.open_settings(photo)
    assert opening.saved_at == local["saved_at"]
    session_id = str(open_document(grades.store, opening, photo).session_id)
    attached = grades.attach(session_id)
    assert attached["conflict"] and attached["grade"] == local
    assert grades.check(session_id)["conflict"]
    resolved = resolve_review(grades, session_id, "both")
    assert not resolved["conflict"]
    assert settings(photo)["grade"] == local
    assert settings(photo)["virtual_copies"][0]["grade"] == imported

def test_folder_check_clearing_the_badge_does_not_hide_an_apply_skip(setup):
    photo, marks, grades, local, imported = conflict(setup)
    review = grades.manage.review([str(photo)])
    rival = settings(photo)
    rival["grade"] = local
    outside(photo, rival)
    marks.read([str(photo)], canonical=True)
    assert not grades.describe([str(photo)])[str(photo)]["import_waiting"]
    grades.manage.enqueue(review["rows"], "file", True)
    marks.writer.drain()
    assert grades.manage.status()["skipped"] == 1
    assert settings(photo) == rival


@pytest.mark.parametrize("choice,retain", [("mine", True), ("file", False), ("both", True)])
def test_manage_reviews_and_preserves_the_latest_queued_local_grade(setup, choice, retain):
    photo, store, session, marks, grades = setup
    LibraryCopies(marks)
    saved(setup)
    edit(store, session, 2)
    marks.writer.pause(True)
    grades.save(str(session.session_id))
    local = grades._get(str(photo))["desired"]
    document = settings(photo)
    document["grade"]["global_adjustments"]["hdr"]["exposure"] = 3
    outside(photo, document)
    store.clear()
    marks.read([str(photo)], canonical=True)
    review = grades.manage.review([str(photo)])["rows"]
    assert review[0]["local"] == grades.manage.signature(local)
    assert review[0]["local_date"] == local["saved_at"]
    grades.manage.enqueue(review, choice, retain)
    marks.writer.pause(False)
    marks.writer.drain()
    assert not grades.manage.status()["waiting"]
    assert not grades.manage.status()["skipped"]
    assert settings(photo)["grade"] == (document["grade"] if choice == "file" else local)
    assert grades._get(str(photo))["previous_grade"] == (local if choice == "file" else document["grade"])


@pytest.mark.parametrize("choice", ["file", "newer"])
def test_batch_skips_clean_grade_session_that_could_still_edit(setup, choice):
    photo, store, session, marks, grades = setup
    LibraryCopies(marks)
    local = saved(setup)
    document = settings(photo)
    document["grade"]["global_adjustments"]["hdr"]["exposure"] = 3
    document["grade"]["saved_at"] = "2099-12-07T00:00:00+00:00"
    outside(photo, document)
    marks.read([str(photo)], canonical=True)
    grades.manage.enqueue(grades.manage.review([str(photo)])["rows"], choice, True)
    marks.writer.drain()
    assert grades.manage.status()["skipped"] == 1
    assert grades._get(str(photo))["baseline"] == local
    edit(store, session, 4)
    assert grades.save(str(session.session_id))["conflict"]
    marks.writer.drain()
    assert settings(photo) == document


@pytest.mark.parametrize("kind", ["revert", "paste", "delete"])
def test_unresolved_import_blocks_destructive_library_commands(setup, monkeypatch, kind):
    from types import SimpleNamespace
    from hdr_finisher.library_file_delete import plan
    from hdr_finisher import library_recycle

    photo, marks, grades, local, imported = conflict(setup)
    if kind == "delete":
        from contextlib import nullcontext
        monkeypatch.setattr(library_recycle, "available", lambda _: True)
        service = SimpleNamespace(phase=lambda *_: nullcontext(), protected=lambda _: False,
                                  marks=marks, progress_counts=lambda *_: None, plans={})
        result = plan(service, SimpleNamespace(paths=[str(photo)], action="delete"))
        assert result["count"] == 0 and result["warnings"]
    else:
        with pytest.raises(ValueError, match="Resolve"):
            if kind == "revert":
                grades.history.revert([str(photo)], "original")
            else:
                grades.history.rewrite([str(photo)], targets={str(photo): local}, save_open=True)
    marks.writer.drain()
    assert settings(photo)["grade"] == imported
    assert grades._get(str(photo))["baseline"] == local


def test_removing_a_virtual_copy_requires_resolving_its_import(setup):
    photo, marks, grades, local, imported = conflict(setup)
    grades.manage.enqueue(grades.manage.review([str(photo)])["rows"], "both", True)
    marks.writer.drain()
    document = settings(photo)
    copy = document["virtual_copies"][0]
    key = str(photo) + SEPARATOR + copy["photo_id"]
    copy["grade"] = local
    outside(photo, document)
    result = marks.copies.remove_many([key])
    assert result["count"] == 0 and result["warnings"]
    marks.writer.drain()
    assert settings(photo) == document
    assert grades._get(key)["baseline"] == imported


@pytest.mark.parametrize("failure,choice,rival_arrives", [
    ("offline", "mine", False), ("paused", "mine", False), ("locked", "both", False), ("locked", "both", True),
])
def test_grade_resolution_queues_durably_when_the_write_is_unavailable(setup, monkeypatch, failure, choice, rival_arrives):
    photo, store, session, marks, grades = setup
    LibraryCopies(marks)
    saved(setup)
    local = edit(store, session, 2)
    document = settings(photo)
    imported = document["grade"]
    imported["global_adjustments"]["hdr"].update(exposure=3.0, contrast=0.0)
    outside(photo, document)
    session_id = str(session.session_id)
    assert grades.save(session_id)["conflict"]
    with monkeypatch.context() as unavailable:
        if failure == "offline":
            is_file = Path.is_file
            unavailable.setattr(Path, "is_file", lambda p: False if p == photo else is_file(p))
        elif failure == "paused":
            marks.writer.pause(True)
        else:
            unavailable.setattr(marks, "_write_sidecar", lambda *a, **k: (_ for _ in ()).throw(OSError(errno.EBUSY, "Busy")))
        result = resolve_review(grades, session_id, choice)
        assert result["pending"] and not result["conflict"] and not result["dirty"]
        assert result["reason"] == ("" if failure == "paused" else failure)
        assert marks.writer._snapshot(str(photo))
        assert result["recovery_ticket"] is None and "recovery" not in grades._get(str(photo))
    if rival_arrives:
        rival = deepcopy(document)
        rival["grade"]["global_adjustments"]["hdr"]["exposure"] = 4
        outside(photo, rival)
    if failure == "paused":
        marks.writer.pause(False)
        marks.writer.drain()
        written = settings(photo)
        assert written["grade"]["global_adjustments"] == local["global_adjustments"]
        assert marks.writer.fingerprint(written["grade_history"]["previous_grade"]) == marks.writer.fingerprint(imported)
        return
    restarted = LibraryMarks(marks.database.parent)
    recovered = LibraryGrades(restarted, SessionStore())
    LibraryCopies(restarted)
    try:
        restarted.writer.drain()
        data = settings(photo)
        if rival_arrives:
            assert data["grade"] == rival["grade"] and not data.get("virtual_copies")
            assert recovered._get(str(photo))["held_grade"]["global_adjustments"] == local["global_adjustments"]
            assert recovered._get(str(photo))["previous_grade"] == imported
            reopened = open_document(recovered.store, recovered.open_settings(photo), photo)
            result = recovered.attach(str(reopened.session_id))
            assert result["conflict"] and result["recovery"] is None
            return
        assert data["grade"]["global_adjustments"] == local["global_adjustments"]
        assert data["grade_history"]["previous_grade"] == imported
        assert [copy["grade"] for copy in data.get("virtual_copies", [])] == ([imported] if choice == "both" else [])
    finally:
        recovered.recovery.close()


def test_queued_keep_both_seeds_copy_before_any_folder_read(setup):
    photo, store, session, marks, grades = setup
    LibraryCopies(marks)
    saved(setup)
    document = settings(photo)
    document["grade"]["global_adjustments"]["hdr"]["exposure"] = 3
    outside(photo, document)
    sid = str(session.session_id)
    edit(store, session, 2)
    assert grades.save(sid)["conflict"]
    marks.writer.pause(True)
    assert resolve_review(grades, sid, "both")["pending"]
    marks.writer.pause(False)
    store.clear()
    marks.writer.drain()
    changed = settings(photo)
    copy = changed["virtual_copies"][0]
    key = str(photo) + SEPARATOR + copy["photo_id"]
    copy["grade"]["global_adjustments"]["hdr"]["exposure"] = 4
    outside(photo, changed)
    marks.read([str(photo)], canonical=True)
    assert [row["path"] for row in grades.manage.review([key])["rows"]] == [key]
    assert grades._get(key)["baseline"] == document["grade"]


@pytest.mark.parametrize("queued", [False, True])
def test_conflict_choice_does_not_discard_a_separate_recovery_draft(setup, queued):
    photo, store, session, marks, grades = setup
    saved(setup)
    sid = str(session.session_id)
    edit(store, session, 2)
    assert grades.save(sid)["pending"]
    document = settings(photo)
    document["grade"]["global_adjustments"]["hdr"]["exposure"] = 3
    outside(photo, document)
    marks.writer.drain()
    draft = edit(store, session, 4)
    grades.wait_session(sid)
    store.clear()
    reopened = open_document(store, grades.open_settings(photo), photo)
    sid = str(reopened.session_id)
    assert grades.attach(sid)["recovery"] == draft
    marks.writer.pause(queued)
    status = resolve_review(grades, sid, "mine")
    assert not status["conflict"] and status["pending"] == queued
    store.clear()
    marks.writer.pause(False)
    marks.writer.drain()
    assert settings(photo)["grade"]["global_adjustments"]["hdr"]["exposure"] == 2
    fresh = open_document(store, grades.open_settings(photo), photo)
    assert grades.attach(str(fresh.session_id))["recovery"] == draft


def test_unavailable_use_file_reports_retry_instead_of_a_second_conflict(setup, monkeypatch):
    photo, store, session, marks, grades = setup
    saved(setup)
    edit(store, session, 2)
    document = settings(photo)
    imported = document["grade"]
    imported["global_adjustments"]["hdr"]["exposure"] = 3
    outside(photo, document)
    session_id = str(session.session_id)
    assert grades.save(session_id)["conflict"]
    is_file = Path.is_file
    monkeypatch.setattr(Path, "is_file", lambda p: False if p == photo else is_file(p))
    result = resolve_review(grades, session_id, "file")
    assert result["resolution_retry"] and result["resolution_message"] and not result.get("changed_again")
    assert result["conflict"] and result["dirty"] and not result["pending"]
    assert settings(photo) == document


def test_use_file_grade_clears_matching_loaded_draft_without_rewriting_file(setup):
    photo, store, session, marks, grades = setup
    saved(setup)
    sid = str(session.session_id)
    draft = edit(store, session, 2)
    document = settings(photo)
    document["grade"] = deepcopy(draft)
    imported = document["grade"]
    imported["app_version"] = "0.9.0"
    imported["source"]["durable_path"] = str(photo.with_name("synced.png"))
    del imported["global_adjustments"]["shared"]["film_grain_seed"]
    outside(photo, document)
    assert grades.check(sid, unsaved=True)["conflict"]
    assert grades._get(str(photo))["recovery"] == draft

    result = resolve_review(grades, sid, "file")
    assert result["reload"] and not result["dirty"]
    assert "recovery" not in grades._get(str(photo))
    assert settings(photo) == document


def test_failed_settings_row_does_not_stop_batch_copies_or_undo(setup, monkeypatch):
    photo, marks, grades, local, imported = conflict(setup)
    other = photo.with_name("other.png")
    other.write_bytes(photo.read_bytes())
    data = settings(photo)
    data["photo_id"] = "other"
    data["grade"] = local
    outside(other, data)
    marks.read([str(other)], canonical=True)
    data["grade"] = imported
    outside(other, data)
    marks.read([str(other)], canonical=True)
    marks.change([str(photo)], MarkChange(rating=3))
    write_sidecar = marks._write_sidecar
    def write(path, *args, **kwargs):
        if path == photo:
            raise PermissionError(errno.EACCES, "unwritable")
        return write_sidecar(path, *args, **kwargs)
    monkeypatch.setattr(marks, "_write_sidecar", write)
    grades.manage.enqueue(grades.manage.review([str(photo), str(other)])["rows"], "both", True)
    marks.writer.drain()
    status = grades.manage.status()
    assert status["waiting"] == 0 and status["skipped"] == 1 and status["copies_version"] == 1
    assert marks.writer.status()["attention"][0]["explanation"] in status["recent"][0]["reason"]
    assert settings(photo)["grade"] == imported
    assert len(settings(other)["virtual_copies"]) == 1
    marks.undo()
    marks.writer.drain()
    assert settings(other)["grade"] == imported and not settings(other).get("virtual_copies")


@pytest.mark.parametrize("action", ["copy", "resolve"])
def test_unedited_default_does_not_get_a_save_date(setup, action):
    photo, _, session, marks, grades = setup
    copies = LibraryCopies(marks)
    if action == "copy":
        copies.create(str(photo))
        marks.writer.drain()
        grade = settings(photo)["virtual_copies"][0]["grade"]
    else:
        imported = session.edit_document().model_dump(mode="json")
        imported["global_adjustments"]["hdr"]["exposure"] = 3
        document = marks._new_document({"path": str(photo), "photo_id": "photo"})
        document["grade"] = imported
        outside(photo, document)
        session_id = str(session.session_id)
        assert grades.check(session_id, unsaved=True)["conflict"]
        assert not resolve_review(grades, session_id, "mine")["conflict"]
        grade = settings(photo)["grade"]
    assert grade is not None and grade_saved_at(grade) is None


def test_manage_skip_can_be_dismissed_without_resolving_the_import(setup):
    photo, marks, grades, _, _ = conflict(setup, local_time="unknown")
    grades.manage.enqueue(grades.manage.review([str(photo)])["rows"], "newer", True)
    marks.writer.drain()
    assert grades.manage.status()["skipped"] == 1
    grades.manage.dismiss_skips()
    status = grades.manage.status()
    assert status["skipped"] == 0 and not status["recent"]
    assert grades.describe([str(photo)])[str(photo)]["import_waiting"]


def test_undo_does_not_hold_full_unretained_documents_in_memory(setup):
    photo, _, grades, local, imported = conflict(setup)
    class Grade(dict):
        pass
    losing = Grade(local)
    held = ref(losing)
    grades.manage._remember_undo("batch", str(photo), {"chosen": imported, "other": losing, "retain": False, "copy": None})
    del losing
    assert held() is None
