"""Check colour repair guards and every published sheet against its source."""

import argparse
from pathlib import Path

from PIL import Image

from run_edge_colour import AXES, BACKGROUND_AXES, BEST, RED_BACKGROUND, REVIEW_INSETS
from cleanup import fix_fringe, fix_specks, speck_evidence
from stages import (BASE, CROP_ORDER, DIAGNOSTIC_CROPS, DXO, GRAIN, LUMA, OPP,
                    STEP11_PICK, cv2, np, read_json, step1, step10)


def check_synthetic():
    rgb = np.full((65, 65, 3), .12, dtype=np.float32)
    sigma = np.full(rgb.shape[:2], .012, dtype=np.float32)
    tinge = np.array([.07, -.025, .07], dtype=np.float32)
    tinge -= (tinge @ LUMA) / LUMA.sum()
    rgb[16:18, 16:18] += tinge       # Unsupported 2×2 chroma impulse.
    rgb[16, 48] += tinge + .08      # Small bright coloured detail.
    rgb[48, 10:30] += tinge         # Supported single-pixel coloured line.
    result, mask = fix_specks(rgb, speck_evidence(rgb, sigma, LUMA, OPP), "high", LUMA, OPP)
    expected = np.zeros_like(mask)
    expected[16:18, 16:18] = True
    np.testing.assert_array_equal(mask, expected)
    np.testing.assert_array_equal(result[~mask], rgb[~mask])
    np.testing.assert_allclose(result[mask], .12, atol=2e-8, rtol=0)
    np.testing.assert_allclose(result @ LUMA, rgb @ LUMA, atol=3e-8, rtol=0)

    edge = np.full_like(rgb, .12)
    edge[:, 32:] += np.array([.015, .035, .17], np.float32)
    edge[:, 31] += tinge
    repaired = fix_fringe(edge, sigma, "shoulders-high", LUMA, OPP)
    np.testing.assert_array_equal(repaired[:, 10], edge[:, 10])
    np.testing.assert_array_equal(repaired[:, 50], edge[:, 50])
    np.testing.assert_allclose(repaired @ LUMA, edge @ LUMA, atol=3e-8, rtol=0)
    assert np.linalg.norm((repaired[32, 31] - edge[32, 30]) @ OPP.T) < .4 * np.linalg.norm(tinge @ OPP.T)


def published_sheets(output, step11):
    result = read_json(output / "metrics.json")
    receipt = read_json(step11 / "metrics.json")
    native_step11 = {s["crop"]: s for s in receipt["sheets"] if s["axis"] == "search-30" and s["zoom"] == 100}
    natives = {(s["axis"], s["crop"]): s for s in result["sheets"] if s["zoom"] == 100}
    seen = set()
    for sheet in result["sheets"]:
        key, axis, zoom = (sheet[name] for name in ("crop", "axis", "zoom"))
        detail = sheet.get("detail")
        seen.add((key, axis, zoom, detail))
        original_size = tuple(result["crops"][key]["rect"][2:])
        expected_labels = [GRAIN, BASE, *AXES[axis][2], DXO]
        assert sheet["columns"] == expected_labels
        with Image.open(output / sheet["file"]) as image:
            image.verify()
        for label in sheet["columns"]:
            if label in (GRAIN, BASE, DXO):
                source = STEP11_PICK if label == BASE else label
                expected_pixels = step10.extract_panel(step11, native_step11[key], source, original_size)
            elif axis != "diagnosis" and zoom == 305:
                expected_pixels = step10.extract_panel(output, natives[axis, key], label, original_size)
            else:
                continue
            image = Image.fromarray(expected_pixels)
            if zoom == 305:
                inset = RED_BACKGROUND if detail else REVIEW_INSETS[key]
                image = Image.fromarray(expected_pixels[inset])
                image = image.resize((round(image.width*3.05), round(image.height*3.05)), Image.Resampling.NEAREST)
            actual = step10.extract_panel(output, sheet, label, image.size)
            np.testing.assert_array_equal(actual, np.asarray(image), err_msg=f"{sheet['file']} · {label}")
    assert len(seen) == len(result["sheets"])
    expected = {(key, "diagnosis", 305, None) for key in DIAGNOSTIC_CROPS}
    expected.update((key, axis, zoom, None) for axis in AXES if axis != "diagnosis" for key in CROP_ORDER
                    for zoom in ((100, 305) if key in REVIEW_INSETS else (100,)))
    expected.update(("786-redT", axis, 305, "Upper-right background") for axis in BACKGROUND_AXES)
    assert seen == expected
    for key, row in result["crops"].items():
        if "shadow_guard" in row:
            assert all(field["pass"] for field in row["shadow_guard"][BEST].values()), key
        if "width_guard" in row:
            assert all(trace[BEST]["pass"] for trace in row["width_guard"].values()), key
    face = result["crops"]["0790-face"]["magenta_speck"]["scores"]
    assert face[BEST]["peak_blue_minus_green_byte"] < face[BASE]["peak_blue_minus_green_byte"]
    eye = result["crops"]["5622-cheek"]["catchlight"]["scores"]
    assert eye[BEST]["speck_pixels"] == 0
    print(f"Verified {len(seen)} sheets, reference pixels, insets and finalist guards.")


def main():
    review = step1.CB / "output/review/high-iso-denoise"
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=review / "step12-edge-colour")
    parser.add_argument("--step11", type=Path, default=review / "step11-gated-pilot")
    parser.add_argument("--synthetic-only", action="store_true")
    args = parser.parse_args()
    cv2.setNumThreads(1)
    check_synthetic()
    print("Synthetic chroma impulse, coloured line, bright point and rim checks passed.")
    if not args.synthetic_only:
        published_sheets(args.output, args.step11)


if __name__ == "__main__":
    main()
