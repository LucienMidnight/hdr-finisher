"""Focused image-behaviour checks for the offline grain pass."""

import unittest

from grain_trial import SIZES, apply, cv2, diag, field, local_sigma, np, seam_check, split, step1
from review_page import fit_size


MODEL = step1.ad.AdaptiveNoiseModel(.005, .00005, .001, ((1.,)*5,)*3)


class GrainChecks(unittest.TestCase):
    def test_off_returns_the_original_even_without_other_inputs(self):
        rgb = np.zeros((4, 5, 3), dtype=np.float32)
        self.assertIs(apply(rgb, None, None, None, None, 0), rgb)

    def test_grain_is_native_and_signed_neutral(self):
        rect = (5, 11, 329, 257)
        frame = np.full((280, 340, 3), .002, dtype=np.float32)
        rgb = np.zeros((257, 329, 3), dtype=np.float32)
        for size in SIZES:
            grain = apply(rgb, frame, rect, MODEL, size, .7)
            self.assertTrue(np.isfinite(grain).all())
            self.assertTrue((grain < 0).any())
            self.assertTrue((grain > 0).any())
            np.testing.assert_array_equal(grain[..., 0], grain[..., 1])
            np.testing.assert_array_equal(grain[..., 1], grain[..., 2])
            np.testing.assert_allclose(grain @ split.CHROMA.T, 0, atol=5e-9)
            np.testing.assert_array_equal(grain, apply(rgb, frame, rect, MODEL, size, .7))
            self.assertFalse(np.array_equal(grain, apply(rgb, frame, rect, MODEL, size, .7, seed=73)))

    def test_overlap_and_two_axis_seams_at_physical_edges(self):
        # Odd sensor dimensions and crop offsets, with varying variance.
        rng = np.random.default_rng(925)
        frame = rng.uniform(-.03, .2, (265, 263, 3)).astype(np.float32)
        for rect in ((3, 5, 260, 260), (0, 0, 253, 251)):
            x, y, w, h = rect
            for size in SIZES:
                checks = seam_check(frame[y:y+h, x:x+w], frame, rect, MODEL, size, .49)
                self.assertTrue(all(test["bit_exact"] for test in checks.values()), checks)

    def test_sigma_follows_the_fitted_variance(self):
        rect = (4, 4, 128, 128)
        dark = np.full((136, 136, 3), .01, dtype=np.float32)
        bright = np.full_like(dark, .7)
        a, b = (local_sigma(v, rect, MODEL) for v in (dark, bright))
        expected_a, expected_b = (np.sqrt(MODEL.c*y*y + MODEL.a*y + MODEL.b) for y in (.01, .7))
        np.testing.assert_allclose(a, expected_a, rtol=2e-6)
        np.testing.assert_allclose(b, expected_b, rtol=2e-6)

    def test_sized_noise_is_zero_centred_and_drops_at_fit(self):
        rect = (161, 71, 512, 512)
        fit_rms = []
        for size, low, high in ((2, 2.15, 2.55), (3, 2.75, 3.25), (5, 4.6, 5.5)):
            grain = field(rect, size)
            self.assertLess(abs(float(grain.mean())), .005)
            self.assertAlmostEqual(diag.rms(grain), 1., delta=.05)
            self.assertTrue(low < diag.median_wavelength(grain) < high)
            fit = fit_size(grain)[8:-8, 8:-8]
            fit_rms.append(diag.rms(fit))
        self.assertTrue(fit_rms[0] < fit_rms[1] < fit_rms[2] < .5, fit_rms)


if __name__ == "__main__":
    cv2.setNumThreads(1)
    unittest.main()
