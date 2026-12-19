import itertools

import numpy as np
import pytest

from hdr_finisher.adjustments import (
    GRAIN_DEVELOP_HDR_SCALE, SDR_SCENE_TO_DISPLAY_SCALE, _apply_color_grading, hdr_output_peak_nits,
    apply_adjustments, apply_hdr_output_highlight_compression, _apply_sdr_adjustments_to_reference,
)
from hdr_finisher.color import linear_bt2020_to_acescg, linear_srgb_to_acescg
from hdr_finisher.models import AdjustmentState, HDRAdjustments, SDRAdjustments, PreviewKind, ColorGradingAdjustments
from hdr_finisher.tone import apply_tone, parameters, reference_grey, ZONES


@pytest.mark.parametrize("hdr", [True, False])
def test_zero_is_an_exact_bypass_including_signed_pixels(hdr):
    branch = HDRAdjustments() if hdr else SDRAdjustments()
    pixels = np.array([[[-0.1, 0.0, 0.1], [0.0, 0.0, 0.0], [10.0, 1.0, 0.2]]], np.float32)
    assert apply_tone(pixels, branch, hdr) is pixels


def test_reference_units_and_defaults():
    assert reference_grey(True) == pytest.approx(0.0324)
    assert reference_grey(False) == pytest.approx(0.18 * 100 / 203)
    assert reference_grey(True) * 203 / 0.18 == pytest.approx(36.54)
    assert SDR_SCENE_TO_DISPLAY_SCALE == pytest.approx((100 / 203) / 0.18)
    assert GRAIN_DEVELOP_HDR_SCALE == SDR_SCENE_TO_DISPLAY_SCALE
    assert (HDRAdjustments().highlights_center, HDRAdjustments().highlights_width) == (2.25, 4.5)
    assert (SDRAdjustments().highlights_center, SDRAdjustments().highlights_width) == (1.75, 3.5)


@pytest.mark.parametrize("hdr", [True, False])
@pytest.mark.parametrize("peak", [600, 2000])
def test_local_tone_is_the_global_block_after_local_exposure_contrast(hdr, peak):
    from hdr_finisher.models import LocalGrade
    from hdr_finisher.local_adjustments import _apply_local_grade
    kind = PreviewKind.HDR if hdr else PreviewKind.SDR
    branch = HDRAdjustments() if hdr else SDRAdjustments()
    values = np.geomspace(1e-5, 4, 257).astype(np.float32)
    pixels = np.repeat(values[None, :, None], 3, axis=-1)
    grade = LocalGrade(exposure=.4, contrast=.2, blacks=70, whites=-90,
                       shadows=100, midtones=-60, highlights=80,
                       highlights_center=branch.highlights_center, highlights_width=branch.highlights_width)
    entry = grade.contrast_pivot * np.exp2(
        np.log2(values / grade.contrast_pivot) * np.float32(2 ** grade.contrast) + grade.exposure
    )
    entry = np.repeat(entry[None, :, None], 3, axis=-1)
    for name in ("blacks", "whites", "shadows", "midtones", "highlights", "highlights_center", "highlights_width"):
        setattr(branch, name, getattr(grade, name))
    if hdr:
        branch.highlight_compression_target_nits = peak
    expected = apply_tone(entry, branch, hdr)
    if not hdr:
        from hdr_finisher.adjustments import _apply_white_balance
        from hdr_finisher.color import acescg_to_linear_srgb
        expected = acescg_to_linear_srgb(_apply_white_balance(linear_srgb_to_acescg(expected), 6500, 0))
    expected = np.maximum(expected, 0)
    actual = _apply_local_grade(pixels, grade, kind)
    np.testing.assert_allclose(actual, expected, rtol=3e-6, atol=3e-7)


@pytest.mark.parametrize("reference", [100, 203])
def test_hdr_whites_uses_project_reference_white_without_changing_target(reference):
    branch = HDRAdjustments(whites=-100, highlight_section_enabled=False)
    peak = branch.highlight_compression_target_nits * .18 / reference
    pixels = np.full((1, 1, 3), peak, np.float32)
    result = apply_tone(pixels, branch, True)
    assert np.all((result > pixels * .5) & (result < pixels * .71))
    assert branch.highlight_compression_target_nits == 1000


@pytest.mark.parametrize("strength", [-100, 100])
def test_generated_and_authored_sdr_apply_one_identical_display_linear_block(strength):
    pixels = np.repeat(np.geomspace(1e-5, 3, 257).astype(np.float32)[None, :, None], 3, -1)
    state = AdjustmentState(sdr=SDRAdjustments(blacks=strength, whites=strength,
        shadows=strength, midtones=-strength, highlights=strength))
    expected = apply_tone(pixels, state.sdr, False)
    authored = _apply_sdr_adjustments_to_reference(pixels, state,
        include_grain=False, include_output_highlight_compression=False)
    scene = linear_srgb_to_acescg(pixels) / SDR_SCENE_TO_DISPLAY_SCALE
    placed = apply_adjustments(scene, AdjustmentState(), PreviewKind.SDR,
        include_grain=False, include_output_highlight_compression=False)
    generated = apply_adjustments(scene, state, PreviewKind.SDR,
        include_grain=False, include_output_highlight_compression=False)
    np.testing.assert_allclose(authored, expected, rtol=3e-6, atol=3e-7)
    np.testing.assert_allclose(generated, apply_tone(placed, state.sdr, False), rtol=3e-6, atol=3e-7)


@pytest.mark.parametrize("hdr", [True, False])
def test_blacks_reaches_dark_fabric_without_lifting_middle_grey(hdr):
    branch = HDRAdjustments(blacks=100) if hdr else SDRAdjustments(blacks=100)
    grey = reference_grey(hdr)
    values = grey * np.array([0, 1/64, 1/8, 1/4, 1/2, 1], np.float32)
    pixels = np.repeat(values[None, :, None], 3, axis=-1)
    output = apply_tone(pixels, branch, hdr)
    assert output[0, 0, 0] == pytest.approx(.45 * grey / 8)
    assert output[0, 3, 0] > values[3] * 1.1
    np.testing.assert_array_equal(output[:, 4:], pixels[:, 4:])
    np.testing.assert_array_equal(output[..., 0], output[..., 1])
    branch.blacks = -100
    crushed = apply_tone(pixels, branch, hdr)
    assert np.all(crushed[:, :2] == 0)
    assert 0 < crushed[0, 3, 0] < values[3] * .9


@pytest.mark.parametrize("hdr", [True, False])
@pytest.mark.parametrize("strength,gain", [(-100, .5), (100, 2)])
def test_whites_reaches_diffuse_white_and_preserves_hdr_separation(hdr, strength, gain):
    branch = HDRAdjustments(whites=strength) if hdr else SDRAdjustments(whites=strength)
    white = reference_grey(hdr) / .18
    values = white * np.array([.18, .36, .8, 1, .18 * 2**3.25, 5, 64], np.float32)
    pixels = np.repeat(values[None, :, None], 3, axis=-1)
    output = apply_tone(pixels, branch, hdr)
    np.testing.assert_array_equal(output[:, :2], pixels[:, :2])
    shifts = np.log2(output[0, 2:4, 0] / values[2:4]) * np.sign(strength)
    assert .4 < shifts[0] < shifts[1] < 1
    assert shifts[1] > .7
    np.testing.assert_allclose(output[:, 4], pixels[:, 4] * gain, rtol=1e-6)
    np.testing.assert_allclose(output[:, 6], pixels[:, 6] * np.sqrt(gain), rtol=1e-6)
    assert np.all(np.diff(output[0, :, 0]) > 0)
    if hdr:
        for peak in (600, 2000, 4000):
            branch.highlight_compression_target_nits = peak
            np.testing.assert_array_equal(apply_tone(pixels, branch, hdr), output)


@pytest.mark.parametrize("hdr", [True, False])
def test_frozen_luminance_weights_combine_in_stops_and_preserve_colour(hdr):
    cls = HDRAdjustments if hdr else SDRAdjustments
    grey = reference_grey(hdr)
    pixels = (np.geomspace(grey / 4, 2, 129)[:, None] * np.array([[-.1, 1, .3]])).astype(np.float32)[None]
    recipe = dict(shadows=20, midtones=-25, highlights=40, whites=35)
    gains = [apply_tone(pixels, cls(**{name: value}), hdr) / pixels for name, value in recipe.items()]
    actual = apply_tone(pixels, cls(**recipe), hdr)
    np.testing.assert_allclose(actual, pixels * np.prod(gains, axis=0), rtol=2e-6, atol=1e-8)
    np.testing.assert_allclose(actual[..., 0], -.1 * actual[..., 1], rtol=2e-6)
    # Equal luminance, very different channel peaks.
    blue = .0536895 if hdr else .0722
    pair = np.array([[[grey]*3, [0., 0., grey / blue]]], np.float32)
    np.testing.assert_array_equal(apply_tone(pair, cls(whites=100), hdr), pair)


@pytest.mark.parametrize("hdr", [True, False])
def test_default_zone_strengths_and_custom_centres(hdr):
    cls = HDRAdjustments if hdr else SDRAdjustments
    for zone, expected in zip(ZONES, (1.3, 1.2, 1.2 if hdr else 1.05)):
        branch = cls(**{zone: 100})
        center = reference_grey(hdr) * 2 ** getattr(branch, zone + "_center")
        pixels = np.full((1, 1, 3), center, np.float32)
        np.testing.assert_allclose(apply_tone(pixels, branch, hdr), pixels * 2 ** expected, rtol=1e-6)
        setattr(branch, zone + "_center", 6.)
        np.testing.assert_array_equal(apply_tone(pixels, branch, hdr), pixels)
        bright = np.full_like(pixels, reference_grey(hdr) * 64)
        np.testing.assert_allclose(apply_tone(bright, branch, hdr), bright * 2 ** expected, rtol=1e-6)


@pytest.mark.parametrize("peak", [2000, 3200, 5000, 10000])
def test_raising_whites_lifts_cloud_and_reflection_through_peak_fit(peak):
    state = AdjustmentState(hdr=HDRAdjustments(highlight_section_enabled=True,
        highlight_compression_mode="peak_fit", highlight_compression_start_nits=800,
        highlight_compression_target_nits=1000, highlight_compression_peak_detail=35))
    pixels = np.repeat((np.array([203, 600, 1400, peak], np.float32) * .18 / 203)[None, :, None], 3, -1)
    samples = []
    for amount in (0, 25, 50, 75, 100):
        state.hdr.whites = amount
        output = apply_hdr_output_highlight_compression(apply_tone(pixels, state.hdr, True), state)
        samples.append(output[0, :3, 0])
        assert np.max(hdr_output_peak_nits(output, 203)) <= 1000
    assert np.all(np.diff(samples, axis=0) > 0)


@pytest.mark.parametrize("hdr", [True, False])
def test_combined_limiter_on_fixed_colour_rays_and_parameter_extremes(hdr):
    reference = reference_grey(hdr)
    values = np.geomspace(reference / 1024, 16, 4097).astype(np.float32)
    colours = np.array([[1, 1, 1], [1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [0, 1, 1], [1, 0, 1], [1, .1, .01]], np.float32)
    if hdr:
        colours = linear_bt2020_to_acescg(colours.reshape(1, -1, 3))[0]
    luma_weights = np.array([0.2722287, 0.6740818, 0.0536895] if hdr else [0.2126, 0.7152, 0.0722])
    for strengths in itertools.product((-100, 100), repeat=3):
        for width in (0.5, 4, 24):
            branch = HDRAdjustments() if hdr else SDRAdjustments()
            branch.blacks, branch.whites = strengths[0], strengths[2]
            for zone, strength, center in zip(ZONES, strengths, (-3.5, 0, 3)):
                setattr(branch, zone, strength)
                setattr(branch, zone + "_width", width)
                setattr(branch, zone + "_center", center)
            pixels = values[None, :, None] * colours[:, None, :]
            output = apply_tone(pixels, branch, hdr)
            source_luma, output_luma = (pixels * luma_weights).sum(-1), (output * luma_weights).sum(-1)
            slope = np.diff(output_luma) / np.diff(source_luma)
            unclipped = (np.all(output[:, 1:] > 0, axis=-1)
                & np.all(output[:, :-1] > 0, axis=-1)
                & (source_luma[:, :-1] > parameters(branch, hdr)[4] / 32))
            assert np.min(slope) >= -1e-5, (hdr, strengths, width, np.min(slope))
            assert np.min(slope[unclipped]) >= 0.099, (hdr, strengths, width)
            assert 0 < parameters(branch, hdr)[3] <= 1


def test_whites_does_not_raise_the_final_hdr_ceiling():
    pixels = np.repeat(np.geomspace(1e-5, 30, 512).astype(np.float32)[None, :, None], 3, -1)
    for mode in ("fixed_cap", "peak_fit", "soft_ceiling", "clip"):
        state = AdjustmentState(hdr=HDRAdjustments(whites=100, blacks=50, shadows=50, highlight_section_enabled=True, highlight_compression_mode=mode))
        toned = apply_adjustments(pixels, state, PreviewKind.HDR, include_output_highlight_compression=False)
        output = apply_hdr_output_highlight_compression(toned, state)
        assert np.max(hdr_output_peak_nits(output, 203)) <= 1000


@pytest.mark.parametrize("balance", [-100, 0, 100])
@pytest.mark.parametrize("blending", [0, 50, 100])
def test_wheel_ranges_are_equal_relative_to_reference_white(balance, blending):
    grading = ColorGradingAdjustments(balance=balance, blending=blending)
    grading.shadows.luminance_ev = .7
    grading.midtones.luminance_ev = -.4
    grading.highlights.luminance_ev = .9
    ramp = np.repeat(np.geomspace(1e-4, 16, 513).astype(np.float32)[None, :, None], 3, -1)
    hdr = _apply_color_grading(ramp * .18, grading, PreviewKind.HDR) / .18
    sdr = _apply_color_grading(ramp * (100 / 203), grading, PreviewKind.SDR) / (100 / 203)
    np.testing.assert_allclose(hdr, sdr, rtol=2e-6, atol=1e-7)
