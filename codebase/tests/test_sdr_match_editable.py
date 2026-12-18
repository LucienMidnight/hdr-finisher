"""Match commits one editable recipe, shared by persistence and rendering."""
from copy import deepcopy
from pathlib import Path
import numpy as np
import pytest
from hdr_finisher.adjustments import apply_adjustments
from hdr_finisher.models import EditCommand, PreviewKind
from hdr_finisher.sessions import EditCommandError, SessionStore
from hdr_finisher.sdr_match import SDRMatchMaterializationError
from hdr_finisher.library_marks import LibraryMarks
from hdr_finisher.library_grades import LibraryGrades
from hdr_finisher.library_paste import LibraryPaste


def session(tmp_path):
    photo = tmp_path / 'photo.tiff'
    photo.write_bytes((Path(__file__).parent / 'fixtures/hdr_match_scene.tiff').read_bytes())
    store = SessionStore()
    s = store.get(store.create_session(photo, owns_source_path=False).session_id)
    s.adjustments.hdr.exposure = .2
    s.adjustments.hdr.contrast = .12
    return photo, store, s


def test_unsafe_whole_match_preserves_edits_history_and_retry(tmp_path, monkeypatch):
    _, store, s = session(tmp_path)

    def command(kind, **payload):
        return store.apply_edit_commands(s.session_id, [EditCommand(
            expected_revision=s.edit_revision, command_type=kind, payload=payload)])

    def snapshot():
        return deepcopy((s.edit_state(), s.undo_history, s.redo_history))

    # Keep the target, safety check and command path real. Only the candidate
    # renderer misbehaves, returning a saturated green picture for every fit.
    def unsafe_renderer(source, *args, **kwargs):
        green = np.zeros_like(source)
        green[..., 1] = 1
        return lambda: green

    try:
        for exposure in (.25, .75):
            grade = s.adjustments.model_copy(deep=True)
            grade.sdr.exposure = exposure
            command("set_global_adjustments", adjustments=grade.model_dump(mode="json"))
        command("undo")
        before = snapshot()
        assert before[0].can_undo and before[0].can_redo
        with monkeypatch.context() as patch:
            patch.setattr("hdr_finisher.sdr_match.cpu_match_candidate_renderer", unsafe_renderer)
            with pytest.raises(EditCommandError) as refused:
                store.apply_sdr_match_action(s.session_id, expected_revision=s.edit_revision)
        assert isinstance(refused.value.__cause__, SDRMatchMaterializationError)
        assert snapshot() == before
        command("redo")
        assert s.adjustments.sdr.exposure == .75
        command("undo")
        assert s.edit_document() == before[0].document
        result = store.apply_sdr_match_action(s.session_id, expected_revision=s.edit_revision)
        assert result.document != before[0].document
        assert command("undo").document == before[0].document
    finally:
        store.clear()


def test_match_tweak_history_sidecar_and_paste_keep_the_visible_recipe(tmp_path):
    photo, store, s = session(tmp_path)
    marks = LibraryMarks(tmp_path / 'app')
    grades = LibraryGrades(marks, store)
    grades.attach(s.session_id)
    def command(kind, payload=None):
        return store.apply_edit_commands(s.session_id, [EditCommand(expected_revision=s.edit_revision,
            command_type=kind, payload=payload or {})])
    store.apply_sdr_match_action(s.session_id, expected_revision=s.edit_revision)
    matched = s.adjustments.model_copy(deep=True)
    assert not matched.sdr.linked_to_hdr
    desired = matched.model_copy(deep=True)
    desired.sdr.exposure += .25
    command('set_global_adjustments', {'adjustments': desired.model_dump(mode='json')})
    assert s.adjustments == desired
    command('undo'); assert s.adjustments == matched
    command('redo'); assert s.adjustments == desired
    grades.save(s.session_id); marks.writer.drain()
    saved, _ = LibraryPaste(grades).document(str(photo))
    assert saved['global_adjustments'] == desired.model_dump(mode='json')
    paste = LibraryPaste(grades)
    groups = paste.copy(str(photo))['groups']
    target = tmp_path / 'target.tiff'; target.write_bytes(photo.read_bytes())
    paste.paste([str(target)], {'lanes': ['sdr'], 'settings': [row['id'] for group in groups
        if group['lane'] == 'sdr' for row in group['settings']]})
    marks.writer.drain()
    pasted, _ = paste.document(str(target))
    pasted_branch = pasted['global_adjustments']['sdr']
    expected_branch = desired.sdr.model_dump(mode='json')
    # Source peak is measured for each photo, never copied as an edit.
    pasted_branch.pop('highlight_compression_source_peak_percent')
    expected_branch.pop('highlight_compression_source_peak_percent')
    assert pasted_branch == expected_branch
    pixels = apply_adjustments(s.image, s.adjustments, PreviewKind.SDR, local_adjustments=s.local_adjustments)
    np.testing.assert_array_equal(pixels, apply_adjustments(s.image, desired, PreviewKind.SDR,
        local_adjustments=s.local_adjustments))
    store.apply_sdr_match_action(s.session_id, expected_revision=s.edit_revision)
    assert s.adjustments == matched
    from hdr_finisher.models import EditDocument, ExportSettings
    from hdr_finisher.projects import open_document
    from hdr_finisher.exporters import _render_export_branch
    before_export = _render_export_branch(s, ExportSettings(), PreviewKind.SDR, desired)
    reopened = open_document(store, EditDocument.model_validate(saved), photo)
    assert reopened.adjustments == desired
    np.testing.assert_array_equal(before_export,
        _render_export_branch(reopened, ExportSettings(), PreviewKind.SDR, reopened.adjustments))
    store.clear()


def test_saved_linked_document_still_renders_identically_after_project_roundtrip(tmp_path):
    from hdr_finisher.projects import save_project, open_project
    _, store, s = session(tmp_path)
    # A saved link is independent of today's Match analysis target.
    s.adjustments.sdr.linked_to_hdr = True
    s.adjustments.sdr.use_authored_base = False
    s.adjustments.sdr.output_exposure = .2
    s.adjustments.sdr.highlight_section_enabled = True
    s.adjustments.sdr.highlight_compression_start_percent = 86.
    before = apply_adjustments(s.image, s.adjustments, PreviewKind.SDR)
    project = tmp_path / 'linked.hdrfinisher'; save_project(s, project)
    reopened = open_project(store, project)
    assert reopened.adjustments.sdr.linked_to_hdr
    np.testing.assert_array_equal(before, apply_adjustments(reopened.image, reopened.adjustments, PreviewKind.SDR))
    store.clear()


def test_section_fits_preserve_other_modules_and_undo_exactly(tmp_path):
    from hdr_finisher.sdr_match_tone import TONE_FIELDS, SHOULDER_FIELDS
    _, store, s = session(tmp_path)
    store.apply_sdr_match_action(s.session_id, expected_revision=s.edit_revision)
    matched = s.adjustments.model_copy(deep=True)
    for section, fields, changed_key, changed_value in (
        ("tone", TONE_FIELDS, "exposure", -.1),
        ("highlight", SHOULDER_FIELDS, "highlight_compression_start_percent", 50.),
    ):
        starting = matched.model_copy(deep=True)
        setattr(starting.sdr, changed_key, changed_value)
        store.apply_edit_commands(s.session_id, [EditCommand(expected_revision=s.edit_revision,
            command_type="set_global_adjustments", payload={"adjustments": starting.model_dump(mode="json")})])
        before = s.edit_document().model_copy(deep=True)
        after = store.apply_sdr_match_action(s.session_id, expected_revision=s.edit_revision, section=section)
        old_grade = before.global_adjustments
        new_grade = after.document.global_adjustments
        assert new_grade.hdr == old_grade.hdr and new_grade.shared == old_grade.shared
        assert new_grade.sdr.model_dump(exclude=set(fields)) == old_grade.sdr.model_dump(exclude=set(fields))
        assert after.document.local_adjustments == before.local_adjustments
        assert after.document.denoise == before.denoise
        assert getattr(new_grade.sdr, changed_key) != changed_value
        store.apply_edit_commands(s.session_id, [EditCommand(expected_revision=s.edit_revision, command_type="undo")])
        assert s.edit_document() == before
    store.clear()
