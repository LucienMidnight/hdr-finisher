"""Offline, CPU-only mask benchmark. No app or GPU is started."""
import argparse
import json
import os
from pathlib import Path
import platform
import sys
from threading import Event, Thread
from time import perf_counter

from sources import OUTPUT, PHOTO_ROOT, ROOT, proxy, read

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageOps
import psutil

from candidates import THREADS, Efficient, Sam, grabcut, horizon, hue, skywater
from prepare import MODELS, checked
from prepare_models import verify, digest
from refine import ev, extend_edges, full_refine
from run_mask import load_proxy

HERE = Path(__file__).resolve().parent
TIMING = "measured under concurrent load, indicative only"
BASELINES = {"skywater": skywater, "horizon": horizon, "hue-luma": hue}
SKY_METHODS = ["b3-original-ti", "efficient-ti", "sam-tiny", "grabcut", *BASELINES]


def ms(t0):
    return round((perf_counter() - t0) * 1000, 2)


def receipt(out, stem, content):
    dest = out / f"{stem}.json"
    dest.write_text(json.dumps(content, indent=2) + "\n", encoding="utf-8")


def hashed_files(files):
    return {name: digest(HERE / name) for name in files}


def iou(gt, found):
    denom = np.count_nonzero(gt | found)
    return round(np.count_nonzero(gt & found) / denom, 6) if denom else None


def fraction(found, target):
    denom = np.count_nonzero(target)
    return round(100*np.count_nonzero(found & target)/denom, 5) if denom else None


def overlay(rgb, alpha):
    mix = alpha.astype(np.float32)[..., None] * (.35 / 65535)
    return np.rint(rgb * (1-mix) + np.array([255, 82, 64], np.float32) * mix).astype(np.uint8)


def display_alpha(mask):
    return np.rint(mask.astype(np.float32)*65535).astype(np.uint16)


def panel(out, name, rows, title=None, fit=None):
    """Small labelled gallery, or 1:1 source pixels when no fit is supplied."""
    rows = [[(label, data if isinstance(data, Image.Image) else Image.fromarray(data))
             for label, data in row] for row in rows]
    if fit:
        rows = [[(label, ImageOps.contain(data, fit)) for label, data in row] for row in rows]
    gap, caption = 10, 24
    widths = [sum(img.width for _, img in row) + gap*(len(row)+1) for row in rows]
    heights = [max(img.height for _, img in row) + caption + gap for row in rows]
    sheet = Image.new("RGB", (max(widths), sum(heights) + gap + (25 if title else 0)), "#191f29")
    draw = ImageDraw.Draw(sheet)
    y = gap
    if title:
        draw.text((gap, y), title, fill="white")
        y += 25
    for row, h in zip(rows, heights):
        x = gap
        for label, img in row:
            draw.text((x+1, y+2), label, fill="#e4e9f5")
            sheet.paste(img, (x, y+caption))
            x += img.width + gap
        y += h
    sheet.save(out / f"{name}.jpg", quality=94, subsampling=0)


def crop(array, xyxy):
    x, y, x1, y1 = xyxy
    return array[y:y1, x:x1]


def stripe_from_source(case, rgb):
    """Native labels independent of every candidate mask and score."""
    w, h = case["source_size"]
    x = np.arange(w)
    y0, y1 = case["band_y"]

    def line(key):
        values = case[f"{key}_y"]
        xs = np.minimum(np.arange(len(values)) * case[f"{key}_x_step"], w-1)
        assert xs[-1] == w-1
        return np.rint(np.interp(x, xs, values)).astype(int)

    sky_guess = line("skyline")
    gray = cv2.cvtColor(rgb[y0:y1], cv2.COLOR_RGB2GRAY).astype(np.float32)
    gray = cv2.GaussianBlur(gray, (0, 0), 2, 1.2)
    differences = gray[:-4] - gray[4:]
    ys = (sky_guess - y0)[None, :] + np.arange(-15, 16)[:, None]
    strength = differences[ys-2, x] - np.abs(ys - (sky_guess - y0))*.13
    choice = strength.argmax(axis=0)
    sky = np.where(strength[choice, x] >= 4, ys[choice, x] + y0, sky_guess)
    shore = line("shoreline")
    xx, yy = zip(*case["headland_shore"])
    use = (x >= xx[0]) & (x <= xx[-1])
    shore[use] = np.interp(x[use], xx, yy).astype(int)
    xx, yy = zip(*case["foreground_top"])
    foreground = np.interp(x, xx, yy, left=y1, right=y1)
    band_y = np.arange(y0, y1)[:, None]
    water = (band_y >= shore + 12) & (band_y < np.where(foreground == y1, y1, foreground - 12))
    return sky, water, (band_y < sky)


def run_quantiles(values):
    values = sorted(map(int, values))
    return {"rays": len(values), "p95_px": int(np.percentile(values, 95)) if values else 0,
            "max_px": max(values, default=0)}


def border_metrics(found, sky_y, width):
    h, w = found.shape
    fields = {"top": found[:width], "bottom": found[-width:][::-1],
              "left": found[:, :width].T, "right": found[:, -width:][:, ::-1].T}
    truth = {"top": np.ones_like(fields["top"]), "bottom": np.zeros_like(fields["bottom"]),
             "left": np.arange(h)[None, :] < sky_y[:width, None],
             "right": np.arange(h)[None, :] < sky_y[-width:][::-1, None]}
    result = {}
    for side, actual in fields.items():
        expected = truth[side]
        hit_rays = expected[0] & ~actual[0]
        contiguous = ((~actual & expected).cumprod(axis=0)).sum(axis=0)
        result[side] = {
            "missing_sky_px": int(np.count_nonzero(expected & ~actual)),
            "extra_non_sky_px": int(np.count_nonzero(~expected & actual)),
            "border_sky_px": int(np.count_nonzero(expected)),
            **run_quantiles(contiguous[hit_rays]),
            "cap_px": width,
            "rays_capped": int(np.count_nonzero(contiguous == width)),
        }
    return result


def drone_metrics(case, alpha, labels):
    sky_y, water, target = labels
    y0, y1 = case["band_y"]
    x0, cy0, x1, cy1 = case["b3_crop"]
    hard = alpha >= 32768
    band = hard[y0:y1]
    non_sky_non_water = ~(target | water)
    cy = slice(cy0-y0, cy1-y0)
    xs = slice(x0, x1)
    return {"band_iou": iou(target, band), "water_spill_percent": fraction(band, water),
            "band_water_px": int(np.count_nonzero(water)),
            "b3_crop": {"iou": iou(target[cy, xs], band[cy, xs]),
                        "water_spill_percent": fraction(band[cy, xs], water[cy, xs]),
                        "non_sky_non_water_spill_percent": fraction(band[cy, xs], non_sky_non_water[cy, xs]),
                        "water_px": int(np.count_nonzero(water[cy, xs]))},
            "border": border_metrics(hard, sky_y, case["border_width"])}


def native_gallery_state(rgb, proxy_image, alpha, boxes):
    # Reduce uint16 coverage before creating display overlays.
    scaled = Image.fromarray(alpha.astype(np.float32)).resize(proxy_image.size, Image.Resampling.BILINEAR)
    proxy_a = np.rint(np.asarray(scaled)).astype(np.uint16)
    fit = np.asarray(proxy_image)
    pieces = {}
    for name, rect in boxes.items():
        cut, a = crop(rgb, rect), crop(alpha, rect)
        pieces[name] = tuple(Image.fromarray(p.copy()) for p in (overlay(cut, a), ev(cut,a,2), ev(cut,a,-2)))
    return overlay(fit, proxy_a), pieces


def load_method(method):
    start = perf_counter()
    if method in {"sam-tiny", "efficient-ti", "b3-original-ti"}:
        if method == "sam-tiny":
            verify(MODELS.parent / "sam", "sam")
        elif method == "efficient-ti":
            checked("efficient_sam_vitt_encoder.onnx")
            checked("efficient_sam_vitt_decoder.onnx")
        else:
            checked("efficient_sam_vitt.onnx")
        verified = perf_counter()
        model = Sam() if method == "sam-tiny" else Efficient(method == "b3-original-ti")
        return model, {"load_session_ms": ms(verified), "verify_ms": round(1000*(verified-start), 2)}
    if method == "skywater":
        verify(MODELS.parent / "sky", "sky")
    return None, {"verify_ms": ms(start)}


def clicked(model, image, points, box):
    t0 = perf_counter()
    if model is not None:
        model.encode(image)
    encode_ms = ms(t0)
    for i in range(1, len(points)+1):
        t0 = perf_counter()
        prefix = points[:i]
        mask = model.predict(prefix) if model is not None else grabcut(image, box, prefix)
        yield mask, {"click": i, "proposal_ms": ms(t0), "encode_ms": encode_ms if i == 1 else 0,
                     "model_score": getattr(model, "score", None)}


def drone_trial(args):
    case = json.loads((HERE / "drone.json").read_text(encoding="utf-8"))
    out = args.output
    path = args.photos / case["source"]
    assert digest(path) == case["sha256"], "Drone source identity differs from pinned B3 source"
    source = read(path)
    thumb, source_size, colour = load_proxy(path)
    assert list(thumb.size) == case["proxy_size"] and list(source_size) == case["source_size"]
    rgb = np.asarray(source)
    original_evidence = ROOT / "docs/technical/research/next-version-2026-11-13/b3-edge-crop.png"
    historical_source = np.asarray(Image.open(original_evidence).convert("RGB"))[20:260, :480]
    assert np.array_equal(crop(rgb, case["b3_crop"]), historical_source), "Native B3 source crop no longer matches"
    labels = stripe_from_source(case, rgb)
    methods = [args.method] if args.method else SKY_METHODS
    boxes = {"b3": case["b3_crop"], **case["native_crops"]}
    results, views = {}, {}
    for name in methods:
        assert name in SKY_METHODS, name
        print(f"drone {name}", flush=True)
        model, setup = load_method(name)
        if name in BASELINES:
            t0 = perf_counter()
            mask = BASELINES[name](thumb)
            steps = [{"proposal_ms": ms(t0)}]
        else:
            steps = []
            for mask, step in clicked(model, thumb, case["clicks"], case["grabcut_box"]):
                start = perf_counter()
                alpha = full_refine(rgb, mask)
                step["refine_ms"] = ms(start)
                step["final_ms"] = round(step["encode_ms"] + step["proposal_ms"] + step["refine_ms"], 2)
                steps.append(step)
                del alpha
        del model
        raw = full_refine(rgb, mask, radius=0)
        unmanaged = drone_metrics(case, raw, labels)
        del raw
        t0 = perf_counter()
        alpha = full_refine(rgb, mask)
        refine_ms = ms(t0)
        before = drone_metrics(case, alpha, labels)
        t0 = perf_counter()
        settings = case["border_trials"]
        filled = extend_edges(alpha, rgb, settings["depth_px"], settings["strong_run_px"], settings["max_rgb_delta_8bit"])
        fill_ms = ms(t0)
        after = drone_metrics(case, alpha, labels)
        views[name] = native_gallery_state(rgb, thumb, alpha, boxes)
        results[name] = {"setup": setup, "steps": steps, "native_refine_ms": refine_ms,
                         "border_try_ms": fill_ms, "border_fill_pixels": filled,
                         "bilinear": unmanaged, "guided": before, "guided_border_try": after}
        del alpha
        receipt(out, "drone-results", {"case": hashed_files(["drone.json"]), "timing": TIMING,
                                      "machine": platform_identifier(), "source_colour": colour,
                                      "historical_source_crop_pixel_exact": True,
                                      "working_set": memory(), "results": results})
    if args.no_gallery:
        return
    pairs = [methods[i:i+3] for i in range(0, len(methods), 3)]
    panel(out, "drone-fit", [[("Source", thumb)]] +
          [[(name, views[name][0]) for name in row] for row in pairs],
          "DJI drone | corrected-border proposals, orange indicates selected sky", fit=(430, 315))
    for key, xyxy in boxes.items():
        raw_cut = crop(rgb, xyxy)
        panel(out, f"drone-{key}-native",
              [[("Original source", raw_cut)]] +
              [[(name + "  |  overlay", views[name][1][key][0]),
                (name + "  |  +2 EV", views[name][1][key][1]),
                (name + "  |  -2 EV", views[name][1][key][2])] for name in methods],
              f"1:1 source pixels   x={xyxy[0]}..{xyxy[2]-1}, y={xyxy[1]}..{xyxy[3]-1}")
    if {"efficient-ti", "sam-tiny", "skywater"} <= views.keys():
        panel(out, "drone-b3-first-look", [[("Source | 100%", crop(rgb, boxes["b3"]))] +
              [(label, views[name][1]["b3"][0]) for label, name in
               (("EfficientSAM-Ti","efficient-ti"),("SAM Tiny","sam-tiny"),("SkyWater-Seg","skywater"))]],
              "B3 at 100% | orange = selected, not necessarily sky")
    if {"skywater", "sam-tiny"} <= views.keys():
        names = ["skywater", "sam-tiny"]
        key = {}
        for index, where in enumerate(("horizon-left", "bridge", "right-hill")):
            order = names if index % 2 == 0 else names[::-1]
            key[where] = dict(zip(("A", "B"), order))
            panel(out, f"blind-{where}", [[(tag, views[name][1][where][1])
                  for tag, name in zip(("A", "B"), order)]])
        receipt(out, "blind-key", key)


def memory():
    stats = psutil.Process().memory_info()
    return {"rss_bytes": stats.rss, "peak_wset_bytes": getattr(stats, "peak_wset", None)}


def platform_identifier():
    return {"platform": platform.platform(), "processor": platform.processor(),
            "ort_cpu_threads": THREADS, "timing": TIMING}


def memory_guard(done, limit=7_500_000_000):
    """Stop only this offline process if an ONNX graph exceeds the lab budget."""
    process = psutil.Process()
    while not done.wait(.05):
        if process.memory_info().rss > limit:
            print(f"Mask experiment stopped at the {limit:,}-byte process memory guard.", file=sys.stderr, flush=True)
            os._exit(71)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("trial", choices=["drone", "object", "subject", "sky"])
    parser.add_argument("--photos", type=Path, default=PHOTO_ROOT)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--method")
    parser.add_argument("--no-gallery", action="store_true")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    stop = Event()
    Thread(target=memory_guard, args=(stop,), daemon=True).start()
    try:
        if args.trial == "drone":
            drone_trial(args)
        else:
            from other_trials import extra_trial
            extra_trial(args)
    finally:
        stop.set()


if __name__ == "__main__":
    main()
