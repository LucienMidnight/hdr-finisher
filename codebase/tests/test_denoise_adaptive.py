"""Adaptive denoise: the contracts the preview and export both rely on."""

from __future__ import annotations

from itertools import product

import numpy as np
import pytest

from hdr_finisher import denoise_adaptive as da


def test_pre_tca_floor_restores_luma_and_coarse_chroma_without_double_counting():
    # At every signal level the post fit is a quarter of the pre fit before
    # the per-band factors. Some post bands still have more effective noise.
    before = da.AdaptiveNoiseModel(.004, .002, .0008, ((1., .5, .25, .125, .0625),) * 3)
    after = da.AdaptiveNoiseModel(.001, .0005, .0002,
        ((1.6, 1.5, .3, .6, .1), (2.5, .8, .3, .1, .09), (2.1, .85, .35, .15, .08)))
    actual = da.apply_pre_tca_noise_floor(after, before)
    assert (actual.a, actual.b, actual.c) == (before.a, before.b, before.c)
    np.testing.assert_array_equal(actual.band_sigmas,
        np.maximum(before.band_sigmas, np.asarray(after.band_sigmas) / 2))
    assert actual.as_dict()["algorithm_version"] == da.ALGORITHM_VERSION
    assert da.apply_pre_tca_noise_floor(actual, before) == actual


@pytest.mark.parametrize("pre,post", [
    ((0., 1., 1.), (4., .1, .1)),    # Largest ratio is in the interior (Y=1 here).
    ((2., 1., 2.), (6., 1., 11.)),
    ((1., 0., 0.), (0., 1., 1.)),    # Neither original curve can bound the other.
    ((1., 1., 0.), (0., 0., 1.)),
])
def test_pre_tca_floor_bounds_both_curves_across_the_scene(pre, post):
    def variance(model, y):
        value = model.b + model.a*y + model.c*y*y
        return np.asarray(model.band_sigmas)[...,None]**2 * value

    floor = da.AdaptiveNoiseModel(*pre, ((.3, .15, .09, .05, 0.),) * 3)
    measured = da.AdaptiveNoiseModel(*post, ((.5, .2, .06, .04, .01),) * 3)
    actual = da.apply_pre_tca_noise_floor(measured, floor)
    y = np.r_[0., np.geomspace(1e-12, 1e12, 1000), 1.]
    bound = np.maximum(variance(floor, y), variance(measured, y))
    assert (variance(actual, y) >= bound * (1 - 1e-14)).all()
    if pre == (0., 1., 1.):
        assert actual.band_sigmas[0][0] == pytest.approx(.5 * np.sqrt(2.1))


def test_pre_tca_floor_accepts_noiseless_models_and_rejects_nonfinite_models():
    noisy = da.AdaptiveNoiseModel(1., 2., 3., ((1., 2., 3., 4., 5.),) * 3)
    for quiet in [
        da.AdaptiveNoiseModel(0, 0, 0, noisy.band_sigmas),
        da.AdaptiveNoiseModel(1, 2, 3, ((0.,) * 5,) * 3),
    ]:
        assert da.apply_pre_tca_noise_floor(noisy, quiet) == noisy
        assert da.apply_pre_tca_noise_floor(quiet, noisy) == noisy
    invalid = da.AdaptiveNoiseModel(float("nan"), 0, 0, noisy.band_sigmas)
    for model, floor in [(invalid, noisy), (noisy, invalid)]:
        with pytest.raises(ValueError):
            da.apply_pre_tca_noise_floor(model, floor)


def test_dominated_noise_floor_preserves_the_measured_curve():
    measured = da.AdaptiveNoiseModel(1., 2., 4., ((1.,) * 5,) * 3)
    proxy_floor = da.AdaptiveNoiseModel(5., 2., 80., ((.1,) * 5,) * 3)
    assert da.apply_pre_tca_noise_floor(measured, proxy_floor) is measured


def test_noise_floor_preserves_the_filter_variance_clamp_at_black():
    bands = ((1.,) * 5,) * 3
    measured = da.AdaptiveNoiseModel(1., 0., 0., bands)
    floor = da.AdaptiveNoiseModel(2., 0., 0., ((.8,) * 5,) * 3)
    actual = da.apply_pre_tca_noise_floor(measured, floor)
    assert actual.band_sigmas == bands
    assert actual.a == 2.


@pytest.mark.needs_native_helper
def test_native_separable_filters_match_numpy_bytes(monkeypatch) -> None:
    native = da.denoise_filters.library()
    if native is None:
        pytest.skip("Native Denoise filters have not been built")
    rng = np.random.default_rng(101)
    rgb = rng.standard_normal((83, 207, 3)).astype(np.float32)
    rgb[0, 0] = (0.0, -0.0, 1e-39)
    values = (rgb, rgb[..., 0], rgb[:, ::2], rgb[:1, :5], rgb[:16, :33, 0])
    for source in values:
        def results():
            yield da._box(source, da.WIENER_RADIUS).tobytes()
            for edges in product((False, True), repeat=4):
                for level in range(da.LEVELS):
                    yield da._atrous(source, level, da._Edges(*edges, *source.shape[:2])).tobytes()

        actual = tuple(results())
        with monkeypatch.context() as fallback:
            fallback.setattr(da.denoise_filters, "library", lambda: None)
            assert tuple(results()) == actual


def _scene(height: int = 300, width: int = 700, seed: int = 3) -> tuple[np.ndarray, np.ndarray]:
    """A gradient with a few hard edges and texture, plus affine luminance noise."""
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
    base = 0.02 + 0.3 * xx / width
    base += 0.15 * ((xx // 90 + yy // 70) % 2)
    base *= 1.0 + 0.05 * np.sin(xx / 3.0) * np.sin(yy / 4.0)
    clean = np.stack([base, base * 0.9, base * 0.8], axis=-1).astype(np.float32)
    sigma = np.sqrt(4e-4 * clean + 1e-5)
    return clean, (clean + rng.standard_normal(clean.shape).astype(np.float32) * sigma).astype(np.float32)


def test_tiles_equal_the_whole_frame(monkeypatch) -> None:
    _, noisy = _scene()
    model = da.estimate_adaptive_model(noisy)
    tiled = da.resolve_adaptive(noisy, model)
    monkeypatch.setattr(da, "TILE_SIZE", 100_000)
    whole = da.resolve_adaptive(noisy, model)
    np.testing.assert_allclose(tiled, whole, rtol=0, atol=1e-6)


def test_zero_strength_returns_the_input_exactly() -> None:
    _, noisy = _scene()
    model = da.estimate_adaptive_model(noisy)
    for controls in (da.AdaptiveControls(amount=0.0), da.AdaptiveControls(luminance=0.0, color_noise=0.0)):
        np.testing.assert_array_equal(da.resolve_adaptive(noisy, model, controls), noisy)


def test_alpha_passes_through() -> None:
    _, noisy = _scene(96, 128)
    rgba = np.concatenate([noisy, np.full(noisy.shape[:2] + (1,), 0.25, dtype=np.float32)], axis=-1)
    out = da.resolve_adaptive(rgba, da.estimate_adaptive_model(rgba))
    np.testing.assert_array_equal(out[..., 3], rgba[..., 3])


def test_approved_defaults_and_measured_control_mapping() -> None:
    controls = da.AdaptiveControls()
    assert controls.strengths() == (1.5, 2.25)
    assert controls.fine_band_multiplier() == 1.0
    assert controls.fine_band_floor() == 0.0
    assert da.AdaptiveControls(amount=1.0).strengths() == (2.0, 3.0)
    assert da.AdaptiveControls(amount=0.5, color_noise=0.5).strengths() == (1.0, 1.0)
    assert da.AdaptiveControls(detail_recovery=1.0).fine_band_floor() == pytest.approx(0.3)
    assert da.AdaptiveControls(detail_recovery=0.0).fine_band_multiplier() == pytest.approx(1.5)


def test_each_noise_size_is_its_own_control() -> None:
    _, noisy = _scene()
    model = da.estimate_adaptive_model(noisy)
    default = da.resolve_adaptive(noisy, model)
    for key in ("finest_noise", "fine_noise", "medium_noise", "coarse_noise"):
        changed = da.resolve_adaptive(noisy, model, da.AdaptiveControls(**{key: 1.0}))
        assert not np.array_equal(changed, default), key
    # All four at zero is the same as removing nothing.
    untouched = da.resolve_adaptive(
        noisy, model, da.AdaptiveControls(finest_noise=0.0, fine_noise=0.0, medium_noise=0.0, coarse_noise=0.0)
    )
    np.testing.assert_allclose(untouched, noisy, rtol=0, atol=1e-6)


def test_denoising_moves_towards_the_clean_picture() -> None:
    clean, noisy = _scene()
    out = da.resolve_adaptive(noisy, da.estimate_adaptive_model(noisy))
    before = float(np.sqrt(np.mean((noisy - clean) ** 2)))
    after = float(np.sqrt(np.mean((out - clean) ** 2)))
    assert after < 0.6 * before, (before, after)


def test_the_model_grows_with_brightness_and_reads_the_noise_level() -> None:
    rng = np.random.default_rng(9)
    flat = np.tile(np.linspace(0.02, 0.6, 512, dtype=np.float32), (512, 1))
    clean = np.stack([flat] * 3, axis=-1)
    noisy = (clean + rng.standard_normal(clean.shape).astype(np.float32) * np.sqrt(4e-4 * clean + 1e-5)).astype(np.float32)
    model = da.estimate_adaptive_model(noisy)
    dark = np.sqrt(model.c * 0.05 ** 2 + model.a * 0.05 + model.b)
    bright = np.sqrt(model.c * 0.5 ** 2 + model.a * 0.5 + model.b)
    assert bright > 1.5 * dark
    # Independent per-channel noise is ~uncorrelated across the opponent basis,
    # so every component's finest band reads close to the white-noise factor.
    for row in model.band_sigmas:
        assert 0.6 < row[0] / 0.8908 < 1.6, model.band_sigmas
        assert row[1] < row[0] and row[4] < row[3]


def test_the_model_round_trips_through_its_json_shape() -> None:
    _, noisy = _scene(128, 128)
    shape = da.estimate_adaptive_model(noisy).as_dict()
    assert shape["algorithm_version"] == da.ALGORITHM_VERSION
    assert len(shape["band_sigmas"]) == 3 and all(len(row) == da.LEVELS for row in shape["band_sigmas"])


def test_the_size_controls_map_one_band_each_then_coarse() -> None:
    controls = da.AdaptiveControls(finest_noise=0.1, fine_noise=0.2, medium_noise=0.3, coarse_noise=0.4)
    assert [controls.size_multiplier(level) for level in range(da.LEVELS)] == pytest.approx([0.2, 0.4, 0.6, 0.8, 0.8])


def _clumpy_noise(size: int = 768, seed: int = 4) -> np.ndarray:
    """Grain whose strength swings between neighbourhoods at a few pixels, the
    way a demosaic's maze does in deep shadow: the same typical level as plain
    grain, with far more patches well above it."""
    rng = np.random.default_rng(seed)
    envelope = rng.standard_normal((size // 4, size // 4)).astype(np.float32)
    envelope = np.exp(0.7 * envelope).repeat(4, axis=0).repeat(4, axis=1)
    envelope /= np.sqrt(np.mean(envelope ** 2))
    grain = rng.standard_normal((size, size, 3)).astype(np.float32) * envelope[..., None]
    return (np.float32(0.3) + np.float32(0.01) * grain).astype(np.float32)


def test_white_noise_is_not_treated_as_clumped() -> None:
    noisy = np.random.default_rng(21).standard_normal((900, 700, 3)).astype(np.float32) * 0.02 + 0.3
    measured, _ = da._measure_model(noisy)
    corrected = da.estimate_adaptive_model(noisy)
    for before, after in zip(measured.band_sigmas, corrected.band_sigmas):
        assert after[0] / before[0] == pytest.approx(1.0, abs=0.04)
        assert after[1] / before[1] == pytest.approx(1.0, abs=0.04)
        assert after[2:] == before[2:]


def test_clumped_noise_raises_the_fine_bands_and_clears_the_patches() -> None:
    noisy = _clumpy_noise()
    measured, _ = da._measure_model(noisy)
    corrected = da.estimate_adaptive_model(noisy)
    assert corrected.band_sigmas[0][0] > 1.2 * measured.band_sigmas[0][0]

    edges = da._Edges(True, True, True, True, *noisy.shape[:2])

    def worst_patches(model: da.AdaptiveNoiseModel) -> float:
        # The grain left at 1-4 px, in the worst twentieth of neighbourhoods.
        luminance = (da.resolve_adaptive(noisy, model) @ da.ACESCG_LUMINANCE)[..., None]
        fine = luminance - da._atrous(da._atrous(luminance, 0, edges), 1, edges)
        return float(np.quantile(da._block_stds(fine[..., 0]), 0.95))

    assert worst_patches(corrected) < 0.85 * worst_patches(measured)


def test_a_noiseless_picture_measures_no_noise_and_is_left_alone() -> None:
    flat = np.full((256, 256, 3), 0.25, dtype=np.float32)
    model = da.estimate_adaptive_model(flat)
    assert all(np.isfinite(value) for row in model.band_sigmas for value in row)
    np.testing.assert_allclose(da.resolve_adaptive(flat, model), flat, rtol=0, atol=1e-6)
