from __future__ import annotations

from pathlib import Path
import sys
from types import SimpleNamespace

import numpy as np
import pytest

from hdr_finisher import raw_import
from hdr_finisher.models import (
    LensCorrectionSettings,
    RawHighlightReconstructionSettings,
    RawImportSettings,
)
from hdr_finisher.raw_import import (
    CAMERA_LINEAR_PIPELINE,
    LEGACY_RAW_PIPELINE,
    LIBRAW_MATRIX_REFERENCE_WHITE_D65,
    CameraLinearMetadata,
    RawImportError,
    _apply_raw_highlight_reconstruction,
    _camera_linear_metadata_from_libraw,
    _camera_rgb_to_acescg_float32,
    _normalize_camera_rgb_float32,
    _transport_diagnostics,
    decode_raw,
)


def _raw_metadata(**updates: object) -> dict[str, object]:
    values: dict[str, object] = {
        "raw_pattern": np.asarray([[0, 1], [3, 2]], dtype=np.uint8),
        "num_colors": 3,
        "color_desc": b"RGBG",
        "black_level_per_channel": [100, 100, 100, 100],
        "camera_white_level_per_channel": [1100, 1100, 1100, 1100],
        "white_level": 1200,
        "camera_whitebalance": [2.0, 1.0, 1.5, 1.0],
        "daylight_whitebalance": [1.8, 1.0, 1.3, 0.0],
        "rgb_xyz_matrix": np.asarray(
            [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0], [0.0, 0.0, 0.0]],
            dtype=np.float32,
        ),
        "sizes": SimpleNamespace(width=4, height=4, raw_width=4, raw_height=4, flip=0),
        "lens": None,
        "other": None,
    }
    values.update(updates)
    values["raw_colors_visible"] = np.tile(values["raw_pattern"], (2, 2))
    return values


def _metadata(**updates: object) -> CameraLinearMetadata:
    values: dict[str, object] = {
        "black_level": np.asarray([100.0, 100.0, 100.0]),
        "white_level": np.asarray([1100.0, 1100.0, 1100.0]),
        "raw_black_level": np.asarray([100.0, 100.0, 100.0, 100.0]),
        "raw_white_level": np.asarray([1100.0, 1100.0, 1100.0, 1100.0]),
        "raw_pattern": np.asarray([[0, 1], [3, 2]], dtype=np.uint8),
        "raw_channel_to_rgb": np.asarray([0, 1, 2, 1], dtype=np.int8),
        "as_shot_wb": np.asarray([1.0, 1.0, 1.0]),
        "camera_to_xyz_d65": np.eye(3),
        "camera_to_acescg": np.eye(3),
        "color_description": "RGBG",
        "normalization_basis": "camera_white_minus_black",
        "matrix_source": "synthetic",
        "matrix_reference_white": "D65",
        "white_level_source": "camera_white_level_per_channel",
        "wb_channel_sources": ("R", "G", "B"),
    }
    values.update(updates)
    return CameraLinearMetadata(**values)  # type: ignore[arg-type]


def _install_rawpy(
    monkeypatch: pytest.MonkeyPatch,
    transport: np.ndarray,
    **metadata_updates: object,
) -> tuple[dict[str, object], type]:
    calls: dict[str, object] = {}
    attributes = _raw_metadata(**metadata_updates)

    class FakeRaw:
        def __init__(self) -> None:
            self.raw_image_visible = np.full((4, 4), int(transport.flat[0]), dtype=np.uint16)

        def __enter__(self):
            return self

        def __exit__(self, *_args: object) -> bool:
            return False

        def postprocess(self, **kwargs: object) -> np.ndarray:
            calls.update(kwargs)
            return transport.copy()

    for name, value in attributes.items():
        setattr(FakeRaw, name, value)
    fake_rawpy = SimpleNamespace(
        __version__="0.27.0",
        libraw_version=(0, 22, 1),
        imread=lambda _path: FakeRaw(),
        DemosaicAlgorithm=SimpleNamespace(AHD="AHD"),
        ColorSpace=SimpleNamespace(ACES="ACES", raw="raw"),
        HighlightMode=SimpleNamespace(Clip="Clip"),
    )
    monkeypatch.setitem(sys.modules, "rawpy", fake_rawpy)
    monkeypatch.setattr("hdr_finisher.raw_import._read_raw_exif", lambda _path: ({}, None))
    return calls, FakeRaw


def test_decode_raw_is_only_the_ordered_phase_coordinator(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    events: list[str] = []
    inspection = object()
    plan = object()
    decoded = object()
    image = np.zeros((1, 1, 3), dtype=np.float32)
    corrected = SimpleNamespace(image=image)
    metadata = {"raw_input": True}

    monkeypatch.setattr(
        raw_import,
        "_inspect_raw",
        lambda *_args, **_kwargs: events.append("inspect") or inspection,
    )
    monkeypatch.setattr(
        raw_import,
        "_build_raw_decode_plan",
        lambda _settings, value: events.append("plan") or (plan if value is inspection else None),
    )
    monkeypatch.setattr(
        raw_import,
        "_execute_raw_decode",
        lambda *_args, **_kwargs: events.append("execute") or decoded,
    )
    monkeypatch.setattr(
        raw_import,
        "_apply_raw_corrections",
        lambda *_args, **_kwargs: events.append("correct") or corrected,
    )
    monkeypatch.setattr(
        raw_import,
        "_build_raw_provenance",
        lambda *_args, **_kwargs: events.append("provenance") or metadata,
    )

    actual_image, actual_metadata = decode_raw(tmp_path / "source.raw", RawImportSettings())

    assert events == ["inspect", "plan", "execute", "correct", "provenance"]
    assert actual_image is image
    assert actual_metadata is metadata


def test_bridge_develops_below_black_samples_and_records_signed_transport(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    transport = np.full((4, 4, 3), 80, dtype=np.uint16)
    calls, _ = _install_rawpy(monkeypatch, transport)
    path = tmp_path / "ordinary.cr2"
    path.write_bytes(b"synthetic")

    image, metadata = decode_raw(
        path, RawImportSettings(lens=LensCorrectionSettings(mode="off"))
    )

    assert calls == {}
    assert np.all(image < 0)
    assert np.isfinite(image).all()
    assert image.dtype == np.float32
    assert image.flags.c_contiguous
    development = metadata["raw_development"]
    assert development["pipeline"] == CAMERA_LINEAR_PIPELINE
    assert metadata["raw_pipeline"] == CAMERA_LINEAR_PIPELINE
    assert development["transport_exact_65535_count"] == [0, 0, 0]
    assert development["transport_channel_maximum"] == [-20, -20, -20]
    assert development["black_subtracted_exactly_once"] is True
    assert development["highlight_reconstruction"]["enabled"] is True
    assert development["highlight_reconstruction"]["applied"] is True
    assert metadata["bit_depth"] == "signed float32 camera-RGB development"


def test_opposed_color_reconstruction_repairs_clipped_green_before_ahd() -> None:
    metadata = _metadata(as_shot_wb=np.asarray([2.0, 1.0, 1.5]))
    mosaic = np.full((9, 9), 900, dtype=np.uint16)
    mosaic[4, 5] = 1100  # green photosite in the RGBG pattern
    original = mosaic.copy()
    raw = SimpleNamespace(raw_image_visible=mosaic)
    settings = RawImportSettings(
        lens=LensCorrectionSettings(mode="off"),
        highlight_reconstruction=RawHighlightReconstructionSettings(
            enabled=True,
            method="opposed_color_v1",
            clipping_threshold=1.0,
        ),
    )

    diagnostics = _apply_raw_highlight_reconstruction(raw, metadata, settings)

    assert diagnostics["applied"] is True
    assert diagnostics["clipped_photosites_per_rgb"] == [0, 1, 0]
    assert diagnostics["reconstructed_photosites_per_rgb"] == [0, 1, 0]
    assert mosaic[4, 5] > original[4, 5]
    unchanged = np.ones(mosaic.shape, dtype=bool)
    unchanged[4, 5] = False
    assert np.array_equal(mosaic[unchanged], original[unchanged])


def test_opposed_color_bypass_does_not_touch_raw_mosaic() -> None:
    metadata = _metadata()
    mosaic = np.full((4, 4), 1100, dtype=np.uint16)
    original = mosaic.copy()
    settings = RawImportSettings(
        highlight_reconstruction=RawHighlightReconstructionSettings(enabled=False)
    )

    diagnostics = _apply_raw_highlight_reconstruction(
        SimpleNamespace(raw_image_visible=mosaic), metadata, settings
    )

    assert diagnostics["applied"] is False
    assert diagnostics["reason"] == "bypassed_in_raw_recipe"
    assert np.array_equal(mosaic, original)


def test_opposed_color_reconstruction_is_deterministic_for_xtrans() -> None:
    pattern = np.asarray(
        [
            [0, 2, 1, 2, 0, 1],
            [1, 1, 0, 1, 1, 2],
            [1, 1, 2, 1, 1, 0],
            [2, 0, 1, 0, 2, 1],
            [1, 1, 2, 1, 1, 0],
            [1, 1, 0, 1, 1, 2],
        ],
        dtype=np.uint8,
    )
    metadata = _metadata(
        raw_pattern=pattern,
        raw_channel_to_rgb=np.asarray([0, 1, 2, -1], dtype=np.int8),
        as_shot_wb=np.asarray([1.2, 1.0, 2.2]),
    )
    source = np.full((12, 12), 900, dtype=np.uint16)
    source[6, 8] = 1100  # green in this X-Trans phase
    settings = RawImportSettings()
    first = source.copy()
    second = source.copy()

    first_diagnostics = _apply_raw_highlight_reconstruction(
        SimpleNamespace(raw_image_visible=first), metadata, settings
    )
    second_diagnostics = _apply_raw_highlight_reconstruction(
        SimpleNamespace(raw_image_visible=second), metadata, settings
    )

    assert np.array_equal(first, second)
    assert first_diagnostics == second_diagnostics
    assert first_diagnostics["reconstructed_photosites_per_rgb"] == [0, 1, 0]
    assert first[6, 8] > source[6, 8]


def test_normalization_does_not_subtract_black_twice_and_does_not_clip() -> None:
    transport = np.asarray([[[0, 1000, 2000]]], dtype=np.uint16)
    normalized = _normalize_camera_rgb_float32(transport, _metadata())

    assert normalized.dtype == np.float32
    assert np.array_equal(normalized, np.asarray([[[0.0, 1.0, 2.0]]], dtype=np.float32))


def test_wb_maps_rgbg_through_color_desc_with_green_reference() -> None:
    raw = SimpleNamespace(**_raw_metadata(camera_whitebalance=[4.0, 2.0, 6.0, 2.0]))
    metadata = _camera_linear_metadata_from_libraw(raw)

    assert np.array_equal(metadata.as_shot_wb, np.asarray([2.0, 1.0, 3.0]))
    assert metadata.wb_channel_sources[1] == "color_desc[1]+color_desc[3]"
    assert np.allclose(metadata.camera_to_xyz_d65 @ np.ones(3), LIBRAW_MATRIX_REFERENCE_WHITE_D65)


def test_xtrans_rgb_metadata_qualifies_with_global_white_fallback() -> None:
    pattern = np.asarray(
        [
            [0, 2, 1, 2, 0, 1],
            [1, 1, 0, 1, 1, 2],
            [1, 1, 2, 1, 1, 0],
            [2, 0, 1, 0, 2, 1],
            [1, 1, 2, 1, 1, 0],
            [1, 1, 0, 1, 1, 2],
        ],
        dtype=np.uint8,
    )
    raw = SimpleNamespace(
        **_raw_metadata(
            raw_pattern=pattern,
            camera_white_level_per_channel=None,
            white_level=4095,
            camera_whitebalance=[2.0, 1.0, 1.5, 0.0],
        )
    )

    metadata = _camera_linear_metadata_from_libraw(raw)

    assert metadata.white_level_source == "libraw_global_white_fallback"
    assert np.array_equal(metadata.white_level, np.full(3, 4095.0))


def test_float32_wb_and_matrix_preserve_negative_and_above_one_values() -> None:
    camera = np.asarray([[[0.75, 0.5, 1.5]]], dtype=np.float32)
    metadata = _metadata(
        as_shot_wb=np.asarray([2.0, 1.0, 1.0]),
        camera_to_acescg=np.asarray(
            [[1.0, -4.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 2.0]], dtype=np.float64
        ),
    )

    converted = _camera_rgb_to_acescg_float32(camera, metadata)

    assert converted.dtype == np.float32
    assert converted[0, 0, 0] == pytest.approx(-0.5)
    assert converted[0, 0, 2] == pytest.approx(3.0)


@pytest.mark.parametrize(
    ("updates", "reason"),
    [
        ({"camera_whitebalance": [0.0, 1.0, 1.0, 1.0]}, "white balance"),
        ({"white_level": 0, "camera_white_level_per_channel": None}, "global white"),
        ({"rgb_xyz_matrix": np.zeros((4, 3))}, "camera matrix"),
        ({"rgb_xyz_matrix": [["invalid"]]}, "camera matrix"),
        ({"color_desc": b"GMCY"}, "non-RGB"),
        ({"num_colors": 4}, "four-color"),
        ({"num_colors": None}, "color count"),
    ],
)
def test_invalid_or_unsupported_metadata_takes_explicit_legacy_fallback(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    updates: dict[str, object],
    reason: str,
) -> None:
    calls, _ = _install_rawpy(monkeypatch, np.full((2, 3, 3), 1000, dtype=np.uint16), **updates)
    path = tmp_path / "fallback.raw"
    path.write_bytes(b"synthetic")

    _, metadata = decode_raw(
        path, RawImportSettings(lens=LensCorrectionSettings(mode="off"))
    )

    assert calls["output_color"] == "ACES"
    assert "no_auto_scale" not in calls
    assert metadata["raw_development"]["pipeline"] == LEGACY_RAW_PIPELINE
    assert reason in metadata["raw_development"]["fallback_reason"]
    assert metadata["raw_pipeline"] == LEGACY_RAW_PIPELINE
    assert reason in metadata["raw_fallback_reason"]


def test_route_selection_depends_on_metadata_not_transport_content(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    pipelines = []
    for index, fill in enumerate((0, 65535)):
        calls, _ = _install_rawpy(
            monkeypatch, np.full((2, 3, 3), fill, dtype=np.uint16)
        )
        path = tmp_path / f"content-{index}.nef"
        path.write_bytes(bytes([index]))
        _, metadata = decode_raw(
            path, RawImportSettings(lens=LensCorrectionSettings(mode="off"))
        )
        pipelines.append(metadata["raw_development"]["pipeline"])
        assert calls == {}
    assert pipelines == [CAMERA_LINEAR_PIPELINE, CAMERA_LINEAR_PIPELINE]


def test_bridge_bounded_stages_honor_cancellation() -> None:
    transport = np.zeros((4, 4, 3), dtype=np.uint16)
    with pytest.raises(RawImportError, match="cancelled"):
        _normalize_camera_rgb_float32(transport, _metadata(), rows=1, cancelled=lambda: True)
    with pytest.raises(RawImportError, match="cancelled"):
        _camera_rgb_to_acescg_float32(
            transport.astype(np.float32), _metadata(), rows=1, cancelled=lambda: True
        )
    with pytest.raises(RawImportError, match="cancelled"):
        _transport_diagnostics(transport, rows=1, cancelled=lambda: True)


def test_bridge_applies_lensfun_after_float_color_development(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _install_rawpy(monkeypatch, np.full((2, 3, 3), 500, dtype=np.uint16))
    events: list[str] = []

    def convert(image: np.ndarray, _metadata: object, **_kwargs: object) -> np.ndarray:
        events.append("float_color")
        image.fill(np.float32(2.5))
        return image

    def correct(image: np.ndarray, *_args: object, **_kwargs: object):
        events.append("lensfun")
        assert image.dtype == np.float32
        assert np.all(image == np.float32(2.5))
        return image, {"mode": "manual", "applied": True}

    monkeypatch.setattr("hdr_finisher.raw_import._camera_rgb_to_acescg_float32", convert)
    monkeypatch.setattr("hdr_finisher.raw_import.apply_lens_correction", correct)
    path = tmp_path / "lens-order.arw"
    path.write_bytes(b"synthetic")

    image, metadata = decode_raw(
        path, RawImportSettings(lens=LensCorrectionSettings(mode="manual"))
    )

    assert events == ["float_color", "lensfun"]
    assert np.all(image == np.float32(2.5))
    assert metadata["lens_correction"]["applied"] is True


def test_grade_lens_checkpoint_reapplies_lens_to_exact_unmodified_pixels(tmp_path, monkeypatch):
    from hashlib import sha256
    from hdr_finisher import config
    from hdr_finisher.raw_pixel_cleanup import source_stamp

    monkeypatch.setattr(config, "APP_DATA_DIR", tmp_path / "profile")
    _, fake = _install_rawpy(monkeypatch, np.full((4, 4, 3), 100, np.uint16))
    reads = []
    monkeypatch.setattr(sys.modules["rawpy"], "imread", lambda path: reads.append(path) or fake())
    photo = tmp_path / "photo.cr2"
    photo.write_bytes(b"camera image")

    def vignette(image, settings, *, consume_input, **kwargs):
        assert consume_input and image.flags.writeable
        image *= np.float32(1.5 if settings.vignetting else 1)
        return image, {"mode": settings.mode, "vignetting": settings.vignetting}

    monkeypatch.setattr(raw_import, "apply_lens_correction", vignette)
    on = RawImportSettings(lens=LensCorrectionSettings(mode="auto"))
    off = on.model_copy(deep=True)
    off.lens.vignetting = False

    expected_on, expected_metadata_on = decode_raw(photo, on)
    expected_off, expected_metadata_off = decode_raw(photo, off)
    reads.clear()

    def prep(settings, previous=None, fingerprint=None):
        work = raw_import.RawLensWork(
            source_stamp(photo), lambda: fingerprint or sha256(photo.read_bytes()).hexdigest(), previous,
        )
        with raw_import.raw_lens_work(work):
            pixels, metadata = decode_raw(photo, settings)
        return pixels, metadata, work.result

    initial, _, checkpoint = prep(on)
    np.testing.assert_array_equal(initial, expected_on)
    assert checkpoint is not None and checkpoint.path.is_file()
    changed, metadata, reused = prep(off, checkpoint)
    np.testing.assert_array_equal(changed, expected_off)
    assert metadata == expected_metadata_off and reused is checkpoint
    again, metadata, reused = prep(on, reused)
    np.testing.assert_array_equal(again, expected_on)
    assert metadata == expected_metadata_on and reused is checkpoint
    assert len(reads) == 1

    # Even with the same stat and recipe, unverifiable source bytes do not
    # get the held picture. A missing/incomplete checkpoint also decodes.
    _, _, rebuilt = prep(off, checkpoint, fingerprint="different bytes")
    assert rebuilt is not checkpoint and len(reads) == 2
    checkpoint._close()
    _, _, rebuilt = prep(off, checkpoint)
    assert rebuilt is not checkpoint and len(reads) == 3


def test_grade_lens_checkpoint_refusal_does_not_fail_import(tmp_path, monkeypatch):
    from hdr_finisher.library_cache import LibraryCache
    from hdr_finisher.raw_pixel_cleanup import source_stamp

    _install_rawpy(monkeypatch, np.full((4, 4, 3), 100, np.uint16))
    photo = tmp_path / "photo.cr2"
    photo.write_bytes(b"camera image")
    settings = RawImportSettings(lens=LensCorrectionSettings(mode="off"))
    expected, _ = decode_raw(photo, settings)

    def refuse(*args, **kwargs):
        raise OSError("No space in the existing disk allowance")

    monkeypatch.setattr(LibraryCache, "open_grade_scratch", refuse)
    work = raw_import.RawLensWork(source_stamp(photo), lambda: "sha", None)
    with raw_import.raw_lens_work(work):
        actual, _ = decode_raw(photo, settings)
    assert work.result is None
    np.testing.assert_array_equal(actual, expected)


@pytest.mark.parametrize("threshold", [.5, .946, 1., 1.49])
@pytest.mark.parametrize("maximum", [494, 1042, 1050, 1127, 2000])
def test_opposed_clip_preflight_matches_full_float32_comparison(monkeypatch, threshold, maximum):
    metadata = _metadata(
        raw_black_level=np.asarray([15.25, 100.5, 80.7, 100.125]),
        raw_white_level=np.asarray([1800.5, 1100.25, 1200.125, 1100.125]),
        as_shot_wb=np.asarray([2.83, 1.01, 1.63]),
    )
    # Odd dimensions and a padded row stride, with the peak in the last strip.
    buffer = np.full((259, 22), 120, dtype=np.uint16)
    sensor = buffer[:, :19]
    sensor[-3:, -2:] = maximum
    recipe = RawImportSettings(highlight_reconstruction={"clipping_threshold": threshold})
    expected_sensor = sensor.copy()
    with monkeypatch.context() as original:
        original.setattr(raw_import, "_mosaic_can_clip", lambda *_: True)
        expected = _apply_raw_highlight_reconstruction(
            SimpleNamespace(raw_image_visible=expected_sensor), metadata, recipe,
        )

    if sum(expected["clipped_photosites_per_rgb"]) == 0:
        def no_full_frame(*args, **kwargs):
            pytest.fail("Unclipped CFA allocated normalization scratch")
        monkeypatch.setattr(raw_import, "_normalize_raw_mosaic_float32", no_full_frame)
    actual = _apply_raw_highlight_reconstruction(SimpleNamespace(raw_image_visible=sensor), metadata, recipe)
    assert actual == expected
    np.testing.assert_array_equal(sensor, expected_sensor)
