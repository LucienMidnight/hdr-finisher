"""Check the gate and verify the published Step 13 panels."""

import argparse
from pathlib import Path

from PIL import Image

from run_combined import (ALL, BASE, BEST, CROP_ORDER, DXO, EXTRA, GATE, GENTLE,
                          GRAIN, INSETS, LUMA, OPP, REACH, ROWS, SONY, np, read_json,
                          rows, shadow, sheet_for, step1, step10)


def check_gate():
    guide = np.array([[-1., .25, .625, 1., 2.]], np.float32)
    samples = np.broadcast_to(np.array([.012, .005, -.002], np.float32), (1, 5, 3))
    np.testing.assert_allclose(shadow.keep_map(guide, shadow.ASTRA), [[0., 0., .5, 1., 1.]])
    np.testing.assert_allclose(shadow.keep_map(guide, shadow.GENTLE), [[.3, .3, .65, 1., 1.]])
    result = shadow.apply(samples, guide, shadow.ASTRA, LUMA)
    np.testing.assert_array_equal(result[:, 3:], samples[:, 3:])
    np.testing.assert_array_equal(result[:, :2, 0], result[:, :2, 2])
    np.testing.assert_allclose(result @ LUMA, samples @ LUMA, rtol=0, atol=1e-9)
    tint = np.array([.3, .1, .1], np.float32)
    cast = np.ones((281, 281, 3), np.float32) * tint
    cast[:, 140:] *= 2
    np.testing.assert_array_equal(shadow.protect_colour(cast, cast @ LUMA, LUMA, OPP, 1.), 0.)
    local = np.full_like(cast, float(tint @ LUMA) / LUMA.sum())
    local[95:186, 95:186] = tint
    amount = shadow.protect_colour(local, local @ LUMA, LUMA, OPP, 1.)
    assert amount[140, 140] > .9 and amount[24, 24] == 0
    guide = np.zeros_like(amount)
    guide[:, 120:161] = 1.5
    outline = shadow.protect_colour(cast, guide, LUMA, OPP, 1.)
    assert outline[140, 105] > .9 and outline[140, 12] < .01
    plane = np.full((80, 640), 30., np.float32)
    offsets, fit = rows.estimate(plane, (200, 400))
    assert fit["gain"] == 0
    np.testing.assert_array_equal(offsets, 0.)


def panel(directory, sheet, key, size):
    return step10.extract_panel(directory, sheet, key, size)


def check_review(output, previous):
    result, step12 = (read_json(folder / "metrics.json") for folder in (output, previous))
    order = (*CROP_ORDER, *(entry[0] for entry in EXTRA.values()))
    columns = [GRAIN, BASE, BEST, ROWS, GATE, GENTLE]
    if "reach" in result["gate_settings"]:
        columns.append(REACH)
    columns += [ALL, DXO]
    expected = {(key, 100) for key in order} | {(key, 305) for key in INSETS}
    sheets = {(s["crop"], s["zoom"]): s for s in result["sheets"]}
    assert len(sheets) == len(result["sheets"])
    assert set(sheets) == expected
    for key in order:
        row = result["crops"][key]
        size = tuple(row["rect"][2:])
        native = sheets[key, 100]
        panels = {label: panel(output, native, label, size) for label in columns}
        if key in CROP_ORDER:
            for label in (GRAIN, BASE, BEST, DXO):
                expected_panel = panel(previous, sheet_for(step12, key), label, size)
                np.testing.assert_array_equal(panels[label], expected_panel, err_msg=f"{key} · {label}")
        if row["photo"] != SONY:
            np.testing.assert_array_equal(panels[BEST], panels[ROWS])
            chosen = {"astra": GATE, "gentle": GENTLE, "reach": REACH}.get(result["all_gate"])
            if chosen:
                np.testing.assert_array_equal(panels[chosen], panels[ALL])
        if result["all_gate"] == "protected":
            if key in ("0790-face", "5622-cheek"):
                np.testing.assert_array_equal(panels[BEST], panels[ALL])
            for trace in row.get("width_guard", {}).values():
                assert trace[ALL] is not None and trace[ALL]["pass"], key
            assert all(item["pass"] for item in row.get("shadow_guard", {}).get(ALL, {}).values()), key
        if key in INSETS:
            inset = sheets[key, 305]
            for label, pixels in panels.items():
                image = Image.fromarray(pixels[INSETS[key]])
                bigger = image.resize((round(image.width*3.05), round(image.height*3.05)),
                                      Image.Resampling.NEAREST)
                np.testing.assert_array_equal(panel(output, inset, label, bigger.size), np.asarray(bigger),
                                              err_msg=f"{key} · {label} inset")
    for sheet in sheets.values():
        assert sheet["columns"] == columns
        with Image.open(output / sheet["file"]) as image:
            assert image.size == (sheet["width"], sheet["height"])
            image.verify()
    index = (output / "index.html").read_text(encoding="utf-8")
    for key in order:
        assert f'<section id="{key}">' in index
    for sheet in sheets.values():
        assert f'src="{sheet["file"]}"' in index
    print(f"Verified {len(sheets)} sheets, all reference pixels and every inset.")


def main():
    review = step1.CB / "output/review/high-iso-denoise"
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=review / "step13-combined")
    parser.add_argument("--step12", type=Path, default=review / "step12-edge-colour")
    args = parser.parse_args()
    check_gate()
    print("Gate knees, constant luminance, bright identity, colour and outline protection, and zero-row control passed.")
    check_review(args.output, args.step12)


if __name__ == "__main__":
    main()
