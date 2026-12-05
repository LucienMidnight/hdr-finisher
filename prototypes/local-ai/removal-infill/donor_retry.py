"""Retry refused classical donor offsets, without looking at any repair output."""
import argparse
from argparse import Namespace
import json

from engine import cv2, np
from run import fixture, run
from source import HERE, OUTPUT, MODELS


def clean_offset(image, alpha):
    mask = alpha > 0
    yy, xx = np.nonzero(mask)
    H, W = mask.shape
    dst = cv2.dilate(mask.astype("uint8"), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15,15)))
    yr, xr = np.nonzero((dst > 0) & ~mask)
    sample = slice(None, None, max(1, len(yr)//600))
    yr, xr = yr[sample], xr[sample]
    # Reject overlaps from a sparse footprint first, then verify exact coverage.
    yq, xq = yy[::max(1,len(yy)//120)], xx[::max(1,len(xx)//120)]
    blurred = cv2.GaussianBlur(image, (7,7), 1.8)
    target = blurred[yr,xr]
    step = max(2, min(H,W)//100)
    estimates = []
    for dy in range(-int(yy.min())+8, H-int(yy.max())-8, step):
        for dx in range(-int(xx.min())+8, W-int(xx.max())-8, step):
            if mask[yq+dy,xq+dx].any() or mask[yr+dy,xr+dx].any():
                continue
            diff = np.abs(target-blurred[yr+dy,xr+dx])
            estimates.append((float(np.mean(diff)) + 1e-7*(dx*dx+dy*dy)**.5, dx, dy))
    for _, dx, dy in sorted(estimates):
        if not mask[yy+dy,xx+dx].any():
            return [dx,dy]
    return None


def retry(scratch, output):
    cases = HERE/"cases.json"
    data = json.loads((output/"timings.json").read_text(encoding="utf-8"))
    plan = json.loads(cases.read_text(encoding="utf-8"))["cases"]
    masks = json.loads((output/"masks/locked.json").read_text(encoding="utf-8"))
    skipped = {r["case"] for r in data["records"] if r["method"] == "clone" and r["result"] == "refused"}
    offsets = {}
    for row in plan:
        name = row["id"]
        if name not in skipped:
            continue
        image, _, a, _, _, _ = fixture(row,scratch,output,masks)
        offsets[name] = clean_offset(image,a)
        print(name,offsets[name],flush=True)
    (output/"donor-retry-offsets.json").write_text(json.dumps(offsets,indent=2),encoding="utf-8")
    new = {k:v for k,v in offsets.items() if v is not None}
    if not new:
        return
    run(Namespace(cases=cases, scratch=scratch, output=output, models=MODELS, case=list(new),
                  method=["clone","heal"], threads=2, no_images=False,
                  results_name="timings-donor-retry.json", retry=new))
    second = json.loads((output/"timings-donor-retry.json").read_text(encoding="utf-8"))
    # Preserve first attempts as evidence. Use the retry only where a result exists.
    replacement = {(r["case"],r["method"]): r for r in second["records"] if r["result"] == "ok"}
    data["initial_refusals"] = [r for r in data["records"] if (r["case"],r["method"]) in replacement]
    data["records"] = [replacement.get((r["case"],r["method"]),r) for r in data["records"]]
    (output/"timings.json").write_text(json.dumps(data,indent=2),encoding="utf-8")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--scratch",default=OUTPUT/"_scratch",type=type(OUTPUT))
    cli.add_argument("--output",default=OUTPUT,type=type(OUTPUT))
    args = cli.parse_args()
    retry(args.scratch,args.output)
