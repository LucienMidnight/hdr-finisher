"""Persistent finished pictures: identity, independent eviction and HDR ceiling."""
import json
import numpy as np
import pytest
from colour.models import eotf_ST2084
from hdr_finisher.library_screen_previews import StoredScreenPreviews


def setup_cache(tmp_path):
    photo = tmp_path / 'photo.png'
    photo.write_bytes(b'source fingerprint fixture')
    document = {'global_adjustments': {'hdr': {'highlight_section_enabled': True}}}
    cache = StoredScreenPreviews(tmp_path / 'app', lambda path: document)
    return photo, document, cache


@pytest.mark.parametrize("lane,cap", [("hdr", 1000), ("hdr", None), ("sdr", None)])
def test_screen_encoder_gets_the_same_bytes_as_full_frame_conversion(tmp_path, monkeypatch, lane, cap):
    import imagecodecs
    from hdr_finisher.color import acescg_to_linear_bt2020
    from hdr_finisher.jpegxl import _pq_oetf, _srgb_oetf

    photo, _, cache = setup_cache(tmp_path)
    identity = dict(cache.identity(str(photo), 2560, 1440, lane), cap_nits=cap, white=160)
    # Odd width, padded rows, partial last batch, and unused nonfinite alpha.
    height, width = 139, 251
    rows = np.full((height, 256, 4), np.nan, dtype="<f2")
    rows[:, :width, :3] = np.random.default_rng(79).uniform(-.03, 1.5, (height, width, 3))
    pixels = rows[:, :width, :3].astype(np.float32)
    if lane == "hdr":
        nits = np.clip(acescg_to_linear_bt2020(pixels) * (identity["white"] / .18), 0, 10000)
        if cap is not None:
            np.minimum(nits, cap, out=nits)
        expected = np.round(_pq_oetf(nits) * 65535).astype(np.uint16)
    else:
        expected = np.round(_srgb_oetf(np.clip(pixels, 0, 1)) * 255).astype(np.uint8)

    encode = imagecodecs.jpegxl_encode
    calls = []
    def checked_encode(samples, **options):
        assert samples.shape == expected.shape and samples.dtype == expected.dtype
        assert samples.tobytes() == expected.tobytes()
        calls.append(options["bitspersample"])
        return encode(samples, **options)

    monkeypatch.setattr(imagecodecs, "jpegxl_encode", checked_encode)
    assert cache.write(identity, rows.tobytes(), width, height, rows.strides[0])
    assert calls == [16 if lane == "hdr" else 8]


def test_cancelled_screen_conversion_stops_before_later_rows_and_never_publishes(tmp_path, monkeypatch):
    from hdr_finisher import jpegxl

    photo, _, cache = setup_cache(tmp_path)
    identity = cache.identity(str(photo), 2560, 1440, "hdr")
    pixels = np.ones((137, 32, 4), dtype="<f2")
    pixels[-1, 0, 0] = np.inf
    converted = []
    pq = jpegxl._pq_oetf
    def track(nits):
        converted.append(len(nits))
        return pq(nits)

    monkeypatch.setattr(jpegxl, "_pq_oetf", track)
    args = identity, pixels.tobytes(), 32, len(pixels), pixels.strides[0]
    assert not cache.write(*args, cancelled=lambda: bool(converted))
    assert len(converted) == 1 and 0 < converted[0] < len(pixels)
    with pytest.raises(ValueError, match="Invalid finished screen preview pixels"):
        cache.write(*args)
    assert cache.read(identity) is None


def test_restart_reuses_finished_picture_and_rejects_changed_identity(tmp_path):
    photo, document, cache = setup_cache(tmp_path)
    identity = cache.identity(str(photo), 2560, 1440, 'hdr')
    pixels = np.full((8, 32, 4), .9, dtype='<f2')
    assert cache.write(identity, pixels.tobytes(), 32, 8, 256)
    restarted = StoredScreenPreviews(tmp_path / 'app', lambda path: document)
    assert restarted.read(restarted.identity(str(photo), 2560, 1440, 'hdr')) is not None
    document['global_adjustments']['hdr']['film_look'] = {'film_stock': 'kodak_portra_400'}
    assert restarted.read(restarted.identity(str(photo), 2560, 1440, 'hdr')) is None
    document['global_adjustments']['hdr'].pop('film_look')
    assert restarted.identity(str(photo), 1920, 1080, 'hdr')['key'] != identity['key']
    assert restarted.identity(str(photo), 2560, 1440, 'sdr')['key'] != identity['key']
    photo.write_bytes(b'changed source')
    assert restarted.read(restarted.identity(str(photo), 2560, 1440, 'hdr')) is None


def test_decode_enforces_compression_ceiling_only_when_enabled(tmp_path):
    photo, document, cache = setup_cache(tmp_path)
    pixels = np.full((8, 32, 4), 1.3, dtype='<f2')
    for enabled in (True, False):
        document['global_adjustments']['hdr']['highlight_section_enabled'] = enabled
        identity = cache.identity(str(photo), 2560, 1440, 'hdr')
        cache.write(identity, pixels.tobytes(), 32, 8, 256)
        _, body = cache.read(identity)
        rgba = np.frombuffer(body, '<u2').reshape(8, 32, 4)
        peak = float(np.max(eotf_ST2084(rgba[..., :3].astype(np.float32)/65535)))
        assert (990 < peak <= 1000) if enabled else peak > 1400


def test_oldest_first_limit_does_not_touch_scenes(tmp_path, monkeypatch):
    from hdr_finisher import library_screen_previews
    photo, document, cache = setup_cache(tmp_path)
    cache.cache.prepare(); cache.directory.mkdir()
    scene = cache.directory.parent / 'library-full-pictures'
    scene.mkdir(); (scene / 'scene.npz').write_bytes(b'keep scene')
    (cache.directory / 'old.jxl').write_bytes(b'x' * 64)
    (cache.directory / 'new.jxl').write_bytes(b'x' * 64)
    monkeypatch.setattr(library_screen_previews, 'LIMIT_BYTES', 64)
    cache.trim()
    assert sum(p.stat().st_size for p in cache.directory.iterdir()) <= 64
    assert (scene / 'scene.npz').read_bytes() == b'keep scene'


def test_indexed_screen_preview_survives_offline_source_and_rejects_pending_grade(tmp_path):
    from hdr_finisher.library_marks import LibraryMarks
    from hdr_finisher.library_live import LivePictures
    from hdr_finisher.library_finished_thumbnails import FinishedThumbnails
    from hdr_finisher.models import EditDocument, AdjustmentState
    from hdr_finisher.library_pictures import picture_key
    from hdr_finisher.library_live import quality
    root = tmp_path / 'app'
    root.mkdir()
    photo = tmp_path / 'photo.ARW'
    photo.write_bytes(b'original')
    marks = LibraryMarks(root)
    db = marks._connect()
    db.execute('CREATE TABLE photo_grades(path TEXT PRIMARY KEY,state TEXT)')
    stat = photo.stat()
    document = EditDocument(hdr_reference_white_nits=203, source=dict(filename=photo.name, durable_path=str(photo), luminance=dict(luminance_semantics='scene_relative', transfer_function='linear'))).model_dump(mode='json')
    db.execute('INSERT INTO files VALUES (?,?,?,NULL)', (str(photo),stat.st_size,stat.st_mtime_ns))
    document['denoise']['enabled'] = True
    document['denoise']['controls']['amount'] = .63
    legacy = document['denoise']['controls']
    legacy['method'] = 'standard'
    db.execute('INSERT INTO photo_grades VALUES (?,?)', (str(photo),json.dumps({'indexed_grade':document})))
    db.commit()
    live = LivePictures(root, marks)
    cache = StoredScreenPreviews(root, indexed=FinishedThumbnails(live).current)
    identity = cache.identity(str(photo),2560,1440,'hdr')
    old = StoredScreenPreviews(root, lambda _:document).identity(str(photo),2560,1440,'hdr')
    assert old['source_key'] == identity['source_key']
    assert old['key'] != identity['key']
    legacy['method'] = 'clean_grain'
    physical = StoredScreenPreviews(root, lambda _:document).identity(str(photo),2560,1440,'hdr')
    assert identity == physical
    meta = live.describe(str(photo), dict(path=str(photo),key=picture_key(photo,2560,quality(document)),
        edge=2560,quality=quality(document),adjustments=AdjustmentState().model_dump(mode='json'),
        width=32,height=8,source_width=32,source_height=8),document=document)
    assert meta['screen_grade_identity'] == identity['grade_identity']
    assert cache.write(identity,np.full((8,32,4),.5,dtype='<f2').tobytes(),32,8,256)
    photo.unlink()
    restarted = StoredScreenPreviews(root,indexed=FinishedThumbnails(live).current)
    assert restarted.read(restarted.identity(str(photo),2560,1440,'hdr')) is not None
    document['global_adjustments']['hdr']['exposure'] = 1
    db.execute('UPDATE photo_grades SET state=?', (json.dumps({'pending':True,'desired':document}),))
    db.commit();db.close()
    assert restarted.read(restarted.identity(str(photo),2560,1440,'hdr')) is None


def test_refresh_generation_rejects_late_screen_write_but_keeps_built_picture(tmp_path):
    photo, document, cache = setup_cache(tmp_path)
    identity = cache.identity(str(photo), 2560, 1440, 'hdr')
    pixels = np.full((8, 32, 4), .9, dtype='<f2')
    assert cache.write(identity, pixels.tobytes(), 32, 8, 256, protected=True)
    with cache.cache.mutation([photo], ''):
        pass
    current = cache.identity(str(photo), 2560, 1440, 'hdr')
    assert cache.read(current) is not None
    assert not cache.write(identity, pixels.tobytes(), 32, 8, 256)


def test_pre_shadow_fix_sdr_preview_is_rejected_but_hdr_and_source_reused(tmp_path, monkeypatch):
    from hdr_finisher import library_screen_previews as module
    from hdr_finisher.library_pictures import LibraryPictureCache
    photo, document, cache = setup_cache(tmp_path)
    scene_cache = LibraryPictureCache(cache.cache.profile)
    scene = scene_cache.build(photo, 2560, decoded=(np.ones((8, 32, 3), np.float32), None, {}))
    with monkeypatch.context() as patch:
        patch.setattr(module, 'SDR_GAMUT_CACHE_SUFFIX', '')
        old = cache.identity(str(photo), 2560, 1440, 'sdr')
        assert cache.write(old, np.ones((8, 32, 4), dtype='<f2').tobytes(), 32, 8, 256, protected=True)
        old_hdr = cache.identity(str(photo), 2560, 1440, 'hdr')
    identity = cache.identity(str(photo), 2560, 1440, 'sdr')
    assert cache.read(identity) is None
    assert cache.identity(str(photo), 2560, 1440, 'hdr') == old_hdr
    # Finished-picture invalidation never changes the source development key.
    reused = scene_cache.cached(photo, 2560, "quick")
    assert reused['cache_hit'] and reused['key'] == scene['key']
    assert cache.write(identity, np.full((8, 32, 4), .5, dtype='<f2').tobytes(), 32, 8, 256, protected=True)
    assert cache.read(identity) is not None
