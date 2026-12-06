"""Small static index and numerical receipt for the Step 5 sheets."""

from html import escape

from ahd import CONFIDENCE, NOVOTE

DELIVERY = ("cur-clean-grain", "base", NOVOTE, CONFIDENCE, NOVOTE + "-frozen", CONFIDENCE + "-frozen")
VISUAL_NOTES = (
    "Confidence cuts raw shadow streaks by about 44%. After a fresh fit, the Sony streak score rises and Canon improves only slightly.",
    "At 305%, both alternatives leave the same dark pits and broad colour clouds. The blue S and ISO 200 lettering look close to base.",
    "Keep stock AHD. Neither alternative restores the red T or railing detail lost by the smooth base, and both worsen its skin-colour shift.",
)


def table(headers, rows):
    head = "".join(f"<th>{escape(str(v))}</th>" for v in headers)
    body = "".join("<tr>" + "".join(f"<td>{escape(str(v))}</td>" for v in row) + "</tr>" for row in rows)
    return f"<table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>"


def fmt(value, scale=1, digits=2):
    return "—" if value is None else f"{value * scale:.{digits}f}"


def write(output, data):
    crops = {name: rec for photo in data["photos"].values() for name, rec in photo["crops"].items()}
    shadow_rows, detail_rows, skin_rows, core_rows, timing_rows = [], [], [], [], []
    for name, crop in crops.items():
        for phase, key in (("Before denoise", "pre_denoise"), ("Delivered", "delivery")):
            if "pre_denoise" not in crop:
                continue
            for mode, m in crop[key].items():
                shadow_rows.append((name, phase, mode, fmt(m["elong"], 100, 1),
                                    fmt(m["elong_input_wavelength_px"]), fmt(m["wavelength_px"]),
                                    fmt(m["fine_luma"], 1000), fmt(m["fine_colour"], 1000),
                                    fmt(m["broad_colour"], 1000), fmt(m.get("signed_y_vs_current_pct")),
                                    fmt(m["display_dark_light_over_35_pct"][0])))
        if "detail_vs_base" in crop:
            for metric, anchor in (("detail_vs_base", "base"), ("detail_vs_current", "current")):
                if metric in crop:
                    detail_rows.append((name + " vs " + anchor, *(fmt(crop[metric][k], digits=3) for k in DELIVERY)))
        if "raw_detail_vs_stock" in crop:
            detail_rows.append((name + " (unfiltered AHD)", "—", "1.000",
                                *(fmt(crop["raw_detail_vs_stock"][k], digits=3) for k in (NOVOTE, CONFIDENCE)), "—", "—"))
        if "skin_vs_current_delta_e2000" in crop:
            for metric, label in (("skin_vs_current_delta_e2000", "current"), ("skin_vs_base_delta_e2000", "base")):
                skin_rows.append((name + " vs " + label, *(" / ".join(map(fmt, crop[metric][k])) for k in DELIVERY)))
    for name, photo in data["photos"].items():
        for key in ("0790-flames", "5293-lights"):
            if key not in photo:
                continue
            for anchor, scores in photo[key].items():
                core_rows.append((key + " " + anchor.replace("_", " "),
                                  *(f"{fmt(scores[k]['worst_core_pct'])}% / {scores[k]['n_dimmed_over_2_pct']}"
                                    for k in DELIVERY)))
        if "timing" in photo:
            t = photo["timing"]["added_seconds_by_mp"]
            timing_rows.extend((name, k, fmt(t[k]["18"]), fmt(t[k]["42"])) for k in (NOVOTE, CONFIDENCE))

    marks = data.get("canon_marks", {})
    mark_rows = [("38 Canon marks", *(f"{marks[k]['luma_over_2']} / {marks[k]['colour_over_2']}" for k in DELIVERY))] if marks else []
    sheets = "".join(f'<li><a href="{escape(s["file"])}">{escape(s["title"])}</a></li>' for s in data["sheets"])
    summary = ["All three signed AHD variants use the same Bayer readings, as-shot white balance and colour matrix.",
               "Base is current Clean Grain Evenness 0, Step 4’s coarse variance guide and Step 2’s fixed Level 1 colour cleanup.",
               "The two AHD sheet columns refit scene noise for each demosaic. The frozen comparisons use the stock AHD noise fit.",
               *VISUAL_NOTES]
    body = f"""<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Step 5 — Signed AHD direction vote</title>
<style>
body {{font: 16px system-ui; color:#eaecef; background:#202225; margin:2rem; line-height:1.55}}
a {{color:#b5d7ff}} table {{border-collapse:collapse; font-size:14px; text-align:right; margin-bottom:1rem}}
td,th {{border-bottom:1px solid #515762; padding:.25rem .55rem}} td:first-child,th:first-child {{text-align:left}}
.scroll {{overflow-x:auto}} li {{margin-block:.28rem}}
</style>
<h1>Step 5 — Signed AHD direction vote</h1>
{''.join(f'<div>{escape(s)}</div>' for s in summary)}
<h2>Review sheets</h2><p>Neutral ungraded SDR. All app columns use the same lift from the current crop;
DxO has a separate median-brightness match. 305% is nearest neighbour. The ISO 200 control shows real white lettering on a power supply.</p>
<ol>{sheets}</ol>
<h2>Shadow shape and noise</h2>
<p>Elong is the share of extreme scene-brightness pixels in 4–128 px elongated islands at σ&nbsp;3 px.
Its wavelength column is measured on that same high-pass. Grain px uses Step 1’s broader σ&nbsp;14 px high-pass.
Elong is scale-sensitive, so compare the crops as well, especially where wavelengths differ. Noise is in 0.001 scene-linear units.
The last column is the area more than 35 display levels darker than its Gaussian surround.</p>
<div class="scroll">{table(('Crop', 'Stage', 'Method', 'Elong %', 'Elong λ px', 'Grain px', 'Fine Y', 'Fine colour', 'Broad colour', 'Mean Y vs current %', 'Dark tail %'), shadow_rows)}</div>
<h2>Detail and skin</h2><p>Detail is 1 px gradient projection at registered DxO edges, reported against both current Clean Grain
and the matched smooth base (screen ≥0.94). The ISO 200 anchor is unfiltered stock AHD.
Skin values are blurred ΔE2000 mean / p95 (screen &lt;0.5 / &lt;1.0 against current).</p>
<div class="scroll">{table(('Detail', *DELIVERY), detail_rows)}{table(('Skin', *DELIVERY), skin_rows)}</div>
<h2>Fixed marks and bright cores</h2><p>Canon marks are counts above twice local brightness / colour grain at Astra’s fixed positions.
Cores report the worst brightness change and count dimmed by more than 2% at stock RAW-selected flame and booth lights.</p>
<div class="scroll">{table(('Marks', *DELIVERY), mark_rows)}{table(('Bright cores', *DELIVERY), core_rows)}</div>
<h2>CPU cost</h2><p>MacBook Neo, one CPU lane. Paired medians on 256-row cores with native halo, same compiler, excluding shared Bayer fitting,
decode and downstream denoise. A difference within 5% of stock is run-to-run noise. These are extrapolations, not app wait times.
Peak process RSS was {data['peak_rss_mib']:.0f} MiB.</p>
{table(('Photo', 'Mode', 'Added s at 18 MP', 'Added s at 42 MP'), timing_rows)}
<p><a href="metrics.json">Full measurements</a> include each per-photo refitted model, raw and delivered metrics,
per-crop fine/broad colour, and every Canon mark and core receipt. Offline CPU experiment only.</p></html>"""
    (output / "index.html").write_text(body, encoding="utf-8")
