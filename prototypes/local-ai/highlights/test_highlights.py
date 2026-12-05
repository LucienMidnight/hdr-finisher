"""Small behaviour tests for the experiment, not the app test suite."""
import json
from types import SimpleNamespace
import unittest

from lab import np
from classifier import SAFETY, class_counts, classify, expand, normalized
from measure import native_error, outside_changes, seam, synthetic_cap
from methods import cores, local_ratio, masked_edge
from run import CASES


class TestHighlights(unittest.TestCase):
    def setUp(self):
        self.cfg = json.loads(CASES.read_text(encoding='utf-8'))
        self.metadata = SimpleNamespace(raw_pattern=np.array([[0, 1], [3, 2]]),
            raw_channel_to_rgb=np.array([0, 1, 2, 1]), as_shot_wb=np.ones(3),
            raw_black_level=np.array([50., 100., 150., 200.]),
            raw_white_level=np.array([1050., 2100., 3150., 4200.]))

    def test_black_and_each_white_level_meaningfully_change_result(self):
        sensor = np.array([[0, 2100], [4200, 3150]], np.uint16)
        values = normalized(sensor, self.metadata)
        np.testing.assert_allclose(values, [[-.05, 1], [1, 1]], atol=1e-7)
        hidden = synthetic_cap(sensor, self.metadata, .76)
        self.assertEqual(hidden[0, 0], 0)
        self.assertTrue((normalized(hidden, self.metadata).ravel()[1:] >= .76).all())
        np.testing.assert_allclose(normalized(hidden, self.metadata).ravel()[1:], .76, atol=.001)

    def test_both_green_phases_and_reliable_vs_large_core(self):
        norm = np.full((112, 112), .60, np.float32)
        scene = np.zeros((112, 112, 3), np.float32)
        scene[5, 5] = 1.2
        norm[10, 10] = 1       # B: one red
        norm[10, 16] = norm[11, 17] = norm[10, 17] = 1  # C: R, B, one G; other G survives
        norm[24:28, 24:28] = 1 # D: compact, reliable matched ring
        norm[64:102, 64:102] = 1 # E: too large, even with matched donors
        classes, peak, sites, all_cores, _ = classify(norm, self.metadata, scene, self.cfg['classifier'])
        self.assertEqual([classes[2, 2], classes[5, 5], classes[5, 8], classes[12, 12], classes[32, 32]],
                         [1, 2, 3, 4, 5])
        self.assertEqual(class_counts(classes)['C']['area_px'], 4)
        self.assertEqual(class_counts(classes)['D']['area_px'], 16)
        self.assertEqual(len(all_cores), 2)
        self.assertNotEqual(sites[1]['sites'], sites[2]['sites'])
        base = np.dstack((norm * 1.3, norm, norm*.8))
        for key, code in [('neutral', 4), ('gradient', 4), ('rolloff', 5)]:
            result, footprint = cores(base, classes, peak, self.cfg['methods'], self.cfg['classifier'], key)
            self.assertTrue(np.array_equal(footprint, expand(classes == code)))
            self.assertEqual(outside_changes(result, base, footprint), 0)
            self.assertGreater(np.count_nonzero(result != base), 0)

    def test_ratio_estimates_only_hidden_channel(self):
        norm = np.full((28, 28), .5, np.float32)
        norm[::2, ::2] = .6
        norm[14, 15] = norm[15, 14] = norm[15, 15] = .7
        norm[14, 14] = .76
        b = np.zeros((14, 14), bool)
        b[7, 7] = True
        base = np.full(norm.shape, 500, np.uint16)
        result, diagnostics = local_ratio(base, norm, base, self.metadata, b, .76, self.cfg['methods'])
        self.assertEqual(diagnostics['donor_gate_sites'], 1)
        self.assertGreater(result[14, 14], 810)
        self.assertEqual(int(np.count_nonzero(result != base)), 1)

    def test_signed_exact_and_identity_seam(self):
        rng = np.random.default_rng(1)
        base = rng.uniform(.05, .4, (96, 96, 3)).astype(np.float32)
        base[0, 0] = [-0., -.02, .0]
        cells = np.zeros((48, 48), bool)
        cells[21:24, 21:24] = True
        result, foot = masked_edge(base, base*2, cells, self.cfg['methods'], self.cfg['measurement'])
        self.assertEqual(outside_changes(result, base, foot), 0)
        self.assertGreater(outside_changes(result, base, ~foot), 0)
        self.assertTrue(np.signbit(result[0, 0, 0]))
        screen = seam(base, base, foot, self.cfg['measurement'])
        self.assertEqual(screen['0']['highpass_ratio'], 1.)
        self.assertTrue(screen['-3']['historical_screen_pass'])
        self.assertIsNone(seam(base, base, np.zeros_like(foot), self.cfg['measurement']))

    def test_truth_fails_an_intentionally_bad_guess(self):
        truth = np.full((16, 16), .9, np.float32)
        mask = np.zeros(truth.shape, bool)
        mask[::2, ::2] = True
        good = native_error(truth, truth, mask, self.metadata)
        bad = native_error(truth * .76, truth, mask, self.metadata)
        self.assertEqual(good['n'], 64)
        self.assertEqual(good['rmse'], 0.)
        self.assertGreater(bad['rmse'], .2)


if __name__ == '__main__':
    unittest.main()
