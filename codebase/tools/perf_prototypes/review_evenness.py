"""Review exact native CPU tiles against the pre-prototype CPU reconstruction."""
from argparse import ArgumentParser
from dataclasses import replace
from functools import lru_cache
from html import escape
import json
from pathlib import Path
import subprocess
from types import ModuleType

import numpy as np

from hdr_finisher import denoise_clean_split as split
from .review import (CONTROLS, ad, canon_ladder, check_source, extract, focus,
                     manifest_files, marking, marks, metric, ship, _png)

BASE = "319e380f"
LEVELS = (0., .65, 1.)
PHOTOS = ("IMG_0790.CR2", "_DSC7970.ARW")
TILE = ad.TILE_SIZE


def baseline():
    root = Path(__file__).resolve().parents[3]
    code = subprocess.check_output(
        ["git", "cat-file", "blob", f"{BASE}:codebase/backend/hdr_finisher/denoise_grain.py"], cwd=root)
    module = ModuleType("hdr_finisher._before_evenness")
    exec(compile(code, f"{BASE}:denoise_grain.py", "exec"), module.__dict__)
    return module


def review_photo(folder, name, original, reference, sha256, areas):
    path = check_source(name, sha256)
    scene, metadata = marking.develop(path, cleanup=True)
    del metadata
    # Both marked references have identity orientation. Their source grids,
    # mark coordinates, and Fit calibration must be the same here.
    assert tuple(reference["shape"]) == scene.shape[:2] and reference["orientation"] == 0
    h, w = scene.shape[:2]
    read = lambda y, x, b, r: scene[y:b, x:r]
    model = ad.estimate_adaptive_model(scene, workers=1)
    fit = ship.fit_grain(h, w, read, model, CONTROLS)
    margin = split.colour_margin(True, True, True, CONTROLS.protect_color_edges)
    lift = reference["spots"]["lift_ev"]

    @lru_cache(maxsize=24)
    def tile(y, x, level, after):
        settings = replace(CONTROLS, grain_evenness=level)
        args = (read, h, w, (y, x), TILE, margin, model, settings, fit if level else None)
        base, source_y, var, region, *shift = (ship if after else original)._split_tile(*args)
        fringe, spots = split.colour_deltas(base, source_y, var, settings, splotches=True, fringes=True)
        wave = base[region]
        cleaned = split.apply(wave, fringe[region], spots[region], settings.color_splotches)
        # Only the colour step is subject to the sign/Y invariant. Applying
        # the intentional signed Y shift afterward is equivalent to changing
        # brightness grain, and is not a colour correction.
        bound = 8 * np.finfo(np.float32).eps * ((np.abs(wave) + np.abs(cleaned)) @ ship.LUMA)
        assert not np.any((wave >= 0) & (cleaned < 0))
        assert np.all(np.abs(cleaned @ ship.LUMA - wave @ ship.LUMA) <= bound)
        if shift and shift[0] is not None:
            cleaned += np.float32(level) * shift[0][region][..., None]
        return cleaned

    def crop(rect, level, after):
        x, y, r, b = rect
        result = np.empty((b-y, r-x, 3), np.float32)
        for yy in range(y // TILE * TILE, b, TILE):
            for xx in range(x // TILE * TILE, r, TILE):
                a, c = max(xx, x), min(xx + TILE, r)
                d, e = max(yy, y), min(yy + TILE, b)
                result[d-y:e-y, a-x:c-x] = tile(yy, xx, level, after)[d-yy:e-yy, a-xx:c-xx]
        return result

    spot_data = reference["spots"]["points"]
    # Keep the frozen flat-grain window and show a separate marked spot.
    flats = next(v for v in reference["grain"] if v["area"] == "S1")
    x, y, r, b = flats["rect_sensor"]
    alternatives = [p for p in spot_data if not (x <= p["mark"][0] < r and y <= p["mark"][1] < b)]
    mark = max(alternatives, key=lambda p: p["fixed"][0]["colour_score"])["mark"]
    edge = next(v for v in reference["grain"] if v["area"] == ("S2" if name.startswith("IMG") else "D1"))
    views = [
        ("Flat grain", flats["title"], flats["rect_sensor"]),
        ("Marked spot", f"Fixed spot at {tuple(mark)}", focus(scene.shape, *mark)),
        ("Edge", edge["title"], edge["rect_sensor"]),
    ]
    rows, sites = [], {}
    for i, level in enumerate(LEVELS):
        for j, (label, title, rect) in enumerate(views):
            pair = [crop(rect, level, after) for after in (False, True)]
            delta, heat = metric.delta(*pair, lift)
            pictures = [metric.display(v, lift) for v in pair] + [heat]
            rows.append({
                "kind": label, "title": title, "rect": list(rect), "level": level,
                "images": _png(folder, f"{Path(name).stem}-{i}-{j}", pictures,
                               ["Before", "Decoupled", "Difference ×5"]),
                "grain": [metric.grain(v) for v in pair], "delta": delta,
            })
        readings = {"fixed": [0, 0], "peak": [0, 0]}
        for area in areas:
            points = [p for p in spot_data if p["area"] == area["id"]]
            if not points:
                continue
            # Preserve the scorer's original display window and coordinates.
            rect = marks.rectangle(area, w, h, 16)
            left, top = rect[:2]
            shown = [marks.display_axes(crop(rect, level, after), lift) for after in (False, True)]
            for point in points:
                for cohort, coord, key in (("fixed", "mark", "fixed"), ("peak", "peak", "historical_method")):
                    off = point[key][0]
                    if off["colour_score"] <= 2:
                        continue
                    x, y = point[coord]
                    for i, image in enumerate(shown):
                        score = canon_ladder.site_scores(image, x-left, y-top)
                        readings[cohort][i] += int(score["colour"] <= 2 * off["colour_grain"])
        sites[str(level)] = readings
    tile.cache_clear()
    flat = next(r for r in rows if r["kind"] == "Flat grain" and r["level"] == 1)
    legacy = flats["grain"]["Current Clean Grain"]
    rms = flat["grain"][1]["luma_grain_rms"] / legacy["luma_grain_rms"]
    wavelength = flat["grain"][1]["wavelength_px"] / legacy["wavelength_px"]
    expected = {key: reference["spots"][key]["cleared"]["Variant A"] for key in ("fixed", "peak")}
    passed = .85 <= rms <= 1.15 and .9 <= wavelength <= 1.1 and all(
        sites["1.0"][key][1] >= count for key, count in expected.items())
    print(name, f"RMS {rms:.4f}, wavelength {wavelength:.4f}, site counts {sites['1.0']}, "
                f"expected {expected}, {'PASS' if passed else 'FAIL'}", flush=True)
    return {"lift": lift, "rows": rows, "sites": sites, "expected": expected, "passed": passed,
            "rms_ratio": rms, "wavelength_ratio": wavelength,
            "cohorts": {key: reference["spots"][key]["cohort"] for key in expected}}


def write_html(folder, data):
    parts = ['''<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Grain Evenness crop review</title>
<link rel="stylesheet" href="../../frontend/visual-tokens.css">
<style>
body{background:var(--app);color:var(--text);margin:0}
main{max-width:1100px;margin:auto;padding:28px;font-family:var(--font-body);font-size:var(--font-size-md);line-height:var(--line-height-normal)}
h1,h2,h3{font-family:var(--font-title);font-weight:var(--font-weight-medium);line-height:var(--line-height-tight)}
h1{font-size:var(--font-size-display)}
h2{font-size:var(--font-size-3xl)}
h3{font-size:var(--font-size-xl)}
button{font:inherit;color:var(--text);border:1px solid var(--border);border-radius:var(--radius-2);background:var(--raised);padding:.4em .8em}
button[aria-pressed=true]{background:var(--accent-bed);border-color:var(--accent);font-weight:var(--font-weight-semibold)}
.controls{position:sticky;top:0;background:var(--panel);padding:12px 0;display:flex;gap:8px;align-items:center}
.strip{display:flex;gap:12px;flex-wrap:wrap}figure{margin:0}
figcaption,.note{color:var(--muted);font-size:var(--font-size-sm)}
.card{padding:14px;border-top:1px solid var(--border)}
img{display:block;image-rendering:pixelated} .fail{color:var(--error-text)}
</style>
<main><h1>Grain Evenness crop review</h1>
<p>Before and prototype use the same native CPU tiles, noise fit, and Large Color Splotches.
The prototype sets the colour cleanup from the pre-Evenness picture, then changes brightness grain.
These are fixed-lift diagnostic pictures in SDR, not the authored grade or an HDR delivery check.
Crops are shown without resizing at 100% browser zoom. The difference map amplifies changes by 5×.</p>
<nav class="controls" aria-label="Grain Evenness"><span>Grain Evenness</span>''']
    for level in LEVELS:
        parts.append(f'<button data-choice="{level}" aria-pressed="{str(level == .65).lower()}">{level:.0%}</button>')
    parts.append("</nav>")
    for photo, result in data.items():
        result_text = "PASS" if result["passed"] else "FAIL"
        parts.append(f'<section><h2>{escape(photo)} · lift +{result["lift"]:.2f} EV</h2>'
                     f'<p class="{"" if result["passed"] else "fail"}">100% quality gate · {result_text} · '
                     f'flat grain {result["rms_ratio"]:.3f}× and wavelength {result["wavelength_ratio"]:.3f}× '
                     'against the original Phase 1 reference. Fixed spots use the original marks and cutoffs.</p>')
        for level in LEVELS:
            parts.append(f'<div data-level="{level}" {"hidden" if level != .65 else ""}>')
            status = result["sites"][str(level)]
            parts.append(f'<p>Fixed spots (before → after) {status["fixed"][0]} → {status["fixed"][1]} / {result["cohorts"]["fixed"]}'
                         f' · Peak-anchored {status["peak"][0]} → {status["peak"][1]} / {result["cohorts"]["peak"]}</p>')
            for row in result["rows"]:
                if row["level"] != level:
                    continue
                parts.append(f'<article class="card"><h3>{escape(row["kind"])} · {escape(row["title"])}</h3><div class="strip">')
                for entry in row["images"]:
                    parts.append(f'<figure><img src="{entry["path"]}" alt="{entry["label"]}" width="{entry["width"]}" '
                                 f'height="{entry["height"]}"><figcaption>{entry["label"]}</figcaption></figure>')
                before, after = row["grain"]
                delta = row["delta"]["dE00"]
                parts.append(f'</div><p class="note">Grain RMS {before["luma_grain_rms"]:.5g} → {after["luma_grain_rms"]:.5g}'
                             f' · Chroma noise {before["chroma_8_32_rms"]:.5g} → {after["chroma_8_32_rms"]:.5g}'
                             f' · ΔE 2000 mean {delta["mean"]:.3f}, p99 {delta["p99"]:.3f}</p></article>')
            parts.append('</div>')
        parts.append('</section>')
    parts.append('''</main><script>
for (const control of document.querySelectorAll('[data-choice]')) {
  control.onclick = () => {
    for (const b of document.querySelectorAll('[data-choice]')) b.setAttribute('aria-pressed', b === control)
    for (const panel of document.querySelectorAll('[data-level]')) panel.hidden = panel.dataset.level !== control.dataset.choice
  }
}
</script></html>''')
    (folder / "index.html").write_text("\n".join(parts), encoding="utf-8")


if __name__ == "__main__":
    cli = ArgumentParser(description=__doc__)
    cli.add_argument("--reference", type=Path, required=True, help="Phase 1 review visual.json (frozen crop and mark positions)")
    cli.add_argument("--output", type=Path, required=True)
    cli.add_argument("--photo", choices=PHOTOS, help="Refresh one photo in an existing review")
    args = cli.parse_args()
    reference = json.loads(args.reference.read_bytes())["photos"]
    originals = baseline()
    hashes = {p["name"]: p["sha256"] for p in manifest_files()}
    areas, _ = marks.inputs()
    (args.output / "crops").mkdir(parents=True, exist_ok=True)
    receipt = args.output / "review.json"
    records = json.loads(receipt.read_bytes()) if args.photo else {}
    for name in (args.photo,) if args.photo else PHOTOS:
        records[name] = review_photo(args.output, name, originals, reference[name], hashes[name], areas[name])
    receipt.write_text(json.dumps(records, indent=2, allow_nan=False), encoding="utf-8")
    write_html(args.output, records)
