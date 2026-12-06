"""Grade review is index-only, and the writer never replaces a stale review."""
from copy import deepcopy
from datetime import timedelta
import os

import pytest

from hdr_finisher.library_copies import LibraryCopies, SEPARATOR
from hdr_finisher.library_grades import LibraryGrades, grade_saved_at
from hdr_finisher.library_marks import LibraryMarks, MarkChange
from hdr_finisher.projects import open_document
from hdr_finisher.sessions import SessionStore
from test_library_grades import edit, outside, saved, settings, setup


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
    resolved = grades.resolve(session_id, "both", imported)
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
