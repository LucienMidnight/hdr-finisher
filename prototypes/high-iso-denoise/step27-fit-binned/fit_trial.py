"""Step 27 only: CPU replay of native and 2x2-binned Bayer at Grade Fit size."""

import argparse
from dataclasses import replace
from hashlib import sha256
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from time import perf_counter

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "step13-combined"))
import run_combined as step13
from pilot import H, PilotDistance, Weighted, accumulate, project_y, shifted_slice

import colour

from hdr_finisher.color import acescg_to_linear_bt2020, acescg_to_linear_srgb
from hdr_finisher.color_context import DEFAULT_HDR_REFERENCE_WHITE_NITS, scene_linear_to_nits
from hdr_finisher.denoise_adaptive import AdaptiveNoiseModel
from hdr_finisher.denoise_high_iso import HighIsoBayerSource
from hdr_finisher.delivery_colour import DELIVERY_MEAN_LIMIT, DELIVERY_P999_LIMIT
from hdr_finisher.import_defaults import RAW_CALIBRATION_EV
from hdr_finisher.models import RawImportSettings
from PIL import Image, ImageDraw

np, cv2, bayer = step13.np, step13.cv2, step13.step8.bayer
LUMA, OPP = step13.LUMA, step13.OPP
FIT = (1285, 858)
PHOTOS = ("DSC00786.ARW", "DSC00636.ARW")
CONTROLS = {
    "default": (1., 1., .15, 0.),
    "luminance-off": (0., 1., .15, 0.),
    "colour-off": (1., 0., .15, 0.),
    "grain-max": (1., 1., .5, 0.),
    "shadow-colour-on": (1., 1., .15, 1.),
}
EXPOSURES = {"normal": 0., "lifted": 2.}
SDR_GATES = {"mean_lt": .5, "p99_lt": 1.5}
HDR_GATES = {"mean_lt": DELIVERY_MEAN_LIMIT, "p99_9_le": DELIVERY_P999_LIMIT}
WHITE_NITS = DEFAULT_HDR_REFERENCE_WHITE_NITS
REGIONS = {"highlights": WHITE_NITS, "shadows": WHITE_NITS / 10}


def average2(packed):
    h, w, phases = packed.shape
    return packed.reshape(h // 2, 2, w // 2, 2, phases).mean(axis=(1, 3))


def filter_with_variance(source, var, project, neutral, search, gate):
    """Single-job Step 11 filter with the variance of the four input samples."""
    recipe = step13.PICK
    guide = PilotDistance(source, var, search, gate.sigma)
    y = project_y(source, project)
    yp = cv2.copyMakeBorder(y, *([search] * 4), cv2.BORDER_REFLECT_101)
    hc2, hy2 = [(H * (recipe.strength * amount)) ** 2 for amount in (recipe.colour, recipe.lum)]
    c = Weighted(source.copy(), np.ones_like(y), hc2, search)
    light = Weighted(y.copy(), np.ones_like(y), hy2, search)
    for dy, dx, cost, shifted in bayer.distances(source, var, search, recipe.radius):
        excess = np.maximum(cost - 2, 0)
        independent, mean, _ = guide.costs(dy, dx, colour=False)
        bias = np.maximum(mean - gate.deadzone * independent, 0.) / (gate.h ** 2)
        accumulate(light, excess / hy2 + bias, yp[shifted_slice(y.shape, search, dy, dx)])
        accumulate(c, excess / hc2 + bias, shifted)
    out = c.mean()
    out += (light.mean() - project_y(out, project))[..., None] * neutral
    return out


def tiles(h, w, edge, halo):
    for y in range(0, h, edge):
        for x in range(0, w, edge):
            bottom, right = min(y + edge, h), min(x + edge, w)
            top, left = max(0, y - halo), max(0, x - halo)
            yield (y, x), np.s_[y:bottom, x:right], (
                slice(top, min(bottom + halo, h)), slice(left, min(right + halo, w))
            ), np.s_[y-top:bottom-top, x-left:right-left]


def log(message):
    print(message, flush=True)


def packed_sensor(source):
    w, h = source.frame
    packed = np.empty((h, w, 4), np.float32)
    for y in range(0, h, 64):
        end = min(y + 64, h)
        p, rows = source.packed_region((0, y, w, end))
        packed[y:end] = p if rows is None else p - rows[:, None, :]
    return packed


def source_data(photo):
    settings = RawImportSettings.model_validate({"lens": {"mode": "off"}})
    source = HighIsoBayerSource(photo, settings)
    if source.flip != 0 or any(n % 2 for n in source.frame):
        raise ValueError(f"Expected an unrotated sensor with complete 2x2 packed bins: {photo}")
    packed = packed_sensor(source)
    cal = source.calibration
    with step13.step1.rawpy.imread(str(photo)) as raw:
        raw_import = step13.step8.ahd.raw_import
        meta = raw_import._camera_linear_metadata_from_libraw(raw)
        matrix = raw_import._ahd_lab_matrix(raw)
    return packed, cal, meta, matrix


def binned_variance(packed, noise):
    return average2(bayer.variance(packed, noise)) * np.float32(.25)


def denoise(packed, var, noise, project, neutral, search):
    # 30 search + 9 pilot + 1 safety for native; 15 + 5 + 1 for binned.
    gate = replace(step13.PILOT, sigma=1.5) if var is not None else step13.PILOT
    halo = 24 if var is not None else 40
    filtered = np.empty_like(packed)
    for (y, x), dst, src, core in tiles(*packed.shape[:2], 512, halo):
        if var is None:
            _, out, _ = next(step13.filter_gated(packed[src], noise, project, neutral, step13.PICK,
                                                [(search, gate)]))
        else:
            out = filter_with_variance(packed[src], var[src], project, neutral, search, gate)
        filtered[dst] = out[core]
        if x == 0:
            log(f"  NLM row {y}/{packed.shape[0]}")
    return filtered


def scene_terms(packed, filtered, meta, matrix, conf, noise, model, band_sigma, project):
    """Step 13 scene stages plus the Grade shader's five control terms."""
    green = np.flatnonzero(meta.raw_channel_to_rgb[meta.raw_pattern].ravel() == 1)
    args = (green, meta, noise, matrix, step13.step8.ahd.bind(conf, noise))
    original = step13.prior.develop(packed, *args)
    developed = step13.prior.develop(filtered, *args)
    mixed = step13.step10.mix_grain(developed, original, step13.SETTING)
    sigma = np.sqrt(step13.step10.variance(developed, model)) * band_sigma
    fringe = step13.fix_fringe(mixed, sigma, step13.BEST_FRINGE, LUMA, OPP)
    evidence = step13.speck_evidence(mixed, sigma, LUMA, OPP)
    repaired, _ = step13.fix_specks(fringe, evidence, step13.BEST_SPECK, LUMA, OPP)
    clean = step13.step10.clean_colour(repaired, step13.SETTING.colour[0], sigma, LUMA, OPP)
    guide, _ = step13.shadow.guide_for(developed, LUMA, project, noise)
    baseline = step13.shadow.apply(clean, guide, step13.shadow.ASTRA, LUMA)
    raw_y = ((original @ LUMA) / LUMA.sum())[..., None]
    clean_y = ((clean @ LUMA) / LUMA.sum())[..., None]
    y_delta = (original - developed) @ LUMA
    grain = (y_delta - cv2.GaussianBlur(y_delta, (0, 0), .75))[..., None]
    return baseline, raw_y - clean_y, original - raw_y - (baseline - clean_y), grain, clean - baseline


def axis_weights(full, reduced):
    """Exact fractional-area overlaps on the same grid as Grade reduce()."""
    scale = full / reduced
    edges = np.arange(reduced + 1) * scale
    pixels = np.floor(edges[:-1]).astype(int)[:, None] + np.arange(int(np.ceil(scale)) + 1)
    weights = np.maximum(0., np.minimum(edges[1:, None], pixels+1)
                         - np.maximum(edges[:-1, None], pixels)) / scale
    return pixels, weights.astype(np.float32)


def overlap_axis(weights, line):
    pixels, area = weights
    inside = (pixels >= line.start) & (pixels < line.stop)
    selected = np.flatnonzero(np.any(inside & (area > 0), axis=1))
    bounds = slice(selected[0], selected[-1] + 1)
    indices = np.clip(pixels[bounds] - line.start, 0, line.stop - line.start - 1)
    return bounds, indices, area[bounds] * inside[bounds]


def area_sum(source, indices, weights):
    result = np.zeros((indices.shape[0], *source.shape[1:]), np.float32)
    for index, weight in zip(indices.T, weights.T, strict=True):
        result += source[index] * weight[:, None, None]
    return result


def reduce_tile(result, term, axis_y, axis_x):
    oy, iy, wy = axis_y
    ox, ix, wx = axis_x
    cols = area_sum(term.transpose(1, 0, 2), ix, wx)
    result[oy, ox] += area_sum(cols.transpose(1, 0, 2), iy, wy)

def render(photo, mode, conf):
    start = perf_counter()
    packed, cal, meta, matrix = source_data(photo)
    native_size = [2 * n for n in packed.shape[:2][::-1]]
    noise = np.array((cal["noiseA"], cal["noiseB"]), np.float32).T.copy()
    project, neutral = (np.asarray(cal[key], np.float32) for key in ("project", "neutral"))
    var = None
    variance_scale = 1.
    if mode == "binned":
        var = binned_variance(packed, noise)
        packed = average2(packed)
        # Account for quarter variance at development and scene noise gates too.
        variance_scale = .25
        noise *= variance_scale
    coefficients = [v * variance_scale for v in cal["variance"]]
    model = AdaptiveNoiseModel(*coefficients, ())
    search = 15 if mode == "binned" else step13.SETTING.search
    prep_seconds = perf_counter() - start
    nlm_start = perf_counter()
    filtered = denoise(packed, var, noise, project, neutral, search)
    nlm_seconds = perf_counter() - nlm_start
    del var
    size = [2 * n for n in packed.shape[:2][::-1]]
    wx, wy = (axis_weights(n, m) for n, m in zip(size, FIT, strict=True))
    result = np.zeros((FIT[1], FIT[0], 5, 3), np.float32)
    # Late stages are independent once the NLM result exists. Reflect only
    # at real sensor boundaries, discarding the artificial tile margins.
    scene_start = perf_counter()
    for (y, x), dst, src, core in tiles(*packed.shape[:2], 256, 24):
        crop = tuple(slice(s.start*2, s.stop*2) for s in core)
        oy, ox = (overlap_axis(weights, slice(s.start*2, s.stop*2))
                  for weights, s in zip((wy, wx), dst, strict=True))
        for term, array in enumerate(scene_terms(packed[src], filtered[src], meta, matrix, conf, noise,
                                                 model, np.float32(cal["bandSigma"]), project)):
            reduce_tile(result[:, :, term], array[crop], oy, ox)
        if x == 0:
            log(f"  scene row {y}/{packed.shape[0]}")
    assert np.isfinite(result).all()
    return result, {
        "native_size": native_size, "working_size": size, "search": search,
        "pilot_sigma": 1.5 if mode == "binned" else step13.PILOT.sigma,
        "read_sigma_y": cal["readSigmaY"] * np.sqrt(variance_scale),
        "seconds": {"prep": prep_seconds, "nlm": nlm_seconds, "scene_reduce": perf_counter()-scene_start},
    }


def load_cache(path):
    contents = path.read_bytes()
    digest, payload = contents[:32], contents[32:]
    if len(payload) != FIT[0] * FIT[1] * 80 or sha256(payload).digest() != digest:
        raise ValueError(f"Invalid Grade Fit cache: {path}")
    rgba = np.frombuffer(payload, dtype="<f4").reshape(FIT[1], FIT[0], 5, 4)
    if not np.isfinite(rgba).all() or np.any(rgba[..., 3] != 0):
        raise ValueError(f"Unexpected Grade Fit cache terms: {path}")
    return np.ascontiguousarray(rgba[..., :3]), digest.hex()


def blend(terms, controls):
    luma, colour, grain, shadow_colour = controls
    base, l, c, g, s = np.moveaxis(terms, 2, 0)
    return base + (1-luma)*l + (1-colour)*c + (grain-.15)*g + (colour*shadow_colour)*s


def exposed(rgb, ev):
    return rgb * np.float32(2 ** (RAW_CALIBRATION_EV + ev))


def sdr(rgb):
    return np.clip(acescg_to_linear_srgb(rgb), 0, 1)


def display(linear):
    return np.where(linear <= .0031308, 12.92 * linear, 1.055 * linear ** (1 / 2.4) - .055)


def compare_sdr(a, b):
    lab = [colour.XYZ_to_Lab(colour.RGB_to_XYZ(p, colour.RGB_COLOURSPACES["sRGB"])) for p in (a, b)]
    d = colour.difference.delta_E_CIE2000(*lab)
    mean, p99 = float(d.mean()), float(np.quantile(d, .99))
    return {"mean": mean, "p99": p99, "passed": mean < SDR_GATES["mean_lt"] and p99 < SDR_GATES["p99_lt"]}


def hdr_region_masks(exact_default):
    # Fix masks on the exact default picture at the normal exposure.
    luminance = scene_linear_to_nits(exact_default @ LUMA, WHITE_NITS)
    return {"highlights": luminance >= REGIONS["highlights"],
            "shadows": luminance < REGIONS["shadows"]}


def hdr_stats(delta):
    if not delta.size:
        return {"pixels": 0}
    mean, p999 = float(delta.mean()), float(np.percentile(delta, 99.9))
    return {"mean": mean, "p99_9": p999, "pixels": int(delta.size),
            "passed": mean < HDR_GATES["mean_lt"] and p999 <= HDR_GATES["p99_9_le"]}


def compare_hdr(a, b, masks):
    # Match delivery_colour's PQ ICtCp conversion without clamping highlights to SDR white.
    errors = np.empty(a.shape[:2], np.float64)
    for row in range(0, a.shape[0], 128):
        pair = [np.maximum(scene_linear_to_nits(acescg_to_linear_bt2020(p[row:row+128]), WHITE_NITS), 0)
                for p in (a, b)]
        ictcp = [colour.RGB_to_ICtCp(frame, method="ITU-R BT.2100-2 PQ") for frame in pair]
        errors[row:row+128] = colour.difference.delta_E_ITP(*ictcp)
    return hdr_stats(errors), {label: hdr_stats(errors[mask]) for label, mask in masks.items()}

def save_pair(path, a, b, title, reference):
    sheet = Image.new("RGB", (FIT[0] * 2 + 8, FIT[1] + 30), "#161616")
    draw = ImageDraw.Draw(sheet)
    for i, (pixels, label) in enumerate(((a, reference), (b, "2x2-binned Bayer"))):
        x = i * (FIT[0] + 8)
        sheet.paste(Image.fromarray(np.rint(pixels * 255).astype(np.uint8)), (x, 30))
        draw.text((x + 8, 8), f"{label} | {title}", fill="white")
    sheet.save(path, compress_level=5)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photos", type=Path, required=True)
    parser.add_argument("--scratch", type=Path, help="Retain intermediate terms in this folder")
    parser.add_argument("--review", type=Path, default=HERE / "review")
    parser.add_argument("--photo", choices=PHOTOS, action="append")
    stages = parser.add_mutually_exclusive_group()
    stages.add_argument("--mode", choices=("native", "binned"), action="append")
    parser.add_argument("--cache-786", type=Path, help="Use a verified DSC00786 Lens Off Grade cache")
    parser.add_argument("--cache-636", type=Path, help="Use a verified DSC00636 Lens Off Grade cache")
    stages.add_argument("--compare-only", action="store_true")
    args = parser.parse_args()
    cv2.setNumThreads(1)
    if args.scratch is not None or args.mode or args.compare_only:
        args.scratch = args.scratch or step13.step1.CB / "output/step27-fit-binned"
        run(args)
    else:
        with TemporaryDirectory(prefix="step27-fit-terms-") as directory:
            args.scratch = Path(directory)
            run(args)


def run(args):
    args.scratch.mkdir(exist_ok=True, parents=True)
    args.review.mkdir(exist_ok=True, parents=True)
    photos = args.photo or PHOTOS
    caches = dict(zip(PHOTOS, (args.cache_786, args.cache_636), strict=True))
    if not args.compare_only:
        with TemporaryDirectory(prefix="step27-cpu-ahd-") as tmp:
            conf = step13.build_confidence(Path(tmp))
            for photo in photos:
                for mode in args.mode or (
                    ("binned",) if caches[photo] else ("binned", "native")
                ):
                    log(f"{photo} {mode}")
                    stem = args.scratch / f"{Path(photo).stem}-{mode}"
                    terms, info = render(args.photos / photo, mode, conf)
                    np.save(stem.with_suffix(".npy"), terms, allow_pickle=False)
                    stem.with_suffix(".json").write_text(json.dumps(info, indent=2)+"\n", encoding="utf-8")
                    log(info)
        if args.mode:
            return
    receipt = {"fit": list(FIT), "gates": {"sdr_delta_e_2000": SDR_GATES, "hdr_delta_e_itp": HDR_GATES},
               "slider_order": ["luminance", "colour", "grain", "shadow_colour"], "controls": CONTROLS,
               "lift_ev": EXPOSURES, "hdr_reference_white_nits": WHITE_NITS,
               "hdr_region_thresholds_nits": REGIONS, "photos": {}}
    for photo in photos:
        stem = Path(photo).stem
        log(f"{photo} comparisons")
        row = {"comparisons": {}}
        binned_path = args.scratch / f"{stem}-binned"
        binned = np.load(binned_path.with_suffix(".npy"), mmap_mode="r")
        row["binned"] = json.loads(binned_path.with_suffix(".json").read_text(encoding="utf-8"))
        if caches[photo]:
            exact, digest = load_cache(caches[photo])
            reference = "Exact Grade Fit cache"
            row["exact_cache_payload_sha256"] = digest
        else:
            native_path = args.scratch / f"{stem}-native"
            exact = np.load(native_path.with_suffix(".npy"), mmap_mode="r")
            row["native"] = json.loads(native_path.with_suffix(".json").read_text(encoding="utf-8"))
            reference = "Exact Step 13 CPU"
        row["reference"] = reference
        masks = hdr_region_masks(exposed(blend(exact, CONTROLS["default"]), 0))
        for label, settings in CONTROLS.items():
            pair = [blend(terms, settings) for terms in (exact, binned)]
            for view, ev in EXPOSURES.items():
                key = f"{label}-{view}"
                a, b = [exposed(rgb, ev) for rgb in pair]
                da, db = sdr(a), sdr(b)
                stats = compare_sdr(da, db)
                hdr, regions = compare_hdr(a, b, masks)
                name = f"{stem}-{key}.png"
                save_pair(args.review / name, display(da), display(db), f"{label} / {view}", reference)
                row["comparisons"][key] = {"sdr": stats, "hdr": hdr, "hdr_regions": regions, "png": name}
                log(f"  {key}: SDR {stats}, HDR {hdr}")
        row["passed"] = all(c[lane]["passed"] for c in row["comparisons"].values()
                            for lane in ("sdr", "hdr"))
        receipt["photos"][stem] = row
    receipt["passed"] = all(row["passed"] for row in receipt["photos"].values())
    (args.review / "metrics.json").write_text(json.dumps(receipt, indent=2, allow_nan=False)+"\n", encoding="utf-8")


if __name__ == "__main__":
    main()
