"""Bloom map determinism, frame-relative sampling, and CPU delivery identity."""
import numpy as np
import pytest

from hdr_finisher.adjustments import apply_adjustments
from hdr_finisher.bloom import apply_bloom, build_bloom_map
from hdr_finisher.cpu_strips import render_in_strips
from hdr_finisher.models import AdjustmentState, BloomAdjustments, PreviewKind


def picture(height=93, width=1093):
    y, x = np.mgrid[:height, :width]
    background = 0.02 + 0.01 * np.sin(x / 7) ** 2
    lights = ((x > width // 2) & (y < height // 2)) * 2.0
    signal = (background + lights).astype(np.float32)
    return signal[..., None] * np.array([1, 0.63, 0.47], np.float32)


@pytest.mark.parametrize("kind", list(PreviewKind))
def test_bloom_pyramid_is_deterministic_and_keeps_highlight_color(kind):
    image = picture(57, 99)
    recipe = BloomAdjustments(amount=76, threshold=17, radius=65)
    first = build_bloom_map(image, recipe, kind)
    assert first.shape == (29, 50, 3)
    np.testing.assert_array_equal(first, build_bloom_map(image.copy(), recipe, kind))
    np.testing.assert_allclose(first[..., 1], first[..., 0] * 0.63, atol=5e-7)
    np.testing.assert_allclose(first[..., 2], first[..., 0] * 0.47, atol=5e-7)
    assert np.max(first) > 0
    assert not np.array_equal(first, build_bloom_map(image, recipe.model_copy(update={"radius": 0}), kind))
    assert not np.array_equal(first, build_bloom_map(image, recipe.model_copy(update={"threshold": 0}), kind))
    # Threshold and amount have separate jobs. The map is independent of mix.
    off = recipe.model_copy(update={"amount": 0})
    np.testing.assert_array_equal(first, build_bloom_map(image, off, kind))
    assert apply_bloom(image, first, off, kind) is image
    assert apply_bloom(image, first, recipe, kind)[28, 49, 0] > image[28, 49, 0]


@pytest.mark.parametrize(("kind", "linked"), [
    (PreviewKind.HDR, False), (PreviewKind.SDR, False), (PreviewKind.SDR, True),
])
def test_bloom_whole_frame_equals_odd_strips(kind, linked):
    source = picture()
    state = AdjustmentState()
    state.sdr.linked_to_hdr = linked
    branch = state.hdr if kind == PreviewKind.HDR or linked else state.sdr
    branch.bloom = BloomAdjustments(amount=51, threshold=28, radius=70)
    branch.vignette.amount = -30
    whole = apply_adjustments(source, state, kind)
    for budget in (256 * 1024, 512 * 1024):
        strips, report = render_in_strips(source, state, kind, budget_bytes=budget)
        assert report.plan.strip_count > 1
        np.testing.assert_array_equal(strips, whole)
    branch.bloom_section_enabled = False
    assert not np.array_equal(whole, apply_adjustments(source, state, kind))


def test_bloom_is_present_in_bounded_file_delivery(tmp_path):
    source = picture()
    grade = AdjustmentState()
    grade.hdr.bloom.amount = 72
    grade.hdr.vignette.amount = -20
    expected = apply_adjustments(source, grade, PreviewKind.HDR, include_output_highlight_compression=False)
    frame, report = render_in_strips(source, grade, PreviewKind.HDR, budget_bytes=256 * 1024,
                                    delivery_frame_path=tmp_path / "bloom.rgb")
    assert report.plan.strip_count > 1
    with frame.map("r") as pixels:
        np.testing.assert_array_equal(pixels, expected)


def test_cpu_preview_builds_the_map_at_one_size(monkeypatch):
    from hdr_finisher import bloom
    from hdr_finisher.render_cache import SessionRenderCache

    source = picture(135, 1379)
    grade = AdjustmentState()
    grade.hdr.bloom.amount = 72
    cache = SessionRenderCache(source, None)
    maps = []
    build = bloom.build_bloom_map

    def observe(prefix, recipe, lane):
        assert max(prefix.shape[:2]) == 1024
        result = build(prefix, recipe, lane)
        maps.append(result)
        return result

    monkeypatch.setattr(bloom, "build_bloom_map", observe)
    cache.adjusted_frame(grade, PreviewKind.HDR, 512)
    cache.adjusted_frame_in_strips(grade, PreviewKind.HDR, 1379)
    assert len(maps) == 2
    np.testing.assert_array_equal(*maps)
