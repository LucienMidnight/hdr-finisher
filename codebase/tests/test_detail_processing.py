from __future__ import annotations

import numpy as np

from backend.hdr_finisher.denoise_adaptive import AdaptiveControls, AdaptiveNoiseModel, resolve_adaptive
from backend.hdr_finisher.delivery_frames import DeliveryFrame
from backend.hdr_finisher.detail import apply_detail, apply_detail_to_frame
from backend.hdr_finisher.models import DetailAdjustments, PreviewKind


def _detail_fixture(size: int = 128) -> np.ndarray:
    y, x = np.mgrid[:size, :size].astype(np.float32)
    edge = np.tanh((x - size * 0.5 + 0.18 * (y - size * 0.5)) / 2.5)
    texture = 0.08 * np.sin(x * 0.71) * np.cos(y * 0.43)
    luminance = np.float32(0.18) * np.exp2(0.28 * edge + texture)
    return np.repeat(luminance[..., None], 3, axis=2).astype(np.float32)


def _mean_change(source: np.ndarray, result: np.ndarray) -> float:
    return float(np.mean(np.abs(result - source)))


def _horizontal_gradient(image: np.ndarray) -> float:
    return float(np.mean(np.abs(np.diff(image[..., 1], axis=1))))


def test_sharpen_amount_is_continuous_and_increases_edge_energy() -> None:
    image = _detail_fixture()
    changes = []
    results = []
    for amount in (1.0, 10.0, 80.0):
        result = apply_detail(
            image,
            DetailAdjustments(sharpen_amount=amount, sharpen_radius_px=0.8, sharpen_threshold=10.0),
            PreviewKind.HDR,
        )
        changes.append(_mean_change(image, result))
        results.append(result)

    assert 0.0 < changes[0] < changes[1] < changes[2]
    assert _horizontal_gradient(results[-1]) > _horizontal_gradient(image)


def test_sharpen_limits_only_its_own_contrast_in_preview_and_delivery(tmp_path) -> None:
    for scale, size in ((0.5, 192), (1.0, 384)):
        y, x = np.mgrid[:size, :size].astype(np.float32) / scale
        center = size * 0.5 / scale
        log_luma = 0.36 * np.tanh((x - center + 0.18 * (y - center)) / 2.5)
        log_luma += 0.15 * np.sin(x * 0.71) * np.cos(y * 0.43)
        noisy = np.repeat((0.54 * np.exp2(log_luma))[..., None], 3, axis=2)
        noisy += np.random.default_rng(19).normal(0, 0.002, noisy.shape).astype(np.float32)
        model = AdaptiveNoiseModel(0.0003, 0.00008, 0, ((1., 0.6, 0.36, 0.21, 0.12),) * 3)
        clean = resolve_adaptive(noisy, model, AdaptiveControls(method="clean_grain"))
        assert not np.array_equal(clean, noisy)
        for source in (noisy, clean):
            src_frame = DeliveryFrame.spill(tmp_path / "source.rgb", source)
            dst_frame = DeliveryFrame(tmp_path / "detail.rgb", source.shape)
            for kind in (PreviewKind.SDR, PreviewKind.HDR):
                for texture, clarity in ((-32, 61), (-32, 0), (0, 61), (0, 0)):
                    def grade(amount, threshold=10):
                        return DetailAdjustments(texture_amount=texture, clarity_amount=clarity,
                                                 clarity_radius_percent=0.25, sharpen_amount=amount,
                                                 sharpen_radius_px=0.8, sharpen_threshold=threshold)

                    def draw(amount, threshold=10):
                        return apply_detail(source, grade(amount, threshold), kind, source_pixel_scale=scale)

                    baseline = draw(0)
                    # The fixture's sharpen band is below the highest threshold:
                    # even Amount 200 must leave the other controls bit-exact.
                    np.testing.assert_array_equal(draw(200, 100), baseline)
                    near_zero, seven, full = (draw(amount) for amount in (0.0002, 7, 200))
                    assert _mean_change(baseline, near_zero) < 1e-6
                    assert _mean_change(baseline, seven) < _mean_change(baseline, full)
                    if source is noisy:
                        assert _horizontal_gradient(baseline) < _horizontal_gradient(seven) < _horizontal_gradient(full)
                    # At Threshold 10 even real edges can be effectively
                    # gated after Clean Grain. Threshold 0 must respond.
                    assert _mean_change(baseline, draw(200, 0)) > _mean_change(baseline, full)

                    if texture and clarity:
                        apply_detail_to_frame(src_frame, dst_frame, grade(200), kind, scale, rows=67)
                        with dst_frame.map("r") as delivered:
                            np.testing.assert_array_equal(delivered, full)


def test_sharpen_radius_and_threshold_have_independent_effects() -> None:
    image = _detail_fixture()
    small_radius = apply_detail(
        image,
        DetailAdjustments(sharpen_amount=80.0, sharpen_radius_px=0.3, sharpen_threshold=0.0),
        PreviewKind.HDR,
    )
    large_radius = apply_detail(
        image,
        DetailAdjustments(sharpen_amount=80.0, sharpen_radius_px=3.0, sharpen_threshold=0.0),
        PreviewKind.HDR,
    )
    high_threshold = apply_detail(
        image,
        DetailAdjustments(sharpen_amount=80.0, sharpen_radius_px=3.0, sharpen_threshold=100.0),
        PreviewKind.HDR,
    )

    assert _mean_change(small_radius, large_radius) > 1e-5
    assert _mean_change(image, high_threshold) < _mean_change(image, large_radius)


def test_sharpen_preserves_flat_fields_exactly() -> None:
    image = np.full((64, 64, 3), 0.18, dtype=np.float32)
    result = apply_detail(
        image,
        DetailAdjustments(sharpen_amount=200.0, sharpen_radius_px=3.0, sharpen_threshold=0.0),
        PreviewKind.HDR,
    )

    np.testing.assert_array_equal(result, image)


def test_texture_does_not_halo_thin_high_contrast_wires() -> None:
    height, width = 32, 2048
    center = width // 2

    for background, wire in ((0.5, 0.02), (0.05, 1.0)):
        image = np.full((height, width, 3), background, dtype=np.float32)
        image[:, center, :] = wire
        result = apply_detail(
            image,
            DetailAdjustments(texture_amount=100.0),
            PreviewKind.HDR,
        )

        neighboring_change = np.abs(np.delete(result - image, center, axis=1))
        assert float(np.max(neighboring_change)) < 0.005


def test_texture_edge_protection_retains_low_amplitude_surface_detail() -> None:
    height, width = 64, 2048
    y, x = np.mgrid[:height, :width].astype(np.float32)
    luminance = np.float32(0.18) * np.exp2(0.08 * np.sin(x * 0.71) * np.cos(y * 0.43))
    image = np.repeat(luminance[..., None], 3, axis=2).astype(np.float32)

    result = apply_detail(
        image,
        DetailAdjustments(texture_amount=100.0),
        PreviewKind.HDR,
    )

    assert _mean_change(image, result) > 0.001
    assert float(np.std(result[..., 1])) > float(np.std(image[..., 1]))


def test_texture_prefers_surface_detail_at_a_fixed_native_scale() -> None:
    def picture(period, width):
        x = np.arange(width, dtype=np.float32)
        stripe = np.float32(.18) * np.exp2(.08 * np.sin(x * (2 * np.pi / period) + .4))
        return np.broadcast_to(stripe[None, :, None], (48, width, 3)).copy()

    settings = DetailAdjustments(texture_amount=100)
    source = picture(12, 480)
    result = apply_detail(source, settings, PreviewKind.HDR)
    response = _mean_change(source[:, 24:-24], result[:, 24:-24])
    for period in (2, 60):
        other = picture(period, 480)
        adjusted = apply_detail(other, settings, PreviewKind.HDR)
        assert response > 3 * _mean_change(other[:, 24:-24], adjusted[:, 24:-24])
    wide_result = apply_detail(picture(12, 1920), settings, PreviewKind.HDR)
    np.testing.assert_array_equal(result[:, 24:-24], wide_result[:, 24:456])


def test_sharpen_halo_stays_within_the_local_neighbourhood_bound() -> None:
    """A specular edge must not be sharpened into a value the picture never held.

    The final-output highlight limiter anchors its shoulder on the finished
    image, so unbounded sharpening ringing would silently reshape the delivered
    highlight rolloff.
    """
    image = np.full((64, 64, 3), 1e-6, dtype=np.float32)
    image[24:40, 24:40, :] = 12.0

    result = apply_detail(
        image,
        DetailAdjustments(sharpen_amount=100.0, sharpen_radius_px=0.8, sharpen_threshold=10.0),
        PreviewKind.HDR,
    )

    # 0.25 EV is the absolute halo allowance. Without it the range-relative
    # fence reads the near-black background as a seventeen-stop local range and
    # permits a two-stop excursion.
    assert float(np.max(result)) <= float(np.max(image)) * 2.0 ** 0.25 + 1e-4
    # The bound must not turn sharpening off at the edge it is protecting.
    assert _mean_change(image, result) > 1e-4


def test_sharpen_amount_keeps_responding_under_the_halo_bound() -> None:
    """The halo cap trims excursions without behaving like a strict fence.

    Amount must keep changing the picture while the bound holds the peak, so the
    final-output limiter sees a stable anchor at every Amount.
    """
    image = _detail_fixture()
    changes = []
    peaks = []
    for amount in (20.0, 83.0, 150.0):
        result = apply_detail(
            image,
            DetailAdjustments(sharpen_amount=amount, sharpen_radius_px=0.8, sharpen_threshold=10.0),
            PreviewKind.HDR,
        )
        changes.append(_mean_change(image, result))
        peaks.append(float(np.max(result)))

    assert changes[0] < changes[1] < changes[2]
    assert max(peaks) <= float(np.max(image)) * 2.0 ** 0.25 + 1e-4
    assert abs(peaks[-1] - peaks[0]) < 1e-5


def test_sdr_detail_preserves_headroom_before_film_look() -> None:
    # Display-linear SDR can exceed white before Film Look's negative/scanner.
    # Detail must change local contrast without replacing that range with 1.0.
    image = _detail_fixture() * np.float32(8.0)
    actual = apply_detail(image, DetailAdjustments(clarity_amount=21), PreviewKind.SDR)
    assert np.all(actual > 1.0)
    assert float(np.std(actual)) > float(np.std(image))
    # Sharpen must also preserve this input range at native pixel scale.
    sharpened = apply_detail(image, DetailAdjustments(sharpen_amount=55), PreviewKind.SDR)
    assert np.percentile(sharpened, 95) > 1.0


def test_sdr_local_detail_retains_headroom_through_mask_mix():
    from backend.hdr_finisher.local_adjustments import apply_local_stack, _apply_local_grade
    from backend.hdr_finisher.models import LocalAdjustment, LocalGrade, GeometryAdjustments
    image = _detail_fixture(48) * np.float32(4.4)
    local = LocalAdjustment(sdr_grade=LocalGrade(detail=DetailAdjustments(clarity_amount=21, sharpen_amount=55)))
    local.mask.leaf.type = 'linear_gradient'
    local.mask.leaf.start.x = 0
    local.mask.leaf.end.x = 1
    mask = np.full(image.shape[:2], 255, dtype=np.uint8)
    mask[:, -1] = 0
    result = apply_local_stack(image, image, [local], PreviewKind.SDR, GeometryAdjustments(), compiled_masks={local.id: mask})
    assert result.max() > 1
    # A zero-influence edge must not clip just because a local exists elsewhere.
    np.testing.assert_array_equal(result[:, -1], image[:, -1])
    assert _apply_local_grade(image, local.sdr_grade, PreviewKind.SDR).max() > 1


def test_odd_frame_texture_and_tier_f_are_independent_of_delivery_strip_origin(tmp_path):
    """Odd right/bottom cells, then three different unaligned delivery cuts."""
    import math
    from backend.hdr_finisher.detail import clarity_map_plan
    from backend.hdr_finisher.global_clarity import build_clarity_structure
    from tools.perf_prototypes.detail_multiscale import clarity_layer, resolve, tier_f

    y, x = np.mgrid[:517, :2591].astype(np.float32)
    luma = .34 * np.exp2(.3 * np.tanh((x - 1199 - y * .7) / 5) + .18 * np.sin(x / 3) * np.cos(y / 7))
    image = np.stack((luma, luma * 1.06, luma * .91), axis=-1).astype(np.float32)
    height, width = luma.shape
    diagonal = math.hypot(height, width)
    src = DeliveryFrame.spill(tmp_path / "source.rgb", image)
    dst = DeliveryFrame(tmp_path / "detail.rgb", image.shape)
    percent = 1.9
    assert clarity_map_plan(diagonal * percent / 100)["scale"] == 16
    layer = clarity_layer(tier_f(image), diagonal, percent)
    structure = build_clarity_structure(image, percent)
    for amount in (-50, 50):
        grade = DetailAdjustments(texture_amount=amount, clarity_amount=50, clarity_radius_percent=percent,
                                  sharpen_amount=80, sharpen_radius_px=.8)
        exact = apply_detail(image, grade, PreviewKind.HDR)
        # The historical Phase 1 oracle is still a Clarity check, not an
        # oracle for today's intentionally different Texture band.
        no_texture = grade.model_copy(update={"texture_amount": 0})
        prototype = resolve(image, (0, 0, width, height), (height, width), no_texture, layer)
        np.testing.assert_array_equal(apply_detail(image, no_texture, PreviewKind.HDR), prototype)
        for rows in (65, 127, 211):
            apply_detail_to_frame(src, dst, grade, PreviewKind.HDR, rows=rows)
            with dst.map("r") as delivered:
                np.testing.assert_array_equal(delivered, exact)
        # Global Clarity interpolates one field in whole-frame coordinates,
        # including the odd final row and a strip cut between map texels.
        global_exact = apply_detail(image, grade, PreviewKind.HDR, clarity_field=structure)
        apply_detail_to_frame(src, dst, grade, PreviewKind.HDR, rows=65, clarity_field=structure)
        with dst.map("r") as delivered:
            np.testing.assert_array_equal(delivered, global_exact)


def test_local_tier_f_uses_the_ordered_unmasked_candidate(tmp_path):
    from backend.hdr_finisher.local_adjustments import apply_local_stack, apply_local_stack_to_frame
    from backend.hdr_finisher.models import GeometryAdjustments, LocalAdjustment, LocalGrade, MaskExpression, MaskLeaf

    y, x = np.mgrid[:343, :1697].astype(np.float32)
    luma = .40 * np.exp2(.5 * np.sin(x / 50) + .2 * np.cos(y / 7))
    image = np.repeat(luma[..., None], 3, axis=2)
    geometry = GeometryAdjustments()

    def local(exposure, detail):
        return LocalAdjustment(hdr_grade=LocalGrade(exposure=exposure, detail=detail),
                               mask=MaskExpression(leaf=MaskLeaf(type="linear_gradient", start={"x": 0, "y": 0}, end={"x": 1, "y": 1})))

    first = local(.4, DetailAdjustments(texture_amount=20))
    second = local(-.15, DetailAdjustments(clarity_amount=60, clarity_radius_percent=2.1))
    mask_arrays = {first.id: (x % 248).astype(np.uint8), second.id: (y % 255).astype(np.uint8)}
    masks = {key: DeliveryFrame.spill(tmp_path / key, value)
             for key, value in mask_arrays.items()}
    source = DeliveryFrame.spill(tmp_path / "source.rgb", image)
    scratch = DeliveryFrame(tmp_path / "scratch.rgb", image.shape)
    reference = DeliveryFrame.spill(tmp_path / "reference.rgb", image)
    direct = apply_local_stack(image, image, [first, second], PreviewKind.HDR, geometry,
                               compiled_masks=mask_arrays)
    out = apply_local_stack_to_frame(source, scratch, reference, [first, second], PreviewKind.HDR,
                                     geometry, compiled_masks=masks, rows=73)
    with out.map("r") as rendered:
        np.testing.assert_array_equal(rendered, direct)
