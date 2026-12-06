"""Labelled native, inset, and Fit-like review sheets and a local index."""

from html import escape
from math import ceil

from PIL import Image, ImageDraw

from grain_trial import BASE, COLUMNS, CURRENT, DXO, GRAIN, SAFE, diag, np


def fit_size(values):
    """Native scene-linear then Lanczos, before display encoding/clipping."""
    h, w = values.shape[:2]
    size = (round(w * .25), round(h * .25))

    def plane(v):
        return np.asarray(Image.fromarray(v).resize(size, Image.Resampling.LANCZOS))

    return plane(values) if values.ndim == 2 else np.stack([plane(v) for v in np.moveaxis(values, -1, 0)], axis=-1)


def add_sheet(output, result, name, crop, panels, ev, ref_ev, *, zoom):
    stem = f"{crop}-{zoom}"
    path = output / "columns" / stem
    path.mkdir(parents=True, exist_ok=True)
    title = (f"{name}  |  {crop}  |  {zoom}%{' Fit-like' if zoom == 25 else ''}  |  "
             f"neutral SDR, exposure {ev:+.2f} EV  |  DxO {ref_ev:+.2f} EV")
    images = [(label, Image.fromarray(data)) for label, data in panels]
    if zoom == 305:
        images = [(k, im.resize((round(im.width*3.05), round(im.height*3.05)),
                                Image.Resampling.NEAREST)) for k, im in images]
    width, height = images[0][1].size
    font, gap, label_h, header_h = diag.GLYPH, 12, 25, 44
    cols = len(images) if zoom == 25 else 4
    col_widths = [max(width, *(ceil(font.getlength(k)) + 2 for k, _ in images[i::cols]))
                  for i in range(cols)]
    result_image = Image.new("RGB", (sum(col_widths) + gap*(cols+1),
                             header_h + ceil(len(images)/cols)*(height+label_h+gap)), "#202225")
    draw = ImageDraw.Draw(result_image)
    draw.text((gap, 13), title, fill="white", font=font)
    for i, (label, im) in enumerate(images):
        col, row = i % cols, i // cols
        x, y = gap * (col+1) + sum(col_widths[:col]), header_h + row*(height+label_h+gap)
        draw.text((x, y), label, fill="white", font=font)
        result_image.paste(im, (x, y+label_h))
        im.save(path / f"{label}.png")
    result_image.save(output / f"{stem}.png")
    result["sheets"].append({"file": f"{stem}.png", "title": title, "crop": crop, "zoom": zoom})


def table(headers, rows):
    def tr(tag, values):
        return "<tr>" + "".join(f"<{tag}>{escape(str(v))}</{tag}>" for v in values) + "</tr>"
    return ("<table><thead>" + tr("th", headers) + "</thead><tbody>" +
            "".join(tr("td", row) for row in rows) + "</tbody></table>")


def write_index(output, result):
    photos = result["photos"]
    crops = {k: v for photo in photos.values() for k, v in photo["crops"].items()}
    sony, canon = crops["786-darkbody"], crops["0790-shadow"]
    marks = result["canon_marks"]
    metrics = table(("Column", "Sony fine-Y RMS", "Sony texture px", "Canon texture px",
                     "Added texture px (Sony)", "25% added RMS kept", "Canon marks Y / colour"), [
        (k, f'{sony["scene"][k]["fine_luma"]:.3g}', f'{sony["scene"][k]["wavelength_px"]:.2f}',
         f'{canon["scene"][k]["wavelength_px"]:.2f}',
         f'{sony["added_grain"][GRAIN[3] if k == SAFE else k]["wavelength_px"]:.2f}' if k in (*GRAIN.values(), SAFE) else "–",
         f'{sony["added_grain"][GRAIN[3] if k == SAFE else k]["fit_retained_pct"]:.1f}%' if k in (*GRAIN.values(), SAFE) else "–",
         f'{marks[k]["luma_over_2"]} / {marks[k]["colour_over_2"]}')
        for k in COLUMNS
    ])
    timings = [(name, item["timing"]) for name, item in photos.items() if "timing" in item]
    timing_table = table(("Machine / source", "Size", "18 MP", "42 MP"),
                         [(f'{v["machine"]} / {name}', f"{s} px",
                           f'{v["ms_at_18mp"][s]:.0f} ms', f'{v["ms_at_42mp"][s]:.0f} ms')
                          for name, v in timings for s in v["ms_at_18mp"]]) if timings else ""
    files = {(s["crop"], s["zoom"]): s for s in result["sheets"]}
    links = []
    for crop in crops:
        entries = [f'<a href="{files[crop, zoom]["file"]}">{zoom}%{" Fit-like" if zoom == 25 else ""}</a>'
                   for zoom in (100, 305, 25) if (crop, zoom) in files]
        links.append(f"<li><b>{crop}</b> · " + " · ".join(entries) + "</li>")

    def panels(crop, zoom):
        keys = CURRENT, BASE, GRAIN[3], SAFE, DXO
        return '<div class="strip">' + "".join(
            f'<figure><figcaption>{key}</figcaption><img alt="{crop} {key}" '
            f'src="columns/{crop}-{zoom}/{key}.png"></figure>' for key in keys) + "</div>"

    (output / "index.html").write_text(f"""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Step 3 · Neutral grain</title>
<style>
body {{ color:#eee; background:#202225; font:16px system-ui,sans-serif; padding:20px; }}
main {{ max-width:1540px; margin:auto; }} a {{ color:#a5ccff; }}
table {{ border-collapse:collapse; margin:12px 0; }} th,td {{ padding:6px 10px; border:1px solid #585c63; text-align:right; }}
th:first-child,td:first-child {{ text-align:left; }} .strip {{ display:flex; gap:12px; overflow:auto; }}
figure {{ margin:0; flex:none; }} figcaption {{ margin:5px 0; }}
img {{ display:block; }} li {{ margin:5px 0; }}
</style>
<main><h1>Step 3 · Optional neutral grain</h1>
<ul>
<li>Start with 3 px. It looks finer and closer to XD3 than current Clean Grain at Evenness 100, but black dashes and broad blotches remain.</li>
<li>The smooth base is Clean Grain at Evenness 0 plus the variance-guide fix and fixed Level 1 Colour Cleanup.</li>
<li>Safe coarse colour calms the Sony mottling further, but softens the coloured lettering edges. It does not touch the brightness dashes.</li>
<li>At 25% most of the added 3 px grain disappears, so the base still determines the Fit-like look.</li>
</ul>
<p>Does 3 px look worth offering as an optional finish? Compare the two Sony 305% insets first. Scroll each strip to see XD3,
or open the full sheets below. The 25% previews use scene-linear Lanczos downsampling before neutral SDR display.
The app and DxO columns are lifted separately to the same median brightness.</p>
<h2>Sony dark body · 305%</h2>{panels("786-darkbody", 305)}
<h2>Blue S · 305%</h2>{panels("786-blueS", 305)}
<h2>All sheets</h2><ul>{"".join(links)}</ul>
<h2>Grain and marks</h2>{metrics}
<p>Texture wavelength on the final image includes remaining patches and detail. The added texture column measures just the synthesized
grain, using the shared radial diagnostic up to 0.5 cycles/pixel. Scene-linear DxO amplitudes are not directly comparable before exposure matching.</p>
<p>Canon marks are counts above twice local grain. Adding grain can change prominence without removing a defect.</p>
<h2>Quality screens</h2>
<p>At 3 px the shadow means stay within 0.37% of current (Sony body and Canon shadow).
All four 1 px detail projections pass, and no sampled light core dims beyond 2%.
Grain itself barely changes blurred skin colour, but the stack fails the skin screen versus current,
and Safe widens that gap. The 5 px version also dims one booth-light core by more than 2%.</p>
<h2>Extra CPU cost only</h2>{timing_table}
<p>Serial padded grain tiles, with variance mapping and RGB write. Excludes all base work, RAW development and fitting.
Peak review process RSS {result["peak_rss_mib"]:.0f} MiB. <a href="metrics.json">Full metrics</a></p>
</main></html>
""", encoding="utf-8")
