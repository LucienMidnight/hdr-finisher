"""Build the offline Step 5 review. One decoded RGB frame at a time."""

import argparse
from dataclasses import replace
import gc
import json
from pathlib import Path
import resource
import subprocess
import sys
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / p) for p in ("step4-pits", "step2-colour-cleanup")]
import pits
import gate
import ahd
import page5

step1 = pits.step1
np, cv2, rawpy, diag = step1.np, step1.cv2, step1.rawpy, step1.diag
CURRENT, BASE, XD3, STANDARD = step1.CURRENT, "base", "dxo-xd3", "dxo-standard"
FRESH = (ahd.NOVOTE, ahd.CONFIDENCE)
FROZEN = tuple(f"{mode}-frozen" for mode in FRESH)
ALL = (CURRENT, BASE, *FRESH, *FROZEN)
SMOOTH = replace(step1.DEFAULT, grain_evenness=0.)
SHADOWS = ("786-darkbody", "0790-shadow")
HIGHLIGHTS = {"IMG_0790.CR2": {"S2": "0790-flames"}, "DSC05293.ARW": {"D2": "5293-lights"}}
INSETS = {"786-blueS": np.s_[142:296, 115:278], "786-darkbody": np.s_[179:333, 174:337]}
LOWISO = "P1150601.RW2"
LOWISO_TEXT = (1204, 606, 656, 512)  # ISO 200, fine white text on the PSU panel.


def render_base(frame, rect, model):
    padded, core = step1.crop_region(frame, rect, gate.halo((1,)))
    x, y = rect[0] - core[1].start, rect[1] - core[0].start
    smoothed = pits.render(frame, (x, y, padded.shape[1], padded.shape[0]),
                           pits.Trial(step1.Variant(SMOOTH, model), guide=True))
    target = (core[1].start, core[0].start, core[1].stop, core[0].stop)
    fixed, = gate.tile(smoothed, (y, x), target)
    return fixed


def elongated_share(highpass):
    """Reproduce Astra probe.py's top/bottom-decile, 8-connected `elong`."""
    hits = total = 0
    for plane in (highpass, -highpass):
        mask = (plane > np.percentile(plane, 90)).astype(np.uint8)
        _, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
        total += int(mask.sum())
        for i, (x, y, w, h, area) in enumerate(stats[1:], 1):
            if 4 <= area <= 128:
                coords = np.asarray(np.nonzero(labels[y:y+h, x:x+w] == i))
                minor, major = np.linalg.eigvalsh(np.cov(coords))
                if (major + .25) / (minor + .25) >= 4:
                    hits += int(area)
    return hits / total if total else 0.


def shadow_metrics(rgb, lift):
    signed_y = rgb @ diag.LUMA
    hp = (signed_y - diag.blur(signed_y, 3))[diag.INNER]
    y = diag.pixel_bytes(rgb, lift) @ np.array([.2126, .7152, .0722], np.float32)
    d = (y - diag.blur(y, 3))[diag.INNER]
    return {"elong": elongated_share(hp), "elong_input_wavelength_px": diag.median_wavelength(hp),
            "display_dark_light_over_35_pct": [float(100 * (d < -35).mean()),
                                               float(100 * (d > 35).mean())]}


def lift_for(rgb, target):
    return float(np.log2(target / max(.00005, float(np.median(rgb @ diag.LUMA)))))


def make_crops(frame, specs):
    return {crop: frame[y:y+h, x:x+w].copy() for crop, (x, y, w, h) in specs.items()}


def reference_for(path, refs, handoff):
    if path.name not in handoff["targets"]:
        return None, None
    for pattern, label in (("*xd3*", XD3), ("*standard*", STANDARD)):
        candidate = next(iter(sorted(refs.glob(path.stem + pattern))), None)
        if candidate is not None:
            return label, diag.Reference(candidate)
    raise FileNotFoundError(f"No registered DxO target for {path.name}")


def photo_run(path, by_id, areas_by_crop, handoff, refs, output, results, libraries, run_timing):
    lowiso = path.name == LOWISO
    crop_specs = ({"lowiso-text": LOWISO_TEXT} if lowiso else
                  {name: step1.rect_for(by_id, area) for name, area in areas_by_crop.items()})
    photo = results["photos"][path.name] = {"modes": {}, "crops": {}}
    panels = {name: {} for name in crop_specs}
    inputs = {name: {} for name in (*SHADOWS, "lowiso-text", *HIGHLIGHTS.get(path.name, {}).values())}
    ref_label, ref = reference_for(path, refs, handoff)
    anchors = {}
    with rawpy.imread(str(path)) as raw:
        (meta, noise, photo["bayer"]), prep_s = step1.timed(ahd.prepare, raw)
        photo["bayer"]["shared_prep_s"] = prep_s
        funcs = {mode: ahd.bind(fn, noise if mode == ahd.CONFIDENCE else None)
                 for mode, fn in libraries.items()}
        if run_timing and any(name in SHADOWS for name in crop_specs):
            y = next(rect[1] for name, rect in crop_specs.items() if name in SHADOWS)
            print(path.name, "paired strip benchmark", flush=True)
            photo["timing"] = ahd.benchmark(raw, meta, funcs, y, step1.timed)

        for mode in ahd.MODES:
            fn = None if mode == ahd.STOCK else funcs[mode]
            frame, dev_s = step1.timed(ahd.develop, raw, rawpy, meta, fn)
            model, model_s = step1.timed(step1.ad.estimate_adaptive_model, frame, workers=1)
            print(path.name, mode, frame.shape, f"develop {dev_s:.2f}s refit {model_s:.2f}s", flush=True)
            photo["shape"] = list(frame.shape)
            photo["modes"][mode] = {"model": model.as_dict(), "develop_s": dev_s, "model_s": model_s}
            if mode == ahd.STOCK:
                frozen_model = model
                fit = step1.baseline_fit(frame, model, step1.DEFAULT)
                stock = step1.Variant(step1.DEFAULT, model, fit)
                if path.name == "IMG_0790.CR2":
                    # Keep Astra's positions, polarities and colour projection
                    # fixed using the old screenshot strength as the anchor.
                    anchor_fit = step1.baseline_fit(frame, model, step1.STEVE)
                    anchor = step1.Variant(step1.STEVE, model, anchor_fit)
                    anchors = {area: step1.render(frame, step1.rect_for(by_id, area), anchor)
                               for area in {m["area"] for m in handoff["smooth"][path.name]["marks"]}}

            for name, rect in crop_specs.items():
                if name in inputs:
                    inputs[name].update(make_crops(frame, {mode: rect}))
                if mode == ahd.STOCK:
                    panels[name][CURRENT] = step1.render(frame, rect, stock)
                    panels[name][BASE] = render_base(frame, rect, model)
                else:
                    panels[name][mode] = render_base(frame, rect, model)
                    panels[name][f"{mode}-frozen"] = render_base(frame, rect, frozen_model)
            del frame
            gc.collect()

    for name, rect in crop_specs.items():
        x, y, w, h = rect
        delivered = panels[name]
        if name in HIGHLIGHTS.get(path.name, {}).values():
            source = inputs[name][ahd.STOCK]
            photo[name] = {"against_current": diag.point_metrics(source, delivered[CURRENT], delivered),
                           "against_base": diag.point_metrics(source, delivered[BASE], delivered)}
            continue
        target_y = .09 if name in step1.SHADOW else .14
        lift = lift_for(delivered[CURRENT], target_y)
        crop = photo["crops"][name] = {"rect": rect, "display_ev": lift}
        ref_lift, target = None, None
        if ref is not None:
            area = areas_by_crop[name]
            registration = handoff["targets"][path.name]
            dx, dy = registration.get("offset") or registration["local_registrations"][area]["used"]
            target = ref.read(x + dx, y + dy, w, h)
            ref_lift = lift_for(target, target_y)
            crop["reference"] = {"label": ref_label, "lift": ref_lift, "offset": [dx, dy],
                                 "approximate": not bool(registration.get("offset"))}
        measured = delivered | ({ref_label: target} if target is not None else {})
        crop["delivery"] = {k: diag.noise_metrics(v) for k, v in measured.items()}
        if name in step1.DETAIL:
            crop["detail_vs_base"] = diag.detail_metrics(target, delivered[BASE], delivered)
            crop["detail_vs_current"] = diag.detail_metrics(target, delivered[CURRENT], delivered)
        if lowiso:
            source = inputs[name][ahd.STOCK]
            crop["raw_detail_vs_stock"] = diag.detail_metrics(source, source, inputs[name])
            crop["detail_vs_base"] = diag.detail_metrics(source, delivered[BASE], delivered)
            crop["lowiso_colour_vs_base_delta_e2000"] = diag.skin_metrics(delivered[BASE], delivered, lift)
        if name in step1.SKIN:
            crop["skin_vs_current_delta_e2000"] = diag.skin_metrics(delivered[CURRENT], delivered, lift)
            crop["skin_vs_base_delta_e2000"] = diag.skin_metrics(delivered[BASE], delivered, lift)
        if name in SHADOWS:
            crop["pre_denoise"] = {k: diag.noise_metrics(v) | shadow_metrics(v, lift)
                                  for k, v in inputs[name].items()}
            for key, rgb in measured.items():
                metrics = crop["delivery"][key]
                metrics.update(shadow_metrics(rgb, ref_lift if key == ref_label else lift))
                if key != ref_label:
                    y0 = crop["delivery"][CURRENT]["mean_y"]
                    metrics["signed_y_vs_current_pct"] = 100 * (metrics["mean_y"] - y0) / abs(y0)

        images = [(k, diag.pixel_bytes(delivered[k], lift)) for k in (CURRENT, BASE, *FRESH)]
        if lowiso:
            images.append(("ahd-stock-unfiltered", diag.pixel_bytes(inputs[name][ahd.STOCK], lift)))
        if target is not None:
            images.append((ref_label, diag.pixel_bytes(target, ref_lift)))
        step1.add_sheet(output, results, path.name, name, images, lift, ref_lift)
        if name in INSETS:
            step1.add_sheet(output, results, path.name, name, [(k, v[INSETS[name]]) for k, v in images],
                            lift, ref_lift, zoom=3.05)

    if anchors:
        marks, samples = {}, {}
        for m in handoff["smooth"][path.name]["marks"]:
            area = m["area"]
            marks.setdefault(area, ([], step1.rect_for(by_id, area)))[0].append(m)
            samples[area] = panels[areas_by_crop_inv(areas_by_crop, area)] | {"legacy-current64": anchors[area]}
        results["canon_marks"] = step1.evaluate_marks(samples, marks, ALL)


def areas_by_crop_inv(areas, sought):
    return next(name for name, area in areas.items() if area == sought)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    root, cb = step1.ROOT, step1.CB
    parser.add_argument("--photos", type=Path, default=root.parent / "Photos/HDR Test Images")
    parser.add_argument("--refs", type=Path, default=root.parent / "Photos/DxO References")
    parser.add_argument("--handoff", type=Path, default=root.parent / "ai-handoff-2026-12-06-denoise")
    parser.add_argument("--output", type=Path, default=cb / "output/review/high-iso-denoise/step5-ahd")
    parser.add_argument("--no-timing", action="store_true")
    args = parser.parse_args()
    cv2.setNumThreads(1)
    args.output.mkdir(parents=True, exist_ok=True)
    areas = json.loads((cb / "tools/denoise_eval/steve-areas-2026-11-18.json").read_text(encoding="utf-8"))["photos"]
    handoff = {name: json.loads((args.handoff / "astra-work" / (name + ".json")).read_text(encoding="utf-8"))
               for name in ("targets", "smooth")}
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
    results = {"source_revision": revision, "photos": {}, "sheets": []}
    with TemporaryDirectory(prefix="cpu-", dir=args.output) as directory:
        step1.config.APP_DATA_DIR = Path(directory)
        libraries = ahd.build(Path(directory))
        for filename, crops in (step1.CROPS | {LOWISO: {}}).items():
            by_id = {a["id"]: a for a in areas.get(filename, [])}
            photo_run(args.photos / filename, by_id, {name: area for area, name in
                      (crops | HIGHLIGHTS.get(filename, {})).items()}, handoff, args.refs,
                      args.output, results, libraries, not args.no_timing)
            gc.collect()
            rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
            results["peak_rss_mib"] = rss / (1024**2 if sys.platform == "darwin" else 1024)
            (args.output / "metrics.json").write_text(json.dumps(results, indent=2, allow_nan=False) + "\n",
                                                      encoding="utf-8")
            page5.write(args.output, results)


if __name__ == "__main__":
    main()
