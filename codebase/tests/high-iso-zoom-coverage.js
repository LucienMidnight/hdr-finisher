"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { PNG } = require("playwright-core/lib/utilsBundle");
const reusePhoto = require("./helpers/reuse-test-photo.cjs");

const fine = process.argv.includes("--fine-grain");
const warmHandoffCheck = fine && process.argv.includes("--warm-handoff-check");
const output = path.resolve(__dirname, fine ? "../output/review/fine-grain/step37" : "../output/review/high-iso-denoise/step36d");
const baseline = process.argv.includes("--baseline");
const oneFinePhoto = fine && process.argv.includes("--fit-handoff-recheck");
const runName = warmHandoffCheck ? "exact-confirmation" : oneFinePhoto ? "fit-handoff" : baseline ? "before" : "after";
const wait = { timeout: 120_000 };
const names = oneFinePhoto ? ["DSC05293.ARW"] : ["DSC05293.ARW", "DSC05622.ARW"];

async function main() {
  assert.ok(global.HDRFinisherElectronTestHarness, "Use run-in-electron and the GPU lock");
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const rows = [];
  const memory = [];
  let sampler;
  let probe, label = "initial", windowWidth, windowHeight, center;
  const cdp = await page.context().newCDPSession(page);
  const check = ({ data, metadata = {}, sessionId }) => {
    if (sessionId != null) void cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    if (!probe) return;
    const png = PNG.sync.read(Buffer.from(data, "base64"));
    const bad = [];
    for (let y = 0; y < png.height - 1; y++) {
      for (let x = 0; x < png.width - 1; x++) {
        const i = (y * png.width + x) * 4;
        if (isMarker(png.data, i) && isMarker(png.data, i + 4)
            && isMarker(png.data, i + png.width * 4)) {
          bad.push([x, y]);
          break;
        }
      }
    }
    // The marker finds transparent holes anywhere in the mounted image.
    // The central patch also detects opaque black swaps, which hide that
    // marker. Use a square of zero-ish pixels, not scene brightness.
    const px = Math.round(center.x * png.width / windowWidth);
    const py = Math.round(center.y * png.height / windowHeight);
    const block = Math.max(6, Math.round(30 * png.width / windowWidth));
    const dark = (x,y) => {
      const i = (y * png.width + x) * 4;
      return png.data[i] <= 2 && png.data[i+1] <= 2 && png.data[i+2] <= 2;
    };
    const centerMarker = isMarker(png.data, (py * png.width + px) * 4);
    const black = [-block,0,block].some(dx => [-block,0,block].some(dy => {
      for (let y = py+dy; y < py+dy+block; y++) {
        for (let x = px+dx; x < px+dx+block; x++) if (!dark(x,y)) return false;
      }
      return true;
    }));
    probe.frames++;
    if (probe.calibrating) {
      probe.sawUncovered ||= centerMarker;
      probe.sawBlack ||= black;
      return;
    }
    if (bad.length || centerMarker || black) {
      probe.missing++;
      if (!probe.firstMissing) {
        probe.firstMissing = { label, point: bad[0], rows: bad.length, centerMarker, black, time: metadata.timestamp };
        fs.writeFileSync(path.join(output, fine ? runName + "-missing.png" : baseline ? "baseline-missing.png" : "missing.png"),
          Buffer.from(data, "base64"));
      }
    }
  };
  function isMarker(bytes, i) {
    return bytes[i] > 240 && bytes[i + 1] < 15 && bytes[i + 2] > 240;
  }
  cdp.on("Page.screencastFrame", check);
  page.on("pageerror", error => console.error("Grade", error));
  page.on("console", msg => { if (msg.type() === "warning" || msg.type() === "error") console.error("Grade", msg.text()); });
  const picture = () => page.evaluate(() => {
    const lane = state.currentView, canvas = els.previewCanvas;
    const controls = state.gpuPreview.denoiseSourceSelector?.controls;
    const options = highIsoSourceOptions();
    const source = state.gpuPreview.matchingHighIsoPicture(state.session?.session_id, options);
    const size = state.session && gpuFrameSizeAt(denoiseUnderlayerEdge());
    return { zoom: state.zoomPercent, fit: state.fitZoomPercent, edge: state.acceptedPresentation?.processedLongEdge,
      target: state.session && requiredProcessingLongEdge(), base: canvas.hdrWholeFrame?.edge,
      whole: canvas.hdrWholeFrame?.presentation?.grainRoute?.method, fitResident: Boolean(size && source?.hasFit(size.width,size.height)),
      middle: source?.zoomEdges()[0], held: Boolean(pendingCustomZoom()), route: state.acceptedPresentation?.grainRoute,
      missingTiles: canvas.hdrMissingPreviewTiles?.missing?.length, status: state.denoiseRuntime[lane].status,
      controls: [controls?.microLuminance, controls?.microColor, controls?.microDetail] };
  });
  async function ready(method, to, recipe, micro) {
    await page.waitForFunction(({ method, to, recipe, micro }) => {
      const lane = state.currentView, frame = state.acceptedPresentation, renderer = state.gpuPreview;
      const controls = renderer.denoiseSourceSelector?.controls;
      if (state.denoiseRuntime[lane]?.error) throw Error(state.denoiseRuntime[lane].error);
      return frame?.exact && previewIdleNow() && !pendingCustomZoom() && !state.zoomRefinementTimer
        && frame.processedLongEdge === requiredProcessingLongEdge() && presentationCoversView(lane, frame)
        && (to == null ? state.zoomMode === "fit" : Math.abs(state.zoomPercent - to) < 1)
        && (method ? frame.grainRoute?.method === method && frame.grainRoute?.route === "gpu" : !frame.denoiseEnabled)
        && (!recipe || controls?.highIsoStrongerHaloCleanup === recipe[0] && controls.cleanFringes === recipe[1])
        && (!micro || controls?.[micro.key] === micro.value && frame !== window.step37Previous);
    }, { method, to, recipe, micro }, wait);
  }
  async function measure(action, run) {
    label = action;
    const start = performance.now(), wall = Date.now();
    const before = await picture(), frames = probe.frames, missing = probe.missing;
    if (fine) await page.evaluate(() => {
      window.step37Start = performance.now();
      window.step37Previous = state.acceptedPresentation;
      performance.clearResourceTimings();
    });
    await run();
    const end = Date.now();
    const row = { action, ms: Math.round(performance.now() - start), before, after: await picture(), frames: probe.frames - frames, missing: probe.missing - missing };
    if (fine) {
      row.peakBytes = Math.max(0, ...memory.filter(sample => sample.at >= wall - 300 && sample.at <= end).map(sample => sample.bytes));
      row.trace = await page.evaluate(() => {
        const bayer = performance.getEntriesByType("resource").filter(entry => entry.name.includes("/denoise-micro/region"));
        return { bayer: bayer.length, bayerMs: Math.round(bayer.reduce((sum, entry) => sum + entry.duration, 0)),
          stages: state.gpuPreview.performanceMetrics.stages.filter(({ at, stage }) => at >= window.step37Start
            && /^(micro-grain-fit-exact|fine-grain-reduced-(level|hit|miss)|grade-grain|high-iso-fit)/.test(stage))
            .map(({ at, ...event }) => ({ ...event, atMs: Math.round(at - window.step37Start) })) };
      });
    }
    rows.push(row);
    console.log(JSON.stringify(row));
    return row;
  }
  async function open(name) {
    const file = reusePhoto(name,path.resolve(__dirname,"../output/gpu-raw",name));
    let settings = {lens:{mode:"auto"}};
    const saved = fine ? process.env.HDR_FINISHER_STEP37_GRADES : process.env.HDR_FINISHER_STEP36D_GRADES;
    if (saved) {
      // Optional replay of the saved Grade setup on disposable copies of
      // the curated RAWs. Never write the originals or their sidecars.
      const copy = JSON.parse(fs.readFileSync(path.join(saved,name + ".hdrf"),"utf8"));
      settings = copy.grade.source.raw_import_settings;
      for (const g of [copy.grade,copy.grade_default]) {
        if (g?.denoise) {
          g.denoise.enabled = false;
          Object.assign(g.denoise.controls, fine
            ? {method:"micro_grain",micro_luminance:0.5,micro_color:0.5,micro_detail:0.5}
            : {method:"high_iso",high_iso_stronger_halo_cleanup:false,clean_fringes:true});
        }
      }
      fs.writeFileSync(file + ".hdrf",JSON.stringify(copy));
    }
    await page.evaluate(async ([file,settings]) => {
      state.appPreferences.gradeAutosave = false;
      await openStagedDesktopSource({...await desktop.grantSourcePath(file),rawImportSettings:settings});
    },[file,settings]);
    await ready(null,null);
  }
  async function wheel(to, method = "high_iso") {
    const {x,y,percent} = await page.evaluate(() => {
      const r = els.dropzone.getBoundingClientRect();
      return {x:r.left + r.width * 0.25,y:r.top + r.height * 0.35,percent:requestedZoomPercent()};
    });
    const delta = Math.log(percent/to)/0.0022;
    const steps = Math.max(5,Math.ceil(Math.abs(delta)/22));
    await page.mouse.move(x,y);
    for (let i = 0; i < steps; i++) await page.mouse.wheel(0,delta/steps);
    const lastInput = performance.now();
    await ready(method, to);
    return Math.round(performance.now() - lastInput);
  }
  async function runFine(name) {
    const method = "micro_grain";
    const capture = async label => {
      const screenshot = await cdp.send("Page.captureScreenshot", {format:"png", clip:{
        x:Math.round(center.x - 128), y:Math.round(center.y - 96), width:256,height:192,scale:1}});
      const data = Buffer.from(screenshot.data, "base64");
      fs.writeFileSync(path.join(output, `${runName}-${name}-${label}.png`), data);
    };
    await measure(name + " enable Fine Grain at Fit", async () => {
      await page.locator("#denoise-method").selectOption(method);
      await page.locator("#denoise-bypass").click();
      await ready(method,null);
    });
    if (warmHandoffCheck && name === names[0]) {
      await measure(name + " zoom with exact Fit cached", async () => {
        await page.evaluate(() => setCustomZoom(55));
        await ready(method,55);
      });
      const warmFit = await measure(name + " hand off to cached Fit", async () => {
        await page.evaluate(() => setZoomMode("fit"));
        await ready(method,null);
      });
      assert.equal(warmFit.trace.bayer, 0, "A cached Fit must not rebuild Bayer pixels");
      return;
    }
    for (const [to,slider,key,value] of [[null,"detail","microDetail",0.6],
      [100,"luminance","microLuminance",0.6],[230,"color","microColor",0.6]]) {
      if (to != null) await measure(name + " zoom to " + to + "%", () => wheel(to,method));
      await measure(name + " " + slider + " at " + (to == null ? "Fit" : to + "%"), async () => {
        const control = page.locator("#denoise-micro-" + slider);
        await control.fill(String(value));
        await ready(method,to,null,{key,value});
      });
      await capture(to == null ? "fit" : String(to));
    }
    for (const [index,to] of [55,42,55].entries()) {
      let afterWheel;
      const row = await measure(name + " zoom to " + to + "%", async () => { afterWheel = await wheel(to,method); return afterWheel; });
      row.afterWheelMs = afterWheel;
      if (index < 2) await capture(String(to));
      else if (!baseline) assert.equal(row.trace.bayer, 0, "Revisiting a warm zoom rebuilt Bayer pixels");
    }
    await measure(name + " return to Fit", async () => {
      await page.evaluate(() => setZoomMode("fit"));
      await ready(method,null);
    });
    if (process.argv.includes("--fixed-crops")) {
      // Explicitly centre the same 55% view from Fit on both builds. Wheel
      // captures can differ by a fraction of a pixel as the anchor rounds.
      await page.evaluate(() => setCustomZoom(55));
      await ready(method,55);
      await capture("fixed-55");
      await page.evaluate(() => setZoomMode("fit"));
      await ready(method,null);
    }

  }
  try {
    await page.goto(process.env.HDR_FINISHER_URL);
    await page.waitForFunction(() => state.gpuPreview?.available,null,wait);
    [windowWidth,windowHeight] = await page.evaluate(() => [innerWidth,innerHeight]);
    if (fine) {
      await page.evaluate(() => {
        state.gpuPreview.setInstrumentationEnabled(true);
        performance.setResourceTimingBufferSize(2000);
      });
      sampler = require("node:child_process").spawn(require("../tools/lib/platform.cjs").pythonExecutable(),
        ["-u", "-c", `
import json, sys, time
sys.path.insert(0, 'backend')
from hdr_finisher.app_memory import process_tree
while True:
    captured = time.time() * 1000
    try:
        print(json.dumps(dict(at=captured, bytes=sum(r['chargedBytes'] for r in process_tree(int(sys.argv[1]))))))
    except OSError:
        pass
    time.sleep(.1)
`, process.env.HDR_FINISHER_ELECTRON_MAIN_PID], { cwd: path.resolve(__dirname, ".."),
          stdio: ["ignore", "pipe", "inherit"] });
      const census = require("node:readline").createInterface({ input: sampler.stdout });
      census.on("line", line => memory.push(JSON.parse(line)));
      await require("node:events").once(census,"line",{signal:AbortSignal.timeout(10000)});
    }
    await page.addStyleTag({content:"#preview-canvas, #preview-canvas-frame[data-region], #preview-image {background-color: #ff00ff !important} #navigation-thumb {visibility:hidden !important}"});
    await open(names[0]);
    center = await page.evaluate(() => {
      const r = els.dropzone.getBoundingClientRect();
      return { x:r.left + r.width/2, y:r.top + r.height/2 };
    });
    probe = {frames:0,missing:0,calibrating:true,sawUncovered:false,sawBlack:false};
    await cdp.send("Page.startScreencast", {format:"png", maxWidth:Math.round(windowWidth / 3), maxHeight:Math.round(windowHeight / 3), everyNthFrame:1});
    // A fixed test marker through a cleared canvas (or a hidden photo on
    // source change) stays within the center of the photo, not its margins.
    await page.addStyleTag({content:`#dropzone {
      background-image:radial-gradient(circle at ${center.x}px ${center.y}px,#ff00ff 10px,transparent 11px) !important;
      background-attachment:fixed !important;
    }`});
    const fault = await page.evaluate(({ x,y }) => {
      const el = document.createElement("div");
      el.id = "zoom-coverage-fault";
      Object.assign(el.style,{position:"fixed",pointerEvents:"none",zIndex:"99999",left:`${x-48}px`,top:`${y-48}px`,width:"96px",height:"96px",background:"#ff00ff"});
      document.body.appendChild(el);
      return el.id;
    }, center);
    const sample = async key => {
      const deadline = performance.now() + 4000;
      while (!probe[key] && performance.now() < deadline) await new Promise(resolve => setTimeout(resolve,25));
      assert.ok(probe[key], "Compositor probe did not detect the injected " + key);
    };
    await sample("sawUncovered");
    await page.locator("#" + fault).evaluate(el => { el.style.background = "black"; });
    await sample("sawBlack");
    await page.locator("#" + fault).evaluate(el => el.remove());
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    // Let any already-sent calibration frame reach the client.
    await new Promise(resolve => setTimeout(resolve,150));
    Object.assign(probe,{frames:0,calibrating:false});

    for (const [index,name] of names.entries()) {
      if (index) await measure("switch " + name, () => open(name));
      if (index && process.argv.includes("--quick-baseline")) break;
      const header = page.locator('[data-group="denoise"] .group-toggle');
      if (await header.getAttribute("aria-expanded") === "false") await header.click();
      if (fine) {
        await runFine(name);
        continue;
      }
      const method = page.locator("#denoise-method");
      await measure(name + " enable High ISO", async () => {
        await method.selectOption("high_iso");
        await page.locator("#denoise-bypass").click();
        await ready("high_iso",null,[false,true]);
      });
      await measure("zoom to native", () => wheel(288));
      await measure("switch to Clean Grain at native", async () => {
        await method.selectOption("clean_grain");
        await ready("clean_grain",288);
      });
      await measure("return to High ISO at native", async () => {
        await method.selectOption("high_iso");
        await ready("high_iso",288,[false,true]);
      });
      if (!baseline) {
        await measure("restore Fit and middle while still zoomed", () => page.waitForFunction(() => {
          const source = state.gpuPreview.matchingHighIsoPicture(state.session.session_id,highIsoSourceOptions());
          const size = gpuFrameSizeAt(denoiseUnderlayerEdge());
          return source?.hasFit(size.width,size.height) && source.zoomEdges().length > 0;
        },null,wait));
        const warm = await measure("warm zoom-out after method switch", () => wheel(52.2));
        assert.equal(warm.after.edge,warm.before.middle,"The prepared middle must supply the sharp zoom");
        await measure("zoom back for controls", () => wheel(288));
      }
      await measure("stronger halos at native", async () => {
        await page.locator("#denoise-high-iso-stronger-halo-cleanup").check();
        await ready("high_iso",288,[true,true]);
      });
      await measure("fringes off at native, then wheel out", async () => {
        await page.locator("#denoise-clean-fringes").uncheck();
        await wheel(52.2);
        await ready("high_iso",52.2,[true,false]);
      });
      await measure("wheel to 35%", () => wheel(35));
      await measure("wheel back to native", () => wheel(182.6));
      await measure("wheel back to middle", () => wheel(49.6));
      await measure("return to Fit", async () => {
        await page.evaluate(() => setZoomMode("fit"));
        await ready("high_iso",null,[true,false]);
      });
      await measure("fringes on at Fit", async () => {
        await page.locator("#denoise-clean-fringes").check();
        await ready("high_iso",null,[true,true]);
      });
      await measure("warm middle zoom", () => wheel(47.2));
      await measure("memory reclaim", async () => {
        await page.evaluate(() => {
          const renderer = state.gpuPreview;
          renderer.grainReclaimPressure = "critical";
          renderer.pendingGrainReclaim = true;
          renderer.flushDeferredDestroy();
          renderer.grainReclaimPressure = null;
        });
        check(await cdp.send("Page.captureScreenshot",{format:"png",
          clip:{x:0,y:0,width:windowWidth,height:windowHeight,scale:1/3}}));
      });
      await measure("wheel after reclaim", () => wheel(58.8));
    }
  } finally {
    sampler?.kill();
    if (fine) {
      const log = path.join(global.HDRFinisherElectronTestHarness.userDataDirectory, "logs/backend.log");
      if (fs.existsSync(log)) fs.copyFileSync(log,path.join(output,runName + "-backend.log"));
    }
    await cdp.send("Page.stopScreencast").catch(() => {});
    await cdp.detach().catch(() => {});
    console.log("Coverage",JSON.stringify(probe));
    fs.writeFileSync(path.join(output,fine ? runName + ".json" : baseline ? "pixel-baseline.json" : "replay.json"),JSON.stringify({ rows, probe },null,2) + "\n");
    await browser.close();
  }
  assert.ok(probe.frames > 0, "No compositor frames were checked");
  if (!baseline) assert.equal(probe.missing, 0, JSON.stringify(probe.firstMissing));

}

main().catch(error => { console.error(error); process.exitCode = 1; });
