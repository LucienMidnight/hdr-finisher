"use strict";

const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
const reusePhoto = require("./helpers/reuse-test-photo.cjs");
const {pythonExecutable} = require("../tools/lib/platform.cjs");

const prior = path.resolve(__dirname,"../output/review/high-iso-denoise/step36");
const output = path.join(path.dirname(prior),"step36b");
const wait = {timeout:120000};
const checkbox = "#denoise-high-iso-stronger-halo-cleanup";
const photos = [
  ["DSC00512.ARW", ["logo",394,2470,1970,720,570]],
  ["DSC05293.ARW", ["specular",250,7390,984,940,740]],
];

async function ready(page, {method = null, zoom = null, after = -1, pilot = null, color = 1} = {}) {
  await page.waitForFunction(({method,zoom,after,pilot,color}) => {
    const runtime = state.denoiseRuntime[state.currentView];
    if (method && runtime.error) throw Error(runtime.error);
    const f = state.acceptedPresentation;
    if (!f?.exact || f.generation <= after || !previewIdleNow() || !presentationCoversView(state.currentView,f)) return false;
    if (zoom === null && state.zoomMode !== "fit") return false;
    if (zoom && (state.zoomMode !== "custom" || state.zoomPercent !== zoom || !els.previewCanvas.hdrFrameRegion)) return false;
    if (!method) return viewerState().status === "ready" && !f.denoiseEnabled;
    if (f.grainRoute?.method !== method || f.grainRoute.route !== "gpu") return false;
    const controls = state.gpuPreview.denoiseSourceSelector?.controls;
    return controls?.cleanFringes === true && (method !== "high_iso" ||
      (controls.highIsoColor === color && controls.highIsoStrongerHaloCleanup === (pilot === "fix2")));
  },{method,zoom,after,pilot,color},wait).catch(async error => {
    console.error("Grade readiness",JSON.stringify({method,zoom,after,pilot,color,got:await page.evaluate(() => ({
      zoom:state.zoomPercent, mode:state.zoomMode, error:state.denoiseRuntime[state.currentView]?.error,
      frame:state.acceptedPresentation, controls:state.gpuPreview.denoiseSourceSelector?.controls,
    }))}));
    throw error;
  });
}

async function frame(page, [,zoom,x,y]) {
  await page.evaluate(zoom => setCustomZoom(zoom),zoom);
  await page.waitForFunction(zoom => state.zoomMode === "custom" && state.zoomPercent === zoom
    && !pendingCustomZoom(),zoom,wait);
  await page.evaluate(([x,y]) => {
    const {width,height} = state.session.source, view = els.dropzone;
    const v = view.getBoundingClientRect();
    const r = activePreviewElement().getBoundingClientRect();
    view.scrollLeft += r.left+x*r.width/width-v.left-view.clientWidth/2;
    view.scrollTop += r.top+y*r.height/height-v.top-view.clientHeight/2;
  },[x,y]);
}

async function screenshot(page, [id,zoom,,,width,height], label, rows) {
  const info = await page.evaluate(([width,height]) => {
    const v = els.dropzone, r = v.getBoundingClientRect(), d = devicePixelRatio;
    const w = Math.min(Math.floor(v.clientWidth)-8,Math.floor(width/d));
    const h = Math.min(Math.floor(v.clientHeight)-8,Math.floor(height/d));
    const x = Math.floor(r.left+(v.clientWidth-w)/2);
    const y = Math.floor(r.top+(v.clientHeight-h)/2);
    return {clip:{x,y,width:w,height:h}, zoom:state.zoomPercent, physicalScale:d, window:[innerWidth,innerHeight],
      viewport:[v.scrollLeft,v.scrollTop], region:state.acceptedPresentation.region,
      route:state.acceptedPresentation.grainRoute?.route, lane:state.currentView, exposure:state.adjustments.hdr.exposure,
      lens:state.editDocument.source.raw_import_settings.lens.mode};
  },[width,height]);
  assert.equal(info.exposure,0,"Use natural exposure");
  assert.equal(info.zoom,zoom);
  assert.deepEqual(info.window,[1408,794]);
  assert.equal(info.route,"gpu");
  const file = path.join(output,`${id}-${label}.png`);
  await page.screenshot({path:file,clip:info.clip,
    style:"#navigation-thumb {visibility:hidden !important}"});
  rows.push({id,label,file,...info});
  console.log("Screenshot",id,label);
}

async function installTrace(page) {
  await page.evaluate(() => {
    const renderer = state.gpuPreview;
    const record = renderer.recordStage;
    const api = window.HDRHighIsoGpu;
    window.haloTrace = { stages:[], tileCalls:0 };
    renderer.recordStage = function(stage, detail) {
      if (stage.startsWith("high-iso-")) haloTrace.stages.push({stage,...detail});
      return record.call(this,stage,detail);
    };
    window.HDRHighIsoGpu = {...api, async create(...args) {
      const module = await api.create(...args);
      return {...module, prepareTile(options) {
        haloTrace.tileCalls++;
        return module.prepareTile(options);
      }};
    }};
  });
}

async function traceCoverage(page) {
  await page.evaluate(() => {
    const trace = window.haloCoverage = {covered:0, missing:0, stopped:false};
    const sample = () => {
      if (trace.stopped) return;
      const frame = state.acceptedPresentation;
      const element = activePreviewElement();
      const image = element?.getBoundingClientRect();
      const viewport = els.dropzone.getBoundingClientRect();
      const visible = element?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
      if (frame?.grainRoute?.method === "high_iso" && visible && image.width > 0 && image.height > 0
          && image.left < viewport.right && image.right > viewport.left
          && image.top < viewport.bottom && image.bottom > viewport.top) trace.covered++;
      else trace.missing++;
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  return () => page.evaluate(() => { haloCoverage.stopped = true; return haloCoverage; });
}

function compareApprovedCrops(id) {
  const python = [
    "from pathlib import Path",
    "from PIL import Image, ImageChops",
    "import json, sys",
    "sys.path.insert(0, sys.argv[1])",
    "from review import lab, colour, np",
    "current, prior, ident = Path(sys.argv[2]), Path(sys.argv[3]), sys.argv[4]",
    "def picture(folder, mode): return folder / f'{ident}-{mode}.png'",
    "old = Image.open(picture(current, 'fix1')).convert('RGB')",
    "held = Image.open(picture(current, 'pending')).convert('RGB')",
    "assert old.size == held.size and not ImageChops.difference(old, held).getbbox(), 'Previously drawn frame must stay pixel-identical'",
    "def metrics(a, b):",
    "    assert a.shape == b.shape, 'The crop must keep its approved framing'",
    "    de = colour.delta_E(a, b, method='CIE 2000')",
    "    return dict(mean=float(de.mean()), p99=float(np.quantile(de, .99)))",
    "result = {}",
    "for mode, other in [('fix1', 'fix2'), ('fix2', 'fix1')]:",
    "    actual = lab(picture(current, mode))",
    "    match = metrics(actual, lab(picture(prior, mode)))",
    "    wrong = metrics(actual, lab(picture(prior, other)))",
    "    assert match['mean'] < 1 and match['p99'] < 3, (mode, match)",
    "    assert match['mean'] < wrong['mean'], (mode, match, wrong)",
    "    result[mode] = {**match, 'other_mode_mean': wrong['mean']}",
    "print(json.dumps(result))",
  ].join("\n");
  const helpers = path.resolve(__dirname,"../../prototypes/high-iso-denoise/step36-halo-pilot");
  return JSON.parse(execFileSync(pythonExecutable(),["-W","ignore","-c",python,helpers,output,prior,id],{encoding:"utf8"}));
}

async function zoomRecipeReview(page) {
  const name = "DSC05293.ARW";
  const file = reusePhoto(name,path.resolve(__dirname,"../output/gpu-raw",name));
  const scratch = path.join(path.dirname(output),"step36c");
  fs.mkdirSync(scratch,{recursive:true});
  const rows = [];
  const clock = () => performance.now();
  const stages = () => page.evaluate(() => haloTrace.stages.slice());
  const frameReady = (zoom, stronger, fringes) => page.waitForFunction(({zoom,stronger,fringes}) => {
    const f = state.acceptedPresentation, runtime = state.denoiseRuntime[state.currentView];
    if (runtime.error) throw Error(runtime.error);
    if (!f?.exact || !previewIdleNow() || pendingCustomZoom() || state.zoomRefinementTimer
        || !presentationCoversView(state.currentView,f) || f.processedLongEdge !== requiredProcessingLongEdge()
        || f.gradeKey !== currentWholeFrameKey(state.currentView) || viewerState().status !== "ready") return false;
    if (zoom == null ? state.zoomMode !== "fit" : state.zoomMode !== "custom" || Math.abs(state.zoomPercent-zoom)>1) return false;
    const controls = state.gpuPreview.denoiseSourceSelector?.controls;
    return f.grainRoute?.method === "high_iso" && f.grainRoute.route === "gpu"
      && controls?.highIsoStrongerHaloCleanup === stronger && controls.cleanFringes === fringes;
  },{zoom,stronger,fringes},wait);
  const prewarmed = () => page.waitForFunction(() => {
    const renderer = state.gpuPreview;
    const source = renderer.matchingHighIsoPicture(state.session.session_id,highIsoSourceOptions());
    const size = gpuFrameSizeAt(denoiseUnderlayerEdge());
    if (!source?.hasFit(size.width,size.height)) return false;
    return source.zoomEdges()[0] || false;
  },null,{ timeout:45000 }).then(handle => handle.jsonValue()).catch(async error => {
    console.error("High ISO warmup",await page.evaluate(() => ({
      zoom:state.zoomPercent, idle:previewIdleNow(), runtime:state.denoiseRuntime[state.currentView].status,
      zoomTimer:state.zoomRefinementTimer, zoomInFlight:Boolean(state.zoomRefinementInFlight),
      pending:Boolean(activeHighIsoFitRefresh(state.currentView)), stages:haloTrace.stages.slice(-5),
    })));
    throw error;
  });
  const openAt = zoom => page.evaluate(zoom => zoom == null ? setZoomMode("fit") : setCustomZoom(zoom),zoom);
  const wheel = async target => {
    const {x,y,percent} = await page.evaluate(() => {
      const r = els.dropzone.getBoundingClientRect();
      return {x:r.left+r.width/2,y:r.top+r.height/2,percent:requestedZoomPercent()};
    });
    const delta = Math.log(percent/target)/0.0022;
    const steps = Math.max(5,Math.ceil(Math.abs(delta)/22));
    await page.mouse.move(x,y);
    for (let i=0;i<steps;i++) await page.mouse.wheel(0,delta/steps);
  };
  const startCoverage = () => page.evaluate(() => {
    const probe = window.recipeZoomCoverage = { fit:0, patch:0, missing:0, stop:false };
    const sample = () => {
      if (probe.stop) return;
      const canvas = els.previewCanvas, base = canvas.hdrWholeFrame, region = canvas.hdrFrameRegion;
      const detail = canvas.hdrSharpDetail?.element || els.previewDenoiseDetail;
      if (region && !detail.hidden && sharpPatchCoversViewport(region)) probe.patch++;
      else if (base?.sessionId === state.session.session_id && base.geometrySignature === geometrySignature()
          && canvas.width > 1 && canvas.height > 1 && canvas.checkVisibility()) probe.fit++;
      else probe.missing++;
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  let coverageStarted = false;
  try {
    await page.evaluate(async file => {
      state.appPreferences.gradeAutosave = false;
      await openStagedDesktopSource({...await desktop.grantSourcePath(file),rawImportSettings:{lens:{mode:"auto"}}});
    },file);
    await ready(page);
    const header = page.locator('[data-group="denoise"] .group-toggle');
    if (await header.getAttribute("aria-expanded") === "false") await header.click();
    await page.locator("#denoise-method").selectOption("high_iso");
    const save = () => page.waitForResponse(res => res.url().includes("/denoise-high-iso/fit-cache?")
      && res.request().method() === "PUT" && res.status() === 204,wait);
    const saveDefault = save();
    void saveDefault.catch(() => {});
    await page.locator("#denoise-bypass").click();
    await frameReady(null,false,true);
    await saveDefault;
    await startCoverage();
    coverageStarted = true;
    for (const [id,control,checked,stronger,fringes] of [
      ["stronger",checkbox,true,true,true],
      ["fringes","#denoise-clean-fringes",false,true,false],
    ]) {
      await openAt(234);
      await frameReady(234,id === "fringes",true);
      const prior = (await stages()).length;
      const started = clock();
      await page.locator(control).setChecked(checked);
      await frameReady(234,stronger,fringes);
      const nativeMs = clock()-started;
      let coldMotionMs;
      if (id === "stronger") {
        const motionAt = clock();
        // Move while the new whole-picture terms are still cold. The scroll
        // must reach its target even though only the previous Fit can cover it.
        await wheel(58.8);
        await page.waitForFunction(() => Math.abs(state.zoomPercent-58.8) < 1 && !pendingCustomZoom(),null,{timeout:3000});
        coldMotionMs = clock()-motionAt;
      }
      const middle = await prewarmed();
      const preparedMs = clock()-started;
      if (id === "stronger") await frameReady(58.8,stronger,fringes);
      const fitSteps = (await stages()).slice(prior).filter(s => s.stage === "high-iso-fit-planes");
      assert.equal(fitSteps.length,1,"Prepare Fit once for the new recipe while still zoomed");
      assert.equal(fitSteps[0].middleZoom,middle);
      const before = (await stages()).length;
      const sharp = clock();
      await wheel(47.2);
      await frameReady(47.2,stronger,fringes);
      const wheelMs = clock()-sharp;
      assert.equal(await page.evaluate(() => state.acceptedPresentation.processedLongEdge),middle);
      assert.equal((await stages()).slice(before).filter(s => /-(fit|display)-planes$/.test(s.stage)).length,0,
        "Zoom-out must reuse the prepared middle instead of reconstructing the whole level or viewport");
      await openAt(null);
      await frameReady(null,stronger,fringes);
      assert.equal((await stages()).filter(s => s.stage === "high-iso-fit-planes").length,
        (await stages()).slice(0,before).filter(s => s.stage === "high-iso-fit-planes").length,"Fit must also reuse its terms");
      rows.push({id,nativeMs,coldMotionMs,preparedMs,wheelMs,middle,fit:fitSteps[0]});
    }
    await page.locator("#denoise-clean-fringes").check();
    await frameReady(null,true,true);
    await openAt(100);
    await frameReady(100,true,true);
    const prior = (await stages()).length;
    const started = clock();
    await page.locator(checkbox).uncheck();
    await frameReady(100,false,true);
    await page.waitForFunction(index => haloTrace.stages.slice(index).some(s => s.stage === "high-iso-fit-planes"),prior,wait);
    const restoreMs = clock()-started;
    const restore = (await stages()).slice(prior).find(s => s.stage === "high-iso-fit-planes");
    assert.equal(restore.cacheHit,true,"Returning to the original recipe must read its exact disk Fit");
    assert.equal(restore.nativeCores,0,"A cached Fit must not rerender any native cores");
    await openAt(null);
    await frameReady(null,false,true);
    const fitMs = clock()-started;
    const middle = await prewarmed();
    rows.push({id:"cached-original",restoreMs,fitMs,middleMs:clock()-started,middle,restore});
  } finally {
    const coverage = coverageStarted
      ? await page.evaluate(() => { recipeZoomCoverage.stop = true; return recipeZoomCoverage; }) : null;
    const log = path.join(global.HDRFinisherElectronTestHarness.userDataDirectory,"logs/backend.log");
    const gestures = fs.existsSync(log) ? fs.readFileSync(log,"utf8").split("\n")
      .filter(line => line.includes('"event":"zoom_gesture"')).map(line => JSON.parse(line)) : [];
    fs.writeFileSync(path.join(scratch,"recipe-zoom.json"),JSON.stringify({name,rows,coverage,gestures},null,2)+"\n");
    console.log("Recipe zoom",JSON.stringify({rows,coverage}));
    if (rows.length === 3) assert.ok(coverage.patch > 0 && coverage.fit > 0 && coverage.missing === 0,JSON.stringify(coverage));
  }
}

async function main() {
  assert.ok(global.HDRFinisherElectronTestHarness, "Use run-in-electron and the GPU lock");
  fs.mkdirSync(output,{recursive:true});
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const rows = [], timings = [];
  const gen = () => page.evaluate(() => state.acceptedPresentation?.generation ?? -1);
  const high = {method:"high_iso"};
  const fitReader = (method, status) => page.waitForResponse(res => new URL(res.url()).pathname.endsWith("/denoise-high-iso/fit-cache")
    && res.request().method() === method && res.status() === status,wait);
  const begin = promise => (void promise.catch(() => {}),promise);
  page.on("pageerror", error => console.error("Grade",error));
  if (process.argv.includes("--zoom-recipe")) page.on("console", message => {
    if (message.text().startsWith("Could not prepare the High ISO zoom base")) console.error("Grade",message.text());
  });
  const zoomRecipe = process.argv.includes("--zoom-recipe");
  try {
    await page.goto(process.env.HDR_FINISHER_URL);
    await page.waitForFunction(() => state.gpuPreview?.available,null,wait);
    await installTrace(page);
    if (zoomRecipe) return await zoomRecipeReview(page);
    const header = page.locator('[data-group="denoise"] .group-toggle');
    const methods = page.locator("#denoise-method");
    const denoise = page.locator("#denoise-bypass");
    const stronger = page.locator(checkbox);
    for (const [name,shot] of photos) {
      const file = reusePhoto(name,path.resolve(__dirname,"../output/gpu-raw",name));
      let settings = {lens:{mode:"auto"}};
      if (name === "DSC00512.ARW") {
        const saved = process.env.HDR_FINISHER_STEP35_LOGO_GRADE ||
          path.join(os.homedir(),"Desktop/noisy photos/DSC00512.ARW.hdrf");
        const document = JSON.parse(fs.readFileSync(saved,"utf8"));
        settings = document.grade.source.raw_import_settings;
        for (const g of [document.grade,document.grade_default]) {
          if (g?.denoise) g.denoise = {...g.denoise,enabled:false,controls:{method:"clean_grain"}};
        }
        fs.writeFileSync(file+".hdrf",JSON.stringify(document));
      }
      await page.evaluate(async ([file,settings]) => {
        const selection = await desktop.grantSourcePath(file);
        await openStagedDesktopSource({...selection,rawImportSettings:settings});
        if (state.zoomMode !== "fit") setZoomMode("fit");
      },[file,settings]);
      await ready(page);
      if (await header.getAttribute("aria-expanded") === "false") await header.click();
      assert.equal(await stronger.isVisible(),false,"Other Denoise methods must not show the checkbox");
      await methods.selectOption("high_iso");
      await page.waitForFunction(() => state.editDocument.denoise.controls.method === "high_iso",null,wait);
      assert.equal(await stronger.isVisible(),true);
      assert.equal(await stronger.isChecked(),false);
      await page.evaluate(() => { haloTrace.stages.length = 0; });
      const saveFix1 = begin(fitReader("PUT",204));
      const before = await gen();
      const started = performance.now();
      await denoise.click();
      await ready(page,{...high,pilot:"fix1",after:before});
      const fitMs = performance.now()-started;
      const fit = await page.evaluate(() => haloTrace.stages.find(s => s.stage === "high-iso-fit-planes" && !s.cacheHit && s.stages["Bayer NLM"]));
      assert.ok(fit,"Expected a cold Fit");
      const calls = await page.evaluate(() => haloTrace.tileCalls);
      const last = await page.evaluate(() => state.acceptedPresentation.gradeKey);
      const slider = page.locator("#denoise-high-iso-color");
      const sliderAt = performance.now();
      await slider.evaluate(control => {
        state.previewScheduler.beginInteraction(control.id);
        control.value = "0.75";
        control.dispatchEvent(new Event("input",{bubbles:true}));
      });
      await page.waitForFunction(last => {
        const f = state.acceptedPresentation;
        return f?.gradeKey !== last && f?.grainRoute?.method === "high_iso" && f.grainRoute.route === "gpu"
          && state.gpuPreview.denoiseSourceSelector?.controls.highIsoColor === .75;
      },last,wait);
      const sliderMs = performance.now()-sliderAt;
      await slider.evaluate(control => control.dispatchEvent(new Event("change",{bubbles:true})));
      await ready(page,{...high,pilot:"fix1",color:.75});
      assert.equal(await page.evaluate(() => haloTrace.tileCalls),calls,"A slider move must reuse the prepared planes");
      await page.evaluate(() => commitDenoiseControl("high_iso_color",1));
      await ready(page,{...high,pilot:"fix1"});
      const diskFix1 = new URL((await saveFix1).url()).searchParams.get("adapter");
      await frame(page,shot);
      await ready(page,{...high,pilot:"fix1",zoom:shot[1]});
      await screenshot(page,shot,"fix1",rows);

      const stopCoverage = await traceCoverage(page);
      const zoomed = await gen();
      await stronger.check();
      // During the recipe replacement the old native picture stays visible.
      await screenshot(page,shot,"pending",rows);
      await ready(page,{...high,pilot:"fix2",zoom:shot[1],after:zoomed});
      const coverage = await stopCoverage();
      assert.ok(coverage.covered > 1 && coverage.missing === 0,JSON.stringify(coverage));
      assert.equal(await page.evaluate(() => state.editDocument.denoise.controls.high_iso_stronger_halo_cleanup),true);
      await screenshot(page,shot,"fix2",rows);

      const saveFix2 = begin(fitReader("PUT",204));
      await page.evaluate(() => setZoomMode("fit"));
      await ready(page,{...high,pilot:"fix2"});
      const diskFix2 = new URL((await saveFix2).url()).searchParams.get("adapter");
      assert.ok(diskFix1 && diskFix2 && diskFix1 !== diskFix2,"Both recipe options write different Fit cache keys");
      for (const [checked,adapter] of [[false,diskFix1],[true,diskFix2]]) {
        const diskHit = begin(fitReader("GET",200));
        const previous = await gen();
        await stronger.setChecked(checked);
        await ready(page,{...high,pilot:checked ? "fix2" : "fix1",after:previous});
        assert.equal(new URL((await diskHit).url()).searchParams.get("adapter"),adapter);
      }

      const crops = compareApprovedCrops(shot[0]);
      const receipt = {name,fitMs,sliderMs,fit,coverage,crops,diskFix1,diskFix2};
      timings.push(receipt);
      console.log("Replay",JSON.stringify(receipt));
    }
  } finally {
    const machine = process.platform === "darwin" ? execFileSync("sysctl",["-n","hw.model"],{encoding:"utf8"}).trim() : os.machine();
    if (!zoomRecipe) fs.writeFileSync(path.join(output,"grade.json"),JSON.stringify({machine,captures:rows,timings},null,2)+"\n");
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => global.HDRFinisherElectronTestHarness?.close());
