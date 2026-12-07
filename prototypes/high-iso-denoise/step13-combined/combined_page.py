"""Write a crop-first index with native comparisons and four magnified insets."""

from html import escape


CUES = {
    "786-darkbody": "Look for faint horizontal lines and purple or green clouds across the camera body.",
    "0790-shadow": "Compare the orange cast with the faint brown tint in DxO and check whether the shadow grain still looks even.",
    "786-redT": "Follow the top edge and stem of the red T to see whether the row repair changes the outline.",
    "786-blueS": "Look around both inner bends of the blue S for any returning cyan fringe.",
    "0790-face": "Look just left of the face for the former magenta speck, then compare the skin and nearby shadows.",
    "0790-railing": "Follow the narrow gaps between the railing posts and check the dark areas for lost warmth.",
    "5622-cheek": "Look at the eye reflection, the cool band under the lid and the texture on the cheek.",
    "786-dim-ring": "Check whether the dim red ring keeps its colour against the dark camera body.",
    "0790-dim-shirt": "Compare the colour of the spectator’s shirt and face in deep shadow.",
}


def write_index(output, result, crop_order):
    sections = []
    for key in crop_order:
        figures = []
        for sheet in result["sheets"]:
            if sheet["crop"] != key:
                continue
            zoom, filename = sheet["zoom"], sheet["file"]
            figures.append(f"""
<details{" open" if zoom == 100 else ""}>
<summary>{zoom}% · <a href="{filename}">Open PNG</a></summary>
<div class="strip" tabindex="0" aria-label="{key}, {zoom}%">
<img src="{filename}" loading="lazy" width="{sheet['width']}" height="{sheet['height']}"
 alt="{key} variants at {zoom}%">
</div>
</details>""")
        sections.append(f'<section id="{key}"><h2>{key}</h2><p>{escape(CUES[key])}</p>{"".join(figures)}</section>')
    nav = " · ".join(f'<a href="#{key}">{key}</a>' for key in crop_order)
    gate = {"astra": "Astra’s shadow gate",
            "gentle": "the shadow gate with a 30% colour floor",
            "reach": "the wider shadow gate",
            "protected": "a shadow gate that protects coherent local colour"}[result["all_gate"]]
    (output / "index.html").write_text(f"""<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Step 13 · Row banding and shadow colour</title>
<style>
body {{ color:#eee; background:#202225; font:16px/1.5 system-ui,sans-serif; padding:20px; }}
main {{ max-width:1540px; margin:auto; }} a {{ color:#a5ccff; }}
section {{ margin-top:2.5rem; }} h2 {{ margin-bottom:.35rem; }} details {{ margin-bottom:.6rem; }}
summary {{ cursor:pointer; }} .strip {{ overflow-x:auto; margin-top:.5rem; }}
.strip img {{ display:block; max-width:none; }}
</style>
<main>
<h1>Step 13 · Row banding and shadow colour</h1>
<p>Scroll the sheets sideways to compare all columns. The 100% sheets show native pixels.
The 305% insets use nearest-neighbour scaling.</p>
<p><strong>all-best</strong> adds Sony row repair and {gate}.</p>
<p><a href="NOTES.md">Review notes</a> · <a href="metrics.json">Scores and reproduction checks</a></p>
<nav aria-label="Crops">{nav}</nav>
{"".join(sections)}
</main>
</html>
""", encoding="utf-8")
