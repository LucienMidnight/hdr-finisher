"""Step 8 offline native crop render and score runner. No GPU or app changes."""

import argparse
import ctypes
import gc
import json
import os
from pathlib import Path
import resource
import subprocess
import sys
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / folder) for folder in ("step6-best-stack", "step5-ahd")]
for name in ("OPENBLAS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS", "OMP_NUM_THREADS"):
    os.environ[name] = "1"

import ahd
import bayer
import chroma
import metrics
from run_stack import INSETS, lift_for
from review_page import add_sheet
from sheet import SKIN_REGIONS, letter_colour, skin
from stack import DXO, GRAIN, SMOOTH_CONTROLS, cv2, diag, grain3, np, split, step1, synthesize

LUMA, OPP = split.LUMA, split.CHROMA
FROZEN, NLM, BAYES = "best-grain+ahd-frozen", "bayer-nlm", "bayer-nlbayes"
WIDE, TEXTURE = "bayer-best+wide-chroma", "bayer-best+wide-chroma+grain"
FLATS = ("786-darkbody", "0790-shadow", "5293-booth")
CROPS = {
    "DSC00786.ARW": {"S1": "786-darkbody", "D3": "786-blueS"},
    "IMG_0790.CR2": {"S1": "0790-shadow"},
    "DSC05293.ARW": {"S1": "5293-booth"},
    "DSC05622.ARW": {"D1": "5622-cheek"},
}
COLUMNS = GRAIN, FROZEN, NLM, BAYES, WIDE, TEXTURE, DXO
# Pad before filtering, including the two guided-filter windows. This
# is a crop experiment, not a proposed production tile halo.
MARGIN = 368
MACHINE = "MacBook Neo (A18 Pro)"


def floating_confidence(directory, confidence):
    path, lib = directory / "float-confidence.c", directory / "float-confidence.so"
    source = (directory / (ahd.CONFIDENCE + ".c")).read_text(encoding="utf-8")
    # Keep quantized Lab voting, CFA and confidence rule. Interpolation in
    # integer DN would create a phase bias even when the patch result is float.
    path.write_text(source.replace("floorf(", "(float)("), encoding="utf-8")
    subprocess.run(["cc", "-O3", "-std=c11", "-ffp-contract=off", "-shared", "-fPIC", str(path),
                    "-o", str(lib), "-lm"], check=True)
    fn = ctypes.CDLL(str(lib)).signed_ahd
    fn.argtypes, fn.restype = confidence.argtypes, confidence.restype
    return fn


def pack_crop(sensor, rect, meta):
    x, y, w, h = rect
    # Keep absolute Bayer and guided-filter lattice phase. Curated Bayer
    # frames may have an odd trailing sensor pixel.
    hh, ww = (n//8*8 for n in sensor.shape)
    top, left = max(0, (y-MARGIN)//8*8), max(0, (x-MARGIN)//8*8)
    bottom = min(hh, (y+h+MARGIN+7)//8*8)
    right = min(ww, (x+w+MARGIN+7)//8*8)
    block = sensor[top:bottom, left:right].astype(np.float32)
    packed = bayer.pack(block)
    packed -= meta.raw_black_level[meta.raw_pattern].ravel().astype(np.float32)
    return packed, np.s_[y-top:y-top+h, x-left:x-left+w]


def to_rgb(packed, meta, matrix, fn):
    signed = bayer.unpack(packed)
    cfa = np.ascontiguousarray(meta.raw_channel_to_rgb[meta.raw_pattern], dtype=np.int32)
    out = np.empty((*signed.shape, 3), dtype=np.float32)
    rc = fn(signed, *signed.shape, cfa, matrix, out)
    if rc:
        raise RuntimeError(f"Confidence AHD failed ({rc})")
    normalized = ahd.raw_import._normalize_camera_rgb_float32(out, meta)
    return ahd.raw_import._camera_rgb_to_acescg_float32(normalized, meta)


def photo(args, name, keys, areas, reg, conf, float_conf):
    print(name, flush=True)
    out = {}
    areas = {a["id"]: a for a in areas}
    ref = diag.Reference(next(args.refs.glob(f"{Path(name).stem}*xd3*")))
    with step1.rawpy.imread(str(args.photos / name)) as raw:
        meta, noise, _ = ahd.prepare(raw)
        matrix = ahd.raw_import._ahd_lab_matrix(raw)
        stock = ahd.develop(raw, step1.rawpy, meta)
        model = step1.ad.estimate_adaptive_model(stock, workers=1)
        current = step1.Variant(step1.DEFAULT, model, step1.baseline_fit(stock, model, step1.DEFAULT))
        smooth = step1.Variant(SMOOTH_CONTROLS, model)
        for area, key in keys.items():
            rect = step1.rect_for(areas, area)
            x, y, w, h = rect
            dx, dy = reg.get("offset") or reg["local_registrations"][area]["used"]
            target = ref.read(x+dx, y+dy, w, h)
            goal = .09 if key in FLATS else .14
            # EXACT Step 6 display lift against the current control, not
            # independently lifted candidates.
            ev = lift_for(step1.render(stock, rect, current), goal)
            base, sec = step1.timed(synthesize, smooth, stock, rect, safe=False)
            out[key] = {"rect": rect, "registration": [dx,dy], "ev": ev,
                        "ref_ev": lift_for(target, goal), "views": {GRAIN: base[0][GRAIN], DXO: target},
                        "times": {GRAIN: sec}, "unit_grain": grain3.delta(
                            rect, 3, grain3.local_sigma(stock, rect, model), 1.0)}
        del stock
        gc.collect()
        confidence = ahd.bind(conf, noise)
        frozen = ahd.develop(raw, step1.rawpy, meta, confidence)
        for row in out.values():
            base, seconds = step1.timed(synthesize, smooth, frozen, row["rect"], safe=False)
            row["views"][FROZEN], row["times"][FROZEN] = base[0][GRAIN], seconds
        del frozen
        gc.collect()
        fconf = ahd.bind(float_conf, noise)
        for key, row in out.items():
            print(" ", key, "patch filtering", flush=True)
            packed, core = pack_crop(raw.raw_image_visible, row["rect"], meta)
            row["packed_shape"] = packed.shape
            row["wide"], row["wide_times"] = {}, {}
            for label, method in ((NLM, bayer.nlm), (BAYES, bayer.nlbayes)):
                denoised, sec = step1.timed(method, packed, noise)
                cfa = meta.raw_channel_to_rgb[meta.raw_pattern]
                green = np.flatnonzero(cfa.ravel() == 1)
                denoised, reconcile = step1.timed(bayer.reconcile_greens, denoised, noise, green)
                rgb, demosaic = step1.timed(to_rgb, denoised, meta, matrix, fconf)
                row["views"][label], row["times"][label] = rgb[core].copy(), sec + reconcile + demosaic
                filtered, post = step1.timed(chroma.wide_chroma, rgb, LUMA, OPP)
                row["wide"][label] = filtered[0][core].copy()
                row["wide_times"][label] = post
                print(f"    {label} {sec+reconcile+demosaic:.2f}s (+{post:.2f}s chroma)", flush=True)
    return out


def equal_grain(base, ref, unit, mask):
    """Fit fine Y RMS, including the cross term with the fixed grain field."""
    y, dy = base @ LUMA, ref @ LUMA
    exposure = float(np.median(y[mask])/np.median(dy[mask]))
    fine = lambda v: (v - chroma.blur(v, 2))[mask].astype(np.float64)
    a, b = fine(y), fine(unit)
    target = metrics.rms(fine(dy)) * exposure
    cross = float(np.mean(a*b))
    gap = target**2 - float(np.mean(a*a))
    power = float(np.mean(b*b))
    amount = (np.sqrt(cross*cross + power*gap)-cross)/power if gap > 0 else 0.
    return float(amount), {"target_fine_y_scene": target, "base_fine_y_scene": metrics.rms(a)}


def pixels_for(row, views):
    return {k: diag.pixel_bytes(v, row["ref_ev"] if k == DXO else row["ev"]) for k, v in views.items()}


def rank(rows):
    # Rank on ungrained noise-floor measurements, not detail or CPU.
    # Both versions get the same chroma pass. Target-normalize clump
    # fractions, chroma above XD3, and excess coarse Y. Texture is added
    # after selection, so passing a flat-looking ungrained CFS is not required.
    penalty = {k: [] for k in (NLM, BAYES)}
    for key in FLATS:
        row = rows[key]
        for k in penalty:
            views = {GRAIN: row["views"][GRAIN], DXO: row["views"][DXO], WIDE: row["wide"][k]}
            scores = metrics.score(views, pixels_for(row, views), LUMA, OPP)["scores"]
            s, d = scores[WIDE], scores[DXO]
            dark = max(0, s["dark"]["area_pct"]-d["dark"]["area_pct"])/.15
            bright = max(0, s["bright"]["area_pct"]-d["bright"]["area_pct"])/.25
            colour = np.mean([max(0, v-1)/.30 for v in s["csr"].values()])
            coarse = s["cfs"]*s["fine_y_rms_per_median_y"]/max(
                d["cfs"]*d["fine_y_rms_per_median_y"], 1e-15)
            penalty[k].append(float(dark+bright+colour+max(0, coarse-1)))
    return min(penalty, key=lambda k: np.mean(penalty[k])), penalty


def inset(key, shape):
    if key in INSETS:
        return INSETS[key]
    h, w = shape[:2]
    yy, xx = h//2, w//2
    if key in SKIN_REGIONS:
        x, y, r, b = SKIN_REGIONS[key]
        yy, xx = (y+b)//2, (x+r)//2
    yy, xx = min(h-77, max(77, yy)), min(w-82, max(81, xx))
    return np.s_[yy-77:yy+77, xx-81:xx+82]


def render(output, rows, winner, result):
    amounts = {}
    for key in FLATS:
        row = rows[key]
        lab = metrics.lab(diag.pixel_bytes(row["views"][DXO], row["ref_ev"]))
        mask = metrics.tile_mask(lab.shape[:2], metrics.reference_tiles(lab, 32))
        amounts[key] = equal_grain(row["wide"][winner], row["views"][DXO], row["unit_grain"], mask)
    for name, keys in CROPS.items():
        for key in keys.values():
            row = rows[key]
            base = row["wide"][winner]
            amount_key = key if key in amounts else "786-darkbody" if key == "786-blueS" else "5293-booth"
            amount, calibration = amounts[amount_key]
            result_rgb, grain_time = step1.timed(lambda: base + amount*row["unit_grain"][..., None])
            row["views"].update({WIDE: base, TEXTURE: result_rgb})
            views = {k: row["views"][k] for k in COLUMNS}
            pixels = pixels_for(row, views)
            scores = metrics.score(views, pixels, LUMA, OPP, mixed=key == "786-blueS")
            row["times"].update({WIDE: row["times"][winner]+row["wide_times"][winner]})
            row["times"][TEXTURE] = row["times"][WIDE]+grain_time
            rec = result["crops"][key] = {
                **scores, "rect": row["rect"], "dxo_registration_xy": row["registration"],
                "ev": row["ev"], "dxo_ev": row["ref_ev"], "time_s": row["times"],
                "packed_shape": row["packed_shape"], "both_chroma_times_s": row["wide_times"],
                "grain": {"amount": amount, "calibration_crop": amount_key, **calibration},
            }
            if key == "786-blueS":
                # Adjust only the reference to its own display lift.
                lifted = views | {DXO: views[DXO]*np.float32(2**(row["ref_ev"]-row["ev"]))}
                rec["letter"] = letter_colour({step1.EV0: views[GRAIN], **lifted}, row["ev"], True)
            if key == "5622-cheek":
                rec["skin"] = skin(views[GRAIN], {k:v for k,v in views.items() if k != DXO}, row["ev"], key)
                rec["skin_wide_vs_patch"] = skin(views[winner], {WIDE: base}, row["ev"], key)[WIDE]
            ev, ref_ev = row["ev"], row["ref_ev"]
            add_sheet(output, result, name, key, list(pixels.items()), ev, ref_ev, zoom=100)
            view = inset(key, pixels[DXO].shape)
            rec["inset_yx"] = [[s.start, s.stop] for s in view]
            add_sheet(output, result, name, key, [(k,v[view]) for k,v in pixels.items()], ev, ref_ev, zoom=305)


def main():
    root, cb = step1.ROOT, step1.CB
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photos", type=Path, default=root.parent / "Photos/HDR Test Images")
    parser.add_argument("--refs", type=Path, default=root.parent / "Photos/DxO References")
    parser.add_argument("--handoff", type=Path, default=root.parent / "ai-handoff-2026-12-06-denoise")
    parser.add_argument("--output", type=Path, default=cb / "output/review/high-iso-denoise/step8-bayer-patch")
    args = parser.parse_args()
    cv2.setNumThreads(1)
    args.output.mkdir(parents=True, exist_ok=True)
    areas = json.loads((cb / "tools/denoise_eval/steve-areas-2026-11-18.json").read_text(encoding="utf-8"))["photos"]
    targets = json.loads((args.handoff / "astra-work/targets.json").read_text(encoding="utf-8"))
    rows = {}
    with TemporaryDirectory(prefix="profile-", dir=args.output) as tmp:
        directory = Path(tmp)
        step1.config.APP_DATA_DIR = directory
        conf = ahd.build(directory)[ahd.CONFIDENCE]
        float_conf = floating_confidence(directory, conf)
        for name, keys in CROPS.items():
            rows.update(photo(args, name, keys, areas[name], targets[name], conf, float_conf))
    winner, penalty = rank(rows)
    result = {"machine": MACHINE, "patch_winner": winner, "ranking_penalty": penalty, "crops": {}, "sheets": []}
    render(args.output, rows, winner, result)
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    result["peak_rss_mib"] = rss / (1024**2 if sys.platform == "darwin" else 1024)
    (args.output/"metrics.json").write_text(json.dumps(result, indent=2, allow_nan=False, default=float)+"\n",
                                           encoding="utf-8")
    from patch_page import write
    write(args.output, result)


if __name__ == "__main__":
    main()
