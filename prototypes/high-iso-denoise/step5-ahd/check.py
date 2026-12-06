"""CPU behavior checks for the AHD vote and stacked tile."""

from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

import ahd
from review import cv2, diag, np, render_base, step1


def check_demosaic(libraries):
    random = np.random.default_rng(50786)
    h, w = 141, 149
    iy, ix = np.indices((h, w))
    mosaic = np.rint(random.normal(-3, 20, (h, w))).astype(np.float32)
    mosaic[:, 74:] += 500
    lab = np.array([[.6, .3, .1], [.2, .7, .1], [.02, .1, .88]], dtype=np.float32)
    raw = (mosaic + 200).astype(np.uint16)
    black = np.full((2, 2), 200, np.float32)
    confidence = libraries[ahd.CONFIDENCE]
    quiet, noisy, blurred = (np.tile(np.array([0., v], dtype=np.float32), (4, 1))
                              for v in (0, 200, 1e12))

    for yr, xr in np.ndindex(2, 2):
        cfa = np.roll(np.array([[0, 1], [1, 2]], dtype=np.int32), (yr, xr), (0, 1)).copy()
        stock, novote, candidate, high, low = (np.empty((h, w, 3), np.float32) for _ in range(5))
        for fn, out in ((libraries[ahd.STOCK], stock), (libraries[ahd.NOVOTE], novote),
                        (ahd.bind(confidence, blurred), high), (ahd.bind(confidence, noisy), candidate),
                        (ahd.bind(confidence, quiet), low)):
            assert fn(mosaic, h, w, cfa, lab, out) == 0
        # Astra's no-vote control is the infinite-noise limit, not a
        # different demosaicer. Borders and measured CFA values are intact.
        np.testing.assert_array_equal(high, novote)
        np.testing.assert_array_equal(candidate[iy, ix, cfa[iy % 2, ix % 2]], mosaic)
        for side in (np.s_[:5], np.s_[-5:], np.s_[:, :5], np.s_[:, -5:]):
            np.testing.assert_array_equal(candidate[side], stock[side])
        assert np.min(candidate) < 0
        assert np.all(candidate >= np.minimum(stock, novote) - 1e-5)
        assert np.all(candidate <= np.maximum(stock, novote) + 1e-5)
        assert np.any(np.abs(stock - novote) > 1)
        assert np.count_nonzero((candidate != stock) & (candidate != novote)) > 100
        edge = np.s_[10:-10, 73:75]
        assert np.count_nonzero(novote[edge] != stock[edge]) > 5
        np.testing.assert_array_equal(low[edge], stock[edge])

        # Actual app library agrees with the freshly compiled timing control.
        np.testing.assert_array_equal(ahd.signed_raw.demosaic(raw, cfa, black, lab), stock)
        with patch.object(ahd.signed_raw, "_library",
                          return_value=SimpleNamespace(signed_ahd=ahd.bind(confidence, noisy))):
            np.testing.assert_array_equal(ahd.signed_raw.demosaic(raw, cfa, black, lab, rows=32), candidate)


def check_pipeline():
    rng = np.random.default_rng(5270)
    frame = rng.normal(.006, .002, (1024, 1024, 3)).astype(np.float32)
    frame[480:483, 462:465] -= .015
    model = step1.ad.AdaptiveNoiseModel(.0008, 3.5e-6, 0., ((.8, .4, .2, .1, .05),) * 3)
    rect = (413, 430, 114, 108)
    a = render_base(frame, rect, model)
    b = render_base(frame, (395, 414, 150, 140), model)
    np.testing.assert_allclose(a, b[16:124, 18:132], rtol=0, atol=2e-7)
    from review import SMOOTH, pits

    pre_cleanup = pits.render(frame, rect, pits.Trial(step1.Variant(SMOOTH, model), guide=True))
    np.testing.assert_allclose(a @ diag.LUMA, pre_cleanup @ diag.LUMA, rtol=0, atol=2e-7)
    assert np.isfinite(a).all()


if __name__ == "__main__":
    cv2.setNumThreads(1)
    with TemporaryDirectory(prefix="step5-ahd-") as scratch:
        check_demosaic(ahd.build(Path(scratch)))
    check_pipeline()
    print("Passed signed CFA and border identity, full/no-vote limits, continuous blend, edge protection, strip seams and base tile agreement.")
