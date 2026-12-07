"""Pipeline, settings carriers, exact neutral and actual-stage sampling."""
import numpy as np
import pytest

from hdr_finisher.models import AdjustmentState, LocalAdjustment, PreviewKind
from hdr_finisher.adjustments import apply_adjustments
from hdr_finisher.hsl import HSLRange, HSLRecipe
from hdr_finisher.hsl_sampling import HSLSampleRequest, sample_stage
from hdr_finisher.render_cache import SessionRenderCache
from hdr_finisher.sdr_match import _semantic_sdr_translation, _translate_local_grade


@pytest.mark.parametrize("scale", [.05, .2, .5, 1])
@pytest.mark.parametrize("feather", [0, 6, 48])
@pytest.mark.parametrize("position", [(0, 0), (.31, .27), (.8, .8)])
def test_selection_viewport_keeps_whole_frame_coverage(scale, feather, position):
    from hdr_finisher.hsl_sampling import HSLSelectionRect, selection_crop
    from hdr_finisher.hsl import selection
    from hdr_finisher.hsl_selection import blur_feather, sample_frame_map
    pixels = np.random.default_rng(41).uniform(.001, 1, (180, 240, 3)).astype(np.float32)
    ranges = [HSLRange(center=75, width=60, feather=20), HSLRange(center=110, width=12, feather=8, subtract=True)]
    rect = HSLSelectionRect(x=position[0], y=position[1], width=.2, height=.2)
    left, top, right, bottom = selection_crop(pixels.shape, rect)
    whole = selection(pixels, ranges, global_hsl=True)[0]
    actual = selection(pixels[top:bottom, left:right], ranges, global_hsl=True)[0]
    if feather:
        field = blur_feather(whole[::4, ::4], feather * scale)
        whole = np.maximum(whole, sample_frame_map(field, whole.shape, whole.shape, (0, 0)))
        actual = np.maximum(actual, sample_frame_map(field, actual.shape, whole.shape, (left, top)))
    np.testing.assert_array_equal(np.rint(actual * 115).astype(np.uint8),
                                  np.rint(whole[top:bottom, left:right] * 115).astype(np.uint8))


@pytest.mark.parametrize("lane", list(PreviewKind))
def test_viewport_overlay_decodes_to_the_original_overlay_pixels(lane):
    import base64
    from io import BytesIO
    from PIL import Image
    from hdr_finisher.color import linear_srgb_to_acescg
    from hdr_finisher.hsl import from_lab
    from hdr_finisher.hsl_sampling import HSLSelectionRect
    lab = np.empty((150, 210, 3), np.float32)
    lab[..., 0] = np.random.default_rng(15).uniform(.3, .65, lab.shape[:2])
    lab[..., 1:] = [.03, .12]
    lab[:, 101:, 1:] = [-.04, -.12]
    image = linear_srgb_to_acescg(from_lab(lab)).astype(np.float32)
    cache = SessionRenderCache(image, None)
    grade = AdjustmentState()
    recipe = HSLRecipe(ranges=[HSLRange(center=75, width=60)], edge_feather=8)
    request = HSLSampleRequest(lane=lane, adjustments=grade, points=[{"x": .5, "y": .5}],
                               edit_revision=0, selection_recipe=recipe)
    def decode(result):
        return np.asarray(Image.open(BytesIO(base64.b64decode(result['selection_overlay'].split(',')[1]))))
    whole = decode(sample_stage(cache, request))
    request.selection_rect = HSLSelectionRect(x=.3, y=.25, width=.2, height=.2)
    result = sample_stage(cache, request)
    region = result['selection_region']
    left, top = round(region['x'] * whole.shape[1]), round(region['y'] * whole.shape[0])
    actual = decode(result)
    np.testing.assert_array_equal(actual, whole[top:top+actual.shape[0], left:left+actual.shape[1]])
    assert actual.size < whole.size / 4
    request.selection_recipe.opacity = .25
    soft = decode(sample_stage(cache, request))
    assert np.max(actual[..., 3]) > 10
    np.testing.assert_allclose(soft[..., 3], actual[..., 3] * .25, atol=.625)


@pytest.mark.parametrize("lane", list(PreviewKind))
def test_global_stage_cache_reuses_only_the_upstream_recipe(lane):
    from hdr_finisher.hsl_sampling import capture_stage_input
    image = np.random.default_rng(12).uniform(0, 2, (12, 18, 3)).astype(np.float32)
    cache = SessionRenderCache(image, None)
    grade = AdjustmentState()
    branch = getattr(grade, lane.value)
    original = cache.hsl_stage_input(grade, 1000, lane)
    branch.hsl.channels[0].recipe.hue = 40
    branch.film_look.grain_amount = 30
    branch.red_curve = [[0, 0], [.5, .8], [1, 1]]
    assert cache.hsl_stage_input(grade, 1000, lane) is original
    getattr(grade, 'hdr' if lane == PreviewKind.SDR else 'sdr').exposure = 2
    assert cache.hsl_stage_input(grade, 1000, lane) is original
    branch.exposure = .5
    changed = cache.hsl_stage_input(grade, 1000, lane)
    assert changed is not original
    np.testing.assert_array_equal(changed, capture_stage_input(image, grade, lane))
    assert cache.hsl_stage_input(grade, 800, lane) is not changed
    grade.shared.geometry.rotation = 90
    rotated = cache.hsl_stage_input(grade, 1000, lane)
    assert rotated.shape[:2] == image.shape[1::-1]
    cache.replace_source(image * .5, None)
    assert cache.hsl_stage_input(grade, 1000, lane) is not rotated
    cache.trim_memory(0)
    assert not cache._hsl_inputs
    assert cache._retained_bytes_locked() == 0


def test_global_sdr_cache_invalidates_authored_reference_and_highlights():
    image = np.full((12, 18, 3), [.4, .1, .03], np.float32)
    cache = SessionRenderCache(image, image * .5)
    grade = AdjustmentState()
    original = cache.hsl_stage_input(grade, 1000, PreviewKind.SDR)
    grade.sdr.use_authored_base = False
    generated = cache.hsl_stage_input(grade, 1000, PreviewKind.SDR)
    assert generated is not original
    grade.sdr.highlight_compression_start_percent = 30
    assert cache.hsl_stage_input(grade, 1000, PreviewKind.SDR) is not generated


@pytest.mark.parametrize("lane", list(PreviewKind))
def test_clicked_stage_pixel_selects_the_expected_local_hue_mask(lane):
    from hdr_finisher.color import linear_srgb_to_acescg, acescg_to_linear_srgb
    from hdr_finisher.hsl import from_lab, to_lab
    from hdr_finisher.models import MaskExpression, MaskLeaf, MaskPoint

    lab = np.zeros((96, 192, 3), np.float32)
    lab[..., 0] = .6
    for region, hue in [(slice(0, 96), 40), (slice(96, 192), 220)]:
        lab[:, region, 1] = .1 * np.cos(np.radians(hue))
        lab[:, region, 2] = .1 * np.sin(np.radians(hue))
    source = linear_srgb_to_acescg(from_lab(lab).astype(np.float32))
    cache = SessionRenderCache(source, None)
    grade = AdjustmentState()
    point = MaskPoint(x=.25, y=.5)
    stage = cache.hsl_stage_input(grade, 1000, lane)
    expected = acescg_to_linear_srgb(stage) if lane == PreviewKind.HDR else stage
    request = HSLSampleRequest(lane=lane, adjustments=grade, points=[point], edit_revision=0)
    sampled = sample_stage(cache, request)["samples"][0]
    np.testing.assert_allclose(sampled, expected[48, 48], atol=1e-6)
    sample = cache.sample_hue(grade, [point], 1000, lane)
    hue_input = stage if lane == PreviewKind.HDR else linear_srgb_to_acescg(stage)
    sampled_lab = to_lab(acescg_to_linear_srgb(hue_input)[48, 48])
    expected_hue = np.degrees(np.arctan2(sampled_lab[2], sampled_lab[1])) % 360
    assert abs((sample["center"] - expected_hue + 180) % 360 - 180) < 1e-3
    local = LocalAdjustment(mask=MaskExpression(leaf=MaskLeaf(
        type="hue_range", hue_center=sample["center"], hue_width=sample["width"])))
    mask = cache.compiled_local_mask(grade, local, 1000, lane=lane).astype(float) / 255
    assert mask[48, 48] > .95
    assert mask[48, 144] < .01


@pytest.mark.parametrize("lane", list(PreviewKind))
def test_neutral_and_bypass_are_exact_through_global_and_local_pipelines(lane):
    image = np.random.default_rng(3).uniform(-.01, 4, (8, 12, 3)).astype(np.float32)
    grade = AdjustmentState()
    local = LocalAdjustment()
    neutral = apply_adjustments(image, grade, lane, local_adjustments=[local])
    branch = getattr(grade, lane.value)
    branch.hsl_section_enabled = False
    branch.hsl.channels[0].recipe.hue = 60
    local_grade = getattr(local, lane.value + "_grade")
    local_grade.hsl_section_enabled = False
    local_grade.hsl = HSLRecipe(ranges=[HSLRange(center=0, width=180)], hue=60)
    disabled = apply_adjustments(image, grade, lane, local_adjustments=[local])
    np.testing.assert_array_equal(neutral, disabled)
    restored = AdjustmentState.model_validate_json(grade.model_dump_json())
    assert getattr(restored, lane.value).hsl == branch.hsl
    assert not getattr(restored, lane.value).hsl_section_enabled
    assert LocalAdjustment.model_validate_json(local.model_dump_json()) == local


@pytest.mark.parametrize("lane", list(PreviewKind))
def test_picker_captures_before_hsl_curves_and_downstream_grade(lane):
    image = np.full((8, 12, 3), [.4, .08, .03], np.float32)
    cache = SessionRenderCache(image, None)
    grade = AdjustmentState()
    request = HSLSampleRequest(lane=lane, adjustments=grade, points=[{"x": .5, "y": .5}], edit_revision=0)
    before = sample_stage(cache, request)["samples"]
    branch = getattr(grade, lane.value)
    branch.hsl.channels[0].recipe.hue = 70
    branch.red_curve = [[0, 0], [.5, .8], [1, 1]]
    assert sample_stage(cache, request)["samples"] == before
    branch.exposure = 1
    assert sample_stage(cache, request)["samples"] != before
    # Local picker receives its own upstream tonal/WB controls, and samples
    # even a disabled local. Its HSL and downstream curves cannot affect it.
    local = LocalAdjustment(enabled=False)
    request.local_id = local.id
    request.local_adjustments = [local]
    original = sample_stage(cache, request)["samples"]
    local_grade = getattr(local, lane.value + "_grade")
    local_grade.hsl = HSLRecipe(ranges=[HSLRange(center=0, width=180)], hue=120)
    local_grade.red_curve = [[0, 0], [.5, .9], [1, 1]]
    assert sample_stage(cache, request)["samples"] == original
    local_grade.exposure = 1
    assert sample_stage(cache, request)["samples"] != original
    request.selection_recipe = local_grade.hsl
    assert sample_stage(cache, request)["selection_overlay"].startswith("data:image/png;base64,")


def test_match_copies_hsl_without_colour_grading_translation_or_attenuation():
    grade = AdjustmentState()
    grade.hdr.hsl.channels[1].recipe.hue = 45
    grade.hdr.hsl.channels[4].recipe.luminance = .7
    grade.hdr.hsl_section_enabled = False
    sdr = _semantic_sdr_translation(grade, np.full((8, 12, 3), .3, np.float32))
    assert sdr.hsl == grade.hdr.hsl
    assert not sdr.hsl_section_enabled
    sdr.hsl.channels[1].recipe.hue = 1
    assert grade.hdr.hsl.channels[1].recipe.hue == 45
    local = LocalAdjustment().hdr_grade
    local.hsl = HSLRecipe(ranges=[HSLRange(center=355)], hue=55, luminance=.8)
    local.hsl_section_enabled = False
    translated = _translate_local_grade(local, .1)
    assert translated.hsl == local.hsl
    assert not translated.hsl_section_enabled


def test_library_paste_lists_independent_hsl_sections_and_complete_channel_recipes():
    from hdr_finisher.library_paste import LibraryPaste
    from hdr_finisher.models import DenoiseDocumentSettings, RawImportSettings
    grade = {"global_adjustments": AdjustmentState().model_dump(mode="json"),
             "denoise": DenoiseDocumentSettings().model_dump(mode="json"),
             "source": {"raw_import_settings": RawImportSettings().model_dump(mode="json")},
             "local_adjustments": []}
    groups = LibraryPaste.schema(None, grade, grade)
    for lane in ("hdr", "sdr"):
        group = next(g for g in groups if g["id"] == f"{lane}-hsl")
        assert group["label"] == "HSL"
        assert {s["id"] for s in group["settings"]} == {
            f"global_adjustments.{lane}.hsl.channels",
            f"global_adjustments.{lane}.hsl_section_enabled",
        }


@pytest.mark.parametrize("lane,authored,linked", [
    (PreviewKind.HDR, False, False),
    (PreviewKind.SDR, True, False),
    (PreviewKind.SDR, True, True),
])
def test_global_picker_and_selection_use_the_same_denoised_lane(lane, authored, linked):
    from hdr_finisher.denoise_adaptive import AdaptiveControls, estimate_adaptive_model, resolve_adaptive
    from hdr_finisher.models import DenoiseLiveControls

    rng = np.random.default_rng(37)
    source = np.float32([.19, .13, .09]) + rng.normal(0, .04, (112, 144, 3)).astype(np.float32)
    reference = np.float32([.03, .13, .2]) + rng.normal(0, .023, source.shape).astype(np.float32) if authored else None
    grade = AdjustmentState()
    grade.sdr.linked_to_hdr = linked
    controls = DenoiseLiveControls(method="clean_grain", amount=1, color_noise=1, luminance=1)
    recipe = AdaptiveControls(**controls.model_dump())
    uses_reference = lane == PreviewKind.SDR and authored and not linked
    pixels = reference if uses_reference else source
    filtered = resolve_adaptive(pixels, estimate_adaptive_model(pixels), recipe)
    cache = SessionRenderCache(source, reference)
    cleaned = SessionRenderCache(source if uses_reference else filtered, filtered if uses_reference else reference)
    request = HSLSampleRequest(lane=lane, adjustments=grade, points=[{"x": .5, "y": .5}], edit_revision=0)
    original = sample_stage(cache, request)["samples"]
    expected = sample_stage(cleaned, request)["samples"]
    assert original != expected
    request.denoise_controls = controls
    assert sample_stage(cache, request)["samples"] == expected
    hue = 240 if uses_reference else 60
    request.selection_recipe = HSLRecipe(ranges=[HSLRange(center=hue, width=10, feather=10)])
    actual_overlay = sample_stage(cache, request)["selection_overlay"]
    request.denoise_controls = None
    assert actual_overlay == sample_stage(cleaned, request)["selection_overlay"]
    assert actual_overlay != sample_stage(cache, request)["selection_overlay"]


def test_high_iso_cpu_samplers_use_unfiltered_pixels():
    from hdr_finisher import denoise_adaptive as adaptive
    from hdr_finisher.models import DenoiseLiveControls

    image = np.random.default_rng(27).uniform(.01, .8, (64, 96, 3)).astype(np.float32)
    controls = DenoiseLiveControls(method="high_iso")
    cache = SessionRenderCache(image, None)
    grade = AdjustmentState()
    request = HSLSampleRequest(lane=PreviewKind.HDR, adjustments=grade,
                               points=[{"x": .5, "y": .5}], edit_revision=0)
    expected = sample_stage(cache, request)["samples"]
    assert sample_stage(cache, request.model_copy(update={"denoise_controls": controls}))["samples"] == expected
    assert cache.proxy_denoise_filter(grade, 96, controls, epoch=cache.source_epoch, usage="SDR Match") is None
    assert adaptive.resolve_adaptive(image, None, adaptive.AdaptiveControls(method="high_iso")) is image
