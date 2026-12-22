"""Bloom map determinism, frame-relative sampling, and CPU delivery identity."""
import numpy as np
import pytest

from hdr_finisher.adjustments import apply_adjustments
from hdr_finisher.bloom import apply_bloom, bloom_level_weights, build_bloom_map
from hdr_finisher.cpu_strips import render_in_strips
from hdr_finisher.models import AdjustmentState, BloomAdjustments, PreviewKind


def test_bloom_radius_moves_light_to_coarser_levels_without_changing_total_weight():
    weights = np.array([bloom_level_weights(radius) for radius in (0, 25, 50, 75, 100)])
    assert np.all(weights >= 0)
    np.testing.assert_allclose(weights.sum(axis=1), 1)
    assert np.all(np.diff(weights @ np.arange(weights.shape[1])) > 0)
    assert weights[0, 0] == weights[0, 1] == weights[0].max()
    assert weights[-1, -1] == weights[-1].max()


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


@pytest.mark.parametrize("crop_left", [0.0, 0.5], ids=["inside-light", "outside-light"])
def test_tight_crop_bloom_keeps_only_lights_in_the_native_crop(tmp_path, crop_left):
    from hdr_finisher.cpu_strips import render_staged_grade
    from hdr_finisher.delivery_frames import DeliveryFrame
    from hdr_finisher.finishing import apply_geometry
    from hdr_finisher.models import CropRectangle
    from hdr_finisher.render_cache import SessionRenderCache

    source = np.full((320, 1800, 3), .025, np.float32)
    source[106:109, 274:277] = 1.8
    source[106:109, 453:456] = 1.8   # Just beyond the first crop's right edge.
    grade = AdjustmentState()
    grade.shared.geometry.crop = CropRectangle(x=crop_left, y=.125, width=.25, height=.28)
    grade.hdr.bloom = BloomAdjustments(amount=100, threshold=20, radius=42)
    fixed = apply_geometry(source, grade.shared.geometry)
    raw = DeliveryFrame.spill(tmp_path / "source.rgb", fixed)
    delivery = render_staged_grade(raw, None, grade, PreviewKind.HDR, tmp_path)
    map_ = SessionRenderCache(source, None)._preview_bloom_map(grade, PreviewKind.HDR, [], 0, None)
    # Main preview resampling is a separate operation. Put both maps over
    # the same native-sized picture to isolate the finished Bloom difference.
    preview = apply_adjustments(source, grade, PreviewKind.HDR, bloom_map=map_,
                                include_output_highlight_compression=False)
    with delivery.map("r") as pixels:
        np.testing.assert_array_equal(preview, pixels)
    if crop_left == 0:
        assert preview[68, 282, 0] > fixed[68, 282, 0] + .002  # Beside, not on, the lamp.
        assert preview[68, 282, 0] > preview[68, 425, 0] + .001
    else:
        np.testing.assert_array_equal(preview, fixed)


def test_noisy_bloom_uses_the_prepared_delivery_source(monkeypatch):
    from types import SimpleNamespace

    from hdr_finisher import app_memory
    from hdr_finisher.bloom import bloom_threshold_linear
    from hdr_finisher.exporters import _clean_grain_guides, _prepared_delivery_source
    from hdr_finisher.models import DenoiseDocumentSettings
    from hdr_finisher.render_cache import SessionRenderCache

    # Test the pixels, not unrelated processes in the test runner's census.
    monkeypatch.setattr(app_memory, "_sample", (0, None))
    monkeypatch.setattr(app_memory, "process_tree", lambda _: [])
    lane = PreviewKind.HDR
    grade = AdjustmentState()
    grade.hdr.bloom = BloomAdjustments(amount=100, threshold=42, radius=43)
    threshold = bloom_threshold_linear(grade.hdr.bloom.threshold, lane)
    rng = np.random.default_rng(179)
    signal = np.full((128, 1291, 3), threshold * .89, np.float32)
    signal[:, 215:1115] += rng.normal(0, threshold * .36, (128, 900, 1)).astype(np.float32)
    settings = DenoiseDocumentSettings()
    settings.enabled = True
    controls = settings.controls
    controls.amount, controls.luminance, controls.color_noise = 1, 1, 1
    cache = SessionRenderCache(signal, None)
    frame = SimpleNamespace(image=signal, render_cache=cache, denoise=settings, adjustments=grade)
    prepared, _, fixed_grade = _prepared_delivery_source(frame, grade, lane)
    reference_frame = SimpleNamespace(**vars(frame))
    reference_frame.denoise = DenoiseDocumentSettings(enabled=True)
    source, _, _ = _prepared_delivery_source(reference_frame, grade, lane)
    from hdr_finisher.adjustments import _resolve_bloom_map
    reference_map = _resolve_bloom_map(source, None, fixed_grade, lane, None, None, cache.color_context, 1., None, None)
    expected = apply_adjustments(prepared, fixed_grade, lane, bloom_map=reference_map, include_output_highlight_compression=False)
    delivery = _clean_grain_guides(frame, grade, lane, cache.color_context)
    np.testing.assert_allclose(delivery["bloom_map"], reference_map, rtol=0, atol=2e-7)
    prepared_map = cache._preview_bloom_map(grade, lane, [], 0, None, denoise_controls=controls, frame=frame)
    untreated_map = cache._preview_bloom_map(grade, lane, [], 0, None)
    actual = apply_adjustments(prepared, fixed_grade, lane, bloom_map=prepared_map, include_output_highlight_compression=False)
    wrong = apply_adjustments(prepared, fixed_grade, lane, bloom_map=untreated_map, include_output_highlight_compression=False)
    np.testing.assert_allclose(actual, expected, rtol=0, atol=2e-7)
    assert np.mean(np.abs(actual[:, 300:1000] - wrong[:, 300:1000])) > .001
