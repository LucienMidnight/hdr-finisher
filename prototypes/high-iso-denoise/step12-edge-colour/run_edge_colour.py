"""Render the Step 12 offline CPU review from the verified Step 11 base."""

import argparse
from html import escape
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory

from stages import (BASE, CROPS, CROP_ORDER, DIAGNOSIS, DIAGNOSTIC_CROPS, DXO, GRAIN, INSETS,
                    LUMA, MACHINE, OPP, SETTING, STEP11_PICK, build_confidence, check_step11,
                    cv2, develop_stages, load_areas, np, prior, read_json, step1, step8, step10)
from sweep_page import add_sheets

from cleanup import FRINGE, SPECK, fix_fringe, fix_specks, speck_evidence
from measure import catchlight, face_speck, rim_scores, shadow_guard, width_guard


FRINGE_LABELS = tuple(f"base+fringe-{name}" for name in FRINGE)
SPECK_LABELS = tuple(f"base+speck-{name}" for name in SPECK)
BEST_FRINGE = "shoulders-high"
BEST_SPECK = "high"
OTHER_COMBO = "base+fringe-shoulders-low+speck-low"
BEST = "edge-best"
AXES = {
    "diagnosis": ("Stage diagnosis", "Follow the cyan line around the inner S bends and compare the colour at the eye corner.", DIAGNOSIS),
    "fringe": ("Edge fringe repair", "Compare how much cyan leaves the S rim and whether the railing ridges and eyelid keep their shape.", FRINGE_LABELS),
    "speck": ("Colour speck repair", "Look beside the Canon face for the magenta spot and in the red T background for isolated red flecks.", SPECK_LABELS),
    "combinations": ("Combinations", "Check the S, railing, eye reflection and face together, then compare the lifted shadow grain at 100%.", (OTHER_COMBO, BEST)),
}
REVIEW_INSETS = {**INSETS, "786-blueS": np.s_[148:320, 114:389],
                 "0790-face": np.s_[209:299, 103:193],
                 "5622-cheek": np.s_[:281, 301:512]}
RED_BACKGROUND = np.s_[21:88, 382:463]
BACKGROUND_AXES = ("speck", "combinations")


def alternatives(stages):
    mixed, sigma = (stages[k] for k in ("mixed", "chroma_sigma"))
    views, detected = {}, {}
    fringe_views = {}

    def guided(rgb):
        return step10.clean_colour(rgb, SETTING.colour[0], sigma, LUMA, OPP)

    for name in FRINGE:
        fringe_views[name] = fix_fringe(mixed, sigma, name, LUMA, OPP)
        views[f"base+fringe-{name}"] = guided(fringe_views[name])
    evidence = speck_evidence(mixed, sigma, LUMA, OPP)
    for name in SPECK:
        label = f"base+speck-{name}"
        rgb, detected[label] = fix_specks(mixed, evidence, name, LUMA, OPP)
        views[label] = guided(rgb)
    for label, fringe, speck in ((OTHER_COMBO, "shoulders-low", "low"), (BEST, BEST_FRINGE, BEST_SPECK)):
        rgb, detected[label] = fix_specks(fringe_views[fringe], evidence, speck, LUMA, OPP)
        views[label] = guided(rgb)
    return views, detected


def write_index(output, result):
    sections = []
    for axis, (title, cue, _) in AXES.items():
        crops = DIAGNOSTIC_CROPS if axis == "diagnosis" else CROP_ORDER
        figures = []
        for crop in crops:
            sheets = [s for s in result["sheets"] if s["axis"] == axis and s["crop"] == crop]
            strips = []
            for i, sheet in enumerate(sheets):
                file, zoom = sheet["file"], sheet["zoom"]
                detail = f' · {sheet["detail"]}' if "detail" in sheet else ""
                summary = f'{zoom}%{detail} · <a href="{file}">Open PNG</a>'
                img = (f'<img src="{file}" loading="lazy" width="{sheet["width"]}" height="{sheet["height"]}"'
                       f' alt="{escape(title)} on {crop} at {zoom}%">')
                strips.append(f'<details{" open" if i == 0 else ""}><summary>{summary}</summary>'
                              f'<div class="strip" tabindex="0">{img}</div></details>')
            figures.append(f'<h3>{crop}</h3>{"".join(strips)}')
        sections.append(f'<section id="{axis}"><h2>{escape(title)}</h2><p>{escape(cue)}</p>'
                        f'{"".join(figures)}</section>')
    nav = " · ".join(f'<a href="#{key}">{escape(title)}</a>' for key, (title, _, _) in AXES.items())
    (output / "index.html").write_text(f"""<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Step 12 · Edge colour and specks</title>
<style>
body {{ color:#eee; background:#202225; font:16px/1.5 system-ui,sans-serif; padding:20px; }}
main {{ max-width:1540px; margin:auto; }} a {{ color:#a5ccff; }}
section {{ margin-top:2.5rem; }} h3 {{ margin-bottom:.35rem; }} details {{ margin-bottom:.6rem; }}
summary {{ cursor:pointer; }} .strip {{ overflow-x:auto; margin-top:.5rem; }}
.strip img {{ display:block; max-width:none; }}
</style>
<main>
<h1>Step 12 · Edge colour and specks</h1>
<p>Scroll the sheets sideways. The 100% sheets show the whole crops at native size.
The 305% insets keep pixel edges visible.</p>
<p><a href="metrics.json">Scores and exact pixel checks</a> · <a href="NOTES.md">Review notes</a></p>
<nav aria-label="Comparison sections">{nav}</nav>
{''.join(sections)}
</main>
</html>
""", encoding="utf-8")


def capture(args, scratch, result, receipt):
    """Verify all seven unchanged bases before rendering candidate sheets."""
    areas = load_areas()
    targets = read_json(args.handoff / "astra-work/targets.json")
    confidence = build_confidence(scratch)
    for photo, keys in CROPS.items():
        for key, row, packed, core, develop_args, model in prior.photo_crops(
                args, photo, keys, areas[photo], targets[photo], confidence, result):
            core, stages = develop_stages(packed, core, develop_args, model, key in DIAGNOSTIC_CROPS)
            references = row.pop("views")
            row.pop("time_s")
            pixels = step8.pixels_for(row, references | {BASE: stages[BASE][core]})
            row["exact_step11_pixels"] = check_step11(key, row, pixels, args.step11, receipt)
            row["photo"] = photo
            np.savez(scratch / f"{key}.npz", **stages, **references, core=[[s.start, s.stop] for s in core])
            print(f"  {key}: {row['exact_step11_pixels'][BASE]:,} base pixels match Step 11", flush=True)


def review_crop(output, result, key, row, stages):
    core = tuple(slice(*bounds) for bounds in stages["core"])
    filtered, detected = alternatives(stages)
    views = {GRAIN: stages[GRAIN], DXO: stages[DXO], BASE: stages[BASE][core]}
    views.update({label: rgb[core] for label, rgb in filtered.items()})
    pixels = step8.pixels_for(row, views)
    labels = tuple(filtered)
    delta = {label: float(np.max(np.abs((rgb-views[BASE]) @ LUMA)))
             for label, rgb in views.items() if label in filtered}
    y_scale = float(np.max(np.abs(views[BASE] @ LUMA)))
    limit = max(y_scale, 1e-6) * 5e-7
    if any(value > limit for value in delta.values()):
        raise ValueError(f"{key}: chroma repair changed luminance above float32 tolerance")
    row["max_linear_Y_delta"] = delta
    row["linear_Y_tolerance"] = limit
    row["scores"], row["edge_chroma_traces"], row["flat_px"] = step10.scores.score(key, views, pixels)
    if key in prior.SHADOWS:
        row["shadow_guard"] = shadow_guard(row["scores"], labels)
    if row["edge_chroma_traces"]:
        row["width_guard"] = width_guard(row["edge_chroma_traces"], labels)
    masks = {label: mask[core] for label, mask in detected.items()}
    row["flagged_speck_pixels"] = {label: int(np.count_nonzero(mask)) for label, mask in masks.items()}
    if key == "0790-face":
        row["magenta_speck"] = face_speck(views, pixels)
    if key == "5622-cheek":
        row["catchlight"] = catchlight(pixels, masks)
    inset = REVIEW_INSETS.get(key)
    if inset is not None:
        row["inset_yx"] = [[s.start or 0, s.stop] for s in inset]
    if key in DIAGNOSTIC_CROPS:
        diagnosis = step8.pixels_for(row, {label: stages[label][core] for label in DIAGNOSIS})
        add_sheets(output, result, row["photo"], key, pixels | diagnosis, row, inset,
                   axes={"diagnosis": AXES["diagnosis"]}, zooms=(305,), base=BASE)
        if key == "786-blueS":
            row["rim_fringe"] = rim_scores(pixels | diagnosis)
    comparisons = {label: axes for label, axes in AXES.items() if label != "diagnosis"}
    add_sheets(output, result, row["photo"], key, pixels, row, inset,
               axes=comparisons, zooms=(100, 305) if inset is not None else (100,), base=BASE)
    if key == "786-redT":
        extra = {"sheets": []}
        add_sheets(output, extra, row["photo"], "786-redT-background", pixels, row, RED_BACKGROUND,
                   axes={axis: AXES[axis] for axis in BACKGROUND_AXES}, zooms=(305,), base=BASE)
        result["sheets"].extend(sheet | {"crop": key, "detail": "Upper-right background"}
                                for sheet in extra["sheets"])


def main():
    root = step1.ROOT
    review = step1.CB / "output/review/high-iso-denoise"
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photos", type=Path, default=root.parent / "Photos/HDR Test Images")
    parser.add_argument("--refs", type=Path, default=root.parent / "Photos/DxO References")
    parser.add_argument("--handoff", type=Path, default=root.parent / "ai-handoff-2026-12-06-denoise")
    parser.add_argument("--step11", type=Path, default=review / "step11-gated-pilot")
    parser.add_argument("--output", type=Path, default=review / "step12-edge-colour")
    args = parser.parse_args()
    cv2.setNumThreads(1)
    args.output.mkdir(parents=True, exist_ok=True)
    receipt = read_json(args.step11 / "metrics.json")
    result = {"machine": MACHINE, "base": STEP11_PICK,
              "step11_commit": (args.step11 / "commit.txt").read_text(encoding="utf-8").strip(),
              "fringe_settings": FRINGE, "speck_settings": SPECK,
              "edge_best": f"base+fringe-{BEST_FRINGE}+speck-{BEST_SPECK}", "crops": {}, "sheets": []}
    with TemporaryDirectory(prefix="step12-", dir=args.output) as directory:
        scratch = Path(directory)
        capture(args, scratch, result, receipt)
        for key in CROP_ORDER:
            print(f"  Reviewing {key}", flush=True)
            with np.load(scratch / f"{key}.npz") as stages:
                review_crop(args.output, result, key, result["crops"][key], stages)
    (args.output / "metrics.json").write_text(json.dumps(result, allow_nan=False, indent=2)+"\n", encoding="utf-8")
    write_index(args.output, result)
    shutil.copyfile(Path(__file__).with_name("NOTES.md"), args.output / "NOTES.md")


if __name__ == "__main__":
    main()
