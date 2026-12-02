"""Build the offline review from the compact crop and timing receipts."""
import argparse
from html import escape
import json

from .review import OUTPUT

STYLE = """
*{box-sizing:border-box}
body{margin:0;background:var(--app);color:var(--body);font-family:var(--font-body);
font-size:var(--font-size-md);line-height:var(--line-height-normal)}
main{max-width:1230px;margin:auto;padding:clamp(14px,4vw,44px)}
h1,h2,h3{color:var(--text);font-weight:var(--font-weight-medium);margin-bottom:.35em}
h1{font-family:var(--font-title);font-size:var(--font-size-4xl);letter-spacing:var(--tracking-label);margin-top:.15em}
h2{font-size:var(--panel-title-font-size)}
h3{font-size:var(--group-title-font-size)}
a{color:var(--accent-strong)}
.kicker{color:var(--muted);font-family:var(--font-mono);font-size:var(--font-size-xs);
letter-spacing:var(--tracking-label);text-transform:uppercase}
p{max-width:84ch;margin:.5em 0 1em}
.tabs{display:flex;flex-wrap:wrap;gap:4px;border-bottom:1px solid var(--border);margin:24px 0 20px}
.tabs button{appearance:none;background:var(--panel);color:var(--body);border:1px solid var(--border);
border-radius:var(--radius-2) var(--radius-2) 0 0;padding:8px 16px;font-family:var(--font-body);
font-size:var(--tab-font-size);line-height:var(--line-height-normal);cursor:pointer}
.tabs button[aria-selected="true"]{color:var(--text);background:var(--raised);border-bottom:2px solid var(--accent)}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.card{border:1px solid var(--border);background:var(--panel);border-radius:var(--radius-2);
margin:12px 0;padding:12px}
.summary{border-left:2px solid var(--accent);padding-left:12px}
.table-scroll{overflow:auto}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{padding:6px 8px;border-bottom:1px solid var(--hairline);text-align:right}
th:first-child,td:first-child{text-align:left}
th{color:var(--text);font-weight:var(--font-weight-semibold)}
th.num, td.num{white-space:nowrap}
small,.muted{color:var(--muted);font-size:var(--font-size-sm)}
.flag{color:var(--attention)}
.crops{display:grid;grid-template-columns:repeat(var(--columns),minmax(0,1fr));gap:6px;min-width:480px}
.strip{overflow:auto}
figure{margin:0}
figure img{display:block;width:100%;height:auto;image-rendering:pixelated;background:var(--viewer)}
figcaption{padding:4px 0;color:var(--text);font-size:var(--font-size-sm)}
details>summary{cursor:pointer;color:var(--text);margin:8px 0}
"""

SCRIPT = """
const tabs = Array.from(document.querySelectorAll('[role=tab]'));
function select(tab, focus=false){
  for (const t of tabs){
    const active=t===tab;
    t.setAttribute('aria-selected',String(active));
    t.tabIndex=active ? 0 : -1;
    document.getElementById(t.getAttribute('aria-controls')).hidden=!active;
  }
  if(focus) tab.focus();
}
for(const [i,t] of tabs.entries()){
  t.addEventListener('click',()=>select(t));
  t.addEventListener('keydown',e=>{
    const n={ArrowLeft:(i-1+tabs.length)%tabs.length,ArrowRight:(i+1)%tabs.length,Home:0,End:tabs.length-1}[e.key];
    if(n!==undefined){e.preventDefault();select(tabs[n],true);}
  });
}
"""


def _table(headers, rows):
    def row(tag, items):
        return "<tr>" + "".join(f"<{tag}>{x}</{tag}>" for x in items) + "</tr>"
    return ('<div class="table-scroll"><table><thead>' + row("th", headers) + "</thead><tbody>"
            + "".join(row("td", x) for x in rows) + "</tbody></table></div>")


def _imgs(items):
    blocks = []
    for i in items:
        label, src = escape(i["label"]), escape(i["path"])
        blocks.append(f'<figure><a href="{src}" title="Open {label} at native pixels"><img loading="lazy" '
                      f'src="{src}" width="{i["width"]}" height="{i["height"]}" alt="{label} crop"></a>'
                      f'<figcaption>{label}</figcaption></figure>')
    return f'<div class="strip"><div class="crops" style="--columns:{len(blocks)}">' + "".join(blocks) + "</div></div>"


def _number(n, limit=None):
    s = f"{n:.3f}"
    return f'<span class="flag" title="Outside the proposed screen">{s}</span>' if limit is not None and n > limit else s


def _quality(q, screen):
    return [_number(q[m][k], screen[m][k]) for m in ("dE00", "dEITP") for k in ("mean", "p99")]


Q_HEAD = ["SDR mean", "SDR p99", "HDR mean", "HDR p99"]


def _outlier(row, screen):
    return any(row["quality"][m][k] > limit for m in ("dE00", "dEITP") for k, limit in screen[m].items())


def _visual_section(kind, photos, screen):
    rows = [(name, row) for name, p in photos.items() for row in p[kind]]
    outside = sum(_outlier(row, screen) for _, row in rows)
    content = [f"<p>{len(rows)-outside} of {len(rows)} crop recipes meet all four proposed screens. "
               "Amber cells miss a screen. The heatmap shows the largest absolute SDR RGB channel change ×5, not ΔE.</p>"]
    content.append(_table(["Crop / recipe", *Q_HEAD] + (["Mask mean / p99"] if kind == "hsl" else []), (
        [f'<a href="#{kind}-{i}">{escape(name)} · {escape(row["title"])}</a>',
         *_quality(row["quality"], screen),
         *([f'{row["quality"]["mask_abs"]["mean"]:.3f} / {row["quality"]["mask_abs"]["p99"]:.3f}']
           if kind == "hsl" else [])] for i, (name, row) in enumerate(rows))))
    for i, (name, row) in enumerate(rows):
        content.append(f'<article class="card" id="{kind}-{i}"><h3>{escape(row["title"])}</h3>'
                       f'<p class="muted">{escape(name)} · view lift {row.get("display_lift_ev",0):+g} EV · '
                       f'native crop {escape(str(row["rect_sensor"]))}</p>'
                       f'{_imgs(row["images"])}</article>')
    return "".join(content)


def _grain_section(photos, screen):
    labels = ("Off", "Current Clean Grain", "Variant A", "Variant B")
    content = ["<p><b>Variant A</b> is the split-resolution, similar-look candidate. The 10× figure is a speed "
               "target, not a like-for-like app result. <b>Variant B</b> adds coarse spatial colour equalisation "
               "and a flatter noise envelope. Both retain the user-controlled brightness denoise before colour cleanup.</p>",
               "<h3>Marked-spot clearance</h3><p>Steve’s fixed coordinates are primary. A site is counted only "
               "if Off is above twice its local chroma-grain level, and is cleared when it drops below that same "
               "fixed threshold. The historical check uses a one-time ±2 px peak search anchored to Current.</p>"]
    content.append(_table(["Photo / protocol", "All marks", "Visible in Off", *labels], (
        [f"{name} · {method}", p["spots"]["total_marks"], p["spots"][key]["cohort"],
         *(p["spots"][key]["cleared"][k] for k in labels)]
        for name, p in photos.items() if p["spots"] for key, method in (("fixed", "fixed"), ("peak", "historic peak")))))
    content.append("<p>Flat-grain similarity screen · Y RMS within 15% and estimated wavelength within 10% "
                   "of Current. The relative peak, point contrast and colour measurements below use Off as 100%.</p>")
    for name, p in photos.items():
        for row in p["grain"]:
            content.append(f'<article class="card"><h3>{escape(row["title"])}</h3>'
                           f'<p class="muted">{escape(name)} · view lift {row["display_lift_ev"]:+g} EV · '
                           f'native crop {escape(str(row["rect_sensor"]))}</p>{_imgs(row["images"])}')
            content.append(_table(["Version", "Y grain RMS", "Wavelength px", "8–32px chroma RMS",
                                   "Bright Y % of Off", "Point contrast %", "Colour RMS %", "New negative channels"], (
                [label, f'{g["luma_grain_rms"]:.5g}', f'{g["wavelength_px"]:.2f}', f'{g["chroma_8_32_rms"]:.5g}',
                 *([f'{s[k]:.2f}' for k in ("peak_y_pct", "point_contrast_pct", "colour_rms_pct")] + [s["new_negative"]]
                   if (s := row["safety"].get(label)) else ["—"]*4)]
                for label, g in row["grain"].items())))
            content.append('<details><summary>Differences ×5, ΔE and brightness checks</summary>'
                           +_imgs(row["diff"])
                           +_table(["Variant", *Q_HEAD, "Max colour-only scene Y change", "Outside f32 roundoff",
                                    "Non-bit-identical Y"], (
                               [label, *_quality(q, screen), f'{row["invariants"][label]["y_error"]:.3g}',
                                *[row["invariants"][label][key] for key in ("y_beyond_roundoff", "y_nonidentical")]]
                               for label, q in row["quality"].items()))+"</details></article>")
    return "".join(content)


def _speed(gpu, evidence, seam):
    s = ["<h2>Standalone GPU time</h2>"]
    if not gpu:
        return "".join(s) + "<p>GPU receipt not present. Offline crop evidence is available in the other tabs.</p>"
    s.append(f'<p class="summary">MacBook Neo · {escape(gpu["hardware"])} · {escape(gpu["adapter"]["architecture"])} · '
             f'Chromium {escape(gpu["chromium"])}. Warm GPU submit-to-completion wall time, '
             'five repeats per workload. This is not time from an edit to seeing the result in the app.</p>')
    baselines = {"Grain 42 MP":"5,240 ms · existing full-route median",
                 "Base + HSL + Detail 124% viewport":"354 ms · Phase 0 live frame interval"}
    s.append(_table(["Workload", "Warm median ms", "Min–max ms", "Peak allocated MiB", "Historical reference"], [
        [escape(r["name"]), f'<strong>{r["medianMs"]:.1f}</strong>', f'{r["minMs"]:.1f}–{r["maxMs"]:.1f}',
         f'{r["peakBytes"]/2**20:.1f}', baselines.get(r["name"], "+137 ms · Phase 0 HSL increment"
                                                   if r["name"].startswith("HSL") else "—")]
        for r in gpu["results"]]))
    s.append("""<p>The viewport is a 1920 × 1080 native workload proxy for 124% zoom and includes one offscreen
SDR draw. The 42 MP run streams 56 haloed tiles from mirrored curated source pixels. It does not retain or
read back a full output frame. Detail blurs a cached whole-photo 1/8 log-luma field for 1.2% and 3% Clarity.
Combined uses a simplified Base pass and the already prepared source Tier-F field, not a graded,
recomputed full-frame field. Timings omit startup, pipeline setup, command encoding, source transfer,
readback, transport and app scheduling. Peak values sum this probe’s live buffers and texture payload bytes,
not driver overhead or total app footprint. Budgets are 2 GiB GPU and 4.0 GB app.</p>
<h2>How to read the crop checks</h2>
<p>These are offline RAW comparisons to the current CPU references. The timed WGSL uses approximate kernels
and was checked for GPU execution and meaningful output, not pixel parity with the offline candidates. SDR
uses ΔE 2000, HDR uses ΔE ITP with a fixed 203-nit anchor and 1,000-nit shoulder. Proposed screens are SDR
mean ≤0.5 and p99 ≤2, HDR mean ≤1 and p99 ≤4. These are research screens, not shipping tolerances.</p>
<p><b>Open</b> · DSC09738.ARW is not in the curated folder. The foliage edge and red lettering are proxies,
not a substitute for examining that specific petal.</p>""")
    photos = evidence["photos"].values()
    screen = evidence["screen"]
    invariants = [value for p in photos for r in p["grain"] for value in r["invariants"].values()]
    missed = []
    for kind in ("hsl", "detail"):
        rows = [r for p in photos for r in p[kind]]
        missed.append(f'{kind.upper() if kind == "hsl" else "Detail"} {sum(_outlier(r, screen) for r in rows)}/{len(rows)}')
    s.append(f'<p><b>Quality limits</b> · Clean Grain introduced {sum(r["new_negative"] for r in invariants)} new '
             f'negative channels in the evaluated windows. Colour-only Y stayed within float32 roundoff '
             f'(max {max(r["y_error"] for r in invariants):.3g}), not bit-identical. The dark-flat grain does not '
             f'match Current. Rows outside a colour screen · {", ".join(missed)}. No shipping approval.</p>')
    if evidence["missing"] != ["DSC09738.ARW"]:
        s.append("<p>Additional missing RAW: " + escape(", ".join(evidence["missing"][1:])) + ".</p>")
    if seam:
        s.append("<h3>Offline tile-overlap check</h3>" +
                 _table(["Candidate", "Max scene-linear RGB difference"], [
                     [escape(name), f"{value:.3g}"] for name, value in seam.items()]))
    s.append('<p class="muted">Receipts · <a href="gpu.json">GPU samples</a> · '
             '<a href="visual.json">crop metrics and individual marked sites</a></p>')
    return "".join(s)


def write(folder=OUTPUT):
    def read(name, *, required=True):
        path = folder / name
        return json.loads(path.read_text(encoding="utf-8")) if required or path.is_file() else None
    receipt = read("visual.json")
    gpu = read("gpu.json", required=False)
    seam = read("seams.json", required=False)
    photos, screen = receipt["photos"], receipt["screen"]
    tabs = [("speed", "Speed Summary", _speed(gpu, receipt, seam)),
            ("grain", "Clean Grain", _grain_section(photos, screen)),
            ("hsl", "HSL", _visual_section("hsl", photos, screen)),
            ("detail", "Detail", _visual_section("detail", photos, screen))]
    nav, panels = [], []
    for i, (key, label, body) in enumerate(tabs):
        nav.append(f'<button id="tab-{key}" role="tab" aria-controls="panel-{key}" aria-selected="{str(i==0).lower()}" '
                   f'tabindex="{0 if i==0 else -1}">{label}</button>')
        panels.append(f'<section id="panel-{key}" role="tabpanel" tabindex="0" aria-labelledby="tab-{key}"'
                      f'{" hidden" if i else ""}>{body}</section>')
    (folder / "index.html").write_text(
        '<!doctype html><html lang="en" data-theme="modern-dark"><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        '<title>Unified multiscale Grade · Phase 1</title>'
        '<link rel="stylesheet" href="../../frontend/visual-tokens.css">'
        f'<style>{STYLE}</style><main><header><div class="kicker">HDR Finisher · 02 December 2026 · Research only</div>'
        '<h1>Unified multiscale Grade</h1><p>Phase 1 · Native crop comparisons and standalone MacBook Neo GPU workloads</p>'
        f'</header><div class="tabs" role="tablist" aria-label="Review sections">{"".join(nav)}</div>'
        f'{"".join(panels)}</main><script>{SCRIPT}</script></html>\n', encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    write()
