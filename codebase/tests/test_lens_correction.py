import lensfunpy
import numpy as np
import pytest

from hdr_finisher import lens_correction, raw_import
from hdr_finisher.models import LensCorrectionSettings


CANON_PROFILE = "Canon|Canon EOS 60D|Canon EF-S|Canon|Canon EF-S 18-135mm f/3.5-5.6 IS STM"
SONY_IDENTITY = dict(camera_maker="Sony", camera_model="ILCE-7RM3", lens_maker="Sigma", lens_name="65mm F2")


def numpy_keys_bicubic(image, coordinates):
    """Keys a=-0.75, with float64 weights and signed central 2x2 extrema."""
    height, width = image.shape[:2]

    def axis(v, length):
        v = np.clip(v.astype(np.float64), 0, length - 1)
        center = v.astype(np.intp)
        t = v - center
        s = 1.0 - t
        t2, s2 = t * t, s * s
        weights = ((-0.75 * t) * s2, 1.0 + t2 * (1.25 * t - 2.25),
                   1.0 + s2 * (1.25 * s - 2.25), (-0.75 * s) * t2)
        return [np.clip(center + offset, 0, length - 1) for offset in (-1, 0, 1, 2)], weights

    def sample(plane, xy):
        cols, wx = axis(xy[..., 0], width)
        rows, wy = axis(xy[..., 1], height)
        # Seed the reduction with its first term to preserve signed zero.
        horizontal = [sum((plane[y, x] * w for x, w in zip(cols[1:], wx[1:])),
                          plane[y, cols[0]] * wx[0]) for y in rows]
        terms = [w * row for w, row in zip(wy, horizontal)]
        value = sum(terms[1:], terms[0])
        a, b, c, d = (plane[y, x] for y in rows[1:3] for x in cols[1:3])
        lo = np.minimum(np.minimum(a, b), np.minimum(c, d))
        hi = np.maximum(np.maximum(a, b), np.maximum(c, d))
        return np.where(value < lo, lo, np.where(value > hi, hi, value)).astype(np.float32)

    if image.ndim == 2:
        return sample(image, coordinates)
    return np.stack([sample(image[..., c], coordinates[..., c, :] if coordinates.ndim == 4 else coordinates)
                     for c in range(3)], axis=-1)


def reference_frame(image, settings, identity):
    database = lensfunpy.Database()
    resolved = raw_import._resolve_lens_profile(
        database, settings, **dict(dict.fromkeys(SONY_IDENTITY), **identity),
    )
    camera, lens, _ = resolved
    height, width = image.shape[:2]
    modifier = lensfunpy.Modifier(lens, camera.crop_factor, width, height)
    modifier.initialize(
        settings.focal_length_mm, settings.aperture, settings.focus_distance_m or 1000,
        scale=0, pixel_format=np.float32, flags=raw_import._lens_flags(settings, lensfunpy),
    )
    magnitudes = np.abs(image)
    if settings.vignetting:
        applied = modifier.apply_color_modification(magnitudes)
        assert applied == bool(lens.calib_vignetting)
        np.copysign(magnitudes, image, out=magnitudes)
    else:
        magnitudes = image
    coordinates = (modifier.apply_subpixel_geometry_distortion() if settings.chromatic_aberration
                   else modifier.apply_geometry_distortion())
    assert coordinates is not None
    return numpy_keys_bicubic(magnitudes, coordinates), magnitudes


def canon_settings(**overrides):
    return LensCorrectionSettings(
        mode="manual", profile_id=CANON_PROFILE, focal_length_mm=18, aperture=3.5, focus_distance_m=10,
    ).model_copy(update=overrides)


@pytest.mark.parametrize("chromatic", [False, True])
@pytest.mark.parametrize(("profile", "vignetting", "height"), [
    ("canon", True, 147), ("canon", False, 147), ("sony", True, 149), ("sony", False, 11),
])
def test_native_lens_bytes_match_whole_frame_numpy(profile, vignetting, height, chromatic):
    if profile == "canon":
        settings = canon_settings(chromatic_aberration=chromatic, vignetting=vignetting)
        identity = {}
    else:
        settings = LensCorrectionSettings(
            mode="auto", focal_length_mm=65, aperture=2, chromatic_aberration=chromatic, vignetting=vignetting,
        )
        identity = SONY_IDENTITY
    image = np.random.default_rng(74).standard_normal((height, 417, 3), dtype=np.float32)
    image[0, ::2] = -0.0
    image[-1, 1::2] = 0.0
    expected, _ = reference_frame(image, settings, identity)
    original = image.tobytes()
    actual, metadata = raw_import.apply_lens_correction(image, settings, **identity)
    assert metadata["applied"]
    assert actual.tobytes() == expected.tobytes()
    assert image.tobytes() == original


def test_owned_lens_input_is_vignetted_in_place_and_remaps_into_memmap(tmp_path):
    settings = canon_settings()
    image = np.random.default_rng(75).standard_normal((147, 417, 3), dtype=np.float32)
    expected, vignetted = reference_frame(image, settings, {})
    output = np.memmap(tmp_path / "output.f32", shape=image.shape, dtype=np.float32, mode="w+")
    try:
        actual, _ = raw_import.apply_lens_correction(
            image, settings, consume_input=True, allocate_output=lambda shape: output,
        )
        assert image.tobytes() == vignetted.tobytes()
        assert actual is output
        assert output.tobytes() == expected.tobytes()
    finally:
        output._mmap.close()


def test_noise_floor_samples_the_vignetted_unwarped_pixels():
    from hdr_finisher.denoise_adaptive import estimate_adaptive_model

    settings = canon_settings()
    image = np.random.default_rng(76).uniform(0., .15, (147, 417, 3)).astype(np.float32)
    expected, vignetted = reference_frame(image, settings, {})
    assert not np.array_equal(vignetted, image)
    corrected, lens = raw_import.apply_lens_correction(image, settings)
    np.testing.assert_array_equal(corrected, expected)
    assert lens["pre_tca_noise_model"] == estimate_adaptive_model(vignetted).as_dict()


@pytest.mark.parametrize("changes", [
    dict(mode="off"), dict(chromatic_aberration=False, distortion=False),
    dict(chromatic_aberration=False, vignetting=False),
])
def test_disabled_tca_does_not_measure_a_noise_floor(changes, monkeypatch):
    def unexpected(*args):
        pytest.fail("An inactive TCA measured the source")

    monkeypatch.setattr(raw_import, "measure_pre_tca_noise", unexpected)
    _, metadata = raw_import.apply_lens_correction(np.ones((28, 39, 3), dtype=np.float32),
                                                   canon_settings(**changes))
    assert "pre_tca_noise_model" not in metadata


def test_distortion_coordinates_are_not_evidence_of_active_tca(monkeypatch):
    # A named profile can advertise TCA but the initialized modifier may not
    # activate it for these correction inputs. Geometry still runs.
    settings = canon_settings(vignetting=False)
    image = np.arange(28*39*3, dtype=np.float32).reshape(28, 39, 3)
    def modifier(shape, *_args, **_kwargs):
        return actual(shape, settings.model_copy(update={"chromatic_aberration": False}),
                      camera_maker=None, camera_model=None, lens_maker=None, lens_name=None)
    actual = raw_import._lens_modifier
    monkeypatch.setattr(raw_import, "_lens_modifier", modifier)
    monkeypatch.setattr(raw_import, "correct_frame", lambda pixels, mod, **opts:
                        numpy_keys_bicubic(pixels, mod.apply_subpixel_geometry_distortion()))
    corrected, metadata = raw_import.apply_lens_correction(image, settings)
    assert metadata["profile"]["chromatic_aberration"]
    assert "pre_tca_noise_model" not in metadata
    assert not np.array_equal(image, corrected)


def test_pre_tca_measurement_requires_a_real_remap(monkeypatch):
    from types import SimpleNamespace

    settings = canon_settings(vignetting=False)
    image = np.ones((28, 39, 3), dtype=np.float32)
    modifier = SimpleNamespace(height=28, apply_subpixel_geometry_distortion=lambda **kw: None,
                               apply_subpixel_distortion=lambda **kw: np.zeros((1, 1, 3, 2)))
    metadata = {"applied": True, "vignetting": False,
                "profile": {"chromatic_aberration": True}}
    monkeypatch.setattr(raw_import, "_lens_modifier", lambda *args, **kw: (modifier, metadata))
    monkeypatch.setattr(raw_import, "measure_pre_tca_noise", lambda *args: pytest.fail("No Lensfun remap"))
    corrected, metadata = raw_import.apply_lens_correction(image, settings)
    np.testing.assert_array_equal(corrected, image)
    assert "pre_tca_noise_model" not in metadata


@pytest.mark.parametrize("workers", [1, 4])
@pytest.mark.parametrize("failure", ["setup", "mid_image"])
def test_lens_strip_failure_restarts_with_native_strips(failure, workers, monkeypatch):
    import threading

    settings = canon_settings()
    image = np.random.default_rng(75).standard_normal((147, 417, 3), dtype=np.float32)
    expected, _ = reference_frame(image, settings, {})
    allocations = []
    failures = []
    failure_lock = threading.Lock()
    # Four workers cover the pool's cancellation and teardown before the retry.
    monkeypatch.setattr(lens_correction, "logical_cpus", lambda: workers)

    def allocate(shape):
        allocations.append(np.empty(shape, dtype=np.float32))
        return allocations[-1]

    def one_failure(method, should_fail):
        real = getattr(lens_correction, method)

        def call(*args):
            with failure_lock:
                fail = not failures and should_fail(args)
                if fail:
                    failures.append(True)
            if fail:
                raise lens_correction.LensStripError("test coordinate failure")
            return real(*args)

        monkeypatch.setattr(lens_correction, method, call)

    if failure == "setup":
        one_failure("_capture_rows", lambda args: True)
    else:
        one_failure("_generate", lambda args: args[4] == lens_correction.COORDINATE_ROWS)

    actual, _ = raw_import.apply_lens_correction(image, settings, allocate_output=allocate)
    assert failures == [True]
    assert len(allocations) == 1 and actual is allocations[0]
    assert actual.tobytes() == expected.tobytes()


def test_native_lens_cancellation_between_strips_leaves_later_rows_unwritten(monkeypatch):
    image = np.ones((147, 417, 3), dtype=np.float32)
    output = np.zeros_like(image)
    monkeypatch.setattr(lens_correction, "logical_cpus", lambda: 1)
    with pytest.raises(raw_import.RawImportError, match="Import cancelled"):
        raw_import.apply_lens_correction(
            image, canon_settings(vignetting=False), allocate_output=lambda shape: output,
            cancelled=lambda: bool(output[0, 0, 0]),
        )
    assert np.all(output[:lens_correction.COORDINATE_ROWS] == 1)
    assert not np.any(output[lens_correction.COORDINATE_ROWS:])


@pytest.mark.parametrize("chromatic", [False, True])
def test_native_lens_tile_clamps_edges_and_keeps_weights_in_frame_coordinates(chromatic):
    rng = np.random.default_rng(31)
    image = rng.standard_normal((19, 23, 3), dtype=np.float32)
    origin = (0, 4)
    tile = image[origin[1]:, :13]
    xy = rng.uniform([-3, 5.25], [10, 21], (7, 13, 2)).astype(np.float32)
    xy[0, :2] = [[-3, 5.25], [10, 21]]
    coords = np.stack([xy, xy - 0.1, xy + 0.1], axis=2) if chromatic else xy
    expected = numpy_keys_bicubic(image, coords)
    actual = lens_correction.remap_region(
        tile, coords, frame_shape=image.shape[:2], origin=origin, check=lambda: None,
    )
    assert actual.tobytes() == expected.tobytes()


def test_native_lens_tile_refuses_missing_bicubic_halo():
    image = np.ones((9, 11, 3), dtype=np.float32)
    xy = np.array([[[4.5, 3.5]]], dtype=np.float32)
    # The central 2x2 would suffice for bilinear, but is not the full stencil.
    with pytest.raises(ValueError, match="source tile halo"):
        lens_correction.remap_region(
            image[3:5, 4:6], xy, frame_shape=image.shape[:2], origin=(4, 3), check=lambda: None,
        )


def _remap(image, xy):
    return lens_correction.remap_region(
        image, xy, frame_shape=image.shape[:2], origin=(0, 0), check=lambda: None,
    )


def test_native_lens_preserves_signed_shadows_and_hdr_highlights():
    color = np.array([-0.04, 12.5, -0.01], dtype=np.float32)
    image = np.broadcast_to(color, (6, 7, 3))
    xy = np.array([[[2.37, 3.63], [4.36, 0.29], [-np.inf, np.inf]]], dtype=np.float32)
    assert _remap(image, xy).tobytes() == np.broadcast_to(color, (1, 3, 3)).tobytes()


@pytest.mark.parametrize("phase", [0.25, 0.5])
def test_native_lens_hdr_point_has_no_undershoot_or_spill_outside_its_central_neighbours(phase):
    dark = np.float32(0.01)
    image = np.full((9, 9, 3), dark, dtype=np.float32)
    image[4, 4] = 10.0
    axis = np.arange(9, dtype=np.float32) + phase
    xy = np.stack(np.meshgrid(axis, axis), axis=-1)
    actual = _remap(image, xy)
    touches_point = ((3 <= xy[..., 0]) & (xy[..., 0] < 5)
                     & (3 <= xy[..., 1]) & (xy[..., 1] < 5))
    assert actual.min() == dark
    assert actual.max() > 1.0
    assert np.all(actual[~touches_point] == dark)
    assert actual.tobytes() == numpy_keys_bicubic(image, xy).tobytes()


def test_native_lens_shared_coordinates_match_separate_rgb_coordinates_bit_for_bit():
    rng = np.random.default_rng(625)
    image = rng.normal(size=(13, 17, 3)).astype(np.float32) * 4
    xy = rng.uniform([-2, -2], [18, 14], (8, 19, 2)).astype(np.float32)
    same_rgb_xy = np.repeat(xy[..., None, :], 3, axis=2)
    assert _remap(image, xy).tobytes() == _remap(image, same_rgb_xy).tobytes()


@pytest.mark.parametrize("bad", [np.nan, np.inf, -np.inf])
def test_native_lens_rejects_nonfinite_samples_even_at_zero_weight(bad):
    image = np.ones((5, 5, 3), dtype=np.float32)
    image[1, 1, 0] = bad  # Outer tap of the stencil at (2, 2).
    with pytest.raises(ValueError, match="invalid samples"):
        _remap(image, np.array([[[2, 2]]], dtype=np.float32))


@pytest.mark.parametrize("axis", [0, 1])
def test_native_lens_rejects_nan_coordinates_in_each_axis(axis):
    image = np.ones((5, 5, 3), dtype=np.float32)
    xy = np.full((1, 1, 3, 2), 2, dtype=np.float32)
    xy[0, 0, 2, axis] = np.nan
    with pytest.raises(ValueError, match="invalid samples"):
        _remap(image, xy)


def test_native_lens_database_keeps_search_signatures_and_refuses_mounts():
    native = lens_correction.native_lens_database()
    cameras = native.find_cameras("Canon", "Canon EOS 60D", loose_search=True)
    assert cameras and native.find_cameras(maker="Canon", model="Canon EOS 60D")
    assert native.find_lenses(cameras[0], None, "EF-S 18-135mm", loose_search=True)
    with pytest.raises(NotImplementedError):
        native.mounts
    with pytest.raises(NotImplementedError):
        native.find_mount("Canon EF-S")


@pytest.mark.parametrize("source_shape,coordinate_shape", [
    ((4, 5), (2, 3, 2)),
    ((4, 5, 1), (2, 3, 2)),
    ((4, 5, 4), (2, 3, 2)),
    ((0, 5, 3), (2, 3, 2)),
    ((4, 5, 3), (2, 3, 3)),
    ((4, 5, 3), (2, 3, 2, 2)),
])
def test_lens_tile_rejects_unsafe_native_buffer_layouts(source_shape, coordinate_shape, monkeypatch):
    # Wrong channel/coordinate strides can read or write past the native buffer.
    monkeypatch.setattr(lens_correction, "_library", lambda: pytest.fail("unsafe native call"))
    with pytest.raises(ValueError, match="RGB tile|coordinate layout"):
        lens_correction.remap_region(
            np.zeros(source_shape, np.float32), np.zeros(coordinate_shape, np.float32),
            frame_shape=(4, 5), origin=(0, 0), check=lambda: None,
        )
