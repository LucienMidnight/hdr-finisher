"""Build and verify the offline Step 13 CPU review."""

import argparse
from dataclasses import asdict
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "step12-edge-colour"))
from run_edge_colour import BEST, BEST_FRINGE, BEST_SPECK, REVIEW_INSETS
from cleanup import edge_structure, fix_fringe, fix_guarded_fringe, fix_specks, speck_evidence
from measure import face_speck, rim_scores, shadow_guard, width_guard
from stages import (BASE, CROPS, CROP_ORDER, DXO, GRAIN, LUMA, OPP, MACHINE,
                    PICK, PILOT, SETTING, build_confidence, cv2, filter_gated,
                    load_areas, np, phase_luminance, prior, read_json, step1, step8, step10)
from sweep_page import add_sheets

import rows
import shadow
from combined_page import CUES, write_index
from coarse_chroma import coarse_band_sigmas, repair_colour, smooth_tangent


SONY = "DSC00786.ARW"
CANON = "IMG_0790.CR2"
DARKBODY, CAST = "786-darkbody", "0790-shadow"
EXTRA = {
    SONY: ("786-dim-ring", (3114, 4100, 640), np.s_[494:559, 435:538]),
    CANON: ("0790-dim-shirt", (640, 2328, 448), np.s_[220:275, 230:320]),
}
INSETS = {key: REVIEW_INSETS[key] for key in ("786-blueS", "786-redT", "5622-cheek", "0790-face")}
ROWS, GATE, GENTLE, REACH = (f"{BEST}+{suffix}" for suffix in
                            ("rows", "shadow-gate", "shadow-gate-gentle", "shadow-gate-reach"))
ALL = "all-best"
DEFAULT_ALL_GATE = "protected"

# Astra's Canon figures were rounded to 0.1 Lab units. The RAW-phase
# figures below are tested within .01 DN to allow small platform drift.
ASTRA_CANON_LAB = (37.9, 4.5)
ASTRA_SONY_DN = ((4.296, 3.754), (4.133, 3.570), (4.326, 3.804), (4.002, 3.561))


def develop(compact, develop_args, model, *, record=None, coarse_step=4, edge_cleanup=True, clean_fringes=True,
            pilot_mode="current"):
    """Replay the selected Step 12 path and keep its pre-grain gate guide."""
    _, meta, noise, _, _ = develop_args
    project, neutral = phase_luminance(meta, LUMA)
    untreated = prior.develop(compact, *develop_args)
    _, filtered, _ = next(filter_gated(compact, noise, project, neutral, PICK,
                                       [(SETTING.search, PILOT)], outlier_safe=edge_cleanup,
                                       pilot_mode=pilot_mode))
    denoised = prior.develop(filtered, *develop_args)
    mixed = step10.mix_grain(denoised, untreated, SETTING)
    band_sigma = np.float32(np.linalg.norm(np.array(model.band_sigmas)[1:, 0]))
    sigma = np.sqrt(step10.variance(denoised, model)) * band_sigma
    style, = SETTING.colour
    base = step10.clean_colour(mixed, style, sigma, LUMA, OPP)
    structure = edge_structure(mixed @ LUMA, mixed @ OPP.T, sigma) if edge_cleanup else None
    if not clean_fringes:
        fringe = mixed
    elif edge_cleanup:
        fringe = fix_guarded_fringe(mixed, sigma, LUMA, OPP, structure)
    else:
        # The published Step 13 review stays reproducible.
        fringe = fix_fringe(mixed, sigma, BEST_FRINGE, LUMA, OPP)
    specks = speck_evidence(mixed, sigma, LUMA, OPP)
    repaired, _ = fix_specks(fringe, specks, BEST_SPECK, LUMA, OPP)
    guided = step10.clean_colour(repaired, style, sigma, LUMA, OPP)
    edge = guided
    if coarse_step is not None:
        tangents = None
        if edge_cleanup:
            default_y = smooth_tangent(mixed @ LUMA, sigma, structure, strength=.65)
            refined_y = smooth_tangent(default_y, sigma, structure, strength=.70) if record is not None else default_y
            tangents = default_y, refined_y
        result = repair_colour(guided, denoised, model, LUMA, OPP, step4=coarse_step,
                               extras=record is not None, tangents=tangents)
        if record is None:
            edge = result
        else:
            edge, extra_y, extra_c = result
            record.update(extra_y=extra_y, extra_c=extra_c)
    guide, sigma_y = shadow.guide_for(denoised, LUMA, project, noise)
    if record is not None:
        record.update(nlm=filtered, untreated=untreated, developed=denoised,
                      mixed=mixed, sigma=sigma, fringe=fringe, repaired=repaired,
                      guided=guided, pre_gate=edge, guide=guide)
    return base, edge, guide, sigma_y


def sheet_for(receipt, key, zoom=100):
    sheet, = (s for s in receipt["sheets"] if s["axis"] == "combinations"
              and s["crop"] == key and s["zoom"] == zoom)
    return sheet


def verify_step12(key, row, pixels, directory, receipt):
    original = receipt["crops"][key]
    for field in ("rect", "dxo_registration_xy", "ev", "ref_ev"):
        if row[field] != original[field]:
            raise ValueError(f"{key}: Step 12 {field} mismatch")
    sheet = sheet_for(receipt, key)
    counts = {}
    for label in (GRAIN, BASE, BEST, DXO):
        image = pixels[label]
        expected = step10.extract_panel(directory, sheet, label, image.shape[:2][::-1])
        np.testing.assert_array_equal(image, expected, err_msg=f"{key} {label} vs Step 12")
        counts[label] = int(image.shape[0] * image.shape[1])
    return counts


def lab_tiles(image):
    h, w = image.shape[:2]
    lab = step10.scores.metrics.lab(image)
    return lab.reshape(h // 32, 32, w // 32, 32, 3).mean(axis=(1, 3))[..., 1:]


def lab_distance(image, target):
    distances = np.linalg.norm(lab_tiles(image) - lab_tiles(target), axis=-1)
    return {"median": float(np.median(distances)), "p90": float(np.quantile(distances, .9))}


def display_row_rms(image):
    y = (image @ np.array([.2126, .7152, .0722]))[32:-32, 32:-32]
    return float(np.sqrt(np.mean(rows.highpass(y.mean(axis=1)) ** 2)))


def check_adviser(raw_rows, canon, sony):
    np.testing.assert_allclose([canon[k]["median"] for k in (BASE, GATE)],
                               ASTRA_CANON_LAB, atol=.05, rtol=0)
    np.testing.assert_allclose([(v["before_DN"], v["after_DN"]) for v in raw_rows.values()],
                               ASTRA_SONY_DN, atol=.01, rtol=0)
    np.testing.assert_allclose(list(sony.values()), (1.092, .973), atol=.005, rtol=0)
    return {"canon_step11_to_DxO_Lab_ab": canon, "sony_withheld_raw_row_RMS": raw_rows,
            "sony_step11_display_row_RMS": sony}


def capture(args, scratch, result, receipt):
    areas = load_areas()
    confidence = build_confidence(scratch)
    darkbody = receipt["crops"][DARKBODY]["rect"]
    # Fit the original exposure as Astra did. Subtract the offsets only from
    # signed, already-cleaned Bayer samples going into NLM below.
    with step1.rawpy.imread(str(args.photos / SONY)) as raw:
        meta = step8.ahd.raw_import._camera_linear_metadata_from_libraw(raw)
        offsets, raw_rows = rows.port(raw.raw_image_visible, meta.raw_black_level[meta.raw_pattern].ravel(), darkbody)
    canon, sony = {}, {}
    for photo, keys in CROPS.items():
        keys = keys.copy()
        registration = {"local_registrations": {
            area: {"used": receipt["crops"][key]["dxo_registration_xy"]} for area, key in keys.items()}}
        if photo in EXTRA:
            key, (x, y, size), _ = EXTRA[photo]
            areas[photo].append({"id": key, "sensor_xy": [x, y], "size": size})
            keys[key] = key
            # Canon and DSC00786 use a global offset for all registered crops.
            registration["local_registrations"][key] = next(iter(registration["local_registrations"].values()))
        for key, row, packed, core, develop_args, model in prior.photo_crops(
                args, photo, keys, areas[photo], registration, confidence, result):
            compact, core = prior.smaller_context(packed, core)
            # The historical Step 13 review pins the Step 12 picture.
            base, edge, guide, sigma_y = develop(compact, develop_args, model, coarse_step=None, edge_cleanup=False)
            references = row.pop("views")
            del row["time_s"]
            row.update(photo=photo, rect=list(row["rect"]), read_sigma_scene_Y=sigma_y)
            pixels = step8.pixels_for(row, references | {BASE: base[core], BEST: edge[core]})
            if key in receipt["crops"]:
                row["exact_step12_pixels"] = verify_step12(key, row, pixels, args.step12, receipt)
            if key == CAST:
                astra = shadow.apply(base, guide, shadow.ASTRA, LUMA)[core]
                px = step8.pixels_for(row, {GATE: astra})[GATE]
                canon = {label: lab_distance(im, pixels[DXO])
                         for label, im in ((BASE, pixels[BASE]), (GATE, px))}
            row_edge, row_guide = edge, guide
            if photo == SONY:
                top = (row["rect"][1] - core[0].start) // 2
                corrected = compact - offsets[top:top + compact.shape[0], None, :]
                row_base, row_edge, row_guide, _ = develop(corrected, develop_args, model, coarse_step=None, edge_cleanup=False)
                if key == DARKBODY:
                    px = step8.pixels_for(row, {ROWS: row_base[core]})[ROWS]
                    sony = {label: display_row_rms(im) for label, im in ((BASE, pixels[BASE]), (ROWS, px))}
            np.savez(scratch / f"{key}.npz", **references, base=base[core],
                     edge=edge, guide=guide, row_edge=row_edge, row_guide=row_guide,
                     core=[[s.start, s.stop] for s in core])

    result["reproduction"] = check_adviser(raw_rows, canon, sony)
    print("Step 12 exact-pixel and Astra reproduction checks passed.", flush=True)


def dim_colour(views, pixels, raw_guide, roi):
    base = (views[BEST][roi] @ OPP.T).mean(axis=(0, 1))
    power = float(base @ base)
    values = {"roi_yx": [[s.start, s.stop] for s in roi],
              "guide_sigma_p10_p50_p90": np.quantile(raw_guide[roi], [.1, .5, .9]).tolist(), "scores": {}}
    for label, rgb in views.items():
        chroma = (rgb[roi] @ OPP.T).mean(axis=(0, 1))
        average_ab = step10.scores.metrics.lab(pixels[label][roi])[..., 1:].mean(axis=(0, 1))
        values["scores"][label] = {"scene_chroma_retained_pct": float(100 * (chroma @ base) / power)
                                  if label != DXO else None, "display_mean_Lab_ab": average_ab.tolist()}
    return values


def review_crop(output, result, key, stages, gates, all_gate):
    row = result["crops"][key]
    core = tuple(slice(*bounds) for bounds in stages["core"])
    edge, guide, row_edge, row_guide = (stages[k] for k in ("edge", "guide", "row_edge", "row_guide"))
    views = {GRAIN: stages[GRAIN], BASE: stages["base"], BEST: edge[core],
             DXO: stages[DXO], ROWS: row_edge[core]}
    variants = {GATE: shadow.ASTRA, GENTLE: shadow.GENTLE}
    if "reach" in gates:
        variants[REACH] = gates["reach"]
    views.update({label: shadow.apply(edge, guide, gate, LUMA)[core] for label, gate in variants.items()})
    protection = None
    if result["all_gate"] == "protected":
        protection = shadow.protect_colour(row_edge, row_guide, LUMA, OPP, row["read_sigma_scene_Y"])
    views[ALL] = shadow.apply(row_edge, row_guide, all_gate, LUMA, protection=protection)[core]
    pixels = step8.pixels_for(row, views)
    labels = (BEST, ROWS, *variants, ALL)
    row["gate_guide_sigma_p10_p50_p90"] = np.quantile(guide[core], [.1, .5, .9]).tolist()
    for label, gate in (variants | {ALL: all_gate}).items():
        keep = shadow.keep_map((row_guide if label == ALL else guide)[core], gate)
        if label == ALL and protection is not None:
            keep += (1 - keep) * protection[core]
        row.setdefault("gate_keep_p10_p50_p90", {})[label] = np.quantile(keep, [.1, .5, .9]).tolist()
        row.setdefault("gated_area_pct", {})[label] = float(100 * np.mean(keep < 1.))
    row["display_pixels_changed_vs_edge_best_pct"] = {
        label: float(100 * np.mean(np.any(pixels[label] != pixels[BEST], axis=2)))
        for label in labels[1:]
    }
    for label in (*variants, ALL):
        rgb = views[ROWS if label == ALL else BEST]
        limit = max(float(np.max(np.abs(rgb @ LUMA))), 1e-6) * 5e-7
        delta = float(np.max(np.abs((views[label] - rgb) @ LUMA)))
        if delta > limit:
            raise ValueError(f"{key} {label}: gate changed luminance by {delta}, limit {limit}")
        row.setdefault("gate_max_linear_Y_delta", {})[label] = delta

    row["scores"], traces, row["flat_px"] = step10.scores.score(key, views, pixels)
    if traces:
        row["edge_chroma_traces"] = traces
        row["width_guard"] = width_guard(traces, labels)
    if key in prior.SHADOWS:
        row["shadow_guard"] = shadow_guard(row["scores"], labels)
        row["display_tile_Lab_ab_distance_to_DxO"] = {
            label: lab_distance(im, pixels[DXO]) for label, im in pixels.items()}
    if key == DARKBODY:
        row["display_row_RMS"] = {label: display_row_rms(im) for label, im in pixels.items()}
    if key == "786-blueS":
        row["rim_fringe"] = rim_scores(pixels)
    if key == "0790-face":
        row["magenta_speck"] = face_speck(views, pixels)
    extra = EXTRA.get(row["photo"])
    if extra and key == extra[0]:
        row["dim_colour"] = dim_colour(views, pixels, guide[core], extra[2])

    inset = INSETS.get(key)
    axes = {"combined": ("Rows and shadow colour", CUES[key], labels)}
    add_sheets(output, result, row["photo"], key, pixels, row, inset,
               axes=axes, zooms=(100, 305) if inset is not None else (100,), base=BASE)


def main():
    root = step1.ROOT
    review = step1.CB / "output/review/high-iso-denoise"
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photos", type=Path, default=root.parent / "Photos/HDR Test Images")
    parser.add_argument("--refs", type=Path, default=root.parent / "Photos/DxO References")
    parser.add_argument("--step12", type=Path, default=review / "step12-edge-colour")
    parser.add_argument("--output", type=Path, default=review / "step13-combined")
    parser.add_argument("--all-gate", choices=("astra", "gentle", "reach", "protected"), default=DEFAULT_ALL_GATE)
    args = parser.parse_args()
    cv2.setNumThreads(1)
    args.output.mkdir(parents=True, exist_ok=True)
    receipt = read_json(args.step12 / "metrics.json")
    result = {"machine": MACHINE, "all_gate": args.all_gate, "crops": {}, "sheets": [],
              "step12_commit": (args.step12 / "commit.txt").read_text(encoding="utf-8").strip()}
    crop_order = (*CROP_ORDER, *(entry[0] for entry in EXTRA.values()))
    with TemporaryDirectory(prefix="step13-", dir=args.output) as directory:
        scratch = Path(directory)
        capture(args, scratch, result, receipt)
        gates = {"astra": shadow.ASTRA, "gentle": shadow.GENTLE, "protected": shadow.PROTECTED}
        with np.load(scratch / f"{DARKBODY}.npz") as stages:
            core = tuple(slice(*bounds) for bounds in stages["core"])
            median = float(np.median(stages["guide"][core]))
        if median >= shadow.ASTRA.full_colour_sigma:
            # Put the target median halfway through the ramp. Keep a generous
            # floor because brightness alone cannot distinguish dim colour from noise.
            gates["reach"] = shadow.Gate(full_colour_sigma=median / .625, floor=.60)
        result["gate_settings"] = {name: asdict(gate) for name, gate in gates.items()}
        result["colour_protection"] = {"contrast_sigma": shadow.COLOUR_CONTRAST_SIGMA,
                                       "relative_contrast": shadow.COLOUR_RELATIVE_CONTRAST,
                                       "signal_sigma": shadow.COLOUR_SIGNAL_SIGMA,
                                       "outline_sigma": shadow.OUTLINE_SIGMA,
                                       "outline_radius_px": shadow.OUTLINE_RADIUS_PX,
                                       "outline_feather_px": shadow.OUTLINE_FEATHER_PX}
        if args.all_gate not in gates:
            raise ValueError("The requested reach gate is unnecessary on this run")
        for key in crop_order:
            print(f"Reviewing {key}", flush=True)
            with np.load(scratch / f"{key}.npz") as stages:
                review_crop(args.output, result, key, stages, gates, gates[args.all_gate])
    (args.output / "metrics.json").write_text(json.dumps(result, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    write_index(args.output, result, crop_order)
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True)
    (args.output / "commit.txt").write_text(revision, encoding="utf-8")
    notes = HERE / "NOTES.md"
    if notes.is_file():
        build_notes = notes.read_text(encoding="utf-8") + f"\nRendered from commit `{revision.strip()}`.\n"
        (args.output / notes.name).write_text(build_notes, encoding="utf-8")


if __name__ == "__main__":
    main()
