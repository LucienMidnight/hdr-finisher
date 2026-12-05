"""Output-focused tests, no RAW I/O or app startup."""
from contextlib import nullcontext
import sys
import unittest

from study import ca, cv2, native, np, old, rd
from protection import BEFORE, HALO, LEVELS, allowance, guides, tile
from run_levels import mix, skin_metrics


def scene(shape=(832, 896)):
    y, x = np.indices(shape, dtype=np.float32)
    rng = np.random.default_rng(2019)
    c = np.stack((
        .018 * np.sin(x/19 + y/8) + .026 * np.cos(x/29 - y/11) + .030*(x > 520),
        .012 * np.sin(y/16) + .07 * np.exp(-((x-422)**2 + (y-387)**2)/90**2),
    ), axis=-1)
    c += rng.normal(0, .005, size=c.shape).astype(np.float32)
    base = np.broadcast_to(.055 + .02*(y > 461)[..., None], (*shape, 3)).copy().astype(np.float32)
    return ca.zero_y(base, np.float32(.055) * c.astype(np.float32))


class Checks(unittest.TestCase):
    def test_round3_reference(self):
        p = old.fast_specks(scene((296, 328)))
        r = (13, 19, 312, 275)
        expected, = old.process(p, (4, 12), (old.RUNGS["Rung 3"],), True, target=r, specks_done=True)
        actual, = tile(p, (4, 12), r, (BEFORE,))
        np.testing.assert_allclose(expected, actual, atol=2e-6, rtol=0)

    def test_native_window_and_luma(self):
        p = scene()
        r = (307, 309, 625, 543)
        outer = rd.padded(r, p.shape, HALO)
        outputs = tile(p, (0, 0), r, LEVELS)
        window = tile(rd.crop(p, outer), (outer[1], outer[0]), rd.local(r, outer), LEVELS)
        previous = rd.crop(p, r)
        for full, sub in zip(outputs, window, strict=True):
            np.testing.assert_allclose(full, sub, atol=2e-6, rtol=0)
            old.invariant(rd.crop(p, r), full)
            self.assertGreater(float(np.max(np.abs(previous - full))), 1e-5)
            previous = full

    def test_same_hue_noise_and_real_colour(self):
        shape = 352, 352
        rng = np.random.default_rng(601)
        x = np.indices(shape, dtype=np.float32)[1]
        y = .10 + np.zeros(shape, np.float32)
        ambient = .19 + rng.normal(0, .004, shape).astype(np.float32)
        near = np.stack([ambient, np.zeros_like(ambient)], axis=-1)
        sloped = near.copy()
        sloped[:, :, 0] += np.float32(.0005) * (x - 176)
        rx = np.repeat(y[..., None], 3, axis=-1)
        a, b = (ca.coordinates(ca.zero_y(rx, c * np.float32(.10))) for c in (near, sloped))
        for (_, pa, fa), (_, pb, fb) in zip(guides(a, (0, 0)), guides(b, (0, 0)), strict=True):
            qa, qb = (allowance(ft, pl[5])[10:-10, 10:-10].mean()
                      for ft, pl in ((fa, pa), (fb, pb)))
            self.assertGreater(float(qa), .85, "flat colour with grain remains eligible")
            self.assertLess(float(qb), .55, "luma-matched coherent colour slope is protected")

    def test_slider_knots_and_invariants(self):
        p = scene((192, 256))
        r = (0, 0, 256, 192)
        k = p, *tile(p, (0, 0), r, LEVELS)
        for i, image in enumerate(k):
            self.assertIs(mix(k, i), image)
        for i in (.09, 1.52, 2.95):
            f = mix(k, i)
            old.invariant(p, f)
            np.testing.assert_allclose(f, k[int(i)]*(1-i%1) + k[int(i)+1]*(i%1), atol=1e-7, rtol=0)

    def test_skin_metric_zero(self):
        p = scene((150, 160))
        numbers = skin_metrics(p, p)
        self.assertEqual(0, numbers["delta_e2000"]["p95"])
        self.assertEqual(0, numbers["delta_c_abs"]["mean"])
        self.assertEqual(0, numbers["delta_h_ab"]["mean"])


if __name__ == "__main__":
    cv2.setNumThreads(1)
    second = "--native" in sys.argv
    if second:
        sys.argv.remove("--native")
    with native() if second else nullcontext():
        unittest.main()
