"""Check decoded HDR ceilings and the shipping Web Default AVIF round trip."""
from contextlib import contextmanager
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

from hdr_finisher import hdr_delivery
from hdr_finisher.capabilities import probe_capabilities
from hdr_finisher.models import AdjustmentState, ExportSettings
from hdr_finisher.exporters import build_export_backends


@pytest.mark.parametrize("format_name,decoder_module,decoder_name", [
    ("jpeg_ultrahdr", "gainmap_decoders", "reconstructed_ultrahdr_rgba"),
    ("avif_gain_map", "gainmap_decoders", "decode_avif"),
    ("jpegxl_hdr", "jpegxl", "decode_jpegxl"),
])
def test_decoded_ceiling_accepts_rounding_but_rejects_one_over_allowance_pixel(
    monkeypatch, tmp_path, format_name, decoder_module, decoder_name,
):
    import importlib
    image = np.full((8, 8, 3), 990 * .18 / 203, dtype=np.float32)
    def decode(_):
        return (image, {}) if decoder_module == "jpegxl" else (image, None, {})
    module = importlib.import_module("hdr_finisher." + decoder_module)
    path = tmp_path / "fixture"
    expected = lambda nits: nits
    if format_name == "jpeg_ultrahdr":
        from PIL import Image

        Image.new("RGB", (8, 8)).save(path, format="JPEG")
        monkeypatch.setattr(module, "inspect_jpeg_gain_map", lambda _: SimpleNamespace(use_base_color_space=False))

        @contextmanager
        def decode_rgba(_, width, height):
            rgba = np.ones((height, width, 4), dtype="<f2")
            rgba[..., :3] = image / np.float32(.18)
            with (tmp_path / "decoded.rgba").open("w+b") as raw:
                rgba.tofile(raw)
                raw.seek(0)
                yield raw

        monkeypatch.setattr(module, decoder_name, decode_rgba)
        expected = lambda nits: float(np.float16(nits / 203)) * 203
    else:
        monkeypatch.setattr(module, decoder_name, decode)
    assert hdr_delivery.check_decoded_hdr_ceiling(path, format_name, 1000) == pytest.approx(expected(990), abs=.01)
    image[0, 0] = 1009 * .18 / 203
    assert hdr_delivery.check_decoded_hdr_ceiling(path, format_name, 1000) == pytest.approx(expected(1009), abs=.01)
    image[0, 0] = 1011 * .18 / 203
    with pytest.raises(ValueError, match="exceeds"):
        hdr_delivery.check_decoded_hdr_ceiling(path, format_name, 1000)
    image[0, 0] = np.nan
    with pytest.raises(ValueError, match="non-finite"):
        hdr_delivery.check_decoded_hdr_ceiling(path, format_name, 1000)


@pytest.mark.slow
@pytest.mark.needs_native_helper
@pytest.mark.parametrize("format_name", ["jpeg_ultrahdr", "avif_gain_map", "jpegxl_hdr"])
def test_ceiling_reads_real_exported_hdr_pixels(tmp_path, monkeypatch, format_name):
    from hdr_finisher import exporters
    from helpers.avif_test_settings import WEB_DEFAULT_AVIF
    backend = build_export_backends(probe_capabilities())[format_name]
    if backend.capability.status.value != "available":
        pytest.skip(backend.capability.detail)
    session = SimpleNamespace(session_id="ceiling", image=np.full((48, 64, 3), .5, dtype=np.float32),
        adjustments=AdjustmentState(), hdr_reference_white_nits=203,
        sdr_reference_image=None, local_adjustments=[])
    encoding = WEB_DEFAULT_AVIF if format_name == "avif_gain_map" else {"quality": 95}
    exact_inputs = {}
    if format_name == "avif_gain_map":
        from hdr_finisher.delivery_frames import DeliveryFrame
        from hdr_finisher.hdr_ceiling import channel_nits

        def copied(pixels):
            if isinstance(pixels, DeliveryFrame):
                with pixels.map("r") as mapped:
                    return mapped.copy()
            return pixels.copy()

        write = exporters._write_avif_gainmap_once

        def capture(path, hdr, sdr, settings, white, **kwargs):
            exact_inputs.update(hdr=copied(hdr), sdr=copied(sdr))
            assert float(channel_nits(exact_inputs["hdr"], white).max()) <= 1000
            return write(path, hdr, sdr, settings, white, **kwargs)

        session.adjustments.hdr.highlight_section_enabled = True
        session.adjustments.hdr.highlight_compression_mode = "clip"
        session.adjustments.hdr.highlight_compression_target_nits = 1000
        monkeypatch.setattr(exporters, "_write_avif_gainmap_once", capture)

    result = backend.export(session, ExportSettings(format=format_name, **encoding,
        output_path=str(tmp_path / "ceiling")))
    assert result.accepted, result.message
    path = Path(result.output_path)
    assert 400 < hdr_delivery.check_decoded_hdr_ceiling(path, format_name, 1000) < 800
    with pytest.raises(ValueError, match="exceeds"):
        hdr_delivery.check_decoded_hdr_ceiling(path, format_name, 100)
    if format_name == "avif_gain_map":
        from hdr_finisher.avif_info import inspect_avif
        from helpers.delivery_comparison import decoded_lanes, metric

        info = inspect_avif(path)
        assert info["gain_map_present"] and info["bit_depth"] == 10
        assert info["format"].startswith("YUV420")
        assert (info["gain_map"]["width"], info["gain_map"]["height"]) == (32, 24)
        assert info["alternate_image"]["transfer_char"] == 16
        decoded = decoded_lanes(path, format_name, 203)
        assert decoded.keys() == exact_inputs.keys()
        fidelity = {}
        for lane, pixels in decoded.items():
            assert pixels.shape == exact_inputs[lane].shape
            assert np.isfinite(pixels).all()
            fidelity[lane] = metric(pixels, exact_inputs[lane], lane)
        print("Web Default AVIF own-source (report only)", fidelity)
