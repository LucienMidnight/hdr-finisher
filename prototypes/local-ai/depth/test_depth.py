import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import cv2
import numpy as np

from compare import clean_gradient, edit, peak, soft_interval, top_mean
from evaluate import choose
from model import cache_field, normalize, preprocess, project, sample_field


class DepthPrototypeTests(unittest.TestCase):
    def test_aspect_patch_dimensions(self):
        for shape, expected in [((640,960,3),(1,3,518,784)),((960,640,3),(1,3,784,518)),((60,60,3),(1,3,518,518))]:
            v = preprocess(np.full(shape, 128, np.uint8))
            self.assertEqual(v.shape, expected)
            np.testing.assert_allclose(v[0, :, 0, 0], (128/255-np.array([.485,.456,.406])) / [.229,.224,.225], rtol=1e-6)

    def test_registered_crop_matches_full(self):
        grid = np.array([[0., .4], [.1, 1.]], dtype=np.float32)
        y, x = np.arange(2, 8), np.arange(4, 14)
        full = project(grid, (11, 17))
        np.testing.assert_array_equal(full[[0,-1]][:,[0,-1]], grid)
        np.testing.assert_array_equal(sample_field(grid,(11,17),y,x), full[2:8,4:14])

    def test_near_convention_stability_and_invert(self):
        v = np.arange(100, dtype=np.float32).reshape(10,10)
        a, _ = normalize(v)
        b, _ = normalize(3+v*2.)
        np.testing.assert_allclose(a, b, atol=1e-7)
        m = soft_interval(a, .4, .8, .04)
        self.assertEqual(m[6,0], 1)
        self.assertEqual(m[9,9], 0)
        np.testing.assert_array_equal(m+soft_interval(a, .4, .8, .04, True), 1)

    def test_sdr_edit_retains_unselected_pixels(self):
        rgb = np.full((3, 3, 3), 105, np.uint8)
        mask = np.array([[0,.5,1]]*3, dtype=np.float32)
        lighter, darker = edit(rgb, mask, 2), edit(rgb, mask, -2)
        np.testing.assert_array_equal(lighter[:,0], rgb[:,0])
        np.testing.assert_array_equal(darker[:,0], rgb[:,0])
        self.assertTrue(np.all(np.diff(lighter[0,:,0].astype(int)) > 0))
        self.assertTrue(np.all(np.diff(darker[0,:,0].astype(int)) < 0))

    def test_peaking_and_gradient_reject_textureless_and_rank_edges(self):
        f = np.full((112, 160, 3), 100, np.uint8)
        s = f.copy()
        s[:,70:90] = 215
        b = cv2.GaussianBlur(s, (0,0), 4)
        for func in (lambda rgb: peak(rgb)[0], clean_gradient):
            sharp, blank, blur = (top_mean(func(im)) for im in (s,f,b))
            self.assertGreater(sharp, blur)
            self.assertEqual(blank, 0)
        self.assertEqual(choose({'smooth sky':0}, .004, 1.12), 'insufficient texture')
        self.assertEqual(choose({'one':.018,'two':.017}, .004, 1.12), 'too close')

    def test_case_pin_and_review_thresholds_are_valid(self):
        spec = json.loads(Path(__file__).with_name('cases.json').read_text(encoding='utf-8'))
        self.assertGreaterEqual(sum(len(c.get('pairs',[])) for c in spec['cases']), 10)
        self.assertTrue(all(len(bytes.fromhex(c['sha256'])) == 32 for c in spec['cases']))
        self.assertEqual(spec['thresholds']['order_rate'], .90)

    def test_focus_and_masks_get_one_reusable_field(self):
        rgb = np.full((35, 55, 3), 64, np.uint8)
        raw = np.arange(32, dtype=np.float32).reshape(4,8)
        with TemporaryDirectory() as folder, patch('model.session') as open_graph, patch('model.predict', return_value=raw):
            root = Path(folder)
            first, cold = cache_field(rgb, 'a', (350,550), root, root, 2)
            second, warm = cache_field(rgb, 'a', (350,550), root, root, 2)
            np.testing.assert_array_equal(first, second)
            self.assertFalse(cold['cache_hit'])
            self.assertTrue(warm['cache_hit'])
            self.assertEqual(cold['cache'], warm['cache'])
            cache_field(rgb, 'a', (550,350), root, root, 2)
            self.assertEqual(open_graph.call_count, 2)


if __name__ == '__main__':
    unittest.main()
