"use strict";

// Build only from verified Grade captures. No screenshot is resized or embedded as base64.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {spots,pngSize} = require("./edge-review.cjs");

// The historical capture set includes A. The current driver writes a
// separate three-variant set without A and must not redefine this gallery.
const variants = [
  ["off","Denoise Off"], ["current","Current Clean Grain"],
  ["a","A · Half-grid color edge keep"], ["g","G · Guarded fringe repair"],
];

const output = path.resolve(__dirname,"../../codebase/output/review/clean-grain-upgrade/edges");
const load = file => JSON.parse(fs.readFileSync(path.join(output,file),"utf8"));
const rows = load("captures.json");
const measures = load("metrics.json");
const tokens = path.resolve(output,"../../../../frontend/visual-tokens.css");
assert.ok(fs.existsSync(tokens),"Missing design tokens");
const labels = Object.fromEntries(variants.map(([key,title])=>[key,title]));
assert.equal(rows.length,spots.length*2*variants.length);
assert.equal(new Set(rows.map(row=>row.file)).size,rows.length);
for (const row of rows) {
  assert.equal(row.physicalScale,2);
  assert.equal(row.exposure,0);
  assert.deepEqual(row.pixels,row.window.map(v=>v*row.physicalScale));
  assert.deepEqual(pngSize(fs.readFileSync(path.join(output,row.file))),row.pixels);
  assert.ok(row.contentScale.every(v=>Math.abs(v-row.zoom/100)<.001));
  assert.ok(row.variant==="off" || row.route==="gpu");
}
const esc = value => String(value).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[ch]);
const lookup = (id,zoom,variant) => {
  const row = rows.find(r=>r.id===id && r.zoom===zoom && r.variant===variant);
  assert.ok(row,`Missing ${id} ${zoom} ${variant}`);
  return row;
};

function comparison(id,zoom,left,right) {
  const a=lookup(id,zoom,left), b=lookup(id,zoom,right);
  assert.deepEqual(a.image,b.image);
  assert.deepEqual(a.viewport,b.viewport);
  const files=rows => rows.map((r,i)=>`<img src="${esc(r.file)}" alt="${esc(r.subject)} · ${esc(labels[r.variant])}" loading="lazy" decoding="async"${i ? ' aria-hidden="true"' : ""}>`).join("");
  return `<figure data-flip data-w="${a.pixels[0]}" data-h="${a.pixels[1]}">
    <figcaption><strong>${zoom}%</strong> · <span aria-live="polite">${esc(labels[left])}</span>
    <span class="files">Full PNGs · <a href="${esc(a.file)}">${esc(labels[left])}</a> · <a href="${esc(b.file)}">${esc(labels[right])}</a></span></figcaption>
    <div class="scroll"><button type="button" class="frame" aria-label="Flip between ${esc(labels[left])} and ${esc(labels[right])}" aria-pressed="false"
      data-left="${esc(labels[left])}" data-right="${esc(labels[right])}" style="--w:${a.pixels[0]/2}px;--h:${a.pixels[1]/2}px">
      ${files([a,b])}</button></div></figure>`;
}
function comparisons(left,right,open) {
  return spots.map(([name,iso,id,subject])=>`<details${id===open ? " open" : ""}>
    <summary>${esc(subject)} · ${esc(name)} · ISO ${iso}</summary>
    ${[100,200].map(zoom=>comparison(id,zoom,left,right)).join("")}</details>`).join("");
}

const logo=measures.find(row=>row.id==="logo");
const haloTable = [["off","Denoise Off"],["current","Current"],["a","A"],["b","B (measurement only)"],["ab","A+B (measurement only)"]]
  .map(([key,label])=>{
    const v=logo.halo[key];
    const [nearest]=logo.logo_bands_excess_over_stock[key];
    return `<tr><th scope="row">${label}</th><td>${v["width_px_at_0.01"]}</td><td>${v.red_at_4px.toFixed(5)}</td><td>${nearest.toFixed(6)}</td></tr>`;
  }).join("");

fs.writeFileSync(path.join(output,"index.html"),`<!doctype html>
<html lang="en" data-theme="modern-dark">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Clean Grain · Edges only</title>
<link rel="stylesheet" href="../../../../frontend/visual-tokens.css">
<style>
body{margin:0;background:var(--app);color:var(--body);font:var(--font-weight-regular) var(--font-size-lg)/var(--line-height-normal) var(--font-body)}
main{margin:auto;padding:24px 16px 64px;max-width:1440px}
h1,h2,h3,strong,summary{color:var(--text)}
h1{font-size:var(--font-size-display);line-height:var(--line-height-tight);margin:4px 0}
h2{font-size:var(--font-size-3xl);margin:0 0 8px}
h3{font-size:var(--font-size-xl);margin:20px 0 4px}
p{max-width:76ch}
a{color:var(--accent-strong)}
nav{display:flex;gap:16px;flex-wrap:wrap}
section{border-top:1px solid var(--border);margin-top:30px;padding-top:20px}
table{border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{border-bottom:1px solid var(--border);padding:6px 12px;text-align:left;vertical-align:top}
tbody th{font-weight:var(--font-weight-medium)}
details{border-top:1px solid var(--border);padding:8px 0}
summary{cursor:pointer;font-weight:var(--font-weight-semibold)}
figure{margin:14px 0 24px}
figcaption{margin-bottom:6px}
.files{color:var(--muted);margin-left:12px;font-size:var(--font-size-sm)}
.scroll{background:var(--viewer);overflow:auto}
.frame{appearance:none;display:grid;grid-template-columns:var(--w);grid-template-rows:var(--h);padding:0;border:0;background:none;cursor:pointer}
.frame:focus-visible{outline:2px solid var(--accent-strong);outline-offset:-2px}
.frame img{grid-area:1/1;display:block;width:var(--w);height:var(--h);max-width:none;max-height:none}
.frame img[aria-hidden="true"]{visibility:hidden}
</style>
<main>
<h1>Clean Grain · Edges only</h1>
<p>Real Grade screenshots on the MacBook Neo, at natural exposure. Each PNG is 2816 × 1588 backing pixels. The gallery maps one PNG pixel to one device pixel, so a frame may scroll on a smaller display.</p>
<p>Open a spot, then click the picture to flip without moving it. With the picture focused, use Space or Enter to flip, or the left and right arrow keys to choose a side. The label above it tells you which recipe is showing.</p>
<nav aria-label="Review sections"><a href="#halo">1. Red halo</a><a href="#problem">2. Off vs current</a><a href="#trials">3. Edge candidates</a></nav>
<section id="halo"><h2>1. What made the red logo halo worse</h2>
<p>B (stronger coarse colour cleanup) reproduced the extra red in A+B. A alone left the surround at stock. B spreads more red into the dark side across the half- and quarter-resolution colour bands. Its spill got stronger, not wider at the measured threshold.</p>
<table><thead><tr><th>Recipe</th><th>Spill reach (source px)</th><th>Red excess at 4 px</th><th>Mean extra red at 2–5 px vs current</th></tr></thead><tbody>${haloTable}</tbody></table>
<p>Scene-linear R−G at a fixed right shoulder, using the same Off reference and a 0.01 red-excess floor for reach. The last column is over the entire perimeter of the glow. B is included as a diagnosis only and is not pictured.</p>
<details open><summary>Red ROG logo · Current vs A</summary>${[100,200].map(z=>comparison("logo",z,"current","a")).join("")}</details>
</section>
<section id="problem"><h2>2. Where Clean Grain changes edges</h2>
<p>Start with the blue S or red logo. Check whether hiding the colored noise also softens the true border or puts color on the dark side. The three lower-ISO photos are the intended-use check.</p>
${comparisons("off","current","s7")}</section>
<section id="trials"><h2>3. One edge candidate at a time</h2>
<p>Both trials are test-only. Neither changes the default recipe. Each pair starts on current Clean Grain.</p>
<h3>${esc(labels.a)}</h3>
<p>Look at the blue S where it meets the gray plate. This is the only edge with a repeatable small gain. The measured transition goes from 8.07 to 6.78 source pixels, but the difference is easier to see at 200%. The adjacent metal 7 and portrait lashes do not have a clear improvement.</p>
${comparisons("current","a","s7")}
<h3>${esc(labels.g)}</h3>
<p>Look just under the white lighthouse light. The purple fringe is visibly weaker even at 100%. G also trims the green fringe along the dark straw. The trade-off is in the neon lettering, where some yellow-green light turns whiter. This is bright-fringe correction, not general sharpening. The red ROG surround does not get worse.</p>
${comparisons("current","g","lighthouse")}
<p>The offline D trial narrowed the blue edge less than A and increased camera-body mottle by 23% in the Phase 1 screen. The offline tangent pass gave no convincing gain. Neither advanced to Grade.</p>
</section>
<p><a href="captures.json">Capture coordinates and dimensions</a> · <a href="metrics.json">Edge and parity measurements</a> · <a href="timings.json">MacBook Neo timing runs</a></p>
</main>
<script>
const cards=[...document.querySelectorAll("[data-flip]")];
function size(card){
  const frame=card.querySelector(".frame"), scroll=card.querySelector(".scroll");
  const dpr=window.devicePixelRatio || 1;
  frame.style.setProperty("--w", Number(card.dataset.w)/dpr+"px");
  frame.style.setProperty("--h", Number(card.dataset.h)/dpr+"px");
  if(scroll.clientWidth && (!card.dataset.centered || card.dataset.dpr!==String(dpr))){
    scroll.scrollLeft=(scroll.scrollWidth-scroll.clientWidth)/2;
    card.dataset.centered="yes";
    card.dataset.dpr=String(dpr);
  }
}
function resize(){cards.forEach(size)}
window.addEventListener("resize",resize);
function listenScale(){
  const media=matchMedia("(resolution: "+window.devicePixelRatio+"dppx)");
  media.addEventListener("change",()=>{resize();listenScale()},{once:true});
}
listenScale();
for(const card of cards){
  const frame=card.querySelector(".frame"), pictures=frame.querySelectorAll("img");
  const set=second=>{
    frame.setAttribute("aria-pressed",String(second));
    pictures[0].setAttribute("aria-hidden",String(second));
    pictures[1].setAttribute("aria-hidden",String(!second));
    card.querySelector("[aria-live]").textContent=second ? frame.dataset.right : frame.dataset.left;
  };
  frame.addEventListener("click",()=>set(frame.getAttribute("aria-pressed")!=="true"));
  frame.addEventListener("keydown",event=>{
    if(event.key!=="ArrowLeft" && event.key!=="ArrowRight") return;
    event.preventDefault();
    set(event.key==="ArrowRight");
  });
}
for(const detail of document.querySelectorAll("details")){
  detail.addEventListener("toggle",()=>{if(detail.open) detail.querySelectorAll("[data-flip]").forEach(size)});
}
resize();
</script>
</html>\n`);
console.log(`Verified ${rows.length} full-device, matched Grade PNGs and wrote ${path.join(output,"index.html")}`);
