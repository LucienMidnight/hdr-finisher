"""Known-truth chroma checks, plus exact luma and processing-window checks."""
from contextlib import nullcontext
import sys
import unittest

from dedicated import LEVELS, halo, tile
from run_levels import preview_bench
from study import ca, cv2, native, np, old, rd
from test_levels import scene


def noisy_edge():
    h, w = 400, 512
    rng = np.random.default_rng(4684)
    y = (.10 + rng.normal(0, .003, (h, w))).astype(np.float32)
    x, t = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    # Two surfaces meet with no brightness step. A pinned broad cloud and
    # fine noise sit on both sides, in the same opponent coordinates.
    true = np.stack((.20 * np.where(x < 256, 1., -1.), .10*np.ones_like(x)), axis=-1)
    c = true + np.stack((.025*np.sin(x / 32 + t/19), .035*np.cos(x/41 - t/21)), axis=-1)
    c += rng.normal(0, .012, size=c.shape)
    rgb = ca.zero_y(np.repeat(y[..., None], 3, axis=-1),
                    (c * y[..., None]).astype(np.float32))
    return rgb, true


class Checks(unittest.TestCase):
    def test_chroma_noise_and_equal_luma_edge(self):
        rgb, true = noisy_edge()
        bounds = (0, 0, rgb.shape[1], rgb.shape[0])
        interior = np.s_[70:-70, 70:190]
        def coordinates(p):
            return (p @ ca.CHROMA.T) / (p @ ca.LUMA)[..., None]
        def errors(p):
            c = coordinates(p) - true
            smooth = cv2.GaussianBlur(c, (0, 0), 6)
            rms = lambda a: np.sqrt(np.mean(a[interior]**2))
            return rms(c - smooth), rms(smooth)
        a, b = errors(rgb)
        for p in tile(rgb, (0, 0), bounds, LEVELS):
            old.invariant(rgb, p)
            fine, broad = errors(p)
            self.assertLess(fine, .2*a)
            self.assertLess(broad, .72*b)
            C = coordinates(p)[70:-70, :, 0]
            self.assertGreater(float(C[:, 251].mean() - C[:, 259].mean()), .27)

    def test_tiled_equals_same_native_window(self):
        p = scene((896, 984))
        r = (501, 477, 583, 564)
        outer = rd.padded(r, p.shape, halo(LEVELS))
        wide = tile(p, (0, 0), r, LEVELS)
        small = tile(rd.crop(p, outer), (outer[1], outer[0]), rd.local(r, outer), LEVELS)
        for a, b in zip(wide, small, strict=True):
            np.testing.assert_allclose(a, b, atol=2e-6, rtol=0)

    def test_constant_colour_and_real_grain(self):
        rgb, _ = noisy_edge()
        y = rgb @ ca.LUMA
        same = ca.zero_y(np.repeat(y[..., None], 3, axis=-1),
                         y[..., None] * np.array([.19, .1], np.float32))
        for p in tile(same, (0, 0), (0, 0, y.shape[1], y.shape[0]), LEVELS):
            old.invariant(same, p)
            np.testing.assert_allclose(same, p, atol=2e-6, rtol=0)

    def test_benchmark_paths_update_sdr_image(self):
        from hdr_finisher.models import AdjustmentState
        rgb = scene((96, 112))
        state = AdjustmentState()
        p = preview_bench((rgb, rgb, rgb, rgb), state, None, frame_shape=rgb.shape)
        self.assertEqual(p["display_shape"], rgb.shape)
        self.assertEqual(p["display_crossfade_vs_exact"]["max_sdr_code"], 0)
        self.assertGreater(p["exact_mix_grade_encode"]["median_ms"], 0)


if __name__ == "__main__":
    cv2.setNumThreads(1)
    second = "--native" in sys.argv
    if second:
        sys.argv.remove("--native")
    with native() if second else nullcontext():
        unittest.main()
