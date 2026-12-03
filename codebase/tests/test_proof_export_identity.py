"""A full-size Proof is the export, byte for byte.

Viewport-Bounded GPU Preview PRD, section 3: Proof is how a user checks the
real result before exporting, so at full size it has to *be* the export
pipeline rather than a picture of it. Section 4.5 lists the same equality among
the things that stay bit-exact when the interactive preview is allowed to
approximate.

These tests run the real encoders and are skipped where one is not installed.
The frame is larger than the 1,600 px a reduced proof may ask for, so a pass
cannot come from a reduced proof that happened to be native size. The grade
carries the four mask kinds of the reference case (linear gradient, luminance
range, path, brush), each with an exposure adjustment.
"""
from __future__ import annotations

import hashlib
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

from hdr_finisher.capabilities import probe_capabilities
from hdr_finisher.color_context import RenderColorContext
from hdr_finisher.exporters import build_export_backends
from hdr_finisher.models import (
    AdjustmentState,
    BrushStroke,
    CapabilityStatus,
    ExportSettings,
    LocalAdjustment,
    LocalGrade,
    MaskExpression,
    MaskLeaf,
    MaskPoint,
    OutputFinishingSettings,
    PathNode,
    PreviewKind,
    ProofArtifactRequest,
)
from hdr_finisher.proofing import ProofArtifactStore
from hdr_finisher.render_cache import SessionRenderCache

WIDTH = 2000
HEIGHT = 1300
FORMATS = {
    "jpeg_ultrahdr": ("ultrahdr_encoder", ".jpg"),
    "avif_gain_map": ("avif_gain_map_encoder", ".avif"),
    "jpegxl_hdr": ("jpegxl_export", ".jxl"),
}


def _source() -> np.ndarray:
    """Scene-linear ACEScg with a ramp, noise, a specular and a deep shadow."""
    generator = np.random.default_rng(20261001)
    y, x = np.mgrid[0:HEIGHT, 0:WIDTH].astype(np.float32)
    ramp = (x / WIDTH) * 2.0 + 0.02
    image = np.stack([ramp, ramp * (0.6 + 0.4 * y / HEIGHT), ramp * 0.8], axis=-1)
    image += generator.normal(0.0, 0.01, image.shape).astype(np.float32)
    image[120:170, 260:340] = 24.0
    image[800:1200, 1200:1700] *= 0.05
    return np.clip(image, 0.0, None).astype(np.float32)


def _local(name: str, leaf: MaskLeaf, exposure: float) -> LocalAdjustment:
    return LocalAdjustment(
        name=name,
        mask=MaskExpression(leaf=leaf),
        hdr_grade=LocalGrade(exposure=exposure),
        sdr_grade=LocalGrade(exposure=exposure),
    )


def _four_mask_locals() -> list[LocalAdjustment]:
    return [
        _local(
            "gradient",
            MaskLeaf(type="linear_gradient", start=MaskPoint(x=0.5, y=0.05), end=MaskPoint(x=0.5, y=0.6)),
            -0.7,
        ),
        _local(
            "luminance",
            MaskLeaf(
                type="luminance_range",
                fade_in_start_ev=0.5,
                full_start_ev=1.5,
                full_end_ev=6.0,
                fade_out_end_ev=10.0,
                mask_feather=0.01,
            ),
            -0.5,
        ),
        _local(
            "path",
            MaskLeaf(
                type="path",
                nodes=[
                    PathNode(x=0.55, y=0.55, node_type="sharp"),
                    PathNode(x=0.9, y=0.6, node_type="sharp"),
                    PathNode(x=0.85, y=0.95, node_type="sharp"),
                    PathNode(x=0.6, y=0.9, node_type="sharp"),
                ],
                feather_softness=0.5,
            ),
            1.0,
        ),
        _local(
            "brush",
            MaskLeaf(
                type="brush",
                strokes=[
                    BrushStroke(
                        points=[MaskPoint(x=0.15, y=0.7, pressure=0.8), MaskPoint(x=0.4, y=0.8), MaskPoint(x=0.3, y=0.4)],
                        radius=0.04,
                        hardness=0.5,
                    )
                ],
                mask_feather=0.01,
            ),
            0.8,
        ),
    ]


def _session(image: np.ndarray) -> SimpleNamespace:
    context = RenderColorContext(203)
    adjustments = AdjustmentState()
    adjustments.hdr.exposure = 0.4
    adjustments.sdr.exposure = 0.2
    return SimpleNamespace(
        session_id="proof-export-identity",
        image=image,
        sdr_reference_image=None,
        adjustments=adjustments,
        hdr_reference_white_nits=context.hdr_reference_white_nits,
        color_context=context,
        local_adjustments=_four_mask_locals(),
        denoise=None,
        render_cache=SessionRenderCache(image, None, color_context=context),
    )


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


@pytest.fixture(scope="module")
def backends():
    capabilities = probe_capabilities()
    return capabilities, build_export_backends(capabilities)


@pytest.mark.needs_native_helper
def test_reopened_proof_matches_successful_gpu_export_after_temporary_cpu_fallback(backends, tmp_path, monkeypatch):
    import json
    from hdr_finisher import app_memory, delivery, gpu_delivery

    capabilities, exporters = backends
    if capabilities["ultrahdr_encoder"].status != CapabilityStatus.AVAILABLE:
        pytest.skip("Ultra HDR encoder unavailable")
    monkeypatch.setattr(delivery, "PREFERENCES_PATH", tmp_path / "policy.json")
    monkeypatch.delenv(delivery.FORCE_CPU_ENV, raising=False)
    monkeypatch.delenv(gpu_delivery.STREAMED_TRIAL_ENV, raising=False)
    monkeypatch.setattr(app_memory, "unified_memory", lambda: False)
    monkeypatch.setenv(gpu_delivery.ROOT_ENV, str(tmp_path))
    heartbeat = tmp_path / "heartbeat"
    heartbeat.touch()
    attempts = []

    def reply(directory, *_):
        attempts.append(directory.name)
        if len(attempts) == 1:
            return {"error": "Grade is using the GPU budget.", "memory_refused": True}
        job = json.loads((directory / "request.json").read_text(encoding="utf-8"))
        with gpu_delivery.DeliveryMemory() as memory:
            for lane, value in (("hdr", .62), ("sdr", .42)):
                memory.attach(job["memory"][lane])[..., :3] = value
        return {}

    monkeypatch.setattr(gpu_delivery, "_wait_for_result", reply)
    backend = exporters["jpeg_ultrahdr"]
    session = _session(np.full((12, 16, 3), .18, dtype=np.float32))
    session.local_adjustments = []
    store = ProofArtifactStore()
    request = ProofArtifactRequest(adjustments=session.adjustments, full_size=True,
                                   format="jpeg_ultrahdr", quality=ExportSettings().quality)

    def export(name):
        heartbeat.touch()
        result = backend.export(session, request.to_export_settings(str(tmp_path / f"{name}.jpg")))
        assert result.accepted, result.message
        return result, _sha(Path(result.output_path))

    try:
        cpu, cpu_hash = export("cpu")
        first = store.create(session, request, backend)
        assert first.renderer == cpu.renderer == "cpu"
        assert first.sha256 == cpu_hash
        assert len(attempts) == 1
        gpu, gpu_hash = export("gpu")
        assert gpu.renderer == "gpu" and gpu_hash != cpu_hash
        assert session._delivery_cache is None, "the completed GPU pixels are no longer in memory"
        assert len(attempts) == 2
        reopened = store.create(session, request, backend)
        assert reopened.renderer == "gpu" and reopened.sha256 == gpu_hash
        assert reopened.fallback_reason is None and session._delivery_record["fallback_reason"] is None
        assert store.create(session, request, backend).artifact_id == reopened.artifact_id
        assert len(attempts) == 3, "only the obsolete Proof needed to be rebuilt"
    finally:
        store.clear()


@pytest.mark.slow
@pytest.mark.needs_native_helper
@pytest.mark.parametrize("format_name", sorted(FORMATS))
def test_full_size_proof_is_the_export_byte_for_byte(backends, tmp_path: Path, format_name: str) -> None:
    capabilities, export_backends = backends
    capability, suffix = FORMATS[format_name]
    if capabilities[capability].status != CapabilityStatus.AVAILABLE:
        pytest.skip(f"{capability} is not available: {capabilities[capability].detail}")
    backend = export_backends[format_name]
    session = _session(_source())

    hashes = []
    for run in (1, 2):
        result = backend.export(
            session,
            ExportSettings(format=format_name, output_path=str(tmp_path / f"export-{run}{suffix}"), overwrite=True),
        )
        assert result.accepted, result.message
        hashes.append(_sha(Path(result.output_path)))
    # Section 4.5: the same project and settings exported twice is one file.
    assert hashes[0] == hashes[1]

    store = ProofArtifactStore()
    try:
        # The export above ran on ExportSettings defaults; a proof request
        # defaults to a higher quality, so the shared encoding field is named.
        proof = store.create(
            session,
            ProofArtifactRequest(
                adjustments=session.adjustments,
                format=format_name,
                quality=ExportSettings().quality,
                full_size=True,
            ),
            backend,
        )
        assert proof.full_size is True
        assert (proof.width, proof.height) == (WIDTH, HEIGHT)
        assert proof.sha256 == hashes[0]

        # Estimates affect the warning, never the encoded artifact or its
        # cache identity. Compare against the current caller's estimate even
        # when the exact proof was already encoded for an earlier caller.
        cached = store.create(
            session,
            ProofArtifactRequest(
                adjustments=session.adjustments,
                format=format_name,
                quality=ExportSettings().quality,
                full_size=True,
                editing_measurements={"hdr": {"peak": 0.000001}},
            ),
            backend,
        )
        assert cached.artifact_id == proof.artifact_id
        assert cached.sha256 == hashes[0]
        assert len(cached.measurement_warnings) == 1
        assert proof.measurement_warnings == []

        reduced = store.create(
            session,
            ProofArtifactRequest(
                adjustments=session.adjustments,
                format=format_name,
                quality=ExportSettings().quality,
                long_edge=1200,
                editing_measurements={"hdr": {"peak": 0.000001}},
            ),
            backend,
        )
        assert reduced.full_size is False
        assert max(reduced.width, reduced.height) == 1200
        assert reduced.artifact_id != proof.artifact_id
        assert reduced.measurement_warnings == []
    finally:
        store.clear()


@pytest.mark.slow
@pytest.mark.needs_native_helper
@pytest.mark.parametrize("format_name", ["jpegxl_hdr", "sdr_jpegxl", "jpeg_ultrahdr"])
def test_filed_delivery_matches_in_memory_denoise_and_encoding(backends, tmp_path, format_name):
    from hdr_finisher import exporters
    from hdr_finisher.models import DenoiseDocumentSettings, PreviewKind

    capabilities, by_format = backends
    capability, suffix = FORMATS.get(format_name, ("jpegxl_export", ".jxl"))
    if capabilities[capability].status != CapabilityStatus.AVAILABLE:
        pytest.skip(capabilities[capability].detail)
    pixels = np.random.default_rng(22).uniform(.02, .55, (96, 141, 3)).astype(np.float32)
    session = _session(pixels)
    session.local_adjustments = []
    session.denoise = DenoiseDocumentSettings()
    for lane in (session.denoise.hdr, session.denoise.sdr):
        lane.enabled = True
        lane.controls.method = "clean_grain"
        lane.controls.splotch_size = "small"
    settings = ExportSettings(format=format_name, quality=87, dithering="off",
                              output_path=str(tmp_path / f"export{suffix}"))
    state = exporters._finishing_adjustments_for_export(session)
    reference = tmp_path / f"reference{suffix}"
    if format_name == "jpeg_ultrahdr":
        prepared = exporters._jpeg_denoise_source(session, state)
        hdr, sdr = (exporters._render_export_branch(session, settings, kind, state, denoise_source=prepared)
                    for kind in (PreviewKind.HDR, PreviewKind.SDR))
        exporters.write_jpeg_gainmap_renditions(reference, hdr, sdr, settings)
    elif format_name == "jpegxl_hdr":
        hdr = exporters._render_export_branch(session, settings, PreviewKind.HDR, state)
        reference.write_bytes(exporters.encode_hdr_jpegxl(hdr, settings.quality, settings.jpegxl_precision))
    else:
        sdr = exporters._render_export_branch(session, settings, PreviewKind.SDR, state)
        reference.write_bytes(exporters.encode_sdr_jpegxl(sdr, settings.quality, dithering=settings.dithering))
    response = by_format[format_name].export(session, settings)
    assert response.accepted, response.message
    assert Path(response.output_path).read_bytes() == reference.read_bytes()
    if format_name == "sdr_jpegxl":
        return
    store = ProofArtifactStore()
    try:
        proof = store.create(session, ProofArtifactRequest(
            adjustments=state, format=format_name, quality=settings.quality, full_size=True, dithering="off",
        ), by_format[format_name])
        assert proof.sha256 == _sha(reference)
    finally:
        store.clear()


def test_reduced_proof_of_a_small_frame_reports_full_size() -> None:
    """A frame no larger than the reduced edge is not downscaled, so not labelled reduced."""

    class _Backend:
        name = "fake"

        def export(self, session: object, settings: ExportSettings):
            from hdr_finisher.models import ExportResponse

            Path(settings.output_path).write_bytes(b"proof")
            return ExportResponse(accepted=True, backend="fake", message="ok", output_path=settings.output_path)

    import hdr_finisher.proofing as proofing_module

    image = np.full((12, 16, 3), 0.18, dtype=np.float32)
    session = SimpleNamespace(session_id="small", render_cache=SessionRenderCache(image, None))
    store = ProofArtifactStore()
    original_inspect = proofing_module._inspect_artifact
    original_render = proofing_module._render_export_branch
    proofing_module._inspect_artifact = lambda *_args: (3.0, "test metadata")
    proofing_module._render_export_branch = lambda *_args, **_kwargs: image
    try:
        response = store.create(
            session,
            ProofArtifactRequest(adjustments=AdjustmentState(), format="jpeg_ultrahdr", long_edge=256),
            _Backend(),
        )
    finally:
        proofing_module._inspect_artifact = original_inspect
        proofing_module._render_export_branch = original_render
        store.clear()
    assert response.full_size is True


def test_full_size_is_part_of_the_proof_request_signature() -> None:
    """A reduced proof must never be served from the cache for a full-size request."""
    context = RenderColorContext()
    reduced = ProofArtifactRequest(adjustments=AdjustmentState(), format="jpeg_ultrahdr")
    full = ProofArtifactRequest(adjustments=AdjustmentState(), format="jpeg_ultrahdr", full_size=True)
    assert ProofArtifactStore._request_signature("session", reduced, context) != ProofArtifactStore._request_signature(
        "session", full, context
    )


@pytest.mark.slow
@pytest.mark.needs_native_helper
@pytest.mark.parametrize("stock_id", ["kodak_portra_400", "fujifilm_velvia_100"])
def test_film_density_grain_proof_is_export_byte_for_byte(backends, tmp_path, stock_id):
    capabilities, export_backends = backends
    if capabilities["ultrahdr_encoder"].status != CapabilityStatus.AVAILABLE:
        pytest.skip("Ultra HDR encoder unavailable")
    backend = export_backends["jpeg_ultrahdr"]
    session = _session(_source()[:64, :96].copy())
    session.local_adjustments = []
    for branch in (session.adjustments.hdr, session.adjustments.sdr):
        look = branch.film_look
        look.film_stock = stock_id
        look.grain_amount = 65
        branch.bloom.amount = 30
        look.halation_amount = 45
        look.film_resolution = 70
        look.look_strength = 60
    settings = ExportSettings(format="jpeg_ultrahdr", output_path=str(tmp_path / "film.jpg"), overwrite=True)
    result = backend.export(session, settings)
    assert result.accepted, result.message
    store = ProofArtifactStore()
    try:
        proof = store.create(session, ProofArtifactRequest(
            adjustments=session.adjustments, format="jpeg_ultrahdr", quality=settings.quality, full_size=True,
        ), backend)
        assert proof.sha256 == _sha(Path(result.output_path))
    finally:
        store.clear()


@pytest.mark.slow
@pytest.mark.needs_native_helper
@pytest.mark.parametrize("resize", [False, True])
def test_scan_sharpening_finished_pixels_and_full_proof_match_export(backends, tmp_path, resize):
    from hdr_finisher.adjustments import (
        apply_adjustments, apply_hdr_output_highlight_compression, apply_sdr_output_highlight_compression,
    )
    from hdr_finisher.exporters import _finishing_adjustments_for_export, _render_delivery_files, _render_export_branch
    from hdr_finisher.finishing import apply_output_finishing
    from test_cpu_strips import assert_strips_match

    # 912-pixel rows split this frame at the normal delivery budget. The
    # slanted step crosses those strip edges even when the output is resized.
    width, height = 912, 720
    y, x = np.ogrid[:height, :width]
    edge = (y > 55 + x * .64).astype(np.float32)
    image = .03 + edge[..., None] * np.array([.3, .6, .4], dtype=np.float32)
    session = _session(image)
    session.local_adjustments = []
    for branch in (session.adjustments.hdr, session.adjustments.sdr):
        branch.film_look_section_enabled = True
        branch.film_look.scan_sharpening = 100
    finishing = OutputFinishingSettings(resize_mode="long_edge", long_edge=599) if resize else OutputFinishingSettings()
    format_name = "jpeg_ultrahdr"
    settings = ExportSettings(format=format_name, output_path=str(tmp_path / "scan.jpg"),
                              overwrite=True, output_finishing=finishing)
    state = _finishing_adjustments_for_export(session)
    kinds = (PreviewKind.HDR, PreviewKind.SDR)
    for kind, frame, limit in zip(kinds, _render_delivery_files(session, settings, state, tmp_path), (
            apply_hdr_output_highlight_compression, apply_sdr_output_highlight_compression)):
        whole = apply_adjustments(image, state, kind, color_context=session.color_context,
                                  include_output_highlight_compression=False)
        expected = limit(apply_output_finishing(whole, finishing, kind), state,
                         **({"color_context": session.color_context} if kind == PreviewKind.HDR else {}))
        with frame.map("r") as pixels:
            assert_strips_match(pixels, expected)
        frame.path.unlink()
        if not resize:
            # Native Proof's JPEG decoder fallback can render without a
            # staged delivery job or output path. It must still use strips.
            assert_strips_match(_render_export_branch(session, settings, kind, state), expected)
            assert settings._last_cpu_strips

    capabilities, export_backends = backends
    if capabilities["ultrahdr_encoder"].status != CapabilityStatus.AVAILABLE:
        pytest.skip("Finished pixels passed but the Ultra HDR encoder is unavailable")
    backend = export_backends[format_name]
    exported = backend.export(session, settings)
    assert exported.accepted and exported.renderer == "cpu", exported.message
    store = ProofArtifactStore()
    try:
        proof = store.create(session, ProofArtifactRequest(
            adjustments=session.adjustments, format=format_name, quality=settings.quality,
            full_size=True, output_finishing=finishing,
        ), backend)
        assert proof.full_size
        assert (proof.width, proof.height) == (expected.shape[1], expected.shape[0])
        assert proof.sha256 == _sha(Path(exported.output_path))
    finally:
        store.clear()


@pytest.mark.slow
@pytest.mark.needs_native_helper
@pytest.mark.parametrize("stock,paper", [("kodak_portra_800","kodak_2383"),
    ("fujifilm_velvia_100","default"), ("none","default")])
def test_physical_film_controls_proof_is_export(backends, tmp_path, stock, paper):
    from hdr_finisher.models import FilmLookAdjustments
    capabilities, export_backends = backends
    if capabilities["ultrahdr_encoder"].status != CapabilityStatus.AVAILABLE:
        pytest.skip("Ultra HDR encoder unavailable")
    backend = export_backends["jpeg_ultrahdr"]
    rng = np.random.default_rng(20261016)
    image = rng.uniform(.01, 3, (96,128,3)).astype(np.float32)
    session = _session(image)
    for lane in (session.adjustments.hdr, session.adjustments.sdr):
        lane.film_look = FilmLookAdjustments(film_stock=stock, print_paper=paper,
            push_pull=2, print_exposure=.5, print_contrast=50, shadow_contrast=-50,
            highlight_contrast=50, scan_sharpening=100, lab_levels=True, grain_amount=30)
    result = backend.export(session, ExportSettings(format="jpeg_ultrahdr",
        output_path=str(tmp_path/"physical.jpg"), overwrite=True))
    assert result.accepted, result.message
    store = ProofArtifactStore()
    try:
        proof = store.create(session, ProofArtifactRequest(adjustments=session.adjustments,
            format="jpeg_ultrahdr", quality=ExportSettings().quality, full_size=True), backend)
        assert (proof.width,proof.height) == (128,96)
        assert proof.sha256 == _sha(Path(result.output_path))
    finally:
        store.clear()



@pytest.mark.slow
@pytest.mark.needs_native_helper
@pytest.mark.parametrize("format_name,source_mode,export_calls,proof_calls", [
    ("avif_gain_map", "matched", 1, 1),
    ("avif_gain_map", "different_controls", 2, 2),
    ("avif_gain_map", "authored_sdr", 2, 2),
    ("jpegxl_hdr", "matched", 1, 1),
])
def test_delivery_shares_grain_only_for_matched_inputs(
    backends, tmp_path, monkeypatch, format_name, source_mode, export_calls, proof_calls,
):
    from contextlib import nullcontext

    from hdr_finisher import denoise_grain, denoise_measurement, exporters, proofing
    from hdr_finisher.models import DenoiseDocumentSettings, PreviewKind

    capabilities, backends_by_format = backends
    capability, suffix = FORMATS[format_name]
    if capabilities[capability].status != CapabilityStatus.AVAILABLE:
        pytest.skip(f"{capability} unavailable")

    rng = np.random.default_rng(20261121)
    session = _session(rng.uniform(.01, .6, (96, 128, 3)).astype(np.float32))
    session.local_adjustments = []
    session.denoise = DenoiseDocumentSettings()
    for lane in (session.denoise.hdr, session.denoise.sdr):
        lane.enabled = True
        lane.controls.method = "clean_grain"
        lane.controls.splotch_size = "small"
    session.adjustments.shared.geometry.rotation = 90
    if source_mode == "different_controls":
        session.denoise.sdr.controls.amount *= .5
    if source_mode == "authored_sdr":
        session.sdr_reference_image = session.image * .5
        session.adjustments.sdr.use_authored_base = True
        session.render_cache = SessionRenderCache(session.image, session.sdr_reference_image)

    calls = 0
    resolve_grain = denoise_grain.resolve_grain

    def count_resolution(*args, **kwargs):
        nonlocal calls
        calls += 1
        return resolve_grain(*args, **kwargs)

    monkeypatch.setattr(denoise_grain, "resolve_grain", count_resolution)
    measured_model = denoise_measurement.measured_model
    monkeypatch.setattr(denoise_measurement, "measured_model", lambda key, measure, **_: measured_model(key, measure))
    backend = backends_by_format[format_name]

    def run(name):
        nonlocal calls
        settings = ExportSettings(format=format_name, output_path=str(tmp_path / f"{name}{suffix}"))
        calls = 0
        export = backend.export(session, settings)
        assert export.accepted, export.message
        export_count = calls
        calls = 0
        store = ProofArtifactStore()
        try:
            proof = store.create(session, ProofArtifactRequest(
                adjustments=session.adjustments, format=format_name, quality=settings.quality, full_size=True,
            ), backend)
            artifact = store.artifact(proof.artifact_id)
            outputs = (_sha(Path(export.output_path)), proof.sha256,
                       _sha(artifact.hdr_authored.path), _sha(artifact.sdr_authored.path))
            proof_count = calls
            adjustments = exporters._finishing_adjustments_for_export(session)
            with exporters.share_delivery_grain(session, adjustments, spans_encoding=True):
                hdr = exporters._render_export_branch(session, settings, PreviewKind.HDR, adjustments)
                sdr = exporters._render_export_branch(session, settings, PreviewKind.SDR, adjustments)
            assert artifact.hdr_authored.path.read_bytes() == hdr.tobytes()
            assert artifact.sdr_authored.path.read_bytes() == proofing._sdr_matrix_band(sdr).tobytes()
            return outputs, (export_count, proof_count)
        finally:
            store.clear()

    shared_outputs, counts = run("shared")
    assert counts == (export_calls, proof_calls)
    monkeypatch.setattr(exporters, "share_delivery_grain", lambda *_, **__: nullcontext())
    monkeypatch.setattr(proofing, "share_delivery_grain", lambda *_, **__: nullcontext())
    separate_outputs, separate_counts = run("separate")
    assert separate_counts == ((2, 2) if format_name == "avif_gain_map" else (1, 2))
    assert shared_outputs == separate_outputs
    assert shared_outputs[0] == shared_outputs[1]


@pytest.mark.needs_native_helper
@pytest.mark.parametrize("full_size", [False, True])
def test_avif_proof_uses_one_gpu_delivery_pair(backends, monkeypatch, tmp_path, full_size):
    from hdr_finisher import gpu_delivery, proofing

    capabilities, export_backends = backends
    if capabilities[FORMATS["avif_gain_map"][0]].status != CapabilityStatus.AVAILABLE:
        pytest.skip("AVIF Gain Map encoder unavailable")
    session = _session(np.full((180, 300, 3), .18, np.float32))
    session.local_adjustments = []
    monkeypatch.setenv("HDR_FINISHER_PROOF_ROOT", str(tmp_path))
    renders = 0

    def render_pair(frame, settings, adjustments):
        nonlocal renders
        owner = frame.delivery_owner
        cache = getattr(owner, "_delivery_cache", None)
        if cache is None:
            renders += 1
            pair = {"hdr": np.full_like(frame.image, .72), "sdr": np.full_like(frame.image, .42)}
            cache = ("current-grade", pair, {"renderer": "gpu", "fallback_reason": None})
            owner._delivery_cache = cache
        frame._delivery_cache = cache
        frame._delivery_record = cache[2]
        return cache[1]

    monkeypatch.setattr(gpu_delivery, "render_pair", render_pair)
    store = ProofArtifactStore()
    try:
        proof = store.create(session, ProofArtifactRequest(adjustments=session.adjustments,
            format="avif_gain_map", long_edge=256, full_size=full_size), export_backends["avif_gain_map"])
        assert proof.full_size is full_size
        assert proof.renderer == "gpu"
        assert renders == 1
        artifact = store.artifact(proof.artifact_id)
        shape = (proof.height, proof.width, 3)
        hdr = np.full(shape, .72, np.float32)
        sdr = proofing._sdr_matrix_band(np.full(shape, .42, np.float32))
        if full_size:
            assert session._delivery_cache is None
            assert artifact.hdr_authored.path.read_bytes() == hdr.tobytes()
            assert artifact.sdr_authored.path.read_bytes() == sdr.tobytes()
        else:
            np.testing.assert_array_equal(artifact.hdr_authored, hdr)
            np.testing.assert_array_equal(artifact.sdr_authored, sdr)
    finally:
        store.clear()
