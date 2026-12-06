"""Generate a self-contained review index from the local measurements."""

import argparse
from html import escape
import json
from pathlib import Path
from statistics import median

from pits import BOTH, GUIDE, PIT, WWM, step1

CURRENT, EV0, MILD = step1.CURRENT, step1.EV0, step1.MILD
APPLIED = (GUIDE, PIT, BOTH, WWM + GUIDE, WWM + PIT, WWM + BOTH)
ALL = (CURRENT, EV0, MILD, *APPLIED)
DXO = "dxo-xd3"
SHADOWS = ("786-darkbody", "0790-shadow")
VISUAL_NOTES = [
    "At 305%, some isolated black specks soften, but longer dashes and coloured clouds still show. The stock-window variants leave the lashes and railing gaps visually intact. The mild window looks smoother, but softens the red T and loses some railing contrast.",
    "The wider guide is the better next experiment. The extra damper buys a smaller improvement at higher cost and shifts the remaining grain toward larger sizes, still far from XD3.",
]


def table(head, rows):
    return "<div style='overflow:auto'>" + step1.report.table(head, rows) + "</div>"


def f(value, decimals=2):
    return f"{value:.{decimals}f}"


def pair(values, decimals=2):
    return " / ".join(f(v, decimals) for v in values)


def write(output, data):
    crops = {k: v for photo in data["photos"].values() for k, v in photo["crops"].items()}
    marks = data["canon_marks"]
    shadows = [crops[k] for k in SHADOWS]
    sony, canon = shadows
    guide_probe = sony["variance_probe"]
    model = data["photos"]["DSC00786.ARW"]["model"]
    example_y = .0043
    example_ratio = 1 + (model["a"] * example_y + model["c"] * example_y**2) / model["b"]
    summary = [
        f"On the Sony dark body, the stock guide gives bright raw excursions {guide_probe['stock']['ratio']:.2f}× the noise variance of dark excursions. Using the wider guide reduces the ratio to {guide_probe['coarse']['ratio']:.2f}×.",
        f"On the same crop, current smooth → guide alone → both gives a dark/bright linear tail ratio of {f(sony['delivery'][EV0]['dark_over_light'])} → {f(sony['delivery'][GUIDE]['dark_over_light'])} → {f(sony['delivery'][BOTH]['dark_over_light'])}. At the fixed SDR lift, the share of dark departures over 35 display steps is {f(sony['display_dark_light_over_35_pct'][EV0][0])}% → {f(sony['display_dark_light_over_35_pct'][GUIDE][0])}% → {f(sony['display_dark_light_over_35_pct'][BOTH][0])}%.",
        f"On the 38 Canon marks, current smooth → both leaves {marks[EV0]['luma_over_2']} → {marks[BOTH]['luma_over_2']} brightness marks and {marks[EV0]['colour_over_2']} → {marks[BOTH]['colour_over_2']} colour marks above twice local grain. The combined pass shifts Sony / Canon signed shadow mean by {sony['signed_y_change_pct'][BOTH]:+.2f}% / {canon['signed_y_change_pct'][BOTH]:+.2f}% against current default.",
        *VISUAL_NOTES,
    ]
    paragraphs = "\n".join(f"<p>{escape(s)}</p>" for s in summary)
    overview = []
    for key in (EV0, GUIDE, PIT, BOTH, MILD, WWM+BOTH):
        m = marks[key]
        overview.append([key, f"{sony['display_dark_light_over_35_pct'][key][0]:.2f}%",
                         f"{canon['display_dark_light_over_35_pct'][key][0]:.2f}%",
                         f"{m['luma_over_2']} / {m['colour_over_2']}"])
    overview_table = table(("Variant", "Sony severe dark dips", "Canon severe dark dips",
                            "Canon marks, luma / colour"), overview)
    gallery = "\n".join(f'<li><a href="{escape(s["file"], quote=True)}">{escape(s["title"])}</a></li>'
                        for s in data["sheets"])

    skew_rows, probe_rows = [], []
    for name, crop in zip(SHADOWS, shadows, strict=True):
        for key in ("ahd-cleaned", *ALL, DXO):
            w = crop["wavelet"].get(key)
            d = crop["delivery"].get(key)
            shift = crop["signed_y_change_pct"].get(key)
            coverage = crop["pit_coverage_pct"].get(key)
            relative_raw = (100 * (d["mean_y"] / crop["wavelet"]["ahd-cleaned"]["mean_y"] - 1)
                            if d and key != DXO else None)
            skew_rows.append([name, key,
                              f(w["dark_over_light"]) if w else "—",
                              f(d["dark_over_light"]) if d else "—",
                              pair(crop["display_dark_light_over_35_pct"][key]) if d else "—",
                              f"{shift:+.2f}" if shift is not None else "—",
                              f"{relative_raw:+.2f}" if relative_raw is not None else "—",
                              f(coverage) if coverage is not None else "—"])
        for kind in ("stock", "coarse"):
            rec = crop["variance_probe"][kind]
            probe_rows.append([name, kind, f(rec["dark"]*1e6, 3), f(rec["light"]*1e6, 3), f(rec["ratio"])])

    mark_rows = []
    for k in (*ALL, DXO):
        m = marks[k]
        groups = [m[p][q+"_over_2"] for q in ("luma", "colour") for p in ("dark", "light")]
        mark_rows.append([k, m["luma_over_2"], m["colour_over_2"], *groups,
                          f(m["median_abs_luma_steps"]), f(m["median_abs_colour_steps"])])

    quality, noise = [], []
    for name, crop in crops.items():
        for key in (*ALL, DXO):
            v = crop["delivery"][key]
            noise.append([name, key, f(1000*v["fine_colour"], 3), f(1000*v["broad_colour"], 3),
                          f(v["wavelength_px"])])
            if "detail_vs_stock_ev0" not in crop:
                continue
            skin = crop.get("skin_delta_e2000", {}).get(key)
            base = crop["detail_vs_own_base"].get(key)
            quality.append([name, key, f(crop["detail_vs_stock_ev0"][key], 3),
                            f(base, 3) if base is not None else "—", pair(skin, 3) if skin else "—"])

    highlights, timing = [], []
    for file, photo in data["photos"].items():
        for crop in ("0790-flames", "5293-lights"):
            if crop not in photo:
                continue
            for k in ALL:
                r = photo[crop][k]
                base = r.get("against_own_base")
                highlights.append([crop, k, f"{r['worst_core_pct']:+.3f}",
                                   f"{r['n_dimmed_over_2_pct']} / {r['n_cores']}",
                                   f"{base['worst_core_pct']:+.3f}" if base else "—"])
        b = photo.get("timing")
        if b:
            for k in APPLIED:
                base = MILD if k.startswith(WWM) else EV0
                a, c = b["times_s"][base], b["times_s"][k]
                rate = median([y-x for x, y in zip(a, c, strict=True)]) / b["core_pixels"]
                timing.append([file, b["machine"], k, f(median(a)*1000, 0), f(median(c)*1000, 0),
                               f"{rate*18e6:+.2f}", f"{rate*42e6:+.2f}"])

    timing_method = ("Four single-lane repeats after warm-up on one native 512×512 shadow tile per camera, "
                     "including padding and Small Splotches. Added times extrapolate paired medians to 18 and "
                     "42 MP. Decoding, setup, encoding and parallel execution are not included. The damper "
                     "needs a larger upstream wavelet halo. The guide swap still computes and discards the "
                     "stock guide. Step 2 was running separately during part of capture. Differences below "
                     "5% are within expected repeatability." if timing else "Timing skipped in this run.")
    timing_table = table(("RAW", "Machine", "Variant", "Base ms", "Trial ms", "Extra at 18 MP (s)",
                          "Extra at 42 MP (s)"), timing) if timing else ""
    html = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Step 4 dark-pit review</title></head><body>
<h1>Clean Grain dark-pit review</h1>
{paragraphs}
{overview_table}
<p>Neutral SDR with lens correction off. Every Clean Grain tile in a crop has one shared exposure. The last tile is the registered DxO XD3 TIFF with its own median-matched exposure and tone curve. The portrait and booth DxO crops are approximate corresponding surfaces.</p>
<h2>Labelled sheets</h2>
<p>View the PNGs at actual size. Insets are nearest-neighbour at 305%. Individual named panels are under <code>columns/</code>. Open the dark body inset first to see the short black dashes.</p>
<ol>{gallery}</ol>
<h2>Shadow and variance checks</h2>
<p>Linear tails use |p01| / p99 of Y minus a 3 px Gaussian. A value of 1 means symmetric tails. The wavelet column is measured before Small Splotches, fringes and final Evenness, but after the pit pass when present. Display counts use the same 3 px subtraction and a fixed ±35 code threshold. Signed means include negative values, and are compared with current default and cleaned AHD input. DxO display tails use a different exposure and tone curve, so compare the display counts only among Clean Grain tiles. The shadow screen is ±5%.</p>
{table(("Crop", "Variant", "Wavelet dark/bright", "Final dark/bright", "% display dark / bright", "Signed Y vs default %", "Signed Y vs RAW %", "% lifted by pit pass"), skew_rows)}
<p>Guide variance is measured at the darkest and brightest 5% of the cleaned AHD residual within each shadow crop. Values are medians ×10⁶. This compares the same input pixels under the two guides, not two selections made after filtering. For the specific worked example of guide Y falling from 0.0043 to zero on Sony, the fitted curve gives a {example_ratio:.2f}× variance ratio. That is an example of a deep excursion, not the typical tail ratio in the crop.</p>
{table(("Crop", "Guide", "Dark variance", "Bright variance", "Bright / dark"), probe_rows)}
<h2>Canon marks and bright cores</h2>
<p>The 38 fixed points reuse Step 1's +3.22 EV and projected ring contrast. Dark and light groups use the same original mark polarity for every version, including for the colour counts. Light and dark brightness outliers count only if both polarity and score match. DxO mark counts are a registered tonal comparison, not a matched develop.</p>
{table(("Variant", "Luma > 2", "Colour > 2", "Luma dark", "Luma light", "Colour dark", "Colour light", "Median |luma| codes", "Median |colour| codes"), mark_rows)}
<p>Bright cores use the same source-defined points for every candidate. Maximum change within each matched 3×3 core is tested against current default and also the candidate's own smooth base. More than 2% dimming fails the screen.</p>
{table(("Crop", "Variant", "Worst change vs default %", "Cores dimmed > 2%", "Worst change vs own base %"), highlights)}
<details><summary>Fine detail, skin tone and grain</summary>
<p>The 1 px gradient projection uses the strongest DxO edges to anchor direction, over the current-smooth denominator. Own-base ratios separate the Step 4 effect from the mild window. The 0.94 screen is applied against current smooth with the XD3 anchor, not as a literal comparison to XD3 gradient strength. This metric includes residual noise and can overstate real detail. Skin uses SDR ΔE2000 after a 3 px blur, screened at &lt;0.5 mean and &lt;1.0 p95 against current default.</p>
{table(("Crop", "Variant", "Detail vs stock smooth", "Detail vs own base", "Skin ΔE mean / p95"), quality)}
<p>Colour RMS in thousandths of signed scene-linear amplitude. Median wavelength in native pixels. Texture in non-flat crops can dominate this wavelength.</p>
{table(("Crop", "Variant", "Fine colour RMS", "Broad colour RMS", "Grain px"), noise)}
</details>
<h2>CPU cost</h2>
<p>{timing_method} Peak process RSS including RAW development was {data['peak_rss_mib']:.0f} MiB.</p>
{timing_table}
<p>Download the <a href="metrics.json">complete measurements</a>.</p>
</body></html>"""
    (output / "index.html").write_text(html, encoding="utf-8")


if __name__ == "__main__":
    arg = argparse.ArgumentParser(description=__doc__)
    arg.add_argument("output", type=Path)
    path = arg.parse_args().output
    write(path, json.loads((path / "metrics.json").read_text(encoding="utf-8")))
