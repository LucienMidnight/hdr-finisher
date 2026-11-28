"""Interactive repairs publish one native source transaction for every consumer."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event

import numpy as np
from PIL import Image
import pytest

from hdr_finisher.models import EditCommand, PreviewKind, RepairRecord
from hdr_finisher.projects import save_project, open_project, open_document, _validate_ignoring_unknown_fields
from hdr_finisher.retouch import CpuInpaint
from hdr_finisher.retouch_jobs import RepairWorker
from hdr_finisher.retouch_recipe import InpaintRecipe, RepairPoint
from hdr_finisher.sessions import SessionStore, EditCommandError, RevisionConflictError


@pytest.fixture
def photo(tmp_path):
    pixels = np.full((64, 80, 3), 180, np.uint8)
    pixels[29:35, 37:43] = 60
    path = tmp_path / "dust.png"
    Image.fromarray(pixels).save(path)
    store = SessionStore()
    payload = store.create_session(path, owns_source_path=False)
    session = store.get(payload.session_id)
    yield store, session
    store.clear()


def record(**updates):
    return RepairRecord(id="dust", recipe=InpaintRecipe(
        source_size=(80, 64), search_rect=(16, 8, 64, 56),
        points=[dict(x=.5, y=.5)], radius_px=6, hardness=1,
        settings=dict(seed=42, iterations=2, patch_radius=2)), **updates)


def edit(store, session, kind="set_repairs", records=None, **payload):
    if kind == "set_repairs": payload["repairs"] = [r.model_dump(mode="json") for r in records]
    return store.apply_edit_commands(session.session_id, [EditCommand(
        expected_revision=session.edit_revision, command_type=kind, payload=payload)])


@pytest.mark.parametrize("previous_repair", [False, True])
def test_memory_refusal_preserves_repair_pixels_and_document(photo, monkeypatch, previous_repair):
    from hdr_finisher import resource_preflight
    store, session = photo
    first = record()
    if previous_repair:
        edit(store, session, records=[first])
    before = session.image.copy()
    accepted = list(session.repairs)
    revision = session.edit_revision
    history = list(session.undo_history)
    pending = [*accepted, record().model_copy(update={"id": "another-dust"})]
    monkeypatch.setattr(resource_preflight, "detect_memory_resources", lambda:
        resource_preflight.ResourceSnapshot(8 * resource_preflight.GIB, 2 * resource_preflight.GIB, "test"))
    with pytest.raises(ValueError, match="Not enough memory to publish this repair"):
        edit(store, session, records=pending)
    np.testing.assert_array_equal(session.image, before)
    assert session.repairs == accepted and session.edit_revision == revision
    assert session.undo_history == history


def test_parallel_transfers_keep_overlap_order_and_original_donors(photo):
    from hdr_finisher.retouch_source import build_repaired_source

    _, session = photo
    base = np.broadcast_to(np.arange(80, dtype=np.float32)[None,:,None],(64,80,3)).copy()
    session.image = session.retouch_original = base

    def clone(identity, target, donor):
        return RepairRecord(id=identity, recipe=InpaintRecipe(
            mode='clone', source_size=(80,64), search_rect=(8,8,72,56),
            points=[dict(x=target/80,y=.5)],source_point=dict(x=donor/80,y=.5),
            radius_px=6, hardness=1))

    first, second = clone('first',40,20), clone('second',43,40)
    forward = build_repaired_source(session,[first,second])
    reverse = build_repaired_source(session,[second,first])
    np.testing.assert_array_equal(forward[32,43],base[32,40])
    np.testing.assert_array_equal(reverse[32,43],base[32,23])


def test_cancelled_transfer_lanes_leave_the_published_source_alone(photo, monkeypatch):
    from concurrent.futures import CancelledError
    from hdr_finisher import retouch_routes
    from hdr_finisher.retouch_source import build_repaired_source

    _, session = photo
    original = session.image
    stop = Event()
    template = record().recipe.model_copy(update=dict(mode='clone', source_point=RepairPoint(x=.25,y=.5)))
    repairs = [RepairRecord(id=str(index), recipe=template) for index in range(3)]
    transfer = retouch_routes.transfer_repair

    def cancel(recipe, base, checkpoint, **kwargs):
        stop.set()
        return transfer(recipe, base, checkpoint, **kwargs)

    def checkpoint():
        if stop.is_set():
            raise CancelledError()

    monkeypatch.setattr(retouch_routes, 'transfer_repair', cancel)
    with pytest.raises(CancelledError):
        build_repaired_source(session, repairs, checkpoint)
    assert session.image is original
    assert session.retouch_worker._bytes == 0


@pytest.mark.parametrize("available", [None, 8 * 1024**3 * 51 // 100])
def test_memory_admission_does_not_change_repair_pixels(photo, monkeypatch, available):
    from hdr_finisher import resource_preflight, retouch_source
    _, session = photo
    expected = retouch_source.build_repaired_source(session, [record()])
    monkeypatch.setattr(resource_preflight, "detect_memory_resources", lambda:
        resource_preflight.ResourceSnapshot(8 * resource_preflight.GIB, available, "test"))
    actual = retouch_source.build_repaired_source(session, [record()])
    np.testing.assert_array_equal(actual, expected)


def test_native_publication_history_masks_and_seeded_project_replay(photo, tmp_path):
    store, session = photo
    before = session.image.copy()
    old_epoch = session.render_cache.source_epoch
    edit(store, session, records=[record()])
    repaired = session.image.copy()
    assert repaired[32, 40, 0] > before[32, 40, 0]
    np.testing.assert_array_equal(repaired[:20], before[:20])
    assert session.render_cache.source_epoch > old_epoch
    native, _ = session.render_cache.source_pair(100000)
    np.testing.assert_array_equal(native, repaired)
    proxy, _ = session.render_cache.source_proxy(PreviewKind.HDR, 100000)
    np.testing.assert_array_equal(proxy, repaired)
    assert len(session.undo_history) == 1
    edit(store, session, "undo")
    np.testing.assert_array_equal(session.image, before)
    edit(store, session, "redo")
    np.testing.assert_array_equal(session.image, repaired)
    project = tmp_path / "dust.hdrfinisher"
    save_project(session, project)
    restored = open_project(store, project)
    assert restored.repairs == [record()]
    np.testing.assert_array_equal(restored.image, repaired)
    # Reusing a decode with an empty document must also remove old repairs.
    empty = restored.edit_document().model_copy(update={"repairs": []})
    open_document(store, empty, reuse_session_id=restored.session_id)
    np.testing.assert_array_equal(restored.image, before)


def test_float_hdr_negative_values_and_cached_completed_repairs(photo):
    store, session = photo
    class CountingEngine:
        count = 0
        def solve(self, *args):
            self.count += 1
            return CpuInpaint().solve(*args)
    engine = CountingEngine()
    session.retouch_worker = RepairWorker(engine=engine)
    base = np.full((64, 80, 3), [-.25, 2., 9.], np.float32)
    base[29:35, 37:43] *= .2
    session.image = session.retouch_original = base
    session.render_cache.replace_source(base, None)
    edit(store, session, records=[record()])
    expected = session.image.copy()
    np.testing.assert_allclose(expected[32, 40], [-.25, 2., 9.], atol=1e-5)
    edit(store, session, "undo")
    edit(store, session, "redo")
    np.testing.assert_array_equal(session.image, expected)
    assert engine.count == 1
    edit(store, session, records=[record(enabled=False)])
    assert session.image is base
    edit(store, session, records=[record()])
    assert engine.count == 1


@pytest.mark.parametrize("supersede", [False, True])
def test_cancel_and_newer_edit_leave_last_valid_document_and_pixels(photo, supersede):
    store, session = photo
    started, release = Event(), Event()
    class WaitingEngine:
        def solve(self, request, settings, checkpoint):
            started.set()
            assert release.wait(5)
            checkpoint()
            return CpuInpaint().solve(request, settings, checkpoint)
    session.retouch_worker = RepairWorker(engine=WaitingEngine())
    before = session.image
    with ThreadPoolExecutor(1) as pool:
        future = pool.submit(edit, store, session, records=[record()])
        assert started.wait(5)
        if supersede:
            edit(store, session, "set_global_adjustments", adjustments=session.adjustments.model_dump(mode="json"))
        else:
            store.cancel_repair(session.session_id)
        release.set()
        with pytest.raises(EditCommandError, match="cancelled|superseded"):
            future.result(timeout=5)
    assert session.image is before
    assert session.repairs == []
    assert session.edit_revision == int(supersede)


def test_invalid_batch_is_atomic_and_old_revision_cannot_solve(photo):
    store, session = photo
    before = session.image
    with pytest.raises(EditCommandError):
        store.apply_edit_commands(session.session_id, [
            EditCommand(expected_revision=0, command_type="set_repairs", payload={"repairs": [record().model_dump(mode="json")]}),
            EditCommand(expected_revision=1, command_type="delete_local", target_id="missing")])
    assert session.image is before and session.repairs == [] and session.edit_revision == 0
    with pytest.raises(RevisionConflictError):
        store.apply_edit_commands(session.session_id, [EditCommand(expected_revision=9, command_type="set_repairs", payload={"repairs": []})])
    assert session.retouch_worker is None


def test_match_controls_are_retained_and_rematch_flag_is_undoable(photo):
    store, session = photo
    # Authored SDR also requires an explicit Match, never paint its independent base.
    authored = np.full_like(session.image, .2)
    session.sdr_reference_image = authored
    controls = session.adjustments.model_dump_json()
    edit(store, session, records=[record()])
    assert session.sdr_match.rematch_required
    assert session.adjustments.model_dump_json() == controls
    assert session.sdr_reference_image is authored
    edit(store, session, "undo")
    assert not session.sdr_match.rematch_required


def test_unknown_engine_cannot_silently_change_a_saved_repair(photo):
    _, session = photo
    document = session.edit_document().model_dump(mode="json")
    document["repairs"] = [record().model_dump(mode="json")]
    document["repairs"][0]["recipe"]["settings"]["algorithm"] = "another-engine"
    before = __import__("copy").deepcopy(document)
    recovered = _validate_ignoring_unknown_fields(document)
    assert not recovered.repairs
    assert any(record().name in section for section in recovered._saved_grade_notice["sections"])
    assert recovered._saved_grade_original == before and document == before
    # A saved recipe is skipped; a live recipe still cannot pick another engine.
    from hdr_finisher.models import EditDocument
    with pytest.raises(ValueError):
        EditDocument.model_validate(document)


def test_library_native_source_uses_same_repair_before_reduction(photo, tmp_path):
    from hdr_finisher.library_live import _develop_cpu, quality
    from hdr_finisher.library_pictures import reduce_picture
    store, session = photo
    untouched = session.edit_document().model_dump(mode="json")
    edit(store, session, records=[record()])
    saved = session.edit_document().model_dump(mode="json")
    assert quality(saved) != quality(untouched)
    # A capture cache inspects pixels actually passed to the Library store.
    from hdr_finisher.library_cache import LibraryCache
    class CaptureCache:
        managed = LibraryCache(tmp_path)
        def cached(self, *args): return None
        def build(self, path, edge, source_quality, cancelled, pixels, *, defer_store=False, cache_epoch=None):
            assert not defer_store
            np.testing.assert_array_equal(pixels[0], reduce_picture(session.image, edge))
            return edge
    assert _develop_cpu(tmp_path, session.source_path, saved, 32, cache=CaptureCache()) == 32


@pytest.mark.slow
@pytest.mark.needs_native_helper
@pytest.mark.parametrize("method", ["standard","edge-feather","original-detail","donor-detail","clone","heal"])
def test_repair_invalidates_proof_cache_and_full_proof_matches_export(photo, tmp_path, method):
    from hashlib import sha256
    from pathlib import Path
    from hdr_finisher.capabilities import probe_capabilities
    from hdr_finisher.exporters import build_export_backends, _denoised_export_source
    from hdr_finisher.models import ExportSettings, ProofArtifactRequest, CapabilityStatus
    from hdr_finisher.proofing import ProofArtifactStore
    store, session = photo
    capabilities = probe_capabilities()
    if capabilities["jpegxl_export"].status != CapabilityStatus.AVAILABLE:
        pytest.skip("JPEG XL encoder unavailable")
    backend = build_export_backends(capabilities)["jpegxl_hdr"]
    proofs = ProofArtifactStore()
    request = ProofArtifactRequest(format="jpegxl_hdr", full_size=True, quality=85, adjustments=session.adjustments)
    try:
        before = proofs.create(session, request, backend)
        repair = record()
        repair = repair.model_copy(update={"recipe":repair.recipe.model_copy(update=({"mode":method,"source_point":RepairPoint(x=.25,y=.5)} if method in ("clone","heal") else {"method":method}))})
        edit(store, session, records=[repair])
        for lane in (PreviewKind.HDR, PreviewKind.SDR):
            assert _denoised_export_source(session, lane) is session.image
        after = proofs.create(session, request, backend)
        assert after.sha256 != before.sha256, "same-session repair must invalidate cached Proof"
        exported = backend.export(session, ExportSettings(format="jpegxl_hdr", quality=85,
            output_path=str(tmp_path / "repaired.jxl"), overwrite=True))
        assert exported.accepted, exported.message
        assert sha256(Path(exported.output_path).read_bytes()).hexdigest() == after.sha256
    finally:
        proofs.clear()


def test_luminance_selection_reads_the_repaired_source(photo):
    from hdr_finisher.models import LocalAdjustment, MaskExpression, MaskLeaf
    store, session = photo
    mask = LocalAdjustment(mask=MaskExpression(leaf=MaskLeaf(type="luminance_range",
        fade_in_start_ev=-3, full_start_ev=-2, full_end_ev=8, fade_out_end_ev=9)))
    before = session.render_cache.compiled_local_mask(session.adjustments, mask, 100000)
    edit(store, session, records=[record()])
    after = session.render_cache.compiled_local_mask(session.adjustments, mask, 100000)
    assert after[32, 40] > before[32, 40]


def test_cancel_arriving_before_queued_request_prevents_the_solve(photo):
    store, session = photo
    store.cancel_repair(session.session_id, "queued-dust")
    with pytest.raises(EditCommandError, match="cancelled before processing"):
        edit(store, session, records=[record()], repair_request_id="queued-dust")
    assert session.repairs == [] and session.retouch_worker is None
    # A new attempt at the same document revision remains possible.
    edit(store, session, records=[record()], repair_request_id="retry-dust")
    assert len(session.repairs) == 1


@pytest.mark.parametrize("method", ["standard","edge-feather","original-detail","donor-detail","clone","heal"])
def test_new_and_removed_spots_cannot_change_completed_donors(photo, tmp_path, method):
    store, session = photo
    class CountingEngine:
        count = 0
        def solve(self, *args):
            self.count += 1
            return CpuInpaint().solve(*args)
    engine = CountingEngine()
    session.retouch_worker = RepairWorker(engine=engine, cache_bytes=0)
    first = record()
    first = first.model_copy(update={"recipe":first.recipe.model_copy(update=({"mode":method,"source_point":RepairPoint(x=.25,y=.5)} if method in ("clone","heal") else {"method":method}))})
    second = first.model_copy(update={"id": "second", "recipe": first.recipe.model_copy(update={
        "points": (first.recipe.points[0].model_copy(update={"x": .7}),)})})
    edit(store, session, records=[first])
    first_pixels = session.image[26:38, 34:46].copy()
    edit(store, session, records=[first, second])
    np.testing.assert_array_equal(session.image[26:38, 34:46], first_pixels)
    assert engine.count == (0 if method in ("clone","heal") else 2), "adding a defect must not re-solve completed repairs"
    multi = tmp_path / "multi.hdrfinisher"
    save_project(session, multi)
    multi_pixels = session.image.copy()
    edit(store, session, records=[first])
    np.testing.assert_array_equal(session.image[26:38, 34:46], first_pixels)
    assert engine.count == (0 if method in ("clone","heal") else 2), "removing a defect must not re-solve completed repairs"
    project = tmp_path / "stable.hdrfinisher"
    save_project(session, project)
    restored = open_project(store, project)
    np.testing.assert_array_equal(restored.image, session.image)
    np.testing.assert_array_equal(open_project(store, multi).image, multi_pixels)


@pytest.mark.parametrize("method", ["edge-feather","original-detail","donor-detail","clone","heal"])
def test_prototype_project_replay_and_history_keep_method_and_settings(photo,tmp_path,method):
    store,session=photo
    repair=record()
    repair=repair.model_copy(update={"recipe":repair.recipe.model_copy(update={
        **({"mode":method,"source_point":RepairPoint(x=.25,y=.5)} if method in ("clone","heal") else {"method":method}),"edge_feather":.45,"texture_amount":.65})})
    original=session.image.copy()
    edit(store,session,records=[repair])
    result=session.image.copy()
    from hdr_finisher.retouch_recipe import stroke_mask
    outside=np.ones(original.shape[:2],dtype=bool)
    left,top,right,bottom=repair.recipe.search_rect
    outside[top:bottom,left:right]=stroke_mask(repair.recipe) == 0
    np.testing.assert_array_equal(result[outside],original[outside])
    edit(store,session,"undo")
    edit(store,session,"redo")
    np.testing.assert_array_equal(session.image,result)
    project=tmp_path/"prototype.hdrfinisher"
    save_project(session,project)
    restored=open_project(store,project)
    assert restored.repairs[0].recipe == repair.recipe
    np.testing.assert_array_equal(restored.image,result)


@pytest.mark.parametrize("action", ["rename", "undo", "redo"])
def test_repair_name_edits_need_no_frame_memory(photo, monkeypatch, action):
    from hdr_finisher import resource_preflight
    store, session = photo
    repair = record()
    edit(store, session, records=[repair])
    pixels = session.image
    renamed = repair.model_copy(update={"name": "Window dust"})
    if action in ("undo", "redo"):
        edit(store, session, records=[renamed])
    if action == "redo":
        edit(store, session, "undo")
    revision = session.edit_revision
    epoch = session.render_cache.source_epoch
    monkeypatch.setattr(resource_preflight, "detect_memory_resources", lambda:
        resource_preflight.ResourceSnapshot(8 * resource_preflight.GIB, 2 * resource_preflight.GIB, "test"))
    if action == "rename":
        edit(store, session, records=[renamed])
    else:
        edit(store, session, action)
    assert session.image is pixels
    assert session.render_cache.source_epoch == epoch
    assert session.repairs[0].name == (repair.name if action == "undo" else renamed.name)
    assert session.edit_revision == revision + 1


def test_superseded_retouch_routes_are_bounded_and_undo_restores_fallback(photo, monkeypatch):
    from hdr_finisher import retouch_gpu, retouch_routes

    store, session = photo
    monkeypatch.setattr(retouch_routes, "_ROUTE_RECORD_LIMIT", 6)

    def unavailable(*args, **kwargs):
        raise RuntimeError("Test GPU route unavailable")

    monkeypatch.setattr(retouch_gpu, "solve", unavailable)
    # Keep two non-overlapping repairs so the stable one is not solved again
    # as the larger gesture changes. The original gesture stays undoable.
    first = record()
    stable = record().model_copy(update={"id": "stable", "name": "Stable repair", "recipe":
        first.recipe.model_copy(update={"search_rect": (0, 0, 16, 16),
            "points": (RepairPoint(x=.1, y=.12),), "radius_px": 3})})
    long_stroke = first.recipe.model_copy(update={"points": (first.recipe.points[0],) * 96})
    first = first.model_copy(update={"recipe": long_stroke})

    edit(store, session, records=[stable, first])
    original = session.image.copy()
    original_keys = set(session._repair_routes)
    for i in range(12):
        latest = first.model_copy(update={"recipe": long_stroke.model_copy(update={"radius_px": 6 + i / 8})})
        response = store.apply_edit_commands(session.session_id, [EditCommand(
            expected_revision=session.edit_revision, command_type="set_repairs", history_group="drag",
            payload={"repairs": [r.model_dump(mode="json") for r in (stable, latest)]})])
        assert len(session._repair_routes) <= 6
        assert {r["id"]: r["fallback_reason"] for r in response.repair_rendering} == {
            "stable": "Test GPU route unavailable", "dust": "Test GPU route unavailable"}

    assert len(original_keys.intersection(session._repair_routes)) == 1
    restored = edit(store, session, "undo")
    np.testing.assert_array_equal(session.image, original)
    assert {r["id"]: r["fallback_reason"] for r in restored.repair_rendering} == {
        "stable": "Test GPU route unavailable", "dust": "Test GPU route unavailable"}
