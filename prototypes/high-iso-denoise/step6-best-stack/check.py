"""Check the offline stack's pixel behaviour and optionally its review files."""

import argparse
from dataclasses import replace
from html.parser import HTMLParser
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from PIL import Image

from stack import (COLUMNS, GRAIN, GRAIN_AMOUNT, GRAIN_CHROMA, SMOOTH, SMOOTH_CHROMA,
                   SMOOTH_CONTROLS, STEVE_COLUMNS, cleanup, cv2, grain3, guided, np, padded_base,
                   split, step1, synthesize)
from run_stack import INSETS


MODEL = step1.ad.AdaptiveNoiseModel(.00015, .000015, 0., ((1., .6, .35, .2, .12),)*3)
RECT = (97, 103, 193, 191)


def frame():
    y, x = np.ogrid[:401, :419]
    rng = np.random.default_rng(901)
    structure = .01 * np.sin(x/2.) + .015 * np.cos(y/2.5)
    return (.06 + structure[..., None] + rng.normal(0, .025, (401, 419, 3))).astype(np.float32)


class StackChecks(unittest.TestCase):
    def test_integrated_l2_matches_the_isolated_neutral_correction_before_colour(self):
        image = frame()
        recipe = step1.Variant(replace(SMOOTH_CONTROLS, clean_splotches=False, clean_fringes=False), MODEL)
        stock_gain = split._gain
        expected = []

        def gain(band, var, controls, model, level, scale):
            g = stock_gain(band, var, controls, model, level, scale)
            if level == 2:
                y = g[..., 0]
                expected.append(-.8 * y * (1-y) * band[..., 0])
            return g

        with patch.object(split, "_gain", gain):
            unchanged = guided(image, RECT, recipe, l2=0.)
        self.assertEqual(len(expected), 1)
        src, core = step1.crop_region(image, RECT, split.WAVELET_MARGIN)
        match = split.sample(expected[0], src.shape[:2], 2)[core] * np.float32(1/np.sqrt(3))
        delta = guided(image, RECT, recipe) - unchanged
        self.assertGreater(float(np.abs(match).max()), .0001)
        np.testing.assert_allclose(delta, np.broadcast_to(match[..., None], delta.shape), atol=4e-8)

    def test_zero_bend_matches_step3_and_luma_off_bypasses_bend(self):
        image = frame()
        normal = step1.Variant(SMOOTH_CONTROLS, MODEL)
        no_luma = replace(normal, controls=replace(normal.controls, luminance=0.))
        for safe in (False, True):
            expected = grain3.smooth_base(image, RECT, MODEL, safe=safe)
            found = cleanup(*padded_base(image, RECT, normal, l2=0., safe=safe))
            np.testing.assert_array_equal(found, expected)
            np.testing.assert_array_equal(guided(image, RECT, no_luma, safe=safe),
                                          guided(image, RECT, no_luma, l2=0., safe=safe))

    def test_chroma_and_grain_keep_their_separate_jobs(self):
        image = frame()
        recipe = step1.Variant(SMOOTH_CONTROLS, MODEL)
        variants, grain = synthesize(recipe, image, RECT)
        np.testing.assert_allclose(variants[SMOOTH] @ split.LUMA,
                                   variants[SMOOTH_CHROMA] @ split.LUMA, rtol=2e-7, atol=2e-7)
        self.assertGreater(float(np.abs(variants[SMOOTH] - variants[SMOOTH_CHROMA]).max()), .0001)
        self.assertGreater(float(grain.std()), .0001)
        for a, b in ((SMOOTH, GRAIN), (SMOOTH_CHROMA, GRAIN_CHROMA)):
            np.testing.assert_array_equal(variants[b], variants[a] + grain[..., None])
        self.assertTrue(all(v["bit_exact"] for v in grain3.seam_check(
            variants[SMOOTH], image, RECT, MODEL, 3, GRAIN_AMOUNT).values()))


class LocalLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []

    def handle_starttag(self, tag, attrs):
        self.links.extend(v for k, v in attrs if k == "href" or k == "src")


def verify(output):
    data = json.loads((output / "metrics.json").read_text())
    expected = {(crop, zoom) for p in step1.CROPS.values() for crop in p.values()
                for zoom in ((25, 100, 305) if crop in INSETS else (25, 100))}
    expected.add(("786-blueS-steve", 305))
    assert len(data["sheets"]) == len(expected)
    assert {(s["crop"], s["zoom"]) for s in data["sheets"]} == expected
    assert all(len(m["readings"]) == 38 for m in data["canon_marks"].values())
    assert set(data["canon_marks"]) == set(COLUMNS)
    assert not list(output.glob("profile-*"))
    parser = LocalLinks()
    parser.feed((output / "index.html").read_text())
    assert all((output / p).is_file() for p in parser.links)
    count = 0
    for s in data["sheets"]:
        assert s["file"] in parser.links
        with Image.open(output / s["file"]) as sheet:
            sheet.verify()
        folder = output / "columns" / Path(s["file"]).stem
        labels = STEVE_COLUMNS if s["crop"].endswith("-steve") else COLUMNS
        assert {p.stem for p in folder.glob("*.png")} == set(labels)
        for k in labels:
            with Image.open(folder / f"{k}.png") as im:
                im.load()
                assert im.mode == "RGB"
                if s["zoom"] == 305:
                    inset = INSETS[s["crop"].removesuffix("-steve")]
                    size = tuple(round((a.stop-a.start)*3.05) for a in inset[::-1])
                    assert im.size == size
                    if labels != STEVE_COLUMNS:
                        with Image.open(output / "columns" / (s["crop"] + "-100") / f"{k}.png") as native:
                            y, x = inset
                            exact = native.crop((x.start, y.start, x.stop, y.stop)).resize(size, Image.Resampling.NEAREST)
                            np.testing.assert_array_equal(im, exact)
            count += 1
    source = data["photos"]["DSC00786.ARW"]["crops"]["786-darkbody"]["added_grain"]
    np.testing.assert_allclose(source["fine_y"], .0003655905089915507, rtol=.01)
    print(f"Verified {len(expected)} sheets, {count} labelled panels, 38 fixed marks and all index links.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    cv2.setNumThreads(1)
    run = unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(StackChecks))
    if not run.wasSuccessful():
        raise SystemExit(1)
    if args.output is not None:
        verify(args.output)
