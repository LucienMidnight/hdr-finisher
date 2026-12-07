"""Verify the offline pilot's split weights and the exact review-panel pixels."""

import argparse
from pathlib import Path

from PIL import Image

from reproduce import cv2, np, step1, step10
from run_pilot import CROP_ORDER, DXO, GATES, GRAIN, INSETS, PICKS, read_json, shadow_guard
from pilot import PILOT, filter_gated
from profiles import measure_gap, warmth
from sweep import project_y


def synthetic():
    y, x = np.indices((27, 29))
    image = np.full((*x.shape, 4), 20, np.float32)
    # A nominally isoluminant colour step, with a little deterministic texture.
    image[..., 0] += (x > 14)*15
    image[..., 2] -= (x > 14)*15
    image += ((x + 2*y) % 9 - 4)[..., None]
    noise = np.tile(np.array([0., 30.], np.float32), (4, 1))
    project = np.full(4, .25, np.float32)
    neutral = np.ones(4, np.float32)
    colour_gate = GATES["pilot+colour"]
    jobs = [(4, PILOT), (4, colour_gate), (6, PILOT)]
    outputs = {key: (pixels, counts) for key, pixels, counts in filter_gated(
        image, noise, project, neutral, step10.PICK, jobs, count_jobs=set(jobs))}
    original, count = outputs[4, PILOT]
    colour, colour_count = outputs[4, colour_gate]
    # The max-phase penalty changes only the colour weights, and only removes
    # weights from the ordinary gate, with the centre included in the count.
    np.testing.assert_allclose(project_y(original, project), project_y(colour, project), atol=5e-6, rtol=0)
    assert np.max(np.abs(original-colour)) > .01
    for n in (count, colour_count):
        assert np.min(n) >= 1 and np.max(n) <= 81.0001
    # Running search 4 in a search-6 stream leaves exactly the same result.
    _, solo, solo_count = next(filter_gated(image, noise, project, neutral, step10.PICK, [(4, PILOT)],
                                           count_jobs={(4, PILOT)}))
    np.testing.assert_array_equal(solo, original)
    np.testing.assert_array_equal(solo_count, count)
    # A constant patch has no pilot response and keeps its value exactly.
    flat = np.full_like(image, 16.)
    _, same, effective = next(filter_gated(flat, noise, project, neutral, step10.PICK, [(4, PILOT)],
                                           count_jobs={(4, PILOT)}))
    np.testing.assert_array_equal(same, flat)
    np.testing.assert_array_equal(effective, 81)
    gap = measure_gap(np.array([5., 3., 1., 3., 5.]), 0, 4)
    assert gap["gap_fwhm_px"] == 2. and gap["post_width_px"] == 2. and gap["depth_pct"] == 80.
    eye = np.zeros((80, 512, 3), np.uint8)
    eye[..., 2] = 12
    eye[:12, :, 0] = 30
    assert warmth(eye)["y36-48"] == -12 and warmth(eye)["lid_minus_eye"] == 30


def review(path, previous):
    result = read_json(path/"metrics.json")
    step10_receipt = read_json(previous/"metrics.json")
    axes = {*PICKS, "side-by-side"}
    sheets = {(s["axis"], s["crop"], s["zoom"]): s for s in result["sheets"]}
    assert len(sheets) == len(result["sheets"])
    assert set(sheets) == {(axis, key, zoom) for axis in axes for key in CROP_ORDER
                           for zoom in ((100, 305) if key in INSETS else (100,))}
    assert all(item["pass"] for item in shadow_guard(result["crops"]["0790-shadow"]["scores"]).values())
    panel_count = 0
    for key in CROP_ORDER:
        size = tuple(result["crops"][key]["rect"][2:])
        old, = (s for s in step10_receipt["sheets"] if
                (s["axis"], s["crop"], s["zoom"]) == ("combinations", key, 100))
        for axis in axes:
            sheet = sheets[axis, key, 100]
            if axis in PICKS:
                base = PICKS[axis]
                expected_columns = [GRAIN, base, *(f"{base}+{suffix}" for suffix in GATES), DXO]
            else:
                expected_columns = [GRAIN, *result["selected"].values(), DXO]
            assert sheet["columns"] == expected_columns
            for label in expected_columns:
                pixels = step10.extract_panel(path, sheet, label, size)
                if label in (*PICKS.values(), GRAIN, DXO):
                    np.testing.assert_array_equal(pixels, step10.extract_panel(previous, old, label, size))
                elif axis == "side-by-side":
                    pick, = (p for p, winner in result["selected"].items() if winner == label)
                    np.testing.assert_array_equal(pixels, step10.extract_panel(path, sheets[pick, key, 100], label, size))
                if key in INSETS:
                    inset = Image.fromarray(pixels[INSETS[key]])
                    dims = (round(inset.width*3.05), round(inset.height*3.05))
                    expected = np.asarray(inset.resize(dims, Image.Resampling.NEAREST))
                    np.testing.assert_array_equal(expected, step10.extract_panel(path, sheets[axis, key, 305], label, dims))
                    panel_count += 1
                panel_count += 1
    index = (path/"index.html").read_text(encoding="utf-8")
    assert all(s["file"] in index for s in sheets.values())
    assert all((path / name).exists() and name in index for name in ("metrics.json", "NOTES.md"))
    print(f"{len(sheets)} sheets and {panel_count} panels verified.")


def main():
    parent = step1.CB / "output/review/high-iso-denoise"
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--review", type=Path, nargs="?", const=parent / "step11-gated-pilot")
    parser.add_argument("--step10", type=Path, default=parent / "step10-clean-grain")
    args = parser.parse_args()
    cv2.setNumThreads(1)
    synthetic()
    print("Synthetic split-weight, search reach, constant-field and profile checks passed.")
    if args.review:
        review(args.review, args.step10)


if __name__ == "__main__":
    main()
