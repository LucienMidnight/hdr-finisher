from copy import deepcopy
import json
from pathlib import Path
import pytest
from test_library_grades import setup, saved, edit, settings, outside
from hdr_finisher.library_copies import LibraryCopies
from hdr_finisher.library_grades import LibraryGrades, grade_key, grade_saved_at, same_saved_snapshot
from hdr_finisher.library_marks import LibraryMarks, MarkChange
from hdr_finisher.models import EditDocument
from hdr_finisher.projects import open_document
from hdr_finisher.sessions import SessionStore


def test_offline_grade_rewrite_without_indexed_marks_preserves_disk_marks(setup, monkeypatch):
    photo, store, _, marks, grades = setup
    original = saved(setup)
    target = deepcopy(original)
    target["global_adjustments"]["hdr"]["exposure"] = 2
    store.clear()
    document = settings(photo)
    document["marks"] = {"rating": 4, "pick": "pick", "tags": ["Keep"]}
    document["albums"] = ["On disk"]
    outside(photo, document)
    with marks._connect() as db:
        db.execute("DELETE FROM photos WHERE path=?", (str(photo),))
    with monkeypatch.context() as offline:
        is_dir, exists = Path.is_dir, Path.exists
        offline.setattr(Path, "is_dir", lambda path: path != photo.parent and is_dir(path))
        offline.setattr(Path, "exists", lambda path: path != photo.parent and exists(path))
        offline.setattr(marks, "_documents", lambda paths: [None])
        assert grades.history.rewrite([photo], targets={str(photo): target})["count"] == 1
    marks.writer.drain()
    written = settings(photo)
    assert written["grade"]["global_adjustments"] == target["global_adjustments"]
    assert written["marks"] == document["marks"] and written["albums"] == document["albums"]


def test_copy_revert_and_undo_merge_outside_copy_changes_without_wedging_writer(setup):
    photo, store, _, marks, grades = setup
    original = saved(setup)
    copies = LibraryCopies(marks)
    key = copies.create(photo)["path"]
    marks.writer.drain()
    store.clear()
    document = settings(photo)
    assert grades.history.revert([key], "original")["count"] == 1
    document["virtual_copies"][0].update(name="Outside rename", marks={"rating": 4}, albums=["On disk"])
    document["marks"]["rating"] = 5
    outside(photo, document)

    marks.writer.drain()
    assert not marks.writer._snapshot(str(photo))
    changed = settings(photo)
    assert changed["grade"] == original and changed["marks"] == document["marks"]
    item = changed["virtual_copies"][0]
    assert item["grade"] is None
    assert {field: item[field] for field in ("name", "marks", "albums")} == {
        field: document["virtual_copies"][0][field] for field in ("name", "marks", "albums")}

    marks.undo()
    added = copies.new_item(changed["virtual_copies"], {}, original, None)
    changed["virtual_copies"].append(added)
    outside(photo, changed)
    marks.writer.drain()
    assert not marks.writer._snapshot(str(photo))
    restored = settings(photo)["virtual_copies"]
    assert restored[0]["grade"] == original and restored[1] == added


def test_session_start_is_first_change_and_survives_restart_without_autosaving(setup):
    photo, store, session, marks, grades = setup
    default = deepcopy(grades._get(str(photo))["default"])
    edit(store, session, 1)
    edit(store, session, 2)
    grades.wait_session(str(session.session_id))
    assert not Path(str(photo)+".hdrf").exists()
    assert grades._get(str(photo))["session_start"] == default
    restarted = LibraryGrades(LibraryMarks(marks.database.parent), SessionStore())
    assert restarted._get(str(photo))["session_start"] == default
    grades.save(str(session.session_id)); marks.writer.drain()
    assert settings(photo)["grade_history"]["session_start"] == default
    assert settings(photo)["grade"]["global_adjustments"]["hdr"]["exposure"] == 2


def test_open_reverts_previous_can_restore_a_revert_and_last_saved_drops_unsaved(setup):
    photo, store, session, marks, grades = setup
    saved_grade = saved(setup)
    unsaved = edit(store, session, 2)
    result = grades.history.revert([photo], "saved")
    assert not store._current.dirty
    assert grade_key(store._current.edit_document().model_dump(mode="json")) == grade_key(saved_grade)
    assert settings(photo)["grade"] == saved_grade
    grades.history.revert([photo], "previous")
    assert store._current.dirty
    assert grade_key(store._current.edit_document().model_dump(mode="json")) == grade_key(unsaved)
    grades.history.revert([photo], "previous")
    assert grade_key(store._current.edit_document().model_dump(mode="json")) == grade_key(saved_grade)


@pytest.mark.parametrize("difference", ["moved source", "older app", "implicit grain seed"])
def test_revert_to_loaded_saved_grade_is_clean(setup, difference):
    photo, store, session, marks, grades = setup
    grade = saved(setup)
    store.clear()
    document = settings(photo)
    raw_grade = document["grade"]
    if difference == "moved source":
        raw_grade["source"].update(durable_path=str(photo.parent / "old" / "before.png"), filename="before.png")
    elif difference == "older app":
        raw_grade["app_version"] = "0.9.0"
    else:
        del raw_grade["global_adjustments"]["shared"]["film_grain_seed"]
    outside(photo, document)
    sidecar = Path(str(photo) + ".hdrf")
    original_bytes = sidecar.read_bytes()
    reopened = open_document(store, grades.open_settings(photo), photo)
    sid = str(reopened.session_id)
    assert grades.attach(sid)["recovery"] is None
    assert not reopened.dirty

    draft = edit(store, reopened, 2)
    grades.wait_session(sid)
    assert grades._get(str(photo))["recovery"] == draft
    result = grades.history.revert([photo], "saved")
    assert result["session"]["dirty"] is False
    assert not store._current.dirty
    assert grade_key(store._current.edit_document().model_dump(mode="json")) == grade_key(grade)
    assert grades.history.available([photo])["counts"]["saved"] == 0
    assert grades.history.revert([photo], "saved")["count"] == 0
    assert "recovery" not in grades._get(str(photo))
    assert grade_key(grades._get(str(photo))["previous_grade"]) == grade_key(draft)
    marks.writer.drain()
    assert sidecar.read_bytes() == original_bytes

    if difference == "implicit grain seed":
        # An explicit seed is an edit even when nothing else changes.
        current = store._current
        changed = current.edit_document().model_copy(deep=True)
        changed.global_adjustments.shared.film_grain_seed = 0
        store.replace_edit_document(str(current.session_id), changed, current.edit_revision)
        assert grades.history.available([photo])["counts"]["saved"] == 1
        result = grades.history.revert([photo], "saved")
        assert not result["session"]["dirty"]
        assert store._current.adjustments.shared.film_grain_seed == grade["global_adjustments"]["shared"]["film_grain_seed"]


def test_recover_open_unreadable_grade_keeps_its_original(setup):
    photo, store, session, marks, grades = setup
    saved(setup)
    store.clear()
    document = settings(photo)
    document["grade"] = "unreadable grade"
    outside(photo, document)
    reopened = open_document(store, grades.open_settings(photo), photo)
    grades.attach(str(reopened.session_id))
    assert reopened.grade_notice

    revision = marks.picture_errors.revision(str(photo))
    result = grades.recover_grades([{"path": str(photo), "revision": revision}], "original")
    assert not result["session"]["dirty"]
    marks.writer.drain()
    written = settings(photo)
    assert written["grade"]["global_adjustments"]["hdr"]["exposure"] == 0
    assert written["grade_history"]["grade_backups"] == [document["grade"]]


def test_closed_photo_revert_and_one_undo_keep_marks_unknown_and_history_in_sidecar(setup):
    photo, store, session, marks, grades = setup
    original = saved(setup)
    marks.change([photo], MarkChange(rating=4,add_tag="Keep"));marks.writer.drain()
    doc = settings(photo);doc["albums"]=["Album"];doc["unknown"]={"keep":42};outside(photo,doc)
    store.clear()
    result=grades.history.revert([photo],"original");assert result["count"]==1
    marks.writer.drain();reverted=settings(photo)
    assert reverted["grade"] is None
    assert reverted["grade_history"]["previous_grade"] == original
    assert reverted["marks"]["rating"]==4 and reverted["marks"]["tags"]==["Keep"]
    assert reverted["albums"]==["Album"] and reverted["unknown"]=={"keep":42}
    marks.change([photo],MarkChange(pick="pick"));marks.writer.drain();marks.undo();marks.writer.drain()
    marks.undo();marks.writer.drain()
    assert settings(photo)["grade"]==original
    assert settings(photo)["grade_history"]["previous_grade"]==reverted["grade"]
    assert settings(photo)["marks"]["rating"]==4


def test_history_rebuilds_from_settings_file_and_next_run_replaces_start_only_on_edit(setup,tmp_path):
    photo, store, session, marks, grades = setup
    saved_grade = saved(setup);store.clear();grades.history.revert([photo],"original");marks.writer.drain()
    rebuilt_marks=LibraryMarks(tmp_path/"fresh");rebuilt_store=SessionStore();rebuilt=LibraryGrades(rebuilt_marks,rebuilt_store)
    rebuilt_marks.read([photo])
    assert rebuilt._get(str(photo))["previous_grade"]==saved_grade
    restored=rebuilt_store.get(rebuilt_store.create_session(photo,owns_source_path=False).session_id)
    rebuilt.attach(str(restored.session_id))
    start=deepcopy(rebuilt._get(str(photo))["session_start"])
    assert rebuilt._get(str(photo))["session_start"]==start
    edit(rebuilt_store,restored,3)
    assert grade_key(rebuilt._get(str(photo))["session_start"])==grade_key(rebuilt._get(str(photo))["default"])


def test_bulk_preflight_and_changed_grade_undo_never_overwrite(setup):
    photo,store,session,marks,grades=setup
    saved_grade=saved(setup);store.clear()
    bad=photo.with_name("bad.png");bad.write_bytes(photo.read_bytes());Path(str(bad)+".hdrf").write_text('broken')
    with pytest.raises(ValueError):grades.history.revert([photo,bad],"original")
    assert settings(photo)["grade"]==saved_grade
    grades.history.revert([photo],"original");marks.writer.drain()
    doc=settings(photo);doc["grade"]=deepcopy(saved_grade);doc["grade"]["global_adjustments"]["hdr"]["exposure"]=4;outside(photo,doc)
    with pytest.raises(ValueError,match="changed since"):marks.undo()
    assert settings(photo)["grade"]["global_adjustments"]["hdr"]["exposure"]==4
    assert marks._undo


def test_restore_session_is_unsaved_when_open_and_preserves_its_picture_identity(setup):
    photo,store,session,marks,grades=setup
    saved(setup)
    default=deepcopy(grades._get(str(photo))["session_start"])
    result=grades.history.revert([photo],"session")
    assert result["session"]["dirty"]
    assert grade_key(store._current.edit_document().model_dump(mode="json"))==grade_key(default)
    assert settings(photo)["grade"]["global_adjustments"]["hdr"]["exposure"]==1


@pytest.mark.parametrize("recorded",[True,False])
def test_closed_original_is_no_saved_grade_and_next_open_is_fresh(setup,recorded):
    from hdr_finisher.library_documents import LibraryDocuments
    photo,store,session,marks,grades=setup
    old=saved(setup);store.clear()
    if not recorded:
        doc=settings(photo);doc.pop("grade_default",None);outside(photo,doc)
        state=grades._get(str(photo));state.pop("default",None);grades._put(str(photo),state)
    assert grades.history.available([photo])["counts"]["original"]==1
    assert grades.history.revert([photo],"original")["count"]==1
    marks.writer.drain();assert settings(photo)["grade"] is None
    assert settings(photo)["grade_history"]["previous_grade"]==old
    assert not LibraryDocuments(marks).request(photo)["edited"]
    fresh_store=SessionStore();fresh=fresh_store.get(fresh_store.create_session(photo,owns_source_path=False).session_id)
    reopened=store.get(store.create_session(photo,owns_source_path=False).session_id)
    attached=grades.attach(str(reopened.session_id))
    assert attached["grade"] is None
    assert grade_key(reopened.edit_document().model_dump(mode="json"))==grade_key(fresh.edit_document().model_dump(mode="json"))
    assert not reopened.dirty
    marks.undo();marks.writer.drain()
    assert grade_key(store._current.edit_document().model_dump(mode="json"))==grade_key(old)
    assert store._current.dirty
    fresh_store.clear()


def test_restore_and_undo_can_return_to_no_saved_grade(setup):
    photo,store,session,marks,grades=setup
    old=saved(setup);store.clear()
    grades.history.revert([photo],"original");marks.writer.drain()
    grades.history.revert([photo],"previous");marks.writer.drain()
    restored = settings(photo)["grade"]
    assert same_saved_snapshot(restored, old) and grade_saved_at(restored) > grade_saved_at(old)
    assert settings(photo)["grade_history"]["previous_grade"] is None
    grades.history.revert([photo],"previous");marks.writer.drain()
    assert settings(photo)["grade"] is None
    marks.undo();marks.writer.drain();assert settings(photo)["grade"]==restored


def test_open_original_still_uses_known_defaults_as_unsaved_work(setup):
    photo,store,session,marks,grades=setup;old=saved(setup)
    default=deepcopy(grades._get(str(photo))["default"])
    result=grades.history.revert([photo],"original")
    assert result["session"]["dirty"] and settings(photo)["grade"]==old
    assert grade_key(store._current.edit_document().model_dump(mode="json"))==grade_key(default)
