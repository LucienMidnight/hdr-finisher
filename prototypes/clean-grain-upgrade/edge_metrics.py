"""Same-input Clean Grain edge screen. B is a numeric attribution only."""
import json
from pathlib import Path
import sys

import colour
import cv2
import numpy as np

from baseline import BT2020_TO_SRGB, acescg_to_linear_bt2020
from candidates import AB, CANDIDATES, Candidate, K125, K14, sep_gauss, smoothstep
from hdr_finisher.color import acescg_to_linear_srgb
from hdr_finisher import denoise_adaptive as ad, denoise_clean_split as split
from metrics import edge_lines, edge_measure, profile, edge_anchor
from sheet import tile_parts


def lab(rgb):
    linear = np.clip(acescg_to_linear_bt2020(rgb) @ BT2020_TO_SRGB.T, 0, 1)
    return colour.XYZ_to_Lab(colour.RGB_to_XYZ(linear, "sRGB"))


def difference(first, second):
    delta = colour.delta_E(lab(first), lab(second), method="CIE 2000")
    return {"mean": float(delta.mean()), "p99": float(np.percentile(delta, 99))}


def tangent(stock, source, model):
    """Step 29 default tangent pass alone, using the stock picture for its tensor."""
    y = stock @ split.LUMA
    feats = sep_gauss(np.concatenate([y[..., None], stock @ split.CHROMA.T], axis=-1), K125)
    scale = np.asarray([1.5, 1, 1], np.float32) / 8
    dx = cv2.Sobel(feats, cv2.CV_32F, 1, 0) * scale
    dy = cv2.Sobel(feats, cv2.CV_32F, 0, 1) * scale
    tensor = sep_gauss(np.stack([np.sum(dx*dx,axis=-1),np.sum(dx*dy,axis=-1),np.sum(dy*dy,axis=-1)],axis=-1), K14)
    xx, xy, yy = np.moveaxis(tensor,-1,0)
    strength = np.hypot(xx-yy,2*xy)
    coherence = strength / np.maximum(xx+yy,1e-20)
    # A two-times B3 source guide and pooled noise, as in Clean Grain.
    sigma = split.sample(np.sqrt(split.pool(split._variance(
        split._b3(split._b3(source @ split.LUMA, 1), 2), model),4)),source.shape[:2],4)
    sigma = np.maximum(sigma,1e-7)
    slope = np.sqrt(np.maximum(.5*(xx+yy+strength),0))/sigma
    theta = .5*np.arctan2(2*xy,xx-yy)
    amount = .65*smoothstep(.12,.32,slope)*smoothstep(.30,.65,coherence)*(1-.95*smoothstep(.55,.90,slope))
    gy,gx = np.indices(y.shape,dtype=np.float32)
    offsets = np.asarray([-2.2,-1.1,0,1.1,2.2],np.float32)
    taps = np.stack([cv2.remap(y,gx-s*np.sin(theta),gy+s*np.cos(theta),
                               cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT_101)
                     for s in offsets])
    median = np.median(taps,axis=0)
    scale = np.maximum(1.8*sigma,.025*np.abs(y)+1e-5)
    weights = np.exp(-.5*(((taps-median)/scale)**2+(offsets[:,None,None]/1.43)**2))
    return stock + (amount*(np.sum(weights*taps,axis=0)/np.sum(weights,axis=0)-y))[...,None]


def halo_rows(rgb, reference, line):
    p = profile(rgb,line).mean(axis=0)
    j = edge_anchor(reference,line)
    far = profile(reference,line).mean(axis=0)[:5].mean()
    # Fixed source edge and surround for all recipes, with a 0.01 scene-linear
    # R−G floor to ignore tiny red noise and see a low-level tail.
    above = p[:j] - far
    hits = np.flatnonzero(above >= .01)
    return {"width_px_at_0.01": int(j-hits[0]) if len(hits) else 0,
            "red_at_4px": float(p[j-4]-far),
            "red_mean_4_to_12px": float((p[j-12:j-3]-far).mean())}


def logo_band(rgb, off, stock):
    def red(im):
        linear = acescg_to_linear_srgb(im)
        return linear[...,0]-linear[...,1]
    # An Off-defined core and fixed outer bands across the entire lit mark.
    # Report positive red excess over stock, not hue shifts inside the logo.
    d = cv2.distanceTransform((red(off) < .24).astype(np.uint8),cv2.DIST_L2,cv2.DIST_MASK_PRECISE)
    return [float((red(rgb)-red(stock))[(d>=a)&(d<b)].mean()) for a,b in [(2,5),(5,9),(9,15)]]


def main(meta_file):
    folder = meta_file.parent
    meta = json.loads(meta_file.read_text())
    rx, ry, rw, rh = meta["region"]
    tx, ty = meta["tile"]
    sx, sy, sw, sh = meta["sample"]

    def load(name, w, h):
        raw = np.fromfile(folder / (name + ".rgba16f"), dtype="<f2").reshape(h, w, 4)
        assert np.isfinite(raw).all() and (raw[..., 3] == 1).all(), name
        return raw[..., :3].astype(np.float32)

    source = load("source",rw,rh)
    controls = ad.AdaptiveControls(**meta["controls"])
    model = ad.AdaptiveNoiseModel.from_dict(meta["model"])
    fit = meta["fit"]
    origin = ty-ry,tx-rx
    sample = np.s_[sy-ty:sy-ty+sh,sx-tx:sx-tx+sw]
    cpu_recipes = {"current":Candidate(), "a":CANDIDATES["A"], "g":Candidate(guarded=True),
                   "b":CANDIDATES["B-1.6"], "ab":AB, "d":CANDIDATES["D"]}
    gpu = {key:load(key,sw,sh) for key in meta["recipes"]}
    stock_tile = tile_parts(source,origin,controls,cpu_recipes["current"],model,fit)
    different = {"off":source[sy-ry:sy-ry+sh,sx-rx:sx-rx+sw], **gpu}
    result = {"name":meta["name"], "id":meta["id"], "sample":meta["sample"], "parity":{}}
    for key in gpu:
        cpu = stock_tile if key == "current" else tile_parts(source,origin,controls,cpu_recipes[key],model,fit)
        result["parity"][key] = difference(gpu[key],cpu[sample])
    # Compare each CPU-only screen to the identical CPU stock, not GPU
    # rounding. Normalize to GPU stock for the common edge-profile summary.
    raw = source[ty-ry:ty-ry+stock_tile.shape[0],tx-rx:tx-rx+stock_tile.shape[1]]
    offline = {"d":tile_parts(source,origin,controls,cpu_recipes["d"],model,fit)[sample],
               "tangent":tangent(stock_tile,raw,model)[sample]}
    result["appearance"] = {key:difference(image,gpu["current"]) for key,image in different.items() if key!="current"}
    result["appearance"].update({key:difference(image,stock_tile[sample]) for key,image in offline.items()})
    different.update({key:gpu["current"]+(image-stock_tile[sample]) for key,image in offline.items()})
    if meta["id"] in ("logo","s7"):
        base = {"logo":(2379,1898),"s7":(4891,2327)}[meta["id"]]
        for label,(x,y,nx,ny,component) in edge_lines(meta["id"]).items():
            line = x+base[0]-sx,y+base[1]-sy,nx,ny,component
            if x.min()+base[0]-sx-16*abs(nx) < 0 or y.min()+base[1]-sy-16*abs(ny) < 0:
                continue
            if x.max()+base[0]-sx+16*abs(nx) >= sw or y.max()+base[1]-sy+16*abs(ny) >= sh:
                continue
            result[label] = {key:edge_measure(image,different["off"],line) for key,image in different.items()}
            if label=="red_logo":
                result["halo"] = {key:halo_rows(image,different["off"],line) for key,image in different.items()}
                result["logo_bands_excess_over_stock"] = {key:logo_band(image,different["off"],gpu["current"])
                                                         for key,image in different.items()}
        assert ("halo" in result if meta["id"]=="logo" else "blue_S" in result),meta["sample"]
    print(json.dumps(result,allow_nan=False))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
