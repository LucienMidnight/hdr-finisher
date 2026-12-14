import json
import subprocess
import sys

import imagecodecs
import numpy as np
import pytest

from hdr_finisher import jpegxl


@pytest.mark.parametrize("response", [
    "hang", "fail", "garbage", "invalid-utf8", "[]", '{"schema_version":2}',
    '{"schema_version":1}', "bad-precision", "bad-profile", "bad-gamma",
    "missing", "unlaunchable",
])
def test_helper_failure_decodes_with_real_header_fallback(tmp_path, monkeypatch, response):
    source = np.arange(18 * 24 * 3, dtype=np.uint16).reshape(18, 24, 3)
    path = tmp_path / "source.jxl"
    path.write_bytes(imagecodecs.jpegxl_encode(source, bitspersample=12, lossless=True))
    monkeypatch.setattr(jpegxl, "resolve_binary", lambda _: None)
    monkeypatch.setattr(jpegxl, "_mac_info_command", lambda: None)
    expected, _ = jpegxl.decode_jpegxl(path)
    helper = tmp_path / "helper.py"
    info = {
        "schema_version": 1, "width": 24, "height": 18,
        "bits_per_sample": 12, "exponent_bits_per_sample": 0,
        "data_color_encoding": {"color_space": 0, "white_point": 1,
                                "primaries": 11, "transfer_function": 16, "gamma": 0},
        "original_color_encoding": None,
    }
    if response == "bad-precision":
        info["bits_per_sample"] = "twelve"
    elif response == "bad-profile":
        info["data_color_encoding"]["primaries"] = []
    elif response == "bad-gamma":
        info["data_color_encoding"]["gamma"] = float("nan")
    scripts = {
        "hang": "import time; time.sleep(60)",
        "fail": "raise SystemExit(1)",
        "garbage": "print('not JSON')",
        "invalid-utf8": "import sys; sys.stdout.buffer.write(b'\\xff')",
    }
    output = json.dumps(info) if response.startswith("bad-") else response
    helper.write_text(scripts.get(response, f"print({output!r})"))
    native_run = subprocess.run
    processes = []

    def run_helper(command, **kwargs):
        assert command == [str(helper)]
        assert kwargs["timeout"] == 0.2
        try:
            return native_run([sys.executable, str(helper)], **kwargs)
        except subprocess.TimeoutExpired as error:
            processes.append(error)
            raise

    if response == "missing":
        monkeypatch.setattr(jpegxl, "resolve_binary", lambda _: None)
    elif response == "unlaunchable":
        monkeypatch.setattr(jpegxl, "resolve_binary", lambda _: tmp_path / "absent")
    else:
        monkeypatch.setattr(jpegxl, "resolve_binary", lambda _: helper)
        monkeypatch.setattr(jpegxl.subprocess, "run", run_helper)
    monkeypatch.setattr(jpegxl, "_INFO_HELPER_TIMEOUT_SECONDS", 0.2)
    decoded, metadata = jpegxl.decode_jpegxl(path)
    np.testing.assert_array_equal(decoded, expected)
    assert metadata["color_space"] == "unknown"
    assert metadata["needs_color_override"] is True
    assert metadata["jpegxl_info"]["bits_per_sample"] == 12
    assert "data_color_encoding" not in metadata["jpegxl_info"]
    if response == "hang":
        assert len(processes) == 1


def test_well_formed_helper_keeps_standard_colour_interpretation(tmp_path, monkeypatch):
    helper = tmp_path / "helper.py"
    info = {
        "schema_version": 1, "width": 24, "height": 18,
        "bits_per_sample": 12, "exponent_bits_per_sample": 0,
        "data_color_encoding": {"color_space": 0, "white_point": 1,
                                "primaries": 11, "transfer_function": 16, "gamma": 0},
        "original_color_encoding": None,
    }
    helper.write_text(f"print({json.dumps(info)!r})")
    native_run = subprocess.run

    def run_helper(command, **kwargs):
        assert kwargs["timeout"] == 5.0
        return native_run([sys.executable, str(helper)], **kwargs)

    monkeypatch.setattr(jpegxl, "resolve_binary", lambda _: helper)
    monkeypatch.setattr(jpegxl.subprocess, "run", run_helper)
    result = jpegxl._probe_basic_info(b"unused by fake helper")
    assert result == info
    assert jpegxl._standard_data_interpretation(result) == {
        "color_space": "Display P3", "transfer_function": "PQ",
    }


@pytest.mark.skipif(sys.platform != 'darwin', reason='Bundled Mac LittleCMS float interface')
def test_embedded_rgb_retains_device_precision_and_manual_override(tmp_path, monkeypatch):
    import base64
    from PIL import ImageCms
    from hdr_finisher import loader, library_rgb
    from hdr_finisher.library_live import recipe
    path = tmp_path / "misleading-p3.jxl"
    values = np.arange(128 * 3, dtype=np.uint16).reshape(8, 16, 3) + 32000
    path.write_bytes(imagecodecs.jpegxl_encode(values, lossless=True, bitspersample=16))
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    info = dict(bits_per_sample=16, exponent_bits_per_sample=0, data_color_encoding=None,
                data_icc=base64.b64encode(profile).decode("ascii"))
    monkeypatch.setattr(jpegxl, "_probe_basic_info", lambda _: info)
    pixels, metadata = jpegxl.decode_jpegxl(path, encoded_samples=True)
    assert metadata["icc_converted_to_linear_srgb"] and not metadata["needs_color_override"]
    assert np.unique(pixels[..., 0]).size == 128  # no 8-bit intermediate
    assert "data_icc" not in metadata["jpegxl_info"]
    # The darkest 16-bit neutral steps must not collapse in an integer XYZ
    # intermediate. LittleCMS expands the embedded sRGB tone curve.
    dark = np.repeat(np.arange(1, 17, dtype=np.float32)[None, :, None], 3, axis=2) / 65535
    linear = jpegxl._profile_to_linear_srgb(dark, profile, None)
    assert np.all(linear > 0) and np.all(np.diff(linear, axis=1) > 0)
    image, _, _, analysis, reference = loader.load_image(path)
    assert reference is not None and not analysis.needs_color_override
    header, parts = library_rgb.decoded(path, recipe(None))
    assert header["colour"]["authored_sdr"]
    np.testing.assert_array_equal(np.frombuffer(parts[0], "<f4").reshape(values.shape), pixels)
    override = dict(color_space="sRGB", transfer_function="LINEAR")
    from hdr_finisher.color import normalize_to_acescg
    manual = loader.load_image(path, overrides=override)[0]
    raw = values.astype(np.float32) * np.float32(1/65535)
    np.testing.assert_allclose(manual, normalize_to_acescg(raw, "sRGB", "LINEAR"), atol=1e-7)
    inputs = recipe(None)
    inputs["interpretation_override"] = override
    _, parts = library_rgb.decoded(path, inputs)
    np.testing.assert_array_equal(np.frombuffer(parts[0], "<f4").reshape(values.shape), raw)
    for bad in (b"bad", ImageCms.ImageCmsProfile(ImageCms.createProfile("LAB")).tobytes()):
        info["data_icc"] = base64.b64encode(bad).decode("ascii")
        assert jpegxl.decode_jpegxl(path)[1]["needs_color_override"]
        with pytest.raises(library_rgb.NotEligible):
            library_rgb.decoded(path, recipe(None))
