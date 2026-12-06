"""Build the offline Step 2 sheets with the Step 1 RAW and metric helpers."""
import argparse
from dataclasses import replace
import gc
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
import resource
from statistics import median
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import perf_counter

HERE = Path(__file__).resolve().parent
STEP1 = HERE.parent / "step1-wavelet"
sys.path.insert(0, str(STEP1))
spec = spec_from_file_location("step1_run", STEP1 / "run.py")
step1 = module_from_spec(spec)
sys.modules[spec.name] = step1
spec.loader.exec_module(step1)

import gate
import review_report

np, cv2, diag = step1.np, step1.cv2, step1.diag
ROOT, CB = step1.ROOT, step1.CB
CURRENT, EV0, MILD = step1.CURRENT, step1.EV0, step1.MILD
APPROVED, FIX = "l1-approved", "l1-gate-fix"
BASE_NAMES = (EV0, MILD)
FIXES = {base: f"{base}+{FIX}" for base in BASE_NAMES}
STRONG = {2: "l2-gate-fix", 3: "l3-gate-fix"}
PRIMARY = (CURRENT, APPROVED, FIX, EV0, FIXES[EV0], MILD, FIXES[MILD])
HIGHLIGHTS = {"IMG_0790.CR2": {"S2": "0790-flames"}, "DSC05293.ARW": {"D2": "5293-lights"}}
LEGACY_DIAGNOSTICS = {"786-darkbody", "0790-shadow", "0790-face"}
STRONG_CROPS = {"786-darkbody", "5622-cheek"}


def base_recipes(frame, model):
    smooth = replace(step1.DEFAULT, grain_evenness=0.)
    return {
        CURRENT: step1.Variant(step1.DEFAULT, model, step1.baseline_fit(frame, model, step1.DEFAULT)),
        EV0: step1.Variant(smooth, model),
        MILD: step1.Variant(smooth, model, radii=step1.wave.MILD_WINDOW),
    }


def render_base(frame, rect, variant, margin):
    region, core = step1.crop_region(frame, rect, margin)
    x, y = rect[:2]
    x0, y0 = x - core[1].start, y - core[0].start
    padded = x0, y0, region.shape[1], region.shape[0]
    rgb = step1.render(frame, padded, variant)
    target = core[1].start, core[0].start, core[1].stop, core[0].stop
    return rgb, (y0, x0), target


def added_pass_checks(rgb, origin, target, exact):
    """Ablate each fix on identical inputs and reconcile approved replay."""
    records = {}
    for label, gate_on, smooth_on in (("approved", False, False), ("gate-only", True, False),
                                      ("smoothed-dd-only", False, True), ("fixed", True, True)):
        rec = {}
        result, = gate.tile(rgb, origin, target, fix_gate=gate_on, smooth_dd=smooth_on, receipt=rec)
        if label == "approved":
            np.testing.assert_array_equal(result, exact)
        records[label] = diag.noise_metrics(result) | {"gates": rec}
    records["before"] = diag.noise_metrics(gate.crop(rgb, target))
    return records


def render_candidates(frame, rect, recipes, *, strong=False, ablate=False):
    images, diagnostics = {}, None
    exact_tile = gate.approved()[2]
    for label, recipe in recipes.items():
        levels = (1, 2, 3) if strong and label == CURRENT else (1,)
        rgb, origin, target = render_base(frame, rect, recipe, gate.halo(levels))
        original = gate.crop(rgb, target)
        images[label] = original.copy()
        if label == CURRENT:
            images[APPROVED], = exact_tile(rgb, origin, target, ("Level 1",))
        fixed_labels = (FIX, *(STRONG[level] for level in levels[1:])) if label == CURRENT else (FIXES[label],)
        for key, output in zip(fixed_labels, gate.tile(rgb, origin, target, levels), strict=True):
            if np.any((original >= 0) & (output < 0)) or not np.isfinite(output).all():
                raise ValueError(f"Invalid signed RGB in {key}")
            np.testing.assert_allclose(output @ gate.ca.LUMA, original @ gate.ca.LUMA, rtol=2e-7, atol=2e-7)
            images[key] = output
        if ablate and label == CURRENT:
            diagnostics = added_pass_checks(rgb, origin, target, images[APPROVED])
    return images, diagnostics


def benchmark(frame, rect, recipe):
    # Match the approved prototype's production-sized 1280 core where the
    # sensor allows it. Time this extra pass only, with all its halo work.
    x, y, _, _ = rect
    w, h = min(1280, frame.shape[1]), min(1280, frame.shape[0])
    x, y = min(x, frame.shape[1] - w), min(y, frame.shape[0] - h)
    tile = render_base(frame, (x, y, w, h), recipe, gate.halo((1,)))
    exact = gate.approved()[2]
    runners = {"approved": lambda: next(exact(*tile, ("Level 1",))),
               "fixed": lambda: next(gate.tile(*tile))}
    times = {key: [] for key in runners}
    for i in range(7):
        for key in (runners if i % 2 == 0 else reversed(runners)):
            start = perf_counter()
            runners[key]()
            if i:
                times[key].append(perf_counter() - start)
    return {key: {"samples_seconds": values, "18mp_seconds": median(values) * 18e6 / (w*h),
                  "42mp_seconds": median(values) * 42e6 / (w*h)} for key, values in times.items()} | {
                      "core_px": [w, h], "padded_px": list(tile[0].shape[:2][::-1])}


def photo_run(path, by_id, crops, args, handoff, result):
    name = path.name
    frame = step1.load_raw(path)
    model = step1.ad.estimate_adaptive_model(frame, workers=1)
    recipes = base_recipes(frame, model)
    legacy = None
    if set(crops.values()) & LEGACY_DIAGNOSTICS:
        legacy = step1.Variant(step1.STEVE, model, step1.baseline_fit(frame, model, step1.STEVE))
    print(name, frame.shape, "developed and fitted", flush=True)
    photo = result["photos"][name] = {"frame_shape": list(frame.shape), "crops": {}}
    reg = handoff["targets"][name]
    ref = diag.Reference(next(args.refs.glob(f"{path.stem}*xd3*")))
    canon_std = diag.Reference(next(args.refs.glob("IMG_0790*standard*"))) if name.startswith("IMG") else None
    marks = {}
    if name.startswith("IMG"):
        for entry in handoff["smooth"][name]["marks"]:
            k = entry["area"]
            if k not in marks:
                marks[k] = ([], step1.rect_for(by_id, k))
            marks[k][0].append(entry)
    marked_crops = {}
    for area, key in (crops | HIGHLIGHTS.get(name, {})).items():
        print(key, flush=True)
        rect = step1.rect_for(by_id, area)
        x, y, w, h = rect
        raw, stages = render_candidates(frame, rect, recipes, strong=key in STRONG_CROPS,
                                        ablate=key in LEGACY_DIAGNOSTICS | {"5622-cheek"})
        if area in marks:
            marked_crops[area] = {**raw, "legacy-current64": step1.render(frame, rect, legacy)}
        if key in HIGHLIGHTS.get(name, {}).values():
            photo[key] = diag.point_metrics(frame[y:y+h, x:x+w], raw[CURRENT], raw)
            continue

        rec = photo["crops"][key] = {"rect": rect, "delivery": {k: diag.noise_metrics(v) for k, v in raw.items()}}
        if stages:
            rec["ablation_default"] = stages
        if key in LEGACY_DIAGNOSTICS:
            tile = render_base(frame, rect, legacy, gate.halo((1,)))
            exact, = gate.approved()[2](*tile, ("Level 1",))
            rec["ablation_legacy"] = added_pass_checks(*tile, exact)
        dx, dy = reg.get("offset") or reg["local_registrations"][area]["used"]
        target = ref.read(x + dx, y + dy, w, h)
        display_ref = canon_std.read(x + dx, y + dy, w, h) if key == "0790-shadow" else target
        ref_label = "dxo-standard" if key == "0790-shadow" else "dxo-xd3"
        rec["reference_offset_xy"] = [dx, dy]
        rec["reference"] = {ref_label: diag.noise_metrics(display_ref)}
        if key in step1.DETAIL:
            rec["detail_delivery"] = diag.detail_metrics(target, raw[EV0], raw)
        target_y = .09 if key in step1.SHADOW else .14
        lift, ref_lift = (float(np.log2(target_y / max(.00005, float(np.median(v @ gate.ca.LUMA)))))
                          for v in (raw[CURRENT], display_ref))
        rec.update(display_ev=lift, dxo_display_ev=ref_lift)
        if key in step1.SKIN:
            rec["skin_delta_e2000"] = diag.skin_metrics(raw[CURRENT], raw, lift)
            rec["skin_vs_approved_delta_e2000"] = diag.skin_metrics(raw[APPROVED], raw, lift)
        if key in step1.SHADOW:
            mean_y = rec["delivery"][CURRENT]["mean_y"]
            rec["signed_y_change_pct"] = {
                k: 100 * (v["mean_y"] - mean_y) / abs(mean_y) for k, v in rec["delivery"].items()}
        cols = PRIMARY + (tuple(STRONG.values()) if key in STRONG_CROPS else ())
        panels = [(k, diag.pixel_bytes(raw[k], lift)) for k in cols]
        panels.append((ref_label, diag.pixel_bytes(display_ref, ref_lift)))
        step1.add_sheet(args.output, result, name, key, panels, lift, ref_lift)
        if key == "786-blueS":
            inset = np.s_[142:296, 115:278]
            step1.add_sheet(args.output, result, name, key, [(k, img[inset]) for k, img in panels],
                            lift, ref_lift, zoom=3.05)
    if marks:
        result["canon_marks"] = step1.evaluate_marks(marked_crops, marks, PRIMARY)
    if args.timing and name in ("DSC00786.ARW", "IMG_0790.CR2"):
        photo["timing"] = benchmark(frame, step1.rect_for(by_id, "S1"), recipes[CURRENT])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photos", type=Path, default=ROOT.parent / "Photos/HDR Test Images")
    parser.add_argument("--refs", type=Path, default=ROOT.parent / "Photos/DxO References")
    parser.add_argument("--handoff", type=Path, default=ROOT.parent / "ai-handoff-2026-12-06-denoise")
    parser.add_argument("--output", type=Path, default=CB / "output/review/high-iso-denoise/step2-colour-cleanup")
    parser.add_argument("--no-timing", dest="timing", action="store_false")
    args = parser.parse_args()
    cv2.setNumThreads(1)
    args.output.mkdir(parents=True, exist_ok=True)
    areas = json.loads((CB / "tools/denoise_eval/steve-areas-2026-11-18.json").read_text())["photos"]
    handoff = {name: json.loads((args.handoff / "astra-work" / (name + ".json")).read_text())
               for name in ("targets", "smooth")}
    source_revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    results = {"base_source_revision": source_revision, "approved_revision": gate.APPROVED_REV,
               "photos": {}, "sheets": []}
    with TemporaryDirectory(prefix="profile-", dir=args.output) as profile:
        step1.config.APP_DATA_DIR = Path(profile)
        for name, crops in step1.CROPS.items():
            photo_run(args.photos / name, {a["id"]: a for a in areas[name]}, crops, args, handoff, results)
            json.dumps(results, allow_nan=False)
            gc.collect()
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    results["peak_rss_mib"] = rss / (1024**2 if sys.platform == "darwin" else 1024)
    (args.output / "metrics.json").write_text(json.dumps(results, indent=2, allow_nan=False) + "\n")
    review_report.write(args.output, results, PRIMARY, FIXES, tuple(STRONG.values()))


if __name__ == "__main__":
    main()
