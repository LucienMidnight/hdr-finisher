"""Render the CPU-only Step 11 review and verify it against the Step 10 PNGs."""

import argparse
from dataclasses import asdict, replace
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from reproduce import build_confidence, cv2, load_areas, np, reproduction, step1, step10, step8
from run_clean_grain import CROP_ORDER, CROPS, DXO, GRAIN, LUMA, MACHINE, OPP, PICK, prior
from sweep import filter_radius, phase_luminance
from sweep_page import add_sheets, write_index

from pilot import COLOUR_GAIN, PILOT, STRONG, filter_gated
from profiles import EYE_BANDS, EYE_COLS, POSTS, RAILING_ROWS, RAILING_SLOPE, railing, warmth


PICKS = {
    "grain-best": "grain-best",
    "search-30": "grain-mix-fine-15+colour-guided-high+search-30",
    "match-low": "grain-mix-fine-15+colour-guided-high+match-low",
}
GATES = {"pilot": PILOT, "pilot-strong": STRONG,
         "pilot+colour": replace(PILOT, colour_deadzone=24.)}
CSR_LIMIT = .05
INSETS = {**step10.ZOOM_INSETS, "0790-railing": np.s_[142:296, 164:327],
          # Include the eye corner and the measured upper-right lid/sclera bands.
          "5622-cheek": np.s_[:281, 349:512]}
CUES = ("Look for the width of the dark railing gaps, the outline of the red T, "
        "warmth spilling from the eyelid into the eye, and any clumps or colour clouds in the lifted shadows.")
AXES = {key: (label, CUES, tuple(f"{label}+{suffix}" for suffix in GATES)) for key, label in PICKS.items()}


def check_step10(key, row, pixels, directory, receipt):
    old = receipt["crops"][key]
    for field in ("rect", "dxo_registration_xy"):
        if list(row[field]) != old[field]:
            raise ValueError(f"{key}: Step 10 {field} mismatch")
    for field in ("ev", "ref_ev"):
        if row[field] != old[field]:
            raise ValueError(f"{key}: Step 10 {field} mismatch")
    sheet, = (s for s in receipt["sheets"] if s["axis"] == "combinations" and
              s["crop"] == key and s["zoom"] == 100)
    exact = {}
    for label in (*PICKS.values(), GRAIN, DXO):
        im = pixels[label]
        expected = step10.extract_panel(directory, sheet, label, (im.shape[1], im.shape[0]))
        np.testing.assert_array_equal(im, expected, err_msg=f"{key} {label} vs Step 10")
        exact[label] = {"matching_pixels": im.shape[0]*im.shape[1], "changed_pixels": 0}
    return exact


def render_variants(packed, core, develop_args, model, row):
    _, meta, noise, _, _ = develop_args
    compact, small_core = prior.smaller_context(packed, core)
    untreated = prior.develop(compact, *develop_args)
    project, neutral = phase_luminance(meta, LUMA)
    original = {label: step10.SETTINGS[label] for label in PICKS.values()}
    views = row.pop("views")
    del row["time_s"]

    def develop(filtered, counts, siblings):
        for match in dict.fromkeys(s.match for _, s in siblings):
            phases = filtered
            if match != "off":
                keep = step10.weak_match_keep(counts, match)
                phases = filtered + keep[..., None]*(compact-filtered)
            rgb = prior.develop(phases, *develop_args)
            var = step10.variance(rgb, model)
            sigma = np.sqrt(var)*np.float32(np.linalg.norm(np.array(model.band_sigmas)[1:, 0]))
            for label, setting in siblings:
                if setting.match == match:
                    mixed = step10.mix_grain(rgb, untreated, setting)
                    for style in setting.colour:
                        mixed = step10.clean_colour(mixed, style, sigma, LUMA, OPP)
                    views[label] = mixed[small_core].copy()

    recipes = sorted({s.recipe for s in original.values()}, key=lambda r: r.search)
    exact_counts = {s.recipe: None for s in original.values() if s.match != "off"}
    for recipe, filtered, _ in filter_radius(compact, noise, project, neutral, recipes,
                                              effective_counts=exact_counts):
        develop(filtered, exact_counts.get(recipe), [(label, s) for label, s in original.items() if s.recipe == recipe])

    jobs = {(s.search, gate): [] for s in original.values() for gate in GATES.values()}
    for label, setting in original.items():
        for suffix, gate in GATES.items():
            jobs[setting.search, gate].append((f"{label}+{suffix}", setting))
    count_jobs = {job for job, siblings in jobs.items() if any(s.match != "off" for _, s in siblings)}
    for job, filtered, counts in filter_gated(compact, noise, project, neutral, PICK, list(jobs), count_jobs=count_jobs):
        develop(filtered, counts, jobs[job])
    return views


def shadow_guard(scores):
    out = {}
    for label in PICKS.values():
        other = label+"+pilot+colour"
        bands = ("CSR_8_40", "CSR_20_64")
        delta = {band: scores[other][band]/scores[label][band]-1. for band in bands}
        out[other] = {"relative_change": delta, "pass": all(d <= CSR_LIMIT for d in delta.values())}
    return out


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_review(directory, result, choices=None):
    axes = AXES.copy()
    if choices:
        axes["side-by-side"] = ("Best pilot options side by side", CUES, tuple(choices.values()))
    (directory / "metrics.json").write_text(json.dumps(result, allow_nan=False, indent=2)+"\n", encoding="utf-8")
    write_index(directory, result, CROP_ORDER, axes=axes, heading="Step 11 · Keep thin gaps and colour edges",
                intro="""Each sheet includes Step 6 best-grain and registered DxO XD3.
The unchanged pick is its first test column. On the Sony eye inset, the upper-right lid and cool
eye band are at the top, and the eye corner is lower down.
<a href="metrics.json">Crop scores and pixel checks</a> · <a href="NOTES.md">Review notes</a>""")


def add_comparison(directory, result, choices):
    """Assemble final sheets from original-size, already verified review panels."""
    winners = {pick: f"{label}+{suffix}" for (pick, label), suffix in zip(PICKS.items(), choices, strict=True)}
    axis = {"side-by-side": ("Best pilot options side by side", CUES, tuple(winners.values()))}
    result["sheets"] = [s for s in result["sheets"] if s["axis"] != "side-by-side"]
    native = {(s["axis"], s["crop"]): s for s in result["sheets"] if s["zoom"] == 100}
    for key, row in result["crops"].items():
        w, h = row["rect"][2:]
        pixels = {
            label: step10.extract_panel(directory, native[pick, key], label, (w, h))
            for pick, label in winners.items()
        }
        for label in (GRAIN, DXO):
            pixels[label] = step10.extract_panel(directory, native["grain-best", key], label, (w, h))
        inset = INSETS.get(key)
        add_sheets(directory, result, row["photo"], key, pixels, row, inset, axes=axis,
                   zooms=(100, 305) if inset is not None else (100,))
    result["selected"] = winners
    write_review(directory, result, winners)


def render(args):
    receipt = read_json(args.step10 / "metrics.json")
    step10_commit = (args.step10 / "commit.txt").read_text(encoding="utf-8").strip()
    result = {
        "machine": MACHINE, "step10_commit": step10_commit, "picks": PICKS,
        "checkout_at_render": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=step1.ROOT,
                                                      text=True).strip(),
        "gates": {label: asdict(gate) for label, gate in GATES.items()}, "extra_colour_gain": COLOUR_GAIN,
        "shadow_csr_max_relative_rise": CSR_LIMIT,
        "railing_profile": {"rows": RAILING_ROWS, "slope": RAILING_SLOPE, "post_windows_x": POSTS},
        "eye_warmth": {"columns": EYE_COLS, "rows": EYE_BANDS, "space": "SDR display R minus B in byte levels"},
        "crops": {}, "sheets": [],
    }
    areas = load_areas()
    targets = read_json(args.handoff / "astra-work/targets.json")
    with TemporaryDirectory(prefix="profile-", dir=args.output) as tmp:
        confidence = build_confidence(Path(tmp))
        result["reproduction"] = reproduction(args.photos, areas, confidence)
        print("Railing reproduction passed before rendering crop sheets.", flush=True)
        # Start with the Canon shadow to validate the colour gate before all the sheets.
        for name in sorted(CROPS, key=lambda name: name != "IMG_0790.CR2"):
            keys = dict(sorted(CROPS[name].items(), key=lambda pair: pair[1] != "0790-shadow"))
            for key, row, packed, core, develop_args, model in prior.photo_crops(
                    args, name, keys, areas[name], targets[name], confidence, result):
                views = render_variants(packed, core, develop_args, model, row)
                pixels = step8.pixels_for(row, views)
                row["photo"] = name
                row["step10_100pct_pixel_check"] = check_step10(key, row, pixels, args.step10, receipt)
                row["scores"], row["edge_chroma_traces"], row["flat_px"] = step10.scores.score(key, views, pixels)
                if key == "0790-shadow":
                    guard = shadow_guard(row["scores"])
                    row["pilot_colour_csr_guard"] = guard
                    print("Colour pilot CSR guard", json.dumps(guard), flush=True)
                    if not all(item["pass"] for item in guard.values()):
                        raise ValueError("Colour pilot breached the 5% shadow CSR guard")
                if key == "0790-railing":
                    row["railing"] = {label: railing(rgb, LUMA) for label, rgb in views.items()}
                if key == "5622-cheek":
                    row["eye_warmth_rb"] = {label: warmth(rgb) for label, rgb in pixels.items()}
                inset = INSETS.get(key)
                row["inset_yx"] = [[s.start or 0, s.stop] for s in inset] if inset is not None else None
                for axis, baseline in PICKS.items():
                    add_sheets(args.output, result, name, key, pixels, row, inset, axes={axis: AXES[axis]},
                               zooms=(100, 305) if inset is not None else (100,), base=baseline)
    write_review(args.output, result)
    return result


def main():
    root = step1.ROOT
    review = step1.CB / "output/review/high-iso-denoise"
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photos", type=Path, default=root.parent / "Photos/HDR Test Images")
    parser.add_argument("--refs", type=Path, default=root.parent / "Photos/DxO References")
    parser.add_argument("--handoff", type=Path, default=root.parent / "ai-handoff-2026-12-06-denoise")
    parser.add_argument("--step10", type=Path, default=review / "step10-clean-grain")
    parser.add_argument("--output", type=Path, default=review / "step11-gated-pilot")
    parser.add_argument("--compare", choices=GATES, nargs=3, metavar="PILOT",
                        help="write final sheets from an existing render, in grain-best, search-30, match-low order")
    args = parser.parse_args()
    cv2.setNumThreads(1)
    args.output.mkdir(parents=True, exist_ok=True)
    if args.compare:
        add_comparison(args.output, read_json(args.output / "metrics.json"), args.compare)
    else:
        render(args)


if __name__ == "__main__":
    main()
