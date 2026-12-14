from __future__ import annotations

import io
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image
import pytest

import hdr_finisher.binaries as binaries
import hdr_finisher.capabilities as capability_module
import hdr_finisher.exporters as exporter_module
from hdr_finisher.gainmap_decoders import parse_jpeg_gain_map_probe
from hdr_finisher.delivery_frames import row_bands
from hdr_finisher.exporters import (
    AVIFGainMapExportBackend,
    ExportOverwriteRequired,
    ExportProcessError,
    JPEGUltraHDRExportBackend,
    _build_ultrahdr_encode_command,
    _box_blur_float,
    _denoised_ultrahdr_gain_map_jpeg,
    _guided_filter_gain_map_region,
    _inspect_ultrahdr_markers,
    _linear_to_srgb8,
    _run_command,
    _ultrahdr_metadata_config,
    _ultrahdr_content_boost_bounds,
    _validate_ultrahdr_output,
)
from hdr_finisher.models import AdjustmentState, CapabilityInfo, CapabilityStatus, ExportSettings, PreviewKind
from hdr_finisher.test_pattern import build_delivery_proof_pattern, build_hdr_test_pattern


def _available_capability() -> CapabilityInfo:
    return CapabilityInfo(name="JPEG Ultra HDR", status=CapabilityStatus.AVAILABLE, detail="test")


def test_ultrahdr_sdr_endpoint_dither_breaks_long_gradient_plateaus() -> None:
    encoded = np.linspace(0.05, 0.95, 4096, dtype=np.float32)
    linear = np.power((encoded + 0.055) / 1.055, 2.4)
    image = np.repeat(linear.reshape(1, -1, 1), 3, axis=2)

    plain = _linear_to_srgb8(image, dither=False)[0, :, 0]
    dithered = _linear_to_srgb8(image, dither=True)[0, :, 0]

    assert np.count_nonzero(np.diff(dithered)) > np.count_nonzero(np.diff(plain)) * 1.5
    np.testing.assert_allclose(dithered.astype(np.int16), plain.astype(np.int16), atol=1)


@pytest.mark.needs_native_helper  # ultrahdr_app lookup precedes overwrite validation
def test_existing_export_requires_explicit_overwrite_permission(tmp_path: Path) -> None:
    output = tmp_path / "existing.jpg"
    output.write_bytes(b"keep-me")
    with pytest.raises(ExportOverwriteRequired, match="already exists"):
        JPEGUltraHDRExportBackend(_available_capability()).export(
            _session(), ExportSettings(format="jpeg_ultrahdr", output_path=str(output))
        )
    assert output.read_bytes() == b"keep-me"


def _session(image: np.ndarray | None = None, adjustments: AdjustmentState | None = None) -> object:
    return type(
        "Session",
        (),
        {
            "session_id": "ultrahdr-test",
            "image": image if image is not None else np.full((4, 6, 3), 0.18, dtype=np.float32),
            "sdr_reference_image": None,
            "adjustments": adjustments or AdjustmentState(),
        },
    )()


def _jpeg_bytes(color: tuple[int, int, int] = (90, 120, 150)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (8, 6), color).save(buffer, format="JPEG", quality=90)
    return buffer.getvalue()


def test_ultrahdr_capability_missing(monkeypatch) -> None:
    monkeypatch.setattr(capability_module, "resolve_binary", lambda _name: None)
    capability = capability_module._ultrahdr_status()
    assert capability.status == CapabilityStatus.MISSING
    assert "bin/" in capability.detail


def test_ultrahdr_capability_present_with_current_cli(monkeypatch, tmp_path: Path) -> None:
    binary = tmp_path / "ultrahdr_app.exe"
    binary.write_bytes(b"test")
    monkeypatch.setattr(capability_module, "resolve_binary", lambda _name: binary)
    monkeypatch.setattr(
        capability_module.subprocess,
        "run",
        lambda *args, **kwargs: subprocess.CompletedProcess(
            args=args[0], returncode=255, stdout="", stderr="ultra hdr demo application\n-P Probe mode"
        ),
    )
    capability = capability_module._ultrahdr_status()
    assert capability.status == CapabilityStatus.AVAILABLE
    assert str(binary) in capability.detail


def test_binary_discovery_checks_resource_and_packaged_runtime_dirs(monkeypatch, tmp_path: Path) -> None:
    resource_root = tmp_path / "resource"
    runtime_root = tmp_path / "runtime"
    executable_name = "ultrahdr_app.exe" if binaries.os.name == "nt" else "ultrahdr_app"
    runtime_binary = runtime_root / "bin" / executable_name
    runtime_binary.parent.mkdir(parents=True)
    runtime_binary.write_bytes(b"binary")
    monkeypatch.setattr(binaries, "BIN_DIR", resource_root / "bin")
    monkeypatch.setattr(binaries, "RUNTIME_ROOT", runtime_root)
    monkeypatch.setattr(binaries.shutil, "which", lambda _command: None)
    assert binaries.resolve_binary("ultrahdr_app") == runtime_binary.resolve()


def test_ultrahdr_command_uses_current_raw_intent_cli_and_quality(tmp_path: Path) -> None:
    command = _build_ultrahdr_encode_command(
        tmp_path / "ultrahdr_app.exe",
        tmp_path / "hdr.raw",
        tmp_path / "sdr.raw",
        tmp_path / "finished.jpg",
        width=640,
        height=480,
        quality=87,
        gain_map_quality=100,
        gain_map_scale="full",
        target_peak_nits=1250.5,
    )
    assert command[:3] == [str(tmp_path / "ultrahdr_app.exe"), "-m", "0"]
    assert command[command.index("-a") + 1] == "4"
    assert command[command.index("-b") + 1] == "3"
    assert command[command.index("-t") + 1] == "0"
    assert command[command.index("-C") + 1] == "2"
    assert command[command.index("-c") + 1] == "0"
    assert command[command.index("-q") + 1] == "87"
    assert command[command.index("-Q") + 1] == "100"
    assert command[command.index("-s") + 1] == "1"
    assert command[command.index("-k") + 1] == "0.0625"
    assert command[command.index("-K") + 1] == "16"
    assert command[command.index("-L") + 1] == "1250.5"
    assert command[command.index("-z") + 1].endswith("finished.jpg")


def test_ultrahdr_content_boost_bounds_preserve_high_peak_headroom() -> None:
    minimum, ordinary_maximum = _ultrahdr_content_boost_bounds(1000.0)
    _, high_peak_maximum = _ultrahdr_content_boost_bounds(5000.0)

    assert minimum == pytest.approx(1.0 / 16.0)
    assert ordinary_maximum == pytest.approx(16.0)
    assert high_peak_maximum == pytest.approx(5000.0 / 203.0)


def test_ultrahdr_repackage_metadata_preserves_tiny_offsets() -> None:
    config = _ultrahdr_metadata_config(
        """Ultra HDR Image: Yes
        --maxContentBoost 16
        --minContentBoost 0.0625
        --gamma 1
        --offsetSdr 1e-07
        --offsetHdr 1e-07
        --hdrCapacityMin 1
        --hdrCapacityMax 4.98743
        --useBaseColorSpace 1
        """
    )
    assert "--offsetSdr 1e-07" in config
    assert "--offsetHdr 1e-07" in config


@pytest.mark.parametrize("quality", [0, 101])
def test_ultrahdr_command_rejects_out_of_range_quality(tmp_path: Path, quality: int) -> None:
    with pytest.raises(ValueError, match="quality"):
        _build_ultrahdr_encode_command(
            tmp_path / "ultrahdr_app.exe",
            tmp_path / "hdr.raw",
            tmp_path / "sdr.raw",
            tmp_path / "finished.jpg",
            width=2,
            height=2,
            quality=quality,
            gain_map_quality=100,
            gain_map_scale="full",
            target_peak_nits=1000,
        )


def test_export_uses_independent_hdr_and_sdr_branches_and_forces_jpg(monkeypatch, tmp_path: Path) -> None:
    binary = tmp_path / "ultrahdr_app.exe"
    binary.write_bytes(b"test")
    observed: dict[str, object] = {}
    original_writer = exporter_module.write_jpeg_gainmap_renditions
    def capture_inputs(output, hdr, sdr, *args, **kwargs):
        observed["hdr"], observed["sdr"] = (
            np.concatenate([band.copy() for band in row_bands(frame, 16)]) for frame in (hdr, sdr)
        )
        return original_writer(output, hdr, sdr, *args, **kwargs)

    def fake_run(command: list[str]):
        observed["command"] = command
        output = Path(command[command.index("-z") + 1])
        output.write_bytes(b"encoded")
        return subprocess.CompletedProcess(command, 0, "", "")

    monkeypatch.setattr(exporter_module, "resolve_binary", lambda _name: binary)
    monkeypatch.setattr(exporter_module, "write_jpeg_gainmap_renditions", capture_inputs)
    monkeypatch.setattr(exporter_module, "_run_command", fake_run)
    # Fake codecs write placeholders that cannot be decoded; test_hdr_ceiling covers the peak check.
    monkeypatch.setattr(exporter_module, "encode_within_ceiling", lambda image, white, encode, decode, ceiling=None, notes=None, **kwargs: encode(image))
    monkeypatch.setattr(exporter_module, "_validate_ultrahdr_output", lambda *_args: "validated")

    requested = tmp_path / "custom-name.jpeg"
    adjustments = AdjustmentState()
    adjustments.hdr.exposure = 1.0
    adjustments.sdr.exposure = -1.0
    session = _session(adjustments=adjustments)
    session.sdr_reference_image = np.full((4, 6, 3), .04, np.float32)
    result = JPEGUltraHDRExportBackend(_available_capability()).export(
        session, ExportSettings(format="jpeg_ultrahdr", quality=73, output_path=str(requested))
    )

    assert result.accepted is True
    assert result.output_path == str((tmp_path / "custom-name.jpg").resolve())
    assert Path(result.output_path).read_bytes() == b"encoded"
    for lane, kind in [("hdr", PreviewKind.HDR), ("sdr", PreviewKind.SDR)]:
        expected = exporter_module.apply_adjustments(session.image, adjustments, kind,
            sdr_reference_image=session.sdr_reference_image)
        np.testing.assert_array_equal(observed[lane], expected)
    assert not np.array_equal(observed["hdr"], observed["sdr"])
    command = observed["command"]
    assert command[command.index("-q") + 1] == "73"
    assert command[command.index("-Q") + 1] == "100"
    assert command[command.index("-s") + 1] == "1"


@pytest.mark.needs_native_helper
def test_ultrahdr_export_honors_explicit_half_resolution_gain_map(tmp_path: Path) -> None:
    binary = exporter_module.resolve_binary("ultrahdr_app")
    if binary is None:
        pytest.skip("libultrahdr is not installed")
    hdr = np.full((32, 48, 3), .5, dtype=np.float32)
    sdr = np.full_like(hdr, .12)
    output = tmp_path / "half.jpg"
    exporter_module.write_jpeg_gainmap_renditions(output, hdr, sdr,
        ExportSettings(jpeg_gain_map_quality=93, jpeg_gain_map_scale="half"), ultrahdr_app=binary)
    _, embedded = exporter_module._split_ultrahdr_jpegs(output.read_bytes())
    with Image.open(io.BytesIO(embedded)) as gain_map:
        assert gain_map.size == (24, 16)


@pytest.mark.needs_native_helper
def test_ultrahdr_restores_hdr_detail_lost_by_base_jpeg(tmp_path: Path) -> None:
    from hdr_finisher.delivery_colour import compare_finished_pixels
    from hdr_finisher.gainmap_decoders import decode_ultrahdr_jpeg

    binary = exporter_module.resolve_binary("ultrahdr_app")
    if binary is None:
        pytest.skip("libultrahdr is not installed")
    y, x = np.mgrid[:144, :192].astype(np.float32)
    # Separate grades of a smooth bright region and isolated point highlights.
    # The fine color pattern is not preserved by the Q85 base JPEG.
    star = np.exp(-((x - 79.4) ** 2 + (y - 65.7) ** 2) / 6)
    fine = np.sin(x * 2) * np.cos(y * 2)
    sdr = np.stack((.22 + .02 * fine, .24 - .02 * fine, .25 + .02 * fine), -1)
    sdr += .14 * star[..., None]
    hdr = np.stack((.29 + .0002 * x, .30 + .0002 * x, .31 + .0002 * x), -1)
    hdr += .30 * star[..., None]
    output = tmp_path / "detail.jpg"
    exporter_module.write_jpeg_gainmap_renditions(output, hdr, sdr,
        ExportSettings(quality=85, jpeg_chroma_subsampling="444", dithering="off"),
        ultrahdr_app=binary, ceiling_nits=1000)
    reconstructed, _, _ = decode_ultrahdr_jpeg(output)
    difference = compare_finished_pixels(hdr, reconstructed, "hdr")
    assert difference.passed, difference

    # The HDR correction must not change the SDR codestream the user authored.
    primary = tmp_path / "primary.jpg"
    exporter_module._write_sdr_jpeg_pixels(
        primary, _linear_to_srgb8(sdr), quality=85, chroma_subsampling="444")
    with Image.open(output) as embedded, Image.open(primary) as standalone:
        np.testing.assert_array_equal(np.asarray(embedded), np.asarray(standalone))


def test_ultrahdr_gain_map_denoise_reduces_smooth_region_noise_and_preserves_edges() -> None:
    width, height = 96, 64
    primary = np.zeros((height, width, 3), dtype=np.uint8)
    primary[:, width // 2 :] = 220
    random = np.random.default_rng(42)
    gain = np.empty((height, width, 3), dtype=np.float32)
    gain[:, : width // 2] = 70
    gain[:, width // 2 :] = 185
    gain += random.normal(0.0, 12.0, gain.shape)

    primary_buffer = io.BytesIO()
    Image.fromarray(primary).save(primary_buffer, format="JPEG", quality=100, subsampling=0)
    gain_buffer = io.BytesIO()
    Image.fromarray(np.clip(np.round(gain), 0, 255).astype(np.uint8)).save(
        gain_buffer, format="JPEG", quality=100, subsampling=0
    )
    denoised = _denoised_ultrahdr_gain_map_jpeg(
        primary_buffer.getvalue(), gain_buffer.getvalue(), quality=100, stripe_rows=17
    )
    before = np.asarray(Image.open(io.BytesIO(gain_buffer.getvalue())).convert("RGB"), dtype=np.float32)
    after = np.asarray(Image.open(io.BytesIO(denoised)).convert("RGB"), dtype=np.float32)

    left = np.s_[:, 8 : width // 2 - 8, :]
    right = np.s_[:, width // 2 + 8 : width - 8, :]
    assert float(after[left].std()) < float(before[left].std()) * 0.65
    assert float(after[right].std()) < float(before[right].std()) * 0.65
    before_edge = float(before[:, width // 2 + 2].mean() - before[:, width // 2 - 3].mean())
    after_edge = float(after[:, width // 2 + 2].mean() - after[:, width // 2 - 3].mean())
    assert after_edge > before_edge * 0.9


@pytest.mark.needs_native_helper
def test_native_gain_map_filter_matches_the_missing_build_fallback(monkeypatch, tmp_path):
    from hdr_finisher import gainmap_filter

    native = gainmap_filter._load_box5()
    if native is None:
        pytest.skip("Optional gain-map filter build is unavailable")
    random = np.random.default_rng(635)
    planes = [random.standard_normal(shape, dtype=np.float32) for shape in ((1, 1), (2, 7), (9, 2), (59, 133))]
    planes.extend((planes[-1][:, ::-2], np.full((3, 9), -0.0, dtype=np.float32)))
    primary, gain = io.BytesIO(), io.BytesIO()
    for buffer in (primary, gain):
        Image.fromarray(random.integers(0, 256, (49, 41, 3), dtype=np.uint8)).save(buffer, format="JPEG")
    inputs = (primary.getvalue(), gain.getvalue())
    native_planes = [_box_blur_float(plane, 2) for plane in planes]
    native_jpeg = _denoised_ultrahdr_gain_map_jpeg(*inputs, quality=90, stripe_rows=17)
    gainmap_filter._load_box5.cache_clear()
    try:
        with monkeypatch.context() as patch:
            patch.setattr(gainmap_filter, "BIN_DIR", tmp_path)
            assert gainmap_filter._load_box5() is None
            for plane, native_plane in zip(planes, native_planes):
                np.testing.assert_array_equal(native_plane.view(np.uint32), _box_blur_float(plane, 2).view(np.uint32))
            assert native_jpeg == _denoised_ultrahdr_gain_map_jpeg(*inputs, quality=90, stripe_rows=17)
    finally:
        gainmap_filter._load_box5.cache_clear()


def test_parallel_gain_map_channels_match_serial_filter_exactly() -> None:
    random = np.random.default_rng(31)
    guide = random.random((41, 57), dtype=np.float32)
    gain = random.random((41, 57, 3), dtype=np.float32)
    radius = 2
    epsilon = 0.0025
    amount = 0.75
    mean_guide = _box_blur_float(guide, radius)
    variance_guide = _box_blur_float(guide * guide, radius) - mean_guide * mean_guide
    expected = np.empty_like(gain)
    for channel in range(3):
        source = gain[..., channel]
        mean_source = _box_blur_float(source, radius)
        covariance = _box_blur_float(guide * source, radius) - mean_guide * mean_source
        coefficient = covariance / (variance_guide + np.float32(epsilon))
        intercept = mean_source - coefficient * mean_guide
        expected[..., channel] = (
            _box_blur_float(coefficient, radius) * guide + _box_blur_float(intercept, radius)
        )
    expected = gain + np.float32(amount) * (expected - gain)

    actual = _guided_filter_gain_map_region(
        guide,
        gain,
        radius=radius,
        epsilon=epsilon,
        amount=amount,
    )

    np.testing.assert_array_equal(actual, expected)


def test_encoder_failure_cleans_staged_file_and_preserves_existing_output(monkeypatch, tmp_path: Path) -> None:
    binary = tmp_path / "ultrahdr_app.exe"
    binary.write_bytes(b"test")
    output = tmp_path / "existing.jpg"
    output.write_bytes(b"previous-good-export")

    def failing_run(command: list[str]):
        staged = Path(command[command.index("-z") + 1])
        staged.write_bytes(b"partial")
        raise ExportProcessError("encoder exploded")

    monkeypatch.setattr(exporter_module, "resolve_binary", lambda _name: binary)
    monkeypatch.setattr(exporter_module, "_run_command", failing_run)
    result = JPEGUltraHDRExportBackend(_available_capability()).export(
        _session(), ExportSettings(format="jpeg_ultrahdr", quality=85, output_path=str(output), overwrite=True,
            overwrite_target=exporter_module._export_target_identity(output))
    )

    assert result.accepted is False
    assert "encoder exploded" in result.message
    assert output.read_bytes() == b"previous-good-export"
    assert list(tmp_path.glob(".*.ultrahdr.tmp.jpg")) == []


def test_avif_export_applies_quality_to_gain_map_and_replaces_atomically(monkeypatch, tmp_path: Path) -> None:
    binaries_by_name = {}
    for name in ("avifgainmaputil",):
        binary = tmp_path / f"{name}.exe"
        binary.write_bytes(b"test")
        binaries_by_name[name] = binary
    output = tmp_path / "existing.avif"
    output.write_bytes(b"previous-good-export")
    commands: list[list[str]] = []

    def fake_run(command: list[str]):
        commands.append(command)
        Path(command[4]).write_bytes(b"complete-gain-map-avif")
        return subprocess.CompletedProcess(command, 0, "", "")

    monkeypatch.setattr(exporter_module, "resolve_binary", lambda name: binaries_by_name.get(name))
    monkeypatch.setattr(exporter_module, "_write_sdr_y4m", lambda path, _image, **_kwargs: path.write_bytes(b"base"))
    monkeypatch.setattr(exporter_module, "_write_hdr_y4m", lambda path, _image, **_kwargs: path.write_bytes(b"hdr"))
    monkeypatch.setattr(exporter_module, "_run_command", fake_run)
    # Fake codecs write placeholders that cannot be decoded; test_hdr_ceiling covers the peak check.
    monkeypatch.setattr(exporter_module, "encode_within_ceiling", lambda image, white, encode, decode, ceiling=None, notes=None, **kwargs: encode(image))
    monkeypatch.setattr(exporter_module, "_validate_avif_output", lambda _path, **_kwargs: "validated")

    result = AVIFGainMapExportBackend(_available_capability()).export(
        _session(),
        ExportSettings(
            format="avif_gain_map",
            quality=91,
            avif_bit_depth=12,
            avif_chroma_subsampling="422",
            avif_gain_map_chroma_subsampling="420",
            avif_gain_map_quality=83,
            avif_gain_map_scale="half",
            output_path=str(output),
            overwrite=True,
            overwrite_target=exporter_module._export_target_identity(output),
        ),
    )

    assert result.accepted is True
    assert output.read_bytes() == b"complete-gain-map-avif"
    combine = next(command for command in commands if command[1] == "combine")
    assert len(commands) == 1
    assert Path(combine[3]).name == "alternate_hdr.y4m"
    assert combine[combine.index("--qgain-map") + 1] == "83"
    assert combine[combine.index("--depth-gain-map") + 1] == "10"
    assert combine[combine.index("--yuv-gain-map") + 1] == "420"
    assert combine[combine.index("--downscaling") + 1] == "2"
    assert combine[combine.index("-d") + 1] == "12"
    assert combine[combine.index("-y") + 1] == "422"
    assert combine[combine.index("--max-headroom") + 1] == "0"
    assert Path(combine[4]) != output
    assert list(tmp_path.glob(".*.gainmap.tmp.avif")) == []


def test_avif_failure_preserves_existing_output_and_removes_partial_stage(monkeypatch, tmp_path: Path) -> None:
    binary = tmp_path / "encoder.exe"
    binary.write_bytes(b"test")
    output = tmp_path / "existing.avif"
    output.write_bytes(b"previous-good-export")

    def failing_run(command: list[str]):
        Path(command[4]).write_bytes(b"partial")
        raise ExportProcessError("gain map encoder exploded")

    monkeypatch.setattr(exporter_module, "resolve_binary", lambda _name: binary)
    monkeypatch.setattr(exporter_module, "_write_sdr_y4m", lambda path, _image, **_kwargs: path.write_bytes(b"base"))
    monkeypatch.setattr(exporter_module, "_write_hdr_y4m", lambda path, _image, **_kwargs: path.write_bytes(b"hdr"))
    monkeypatch.setattr(exporter_module, "_run_command", failing_run)

    result = AVIFGainMapExportBackend(_available_capability()).export(
        _session(), ExportSettings(format="avif_gain_map", quality=85, output_path=str(output), overwrite=True,
            overwrite_target=exporter_module._export_target_identity(output))
    )

    assert result.accepted is False
    assert "encoder exploded" in result.message
    assert output.read_bytes() == b"previous-good-export"
    assert list(tmp_path.glob(".*.gainmap.tmp.avif")) == []


def test_relative_export_path_is_anchored_in_export_directory(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setattr(exporter_module, "EXPORTS_DIR", tmp_path)
    resolved = exporter_module._resolve_output_path(
        "session", ExportSettings(format="avif_gain_map", output_path="nested/result"), ".avif"
    )
    assert Path(resolved) == (tmp_path / "nested" / "result.avif").resolve()


def test_avif_validation_rejects_file_without_gain_map(monkeypatch, tmp_path: Path) -> None:
    output = tmp_path / "plain.avif"
    output.write_bytes(b"plain")
    decoder = tmp_path / "avifdec.exe"
    decoder.write_bytes(b"test")
    monkeypatch.setattr(exporter_module, "resolve_binary", lambda _name: decoder)
    monkeypatch.setattr(
        exporter_module.subprocess,
        "run",
        lambda *args, **kwargs: subprocess.CompletedProcess(args=args[0], returncode=0, stdout="Image decoded", stderr=""),
    )
    with pytest.raises(ExportProcessError, match="embedded gain map"):
        exporter_module._validate_avif_output(output)


@pytest.mark.needs_native_helper
@pytest.mark.parametrize("value", [.03, .15])
@pytest.mark.parametrize(("highlight_enabled", "guarantee"), [(False, False), (True, False), (True, True)])
def test_below_white_avif_refuses_unusable_hdr_without_publishing(tmp_path, value, highlight_enabled, guarantee):
    if any(binaries.resolve_binary(name) is None for name in ("avifgainmaputil", "avifdec")):
        pytest.skip("AVIF gain-map tools are not installed.")
    adjustments = AdjustmentState()
    adjustments.hdr.highlight_section_enabled = highlight_enabled
    adjustments.hdr.highlight_compression_start_nits = 203
    adjustments.hdr.highlight_compression_target_nits = 225
    adjustments.sdr.use_authored_base = True
    session = _session(np.full((16, 16, 3), value, dtype=np.float32), adjustments)
    session.sdr_reference_image = np.full((16, 16, 3), 1 / 6, dtype=np.float32)
    output = tmp_path / "existing.avif"
    output.write_bytes(b"previous delivery")

    settings = ExportSettings(format="avif_gain_map", output_path=str(output), guarantee_hdr_peak=guarantee,
                              overwrite=True, overwrite_target=exporter_module._export_target_identity(output))
    result = AVIFGainMapExportBackend(_available_capability()).export(session, settings)

    assert not result.accepted
    assert "could not be reopened as HDR" in result.message
    assert "choose SDR or another HDR format" in result.message
    assert output.read_bytes() == b"previous delivery"
    assert list(tmp_path.iterdir()) == [output]


def test_marker_and_legacy_validation_accepts_both_metadata_formats(monkeypatch, tmp_path: Path) -> None:
    output = tmp_path / "valid.jpg"
    output.write_bytes(
        _jpeg_bytes()
        + b"http://ns.adobe.com/hdr-gain-map/1.0/ hdrgm:Version=\"1.0\""
        + b"urn:iso:std:iso:ts:21496:-1"
        + _jpeg_bytes((200, 200, 200))
    )
    monkeypatch.setattr(
        exporter_module,
        "_run_command",
        lambda command: subprocess.CompletedProcess(
            command, 0, "--maxContentBoost 4\n--hdrCapacityMax 4", ""
        ),
    )
    message = _validate_ultrahdr_output(output, tmp_path / "ultrahdr_app.exe")
    markers = _inspect_ultrahdr_markers(output)
    assert markers.jpeg_images == 2
    assert markers.ultra_hdr_v1 is True
    assert markers.iso_21496_1 is True
    assert "Ultra HDR v1" in message


def test_validation_rejects_invalid_jpeg_signature(tmp_path: Path) -> None:
    output = tmp_path / "invalid.jpg"
    output.write_bytes(b"not a jpeg")
    with pytest.raises(ExportProcessError, match="valid JPEG"):
        _validate_ultrahdr_output(output, tmp_path / "ultrahdr_app.exe")


def test_validation_rejects_missing_iso_metadata(monkeypatch, tmp_path: Path) -> None:
    output = tmp_path / "xmp-only.jpg"
    output.write_bytes(
        _jpeg_bytes()
        + b"http://ns.adobe.com/hdr-gain-map/1.0/ hdrgm:Version=\"1.0\""
        + _jpeg_bytes((200, 200, 200))
    )
    monkeypatch.setattr(exporter_module, "_run_command", lambda command: subprocess.CompletedProcess(command, 0, "", ""))
    # Fake codecs write placeholders that cannot be decoded; test_hdr_ceiling covers the peak check.
    monkeypatch.setattr(exporter_module, "encode_within_ceiling", lambda image, white, encode, decode, ceiling=None, notes=None, **kwargs: encode(image))
    with pytest.raises(ExportProcessError, match="ISO 21496-1"):
        _validate_ultrahdr_output(output, tmp_path / "ultrahdr_app.exe")


@pytest.mark.needs_native_helper
def test_real_ultrahdr_export_and_decode_when_encoder_is_available(tmp_path: Path) -> None:
    capability = capability_module._ultrahdr_status()
    if capability.status != CapabilityStatus.AVAILABLE:
        pytest.skip(capability.detail)
    binary = binaries.resolve_binary("ultrahdr_app")
    assert binary is not None

    image = build_hdr_test_pattern(width=64, height=48)
    output = tmp_path / "real-ultrahdr.jpg"
    result = JPEGUltraHDRExportBackend(capability).export(
        _session(image, AdjustmentState()),
        ExportSettings(format="jpeg_ultrahdr", quality=90, output_path=str(output)),
    )
    assert result.accepted, result.message
    assert output.read_bytes()[:2] == b"\xff\xd8"

    probe = _run_command([str(binary), "-m", "1", "-j", str(output), "-P"])
    metadata = parse_jpeg_gain_map_probe(f"{probe.stdout}\n{probe.stderr}")
    assert metadata.min_content_boost >= (1.0 / 16.0) - 1e-6
    assert metadata.max_content_boost <= max(16.0, metadata.hdr_capacity_max) + 1e-4

    with Image.open(output) as legacy:
        legacy_rgb = np.asarray(legacy.convert("RGB"), dtype=np.float32) / 255.0
    legacy_linear = np.where(
        legacy_rgb <= 0.04045,
        legacy_rgb / 12.92,
        np.power((legacy_rgb + 0.055) / 1.055, 2.4),
    )

    decoded_hdr_path = tmp_path / "decoded-linear-rgba-f16.raw"
    _run_command(
        [str(binary), "-m", "1", "-j", str(output), "-o", "0", "-O", "4", "-z", str(decoded_hdr_path)]
    )
    decoded_hdr = np.fromfile(decoded_hdr_path, dtype="<f2").astype(np.float32).reshape(48, 64, 4)[..., :3]
    assert float(decoded_hdr.max()) > float(legacy_linear.max())
    assert float(np.percentile(decoded_hdr, 99)) > float(np.percentile(legacy_linear, 99))


@pytest.mark.slow
@pytest.mark.needs_native_helper
def test_ultrahdr_file_inputs_match_array_inputs(tmp_path: Path) -> None:
    from hdr_finisher.delivery_frames import DeliveryFrame

    binary = binaries.resolve_binary("ultrahdr_app")
    if binary is None:
        pytest.skip("Native Ultra HDR encoder unavailable")
    hdr = build_hdr_test_pattern(width=96, height=259)
    sdr = np.clip(hdr * np.float32(.55), 0, 1)
    settings = ExportSettings(format="jpeg_ultrahdr", quality=90, dithering="subtle")
    array_path, file_path = tmp_path / "array.jpg", tmp_path / "file.jpg"
    exporter_module.write_jpeg_gainmap_renditions(array_path, hdr, sdr, settings, ultrahdr_app=binary)
    hdr_file = DeliveryFrame.spill(tmp_path / "hdr.rgb", hdr)
    sdr_file = DeliveryFrame.spill(tmp_path / "sdr.rgb", sdr)
    exporter_module.write_jpeg_gainmap_renditions(file_path, hdr_file, sdr_file, settings, ultrahdr_app=binary)
    assert file_path.read_bytes() == array_path.read_bytes()


@pytest.mark.slow
@pytest.mark.needs_native_helper
def test_real_ultrahdr_gradient_has_no_long_reconstruction_plateaus_when_encoder_is_available(tmp_path: Path) -> None:
    capability = capability_module._ultrahdr_status()
    if capability.status != CapabilityStatus.AVAILABLE:
        pytest.skip(capability.detail)
    binary = binaries.resolve_binary("ultrahdr_app")
    assert binary is not None

    width, height = 1280, 720
    image = build_delivery_proof_pattern(width=width, height=height)
    output = tmp_path / "gradient-ultrahdr.jpg"
    result = JPEGUltraHDRExportBackend(capability).export(
        _session(image, AdjustmentState()),
        ExportSettings(
            format="jpeg_ultrahdr",
            quality=100,
            jpeg_gain_map_quality=100,
            output_path=str(output),
        ),
    )
    assert result.accepted, result.message

    decoded_path = tmp_path / "gradient-linear-rgba-f16.raw"
    _run_command([str(binary), "-m", "1", "-j", str(output), "-o", "0", "-O", "4", "-z", str(decoded_path)])
    decoded = np.fromfile(decoded_path, dtype="<f2").astype(np.float32).reshape(height, width, 4)[..., :3]
    margin = max(8, width // 80)
    row = decoded[(height * 5) // 6, margin:width - margin].mean(axis=1)
    plateau = np.isclose(np.diff(row), 0.0, rtol=0.0, atol=2e-5)
    longest = max((len(run) for run in np.split(plateau, np.flatnonzero(~plateau) + 1)), default=0)
    # Supplying the actual encoded SDR primary (required for selectable JPEG
    # chroma) plus the endpoint-preserving SDR highlight shoulder can introduce
    # up to a six-sample half-float plateau in this 1280-pixel proof gradient,
    # while remaining visually smooth and below 0.5% of the sampled row.
    assert longest <= 6


def test_base_floor_keeps_hdr_shadows_recoverable() -> None:
    """A zero base code cannot carry HDR detail, whatever the gain map says.

    Shadow blocking in the 8-bit base drives whole JPEG blocks to zero once the
    SDR grade is dark, which decodes as scattered black squares in an otherwise
    lit HDR shadow. Matching a dark SDR grade makes it worse.
    """
    from backend.hdr_finisher.exporters import ULTRAHDR_BASE_FLOOR_CODE, _floor_ultrahdr_base

    hdr = np.full((4, 4, 3), 0.5, dtype=np.float32)
    hdr[3, 3] = 0.0
    base = np.zeros((4, 4, 3), dtype=np.uint8)
    base[0, 0] = 40

    floored = _floor_ultrahdr_base(base, hdr)

    assert floored.dtype == np.uint8
    # Lit shadows become recoverable.
    assert int(floored[1, 1, 0]) == ULTRAHDR_BASE_FLOOR_CODE
    # Content above the floor is untouched.
    assert int(floored[0, 0, 0]) == 40
    # Deliberate black stays black.
    assert int(floored[3, 3, 0]) == 0


@pytest.mark.slow
@pytest.mark.needs_native_helper
@pytest.mark.parametrize("hdr_exposure,sdr_exposure", [(0,0),(-1,0),(0,-1)])
def test_real_no_headroom_export_and_proof_preserve_both_renditions(tmp_path, hdr_exposure, sdr_exposure):
    from hdr_finisher.render_cache import SessionRenderCache
    from hdr_finisher.gainmap_decoders import decode_ultrahdr_jpeg, inspect_jpeg_gain_map
    from hdr_finisher.hdr_ceiling import channel_nits, decoded_channel_nits
    from hdr_finisher.models import ProofArtifactRequest
    from hdr_finisher.proofing import ProofArtifactStore
    capability=capability_module._ultrahdr_status()
    if capability.status!=CapabilityStatus.AVAILABLE: pytest.skip(capability.detail)
    adjustments=AdjustmentState()
    adjustments.hdr.exposure=hdr_exposure;adjustments.sdr.exposure=sdr_exposure
    session=_session(np.full((48,64,3),.04,dtype=np.float32),adjustments)
    session.edit_revision=0;session.local_adjustments=[];session.denoise=None
    session.render_cache=SessionRenderCache(session.image,None)
    settings=ExportSettings(output_path=str(tmp_path/'no-headroom.jpg'))
    backend=JPEGUltraHDRExportBackend(capability)
    result=backend.export(session,settings)
    assert result.accepted,result.message
    path=Path(result.output_path)
    metadata=inspect_jpeg_gain_map(path)
    assert metadata.hdr_capacity_max>metadata.hdr_capacity_min==1
    assert metadata.hdr_capacity_max==pytest.approx(1.00001,abs=1e-7)
    hdr,sdr,_=decode_ultrahdr_jpeg(path)
    np.testing.assert_array_equal(decoded_channel_nits(path, "jpeg_ultrahdr"), channel_nits(hdr))
    finishing=exporter_module._finishing_adjustments_for_export(session)
    for lane,decoded in [(PreviewKind.HDR,hdr),(PreviewKind.SDR,sdr)]:
        expected=exporter_module._render_export_branch(session,settings,lane,finishing)
        assert np.mean(np.abs(decoded-expected))/np.mean(expected)<.01
    proof_store=ProofArtifactStore()
    try:
        proof=proof_store.create(session,ProofArtifactRequest(adjustments=adjustments,
            format='jpeg_ultrahdr',quality=settings.quality,full_size=True),backend)
        import hashlib
        assert proof.sha256==hashlib.sha256(path.read_bytes()).hexdigest()
    finally: proof_store.clear()


@pytest.mark.parametrize("stripe_rows", [1, 17, 256])
def test_parallel_gain_map_stripes_keep_identical_jpeg_bytes(monkeypatch, stripe_rows):
    random = np.random.default_rng(194)
    images = []
    for _ in range(2):
        pixels = random.integers(0, 256, (259, 97, 3), dtype=np.uint8)
        buffer = io.BytesIO()
        Image.fromarray(pixels).save(buffer, format="JPEG", quality=95, subsampling=0)
        images.append(buffer.getvalue())
    actual = _denoised_ultrahdr_gain_map_jpeg(*images, quality=95, stripe_rows=stripe_rows)
    executor = exporter_module.ThreadPoolExecutor
    def serial_executor(*args, **kwargs):
        kwargs["max_workers"] = 1
        return executor(*args, **kwargs)
    monkeypatch.setattr(exporter_module, "ThreadPoolExecutor", serial_executor)
    expected = _denoised_ultrahdr_gain_map_jpeg(*images, quality=95, stripe_rows=stripe_rows)
    assert actual == expected


@pytest.mark.parametrize("stripe_rows", [1, 17, 256])
def test_frame_boundary_protection_uses_global_photo_coordinates(monkeypatch, stripe_rows):
    rng = np.random.default_rng(407)
    primary = io.BytesIO()
    gain = io.BytesIO()
    Image.fromarray(rng.integers(0, 256, (77, 65, 3), dtype=np.uint8)).save(primary, format="JPEG")
    Image.fromarray(rng.integers(0, 256, (77, 65, 3), dtype=np.uint8)).save(gain, format="JPEG")
    monkeypatch.setattr(exporter_module, "_guided_filter_gain_map_region",
        lambda _guide, pixels, **_kwargs: np.full_like(pixels, .25))
    actual = _denoised_ultrahdr_gain_map_jpeg(primary.getvalue(), gain.getvalue(),
        quality=95, stripe_rows=stripe_rows, photo_rect=(7, 9, 43, 51))
    expected_pixels = np.array(Image.open(io.BytesIO(gain.getvalue())).convert("RGB"))
    # The filter's two radius-2 stages reach four pixels into the photo.
    expected_pixels[13:56, 11:46] = 64
    expected = io.BytesIO()
    Image.fromarray(expected_pixels).save(expected, format="JPEG", quality=95, subsampling=0)
    assert actual == expected.getvalue()


def test_frame_boundary_protection_rejects_downsampled_map():
    primary, gain = io.BytesIO(), io.BytesIO()
    Image.new("RGB", (64, 48)).save(primary, format="JPEG")
    Image.new("RGB", (32, 24)).save(gain, format="JPEG")
    with pytest.raises(ValueError, match="full-resolution"):
        _denoised_ultrahdr_gain_map_jpeg(primary.getvalue(), gain.getvalue(),
            quality=95, photo_rect=(4, 4, 56, 40))


def test_framed_jpeg_resolves_full_gain_map_without_mutating_version(monkeypatch, tmp_path):
    calls = []
    def encode(path, hdr, sdr, settings, *args, **kwargs):
        calls.append((settings.jpeg_gain_map_scale, settings.jpeg_gain_map_quality))
        Path(path).write_bytes(b"encoded")
    monkeypatch.setattr(exporter_module, "_write_jpeg_gainmap_once", encode)
    settings = ExportSettings(jpeg_gain_map_scale="half", jpeg_gain_map_quality=95)
    pixels = np.full((16, 24, 3), .18, dtype=np.float32)
    notes = []
    exporter_module.write_jpeg_gainmap_renditions(tmp_path/"frame.jpg", pixels, pixels,
        settings, photo_rect=(2, 2, 20, 12), notes=notes)
    exporter_module.write_jpeg_gainmap_renditions(tmp_path/"plain.jpg", pixels, pixels, settings)
    assert calls == [("full", 100), ("half", 95)]
    assert settings.jpeg_gain_map_scale == "half"
    assert any("full-resolution" in note for note in notes)


@pytest.mark.parametrize("changes_positive_mask", [False, True])
def test_ultrahdr_reuses_the_sdr_inputs_only_while_the_floor_is_unchanged(
    monkeypatch, tmp_path, changes_positive_mask,
):
    paths = []
    sdr_inputs = []
    staged_writes = []
    write_sdr = exporter_module._write_sdr_jpeg_pixels

    def stage_primary(path, rgb, **kwargs):
        staged_writes.append(path)
        write_sdr(path, rgb, **kwargs)

    def run_helper(command):
        primary = Path(command[command.index("-i") + 1])
        paths.append(primary)
        sdr_inputs.append(primary.read_bytes())

    def retry(hdr, white, encode, decode, ceiling, notes, **kwargs):
        encode(hdr)
        corrected = hdr * np.float32(.9)
        if changes_positive_mask:
            corrected[0:16, 0:16, 0] = 0.0
        return encode(corrected)

    hdr = np.full((31, 33, 3), .18, dtype=np.float32)
    sdr = np.zeros_like(hdr)
    monkeypatch.setattr(exporter_module, "encode_within_ceiling", retry)
    monkeypatch.setattr(exporter_module, "_run_command", run_helper)
    monkeypatch.setattr(exporter_module, "_write_sdr_jpeg_pixels", stage_primary)
    exporter_module.write_jpeg_gainmap_renditions(
        tmp_path / "out.jpg", hdr, sdr, ExportSettings(dithering="off"),
        ultrahdr_app=Path("ultrahdr_app"), ceiling_nits=1000,
    )

    assert len(staged_writes) == 1 + changes_positive_mask
    assert len(sdr_inputs) == 2
    assert (sdr_inputs[0] != sdr_inputs[1]) == changes_positive_mask
    assert all(not path.exists() for path in paths)


@pytest.mark.parametrize("size, finishing, rotation, crop_width, frame_px, expected", [
    ((8660, 5784), {}, 0, 1, 0, (8660, 5784)),
    ((8193, 6000), {}, 90, 1, 0, (6000, 8193)),
    ((8192, 6000), {}, 0, 1, 0, None),
    ((8660, 5784), {}, 0, .75, 0, None),
    ((8660, 5784), {"resize_mode": "long_edge", "long_edge": 8192}, 0, 1, 0, None),
    ((8660, 5784), {"resize_mode": "fit", "width": 9000, "height": 4000}, 0, 1, 0, None),
    ((6000, 4000), {"resize_mode": "long_edge", "long_edge": 9000}, 0, 1, 0, None),
    ((6000, 4000), {"resize_mode": "long_edge", "long_edge": 9000,
                    "prevent_enlargement": False}, 0, 1, 0, (9000, 6000)),
    ((8000, 6000), {}, 0, 1, 100, (8200, 6200)),
    ((8000, 6000), {"resize_mode": "long_edge", "long_edge": 8192}, 0, 1, 100, None),
])
def test_ultrahdr_checks_finished_canvas_before_render(
    tmp_path, monkeypatch, size, finishing, rotation, crop_width, frame_px, expected,
):
    from hdr_finisher.models import PhotoFraming

    session = _session(np.broadcast_to(np.float32(.18), (size[1], size[0], 3)))
    session.adjustments.shared.geometry.rotation = rotation
    session.adjustments.shared.geometry.crop.width = crop_width
    session.framing = PhotoFraming(enabled=bool(frame_px), frame={"unit": "px", "value": frame_px},
                                   border={"enabled": False})
    output = tmp_path / "canvas.jpg"
    settings = ExportSettings(format="jpeg_ultrahdr", output_path=str(output), output_finishing=finishing)
    before = settings.model_dump()
    monkeypatch.setattr(exporter_module, "resolve_binary", lambda _: "ultrahdr_app")

    class ReachedRender(Exception):
        pass

    def render(*args, **kwargs):
        raise ReachedRender

    monkeypatch.setattr(exporter_module, "_render_delivery_files", render)
    for alternative in (CapabilityStatus.AVAILABLE, CapabilityStatus.MISSING, CapabilityStatus.UNVERIFIED):
        capabilities = {key: _available_capability() for key in
                        ("ultrahdr_encoder", "jpegxl_export", "avif_gain_map_encoder", "pillow")}
        capabilities["jpegxl_export"].status = alternative
        backend = exporter_module.build_export_backends(capabilities)["jpeg_ultrahdr"]
        if expected:
            result = backend.export(session, settings)
            assert not result.accepted and result.fallback_reason is None
            assert f"{expected[0]:,} × {expected[1]:,}" in result.message and "8,192" in result.message
            assert ("JPEG XL HDR" in result.message) == (alternative == CapabilityStatus.AVAILABLE)
        else:
            with pytest.raises(ReachedRender):
                backend.export(session, settings)
        assert not output.exists()
        assert settings.model_dump() == before


@pytest.mark.needs_native_helper
def test_ultrahdr_user_resize_to_exact_encoder_limit(tmp_path):
    capability = capability_module._ultrahdr_status()
    if capability.status != CapabilityStatus.AVAILABLE:
        pytest.skip(capability.detail)
    image = build_hdr_test_pattern(width=9216, height=72)
    output = tmp_path / "boundary.jpg"
    settings = ExportSettings(format="jpeg_ultrahdr", quality=90, output_path=str(output),
                              output_finishing={"resize_mode": "long_edge", "long_edge": 8192})
    result = JPEGUltraHDRExportBackend(capability).export(_session(image), settings)
    assert result.accepted, result.message
    with Image.open(output) as encoded:
        assert encoded.size == (8192, 64)
