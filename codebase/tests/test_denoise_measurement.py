"""Measurements belong to source pixels, survive restart, and reject stale work."""
import json
import struct
from types import SimpleNamespace
import numpy as np
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from hdr_finisher import denoise_measurement as dm
from hdr_finisher.library_cache import LibraryCache
from hdr_finisher.models import AdjustmentState
from hdr_finisher.render_cache import SessionRenderCache

MODEL={"algorithm_version":"adaptive-atrous-v1","a":.001,"b":.00001,"c":0.,"band_sigmas":[[1.,.5,.25,.125,.0625]]*3}

@pytest.fixture
def context(tmp_path,monkeypatch):
    image=np.random.default_rng(7).uniform(.01,.8,(64,96,3)).astype(np.float32)
    frame=SimpleNamespace(session_id="test-photo",image=image,sdr_reference_image=None,
        adjustments=AdjustmentState(),edit_revision=0,render_cache=SessionRenderCache(image,None))
    dm._models.clear()
    monkeypatch.setattr(dm,"_cache",lambda:LibraryCache(tmp_path))
    app=FastAPI();app.include_router(dm.create_router(SimpleNamespace(get=lambda _:frame, current=lambda:frame)))
    with TestClient(app) as client:
        yield client,frame
    dm._models.clear()


def source(client,lane="hdr",edge=640):
    url=f"/api/session/test-photo/denoise-measurement/{lane}?long_edge={edge}"
    response=client.get(url+"&source=true");assert response.status_code==200
    length=struct.unpack("<I",response.content[:4])[0]
    return url,json.loads(response.content[4:4+length]),response.content[4+length:]


def save(client,url,description,**extra):
    return client.post(url,json={"key":description["key"],"version":dm.VERSION,"model":MODEL,
        "width":description["source_width"],"height":description["source_height"],
        "measured_pixels":description["width"]*description["height"]*len(description["windows"]),
        "duration_ms":12,**extra})


def test_measurement_reads_original_pixels_and_survives_restart(context):
    client,frame=context
    url,description,body=source(client)
    assert description["calibration"] == dm.CALIBRATION_RULES
    np.testing.assert_array_equal(np.frombuffer(body,dtype="<f4").reshape(64,96,4)[...,:3],frame.image)
    assert save(client,url,description).status_code==200
    dm._models.clear()  # model is now read from the managed disk cache
    assert client.get(url).json()==MODEL


def test_old_measurement_revision_cannot_be_reused_or_published(context, monkeypatch):
    client, _ = context
    url, description, _ = source(client)
    assert save(client, url, description).status_code == 200
    monkeypatch.setattr(dm, "VERSION", "another-measurement-revision")
    assert client.get(url).status_code == 204
    assert save(client, url, description).status_code == 409


def test_finishing_grade_and_native_geometry_reuse(context):
    client,frame=context
    url,description,_=source(client)
    save(client,url,description)
    frame.adjustments.hdr.exposure=2
    frame.adjustments.shared.geometry.rotation=90
    frame.edit_revision+=1
    assert client.get(url).json()==MODEL
    assert client.get(url.replace("/hdr?","/sdr?")).json()==MODEL


def test_authored_sdr_is_separate_only_when_used(context):
    client,frame=context
    url,description,_=source(client)
    save(client,url,description)
    frame.sdr_reference_image=frame.image*.5
    frame.render_cache.sdr_reference_image=frame.sdr_reference_image
    assert client.get(url.replace("/hdr?","/sdr?")).status_code==204
    frame.adjustments.sdr.use_authored_base=False
    assert client.get(url.replace("/hdr?","/sdr?")).json()==MODEL


@pytest.mark.parametrize("clean_color", [False, True])
def test_grain_preparation_is_shared_only_for_the_same_source_and_controls(context, clean_color):
    client, frame = context
    controls = {"method": "clean_grain", "clean_splotches": clean_color, "clean_fringes": clean_color, "color_splotches": .55, "grain_evenness": 0}
    base = "/api/session/test-photo/denoise-grain/"
    region = "?x=0&y=0&width=32&height=32&frame_width=96&frame_height=64"

    def prepare(lane, controls):
        response = client.post(base + lane + "?long_edge=640&refresh=1", json=controls)
        assert response.status_code == 200, response.text
        token = response.json()["token"]
        assert token
        return token

    try:
        hdr = prepare("hdr", controls)
        sdr = prepare("sdr", {**controls, "color_splotches": .15, "grain_evenness": 1})
        assert sdr == hdr
        native_warm = client.get(base + f"hdr/{hdr}" + region + "&warm_only=true")
        assert native_warm.status_code == 204
        assert native_warm.content == b""
        reduced_warm = client.get(base + f"hdr/{hdr}" + region.replace("frame_width=96", "frame_width=48")
                                  + "&warm_only=true")
        assert reduced_warm.status_code == 400
        scene = client.get(base + f"hdr/{hdr}" + region)
        shared = client.get(base + f"sdr/{sdr}" + region)
        assert scene.status_code == shared.status_code == 200
        assert scene.content == shared.content

        separate = prepare("sdr", {**controls, "clean_splotches": not clean_color, "clean_fringes": not clean_color})
        assert separate != hdr
        assert client.get(base + f"hdr/{hdr}" + region).content == scene.content
        assert client.get(base + f"sdr/{sdr}" + region).status_code == 409
        frame.sdr_reference_image = frame.image * .5
        frame.render_cache.sdr_reference_image = frame.sdr_reference_image
        assert client.get(base + f"sdr/{separate}" + region).status_code == 409
        authored = prepare("sdr", controls)
        assert authored != separate
        assert client.get(base + f"sdr/{authored}" + region).status_code == 200
        assert client.get(base + f"hdr/{authored}" + region).status_code == 409
        assert client.get(base + f"hdr/{hdr}" + region).content == scene.content
    finally:
        frame.render_cache.discard_grain_preparation()


def test_size_and_measured_geometry_keep_separate_results(context):
    client,frame=context
    frame.image=np.tile(frame.image,(8,8,1));frame.render_cache=SessionRenderCache(frame.image,None)
    url,description,_=source(client,edge=256)
    save(client,url,description)
    assert client.get(url.replace("256","512")).status_code==204
    frame.adjustments.shared.geometry.rotation=90
    assert client.get(url).status_code==204


def test_stale_and_invalid_publications_are_rejected(context):
    client,frame=context
    url,description,_=source(client)
    frame.edit_revision=1
    assert save(client,url+"&edit_revision=0",description).status_code==409
    assert save(client,url,description,model={**MODEL,"band_sigmas":[[1]]}).status_code==400
    frame.render_cache.replace_source(frame.image+.1,None)
    assert save(client,url,description).status_code==409


def test_large_source_uses_bounded_original_windows(context):
    client,frame=context
    frame.image=np.tile(frame.image,(24,24,1));frame.render_cache=SessionRenderCache(frame.image,None)
    url,description,body=source(client,edge=4096)
    assert len(description["windows"])==16
    assert len(body)==1024*1024*16
    pixels=np.frombuffer(body,dtype="<f4").reshape(16,256,256,4)
    np.testing.assert_array_equal(pixels[0,...,:3],frame.image[:256,:256])


def test_proof_uses_owner_identity_and_separates_resampled_pixels(context):
    _, frame = context
    proof = SimpleNamespace(delivery_owner=frame, image=frame.image)
    assert dm.source_identity(proof) == dm.source_identity(frame)
    proof.image = frame.image[::2, ::2].copy()
    assert dm.source_identity(proof) != dm.source_identity(frame)
    first = dm.source_identity(proof)
    frame.render_cache._source_epoch += 1
    assert dm.source_identity(proof) != first


def test_cpu_delivery_reuses_persisted_measurement(context, monkeypatch):
    client, frame = context
    expected = dm.cpu_delivery_model(frame).as_dict()
    dm._models.clear()
    from hdr_finisher import denoise_adaptive
    def unexpected(*args, **kwargs):
        raise AssertionError("Stored measurement was measured again")
    monkeypatch.setattr(denoise_adaptive, "estimate_adaptive_model", unexpected)
    assert dm.cpu_delivery_model(frame).as_dict() == expected
    assert client.get("/api/session/delivery-test/denoise-measurement/hdr?long_edge=640").status_code == 204

    url, description, _ = source(client)
    assert save(client, url, description).json() == MODEL
    dm._models.clear()
    assert dm.cpu_delivery_model(frame).as_dict() == expected
    assert client.get(url.replace("test-photo", "delivery-test")).json() == MODEL
    # A generic WebGPU publication cannot replace the native Clean Grain
    # estimate. Grade, GPU delivery and CPU delivery reuse the same sample.
    for session in ("test-photo", "delivery-test"):
        assert client.get(url.replace("test-photo", session) + "&clean_grain=true").json() == expected
    assert client.get(url + "&clean_grain=true&edit_revision=42").status_code == 409


def test_gpu_delivery_ignores_grade_cpu_fallback(context):
    client, _ = context
    url, description, _ = source(client)
    fallback = {**MODEL, "a": .003}
    assert save(client, url, description, model=fallback, route="CPU fallback").json() == fallback
    dm._models.clear()
    assert client.get(url).json() == fallback
    delivery_url = url.replace("test-photo", "delivery-test")
    assert client.get(delivery_url).status_code == 204
    assert save(client, delivery_url, description).json() == MODEL
    assert save(client, url, description, model=fallback, route="CPU fallback").json() == fallback
    dm._models.clear()
    assert client.get(delivery_url).json() == MODEL
    assert client.get(url).json() == MODEL


def test_tca_floor_changes_both_native_estimates(context, monkeypatch):
    from hdr_finisher import denoise_adaptive as da

    client, frame = context
    url, old, _ = source(client)
    assert save(client, url, old).json() == MODEL
    frame.metadata = {"lens_correction": {"pre_tca_noise_model": {**MODEL, "a": .003, "b": .00005}}}
    dm._models.clear()
    assert client.get(url).status_code == 204
    assert save(client, url, old).status_code == 409
    _, current, _ = source(client)
    assert current["key"] != old["key"]
    measured = da.AdaptiveNoiseModel.from_dict(MODEL)
    floor = dm.lens_noise_floor(frame.metadata)
    expected = da.apply_pre_tca_noise_floor(measured, floor).as_dict()
    assert expected != MODEL
    assert save(client, url, current).json() == expected
    dm._models.clear()
    assert client.get(url).json() == expected
    other_model = da.AdaptiveNoiseModel.from_dict({**MODEL, "band_sigmas": [[2., 1., .5, .25, .125]] * 3})
    monkeypatch.setattr(da, "estimate_adaptive_model", lambda pixels: other_model)
    assert dm.cpu_delivery_model(frame).as_dict() == da.apply_pre_tca_noise_floor(other_model, floor).as_dict()
    assert client.get(url).json() == expected

    frame.sdr_reference_image = frame.image*.5
    frame.render_cache.sdr_reference_image = frame.sdr_reference_image
    sdr_url, display, _ = source(client, lane="sdr")
    assert save(client, sdr_url, display).json() == MODEL
    assert dm.cpu_delivery_model(frame, authored_image=frame.sdr_reference_image).as_dict() == other_model.as_dict()


def test_clean_grain_cpu_preparation_floors_its_measurement(context, monkeypatch):
    from hdr_finisher import denoise_adaptive as da, denoise_grain

    client, frame = context
    frame.metadata = {"lens_correction": {"pre_tca_noise_model": {**MODEL, "a": .003, "b": .00005}}}
    measured = da.AdaptiveNoiseModel.from_dict(MODEL)
    expected = da.apply_pre_tca_noise_floor(measured, dm.lens_noise_floor(frame.metadata))
    monkeypatch.setattr(da, "estimate_adaptive_model", lambda *args: measured)
    received = []

    def fit(height, width, read, model, controls, current):
        received.append(model)
        return ((1., 0.), (1., 0.))

    monkeypatch.setattr(denoise_grain, "fit_grain", fit)
    result = client.post("/api/session/test-photo/denoise-grain/hdr?long_edge=640",
                         json={"method":"clean_grain", "clean_splotches":False, "clean_fringes":False})
    assert result.status_code == 200
    assert received == [expected]
    changed = client.post("/api/session/test-photo/denoise-grain/hdr?long_edge=640",
                          json={"method":"clean_grain", "amount":.85, "fine_noise":.1,
                                "clean_splotches":False, "clean_fringes":False})
    assert changed.status_code == 200 and changed.json()["token"] != result.json()["token"]
    assert received == [expected], "new tiles reuse the same Evenness fit"


def test_library_native_reads_same_pixels_without_grade_frame_setup(context, monkeypatch):
    client, frame = context
    from hdr_finisher import library_live
    meta = {"adjustments": frame.adjustments.model_dump(mode="json"), "scene_width":96,
        "scene_height":64,"source_key":"stored-scene","has_reference":False}
    monkeypatch.setattr(library_live,"metadata",lambda _:meta)
    monkeypatch.setattr(library_live,"native_denoise_pixels",lambda _:frame.image.astype(np.float16))
    def unexpected(_):
        raise AssertionError("Noise measurement built an unrelated grade/peak frame")
    monkeypatch.setattr(library_live,"session",unexpected)
    response=client.get("/api/session/live-test/denoise-measurement/hdr?long_edge=640&source=true")
    assert response.status_code==200
    length=struct.unpack("<I",response.content[:4])[0]
    pixels=np.frombuffer(response.content[4+length:],dtype="<f4").reshape(64,96,4)
    np.testing.assert_array_equal(pixels[...,:3],frame.image.astype(np.float16).astype(np.float32))


def test_library_thumbnail_keeps_grain_until_the_draw_releases_it(context, monkeypatch, tmp_path):
    from hdr_finisher import library_live

    client, frame = context
    live = library_live.LivePictures(tmp_path, None)
    meta = {"key": "live-grain-test", "edge": 640, "path": "test-photo", "source_key": "stored",
            "adjustments": frame.adjustments.model_dump(mode="json"), "scene_width": 96, "scene_height": 64}

    def build(_):
        return SimpleFrame(session_id=meta["key"], image=frame.image, sdr_reference_image=None,
                           adjustments=frame.adjustments, render_cache=SessionRenderCache(frame.image, None))

    class SimpleFrame(SimpleNamespace):
        pass

    monkeypatch.setattr(live, "_frame", build)
    monkeypatch.setitem(library_live._registry, meta["key"], (live, meta))
    url = f"/api/session/{meta['key']}/denoise-grain/hdr"
    prepared = client.post(url + "?long_edge=640", json={"method": "clean_grain", "grain_evenness": 0})
    assert prepared.status_code == 200
    region = url + "/" + prepared.json()["token"]
    query = "?x=0&y=0&width=8&height=8&frame_width=96&frame_height=64"
    response = client.get(region + query)
    assert response.status_code == 200
    assert len(response.content) == 8 * 8 * 16
    assert client.delete(region).status_code == 204
    assert client.get(region + query).status_code == 409


@pytest.mark.parametrize("change", ["same", "sdr_first", "controls", "model", "authored", "released", "unfinished"])
def test_library_screen_grain_handoff(context, monkeypatch, tmp_path, change):
    from hdr_finisher import library_live

    client, frame = context
    live = library_live.LivePictures(tmp_path, None)
    reference = frame.image * .5 if change == "authored" else None
    frame.adjustments.sdr.use_authored_base = reference is not None
    meta = dict(key="live-pair", edge=2560, path="photo", source_key="stored",
                adjustments=frame.adjustments.model_dump(mode="json"), scene_width=96, scene_height=64,
                has_reference=reference is not None)

    class Screen(SimpleNamespace):
        pass

    monkeypatch.setattr(live, "_frame", lambda _: Screen(
        session_id=meta["key"], image=frame.image, sdr_reference_image=reference,
        adjustments=frame.adjustments, render_cache=SessionRenderCache(frame.image, reference)))
    monkeypatch.setitem(library_live._registry, meta["key"], (live, meta))
    base = "/api/session/live-pair/denoise-grain/"
    region = "?x=0&y=0&width=96&height=64&frame_width=96&frame_height=64"
    controls = {"method": "clean_grain", "grain_evenness": 0}
    first, second = ("sdr", "hdr") if change == "sdr_first" else ("hdr", "sdr")

    def prepare(lane, previous=None):
        response = client.post(base + lane + "?long_edge=2560", json=controls,
                               headers={"X-HDR-Screen-Grain": previous} if previous else {})
        assert response.status_code == 200, response.text
        return response.json()["token"]

    for kind in dm.PreviewKind:
        key = dm._context(None, meta["key"], kind, 2560, None, None)[0]
        dm._remember(key, {"model": MODEL})
    token = prepare(first)
    previous = base + first + "/" + token
    if change != "unfinished":
        original = client.get(previous + region)
        assert original.status_code == 200
    if change == "released":
        assert client.delete(previous).status_code == 204
    if change == "controls":
        controls["amount"] = .1
    if change == "model":
        dm._remember(key, {"model": {**MODEL, "a": .002}})
    next_token = prepare(second, token)
    current = base + second + "/" + next_token
    try:
        assert (next_token == token) == (change in ("same", "sdr_first"))
        assert client.get(previous + region).status_code == 409
        assert client.delete(previous).status_code == 204
        result = client.get(current + region)
        assert result.status_code == 200
        if change in ("same", "sdr_first", "released"):
            assert result.content == original.content
    finally:
        assert client.delete(current).status_code == 204
    assert client.get(current + region).status_code == 409


def test_replaced_grain_fit_never_starts_tile_work(context, monkeypatch):
    from hdr_finisher import denoise_grain

    client, frame = context

    def replace_during_fit(*args):
        frame.render_cache._source_epoch += 1
        return None

    def unexpected_tiles(*args, **kwargs):
        pytest.fail("An obsolete fit reached tile work")

    monkeypatch.setattr(denoise_grain, "fit_grain", replace_during_fit)
    monkeypatch.setattr(denoise_grain, "GrainPreparation", unexpected_tiles)
    response = client.post("/api/session/test-photo/denoise-grain/hdr?long_edge=640",
                           json={"method": "clean_grain", "clean_splotches": False, "clean_fringes": False, "grain_evenness": 1})
    assert response.status_code == 409

def test_native_exr_measurement_preserves_source_precision_and_window(context, tmp_path, monkeypatch):
    import Imath
    import OpenEXR

    from hdr_finisher import library_live
    from hdr_finisher.loader import load_image

    client, frame = context
    width, height = 96, 64
    path = tmp_path / "signed-layer.exr"
    names = ("Combined.R", "Combined.G", "Combined.B")
    header = OpenEXR.Header(width, height)
    header["channels"] = {name: Imath.Channel(Imath.PixelType(Imath.PixelType.FLOAT)) for name in names}
    header["dataWindow"] = Imath.Box2i(Imath.V2i(-10, 3), Imath.V2i(width - 11, height + 2))
    header["colorInteropID"] = b"lin_rec2020_scene"
    samples = np.random.default_rng(19).uniform(-.5, 2., (height, width, 3)).astype(np.float32)
    output = OpenEXR.OutputFile(str(path), header)
    try:
        output.writePixels({name: samples[..., channel].tobytes() for channel, name in enumerate(names)})
    finally:
        output.close()

    edge = 640
    document = {"hdr_reference_white_nits": 100,
                "interpretation_override": {"linear_reference": "diffuse_white_1_0"}}
    quality = library_live.quality(document)
    meta = {"key": library_live.picture_key(path, edge, quality), "edge": edge,
            "path": str(path), "quality": quality, "width": width, "height": height,
            "source_width": width, "source_height": height, "has_reference": False,
            "adjustments": frame.adjustments.model_dump(mode="json")}
    live = library_live.LivePictures(tmp_path, None)
    scene = live.describe(path, meta, document=document)
    identity = scene["key"]
    url = f"/api/session/{identity}/denoise-measurement/hdr?long_edge=640"
    expected, *_ = load_image(path, overrides=document["interpretation_override"],
                              hdr_reference_white_nits=100, analyze_hdr=False)

    # Old cached noise evidence from the half-float scene must not be reused.
    precision_meta = library_live.metadata(identity)
    with monkeypatch.context() as old:
        old.setattr(library_live, "metadata", lambda _: {
            k: v for k, v in precision_meta.items() if k != "native_exr_interpretation"})
        key = client.get(url).headers["X-Denoise-Measurement-Key"]
        assert save(client, url, {"key": key, "source_width": width, "source_height": height,
                                 "width": width, "height": height, "windows": [{}]}).status_code == 200
    assert client.get(url).status_code == 204
    response = client.get(url + "&source=true")
    assert response.status_code == 200, response.text[:300] if response.status_code != 200 else ""
    length = struct.unpack("<I", response.content[:4])[0]
    pixels = np.frombuffer(response.content[4 + length:], dtype="<f4").reshape(height, width, 4)[..., :3]
    np.testing.assert_array_equal(pixels, expected)
    assert not np.array_equal(pixels, expected.astype(np.float16).astype(np.float32))

    h, w, read = library_live.native_exr_denoise_windows(precision_meta)
    assert (h, w) == (height, width)
    np.testing.assert_array_equal(read(11, 13, 42, 37), expected[11:42, 13:37])


def test_reduced_tiff_measures_float32_and_does_not_cache_half_fallback(context, tmp_path, monkeypatch):
    import tifffile
    from hdr_finisher import library_live, library_scheduler, loader
    from hdr_finisher.library_reduced import SAMPLE_EDGE

    client, frame = context
    path = tmp_path / "override.tif"
    samples = np.random.default_rng(19).integers(4000, 16000, (64, 96, 3), dtype=np.uint16)
    tifffile.imwrite(path, samples, photometric="rgb", extratags=[(274, "H", 1, 6, False)])
    edge = 640
    document = {"interpretation_override": {"color_space": "sRGB", "transfer_function": "BT.709"}}
    expected, *_ = loader.load_image(path, overrides=document["interpretation_override"],
                                     library_edge=SAMPLE_EDGE, analyze_hdr=False)
    height, width = expected.shape[:2]
    quality = library_live.quality(document)
    meta = {"key": library_live.picture_key(path, edge, quality), "edge": edge,
            "path": str(path), "quality": quality, "width": width, "height": height,
            "source_width": width, "source_height": height, "has_reference": False,
            "adjustments": frame.adjustments.model_dump(mode="json")}
    scene = library_live.LivePictures(tmp_path, None).describe(path, meta, document=document)
    url = f"/api/session/{scene['key']}/denoise-measurement/hdr?long_edge={edge}"
    half = expected.astype(np.float16)
    scheduler = library_scheduler.Scheduler()
    monkeypatch.setattr(library_scheduler, "scheduler", scheduler)
    monkeypatch.setattr(library_live, "native_denoise_pixels", lambda _: half)

    scheduler.update(total=scheduler.ceiling)
    with monkeypatch.context() as refused:
        def forbidden_decode(*args, **kwargs):
            pytest.fail("A refused source grant must not decode the TIFF")

        refused.setattr(loader, "load_image", forbidden_decode)
        response = client.get(url + "&source=true")
        assert response.status_code == 200
        assert response.json()["algorithm_version"] == MODEL["algorithm_version"]
    assert scheduler.jobs == {}
    assert client.get(url).status_code == 204, "Do not cache the fallback under the float32 key"

    scheduler.update()
    response = client.get(url + "&source=true")
    assert response.status_code == 200
    length = struct.unpack("<I", response.content[:4])[0]
    pixels = np.frombuffer(response.content[4 + length:], dtype="<f4").reshape(height, width, 4)[..., :3]
    np.testing.assert_array_equal(pixels, expected)
    assert not np.array_equal(pixels, half)
    assert scheduler.jobs == {}


@pytest.mark.parametrize("replace_during_decode", [False, True])
def test_high_iso_refuses_a_same_size_raw_replacement(context, tmp_path, monkeypatch, replace_during_decode):
    from hdr_finisher import denoise_high_iso
    from hdr_finisher.models import RawImportSettings
    from hdr_finisher.raw_pixel_cleanup import source_stamp

    client, frame = context
    path = tmp_path / "photo.ARW"
    path.write_bytes(b"original")
    frame.source_path = path
    frame.source_decode = SimpleNamespace(stat_key=source_stamp(path))
    frame.metadata = {"raw_development": {"signed_sensor_samples": True}}
    frame.raw_import_settings = RawImportSettings()
    frame.repairs = []
    replacement = tmp_path / "replacement.ARW"
    replacement.write_bytes(b"replaced")
    reads = []

    def prepare(source, *_args, **_kwargs):
        reads.append(source)
        replacement.replace(path)
        return SimpleNamespace(frame=(48, 32), flip=0, calibration={}, rows=None,
                               decode_ms=0, row_fit_ms=0, model_fit_ms=0)

    monkeypatch.setattr(denoise_high_iso, "HighIsoBayerSource", prepare)
    if not replace_during_decode:
        replacement.replace(path)
    route = "/api/session/test-photo/denoise-high-iso"
    response = client.get(route)
    assert response.status_code == 422, response.text
    assert "source photo has changed" in response.json()["detail"]
    assert reads == ([path] if replace_during_decode else [])
    assert client.get(route + "/lens").status_code == 422


@pytest.mark.parametrize("sony, transformed", [(False, False), (True, False), (True, True)])
def test_high_iso_streams_bayer_before_the_scene_fit(context, tmp_path, monkeypatch, sony, transformed):
    from threading import Event
    from hdr_finisher import denoise_high_iso
    from hdr_finisher.models import RawImportSettings
    from hdr_finisher.raw_pixel_cleanup import source_stamp

    client, frame = context
    path = tmp_path / "photo.ARW"
    path.write_bytes(b"original")
    frame.source_path = path
    frame.source_decode = SimpleNamespace(stat_key=source_stamp(path))
    frame.metadata = {"raw_development": {"signed_sensor_samples": True}}
    frame.raw_import_settings = RawImportSettings()
    frame.repairs = []
    if transformed:
        frame.adjustments.shared.geometry.perspective_horizontal = 15
        frame.adjustments.shared.geometry.crop.width = .72
    upload_started, upload_done, row_fit_started, row_fit_done = (Event() for _ in range(4))
    bayer = np.arange(32 * 48 * 4, dtype="<f4").tobytes()
    offsets = np.arange(32 * 4, dtype="<f4").reshape(32, 4)
    model = {"variance": [.001, .00001, 0.], "bandSigma": .6}

    class FakeSource:
        frame = (48, 32)
        flip = 0
        sensor_calibration = {"noiseA": [.1, .2, .3, .4]}
        has_rows = sony
        decode_ms, row_fit_ms, model_fit_ms = 1., 2., 3.

        def __init__(self, *_args, **kwargs):
            assert kwargs["defer_rows"]

        def packed_bands(self):
            upload_started.set()
            if sony:
                assert row_fit_started.wait(5)
            yield bayer[:192]
            yield bayer[192:]
            upload_done.set()

        def finish_rows(self, cancelled):
            row_fit_started.set()
            assert upload_started.wait(5) and not cancelled()
            row_fit_done.set()
            return offsets

        def fit_scene(self, cancelled):
            assert upload_done.is_set() and row_fit_done.is_set() == sony and not cancelled()
            return model

    monkeypatch.setattr(denoise_high_iso, "HighIsoBayerSource", FakeSource)
    response = client.get("/api/session/test-photo/denoise-high-iso")
    assert response.status_code == 200, response.text
    body = response.content
    header_end = 4 + struct.unpack_from("<I", body)[0]
    header = json.loads(body[4:header_end])
    assert (header["width"], header["height"]) == (96, 64)
    assert header["calibration"] == FakeSource.sensor_calibration and header["hasRows"] == sony
    pos = header_end + len(bayer)
    assert body[header_end:pos] == bayer
    if sony:
        assert body[pos:pos+offsets.nbytes] == offsets.tobytes()
        pos += offsets.nbytes
        assert struct.unpack_from("<d", body, pos)[0] == FakeSource.row_fit_ms
        pos += 8
    assert pos + 4 + struct.unpack_from("<I", body, pos)[0] == len(body)
    assert json.loads(body[pos+4:]) == {"model": model, "modelMs": FakeSource.model_fit_ms}
