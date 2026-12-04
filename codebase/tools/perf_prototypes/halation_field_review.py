"""Offline-only Halation field and crop review. The app does not import this."""
from argparse import ArgumentParser
from html import escape
import json
from pathlib import Path
from time import perf_counter
from unittest.mock import patch

import numpy as np
from PIL import Image
import rawpy

from hdr_finisher import adjustments as grade
from hdr_finisher.bloom import _sample_bilinear
from hdr_finisher.color import linear_srgb_to_acescg
from hdr_finisher.hdr_ceiling import channel_nits
from hdr_finisher.hdr_delivery import check_decoded_hdr_ceiling
from hdr_finisher.models import AdjustmentState, PreviewKind
from hdr_finisher.preview import _encode_hdr_avif

CODEBASE = Path(__file__).resolve().parents[2]
FIELD_EDGE = 1024
RENDER_EDGE = 3072
PHOTOS = ("DSC08360.ARW", "IMG_0114.CR2")
CROP = (384, 256)


def reduced(image, long_edge):
    height, width = image.shape[:2]
    ratio = min(1.0, long_edge / max(width, height))
    if ratio == 1:
        return image
    size = (max(1, round(width * ratio)), max(1, round(height * ratio)))
    planes = [image] if image.ndim == 2 else np.moveaxis(image, -1, 0)
    scaled = [np.asarray(Image.fromarray(p).resize(size, Image.Resampling.BOX)) for p in planes]
    return scaled[0] if image.ndim == 2 else np.stack(scaled, axis=-1)


def map_from_exposure(exposure, look, kind):
    # Build it in scene light after the grade, before the negative curve.
    # The field owns the spatial work, including the highlight-edge gate.
    small = reduced(exposure, FIELD_EDGE)
    radius = max(1, grade._film_radius_pixels(small, look, look.halation_radius))
    edge = grade._halation_edge_rows(small, kind, 75.0, max(1, min(radius // 4, 16)))
    field = np.maximum(grade._diffusion_blur(edge, radius) - np.float32(.15) * edge, 0.0)
    # Cap only this diagnostic texture conversion to its finite range.
    return np.minimum(field, np.finfo(np.float16).max).astype(np.float16)


def field_at(field, frame_width, frame_height, left, top, width, height):
    signal = _sample_bilinear(field[..., None], frame_width, frame_height, left, top, width, height)
    return signal[..., 0]


def validate_coordinates(field, width, height):
    # Fixed frame values are what prevent seams when a crop or tile moves.
    full = field_at(field, width, height, 0, 0, width, height)
    for size in (255, 256, 512):
        for left, top in ((0, 0), (width - size, 0), (0, height - size),
                          (width - size, height - size), (width // 3, height // 3)):
            tile = field_at(field, width, height, left, top, size, size)
            np.testing.assert_array_equal(tile, full[top:top + size, left:left + size])


def render(source, look_values, kind, prototype):
    state = AdjustmentState()
    state.hdr.highlight_compression_target_nits = 1000
    look = getattr(state, kind.value).film_look
    for name, value in look_values.items():
        setattr(look, name, value)
    old = grade._apply_halation
    evidence = {}

    def operator(image, look, lane, master, *, with_map=True):
        started = perf_counter()
        if not prototype:
            result, diagnostic = old(image, look, lane, master, with_map=with_map)
            evidence["operator_ms"] = (perf_counter() - started) * 1000
            evidence["signal"] = np.maximum(result[..., 0] - image[..., 0], 0.0)
            return result, diagnostic
        # Match a texture read: the stored half is promoted before interpolation.
        field = map_from_exposure(image, look, lane).astype(np.float32)
        evidence["map_ms"] = (perf_counter() - started) * 1000
        height, width = image.shape[:2]
        amount = np.float32(.42 * look.halation_amount / 100) * master
        tint = grade._halation_tint(look.halation_hue_offset, look.halation_saturation, lane)
        result = image.copy()
        for top in range(0, height, 128):
            count = min(128, height - top)
            sample = field_at(field, width, height, 0, top, width, count)
            result[top:top + count] += (sample[..., None] * tint) * amount
        evidence["operator_ms"] = (perf_counter() - started) * 1000
        validate_coordinates(field, width, height)
        diagnostic = grade._halation_map(field_at(field, width, height, 0, 0, width, height), lane) if with_map else None
        return result, diagnostic

    with patch.object(grade, "_apply_halation", operator):
        result = grade.apply_fixed_source_adjustments(source, state, kind, include_grain=False)
    return result, evidence


def crop_origin(signal):
    # Locate a strong neighborhood rather than chasing a single bright pixel.
    small = reduced(signal, 48).copy()
    small[[0, -1], :] = 0
    small[:, [0, -1]] = 0
    y, x = np.unravel_index(np.argmax(small), small.shape)
    height, width = signal.shape
    return (int(np.clip((x + .5) * width / small.shape[1] - CROP[0] / 2, 0, width - CROP[0])),
            int(np.clip((y + .5) * height / small.shape[0] - CROP[1] / 2, 0, height - CROP[1])))


def write_image(path, image, kind):
    if kind == PreviewKind.HDR:
        path.write_bytes(_encode_hdr_avif(image, 203, 98))
        return check_decoded_hdr_ceiling(path, "avif_gain_map", 1000)
    pixels = np.clip(grade._srgb_encode(np.clip(image, 0, 1)), 0, 1)
    Image.fromarray(np.rint(pixels * 255).astype(np.uint8)).save(path)
    return None


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("photos", type=Path, help="The curated HDR Test Images directory")
    args = parser.parse_args()
    out = CODEBASE / "output/halation-redesign/review"
    out.mkdir(parents=True, exist_ok=True)
    character = json.loads((CODEBASE / "backend/hdr_finisher/film_stocks/character.json").read_text(encoding="utf-8"))
    defaults = character["stocks"]["kodak_portra_400"]["defaults"]
    cases = []
    sections = []
    for photo in PHOTOS:
        with rawpy.imread(str(args.photos / photo)) as raw:
            pixels = raw.postprocess(half_size=True, use_camera_wb=True, gamma=(1, 1),
                                     output_bps=16, no_auto_bright=True)
        source = linear_srgb_to_acescg(reduced(pixels.astype(np.float32) / np.float32(65535), RENDER_EDGE))
        for kind in (PreviewKind.SDR, PreviewKind.HDR):
            for setting in ("default", "strong"):
                look = {key: value for key, value in defaults.items() if key.startswith("halation_")}
                look.update(film_stock="kodak_portra_400", halation_enabled=True)
                if setting == "strong":
                    look.update(halation_amount=70, halation_radius=0.8)
                files = []
                case = {"photo": photo, "lane": kind.value, "setting": setting}
                for variant in ("current", "field"):
                    img, evidence = render(source, look, kind, variant == "field")
                    if variant == "current":
                        x, y = crop_origin(evidence.pop("signal"))
                        case["crop"] = [x, y, *CROP]
                    crop = img[y:y + CROP[1], x:x + CROP[0]]
                    if kind == PreviewKind.HDR:
                        peak = float(channel_nits(crop).max())
                        assert peak <= 1000, peak
                        evidence["finished_nits"] = peak
                    ext = "avif" if kind == PreviewKind.HDR else "png"
                    filename = f"{Path(photo).stem}-{kind.value}-{setting}-{variant}.{ext}"
                    evidence["decoded_nits"] = write_image(out / filename, crop, kind)
                    files.append(filename)
                    case[variant] = evidence
                cases.append(case)
                title = f"{photo} · {kind.value.upper()} · {setting.title()} Halation"
                figures = "".join(
                    f'<figure><figcaption>{label}</figcaption><img src="{file}" width="384" height="256" alt="{label} highlight crop" loading="lazy"></figure>'
                    for file, label in zip(files, ("Current Halation", "Whole-photo field prototype"), strict=True)
                )
                sections.append(f'<section><h2>{escape(title)}</h2><div class="pair">{figures}</div></section>')
                print(json.dumps(case), flush=True)
    (out / "measurements.json").write_text(json.dumps(cases, indent=2) + "\n", encoding="utf-8")
    (out / "index.html").write_text("""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Halation field · highlight review</title>
<link rel="stylesheet" href="../../../frontend/visual-tokens.css">
<style>
  body{font:var(--help-body-font, var(--font-size-lg) / var(--line-height-normal) var(--font-body));background:var(--app);color:var(--text);max-width:58rem;margin:auto;padding:1rem}
  h1{font:var(--font-weight-medium) var(--font-size-display)/var(--line-height-tight) var(--font-title);margin-block:.3em}
  h2{font:var(--section-title-font);margin-block:.5em}
  p,figcaption{color:var(--body)}
  section{padding-block:1rem;border-top:1px solid var(--border)}
  .pair{display:flex;gap:.75rem;overflow-x:auto}
  figure{margin:0}
  img{display:block;border-radius:var(--radius-1)}
</style>
<h1>Halation at bright edges</h1>
<p>Left is the current CPU render. Right builds the reflection from a 1024-pixel whole-photo field before the negative develops. These are offline renders, not a change to Grade or Export.</p>
<p>Watch the warmth and width where the bright source meets shadow. Default uses Portra 400. Strong uses Amount 70, Radius 0.8. HDR crops are PQ AVIF. View on an HDR display for the intended brightness.</p>
""" + "".join(sections) + "</html>\n", encoding="utf-8")


if __name__ == "__main__":
    main()
