"""Quick Step 6b: best-grain on the confidence AHD vote, Sony blue S only.

`frozen` keeps the stock-AHD noise model and Evenness fit (Denoise works as
hard as today); `refit` measures noise again on the quieter demosaic.
Offline CPU only, one RAW, nothing in the app changes.
"""

import gc
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / p) for p in ("step6-best-stack", "step5-ahd", "step1b-chroma-coarse")]
from stack import CURRENT, DXO, EV0, GRAIN, SMOOTH_CONTROLS, diag, grain3, np, split, step1, synthesize, cv2
import ahd
from review_page import add_sheet
from sheet import letter_colour

rawpy = step1.rawpy
NAME, AREA, KEY = "DSC00786.ARW", "D3", "786-blueS"
INSET = np.s_[142:296, 115:278]
FROZEN, REFIT = "best-grain+ahd-frozen", "best-grain+ahd-refit"
S_CUR, S_BEST, S_FROZEN = "cur-clean-grain-steve", "best-grain-steve", "best-grain-steve+ahd-frozen"


def lift(rgb, target=.14):
    return float(np.log2(target / max(.00005, float(np.median(rgb @ split.LUMA)))))


def main():
    root, cb = step1.ROOT, step1.CB
    photos, refs = root.parent / "Photos/HDR Test Images", root.parent / "Photos/DxO References"
    out = cb / "output/review/high-iso-denoise/step6b-frozen-ahd"
    out.mkdir(parents=True, exist_ok=True)
    cv2.setNumThreads(1)
    areas = json.loads((cb / "tools/denoise_eval/steve-areas-2026-11-18.json").read_text())["photos"][NAME]
    rect = step1.rect_for({a["id"]: a for a in areas}, AREA)
    handoff = json.loads((root.parent / "ai-handoff-2026-12-06-denoise/astra-work/targets.json").read_text())
    reg = handoff[NAME]
    dx, dy = reg.get("offset") or reg["local_registrations"][AREA]["used"]
    x, y, w, h = rect
    target = diag.Reference(next(refs.glob("DSC00786*xd3*"))).read(x + dx, y + dy, w, h)
    result = {"sheets": [], "rect": rect}
    p = {}
    with TemporaryDirectory(prefix="cpu-", dir=out) as tmp:
        step1.config.APP_DATA_DIR = Path(tmp)
        libs = ahd.build(Path(tmp))
        with rawpy.imread(str(photos / NAME)) as raw:
            meta, noise, _ = ahd.prepare(raw)
            stock_frame = ahd.develop(raw, rawpy, meta, None)
            model = step1.ad.estimate_adaptive_model(stock_frame, workers=1)
            cur = step1.Variant(step1.DEFAULT, model, step1.baseline_fit(stock_frame, model, step1.DEFAULT))
            smooth = step1.Variant(SMOOTH_CONTROLS, model)
            steve = step1.Variant(step1.STEVE, model, step1.baseline_fit(stock_frame, model, step1.STEVE))
            p[CURRENT] = step1.render(stock_frame, rect, cur)
            p[EV0] = step1.render(stock_frame, rect, smooth)
            p[GRAIN] = synthesize(smooth, stock_frame, rect, safe=False)[0][GRAIN]
            p[S_CUR] = step1.render(stock_frame, rect, steve)
            p[S_BEST] = synthesize(steve, stock_frame, rect, safe=False)[0][GRAIN]
            del stock_frame
            gc.collect()
            print("stock done", flush=True)
            conf_frame = ahd.develop(raw, rawpy, meta, ahd.bind(libs[ahd.CONFIDENCE], noise))
        refit_model = step1.ad.estimate_adaptive_model(conf_frame, workers=1)
        p[FROZEN] = synthesize(smooth, conf_frame, rect, safe=False)[0][GRAIN]
        p[REFIT] = synthesize(step1.Variant(SMOOTH_CONTROLS, refit_model), conf_frame, rect, safe=False)[0][GRAIN]
        p[S_FROZEN] = synthesize(steve, conf_frame, rect, safe=False)[0][GRAIN]
        result["noise_model"] = {"stock": model.as_dict(), "confidence_refit": refit_model.as_dict()}
        del conf_frame
        gc.collect()

    main_keys = (CURRENT, EV0, GRAIN, FROZEN, REFIT)
    ev, ref_ev = lift(p[CURRENT]), lift(target)
    s_ev = lift(p[S_CUR])
    views = {k: p[k] for k in main_keys}
    result["scene"] = {k: diag.noise_metrics(v) for k, v in (views | {DXO: target}).items()}
    result["detail_vs_ev0"] = diag.detail_metrics(target, p[EV0], views)
    result["colour_edges_vs_ev0"] = letter_colour(views, ev, True)
    pair = {k: p[k] for k in (S_CUR, S_BEST, S_FROZEN)}
    result["steve"] = {"scene": {k: diag.noise_metrics(v) for k, v in pair.items()},
                       "detail_vs_steve_current": diag.detail_metrics(target, p[S_CUR], pair),
                       "colour_edges_vs_steve_current": letter_colour({EV0: p[S_CUR], **pair}, s_ev, True)}

    pix = [(k, diag.pixel_bytes(v, ev)) for k, v in views.items()] + [(DXO, diag.pixel_bytes(target, ref_ev))]
    add_sheet(out, result, NAME, KEY, pix, ev, ref_ev, zoom=100)
    add_sheet(out, result, NAME, KEY, [(k, v[INSET]) for k, v in pix], ev, ref_ev, zoom=305)
    spix = [(k, diag.pixel_bytes(v, s_ev)) for k, v in pair.items()] + [(DXO, diag.pixel_bytes(target, ref_ev))]
    add_sheet(out, result, NAME, KEY + "-steve", [(k, v[INSET]) for k, v in spix], s_ev, ref_ev, zoom=305)
    (out / "metrics.json").write_text(json.dumps(result, indent=2, allow_nan=False, default=float) + "\n")
    print("wrote", out, flush=True)


if __name__ == "__main__":
    main()
