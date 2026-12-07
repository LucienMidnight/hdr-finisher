"""Screen multires Bayer NLM against the nine published Step 13 crops."""
from argparse import ArgumentParser
from html import escape
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from time import perf_counter
from types import SimpleNamespace
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "step15-baseline"))

from compare import error_stats, perceptual
from make_reference import GATES, ORDER, REVIEW, SCRATCH, cpu, cv2, np, raw_import, step8, step10
from PIL import Image
from profiles import railing
from multires import filter_variants, halfgrid_area

EXACT, DXO = "Exact Step 13", cpu.DXO
GATE_NAMES = ("full", "gentle")
VARIANTS = ("A10", "B10", "A12", "B12")
LABELS = {EXACT: EXACT, DXO: "DxO XD3",
          **{v: f"{v} · Far {'colour + luma' if v[0] == 'A' else 'colour only'}"
             for v in VARIANTS}}


def stats_for(key, views, pixels, baseline, guide):
    stats = {label: {**perceptual(pixels[EXACT], pixels[label]),
                     "scene": error_stats(views[EXACT], views[label])} for label in VARIANTS}
    special = {}
    if key in (entry[0] for entry in cpu.EXTRA.values()):
        _, _, roi = cpu.EXTRA[baseline["photo"]]
        refs = {cpu.BEST: baseline["pre_gate"], **views}
        special["dim_colour"] = cpu.dim_colour(refs, {**pixels, cpu.BEST: baseline["pre_gate_pixels"]},
                                               guide, roi)
    if key == "0790-railing":
        special["railing"] = {name: railing(rgb, cpu.LUMA) for name, rgb in views.items()}
    if key in cpu.prior.SHADOWS:
        # The older scoring helper requires a grain reference for a mean-Y
        # diagnostic we do not use. In this study the reference is exact Step 13.
        named = lambda data: {cpu.GRAIN if k == EXACT else k: v for k, v in data.items()}
        scores, _, count = step10.scores.score(key, named(views), named(pixels))
        scores[EXACT] = scores.pop(cpu.GRAIN)
        special["shadow"] = scores
        special["quiet_pixels"] = count
        special["shadow_flags"] = cpu.shadow_guard({**scores, cpu.BASE: scores[EXACT]}, VARIANTS)
    return {"variants": stats, **special}


def develop_with(compact, develop_args, model, filtered):
    # Reuse the exact Step 13 tail. Override only its single call to NLM.
    def supply(phases, noise, project, neutral, recipe, jobs):
        if phases is not compact or recipe != cpu.PICK or jobs != [(cpu.SETTING.search, cpu.PILOT)]:
            raise ValueError("Step 13 no longer uses the expected NLM call")
        yield jobs[0], filtered, None

    with patch.object(cpu, "filter_gated", supply):
        _, edge, guide, _ = cpu.develop(compact, develop_args, model)
    return edge, guide


def analyze_crop(output, refs, published, reference, row, key, raw, dxo, confidence, *, check_tail):
    exact = reference["crops"][key]
    for field in ("photo", "rect", "ev"):
        if row[field] != exact[field]:
            raise ValueError(f"{key}: Step 15 source does not match Step 13 {field}")
    calibration = exact["calibration"]
    noise = np.column_stack((calibration["noiseA"], calibration["noiseB"])).astype(np.float32)
    meta = raw_import._camera_linear_metadata_from_libraw(raw)
    project, neutral = cpu.phase_luminance(meta, cpu.LUMA)
    np.testing.assert_array_equal(project, np.array(calibration["project"], np.float32))
    np.testing.assert_array_equal(neutral, np.array(calibration["neutral"], np.float32))
    green = np.flatnonzero(meta.raw_channel_to_rgb[meta.raw_pattern].ravel() == 1)
    develop_args = green, meta, noise, raw_import._ahd_lab_matrix(raw), step8.ahd.bind(confidence, noise)
    a, b, c = calibration["variance"]
    model = SimpleNamespace(a=a, b=b, c=c, band_sigmas=[[0.], [calibration["bandSigma"]]])
    sw, sh = exact["shape"]
    x, y, w, h = row["rect"]
    left, top, _, _ = exact["core"]
    assert exact["sensor_xy"] == [x-left, y-top] and all(n % 4 == 0 for n in exact["sensor_xy"])
    compact = np.fromfile(refs / f"{key}-input.f32", dtype="<f4").reshape(sh, sw, 4)
    core = np.s_[top:top+h, left:left+w]
    dx, dy = row["dxo_registration_xy"]
    target = dxo.read(x+dx, y+dy, w, h)
    with np.load(refs / f"{key}-published.npz") as data:
        views = {name: {EXACT: data[label], DXO: target}
                 for name, label in zip(GATE_NAMES, GATES, strict=True)}
        guide = data["guide"]
        pre_gate = data["pre_gate"]
        original_nlm = data["nlm"] if check_tail else None
    if check_tail:
        job, original, _ = next(cpu.filter_gated(compact, noise, project, neutral, cpu.PICK,
                                                  [(cpu.SETTING.search, cpu.PILOT)]))
        assert job == (cpu.SETTING.search, cpu.PILOT)
        np.testing.assert_array_equal(original[top//2:(top+h+1)//2, left//2:(left+w+1)//2],
                                      original_nlm)
        edge, replay_guide = develop_with(compact, develop_args, model, original)
        np.testing.assert_array_equal(edge[core], pre_gate)
        np.testing.assert_array_equal(replay_guide[core], guide)
    for variant, phases in filter_variants(compact, noise, project, neutral, cpu.PICK, cpu.PILOT):
        edge, gate_guide = develop_with(compact, develop_args, model, phases)
        for gate_name, gate in zip(GATE_NAMES, GATES.values(), strict=True):
            views[gate_name][variant] = cpu.shadow.apply(edge, gate_guide, gate, cpu.LUMA)[core].copy()
    panels = {}
    sheet, = (s for s in published["sheets"] if s["axis"] == "combined" and
              s["crop"] == key and s["zoom"] == 100)
    pre_gate_pixels = step8.pixels_for(row, {cpu.BEST: pre_gate})[cpu.BEST]
    baseline = {"pre_gate": pre_gate, "pre_gate_pixels": pre_gate_pixels, "photo": row["photo"]}
    for name, exact_label in zip(GATE_NAMES, GATES, strict=True):
        pixels = step8.pixels_for(row, views[name])
        for label, expected in ((EXACT, exact_label), (DXO, DXO)):
            approved = step10.extract_panel(output.step13, sheet, expected, (w, h))
            np.testing.assert_array_equal(pixels[label], approved, err_msg=f"{key}, {name}, {label}")
        panel = panels[name] = stats_for(key, views[name], pixels, baseline, guide)
        panel["images"] = {}
        for label, image in pixels.items():
            file = f"{key}-{('ref' if label == DXO else name+'-'+('exact' if label == EXACT else label))}.png"
            if label != DXO or name == "full":
                Image.fromarray(image).save(output.review / file)
            panel["images"][label] = file
    return {"photo": row["photo"], "rect": row["rect"], "ev": row["ev"],
            "exact_recomputed": check_tail, "gates": panels}


def summarize(crops):
    summary = {}
    for label in VARIANTS:
        pairs = [(key, name, crop["gates"][name]["variants"][label])
                 for key, crop in crops.items() for name in GATE_NAMES]
        maxima = {metric: max(pairs, key=lambda pair: pair[2][metric]) for metric in
                  ("delta_e_2000_mean", "delta_e_2000_p99")}
        near = int(label[1:])
        fine_offsets = (2*near+1)**2 - 1
        coarse_offsets = int(np.count_nonzero(halfgrid_area(30, near)))
        ratio = (fine_offsets + coarse_offsets/4)/3720
        summary[label] = {
            "passed": sum(p[2]["passes"] for p in pairs), "pairs": len(pairs),
            "worst": {metric: {"crop": key, "gate": gate, "value": values[metric]}
                      for metric, (key, gate, values) in maxima.items()},
            "failed": [{"crop": key, "gate": gate, **values} for key, gate, values in pairs
                       if not values["passes"]],
            "fine_offsets": fine_offsets, "coarse_offsets": coarse_offsets,
            "offset_pixel_fraction": ratio, "estimated_42mp_neo_nlm_s": [12.8*ratio, 16*ratio],
        }
    return summary


def main():
    root = cpu.step1.ROOT.parent
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--photos", type=Path, default=root / "Photos/HDR Test Images")
    parser.add_argument("--dxo", type=Path, default=root / "Photos/DxO References")
    parser.add_argument("--reference", type=Path, default=SCRATCH)
    parser.add_argument("--step13", type=Path, default=REVIEW / "step13-combined")
    parser.add_argument("--review", type=Path, default=REVIEW / "step18-multires")
    parser.add_argument("--key", action="append", choices=ORDER)
    args = parser.parse_args()
    cv2.setNumThreads(1)
    receipt = cpu.read_json(args.step13 / "metrics.json")
    version = (args.step13 / "commit.txt").read_text(encoding="utf-8").strip()
    reference = cpu.read_json(args.reference / "reference.json")
    if version != reference["step13_commit"]:
        raise ValueError("Rebuild the Step 15a reference from the specified Step 13 review")
    selected = args.key or ORDER
    args.review.mkdir(parents=True, exist_ok=True)
    crops = {}
    with TemporaryDirectory(prefix="build-", dir=args.review) as tmp:
        confidence = cpu.build_confidence(Path(tmp))
        for photo in dict.fromkeys(receipt["crops"][key]["photo"] for key in selected):
            dxo = step8.diag.Reference(next(args.dxo.glob(f"{Path(photo).stem}*xd3*")))
            with cpu.step1.rawpy.imread(str(args.photos / photo)) as raw:
                for key in selected:
                    row = receipt["crops"][key]
                    if row["photo"] != photo:
                        continue
                    started = perf_counter()
                    print(f"Rendering {key}", flush=True)
                    crops[key] = analyze_crop(args, args.reference, receipt, reference, row, key,
                                              raw, dxo, confidence, check_tail=(key == selected[0]))
                    print(f"{key} {perf_counter()-started:.1f}s",
                          {gate: {v: round(s["delta_e_2000_p99"], 3) for v, s in result["variants"].items()}
                           for gate, result in crops[key]["gates"].items()}, flush=True)
            del dxo
    crops = {key: crops[key] for key in selected}
    summary = summarize(crops)
    payload = {"step13_commit": version, "machine": cpu.MACHINE,
               "summary": summary, "crops": crops}
    (args.review / "metrics.json").write_text(json.dumps(payload, indent=2, allow_nan=False, default=float) + "\n",
                                               encoding="utf-8")
    write_review(args.review, summary, crops)


def write_review(review, summary, crops):
    sections = []
    for key, crop in crops.items():
        lanes = []
        for gate, values in crop["gates"].items():
            panels = []
            for label in (EXACT, DXO, *VARIANTS):
                caption = LABELS[label]
                if label in values["variants"]:
                    stats = values["variants"][label]
                    mark = "" if stats["passes"] else " · outside limits"
                    caption += (f'<br>ΔE mean {stats["delta_e_2000_mean"]:.2f}, '
                                f'p99 {stats["delta_e_2000_p99"]:.2f}{mark}')
                panels.append(f'<figure><figcaption>{caption}</figcaption><img loading="lazy"'
                              f' src="{values["images"][label]}" alt="{escape(key)} {LABELS[label]}"></figure>')
            lanes.append(f'<h3>{gate.title()} gate</h3><div class="strip" tabindex="0" '
                         f'aria-label="{key}, {gate} gate native crop comparison">{"".join(panels)}</div>')
        _, _, w, h = crop["rect"]
        sections.append(f'<section id="{key}"><h2>{key}</h2><p>{crop["photo"]} · '
                        f'{w} × {h} px · lift {crop["ev"]:+.2f} EV</p>{"".join(lanes)}</section>')
    rows = []
    for label, stats in summary.items():
        worst = stats["worst"]
        fast, slow = stats["estimated_42mp_neo_nlm_s"]
        rows.append(f'<tr><th scope="row">{LABELS[label]}</th><td>{stats["passed"]}/{stats["pairs"]}</td>'
                    f'<td>{worst["delta_e_2000_mean"]["value"]:.3f}</td>'
                    f'<td>{worst["delta_e_2000_p99"]["value"]:.3f}</td><td>{fast:.2f}–{slow:.2f} s</td></tr>')
    tokens = os.path.relpath(cpu.step1.CB / "frontend/visual-tokens.css", review)
    links = " · ".join(f'<a href="#{key}">{key}</a>' for key in crops)
    (review / "index.html").write_text(f"""<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Step 18 · Near and far Bayer NLM</title>
<link rel="stylesheet" href="{tokens}">
<style>
html {{ color: var(--text); background: var(--app); font-family: var(--font-body); }}
body {{ margin: var(--space-24); }}
a {{ color: var(--accent-strong); }}
td, th, figcaption {{ text-align: left; padding: var(--space-8); }}
section {{ border-top: 1px solid var(--border); margin-top: var(--space-24); }}
.strip {{ display: flex; gap: var(--space-12); overflow-x: auto; background: var(--viewer); }}
figure {{ flex: none; margin: 0; display: flex; flex-direction: column; justify-content: end; }}
img {{ display: block; max-width: none; }}
</style>
<h1>Step 18 · Near and far Bayer NLM</h1>
<p>Research only. Scroll each strip horizontally to compare exact Step 13, DxO XD3,
and the four candidates at native crop size. A uses the far pass for colour and luma.
B uses it only for colour. 10 and 12 are the full-resolution search radii.</p>
<table><caption>ΔE 2000 versus exact Step 13. Both gates require mean &lt; 1 and p99 &lt; 3.</caption>
<thead><tr><th scope="col">Candidate</th><th scope="col">Pairs passed</th>
<th scope="col">Worst mean</th><th scope="col">Worst p99</th><th scope="col">Estimated Neo NLM only</th>
</tr></thead><tbody>{"".join(rows)}</tbody></table>
<p>The time column scales the measured exact NLM time by offset × pixel counts.
It is not a GPU measurement or a full load time.</p>
<p><a href="NOTES.md">Review notes</a> · <a href="metrics.json">Crop metrics</a></p>
<nav aria-label="Review crops">{links}</nav>
{"".join(sections)}
</html>
""", encoding="utf-8")


if __name__ == "__main__":
    main()
