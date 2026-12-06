"""Check the signed development and edge corrections on controlled inputs."""

from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

import clamp
import edges

np, cv2, step5 = edges.np, edges.cv2, edges.step5
ahd, split = step5.ahd, edges.split


def check_ahd(libraries):
    h, w = 108, 112
    y, x = np.indices((h, w))
    colours = np.full((h, w, 3), (100., 250., 150.), dtype=np.float32)
    colours[x > 56] = (540., 1900., 1910.)
    colours[:, 29] += 1200  # Very thin, supported brightness stroke.
    colours[:, 39:41] += 1200
    colours[:8] -= 300  # Keep below-black RAW transport signed.
    lab = np.array([[.6, .3, .1], [.2, .7, .1], [.02, .1, .88]], dtype=np.float32)
    fit = np.array([0., 16.] * 3 + [1 / 16000] * 3, np.float32)
    high_noise = np.array([0., 1e12] * 3 + [1 / 16000] * 3, np.float32)
    black = np.full((2, 2), 200., np.float32)
    for phase_y, phase_x in np.ndindex(2, 2):
        cfa = np.roll(np.array([[0, 1], [1, 2]], np.int32), (phase_y, phase_x), (0, 1)).copy()
        sampled = cfa[y % 2, x % 2]
        mosaic = colours[y, x, sampled]
        stock, candidate, quiet_gate = (np.empty_like(colours) for _ in range(3))
        for fn, output in ((libraries["stock"], stock),
                           (ahd.bind(libraries["clamp"], fit), candidate),
                           (ahd.bind(libraries["clamp"], high_noise), quiet_gate)):
            assert fn(mosaic, h, w, cfa, lab, output) == 0
        np.testing.assert_array_equal(quiet_gate, stock)
        np.testing.assert_array_equal(candidate[y, x, sampled], mosaic)
        for border in (np.s_[:5], np.s_[-5:], np.s_[:, :5], np.s_[:, -5:]):
            np.testing.assert_array_equal(candidate[border], stock[border])
        np.testing.assert_array_equal(candidate[10:-10, 27:32], stock[10:-10, 27:32])
        np.testing.assert_array_equal(candidate[10:-10, 37:43], stock[10:-10, 37:43])
        assert np.min(candidate) < 0
        assert np.any(candidate[10:-10, 53:60] != stock[10:-10, 53:60])
        raw = (mosaic + 200).astype(np.uint16)
        # Below-black integer values still need to be representable in the
        # unsigned storage passed to the app's black-subtraction step.
        assert np.all(mosaic + 200 >= 0)
        np.testing.assert_array_equal(ahd.signed_raw.demosaic(raw, cfa, black, lab), stock)
        with patch.object(ahd.signed_raw, "_library",
                          return_value=SimpleNamespace(signed_ahd=ahd.bind(libraries["clamp"], fit))):
            result = ahd.signed_raw.demosaic(raw, cfa, black, lab, rows=32)
        np.testing.assert_array_equal(result, candidate)


def check_wavelet():
    rng = np.random.default_rng(70786)
    flat = rng.normal(.004, .0006, (530, 534, 3)).astype(np.float32)
    model = edges.ad.AdaptiveNoiseModel(.0008, 3.5e-6, 0., ((.8, .4, .2, .1, .05),) * 3)

    def wave(frame, **options):
        return edges.wavelet(frame, model, step5.SMOOTH, None, **options)[0]

    guide = edges.pits.guide_y(flat @ split.LUMA, True)
    with patch.object(split, "_variance", lambda _y, fit: edges.pits.STOCK_VARIANCE(guide, fit)):
        control = split.wavelet(flat, model, step5.SMOOTH, None)[0]
    np.testing.assert_array_equal(wave(flat), control)
    np.testing.assert_array_equal(wave(flat, keep=True, zero_y=True), control)

    frame = flat.copy()
    frame[123:424, 260:393] += (.005, .036, .103)
    base, keep, zero = wave(frame), wave(frame, keep=True), wave(frame, zero_y=True)
    assert np.max(np.abs(keep - base)) > 1e-4
    assert np.max(np.abs(zero - base)) > 1e-4
    # Projecting coarse chroma into the zero-Y plane changes only the
    # neutral component. Chroma coordinates stay within float32 roundoff.
    np.testing.assert_allclose((zero - base) @ split.CHROMA.T, 0, atol=2e-8)
    np.testing.assert_array_equal(zero[:, :120], base[:, :120])
    for name in (edges.CHROMA_KEEP, edges.ZERO_Y, edges.ALL):
        small = edges.render(frame, (216, 183, 112, 110), model, name)
        large = edges.render(frame, (188, 157, 160, 166), model, name)
        np.testing.assert_allclose(small, large[26:136, 28:140], rtol=0, atol=2e-7)
        assert np.isfinite(small).all()


if __name__ == "__main__":
    cv2.setNumThreads(1)
    with TemporaryDirectory(prefix="step7-edges-") as scratch:
        check_ahd(clamp.build(Path(scratch)))
    check_wavelet()
    print("Passed signed Bayer, border and strip identity, thin-stroke preservation, low-SNR bypass, stock wavelet agreement, projection and crop seams.")
