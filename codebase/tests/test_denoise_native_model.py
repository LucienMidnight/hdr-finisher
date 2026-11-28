"""At full size the Denoise noise model is the source's own: one measurement per
source, the one export makes, whatever the geometry."""

from __future__ import annotations

from types import SimpleNamespace

import numpy as np
import pytest

from hdr_finisher import denoise_adaptive as da
from hdr_finisher.models import AdjustmentState, GeometryAdjustments, PreviewKind
from hdr_finisher.render_cache import SessionRenderCache


def _noisy_source(height: int, width: int) -> np.ndarray:
    rng = np.random.default_rng(20261004)
    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
    base = 0.02 + 0.3 * xx / width + 0.1 * yy / height
    clean = np.stack([base, base * 0.9, base * 0.8], axis=-1).astype(np.float32)
    sigma = np.sqrt(4e-4 * clean + 1e-5)
    return (clean + rng.standard_normal(clean.shape).astype(np.float32) * sigma).astype(np.float32)


GEOMETRIES = [
    GeometryAdjustments(),
    GeometryAdjustments(straighten_angle=2.0),
    GeometryAdjustments(rotation=90, crop={"x": 0.1, "y": 0.1, "width": 0.5, "height": 0.6}),
    GeometryAdjustments(perspective_horizontal=20.0, perspective_rotate=1.0),
]


def test_threaded_estimation_keeps_exact_serial_model_and_window_samples(monkeypatch):
    da._tail_reference()
    image = _noisy_source(600, 900)
    monkeypatch.setattr(da, 'ESTIMATION_MAX_TILES', 4)
    monkeypatch.setenv('HDR_CPU_THREADS', '1')
    serial = da.estimate_adaptive_model(image).as_dict()
    monkeypatch.setenv('HDR_CPU_THREADS', '4')
    assert da.estimate_adaptive_model(image).as_dict() == serial
    assert da.estimate_adaptive_model_from_windows(600, 900, lambda y0,x0,y1,x1: image[y0:y1,x0:x1]).as_dict() == serial


@pytest.mark.parametrize("geometry", GEOMETRIES)
def test_full_size_model_source_ignores_geometry(geometry: GeometryAdjustments) -> None:
    image = _noisy_source(600, 900)
    cache = SessionRenderCache(image, None)
    adjustments = AdjustmentState()
    adjustments.shared.geometry = geometry

    for edge in (900, 4096):
        source, epoch = cache.native_denoise_source(PreviewKind.HDR, edge, adjustments)
        assert source is image
        assert epoch == cache._source_epoch
    # The SDR lane grades the same source unless it has a base of its own.
    assert cache.native_denoise_source(PreviewKind.SDR, 900, adjustments)[0] is image


def test_smaller_levels_and_other_bases_keep_their_own_model() -> None:
    image = _noisy_source(600, 900)
    adjustments = AdjustmentState()

    cache = SessionRenderCache(image, None)
    assert cache.native_denoise_source(PreviewKind.HDR, 899, adjustments) is None
    assert cache.native_denoise_source(PreviewKind.HDR, 256, adjustments) is None

    authored = SessionRenderCache(image, image * 0.5)
    adjustments.sdr.use_authored_base = True
    assert authored.native_denoise_source(PreviewKind.SDR, 900, adjustments) is None
    assert authored.native_denoise_source(PreviewKind.HDR, 900, adjustments)[0] is image


def test_a_new_source_is_a_new_epoch() -> None:
    cache = SessionRenderCache(_noisy_source(300, 400), None)
    adjustments = AdjustmentState()
    _source, before = cache.native_denoise_source(PreviewKind.HDR, 400, adjustments)
    replacement = _noisy_source(300, 400) * 2.0
    cache.replace_source(replacement, None)
    source, after = cache.native_denoise_source(PreviewKind.HDR, 400, adjustments)
    assert source is replacement and after != before


def test_redeveloping_the_same_session_does_not_reuse_its_old_denoise_model(tmp_path, monkeypatch) -> None:
    from fastapi.testclient import TestClient
    from PIL import Image
    from hdr_finisher import main, sessions
    from hdr_finisher.models import RawImportSettings

    source = tmp_path / "sensor.png"
    Image.new("RGB", (32, 24), (80, 120, 160)).save(source)
    store = sessions.SessionStore()
    monkeypatch.setattr(main, "store", store)
    initial = store.create_session(source)
    old_session = store.get(initial.session_id)
    old_epoch = old_session.render_cache.source_epoch
    old_pixels = old_session.image.copy()

    def measure(image):
        return SimpleNamespace(as_dict=lambda: {"sample": float(image[12, 12, 0])})

    monkeypatch.setattr(da, "estimate_adaptive_model", measure)
    client = TestClient(main.app)
    url = f"/api/session/{initial.session_id}/denoise-model/hdr?long_edge=256"
    before = client.get(url)
    assert before.status_code == 200 and before.json() == measure(old_pixels).as_dict()

    load = sessions.load_image

    def redecode(*args, **kwargs):
        image, descriptor, metadata, analysis, reference = load(*args, **kwargs)
        image[12, 12, 0] = 0
        return image, descriptor, metadata, analysis, reference

    monkeypatch.setattr(sessions, "load_image", redecode)
    old_session.render_cache.release_development_cache()  # Import job reclaims the old cache before decoding.
    developed = store.prepare_session(source, raw_import_settings=RawImportSettings())
    expected = developed.image.copy()
    store.redevelop_session(initial.session_id, developed)
    after = client.get(url)
    assert after.status_code == 200 and after.json() == measure(expected).as_dict()
    np.testing.assert_array_equal(store.get(initial.session_id).image, expected)
    assert developed.render_cache.source_epoch > old_session.render_cache.source_epoch > old_epoch


def test_full_size_model_is_the_export_model() -> None:
    """Export measures ``estimate_adaptive_model`` on the full source; the
    preview at full size is handed that same image to measure."""
    image = _noisy_source(700, 1000)
    cache = SessionRenderCache(image, None)
    adjustments = AdjustmentState()
    adjustments.shared.geometry = GeometryAdjustments(straighten_angle=3.0)
    source, _epoch = cache.native_denoise_source(PreviewKind.HDR, 1000, adjustments)
    assert da.estimate_adaptive_model(source).as_dict() == da.estimate_adaptive_model(image).as_dict()


def test_overlapping_model_requests_measure_once() -> None:
    from concurrent.futures import ThreadPoolExecutor, wait
    from threading import Barrier, Event
    from hdr_finisher.denoise_measurement import proxy_model

    start = Barrier(8)
    measuring = Event()
    release = Event()
    calls = []
    key = ("singleflight-test", "native", 1)

    def measure():
        calls.append(1)
        measuring.set()
        assert release.wait(5)
        return {"a": 1.0}

    def request():
        start.wait(timeout=5)
        return proxy_model(key, measure)

    with ThreadPoolExecutor(max_workers=8) as pool:
        requests = [pool.submit(request) for _ in range(8)]
        try:
            assert measuring.wait(5)
            assert not wait(requests, timeout=0.1).done
            assert len(calls) == 1
        finally:
            release.set()
        assert all(item.result(timeout=5) == {"a": 1.0} for item in requests)
    assert proxy_model(key, measure) == {"a": 1.0}
    assert len(calls) == 1


def test_model_failure_can_retry_and_source_epochs_are_independent() -> None:
    from hdr_finisher.denoise_measurement import proxy_model

    key = ("retry-test", "native", 1)
    def fail():
        raise ValueError("measurement failed")

    with pytest.raises(ValueError, match="measurement failed"):
        proxy_model(key, fail)
    assert proxy_model(key, lambda: {"a": 1}) == {"a": 1}
    assert proxy_model(("retry-test", "native", 2), lambda: {"a": 2}) == {"a": 2}


def test_fixed_calibration_matches_the_seeded_white_noise_measurement():
    noise = np.random.default_rng(11).standard_normal((2048, 2048)).astype(np.float32)
    stds = da._block_stds(noise)
    flat = stds <= np.quantile(stds, da.FLAT_BLOCK_QUANTILE)
    quantile = da.CALIBRATION_RULES["band_quantile"]
    assert da._quantile_calibration(quantile) == 1.0 / float(np.quantile(stds[flat], quantile))

    noise = np.random.default_rng(3).standard_normal((1024, 1024, 3)).astype(np.float32)
    noise = noise * np.float32(.01) + np.float32(.5)
    model, windows = da._measure_model(noise)
    coarse = [[] for _ in range(6)]
    for energies, _ in da._window_energies(noise, windows, model):
        for samples, energy in zip(coarse, energies):
            samples.append(energy.ravel())
    limits = [float(np.quantile(np.concatenate(values), da.TAIL_QUIET_QUANTILE)) for values in coarse]
    tails = da._energy_tails(noise, windows, model, limits)[0]
    fixed_limits, fixed_tails = da._tail_reference()
    # Recomputing a statistical calibration is not an exact float contract.
    # Float32 RGB dot products use different SIMD/FMA accumulation on ARM/x86.
    # On PC, explicit scalar float32 dots versus NumPy matmul move these
    # quantiles by up to 1.14e-5 relative (2.65e-5 absolute); the reported Mac
    # difference is only ~6e-7. Allow 2e-5 relative for this recomputation only.
    # The next test still pins browser/CPU shipping constants bit-for-bit.
    np.testing.assert_allclose(limits, fixed_limits, rtol=2e-5, atol=0)
    np.testing.assert_allclose(tails, fixed_tails, rtol=2e-5, atol=0)


def test_browser_measurement_uses_the_same_calibration_constants():
    import json
    from pathlib import Path
    import re

    browser = (Path(__file__).resolve().parents[1] / "frontend/denoise-measurement.js").read_text(encoding="utf-8")
    factors = re.findall(r"rules\.band_quantile\)\*([\d.]+)", browser)
    assert [float(factor) for factor in factors] == [da.BAND_QUANTILE_CALIBRATION] * 2
    limits, tails = da._tail_reference()
    np.testing.assert_array_equal(json.loads(re.search(r"const limits=(\[.*?\]);", browser)[1]), limits)
    np.testing.assert_array_equal(json.loads(re.search(r"const references=(\[.*?\]);", browser)[1]), tails)


def test_intermediate_models_are_per_geometry_size_and_source(monkeypatch) -> None:
    from hdr_finisher import main
    from fastapi import HTTPException
    import json

    cache = SessionRenderCache(_noisy_source(600, 900), None)
    session = SimpleNamespace(edit_revision=0, adjustments=AdjustmentState(),
                              render_cache=cache)
    monkeypatch.setattr(main.store, "get", lambda _id: session)
    calls = []
    def estimate(*args):
        calls.append(1)
        return SimpleNamespace(as_dict=lambda: {"measurement": len(calls)})
    monkeypatch.setattr(da, "estimate_adaptive_model_from_windows", estimate)
    monkeypatch.setattr(da, "estimate_adaptive_model", estimate)
    def request(edge=400, kind=PreviewKind.HDR, signature=None, revision=None):
        return main.adaptive_denoise_model("intermediate-reuse-test", kind, edge, revision, signature)

    first = request()
    assert request() == first and len(calls) == 1
    session.adjustments.shared.geometry = GeometryAdjustments(straighten_angle=5)
    straightened = request()
    assert straightened != first and len(calls) == 2
    assert request(600) != straightened and len(calls) == 3
    cache.replace_source(_noisy_source(600, 900) * 2, None)
    assert request() != straightened and len(calls) == 4
    # Guards must still reject stale requests even when a model is cached.
    with pytest.raises(HTTPException) as geometry_error:
        request(signature=json.dumps(GeometryAdjustments().model_dump(mode="json")))
    assert geometry_error.value.status_code == 409
    session.edit_revision = 1
    with pytest.raises(HTTPException) as revision_error:
        request(revision=0)
    assert revision_error.value.status_code == 409
    # SDR remains per geometry, including when it grades the main source.
    sdr = request(kind=PreviewKind.SDR)
    session.adjustments.shared.geometry = GeometryAdjustments(straighten_angle=3)
    assert request(kind=PreviewKind.SDR) != sdr


def test_library_model_reuse_skips_loading_across_finishing_grades_but_keeps_pixel_identity(monkeypatch):
    from hdr_finisher import main, library_live
    from fastapi import HTTPException
    import json

    adjustments = AdjustmentState()
    def metadata(identity):
        return {"source_key": "other-scene" if identity == "live-other-source" else "reuse-scene",
                "adjustments": adjustments.model_dump(mode="json")}
    monkeypatch.setattr(library_live, "metadata", metadata)
    from hdr_finisher import denoise_measurement
    monkeypatch.setattr(denoise_measurement, "_models", denoise_measurement.OrderedDict())
    loads = []
    frame = SimpleNamespace(adjustments=adjustments, render_cache=SessionRenderCache(_noisy_source(80, 80), None))
    def session(identity):
        loads.append(identity)
        return frame
    monkeypatch.setattr(library_live, "session", session)
    monkeypatch.setattr(da, "estimate_adaptive_model", lambda image, **kwargs:
        SimpleNamespace(as_dict=lambda: {"measurement": len(loads)}))
    def request(identity="live-reuse-grade1", kind=PreviewKind.HDR, edge=2560, revision=0, signature=None):
        return main.adaptive_denoise_model(identity, kind, edge, revision, signature)
    first = request()
    assert request() == first and len(loads) == 1
    # Finishing grades do not change the pixels measured for this noise model.
    assert request("live-reuse-grade2") == first and len(loads) == 1
    assert request("live-other-source") != first
    assert request(kind=PreviewKind.SDR) != first
    assert request(edge=640) != first
    assert len(loads) == 4
    adjustments.sdr.use_authored_base = False
    assert request(kind=PreviewKind.SDR) != first
    adjustments.shared.geometry = GeometryAdjustments(straighten_angle=3)
    assert request() != first
    assert len(loads) == 6
    with pytest.raises(HTTPException) as stale:
        request(revision=1)
    assert stale.value.status_code == 409
    with pytest.raises(HTTPException) as stale:
        request(signature=json.dumps({"straighten_angle": 5}))
    assert stale.value.status_code == 409
    assert len(loads) == 6


def test_source_epoch_can_be_checked_by_resize_workers_under_cache_lock() -> None:
    from concurrent.futures import ThreadPoolExecutor
    cache = SessionRenderCache(_noisy_source(300, 400), None)
    with ThreadPoolExecutor(max_workers=1) as pool:
        with cache._lock:
            check = pool.submit(lambda: cache.source_epoch)
            assert check.result(timeout=2) == 0


def test_sdr_proxy_noise_model_changes_with_authored_base(monkeypatch):
    from hdr_finisher import main

    source = _noisy_source(300, 400)
    reference = np.full_like(source, 0.25)
    cache = SessionRenderCache(source, reference)
    state = AdjustmentState()
    session = SimpleNamespace(edit_revision=0, adjustments=state, render_cache=cache)
    monkeypatch.setattr(main.store, "get", lambda _id: session)
    from hdr_finisher import denoise_measurement
    monkeypatch.setattr(denoise_measurement, "_models", denoise_measurement.OrderedDict())

    def request(cached=True):
        return main._adaptive_denoise_model("authored-base-test", PreviewKind.SDR, 256, None, None, cached=cached)

    state.sdr.use_authored_base = True
    authored = request()
    state.sdr.use_authored_base = False
    expected = request(cached=False)
    assert authored != expected
    assert request() == expected
    state.sdr.use_authored_base = True
    assert request() == authored
