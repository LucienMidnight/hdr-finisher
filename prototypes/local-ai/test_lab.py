"""Offline checks for the file contract and model adapters. No weights required."""

import json
from argparse import Namespace
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image

from prepare_models import digest, verify
from run_mask import load_proxy, read_case, run, score_regions
from sam_mask import _seed_component
from sky_mask import _resize_linear


class LabTests(unittest.TestCase):
    def test_orientation_before_proxy_coordinates(self):
        with tempfile.TemporaryDirectory() as temp:
            src = Path(temp) / "portrait.jpg"
            im = Image.new("RGB", (1500, 750))
            im.paste("white", (0, 0, 750, 750))
            exif = Image.Exif()
            exif[274] = 6
            im.save(src, exif=exif)
            proxy, size, _ = load_proxy(src)
            self.assertEqual(size, (750, 1500))
            self.assertEqual(proxy.size, (512, 1024))
            self.assertGreater(proxy.getpixel((250, 250))[0], 250)
            self.assertLess(proxy.getpixel((250, 750))[0], 5)

    def test_fixed_case_rejects_different_photo_or_geometry(self):
        with tempfile.TemporaryDirectory() as temp:
            case = Path(temp) / "case.json"
            case.write_text(json.dumps({"source_sha256": "id", "proxy_size": [12, 8],
                                        "methods": ["sam"], "points": [[4, 2, 1]], "regions": []}))
            self.assertEqual(read_case(case, "id", (12, 8), "sam"), ([[4, 2, 1]], []))
            for args in [("other", (12, 8), "sam"), ("id", (8, 12), "sam"), ("id", (12, 8), "sky")]:
                with self.assertRaises(ValueError):
                    read_case(case, *args)

    def test_water_spill_has_its_own_denominator(self):
        mask = np.zeros((50, 100), dtype=bool)
        mask[:20, :] = True
        mask[30, 0:2] = True
        scored = score_regions(mask, [
            {"name": "sky", "box": [0, 0, 100, 20], "accepted_fraction": [0.95, 1]},
            {"name": "water", "box": [0, 30, 10, 40], "accepted_fraction": [0, 0.01]},
        ])
        self.assertTrue(scored[0]["pass"])
        self.assertEqual(scored[1]["selected_fraction"], 0.02)
        self.assertFalse(scored[1]["pass"])

    def test_split_objects_use_the_positive_seed(self):
        mask = np.zeros((9, 12), dtype=bool)
        mask[3:5, 1:3] = True
        mask[1:8, 6:10] = True
        selected, _ = _seed_component(mask, [(1, 3, 1), (8, 3, 0)])
        self.assertEqual(selected.sum(), 4)
        self.assertTrue(selected[3, 1])
        self.assertFalse(selected[3, 8])

    def test_sky_logits_keep_class_axis_and_pixel_centres(self):
        logits = np.array([[[0, 4]], [[4, 0]]], dtype=np.float32)
        enlarged = _resize_linear(logits, 3, 4)
        np.testing.assert_array_equal(enlarged[0, 1], [0, 1, 3, 4])
        np.testing.assert_array_equal(enlarged.argmax(axis=0)[2], [1, 1, 0, 0])

    def test_changed_graph_fails_verification(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            graph = root / "encoder.onnx"
            graph.write_bytes(b"known graph")
            with patch.dict("prepare_models.FILES", {"test": {graph.name: digest(graph)}}):
                verify(root, "test")
                graph.write_bytes(b"changed graph")
                with self.assertRaises(ValueError):
                    verify(root, "test")

    def test_offline_run_preserves_input_and_previous_result(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            photo = root / "input.png"
            Image.new("RGB", (17, 9), "blue").save(photo)
            expected = digest(photo)
            model_dir = root / "sky"
            model_dir.mkdir()
            graph = model_dir / "mock.onnx"
            graph.write_bytes(b"mock")
            args = Namespace(method="sky", image=photo, output=root / "run", case=None,
                             models=root, point=None)
            target = np.zeros((9, 17), dtype=bool)
            target[:, 12:] = True
            with patch.dict("prepare_models.FILES", {"sky": {graph.name: digest(graph)}}):
                with patch("sky_mask.predict", side_effect=ValueError("invalid tensor")):
                    with self.assertRaises(ValueError):
                        run(args)
                self.assertFalse(args.output.exists())
                with patch("sky_mask.predict", return_value=(target, {})):
                    result = run(args)
                    with self.assertRaises(FileExistsError):
                        run(args)
            self.assertEqual(digest(photo), expected)
            self.assertEqual(result["mask_png_sha256"], digest(args.output / "mask.png"))
            with Image.open(args.output / "mask.png") as mask:
                np.testing.assert_array_equal(np.asarray(mask) > 0, target)


if __name__ == "__main__":
    unittest.main()
