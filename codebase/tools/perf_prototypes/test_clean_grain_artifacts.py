"""Focused CPU checks. Run with PYTHONPATH=backend and the project venv."""
from dataclasses import replace

import cv2
import numpy as np
import pytest

from hdr_finisher import denoise_adaptive as ad, denoise_grain as grain
from . import clean_grain_artifacts as c
from .review_artifacts import crop, failures, local, padded, run_filter, seam_check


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
    src[121:124, 46:49] += dye(green)
    src[63:211, 125] += dye(green)
    src[105, 145] = [-.005, .009, .021]
    orig = src.copy()
    assert c.resolve(src, c.Settings()) is src
    out = c.resolve(src, c.Settings(color=1))
    assert out.dtype == np.float32
    assert c.length(chroma(out)[91, 32]) < .20 * c.length(chroma(src)[91, 32])
    assert np.max(c.length(chroma(out)[44:46, 50:52])) < .24 * c.length(green)
    assert np.max(c.length(chroma(out)[121:124, 46:49])) < .24 * c.length(green)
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
    assert post[108, 110, 0] < .007
    assert c.resolve(src, c.Settings(dark=1))[108, 110, 0] == src[108, 110, 0]


def test_close_portrait_lift_gate_does_not_relax_other_graded_visibility_gates():
    def score(peak, p90, retained):
        return {
            "graded": {"max": 1, "sites": {"color": [0, 0, 0, 0, 0]}},
            "diagnostic": {"max": peak, "sites": {"color": [0, p90, 0, 0, 0]}},
            "linear": {"color_tail": retained},
        }

    row = {"group": "color", "title": "Backdrop", "target": "portrait-dark-color",
           "scores": {"c50": score(4, 2, .9), "c100": score(8, 4, .8)}}
    assert failures([row]) == []
    for target in ("color", "sky-color"):
        assert len(failures([{**row, "target": target}])) == 2

    def mottle_score(peak, p99, retained):
        return {
            "graded": {"max": 0, "p99": 0},
            "diagnostic": {"max": peak, "p99": p99},
            "linear": {"low_chroma": retained},
        }

    row = {"group": "mottle", "title": "Backdrop", "target": "portrait-mottle",
           "scores": {"b50": mottle_score(4, 3, .9), "b100": mottle_score(8, 5, .7)}}
    assert failures([row]) == []
    assert len(failures([{**row, "target": "sky-mottle"}])) == 2


def test_canon_half_dark_counts_visible_bytes_and_full_dark_still_checks_fixed_site_p90():
    def score(site, peak, p90, crop_ge8, site_ge8, retained):
        return {
            "diagnostic": {"max": peak, "ge8": crop_ge8, "sites": {site: [0, p90, 0, site_ge8, 0]}},
            "linear": {f"{site}_tail": retained, "flat_y_rms": .95},
        }

    scores = {"d50": score("dark", 12, 0, .3, 2.5, .9), "d100": score("dark", 20, 4, .5, 10, .8),
              "l50": score("light", 5, 2, .1, 0, .9), "l100": score("light", 9, 4, .2, 0, .8)}
    row = {"group": "mono", "title": "Deep shadows", "target": "mono-diagnostic", "scores": scores}
    assert failures([row]) == []
    scores["d50"]["diagnostic"]["ge8"] = .1
    assert len(failures([row])) == 1
    scores["d50"]["diagnostic"]["ge8"] = .3
    scores["d50"]["diagnostic"]["sites"]["dark"][3] = 1.5
    assert len(failures([row])) == 1
    scores["d50"]["diagnostic"]["sites"]["dark"][3] = 2.5
    scores["d100"]["diagnostic"]["sites"]["dark"][1] = 3
    assert len(failures([row])) == 1


def test_streamed_native_endpoint_matches_full_operation(tmp_path, monkeypatch):
    from hdr_finisher.delivery_frames import DeliveryFrame
    from . import review_artifacts

    src = flat(.036, (541, 535))
    src[252:254, 255:257] += .026
    src[470, 500] -= .02
    controls = ad.AdaptiveControls(method="clean_grain", protect_color_edges=True, splotch_size="large")
    model = ad.estimate_adaptive_model(src, workers=1)
    clean = grain.resolve_grain(src, model, controls)
    base = DeliveryFrame.spill(tmp_path / "source.rgb", clean)
    output = DeliveryFrame(tmp_path / "candidate.rgb", src.shape)
    monkeypatch.setattr(review_artifacts, "TILE", 256)
    settings = c.Settings(1, 1, 1, 1)
    run_filter(base, output, "all100", lambda part, origin: c.resolve(part, settings, origin=origin), c.HALO)
    with output.map("r") as image:
        np.testing.assert_allclose(image, c.resolve(clean, settings), rtol=4e-7, atol=2e-8)
    assert max(diff for result in seam_check(clean).values() for diff in result) <= 2e-8


def test_4_aligned_windows_match_join_and_odd_frame_end():
    src = flat(.04, (545, 509))
    rng = np.random.default_rng(147)
    src += rng.normal(0, .0018, src.shape).astype(np.float32)
    src[295, 293] += np.array([.021, .007, -.009], np.float32)
    src[305, 301] -= .023
    box = (244, 244, 333, 333)
    cases = [c.Settings(color=1), c.Settings(mottle=1, mottle_scale=8), c.Settings(light=1),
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


def test_decoded_metrics_report_a_sparse_impulse_when_p99_is_zero(tmp_path):
    from .review_artifacts import decoded_stats, save_pixels

    (tmp_path / "crops").mkdir()
    before = np.full((80, 81, 3), 16, dtype=np.uint8)
    after = before.copy()
    after[16, 20, 2] += 9
    mask = np.zeros(before.shape[:2], bool)
    mask[16, 20] = True
    _, decoded_before = save_pixels(tmp_path, before)
    _, decoded_after = save_pixels(tmp_path, after)
    m = decoded_stats(decoded_before, decoded_after, [~mask, mask, mask, mask])
    assert m["max"] == 9 and m["p99"] == 0
    assert m["ge4"] == m["ge8"] == pytest.approx(100 / mask.size)
    assert m["sites"]["color"] == [9, 9, 100, 100, 9]


def test_signed_dark_samples_keep_real_edges_without_switching_off_cleanup():
    src = flat(.003, noise=.00008)
    src[:, :106] += dye([.0015, .0024])
    src[23:25, 43:45] -= .002
    src[154:156, 60:62] += .002
    src[96:98, 68:70] += dye([.002, -.001])
    dark = c.resolve(src, c.Settings(dark=1))
    light = c.resolve(src, c.Settings(light=1))
    color = c.resolve(src, c.Settings(color=1))
    assert np.min((dark-src)[23:25, 43:45]) > .0002
    assert np.max((light-src)[154:156, 60:62]) < -.0002
    assert np.max(c.length(chroma(color)[96:98, 68:70]-chroma(src)[102,70])) < .001
    assert not c.invariants(src, color)["y_outside_roundoff"]
    for out in (dark, light, color):
        assert not c.invariants(src, out)["new_negatives"]
