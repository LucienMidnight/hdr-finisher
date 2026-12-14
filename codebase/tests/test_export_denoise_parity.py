"""Authored denoise has to reach the export, and reach it the same way.

Denoise is authored beside the grade rather than inside it: ``LoadedSession``
holds it directly, an ``EditDocument`` one level down, and neither is an
``AdjustmentState``. The export graph grades ``session.image`` through
``apply_adjustments``, which is handed an ``AdjustmentState`` -- so the
settings were simply not reachable from where export ran, and an export
silently discarded the denoise the user had authored and was looking at.

The preview replaces its source proxy with the reconstruction and grades that,
so export denoises before grading too. Otherwise the two would differ by *where
in the graph* the noise was removed, which no resolution parity could excuse.

These are the claims:

  1. An enabled denoise changes the exported pixels at all. Without this the
     rest could pass against a no-op.
  2. What export produces is exactly the reference reconstruction -- the same
     routine, the same preset, the same controls -- rather than something
     merely similar.
  3. Tiled and whole-image reconstruction agree, so the bounded route export
     takes is not a different answer from the one the contract describes.
  4. Denoise that contributes nothing is skipped rather than run: disabled,
     zero amount, or neither channel weighted.
  5. One Denoise serves both renditions (Steve, December 5, 2026): the SDR
     export is denoised exactly when the HDR export is.
"""
from __future__ import annotations

import numpy as np

from hdr_finisher import denoise_adaptive
import pytest

from hdr_finisher.exporters import _denoised_export_source, denoise_settings_for_export
from hdr_finisher.models import (
    AdjustmentState,
    DenoiseDocumentSettings,
    EditDocument,
    PreviewKind,
)


def test_both_shapes_that_carry_denoise_are_read() -> None:
    """The two objects export can be handed, and where each keeps the settings.

    ``LoadedSession`` holds ``denoise`` directly; ``EditDocument`` holds it one
    level down. Reading only one of them is how the denoise got dropped in the
    first place, so this pins both -- and would fail loudly if either moved.
    """
    from hdr_finisher.sessions import LoadedSession

    assert "denoise" in LoadedSession.__dataclass_fields__
    assert LoadedSession.__dataclass_fields__["denoise"].type in (
        "DenoiseDocumentSettings", DenoiseDocumentSettings,
    )
    assert EditDocument.model_fields["denoise"].annotation is DenoiseDocumentSettings
    assert {"enabled", "controls"} <= set(DenoiseDocumentSettings.model_fields)

    image = _noisy(8, 8)
    settings = DenoiseDocumentSettings()
    settings.enabled = True
    settings.controls.amount = 0.8

    on_session = type("Session", (), {"image": image, "denoise": settings})()
    on_document = type(
        "Session", (), {"image": image, "document": _Document(settings)},
    )()
    assert denoise_settings_for_export(on_session, PreviewKind.HDR) is not None
    assert denoise_settings_for_export(on_document, PreviewKind.HDR) is not None


def test_deep_clean_rejects_rgb_export_and_proof_without_creating_files(tmp_path):
    from types import SimpleNamespace

    from hdr_finisher.exporters import SDRPNGExportBackend
    from hdr_finisher.models import CapabilityInfo, ExportSettings, ProofArtifactRequest
    from hdr_finisher.proofing import ProofArtifactStore

    denoise = DenoiseDocumentSettings(enabled=True, controls={"method": "high_iso"})
    session = SimpleNamespace(denoise=denoise, image=_noisy(), adjustments=AdjustmentState())
    backend = SDRPNGExportBackend(CapabilityInfo(name="sdr_png", status="available", detail=""))
    destination = tmp_path / "deep-clean.png"
    response = backend.export(session, ExportSettings(format="sdr_png", output_path=str(destination)))
    assert not response.accepted
    assert "Bayer RAW" in response.message
    assert not destination.exists()
    proof = ProofArtifactStore()
    with pytest.raises(ValueError, match="Bayer RAW"):
        proof.create(session, ProofArtifactRequest(format="avif_gain_map"), backend)
    assert not list(proof.root.iterdir())
    denoise.enabled = False
    assert denoise_settings_for_export(session, PreviewKind.HDR) is None


def _noisy(height: int = 48, width: int = 64, seed: int = 7) -> np.ndarray:
    """Scene-linear ACEScg with enough grain for denoise to have work to do."""
    generator = np.random.default_rng(seed)
    base = np.linspace(0.02, 1.4, height * width, dtype=np.float32).reshape(height, width, 1)
    base = np.repeat(base, 3, axis=2)
    noise = generator.normal(0.0, 0.05, size=(height, width, 3)).astype(np.float32)
    return np.clip(base + noise, 0.0, None).astype(np.float32)


def _session(document: EditDocument, image: np.ndarray) -> object:
    return type(
        "Session",
        (),
        {
            "session_id": "denoise-export",
            "image": image,
            "sdr_reference_image": None,
            "adjustments": AdjustmentState(),
            "local_adjustments": [],
            # A real LoadedSession holds these directly, so the fixture does too.
            "denoise": document.denoise,
        },
    )()


class _Document:
    """Only the attribute the export graph reads.

    EditDocument requires a source description and a reference white that
    have nothing to do with denoise, and coupling this to them would make it
    fail for reasons it is not about. test_the_document_really_carries_these
    keeps the stand-in honest about the real schema.
    """

    def __init__(self, denoise: DenoiseDocumentSettings) -> None:
        self.denoise = denoise


def _document(lane: str = "hdr", **overrides) -> _Document:
    document = _Document(DenoiseDocumentSettings())
    settings = document.denoise
    settings.enabled = overrides.pop("enabled", True)
    settings.controls.amount = overrides.pop("amount", 0.8)
    settings.controls.luminance = overrides.pop("luminance", 0.7)
    settings.controls.color_noise = overrides.pop("color_noise", 0.6)
    settings.controls.detail_recovery = overrides.pop("detail_recovery", 0.3)
    assert not overrides, f"unused overrides: {overrides}"
    return document


def test_enabled_denoise_changes_the_exported_source() -> None:
    """Without this the parity checks below could pass against a no-op."""
    image = _noisy()
    denoised = _denoised_export_source(_session(_document(), image), PreviewKind.HDR)

    assert denoised.shape == image.shape
    assert not np.array_equal(denoised, image), "the export source was not denoised at all"
    # It should be removing noise, not adding energy.
    assert float(np.std(denoised - image)) > 0.0
    assert float(np.std(denoised)) < float(np.std(image))


@pytest.mark.parametrize(
    ("overrides", "reason"),
    [
        ({"enabled": False}, "the lane is disabled"),
        ({"amount": 0.0}, "amount removes nothing"),
        ({"luminance": 0.0, "color_noise": 0.0}, "neither channel is weighted"),
    ],
)
def test_denoise_that_contributes_nothing_is_skipped(overrides, reason) -> None:
    """Skipped, not run to a no-op: analysis on a 42 MP frame is not free."""
    image = _noisy()
    document = _document(**overrides)
    session = _session(document, image)

    assert denoise_settings_for_export(session, PreviewKind.HDR) is None, reason
    assert _denoised_export_source(session, PreviewKind.HDR) is image, reason


def test_one_denoise_serves_both_renditions() -> None:
    image = _noisy()
    session = _session(_document(), image)

    hdr = denoise_settings_for_export(session, PreviewKind.HDR)
    assert hdr is not None and denoise_settings_for_export(session, PreviewKind.SDR) is hdr
    np.testing.assert_array_equal(_denoised_export_source(session, PreviewKind.SDR),
                                  _denoised_export_source(session, PreviewKind.HDR))
    assert not np.array_equal(_denoised_export_source(session, PreviewKind.SDR), image)
    session.denoise.enabled = False
    assert _denoised_export_source(session, PreviewKind.SDR) is image
    assert _denoised_export_source(session, PreviewKind.HDR) is image


def test_a_session_without_a_document_exports_undenoised() -> None:
    """Older sessions and test doubles carry no document; that is not an error."""
    image = _noisy()
    session = type("Session", (), {"image": image})()

    assert denoise_settings_for_export(session, PreviewKind.HDR) is None
    assert _denoised_export_source(session, PreviewKind.HDR) is image


def test_clean_grain_jpeg_strips_preserve_finished_pixels(monkeypatch):
    from hdr_finisher import exporters, gpu_delivery
    from hdr_finisher.models import ExportSettings

    monkeypatch.setattr(gpu_delivery, "render_pair", lambda *args: None)
    session = _session(_document(), _noisy())
    adjustments = AdjustmentState()
    settings = ExportSettings(format="jpeg_ultrahdr")
    prepare = exporters._jpeg_denoise_source(session, adjustments)
    for lane in (PreviewKind.HDR, PreviewKind.SDR):
        whole = exporters._render_unwatermarked_branch(session, settings, lane, adjustments)
        strips = exporters._render_unwatermarked_branch(session, settings, lane, adjustments,
                                                         denoise_source=prepare)
        np.testing.assert_array_equal(strips, whole)


@pytest.mark.parametrize("method", ["standard", "clean_grain"])
def test_authored_sdr_clean_grain_and_retired_simple_render_the_reference(monkeypatch, method):
    from hdr_finisher import exporters, gpu_delivery
    from hdr_finisher.models import ExportSettings

    monkeypatch.setattr(gpu_delivery, "render_pair", lambda *args: None)
    session = _session(_document("sdr"), _noisy())
    session.sdr_reference_image = _noisy(seed=3) * .55
    settings_payload = session.denoise.model_dump(mode="json")
    settings_payload["controls"]["method"] = method
    session.denoise = DenoiseDocumentSettings.model_validate(settings_payload)
    lane = session.denoise
    assert lane.controls.method == "clean_grain"
    kind = PreviewKind.SDR
    settings = ExportSettings(format="jpeg_ultrahdr")
    adjustments = session.adjustments
    renderer = exporters._render_unwatermarked_branch
    whole = renderer(session, settings, kind, adjustments)
    strips = renderer(session, settings, kind, adjustments,
                      denoise_source=exporters._jpeg_denoise_source(session, adjustments))
    lane.enabled = False
    plain = renderer(session, settings, kind, adjustments)
    assert not np.array_equal(whole, plain)
    np.testing.assert_array_equal(strips, whole)


def test_cpu_grade_fallback_renders_grain_even_when_full_strips_are_requested():
    from hdr_finisher.main import _render_selected_execution
    from hdr_finisher.models import PreviewRequest
    from hdr_finisher.render_cache import SessionRenderCache

    session = _session(_document("sdr"), _noisy())
    session.sdr_reference_image = _noisy(seed=5) * .55
    session.render_cache = SessionRenderCache(session.image, session.sdr_reference_image)
    kind = PreviewKind.SDR
    settings = session.denoise
    settings.controls.method = "clean_grain"
    settings.controls.clean_splotches = False
    settings.controls.clean_fringes = False
    request = PreviewRequest(execution="strips")
    denoised, _ = _render_selected_execution(session, request, kind, session.adjustments, 640, lambda: True)
    settings.enabled = False
    plain, _ = _render_selected_execution(session, request, kind, session.adjustments, 640, lambda: True)
    assert denoised.shape == plain.shape
    assert not np.array_equal(denoised, plain)


def test_the_export_branch_actually_renders_the_denoised_source() -> None:
    """The helper above is only useful if the export graph calls it.

    This goes through ``_render_export_branch``, the function the backends
    call, so it fails if the denoise is computed and then not used -- which is
    a different bug from not computing it, and the one a unit test of the
    helper alone would miss.
    """
    from hdr_finisher.exporters import _render_export_branch
    from hdr_finisher.models import ExportSettings

    image = _noisy()
    settings = ExportSettings()

    plain = _render_export_branch(
        _session(_document(enabled=False), image), settings, PreviewKind.HDR, AdjustmentState(),
    )
    denoised = _render_export_branch(
        _session(_document(), image), settings, PreviewKind.HDR, AdjustmentState(),
    )

    assert plain.shape == denoised.shape
    assert not np.array_equal(plain, denoised), (
        "the export branch rendered identical pixels with denoise on and off, "
        "so the denoised source is being computed and discarded"
    )


@pytest.mark.parametrize("prepared", [True, False], ids=["v1", "split-reference"])
def test_wavelet_only_clean_grain_export_is_exactly_the_reconstruction(monkeypatch, prepared) -> None:
    """Compare the exported source with a whole-frame wavelet, without colour repairs or Evenness."""
    from math import expm1
    from hdr_finisher import denoise_quality
    from hdr_finisher.denoise_clean_split import CHROMA, mix_prepared, wavelet

    image = _noisy(96, 128)
    document = _document()
    lane = document.denoise
    lane.controls.grain_evenness = 0
    lane.controls.clean_splotches = lane.controls.clean_fringes = False
    model = denoise_adaptive.estimate_adaptive_model(image)
    if prepared:
        fixed = denoise_adaptive.AdaptiveControls(method="clean_grain", amount=.8, luminance=.4, color_noise=.9)
        wave, _, _, _, bands = wavelet(image, model, fixed, None, band_core=np.s_[:, :])
        # The authored 80/70/60/30 edit weights the two finest bands by 1.2.
        def weight(value, rate):
            return np.float32(expm1(-rate * value) / expm1(-rate))

        fine, broad = weight(.8 * .7 / (.8 * .85) * 1.2, 8), weight(.8 * .7 / (.8 * .85), 2)
        expected = image + (bands @ np.array([fine, fine, broad, broad]))[..., None]
        expected = mix_prepared(expected, ((wave - image) @ CHROMA.T) * np.float32(1 - (1 - .8 * .6) ** 8))
    else:
        monkeypatch.setattr(denoise_quality, "PREPARED_GRAIN", False)
        controls = denoise_adaptive.AdaptiveControls(**lane.controls.model_dump())
        expected, _, _ = wavelet(image, model, controls, None)

    produced = _denoised_export_source(_session(document, image), PreviewKind.HDR)
    np.testing.assert_array_equal(produced, expected)
    assert not np.array_equal(produced, image), "the adaptive export source was not denoised at all"


def test_adaptive_is_the_only_method() -> None:
    assert DenoiseDocumentSettings().analysis.algorithm_version == denoise_adaptive.ALGORITHM_VERSION
    # The wavelet method is removed and, before 1.0, not migrated: a document
    # saved with it is refused rather than silently rendered another way.
    with pytest.raises(ValueError):
        DenoiseDocumentSettings.model_validate(
            {"analysis": {"algorithm_version": "compact-haar-residual-v1"}},
        )


@pytest.fixture(scope="module")
def pre_file_delivery_exporters():
    from pathlib import Path
    import subprocess
    import sys
    from types import ModuleType

    from hdr_finisher import exporters

    blob = "9b4c8a69:codebase/backend/hdr_finisher/exporters.py"
    try:
        source = subprocess.check_output(
            ["git", "cat-file", "blob", blob], cwd=Path(__file__).resolve().parents[2], stderr=subprocess.DEVNULL)
    except (OSError, subprocess.CalledProcessError):
        pytest.skip("The pre-file-delivery revision is unavailable")
    module = ModuleType("hdr_finisher.exporters_before_file_delivery")
    module.__package__ = exporters.__package__
    with pytest.MonkeyPatch.context() as patch:
        patch.setitem(sys.modules, module.__name__, module)
        exec(compile(source, blob, "exec"), module.__dict__)
        yield module


@pytest.mark.slow
@pytest.mark.needs_native_helper
@pytest.mark.parametrize("format_name", ["avif_gain_map", "jpeg_ultrahdr"])
@pytest.mark.parametrize("denoise", ["off", "on"])
@pytest.mark.parametrize("highlights", [False, True])
@pytest.mark.parametrize("linked", [False, True])
def test_cpu_delivery_preserves_measurements_before_file_delivery(
    monkeypatch, tmp_path, pre_file_delivery_exporters, format_name, denoise, highlights, linked,
):
    from hdr_finisher import exporters, gpu_delivery
    from hdr_finisher.models import CapabilityInfo, CapabilityStatus, ExportSettings

    monkeypatch.setattr(gpu_delivery, "render_pair", lambda *args: None)
    session = _session(_document(enabled=denoise == "on"), _noisy(130, 64) * .4)
    session.sdr_reference_image = _noisy(130, 64, seed=5) * .4
    session.adjustments.sdr.use_authored_base = True
    session.adjustments.sdr.linked_to_hdr = linked
    for lane in (session.adjustments.hdr, session.adjustments.sdr):
        lane.highlight_section_enabled = highlights
        lane.highlight_compression_mode = "peak_fit"
        lane.highlight_compression_peak_measurement = "robust"

    name, suffix = (
        ("AVIFGainMapExportBackend", ".avif") if format_name == "avif_gain_map"
        else ("JPEGUltraHDRExportBackend", ".jpg")
    )
    binary = "avifgainmaputil" if format_name == "avif_gain_map" else "ultrahdr_app"
    if exporters.resolve_binary(binary) is None:
        pytest.skip(f"{binary} is unavailable")
    capability = CapabilityInfo(name=format_name, status=CapabilityStatus.AVAILABLE, detail="")
    measurements = {"hdr": {"peak": .3, "anchor": .4}, "sdr": {"peak": .5, "anchor": .3}}

    if format_name == "jpeg_ultrahdr":
        # This is a render/handoff byte-identity check. Encode both versions
        # with the same writer so the deliberate codec change cannot hide a
        # difference in the pixels, measurements or settings they hand off.
        monkeypatch.setattr(pre_file_delivery_exporters, "write_jpeg_gainmap_renditions",
                            exporters.write_jpeg_gainmap_renditions)

    from helpers.avif_test_settings import agreement_encoding

    def export(module, label):
        path = tmp_path / f"{label}{suffix}"
        settings = ExportSettings(**agreement_encoding(format_name), output_path=str(path), editing_measurements=measurements)
        target = session
        if module is pre_file_delivery_exporters:
            # That revision kept a Denoise per rendition; hand it the shared one for both.
            from copy import copy
            from types import SimpleNamespace
            target = copy(session)
            target.denoise = SimpleNamespace(hdr=session.denoise, sdr=session.denoise)
        result = getattr(module, name)(capability).export(target, settings)
        assert result.accepted, result.message
        return settings._exact_measurements, result.measurement_warnings, path.read_bytes()

    expected = export(pre_file_delivery_exporters, "previous")
    actual = export(exporters, "current")
    assert actual[:2] == expected[:2]
    assert actual[2] == expected[2]


def _deep_clean_raw(tmp_path, image):
    from types import SimpleNamespace
    from hdr_finisher.models import RawImportSettings
    from hdr_finisher.raw_pixel_cleanup import source_stamp
    from hdr_finisher.render_cache import SessionRenderCache

    session = _session(_document(), image)
    session.denoise.controls.method = "high_iso"
    session.metadata = {"raw_development": {"signed_sensor_samples": True}}
    session.source_path = tmp_path / "fixture.arw"
    session.source_path.write_bytes(b"RAW identity for the test reconstruction")
    session.source_decode = SimpleNamespace(stat_key=source_stamp(session.source_path))
    session.raw_import_settings = RawImportSettings()
    session.render_cache = SessionRenderCache(image, None)
    return session


def test_deep_clean_cpu_applies_geometry_once_after_bayer_reconstruction(tmp_path, monkeypatch):
    from hdr_finisher import denoise_high_iso_cpu, exporters, gpu_delivery
    from hdr_finisher.finishing import apply_geometry
    from hdr_finisher.models import ExportSettings

    original = _noisy()
    cleaned = _noisy(seed=33)
    session = _deep_clean_raw(tmp_path, original)
    adjustments = session.adjustments
    geometry = adjustments.shared.geometry
    geometry.perspective_vertical = 12
    geometry.perspective_rotate = -3
    geometry.crop.x = .125
    geometry.crop.width = .625
    expected = _session(_document(enabled=False), apply_geometry(cleaned, geometry))
    assert exporters.experimental_denoise_delivery_error(session) is None

    def resolve(frame, controls):
        assert frame.image is original
        assert controls.method == "high_iso"
        return cleaned

    monkeypatch.setattr(denoise_high_iso_cpu, "resolve_source", resolve)
    monkeypatch.setattr(gpu_delivery, "render_pair", lambda *args: None)
    settings = ExportSettings(format="jpeg_ultrahdr")
    render = exporters._render_unwatermarked_branch
    with exporters.share_delivery_grain(session, adjustments):
        for lane in (PreviewKind.HDR, PreviewKind.SDR):
            np.testing.assert_array_equal(render(session, settings, lane, adjustments),
                                          render(expected, settings, lane, expected.adjustments))


def test_reduced_deep_clean_proof_limits_output_after_rotation_and_crop(tmp_path, monkeypatch):
    from hdr_finisher.models import ProofArtifactRequest
    from hdr_finisher.proofing import ProofArtifactStore
    from hdr_finisher.finishing import resolve_output_dimensions

    session = _deep_clean_raw(tmp_path, _noisy(400, 800))
    geometry = session.adjustments.shared.geometry
    geometry.rotation = 90
    geometry.crop.width = .5
    geometry.crop.height = .75
    request = ProofArtifactRequest(format="jpeg_ultrahdr", adjustments=session.adjustments, long_edge=256,
                                   output_finishing={"resize_mode": "fit", "width": 800, "height": 200})
    proof = ProofArtifactStore()

    def check_job(frame, request, backend, signature, context, full_size, storage):
        with storage:
            assert frame.image is session.image and not full_size
            assert frame.framing_source_size == (200, 600)
            return resolve_output_dimensions(*frame.framing_source_size, request.output_finishing)

    monkeypatch.setattr(proof, "_build_artifact", check_job)
    try:
        # The corrected photo fits in the requested box below Proof's 256 px limit.
        assert proof.create(session, request, None) == (67, 200)
    finally:
        proof.clear()
