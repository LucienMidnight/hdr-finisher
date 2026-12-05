"""Focused pixel and case checks, with opt-in CPU graph parity."""
import json
import os
import tempfile
from pathlib import Path
import unittest

import cv2
import numpy as np
from PIL import Image

from candidates import Efficient, Sam
from other_trials import anchors, persist_roundtrip
from prepare import MODELS
from refine import ev, extend_edges, full_refine, guided
from sources import PHOTO_ROOT
from trial import HERE, border_metrics


class Pixels(unittest.TestCase):
    def test_overlapping_tiles_match_untiled(self):
        rng = np.random.default_rng(3)
        rgb = rng.integers(0, 256, (303, 409, 3), dtype=np.uint8)
        proposal = rng.choice([0., 1.], size=(74, 100)).astype(np.float32)
        actual = full_refine(rgb, proposal, tile=63)
        expected = full_refine(rgb, proposal, tile=512)
        np.testing.assert_array_equal(actual, expected)
        gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)/255
        y, x = np.indices(gray.shape, dtype=np.float32)
        x = (x+.5)*proposal.shape[1]/gray.shape[1]-.5
        y = (y+.5)*proposal.shape[0]/gray.shape[0]-.5
        up = cv2.remap(proposal, x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        same = np.rint(guided(gray,up)*65535).astype(np.uint16)
        # The independent formula can differ by one quantization step from
        # OpenCV's floating arithmetic. B3's mean/p99.9 caps are 1/2 steps;
        # tile-size changes above still require exact equality.
        error = np.abs(actual.astype(np.int32) - same)
        self.assertLessEqual(float(error.mean()), 1)
        self.assertLessEqual(float(np.percentile(error, 99.9)), 2)

    def test_border_continuation_wont_cross_a_dark_object(self):
        alpha = np.zeros((90, 260), np.uint16)
        alpha[14:49,:] = 65535
        rgb = np.full((90, 260, 3), 220, np.uint8)
        rgb[:14, 60:80] = 75
        filled = extend_edges(alpha, rgb, depth=30)
        self.assertGreater(filled, 0)
        self.assertTrue((alpha[:14, 100:140] == 65535).all())
        self.assertTrue((alpha[:14, 65:75] == 0).all())

    def test_gap_measures_contiguous_native_pixels(self):
        rect = np.zeros((24, 30), bool)
        rect[2:10] = True
        rect[4:9, :3] = False
        m = border_metrics(rect, np.full(30, 10), 5)
        self.assertEqual(m["top"]["max_px"], 2)
        self.assertEqual(m["left"]["max_px"], 5)
        self.assertEqual(m["left"]["rays_capped"], 2)
        self.assertEqual(m["bottom"]["extra_non_sky_px"], 0)

    def test_lossless_saved_coverage_and_ev(self):
        alpha = np.array([[0,65535,32768],[2,65534,8477]], np.uint16)
        with tempfile.TemporaryDirectory() as path:
            self.assertTrue(persist_roundtrip(alpha, Path(path))["matches_both_reopens"])
        rgb = np.full((2, 3, 3), 72, np.uint8)
        plus, minus = ev(rgb,alpha,2), ev(rgb,alpha,-2)
        np.testing.assert_array_equal(plus[0,0], rgb[0,0])
        self.assertGreater(int(plus[0,1,0]), int(plus[0,2,0]))
        self.assertLess(int(minus[0,1,0]), int(minus[0,2,0]))

    def test_cases_are_bounded_and_probe_real_interiors(self):
        cases = json.loads((HERE / "cases.json").read_text(encoding="utf-8"))
        self.assertEqual(len(cases["subjects"]), 10)
        self.assertEqual(len({c["source"] for c in cases["subjects"]}), 10)
        for case in cases["objects"]:
            w, h = case["proxy"]
            self.assertEqual(len(case["clicks"]), 3)
            self.assertTrue(all(0<=x<w and 0<=y<h and label in (0,1) for x,y,label in case["clicks"]))
        for case in cases["subjects"]:
            self.assertEqual(anchors(np.ones((512, 512),bool), case["positive"], 7), [1.]*5)


@unittest.skipUnless(os.environ.get("MASK_CHECK_GRAPHS"), "opt-in hash-pinned CPU graph parity")
class Graphs(unittest.TestCase):
    def test_split_original_and_sam_adapter(self):
        from run_mask import load_proxy
        import sam_mask
        image, _, _ = load_proxy(PHOTO_ROOT / "DJI_0071-2.JPG")
        points = [(512, 45, 1), (512, 350, 0)]
        mono, split = Efficient(True), Efficient()
        mono.encode(image)
        split.encode(image)
        np.testing.assert_array_equal(mono.predict(points), split.predict(points))
        adapter = Sam()
        adapter.encode(image)
        adapter.predict(points[:1])
        new = adapter.predict(points)
        old, _ = sam_mask.predict(image, MODELS.parent / "sam", points)
        np.testing.assert_array_equal(new, old)


if __name__ == "__main__":
    unittest.main()
