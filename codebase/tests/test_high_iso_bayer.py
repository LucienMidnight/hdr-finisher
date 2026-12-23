"""Whole-sensor row fitting and signed packed views for the Step 15 source."""

import cv2
import numpy as np

from hdr_finisher.denoise_high_iso import HighIsoBayerSource, _row_evidence, estimate_rows


def test_row_evidence_matches_whole_plane_at_band_edges_and_holdout():
    y, x = np.indices((193, 519))
    plane = 40 + 7 * np.sin(y) + 90 * np.sin(x / 22) + np.random.default_rng(10).normal(0, 2, y.shape)
    slow = cv2.GaussianBlur(plane, (0, 0), 8.)
    dy, dx = np.gradient(slow)
    positive = np.maximum(slow, 0)
    flat = (np.hypot(dy, dx) < 1.7 + positive * .012) & (slow >= -100) & (slow < 500)
    prediction = cv2.GaussianBlur(plane, (1, 49), sigmaX=0, sigmaY=8.)
    cap = 120 + 2 * np.sqrt(positive)
    residual = np.clip(plane - prediction, -cap, cap)
    for holdout in (None, (150, 172)):
        eligible = np.ones_like(flat) if holdout is None else (x < 134) | (x >= 188)
        masks = [flat & eligible & ((x // 128) % 2 == bank) for bank in (0, 1)]
        counts, sums = _row_evidence(plane, holdout, None)
        np.testing.assert_array_equal(counts, [mask.sum(axis=1) for mask in masks])
        np.testing.assert_array_equal(sums, [(residual * mask).sum(axis=1, dtype=np.float64) for mask in masks])


def test_row_offsets_keep_only_signal_shared_by_both_sensor_banks():
    rng = np.random.default_rng(19)
    h, w = 192, 512
    rows = 11 * np.sin(np.arange(h) * np.pi / 3)
    texture = rng.normal(0, 1, (h, w))
    bank = (-1) ** (np.arange(w) // 128)
    shared, good = estimate_rows(45 + texture + rows[:, None])
    rejected, bad = estimate_rows(45 + texture + rows[:, None] * bank)
    assert good["gain"] > .99
    assert np.corrcoef(shared[20:-20], rows[20:-20])[0,1] > .999
    assert bad["split_correlation"] < 0
    assert bad["gain"] == 0
    np.testing.assert_array_equal(rejected, np.zeros(h))


def test_packed_source_reads_absolute_phase_and_row_index_at_odd_sensor_extent():
    source = HighIsoBayerSource.__new__(HighIsoBayerSource)
    source.sensor = np.arange(7*9, dtype=np.uint16).reshape(7, 9)
    source.black = np.array([30, 31, 34, 37], dtype=np.float32)
    source.frame = (4, 3)
    source.rows = np.arange(4*4, dtype=np.float32).reshape(4, 4)
    actual, profile = source.packed_region((1, 1, 3, 3))
    np.testing.assert_array_equal(actual, [[[-10,-10,-5,-7],[-8,-8,-3,-5]],
                                           [[8,8,13,11],[10,10,15,13]]])
    np.testing.assert_array_equal(profile, [[4,5,6,7],[8,9,10,11]])


def test_fit_cache_recipe_distinguishes_raw_levels(monkeypatch):
    from hdr_finisher.denoise_high_iso_cache import recipe

    from tools.denoise_eval.quality_review import candidate

    normal = recipe()
    monkeypatch.setenv("HDR_FINISHER_QUAL_RAW_LEVELS", "1")
    assert recipe() == normal
    with candidate("RAW_LEVELS"):
        assert recipe() != normal
    assert recipe() == normal


def test_high_iso_source_survives_metadata_only_changes(tmp_path):
    # Dropping a Desktop photo into the app makes macOS add an access record
    # (an xattr), which moves ctime only. That photo has not changed.
    import os
    import subprocess
    import sys
    from types import SimpleNamespace

    import pytest

    from hdr_finisher.denoise_high_iso import current_raw_file
    from hdr_finisher.denoise_bayer import BayerSourceUnavailable
    from hdr_finisher.sessions import source_stat_key

    source = tmp_path / "photo.arw"
    source.write_bytes(b"sensor bytes")
    session = SimpleNamespace(source_path=str(source),
                              source_decode=SimpleNamespace(stat_key=source_stat_key(source)))
    before = source.stat().st_ctime_ns
    if sys.platform == "darwin":
        subprocess.run(["xattr", "-w", "user.hdr-test", "1", str(source)], check=True)
    else:
        os.chmod(source, 0o600)
    assert source.stat().st_ctime_ns != before or sys.platform == "win32"
    assert current_raw_file(session)[0] == source

    stat = source.stat()
    os.utime(source, ns=(stat.st_atime_ns, stat.st_mtime_ns + 1_000_000_000))
    with pytest.raises(BayerSourceUnavailable):
        current_raw_file(session)


def test_deep_clean_cpu_reconstructs_signed_bayer_and_blends_authored_controls():
    from types import SimpleNamespace

    from hdr_finisher import denoise_adaptive as wave
    from hdr_finisher.denoise_high_iso_bayer import bayer_search
    from hdr_finisher.denoise_high_iso_cpu import _blend, _develop, _terms, _unpack
    from hdr_finisher.models import DenoiseDocumentSettings

    # Force shared, repeatable structures and independent noise in all four
    # CFA phases. A negative shadow patch exercises signed sensor transport.
    y, x = np.indices((36, 40))
    light = np.where(x < 19, 6, 600) + np.where(y > 22, 13, 0)
    mosaic = light[..., None] + np.random.default_rng(19).normal(0, 14, (*light.shape, 4))
    mosaic = mosaic.astype(np.float32)
    luma = wave.ACESCG_LUMINANCE
    profile = SimpleNamespace(cfa=np.array([[0, 1], [1, 2]]), lab=np.eye(3, dtype=np.float32),
        inverse_range=np.full(3, 1/1024, np.float32), white_balance=np.ones(3, np.float32),
        acescg=np.eye(3, dtype=np.float32))
    noise = np.array([[.3, 196]] * 4, dtype=np.float32)
    project = np.array([luma[0], luma[1]/2, luma[1]/2, luma[2]], dtype=np.float32)/1024
    source = SimpleNamespace(profile=profile, noise=noise, sensor_calibration={
        "readSigmaY": np.sqrt(np.sum(project**2*noise[:,1]))})
    filtered = bayer_search(mosaic,noise,project,np.full(4,1024,np.float32),
                            stronger=False,cancelled=lambda: False)
    region = bayer_search(mosaic,noise,project,np.full(4,1024,np.float32),
                          stronger=False,cancelled=lambda: False,region=(6, 7, 22, 27))
    np.testing.assert_array_equal(region,filtered[7:27,6:22])
    stronger = bayer_search(mosaic,noise,project,np.full(4,1024,np.float32),
                            stronger=True,cancelled=lambda: False)
    assert np.isfinite(filtered).all()
    assert abs(filtered - stronger).mean() > .005
    untreated, clean = _develop(mosaic,source), _develop(filtered,source)
    assert np.min(untreated) < 0
    assert (clean[:, :28] @ luma).std() < (untreated[:, :28] @ luma).std()
    noise_model = wave.AdaptiveNoiseModel(a=1.e-5, b=.00015, c=0., band_sigmas=((1., .5, .25, .125, .0625),)*3)
    prepared = _unpack(_terms(untreated,clean,source,noise_model,True))
    unfringed = _unpack(_terms(untreated,clean,source,noise_model,False))
    controls = DenoiseDocumentSettings().controls
    picture = _blend(prepared,controls)
    assert not np.allclose(picture,_blend(unfringed,controls),atol=1.e-6)
    for field,value in (("high_iso_luminance",1.6),("high_iso_color",1.6),
                        ("high_iso_grain",.45),("high_iso_shadow_color",.8)):
        changed = _blend(prepared,controls.model_copy(update={field:value}))
        assert np.isfinite(changed).all()
        assert not np.allclose(picture,changed,atol=1.e-6), field



def test_deep_clean_lens_uses_green_for_extras_and_reuses_falloff(tmp_path):
    from hdr_finisher.delivery_frames import DeliveryFrame
    from hdr_finisher.denoise_high_iso_cpu import _lens_blend

    height, width = 6, 9
    y, x = np.indices((height, width), dtype=np.float32)
    terms = np.stack((x, y, x+y, 2*x, 2*y, x-y, 3*x, x+y, 2*x+y), axis=-1)
    scratch = DeliveryFrame(tmp_path / "endpoints.f32", terms.shape)
    output = np.empty((height, width, 3), np.float32)
    # Different coordinates for each colour. Green also maps all three of
    # the extra-cleanup fields. Both lens gain and source gain apply once.
    positions = np.broadcast_to(np.array([[4, 4], [2, 2], [1, 1]], np.float32), (2, 2, 3, 2))
    description = dict(gain_width=2, gain_height=2, coordinate_width=2, coordinate_height=2)
    grid = np.concatenate((np.full(4, 2., np.float32), positions.ravel()))
    with scratch.map("w+") as pixels:
        np.copyto(pixels, terms)
    _lens_blend(scratch, (description, grid), output, .5, lambda: False)
    # 4 + 2*4 + 3*2, 2 + 2*2 + (2+2), (1+1) + (1-1) + (2*2+2).
    np.testing.assert_array_equal(output, np.broadcast_to([18., 10., 8.], output.shape))


def test_deep_clean_bayer_reuses_a_tile_halo_without_a_boundary_seam():
    from hdr_finisher.denoise_high_iso_bayer import bayer_search

    rng = np.random.default_rng(21)
    raw = rng.normal(30, 4, (67, 132, 4)).astype(np.float32)
    noise = np.broadcast_to(np.array([.4, 2.], np.float32), (4, 2))
    project = np.array([.27, .337, .337, .056], np.float32)
    neutral = np.ones(4, np.float32)

    def search(samples, box):
        return bayer_search(samples, noise, project, neutral,
                            stronger=True, cancelled=lambda: False, region=box)

    # Two different source rectangles and vector alignments cover the same
    # 29-cell area. The apron includes the radius-30 search and all pilot taps.
    expected = search(raw, (52, 12, 81, 21))
    actual = np.concatenate((search(raw[:, 10:110].copy(), (42, 12, 58, 21)),
                             search(raw[:, 25:125].copy(), (43, 12, 56, 21))), axis=1)
    np.testing.assert_array_equal(actual, expected)


def test_deferred_sony_rows_bound_blurs_and_keep_whole_sensor_results(monkeypatch):
    # A short last strip, a real sensor edge and both flat and textured banks.
    y, x = np.indices((2050, 1038))
    sensor = (530 + 9 * np.sin(y) + 30 * np.cos(x / 55)
              + np.random.default_rng(120).normal(0, 1, y.shape)).astype(np.uint16)
    sensor[980:1090, 765:] += 800
    black = np.array([512, 506, 510, 500], dtype=np.int64)
    source = HighIsoBayerSource.__new__(HighIsoBayerSource)
    original_blur = cv2.GaussianBlur
    heights = []

    def observe(image, *args, **kwargs):
        heights.append(image.shape[0])
        return original_blur(image, *args, **kwargs)

    for holdout in (None, (151, 174)):
        source._fit_rows(sensor, black, holdout, None)
        expected, reports = source.rows.tobytes(), source.row_fits
        assert np.any(source.rows)
        heights.clear()
        with monkeypatch.context() as m:
            m.setattr(cv2, "GaussianBlur", observe)
            source._row_input = sensor, black, holdout
            assert source.finish_rows(None).tobytes() == expected
        assert source.row_fits == reports and source._row_input is None
        assert 0 < max(heights) < sensor.shape[0] // 2
