"""Write the stand-alone local Phase 1 review and machine-readable receipt."""
from html import escape
import json
import os

from baseline import CODEBASE, OUTPUT, REVIEW, captures, compare, register_shot, screenshot, zoom_registration


# Added milliseconds per stock 42 MP Fit (MacBook Neo engineering estimates,
# all unmeasured except the explicitly labelled Phase 0 guarded-fringe pair).
STOCK = {"wavelet": 1249, "lift": 278, "splotches": 867, "fringe": 209, "grain_fit": 866}
FAMILIES = {
    "A": {"label": "A · L2 colour edge keep", "gpu_ms": [5, 40], "dispatches": "0 if fused",
          "textures": "None", "control": "Protect color edges, off by default. Test wavelet protection and existing splotch protection together before combining the switches.",
          "risk": "Can preserve coarse colour noise near real edges."},
    "B": {"label": "B · More coarse colour cleanup", "gpu_ms": [0, 10], "dispatches": "0",
          "textures": "None", "control": "Color Smoothness (new), subordinate to Color Noise. Neutral is 1.0×, and a conservative trial default is 1.11×.",
          "risk": "Can thin low-contrast colour or add spill if used without A."},
    "C": {"label": "C · Boost neutrals, taper vivid colour", "gpu_ms": [5, 15], "dispatches": "0 if fused",
          "textures": "Reuse chromaticity guide", "control": "Part of Color Smoothness. No second slider.",
          "risk": "Low-saturation skin and foliage can still be interpreted as noise.",
          "note": "Range includes B. Peak is 1.6×, ramp to 1.0× from 0.06 to 0.24 pooled normalized chroma."},
    "D": {"label": "D · Guided L2–L4 blur + zero-Y/channel bound", "gpu_ms": [15, 75],
          "dispatches": "Replace six separable B3 axes", "textures": "Reuse half/quarter guide and noise",
          "control": "Protect color edges (or advanced Color Detail); keep off pending evidence.",
          "risk": "Can sharpen the transition while retaining broad colour mottles; zero-Y/bounding also changes stress-edge colour."},
    "E": {"label": "E · Quarter-grid variance guide", "gpu_ms": [15, 100],
          "dispatches": "0–3 depending on fusion", "textures": "Quarter-grid scratch, no retained native texture",
          "control": "Test as a Grain Evenness experiment, stock guide by default. Do not tie chroma variance to the live Evenness slider.",
          "risk": "Can shift brightness and grain at shadow/highlight boundaries.",
          "note": "The Phase 1 variant holds Grain Evenness fit fixed to isolate the guide."},
    "F": {"label": "F · Relax midtone Splotches gate", "gpu_ms": [0, 5], "dispatches": "0",
          "textures": "None", "control": "Color Splotches. Stock gate stays default pending a Grade trial.",
          "risk": "Can change skin or coherent tint across boundaries. Stock 97% suppression becomes 50%; structure gate stays."},
    "G": {"label": "G · Guarded fringe repair", "gpu_ms": [280, 420], "dispatches": "Adds native feature/tensor/shoulder work",
          "textures": "Native tile scratch; no new retained endpoint in the Phase 0 implementation",
          "control": "Clean edge fringes. Keep stock on and the alternate recipe opt-in.",
          "risk": "More work for optical rims, not a fix for colour blotches. Still check fine coloured lines.",
          "note": "Advisor estimate only. Phase 0 paired wall-time medians added 115 ms cold Fit, 86 ms first 100%, and 163 ms Amount release. Drag 26.5 → 24.0 fps and release 65 → 66 ms at 30 Hz input; neither recipe painted during the separate 60 Hz stress."},
}
LABELS = {"off": "Off · CPU", "grade": "Grade baseline · GPU", "current": "Current · CPU",
          "A": "A · Edge keep", "B-1.5": "B · 1.5×", "B-1.6": "B · 1.6×", "B-2.0": "B · 1.8σ → 2.0σ",
          "C": "C · Tapered 1.6×", "D": "D · Guided B3", "E": "E · Variance guide",
          "F": "F · Midtone gate", "AB": "A + B", "ABC": "A + B + taper", "ABD": "A + B + D"}
SCREEN = {"grade_mean_DE2000": 1, "grade_p95_DE2000": 3,
          "fine_y_rms_ratio": [.85, 1.15], "skin_mean_DE2000": .8, "skin_p95_DE2000": 1.5}
SUMMARY = OUTPUT / "findings.json"


def read(path, default):
    return json.loads(path.read_text()) if path.exists() else default


def label(key):
    if key in LABELS:
        return LABELS[key]
    base, *extra = key.split("+")
    return LABELS.get(base, base) + "".join(f" + {part}" for part in extra)


def estimate(key):
    base, *extra = key.split("+")
    names = ({"AB": ["A", "B"], "ABC": ["A", "C"], "ABD": ["A", "B", "D"]}
             .get(base, [base[0]])) + extra
    return [sum(FAMILIES[name]["gpu_ms"][i] for name in names) for i in range(2)]


def relpath(target):
    return os.path.relpath(target, OUTPUT)


def cell(row, key, variants):
    if key == "grade":
        f = relpath(row["folder"] / row["file"])
    else:
        f = variants.get(key, {}).get("image")
    w, h = row["sourceRect"][2:]
    desc = escape(label(key))
    if f is None:
        return f'<figure style="--native:{w}px"><figcaption>{desc}</figcaption><p>Not rendered</p></figure>'
    f = escape(f)
    return (f'<figure style="--native:{w}px"><figcaption>{desc}</figcaption>'
            f'<a href="{f}"><img loading="lazy" src="{f}" width="{w}" height="{h}"'
            f' alt="{desc}, {escape(row["subject"])}"></a></figure>')


def row_html(row, variants, columns):
    x, y, w, h = row["sourceRect"]
    info = variants.get("current", {}).get("grade_comparison", {})
    match = ""
    if info:
        mean, tail = info["mean_DE2000"], info["p95_DE2000"]
        match = f" · CPU / Grade ΔE2000 mean {mean:.2f}, p95 {tail:.2f}"
        if mean > SCREEN["grade_mean_DE2000"] or tail > SCREEN["grade_p95_DE2000"]:
            match += " · use CPU columns for relative comparison only"
    if row["zoom"] != 100:
        match += f' · original Grade capture at {row["zoom"]}%'
    rendered = "".join(cell(row, key, variants) for key in columns)
    return (f'<h3>{escape(row["subject"])}</h3><p>Native x {x}, y {y}, {w} × {h} px{match}.'
            f' <a href="{escape(relpath(row["folder"] / row["off"]))}">Real Grade Off</a></p>'
            f'<div class="strip" tabindex="0" aria-label="{escape(row["subject"])} comparisons">{rendered}</div>')


def main():
    photos = read(OUTPUT / "photos.json", {})
    findings = read(SUMMARY, {})
    index = captures()
    keys = list(dict.fromkeys(key for name in photos.values()
                for vs in name["crops"].values() for key in vs if key not in {"off", "current"}))
    extras = list(dict.fromkeys(findings.get("planned_stack_columns", []) + [k for k in keys if k not in LABELS]))
    columns = [*LABELS, *extras]
    sizes = {key: estimate(key) for key in columns if key not in {"off", "grade", "current"}}
    scale = {"A": "wavelet", "B": "wavelet", "C": "wavelet", "D": "wavelet",
             "E": "grain_fit", "F": "splotches", "G": "fringe"}
    families = {key: {**value, "reference_stock_stage": scale[key],
                "estimated_pct_of_reference_stage": [
                    round(x * 100 / STOCK[scale[key]], 2) for x in value["gpu_ms"]]}
                for key, value in FAMILIES.items()}
    records = {}
    for name, data in photos.items():
        for row in index[name]:
            if row["zoom"] <= 100 or row["id"] not in data["crops"]:
                continue
            variants = data["crops"][row["id"]]
            cpu_off = screenshot(OUTPUT / variants["off"]["image"])
            grade_off = screenshot(row["folder"] / row["off"])
            matrix = zoom_registration(cpu_off, grade_off)
            for key, grade in (("off", grade_off), ("current", screenshot(row["folder"] / row["file"]))):
                cpu = screenshot(OUTPUT / variants[key]["image"])
                variants[key]["grade_comparison"] = {
                    **compare(cpu, register_shot(grade, cpu.shape, matrix), zoom=row["zoom"], wide=True),
                    "offset_source_px_from_off": matrix[:, 2].round(4).tolist(),
                }
        calibration_path = OUTPUT / f"control/{name}.json"
        records[name] = {**data, "capture_controls": index[name][0]["controls"],
                         "raw_settings": json.loads(index[name][0]["rawSettings"]),
                         "exposure_ev": index[name][0]["exposure"],
                         "grade_calibration_receipt": relpath(calibration_path) if calibration_path.exists() else None,
                         "coordinates": {r["id"]: {"source_rect_xywh": r["sourceRect"],
            "grade_capture_zoom": r["zoom"], "grade_capture": relpath(r["folder"] / r["file"]),
            "grade_off_capture": relpath(r["folder"] / r["off"])} for r in index[name]}}
    receipt = {"scope": "Offline native scene-linear Clean Grain in production staged CPU default HDR Grade. No app changes.",
               "stage_gpu_ms_phase0": STOCK, "candidates": families, "additional_gpu_ms_estimates": sizes,
               "new_work_per_slider_move_ms_design_target": 0, "screens": SCREEN, "findings": findings,
               "metric_definitions": {
                   "outside_at_4px": "Signed scene-linear sRGB colour axis at 4 native samples outside the Off-registered transition; Y axis for the measured metal gap.",
                   "shadow": "Signed mean scene-Y change on the stock's darkest crop quartile (absolute scene units).",
                   "chroma": "RMS of opponent chroma residuals in an inset: Gaussian 6 minus 27 for broad and input minus Gaussian 1.5 for fine, with reflected crop boundaries.",
                   "skin": "Blur sigma 2 pixels, CIEDE2000 mean/p95 from the registered cheek patch, relative to current CPU.",
                   "vivid": "Baseline-direction projection of blurred chroma in the strongest 15% of stock crop pixels.",
                   "grain": "Scene-Y RMS after subtracting Gaussian sigma 1.5, measured on the same inset.",
               },
               "photos": records}
    (OUTPUT / "metrics.json").write_text(json.dumps(receipt, indent=2, allow_nan=False) + "\n")
    sections = []
    for name, rows in index.items():
        if name not in photos:
            continue
        crops = photos[name]["crops"]
        sections.append(f'<section id="{escape(name)}"><h2>{escape(name)}</h2>' +
            "".join(row_html(r, crops[r["id"]], columns) for r in rows if r["id"] in crops) + "</section>")
    nav = " · ".join(f'<a href="#{escape(name)}">{escape(name)}</a>' for name in index if name in photos)
    cost = "".join(
        f'<tr><th scope="row">{escape(v["label"])}</th><td>{v["gpu_ms"][0]}–{v["gpu_ms"][1]}</td>'
        f'<td>{escape(v["dispatches"])}. {escape(v["textures"])}.</td>'
        f'<td>{escape(v["control"])}</td><td>{escape(v["risk"])} {escape(v.get("note", ""))}</td></tr>'
        for v in FAMILIES.values())
    summary = "".join(f'<p>{escape(t)}</p>' for t in findings.get("summary", []))
    if findings.get("advisor_reconciliation"):
        summary += '<details><summary>Why the guidance results differ</summary>'
        summary += "".join(f'<p>{escape(t)}</p>' for t in findings["advisor_reconciliation"])
        summary += "</details>"
    available = sum("image" in m for name in photos.values()
                    for crop in name["crops"].values() for key, m in crop.items() if key in sizes)
    planned = sum(len(rows) for rows in index.values()) * len(sizes)
    summary += f"<p>Rendered candidate crops {available}/{planned}. A blank cell was not evaluated.</p>"
    missing = ", ".join(name for name in index if name not in photos)
    if missing:
        summary += f'<p>Still missing from this render: {escape(missing)}.</p>'
    token_path = relpath(CODEBASE / "frontend/visual-tokens.css")
    (OUTPUT / "index.html").write_text(f"""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Clean Grain · Offline candidate sheet</title>
<link rel="stylesheet" href="{token_path}">
<style>
body{{margin:0 auto;padding:1rem;max-width:100rem;background:var(--app);color:var(--text);font:var(--font-size-md)/var(--line-height-relaxed) var(--font-body)}}
section{{border-top:1px solid var(--border);margin-block:1.3rem;padding-block-start:.5rem}}
a{{color:var(--accent-strong)}} .strip{{display:flex;gap:1rem;overflow:auto;margin-bottom:1rem;padding-bottom:.7rem}}
figure{{margin:0;flex:0 0 calc(var(--native) * var(--zoom,1) / var(--dpr,1));min-width:7rem}}
figure img{{display:block;width:calc(var(--native) * var(--zoom,1) / var(--dpr,1));height:auto;image-rendering:pixelated}}
figcaption{{font-weight:var(--font-weight-semibold);position:sticky;left:0;margin-bottom:.35rem}}
table{{border-collapse:collapse}}td,th{{text-align:left;vertical-align:top;padding:.4rem;border-bottom:1px solid var(--border)}}
body:has(#double:checked){{--zoom:2}} details{{margin:1rem 0}} h3{{margin-bottom:0}} p{{margin-top:.35rem}}
</style>
<script>
const pixelScale = () => document.documentElement.style.setProperty("--dpr", window.devicePixelRatio || 1);
pixelScale();
window.addEventListener("resize", pixelScale);
</script>
<h1>Clean Grain · Offline candidate sheet</h1>
<p>Look for less colour mottling without grey edges or softer grain. Crops are at natural exposure,
with the exact Phase 0 native rectangles. The CPU columns share the production HDR grade.
The Grade baseline is a real WebGPU screenshot. No app settings or defaults were changed.</p>
{summary}
<p><label><input id="double" type="checkbox"> Inspect at 200%</label> ·
Scroll each strip horizontally. Click a crop to open its original PNG. <a href="metrics.json">Measurements and settings</a> ·
<a href="{relpath(REVIEW / 'baseline/index.html')}">Full Phase 0 Grade page</a></p>
<nav aria-label="Photos">{nav}</nav>
<details><summary>Preparation cost, controls and risks</summary>
<p>Stock 42 MP Fit GPU stage costs in ms were 1,249 wavelet, 278 lift, 867 splotches/guides,
209 fringe and 866 grain fit. Added costs are engineering estimates, not measured GPU deltas.
All proposals prepare endpoints off the drag path. No new filtering on slider moves is proposed.
Color Smoothness would blend prepared chroma endpoints, with zero giving the exact stock endpoint.
Do not keep an extra full-size native image for it. Fit scratch and native tile cache admission need a Phase 2 check.
The 60 Hz drag stall is separate and unresolved in this sheet.</p>
<table><thead><tr><th>Candidate</th><th>Added GPU ms</th><th>Dispatches and textures</th>
<th>Proposed control and default</th><th>Risk</th></tr></thead><tbody>{cost}</tbody></table></details>
{''.join(sections)}
</html>
""", encoding="utf-8")


if __name__ == "__main__":
    main()
