"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { pythonExecutable } = require("../tools/lib/platform.cjs");
const { chromium } = require("playwright");
const reusePhoto = require("./helpers/reuse-test-photo.cjs");

const reference = path.resolve(process.env.HDR_FINISHER_STEP35_CAPTURES ||
  path.join(__dirname, "../output/review/high-iso-denoise/step35"));
const baseline = process.argv.includes("--clean-grain-baseline");
const output = path.resolve(__dirname, baseline ? "../output/review/clean-grain-upgrade/baseline"
  : "../output/review/high-iso-denoise/step35b/grade");
const wait = { timeout: 120000 };
const only = process.argv.find(arg => arg.startsWith("--photo="))?.slice(8);
const trial = process.argv.includes("--clean-grain-trial");
const shots = [
  ["DSC00512.ARW", ["logo",394,2470,1970,720,570]],
  ["DSC00786.ARW", ["S7",519,5043,2400,1580,760]],
  ["P7310465.ORF", ["lighthouse",260,1652,1174,890,700]],
];

function ready(page, { method = null, zoom = null, after = -1, cleanFringes = true, guarded = false } = {}) {
  return page.waitForFunction(({method,zoom,after,cleanFringes,guarded}) => {
    const runtime = state.denoiseRuntime[state.currentView];
    if (method && (runtime.error || runtime.microBackup)) throw Error(runtime.error || "GPU fell back to CPU");
    const f = state.acceptedPresentation;
    if (!f?.exact || f.sessionId !== state.session?.session_id || f.generation <= after || !previewIdleNow() || !presentationCoversView(state.currentView,f)) return false;
    if (zoom === "fit" && state.zoomMode !== "fit") return false;
    if (typeof zoom === "number" && (state.zoomMode !== "custom" || state.zoomPercent !== zoom || !els.previewCanvas.hdrFrameRegion)) return false;
    if (!method) return viewerState().status === "ready" && !f.denoiseEnabled;
    if (f.grainRoute?.method === method && f.grainRoute.route === "cpu") {
      throw Error(`GPU fell back to CPU: ${f.grainRoute.reason || f.fallbackReason || "unknown reason"}`);
    }
    if (f.grainRoute?.method !== method || f.grainRoute.route !== "gpu") return false;
    const selector = state.gpuPreview.denoiseSourceSelector;
    if (selector.controls.cleanFringes !== cleanFringes) return false;
    return method === "high_iso" ? selector.controls.highIsoColor === 1
      : Boolean(selector.controls.guardedFringes) === guarded;
  }, {method,zoom,after,cleanFringes,guarded}, wait).catch(async error => {
    const details = await page.evaluate(() => ({ zoom:state.zoomPercent, held:Boolean(pendingCustomZoom()),
      status:state.denoiseRuntime[state.currentView]?.status, accepted:state.acceptedPresentation,
      controls:state.gpuPreview?.denoiseSourceSelector?.controls }));
    console.error("Grade frame did not match",JSON.stringify({method,zoom,after,cleanFringes,guarded,details}));
    throw error;
  });
}

async function frame(page, [,zoom,x,y], fractions = false) {
  await page.evaluate(zoom => setCustomZoom(zoom),zoom);
  // A jump between sharp regions may first hold the old viewport. Let the
  // zoom mount before panning so the pan cannot cancel the held request.
  await page.waitForFunction(zoom => state.zoomMode === "custom" && state.zoomPercent === zoom
    && !pendingCustomZoom(),zoom,wait);
  return page.evaluate(async ([x,y,fractions]) => {
    const {width,height} = state.session.source, view = els.dropzone;
    if (fractions) { x *= width; y *= height; }
    const v = view.getBoundingClientRect();
    const r = activePreviewElement().getBoundingClientRect();
    view.scrollLeft += r.left+x*r.width/width-v.left-view.clientWidth/2;
    view.scrollTop += r.top+y*r.height/height-v.top-view.clientHeight/2;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  },[x,y,fractions]);
}

async function screenshot(page, shot, label, rows, compareApproved) {
  const [id,zoom,,,width,height] = shot;
  const info = await page.evaluate(([width,height]) => {
    const v = els.dropzone, r = v.getBoundingClientRect();
    const d = devicePixelRatio;
    const w = Math.min(Math.floor(v.clientWidth)-8, Math.floor(width/d));
    const h = Math.min(Math.floor(v.clientHeight)-8, Math.floor(height/d));
    const x = Math.floor(r.left+(v.clientWidth-w)/2);
    const y = Math.floor(r.top+(v.clientHeight-h)/2);
    const f = state.acceptedPresentation;
    return { clip:{x,y,width:w,height:h}, zoom:state.zoomPercent, region:f.region,
      physicalScale:d, generation:f.generation, lane:state.currentView, exposure:state.adjustments.hdr.exposure,
      window:[innerWidth,innerHeight], route:f.grainRoute, lens:state.editDocument.source.raw_import_settings.lens.mode,
      lensApplied:state.session.metadata.extra?.lens_correction?.applied,
      viewport:[v.scrollLeft,v.scrollTop] };
  },[width,height]);
  assert.equal(info.zoom,zoom);
  const key = id + "-" + label;
  const file = path.join(output,key + ".png");
  await page.screenshot({path:file,clip:info.clip,
    style:".grade-preview-navigator,.zoom-nav,.navigation-thumbnail,.overview-panel,#navigation-thumbnail,#zoom-overview {visibility:hidden !important}"});
  rows.push({ id, label, file, ...info });
  if (!compareApproved) return file;
  const expected = path.join(reference, key + ".png");
  if (!fs.readFileSync(file).equals(fs.readFileSync(expected))) {
    execFileSync(pythonExecutable(), ["-c", `
import colour, cv2, sys
import numpy as np
actual, expected = (cv2.imread(path, cv2.IMREAD_COLOR) for path in sys.argv[1:])
assert actual.shape == expected.shape
def lab(bgr):
    return colour.XYZ_to_Lab(colour.sRGB_to_XYZ(bgr[..., ::-1] / 255.))
delta = colour.delta_E(lab(actual), lab(expected), method="CIE 2000")
mean, tail = delta.mean(), np.percentile(delta, 99.9)
print(f"{sys.argv[1]}: ΔE 2000 mean {mean:.6f}, p99.9 {tail:.6f}, max {delta.max():.6f}")
# Keep the tail below one just-noticeable difference without treating
# 8-bit display rounding on a few pixels as a change to the recipe.
assert mean < .01 and tail < 1, "Grade crop differs from the approved Step 35 look"
`, file, expected], { stdio: "inherit" });
  }
  console.log(key, "matches the Step 35 look");
  return file;
}

const baselinePhotos = [
  ["A7R00619.ARW", 500, [["oak-sky","Backlit oak against sky",100,.54,.36], ["cloud","Flat cloud",100,.77,.33]]],
  ["P7310465.ORF", 640, [["lighthouse","Lighthouse light and violet rim",100,.365,.33], ["night-sky","Dark blue sky",100,.68,.43]]],
  ["DSC00264.ARW", 800, [["straw","Dark straw against the lit window",100,.46,.29], ["glass","Shadow and colour in the glass",100,.58,.68]]],
  ["DSC01212.ARW", 800, [["star","High-contrast neon lettering",100,.46,.26], ["shadow","Shadow on the steps",100,.48,.75]]],
  ["P1010004.ORF", 800, [["tissue","White tissue against the background",100,.52,.24], ["box","Flat side of the tissue box",100,.73,.59]]],
  ["DSC08360.ARW", 1000, [["skyline","Branch and land against the sky",100,.23,.83], ["stars","Star field and dark sky",100,.57,.45]]],
  ["IMG_0790.CR2", 3200, [["flame","Flame edge against dark air",100,.56,.13], ["dark-air","Flat dark air next to the fire",100,.78,.23]]],
  ["DSCF6495.RAF", 3200, [["moulding","Moulding at the bright window",100,.12,.48], ["floor","Muted flat floor",100,.58,.87]]],
  ["DSC00786.ARW", 12800, [["s7","Blue S, metal 7 and the dark gap",519,5043,2400,1580,760], ["body","Shadow on the camera body",100,.74,.69]]],
  ["DSC00512.ARW", 6400, [["logo","Red logo in the Step 35 framing",394,2470,1970,720,570], ["wood","Dark wood beside the logo",100,.69,.62]]],
  ["DSC05622.ARW", 10000, [["eye","Eye catchlight and lashes",295,4450,1547,1460,720], ["cheek","Skin tone and cheek mottle",100,4172,1770,1504,740]]],
];
const baselineVariants = [["off","Denoise Off"], ["current","Current Clean Grain"], ["guarded","Guarded Clean Grain"]];
const sonyTiming = "DSC00264.ARW";
const expectedClean = guarded => ({ method: "clean_grain", guarded });
const files = new Map();

async function openBaselinePhoto(page, name) {
  if (!files.has(name)) {
    const folder = { "P1010004.ORF":"library-mixed-v1-run", "DSCF6495.RAF":"library-mixed-v1-run",
      "DSC08360.ARW":"realtime-matrix", "DSC00264.ARW":"gpu-denoise-measurement" }[name] || "gpu-raw";
    files.set(name,reusePhoto(name,path.resolve(__dirname,"../output",folder,name)));
  }
  const file = files.get(name);
  await page.evaluate(async file => {
    window.hdrFinisherCleanGrainGuardedFringes = false;
    const selection = await desktop.grantSourcePath(file);
    await openStagedDesktopSource({...selection,rawImportSettings:{lens:{mode:"auto"}}});
    setZoomMode("fit");
  },file);
  await ready(page,{zoom:"fit"});
  const session = await page.evaluate(() => ({
    source:state.session.source, mode:state.denoise.controls.method, exposure:state.adjustments.hdr.exposure,
    lane:state.currentView, width:innerWidth, height:innerHeight,
  }));
  assert.equal(session.mode,"clean_grain");
  assert.equal(session.exposure,0);
  assert.equal(session.lane,"hdr");
  assert.deepEqual([session.width,session.height],[1408,794],"Use the MacBook Neo window");
}

async function baselineScreenshot(page, name, crop, variant) {
  const id = crop?.[0] || "fit";
  const info = await page.evaluate(([isFit,cropWidth,cropHeight]) => {
    const v = els.dropzone, r = v.getBoundingClientRect();
    const image = activePreviewElement().getBoundingClientRect();
    const {width,height} = state.session.source;
    const d = devicePixelRatio;
    const w = isFit ? image.width : Math.min(v.clientWidth-8, cropWidth/d);
    const h = isFit ? image.height : Math.min(v.clientHeight-8, cropHeight/d);
    const cx = isFit ? image.left+image.width/2 : r.left+v.clientWidth/2;
    const cy = isFit ? image.top+image.height/2 : r.top+v.clientHeight/2;
    const x = Math.ceil(Math.max(r.left,image.left,cx-w/2));
    const y = Math.ceil(Math.max(r.top,image.top,cy-h/2));
    const right = Math.floor(Math.min(r.left+v.clientWidth,image.right,cx+w/2));
    const bottom = Math.floor(Math.min(r.top+v.clientHeight,image.bottom,cy+h/2));
    const f = state.acceptedPresentation;
    return { clip:{x,y,width:right-x,height:bottom-y}, zoom:state.zoomMode === "fit" ? "Fit" : state.zoomPercent,
      sourceSize:[width,height], sourceRect:[
        Math.round((x-image.left)*width/image.width), Math.round((y-image.top)*height/image.height),
        Math.round((right-x)*width/image.width), Math.round((bottom-y)*height/image.height),
      ], physicalScale:d, exposure:state.adjustments.hdr.exposure, rawSettings:f.rawSettingsKey,
      route:f.grainRoute?.route || f.transport, acceptedRegion:f.region,
      controls:state.denoise.controls, viewport:[v.scrollLeft,v.scrollTop] };
  },[!crop,crop?.[5] || 580,crop?.[6] || 394]);
  assert.equal(info.exposure,0);
  assert.ok(info.clip.width > 40 && info.clip.height > 40, JSON.stringify(info));
  const file = `${path.parse(name).name}-${id}-${variant}.png`;
  await page.screenshot({path:path.join(output,file),clip:info.clip,
    style:".grade-preview-navigator,.zoom-nav,.navigation-thumbnail,.overview-panel,#navigation-thumbnail,#zoom-overview {visibility:hidden !important}"});
  return { name,id,variant,file,subject:crop?.[1] || "Whole picture", ...info };
}

function writeBaselinePage(rows) {
  const result = baselinePhotos.map(([name,iso,crops]) => {
    const sections = ["fit",...crops.map(([id]) => id)].map(id => {
      const group = rows.filter(row => row.name === name && row.id === id);
      if (!group.length) return "";
      const {zoom,sourceRect} = group[0];
      const subject = crops.find(([key]) => key === id)?.[1] || "Whole picture";
      const figures = baselineVariants.map(([variant,label]) => {
        const row = group.find(frame => frame.variant === variant);
        return row ? `<figure><figcaption>${label}</figcaption><a href="${row.file}"><img loading="lazy" src="${row.file}" alt="${subject} · ${label}"></a></figure>`
          : `<figure><figcaption>${label} · not captured</figcaption></figure>`;
      }).join("");
      return `<h3>${subject} · ${zoom === "Fit" ? zoom : zoom+"% zoom"}</h3>
        <p>Source rectangle <code>${sourceRect.join(", ")}</code> (x, y, width, height)</p><div class="strip">${figures}</div>`;
    }).join("");
    return sections && `<section id="${path.parse(name).name}"><h2>${name} · ISO ${iso}</h2>${sections}</section>`;
  }).join("");
  const links = baselinePhotos.filter(([name]) => rows.some(row => row.name === name))
    .map(([name]) => '<a href="#'+path.parse(name).name+'">'+name+'</a>').join(" · ");
  fs.writeFileSync(path.join(output,"index.html"),`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Clean Grain baseline · real Grade</title>
<link rel="stylesheet" href="../../../../frontend/visual-tokens.css">
<style>body{background:var(--app);color:var(--body);font:var(--font-weight-regular) var(--font-size-lg)/var(--line-height-normal) var(--font-body);margin:2rem auto;padding:0 1.5rem;max-width:112rem}
h1,h2,h3{color:var(--text)}section{border-top:1px solid var(--border);padding:1rem 0}p{margin:.4rem 0 1rem}
.strip{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1rem}figure{margin:0;min-width:0}
img{display:block;max-width:100%;height:auto;margin:.4rem auto 0}figcaption{text-align:center}a{color:var(--accent-strong)}
@media(max-width:620px){body{padding:0 .5rem}.strip{gap:.3rem}figcaption{overflow-wrap:anywhere}}</style>
<h1>Clean Grain baseline</h1><p>Real Grade GPU captures with default Clean Grain settings and zero added exposure. The guarded variant is an opt-in experiment. Click a capture to inspect its original display pixels. <a href="captures.json">Capture coordinates and settings</a></p><nav aria-label="Photos">${links}</nav>${result}</html>`);
}

async function captureBaseline(page) {
  const receipt = path.join(output,"captures.json");
  const rows = only && fs.existsSync(receipt) ? JSON.parse(fs.readFileSync(receipt,"utf8"))
    .filter(row => row.name !== only).map(row => ({...row,
      subject:baselinePhotos.find(([name]) => name === row.name)?.[2].find(([id]) => id === row.id)?.[1]
        || row.subject,
    })) : [];
  const save = () => {
    fs.writeFileSync(path.join(output,"captures.json"),JSON.stringify(rows,null,2)+"\n");
    writeBaselinePage(rows);
  };
  for (const [name,,crops] of baselinePhotos) {
    if (only && name !== only) continue;
    await openBaselinePhoto(page,name);
    for (const [variant] of baselineVariants) {
      const guarded = variant === "guarded";
      const active = variant !== "off";
      await page.evaluate(async guarded => {
        setZoomMode("fit");
        if (state.denoise.enabled) await setDenoiseEnabled(false);
        window.hdrFinisherCleanGrainGuardedFringes = guarded;
      },guarded);
      await ready(page,{zoom:"fit"});
      if (active) await page.evaluate(async guarded => {
        await setDenoiseEnabled(true);
        // Bypass keeps the last selector. Explicitly replace it when the
        // test-only renderer flag is changed, just like the Step 35 trial.
        if (guarded && !state.gpuPreview.denoiseSourceSelector?.controls.guardedFringes) {
          invalidatePreview(state.currentView,{markDirty:false});
          await recalculateDenoise(state.currentView,{force:true});
        }
      },guarded);
      const options = active ? expectedClean(guarded) : {};
      await ready(page,{zoom:"fit",...options});
      rows.push(await baselineScreenshot(page,name,null,variant));
      for (const crop of crops) {
        const [id,,zoom,x,y] = crop;
        await frame(page,[id,zoom,x,y],x < 1);
        await ready(page,{zoom,...options});
        rows.push(await baselineScreenshot(page,name,crop,variant));
      }
      save();
      console.log(name, variant, "Fit and", crops.map(([id]) => id).join(", "));
    }
  }
  assert.equal(rows.filter(row => !only || row.name === only).length,(only ? 1 : baselinePhotos.length)*9);
  for (const row of rows.filter(r => r.variant === "off")) {
    for (const variant of ["current","guarded"]) {
      const comparison = rows.find(r => r.name === row.name && r.id === row.id && r.variant === variant);
      if (comparison) assert.deepEqual(comparison.sourceRect,row.sourceRect,`${row.name} ${row.id} framing drift`);
    }
  }
}

async function installBaselineProbe(page) {
  await page.evaluate(() => {
    window.cgBaseline = { events:[], stages:[], start:0, splitTiles:0 };
    window.addEventListener("hdrfinisher:preview-presented",({detail}) => {
      if (detail.lane === state.currentView && detail.sessionId === state.session?.session_id) {
        const f = state.acceptedPresentation;
        window.cgBaseline.events.push({ ...detail, exact:f?.exact, route:f?.grainRoute?.route });
      }
    });
    const encode = state.gpuPreview.encodeSplitCleanGrain;
    state.gpuPreview.encodeSplitCleanGrain = function(...args) {
      window.cgBaseline.splitTiles++;
      return encode.apply(this,args);
    };
    // Read existing stage receipts without enabling extra render timestamps.
    const record = state.gpuPreview.recordStage;
    state.gpuPreview.recordStage = function(stage,detail) {
      if (["fine-grain-fit","fine-grain-fit-hit","fine-grain-reduced","fine-grain-reduced-hit",
        "denoise-resolve","denoise-analysis"].includes(stage)) {
        window.cgBaseline.stages.push({ stage,...detail });
      }
      return record.call(this,stage,detail);
    };
  });
}

async function beginBaselineAction(page, type, settings) {
  return page.evaluate(async ({type,settings}) => {
    const p = window.cgBaseline;
    p.events = [];
    p.stages = [];
    p.splitTiles = 0;
    const input = (selector,value) => {
      const control = document.querySelector(selector);
      control.value = String(value);
      control.dispatchEvent(new Event("input",{bubbles:true}));
      return control;
    };
    const change = control => control.dispatchEvent(new Event("change",{bubbles:true}));
    const start = p.start = performance.now();
    if (type === "fit") {
      window.hdrFinisherCleanGrainGuardedFringes = settings.guarded;
      Object.assign(state.denoise.controls, settings.controls);
      invalidatePreview(state.currentView,{markDirty:false});
      document.querySelector("#denoise-recalculate").click();
    } else if (type === "zoom") {
      document.querySelector("#zoom-actual").click();
    } else if (type === "amount") {
      const el = document.querySelector("#denoise-amount");
      state.previewScheduler.beginInteraction(el.id);
      change(input("#denoise-amount",settings.value));
    } else if (type === "splotches") {
      const el = document.querySelector("#denoise-splotches");
      if (Number(el.value) !== 1) throw Error("Color Splotches did not start at its 100% default");
      state.previewScheduler.beginInteraction(el.id);
      // Traverse distinct integer slider values with a fixed input cadence.
      // The 60 Hz stress replay reverses direction after reaching 30%.
      const { hz } = settings;
      for (let step = 1; step <= 2*hz; step++) {
        if (step > 1) await new Promise(resolve => setTimeout(resolve,Math.max(0,start+(step-1)*1000/hz-performance.now())));
        input("#denoise-splotches",(step <= 70 ? 100-step : 30+step-70)/100);
      }
      await new Promise(resolve => setTimeout(resolve,Math.max(0,start+2000-performance.now())));
      const valueAtRelease = Number(el.value);
      const selector = state.gpuPreview.denoiseSourceSelector;
      const frame = state.acceptedPresentation;
      const alreadyExact = frame?.exact && frame?.grainRoute?.route === "gpu"
        && Math.abs(selector?.controls?.colorSplotches-valueAtRelease) < 1e-8
        && presentationCoversView(state.currentView,frame) ? frame.sourceSerial : null;
      p.release = performance.now();
      change(el);
      return { type, after:p.release, value:valueAtRelease, alreadyExact };
    }
    return {type,after:start,value:settings?.value};
  },{type,settings});
}

async function finishBaselineAction(page, options, action) {
  if (action.type === "splotches" || action.type === "amount") {
    await page.waitForFunction(({type,value}) => {
      const selector = state.gpuPreview.denoiseSourceSelector;
      const key = type === "amount" ? "amount" : "colorSplotches";
      return Math.abs(selector?.controls?.[key]-value) < 1e-8 && !state.denoiseInputQueue?.busy;
    },action,wait);
  }
  await ready(page,options);
  const result = await page.evaluate(async ({after,alreadyExact}) => {
    // preview-presented is emitted on the painted animation frame.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const f = state.acceptedPresentation;
    const p = window.cgBaseline;
    const e = p.events.findLast(frame => frame.sourceSerial === f.sourceSerial
      && frame.generation === f.generation && frame.presentedAt >= after);
    const alreadyPainted = alreadyExact != null && alreadyExact === f.sourceSerial && f.exact;
    return { ms:e ? e.presentedAt-after : alreadyPainted ? 0 : null,
      alreadyPainted, events:p.events, stages:p.stages, splitTiles:p.splitTiles,
      fitKey:state.gpuPreview.denoiseSourceSelector?.cache.grain?.fitKey,
      controls:state.gpuPreview.denoiseSourceSelector?.controls,
      picture:{ generation:f.generation, sourceSerial:f.sourceSerial,
        longEdge:f.processedLongEdge, region:f.region, execution:f.execution,
        route:f.grainRoute, zoom:state.zoomPercent, zoomMode:state.zoomMode },
    };
  },action);
  assert.ok(result.ms !== null, `No post-action paint for ${JSON.stringify(result.picture)}; last events ${JSON.stringify(result.events.slice(-3))}`);
  return result;
}

async function timeBaseline(page) {
  await openBaselinePhoto(page,sonyTiming);
  const recipe = await page.evaluate(() => ({...state.denoise.controls}));
  await page.locator("#denoise-bypass").click();
  await ready(page,{zoom:"fit",...expectedClean(false)});
  await installBaselineProbe(page);
  if (process.argv.includes("--stages")) return profileBaselineStages(page,recipe);
  const rows = [];
  const stress = process.argv.includes("--drag-stress");
  const smoke = stress || process.argv.includes("--timing-smoke");
  const hz = stress ? 60 : 30;
  const outfile = path.join(output,stress ? "drag-stress.json" : smoke ? "timing-smoke.json" : "timings.json");
  const run = async (pair,guarded) => {
    await page.evaluate(() => setZoomMode("fit"));
    await ready(page,{zoom:"fit",...expectedClean(await page.evaluate(() => Boolean(window.hdrFinisherCleanGrainGuardedFringes)))});
    const previousKey = await page.evaluate(() => state.gpuPreview.denoiseSourceSelector.cache.grain.fitKey);
    const fitAction = await beginBaselineAction(page,"fit",{guarded,controls:recipe});
    const fit = await finishBaselineAction(page,{zoom:"fit",...expectedClean(guarded)},fitAction);
    assert.notEqual(fit.fitKey,previousKey,"Cold Fit must use a fresh grain-calibration key");
    assert.ok(fit.stages.some(r => r.stage === "fine-grain-fit"),"Cold Fit must measure grain");
    assert.ok(fit.stages.some(r => r.stage === "fine-grain-reduced"),"Cold Fit must rebuild the reduced picture");

    const zoomAction = await beginBaselineAction(page,"zoom");
    const zoom = await finishBaselineAction(page,{zoom:100,...expectedClean(guarded)},zoomAction);
    assert.equal(zoom.fitKey,fit.fitKey,"The first native frame must reuse the just-measured grain fit");

    const amountValue = +(recipe.amount + (recipe.amount >= .5 ? -.15 : .15)).toFixed(2);
    const amountAction = await beginBaselineAction(page,"amount",{value:amountValue});
    const amount = await finishBaselineAction(page,{zoom:100,...expectedClean(guarded)},amountAction);
    assert.equal(amount.controls.amount,amountValue);
    assert.notEqual(amount.fitKey,zoom.fitKey,"Amount must rebuild the native fit");

    const drag = await beginBaselineAction(page,"splotches",{hz});
    const splotches = await finishBaselineAction(page,{zoom:100,...expectedClean(guarded)},drag);
    assert.ok(Math.abs(splotches.controls.colorSplotches-drag.value) < 1e-8);
    assert.equal(splotches.fitKey,amount.fitKey,"Color Splotches must reuse preparation");
    const live = splotches.events.filter(e => e.route === "gpu" && e.presentedAt < drag.after);
    const firstInput = await page.evaluate(() => window.cgBaseline.start);
    const liveFrames = new Set(live.filter(e => e.submittedAt >= firstInput).map(e => e.serial)).size;
    const fps = liveFrames*1000/(drag.after-firstInput);
    const row = {pair,variant:guarded ? "guarded" : "current",fit,zoom,amount,
      splotches:{...splotches,inputHz:hz,liveFrames,dragMs:drag.after-firstInput,fps}};
    rows.push(row);
    fs.writeFileSync(outfile,JSON.stringify(rows,null,2)+"\n");
    console.log(pair || "warm-up",row.variant,
      JSON.stringify({fit:fit.ms,zoom:zoom.ms,amount:amount.ms,fps,release:splotches.ms}));
  };
  for (const pair of (smoke ? [0] : [0,1,2,3])) {
    await run(pair,false);
    await run(pair,true);
  }
}

// The shipped Split graph has one fused compute pass per tile, so its
// generic presentation timestamps cannot isolate wavelets and colour.
// For this separate diagnostic only, put stage boundaries between the
// exact same dispatches and time the resulting passes on the device.
async function installBaselineGpuTrace(page) {
  return page.evaluate(() => {
    const gpu = state.gpuPreview, {device} = gpu;
    if (!device.features.has("timestamp-query")) return false;
    const trace = new Map(), queryPool = [];
    const capacity = 32;
    // Each GPU submission resolves its queries before the next one writes
    // these slots. Reuse Metal sample buffers rather than allocating a large
    // one for each source strip or retaining them until after the Fit builds.
    const querySet = index => queryPool[index] ||= device.createQuerySet({type:"timestamp",count:capacity});
    const nativeBegin = GPUCommandEncoder.prototype.beginComputePass;
    const nativeFinish = GPUCommandEncoder.prototype.finish;
    const nativeAdaptive = gpu.encodeAdaptiveDenoise;
    const nativeSplit = gpu.encodeSplitCleanGrain;
    let mode = null, stage = null;
    gpu.encodeAdaptiveDenoise = function(encoder, ...args) {
      const prior = mode;
      mode = args[7]?.grainFit ? "grain fit" : args[0].cache.grain?.split ? "split" : null;
      try { return nativeAdaptive.call(this,encoder,...args); }
      finally { mode = prior; }
    };
    gpu.encodeSplitCleanGrain = function(dispatch,stages,...args) {
      const dispatches = [];
      const names = new Map(Object.entries(stages).map(([name,pipeline]) => [pipeline,name]));
      nativeSplit.call(this,(...params) => dispatches.push(params),stages,...args);
      const fringe = dispatches.findIndex(([pipeline]) => names.get(pipeline) === "fringe");
      const startFringe = fringe - (stages.boxXY ? 1 : 2);
      let color = false;
      for (const [i,params] of dispatches.entries()) {
        const name = names.get(params[0]);
        if (name === "luma") color = true;
        if (name === "liftWave" || name === "spotLift") stage = "guided lift";
        else if (fringe >= 0 && i >= startFringe && i <= fringe) stage = "fringe";
        else if (name === "pack" || name === "output") stage = "pack/output";
        else stage = color ? "splotches + shared color guides" : "wavelet bands";
        dispatch(...params);
      }
      stage = null;
    };
    GPUCommandEncoder.prototype.beginComputePass = function(descriptor) {
      if (mode === null) return nativeBegin.call(this,descriptor);
      const encoder = this;
      let item = trace.get(encoder);
      if (!item) trace.set(encoder,item = []);
      const nextBatch = () => {
        let batch = item.at(-1);
        if (!batch || batch.labels.length*2 === capacity) {
          batch = { labels:[], queries:querySet(item.length) };
          item.push(batch);
        }
        return batch;
      };
      let pass, previous;
      return {
        setPipeline(pipeline) {
          const label = mode === "grain fit" ? mode : stage || "other";
          if (!pass || label !== previous) {
            pass?.end();
            const batch = nextBatch(), i = 2*batch.labels.length;
            pass = nativeBegin.call(encoder,{timestampWrites:{querySet:batch.queries,
              beginningOfPassWriteIndex:i,endOfPassWriteIndex:i+1}});
            batch.labels.push(label);
            previous = label;
          }
          pass.setPipeline(pipeline);
        },
        setBindGroup(...args) { pass.setBindGroup(...args); },
        dispatchWorkgroups(...args) { pass.dispatchWorkgroups(...args); },
        end() { pass?.end(); },
      };
    };
    GPUCommandEncoder.prototype.finish = function(...args) {
      for (const item of trace.get(this) || []) {
        const size = item.labels.length*16;
        item.resolved = device.createBuffer({size,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC});
        item.reader = device.createBuffer({size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
        this.resolveQuerySet(item.queries,0,item.labels.length*2,item.resolved,0);
        this.copyBufferToBuffer(item.resolved,0,item.reader,0,size);
      }
      return nativeFinish.apply(this,args);
    };
    window.cgReadFitTrace = async () => {
      GPUCommandEncoder.prototype.beginComputePass = nativeBegin;
      GPUCommandEncoder.prototype.finish = nativeFinish;
      gpu.encodeAdaptiveDenoise = nativeAdaptive;
      gpu.encodeSplitCleanGrain = nativeSplit;
      const stages = {};
      for (const {labels,resolved,reader} of [...trace.values()].flat()) {
        try {
          if (!reader) continue;
          await reader.mapAsync(GPUMapMode.READ);
          const ns = new BigUint64Array(reader.getMappedRange());
          labels.forEach((label,i) => {
            if (ns[i*2+1] < ns[i*2]) throw Error("Invalid GPU timestamp order");
            const group = stages[label] ||= { ms:0, passes:0 };
            group.ms += Number(ns[i*2+1]-ns[i*2])/1e6;
            group.passes++;
          });
        } finally { reader?.destroy(); resolved?.destroy(); }
      }
      queryPool.forEach(queries => queries.destroy());
      return stages;
    };
    return true;
  });
}

async function profileBaselineStages(page,controls) {
  const timestamps = await installBaselineGpuTrace(page);
  const action = await beginBaselineAction(page,"fit",{guarded:false,controls});
  const fit = await finishBaselineAction(page,{zoom:"fit",...expectedClean(false)},action);
  const durations = timestamps ? await page.evaluate(() => window.cgReadFitTrace()) : null;
  if (durations) for (const stage of ["wavelet bands","guided lift","splotches + shared color guides","fringe","grain fit"]) {
    assert.ok(durations[stage]?.ms > 0,`No GPU timestamp for ${stage}`);
  }
  fs.writeFileSync(path.join(output,"stage-costs.json"),JSON.stringify({durations,fit},null,2)+"\n");
  console.log("Fit stage costs",JSON.stringify({durations,fitMs:fit.ms,stages:fit.stages.slice(-5)}));
}

async function runBaseline(page) {
  assert.ok(!only || baselinePhotos.some(([name]) => name === only), `Unknown photo ${only}`);
  page.on("pageerror", error => console.error("Grade",error));
  page.on("console", msg => {
    if (["warning","error"].includes(msg.type()) && /query set|webgpu|gpu validation/i.test(msg.text())) {
      console.error("Grade GPU",msg.text().slice(0,300));
    }
  });
  await page.goto(process.env.HDR_FINISHER_URL);
  await page.waitForFunction(() => state.gpuPreview?.available,null,wait);
  assert.equal(await page.evaluate(() => window.hdrFinisherDesktop.cleanGrainFringeTuning),true,
    "Set HDR_FINISHER_CLEAN_GRAIN_FRINGE_TUNING=1");
  if (process.argv.some(arg => ["--timing","--stages","--timing-smoke","--drag-stress"].includes(arg))) return timeBaseline(page);
  return captureBaseline(page);
}

async function main() {
  assert.ok(global.HDRFinisherElectronTestHarness, "Use run-in-electron.js under the GPU lock");
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const rows = [], timings = [];
  if (baseline) {
    try { return await runBaseline(page); } finally { await browser.close(); }
  }
  assert.ok(!only || shots.some(([name]) => name === only), `Unknown photo ${only}`);
  const stateOf = () => page.evaluate(() => ({generation:state.acceptedPresentation?.generation ?? -1,
    mode:state.zoomPercent, ready:state.denoiseRuntime[state.currentView].status}));
  page.on("pageerror", error => console.error("Grade",error));
  page.on("console", msg => {
    if (msg.type() === "error" || msg.type() === "warning" && /shader|high.iso|denoise|webgpu/i.test(msg.text()))
      console.error("Grade",msg.text());
  });
  try {
    await page.goto(process.env.HDR_FINISHER_URL);
    await page.waitForFunction(() => state.gpuPreview?.available,null,wait);
    if (trial) assert.equal(await page.evaluate(() => window.hdrFinisherDesktop.cleanGrainFringeTuning), true);
    let bayerRequests = 0;
    page.on("request", req => { if (new URL(req.url()).pathname.endsWith("/denoise-high-iso")) bayerRequests++; });
    for (const [name,shot] of shots) {
      if (only && only !== name) continue;
      const file = reusePhoto(name,path.resolve(__dirname,"../output/gpu-raw",name));
      let settings = { lens:{mode:"auto"} };
      if (name === "DSC00512.ARW") {
        // Read Steve's framing and grade, then put a disabled copy beside the
        // disposable test photo. Never open or write Steve's original photo.
        const original = process.env.HDR_FINISHER_STEP35_LOGO_GRADE ||
          path.join(os.homedir(),"Desktop/noisy photos/DSC00512.ARW.hdrf");
        const document = JSON.parse(fs.readFileSync(original,"utf8"));
        settings = document.grade.source.raw_import_settings;
        for (const g of [document.grade, document.grade_default]) {
          if (g?.denoise) g.denoise = { ...g.denoise, enabled:false, controls:{method:"clean_grain"} };
        }
        fs.writeFileSync(file + ".hdrf",JSON.stringify(document));
      }
      await page.evaluate(async ([file,settings]) => {
        const selection = await desktop.grantSourcePath(file);
        await openStagedDesktopSource({...selection,rawImportSettings:settings});
      },[file,settings]);
      await ready(page);
      const header = page.locator('[data-group="denoise"] .group-toggle');
      if (await header.getAttribute("aria-expanded") === "false") await header.click();
      const box = page.locator("#denoise-clean-fringes");
      const denoise = page.locator("#denoise-bypass");
      const methods = page.locator("#denoise-method");
      const [id, zoom] = shot;
      await frame(page,shot);
      await ready(page,{zoom});
      await methods.selectOption("high_iso");
      await page.waitForFunction(() => state.denoise.controls.method === "high_iso");
      assert.ok(await box.isVisible() && await box.isChecked());
      const bayerStart = bayerRequests;
      async function capture(label, options, action, compareApproved = false) {
        const after = (await stateOf()).generation;
        const at = performance.now();
        await action();
        await ready(page,{zoom,after,...options});
        timings.push({name,id,label,ms:performance.now()-at});
        return screenshot(page,shot,label,rows,compareApproved);
      }
      const high = { method: "high_iso" };
      const on = await capture("guarded",high,() => denoise.click(),true);
      const off = await capture("off",{...high,cleanFringes:false},() => box.uncheck());
      assert.ok(!fs.readFileSync(on).equals(fs.readFileSync(off)), "The checkbox must change the rendered crop");
      const after = (await stateOf()).generation;
      await box.check();
      await ready(page,{zoom,after,...high});
      assert.equal(bayerRequests-bayerStart,1,"Checkbox must reuse the Bayer upload");

      if (trial && id === "lighthouse") {
        await denoise.click();
        await methods.selectOption("clean_grain");
        await page.waitForFunction(() => state.denoise.controls.method === "clean_grain" && !state.denoise.enabled);
        const clean = { method:"clean_grain" };
        const current = await capture("clean-current",clean,() => denoise.click());
        const guarded = await capture("clean-guarded",{...clean,guarded:true},async () => {
          await page.evaluate(() => {
            window.hdrFinisherCleanGrainGuardedFringes = true;
            invalidatePreview(state.currentView,{markDirty:false});
          });
          await page.locator("#denoise-recalculate").click();
        });
        assert.ok(!fs.readFileSync(current).equals(fs.readFileSync(guarded)), "The opt-in trial must change the rendered crop");
      }
    }
  } finally {
    fs.writeFileSync(path.join(output,"captures.json"),JSON.stringify(rows,null,2)+"\n");
    fs.writeFileSync(path.join(output,"timings.json"),JSON.stringify(timings,null,2)+"\n");
    await browser.close();
  }
}

fs.mkdirSync(output,{recursive:true});
main().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => global.HDRFinisherElectronTestHarness?.close());
