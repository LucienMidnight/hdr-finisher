import pytest
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from threading import Barrier, Event

import numpy as np

from hdr_finisher import denoise_adaptive as adaptive, denoise_grain as grain
from hdr_finisher.models import DenoiseDocumentSettings
from tools.perf_prototypes import clean_grain_multiscale as prototype


def test_native_grain_readback_bands_match_whole_image_colour_and_highlights(tmp_path):
    from helpers.grain_native_readback import compare_bands
    from hdr_finisher.delivery_colour import compare_finished_pixels
    from hdr_finisher.delivery_frames import DeliveryFrame
    from hdr_finisher.hdr_ceiling import channel_nits

    rng = np.random.default_rng(81)
    reference = rng.normal(.18, .1, (101, 553, 3)).astype(np.float32)
    candidate = reference.copy()
    # Include differences and peaks in both the first and final partial bands.
    candidate[0, :40] += .02
    candidate[-1, -45:] += .03
    candidate[-1, -1] = 1
    frames = [DeliveryFrame.spill(tmp_path / name, image)
              for name, image in (("first", reference), ("second", candidate))]
    peaks, actual = compare_bands(*frames)
    expected = compare_finished_pixels(reference, candidate, "hdr")
    assert peaks == [float(channel_nits(image).max()) for image in (reference, candidate)]
    assert actual.p999 == expected.p999 and actual.p999 > 0
    assert abs(actual.mean - expected.mean) < 1e-12
    assert actual.passed == expected.passed


def test_clean_grain_delivery_gives_a_waiting_thumbnail_the_next_worker(monkeypatch):
    from hdr_finisher import cpu_budget

    pool = cpu_budget.PriorityCpuPool(1)
    monkeypatch.setattr(cpu_budget, "_cpu_pool", pool)
    monkeypatch.setattr(grain, "logical_cpus", lambda: 1)
    size = adaptive.TILE_SIZE
    source = np.arange(3 * (9 * size + 7), dtype=np.float32).reshape(1, -1, 3)
    started, resume = Event(), Event()
    order = []

    def render(origin):
        _, x = origin
        order.append(x)
        if x == 0:
            started.set()
            assert resume.wait(5)
        return source[:, x:x + size] + 1

    monkeypatch.setattr(grain, "_grain_tile_renderer", lambda *args: render)
    controls = adaptive.AdaptiveControls(method="clean_grain")
    with pool.pool, ThreadPoolExecutor(1) as caller:
        delivery = caller.submit(grain.resolve_grain, source, None, controls)
        try:
            assert started.wait(5)
            thumbnail = pool.submit(lambda: order.append("thumbnail"))
        finally:
            resume.set()
        thumbnail.result(timeout=5)
        np.testing.assert_array_equal(delivery.result(timeout=5), source + 1)
    assert order[:2] == [0, "thumbnail"]


def test_large_clean_grain_delivery_limits_outstanding_tiles_without_changing_pixels(tmp_path, monkeypatch):
    from hdr_finisher import app_memory, exporters

    # Seven real cores, including a partial edge. Move the large-photo boundary
    # to the fixture so this exercises both memory policies on every machine.
    shape = (97, 6 * adaptive.TILE_SIZE + 13, 4)
    source = np.random.default_rng(79).normal(.08, .035, shape).astype(np.float32)
    model = adaptive.AdaptiveNoiseModel(.0003, .00008, 0, ((1., .6, .36, .21, .12),) * 3)
    controls = adaptive.AdaptiveControls(method="clean_grain")
    monkeypatch.setattr(grain, "logical_cpus", lambda: 6)
    monkeypatch.setattr(app_memory, "unified_memory", lambda: True)
    pending = []
    wait = grain.wait

    def observe(futures, **kwargs):
        pending.append(len(futures))
        return wait(futures, **kwargs)

    monkeypatch.setattr(grain, "wait", observe)

    def deliver(name, ram, threshold, expected):
        monkeypatch.setattr(app_memory, "machine_memory", lambda: ram)
        monkeypatch.setattr(app_memory, "LARGE_GRADE_BYTES", threshold)
        pending.clear()
        frame = exporters._resolve_export_denoise(
            source, model, controls, lambda render: exporters._render_mapped(tmp_path / name, render))
        assert max(pending) == expected
        with frame.map("r") as pixels:
            np.testing.assert_array_equal(pixels[..., 3], source[..., 3])
            return pixels.tobytes()

    neo = app_memory.NEO_RAM
    reference = deliver("small.rgb", neo, source.nbytes + 1, 6)
    assert deliver("larger-mac.rgb", neo * 2, source.nbytes, 6) == reference
    assert deliver("neo.rgb", neo, source.nbytes, 3) == reference
    pending.clear()
    assert adaptive.resolve_adaptive(source, model, controls).tobytes() == reference
    assert max(pending) == 6


@pytest.fixture
def split_reference(monkeypatch):
    """Keep the V1-002 subtractive reference measurable for the shadow review."""
    monkeypatch.setattr(grain.denoise_quality, "PREPARED_GRAIN", False)


@pytest.mark.usefixtures("split_reference")
def test_split_clean_grain_at_zero_evenness_matches_variant_a():
    rng = np.random.default_rng(115)
    y, x = np.mgrid[:372, :547].astype(np.float32)
    rgb = np.broadcast_to((.12 + x * .0006 - y * .0007)[..., None], (*x.shape, 3)).copy()
    rgb += rng.normal(0, .007, rgb.shape).astype(np.float32)
    rgb[45:57, 312:326, 1] += .03
    rgb[100:109, 316:327] -= .06
    model = adaptive.AdaptiveNoiseModel(.0003, .00008, 0, ((1., .6, .36, .21, .12),) * 3)
    settings = adaptive.AdaptiveControls(method="clean_grain", splotch_size="large",
                                         protect_color_edges=True, color_splotches=.72, grain_evenness=0,
                                         stronger_mottle_removal=False)
    h, w = rgb.shape[:2]
    fit = grain.fit_grain(h, w, lambda y, x, b, r: rgb[y:b, x:r], model, settings)
    expected, invariants = prototype.resolve(rgb, model, settings, fit)
    actual = adaptive.resolve_adaptive(rgb, model, settings)
    np.testing.assert_allclose(actual, expected, atol=2e-6, rtol=1e-5)
    assert invariants["new_negative"] == invariants["y_beyond_roundoff"] == 0


@pytest.mark.parametrize("size,protect,fringes,evenness", [
    ("small", False, True, 0), ("small", True, False, .65),
    ("large", False, True, 1), ("large", True, False, .5),
])
@pytest.mark.usefixtures("split_reference")
def test_split_clean_grain_tiles_and_strips_are_exact(size, protect, fringes, evenness, monkeypatch):
    from hdr_finisher import denoise_clean_split as split

    h, w = 419, 454  # Distinct partial quarter-cells at both physical edges.
    rgb = np.random.default_rng(157).normal(.013, .009, (h, w, 3)).astype(np.float32)
    rgb[100:141, 144:191] += (.13, .16, .08)
    rgb[151:165, 182:192] += (.015, -.004, -.014)
    rgb[250:310, 123:260, 2] -= .01
    model = adaptive.AdaptiveNoiseModel(.0003, .00008, 0, ((1., .6, .36, .21, .12),) * 3)
    settings = adaptive.AdaptiveControls(method="clean_grain", splotch_size=size,
        protect_color_edges=protect, clean_fringes=fringes, grain_evenness=evenness, color_splotches=.83,
        stronger_mottle_removal=False)
    read = lambda y, x, b, r: rgb[y:b, x:r]
    fit = grain.fit_grain(h, w, read, model, settings) if evenness else None
    wave, y, qvar, shift = split.wavelet(rgb, model, settings, fit, separate_evenness=True)
    fringe, spots = split.colour_deltas(wave, y, qvar, settings, splotches=True, fringes=fringes)
    expected = split.apply(wave, fringe, spots, settings.color_splotches)
    assert not np.any((wave >= 0) & (expected < 0))
    error = np.abs(expected @ grain.LUMA - wave @ grain.LUMA)
    roundoff = 8 * np.finfo(np.float32).eps * ((np.abs(wave) + np.abs(expected)) @ grain.LUMA)
    assert np.all(error <= roundoff)
    if shift is not None:
        expected += np.float32(evenness) * shift[..., None]
    np.testing.assert_array_equal(adaptive.resolve_adaptive(rgb, model, settings), expected)
    # Also exercise the resolver's own crop on a multi-tile reconstruction.
    # Keep the original whole-photo fit independent of the output layout.
    if not evenness:
        with monkeypatch.context() as tiles:
            tiles.setattr(adaptive, "TILE_SIZE", 132)
            np.testing.assert_array_equal(adaptive.resolve_adaptive(rgb, model, settings), expected)
    margin = split.colour_margin(True, fringes, size == "large", protect)
    for rows, columns in ((132, 132), (124, w)):
        result = np.empty_like(rgb)
        partial = False
        for y in range(0, h, rows):
            for x in range(0, w, columns):
                actual, luma, var, core, shift = grain._split_tile(
                    read, h, w, (y, x), (rows, columns), margin, model, settings, fit)
                fringe, spots = split.colour_deltas(actual, luma, var, settings, splotches=True, fringes=fringes)
                partial |= actual.shape != rgb.shape
                output = split.apply(actual, fringe, spots, settings.color_splotches)[core]
                if shift is not None:
                    output += np.float32(evenness) * shift[core][..., None]
                result[y:y+rows, x:x+columns] = output
        assert partial, "The alternate layout must exercise cropped windows"
        np.testing.assert_array_equal(result, expected)


def test_clean_grain_lowers_compact_colour_without_changing_luminance():
    from hdr_finisher import denoise_clean_split as split

    rng = np.random.default_rng(18)
    rgb = np.full((117, 119, 3), .031, dtype=np.float32)
    rgb += rng.normal(0, .0006, rgb.shape).astype(np.float32)
    rgb[54:60, 55:61] += np.array([.019, -.005, -.014], dtype=np.float32)
    yx = np.s_[55:59, 56:60]
    y = rgb @ grain.LUMA
    _, spots = split.colour_deltas(rgb, y, split.pool(y * 0, 4), adaptive.AdaptiveControls(),
                                 splotches=True, fringes=False)
    clean = split.apply(rgb, None, spots, 1)
    np.testing.assert_allclose(clean @ grain.LUMA, rgb @ grain.LUMA, atol=1e-7)
    assert np.linalg.norm(clean[yx] @ grain.CHROMA.T) < .5 * np.linalg.norm(rgb[yx] @ grain.CHROMA.T)


def test_clean_grain_limits_colour_spread_from_a_bright_point():
    from hdr_finisher.delivery_colour import compare_finished_pixels
    from hdr_finisher.preview import _hdr_to_sdr_display

    rgb = np.broadcast_to(np.array([.014, .03, .02], dtype=np.float32), (85, 85, 3)).copy()
    rgb[40:43, 40:43] = (2, .65, .23)
    clean = grain.apply_colour(rgb, grain.colour_delta(rgb, False), 1)
    dy, dx = np.ogrid[-41:44, -41:44]
    ring = ((dy**2 + dx**2 >= 9) & (dy**2 + dx**2 <= 400))
    before, after = [_hdr_to_sdr_display(frame[ring][None] * 4) for frame in (rgb, clean)]
    assert compare_finished_pixels(before, after, "sdr").passed


def test_grain_settings_round_trip_with_clean_grain_default():
    existing_grade = DenoiseDocumentSettings.model_validate({"enabled": True, "controls": {"amount": .35}})
    assert existing_grade.controls.method == "clean_grain"
    assert existing_grade.controls.amount == .35
    assert not existing_grade.controls.stronger_fringe_repair
    assert existing_grade.controls.stronger_mottle_removal
    grade = DenoiseDocumentSettings.model_validate({"enabled": True, "controls": {
        "method": "clean_grain", "grain_evenness": .57, "color_splotches": .33,
        "splotch_size": "large", "clean_splotches": False, "clean_fringes": True, "stronger_fringe_repair": True,
        "stronger_mottle_removal": False,
    }})
    restored = DenoiseDocumentSettings.model_validate_json(grade.model_dump_json())
    assert restored == grade
    assert restored.controls.clean_splotches is False
    assert restored.controls.clean_fringes is True
    assert restored.controls.stronger_fringe_repair is True
    assert restored.controls.stronger_mottle_removal is False

    old = DenoiseDocumentSettings.model_validate({"controls": {"clean_color": False}})
    assert old.controls.clean_splotches and old.controls.clean_fringes
    assert "clean_color" not in old.controls.model_dump()


@pytest.mark.usefixtures("split_reference")
def test_stronger_mottle_subtracts_through_the_splotches_blend():
    from hdr_finisher import denoise_clean_split as split

    rows, columns = np.mgrid[:133, :167].astype(np.float32)
    rgb = np.full((133, 167, 3), .007, np.float32)
    rgb += np.sin(columns / 11)[..., None] * .003 * split.CHROMA[0]
    rgb += np.cos((rows + columns) / 17)[..., None] * .003 * split.CHROMA[1]
    rgb += np.random.default_rng(24).normal(0, .001, rgb.shape).astype(np.float32)
    model = adaptive.AdaptiveNoiseModel(.0003, .00008, 0, ((1., .6, .36, .21, .12),) * 3)
    controls = adaptive.AdaptiveControls(method="clean_grain", grain_evenness=0)
    base = adaptive.resolve_adaptive(rgb, model, replace(controls, color_splotches=0))
    for amount in (0., .5, 1.):
        on = replace(controls, color_splotches=amount)
        before = adaptive.resolve_adaptive(rgb, model, replace(on, stronger_mottle_removal=False))
        after = adaptive.resolve_adaptive(rgb, model, on)
        if amount == 0:
            np.testing.assert_array_equal(before, after)
        else:
            assert np.any(before != after)
            np.testing.assert_allclose(after @ grain.LUMA, base @ grain.LUMA, rtol=1e-6, atol=1e-9)
            assert np.all(np.linalg.norm(after @ grain.CHROMA.T, axis=-1)
                          <= np.linalg.norm(before @ grain.CHROMA.T, axis=-1) + 1e-8)
            bands = list(grain.resolve_grain_bands(rgb, model, on, check=lambda: None))
            np.testing.assert_array_equal(after, np.concatenate(bands))



@pytest.mark.usefixtures("split_reference")
def test_cn_never_adds_chroma_at_partial_strength_in_signed_shadows_and_hdr():
    from hdr_finisher.denoise_clean_split import CHROMA

    y, x = np.mgrid[:128, :144].astype(np.float32)
    rgb = np.full((*y.shape, 3), .0001, np.float32)
    rgb += .009 * np.sin(x / 11)[..., None] * CHROMA[0]
    rgb += .009 * np.cos((y + x) / 17)[..., None] * CHROMA[1]
    rgb += np.random.default_rng(77).normal(0, .004, rgb.shape).astype(np.float32)
    # Keep the signed-shadow repro intact and check above-reference HDR too.
    rgb = np.concatenate((rgb, (rgb + .01) * 128), axis=1)
    model = adaptive.AdaptiveNoiseModel(.0003, .00008, 0, ((1., .6, .36, .21, .12),) * 3)
    settings = adaptive.AdaptiveControls(method="clean_grain", amount=.6, color_noise=.5,
                                        luminance=.5, grain_evenness=0)
    for amount in (0., .01, .25, .5, .75, .99, 1.):
        on = replace(settings, color_splotches=amount)
        stock = adaptive.resolve_adaptive(rgb, model, replace(on, stronger_mottle_removal=False))
        cn = adaptive.resolve_adaptive(rgb, model, on)
        if not amount:
            np.testing.assert_array_equal(cn, stock)
            continue
        assert np.any(stock < 0) and np.any(stock > 1) and np.any(cn != stock)
        tolerance = 8 * np.finfo(np.float32).eps * (
            np.linalg.norm(stock, axis=-1) + np.linalg.norm(cn, axis=-1)) + 1e-12
        gain = np.linalg.norm(cn @ CHROMA.T, axis=-1) - np.linalg.norm(stock @ CHROMA.T, axis=-1)
        assert (gain <= tolerance).all(), (amount, np.max(gain - tolerance))
        assert (np.abs((cn - stock) @ grain.LUMA) <= tolerance).all()


@pytest.mark.usefixtures("split_reference")
def test_cn_flat_shadow_stays_seam_free_past_the_old_overlap(monkeypatch):
    from hdr_finisher import denoise_clean_cn as cn
    from helpers.clean_grain_cn_metrics import display_chroma

    height, width = 64, 768
    join = 512
    rgb = np.empty((height, width, 3), dtype=np.float32)
    rgb[:, :432] = .035 + np.array([.03, .014], np.float32) @ cn.RGB_FROM_CHROMA
    rgb[:, 432:] = .007 + np.array([.0015, -.002], np.float32) @ cn.RGB_FROM_CHROMA
    model = adaptive.AdaptiveNoiseModel(0, .0001, 0, ((1., .6, .36, .21, .12),) * 3)
    controls = adaptive.AdaptiveControls(method="clean_grain", grain_evenness=0)

    for axis in (1, 0):
        source = rgb if axis else np.ascontiguousarray(rgb.transpose(1, 0, 2))
        with monkeypatch.context() as untiled:
            untiled.setattr(adaptive, "TILE_SIZE", width)
            single = grain._grain_tile_renderer(source, model, controls)((0, 0))
        with monkeypatch.context() as tiled:
            tiled.setattr(adaptive, "TILE_SIZE", join)
            render = grain._grain_tile_renderer(source, model, controls)
            result = np.concatenate((render((0, 0)), render((0, join) if axis else (join, 0))), axis=axis)
        change = np.moveaxis(display_chroma(result) - display_chroma(single), axis, 0)
        step = np.linalg.norm(change[join:join+8].mean((0, 1)) - change[join-8:join].mean((0, 1)))
        p99 = np.percentile(np.linalg.norm(change, axis=-1), 99)
        assert max(step, p99) < 1, (axis, step, p99)


@pytest.mark.usefixtures("split_reference")
def test_cn_colour_does_not_jump_on_first_evenness_step(monkeypatch):
    y, x = np.mgrid[:160, :193].astype(np.float32)
    rng = np.random.default_rng(21)
    rgb = np.broadcast_to((.001 + .00013 * x)[..., None], (*y.shape, 3)).copy()
    rgb += .004 * np.sin(x / 11)[..., None] * grain.CHROMA[0]
    rgb += .004 * np.cos((y+x) / 17)[..., None] * grain.CHROMA[1]
    rgb += rng.normal(0, .002, rgb.shape).astype(np.float32)
    model = adaptive.AdaptiveNoiseModel(.0003, .00008, 0, ((1., .6, .36, .21, .12),) * 3)
    settings = adaptive.AdaptiveControls(method="clean_grain", color_splotches=.6)
    # Exercise a non-identity fitted correction without relying on whether
    # the synthetic shadow contains sufficient samples for calibration.
    monkeypatch.setattr(grain, "fit_grain", lambda *args, **kwargs: ((.4, .1), (.5, .15)))
    results = [adaptive.resolve_adaptive(rgb, model, replace(settings, grain_evenness=evenness))
               for evenness in (0., .01, .02)]
    assert np.max(np.abs((results[2] - results[1]) @ grain.LUMA)) > 1e-7
    for before, after in zip(results, results[1:]):
        np.testing.assert_allclose((after - before) @ grain.CHROMA.T, 0, atol=1e-8)

@pytest.mark.parametrize("prepared", [True, False], ids=["v1", "split-reference"])
def test_stronger_fringe_repairs_chroma_only_and_requires_parent(monkeypatch, prepared):
    from hdr_finisher import denoise_clean_split as split

    if not prepared:
        monkeypatch.setattr(grain.denoise_quality, "PREPARED_GRAIN", False)
    seam = adaptive.TILE_SIZE
    rgb = np.full((seam + 39, seam + 67, 3), .036, dtype=np.float32)
    rgb[:, seam + 2:] = .42
    rgb[:, seam - 1:seam + 2] = (.14, .035, .17)
    model = adaptive.AdaptiveNoiseModel(.0003, .00008, 0, ((1., .6, .36, .21, .12),) * 3)
    controls = adaptive.AdaptiveControls(method="clean_grain", clean_splotches=False, grain_evenness=0)
    guarded = replace(controls, stronger_fringe_repair=True)
    stock = adaptive.resolve_adaptive(rgb, model, controls)
    stronger = adaptive.resolve_adaptive(rgb, model, guarded)
    off = replace(controls, clean_fringes=False)
    bare = adaptive.resolve_adaptive(rgb, model, off)
    np.testing.assert_array_equal(bare, adaptive.resolve_adaptive(rgb, model, replace(off, stronger_fringe_repair=True)))
    np.testing.assert_allclose(stronger @ grain.LUMA, bare @ grain.LUMA, rtol=5e-7, atol=1e-8)
    assert np.all(stronger[bare >= 0] >= 0)
    fringe = np.s_[seam - 12:seam + 12, seam - 1:seam + 2]
    chroma = lambda a: np.linalg.norm(a[fringe] @ grain.CHROMA.T, axis=-1).mean()
    assert chroma(stronger) < .8 * chroma(stock)
    # A vertical fringe samples across the column join. Turn it to make
    # the guarded shoulder sample across the row/strip join as well.
    turned = np.ascontiguousarray(rgb.transpose(1, 0, 2))
    join = np.s_[seam - 16:seam + 16, seam - 16:seam + 16]
    for photo, tiled in ((rgb, stronger), (turned, adaptive.resolve_adaptive(turned, model, guarded))):
        if prepared:
            with monkeypatch.context() as whole:
                whole.setattr(adaptive, "TILE_SIZE", max(photo.shape[:2]))
                continuous = grain._grain_tile_renderer(photo, model, guarded)((0, 0))
        else:
            wave, luma, variance, _ = split.wavelet(photo, model, guarded, None, separate_evenness=True)
            delta, _ = split.colour_deltas(wave, luma, variance, guarded, splotches=False, fringes=True)
            continuous = split.apply(wave, delta, None, guarded.color_splotches)
        bands = np.concatenate([band.copy() for band in grain.resolve_grain_bands(
            photo, model, guarded, check=lambda: None)])
        parallel = np.concatenate([band.copy() for band in grain.resolve_grain_bands(
            photo, model, guarded, check=lambda: None, workers=2)])
        np.testing.assert_array_equal(parallel, bands)
        for actual in (tiled, bands):
            np.testing.assert_allclose(actual[join], continuous[join], rtol=5e-7, atol=1e-8)


@pytest.mark.parametrize("amount", [.25, .8, 1.])
def test_prepared_colour_preserves_live_brightness_and_channel_floors(amount):
    rng = np.random.default_rng(512)
    rgb = rng.normal(.012, .011, (97, 155, 3)).astype(np.float32)
    rgb[:, 75:79] = (.14, .035, .17)
    rgb[:, 79:] += 1.5
    model = adaptive.AdaptiveNoiseModel(.0003, .00008, 0, ((1., .6, .36, .21, .12),) * 3)
    recipe = adaptive.AdaptiveControls(method="clean_grain", amount=amount, luminance=.75,
                                       color_noise=0, grain_evenness=0)
    bare = adaptive.resolve_adaptive(rgb, model, recipe)
    assert np.any(bare < 0) and np.any(bare > 1)
    for stronger, strength in ((False, 0), (False, .5), (True, 1)):
        colour = replace(recipe, color_noise=.9, stronger_fringe_repair=stronger, color_splotches=strength)
        cleaned = adaptive.resolve_adaptive(rgb, model, colour)
        assert np.any(cleaned != bare)
        assert np.all(cleaned[bare >= 0] >= 0)
        np.testing.assert_allclose(cleaned @ grain.LUMA, bare @ grain.LUMA, rtol=5e-7, atol=1e-8)


def test_clean_grain_protects_a_colour_edge_while_removing_a_local_blotch():
    height, width = 155, 171
    y, x = np.ogrid[:height, :width]
    rng = np.random.default_rng(787)
    source = np.full((height, width, 3), .026, np.float32)
    source += rng.normal(0, .0005, source.shape).astype(np.float32)
    source += (.014 * np.clip((x - 80) / 8 + .5, 0, 1))[..., None] * grain.CHROMA[0]
    source += (.006 * np.exp(-((y - 75)**2 + (x - 45)**2) / 22))[..., None] * grain.CHROMA[1]

    old = grain.colour_delta(source, False)
    _, new = grain.colour_delta(source, False, fringes=False, separate=True)
    edge = np.s_[28:-28, 76:85, :]
    assert np.linalg.norm(new[edge]) < .5 * np.linalg.norm(old[edge])
    assert abs(new[75, 45, 1]) >= .9 * abs(old[75, 45, 1])
    # With protection off the splotch pass reaches the edge again.
    _, unprotected = grain.colour_delta(source, False, fringes=False, separate=True, protect_edges=False)
    assert np.linalg.norm(unprotected[edge]) > 2 * np.linalg.norm(new[edge])


def test_edge_protection_ignores_flat_noise_and_other_hues_on_an_edge():
    # Steve, November 25: protection fired on splotch rims all over flat
    # backgrounds, and held back dots of a different hue sitting on an edge.
    height, width = 155, 171
    y, x = np.ogrid[:height, :width]
    rng = np.random.default_rng(787)
    source = np.full((height, width, 3), .026, np.float32)
    source += rng.normal(0, .0005, source.shape).astype(np.float32)
    source += (.014 * np.clip((x - 80) / 8 + .5, 0, 1))[..., None] * grain.CHROMA[0]
    source += (.006 * np.exp(-((y - 75)**2 + (x - 45)**2) / 22))[..., None] * grain.CHROMA[0]
    source += (.006 * np.exp(-((y - 110)**2 + (x - 80)**2) / 22))[..., None] * grain.CHROMA[1]

    _, protected = grain.colour_delta(source, False, fringes=False, separate=True)
    _, plain = grain.colour_delta(source, False, fringes=False, separate=True, protect_edges=False)
    # A same-hue blotch away from the edge is cleaned as if unprotected.
    assert abs(protected[75, 45, 0]) >= .95 * abs(plain[75, 45, 0])
    # A different-hue dot on the edge keeps its cleanup across the edge's colour.
    # The correction is in opponent colour: the edge steps in channel 0, the dot in 1.
    dot = np.s_[106:115, 76:85, 1]
    assert np.linalg.norm(protected[dot]) >= .9 * np.linalg.norm(plain[dot])


def test_fringe_strength_is_independent_of_splotch_strength():
    rgb = np.full((80, 80, 3), 0.025, np.float32)
    rgb[40:, :, :] += .24
    rgb[39, 10:70] += .10 * grain.CHROMA[0]
    fringe, delta = grain.colour_delta(rgb, False, separate=True)
    fringe_only, unused = grain.colour_delta(rgb, True, splotches=False, separate=True)
    assert unused is None
    assert np.linalg.norm(fringe_only) > 0
    np.testing.assert_array_equal(fringe_only, fringe)
    np.testing.assert_array_equal(grain.apply_colour(rgb, fringe, 1),
                                  grain.apply_colour(grain.apply_colour(rgb, fringe, 1), delta, 0))


def test_clean_color_controls_native_and_reduced_correction(tmp_path):
    from hdr_finisher.library_cache import LibraryCache

    source = np.random.default_rng(41).normal(.025, .006, (575, 601, 3)).astype(np.float32)
    height, width = source.shape[:2]
    model = adaptive.AdaptiveNoiseModel(.0003, .00008, 0, ((1., .6, .36, .21, .12),) * 3)
    fine = adaptive.AdaptiveControls(method="clean_grain", clean_splotches=False, clean_fringes=False)
    clean = replace(fine, clean_splotches=True, clean_fringes=True, splotch_size="large")
    read = lambda top, left, bottom, right: source[top:bottom, left:right]
    fit = grain.fit_grain(height, width, read, model, fine)
    cache = LibraryCache(tmp_path)
    current = lambda: True
    prepared = grain.GrainPreparation(height, width, read, model, fine, fit, current, cache)
    expected = grain.GrainPreparation(height, width, read, model, clean, fit, current, cache)
    try:
        native = (0, 0, height, width, height, width)
        reduced = (0, 0, 161, 168, 161, 168)
        for region in (native, reduced):
            base = np.frombuffer(prepared.region(*region), dtype="<u4").reshape(-1, 4)
            corrected = np.frombuffer(expected.region(*region), dtype="<u4").reshape(-1, 4)
            assert not base[:, 2].any()
            assert corrected[:, 2].any()
            np.testing.assert_array_equal(base.view("<f2")[:, 3], corrected.view("<f2")[:, 3])
            np.testing.assert_allclose(base.view("<f2")[:, :3].astype(np.float32),
                                       corrected.view("<f2")[:, :3].astype(np.float32), atol=1e-4)
        # Bounded Fit transfers preserve the same samples. Pillow rounds the
        # Lanczos window origin to float32 independently on each request.
        fit_h, fit_w = reduced[-2:]
        packed = np.empty((fit_h, fit_w, 4), dtype="<u4")
        for top in range(0, fit_h, 38):
            for left in range(0, fit_w, 67):
                h, w = min(38, fit_h - top), min(67, fit_w - left)
                body = expected.region(top, left, h, w, fit_h, fit_w)
                packed[top:top+h, left:left+w] = np.frombuffer(body, dtype="<u4").reshape(h, w, 4)
        full = np.frombuffer(expected.region(*reduced), dtype="<u4").reshape(packed.shape)
        np.testing.assert_array_max_ulp(packed.view("<f2"), full.view("<f2"), maxulp=1)
        # The frontend stores packed 512 cores, not scratch-native tiles.
        # Compare a legacy halo that crosses both boundaries and both short
        # physical edges to the same halo stitched from four transfers.
        x, y = 373, 355
        assembled = np.empty((height, width, 4), dtype="<u4")
        for top in range(0, height, 512):
            for left in range(0, width, 512):
                h, w = min(512, height - top), min(512, width - left)
                body = expected.region(top, left, h, w, height, width)
                assembled[top:top+h, left:left+w] = np.frombuffer(body, dtype="<u4").reshape(h, w, 4)
        assert assembled[y:, x:].tobytes() == expected.region(y, x, height-y, width-x, height, width)
    finally:
        prepared.close()
        expected.close()


def _prepared_tile_bytes(rgb):
    packed = grain._pack_clean(rgb)
    packed[..., 3] = 2
    return packed.tobytes()


def test_native_warmup_does_not_fill_the_rest_and_visible_reads_share_work(tmp_path, monkeypatch):
    from hdr_finisher import cpu_budget
    from hdr_finisher.library_cache import LibraryCache

    size = adaptive.TILE_SIZE
    width = 4 * size
    source = np.broadcast_to(np.arange(width, dtype=np.float32)[None, :, None], (16, width, 3))
    resolved = []
    background_entered = Event()
    release_background = Event()
    visible_submitted = Event()
    pool = cpu_budget.PriorityCpuPool(1)
    submit = pool.submit

    def observe(function, **options):
        future = submit(function, **options)
        if options.get("background") is None and background_entered.is_set():
            visible_submitted.set()
        return future

    def resolve(read, height, width, origin, size, *_, prepared):
        assert prepared
        resolved.append(origin)
        y, x = origin
        if x == 0:
            background_entered.set()
            assert release_background.wait(5)
        return read(y, x, min(y + size, height), min(x + size, width)), None, None, 0., None, None

    monkeypatch.setattr(cpu_budget, "_cpu_pool", pool)
    monkeypatch.setattr(pool, "submit", observe)
    monkeypatch.setattr(grain, "_blend_tile", resolve)
    read = lambda y, x, b, r: source[y:b, x:r]
    settings = adaptive.AdaptiveControls(method="clean_grain", clean_splotches=False, clean_fringes=False)
    prepared = grain.GrainPreparation(16, width, read, None, settings, None, lambda: True, LibraryCache(tmp_path))
    warm = (0, 3 * size, 1, 1, 16, width)
    visible = (0, 2 * size, 1, 1, 16, width)
    try:
        assert resolved == []
        assert prepared.region(*warm, warm_only=True) is None
        assert resolved == [(0, 3 * size)]
        prepared.region(*warm)
        assert background_entered.wait(5)

        with ThreadPoolExecutor(2) as readers:
            first = readers.submit(prepared.region, *visible)
            second = readers.submit(prepared.region, *visible)
            try:
                assert visible_submitted.wait(5)
            finally:
                release_background.set()
            assert first.result(5) == second.result(5) == _prepared_tile_bytes(source[:1, 2 * size:2 * size + 1])
        assert resolved[:3] == [(0, 3 * size), (0, 0), (0, 2 * size)]
        assert resolved.count((0, 2 * size)) == 1
    finally:
        release_background.set()
        prepared.close()
        pool.pool.shutdown()


def test_clean_prepares_only_requested_tiles_under_memory_pressure(tmp_path, monkeypatch):
    from hdr_finisher.library_cache import LibraryCache

    monkeypatch.setattr(grain, "background_fill_allowed", lambda: False)
    size = adaptive.TILE_SIZE
    width = 3 * size
    source = np.ones((8, width, 3), dtype=np.float32)
    rendered = []

    def resolve(read, height, width, origin, size, *_, prepared):
        assert prepared
        rendered.append(origin)
        y, x = origin
        return read(y, x, min(y + size, height), min(x + size, width)), None, None, 0., None, None

    monkeypatch.setattr(grain, "_blend_tile", resolve)
    monkeypatch.setattr(grain, "colour_delta", lambda rgb, broad: np.zeros_like(rgb))
    settings = adaptive.AdaptiveControls(method="clean_grain", clean_splotches=False, clean_fringes=False)
    prepared = grain.GrainPreparation(8, width, lambda y, x, b, r: source[y:b, x:r],
                                      None, settings, None, lambda: True, LibraryCache(tmp_path))
    try:
        assert prepared.region(0, size, 1, 1, 8, width) == _prepared_tile_bytes(source[:1, :1])
        assert rendered == [(0, size)]
    finally:
        prepared.close()


def test_native_warmup_runs_visible_tiles_together(tmp_path, monkeypatch):
    from hdr_finisher import cpu_budget
    from hdr_finisher.library_cache import LibraryCache

    size = adaptive.TILE_SIZE
    source = np.full((8, 3 * size, 3), .25, dtype=np.float32)
    visible = Barrier(2, timeout=5)
    resolved = []
    pool = cpu_budget.PriorityCpuPool(2)

    def resolve(read, height, width, origin, size, *_, prepared):
        assert prepared
        resolved.append(origin)
        y, x = origin
        assert x >= size
        # This can only complete if both visible tiles are dispatched together.
        visible.wait()
        return read(y, x, height, min(x + size, width)), None, None, 0., None, None

    monkeypatch.setattr(cpu_budget, "_cpu_pool", pool)
    # A two-thread pool does not override Grain's separate workspace budget.
    # Model a machine that can admit both tiles, without changing that budget.
    monkeypatch.setattr(grain, "_PREVIEW_TILE_WORK", cpu_budget.CpuWorkLimit(2))
    monkeypatch.setattr(grain, "_blend_tile", resolve)
    read = lambda y, x, b, r: source[y:b, x:r]
    settings = adaptive.AdaptiveControls(method="clean_grain", clean_splotches=False, clean_fringes=False)
    prepared = grain.GrainPreparation(8, 3 * size, read, None, settings, None, lambda: True, LibraryCache(tmp_path))
    try:
        prepared.region(0, size, 8, 2 * size, 8, 3 * size, warm_only=True)
        assert sorted(resolved) == [(0, size), (0, 2 * size)]
    finally:
        prepared.close()
        pool.pool.shutdown()


@pytest.mark.needs_native_helper
def test_clean_grain_native_delivery_matches_numpy_at_edges_and_on_strided_inputs(monkeypatch):
    from hdr_finisher import denoise_clean_split as split, denoise_filters

    if not hasattr(denoise_filters.library(), "clean_grain_lift"):
        pytest.skip("Rebuild optional native filters for Clean Grain delivery.")
    rng = np.random.default_rng(81)

    def values(shape):
        # Views into a wider buffer exercise non-contiguous tile crops.
        return rng.normal(.08, .14, (*shape, 2)).astype(np.float32)[..., 0]

    for shape in ((1, 1), (23, 37), (14, 4), (87, 117)):
        for scale in (2, 4, 8):
            coarse = tuple(-(-n // scale) for n in shape)
            for tail in ((), (2,), (3,)):
                a = values(coarse + tail)
                actual = denoise_filters.grain_resample(a, shape, scale)
                assert actual.tobytes() == split.sample(a, shape, scale).tobytes()
            uv = values(coarse + (2,))
            guides = (values(shape), values(shape + (2,)), values(coarse),
                      values(coarse + (2,)), abs(values(coarse)))
            actual = denoise_filters.grain_resample(uv, shape, scale, guides)
            assert actual.tobytes() == split._lift(uv, *guides, scale).tobytes()

    source = values((137, 259, 3))
    model = adaptive.AdaptiveNoiseModel(.0003, .00008, 0, ((1., .6, .36, .21, .12),) * 3)
    controls = adaptive.AdaptiveControls(method="clean_grain", amount=.6)
    render = grain._grain_tile_renderer(source, model, controls)
    result = render((0, 0))
    monkeypatch.setattr(denoise_filters, "grain_resample", lambda *args: None)
    assert result.tobytes() == render((0, 0)).tobytes()


@pytest.mark.needs_native_helper
def test_native_colour_correction_matches_numpy_bytes(monkeypatch):
    import pytest
    from hdr_finisher import denoise_filters, denoise_grain

    native = denoise_filters.library()
    if not hasattr(native, "colour_guides"):
        pytest.skip("Run machine setup to build the optional native filters.")
    rng = np.random.default_rng(5)
    image = rng.normal(.04, .028, (173, 149, 3)).astype(np.float32)
    image[20:38, 12:28] *= 20
    image[60:68, 80:95] *= .1
    from tools.denoise_eval.quality_review import candidate
    for variant in (None, "COLOUR_LEVELS"):
        if variant and not hasattr(native, "colour_guides_relative"):
            pytest.skip("Run machine setup to rebuild the optional native filters.")
        with candidate(variant):
            for broad in (False, True):
                actual = denoise_grain.colour_delta(image, broad)
                with monkeypatch.context() as fallback:
                    fallback.setattr(denoise_filters, "library", lambda: None)
                    expected = denoise_grain.colour_delta(image, broad)
                assert actual.tobytes() == expected.tobytes()


def test_colour_shader_uses_the_cpu_offsets_and_ramp_bounds():
    import ast
    import inspect
    from pathlib import Path
    import re
    from hdr_finisher import denoise_grain

    root = Path(__file__).resolve().parents[1]
    shader = (root / "frontend/webgpu-shaders.js").read_text(encoding="utf-8")
    pairs = shader.split("fn cleanPairsMain(", 1)[1].split("fn cleanRelativeMain(", 1)[0]
    small, large, switching_reach = map(
        int, re.search(r"select\((\d+), (\d+), reach == (\d+)\)", pairs).groups())
    offsets = re.search(r"let offsets = array<vec2i, 4>\((.+)\);", pairs)[1]
    for reach in (12, 28):
        values = {"reach": reach, "0": 0, "d": large if reach == switching_reach else small}
        actual = []
        for arguments in re.findall(r"vec2i\(([^)]+)\)", offsets):
            coords = [token.strip() for token in arguments.split(",")]
            xy = [(-1 if token.startswith("-") else 1) * values[token.lstrip("-")] for token in coords]
            x, y = xy if len(xy) == 2 else xy * 2
            actual.append((y, x))
        assert tuple(actual) == denoise_grain._colour_offsets(reach)

    # These literal bounds are shared numerical constants. Ignore operation
    # structure because the GPU splits repair into several shader stages.
    colour = shader.split("fn cleanGuidesMain(", 1)[1].split("fn cleanOutputMain(", 1)[0]
    bounds = r",\s*(-?[.\d]+),\s*(-?[.\d]+)\)"
    gpu = {tuple(map(float, re.search(bounds, call).groups()))
           for call in colour.split("cleanRamp(")[1:]}
    cpu = set()
    for function in (denoise_grain._colour_pass, denoise_grain.colour_delta, denoise_grain._splotch_edge):
        for call in ast.walk(ast.parse(inspect.getsource(function))):
            if isinstance(call, ast.Call) and isinstance(call.func, ast.Name) and call.func.id == "_ramp":
                cpu.add(tuple(ast.literal_eval(arg) for arg in call.args[1:]))
    assert cpu == gpu

    native = (root / "backend/hdr_finisher/denoise_filters.c").read_text(encoding="utf-8")
    guides = native.split("static void colour_guides_impl(", 1)[1].split("API void colour_guides(", 1)[0]
    native_bounds = re.findall(r",\s*([.\d]+)f,\s*([.\d]+)f\)", guides)
    assert {tuple((float(low), round(float(low) + float(span), 6)))
            for low, span in native_bounds} == {
                (.065, .125), (.045, .15), (.004, .015), (.006, .014), (.06, .24), (3., 8.)
            }


def test_prepared_shadow_controls_separate_speckle_mottle_and_brightness():
    y, x = np.mgrid[:133, :167].astype(np.float32)
    source = np.full((133, 167, 3), .007, np.float32)
    source += np.sin(x / 11)[..., None] * .003 * grain.CHROMA[0]
    source += np.cos((x + y) / 17)[..., None] * .003 * grain.CHROMA[1]
    source += np.random.default_rng(24).normal(0, .001, source.shape).astype(np.float32)
    model = adaptive.AdaptiveNoiseModel(.0003, .00008, 0, ((1., .6, .36, .21, .12),) * 3)
    recipe = adaptive.AdaptiveControls(method="clean_grain", amount=.6, grain_evenness=0)

    def sweep(key):
        return [adaptive.resolve_adaptive(source, model, replace(recipe, **{key: value}))
                for value in (0, .5, 1)]

    for key in ("color_splotches", "color_noise"):
        off, half, full = sweep(key)
        for result in (half, full):
            np.testing.assert_allclose(result @ grain.LUMA, off @ grain.LUMA, rtol=5e-7, atol=1e-8)
        # Broad colour variation and fine chroma both have a useful midpoint.
        def residual(image):
            uv = image @ grain.CHROMA.T
            return np.linalg.norm(uv if key == "color_splotches" else np.diff(uv, axis=1))

        assert residual(off) > residual(half) > residual(full)
    for key in ("luminance", "amount"):
        off, half, full = sweep(key)
        assert (off @ grain.LUMA).std() > (half @ grain.LUMA).std() > (full @ grain.LUMA).std()
    np.testing.assert_array_equal(off, source)


def test_prepared_grain_brightness_bands_and_bypass():
    from hdr_finisher import denoise_clean_split as split

    source = np.random.default_rng(147).normal(.025, .008, (71, 97, 3)).astype(np.float32)
    model = adaptive.AdaptiveNoiseModel(.0003, .00008, 0, ((1., .6, .36, .21, .12),) * 3)
    controls = adaptive.AdaptiveControls(method="clean_grain", amount=.8, luminance=.85,
                                          color_noise=0, grain_evenness=0)
    fixed = replace(controls, luminance=.4, color_noise=.9)
    wave, _, _ = split.wavelet(source, model, fixed, None)
    all_sizes = adaptive.resolve_adaptive(source, model, controls)
    np.testing.assert_allclose(all_sizes, source + ((wave - source) @ split.LUMA)[..., None],
                               rtol=5e-7, atol=1e-8)
    off = dict(finest_noise=0, fine_noise=0, medium_noise=0, coarse_noise=0)
    np.testing.assert_array_equal(adaptive.resolve_adaptive(source, model, replace(controls, **off)), source)
    contributions = []
    for size in off:
        single = replace(controls, **{**off, size: .5})
        delta = adaptive.resolve_adaptive(source, model, single) - source
        assert np.any(delta)
        contributions.append(delta)
        half = adaptive.resolve_adaptive(source, model, replace(single, amount=.4))
        rate = 8 if size in ("finest_noise", "fine_noise") else 2
        weight = (1 - np.exp(-rate / 2)) / (1 - np.exp(-rate))
        np.testing.assert_allclose(half, source + delta * weight, rtol=5e-7, atol=1e-8)
    np.testing.assert_allclose(all_sizes, source + sum(contributions), rtol=5e-7, atol=1e-8)
    np.testing.assert_array_equal(adaptive.resolve_adaptive(source, model, replace(fixed, amount=0)), source)
    np.testing.assert_array_equal(adaptive.resolve_adaptive(source, model, replace(fixed, method="high_iso")), source)


def test_prepared_grain_preview_and_guide_bands_match_delivery(monkeypatch, tmp_path):
    from hdr_finisher.library_cache import LibraryCache
    from hdr_finisher.library_live import finished_clean_grain_suffix
    from hdr_finisher.denoise_clean_split import mix_prepared
    from hdr_finisher.denoise_clean_cn import RGB_FROM_CHROMA

    h, w = 69, adaptive.TILE_SIZE + 29
    source = np.random.default_rng(178).normal(.021, .007, (h, w, 4)).astype(np.float32)
    source[23:31, 509:516, 2] += .02
    source[15:50, 120:180, :3] += .16  # A hard edge makes the Evenness correction nonzero.
    model = adaptive.AdaptiveNoiseModel(.0003, .00008, 0, ((1., .6, .36, .21, .12),) * 3)
    controls = adaptive.AdaptiveControls(method="clean_grain", amount=.60, detail_recovery=.76,
        splotch_size="large", protect_color_edges=True, stronger_fringe_repair=True,
        grain_evenness=.43, color_splotches=.67)
    document = {"denoise": {"enabled": True, "controls": {"method": "clean_grain"}}}
    with monkeypatch.context() as reference:
        reference.setattr(grain.denoise_quality, "PREPARED_GRAIN", False)
        original = adaptive.resolve_adaptive(source, model, controls)
    delivery = adaptive.resolve_adaptive(source, model, controls)
    assert np.any(original != delivery)
    for flag in ("0", "1"):
        monkeypatch.setenv("HDR_FINISHER_PREPARED_GRAIN", flag)
        assert finished_clean_grain_suffix(document) == ":clean-grain-prepared-v4"
        for saved in (False, True):
            recipe = replace(controls, stronger_mottle_removal=saved)
            np.testing.assert_array_equal(adaptive.resolve_adaptive(source, model, recipe), delivery)
    np.testing.assert_array_equal(delivery[..., 3], source[..., 3])
    bands = grain.resolve_grain_bands(source, model, controls, check=lambda: None, workers=2)
    np.testing.assert_array_equal(np.concatenate([band.copy() for band in bands]), delivery)

    read = lambda y, x, b, r: source[y:b, x:r]
    fit = grain.fit_grain(h, w, read, model, controls)
    preview = grain.GrainPreparation(h, w, read, model, controls, fit, lambda: True, LibraryCache(tmp_path))
    try:
        for rows, cols in ((h, w), (h // 2, w // 2)):
            data = preview.region(0, 0, rows, cols, rows, cols)
            fields = np.frombuffer(data, "<u4").reshape(rows, cols, 4)
            assert np.all(fields[..., 3] == 2)
            if rows == h:
                half = fields.view("<f2").astype(np.float32)
                assert np.any(half[..., 4:6]) and np.any(half[..., 3])
                base, shift, spots = half[..., :3], half[..., 3:4], half[..., 4:6]
                mixed = mix_prepared(base, spots * controls.color_splotches) + shift * controls.grain_evenness
                # Each of the six transmitted values rounds independently to binary16.
                rounding = np.spacing(np.abs(half).astype(np.float16)).astype(np.float32)
                bound = rounding[..., :3] + rounding[..., 3:4] + rounding[..., 4:6] @ np.abs(RGB_FROM_CHROMA)
                assert np.all(np.abs(mixed - delivery[..., :3]) <= bound)
    finally:
        preview.close()


def test_wide_feather_guide_leaves_room_for_gpu_proof_on_neo(monkeypatch):
    from hdr_finisher import app_memory, cpu_budget
    from hdr_finisher.models import GeometryAdjustments
    from hdr_finisher.render_cache import SessionRenderCache, StaleRender

    monkeypatch.setenv("HDR_FINISHER_MEMORY_PROFILE", "unified-8gb")
    monkeypatch.setenv("HDR_FINISHER_TEST_MODE", "1")
    monkeypatch.setenv("HDR_FINISHER_GPU_GRAIN_DELIVERY", "1")
    monkeypatch.setattr(cpu_budget, "logical_cpus", lambda: 6)
    cache = SessionRenderCache(np.zeros((8, 8, 3), dtype=np.float32), None)
    photo = np.broadcast_to(np.float32(.1), (5202, 3464, 3))
    controls = DenoiseDocumentSettings(controls=dict(
        method="clean_grain", clean_splotches=True, clean_fringes=True, splotch_size="large")).controls
    requests = []

    def capture(key, size, **kwargs):
        requests.append(size)
        return {"granted": False}

    monkeypatch.setattr(app_memory, "admit", capture)
    # Stop at admission. No full-sized image or GPU needed for the sizing test.
    with pytest.raises(StaleRender):
        cache._compact_grain_base(photo, GeometryAdjustments(), controls, False,
                                  (cache.source_epoch,), None, long_edge=1024)
    # IMG_0114 with wide Feather. Proof needed at least 617 MB including
    # the transfer when 1.97 GB was resident immediately after Export.
    assert 1_970_000_000 + requests[0] + 617_000_000 <= 4_000_000_000


def test_cn_chained_patch_reach_preserves_the_last_pixels_before_a_tile_join():
    # The bright-patch seam sees the mark feather. Signed coarse-guide
    # noise also exercises the longer chained NLM.
    h, w, join = 64, 768, 512
    rgb = .003 + np.random.default_rng(42).normal(0, .01, (h, w, 3)).astype(np.float32)
    spots = np.zeros((h, w, 2), np.float32)
    variance = np.full((h // 4, w // 4), .00001, np.float32)
    core = np.s_[0:h, join - 16:join]
    _, tiled, _ = grain._cn_endpoints(rgb, None, spots, None, variance, core)
    _, full, _ = grain._cn_endpoints(rgb, None, spots, None, variance, np.s_[0:h, 0:w])
    np.testing.assert_array_equal(tiled, full[core])


def _prepared_clean_mix(fields, strength, evenness):
    """CPU replay of the half-float WGSL record consumer."""
    from hdr_finisher import denoise_clean_split as split
    from hdr_finisher.denoise_clean_cn import RGB_FROM_CHROMA, magnitude

    half = fields.view("<f2").astype(np.float32)
    start, shift, uv, raw = half[..., :3], half[..., 3], half[..., 4:6], half[..., 6:8]
    t = np.float32(strength)
    stock_only = split.apply(start, None, uv, t)
    base_uv = start @ grain.CHROMA.T
    correction = raw @ RGB_FROM_CHROMA
    floors = np.full_like(correction, np.inf)
    np.divide(start, -correction, out=floors, where=(start >= 0) & (correction < 0))
    floor = floors.min(axis=-1)[..., None] * np.float32(.999999)
    cap = np.minimum(magnitude(base_uv + np.minimum(t, floor) * raw),
                     magnitude(base_uv + t * np.minimum(1, floor) * raw))
    chroma = t * uv
    mix = start + chroma @ RGB_FROM_CHROMA
    scale = np.minimum(1, cap / np.maximum(magnitude(base_uv + chroma), 1e-20))
    mix += (1 - scale[..., None]) * ((mix @ grain.LUMA)[..., None] - mix)
    mix = np.where(fields[..., 3:4] != 0, mix, stock_only)
    composite = mix.astype(np.float16).astype(np.float32) + np.float32(evenness) * shift[..., None]
    return composite.astype(np.float16).astype(np.float32)


@pytest.mark.usefixtures("split_reference")
def test_cn_prepared_grade_matches_native_delivery_at_partial_signed_strengths(tmp_path):
    from hdr_finisher.denoise_clean_cn import magnitude
    from hdr_finisher.library_cache import LibraryCache
    from helpers.clean_grain_cn_metrics import difference

    h, w = 128, 144
    y, x = np.mgrid[:h, :w].astype(np.float32)
    rgb = .009 * np.sin(x / 4)[..., None] * grain.CHROMA[0]
    rgb += .009 * np.cos((y + x) / 4)[..., None] * grain.CHROMA[1]
    rgb += np.random.default_rng(77).normal(0, .0005, rgb.shape).astype(np.float32)
    rgb *= 4
    model = adaptive.AdaptiveNoiseModel(.0012, .00128, 0, ((1., .6, .36, .21, .12),) * 3)
    controls = adaptive.AdaptiveControls(method="clean_grain", amount=.6, luminance=.5,
                                         color_noise=.5, grain_evenness=.01)
    read = lambda y, x, b, r: rgb[y:b, x:r]
    fit = grain.fit_grain(h, w, read, model, controls)
    cache = LibraryCache(tmp_path)
    prepared, stock = [grain.GrainPreparation(h, w, read, model,
        replace(controls, stronger_mottle_removal=enabled), fit, lambda: True, cache) for enabled in (True, False)]
    try:
        def records(source):
            return np.frombuffer(source.region(0, 0, h, w, h, w), dtype="<u4").reshape(h, w, 4)

        cn_fields, stock_fields = records(prepared), records(stock)
        for strength in (.25, .5, .75):
            recipe = replace(controls, color_splotches=strength)
            deliver = grain._grain_tile_renderer(rgb, model, recipe)((0, 0))
            grade = _prepared_clean_mix(cn_fields, strength, recipe.grain_evenness)
            grade_off = _prepared_clean_mix(stock_fields, strength, recipe.grain_evenness)
            assert np.any(deliver < 0) and np.any(grade < 0) and np.any(grade != grade_off)
            cpu_off = grain._grain_tile_renderer(
                rgb, model, replace(recipe, stronger_mottle_removal=False))((0, 0))
            native_gain = magnitude(deliver @ grain.CHROMA.T) - magnitude(cpu_off @ grain.CHROMA.T)
            assert np.all(native_gain <= 1e-7)
            metrics = difference(grade, deliver)
            assert metrics["mean"] < 1 and metrics["p99"] < 3, (strength, metrics)
            gain = magnitude(grade @ grain.CHROMA.T) - magnitude(grade_off @ grain.CHROMA.T)
            rounding = (magnitude(grade) + magnitude(grade_off)) * 2**-10 + 4 * 2**-25
            assert np.all(gain <= rounding), (strength, np.max(gain - rounding))
    finally:
        prepared.close()
        stock.close()


def test_saturated_colour_without_neutral_neighbours_has_no_surround_repair():
    from hdr_finisher.denoise_clean_cn import mark_surround

    # A coherent colour plateau may trigger the strong-colour detector.
    # No neutral background exists from which to reconstruct its colour.
    fine = np.full((128, 128, 3), [1.6, 1.4, 4.], dtype=np.float32)
    sigma = np.ones(fine.shape[:2], dtype=np.float32)
    uv = fine[..., :2]
    repaired, confidence = mark_surround(uv, uv, fine, sigma, fine[::4, ::4], sigma[::4, ::4], uv)
    np.testing.assert_array_equal(repaired, uv)
    assert not confidence.any()


def test_cn_resize_preserves_raw_stock_and_the_zero_stock_sentinel():
    rgb = np.broadcast_to((.02, .03, -.01), (8, 8, 3))
    evenness = np.full((8, 8), .003)
    delta = np.broadcast_to((-.01, .002), (8, 8, 2))
    stock = np.broadcast_to((-.02, .004), (8, 8, 2))
    box, size, bounds = (0, 0, 8, 8), (4, 4), (0, 0)
    ranges = (2, np.arange(4), np.arange(4))
    for bits in (1, 2):
        # These tiny positive corrections used to collide with trial mode tags.
        tiny = np.broadcast_to(np.array([bits, 0], "<u2").view("<f2"), stock.shape)
        encoded = grain._pack_clean(rgb, delta, evenness, stock=tiny)
        assert np.all(encoded[..., 3] > 2)
        np.testing.assert_array_equal(encoded.view("<f2")[..., 6:8], tiny)
    for reference in (stock, np.zeros_like(stock)):
        packed = grain._pack_clean(rgb, delta, evenness, stock=reference)
        if not reference.any():
            assert np.all(packed[..., 3] == 0x80000000)
        reduced = grain._resize_window(packed, box, size, bounds, ranges, clean=True)
        np.testing.assert_array_equal(reduced, np.broadcast_to(packed[0, 0], reduced.shape))
    # A stock-only native pixel contributes its spot correction at Fit,
    # not zero from the unused fourth word.
    packed = grain._pack_clean(rgb, stock, evenness, stock=np.zeros_like(stock))
    packed[:, :4, 3] = 0
    reduced = grain._resize_window(packed, box, size, bounds, ranges, clean=True)
    assert reduced.view("<f2")[0, 0, 6] < -.015
