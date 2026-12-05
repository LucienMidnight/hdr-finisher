"""Run one local model on an oriented SDR photo and save a proxy mask, overlay and receipt."""

import argparse
import hashlib
from io import BytesIO
from importlib.metadata import version
import json
from pathlib import Path
import platform
import tempfile

import numpy as np
from PIL import Image, ImageCms, ImageOps
import onnxruntime

from prepare_models import FILES, URLS, digest, verify


def load_proxy(path):
    with Image.open(path) as source:
        if source.format not in {"JPEG", "MPO", "PNG"} or source.mode not in {"RGB", "L"}:
            raise ValueError("Use an opaque SDR RGB or grayscale JPEG/PNG developed from the photo")
        if "transparency" in source.info:
            raise ValueError("The proxy input must be opaque")
        # Use the primary picture of a multi-picture JPEG (e.g. the DJI test photo).
        icc = source.info.get("icc_profile")
        frame = ImageOps.exif_transpose(source)
        source_size = frame.size
        frame.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
        if icc:
            frame = ImageCms.profileToProfile(frame, BytesIO(icc), ImageCms.createProfile("sRGB"), outputMode="RGB")
        else:
            frame = frame.convert("RGB")
        return frame, source_size, "embedded ICC to sRGB" if icc else "assumed sRGB"


def read_case(path, source_hash, proxy_size, model):
    if path is None:
        return [], []
    case = json.loads(path.read_text(encoding="utf-8"))
    if case["source_sha256"] != source_hash or case["proxy_size"] != list(proxy_size):
        raise ValueError("Case fingerprint or oriented proxy dimensions do not match this photo")
    if model not in case["methods"]:
        raise ValueError(f"This case does not define an expected selection for {model}")
    return case.get("points", []) if model == "sam" else [], case["regions"]


def score_regions(mask, regions):
    height, width = mask.shape
    scored = []
    for region in regions:
        x0, y0, x1, y1 = region["box"]
        if not (0 <= x0 < x1 <= width and 0 <= y0 < y1 <= height):
            raise ValueError(f"Region outside the proxy: {region}")
        selected = float(mask[y0:y1, x0:x1].mean())
        low, high = region["accepted_fraction"]
        if not 0 <= low <= high <= 1:
            raise ValueError(f"Invalid acceptance range: {region}")
        scored.append({**region, "selected_fraction": selected, "pass": low <= selected <= high})
    return scored


def run(args):
    if args.output.exists():
        raise FileExistsError(f"Choose a new run directory; {args.output} already exists")
    source_hash = digest(args.image)
    image, source_size, colour = load_proxy(args.image)
    case_points, regions = read_case(args.case, source_hash, image.size, args.method)
    points = args.point or case_points
    if args.method == "sky" and points:
        raise ValueError("The automatic sky model takes no clicks")
    if args.case and args.point:
        raise ValueError("A fixed case supplies its own clicks; omit --point")
    directory = args.models / args.method
    verify(directory, args.method)
    if args.method == "sam":
        from sam_mask import predict
        mask, details = predict(image, directory, points)
    else:
        from sky_mask import predict
        mask, details = predict(image, directory)
    if mask.dtype != np.bool_ or mask.shape != (image.height, image.width):
        raise ValueError("Unexpected output mask type or dimensions")

    regions = score_regions(mask, regions)
    coverage = Image.fromarray(mask.astype(np.uint8) * 255)
    tint = Image.blend(image, Image.new("RGB", image.size, (255, 64, 48)), 0.45)
    overlay = Image.composite(tint, image, coverage)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.output.parent) as temp:
        staging = Path(temp) / "run"
        staging.mkdir()
        coverage.save(staging / "mask.png")
        overlay.save(staging / "overlay.jpg", quality=91)
        result = {
            "schema": 1, "method": args.method, "image": args.image.name,
            "source_sha256": source_hash, "oriented_source_size": list(source_size),
            "proxy_size": list(image.size), "proxy_rgb_sha256": hashlib.sha256(image.tobytes()).hexdigest(),
            "colour": colour, "model_url": URLS[args.method], "model_files_sha256": FILES[args.method],
            "runtime": onnxruntime.__version__, "platform": platform.platform(),
            "packages": {name: version(name) for name in ("numpy", "pillow", "scipy", "onnxruntime")},
            "algorithm_sha256": {name: digest(Path(__file__).with_name(name))
                                 for name in ("run_mask.py", f"{args.method}_mask.py")},
            "points": points, "case_sha256": digest(args.case) if args.case else None,
            "regions": regions, "all_regions_pass": all(r["pass"] for r in regions) if regions else None,
            "mask_png_sha256": digest(staging / "mask.png"), "model_details": details,
        }
        (staging / "result.json").write_text(json.dumps(result, indent=2, allow_nan=False) + "\n", encoding="utf-8")
        staging.rename(args.output)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("method", choices=FILES)
    parser.add_argument("image", type=Path)
    parser.add_argument("--models", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--case", type=Path)
    parser.add_argument("--point", type=int, nargs=3, metavar=("X", "Y", "LABEL"), action="append",
                        help="Oriented proxy pixels, appended in click order. 1 selects, 0 excludes.")
    result = run(parser.parse_args())
    for region in result["regions"]:
        print(f"{region['name']}: {region['selected_fraction']:.2%} selected ({'pass' if region['pass'] else 'fail'})")
    print("Saved mask, review overlay and result.json")
    return 2 if result["all_regions_pass"] is False else 0


if __name__ == "__main__":
    raise SystemExit(main())
