// V1-023. Two ordinary edit/save/export returns with one disposable 50 MP RAW.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { spawn, execFileSync } = require("node:child_process");
const { createInterface } = require("node:readline");
const { chromium } = require("playwright");
const { MemoryMonitor } = require("../../tools/library-memory-monitor.cjs");
const { pythonExecutable } = require("../../tools/lib/platform.cjs");
const { defaultAppMemoryBytes } = require("../../desktop/lib/application-preferences");
const reusePhoto = require("../helpers/reuse-test-photo.cjs");
const harness = global.HDRFinisherElectronTestHarness;
const jxl = process.argv.includes("--full-size-jxl");
const single = process.argv.includes("--single");
const neo = jxl && process.platform === "darwin" && require("node:os").totalmem() === 8 * 1024 ** 3
  && execFileSync("/usr/sbin/sysctl", ["-n", "hw.model"], {encoding:"utf8"}).trim() === "Mac17,5";
const mixed = process.argv.includes("--mixed");
if (mixed) assert.ok(neo && !single, "Use --mixed with --full-size-jxl on the 8 GB Neo");
const out = mixed ? fs.mkdtempSync(path.resolve("output/library-grade-mixed-")) : single ? fs.mkdtempSync(path.resolve("output/library-grade-single-")) : path.resolve(jxl ? "output/library-grade-delivery-jxl" : "output/library-grade-delivery");
const name = "DSC00636.ARW";

// Approved cold-batch file references, including both corrected and uncorrected JPEG XL.
const references = {
  [name]: [50, "dbd071d819ff5b7665c8a5ac6e16321a2f43df7ed55e0a19bda332b112d907cd"],
  "IMG_7723.CR3": [24, "d4a77549a729af6e3fff9eb76cc122e994049ff588d4f07891a5b0165a0695b8"],
  "P1010004.ORF": [16, "0e6c61dddc5d17d6dfb6086e98c060f115c7bb1f25727402dea0deb9ed308c76"],
};

function inputs() {
  const folder = mixed && fs.realpathSync(fs.mkdtempSync(path.join(harness.userDataDirectory, "mixed-")));
  return (mixed ? Object.keys(references) : [name]).map(filename => {
    const file = mixed ? path.resolve("output/test-photos",
      filename === name ? "grain-large-photo-parity" : "library-mixed-v1-run", filename)
      : reusePhoto(name, path.resolve("output/grain-large-photo-parity", name));
    assert.ok(fs.realpathSync(file).startsWith(fs.realpathSync("output/test-photos") + path.sep));
    const expected = require("../test-photos.manifest.json").files.find(f => f.name === filename);
    assert.equal(createHash("sha256").update(fs.readFileSync(file)).digest("hex"), expected.sha256);
    if (!mixed) return file;
    // Only this disposable profile ever receives edits. Share the existing RAW bytes.
    const link = path.join(folder, filename);
    fs.linkSync(file, link);
    return link;
  });
}

function observe() {
  const memory = new MemoryMonitor(defaultAppMemoryBytes());
  const errors = [];
  const pid = process.env.HDR_FINISHER_ELECTRON_MAIN_PID;
  assert.ok(Number(pid) > 0);
  const child = spawn(pythonExecutable(), ["tools/measure-library-processes.py", pid, ".25", ...(neo ? ["--mac-host-trace"] : [])]);
  let count = 0, stopping = false;
  const report = path.join(out, "memory.jsonl");
  fs.writeFileSync(report, "");
  const ended = new Promise(resolve => child.once("close", () => {
    if (!stopping) errors.push("Observer stopped early");
    resolve();
  }));
  child.on("error", error => errors.push(error.message));
  child.stderr.on("data", data => errors.push(String(data)));
  createInterface({ input: child.stdout }).on("line", line => {
    try {
      const sample = JSON.parse(line);
      memory.sample(sample);
      fs.appendFileSync(report, line + "\n");
      count++;
    } catch (error) { errors.push(error.message); }
  });
  return {
    check() {
      assert.deepEqual(errors, []);
      assert.ok(count > 0 && Date.now() - memory.last.at < 2000, "Missing live memory samples");
      assert.deepEqual(memory.failures(), []);
      return { count, settled: memory.last.totalBytes, peak: memory.peakBytes };
    },
    async close() {
      stopping = true;
      child.kill();
      await ended;
      const report = memory.report();
      fs.writeFileSync(path.join(out, "memory.json"), JSON.stringify({ errors, count, ...report }, null, 2));
      if (report.memoryViolation) {
        const {reason, sample} = report.memoryViolation;
        console.error("Memory check failed", {reason, at:sample.at, availableBytes:sample.availableBytes,
          totalBytes:sample.totalBytes, systemReserveBytes:sample.systemReserveBytes});
        process.exitCode = 1;
      }
    }
  };
}

async function cycle(page, file, exposure, monitor) {
  const name = path.basename(file);
  const started = Date.now();
  const mark = stage => console.log(JSON.stringify({ at: Date.now(), stage, name, exposure, elapsed: Date.now() - started }));
  const ready = () => page.waitForFunction(filename => state.activeWorkflow === "grade"
    && !state.importInProgress && !state.gradeOpen && state.session?.source.filename === filename
    && HDRGradeSaving.ready() && state.acceptedPresentation?.exact && viewerState().status === "ready"
    && state.acceptedPresentation.generation === state.previewGeneration[state.currentView]
    && state.gpuPreview?.lastPresentedFrame?.applicationGeneration === state.acceptedPresentation.generation
    && !state.gpuDraftInFlight && !state.denoiseInputQueue?.running, name).catch(async error => {
      console.error("Grade at timeout", await page.evaluate(() => ({
        workflow: state.activeWorkflow, viewer: viewerState().status, ready: HDRGradeSaving.ready(),
        exact: state.acceptedPresentation?.exact, route: state.acceptedPresentation?.grainRoute,
        generation: state.previewGeneration[state.currentView], shown: state.acceptedPresentation?.generation,
        gpu: state.gpuPreview?.lastPresentedFrame?.applicationGeneration,
        denoise: state.denoiseRuntime[state.currentView]?.status, refusal: state.gpuPreview?.lastRenderRefusal,
      })));
      throw error;
    });
  const pictured = previous => page.waitForFunction(({filename, previous}) => {
    const lib = document.querySelector("#library-frame").contentWindow;
    if (state.activeWorkflow !== "import") return false;
    const cell = [...lib.document.querySelectorAll("#grid-space .library-cell")]
      .find(item => item.dataset.path.replaceAll("\\", "/").endsWith("/" + filename));
    const key = cell?.querySelector("canvas[data-picture-key]:not([hidden])")?.dataset.pictureKey;
    return key && key !== previous && key;
  }, {filename:name, previous});
  const before = await (await pictured()).jsonValue();
  mark("grid");
  await page.evaluate(async raw => openDesktopSelection({kind:"source", ...await desktop.grantSourcePath(raw), fromLibrary:true}), file);
  await ready();
  mark("fit");
  if (exposure === .5) {
    const reopened = await page.evaluate(() => ({
      exposure: state.adjustments.hdr.exposure, route: state.acceptedPresentation?.grainRoute?.route,
    }));
    assert.deepEqual(reopened, {exposure:.25, route:"gpu"});
  }
  const { width, height } = await page.evaluate(() => state.session.source);
  assert.equal(Math.round(width * height / 1e6), references[name][0]);
  await page.evaluate(() => { if (!state.denoise.enabled) return setDenoiseEnabled(true); });
  await ready();
  await page.evaluate(async value => {
    const adjustments = structuredClone(state.adjustments);
    adjustments.hdr.exposure = value;
    adjustments.hdr.highlight_section_enabled = true;
    adjustments.hdr.highlight_compression_target_nits = 1000;
    await queueEditCommand("set_global_adjustments", { adjustments });
  }, exposure);
  await ready();
  await page.waitForFunction(() => state.acceptedPresentation?.grainRoute?.route === "gpu"
    && state.denoiseRuntime[state.currentView]?.status === "ready" && state.acceptedPresentation.exact);
  mark("edited");
  const id = await page.evaluate(async () => {
    if (!await HDRGradeSaving.save({waitForDisk:true})) throw Error("Save failed");
    return state.session.session_id;
  });
  const bytes = fs.readFileSync(file + ".hdrf");
  const { grade } = JSON.parse(bytes);
  assert.equal(grade.global_adjustments.hdr.exposure, exposure);
  assert.ok(grade.denoise.enabled && grade.denoise.controls.method === "clean_grain");
  mark("saved");
  const extension = jxl ? "jxl" : "jpg";
  const output = path.join(harness.userDataDirectory, "original-" + exposure + "." + extension);
  try {
    await harness.selectExportPath(output);
    const grant = await page.evaluate(ext => desktop.chooseExportPath({extension:ext, suggestedName:"original." + ext}), extension);
    mark("export");
    const response = await page.request.post(new URL("/api/session/" + id + "/export", process.env.HDR_FINISHER_URL).href, {
      timeout: 480000, data: {
        ...(jxl ? {format:"jpegxl_hdr", jpegxl_precision:"uint16"} : {
          format:"jpeg_ultrahdr", jpeg_chroma_subsampling:"444", jpeg_gain_map_quality:100, jpeg_gain_map_scale:"full",
        }),
        metadata_policy:"none", quality:100, dithering:"off", guarantee_hdr_peak:true,
        output_finishing:{resize_mode:"original", sharpening:"off"}, output_path:output, path_grant:grant.grant
      }
    });
    assert.ok(response.ok(), await response.text());
    const result = await response.json();
    mark("published");
    console.log(JSON.stringify(result));
    assert.ok(result.accepted && fs.statSync(output).size > 0);
    if (neo) {
      assert.equal(result.renderer, "gpu+cpu", JSON.stringify(result));
      assert.equal(result.fallback_reason, null);
      if (exposure === .25) assert.equal(createHash("sha256").update(fs.readFileSync(output)).digest("hex"),
        references[name][1]);
    } else {
      assert.equal(result.renderer, "cpu");
      assert.ok([
        "GPU delivery working set does not fit the existing app memory ceiling; using bounded CPU strips.",
        "This Clean Grain recipe uses CPU delivery.",
      ].includes(result.fallback_reason), result.fallback_reason);
    }
    const inspect = jxl
      ? "import sys; sys.path.insert(0,'backend'); from hdr_finisher.jpegxl import inspect_jpegxl; from pathlib import Path; " +
        "d=inspect_jpegxl(Path(sys.argv[1])); assert d['bits_per_sample']==16 and d['app_metadata']['transfer_function']=='PQ'; print(d['width'],d['height'])"
      : "from PIL import Image; import sys; print(*Image.open(sys.argv[1]).size)";
    const size = execFileSync(pythonExecutable(), ["-c", inspect, output]);
    assert.equal(String(size).trim(), width + " " + height);
  } finally {
    fs.rmSync(output, { force:true });
  }
  // Each edit schedules SDR and HDR after the new thumbnail is visible.
  // The queues can still be empty in that first frame. Count only captures
  // for the photo returning from Grade, even in a multi-photo folder.
  const previousCaptures = await page.evaluate(() =>
    document.querySelector("#library-frame").contentWindow.journeyCaptures.length);
  await page.evaluate(() => activateWorkflowTab("import"));
  await pictured(before);
  mark("returned");
  const idle = ({previous, file}) => {
    const lib = document.querySelector("#library-frame").contentWindow;
    const {pending} = lib.HDRLibraryScreenPreviews.snapshot();
    const current = lib.journeyCaptures.slice(previous).filter(item => item.path === file).map(item => item.capture);
    return !pending && ["sdr", "hdr"].every(lane =>
      current.some(capture => capture.lane === lane && capture.stage === "accepted")) &&
      !lib.HDRLibraryGrants.snapshot().jobs.length &&
      Object.values(lib.HDRLibraryScenes.snapshot()).every(queue => !queue.jobs.length && !queue.failures.length);
  };
  const check = {previous:previousCaptures, file:file.replaceAll("\\", "/")};
  await page.waitForFunction(idle, check);
  await page.waitForTimeout(5000);
  assert.ok(await page.evaluate(idle, check), "Work restarted after returning to Library");
  assert.ok(fs.readFileSync(file + ".hdrf").equals(bytes));
  const events = await page.evaluate(() => document.querySelector("#library-frame").contentWindow.journeyErrors);
  assert.deepEqual(events, []);
  console.log(JSON.stringify(monitor.check()));
  mark("settled");
}

(async () => {
  fs.mkdirSync(out, { recursive:true });
  console.log("Evidence", out);
  const browser = await chromium.launch();
  let monitor;
  try {
    const files = inputs();
    const page = await browser.newPage(), errors = [];
    page.setDefaultTimeout(90000);
    page.on("pageerror", error => errors.push(error.message));
    monitor = observe();
    await page.goto(process.env.HDR_FINISHER_URL, {waitUntil:"networkidle"});
    await page.waitForFunction(() => document.querySelector("#library-frame")?.contentWindow?.HDRLibrary);
    await page.locator(".top-actions #grade-autosave[aria-pressed=true]").click();
    await page.evaluate(folder => {
      activateWorkflowTab("import");
      const lib = document.querySelector("#library-frame").contentWindow;
      lib.journeyErrors = [];
      lib.journeyCaptures = [];
      const record = lib.HDRLibraryStopwatch;
      lib.HDRLibraryStopwatch = (stage, fields) => {
        if (["picture_source_gpu_fallback", "picture_work_failed"].includes(stage))
          lib.journeyErrors.push({stage, fields});
        if (stage === "picture_stored_screen_preview_capture")
          lib.journeyCaptures.push({path:fields.path, capture:lib.HDRLibraryScreenPreviews.snapshot().captures.at(-1)});
        record(stage, fields);
      };
      void lib.HDRLibrary.browse(folder);
    }, path.dirname(files[0]).replaceAll("\\", "/"));
    const saved = new Map();
    for (const exposure of single ? [.25] : [.25, .5]) {
      for (const file of files) {
        await cycle(page, file, exposure, monitor);
        saved.set(file, fs.readFileSync(file + ".hdrf"));
        for (const [source, bytes] of saved) assert.ok(fs.readFileSync(source + ".hdrf").equals(bytes), source);
        assert.deepEqual(errors, []);
      }
    }
  } finally {
    try {
      if (monitor) await monitor.close();
      const backend = path.join(harness.userDataDirectory, "logs/backend.log");
      if (fs.existsSync(backend)) fs.copyFileSync(backend, path.join(out, "backend.log"));
    } finally {
      try { await browser.close(); } finally { reusePhoto.cleanup(); }
    }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
