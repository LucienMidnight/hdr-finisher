"""Render offline Step 3 sheets and measure only the incremental grain cost."""

import argparse
from dataclasses import replace
import gc
import json
from pathlib import Path
import resource
from statistics import median
import subprocess
import sys
from tempfile import TemporaryDirectory

from grain_trial import (BASE, COLUMNS, CURRENT, DXO, GRAIN, SAFE, SIZES, apply, calibration,
                         cv2, delta, diag, fine, local_sigma, np, seam_check, smooth_base,
                         split, step1)
from sheet import display_colour_rms, letter_colour
from review_page import add_sheet, fit_size, write_index


INSETS = {"786-blueS": np.s_[142:296, 115:278], "786-darkbody": np.s_[179:333, 174:337]}
HIGHLIGHTS = {"IMG_0790.CR2": {"S2": "0790-flames"}, "DSC05293.ARW": {"D2": "5293-lights"}}
SHADOWS = "786-darkbody", "0790-shadow", "5293-booth"


def delta_stats(g):
    inner = g[diag.INNER]
    fit = fit_size(g)[8:-8, 8:-8]
    return {"mean_y": float(inner.mean(dtype=np.float64)),
            "rms_y": diag.rms(inner), "fine_y": diag.rms(fine(g)),
            "wavelength_px": diag.median_wavelength(inner),
            "fit_rms_y": diag.rms(fit),
            "fit_retained_pct": 100 * diag.rms(fit) / max(diag.rms(inner), 1e-20)}


def lift_for(rgb, target):
    return float(np.log2(target / max(.00005, float(np.median(rgb @ split.LUMA)))))


def dark_tails(rgb, ev):
    y = diag.pixel_bytes(rgb, ev) @ np.array([.2126, .7152, .0722], np.float32)
    departures = (y - diag.blur(y, 3))[diag.INNER]
    return {"below_minus_35_pct": float(100 * np.mean(departures < -35)),
            "above_plus_35_pct": float(100 * np.mean(departures > 35))}


def bench(frame, rect, model, amounts):
    # Four adjacent real 512 px cores per batch. Input RGB copying and base
    # denoise are outside the measured interval. The pass itself computes
    # the variance map, hash and convolution, then writes the output RGB.
    x, y, w, h = rect
    rects = [(x + dx*w, y + dy*h, w, h) for dy in range(2) for dx in range(2)]
    inputs = [frame[b:b+hh, a:a+ww].copy() for a, b, ww, hh in rects]
    times = {size: [] for size in SIZES}

    def batch(size):
        for rgb, tile in zip(inputs, rects, strict=True):
            apply(rgb, frame, tile, model, size, amounts[size])

    for i in range(10):
        for size in SIZES[i % 3:] + SIZES[:i % 3]:
            _, seconds = step1.timed(batch, size)
            if i:
                times[size].append(seconds)
    pixels = sum(rgb.shape[0] * rgb.shape[1] for rgb in inputs)
    return {"machine": "MacBook Neo", "core_pixels": pixels, "samples_s": times,
            "ms_at_18mp": {size: median(v) * 18e9 / pixels for size, v in times.items()},
            "ms_at_42mp": {size: median(v) * 42e9 / pixels for size, v in times.items()}}


def photo_run(name, by_id, crops, args, handoff, result):
    frame = step1.load_raw(args.photos / name)
    model = step1.ad.estimate_adaptive_model(frame, workers=1)
    current = step1.Variant(step1.DEFAULT, model, step1.baseline_fit(frame, model, step1.DEFAULT))
    print(name, frame.shape, "developed and fitted", flush=True)

    # The native Sony shadow establishes one amount per size for all photos.
    reused = {}
    if name == "DSC00786.ARW":
        rect = step1.rect_for(by_id, "S1")
        cur, base = step1.render(frame, rect, current), smooth_base(frame, rect, model)
        sigma = local_sigma(frame, rect, model)
        result["calibration"] = calibration(cur, base, rect, sigma)
        reused["786-darkbody"] = (cur, base, sigma)
        result["grain_tile_checks"] = {
            size: seam_check(base, frame, rect, model, size, result["calibration"]["amounts"][size])
            for size in SIZES
        }
        if not all(test["bit_exact"] for pair in result["grain_tile_checks"].values() for test in pair.values()):
            raise AssertionError(result["grain_tile_checks"])

    amounts = result["calibration"]["amounts"]
    rec = result["photos"][name] = {"frame_shape": list(frame.shape), "crops": {}}
    ref = diag.Reference(next(args.refs.glob(f"{Path(name).stem}*xd3*")))
    reg = handoff["targets"][name]
    marks, marked_images = {}, {}
    if name == "IMG_0790.CR2":
        anchor = step1.Variant(step1.STEVE, model, step1.baseline_fit(frame, model, step1.STEVE))
        for entry in handoff["smooth"][name]["marks"]:
            area = entry["area"]
            marks.setdefault(area, ([], step1.rect_for(by_id, area)))[0].append(entry)

    for area, key in (crops | HIGHLIGHTS.get(name, {})).items():
        print(" ", key, flush=True)
        rect = step1.rect_for(by_id, area)
        x, y, w, h = rect
        source = frame[y:y+h, x:x+w]
        if key in reused:
            cur_rgb, base, sigma = reused.pop(key)
        else:
            cur_rgb, base = step1.render(frame, rect, current), smooth_base(frame, rect, model)
            sigma = local_sigma(frame, rect, model)
        fields = {size: delta(rect, size, sigma, amounts[size]) for size in SIZES}
        safe = smooth_base(frame, rect, model, safe=True)
        np.testing.assert_allclose(safe @ split.LUMA, base @ split.LUMA, rtol=2e-7, atol=2e-7)
        panels = {CURRENT: cur_rgb, BASE: base}
        panels.update({label: base + fields[size][..., None] for size, label in GRAIN.items()})
        panels[SAFE] = safe + fields[3][..., None]
        dx, dy = reg.get("offset") or reg["local_registrations"][area]["used"]
        target = ref.read(x + dx, y + dy, w, h)
        views = panels | {DXO: target}
        if area in marks:
            marked_images[area] = views | {"legacy-current64": step1.render(frame, rect, anchor)}
        if key in HIGHLIGHTS.get(name, {}).values():
            rec[key] = diag.point_metrics(source, cur_rgb, panels)
            continue

        goal = .09 if key in SHADOWS else .14
        ev, ref_ev = lift_for(cur_rgb, goal), lift_for(target, goal)
        row = rec["crops"][key] = {
            "rect": rect, "dxo_registration_xy": [dx, dy],
            "display_ev": ev, "dxo_display_ev": ref_ev,
            "scene": {k: diag.noise_metrics(v) for k, v in views.items()},
            "added_grain": {GRAIN[size]: delta_stats(g) for size, g in fields.items()},
        }
        if key in step1.DETAIL:
            ev0 = step1.render(frame, rect, step1.Variant(
                replace(step1.DEFAULT, grain_evenness=0.), model))
            row["detail_vs_ev0"] = diag.detail_metrics(target, ev0, panels)
            row["detail_vs_base"] = diag.detail_metrics(target, base, panels)
        if key in step1.SKIN:
            row["skin_vs_current_delta_e2000"] = diag.skin_metrics(cur_rgb, panels, ev)
            row["skin_vs_base_delta_e2000"] = diag.skin_metrics(base, panels, ev)
        if key in SHADOWS:
            mean = row["scene"][CURRENT]["mean_y"]
            row["shadow_mean_pct_vs_current"] = {k: 100*(row["scene"][k]["mean_y"]/mean-1) for k in panels}
            row["display_dark_tails"] = {k: dark_tails(v, ref_ev if k == DXO else ev) for k, v in views.items()}
            row["display_colour_rms"] = {k: display_colour_rms(v, ref_ev if k == DXO else ev) for k, v in views.items()}
        if key in ("786-blueS", "786-redT"):
            row["colour_edges_vs_base"] = letter_colour({step1.EV0: base, **panels}, ev, key == "786-blueS")
        pixels = [(k, diag.pixel_bytes(v, ref_ev if k == DXO else ev)) for k, v in views.items()]
        add_sheet(args.output, result, name, key, pixels, ev, ref_ev, zoom=100)
        if key in INSETS:
            add_sheet(args.output, result, name, key, [(k, v[INSETS[key]]) for k, v in pixels], ev, ref_ev, zoom=305)
        fit = [(k, diag.pixel_bytes(fit_size(v), ref_ev if k == DXO else ev)) for k, v in views.items()]
        add_sheet(args.output, result, name, key, fit, ev, ref_ev, zoom=25)

    if marks:
        result["canon_marks"] = step1.evaluate_marks(marked_images, marks, COLUMNS)
    if not args.no_timing and name in ("DSC00786.ARW", "IMG_0790.CR2"):
        print("  grain-only timing", flush=True)
        rec["timing"] = bench(frame, step1.rect_for(by_id, "S1"), model, amounts)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    root, cb = step1.ROOT, step1.CB
    parser.add_argument("--photos", type=Path, default=root.parent / "Photos" / "HDR Test Images")
    parser.add_argument("--refs", type=Path, default=root.parent / "Photos" / "DxO References")
    parser.add_argument("--handoff", type=Path, default=root.parent / "ai-handoff-2026-12-06-denoise")
    parser.add_argument("--output", type=Path, default=cb / "output/review/high-iso-denoise/step3-grain")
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
            photo_run(name, {a["id"]: a for a in areas[name]}, crops, args, handoff, results)
            json.dumps(results, allow_nan=False)
            gc.collect()
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    results["peak_rss_mib"] = rss / (1024**2 if sys.platform == "darwin" else 1024)
    (args.output / "metrics.json").write_text(json.dumps(results, indent=2, allow_nan=False) + "\n")
    write_index(args.output, results)


if __name__ == "__main__":
    main()
