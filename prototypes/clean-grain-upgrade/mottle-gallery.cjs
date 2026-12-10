"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {pngSize} = require("./edge-review.cjs");
const stronger = process.argv.includes("--mottle2");
const {spots,variants} = require("./mottle-review.cjs").recipe(stronger);
const output = path.resolve(__dirname,"../../codebase/output/review/clean-grain-upgrade",stronger ? "mottle2" : "mottle");
const rows = JSON.parse(fs.readFileSync(path.join(output,"captures.json")));
const previousCN = !stronger ? [] : [
  ["cg13-before","Approved CN (92538414)"],
  ["cg12-before","CN before cg-12"],
].flatMap(([folder,label])=>{
  const receipt=path.join(output,folder,"captures.json");
  if (!fs.existsSync(receipt)) return [];
  const rows=JSON.parse(fs.readFileSync(receipt)).filter(row=>row.variant==="cn");
  return [{folder,label,byFile:new Map(rows.map(row=>[row.file,row]))}];
});
const speedReview = previousCN.some(({folder})=>folder==="cg13-before");
const followupLinks = stronger ? [
  ["cn-cg13-crops.json","CN speedup vs approved CN"],
  ["cn-cg13-timings.json","CN speedup timings"],
  ["cn-cg12-crops.json","CN changes from fc9041a1"],
  ["cn-cg12-timings.json","CN subtractive cleanup timings"],
  ["cn-shadow-colour.json","CN shadow-colour measurements"],
  ["cn-shadow-timings.json","CN shadow fix timings"],
  ["cn-seams.json","CN seam and colour measurements"],
  ["cn-seam-timings.json","CN seam fix timings"],
  ["cn-lettering.json","Earlier CN lettering measurements"],
  ["cn-letter-timings.json","Earlier CN lettering timings"],
].filter(([file])=>fs.existsSync(path.join(output,file)))
  .map(([file,label])=>` · <a href="${file}">${label}</a>`).join("") : "";

assert.equal(rows.length,spots.length*2*variants.length);
assert.equal(new Set(rows.map(row=>row.file)).size,rows.length);
for (const row of rows) {
  assert.equal(row.route,"gpu");
  assert.equal(row.exposure,0);
  assert.equal(row.physicalScale,2);
  assert.deepEqual(row.pixels,[2816,1588]);
  assert.deepEqual(pngSize(fs.readFileSync(path.join(output,row.file))),row.pixels);
  assert.ok(row.contentScale.every(v=>Math.abs(v-row.zoom/100)<.001));
}

function comparison(id,zoom) {
  const captures = variants.map(([variant,label])=>{
    const row=rows.find(r=>r.id===id && r.zoom===zoom && r.variant===variant);
    assert.ok(row,`Missing ${id} ${zoom} ${variant}`);
    return {...row,label};
  });
  const candidate = captures.at(-1);
  for (const {folder,label,byFile} of previousCN) {
    const baseline = byFile.get(candidate.file);
    assert.ok(baseline,`Missing ${label} ${id} ${zoom}`);
    const file = `${folder}/${baseline.file}`;
    assert.deepEqual(pngSize(fs.readFileSync(path.join(output,file))),candidate.pixels);
    captures.push({...baseline,file,label});
  }
  const [first,...others]=captures;
  for (const row of others) {
    assert.deepEqual(row.image,first.image);
    assert.deepEqual(row.viewport,first.viewport);
  }
  return `<figure data-flip data-w="${first.pixels[0]}" data-h="${first.pixels[1]}">
    <figcaption>${zoom}% · <strong aria-live="polite">${first.label}</strong>
    <span class="files">${captures.map(({file,label})=>`<a href="${file}">${label} PNG</a>`).join(" · ")}</span></figcaption>
    <div class="scroll"><button class="frame" type="button" aria-label="Cycle Grade recipes">
      ${captures.map(({file,subject,label},i)=>`<img src="${file}" alt="${subject} · ${label}" data-label="${label}" loading="lazy" decoding="async" aria-hidden="${Boolean(i)}">`).join("")}
    </button></div></figure>`;
}

fs.writeFileSync(path.join(output,"index.html"),`<!doctype html>
<html lang="en" data-theme="modern-dark">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Clean Grain · Colour mottle</title>
<link rel="stylesheet" href="../../../../frontend/visual-tokens.css">
<style>
body{margin:0;background:var(--app);color:var(--body);font:var(--font-weight-regular) var(--font-size-lg)/var(--line-height-normal) var(--font-body)}
main{margin:auto;padding:24px 16px 64px;max-width:1440px}
h1,strong,summary{color:var(--text)}
h1{font-size:var(--font-size-display);line-height:var(--line-height-tight);margin:4px 0}
p{max-width:76ch}
details{border-top:1px solid var(--border);padding:8px 0}
summary{cursor:pointer;font-weight:var(--font-weight-semibold)}
figure{margin:14px 0 24px}
figcaption{margin-bottom:6px}
a{color:var(--accent-strong)}
.files{color:var(--muted);margin-left:12px;font-size:var(--font-size-sm)}
.scroll{background:var(--viewer);overflow:auto}
.frame{appearance:none;display:grid;grid-template-columns:var(--w);grid-template-rows:var(--h);padding:0;border:0;background:none;cursor:pointer}
.frame:focus-visible{outline:2px solid var(--accent-strong);outline-offset:-2px}
.frame img{grid-area:1/1;display:block;width:var(--w);height:var(--h);max-width:none;max-height:none}
.frame img[aria-hidden="true"]{visibility:hidden}
</style>
<main>
<h1>Clean Grain · Colour mottle</h1>
<p>Look for green and purple clouds on the chair, table and camera body. Check the near-black around the T*, the blue S ring and the top-right earbud rim above the ROG logo.</p>
<p>Click the picture to cycle ${[...variants.map(([,label])=>label),...previousCN.map(({label})=>label)].join(" → ")}. With the picture focused, use Left and Right to move back or forward. Each flip holds the same Grade framing.</p>
${speedReview ? "<p>Steve approved the subtractive CN look. The faster candidate keeps that look and uses a chair check against Current. The approved frame is available in the flip.</p>"
  : previousCN.length ? "<p>The newer CN candidate clears the two marked artefacts. The hard chroma limit still conflicts with the older chair warmth and flat-patch checks.</p>" : ""}
<p>Real Grade screenshots at natural exposure on the MacBook Neo. The full 2816 × 1588 PNGs are displayed at one PNG pixel per device pixel. A frame can scroll on a smaller display. ${stronger ? "AW and CN are test-only. Each changes" : "Broad Mottle is test-only and changes"} the full-strength Color Splotches result. Neither the default nor the delivery recipe changed.</p>
${spots.map(([name,iso,id,subject])=>`<details${id==="chair" ? " open" : ""}><summary>${subject} · ${name} · ISO ${iso}</summary>
${[100,200].map(zoom=>comparison(id,zoom)).join("")}</details>`).join("")}
<p><a href="captures.json">Capture coordinates</a> · <a href="cpu-screen.json">CPU head-to-head</a> · <a href="parity.json">CPU/GPU parity</a> · <a href="timings.json">MacBook Neo timings</a>${stronger && fs.existsSync(path.join(output,"cn-guard-timings.json")) ? ' · <a href="cn-guard-timings.json">CN earbud fix timings</a>' : ""}${followupLinks}</p>
</main>
<script>
const cards=[...document.querySelectorAll("[data-flip]")];
function size(card){
  const frame=card.querySelector(".frame"), scroll=card.querySelector(".scroll");
  const dpr=window.devicePixelRatio || 1;
  frame.style.setProperty("--w", Number(card.dataset.w)/dpr+"px");
  frame.style.setProperty("--h", Number(card.dataset.h)/dpr+"px");
  if(scroll.clientWidth && card.dataset.dpr!==String(dpr)){
    scroll.scrollLeft=(scroll.scrollWidth-scroll.clientWidth)/2;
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
for (const card of cards) {
  const frame=card.querySelector(".frame"), pictures=[...frame.querySelectorAll("img")];
  let index=0;
  const step=delta=>{
    index=(index+pictures.length+delta)%pictures.length;
    pictures.forEach((image,i)=>image.setAttribute("aria-hidden",String(i!==index)));
    card.querySelector("[aria-live]").textContent=pictures[index].dataset.label;
  };
  frame.addEventListener("click",()=>step(1));
  frame.addEventListener("keydown",event=>{
    if(event.key!=="ArrowLeft" && event.key!=="ArrowRight") return;
    event.preventDefault();
    step(event.key==="ArrowRight" ? 1 : -1);
  });
}
for (const detail of document.querySelectorAll("details")) {
  detail.addEventListener("toggle",()=>{if(detail.open) detail.querySelectorAll("[data-flip]").forEach(size)});
}
resize();
</script>
</html>\n`);
console.log(`Verified ${rows.length} full-device matched Grade PNGs.`);
