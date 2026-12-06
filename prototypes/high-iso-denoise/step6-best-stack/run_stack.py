"""Render the Step 6 CPU-only combined denoise review from four read-only RAWs."""

import argparse
import gc
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
import resource
import subprocess
import sys
from tempfile import TemporaryDirectory

from stack import (COLUMNS, CURRENT, DXO, EV0, GRAIN,
                   GRAIN_AMOUNT, L2_STRENGTH, SMOOTH, SMOOTH_CHROMA, SMOOTH_CONTROLS,
                   STEVE_COLUMNS, cleanup, cv2, diag, grain3, np, padded_base, split,
                   step1, synthesize)
from review_page import add_sheet, fit_size
from sheet import SKIN_REGIONS, bright_colour, display_colour_rms, letter_colour, skin
from stack_page import write_index
from timing import measure

spec = spec_from_file_location("step3_runner", Path(grain3.__file__).with_name("run.py"))
step3_runner = module_from_spec(spec)
spec.loader.exec_module(step3_runner)
INSETS, HIGHLIGHTS = step3_runner.INSETS, step3_runner.HIGHLIGHTS
lift_for, dark_tails, delta_stats = step3_runner.lift_for, step3_runner.dark_tails, step3_runner.delta_stats


def broad_y_power(rgb):
    """Same 8–32 px signed-Y band as Astra's plateau probe."""
    y = rgb @ split.LUMA
    a = (y - diag.blur(y, 14))[diag.INNER]
    h, w = a.shape
    window = np.hanning(h)[:, None] * np.hanning(w)
    power = np.abs(np.fft.fft2(a * window))**2 / (h*w*np.sum(window**2))
    frequency = np.hypot(np.fft.fftfreq(h)[:, None], np.fft.fftfreq(w))
    return float(power[(frequency >= 1/32) & (frequency < 1/8)].sum())


def render_sheets(output, result, name, key, views, ev, ref_ev):
    pixels = [(k, diag.pixel_bytes(v, ref_ev if k == DXO else ev)) for k, v in views.items()]
    add_sheet(output, result, name, key, pixels, ev, ref_ev, zoom=100)
    if key in INSETS:
        inset = INSETS[key]
        add_sheet(output, result, name, key, [(k, v[inset]) for k, v in pixels], ev, ref_ev, zoom=305)
    fit = [(k, diag.pixel_bytes(fit_size(v), ref_ev if k == DXO else ev)) for k, v in views.items()]
    add_sheet(output, result, name, key, fit, ev, ref_ev, zoom=25)


def measure_l2(frame, rect, recipe, visuals):
    # L2 is inside the wavelet. Quantify its effect without grain or Safe,
    # and check how much chroma changes once downstream colour is reestimated.
    without_l2 = cleanup(*padded_base(frame, rect, recipe, l2=np.float32(0)))
    with_l2 = visuals[SMOOTH]
    before, after = diag.noise_metrics(without_l2), diag.noise_metrics(with_l2)
    c_delta = (with_l2 - without_l2) @ split.CHROMA.T
    return {"broad_y_power_pct": 100*(broad_y_power(with_l2)/broad_y_power(without_l2)-1),
            "signed_mean_y_pct": 100*(after["mean_y"]/before["mean_y"]-1),
            "fine_colour_rms_pct": 100*(after["fine_colour"]/before["fine_colour"]-1),
            "broad_colour_rms_pct": 100*(after["broad_colour"]/before["broad_colour"]-1),
            "scene_chroma_difference_rms": diag.rms(c_delta[diag.INNER])}


def photo_run(name, by_id, crops, args, handoff, result):
    frame = step1.load_raw(args.photos / name)
    model = step1.ad.estimate_adaptive_model(frame, workers=1)
    current = step1.Variant(step1.DEFAULT, model, step1.baseline_fit(frame, model, step1.DEFAULT))
    smooth = step1.Variant(SMOOTH_CONTROLS, model)
    steve = None
    if name in ("DSC00786.ARW", "IMG_0790.CR2"):
        steve = step1.Variant(step1.STEVE, model, step1.baseline_fit(frame, model, step1.STEVE))
    print(name, frame.shape, "developed and fitted", flush=True)
    rec = result["photos"][name] = {"frame_shape": list(frame.shape), "crops": {}, "highlights": {}}
    registration = handoff["targets"][name]
    ref = diag.Reference(next(args.refs.glob(f"{Path(name).stem}*xd3*")))
    marks, mark_views = {}, {}
    if name == "IMG_0790.CR2":
        for mark in handoff["smooth"][name]["marks"]:
            area = mark["area"]
            marks.setdefault(area, ([], step1.rect_for(by_id, area)))[0].append(mark)

    regions = crops | HIGHLIGHTS.get(name, {})
    for area, key in (regions | {a: None for a in marks if a not in regions}).items():
        print(" ", key or area, flush=True)
        rect = step1.rect_for(by_id, area)
        x, y, w, h = rect
        source = frame[y:y+h, x:x+w]
        base = {CURRENT: step1.render(frame, rect, current), EV0: step1.render(frame, rect, smooth)}
        candidates, g = synthesize(smooth, frame, rect)
        panels = {k: (base | candidates)[k] for k in COLUMNS if k != DXO}
        np.testing.assert_allclose(panels[SMOOTH] @ split.LUMA, panels[SMOOTH_CHROMA] @ split.LUMA,
                                   rtol=2e-7, atol=2e-7)
        dx, dy = registration.get("offset") or registration["local_registrations"][area]["used"]
        target = ref.read(x + dx, y + dy, w, h)
        views = panels | {DXO: target}
        if area in marks:
            mark_views[area] = views | {"legacy-current64": step1.render(frame, rect, steve)}
        if key is None:
            continue
        if key in HIGHLIGHTS.get(name, {}).values():
            ev = min(0., float(np.log2(.65 / (source @ split.LUMA).max())))
            rec["highlights"][key] = {"brightness": diag.point_metrics(source, panels[CURRENT], panels),
                                       "colour": bright_colour(source, panels, ev)}
            continue

        goal = .09 if key in step1.SHADOW else .14
        ev, ref_ev = lift_for(panels[CURRENT], goal), lift_for(target, goal)
        row = rec["crops"][key] = {
            "rect": rect, "dxo_registration_xy": [dx, dy], "display_ev": ev, "dxo_display_ev": ref_ev,
            "scene": {k: diag.noise_metrics(v) for k, v in views.items()}, "added_grain": delta_stats(g),
        }
        if key in step1.DETAIL:
            row["detail_vs_ev0"] = diag.detail_metrics(target, panels[EV0], panels)
            row["detail_vs_current"] = diag.detail_metrics(target, panels[CURRENT], panels)
        if key in step1.SKIN:
            row["skin_region_xyxy"] = SKIN_REGIONS[key]
            row["skin_vs_current"] = skin(panels[CURRENT], panels, ev, key)
        if key in step1.SHADOW:
            mean = row["scene"][CURRENT]["mean_y"]
            row["shadow_mean_pct_vs_current"] = {k: 100*(row["scene"][k]["mean_y"]/mean-1) for k in panels}
            row["display_dark_tails"] = {k: dark_tails(v, ref_ev if k == DXO else ev) for k, v in views.items()}
            row["display_colour_rms"] = {k: display_colour_rms(v, ref_ev if k == DXO else ev) for k, v in views.items()}
            row["broad_y_power"] = {k: broad_y_power(v) for k, v in panels.items()}
            row["isolated_integrated_l2"] = measure_l2(frame, rect, smooth, panels)
        if key in ("786-blueS", "786-redT"):
            row["colour_edges_vs_ev0"] = letter_colour(panels, ev, key == "786-blueS")
        render_sheets(args.output, result, name, key, views, ev, ref_ev)

        if key == "786-blueS":
            steve_baseline = step1.render(frame, rect, steve)
            steve_best, _ = synthesize(steve, frame, rect, safe=False)
            pair = dict(zip(STEVE_COLUMNS, (steve_baseline, steve_best[GRAIN]), strict=True))
            pair_ev = lift_for(steve_baseline, goal)
            row["steve"] = {"scene": {k: diag.noise_metrics(v) for k, v in pair.items()},
                            "detail_vs_steve_current": diag.detail_metrics(target, steve_baseline, pair),
                            "colour_edges_vs_steve_current": letter_colour({EV0: steve_baseline, **pair}, pair_ev, True),
                            "display_ev": pair_ev}
            crop = f"{key}-steve"
            filename = f"{crop}-305.png"
            title = (f"{name}  |  {crop}  |  305%  |  neutral SDR, exposure {pair_ev:+.2f} EV  |  "
                     "33 / 66 / 100 / 64 / Large")
            pixels = [(k, diag.pixel_bytes(v, pair_ev)[INSETS[key]]) for k, v in pair.items()]
            diag.make_sheet(args.output / filename, pixels, title, zoom=3.05)
            result["sheets"].append({"file": filename, "title": title, "crop": crop, "zoom": 305})
        if key == "786-darkbody":
            result["grain_tile_checks"] = grain3.seam_check(panels[SMOOTH], frame, rect, model, 3, GRAIN_AMOUNT)
            if not all(test["bit_exact"] for test in result["grain_tile_checks"].values()):
                raise AssertionError(result["grain_tile_checks"])

    if marks:
        result["canon_marks"] = step1.evaluate_marks(mark_views, marks, COLUMNS)
    if not args.no_timing and name in ("DSC00786.ARW", "IMG_0790.CR2"):
        print("  component timing", flush=True)
        rec["timing"] = measure(frame, step1.rect_for(by_id, "S1"), smooth)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    root, cb = step1.ROOT, step1.CB
    parser.add_argument("--photos", type=Path, default=root.parent / "Photos" / "HDR Test Images")
    parser.add_argument("--refs", type=Path, default=root.parent / "Photos" / "DxO References")
    parser.add_argument("--handoff", type=Path, default=root.parent / "ai-handoff-2026-12-06-denoise")
    parser.add_argument("--output", type=Path, default=cb / "output/review/high-iso-denoise/step6-best-stack")
    parser.add_argument("--no-timing", action="store_true")
    args = parser.parse_args()
    cv2.setNumThreads(1)
    args.output.mkdir(parents=True, exist_ok=True)
    areas = json.loads((cb / "tools/denoise_eval/steve-areas-2026-11-18.json").read_text())["photos"]
    handoff = {key: json.loads((args.handoff / "astra-work" / (key + ".json")).read_text())
               for key in ("targets", "smooth")}
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
    results = {"source_revision": revision, "photos": {}, "sheets": [],
               "parameters": {"l2_strength": float(L2_STRENGTH), "grain_size_px": 3,
                              "grain_sensor_sigma_ratio": GRAIN_AMOUNT}}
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
