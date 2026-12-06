from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image
import pytest

import hdr_finisher.exporters as exporter_module
from hdr_finisher.exporters import (
    ExportProcessError,
    SDRJPEGExportBackend,
    SDRJPEGXLExportBackend,
    _write_sdr_jpeg,
    build_export_backends,
)
from hdr_finisher.models import AdjustmentState, CapabilityInfo, CapabilityStatus, ExportSettings, PreviewKind


def _available_capability() -> CapabilityInfo:
    return CapabilityInfo(name="Pillow", status=CapabilityStatus.AVAILABLE, detail="test")


def _session() -> object:
    return type(
        "Session",
        (),
        {
            "session_id": "sdr-test",
            "image": np.full((4, 6, 3), 0.18, dtype=np.float32),
            "sdr_reference_image": None,
            "adjustments": AdjustmentState(),
            "local_adjustments": [],
        },
    )()


def test_sdr_png_accepts_maximum_length_output_filename(tmp_path):
    output = tmp_path / ("a" * 251 + ".png")
    backend = exporter_module.SDRPNGExportBackend(_available_capability())
    result = backend.export(_session(), ExportSettings(format="sdr_png", output_path=str(output)))
    assert result.accepted, result.message
    with Image.open(output) as image:
        assert image.size == (6, 4)


def test_sdr_jpeg_export_uses_sdr_branch_quality_and_jpg_suffix(monkeypatch, tmp_path: Path) -> None:
    observed: dict[str, object] = {}

    def fake_render(session, settings, kind, adjustments, **_kwargs):
        _ = session, settings, adjustments
        observed["kind"] = kind
        return np.full((4, 6, 3), 0.2, dtype=np.float32)

    def fake_write(path, image, *, quality, chroma_subsampling, dithering, exif_payload):
        observed.update(
            path=path,
            shape=image.shape,
            quality=quality,
            chroma_subsampling=chroma_subsampling,
            dithering=dithering,
            exif_payload=exif_payload,
        )
        Image.fromarray(np.full(image.shape, 128, dtype=np.uint8)).save(path, format="JPEG")

    monkeypatch.setattr(exporter_module, "_render_export_branch", fake_render)
    monkeypatch.setattr(exporter_module, "_write_sdr_jpeg", fake_write)

    result = SDRJPEGExportBackend(_available_capability()).export(
        _session(), ExportSettings(
            format="sdr_jpeg",
            quality=91,
            jpeg_chroma_subsampling="422",
            output_path=str(tmp_path / "scan.png"),
        )
    )

    assert result.accepted is True
    assert result.backend == "sdr_jpeg"
    assert result.output_path is not None and result.output_path.endswith("scan.jpg")
    assert observed == {
        "kind": PreviewKind.SDR,
        "path": observed["path"],
        "shape": (4, 6, 3),
            "quality": 91,
            "chroma_subsampling": "422",
            "dithering": "auto",
            "exif_payload": None,
    }
    assert Path(observed["path"]).parent == Path(result.output_path).parent
    assert Path(observed["path"]).name.endswith(".sdr.tmp.jpg")


@pytest.mark.parametrize(
    ("clean_color", "authored", "resize"),
    [(False, False, False), (True, True, False), (False, False, True)],
)
def test_standalone_sdr_jpeg_with_denoise_matches_the_whole_frame(
    monkeypatch, tmp_path, clean_color, authored, resize,
):
    from hdr_finisher import gpu_delivery
    from hdr_finisher.models import DenoiseDocumentSettings, OutputFinishingSettings

    monkeypatch.setattr(gpu_delivery, "render_pair", lambda *args: None)
    session = _session()
    random = np.random.default_rng(19)
    session.image = random.random((269, 151, 3), dtype=np.float32) * np.float32(1.4)
    session.denoise = DenoiseDocumentSettings()
    session.denoise.enabled = True
    session.denoise.controls.method = "clean_grain"
    session.denoise.controls.clean_splotches = clean_color
    session.denoise.controls.clean_fringes = clean_color
    if authored:
        session.sdr_reference_image = session.image * np.float32(.65)
        session.adjustments.sdr.use_authored_base = True
    if resize:
        finishing = OutputFinishingSettings(resize_mode="long_edge", long_edge=219)
    else:
        finishing = OutputFinishingSettings()
    output = tmp_path / "delivery.jpg"
    settings = ExportSettings(format="sdr_jpeg", output_path=str(output), output_finishing=finishing)
    whole = exporter_module._render_export_branch(session, settings, PreviewKind.SDR, session.adjustments)
    reference = tmp_path / "reference.jpg"
    exporter_module._write_sdr_jpeg_pixels(
        reference, exporter_module._linear_to_srgb8(whole, dither=settings.dithering),
        quality=settings.quality, chroma_subsampling=settings.jpeg_chroma_subsampling,
    )

    result = SDRJPEGExportBackend(_available_capability()).export(session, settings)

    assert result.accepted, result.message
    assert settings._last_cpu_strips is True
    assert output.read_bytes() == reference.read_bytes()


@pytest.mark.parametrize("format_name", ["sdr_jpeg", "sdr_png"])
def test_sdr_export_failure_preserves_existing_output(monkeypatch, tmp_path: Path, format_name: str) -> None:
    output = tmp_path / ("existing.jpg" if format_name == "sdr_jpeg" else "existing.png")
    output.write_bytes(b"previous-good")

    def fail_after_partial_write(path, *_args, **_kwargs):
        path.write_bytes(b"partial")
        raise OSError("disk full")

    monkeypatch.setattr(exporter_module, "_render_export_branch", lambda *_args, **_kwargs: np.full((4, 6, 3), 0.2, dtype=np.float32))
    backend = SDRJPEGExportBackend(_available_capability()) if format_name == "sdr_jpeg" else exporter_module.SDRPNGExportBackend(_available_capability())
    writer_name = "_write_sdr_jpeg" if format_name == "sdr_jpeg" else "_write_sdr_png"
    monkeypatch.setattr(exporter_module, writer_name, fail_after_partial_write)

    result = backend.export(_session(), ExportSettings(format=format_name, output_path=str(output), overwrite=True,
        overwrite_target=exporter_module._export_target_identity(output)))

    assert result.accepted is False
    assert output.read_bytes() == b"previous-good"


def test_sdr_jpegxl_export_uses_sdr_branch_quality_and_jxl_suffix(monkeypatch, tmp_path: Path) -> None:
    observed: dict[str, object] = {}

    def fake_render(session, settings, kind, adjustments, **_kwargs):
        _ = session, settings, adjustments
        observed["kind"] = kind
        return np.full((4, 6, 3), 0.2, dtype=np.float32)

    def fake_encode(image, quality, *, dithering, exif_payload):
        observed.update(shape=image.shape, quality=quality, dithering=dithering, exif_payload=exif_payload)
        return b"jxl"

    def fake_validate(payload, expected_shape):
        observed.update(payload=payload, expected_shape=expected_shape)
        return "validated"

    monkeypatch.setattr(exporter_module, "_render_export_branch", fake_render)
    monkeypatch.setattr(exporter_module, "encode_sdr_jpegxl", fake_encode)
    monkeypatch.setattr(exporter_module, "validate_sdr_jpegxl", fake_validate)

    result = SDRJPEGXLExportBackend(_available_capability()).export(
        _session(),
        ExportSettings(format="sdr_jpegxl", quality=92, output_path=str(tmp_path / "scan.png")),
    )

    assert result.accepted is True
    assert result.backend == "sdr_jpegxl"
    assert result.output_path is not None and result.output_path.endswith("scan.jxl")
    assert Path(result.output_path).read_bytes() == b"jxl"
    assert observed == {
        "kind": PreviewKind.SDR,
        "shape": (4, 6, 3),
            "quality": 92,
            "dithering": "auto",
            "exif_payload": None,
            "payload": b"jxl",
        "expected_shape": (4, 6),
    }


@pytest.mark.parametrize(
    ("subsampling", "luma_sampling"),
    [("420", (2, 2)), ("422", (2, 1)), ("444", (1, 1))],
)
def test_sdr_jpeg_writer_creates_requested_chroma_subsampling(
    tmp_path: Path, subsampling: str, luma_sampling: tuple[int, int]
) -> None:
    output = tmp_path / f"scan-{subsampling}.jpg"
    image = np.linspace(0.0, 1.0, 8 * 5 * 3, dtype=np.float32).reshape(5, 8, 3)

    _write_sdr_jpeg(output, image, quality=87, chroma_subsampling=subsampling)

    with Image.open(output) as decoded:
        assert decoded.format == "JPEG"
        assert decoded.mode == "RGB"
        assert decoded.size == (8, 5)
        assert decoded.layer[0][1:3] == luma_sampling


def test_sdr_jpeg_writer_reports_bundled_encoder_dimension_limit(tmp_path: Path) -> None:
    too_wide = np.zeros((1, 65_501, 3), dtype=np.float32)

    with pytest.raises(ExportProcessError, match="65,500"):
        _write_sdr_jpeg(tmp_path / "too-wide.jpg", too_wide, quality=85)


def test_sdr_jpeg_writer_accepts_bundled_encoder_maximum_width(tmp_path: Path) -> None:
    output = tmp_path / "maximum-width.jpg"
    maximum_width = np.zeros((1, 65_500, 3), dtype=np.float32)

    _write_sdr_jpeg(output, maximum_width, quality=85)

    with Image.open(output) as decoded:
        assert decoded.size == (65_500, 1)


def test_export_backend_registry_includes_sdr_jpeg_and_jpegxl() -> None:
    capability = _available_capability()
    capabilities = {
        "avif_gain_map_encoder": capability,
        "ultrahdr_encoder": capability,
        "jpegxl_export": capability,
        "pillow": capability,
    }

    assert isinstance(build_export_backends(capabilities)["sdr_jpeg"], SDRJPEGExportBackend)
    assert isinstance(build_export_backends(capabilities)["sdr_jpegxl"], SDRJPEGXLExportBackend)
