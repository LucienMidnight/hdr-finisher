"""Synthetic output checks and optional verification of a finished review."""

import argparse
from dataclasses import replace
import json
from pathlib import Path
from unittest.mock import patch

from PIL import Image, ImageChops

from run import COLUMNS, CURRENT, CB, coarse, cv2, diag, np, render, step1, y_metrics


def synthetic():
    cv2.setNumThreads(1)
    rng = np.random.default_rng(113)
    split, ad = step1.split, step1.ad
    model = ad.AdaptiveNoiseModel(.001, .00001, 0., ((.8, .4, .18, .081, .03645),) * 3)
    controls = replace(step1.DEFAULT, grain_evenness=0.)
    field = rng.normal(0, 1, (376, 424)).astype(np.float32)
    pattern = diag.blur(field, 7)
    rgb = ((.002 + .005 * field)[..., None] + .035 * pattern[..., None] * split.CHROMA[1]).astype(np.float32)
    recipe = step1.Variant(controls, model)
    stock = coarse.SHIP_WAVELET(rgb, model, controls, None)[0]
    safe = coarse.wavelet(rgb, model, controls, None)[0]
    strong = coarse.wavelet(rgb, model, controls, None, strength=1.5)[0]
    for candidate in (safe, strong):
        y_metrics(stock, candidate)
        assert np.isfinite(candidate).all()
        assert np.any(candidate @ split.LUMA < 0)
    power = [diag.noise_metrics(v)["broad_colour"] for v in (stock, safe, strong)]
    assert power[0] > power[1] > power[2], power
    off = replace(controls, color_noise=0.)
    np.testing.assert_array_equal(coarse.SHIP_WAVELET(rgb, model, off, None)[0], coarse.wavelet(rgb, model, off, None)[0])

    # Independently replace the *output gains* and let shipping reconstruct
    # them. The projected version must retain that same chroma signal.
    old_gain = split._gain

    def replace_chroma_gains(band, variance, controls, model, level, scale):
        stock = old_gain(band, variance, controls, model, level, scale)
        if level < 2:
            return stock
        rows = (model.band_sigmas[0], *(row[:2] + tuple(row[1] * .56**n for n in (1, 2, 3))
                                        for row in model.band_sigmas[1:]))
        # Reuse shipping threshold math with the larger chroma window.
        with patch.object(split, "box", lambda a, r: original_box(a, (3, 3, 4, 5, 6)[level])):
            trial = old_gain(band, variance, controls, replace(model, band_sigmas=rows), level, scale)
        stock[..., 1:] = trial[..., 1:]
        return stock

    original_box = split.box
    with patch.object(split, "_gain", replace_chroma_gains):
        unprojected = coarse.SHIP_WAVELET(rgb, model, controls, None)[0]
    np.testing.assert_allclose(safe @ split.CHROMA.T, unprojected @ split.CHROMA.T, rtol=1e-6, atol=1e-8)
    assert np.max(np.abs((unprojected - stock) @ split.LUMA)) > 2e-7

    # The 112 px halo is checked against a full synthetic window at a
    # nonzero tile origin, retaining the native lattice alignment.
    full = render(rgb, (0, 0, rgb.shape[1], len(rgb)), recipe, strength=1.)
    rect = 184, 153, 70, 91
    np.testing.assert_allclose(render(rgb, rect, recipe, strength=1.), full[153:244, 184:254], atol=2e-7, rtol=2e-7)
    print("Synthetic checks passed: signed Y, stronger coarse suppression, zero-colour identity, independent chroma and halo")


def verify(output):
    result = json.loads((output / "metrics.json").read_text())
    assert tuple(result["columns"]) == COLUMNS
    assert result["peak_rss_mib"] < 2000
    assert not list(output.glob("profile-*"))
    assert len(result["sheets"]) == 11
    index = (output / "index.html").read_text()
    for record in result["sheets"]:
        file = record["file"]
        assert file in index
        folder = output / "columns" / Path(file).stem
        assert {p.stem for p in folder.glob("*.png")} == set(COLUMNS)
        with Image.open(output / file) as rendered:
            for i, key in enumerate(COLUMNS):
                with Image.open(folder / f"{key}.png") as panel:
                    left = 12 + i * (panel.width + 12)
                    crop = rendered.crop((left, 68, left + panel.width, 68 + panel.height))
                    assert ImageChops.difference(crop, panel).getbbox() is None, (file, key)
    reference = CB / "output/review/high-iso-denoise/step2-colour-cleanup/metrics.json"
    if reference.is_file():
        old = json.loads(reference.read_text())
        for name, photo in old["photos"].items():
            for key, record in photo["crops"].items():
                for control in (CURRENT, COLUMNS[1]):
                    before = record["delivery"][control]
                    now = result["photos"][name]["crops"][key]["scene"][control]
                    assert before == now, (key, control)
        print("Both shipping controls match Step 2's numeric receipts exactly")
    print("Verified 11 sheets, 66 labelled crop panels, JSON and review index")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    synthetic()
    if args.output:
        verify(args.output)
