from __future__ import annotations

from pathlib import Path
import hashlib
import json
import struct
from io import BytesIO

import pytest
from PIL import Image

from conftest import make_png_bytes
from fastapi.testclient import TestClient

from hdr_finisher.loader import LoaderError
from hdr_finisher.media_browser import MediaBrowserInterpretationRequired
from hdr_finisher.exporters import ExportOverwriteRequired
from hdr_finisher.main import app, store
from hdr_finisher.models import ExportResponse, HDRAnalysis, HDRClassification, MetadataPayload, SessionPayload, SourceImageDescriptor
from hdr_finisher.resource_preflight import GIB, ResourceSnapshot


client = TestClient(app)


def test_media_browser_thumbnail_reports_structured_interpretation_requirement(monkeypatch) -> None:
    from hdr_finisher import main as main_module

    def require_interpretation(_path, _size, *, embedded_only=False, cancel_event=None):
        raise MediaBrowserInterpretationRequired(
            "The embedded ICC profile does not identify supported color primaries.",
            reason="unrecognized_color_primaries",
            profile_name="Unknown Studio RGB",
        )

    monkeypatch.setattr(main_module.media_browser_store, "thumbnail", require_interpretation)

    response = client.get("/api/media-browser/thumbnail", params={"path": "/mock/ambiguous.tif", "size": 128})

    assert response.status_code == 409
    assert response.json()["detail"] == {
        "code": "interpretation_required",
        "message": "The embedded ICC profile does not identify supported color primaries.",
        "reason": "unrecognized_color_primaries",
        "profile_name": "Unknown Studio RGB",
    }


def test_capabilities_endpoint() -> None:
    response = client.get("/api/capabilities")
    assert response.status_code == 200
    assert "capabilities" in response.json()


def test_upload_creates_session(monkeypatch) -> None:
    def fake_create_session(source_path: Path, **_kwargs):
        source_path.unlink()
        return SessionPayload(
            session_id="abc123",
            source=SourceImageDescriptor(
                filename="fixture.png",
                suffix=".png",
                width=8,
                height=6,
                channels=3,
                dtype="float32",
            ),
            metadata=MetadataPayload(bit_depth="8", color_space="sRGB"),
            analysis=HDRAnalysis(
                classification=HDRClassification.SDR_ONLY,
                peak_linear=0.9,
                peak_stops_above_diffuse_white=0.0,
                badge_message="mock",
            ),
            adjustments={
                "hdr": {"exposure": 0, "highlight_section_enabled": False, "blacks": 0, "white_balance_kelvin": 6500, "tint": 0},
                "sdr": {"exposure": 0, "blacks": 0, "contrast": 0},
                "shared": {},
            },
            preview={"long_edge": 1600, "format": "png"},
            capabilities={},
        )

    monkeypatch.setattr("hdr_finisher.main.store.create_session", fake_create_session)
    response = client.post("/api/session", files={"file": ("fixture.png", b"stub", "image/png")})
    assert response.status_code == 200
    assert response.json()["session"]["session_id"] == "abc123"


def test_upload_decode_failure_returns_json_detail(monkeypatch) -> None:
    observed: dict[str, Path] = {}

    def fail_create_session(source_path: Path, **_kwargs):
        observed["source_path"] = source_path
        raise LoaderError("Could not decode TIFF input: invalid floating-point predictor")

    monkeypatch.setattr("hdr_finisher.main.store.create_session", fail_create_session)
    response = client.post("/api/session", files={"file": ("fixture.tif", b"stub", "image/tiff")})

    assert response.status_code == 400
    assert response.json() == {"detail": "Could not decode TIFF input: invalid floating-point predictor"}
    assert not observed["source_path"].exists()


def test_upload_decoding_does_not_block_backend_health(monkeypatch) -> None:
    import asyncio
    from threading import Event

    import httpx

    async def check():
        loop = asyncio.get_running_loop()
        entered = asyncio.Event()
        release = Event()

        def decode(source_path, **_kwargs):
            assert source_path.read_bytes() == b"stub"
            loop.call_soon_threadsafe(entered.set)
            assert release.wait(2), "Upload decoding blocked the health request"
            raise LoaderError("Test decode failure")

        monkeypatch.setattr(store, "create_session", decode)
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as connection:
            upload = asyncio.create_task(connection.post("/api/session", files={"file": ("fixture.png", b"stub")}))
            try:
                await asyncio.wait_for(entered.wait(), timeout=2)
                health = await connection.get("/health")
                assert health.status_code == 200
            finally:
                release.set()
            assert (await upload).status_code == 400

    asyncio.run(check())


def test_perspective_draft_proxy_is_bounded_and_does_not_commit_geometry() -> None:
    upload = client.post("/api/session", files={"file": ("draft.png", make_png_bytes(), "image/png")})
    assert upload.status_code == 200
    session_id = upload.json()["session"]["session_id"]
    adjustments = upload.json()["session"]["adjustments"]
    geometry = adjustments["shared"]["geometry"]
    geometry.update(rotation=90, flip_horizontal=True, straighten_angle=3,
                    perspective_horizontal=20, perspective_vertical=-8, perspective_rotate=2,
                    crop={"x": .1, "y": .05, "width": .8, "height": .85})
    saved = client.post(f"/api/session/{session_id}/edit-commands", json={"commands": [{
        "expected_revision": 0, "command_type": "set_global_adjustments",
        "payload": {"adjustments": adjustments},
    }]})
    assert saved.status_code == 200
    session = store.get(session_id)
    committed = session.adjustments.model_dump(mode="json")
    revision = session.edit_revision
    neutral = dict(committed["shared"]["geometry"])
    neutral.update(perspective_horizontal=0, perspective_vertical=0, perspective_rotate=0,
                   straighten_angle=0, crop={"x": 0, "y": 0, "width": 1, "height": 1})
    signature = json.dumps(neutral, separators=(",", ":"))
    params = {"long_edge": 512, "edit_revision": revision, "geometry_signature": signature}
    # A draft-only request does not loosen the committed proxy's signature check.
    for route in ("proxy", "proxy-stream"):
        assert client.get(f"/api/session/{session_id}/{route}/hdr", params=params).status_code == 409
    params["perspective_draft_base"] = True
    proxy = client.get(f"/api/session/{session_id}/proxy/hdr", params=params)
    streamed = client.get(f"/api/session/{session_id}/proxy-stream/hdr", params=params)
    assert proxy.status_code == streamed.status_code == 200
    assert (int(proxy.headers["x-image-width"]), int(proxy.headers["x-image-height"])) == (12, 16)
    assert proxy.content == streamed.content
    assert proxy.headers["x-geometry-signature"] == signature
    assert int(proxy.headers["x-edit-revision"]) == revision
    for route in ("proxy", "proxy-stream"):
        assert client.get(f"/api/session/{session_id}/{route}/hdr", params={**params, "long_edge": 2048}).status_code == 422
        assert client.get(f"/api/session/{session_id}/{route}/hdr", params={**params, "geometry_signature": "{}"}).status_code == 409
        assert client.get(f"/api/session/{session_id}/{route}/hdr", params={**params, "edit_revision": revision - 1}).status_code == 409
    assert session.edit_revision == revision
    assert session.adjustments.model_dump(mode="json") == committed


@pytest.mark.needs_native_helper  # avifenc
def test_real_png_upload_preview_and_scopes() -> None:
    upload = client.post("/api/session", files={"file": ("fixture.png", make_png_bytes(), "image/png")})
    assert upload.status_code == 200
    upload_payload = upload.json()
    assert upload_payload["session"]["source"]["filename"] == "fixture.png"
    session_id = upload_payload["session"]["session_id"]

    preview = client.post(
        f"/api/session/{session_id}/preview/hdr",
        json={
            "adjustments": {
                "hdr": {"exposure": 0, "highlight_section_enabled": False, "blacks": 0, "white_balance_kelvin": 6500, "tint": 0},
                "sdr": {"exposure": 0, "blacks": 0, "contrast": 0},
                "shared": {},
            }
        },
    )
    assert preview.status_code == 200
    assert preview.headers["content-type"] in {"image/png", "image/avif"}

    scopes = client.get(f"/api/session/{session_id}/scopes?kind=hdr")
    assert scopes.status_code == 200
    payload = scopes.json()
    assert payload["preview_kind"] == "hdr"
    assert len(payload["channels"]) == 4
    assert payload["scope_type"] == "reference_nits_histogram"
    assert payload["x_axis"] == "reference_nits_log10"
    assert len(payload["stats"]) >= 3
    assert payload["bin_edges"][-1] == pytest.approx(4000.0, rel=1e-5)

    scopes_1k = client.get(f"/api/session/{session_id}/scopes?kind=hdr&max_nits=1000")
    assert scopes_1k.status_code == 200
    assert scopes_1k.json()["bin_edges"][-1] == pytest.approx(1000.0, rel=1e-5)
    assert all(guide["value"] <= 1000.0 for guide in scopes_1k.json()["guides"])

    scopes_10k = client.get(f"/api/session/{session_id}/scopes?kind=hdr&max_nits=10000")
    assert scopes_10k.status_code == 200
    assert scopes_10k.json()["bin_edges"][-1] == pytest.approx(10000.0, rel=1e-5)
    assert any(guide["value"] == 10000.0 for guide in scopes_10k.json()["guides"])

    unsupported_zoom = client.get(f"/api/session/{session_id}/scopes?kind=hdr&max_nits=6000")
    assert unsupported_zoom.status_code == 422

    waveform = client.get(f"/api/session/{session_id}/scopes?kind=hdr&mode=waveform")
    assert waveform.status_code == 200
    waveform_payload = waveform.json()
    assert waveform_payload["scope_type"] == "reference_nits_waveform"
    assert len(waveform_payload["channels"][0]["grid"]) == 256

    proxy = client.get(f"/api/session/{session_id}/proxy/hdr?long_edge=512")
    assert proxy.status_code == 200
    assert proxy.headers["content-type"] == "application/octet-stream"
    assert int(proxy.headers["x-image-width"]) <= 512
    assert int(proxy.headers["x-bytes-per-row"]) % 256 == 0

    preview_preflight = client.get(
        f"/api/session/{session_id}/preview-preflight",
        params={"max_dimension": 4096},
    )
    assert preview_preflight.status_code == 200
    assert preview_preflight.json()["allowed"] is True
    assert preview_preflight.json()["width"] <= 4096
    assert preview_preflight.json()["height"] <= 4096

    half_proxy = client.get(f"/api/session/{session_id}/proxy/hdr?long_edge=512&format=rgba16f")
    assert half_proxy.headers["x-pixel-format"] == "rgba16float"
    assert len(half_proxy.content) <= len(proxy.content)

    geometry_signature = json.dumps(upload_payload["session"]["adjustments"]["shared"]["geometry"], separators=(",", ":"))
    signed_proxy = client.get(
        f"/api/session/{session_id}/proxy/hdr",
        params={"long_edge": 512, "geometry_signature": geometry_signature},
    )
    assert signed_proxy.status_code == 200
    assert signed_proxy.headers["x-geometry-signature"] == geometry_signature
    stale_proxy = client.get(
        f"/api/session/{session_id}/proxy/hdr",
        params={"long_edge": 512, "geometry_signature": '{"rotation":90}'},
    )
    assert stale_proxy.status_code == 409
    assert stale_proxy.json()["detail"] == "Stale geometry proxy request dropped."

    streamed_proxy = client.get(
        f"/api/session/{session_id}/proxy-stream/hdr",
        params={"long_edge": 512, "format": "rgba16f"},
    )
    assert streamed_proxy.status_code == 200
    assert streamed_proxy.headers["content-type"] == "application/octet-stream"
    assert streamed_proxy.headers["x-pixel-format"] == "rgba16float"
    assert streamed_proxy.headers["x-bytes-per-row"] == half_proxy.headers["x-bytes-per-row"]
    assert int(streamed_proxy.headers["x-rows-per-chunk"]) >= 1
    assert streamed_proxy.content == half_proxy.content
    stale_stream = client.get(
        f"/api/session/{session_id}/proxy-stream/hdr",
        params={"long_edge": 512, "geometry_signature": '{"rotation":90}'},
    )
    assert stale_stream.status_code == 409

    draft_adjustments = json.loads(json.dumps(upload_payload["session"]["adjustments"]))
    draft_adjustments["shared"]["geometry"]["rotation"] = 90
    transient_preview = client.post(
        f"/api/session/{session_id}/preview/hdr",
        json={
            "adjustments": draft_adjustments,
            "transient_adjustments": True,
            "edit_revision": store.get(session_id).edit_revision,
            "long_edge": 512,
            "hdr_display": False,
        },
    )
    assert transient_preview.status_code == 200
    assert Image.open(BytesIO(transient_preview.content)).size == (12, 16)
    assert store.get(session_id).adjustments.shared.geometry.rotation == 0

    raw = client.post(
        f"/api/session/{session_id}/preview-raw/sdr",
        json={"adjustments": upload_payload["session"]["adjustments"], "long_edge": 512, "generation": 7},
    )
    assert raw.status_code == 200
    assert raw.headers["x-generation"] == "7"
    assert raw.headers["x-preview-lane"] == "sdr"
    assert len(raw.content) == int(raw.headers["x-image-width"]) * int(raw.headers["x-image-height"]) * 4

    interactive_scope = client.post(
        f"/api/session/{session_id}/scopes?kind=hdr&mode=waveform&bins=128&columns=256&long_edge=768",
        json={
            "adjustments": upload_payload["session"]["adjustments"],
            "generation": 9,
            "tier": "interactive",
            "long_edge": 768,
        },
    )
    assert interactive_scope.status_code == 200
    assert interactive_scope.json()["tier"] == "interactive"
    assert interactive_scope.json()["generation"] == 9
    assert interactive_scope.json()["normalization_peak"] >= 1

    diagnostics = client.get(f"/api/session/{session_id}/diagnostics")
    assert diagnostics.status_code == 200
    assert diagnostics.json()["render_cache"]["managed_bytes"] > 0


def test_source_mip_levels_persist_across_sessions() -> None:
    from hdr_finisher.render_cache import default_source_mip_store

    buffer = BytesIO()
    Image.new("RGB", (400, 300), color=(120, 90, 61)).save(buffer, format="PNG")
    payload = buffer.getvalue()

    first = client.post("/api/session", files={"file": ("mip-source.png", payload, "image/png")})
    assert first.status_code == 200
    first_id = first.json()["session"]["session_id"]

    source_store = default_source_mip_store()
    assert source_store is not None
    builds_before = source_store.diagnostics()["cold_builds"]

    cold = client.get(f"/api/session/{first_id}/proxy/hdr?long_edge=256")
    assert cold.status_code == 200
    assert cold.headers["x-source-level-state"] == "built"
    warm = client.get(f"/api/session/{first_id}/proxy/hdr?long_edge=256")
    assert warm.status_code == 200
    assert warm.headers["x-source-level-state"] == "memory"
    assert warm.content == cold.content
    progress = client.get(f"/api/session/{first_id}/source-mip-progress")
    assert progress.status_code == 200
    assert progress.json() == {"active_builds": []}
    assert source_store.diagnostics()["cold_builds"] == builds_before + 1

    # The file carries an authored SDR rendition. Only switching to its
    # proxy should build that separate level.
    sdr = client.get(f"/api/session/{first_id}/proxy/sdr?long_edge=256")
    assert sdr.status_code == 200
    assert sdr.headers["x-working-space"] == "linear-srgb"
    assert sdr.headers["x-source-level-state"] == "built"
    assert source_store.diagnostics()["cold_builds"] == builds_before + 2

    source_store.clear_memory()

    second = client.post("/api/session", files={"file": ("mip-source.png", payload, "image/png")})
    assert second.status_code == 200
    second_id = second.json()["session"]["session_id"]
    restarted = client.get(f"/api/session/{second_id}/proxy/hdr?long_edge=256")
    assert restarted.status_code == 200
    assert restarted.headers["x-source-level-state"] == "disk"
    assert restarted.content == cold.content
    restarted_sdr = client.get(f"/api/session/{second_id}/proxy/sdr?long_edge=256")
    assert restarted_sdr.status_code == 200
    assert restarted_sdr.headers["x-source-level-state"] == "disk"
    assert restarted_sdr.content == sdr.content
    assert source_store.diagnostics()["cold_builds"] == builds_before + 2


def test_materialized_sdr_match_uses_the_ordinary_acescg_webgpu_source() -> None:
    upload = client.post(
        "/api/session",
        files={"file": ("matched-proxy.png", make_png_bytes(), "image/png")},
    )
    assert upload.status_code == 200
    session_id = upload.json()["session"]["session_id"]
    session = store.get(session_id)

    matched = store.apply_sdr_match_action(
        session_id,
        expected_revision=session.edit_revision,
        authored_sdr_override_consent=True,
    )
    proxy = client.get(
        f"/api/session/{session_id}/proxy/sdr",
        params={"long_edge": 512, "edit_revision": matched.revision},
    )

    assert proxy.status_code == 200
    assert matched.document.sdr_match.materialized_status in {"matched", "needs_review"}
    assert proxy.headers["x-working-space"] == "acescg"


def test_interactive_scopes_use_uncommitted_local_adjustments() -> None:
    upload = client.post("/api/session", files={"file": ("scope-local.png", make_png_bytes(), "image/png")})
    assert upload.status_code == 200
    session = upload.json()["session"]
    session_id = session["session_id"]
    local = {
        "id": "scope-draft",
        "name": "Scope draft",
        "mask": {
            "operator": "leaf",
            "leaf": {
                "type": "brush",
                "strokes": [{
                    "points": [{"x": 0.5, "y": 0.5}],
                    "radius": 1.0,
                    "hardness": 1.0,
                    "flow": 1.0,
                    "opacity": 1.0,
                }],
            },
        },
        "hdr_grade": {"exposure": 2.0},
    }
    endpoint = f"/api/session/{session_id}/scopes?kind=hdr&mode=histogram&long_edge=256"
    baseline = client.post(endpoint, json={
        "adjustments": session["adjustments"],
        "edit_revision": 0,
        "tier": "interactive",
        "local_adjustments": [],
    })
    draft = client.post(endpoint, json={
        "adjustments": session["adjustments"],
        "edit_revision": 0,
        "tier": "interactive",
        "local_adjustments": [local],
    })

    assert baseline.status_code == 200
    assert draft.status_code == 200
    assert draft.json()["channels"] != baseline.json()["channels"]
    assert client.get(f"/api/session/{session_id}/edit-state").json()["document"]["local_adjustments"] == []


def test_local_mask_draft_matches_the_same_mask_after_commit() -> None:
    upload = client.post("/api/session", files={"file": ("mask.png", make_png_bytes(), "image/png")})
    assert upload.status_code == 200
    session_id = upload.json()["session"]["session_id"]
    mask = {
        "operator": "leaf",
        "leaf": {
            "type": "brush",
            "strokes": [{
                "points": [{"x": 0.25, "y": 0.5}, {"x": 0.75, "y": 0.5}],
                "radius": 0.08,
                "hardness": 0.7,
                "flow": 1.0,
                "opacity": 1.0,
            }],
        },
    }
    local = {"id": "draft-mask", "name": "Draft mask", "mask": mask}
    created = client.post(
        f"/api/session/{session_id}/edit-commands",
        json={"commands": [{
            "expected_revision": 0,
            "command_type": "create_local",
            "payload": {"local": local},
        }]},
    )
    assert created.status_code == 200
    committed_local = created.json()["document"]["local_adjustments"][0]
    committed_geometry = created.json()["document"]["global_adjustments"]["shared"]["geometry"]
    geometry_signature = json.dumps(committed_geometry, separators=(",", ":"))
    signed_mask = client.get(
        f"/api/session/{session_id}/local-mask/{committed_local['id']}",
        params={
            "long_edge": 256,
            "edit_revision": created.json()["revision"],
            "geometry_signature": geometry_signature,
            "spatial_only": True,
        },
    )
    assert signed_mask.status_code == 200
    assert signed_mask.headers["x-geometry-signature"] == geometry_signature
    stale_geometry = json.loads(geometry_signature)
    stale_geometry["crop"] = {"x": 0.1, "y": 0.0, "width": 0.9, "height": 1.0}
    stale_mask = client.get(
        f"/api/session/{session_id}/local-mask/{committed_local['id']}",
        params={
            "long_edge": 256,
            "edit_revision": created.json()["revision"],
            "geometry_signature": json.dumps(stale_geometry, separators=(",", ":")),
            "spatial_only": True,
        },
    )
    assert stale_mask.status_code == 409
    assert stale_mask.json()["detail"] == "Stale local mask geometry request dropped."
    draft_mask = committed_local["mask"]
    draft_mask["leaf"]["mask_shift_edge"] = 0.02
    draft_mask["leaf"]["mask_feather"] = 0.05
    draft_mask["leaf"]["mask_opacity"] = 0.63

    draft = client.post(
        f"/api/session/{session_id}/local-mask/draft-mask/preview",
        json={"mask": draft_mask, "edit_revision": 1, "long_edge": 256},
    )
    assert draft.status_code == 200
    assert draft.headers["x-mask-preview"] == "draft"
    unchanged = client.get(f"/api/session/{session_id}/edit-state")
    assert unchanged.json()["revision"] == 1
    assert unchanged.json()["document"]["local_adjustments"][0]["mask"]["leaf"]["mask_feather"] == 0

    committed_local["mask"] = draft_mask
    updated = client.post(
        f"/api/session/{session_id}/edit-commands",
        json={"commands": [{
            "expected_revision": 1,
            "command_type": "update_local",
            "target_id": "draft-mask",
            "payload": {"local": committed_local},
        }]},
    )
    assert updated.status_code == 200
    settled = client.get(
        f"/api/session/{session_id}/local-mask/draft-mask?long_edge=256&edit_revision=2"
    )
    assert settled.status_code == 200
    assert draft.headers["x-image-width"] == settled.headers["x-image-width"]
    assert draft.headers["x-image-height"] == settled.headers["x-image-height"]
    assert draft.content == settled.content



def test_uncommitted_path_draft_matches_its_spatial_mask_and_checks_geometry() -> None:
    """The GPU rasterizes a leaf the backend has not acknowledged through the
    draft endpoint. It must equal the spatial mask that leaf gets once
    committed, and must refuse a stale geometry the way the GET endpoint does."""
    upload = client.post("/api/session", files={"file": ("path.png", make_png_bytes(), "image/png")})
    assert upload.status_code == 200
    session_id = upload.json()["session"]["session_id"]
    sharp = lambda x, y: {"x": x, "y": y, "node_type": "sharp"}  # noqa: E731
    mask = {
        "operator": "leaf",
        "leaf": {
            "type": "path",
            "nodes": [sharp(0.3, 0.3), sharp(0.7, 0.3), sharp(0.65, 0.7), sharp(0.35, 0.7)],
            "feather": 0.05,
            "feather_softness": 1.0,
            "mask_opacity": 0.6,
        },
    }
    created = client.post(
        f"/api/session/{session_id}/edit-commands",
        json={"commands": [{
            "expected_revision": 0,
            "command_type": "create_local",
            "payload": {"local": {"id": "path-mask", "name": "Path", "mask": mask}},
        }]},
    )
    assert created.status_code == 200
    revision = created.json()["revision"]
    geometry = created.json()["document"]["global_adjustments"]["shared"]["geometry"]
    geometry_signature = json.dumps(geometry, separators=(",", ":"))

    # A wider Feather that is still only on the client.
    widened = json.loads(json.dumps(mask))
    widened["leaf"]["feather"] = 0.12
    widened["leaf"]["mask_opacity"] = 1.0
    draft = client.post(
        f"/api/session/{session_id}/local-mask/path-mask/preview",
        json={"mask": widened, "edit_revision": revision, "long_edge": 256, "geometry_signature": geometry_signature},
    )
    assert draft.status_code == 200
    assert draft.headers["x-geometry-signature"] == geometry_signature
    committed_before = client.get(
        f"/api/session/{session_id}/local-mask/path-mask",
        params={"long_edge": 256, "edit_revision": revision, "spatial_only": True},
    )
    assert committed_before.status_code == 200
    assert draft.content != committed_before.content

    stale_geometry = dict(geometry, crop={"x": 0.1, "y": 0.0, "width": 0.9, "height": 1.0})
    stale = client.post(
        f"/api/session/{session_id}/local-mask/path-mask/preview",
        json={
            "mask": widened,
            "edit_revision": revision,
            "long_edge": 256,
            "geometry_signature": json.dumps(stale_geometry, separators=(",", ":")),
        },
    )
    assert stale.status_code == 409

    committed_local = created.json()["document"]["local_adjustments"][0]
    committed_local["mask"]["leaf"]["feather"] = 0.12
    updated = client.post(
        f"/api/session/{session_id}/edit-commands",
        json={"commands": [{
            "expected_revision": revision,
            "command_type": "update_local",
            "target_id": "path-mask",
            "payload": {"local": committed_local},
        }]},
    )
    assert updated.status_code == 200
    settled = client.get(
        f"/api/session/{session_id}/local-mask/path-mask",
        params={"long_edge": 256, "edit_revision": updated.json()["revision"], "spatial_only": True},
    )
    assert settled.status_code == 200
    assert draft.content == settled.content

def test_local_mask_graph_leaves_are_addressable_as_retained_spatial_masks() -> None:
    upload = client.post("/api/session", files={"file": ("mask-graph.png", make_png_bytes(), "image/png")})
    assert upload.status_code == 200
    session_id = upload.json()["session"]["session_id"]
    graph = {
        "operator": "union",
        "children": [
            {
                "operator": "leaf",
                "leaf": {
                    "type": "linear_gradient",
                    "start": {"x": 0.1, "y": 0.5},
                    "end": {"x": 0.9, "y": 0.5},
                    "mask_opacity": 0.25,
                },
            },
            {
                "operator": "leaf",
                "leaf": {
                    "type": "luminance_range",
                    "fade_in_start_ev": -12,
                    "full_start_ev": -8,
                    "full_end_ev": 6,
                    "fade_out_end_ev": 10,
                    "mask_opacity": 0.4,
                },
            },
        ],
    }
    created = client.post(
        f"/api/session/{session_id}/edit-commands",
        json={"commands": [{
            "expected_revision": 0,
            "command_type": "create_local",
            "payload": {"local": {"id": "mask-graph", "name": "Mask graph", "mask": graph}},
        }]},
    )
    assert created.status_code == 200

    first = client.get(
        f"/api/session/{session_id}/local-mask/mask-graph?long_edge=256&edit_revision=1&spatial_only=true&mask_path=0"
    )
    second = client.get(
        f"/api/session/{session_id}/local-mask/mask-graph?long_edge=256&edit_revision=1&spatial_only=true&mask_path=1"
    )
    invalid = client.get(
        f"/api/session/{session_id}/local-mask/mask-graph?long_edge=256&edit_revision=1&spatial_only=true&mask_path=2"
    )

    assert first.status_code == 200 and second.status_code == 200
    assert first.headers["x-mask-path"] == "0" and second.headers["x-mask-path"] == "1"
    assert first.headers["x-mask-content"] == "spatial"
    assert max(first.content) > 64  # Per-leaf opacity remains a GPU influence parameter.
    assert max(second.content) > 102
    assert invalid.status_code == 422


def test_local_mask_tiles_reassemble_the_authoritative_global_mask() -> None:
    upload = client.post("/api/session", files={"file": ("mask-tiles.png", make_png_bytes(), "image/png")})
    session_id = upload.json()["session"]["session_id"]
    local = {
        "id": "mask-tiles",
        "name": "Mask tiles",
        "mask": {
            "operator": "intersect",
            "children": [
                {"operator": "leaf", "leaf": {"type": "linear_gradient", "start": {"x": 0.0, "y": 0.2}, "end": {"x": 1.0, "y": 0.8}}},
                {"operator": "leaf", "leaf": {"type": "brush", "strokes": [{"points": [{"x": 0.2, "y": 0.5}, {"x": 0.8, "y": 0.5}], "radius": 0.16, "hardness": 0.4, "flow": 1.0, "opacity": 1.0}], "mask_feather": 0.03}},
            ],
        },
    }
    created = client.post(
        f"/api/session/{session_id}/edit-commands",
        json={"commands": [{"expected_revision": 0, "command_type": "create_local", "payload": {"local": local}}]},
    )
    assert created.status_code == 200
    geometry = created.json()["document"]["global_adjustments"]["shared"]["geometry"]
    signature = json.dumps(geometry, separators=(",", ":"))
    full = client.get(
        f"/api/session/{session_id}/local-mask/mask-tiles",
        params={"long_edge": 256, "edit_revision": 1, "geometry_signature": signature, "spatial_only": True},
    )
    assert full.status_code == 200
    output_width = int(full.headers["x-image-width"])
    output_height = int(full.headers["x-image-height"])
    assembled = bytearray(output_width * output_height)
    for y in range(0, output_height, 17):
        for x in range(0, output_width, 19):
            core_width = min(19, output_width - x)
            core_height = min(17, output_height - y)
            tile = client.get(
                f"/api/session/{session_id}/local-mask-tile/mask-tiles",
                params={
                    "x": x, "y": y, "width": core_width, "height": core_height, "halo": 7,
                    "long_edge": 256, "edit_revision": 1, "geometry_signature": signature,
                },
            )
            assert tile.status_code == 200
            tile_x = int(tile.headers["x-tile-x"])
            tile_y = int(tile.headers["x-tile-y"])
            tile_width = int(tile.headers["x-tile-width"])
            core_x = int(tile.headers["x-core-x"])
            core_y = int(tile.headers["x-core-y"])
            payload = tile.content
            for row in range(core_height):
                source_start = (core_y - tile_y + row) * tile_width + (core_x - tile_x)
                target_start = (y + row) * output_width + x
                assembled[target_start:target_start + core_width] = payload[source_start:source_start + core_width]
    assert bytes(assembled) == full.content


def _mask_tile_batch_png_bytes(width: int, height: int) -> bytes:
    buffer = BytesIO()
    Image.new("RGB", (width, height), color=(120, 90, 60)).save(buffer, format="PNG")
    return buffer.getvalue()


def parse_mask_tile_batch(content: bytes) -> tuple[dict, list[dict]]:
    """Parse the length-prefixed container the batched mask transport returns."""
    assert content[:8] == b"HDRMTB1\n"
    entry_count, manifest_length = struct.unpack_from("<II", content, 8)
    manifest_end = 16 + manifest_length
    manifest = json.loads(content[16:manifest_end])
    entries: list[dict] = []
    cursor = manifest_end
    for index in range(entry_count):
        (length,) = struct.unpack_from("<I", content, cursor)
        cursor += 4
        payload = content[cursor:cursor + length]
        cursor += length
        entries.append({**manifest["entries"][index], "payload": payload})
    assert cursor == len(content)
    return manifest, entries


def _create_mask_batch_session(local_ids: list[str]) -> tuple[str, str, int]:
    upload = client.post(
        "/api/session",
        files={"file": ("mask-batch.png", _mask_tile_batch_png_bytes(256, 192), "image/png")},
    )
    assert upload.status_code == 200
    session_id = upload.json()["session"]["session_id"]
    commands = []
    for index, local_id in enumerate(local_ids):
        commands.append({
            "expected_revision": index,
            "command_type": "create_local",
            "payload": {
                "local": {
                    "id": local_id,
                    "name": local_id,
                    "mask": {
                        "operator": "leaf",
                        "leaf": {
                            "type": "linear_gradient",
                            "start": {"x": 0.0, "y": 0.2},
                            "end": {"x": 1.0, "y": 0.8},
                        },
                    },
                },
            },
        })
    created = client.post(f"/api/session/{session_id}/edit-commands", json={"commands": commands})
    assert created.status_code == 200
    state = created.json()
    geometry = state["document"]["global_adjustments"]["shared"]["geometry"]
    return session_id, json.dumps(geometry, separators=(",", ":")), state["revision"]


def test_local_mask_tile_batch_reassembles_one_compile_for_many_tiles() -> None:
    session_id, signature, revision = _create_mask_batch_session(["mask-batch"])
    full = client.get(
        f"/api/session/{session_id}/local-mask/mask-batch",
        params={"long_edge": 256, "edit_revision": revision, "geometry_signature": signature, "spatial_only": True},
    )
    assert full.status_code == 200
    output_width = int(full.headers["x-image-width"])
    output_height = int(full.headers["x-image-height"])
    assert (output_width, output_height) == (256, 192)

    tiles = [
        {"x": x, "y": y, "width": 100, "height": 100, "halo": 8}
        for y in range(0, output_height, 100)
        for x in range(0, output_width, 100)
    ]
    response = client.post(
        f"/api/session/{session_id}/local-mask-tiles",
        json={
            "tiles": [{"local_id": "mask-batch", **tile} for tile in tiles],
            "long_edge": 256,
            "edit_revision": revision,
            "geometry_signature": signature,
        },
    )

    assert response.status_code == 200
    assert response.headers["x-mask-batch-entries"] == str(len(tiles))
    # One identity, one evaluation, however many tiles the batch carries: a
    # mask that depends only on its own pixels is evaluated once for the
    # rectangle around its tiles, and never compiled for the whole image.
    assert response.headers["x-mask-batch-compiles"] == "0"
    assert response.headers["x-mask-batch-regions"] == "1"
    manifest, entries = parse_mask_tile_batch(response.content)
    assert manifest["edit_revision"] == revision
    assert manifest["long_edge"] == 256
    assembled = bytearray(output_width * output_height)
    for tile, entry in zip(tiles, entries):
        assert entry["status"] == "ok"
        core_width = min(tile["width"], output_width - tile["x"])
        core_height = min(tile["height"], output_height - tile["y"])
        assert (entry["core_width"], entry["core_height"]) == (core_width, core_height)
        assert entry["payload_length"] == entry["tile_width"] * entry["tile_height"]
        assert len(entry["payload"]) == entry["payload_length"]
        payload = entry["payload"]
        for row in range(core_height):
            source_start = (
                (entry["core_y"] - entry["tile_y"] + row) * entry["tile_width"]
                + (entry["core_x"] - entry["tile_x"])
            )
            target_start = (tile["y"] + row) * output_width + tile["x"]
            assembled[target_start:target_start + core_width] = payload[source_start:source_start + core_width]
    assert bytes(assembled) == full.content


def test_local_mask_tile_batch_reports_edge_outside_missing_and_invalid_entries() -> None:
    session_id, signature, revision = _create_mask_batch_session(["mask-batch-edge"])
    response = client.post(
        f"/api/session/{session_id}/local-mask-tiles",
        json={
            "tiles": [
                {"local_id": "mask-batch-edge", "x": 240, "y": 176, "width": 100, "height": 100, "halo": 8},
                {"local_id": "mask-batch-edge", "x": 4000, "y": 4000, "width": 100, "height": 100, "halo": 8},
                {"local_id": "deleted-local", "x": 0, "y": 0, "width": 50, "height": 50, "halo": 0},
                {"local_id": "mask-batch-edge", "mask_path": "0", "x": 0, "y": 0, "width": 50, "height": 50, "halo": 0},
            ],
            "long_edge": 256,
            "edit_revision": revision,
            "geometry_signature": signature,
        },
    )

    assert response.status_code == 200
    manifest, entries = parse_mask_tile_batch(response.content)
    edge, outside, missing, invalid = entries
    assert edge["status"] == "ok"
    assert (edge["core_x"], edge["core_y"], edge["core_width"], edge["core_height"]) == (240, 176, 16, 16)
    assert (edge["tile_x"], edge["tile_y"], edge["tile_width"], edge["tile_height"]) == (232, 168, 24, 24)
    assert outside["status"] == "outside" and outside["payload_length"] == 0 and outside["payload"] == b""
    assert missing["status"] == "missing"
    assert invalid["status"] == "invalid"
    # Only the local with tiles to serve was evaluated; the outside, missing
    # and invalid entries must not compile or recompile anything.
    assert response.headers["x-mask-batch-compiles"] == "0"
    assert response.headers["x-mask-batch-regions"] == "1"

    single = client.get(
        f"/api/session/{session_id}/local-mask-tile/mask-batch-edge",
        params={
            "x": 240, "y": 176, "width": 100, "height": 100, "halo": 8,
            "long_edge": 256, "edit_revision": revision, "geometry_signature": signature,
        },
    )
    assert single.status_code == 200
    assert single.content == edge["payload"]
    assert int(single.headers["x-tile-x"]) == edge["tile_x"]
    assert int(single.headers["x-tile-width"]) == edge["tile_width"]


def test_local_mask_tile_batch_bounds_identities_and_rejects_stale_requests() -> None:
    session_id, signature, revision = _create_mask_batch_session(["mask-batch-a", "mask-batch-b"])
    batch = {
        "tiles": [
            {"local_id": "mask-batch-a", "x": 0, "y": 0, "width": 64, "height": 64, "halo": 4},
            {"local_id": "mask-batch-b", "x": 32, "y": 32, "width": 64, "height": 64, "halo": 4},
        ],
        "long_edge": 256,
        "edit_revision": revision,
        "geometry_signature": signature,
    }
    response = client.post(f"/api/session/{session_id}/local-mask-tiles", json=batch)
    assert response.status_code == 200
    # Two locals in one batch evaluate their two distinct identities once each.
    assert response.headers["x-mask-batch-compiles"] == "0"
    assert response.headers["x-mask-batch-regions"] == "2"
    manifest, entries = parse_mask_tile_batch(response.content)
    assert [entry["status"] for entry in entries] == ["ok", "ok"]
    assert [entry["local_id"] for entry in entries] == ["mask-batch-a", "mask-batch-b"]

    stale = client.post(
        f"/api/session/{session_id}/local-mask-tiles",
        json={**batch, "edit_revision": revision - 1},
    )
    assert stale.status_code == 409

    geometry_mismatch = client.post(
        f"/api/session/{session_id}/local-mask-tiles",
        json={**batch, "geometry_signature": json.dumps({"rotation": 90}, separators=(",", ":"))},
    )
    assert geometry_mismatch.status_code == 409

    invalid_geometry = client.post(
        f"/api/session/{session_id}/local-mask-tiles",
        json={**batch, "geometry_signature": "not-json"},
    )
    assert invalid_geometry.status_code == 400

    assert client.post(
        f"/api/session/{session_id}/local-mask-tiles",
        json={**batch, "tiles": []},
    ).status_code == 422
    assert client.post(
        f"/api/session/{session_id}/local-mask-tiles",
        json={**batch, "tiles": [{**batch["tiles"][0], "width": 0}]},
    ).status_code == 422
    assert client.post(
        f"/api/session/{session_id}/local-mask-tiles",
        json={**batch, "tiles": [{**batch["tiles"][0], "halo": 4096}]},
    ).status_code == 422
    too_many = [{**batch["tiles"][0], "x": index} for index in range(65)]
    assert client.post(
        f"/api/session/{session_id}/local-mask-tiles",
        json={**batch, "tiles": too_many},
    ).status_code == 422
    # A single haloed 8192x8192 tile exceeds the batch byte ceiling.
    oversize = [{"local_id": "mask-batch-a", "x": 0, "y": 0, "width": 8192, "height": 8192, "halo": 2048}]
    assert client.post(
        f"/api/session/{session_id}/local-mask-tiles",
        json={**batch, "tiles": oversize},
    ).status_code == 422


def test_local_mask_tile_answers_to_the_whole_mask_resource_policy(monkeypatch) -> None:
    """The single-tile endpoint enforces the same bound and guard as its siblings.

    The endpoint compiles the authoritative whole-image mask, so an unbounded
    long_edge is a real resource-policy bypass even though only one tile
    crosses the boundary.
    """
    from hdr_finisher import main as main_module

    session_id, signature, revision = _create_mask_batch_session(["mask-tile-policy"])
    params = {
        "x": 0,
        "y": 0,
        "width": 64,
        "height": 64,
        "halo": 0,
        "edit_revision": revision,
        "geometry_signature": signature,
    }
    oversized = client.get(
        f"/api/session/{session_id}/local-mask-tile/mask-tile-policy",
        params={**params, "long_edge": 20000},
    )
    assert oversized.status_code == 422

    def refuse(_session, max_dimension):
        assert int(max_dimension) > main_module.FULL_PREVIEW_BASELINE_DIMENSION
        return {"allowed": False, "reason": "measured host working memory"}

    monkeypatch.setattr(main_module, "_preview_resource_payload", refuse)
    tile = client.get(
        f"/api/session/{session_id}/local-mask-tile/mask-tile-policy",
        params={**params, "long_edge": 16384},
    )
    assert tile.status_code == 507
    assert tile.json()["detail"] == "measured host working memory"
    whole = client.get(
        f"/api/session/{session_id}/local-mask/mask-tile-policy",
        params={**params, "long_edge": 16384, "spatial_only": True},
    )
    assert whole.status_code == 507


def test_mask_batch_reservations_serialize_when_their_bytes_do_not_fit() -> None:
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    from hdr_finisher import main as main_module

    waiting = Event()

    def read_headroom():
        waiting.set()
        return 100

    def second_batch():
        with main_module._reserve_mask_batch(60, 100, lambda: None, read_headroom):
            return "admitted"

    with ThreadPoolExecutor(max_workers=1) as executor:
        with main_module._reserve_mask_batch(60, 100, lambda: None, read_headroom):
            pending = executor.submit(second_batch)
            assert waiting.wait(timeout=2)
            assert not pending.done()
        assert pending.result(timeout=2) == "admitted"
    with pytest.raises(main_module.HTTPException) as refusal:
        with main_module._reserve_mask_batch(101, 100, lambda: None, read_headroom):
            pytest.fail("A batch larger than available headroom was admitted")
    assert refusal.value.status_code == 507


def test_over_budget_mask_batch_can_run_alone_but_not_concurrently() -> None:
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    from hdr_finisher import main as main_module

    waiting = Event()

    def read_headroom():
        waiting.set()
        return 1000

    def batch():
        return main_module._reserve_mask_batch(200, 0, lambda: None, read_headroom, allow_serial=True)

    def second_batch():
        with main_module._reserve_mask_batch(100, 1000, lambda: None, read_headroom):
            return "admitted"

    with ThreadPoolExecutor(max_workers=1) as executor:
        with batch():
            pending = executor.submit(second_batch)
            assert waiting.wait(timeout=2)
            assert not pending.done()
        assert pending.result(timeout=2) == "admitted"


def test_mask_batch_exception_stops_at_the_8_gb_machine_budget() -> None:
    from hdr_finisher import main as main_module

    cap = 512 * 1024**2
    with main_module._reserve_mask_batch(cap, 0, lambda: None, lambda: 0, allow_serial=True):
        pass
    for headroom in (0, None):
        with pytest.raises(main_module.HTTPException) as refusal:
            with main_module._reserve_mask_batch(cap + 1, headroom, lambda: None, lambda: headroom, allow_serial=True):
                pytest.fail("Oversized batch was admitted without measured memory")
        assert refusal.value.status_code == 507
    with main_module._reserve_mask_batch(cap + 1, cap + 1, lambda: None, lambda: cap + 1):
        pass


def test_dense_brush_counts_prepared_segments_even_for_a_tiny_mask_tile(monkeypatch) -> None:
    from hdr_finisher import main as main_module
    from hdr_finisher.models import BrushStroke, MaskExpression, MaskLeaf, MaskPoint

    session_id, signature, revision = _create_mask_batch_session(["dense-brush"])
    session = store.get(session_id)
    monkeypatch.setattr(main_module, "_preview_resource_payload", lambda *_: {"safely_available_bytes": 0})
    request = {"long_edge": 256, "edit_revision": revision, "geometry_signature": signature,
               "tiles": [{"local_id": "dense-brush", "x": 32, "y": 32, "width": 16, "height": 16}]}
    url = f"/api/session/{session_id}/local-mask-tiles"
    assert client.post(url, json=request).status_code == 200

    stroke = BrushStroke(points=[MaskPoint(x=.15, y=.15)] * 16384, radius=.02)
    local = session.local_adjustments[0]
    local.mask = MaskExpression(operator="union", children=[local.mask, MaskExpression(
        leaf=MaskLeaf(type="brush", strokes=[stroke] * 48),
    )])

    def unexpected_compile(*_args, **_kwargs):
        pytest.fail("The dense brush reached the rasterizer despite the serial memory cap")

    monkeypatch.setattr(session.render_cache, "compiled_local_mask_region", unexpected_compile)
    assert client.post(url, json=request).status_code == 507


@pytest.mark.parametrize("disconnect", [False, True])
def test_mask_response_bytes_remain_reserved_with_zero_headroom(monkeypatch, disconnect) -> None:
    import asyncio
    from threading import Event
    from types import SimpleNamespace
    from hdr_finisher import main as main_module
    from hdr_finisher.models import LocalMaskTileBatchRequest

    session_id, signature, revision = _create_mask_batch_session(["slow-client"])
    waiting = Event()
    probes = 0

    def headroom(*_args):
        nonlocal probes
        probes += 1
        if probes >= 3:
            waiting.set()
        return {"safely_available_bytes": 0}

    monkeypatch.setattr(main_module, "_preview_resource_payload", headroom)
    request = LocalMaskTileBatchRequest.model_validate({
        "long_edge": 256, "edit_revision": revision, "geometry_signature": signature,
        "tiles": [{"local_id": "slow-client", "x": 0, "y": 0, "width": 256, "height": 192}] * 8,
    })

    async def scenario():
        async def is_disconnected():
            return False

        async def prepare():
            return await main_module.local_mask_tiles_batch_proxy(session_id, request,
                http_request=SimpleNamespace(is_disconnected=is_disconnected))

        blocked = asyncio.Event()
        consume = asyncio.Event()
        chunks = []

        async def slow_send(message):
            if message["type"] == "http.response.body" and message.get("body"):
                chunks.append(message["body"])
                blocked.set()
                await consume.wait()
                if disconnect:
                    raise OSError("client disconnected")

        async def discard(_message):
            pass

        response = await prepare()
        scope = {"type": "http"}
        sending = asyncio.create_task(response(scope, None, slow_send))
        await asyncio.wait_for(blocked.wait(), 2)
        pending = asyncio.create_task(prepare())
        try:
            assert main_module._mask_batch_reserved_bytes == len(response.body) + response.chunk_size
            assert not main_module._mask_batch_serial_active
            assert await asyncio.to_thread(waiting.wait, 2)
            assert not pending.done()
        finally:
            consume.set()
            if disconnect:
                with pytest.raises(OSError, match="client disconnected"):
                    await sending
            else:
                await sending
            next_response = await asyncio.wait_for(pending, 2)
            await next_response(scope, None, discard)
        if not disconnect:
            assert len(chunks) > 1
            assert all(entry["status"] == "ok" for entry in parse_mask_tile_batch(b"".join(chunks))[1])
        assert main_module._mask_batch_reserved_bytes == 0
        assert not main_module._mask_batch_serial_active

    asyncio.run(scenario())


def test_mask_batch_bounds_total_regions_for_tiny_distant_tiles(monkeypatch) -> None:
    from hdr_finisher import main as main_module

    local_ids = [f"opposite-corners-{index}" for index in range(5)]
    session_id, signature, revision = _create_mask_batch_session(local_ids)
    session = store.get(session_id)
    monkeypatch.setattr(session.render_cache, "local_mask_region_plan", lambda *args, **kwargs: (
        (8192, 4096), "strips", 0, 0, 64 * 1024**2,
    ))
    monkeypatch.setattr(main_module, "_preview_resource_payload", lambda *_: {"safely_available_bytes": 0})
    monkeypatch.setattr(main_module, "_assemble_mask_tile_batch", lambda *_: main_module.Response())

    def request(ids):
        return client.post(f"/api/session/{session_id}/local-mask-tiles", json={
            "long_edge": 8192, "edit_revision": revision, "geometry_signature": signature,
            "tiles": [{"local_id": local_id, "x": x, "y": y, "width": 1, "height": 1}
                      for local_id in ids for x, y in [(0, 0), (8191, 4095)]],
        })

    assert request(local_ids[:-1]).status_code == 200
    assert request(local_ids).status_code == 422


@pytest.mark.parametrize("long_edge,bounded,status", [(4096, False, 200), (8192, True, 200), (8192, False, 507)])
def test_mask_batch_low_headroom_distinguishes_bounded_and_full_compiles(monkeypatch, long_edge, bounded, status):
    from hdr_finisher import main as main_module

    session_id, signature, revision = _create_mask_batch_session(["low-headroom"])
    session = store.get(session_id)
    if not bounded:
        monkeypatch.setattr(session.render_cache, "local_mask_region_plan", lambda *args, **kwargs: None)
    monkeypatch.setattr(main_module, "_preview_resource_payload", lambda *_: {
        "allowed": True, "safely_available_bytes": 0, "pixel_count": 100, "estimated_peak_bytes": 1000,
    })
    response = client.post(f"/api/session/{session_id}/local-mask-tiles", json={
        "long_edge": long_edge, "edit_revision": revision, "geometry_signature": signature,
        "tiles": [{"local_id": "low-headroom", "x": 0, "y": 0, "width": 4, "height": 4, "halo": 0}],
    })
    assert response.status_code == status, response.text
    if bounded:
        assert response.headers["x-mask-batch-compiles"] == "0"


@pytest.mark.parametrize("level", ["session", "memory", "disk", "cold", "lost-disk"])
def test_mask_batch_admits_only_the_mip_it_will_allocate(monkeypatch, tmp_path, level):
    import numpy as np
    from hdr_finisher import main as main_module
    from hdr_finisher.render_cache import SourceMipIdentity, SourceMipStore

    session_id, signature, revision = _create_mask_batch_session(["reduced"])
    cache = store.get(session_id).render_cache
    edge = 320
    width, height = 9504, 6336
    image = np.broadcast_to(np.float32(0.18), (height, width, 3))
    mip = np.full((213, edge, 3), 0.18, dtype=np.float32)
    monkeypatch.setattr(cache, "image", image)
    monkeypatch.setattr(main_module, "_preview_resource_payload", lambda *_: {"safely_available_bytes": 0})
    cache_store = SourceMipStore(tmp_path)
    identity = SourceMipIdentity(level, 0, width, height, "decoder", "color")
    monkeypatch.setattr(cache, "source_identity", identity)
    monkeypatch.setattr(cache, "mip_store", None if level == "session" else cache_store)
    if level == "session":
        monkeypatch.setitem(cache._source_proxies, edge, mip)
    if level in {"memory", "disk", "lost-disk"}:
        cache_store._write_disk_level(identity, edge, mip)
    if level == "memory":
        cache_store.level(identity, edge, image, persist=False)

    if level in {"memory", "session", "lost-disk"}:
        assemble_batch = main_module._assemble_mask_tile_batch

        def evict_before_compile(*args):
            cache_store.discard_memory(identity)
            cache_store._level_path(identity, edge).unlink(missing_ok=True)
            if level == "session":
                cache._source_proxies.pop(edge, None)
            return assemble_batch(*args)

        monkeypatch.setattr(main_module, "_assemble_mask_tile_batch", evict_before_compile)

    def unexpected_resize(*_args, **_kwargs):
        pytest.fail("The admitted mask batch must not resize the full decoded source")

    monkeypatch.setattr("hdr_finisher.render_cache.downsample_image", unexpected_resize)
    response = client.post(f"/api/session/{session_id}/local-mask-tiles", json={
        "long_edge": edge, "edit_revision": revision, "geometry_signature": signature,
        "tiles": [{"local_id": "reduced", "x": 10, "y": 10, "width": 32, "height": 32}],
    })
    assert response.status_code == {"cold": 507, "lost-disk": 409}.get(level, 200), response.text
    if response.status_code == 200:
        assert response.headers["x-mask-batch-regions"] == "1"


@pytest.mark.parametrize("endpoint", ["proxy", "proxy-stream", "source-tile"])
def test_proxy_epoch_stays_through_exposure_and_changes_with_source(endpoint):
    session_id, signature, revision = _create_mask_batch_session(["epoch"])
    session = store.get(session_id)
    url = f"/api/session/{session_id}/{endpoint}/hdr"

    def epoch(current_revision):
        response = client.get(url, params={"long_edge": 256, "width": 8, "height": 8,
            "geometry_signature": signature, "edit_revision": current_revision})
        assert response.status_code == 200, response.text
        return int(response.headers["x-source-epoch"])

    before = epoch(revision)
    adjustments = session.adjustments.model_dump(mode="json")
    adjustments["hdr"]["exposure"] = .5
    response = client.post(f"/api/session/{session_id}/edit-commands", json={"commands": [{
        "expected_revision": revision, "command_type": "set_global_adjustments", "payload": {"adjustments": adjustments},
    }]})
    assert response.status_code == 200, response.text
    updated = response.json()["revision"]
    assert updated > revision
    assert response.json()["source_epoch"] == before
    assert epoch(updated) == before
    session.render_cache.release_development_cache()
    assert epoch(updated) == before + 1
    assert client.get(f"/api/session/{session_id}/edit-state").json()["source_epoch"] == before + 1


@pytest.mark.parametrize("warped, long_edge", [(True, 390), (True, 260), (False, 390)])
def test_mask_tiles_do_not_need_whole_frame_admission(monkeypatch, warped, long_edge) -> None:
    import numpy as np
    from hdr_finisher import main as main_module

    upload = client.post("/api/session", files={"file": ("native-mask.png", _mask_tile_batch_png_bytes(390, 286), "image/png")})
    session = upload.json()["session"]
    route = f'/api/session/{session["session_id"]}'
    adjustments = session["adjustments"]
    if warped:
        adjustments["shared"]["geometry"].update(straighten_angle=3.5, perspective_horizontal=6.0)
    leaf = ({"type": "luminance_range", "fade_in_start_ev": -6, "full_start_ev": -1,
             "full_end_ev": 0, "fade_out_end_ev": 2, "mask_feather": .015} if warped else {
                "type": "brush", "mask_feather": .042, "strokes": [{"radius": .1, "hardness": .32,
                    "points": [{"x": .1, "y": .15}, {"x": .7, "y": .45}]}],
             })
    session_edit = client.post(f"{route}/edit-commands", json={"commands": [
        {"expected_revision": 0, "command_type": "set_global_adjustments", "payload": {"adjustments": adjustments}},
        {"expected_revision": 1, "command_type": "create_local", "payload": {"local": {
            "id": "native-mask", "name": "Native mask", "mask": {"operator": "leaf", "leaf": leaf},
        }}},
    ]})
    assert session_edit.status_code == 200, session_edit.text
    geometry = session_edit.json()["document"]["global_adjustments"]["shared"]["geometry"]
    params = {"long_edge": long_edge, "edit_revision": 2, "geometry_signature": json.dumps(geometry, separators=(",", ":"))}
    reference = client.get(f"{route}/local-mask/native-mask", params={**params, "spatial_only": True})
    assert reference.status_code == 200
    full = np.frombuffer(reference.content, dtype=np.uint8).reshape(
        int(reference.headers["x-image-height"]), int(reference.headers["x-image-width"]),
    )
    monkeypatch.setattr(main_module, "_guard_preview_resources", lambda *_: (_ for _ in ()).throw(
        main_module.HTTPException(status_code=507, detail="Not enough for a full mask"),
    ))
    batch = {**params, "tiles": [
        {"local_id": "native-mask", "x": 15, "y": 18, "width": 120, "height": 70, "halo": 4},
        {"local_id": "native-mask", "x": full.shape[1], "y": 18, "width": 30, "height": 30, "halo": 0},
    ]}
    if warped:
        assert client.post(f"{route}/local-mask-tiles", json=batch).status_code == 507
    response = client.post(f"{route}/local-mask-tiles", json={**batch, "bounded_geometry": warped})
    assert response.status_code == 200, response.text
    assert response.headers["x-mask-batch-compiles"] == "0"
    _, (tile, outside) = parse_mask_tile_batch(response.content)
    assert outside["status"] == "outside"
    block = np.frombuffer(tile["payload"], dtype=np.uint8).reshape(78, 128)
    np.testing.assert_allclose(block, full[14:92, 11:139], atol=int(warped))


def test_local_luminance_sampling_returns_a_low_precision_scene_ev_range() -> None:
    upload = client.post("/api/session", files={"file": ("luma.png", make_png_bytes(), "image/png")})
    assert upload.status_code == 200
    session_id = upload.json()["session"]["session_id"]
    response = client.post(
        f"/api/session/{session_id}/local-luminance-sample",
        json={
            "points": [{"x": 0.2, "y": 0.5}, {"x": 0.5, "y": 0.5}, {"x": 0.8, "y": 0.5}],
            "edit_revision": 0,
            "long_edge": 512,
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["sample_count"] == 3
    assert -24 <= payload["low_ev"] <= payload["center_ev"] <= payload["high_ev"] <= 24
    assert payload["low_ev"] * 4 == pytest.approx(round(payload["low_ev"] * 4))
    assert payload["high_ev"] * 4 == pytest.approx(round(payload["high_ev"] * 4))


def test_geometry_map_returns_bidirectional_source_anchored_editor_coordinates() -> None:
    upload = client.post("/api/session", files={"file": ("geometry-map.png", make_png_bytes(), "image/png")})
    assert upload.status_code == 200
    session = upload.json()["session"]
    adjustments = session["adjustments"]
    adjustments["shared"]["geometry"]["rotation"] = 90

    response = client.post(
        f'/api/session/{session["session_id"]}/geometry-map',
        json={"adjustments": adjustments, "edit_revision": 0, "long_edge": 512},
    )

    assert response.status_code == 200
    payload = response.json()
    assert len(payload["output_to_source"]) == 9
    assert len(payload["source_to_output"]) == 9
    assert payload["output_width"] > 0 and payload["output_height"] > 0
    assert payload["source_to_output"] == pytest.approx(
        [0.0, -1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0],
        abs=2e-6,
    )


def test_geometry_map_allows_bounded_straighten_without_full_preview_memory(monkeypatch) -> None:
    # Exceed the full-preview guard's baseline without needing a large fixture.
    source = BytesIO()
    Image.new("RGB", (7968, 512)).save(source, format="PNG")
    upload = client.post("/api/session", files={"file": ("geometry-map.png", source.getvalue(), "image/png")})
    assert upload.status_code == 200
    session = upload.json()["session"]
    adjustments = session["adjustments"]
    geom = adjustments["shared"]["geometry"]
    geom["straighten_angle"] = 2.0
    endpoint = f'/api/session/{session["session_id"]}/geometry-map'
    request = {"adjustments": adjustments, "edit_revision": 0, "long_edge": 7968}
    monkeypatch.setattr(
        "hdr_finisher.main.detect_memory_resources",
        lambda: ResourceSnapshot(8 * GIB, 2 * GIB, "test"),
    )
    # No earlier request has populated the map cache for this geometry.
    bounded = client.post(endpoint, json=request)
    assert bounded.status_code == 200
    payload = bounded.json()
    assert 0 < payload["output_width"] == payload["full_output_width"] < 7968
    assert 0 < payload["output_height"] == payload["full_output_height"] < 512
    assert payload["output_to_source"][3] != pytest.approx(0.0)

    assert client.post(endpoint, json={**request, "long_edge": 16385}).status_code == 422


def test_geometry_map_still_answers_when_pixel_work_is_refused(monkeypatch) -> None:
    image = BytesIO()
    Image.new("RGB", (4101, 67), (125, 121, 109)).save(image, format="PNG")
    upload = client.post("/api/session", files={"file": ("bounded-map.png", image.getvalue(), "image/png")})
    session = upload.json()["session"]
    session_id = session["session_id"]
    endpoint = f"/api/session/{session_id}"
    adjustments = session["adjustments"]
    adjustments["shared"]["geometry"]["rotation"] = 90
    monkeypatch.setattr("hdr_finisher.main.detect_memory_resources", lambda: ResourceSnapshot(8 * GIB, 1, "test"))

    request = {"adjustments": adjustments, "edit_revision": 0, "long_edge": 8192}
    response = client.post(f"{endpoint}/geometry-map", json=request)

    assert response.status_code == 200
    result = response.json()
    assert (result["output_width"], result["output_height"]) == (session["source"]["height"], session["source"]["width"])
    assert client.get(f"{endpoint}/proxy-stream/hdr", params={"long_edge": 8192}).status_code == 507
    assert client.post(f"{endpoint}/geometry-map", json={**request, "edit_revision": 1}).status_code == 409
    assert client.post(f"{endpoint}/geometry-map", json={**request, "long_edge": 16385}).status_code == 422


def test_perspective_solve_accepts_guides_without_committing_session_state() -> None:
    upload = client.post("/api/session", files={"file": ("perspective.png", make_png_bytes(), "image/png")})
    assert upload.status_code == 200
    session = upload.json()["session"]
    response = client.post(
        f'/api/session/{session["session_id"]}/perspective-solve',
        json={
            "adjustments": session["adjustments"],
            "edit_revision": 0,
            "vertical_guides": [
                {"start": {"x": 0.28, "y": 0.12}, "end": {"x": 0.31, "y": 0.88}},
                {"start": {"x": 0.72, "y": 0.12}, "end": {"x": 0.69, "y": 0.88}},
            ],
            "horizontal_guides": [],
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert -100 <= payload["perspective_vertical"] <= 100
    assert payload["residual_degrees"] <= 0.25
    assert store.current().adjustments.shared.geometry.perspective_vertical == 0.0


def test_perspective_solve_rejects_degenerate_and_stale_requests() -> None:
    upload = client.post("/api/session", files={"file": ("perspective-invalid.png", make_png_bytes(), "image/png")})
    assert upload.status_code == 200
    session = upload.json()["session"]
    endpoint = f'/api/session/{session["session_id"]}/perspective-solve'
    degenerate = client.post(
        endpoint,
        json={
            "adjustments": session["adjustments"],
            "edit_revision": 0,
            "vertical_guides": [
                {"start": {"x": 0.2, "y": 0.2}, "end": {"x": 0.201, "y": 0.201}},
                {"start": {"x": 0.7, "y": 0.2}, "end": {"x": 0.7, "y": 0.8}},
            ],
            "horizontal_guides": [],
        },
    )
    stale = client.post(
        endpoint,
        json={
            "adjustments": session["adjustments"],
            "edit_revision": 99,
            "vertical_guides": [
                {"start": {"x": 0.2, "y": 0.2}, "end": {"x": 0.25, "y": 0.8}},
                {"start": {"x": 0.7, "y": 0.2}, "end": {"x": 0.65, "y": 0.8}},
            ],
            "horizontal_guides": [],
        },
    )

    assert degenerate.status_code == 422
    assert stale.status_code == 409


def test_clearing_session_removes_owned_upload_temp_file() -> None:
    upload = client.post("/api/session", files={"file": ("owned.png", make_png_bytes(), "image/png")})
    assert upload.status_code == 200
    staged_path = store.current().source_path
    assert staged_path.exists()

    response = client.delete("/api/session/current")
    assert response.status_code == 200
    assert not staged_path.exists()


def test_current_session_endpoint_reports_backend_activation_truth() -> None:
    empty = client.get("/api/session/current")
    assert empty.status_code == 404

    upload = client.post("/api/session", files={"file": ("current.png", make_png_bytes(), "image/png")})
    assert upload.status_code == 200
    current = client.get("/api/session/current")
    assert current.status_code == 200
    assert current.json()["session"]["session_id"] == upload.json()["session"]["session_id"]


def test_source_interpretation_preserves_uploaded_filename() -> None:
    upload = client.post("/api/session", files={"file": ("original-name.png", make_png_bytes(), "image/png")})
    assert upload.status_code == 200
    session_id = upload.json()["session"]["session_id"]

    response = client.post(
        f"/api/session/{session_id}/interpretation",
        json={"color_space": "sRGB", "transfer_function": "sRGB"},
    )
    assert response.status_code == 200
    assert response.json()["session"]["source"]["filename"] == "original-name.png"


def test_overlay_endpoint_returns_png_when_enabled() -> None:
    upload = client.post("/api/session", files={"file": ("fixture.png", make_png_bytes(), "image/png")})
    assert upload.status_code == 200
    session_id = upload.json()["session"]["session_id"]

    overlay = client.post(
        f"/api/session/{session_id}/overlay/sdr",
        json={
            "adjustments": {
                "hdr": {"exposure": 0, "highlight_section_enabled": False, "blacks": 0, "white_balance_kelvin": 6500, "tint": 0},
                "sdr": {"exposure": 0, "blacks": 0, "contrast": 0},
                "shared": {
                    "overlay_mode": "zebra",
                    "overlay_opacity": 0.72,
                    "overlay_threshold": 20.0,
                },
            }
        },
    )
    assert overlay.status_code == 200
    assert overlay.headers["content-type"] == "image/png"


@pytest.mark.needs_native_helper  # avifenc
def test_real_exr_upload_preview_and_scopes() -> None:
    exr_path = Path(__file__).resolve().parent / "fixtures" / "linear_unconfirmed.exr"
    upload = client.post(
        "/api/session",
        files={"file": ("linear_unconfirmed.exr", exr_path.read_bytes(), "image/x-exr")},
    )
    assert upload.status_code == 200
    payload = upload.json()
    session_id = payload["session"]["session_id"]
    assert payload["session"]["source"]["suffix"] == ".exr"
    assert payload["session"]["analysis"]["classification"] == "HDR_LINEAR_UNCONFIRMED"

    preview = client.post(
        f"/api/session/{session_id}/preview/hdr",
        json={
            "adjustments": {
                "hdr": {"exposure": 0, "highlight_section_enabled": False, "blacks": 0, "white_balance_kelvin": 6500, "tint": 0},
                "sdr": {"exposure": 0, "blacks": 0, "contrast": 0},
                "shared": {},
            }
        },
    )
    assert preview.status_code == 200

    scopes = client.get(f"/api/session/{session_id}/scopes?kind=hdr&mode=waveform")
    assert scopes.status_code == 200
    scope_payload = scopes.json()
    assert scope_payload["scope_type"] == "reference_nits_waveform"


def test_interpretation_endpoint_returns_updated_session(monkeypatch) -> None:
    def fake_update_source_interpretation(session_id, override):
        _ = session_id
        _ = override

        class FakeSession:
            def to_payload(self):
                return SessionPayload(
                    session_id="override123",
                    source=SourceImageDescriptor(
                        filename="fixture.hdr",
                        suffix=".hdr",
                        width=18,
                        height=12,
                        channels=3,
                        dtype="float32",
                        source_color_space="ACEScg",
                        transfer_function="LINEAR",
                    ),
                    metadata=MetadataPayload(bit_depth="32f", color_space="ACEScg", transfer_function="LINEAR"),
                    analysis=HDRAnalysis(
                        classification=HDRClassification.HDR_LINEAR_UNCONFIRMED,
                        peak_linear=0.8,
                        peak_stops_above_diffuse_white=2.0,
                        needs_color_override=False,
                        badge_message="override applied",
                    ),
                    adjustments={
                        "hdr": {"exposure": 0, "highlight_section_enabled": False, "blacks": 0, "white_balance_kelvin": 6500, "tint": 0},
                        "sdr": {"exposure": 0, "blacks": 0, "contrast": 0},
                        "shared": {},
                    },
                    preview={"long_edge": 1600, "format": "png"},
                    capabilities={},
                )

        return FakeSession()

    monkeypatch.setattr("hdr_finisher.main.store.update_source_interpretation", fake_update_source_interpretation)
    response = client.post("/api/session/override123/interpretation", json={"color_space": "ACEScg", "transfer_function": "LINEAR"})
    assert response.status_code == 200
    assert response.json()["session"]["source"]["source_color_space"] == "ACEScg"


def test_real_exr_interpretation_override_and_auto_reset_preserve_review_state() -> None:
    exr_path = Path(__file__).resolve().parent / "fixtures" / "linear_unconfirmed.exr"
    upload = client.post(
        "/api/session",
        files={"file": ("linear_unconfirmed.exr", exr_path.read_bytes(), "image/x-exr")},
    )
    assert upload.status_code == 200
    session_id = upload.json()["session"]["session_id"]
    assert upload.json()["session"]["analysis"]["needs_color_override"] is True

    manual = client.post(
        f"/api/session/{session_id}/interpretation",
        json={
            "color_space": "BT.2020",
            "transfer_function": "LINEAR",
            "linear_reference": "diffuse_white_1_0",
        },
    )
    assert manual.status_code == 200
    manual_session = manual.json()["session"]
    assert manual_session["source"]["filename"] == "linear_unconfirmed.exr"
    assert manual_session["source"]["interpretation_mode"] == "manual"
    assert manual_session["source"]["color_space_confident"] is True
    assert manual_session["source"]["linear_reference"] == "diffuse_white_1_0"
    assert manual_session["analysis"]["classification"] == "HDR_LINEAR_UNCONFIRMED"
    assert manual_session["analysis"]["needs_color_override"] is False

    automatic = client.post(
        f"/api/session/{session_id}/interpretation",
        json={"color_space": None, "transfer_function": None, "linear_reference": None},
    )
    assert automatic.status_code == 200
    automatic_session = automatic.json()["session"]
    assert automatic_session["source"]["interpretation_mode"] == "auto"
    assert automatic_session["source"]["linear_reference"] == "scene_0_18"
    assert automatic_session["source"]["color_space_confident"] is False
    assert automatic_session["analysis"]["needs_color_override"] is True


def test_transfer_only_api_override_keeps_ambiguous_exr_under_review() -> None:
    exr_path = Path(__file__).resolve().parent / "fixtures" / "linear_unconfirmed.exr"
    upload = client.post(
        "/api/session",
        files={"file": ("linear_unconfirmed.exr", exr_path.read_bytes(), "image/x-exr")},
    )
    session_id = upload.json()["session"]["session_id"]

    response = client.post(
        f"/api/session/{session_id}/interpretation",
        json={"color_space": None, "transfer_function": "LINEAR"},
    )

    assert response.status_code == 200
    session = response.json()["session"]
    assert session["source"]["source_color_space"] is None
    assert session["source"]["color_space_confident"] is False
    assert session["analysis"]["needs_color_override"] is True


def test_export_endpoint_returns_backend_payload(monkeypatch) -> None:
    upload = client.post("/api/session", files={"file": ("fixture.png", make_png_bytes(), "image/png")})
    assert upload.status_code == 200
    session_id = upload.json()["session"]["session_id"]

    class FakeBackend:
        def export(self, session, settings):
            _ = session
            _ = settings
            return ExportResponse(
                accepted=True,
                backend="avif_gain_map",
                message="mock export ok",
                output_path="D:/tmp/mock.avif",
            )

    monkeypatch.setattr("hdr_finisher.main.export_backends", {"avif_gain_map": FakeBackend()})
    response = client.post(f"/api/session/{session_id}/export", json={"format": "avif_gain_map", "quality": 85})
    assert response.status_code == 200
    assert response.json()["backend"] == "avif_gain_map"
    assert response.json()["output_path"].endswith(".avif")


def test_desktop_export_grant_rejects_format_suffix_escape(monkeypatch, tmp_path: Path) -> None:
    from hdr_finisher import main as main_module

    upload = client.post("/api/session", files={"file": ("fixture.png", make_png_bytes(), "image/png")})
    session_id = upload.json()["session"]["session_id"]
    selected = tmp_path / "selected.jpg"
    grant, _ = main_module.desktop_path_grants.issue(str(selected), "export-file")

    class ForbiddenBackend:
        def export(self, _session, _settings):
            pytest.fail("backend ran after the desktop grant suffix changed")

    monkeypatch.setattr(main_module, "desktop_authoring_secret", "test-secret")
    monkeypatch.setattr(main_module, "export_backends", {"avif_gain_map": ForbiddenBackend()})
    response = client.post(
        f"/api/session/{session_id}/export",
        headers={"X-HDR-Finisher-Token": "test-secret"},
        json={"format": "avif_gain_map", "output_path": str(selected), "path_grant": grant},
    )

    assert response.status_code == 400
    assert "must end in .avif" in response.json()["detail"]
    assert not (tmp_path / "selected.avif").exists()


def test_desktop_export_uses_the_exporters_overwrite_decision(monkeypatch, tmp_path: Path) -> None:
    from hdr_finisher import exporters, main as main_module

    upload = client.post("/api/session", files={"file": ("fixture.png", make_png_bytes(), "image/png")})
    session_id = upload.json()["session"]["session_id"]
    selected = tmp_path / "selected.png"
    selected.write_bytes(b"approved")
    grant, selected = main_module.desktop_path_grants.issue(str(selected), "export-file")
    approved = exporters._export_target_identity(selected)
    held = selected.with_name("held.png")
    selected.replace(held)
    selected.write_bytes(b"temporary replacement")

    class PngBackend:
        name = "test_png"

        def export(self, session, settings):
            # The approved file returns before the exporter inspects the path.
            held.replace(selected)
            return exporters._execute_export(
                self, session, settings, suffix=".png",
                prepare=lambda: exporters._PreparedExport(".png", lambda path: path.write_bytes(b"export"), lambda _: None),
                success_message=lambda *_: "saved", failure_prefix=None,
            )

    monkeypatch.setattr(main_module, "desktop_authoring_secret", "test-secret")
    monkeypatch.setattr(main_module, "export_backends", {"sdr_png": PngBackend()})
    response = client.post(
        f"/api/session/{session_id}/export",
        headers={"X-HDR-Finisher-Token": "test-secret"},
        json={"format": "sdr_png", "output_path": str(selected), "path_grant": grant,
              "overwrite": True, "overwrite_target": approved.model_dump()},
    )
    assert response.status_code == 200, response.json()
    assert selected.read_bytes() == b"export"


def test_export_endpoint_rejects_unknown_format_before_backend_dispatch() -> None:
    upload = client.post("/api/session", files={"file": ("fixture.png", make_png_bytes(), "image/png")})
    session_id = upload.json()["session"]["session_id"]

    response = client.post(f"/api/session/{session_id}/export", json={"format": "not_a_format"})

    assert response.status_code == 400
    assert response.json()["detail"] == "Unsupported export format: not_a_format"


def test_export_endpoint_requires_explicit_overwrite_confirmation(monkeypatch, tmp_path: Path) -> None:
    upload = client.post("/api/session", files={"file": ("fixture.png", make_png_bytes(), "image/png")})
    session_id = upload.json()["session"]["session_id"]
    output = tmp_path / "existing.jpg"
    output.write_bytes(b"existing")

    class ConflictingBackend:
        def export(self, session, settings):
            _ = session, settings
            raise ExportOverwriteRequired(output)

    monkeypatch.setattr("hdr_finisher.main.export_backends", {"jpeg_ultrahdr": ConflictingBackend()})
    response = client.post(
        f"/api/session/{session_id}/export",
        json={"format": "jpeg_ultrahdr", "output_path": str(output)},
    )
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "overwrite_required"
    assert response.json()["detail"]["output_path"] == str(output)
    current = output.stat()
    assert response.json()["detail"]["overwrite_target"] == {
        "device": str(current.st_dev), "inode": str(current.st_ino),
        "size": str(current.st_size), "modifiedNs": str(current.st_mtime_ns),
        "sha256": hashlib.sha256(b"existing").hexdigest(),
    }


def test_export_endpoint_reports_backend_preflight_rejection(monkeypatch) -> None:
    upload = client.post("/api/session", files={"file": ("fixture.png", make_png_bytes(), "image/png")})
    session_id = upload.json()["session"]["session_id"]

    class RejectingBackend:
        def export(self, session, settings):
            _ = session, settings
            return ExportResponse(
                accepted=False,
                backend="avif_gain_map",
                message="AVIF encoder capability is unavailable",
            )

    monkeypatch.setattr("hdr_finisher.main.export_backends", {"avif_gain_map": RejectingBackend()})
    response = client.post(f"/api/session/{session_id}/export", json={"format": "avif_gain_map"})

    assert response.status_code == 501
    assert response.json()["accepted"] is False
    assert "capability is unavailable" in response.json()["message"]


def test_experimental_dng_export_resource_rejection_does_not_run_backend(monkeypatch) -> None:
    upload = client.post("/api/session", files={"file": ("fixture.png", make_png_bytes(), "image/png")})
    session_id = upload.json()["session"]["session_id"]
    session = store.get(session_id)
    session.metadata["experimental_dng_import"] = True

    class ForbiddenBackend:
        name = "test"

        def export(self, session, settings):
            raise AssertionError("backend ran after failed resource preflight")

    monkeypatch.setattr("hdr_finisher.main.export_backends", {"test": ForbiddenBackend()})
    monkeypatch.setattr(
        "hdr_finisher.resource_preflight.detect_memory_resources",
        lambda: ResourceSnapshot(16 * GIB, 1 * GIB, "test"),
    )
    response = client.post(f"/api/session/{session_id}/export", json={"format": "test"})
    assert response.status_code == 507
    assert response.json()["accepted"] is False
    assert "document remains open" in response.json()["message"]


def test_export_directory_endpoint_returns_selected_folder(monkeypatch) -> None:
    monkeypatch.setattr("hdr_finisher.main.pick_directory", lambda initial_directory=None: "D:\\Exports")
    response = client.post("/api/export-directory", json={"initial_directory": "D:\\"})
    assert response.status_code == 200
    assert response.json()["directory"] == "D:\\Exports"


def test_export_directory_endpoint_allows_cancel(monkeypatch) -> None:
    monkeypatch.setattr("hdr_finisher.main.pick_directory", lambda initial_directory=None: None)
    response = client.post("/api/export-directory", json={})
    assert response.status_code == 200
    assert response.json()["directory"] is None


def test_default_export_directory_endpoint_creates_and_returns_folder(monkeypatch, tmp_path: Path) -> None:
    expected = tmp_path / "Default Exports"
    monkeypatch.setattr("hdr_finisher.main.EXPORTS_DIR", expected)
    response = client.get("/api/export-directory/default")
    assert response.status_code == 200
    assert Path(response.json()["directory"]) == expected.resolve()
    assert expected.is_dir()


def test_export_directory_browser_lists_subfolders(tmp_path: Path) -> None:
    child = tmp_path / "Child Folder"
    child.mkdir()
    (tmp_path / "not-a-folder.txt").write_text("ignored", encoding="utf-8")

    response = client.get("/api/export-directories", params={"path": str(tmp_path)})

    assert response.status_code == 200
    payload = response.json()
    assert Path(payload["current"]) == tmp_path.resolve()
    assert Path(payload["parent"]) == tmp_path.resolve().parent
    assert payload["entries"] == [
        {"name": "Child Folder", "path": str(child.resolve()), "kind": "directory"},
        {"name": "not-a-folder.txt", "path": str((tmp_path / "not-a-folder.txt").resolve()), "kind": "file"},
    ]


def test_export_directory_browser_rejects_missing_folder(tmp_path: Path) -> None:
    response = client.get("/api/export-directories", params={"path": str(tmp_path / "missing")})
    assert response.status_code == 400
    assert "not available" in response.json()["detail"]


def test_proxy_body_is_sent_before_cache_write_and_prune(tmp_path, monkeypatch):
    import asyncio
    from hdr_finisher.main import webgpu_proxy
    from hdr_finisher.models import PreviewKind
    from hdr_finisher.render_cache import SourceMipStore
    buffer = BytesIO()
    Image.new('RGB', (400, 300), (120, 90, 60)).save(buffer, format='PNG')
    created = client.post('/api/session', files={'file': ('deferred.png', buffer.getvalue(), 'image/png')})
    session_id = created.json()['session']['session_id']
    session = store.get(session_id)
    mips = SourceMipStore(tmp_path / 'mips')
    session.render_cache.mip_store = mips
    events = []
    opened, prune = Path.open, mips._prune_disk
    def written(path, mode='r', *args, **kwargs):
        if mode == 'wb' and path.suffix == '.tmp':
            events.append('write')
        return opened(path, mode, *args, **kwargs)
    def pruned():
        events.append('prune')
        return prune()
    monkeypatch.setattr(Path, 'open', written)
    monkeypatch.setattr(mips, '_prune_disk', pruned)
    # An earlier SDR request can leave a level in memory before it has been
    # persisted. A subsequent HDR request must not flush that other lane.
    session.render_cache.geometry_source_proxy(
        PreviewKind.SDR, 256, session.adjustments, persist_mips=False
    )
    assert not events
    for kind in (PreviewKind.HDR, PreviewKind.SDR):
        events.clear()
        response = webgpu_proxy(session_id, kind, 256, 'rgba16f', None, None, False)
        assert not events

        async def sent(message):
            if message['type'] == 'http.response.body':
                assert message['body'] == response.body
                events.append('picture')

        asyncio.run(response({'type': 'http'}, None, sent))
        # Send the requested lane first, then persist only that lane.
        assert events == ['picture', 'write', 'prune']


def test_overlay_omits_grain_without_changing_the_saved_grade(monkeypatch) -> None:
    upload = client.post("/api/session", files={"file": ("fixture.png", make_png_bytes(), "image/png")})
    session_id = upload.json()["session"]["session_id"]
    session = store.get(session_id)
    seen = []
    render = type(session.render_cache).adjusted_frame
    def capture(cache, adjustments, *args, **kwargs):
        seen.append(adjustments)
        return render(cache, adjustments, *args, **kwargs)
    monkeypatch.setattr(type(session.render_cache), "adjusted_frame", capture)
    from hdr_finisher.models import OverlayMode
    session.adjustments.shared.overlay_mode = OverlayMode.ZEBRA
    session.adjustments.shared.overlay_threshold = 20
    session.adjustments.hdr.film_look.grain_enabled = True
    session.adjustments.hdr.film_look.grain_amount = 75
    response = client.post(f"/api/session/{session_id}/overlay/hdr", json={"long_edge":256})
    assert response.status_code == 200
    assert seen and not seen[0].hdr.film_look.grain_enabled
    assert session.adjustments.hdr.film_look.grain_enabled
    assert session.adjustments.hdr.film_look.grain_amount == 75


@pytest.mark.parametrize("linear", [True, False], ids=["linear-low-headroom", "untagged-sdr"])
def test_tiff_manual_interpretation_clears_gate_and_auto_restores_it(linear) -> None:
    import numpy as np
    import tifffile
    from PIL import ImageCms

    # Real TIFF bytes go through upload, loader, session and the Apply endpoint.
    buffer = BytesIO()
    extra_tags = []
    if linear:
        profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
        old_name = "sRGB built-in".encode("utf-16-be")
        new_name = "sRGB linear  ".encode("utf-16-be")
        assert old_name in profile
        profile = profile.replace(old_name, new_name)
        extra_tags = [(34675, "B", len(profile), profile, False)]
    samples = np.full((12, 16, 3), 0.25 if linear else 64,
                      dtype=np.float32 if linear else np.uint8)
    tifffile.imwrite(buffer, samples, photometric="rgb", metadata=None, extratags=extra_tags)
    expected_class = "HDR_LINEAR_UNCONFIRMED" if linear else "SDR_ONLY"
    # A float TIFF profile name no longer establishes a transfer function.
    automatic_class = "SDR_ONLY"
    upload = client.post("/api/session", files={"file": ("low-headroom.tiff", buffer.getvalue(), "image/tiff")})
    assert upload.status_code == 200
    initial = upload.json()["session"]
    session_id = initial["session_id"]
    try:
        assert initial["analysis"]["classification"] == automatic_class
        assert initial["analysis"]["peak_linear"] <= 1.0
        assert initial["analysis"]["needs_color_override"] is True
        transfer = "LINEAR" if linear else "sRGB"
        # Transfer alone cannot resolve unknown primaries in the untagged file.
        if not linear:
            partial = client.post(f"/api/session/{session_id}/interpretation",
                                  json={"transfer_function": transfer})
            assert partial.status_code == 200
            assert partial.json()["session"]["analysis"]["needs_color_override"] is True
        manual = client.post(f"/api/session/{session_id}/interpretation",
                             json={"color_space": "sRGB", "transfer_function": transfer})
        assert manual.status_code == 200
        confirmed = manual.json()["session"]
        assert confirmed["source"]["interpretation_mode"] == "manual"
        assert confirmed["source"]["color_space_confident"] is True
        assert confirmed["analysis"]["classification"] == expected_class
        assert confirmed["analysis"]["needs_color_override"] is False
        automatic = client.post(f"/api/session/{session_id}/interpretation", json={})
        assert automatic.status_code == 200
        restored = automatic.json()["session"]
        assert restored["source"]["interpretation_mode"] == "auto"
        assert restored["analysis"]["classification"] == automatic_class
        assert restored["analysis"]["needs_color_override"] is True
    finally:
        store.clear()


def test_mask_batch_stream_preserves_only_the_response_reservation(monkeypatch):
    import asyncio
    from hdr_finisher import main as main_module
    from hdr_finisher.models import LocalMaskTileBatchRequest

    session_id, signature, revision = _create_mask_batch_session(["slow-response-mask"])
    monkeypatch.setattr(main_module, "_preview_resource_payload", lambda *_: {"safely_available_bytes": 0})
    request = LocalMaskTileBatchRequest(long_edge=1600, edit_revision=revision, geometry_signature=signature,
                                      tiles=[{"local_id": "slow-response-mask", "width": 64, "height": 64}])
    response = main_module.local_mask_tiles_batch_proxy.__wrapped__(session_id, request)
    body_reservation = len(response.body) * 2

    async def send(message):
        if message["type"] == "http.response.start":
            assert main_module._mask_batch_reserved_bytes == body_reservation
            # A second batch can compute while this response is backpressured.
            with main_module._reserve_mask_batch(100, body_reservation + 100, lambda: None, lambda: 0):
                assert main_module._mask_batch_reserved_bytes == body_reservation + 100
            raise ConnectionError("client closed the stream")

    with pytest.raises(ConnectionError):
        asyncio.run(response({}, None, send))
    assert main_module._mask_batch_reserved_bytes == 0
