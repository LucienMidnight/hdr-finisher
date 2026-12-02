"""Generate compact, fixed-view Phase 1 crops from verified test originals."""

from argparse import ArgumentParser
from copy import deepcopy
import json
import math
from pathlib import Path
import shutil
import warnings

import cv2
import numpy as np
from PIL import Image
import rawpy

from hdr_finisher import denoise_adaptive as ad, denoise_grain as ship, hsl, hsl_selection
from hdr_finisher.color import acescg_to_linear_srgb, linear_srgb_to_acescg
from hdr_finisher.models import DenoiseLiveControls, DetailAdjustments, RawImportSettings, LensCorrectionSettings
from hdr_finisher.raw_import import decode_raw
from tools.denoise_eval import canon_ladder, colour_speck_marks as marks, marking_page as marking
from tools.denoise_eval.colour_speck_trials import check_source
from tools.lib.test_photos import manifest_files, photo_root
from . import clean_grain_multiscale as grain, detail_multiscale as detail, hsl_multiscale as multihsl
from . import review_metrics as metric

OUTPUT = marking.CODEBASE / "output/review-unified-multiscale"
CASES = {
    "IMG_0790.CR2": ("S1", "S2", "D3"),
    "_DSC7970.ARW": ("S1", "S2", "D1", "D2"),
    "DSC00512.ARW": ("D1",),
    "DSC08360.ARW": ("D2",),
    "PA310516.ORF": ("D1", "D2", "D3"),
    "DSC05622.ARW": ("D1", "S1"),
    "DSC00264.ARW": ("P1", "P2"),
    "DSC00786.ARW": ("D1", "D2"),
    "P7310465.ORF": ("D1",),
}
FIXED_CENTRES = {
    ("IMG_0790.CR2", "S2"): (867, 1795),
    ("IMG_0790.CR2", "D3"): (2945, 3084),
    ("DSC00786.ARW", "D1"): (5648, 475),
    ("DSC00786.ARW", "D2"): (6240, 3030),
}
DISPLAY_LIFT = {"DSC00786.ARW": 5.}
LOCAL_AREAS = {"DSC00264.ARW": [
    {"id": "P1", "what": "Glass rim and bright edge", "kind": "detail", "sensor_xy": [2800, 2990], "size": 320},
    {"id": "P2", "what": "Smooth shadow", "kind": "speck", "sensor_xy": [1030, 1080], "size": 320},
]}
SCREEN = {"dE00": {"mean": .5, "p99": 2.}, "dEITP": {"mean": 1., "p99": 4.},
          "flat_rms_ratio": [.85, 1.15], "wavelength_ratio": [.9, 1.1]}
GPU_VIEW = (3392, 1104, 5312, 2184)
HSL_CROPS = {"DSC05622.ARW": [(4600, 2980, "Portrait lip / skin"), (1350, 3010, "Low-chroma background")],
             "PA310516.ORF": [(2500, 750, "Red / green foliage edge · petal proxy")],
             "DSC00786.ARW": [(5648, 475, "Red T* lettering · small colour edge")],
             "DSC00512.ARW": [(2451, 2007, "Glowing red logo edge")]}
DETAIL_CROPS = {
    "DSC05622.ARW": [(4390, 1660, "Lashes and hair"), (1380, 3080, "Smooth background"),
                    (7090, 4980, "Knit texture")],
    # The image is rotated 90 degrees from its unrotated sensor view.
    "DSC00264.ARW": [(2960, 3150, "Glass rim and bright edge"), (1190, 1240, "Smooth shadow")],
    "PA310516.ORF": [(2090, 1890, "Dense foliage texture")],
}
GRAIN_LABELS = ["Off", "Current Clean Grain", "Variant A", "Variant B"]
CONTROLS = ad.AdaptiveControls(**DenoiseLiveControls(splotch_size="large").model_dump())


def grow(rect, shape, halo, align=4):
    x, y, r, b = rect
    h, w = shape[:2]
    return (max(0, (x-halo)//align*align), max(0, (y-halo)//align*align),
            min(w, -(-(r+halo)//align)*align), min(h, -(-(b+halo)//align)*align))


def extract(image, rect):
    return marks.crop(image, rect)


def relative(inner, outer):
    x, y, r, b = inner
    return x-outer[0], y-outer[1], r-outer[0], b-outer[1]


def focus(shape, x, y, w=208, h=144):
    w, h = min(w, shape[1]), min(h, shape[0])
    left = min(max(0, x-w//2), shape[1]-w)
    top = min(max(0, y-h//2), shape[0]-h)
    return left, top, left+w, top+h


def _orient_rect(rect, shape, flip):
    return marks.oriented_rect(rect, shape[1], shape[0], flip)


def _flip(path):
    with rawpy.imread(str(path)) as raw:
        return raw.sizes.flip


def _png(folder, name, images, labels):
    filenames = []
    for i, (pixels, label) in enumerate(zip(images, labels, strict=True)):
        path = folder / "crops" / f"{name}-{i}.png"
        Image.fromarray(pixels).save(path, optimize=True)
        filenames.append({"path": f"crops/{path.name}", "label": label, "width": pixels.shape[1], "height": pixels.shape[0]})
    return filenames


def _select_views(name, rgb, areas, authored, flip, ev, folder):
    markset = [p for p in authored if p["file"] == name]
    if not areas:
        return [], None
    sensor = marking.sensor_view(rgb, flip)
    h, w = sensor.shape[:2]
    model = ad.estimate_adaptive_model(rgb, workers=1)
    fit = ship.fit_grain(*rgb.shape[:2], lambda y, x, b, r: rgb[y:b, x:r], model, CONTROLS)
    rows, all_scores = [], []
    for area in areas:
        group = [p for p in markset if p["area_id"] == area["id"]]
        if not group and area["id"] not in CASES[name]:
            continue
        sensor_rect = marks.rectangle(area, w, h, 16)
        rect = _orient_rect(sensor_rect, sensor.shape, flip)
        outer = grow(rect, rgb.shape, 176)
        source = extract(rgb, outer)
        off = extract(rgb, rect)
        current = grain.shipping_crop(rgb, rect, model, CONTROLS, fit)
        answers = [off, current]
        invariants = []
        for opt in (False, True):
            image, verify = grain.resolve(source, model, CONTROLS, fit, even_colour=opt)
            if not np.isfinite(image).all() or verify["new_negative"] or verify["y_beyond_roundoff"]:
                raise AssertionError(f"Invalid prototype reconstruction at {name} {area['id']}: {verify}")
            answers.append(extract(image, relative(rect, outer)))
            invariants.append(verify)
        answers = [marking.sensor_view(image, flip) for image in answers]
        views = [marks.display_axes(image, ev) for image in answers]
        # Fixed Steve-marked coordinates. Also preserve the established one-time
        # historical re-centre (±2 px), anchored to the exact current reference.
        l, t = sensor_rect[:2]
        for point in group:
            x, y = point["sensor_x"]-l, point["sensor_y"]-t
            xx, yy = marks.locate(views[1], x, y)
            scores = [canon_ladder.site_scores(view, x, y) for view in views]
            peaks = [canon_ladder.site_scores(view, xx, yy) for view in views]
            all_scores.append({"mark": [point["sensor_x"], point["sensor_y"]], "area": area["id"],
                               "peak": [l+xx, t+yy], "fixed": scores, "historical_method": peaks})
        if area["id"] not in CASES[name]:
            continue
        if (name, area["id"]) in FIXED_CENTRES:
            xx, yy = FIXED_CENTRES[name, area["id"]]
            x, y = xx-l, yy-t
        elif group and area["kind"] == "speck":
            site = max(group, key=lambda p: canon_ladder.site_scores(
                views[0], p["sensor_x"]-l, p["sensor_y"]-t
            )["colour_score"])
            x, y = site["sensor_x"]-l, site["sensor_y"]-t
        elif area["kind"] == "speck" and area["id"] != "S2":
            x, y = answers[0].shape[1]//2, answers[0].shape[0]//2
        else:
            x, y = metric.strongest_edge(answers[0], (0, 0, answers[0].shape[1], answers[0].shape[0]),
                                         point=name in ("DSC08360.ARW", "P7310465.ORF"))
        visible = focus(answers[0].shape, x, y)
        crops = [extract(im, visible) for im in answers]
        qualities, differences = zip(*(metric.delta(crops[1], im, ev) for im in crops[2:]))
        imgs = [metric.display(im, ev) for im in crops]
        if group:
            # Display at DPR 2 without burned-in crosses. Coordinates remain in the receipt.
            assert all(i.shape == imgs[0].shape for i in imgs)
        rows.append({
            "title": area["what"], "area": area["id"], "display_lift_ev": ev,
            "rect_sensor": [visible[0]+l, visible[1]+t, visible[2]+l, visible[3]+t],
            "images": _png(folder, f"grain-{Path(name).stem}-{area['id']}", imgs, GRAIN_LABELS),
            "diff": _png(folder, f"grain-diff-{Path(name).stem}-{area['id']}", differences, ["A difference ×5", "B difference ×5"]),
            "quality": dict(zip(GRAIN_LABELS[2:], qualities)),
            "grain": {label: metric.grain(im) for label, im in zip(GRAIN_LABELS, crops)},
            "safety": {label: metric.safety(im, crops[0]) for label, im in zip(GRAIN_LABELS[1:], crops[1:])},
            "invariants": dict(zip(GRAIN_LABELS[2:], invariants)),
        })
    marks_receipt = None
    if all_scores:
        def tally(key):
            cohort = [p for p in all_scores if p[key][0]["colour_score"] > 2]
            return {"cohort": len(cohort), "cleared": {
                label: sum(p[key][i]["colour"] <= 2 * p[key][0]["colour_grain"] for p in cohort)
                for i, label in enumerate(GRAIN_LABELS)
            }}
        marks_receipt = {"lift_ev": ev, "total_marks": len(all_scores), "fixed": tally("fixed"),
                         "peak": tally("historical_method"), "points": all_scores}
    return rows, marks_receipt


def _hsl(name, scene, flip, ev, folder):
    sensor = marking.sensor_view(scene, flip)
    angle = {"DSC05622.ARW": 35, "PA310516.ORF": 48, "DSC00786.ARW": 28, "DSC00512.ARW": 28}[name]
    initial = hsl.HSLRecipe(ranges=[hsl.HSLRange(center=angle, width=30, feather=20)])
    recipes = {
        "Hue +55°": dict(hue=55), "Saturation +80": dict(saturation=80),
        "Luminance +1.2 EV": dict(luminance=1.2),
        "Grow +4 px": dict(edge=4, hue=55), "Shrink −4 px": dict(edge=-4, hue=55),
        "Feather 4 px": dict(edge_feather=4, hue=55, saturation=50, luminance=.6),
        "Feather 16 px": dict(edge_feather=16, hue=55, saturation=50, luminance=.6),
        "Feather 48 px": dict(edge_feather=48, hue=55, saturation=50, luminance=.6),
    }
    rows = []
    for idx, (x, y, label) in enumerate(HSL_CROPS.get(name, [])):
        target = focus(sensor.shape, x, y)
        rect = _orient_rect(target, sensor.shape, flip)
        outer = grow(rect, scene.shape, 136, 8)
        origin = outer[0], outer[1]
        rgb = acescg_to_linear_srgb(extract(scene, outer))
        data, guide = multihsl.prepare(rgb, origin)
        core = relative(rect, outer)
        for i, (edit, recipe) in enumerate(recipes.items()):
            recipe = initial.model_copy(update=recipe)
            ref = hsl.apply_recipes(rgb, [recipe], shared_selection=1, selection_origin=origin)
            got, weight = multihsl.edit(rgb, recipe, data, guide)
            views = [marking.sensor_view(linear_srgb_to_acescg(extract(im, core)), flip) for im in (ref, got)]
            values, heat = metric.delta(*views, ev)
            old_cov = extract(hsl_selection.select(
                data, recipe.ranges, edge=recipe.edge, edge_feather=recipe.edge_feather, edge_detail=recipe.edge_detail
            ), core)
            coverage = extract(weight, core)
            values["mask_abs"] = metric.stats(np.abs(old_cov - coverage))
            # Keep all recipe metrics while saving visual crops for the decision edits.
            values["current_coverage_pct"] = float(100 * np.mean(old_cov))
            values["prototype_coverage_pct"] = float(100 * np.mean(coverage))
            row = {"title": f"{label} · {edit}", "recipe": edit, "rect_sensor": list(target), "quality": values,
                   "display_lift_ev": ev}
            row["images"] = _png(folder, f"hsl-{Path(name).stem}-{idx}-{i}",
                                 [metric.display(im, ev) for im in views] + [heat],
                                 ["Current HSL", "Multiscale HSL", "Difference ×5"])
            rows.append(row)
    return rows


def _detail(name, scene, flip, folder):
    chosen = DETAIL_CROPS.get(name)
    if not chosen:
        return []
    sensor = marking.sensor_view(scene, flip)
    tier = detail.tier_f(scene)
    radii = (1.2, 3.)
    layers = {(rad, ref): detail.clarity_layer(tier, math.hypot(*scene.shape[:2]), rad, reference=ref)
              for rad in radii for ref in (True, False)}
    cases = [("Texture +50", dict(texture_amount=50)), ("Texture −50", dict(texture_amount=-50))]
    cases += [(f"Clarity {amount:+d} · {rad:g}%", dict(clarity_amount=amount, clarity_radius_percent=rad))
              for rad in radii for amount in (50, -50)]
    cases += [("Texture + Clarity + Sharpen", dict(texture_amount=50, clarity_amount=50, sharpen_amount=80,
                                                sharpen_radius_px=1.2))]
    cases += [(label, dict(sharpen_amount=80, sharpen_radius_px=radius)) for label, radius in
              (("Shipping Sharpen · 0.55 px", .55), ("Shipping Sharpen · 1.2 px", 1.2))]
    rows = []
    for idx, (x, y, title) in enumerate(chosen):
        target = focus(sensor.shape, x, y)
        rect = _orient_rect(target, sensor.shape, flip)
        outer = grow(rect, scene.shape, 72)
        src = extract(scene, outer)
        core = relative(rect, outer)
        for i, (edit, settings) in enumerate(cases):
            settings = DetailAdjustments(**settings)
            rad = settings.clarity_radius_percent
            ref = detail.reference(src, outer, scene.shape[:2], settings, layers[rad, True])
            got = detail.resolve(src, outer, scene.shape[:2], settings, layers[rad, False])
            views = [marking.sensor_view(extract(im, core), flip) for im in (ref, got)]
            values, heat = metric.delta(*views, 0)
            row = {"title": f"{title} · {edit}", "recipe": edit, "rect_sensor": list(target), "quality": values}
            row["images"] = _png(folder, f"detail-{Path(name).stem}-{idx}-{i}", [metric.display(
                im, 0) for im in views] + [heat], ["Current Detail", "Multiscale Detail", "Difference ×5"])
            rows.append(row)
    return rows


def run(folder, gpu_fixture=None):
    folder.mkdir(parents=True, exist_ok=True)
    crop_folder = folder / "crops"
    if crop_folder.exists():
        shutil.rmtree(crop_folder)
    crop_folder.mkdir()
    area_set, feedback = marks.inputs()
    verified = {p["name"]: p["sha256"] for p in manifest_files()}
    receipt = {"missing": ["DSC09738.ARW"], "photos": {}, "controls": CONTROLS.__dict__, "screen": SCREEN}
    for name, selected in CASES.items():
        print(f"Review {name}", flush=True)
        if name == "P7310465.ORF" and not (photo_root() / name).is_file():
            receipt["missing"].append(name)
            continue
        path = check_source(name, verified[name])
        flip = _flip(path)
        areas = deepcopy(area_set.get(name, LOCAL_AREAS.get(name, [])))
        has_marks = name in ("IMG_0790.CR2", "_DSC7970.ARW")
        if has_marks:
            # Reuse the original marking-page non-cleanup source for the exact
            # lift calculation, and the ×2.5 RAW preparation for all four lanes.
            noisy, _, _, _, ev, _ = marks.develop_inputs(path, areas)
            del noisy
            scene, _ = marking.develop(path, cleanup=True)
        else:
            ev = DISPLAY_LIFT.get(name, 0.)
            scene, _ = decode_raw(path, RawImportSettings(lens=LensCorrectionSettings(mode="off")))
        evidence, spots = _select_views(name, scene, areas if selected else (),
                                         feedback["marks"] if has_marks else [], flip, ev, folder)
        receipt["photos"][name] = {
            "sha256": verified[name], "shape": list(scene.shape[:2]), "orientation": flip,
            "grain": evidence, "spots": spots,
            "hsl": _hsl(name, scene, flip, ev, folder) if name in HSL_CROPS else [],
            "detail": _detail(name, scene, flip, folder),
        }
        if gpu_fixture and name == "DSC05622.ARW":
            view = extract(scene, GPU_VIEW)
            tile = np.ones(view.shape[:2] + (4,), dtype="<f2")
            tile[..., :3] = view
            with gpu_fixture.open("wb") as file:
                tile.tofile(file)
                detail.tier_f(scene).astype("<f4", copy=False).tofile(file)
        del scene
    (folder / "visual.json").write_text(json.dumps(receipt, indent=2, allow_nan=False)+"\n", encoding="utf-8")
    from .review_page import write
    write(folder)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--gpu-fixture", type=Path, help="Optional scratch file for the standalone GPU probe")
    args = parser.parse_args()
    warnings.filterwarnings("ignore", message=".*related API features are not available.*")
    cv2.setNumThreads(2)
    run(OUTPUT, args.gpu_fixture)
