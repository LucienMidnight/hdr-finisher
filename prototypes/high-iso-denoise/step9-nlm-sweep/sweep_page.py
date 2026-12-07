"""Labelled native and magnified PNG strips and their local review index."""

from html import escape
from math import ceil

from PIL import Image, ImageDraw, ImageFont

from settings import AXES

GAP, TOP = 12, 76


def panel_lefts(columns, panel_width):
    font = ImageFont.load_default(size=18)
    x = GAP
    for label in columns:
        yield x
        x += max(panel_width, ceil(font.getlength(label)) + 2) + GAP
    yield x


def add_sheets(output, result, photo, crop, pixels, row, inset, shadow=False, *,
               axes=AXES, zooms=None, base=None):
    font = ImageFont.load_default(size=18)
    for axis, (title, _, variants) in axes.items():
        columns = ("best-grain", *((base,) if base else ()), *variants, "dxo-xd3")
        levels = zooms
        if levels is None:
            levels = (100,) if axis == "combinations" else ((305, 100) if shadow else (305,))
        for zoom in levels:
            panels = []
            for label in columns:
                im = Image.fromarray(pixels[label] if zoom == 100 else pixels[label][inset])
                if zoom == 305:
                    im = im.resize((round(im.width*3.05), round(im.height*3.05)), Image.Resampling.NEAREST)
                panels.append((label, im))
            first = panels[0][1]
            *lefts, right = panel_lefts(columns, first.width)
            sheet = Image.new("RGB", (right, first.height + TOP + GAP), "#202225")
            draw = ImageDraw.Draw(sheet)
            heading = (f"{title}  |  {photo}  |  {crop}  |  {zoom}%  |  "
                       f"SDR lift {row['ev']:+.2f} EV  |  DxO {row['ref_ev']:+.2f} EV")
            draw.text((GAP, 12), heading, fill="white", font=font)
            for (label, im), x in zip(panels, lefts, strict=True):
                draw.text((x, 44), label, fill="white", font=font)
                sheet.paste(im, (x, TOP))
            file = f"{axis}-{crop}-{zoom}.png"
            sheet.save(output / file)
            result["sheets"].append({"axis": axis, "crop": crop, "zoom": zoom, "file": file,
                                     "width": sheet.width, "height": sheet.height, "columns": columns})


def write_index(output, result, crop_order, *, axes=AXES,
                heading="Step 9 · Bayer NLM controls", intro=None):
    sections, links = [], []
    for axis, (title, description, _) in axes.items():
        links.append(f'<li><a href="#{axis}">{escape(title)}</a></li>')
        crops = []
        for crop in crop_order:
            sheets = [s for s in result["sheets"] if s["axis"] == axis and s["crop"] == crop]
            panels = []
            for sheet in sheets:
                file, zoom = sheet["file"], sheet["zoom"]
                panels.append(f"""
<details{" open" if sheet is sheets[0] else ""}>
<summary>{zoom}% · <a href="{file}">Open PNG</a></summary>
<div class="strip" tabindex="0" aria-label="{escape(crop)} {zoom}% comparison">
<img src="{file}" loading="lazy" width="{sheet['width']}" height="{sheet['height']}"
 alt="{escape(title)} on {escape(crop)} at {zoom}%">
</div>
</details>""")
            crops.append(f"<h3>{escape(crop)}</h3>{''.join(panels)}")
        sections.append(f'<section id="{axis}"><h2>{escape(title)}</h2><p>{escape(description)}</p>'
                        f'{"".join(crops)}</section>')
    if intro is None:
        intro = """Each sheet includes Step 6 best-grain, the Step 8 Bayer NLM base, and registered DxO XD3.
The Bayer sweep uses the Step 6 neutral SDR lift and DxO keeps its separate lift.
In the blend sweep, compare fine and full-band settings at the same percentage.
<a href="metrics.json">Crop scores and CPU timings</a>"""
    (output / "index.html").write_text(f"""<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{escape(heading)}</title>
<style>
body {{ color:#eee; background:#202225; font:16px/1.5 system-ui,sans-serif; padding:20px; }}
main {{ max-width:1540px; margin:auto; }} a {{ color:#a5ccff; }}
nav ul {{ display:flex; flex-wrap:wrap; gap:.5rem 1.5rem; padding-left:1.25rem; }}
section {{ margin-top:3rem; }} h3 {{ margin-bottom:.35rem; }}
summary {{ cursor:pointer; }} details {{ margin-bottom:.45rem; }}
.strip {{ overflow-x:auto; margin-top:.5rem; }} .strip img {{ display:block; max-width:none; }}
</style>
<main>
<h1>{escape(heading)}</h1>
<p>Scroll each sheet sideways to compare the settings. The 305% insets use nearest-neighbour scaling,
and the 100% sheets show the full crops at one image pixel per display pixel.</p>
<p>{intro}</p>
<nav aria-label="Controls"><ul>{''.join(links)}</ul></nav>
{''.join(sections)}
</main>
</html>
""", encoding="utf-8")
