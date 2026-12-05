"""Object silhouettes, no-click subject intent and additional Sky holdouts."""
import json
from contextlib import contextmanager
from tempfile import TemporaryDirectory
from pathlib import Path
from time import perf_counter

import cv2
import numpy as np
from PIL import Image, ImageDraw

from sources import proxy, read
from candidates import Biref, PersonEfficient, auto_grabcut
from prepare import checked
from refine import ev, full_refine
from trial import (BASELINES, HERE, TIMING, clicked, crop, digest, display_alpha, fraction,
                   hashed_files, iou, load_method, memory, ms, overlay, panel,
                   platform_identifier, receipt)


def xy(point, proxy_size, source_size):
    return tuple(int(np.rint((i+.5)*s/p-.5)) for i, p, s in zip(point, proxy_size, source_size))


def boxxy(box, proxy_size, source_size):
    return tuple(int(np.rint(i*s/p)) for i,p,s in zip(box, proxy_size*2, source_size*2))


def native_crop(point, proxy_size, source_size, ww=360, hh=270):
    x, y = xy(point, proxy_size, source_size)
    w, h = source_size
    x0, y0 = max(0, min(x-ww//2, w-ww)), max(0, min(y-hh//2, h-hh))
    return x0, y0, min(w,x0+ww), min(h,y0+hh)


def native_label(rgb, case, thumb, full):
    label = Image.new("1", full.size)
    points = [xy(point, thumb.size, full.size) for point in case["outline"]]
    ImageDraw.Draw(label).polygon(points, fill=1)
    hard = np.asarray(label).copy()
    if settings := case.get("source_dark_cut"):
        limit = int(settings["until_y"] * full.height / thumb.height)
        gray = cv2.cvtColor(rgb[:limit], cv2.COLOR_RGB2GRAY)
        hard[:limit] &= gray <= settings["luma_max"]
    return hard


def narrow_band(hard, radius):
    mat = np.ones((2*radius+1, 2*radius+1), np.uint8)
    mask = hard.view(np.uint8)
    return (cv2.dilate(mask, mat) != cv2.erode(mask, mat))


def edge_iou(gt, result, band):
    return iou(gt[band], result[band])


def persist_roundtrip(alpha, out):
    """Simulate independent consumers, without re-running inference."""
    with TemporaryDirectory(dir=out) as scratch:
        path = Path(scratch) / "accepted.png"
        Image.fromarray(alpha).save(path)
        hashes = []
        import hashlib
        for _ in range(2):
            with Image.open(path) as state:
                reopened = np.asarray(state, dtype="<u2")
                hashes.append(hashlib.sha256(memoryview(reopened).cast("B")).hexdigest())
        original = hashlib.sha256(memoryview(alpha.astype("<u2", copy=False)).cast("B")).hexdigest()
        return {"stored_coverage_sha256": original, "matches_both_reopens": hashes == [original]*2,
                "lossless_png_bytes": path.stat().st_size,
                "note":"Lab reader twice; no app reopen or export path was exercised"}


def gather_source(args, item):
    start = perf_counter()
    path = args.photos / item["source"]
    img = read(path)
    thumb = proxy(img)
    prep = ms(start)
    sha = digest(path)
    return img, thumb, {"source": item["source"], "source_sha256": sha,
                        "native": img.size, "proxy": thumb.size, "sdr_decode_proxy_ms": prep,
                        "intent": item["intent"]}


def write_results(args, results):
    receipt(args.output, f"{args.trial}-results", {
        "case": hashed_files(["cases.json"]), "timing": TIMING,
        "machine": platform_identifier(), "working_set": memory(), "results": results,
    })


def object_trials(args, cases, gates):
    methods = [args.method] if args.method else ["sam-tiny", "efficient-ti", "grabcut"]
    engines = {method: load_method(method) for method in methods}
    results = {}
    for c in cases:
        print(f"object {c['id']}", flush=True)
        full, thumb, source = gather_source(args, c)
        assert list(thumb.size) == c["proxy"] and len(c["clicks"]) == gates["max_clicks"]
        rgb = np.asarray(full)
        hard = native_label(rgb, c, thumb, full)
        band = narrow_band(hard, int(np.ceil(2*full.width/thumb.width)))
        boxes = {name: native_crop(coord, thumb.size, full.size) for name, coord in c["crops"].items()}
        source_fit = np.asarray(thumb)
        truth_fit = cv2.resize(hard.view(np.uint8), thumb.size, interpolation=cv2.INTER_NEAREST).astype(bool)
        fit = [("Source", source_fit), ("Hand-label", overlay(source_fit, display_alpha(truth_fit)))]
        gallery = {name: [[("Source  |  100%", crop(rgb, rect)),
                          ("Hand-label  |  100%", overlay(crop(rgb, rect), display_alpha(crop(hard, rect))))]]
                   for name, rect in boxes.items()}
        records = {}
        for method, (engine, setup) in engines.items():
            records[method] = {"setup": setup, "steps": []}
            for mask, step in clicked(engine, thumb, c["clicks"], c["box"]):
                t0 = perf_counter()
                alpha = full_refine(rgb, mask)
                step["refine_ms"] = ms(t0)
                step["final_ms"] = round(step["encode_ms"] + step["proposal_ms"] + step["refine_ms"], 2)
                judged = alpha >= 32768
                step["iou"] = iou(hard, judged)
                step["narrow_boundary_iou"] = edge_iou(hard, judged, band)
                records[method]["steps"].append(step)
                del judged
                if step["click"] < gates["max_clicks"]:
                    del alpha
            print(f"  {method} final IoU {records[method]['steps'][-1]['iou']}", flush=True)
            fit.append((method, overlay(source_fit, display_alpha(mask))))
            records[method]["crops"] = {
                name: {"iou":iou(crop(hard,rect), crop(alpha,rect)>=32768),
                       "recall_percent":fraction(crop(alpha,rect)>=32768, crop(hard,rect))}
                for name, rect in boxes.items()
            }
            if c["id"] == "zebra":
                records[method]["persistence"] = persist_roundtrip(alpha, args.output)
            for name, rect in boxes.items():
                source_cut, a = crop(rgb, rect), crop(alpha, rect)
                gallery[name].append([(method+" | overlay", overlay(source_cut,a)),
                                      (method+" | +2 EV", ev(source_cut,a,+2)),
                                      (method+" | -2 EV", ev(source_cut,a,-2))])
            del alpha
        if not args.no_gallery:
            panel(args.output, f"object-{c['id']}-fit", [fit[:2],fit[2:]], c["intent"], fit=(435,330))
            for name, rows in gallery.items():
                panel(args.output, f"object-{c['id']}-{name}-native", rows, c["intent"])
        results[c["id"]] = {"source":source, "records":records}
        write_results(args, results)


def anchors(mask, points, radius):
    h, w = mask.shape
    scores = []
    for fx, fy in points:
        x, y = int(fx*w), int(fy*h)
        yy, xx = np.ogrid[-radius:radius+1,-radius:radius+1]
        disc = ((xx*xx+yy*yy) <= radius*radius)
        sample = mask[y-radius:y+radius+1,x-radius:x+radius+1]
        assert disc.shape == sample.shape
        scores.append(float(sample[disc].mean()))
    return scores


@contextmanager
def subject_method(name):
    start = perf_counter()
    if name == "birefnet-lite":
        checked("birefnet_lite.onnx")
        engine = Biref()
        predictor = engine.predict
    elif name == "person-box-efficient":
        for artifact in ("yolox_nano.onnx", "efficient_sam_vitt_encoder.onnx", "efficient_sam_vitt_decoder.onnx"):
            checked(artifact)
        engine = PersonEfficient()
        predictor = engine.predict
    elif name == "auto-grabcut":
        engine = None
        predictor = auto_grabcut
    else:
        raise ValueError(name)
    yield engine, predictor, ms(start)


def subject_trials(args, cases, gates):
    methods = [args.method] if args.method else ["birefnet-lite", "person-box-efficient", "auto-grabcut"]
    results, gallery, details = {c["id"]: {"records":{}} for c in cases}, {}, {}
    wants_crop = {"backlit-boy":(.685,.248),"pink-portrait":(.549,.34),"drink":(.508,.267),
                  "hibiscus":(.61,.652),"lighthouse":(.372,.4),"dog":(.59,.2)}
    for method in methods:
        with subject_method(method) as (engine, predictor, setup_ms):
            for c in cases:
                cid = c["id"]
                print(f"subject {method} {cid}", flush=True)
                full, thumb, source = gather_source(args,c)
                results[cid]["source"] = source
                t0 = perf_counter()
                mask = predictor(thumb)
                proposal_ms = ms(t0)
                binary = mask >= .5
                radius = max(2, int(c.get("radius", .012)*min(thumb.size)))
                p = anchors(binary, c["positive"], radius)
                n = anchors(binary, c["negative"], radius)
                hit = (sum(v >= .5 for v in p)/len(p) >= gates["subject_positive_fraction"] and
                       sum(v >= .5 for v in n)/len(n) <= gates["subject_negative_fraction"])
                records = results[cid]["records"]
                records[method] = {"verify_and_load_ms": setup_ms, "proposal_ms":proposal_ms,
                                   "hit":hit, "positive_disc_coverage":p, "negative_disc_coverage":n,
                                   "detect_box":getattr(engine, "box", None)}
                rgb, fit = np.asarray(full), np.asarray(thumb)
                if cid not in gallery:
                    gallery[cid] = [("Source",fit)]
                gallery[cid].append((method + (" | hit" if hit else " | MISS"), overlay(fit,display_alpha(mask))))
                if cid in wants_crop:
                    tip = tuple(int(f*d) for f,d in zip(wants_crop[cid], thumb.size))
                    rect = native_crop(tip, thumb.size, full.size, 320, 240)
                    t0 = perf_counter()
                    alpha = full_refine(rgb, mask)
                    records[method]["native_refine_ms"] = ms(t0)
                    a, cut = crop(alpha,rect),crop(rgb,rect)
                    if cid not in details:
                        details[cid] = [[("Source  |  100%",cut.copy())]]
                    details[cid].append([(method+" | overlay",overlay(cut,a)),
                                         (method+" | +2 EV",ev(cut,a,2)),(method+" | -2 EV",ev(cut,a,-2))])
                    del alpha
                write_results(args, results)
        del engine, predictor
    if not args.no_gallery:
        for cid, rows in gallery.items():
            panel(args.output,f"subject-{cid}-fit",[rows],results[cid]["source"]["intent"],fit=(345,260))
        for cid, rows in details.items():
            panel(args.output,f"subject-{cid}-native",rows,results[cid]["source"]["intent"])


def sky_trials(args, cases):
    methods = [args.method] if args.method else list(BASELINES)
    results = {}
    for c in cases:
        cid = c["id"]
        print(f"sky {cid}",flush=True)
        full,thumb,source = gather_source(args,c)
        rgb,fit=np.asarray(full),np.asarray(thumb)
        gallery, details = [("Source", fit)], []
        no_sky = c.get("no_sky")
        if not no_sky:
            rect = native_crop(c["crop"], thumb.size, full.size, 520, 300)
            raw = crop(rgb, rect)
            details.append([("Source  |  100%",raw)])
        records={}
        for name in methods:
            load_method(name)  # Verifies pins; the read-only lab owns session creation.
            t0 = perf_counter()
            prob = BASELINES[name](thumb)
            proposal_ms = ms(t0)
            t0 = perf_counter()
            alpha = full_refine(rgb, prob)
            refined_ms = ms(t0)
            selected=alpha>=32768
            result = {"proposal_ms_including_lab_session":proposal_ms,"refine_ms":refined_ms,
                      "coverage_percent":round(100*selected.mean(),5)}
            if not no_sky:
                waters = [crop(selected,boxxy(box,thumb.size,full.size)) for box in c["water_regions"]]
                result["water_spill_percent"] = round(100*sum(np.count_nonzero(r) for r in waters)/sum(r.size for r in waters),5)
                if "open_sky_box" in c:
                    r=crop(selected,boxxy(c["open_sky_box"],thumb.size,full.size))
                    result["known_open_sky_recall_percent"]=round(100*r.mean(),5)
                if "sky_edge_box" in c:
                    s = boxxy(c["sky_edge_box"],thumb.size,full.size)
                    luminance = cv2.cvtColor(crop(rgb,s),cv2.COLOR_RGB2GRAY)
                    dark, light = luminance<=52, luminance>=87  # source-only, leave ambiguous pixels out
                    b = crop(selected,s)
                    result["branches_included_percent"] = fraction(b,dark)
                    result["open_sky_holes_selected_percent"] = fraction(b,light)
                a=crop(alpha,rect)
                details.append([(name+" | overlay",overlay(raw,a)),(name+" | +2 EV",ev(raw,a,2)),
                                (name+" | -2 EV",ev(raw,a,-2))])
            records[name]=result
            gallery.append((name,overlay(fit,display_alpha(prob))))
            del alpha, selected
        results[cid]={"source":source,"records":records}
        write_results(args,results)
        if not args.no_gallery:
            panel(args.output,f"sky-{cid}-fit",[gallery],c["intent"],fit=(365,290))
            if details:
                panel(args.output,f"sky-{cid}-native",details,c["intent"])


def extra_trial(args):
    c = json.loads((HERE / "cases.json").read_text(encoding="utf-8"))
    if args.trial == "object":
        object_trials(args,c["objects"],c["gates"])
    elif args.trial == "subject":
        subject_trials(args,c["subjects"],c["gates"])
    else:
        sky_trials(args,c["sky"])
