"""Small review index, reusing Step 1's escaped HTML table formatter."""

from html import escape

from report import drop, table


def write(output, results, primary, fixed_bases, strong_labels):
    current, approved, fix = primary[:3]
    bases = {approved: current, fix: current, **{label: base for base, label in fixed_bases.items()}}
    bases.update(dict.fromkeys(strong_labels, current))
    crops = {key: rec for photo in results["photos"].values() for key, rec in photo["crops"].items()}
    body, face, cheek = (crops[key] for key in ("786-darkbody", "0790-face", "5622-cheek"))
    legacy_sony, legacy_face = body["ablation_legacy"], face["ablation_legacy"]
    fine = "fine_colour"
    change = lambda rec, label: drop(rec["delivery"][current], rec["delivery"][label], fine)
    edge_share = lambda rec: f"{rec['gates']['edge']['over_half']:.0%}"
    fmt_de = lambda de: " / ".join(f"{v:.2f}" for v in de)
    summary = [
        (f"Level 1 on the Sony body changes fine colour {change(body, approved)} as approved, "
         f"and {change(body, fix)} with the fix. In the screenshot-strength control, the share "
         f"of the crop gated as an edge fell from {edge_share(legacy_sony['approved'])} "
         f"to {edge_share(legacy_sony['fixed'])}."),
        (f"On the Canon face at screenshot strength, approved Level 1 changes fine colour "
         f"{drop(legacy_face['before'], legacy_face['approved'], fine)}. Changing only the brightness "
         f"multiplier makes that {drop(legacy_face['before'], legacy_face['smoothed-dd-only'], fine)}. "
         f"At default settings the full fix leaves fine colour {change(face, fix)} versus no extra pass."),
        (f"On the Sony portrait, fixed vs approved Level 1 measures "
         f"{fmt_de(cheek['skin_vs_approved_delta_e2000'][fix])} ΔE2000 (mean / p95). "
         "Check the cheeks and eyelashes in the native crop."),
        "By eye, the lifted Sony body is less mottled but still has dark pits. The Sony lashes look unchanged from approved Level 1. Level 2 and 3 make only small additional changes on these two crops.",
        "The extra pass leaves signed brightness alone. The mild Wiener combination cleans shadows more, but it inherits the mild base's weaker red T and railing detail. Neither base plus cleanup clears all the research screens.",
    ]
    rows, skin, gates = [], [], []
    for name, rec in crops.items():
        current_data = rec["delivery"]
        for label, base in bases.items():
            if label not in current_data:
                continue
            a, b = current_data[base], current_data[label]
            detail = rec.get("detail_delivery", {}).get(label)
            signed = rec.get("signed_y_change_pct", {}).get(label)
            rows.append((name, label, drop(a, b, fine), drop(a, b, "broad_colour"),
                         f"{b['wavelength_px']:.2f}", "—" if detail is None else f"{detail:.3f}",
                         "—" if signed is None else f"{signed:+.2f}%"))
        if "skin_delta_e2000" in rec:
            for label in (*primary, *strong_labels):
                if label in current_data:
                    skin.append((name, label, fmt_de(rec["skin_delta_e2000"][label]),
                                 fmt_de(rec["skin_vs_approved_delta_e2000"][label])))
        for mode, title in (("ablation_default", "default"), ("ablation_legacy", "screenshot strength")):
            if mode not in rec:
                continue
            data = rec[mode]
            for label in ("approved", "gate-only", "smoothed-dd-only", "fixed"):
                stage = data[label]
                gates.append((name, title, label, edge_share(stage),
                              f"{stage['gates']['maintain']['p90']:.2f}", drop(data["before"], stage, fine),
                              drop(data["before"], stage, "broad_colour")))
    marks = [(name, row["luma_over_2"], row["colour_over_2"]) for name, row in results["canon_marks"].items()]
    timing, cores = [], []
    for photo, record in results["photos"].items():
        if "timing" in record:
            ts = record["timing"]
            for label in ("approved", "fixed"):
                timing.append((photo, label, f"{ts[label]['18mp_seconds']:.2f}", f"{ts[label]['42mp_seconds']:.2f}"))
        for key in ("0790-flames", "5293-lights"):
            if key not in record:
                continue
            for label in primary:
                entry = record[key][label]
                cores.append((key, label, f"{entry['worst_core_pct']:+.2f}%",
                              f"{entry['n_dimmed_over_2_pct']} / {entry['n_cores']}"))
    links = "\n".join(f"<li><a href='{escape(s['file'])}'>{escape(s['title'])}</a></li>" for s in results["sheets"])
    (output / "index.html").write_text(f"""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Step 2 · Colour Cleanup</title>
<style>
body {{font: 16px/1.5 system-ui,sans-serif; max-width: 76rem; margin: 2rem auto; padding: 0 1rem;
       background:#191a1d; color:#ebedf0}}
a {{color:#9eceff}} table {{border-collapse: collapse; margin-bottom:1rem}}
td,th {{text-align:left; padding:.25rem .5rem; border-bottom:1px solid #41444a}}
details {{margin-bottom:.75rem}}
</style>
<h1>Step 2 · Colour Cleanup</h1>
{''.join('<p>' + escape(line) + '</p>' for line in summary)}
<p>Neutral SDR, lens correction off, matched crop exposure. DxO is median-matched separately
and keeps its own tone curve. The Sony portrait and booth references are approximate alignments.
Open sheets at actual size. The 305% inset uses nearest-neighbour enlargement.
<a href="metrics.json">Full readings</a> include a breakdown of the 38 Canon marks.</p>
<h2>Review sheets</h2>
<ol>{links}</ol>
<h2>Colour and brightness</h2>
<p>Fine and broad colour are changes versus the corresponding pre-cleanup column.
Detail is the 1 px brightness projection onto XD3 edges, normalized to current Evenness 0;
the limit is 0.94. The signed shadow screen is ±5% versus current default.
Grain wavelength includes real texture in non-flat crops; the shadow target is about 3–4 px.</p>
{table(("Crop", "Fixed L1", "Fine colour", "Broad colour", "Grain px", "Detail", "Signed Y"),
        [row for row in rows if row[1] == fix])}
<details><summary>All bases and levels</summary>
{table(("Crop", "Cleanup", "Fine colour", "Broad colour", "Grain px", "Detail", "Signed Y"), rows)}
</details>
<details open><summary>Skin colour and lash check</summary>
<p>Mean / p95 ΔE2000 after a 3 px blur. The target is below 0.5 / 1.0. A barely changed
fixed-vs-approved portrait can still differ from current before either pass.</p>
{table(("Crop", "Column", "vs current", "vs approved L1"), skin)}
</details>
<details><summary>Gate and multiplier isolation</summary>
<p>Edge area is the share of the crop with edge strength above 0.5; holdback p90 is from
the native maintenance gate. Screenshot-strength rows use Step 1's neutral, lens-off
replay, not the screenshot's saved grade.</p>
{table(("Crop", "Settings", "Pass", "Edge area", "Holdback p90", "Fine colour", "Broad colour"), gates)}
</details>
<details><summary>Canon marks and bright point cores</summary>
<p>Marks count scores above twice the local grain. Bright point changes compare with current default.
The fixed pass itself preserves its own input luminance, including point cores.</p>
{table(("Column", "Brightness marks", "Colour marks"), marks)}
{table(("Crop", "Column", "Worst core", "Dimmed >2%"), cores)}
</details>
<details><summary>CPU time and memory</summary>
<p>MacBook Neo, one CPU lane. Median of six interleaved measurements on a 1280 px core with 248 px
halo. Scaled by core pixels to 18 and 42 MP. Includes cleanup only, not RAW development,
Clean Grain, disk output or display. Whole review peak RSS {results['peak_rss_mib']:.0f} MiB.</p>
{table(("Sample", "Level 1", "18 MP (s)", "42 MP (s)"), timing) if timing else '<p>Timing was skipped.</p>'}
</details>
</html>
""", encoding="utf-8")
