from __future__ import annotations

import numpy as np
import pytest
import tifffile
from PIL import Image, ImageCms

from conftest import fixture_path

from hdr_finisher.color import detect_transfer_function, linear_bt2020_to_acescg
from hdr_finisher.loader import (
    LoaderError,
    _classify_icc_profile_name,
    _infer_exr_color_interop_id,
    _load_tiff,
    _load_with_pillow,
    _normalize_tiff_layout,
    _resolve_exr_color_space,
    _select_exr_rgb_channels,
    load_image,
)
from hdr_finisher.models import HDRClassification


@pytest.mark.needs_test_photos
def test_load_real_png_fixture() -> None:
    image, source, metadata, analysis, sdr_reference = load_image(fixture_path("sdr_gradient.png"))
    assert source.suffix == ".png"
    assert image.shape == (16, 24, 3)
    assert metadata["bit_depth"] == "uint8"
    assert analysis.classification == HDRClassification.SDR_ONLY
    # The file is the SDR rendition; the scene places its white at reference white.
    from hdr_finisher.color import acescg_to_linear_srgb
    np.testing.assert_allclose(acescg_to_linear_srgb(image / 0.18), sdr_reference, atol=1e-5)
    assert float(sdr_reference.max()) == pytest.approx(1.0, abs=1e-3)


@pytest.mark.needs_test_photos
def test_load_real_tiff_fixture_with_hdr_headroom() -> None:
    image, source, metadata, analysis, sdr_reference = load_image(fixture_path("hdr_headroom.tiff"))
    assert source.suffix == ".tiff"
    assert image.shape == (40, 70, 3)
    assert metadata["bit_depth"] == "float32"
    assert analysis.classification == HDRClassification.HDR_TRUE
    assert analysis.peak_linear > 1.0
    assert source.source_color_space is None
    assert source.color_space_confident is False
    np.testing.assert_allclose(image, tifffile.imread(fixture_path("hdr_headroom.tiff")))
    expected_patch_nits = np.array([0.0, 0.1, 100.0, 203.0, 406.0, 1000.0, 12000.0])
    measured_patch_nits = image[5, 5::10, 1].astype(np.float64) / 0.18 * 203.0
    np.testing.assert_allclose(measured_patch_nits, expected_patch_nits, rtol=5e-6, atol=1e-4)
    assert sdr_reference is None


@pytest.mark.needs_test_photos
def test_tiff_import_reports_decode_conversion_and_analysis_phases() -> None:
    phases: list[str] = []

    load_image(
        fixture_path("hdr_headroom.tiff"),
        progress=lambda phase, _label: phases.append(phase),
    )

    assert phases.index("decoding_tiff") < phases.index("color_conversion")
    assert phases.index("color_conversion") < phases.index("analysis")


def test_tiff_planar_and_multipage_layouts_are_normalized_to_first_hwc_image() -> None:
    planar = np.stack([np.full((4, 6), channel, dtype=np.float32) for channel in (1, 2, 3)])
    normalized_planar = _normalize_tiff_layout(planar, "SYX")
    assert normalized_planar.shape == (4, 6, 3)
    np.testing.assert_array_equal(normalized_planar[0, 0], [1, 2, 3])

    multipage = np.stack([normalized_planar, normalized_planar + 10])
    normalized_multipage = _normalize_tiff_layout(multipage, "QYXS")
    np.testing.assert_array_equal(normalized_multipage, normalized_planar)


def test_layered_exr_rgb_channels_prefer_combined_layer() -> None:
    channels = ["ViewLayer.Albedo.R", "ViewLayer.Albedo.G", "ViewLayer.Albedo.B", "ViewLayer.Combined.B", "ViewLayer.Combined.R", "ViewLayer.Combined.G"]
    assert _select_exr_rgb_channels(channels) == (
        "ViewLayer.Combined.R",
        "ViewLayer.Combined.G",
        "ViewLayer.Combined.B",
    )


@pytest.mark.parametrize(
    ("interop_id", "expected"),
    [
        (b"lin_rec709_scene", "sRGB"),
        (b"lin_rec2020_scene", "BT.2020"),
        ("lin_p3d65_scene", "Display P3"),
        ("lin_ap1_scene", "ACEScg"),
    ],
)
def test_known_ocio_color_interop_ids_are_recognized(interop_id, expected) -> None:
    color_space, raw_id, confident = _infer_exr_color_interop_id(interop_id)

    assert color_space == expected
    assert raw_id == (interop_id.decode("utf-8") if isinstance(interop_id, bytes) else interop_id)
    assert confident is True


def test_unknown_ocio_color_interop_id_requires_review() -> None:
    color_space, raw_id, confident = _infer_exr_color_interop_id(b"vendor:unverified_scene")

    assert color_space is None
    assert raw_id == "vendor:unverified_scene"
    assert confident is False


@pytest.mark.parametrize("interop_id", ["LIN_REC2020_SCENE", "lin_rec2020_scene ", "lin_rec2020_display"])
def test_similar_but_non_exact_ocio_color_interop_ids_require_review(interop_id: str) -> None:
    color_space, raw_id, confident = _infer_exr_color_interop_id(interop_id)

    assert color_space is None
    assert raw_id == interop_id
    assert confident is False


@pytest.mark.parametrize(
    ("chroma_name", "chroma_confident", "interop_name", "interop_confident", "expected"),
    [
        ("BT.2020", True, "BT.2020", True, ("BT.2020", "chromaticities", True, False)),
        ("sRGB", True, "BT.2020", True, (None, "conflict", False, True)),
        ("Display P3", False, "BT.2020", True, ("BT.2020", "colorInteropID", True, False)),
        ("ACEScg", True, None, False, ("ACEScg", "chromaticities", True, False)),
        (None, False, None, False, (None, None, False, False)),
    ],
)
def test_exr_color_metadata_precedence_is_safe(
    chroma_name,
    chroma_confident,
    interop_name,
    interop_confident,
    expected,
) -> None:
    assert _resolve_exr_color_space(
        chroma_name,
        chroma_confident,
        interop_name,
        interop_confident,
    ) == expected


def test_pillow_import_applies_exif_orientation(tmp_path) -> None:
    source_path = tmp_path / "rotated.jpg"
    image = Image.fromarray(np.arange(18, dtype=np.uint8).reshape(2, 3, 3) * 12)
    exif = Image.Exif()
    exif[274] = 6
    exif[271] = "Test camera"
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    image.save(source_path, exif=exif, icc_profile=profile)

    # Start with the decoded JPEG samples to exclude compression loss.
    with Image.open(source_path) as original:
        expected = np.rot90(np.asarray(original), k=-1)
    samples, metadata = _load_with_pillow(source_path, encoded_samples=True)
    np.testing.assert_array_equal(samples, expected)
    assert metadata["icc_profile"] == profile
    assert metadata["icc_converted_to_srgb"]
    saved = Image.Exif()
    saved.load(metadata["exif"])
    assert saved[271] == "Test camera"
    loaded, descriptor, *_ = load_image(source_path)
    assert loaded.shape[:2] == (3, 2)
    assert (descriptor.width, descriptor.height) == (2, 3)


def test_pillow_import_converts_embedded_icc_profile_to_srgb(tmp_path) -> None:
    source_path = tmp_path / "profiled.png"
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    Image.new("RGB", (4, 3), (128, 128, 128)).save(source_path, icc_profile=profile)

    loaded, descriptor, metadata, _analysis, reference = load_image(source_path)
    assert descriptor.source_color_space == "sRGB"
    assert metadata["icc_converted_to_srgb"] is True
    assert metadata["transfer_function"] == "sRGB"
    assert not _analysis.needs_color_override
    # Mid grey 128 decodes to linear 0.216; the scene holds it at 0.18 of that.
    assert float(reference.mean()) == pytest.approx(0.216, abs=0.01)
    assert float(loaded.mean()) == pytest.approx(0.216 * 0.18, abs=0.002)


def test_load_float_tiff_with_deflate_predictor(tmp_path) -> None:
    pytest.importorskip("imagecodecs")
    source_path = tmp_path / "darktable-float-predictor.tif"
    source = np.linspace(0.01, 4.0, 18 * 12 * 3, dtype=np.float32).reshape(12, 18, 3)
    tifffile.imwrite(source_path, source, compression="deflate", predictor=True, photometric="rgb")

    decoded, _ = _load_tiff(source_path)
    assert np.array_equal(decoded, source)

    image, descriptor, metadata, analysis, sdr_reference = load_image(
        source_path,
        overrides={"color_space": "BT.2020", "transfer_function": "LINEAR"},
    )

    assert descriptor.suffix == ".tif"
    assert metadata["bit_depth"] == "float32"
    assert image.shape == source.shape
    assert analysis.classification == HDRClassification.HDR_TRUE
    assert sdr_reference is None


def test_darktable_linear_rec2020_profile_name_is_recognized() -> None:
    assert _classify_icc_profile_name("Linear Rec2020 RGB - darktable") == "BT.2020"


def test_photoshop_linear_p3_profile_name_is_recognized_without_stale_pq_transfer() -> None:
    profile_name = "P3D65 PQ Display Full 12-16-0-1 (Linear RGB Profile)"

    assert _classify_icc_profile_name(profile_name) == "Display P3"
    assert detect_transfer_function({"icc_profile_name": profile_name}, ".tif") == "LINEAR"


def test_loader_wraps_unexpected_decoder_errors(monkeypatch, tmp_path) -> None:
    source_path = tmp_path / "broken.tif"
    source_path.write_bytes(b"not a tiff")

    def fail_tiff_decode(path, *, library_edge=None, cancelled=None):
        assert library_edge is None
        _ = path
        raise ValueError("decoder exploded")

    monkeypatch.setattr("hdr_finisher.loader._load_tiff", fail_tiff_decode)

    with pytest.raises(LoaderError, match="Could not decode TIFF input: decoder exploded"):
        load_image(source_path)


@pytest.mark.needs_test_photos
def test_load_real_linear_exr_fixture() -> None:
    image, source, metadata, analysis, sdr_reference = load_image(fixture_path("linear_unconfirmed.exr"))
    assert source.suffix == ".exr"
    assert image.shape == (12, 18, 3)
    assert metadata["transfer_function"] == "LINEAR"
    assert source.source_color_space is None
    assert source.color_space_confident is False
    assert image.max() <= 1.0
    assert analysis.classification == HDRClassification.HDR_LINEAR_UNCONFIRMED
    assert analysis.needs_color_override is True
    assert sdr_reference is None


@pytest.mark.needs_test_photos
def test_load_blender_exr_recognizes_ocio_color_interop_id() -> None:
    image, source, metadata, analysis, sdr_reference = load_image(
        fixture_path("blender_linear_rec2020.exr")
    )

    assert image.shape == (8, 8, 3)
    assert source.source_color_space == "BT.2020"
    assert source.transfer_function == "LINEAR"
    assert source.interpretation_mode == "auto"
    assert source.color_space_confident is True
    assert metadata["color_interop_id"] == "lin_rec2020_scene"
    assert metadata["color_space_source"] == "colorInteropID"
    assert metadata["needs_color_override"] is False
    assert analysis.classification == HDRClassification.HDR_TRUE
    assert analysis.needs_color_override is False
    assert sdr_reference is None


@pytest.mark.parametrize("interop, color_space", [("lin_ap1_scene", "ACEScg"), ("lin_rec709_scene", "sRGB")])
def test_banded_exr_import_matches_whole_frame_samples(tmp_path, interop, color_space):
    import OpenEXR
    from hdr_finisher.color import map_negative_acescg, normalize_to_acescg
    from hdr_finisher.loader import EXR_BAND_ROWS, _load_exr

    original = np.random.default_rng(41).uniform(-0.05, 3.0, (2 * EXR_BAND_ROWS + 7, 19, 3)).astype(np.float32)
    path = tmp_path / "banded.exr"
    OpenEXR.File({"compression": OpenEXR.ZIP_COMPRESSION, "colorInteropID": interop}, {"RGB": original}).write(str(path))
    actual, _, metadata, _, _ = load_image(path)

    assert metadata["color_space"] == color_space
    expected = map_negative_acescg(normalize_to_acescg(original, color_space, "LINEAR"))
    np.testing.assert_array_equal(actual, expected)
    np.testing.assert_array_equal(_load_exr(path)[0], original)


@pytest.mark.parametrize("layout", [{}, {"rowsperstrip": 7}, {"tile": (16, 16)}])
def test_tiff_integer_import_matches_whole_frame_samples(tmp_path, layout):
    from hdr_finisher.loader import _load_tiff

    original = np.random.default_rng(31).integers(0, 65536, (39, 29, 3), dtype=np.uint16)
    path = tmp_path / "packed.tiff"
    tifffile.imwrite(path, original, photometric="rgb", compression="deflate" if layout else None, **layout)
    actual, metadata = _load_tiff(path)

    assert metadata["bit_depth"] == "uint16"
    np.testing.assert_array_equal(actual, original.astype(np.float32) * np.float32(1 / 65535))


@pytest.mark.parametrize("format", ["exr", "float_tiff", "integer_tiff", "sdr_tiff", "gray_tiff"])
def test_batch_load_maps_large_sources_without_changing_bytes(tmp_path, monkeypatch, format):
    import mmap
    from hdr_finisher import delivery_frames

    rgb = np.random.default_rng(25).uniform(0, 1, (139, 35, 3)).astype(np.float32)
    path = tmp_path / ("mapped.exr" if format == "exr" else "mapped.tiff")
    overrides = None
    if format == "exr":
        import OpenEXR
        OpenEXR.File({"colorInteropID": "lin_ap1_scene"}, {"RGB": rgb}).write(str(path))
    else:
        samples = (rgb * 65535).astype(np.uint16) if format in {"integer_tiff", "sdr_tiff"} else rgb
        if format == "gray_tiff":
            samples = samples[..., 0]
        tifffile.imwrite(path, samples, photometric="minisblack" if format == "gray_tiff" else "rgb",
                         compression="deflate", rowsperstrip=19)
        if format == "sdr_tiff":
            overrides = {"color_space": "sRGB", "transfer_function": "sRGB"}

    monkeypatch.setattr(delivery_frames, "SOURCE_SPILL_BYTES", rgb[..., 0].nbytes)
    expected, _, _, _, expected_reference = load_image(path, overrides=overrides)
    with delivery_frames.batch_source_buffers():
        actual, _, _, _, reference = load_image(path, overrides=overrides)

    def buffer_owner(pixels):
        while isinstance(pixels, np.ndarray) and pixels.base is not None:
            pixels = pixels.base
        return pixels

    assert isinstance(buffer_owner(actual), mmap.mmap)
    assert not isinstance(buffer_owner(expected), mmap.mmap)
    assert actual.tobytes() == expected.tobytes()
    if expected_reference is not None:
        assert isinstance(buffer_owner(reference), mmap.mmap)
        assert reference.tobytes() == expected_reference.tobytes()
    else:
        assert reference is None


@pytest.mark.needs_test_photos
def test_blender_rec2020_fixture_is_numerically_normalized_to_acescg() -> None:
    import OpenEXR

    path = fixture_path("blender_linear_rec2020.exr")
    exr = OpenEXR.File(str(path))
    raw = np.asarray(exr.channels()["RGB"].pixels, dtype=np.float32)[..., :3]
    expected = linear_bt2020_to_acescg(raw)

    normalized, source, _metadata, _analysis, _sdr_reference = load_image(path)

    assert source.working_space == "ACEScg"
    assert normalized.dtype == np.float32
    assert np.all(np.isfinite(normalized))
    assert np.allclose(normalized, expected, rtol=2e-5, atol=2e-6)
    assert not np.allclose(normalized, raw, rtol=1e-4, atol=1e-5)


@pytest.mark.needs_test_photos
def test_manual_bt2020_override_applies_to_linear_exr_fixture() -> None:
    image, source, metadata, analysis, sdr_reference = load_image(
        fixture_path("linear_unconfirmed.exr"),
        overrides={"color_space": "BT.2020", "transfer_function": "LINEAR"},
    )
    assert source.source_color_space == "BT.2020"
    assert source.interpretation_mode == "manual"
    assert metadata["user_override"]["color_space"] == "BT.2020"
    assert analysis.classification == HDRClassification.HDR_LINEAR_UNCONFIRMED
    assert analysis.needs_color_override is False
    assert sdr_reference is None


@pytest.mark.needs_test_photos
def test_manual_diffuse_white_one_override_normalizes_linear_exr_scale() -> None:
    path = fixture_path("linear_unconfirmed.exr")
    baseline, *_ = load_image(
        path,
        overrides={"color_space": "BT.2020", "transfer_function": "LINEAR"},
    )
    normalized, source, metadata, *_ = load_image(
        path,
        overrides={
            "color_space": "BT.2020",
            "transfer_function": "LINEAR",
            "linear_reference": "diffuse_white_1_0",
        },
    )

    np.testing.assert_allclose(normalized, baseline * np.float32(0.18), rtol=1e-6, atol=1e-7)
    assert source.linear_reference == "diffuse_white_1_0"
    assert "normalized" in metadata["linear_reference_note"]


@pytest.mark.needs_test_photos
def test_transfer_only_override_does_not_confirm_unknown_exr_primaries() -> None:
    _image, source, metadata, analysis, _sdr_reference = load_image(
        fixture_path("linear_unconfirmed.exr"),
        overrides={"transfer_function": "LINEAR"},
    )

    assert source.interpretation_mode == "manual"
    assert source.source_color_space is None
    assert source.color_space_confident is False
    assert metadata["needs_color_override"] is True
    assert analysis.needs_color_override is True


@pytest.mark.parametrize("name", ["Display P3", "sRGB", "P3D65 PQ Display Full",
                                  "Display P3 HLG", "Linear Rec.2020", "ProPhoto RGB"])
@pytest.mark.parametrize("dtype", ["uint8", "uint16", "float32"])
def test_corrupt_tiff_profile_never_resolves_colour_by_name(tmp_path, monkeypatch, name, dtype):
    # Replaces the former name-classification test: a four-byte fake ICC payload
    # is invalid regardless of its reported name. Real ICC transforms have
    # dedicated custom-gamma fixtures in test_tiff_interpretation.py.
    path = tmp_path / "tagged.tif"
    monkeypatch.setattr("hdr_finisher.loader._read_icc_profile_name", lambda _: name)
    tifffile.imwrite(path, np.full((4, 6, 3), .5 if dtype == "float32" else 128, dtype=dtype),
                      photometric="rgb", extratags=[(34675, "B", 4, b"test", False)])
    _, descriptor, metadata, analysis, reference = load_image(path)
    assert metadata["transfer_function"] is None
    assert metadata["needs_color_override"]
    assert analysis.needs_color_override
    assert not descriptor.color_space_confident


@pytest.mark.parametrize("suffix", [".exr", ".hdr", ".pfm"])
def test_integer_icc_preserves_linear_formats(suffix):
    assert detect_transfer_function({"icc_profile_name": "Display P3", "bit_depth": "uint16"}, suffix) == "LINEAR"
