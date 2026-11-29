"""Saved-grade hand-offs: identity, persistent pixels, and no development."""
import numpy as np
import pytest
from fastapi import HTTPException
from test_library_grades import setup, edit
from hdr_finisher.library_documents import LibraryDocuments
from hdr_finisher.library_live import LivePictures
from hdr_finisher.library_grade_pictures import GradePictures


def service(setup, *, indexed=True):
    photo, store, session, marks, grades = setup
    stat = photo.stat()
    if indexed:
        with marks._connect() as db:
            db.execute("INSERT OR REPLACE INTO files VALUES (?,?,?,NULL)", (str(photo), stat.st_size, stat.st_mtime_ns))
    live = LivePictures(marks.database.parent, marks, LibraryDocuments(marks))
    return GradePictures(live, store)


def pixels():
    image = np.ones((16, 32, 4), dtype="<f2")
    image[..., :3] = np.linspace(.02, .8, 32, dtype="<f2")[None, :, None]
    return image


def test_unindexed_photo_lends_the_saved_grade_source_but_refuses_old_tickets(setup):
    photo, store, session, marks, grades = setup
    cache = service(setup, indexed=False)
    session_id = str(session.session_id)
    edit(store, session)
    first = grades.save(session_id)["picture"]["grade_identity"]
    assert cache.sources(session_id, first)["scenes"][0]["adjustments"]["hdr"]["exposure"] == 1
    marks.writer.drain()
    edit(store, session, exposure=2)
    second = grades.save(session_id)["picture"]["grade_identity"]
    assert cache.sources(session_id, second)["scenes"][0]["adjustments"]["hdr"]["exposure"] == 2
    with pytest.raises(HTTPException) as error:
        cache.sources(session_id, first)
    assert error.value.status_code == 409


def test_unsaved_recovery_never_publishes_as_the_library_grade(setup):
    photo, store, session, marks, grades = setup
    cache = service(setup)
    edit(store, session)
    grades.capture(str(session.session_id))
    from hdr_finisher.library_documents import identity
    grade = identity(session.edit_document().model_dump(mode="json"))
    with pytest.raises(HTTPException) as error:
        cache.owner(str(session.session_id), grade, session.edit_revision)
    assert error.value.status_code == 409
    assert "picture" not in grades.status(str(session.session_id))


def test_saved_capture_survives_restart_with_both_thumbnail_formats_and_hdr_cap(setup, monkeypatch):
    photo, store, session, marks, grades = setup
    cache = service(setup)
    edit(store, session)
    ticket = grades.save(str(session.session_id))["picture"]
    # A capture must never ask any decoder to develop the source again.
    monkeypatch.setattr(store, "prepare_session", lambda *a, **k: pytest.fail("redevelopment"))
    image = pixels()
    for lane in ("sdr", "hdr"):
        cache.write(str(session.session_id), ticket["grade_identity"], ticket["revision"], lane, image.tobytes(), 32, 16, 256)
        for format in ("bgra8unorm", "rgba8unorm"):
            info, body = cache.thumbnails.read(str(photo), lane, format)
            assert len(body) == info["stride"]*16
        restarted = GradePictures(cache.live, store)
        current = restarted.screens.identity(str(photo), 2560, 2560, lane)
        info, body = restarted.screens.read(current)
        assert info["grade_picture"]
        if lane == "hdr":
            from colour.models import eotf_ST2084
            encoded = np.frombuffer(body, "<u2").reshape(16, 32, 4)[..., :3]
            assert eotf_ST2084(encoded.astype(np.float32)/65535).max() <= 1000
        else:
            from hdr_finisher.jpegxl import _srgb_oetf
            info, exact = restarted.thumbnails.read(str(photo), lane, "rgba8unorm")
            rows = np.frombuffer(exact, "u1").reshape(16, info["stride"])
            actual = rows[:, :128].reshape(16, 32, 4)[..., :3]
            np.testing.assert_array_equal(actual, np.round(_srgb_oetf(image[..., :3].astype(np.float32))*255).astype("u1"))


def test_old_capture_cannot_replace_newer_saved_grade(setup):
    photo, store, session, marks, grades = setup
    cache = service(setup)
    edit(store, session, 1)
    older = grades.save(str(session.session_id))["picture"]
    edit(store, session, 2)
    newer = grades.save(str(session.session_id))["picture"]
    image = pixels()
    cache.write(str(session.session_id), newer["grade_identity"], newer["revision"], "sdr", image.tobytes(), 32, 16, 256)
    expected = cache.thumbnails.read(str(photo), "sdr", "bgra8unorm")
    with pytest.raises(HTTPException) as error:
        cache.write(str(session.session_id), older["grade_identity"], older["revision"], "sdr", image.tobytes(), 32, 16, 256)
    assert error.value.status_code == 409
    assert cache.thumbnails.read(str(photo), "sdr", "bgra8unorm") == expected


def test_fallback_loans_the_open_grade_source_without_another_import(setup, monkeypatch):
    photo, store, session, marks, grades = setup
    cache = service(setup)
    edit(store, session)
    ticket = grades.save(str(session.session_id))["picture"]
    from hdr_finisher.sessions import SessionStore
    monkeypatch.setattr(SessionStore, "prepare_session", lambda *a, **k: pytest.fail("redevelopment"))
    result = cache.sources(str(session.session_id), ticket["grade_identity"])
    assert [scene["edge"] for scene in result["scenes"]] == [640, 2560]
    for scene in result["scenes"]:
        assert scene["adjustments"]["hdr"]["exposure"] == 1
        assert cache.live.cache.open(scene["source_key"])


def test_slow_library_settings_read_does_not_block_an_edit(setup, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    photo, store, session, marks, grades = setup
    cache = service(setup)
    edit(store, session)
    ticket = grades.save(str(session.session_id))["picture"]
    read = cache.live.document
    ready, resume = Event(), Event()
    def slow_read(path):
        ready.set()
        assert resume.wait(5)
        return read(path)
    monkeypatch.setattr(cache.live, "document", slow_read)
    with ThreadPoolExecutor(max_workers=2) as thread:
        picture = thread.submit(cache.owner, str(session.session_id), ticket["grade_identity"], ticket["revision"])
        try:
            assert ready.wait(5)
            thread.submit(edit, store, session, 2).result(timeout=1)
        finally:
            resume.set()
        with pytest.raises(HTTPException) as error:
            picture.result(timeout=5)
        assert error.value.status_code == 409


def test_new_unsaved_edit_drops_deferred_library_encoding(setup, monkeypatch):
    photo, store, session, marks, grades = setup
    cache = service(setup)
    edit(store, session)
    ticket = grades.save(str(session.session_id))["picture"]
    later = []
    cache.write(str(session.session_id), ticket["grade_identity"], ticket["revision"], "sdr",
                pixels().tobytes(), 32, 16, 256, later.append, "rgba8unorm")
    edit(store, session, 2)
    assert grades.indexed_grade(str(photo))["global_adjustments"]["hdr"]["exposure"] == 1
    monkeypatch.setattr(cache.screens, "write", lambda *_a, **_kw: pytest.fail("stale encoding started"))
    monkeypatch.setattr(cache, "write_thumbnails", lambda *_a, **_kw: pytest.fail("stale thumbnail started"))
    assert later.pop()() is False


def test_sony_fallback_never_enters_the_raw_band_decoder(setup, monkeypatch):
    photo, store, session, marks, grades = setup
    cache = service(setup)
    edit(store, session)
    grades.save(str(session.session_id))
    saved = cache.live.document(str(photo))
    raw = photo.with_suffix(".ARW")
    raw.write_bytes(photo.read_bytes())
    from hdr_finisher import library_cpu_bands, library_gpu_raw, library_rgb
    monkeypatch.setattr(library_cpu_bands, "develop", lambda *a, **k: pytest.fail("RAW band development"))
    monkeypatch.setattr(library_gpu_raw, "xtrans_cpu", lambda path: False)
    monkeypatch.setattr(library_rgb, "assumed_interpretation", lambda *args: None)
    from hdr_finisher.library_live import _develop_cpu
    result = _develop_cpu(cache.live.root, raw, saved, 640,
        cache=cache.live.cache, prepared={"source": session})
    assert result["edge"] == 640


def test_saving_default_grade_clears_edited_flag(setup):
    photo, store, session, marks, grades = setup
    original = session.edit_document().model_copy(deep=True)
    edit(store, session)
    assert grades.save(str(session.session_id))["picture"]["edited"] is True
    store.replace_edit_document(str(session.session_id), original, session.edit_revision)
    ticket = grades.save(str(session.session_id))["picture"]
    assert ticket["edited"] is False
    assert grades.describe([photo])[str(photo)]["edited"] is False


def test_source_fallback_waits_for_existing_upload_allowance(setup, monkeypatch):
    import asyncio
    from fastapi import APIRouter
    from threading import BoundedSemaphore
    from hdr_finisher.library_grade_pictures import add_grade_picture_routes
    cache = service(setup)
    slots = BoundedSemaphore(1)
    slots.acquire()
    calls = []
    monkeypatch.setattr(GradePictures, "sources", lambda self, session, grade: calls.append(grade) or {"scenes": []})
    router = APIRouter()
    add_grade_picture_routes(router, cache.live, cache.store, slots)
    endpoint = next(r.endpoint for r in router.routes if r.path.startswith("/grade-picture-source/"))
    class Request:
        async def is_disconnected(self): return False
    async def run():
        job = asyncio.create_task(endpoint("session", "saved", Request()))
        await asyncio.sleep(.06)
        assert not calls and not job.done()
        slots.release()
        assert await job == {"scenes": []}
        assert calls == ["saved"]
        assert slots.acquire(blocking=False)
        slots.release()
    asyncio.run(run())


def test_surface_validation_reuse_cannot_authorize_a_new_grade(setup):
    photo, store, session, marks, grades = setup
    cache = service(setup)
    edit(store, session, 1)
    ticket = grades.save(str(session.session_id))["picture"]
    path, document, session, _ = cache.owner(str(session.session_id), ticket["grade_identity"])
    meta = cache.thumbnail_meta(path, document, session)
    validation = {}
    body = bytes(256 * 16)
    assert cache.thumbnails.write(path, "hdr", "rgba8unorm", meta, body, 32, 16, 256, validation=validation)
    assert cache.thumbnails.write(path, "hdr", "bgra8unorm", meta, body, 32, 16, 256, validation=validation)
    edit(store, session, 2)
    grades.save(str(session.session_id))
    assert not cache.thumbnails.write(path, "hdr", "rgba8unorm", meta, body, 32, 16, 256, validation=validation)


def test_thumbnail_publication_precedes_screen_encoding_without_redevelopment(setup):
    photo, store, session, marks, grades = setup
    cache = service(setup)
    edit(store, session)
    ticket = grades.save(str(session.session_id))["picture"]
    image = pixels()
    deferred = []
    cache.write(str(session.session_id), ticket["grade_identity"], ticket["revision"],
        "sdr", image.tobytes(), 32, 16, 256, deferred.append)
    assert cache.thumbnails.read(str(photo), "sdr", "rgba8unorm") is not None
    current = cache.screens.identity(str(photo), 2560, 2560, "sdr")
    assert cache.screens.read(current) is None
    assert deferred.pop()()
    assert cache.screens.read(current) is not None


@pytest.mark.parametrize("outcome", [True, False, "error"])
def test_deferred_screen_retains_upload_slot_and_releases_on_every_outcome(setup, monkeypatch, outcome):
    import asyncio
    from fastapi import APIRouter, BackgroundTasks
    from threading import BoundedSemaphore
    from hdr_finisher.library_grade_pictures import add_grade_picture_routes
    cache = service(setup)
    slots = BoundedSemaphore(1)
    calls = []
    def screen():
        calls.append("screen")
        if outcome == "error": raise OSError("disk unavailable")
        return outcome
    def write(self, *args, thumbnail_format=None):
        args[-1](screen)
        return {"source": "Grade picture"}
    monkeypatch.setattr(GradePictures, "write", write)
    router = APIRouter()
    add_grade_picture_routes(router, cache.live, cache.store, slots)
    endpoint = next(r.endpoint for r in router.routes if r.path == "/grade-picture/{session_id}")
    class Request:
        headers = {"content-length": "4096"}
        async def body(self): return bytes(4096)
    async def run():
        background = BackgroundTasks()
        result = await endpoint("session", Request(), background, "grade", 1, "sdr", 32, 16, 256)
        assert result["source"] == "Grade picture"
        assert not calls
        assert not slots.acquire(blocking=False), "body still owns its original admission"
        await background()
        assert calls == ["screen"]
        assert slots.acquire(blocking=False)
        slots.release()
    asyncio.run(run())


@pytest.mark.parametrize('format', ['bgra8unorm', 'rgba8unorm', 'rgba16float'])
def test_current_display_thumbnail_is_ready_before_other_formats_or_screen(setup, format):
    photo, store, session, marks, grades = setup
    cache = service(setup)
    edit(store, session)
    ticket = grades.save(str(session.session_id))['picture']
    image = pixels()
    later = []
    cache.write(str(session.session_id), ticket['grade_identity'], ticket['revision'], 'hdr',
        image.tobytes(), 32, 16, 256, later.append, format)
    first = cache.thumbnails.read(str(photo), 'hdr', format)
    assert first is not None
    for other in {'rgba16float','rgba8unorm','bgra8unorm'}-{format}:
        assert cache.thumbnails.read(str(photo), 'hdr', other) is None
    assert cache.screens.read(cache.screens.identity(str(photo), 2560, 2560, 'hdr')) is None
    assert len(later) == 1
    later[0]()
    assert cache.thumbnails.read(str(photo), 'hdr', format) == first
    for other in {'rgba16float','rgba8unorm','bgra8unorm'}:
        assert cache.thumbnails.read(str(photo), 'hdr', other) is not None
    assert cache.screens.read(cache.screens.identity(str(photo), 2560, 2560, 'hdr')) is not None
