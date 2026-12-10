from __future__ import annotations

import pytest

from pathlib import Path
from types import SimpleNamespace

import numpy as np
from PIL import Image

from hdr_finisher.models import DenoiseDocumentSettings, DenoiseLiveControls, EditCommand, EditDocument
from hdr_finisher.projects import open_project, save_project
from hdr_finisher.sessions import SessionStore


@pytest.mark.parametrize("signed,dng,shape,method,reason", [
    (True, False, (20, 24, 3), "opposed_color_v1", None),
    (False, False, (20, 24, 3), "opposed_color_v1", "Bayer RAW"),
    (True, True, (20, 24, 3), "opposed_color_v1", "Bayer RAW"),
    (True, False, (21, 24, 3), "opposed_color_v1", "complete Bayer cells"),
    (True, False, (20, 24, 3), "edge_colour_v1", "Edge Colour"),
])
def test_micro_grain_requires_supported_sensor_source(tmp_path, signed, dng, shape, method, reason):
    from hdr_finisher.denoise_micro_grain import unavailable_reason
    from hdr_finisher.models import RawImportSettings

    source = tmp_path / "synthetic.ARW"
    source.touch()
    frame = SimpleNamespace(image=np.zeros(shape, dtype=np.float32), source_path=source,
                            metadata={"raw_development": {"signed_sensor_samples": signed}, "dng_input": dng},
                            raw_import_settings=RawImportSettings(highlight_reconstruction={"enabled": True, "method": method}))
    actual = unavailable_reason(frame)
    if reason is None:
        assert actual is None
    else:
        assert reason in actual


@pytest.mark.parametrize("amount,color,detail", [(0.75, 0.61, 0.63), (0.5, 0.5, 0.0)])
def test_denoise_settings_are_versioned_undoable_and_project_persistent(
    tmp_path: Path, amount: float, color: float, detail: float,
) -> None:
    source = tmp_path / "denoise-source.png"
    Image.fromarray(np.full((16, 24, 3), 96, dtype=np.uint8)).save(source)
    store = SessionStore()
    payload = store.create_session(source, owns_source_path=False)
    settings = DenoiseDocumentSettings()
    settings.enabled = True
    settings.controls.amount = amount
    settings.controls.color_noise = color
    settings.controls.detail_recovery = detail
    settings.controls.method = "clean_grain"
    settings.controls.clean_splotches = amount <= .5
    settings.controls.clean_fringes = amount <= .5
    settings.controls.grain_evenness = .77
    settings.controls.color_splotches = .39
    settings.controls.splotch_size = "small"

    changed = store.apply_edit_commands(
        payload.session_id,
        [EditCommand(
            expected_revision=0,
            command_type="set_denoise_settings",
            payload={"denoise": settings.model_dump(mode="json")},
        )],
    )
    assert changed.document.denoise.schema_version == 2
    assert changed.document.denoise.enabled is True
    assert changed.document.denoise.controls.amount == amount
    assert changed.document.denoise.controls.color_noise == color
    assert changed.document.denoise.controls.detail_recovery == detail

    undone = store.apply_edit_commands(
        payload.session_id,
        [EditCommand(expected_revision=1, command_type="undo")],
    )
    assert undone.document.denoise.enabled is False

    redone = store.apply_edit_commands(
        payload.session_id,
        [EditCommand(expected_revision=2, command_type="redo")],
    )
    assert redone.document.denoise.enabled is True

    project_path = tmp_path / "denoise.hdrfinisher"
    save_project(store.get(payload.session_id), project_path)
    reopened = open_project(store, project_path)
    assert reopened.denoise.schema_version == 2
    assert reopened.denoise.enabled is True
    assert reopened.denoise.controls.amount == amount
    assert reopened.denoise.controls.color_noise == color
    assert reopened.denoise.controls.detail_recovery == detail
    assert reopened.denoise.controls == settings.controls


def test_high_iso_halo_option_survives_saved_grade(tmp_path: Path) -> None:
    from hdr_finisher.exporters import experimental_denoise_delivery_error

    source = tmp_path / "halo-source.png"
    Image.fromarray(np.full((12, 12, 3), 96, dtype=np.uint8)).save(source)
    store = SessionStore()
    payload = store.create_session(source, owns_source_path=False)
    settings = DenoiseDocumentSettings(enabled=True, controls=DenoiseLiveControls(
        method="high_iso", high_iso_stronger_halo_cleanup=True))
    changed = store.apply_edit_commands(payload.session_id, [EditCommand(
        expected_revision=0, command_type="set_denoise_settings",
        payload={"denoise": settings.model_dump(mode="json")},
    )])
    assert changed.document.denoise.controls.high_iso_stronger_halo_cleanup is True

    project = tmp_path / "stronger-halo.hdrfinisher"
    save_project(store.get(payload.session_id), project)
    reopened = open_project(store, project)
    assert reopened.denoise == settings
    # Until High ISO has a delivery path, never export an undenoised result
    # under an enabled High ISO recipe, whichever halo option was saved.
    assert experimental_denoise_delivery_error(reopened)
    settings.controls.high_iso_stronger_halo_cleanup = False
    assert experimental_denoise_delivery_error(type("Session", (), {"denoise": settings})())


def test_new_denoise_settings_use_current_product_defaults() -> None:
    from dataclasses import asdict
    from hdr_finisher.denoise_adaptive import AdaptiveControls
    from tools.denoise_eval.candidates.denoise_v2_appdefault import AppDefault

    expected = dict(amount=0.60, luminance=0.5, color_noise=0.75,
                    detail_recovery=0.5, finest_noise=0.5, fine_noise=0.5,
                    medium_noise=0.5, coarse_noise=0.5, method="clean_grain",
                    grain_evenness=1, clean_splotches=True, clean_fringes=True,
                    stronger_fringe_repair=False, stronger_mottle_removal=True, protect_color_edges=False,
                    color_splotches=1, splotch_size="small")
    expected |= dict(micro_luminance=0.5, micro_color=0.5, micro_detail=0.5)
    expected |= dict(high_iso_luminance=1.0, high_iso_color=1.0, high_iso_grain=0.15, high_iso_shadow_color=0.0,
                     high_iso_stronger_halo_cleanup=False)
    assert DenoiseLiveControls().model_dump() == expected
    from hdr_finisher.main import root
    assert 'data-default-stronger-mottle-removal="true"' in root().body.decode()
    # The low-level Standard controls are also used by Fine Grain and the
    # historical research baseline, not as the authored Clean Grain default.
    assert asdict(AdaptiveControls()) == {**expected, "method": "standard", "amount": 0.75}
    assert asdict(AppDefault().controls) == asdict(AdaptiveControls())
    settings = DenoiseDocumentSettings()
    assert not settings.enabled
    assert settings.controls.model_dump() == expected


def test_saved_project_and_preset_convert_simple_to_clean_grain(tmp_path: Path) -> None:
    import json
    from zipfile import ZipFile
    from hdr_finisher.exporters import denoise_settings_for_export
    from hdr_finisher.main import read_saved_grade
    from hdr_finisher.models import PreviewKind
    from hdr_finisher.projects import PROJECT_STATE_NAME

    source = tmp_path / "methodless.png"
    Image.fromarray(np.full((16, 24, 3), 96, dtype=np.uint8)).save(source)
    store = SessionStore()
    payload = store.create_session(source, owns_source_path=False)
    session = store.get(payload.session_id)
    assert session.denoise.controls.method == "clean_grain"
    path = tmp_path / "simple.hdrfinisher"
    save_project(session, path)
    with ZipFile(path) as archive:
        entries = {name: archive.read(name) for name in archive.namelist()}
    data = json.loads(entries[PROJECT_STATE_NAME])
    data["global_adjustments"]["hdr"]["exposure"] = 1.25
    data["denoise"] = {"enabled": True, "controls": {
        "method": "standard", "amount": 0.65, "luminance": 0.41, "color_noise": 0.21, "detail_recovery": 0.82,
    }}
    entries[PROJECT_STATE_NAME] = json.dumps(data)
    with ZipFile(path, "w") as archive:
        for name, body in entries.items():
            archive.writestr(name, body)
    original = path.read_bytes()
    reopened = open_project(store, path)
    saved = EditDocument.model_validate(data)
    assert reopened.denoise == saved.denoise
    assert reopened.adjustments.hdr.exposure == 1.25
    assert not reopened.grade_notice
    assert path.read_bytes() == original
    preset = read_saved_grade({"model": "denoise", "value": data["denoise"]})
    assert not preset["notice"]
    assert preset["value"] == saved.denoise.model_dump(mode="json")
    for lane in (PreviewKind.HDR, PreviewKind.SDR):
        assert denoise_settings_for_export(reopened, lane).controls.method == "clean_grain"
    controls = saved.denoise.controls
    assert (controls.amount, controls.luminance, controls.color_noise, controls.detail_recovery) == (0.65, 0.41, 0.21, 0.82)
    assert EditDocument.model_validate_json(saved.model_dump_json()).denoise == saved.denoise


def test_micro_grain_controls_round_trip_without_reusing_standard_values() -> None:
    from hdr_finisher.denoise_micro_grain import MicroGrainControls

    settings = DenoiseDocumentSettings(**{"enabled": True, "controls": {
        "method": "micro_grain", "micro_luminance": 0.2, "micro_color": 0.9, "micro_detail": 0.7,
    }})
    restored = DenoiseDocumentSettings.model_validate_json(settings.model_dump_json())
    assert restored == settings
    assert MicroGrainControls.from_settings(restored.controls) == MicroGrainControls(0.2, 0.9, 0.7)
    assert restored.controls.color_noise == 0.75


def test_micro_grain_retains_three_bayer_bands_and_evicts_by_bytes(monkeypatch) -> None:
    from collections import OrderedDict
    from threading import RLock

    from hdr_finisher import denoise_micro_grain as micro

    sensor = np.random.default_rng(21).integers(100, 400, (800, 280), dtype=np.uint16)
    phases = np.ones(4, dtype=np.float32)
    profile = micro.BayerProfile(phases * 64, phases * 1024, phases * .01, phases * .01,
                                 np.eye(4, dtype=np.float32), np.eye(4, dtype=np.float32),
                                 np.array(((0, 1), (1, 2))), np.eye(3), np.ones(3), np.ones(3), np.eye(3))
    source = SimpleNamespace(sensor=sensor, profile=profile, flip=0, tiles=OrderedDict(), tiles_lock=RLock(),
                             _claim_recent_source_tiles=lambda *args, **kwargs: True)
    controls = micro.MicroGrainControls(0, 0, .5)
    changed = micro.MicroGrainControls(.61, .78, .7)
    rects = [(106, row, 174, row + 32) for row in (130, 290, 450, 610)]
    get = lambda rect, settings, retain: micro.MicroGrainSource.bayer_region(source, rect, settings, retain=retain)
    bound = 3 * micro.BayerTile.retained_nbytes(252, 216)
    monkeypatch.setattr(micro, "VIEWPORT_BAYER_CACHE_BYTES", bound)
    cold = [get(rect, controls, True)[0] for rect in rects[:3]]
    for rect, cached in zip(rects[:3], cold):
        tile, outer, demosaic, _ = get(rect, changed, True)
        uncached = get(rect, changed, False)[0]
        central = micro._inset(demosaic, outer, step=2)
        assert cached is tile
        assert cached.nbytes == micro.BayerTile.retained_nbytes(252, 216)
        np.testing.assert_array_equal(tile.apply(changed, central), uncached.apply(changed, central))
    get(rects[3], changed, True)
    assert len(source.tiles) == 3
    assert next(iter(source.tiles.values())) is cold[1]


def test_a_live_edit_refuses_the_removed_wavelet_fields() -> None:
    # Strict in a running session; a saved project drops them on open instead
    # (tests/test_project_open_tolerance.py).
    with pytest.raises(ValueError):
        DenoiseDocumentSettings.model_validate({"analysis": {"preset": "photo_fine", "levels": 2}})

