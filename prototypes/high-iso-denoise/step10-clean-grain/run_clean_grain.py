"""Reproduce Steve's Step 9 pick and render the Step 10 offline review."""

import argparse
from collections import defaultdict
from dataclasses import asdict, dataclass, replace
import json
from pathlib import Path
import resource
import subprocess
import sys
from tempfile import TemporaryDirectory

from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "step9-nlm-sweep"))
import run_sweep as prior
from run_sweep import CROPS, CROP_ORDER, DXO, GRAIN, LUMA, MACHINE, OPP, ahd, bayer, cv2, np, step1, step8
from settings import NLM, SETTINGS as STEP9_SETTINGS
from sweep import filter_radius, phase_luminance
from sweep_page import TOP, add_sheets, panel_lefts, write_index

from controls import COLOUR, MATCH_KEEP, MATCH_RAMP, clean_colour, weak_match_keep
from hdr_finisher import denoise_adaptive as adaptive
from tools.denoise_eval.candidates import speck_cleanup
import scores


BASE = "grain-base"
PREVIOUS_PICK = "nlm-strength-75+lum50-col100+patch-r1"
PREVIOUS_RGB = "nlm-blend-full-15"
SMOOTH = "nlm-lum50-col100+blend-fine-15"
PICK = STEP9_SETTINGS[PREVIOUS_PICK].filter
ZOOM_INSETS = {"786-redT": np.s_[124:278, 58:221], "786-blueS": step8.INSETS["786-blueS"],
               "5622-cheek": np.s_[127:281, 349:512]}


@dataclass(frozen=True)
class Setting:
    bayer: str = BASE
    search: int = PICK.search
    mix: str = "off"
    amount: float = 0.
    colour: tuple[str, ...] = ()
    match: str = "off"
    speck: bool = False

    @property
    def recipe(self):
        return replace(STEP9_SETTINGS[self.bayer].filter if self.bayer != BASE else PICK, search=self.search)


SETTINGS = {BASE: Setting()}


def add(label, **kwargs):
    label = f"grain-{label}"
    SETTINGS[label] = Setting(**kwargs)
    return label


MIX = {**{f"luma-{percent}": add(f"mix-luma-{percent}", mix="luma", amount=percent/100)
          for percent in (15, 25, 40)},
       "fine": add("mix-fine-15", mix="fine", amount=.15),
       "base-rgb": add("mix-base-rgb-15", mix="full", amount=.15),
       "rgb": add("mix-rgb-15", bayer=NLM, mix="full", amount=.15)}
COLOURS = tuple(add(f"colour-{style}", colour=(style,)) for style in COLOUR)
MATCHES = tuple(add(f"match-{style}", match=style) for style in ("low", "high"))


def combine(*labels):
    rules = {}
    for label in labels:
        rules.update({k: v for k, v in asdict(SETTINGS[label]).items() if v != getattr(Setting(), k)})
    return add("+".join(label.removeprefix("grain-") for label in labels), **rules)


SEARCH = add("search-30", search=30)
SPECK = add("speck", speck=True)
PAIR = combine(MIX["fine"], "grain-colour-guided-high")
COMBOS = (PAIR, combine(PAIR, MATCHES[0]), combine(PAIR, SEARCH),
          add("smooth-fine-15+colour-guided-high", bayer=SMOOTH, mix="fine", amount=.15, colour=("guided-high",)))
SETTINGS["grain-best"] = replace(SETTINGS[PAIR], colour=("guided-high", "edge-low"))
AXES = {
    "mix": ("Brightness grain", "Restore some of the original grain in brightness only and compare the texture and any returning clumps with the full-colour blends.",
            (MIX["fine"], MIX["luma-15"], MIX["luma-25"], MIX["luma-40"], MIX["base-rgb"], MIX["rgb"])),
    "colour": ("Colour cleanup", "Try three ways to tame coloured flecks without changing brightness and look for colour spreading along the red T, blue S and eyelid.", COLOURS),
    "match": ("Few-match protection", "Keep more of the original where the filter found few similar patches and check whether the shadow shapes survive and whether coloured specks return.", MATCHES),
    "search": ("Search distance", "Look farther for matching patches and compare the broad shadow tints and the blue letter's surface texture.", (SEARCH,)),
    "speck": ("Guarded speck cleanup", "Add the existing post-demosaic research cleanup and check the magenta spot just left of the Canon face.", (SPECK,)),
    "combinations": ("Combinations", "Compare the grain and edge settings together at 100%, including the smoother face setting and the all-round pick.", (*COMBOS, "grain-best")),
}


def extract_panel(directory, sheet, column, size):
    width, height = size
    lefts = list(panel_lefts(sheet["columns"], width))
    x = lefts[sheet["columns"].index(column)]
    with Image.open(directory / sheet["file"]) as png:
        assert png.width == lefts[-1]
        return np.asarray(png.crop((x, TOP, x+width, TOP+height)))


def verify_prior(key, row, pixels, directory, receipt):
    same = {}
    previous = receipt["crops"][key]
    for name in ("rect", "dxo_registration_xy"):
        assert list(row[name]) == previous[name], (key, name)
    for name in ("ev", "ref_ev"):
        assert row[name] == previous[name], (key, name)
    for label, column, axis in ((GRAIN, GRAIN, "combinations"), (BASE, PREVIOUS_PICK, "combinations"),
                                (DXO, DXO, "combinations"), (MIX["rgb"], PREVIOUS_RGB, "blend")):
        candidates = [s for s in receipt["sheets"] if s["axis"] == axis and s["crop"] == key]
        sheet = min(candidates, key=lambda s: s["zoom"])
        image = Image.fromarray(pixels[label])
        if sheet["zoom"] == 305:
            (y0, y1), (x0, x1) = previous["inset_yx"]
            image = image.crop((x0, y0, x1, y1))
            image = image.resize((round(image.width*3.05), round(image.height*3.05)), Image.Resampling.NEAREST)
        expected = extract_panel(directory, sheet, column, image.size)
        np.testing.assert_array_equal(np.asarray(image), expected, err_msg=f"{key} {label} vs Step 9")
        same[label] = sheet["zoom"]
    return same


def mix_grain(rgb, untreated, setting):
    residual = untreated - rgb
    if setting.mix == "luma":
        residual = ((residual @ LUMA)/LUMA.sum())[..., None]
    else:
        residual = prior.blend_residual(residual, setting.mix)
    return rgb + np.float32(setting.amount)*residual


def variance(rgb, model):
    y = rgb @ adaptive.ACESCG_LUMINANCE
    return adaptive._noise_variance(y, model, adaptive._Edges(True, True, True, True, *y.shape))


def render_crop(packed, core, develop_args, model, row):
    _, meta, noise, _, _ = develop_args
    compact, small_core = prior.smaller_context(packed, core)
    untreated = prior.develop(compact, *develop_args)
    project, neutral = phase_luminance(meta, LUMA)
    views = row.pop("views")
    by_radius = defaultdict(set)
    for setting in SETTINGS.values():
        if setting.bayer != NLM:
            by_radius[setting.recipe.radius].add(setting.recipe)
    counts = {PICK: None}
    for recipes in by_radius.values():
        for recipe, filtered, _ in filter_radius(compact, noise, project, neutral, sorted(recipes,
                key=lambda r: r.search), effective_counts=counts):
            for match in dict.fromkeys(s.match for s in SETTINGS.values() if s.recipe == recipe):
                phases = filtered
                if match != "off":
                    keep = weak_match_keep(counts[recipe], match)
                    phases = filtered + keep[..., None]*(compact-filtered)
                    y_slice, x_slice = small_core
                    packed_core = np.s_[y_slice.start//2:(y_slice.stop+1)//2, x_slice.start//2:(x_slice.stop+1)//2]
                    if "effective_colour_matches_p05_p50_p95" not in row:
                        row["effective_colour_matches_p05_p50_p95"] = np.percentile(counts[recipe][packed_core], [5, 50, 95]).tolist()
                    row.setdefault("match_keep_pct", {})[match] = {
                        "active_area_pct": 100*float(np.mean(keep[packed_core] > 0)),
                        "mean_return_pct": 100*float(np.mean(keep[packed_core])),
                    }
                rgb = prior.develop(phases, *develop_args)
                siblings = [(label, s) for label, s in SETTINGS.items() if s.recipe == recipe and s.match == match]
                if any(s.colour or s.speck for _, s in siblings):
                    var = variance(rgb, model)
                    sigma = np.sqrt(var) * np.float32(np.linalg.norm(np.array(model.band_sigmas)[1:, 0]))
                for label, setting in siblings:
                    mixed = mix_grain(rgb, untreated, setting) if setting.mix != "off" else rgb
                    for style in setting.colour:
                        mixed = clean_colour(mixed, style, sigma, LUMA, OPP)
                    if setting.speck:
                        correction, _ = speck_cleanup.cleanup(mixed, model, var, "guarded")
                        mixed = mixed + correction.sum(axis=0) @ adaptive.OPPONENT
                    views[label] = mixed[small_core].copy()

    # The same Step 8 weights fit the larger crop in Step 9. Verify the
    # shared context leaves its visible result identical before using it here.
    base = prior.develop(bayer.nlm(compact, noise), *develop_args)
    rgb_ref = SETTINGS[MIX["rgb"]]
    views[MIX["rgb"]] = mix_grain(base[small_core], untreated[small_core], rgb_ref)
    row.pop("time_s")
    return views


def main():
    root, cb = step1.ROOT, step1.CB
    review = cb / "output/review/high-iso-denoise"
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photos", type=Path, default=root.parent / "Photos/HDR Test Images")
    parser.add_argument("--refs", type=Path, default=root.parent / "Photos/DxO References")
    parser.add_argument("--handoff", type=Path, default=root.parent / "ai-handoff-2026-12-06-denoise")
    parser.add_argument("--step9", type=Path, default=review / "step9-nlm-sweep")
    parser.add_argument("--output", type=Path, default=review / "step10-clean-grain")
    args = parser.parse_args()
    cv2.setNumThreads(1)
    args.output.mkdir(parents=True, exist_ok=True)
    areas = json.loads((cb / "tools/denoise_eval/steve-areas-2026-11-18.json").read_text(encoding="utf-8"))["photos"]
    targets = json.loads((args.handoff / "astra-work/targets.json").read_text(encoding="utf-8"))
    receipt = json.loads((args.step9 / "metrics.json").read_text(encoding="utf-8"))
    result = {"machine": MACHINE, "step9_commit": (args.step9 / "commit.txt").read_text(encoding="utf-8").strip(),
              "checkout_at_render": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip(),
              "settings": {label: {**asdict(s), "filter": asdict(s.recipe)} for label, s in SETTINGS.items()},
              "colour_parameters": COLOUR, "max_weak_match_keep": MATCH_KEEP,
              "weak_match_ramp_effective_counts": MATCH_RAMP, "crops": {}, "sheets": []}
    with TemporaryDirectory(prefix="profile-", dir=args.output) as tmp:
        directory = Path(tmp)
        step1.config.APP_DATA_DIR = directory
        conf = ahd.build(directory)[ahd.CONFIDENCE]
        confidence = step8.floating_confidence(directory, conf)
        for name, keys in CROPS.items():
            for key, row, packed, core, develop_args, model in prior.photo_crops(
                    args, name, keys, areas[name], targets[name], confidence, result):
                views = render_crop(packed, core, develop_args, model, row)
                pixels = step8.pixels_for(row, views)
                row["step9_exact_display_matches_zoom"] = verify_prior(key, row, pixels, args.step9, receipt)
                row["scores"], row["edge_chroma_traces"], row["flat_px"] = scores.score(key, views, pixels)
                if key == "0790-face":
                    row["magenta_speck"] = scores.face_speck(pixels)
                inset = ZOOM_INSETS.get(key)
                row["inset_yx"] = [[s.start, s.stop] for s in inset] if inset else None
                add_sheets(args.output, result, name, key, pixels, row, inset, axes=AXES,
                           zooms=(100, 305) if inset else (100,), base=BASE)
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    result["peak_rss_mib"] = rss / (1024**2 if sys.platform == "darwin" else 1024)
    (args.output / "metrics.json").write_text(json.dumps(result, indent=2, allow_nan=False)+"\n", encoding="utf-8")
    write_index(args.output, result, CROP_ORDER, axes=AXES, heading="Step 10 · Clean Grain",
                intro="""Each sheet includes Step 6 best-grain, Steve’s exact Step 9 pick as grain-base,
and the registered DxO XD3 reference. The full-colour RGB mix at the end of the grain row is the original Step 9 setting.
<a href="metrics.json">Crop scores</a> · <a href="NOTES.md">Review notes</a>""")


if __name__ == "__main__":
    main()
