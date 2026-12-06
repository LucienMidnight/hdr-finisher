"""Known-truth checks for the research pass (run with the project venv)."""
import unittest

import run as review
import gate

np, cv2, diag, ca = review.np, review.cv2, review.diag, gate.ca


def scene(shape, y, c):
    return ca.zero_y(np.broadcast_to(y[..., None], (*shape, 3)).copy(),
                     c.astype(np.float32) * y[..., None])


class ColourCleanupChecks(unittest.TestCase):
    def test_flat_shadow_and_real_edge(self):
        size = (512, 576)
        rng = np.random.default_rng(4819)
        y = .009 + rng.normal(0, .0012, size).astype(np.float32)
        clouds = rng.normal(0, .115, (64, 72, 2)).astype(np.float32)
        clouds = cv2.resize(clouds, size[::-1], interpolation=cv2.INTER_CUBIC)
        c = clouds + rng.normal(0, .035, (*size, 2)).astype(np.float32)
        c[:, :288, 0] += .25
        c[:, 288:, 0] -= .25
        frame = scene(size, y, c)
        output, = gate.tile(frame, (0, 0), (0, 0, size[1], size[0]))
        original = frame[:, :200]
        cleaned = output[:, :200]
        self.assertLess(diag.noise_metrics(cleaned)["broad_colour"],
                        .65 * diag.noise_metrics(original)["broad_colour"])
        channel = (output @ ca.CHROMA.T)[..., 0]
        self.assertGreater(float((channel[24:-24, 284] - channel[24:-24, 291]).mean()), .0025)
        np.testing.assert_allclose(output @ ca.LUMA, frame @ ca.LUMA, rtol=2e-7, atol=2e-7)

    def test_multiplier_stops_adding_luma_grain_to_smooth_chroma(self):
        size = (352, 368)
        rng = np.random.default_rng(627)
        y = (.13 + rng.normal(0, .012, size)).astype(np.float32)
        # Ground-truth smooth opponent colour with realistic brightness grain.
        rgb = ca.zero_y(np.repeat(y[..., None], 3, axis=-1),
                        np.broadcast_to(np.array([.052, -.043], np.float32), (*size, 2)))
        rect = (0, 0, size[1], size[0])
        approved, = gate.approved()[2](rgb, (0, 0), rect, ("Level 1",))
        test, = gate.tile(rgb, (0, 0), rect, fix_gate=False, smooth_dd=False)
        np.testing.assert_array_equal(test, approved)
        fixed, = gate.tile(rgb, (0, 0), rect)
        fine = lambda frame: diag.noise_metrics(frame)["fine_colour"]
        self.assertGreater(fine(approved), 1e-3)
        self.assertLess(fine(fixed), .6 * fine(approved))
        np.testing.assert_allclose(fixed @ ca.LUMA, rgb @ ca.LUMA, rtol=2e-7, atol=2e-7)

    def test_padding_preserves_tile_origin_and_signed_values(self):
        size = (940, 974)
        rng = np.random.default_rng(303)
        rgb = rng.normal(.007, .008, (*size, 3)).astype(np.float32)
        x, y, right, bottom = 450, 437, 533, 523
        levels = (1, 2, 3)
        margin = gate.halo(levels)
        x0, y0 = x - margin, y - margin
        padded = rgb[y0:bottom+margin, x0:right+margin]
        original = rgb[y:bottom, x:right]
        whole = gate.tile(rgb, (0, 0), (x, y, right, bottom), levels)
        small = gate.tile(padded, (y0, x0), (margin, margin, right-x0, bottom-y0), levels)
        for a, b in zip(whole, small, strict=True):
            np.testing.assert_allclose(a, b, rtol=0, atol=2e-6)
            np.testing.assert_allclose(a @ ca.LUMA, original @ ca.LUMA, rtol=2e-7, atol=2e-7)
            self.assertTrue((a[original >= 0] >= 0).all())
            self.assertTrue((a @ ca.LUMA < 0).any())


if __name__ == "__main__":
    cv2.setNumThreads(1)
    unittest.main()
