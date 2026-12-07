"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const reusePhoto = require("./helpers/reuse-test-photo.cjs");

const smoke = process.argv.includes("--smoke");
const nativeOnly = process.argv.includes("--native-only");
const output = path.resolve(__dirname,"../output/review/high-iso-denoise",
  "step17");
const wait = { timeout: 120000 };

async function ready(page, previous = null, native = false) {
  await page.waitForFunction(({previous,native}) => {
    const frame = state.acceptedPresentation;
    if (state.denoiseRuntime[state.currentView].error) throw Error(state.denoiseRuntime[state.currentView].error);
    return frame?.exact && frame.grainRoute?.method === "high_iso" && frame.gradeKey !== previous
      && (!native || (frame.processedLongEdge === requiredProcessingLongEdge() && els.previewCanvas.hdrFrameRegion))
      && previewIdleNow();
  }, {previous,native}, wait);
}

async function main() {
  const harness = global.HDRFinisherElectronTestHarness;
  assert(harness,"Run with tests/run-in-electron.js under the shared GPU lock.");
  const browser = await chromium.launch();
  const page = await browser.newPage();
  let sampling = true;
  let peak = 0, samples = 0;
  const reads = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/denoise-high-iso")) reads.push(url.pathname);
  });
  page.on("pageerror", error => console.error("Grade page error",error));
  page.on("console", message => {
    if (["warning","error"].includes(message.type())) console.log("Grade console",message.text());
  });
  const sampler = (async () => {
    while (sampling) {
      const response = await harness.fetch("/api/library/memory?fresh=true");
      if (response.ok) {
        const memory = await response.json();
        peak = Math.max(peak,memory.totalBytes);
        samples++;
      }
      await new Promise(resolve => setTimeout(resolve,250));
    }
  })();
  const rows = [];
  try {
    await page.goto(process.env.HDR_FINISHER_URL);
    await page.waitForFunction(() => state.gpuPreview?.available,null,wait);
    await page.evaluate(() => {
      const renderer = state.gpuPreview;
      const record = renderer.recordStage;
      window.highIsoTiming = [];
      renderer.recordStage = function(stage, detail) {
        if (stage.startsWith("high-iso-")) window.highIsoTiming.push({stage,...detail});
        return record.call(this,stage,detail);
      };
    });
    for (const name of smoke ? ["DSC00786.ARW"] : ["DSC00786.ARW","DSC00636.ARW"]) {
      peak = 0;
      await page.evaluate(() => { window.highIsoTiming.length = 0; });
      const file = reusePhoto(name,path.resolve(__dirname,"../output/gpu-raw",name));
      const readStart = reads.length;
      await page.evaluate(async file => {
        const selection = await desktop.grantSourcePath(file);
        await openStagedDesktopSource({ ...selection, rawImportSettings: { lens: { mode:"off" } } });
      },file);
      await page.waitForFunction(() => viewerState().status === "ready" && state.acceptedPresentation?.exact,null,wait);
      const row = {name};
      async function time(key, act, native = false) {
        const previous = await page.evaluate(() => state.acceptedPresentation?.gradeKey);
        const start = performance.now();
        await act();
        await ready(page,previous,native);
        row[key] = performance.now()-start;
        console.log(name,key,Math.round(row[key]),"ms");
      }
      const denoiseHeader = page.locator('[data-group="denoise"] .group-toggle');
      if (await denoiseHeader.getAttribute("aria-expanded") === "false") await denoiseHeader.click();
      await page.locator("#denoise-method").selectOption("high_iso");
      await time("coldFit",() => page.locator("#denoise-bypass").click());
      assert.equal(reads.length-readStart,1);
      if (!smoke) {
        for (const zoom of nativeOnly ? ["100%"] : ["Fit","100%"]) {
          if (zoom === "100%") {
            const start = performance.now();
            await page.locator("#zoom-actual").click();
            await ready(page,null,true);
            row.zoomNative = performance.now()-start;
            const pan = performance.now();
            await page.evaluate(() => {
              const el = els.dropzone;
              window.highIsoPan = [el.scrollLeft,el.scrollTop];
              el.scrollLeft += el.scrollLeft > 560 ? -560 : 560;
            });
            await page.waitForFunction(() => {
              const patch=els.previewCanvas.hdrFrameRegion;
              return patch && window.highIsoPan[0] !== els.dropzone.scrollLeft && previewIdleNow()
                && HDRViewportRequest.covers(patch,visibleOutputRect(patch.frameWidth,patch.frameHeight,{includeWhole:true}));
            },null,wait);
            row.panNative = performance.now()-pan;
          }
          for (const name of ["luminance","color","grain","shadow-color"]) {
            const slider = page.locator("#denoise-high-iso-" + name);
            const max = Number(await slider.getAttribute("max"));
            const points = [0.37,0.72,0.28];
            const timings = [];
            for (const point of points) {
              const key = await page.evaluate(() => state.acceptedPresentation?.gradeKey);
              const start = performance.now();
              await slider.evaluate((el,value) => {
                state.previewScheduler.beginInteraction(el.id);
                el.value = String(value);
                el.dispatchEvent(new Event("input",{bubbles:true}));
              },point*max);
              await page.waitForFunction(key => {
                const frame = state.acceptedPresentation;
                return frame?.gradeKey !== key && frame?.grainRoute?.method === "high_iso";
              },key,wait);
              timings.push(performance.now()-start);
            }
            await slider.evaluate(el => el.dispatchEvent(new Event("change",{bubbles:true})));
            await ready(page,null,zoom==="100%");
            row[zoom + " " + name] = timings;
          }
        }
        if (!nativeOnly) {
          await page.locator("#zoom-fit").click();
          await ready(page);
          await time("lensAtFit", () => page.evaluate(async () => {
            els.lensMode.value = "auto";
            await applyRawImportSettings();
            const lens = state.session.metadata.extra?.lens_correction;
            if (!(lens?.applied || String(lens).includes("'applied': True"))) {
              throw Error("Lensfun Auto did not apply to this source: " + JSON.stringify(lens));
            }
          }));
        }
      }
      row.bayerReads = reads.length-readStart;
      row.peakAppBytes = peak;
      row.samples = samples;
      row.stages = await page.evaluate(() => window.highIsoTiming);
      rows.push(row);
      console.log(JSON.stringify(row));
      assert.equal(row.bayerReads,1);
      assert.ok(samples > 0 && Number.isFinite(peak) && peak > 0);
      if (process.platform === "darwin") assert.ok(peak < 4e9,"High ISO Grade exceeded the 4 GB Mac ceiling.");
    }
  } finally {
    sampling = false;
    await sampler;
    fs.mkdirSync(output,{recursive:true});
    fs.writeFileSync(path.join(output,"timings.json"),JSON.stringify({machine:process.platform,rows},null,2)+"\n");
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => global.HDRFinisherElectronTestHarness?.close());
