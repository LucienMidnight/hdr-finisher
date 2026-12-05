"""CPU-only five-arm image experiment. App sources and curated media are read-only."""
from __future__ import annotations

import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, contextmanager
from hashlib import sha256 as digest
import json
import os
from pathlib import Path
import random
import sys
from tempfile import TemporaryDirectory
from time import perf_counter
from unittest.mock import patch

for var in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS",
            "VECLIB_MAXIMUM_THREADS", "HDR_CPU_THREADS"):
    os.environ[var] = "1"

HERE = Path(__file__).resolve().parent
CODE = HERE.parents[2] / "codebase"
sys.path[:0] = [str(CODE), str(CODE / "backend")]

import cv2
import numpy as np
from PIL import Image, ImageDraw

from hdr_finisher import adjustments as adj, config
from hdr_finisher.cpu_strips import finish_output_highlights, render_staged_grade
from hdr_finisher.delivery_frames import DeliveryFrame
from hdr_finisher.export_timing import export_clock
from hdr_finisher.exporters import _StagedDelivery, _render_mapped, share_delivery_grain
from hdr_finisher.finishing import geometry_is_identity
from hdr_finisher.models import DenoiseDocumentSettings, PreviewKind, RawImportSettings
from hdr_finisher.preview import encode_processed_rgba8
from hdr_finisher.projects import open_document, validate_saved_document
from hdr_finisher.sessions import SessionStore
from tools.denoise_eval.candidates import ai_highlights_measure as seam
from tools.lib.test_photos import manifest_files, photo_root, sha256
from tools.perf_prototypes import clean_grain_artifacts as ca
from tools.perf_prototypes.review_artifacts import padded, local, crop

OUTPUT = CODE / "output/local-ai-review/film-grain-denoise"
CASE_PATH = HERE / "cases.json"
CASE = json.loads(CASE_PATH.read_text(encoding="utf-8"))
GRAIN = {k: v for k, v in CASE["grain"].items() if k != "seed"}
LABELS = {"a": "Noisy · development only", "b": "Current Clean Grain", "c": "Targeted color cleanup",
          "d": "Current + Film Grain", "e": "Targeted + Film Grain"}
T0 = perf_counter()


def log(*args):
    print(f"[{perf_counter() - T0:6.1f}s]", *args, flush=True)


def write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")


@contextmanager
def session_for(name, definition, root, directory, expected):
    store = SessionStore(file_back_sources=True)
    path = root / name
    side = path.with_suffix(path.suffix + ".hdrf")
    # Canon has a saved creative grade, but its lamps and skirt must share the
    # unwarped November mask. Use the identity research grade on that fixture.
    side_bytes = side.read_bytes() if definition.get("saved") and side.is_file() else None
    grade_notice = None
    original_profile = config.APP_DATA_DIR
    config.APP_DATA_DIR = directory / "profile"
    try:
        if side_bytes is None:
            opts = RawImportSettings()
            if name == CASE["flame"]["source"]:
                opts.lens.mode = "off"
            session = store.prepare_session(path, raw_import_settings=opts, eager_peak_candidates=False)
            session.adjustments.hdr.highlight_section_enabled = False
        else:
            wrapped = json.loads(side_bytes)
            if wrapped["format"] != "HDR Finisher Photo" or wrapped["contains_source_pixels"]:
                raise ValueError("Expected metadata-only sidecar")
            payload = wrapped["grade"]
            if payload["source"]["fingerprint_sha256"] != expected:
                raise ValueError("Sidecar does not describe the curated photo")
            # Only the lab's explicit trial controls replace the old per-lane
            # Denoise. This is not an application migration or a write.
            payload["denoise"] = DenoiseDocumentSettings().model_dump(mode="json")
            document = validate_saved_document(payload)
            session = open_document(store, document, source_path=path)
            grade_notice = session.grade_notice
        if session.source_fingerprint_sha256 != expected:
            raise ValueError("Curated RAW didn't match manifest")
        if not geometry_is_identity(session.adjustments.shared.geometry) or session.framing.enabled:
            raise ValueError("Case uses native unframed crop coordinates; grade changed its mapping")
        yield session, {"file": name, "sha256": expected, "sidecar_used": side_bytes is not None,
                        "sidecar_missing": definition.get("saved", False) and side_bytes is None,
                        "sidecar_sha256": digest(side_bytes).hexdigest() if side_bytes else None,
                        "grade_notice": str(grade_notice) if grade_notice else None,
                        "raw_settings": session.raw_import_settings.model_dump(mode="json")}
    finally:
        store.clear(drain_recovery=False)
        config.APP_DATA_DIR = original_profile
        if side_bytes is not None and side.read_bytes() != side_bytes:
            raise AssertionError("Sidecar was changed")


def state_for(base, on):
    state = base.model_copy(deep=True)
    for branch in (state.hdr, state.sdr):
        look = branch.film_look
        look.grain_enabled = on
        look.grain_view_map = False
        if on:
            if not branch.film_look_section_enabled:
                # Do not awaken latent settings when adding grain to an off lane.
                look = type(look)()
                branch.film_look = look
                branch.film_look_section_enabled = True
            for k, value in GRAIN.items():
                setattr(look, k, value)
    return state


def cleanup(src, dst, workers=1):
    """December endpoints with the same fit/halo, never a crop-local finish."""
    cfg = ca.Settings(**CASE["cleanup"])
    side = CASE["cleanup_core"]
    result = dict(y_max=0., y_outside_roundoff=0, new_negatives=0, finite=True)
    with src.map("r") as a, dst.map("w+") as b:
        h, w = a.shape[:2]
        def process(rect):
            outer = padded(rect, a.shape, ca.HALO)
            filtered = ca.resolve(crop(a, outer), cfg, origin=(outer[1], outer[0]))
            after = crop(filtered, local(rect, outer))
            stats = ca.invariants(crop(a, rect), after)
            crop(b, rect)[:] = after  # disjoint writes into the same destination
            return stats

        rects = ((x, y, min(x+side, w), min(y+side, h))
                 for y in range(0, h, side) for x in range(0, w, side))
        with ExitStack() as stack:
            pool = stack.enter_context(ThreadPoolExecutor(workers)) if workers > 1 else None
            for stats in (pool.map(process, rects) if pool else map(process, rects)):
                result["y_max"] = max(result["y_max"], stats["y_max"])
                for key in ("new_negatives", "y_outside_roundoff"):
                    result[key] += stats[key]
                result["finite"] &= stats["finite"]
    if not result["finite"] or result["new_negatives"] or result["y_outside_roundoff"]:
        raise AssertionError(result)
    return result


def display(rgb, kind):
    h, w = rgb.shape[:2]
    return np.frombuffer(encode_processed_rgba8(rgb, kind), np.uint8).reshape(h, w, 4)[..., :3].copy()


def fit(rgb, edge=460):
    h, w = rgb.shape[:2]
    factor = min(edge / max(h, w), 1)
    return cv2.resize(rgb, (max(1, round(w * factor)), max(1, round(h * factor))),
                      interpolation=cv2.INTER_AREA)


def sheet(path, title, columns, rows, *, blind=False):
    """Assemble 1:1 crops without rescaling; the first row is the fit image."""
    gap, margin = 10, 14
    width = max(img.shape[1] for _, imgs in rows for img in imgs)
    row_sizes = [max(img.shape[0] for img in imgs) + 22 for _, imgs in rows]
    canvas = Image.new("RGB", (len(columns) * (width + gap) - gap + 2 * margin,
                               sum(row_sizes) + 62), "#181818")
    draw = ImageDraw.Draw(canvas)
    draw.text((margin, 12), title, fill="#eee")
    for i, label in enumerate(columns):
        draw.text((margin + i * (width + gap), 33), label, fill="#eee")
    y = 52
    for (label, images), height in zip(rows, row_sizes, strict=True):
        draw.text((margin, y + 2), label, fill="#bbb")
        for i, pixels in enumerate(images):
            canvas.paste(Image.fromarray(pixels), (margin + i * (width + gap), y + 17))
        y += height
    path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(path, "JPEG", quality=96, subsampling=0, optimize=True)


def flat_values(rgb):
    _, _, _, opp = ca.coordinates(rgb)
    inside = (slice(12, -12), slice(12, -12))
    fine = opp - cv2.GaussianBlur(opp, (7, 7), 1.2)
    coarse = cv2.GaussianBlur(opp, (0, 0), 6.) - cv2.GaussianBlur(opp, (0, 0), 27.)
    return {"fine": float(np.sqrt(np.mean(np.square(fine[inside]), dtype=np.float64))),
            "broad": float(np.sqrt(np.mean(np.square(coarse[inside]), dtype=np.float64)))}


def renderer_inputs(job, session, state, directory):
    inputs = {}
    with ExitStack() as maps:
        def mapped(render):
            frame = _render_mapped(directory / f"prepare-{len(job.mapped_frames)}.rgb", render)
            if not isinstance(frame, DeliveryFrame):
                return frame
            array = maps.enter_context(frame.map("r"))
            job.mapped_frames[id(array)] = frame
            return array

        for enabled in (False, True):
            session.denoise = DenoiseDocumentSettings(enabled=enabled)
            started = perf_counter()
            with share_delivery_grain(session, state, render_grain=mapped):
                for kind in (PreviewKind.HDR, PreviewKind.SDR):
                    inputs[enabled, kind] = job._sources(kind, state)
            log("prepared", "Clean Grain" if enabled else "no Denoise", f"{perf_counter()-started:.2f}s")
        job.mapped_frames.clear()
    return inputs


def ready_cleanup(path, original, workers=1):
    result = DeliveryFrame(path, original.shape)
    start = perf_counter()
    invariants = cleanup(original, result, workers=workers)
    seconds = perf_counter() - start
    return result, {"seconds": seconds, **invariants}


def compare_grain_partition(calls, rgb, args, kwargs):
    """Replay the real grain stage on one fixed native patch split into 4 tiles."""
    # Instrumentation renders this extra test separately from the timed full
    # picture. It never feeds a second grain pass into any experiment arm.
    original = calls["function"]
    height, width = rgb.shape[:2]
    left, top = (width // 3) // 4 * 4, (height // 3) // 4 * 4
    pick = rgb[top:top+104, left:left+128].copy()
    if kwargs.get("stock_render") is not None:
        # Test the exact shared developed density field ahead of the saved
        # stock renderer, which binds to the original full frame.
        kwargs = {"density_delta": True, "clip_output": False}
    else:
        kwargs = {"clip_output": False}

    def evaluate(tile, x, y):
        window = adj.FrameWindow(left=left+x, top=top+y, width=width, height=height)
        return original(tile, *args, frame_window=window, **kwargs)

    full = evaluate(pick, 0, 0)
    split = np.empty_like(full)
    for y, ymax in ((0, 43), (43, 104)):
        for x, xmax in ((0, 61), (61, 128)):
            split[y:ymax, x:xmax] = evaluate(pick[y:ymax, x:xmax], x, y)
    return float(np.max(np.abs(full - split)))


def render_one(parts, state, kind, directory, context, rects, check_grain=False):
    source, reference, locals_, masks = parts
    original = adj._apply_density_grain
    grain_calls = []
    tile_diffs = []

    def counted(rgb, *args, **kwargs):
        if check_grain:
            tile_diffs.append(compare_grain_partition({"function": original}, rgb, args, kwargs))
        before = perf_counter()
        ret = original(rgb, *args, **kwargs)
        grain_calls.append({"seconds": perf_counter()-before, "seed": args[2], "shape": rgb.shape[:2]})
        return ret

    with TemporaryDirectory(prefix="stages-", dir=directory) as td, patch.object(
            adj, "_apply_density_grain", counted), export_clock():
        frame = render_staged_grade(source, reference, state, kind, Path(td),
            local_adjustments=locals_, compiled_masks=masks, color_context=context)
        with frame.map("r+") as result:
            finish_output_highlights(result, state, kind, context)
            pictures = {"Fit": display(fit(result), kind)}
            native = {}
            for tag, rect in rects.items():
                region = crop(result, rect)
                if region.shape[:2] != (rect[3]-rect[1], rect[2]-rect[0]):
                    raise ValueError(f"{tag} falls outside native {result.shape}")
                if tag.startswith("seam-"):
                    native[tag] = region.copy()
                else:
                    pictures[tag] = display(region, kind)
    return pictures, native, grain_calls, tile_diffs


def render_bounded(parts, state, kind, context, rects, cache, should_grain):
    """Real CPU grade in native windows, plus a real reduced-source Fit grade.

    This samples native output rather than delivering the entire full frame.
    Global highlight compression for windows uses the corresponding Fit
    grade's anchor, not a fresh peak calculated from each crop.
    """
    from hdr_finisher.bloom import bloom_is_active
    from hdr_finisher.hsl_selection import build_frame_maps
    from hdr_finisher.global_clarity import global_clarity_field

    source, reference, locals_, _ = parts
    branch = state.hdr if kind == PreviewKind.HDR or state.sdr.linked_to_hdr else state.sdr
    if locals_ or bloom_is_active(branch):
        raise ValueError("Bounded review doesn't approximate local masks or Bloom")
    original = adj._apply_density_grain
    call_log = []
    tile_diffs = []
    view_name = None

    def counted(rgb, *args, **kwargs):
        begin = perf_counter()
        ret = original(rgb, *args, **kwargs)
        call_log.append({"view": view_name, "seconds": perf_counter()-begin,
                         "seed": args[2], "shape": rgb.shape[:2]})
        return ret

    with ExitStack() as stack:
        pixels = stack.enter_context(source.map("r"))
        ref = stack.enter_context(reference.map("r")) if reference is not None else None
        h, w = source.shape[:2]
        key = (source.path, reference.path if reference else None)
        if key not in cache:
            proxy = fit(pixels, 920)
            proxy_ref = fit(ref, 920) if ref is not None else None
            hsl = build_frame_maps(pixels, ref, state, kind, context, 1., geometry_fixed=True)
            clarity = global_clarity_field(pixels, ref, state, kind, geometry_fixed=True)
            cache[key] = proxy, proxy_ref, hsl, clarity
        proxy, proxy_ref, hsl, clarity = cache[key]
        view_name = "Fit proxy"
        with patch.object(adj, "_apply_density_grain", counted):
            proxy_result = adj.apply_fixed_source_adjustments(proxy, state, kind,
                fixed_sdr_reference=proxy_ref, color_context=context,
                source_pixel_scale=max(proxy.shape[:2])/max(h, w),
                include_output_highlight_compression=False, apply_output_clamp=False)
            transport_peak = (float(np.max(adj.hdr_output_transport_signal(proxy_result)))
                              if kind == PreviewKind.HDR and state.hdr.highlight_section_enabled
                              and state.hdr.highlight_compression_mode == "clip" else None)
            measured = finish_output_highlights(proxy_result, state, kind, context)
            if kind == PreviewKind.SDR:
                anchor = adj.HighlightAnchor(sdr_peak=measured)
            elif measured is not None:
                anchor = adj.HighlightAnchor(hdr_source_peak_nits=adj.hdr_peak_nits_from_measured(measured, context),
                                             hdr_clip_transport_max=transport_peak)
            else:
                anchor = None
            pictures = {"Fit": display(fit(proxy_result), kind)}
            native = {}
            for view_name, rect in rects.items():
                box = padded(rect, source.shape, 96)
                result = adj.apply_fixed_source_adjustments(
                    crop(pixels, box), state, kind, fixed_sdr_reference=crop(ref, box) if ref is not None else None,
                    color_context=context, frame_window=adj.FrameWindow(left=box[0], top=box[1], width=w, height=h),
                    hsl_map=hsl, clarity_field=clarity, highlight_anchor=anchor)
                result = crop(result, local(rect, box))
                if result.shape[:2] != (rect[3]-rect[1], rect[2]-rect[0]):
                    raise ValueError(f"{view_name} falls outside native {pixels.shape}")
                if view_name.startswith("seam-"):
                    native[view_name] = result.copy()
                else:
                    pictures[view_name] = display(result, kind)
        if should_grain:
            tile_diffs.append(compare_grain_partition({"function": original}, pixels,
                (branch.film_look, kind, state.shared.film_grain_seed, np.float32(1)), {}))
    return pictures, native, call_log, tile_diffs


def frozen_blind_order():
    rng = random.Random(CASE["blind"]["seed"])
    orders = {}
    for name, photo in CASE["photos"].items():
        if photo["primary"]:
            orders[name] = []
            for pair in CASE["blind"]["pairs"]:
                order = pair.copy()
                rng.shuffle(order)
                orders[name].append(order)
    return orders


def gallery(name, definition, pictures, kind, out, bounded=False):
    tag = definition["id"]
    lane = "HDR grade · SDR display proxy" if kind == PreviewKind.HDR else "SDR grade"
    arms = list(LABELS)
    fit_label = "Fit proxy" if bounded else "Fit"
    rows = [(fit_label, [pictures[a]["Fit"] for a in arms])]
    rows.extend((f"100% · {region}", [pictures[a][region] for a in arms]) for region in definition["regions"])
    sheet(out / f"{tag}-{kind.value}.jpg", f"{name}  /  {lane}", list(LABELS.values()), rows)
    if not definition["primary"]:
        return
    for i, order in enumerate(frozen_blind_order()[name], 1):
        blind_rows = [(fit_label, [pictures[a]["Fit"] for a in order])]
        blind_rows.extend((f"100% · {region}", [pictures[a][region] for a in order])
                          for region in definition["regions"])
        sheet(out / "blind" / f"{tag}-{i}-{kind.value}.jpg", f"{name}  /  {lane}  /  pair {i}",
              ["A", "B"], blind_rows, blind=True)


def flame_scores(out, evs, rendered, control):
    record = {}
    rows = []
    order = ["normal", "raw_nind", "b", "c", "d", "e", "protection"]
    titles = ["Normal Opposed", "RawNIND failure control", *[LABELS[a] for a in "bcde"], "Blend protection"]
    for tag in ("seam", "core"):
        key = "seam-" + tag
        w, clip = control[tag+"_weight"], control[tag+"_clip"]
        record[tag] = {}
        normal = rendered["a"][key] / seam.VIEW_CALIBRATION
        variants = {a: rendered[a][key] / seam.VIEW_CALIBRATION for a in "bcde"}
        for a, rgb in variants.items():
            record[tag][a] = seam.seam_measure(rgb, normal, rgb, w, clip)["views"]
        source_images = dict(normal=normal, raw_nind=control[tag+"_raw_nind"], **variants)
        for ev in evs:
            cells = [np.rint(np.clip(seam.metrics.display(source_images[k] * seam.VIEW_CALIBRATION *
                    np.float32(2**ev)), 0, 1) * 255).astype(np.uint8) if k != "protection" else
                     np.repeat(np.rint(w * 255).astype(np.uint8)[..., None], 3, axis=2) for k in order]
            rows.append((f"{tag} · {ev:+} EV · 100%", [part[64:448,64:448] for part in cells]))
    sheet(out / "01-canon-flame-bands.jpg", "Canon · same historical Opposed 32 px mask", titles, rows)
    return record


def merged_receipt(record, previous):
    if previous.get("case_sha256") != record["case_sha256"] or previous.get("sha256") != record["sha256"]:
        return record
    lanes = {**previous["lanes"], **record["lanes"]}
    for lane in lanes.values():
        if "render_route" not in lane and lane.get("incremental_seconds") is not None:
            lane["render_route"] = "CPU full-frame staged"
    routes = {lane.get("render_route", "unknown") for lane in lanes.values()}
    merged = {**record, "lanes": lanes, "render_route": next(iter(routes)) if len(routes) == 1 else "See individual lanes"}
    if "hdr" not in record["lanes"] and "flame" in previous:
        merged["flame"] = previous["flame"]
    return merged


def process_photo(name, definition, root, out, expected, lanes, bounded=False, workers=1):
    start = perf_counter()
    out.mkdir(parents=True, exist_ok=True)
    sweep = ("hdr" in [x.value for x in lanes] and name == CASE["flame"]["source"] and
             (out / "canon-control.json").exists())
    cjson = json.loads((out / "canon-control.json").read_text(encoding="utf-8")) if sweep else {}
    rects = definition["regions"].copy()
    if sweep:
        for label, row in cjson["regions"].items():
            x, y = row["xy"]
            rects["seam-"+label] = x, y, x+512, y+512
    with TemporaryDirectory(prefix="develop-", dir=out) as temp:
        directory = Path(temp)
        with session_for(name, definition, root, directory, expected) as (session, record):
            log(name, "loaded", session.image.shape, "saved grade:", record["sidecar_used"])
            if sweep and (cjson["flip"] != 0 or tuple(cjson["source_shape"]) != session.image.shape[:2]):
                raise ValueError("Canon historical mask is not on this native display grid")
            off = state_for(session.adjustments, False)
            on = state_for(session.adjustments, True)
            record.update({"seed": off.shared.film_grain_seed, "lanes": {}, "case_sha256": sha256(CASE_PATH),
                           "render_route": "CPU native windows and Fit proxy" if bounded else "CPU full-frame staged",
                           "timing_label": "measured under concurrent load, indicative only",
                           "machine": "Windows PC · Ryzen 5 7600 · CPU only"})
            job = _StagedDelivery(session, directory, share_hdr=False)
            inputs = renderer_inputs(job, session, off, directory)
            targets = {}
            for kind in lanes:
                log(name, kind.value, "cleanup/grade")
                clean = inputs[True, kind]
                noisy = inputs[False, kind]
                # Authored SDR receives a distinct denoised reference; otherwise
                # HDR/SDR share prepared RAW, and reuse the one cleanup result.
                reference = clean[1] is not None
                index = int(reference)
                cache_key = clean[index].path
                if cache_key not in targets:
                    targets[cache_key] = ready_cleanup(directory / f"cleanup-{len(targets)}.rgb", clean[index],
                                                      workers=workers)
                candidate, measured = targets[cache_key]
                cleaned = list(clean)
                cleaned[index] = candidate
                arrays = defaultdict(dict)
                for a, parts in {"a": noisy, "b": clean, "c": cleaned}.items():
                    with parts[index].map("r") as ro:
                        arrays[a] = {tag: flat_values(crop(ro, rect)) for tag, rect in definition["regions"].items()}
                result = {"cleanup": measured, "scene_chroma_proxies": arrays, "grain": {},
                          "render_route": record["render_route"],
                          "authored_sdr_source": reference, "grade_exposure": getattr(off, kind.value).exposure,
                          "arm_pass_counts": {}, "incremental_seconds": None}
                pictures, native, preview_cache = {}, {}, {}
                for arm, parts in {"a": noisy, "b": clean, "c": cleaned, "d": clean, "e": cleaned}.items():
                    should_grain = arm in "de"
                    state = on if should_grain else off
                    row = (render_bounded(parts, state, kind, session.color_context, rects, preview_cache, should_grain)
                           if bounded else render_one(parts, state, kind, directory, session.color_context, rects,
                                                     check_grain=should_grain))
                    pictures[arm], native[arm], grain_calls, tile_diffs = row
                    result["arm_pass_counts"][arm] = len(grain_calls)
                    if should_grain:
                        names = [c["view"] for c in grain_calls] if bounded else [None] * len(grain_calls)
                        if (names != (["Fit proxy", *rects] if bounded else [None]) or
                            any(c["seed"] != off.shared.film_grain_seed for c in grain_calls)):
                            raise AssertionError("More than one pass, no pass, or changed seed")
                        result["grain"][arm] = {"draws": grain_calls,
                            "seconds": sum(c["seconds"] for c in grain_calls), "tile_max_abs": tile_diffs[0]}
                    elif grain_calls:
                        raise AssertionError("Grain ran in a grain-off arm")
                    log(name, kind.value, arm, f"grain {sum(c['seconds'] for c in grain_calls):.2f}s" if grain_calls else "done")
                total = measured["seconds"] + result["grain"]["e"]["seconds"]
                result["incremental_seconds"] = None if bounded else total
                if bounded:
                    result["sampled_cleanup_plus_grain_seconds"] = total
                record["lanes"][kind.value] = result
                gallery(name, definition, pictures, kind, out, bounded=bounded)
                if sweep and kind == PreviewKind.HDR:
                    with np.load(out / "canon-control-crops.npz") as control:
                        record["flame"] = flame_scores(out, CASE["flame"]["exposures"], native, control)
                record["total_seconds"] = perf_counter()-start
                record["peak_working_set_bytes"] = seam.peak_rss()
                receipt = out / f"{definition['id']}.json"
                previous = json.loads(receipt.read_text(encoding="utf-8")) if receipt.is_file() else {}
                write_json(receipt, merged_receipt(record, previous))


def main():
    cv2.setNumThreads(1)
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--photo", action="append", choices=list(CASE["photos"]))
    p.add_argument("--output", type=Path, default=OUTPUT)
    p.add_argument("--lane", choices=("both", "hdr", "sdr"), default="both")
    p.add_argument("--bounded-review", action="store_true", help="Real native crop grades and a reduced-source Fit")
    p.add_argument("--cleanup-workers", type=int, choices=(1, 2), default=1)
    args = p.parse_args()
    lanes = [PreviewKind.HDR, PreviewKind.SDR] if args.lane == "both" else [PreviewKind(args.lane)]
    verified = {row["name"]: row["sha256"] for row in manifest_files()}
    root = photo_root()
    args.output.mkdir(parents=True, exist_ok=True)
    key = {CASE["photos"][k]["id"]: v for k, v in frozen_blind_order().items()}
    write_json(args.output / "blind-key.json", {"columns": ["A", "B"], "arms": LABELS,
              "key": {k: {str(i): pair for i, pair in enumerate(v, 1)} for k, v in key.items()}})
    for name in args.photo or CASE["photos"]:
        process_photo(name, CASE["photos"][name], root, args.output, verified[name], lanes,
                      bounded=args.bounded_review, workers=args.cleanup_workers)


if __name__ == "__main__":
    main()
