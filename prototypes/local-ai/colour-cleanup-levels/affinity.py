"""Add the primary photo's matched Affinity framing to its existing review sheet."""
from contextlib import ExitStack

from PIL import Image, ImageDraw
from protection import BASE, HALO, LEVELS, tile
from study import CASES, OUT, PRIMARY, ca, cv2, inputs, native, old, prior, rd, scratch

# Registered using the round-one Current Fit and features in the supplied
# screenshot, then rounded to a source rectangle. The screenshot says 76%
# in Affinity, but its attached 2000 px raster has also been reduced.
WINDOW = (2600, 1460, 5552, 3112)
DISPLAY_SIZE = (1758, 983)


def comparison_panel(crops):
    w, h = DISPLAY_SIZE
    panel = Image.new("RGB", (w + 28, 80 + 4*(h + 35)), "#191919")
    draw = ImageDraw.Draw(panel)
    draw.text((14, 10), "Affinity reference framing | DSC05622", fill="white", font_size=23)
    draw.text((14, 45), "Approximately the same field of view and raster scale as Steve's 76% screenshot.",
              fill="#ccc", font_size=15)
    y = 73
    for label in (BASE, *LEVELS):
        draw.text((14, y), label, fill="white", font_size=17)
        panel.paste(Image.fromarray(crops[label]), (14, y+24))
        y += h + 35
    return panel


def append(path, crops):
    with Image.open(path) as earlier, comparison_panel(crops) as panel:
        if "affinity_framing" in earlier.info:
            return
        merged = Image.new("RGB", (max(earlier.width, panel.width), earlier.height+panel.height), "#191919")
        merged.paste(earlier)
        merged.paste(panel, (0, earlier.height))
    from PIL.PngImagePlugin import PngInfo
    metadata = PngInfo()
    metadata.add_text("affinity_framing", repr(WINDOW))
    merged.save(path, icc_profile=prior.ICC, pnginfo=metadata, compress_level=2)


def resize_display(rgb):
    return rd.display(cv2.resize(rgb, DISPLAY_SIZE, interpolation=cv2.INTER_AREA), prior.KIND)


def render():
    """Native bounded repeat for the late-added reference framing only."""
    from hdr_finisher.global_clarity import global_clarity_field
    from hdr_finisher.hsl_selection import build_frame_maps

    path = OUT / f"{PRIMARY}.png"
    with Image.open(path) as existing:
        if "affinity_framing" in existing.info:
            return
    cv2.setNumThreads(1)
    with scratch() as folder, native(), inputs.prepared(CASES[PRIMARY], folder) as (parts, state, context, *_):
        source, reference, locals_, _ = parts
        if locals_:
            raise AssertionError("Expected a global saved grade")
        grade_rect = rd.padded(WINDOW, source.shape, 96)
        mottle_rect = rd.padded(grade_rect, source.shape, HALO)
        speck_rect = rd.padded(mottle_rect, source.shape, ca.SPECK_HALO)
        h, w = source.shape[:2]
        with ExitStack() as stack:
            rgb = stack.enter_context(source.map("r"))
            ref = stack.enter_context(reference.map("r")) if reference is not None else None
            ref_crop = rd.crop(ref, grade_rect) if ref is not None else None
            mapped = build_frame_maps(rgb, ref, state, prior.KIND, context, 1., geometry_fixed=True)
            clarity = global_clarity_field(rgb, ref, state, prior.KIND, geometry_fixed=True)
            proxy = rd.fit(rgb, 920)
            proxy_ref = rd.fit(ref, 920) if ref is not None else None
            fit = rd.adj.apply_fixed_source_adjustments(proxy, state, prior.KIND,
                fixed_sdr_reference=proxy_ref, color_context=context, source_pixel_scale=920/max(h, w),
                include_output_highlight_compression=False, apply_output_clamp=False)
            anchor = rd.adj.HighlightAnchor(sdr_peak=rd.finish_output_highlights(fit, state, prior.KIND, context))

            orig = rd.crop(rgb, grade_rect)
            specks = old.fast_specks(rd.crop(rgb, speck_rect))
            filtered = rd.crop(specks, rd.local(mottle_rect, speck_rect))
            candidates = tile(filtered, (mottle_rect[1], mottle_rect[0]),
                              rd.local(grade_rect, mottle_rect), LEVELS)
            result = {}
            for name, pixels in zip((BASE, *LEVELS), (orig, *candidates), strict=True):
                old.invariant(orig, pixels)
                graded = rd.adj.apply_fixed_source_adjustments(pixels, state, prior.KIND,
                    fixed_sdr_reference=ref_crop, color_context=context, hsl_map=mapped, clarity_field=clarity,
                    highlight_anchor=anchor,
                    frame_window=rd.adj.FrameWindow(left=grade_rect[0], top=grade_rect[1], width=w, height=h))
                result[name] = resize_display(rd.crop(graded, rd.local(WINDOW, grade_rect)))
            append(path, result)
            rd.write_json(OUT / "receipts" / "affinity-framing.json",
                {"native_rectangle": WINDOW, "output_dimensions": DISPLAY_SIZE,
                 "fit_and_full_grade_anchors": "Current SDR grade shared for bounded comparison",
                 "reference_comparison": "Visual only", "peak_working_set_bytes": rd.seam.peak_rss()})


if __name__ == "__main__":
    render()
