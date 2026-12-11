from concurrent.futures import ThreadPoolExecutor
from threading import Event
from types import SimpleNamespace

import numpy as np
import pytest
from fastapi.testclient import TestClient

from hdr_finisher import app_memory, denoise_micro_grain, lens_correction, raw_import
from hdr_finisher.adjustments import apply_adjustments
from hdr_finisher.color_context import RenderColorContext
from hdr_finisher.denoise_micro_grain import MicroGrainControls
from hdr_finisher.grain_work import checkpoint, render_work
from hdr_finisher.main import _render_selected_execution
from hdr_finisher.models import AdjustmentState, DenoiseLiveControls, PreviewKind, PreviewRequest, RawImportSettings
from hdr_finisher.preview import downsample_image
from hdr_finisher.render_cache import SessionRenderCache, StaleRender
from hdr_finisher.scopes import build_scope_from_processed
from test_lens_correction import canon_settings, numpy_keys_bicubic, reference_frame


_APPLY_LENS_CORRECTION = raw_import.apply_lens_correction


@pytest.fixture
def micro_frame(tmp_path, monkeypatch, normal_cache_headroom):
    path = tmp_path / "synthetic.ARW"
    path.touch()
    image = np.linspace(-0.05, 1.6, 320 * 272 * 3, dtype=np.float32).reshape(272, 320, 3)
    frame = SimpleNamespace(
        session_id="session",
        image=image, source_path=path, raw_import_settings=RawImportSettings(),
        metadata={"raw_development": {"signed_sensor_samples": True},
                  "lens_correction": {"applied": True}, "raw_exif": {"aperture": 8.0}},
        sdr_reference_image=None, local_adjustments=[],
        render_cache=SessionRenderCache(image, None, eager_peak_candidates=False),
    )
    controls = DenoiseLiveControls(method="micro_grain")
    lane = SimpleNamespace(enabled=True, controls=controls)
    frame.denoise = lane
    built, rendered = [], []

    class Sensor:
        shape = image.shape[:2]
        gain = np.float32(1.25)
        prepared_nbytes = 320 * 272 * 2

        def __init__(self, path, settings, *, cancelled, reuse_cleanup=False):
            built.append(path)

        def clear_bayer_cache(self):
            pass

        def render(self, controls, *, cancelled, output=None, workers=None):
            assert not cancelled()
            checkpoint()
            rendered.append(controls)
            return np.multiply(image, np.float32(1 - controls.luminance / 4), out=output)

    def lens(pixels, settings, **kwargs):
        assert pixels.shape == image.shape
        assert settings.aperture == 8.0
        assert kwargs["consume_input"]
        pixels[::2, 1::2, 0] *= np.float32(1.1)
        return pixels, {}

    monkeypatch.setattr(denoise_micro_grain, "MicroGrainSource", Sensor)
    monkeypatch.setattr(denoise_micro_grain, "_recent_source", (None, None))
    monkeypatch.setattr(raw_import, "apply_lens_correction", lens)
    yield frame, controls, built, rendered
    frame.render_cache.close_micro_preview()


def test_micro_fit_uses_exact_file_backed_assembly_when_private_rgb_will_not_fit(micro_frame, monkeypatch, tmp_path):
    frame, controls, _, _ = micro_frame
    cache = frame.render_cache
    micro = MicroGrainControls.from_settings(controls)
    expected = cache.micro_preview_source(frame, micro, 256, None)[0].copy()
    cache.close_micro_preview()
    frame.render_cache = cache = SessionRenderCache(frame.image, None, eager_peak_candidates=False)
    import hdr_finisher.render_cache as render_cache
    monkeypatch.setattr(render_cache, "proof_scratch_root", lambda: tmp_path)
    reserve = denoise_micro_grain.TILE_SCRATCH_BYTES
    before = app_memory.CEILING - reserve
    monkeypatch.setattr(app_memory, "snapshot", lambda **options: {
        "totalBytes": before, "caches": {"working": {"bytes": 0}}, "pressure": "none",
    })
    lens = raw_import.apply_lens_correction
    seen = []

    def inspect(pixels, settings, **kwargs):
        assert isinstance(pixels, np.memmap)
        seen.append(pixels.filename)
        assert app_memory._reservations[(cache._ram_key, "micro-preview-assembly")][0] == reserve
        return lens(pixels, settings, **kwargs)

    monkeypatch.setattr(raw_import, "apply_lens_correction", inspect)
    actual, _ = cache.micro_preview_source(frame, micro, 256, None)
    np.testing.assert_array_equal(expected, actual)
    assert len(seen) == 1
    assert not list(tmp_path.glob("micro-lens-*"))
    assert (cache._ram_key, "micro-preview-assembly") not in app_memory._reservations


def preview(frame, controls, *, edge=256, exposure=0.0, kind=PreviewKind.HDR, current=lambda: True):
    grade = AdjustmentState()
    grade.hdr.exposure = exposure
    request = PreviewRequest(execution="strips", micro_grain_controls=controls)
    return _render_selected_execution(frame, request, kind, grade, edge, current)[0]


@pytest.fixture
def normal_cache_headroom(monkeypatch):
    """Model the admitted cache-hit scenario independently of machine load."""
    monkeypatch.setattr(app_memory, "_sample", (0., None))
    monkeypatch.setattr(app_memory, "process_tree", lambda pid: [
        {"pid": pid, "parentPid": 0, "name": "test census",
         "workingSetBytes": app_memory.STARTING, "chargedBytes": app_memory.STARTING},
    ])
    monkeypatch.setattr(app_memory, "system_pressure", lambda: "none")


def test_micro_preview_reuses_source_across_grade_and_view_changes(micro_frame):
    frame, controls, built, rendered = micro_frame
    first = preview(frame, controls)
    frame.render_cache.clear_adjusted()
    edited = preview(frame, controls, exposure=0.6)
    frame.render_cache.set_color_context(RenderColorContext(hdr_reference_white_nits=100))
    preview(frame, controls, kind=PreviewKind.SDR)
    assert not np.array_equal(first, edited)
    assert len(built) == len(rendered) == 1

    changed = controls.model_copy(update={"micro_luminance": 0.9})
    assert not np.array_equal(first, preview(frame, changed))
    preview(frame, controls, edge=288)
    assert len(built) == 1
    assert rendered == [MicroGrainControls.from_settings(c) for c in (controls, changed, controls)]


def test_histogram_matches_whole_micro_grade_across_zooms_and_lanes(micro_frame, monkeypatch):
    from hdr_finisher import main

    frame, controls, _, rendered = micro_frame
    preview(frame, controls, edge=320)
    sdr_controls = controls.model_copy(update={"micro_luminance": 0.9})
    preview(frame, sdr_controls, edge=320, kind=PreviewKind.SDR)
    frame.adjustments = AdjustmentState()
    frame.adjustments.hdr.exposure = 0.6
    frame.adjustments.sdr.linked_to_hdr = False
    frame.adjustments.sdr.exposure = -0.3
    frame.edit_revision = 7
    monkeypatch.setattr(main.store, "get", lambda _: frame)
    client = TestClient(main.app)
    for kind, lane_controls in ((PreviewKind.HDR, controls), (PreviewKind.SDR, sdr_controls), (PreviewKind.HDR, controls)):
        micro_scene, _ = frame.render_cache.micro_preview_source(
            frame, MicroGrainControls.from_settings(lane_controls), 320, None,
        )
        for edge in (320, 256, 320):
            grade = apply_adjustments(
                downsample_image(micro_scene, edge), frame.adjustments, kind,
                color_context=frame.render_cache.color_context, source_pixel_scale=edge / 320,
            )
            expected = build_scope_from_processed(grade, kind, color_context=frame.render_cache.color_context)
            response = client.post(
                f"/api/session/photo/scopes?kind={kind.value}&long_edge={edge}",
                json={"edit_revision": 7, "generation": 15, "micro_grain_controls": lane_controls.model_dump()},
            )
            assert response.status_code == 200
            payload = response.json()
            assert payload["channels"] == expected.model_dump(mode="json")["channels"]
            assert payload["micro_source_long_edge"] == edge
            assert payload["generation"] == 15
    assert len(rendered) == 2


def test_histogram_refuses_missing_or_mismatched_micro_source_without_building(micro_frame, monkeypatch):
    from hdr_finisher import main

    frame, controls, _, rendered = micro_frame
    frame.adjustments = AdjustmentState()
    frame.edit_revision = 7
    monkeypatch.setattr(main.store, "get", lambda _: frame)
    client = TestClient(main.app)
    url = "/api/session/photo/scopes?long_edge=256"
    original = client.post(url, json={"micro_grain_original": True})
    assert original.status_code == 200
    cold = client.post(url, json={})
    assert cold.status_code == 409
    assert cold.json()["detail"]["code"] == "micro_scope_source_unavailable"
    assert rendered == []

    preview(frame, controls)
    assert client.post(url, json={}).status_code == 200
    changed_controls = controls.model_copy(update={"micro_luminance": 0.9})
    wrong_controls = client.post(url, json={"micro_grain_controls": changed_controls.model_dump()})
    assert wrong_controls.status_code == 409
    assert wrong_controls.json()["detail"]["code"] == "micro_scope_source_unavailable"
    frame.metadata["raw_exif"]["aperture"] = 11.0
    assert client.get(url).status_code == 409
    assert len(rendered) == 1


@pytest.mark.parametrize("ineligible", ["edge_colour", "retouch", "dng", "non_raw"])
def test_ineligible_micro_histogram_matches_the_ordinary_preview(micro_frame, monkeypatch, ineligible):
    from hdr_finisher import main

    frame, controls, built, rendered = micro_frame
    frame.adjustments = AdjustmentState()
    frame.edit_revision = 7
    if ineligible == "edge_colour":
        frame.raw_import_settings.highlight_reconstruction.enabled = True
        frame.raw_import_settings.highlight_reconstruction.method = "edge_colour_v1"
    elif ineligible == "retouch":
        frame.repairs = [object()]
    elif ineligible == "dng":
        frame.metadata["dng_input"] = True
    else:
        frame.metadata.clear()
    monkeypatch.setattr(main.store, "get", lambda _: frame)
    client = TestClient(main.app)
    pixels = preview(frame, controls)
    expected = build_scope_from_processed(pixels, PreviewKind.HDR, color_context=frame.render_cache.color_context)
    url = "/api/session/photo/scopes?long_edge=256"
    for response in (client.get(url), client.post(url, json={"edit_revision": 7})):
        assert response.status_code == 200
        payload = response.json()
        assert payload["channels"] == expected.model_dump(mode="json")["channels"]
        assert payload["micro_source_long_edge"] is None
    assert built == rendered == []


def test_finished_micro_frame_does_not_displace_reusable_source(micro_frame, monkeypatch):
    frame, controls, _, rendered = micro_frame
    cache = frame.render_cache
    original_claim = app_memory.claim
    # The image source and its sensor preparation fit, but a second RGB
    # frame at the same size does not.
    capacity = 256 * 218 * 3 * 4 + 320 * 272 * 2

    def claim(key, share, size):
        return (key != cache._ram_key or size <= capacity) and original_claim(key, share, size)

    monkeypatch.setattr(app_memory, "claim", claim)
    first = preview(frame, controls)
    kept = cache.diagnostics()
    assert kept["micro_source_bytes"] == capacity
    assert kept["frame_bytes"] == 0
    edited = preview(frame, controls, exposure=0.25)
    assert not np.array_equal(first, edited)
    assert len(rendered) == 1


def test_generated_sdr_micro_finish_matches_whole_frame(micro_frame, monkeypatch):
    from hdr_finisher import render_cache

    frame, controls, _, _ = micro_frame
    original = render_cache.render_in_strips
    strip_counts = []

    def render(*args, **options):
        result, report = original(*args, **options, budget_bytes=1024 * 1024)
        strip_counts.append(report.plan.strip_count)
        return result, report

    monkeypatch.setattr(render_cache, "render_in_strips", render)
    source, _ = frame.render_cache.micro_preview_source(
        frame, MicroGrainControls.from_settings(controls), 256, None,
    )
    expected = apply_adjustments(source, AdjustmentState(), PreviewKind.SDR, source_pixel_scale=0.8)
    actual = preview(frame, controls, kind=PreviewKind.SDR)
    assert strip_counts[0] > 1
    np.testing.assert_array_equal(actual, expected)


def test_cached_micro_pixels_equal_previous_processing(micro_frame):
    frame, controls, built, rendered = micro_frame
    cache = frame.render_cache
    micro = MicroGrainControls.from_settings(controls)
    expected = downsample_image(denoise_micro_grain.resolve_source(frame, micro, cancelled=lambda: False), 256)
    result, _ = cache.micro_preview_source(frame, micro, 256, None)
    cached, _ = cache.micro_preview_source(frame, micro, 256, None)
    np.testing.assert_array_equal(result, expected)
    assert result is cached
    assert len(rendered) == 2
    assert cache.diagnostics()["micro_source_bytes"] == result.nbytes + 320 * 272 * 2
    cache.trim_memory(0)
    assert cache.diagnostics()["micro_source_bytes"] == 0
    preview(frame, controls)
    assert len(built) == len(rendered) == 3
    cache.replace_source(frame.image.copy(), None)
    assert cache.diagnostics()["micro_source_bytes"] == 0
    preview(frame, controls)
    assert len(built) == len(rendered) == 4
    cache.close_micro_preview()
    assert cache.diagnostics()["micro_source_bytes"] == 0


@pytest.mark.parametrize("chromatic", [False, True])
@pytest.mark.parametrize("outcome", ["success", "fallback", "cancel", "error"])
def test_reduced_micro_lens_scratch(micro_frame, monkeypatch, tmp_path, chromatic, outcome):
    from contextlib import contextmanager
    import tempfile
    from hdr_finisher.delivery_frames import DeliveryFrame

    frame, controls, _, _ = micro_frame
    frame.raw_import_settings.lens = canon_settings(chromatic_aberration=chromatic)
    micro = MicroGrainControls.from_settings(controls)
    height = frame.image.shape[0]
    strip_rows = lens_correction.COORDINATE_ROWS
    assert height % strip_rows
    calls = []
    cancelled = False
    remap = lens_correction._generate
    monkeypatch.setattr(lens_correction, "logical_cpus", lambda: 1)
    monkeypatch.setattr(raw_import, "apply_lens_correction", _APPLY_LENS_CORRECTION)

    def generate(library, handle, apply, state, top, count, coordinates):
        nonlocal cancelled
        if top >= strip_rows:
            if outcome == "fallback" and not calls:
                calls.append((top, count))
                raise lens_correction.LensStripError("test strip failure")
            if outcome == "cancel":
                cancelled = True
            if outcome == "error":
                raise ValueError("test remap error")
            calls.append((top, count))
        return remap(library, handle, apply, state, top, count, coordinates)

    monkeypatch.setattr(lens_correction, "_generate", generate)
    system_temp = tmp_path / "system"
    proof_root = tmp_path / "proof-root"
    system_temp.mkdir()
    proof_root.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(system_temp))
    monkeypatch.setenv("HDR_FINISHER_PROOF_ROOT", str(proof_root))
    refreshes = []
    monkeypatch.setattr(app_memory, "refresh_after_scratch", lambda size: refreshes.append(size) or (size, size))
    original_map = DeliveryFrame.map
    mappings = []

    @contextmanager
    def track_map(scratch, mode):
        with original_map(scratch, mode) as mapped:
            mappings.append((scratch.path, mapped._mmap))
            assert mode == "w+"
            yield mapped

    monkeypatch.setattr(DeliveryFrame, "map", track_map)
    if outcome in ("cancel", "error"):
        error = StaleRender if outcome == "cancel" else raw_import.RawImportError
        with pytest.raises(error):
            frame.render_cache.micro_preview_source(frame, micro, 256, lambda: not cancelled)
        assert refreshes == []
    else:
        source = frame.image * np.float32(1 - micro.luminance / 4)
        expected, _ = reference_frame(source, frame.raw_import_settings.lens, {})
        expected = downsample_image(expected * np.float32(1.25), 256)
        actual, _ = frame.render_cache.micro_preview_source(frame, micro, 256, None)
        assert actual.tobytes() == expected.tobytes()
        assert calls[-1] == (height - height % strip_rows, height % strip_rows)
        # A lens-corrected preview refreshes a stale census before it is cached.
        assert refreshes == [actual.nbytes]
    assert len(mappings) == 1
    for file, mapping in mappings:
        # Crash sweeps cover the desktop scratch root, not system temp.
        assert file.parent.parent == proof_root
        assert mapping.closed
        assert not file.exists()
        assert not file.parent.exists()


@pytest.mark.parametrize("change_grade", [False, True])
def test_superseding_micro_preview_joins_the_running_render(micro_frame, monkeypatch, change_grade):
    frame, controls, built, rendered = micro_frame
    original = denoise_micro_grain.MicroGrainSource.render
    started, superseded = Event(), Event()

    def slow_render(source, controls, *, cancelled, **assembly):
        started.set()
        assert superseded.wait(5)
        assert not cancelled()
        return original(source, controls, cancelled=cancelled, **assembly)

    monkeypatch.setattr(denoise_micro_grain.MicroGrainSource, "render", slow_render)

    def first():
        with render_work(lambda: not superseded.is_set()):
            return preview(frame, controls, current=lambda: not superseded.is_set())

    with ThreadPoolExecutor(max_workers=2) as workers:
        prior = workers.submit(first)
        assert started.wait(5)
        superseded.set()
        replacement = workers.submit(preview, frame, controls, exposure=0.6 if change_grade else 0.0)
        assert replacement.result(timeout=5).shape == (218, 256, 3)
        with pytest.raises(StaleRender):
            prior.result(timeout=5)
    assert len(built) == len(rendered) == 1


def test_abandoned_micro_preview_stops_without_publishing_pixels(micro_frame, monkeypatch):
    frame, controls, built, rendered = micro_frame
    started, abandoned = Event(), Event()

    def slow_render(source, controls, *, cancelled, **assembly):
        started.set()
        assert abandoned.wait(5)
        assert cancelled()
        raise InterruptedError("Micro Grain was replaced.")

    monkeypatch.setattr(denoise_micro_grain.MicroGrainSource, "render", slow_render)
    with ThreadPoolExecutor(max_workers=1) as workers:
        prior = workers.submit(preview, frame, controls, current=lambda: not abandoned.is_set())
        assert started.wait(5)
        abandoned.set()
        with pytest.raises(StaleRender):
            prior.result(timeout=5)
    assert len(built) == 1
    assert not rendered
    assert frame.render_cache.diagnostics()["micro_source_bytes"] == 320 * 272 * 2


def test_gpu_micro_source_admitted_and_reclaimed(micro_frame):
    frame, _, built, _ = micro_frame
    from hdr_finisher.denoise_micro_grain import _trim_recent_source, prepare_source

    initial = app_memory.cache_snapshot()["working"]["bytes"]
    try:
        source = prepare_source(frame)
        assert prepare_source(frame) is source
        assert len(built) == 1
        assert app_memory.cache_snapshot()["working"]["bytes"] == initial + source.prepared_nbytes

        _trim_recent_source(0)
        assert app_memory.cache_snapshot()["working"]["bytes"] == initial
        assert prepare_source(frame) is not source
        assert len(built) == 2
    finally:
        _trim_recent_source(0)


@pytest.mark.parametrize("changed", [None, "cleanup", "highlights", "file", "fingerprint"])
def test_lens_toggle_reuses_only_matching_bayer_preparation(micro_frame, changed):
    from hdr_finisher.denoise_micro_grain import _trim_recent_source, prepare_source

    frame, controls, built, _ = micro_frame
    micro = MicroGrainControls.from_settings(controls)
    off = frame.raw_import_settings
    lens = off.lens.model_copy(update={"mode": "auto"})
    frame.raw_import_settings = off.model_copy(update={"lens": lens})
    # Cold reconstruction is the old path: prepare from the RAW, render,
    # then apply the new lens settings and reduce the result.
    expected = downsample_image(denoise_micro_grain.resolve_source(frame, micro, cancelled=lambda: False), 256)

    frame.raw_import_settings = off
    frame.metadata["lens_correction"]["applied"] = False
    frame.source_fingerprint_sha256 = "original"
    initial = app_memory.cache_snapshot()["working"]["bytes"]
    try:
        prepare_source(frame)
        assert len(built) == 2
        frame.raw_import_settings = off.model_copy(update={"lens": lens}, deep=True)
        frame.metadata["lens_correction"]["applied"] = True
        if changed == "cleanup":
            cleanup = frame.raw_import_settings.pixel_cleanup
            cleanup.remove_hot_pixels = not cleanup.remove_hot_pixels
        elif changed == "highlights":
            frame.raw_import_settings.highlight_reconstruction.clipping_threshold = 0.95
        elif changed == "file":
            frame.source_path.write_bytes(b"updated file")
        elif changed == "fingerprint":
            frame.source_fingerprint_sha256 = "replacement"

        actual, _ = frame.render_cache.micro_preview_source(frame, micro, 256, None)
        assert actual.tobytes() == expected.tobytes()
        if changed is None:
            assert len(built) == 2
            assert app_memory.cache_snapshot()["working"]["bytes"] == initial + actual.nbytes + 320 * 272 * 2
        else:
            assert len(built) == 3
    finally:
        _trim_recent_source(0)


def test_parallel_measurement_reads_each_window_once():
    from hdr_finisher.denoise_adaptive import _WindowSource

    first, second, release = Event(), Event(), Event()
    reads = []
    def read(top, left, bottom, right):
        reads.append((top, left))
        if left == 0:
            first.set()
            assert release.wait(3)
        else:
            second.set()
        return np.full((bottom - top, right - left, 3), left, dtype=np.float32)

    source = _WindowSource(2, 4, read)
    with ThreadPoolExecutor(max_workers=3) as pool:
        first_read = pool.submit(lambda: source[0:2, 0:2])
        try:
            assert first.wait(3)
            duplicate = pool.submit(lambda: source[0:2, 0:2])
            other = pool.submit(lambda: source[0:2, 2:4])
            assert second.wait(3)
            np.testing.assert_array_equal(other.result(), 2)
        finally:
            release.set()
        assert duplicate.result() is first_read.result()
    assert reads == [(0, 0), (0, 2)]


@pytest.mark.parametrize("rotation,flip,scan,texture", [
    (0, False, 0, 0), (90, True, 0, 0), (180, False, 0, 0), (270, True, 0, 0),
    (0, False, 60, 0), (90, True, 60, 0), (0, False, 0, 65), (90, True, 60, -65),
])
def test_lens_corrected_micro_viewport_matches_full_grade(micro_frame, monkeypatch, rotation, flip, scan, texture):
    from hdr_finisher.adjustments import apply_adjustments
    from hdr_finisher.models import CropRectangle, ScopeRegion
    import lensfunpy

    frame, controls, _, _ = micro_frame
    rng = np.random.default_rng(158)
    pixels = rng.uniform(-0.07, 1.4, frame.image.shape).astype(np.float32)
    camera = lensfunpy.Database().find_cameras("Canon", "Canon EOS 5D Mark II")[0]
    lens = lensfunpy.Database().find_lenses(camera, maker="Canon", lens="Canon EF 24-105mm f/4L IS USM")[0]
    modifier = lensfunpy.Modifier(lens, camera.crop_factor, pixels.shape[1], pixels.shape[0])
    flags = lensfunpy.ModifyFlags.SCALE | lensfunpy.ModifyFlags.DISTORTION | lensfunpy.ModifyFlags.TCA | lensfunpy.ModifyFlags.VIGNETTING
    modifier.initialize(24, 4, 5, pixel_format=np.float32, flags=flags)

    class Sensor:
        shape = pixels.shape[:2]
        gain = np.float32(.57)
        prepared_nbytes = 0

        def __init__(self, *args, **kwargs):
            pass

        def cores(self, rect):
            left, top, right, bottom = rect
            return ((x, y, min(x + 64, self.shape[1]), min(y + 64, self.shape[0]))
                    for y in range(top // 64 * 64, bottom, 64)
                    for x in range(left // 64 * 64, right, 64))

        def render_core(self, _, rect, **kwargs):
            left, top, right, bottom = rect
            return pixels[top:bottom, left:right].copy()

    monkeypatch.setattr(denoise_micro_grain, "MicroGrainSource", Sensor)
    monkeypatch.setattr(denoise_micro_grain, "micro_background_allowed", lambda: False)
    monkeypatch.setattr(raw_import, "_lens_modifier", lambda *a, **kv: (modifier, {"vignetting": True, "profile": {"vignetting": True}}))
    grade = AdjustmentState()
    grade.hdr.exposure = .4
    grade.shared.geometry.rotation = rotation
    grade.shared.geometry.flip_horizontal = flip
    grade.shared.geometry.crop = CropRectangle(x=.13, y=.14, width=.7, height=.7)
    if texture:
        grade.hdr.detail_section_enabled = True
        grade.hdr.detail.texture_amount = texture
    if scan:
        grade.hdr.film_look_section_enabled = True
        grade.hdr.film_look.scan_sharpening = scan
    vignetted = pixels.copy()
    raw_import._apply_signed_vignetting(modifier, vignetted)
    corrected = numpy_keys_bicubic(vignetted, modifier.apply_subpixel_geometry_distortion())
    full = apply_adjustments(corrected * Sensor.gain, grade, PreviewKind.HDR)
    has_odd_origin = False
    for viewport in (ScopeRegion(x=.07, y=.13, width=.39, height=.36),
                     ScopeRegion(x=.61, y=.53, width=.38, height=.46)):
        visible, (x, y, width, height) = frame.render_cache.micro_preview_region(
            frame, MicroGrainControls.from_settings(controls), grade, PreviewKind.HDR, viewport, [], lambda: True,
        )
        assert (height, width) == full.shape[:2]
        has_odd_origin |= bool(x % 2 or y % 2)
        np.testing.assert_array_equal(visible, full[y:y + visible.shape[0], x:x + visible.shape[1]])
    if texture:
        assert has_odd_origin, "Exercise Texture on a viewport not aligned to its half grid"


def test_micro_fit_consumes_cached_tiles_and_memory_gate_blocks_background(monkeypatch):
    from hdr_finisher.denoise_micro_grain import MicroPreviewTiles

    calls = []
    published = Event()

    class Source:
        shape = (3, 8)

        def cores(self, rect):
            return (core for core in [(0, 0, 4, 3), (4, 0, 8, 3)] if core[0] < rect[2] and core[2] > rect[0])

        def render_core(self, _, core, **kwargs):
            calls.append(core)
            return np.full((3, 4, 3), core[0], dtype=np.float32)

    def claim(_, __, size):
        if size:
            published.set()
        return True

    monkeypatch.setattr(app_memory, "claim", claim)
    monkeypatch.setattr(denoise_micro_grain, "micro_background_allowed", lambda: False)
    source = Source()
    tiles = MicroPreviewTiles(source, MicroGrainControls())
    try:
        left = tiles.read(source, (0, 0, 4, 3), cancelled=lambda: False)
        assert published.wait(3)
        tiles.start_fill(source)
        assert calls == [(0, 0, 4, 3)]
        full = tiles.read(source, (0, 0, 8, 3), cancelled=lambda: False, consume=True)
        np.testing.assert_array_equal(full[:, :4], left)
        np.testing.assert_array_equal(full[:, 4:], 4)
        assert calls == [(0, 0, 4, 3), (4, 0, 8, 3)]
        assert tiles.bytes == 0
    finally:
        tiles.close()


@pytest.mark.parametrize("hdr_display", [False, True])
def test_micro_region_preview_uses_the_display_transport(micro_frame, monkeypatch, hdr_display):
    from hdr_finisher import main
    from hdr_finisher.models import ScopeRegion

    frame, controls, _, _ = micro_frame
    frame.hdr_reference_white_nits = 100
    detail = frame.image[:32, :48].copy()
    base = frame.image[:16, :24].copy()
    monkeypatch.setattr(main.store, "next_preview_token", lambda *_: 4)
    monkeypatch.setattr(main.store, "is_preview_current", lambda *_: True)
    monkeypatch.setattr(frame.render_cache, "micro_preview_region", lambda *_: (detail, (8, 7, 320, 272)))
    monkeypatch.setattr(frame.render_cache, "adjusted_frame", lambda *a, **kw: base)
    request = PreviewRequest(micro_grain_viewport=ScopeRegion(x=.1, y=.15, width=.25, height=.2),
                             hdr_display=hdr_display, micro_grain_controls=controls, generation=3)
    response = main._micro_preview_raw("photo", frame, PreviewKind.HDR, request, AdjustmentState())
    assert response.headers["x-micro-region"] == "8,7,320,272"
    assert response.headers["x-generation"] == "3"
    if hdr_display:
        import imagecodecs

        split = int(response.headers["x-micro-detail-bytes"])
        assert response.headers["x-micro-media-type"] == "image/avif"
        assert imagecodecs.avif_decode(response.body[:split]).shape[:2] == detail.shape[:2]
        assert imagecodecs.avif_decode(response.body[split:]).shape[:2] == base.shape[:2]
    else:
        assert response.body == (main.encode_processed_rgba8(detail, PreviewKind.HDR)
                                 + main.encode_processed_rgba8(base, PreviewKind.HDR))


def test_late_gpu_micro_region_does_not_retain_bayer_tiles_after_cpu_handoff(monkeypatch, normal_cache_headroom):
    from collections import OrderedDict
    from threading import RLock

    module = denoise_micro_grain
    phases = np.ones(4, dtype=np.float32)
    source = object.__new__(module.MicroGrainSource)
    # Use a sensor view with a larger row stride, as LibRaw provides.
    source.sensor = np.random.default_rng(21).integers(35, 145, (434, 454), dtype=np.uint16)[1:-1, 1:-1]
    source.sensor[150:154, 144:148] = 900
    source.profile = module.BayerProfile(
        phases * 64, phases * 1024, phases * .0001, phases * .0004,
        np.eye(4, dtype=np.float32), np.eye(4, dtype=np.float32),
        np.array(((0, 1), (1, 2))), np.eye(3), np.ones(3), np.ones(3), np.eye(3),
    )
    source.flip = 0
    source.tiles = OrderedDict()
    source.tiles_lock = RLock()
    key = ("camera-raw",)
    monkeypatch.setattr(module, "_recent_source", (key, source))
    initial = app_memory.cache_snapshot()["working"]["bytes"]
    assert app_memory.claim(module._SOURCE_RAM_KEY, "working", source.prepared_nbytes)
    rect = (106, 130, 174, 162)
    controls = MicroGrainControls(.61, .78, .7)
    with monkeypatch.context() as reference:
        reference.setattr(module.denoise_filters, "library", lambda: None)
        payload = source.gpu_region(rect, controls, retain=False)
        changed = MicroGrainControls(.4, 0, .25)
        changed_payload = source.gpu_region(rect, changed, retain=False)
    assert changed_payload != payload
    try:
        assert source.gpu_region(rect, controls, retain=True) == payload
        assert source.gpu_region(rect, changed, retain=True) == changed_payload
        cached, = source.tiles.values()
        assert source.gpu_region(rect, controls, retain=True) == payload
        assert next(iter(source.tiles.values())) is cached
        assert app_memory.cache_snapshot()["working"]["bytes"] == initial + source.prepared_nbytes + cached.nbytes

        assert module.take_recent_preparation(key) is source
        assert not source.tiles
        assert source.gpu_region(rect, controls, retain=True) == payload
        assert not source.tiles
        assert app_memory.cache_snapshot()["working"]["bytes"] == initial
    finally:
        module._trim_recent_source(0)


def test_lens_off_micro_refreshes_memory_after_native_scratch(micro_frame, monkeypatch):
    frame, controls, _, rendered = micro_frame
    frame.metadata["lens_correction"]["applied"] = False
    refreshes = []
    monkeypatch.setattr(app_memory, "refresh_after_scratch", lambda size: refreshes.append(size))

    micro = MicroGrainControls.from_settings(controls)
    image, _ = frame.render_cache.micro_preview_source(frame, micro, 256, None)
    cached, _ = frame.render_cache.micro_preview_source(frame, micro, 256, None)
    assert refreshes == [image.nbytes]
    assert cached is image
    assert len(rendered) == 1


def test_cpu_cache_evicts_derived_pixels_before_micro_sources(micro_frame, monkeypatch):
    frame, controls, built, rendered = micro_frame
    cache = frame.render_cache
    micro = MicroGrainControls.from_settings(controls)
    first, _ = cache.micro_preview_source(frame, micro, 256, None)
    # Give the cache room for both Micro sizes, but not another derived image.
    other = np.zeros((512, 512, 3), dtype=np.float32)
    with cache._lock:
        cache._remember_proxies_locked(512, other, None)
    limit = cache.diagnostics()["micro_source_bytes"] + 288 * 272 * 12
    monkeypatch.setitem(app_memory.LIMITS, "working", limit)

    second, _ = cache.micro_preview_source(frame, micro, 288, None)
    assert cache.micro_preview_source(frame, micro, 256, None)[0] is first
    assert cache.micro_preview_source(frame, micro, 288, None)[0] is second
    assert len(built) == 1
    assert len(rendered) == 2


def test_moderate_app_reclaim_keeps_the_active_micro_source_after_scopes(micro_frame):
    frame, controls, built, rendered = micro_frame
    cache = frame.render_cache
    micro = MicroGrainControls.from_settings(controls)
    cache.micro_preview_source(frame, micro, 256, None)
    visible, _ = cache.micro_preview_source(frame, micro, 288, None)
    # The histogram reads the smaller source after the larger preview is shown.
    scope = cache.scope_result(AdjustmentState(), PreviewKind.HDR, 256, "histogram", 256, 512,
                               micro_preview=(frame, controls))
    assert scope.micro_source_long_edge == 256
    with cache._lock:
        cache._remember_proxies_locked(128, np.zeros((128, 128, 3), dtype=np.float32), None)

    app_memory.reclaim_all("moderate")
    assert cache.diagnostics()["proxy_bytes"] == 0
    assert cache.diagnostics()["micro_source_bytes"] > visible.nbytes
    assert cache.micro_preview_source(frame, micro, 288, None)[0] is visible
    assert len(built) == 1
    assert len(rendered) == 2
    app_memory.reclaim_all("critical")
    assert cache.diagnostics()["micro_source_bytes"] == 0


def test_moderate_trim_keeps_the_visible_micro_region(monkeypatch, normal_cache_headroom):
    both_cached = Event()
    calls = []
    cores = [(0, 0, 4, 3), (4, 0, 8, 3)]
    claim = app_memory.claim

    class Source:
        def cores(self, rect):
            return (core for core in cores if core[0] < rect[2] and core[2] > rect[0])

        def render_core(self, _, core, **kwargs):
            calls.append(core)
            return np.full((3, 4, 3), core[0], dtype=np.float32)

    def observe_claim(key, share, size):
        admitted = claim(key, share, size)
        if key == tiles.ram_key and admitted and size == 2 * 3 * 4 * 3 * 4:
            both_cached.set()
        return admitted

    source = Source()
    tiles = denoise_micro_grain.MicroPreviewTiles(source, MicroGrainControls())
    monkeypatch.setattr(app_memory, "claim", observe_claim)
    try:
        tiles.read(source, cores[0], cancelled=lambda: False)
        visible = tiles.read(source, cores[1], cancelled=lambda: False)
        assert both_cached.wait(3)

        app_memory.reclaim_all("moderate")
        assert tiles.bytes == visible.nbytes
        np.testing.assert_array_equal(tiles.read(source, cores[1], cancelled=lambda: False), visible)
        assert calls == cores
        app_memory.reclaim_all("critical")
        assert tiles.bytes == 0
    finally:
        tiles.close()


@pytest.mark.parametrize("endpoint", ["preview", "preview-raw"])
@pytest.mark.parametrize("cached_fit", [True, False])
def test_cpu_comparison_keeps_the_visible_micro_source(micro_frame, monkeypatch, endpoint, cached_fit):
    from hdr_finisher import main

    frame, controls, _, rendered = micro_frame
    frame.session_id = "photo"
    frame.adjustments = AdjustmentState()
    frame.edit_revision = 7
    frame.hdr_reference_white_nits = 203
    frame.preview_tokens = {PreviewKind.HDR: 5, PreviewKind.SDR: 5}
    monkeypatch.setattr(main.store, "_current", frame)
    cache = frame.render_cache
    micro = MicroGrainControls.from_settings(controls)
    if cached_fit:
        cache.micro_preview_source(frame, micro, 256, None)
    visible, _ = cache.micro_preview_source(frame, micro, 288, None)

    response = TestClient(main.app).post(
        f"/api/session/photo/{endpoint}/sdr",
        json={"edit_revision": 7, "long_edge": 256, "hdr_display": False, "background_preview": True},
    )
    assert response.status_code == 200
    if endpoint == "preview-raw":
        assert response.headers["x-image-width"] == "256"
    else:
        from io import BytesIO
        from PIL import Image

        with Image.open(BytesIO(response.content)) as image:
            assert image.width == 256

    app_memory.reclaim_all("moderate")
    assert cache.micro_preview_source(frame, micro, 288, None)[0] is visible
    assert len(rendered) == 2


def test_cpu_navigation_only_uses_a_cached_micro_source(micro_frame, monkeypatch):
    from hdr_finisher import main

    frame, controls, _, rendered = micro_frame
    frame.session_id = "photo"
    frame.adjustments = AdjustmentState()
    frame.edit_revision = 7
    frame.hdr_reference_white_nits = 203
    frame.preview_tokens = {PreviewKind.HDR: 5}
    monkeypatch.setattr(main.store, "_current", frame)
    client = TestClient(main.app)
    url = "/api/session/photo/preview/hdr?purpose=navigation"
    body = {"edit_revision": 7, "long_edge": 512, "hdr_display": False}

    assert client.post(url, json=body).status_code == 409
    assert rendered == []
    source, _ = frame.render_cache.micro_preview_source(frame, MicroGrainControls.from_settings(controls), 320, None)
    frame.adjustments.hdr.exposure = 0.6
    expected_grade = apply_adjustments(
        source, frame.adjustments, PreviewKind.HDR, color_context=frame.render_cache.color_context,
    )
    expected, _ = main.encode_processed_preview_bytes(expected_grade, PreviewKind.HDR, hdr_display=False, reference_white_nits=203)
    warm = client.post(url, json=body)
    assert warm.status_code == 200
    assert warm.content == expected
    assert len(rendered) == 1
    assert frame.preview_tokens[PreviewKind.HDR] == 5


@pytest.mark.parametrize("bad_path", ["missing", "invalid", "directory", "lost_after_stat"])
def test_missing_micro_source_refuses_region_and_does_not_poison_whole_preview(
    micro_frame, monkeypatch, bad_path,
):
    frame, controls, built, rendered = micro_frame
    cache = frame.render_cache
    original_path = frame.source_path
    original_sensor = denoise_micro_grain.MicroGrainSource
    if bad_path == "missing":
        original_path.unlink()
    elif bad_path == "invalid":
        frame.source_path = None
    elif bad_path == "directory":
        frame.source_path = original_path.parent
    else:
        def failed_open(*args, **kwargs):
            raise FileNotFoundError(original_path)
        monkeypatch.setattr(denoise_micro_grain, "MicroGrainSource", failed_open)

    grade = AdjustmentState()
    viewport = SimpleNamespace(x=0.25, y=0.25, width=0.25, height=0.25)
    micro = MicroGrainControls.from_settings(controls)
    with pytest.raises(denoise_micro_grain.MicroRegionRefused, match="micro_source_unavailable"):
        cache.micro_preview_region(frame, micro, grade, PreviewKind.HDR, viewport, [], lambda: True)
    pixels, key = cache.micro_preview_source(frame, micro, 256, lambda: True)
    np.testing.assert_array_equal(pixels, downsample_image(frame.image, 256))
    assert key is None and not cache._micro_flights
    assert not built and not rendered

    frame.source_path = original_path
    original_path.touch()
    monkeypatch.setattr(denoise_micro_grain, "MicroGrainSource", original_sensor)
    recovered, key = cache.micro_preview_source(frame, micro, 256, lambda: True)
    assert key is not None and not cache._micro_flights
    assert not np.array_equal(recovered, pixels)
    assert len(rendered) == 1


def test_missing_micro_raw_gives_clean_http_refusals_and_recovers(micro_frame, monkeypatch):
    from hdr_finisher import main

    frame, controls, _, rendered = micro_frame
    frame.session_id = "photo"
    frame.adjustments = AdjustmentState()
    frame.edit_revision = 7
    frame.hdr_reference_white_nits = 203
    frame.preview_tokens = {PreviewKind.HDR: 5}
    path = frame.source_path
    frame.source_path = None
    monkeypatch.setattr(main.store, "_current", frame)
    client = TestClient(main.app)
    endpoints = {
        "/api/session/photo/preview/hdr?purpose=navigation": "micro_navigation_source_unavailable",
        "/api/session/photo/scopes?kind=hdr": "micro_scope_source_unavailable",
    }
    body = {"edit_revision": 7, "long_edge": 512, "hdr_display": False}
    for endpoint, code in endpoints.items():
        response = client.post(endpoint, json=body)
        assert response.status_code == 409
        assert response.json()["detail"]["code"] == code
    assert rendered == []

    frame.source_path = path
    frame.render_cache.micro_preview_source(frame, MicroGrainControls.from_settings(controls), 320, None)
    for endpoint in endpoints:
        assert client.post(endpoint, json=body).status_code == 200
    assert len(rendered) == 1
