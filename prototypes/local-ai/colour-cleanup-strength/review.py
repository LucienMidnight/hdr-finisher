"""Render the frozen native CPU review ladder and compare serial component timings."""
from argparse import ArgumentParser
from dataclasses import asdict, replace
from time import perf_counter

from inputs import CANON, LETTERING, LOCKED, MACHINE, OUT, SIDE, lock_hashes, prepared, rd, regions, rp, scratch
from cleanup import FAST_WORKERS, ROUND2, RUNGS, Tuning, frame, invariant, process
from profile_old import profile
from PIL import Image, ImageCms, ImageDraw
import native

np, cv2 = rd.np, rd.cv2
CURRENT = "Current"
STRONGEST = list(RUNGS)[-1]
CASES = {p["id"]: p for p in LOCKED} | {"06-sony-side": SIDE, "07-lettering-check": LETTERING}
ICC = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
KIND = rp.KIND


def views(parts, state, context, rects):
    fit, native, grains, split = rd.render_bounded(
        parts, state, KIND, context, {"seam-" + label: rect for label, rect in rects.items()}, {}, False)
    if grains or split:
        raise AssertionError("No added Film Grain in this control")
    native = {key.removeprefix("seam-"): rgb for key, rgb in native.items()}
    return {**fit, **{k: rd.display(rgb, KIND) for k, rgb in native.items()}}, native


def sheet(path, title, columns, rows, *, subtitle, y_note=True):
    """PNG with native crops pasted unscaled; only the Fit row is a proxy."""
    gap, margin = 12, 14
    cw = max(p.shape[1] for _, images in rows for p in images)
    heights = [max(p.shape[0] for p in images) + 28 for _, images in rows]
    width = 2*margin + (cw+gap)*len(columns) - gap
    image = Image.new("RGB", (width, sum(heights)+91), "#191919")
    draw = ImageDraw.Draw(image)
    draw.text((margin, 9), title, fill="white", font_size=19)
    draw.text((margin, 35), subtitle, fill="#d9d9d9", font_size=13)
    xs = [margin + i*(cw+gap) for i in range(len(columns))]
    y = 61
    for x, label in zip(xs, columns, strict=True):
        draw.text((x, y), label, fill="white", font_size=16)
    y += 22
    for (label, images), height in zip(rows, heights, strict=True):
        draw.text((margin, y), label + (" (100%)" if y_note and label != "Fit" else ""),
                  fill="#cccccc", font_size=13)
        for x, pixels in zip(xs, images, strict=True):
            image.paste(Image.fromarray(pixels), (x, y+19))
        y += height
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, icc_profile=ICC, compress_level=2)


def detail_metrics(reference, test):
    a, b = rp.lab(reference), rp.lab(test)
    changes = b[..., 1:] - a[..., 1:]
    # Robust screen for localized hue changes, separate from genuine fine-speck removal.
    broad = cv2.GaussianBlur(changes, (0, 0), 12.)
    interior = broad[36:-36, 36:-36]
    sides = (a, b)
    gradients = [
        np.stack([cv2.Sobel(f, -1, dx, dy, ksize=3)[3:-3, 3:-3]
                  for dx, dy in ((1, 0), (0, 1))], axis=-1) for f in sides
    ]

    def projection(channel):
        aa, bb = (g[:, :, channel, :] for g in gradients)
        energy = np.sum(aa*aa, axis=(2, 3))
        select = energy >= np.quantile(energy, .90)
        return float(np.sum((aa*bb)[select], dtype=np.float64) /
                     max(np.sum(energy[select], dtype=np.float64), 1e-12))

    return {"strong_luma_edge_retention": projection(slice(0, 1)),
            "strong_chroma_edge_retention": projection(slice(1, 3)),
            "mean_ab_shift": float(np.linalg.norm(interior.mean(axis=(0, 1)))),
            "broad_ab_change_p99": float(np.quantile(np.linalg.norm(interior, axis=-1), .99))}


def windows_ablation(source, state, context, rect, test):
    """Choose no new sample: measure single knob changes on a frozen backdrop."""
    # Preserve globally aligned coarse cells and the exact bounded grade window.
    # Round-two holdouts use an unedited SDR grade and have no grade maps/locals.
    with source.map("r") as rgb:
        pad = rd.padded(rect, source.shape, 384)
        crop = rd.crop(rgb, pad)
        select = rd.local(rect, pad)
        h, w = rgb.shape[:2]
        named = {
            "Round 2": ROUND2,
            "Gain only": Tuning(gain=1.38),
            "Scale only": Tuning(wide=test.wide),
            "Slope only": Tuning(slope=test.slope),
            "Confidence only": Tuning(confidence=1.10),
            "New response, old slope protection": replace(test, slope=1.),
            "New response, no wide extension": replace(test, wide=0.),
            "All": test,
        }
        data = {}
        for tag, result in zip(named, process(crop, (pad[1], pad[0]), tuple(named.values()), True), strict=True):
            grade = rd.adj.apply_fixed_source_adjustments(
                result, state, KIND, color_context=context,
                frame_window=rd.adj.FrameWindow(left=pad[0], top=pad[1], width=w, height=h))
            data[tag] = rp.chroma(rd.crop(grade, select))
        return data


def grade_parity(diff_a, diff_b):
    changes = {key: np.abs(x.astype(np.int16) - diff_b[key].astype(np.int16))
               for key, x in diff_a.items()}
    sample_count = sum(a.size for a in changes.values())
    return {"max_code": int(max(np.max(a) for a in changes.values())),
            "different_channel_samples": int(sum(np.count_nonzero(a) for a in changes.values())),
            "channel_samples": sample_count,
            "max_code_per_view": {k: int(a.max()) for k, a in changes.items()}}


def full_compare(old, new, *, original=None, strict=True):
    """Scan bounded strips after timing. Check that fast-only candidates stay finite and zero-Y."""
    max_diff, total, num, exact = 0., 0., 0, 0
    max_y = 0.
    with old.map("r") as a, new.map("r") as b:
        for y in range(0, a.shape[0], 96):
            p, q = a[y:y+96], b[y:y+96]
            error = np.abs(p - q)
            max_diff = max(max_diff, float(error.max()))
            total += np.sum(error, dtype=np.float64)
            exact += int(np.count_nonzero(error == 0))
            num += error.size
    if original is not None:
        with original.map("r") as a, new.map("r") as b:
            for y in range(0, a.shape[0], 96):
                max_y = max(max_y, invariant(a[y:y+96], b[y:y+96])["y_max"])
    if strict and max_diff > 2e-6:
        raise AssertionError(f"Full frame fast/reference difference: {max_diff:g}")
    return {"scene_rgb_max_abs": max_diff, "scene_rgb_mean_abs": float(total/num),
            "scene_rgb_exact_fraction": exact/num, "max_scene_y_change": max_y}


def timing(photo, name):
    with scratch() as directory, prepared(photo, directory) as (parts, state, context, clean, note):
        source = parts[0]
        slow2, old = profile(source, directory)
        rd.log(name, "round-two original", old)
        reference = RUNGS[STRONGEST]
        target2 = rd.DeliveryFrame(directory / "fast2.rgb", source.shape)
        fast2 = frame(source, {ROUND2: target2})
        rd.log(name, "round-two fast", f"{fast2:.2f}s")
        slow3 = rd.DeliveryFrame(directory / "slow3.rgb", source.shape)
        slow3_time = frame(source, {reference: slow3}, fast=False, workers=2, check=True)
        rd.log(name, "strongest reference", f"{slow3_time:.2f}s")
        target3 = rd.DeliveryFrame(directory / "fast3.rgb", source.shape)
        fast3 = frame(source, {reference: target3})
        rd.log(name, "strongest fast", f"{fast3:.2f}s")
        b2 = full_compare(slow2, target2, original=source)
        b3 = full_compare(slow3, target3, original=source)
        rects = regions(photo) if isinstance(photo, dict) else rd.CASE["photos"][photo]["regions"]
        for receipt, a, b in ((b2, slow2, target2), (b3, slow3, target3)):
            get = lambda f: views((f, *parts[1:]), state, context, rects)[0]
            receipt["sdr_review"] = grade_parity(get(a), get(b))
            if receipt["sdr_review"]["max_code"] > 1:
                raise AssertionError(receipt)
        rd.write_json(OUT / "receipts" / f"timing-{name}.json", {
            "machine": MACHINE, "shape": source.shape, "clean_seconds": clean,
            "round_two_original": old, "round_two_fast_seconds": fast2,
            "strongest_reference_seconds": slow3_time, "strongest_fast_seconds": fast3,
            "round_two_parity": b2, "strongest_parity": b3,
            "workers": {"old": 2, "fast": FAST_WORKERS},
            "fast_kernels": "native C" if native.LIB else "NumPy/OpenCV",
            "peak_working_set_bytes": rd.seam.peak_rss()})


def review(photo, name, *, inspect=False):
    start = perf_counter()
    with scratch() as directory, prepared(photo, directory) as (parts, state, context, clean, note):
        source = parts[0]
        rects = regions(photo)
        screens, floats = {}, {}
        screens[CURRENT], floats[CURRENT] = views(parts, state, context, rects)
        destinations = {t: rd.DeliveryFrame(directory / f"candidate-{i}.rgb", source.shape)
                        for i, t in enumerate(RUNGS.values())}
        ladder_time = frame(source, destinations)
        rd.log(name, "all four native candidates", f"{ladder_time:.2f}s")
        for label, t in RUNGS.items():
            f = destinations[t]
            screens[label], floats[label] = views((f, *parts[1:]), state, context, rects)
            f.path.unlink()
        labels = tuple(screens)
        rows = tuple(rects)
        title = name.replace("-", " ").title()
        if photo != LETTERING:
            sheet(OUT / f"{name}-ladder.png", f"Photo {title} | Extra colour cleanup", labels,
                  [(row, [screens[l][row] for l in labels]) for row in ("Fit", *rows)],
                  subtitle="Fit checks the whole picture. Use 100% zoom on the crops. No added Film Grain.")
        if inspect:
            make_inspection(name, rows, screens)
        # Store a two-column native veto sheet per source, together by filename.
        # Also keep these as composition inputs for the single bundled detail sheet.
        sheet(OUT / "details" / f"{name}.png", title, (CURRENT, STRONGEST),
              [(row, [screens[CURRENT][row], screens[STRONGEST][row]])
               for row in rows if row not in ("Backdrop", "backdrop", "mottle") or name == "04-rose-booth"],
              subtitle="100% native crop pixels. Compare texture, colour and edges.")
        backdrop = "mottle" if photo == SIDE else "Backdrop"
        ablations = (windows_ablation(source, state, context, rects[backdrop], RUNGS[STRONGEST])
                     if name in ("01-pale-wall", "02-dark-green", "04-rose-booth") else None)
        rd.write_json(OUT / "receipts" / f"{name}.json", {
            "machine": MACHINE, "shape": source.shape, "case_locks": lock_hashes(), "source_info": note,
            "native_regions": rects, "clean_seconds": clean, "all_ladder_seconds_including_checks": ladder_time,
            "rungs": {l: asdict(t) for l, t in RUNGS.items()},
            "backdrop": {l: rp.chroma(floats[l][backdrop]) for l in labels if backdrop in floats[l]},
            "ablations_same_backdrop": ablations,
            "detail": {l: {row: detail_metrics(floats[CURRENT][row], floats[l][row])
                           for row in rows if row != backdrop} for l in labels[1:]},
            "peak_working_set_bytes": rd.seam.peak_rss(),
            "wall_seconds": perf_counter() - start})


def make_inspection(name, rows, screens):
    # Native-sized detail pieces for model-assisted side-by-side inspection.
    # Use overlapping windows if needed to cover the whole locked crops.
    regions_ = [r for r in rows if r not in ("Backdrop", "backdrop", "mottle") or name == "04-rose-booth"]
    labels = tuple(screens)
    for i, row in enumerate(regions_):
        h, w = screens[CURRENT][row].shape[:2]
        for j, x in enumerate(range(0, w, 240)):
            sheet(OUT / "inspect" / f"{name}-{i}-{j}.png", f"{name} | {row}", labels,
                  [(row, [screens[l][row][:, x:x+240] for l in labels])],
                  subtitle=f"Native pixels, horizontal crop offset {x}")


def detail_bundle():
    tiles = []
    try:
        for name in CASES:
            tiles.append(Image.open(OUT / "details" / f"{name}.png"))
        w = max(t.width for t in tiles)
        h = 64 + sum(t.height for t in tiles)
        dst = Image.new("RGB", (w, h), "#191919")
        draw = ImageDraw.Draw(dst)
        draw.text((14, 12), "Detail check | Current Clean Grain vs " + STRONGEST, fill="white", font_size=22)
        draw.text((14, 42), "Use 100% zoom and scroll down. Same native pixels as the ladder.", fill="white", font_size=14)
        y = 64
        for tile in tiles:
            dst.paste(tile, (0, y))
            y += tile.height
        dst.save(OUT / "08-detail-check.png", icc_profile=ICC, compress_level=2)
    finally:
        for tile in tiles:
            tile.close()


def main():
    cv2.setNumThreads(1)
    args = ArgumentParser(description=__doc__)
    args.add_argument("--photo", action="append", choices=tuple(CASES))
    args.add_argument("--timing", action="append", choices=("18mp", "42mp"))
    args.add_argument("--inspect", action="store_true")
    args.add_argument("--bundle", action="store_true")
    args.add_argument("--no-native", action="store_true", help="use the NumPy/OpenCV fallback")
    values = args.parse_args()
    do_review = not (values.timing or values.bundle) or values.photo
    if values.timing or do_review:
        with native.enabled(not values.no_native):
            for name in values.timing or ():
                timing(CANON if name == "18mp" else LOCKED[3], name)
            if do_review:
                for name in values.photo or CASES:
                    review(CASES[name], name, inspect=values.inspect)
    if values.bundle or not (values.photo or values.timing):
        detail_bundle()


if __name__ == "__main__":
    main()
