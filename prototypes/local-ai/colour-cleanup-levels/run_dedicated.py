"""Render the dedicated colour-only experiment and time its CPU components."""
from argparse import ArgumentParser
from contextlib import ExitStack, contextmanager
from time import perf_counter

import affinity
import dedicated as method
from protection import BASE, BEFORE
from run_levels import KNOTS, preview_bench, skin_metrics
from study import (CASES, LETTERING, MACHINE, OUT, PORTRAITS, PRIMARY, SKIN, backdrop,
                   case_locks, cv2, inputs, native, old, prior, rd, regions, rp, scratch)


@contextmanager
def primary_sources(directory):
    photo = CASES[PRIMARY]
    with rd.session_for(photo, rd.CASE["photos"][photo], rd.photo_root(),
                        directory, inputs.MANIFEST[photo]) as (session, receipt):
        state = rd.state_for(session.adjustments, False)
        ordinary = directory / "ordinary"
        colour_only = directory / "luma-off"
        ordinary.mkdir()
        colour_only.mkdir()
        t = perf_counter()
        clean = rp.prepare_clean(rd._StagedDelivery(session, ordinary, share_hdr=False),
                                 session, state, ordinary)
        elapsed = perf_counter() - t
        t = perf_counter()
        # Keep the app's current colour settings. Explicitly disable the
        # wavelet luma channel and its evenly distributed-grain adjustment.
        session.denoise.controls.luminance = 0
        session.denoise.controls.grain_evenness = 0
        job = rd._StagedDelivery(session, colour_only, share_hdr=False)
        with ExitStack() as maps:
            def mapped(render):
                out = rp._render_mapped(colour_only / f"clean-{len(job.mapped_frames)}.rgb", render)
                if not isinstance(out, rd.DeliveryFrame):
                    return out
                a = maps.enter_context(out.map("r"))
                job.mapped_frames[id(a)] = out
                return a
            with rp.share_delivery_grain(session, state, render_grain=mapped):
                no_luma = job._sources(prior.KIND, state)
            job.mapped_frames.clear()
        elapsed_zero = perf_counter() - t
        rd.log(PRIMARY, "prepared Current and luma-off", round(elapsed, 2), round(elapsed_zero, 2), "s")
        yield (clean, state, session.color_context, elapsed, receipt), no_luma, elapsed_zero


def levels(source, folder, cold):
    rc = {l: rd.DeliveryFrame(folder / f"dedicated-{i}.rgb", source.shape)
          for i, l in enumerate(method.LEVELS)}
    if cold:
        elapsed = {}
        for l, f in rc.items():
            elapsed[l] = method.frame(source, {l: f})
            rd.log(l, "independent dedicated full resolution", round(elapsed[l], 3), "s")
    else:
        elapsed = method.frame(source, rc)
        rd.log("dedicated full ladder (shared work)", round(elapsed, 2), "s")
    return rc, elapsed


def preview_timings(source, rc, parts, state, context):
    if parts[1] is not None:
        raise AssertionError("Timing grade expects no separate SDR reference")
    h, w = source.shape[:2]
    rect = (w//2-1280, h//2-720, w//2+1280, h//2+720)
    padded = rd.padded(rect, source.shape, 96)
    fits, crops, cold = [], [], {}
    for l, f in ((BASE, source), *rc.items()):
        with f.map("r") as a:
            t = perf_counter()
            fits.append(rd.fit(a, 2560))
            crops.append(rd.crop(a, padded).copy())
            cold[l] = (perf_counter()-t)*1000
    return {"cold_copy_and_reduce_ms_per_knot": cold,
            "fit": preview_bench(tuple(fits), state, context, frame_shape=source.shape),
            "native": preview_bench(tuple(crops), state, context,
                                    rect=rect, padded=padded, frame_shape=source.shape),
            "native_rect": rect}


def render(name, folder, entry, *, zero_luma=False, bench=False):
    parts, state, context, clean, note = entry
    rc, elapsed = levels(parts[0], folder, bench)
    if bench:
        preview = preview_timings(parts[0], rc, parts, state, context)
        rd.write_json(OUT / "receipts" / "dedicated-timing-42mp.json",
            {"machine": MACHINE, "photo": name, "shape": parts[0].shape, "workers": method.WORKERS,
             "clean_seconds": clean, "full_extra_seconds": elapsed, "preview": preview,
             "peak_working_set_bytes": rd.seam.peak_rss()})
    suff = "-luminance-off" if zero_luma else ""
    rects = regions(name)
    screens, grades = {}, {}
    for label, f in ((BASE, parts[0]), *rc.items()):
        windows = {**rects, "Affinity framing": affinity.WINDOW} if name == PRIMARY else rects
        screens[label], grades[label] = prior.views((f, *parts[1:]), state, context, windows)
        if name == PRIMARY:
            screens[label]["Affinity framing"] = affinity.resize_display(grades[label].pop("Affinity framing"))
        if label != BASE:
            f.path.unlink()
    columns = ("Luminance off + current colour", *method.LEVELS) if zero_luma else KNOTS
    path = OUT / (f"{name}{suff}.png" if name in PORTRAITS else "08-lettering-check.png")
    if name in PORTRAITS:
        primary_rows = tuple(dict.fromkeys((backdrop(name), SKIN[name], *rects)))
        title = ("DSC05622 | Clean Grain luminance off" if zero_luma else
                 f"{name.replace('-', ' ').title()} | Dedicated colour cleanup")
        subtitle = ("Every column keeps Clean Grain luminance off. Set the marked crops to 100%." if zero_luma else
                    "Current = extra colour control off. Set marked crops to 100%. No added Film Grain.")
        prior.sheet(path, title, columns, [(row, [screens[l][row] for l in KNOTS])
                    for row in ("Fit", *primary_rows)], subtitle=subtitle)
        if name == PRIMARY:
            affinity.append(path, {l: screens[l]["Affinity framing"] for l in KNOTS})
    else:
        prior.sheet(path, "Lettering control | Dedicated colour cleanup", KNOTS,
            [(row, [screens[l][row] for l in KNOTS]) for row in rects],
            subtitle="Same native pixels in every column. Check the red T* mark.")
    b = backdrop(name)
    detail = {l: {r: prior.detail_metrics(grades[BASE][r], grades[l][r]) for r in rects if r != b}
              for l in rc}
    data = {"machine": MACHINE, "source_info": note, "case_locks": case_locks(),
            "shape": parts[0].shape, "native_regions": rects,
            "clean_seconds": clean, "extra_seconds": elapsed, "controls": method.LEVELS,
            "peak_working_set_bytes": rd.seam.peak_rss(), "clean_grain_luminance_off": zero_luma,
            "detail": detail}
    if name in PORTRAITS:
        data["skin"] = {l: skin_metrics(grades[BASE][SKIN[name]], grades[l][SKIN[name]]) for l in rc}
        data["backdrop"] = {l: rp.chroma(c[b]) for l, c in grades.items()}
    rd.write_json(OUT / "receipts" / f"dedicated-{name}{suff}.json", data)
    return grades


def run_primary(include_zero):
    with scratch() as folder:
        if not include_zero:
            with inputs.prepared(CASES[PRIMARY], folder) as entry:
                render(PRIMARY, folder, entry)
            return
        with primary_sources(folder) as (entry, no_luma, elapsed_zero):
            render(PRIMARY, folder, entry)
            render(PRIMARY, folder, (no_luma, entry[1], entry[2], elapsed_zero, entry[4]), zero_luma=True)


def timing_18mp():
    with scratch() as folder, inputs.prepared(inputs.CANON, folder) as (parts, _, _, clean, _):
        _, elapsed = levels(parts[0], folder, True)
        rd.write_json(OUT / "receipts" / "dedicated-timing-18mp.json",
            {"machine": MACHINE, "shape": parts[0].shape, "workers": method.WORKERS,
             "clean_seconds": clean, "full_extra_seconds": elapsed,
             "peak_working_set_bytes": rd.seam.peak_rss()})


def main():
    cv2.setNumThreads(1)
    opts = ArgumentParser(description=__doc__)
    opts.add_argument("--photo", choices=tuple(CASES), action="append")
    opts.add_argument("--timing", action="store_true",
                      help="18 MP and, if rose booth is selected, 42 MP and previews")
    opts.add_argument("--skip-luma-off", action="store_true", help="don't render the second primary sheet")
    a = opts.parse_args()
    with native():
        for name in a.photo or CASES:
            if name == PRIMARY:
                run_primary(not a.skip_luma_off)
                continue
            with scratch() as folder, inputs.prepared(CASES[name], folder) as entry:
                render(name, folder, entry, bench=a.timing and name == "04-rose-booth")
        if a.timing:
            timing_18mp()


if __name__ == "__main__":
    main()
