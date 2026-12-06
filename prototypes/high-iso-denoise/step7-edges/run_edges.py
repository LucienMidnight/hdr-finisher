"""Build labelled offline Step 7 sheets from the curated RAWs and DxO TIFFs."""

import argparse
import gc
import json
from pathlib import Path
import resource
from statistics import median
import subprocess
import sys
from tempfile import TemporaryDirectory

import clamp
import edge_page
import edges
import measure

step5, step1, np, cv2 = edges.step5, edges.step1, edges.np, edges.cv2
diag, rawpy = step5.diag, step5.rawpy
CURRENT, BASE = step5.CURRENT, step5.BASE
LABELS = (CURRENT, BASE, *edges.CANDIDATES)
CROPS = step1.CROPS | {step5.LOWISO: {}}
ORDER = [name for areas in step1.CROPS.values() for name in areas.values()] + ["lowiso-text"]
INSETS = step5.INSETS | {"786-redT": measure.RED_INSET}
HIGHLIGHTS = step5.HIGHLIGHTS


def wave_cost(frame, rect, model):
    x, y, w, h = rect
    width, height = 768, 768
    x = max(0, min(frame.shape[1] - width, x + (w - width) // 2))
    y = max(0, min(frame.shape[0] - height, y + (h - height) // 2))
    timing_rect = x, y, width, height
    names = (BASE, edges.CHROMA_KEEP, edges.ZERO_Y, edges.ALL)
    rows = {name: [] for name in names}
    for i in range(9):
        shift = i % len(names)
        for name in names[shift:] + names[:shift]:
            _, seconds = step1.timed(edges.render, frame, timing_rect, model, name, wave_only=True)
            if i:
                rows[name].append(seconds)
    summary = {}
    for name, values in rows.items():
        delta = median(np.asarray(values) - rows[BASE])
        summary[name] = {"median_added_pct": 100 * delta / median(rows[BASE]),
                         "added_seconds_by_mp": {str(mp): delta * mp * 1e6 / (width * height)
                                                 for mp in (18, 42)}}
    return {"machine": "MacBook Neo", "core_pixels": width * height, "seconds_per_tile": rows,
            "summary": summary}


def reference_crop(ref, registration, area, rect):
    x, y, w, h = rect
    dx, dy = registration.get("offset") or registration["local_registrations"][area]["used"]
    return ref.read(x + dx, y + dy, w, h), [dx, dy]


def record_crop(output, result, photo, name, rect, delivered, raw_crops, reference, ref_label,
                registration, area, filename):
    crop = photo["crops"][name] = {"rect": rect}
    target = None
    target_y = .09 if name in step1.SHADOW else .14
    ev = step5.lift_for(delivered[CURRENT], target_y)
    ref_ev = None
    if reference is not None:
        target, offset = reference_crop(reference, registration, area, rect)
        ref_ev = step5.lift_for(target, target_y)
        if name == "786-blueS":
            ev, ref_ev = measure.BLUE_LIFTS
        crop["reference"] = {"label": ref_label, "offset": offset, "lift": ref_ev,
                             "approximate": not bool(registration.get("offset"))}
    crop["display_ev"] = ev
    all_images = delivered | ({ref_label: target} if target is not None else {})

    def lift(label):
        return ref_ev if label == ref_label else ev

    crop["delivery"] = {label: diag.noise_metrics(rgb) for label, rgb in all_images.items()}
    if name in step5.SHADOWS:
        y0 = crop["delivery"][CURRENT]["mean_y"]
        for label in LABELS:
            row = crop["delivery"][label]
            row["signed_y_vs_current_pct"] = 100 * (row["mean_y"] / y0 - 1)
    if name in step1.DETAIL:
        crop["detail_vs_reference"] = diag.detail_metrics(target, target, all_images)
    if name in step1.SKIN:
        crop["skin_vs_current_delta_e2000"] = diag.skin_metrics(delivered[CURRENT], delivered, ev)
        crop["skin_vs_base_delta_e2000"] = diag.skin_metrics(delivered[BASE], delivered, ev)
        crop["region_mean_vs_base_delta_e2000"] = measure.skin_mean(delivered[BASE], delivered, ev)
    if name == "786-blueS":
        masks = measure.blue_masks(target)
        crop["edge_pixel_count"] = int(masks[0].sum())
        crop["blue_edge"] = {label: measure.blue_edge(rgb, lift(label), masks)
                             for label, rgb in (all_images | raw_crops).items()}
    if name == "786-redT":
        masks = measure.red_masks(target)
        crop["red_edge"] = {label: measure.red_edge(rgb, lift(label), masks)
                            for label, rgb in (all_images | raw_crops).items()}
    if name == "lowiso-text":
        source = raw_crops["raw-stock"]
        crop["raw_detail_vs_stock"] = diag.detail_metrics(source, source, raw_crops)
        crop["detail_vs_base"] = diag.detail_metrics(source, delivered[BASE], delivered)
    panels = [(label, diag.pixel_bytes(all_images[label], lift(label)))
              for label in (*LABELS, ref_label) if label in all_images]
    step1.add_sheet(output, result, filename, name, panels, ev, ref_ev)
    if name in INSETS:
        step1.add_sheet(output, result, filename, name,
                        [(label, pixels[INSETS[name]]) for label, pixels in panels], ev, ref_ev, zoom=3.05)


def photo_run(path, by_id, args, handoff, result, libraries):
    filename = path.name
    areas = CROPS[filename]
    highlights = HIGHLIGHTS.get(filename, {})
    photo_areas = areas | highlights
    specs = {name: step1.rect_for(by_id, area) for area, name in photo_areas.items()}
    if filename == step5.LOWISO:
        specs["lowiso-text"] = step5.LOWISO_TEXT
    photo = result["photos"][filename] = {"modes": {}, "crops": {}}
    delivered = {name: {} for name in specs}
    raw_crops = {name: {} for name in specs}
    anchor_labels = ("786-blueS", "786-redT", "lowiso-text", *highlights.values())
    ref_label, reference = step5.reference_for(path, args.refs, handoff)
    regions, anchors = {}, {}
    with rawpy.imread(str(path)) as raw:
        meta, noise, photo["bayer"] = step5.ahd.prepare(raw)
        bound = step5.ahd.bind(libraries["clamp"], clamp.fit_by_colour(meta, noise))
        if not args.no_timing and filename in ("DSC00786.ARW", "IMG_0790.CR2"):
            shadow = "786-darkbody" if filename == "DSC00786.ARW" else "0790-shadow"
            photo["ahd_timing"] = clamp.benchmark(raw, meta, {"stock": libraries["stock"], "clamp": bound},
                                                  specs[shadow][1], step1.timed)
        for mode, fn in (("stock", None), ("clamp", bound)):
            frame, develop_s = step1.timed(step5.ahd.develop, raw, rawpy, meta, fn)
            model, model_s = step1.timed(step1.ad.estimate_adaptive_model, frame, workers=1)
            photo["modes"][mode] = {"develop_s": develop_s, "model_s": model_s, "model": model.as_dict()}
            photo["shape"] = list(frame.shape)
            print(filename, mode, frame.shape, f"develop {develop_s:.2f}s, fit {model_s:.2f}s", flush=True)
            names = (edges.CLAMP, edges.ALL)
            if mode == "stock":
                names = (BASE, edges.CHROMA_KEEP, edges.ZERO_Y)
                fit = step1.baseline_fit(frame, model, step1.DEFAULT)
                stock = step1.Variant(step1.DEFAULT, model, fit)
                if not args.no_timing and "ahd_timing" in photo:
                    photo["wavelet_timing"] = wave_cost(frame, specs[shadow], model)
                if filename == "IMG_0790.CR2":
                    for mark in handoff["smooth"][filename]["marks"]:
                        area = mark["area"]
                        regions.setdefault(area, ([], step1.rect_for(by_id, area)))[0].append(mark)
                    anchor_fit = step1.baseline_fit(frame, model, step1.STEVE)
                    control = step1.Variant(step1.STEVE, model, anchor_fit)
                    anchors = {area: step1.render(frame, rect, control) for area, (_, rect) in regions.items()}
            for name, rect in specs.items():
                if name in anchor_labels:
                    raw_crops[name].update(step5.make_crops(frame, {f"raw-{mode}": rect}))
                if mode == "stock":
                    delivered[name][CURRENT] = step1.render(frame, rect, stock)
                for label in names:
                    delivered[name][label] = edges.render(frame, rect, model, label)
            del frame
            gc.collect()

    for name, rect in specs.items():
        if name in highlights.values():
            photo[name] = diag.point_metrics(raw_crops[name]["raw-stock"], delivered[name][CURRENT], delivered[name])
            continue
        area = next((area for area, crop in areas.items() if crop == name), None)
        record_crop(args.output, result, photo, name, rect, delivered[name], raw_crops[name],
                    reference, ref_label, handoff["targets"].get(filename), area, filename)
    if anchors:
        samples = {area: delivered[photo_areas[area]] | {"legacy-current64": rgb}
                   for area, rgb in anchors.items()}
        result["canon_marks"] = step1.evaluate_marks(samples, regions, LABELS)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    root, cb = step1.ROOT, step1.CB
    parser.add_argument("--photos", type=Path, default=root.parent / "Photos/HDR Test Images")
    parser.add_argument("--refs", type=Path, default=root.parent / "Photos/DxO References")
    parser.add_argument("--handoff", type=Path, default=root.parent / "ai-handoff-2026-12-06-denoise")
    parser.add_argument("--output", type=Path, default=cb / "output/review/high-iso-denoise/step7-edges")
    parser.add_argument("--no-timing", action="store_true")
    args = parser.parse_args()
    cv2.setNumThreads(1)
    args.output.mkdir(parents=True, exist_ok=True)
    area_file = cb / "tools/denoise_eval/steve-areas-2026-11-18.json"
    areas = json.loads(area_file.read_text(encoding="utf-8"))["photos"]
    handoff = {name: json.loads((args.handoff / "astra-work" / f"{name}.json").read_text(encoding="utf-8"))
               for name in ("targets", "smooth")}
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
    result = {"source_revision": revision, "photos": {}, "sheets": [], "machine": "MacBook Neo"}
    with TemporaryDirectory(prefix="cpu-", dir=args.output) as temporary:
        step1.config.APP_DATA_DIR = Path(temporary)
        libraries = clamp.build(Path(temporary))
        for filename in CROPS:
            by_id = {area["id"]: area for area in areas.get(filename, [])}
            photo_run(args.photos / filename, by_id, args, handoff, result, libraries)
            rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
            result["peak_rss_mib"] = rss / (1024**2 if sys.platform == "darwin" else 1024)
            print(f"Peak RSS {result['peak_rss_mib']:.0f} MiB", flush=True)
    order = {name: index for index, name in enumerate(ORDER)}
    result["sheets"].sort(key=lambda sheet: (order[sheet["file"].rsplit("-", 1)[0]], sheet["file"]))
    (args.output / "metrics.json").write_text(json.dumps(result, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    edge_page.write(args.output, result, LABELS)


if __name__ == "__main__":
    main()
