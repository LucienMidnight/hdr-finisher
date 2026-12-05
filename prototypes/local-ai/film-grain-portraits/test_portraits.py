"""Small offline checks for the blind layout, randomisation and backdrop measure."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from run_portraits import Image, blind_key, chroma, np, validate_rects, write_sheet


class PortraitChecks(unittest.TestCase):
    def test_chroma_responds_to_fine_and_broad_colour_not_a_uniform_surface(self):
        pixels = np.full((256, 256, 3), .18, dtype=np.float32)
        solid = chroma(pixels)
        x = np.arange(256)
        pixels[..., 0] += .01 * ((-1.) ** x + np.sin(x * 2 * np.pi / 36))
        noisy = chroma(pixels)
        self.assertLess(solid['fine_lab_rms'], 1e-4)
        self.assertLess(solid['broad_lab_rms'], 1e-4)
        self.assertGreater(noisy['fine_lab_rms'], .2)
        self.assertGreater(noisy['broad_lab_rms'], .2)

    def test_keys_are_reproducible_and_keep_grain_matched(self):
        cases = {'blind_seed': 71288, 'photos': [{'id': f'{i:02d}'} for i in range(6)]}
        mapping = blind_key(cases)
        self.assertEqual(mapping, blind_key(cases))
        self.assertEqual(len(mapping), 12)
        for name, order in mapping.items():
            self.assertEqual(set(order.values()), set('bc' if name.startswith('1') else 'de'))
        for pair in ('1', '2'):
            self.assertEqual(len({v['left'] for n, v in mapping.items() if n.startswith(pair)}), 2)

    def test_sheets_keep_native_colours_and_pixels(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / 'proof.png'
            left = np.random.default_rng(52).integers(0, 256, (24, 43, 3), dtype=np.uint8)
            right = left[:, ::-1].copy()
            write_sheet(path, 'Test', [('Native', [left, right])])
            with Image.open(path) as result:
                self.assertIn('icc_profile', result.info)
                np.testing.assert_equal(np.asarray(result)[77:101, 16:59], left)
                np.testing.assert_equal(np.asarray(result)[77:101, 75:118], right)

    def test_rejects_bad_orientation_or_rectangles(self):
        photo = {'id': 'mock', 'size': [500, 400], 'regions': {'Backdrop': [50, 50, 260, 260]}}
        validate_rects(photo, (400, 500, 3))
        with self.assertRaises(AssertionError):
            validate_rects(photo, (500, 400, 3))
        photo['regions']['Backdrop'][2] = 520
        with self.assertRaises(AssertionError):
            validate_rects(photo, (400, 500, 3))


if __name__ == '__main__':
    unittest.main()
