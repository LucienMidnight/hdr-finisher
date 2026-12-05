"""Global pointwise/Feather behaviour and unchanged Local Hue masks."""
import numpy as np
import pytest
from hdr_finisher.hsl import HSLRange, HSLRecipe, apply_recipes, apply_stage, from_lab, selection
from hdr_finisher.hsl_selection import geometry, prepare, select, select_hue
from hdr_finisher.models import MaskLeaf


def _noisy_yellow(h=64, w=96, seed=12):
    rng = np.random.default_rng(seed)
    lab = np.zeros((h, w, 3), np.float32)
    lab[..., 0] = .6
    angle = np.radians(109 + rng.normal(0, 18, (h, w)))
    lab[..., 1] = .12 * np.cos(angle)
    lab[..., 2] = .12 * np.sin(angle)
    return from_lab(lab).astype(np.float32)


def test_hue_controls_are_only_an_adapter():
    rng=np.random.default_rng(12)
    lab=np.zeros((37,65,3),np.float32)
    lab[...,0]=.6
    lab[...,1:]=rng.normal(0,.08,(37,65,2))
    fields=prepare(from_lab(lab))
    leaf=MaskLeaf(type="hue_range",hue_center=109,hue_width=24,
                  hue_smoothness=41,saturation_floor=.04)
    global_weight=select(fields,[HSLRange(center=109,width=24,feather=41)],.04)
    np.testing.assert_array_equal(select_hue(fields,leaf),global_weight)


def test_unsampled_hue_is_empty_without_changing_preparation():
    fields=prepare(np.ones((17,19,3),np.float32))
    before=fields.chroma.copy()
    leaf=MaskLeaf(type="hue_range",hue_center=None)
    assert not select_hue(fields,leaf).any()
    np.testing.assert_array_equal(fields.chroma,before)


def test_subtraction_excludes_the_included_range():
    lab=np.empty((29,31,3),np.float32)
    lab[...,:]=[.6,-.04,.12]
    fields=prepare(from_lab(lab))
    include=HSLRange(center=109,width=24,feather=41)
    weight=select(fields,[include,include.model_copy(update={"subtract":True})])
    assert not weight.any()


def test_signed_hdr_fields_remain_finite_and_do_not_modify_rgb():
    rgb=np.random.default_rng(8).uniform(-.1,12,(19,33,3)).astype(np.float32)
    original=rgb.copy()
    weight=select(prepare(rgb),[HSLRange(center=350,width=60,feather=20)])
    assert np.isfinite(weight).all()
    assert ((weight>=0)&(weight<=1)).all()
    np.testing.assert_array_equal(rgb,original)


def test_a_tile_with_the_declared_halo_matches_the_whole_frame():
    rgb = _noisy_yellow(90, 140)
    ranges = [HSLRange(center=109, width=15, feather=21)]
    for scale in (1, .5, .3):
        whole = select(prepare(rgb, scale), ranges)
        reach = geometry(scale).reach
        x, y, w, h = 47, 31, 40, 25
        x0, y0 = x - reach, max(0, y - reach)
        tile = select(prepare(rgb[y0:y + h + reach, x0:x + w + reach], scale, (x0, y0), frame_width=rgb.shape[1]), ranges)
        np.testing.assert_allclose(tile[y - y0:y - y0 + h, x - x0:x - x0 + w], whole[y:y + h, x:x + w], atol=1e-6)


def test_shared_selection_removes_speckle_that_pointwise_selection_shows():
    rgb = _noisy_yellow()
    ranges = [HSLRange(center=109, width=15, feather=21)]
    pointwise = selection(rgb, ranges)[0][8:-8, 8:-8]
    shared = select(prepare(rgb), ranges)[8:-8, 8:-8]
    assert pointwise.std() > .2 and shared.std() < .02 and shared.mean() > .9


def test_sharp_global_selection_preserves_colour_edges_and_protects_noisy_black():
    # Equal relative chroma but very different signal. A bright yellow pixel
    # selects even when surrounded by an excluded hue. Deep noise does not.
    lab = np.tile([.50, .10, 0], (9, 13, 1))
    lab[4, 6] = [.50, 0, .10]
    lab[4, 7] = [.005, 0, .001]
    rgb = from_lab(lab).astype(np.float32)
    lift = HSLRecipe(ranges=[HSLRange(center=90, width=15, feather=21)], luminance=1)
    assert apply_stage(rgb, [HSLRecipe(ranges=lift.ranges)], "sdr") is rgb
    out = apply_stage(rgb, [lift], "sdr")
    expected = rgb.copy()
    expected[4, 6] *= 2
    np.testing.assert_allclose(out, expected, atol=1e-7)
    np.testing.assert_array_equal(out[4:5], apply_stage(rgb[4:5], [lift], "sdr"))


def test_half_grid_fit_reconstructs_at_the_native_brightness_edge():
    from hdr_finisher.hsl_selection import prepare_fields

    # The brightness edge sits inside a 2x2 cell, away from the centre of
    # either lattice. Only evaluation with the native guide can snap to it.
    ab = np.tile([0., .2], (33, 97, 1)).astype(np.float32)
    ab[:, 49:] = [.2, 0.]
    guide = np.full((33, 97), -2., np.float32)
    guide[:, 49:] = .5
    prepared = prepare_fields(ab, guide)
    ranges = [HSLRange(center=90, width=25, feather=18)]
    fitted = select(prepared, ranges)
    smoothed = select(prepared, ranges, edge_detail=0)
    native = fitted[:, 48] - fitted[:, 49]
    unfitted = smoothed[:, 48] - smoothed[:, 49]
    assert native.min() > 2 * unfitted.max()
    assert fitted.dtype == np.float32
    np.testing.assert_array_equal(fitted, select(prepared, ranges, edge=0, edge_feather=0, edge_detail=50))


def test_multiscale_hsl_odd_frames_and_alternate_origins_are_exact():
    from hdr_finisher.hsl_selection import prepare_fields

    rng = np.random.default_rng(26)
    ab = rng.normal([.07, .08], .05, (313, 357, 2)).astype(np.float32)
    guide = rng.normal(-1., .8, ab.shape[:2]).astype(np.float32)
    ranges = [HSLRange(center=55, width=24, feather=25),
              HSLRange(center=105, width=12, feather=12, subtract=True)]
    for scale in (1., .75, .11):
        prepared = prepare_fields(ab, guide, scale)
        for feather, level in ((0, 0), (4, 4), (16, 4), (24, 4), (24.25, 8), (48, 8)):
            controls = dict(edge=-3.25, edge_feather=feather)
            geo = geometry(scale, **controls)
            assert (geo.fit_scale, geo.feather_scale) == (2, level)
            assert geo.feather_taps <= 16
            whole = select(prepared, ranges, **controls)
            for x, y in ((140, 140), (141, 143), (ab.shape[1] - 15, ab.shape[0] - 11)):
                x0, y0 = x - geo.reach, y - geo.reach
                x1, y1 = min(ab.shape[1], x + 15 + geo.reach), min(ab.shape[0], y + 11 + geo.reach)
                tile = prepare_fields(ab[y0:y1, x0:x1], guide[y0:y1, x0:x1], scale, (x0, y0), frame_width=ab.shape[1])
                cropped = select(tile, ranges, **controls)
                np.testing.assert_array_equal(cropped[y-y0:y-y0+11, x-x0:x-x0+15], whole[y:y+11, x:x+15])


def test_multiscale_hsl_keeps_constant_tiny_images_at_reduced_scale():
    from hdr_finisher.hsl_selection import prepare_fields

    ranges = [HSLRange(center=90, width=16, feather=22)]
    for shape in ((1, 1), (1, 3), (5, 1), (3, 7)):
        guide = np.full(shape, -8., np.float32)
        ab = np.broadcast_to(np.array([0., .2], np.float32), shape + (2,))
        prepared = prepare_fields(ab, guide, .09, (3, 5))
        for edge, feather in ((0, 0), (-2.5, 4), (4, 48)):
            coverage = select(prepared, ranges, edge=edge, edge_feather=feather, edge_detail=100)
            assert coverage.shape == shape
            np.testing.assert_allclose(coverage, 1., atol=1e-6)


def test_edge_grows_and_shrinks_and_feather_smooths():
    from hdr_finisher.hsl_selection import prepare_fields
    ab=np.zeros((64,128,2),np.float32)
    ab[:]=[.2,0];ab[:,40:88]=[0,.2]
    prepared=prepare_fields(ab,np.zeros((64,128),np.float32))
    ranges=[HSLRange(center=90,width=15,feather=10)]
    base=select(prepared,ranges)
    grow=select(prepared,ranges,edge=3)
    shrink=select(prepared,ranges,edge=-3)
    assert grow.sum()>base.sum()>shrink.sum()
    feather=select(prepared,ranges,edge_feather=6)
    assert np.abs(np.diff(feather,axis=1)).max()<np.abs(np.diff(base,axis=1)).max()
    # Global HSL's extended values keep widening the fade, not clipping
    # to the former 16-pixel maximum.
    slopes = []
    for amount in (0, 16, 32, 64):
        recipe=HSLRecipe(ranges=ranges,edge_feather=amount)
        weights=select(prepared,recipe.ranges,edge_feather=recipe.edge_feather)
        slopes.append(np.abs(np.diff(weights,axis=1)).max())
    assert all(next_slope < slope for slope,next_slope in zip(slopes,slopes[1:]))


def test_feather_spreads_the_grow_result_past_neutral_and_subtracted_hue_ceilings():
    # A dark selection interrupted by a neutral stripe and a subtracted hue.
    lab = np.tile([.12, 0., .035], (65, 321, 1)).astype(np.float32)
    lab[:, 100:130, 1:] = 0
    lab[:, 190:220, 1:] = [.035, 0]
    ranges = [HSLRange(center=90, width=45, feather=10),
              HSLRange(center=0, width=25, feather=10, subtract=True)]
    prepared = prepare(from_lab(lab))
    for edge in (-3, 8):
        unfeathered = select(prepared, ranges, edge=edge)
        assert not unfeathered[:, 115].any()
        assert not unfeathered[:, 205].any()
        feathered = select(prepared, ranges, edge=edge, edge_feather=64)
        assert np.abs(np.diff(feathered, axis=1)).max() < np.abs(np.diff(unfeathered, axis=1)).max()
        assert feathered[:, [115, 205]].min() > .3


def test_hsl_luminance_reaches_feathered_neutrals_but_hue_and_uniformity_do_not_tint_them():
    lab = np.tile([.12, 0., .035], (45, 200, 1)).astype(np.float32)
    lab[:, 90:110, 1:] = 0
    rgb = from_lab(lab).astype(np.float32)
    ranges = [HSLRange(center=90, width=20, feather=10)]
    lift = HSLRecipe(ranges=ranges, edge_feather=64, luminance=1)
    from hdr_finisher.hsl_selection import blur_feather

    sharp = selection(rgb, ranges, global_hsl=True)[0]
    coverage = blur_feather(sharp, 64)
    adjusted = apply_stage(rgb, [lift], "sdr", selection_map=(coverage,))
    neutral = (slice(None), slice(98, 102))
    assert coverage[neutral].min() > .4
    np.testing.assert_allclose(adjusted[neutral], rgb[neutral] * (1 + coverage[neutral][..., None]), atol=1e-7)
    # Feather extends the mask but never dilutes a full-strength native pixel.
    np.testing.assert_array_equal(adjusted[:, :90], apply_stage(rgb, [lift], "sdr")[:, :90])
    chroma_only = HSLRecipe(ranges=ranges, edge_feather=64, hue=90, saturation=100, uniformity=100)
    adjusted = apply_stage(rgb, [chroma_only], "sdr", selection_map=(coverage,))
    np.testing.assert_allclose(adjusted[neutral], rgb[neutral], atol=1e-7)


def test_only_local_hue_masks_save_the_old_spatial_controls():
    leaf = MaskLeaf(type="hue_range", hue_center=109, edge=-3, edge_feather=6, edge_detail=75)
    restored = MaskLeaf.model_validate_json(leaf.model_dump_json())
    expected = prepare(_noisy_yellow())
    np.testing.assert_array_equal(select_hue(expected, restored), select_hue(expected, leaf))
    recipe = HSLRecipe.model_validate(leaf.model_dump(include={"edge", "edge_feather", "edge_detail"}))
    assert recipe.edge_feather == 6
    assert "edge" not in recipe.model_dump() and "edge_detail" not in recipe.model_dump()


def test_wide_hsl_frame_map_matches_the_same_pixels_in_odd_regions():
    from hdr_finisher.hsl_selection import sample_frame_map
    from hdr_finisher.models import PreviewKind

    rng = np.random.default_rng(32)
    field = rng.random((37, 53), dtype=np.float32)
    frame_shape = (257, 409)
    rgb = _noisy_yellow(*frame_shape)
    recipe = HSLRecipe(ranges=[HSLRange(center=109, width=24, feather=21)],
                       saturation=40, edge_feather=48)
    maps = (field,)
    expected_weight = sample_frame_map(field, frame_shape, frame_shape, (0, 0))
    assert np.ptp(expected_weight) > .8
    full = apply_stage(rgb, [recipe], PreviewKind.SDR, selection_map=maps)
    assert np.max(np.abs(full - rgb)) > .01
    for x, y, w, h in ((0, 0, 77, 39), (117, 123, 67, 131), (297, 207, 112, 50)):
        patch = rgb[y:y + h, x:x + w]
        partial = apply_stage(patch, [recipe], PreviewKind.SDR,
                              selection_map=maps, selection_origin=(x, y), frame_shape=frame_shape)
        np.testing.assert_array_equal(partial, full[y:y + h, x:x + w])


def _wide_hsl_case(lane):
    from hdr_finisher.color import linear_srgb_to_acescg
    from hdr_finisher.models import AdjustmentState

    settings = AdjustmentState()
    settings.sdr.linked_to_hdr = False
    branch = getattr(settings, lane.value)
    branch.hsl_section_enabled = True
    channel = next(channel for channel in branch.hsl.channels if channel.id == "yellow")
    channel.recipe = HSLRecipe(ranges=[HSLRange(center=109, width=24, feather=21)],
                               luminance=.8, opacity=.71, edge_feather=48)
    x = np.linspace(0, 1, 4097, dtype=np.float32)[None, :]
    y = np.linspace(0, 1, 103, dtype=np.float32)[:, None]
    hue = np.deg2rad(109 + 58*np.sin(13*x + y) + 8*np.cos(71*x))
    lab = np.stack((.46 + .21*x + .07*np.sin(10*y + 20*x), .14*np.cos(hue), .14*np.sin(hue)), axis=-1)
    pixels = linear_srgb_to_acescg(from_lab(lab)).astype(np.float32)
    pixels *= .35 + 2*x[..., None]
    return pixels, settings, channel.recipe


def test_preview_and_native_delivery_share_the_map_after_crop_and_flip():
    from hdr_finisher.finishing import apply_geometry
    from hdr_finisher.hsl_selection import build_frame_maps
    from hdr_finisher.preview import downsample_image
    from hdr_finisher.models import PreviewKind
    from hdr_finisher.render_cache import SessionRenderCache

    pixels, settings, _ = _wide_hsl_case(PreviewKind.HDR)
    geometry = settings.shared.geometry
    geometry.crop = geometry.crop.model_copy(update={"x": .27, "width": .5, "y": .04, "height": .9})
    geometry.flip_horizontal = geometry.flip_vertical = True
    cache = SessionRenderCache(pixels, None)
    preview = cache._preview_hsl_map(settings, PreviewKind.HDR, cache.source_epoch, None)
    strip_delivery = build_frame_maps(pixels, None, settings, PreviewKind.HDR, cache.color_context, 1,
                                      geometry_fixed=False)
    fixed = apply_geometry(pixels, geometry)
    full_delivery = build_frame_maps(fixed, None, settings, PreviewKind.HDR, cache.color_context, 1)
    gpu_source, _, _ = cache.compact_hsl_source(PreviewKind.HDR, settings, lambda: True)
    np.testing.assert_array_equal(gpu_source, downsample_image(fixed, 1024, bounded=True))
    assert preview[0].shape == (46, 1024)
    assert np.ptp(preview[0]) > .1
    np.testing.assert_array_equal(preview[0], strip_delivery[0])
    np.testing.assert_array_equal(preview[0], full_delivery[0])
    # Small post-crop frames still feather, on their native grid.
    geometry.crop = geometry.crop.model_copy(update={"x": .25, "width": .25})
    small, = cache._preview_hsl_map(settings, PreviewKind.HDR, cache.source_epoch, None)
    assert small.shape == apply_geometry(pixels, geometry).shape[:2]


def test_clean_grain_preview_builds_wide_hsl_from_the_delivery_base(monkeypatch):
    from types import SimpleNamespace
    from hdr_finisher import app_memory
    from hdr_finisher.exporters import _prepared_delivery_source
    from hdr_finisher.hsl_selection import build_frame_maps
    from hdr_finisher.models import DenoiseDocumentSettings, PreviewKind
    from hdr_finisher.render_cache import SessionRenderCache

    monkeypatch.setattr(app_memory, "_sample", (0, None))
    monkeypatch.setattr(app_memory, "process_tree", lambda _: [])
    lane = PreviewKind.HDR
    pixels, settings, recipe = _wide_hsl_case(lane)
    pixels += np.random.default_rng(5).normal(0, .027, pixels.shape).astype(np.float32)
    settings.shared.geometry.crop.width = .59
    settings.shared.geometry.flip_horizontal = True
    denoise = DenoiseDocumentSettings(**{"enabled": True, "controls": {"amount": .9, "splotch_size": "large"}})
    cache = SessionRenderCache(pixels, None)
    session = SimpleNamespace(image=pixels, sdr_reference_image=None, render_cache=cache, denoise=denoise)

    def maps():
        preview, = cache._preview_hsl_map(settings, lane, cache.source_epoch, None,
                                          denoise_controls=denoise.controls)
        source, reference, grade = _prepared_delivery_source(session, settings, lane)
        delivered, = build_frame_maps(source, reference, grade, lane, cache.color_context, 1)
        np.testing.assert_array_equal(preview, delivered)
        return preview

    original = maps()
    assert np.ptp(original) > .4, "wide Feather must actually select pixels"
    on = cache.adjusted_frame(settings, lane, 640, denoise_controls=denoise.controls)
    neutral = settings.model_copy(deep=True)
    neutral.hdr.hsl_section_enabled = False
    off = cache.adjusted_frame(neutral, lane, 640, denoise_controls=denoise.controls)
    assert np.max(np.abs(on - off)) > .05, "the same CPU renderer applies the wide HSL edit"
    recipe.edge_feather = 64
    assert np.max(np.abs(maps() - original)) > .01
    changed_source = pixels[:, ::-1].copy()
    cache.replace_source(changed_source, None)
    session.image = changed_source
    assert np.max(np.abs(maps() - original)) > .1


@pytest.mark.parametrize("tight_crop", [False, True], ids=["small-original", "tight-crop"])
def test_clean_grain_feather_keeps_the_small_prepared_picture_readable(monkeypatch, tight_crop):
    from hdr_finisher import app_memory, hsl_selection
    from hdr_finisher.finishing import geometry_output_dimensions
    from hdr_finisher.models import DenoiseDocumentSettings, PreviewKind
    from hdr_finisher.render_cache import SessionRenderCache

    monkeypatch.setattr(app_memory, "admit", lambda *args, **kwargs: {"granted": True})
    lane = PreviewKind.HDR
    pixels, settings, recipe = _wide_hsl_case(lane)
    if tight_crop:
        settings.shared.geometry.crop = settings.shared.geometry.crop.model_copy(
            update={"x": .2, "width": .15, "y": .1, "height": .8})
    else:
        pixels = pixels[:, ::6].copy()
    pixels += np.random.default_rng(5).normal(0, .027, pixels.shape).astype(np.float32)
    denoise = DenoiseDocumentSettings(**{"enabled": True, "controls": {"amount": .9}})
    cache = SessionRenderCache(pixels, None)

    build_maps = hsl_selection.build_frame_maps

    def read_prepared_picture(source, *args, **kwargs):
        # Fail before reading freed pages, which would terminate the test process.
        if isinstance(source, np.memmap) and source._mmap.closed:
            raise AssertionError("The picture passed to HSL Feather is already closed")
        return build_maps(source, *args, **kwargs)

    monkeypatch.setattr(hsl_selection, "build_frame_maps", read_prepared_picture)
    preview, = cache._preview_hsl_map(settings, lane, cache.source_epoch, None,
                                      denoise_controls=denoise.controls)
    width, height = geometry_output_dimensions(pixels.shape[1], pixels.shape[0], settings.shared.geometry)
    assert max(width, height) <= hsl_selection.FRAME_MAP_EDGE
    assert preview.shape == (height, width)
    assert np.isfinite(preview).all()
    assert np.ptp(preview) > .4
    recipe.edge_feather = 64
    changed, = cache._preview_hsl_map(settings, lane, cache.source_epoch, None,
                                      denoise_controls=denoise.controls)
    assert np.max(np.abs(preview - changed)) > .01


def test_small_clean_grain_selection_reserves_native_work_and_reuses_a_warm_map(monkeypatch):
    from types import SimpleNamespace
    from fastapi import HTTPException
    import os
    import pytest
    from hdr_finisher import app_memory, denoise_adaptive, main
    from hdr_finisher.hsl_sampling import HSLSampleRequest
    from hdr_finisher.models import DenoiseDocumentSettings, PreviewKind
    from hdr_finisher.render_cache import SessionRenderCache

    pixels, settings, recipe = _wide_hsl_case(PreviewKind.HDR)
    cache = SessionRenderCache(pixels, None)
    session = SimpleNamespace(edit_revision=0, image=pixels, render_cache=cache)
    controls = DenoiseDocumentSettings(**{"enabled": True, "controls": {"amount": .9}}).controls
    request = HSLSampleRequest(lane="hdr", points=[{"x": .5, "y": .5}], adjustments=settings,
                               edit_revision=0, long_edge=640, selection_recipe=recipe, denoise_controls=controls)
    monkeypatch.setattr(main.store, "get", lambda identity: session)
    monkeypatch.setattr(app_memory, "_sample", (0, None))
    monkeypatch.setattr(app_memory, "_reservations", {})
    monkeypatch.setattr(app_memory, "_waiting_until", 0)
    monkeypatch.setattr(app_memory, "system_pressure", lambda: "none")
    room = 1_000_000
    census = []
    def processes(_):
        used = app_memory.CEILING - room
        census.append(used)
        return [{"pid": os.getpid(), "workingSetBytes": used, "chargedBytes": used}]
    monkeypatch.setattr(app_memory, "process_tree", processes)
    estimate = denoise_adaptive.estimate_adaptive_model
    native_samples = []
    def measure(image, *, workers=None):
        if max(image.shape[:2]) > request.long_edge:
            assert workers == 1
            assert 0 < app_memory.snapshot(cached_only=True)["reservedBytes"] <= room
            native_samples.append(image.shape)
        return estimate(image, workers=workers)
    monkeypatch.setattr(denoise_adaptive, "estimate_adaptive_model", measure)

    with pytest.raises(HTTPException) as denied:
        main.hsl_sample("photo", request)
    assert denied.value.status_code == 409
    assert "Waiting for memory" in denied.value.detail
    assert census[-1] == app_memory.CEILING - room
    assert not native_samples and not app_memory._reservations

    room = 800_000_000
    overlay = main.hsl_sample("photo", request)["selection_overlay"]
    assert census[-1] == app_memory.CEILING - room
    assert native_samples == [pixels.shape] and not app_memory._reservations
    room = 1_000_000
    census.clear()
    assert main.hsl_sample("photo", request)["selection_overlay"] == overlay
    assert not census


def test_upstream_exposure_invalidates_hsl_map_and_matches_a_fresh_render():
    from hdr_finisher.models import PreviewKind
    from hdr_finisher.render_cache import SessionRenderCache

    pixels, settings, _ = _wide_hsl_case(PreviewKind.HDR)
    settings.hdr.tone_section_enabled = True
    # Exposure alone can cross the absolute chroma floor, even with fixed hue.
    pixels *= .0001
    cache = SessionRenderCache(pixels, None)
    old = cache._preview_hsl_map(settings, PreviewKind.HDR, cache.source_epoch, None)
    settings.hdr.exposure = -4
    new = cache._preview_hsl_map(settings, PreviewKind.HDR, cache.source_epoch, None)
    fresh_cache = SessionRenderCache(pixels, None)
    fresh = fresh_cache._preview_hsl_map(settings, PreviewKind.HDR, fresh_cache.source_epoch, None)
    assert np.max(np.abs(old[0] - fresh[0])) > .0001
    np.testing.assert_array_equal(new[0], fresh[0])


def test_cpu_show_selection_samples_the_applied_map_at_both_overlay_sizes():
    from base64 import b64decode
    from io import BytesIO
    from PIL import Image
    from hdr_finisher.hsl_sampling import HSLSampleRequest, sample_stage
    from hdr_finisher.hsl_selection import sample_frame_map
    from hdr_finisher.models import PreviewKind
    from hdr_finisher.render_cache import SessionRenderCache

    pixels, settings, recipe = _wide_hsl_case(PreviewKind.SDR)
    cache = SessionRenderCache(pixels, None)
    field, = cache._preview_hsl_map(settings, PreviewKind.SDR, cache.source_epoch, None)
    for edge in (640, 1600):
        request = HSLSampleRequest(lane="sdr", points=[{"x": .5, "y": .5}], adjustments=settings,
                                   edit_revision=0, long_edge=edge, selection_recipe=recipe,
                                   selection_rect={"x": .29, "y": .18, "width": .35, "height": .6})
        result = sample_stage(cache, request)
        region = result["selection_region"]
        overlay = np.asarray(Image.open(BytesIO(b64decode(result["selection_overlay"].split(",")[1]))))
        pixels = cache.hsl_stage_input(settings, edge, PreviewKind.SDR)
        shape = pixels.shape[:2]
        origin = (round(region["x"] * shape[1]), round(region["y"] * shape[0]))
        x, y = origin
        h, w = overlay.shape[:2]
        sharp = selection(pixels[y:y+h, x:x+w], recipe.ranges, global_hsl=True)[0]
        soft = sample_frame_map(field, overlay.shape[:2], shape, origin)
        expected = np.rint(np.maximum(sharp, soft)*recipe.opacity*115).astype(np.uint8)
        assert np.ptp(expected) > 10
        np.testing.assert_array_equal(overlay[..., 3], expected)


def test_cpu_show_selection_uses_the_prepared_micro_grain_source(monkeypatch):
    from base64 import b64decode
    from io import BytesIO
    from types import SimpleNamespace
    from PIL import Image
    from hdr_finisher import main
    from hdr_finisher.hsl_sampling import HSLSampleRequest
    from hdr_finisher.models import DenoiseDocumentSettings, PreviewKind
    from hdr_finisher.preview import downsample_image
    from hdr_finisher.render_cache import SessionRenderCache

    pixels, settings, recipe = _wide_hsl_case(PreviewKind.SDR)
    cache = SessionRenderCache(pixels, None)
    session = SimpleNamespace(edit_revision=0, render_cache=cache, sdr_reference_image=None,
                              denoise=DenoiseDocumentSettings(**{"enabled": True,
                                  "controls": {"method": "micro_grain"}}))
    monkeypatch.setattr(main.store, "get", lambda identity: session)
    monkeypatch.setattr(main, "_guard_preview_resources", lambda *_: None)
    # Simulate a Bayer reconstruction which changes the stage's colour, so
    # a stale scene proxy cannot produce the same mask by coincidence.
    prepared = np.full_like(pixels, .18)
    monkeypatch.setattr(cache, "micro_preview_source", lambda frame, controls, edge, *_, **_options:
                        (downsample_image(prepared, edge), ("bayer", controls, edge)))

    for feather in (48, 6):  # Shared wide frame map and ordinary per-proxy selection.
        recipe.edge_feather = feather
        request = HSLSampleRequest(lane="sdr", points=[{"x": .5, "y": .5}], adjustments=settings,
                                   edit_revision=0, long_edge=640, selection_recipe=recipe)

        def alpha():
            response = main.hsl_sample("photo", request)
            return np.asarray(Image.open(BytesIO(b64decode(response["selection_overlay"].split(",")[1]))))[..., 3]

        assert alpha().max() > 20
        request.denoise_controls = session.denoise.controls
        assert not alpha().any()


def test_cropped_micro_grain_uses_the_native_delivery_guide_in_preview_and_show_selection(monkeypatch, tmp_path):
    from base64 import b64decode
    from io import BytesIO
    from types import SimpleNamespace
    from PIL import Image
    from hdr_finisher import denoise_micro_grain
    from hdr_finisher.exporters import _prepared_delivery_source
    from hdr_finisher.hsl_sampling import HSLSampleRequest, sample_stage
    from hdr_finisher.hsl_selection import build_frame_maps, sample_frame_map
    from hdr_finisher.models import DenoiseDocumentSettings, PreviewKind, RawImportSettings
    from hdr_finisher.render_cache import SessionRenderCache

    lane = PreviewKind.SDR
    pixels, settings, recipe = _wide_hsl_case(lane)
    prepared = np.ascontiguousarray(pixels[:102, :4096])  # Complete Bayer cells.
    original = prepared[:, ::-1].copy()
    settings.shared.geometry.crop.x = .12
    settings.shared.geometry.crop.width = .5
    settings.shared.geometry.flip_horizontal = True
    denoise = DenoiseDocumentSettings(**{"enabled": True, "controls": {"method": "micro_grain"}})
    path = tmp_path / "photo.ARW"
    path.touch()
    cache = SessionRenderCache(original, None)
    session = SimpleNamespace(image=original, sdr_reference_image=None, denoise=denoise, source_path=path,
        render_cache=cache, metadata={"raw_development": {"signed_sensor_samples": True}},
        raw_import_settings=RawImportSettings())
    rendered = []

    class Sensor:
        shape = prepared.shape[:2]
        gain = np.float32(1)
        prepared_nbytes = 1024

        def __init__(self, *args, **kwargs):
            pass

        def clear_bayer_cache(self):
            pass

        def render(self, controls, *, cancelled, output=None, workers=None):
            rendered.append(controls)
            if output is None:
                return prepared.copy()
            np.copyto(output, prepared)
            return output

    monkeypatch.setattr(denoise_micro_grain, "MicroGrainSource", Sensor)
    monkeypatch.setattr(denoise_micro_grain, "_recent_source", (None, None))
    controls = denoise.controls
    micro = session, controls
    cache.adjusted_frame(settings, lane, 640, micro_preview=micro)
    preview, = cache._preview_hsl_map(settings, lane, cache.source_epoch, None, micro_preview=micro)
    cached_micro = cache.cached_micro_preview_source(session, controls, 640)
    cached, = cache._preview_hsl_map(settings, lane, cache.source_epoch, None, cached_micro=cached_micro)
    np.testing.assert_array_equal(preview, cached)
    request = HSLSampleRequest(lane=lane, points=[{"x": .5, "y": .5}], adjustments=settings,
                               edit_revision=0, long_edge=640, selection_recipe=recipe, denoise_controls=controls)
    response = sample_stage(cache, request, micro_preview=micro)
    overlay = np.asarray(Image.open(BytesIO(b64decode(response["selection_overlay"].split(",")[1]))))
    sampled = sample_frame_map(preview, overlay.shape[:2], overlay.shape[:2], (0, 0))
    sharp = selection(cache.hsl_stage_input(settings, 640, lane, micro_preview=micro),
                      recipe.ranges, global_hsl=True)[0]
    np.testing.assert_array_equal(overlay[..., 3], np.rint(np.maximum(sharp, sampled) * recipe.opacity * 115).astype(np.uint8))
    recipe.edge_feather = 64
    edited, = cache._preview_hsl_map(settings, lane, cache.source_epoch, None, cached_micro=cached_micro)
    assert np.max(np.abs(preview - edited)) > .01
    assert len(rendered) == 1, "the preview and shared guide come from one Bayer reconstruction"
    source, reference, grade = _prepared_delivery_source(session, settings, lane)
    delivered, = build_frame_maps(source, reference, grade, lane, cache.color_context, 1, geometry_fixed=False)
    assert preview.shape == (51, 1024) and np.ptp(preview) > .1
    np.testing.assert_array_equal(edited, delivered)


def test_bloom_preview_uses_the_shared_wide_feather_coverage(monkeypatch):
    from hdr_finisher.adjustments import apply_adjustments, apply_fixed_source_adjustments
    from hdr_finisher.bloom import BLOOM_SOURCE_LONG_EDGE, bloom_prefix_adjustments, build_bloom_map
    from hdr_finisher.finishing import apply_geometry
    from hdr_finisher.hsl_selection import build_frame_maps
    from hdr_finisher.models import PreviewKind
    from hdr_finisher.preview import downsample_image
    from hdr_finisher.render_cache import SessionRenderCache

    lane = PreviewKind.HDR
    pixels, settings, _ = _wide_hsl_case(lane)
    settings.shared.geometry.crop.width = .5
    settings.hdr.bloom_section_enabled = True
    settings.hdr.bloom.amount = 100
    settings.hdr.bloom.threshold = 0
    settings.hdr.bloom.radius = 25
    cache = SessionRenderCache(pixels, None)
    field = build_frame_maps(pixels, None, settings, lane, cache.color_context, 1, geometry_fixed=False)
    # A fresh selection rebuilt on the canonical prefix now happens to match
    # the shared selection in this fixture. Supply distinguishable coverage
    # to prove both preview paths actually consume the provided field.
    field = tuple(layer * np.float32(.45) for layer in field)
    monkeypatch.setattr(SessionRenderCache, "_preview_hsl_map", lambda *args, **kwargs: field)
    prefix = bloom_prefix_adjustments(settings, lane)
    cropped = apply_geometry(pixels, settings.shared.geometry)
    proxy = downsample_image(cropped, BLOOM_SOURCE_LONG_EDGE)

    def bloom_from(field):
        prefix_pixels = apply_fixed_source_adjustments(proxy, prefix, lane, color_context=cache.color_context,
            source_pixel_scale=BLOOM_SOURCE_LONG_EDGE / cropped.shape[1], hsl_map=field,
            include_grain=False, include_output_highlight_compression=False, apply_output_clamp=False)
        return build_bloom_map(prefix_pixels, settings.hdr.bloom, lane)

    source = downsample_image(pixels, 640)
    correct = bloom_from(field)
    assert np.max(np.abs(correct - bloom_from(None))) > .001, "fixture distinguishes the second selection"
    expected = apply_adjustments(source, settings, lane, color_context=cache.color_context,
                                 source_pixel_scale=640 / pixels.shape[1], hsl_map=field, bloom_map=correct)
    np.testing.assert_array_equal(cache.adjusted_frame(settings, lane, 640), expected)
    actual_strips, _ = SessionRenderCache(pixels, None).adjusted_frame_in_strips(settings, lane, 640)
    np.testing.assert_array_equal(actual_strips, expected)


def test_native_hsl_spools_belong_to_the_desktop_scratch_root(monkeypatch, tmp_path):
    from hdr_finisher import app_memory
    from hdr_finisher.delivery_frames import DeliveryFrame
    from hdr_finisher.models import DenoiseLiveControls, PreviewKind
    from hdr_finisher.render_cache import SessionRenderCache

    scratch = tmp_path / "desktop-proof-scratch"
    monkeypatch.setenv("HDR_FINISHER_PROOF_ROOT", str(scratch))
    monkeypatch.setattr(app_memory, "_sample", (0, None))
    monkeypatch.setattr(app_memory, "process_tree", lambda _: [])
    pixels, settings, _ = _wide_hsl_case(PreviewKind.HDR)
    settings.shared.geometry.straighten_angle = .3
    cache = SessionRenderCache(pixels, None)
    write = DeliveryFrame.write
    written = []

    def observe(frame, bands):
        write(frame, bands)
        assert frame.path.is_relative_to(scratch) and frame.path.stat().st_size > 0
        written.append(frame.path.name)

    monkeypatch.setattr(DeliveryFrame, "write", observe)
    cache.compact_hsl_source(PreviewKind.HDR, settings, lambda: True)
    cache._preview_hsl_map(settings, PreviewKind.HDR, cache.source_epoch, None,
                           denoise_controls=DenoiseLiveControls(method="clean_grain", amount=.9))
    assert written == ["geometry.rgb", "geometry.rgb", "grain.rgb"]
    assert list(scratch.iterdir()) == []
