"""Render and measure the offline Step 1b coarse-chroma comparisons."""

import argparse
from dataclasses import replace
from functools import partial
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
from unittest.mock import patch


HERE = Path(__file__).resolve().parent
STEP2 = HERE.parent / "step2-colour-cleanup"
sys.path.insert(0, str(STEP2))
spec = spec_from_file_location("step2_run", STEP2 / "run.py")
step2 = module_from_spec(spec)
spec.loader.exec_module(step2)

import coarse
import sheet


step1, gate = step2.step1, step2.gate
np, cv2, diag = step2.np, step2.cv2, step2.diag
ROOT, CB = step2.ROOT, step2.CB
CURRENT, EV0 = step2.CURRENT, step2.EV0
FIXED = step2.FIXES[EV0]
SAFE, STRONG = "chroma-coarse-safe", "chroma-coarse-strong"
SAFE_FIXED, STRONG_FIXED = f"{SAFE}+{step2.FIX}", f"{STRONG}+{step2.FIX}"
PRIMARY = (CURRENT, FIXED, SAFE, SAFE_FIXED, STRONG_FIXED)
COLUMNS = (*PRIMARY, "dxo-xd3")
Y_TOLERANCE = 2e-7


def render(frame, rect, recipe, *, strength=None, cleanup=False, plain=False):
    base = (partial(step2.render_base, frame, rect, recipe, gate.halo((1,))) if cleanup
            else partial(step1.render, frame, rect, recipe))
    if strength is None:
        output = base()
    else:
        with patch.object(step1.split, "wavelet", partial(coarse.wavelet, strength=strength)), \
                patch.object(step1.split, "WAVELET_MARGIN", coarse.MARGIN):
            output = base()
    if not cleanup:
        return output
    rgb, origin, target = output
    fixed, = gate.tile(rgb, origin, target)
    if np.any((gate.crop(rgb, target) >= 0) & (fixed < 0)):
        raise AssertionError("Level 1 pushed a nonnegative channel below zero")
    return (gate.crop(rgb, target).copy(), fixed) if plain else fixed


def y_metrics(expected, actual):
    y0, y1 = expected @ diag.LUMA, actual @ diag.LUMA
    np.testing.assert_allclose(y1, y0, rtol=Y_TOLERANCE, atol=Y_TOLERANCE)
    delta = y1 - y0
    return {"mean_abs": float(np.abs(delta).mean()), "max_abs": float(np.abs(delta).max())}


def images(frame, rect, recipes):
    baseline, fixed = render(frame, rect, recipes[EV0], cleanup=True, plain=True)
    safe, safe_fixed = render(frame, rect, recipes[EV0], strength=1., cleanup=True, plain=True)
    strong, strong_fixed = render(frame, rect, recipes[EV0], strength=1.5, cleanup=True, plain=True)
    outputs = dict(zip(PRIMARY, (render(frame, rect, recipes[CURRENT]), fixed, safe, safe_fixed, strong_fixed), strict=True))
    y = {key: y_metrics(baseline, rgb) for key, rgb in outputs.items() if key != CURRENT}
    y[STRONG] = y_metrics(baseline, strong)
    return outputs | {EV0: baseline}, y


def benchmark(frame, rect, recipes, repeats):
    # Native 512 px core, near the shadow location but fully surrounded by
    # padding where possible. Compare finished render time with and without L1.
    w, h = rect[2:]
    x, y = (min(max(pos, 320), limit - size - 320)
            for pos, limit, size in zip(rect[:2], frame.shape[1::-1], (w, h)))
    rect = x, y, w, h
    runners = {
        EV0: lambda: render(frame, rect, recipes[EV0]),
        SAFE: lambda: render(frame, rect, recipes[EV0], strength=1.),
        FIXED: lambda: render(frame, rect, recipes[EV0], cleanup=True),
        SAFE_FIXED: lambda: render(frame, rect, recipes[EV0], strength=1., cleanup=True),
        STRONG_FIXED: lambda: render(frame, rect, recipes[EV0], strength=1.5, cleanup=True),
    }
    times = {key: [] for key in runners}
    for i in range(1 + repeats):
        for key in runners if i % 2 == 0 else reversed(runners):
            start = perf_counter()
            runners[key]()
            if i:
                times[key].append(perf_counter() - start)
    return {"core_px": [w, h], "rect": rect, "by_variant": {
        key: {"samples_seconds": values, "18mp_seconds": median(values) * 18e6 / (w*h),
              "42mp_seconds": median(values) * 42e6 / (w*h)} for key, values in times.items()}}


def photo_run(name, by_id, crops, args, handoff, result):
    frame = step1.load_raw(args.photos / name)
    model = step1.ad.estimate_adaptive_model(frame, workers=1)
    smooth = replace(step1.DEFAULT, grain_evenness=0.)
    recipes = {CURRENT: step1.Variant(step1.DEFAULT, model, step1.baseline_fit(frame, model, step1.DEFAULT)),
               EV0: step1.Variant(smooth, model)}
    canon = name.startswith("IMG_")
    marks = {}
    if canon:
        legacy = step1.Variant(step1.STEVE, model, step1.baseline_fit(frame, model, step1.STEVE))
        for entry in handoff["smooth"][name]["marks"]:
            k = entry["area"]
            marks.setdefault(k, ([], step1.rect_for(by_id, k)))[0].append(entry)
    marked_images = {}
    print(name, frame.shape, "developed and fitted", flush=True)
    photo = result["photos"][name] = {"frame_shape": list(frame.shape), "crops": {},
                                    "stock_band_sigmas": model.band_sigmas}
    ref = diag.Reference(next(args.refs.glob(f"{Path(name).stem}*xd3*")))
    reg = handoff["targets"][name]
    for area, key in (crops | step2.HIGHLIGHTS.get(name, {})).items():
        print(key, flush=True)
        rect = step1.rect_for(by_id, area)
        x, y, w, h = rect
        source = frame[y:y+h, x:x+w]
        raw, same_y = images(frame, rect, recipes)
        if area in marks:
            marked_images[area] = raw | {"legacy-current64": step1.render(frame, rect, legacy)}
        dx, dy = reg.get("offset") or reg["local_registrations"][area]["used"]
        target = ref.read(x + dx, y + dy, w, h)
        all_views = raw | {"dxo-xd3": target}
        rec = photo["crops"][key] = {
            "rect": rect, "reference_offset_xy": [dx, dy], "signed_y_vs_ev0": same_y,
            "scene": {k: diag.noise_metrics(v) for k, v in all_views.items()},
        }
        if key in step1.DETAIL:
            rec["detail_vs_stock_ev0"] = diag.detail_metrics(target, raw[EV0], raw)
        if key in step1.SHADOW:
            base_y = rec["scene"][CURRENT]["mean_y"]
            rec["signed_y_pct_vs_default"] = {k: 100 * (rec["scene"][k]["mean_y"] / base_y - 1)
                                              for k in raw}
        if key in {"0790-flames", "5293-lights"}:
            ev, ref_ev = (float(np.log2(.9 / float(np.max(v)))) for v in (raw[CURRENT], target))
            rec["bright_y_cores"] = diag.point_metrics(source, raw[CURRENT], raw)
            rec["bright_colour_cores"] = sheet.bright_colour(source, raw, ev)
        else:
            goal_y = .09 if key in step1.SHADOW else .14
            ev, ref_ev = (float(np.log2(goal_y / max(.00005, float(np.median(v @ diag.LUMA)))))
                          for v in (raw[CURRENT], target))
        rec.update(display_ev=ev, dxo_display_ev=ref_ev)
        if key in step1.SKIN:
            rec["skin_region_xyxy"] = sheet.SKIN_REGIONS[key]
            rec["skin_vs_default"] = sheet.skin(raw[CURRENT], raw, ev, key)
        if key in {"786-blueS", "786-redT"}:
            rec["letter_colour_vs_ev0"] = sheet.letter_colour(raw, ev, key == "786-blueS")
        rec["display_colour_rms"] = {k: sheet.display_colour_rms(v, ref_ev if k == "dxo-xd3" else ev)
                                     for k, v in all_views.items()}
        panels = [(k, diag.pixel_bytes(all_views[k], ref_ev if k == "dxo-xd3" else ev)) for k in COLUMNS]
        sheet.save(args.output, result, name, key, panels, ev, ref_ev)
        if key == "786-blueS":
            inset = np.s_[142:296, 115:278]
            sheet.save(args.output, result, name, key, [(k, v[inset]) for k, v in panels], ev, ref_ev, zoom=3.05)
    if marks:
        result["canon_marks"] = step1.evaluate_marks(marked_images, marks, (*PRIMARY, EV0))
    if args.timing and name in ("DSC00786.ARW", "IMG_0790.CR2"):
        print(name, "timing", flush=True)
        photo["timing"] = benchmark(frame, step1.rect_for(by_id, "S1"), recipes, repeats=6)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photos", type=Path, default=ROOT.parent / "Photos/HDR Test Images")
    parser.add_argument("--refs", type=Path, default=ROOT.parent / "Photos/DxO References")
    parser.add_argument("--handoff", type=Path, default=ROOT.parent / "ai-handoff-2026-12-06-denoise")
    parser.add_argument("--output", type=Path, default=CB / "output/review/high-iso-denoise/step1b-chroma-coarse")
    parser.add_argument("--no-timing", dest="timing", action="store_false")
    args = parser.parse_args()
    cv2.setNumThreads(1)
    args.output.mkdir(parents=True, exist_ok=True)
    areas = json.loads((CB / "tools/denoise_eval/steve-areas-2026-11-18.json").read_text())["photos"]
    handoff = {name: json.loads((args.handoff / "astra-work" / f"{name}.json").read_text())
               for name in ("targets", "smooth")}
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    result = {"base_source_revision": revision, "columns": COLUMNS, "photos": {}, "sheets": []}
    with TemporaryDirectory(prefix="profile-", dir=args.output) as profile:
        step1.config.APP_DATA_DIR = Path(profile)
        for name, crops in step1.CROPS.items():
            photo_run(name, {a["id"]: a for a in areas[name]}, crops, args, handoff, result)
            json.dumps(result, allow_nan=False)
            gc.collect()
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    result["peak_rss_mib"] = rss / (1024**2 if sys.platform == "darwin" else 1024)
    (args.output / "metrics.json").write_text(json.dumps(result, indent=2, allow_nan=False) + "\n")
    sheet.index(args.output, result)


if __name__ == "__main__":
    main()
