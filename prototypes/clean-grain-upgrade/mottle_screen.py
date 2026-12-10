"""Common native crop screen for both colour mottle proposals.

Run with the project venv from any directory. Only the metrics JSON is saved.
"""
from pathlib import Path
import json
import os
import sys
from tempfile import TemporaryDirectory

import colour
import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "codebase/backend"), str(ROOT / "codebase"),
                str(ROOT / "prototypes/high-iso-denoise/step13-combined")]

from hdr_finisher import denoise_adaptive as ad, denoise_clean_split as split, denoise_grain as grain
from hdr_finisher import denoise_high_iso as hi, raw_import, raw_pixel_cleanup
from hdr_finisher.color import acescg_to_linear_srgb
from hdr_finisher.denoise_micro_grain import read_unfiltered_bayer
from hdr_finisher.import_defaults import RAW_CALIBRATION_EV
from hdr_finisher.models import RawImportSettings

from mottle_parity import broad_mottle
import metrics

from tools.lib.machine_settings import settings

# The High ISO offline tools predate these scripts and also import modules
# called "metrics" and "sheet". Import that suite in its own search context.
local_modules = {name: sys.modules.pop(name, None) for name in ("sheet", "metrics")}
local_dir = Path(__file__).resolve().parent
paths = sys.path[:]
try:
    sys.path[:] = [entry for entry in paths if Path(entry).resolve() != local_dir]
    import run_combined as cpu
finally:
    for name, module in local_modules.items():
        if module is not None:
            sys.modules[name] = module
    sys.path[:] = paths

HERE = ROOT / "codebase/output/review/clean-grain-upgrade/mottle"
PHOTOS = Path(settings()["photosRoot"]) / "HDR Test Images"
GAIN = np.float32(2 ** RAW_CALIBRATION_EV)
SETTINGS = RawImportSettings.model_validate({"lens": {"mode": "off"}})
CTL = ad.AdaptiveControls(method="clean_grain", amount=.60, color_noise=.75)
# For CN only, lock the visually approved subtractive `92538414` readings
# to the next lower whole percentage point. Keep the independent AW and
# the other CN crop targets at 80%.
CN_FLAT_CLOSURE = {"chair": (.74, .56), "table": (.67, .49), "seat": (.76, .51)}
BOXES = {
    "chair": ("DSC05293", 640, 4384, 240, 208),
    "table": ("DSC05293", 3120, 4624, 272, 224),
    "seat": ("DSC05293", 6048, 3616, 256, 224),
    "body": ("DSC00786", 3296, 320, 256, 224),
    "redT": ("DSC00786", 5320, 200, 512, 512),
    "s7": ("DSC00786", 4864, 2264, 416, 248),
    "logo": ("DSC00512", 2336, 1872, 248, 192),
    "cheek": ("DSC05622", 3920, 1576, 320, 240),
    "clean": ("DSC04375", 3200, 2200, 320, 240),
    "xtrans": ("DSCF6495", 1600, 1200, 512, 384),
}
cv2.setNumThreads(1)


def high_iso(src, meta, matrix, conf, model, rect):
    x, y, w, h = rect
    pad = 104
    packed, offsets = src.packed_region(((x-pad)//2, (y-pad)//2, (x+w+pad)//2, (y+h+pad)//2))
    if offsets is not None:
        packed -= offsets[:, None, :]
    green = tuple(np.flatnonzero(src.profile.cfa.ravel() == 1))
    _, result, _, _ = cpu.develop(packed, (green, meta, src.noise, matrix, conf), model)
    return GAIN * result[pad:pad+h, pad:pad+w]


def gauss(rgb, sigma):
    return cv2.GaussianBlur(rgb, (0, 0), sigma)


def joint_guided_b3(chroma, y_guide, c_guide, sigma_y, sigma_c, step, *, y_mult=3.5, y_rel=0.22, c_mult=4.2, c_rel=0.14):
    """Separable 5-tap B3 on chroma with joint luma + chroma edge barrier (stops at ROG logo & Blue S/Red T*, passes shadow mottle)."""
    vals = chroma.copy()
    sy = np.maximum(y_mult * sigma_y + y_rel * np.maximum(y_guide, 0.0), 1e-6)
    c_mag = np.hypot(c_guide[..., 0], c_guide[..., 1])
    sc = np.maximum(c_mult * sigma_c + c_rel * c_mag, 1e-6)
    h, w = vals.shape[:2]
    for axis in (1, 0):
        out = np.zeros_like(vals)
        wsum = np.zeros((h, w), dtype=np.float32)
        size = w if axis == 1 else h
        pos = np.arange(size)
        for offset, w_sp in zip((-2, -1, 0, 1, 2), ad.B3):
            q = np.abs(pos + offset * step)
            q = np.minimum(q, 2 * (size - 1) - q)
            q = np.clip(q, 0, size - 1)
            if axis == 1:
                v_tap = vals[:, q, :]
                y_tap = y_guide[:, q]
                c_tap = c_guide[:, q, :]
            else:
                v_tap = vals[q, :, :]
                y_tap = y_guide[q, :]
                c_tap = c_guide[q, :, :]
            dy = (y_tap - y_guide) / sy
            dc = (c_tap - c_guide) / sc[..., None]
            # Sharp fourth-order Cauchy barrier: tiny loss for |d| < 0.7, near-zero weight for |d| > 3
            d2 = dy * dy + dc[..., 0] * dc[..., 0] + dc[..., 1] * dc[..., 1]
            wt = np.float32(w_sp) / ((1.0 + d2) * (1.0 + d2))
            out += wt[..., None] * v_tap
            wsum += wt
        vals = out / np.maximum(wsum, 1e-12)[..., None]
    return vals

def guided_wiener(adaptive, qvar, model, *, levels=(2, 3, 4, 5), strength_by_lvl=None, c_mult_by_lvl=None, y_mult=3.5, c_rel=0.14):
    """Neon replacement. Small ends after L5. Large adds the octave at L6."""
    h, w = adaptive.shape[:2]
    y = adaptive @ split.LUMA
    c = adaptive @ split.CHROMA.T
    hy = split.pool(y, 2)
    qy = split.pool(hy, 2)
    hc_lin = split.pool(c, 2)
    qc_lin = split.pool(hc_lin, 2)

    sigmas = np.asarray(model.band_sigmas, dtype=np.float32)[1:, :]
    c1_2, c1_3, c1_4 = sigmas[0, 2] * split.BAND_SIGMA_RATIO[2], sigmas[0, 3] * split.BAND_SIGMA_RATIO[3], sigmas[0, 4] * split.BAND_SIGMA_RATIO[4]
    c2_2, c2_3, c2_4 = sigmas[1, 2] * split.BAND_SIGMA_RATIO[2], sigmas[1, 3] * split.BAND_SIGMA_RATIO[3], sigmas[1, 4] * split.BAND_SIGMA_RATIO[4]
    c2_2, c2_3, c2_4 = max(c2_2, 0.72 * c1_2), max(c2_3, 0.72 * c1_3), max(c2_4, 0.72 * c1_4)
    s_band = {
        2: np.array([c1_2, c2_2], dtype=np.float32),
        3: np.array([c1_3, c2_3], dtype=np.float32),
        4: np.array([c1_4, c2_4], dtype=np.float32),
        5: np.array([c1_4 * 0.62, c2_4 * 0.62], dtype=np.float32),
        6: np.array([c1_4 * 0.62 * 0.62, c2_4 * 0.62 * 0.62], dtype=np.float32),
    }

    hvar = split.sample(qvar, hy.shape, 2)
    hstd = np.sqrt(np.maximum(hvar, 1e-20))
    qstd = np.sqrt(np.maximum(qvar, 1e-20))
    qstd_nat = split.sample(qstd, (h, w), 4)
    light = np.maximum(split.box(y, 1), 0.0) + 2.0 * qstd_nat + 1e-7
    native_c = c / light[..., None]
    hc_norm = split.pool(native_c, 2)
    qc_norm = split.pool(hc_norm, 2)
    q_cnoise = np.maximum(1.25 * split.box(grain._magnitude(qc_norm - split.box(qc_norm, 1)), 4), 0.004)
    h_cnoise = split.sample(q_cnoise, hc_norm.shape[:2], 2)

    def wiener(band, var, lvl, radius):
        st = strength_by_lvl[lvl]
        power = split.box(band * band, radius)
        thresh = (st * s_band[lvl]) ** 2 * var[..., None]
        gain = np.maximum(power - thresh, 0.0) / np.maximum(power, 1e-20)
        return band * (gain - 1.0)

    total_native = np.zeros((h, w, 2), dtype=np.float32)

    if 2 in levels:
        low_h = joint_guided_b3(hc_lin, hy, hc_lin, hstd, hstd * float(np.hypot(*s_band[2])), 2,
                                   y_mult=y_mult, c_mult=c_mult_by_lvl[2], c_rel=c_rel)
        d2 = wiener(hc_lin - low_h, hvar, 2, 2)
        total_native += split._lift(d2, y, native_c, hy, hc_norm, h_cnoise, 2)
        cur_q = split.pool(low_h, 2)
    else:
        cur_q = qc_lin

    q_delta = np.zeros_like(cur_q)
    low_q = cur_q
    if 3 in levels:
        low_q3 = joint_guided_b3(cur_q, qy, qc_lin, qstd, qstd * float(np.hypot(*s_band[3])), 2,
                                    y_mult=y_mult, c_mult=c_mult_by_lvl[3], c_rel=c_rel)
        q_delta += wiener(cur_q - low_q3, qvar, 3, 1)
        low_q = low_q3
    if 4 in levels:
        low_q4 = joint_guided_b3(low_q, qy, qc_lin, qstd, qstd * float(np.hypot(*s_band[4])), 4,
                                    y_mult=y_mult, c_mult=c_mult_by_lvl[4], c_rel=c_rel)
        q_delta += wiener(low_q - low_q4, qvar, 4, 1)
        low_q = low_q4

    if 5 in levels or 6 in levels:
        ey = split.pool(qy, 2)
        ec_guide = split.pool(qc_lin, 2)
        evar = split.pool(qvar, 2)
        estd = np.sqrt(np.maximum(evar, 1e-20))
        cur_e = split.pool(low_q, 2)
        e_delta = np.zeros_like(cur_e)
        if 5 in levels:
            low_e5 = joint_guided_b3(cur_e, ey, ec_guide, estd, estd * float(np.hypot(*s_band[5])), 2,
                                        y_mult=y_mult, c_mult=c_mult_by_lvl[5], c_rel=c_rel)
            e_delta += wiener(cur_e - low_e5, evar, 5, 1)
            cur_e = low_e5
        if 6 in levels:
            low_e6 = joint_guided_b3(cur_e, ey, ec_guide, estd, estd * float(np.hypot(*s_band[6])), 4,
                                        y_mult=y_mult, c_mult=c_mult_by_lvl[6], c_rel=c_rel)
            e_delta += wiener(cur_e - low_e6, evar, 6, 1)
        ec_norm = split.pool(qc_norm, 2)
        e_cnoise = split.pool(q_cnoise, 2)
        q_delta += split._lift(e_delta, qy, qc_norm, ey, ec_norm, e_cnoise, 2)

    total_native += split._lift(q_delta, y, native_c, qy, qc_norm, q_cnoise, 4)
    return total_native

def lab(v):
    return colour.XYZ_to_Lab(colour.RGB_to_XYZ(np.maximum(acescg_to_linear_srgb(v),0),'sRGB'))

def score(name, variants):
    off=variants['off']
    h,w=off.shape[:2]
    sl=np.s_[32:h-32,32:w-32] if name!='redT' else np.s_[24:175,320:478]
    off_srgb=acescg_to_linear_srgb(gauss(off,3))
    rg=off_srgb[...,0]-off_srgb[...,1]
    ink=rg>np.percentile(rg,99.2)
    rows={}
    for key,a in variants.items():
        if key=='off': continue
        uv=a@split.CHROMA.T
        power=lambda r:float(1000*np.sqrt(np.mean(np.sum(r[sl]**2,axis=-1))))
        m=rows[key]=dict(broad=power(gauss(uv,6)-gauss(uv,27)),fine=power(uv-gauss(uv,1.5)))
        if name=='redT':
            c=acescg_to_linear_srgb(a)
            m['red']=float((c[...,0]-c[...,1])[ink].mean())
        if name in ('s7','logo'):
            x,y=BOXES[name][1:3]
            bx,by=dict(logo=(2379,1898),s7=(4891,2327))[name]
            for edge,(a0,b0,dx,dy,f) in metrics.edge_lines(name).items():
                line=(a0+bx-x,b0+by-y,dx,dy,f)
                m[edge]=metrics.edge_measure(a,off,line)
                j=metrics.edge_anchor(off,line)
                prof=metrics.profile(a,line).mean(axis=0)
                far=metrics.profile(off,line).mean(axis=0)[:5].mean()
                hits=np.flatnonzero(prof[:j]-far>=.01)
                m[edge].update(spill=float(prof[j-4]-far),reach=int(j-hits[0]) if len(hits) else 0)
        if name in ('cheek','clean'):
            blur=lambda x:gauss(x,3) if name=='cheek' else x
            de=colour.delta_E(lab(blur(a)),lab(blur(variants['stock'])),method='CIE 2000')
            m.update(de_mean=float(de.mean()),de_p95=float(np.percentile(de,95)),de_p99=float(np.percentile(de,99)),exact=bool(np.array_equal(a,variants['stock'])))
    return rows

def score_stronger(name, source, stock, start, shift, variance, keep, high):
    from mottle2_reference import chroma_nlm, wide_colour

    rows = {"off": source[keep], "stock": (stock + shift[..., None])[keep]}
    for key, recipe in (("aw", wide_colour), ("cn", chroma_nlm)):
        end = recipe(stock, shift, variance, base=start) if key == "cn" else recipe(stock, shift, variance)
        if key == "cn":
            from mottle_parity import check_subtractive
            check_subtractive(stock, end)
            check_subtractive(.5 * (start + stock), .5 * (start + end))
        protected = stock >= 0 if key == "aw" else np.all(stock >= 0, axis=-1, keepdims=True)
        assert np.isfinite(end).all() and not (protected & (end < -1e-7)).any()
        assert np.max(np.abs((end - stock) @ split.LUMA)) < 1e-7
        rows[key] = (end + shift[..., None])[keep]
    if name == "ring":
        patch = np.s_[194:259, 189:292]
        hue = (rows["stock"][patch] @ split.CHROMA.T).mean(axis=(0, 1))
        result = {key: float((rows[key][patch] @ split.CHROMA.T).mean(axis=(0, 1)) @ hue / (hue @ hue))
                  for key in ("aw", "cn")}
        assert min(result.values()) >= .85, result
        return result
    if name == "xtrans":
        return {key: dict(exact=bool(np.array_equal(rows[key], rows["stock"]))) for key in ("aw", "cn")}
    if high is not None:
        rows["high_iso"] = high
    result = score(name, rows)
    for key in ("aw", "cn"):
        row = result[key]
        if name in ("chair", "table", "seat", "body", "redT", "body_wide"):
            minimums = CN_FLAT_CLOSURE.get(name, (.80, .80)) if key == "cn" else (.80, .80)
            for band, minimum in zip(("broad", "fine"), minimums):
                stock_band, high_band = result["stock"][band], result["high_iso"][band]
                row[band + "_closure"] = (stock_band - row[band]) / (stock_band - high_band)
                if name != "body_wide":
                    assert row[band + "_closure"] >= minimum, (name, key, band, minimum, row)
        if name == "redT":
            row["red_keep"] = row["red"] / result["stock"]["red"]
            assert row["red_keep"] >= .95, row
        if name == "s7":
            assert row["blue_S"]["width_20_80_px"] <= result["stock"]["blue_S"]["width_20_80_px"], row
        if name == "logo":
            assert all(row["red_logo"][metric] <= result["stock"]["red_logo"][metric]
                       for metric in ("spill", "reach")), row
        if name == "cheek":
            assert row["de_mean"] <= .2, row
        if name == "clean":
            assert row["exact"] or row["de_p99"] < .5, row
    return result


def main():
    stronger = "--stronger" in sys.argv
    default_output = HERE.with_name("mottle2") if stronger else HERE
    output = Path(os.environ.get("HDR_FINISHER_CLEAN_GRAIN_REVIEW_OUTPUT", default_output))
    boxes = {**BOXES, "body_wide": ("DSC00786", 3008, 192, 640, 384),
             "ring": ("DSC00786", 3360, 4400, 480, 456)} if stronger else BOXES
    allrows={}
    output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=output) as tmp:
        lib=cpu.build_confidence(Path(tmp))
        for photo in dict.fromkeys(v[0] for v in boxes.values()):
            path=PHOTOS/(photo+('.RAF' if photo.startswith('DSCF') else '.ARW'))
            if not path.exists(): raise FileNotFoundError(path)
            print(photo,flush=True)
            if photo in ('DSCF6495','DSC04375'):
                with cpu.step1.rawpy.imread(str(path)) as raw:
                    meta=raw_import._camera_linear_metadata_from_libraw(raw)
                    raw_pixel_cleanup.apply_raw(raw,meta,SETTINGS)
                    raw_import._apply_raw_highlight_reconstruction(raw,meta,SETTINGS)
                    cam=raw_import._develop_libraw_camera_rgb(raw,cpu.step1.rawpy)
                norm=raw_import._normalize_camera_rgb_float32(cam,meta); del cam
                rgb=raw_import._camera_rgb_to_acescg_float32(norm,meta); del norm
                shape=rgb.shape[:2]
                cgread=lambda y0,x0,y1,x1: GAIN*rgb[y0:y1,x0:x1]
                src=None
            else:
                src=hi.HighIsoBayerSource(path,SETTINGS)
                assert src.flip==0
                shape=src.sensor.shape
                read=lambda *coords: read_unfiltered_bayer(src.sensor,src.profile,src.flip,*coords)
                cgread=lambda *coords: GAIN*read(*coords)
                hisomodel=ad.estimate_adaptive_model_from_windows(*shape,read,workers=1)
                with cpu.step1.rawpy.imread(str(path)) as raw:
                    meta=raw_import._camera_linear_metadata_from_libraw(raw)
                    matrix=raw_import._ahd_lab_matrix(raw)
                conf=cpu.step8.ahd.bind(lib,src.noise)
            model=ad.estimate_adaptive_model_from_windows(*shape,cgread,workers=1)
            fit=grain.fit_grain(*shape,cgread,model,CTL,serial=True)
            for name,(p,x,y,w,h) in boxes.items():
                if p!=photo: continue
                pad=0 if name == "ring" else 160
                x0,y0=max(0,(x-pad)&~7),max(0,(y-pad)&~7)
                a=cgread(y0,x0,min(shape[0],(y+h+pad+7)&~7),min(shape[1],(x+w+pad+7)&~7))
                keep=np.s_[y-y0:y-y0+h,x-x0:x-x0+w]
                base,sy,qvar,shift=split.wavelet(a,model,CTL,fit,separate_evenness=True)
                fr,sp=split.colour_deltas(base,sy,qvar,CTL,splotches=True,fringes=True)
                stock=split.apply(base,fr,sp,CTL.color_splotches)
                if stronger:
                    high = high_iso(src,meta,matrix,conf,hisomodel,(x,y,w,h)) if src is not None and name != "ring" else None
                    start = split.apply(base,fr,None,0)
                    result = allrows[name] = score_stronger(name,a,stock,start,shift,qvar,keep,high)
                    print(name,json.dumps(result),flush=True)
                    (output/"cpu-screen.json").write_text(json.dumps(allrows,indent=2)+"\n")
                    continue
                n=guided_wiener(base,qvar,model,strength_by_lvl={2:2.4,3:2.5,4:2.5,5:2.2},c_mult_by_lvl={2:4.2,3:4.2,4:4.2,5:2.6})
                n=split.apply(base,fr,n,1)+shift[...,None]
                s=broad_mottle(stock,shift,qvar)+shift[...,None]
                stock=stock+shift[...,None]
                variants={'off':a[keep],'stock':stock[keep],'N':n[keep],'S':s[keep]}
                if src is not None:
                    variants["high_iso"]=high_iso(src,meta,matrix,conf,hisomodel,(x,y,w,h))
                result=allrows[name]=score(name,variants)
                print(name, json.dumps(result),flush=True)
                (HERE/'cpu-screen.json').write_text(json.dumps(allrows,indent=2)+'\n')
            if src is None: del rgb
if __name__=='__main__': main()
