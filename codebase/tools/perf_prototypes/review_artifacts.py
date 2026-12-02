"""Render a private Clean Grain review from manifest RAWs and read-only HDRF settings."""
from argparse import ArgumentParser
from functools import lru_cache
from hashlib import sha256
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory

import cv2
import numpy as np
from PIL import Image
import rawpy

from hdr_finisher import denoise_adaptive as ad, denoise_clean_split as split, denoise_grain as grain
from hdr_finisher.color import acescg_to_linear_srgb
from hdr_finisher.denoise_measurement import lens_noise_floor, with_noise_floor
from hdr_finisher.models import DenoiseLiveControls, LensCorrectionSettings, RawImportSettings
from hdr_finisher.raw_import import decode_raw
from tools.denoise_eval import colour_speck_marks as marks, marking_page as marking
from tools.denoise_eval.colour_speck_features import FEATURES
from tools.denoise_eval.colour_speck_trials import check_source
from tools.lib.test_photos import manifest_files
from . import clean_grain_artifacts as ca

OUTPUT = marking.CODEBASE / "output/review-clean-grain-specks-mottle"
LUMA, CHROMA = ca.LUMA, ca.CHROMA
SIDE_NAMES = {"P7310446.ORF", "DSC00786.ARW", "_DSC7970.ARW", "DSC05622.ARW"}
SCENES = {
    "P7310446.ORF": [
        ("color", "S1", "Olympus sky · tiny color peaks", "auto"),
        ("mottle", "S1", "Olympus sky · broad color clouds", "auto"),
        ("mono", "S1", "Olympus sky · pepper and salt", "auto"),
        ("sweep", "S1", "Olympus sky · all three controls", "auto"),
        ("detail", "D4", "Olympus rock texture", None),
    ],
    "DSC00786.ARW": [
        ("color", "S1", "Sony camera body · shadow color peaks", "auto"),
        ("mono", "S2", "Sony camera body · dark grain and pits", "auto"),
        ("mottle", "S2", "Sony camera body · dark surface", "auto"),
        ("detail", "D1", "Red T* lettering", (5648, 475)),
        ("detail", "D2", "MENU lettering · light on dark", (6240, 3030)),
        ("detail", "D3", "Blue S · small colored edge", None),
    ],
    "_DSC7970.ARW": [
        ("color", "S1", "Sony side portrait · gray backdrop specks", "auto"),
        ("mottle", "S1", "Sony side portrait · gray backdrop", "auto"),
        ("mono", "S1", "Sony side portrait · backdrop light and dark peaks", "auto"),
        ("sweep", "S1", "Sony backdrop · all three controls", "auto"),
        ("detail", "D1", "Sony side portrait · eye and lashes", None),
        ("detail", "S2", "Sony side portrait · dark shirt grain", None),
    ],
    "DSC05622.ARW": [
        ("color", "S1", "Sony close portrait · color on the backdrop", "auto"),
        ("mottle", "S1", "Sony close portrait · blurred backdrop", "auto"),
        ("mono", "S1", "Sony close portrait · backdrop light and dark peaks", "auto"),
        ("detail", "D1", "Sony close portrait · iris and lashes", None),
        ("detail", "lip", "Sony close portrait · lips and skin", (4600, 2980)),
    ],
    "IMG_0790.CR2": [
        ("color", "S1", "Marked Canon fire scene · flat dark background", "mark"),
        ("mono", "S1", "Marked Canon fire scene · dark pits", "auto"),
        ("mottle", "S1", "Marked Canon fire scene · deep shadow", "auto"),
        ("detail", "D1", "Canon fire scene · eye and lips", None),
        ("detail", "D3", "Canon fire scene · skirt strands", (2945, 3084)),
    ],
    "DSC08360.ARW": [
        ("detail", "D1", "Night sky · Pleiades", None),
        ("detail", "D2", "Night sky · isolated star A", (1682, 896)),
        ("detail", "D2", "Night sky · isolated star B", (1906, 895)),
        ("detail", "D2", "Night sky · isolated star C", (1989, 1052)),
    ],
    "P7310465.ORF": [
        ("detail", "D1", "Lighthouse · orange point light", (4202, 2336)),
        ("mottle", "S2", "Lighthouse · dusk sky", "auto"),
    ],
    "PA310516.ORF": [
        ("mottle", "S1", "Concrete wall · lighter surface", "auto"),
        ("detail", "D1", "Foliage · red and green leaf edges", (2500, 750)),
        ("detail", "D3", "Foliage · dark fine texture", (2090, 1890)),
    ],
    "DSC00512.ARW": [("detail", "D1", "Glowing red logo · point and color safety", (2451, 2007))],
}
POINTS = {"Night sky · Pleiades": "Pleiades", "Night sky · isolated star A": "Isolated star A",
          "Night sky · isolated star B": "Isolated star B", "Night sky · isolated star C": "Isolated star C",
          "Lighthouse · orange point light": "Orange light", "Glowing red logo · point and color safety": "Red logo"}
VARIANTS = {
    "ref": ("Current (Phase 4)", ca.Settings()),
    "c50": ("Color Specks 50%", ca.Settings(color=.5)),
    "c100": ("Color Specks 100%", ca.Settings(color=1)),
    "rank": ("3×3 rank only 100%", ca.Settings(color=1, color_method="rank")),
    "b50": ("Background Mottling 50%", ca.Settings(mottle=.5)),
    "b100": ("Background Mottling 100% · 1/8", ca.Settings(mottle=1)),
    "b4": ("Background Mottling 100% · 1/4", ca.Settings(mottle=1, mottle_scale=4)),
    "m50": ("Mono Specks 50%", ca.Settings(light=.5, dark=.5)),
    "m100": ("Mono Specks 100%", ca.Settings(light=1, dark=1)),
    "l50": ("Light Specks 50%", ca.Settings(light=.5)),
    "l100": ("Light Specks 100%", ca.Settings(light=1)),
    "d50": ("Dark Specks 50%", ca.Settings(dark=.5)),
    "d100": ("Dark Specks 100%", ca.Settings(dark=1)),
    "l50d100": ("Light 50% · Dark 100%", ca.Settings(light=.5, dark=1)),
    "l100d50": ("Light 100% · Dark 50%", ca.Settings(light=1, dark=.5)),
    "pre": ("Before wavelet · Mono Specks 100%", ca.Settings(light=1, dark=1)),
    "stress": ("Without point-light protection · stress test", ca.Settings(light=1, dark=1, protect_light=False)),
    "all50": ("All three 50%", ca.Settings(color=.5, mottle=.5, light=.5, dark=.5)),
    "all100": ("All three 100%", ca.Settings(color=1, mottle=1, light=1, dark=1)),
}
LANES = {
    "color": ("c50", "c100", "rank"),
    "mottle": ("b50", "b100", "b4"),
    "mono": ("m50", "m100", "l50", "l100", "d50", "d100", "l50d100", "l100d50", "pre"),
    "sweep": ("c50", "c100", "b50", "b100", "m50", "m100", "l50", "l100", "d50", "d100", "all50", "all100"),
    "detail": ("all50", "all100"),
}
CAPS = {"flat_y_rms_min": .85, "flat_y_rms_max": 1.15, "point_luma_min": .98, "detail_projection_min": .95,
        "loop_roundoff_eps": 8, "review_limit_bytes": 30_000_000}


def crop(image, rect):
    l, t, r, b = rect
    return image[t:b, l:r]


def local(inner, outer):
    return tuple(v - outer[i % 2] for i, v in enumerate(inner))


def padded(rect, shape, halo):
    l, t, r, b = rect
    h, w = shape[:2]
    return max(0, (l-halo)//4*4), max(0, (t-halo)//4*4), min(w, -(-(r+halo)//4)*4), min(h, -(-(b+halo)//4)*4)


def centered(x, y, size, bounds):
    l, t, r, b = bounds
    w, h = min(size[0], r-l), min(size[1], b-t)
    left, top = min(max(l, x-w//2), r-w), min(max(t, y-h//2), b-h)
    return left, top, left+w, top+h


class Phase4:
    """Exactly the CPU delivery tile resolve, cropped without full output."""
    def __init__(self, source, model, controls, fit, pre=False):
        self.source, self.ws = source, source.shape[:2]
        self.model, self.controls, self.fit, self.pre = model, controls, fit, pre
        self.spots, self.fringes = grain._colour_controls(controls)
        self.spots = self.spots and controls.color_splotches > 0
        self.margin = split.colour_margin(self.spots, self.fringes, self.spots and controls.splotch_size == "large",
                                          controls.protect_color_edges)
        self.tile = lru_cache(maxsize=18)(self._tile)

    def read(self, y, x, b, r):
        if not self.pre:
            return self.source[y:b, x:r]
        bounds = (x, y, r, b)
        outer = padded(bounds, self.ws, ca.SPECK_HALO)
        src = ca.mono_specks(crop(self.source, outer), 1, 1)
        return crop(src, local(bounds, outer))

    def _tile(self, y, x):
        base, source_y, qvar, core = grain._split_tile(
            self.read, *self.ws, (y, x), ad.TILE_SIZE, self.margin, self.model, self.controls, self.fit)
        if not (self.spots or self.fringes):
            return base[core].copy()
        fringe, spots = split.colour_deltas(base, source_y, qvar, self.controls,
                                            splotches=self.spots, fringes=self.fringes)
        return split.apply(base[core], None if fringe is None else fringe[core],
                           None if spots is None else spots[core], self.controls.color_splotches)

    def __call__(self, rect):
        l, t, r, b = rect
        out = np.empty((b-t, r-l, 3), np.float32)
        s = ad.TILE_SIZE
        for y in range(t//s*s, b, s):
            for x in range(l//s*s, r, s):
                a, h, c, k = max(l, x), max(t, y), min(r, x+s), min(b, y+s)
                out[h-t:k-t, a-l:c-l] = self.tile(y, x)[h-y:k-y, a-x:c-x]
        return out


def setup(name, sidecars, verified, mark_lens_off, recorded):
    path = check_source(name, verified)
    if recorded is not None:
        source = recorded[name]
        if source["sha256"] != verified:
            raise ValueError(f"Recorded settings do not describe the verified RAW: {name}")
        controls = DenoiseLiveControls.model_validate(source["settings"])
        settings = RawImportSettings.model_validate(source["raw"])
        grade = source["hdr_grade"]
        from_sidecar = source["sidecar"]
    elif name in SIDE_NAMES and sidecars:
        sidepath = sidecars / (name + ".hdrf")
        side = json.loads(sidepath.read_text(encoding="utf-8"))["grade"]
        if side["source"]["fingerprint_sha256"] != verified:
            raise ValueError(f"{sidepath.name} does not describe the verified library RAW")
        lane = side["denoise"]["hdr"]
        if not lane["enabled"] or lane["controls"]["method"] != "clean_grain":
            raise ValueError(f"{name} was not saved with HDR Clean Grain on")
        controls = DenoiseLiveControls.model_validate(lane["controls"])
        settings = RawImportSettings.model_validate(side["source"]["raw_import_settings"])
        grade = {k: side["global_adjustments"]["hdr"].get(k) for k in (
            "exposure", "shadows", "blacks", "midtones", "highlights", "whites", "detail", "detail_section_enabled",
            "tone_section_enabled", "contrast", "vibrance", "saturation", "white_balance_kelvin", "tint",
            "highlight_compression_mode", "highlight_compression_target_nits")}
        from_sidecar = True
    else:
        controls = DenoiseLiveControls(splotch_size="large")
        settings = RawImportSettings.model_validate({"lens": {"mode": "off"}, "pixel_cleanup": {
            "even_out_specks": True, "speck_threshold": 2.5, "remove_hot_pixels": False}})
        grade, from_sidecar = {}, False
    if mark_lens_off:
        settings = settings.model_copy(update={"lens": LensCorrectionSettings(mode="off")})
    rgb, metadata = decode_raw(path, settings)
    with rawpy.imread(str(path)) as raw:
        flip = raw.sizes.flip
    floor = lens_noise_floor(metadata)
    data = dict(sha256=verified, settings=controls.model_dump(), raw=settings.model_dump(mode="json"),
                lens_applied=bool(metadata.get("lens_correction", {}).get("applied")), noise_floor=floor is not None,
                sidecar=from_sidecar, hdr_grade=grade, orientation=flip, shape=list(rgb.shape[:2]))
    return rgb, flip, ad.AdaptiveControls(**controls.model_dump()), floor, data


def metric_planes(rgb):
    y, _, _, c = ca.coordinates(rgb)
    # Independent residual scales, never the proposal classifier or mask.
    yc = y - cv2.GaussianBlur(y, (7, 7), 1.2)
    cc = ca.length(c - cv2.GaussianBlur(c, (7, 7), 1.2))
    coarse = cv2.GaussianBlur(c, (0, 0), 6.) - cv2.GaussianBlur(c, (0, 0), 27.)
    return y, yc, cc, coarse


def rms(field):
    return float(np.sqrt(np.mean(np.square(field), dtype=np.float64)))


def choose(region, mode, size):
    """Select using Phase 4 only, never the size of a candidate's win."""
    y, yc, cc, band = metric_planes(region)
    h, w = y.shape
    ww, hh = min(w, size[0]), min(h, size[1])
    best, selected = -np.inf, (w//2, h//2)
    for yy in range(hh//2, h-(hh-1)//2+1, 32):
        for xx in range(ww//2, w-(ww-1)//2+1, 32):
            here = centered(xx, yy, (ww, hh), (0, 0, w, h))
            ys, yyf, ch, co = (crop(img, here) for img in (y, yc, cc, band))
            yrms = rms(yyf) + 1e-7
            luma_dom = np.quantile(np.abs(cv2.GaussianBlur(ys, (0, 0), 3) -
                                        cv2.GaussianBlur(ys, (0, 0), 12)), .85)
            flat = 1 + luma_dom / (yrms + max(float(np.median(ys)), 0) * .025)
            if mode == "color":
                score = np.quantile(ch, .997) / flat
            elif mode == "mono":
                score = min(np.quantile(yyf, .998), -np.quantile(yyf, .002)) / (yrms * flat)
            else:
                score = rms(co) / flat
            if score > best:
                best, selected = score, (xx, yy)
    return selected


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


def point_score(ref, sample, bounds):
    a, b = ref @ LUMA, sample @ LUMA
    site = crop(a, bounds)
    cy, cx = np.unravel_index(np.argmax(site), site.shape)
    cx, cy = int(cx + bounds[0]), int(cy + bounds[1])
    near = centered(cx, cy, (11, 11), (0, 0, a.shape[1], a.shape[0]))
    core = centered(cx, cy, (3, 3), near)
    bg = float(np.median(crop(a, near)))
    return {"point_xy": [cx, cy], "point_peak": ratio(float(b[cy, cx]-bg), float(a[cy, cx]-bg)),
            "point_core": ratio(float(np.sum(crop(b, core)-bg)), float(np.sum(crop(a, core)-bg)))}


def exposure(grade, mode, y):
    authored = float(grade.get("exposure") or 0)
    anchor = max(float(np.quantile(y, .90 if mode == "detail" else .50)), 1e-6)
    lift = np.log2((.16 if mode == "detail" else .094)/anchor) - authored
    return authored, round(float(np.clip(lift, 0, 6)), 2)


def store_png(output, image, ev):
    pixels = marking.display_pixels(acescg_to_linear_srgb(image), ev)
    name = "crops/" + sha256(pixels.tobytes() + str(pixels.shape).encode()).hexdigest()[:20] + ".png"
    target = output / name
    if not target.exists():
        Image.fromarray(pixels).save(target, optimize=True)
    return name


def seam_check(current, pre, rect):
    # Two independently padded views cross shipping tile joins and deliberately
    # differ by four native pixels in 8-grid phase.
    l, t, r, b = rect
    boxes = [padded((l-28, t, r, b+32), current.ws, ca.HALO),
             padded((l, t-28, r+32, b), current.ws, ca.HALO)]
    base = [current(box) for box in boxes]
    results = {}
    for key in ("c100", "rank", "b100", "b4", "m100", "l100", "d100", "stress", "all100", "pre"):
        if key == "pre":
            # The source wrapper's true padding before the exact wavelet.
            views = [crop(pre.read(box[1], box[0], box[3], box[2]), local(rect, box)) for box in boxes]
        else:
            views = [crop(ca.resolve(src, VARIANTS[key][1], origin=(box[1], box[0])), local(rect, box))
                     for src, box in zip(base, boxes)]
        diff = np.abs(views[0]-views[1])
        bound = CAPS["loop_roundoff_eps"] * np.spacing(np.maximum(1., np.maximum(np.abs(views[0]), np.abs(views[1]))))
        results[key] = dict(max=float(diff.max()), over=int(np.count_nonzero(diff > bound)))
    return results


def row(output, phase, pre, mode, title, photo, rect, grade, flip, point=None):
    outer = padded(rect, phase.ws, ca.HALO)
    src = phase(outer)
    core = local(rect, outer)
    current = marking.sensor_view(crop(src, core), flip)
    planes = metric_planes(current)
    masks = metric_masks(planes)
    authored, lift = exposure(grade, mode, planes[0])
    variants = ["ref", *LANES[mode]]
    if mode == "detail" and point is not None:
        variants.extend(("m100", "pre", "stress"))
    elif mode == "detail" and ("lettering" in title or "Blue S" in title):
        variants.extend(("c100", "rank", "m100"))
    ref_stats = metric_values(planes, masks)
    ref_features = features(current) if mode == "detail" else None
    scores, imgs = {}, {}
    for key in variants:
        _, settings = VARIANTS[key]
        if key == "pre":
            result = pre(rect)
        else:
            result = crop(ca.resolve(src, settings, origin=(outer[1], outer[0])), core)
        result = marking.sensor_view(result, flip)
        imgs[key] = store_png(output, result, authored + lift)
        vals = metric_values(metric_planes(result), masks)
        inv = ca.invariants(current, result)
        if not inv["finite"] or inv["new_negatives"]:
            raise AssertionError((photo, title, key, inv))
        if not (settings.dark or settings.light) and inv["y_outside_roundoff"]:
            raise AssertionError((photo, title, key, inv))
        scores[key] = {k: ratio(v, ref_stats[k]) for k, v in vals.items()}
        scores[key].update(inv)
        if ref_features is not None:
            scores[key].update(dict(zip(("detail_color", "detail_color_edge", "detail_y_edge"),
                                        (projected(a, b) for a, b in zip(ref_features, features(result))), strict=True)))
            if point is not None:
                scores[key].update(point_score(current, result, point))
        if mode == "mono" and key not in ("ref", "pre"):
            fine = scores[key]["flat_y_rms"]
            if not CAPS["flat_y_rms_min"] <= fine <= CAPS["flat_y_rms_max"]:
                raise AssertionError((title, key, "fine luma RMS", fine))
        if mode == "detail" and key in ("all50", "all100", "m100", "c100"):
            for metric, minimum in (
                ("point_peak", CAPS["point_luma_min"]), ("point_core", CAPS["point_luma_min"]),
                ("detail_color", CAPS["detail_projection_min"]), ("detail_color_edge", CAPS["detail_projection_min"]),
                ("detail_y_edge", CAPS["detail_projection_min"]),
            ):
                value = scores[key].get(metric)
                if value is not None and value < minimum:
                    raise AssertionError((title, key, metric, value))
    return dict(group=mode, title=title, photo=photo, rect=list(rect), shape=list(current.shape[:2]),
                exposure=authored, lift=lift, median_y=float(np.median(planes[0][masks[0]])), baseline=ref_stats,
                tail_pixels=dict(zip(("color", "light", "dark"), map(lambda f: int(f.sum()), masks[1:]), strict=True)),
                images=imgs, scores=scores)


def mark_scores(current, name, authored, flip, sensor_shape):
    totals = {k: [] for k in ("ref", "rank", "c100")}
    h, w = sensor_shape
    for p in (p for p in authored if p["file"] == name):
        x, y = p["sensor_x"], p["sensor_y"]
        rect = (x-16, y-16, x+17, y+17)
        if min(rect[:2]) < 0 or rect[2] > w or rect[3] > h:
            continue
        view = marks.oriented_rect(rect, w, h, flip)
        outer = padded(view, current.ws, ca.SPECK_HALO)
        src = current(outer)
        for key in totals:
            ans = ca.resolve(src, VARIANTS[key][1], origin=(outer[1], outer[0]))
            ans = marking.sensor_view(crop(ans, local(view, outer)), flip)
            c = ca.coordinates(ans)[3]
            u, v = np.indices((33, 33)) - 16
            around = ((u ** 2 + v ** 2) >= 16) & ((u ** 2 + v ** 2) <= 49)
            typical = np.median(c[around], axis=0)
            sigma = float(np.median(ca.length(c[around] - typical))) + .001
            excursion = float(ca.length(c[16, 16]-typical))
            totals[key].append([excursion, excursion/sigma])
    ref = np.array(totals["ref"])
    cohort = ref[:, 1] > 2.5
    stats = {}
    for key, samples in totals.items():
        ar = np.array(samples)
        stats[key] = dict(median_residual_ratio=float(np.median(ar[cohort, 0]/ref[cohort, 0])) if cohort.any() else None,
                          below_current_noise_cut=int(np.count_nonzero(cohort & (
                              ar[:, 0] <= 2.5*ref[:, 0]/np.maximum(ref[:, 1], 1e-9)))))
    return {"marks": len(cohort), "strong_current_marks": int(cohort.sum()), "scores": stats}


def views(receipt, output, name, phase, pre, flip, data, scenes, areas, authored):
    h, w = marking.sensor_view(phase.source, flip).shape[:2]
    orient = lambda rect: marks.oriented_rect(rect, w, h, flip)
    for mode, aid, title, center in scenes:
        print(f"  {title}", flush=True)
        area = (0, 0, w, h) if aid not in areas else marks.rectangle(areas[aid], w, h)
        l, t, r, b = area
        size = (240, 192) if mode in ("mottle", "sweep") else (208, 152)
        if center == "auto":
            xy = choose(marking.sensor_view(phase(orient(area)), flip), mode, size)
            center = (l+xy[0], t+xy[1])
        if center == "mark":
            pts = [(p["sensor_x"], p["sensor_y"]) for p in authored
                   if p["file"] == name and p["area_id"] == aid and l <= p["sensor_x"] < r and t <= p["sensor_y"] < b]
            residual = metric_planes(marking.sensor_view(phase(orient(area)), flip))[2]
            center = max(pts, key=lambda p: residual[p[1]-t, p[0]-l]) if pts else None
        if center is None:
            center = ((l+r)//2, (t+b)//2)
        bounds = centered(*center, size, area)
        point = None
        if title in POINTS:
            fp = next(f[3] for f in FEATURES if f[0] == POINTS[title])
            point = (max(0, l + fp[0]-bounds[0]), max(0, t + fp[1]-bounds[1]),
                     min(bounds[2]-bounds[0], l + fp[2]-bounds[0]),
                     min(bounds[3]-bounds[1], t + fp[3]-bounds[1]))
        result = row(output, phase, pre, mode, title, name, orient(bounds), data["hdr_grade"], flip, point)
        result["sensor_rect"] = bounds
        receipt["rows"].append(result)


def render(output, sidecars, selected, recorded):
    (output / "crops").mkdir()
    area_set, authored = marks.inputs()
    verified = {p["name"]: p["sha256"] for p in manifest_files()}
    receipt = dict(rows=[], photos={}, marks={}, seams={}, limits=CAPS, variants={k: v[0] for k, v in VARIANTS.items()})
    for name in (n for n in SCENES if not selected or n in selected):
        print(f"Develop {name}", flush=True)
        for lens_off in ([False, True] if name == "_DSC7970.ARW" else [False]):
            rgb, flip, controls, floor, data = setup(name, sidecars, verified[name], lens_off, recorded)
            h, w = marking.sensor_view(rgb, flip).shape[:2]
            model = with_noise_floor(ad.estimate_adaptive_model(rgb, workers=1), floor)
            fit = grain.fit_grain(*rgb.shape[:2], lambda y, x, b, r: rgb[y:b, x:r], model, controls)
            current, pre = (Phase4(rgb, model, controls, fit, pre=key) for key in (False, True))
            if not lens_off:
                receipt["photos"][name] = data
            if name == "IMG_0790.CR2" or lens_off:
                receipt["marks"][name] = mark_scores(current, name, authored["marks"], flip, (h, w))
            if lens_off:
                scenes = [("color", "S1", "Marked Sony gray backdrop · lens off for mark registration", "mark")]
            else:
                scenes = SCENES[name]
            views(receipt, output, name, current, pre, flip, data, scenes,
                  {a["id"]: a for a in area_set[name]}, authored["marks"])
            if name in ("_DSC7970.ARW", "P7310446.ORF") and not lens_off:
                x, y = 512 * (rgb.shape[1]//1024), 512 * (rgb.shape[0]//1024)
                receipt["seams"][name] = seam_check(current, pre, (x-32, y-40, x+40, y+32))
            current.tile.cache_clear()
            pre.tile.cache_clear()
            del current, pre, rgb
    if any(v["over"] for results in receipt["seams"].values() for v in results.values()):
        raise AssertionError(receipt["seams"])
    (output / "evidence.json").write_text(json.dumps(receipt, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    from .review_artifacts_page import write
    write(output, receipt)
    size = sum(p.stat().st_size for p in output.rglob("*") if p.is_file())
    if size > CAPS["review_limit_bytes"]:
        raise AssertionError(f"Review too large: {size:,} bytes")
    return size


def run(output, sidecars, selected, recorded):
    output.parent.mkdir(parents=True, exist_ok=True)
    # Keep the published gallery readable if development or validation fails.
    with TemporaryDirectory(prefix=".clean-grain-review-", dir=output.parent) as temp:
        stage = Path(temp)
        size = render(stage, sidecars, selected, recorded)
        output.mkdir(exist_ok=True)
        if (output / "crops").exists():
            shutil.rmtree(output / "crops")
        for name in ("crops", "evidence.json", "index.html"):
            (stage / name).replace(output / name)
    print(f"{output / 'index.html'} ({size:,} bytes)", flush=True)


if __name__ == "__main__":
    p = ArgumentParser(description=__doc__)
    inputs = p.add_mutually_exclusive_group()
    inputs.add_argument("--sidecars", type=Path, help="Folder with the four HDRF sidecars (read only)")
    inputs.add_argument("--recorded-settings", type=Path, help="Replay verified RAW settings from an existing evidence.json")
    p.add_argument("--photo", action="append", choices=SCENES)
    p.add_argument("--output", type=Path, default=OUTPUT)
    args = p.parse_args()
    if args.photo and args.output.resolve() == OUTPUT.resolve():
        p.error("Choose a separate --output for a partial --photo review")
    recorded = json.loads(args.recorded_settings.read_text(encoding="utf-8"))["photos"] if args.recorded_settings else None
    cv2.setNumThreads(2)
    run(args.output, args.sidecars, args.photo, recorded)
