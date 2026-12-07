"""Check the trial's sampling, slider math and native Step 13 comparison."""

import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import fit_trial as trial
from hdr_finisher.delivery_colour import compare_finished_pixels

np, cv2, cpu = trial.np, trial.cv2, trial.step13


class FitTrialTests(unittest.TestCase):
    def test_packed_averaging_keeps_signed_cfa_phases(self):
        packed = (np.arange(4 * 6 * 4, dtype=np.float32) - 20).reshape(4, 6, 4)
        binned = trial.average2(packed)
        expected = (packed[::2, ::2] + packed[1::2, ::2]
                    + packed[::2, 1::2] + packed[1::2, 1::2]) / 4
        np.testing.assert_array_equal(binned, expected)
        noise = np.column_stack((np.arange(1, 5), np.array([4, 9, 16, 25]))).astype(np.float32)
        flat = np.broadcast_to(np.array([-1, 5, -2, 10], np.float32), (4, 6, 4)).copy()
        expected_variance = np.broadcast_to([1., 4.75, 4., 16.25], (2, 3, 4))
        np.testing.assert_array_equal(trial.binned_variance(flat, noise), expected_variance)

    def test_filter_reuses_step13_weights_when_not_binned(self):
        p = np.random.default_rng(2).normal(8., 4., (40, 42, 4)).astype(np.float32)
        noise = np.array([[1., 3.]] * 4, np.float32)
        project = np.full(4, .25, np.float32)
        neutral = np.ones(4, np.float32)
        gate = cpu.PILOT
        _, want, _ = next(cpu.filter_gated(p, noise, project, neutral, cpu.PICK, [(6, gate)]))
        got = trial.filter_with_variance(p, trial.bayer.variance(p, noise), project, neutral, 6, gate)
        np.testing.assert_array_equal(got, want)

    def test_tiled_fractional_reduction_matches_whole_frame(self):
        data = (np.arange(13 * 17 * 3, dtype=np.float32).reshape(13, 17, 3) - 100) / 499
        wy, wx = trial.axis_weights(13, 5), trial.axis_weights(17, 7)
        out = np.zeros((5, 7, 3), np.float32)
        for _, dst, _, _ in trial.tiles(13, 17, 6, 0):
            oy, ox = (trial.overlap_axis(weights, line) for weights, line in zip((wy, wx), dst, strict=True))
            trial.reduce_tile(out, data[dst], oy, ox)
        np.testing.assert_allclose(out, cv2.resize(data, (7, 5), interpolation=cv2.INTER_AREA), atol=4e-7)

    def test_grade_blend_uses_each_term(self):
        terms = np.array([4., 2., 8., 16., 32.], np.float32).reshape(1, 1, 5, 1)
        want = {"default": 4., "luminance-off": 6., "colour-off": 12.,
                "grain-max": 9.6, "shadow-colour-on": 36.}
        for name, settings in trial.CONTROLS.items():
            self.assertAlmostEqual(float(trial.blend(terms, settings).item()), want[name], places=5)
        original = np.zeros((10, 10, 3), np.float32)
        self.assertEqual(trial.compare_sdr(original, original), {"mean": 0., "p99": 0., "passed": True})

    def test_hdr_thresholds_cover_highlights_and_shadows(self):
        original = np.broadcast_to(np.array([.5, .01], np.float32).reshape(2, 1, 1), (2, 8, 3))
        masks = trial.hdr_region_masks(original)
        hdr, regions = trial.compare_hdr(original, original, masks)
        self.assertEqual(hdr, {"mean": 0., "p99_9": 0., "pixels": 16, "passed": True})
        self.assertEqual(regions["highlights"]["pixels"], 8)
        self.assertEqual(regions["shadows"]["pixels"], 8)
        variant = original.copy()
        variant[0] *= 1.2
        hdr, regions = trial.compare_hdr(original, variant, masks)
        shared = compare_finished_pixels(original, variant, "hdr")
        self.assertEqual((hdr["mean"], hdr["p99_9"]), (shared.mean, shared.p999))
        self.assertFalse(hdr["passed"])
        self.assertFalse(regions["highlights"]["passed"])
        self.assertTrue(regions["shadows"]["passed"])


def check_native_capture(reference, photo):
    """Compare the CPU default on a saved, row-corrected Step 15a control crop."""
    key = "786-blueS"
    receipt = cpu.read_json(reference / "reference.json")["crops"][key]
    cal = receipt["calibration"]
    w, h = receipt["shape"]
    packed = np.fromfile(reference / f"{key}-input.f32", "<f4").reshape(h, w, 4)
    packed -= np.fromfile(reference / f"{key}-rows.f32", "<f4").reshape(h, 1, 4)
    noise = np.array((cal["noiseA"], cal["noiseB"]), np.float32).T.copy()
    project, neutral = (np.array(cal[k], np.float32) for k in ("project", "neutral"))
    with cpu.step1.rawpy.imread(str(photo)) as raw:
        meta = cpu.step8.ahd.raw_import._camera_linear_metadata_from_libraw(raw)
    matrix = np.asarray(cal["lab"], np.float32)
    model = trial.AdaptiveNoiseModel(*cal["variance"], ())
    with TemporaryDirectory(prefix="step27-check-") as tmp:
        conf = cpu.build_confidence(Path(tmp))
        _, filtered, _ = next(cpu.filter_gated(packed, noise, project, neutral, cpu.PICK,
                                               [(cpu.SETTING.search, cpu.PILOT)]))
        base, *_ = trial.scene_terms(packed, filtered, meta, matrix, conf, noise,
                                     model, np.float32(cal["bandSigma"]), project)
    x, y, w, h = receipt["core"]
    with np.load(reference / f"{key}-rows.npz") as saved:
        np.testing.assert_array_equal(base[y:y+h, x:x+w], saved[cpu.GATE])
    print(json.dumps({"native_row_on_crop": key, "float_rgb_matches_step15a": w*h}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--step15-reference", type=Path)
    parser.add_argument("--photo", type=Path)
    args = parser.parse_args()
    cv2.setNumThreads(1)
    result = unittest.main(argv=[__file__], exit=False).result
    if not result.wasSuccessful():
        raise SystemExit(1)
    if args.step15_reference:
        if args.photo is None:
            parser.error("--photo DSC00786.ARW is required with --step15-reference")
        check_native_capture(args.step15_reference, args.photo)
