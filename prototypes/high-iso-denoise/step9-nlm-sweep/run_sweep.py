"""Render the Step 9 CPU-only Bayer NLM review from the Step 6/8 inputs."""

import argparse
from collections import defaultdict
from dataclasses import asdict
import gc
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
import resource
import subprocess
import sys
from tempfile import TemporaryDirectory

from PIL import Image

HERE = Path(__file__).resolve().parent
STEP8 = HERE.parent / "step8-bayer-patch"
sys.path.insert(0, str(STEP8))
spec = spec_from_file_location("step8", STEP8 / "run.py")
step8 = module_from_spec(spec)
sys.modules[spec.name] = step8
spec.loader.exec_module(step8)
from step8 import (DXO, GRAIN, LUMA, MACHINE, OPP, ahd, bayer, cv2, diag,
                   lift_for, metrics, np, step1)
from stack import SMOOTH_CONTROLS, synthesize

from sweep_page import add_sheets, write_index
from settings import NLM, SETTINGS
from sweep import BASE, H, filter_radius, phase_luminance

SHADOWS = ("786-darkbody", "0790-shadow")
CROP_ORDER = (*SHADOWS, "786-redT", "786-blueS", "0790-face", "0790-railing", "5622-cheek")
CROPS = {}
for name, keys in step1.CROPS.items():
    matching = {area: key for area, key in keys.items() if key in CROP_ORDER}
    if matching:
        CROPS[name] = matching
# 60 px search + 6 px patch, with extra context for variance, AHD and blend.
MARGIN = 128
FINE_SIGMA = .75


def smaller_context(packed, core):
    slices = []
    new_core = []
    for line, size in zip(core, packed.shape[:2], strict=True):
        lo = max(0, (line.start - MARGIN)//8*8)
        hi = min(size*2, (line.stop + MARGIN + 7)//8*8)
        slices.append(slice(lo//2, hi//2))
        new_core.append(slice(line.start - lo, line.stop - lo))
    return np.ascontiguousarray(packed[tuple(slices)]), tuple(new_core)


def develop(packed, green, meta, noise, matrix, confidence):
    reconciled = bayer.reconcile_greens(packed, noise, green)
    return step8.to_rgb(reconciled, meta, matrix, confidence)


def blend_residual(residual, band):
    if band == "full":
        return residual
    y = residual @ LUMA
    high = y - cv2.GaussianBlur(y, (0, 0), FINE_SIGMA)
    return high[..., None]


def gradient_at(y, sigma):
    band = metrics.band(y, (sigma, 2.4))
    grad = np.stack(np.gradient(band), axis=-1)[diag.INNER].ravel()
    return grad - np.mean(grad)


def detail(y, ref_grad):
    result = {}
    for sigma, target in ref_grad.items():
        grad = gradient_at(y, sigma)
        norm = np.linalg.norm(grad) * np.linalg.norm(target)
        result[str(sigma)] = float(np.dot(grad, target) / max(norm, 1e-20))
    return result


def score(key, views, pixels):
    ref_lab = metrics.lab(pixels[DXO])
    tiles = metrics.reference_tiles(ref_lab, 32)
    mask = metrics.tile_mask(ref_lab.shape[:2], tiles)
    if key in SHADOWS:
        shadow = metrics.score(views, pixels, LUMA, OPP)["scores"]
    if key in step1.DETAIL:
        ref_grad = {sigma: gradient_at(views[DXO] @ LUMA, sigma) for sigma in (.6, 1.2)}
    out = {}
    for label, rgb in views.items():
        y, c = rgb @ LUMA, rgb @ OPP.T
        fine = metrics.rms((y - metrics.blur(y, 1))[mask])
        grid_y = metrics.nyquist(y, tiles)
        row = {"grid_y_fraction_of_fine": grid_y,
               "grid_chroma_fraction_of_fine": metrics.nyquist(c, tiles),
               "grid_y_amplitude_per_median_y": grid_y*fine/max(np.median(y[mask]), 1e-15)}
        if key in SHADOWS:
            s = shadow[label]
            row.update({"CDF_dark": s["dark"], "CDF_bright": s["bright"],
                        "CSR_8_40": s["csr"]["8_40"], "CSR_20_64": s["csr"]["20_64"]})
        if key in step1.DETAIL:
            row["xd3_detail_gradient_correlation"] = detail(y, ref_grad)
        out[label] = row
    return out


def reference_pixels(path, label, actual):
    if not path.is_file():
        return None
    with Image.open(path) as previous:
        np.testing.assert_array_equal(actual, np.asarray(previous), err_msg=f"{label}: {path}")
    return True


def sweep_crop(args, key, row, packed, core, green, meta, noise, matrix, confidence):
    views, times = row.pop("views"), row["time_s"]
    filtered, t = step1.timed(bayer.nlm, packed, noise)
    develop_args = green, meta, noise, matrix, confidence
    base_rgb, d = step1.timed(develop, filtered, *develop_args)
    views[NLM], times[NLM] = base_rgb[core].copy(), t + d
    del filtered
    compact, small_core = smaller_context(packed, core)
    untreated, source_time = step1.timed(develop, compact, *develop_args)

    by_radius = defaultdict(set)
    for setting in SETTINGS.values():
        by_radius[setting.filter.radius].add(setting.filter)
    project, neutral = phase_luminance(meta, LUMA)
    for radius, group in sorted(by_radius.items()):
        recipes = sorted(group, key=lambda recipe: tuple(asdict(recipe).values()))
        print(f"    matching radius {radius}, {len(recipes)} weight recipes", flush=True)
        for recipe, filtered, seconds in filter_radius(compact, noise, project, neutral, recipes):
            rgb, d = step1.timed(develop, filtered, *develop_args)
            base = rgb[small_core]
            if recipe == BASE:
                delta = np.abs(base - views[NLM])
                row["context_check"] = {"max_linear_delta": float(delta.max()),
                                        "display_pixels_changed": int(np.count_nonzero(np.any(
                                            diag.pixel_bytes(base, row["ev"]) !=
                                            diag.pixel_bytes(views[NLM], row["ev"]), axis=-1)))}
                # Blend-only columns use the full-context NLM, exactly like
                # the reference. Slice it back to the compact input lattice.
                y, x = (a.start - b.start for a, b in zip(core, small_core, strict=True))
                rgb = base_rgb[y:y+rgb.shape[0], x:x+rgb.shape[1]]
                seconds, d = times[NLM], 0.
            bands = {}
            for label, setting in SETTINGS.items():
                if setting.filter != recipe or label == NLM:
                    continue
                if setting.band == "off":
                    views[label], times[label] = base.copy(), seconds + d
                    continue
                if setting.band not in bands:
                    bands[setting.band] = step1.timed(lambda: blend_residual(untreated - rgb, setting.band))
                residual, b = bands[setting.band]
                views[label], add = step1.timed(
                    lambda: (rgb[small_core] + np.float32(setting.amount)*residual[small_core]))
                times[label] = seconds + d + source_time + b + add
    pixels = step8.pixels_for(row, views)
    sources = args.output.parent
    row["prior_display_matches"] = {
        label: reference_pixels(sources/step/"columns"/f"{key}-100"/f"{label}.png", label, pixels[label])
        for label, step in ((GRAIN, "step6-best-stack"), (DXO, "step6-best-stack"), (NLM, "step8-bayer-patch"))
    }
    row["packed_shape"] = list(packed.shape)
    row["sweep_packed_shape"] = list(compact.shape)
    row["scores"] = score(key, views, pixels)
    return pixels


def photo_crops(args, name, keys, areas, registration, float_conf, result):
    print(name, flush=True)
    areas = {a["id"]: a for a in areas}
    ref = diag.Reference(next(args.refs.glob(f"{Path(name).stem}*xd3*")))
    with step1.rawpy.imread(str(args.photos / name)) as raw:
        meta, noise, _ = ahd.prepare(raw)
        matrix = ahd.raw_import._ahd_lab_matrix(raw)
        confidence = ahd.bind(float_conf, noise)
        green = np.flatnonzero(meta.raw_channel_to_rgb[meta.raw_pattern].ravel() == 1)
        stock = ahd.develop(raw, step1.rawpy, meta)
        model = step1.ad.estimate_adaptive_model(stock, workers=1)
        current = step1.Variant(step1.DEFAULT, model, step1.baseline_fit(stock, model, step1.DEFAULT))
        smooth = step1.Variant(SMOOTH_CONTROLS, model)
        for area, key in keys.items():
            rect = step1.rect_for(areas, area)
            x, y, w, h = rect
            dx, dy = registration.get("offset") or registration["local_registrations"][area]["used"]
            target = ref.read(x+dx, y+dy, w, h)
            goal = .09 if key in SHADOWS else .14
            ev = lift_for(step1.render(stock, rect, current), goal)
            best, t = step1.timed(synthesize, smooth, stock, rect, safe=False)
            result["crops"][key] = {"rect": rect, "dxo_registration_xy": [dx, dy],
                                    "ev": ev, "ref_ev": lift_for(target, goal),
                                    "views": {GRAIN: best[0][GRAIN], DXO: target},
                                    "time_s": {GRAIN: t, DXO: None}}
        del stock
        gc.collect()
        for key in keys.values():
            print(" ", key, flush=True)
            row = result["crops"][key]
            packed, core = step8.pack_crop(raw.raw_image_visible, row["rect"], meta)
            yield key, row, packed, core, (green, meta, noise, matrix, confidence), model


def photo(args, name, keys, areas, registration, float_conf, result):
    for key, row, packed, core, develop_args, _ in photo_crops(
            args, name, keys, areas, registration, float_conf, result):
        pixels = sweep_crop(args, key, row, packed, core, *develop_args)
        inset = step8.inset(key, pixels[DXO].shape)
        row["inset_yx"] = [[s.start, s.stop] for s in inset]
        add_sheets(args.output, result, name, key, pixels, row, inset, key in SHADOWS)


def main():
    root, cb = step1.ROOT, step1.CB
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photos", type=Path, default=root.parent / "Photos/HDR Test Images")
    parser.add_argument("--refs", type=Path, default=root.parent / "Photos/DxO References")
    parser.add_argument("--handoff", type=Path, default=root.parent / "ai-handoff-2026-12-06-denoise")
    parser.add_argument("--output", type=Path, default=cb / "output/review/high-iso-denoise/step9-nlm-sweep")
    args = parser.parse_args()
    cv2.setNumThreads(1)
    args.output.mkdir(parents=True, exist_ok=True)
    areas = json.loads((cb / "tools/denoise_eval/steve-areas-2026-11-18.json").read_text(encoding="utf-8"))["photos"]
    targets = json.loads((args.handoff / "astra-work/targets.json").read_text(encoding="utf-8"))
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
    result = {"machine": MACHINE, "source_revision": revision, "base_h": H, "sweep_margin_px": MARGIN,
              "fine_residual_gaussian_sigma_px": FINE_SIGMA,
              "settings": {name: asdict(s) for name, s in SETTINGS.items()}, "crops": {}, "sheets": []}
    with TemporaryDirectory(prefix="profile-", dir=args.output) as tmp:
        directory = Path(tmp)
        step1.config.APP_DATA_DIR = directory
        conf = ahd.build(directory)[ahd.CONFIDENCE]
        float_conf = step8.floating_confidence(directory, conf)
        for name, keys in CROPS.items():
            photo(args, name, keys, areas[name], targets[name], float_conf, result)
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    result["peak_rss_mib"] = rss / (1024**2 if sys.platform == "darwin" else 1024)
    (args.output/"metrics.json").write_text(json.dumps(result, indent=2, allow_nan=False, default=float)+"\n",
                                           encoding="utf-8")
    write_index(args.output, result, CROP_ORDER)


if __name__ == "__main__":
    main()
