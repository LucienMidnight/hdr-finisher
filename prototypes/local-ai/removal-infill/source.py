"""App-decoded source, untouched originals and small draft crops."""
import argparse
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
CODEBASE = HERE.parents[2] / "codebase"
OUTPUT = CODEBASE / "output/local-ai-review/removal-infill"
MODELS = CODEBASE / "output/local-ai-models"
sys.path.insert(0, str(CODEBASE / "backend"))

# Display proxy only. The pinned CAT02-style rows are the app's display
# coefficients in webgpu-shaders.js:acescgToSrgb. Execute them here on CPU.
# Keep colour-science and the photo loader out of warm patch benchmark startup.
PROXY_COLOR = np.array([[1.7048873310, -.6241572745, -.0808867739],
                        [-.1295209353, 1.1383993260, -.0087792418],
                        [-.0241270599, -.1246206123, 1.1488221099]]).T
INVERSE_PROXY_COLOR = np.linalg.inv(PROXY_COLOR)


def acescg_to_linear_srgb(image):
    return (image @ PROXY_COLOR).astype("float32")


def linear_srgb_to_acescg(image):
    return (image @ INVERSE_PROXY_COLOR).astype("float32")


def load(path, saved):
    from hdr_finisher.loader import load_image
    from hdr_finisher.models import RawImportSettings
    settings = None
    if saved:
        grade = json.loads(path.with_suffix(path.suffix + ".hdrf").read_text(encoding="utf-8"))["grade"]
        settings = RawImportSettings.model_validate(grade["source"]["raw_import_settings"])
    pixels, _, _, _, _ = load_image(path, raw_import_settings=settings, analyze_hdr=False)
    if pixels.shape[-1] != 3 or pixels.dtype != np.float32:
        raise ValueError("expected app ACEScg float32 RGB")
    # The chosen set is opaque. The loader's fifth result is a separate SDR
    # reference, not alpha.
    return pixels


def encode(linear):
    p = np.maximum(linear, 0)
    return np.where(p <= .0031308, p * 12.92, 1.055 * p ** (1/2.4) - .055).astype("float32")


def decode(encoded):
    return np.where(encoded <= .04045, encoded / 12.92,
                    ((encoded + .055) / 1.055) ** 2.4).astype("float32")


def render(pixels, gain=1, ev=0, mode="sdr"):
    rgb = np.maximum(acescg_to_linear_srgb(pixels) * np.float32(gain * 2**ev), 0)
    if mode == "shoulder":
        rgb = rgb / (1 + rgb)
    return Image.fromarray(np.rint(255 * encode(rgb).clip(0, 1)).astype("uint8"))


def fit(pixels):
    stride = max(1, int(max(pixels.shape[:2]) / 850))
    img = render(pixels[::stride, ::stride])
    img.thumbnail((800, 800), Image.Resampling.LANCZOS)
    return img


def box_for(row, w, h):
    side = row["side"]
    cx, cy = row["center"]
    if isinstance(cx, float):
        cx, cy = round(cx * w), round(cy * h)
    x, y = min(max(cx - side // 2, 0), w - side), min(max(cy - side // 2, 0), h - side)
    if min(x, y) < 0:
        raise ValueError("crop too large for source")
    return x, y, x + side, y + side


def draft(rows, root, scratch):
    scratch.mkdir(parents=True, exist_ok=True)
    groups = {}
    seen = {}
    for row in rows:
        source_id = row.get("source_id", row["id"])
        geometry = (row["file"], row["center"], row["side"], row.get("saved_raw", False))
        if source_id in seen:
            if seen[source_id] != geometry:
                raise ValueError("cases sharing a source_id must share geometry and RAW setup")
            continue
        seen[source_id] = geometry
        groups.setdefault(row["file"], []).append(row)
    for name, subset in groups.items():
        print("Decode", name, flush=True)
        pixels = load(root / name, any(r.get("saved_raw") for r in subset))
        h, w = pixels.shape[:2]
        for row in subset:
            ident = row.get("source_id", row["id"])
            box = box_for(row, w, h)
            x, y, r, b = box
            roi = pixels[y:b, x:r].copy()
            fit(pixels).save(scratch / f"{ident}-full.jpg", quality=90)
            shown = render(roi).resize((512, 512), Image.Resampling.LANCZOS)
            shown.save(scratch / f"{ident}-draft.jpg", quality=95)
            draw = ImageDraw.Draw(shown)
            for p in range(32, 512, 32):
                draw.line((p, 0, p, 511), fill="#808080")
                draw.line((0, p, 511, p), fill="#808080")
                draw.text((p+2, 2), str(p), fill="#ffff00")
                draw.text((2, p+2), str(p), fill="#ffff00")
            shown.save(scratch / f"{ident}-grid.jpg", quality=91)
            a = np.ones(roi.shape[:2], dtype=np.float32)
            np.savez(scratch / f"{ident}.npz", roi=roi, alpha=a, box=box, full_shape=[h, w])
            srgb = acescg_to_linear_srgb(roi)
            print(ident, [h, w], box, np.percentile(srgb, [0, .01, 50, 99.99, 100]).round(5),
                  flush=True)
        del pixels


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cases", type=Path)
    parser.add_argument("--photos", type=Path, default=Path("D:/Photos/HDR Test Images"))
    parser.add_argument("--scratch", type=Path, default=OUTPUT / "_scratch")
    args = parser.parse_args()
    draft(json.loads(args.cases.read_text(encoding="utf-8"))["cases"], args.photos, args.scratch)
