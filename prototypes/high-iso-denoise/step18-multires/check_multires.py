"""Small deterministic checks for radius accounting, normalization and lattice alignment."""
import argparse
from html.parser import HTMLParser
from pathlib import Path
import unittest

from run_multires import GATE_NAMES, LABELS, ORDER, VARIANTS, cpu, cv2, np, Image
from multires import average2, filter_variants, halfgrid_area
from pilot import PILOT, filter_gated
from sweep import project_y


class MultiresChecks(unittest.TestCase):
    def setUp(self):
        cv2.setNumThreads(1)
        self.noise = np.array([[.1, 20.], [.08, 24.], [.12, 24.], [.11, 30.]], np.float32)
        self.project = np.array([.2, .3, .3, .2], np.float32)
        self.neutral = np.ones(4, np.float32)

    def variants(self, x, search=6, reaches=(2, 4)):
        return dict(filter_variants(x, self.noise, self.project, self.neutral, cpu.PICK,
                                    PILOT, search=search, reaches=reaches))

    def test_ring_covers_exact_area(self):
        for near, count in ((10, 880), (12, 840)):
            area = halfgrid_area(30, near)
            self.assertEqual(area.sum(), 61**2 - (2*near+1)**2)
            self.assertEqual(np.count_nonzero(area), count)
            self.assertTrue(np.all(area >= 0))
            np.testing.assert_array_equal(area, area[::-1])
            np.testing.assert_array_equal(area, area.T)
            self.assertEqual(area[near//2 + 15, 15], 1.)
            self.assertEqual(area.max(), 4.)

    def test_constant_signed_planes_survive_both_passes(self):
        x = np.broadcast_to(np.array([-24., 34., 31., 73.], np.float32), (12, 20, 4)).copy()
        for result in self.variants(x).values():
            np.testing.assert_allclose(result, x, atol=4e-5, rtol=0)

    def test_average_keeps_bayer_phase(self):
        phases = np.arange(64, dtype=np.float32).reshape(4, 4, 4)
        np.testing.assert_array_equal(average2(phases)[0, 1], phases[:2, 2:].mean(axis=(0, 1)))

    def test_colour_only_retains_exact_near_luminance(self):
        rng = np.random.default_rng(18)
        x = rng.uniform(-10, 15, (18, 24, 4)).astype(np.float32)
        variants = self.variants(x)
        for ((reach, _), exact, _) in filter_gated(
                x, self.noise, self.project, self.neutral, cpu.PICK, [(2, PILOT), (4, PILOT)]):
            light = project_y(exact, self.project)
            np.testing.assert_allclose(project_y(variants[f"B{reach}"], self.project), light,
                                       rtol=0, atol=2e-6)
            self.assertGreater(np.max(np.abs(project_y(variants[f"A{reach}"], self.project)-light)), .1)

    def test_aligned_crops_agree_away_from_borders(self):
        x = np.random.default_rng(81).uniform(-5, 20, (76, 84, 4)).astype(np.float32)
        whole, tile = self.variants(x), self.variants(x[6:-6, 10:-10])
        for key in whole:
            np.testing.assert_array_equal(whole[key][30:-30, 34:-34], tile[key][24:-24, 24:-24])


class Images(HTMLParser):
    def __init__(self):
        super().__init__()
        self.files = []

    def handle_starttag(self, tag, attrs):
        if tag == "img":
            self.files.append(dict(attrs)["src"])


def check_review(output):
    result = cpu.read_json(output / "metrics.json")
    assert tuple(result["crops"]) == tuple(ORDER)
    expected = []
    for key, crop in result["crops"].items():
        for gate in GATE_NAMES:
            record = crop["gates"][gate]
            assert set(record["images"]) == set(LABELS)
            for file in record["images"].values():
                with Image.open(output / file) as panel:
                    assert panel.size == tuple(crop["rect"][2:])
                    panel.verify()
                expected.append(file)
            assert set(record["variants"]) == set(VARIANTS)
            for metrics in record["variants"].values():
                assert metrics["passes"] == (
                    metrics["delta_e_2000_mean"] < 1 and metrics["delta_e_2000_p99"] < 3)
    page = Images()
    page.feed((output / "index.html").read_text(encoding="utf-8"))
    assert sorted(page.files) == sorted(expected)
    print(f"Checked {len(set(expected))} native PNGs, linked into {len(page.files)} panels")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--review", type=Path)
    opts = parser.parse_args()
    if not unittest.main(argv=[__file__], exit=False).result.wasSuccessful():
        raise SystemExit(1)
    if opts.review:
        check_review(opts.review)
