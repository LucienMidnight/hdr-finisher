"""Labelled review index, built from the same numerical crop receipts."""

from stack import BEST_STEVE, COLUMNS, CURRENT, CURRENT_STEVE, DXO, GRAIN, STEVE_COLUMNS, step1
from review_page import table


def write_index(output, result):
    photos = result["photos"]
    crops = {k: v for p in photos.values() for k, v in p["crops"].items()}
    highlights = {k: v for p in photos.values() for k, v in p["highlights"].items()}
    sony, canon = crops["786-darkbody"], crops["0790-shadow"]
    shadows = sony, canon
    marks = result["canon_marks"]
    details = tuple(k for k in crops if k in step1.DETAIL)
    skins = tuple(k for k in crops if k in step1.SKIN)

    def shadow_colour(k, row):
        if k == DXO:
            return "—"
        return " / ".join(f"{100*row['scene'][k][p]/row['scene'][CURRENT][p]:.0f}%"
                          for p in ("fine_colour", "broad_colour"))

    def joined(values):
        return " / ".join(values)

    texture = table(("Column", "Sony colour RMS fine / broad", "Canon colour RMS fine / broad",
                     "Texture px Sony / Canon", "Dark dips % Sony / Canon", "Canon marks Y / colour",
                     "Canon mark contrast Y"), [
        (k, *(shadow_colour(k, r) for r in shadows), joined(f"{r['scene'][k]['wavelength_px']:.2f}" for r in shadows),
         joined(f"{r['display_dark_tails'][k]['below_minus_35_pct']:.2f}" for r in shadows),
         f"{marks[k]['luma_over_2']} / {marks[k]['colour_over_2']}",
         f"{marks[k]['median_abs_luma_steps']:.2f}") for k in COLUMNS])
    guards = table(("Column", "Signed shadow Y Sony / Canon", "1 px detail S / T / face / rail",
                    "Skin mean colour ΔE Canon / Sony", "Blurred skin mean/p95 Canon · Sony",
                    "Worst core Y flame / booth"), [
        (k, joined(f"{r['shadow_mean_pct_vs_current'][k]:+.2f}%" for r in shadows),
         joined(f"{crops[c]['detail_vs_ev0'][k]:.3f}" for c in details),
         joined(f"{crops[c]['skin_vs_current'][k]['region_mean_delta_e']:.2f}" for c in skins),
         " · ".join(f"{r['sigma3_mean_delta_e']:.2f}/{r['sigma3_p95_delta_e']:.2f}"
                    for c in skins for r in (crops[c]['skin_vs_current'][k],)),
         joined(f"{r['brightness'][k]['worst_core_pct']:+.2f}%" for r in highlights.values()))
        for k in COLUMNS if k != DXO])
    l2 = table(("Shadow crop", "Broad Y power", "Shadow mean Y", "Fine colour RMS", "Broad colour RMS"), [
        (k, *(f"{crops[k]['isolated_integrated_l2'][m]:+.2f}%" for m in
              ("broad_y_power_pct", "signed_mean_y_pct", "fine_colour_rms_pct", "broad_colour_rms_pct")))
        for k in ("786-darkbody", "0790-shadow")])
    timing_data = [p["timing"] for p in photos.values() if "timing" in p]

    def cost(key, size):
        if not timing_data:
            return "Not timed in this run"
        lo, hi = sorted(t[f"seconds_at_{size}mp"][key] for t in timing_data)
        return f"{lo:.3f} to {hi:.3f} s"

    timing = table(("Piece (MacBook Neo, one CPU lane)", "18 MP", "42 MP", "What the number means"), [
        ("Variance-guide replacement", *(cost("guide_delta", n) for n in (18, 42)),
         "Paired delta; old guide is redundantly evaluated in this prototype. See repeatability below."),
        ("L2 gain arithmetic", *(cost("l2_kernel", n) for n in (18, 42)),
         "Timed inside the wavelet; shares its existing lift."),
        ("Fixed Level 1 colour", "3.60–3.84 s", "8.40–8.95 s",
         "Step 2 isolated cleanup on padded 1280 px native cores, not wall-clock app time."),
        ("Optional coarse chroma (current prototype)", *(cost("safe_prototype_delta", n) for n in (18, 42)),
         "Padded 512 px cores, no Level 1 halo. Includes duplicated guided lifts, extra gain work and padding."),
        ("Optional coarse chroma (shared-lift estimate)", *(cost("safe_if_duplicate_lift_removed", n) for n in (18, 42)),
         "Subtracts the timed duplicate lifts. Indicative only; a fused path with exact zero-Y has not been benchmarked."),
        ("Optional 3 px grain", *(cost("grain", n) for n in (18, 42)),
         "Isolated hash, two separable filters, variance map and RGB write.")])
    files = {(p["crop"], p["zoom"]): p for p in result["sheets"]}

    def links(crop):
        return " · ".join(f'<a href="{files[crop, zoom]["file"]}">{zoom}%'
                          f'{" Fit-like" if zoom == 25 else ""}</a>'
                          for zoom in (100, 305, 25) if (crop, zoom) in files)

    def panels(crop, zoom, keys):
        return '<div class="strip">' + "".join(
            f'<figure><figcaption>{k}</figcaption><img alt="{crop} {k} at {zoom}%" '
            f'src="columns/{crop}-{zoom}/{k}.png"></figure>' for k in keys) + '</div>'

    all_links = "".join(f"<li><b>{crop}</b> · {links(crop)}</li>" for crop in crops)
    s = crops["786-blueS"]["steve"]
    steve_edge = s["detail_vs_steve_current"][BEST_STEVE]
    steve_colour = [100*(1-s["scene"][BEST_STEVE][m]/s["scene"][CURRENT_STEVE][m])
                    for m in ("fine_colour", "broad_colour")]
    poor_skins = any(crops[c]["skin_vs_current"][GRAIN]["sigma3_p95_delta_e"] >= 1.
                     or crops[c]["skin_vs_current"][GRAIN]["sigma3_mean_delta_e"] >= .5 for c in skins)
    inside = sum(t["guide_inside_5pct"] for t in timing_data)
    guide_repeat = (f"{inside} of {len(timing_data)} guide comparisons were inside 5% of the stock render."
                    if timing_data else "No new timings in this run.")
    if timing_data and inside == len(timing_data):
        guide_repeat += " No reliable added cost is established for the guide replacement."
    (output / "index.html").write_text(f"""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Step 6 · Best-stack review</title>
<style>
body {{ color:#eee; background:#202225; font:16px system-ui,sans-serif; padding:20px; }}
main {{ max-width:1540px; margin:auto; }} a {{ color:#a5ccff; }}
table {{ border-collapse:collapse; margin:12px 0; }} th,td {{ padding:6px 9px; border:1px solid #585c63; text-align:right; }}
th:first-child,td:first-child {{ text-align:left; }} .strip,.scroll {{ overflow:auto; }}
.strip {{ display:flex; gap:12px; }} figure {{ margin:0; flex:none; }} figcaption {{ margin:5px 0; }}
img {{ display:block; }} li {{ margin:5px 0; }}
</style>
<main><h1>Step 6 · Combined Clean Grain review</h1>
<ul>
<li><b>cur-clean-grain</b> is today’s default. <b>cur-clean-grain-ev0</b> turns off Evenness and leaves everything else alone.</li>
<li><b>best-smooth</b> is the new base. It calms coloured mottling and some of the broad brightness patches.</li>
<li><b>best-grain</b> adds a fine, neutral texture. It looks closer to XD3 at full size but leaves the black dashes.</li>
<li>The two <b>+chroma</b> columns calm broad colour patches further. They also weaken the colour edges of the blue S and red T.</li>
<li><b>dxo-xd3</b> is the external benchmark. Its fine texture is cleaner and its blue S edge is crisper, with less coloured fringe.</li>
<li>I’d keep today’s default for now. <b>best-grain</b> is my first pick for another trial without the extra colour pass.{" It still misses the portrait colour check." if poor_skins else ""}</li>
<li>The separate blue S pair keeps your screenshot settings on both sides. The new column adds the smooth fixes and fine grain.</li>
</ul>
<h2>Shadow texture and colour</h2><div class="scroll">{texture}</div>
<p>Colour RMS is relative to current default (100%). XD3 is independently exposure-matched, so its raw scene amplitudes are not compared there.
Texture wavelength includes the remaining patches. Dark dips are over 35 display codes below the local surround. Different black levels and tone curves make XD3’s dark dips a display comparison, not the same defect count.
Canon marks are counts above twice local grain, out of 38, with median absolute brightness contrast in display-code equivalents.
The mark count can fall when nearby grain rises, so a lower count alone is not removal.</p>
<h2>Brightness, detail and colour checks</h2><div class="scroll">{guards}</div>
<p>The shadow mean should stay within ±5% of current, and no sampled core should dim beyond 2% of current. Detail is 1 px luminance projected onto the strongest matching XD3 edges,
normalised to stock Evenness 0 (screen ≥0.94). Current Evenness 100 can score higher where coarse grain aligns with those edges, so this does not prove equal visible detail.
Skin colour is ΔE2000 between average Lab in fixed skin-only patches. The separate whole-crop blurred mean/p95 check is &lt;0.5/&lt;1.0 against current.</p>
<h2>CPU cost per piece</h2><div class="scroll">{timing}</div>
<p>{guide_repeat} These are serial crop estimates, not app latency. They exclude RAW develop, fitting, and I/O.
Previously measured Safe plus Level 1 overhead (56–58 s at 18 MP and 131–134 s at 42 MP) includes repeated padded work and is not a cost estimate for production.</p>
<h2>What moving L2 into the wavelet changes</h2><div class="scroll">{l2}</div>
<p>L2 only touches the half-resolution brightness coefficients. The integrated version changes the input to the later colour estimators, so their output can change.
The table compares the integrated version to the same corrected smooth stack with L2 disabled. It is not a comparison to stock.</p>
<h2>Blue S · 305%</h2>{panels('786-blueS', 305, COLUMNS)}
<h2>Sony dark body · 305%</h2>{panels('786-darkbody', 305, COLUMNS)}
<h2>Blue S · Steve’s settings</h2>
<p>Amount 33, Luminance 66, Color Noise 100, Evenness 64, Splotch Large. Same stock Evenness fit and same SDR lift on both sides.
Fine and broad colour RMS are down {steve_colour[0]:.0f}% and {steve_colour[1]:.0f}%. The 1 px luminance projection is {steve_edge:.3f} of current on XD3-supported edges, but the blue fringe remains. {links('786-blueS-steve')}</p>
{panels('786-blueS-steve', 305, STEVE_COLUMNS)}
<h2>All sheets</h2><ul>{all_links}</ul>
<p>Neutral SDR, without the saved grade. All app columns share a crop exposure, listed in the headers. XD3 is separately lifted to the same median brightness.
305% insets use nearest-neighbour magnification. 25% is a scene-linear downsample of the crop, not the app’s full-photo Fit preview.</p>
<p>Peak review RSS {result['peak_rss_mib']:.0f} MiB. <a href="metrics.json">Full crop measurements</a></p>
</main></html>
""", encoding="utf-8")
