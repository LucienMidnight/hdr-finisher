"""Small offline tests only. No RAW reads and no app suite."""
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from run_experiment import (
    CASE, GRAIN, OUTPUT, PreviewKind, adj, ca, compare_grain_partition, frozen_blind_order, np,
    render_bounded, state_for,
)
from hdr_finisher.color_context import RenderColorContext
from hdr_finisher.delivery_frames import DeliveryFrame
from hdr_finisher.models import AdjustmentState


class ExperimentTest(unittest.TestCase):
    def test_chroma_endpoints_do_not_change_brightness_or_create_negative_channels(self):
        rng = np.random.default_rng(1234)
        rgb = rng.normal(.04, .009, (148, 172, 3)).astype(np.float32)
        rgb[64:66, 72:75, 0] += np.float32(.1)
        corrected = ca.resolve(rgb, ca.Settings(**CASE["cleanup"]))
        self.assertFalse(np.array_equal(corrected, rgb))
        limits = ca.invariants(rgb, corrected)
        self.assertTrue(limits["finite"])
        self.assertEqual(limits["y_outside_roundoff"], 0)
        self.assertEqual(limits["new_negatives"], 0)

    def test_default_grain_at_native_coordinates_is_continuous(self):
        rng = np.random.default_rng(7)
        rgb = rng.uniform(.02, .7, (300, 410, 3)).astype(np.float32)
        state = AdjustmentState().with_source_grain("12" * 32)
        on = state_for(state, True)
        off = state_for(state, False)
        self.assertFalse(off.hdr.film_look.grain_enabled)
        self.assertEqual(on.hdr.film_look.grain_amount, GRAIN["grain_amount"])
        self.assertEqual(on.shared.film_grain_seed, off.shared.film_grain_seed)
        for kind in (PreviewKind.SDR, PreviewKind.HDR):
            error = compare_grain_partition({"function": adj._apply_density_grain}, rgb,
                        (getattr(on, kind.value).film_look, kind, on.shared.film_grain_seed, np.float32(1)),
                        {})
            self.assertLessEqual(error, CASE["gates"]["grain_tile_max_abs"])

    def test_blind_pairs_and_primary_count(self):
        want = {frozenset(pair) for pair in (("d", "e"), ("d", "b"), ("e", "b"))}
        rows = frozen_blind_order()
        self.assertEqual(len(rows), 3)
        self.assertEqual(rows, frozen_blind_order())
        for pairs in rows.values():
            self.assertEqual({frozenset(x) for x in pairs}, want)

    def test_bounded_review_uses_one_seeded_grain_pass_per_view(self):
        rgb = np.full((310, 400, 3), .16, dtype=np.float32)
        state = AdjustmentState().with_source_grain("ab" * 32)
        state.hdr.highlight_section_enabled = False
        OUTPUT.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(dir=OUTPUT) as directory:
            source = DeliveryFrame.spill(Path(directory) / "source.rgb", rgb)
            parts = source, None, (), {}
            for kind in (PreviewKind.HDR, PreviewKind.SDR):
                pics, _, calls, tiles = render_bounded(parts, state_for(state, True), kind,
                    RenderColorContext(), {"area": [120, 130, 210, 220]}, {}, True)
                self.assertEqual(pics["area"].shape, (90, 90, 3))
                self.assertEqual([c["view"] for c in calls], ["Fit proxy", "area"])
                self.assertEqual({c["seed"] for c in calls}, {state.shared.film_grain_seed})
                self.assertLessEqual(tiles[0], CASE["gates"]["grain_tile_max_abs"])


if __name__ == "__main__":
    unittest.main()
