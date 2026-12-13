from pathlib import Path
import subprocess
import sys
from types import ModuleType

import numpy as np
import pytest

from hdr_finisher import denoise_grain, loader, raw_pixel_cleanup, raw_speck_cleanup
from tools.denoise_eval.quality_review import candidate
from test_raw_pixel_cleanup import config, metadata


def previous(module, monkeypatch):
    root = Path(__file__).resolve().parents[2]
    blob = f'ef31bd78:codebase/backend/hdr_finisher/{module.__name__.rsplit(".", 1)[-1]}.py'
    try:
        source = subprocess.check_output(['git', 'cat-file', 'blob', blob], cwd=root, stderr=subprocess.DEVNULL)
    except (OSError, subprocess.CalledProcessError):
        pytest.skip('The pre-qualification revision is not available in this checkout')
    original = ModuleType(module.__name__ + '_qual_reference')
    original.__package__ = module.__package__
    monkeypatch.setitem(sys.modules, original.__name__, original)
    exec(compile(source, blob, 'exec'), original.__dict__)
    return original


def test_off_threshold_candidates_match_pre_qualification_bytes_with_the_same_fit(monkeypatch):
    monkeypatch.setenv("HDR_FINISHER_QUAL_COLOUR_LEVELS", "1")
    monkeypatch.setenv("HDR_FINISHER_QUAL_RAW_LEVELS", "1")
    rng = np.random.default_rng(306)
    sensor = rng.integers(980, 1020, (128, 160), dtype=np.uint16) + np.arange(160, dtype=np.uint16)
    sensor[35, 37] = 5100
    sensor[37, 43] = 1130
    old_pixel = previous(raw_pixel_cleanup, monkeypatch)
    settings = raw_pixel_cleanup.configuration(sensor, metadata())
    assert settings is not None
    actual, expected = sensor.copy(), sensor.copy()
    assert raw_pixel_cleanup.apply(actual, settings) == old_pixel.apply(expected, settings)
    assert actual.tobytes() == expected.tobytes()
    old_speck = previous(raw_speck_cleanup, monkeypatch)
    assert raw_speck_cleanup.apply(actual, settings) == old_speck.apply(expected, settings)
    assert actual.tobytes() == expected.tobytes()

    rgb = rng.normal(np.linspace(.002, .15, 128)[None, :, None], .002, (120, 128, 3)).astype(np.float32)
    old_grain = previous(denoise_grain, monkeypatch)
    for broad in (False, True):
        assert denoise_grain.colour_delta(rgb, broad).tobytes() == old_grain.colour_delta(rgb, broad).tobytes()




def test_raw_excess_tracks_read_noise_and_separates_cache(monkeypatch):
    image = np.zeros((48, 48), np.float32)
    image[16, 16] = .012
    settings = config()
    assert raw_pixel_cleanup.filter_sensor(image, settings)[16, 16] == image[16, 16]
    original = loader.source_decoder_version(True, bayer_cleanup=True)
    monkeypatch.setenv("HDR_FINISHER_QUAL_RAW_LEVELS", "1")
    assert raw_pixel_cleanup.cleanup_thresholds() == settings["thresholds"]
    assert loader.source_decoder_version(True, bayer_cleanup=True) == original
    with candidate("RAW_LEVELS"):
        settings["thresholds"] = raw_pixel_cleanup.cleanup_thresholds()
        assert raw_pixel_cleanup.filter_sensor(image, settings)[16, 16] == 0
        assert loader.source_decoder_version(True, bayer_cleanup=True) != original
    assert loader.source_decoder_version(True, bayer_cleanup=True) == original


def test_offline_colour_comparison_survives_interruption_and_ignores_launch_flags(monkeypatch):
    rng = np.random.default_rng(5)
    rgb = rng.normal(.04, .028, (173, 149, 3)).astype(np.float32)
    baseline = denoise_grain.colour_delta(rgb, False).tobytes()
    monkeypatch.setenv("HDR_FINISHER_QUAL_COLOUR_LEVELS", "1")
    assert denoise_grain.colour_delta(rgb, False).tobytes() == baseline
    with pytest.raises(InterruptedError), candidate("COLOUR_LEVELS"):
        assert denoise_grain.colour_delta(rgb, False).tobytes() != baseline
        raise InterruptedError
    assert denoise_grain.colour_delta(rgb, False).tobytes() == baseline


def test_weighted_fit_keeps_deep_shadow_observations():
    sensor = np.random.default_rng(13).integers(963, 999, (128, 160), dtype=np.uint16)
    settings = raw_pixel_cleanup.configuration(sensor, metadata())
    assert settings is not None
    assert all(phase['a'] == 0 and phase['b'] > 0 for phase in settings['noise'])


def test_cleanup_versions_keep_pre_qualification_suffixes(monkeypatch):
    old_loader = previous(loader, monkeypatch)
    # TIFF orientation/ICC intentionally invalidates the shared decoder base.
    # This Denoise contract covers recipe suffixes, independently of that base.
    monkeypatch.setattr(old_loader, "SOURCE_DECODER_VERSION", loader.SOURCE_DECODER_VERSION)
    for specks in (False, True):
        assert loader.source_decoder_version(specks, bayer_cleanup=False) == old_loader.source_decoder_version(specks)
    assert loader.source_decoder_version(True, bayer_cleanup=False) != loader.source_decoder_version(False, bayer_cleanup=False)
    assert loader.source_decoder_version(False, bayer_cleanup=True) == (
        old_loader.source_decoder_version(False) + loader.BAYER_NOISE_FIT_CACHE_SUFFIX)
