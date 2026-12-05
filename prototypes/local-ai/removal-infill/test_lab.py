"""Small contract tests. No app suite, GPU, or network."""
import unittest

from engine import (Refusal, composite, exact, np, preflight, linear_srgb_to_acescg, compare)
from masks import coverage, draw_mask
from run import patch_bake
from source import encode, decode


class RepairTests(unittest.TestCase):
    def test_blend_exact_replay_alpha_and_tile_edges(self):
        rng = np.random.default_rng(123)
        src = rng.random((192,192,3), dtype=np.float32)
        src[8,8,0] = np.float32(-0.0)
        src[10,10,1] = 5
        alpha = rng.random(src.shape[:2], dtype=np.float32)
        mask = np.zeros(src.shape[:2], dtype=np.float32)
        mask[123:131, 122:134] = .25
        edited = composite(src, np.ones_like(src), mask)
        old = src[mask == 0]
        self.assertTrue(exact(edited[mask == 0], old))
        self.assertTrue(np.allclose(edited[mask>0], .75*src[mask>0]+.25))
        replay, untouched_alpha = patch_bake(src, edited, mask, alpha)
        self.assertTrue(exact(replay, edited))
        self.assertTrue(exact(untouched_alpha, alpha))

    def test_headroom_refused_before_inference_even_outside_mask(self):
        rgb = np.full((96,96,3), .25, dtype=np.float32)
        a = np.zeros(rgb.shape[:2], dtype="float32")
        a[44:55, 40:53] = 1
        for position, value, reason in (((0,0), 1.2, "headroom"), ((95,95), -.05, "signed shadow")):
            with self.subTest(reason=reason):
                sample = rgb.copy()
                sample[position] = value
                class MustNotRun:
                    def run(self, *args, **kwargs):
                        raise AssertionError("model called despite an out-of-range pixel")
                with self.assertRaisesRegex(Refusal, reason):
                    compare("lama", linear_srgb_to_acescg(sample), a, (25, 0), 1, MustNotRun())

    def test_display_roundtrip_signed_toe(self):
        from engine import TOE, INVERSE_PROXY_COLOR
        rgb = np.linspace(-.019, .95, 80, dtype=np.float32).reshape((4, 5, 4))[..., :3]
        self.assertTrue(np.allclose(decode(encode((rgb+TOE)/(1+TOE)))*(1+TOE)-TOE, rgb, atol=2e-7))
        self.assertTrue(np.allclose(preflight((rgb @ INVERSE_PROXY_COLOR).astype("float32"), 1), rgb, atol=2e-6))

    def test_native_and_opencv_footprint(self):
        rgb = np.repeat(np.linspace(.04, .16, 96, dtype=np.float32)[None,:,None], 96, axis=0)
        rgb = np.repeat(rgb, 3, axis=2)
        rng = np.random.default_rng(20)
        rgb += rng.normal(0, .001, rgb.shape).astype("float32")
        shape = draw_mask(rgb.shape[:2], {"lines": [[[[230,230],[275,270]], 50]]})
        a = coverage(shape, 2).astype("float32")/255
        dirty = rgb.copy()
        dirty[shape] *= .4
        for name in ("clone", "heal", "inpaint", "telea", "ns"):
            with self.subTest(method=name):
                result, _ = compare(name, dirty, a, (0,30), 1)
                self.assertTrue(exact(dirty[a == 0], result[a == 0]))
                self.assertLess(np.mean((result[shape] - rgb[shape])**2),
                                np.mean((dirty[shape] - rgb[shape])**2))

    def test_model_roundtrip_uses_binary_mask_and_does_not_copy_its_outside(self):
        rgb = np.full((96,96,3), .25, dtype="float32")
        alpha = np.zeros(rgb.shape[:2], dtype="float32")
        alpha[40:56, 42:54] = 1
        alpha[40, 42:54] = .3
        src = linear_srgb_to_acescg(rgb)
        class Stub:
            def run(self, outputs, inputs):
                self.inputs = inputs
                # Deliberately changes every output sample, including known pixels.
                return [np.full((1,3,512,512), .55, dtype="float32")]
        stub = Stub()
        result, _ = compare("lama", src, alpha, (23,0), 1, stub)
        self.assertEqual(set(np.unique(stub.inputs["mask"])), {0,1})
        self.assertTrue(np.all(stub.inputs["rgb"][0,:,stub.inputs["mask"][0,0] == 1] == 0))
        self.assertTrue(exact(src[alpha==0], result[alpha==0]))
        self.assertFalse(exact(src[alpha==1], result[alpha==1]))


if __name__ == "__main__":
    unittest.main()
