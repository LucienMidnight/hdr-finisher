"""Static review index for local PNG sheets and measurements."""

from html import escape


def table(headers, rows):
    header = "".join(f"<th scope='col'>{escape(str(value))}</th>" for value in headers)
    body = "\n".join("<tr>" + "".join(f"<td>{escape(str(value))}</td>" for value in row) + "</tr>"
                     for row in rows)
    return f"<table><thead><tr>{header}</tr></thead><tbody>{body}</tbody></table>"


def write(directory, result, labels):
    photos = result["photos"]
    sony, canon = photos["DSC00786.ARW"]["crops"], photos["IMG_0790.CR2"]["crops"]
    blue, red = sony["786-blueS"]["blue_edge"], sony["786-redT"]["red_edge"]
    shadow = sony["786-darkbody"]["delivery"]
    cheek = photos["DSC05622.ARW"]["crops"]["5622-cheek"]
    rows = []
    for label in (*labels, "dxo-xd3"):
        b, s = blue[label], shadow[label]
        skin = "—" if label not in labels else (
            f"{canon['0790-face']['region_mean_vs_base_delta_e2000'][label]:.2f} / "
            f"{cheek['region_mean_vs_base_delta_e2000'][label]:.2f}")
        rows.append((label, f"{b['rim_blue_b_minus_r']:+.4f}", f"{b['rim_teal_g_minus_r']:+.4f}",
                     f"{b['rim_y_above_background_pct']:+.1f}%", f"{b['colour_width_20_80_px']:.2f}",
                     f"{red[label]['core_r_minus_g']:.3f}", f"{s['fine_luma'] * 1000:.3f}",
                     f"{s['signed_fraction'] * 100:.2f}%", skin))
    baseline, combined = blue["base"], blue["base+edges-all"]
    keep, clamp, zero = (blue["base+" + name] for name in ("edge-chroma-keep", "ahd-rb-clamp", "edge-zero-y"))
    metrics = table(("Recipe", "Blue halo B−R", "Teal fringe G−R", "Rim Y over background",
                     "Colour width (px)", "Red T* core R−G", "Shadow fine Y (×1000)",
                     "Negative shadow Y", "Skin ΔE vs base (Canon / Sony)"), rows)
    sheets = "\n".join(f"<li><a href='{escape(s['file'], quote=True)}'>{escape(s['title'])}</a></li>"
                       for s in result["sheets"])
    html = f"""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Step 7 · Colour edges</title>
<style>
body {{ font: 1rem/1.5 system-ui; margin: 2rem; max-width: 75rem; }}
table {{ border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }}
th, td {{ text-align: left; border-bottom: 1px solid; padding: .4rem .6rem; }}
.metrics {{ overflow-x: auto; }}
</style>
<h1>Step 7 · Colour edges</h1>
<p>Keeping more colour at the edge narrows the blue S transition from
{baseline['colour_width_20_80_px']:.2f} to {keep['colour_width_20_80_px']:.2f} px.
All three changes together reach {combined['colour_width_20_80_px']:.2f} px.
DxO measures {blue['dxo-xd3']['colour_width_20_80_px']:.2f} px and still shows a cleaner edge.
The clamp alone reaches {clamp['colour_width_20_80_px']:.2f} px. Removing coarse colour leakage
brightens the dark rim to {zero['rim_y_above_background_pct']:+.1f}% above its surroundings,
up from {baseline['rim_y_above_background_pct']:+.1f}%.</p>
<p>Base uses Grain Evenness 0 with the coarser variance guide and Level 1 colour cleanup.
The 305% sheets use nearest-neighbour zoom. Dark shadow pits and mottling remain visible.</p>
<p>All HDR Finisher crops use neutral SDR and a shared exposure lift per crop. DxO is
lifted separately. Its Sony cheek and booth crops use approximate local alignment.
No registered DxO reference is available for low-ISO text.</p>
<h2>Crop sheets</h2>
<ul>{sheets}</ul>
<h2>Measurements</h2>
<div class="metrics">{metrics}</div>
<p>Blue S measurements use the same fixed, DxO-defined mask and exposure lifts as Neon.
Rim luminance is the percentage above the surrounding background at the lower-right edge.
Red T* core uses the top 0.8% of DxO R−G pixels, reused for all recipes.
Compare HDR Finisher rows at their shared lift. DxO uses a separate lift and tone curve.
Skin ΔE compares the mean colour of the blurred patch. Pixel mean and p95 are
in the receipt alongside detail, bright cores, Canon marks and CPU timings.</p>
<p><a href="metrics.json">Full measurements</a> · peak process RSS {result['peak_rss_mib']:.0f} MiB</p>
</html>
"""
    (directory / "index.html").write_text(html, encoding="utf-8")
