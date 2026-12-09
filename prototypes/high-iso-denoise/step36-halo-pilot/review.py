"""Assemble the locked Electron captures and GPU Bayer match readbacks."""

from argparse import ArgumentParser
from html import escape
import json
from pathlib import Path

import colour
import cv2
import numpy as np


MODES = {"current": "Current High ISO", "fix1": "Fix 1", "fix2": "Fix 2", "clean": "Clean Grain"}
AREAS = {
    "logo": "DSC00512 · Red logo",
    "specular": "DSC05293 · Spotlight",
    "S7": "DSC00786 · Blue S and metal 7",
    "menu": "DSC00786 · White MENU text",
    "lighthouse": "P7310465 · Lighthouse",
    "eye": "DSC05622 · Eye",
    "cheek": "DSC05622 · Cheek",
    "ear": "_DSC7970 · Ear",
}
HALO = ("logo", "specular")
STEVE = ("logo-halo.png", "spotlight-halo.png")
CORE_DN = 4096


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def lab(file):
    image = cv2.imread(str(file), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError(f"Missing capture {file}")
    return colour.XYZ_to_Lab(colour.sRGB_to_XYZ(image[..., ::-1] / 255.0))


def difference(a, b):
    delta = colour.delta_E(a, b, method="CIE 2000")
    return {"mean": float(delta.mean()), "p999": float(np.percentile(delta, 99.9))}


def ring_metrics(directory):
    results, inputs = {}, {}
    for record in read(directory / "ring.json"):
        area, mode = record["id"], record["pilot"]
        _, _, w, h = record["core"]
        base = directory / f"{area}-{mode}"
        raw = np.fromfile(f"{base}-corrected.f32", dtype="<f4").reshape(h//2,w//2,4)
        weights = np.fromfile(f"{base}-nlm-confidence.f32", dtype="<f4").reshape(h//2,w//2,2)
        if not np.isfinite(raw).all() or not np.isfinite(weights).all():
            raise ValueError(f"{area} {mode}: non-finite GPU readback")
        core = raw.max(axis=2) >= CORE_DN
        if area in inputs:
            np.testing.assert_array_equal(raw, inputs[area])
        inputs[area] = raw
        # The texture is packed Bayer. One cell is two native image pixels.
        distance = 2 * cv2.distanceTransform((~core).astype(np.uint8), cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
        ring = (distance >= 8) & (distance < 16)
        ring[:8] = ring[-8:] = False
        ring[:, :8] = ring[:, -8:] = False
        if not ring.any():
            raise ValueError(f"No illuminated ring in {area} {mode}. Raw max was {raw.max():.1f} DN")
        results.setdefault(area,{})[mode] = {
            "samples": int(ring.sum()), "colour": float(np.median(weights[...,0][ring])),
            "luma": float(np.median(weights[...,1][ring])),
        }
    return results


def markup(file, label):
    path = escape(str(Path(file).resolve()), quote=True)
    return (f'<figure><figcaption>{escape(label)}</figcaption>'
            f'<a href="{path}" title="Open the original crop"><img src="{path}" alt="{escape(label)}"></a></figure>')


def row(values):
    return "<tr>" + "".join(f"<td>{value}</td>" for value in values) + "</tr>"


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    options = parser.parse_args()
    directory = options.directory.resolve()
    captures = {(r["id"], r["label"]): r for r in read(directory / "captures.json")}
    timings = read(directory / "timings.json")
    cold_fit = read(directory / "cold-fit.json")
    if cold_fit["machine"] != timings["machine"] or len(timings["rows"]) != 6:
        raise ValueError("Use both measurements from the same machine, with six timing rows")
    pairs = list(zip(cold_fit["rows"], timings["rows"], strict=True))
    if any((fit["name"], fit["pilot"]) != (prep["name"], prep["pilot"]) for fit, prep in pairs):
        raise ValueError("Cold Fit and fenced prep must be measured in the same order")
    rings = ring_metrics(directory)
    changes, framing, sections = {}, {}, []
    columns = list(MODES)
    for area, label in AREAS.items():
        current = captures[area,"current"]
        columns_used = columns if area in HALO else columns[:3]
        baseline = lab(current["file"])
        if area in HALO:
            original = directory.parent / "step36-halo" / "steve" / STEVE[HALO.index(area)]
            framing[area] = difference(baseline, lab(original))
        changes[area] = {}
        for mode in columns_used[1:]:
            shot = captures[area,mode]
            for key in ("zoom","clip","physicalScale","window","viewport","lens","lane","exposure","route"):
                if shot[key] != current[key]:
                    raise ValueError(f"{area} {mode} does not match Current for {key}")
            changes[area][mode] = difference(baseline, lab(shot["file"]))
        figures = "".join(markup(captures[area,mode]["file"],MODES[mode]) for mode in columns_used)
        sections.append(f'<section id="{area}"><h2>{label} · {current["zoom"]}%</h2>'
                        f'<div class="crops cols-{len(columns_used)}">{figures}</div></section>')

    table_matches = "".join(row([AREAS[area]]+[
        f'{rings[area][mode]["colour"]:.1f} / {rings[area][mode]["luma"]:.1f}' for mode in columns[:3]
    ]) for area in HALO)
    table_changes = "".join(row([AREAS[area], "0", *[f'{changes[area][mode]["mean"]:.3f}' for mode in columns[1:3]]])
                             for area in AREAS if area not in HALO)
    table_timings = "".join(row([fit["name"],MODES[fit["pilot"]],f'{fit["fitMs"]/1000:.2f} s',
                                 f'{prep["fit"]["stages"]["Bayer guides"]:.0f} ms', f'{fit["sliderMs"]:.0f} ms'])
                            for fit, prep in pairs)
    trial_order = "".join(f'<a href="#{area}">{label}</a>' for area,label in AREAS.items())
    metrics = {"gpu_ring": rings, "screenshot_delta_e_2000": changes, "steve_delta_e_2000": framing}
    (directory / "metrics.json").write_text(json.dumps(metrics,indent=2)+"\n",encoding="utf-8")
    tokens = Path(__file__).resolve().parents[3] / "codebase/frontend/visual-tokens.css"
    (directory / "index.html").write_text(f"""<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Step 36 · High ISO halo pilot</title>
<link rel="stylesheet" href="{escape(str(tokens), quote=True)}">
<style>
html {{ color: var(--text); background: var(--app); font: var(--font-weight-regular)
  var(--font-size-md)/var(--line-height-normal) var(--font-body); }}
body {{ margin: var(--space-24) auto; max-width: 100rem; padding-inline: var(--space-16); }}
h1 {{ font-size: var(--font-size-4xl); }}
h2 {{ font-size: var(--font-size-2xl); }}
p, figcaption {{ color: var(--body); }}
a {{ color: var(--accent-strong); }}
section {{ border-top: 1px solid var(--border); padding-block: var(--space-16); }}
nav {{ display: flex; flex-wrap: wrap; gap: var(--space-4) var(--space-16); padding-block-end: var(--space-16); }}
.crops {{ display: grid; gap: var(--space-12); }}
.cols-3 {{ grid-template-columns: repeat(3,minmax(0,1fr)); }}
.cols-4 {{ grid-template-columns: repeat(4,minmax(0,1fr)); }}
figure {{ margin: 0; min-width: 0; }}
figcaption {{ padding-bottom: var(--space-4); }}
img {{ width: 100%; height: auto; display: block; }}
table {{ border-collapse: collapse; font-variant-numeric: tabular-nums; }}
th,td {{ border-bottom: 1px solid var(--border); padding: var(--space-4) var(--space-12); text-align: right; }}
th:first-child,td:first-child {{ text-align: left; }}
</style>
<h1>Step 36 · High ISO halo pilot</h1>
<p>Real Grade captures at natural exposure. The zoom and framing are fixed within each row.
On the logo and spotlight, High ISO Color is at 100%. Click a crop for its original size.</p>
<p><strong>Fix 1</strong> stops the pilot and variance blurs at strong edges, keeping their separate scales.
<strong>Fix 2</strong> shares the tighter blur between them. Neither changes the NLM search or ships by default.</p>
<nav aria-label="Jump to a crop">{trial_order}</nav>
{"".join(sections)}
<h2>GPU Bayer matches in the halo ring</h2>
<p>Median colour / brightness match weight 8–16 native pixels outside the bright raw core
(≥ {CORE_DN:,} DN in one Bayer phase). These are sums of patch weights, not counts of exact copies.
This raw ring mask is independent of the Lensfun and display crops.</p>
<table><thead><tr><th>Area</th><th>Current</th><th>Fix 1</th><th>Fix 2</th></tr></thead><tbody>{table_matches}</tbody></table>
<h2>Fine-detail guards</h2>
<p>Mean ΔE 2000 against Current, measured on the actual Grade screenshots. Lower means closer to Current.</p>
<table><thead><tr><th>Area</th><th>Current</th><th>Fix 1</th><th>Fix 2</th></tr></thead><tbody>{table_changes}</tbody></table>
<h2>MacBook Neo · Cold Fit and slider</h2>
<p>Same run order on each photo. Cold Fit used the normal app path. A separate timing run added a GPU fence and
summed just the guide prep across tiles. The slider used the prepared planes in every case.</p>
<table><thead><tr><th>Photo</th><th>Recipe</th><th>Cold Fit</th><th>Guide prep</th><th>Color slider</th></tr></thead>
<tbody>{table_timings}</tbody></table>
</html>
""",encoding="utf-8")
    print(json.dumps(metrics,indent=2))


if __name__ == "__main__":
    main()
