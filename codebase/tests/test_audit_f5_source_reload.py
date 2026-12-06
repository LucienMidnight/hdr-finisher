import numpy as np
from PIL import Image
import pytest

from hdr_finisher import sessions
from hdr_finisher.loader import LoaderError
from hdr_finisher.models import EditCommand, RawImportSettings, SourceInterpretationOverride
from hdr_finisher.sessions import EditCommandError, SessionStore


@pytest.fixture
def open_photo(tmp_path):
    photo = tmp_path / "photo.png"
    replacement = tmp_path / "replacement.png"
    for path, color in ((photo, (224, 16, 16)), (replacement, (16, 224, 16))):
        Image.new("RGB", (32, 24), color).save(path, compress_level=0)
    assert photo.stat().st_size == replacement.stat().st_size
    store = SessionStore()
    store.create_session(photo)
    try:
        yield store, photo, replacement
    finally:
        store.clear()


@pytest.mark.parametrize("operation", ["reinterpret", "undo", "redo"])
@pytest.mark.parametrize("during_decode", [False, True])
def test_reload_rejects_replacement_and_keeps_active_source(open_photo, monkeypatch, operation, during_decode):
    store, photo, replacement = open_photo
    active = store.current()
    if operation != "reinterpret":
        # Use a tiny RGB fixture through the real RAW recipe history path.
        settings = RawImportSettings(lens={"mode": "off"})
        store.redevelop_session(active.session_id, store.prepare_session(photo, raw_import_settings=settings))
        active = store.current()
        assert active.undo_history
        if operation == "redo":
            store.apply_edit_commands(active.session_id, [EditCommand(expected_revision=active.edit_revision, command_type="undo")])
            assert active.redo_history

    old_image = active.image.copy()
    old_document = active.edit_document().model_dump()
    revision, dirty = active.edit_revision, active.dirty
    history = (list(active.undo_history), list(active.redo_history), active.history_bytes)
    identity, epoch = active.render_cache.source_identity, active.render_cache.source_epoch
    real_load = sessions.load_image

    if during_decode:
        def replace_then_load(*args, **kwargs):
            replacement.replace(photo)
            return real_load(*args, **kwargs)

        monkeypatch.setattr(sessions, "load_image", replace_then_load)
    else:
        replacement.replace(photo)

    if operation == "reinterpret":
        with pytest.raises(LoaderError, match="source photo has changed"):
            store.update_source_interpretation(active.session_id, SourceInterpretationOverride(color_space="Display P3"))
    else:
        with pytest.raises(EditCommandError, match="source photo has changed"):
            store.apply_edit_commands(active.session_id, [EditCommand(expected_revision=revision, command_type=operation)])

    assert store.current() is active
    np.testing.assert_array_equal(active.image, old_image)
    assert active.edit_document().model_dump() == old_document
    assert (active.edit_revision, active.dirty) == (revision, dirty)
    assert (active.undo_history, active.redo_history, active.history_bytes) == history
    assert (active.render_cache.source_identity, active.render_cache.source_epoch) == (identity, epoch)
