"""Output checks for the fixed-scale Clarity curve and stable Peak Fit."""
import numpy as np
import pytest

from backend.hdr_finisher.adjustments import apply_fixed_source_adjustments, hdr_output_transport_signal
from backend.hdr_finisher.detail import apply_detail
from backend.hdr_finisher.models import AdjustmentState, DetailAdjustments, PreviewKind
from backend.hdr_finisher.color_context import nits_to_scene_linear


@pytest.mark.parametrize("phase", range(4))
def test_clarity_preserves_large_steps_without_gating_surfaces(phase):
    x = np.arange(512) - 256 - phase
    image = np.broadcast_to((.1 * np.exp2(2 * (x >= 0)))[None, :, None], (128, 512, 3)).astype(np.float32)
    active = DetailAdjustments(clarity_amount=100)
    out = apply_detail(image, active, PreviewKind.HDR)
    away = (x >= 3) | (x < -3)
    assert np.max(np.abs(np.log2(out[:, away] / image[:, away]))) < .05
    wave = np.sin(2*np.pi*x/40)
    image *= np.exp2(.1 * wave)[None, :, None]
    sl = slice(64, 192)
    out = apply_detail(image, active, PreviewKind.HDR)
    ratio = np.dot(np.log2(out[64, sl, 0]/.1), wave[sl]) / (.1 * np.sum(wave[sl]**2))
    assert 2.0 < ratio < 2.6


@pytest.mark.parametrize("period", (6, 8, 12, 16, 24, 40, 64, 100, 160))
def test_negative_detail_does_not_invert_a_wave(period):
    x = np.arange(768)
    wave = np.sin(2*np.pi*x/period)
    image = np.broadcast_to((.18*np.exp2(.05*wave))[None,:,None], (17,len(x),3)).astype(np.float32)
    out = apply_detail(image, DetailAdjustments(texture_amount=-100, clarity_amount=-100), PreviewKind.HDR)
    sl = slice(128, -128)
    ratio = np.dot(np.log2(out[8,sl,0]/.18), wave[sl]) / (.05 * np.sum(wave[sl]**2))
    assert .08 < ratio <= 1.001


@pytest.mark.parametrize("kind", (PreviewKind.HDR, PreviewKind.SDR))
@pytest.mark.parametrize("measurement", ("maximum", "robust"))
def test_detail_does_not_change_the_automatic_shoulder_outside_its_support(kind, measurement):
    image = np.full((193, 389, 3), .9, np.float32)
    x = np.arange(120)
    image[:, 262:382] = (1.5 * np.exp2(.73*np.sin(x*2*np.pi/32) + .25*np.sin(x*2*np.pi/8)))[None, :, None]
    state = AdjustmentState()
    branch = getattr(state, kind.value)
    branch.highlight_section_enabled = True
    branch.highlight_compression_mode = "peak_fit"
    branch.highlight_compression_peak_measurement = measurement
    if kind == PreviewKind.HDR:
        branch.highlight_compression_target_nits = 950
    off = apply_fixed_source_adjustments(image, state, kind, include_grain=False)
    branch.detail = DetailAdjustments(texture_amount=100, clarity_amount=100)
    on = apply_fixed_source_adjustments(image, state, kind, include_grain=False)
    np.testing.assert_array_equal(on[:, :128], off[:, :128])
    assert np.any(on[:, 270:370] != off[:, 270:370])
    if kind == PreviewKind.HDR:
        assert float(np.max(hdr_output_transport_signal(on))) <= float(np.float32(nits_to_scene_linear(950, 203)))
