"""Focused CPU checks, one synthetic crop and one lossless artifact case."""
import tempfile
import unittest
from pathlib import Path

import numpy as np

from inputs import OUTPUT
from engine import fill_tiles, priority_tiles
from evidence import metrics, matches_artifact, persist
from freeze import read_json, transform
from refine import full_refine


class RoundTwo(unittest.TestCase):
    def test_crop_before_full_matches_global_source_map(self):
        rng = np.random.default_rng(103)
        rgb = rng.integers(0, 256, (347, 547, 3), dtype=np.uint8)
        proposal = rng.random((47, 79), dtype=np.float32) > .45
        for radius in (0, 8):
            final = full_refine(rgb, proposal, radius=radius, tile=128)
            for rect in ((0, 0, 189, 131), (85, 71, 290, 244), (333, 213, 547, 347)):
                x, y, x1, y1 = rect
                near, rest = priority_tiles((547, 347), rect, tile=128)
                got = np.empty_like(final)
                fill_tiles(got, rgb, proposal.astype(np.float32), near, radius=radius)
                self.assertTrue(np.array_equal(got[y:y1, x:x1], final[y:y1, x:x1]))
                fill_tiles(got, rgb, proposal.astype(np.float32), rest, radius=radius)
                self.assertTrue(np.array_equal(got, final))

    def test_source_fraction_and_veto_are_separate(self):
        target = np.array([[1, 1], [0, 0]], dtype=bool)
        veto = np.array([[0, 0], [1, 0]], dtype=bool)
        mask = np.array([[65535, 32767], [65535, 1]], dtype=np.uint16)
        out = metrics(mask, {'target': target, 'neighbor': veto})
        self.assertAlmostEqual(out['iou'], 1/3)
        self.assertEqual(out['target']['covered_at_half'], .5)
        self.assertEqual(out['vetoes']['neighbor']['covered_at_half'], 1)
        self.assertAlmostEqual(out['target']['coverage_mean'], .75, places=4)

    def test_artifact_keeps_16bit_levels_and_rejects_wrong_identity(self):
        OUTPUT.mkdir(parents=True, exist_ok=True)
        case = {'id': 'sample', 'source': 'test.raw', 'source_sha256': 'sample-source', 'source_bytes': 1,
                'transform': transform((2, 1), (6, 1)), 'clicks': [[1, 0, 1]]}
        alpha = np.array([[0, 1, 255, 256, 32768, 65535]], dtype=np.uint16)
        with tempfile.TemporaryDirectory(dir=OUTPUT) as folder:
            out = Path(folder)
            result = persist(out, case, alpha, {'id': 'test'}, 'freeze')
            self.assertTrue(result['exact'])
            path = out / result['mask']
            meta = read_json(path.with_suffix('.json'))
            self.assertEqual(matches_artifact(path, meta), result['hash_on_save'])
            with self.assertRaisesRegex(ValueError, 'source_sha256'):
                matches_artifact(path, {**meta, 'source_sha256': 'wrong-image'})
            with self.assertRaisesRegex(ValueError, 'SHA-256'):
                with path.open('ab') as stream:
                    stream.write(b'extra')
                matches_artifact(path, meta)


if __name__ == '__main__':
    unittest.main()
