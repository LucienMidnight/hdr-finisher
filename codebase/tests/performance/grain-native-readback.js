// V1-081 diagnostic. Run with the shared lock around node tests/run-in-electron.js <this file>.
// Default diagnostic closes Electron before its offline reference. --batch modes
// keep it open and count the worker and desktop in the same memory census.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync, spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const { pythonExecutable } = require("../../tools/lib/platform.cjs");
const { MemoryMonitor } = require("../../tools/library-memory-monitor.cjs");
const { defaultAppMemoryBytes } = require("../../desktop/lib/application-preferences");
const reusePhoto = require("../helpers/reuse-test-photo.cjs");
const harness = global.HDRFinisherElectronTestHarness;
const extra = process.argv.find(arg=>arg.startsWith("--photo="))?.slice(8);
const name = extra || "DSC00636.ARW";
const out = path.resolve("output/grain-native-readback");

function checkedSource(name) {
  const cache = path.resolve("output/test-photos");
  const file = name !== "DSC00636.ARW" ? [cache, ...fs.readdirSync(cache,{withFileTypes:true})
    .filter(e=>e.isDirectory()).map(e=>path.join(cache,e.name))]
    .map(dir=>path.join(dir,name)).find(f=>fs.existsSync(f) && !fs.existsSync(f+".hdrf"))
    : reusePhoto(name, path.resolve("output/grain-large-photo-parity", name));
  const expected = require("../test-photos.manifest.json").files.find(f => f.name === name);
  assert.equal(require("node:crypto").createHash("sha256").update(fs.readFileSync(file)).digest("hex"), expected.sha256);
  assert.ok(fs.realpathSync(file).startsWith(fs.realpathSync("output/test-photos") + path.sep));
  return file;
}

async function run() {
  assert.ok(harness, "Use tests/run-in-electron.js");
  fs.mkdirSync(out, {recursive:true});
  const scratch = fs.mkdtempSync(path.join(out, "test-"));
  let closing = false;
  try {
    if (!process.argv.includes("--batch=production")) assert.equal(Boolean(extra), process.argv.includes("--batch=survey"));
    if (extra) {
      assert.ok(["IMG_7723.CR3","P1010004.ORF","DSC00512.ARW"].includes(extra));
    }
    const file = checkedSource(name);
    const mode = process.argv.find(arg => arg.startsWith("--batch="))?.slice(8);
    if (mode) {
      const others = ["six", "production-six"].includes(mode) ? ["IMG_7723.CR3", "P1010004.ORF"].map(checkedSource) : [];
      await require("../helpers/grain-batch.cjs")(mode, file, harness, readback, others);
      closing = true;
      await harness.close({afterShutdown:verifyQuit});
      return;
    }
    await capture(scratch, file);
    closing = true;
    await harness.close({afterShutdown() {
      verifyQuit();
      execFileSync(pythonExecutable(), ["-u", "tests/helpers/grain_native_readback.py", scratch, file], {
        stdio:"inherit", env:{...process.env, HDR_FINISHER_TEST_MODE:"1", HDR_FINISHER_APP_DATA_DIR:path.join(scratch,"profile")},
      });
    }});
  } finally {
    try { if (!closing) await harness.close(); }
    finally {
      reusePhoto.cleanup();
      fs.rmSync(scratch, {recursive:true, force:true});
    }
  }
}

function verifyQuit() {
  const events = fs.readFileSync(path.join(harness.userDataDirectory, "logs/runner-main-events.log"), "utf8");
  assert.ok(events.trim().split("\n").some(line=>JSON.parse(line).event === "quit"), "Graceful quit required");
}

async function readback(batch) {
  const now = () => performance.now();
  const gpu = state.gpuPreview, device = gpu.device;
  if (batch) {
    const start = now(), edge = Math.max(batch.width, batch.height);
    if (state.session || !gpu.available || gpu.adapterInfo?.fallback) throw Error("Need idle hardware GPU");
    gpu.resetSession(batch.id);
    const measure = gpu.fetchDenoiseModel;
    // Reuse the worker’s own freshly measured Clean Grain noise model.
    gpu.fetchDenoiseModel = async () => batch.model;
    try {
      if (!await gpu.analyzeDenoiseProxy(batch.id, "hdr", batch.adjustments, edge, 0, batch.id,
        batch.controls, 0, edge, {gradeGpuGrain:true})) throw Error("GPU preparation refused");
    } finally {
      gpu.fetchDenoiseModel = measure;
    }
    window.nativeGrainProbe = {proxy:{sessionId:batch.id, lane:"hdr", sourceIdentity:batch.id,
      geometrySignature:JSON.stringify(batch.adjustments.shared.geometry)}, setupMs:now()-start};
  }
  const selector = gpu.denoiseSourceSelector;
  const {grain, adaptiveScratch} = selector.cache, controls = selector.controls;
  const {width,height,nativeEdge} = grain;
  const {proxy, setupMs} = window.nativeGrainProbe;
  const revision = batch ? 0 : state.editRevision;
  const current = () => state.gpuPreview === gpu && gpu.device === device &&
    gpu.denoiseSourceSelector === selector && !gpu.deviceLost &&
    (batch ? gpu.sessionId === batch.id : state.editRevision === revision &&
    state.session.session_id === proxy.sessionId && state.acceptedPresentation?.grainRoute?.route === "gpu");
  if (!current() || !grain.gpu || grain.token || !grain.split || !HDRDenoiseQuality.preparedGrain ||
      controls.method !== "clean_grain" || controls.colorSplotches !== 1 || proxy.lane !== "hdr" ||
      width !== (batch?.width ?? 8660) || height !== (batch?.height ?? 5784) || nativeEdge !== Math.max(width,height)) throw Error("Wrong GPU recipe or photo");
  const weights = [controls.amount, controls.luminance, controls.colorNoise, controls.detailRecovery];
  const sizes = adaptiveResolveOptions(controls);
  // Use whole native tiles with the live reconstruction halo. Only outer image
  // edges are partial. One output and one readback buffer are reused serially.
  const columns = 4096, rows = 512, border = Math.ceil(adaptiveScratch.margin / 16) * 16;
  const stripUpload = {device, maxWidth:columns + 2 * border, maxRows:rows + 2 * border,
    slots:2, chunkBytes:Math.min(8 * 1024 ** 2, device.limits.maxBufferSize), ring:[], retired:[]};
  const bytes = columns * rows * 8;
  const allocations = {source:stripUpload.maxWidth * stripUpload.maxRows * 8,
    staging:4 * stripUpload.chunkBytes, output:bytes, readback:bytes, write:bytes};
  const started = now();
  const lease = await gpu.reserveDenoiseGpu("test-native-grain-readback", allocations);
  let target, buffer, writer;
  const chunks = [];
  let fetchMs = 0, dispatchMs = 0, copyMs = 0, writeMs = 0;
  try {
    // Origin-private storage in the launcher's disposable profile. No CDP
    // base64 conversion or second full-size picture in renderer memory.
    const root = await navigator.storage.getDirectory();
    const file = await root.getFileHandle("native.rgba", {create:true});
    writer = await file.createWritable();
    target = gpu.createDenoiseTexture(columns, rows, "test-native-output");
    buffer = device.createBuffer({size:bytes, usage:GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ});
    for (let y = 0; y < height; y += rows) {
      for (let x = 0; x < width; x += columns) {
        const tile = {x, y, width:Math.min(columns, width-x), height:Math.min(rows, height-y)};
        const left = Math.max(0,x-border), top = Math.max(0,y-border);
        const rect = {x:left,y:top,width:Math.min(width,x+columns+border)-left,height:Math.min(height,y+rows+border)-top};
        const start = now();
        const source = await gpu.loadProxyRegion(proxy.sessionId, proxy.lane, nativeEdge, proxy.geometrySignature,
          revision, proxy.sourceIdentity, null, rect, {stripUpload, transient:true, isCurrent:current,
            signal:AbortSignal.timeout(15000)});
        if (!current() || !source || source.width !== width || source.height !== height ||
            source.sourceEpoch !== grain.sourceEpoch || source.workingSpace !== grain.workingSpace ||
            Object.keys(rect).some(key => source.region[key] !== rect[key])) throw Error("Stale or missing native pixels");
        const loaded = now();
        fetchMs += loaded - start;
        device.pushErrorScope("validation");
        const stride = Math.ceil(tile.width * 8 / 256) * 256, length = stride * tile.height;
        let params;
        try {
          const encoder = device.createCommandEncoder();
          params = gpu.encodeAdaptiveDenoise(encoder, selector, weights, sizes, tile, target, tile, source);
          device.queue.submit([encoder.finish()]);
          await device.queue.onSubmittedWorkDone();
          const finished = now();
          dispatchMs += finished - loaded;
          const copy = device.createCommandEncoder();
          copy.copyTextureToBuffer({texture:target.texture}, {buffer,bytesPerRow:stride}, [tile.width,tile.height]);
          device.queue.submit([copy.finish()]);
          await buffer.mapAsync(GPUMapMode.READ, 0, length);
          const mapped = now();
          copyMs += mapped - finished;
          await writer.write(new Uint8Array(buffer.getMappedRange(0,length)));
          writeMs += now() - mapped;
        } finally {
          buffer.unmap();
          params?.paramBuffer.destroy();
          const error = await device.popErrorScope();
          if (error) throw Error(error.message);
        }
        chunks.push({...tile,stride});
        if (batch) await window.grainSectionComplete(batch.id, tile);
        if (batch?.cancel && chunks.length === 1) {
          await window.cancelGrainBatch();
          throw Error("Cancelled after first GPU section");
        }
      }
    }
    await writer.close();
    writer = null;
    if (!current()) throw Error("Grain changed during readback");
    return {width,height,setupMs,fetchMs,dispatchMs,copyMs,writeMs,nativeMs:now()-started,
      chunks, allocations, controls:batch?.controls ?? state.denoise.controls, settings:batch?.adjustments.hdr ?? state.adjustments.hdr,
      size:(await file.getFile()).size};
  } finally {
    await writer?.abort();
    buffer?.destroy();
    target?.texture.destroy();
    await gpu.releaseDenoiseGrainStrip(stripUpload);
    gpu.gpuAllocator.releaseReservation(lease);
  }
}

async function capture(scratch, file) {
  const browser = await require("playwright").chromium.launch();
  const errors = [], memory = new MemoryMonitor(defaultAppMemoryBytes());
  const observer = spawn(pythonExecutable(), ["tools/measure-library-processes.py",
    process.env.HDR_FINISHER_ELECTRON_MAIN_PID, ".25"]);
  const samples = [];
  const stopped = new Promise(resolve => observer.on("close",resolve));
  observer.on("error", e => errors.push(e.message));
  observer.stderr.on("data", s => errors.push(String(s)));
  createInterface({input:observer.stdout}).on("line", line => {
    const sample = JSON.parse(line);
    memory.sample(sample);
    const {at,totalBytes,availableBytes,macPressureLevel,systemReserveBytes} = sample;
    samples.push({at,totalBytes,availableBytes,macPressureLevel,systemReserveBytes});
  });
  try {
    const page = await browser.newPage();

    page.setDefaultTimeout(90000);
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(process.env.HDR_FINISHER_URL, {waitUntil:"networkidle"});
    await page.locator(".top-actions #grade-autosave[aria-pressed=true]").click();
    await page.evaluate(async raw => openDesktopSelection({kind:"source", ...await desktop.grantSourcePath(raw)}), file);
    const ready = () => page.waitForFunction(() => state.activeWorkflow === "grade" && !state.importInProgress &&
      !state.gradeOpen && state.acceptedPresentation?.exact && viewerState().status === "ready" &&
      state.acceptedPresentation.generation === state.previewGeneration[state.currentView] &&
      !state.gpuDraftInFlight && !state.denoiseInputQueue?.running);
    await ready();
    await page.evaluate(async () => {
      const adjustments = structuredClone(state.adjustments);
      Object.assign(adjustments.hdr, {exposure:.25,highlight_section_enabled:true,highlight_compression_target_nits:1000});
      await queueEditCommand("set_global_adjustments", {adjustments});
    });
    await ready();
    console.log("Starting Clean Grain on original Sony");
    await page.evaluate(async () => {
      if (state.denoise.enabled) throw Error("Expected an unedited RAW");
      const gpu = state.gpuPreview, resize = gpu.resizeNativeDenoiseGrain;
      const start = performance.now();
      // Observe calibration and the identity used by the real Fit draw.
      gpu.resizeNativeDenoiseGrain = function(proxy,...rest) {
        window.nativeGrainProbe ??= {proxy,setupMs:performance.now()-start};
        return resize.call(this,proxy,...rest);
      };
      await setDenoiseEnabled(true);
    });
    await ready();
    await page.waitForFunction(() => state.acceptedPresentation?.grainRoute?.route === "gpu" &&
      state.denoiseRuntime[state.currentView]?.status === "ready" && state.acceptedPresentation.exact);
    console.log("Exact GPU Fit ready");
    const result = await page.evaluate(readback);
    fs.writeFileSync(path.join(out,"gpu.json"), JSON.stringify(result,null,2));
    const {chunks,settings,controls,...timings} = result;
    console.log(JSON.stringify({...timings,chunks:chunks.length}));
    // One closed, unique file of the measured length in this disposable profile.
    const files = fs.readdirSync(harness.userDataDirectory,{recursive:true,withFileTypes:true})
      .filter(e=>e.isFile()).map(e=>path.join(e.parentPath,e.name))
      .filter(p=>fs.statSync(p,{throwIfNoEntry:false})?.size === result.size);
    assert.equal(files.length,1);
    fs.copyFileSync(files[0],path.join(scratch,"native.rgba"),fs.constants.COPYFILE_EXCL);
    await page.evaluate(async () => (await navigator.storage.getDirectory()).removeEntry("native.rgba"));
    // Grade uses an in-page save choice. Finish this disposable edit before
    // asking the Electron launcher to quit. reusePhoto restores its sidecar.
    assert.ok(await page.evaluate(() => HDRGradeSaving.save({waitForDisk:true})));
    assert.deepEqual(errors,[]);
    assert.ok(samples.length && Date.now()-memory.last.at < 2000);
    assert.ok(samples.every((s,i) => s.availableBytes >= s.systemReserveBytes && (!i || s.at-samples[i-1].at < 2000)));
    assert.deepEqual(memory.failures(),[]);
    assert.equal(memory.report().overCeilingBytes,0);
  } finally {
    observer.kill();
    await stopped;
    fs.writeFileSync(path.join(out,"memory.json"),JSON.stringify({errors,samples,...memory.report()}));
    const log = path.join(harness.userDataDirectory,"logs/backend.log");
    if (fs.existsSync(log)) fs.copyFileSync(log,path.join(out,"backend.log"));
  }
}

run().catch(error=>{ console.error(error); process.exitCode=1; });
