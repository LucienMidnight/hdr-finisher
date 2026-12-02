"""Focused CPU checks. Run with PYTHONPATH=backend and the project venv."""
from dataclasses import replace

import cv2
import numpy as np
import pytest

from hdr_finisher import denoise_adaptive as ad, denoise_grain as grain
from . import clean_grain_artifacts as c
from .review_artifacts import Phase4, crop, local, padded


@pytest.fixture(autouse=True)
def cv_single_thread():
    before = cv2.getNumThreads()
    cv2.setNumThreads(1)
    yield
    cv2.setNumThreads(before)


def flat(y=.05, shape=(224, 215), noise=.0008):
    rng = np.random.default_rng(819)
    return np.repeat((y + rng.normal(0, noise, shape).astype(np.float32))[..., None], 3, axis=-1)


def chroma(rgb):
    return rgb @ c.CHROMA.T


def dye(coordinates):
    rgb = np.asarray(coordinates, np.float32) @ c.CHROMA
    return rgb - rgb @ c.LUMA


def test_identity_and_native_pixels_keep_y_and_a_thin_color_line():
    src = flat()
    green = np.array([.029, -.020], np.float32)
    src[91, 32] += dye(green)
    src[44:46, 50:52] -= dye(green)
    src[63:211, 125] += dye(green)
    src[105, 145] = [-.005, .009, .021]
    orig = src.copy()
    assert c.resolve(src, c.Settings()) is src
    out = c.resolve(src, c.Settings(color=1))
    assert out.dtype == np.float32
    assert c.length(chroma(out)[91, 32]) < .20 * c.length(chroma(src)[91, 32])
    assert np.max(c.length(chroma(out)[44:46, 50:52])) < .24 * c.length(green)
    assert np.array_equal(out[85:185, 125], src[85:185, 125])
    assert np.array_equal(src, orig)
    assert c.invariants(src, out)["y_outside_roundoff"] == 0
    assert c.invariants(src, out)["new_negatives"] == 0


@pytest.mark.parametrize("brightness", [.006, .047, .25])
@pytest.mark.parametrize("scale", [4, 8])
def test_mottle_at_each_brightness_preserves_y_and_real_boundary(brightness, scale):
    src = flat(brightness, noise=brightness*.007)
    x, y = np.indices(src.shape[:2], dtype=np.float32)[::-1]
    curve = np.sin(x * np.float32(2*np.pi/64)) * np.cos(y*np.float32(2*np.pi/96))
    stain = dye([.04, -.009])
    src += (brightness * curve[..., None]) * stain
    src[:, 168:, :] += brightness * dye([.26, -.20])
    out = c.resolve(src, c.Settings(mottle=1, mottle_scale=scale))
    region = np.s_[28:-28, 16:134]
    before, after = chroma(src)[region], chroma(out)[region]
    assert np.std(after) < .70 * np.std(before)
    assert np.max(np.abs(out[28:-28, 165:171] - src[28:-28, 165:171])) < brightness*.004
    assert c.invariants(src, out)["y_outside_roundoff"] == 0
    assert c.invariants(src, out)["new_negatives"] == 0


def test_independent_mono_polarities_keep_point_light_line_and_flat_grain():
    src = flat(.038)
    src[60, 50] += .021
    src[86:88, 128:130] -= .016
    src[150:222, 32] += .020
    src[50, 189] = .65
    light, dark, both = (c.resolve(src, settings) for settings in
                         (c.Settings(light=1), c.Settings(dark=1), c.Settings(light=1, dark=1)))
    assert light.dtype == dark.dtype == both.dtype == np.float32
    assert light[60, 50, 0] < .043 and dark[60, 50, 0] == src[60, 50, 0]
    assert np.min(dark[86:88, 128:130]) > .033
    assert np.array_equal(light[86:88, 128:130], src[86:88, 128:130])
    assert np.array_equal(both[155:218, 32], src[155:218, 32])
    assert np.array_equal(both[50, 189], src[50, 189])
    residual = lambda im: im[..., 0] - cv2.GaussianBlur(im[..., 0], (7, 7), 1.2)
    core = np.s_[18:202, 16:190]
    assert .85 <= np.std(residual(both)[core])/np.std(residual(src)[core]) <= 1.15
    assert not c.invariants(src, both)["new_negatives"]

    for light_strength in (0, .5, 1):
        for dark_strength in (0, .5, 1):
            demo = c.resolve(src, c.Settings(light=light_strength, dark=dark_strength))
            np.testing.assert_allclose(demo[60, 50], src[60, 50] + light_strength * (light[60, 50] - src[60, 50]),
                                       rtol=0, atol=np.finfo(np.float32).eps)
            pits = np.s_[86:88, 128:130]
            np.testing.assert_allclose(demo[pits], src[pits] + dark_strength * (dark[pits] - src[pits]),
                                       rtol=0, atol=np.finfo(np.float32).eps)
            assert np.array_equal(demo[155:218, 32], src[155:218, 32])
            assert np.array_equal(demo[50, 189], src[50, 189])
            assert not c.invariants(src, demo)["new_negatives"]


def test_unknown_single_pixel_star_is_a_documented_ambiguous_case():
    src = flat(.004, noise=.00008)
    src[108, 110] = .014
    post = c.resolve(src, c.Settings(light=1, dark=1))
    stress = c.resolve(src, c.Settings(light=1, dark=1, protect_light=False))
    assert np.array_equal(post[108, 110], src[108, 110])
    assert stress[108, 110, 0] < .007


def test_exact_shipping_reference_and_pre_wavelet_input_tiles():
    src = flat(.036, (541, 535))
    src[508:510, 509:511] += .026
    src[470, 500] -= .02
    controls = ad.AdaptiveControls(method="clean_grain", protect_color_edges=True, splotch_size="large")
    model = ad.estimate_adaptive_model(src, workers=1)
    fit = grain.fit_grain(*src.shape[:2], lambda y,x,b,r: src[y:b, x:r], model, controls)
    baseline = Phase4(src, model, controls, fit)
    pre = Phase4(src, model, controls, fit, pre=True)
    full = grain.resolve_grain(src, model, controls)
    box = (461, 457, 533, 541)
    assert np.array_equal(baseline(box), crop(full, box))
    # Both execution orders enter the exact Phase 4 stages. Keep the noise and
    # evenness fit frozen while separately verifying the pre-input support.
    settled = c.mono_specks(src, 1, 1)
    pre_whole = Phase4(settled, model, controls, fit)
    assert np.array_equal(pre(box), pre_whole(box))
    assert np.max(np.abs(pre(box)-baseline(box))) > 0


def test_4_aligned_windows_match_join_and_odd_frame_end():
    src = flat(.04, (545, 509))
    rng = np.random.default_rng(147)
    src += rng.normal(0, .0018, src.shape).astype(np.float32)
    src[295, 293] += np.array([.021, .007, -.009], np.float32)
    src[305, 301] -= .023
    box = (244, 244, 333, 333)
    cases = [c.Settings(color=1), c.Settings(color=1, color_method="rank"), c.Settings(light=1),
             c.Settings(dark=1), c.Settings(mottle=1), c.Settings(mottle=1, mottle_scale=4),
             c.Settings(color=1, mottle=1, light=1, dark=1)]
    for settings in cases:
        full = c.resolve(src, settings)
        for rect in (box, (444, 474, 509, 545)):
            for halo in (c.HALO, c.HALO+28):
                outer = padded(rect, src.shape, halo)
                im = c.resolve(crop(src, outer), settings, origin=(outer[1], outer[0]))
                np.testing.assert_allclose(crop(im, local(rect, outer)), crop(full, rect), rtol=4e-7, atol=2e-8)
    with pytest.raises(ValueError, match="4-pixel"):
        c.resolve(src, replace(cases[-1], mottle=.5), origin=(1, 4))
