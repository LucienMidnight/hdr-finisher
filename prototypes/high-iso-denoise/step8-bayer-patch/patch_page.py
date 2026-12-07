"""Static review page beside the local Step 8 PNGs and metrics receipt."""

from html import escape


def table(headers, rows):
    def tr(tag, vals):
        return "<tr>" + "".join(f"<{tag}>{escape(str(v))}</{tag}>" for v in vals) + "</tr>"
    return "<table><thead>" + tr("th", headers) + "</thead><tbody>" + "".join(
        tr("td", row) for row in rows) + "</tbody></table>"


def write(output, result):
    crops = []
    finalist = "bayer-best+wide-chroma+grain"
    flat_names = ("786-darkbody", "0790-shadow", "5293-booth")
    flat = [result["crops"][key]["scores"][finalist] for key in flat_names]
    broad = " / ".join(f"{s['csr']['40_160']:.2f}×" for s in flat)
    cdf = " / ".join(f"{s['dark']['area_pct'] + s['bright']['area_pct']:.2f}%" for s in flat)
    for key, row in result["crops"].items():
        scores = table(("Column", "CSR 8–40 / 20–64 / 40–160", "Dark / bright CDF area %", "CFS",
                        "DAI", "2 px Y / colour % of fine RMS", "Scene mean Δ%", "CPU s"), [
            (label, " / ".join(f"{x:.2f}×" for x in s["csr"].values()),
             f"{s['dark']['area_pct']:.2f} / {s['bright']['area_pct']:.2f}",
             f"{s['cfs']:.2f}", f"{s['dai']:.2f}",
             f"{s['nyquist_y']*100:.2f} / {s['nyquist_chroma']*100:.2f}",
             "—" if s["shadow_mean_pct_vs_best_grain"] is None
             else f"{s['shadow_mean_pct_vs_best_grain']:+.2f}",
             f"{row['time_s'][label]:.2f}" if label in row["time_s"] else "—")
            for label, s in row["scores"].items()])
        panels = "".join(f'<figure><figcaption>{escape(label)}</figcaption>'
                         f'<img loading="lazy" alt="{escape(key)} {escape(label)}" '
                         f'src="columns/{key}-305/{escape(label)}.png"></figure>'
                         for label in row["scores"])
        crops.append(f"""
<section>
<h2>{key}</h2>
<p><a href="{key}-100.png">Native 100% sheet</a> · <a href="{key}-305.png">305% sheet</a>
 · {row['tiles']} DxO-defined flat tiles · 3 px grain amount {row['grain']['amount']:.3f}</p>
<div class="strip">{panels}</div>
<div class="strip">{scores}</div>
</section>""")
    (output/"index.html").write_text(f"""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Step 8 · Bayer patches and wide colour</title>
<style>
body {{ color:#eee; background:#202225; font:16px/1.5 system-ui,sans-serif; padding:20px; }}
main {{ max-width:1540px; margin:auto; }} a {{ color:#a5ccff; }}
table {{ border-collapse:collapse; margin:12px 0; font-variant-numeric:tabular-nums; }}
th,td {{ padding:6px 10px; border:1px solid #585c63; text-align:right; white-space:nowrap; }}
th:first-child,td:first-child {{ text-align:left; }} .strip {{ display:flex; gap:12px; overflow:auto; }}
figure {{ margin:0; flex:none; }} figcaption {{ margin:5px 0; }} img {{ display:block; }}
</style>
<main><h1>Step 8 · Bayer patches and wide colour</h1>
<p>The test puts the noise floor first. Start with the Sony body and Canon shadow at 305%.
Scroll each strip to XD3 or open either labelled sheet. All app-derived columns share the Step 6
neutral SDR lift. DxO uses its own Step 6 lift and tone curve. Insets at 305% use nearest neighbour.</p>
<p>The first two columns repeat the offline best-grain stack before and after the frozen confidence AHD vote.
The Bayer columns replace that stack with a joint float patch filter before confidence AHD.
The selected base is <b>{escape(result["patch_winner"])}</b>. The two wide-colour columns add quarter- and eighth-grid
luminance-guided colour cleanup, then optionally 3 px neutral grain.</p>
<p>On Sony body / Canon shadow / Sony booth, the finished candidate measures {cdf}
combined dark and bright clump area, and {broad} XD3 in the broadest colour band.
Look for a residual orange cast on Canon, a softer blue S, and more black clipping in the lifted
Sony grain. These are still research crops, not an XD3 match.</p>
{''.join(crops)}
<p>CSR is a chroma-band ratio to XD3, and CDF counts connected luminance clumps separately by sign.
Blue S uses the locally affine-matched residual for those scores. Its raw broad tint and XD3
agreement remain in the receipt. CFS compares coarse and fine luminance. DAI over 1 is axis-biased.
The 2 px score measures exact phase-locked Bayer periodicity.</p>
<p>CPU crop times on {escape(result["machine"])}. Controls exclude common full-frame development/fits.
Patch rows include filtering and crop AHD. Timing is informational, not a shipping estimate.
<a href="metrics.json">Full metrics</a> · peak process RSS {result["peak_rss_mib"]:.0f} MiB.</p>
</main></html>
""", encoding="utf-8")
