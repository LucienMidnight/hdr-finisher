"""CPU-only behavior checks for the Step 4 neutral pass and tile adapter."""

from pits import BOTH, GUIDE, PIT, WWM, pit_delta, split, step1, guide_y, render
from review import trials, EV0, MILD, CURRENT
import cv2
import numpy as np


def main():
    cv2.setNumThreads(1)
    random = np.random.default_rng(5270)
    model = step1.ad.AdaptiveNoiseModel(.0008, 3.5e-6, 0.,
                                        ((.8, .4, .2, .1, .05),) * 3)
    fit = ((.4, .6), (.2, .8))
    recipes = trials(model, fit)
    rgb = random.normal(.005, .002, (784, 784, 3)).astype(np.float32)
    rgb[360:362, 350:352] -= .020
    rect = (311, 309, 96, 109)
    for k in (CURRENT, EV0, MILD):
        a = render(rgb, rect, recipes[k])
        b = step1.render(rgb, rect, recipes[k].base)
        np.testing.assert_array_equal(a, b)
    for base, variant in ((EV0, PIT), (GUIDE, BOTH), (MILD, WWM+PIT), (WWM+GUIDE, WWM+BOTH)):
        full0, wave0, _ = render(rgb, rect, recipes[base], stages=True)
        full1, wave1, delta = render(rgb, rect, recipes[variant], stages=True)
        assert np.max(delta) > 0
        assert np.min(delta) == 0
        np.testing.assert_allclose(wave1 - wave0, np.repeat(delta[..., None], 3, axis=2),
                                   rtol=0, atol=2e-8)
        np.testing.assert_allclose(wave1 @ split.CHROMA.T, wave0 @ split.CHROMA.T, rtol=0, atol=2e-8)
        np.testing.assert_allclose(full1 @ split.LUMA - full0 @ split.LUMA, delta, rtol=0, atol=3e-8)
    for k in (BOTH, WWM+BOTH):
        big = render(rgb, (293, 291, 134, 143), recipes[k])
        np.testing.assert_allclose(render(rgb, rect, recipes[k]), big[18:127, 18:114],
                                   rtol=0, atol=2e-7)

    y = np.full((96, 96), .001, np.float32)
    y[20, 20] = -.005  # Isolated dark dip remains signed after partial shrink.
    y[20, 40] = .007
    y[42, 38:43] = -.005
    y[np.arange(42, 47), np.arange(60, 65)] = -.005
    y[63:93, 4:25] = .065
    y[76, 14] = .002  # Dark lash against a bright surround.
    delta = pit_delta(y, model)
    assert 0 < delta[20, 20] < -y[20, 20]
    assert delta[20, 40] == delta[42, 40] == delta[44, 62] == delta[76, 14] == 0
    ys = np.full_like(y, .001)
    ys[20, 20], ys[20, 40] = -.002, .004
    stock, coarse = guide_y(ys, False), guide_y(ys, True)
    assert 0 < coarse[20, 40] - coarse[20, 20] < stock[20, 40] - stock[20, 20]
    print("Passed stock/Step 1 identity, tile alignment, signed neutral lift, variance and detail guards")


if __name__ == "__main__":
    main()
