"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
const reusePhoto = require("./helpers/reuse-test-photo.cjs");

const smoke = process.argv.includes("--smoke");
const nativeOnly = process.argv.includes("--native-only");
const reopen = process.argv.includes("--reopen");
const output = path.resolve(__dirname,"../output/review/high-iso-denoise",
  process.env.HDR_FINISHER_HIGH_ISO_RECEIPT || "step17");
const reference = process.env.HDR_FINISHER_HIGH_ISO_REFERENCE;
const wait = { timeout: 120000 };

function cacheReply(page, method, status) {
  return page.waitForResponse(res => new URL(res.url()).pathname.endsWith("/denoise-high-iso/fit-cache")
    && res.request().method() === method && res.status() === status, wait);
}

function fitHashes(page, fitUrl) {
  const query = new URL(fitUrl).searchParams;
  return page.evaluate(async ([width,height]) => {
    const renderer = state.gpuPreview;
    const picture = await renderer.highIsoSource.promise;
    const device = renderer.device;
    const combos = [[1,1,.15,0],[0,0,0,1],[0,1,.5,1],[1,0,.5,0]];
    const stride = Math.ceil(width*8/256)*256;
    const staging = device.createBuffer({size:stride*height,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    try {
      const hashes = [];
      for (const [highIsoLuminance,highIsoColor,highIsoGrain,highIsoShadowColor] of combos) {
        const image = await picture.fit(width,height,{highIsoLuminance,highIsoColor,highIsoGrain,highIsoShadowColor},
          ()=>true);
        try {
          const encoder = device.createCommandEncoder();
          encoder.copyTextureToBuffer({texture:image.texture},{buffer:staging,bytesPerRow:stride},[width,height]);
          device.queue.submit([encoder.finish()]);
          await staging.mapAsync(GPUMapMode.READ);
          hashes.push(Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",staging.getMappedRange()))).join(","));
          staging.unmap();
        } finally { image.dispose(); }
      }
      return hashes;
    } finally { staging.destroy(); }
  },[Number(query.get("width")),Number(query.get("height"))]);
}

async function fitTermsHash(harness, fitUrl) {
  const { pathname, search } = new URL(fitUrl);
  const response = await harness.fetch(pathname + search);
  assert.equal(response.status,200,"Read back the exact persisted Fit terms.");
  const hash = createHash("sha256");
  for await (const chunk of response.body) hash.update(chunk);
  return hash.digest("hex");
}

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
  const referenceRows = reference ? JSON.parse(fs.readFileSync(reference,"utf8")).rows : null;
  if (referenceRows) assert.ok(reopen && !smoke && !nativeOnly,"Compare complete Fit and Lensfun receipts with --reopen.");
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
  const projects = reopen ? fs.mkdtempSync(path.join(os.tmpdir(),"hdr-high-iso-reopen-")) : null;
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
      const firstSave = reopen ? cacheReply(page,"PUT",204) : null;
      void firstSave?.catch(()=>{});
      await time("coldFit",() => page.locator("#denoise-bypass").click());
      assert.equal(reads.length-readStart,1);
      const savedFit = reopen ? (await firstSave).url() : null;
      const coldHashes = reopen ? await fitHashes(page,savedFit) : null;
      if (reopen) {
        row.coldHashes = coldHashes;
        if (process.env.HDR_FINISHER_HIGH_ISO_RECEIPT) row.coldTerms = await fitTermsHash(harness,savedFit);
      }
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
            await page.waitForFunction(() => {
              const frame = state.acceptedPresentation;
              const live = denoiseRendererControls(state.denoise.controls);
              const prepared = state.gpuPreview.denoiseSourceSelector?.controls;
              return frame?.exact && frame.schedulerTier === "settled"
                && frame.gradeKey === currentWholeFrameKey(state.currentView)
                && prepared && Object.entries(live).every(([key,value]) => prepared[key] === value);
            },null,wait);
            row[zoom + " " + name] = timings;
          }
        }
        if (!nativeOnly) {
          const autoSave = reopen ? cacheReply(page,"PUT",204) : null;
          void autoSave?.catch(()=>{});
          await page.locator("#zoom-fit").click();
          await ready(page);
          const offKey = await page.evaluate(() => state.gpuPreview.denoiseSourceSelector.cache.grain.fitKey);
          await time("lensAtFit", () => page.evaluate(async () => {
            els.lensMode.value = "auto";
            await applyRawImportSettings();
            const lens = state.session.metadata.extra?.lens_correction;
            if (!(lens?.applied || String(lens).includes("'applied': True"))) {
              throw Error("Lensfun Auto did not apply to this source: " + JSON.stringify(lens));
            }
          }));
          assert.notEqual(await page.evaluate(() => state.gpuPreview.denoiseSourceSelector.cache.grain.fitKey),
            offKey, "A guide from lens-off cannot match Lensfun Auto.");
          if (reopen) {
            const next = (await autoSave).url();
            const auto = await fitHashes(page,next);
            row.autoHashes = auto;
            if (process.env.HDR_FINISHER_HIGH_ISO_RECEIPT) row.autoTerms = await fitTermsHash(harness,next);
            assert.notDeepEqual(auto,coldHashes,"Lensfun requires a different exact picture.");
            const offHit = cacheReply(page,"GET",200);
            void offHit.catch(()=>{});
            await time("lensOffAtFit", () => page.evaluate(async () => {
              els.lensMode.value = "off";
              await applyRawImportSettings();
            }));
            await offHit;
            assert.deepEqual(await fitHashes(page,savedFit),coldHashes);
          }
        }
      }
      if (reopen) {
        const project = path.join(projects,name + ".hdrfinisher");
        await page.evaluate(async path => {
          state.projectPath = path;
          if (!await saveProjectFileToPath()) throw Error("Could not save disposable High ISO project");
        },project);
        const prior = reads.length;
        const hit = cacheReply(page,"GET",200);
        void hit.catch(()=>{});
        await time("reopenFit",() => page.evaluate(async path => {
          await openProjectFromPath(await desktop.grantProjectPath(path,"project-open"));
        },project));
        await hit;
        assert.equal(reads.length,prior,"A warm reopen must skip Bayer preparation.");
        assert.deepEqual(await fitHashes(page,savedFit),coldHashes,
          "Fit cache must return the exact default and extreme slider pictures.");
      }
      if (smoke) {
        await page.evaluate(() => setCompareLayout("side-horizontal"));
        assert.match(await page.locator(".comparison-label-sdr").textContent(), /Denoise not applied/);
        const releasedHighIso = () => !state.gpuPreview.highIsoSource
          && !state.gpuPreview.gpuAllocator.snapshot().reservations.some(({kind}) => /^high[- ]iso/i.test(kind));
        assert.equal(await page.evaluate(releasedHighIso), false, "High ISO prepared GPU resources");
        assert.ok(await page.evaluate(() => queueEditCommand("undo")));
        await page.waitForFunction(releasedHighIso, null, wait);
      }
      row.bayerReads = reads.length-readStart;
      row.peakAppBytes = peak;
      row.samples = samples;
      row.stages = await page.evaluate(() => window.highIsoTiming);
      rows.push(row);
      console.log(JSON.stringify(row));
      if (referenceRows) {
        const expected = referenceRows.find(item=>item.name === name);
        for (const field of ["coldHashes","autoHashes","coldTerms","autoTerms"]) {
          assert.ok(expected?.[field] && row[field],name + " needs both " + field + " receipts");
          assert.deepEqual(row[field],expected[field],name + " changed " + field);
        }
      }
      assert.equal(row.bayerReads,1);
      assert.ok(samples > 0 && Number.isFinite(peak) && peak > 0);
      for (const [key,value] of Object.entries(row)) {
        if (/^(Fit|100%)/.test(key)) assert.ok(value.every(ms=>ms<200),name + " missed 200 ms during " + key);
      }
      if (process.platform === "darwin") assert.ok(peak < 4e9,"High ISO Grade exceeded the 4 GB Mac ceiling.");
    }
  } finally {
    sampling = false;
    await sampler;
    fs.mkdirSync(output,{recursive:true});
    fs.writeFileSync(path.join(output,"timings.json"),JSON.stringify({machine:process.platform,rows},null,2)+"\n");
    await browser.close();
    if (projects) fs.rmSync(projects,{recursive:true,force:true});
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => global.HDRFinisherElectronTestHarness?.close());
