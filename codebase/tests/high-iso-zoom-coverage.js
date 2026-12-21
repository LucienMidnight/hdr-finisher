"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { PNG } = require("playwright-core/lib/utilsBundle");
const reusePhoto = require("./helpers/reuse-test-photo.cjs");


const fitHandoff = process.argv.includes("--fit-handoff");
const coldFit = process.argv.includes("--cold-fit");
const coldZoom = coldFit || fitHandoff || process.argv.includes("--cold-zoom");
const output = path.resolve(__dirname, process.env.HDR_FINISHER_ZOOM_OUTPUT || (fitHandoff ? "../output/high-iso-fit-handoff" : coldZoom
  ? "../output/v1-031-neo-zoom/check" : "../output/review/high-iso-denoise/step36d"));
const baseline = process.argv.includes("--baseline");


const wait = { timeout: 120_000 };
const names = coldZoom ? ["DSC00786.ARW"] : ["DSC05293.ARW", "DSC05622.ARW"];

async function main() {
  assert.ok(global.HDRFinisherElectronTestHarness, "Use run-in-electron and the GPU lock");
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const rows = [];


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
        fs.writeFileSync(path.join(output, (baseline ? "baseline-missing.png" : "missing.png")),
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
    return { lane, zoom: state.zoomPercent, fit: state.fitZoomPercent, edge: state.acceptedPresentation?.processedLongEdge,
      target: state.session && requiredProcessingLongEdge(), base: canvas.hdrWholeFrame?.edge,
      whole: canvas.hdrWholeFrame?.presentation?.grainRoute?.method, fitResident: Boolean(size && source?.hasFit(size.width,size.height)),
      middle: source?.zoomEdges()[0], held: Boolean(pendingCustomZoom()), route: state.acceptedPresentation?.grainRoute,
      missingTiles: canvas.hdrMissingPreviewTiles?.missing?.length, status: state.denoiseRuntime[lane].status };
  });
  async function ready(method, to, recipe) {
    await page.waitForFunction(({ method, to, recipe }) => {
      const lane = state.currentView, frame = state.acceptedPresentation, renderer = state.gpuPreview;
      const controls = renderer.denoiseSourceSelector?.controls;
      if (state.denoiseRuntime[lane]?.error) throw Error(state.denoiseRuntime[lane].error);
      return frame?.exact && frame.lane === lane && previewIdleNow() && !pendingCustomZoom() && !state.zoomRefinementTimer
        && frame.processedLongEdge === requiredProcessingLongEdge() && presentationCoversView(lane, frame)
        && (to == null ? state.zoomMode === "fit" : Math.abs(state.zoomPercent - to) < 1)
        && (method ? frame.grainRoute?.method === method && frame.grainRoute?.route === "gpu" : !frame.denoiseEnabled)
        && (!recipe || controls?.highIsoStrongerHaloCleanup === recipe[0] && controls.cleanFringes === recipe[1]);
    }, { method, to, recipe }, wait);
  }
  async function measure(action, run) {
    label = action;
    const start = performance.now();
    const before = await picture(), frames = probe.frames, missing = probe.missing;

    await run();
    const row = { action, ms: Math.round(performance.now() - start), before, after: await picture(), frames: probe.frames - frames, missing: probe.missing - missing };

    assert.equal(row.after.lane, process.argv.includes("--sdr") ? "sdr" : "hdr");
    rows.push(row);
    console.log(JSON.stringify(row));
    return row;
  }
  async function open(name) {
    const file = reusePhoto(name,path.resolve(__dirname,"../output/gpu-raw",name));
    let settings = {lens:{mode:"auto"}};
    const saved = !coldZoom && process.env.HDR_FINISHER_STEP36D_GRADES;
    if (saved) {
      // Optional replay of the saved Grade setup on disposable copies of
      // the curated RAWs. Never write the originals or their sidecars.
      const copy = JSON.parse(fs.readFileSync(path.join(saved,name + ".hdrf"),"utf8"));
      settings = copy.grade.source.raw_import_settings;
      for (const g of [copy.grade,copy.grade_default]) {
        if (g?.denoise) {
          g.denoise.enabled = false;
          Object.assign(g.denoise.controls, ({method:"high_iso",high_iso_stronger_halo_cleanup:false,clean_fringes:true}));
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
  async function wheel(to, method = "high_iso", captureHandoff = false) {
    const {x,y,percent} = await page.evaluate(() => {
      const r = els.dropzone.getBoundingClientRect();
      return {x:r.left + r.width * 0.25,y:r.top + r.height * 0.35,percent:requestedZoomPercent()};
    });
    const delta = Math.log(percent/to)/0.0022;
    const steps = Math.max(5,Math.ceil(Math.abs(delta)/22));
    await page.mouse.move(captureHandoff ? center.x : x, captureHandoff ? center.y : y);
    for (let i = 0; i < steps; i++) await page.mouse.wheel(0,delta/steps);
    const lastInput = performance.now();
    if (captureHandoff) {
      // Capture the uncovered detail before waiting for the replacement.
      check(await cdp.send("Page.captureScreenshot", { format: "png",
        clip: { x: 0, y: 0, width: windowWidth, height: windowHeight, scale: 1/3 } }));
    }
    await ready(method, to);
    return Math.round(performance.now() - lastInput);
  }

  try {
    await page.goto(process.env.HDR_FINISHER_URL);
    await page.waitForFunction(() => state.gpuPreview?.available,null,wait);
    [windowWidth,windowHeight] = await page.evaluate(() => [innerWidth,innerHeight]);

    await page.addStyleTag({content:"#preview-canvas, #preview-canvas-frame[data-region], #preview-image {background-color: #ff00ff !important} #navigation-thumb {visibility:hidden !important}"});
    const opened = performance.now();
    await open(names[0]);
    console.log("RAW to exact Fit (ms)", Math.round(performance.now()-opened));
    if (process.argv.includes("--sdr")) {
      await page.locator("#view-sdr").click();
      await page.waitForFunction(() => state.currentView === "sdr",null,wait);
      await ready(null,null);
    }
    center = await page.evaluate(() => {
      const r = els.dropzone.getBoundingClientRect();
      return { x:r.left + r.width/2, y:r.top + r.height/2 };
    });
    probe = {frames:0,missing:0,calibrating:true,sawUncovered:false,sawBlack:false};
    await page.bringToFront();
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

      const method = page.locator("#denoise-method");
      if (coldZoom) {
        await measure("Clean Grain at Fit", async () => {
          await method.selectOption("clean_grain");
          await page.locator("#denoise-bypass").click();
          await ready("clean_grain", null);
        });
        await measure("zoom in with Clean Grain", () => wheel(170.6, "clean_grain"));
        if (fitHandoff || coldFit) {
          await page.route("**/fit-cache?*", route => route.fulfill({status:404}));
          await page.evaluate(() => {
            const renderer = state.gpuPreview, record = renderer.recordStage;
            window.fitStages = [];
            renderer.recordStage = function(stage, info) {
              if (stage.startsWith("high-iso-")) {
                window.fitStages.push({stage, ...info, at:performance.now()});
              }
              return record.apply(this,arguments);
            };
          });
        }
        await measure("switch to Deep Clean while zoomed", async () => {
          await method.selectOption("high_iso");
          await ready("high_iso", 170.6);
        });
        if (coldFit) {
          const toFit = async () => {
            await page.evaluate(() => setZoomMode("fit"));
            await ready("high_iso",null);
          };
          const fit = await measure("immediate cold Fit", toFit);
          console.log("Fit stages",JSON.stringify(await page.evaluate(() => window.fitStages)));
          assert.ok(!fit.before.fitResident && fit.after.fitResident && fit.frames > 0);
          await measure("return to detail", () => wheel(170.6));
          const warm = await measure("resident Fit", toFit);
          assert.ok(warm.before.fitResident && warm.after.fitResident);
          continue;
        }
        if (fitHandoff) {
          await page.waitForFunction(() => window.fitStages.some(row => row.stage === "high-iso-filter-ready"
            && row.background && performance.now() - row.at > 3000), null, wait);
          const fitZoom = (await picture()).fit;
          const fit = await measure("Fit during idle reduction", async () => {
            if (process.argv.includes("--wheel-fit")) {
              await page.evaluate(() => setCustomZoom(state.fitZoomPercent, null, {continuous:true}));
              await ready("high_iso",fitZoom);
              return;
            }
            await page.evaluate(() => setZoomMode("fit"));
            await ready("high_iso",null);
          });
          const stages = await page.evaluate(() => window.fitStages);
          console.log("Fit stages",JSON.stringify(stages));
          assert.ok(!fit.before.fitResident && fit.after.fitResident && fit.frames > 0);
          if (!baseline) {
            assert.equal(stages.filter(row => row.stage === "high-iso-filter-ready").length,1);
            assert.ok(stages.some(row => row.stage === "high-iso-fit-planes" && row.background && row.nativeCores > 0));
          }
          continue;
        }
        const cold = await measure("zoom out before Deep Clean Fit is prepared", () => wheel(48.4));
        assert.equal(cold.before.fitResident, false);
        assert.equal(cold.after.whole, "clean_grain", "Exercise the retained whole picture under a new sharp region");
        const handoff = await measure("measure after a display reset and zoom out again", async () => {
          const measurement = await page.evaluate(async () => {
            state.gpuPreview.invalidateSurfaces();
            return measureExactScopePeak({ force: true });
          });
          assert.ok(Number.isFinite(measurement?.peak), JSON.stringify(measurement));
          await wheel(28.5, "high_iso", true);
        });
        assert.ok(handoff.frames > 1, "No compositor stream during the handoff");
        continue;
      }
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

    await cdp.send("Page.stopScreencast").catch(() => {});
    await cdp.detach().catch(() => {});
    console.log("Coverage",JSON.stringify(probe));
    fs.writeFileSync(path.join(output,(baseline ? "pixel-baseline.json" : "replay.json")),JSON.stringify({ rows, probe },null,2) + "\n");
    await browser.close();
  }
  assert.ok(probe.frames > 0, "No compositor frames were checked");
  if (!baseline) assert.equal(probe.missing, 0, JSON.stringify(probe.firstMissing));

}

main().catch(error => { console.error(error); process.exitCode = 1; });
