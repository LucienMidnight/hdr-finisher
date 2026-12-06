"""Run the four-photo offline Step 4 review, one RAW in memory at a time."""

import argparse
from dataclasses import replace
import gc
import json
from pathlib import Path
import resource
import subprocess
import sys
from tempfile import TemporaryDirectory

from pits import ad, BOTH, GUIDE, PIT, WWM, STOCK_VARIANCE, Trial, guide_y, render, split, step1, wave
import page
import cv2
import numpy as np

diag, specks = step1.diag, step1.specks
CURRENT, EV0, MILD = step1.CURRENT, step1.EV0, step1.MILD
SHADOWS = ("786-darkbody", "0790-shadow")
HIGHLIGHTS = {"IMG_0790.CR2": {"S2": "0790-flames"}, "DSC05293.ARW": {"D2": "5293-lights"}}
APPLIED = (GUIDE, PIT, BOTH, WWM + GUIDE, WWM + PIT, WWM + BOTH)
COLUMNS = (CURRENT, EV0, *APPLIED)
DXO = "dxo-xd3"
DETAIL = step1.DETAIL | {"5622-cheek"}


def trials(model, fit):
    stock = step1.Variant(replace(step1.DEFAULT, grain_evenness=0.), model)
    mild = replace(stock, radii=wave.MILD_WINDOW)
    return {
        CURRENT: Trial(step1.Variant(step1.DEFAULT, model, fit)),
        EV0: Trial(stock),
        GUIDE: Trial(stock, guide=True), PIT: Trial(stock, damper=True),
        BOTH: Trial(stock, guide=True, damper=True),
        WWM + GUIDE: Trial(mild, guide=True), WWM + PIT: Trial(mild, damper=True),
        WWM + BOTH: Trial(mild, guide=True, damper=True),
        MILD: Trial(mild),  # Paired measurement baseline, not a sheet column.
    }


def tails(metrics):
    lo, hi = metrics["luma_p01_p99"]
    return abs(lo) / hi


def guide_probe(source, model):
    y = source @ split.LUMA
    residual = (y - diag.blur(y, 3))[diag.INNER]
    dark, light = np.percentile(residual, [5, 95])
    result = {"source_mean_y": float(y[diag.INNER].mean())}
    for name, coarse in (("stock", False), ("coarse", True)):
        g = STOCK_VARIANCE(guide_y(y, coarse), model)[diag.INNER]
        at_dark, at_light = (float(np.median(g[mask]))
                            for mask in (residual <= dark, residual >= light))
        result[name] = {"dark": at_dark, "light": at_light, "ratio": at_light / at_dark}
    return result


def display_tails(rgb, lift):
    y = diag.pixel_bytes(rgb, lift) @ np.array([.2126, .7152, .0722], np.float32)
    d = (y - diag.blur(y, 3))[diag.INNER]
    return [float(100 * (d < -35).mean()), float(100 * (d > 35).mean())]


def marks_metrics(panels, areas):
    keys = tuple(next(iter(panels.values())))
    rows = step1.evaluate_marks(panels, areas, keys)
    for key, rec in rows.items():
        count = {p: {q: 0 for q in ("luma_over_2", "colour_over_2")} for p in ("dark", "light")}
        for mark, anchor in zip(rec["readings"], rows["legacy-current64"]["readings"], strict=True):
            polarity = "dark" if anchor["luma"] < 0 else "light"
            mark["anchor_polarity"] = polarity
            for channel in ("luma", "colour"):
                count[polarity][channel + "_over_2"] += mark[channel + "_score"] > 2
        rec.update(count)
    return {k: v for k, v in rows.items() if k != "legacy-current64"}


def bench(frame, rects, recipes):
    # Ring order changes across rounds to reduce temperature/order effects.
    keys = (EV0, GUIDE, PIT, BOTH, MILD, WWM + GUIDE, WWM + PIT, WWM + BOTH)
    times = {key: [] for key in keys}

    def run_set(key):
        for rect in rects:
            render(frame, rect, recipes[key])

    for i in range(5):
        order = keys[i:] + keys[:i]
        for key in order:
            _, duration = step1.timed(run_set, key)
            if i:
                times[key].append(duration)
    return {"times_s": times, "core_pixels": sum(w * h for _, _, w, h in rects), "machine": "MacBook Neo"}


def lift_for(rgb, target):
    return float(np.log2(target / max(.00005, float(np.median(rgb @ split.LUMA)))))


def photo_run(path, by_id, crops, handoff, refs, output, results, run_timing):
    frame = step1.load_raw(path)
    print(path.name, frame.shape, "developed", flush=True)
    model, model_time = step1.timed(ad.estimate_adaptive_model, frame, workers=1)
    fit, fit_time = step1.timed(step1.baseline_fit, frame, model, step1.DEFAULT)
    recipes = trials(model, fit)
    photo = results["photos"][path.name] = {
        "shape": list(frame.shape), "model": model.as_dict(), "fit": fit,
        "setup_seconds": {"noise_model": model_time, "grain_fit": fit_time},
        "crops": {},
    }
    reg = handoff["targets"][path.name]
    ref = diag.Reference(next(refs.glob(f"{path.stem}*xd3*")))
    by_mark_area, mark_panels = {}, {}
    if path.name == "IMG_0790.CR2":
        for entry in handoff["smooth"][path.name]["marks"]:
            area = entry["area"]
            by_mark_area.setdefault(area, ([], step1.rect_for(by_id, area)))[0].append(entry)
        anchor_fit = step1.baseline_fit(frame, model, step1.STEVE)
        anchor = step1.Variant(step1.STEVE, model, anchor_fit)

    for area, crop in (crops | HIGHLIGHTS.get(path.name, {})).items():
        print(" ", crop, flush=True)
        rect = step1.rect_for(by_id, area)
        x, y, w, h = rect
        source = frame[y:y+h, x:x+w]
        shadow = crop in SHADOWS
        if shadow:
            final, stages, masks = {}, {}, {}
            for key, trial in recipes.items():
                final[key], stages[key], masks[key] = render(frame, rect, trial, stages=True)
        else:
            final = {k: render(frame, rect, trial) for k, trial in recipes.items()}
        dx, dy = reg.get("offset") or reg["local_registrations"][area]["used"]
        target = ref.read(x + dx, y + dy, w, h)
        if area in by_mark_area:
            mark_panels[area] = final | {DXO: target, "legacy-current64": step1.render(frame, rect, anchor)}
        if area in HIGHLIGHTS.get(path.name, {}):
            photo[crop] = diag.point_metrics(source, final[CURRENT], final)
            for key in APPLIED:
                base = MILD if key.startswith(WWM) else EV0
                photo[crop][key]["against_own_base"] = diag.point_metrics(
                    source, final[base], {key: final[key]})[key]
            continue

        target_y = .09 if crop in step1.SHADOW else .14
        lift, ref_lift = lift_for(final[CURRENT], target_y), lift_for(target, target_y)
        rec = photo["crops"][crop] = {
            "rect": rect, "reference_offset_xy": [dx, dy],
            "reference_reliability": "integer registration" if reg.get("offset") else "approximate",
            "display_ev": lift, "dxo_display_ev": ref_lift,
            "delivery": {k: diag.noise_metrics(v) for k, v in (final | {DXO: target}).items()},
        }
        if crop in DETAIL:
            rec["detail_vs_stock_ev0"] = diag.detail_metrics(target, final[EV0], final | {DXO: target})
            rec["detail_vs_own_base"] = {
                **diag.detail_metrics(target, final[EV0], {k: final[k] for k in (GUIDE, PIT, BOTH)}),
                **diag.detail_metrics(target, final[MILD], {k: final[k] for k in APPLIED if k.startswith(WWM)}),
            }
        if crop in step1.SKIN:
            rec["skin_delta_e2000"] = diag.skin_metrics(final[CURRENT], final, lift)
        if shadow:
            rec["variance_probe"] = guide_probe(source, model)
            rec["wavelet"] = {"ahd-cleaned": diag.noise_metrics(source),
                              **{k: diag.noise_metrics(v) for k, v in stages.items()}}
            for name in ("wavelet", "delivery"):
                for m in rec[name].values():
                    m["dark_over_light"] = tails(m)
            rec["signed_y_change_pct"] = {
                k: 100 * (m["mean_y"] - rec["delivery"][CURRENT]["mean_y"]) /
                abs(rec["delivery"][CURRENT]["mean_y"])
                for k, m in rec["delivery"].items() if k != DXO
            }
            rec["display_dark_light_over_35_pct"] = {
                k: display_tails(v, lift) for k, v in final.items()
            } | {DXO: display_tails(target, ref_lift)}
            rec["pit_coverage_pct"] = {k: float(100 * np.mean(d[diag.INNER] > 0))
                                       for k, d in masks.items() if d is not None}
            del stages, masks

        pixels = [(k, diag.pixel_bytes(final[k], lift)) for k in COLUMNS]
        pixels.append((DXO, diag.pixel_bytes(target, ref_lift)))
        step1.add_sheet(output, results, path.name, crop, pixels, lift, ref_lift)
        if crop in ("786-blueS", "786-darkbody"):
            inset = np.s_[142:296, 115:278] if crop == "786-blueS" else np.s_[179:333, 174:337]
            step1.add_sheet(output, results, path.name, crop, [(k, v[inset]) for k, v in pixels],
                            lift, ref_lift, zoom=3.05)

    if mark_panels:
        results["canon_marks"] = marks_metrics(mark_panels, by_mark_area)
    if run_timing and path.name in ("DSC00786.ARW", "IMG_0790.CR2"):
        timing_rects = [step1.rect_for(by_id, area) for area, crop in crops.items() if crop in SHADOWS]
        print("  alternating pipeline benchmark", flush=True)
        photo["timing"] = bench(frame, timing_rects, recipes)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    root, cb = step1.ROOT, step1.CB
    parser.add_argument("--photos", type=Path, default=root.parent / "Photos" / "HDR Test Images")
    parser.add_argument("--refs", type=Path, default=root.parent / "Photos" / "DxO References")
    parser.add_argument("--handoff", type=Path, default=root.parent / "ai-handoff-2026-12-06-denoise")
    parser.add_argument("--output", type=Path, default=cb / "output/review/high-iso-denoise/step4-pits")
    parser.add_argument("--no-timing", action="store_true")
    args = parser.parse_args()
    cv2.setNumThreads(1)
    args.output.mkdir(parents=True, exist_ok=True)
    areas = json.loads((cb / "tools/denoise_eval/steve-areas-2026-11-18.json").read_text())["photos"]
    handoff = {name: json.loads((args.handoff / "astra-work" / (name + ".json")).read_text())
               for name in ("targets", "smooth")}
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
    results = {"source_revision": revision, "photos": {}, "sheets": []}
    with TemporaryDirectory(prefix="profile-", dir=args.output) as profile:
        step1.config.APP_DATA_DIR = Path(profile)
        for name, crops in step1.CROPS.items():
            photo_run(args.photos / name, {a["id"]: a for a in areas[name]}, crops, handoff,
                      args.refs, args.output, results, not args.no_timing)
            json.dumps(results, allow_nan=False)
            gc.collect()
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    results["peak_rss_mib"] = rss / (1024**2 if sys.platform == "darwin" else 1024)
    (args.output / "metrics.json").write_text(json.dumps(results, indent=2, allow_nan=False) + "\n")
    page.write(args.output, results)


if __name__ == "__main__":
    main()
