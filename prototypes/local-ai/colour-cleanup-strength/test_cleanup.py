"""Targeted result checks for the offline prototype only."""
import unittest

from cleanup import RUNGS, ca, cv2, frame, invariant, lift_views, np, process, rd
from inputs import scratch
import native


class CleanupTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cv2.setNumThreads(1)

    def fixture(self):
        rng = np.random.default_rng(61302)
        h, w = 397, 516
        y, x = np.indices((h, w), dtype=np.float32)
        y /= h
        x /= w
        light = (.02 + .04 * y) * np.where(x < .55, .8, 1.2)
        c = np.stack((.27 * (x >= .55) + .017 * np.sin(x*31), .16*y + .014*np.cos(y*26)), axis=-1)
        rgb = (light[..., None] * (1 + c @ ca.CHROMA)).astype(np.float32)
        rgb += rng.normal(0., .001, rgb.shape).astype(np.float32)
        rgb[34:51, 27:63, 2] = -.001
        rgb[180:183, 140:143] += [.009, -.006, 0.]
        return rgb

    def test_colour_guard_and_full_reference(self):
        rgb = self.fixture()
        slow = list(process(rgb, (4, 12), tuple(RUNGS.values()), False))
        fast = list(process(rgb, (4, 12), tuple(RUNGS.values()), True))
        original = ca.resolve(rgb, ca.Settings(**rd.CASE["cleanup"]), origin=(4, 12))
        np.testing.assert_array_equal(slow[0], original)
        for reference, candidate in zip(slow, fast, strict=True):
            invariant(rgb, candidate)
            np.testing.assert_allclose(reference, candidate, atol=2e-7, rtol=0)
        self.assertGreater(float(np.max(np.abs(fast[0] - fast[-1]))), .0001)

    def test_lift_corner_views_are_the_same_neighbours(self):
        coarse = np.arange(5*7, dtype=np.float32).reshape(5, 7)
        for shape, offset in [((37, 53), (0, 0)), ((33, 49), (4, 4)), ((40, 56), (0, 0))]:
            for expected, actual in zip(ca.split.neighbours(shape, coarse, 8, offset),
                                        lift_views(coarse, 8, offset, shape), strict=True):
                np.testing.assert_array_equal(coarse[expected[0]], actual)

    def test_no_bleed_across_a_clean_constant_brightness_colour_edge(self):
        # Equal scene brightness on both sides so protection has to see color.
        rgb = np.zeros((192, 274, 3), np.float32) + .045
        rgb[:, :136] = ca.zero_y(rgb[:, :136], np.full((192, 136, 2), (.024, .009), np.float32))
        rgb[:, 136:] = ca.zero_y(rgb[:, 136:], np.full((192, 138, 2), (-.013, -.020), np.float32))
        strongest = RUNGS["Rung 3"]
        candidate = next(process(rgb, (0, 0), (strongest,), True))
        invariant(rgb, candidate)
        np.testing.assert_allclose(rgb, candidate, atol=1e-7, rtol=0)

    def test_tiled_strongest_has_no_join_against_full_reference(self):
        small = self.fixture()
        rgb = np.tile(small, (3, 3, 1))[:1063, :1057].copy()
        strongest = RUNGS["Rung 3"]
        want = next(process(rgb, (0, 0), (strongest,), True))
        with scratch() as folder:
            source = rd.DeliveryFrame.spill(folder / "in.rgb", rgb)
            dest = rd.DeliveryFrame(folder / "out.rgb", rgb.shape)
            frame(source, {strongest: dest}, workers=2)
            with dest.map("r") as got:
                np.testing.assert_allclose(want, got, atol=2e-7, rtol=0)


if __name__ == "__main__":
    import sys
    use_c = "--native" in sys.argv
    if use_c:
        sys.argv.remove("--native")
    with native.enabled(use_c):
        result = unittest.main(exit=False).result
    raise SystemExit(0 if result.wasSuccessful() else 1)
