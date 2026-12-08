"""Measure perceptual parity and write the Step 15 100% review page."""
from argparse import ArgumentParser
from html import escape
import json
import os
from pathlib import Path

import colour
from PIL import Image

from make_reference import GATES, ORDER, REVIEW, SCRATCH, cpu, np, step8


def error_stats(a, b):
    if not np.isfinite(a).all() or not np.isfinite(b).all():
        raise ValueError("Non-finite scene data")
    diff = np.abs(a-b)
    index = np.unravel_index(np.argmax(diff), diff.shape)
    return {"max": float(diff[index]), "p999": float(np.quantile(diff, .999)),
            "max_at": [int(i) for i in index]}


def perceptual(a, b):
    delta = colour.delta_E(step8.metrics.lab(a), step8.metrics.lab(b), method="CIE 2000")
    mean, p99 = float(delta.mean()), float(np.quantile(delta, .99))
    return {"delta_e_2000_mean": mean, "delta_e_2000_p99": p99, "passes": mean < 1 and p99 < 3}


def compare_crop(gpu, key, mode, row, output):
    _, _, w, h = row["core"]
    shape = h, w
    with np.load(SCRATCH / f"{key}-{mode}.npz") as ref:
        stages = {}
        for name in ("corrected", "nlm", "untreated", "developed", "mixed", "sigma",
                     "fringe", "repaired", "pre_gate", "guide"):
            file, channels = {"sigma": ("mixed", 3), "guide": ("pre_gate", 3)}.get(name, (name, slice(0, 3)))
            dims = (h//2, w//2) if name in ("corrected", "nlm") else shape
            if name in ("corrected", "nlm"):
                channels = slice(None)
            actual = np.fromfile(gpu / f"{key}-{mode}-{file}.f32", dtype="<f4").reshape(*dims, 4)[..., channels]
            stages[name] = error_stats(ref[name], actual)
        gates = {}
        saved = {}
        for name, label in zip(("full", "gentle"), GATES, strict=True):
            actual = np.fromfile(gpu / f"{key}-{mode}-{name}.f32", dtype="<f4").reshape(*shape, 4)[..., :3]
            rgb_stats = error_stats(ref[label], actual)
            display = step8.pixels_for(row, {"cpu": ref[label], "gpu": actual})
            gates[name] = {"scene": rgb_stats, **perceptual(display["cpu"], display["gpu"])}
            if name == "full":
                extra = np.fromfile(gpu / f"{key}-{mode}-extra.f32", dtype="<f4").reshape(*shape, 4)
                delta_c = extra[..., 1:3] @ cpu.OPP
                delta_c -= ((delta_c @ cpu.LUMA) / cpu.LUMA.sum())[..., None]
                ramp = cpu.shadow.smoothstep(ref["guide"], .25, 1.)[..., None]
                for axis, expected, delta in (
                    ("luminance", ref["extra_y"][..., None], extra[..., :1]),
                    ("color", ref["extra_c"] * ramp, delta_c * ramp),
                ):
                    endpoints = step8.pixels_for(row, {"cpu": ref[label] + expected, "gpu": actual + delta})
                    check = perceptual(endpoints["cpu"], endpoints["gpu"])
                    gates[name][f"{axis}_200"] = check
                    gates[name]["passes"] &= check["passes"]
            single = gpu / f"{key}-{mode}-single-{name}.f32"
            if single.is_file():
                untiled = np.fromfile(single, dtype="<f4").reshape(*shape, 4)[..., :3]
                rendered = step8.pixels_for(row, {"single": untiled})["single"]
                overlap = {"scene": error_stats(actual, untiled), **perceptual(display["gpu"], rendered)}
                gates[name]["single_vs_tiled"] = overlap
                gates[name]["passes"] &= overlap["passes"]
            if output is not None:
                saved[name] = {}
                for source, pixels in display.items():
                    png = f"{key}-{mode}-{name}-{source}.png"
                    Image.fromarray(pixels).save(output / png)
                    saved[name][source] = png
    return {"gates": gates, "stages": stages, "images": saved}


def review(output, manifest, comparisons):
    def pairs(key, mode):
        result = comparisons[key][mode]
        panels = []
        for gate, title in (("full", "Full gate"), ("gentle", "Gentle gate · 30% colour floor")):
            stats = result["gates"][gate]
            images = result["images"][gate]
            panels.append(f"""
              <h3>{title}</h3>
              <p>ΔE 2000 mean {stats['delta_e_2000_mean']:.6f}, p99 {stats['delta_e_2000_p99']:.6f} ·
              scene max {stats['scene']['max']:.3g}, p99.9 {stats['scene']['p999']:.3g}</p>
              <div class="pair">
                <figure><figcaption>Step 13 CPU prototype</figcaption>
                  <img loading="lazy" src="{images['cpu']}" alt="{key}, CPU, {gate} gate"></figure>
                <figure><figcaption>WebGPU</figcaption>
                  <img loading="lazy" src="{images['gpu']}" alt="{key}, GPU, {gate} gate"></figure>
              </div>""")
        return "".join(panels)

    sections = []
    for key in comparisons:
        row = manifest["crops"][key]
        rows = ""
        if "rows" in comparisons[key]:
            rows = f"<details><summary>Sony row correction on</summary>{pairs(key,'rows')}</details>"
        sections.append(f"""<section id="{key}"><h2>{key}</h2>
          <p>{escape(row['photo'])} · {row['rect'][2]} × {row['rect'][3]} pixels · review lift {row['ev']:+.2f} EV</p>
          {pairs(key,'published')}{rows}</section>""")
    links = " · ".join(f'<a href="#{key}">{key}</a>' for key in comparisons)
    grades = [gate for modes in comparisons.values() for compare in modes.values()
              for gate in compare["gates"].values()]
    passed = sum(gate["passes"] for gate in grades)
    wall = '<a href="timings.json">Neo stage timings</a> · ' if (output / "timings.json").is_file() else ""
    tokens = os.path.relpath(cpu.step1.CB / "frontend/visual-tokens.css", output)
    (output / "index.html").write_text(f"""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>High-ISO Denoise · Step 15 GPU baseline</title>
<link rel="stylesheet" href="{tokens}">
<style>
html {{ color: var(--text); background: var(--app); font: var(--font-weight-regular)
  var(--font-size-md)/var(--line-height-normal) var(--font-body); }}
body {{ margin: var(--space-24); }}
h1 {{ font-size: var(--font-size-4xl); }}
h2 {{ font-size: var(--font-size-2xl); }}
h3 {{ font-size: var(--font-size-lg); }}
p, figcaption {{ color: var(--body); }}
a {{ color: var(--accent-strong); }}
section {{ border-top: 1px solid var(--border); padding-block: var(--space-16); }}
.pair {{ display: flex; gap: var(--space-12); overflow-x: auto; background: var(--viewer); }}
figure {{ flex: none; margin: 0; }}
figcaption {{ padding: var(--space-8); }}
img {{ display: block; max-width: none; }}
details {{ margin-block: var(--space-16); }}
summary {{ cursor: pointer; }}
</style>
<h1>High-ISO Denoise on the GPU</h1>
<p>Step 13 prototype on the left, WebGPU on the right. Each panel shows the same crop at 100%.
The displayed pairs use the original review exposure and shadow gate.</p>
<p>The published Sony gate panels did not include row correction. Open the row-corrected pairs
to compare the requested row stage separately against the same CPU recipe with row correction enabled.</p>
<p>{passed} of {len(grades)} comparisons passed the ΔE 2000 limits of 1 mean and 3 p99.
{wall}<a href="metrics.json">Crop measurements and stage diagnostics</a>.</p>
<nav aria-label="Review crops">{links}</nav>
{"".join(sections)}
</html>
""", encoding="utf-8")


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("gpu", type=Path)
    parser.add_argument("keys", nargs="*")
    parser.add_argument("--no-rows", action="store_true")
    opts = parser.parse_args()
    manifest = cpu.read_json(SCRATCH / "reference.json")
    keys = opts.keys or tuple(manifest["crops"])
    assert set(keys) <= set(ORDER)
    output = (Path(os.environ.get("HDR_FINISHER_HIGH_ISO_PARITY_REVIEW", REVIEW / "step15-app-baseline"))
              if set(keys) == set(ORDER) and not opts.no_rows else None)
    if output:
        output.mkdir(parents=True, exist_ok=True)
    metrics = {}
    passed = True
    for key in keys:
        row = manifest["crops"][key]
        modes = metrics[key] = {}
        for mode in row["modes"]:
            if opts.no_rows and mode == "rows":
                continue
            modes[mode] = result = compare_crop(opts.gpu, key, mode, row, output)
            print(key, mode, json.dumps({k: v for k, v in result.items() if k != "images"}, allow_nan=False))
            passed &= all(gate["passes"] for gate in result["gates"].values())
    if output:
        report = {"step13_commit": manifest["step13_commit"], "gates": {"mean_lt": 1, "p99_lt": 3},
                  "passes": passed, "crops": metrics}
        (output / "metrics.json").write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")
        review(output, manifest, metrics)
    if not passed:
        raise SystemExit("Step 15 perceptual gate failed")


if __name__ == "__main__":
    main()
