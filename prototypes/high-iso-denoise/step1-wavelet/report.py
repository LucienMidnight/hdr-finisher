"""Build the review index from the captured data."""

from html import escape
from pathlib import Path
from statistics import median


def table(head, rows):
    titles = "".join(f"<th scope='col'>{escape(str(v))}</th>" for v in head)
    body = "\n".join("<tr>" + "".join(f"<td>{escape(str(v))}</td>" for v in row) + "</tr>" for row in rows)
    return f"<table><thead><tr>{titles}</tr></thead><tbody>{body}</tbody></table>"


def percent(ratio):
    return f"{100 * (ratio - 1):+.1f}%"


def drop(current, candidate, key):
    return percent(candidate[key] / current[key])


def write(output, results):
    photos = results["photos"]
    sony, canon = (photos[key] for key in ("DSC00786.ARW", "IMG_0790.CR2"))
    crops = {name: crop for photo in photos.values() for name, crop in photo["crops"].items()}
    marks = results["canon_marks"]
    current = "cur-clean-grain"
    ev0 = "cur-clean-grain-ev0"
    fix = "gem-wavelet-fix"
    ev100 = "gem-wavelet-fix-ev100"
    variants = list(crops["786-blueS"]["delivery"])
    shadows = ("786-darkbody", "0790-shadow")
    detail = {name: rec["detail_delivery"][fix] for name, rec in crops.items() if "detail_delivery" in rec}
    worst_detail = min(detail, key=detail.get)
    shadow_drops = [100 * (1 - crops[key]["wavelet"][fix]["fine_colour"] /
                          crops[key]["wavelet"][ev0]["fine_colour"]) for key in shadows]
    normalised = "gem-fitgrain-norm"
    summary = [
        f"The combined filter makes the blue S and deep shadows less mottled. Before colour cleanup, fine shadow colour variation fell {shadow_drops[0]:.0f}% on the Sony body and {shadow_drops[1]:.0f}% on the Canon background.",
        f"The railing looks softer and its outline is visible in the 5× difference. The weakest 1 px detail result was {detail[worst_detail]:.1%} on {worst_detail}, below the 94% screen. The combined filter also exceeded both skin-colour limits.",
        f"On the Canon marks, the combined smooth version left {marks[fix]['luma_over_2']} brightness and {marks[fix]['colour_over_2']} colour marks above twice local grain. Current smooth left {marks[ev0]['luma_over_2']} and {marks[ev0]['colour_over_2']}.",
        f"The fitted Evenness change on its own moved the Canon shadow's median grain wavelength from {crops['0790-shadow']['delivery'][current]['wavelength_px']:.2f} px to {crops['0790-shadow']['delivery'][normalised]['wavelength_px']:.2f} px. The combined smooth result measured {crops['0790-shadow']['delivery'][fix]['wavelength_px']:.2f} px.",
        "Coarse measurement alone removed much of the shadow blotching and softened the railing. Gemini’s fixed-decay recipe came close on shadow colour and fell short of its reported red T and railing detail.",
    ]

    screens = []
    for key, rec in crops.items():
        wave, final = rec["wavelet"], rec["delivery"]
        signed = rec.get("signed_y_change_pct", {}).get(fix)
        skin = rec.get("skin_delta_e2000", {}).get(fix)
        screens.append([key, drop(wave[ev0], wave[fix], "fine_colour"),
                        drop(wave[ev0], wave[fix], "broad_colour"),
                        drop(final[ev0], final[fix], "fine_colour"), drop(final[ev0], final[fix], "broad_colour"),
                        f"{final[ev0]['wavelength_px']:.2f} → {final[fix]['wavelength_px']:.2f}",
                        f"{rec['detail_delivery'][fix]:.3f}" if "detail_delivery" in rec else "—",
                        f"{signed:+.2f}%" if signed is not None else "—",
                        f"{skin[0]:.3f} / {skin[1]:.3f}" if skin else "—"])

    ablations = []
    for key in variants:
        if key == ev0:
            continue
        row = [key]
        for crop in shadows:
            data = crops[crop]["delivery"]
            row.extend((drop(data[ev0], data[key], "fine_colour"),
                        drop(data[ev0], data[key], "broad_colour"),
                        f"{data[key]['wavelength_px']:.2f}"))
        ablations.append(row)

    marks_keys = [current, ev0, normalised, fix, ev100, "legacy-current64", "legacy-current0",
                  "legacy-measured-wave", "legacy-measured", "legacy-fixed-wave", "legacy-fixed"]
    mark_rows = [[key, marks[key]["luma_over_2"], marks[key]["colour_over_2"],
                  f"{marks[key]['median_abs_luma_steps']:.2f}", f"{marks[key]['median_abs_colour_steps']:.2f}"]
                 for key in marks_keys]
    fit_rows = []
    coarse_rows = []
    fmt = lambda values: " / ".join(f"{x:.3f}" for x in values)
    for name, photo in (("DSC00786.ARW", sony), ("IMG_0790.CR2", canon)):
        fit_rows.append([name, str(photo["flat_blocks"]), *(fmt(v[1] for v in photo[key]) for key in
                         ("fit_current", "fit_normalised", "fit_combined", "fit_legacy_settings", "fit_legacy_normalised"))])
        for i, axis in enumerate(("O0", "C1", "C2", "Y")):
            old_rows = photo["sigmas_extrapolated_y_basis_split"] if i == 3 else photo["sigmas_extrapolated_stock_split"]
            coarse_rows.append([name, axis, fmt(old_rows[i % 3]), fmt(photo["sigmas_measured_split"][i])])

    legacy_rows = []
    for name in shadows:
        legacy = crops[name]["legacy"]
        for key in ("legacy-current0-wave", "legacy-current64", "legacy-measured-wave", "legacy-fixed-wave", "legacy-fixed"):
            m = legacy[key]
            legacy_rows.append([name, key, f"{1000*m['fine_colour']:.3f}", f"{1000*m['broad_colour']:.3f}",
                                f"{1000*m['fine_luma']:.3f}"])

    reported = []
    gemini = {
        "786-darkbody": (.308, .224, 1.280),
        "0790-shadow": (.164, .132, .883),
    }
    for name, expected in gemini.items():
        m = crops[name]["legacy"]["legacy-fixed-wave"]
        actual = [1000 * m[k] for k in ("fine_colour", "broad_colour", "fine_luma")]
        reported.append([name, fmt(expected), fmt(actual)])
    for key, label, expected in (("legacy-current0", "Canon marks, current smooth", (24, 25)),
                                 ("legacy-fixed-wave", "Canon marks, fixed wavelet", (14, 21)),
                                 ("legacy-fixed", "Canon marks, fixed with cleanup", (17, 18))):
        row = marks[key]
        reported.append([label, " / ".join(map(str, expected)),
                         f"{row['luma_over_2']} / {row['colour_over_2']}"])
    gemini_detail = {"786-blueS": .960, "786-redT": .941, "0790-face": .984, "0790-railing": .967}
    reproduced_detail = [[name, f"{expected:.3f}",
                          f"{crops[name]['legacy_detail']['legacy-fixed-wave']:.3f}"]
                         for name, expected in gemini_detail.items()]
    timing_rows = []
    setup_rows = []
    for name, photo in photos.items():
        timed = photo.get("timing")
        setup = photo["setup_seconds"]
        setup_rows.append([name, "MacBook Neo", *(f"{setup[k]:.2f}" for k in
                            ("model", "y_model_refit", "direct_coarse", "fit", "fit_normalised", "fit_combined"))])
        if timed:
            for stage in ("wavelet", "delivery"):
                a, b = (median(timed[k][stage]) / timed[k]["core_pixels"] for k in (ev0, fix))
                timing_rows.append([name, "MacBook Neo", stage, percent(b/a), f"{(b-a)*18e6:+.2f} s", f"{(b-a)*42e6:+.2f} s"])
    highlights = []
    for photo in photos.values():
        for name in ("0790-flames", "5293-lights"):
            if name in photo:
                for key in (current, ev0, fix, ev100):
                    r = photo[name][key]
                    highlights.append([name, key, f"{r['max_y']:.4f}", r["y_over_one"],
                                       f"{r['worst_core_pct']:+.2f}%", f"{r['n_dimmed_over_2_pct']}/{r['n_cores']}"])

    a = lambda href, label: f'<a href="{escape(href, quote=True)}">{escape(label)}</a>'
    gallery = "\n".join(f'<li>{a(s["file"], s["title"] + " · " + Path(s["file"]).stem)}</li>'
                        for s in results["sheets"])
    paragraphs = "\n".join(f"<p>{escape(line)}</p>" for line in summary)
    detail_rows = [[name, *(f"{rec['detail_delivery'][k]:.3f}" for k in variants)]
                   for name, rec in crops.items() if "detail_delivery" in rec]
    legacy_detail_rows = [[name, *(f"{rec['legacy_detail'][k]:.3f}" for k in
                           ("legacy-current0-wave", "legacy-measured-wave", "legacy-fixed-wave", "legacy-fixed"))]
                          for name, rec in crops.items() if "legacy_detail" in rec]

    html = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Clean Grain wavelet review</title>
<style>
body {{ color-scheme:dark; background:#17191b; color:#f0f0f1; font:16px/1.55 system-ui,sans-serif; max-width:78rem; margin:2rem auto; padding:0 1.25rem; }}
a {{ color:#a9d9ff; }} h1,h2,h3 {{ line-height:1.15; }} h2 {{ margin-top:2.25rem; }}
table {{ border-collapse:collapse; text-align:left; font-variant-numeric:tabular-nums; width:100%; }}
th,td {{ border-bottom:1px solid #555; padding:.42rem .55rem; vertical-align:top; }}
.scroll {{ overflow:auto; }} li {{ margin:.18rem 0; }}
</style></head><body>
<h1>Clean Grain wavelet review</h1>
{paragraphs}
<p>Neutral SDR, lens correction off. Each crop uses one exposure for all Clean Grain columns. DxO gets its own median-matched exposure and keeps its own tone curve. The portrait and booth references are corresponding surfaces with approximate alignment. Grain wavelength in detailed crops includes scene texture. The shadow grain target is about 3–4 px.</p>
<h2>Review sheets</h2>
<p>Open the PNGs at actual size for the labelled 100% crops and the nearest-neighbour 305% inset on the blue S. Difference panels show current smooth minus candidate in display RGB, multiplied by five around neutral grey. Individual panels are saved under <code>columns/</code> with their labels as filenames.</p>
<ol>{gallery}</ol>
<h2>Combined smooth version</h2>
<p>Colour and grain columns compare to current smooth. Signed Y and skin colour compare to current default. Screens are 0.94 detail, ±5% signed Y, and ΔE2000 below 0.5 mean / 1.0 p95 after a 3 px blur across the marked area.</p>
<div class="scroll">{table(("Crop", "Wave fine colour", "Wave broad colour", "Final fine colour", "Final broad colour", "Final grain px", "1 px detail", "Signed Y", "Skin ΔE mean / p95"), screens)}</div>
<details><summary>Single-ingredient detail and legacy detail reproduction</summary>
<h3>Shadow comparisons with colour cleanup</h3>
<p>Colour changes are relative to current smooth. Grain is median wavelength in pixels.</p>
<div class="scroll">{table(("Variant", "Sony fine", "Sony broad", "Sony grain", "Canon fine", "Canon broad", "Canon grain"), ablations)}</div>
<h3>XD3-anchored detail with colour cleanup</h3>
<div class="scroll">{table(("Crop", *variants), detail_rows)}</div>
<h3>Screenshot control values</h3>
<p>All values use the same current smooth delivery denominator. This legacy probe uses Amount 33, Luminance 66, Color Noise 100 and Large Splotches for both cameras.</p>
{table(("Crop", "Current wavelet", "Measured coarse wavelet", "Fixed-decay wavelet", "Fixed-decay delivery"), legacy_detail_rows)}
</details>
<h2>Canon marks and bright points</h2>
<p>Astra's fixed 38 pixel locations, +3.22 EV and the same ring measurement. The centre contrast is reported in display steps and prominence in units of local grain.</p>
{table(("Variant", "Luma > 2", "Colour > 2", "Median |luma|", "Median |colour|"), mark_rows)}
<p>Bright core loss is measured on the same source-defined points relative to current default delivery. Counts above 1 use signed scene-linear luminance before SDR display.</p>
{table(("Crop", "Variant", "Max Y", "Pixels Y > 1", "Worst core change", "Cores dimmed > 2%"), highlights)}
<h2>Gemini reproduction</h2>
<p>The screenshot settings run uses fixed decay for the direct comparison. The first two rows give wavelet-only fine colour, broad colour and fine brightness RMS in thousandths. The Canon rows give brightness and colour counts above twice local grain.</p>
{table(("Check", "Gemini", "Reproduced"), reported)}
{table(("1 px detail", "Gemini", "Reproduced"), reproduced_detail)}
<h2>Calibration and CPU cost</h2>
<p>Fit values are the L1 / L2 offsets. Full model terms, slopes and per-crop metrics are in {a("metrics.json", "metrics.json")}.</p>
{table(("RAW", "Flat blocks", "Current", "Normalised", "Combined", "Legacy current", "Legacy normalised"), fit_rows)}
<details><summary>Coarse sigmas and legacy wavelet-only results</summary>
<p>All sigmas are split-lattice units, relative to model standard deviation. Sigma triples are L2 / L3 / L4.</p>
{table(("RAW", "Axis", "Extrapolated", "Measured"), coarse_rows)}
<p>The fixed-decay run uses 0.52 for Y and 0.56 for chroma from calibrated L1. RMS here is in thousandths of scene-linear amplitude.</p>
{table(("Crop", "Variant", "Fine colour RMS", "Broad colour RMS", "Fine Y RMS"), legacy_rows)}
</details>
<p>One serial CPU lane, four alternating timed crop sets after warm-up, including tile padding. Added time scales with core pixels. The candidate uses a 112 px wavelet halo to cover its wider windows. Current uses 76 px. The timing excludes RAW decoding, full-frame output writes, export and parallel scheduling. The process peaked at {results['peak_rss_mib']:.0f} MiB RSS, including RAW development.</p>
{table(("RAW", "Machine", "Path", "Change", "Added at 18 MP", "Added at 42 MP"), timing_rows)}
{table(("RAW", "Machine", "Stock model s", "Y refit s", "Coarse s", "Stock fit s", "Normalised fit s", "Combined fit s"), setup_rows)}
</body></html>"""
    (output / "index.html").write_text(html, encoding="utf-8")
