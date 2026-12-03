"""Rebuild the private, full-frame CPU Clean Grain review from curated RAWs."""
from argparse import ArgumentParser
from hashlib import sha256
import json
from pathlib import Path
from shutil import rmtree
from tempfile import TemporaryDirectory

import cv2
import numpy as np
from PIL import Image

from hdr_finisher.color import acescg_to_linear_srgb
from hdr_finisher.delivery_frames import DeliveryFrame
from tools.denoise_eval.marking_page import display_pixels
from tools.lib.test_photos import CODEBASE, manifest_files, photo_root

from . import clean_grain_artifacts as ca
from .review_artifacts_grade import Grade, display as grade_display, open_photo

OUTPUT = CODEBASE / "output/review-clean-grain-specks-mottle"
LUMA, CHROMA = ca.LUMA, ca.CHROMA
TILE = 768
LIMIT = 30_000_000

# Frozen from the v1 Current-only crop selection before measuring v2. Native
# developed-frame xyxy, not demosaiced Bayer positions or fitted output.
# Targets reference the named protocols in VISIBILITY, not the diff-map gain.
SCENES = {
    "P7310446.ORF": [
        ("color", "Olympus sky · tiny color peaks", (702,394,910,546), "sky-color", None),
        ("mottle", "Olympus sky · broad color clouds", (734,330,974,522), "sky-mottle", None),
        ("mono", "Olympus sky · pepper and salt", (798,330,1006,482), "sky-mono", None),
    ],
    "DSC00786.ARW": [
        ("detail", "Red T* lettering", (5544,399,5752,551), None, None),
    ],
    "_DSC7970.ARW": [
        ("color", "Sony side portrait · gray backdrop specks", (6576,3032,6784,3184), "color", None),
        ("mottle", "Sony side portrait · gray backdrop", (6288,3032,6528,3224), None, None),
        ("sweep", "Sony side portrait · all controls", (6288,3032,6528,3224), None, None),
        ("detail", "Sony side portrait · eye and lashes", (4818,1204,5026,1356), None, None),
    ],
    "DSC05622.ARW": [
        ("color", "Sony close portrait · color on the backdrop", (1166,2968,1374,3120), "portrait-dark-color", None),
        ("mottle", "Sony close portrait · blurred backdrop", (1166,3064,1406,3256), "portrait-mottle", None),
        ("detail", "Sony close portrait · lips and skin", (4496,2904,4704,3056), None, None),
    ],
    "IMG_0790.CR2": [
        ("color", "Canon fire scene · flat dark background", (4058,220,4266,372), "canon-color", None),
        ("mono", "Canon fire scene · dark pits and peaks", (3906,40,4114,192), "mono-diagnostic", None),
        ("mottle", "Canon fire scene · deep shadow", (4130,104,4370,296), None, None),
    ],
    "DSC08360.ARW": [
        ("detail", "Night sky · Pleiades", (3294,934,3502,1086), None, (111,95)),
        ("detail", "Night sky · isolated star A", (1636,820,1844,972), None, (51,76)),
        ("detail", "Night sky · isolated star B", (1802,819,2010,971), None, (107,74)),
        ("detail", "Night sky · isolated star C", (1885,976,2093,1128), None, (105,77)),
    ],
    "P7310465.ORF": [
        ("detail", "Lighthouse · orange point light", (4098,2260,4306,2412), None, (103,80)),
        ("mottle", "Lighthouse · dusk sky", (138,604,378,796), None, None),
    ],
    "PA310516.ORF": [
        ("mottle", "Concrete wall · lighter surface", (3150,2648,3390,2840), None, None),
        ("detail", "Foliage · red and green leaf edges", (2396,674,2604,826), None, None),
        ("detail", "Foliage · dark fine texture", (1986,1814,2194,1966), None, None),
    ],
}
COMBOS = {
    "color": ["ref", "c50", "c100"],
    "mottle": ["ref", "b50", "b100"],
    "mono": ["ref", "d50", "d100", "l50", "l50d50", "l50d100", "l100", "l100d50", "l100d100"],
    "combined": ["ref", "all50", "all100"],
}
MONO = dict(zip(COMBOS["mono"], ((a, b) for a in (0, .5, 1) for b in (0, .5, 1)), strict=True))
STATES = {
    "color": COMBOS["color"], "mottle": COMBOS["mottle"], "mono": COMBOS["mono"],
    "sweep": COMBOS["combined"],
    "detail": COMBOS["combined"],
}
MODES = ("graded", "diagnostic")
# Minimum 50/100 max and p90 (specks) or crop p99 (mottle), then
# maximum retained linear artifact at 100%. Qualification pictures and
# near-black diagnostic challenges are separate from stress screens.
# A max of only 0–2 levels never qualifies either rendition at full strength.
VISIBILITY = {
    "sky-color": {"graded": ((3, 6), (1, 2)), "diagnostic": ((3, 7), (2, 4)), "linear": .90},
    "sky-mottle": {"graded": ((2, 4), (1, 3)), "diagnostic": ((3, 5), (2, 4)), "linear": .80},
    "sky-mono": {"graded": ((2, 4), (1, 2)), "diagnostic": ((3, 6), (2, 4)), "linear": .90},
    "color": {"graded": ((3, 6), (2, 4)), "diagnostic": ((3, 6), (2, 4)), "linear": .90},
    # The saved close portrait compresses this backdrop into near black.
    # Keep showing its real Graded PNGs, but qualify their lift only.
    "portrait-dark-color": {"diagnostic": ((3, 6), (2, 4)), "linear": .90},
    "portrait-mottle": {"diagnostic": ((4, 8), (2, 5)), "linear": .80},
    # Negative scene Y clips to black even in a lift. Canon color therefore
    # requires four or more of its fixed top residual sites to visibly move.
    "canon-color": {"diagnostic": ((4, 8), (2, 4)), "linear": .92, "site_index": 4},
    # At 50% most fixed dark sites still display black. Require substantial
    # >=8-code changes (crop %, fixed dark-site %) without changing the 100%
    # fixed-site percentile gate or the Light Specks gates.
    "mono-diagnostic": {"diagnostic": ((3, 6), (2, 4)), "linear": .92, "half_dark_coverage": (.25, 2.)},
}
# The 85–115% gate applies to every real mono crop and combo, and to the
# combined ladders on the flat side portrait. The legacy 16 Variant A marks
# are a different development/validation cohort and are not re-scored here.
FLAT_RMS = (.85, 1.15)
DETAIL_MIN = .95
POINT_SCREEN = .98


def crop(image, rect):
    l, t, r, b = rect
    return image[t:b, l:r]


def local(inner, outer):
    return tuple(v - outer[i % 2] for i, v in enumerate(inner))


def padded(rect, shape, halo):
    l, t, r, b = rect
    h, w = shape[:2]
    return max(0, (l-halo)//4*4), max(0, (t-halo)//4*4), min(w, -(-(r+halo)//4)*4), min(h, -(-(b+halo)//4)*4)


def metric_planes(rgb):
    y, _, _, c = ca.coordinates(rgb)
    # Independent residual scales, never the proposal classifier or mask.
    yc = y - cv2.GaussianBlur(y, (7, 7), 1.2)
    cc = ca.length(c - cv2.GaussianBlur(c, (7, 7), 1.2))
    coarse = cv2.GaussianBlur(c, (0, 0), 6.) - cv2.GaussianBlur(c, (0, 0), 27.)
    return y, yc, cc, coarse


def rms(field):
    return float(np.sqrt(np.mean(np.square(field), dtype=np.float64)))


def metric_masks(planes):
    y, yf, cf, _ = planes
    h, w = y.shape
    center = np.zeros_like(y, bool)
    trim = min(12, min(h, w)//4)
    center[trim:h-trim, trim:w-trim] = True
    def tail(signal):
        return center & (signal > max(np.quantile(signal[center], .995), 0))
    return center, tail(cf), tail(yf), tail(-yf)


def ratio(value, reference):
    return float(value / reference) if reference > 1e-14 else None


def metric_values(planes, masks):
    _, yf, cf, low = planes
    center, cm, lm, dm = masks
    return {"color_tail": float(np.mean(cf[cm])) if cm.any() else 0.,
            "light_tail": float(np.mean(yf[lm])) if lm.any() else 0.,
            "dark_tail": float(np.mean(-yf[dm])) if dm.any() else 0.,
            "low_chroma": rms(low[center]), "flat_y_rms": rms(yf[center])}


def features(image):
    a = cv2.GaussianBlur(image, (5, 5), .75)
    c = a @ CHROMA.T
    y = a @ LUMA
    return (c - cv2.GaussianBlur(c, (0, 0), 4),
            np.dstack([cv2.Sobel(c, -1, 1, 0), cv2.Sobel(c, -1, 0, 1)]),
            np.stack([cv2.Sobel(y, -1, 1, 0), cv2.Sobel(y, -1, 0, 1)], axis=-1))


def projected(reference, sample):
    energy = np.sum(reference ** 2, axis=2)
    mask = energy > np.quantile(energy, .90)
    return ratio(np.sum(reference[mask]*sample[mask], dtype=np.float64), np.sum(energy[mask], dtype=np.float64))


def states_for(row):
    if row["group"] == "detail" and row["point"]:
        return (*STATES["detail"], "l50d50", "l100d100")
    return STATES[row["group"]]


def init_rows(definitions, source):
    rows, caches = [], []
    for group, title, rect, target, point in definitions:
        base = crop(source, rect)
        if base.shape[:2] != (rect[3]-rect[1], rect[2]-rect[0]):
            raise ValueError(f"Review coordinates no longer fit developed frame: {title}")
        planes = metric_planes(base)
        masks = metric_masks(planes)
        anchor = float(np.quantile(planes[0], .90 if group == "detail" else .50))
        lift = round(float(np.clip(np.log2((.16 if group == "detail" else .094) / max(anchor, 1e-6)), 0, 8)), 2)
        ref_stats = metric_values(planes, masks)
        sites = {label: int(mask.sum()) for label, mask in zip(("color", "light", "dark"), masks[1:], strict=True)}
        rows.append(dict(group=group, title=title, rect=rect, target=target, point=point, lift=lift,
                         baseline=ref_stats, sites=sites, images={mode: {} for mode in MODES}, scores={}))
        caches.append((masks, features(base) if group == "detail" else None))
    return rows, caches


def save_pixels(output, pixels):
    name = "crops/" + sha256(pixels.tobytes() + str(pixels.shape).encode()).hexdigest()[:20] + ".png"
    path = output / name
    if not path.exists():
        Image.fromarray(pixels).save(path, optimize=True)
    # Count real decoded, unamplified sRGB levels, not the renderer's
    # working arrays or their float difference multiplied by 255.
    with Image.open(path) as png:
        return name, np.asarray(png.convert("RGB"))


def decoded_stats(base, sample, masks):
    pixel_delta = np.max(np.abs(sample.astype(np.int16) - base.astype(np.int16)), axis=-1)
    if not np.any(pixel_delta):
        site_values = {label: [0., 0., 0., 0., 0.] for label in ("color", "light", "dark")}
    else:
        site_values = {
            label: [float(np.median(d)), float(np.quantile(d, .90)), float((d >= 4).mean()*100), float((d >= 8).mean()*100), float(np.quantile(d, .97))]
            for label, mask in zip(("color", "light", "dark"), masks[1:], strict=True)
            if (d := pixel_delta[mask]).size
        }
    return dict(max=int(pixel_delta.max()), p99=float(np.quantile(pixel_delta, .99)),
                ge4=float((pixel_delta >= 4).mean()*100), ge8=float((pixel_delta >= 8).mean()*100), sites=site_values)


def store(output, row, masks, key, mode, pixels):
    target, sample = save_pixels(output, pixels)
    row["images"][mode][key] = target
    base_path = output / row["images"][mode]["ref"]
    with Image.open(base_path) as png:
        base = np.asarray(png.convert("RGB"))
    row["scores"].setdefault(key, {})[mode] = decoded_stats(base, sample, masks)


def point_at(ref, sample, point):
    x, y = point
    a, b = ref @ LUMA, sample @ LUMA
    bg = float(np.median(a[y-5:y+6, x-5:x+6]))
    return {
        "point_peak": ratio(float(b[y, x] - bg), float(a[y, x] - bg)),
        "point_core": ratio(float(np.sum(b[y-1:y+2, x-1:x+2] - bg)),
                            float(np.sum(a[y-1:y+2, x-1:x+2] - bg))),
    }


def record_linear(row, cache, key, reference, sample):
    masks, ref_features = cache
    values = metric_values(metric_planes(sample), masks)
    inv = ca.invariants(reference, sample)
    scores = {k: ratio(v, row["baseline"][k]) for k, v in values.items()}
    scores.update(inv)
    if ref_features is not None:
        scores.update(dict(zip(("detail_color", "detail_color_edge", "detail_y_edge"),
                               (projected(a, b) for a, b in zip(ref_features, features(sample))), strict=True)))
        if row["point"]:
            scores.update(point_at(reference, sample, row["point"]))
    row["scores"].setdefault(key, {})["linear"] = scores


def tile_bounds(h, w):
    for y in range(0, h, TILE):
        for x in range(0, w, TILE):
            yield x, y, min(x+TILE, w), min(y+TILE, h)


def group_of(key):
    return ("combined" if key.startswith("all") else "color" if key.startswith("c")
            else "mottle" if key.startswith("b") else "mono")


def run_filter(frame, destination, key, transform, halo):
    """Filter full native frame in cores with fixed support, check every pixel."""
    result = dict(y_max=0., y_outside_roundoff=0, new_negatives=0, finite=True)
    with frame.map("r") as src, destination.map("w+") as dst:
        for rect in tile_bounds(*src.shape[:2]):
            outer = padded(rect, src.shape, halo)
            part = crop(src, outer)
            candidate = crop(transform(part, (outer[1], outer[0])), local(rect, outer))
            reference = crop(src, rect)
            inv = ca.invariants(reference, candidate)
            result["y_max"] = max(result["y_max"], inv["y_max"])
            result["y_outside_roundoff"] += inv["y_outside_roundoff"]
            result["new_negatives"] += inv["new_negatives"]
            result["finite"] &= inv["finite"]
            crop(dst, rect)[:] = candidate
    if result["new_negatives"] or not result["finite"] or (
            group_of(key) in ("color", "mottle") and result["y_outside_roundoff"]):
        raise AssertionError((key, result))
    return result


def endpoint_transform(group, key):
    if group == "color":
        return lambda src, _: ca.color_endpoint(src)
    if group == "mottle":
        return lambda src, origin: ca.mottle_endpoint(src, origin=origin)
    if group == "mono":
        return lambda src, _: ca.mono_endpoint(src)[0]
    s = .5 if key == "all50" else 1.
    return lambda src, origin: ca.resolve(src, ca.Settings(s, s, s, s), origin=origin)


def mix_frame(source, endpoint, mixed, key):
    """Generate the exact linear interpolation of bounded detector endpoints."""
    inv = dict(y_max=0., y_outside_roundoff=0, new_negatives=0, finite=True)
    with source.map("r") as base, endpoint.map("r") as end, mixed.map("w+") as dst:
        for top in range(0, len(base), 128):
            band = slice(top, top+128)
            a, b = base[band], end[band]
            if key in MONO:
                light, dark = MONO[key]
                # Bounded mono changes all three channels by the same signed
                # delta. At an unmodified pixel the choice of sign is immaterial.
                light_site = np.any(b < a, axis=-1)
                out = ca.mix_mono(a, b, light_site, light, dark)
            else:
                out = ca.mix(a, b, .5)
            one = ca.invariants(a, out)
            dst[band] = out
            inv["y_max"] = max(inv["y_max"], one["y_max"])
            inv["y_outside_roundoff"] += one["y_outside_roundoff"]
            inv["new_negatives"] += one["new_negatives"]
            inv["finite"] &= one["finite"]
    if inv["new_negatives"] or not inv["finite"] or (
            key not in MONO and inv["y_outside_roundoff"]):
        raise AssertionError((key, inv))
    return inv


def seam_check(source):
    h, w = source.shape[:2]
    join_x, join_y = (w//(2*TILE))*TILE, (h//(2*TILE))*TILE
    # Cross the 768-px boundaries, then meet the real bottom/right edges.
    # Each pair changes lattice phase as well as overlap or physical reach.
    windows = ((join_x-32, join_y-40, join_x+40, join_y+32),
               (w-84, h-76, w, h))
    cases = {"color": ca.Settings(color=1), "mottle": ca.Settings(mottle=1),
             "mottle4": ca.Settings(mottle=1, mottle_scale=4),
             "mottle8": ca.Settings(mottle=1, mottle_scale=8),
             "light": ca.Settings(light=1), "dark": ca.Settings(dark=1),
             "combined": ca.Settings(1, 1, 1, 1)}
    worst = {}
    for label, settings in cases.items():
        worst[label] = []
        for rect in windows:
            ims = []
            for extra in (0, 4):
                outer = padded(rect, source.shape, ca.HALO + extra)
                ims.append(crop(ca.resolve(crop(source, outer), settings, origin=(outer[1], outer[0])),
                                local(rect, outer)))
            a, b = ims
            diff = np.abs(a-b)
            # For near-zero channels, subtraction roundoff scales with the
            # magnitude of the scene RGB triplet, not a unit-relative epsilon.
            mag = np.maximum(np.abs(a), np.abs(b)).max(axis=-1, keepdims=True)
            if np.any(diff > 8 * np.finfo(np.float32).eps * mag):
                raise AssertionError((label, rect, float(diff.max())))
            worst[label].append(float(diff.max()))
    return worst


def failures(rows, diagnostic_only=False):
    errors = []
    def require(detail, passed):
        if not passed:
            errors.append(detail)
    for row in rows:
        group, title, target = (row[k] for k in ("group", "title", "target"))
        if target:
            t = VISIBILITY[target]
            ladders = {"color": (("color", "color_tail", "c50", "c100"),),
                       "mottle": ((None, "low_chroma", "b50", "b100"),),
                       "mono": (("light", "light_tail", "l50", "l100"), ("dark", "dark_tail", "d50", "d100"))}
            for site, linear_metric, half, full in ladders[group]:
                for mode in MODES:
                    if mode not in t or (diagnostic_only and mode == "graded"):
                        continue
                    previous = None
                    for i, key in enumerate((half, full)):
                        d = row["scores"][key][mode]
                        coverage = d["sites"].get(site, [0]*5)[t.get("site_index",1)] if site else d["p99"]
                        max_values, cover_values = t[mode]
                        if i == 0 and mode == "diagnostic" and site == "dark" and "half_dark_coverage" in t:
                            crop_min, site_min = t["half_dark_coverage"]
                            site_ge8 = d["sites"].get(site, [0]*5)[3]
                            require(f"{title} | {mode} {key} | max {d['max']} ≥ {max_values[i]}, "
                                    f"≥8-code coverage {d['ge8']:.3f}% ≥ {crop_min}% crop "
                                    f"and {site_ge8:.3f}% ≥ {site_min}% fixed dark sites",
                                    d["max"] >= max_values[i] and d["ge8"] >= crop_min and site_ge8 >= site_min)
                            previous = d["max"], coverage
                            continue
                        minimum = cover_values[i]
                        require(f"{title} | {mode} {key} | max {d['max']} ≥ {max_values[i]} and coverage {coverage:.2f} ≥ {minimum}",
                                d["max"] >= max_values[i] and coverage >= minimum and
                                (previous is None or (d["max"] > previous[0] and coverage >= previous[1])))
                        previous = d["max"], coverage
                r = row["scores"][full]["linear"][linear_metric]
                h = row["scores"][half]["linear"][linear_metric]
                require(f"{title} | {linear_metric} | 0→50→100% {1.:.3f} → {h:.3f} → {r:.3f}, require ≤{t['linear']:.3f}",
                        r <= t["linear"] and r < h < 1)
        for key, scores in row["scores"].items():
            s = scores["linear"]
            if group == "mono" or group == "sweep":
                value = s["flat_y_rms"]
                require(f"{title} | {key} flat brightness RMS {value:.4f}", FLAT_RMS[0] <= value <= FLAT_RMS[1])
            if group == "detail":
                for metric in ("detail_color", "detail_color_edge", "detail_y_edge"):
                    require(f"{title} | {key} {metric}: {s[metric]:.4f}", s[metric] >= DETAIL_MIN)
                if row["point"]:
                    for metric in ("point_peak", "point_core"):
                        require(f"{title} | {key} {metric}: {s[metric]:.4f}", s[metric] >= POINT_SCREEN)
    return errors


def process_photo(output, directories, definitions, path, expected, sidecars, diagnostic_only=False):
    scratch, stage = directories
    with open_photo(path, expected, sidecars, scratch) as (session, photo):
        photo.update(shape=session.image.shape[:2], reference_white=session.hdr_reference_white_nits,
                     hdr_flags={k: v for k, v in session.adjustments.hdr.model_dump().items() if k.endswith("_enabled")},
                     denoise={mode: getattr(session.denoise, mode).enabled for mode in ("hdr", "sdr")},
                     lane="hdr")
        grade = Grade(session, scratch)
        print("  Native Clean Grain prepared", flush=True)
        with grade.source.map("r") as source:
            rows, cache = init_rows(definitions, source)
            seams = seam_check(source)
        for row in rows:
            row["photo"] = path.name

        def for_state(key, frame, graded=True):
            targets = [(r, c) for r, c in zip(rows, cache, strict=True) if key in states_for(r)]
            with grade.source.map("r") as base, frame.map("r") as candidate:
                for row, cached in targets:
                    rect = row["rect"]
                    src, new = crop(base, rect), crop(candidate, rect)
                    record_linear(row, cached, key, src, new)
                    pixels = display_pixels(acescg_to_linear_srgb(new), row["lift"])
                    store(output, row, cached[0], key, "diagnostic", pixels)
            if graded:
                with grade.render(frame) as result:
                    for row, cached in targets:
                        store(output, row, cached[0], key, "graded", grade_display(crop(result, row["rect"])))

        if not diagnostic_only:
            with grade.render(production=True) as original, grade.render(grade.source) as zero:
                parity = dict(linear_max=0., srgb_max=0)
                for top in range(0, len(zero), 128):
                    a, b = original[top:top+128], zero[top:top+128]
                    parity["linear_max"] = max(parity["linear_max"], float(np.max(np.abs(a-b))))
                    parity["srgb_max"] = max(parity["srgb_max"], int(np.max(np.abs(
                        grade_display(a).astype(np.int16)-grade_display(b).astype(np.int16)))))
                if any(parity.values()):
                    raise AssertionError(("Zero did not match unmodified CPU delivery", parity))
                photo["zero_parity"] = parity
                for row, cached in zip(rows, cache, strict=True):
                    store(output, row, cached[0], "ref", "graded", grade_display(crop(zero, row["rect"])))
        for_state("ref", grade.source, graded=False)
        print("  Baseline checked", flush=True)
        wanted = {key for row in rows for key in states_for(row)} - {"ref"}
        invariant = {}
        for group in ("color", "mottle", "mono", "combined"):
            keys = [k for k in COMBOS[group] if k in wanted]
            if not keys:
                continue
            endpoint = DeliveryFrame(stage / "endpoint.rgb", grade.source.shape)
            view = DeliveryFrame(stage / "mixed.rgb", grade.source.shape)
            end = COMBOS[group][-1]
            if group != "combined":
                halo = ca.MOTTLE_HALO if group == "mottle" else ca.SPECK_HALO
                invariant[end] = run_filter(grade.source, endpoint, end, endpoint_transform(group, end), halo)
            for key in keys:
                if group == "combined":
                    invariant[key] = run_filter(grade.source, endpoint, key, endpoint_transform(group, key), ca.HALO)
                    selected = endpoint
                elif key == end:
                    selected = endpoint
                else:
                    invariant[key] = mix_frame(grade.source, endpoint, view, key)
                    selected = view
                for_state(key, selected, graded=not diagnostic_only)
                if selected is view:
                    view.path.unlink()
                print(f"  {key} rendered", flush=True)
            endpoint.path.unlink()
        return photo, rows, seams, invariant


def run(output, sidecars, selected, diagnostic_only, inspect_failed=False):
    output.parent.mkdir(parents=True, exist_ok=True)
    manifest = {p["name"]: p["sha256"] for p in manifest_files()}
    cv2.setNumThreads(2)
    with TemporaryDirectory(prefix=".artifact-review-", dir=output.parent) as temp:
        staging = Path(temp)
        (staging / "crops").mkdir()
        receipt = dict(rows=[], photos={}, seams={}, invariants={}, visibility=VISIBILITY,
                       flat_rms=FLAT_RMS, detail_min=DETAIL_MIN, point_screen=POINT_SCREEN,
                       combos=COMBOS, diff_gain=12)
        for name, definitions in SCENES.items():
            if selected and name not in selected:
                continue
            print(f"Develop {name}", flush=True)
            raw_path = photo_root() / name
            with TemporaryDirectory(prefix="hdr-artifact-raw-") as tmp:
                scratch = Path(tmp)
                stage = scratch / "candidates"
                stage.mkdir()
                photo, rows, seams, invariant = process_photo(
                    staging, (scratch, stage), definitions, raw_path, manifest[name], sidecars, diagnostic_only)
            receipt["photos"][name] = photo
            receipt["rows"].extend(rows)
            receipt["seams"][name] = seams
            receipt["invariants"][name] = invariant
            for error in failures(rows, diagnostic_only):
                print("  GATE:", error, flush=True)
        receipt["failures"] = failures(receipt["rows"], diagnostic_only)
        if diagnostic_only or receipt["failures"]:
            # Explicit scratch only. Never replace the published gallery with a
            # partial or failed run. Keep numeric evidence, not failed captures.
            if output.resolve() != OUTPUT.resolve():
                output.mkdir(exist_ok=True)
                (output / "evidence.json").write_text(json.dumps(receipt, indent=2, allow_nan=False)+"\n", encoding="utf-8")
            if diagnostic_only:
                return
            if not inspect_failed:
                raise AssertionError(f"{len(receipt['failures'])} visibility or safety gates failed")
        from .review_artifacts_page import write
        write(staging, receipt)
        size = (staging / "index.html").stat().st_size
        if size > LIMIT:
            raise AssertionError(f"Review too large: {size:,} bytes")
        output.mkdir(exist_ok=True)
        (staging / "index.html").replace(output / "index.html")
        # v1 duplicated the embedded PNGs on disk. Keep one copy in v2.
        if (output / "crops").exists():
            rmtree(output / "crops")
        if not receipt["failures"]:
            (output / "evidence.json").unlink(missing_ok=True)
        print(f"{output / 'index.html'} ({size:,} bytes)", flush=True)


if __name__ == "__main__":
    p = ArgumentParser(description=__doc__)
    p.add_argument("--sidecars", required=True, type=Path, help="Folder with the four metadata-only HDRF sidecars")
    p.add_argument("--photo", action="append", choices=SCENES)
    p.add_argument("--diagnostic-only", action="store_true", help="Tuning check only, emits no HTML")
    p.add_argument("--inspect-failed", action="store_true", help="Write a clearly marked draft to a separate scratch folder")
    p.add_argument("--output", type=Path, default=OUTPUT)
    args = p.parse_args()
    if (args.photo or args.diagnostic_only or args.inspect_failed) and args.output.resolve() == OUTPUT.resolve():
        p.error("Choose a separate --output for a partial evaluation")
    run(args.output, args.sidecars, args.photo, args.diagnostic_only, args.inspect_failed)
