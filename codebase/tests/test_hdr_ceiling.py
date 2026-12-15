"""Decoded HDR target enforcement and local correction."""
import numpy as np
import pytest

from hdr_finisher import hdr_ceiling
from hdr_finisher.delivery_frames import DeliveryFrame

NITS = .18 / 203


def scene(peak_nits=1000):
    image = np.full((96, 128, 3), 100 * NITS, np.float32)
    image[40:56, 60:76] = peak_nits * NITS  # one bright patch; the rest is mid-grey
    return image


def ringing_codec(overshoot=1.07):
    """A fake codec whose decode overshoots next to bright edges, like JPEG ringing."""
    calls = []

    def encode(image):
        calls.append(image.copy())
        return image

    def decode(image):
        nits = hdr_ceiling.channel_nits(image, 203)
        bright = nits > 0.5 * nits.max()
        edge = bright & ~(np.roll(bright, 1, 0) & np.roll(bright, -1, 0) & np.roll(bright, 1, 1) & np.roll(bright, -1, 1))
        return np.where(edge, nits * overshoot, nits)

    return encode, decode, calls


def test_overshoot_is_brought_under_the_finished_peak():
    encode, decode, calls = ringing_codec()
    delivered = hdr_ceiling.encode_within_ceiling(scene(), 203, encode, decode, 1000)
    assert decode(delivered).max() <= 1000.0
    assert len(calls) >= 2


def test_only_the_neighbourhood_of_the_overshoot_changes():
    encode, decode, _ = ringing_codec()
    original = scene()
    delivered = hdr_ceiling.encode_within_ceiling(original, 203, encode, decode, 1000)
    far = (slice(0, 8), slice(0, 8))  # well outside the patch and its fade
    np.testing.assert_array_equal(delivered[far], original[far])
    # The patch keeps nearly all of its brightness: no whole-image dimming.
    assert hdr_ceiling.channel_nits(delivered, 203).max() > 0.85 * 1000


def test_disk_backed_jpeg_correction_matches_whole_image_over_multiple_retries(tmp_path):
    from hdr_finisher.hdr_ceiling import BLOCK, MARGINS

    size = (261, 35)
    rgba = np.random.default_rng(13).random((*size, 4), dtype=np.float32)
    output = np.memmap(tmp_path / "hdr.raw", dtype="f4", mode="w+", shape=rgba.shape)
    output[:] = rgba
    peaks = [np.full(size, 900, dtype=np.float32) for _ in range(3)]
    peaks[0][127, 15] = 1118
    peaks[0][-1, -1] = 1025
    peaks[1][128, 16] = 1072
    delivered_pixels = []
    array_notes = []
    finished = hdr_ceiling.encode_within_ceiling(
        output, 203, lambda pixels: delivered_pixels.append(np.array(pixels)) or len(delivered_pixels),
        lambda attempt: peaks[attempt - 1], 1000, array_notes, correct_in_place=True, encoding_allowance=0.01,
    )
    assert finished == 3
    expected = rgba.copy()
    np.testing.assert_array_equal(delivered_pixels[0], expected)
    for attempt, decoded in enumerate(peaks[:2]):
        yy, xx = np.indices(size, dtype=np.float32)
        blocks_y, blocks_x = (-(-axis // BLOCK) for axis in size)
        padded = np.pad(np.maximum(decoded / np.float32(1000), 1.0),
                        [(0, blocks_y * BLOCK - size[0]), (0, blocks_x * BLOCK - size[1])],
                        constant_values=1)
        grid = padded.reshape(blocks_y, BLOCK, blocks_x, BLOCK).max(axis=(1, 3))
        halo = np.pad(grid, 1, constant_values=1)
        grid = np.max([halo[y:y + blocks_y, x:x + blocks_x] for y in range(3) for x in range(3)], axis=0)
        y = np.clip((yy[:, 0] + 0.5) / BLOCK - 0.5, 0, blocks_y - 1)
        x = np.clip((xx[0] + 0.5) / BLOCK - 0.5, 0, blocks_x - 1)
        y0, x0 = y.astype(int), x.astype(int)
        dy, dx = (y - y0).astype(np.float32), (x - x0).astype(np.float32)
        rows = grid[y0] * (1 - dy[:, None]) + grid[np.minimum(y0 + 1, blocks_y - 1)] * dy[:, None]
        spread = rows[:, x0] * (1 - dx) + rows[:, np.minimum(x0 + 1, blocks_x - 1)] * dx
        correction = np.where(spread > 1.0, 1.0 / (spread ** 2.0 * (1.0 + MARGINS[attempt])), 1.0)
        expected[..., :3] *= correction[..., None]
        np.testing.assert_array_equal(delivered_pixels[attempt + 1], expected)
    np.testing.assert_array_equal(output, expected)
    output._mmap.close()

    frame = DeliveryFrame.spill(tmp_path / "authored.raw", rgba)
    notes = []
    streamed_pixels = []

    def encode_frame(current):
        streamed_pixels.append(b"".join(band.tobytes() for band in current.bands(hdr_ceiling.BAND_ROWS)))
        return len(streamed_pixels)

    finished = hdr_ceiling.encode_within_ceiling(frame, 203, encode_frame,
        lambda attempt: peaks[attempt - 1], 1000, notes, encoding_allowance=0.01)
    assert finished == 3
    assert streamed_pixels == [pixels.tobytes() for pixels in delivered_pixels]
    assert notes == array_notes == []
    assert frame.path.read_bytes() == rgba.tobytes()
    assert not list(tmp_path.glob("ceiling-*"))


@pytest.mark.parametrize("orientation", [1, 6])
@pytest.mark.parametrize("use_base_color_space", [False, True])
def test_ultrahdr_decoded_peak_and_correction_match_the_per_pixel_route(
    monkeypatch, tmp_path, orientation, use_base_color_space,
):
    from types import SimpleNamespace
    from PIL import Image
    from hdr_finisher import gainmap_decoders

    random = np.random.default_rng(793)
    width, height = 35, 261
    rgba = random.random((height, width, 4), dtype=np.float32).astype("<f2")
    rgba[127, 15, :3] = [4.1, 5.5, 2.4]
    rgba[-1, -1, :3] = [5.2, 1.9, 4.7]
    raw_path = tmp_path / "decoded.raw"
    rgba.tofile(raw_path)
    jpeg = tmp_path / "primary.jpg"
    exif = Image.Exif()
    exif[274] = orientation
    Image.new("RGB", (width, height)).save(jpeg, exif=exif.tobytes())
    monkeypatch.setattr(gainmap_decoders, "inspect_jpeg_gain_map",
                        lambda path: SimpleNamespace(use_base_color_space=use_base_color_space))
    monkeypatch.setattr(gainmap_decoders, "reconstructed_ultrahdr_rgba",
                        lambda *args: raw_path.open("rb"))

    full = hdr_ceiling.decoded_channel_nits(jpeg, "jpeg_ultrahdr")
    reduced = hdr_ceiling.decoded_ultrahdr_ceiling(jpeg, 1000)
    assert full.shape == reduced.shape
    if orientation == 1:
        assert reduced.peak == float(full.max()) > 1010
        assert reduced.block_maxima.nbytes < full.nbytes
    else:
        np.testing.assert_array_equal(reduced, full)

    initial = random.random((*full.shape, 4), dtype=np.float32)
    for margin in hdr_ceiling.MARGINS:
        expected, actual = initial.copy(), initial.copy()
        hdr_ceiling._correct_bands(expected, full, 1000, margin)
        hdr_ceiling._correct_bands(actual, reduced, 1000, margin)
        np.testing.assert_array_equal(actual, expected)


def test_a_clean_codec_is_encoded_once_and_left_alone():
    calls = []
    original = scene()
    delivered = hdr_ceiling.encode_within_ceiling(original, 203, lambda image: calls.append(image) or image,
        lambda image: hdr_ceiling.channel_nits(image, 203), 1000)
    assert len(calls) == 1
    np.testing.assert_array_equal(delivered, original)


@pytest.mark.parametrize("peak", [600, 799, 800, 801])
def test_every_checked_delivery_is_decoded_even_with_input_headroom(peak):
    decoded = []
    hdr_ceiling.encode_within_ceiling(scene(peak), 203, lambda image: image,
        lambda image: decoded.append(True) or hdr_ceiling.channel_nits(image), 1000)
    assert len(decoded) == 1


@pytest.mark.parametrize("peak", [1000, 1005, 1010])
def test_encoding_allowance_preserves_bytes_and_adds_no_note(peak):
    assert hdr_ceiling.ENCODING_ALLOWANCE == 0.01
    notes, calls = [], []
    original = scene()
    delivered = hdr_ceiling.encode_within_ceiling(original, 203,
        lambda image: calls.append(image) or b"encoded bytes",
        lambda payload: np.full(original.shape[:2], peak, np.float32), 1000, notes,
        encoding_allowance=hdr_ceiling.ENCODING_ALLOWANCE)
    assert delivered == b"encoded bytes" and len(calls) == 1 and notes == []


def test_above_allowance_aims_below_target_even_if_a_round_is_within_allowance():
    calls = []
    peaks = iter([1010.01, 1005, 995])
    hdr_ceiling.encode_within_ceiling(scene(), 203,
        lambda image: calls.append(image) or image,
        lambda image: np.full(image.shape[:2], next(peaks), np.float32), 1000,
        encoding_allowance=hdr_ceiling.ENCODING_ALLOWANCE)
    assert len(calls) == 3


def test_last_round_can_accept_encoding_rounding_but_codec_limit_has_no_allowance():
    calls = []
    def decode(image):
        return np.full(image.shape[:2], 1012 if len(calls) == 1 else 1005, np.float32)
    hdr_ceiling.encode_within_ceiling(scene(), 203,
        lambda image: calls.append(image) or image, decode, 1000,
        encoding_allowance=hdr_ceiling.ENCODING_ALLOWANCE)
    assert len(calls) == len(hdr_ceiling.MARGINS) + 1
    with pytest.raises(hdr_ceiling.CeilingError):
        hdr_ceiling.encode_within_ceiling(scene(), 203, lambda image: image,
            lambda image: np.full(image.shape[:2], 10050, np.float32), 10000)


def test_proof_preserves_the_peak_option_and_its_cache_signature():
    from hdr_finisher.models import ProofArtifactRequest
    off = ProofArtifactRequest()
    on = ProofArtifactRequest(guarantee_hdr_peak=True)
    assert not off.to_export_settings('off.jpg').guarantee_hdr_peak
    assert on.to_export_settings('on.jpg').guarantee_hdr_peak
    assert off.model_dump_json() != on.model_dump_json()


def test_ceiling_retries_follow_proof_action(capsys, tmp_path):
    import json

    from hdr_finisher.delivery import delivery_diagnostics
    from hdr_finisher.diagnostics import action_scope

    photo = tmp_path / "camera.ARW"
    with action_scope("proof-action"), delivery_diagnostics("proof", photo):
        with pytest.raises(hdr_ceiling.CeilingError):
            hdr_ceiling.encode_within_ceiling(scene(), 203, lambda image: image,
                lambda image: np.full(image.shape[:2], 1012.0, np.float32), 1000)
    rows = [json.loads(line) for line in capsys.readouterr().err.splitlines()]
    assert [row["event"] for row in rows] == ["ceiling_retry"] * len(hdr_ceiling.MARGINS) + ["ceiling_refused"]
    assert all(row["area"] == "proof" and row["action"] == "proof-action" for row in rows)
    assert all(row["photo"] == {"id": str(photo), "name": photo.name} for row in rows)
    assert rows[-1]["peak_nits"] == 1012
    assert rows[-1]["target_nits"] == 1000
    assert rows[-1]["route"] == "refused"


def test_an_uncorrectable_codec_is_rejected():
    notes = []
    with pytest.raises(hdr_ceiling.CeilingError, match="1000-nit target"):
        hdr_ceiling.encode_within_ceiling(scene(), 203, lambda image: image,
            lambda image: np.full(image.shape[:2], 1012.0, np.float32), 1000, notes,
            encoding_allowance=hdr_ceiling.ENCODING_ALLOWANCE)
    assert notes == []


@pytest.mark.slow
@pytest.mark.needs_native_helper
@pytest.mark.parametrize(
    ("format_name", "suffix"), [("jpegxl_hdr", ".jxl"), ("jpeg_ultrahdr", ".jpg")],
)
def test_an_export_that_stays_over_target_preserves_the_destination(monkeypatch, tmp_path, format_name, suffix):
    from types import SimpleNamespace
    from hdr_finisher import exporters
    from hdr_finisher.capabilities import probe_capabilities
    from hdr_finisher.models import AdjustmentState, ExportSettings
    backend = exporters.build_export_backends(probe_capabilities())[format_name]
    if backend.capability.status.value != "available":
        pytest.skip(backend.capability.detail)
    if format_name == "jpeg_ultrahdr":
        readout = hdr_ceiling._DecodedCeiling(
            (96, 128), 1012.0, np.full((6, 8), np.float32(1012) / 1000, np.float32),
        )
        monkeypatch.setattr(exporters, "decoded_ultrahdr_ceiling", lambda path, ceiling: readout)
    else:
        monkeypatch.setattr(exporters, "_decoded_jpegxl_channel_nits",
                            lambda payload: np.full((96, 128), 1012.0, np.float32))
    adjustments = AdjustmentState()
    adjustments.hdr.highlight_section_enabled = True
    adjustments.hdr.highlight_compression_target_nits = 1000
    session = SimpleNamespace(session_id="note", image=scene(4000), adjustments=adjustments, hdr_reference_white_nits=203,
        sdr_reference_image=None, local_adjustments=[])
    output = tmp_path / f"existing{suffix}"
    output.write_bytes(b"previous export")
    result = backend.export(session, ExportSettings(format=format_name, quality=90, overwrite=True,
        output_path=str(output), overwrite_target=exporters._export_target_identity(output)))
    assert not result.accepted
    assert "1000-nit target" in result.message
    assert output.read_bytes() == b"previous export"
    assert list(tmp_path.iterdir()) == [output]


@pytest.mark.slow
@pytest.mark.needs_native_helper
@pytest.mark.parametrize("format_name", ["jpeg_ultrahdr", "avif_gain_map", "jpegxl_hdr"])
@pytest.mark.parametrize("highlights,guarantee,accepted", [
    (True, False, True),   # Normal Highlight Compression keeps encoder rounding.
    (True, True, False),   # Explicit guarantee checks the actual selected target.
    (False, True, False),  # The codec ceiling has never had an allowance.
])
def test_encoding_allowance_only_for_normal_highlight_delivery(monkeypatch, tmp_path, format_name,
                                                             highlights, guarantee, accepted):
    from types import SimpleNamespace
    from hdr_finisher import exporters
    from hdr_finisher.capabilities import probe_capabilities
    from hdr_finisher.models import AdjustmentState, ExportSettings
    backend = exporters.build_export_backends(probe_capabilities())[format_name]
    if backend.capability.status.value != "available":
        pytest.skip(backend.capability.detail)
    target = 1000 if highlights else 10000
    def decoded(*args):
        return np.full((96, 128), target * 1.005, np.float32)
    monkeypatch.setattr(exporters, "decoded_avif_ceiling", decoded)
    monkeypatch.setattr(exporters, "decoded_ultrahdr_ceiling", decoded)
    monkeypatch.setattr(exporters, "_decoded_jpegxl_channel_nits", decoded)
    adjustments = AdjustmentState()
    adjustments.hdr.highlight_section_enabled = highlights
    adjustments.hdr.highlight_compression_target_nits = target
    session = SimpleNamespace(session_id="allowance", image=scene(), adjustments=adjustments,
        hdr_reference_white_nits=203, sdr_reference_image=None, local_adjustments=[])
    result = backend.export(session, ExportSettings(format=format_name, quality=90,
        guarantee_hdr_peak=guarantee, output_path=str(tmp_path / "delivery")))
    assert result.accepted is accepted, result.message
    assert result.delivery_notes == []


@pytest.mark.slow
@pytest.mark.parametrize("bit_depth,chroma", [(8, "420"), (10, "422"), (12, "444")])
def test_avif_peak_and_correction_match_the_import_decoder(tmp_path, bit_depth, chroma):
    from hdr_finisher import gainmap_decoders
    from hdr_finisher.binaries import resolve_binary
    from hdr_finisher.exporters import write_avif_gainmap_renditions
    from hdr_finisher.models import ExportSettings

    if not (resolve_binary("avifgainmaputil") and resolve_binary("avifdec")):
        pytest.skip("Bundled AVIF gain-map tools are unavailable.")
    rng = np.random.default_rng(79)
    hdr = rng.uniform(0, 0.4, (261, 35, 3)).astype(np.float32)
    hdr[126:132, 13:19] = [1.75, 0.30, 0.25]
    hdr[-5:, -5:] = [0.4, 1.4, 0.3]
    sdr = np.minimum(hdr, np.float32(0.8))
    avif = tmp_path / "ceiling.avif"
    write_avif_gainmap_renditions(avif, hdr, sdr, ExportSettings(
        format="avif_gain_map", quality=90, avif_bit_depth=bit_depth, avif_chroma_subsampling=chroma,
    ))

    full_hdr, _, _ = gainmap_decoders.decode_avif(avif)
    with gainmap_decoders.avif_delivery_hdr_bands(avif, hdr_ceiling.BAND_ROWS) as (shape, bands):
        assert shape == full_hdr.shape[:2]
        np.testing.assert_array_equal(np.concatenate(list(bands)), full_hdr)

    full = hdr_ceiling.channel_nits(full_hdr)
    ceiling = 600
    compact = hdr_ceiling.decoded_avif_ceiling(avif, ceiling)
    assert compact.peak == float(full.max()) > ceiling
    assert compact.shape == full.shape
    block = hdr_ceiling.BLOCK
    grid = np.empty((-(-shape[0] // block), -(-shape[1] // block)), dtype=np.float32)
    hdr_ceiling._fill_block_maxima(grid, 0, full, ceiling)
    np.testing.assert_array_equal(compact.block_maxima, grid)
    for margin in hdr_ceiling.MARGINS:
        expected, actual = hdr.copy(), hdr.copy()
        hdr_ceiling._correct_bands(expected, full, ceiling, margin)
        hdr_ceiling._correct_bands(actual, compact, ceiling, margin)
        np.testing.assert_array_equal(actual, expected)


def test_a_codec_can_overshoot_despite_input_headroom():
    original = scene(peak_nits=600)
    encode, decode, calls = ringing_codec(overshoot=2.0)
    delivered = hdr_ceiling.encode_within_ceiling(original, 203, encode, decode, 1000)
    assert decode(delivered).max() <= 1000
    assert len(calls) >= 2


@pytest.mark.parametrize("invalid", [float("nan"), float("inf")])
def test_non_finite_decoded_pixels_cannot_pass(invalid):
    with pytest.raises(hdr_ceiling.CeilingError, match="non-finite"):
        hdr_ceiling.encode_within_ceiling(scene(), 203, lambda image: image,
            lambda image: np.full(image.shape[:2], invalid, np.float32), 1000)


def test_the_ceiling_is_the_target_only_while_highlight_compression_is_on():
    from hdr_finisher.models import AdjustmentState
    adjustments = AdjustmentState()
    adjustments.hdr.highlight_compression_target_nits = 1000
    adjustments.hdr.highlight_section_enabled = False
    assert hdr_ceiling.delivery_ceiling_nits(adjustments) == 10000
    adjustments.hdr.highlight_section_enabled = True
    assert hdr_ceiling.delivery_ceiling_nits(adjustments) == 1000


@pytest.mark.slow
@pytest.mark.needs_native_helper
@pytest.mark.parametrize("format_name", ["jpeg_ultrahdr", "avif_gain_map", "jpegxl_hdr"])
@pytest.mark.parametrize("full_size", [False, True])
def test_real_encoders_land_at_or_under_a_bright_edge_peak(tmp_path, format_name, full_size):
    from types import SimpleNamespace
    from pathlib import Path
    from hdr_finisher import hdr_delivery
    from hdr_finisher.capabilities import probe_capabilities
    from hdr_finisher.exporters import build_export_backends
    from hdr_finisher.models import AdjustmentState, ExportSettings
    from helpers.avif_test_settings import agreement_encoding
    backend = build_export_backends(probe_capabilities())[format_name]
    if backend.capability.status.value != "available":
        pytest.skip(backend.capability.detail)
    checker = np.where(np.indices((512, 512)).sum(0)[..., None] % 2, 4000 * NITS, 30 * NITS).astype(np.float32).repeat(3, -1)
    adjustments = AdjustmentState()
    adjustments.hdr.highlight_section_enabled = True
    adjustments.hdr.highlight_compression_target_nits = 1000
    session = SimpleNamespace(session_id="ceiling", image=checker, adjustments=adjustments, hdr_reference_white_nits=203,
        sdr_reference_image=None, local_adjustments=[])
    encoding = agreement_encoding(format_name, quality=90) if full_size else {"format": format_name, "quality": 90}
    result = backend.export(session, ExportSettings(**encoding,
        output_path=str(tmp_path / "edge")))
    assert result.accepted, result.message
    assert hdr_delivery.decoded_hdr_peak_nits(Path(result.output_path), format_name) <= 1000 * (1 + hdr_ceiling.ENCODING_ALLOWANCE)
    from hdr_finisher.color_context import RenderColorContext
    from hdr_finisher.render_cache import SessionRenderCache
    from hdr_finisher.models import ProofArtifactRequest
    from hdr_finisher.proofing import ProofArtifactStore
    import hashlib
    session.color_context = RenderColorContext(203)
    session.render_cache = SessionRenderCache(checker, None, color_context=session.color_context)
    session.denoise = None
    store = ProofArtifactStore()
    try:
        proof = store.create(session, ProofArtifactRequest(adjustments=adjustments,
            **encoding, full_size=full_size, long_edge=256), backend)
        assert hdr_delivery.decoded_hdr_peak_nits(store.artifact(proof.artifact_id).path, format_name) <= 1000 * (1 + hdr_ceiling.ENCODING_ALLOWANCE)
        if full_size:
            assert proof.sha256 == hashlib.sha256(Path(result.output_path).read_bytes()).hexdigest()
    finally:
        store.clear()


@pytest.mark.needs_native_helper
def test_bypassed_highlights_without_explicit_check_still_encode_once(monkeypatch, tmp_path):
    from types import SimpleNamespace
    from hdr_finisher import exporters
    from hdr_finisher.capabilities import probe_capabilities
    from hdr_finisher.models import AdjustmentState, ExportSettings
    assert ExportSettings().guarantee_hdr_peak is False
    backend = exporters.build_export_backends(probe_capabilities())["jpegxl_hdr"]
    if backend.capability.status.value != "available":
        pytest.skip(backend.capability.detail)
    def never(payload):
        raise AssertionError("The peak check ran although the preset did not ask for it.")
    monkeypatch.setattr(exporters, "_decoded_jpegxl_channel_nits", never)
    adjustments = AdjustmentState()
    adjustments.hdr.highlight_section_enabled = False
    adjustments.hdr.highlight_compression_target_nits = 1000
    session = SimpleNamespace(session_id="off", image=scene(4000), adjustments=adjustments, hdr_reference_white_nits=203,
        sdr_reference_image=None, local_adjustments=[])
    result = backend.export(session, ExportSettings(format="jpegxl_hdr", quality=90, output_path=str(tmp_path / "off")))
    assert result.accepted and result.delivery_notes == []


@pytest.mark.slow
@pytest.mark.needs_native_helper
@pytest.mark.parametrize("format_name", ["jpeg_ultrahdr", "avif_gain_map", "jpegxl_hdr"])
def test_compliant_encoded_bytes_do_not_change(monkeypatch, tmp_path, format_name):
    from types import SimpleNamespace
    from pathlib import Path
    from hdr_finisher import exporters
    from hdr_finisher.capabilities import probe_capabilities
    from hdr_finisher.models import AdjustmentState, ExportSettings
    from helpers.avif_test_settings import agreement_encoding
    backend = exporters.build_export_backends(probe_capabilities())[format_name]
    if backend.capability.status.value != "available":
        pytest.skip(backend.capability.detail)
    adjustments = AdjustmentState()
    adjustments.hdr.highlight_section_enabled = True
    adjustments.hdr.highlight_compression_target_nits = 1000
    session = SimpleNamespace(session_id="unchanged", image=scene(600), adjustments=adjustments,
        hdr_reference_white_nits=203, sdr_reference_image=None, local_adjustments=[])
    encoding = agreement_encoding(format_name, quality=90)
    checked = backend.export(session, ExportSettings(**encoding,
        output_path=str(tmp_path / "checked")))
    assert checked.accepted, checked.message
    assert hdr_ceiling.decoded_channel_nits(Path(checked.output_path), format_name).max() <= 1000
    monkeypatch.setattr(exporters, "_peak_ceiling", lambda *args: None)
    unchecked = backend.export(session, ExportSettings(**encoding,
        output_path=str(tmp_path / "unchecked")))
    assert unchecked.accepted, unchecked.message
    assert Path(checked.output_path).read_bytes() == Path(unchecked.output_path).read_bytes()


@pytest.mark.slow
@pytest.mark.needs_native_helper
@pytest.mark.parametrize('target', [203, 600, 1000, 4000])
@pytest.mark.parametrize('mode', ['peak_fit', 'soft_ceiling', 'clip', 'fixed_cap'])
@pytest.mark.parametrize('format_name', ['jpeg_ultrahdr', 'avif_gain_map', 'jpegxl_hdr'])
def test_all_modes_and_targets_remain_exact_after_real_encoding(tmp_path, target, mode, format_name):
    from pathlib import Path
    from types import SimpleNamespace
    from hdr_finisher.capabilities import probe_capabilities
    from hdr_finisher.exporters import build_export_backends
    from hdr_finisher.models import AdjustmentState, ExportSettings
    backend = build_export_backends(probe_capabilities())[format_name]
    if backend.capability.status.value != 'available':
        pytest.skip(backend.capability.detail)
    image = np.broadcast_to(np.linspace(.01, target * NITS * 4, 64, dtype=np.float32)[None, :, None], (16, 64, 3)).copy()
    adjustments = AdjustmentState()
    hdr = adjustments.hdr
    hdr.highlight_section_enabled = True
    hdr.highlight_compression_mode = mode
    hdr.highlight_compression_target_nits = target
    hdr.highlight_compression_start_nits = target * .4
    hdr.highlight_compression_softness = 60
    session = SimpleNamespace(session_id='exact', image=image, adjustments=adjustments,
        hdr_reference_white_nits=203, sdr_reference_image=None, local_adjustments=[])
    result = backend.export(session, ExportSettings(format=format_name, quality=95,
        jpeg_gain_map_scale='full', dithering='off', output_path=str(tmp_path / 'exact')))
    if format_name == 'avif_gain_map' and target == 203:
        # The ISO decoder cannot reconstruct equal-headroom renditions at SDR
        # white. The backend must report safe refusal, not leak its exception.
        assert not result.accepted
        assert 'does not define distinct SDR and HDR renditions' in result.message
        assert list(tmp_path.iterdir()) == []
        return
    assert result.accepted, result.message
    assert float(hdr_ceiling.decoded_channel_nits(Path(result.output_path), format_name).max()) <= target * (1 + hdr_ceiling.ENCODING_ALLOWANCE)


def test_ceiling_retry_closes_source_bands_if_private_copy_fails(monkeypatch, tmp_path):
    pixels = scene()
    source = DeliveryFrame.spill(tmp_path / "delivery.rgb", pixels)
    closed = False
    read_bands = DeliveryFrame.bands

    def track_bands(self, rows):
        nonlocal closed
        try:
            yield from read_bands(self, rows)
        finally:
            closed = True

    def fail_copy(self, bands):
        next(bands)
        assert not closed
        raise OSError("disk full")

    monkeypatch.setattr(DeliveryFrame, "bands", track_bands)
    monkeypatch.setattr(DeliveryFrame, "write", fail_copy)
    with pytest.raises(OSError, match="disk full") as caught:
        hdr_ceiling.encode_within_ceiling(source, 203, lambda frame: frame,
            lambda _: np.full(source.shape[:2], 1100, dtype=np.float32), 1000)
    assert caught.value.__traceback__ is not None
    assert closed
    assert not list(tmp_path.glob("ceiling-*"))
    assert source.path.read_bytes() == pixels.tobytes()


def test_lossless_prediction_matches_real_correction_and_decodes_final_file(tmp_path):
    from hdr_finisher.jxl_prediction import correction_witness, predict_correction, _rounded_nits

    pixels = np.full((131, 259, 3), .1, np.float32)
    pixels[-1, -1] = 1000 * NITS
    frame = DeliveryFrame.spill(tmp_path / "tail.rgb", pixels)
    ceiling = 999.9
    assert correction_witness(pixels, 203, ceiling, lambda: False)
    prediction = predict_correction(frame, 203, ceiling, lambda: False)
    assert prediction is not None
    decoded = []

    def encode(source):
        with source.map("r") as image:
            return image.copy()

    def decode(payload):
        decoded.append(payload)
        return _rounded_nits(payload, 203)

    normal = hdr_ceiling.encode_within_ceiling(frame, 203, encode, decode, ceiling)
    assert len(decoded) == 2
    decoded.clear()
    fast = hdr_ceiling.encode_within_ceiling(frame, 203, encode, decode, ceiling, predicted_first=prediction)
    assert len(decoded) == 1 and decoded[0] is fast
    np.testing.assert_array_equal(fast, normal)
    np.testing.assert_array_equal(encode(frame), pixels)


def test_prediction_miss_never_authorises_an_unchecked_encode(tmp_path):
    from concurrent.futures import CancelledError
    from hdr_finisher.jxl_prediction import correction_witness, predict_correction
    frame = DeliveryFrame.spill(tmp_path / "grey.rgb", scene(100))
    with pytest.raises(CancelledError):
        predict_correction(frame, 203, 1000, lambda: True)
    assert not correction_witness(scene(100), 203, 1000, lambda: False)
    encode, decode, calls = ringing_codec()
    delivered = hdr_ceiling.encode_within_ceiling(scene(), 203, encode, decode, 1000,
        predicted_first=hdr_ceiling._DecodedCeiling((96, 128), 999, np.ones((6, 8), np.float32)))
    assert len(calls) >= 2 and decode(delivered).max() <= 1000
