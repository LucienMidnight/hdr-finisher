"""Camera RAW Library thumbnails developed on the GPU: the backend half."""
import json
import os

import numpy as np
import pytest

from hdr_finisher import library_gpu_raw as gpu_raw
from hdr_finisher.library_pictures import LibraryPictureCache


def test_frame_round_trip_keeps_payload_aligned():
    header = {"path": "photo.ARW", "values": [1, 2, 3]}
    payload = np.arange(10, dtype="<u2").tobytes()
    body = gpu_raw.frame(header, payload)
    length = int.from_bytes(body[:4], "little")
    assert (4 + length) % 4 == 0
    decoded, rest = gpu_raw.unframe(body)
    assert decoded == header and bytes(rest) == payload
    with pytest.raises(ValueError):
        gpu_raw.unframe(body[:3])


def test_source_stream_preserves_frame_without_copying_planes():
    header = {"path": "large.avif", "mosaic_bytes": 3_000_000}
    pixels = bytearray(b"rgb" * 1_000_000)
    reference = bytearray(b"sdr" * 20)
    chunks = list(gpu_raw.frame_chunks(header, pixels, reference))
    assert b"".join(chunks) == gpu_raw.frame(header, pixels, reference)
    assert all(isinstance(chunk, memoryview) and chunk.nbytes <= 1024 * 1024 for chunk in chunks[1:])
    assert chunks[1].obj is pixels and chunks[-1].obj is reference


@pytest.mark.parametrize("name", ["photo.png", "photo.dng", "photo.jpg"])
def test_photos_outside_the_gpu_route_keep_the_cpu_route(tmp_path, name):
    photo = tmp_path / name
    photo.write_bytes(b"not read")
    with pytest.raises(gpu_raw.NotEligible):
        gpu_raw.sensor(photo)


def _payload(height, width, value):
    planes = np.empty((3, height, width), dtype="<f4")
    for channel, level in enumerate(value):
        planes[channel] = level
    return planes.tobytes()


def _header(photo, flip=0, height=8, width=12):
    return {"path": str(photo), "identity": gpu_raw._identity(photo), "edge": 640, "flip": flip,
            "height": height, "width": width, "source_width": 4000, "source_height": 3000,
            "peaks": {"peak": 2.5, "peak_luma": 2.0, "peak_bt2020": 2.6},
            "robust": {"luma": 1.5, "channel": 1.8, "bt2020": 1.9},
            "raw_start_brightness": {"calibration_ev": -0.8}, "lens_corrected": False, "gpu_ms": 120}


def test_developed_picture_is_stored_where_grade_development_would_be(tmp_path):
    photo = tmp_path / "photo.ARW"
    photo.write_bytes(b"read-only fixture")
    cache = LibraryPictureCache(tmp_path / "cache")
    result = gpu_raw.developed(cache, str(photo), _header(photo, flip=6), _payload(8, 12, (0.1, 0.2, 0.3)))
    assert result["route"] == gpu_raw.ROUTE and result["renderer"] == "gpu"
    # Turned like LibRaw's output: a 90 degree flip swaps height and width.
    assert (result["height"], result["width"]) == (12, 8)
    # The starting grade is Grade's, computed from the GPU's full-source peaks.
    from hdr_finisher.import_defaults import starting_adjustments
    from hdr_finisher.models import HDRAnalysis, HDRClassification
    expected = starting_adjustments(HDRAnalysis(
        classification=HDRClassification.HDR_TRUE, peak_linear=2.5, robust_peak_linear=1.8,
        peak_luma_linear=2.0, robust_peak_luma_linear=1.5, peak_bt2020_linear=2.6,
        robust_peak_bt2020_linear=1.9, badge_message=""))
    from hdr_finisher.models import EditDocument
    from hashlib import sha256
    fingerprint = sha256(photo.read_bytes()).hexdigest()
    expected.shared.film_grain_seed = int(fingerprint[:8], 16) & 0x7fffffff
    assert result["adjustments"] == expected.model_dump(mode="json")
    document = EditDocument.model_validate(cache.default_document(photo))
    assert document.global_adjustments == expected
    assert document.source.fingerprint_sha256 == fingerprint
    assert document.source.durable_path == str(photo.resolve())
    # Grade's own request for this photo now finds it in the cache.
    cached = cache.cached(photo, 640, "grade-thumbnail")
    assert cached and cached["key"] == result["key"] and cached["route"] == gpu_raw.ROUTE
    with np.load(cache.file(result["key"])) as stored:
        np.testing.assert_allclose(stored["pixels"][0, 0], [0.1, 0.2, 0.3], rtol=1e-3)
    assert photo.read_bytes() == b"read-only fixture"


def test_a_photo_changed_during_development_is_not_stored(tmp_path):
    photo = tmp_path / "photo.ARW"
    photo.write_bytes(b"first")
    header = _header(photo)
    photo.write_bytes(b"changed contents")
    cache = LibraryPictureCache(tmp_path / "cache")
    with pytest.raises(ValueError, match="changed"):
        gpu_raw.developed(cache, str(photo), header, _payload(8, 12, (0.1, 0.1, 0.1)))
    assert cache.cached(photo, 640, "grade-thumbnail") is None


def test_invalid_gpu_pixels_are_rejected(tmp_path):
    photo = tmp_path / "photo.ARW"
    photo.write_bytes(b"fixture")
    cache = LibraryPictureCache(tmp_path / "cache")
    with pytest.raises(ValueError, match="invalid"):
        gpu_raw.developed(cache, str(photo), _header(photo), _payload(8, 12, (np.nan, 0.1, 0.1)))


def test_native_gpu_source_is_retained_once_and_cropped_without_cpu_decode(tmp_path, monkeypatch):
    photo = tmp_path / "photo.ARW"; photo.write_bytes(b"read-only native fixture")
    cache = LibraryPictureCache(tmp_path / "cache")
    header = _header(photo, height=8, width=12)
    header.update(native_mode=True, edge=100000, source_width=12, source_height=8)
    from hdr_finisher import library_pictures
    monkeypatch.setattr(library_pictures, "decode_picture", lambda *a, **k: (
        np.full((8,12,3), .05, dtype=np.float32), None, {"route":"camera-raw", "raw_input":True}))
    cpu_crop = cache.build_native(photo,.5,.5,6,4)
    result = gpu_raw.developed(cache, str(photo), header, _payload(8,12,(.1,.2,.3)))
    assert result == {"native_ready":True,"renderer":"gpu"}
    assert cache.gpu_native_ready(photo)
    from hdr_finisher import library_pictures
    monkeypatch.setattr(library_pictures, "decode_picture", lambda *a, **k: pytest.fail("native GPU scene must not redevelop on CPU"))
    crop = cache.build_native(photo,.5,.5,6,4)
    assert crop['key'] != cpu_crop['key']
    assert (crop['width'],crop['height'],crop['crop_x'],crop['crop_y']) == (6,4,3,2)
    assert crop['renderer'] == 'gpu'
    assert cache.default_document(photo)
    other = tmp_path / 'other.ARW';other.write_bytes(b'another photo')
    header = _header(other,height=8,width=12)
    header.update(native_mode=True,source_width=12,source_height=8)
    gpu_raw.developed(cache,str(other),header,_payload(8,12,(.2,.3,.4)))
    assert cache.gpu_native_ready(other) and not cache.gpu_native_ready(photo)


def test_gpu_handoff_preserves_nanosecond_identity_and_rejects_same_size_changes(tmp_path):
    photo = tmp_path / "photo.ARW"
    photo.write_bytes(b"read-only fixture")
    stamp = 1792815693440161676
    os.utime(photo, ns=(stamp, stamp))
    stat = photo.stat()
    assert int(float(stat.st_mtime_ns)) != stat.st_mtime_ns
    header = _header(photo)
    # Model JSON.parse / JSON.stringify in the renderer: numeric identity
    # fields pass through IEEE-754 doubles, while strings remain exact.
    header["identity"] = json.loads(json.dumps(header["identity"]), parse_int=lambda value: int(float(value)))
    cache = LibraryPictureCache(tmp_path / "cache")
    payload = _payload(8, 12, (0.1, 0.2, 0.3))
    result = gpu_raw.developed(cache, str(photo), header, payload)
    assert result["renderer"] == "gpu"
    assert photo.read_bytes() == b"read-only fixture"
    # Still reject a same-size source whose timestamp changed by less than
    # the precision lost in the browser handoff.
    changed_stamp = stat.st_mtime_ns + 100
    os.utime(photo, ns=(stat.st_atime_ns, changed_stamp))
    assert photo.stat().st_mtime_ns != stat.st_mtime_ns
    with pytest.raises(ValueError, match="changed"):
        gpu_raw.developed(cache, str(photo), header, payload)


def _counted_hash(monkeypatch):
    from hdr_finisher import sessions
    calls = []
    real = sessions._sha256_file
    monkeypatch.setattr(sessions, "_sha256_file", lambda path: (calls.append(path), real(path))[1])
    return calls


def test_one_development_hashes_the_source_once_for_both_sizes(tmp_path, monkeypatch):
    photo = tmp_path / "photo.ARW"
    photo.write_bytes(b"read-only fixture")
    cache = LibraryPictureCache(tmp_path / "cache")
    calls = _counted_hash(monkeypatch)
    small = gpu_raw.developed(cache, str(photo), _header(photo), _payload(8, 12, (0.1, 0.2, 0.3)))
    large = gpu_raw.developed(cache, str(photo), {**_header(photo), "edge": 2560}, _payload(8, 12, (0.1, 0.2, 0.3)))
    assert small["key"] != large["key"]
    assert len(calls) == 1
    from hashlib import sha256
    from hdr_finisher.models import EditDocument
    document = EditDocument.model_validate(cache.default_document(photo))
    assert document.source.fingerprint_sha256 == sha256(photo.read_bytes()).hexdigest()


def test_a_changed_photo_never_reuses_the_shared_fingerprint(tmp_path, monkeypatch):
    photo = tmp_path / "photo.ARW"
    photo.write_bytes(b"first fixture")
    cache = LibraryPictureCache(tmp_path / "cache")
    calls = _counted_hash(monkeypatch)
    gpu_raw.developed(cache, str(photo), _header(photo), _payload(8, 12, (0.1, 0.2, 0.3)))
    photo.write_bytes(b"second fixture with other bytes")
    gpu_raw.developed(cache, str(photo), _header(photo), _payload(8, 12, (0.1, 0.2, 0.3)))
    assert len(calls) == 2
    from hashlib import sha256
    from hdr_finisher.models import EditDocument
    document = EditDocument.model_validate(cache.default_document(photo))
    assert document.source.fingerprint_sha256 == sha256(b"second fixture with other bytes").hexdigest()


def test_fingerprint_sharing_is_scoped_to_one_source_preparation(tmp_path, monkeypatch):
    photo = tmp_path / "photo.ARW"
    photo.write_bytes(b"read-only fixture")
    cache = LibraryPictureCache(tmp_path / "cache")
    calls = _counted_hash(monkeypatch)
    owner = "a" * 32
    gpu_raw.developed(cache, str(photo), {**_header(photo), "source_job": owner}, _payload(8, 12, (0.1, 0.2, 0.3)))
    gpu_raw.developed(cache, str(photo), {**_header(photo), "edge": 2560, "source_job": owner}, _payload(8, 12, (0.1, 0.2, 0.3)))
    assert len(calls) == 1
    gpu_raw.developed(cache, str(photo), {**_header(photo), "edge": 1280, "source_job": "b" * 32}, _payload(8, 12, (0.1, 0.2, 0.3)))
    assert len(calls) == 2


def test_shared_fingerprint_expires_and_separates_identities(tmp_path, monkeypatch):
    from hdr_finisher import library_source_jobs
    now = [0.0]
    monkeypatch.setattr(library_source_jobs, "monotonic", lambda: now[0])
    calls = []
    compute = lambda: (calls.append(1), "fingerprint")[1]
    photo = tmp_path / "photo.ARW"
    assert library_source_jobs.shared_fingerprint(None, photo, ["1", "2"], compute) == "fingerprint"
    assert library_source_jobs.shared_fingerprint(None, photo, ["1", "2"], compute) == "fingerprint"
    assert len(calls) == 1
    now[0] = library_source_jobs.FINGERPRINT_SHARE_SECONDS
    library_source_jobs.shared_fingerprint(None, photo, ["1", "2"], compute)
    assert len(calls) == 2
    library_source_jobs.shared_fingerprint(None, photo, ["1", "3"], compute)
    assert len(calls) == 3


def test_received_frame_fills_one_buffer_and_rejects_incomplete_stream():
    import asyncio
    payload = np.arange(24, dtype="<f4").tobytes()
    framed = gpu_raw.frame({"width": 4}, payload)
    class Request:
        headers = {"content-length": str(len(framed))}
        async def stream(self):
            for start in range(0, len(framed), 7):
                yield framed[start:start+7]
        async def body(self):
            pytest.fail("Receiving a known-size frame must not join a second body")
    header, body = asyncio.run(gpu_raw.receive_frame(Request()))
    assert header == {"width": 4} and bytes(body) == payload
    assert isinstance(body.obj, bytearray)
    request = Request(); request.headers = {"content-length": str(len(framed)+1)}
    with pytest.raises(ValueError, match="incomplete"):
        asyncio.run(gpu_raw.receive_frame(request))


def test_native_retention_refusal_never_reports_ready(tmp_path, monkeypatch):
    from hdr_finisher import app_memory
    cache = LibraryPictureCache(tmp_path/'cache')
    photo = tmp_path/'photo.ARW'; photo.write_bytes(b'original')
    monkeypatch.setattr(app_memory, 'snapshot', lambda **_: {'totalBytes': app_memory.TARGET})
    with pytest.raises(ValueError, match="memory"):
        cache.retain_gpu_native(photo, np.ones((4,6,3), dtype=np.float32), {}, {})
    assert not cache.gpu_native_ready(photo)


def test_native_chunk_owner_admits_before_allocation_and_survives_trim(tmp_path, monkeypatch):
    from hdr_finisher import app_memory
    monkeypatch.setattr(app_memory, '_caches', {})
    monkeypatch.setattr(app_memory, '_sample', (0,None))
    photo = tmp_path/'photo.ARW'; photo.write_bytes(b'original')
    cache = LibraryPictureCache(tmp_path/'cache')
    header = _header(photo,height=8,width=12)
    header.update(native_mode=True,edge=100000,source_width=12,source_height=8)
    framed = gpu_raw.frame(header, _payload(8,12,(.1,.2,.3)))
    with monkeypatch.context() as pressure:
        pressure.setattr(app_memory, 'snapshot', lambda **_: {'totalBytes': app_memory.TARGET})
        assert not cache.upload_native('one',0,len(framed),framed[:7])
        assert cache._native_upload is None
    assert cache.upload_native('one',0,len(framed),framed[:7])
    assert app_memory.cache_snapshot()['working']['bytes'] == len(framed)
    cache.trim_native(0)
    assert not cache.upload_native('other',0,len(framed),framed[:7])
    assert cache.upload_native('one',7,len(framed),framed[7:])
    body = cache.native_upload('one')
    h,payload = gpu_raw.unframe(body)
    gpu_raw.developed(cache,str(photo),h,payload)
    assert np.shares_memory(cache._native_source[1], np.frombuffer(payload,dtype='<f4'))
    cache.finish_native_upload('one')
    assert cache.gpu_native_ready(photo)
    assert app_memory.cache_snapshot()['working']['bytes'] == 8*12*12
    crop = cache.build_native(photo,.5,.5,6,4)
    assert crop['renderer'] == 'gpu'
    cache.trim_native(0)
    assert not cache.gpu_native_ready(photo)
    assert app_memory.cache_snapshot()['working']['bytes'] == 0
    assert cache.upload_native('cancel',0,len(framed),framed[:7])
    cache.finish_native_upload('cancel')
    with pytest.raises(ValueError,match='expired'):
        cache.native_upload('cancel')
    assert app_memory.cache_snapshot()['working']['bytes'] == 0


def test_native_upload_stops_reading_over_limit_stream_without_content_length(monkeypatch):
    import asyncio

    import httpx
    from hdr_finisher.library_pictures import LibraryPictureCache
    from hdr_finisher.main import app

    observed = []

    def upload(_cache, token, offset, total, chunk):
        observed.append((token, offset, total, bytes(chunk)))
        return True

    monkeypatch.setattr(LibraryPictureCache, 'upload_native', upload)

    async def check():
        sent = 0
        piece = bytes(1024 * 1024)

        async def oversized():
            nonlocal sent
            for _ in range(35):
                sent += 1
                yield piece

        async def small():
            yield b'12'
            yield b'34'

        token = 'a' * 32
        url = f'/api/library/native-upload/{token}?offset=0&total=4'
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://testserver') as client:
            rejected = await client.post(url, content=oversized())
            assert rejected.status_code == 400 and rejected.json() == {'detail': 'Detail upload piece too large'}
            assert sent == 33 and observed == []
            accepted = await client.post(url, content=small())
            assert accepted.status_code == 200 and accepted.json() == {'received': True}
            assert observed == [(token, 0, 4, b'1234')]

    asyncio.run(check())


def test_abandoned_native_upload_releases_owner_without_expiring_replacement(tmp_path, monkeypatch):
    from hdr_finisher import app_memory
    monkeypatch.setattr(app_memory, '_caches', {})
    monkeypatch.setattr(app_memory, '_sample', (0,None))
    cache = LibraryPictureCache(tmp_path/'cache')
    assert cache.upload_native('closed',0,16,b'ab')
    timer = cache._native_upload_timer
    timer.function(*timer.args)  # Renderer closed without its final DELETE.
    assert cache._native_upload is None
    assert app_memory.cache_snapshot()['working']['bytes'] == 0
    assert cache.upload_native('new',0,16,b'cd')
    timer.function(*timer.args)
    assert cache._native_upload[0] == 'new'
    cache.finish_native_upload('new')


def test_live_native_handoff_keeps_received_planes_without_interleaved_copy(tmp_path):
    photo = tmp_path/'photo.ARW'; photo.write_bytes(b'original')
    header = _header(photo,height=8,width=12)
    header.update(edge=100000,source_width=12,source_height=8)
    payload = _payload(8,12,(.1,.2,.3))
    class Scene:
        def build(self, path, edge, quality, decoded):
            assert np.shares_memory(decoded[0], np.frombuffer(payload,dtype='<f4'))
            np.testing.assert_allclose(decoded[0][0,0], [.1,.2,.3])
            return {'width':12,'height':8}
    assert gpu_raw.developed(Scene(),str(photo),header,payload)['width'] == 12


def test_reduced_raw_description_needs_no_pixel_upload(tmp_path):
    photo = tmp_path/'photo.ARW'; photo.write_bytes(b'original')
    header = _header(photo)
    class Description:
        def build(self, path, edge, quality, decoded):
            pixels, reference, meta = decoded
            assert pixels is None and reference is None
            assert meta['starting_look'] and meta['default_document']
            return {'described':True}
    assert gpu_raw.developed(Description(),str(photo),header,None) == {'described':True}


def test_half_float_handoff_stores_the_same_scene_as_float32(tmp_path):
    values = np.array([0.0, 1e-8, 0.1234567, 3.3, -0.25, 65504.0, -65504.0, -1e-8], dtype="<f4")
    planes = np.resize(values, 3 * 8 * 12).reshape(3, 8, 12).astype("<f4")
    stored = []
    for name, payload, header in (("full", planes.tobytes(), {}),
                                  ("half", planes.astype("<f2").tobytes(), {"sample_bytes": 2})):
        photo = tmp_path / f"{name}.ARW"
        photo.write_bytes(b"read-only fixture")
        cache = LibraryPictureCache(tmp_path / f"cache-{name}")
        result = gpu_raw.developed(cache, str(photo), {**_header(photo, flip=6), **header}, payload)
        with np.load(cache.open(result["key"]), allow_pickle=False) as scene:
            stored.append(scene["pixels"])
    assert stored[0].dtype == stored[1].dtype == np.float16
    np.testing.assert_array_equal(stored[0], stored[1])
    assert np.min(stored[0]) < 0
    photo = tmp_path / "bad.ARW"
    photo.write_bytes(b"read-only fixture")
    with pytest.raises(ValueError):
        gpu_raw.developed(LibraryPictureCache(tmp_path / "bad"), str(photo), {**_header(photo), "sample_bytes": 2},
                          np.full((3, 8, 12), np.nan, dtype="<f2").tobytes())


@pytest.mark.parametrize("value", [-70000., 70000., np.inf, -np.inf, np.nan])
def test_raw_scene_transport_rejects_overflow_instead_of_clipping(tmp_path, value):
    photo = tmp_path / "signed.ARW"
    photo.write_bytes(b"read-only fixture")
    with pytest.raises(ValueError):
        gpu_raw.developed(LibraryPictureCache(tmp_path / "cache"), str(photo), _header(photo),
                          _payload(8, 12, (value, .1, .2)))


@pytest.mark.parametrize("width,height", [(7952,5304),(9504,6336)])
def test_native_detail_uses_whole_app_room_before_allocating(tmp_path, monkeypatch, width, height):
    from types import SimpleNamespace
    from hdr_finisher import app_memory, library_pictures
    monkeypatch.setattr(app_memory, '_caches', {})
    monkeypatch.setattr(app_memory, 'TARGET', 3_400_000_000)
    used = [1_090_000_000]
    monkeypatch.setattr(app_memory, 'snapshot', lambda **_: {'totalBytes': used[0]})
    allocations = []
    class SparseBuffer:
        def __init__(self, size): self.size=size; allocations.append(size)
        def __len__(self): return self.size
        def __setitem__(self, key, value): pass
    monkeypatch.setattr(library_pictures, 'bytearray', SparseBuffer, raising=False)
    cache = LibraryPictureCache(tmp_path/'cache')
    photo = tmp_path/'photo.ARW'; photo.write_bytes(b'original')
    needed = width*height*24+65536
    try:
        assert cache.upload_native('detail',0,needed,b'header')
        assert allocations == [needed]
        assert app_memory.cache_snapshot()['working']['bytes'] == needed
        # Publication reuses the admitted upload; do not charge it twice.
        used[0] += needed
        cache.retain_gpu_native(photo,SimpleNamespace(nbytes=width*height*12),{'renderer':'gpu'}, {})
        cache.finish_native_upload('detail')
        assert cache.gpu_native_ready(photo)
        cache.trim_native(0)
        used[0] = 3_000_000_000
        assert not cache.upload_native('short',0,needed,b'header')
        assert cache._native_upload is None
        assert allocations == [needed]
        with pytest.raises(ValueError, match='memory'):
            cache.retain_gpu_native(photo,SimpleNamespace(nbytes=width*height*12),{}, {})
        assert not cache.gpu_native_ready(photo)
    finally:
        cache.finish_native_upload('detail')
        cache.trim_native(0)


def test_lens_grid_rows_match_grades_whole_picture_lensfun_call():
    """Library 100% must land where Grade/export's one Lensfun call lands.

    Lensfun drifts row positions in a whole-picture call (float32 steps);
    asking for one row at a time shifted GPU RAW detail ~0.1-0.2 px on 42 MP.
    """
    lensfunpy = pytest.importorskip("lensfunpy")
    from hdr_finisher import raw_import
    from hdr_finisher.models import RawImportSettings
    info = {"camera_maker": "SONY", "camera_model": "ILCE-7RM3", "lens_model": "E 35mm F2.8 F053",
            "focal_length_mm": 35.0, "aperture": 4.0}
    # Node rows/columns fall on whole pixels when (size - 1) is a multiple of 16.
    width, height = 1201, 1601
    lens = gpu_raw._lens_settings(info, RawImportSettings().lens)
    profile = raw_import._resolve_lens_profile(raw_import._lens_database(), lens, camera_maker="SONY",
        camera_model="ILCE-7RM3", lens_maker=None, lens_name="E 35mm F2.8 F053")
    if profile is None:
        pytest.skip("Lensfun profile unavailable")
    result = gpu_raw._lens_grid(info, width, height, 1, RawImportSettings().lens)
    assert result is not None
    meta, data = result
    gw, gh = meta["coordinate_width"], meta["coordinate_height"]
    assert (gw, gh) == (76, 101)
    start = meta["gain_width"] * meta["gain_height"]
    grid = data[start:start + gw * gh * 6].reshape(gh, gw, 3, 2)
    camera, lensfun_lens, _ = profile
    modifier = lensfunpy.Modifier(lensfun_lens, float(camera.crop_factor or 1.0), width, height)
    flags = lensfunpy.ModifyFlags
    modifier.initialize(35.0, 4.0, 1000.0, scale=0.0, pixel_format=np.float32,
                        flags=flags.SCALE | flags.DISTORTION | flags.TCA | flags.VIGNETTING)
    whole = np.asarray(modifier.apply_subpixel_geometry_distortion())[::16, ::16]
    assert np.abs(grid - whole).max() < 0.005


def test_developed_frame_checks_ownership_and_stops_at_pixel_envelope(monkeypatch):
    import asyncio

    header = {"width": 2, "height": 1, "edge": 640}
    payload = b"p" * 24
    prefix = gpu_raw.frame(header)
    sized_allocations = []
    reads = []
    ownership = []

    def allocate(*args):
        if args:
            sized_allocations.append(args[0])
        return bytearray(*args)

    monkeypatch.setattr(gpu_raw, "bytearray", allocate, raising=False)

    class Stream:
        def __init__(self, length, *chunks):
            self.headers = {} if length is None else {"content-length": str(length)}
            self.chunks = chunks

        async def stream(self):
            for i, chunk in enumerate(self.chunks):
                reads.append(i)
                yield chunk

    def owned(received):
        ownership.append(received)
        return gpu_raw.developed_payload_limit(received, (2, 1), rgb=False)

    def not_owned(received):
        raise ValueError("source not owned")

    with pytest.raises(ValueError, match="source not owned"):
        asyncio.run(gpu_raw.receive_developed_frame(Stream(len(prefix) + len(payload), prefix, payload), not_owned))
    assert not sized_allocations
    assert reads == [0]

    reads.clear()
    with pytest.raises(ValueError, match="bounded"):
        asyncio.run(gpu_raw.receive_developed_frame(Stream(len(prefix) + len(payload) + 1, prefix, payload), owned))
    assert ownership == [header]
    assert not sized_allocations
    assert reads == [0]

    reads.clear()
    with pytest.raises(ValueError, match="bounded"):
        asyncio.run(gpu_raw.receive_developed_frame(Stream(None, prefix, payload, b"x", b"unread"), owned))
    assert reads == [0, 1, 2]
    assert not sized_allocations

    for length in (None, len(prefix) + len(payload)):
        actual_header, actual_pixels = asyncio.run(gpu_raw.receive_developed_frame(
            Stream(length, prefix[:2], prefix[2:7], prefix[7:] + payload[:3], payload[3:]), owned))
        assert actual_header == header
        assert bytes(actual_pixels) == payload
    assert sized_allocations == [24]


def test_raw_developed_uses_validated_source_shape(tmp_path, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from hdr_finisher.library_api import create_library_router
    from hdr_finisher.media_browser import MediaBrowserStore

    photo = tmp_path / "small.ARW"
    photo.write_bytes(b"fake RAW")
    identity = gpu_raw._identity(photo)
    seen = []

    def source_shape(path, supplied_identity):
        assert path == photo and supplied_identity == identity
        return 2, 1

    def developed(_cache, path, _header, payload):
        seen.append((path, bytes(payload)))
        return {}

    monkeypatch.setattr(gpu_raw, "sensor_upload_shape", source_shape)
    monkeypatch.setattr(gpu_raw, "developed", developed)
    app = FastAPI()
    app.include_router(create_library_router(object(), MediaBrowserStore(tmp_path / "profile")))
    header = {"path": str(photo), "identity": identity, "width": 2, "height": 1, "edge": 640}
    pixels = bytes(24)
    with TestClient(app) as client:
        denied = client.post("/api/library/raw-developed", content=gpu_raw.frame({**header, "width": 3}, pixels))
        assert denied.status_code == 409 and seen == []
        accepted = client.post("/api/library/raw-developed", content=gpu_raw.frame(header, pixels))
        assert accepted.status_code == 200 and seen == [(str(photo), pixels)]
