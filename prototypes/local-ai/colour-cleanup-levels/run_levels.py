"""Render review sheets and benchmark the additional, CPU-only colour pass."""
from argparse import ArgumentParser
from time import perf_counter

from study import (CASES, LETTERING, MACHINE, OUT as REVIEW_ROOT, PORTRAITS, PRIMARY, SKIN, backdrop,
                   case_locks, cv2, inputs, native, np, old, prior, rd, regions, rp, scratch)
from protection import BASE, BEFORE, LEVELS, frame
import affinity
from colour.difference import delta_E_CIE2000

KNOTS = BASE, *LEVELS
OUT = REVIEW_ROOT / "round3-trial"


def stats(a):
    return dict(mean=float(a.mean()), p95=float(np.quantile(a, .95)))


def skin_metrics(ref, result):
    a, b = rp.lab(ref), rp.lab(result)
    c, d = (old.length(lab[..., 1:]) for lab in (a, b))
    de = delta_E_CIE2000(a, b)
    dc = d - c
    dh = np.sqrt(np.maximum(old.length(b[..., 1:] - a[..., 1:]) ** 2 - dc ** 2, 0))
    low_a, low_b = (cv2.GaussianBlur(lab, (0, 0), 12)[36:-36, 36:-36]
                    for lab in (a, b))
    low_dc = old.length(low_b[..., 1:]) - old.length(low_a[..., 1:])
    return {"delta_e2000": stats(de), "delta_c_abs": stats(np.abs(dc)),
            "delta_c_signed_mean": float(dc.mean()), "delta_h_ab": stats(dh),
            "broad_delta_e2000": stats(delta_E_CIE2000(low_a, low_b)),
            "broad_delta_c_abs": stats(np.abs(low_dc)),
            "broad_delta_c_signed_mean": float(low_dc.mean())}


def render(name):
    start = perf_counter()
    with scratch() as folder, inputs.prepared(CASES[name], folder) as (parts, state, context, clean, note):
        source = parts[0]
        rects = regions(name)
        rc = {label: rd.DeliveryFrame(folder / f"candidate-{i}.rgb", source.shape)
              for i, label in enumerate((*LEVELS, BEFORE) if name in PORTRAITS else LEVELS)}
        elapsed = frame(source, rc)
        rd.log(name, "full native ladder (shared work)", round(elapsed, 2), "s")
        pixels, floats = {}, {}
        for arm, f in ((BASE, source), *rc.items()):
            # The same native SDR grade, crop and Fit path as round three.
            # Do not retain an extra large before-protection panel which isn't
            # part of the Affinity comparison.
            windows = {**rects, "Affinity framing": affinity.WINDOW} if name == PRIMARY and arm in KNOTS else rects
            pixels[arm], floats[arm] = prior.views((f, *parts[1:]), state, context, windows)
            if "Affinity framing" in floats[arm]:
                pixels[arm]["Affinity framing"] = affinity.resize_display(floats[arm].pop("Affinity framing"))
            if arm != BASE:
                f.path.unlink()
        if name in PORTRAITS:
            primary = tuple(dict.fromkeys((backdrop(name), SKIN[name], *rects)))
            prior.sheet(OUT / f"{name}.png", f"{name.replace('-', ' ').title()} | Colour cleanup",
                KNOTS, [(r, [pixels[l][r] for l in KNOTS]) for r in ("Fit", *primary)],
                subtitle="Current = Off. Set the viewer to 100% for the marked crops. No added Film Grain.")
            if name == PRIMARY:
                affinity.append(OUT / f"{name}.png", {l: pixels[l]["Affinity framing"] for l in KNOTS})
            path = OUT / "receipts" / f"{name}-skin-panel.png"
            skin_labels = BASE, BEFORE, "Level 1"
            prior.sheet(path, name.replace("-", " ").title(), skin_labels,
                [(SKIN[name], [pixels[l][SKIN[name]] for l in skin_labels])],
                subtitle="Same native skin pixels and same SDR grade in all three columns.")
        else:
            prior.sheet(OUT / "08-lettering-check.png", "Lettering control | Small real red detail",
                KNOTS, [(r, [pixels[l][r] for l in KNOTS]) for r in rects],
                subtitle="Same native pixels in every column. Check the red T* mark.")
        b = backdrop(name)
        report = {"machine": MACHINE, "shape": source.shape, "case_locks": case_locks(),
                  "source_info": note, "native_regions": rects, "clean_seconds": clean,
                  "ladder_seconds_shared": elapsed, "wall_seconds": perf_counter() - start,
                  "peak_working_set_bytes": rd.seam.peak_rss(),
                  "detail": {l: {row: prior.detail_metrics(floats[BASE][row], floats[l][row])
                                 for row in rects if row != b} for l in rc}}
        if name in PORTRAITS:
            report["skin"] = {l: skin_metrics(floats[BASE][SKIN[name]], floats[l][SKIN[name]]) for l in rc}
            report["backdrop"] = {l: rp.chroma(f[b]) for l, f in floats.items()}
        rd.write_json(OUT / "receipts" / f"{name}.json", report)


def bundle():
    from PIL import Image, ImageDraw
    pics = []
    try:
        for name in PORTRAITS:
            pics.append(Image.open(OUT / "receipts" / f"{name}-skin-panel.png"))
        width, height = max(im.width for im in pics), sum(im.height for im in pics)
        canvas = Image.new("RGB", (width, height + 64), "#191919")
        draw = ImageDraw.Draw(canvas)
        draw.text((14, 9), "Skin protection at the same strength", fill="white", font_size=22)
        draw.text((14, 38), "At 100%, compare Current, old Rung 3 and protected Level 1.", fill="#ccc",
                  font_size=15)
        y = 64
        for im in pics:
            canvas.paste(im, (0, y))
            y += im.height
        canvas.save(OUT / "07-skin-protection.png", icc_profile=prior.ICC, compress_level=2)
    finally:
        for im in pics:
            im.close()
    for name in PORTRAITS:
        (OUT / "receipts" / f"{name}-skin-panel.png").unlink()


def mix(knots, strength):
    """Fit and native cache share an exact piecewise-linear definition."""
    if not 0 <= strength <= 3:
        raise ValueError("Preview strength is 0 to 3")
    i = int(strength)
    t = strength - i
    if t == 0:
        return knots[i]
    return cv2.addWeighted(knots[i], 1 - t, knots[i + 1], t, 0)


def timed_updates(fn, strengths):
    fn(.5)
    result = []
    for strength in strengths:
        t = perf_counter()
        fn(strength)
        result.append((perf_counter()-t)*1000)
    return {"median_ms": float(np.median(result)), "p95_ms": float(np.quantile(result, .95)),
            "max_ms": max(result), "samples": len(result)}


def preview_bench(knots, state, context, *, rect=None, padded=None, frame_shape=None):
    # All fits are exact area reductions of the native knots, not a re-run
    # of the native-scale filter on a much smaller photo.
    def grade(rgb):
        args = {} if rect is None else {"frame_window": rd.adj.FrameWindow(
            left=padded[0], top=padded[1], width=frame_shape[1], height=frame_shape[0])}
        if rect is None:
            args["source_pixel_scale"] = max(rgb.shape[:2])/max(frame_shape[:2])
        result = rd.adj.apply_fixed_source_adjustments(rgb, state, prior.KIND,
                                                       color_context=context, **args)
        return result if rect is None else rd.crop(result, rd.local(rect, padded))

    def display(rgb):
        return rd.display(rgb, prior.KIND)

    start = perf_counter()
    cooked = tuple(grade(k) for k in knots)
    display_knots = tuple(display(g) for g in cooked)
    grade_cache_ms = (perf_counter() - start) * 1000
    del cooked
    strengths = tuple(np.random.default_rng(70305).uniform(.01, 2.99, 15))
    check_strengths = (.25, .5, .75, 1.25, 1.5, 1.75, 2.25, 2.5, 2.75)
    sampled = []
    max_channel = 0
    for s in check_strengths:
        ref = display(grade(mix(knots, s)))
        alt = mix(display_knots, s)
        gap = np.abs(ref.astype(np.int16) - alt)
        max_channel = max(max_channel, int(gap.max()))
        a, b = (cv2.cvtColor(np.ascontiguousarray(g[::8, ::8], dtype=np.float32) / 255,
                             cv2.COLOR_RGB2Lab) for g in (ref, alt))
        sampled.append(delta_E_CIE2000(a, b).reshape(-1))
    report_shape = display_knots[0].shape
    return {"display_shape": report_shape, "scene_knots_bytes": sum(k.nbytes for k in knots),
            "display_knots_bytes": sum(k.nbytes for k in display_knots),
            "build_display_knots_from_scene_ms": grade_cache_ms,
            "scene_mix_only": timed_updates(lambda s: mix(knots, s), strengths),
            "exact_mix_grade_encode": timed_updates(lambda s: display(grade(mix(knots, s))), strengths),
            "display_crossfade_only": timed_updates(lambda s: mix(display_knots, s), strengths),
            "display_crossfade_vs_exact": {"sampled_de2000": stats(np.concatenate(sampled)),
                                             "max_sdr_code": max_channel,
                                             "check_strengths": check_strengths}}


def timing(kind):
    photo = inputs.CANON if kind == "18mp" else CASES["04-rose-booth"]
    with scratch() as folder, inputs.prepared(photo, folder) as (parts, state, context, clean, _):
        source = parts[0]
        h, w = source.shape[:2]
        rect = (w//2-1280, h//2-720, w//2+1280, h//2+720)
        padded = rd.padded(rect, source.shape, 96)
        fits, crops = {}, {}
        cold = {}
        fit_reduction_ms = {}

        def cache(label, f):
            with f.map("r") as a:
                start = perf_counter()
                fits[label] = rd.fit(a, 2560)
                crops[label] = rd.crop(a, padded).copy()
                fit_reduction_ms[label] = (perf_counter()-start)*1000

        if kind == "42mp":
            if parts[1] is not None:
                raise AssertionError("Timing grade is expected not to need a separate SDR reference")
            cache(BASE, source)
        for i, label in enumerate(LEVELS):
            dst = rd.DeliveryFrame(folder / f"level-{i}.rgb", source.shape)
            cold[label] = frame(source, {label: dst})
            rd.log(kind, label, round(cold[label], 3), "additional CPU seconds")
            if kind == "42mp":
                cache(label, dst)
            dst.path.unlink()
        previews = None
        if kind == "42mp":
            previews = {
                "cold_copy_and_reduce_ms_per_knot": fit_reduction_ms,
                "fit": preview_bench(tuple(fits.values()), state, context, frame_shape=source.shape),
                "native": preview_bench(tuple(crops.values()), state, context,
                                        rect=rect, padded=padded, frame_shape=source.shape),
                "native_rect": rect,
            }
        rd.write_json(OUT / "receipts" / f"timing-{kind}.json",
            {"machine": MACHINE, "shape": source.shape, "workers": old.FAST_WORKERS,
             "clean_seconds": clean, "full_extra_seconds": cold, "preview": previews,
             "peak_working_set_bytes": rd.seam.peak_rss()})


def main():
    cv2.setNumThreads(1)
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--photo", choices=tuple(CASES), action="append")
    parser.add_argument("--timing", choices=("18mp", "42mp"), action="append")
    parser.add_argument("--bundle", action="store_true")
    parser.add_argument("--all", action="store_true", help="render all sheets, even with timing flags")
    a = parser.parse_args()
    all_photos = a.all or not (a.photo or a.timing or a.bundle)
    if all_photos or a.photo or a.timing:
        with native():
            for name in tuple(CASES) if all_photos else a.photo or []:
                render(name)
            if all_photos or a.bundle:
                bundle()
            for name in a.timing or []:
                timing(name)
    elif a.bundle:
        bundle()


if __name__ == "__main__":
    main()
