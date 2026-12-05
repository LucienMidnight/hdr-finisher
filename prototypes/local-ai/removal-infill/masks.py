"""Freeze brush and verified SAM coverage without running any repair."""
import argparse
import json
from pathlib import Path
import sys

from PIL import Image, ImageDraw
from engine import HERE, cv2, digest_file, np
from source import MODELS, OUTPUT, render

SAM = {"encoder.onnx": "c541ec5408cbc2cb1650d6182b73d2d162037a509af802e4e11ccc07fd4d50ba",
       "decoder.onnx": "45392398ec975c8d6cc4528ef9e89d859bd489b2511901cd25d2667cfa2ea56d"}


def draw_mask(shape, spec):
    h, w = shape
    img = Image.new("L", (w, h))
    pen = ImageDraw.Draw(img)
    def pt(x, y):
        return (round(x*w/512), round(y*h/512))
    for polygon in spec.get("polygons", []):
        pen.polygon([pt(*p) for p in polygon], fill=255)
    for x, y, rx, ry in spec.get("ellipses", []):
        pen.ellipse([pt(x-rx, y-ry), pt(x+rx, y+ry)], fill=255)
    for path, width in spec.get("lines", []):
        pen.line([pt(*p) for p in path], width=max(1, round(width*w/512)), fill=255, joint="curve")
        for x, y in (path[0], path[-1]):
            pen.ellipse([pt(x-width/2, y-width/2), pt(x+width/2, y+width/2)], fill=255)
    return np.asarray(img) > 0


def coverage(core, feather):
    # A hard interior includes the whole object. Only the extra outside band
    # feathers, with mathematical zero beyond the accepted footprint.
    d = cv2.distanceTransform((~core).astype("uint8"), cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    t = np.clip(1-d/(feather+1), 0, 1)
    return np.rint(255*t*t*(3-2*t)).astype("uint8")


def disk(radius):
    y, x = np.ogrid[-radius:radius+1, -radius:radius+1]
    return x*x+y*y <= radius*radius


def build(row, image, sam_models):
    h, w = image.shape[:2]
    spec = row["mask"]
    kind = spec["kind"]
    if kind == "brush":
        core = draw_mask((h, w), spec)
        return core, coverage(core, spec["feather"]), {}
    if kind == "saved-spot":
        cx, cy = spec["point"]
        yy, xx = np.ogrid[:h,:w]
        distance = np.hypot(xx+.5-cx, yy+.5-cy)
        a = np.rint((1 - np.clip((distance-22.5)/7.5, 0, 1))*255).astype("uint8")
        return a == 255, a, {}
    if kind != "sam":
        raise ValueError(kind)
    sys.path.insert(0, str(HERE.parent))
    from sam_mask import predict
    for name, digest in SAM.items():
        if digest_file(sam_models / name) != digest:
            raise ValueError("SAM weights do not match the existing lab pin")
    # Clicks are in the 512 chart. Supply the same frame at up to 1024 to SAM.
    edge = min(w, 1024)
    points = [(round(x*edge/512), round(y*edge/512), label) for x, y, label in spec["points"]]
    proxy = render(image, gain=spec.get("proxy_gain", 1)).resize((edge, edge), Image.Resampling.LANCZOS)
    mask, info = predict(proxy, sam_models, points)
    core = np.asarray(Image.fromarray(mask).resize((w, h), Image.Resampling.NEAREST), dtype=bool).copy()
    raw_core = core.copy()
    if "clip_rect" in spec:
        l, t, r, b = (round(v*w/512) for v in spec["clip_rect"])
        core[:] = False
        core[t:b, l:r] = raw_core[t:b, l:r]
    core = cv2.dilate(core.astype("uint8"), disk(spec["dilate"]).astype("uint8")) > 0
    core |= draw_mask((h, w), spec)  # deliberate freehand shadows/reflections only
    return raw_core, coverage(core, spec["feather"]), info


def create(rows, scratch, output, models, *, extend=False):
    target = output / "masks"
    target.mkdir(parents=True, exist_ok=True)
    lock_file = target / "locked.json"
    manifest = json.loads(lock_file.read_text(encoding="utf-8")) if extend else {}
    for row in rows:
        ident = row["id"]
        with np.load(scratch / f"{row.get('source_id', ident)}.npz") as data:
            img = data["roi"]
        core, a, info = build(row, img, models / "sam")
        if not a.any() or (a[[0,-1], :].any() or a[:, [0,-1]].any()):
            raise ValueError(f"{ident} mask empty or touches padded window edge")
        dest = target / f"{ident}.png"
        Image.fromarray(a).save(dest)
        manifest[ident] = {"mask_sha256": digest_file(dest), "coverage": int((a > 0).sum()),
                           "maximum": int(a.max()), "sam_raw_px": int(core.sum()) if info else None}
        if info:
            (target / f"{ident}-sam.json").write_text(json.dumps(info, indent=2), encoding="utf-8")
            Image.fromarray(core.astype("uint8") * 255).save(target / f"{ident}-sam.png")
        red = Image.new("RGB", (512, 512), (28, 228, 72))
        overlay = Image.fromarray(np.rint((a>0)*90).astype("uint8")).resize((512,512))
        Image.composite(red, render(img).resize((512, 512), Image.Resampling.LANCZOS), overlay).save(
            target / f"{ident}-coverage.jpg", quality=94)
        print(ident, manifest[ident], flush=True)
    lock_file.write_text(json.dumps(manifest, indent=2), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", type=Path, default=HERE / "cases.json")
    parser.add_argument("--scratch", type=Path, default=OUTPUT / "_scratch")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--models", type=Path, default=MODELS)
    args = parser.parse_args()
    create(json.loads(args.cases.read_text(encoding="utf-8"))["cases"], args.scratch, args.output, args.models)
