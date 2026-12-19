import json
import os
from hashlib import sha256
from pathlib import Path
from types import SimpleNamespace
import pytest

from hdr_finisher.library_finished_thumbnails import FinishedThumbnails
from hdr_finisher.library_live import LivePictures, quality
from hdr_finisher.library_pictures import picture_key, indexed_picture_key
from hdr_finisher.library_marks import LibraryMarks
from hdr_finisher.models import AdjustmentState


def setup_cache(tmp_path, filename="photo.jpg"):
    root = tmp_path / "test-finished"
    root.mkdir()
    marks = LibraryMarks(root)
    db = marks._connect()
    db.execute("CREATE TABLE photo_grades(path TEXT PRIMARY KEY,state TEXT)")
    source = tmp_path / filename
    source.write_bytes(b"source")
    stat = source.stat()
    db.execute("INSERT INTO files VALUES (?,?,?,NULL)", (str(source),stat.st_size,stat.st_mtime_ns))
    db.commit();db.close()
    live = LivePictures(root, marks)
    cache = FinishedThumbnails(live)
    metadata = dict(path=str(source),edge=640,quality=quality(None),key=picture_key(source,640,quality(None)),
        width=2,height=2,source_width=2,source_height=2,adjustments=AdjustmentState().model_dump(mode="json"))
    meta = live.describe(str(source), metadata)
    # JS serializes integral floating-point values as JSON integers.
    meta = json.loads(json.dumps(meta), parse_float=lambda n: int(float(n)) if float(n).is_integer() else float(n))
    return source, marks, cache, meta


def test_exact_finished_bytes_survive_restart_and_offline_source(tmp_path, monkeypatch):
    source, marks, cache, meta = setup_cache(tmp_path)
    body = bytes(range(256))*2
    assert cache.write(str(source),"sdr","bgra8unorm",meta,body,2,2,256)
    source.unlink()
    restarted = FinishedThumbnails(cache.live)
    info, stored = restarted.read(str(source),"sdr","bgra8unorm")
    assert stored == body and info["key"] == meta["key"]
    assert restarted.read(str(source),"hdr","rgba16float") is None


def test_hdr_surface_cannot_survive_a_source_decoder_change(tmp_path, monkeypatch):
    from hdr_finisher import loader

    source, _, cache, meta = setup_cache(tmp_path)
    body = bytes(range(256)) * 2
    assert cache.write(str(source), "hdr", "rgba16float", meta, body, 2, 2, 256)
    assert cache.read(str(source), "hdr", "rgba16float")[1] == body
    monkeypatch.setattr(loader, "source_decoder_version", lambda *_, **__: "different-source-decoder")
    assert cache.read(str(source), "hdr", "rgba16float") is None


@pytest.mark.parametrize("method", ["standard", None])
def test_finished_thumbnail_rejects_pixels_from_retired_simple(tmp_path, monkeypatch, method):
    from hdr_finisher import library_finished_thumbnails
    from hdr_finisher.models import EditDocument

    photo, marks, cache, _ = setup_cache(tmp_path)
    document = EditDocument(hdr_reference_white_nits=203, source=dict(filename=photo.name,
        luminance=dict(luminance_semantics="scene_relative", transfer_function="linear")))
    document.denoise.enabled = True
    clean = document.model_dump(mode="json")
    legacy = document.model_dump(mode="json")
    controls = legacy["denoise"]["controls"]
    if method is None:
        del controls["method"]
    else:
        controls["method"] = method
    db = marks._connect()
    db.execute("INSERT INTO photo_grades VALUES (?,?)", (str(photo), json.dumps(dict(indexed_grade=legacy))))
    db.commit()
    db.close()
    edge = 640
    meta = cache.live.describe(str(photo), dict(path=str(photo), edge=edge, quality=quality(clean),
        key=picture_key(photo, edge, quality(clean)), width=2, height=2, source_width=2, source_height=2,
        adjustments=clean["global_adjustments"]), document=clean)
    old_pixels, new_pixels = bytes(512), bytes(range(256)) * 2
    with monkeypatch.context() as previous:
        previous.setattr(library_finished_thumbnails, "retired_denoise_thumbnail_suffix", lambda _: "")
        assert cache.write(str(photo), "hdr", "rgba16float", meta, old_pixels, 2, 2, 256)
    assert cache.read(str(photo), "hdr", "rgba16float") is None
    assert cache.write(str(photo), "hdr", "rgba16float", meta, new_pixels, 2, 2, 256)
    assert cache.read(str(photo), "hdr", "rgba16float")[1] == new_pixels


@pytest.mark.parametrize(("effect", "changed_lanes"), [
    ("remove_hot_pixels", {"hdr", "sdr"}),
    ("even_out_specks", {"hdr", "sdr"}),
    ("off", set()),
])
def test_bayer_fit_invalidates_affected_finished_pictures(tmp_path, monkeypatch, effect, changed_lanes):
    from hdr_finisher import loader
    from hdr_finisher.library_screen_previews import StoredScreenPreviews
    from hdr_finisher.models import EditDocument

    photo, marks, thumbnails, _ = setup_cache(tmp_path, "photo.ARW")
    raw = dict(filename=photo.name, luminance=dict(luminance_semantics="scene_relative", transfer_function="linear"),
               raw_import_settings=dict(pixel_cleanup=dict(remove_hot_pixels=False, even_out_specks=False)))
    document = EditDocument(hdr_reference_white_nits=203, source=raw)
    if effect != "off":
        setattr(document.source.raw_import_settings.pixel_cleanup, effect, True)
    grade = document.model_dump(mode="json")
    db = marks._connect()
    db.execute("INSERT INTO photo_grades VALUES (?,?)", (str(photo), json.dumps(dict(indexed_grade=grade))))
    db.commit()
    db.close()
    screens = StoredScreenPreviews(thumbnails.live.root, lambda _: grade)

    def keys():
        return {
            lane: (thumbnails.current(photo, lane, "bgra8unorm")[0]["key"],
                   screens.identity(photo, 2560, 2560, lane)["key"])
            for lane in ("hdr", "sdr")
        }

    with monkeypatch.context() as previous:
        previous.setattr(loader, "BAYER_NOISE_FIT_CACHE_SUFFIX", "")
        old = keys()
    current = keys()
    for lane in current:
        expected = lane in changed_lanes
        assert tuple(before != after for before, after in zip(old[lane], current[lane], strict=True)) == (expected, expected)
    assert keys() == current


def test_split_clean_grain_invalidates_both_finished_renditions(tmp_path, monkeypatch):
    from hdr_finisher import library_finished_thumbnails, library_screen_previews
    from hdr_finisher.models import EditDocument

    photo, marks, thumbnails, _ = setup_cache(tmp_path, "photo.ARW")
    document = EditDocument(hdr_reference_white_nits=203, source=dict(filename=photo.name,
        luminance=dict(luminance_semantics="scene_relative", transfer_function="linear")))
    document.denoise.enabled = True
    grade = document.model_dump(mode="json")
    db = marks._connect()
    db.execute("INSERT INTO photo_grades VALUES (?,?)", (str(photo), json.dumps(dict(indexed_grade=grade))))
    db.commit()
    db.close()
    screens = library_screen_previews.StoredScreenPreviews(thumbnails.live.root, lambda _: grade)

    def identities(lane):
        surface = thumbnails.current(photo, lane, "bgra8unorm")[0]
        screen = screens.identity(photo, 2560, 2560, lane)
        return surface["key"], screen["key"], screen["source_key"]

    with monkeypatch.context() as previous:
        for module in (library_finished_thumbnails, library_screen_previews):
            previous.setattr(module, "finished_clean_grain_suffix", lambda *_: "")
        old_hdr, old_sdr = identities("hdr"), identities("sdr")
    # One Denoise for both renditions: both finished pictures change, while
    # the undenoised source pictures they are made from stay valid.
    for new, old in ((identities("hdr"), old_hdr), (identities("sdr"), old_sdr)):
        assert new[0] != old[0] and new[1] != old[1]
        assert new[2] == old[2]


@pytest.mark.parametrize("amount", [0, 1])
@pytest.mark.parametrize("explicit", [None, False, True])
def test_prepared_grain_invalidates_all_split_indexed_surfaces(tmp_path, monkeypatch, amount, explicit):
    from hdr_finisher import library_finished_thumbnails, library_screen_previews
    from hdr_finisher.models import EditDocument

    photo, marks, thumbnails, _ = setup_cache(tmp_path, "photo.ARW")
    document = EditDocument(hdr_reference_white_nits=203, source=dict(filename=photo.name,
        luminance=dict(luminance_semantics="scene_relative", transfer_function="linear")))
    document.denoise.enabled = True
    grade = document.model_dump(mode="json")
    controls = grade["denoise"]["controls"]
    controls["color_splotches"] = amount
    if explicit is None:
        controls.pop("stronger_mottle_removal")
    else:
        controls["stronger_mottle_removal"] = explicit
    with marks._connect() as db:
        db.execute("INSERT INTO photo_grades VALUES (?,?)", (str(photo), json.dumps(dict(indexed_grade=grade))))
    screens = library_screen_previews.StoredScreenPreviews(thumbnails.live.root, lambda _: grade)

    def identities():
        return [(thumbnails.current(photo, lane, "bgra8unorm")[0]["key"],
                 screens.identity(photo, 2560, 2560, lane)["key"]) for lane in ("hdr", "sdr")]

    current = identities()
    for flag in ("0", "1"):
        monkeypatch.setenv("HDR_FINISHER_PREPARED_GRAIN", flag)
        assert identities() == current
    for suffix in (":clean-grain-split-v2", ":clean-grain-split-v2:cn-v2", ":clean-grain-split-v2:cn-v3",
                   ":clean-grain-split-v2:cn-v4", ":clean-grain-prepared-v1", ":clean-grain-prepared-v2", ":clean-grain-prepared-v3"):
        with monkeypatch.context() as old:
            for module in (library_finished_thumbnails, library_screen_previews):
                old.setattr(module, "finished_clean_grain_suffix", lambda _: suffix)
            previous = identities()
        for before, after in zip(previous, current, strict=True):
            assert all(a != b for a, b in zip(before, after, strict=True))


def test_known_source_and_pending_grade_changes_reject_old_surfaces(tmp_path):
    source, marks, cache, meta = setup_cache(tmp_path)
    body=bytes(512)
    assert cache.write(str(source),"sdr","bgra8unorm",meta,body,2,2,256)
    db=marks._connect()
    doc={"global_adjustments":meta["adjustments"]}
    doc["global_adjustments"]["hdr"]["exposure"]=2
    db.execute("INSERT INTO photo_grades VALUES (?,?)",(str(source),json.dumps(dict(pending=True,desired=doc))))
    db.commit()
    assert cache.read(str(source),"sdr","bgra8unorm") is None
    assert not cache.write(str(source),"sdr","bgra8unorm",meta,body,2,2,256)
    db.execute("DELETE FROM photo_grades")
    db.execute("UPDATE files SET bytes=bytes+1")
    db.commit();db.close()
    assert cache.read(str(source),"sdr","bgra8unorm") is None
    assert not cache.write(str(source),"sdr","bgra8unorm",meta,body,2,2,256)


def test_indexed_identity_matches_existing_scene_identity(tmp_path):
    source, marks, cache, meta = setup_cache(tmp_path)
    stat=source.stat()
    assert indexed_picture_key(str(source),640,quality(None),(stat.st_size,stat.st_mtime_ns)) == picture_key(source,640,quality(None))


def test_existing_stored_scene_uses_indexed_facts_without_a_source_read(tmp_path):
    import numpy as np
    source, marks, cache, meta = setup_cache(tmp_path)
    stamp=(source.stat().st_size,source.stat().st_mtime_ns)
    metadata=dict(path=str(source),edge=640,quality=quality(None),width=2,height=2,source_width=2,source_height=2,adjustments=AdjustmentState().model_dump(mode="json"))
    scene=cache.live.cache.build(source,640,quality(None),decoded=(np.zeros((2,2,3),np.float32),None,metadata))
    expected=cache.live.describe(str(source),scene)["key"]
    source.unlink()
    stored=cache.live.cache.cached(str(source),640,quality(None),stamp=stamp)
    assert stored["key"] == scene["key"]
    described=cache.live.describe(str(source),stored,document=None,source_identity=indexed_picture_key(str(source),640,quality(None),stamp))
    assert described["key"] == expected


def test_batched_http_response_restores_exact_surfaces_and_handles_missing(tmp_path):
    import struct
    from threading import BoundedSemaphore
    from fastapi import FastAPI, APIRouter
    from fastapi.testclient import TestClient
    from hdr_finisher.library_finished_thumbnails import add_finished_thumbnail_routes
    source, marks, cache, meta = setup_cache(tmp_path)
    body = bytes(range(256))*2
    assert cache.write(str(source),"sdr","bgra8unorm",meta,body,2,2,256)
    router = APIRouter()
    add_finished_thumbnail_routes(router,cache.live,BoundedSemaphore(2))
    app = FastAPI();app.include_router(router)
    source.unlink()
    with TestClient(app) as client:
        response = client.post('/finished-thumbnails?lane=sdr&format=bgra8unorm',json={'paths':[str(source),str(source)+'missing']})
        assert response.status_code == 200
        data = response.content
        length = struct.unpack('<I',data[:4])[0]
        records = json.loads(data[4:4+length])
        assert len(records) == 1 and records[0]['path'] == str(source)
        assert data[4+length:] == body
        assert records[0]['length'] == len(data)-4-length
        empty = client.post('/finished-thumbnails?lane=hdr&format=rgba16float',json={'paths':[str(source)]}).content
        assert json.loads(empty[4:]) == []


def test_refresh_rejects_late_finished_upload_and_rediscovers_new_picture(tmp_path):
    from hdr_finisher.library_refresh import refresh
    from hdr_finisher.library_screen_previews import StoredScreenPreviews
    photo, marks, cache, meta = setup_cache(tmp_path)
    body = bytes(512)
    assert cache.write(str(photo), 'sdr', 'bgra8unorm', meta, body, 2, 2, 256)
    refresh(cache.live, StoredScreenPreviews(cache.live.root), [str(photo)])
    assert cache.read(str(photo), 'sdr', 'bgra8unorm') is None
    assert not cache.write(str(photo), 'sdr', 'bgra8unorm', meta, body, 2, 2, 256)
    meta['cache_epoch'] = cache.cache.publication_epoch(photo)
    assert cache.write(str(photo), 'sdr', 'bgra8unorm', meta, body, 2, 2, 256)
    assert cache.read(str(photo), 'sdr', 'bgra8unorm')[1] == body


def test_pre_shadow_fix_thumbnail_rebuilds_without_redeveloping_source(tmp_path, monkeypatch):
    from hdr_finisher import library_finished_thumbnails as module
    source, marks, cache, meta = setup_cache(tmp_path)
    with monkeypatch.context() as patch:
        patch.setattr(module, 'SDR_GAMUT_CACHE_SUFFIX', '')
        assert cache.write(str(source), 'sdr', 'bgra8unorm', meta, bytes(512), 2, 2, 256)
    assert cache.read(str(source), 'sdr', 'bgra8unorm') is None
    # The same developed source description can publish the corrected finish.
    assert cache.write(str(source), 'sdr', 'bgra8unorm', meta, bytes([17])*512, 2, 2, 256)
    assert cache.read(str(source), 'sdr', 'bgra8unorm')[1] == bytes([17])*512


def test_v1_dng_grain_thumbnail_rebuilds_after_shared_denoise(tmp_path, monkeypatch):
    from hdr_finisher import library_finished_thumbnails as module
    from hdr_finisher.library_pictures import PICTURE_VERSION

    source, marks, cache, meta = setup_cache(tmp_path, 'photo.dng')
    v1_grade = {'denoise': {'schema_version': 1, 'hdr': {'enabled': True, 'controls': {'method': 'clean_grain'}},
                            'sdr': {'enabled': False, 'controls': {'method': 'clean_grain'}}}}
    db = marks._connect()
    db.execute('INSERT INTO photo_grades VALUES (?,?)', (str(source), json.dumps(dict(indexed_grade=v1_grade))))
    db.commit()
    db.close()
    with monkeypatch.context() as patch:
        patch.setattr(module, 'VERSION', 'finished-thumbnail-clarity-v10:' + PICTURE_VERSION)
        old_value, _ = cache.current(str(source), 'hdr', 'bgra8unorm')
    new_value, _ = cache.current(str(source), 'hdr', 'bgra8unorm')
    assert new_value['key'] != old_value['key']
    cache.cache.prepare()
    import zlib
    compressor = zlib.compressobj(level=1, wbits=-zlib.MAX_WBITS)
    packed = compressor.compress(bytes(512)) + compressor.flush(zlib.Z_SYNC_FLUSH)
    header = (json.dumps({'identity': old_value, 'width': 2, 'height': 2, 'stride': 256, 'format': 'bgra8unorm'}) + '\n').encode()
    target = cache.file(old_value['key'])
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(header + packed)
    assert cache.read(str(source), 'hdr', 'bgra8unorm') is None


def test_high_iso_library_skips_protected_screens_and_finished_thumbnails(tmp_path, monkeypatch):
    from hdr_finisher import library_finished_thumbnails, library_screen_previews
    from hdr_finisher.library_build_previews import build_cpu
    from hdr_finisher.models import EditDocument

    photo, marks, thumbnails, _ = setup_cache(tmp_path, "photo.ARW")
    saved = EditDocument(hdr_reference_white_nits=203, source=dict(filename=photo.name,
        luminance=dict(luminance_semantics="scene_relative", transfer_function="linear")))
    saved.denoise.enabled = True
    saved.denoise.controls.method = "high_iso"
    document = saved.model_dump(mode="json")
    with marks._connect() as db:
        db.execute("INSERT INTO photo_grades VALUES (?,?)", (str(photo), json.dumps(dict(indexed_grade=document))))
    root = thumbnails.live.root
    screens = library_screen_previews.StoredScreenPreviews(root, lambda _: document)
    indexed = library_screen_previews.StoredScreenPreviews(root, indexed=thumbnails.current)
    source_meta = dict(path=str(photo), edge=640, quality=quality(document),
        key=picture_key(photo, 640, quality(document)), width=2, height=2, source_width=2, source_height=2,
        adjustments=document["global_adjustments"])
    meta = thumbnails.live.describe(str(photo), source_meta, document=document)
    # Simulate surfaces already built by a version that omitted High ISO.
    with monkeypatch.context() as old:
        old.setattr(library_finished_thumbnails, "library_denoise_notice", lambda _: None)
        old.setattr(library_screen_previews, "library_denoise_notice", lambda _: None)
        assert thumbnails.write(str(photo), "sdr", "bgra8unorm", meta, bytes(512), 2, 2, 256)
        identity = screens.identity(str(photo), 1408, 794, "sdr")
        assert screens.write(identity, bytes(512), 2, 2, 256, protected=True)

    assert meta["denoise_notice"] == "Denoise not applied"
    assert screens.identity(str(photo), 1408, 794, "sdr") is None
    assert indexed.identity(str(photo), 1408, 794, "sdr") is None
    assert thumbnails.read(str(photo), "sdr", "bgra8unorm") is None
    assert not thumbnails.write(str(photo), "sdr", "bgra8unorm", meta, bytes(512), 2, 2, 256)
    assert build_cpu(root, str(photo), document, 1408, 794, lambda: False) == {
        "saved": False, "notice": "Denoise not applied",
    }


@pytest.mark.parametrize("mode,method,enabled,changed", [
    ("inpaint", "standard", True, True),
    ("inpaint", "standard", False, False),
    ("inpaint", "original-detail", True, False),
    ("clone", "standard", True, False),
    ("heal", "standard", True, False),
])
def test_inpaint_texture_only_replaces_affected_library_pictures(tmp_path, monkeypatch, mode, method, enabled, changed):
    from hdr_finisher import library_live, library_screen_previews
    from hdr_finisher.models import EditDocument, RepairRecord

    photo, marks, thumbnails, _ = setup_cache(tmp_path, "photo.ARW")
    repair = RepairRecord(id="spot", enabled=enabled, recipe=dict(
        source_size=(96, 96), search_rect=(0, 0, 96, 96), points=[dict(x=.5, y=.5)],
        radius_px=30, mode=mode, method=method,
        source_point=None if mode == "inpaint" else dict(x=.1, y=.1)))
    grade = EditDocument(hdr_reference_white_nits=203, repairs=[repair], source=dict(filename=photo.name,
        luminance=dict(luminance_semantics="scene_relative", transfer_function="linear"))).model_dump(mode="json")
    # Pre-release sidecars can omit the default mode and method.
    if changed:
        grade["repairs"][0]["recipe"].pop("mode")
        grade["repairs"][0]["recipe"].pop("method")
    with marks._connect() as db:
        db.execute("INSERT INTO photo_grades VALUES (?,?)", (str(photo), json.dumps(dict(indexed_grade=grade))))
    screens = library_screen_previews.StoredScreenPreviews(thumbnails.live.root, lambda _: grade)

    def keys():
        return [(thumbnails.current(photo, lane, "bgra8unorm")[0]["key"],
                 screens.identity(photo, 2560, 2560, lane)["key"]) for lane in ("hdr", "sdr")]

    with monkeypatch.context() as old:
        old.setattr(library_live, "_INPAINT_TEXTURE_VERSION", "")
        previous = keys()
        old_quality = quality(grade)
    assert (old_quality not in library_live.equivalent_qualities(quality(grade))) == changed
    for before, after in zip(previous, keys(), strict=True):
        assert tuple(a != b for a, b in zip(before, after, strict=True)) == (changed, changed)


@pytest.mark.parametrize("global_on,local_on", [(True, True), (False, True), (True, False), (False, False)])
def test_tone_refreshes_only_finished_pictures_in_affected_lanes(tmp_path, monkeypatch, global_on, local_on):
    from hdr_finisher import library_live, library_screen_previews
    from hdr_finisher.models import EditDocument, LocalAdjustment

    photo, marks, thumbnails, _ = setup_cache(tmp_path)
    local = LocalAdjustment(enabled=local_on)
    local.sdr_grade.blacks = 50
    document = EditDocument(hdr_reference_white_nits=203, source=dict(filename=photo.name,
        luminance=dict(luminance_semantics="scene_relative", transfer_function="linear")),
        local_adjustments=[local])
    document.global_adjustments.hdr.whites = 75
    document.global_adjustments.hdr.tone_section_enabled = global_on
    grade = document.model_dump(mode="json")
    with marks._connect() as db:
        db.execute("INSERT INTO photo_grades VALUES (?,?)", (str(photo), json.dumps(dict(indexed_grade=grade))))
    screens = library_screen_previews.StoredScreenPreviews(thumbnails.live.root, lambda _: grade)

    def keys(lane):
        return (thumbnails.current(photo, lane, "bgra8unorm")[0]["key"],
                screens.identity(photo, 2560, 2560, lane)["key"])

    for lane, linked, changed in (("hdr", False, global_on), ("sdr", False, local_on), ("sdr", True, global_on)):
        grade["global_adjustments"]["sdr"]["linked_to_hdr"] = linked
        with marks._connect() as db:
            db.execute("UPDATE photo_grades SET state=? WHERE path=?", (json.dumps(dict(indexed_grade=grade)), str(photo)))
        with monkeypatch.context() as old:
            old.setattr(library_live, "_TONE_VERSION", "")
            previous = keys(lane)
            old_quality = quality(grade)
        assert old_quality == quality(grade)
        assert tuple(a != b for a, b in zip(previous, keys(lane), strict=True)) == (changed, changed)
