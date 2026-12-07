"""Whole-sensor row fitting and signed packed views for the Step 15 source."""

import numpy as np

from hdr_finisher.denoise_high_iso import HighIsoBayerSource, estimate_rows


def test_row_offsets_keep_only_signal_shared_by_both_sensor_banks():
    rng = np.random.default_rng(19)
    h, w = 192, 512
    rows = 11 * np.sin(np.arange(h) * np.pi / 3)
    texture = rng.normal(0, 1, (h, w))
    bank = (-1) ** (np.arange(w) // 128)
    shared, good = estimate_rows(45 + texture + rows[:, None])
    rejected, bad = estimate_rows(45 + texture + rows[:, None] * bank)
    assert good["gain"] > .99
    assert np.corrcoef(shared[20:-20], rows[20:-20])[0,1] > .999
    assert bad["split_correlation"] < 0
    assert bad["gain"] == 0
    np.testing.assert_array_equal(rejected, np.zeros(h))


def test_packed_source_reads_absolute_phase_and_row_index_at_odd_sensor_extent():
    source = HighIsoBayerSource.__new__(HighIsoBayerSource)
    source.sensor = np.arange(7*9, dtype=np.uint16).reshape(7, 9)
    source.black = np.array([30, 31, 34, 37], dtype=np.float32)
    source.frame = (4, 3)
    source.rows = np.arange(4*4, dtype=np.float32).reshape(4, 4)
    actual, profile = source.packed_region((1, 1, 3, 3))
    np.testing.assert_array_equal(actual, [[[-10,-10,-5,-7],[-8,-8,-3,-5]],
                                           [[8,8,13,11],[10,10,15,13]]])
    np.testing.assert_array_equal(profile, [[4,5,6,7],[8,9,10,11]])


def test_fit_cache_recipe_distinguishes_raw_levels(monkeypatch):
    from hdr_finisher.denoise_high_iso_cache import recipe

    monkeypatch.delenv("HDR_FINISHER_QUAL_RAW_LEVELS", raising=False)
    normal = recipe()
    monkeypatch.setenv("HDR_FINISHER_QUAL_RAW_LEVELS", "1")
    assert recipe() != normal
    monkeypatch.delenv("HDR_FINISHER_QUAL_RAW_LEVELS")
    assert recipe() == normal
