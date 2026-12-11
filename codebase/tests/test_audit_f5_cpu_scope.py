import numpy as np
from PIL import Image
import pytest
from fastapi.testclient import TestClient

from hdr_finisher import main
from hdr_finisher.models import DenoiseLiveControls, PreviewKind, ScopeMode
from hdr_finisher.render_cache import SessionRenderCache
from hdr_finisher.scopes import build_scope_from_processed
from hdr_finisher.sessions import SessionStore


@pytest.mark.parametrize(("kind", "authored_sdr", "bloom"), [
    (PreviewKind.HDR, False, False),
    (PreviewKind.SDR, False, False),
    (PreviewKind.SDR, True, False),
    (PreviewKind.HDR, False, True),
])
def test_scope_histogram_follows_cpu_preview_clean_grain(tmp_path, monkeypatch, kind, authored_sdr, bloom):
    rng = np.random.default_rng(257)
    photo = tmp_path / "noise.png"
    noise = rng.normal(89, 15, (144, 256, 3))
    Image.fromarray(np.clip(noise, 1, 254).astype(np.uint8)).save(photo)
    session = SessionStore().prepare_session(photo)
    adjustments = session.adjustments
    if bloom:
        adjustments.hdr.bloom.amount = 40
        adjustments.hdr.bloom.threshold = 1
    authored = None if not authored_sdr else np.clip(noise[::-1] / 255, 0, 1).astype(np.float32)
    preview_cache = SessionRenderCache(session.image, authored, color_context=session.color_context)
    scope_cache = SessionRenderCache(session.image, authored, color_context=session.color_context)

    mild = DenoiseLiveControls(amount=0.35, luminance=0.8, color_noise=0.9)
    strong = mild.model_copy(update={"amount": 1.0})
    edge, bins = 256, 128

    def histogram(scope):
        return [channel.bins for channel in scope.channels]

    def preview_histogram(controls):
        image = preview_cache.adjusted_frame(adjustments, kind, edge, denoise_controls=controls, bloom_frame=session)
        return histogram(build_scope_from_processed(
            image, kind, ScopeMode.HISTOGRAM, bins=bins, color_context=session.color_context,
        ))

    original, mild_expected, strong_expected = (preview_histogram(controls) for controls in (None, mild, strong))
    assert original != mild_expected != strong_expected
    # Reuse the scope cache across strength changes, bypass and return to
    # Clean Grain. None represents the options for either Off or Original.
    for controls, expected in ((None, original), (mild, mild_expected), (strong, strong_expected),
                               (None, original), (mild, mild_expected)):
        options = {} if controls is None else {"denoise_controls": controls, "bloom_frame": session}
        result = scope_cache.scope_result(adjustments, kind, edge, ScopeMode.HISTOGRAM.value, bins, 64, **options)
        assert histogram(result) == expected

    session.sdr_reference_image = authored
    session.render_cache = scope_cache
    monkeypatch.setattr(main.store, "get", lambda session_id: session)
    client = TestClient(main.app)
    url = f"/api/session/{session.session_id}/scopes?kind={kind.value}&long_edge={edge}&bins={bins}"
    session.denoise.enabled = True
    session.denoise.controls = mild
    for response, expected in (
        (client.get(url), mild_expected),
        (client.post(url, json={}), mild_expected),
    ):
        assert response.status_code == 200, response.text
        assert [channel["bins"] for channel in response.json()["channels"]] == expected

    session.denoise.enabled = False
    response = client.post(url, json={})
    assert response.status_code == 200, response.text
    assert [channel["bins"] for channel in response.json()["channels"]] == original
