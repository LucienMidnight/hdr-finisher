"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { getRows } = require("./phase2-parity.cjs");

const spots = [
  ["DSC00512.ARW", 6400, "logo", "Red ROG logo", 2470, 1970],
  ["DSC00786.ARW", 12800, "s7", "Blue S and metal 7", 5043, 2400],
  ["DSC05622.ARW", 10000, "eye", "Eye and lashes", 4450, 1547],
  ["P7310465.ORF", 640, "lighthouse", "Lighthouse light and violet rim", .365, .33],
  ["DSC00264.ARW", 800, "straw", "Dark straw against the lit window", .46, .29],
  ["DSC01212.ARW", 800, "star", "Neon lettering", .46, .26],
];
const variants = [
  ["off","Denoise Off",0,false],
  ["current","Current Clean Grain",0,false],
  ["a","A · Half-grid color edge keep",1,false],
  ["g","G · Guarded fringe repair",0,true],
];
const timingVariants = variants.slice(1);

function pngSize(png) {
  assert.equal(png.toString("ascii",12,16),"IHDR");
  return [png.readUInt32BE(16),png.readUInt32BE(20)];
}

async function capture(page, output, spot, variant, zoom) {
  const [name,iso,id,subject] = spot;
  const info = await page.evaluate(() => {
    const v = els.dropzone;
    const image = activePreviewElement().getBoundingClientRect();
    const {width,height} = state.session.source;
    const f = state.acceptedPresentation;
    const d = devicePixelRatio;
    return {
      zoom:state.zoomPercent, window:[innerWidth,innerHeight], physicalScale:d,
      sourceSize:[width,height], route:f.grainRoute?.route || f.transport,
      exposure:state.adjustments.hdr.exposure, acceptedRegion:f.region,
      viewport:[v.scrollLeft,v.scrollTop, v.clientWidth,v.clientHeight],
      image:[image.left,image.top,image.width,image.height],
      contentScale:[image.width*d/width,image.height*d/height]
    };
  });
  assert.equal(info.exposure,0);
  assert.equal(info.zoom,zoom);
  assert.equal(info.physicalScale,2,"Capture on a 2× Retina display");
  assert.ok(info.contentScale.every(v => Math.abs(v-zoom/100) < .001),JSON.stringify(info));
  const file = `${path.parse(name).name}-${id}-${zoom}-${variant}.png`;
  const png = await page.screenshot({scale:"device",
    style:".grade-preview-navigator,.zoom-nav,.navigation-thumbnail,.overview-panel,#navigation-thumbnail,#zoom-overview,#navigation-thumb {visibility:hidden !important}"});
  const pixels = pngSize(png);
  assert.deepEqual(pixels,info.window.map(n => n*info.physicalScale),
    "PNG must contain the entire Grade window at native backing resolution");
  fs.writeFileSync(path.join(output,file),png);
  return {name,iso,id,subject,variant,file,pixels,...info};
}

async function readback(page, output, python, spot, frame) {
  const [name,,id,,x,y] = spot;
  const {sourceSize:[w,h]} = frame;
  const cx = x < 1 ? x*w : x, cy = y < 1 ? y*h : y;
  const crop = {id,sourceRect:[Math.round(cx-80),Math.round(cy-80),160,160]};
  const recipes = variants.slice(1).map(([key,,mask,guarded]) => [key,mask,guarded]);
  // B and A+B are numeric logo ablations only. Never capture, display or save
  // their render as a picture. The readback is discarded with the other scratch.
  if (id === "logo") recipes.push(["b",2,false],["ab",3,false]);
  const {images,...meta} = await getRows(page,crop,recipes);
  const directory = fs.mkdtempSync(path.join(output,"readback-"));
  try {
    for (const [key,bytes] of Object.entries(images)) {
      fs.writeFileSync(path.join(directory,key+".rgba16f"),Buffer.from(bytes,"base64"));
    }
    const metaPath = path.join(directory,"meta.json");
    fs.writeFileSync(metaPath,JSON.stringify({...meta,id,name,recipes:recipes.map(([key])=>key)}));
    return JSON.parse(execFileSync(python,[path.join(__dirname,"edge_metrics.py"),metaPath],{encoding:"utf8"}));
  } finally { fs.rmSync(directory,{recursive:true,force:true}); }
}

async function run({page,output,only,python,openPhoto,ready,frame,expectedClean}) {
  assert.ok(!only || spots.some(([name])=>name === only),`Unknown edge photo ${only}`);
  const receipt = (name) => path.join(output,name);
  const load = (name) => only && fs.existsSync(receipt(name))
    ? JSON.parse(fs.readFileSync(receipt(name))).filter(row=>row.name !== only) : [];
  const rows = load("captures.json");
  const scores = load("metrics.json");
  const save = (name, data) => fs.writeFileSync(receipt(name),JSON.stringify(data,null,2)+"\n");
  for (const spot of spots) {
    const [name,,id,,x,y] = spot;
    if (only && name !== only) continue;
    await openPhoto(page,name);
    for (const [variant,,upgrade,guarded] of variants) {
      const active = variant !== "off";
      await page.evaluate(async ({guarded,upgrade,active}) => {
        setZoomMode("fit");
        if (state.denoise.enabled) await setDenoiseEnabled(false);
        window.hdrFinisherCleanGrainGuardedFringes = guarded;
        window.hdrFinisherCleanGrainUpgrade = upgrade;
        if (active) {
          await setDenoiseEnabled(true);
          const controls = state.gpuPreview.denoiseSourceSelector?.controls;
          if (Boolean(controls?.guardedFringes) !== guarded || (controls?.cleanGrainUpgrade || 0) !== upgrade) {
            invalidatePreview(state.currentView,{markDirty:false});
            await recalculateDenoise(state.currentView,{force:true});
          }
        }
      },{guarded,upgrade,active});
      const options = active ? expectedClean(guarded,upgrade) : {};
      await ready(page,{zoom:"fit",...options});
      for (const zoom of [100,200]) {
        await frame(page,[id,zoom,x,y],x<1);
        await ready(page,{zoom,...options});
        const row = await capture(page,output,spot,variant,zoom);
        const off = rows.find(r=>r.id===id && r.zoom===zoom && r.variant==="off");
        assert.deepEqual(row.image,off?.image ?? row.image,`${id} ${zoom}% image moved`);
        assert.deepEqual(row.viewport,off?.viewport ?? row.viewport,`${id} ${zoom}% pan moved`);
        rows.push(row);
        save("captures.json",rows);
        if (variant === "current" && zoom === 100) {
          const result=await readback(page,output,python,spot,row);
          scores.push(result);
          save("metrics.json",scores);
          console.log(name, JSON.stringify(result));
        }
      }
      console.log(name,variant,"100% and 200%,",rows.at(-1).pixels.join(" × "),"device pixels");
    }
  }
  const measured = scores.filter(row=>!only || row.name===only);
  for (const row of measured) for (const [variant,v] of Object.entries(row.parity)) {
    assert.ok(v.mean < 1 && v.p99 < 3,`${row.name}/${variant}: ${JSON.stringify(v)}`);
  }
}

module.exports = {run,spots,variants,timingVariants,pngSize};
