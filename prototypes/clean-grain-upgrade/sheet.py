"""Render full native offline Clean Grain variants, then extract review crops."""
import argparse
from dataclasses import replace
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter

from baseline import (CODEBASE, OUTPUT, captures, compare, display, open_grade,
                      rect, screenshot)
import cv2
import numpy as np
from PIL import Image

from hdr_finisher import denoise_adaptive as ad, denoise_clean_split as split, denoise_grain as grain
from hdr_finisher.delivery_frames import DeliveryFrame
from hdr_finisher.cpu_budget import CpuExecutor, CpuWorkLimit, logical_cpus
from candidates import CANDIDATES, Candidate, guarded_fringe_cpu, relaxed_splotches, wavelet
import metrics


def tile_parts(source, origin, controls, variant, model, fit, *, project_guided=True):
    splotches, fringes, downstream = grain._split_margin(controls)
    h, w = source.shape[:2]
    read = lambda top, left, bottom, right: source[top:bottom, left:right]
    pixels, core, _ = grain._region(read, h, w, origin, ad.TILE_SIZE, split.WAVELET_MARGIN + downstream)
    base, y, qvar, shift = wavelet(pixels, model, controls, fit, variant, project_guided=project_guided)
    top, left = (max(0, axis.start - downstream) for axis in core)
    bottom = min(len(base), core[0].stop + downstream)
    right = min(base.shape[1], core[1].stop + downstream)
    inner = np.s_[core[0].start-top:core[0].stop-top, core[1].start-left:core[1].stop-left]
    area = np.s_[top:bottom, left:right]
    quarter = np.s_[top//4:-(-bottom//4), left//4:-(-right//4)]
    args = base[area], y[area], qvar[quarter]
    fringe, spots = split.colour_deltas(*args, controls, splotches=splotches and not variant.midtones,
                                        fringes=fringes and not variant.guarded)
    if variant.midtones and splotches:
        spots = relaxed_splotches(*args, controls)
    if variant.guarded and fringes:
        fringe = guarded_fringe_cpu(args[0], args[2])
    rgb = split.apply(base[core], None if fringe is None else fringe[inner],
                      None if spots is None else spots[inner], controls.color_splotches)
    if shift is not None:
        rgb = rgb + np.float32(controls.grain_evenness) * shift[core][..., None]
    return rgb


def build(source, path, controls, variant, model, fit):
    out = DeliveryFrame(path, source.shape)
    size = ad.TILE_SIZE
    h, w = source.shape[:2]
    with out.map("w+") as pixels, CpuExecutor(work_limit=CpuWorkLimit(min(4, logical_cpus()))) as pool:
        def write_tile(origin):
            y, x = origin
            rgb = (source[y:y+size, x:x+size] if controls.amount == 0 else
                   tile_parts(source, (y, x), controls, variant, model, fit))
            if not np.isfinite(rgb).all():
                raise ValueError(f"Nonfinite pixels in {variant} at {(y, x)}")
            pixels[y:y+size, x:x+size] = rgb
        list(pool.map(write_tile, grain._origins(h, w, size)))
    return out


WIDE = {"s7", "cheek", "eye", "logo"}
FLATS = {"cloud", "night-sky", "shadow", "box", "stars", "dark-air", "floor", "body", "wood", "iso100"}
VIVID = {"logo", "oak-sky", "lips"}
# Extra diagnostic only. The original Phase 0 cheek and eye remain unaltered.
LIPS = [4750, 2980, 1030, 450]
# Remove the cheek crop's hair, lash and black backdrop from the skin screen.
SKIN = np.s_[445:620, 950:1260]


def paths(row):
    return row["folder"] / row["off"], row["folder"] / row["file"]


def file_key(row, key):
    return f'{Path(row["name"]).stem}-{row["id"]}-{key}.png'


def render_crops(grade, frame, name, rows, key, current, current_rgb, off_scene):
    results = {}
    with grade.render(frame) as result, frame.map("r") as source:
        for row in rows:
            crop_id, xywh = row["id"], row["sourceRect"]
            scene = rect(source, xywh)
            rgb = display(rect(result, xywh), grade.context)
            is_lips = row.get("diagnostic", False)
            if key == "current":
                current[crop_id] = scene.copy()
                current_rgb[crop_id] = rgb.copy()
            if key == "off":
                off_scene[crop_id] = scene.copy()
            m = metrics.residuals(scene, current[crop_id], crop_id in FLATS)
            if crop_id == "cheek":
                m["skin_blurred_DE2000_vs_current"] = metrics.dist(rgb[SKIN], current_rgb[crop_id][SKIN])
            if crop_id in VIVID:
                m["vivid_chroma_retention_vs_current"] = metrics.vivid(scene, current[crop_id])
            if crop_id == "iso100":
                m["control_blurred_DE2000_vs_current"] = metrics.dist(rgb, current_rgb[crop_id])
            edges = metrics.edge_lines(crop_id)
            if edges:
                m["edges"] = {label: metrics.edge_measure(scene, off_scene.get(crop_id, scene), line)
                              for label, line in edges.items()}
            if not is_lips:
                f = file_key(row, key)
                Image.fromarray(rgb).save(OUTPUT / "crops" / f)
                m["image"] = f"crops/{f}"
                if key in {"current", "off"}:
                    shot = screenshot(paths(row)[key == "current"])
                    m["grade_comparison"] = compare(rgb, shot, zoom=row["zoom"], wide=crop_id in WIDE)
            results[crop_id] = m
    return results


def run_photo(name, rows, candidates, checkpoint=None):
    photo = {"crops": {}}
    extra = ([dict(name=name, id="lips", sourceRect=LIPS, diagnostic=True)] if name == "DSC05622.ARW" else [])
    rows = rows + extra
    with TemporaryDirectory(prefix="cg1-work-", dir=OUTPUT) as d:
        work = Path(d)
        started = perf_counter()
        with open_grade(name, rows[0], work) as (grade, session, model, fit):
            photo["calibration"] = ("Grade model and Evenness fit" if (OUTPUT / f"control/{name}.json").exists()
                                    else "production CPU model and Evenness fit")
            controls = ad.AdaptiveControls(**rows[0]["controls"])
            raw = grade.job._frame(session.image, "off.rgb")
            current, current_rgb, off_scene = {}, {}, {}
            for key, frame in (("current", grade.source), ("off", raw)):
                data = render_crops(grade, frame, name, rows, key, current, current_rgb, off_scene)
                for crop_id, m in data.items():
                    photo["crops"].setdefault(crop_id, {})[key] = m
            # Reuse the Off registration for the current edge values.
            for crop_id in off_scene:
                edges = metrics.edge_lines(crop_id)
                if edges:
                    photo["crops"][crop_id]["current"]["edges"] = {
                        label: metrics.edge_measure(current[crop_id], off_scene[crop_id], line)
                        for label, line in edges.items()}
            if checkpoint:
                checkpoint(photo)
            print(name, "baseline", round(perf_counter() - started, 1), flush=True)
            for row in rows:
                if row.get("diagnostic"):
                    continue
                state = photo["crops"][row["id"]]["current"]["grade_comparison"]
                print(row["id"], "current vs Grade", round(state["mean_DE2000"], 3),
                      round(state["p95_DE2000"], 3), flush=True)
            for key, variant in candidates.items():
                start = perf_counter()
                frame = build(session.image, work / "candidate.rgb", controls, variant, model, fit)
                data = render_crops(grade, frame, name, rows, key, current, current_rgb, off_scene)
                frame.path.unlink()
                for crop_id, m in data.items():
                    photo["crops"][crop_id][key] = m
                photo.setdefault("offline_cpu_seconds", {})[key] = perf_counter() - start
                if checkpoint:
                    checkpoint(photo)
                print(name, key, round(perf_counter() - start, 1), flush=True)
    return photo


def suite():
    rng = np.random.default_rng(9)
    source = rng.random((184, 188, 3), dtype=np.float32) * .1
    model = ad.estimate_adaptive_model(source)
    controls = ad.AdaptiveControls(amount=.6, method="clean_grain")
    fit = ((.92, .06), (.89, .08))
    expected = grain._grain_tile_renderer(source, model, controls, serial=True)((0, 0))
    full_fit = grain.fit_grain(*source.shape[:2], lambda y, x, b, r: source[y:b, x:r],
                               model, controls, serial=True)
    current = tile_parts(source, (0, 0), controls, Candidate(), model, full_fit)
    assert np.array_equal(current, expected), "Stock tile must exactly reproduce production"
    y = source @ split.LUMA
    assert np.max(np.abs(y - tile_parts(source, (0, 0), replace(controls, amount=0, luminance=0,
        color_noise=0, clean_fringes=False, clean_splotches=False), CANDIDATES["D"], model, None) @ split.LUMA)) < 1e-7
    for key, variant in CANDIDATES.items():
        tested = tile_parts(source, (0, 0), controls, variant, model, fit)
        assert np.isfinite(tested).all(), key
        if key in {"A", "B-1.5", "B-1.6", "B-2.0", "C", "D", "AB", "ABC", "ABD"}:
            zero = replace(controls, color_noise=0)
            stock = tile_parts(source, (0, 0), zero, Candidate(), model, fit)
            assert np.array_equal(tile_parts(source, (0, 0), zero, variant, model, fit), stock), key
    print("Stock tiled identity, zero chroma strength and finite candidates passed.")


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("names", nargs="*")
    p.add_argument("--base", action="store_true")
    p.add_argument("--stack", choices=("AB", "ABC", "ABD"))
    p.add_argument("--keys", nargs="+", choices=tuple(CANDIDATES))
    p.add_argument("--self-test", action="store_true")
    p.add_argument("--resume", action="store_true", help="Keep already checkpointed variants.")
    p.add_argument("--stack-only", action="store_true", help="Only the added stages of --stack.")
    p.add_argument("--drop-e", action="store_true", help="Keep the stock variance guide in the extended stack.")
    args = p.parse_args()
    if args.self_test:
        suite()
        return
    index = captures()
    names = args.names or list(index)
    candidates = {} if args.base else {k: CANDIDATES[k] for k in (args.keys or CANDIDATES)}
    if args.stack_only and not args.stack:
        p.error("--stack-only requires --stack")
    if args.stack:
        if args.stack_only:
            candidates.clear()
        best = CANDIDATES[args.stack]
        extended = args.stack
        if not args.drop_e:
            extended += "+E"
            best = replace(best, variance_guide=True)
            candidates[extended] = best
        candidates.update({f"{extended}+F": replace(best, midtones=True),
                           f"{extended}+F+G": replace(best, midtones=True, guarded=True)})
    (OUTPUT / "crops").mkdir(parents=True, exist_ok=True)
    receipt = OUTPUT / "photos.json"
    for name in names:
        selected = candidates
        if args.resume and receipt.exists():
            existing = json.loads(receipt.read_text()).get(name)
            if existing:
                uses_grade = (OUTPUT / f"control/{name}.json").exists()
                compatible = existing["calibration"].startswith("Grade") == uses_grade
                if compatible:
                    selected = {key: variant for key, variant in candidates.items()
                                if any(key not in vs for vs in existing["crops"].values())}
                    if not selected:
                        continue

        def save(new):
            data = json.loads(receipt.read_text()) if receipt.exists() else {}
            photo = data.setdefault(name, {})
            if new["calibration"] != photo.get("calibration"):
                photo.clear()
            for crop_id, variants in new["crops"].items():
                photo.setdefault("crops", {}).setdefault(crop_id, {}).update(variants)
            photo.setdefault("offline_cpu_seconds", {}).update(new.get("offline_cpu_seconds", {}))
            photo["calibration"] = new["calibration"]
            tmp = receipt.with_suffix(".new")
            tmp.write_text(json.dumps(data, indent=2, allow_nan=False) + "\n")
            tmp.replace(receipt)

        run_photo(name, index[name], selected, checkpoint=save)



if __name__ == "__main__":
    main()
