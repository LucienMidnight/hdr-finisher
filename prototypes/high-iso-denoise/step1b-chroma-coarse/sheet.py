"""Render native-size comparison rows and report display colour changes."""

from html import escape

import colour
import cv2
import numpy as np
from PIL import Image, ImageDraw

import diagnostics as diag
from report import table


# Fixed visibly skin-only rectangles, in the native crop's xyxy coordinates.
# Exclude eyes, eyelashes, lips and background from the actual cast measure.
SKIN_REGIONS = {"0790-face": (174, 105, 331, 167), "5622-cheek": (365, 355, 472, 474)}


def lab(rgb, ev):
    return colour.XYZ_to_Lab(colour.RGB_to_XYZ(diag.sdr_linear(rgb, ev), colour.RGB_COLOURSPACES["sRGB"]))


def de(a, b):
    return colour.difference.delta_E_CIE2000(a, b)


def skin(baseline, variants, ev, key):
    x, y, r, b = SKIN_REGIONS[key]
    region = np.s_[y:b, x:r]
    base_mean = lab(baseline[region], ev).mean(axis=(0, 1))
    blurred = diag.skin_metrics(baseline, variants, ev)
    return {k: {"region_mean_delta_e": float(de(base_mean, lab(v[region], ev).mean(axis=(0, 1)))),
                "sigma3_mean_delta_e": blurred[k][0], "sigma3_p95_delta_e": blurred[k][1]}
            for k, v in variants.items()}


def display_colour_rms(rgb, ev):
    values = lab(rgb, ev)[..., 1:].astype(np.float32)
    mid = diag.blur(values, 3)
    return {"fine_ab": diag.rms((values - mid)[diag.INNER]),
            "broad_ab": diag.rms((mid - diag.blur(values, 18))[diag.INNER])}


def letter_colour(raw, ev, blue):
    base = lab(raw["cur-clean-grain-ev0"], ev)
    # Freeze the saturated blue b* / red a* lettering and its one-pixel-scale
    # chroma edges on the stock smooth view, not on the cleaned candidate.
    axis, polarity = (2, -1) if blue else (1, 1)
    hue = diag.blur((polarity * base[..., axis]).astype(np.float32), 1)
    mask = np.zeros_like(hue, dtype=bool)
    region = np.s_[142:332, 115:420] if blue else np.s_[58:393, 52:253]
    mask[region] = True
    peak = float(np.percentile(hue[region], 98))
    inside = hue >= max(4., .5 * peak)
    kernel = np.ones((7, 7), np.uint8)
    outer = cv2.dilate(inside.astype(np.uint8), kernel).astype(bool)
    core = cv2.erode(inside.astype(np.uint8), kernel).astype(bool)
    edges = mask & outer & ~core
    interior, halo = (hue >= .8 * peak) & mask, outer & ~inside & mask

    def grad(plane):
        return np.stack([cv2.Sobel(plane, -1, 1, 0), cv2.Sobel(plane, -1, 0, 1)], axis=-1)

    anchor = grad(hue)
    energy = np.sum(anchor**2, axis=-1)
    edges &= energy >= np.percentile(energy[edges], 75)
    reference_power = np.sum(energy[edges], dtype=np.float64)
    report = {}
    for key, rgb in raw.items():
        current = lab(rgb, ev)
        g = grad(diag.blur((polarity * current[..., axis]).astype(np.float32), 1))
        report[key] = {
            "edge_projection": float(np.sum(g[edges] * anchor[edges], dtype=np.float64) / reference_power),
            "ink_delta_e": float(de(base[interior].mean(axis=0), current[interior].mean(axis=0))),
            "halo_hue_axis_change": float(polarity * np.mean(current[..., axis][halo] - base[..., axis][halo])),
            "edge_pixels": int(edges.sum()), "ink_pixels": int(interior.sum()),
        }
    return report


def bright_colour(source, variants, ev):
    # Use the same source-anchored local top-12 cores as the brightness gate.
    y = source @ diag.LUMA
    bright = y >= min(1., y.max() * .7)
    _, labels, stats, _ = cv2.connectedComponentsWithStats(bright.astype(np.uint8), connectivity=8)
    rim = cv2.dilate(bright.astype(np.uint8), np.ones((7, 7), np.uint8)).astype(bool) & ~bright
    peaks = []
    for i, (x, t, w, h, _) in enumerate(stats[1:], 1):
        r = np.s_[t:t+h, x:x+w]
        dy, dx = np.unravel_index(np.where(labels[r] == i, y[r], -np.inf).argmax(), (h, w))
        j, k = t + dy, x + dx
        if 2 <= j < y.shape[0] - 2 and 2 <= k < y.shape[1] - 2:
            peaks.append((float(y[j, k]), j, k))
    cores = [np.s_[j-1:j+2, k-1:k+2] for _, j, k in sorted(peaks, reverse=True)[:12]]
    base = lab(variants["cur-clean-grain-ev0"], ev)
    base_rim = diag.blur(base, 1)[rim]
    base_means = np.stack([base[core].mean(axis=(0, 1)) for core in cores])
    result = {}
    for k, v in variants.items():
        current = lab(v, ev)
        means = np.stack([current[core].mean(axis=(0, 1)) for core in cores])
        delta = de(base_means, means)
        # Core chroma length in Lab. Also log per-core differences so isolated
        # outliers don't hide behind the multi-light average.
        swing = np.linalg.norm(means[:, 1:], axis=1) - np.linalg.norm(base_means[:, 1:], axis=1)
        result[k] = {"delta_e": delta.tolist(), "max_delta_e": float(delta.max()),
                     "chroma_change": swing.tolist(), "max_abs_chroma_change": float(np.abs(swing).max()),
                     "rim_p95_delta_e": float(np.percentile(de(base_rim, diag.blur(current, 1)[rim]), 95))}
    return result


def save(output, result, name, crop, panels, ev, ref_ev, *, zoom=1.):
    slug = f"{crop}-{round(zoom * 100)}"
    header = (f"{name}   |   {crop}   |   {round(zoom * 100)}%   |   "
              f"neutral SDR · exposure {ev:+.2f} EV   |   DxO {ref_ev:+.2f} EV")
    dest = output / "columns" / slug
    dest.mkdir(parents=True, exist_ok=True)
    panels = [(k, Image.fromarray(pixels)) for k, pixels in panels]
    if zoom != 1.:
        panels = [(k, img.resize((round(img.width * zoom), round(img.height * zoom)),
                                 Image.Resampling.NEAREST)) for k, img in panels]
    width, height = panels[0][1].size
    gutter = 12
    assembled = Image.new("RGB", (len(panels) * (width + gutter) + gutter, height + 80), "#202225")
    draw = ImageDraw.Draw(assembled)
    draw.text((gutter, 12), header, font=diag.GLYPH, fill="white")
    for i, (label, img) in enumerate(panels):
        x = gutter + i * (width + gutter)
        draw.text((x, 43), label, font=diag.GLYPH, fill="white")
        assembled.paste(img, (x, 68))
        img.save(dest / f"{label}.png")
    assembled.save(output / f"{slug}.png")
    result["sheets"].append({"file": f"{slug}.png", "title": header, "crop": crop})


def index(output, result):
    _, fixed, safe, safe_fixed, strong_fixed, _ = result["columns"]
    candidates = fixed, safe, safe_fixed, strong_fixed
    photo_rows = result["photos"]
    crops = {crop: r for p in photo_rows.values() for crop, r in p["crops"].items()}
    order = ("786-blueS", "786-darkbody", "786-redT", "0790-shadow", "0790-face", "0790-railing",
             "5622-cheek", "5293-booth", "0790-flames", "5293-lights")
    peak = max(r["max_abs"] for crop in crops.values() for r in crop["signed_y_vs_ev0"].values())

    def pct(crop, trial, metric, baseline=fixed):
        data = crops[crop]["scene"]
        return 100 * (data[trial][metric] / data[baseline][metric] - 1)

    shadow = "786-darkbody"
    summary = [
        "Only coarse colour changes. The brightness wavelet, its noise fit and its original input are unchanged.",
        (f"On the lifted Sony body, Safe + Level 1 changes broad colour RMS by {pct(shadow, safe_fixed, 'broad_colour'):+.0f}% "
         f"versus Level 1 alone. Strong + Level 1 changes it by {pct(shadow, strong_fixed, 'broad_colour'):+.0f}%."),
        f"Before display clipping, the largest brightness difference from stock Evenness 0 is {peak:.2g} scene-linear Y.",
        "Safe and Strong leave visible colour clouds and black pits on the Sony body. The blue S still has traces of colour fringing at 305%.",
        (f"Strong brings little extra shadow cleanup and shifts booth-light core colour by up to "
         f"{crops['5293-lights']['bright_colour_cores'][strong_fixed]['max_delta_e']:.1f} ΔE versus stock Evenness 0. "
         "Keep both settings as experiments, not new defaults."),
    ]
    names = ("Current", "Current Ev0 + L1", "Safe", "Safe + L1", "Strong + L1", "DxO XD3")
    rms_rows = [[crop, *(f"{crops[crop]['display_colour_rms'][k]['fine_ab']:.2f} / "
                         f"{crops[crop]['display_colour_rms'][k]['broad_ab']:.2f}" for k in result["columns"])]
                for crop in order]
    skin_rows = [[crop, *(f"{r['region_mean_delta_e']:.3f} / {r['sigma3_mean_delta_e']:.2f} / "
                          f"{r['sigma3_p95_delta_e']:.2f}" for k in candidates for r in [crops[crop]['skin_vs_default'][k]])]
                 for crop in ("0790-face", "5622-cheek")]
    colour_rows = [[crop, *(f"{r['edge_projection']:.1%} / {r['ink_delta_e']:.2f} / {r['halo_hue_axis_change']:+.2f}"
                            for k in candidates for r in [crops[crop]['letter_colour_vs_ev0'][k]])]
                   for crop in ("786-blueS", "786-redT")]
    light_rows = [[crop, *(f"{r['max_delta_e']:.2f} / {r['rim_p95_delta_e']:.2f} / "
                           f"{crops[crop]['bright_y_cores'][k]['worst_core_pct']:+.2f}%"
                           for k in candidates for r in [crops[crop]['bright_colour_cores'][k]])]
                  for crop in ("0790-flames", "5293-lights")]
    detail_rows = [[crop, *(f"{crops[crop]['detail_vs_stock_ev0'][k]:.5f}" for k in candidates)]
                   for crop in ("786-blueS", "786-redT", "0790-face", "0790-railing")]
    marks = result["canon_marks"]
    mark_row = [["Canon marks", *(f"{marks[k]['luma_over_2']} / {marks[k]['colour_over_2']}" for k in candidates)]]
    timing_rows = [[name, *(f"{r['18mp_seconds']:.2f} / {r['42mp_seconds']:.2f}"
                            for k in ("cur-clean-grain-ev0", safe, fixed, safe_fixed, strong_fixed)
                            for r in [p['timing']['by_variant'][k]])]
                   for name, p in photo_rows.items() if "timing" in p]
    sheets = sorted(result["sheets"], key=lambda s: order.index(s["crop"]))
    cards = "".join(f'<h2>{escape(s["title"])}</h2><div class="strip">'
                    f'<a href="{s["file"]}"><img src="{s["file"]}" alt="{escape(s["title"])}" loading="lazy"></a></div>'
                    for s in sheets)
    jump = " · ".join(f'<a href="{s["file"]}">{s["file"][:-4]}</a>' for s in sheets)
    (output / "index.html").write_text(f'''<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Step 1b · Coarse colour</title>
<style>
body{{margin:2rem;background:#15171a;color:#eff1f2;font:16px system-ui}} a{{color:#b9d6ff}}
h2{{font-size:1.15rem;margin-top:2rem}} p{{max-width:100ch}} .strip{{overflow-x:auto}} .strip img{{display:block}}
table{{border-collapse:collapse}} th,td{{padding:.44rem .65rem;border:1px solid #59606a;text-align:right}}
td:first-child,th:first-child{{text-align:left}} th{{background:#282d33}}
</style>
<h1>Step 1b · Coarse colour only</h1>
{''.join(f'<p>{escape(line)}</p>' for line in summary)}
<p>Neutral SDR with the same exposure for every app column and independent median matching for DxO.
The two highlight crops use separately reduced exposure to show core colour. Native sheets scroll horizontally.
The 305% crop is a nearest-neighbour inset. <a href="metrics.json">Full measurement receipt</a>.</p>
<p>{jump}</p>
<h2>Fine / broad colour RMS</h2>
<p>SDR Lab a*/b* variation after matching display brightness. Smaller is quieter in the flat shadows.
On faces, lettering and lights the same number also includes real colour structure.</p>
{table(('Crop', *names), rms_rows)}
<h2>Skin cast and local colour change</h2>
<p>Skin-only region-mean ΔE2000 against current default / σ3 ΔE mean / σ3 p95. The first number measures average cast
on the Canon forehead or the Sony cheek. The blurred metrics cover the original review crop interior to match Step 2.
The screens are mean &lt;0.5 and p95 &lt;1. The blurred metric also counts removal of blotches.</p>
{table(('Crop', *names[1:5]), skin_rows)}
<h2>Lettering and bright lights</h2>
<p>Lettering shows projected chroma-edge retention / ink ΔE / adjacent hue-axis change, vs stock Evenness 0.
Positive adjacent change means more of the letter hue in its surrounding ring. For lights, maximum core ΔE / outer-rim p95 ΔE
vs Evenness 0 / minimum core brightness change vs default. Treat a 1 ΔE colour change as a review flag, not a pass/fail.</p>
{table(('Crop', *names[1:5]), colour_rows)}
{table(('Crop', *names[1:5]), light_rows)}
<h2>Brightness and marks</h2>
<p>1 px luminance gradient retention vs stock Evenness 0, on registered DxO edges. For the fixed Canon marks,
counts above two times local grain, brightness / colour. Different colour counts may reflect a quieter surround.</p>
{table(('Crop', *names[1:5]), detail_rows + mark_row)}
<h2>Offline CPU time</h2>
<p>MacBook Neo, one CPU lane, 512 px native padded core. Median of six interleaved runs per photo scaled to
18 MP / 42 MP in seconds. Includes stock finishing and any Level 1 work, not decode, fit or export.
The prototype recomputes overlapping halos and separately lifts the extra chroma. These are not app waits.
Treat within 5% as timing noise. Peak review RSS {result['peak_rss_mib']:.0f} MiB.</p>
{table(('Photo', 'Evenness 0', 'Safe', 'Current Ev0 + L1', 'Safe + L1', 'Strong + L1'), timing_rows) if timing_rows else '<p>Timing skipped.</p>'}
{cards}
</html>''', encoding="utf-8")
