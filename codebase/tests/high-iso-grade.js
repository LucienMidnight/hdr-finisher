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
const displayParity = process.argv.includes("--display-parity");
const onlyPhoto = process.argv.find(arg => arg.startsWith("--photo="))?.slice(8);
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
    const combos = [[1,1,.15,0],[0,0,0,1],[0,1,.5,1],[1,0,.5,0],[2,1,.15,0],[1,2,.15,0]];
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

async function measureDisplayZoom(page, rows, resetPeak, peakMemory) {
  const early = process.argv.includes("--during-fit");
  const cold = process.argv.includes("--cold-74");
  assert.ok(!early || !cold,"Choose either --during-fit or --cold-74.");
  const lens = process.argv.includes("--lens-auto") ? "auto" : "off";
  await page.evaluate(() => {
    const renderer = state.gpuPreview;
    const record = renderer.recordStage;
    const present = renderer.recordPresentation;
    const reserve = renderer.reserveDenoiseGpu;
    const openStage = gradeOpenStage;
    const retryError = denoiseRetryError;
    const gpu = window.HDRHighIsoGpu;
    const grade = window.HDRHighIsoGrade;
    const events = [];
    const add = (stage, detail) => events.push({ stage, at: performance.now(), ...detail });
    window.highIsoDisplayTrace = { events, picture() {
      const frame = state.acceptedPresentation;
      const { width, height } = state.session.source;
      const region = els.previewCanvas.hdrFrameRegion;
      return { frame, source: [width,height], mode: state.zoomMode, zoom: state.zoomPercent,
        visible: visibleOutputRect(width,height,{includeWhole:true,element:activePreviewElement()}),
        patch: region ? {x:region.x,y:region.y,width:region.width,height:region.height} : null,
        scroll: els.dropzone.scrollLeft, scale: window.devicePixelRatio,
        window: [window.innerWidth,window.innerHeight] };
    } };
    renderer.recordStage = function(stage, detail) {
      if (/^(high-iso-|grading$|tiled-render$|render-refused$|proxy-request$)/.test(stage)) add(stage,detail);
      return record.call(this,stage,detail);
    };
    renderer.recordPresentation = function(detail) {
      add("shown",{ ...detail, ...window.highIsoDisplayTrace.picture() });
      return present.call(this,detail);
    };
    gradeOpenStage = function(stage, detail) {
      add(stage,detail);
      return openStage(stage,detail);
    };
    denoiseRetryError = function(lane, error) {
      add("denoise-error",{ ...window.highIsoDisplayTrace.picture(), error });
      return retryError(lane,error);
    };
    renderer.reserveDenoiseGpu = async function(kind, ...args) {
      try { return await reserve.call(this,kind,...args); }
      catch (error) {
        if (kind.startsWith("High ISO") && error.grainReason) {
          const {requested_bytes, app_headroom_bytes, reservation_limit_bytes, allocator_bytes, resident_bytes} = error.grainSnapshot;
          add("high-iso-reservation-refused",{ kind, reason:error.grainReason,
            requested_bytes, app_headroom_bytes, reservation_limit_bytes, allocator_bytes, resident_bytes });
        }
        throw error;
      }
    };
    window.HDRHighIsoGpu = { ...gpu, async create(...args) {
      const at = performance.now();
      const module = await gpu.create(...args);
      add("high-iso-kernels",{ start:at });
      return { ...module, async prepareTile(options) {
        const { frame, core, onlyFilter, timing } = options;
        const stages = {};
        const start = performance.now();
        try {
          return await module.prepareTile({ ...options, timing(name, ms) {
            stages[name] = (stages[name] || 0) + ms;
            timing?.(name,ms);
          } });
        } finally {
          const [x,y,r,b] = gpu.cropBounds(frame,core,onlyFilter ? 0 : undefined).developed;
          add("tile",{ start, core, onlyFilter:Boolean(onlyFilter), stages,
            nlmPixels: stages["Bayer NLM"] ? 4*(r-x)*(b-y) : 0 });
        }
      } };
    } };
    window.HDRHighIsoGrade = { ...grade, open(...args) {
      const picture = grade.open(...args);
      for (const method of ["fit","native"]) {
        const run = picture[method];
        picture[method] = async (...args) => {
          const id = events.length;
          const region = method === "native" ? args[0] : {width:args[0],height:args[1],guide:Boolean(args[5])};
          add(method + "-start",{ id, region });
          let completed = false;
          try {
            const output = await run(...args);
            completed = true;
            return output;
          } finally { add(method + "-end",{ id, completed }); }
        };
      }
      return picture;
    } };
  });
  const fitReplies = [];
  page.on("response", response => {
    const url = new URL(response.url());
    if (url.pathname.endsWith("/denoise-high-iso/fit-cache")) {
      fitReplies.push({ method:response.request().method(), status:response.status(), size:url.search });
    }
  });
  const mark = name => page.evaluate(name => {
    const trace = window.highIsoDisplayTrace;
    return { index:trace.events.length, at:performance.now(), key:state.acceptedPresentation?.gradeKey, name };
  },name);
  async function shown(mark, target, { slider = false, raw = false } = {}) {
    const handle = await page.waitForFunction(({ mark,target,slider,raw }) => {
      return window.highIsoDisplayTrace.events.slice(mark.index).find(event => {
        if (target === "Fit" ? event.mode !== "fit" : event.mode !== "custom" || event.zoom !== target) return false;
        if (event.stage === "denoise-error") return true;
        if (event.stage !== "shown" || event.frame?.transport !== "WebGPU") return false;
        if (raw) return event.frame.exact;
        return event.frame.grainRoute?.method === "high_iso" && event.frame.grainRoute.route === "gpu"
          && (slider ? event.frame.gradeKey && event.frame.gradeKey !== mark.key : event.frame.exact);
      });
    },{ mark,target,slider,raw },wait);
    try { return await handle.jsonValue(); }
    finally { await handle.dispose(); }
  }
  async function segment(start, frame, extra = {}) {
    const events = await page.evaluate(([index, until]) => window.highIsoDisplayTrace.events.slice(index)
      .filter(event => event.at <= until),[start.index,frame.at]);
    return { action:start.name, ms:frame.at-start.at, start:start.at, frame, events, ...extra };
  }
  async function idle() {
    await page.waitForFunction(() => previewIdleNow() && !state.zoomRefinementTimer && !state.zoomRefinementInFlight,null,wait);
  }
  const zoom = percent => page.evaluate(percent => {
    els.zoomReadout.value = String(percent);
    els.zoomReadout.dispatchEvent(new Event("change"));
  },percent);
  for (const name of ["DSC00786.ARW","DSC00636.ARW"]) {
    const file = reusePhoto(name,path.resolve(__dirname,"../output/gpu-raw",name));
    resetPeak();
    const row = { name,lens,early,cold,actions:[] };
    rows.push(row);
    const fitStart = fitReplies.length;
    const add = async (start, frame, extra) => {
      const action = await segment(start,frame,extra);
      row.actions.push(action);
      console.log(name,lens,start.name,Math.round(action.ms),"ms",frame.error || "accepted");
    };
    const raw = await mark("open RAW at Fit");
    await page.evaluate(async ([file,mode]) => {
      const selection = await desktop.grantSourcePath(file);
      await openStagedDesktopSource({ ...selection, rawImportSettings:{lens:{mode}} });
    },[file,lens]);
    const original = await shown(raw,"Fit",{raw:true});
    assert.equal(original.frame.denoiseEnabled,false,"The initial RAW must open without a saved denoise grade");
    await add(raw,original);
    await idle();
    if (lens === "auto") {
      const correction = await page.evaluate(() => state.session.metadata.extra?.lens_correction);
      assert.ok(correction?.applied || String(correction).includes("'applied': True"),
        "Lensfun Auto must apply to " + name + ": " + JSON.stringify(correction));
    }
    const denoiseHeader = page.locator('[data-group="denoise"] .group-toggle');
    if (await denoiseHeader.getAttribute("aria-expanded") === "false") await denoiseHeader.click();
    await page.locator("#denoise-method").selectOption("high_iso");
    if (cold) {
      const jump = await mark("ordinary source at 74%");
      await zoom(74);
      await add(jump,await shown(jump,74,{raw:true}));
      await idle();
    }
    const first = await mark(cold ? "enable High ISO at 74%"
      : early ? "enable High ISO then zoom during Fit" : "enable High ISO at Fit");
    await page.locator("#denoise-bypass").click();
    let at74;
    if (cold) {
      at74 = await shown(first,74);
      await add(first,at74);
    } else if (early) {
      await page.waitForFunction(index => window.highIsoDisplayTrace.events.slice(index)
        .some(event => event.stage === "fit-start"),first.index,wait);
      const jump = await mark("request 74%");
      await zoom(74);
      at74 = await shown(first,74);
      await add(first,at74,{ zoomMs:at74.at-jump.at, zoomRequestedAt:jump.at });
      assert.ok(row.actions.at(-1).events.every(event => event.stage !== "shown" || event.mode !== "fit"
        || event.frame.grainRoute?.method !== "high_iso"),"74% must be the first accepted High ISO picture");
    } else {
      await add(first,await shown(first,"Fit"));
      const jump = await mark("Fit to 74%");
      await zoom(74);
      at74 = await shown(jump,74);
      await add(jump,at74);
    }
    await idle();
    if (at74.error) {
      row.blocked = ["pan at 74%", "Luminance at 74%"];
    } else {
      const pan = await mark("pan at 74%");
      const moved = await page.evaluate(async () => {
        const el = els.dropzone, prior = el.scrollLeft;
        el.scrollLeft += prior > 560 ? -560 : 560;
        await new Promise(resolve => requestAnimationFrame(resolve));
        const trace = window.highIsoDisplayTrace;
        const { frame, patch, ...picture } = trace.picture();
        const retained = frame.exact && (!patch || sharpPatchCoversViewport(els.previewCanvas.hdrFrameRegion));
        return { ...picture, frame, patch, retained, at:performance.now(), distance:el.scrollLeft-prior };
      });
      assert.ok(moved.distance,"The pan must move across the photo");
      await add(pan,moved.retained ? moved : await shown(pan,74),{ compositorOnly:moved.retained });
      await idle();
      const slider = page.locator("#denoise-high-iso-luminance");
      const input = await mark("Luminance 100% to 60% at 74%");
      await slider.evaluate(el => {
        state.previewScheduler.beginInteraction(el.id);
        el.value = String(Number(el.max)*0.6);
        el.dispatchEvent(new Event("input",{bubbles:true}));
      });
      await add(input,await shown(input,74,{slider:true}));
      const release = await mark("Luminance release at 74%");
      await slider.evaluate(el => el.dispatchEvent(new Event("change",{bubbles:true})));
      await add(release,await shown(release,74));
      await idle();
    }
    if (!early) {
      for (const percent of [100,124.1]) {
        const action = await mark("zoom to " + percent + "%");
        await zoom(percent);
        // Magnifying native pixels can keep the sharp patch already on screen.
        const retained = await page.evaluate(async percent => {
          await new Promise(resolve => requestAnimationFrame(resolve));
          const picture = window.highIsoDisplayTrace.picture();
          const { frame } = picture;
          return picture.zoom === percent && frame?.exact && frame.grainRoute?.method === "high_iso"
            && frame.processedLongEdge === requiredProcessingLongEdge() && presentationCoversView(state.currentView,frame)
            ? { ...picture, at:performance.now() } : null;
        },percent);
        await add(action,retained || await shown(action,percent),{ compositorOnly:Boolean(retained) });
        await idle();
      }
    }
    row.fitCache = fitReplies.slice(fitStart);
    assert.ok(row.fitCache.every(reply => reply.method === "PUT" || reply.status !== 200),
      "Use a fresh disposable Electron profile with no disk Fit cache");
    row.peakAppBytes = peakMemory();
    assert.ok(row.peakAppBytes > 0,"Measure whole-app memory during the replay");
    if (process.platform === "darwin") assert.ok(row.peakAppBytes < 4e9,"High ISO Grade exceeded the 4 GB Mac ceiling.");
    if (cold) {
      assert.ok(!at74.error,"Cold High ISO must draw an exact picture at 74%");
      assert.ok(row.actions.every(action => action.events.every(event => event.stage !== "high-iso-fit-planes")),
        "The cold 74% replay must work without building High ISO Fit terms");
    }
  }
}

async function main() {
  const harness = global.HDRFinisherElectronTestHarness;
  assert(harness,"Run with tests/run-in-electron.js under the shared GPU lock.");
  if (displayParity) assert.ok(reopen && !smoke && !nativeOnly,"Compare both Lensfun modes with --display-parity --reopen.");
  const photos = smoke ? ["DSC00786.ARW"] : ["DSC00786.ARW","DSC00636.ARW"];
  if (onlyPhoto) assert.ok(photos.includes(onlyPhoto),"--photo must name a Sony RAW covered by this check.");
  const referenceRows = reference ? JSON.parse(fs.readFileSync(reference,"utf8")).rows : null;
  if (referenceRows) assert.ok(reopen && !smoke && !nativeOnly,"Compare complete Fit and Lensfun receipts with --reopen.");
  const browser = await chromium.launch();
  const page = await browser.newPage();
  let sampling = true;
  let peak = 0, samples = 0;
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
  if (process.argv.includes("--measure-74")) {
    const rows = [];
    page.on("pageerror", error => console.error("Grade page error",error));
    try {
      await page.goto(process.env.HDR_FINISHER_URL);
      await page.waitForFunction(() => state.gpuPreview?.available,null,wait);
      await measureDisplayZoom(page,rows,() => { peak = 0; },() => peak);
    } finally {
      sampling = false;
      await sampler;
      fs.mkdirSync(output,{recursive:true});
      fs.writeFileSync(path.join(output,"timings.json"),JSON.stringify({machine:os.model?.() || os.machine(),rows},null,2)+"\n");
      await browser.close();
    }
    return;
  }
  const reads = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/denoise-high-iso")) reads.push(url.pathname);
  });
  page.on("pageerror", error => console.error("Grade page error",error));
  page.on("console", message => {
    if (["warning","error"].includes(message.type())) console.log("Grade console",message.text());
  });
  const rows = [];
  const projects = reopen ? fs.mkdtempSync(path.join(os.tmpdir(),"hdr-high-iso-reopen-")) : null;
  try {
    await page.goto(process.env.HDR_FINISHER_URL);
    await page.waitForFunction(() => state.gpuPreview?.available,null,wait);
    await page.evaluate(() => {
      const renderer = state.gpuPreview;
      const record = renderer.recordStage;
      const reserve = renderer.reserveDenoiseGpu;
      window.highIsoTiming = [];
      renderer.recordStage = function(stage, detail) {
        if (stage.startsWith("high-iso-")) window.highIsoTiming.push({stage,...detail});
        return record.call(this,stage,detail);
      };
      renderer.reserveDenoiseGpu = async function(kind, ...args) {
        try { return await reserve.call(this,kind,...args); }
        catch (error) {
          if (kind.startsWith("High ISO") && error.grainSnapshot) {
            const {requested_bytes,reservation_limit_bytes,allocator_bytes,resident_bytes,app_headroom_bytes} = error.grainSnapshot;
            console.error("High ISO admission refused",JSON.stringify({kind,reason:error.grainReason,
              requested_bytes,reservation_limit_bytes,allocator_bytes,resident_bytes,app_headroom_bytes}));
          }
          throw error;
        }
      };
    });
    for (const name of onlyPhoto ? [onlyPhoto] : photos) {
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
      if (displayParity) row.displayOff = await verifyExactDisplay(page);
      if (!smoke) {
        for (const zoom of displayParity ? [] : nativeOnly ? ["100%"] : ["Fit","100%"]) {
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
            const points = max > 1 ? [0.37,0.72,1] : [0.37,0.72,0.28];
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
            if (displayParity) row.displayAuto = await verifyExactDisplay(page);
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
        await page.evaluate(() => { window.checkedHighIsoSource = state.gpuPreview.highIsoSource; });
        assert.ok(await page.evaluate(() => queueEditCommand("undo")));
        await page.waitForFunction(() => !state.denoise.enabled && previewIdleNow(), null, wait);
        assert.ok(await page.evaluate(() => state.gpuPreview.highIsoSource === window.checkedHighIsoSource),
          "Bypass keeps this photo's compatible Bayer source.");
        await page.locator("#denoise-method").selectOption("clean_grain");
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

async function verifyExactDisplay(page) {
  // Exercise the exact 74% fallback even if Fit also built a middle level.
  await page.evaluate(() => { state.gpuPreview.residentGrainZoomEdges = () => []; });
  try { return await verifyDisplay(page); }
  finally { await page.evaluate(() => { delete state.gpuPreview.residentGrainZoomEdges; }); }
}

async function verifyDisplay(page) {
  async function region(after) {
    await page.waitForFunction(after => {
      const frame = state.acceptedPresentation;
      const error = state.denoiseRuntime[state.currentView].error;
      if (error) throw Error(error);
      return state.zoomPercent === 74 && frame?.exact && frame.grainRoute?.method === "high_iso"
        && frame.processedLongEdge === requiredProcessingLongEdge()
        && presentationCoversView(state.currentView,frame) && previewIdleNow()
        && !state.zoomRefinementTimer && !state.zoomRefinementInFlight
        && window.highIsoTiming.slice(after).some(stage => stage.stage === "high-iso-display-planes");
    },after,wait);
    return page.evaluate(after => {
      const draws = window.highIsoTiming.slice(after).filter(stage => stage.stage === "high-iso-display-planes");
      const { width, height } = draws.at(-1);
      const patch = els.previewCanvas.hdrFrameRegion;
      return { width,height, draws, next:window.highIsoTiming.length,
        presentationPixels:patch ? patch.width*patch.height : width*height,
        visible:visibleOutputRect(width,height,{includeWhole:true,element:activePreviewElement()}) };
    },after);
  }
  const start = await page.evaluate(() => {
    const start = window.highIsoTiming.length;
    setCustomZoom(74);
    return start;
  });
  const first = await region(start);
  await page.evaluate(() => {
    const view = els.dropzone;
    // More than a native 448-pixel core, but the two visible regions overlap.
    view.scrollLeft += view.scrollLeft > 320 ? -320 : 320;
  });
  const next = await region(first.next);
  for (const view of [first,next]) {
    assert.ok(view.presentationPixels < view.width*view.height,"Grade should only present the visible 74% region.");
    assert.ok(view.draws.every(({ region, width, height, nativeCores }) =>
      region.width*region.height < width*height && nativeCores > 0),
    "Grade should allocate only bounded 74% term buffers.");
  }
  assert.notEqual(first.visible.x,next.visible.x,"The pan must expose a new part of the image.");

  const evidence = await page.evaluate(async ({ width,height,views }) => {
    const renderer = state.gpuPreview;
    const picture = await renderer.highIsoSource.promise;
    const device = renderer.device;
    const create = device.createBuffer;
    const combos = [[1,1,.15,0],[0,0,0,1],[0,1,.5,1],[1,0,.5,0],[1,1,0,1]];
    const termsBytes = 5*16, pixelBytes = 8;
    const intersection = (a,b) => {
      const x = Math.max(a.x,b.x), y = Math.max(a.y,b.y);
      return {x,y,width:Math.min(a.x+a.width,b.x+b.width)-x,height:Math.min(a.y+a.height,b.y+b.height)-y};
    };
    const hash = async (bytes,encode) => {
      const buffer = device.createBuffer({size:bytes,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
      try {
        const command = device.createCommandEncoder();
        encode(command,buffer);
        device.queue.submit([command.finish()]);
        await buffer.mapAsync(GPUMapMode.READ);
        return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",buffer.getMappedRange())),
          byte => byte.toString(16).padStart(2,"0")).join("");
      } finally { buffer.destroy(); }
    };
    const tiles = new Map();
    const label = "High ISO display terms ";
    let newTiles;
    device.createBuffer = function(desc) {
      const buffer = create.call(this,desc);
      if (newTiles != null && desc.label?.startsWith(label)) {
        const key = desc.label.slice(label.length);
        const [x,y,width,height] = key.split(",").map(Number);
        tiles.set(key,{region:{x,y,width,height},buffer});
        // A clipped edge tile may be replaced during a pan by a differently
        // sized buffer that overlaps it. Inspect only the terms still owned
        // by the picture, not destroyed buffers from the preceding viewport.
        const destroy = buffer.destroy;
        buffer.destroy = function() {
          if (tiles.get(key)?.buffer === this) tiles.delete(key);
          return destroy.call(this);
        };
        newTiles++;
      }
      return buffer;
    };
    async function clearDisplay() {
      // Select a different display lattice so the independent reference
      // cannot pick up terms that came from the viewport under test.
      const result = await picture.fit(width-1,height,
        {highIsoLuminance:1,highIsoColor:1,highIsoGrain:.15,highIsoShadowColor:0},
        ()=>true,null,false,{x:0,y:0,width:1,height:1});
      result.dispose();
      tiles.clear();
    }
    async function readWindow(window, probes) {
      const results = probes.map(() => []);
      let mix = 0;
      for (const [highIsoLuminance,highIsoColor,highIsoGrain,highIsoShadowColor] of combos) {
        newTiles = 0;
        const image = await picture.fit(width,height,
          {highIsoLuminance,highIsoColor,highIsoGrain,highIsoShadowColor},()=>true,null,false,window);
        const allocated = newTiles;
        newTiles = undefined;
        try {
          const source = image.displayRegion;
          if (!source) throw Error("No bounded High ISO image was prepared.");
          if (mix++ === 0) {
            if (!allocated) throw Error("The check did not capture a new reduction.");
            for (const [i,probe] of probes.entries()) {
              const bytes = probe.width*termsBytes;
              results[i].push(await hash(bytes*probe.height,(encoder,buffer) => {
                let copied = 0;
                for (const {region,buffer:sum} of tiles.values()) {
                  const part = intersection(region,probe);
                  if (part.width <= 0 || part.height <= 0) continue;
                  copied += part.width*part.height;
                  for (let y=part.y;y<part.y+part.height;y++) {
                    const from = ((y-region.y)*region.width+part.x-region.x)*termsBytes;
                    const to = (y-probe.y)*bytes+(part.x-probe.x)*termsBytes;
                    encoder.copyBufferToBuffer(sum,from,buffer,to,part.width*termsBytes);
                  }
                }
                if (copied !== probe.width*probe.height) throw Error("Live display terms must cover the probe exactly once.");
              }));
            }
          } else if (allocated) {
            throw Error("A slider change unexpectedly rebuilt the five terms.");
          }
          for (const [i,probe] of probes.entries()) {
            const stride = Math.ceil(probe.width*pixelBytes/256)*256;
            results[i].push(await hash(stride*probe.height,(encoder,buffer) => {
              encoder.copyTextureToBuffer({texture:image.texture,origin:[probe.x-source.x,probe.y-source.y]},
                {buffer,bytesPerRow:stride},[probe.width,probe.height]);
            }));
          }
        } finally { image.dispose(); }
      }
      return results;
    }
    try {
      const firstY = Math.min(...views.map(r => r.y)), lastY = Math.max(...views.map(r => r.y+r.height));
      const strips = [];
      // Reproduce the whole 74% width on its original grid, in disjoint
      // bands, because the complete five-plane picture exceeds the Mac's
      // budget. Check all visible pixels and all five float32 terms.
      const rows = Math.min(256,Math.floor(Math.min(device.limits.maxStorageBufferBindingSize,
        device.limits.maxBufferSize)/(width*termsBytes)));
      for (let y=Math.floor(firstY/rows)*rows;y<lastY;y+=rows) {
        strips.push({x:0,y,width,height:Math.min(rows,height-y)});
      }
      const probes = views.map(view => strips.map(strip => intersection(view,strip))
        .filter(r => r.width > 0 && r.height > 0));
      await clearDisplay();
      const expected = [];
      for (const [i,view] of views.entries()) {
        expected.push(await readWindow(view,probes[i]));
        if (i && !window.highIsoTiming.findLast(stage => stage.stage === "high-iso-display-planes")?.reusedPixels) {
          throw Error("The pan did not reuse its overlapping terms.");
        }
      }
      await clearDisplay();
      for (const strip of strips) {
        const selection = probes.flatMap((list,v) => list.map((probe,i) => ({probe,v,i})))
          .filter(({probe}) => probe.y >= strip.y && probe.y < strip.y+strip.height);
        const reference = await readWindow(strip,selection.map(({probe}) => probe));
        for (const [index,{v,i}] of selection.entries()) {
          for (const [pass,value] of reference[index].entries()) {
            if (value !== expected[v][i][pass]) {
              throw Error(`74% ${pass === 0 ? "terms" : "slider mix " + pass} differ from full-width reduction (view ${v}, strip ${i}).`);
            }
          }
        }
      }
      return { views,strips:strips.length,hashes:expected };
    } finally { device.createBuffer = create; }
  },{width:first.width,height:first.height,views:[first.visible,next.visible]});
  await page.evaluate(() => setCustomZoom(100));
  await ready(page,null,true);
  evidence.nativePanHash = await verifyNativePan(page);
  await page.evaluate(() => setZoomMode("fit"));
  await page.waitForFunction(() => state.zoomMode === "fit" && state.acceptedPresentation?.exact
    && state.acceptedPresentation.grainRoute?.method === "high_iso"
    && state.acceptedPresentation.processedLongEdge === requiredProcessingLongEdge() && previewIdleNow(),null,wait);
  return evidence;
}

async function verifyNativePan(page) {
  const scrollBefore = await page.evaluate(() => {
    const viewer = els.dropzone;
    const before = viewer.scrollLeft;
    viewer.scrollLeft += before > 560 ? -560 : 560;
    return before;
  });
  await page.waitForFunction(before => {
    const frame = state.acceptedPresentation;
    return els.dropzone.scrollLeft !== before && frame?.exact && previewIdleNow()
      && presentationCoversView(state.currentView,frame)
      && state.gpuPreview.tiledExecutionMetrics?.sourceRoute === "high-iso-native";
  },scrollBefore,wait);
  const hashVisible = () => page.evaluate(async () => {
    const renderer = state.gpuPreview;
    const target = renderer.presentationTarget;
    const { frameWidth, frameHeight } = els.previewCanvas.hdrFrameRegion;
    const visible = visibleOutputRect(frameWidth,frameHeight,{includeWhole:true});
    const { width, height, values } = await renderer.readPresentationRegion(visible.width,visible.height,visible.x,visible.y);
    if (width !== visible.width || height !== visible.height || !HDRViewportRequest.covers(target.region,visible)) {
      throw Error("The native presentation must cover the entire visible picture");
    }
    const digest = await crypto.subtle.digest("SHA-256",Float32Array.from(values));
    return Array.from(new Uint8Array(digest),byte => byte.toString(16).padStart(2,"0")).join("");
  });
  const prepared = await hashVisible();
  const redrawn = await page.evaluate(async () => {
    const renderer = state.gpuPreview;
    const nativeFrame = renderer.nativeHighIsoFrame;
    renderer.nativeHighIsoFrame = () => null;
    renderer.tileScheduler.accepted.clear();
    try {
      return await renderGpuDraft(state.currentView,{ tier:"refinement", reason:"pan", panPass:true, viewport:true });
    } finally { renderer.nativeHighIsoFrame = nativeFrame; }
  });
  assert.ok(redrawn,"The reference pan must redraw with the ordinary source upload");
  assert.equal(await page.evaluate(() => state.gpuPreview.tiledExecutionMetrics.sourceRoute),"region");
  assert.equal(await hashVisible(),prepared,"The native view must match the original transport pixel for pixel");
  return prepared;
}

main().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => global.HDRFinisherElectronTestHarness?.close());
