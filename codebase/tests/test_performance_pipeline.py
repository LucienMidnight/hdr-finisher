from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import time

import numpy as np
import pytest

import hdr_finisher.render_cache as render_cache_module
from hdr_finisher.loader import _linear_display_p3_to_linear_srgb, _srgb_eotf_float32
from hdr_finisher.color import (
    acescg_to_linear_bt2020,
    acescg_to_linear_srgb,
    linear_bt2020_to_acescg,
    linear_srgb_to_acescg,
)
from hdr_finisher.models import AdjustmentState, PreviewKind, ScopeMode
from hdr_finisher.render_cache import SessionRenderCache, encode_rgba_proxy
from hdr_finisher.scopes import _waveform_grid, build_scope


def test_half_float_proxy_is_aligned_and_guarded_by_range() -> None:
    image = np.array([[[0.25, 0.5, 1.0], [2.0, 3.0, 4.0]]], dtype=np.float32)
    body, bytes_per_row, pixel_format = encode_rgba_proxy(image)
    packed = np.frombuffer(body, dtype="<f2").reshape(1, bytes_per_row // 2)

    assert pixel_format == "rgba16float"
    assert bytes_per_row == 256
    assert len(body) == 256
    np.testing.assert_allclose(packed[0, :8], [0.25, 0.5, 1.0, 1.0, 2.0, 3.0, 4.0, 1.0], rtol=1e-3)

    extreme = image.copy()
    extreme[0, 0, 0] = 70000.0
    _body, _stride, fallback_format = encode_rgba_proxy(extreme)
    assert fallback_format == "rgba32float"


def test_half_float_1600_by_1200_payload_is_exactly_aligned() -> None:
    image = np.zeros((1200, 1600, 3), dtype=np.float32)

    body, bytes_per_row, pixel_format = encode_rgba_proxy(image)

    assert pixel_format == "rgba16float"
    assert bytes_per_row == 1600 * 8
    assert bytes_per_row % 256 == 0
    assert len(body) == 1600 * 1200 * 8


def test_adjusted_frame_singleflight_shares_expensive_work(monkeypatch) -> None:
    source = np.full((48, 64, 3), 0.18, dtype=np.float32)
    cache = SessionRenderCache(source, None)
    adjustments = AdjustmentState()
    original = render_cache_module.apply_adjustments
    calls = 0

    def slow_apply(*args, **kwargs):
        nonlocal calls
        calls += 1
        time.sleep(0.03)
        return original(*args, **kwargs)

    monkeypatch.setattr(render_cache_module, "apply_adjustments", slow_apply)
    with ThreadPoolExecutor(max_workers=4) as pool:
        frames = list(pool.map(lambda _index: cache.adjusted_frame(adjustments, PreviewKind.HDR, 512), range(4)))

    assert calls == 1
    assert all(frame is frames[0] for frame in frames)
    assert cache.diagnostics()["singleflight_waits"] == 3


def test_cache_budget_evicts_old_frames_and_reports_managed_bytes(monkeypatch) -> None:
    source = np.full((64, 64, 3), 0.18, dtype=np.float32)
    from hdr_finisher import app_memory
    # Exercise this cache against an empty shared owner, independent of prior tests.
    monkeypatch.setattr(app_memory, '_caches', {})
    monkeypatch.setattr(app_memory, '_sample', (0, None))
    monkeypatch.setattr(app_memory, 'LIMITS', dict(app_memory.LIMITS, working=130_000))
    cache = SessionRenderCache(source, None, max_frames=12)
    for exposure in range(5):
        adjustments = AdjustmentState()
        adjustments.hdr.exposure = float(exposure)
        cache.adjusted_frame(adjustments, PreviewKind.HDR, 256)

    diagnostics = cache.diagnostics()
    assert diagnostics["evictions"] >= 1
    assert cache._retained_bytes_locked() <= app_memory.limit('working')
    assert diagnostics["managed_bytes"] >= diagnostics["source_bytes"]
    assert diagnostics["entries"] >= 1


def test_vectorized_waveform_matches_column_histogram_reference() -> None:
    rng = np.random.default_rng(7)
    values = rng.random((19, 37), dtype=np.float32)
    edges = np.linspace(0.0, 1.0, 17, dtype=np.float32)
    columns = 13
    actual = np.asarray(_waveform_grid(values, edges, columns))
    column_edges = np.linspace(0, values.shape[1], columns + 1, dtype=np.int32)
    expected = np.zeros_like(actual)
    for target_x in range(columns):
        start = int(column_edges[target_x])
        stop = max(start + 1, int(column_edges[target_x + 1]))
        expected[:, target_x] = np.histogram(values[:, start:stop].reshape(-1), bins=edges)[0]

    np.testing.assert_array_equal(actual, expected)


def test_scope_prioritizes_tiny_highlight_peak_and_normalization() -> None:
    image = np.full((32, 32, 3), 0.018, dtype=np.float32)
    image[3, 5] = np.float32(4000.0 * 0.18 / 203.0)
    scope = build_scope(image, AdjustmentState(), PreviewKind.HDR)

    assert scope.peak_value == pytest.approx(4000.0, rel=1e-4)
    assert scope.normalization_peak >= 1
    assert scope.clipped is False


def test_waveform_can_omit_unused_channels_without_changing_selected_grids() -> None:
    rng = np.random.default_rng(17)
    image = rng.random((48, 72, 3), dtype=np.float32)
    complete = build_scope(
        image,
        AdjustmentState(),
        PreviewKind.HDR,
        mode=ScopeMode.WAVEFORM,
        bins=64,
        waveform_columns=48,
    )
    rgb = build_scope(
        image,
        AdjustmentState(),
        PreviewKind.HDR,
        mode=ScopeMode.WAVEFORM,
        bins=64,
        waveform_columns=48,
        channel_names=("R", "G", "B"),
    )
    luma = build_scope(
        image,
        AdjustmentState(),
        PreviewKind.HDR,
        mode=ScopeMode.WAVEFORM,
        bins=64,
        waveform_columns=48,
        channel_names=("Y",),
    )

    assert [channel.name for channel in rgb.channels] == ["R", "G", "B"]
    assert [channel.name for channel in luma.channels] == ["Y"]
    assert [channel.grid for channel in rgb.channels] == [channel.grid for channel in complete.channels[:3]]
    assert luma.channels[0].grid == complete.channels[3].grid
    assert len(rgb.model_dump_json()) < len(complete.model_dump_json())


def test_fixed_float32_display_p3_transform_matches_reference() -> None:
    colour = pytest.importorskip("colour")
    rng = np.random.default_rng(11)
    encoded = rng.random((32, 32, 3), dtype=np.float32)
    expected = np.clip(
        colour.models.RGB_to_RGB(
            colour.models.eotf_sRGB(encoded),
            "Display P3",
            "sRGB",
            chromatic_adaptation_transform="CAT02",
        ),
        0.0,
        1.0,
    ).astype(np.float32)

    actual = _linear_display_p3_to_linear_srgb(_srgb_eotf_float32(encoded))
    np.testing.assert_allclose(actual, expected, rtol=4e-3, atol=2.5e-4)


@pytest.mark.parametrize(
    ("transform", "source_name", "target_name"),
    [
        (acescg_to_linear_srgb, "ACEScg", "sRGB"),
        (acescg_to_linear_bt2020, "ACEScg", "ITU-R BT.2020"),
        (linear_srgb_to_acescg, "sRGB", "ACEScg"),
        (linear_bt2020_to_acescg, "ITU-R BT.2020", "ACEScg"),
    ],
)
def test_cached_linear_colour_transform_is_float32_identical_to_colour_science(
    transform, source_name: str, target_name: str
) -> None:
    colour = pytest.importorskip("colour")
    image = np.random.default_rng(19).random((37, 53, 3), dtype=np.float32) * np.float32(8.0)
    expected = np.asarray(
        colour.models.RGB_to_RGB(
            image,
            colour.RGB_COLOURSPACES[source_name],
            colour.RGB_COLOURSPACES[target_name],
            chromatic_adaptation_transform="CAT02",
        ),
        dtype=np.float32,
    )

    actual = transform(image)

    np.testing.assert_array_equal(actual, expected)
