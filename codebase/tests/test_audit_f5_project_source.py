import numpy as np
from PIL import Image
import pytest

from hdr_finisher import projects
from hdr_finisher.models import SourceInterpretationOverride
from hdr_finisher.projects import ProjectSourceRelinkRequired, open_document
from hdr_finisher.sessions import SessionStore


@pytest.mark.parametrize("reuse_active_decode", [False, True])
def test_project_rejects_replacement_before_preparing_new_decode(tmp_path, monkeypatch, reuse_active_decode):
    photo = tmp_path / "photo.png"
    replacement = tmp_path / "replacement.png"
    for path, color in ((photo, (224, 16, 16)), (replacement, (16, 224, 16))):
        Image.new("RGB", (32, 24), color).save(path, compress_level=0)
    assert photo.stat().st_size == replacement.stat().st_size

    store = SessionStore()
    try:
        store.create_session(photo)
        active = store.current()
        old_document, old_image = active.edit_document().model_dump(), active.image.copy()
        identity = active.render_cache.source_identity
        document = active.edit_document().model_copy(deep=True)
        document.global_adjustments.hdr.exposure = 2.0
        document.interpretation_override = SourceInterpretationOverride(color_space="Display P3")

        if reuse_active_decode:
            # The reusable fingerprint is valid, but the changed override
            # forces a new decode. Replace the file as preparation starts.
            prepare = store.prepare_session

            def replace_then_prepare(*args, **kwargs):
                replacement.replace(photo)
                return prepare(*args, **kwargs)

            monkeypatch.setattr(store, "prepare_session", replace_then_prepare)
        else:
            sha256_file = projects._sha256_file

            def hash_then_replace(path):
                digest = sha256_file(path)
                replacement.replace(photo)
                return digest

            monkeypatch.setattr(projects, "_sha256_file", hash_then_replace)

        with pytest.raises(ProjectSourceRelinkRequired, match="fingerprint"):
            open_document(store, document, photo, reuse_session_id=active.session_id if reuse_active_decode else None)

        assert store.current() is active
        assert active.edit_document().model_dump() == old_document
        assert active.render_cache.source_identity == identity
        np.testing.assert_array_equal(active.image, old_image)
    finally:
        store.clear()
