"""Registered Clean Grain CN quality metrics for the locked Grade driver."""
import json
from pathlib import Path
import sys

import colour
import cv2
import numpy as np

from hdr_finisher import denoise_adaptive as ad, denoise_clean_split as split
from hdr_finisher.denoise_grain import CHROMA, _clipped_cn_fringe
from hdr_finisher.color import acescg_to_linear_srgb
from hdr_finisher.denoise_clean_cn import MARGIN, blend, chroma_nlm


def lab(rgb):
    return colour.XYZ_to_Lab(colour.RGB_to_XYZ(np.clip(acescg_to_linear_srgb(rgb), 0, 1), "sRGB"))


def perceptual_difference(first, second):
    delta = colour.delta_E(first, second, method="CIE 2000")
    return {"mean": float(delta.mean()), "p99": float(np.percentile(delta, 99))}


def difference(first, second):
    return perceptual_difference(lab(first), lab(second))


def png(first, second, rect):
    x0, y0, x1, y1 = rect
    a, b = [read_capture(p)[y0:y1, x0:x1] / 255 for p in (first, second)]
    # Scale and crop already match. Skip identical pixels (including UI),
    # but keep them in the percentile and the denominator.
    changed = np.any(a != b, axis=-1)
    delta = np.zeros(changed.shape)
    if changed.any():
        lab_a, lab_b = [colour.XYZ_to_Lab(colour.sRGB_to_XYZ(v[changed])) for v in (a,b)]
        delta[changed] = colour.delta_E(lab_a, lab_b, method="CIE 2000")
    return dict(mean=float(delta.mean()),p99=float(np.percentile(delta,99)),different=int(changed.sum()))


def profile(rgb, line):
    x, y = line
    offsets = np.arange(-16., 17., dtype=np.float32)
    linear = acescg_to_linear_srgb(rgb)
    plane = cv2.GaussianBlur(linear[...,0]-linear[...,1], (0,0), .75, borderType=cv2.BORDER_REPLICATE)
    xx, yy = np.broadcast_arrays(x[:,None]-offsets,y[:,None])
    return cv2.remap(plane, xx.copy().astype(np.float32), yy.copy().astype(np.float32),
                     cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101)


def edge_anchor(reference, line):
    p = cv2.GaussianBlur(profile(reference,line).mean(axis=0)[None,:], (0,0), 1.,
                         borderType=cv2.BORDER_REPLICATE)[0]
    return int(np.argmax(np.diff(p)[10:23]) + 11)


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


def rim_red_gain(current, candidate):
    """Linear display red before clipping or the Grade transfer curve."""
    stock = acescg_to_linear_srgb(current)
    dark = stock.max(axis=-1) <= .0022
    assert dark.any(), "No stock-dark pixels in the fixed ROG inner-rim crop"
    gain = (acescg_to_linear_srgb(candidate)[..., 0] - stock[..., 0])[dark]
    # 0.001 linear is about three code values in the near-black sRGB toe.
    return {"dark_pixels": int(dark.sum()), "max": float(gain.max()),
            "p99": float(np.percentile(gain, 99))}


# DSC00786 native coordinates registered to the High ISO Grade captures.
# The full right box intersects the star tip. Its inset measures plate only.
RED_T_REGIONS = {
    "above": (5376, 244, 5576, 284),
    "between": (5496, 434, 5556, 514),
    "right": (5736, 394, 5796, 514),
    "right_dark": (5761, 394, 5796, 514),
    "far": (5926, 124, 6126, 274),
    "stroke": (5426, 304, 5536, 334),
}
# Outline traced on the independent High ISO S. The plate polygon excludes
# the metal 7, bevel and black trim from the 4–30 native pixel ring.
BLUE_INK = [
    (5011,2348), (5013,2383), (5035,2399), (5058,2406), (5101,2407), (5138,2395),
    (5174,2378), (5206,2381), (5211,2387), (5207,2401), (5168,2430), (5178,2441),
    (5194,2447), (5218,2439), (5256,2406), (5263,2388), (5258,2369), (5248,2357),
    (5231,2348), (5207,2342), (5164,2344), (5104,2368), (5075,2370), (5066,2364),
    (5068,2352), (5094,2336), (5098,2330), (5097,2319), (5084,2311), (5054,2312), (5030,2328),
]
BLUE_PLATE = [
    (5037,2273), (5267,2271), (5346,2321), (5339,2347), (5215,2510),
    (5140,2470), (5037,2400), (5010,2372), (4994,2362), (4976,2358), (4986,2343),
]


def red_lettering(rgb, x, y):
    rg = rgb[..., 0] - rgb[..., 1]
    h, w = rg.shape
    return {key: float(rg[t-y:b-y, l-x:r-x].mean())
            for key, (l,t,r,b) in RED_T_REGIONS.items()
            if x <= l < r <= x+w and y <= t < b <= y+h}


def blue_lettering(rgb, x, y):
    def polygon(points):
        mask = np.zeros(rgb.shape[:2], dtype=np.uint8)
        cv2.fillPoly(mask, [np.asarray(points, dtype=np.int32) - (x, y)], 1)
        return mask

    ink = polygon(BLUE_INK)
    distance = cv2.distanceTransform(1-ink, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    ring = (polygon(BLUE_PLATE) > 0) & (distance >= 4) & (distance <= 30)
    interior = cv2.distanceTransform(ink, cv2.DIST_L2, cv2.DIST_MASK_PRECISE) > 5
    rg, bg = (rgb[..., 0]-rgb[..., 1])[ring], (rgb[..., 2]-rgb[..., 1])[ring]
    return dict(red_tint=float(rg.mean()), blue_tint=float(bg.mean()),
                chroma_p95=float(np.percentile(np.hypot(rg,bg), 95)),
                colour_spread=float(np.sqrt(rg.var()+bg.var())),
                blue_ink=float((rgb[..., 2]-rgb[..., 1])[interior].mean()))


def check_lettering(id, images, x, y):
    red = id == "red-lettering"
    score = red_lettering if red else blue_lettering
    rows = {key: score(acescg_to_linear_srgb(images[key]), x, y) for key in ("current", "cn")}
    current, cn = rows["current"], rows["cn"]
    if red:
        # The near-black samples must lose at least half their red bias,
        # while the sign still holds 95% of its stock red.
        assert all(abs(cn[key]) <= .5 * current[key] for key in ("above", "between", "right_dark")), rows
        assert cn["stroke"] >= .95 * current["stroke"], rows
    else:
        # Both the variation and the upper end of the ring's colour must
        # fall. A uniformly tinted ring should not pass a variance check.
        assert cn["colour_spread"] <= .65 * current["colour_spread"], rows
        assert cn["chroma_p95"] <= .75 * current["chroma_p95"], rows
        assert cn["blue_ink"] >= .98 * current["blue_ink"], rows
    return rows


def display_rgb(image):
    rgb = np.clip(acescg_to_linear_srgb(image), 0, 1)
    return 255 * np.where(rgb <= .0031308, 12.92 * rgb, 1.055 * rgb ** (1 / 2.4) - .055)


def display_chroma(image):
    rgb = display_rgb(image)
    return rgb[..., [0, 2]] - rgb[..., 1:2]


def flat_patches(image, width):
    radius = width // 2
    return cv2.blur(image, (width, width))[radius:-radius, radius:-radius]


def warmth(image, width):
    rb = flat_patches(image[..., 0] - image[..., 2], width)
    return dict(mean=float(rb.mean()), patchStd=float(rb.std()), minimum=float(rb.min()))


def check_shadow(id, images):
    # 15 native pixels match the 31-device-pixel patches at 200%. Bound hue
    # drift by the chroma *across* the stock hue, not desaturation toward
    # neutral. A hue angle alone is unstable on the near-neutral camera body.
    patches = {key: lab(flat_patches(images[key], 15))[..., 1:] for key in ("current", "cn")}
    original, cleaned = (patches[key].mean(axis=(0, 1)) for key in ("current", "cn"))
    length = np.linalg.norm(original)
    if length > 1:
        cross = abs(original[0] * cleaned[1] - original[1] * cleaned[0]) / length
        assert original @ cleaned >= 0, (id, original, cleaned)
    else:
        cross = np.linalg.norm(cleaned - original)
    spread = {key: float(np.linalg.norm(values.std(axis=(0, 1)))) for key, values in patches.items()}
    assert cross <= 1 and spread["cn"] <= spread["current"], (id, cross, spread)
    rows = dict(hueDrift=float(cross), patchSpread=spread)
    if id == "chair":
        rows["warmth"] = {key: warmth(display_rgb(images[key]), 15) for key in ("current", "cn")}
        assert_chair_warmth(rows["warmth"])
    return rows


def assert_chair_warmth(rows):
    # The approved subtractive-only endpoint must not lose more than 1.5
    # display codes of warmth, increase patchiness or cool the coldest patch.
    stock, cn = rows["current"], rows["cn"]
    assert cn["mean"] >= stock["mean"] - 1.5, rows
    assert cn["patchStd"] <= stock["patchStd"], rows
    assert cn["minimum"] >= stock["minimum"], rows


def check_grade_chair(files):
    rows = {}
    for key, file in files.items():
        rgb = cv2.imread(file, cv2.IMREAD_COLOR)[300:860, 90:940, ::-1].astype(np.float32)
        rows[key] = warmth(rgb, 31)
    assert_chair_warmth(rows)
    return rows


def read_capture(file):
    return cv2.imread(file, cv2.IMREAD_COLOR)[..., ::-1].astype(np.float32)


def red_background(rgb, *, picture_only=False):
    red = cv2.blur(rgb[..., 0] - rgb[..., 1], (25, 25))
    mask = np.zeros(red.shape, dtype=bool)
    if picture_only:
        # Inset the actual 1408x794 Grade picture by the blur radius.
        mask[250:984, 100:2100] = True
    else:
        # Steve's original screen, including some non-picture area.
        mask[250:1150, 40:2200] = True
    mask[400:900, 840:1440] = False
    v = red[mask]
    return dict(mean=float(v.mean()), p99=float(np.percentile(v, 99)), std=float(v.std()))


def check_grade_red_background(files):
    rows = {key: {name: red_background(rgb, picture_only=(name == "picture"))
                  for name in ("brief", "picture")}
            for key, file in files.items() for rgb in (read_capture(file),)}
    assert rows["cn"]["brief"]["p99"] <= 5.6, rows
    # Freeze the picture-only limit from the approved mottle2 comparator.
    # No alternate filter is required to keep testing the same cap.
    assert rows["cn"]["picture"]["p99"] <= 6.108799934387207, rows
    return rows


def rim_cool_gain(current, cn, width):
    # Desaturating a warm rim can turn it cyan without increasing overall
    # chroma. Check green and blue relative to red, independently.
    gain = (cn[..., 1:] - cn[..., :1]) - (current[..., 1:] - current[..., :1])
    v = flat_patches(gain, width)
    return dict(zip(("green", "blue"),
                    (dict(mean=float(b.mean()), p99=float(np.percentile(b, 99)))
                     for b in np.moveaxis(v, -1, 0))))


def check_rim_cool(images, limits, width):
    result = rim_cool_gain(images["current"], images["cn"], width)
    assert all(row["mean"] <= limits[0] and row["p99"] <= limits[1] for row in result.values()), result
    return result


def check_grade_rim(capture):
    return check_rim_cool({key: read_capture(file)[430:480, 1186:1236] for key, file in capture.items()},
                          (.25, .5), 9)


def check_subtractive(before, after, *, half=False, shift=0):
    chroma = lambda im: np.linalg.norm(im @ split.CHROMA.T, axis=-1)
    gain = chroma(after) - chroma(before)
    if half:
        # GPU comparison is after packing the base and endpoint, rounding
        # the composite, and (after the Y shift) storing RGBA16F.
        # Include half a quantization step per conversion on both routes.
        # Use unit roundoff, not a fixed allowance that hides dark pixels.
        norm = lambda v: np.linalg.norm(v, axis=-1)
        # The first two rounds happen before a potentially negative Grain
        # Evenness shift. A dark final pixel can have a larger pre-shift
        # value, so a bound based only on the final RGB would be too small.
        pre = norm(before - shift) + norm(after - shift)
        post = norm(before) + norm(after)
        # Evenness itself is packed independently. Include the value used
        # to predict the pre-shift RGB in the rounding envelope.
        packed_shift = 2 * np.sqrt(3) * np.abs(np.broadcast_to(shift, before.shape)[..., 0])
        tolerance = (2 * pre + post + packed_shift) * 2**-11 + 8 * np.sqrt(3) * 2**-25
    else:
        tolerance = 8 * np.finfo(np.float32).eps * (
            np.linalg.norm(before, axis=-1) + np.linalg.norm(after, axis=-1)) + 1e-12
    report = dict(pixels=int(gain.size), excessPixels=int(np.count_nonzero(gain > tolerance)),
                  largestGain=float(gain.max()), largestExcess=float(np.max(gain - tolerance)))
    assert not report["excessPixels"], report
    return report


def plate_steps(chroma, x, y):
    """Scan all 8-pixel strip pairs in the two registered flat-plate lanes."""
    # The strips avoid ink and the edge of the camera plate. Coordinates
    # refer to the original RAW, not to a screenshot or a chosen tile grid.
    def step(plane, along, across):
        row = plane[:, along].mean(axis=1)
        return max(float(np.linalg.norm(row[i-8:i].mean(axis=0) - row[i:i+8].mean(axis=0)))
                   for i in across)

    return dict(
        plateHorizontal=step(chroma, slice(5376-x, 5706-x), range(214-y, 257-y)),
        plateVertical=step(chroma.transpose(1, 0, 2), slice(289-y, 394-y), range(5786-x, 5827-x)),
    )


def check_seams(single, tiled, stock, x, y, join_x, join_y):
    chroma = display_chroma(single)
    rows = plate_steps(chroma, x, y)
    # Across each tile join, compare the mean chroma on either side with
    # the same two strips from the untiled result. Also bound per-pixel
    # differences, so alternating discrepancies cannot cancel in the mean.
    def join(plane, at):
        before, after = plane[at-8:at], plane[at:at+8]
        return float(np.linalg.norm(after.mean((0, 1)) - before.mean((0, 1))))

    change = display_chroma(tiled) - chroma
    tile_x, tile_y = join(change.transpose(1, 0, 2), join_x-x), join(change, join_y-y)
    p99 = float(np.percentile(np.linalg.norm(change, axis=-1), 99))
    rows.update(tileHorizontal=tile_y, tileVertical=tile_x, tileP99=p99)
    assert max(rows.values()) < 1, rows

    # The weak magenta outside the old lettering zone should also recede.
    # A feathered zone alone could pass the step check with the cast intact.
    original = display_chroma(stock)
    for tag, (l, t, r, b) in {
        "above": (5376, 194, 5726, 229),
        "below": (5376, 239, 5726, 274),
        "right": (5816, 274, 5888, 474),
    }.items():
        sl = np.s_[t-y:b-y, l-x:r-x]
        prior = np.linalg.norm(original[sl].mean((0, 1)))
        ratio = float(np.linalg.norm(chroma[sl].mean((0, 1))) / prior)
        assert ratio <= .65, (tag, ratio)
        rows[tag + "CastFraction"] = ratio
    return rows


def tiled_cn(stock, start, shift, qvar, core, span):
    """Stitch the same globally phased endpoint with the shipped CN halo."""
    rows, cols = core
    out = np.empty((rows.stop-rows.start, cols.stop-cols.start, 3), dtype=np.float32)
    reach = MARGIN
    for y in range(rows.start, rows.stop, span):
        for x in range(cols.start, cols.stop, span):
            y1, x1 = min(y+span, rows.stop), min(x+span, cols.stop)
            y0, x0 = max(0, y-reach), max(0, x-reach)
            context = np.s_[y0:min(y1+reach, stock.shape[0]), x0:min(x1+reach, stock.shape[1])]
            qcontext = tuple(slice(s.start // 4, (s.stop + 3) // 4) for s in context)
            end = chroma_nlm(stock[context], shift[context], qvar[qcontext], base=start[context])
            out[y-rows.start:y1-rows.start, x-cols.start:x1-cols.start] = end[y-y0:y1-y0, x-x0:x1-x0]
    return out


def native(file):
    meta = json.loads(file.read_text())
    rx, ry, rw, rh = meta["region"]
    sx, sy, sw, sh = meta["sample"]
    core = np.s_[sy-ry:sy-ry+sh, sx-rx:sx-rx+sw]

    def load(name, height, width):
        plane = np.fromfile(file.parent / (name + ".rgba16f"), dtype="<f2").reshape(height, width, 4)
        assert np.isfinite(plane).all() and (plane[..., 3] == 1).all(), name
        return plane[..., :3].astype(np.float32)

    controls = ad.AdaptiveControls(**meta["controls"])
    model = ad.AdaptiveNoiseModel.from_dict(meta["model"])
    source = load("source", rh, rw)
    wave, y, qvar, shift = split.wavelet(source, model, controls, meta["fit"], separate_evenness=True)
    if shift is None:
        shift = np.zeros_like(y)
    fringe, spots = split.colour_deltas(wave, y, qvar, controls, splotches=controls.clean_splotches,
                                       fringes=controls.clean_fringes)
    start = split.apply(wave, fringe, None, 0)
    stock = split.apply(wave, fringe, spots, 1)
    mix = np.float32(controls.color_splotches)
    even = np.float32(controls.grain_evenness) * shift[..., None]
    gpu = {key: load(key, sh, sw) for key in ("current", "cn")}
    cn_endpoint = chroma_nlm(stock, shift, qvar, base=start)
    stock_only = _clipped_cn_fringe(wave[core], fringe, spots, core, start[core], stock[core])

    def reference(amount, endpoint=cn_endpoint[core]):
        current = split.apply(wave, fringe, spots, amount)[core]
        prepared = split.apply(start[core], None, (stock[core] - start[core]) @ CHROMA.T, amount)
        mixed = blend(start[core], endpoint, current, amount, prepared_stock=prepared)
        if stock_only is not None:
            mixed = np.where(stock_only[..., None], current, mixed)
        return current + even[core], mixed + even[core]

    cpu = dict(zip(("current", "cn"), reference(mix)))
    findings = dict(name=meta["name"], id=meta["id"], sample=meta["sample"],
                    parity={key: difference(gpu[key],cpu[key]) for key in gpu},
                    difference=difference(gpu["current"],gpu["cn"]))
    findings["subtractive"] = {route: check_subtractive(
        images["current"], images["cn"], half=(route == "gpu"), shift=even[core])
                               for route, images in (("cpu", cpu), ("gpu", gpu))}
    if meta.get("checkBlend"):
        before, after = reference(.5)
        gpu_before, gpu_after = load("currentHalf", sh, sw), load("cnHalf", sh, sw)
        findings["parity"].update(currentHalf=difference(gpu_before, before), cnHalf=difference(gpu_after, after))
        findings["subtractiveHalf"] = dict(cpu=check_subtractive(before, after, shift=even[core]),
            gpu=check_subtractive(gpu_before, gpu_after, half=True, shift=even[core]))
    if meta.get("checkShadow"):
        # Keep the parity and pixel-wise invariant receipts even when the
        # shadow warmth gate fails. The caller still fails the full check.
        shadow = findings["shadowColour"] = {}
        checks = [(route, check_shadow, (meta["id"], images))
                  for route, images in (("cpu", cpu), ("gpu", gpu))]
        if capture := meta.get("shadowCapture"):
            checks.append(("grade", check_grade_chair, (capture,)))
        for route, check, args in checks:
            shadow[route] = check(*args)
    if meta["id"] == "logo":
        y = np.arange(46, 70, dtype=np.float32) + 1898 - sy
        line = np.full_like(y, 126 + 2379 - sx), y
        raw = source[core]
        findings["halo"] = {key: halo_rows(image, raw, line) for key, image in gpu.items()}
        for metric in ("red_at_4px", "width_px_at_0.01"):
            assert findings["halo"]["cn"][metric] <= findings["halo"]["current"][metric], findings["halo"]
    if meta["id"] == "earbud-rim":
        gains = {route: rim_red_gain(images["current"], images["cn"])
                 for route, images in (("cpu", cpu), ("gpu", gpu))}
        assert all(g["max"] < .001 and g["p99"] < .0005 for g in gains.values()), gains
        findings["dark_rim_red_gain"] = gains
    if meta["id"] == "earbud-upper-rim":
        rim = np.s_[1892-sy:1917-sy, 2503-sx:2528-sx]
        findings["coolRimGain"] = {route: check_rim_cool(
            {key: acescg_to_linear_srgb(images[key][rim]) for key in ("current", "cn")}, (1e-5, 4e-5), 5)
            for route, images in (("cpu", cpu), ("gpu", gpu))}
        if capture := meta.get("upperRimCapture"):
            findings["coolRimGain"]["grade"] = check_grade_rim(capture)
    if meta["id"] in ("red-lettering", "blue-lettering"):
        findings["lettering"] = {route: check_lettering(meta["id"], images, sx, sy)
                                  for route, images in (("cpu", cpu), ("gpu", gpu))}
    if (span := meta.get("tileSpan")) is not None:
        tiled = tiled_cn(stock, start, shift, qvar, core, span)
        _, cpu_tiled = reference(mix, tiled)
        join_x, join_y = (axis + span for axis in meta["tile"])
        findings["seams"] = {
            "cpu": check_seams(cpu["cn"], cpu_tiled, cpu["current"], sx, sy, join_x, join_y),
            "gpu": check_seams(gpu["cn"], load("cnTiled", sh, sw), gpu["current"], sx, sy, join_x, join_y),
        }
        if (capture := meta.get("seamCapture")) is not None:
            rgb = cv2.imread(capture["file"], cv2.IMREAD_COLOR)[..., ::-1].astype(np.float32)
            grade = plate_steps(rgb[..., [0, 2]] - rgb[..., 1:2], *capture["origin"])
            assert max(grade.values()) < 1, grade
            findings["seams"]["grade"] = grade
    if capture := meta.get("redBackgroundCapture"):
        findings["redBackground"] = check_grade_red_background(capture)
    print(json.dumps(findings, allow_nan=False))


if __name__ == "__main__":
    if sys.argv[1] == "png":
        print(json.dumps(png(sys.argv[2],sys.argv[3],json.loads(sys.argv[4]))))
    elif sys.argv[1] == "registered":
        checks = dict(chair=check_grade_chair, plate=check_grade_red_background, rim=check_grade_rim)
        print(json.dumps({key: checks[key](files) for key, files in json.loads(sys.argv[2]).items() if files}))
    elif sys.argv[1] == "fit-native":
        first, second = [np.asarray(rgb, np.float32) for rgb in json.load(sys.stdin)]
        print(json.dumps(difference(first, second)))
    else:
        native(Path(sys.argv[2]))
