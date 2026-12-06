"""Build the offline Step 1 review from the curated photos and Astra's receipts."""

import argparse
from dataclasses import dataclass, replace
import gc
import json
import os
from pathlib import Path
import resource
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import perf_counter

ROOT = Path(__file__).resolve().parents[3]
CB = ROOT / "codebase"
sys.path[:0] = [str(CB / "backend"), str(CB)]
os.environ.setdefault("HDR_CPU_THREADS", "1")

import cv2
import numpy as np
import rawpy

from hdr_finisher import config, denoise_adaptive as ad, denoise_clean_split as split
from hdr_finisher import denoise_grain as grain, raw_import, raw_pixel_cleanup
from hdr_finisher.models import RawImportSettings
from tools.denoise_eval import colour_speck_marks as specks
import diagnostics as diag
import report
import wavelet as wave


CURRENT = "cur-clean-grain"
EV0 = "cur-clean-grain-ev0"
FIX = "gem-wavelet-fix"
EV100 = "gem-wavelet-fix-ev100"
MILD = "gem-wiener-window-mild"
LEGACY_FIXED = "gem-wavelet-fix-fixed-decay"
CROPS = {
    "DSC00786.ARW": {"D3": "786-blueS", "S1": "786-darkbody", "D1": "786-redT"},
    "IMG_0790.CR2": {"S1": "0790-shadow", "D1": "0790-face", "D4": "0790-railing"},
    "DSC05622.ARW": {"D1": "5622-cheek"},
    "DSC05293.ARW": {"S1": "5293-booth"},
}
DETAIL = {"786-blueS", "786-redT", "0790-face", "0790-railing"}
SKIN = {"0790-face", "5622-cheek"}
SHADOW = {"786-darkbody", "0790-shadow", "5293-booth"}
DEFAULT = ad.AdaptiveControls(method="clean_grain", amount=.60)
STEVE = replace(DEFAULT, amount=.33, luminance=.66, color_noise=1., grain_evenness=.64, splotch_size="large")


@dataclass(frozen=True)
class Variant:
    controls: ad.AdaptiveControls
    model: ad.AdaptiveNoiseModel
    fit: tuple | None = None
    exact_y: bool = False
    radii: tuple | None = None


def load_raw(path):
    settings = RawImportSettings.model_validate({"lens": {"mode": "off"}})
    with rawpy.imread(str(path)) as raw:
        if raw.sizes.flip:
            raise ValueError(f"{path.name} needs sensor-to-display rotation for Astra's crops")
        meta = raw_import._camera_linear_metadata_from_libraw(raw)
        raw_pixel_cleanup.apply_raw(raw, meta, settings)
        raw_import._apply_raw_highlight_reconstruction(raw, meta, settings)
        camera = raw_import._develop_libraw_camera_rgb(raw, rawpy)
    normal = raw_import._normalize_camera_rgb_float32(camera, meta)
    del camera
    return raw_import._camera_rgb_to_acescg_float32(normal, meta)


def timed(function, *args, **kwargs):
    start = perf_counter()
    result = function(*args, **kwargs)
    return result, perf_counter() - start


def baseline_fit(frame, model, controls):
    def read(y, x, b, r):
        return frame[y:b, x:r]
    return grain.fit_grain(*frame.shape[:2], read, model, controls, serial=True)


def crop_region(frame, rect, margin):
    x, y, w, h = rect
    top, left = max(0, (y - margin) // 4 * 4), max(0, (x - margin) // 4 * 4)
    bottom = min(len(frame), -(-(y + h + margin) // 4) * 4)
    right = min(frame.shape[1], -(-(x + w + margin) // 4) * 4)
    return frame[top:bottom, left:right], np.s_[y-top:y-top+h, x-left:x-left+w]


def render(frame, rect, variant, *, wave_only=False):
    controls = variant.controls
    splotches, fringes, downstream = grain._split_margin(controls)
    reach = wave.MARGIN if variant.radii is not None else split.WAVELET_MARGIN
    src, core = crop_region(frame, rect, reach + (0 if wave_only else downstream))
    base, y, qvar, shift = wave.wavelet(src, variant.model, controls, variant.fit,
                                       exact_y=variant.exact_y, radii=variant.radii)
    if wave_only:
        return base[core].copy()
    # Match grain._grain_tile_renderer including trimming to colour support.
    top = max(0, (core[0].start - downstream) // 4 * 4)
    left = max(0, (core[1].start - downstream) // 4 * 4)
    bottom = min(len(base), -(-(core[0].stop + downstream) // 4) * 4)
    right = min(base.shape[1], -(-(core[1].stop + downstream) // 4) * 4)
    area = np.s_[top:bottom, left:right]
    inner = np.s_[core[0].start-top:core[0].stop-top, core[1].start-left:core[1].stop-left]
    quarter = np.s_[top//4:-(-bottom//4), left//4:-(-right//4)]
    fr, sp = split.colour_deltas(base[area], y[area], qvar[quarter], controls,
                                 splotches=splotches, fringes=fringes)
    output = split.apply(base[core], None if fr is None else fr[inner],
                         None if sp is None else sp[inner], controls.color_splotches)
    if shift is not None:
        output += np.float32(controls.grain_evenness) * shift[core][..., None]
    return output


def benchmark(frame, rects, variants):
    times = {key: {"wavelet": [], "delivery": []} for key in (EV0, FIX)}
    for stage in ("wavelet", "delivery"):
        for iteration in range(5):
            keys = (EV0, FIX) if iteration % 2 == 0 else (FIX, EV0)
            for key in keys:
                start = perf_counter()
                for rect in rects:
                    render(frame, rect, variants[key], wave_only=stage == "wavelet")
                if iteration:
                    times[key][stage].append(perf_counter() - start)
    coverage = sum(w * h for _, _, w, h in rects)
    return {key: {stage: np.asarray(values).tolist() for stage, values in stages.items()}
            | {"core_pixels": coverage} for key, stages in times.items()}


def evaluate_marks(areas, rows, recipes):
    per_variant = {key: [] for key in recipes}
    for area, variants in areas.items():
        axes = {k: specks.display_axes(v, 3.22) for k, v in variants.items()}
        data, rect = rows[area]
        for mark in data:
            x, y = mark["xy"][0] - rect[0], mark["xy"][1] - rect[1]
            centre, _ = specks.ring(axes["legacy-current64"], x, y)
            delta = axes["legacy-current64"][y, x] - centre
            direction = delta[1:] / max(1e-8, np.linalg.norm(delta[1:]))
            polarity = float(np.sign(delta[0])) or 1.
            for key in recipes:
                measurement = specks.readings(axes[key], x, y, direction, polarity)
                readings = {name: float(value) for name, value in measurement.items()}
                per_variant[key].append(dict(xy=mark["xy"], area=area, **readings))
    assert all(len(data) == 38 for data in per_variant.values())
    return {key: dict(
        luma_over_2=sum(row["luma_score"] > 2 for row in data),
        colour_over_2=sum(row["colour_score"] > 2 for row in data),
        median_abs_luma_steps=float(255 * np.median([abs(row["luma"]) for row in data])),
        median_abs_colour_steps=float(255 * np.median([abs(row["colour"]) for row in data])),
        readings=data,
    ) for key, data in per_variant.items()}


def rect_for(by_id, area):
    box = by_id[area]
    return (*box["sensor_xy"], box["size"], box["size"])


def add_sheet(output, results, name, crop, pixels, lift, ref_lift=None, *, zoom=1, suffix=None):
    slug = f"{crop}-{suffix or str(round(zoom*100))}"
    caption = f"{name}  |  {crop}  |  {round(zoom*100)}%  |  exposure {lift:+.2f} EV"
    if ref_lift is not None:
        caption += f"  |  DxO {ref_lift:+.2f} EV"
    diag.make_sheet(output / f"{slug}.png", pixels, caption, zoom=zoom)
    results["sheets"].append({"file": f"{slug}.png", "title": caption})


def photo_run(path, by_id, crops, handoff, refs, output, results, run_timing):
    name = path.name
    frame = load_raw(path)
    print(name, frame.shape, "developed", flush=True)
    stock, t_stock = timed(ad.estimate_adaptive_model, frame, workers=1)
    exact, t_exact = timed(wave.y_model, frame, stock)
    (coarse, block_count), t_coarse = timed(wave.measure_coarse, frame, stock)
    fixed = wave.with_fixed_decay(exact)
    both = wave.with_coarse(exact, coarse, exact_y=True)
    stock_fit, t_stock_fit = timed(baseline_fit, frame, stock, DEFAULT)
    norm, t_norm = timed(wave.fit_grain, frame, stock, DEFAULT)
    combo_fit, t_combo_fit = timed(wave.fit_grain, frame, both, DEFAULT, exact_y=True, radii=wave.WINDOW)
    print(name, "fits complete", flush=True)
    photo = results["photos"][name] = {
        "frame_shape": list(frame.shape), "flat_blocks": block_count, "model_current": stock.as_dict(),
        "model_y_basis": exact.as_dict(), "model_combined": both.as_dict(),
        "sigmas_measured_split": coarse.tolist(), "sigmas_extrapolated_stock_split": (
            np.asarray(stock.band_sigmas)[:, 2:] * split.BAND_SIGMA_RATIO[2:]).tolist(),
        "sigmas_extrapolated_y_basis_split": (
            np.asarray(exact.band_sigmas)[:, 2:] * split.BAND_SIGMA_RATIO[2:]).tolist(),
        "sigmas_fixed_decay_split": (np.asarray(fixed.band_sigmas)[:, 2:] * split.BAND_SIGMA_RATIO[2:]).tolist(),
        "fit_current": stock_fit, "fit_normalised": norm, "fit_combined": combo_fit,
        "setup_seconds": dict(model=t_stock, y_model_refit=t_exact, direct_coarse=t_coarse,
                              fit=t_stock_fit, fit_normalised=t_norm, fit_combined=t_combo_fit),
        "crops": {},
    }

    ev0 = replace(DEFAULT, grain_evenness=0.)
    variants = {
        CURRENT: Variant(DEFAULT, stock, stock_fit),
        EV0: Variant(ev0, stock),
        "gem-y-basis": Variant(ev0, exact, exact_y=True),
        "gem-wiener-window": Variant(ev0, stock, radii=wave.WINDOW),
        "gem-coarse-decay": Variant(ev0, wave.with_coarse(stock, coarse)),
        "gem-fitgrain-norm": Variant(DEFAULT, stock, norm),
        FIX: Variant(ev0, both, exact_y=True, radii=wave.WINDOW),
        EV100: Variant(DEFAULT, both, combo_fit, exact_y=True, radii=wave.WINDOW),
    }
    optional = {
        MILD: Variant(ev0, stock, radii=wave.MILD_WINDOW),
        LEGACY_FIXED: Variant(ev0, fixed, exact_y=True, radii=wave.WINDOW),
    }
    legacy = {}
    if name in ("DSC00786.ARW", "IMG_0790.CR2"):
        legacy_fit = baseline_fit(frame, stock, STEVE)
        legacy_norm = wave.fit_grain(frame, stock, STEVE)
        photo.update(fit_legacy_settings=legacy_fit, fit_legacy_normalised=legacy_norm)
        legacy_settings = replace(STEVE, grain_evenness=0.)
        legacy = {
            "legacy-current64": Variant(STEVE, stock, legacy_fit),
            "legacy-current0": Variant(legacy_settings, stock),
            "legacy-measured": Variant(legacy_settings, both, exact_y=True, radii=wave.WINDOW),
            "legacy-fixed": Variant(legacy_settings, fixed, exact_y=True, radii=wave.WINDOW),
        }

    reg = handoff["targets"][name]
    ref = diag.Reference(next(refs.glob(f"{path.stem}*xd3*")))
    canon_std = diag.Reference(next(refs.glob("IMG_0790*standard*"))) if name.startswith("IMG") else None
    marked_crops = {}
    highlights = {"IMG_0790.CR2": {"S2": "0790-flames"}, "DSC05293.ARW": {"D2": "5293-lights"}}
    for area, crop in (crops | highlights.get(name, {})).items():
        print(crop, flush=True)
        rect = rect_for(by_id, area)
        x, y, w, h = rect
        source = frame[y:y+h, x:x+w]
        raw = {k: render(frame, rect, v) for k, v in {**variants, **optional}.items()}
        if crop in {"0790-flames", "5293-lights"}:
            photo[crop] = diag.point_metrics(source, raw[CURRENT], raw)
            if crop == "0790-flames":
                marked_crops[area] = {**raw, **{k: render(frame, rect, v) for k, v in legacy.items()}}
                marked_crops[area].update({k + "-wave": render(frame, rect, v, wave_only=True)
                                           for k, v in legacy.items() if k != "legacy-current64"})
            continue

        stages = {k: render(frame, rect, v, wave_only=True)
                  for k, v in {**variants, **optional}.items() if k not in (CURRENT, EV100, "gem-fitgrain-norm")}
        rec = photo["crops"][crop] = dict(
            rect=rect, wavelet={k: diag.noise_metrics(v) for k, v in stages.items()},
            delivery={k: diag.noise_metrics(v) for k, v in raw.items()},
        )
        if reg.get("offset"):
            dx, dy = reg["offset"]
        else:
            dx, dy = reg["local_registrations"][area]["used"]
        target = ref.read(x + dx, y + dy, w, h)
        rec["reference_offset_xy"] = [dx, dy]
        rec["reference_reliability"] = "integer registration" if reg.get("offset") else "approximate corresponding surface"
        display_ref = canon_std.read(x + dx, y + dy, w, h) if crop == "0790-shadow" else target
        ref_label = "dxo-standard" if crop == "0790-shadow" else "dxo-xd3"
        rec["reference"] = {ref_label: diag.noise_metrics(display_ref)}
        if crop in DETAIL:
            rec["detail_delivery"] = diag.detail_metrics(target, raw[EV0], raw)
            rec["detail_wavelet"] = diag.detail_metrics(target, stages[EV0], stages)
        if crop in legacy_research_crops():
            legacy_crops = {k: render(frame, rect, v) for k, v in legacy.items()}
            legacy_stages = {k + "-wave": render(frame, rect, v, wave_only=True)
                             for k, v in legacy.items() if k != "legacy-current64"}
            rec["legacy"] = {k: diag.noise_metrics(v) for k, v in (legacy_crops | legacy_stages).items()}
            if crop in DETAIL:
                rec["legacy_detail"] = diag.detail_metrics(
                    target, legacy_crops["legacy-current0"], legacy_crops | legacy_stages)
            if name.startswith("IMG") and area in ("D1", "D4"):
                marked_crops[area] = raw | legacy_crops | legacy_stages

        # Match the same native baseline exposure across all app variants;
        # only DxO gets its own positive scalar to account for its tone curve.
        median = max(float(np.median(raw[CURRENT] @ wave.LUMA)), .00005)
        target_y = .09 if crop in SHADOW else .14
        lift = float(np.log2(target_y / median))
        ref_lift = float(np.log2(target_y / max(.00005, float(np.median(display_ref @ wave.LUMA)))))
        rec.update(display_ev=lift, dxo_display_ev=ref_lift)
        if crop in SKIN:
            rec["skin_delta_e2000"] = diag.skin_metrics(raw[CURRENT], raw, lift)
        if crop in SHADOW:
            mean_y = rec["delivery"][CURRENT]["mean_y"]
            rec["signed_y_change_pct"] = {
                k: 100 * (v["mean_y"] - mean_y) / abs(mean_y) for k, v in rec["delivery"].items()}

        panels = [(k, diag.pixel_bytes(raw[k], lift)) for k in variants]
        panels.append((ref_label, diag.pixel_bytes(display_ref, ref_lift)))
        add_sheet(output, results, name, crop, panels, lift, ref_lift)
        if crop == "786-blueS":
            # Keep the smooth plate above the painted S and the adjacent texture.
            zoom_rect = np.s_[142:296, 115:278]
            add_sheet(output, results, name, crop, [(k, img[zoom_rect]) for k, img in panels],
                      lift, ref_lift, zoom=3.05)
            steve_fit = wave.fit_grain(frame, both, STEVE, exact_y=True, radii=wave.WINDOW)
            steve_variants = {
                "cur-clean-grain-steve": Variant(STEVE, stock, legacy_fit),
                "gem-wavelet-fix-steve": Variant(STEVE, both, steve_fit, exact_y=True, radii=wave.WINDOW),
            }
            steve_raw = {k: render(frame, rect, v) for k, v in steve_variants.items()}
            steve_panels = [(k, diag.pixel_bytes(v, lift)) for k, v in steve_raw.items()]
            add_sheet(output, results, name, crop, steve_panels, lift, suffix="steve-100")
            add_sheet(output, results, name, crop, [(k, img[zoom_rect]) for k, img in steve_panels],
                      lift, zoom=3.05, suffix="steve-305")
        if crop in ("786-blueS", "0790-railing"):
            baseline_pixels = diag.pixel_bytes(raw[EV0], lift).astype(np.int16)
            candidate_pixels = diag.pixel_bytes(raw[FIX], lift).astype(np.int16)
            difference = np.uint8(np.clip(128 + 5 * (baseline_pixels - candidate_pixels), 0, 255))
            add_sheet(output, results, name, crop,
                      [(EV0, baseline_pixels.astype(np.uint8)), (FIX, candidate_pixels.astype(np.uint8)),
                       ("removed-signal-5x", difference)], lift, suffix="removed-signal-5x")
        if crop in ("786-darkbody", "0790-shadow"):
            add_sheet(output, results, name, crop,
                      [(k, diag.pixel_bytes(raw[k], lift)) for k in ("gem-wiener-window", MILD, FIX, LEGACY_FIXED)],
                      lift, suffix="sensitivity")

    if marked_crops:
        area_marks = {}
        for entry in handoff["smooth"][name]["marks"]:
            area = entry["area"]
            if area not in area_marks:
                area_marks[area] = ([], rect_for(by_id, area))
            area_marks[area][0].append(entry)
        results["canon_marks"] = evaluate_marks(marked_crops, area_marks, tuple(marked_crops["D1"]))
    if run_timing and legacy:
        photo["timing"] = benchmark(frame, [rect_for(by_id, area) for area in crops], variants)


def legacy_research_crops():
    return DETAIL | {"786-darkbody", "0790-shadow"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photos", type=Path, default=ROOT.parent / "Photos" / "HDR Test Images")
    parser.add_argument("--refs", type=Path, default=ROOT.parent / "Photos" / "DxO References")
    parser.add_argument("--handoff", type=Path, default=ROOT.parent / "ai-handoff-2026-12-06-denoise")
    parser.add_argument("--output", type=Path, default=CB / "output/review/high-iso-denoise/step1-wavelet")
    parser.add_argument("--no-timing", action="store_true", help="Skip the alternating crop benchmark")
    args = parser.parse_args()
    cv2.setNumThreads(1)
    args.output.mkdir(parents=True, exist_ok=True)
    areas = json.loads((CB / "tools/denoise_eval/steve-areas-2026-11-18.json").read_text())["photos"]
    handoff = {name: json.loads((args.handoff / "astra-work" / (name + ".json")).read_text())
               for name in ("targets", "smooth")}
    source_revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    results = {"source_revision": source_revision, "photos": {}, "sheets": []}
    with TemporaryDirectory(prefix="profile-", dir=args.output) as profile:
        config.APP_DATA_DIR = Path(profile)
        for name, crops in CROPS.items():
            photo_run(args.photos / name, {a["id"]: a for a in areas[name]}, crops, handoff, args.refs,
                      args.output, results, not args.no_timing)
            json.dumps(results["photos"][name], allow_nan=False)
            if "canon_marks" in results and name == "IMG_0790.CR2":
                json.dumps(results["canon_marks"], allow_nan=False)
            gc.collect()
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    results["peak_rss_mib"] = rss / (1024**2 if sys.platform == "darwin" else 1024)
    (args.output / "metrics.json").write_text(json.dumps(results, indent=2, allow_nan=False) + "\n")
    report.write(args.output, results)


if __name__ == "__main__":
    main()
