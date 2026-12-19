"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { pythonExecutable } = require("../tools/lib/platform.cjs");
const { chromium } = require("playwright");
const reusePhoto = require("./helpers/reuse-test-photo.cjs");

const reference = path.resolve(process.env.HDR_FINISHER_STEP35_CAPTURES ||
  path.join(__dirname, "../output/review/high-iso-denoise/step35"));
const recordCnStock = process.argv.includes("--record-cn-stock");
const cnCheck = process.argv.includes("--clean-grain-cn") || recordCnStock;
const cnQuality = process.argv.includes("--cn-quality") || process.argv.includes("--cn-synthetic-only");
const recipeReview = process.argv.includes("--cn-recipe-review") || process.argv.includes("--portrait-colour");
const baseline = recipeReview || cnCheck || cnQuality || process.argv.includes("--clean-grain-baseline");
const upgradeReview = process.argv.includes("--clean-grain-upgrade");
const strongerMottle = process.argv.includes("--clean-grain-mottle2");
const mottleReview = strongerMottle || process.argv.includes("--clean-grain-mottle");
const edgeReview = process.argv.includes("--clean-grain-edges");
const strongerCheck = process.argv.includes("--stronger-fringe-check");
const output = process.env.HDR_FINISHER_CLEAN_GRAIN_REVIEW_OUTPUT || path.resolve(__dirname, recipeReview ? "../output/v1-004/pictures" : cnQuality && process.argv.includes("--cn-reference-model")
  ? "../output/clean-grain-cn/reference-model" : cnQuality ? "../output/clean-grain-cn/verification"
  : cnCheck ? "../output/clean-grain-cn" : strongerCheck ? "../output/clean-grain-stronger-fringe"
  : mottleReview ? "../output/review/clean-grain-upgrade/" + (strongerMottle ? "mottle2-replay" : "mottle")
  : edgeReview ? "../output/review/clean-grain-upgrade/stronger-edges"
  : upgradeReview ? "../output/review/clean-grain-upgrade/colour-trials"
  : baseline ? "../output/review/clean-grain-upgrade/baseline"
  : "../output/review/high-iso-denoise/step35b/grade");
const wait = { timeout: 120000 };
const only = process.argv.find(arg => arg.startsWith("--photo="))?.slice(8);
const trial = process.argv.includes("--clean-grain-trial");
const shots = [
  ["DSC00512.ARW", ["logo",394,2470,1970,720,570]],
  ["DSC00786.ARW", ["S7",519,5043,2400,1580,760]],
  ["P7310465.ORF", ["lighthouse",260,1652,1174,890,700]],
];

function ready(page, { method = null, zoom = null, after = -1, cleanFringes = true, guarded = false, upgrade = 0, cn = null } = {}) {
  return page.waitForFunction(({method,zoom,after,cleanFringes,guarded,upgrade,cn}) => {
    const runtime = state.denoiseRuntime[state.currentView];
    if (method && (runtime.error)) throw Error(runtime.error || "GPU fell back to CPU");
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
      : Boolean(selector.controls.guardedFringes) === guarded && (selector.controls.cleanGrainUpgrade || 0) === upgrade
        && (cn === null || selector.controls.strongerMottleRemoval === cn);
  }, {method,zoom,after,cleanFringes,guarded,upgrade,cn}, wait).catch(async error => {
    const details = await page.evaluate(() => ({ zoom:state.zoomPercent, held:Boolean(pendingCustomZoom()),
      status:state.denoiseRuntime[state.currentView]?.status, accepted:state.acceptedPresentation,
      controls:state.gpuPreview?.denoiseSourceSelector?.controls }));
    console.error("Grade frame did not match",JSON.stringify({method,zoom,after,cleanFringes,guarded,upgrade,details}));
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
if (upgradeReview) {
  // Retain the exact Phase 1 edge framing and add actual-size versions.
  for (const [, , crops] of baselinePhotos) for (const [id,subject,zoom,x,y] of [...crops]) {
    if (zoom !== 100) crops.push([`${id}-100`,subject,100,x,y]);
  }
  baselinePhotos.push(["DSC04375.ARW", 100, [["iso100","Clean control",100,.52,.48]]]);
}
const baselineVariants = [["off","Denoise Off"], ["current","Current Clean Grain"], ["guarded","Guarded Clean Grain"]];
const upgradeVariants = [["off","Denoise Off",0,false], ["current","Current Clean Grain",0,false],
  ["b","B · Stronger colour cleanup",2,false], ["bf","B+F · Also midtone and sky cleanup",6,false],
  ["bfg","B+F+G · Also guarded fringes",6,true]];
const comparisonVariants = upgradeReview ? upgradeVariants : baselineVariants;
const sonyTiming = "DSC00264.ARW";
const expectedClean = (guarded, upgrade = 0) => ({ method: "clean_grain", guarded, upgrade });
const files = new Map();

async function openBaselinePhoto(page, name) {
  if (!files.has(name)) {
    const folder = { "P1010004.ORF":"library-mixed-v1-run", "DSCF6495.RAF":"library-mixed-v1-run",
      "DSC08360.ARW":"realtime-matrix", "DSC00264.ARW":"gpu-denoise-measurement" }[name] || "gpu-raw";
    files.set(name,reusePhoto(name,path.resolve(__dirname,"../output",folder,name)));
  }
  const file = files.get(name);
  await page.evaluate(async file => {
    state.appPreferences.gradeAutosave = false;
    window.hdrFinisherCleanGrainUpgrade = 0;
    const selection = await desktop.grantSourcePath(file);
    await openStagedDesktopSource({...selection,rawImportSettings:{lens:{mode:"auto"}}});
    setZoomMode("fit");
  },file);
  await ready(page,{zoom:"fit"});
  const session = await page.evaluate(() => ({
    source:state.session.source, mode:state.denoise.controls.method, exposure:state.adjustments.hdr.exposure,
    lane:state.currentView, width:innerWidth, height:innerHeight,
  }));
  if (strongerCheck || mottleReview || upgradeReview || edgeReview) {
    // Historical controls and fringe-only comparisons isolate their own switch.
    await page.evaluate(() => commitDenoiseControl("stronger_mottle_removal", false));
  }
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
    style:".grade-preview-navigator,.zoom-nav,.navigation-thumbnail,.overview-panel,#navigation-thumbnail,#zoom-overview,#navigation-thumb {visibility:hidden !important}"});
  return { name,id,variant,file,subject:crop?.[1] || "Whole picture", ...info };
}

function writeBaselinePage(rows) {
  const result = baselinePhotos.map(([name,iso,crops]) => {
    const sections = ["fit",...crops.map(([id]) => id)].map(id => {
      const group = rows.filter(row => row.name === name && row.id === id);
      if (!group.length) return "";
      const {zoom,sourceRect} = group[0];
      const subject = crops.find(([key]) => key === id)?.[1] || "Whole picture";
      const figures = comparisonVariants.map(([variant,label]) => {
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
  const heading = upgradeReview ? "Clean Grain in Grade · trial" : "Clean Grain baseline";
  const intro = upgradeReview
    ? "Look for less coloured mottle without softer edges or changed skin tone. Compare the blue S, the cloud, the cheek, and the ISO 100 control first. All pictures were captured in Grade with no added exposure. Click any picture to open it at its captured size. Nothing has changed in the default recipe."
    : "Real Grade GPU captures with default Clean Grain settings and zero added exposure. The guarded variant is an opt-in experiment. Click a capture to inspect its original display pixels.";
  fs.writeFileSync(path.join(output,"index.html"),`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${heading}</title>
<link rel="stylesheet" href="../../../../frontend/visual-tokens.css">
<style>body{background:var(--app);color:var(--body);font:var(--font-weight-regular) var(--font-size-lg)/var(--line-height-normal) var(--font-body);margin:2rem auto;padding:0 1.5rem;max-width:112rem}
h1,h2,h3{color:var(--text)}section{border-top:1px solid var(--border);padding:1rem 0}p{margin:.4rem 0 1rem}
.strip{display:grid;grid-template-columns:repeat(${comparisonVariants.length},minmax(0,1fr));gap:1rem}figure{margin:0;min-width:0}
img{display:block;max-width:100%;height:auto;margin:.4rem auto 0}figcaption{text-align:center}a{color:var(--accent-strong)}
@media(max-width:620px){body{padding:0 .5rem}.strip{gap:.3rem}figcaption{overflow-wrap:anywhere}}</style>
<h1>${heading}</h1><p>${intro} <a href="captures.json">Capture coordinates and settings</a></p><nav aria-label="Photos">${links}</nav>${result}</html>`);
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
    for (const [variant, , upgrade = 0, guarded = variant === "guarded"] of comparisonVariants) {
      const active = variant !== "off";
      await page.evaluate(async ({ guarded, upgrade }) => {
        setZoomMode("fit");
        if (state.denoise.enabled) await setDenoiseEnabled(false);
        await commitDenoiseControl("stronger_fringe_repair", guarded);
        window.hdrFinisherCleanGrainUpgrade = upgrade;
      },{ guarded, upgrade });
      await ready(page,{zoom:"fit"});
      if (active) await page.evaluate(async ({ guarded, upgrade }) => {
        await setDenoiseEnabled(true);
        // Bypass keeps the last selector. Explicitly replace it when the
        // test-only renderer flag is changed, just like the Step 35 trial.
        const controls = state.gpuPreview.denoiseSourceSelector?.controls;
        if (Boolean(controls?.guardedFringes) !== guarded || (controls?.cleanGrainUpgrade || 0) !== upgrade) {
          invalidatePreview(state.currentView,{markDirty:false});
          await recalculateDenoise(state.currentView,{force:true});
        }
      },{ guarded, upgrade });
      const options = active ? expectedClean(guarded, upgrade) : {};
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
  const expected = baselinePhotos.filter(([name]) => !only || name === only)
    .reduce((sum,[,,crops]) => sum + 1 + crops.length, 0) * comparisonVariants.length;
  assert.equal(rows.filter(row => !only || row.name === only).length,expected);
  for (const row of rows.filter(r => r.variant === "off")) {
    for (const [variant] of comparisonVariants.slice(1)) {
      const comparison = rows.find(r => r.name === row.name && r.id === row.id && r.variant === variant);
      if (comparison) assert.deepEqual(comparison.sourceRect,row.sourceRect,`${row.name} ${row.id} framing drift`);
    }
  }
}

async function installBaselineProbe(page) {
  await page.evaluate(() => {
    window.cgBaseline = { events:[], sampled:[], stages:[], start:0, splitTiles:0 };
    window.addEventListener("hdrfinisher:preview-presented",({detail}) => {
      if (detail.lane === state.currentView && detail.sessionId === state.session?.session_id) {
        const f = state.acceptedPresentation;
        window.cgBaseline.events.push({ ...detail, exact:f?.exact, route:f?.grainRoute?.route });
      }
    });
    const accept = acceptPresentation;
    acceptPresentation = (...args) => {
      const result = accept(...args);
      const p = window.cgBaseline;
      const frame = state.acceptedPresentation;
      if (frame?.schedulerTier !== "interactive" || frame.grainRoute?.method !== "clean_grain"
          || frame.grainRoute.route !== "gpu") return result;
      const sampled = p.sampled;
      const { sessionId,lane,generation,sourceSerial } = frame;
      const at = performance.now();
      const value = state.gpuPreview.denoiseSourceSelector?.controls?.[p.drag?.key || "colorSplotches"];
      // The app's notice is guarded by the *newest dispatched* draw. Starting
      // the next blend can suppress the notice without replacing this picture.
      // Sample the accepted picture at rAF, ignoring dispatches still in flight.
      requestAnimationFrame(() => {
        const mounted = state.acceptedPresentation;
        if (sampled === p.sampled && mounted?.sessionId === sessionId && lane === state.currentView
          && mounted.generation === generation && mounted.sourceSerial === sourceSerial) {
          sampled.push({at,paintAt:performance.now(),generation,sourceSerial,value});
        }
      });
      return result;
    };
    const encode = state.gpuPreview.encodeSplitCleanGrain;
    state.gpuPreview.encodeSplitCleanGrain = function(...args) {
      window.cgBaseline.splitTiles++;
      return encode.apply(this,args);
    };
    // Read existing stage receipts without enabling extra render timestamps.
    const record = state.gpuPreview.recordStage;
    state.gpuPreview.recordStage = function(stage,detail) {
      if (["denoise-grain-fit","denoise-grain-fit-hit","denoise-grain-reduced","denoise-grain-reduced-hit",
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
    p.sampled = [];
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
      window.hdrFinisherCleanGrainUpgrade = settings.upgrade || 0;
      Object.assign(state.denoise.controls, settings.controls, {stronger_fringe_repair: settings.guarded});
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
      alreadyPainted, events:p.events, sampled:p.sampled, stages:p.stages, splitTiles:p.splitTiles,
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
  const cnOnly = strongerMottle && process.argv.includes("--cn-only");
  const stress = process.argv.includes("--drag-stress");
  const smoke = stress || process.argv.includes("--timing-smoke");
  const hz = stress ? 60 : 30;
  const outfile = path.join(output,cnOnly ? (smoke ? "cn-timing-smoke.json" : "cn-timings.json")
    : stress ? "drag-stress.json" : smoke ? "timing-smoke.json" : "timings.json");
  let previous = expectedClean(false);
  const run = async (pair,variant,guarded,upgrade) => {
    await page.evaluate(() => setZoomMode("fit"));
    await ready(page,{zoom:"fit",...previous});
    const wanted = expectedClean(guarded, upgrade);
    const previousKey = await page.evaluate(() => state.gpuPreview.denoiseSourceSelector.cache.grain.fitKey);
    const fitAction = await beginBaselineAction(page,"fit",{guarded,upgrade,controls:recipe});
    const fit = await finishBaselineAction(page,{zoom:"fit",...wanted},fitAction);
    assert.notEqual(fit.fitKey,previousKey,"Cold Fit must use a fresh grain-calibration key");
    assert.ok(fit.stages.some(r => r.stage === "denoise-grain-fit"),"Cold Fit must measure grain");
    assert.ok(fit.stages.some(r => r.stage === "denoise-grain-reduced"),"Cold Fit must rebuild the reduced picture");

    const zoomAction = await beginBaselineAction(page,"zoom");
    const zoom = await finishBaselineAction(page,{zoom:100,...wanted},zoomAction);
    assert.equal(zoom.fitKey,fit.fitKey,"The first native frame must reuse the just-measured grain fit");
    if (cnOnly) {
      rows.push({pair,variant,fit,zoom});
      fs.writeFileSync(outfile,JSON.stringify(rows,null,2)+"\n");
      console.log(pair || "warm-up",variant,JSON.stringify({fit:fit.ms,zoom:zoom.ms}));
      previous = wanted;
      return;
    }

    const amountValue = +(recipe.amount + (recipe.amount >= .5 ? -.15 : .15)).toFixed(2);
    const amountAction = await beginBaselineAction(page,"amount",{value:amountValue});
    const amount = await finishBaselineAction(page,{zoom:100,...wanted},amountAction);
    assert.equal(amount.controls.amount,amountValue);
    assert.notEqual(amount.fitKey,zoom.fitKey,"Amount must rebuild the native fit");

    const drag = await beginBaselineAction(page,"splotches",{hz});
    const splotches = await finishBaselineAction(page,{zoom:100,...wanted},drag);
    assert.ok(Math.abs(splotches.controls.colorSplotches-drag.value) < 1e-8);
    assert.equal(splotches.fitKey,amount.fitKey,"Color Splotches must reuse preparation");
    const firstInput = await page.evaluate(() => window.cgBaseline.start);
    const live = splotches.sampled.filter(e => e.at >= firstInput && e.paintAt < drag.after);
    const liveFrames = new Set(live.map(e => `${e.generation}:${e.sourceSerial}`)).size;
    const fps = liveFrames*1000/(drag.after-firstInput);
    const row = {pair,variant,fit,zoom,amount,
      splotches:{...splotches,inputHz:hz,liveFrames,dragMs:drag.after-firstInput,fps}};
    rows.push(row);
    fs.writeFileSync(outfile,JSON.stringify(rows,null,2)+"\n");
    console.log(pair || "warm-up",row.variant,
      JSON.stringify({fit:fit.ms,zoom:zoom.ms,amount:amount.ms,fps,release:splotches.ms}));
    previous = wanted;
  };
  const timingVariants = cnOnly ? [["cn","",10,false]]
    : mottleReview ? require("../../prototypes/clean-grain-upgrade/mottle-review.cjs").recipe(strongerMottle).timingVariants
      .filter(row=>!process.argv.includes("--cn-paired") || row[0]!=="aw")
    : edgeReview ? require("../../prototypes/clean-grain-upgrade/edge-review.cjs").timingVariants
    : upgradeReview ? [upgradeVariants[1],upgradeVariants[3],upgradeVariants[4]]
    : [["current","",0,false],["guarded","",0,true]];
  for (const pair of (smoke ? [0] : [0,1,2,3])) {
    // Rotate order to account for warm-up and order-dependent costs.
    const offset = (upgradeReview || edgeReview || mottleReview) && pair ? (pair - 1) % timingVariants.length : 0;
    for (const [variant,,upgrade,guarded] of [...timingVariants.slice(offset),...timingVariants.slice(0,offset)]) {
      await run(pair,variant,guarded,upgrade);
    }
  }
}

async function replayCleanGrainSliders(page) {
  await openBaselinePhoto(page,sonyTiming);
  const toggle = page.locator('[data-group="denoise"] .group-toggle');
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
  await page.locator("#denoise-bypass").click();
  await ready(page,{zoom:"fit",...expectedClean(false)});
  await installBaselineProbe(page);
  await finishBaselineAction(page,{zoom:100,...expectedClean(false)},await beginBaselineAction(page,"zoom"));
  // Start with the same calibrated Amount as the Phase 0 Splotches replay.
  const initial = await page.evaluate(() => state.denoise.controls.amount);
  const amount = +(initial + (initial >= .5 ? -.15 : .15)).toFixed(2);
  await finishBaselineAction(page,{zoom:100,...expectedClean(false)},await beginBaselineAction(page,"amount",{value:amount}));

  await page.evaluate(() => {
    for (const el of document.querySelectorAll("#denoise-amount,#denoise-color,#denoise-splotches")) {
      for (const type of ["input","pointermove","pointerup","change"]) el.addEventListener(type, event => {
        const drag = window.cgBaseline.drag;
        if (drag?.id !== el.id) return;
        const at = performance.now();
        if (type === "pointermove" && event.isTrusted) drag.moves++;
        if (type === "pointerup") drag.release = at;
        if (type === "change" && drag.release == null) drag.release = at;
        if (type === "input") drag.inputs.push({at,value:Number(el.value),held:state.previewScheduler.interacting});
      },true);
    }
  });
  const rows = [];
  const stalledSplotches = [];
  const receipt = path.join(output,"slider-replay.json");
  const cdp = await page.context().newCDPSession(page);
  const cases = [["splotches","colorSplotches"],["amount","amount"],["color","colorNoise"]];
  const reset = async (id, key, value) => {
    await page.evaluate(({id,value}) => {
      const el = document.getElementById(id);
      if (Number(el.value) === value) return;
      el.value = value;
      el.dispatchEvent(new Event("input",{bubbles:true}));
      el.dispatchEvent(new Event("change",{bubbles:true}));
    },{id,value});
    await page.waitForFunction(({key,value}) =>
      state.gpuPreview.denoiseSourceSelector?.controls?.[key] === value,{key,value},wait);
    await ready(page,{zoom:100,...expectedClean(false)});
  };
  for (const [control,key] of cases) {
    const id = "denoise-"+control;
    const slider = page.locator("#"+id);
    const original = Number(await slider.inputValue());
    for (const kind of ["value","mouse"]) {
      for (const hz of [30,60]) {
        await reset(id,key,original);
        await slider.scrollIntoViewIfNeeded();
        const box = await slider.boundingBox();
        assert.ok(box && box.width >= 100,"The slider must be visible and allow distinct mouse steps");
        await page.evaluate(({id,key}) => {
          const p = window.cgBaseline;
          p.events = [];
          p.sampled = [];
          p.drag = { id,key,inputs:[],moves:0,refusals:{...state.gpuDraftRefusals} };
        },{id,key});
        if (kind === "value" && control === "splotches") await beginBaselineAction(page,"splotches",{hz});
        else if (kind === "value") await page.evaluate(async ({id,hz}) => {
          const el = document.getElementById(id);
          state.previewScheduler.beginInteraction(id);
          const start = performance.now();
          for (let i=0;i<2*hz;i++) {
            if (i > 0) await new Promise(resolve => setTimeout(resolve,Math.max(0,start+i*1000/hz-performance.now())));
            el.value = ((96-(i <= 70 ? i : 140-i))/100).toFixed(2);
            el.dispatchEvent(new Event("input",{bubbles:true}));
          }
          await new Promise(resolve => setTimeout(resolve,Math.max(0,start+2000-performance.now())));
          el.dispatchEvent(new Event("change",{bubbles:true}));
        },{id,hz});
        else {
          const x = v => box.x+v*box.width;
          const y = box.y+box.height/2;
          const mouse = (type,value,pressed) => cdp.send("Input.dispatchMouseEvent",{
            type,x:x(value),y,button:pressed || type === "mouseReleased" ? "left" : "none",
            buttons:pressed ? 1 : 0,force:pressed ? .5 : 0,
            ...(type === "mouseMoved" ? {} : {clickCount:1}),
          });
          let value = .96;
          await mouse("mouseMoved",value,false);
          await mouse("mousePressed",value,true);
          const started = performance.now();
          const moves = [];
          for (let i=1;i<=hz*2;i++) {
            await new Promise(resolve => setTimeout(resolve,Math.max(0,started+i*1000/hz-performance.now())));
            const step = i <= 70 ? i : 140-i;
            value = .96-step/100;
            // Don't let the browser's acknowledgement of one move set the
            // cadence of the next. Keep normal Chromium pointer dispatch.
            moves.push(mouse("mouseMoved",value,true).then(() => null,error => error));
          }
          const error = (await Promise.all(moves)).find(Boolean);
          await mouse("mouseReleased",value,false);
          if (error) throw error;
        }
        const value = Number(await slider.inputValue());
        await page.waitForFunction(({key,value}) => state.gpuPreview.denoiseSourceSelector?.controls?.[key] === value
          && !state.denoiseInputQueue?.busy,{key,value},wait);
        await ready(page,{zoom:100,...expectedClean(false)});
        const row = await page.evaluate(async ({id,kind,hz,value}) => {
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const p = window.cgBaseline;
          const { inputs,moves,release,refusals } = p.drag;
          const start = inputs[0]?.at;
          const duration = (release-start)/1000;
          const notices = p.events.filter(e => e.route === "gpu" && e.tier === "interactive"
            && e.submittedAt >= start && e.presentedAt < release);
          const live = p.sampled.filter(e => e.at >= start && e.paintAt < release);
          const final = state.acceptedPresentation;
          const exactPaint = p.events.findLast(e => e.exact && e.sourceSerial === final.sourceSerial && e.generation === final.generation);
          p.drag = null;
          return { id,kind,hz,value,moves,inputs:inputs.length,held:inputs.filter(e => e.held).length,
            inputHz:(inputs.length-1)*1000/(inputs.at(-1)?.at-start),duration,
            fps:new Set(live.map(e => `${e.generation}:${e.sourceSerial}`)).size/duration,
            liveValues:[...new Set(live.map(f => f.value))],
            noticeFps:new Set(notices.map(e => e.serial)).size/duration,
            releaseMs:exactPaint ? Math.max(0,exactPaint.presentedAt-release) : null,
            refusals:Object.fromEntries(Object.entries(state.gpuDraftRefusals)
              .map(([k,v]) => [k,v-(refusals[k] || 0)]).filter(([,v]) => v)),
            inputsAndFrames:{inputs,sampled:p.sampled,events:p.events,release},
          };
        },{id,kind,hz,value});
        const clip = await page.locator("#dropzone").evaluate(el => {
          const r = el.getBoundingClientRect();
          return { x:Math.round(r.x+r.width/2)-96,y:Math.round(r.y+r.height/2)-96,width:192,height:192 };
        });
        row.exactCropSha256 = createHash("sha256").update(await page.screenshot({clip})).digest("hex");
        rows.push(row);
        fs.writeFileSync(receipt,JSON.stringify(rows,null,2)+"\n");
        const { inputsAndFrames, liveValues, ...summary } = row;
        console.log(JSON.stringify({ ...summary, liveValues:liveValues.length }));
        assert.equal(row.held,row.inputs,"Delivered slider inputs must belong to the held drag");
        if (kind === "value") assert.equal(row.inputs,2*hz,"The synthetic stream must deliver every step");
        else assert.ok(row.moves > 2 && row.inputHz > 0,"The slider must receive trusted pointer moves");
        assert.notEqual(row.releaseMs,null,"The last value must reach the screen on the GPU");
        // Splotches should always blend its already prepared terms live in
        // this warm replay. The other controls actually rebuild the image:
        // record their cold-source stalls separately from a missing notice.
        if (control === "splotches" && !(row.fps > 0 && liveValues.length > 1)) {
          stalledSplotches.push(`${kind} ${hz} Hz`);
        }
      }
    }
  }

  // The event and app acceptance counters are not compositor readbacks.
  // Repeat a 60 Hz hold with independent crops to see if the pixels change
  // before release. Keep this separate so readback cannot pace the FPS runs.
  await reset("denoise-splotches","colorSplotches",1);
  try {
    const clip = await page.locator("#dropzone").evaluate(el => {
      const r = el.getBoundingClientRect();
      return { x:Math.round(r.x+r.width/2)-128,y:Math.round(r.y+r.height/2)-128,width:256,height:256,scale:1 };
    });
    const crop = async () => {
      const result = await cdp.send("Page.captureScreenshot",{format:"png",clip});
      return createHash("sha256").update(result.data,"base64").digest("hex");
    };
    const idle = await crop();
    assert.equal(await crop(),idle,"The idle compositor crop must be stable");
    const drag = beginBaselineAction(page,"splotches",{hz:60});
    const crops = [];
    for (let i=0;i<5;i++) {
      await new Promise(resolve => setTimeout(resolve,150));
      const sample = await crop();
      const held = await page.evaluate(() => state.previewScheduler.interacting);
      if (held) crops.push(sample);
    }
    await finishBaselineAction(page,{zoom:100,...expectedClean(false)},await drag);
    const changedDuringHold = new Set(crops.filter(hash => hash !== idle)).size;
    console.log(JSON.stringify({compositorCrops:crops.length,changedDuringHold}));
    fs.writeFileSync(path.join(output,"slider-compositor.json"),JSON.stringify({idle,crops,changedDuringHold},null,2)+"\n");
    assert.ok(changedDuringHold >= 2,"The compositor must show changing pixels before release");
  } finally {
    await cdp.detach();
  }
  assert.deepEqual(stalledSplotches,[],"Splotches must paint changing values during a held drag");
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
      let color = false, mottle = false;
      for (const [i,params] of dispatches.entries()) {
        const name = names.get(params[0]);
        if (name === "luma" || name === "colourBoxes") color = true;
        if (name === "mottleEndpoint") mottle = true;
        if (name === "mottleCNNlm") stage = "chroma patch matching";
        else if (mottle) stage = "mottle preparation";
        else if (name === "liftWave" || name === "spotLift") stage = "guided lift";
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
  const recipes = strongerMottle
    ? require("../../prototypes/clean-grain-upgrade/mottle-review.cjs").recipe(true).timingVariants
      .filter(row=>!process.argv.includes("--cn-paired") || row[0]!=="aw")
    : [["current","Current Clean Grain",0,false]];
  const results = {};
  let previous = expectedClean(false);
  for (const [key,,upgrade,guarded] of recipes) {
    await page.evaluate(() => setZoomMode("fit"));
    await ready(page,{zoom:"fit",...previous});
    const timestamps = await installBaselineGpuTrace(page);
    const action = await beginBaselineAction(page,"fit",{guarded,upgrade,controls});
    const fit = await finishBaselineAction(page,{zoom:"fit",...expectedClean(guarded,upgrade)},action);
    const durations = timestamps ? await page.evaluate(() => window.cgReadFitTrace()) : null;
    if (durations) {
      const stages = ["wavelet bands","guided lift","splotches + shared color guides","fringe","grain fit"];
      if (upgrade) stages.push("mottle preparation");
      if (upgrade === 10) stages.push("chroma patch matching");
      for (const stage of stages) assert.ok(durations[stage]?.ms > 0,`No GPU timestamp for ${stage}`);
    }
    const zoomTimestamps = await installBaselineGpuTrace(page);
    const zoom = await finishBaselineAction(page,{zoom:100,...expectedClean(guarded,upgrade)},await beginBaselineAction(page,"zoom"));
    const zoomDurations = zoomTimestamps ? await page.evaluate(() => window.cgReadFitTrace()) : null;
    results[key] = {durations,fit,zoomDurations,zoom};
    previous = expectedClean(guarded,upgrade);
    console.log("Fit and zoom stage costs",JSON.stringify({recipe:key,durations,fitMs:fit.ms,zoomDurations,zoomMs:zoom.ms}));
  }
  fs.writeFileSync(path.join(output,"stage-costs.json"),JSON.stringify(strongerMottle ? results : results.current,null,2)+"\n");
}

function cpuProofPair(page,work,name) {
  const harness = global.HDRFinisherElectronTestHarness;
  const trace = process.env.HDR_FINISHER_TEST_DELIVERY_BOUNDARIES;
  assert.ok(trace, "Run with the unpackaged Electron test backend");
  return async (label, proof = false, keep = false) => {
    const file = path.join(work,`${path.parse(name).name}-${label}.jpg`);
    if (!proof) await harness.selectExportPath(file);
    const result = await page.evaluate(async proof => {
      const session = state.session.session_id;
      const settings = {format:"jpeg_ultrahdr",quality:90,dithering:"off",export_with_frame:false,edit_revision:state.editRevision};
      let suffix;
      if (proof) {
        Object.assign(settings,{full_size:true,force:true});
        suffix = "proof/artifact";
      } else {
        const grant = await desktop.chooseExportPath({suggestedName:"stronger-fringe.jpg",extension:".jpg",formatName:"JPEG Ultra HDR"});
        Object.assign(settings,{output_path:grant.path,path_grant:grant.grant});
        suffix = "export";
      }
      const response = await fetch(`/api/session/${session}/${suffix}`,{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(settings),
      });
      const result = await response.json();
      if (!response.ok) throw Error(JSON.stringify(result));
      return result;
    },proof);
    const row = JSON.parse(fs.readFileSync(trace,"utf8").trim().split("\n").at(-1));
    assert.equal(row.kind,proof ? "proof" : "export");
    assert.ok(row.accepted && row.renderer === "cpu" && !row.gpu_jobs.length
      && (!row.fallback_reason || row.fallback_reason === "CPU forced by HDR_FINISHER_FORCE_CPU_DELIVERY."),
      `Expected intentional CPU delivery, got ${JSON.stringify(row)}`);
    assert.equal(row.ceiling_nits,1000);
    assert.ok(row.attempts.length);
    for (const attempt of row.attempts) assert.ok(Number.isFinite(attempt.hdr.peak_nits) && attempt.hdr.peak_nits <= 1000);
    const decoded = row.attempts.at(-1).decoded_peak_nits;
    assert.ok(Number.isFinite(decoded) && decoded <= 1010);
    if (proof) {
      assert.equal(result.full_size,true);
      assert.equal(result.sha256,row.file_sha256);
    } else {
      assert.ok(result.accepted);
      assert.equal(createHash("sha256").update(fs.readFileSync(file)).digest("hex"),row.file_sha256);
      if (!keep) fs.unlinkSync(file);
    }
    return row;
  };
}

// Sample the same native region, changing one saved control at a time.
// Restoring the saved value must reproduce the original presented pixels.
async function reviewSliderStops(page, name, spec, first, settings) {
  const [, , zoom] = spec;
  const controls = settings.controls;
  const rows = [];
  const stops = ["color_splotches","color_noise","luminance","amount"];
  for (const control of stops) {
    let previous = controls[control];
    for (const stop of [0, .5, 1, "restore"]) {
      const restoring = stop === "restore";
      const value = restoring ? controls[control] : stop;
      if (previous !== value) {
        const after = await page.evaluate(async ([control,value]) => {
          const before = state.acceptedPresentation.generation;
          await commitDenoiseControl(control,value);
          return before;
        },[control,value]);
        await ready(page,{method:"clean_grain", zoom, after});
      }
      const label = control + "-" + (restoring ? "restore" : value*100);
      const shot = await baselineScreenshot(page,name,spec,label);
      assert.equal(shot.route,"gpu");
      assert.deepEqual(shot.controls,{...controls,[control]:value});
      assert.deepEqual(shot.sourceRect,first.sourceRect);
      const file = path.join(output,shot.file);
      const hash = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
      if (restoring) {
        assert.equal(hash,first.sha256,control+" did not restore the original picture");
        fs.unlinkSync(file);
      } else {
        rows.push({control,value,file:shot.file,sha256:hash});
      }
      previous = value;
    }
    console.log(name,spec[0],control,"0/50/100 restored");
  }
  return rows;
}

// Run the author and each replay in separate Electron processes. Each replay
// must read the exact same project, including the saved mottle preference.
async function reviewCleanGrainRecipe(page) {
  const sliders = process.argv.includes("--slider-comparison");
  const record = process.argv.includes("--record-projects");
  assert.equal(await page.evaluate(() => window.HDRDenoiseQuality?.preparedGrain),true);
  const capture = process.argv.includes("--capture-correction");
  const verify = process.argv.includes("--verify-correction");
  assert.ok([record,capture,verify].filter(Boolean).length <= 1);
  const variant = record ? "saved" : capture ? "corrected" : verify ? "replay" : "release";
  const cases = [
    ["DSC00786.ARW", [["body","Shadow on camera body",100,3424,432],["s7","Blue S and metal 7",200,5072,2388]]],
    ["DSC05622.ARW", [["eye","Eye and lashes",200,4450,1547],["cheek","Skin texture",100,4172,1770]]],
    ["DSC00512.ARW", [["logo","Logo and earbud rim",200,2460,1968]]],
  ];
  if (sliders) {
    cases[0][1].push(["redT","Red T and its surround",100,5576,456]);
    cases.push(["DSC05293.ARW", [["chair","Warm chair",100,760,4488],["table","Table",100,3256,4736],["seat","Booth seat",100,6176,3728]]],
      ["DSC04375.ARW", [["clean","ISO 100",100,3360,2320]]]);
  }
  const digest = file => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  const selected = cases.filter(([name]) => !only || name === only);
  assert.ok(selected.length,"Unknown recipe photo");
  for (const [name,crops] of selected) {
    const id = path.parse(name).name;
    const project = path.join(output,id+".hdrfinisher");
    const receipt = label => path.join(output,id+"-"+label+".json");
    const saved = !record && JSON.parse(fs.readFileSync(receipt("saved"),"utf8"));
    if (capture) assert.ok(!fs.existsSync(receipt(variant)), "Keep the first correction receipt");
    const reference = verify ? JSON.parse(fs.readFileSync(receipt("corrected"),"utf8")) : saved;
    const logo = id === "DSC00512";
    console.log(variant,name,"opening");
    if (record) {
      assert.ok(!fs.existsSync(project),"Use a new review directory when recording projects");
      await openBaselinePhoto(page,name);
      await page.evaluate(async ({portrait,logo}) => {
        if (logo) {
          Object.assign(state.adjustments.hdr,{highlight_section_enabled:true,
            highlight_compression_mode:"clip",highlight_compression_target_nits:1000});
          markGlobalEditDirty();
          if (!await syncGlobalEditState()) throw Error("Highlight limit did not save");
        }
        if (portrait) {
          Object.assign(state.denoise.controls,{amount:.8,luminance:.85,color_noise:.9,detail_recovery:.35,
            protect_color_edges:true,color_splotches:.8});
          if (!await persistDenoiseSettings()) throw Error("Portrait settings did not save");
        }
        await setDenoiseEnabled(true);
      },{portrait:id==="DSC05622",logo});
    } else {
      assert.equal(digest(project),saved.projectHash,"Saved project changed");
      await page.evaluate(async file => {
        state.appPreferences.gradeAutosave = false;
        await openProjectFromPath(await desktop.grantProjectPath(file,"project-open"));
        setZoomMode("fit");
      },project);
    }
    const options = {method:"clean_grain"};
    await ready(page,{...options,zoom:"fit"});
    const denoise = await page.evaluate(() => state.editDocument.denoise);
    assert.ok(denoise.enabled && denoise.controls.stronger_mottle_removal);
    assert.equal(await page.locator("#denoise-stronger-mottle-removal").evaluate(
      box => box.disabled && box.closest(".checkbox-row").classList.contains("hidden")),true);
    if (record) {
      assert.equal(await page.evaluate(async file => {
        const grant = await desktop.grantProjectPath(file,"project-save");
        const {response} = await projectIo.saveDesktopProject(fetch,{
          sessionId:state.session.session_id, projectGrant:grant.grant});
        return response.ok;
      },project),true);
    } else {
      assert.deepEqual(denoise,saved.denoise);
      assert.deepEqual(denoise,reference.denoise);
      assert.equal(saved.projectHash,reference.projectHash);
    }
    const result = {name,variant,projectHash:digest(project),denoise,views:[]};
    for (const [key,subject,zoom,x,y] of crops) {
      await frame(page,[key,zoom,x,y]);
      await ready(page,{...options,zoom});
      const crop = await baselineScreenshot(page,name,[key,subject,zoom,x,y,960,600],variant);
      assert.equal(crop.route,"gpu");
      const view = {key,subject,zoom,file:crop.file,sourceRect:crop.sourceRect,sha256:digest(path.join(output,crop.file))};
      if (!record) {
        const original = reference.views.find(r => r.key === key);
        if (original) assert.deepEqual(view.sourceRect,original.sourceRect);
        else assert.ok(sliders && capture && key === "redT","Missing reference for "+key);
        if (!capture) assert.equal(view.sha256,original.sha256,"Reopen changed "+key);
      }
      result.views.push(view);
      console.log(variant,key,view.sourceRect,view.sha256.slice(0,12));
      if (sliders) view.sliders = await reviewSliderStops(page,name,
        [key,subject,zoom,x,y,960,600],view,denoise);
    }
    if (logo && !record) {
      await page.evaluate(() => setZoomMode("fit"));
      await ready(page,{...options,zoom:"fit"});
      const work = fs.mkdtempSync(path.join(output,"export-"));
      try {
        const deliver = cpuProofPair(page,work,name);
        const exported = await deliver(variant,false,true);
        const proof = await deliver("proof",true);
        assert.deepEqual(exported.attempts,proof.attempts,"Proof and Export encoder inputs differ");
        assert.equal(exported.file_sha256,proof.file_sha256);
        const file = path.join(work,id+"-"+variant+".jpg");
        const png = await page.evaluate(async data => {
          const image = await createImageBitmap(await (await fetch("data:image/jpeg;base64,"+data)).blob());
          const canvas = document.createElement("canvas");
          canvas.width=960; canvas.height=600;
          canvas.getContext("2d").drawImage(image,1980,1668,960,600,0,0,960,600);
          image.close();
          return canvas.toDataURL().split(",")[1];
        },fs.readFileSync(file).toString("base64"));
        const picture = id+"-export-"+variant+".png";
        fs.writeFileSync(path.join(output,picture),Buffer.from(png,"base64"));
        result.delivery = {file:picture,sha256:exported.file_sha256,proofIdentical:true,
          peak:exported.attempts.at(-1).hdr.peak_nits,decoded:exported.attempts.at(-1).decoded_peak_nits};
        if (verify) assert.equal(result.delivery.sha256,reference.delivery.sha256,"Reopened export changed");
        console.log(variant,"delivery",result.delivery);
      } finally { fs.rmSync(work,{recursive:true,force:true}); }
    }
    assert.equal(digest(project),result.projectHash);
    fs.writeFileSync(receipt(variant),JSON.stringify(result,null,2)+"\n");
  }
}

// Exercise the saved control without either experiment flag. Reference
// both RAWs with the same native pixels and calibration as Grade.
async function verifyStrongerFringe(page) {
  const {getRows,installStockShader} = require("../../prototypes/clean-grain-upgrade/phase2-parity.cjs");
  fs.mkdirSync(output,{recursive:true});
  const work = fs.mkdtempSync(path.join(output,"scratch-"));
  const box = page.locator("#denoise-stronger-fringe-repair");
  const parent = page.locator("#denoise-clean-fringes");
  const photos = ["P7310465.ORF","DSCF6495.RAF"];
  const receipt = [];
  const stockRevision = process.env.HDR_FINISHER_COMPARE_CLEAN_GRAIN_REVISION;
  const oldCpu = stockRevision ? path.join(work,"previous.py") : null;
  try {
    for (const name of photos) {
      if (only && name !== only) continue;
      await openBaselinePhoto(page,name);
      const header = page.locator('[data-group="denoise"] .group-toggle');
      if (await header.getAttribute("aria-expanded") === "false") await header.click();
      assert.equal(await box.isChecked(),false,"The saved switch defaults off");
      await page.locator("#denoise-bypass").click();
      await ready(page,{zoom:"fit",...expectedClean(false)});
      assert.equal(await box.isEnabled(),true);
      if (await installStockShader(page)) {
        fs.writeFileSync(oldCpu,execFileSync("git",["show",
          `${stockRevision}:codebase/backend/hdr_finisher/denoise_clean_split.py`],{cwd:path.resolve(__dirname,"../..")}));
      }

      const crops = baselinePhotos.find(([photo]) => photo === name)[2];
      const [cropId,,,cropX,cropY] = crops[0];
      const capturePresented = async () => {
        const info = await page.evaluate(([x,y]) => {
          const image = activePreviewElement().getBoundingClientRect();
          return {
            generation:state.acceptedPresentation.generation,
            clip:{x:Math.round(image.left+x*image.width)-48,y:Math.round(image.top+y*image.height)-48,width:96,height:96},
          };
        },[cropX,cropY]);
        const pixels = await page.screenshot({clip:info.clip,
          style:".grade-preview-navigator,.zoom-nav,.navigation-thumbnail,.overview-panel,#navigation-thumbnail,#zoom-overview,#navigation-thumb {visibility:hidden !important}"});
        return {...info,sha256:createHash("sha256").update(pixels).digest("hex")};
      };
      const before = await capturePresented();
      await box.check();
      await ready(page,{zoom:"fit",after:before.generation,...expectedClean(true)});
      const on = await capturePresented();
      assert.equal(await page.evaluate(() => state.editDocument.denoise.controls.stronger_fringe_repair),true);
      await box.uncheck();
      await ready(page,{zoom:"fit",after:on.generation,...expectedClean(false)});
      const off = await capturePresented();
      assert.deepEqual(on.clip,before.clip);
      assert.deepEqual(off.clip,before.clip);
      assert.notEqual(on.sha256,before.sha256,`${name}/${cropId}: the presented Grade fringe did not change`);
      assert.equal(off.sha256,before.sha256,`${name}/${cropId}: the presented Grade crop did not restore stock pixels`);
      await box.check();
      await ready(page,{zoom:"fit",after:off.generation,...expectedClean(true)});
      await parent.uncheck();
      await ready(page,{zoom:"fit",...expectedClean(false),cleanFringes:false});
      assert.equal(await box.isVisible(),false);
      await parent.check();
      await ready(page,{zoom:"fit",...expectedClean(true)});
      assert.equal(await box.isChecked(),true,"Turning the parent off must retain the stronger setting");

      const [width,height] = await page.evaluate(() => {
        const {width,height} = state.gpuPreview.denoiseSourceSelector.cache.grain;
        return [width,height];
      });
      const cases = [];
      for (const [id,,zoom,x,y] of crops) {
        if (id === crops[0][0]) {
          await frame(page,[id,zoom,x,y],true);
          await ready(page,{zoom,...expectedClean(true)});
        }
        const crop = {id,sourceRect:[Math.round(x*width-80),Math.round(y*height-80),160,160]};
        const {images,...meta} = await getRows(page,crop,[["current",0,false],["stronger",0,true]]);
        for (const [key,bytes] of Object.entries(images)) {
          fs.writeFileSync(path.join(work,key+".rgba16f"),Buffer.from(bytes,"base64"));
        }
        const metaFile = path.join(work,"meta.json");
        fs.writeFileSync(metaFile,JSON.stringify({...meta,savedStronger:true,oldCpu}));
        const result = JSON.parse(execFileSync(pythonExecutable(),[
          path.resolve(__dirname,"../../prototypes/clean-grain-upgrade/phase2_parity.py"),metaFile],{encoding:"utf8"}));
        for (const v of Object.values(result.variants)) assert.ok(v.mean < 1 && v.p99 < 3,`${name}/${id}: ${JSON.stringify(v)}`);
        if (stockRevision) assert.ok(result.previousEqual && result.previousCpuEqual,"Stock pixels changed");
        cases.push({id,...result});
      }
      // By saving a preset value through the normal group-preset reader we
      // test the same schema that is used when reopening a grade.
      assert.equal(await page.evaluate(() => currentGroupPresetValues(
        {group:"denoise",paths:groupPresetPaths("denoise")})["denoise.controls"].stronger_fringe_repair),true);

      await page.evaluate(async () => {
        setZoomMode("fit");
        Object.assign(state.adjustments.hdr,{exposure:3,highlight_section_enabled:true,
          highlight_compression_mode:"clip",highlight_compression_target_nits:1000});
        markGlobalEditDirty();
        if (!await syncGlobalEditState() || !state.editDocument.global_adjustments.hdr.highlight_section_enabled)
          throw Error("The 1000-nit HDR grade did not save");
      });
      const deliver = cpuProofPair(page,work,name);
      const enabled = await deliver("stronger");
      const proof = await deliver("proof",true);
      await box.uncheck();
      await ready(page,{zoom:"fit",...expectedClean(false)});
      const stock = await deliver("stock");
      assert.notEqual(enabled.attempts[0].hdr.sha256,stock.attempts[0].hdr.sha256,"Export ignored the switch");
      assert.deepEqual(enabled.attempts,proof.attempts,"Proof and export must agree at finished pixels and codec input");
      assert.equal(enabled.file_sha256,proof.file_sha256,"Full-size Proof must match the delivered file");
      const {hdr,decoded_peak_nits:decoded} = enabled.attempts.at(-1);
      const result = {name,presentedFit:{cropId,before,on,off},cases,
        proofExport:{mean:0,p99:0,encodedFilesEqual:true,preEncodePeak:hdr.peak_nits,decodedPeak:decoded}};
      receipt.push(result);
      fs.writeFileSync(path.join(output,"receipt.json"),JSON.stringify(receipt,null,2)+"\n");
      console.log(JSON.stringify(result));
    }
    assert.ok(receipt.length,"No selected test photo");
  } finally {
    fs.rmSync(work,{recursive:true,force:true});
  }
}

async function verifyCnToggle(page) {
  const name = "DSC00786.ARW";
  await openBaselinePhoto(page,name);
  const header = page.locator('[data-group="denoise"] .group-toggle');
  if (await header.getAttribute("aria-expanded") === "false") await header.click();
  const box = page.locator("#denoise-stronger-mottle-removal");
  const stockFile = path.join(output,"stock-receipt.json");
  await page.evaluate(async () => {
    await commitDenoiseControl("amount",.60);
    await commitDenoiseControl("color_noise",.75);
  });
  await page.locator("#denoise-bypass").click();
  const capture = async variant => {
    const crop = await baselineScreenshot(page,name,null,variant);
    return {file:crop.file, clip:crop.clip,
      hash:createHash("sha256").update(fs.readFileSync(path.join(output,crop.file))).digest("hex")};
  };
  if (recordCnStock) {
    assert.equal(await box.count(),0,"Capture stock on the pre-CN app");
    await ready(page,{zoom:"fit",...expectedClean(false)});
    const stock = await capture("stock");
    const revision = execFileSync("git",["rev-parse","HEAD"],{cwd:path.resolve(__dirname,"../.."),encoding:"utf8"}).trim();
    fs.writeFileSync(stockFile,JSON.stringify({revision,...stock},null,2)+"\n");
    console.log(JSON.stringify({revision,...stock}));
    return;
  }
  assert.equal(await box.isChecked(),true,"CN defaults on");
  await ready(page,{zoom:"fit",...expectedClean(false),cn:true});
  await box.uncheck();
  await ready(page,{zoom:"fit",...expectedClean(false),cn:false});
  const savedChoice = async expected => {
    const values = await page.evaluate(() => [
      state.editDocument.denoise.controls.stronger_mottle_removal,
      currentGroupPresetValues({group:"denoise",paths:groupPresetPaths("denoise")})["denoise.controls"]
        .stronger_mottle_removal,
    ]);
    assert.deepEqual(values,[expected,expected],"Edit and preset must retain the exact toggle value");
  };
  const before = await capture("before");
  await savedChoice(false);
  await box.check();
  await ready(page,{zoom:"fit",...expectedClean(false),cn:true});
  const on = await capture("on");
  await savedChoice(true);
  await box.uncheck();
  await ready(page,{zoom:"fit",...expectedClean(false),cn:false});
  const off = await capture("off-again");
  await savedChoice(false);
  assert.deepEqual([on.clip,off.clip],[before.clip,before.clip]);
  assert.notEqual(before.hash,on.hash);
  assert.equal(before.hash,off.hash);
  if (fs.existsSync(stockFile)) {
    const stock = JSON.parse(fs.readFileSync(stockFile));
    assert.deepEqual([before.clip,before.hash],[stock.clip,stock.hash],`The off crop differs from ${stock.revision}`);
  }
  const receipt = {before,on,off};
  fs.writeFileSync(path.join(output,"toggle-receipt.json"),JSON.stringify(receipt,null,2)+"\n");
  console.log(JSON.stringify(receipt));
}

function portraitWarmth(shot) {
  const {PNG} = require("playwright-core/lib/utilsBundle");
  const {data,width,height} = PNG.sync.read(fs.readFileSync(path.join(output,shot.file)));
  const [left,top,w,h] = shot.sourceRect;
  // Both patches of this portrait are warm even at full Splotches.
  // Average a small area to avoid testing individual grain samples.
  const samples = {};
  for (const [part,x,y] of [["nostril",5614,2484],["lip",5400,3092]]) {
    const x0 = Math.round((x-left)*width/w), y0 = Math.round((y-top)*height/h);
    const radius = Math.round(10*width/w);
    assert.ok(x0>=radius && y0>=radius && x0+radius<width && y0+radius<height,part+" outside capture");
    let warmth = 0;
    for (let py=y0-radius;py<=y0+radius;py++) {
      for (let px=x0-radius;px<=x0+radius;px++) {
        const at = 4*(py*width+px);
        warmth += data[at]-data[at+2];
      }
    }
    samples[part] = warmth / (2*radius+1)**2;
  }
  return samples;
}

async function runBaseline(page) {
  assert.ok(recipeReview || cnQuality || edgeReview || mottleReview || !only || baselinePhotos.some(([name]) => name === only), `Unknown photo ${only}`);
  page.on("pageerror", error => console.error("Grade",error));
  page.on("console", msg => {
    if (["warning","error"].includes(msg.type()) && /query set|webgpu|gpu validation/i.test(msg.text())) {
      console.error("Grade GPU",msg.text().slice(0,300));
    }
  });
  await page.goto(process.env.HDR_FINISHER_URL);
  await page.waitForFunction(() => state.gpuPreview?.available,null,wait);
  if (recipeReview && process.argv.includes("--portrait-colour")) {
    const name="DSC05622.ARW";
    await openBaselinePhoto(page,name);
    await page.evaluate(async()=>{
      Object.assign(state.denoise.controls,{amount:.6,luminance:.5,color_noise:1,detail_recovery:.5,
        grain_evenness:1,clean_splotches:true,protect_color_edges:false,color_splotches:1,splotch_size:"large"});
      if(!await persistDenoiseSettings())throw Error("Settings rejected");
      await setDenoiseEnabled(true);
    });
    await ready(page,{method:"clean_grain",zoom:"fit"});
    const mottle = page.locator("#denoise-stronger-mottle-removal");
    assert.equal(await mottle.evaluate(input => getComputedStyle(input.closest(".checkbox-row")).display),"none");
    for (const zoom of [37,100]) {
      const crop=["mouth"+zoom,"Colour near nose and lips",zoom,5440,2810,940,900];
      await frame(page,[crop[0],zoom,crop[3],crop[4]]);
      await ready(page,{method:"clean_grain",zoom});
      let original;
      for(const value of [1,0,1]){
        if(await page.evaluate(()=>state.denoise.controls.color_splotches)!==value){
          const after=await page.evaluate(async value=>{
            const before=state.acceptedPresentation.generation;
            await commitDenoiseControl("color_splotches",value);
            return before;
          },value);
          await ready(page,{method:"clean_grain",zoom,after});
        }
        const shot=await baselineScreenshot(page,name,crop,String(value));
        console.log(shot.file,shot.route,shot.sourceRect);
        const samples = portraitWarmth(shot);
        if (!value) original = samples;
        else if (original) {
          for (const part of Object.keys(samples)) {
            assert.ok(original[part]>0 && samples[part]>original[part]/2,
              part+" lost warm colour at "+zoom+"%: "+JSON.stringify({original,samples}));
          }
        }
        assert.equal(shot.route,"gpu");
      }
    }
    return;
  }
  if (recipeReview) return reviewCleanGrainRecipe(page);
  if (cnCheck) return verifyCnToggle(page);
  if (cnQuality) return require("./helpers/clean-grain-cn-review.cjs").run({
    page,output,only,python:pythonExecutable(),openPhoto:openBaselinePhoto,ready,frame,
  });
  if (strongerCheck) return verifyStrongerFringe(page);
  if (upgradeReview || mottleReview) assert.equal(await page.evaluate(() => window.hdrFinisherDesktop.cleanGrainUpgrade), true,
    "Set HDR_FINISHER_CLEAN_GRAIN_UPGRADE=1");
  if (strongerMottle) await page.evaluate(async () => {
    for (const mottle of [2,3]) await state.gpuPreview.ensureCleanGrainMottlePipelines(mottle);
  });
  if (strongerMottle && process.argv.includes("--compile")) return;
  if (upgradeReview && process.argv.includes("--parity")) {
    const {run} = require("../../prototypes/clean-grain-upgrade/phase2-parity.cjs");
    const enable = async page => {
      await page.evaluate(() => setDenoiseEnabled(true));
      await ready(page,{zoom:"fit",...expectedClean(false)});
    };
    return run({page,output,only,python:pythonExecutable(),openPhoto:openBaselinePhoto,enable});
  }
  if (process.argv.includes("--slider-replay")) return replayCleanGrainSliders(page);
  if (process.argv.some(arg => ["--timing","--stages","--timing-smoke","--drag-stress"].includes(arg))) return timeBaseline(page);
  if (mottleReview) return require("../../prototypes/clean-grain-upgrade/mottle-review.cjs").run({
    page,output,only,python:pythonExecutable(),openPhoto:openBaselinePhoto,ready,frame,expectedClean,strongerMottle,
  });
  if (edgeReview) return require("../../prototypes/clean-grain-upgrade/edge-review.cjs").run({
    page,output,only,python:pythonExecutable(),openPhoto:openBaselinePhoto,ready,frame,expectedClean,
  });
  return captureBaseline(page);
}

async function main() {
  assert.ok(global.HDRFinisherElectronTestHarness, "Use run-in-electron.js under the GPU lock");
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const rows = [], timings = [];
  if (baseline || upgradeReview || edgeReview || mottleReview || strongerCheck) {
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
        const guarded = await capture("clean-guarded",{...clean,guarded:true},
          () => page.locator("#denoise-stronger-fringe-repair").check());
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
