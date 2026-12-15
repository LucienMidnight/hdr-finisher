// Run with node tests/run-in-electron.js tests/grain-large-photo-parity.js.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
const { pythonExecutable } = require("../tools/lib/platform.cjs");

const ROOT = path.resolve(__dirname, "..");
const reusePhoto = require("./helpers/reuse-test-photo.cjs");
const canon = process.argv.includes("--canon");
const PHOTO = canon ? path.join(ROOT, "output/test-photos/library-mixed-v1-run/IMG_7723.CR3") :
  reusePhoto("DSC00636.ARW", path.join(ROOT, "output/grain-large-photo-parity/DSC00636.ARW"));
const methods = ["clean_grain_off", "clean_grain"];
const lanes = ["hdr", "sdr"];
const views = ["Fit", "110%"];
const cases = methods.flatMap(method => lanes.flatMap(lane => views.map(view => `${method}-${lane}-${view}`)));

async function openPhoto(page) {
  await page.addInitScript(() => {
    const match = window.matchMedia.bind(window);
    window.matchMedia = query => query === "(dynamic-range: high)" ? { matches: true } : match(query);
    window.largeGrainMemory = { peak: 0, count: 0 };
    addEventListener("message", event => {
      const bytes = event.data?.value?.totalBytes;
      if (event.origin !== location.origin || event.data?.type !== "hdr-memory-pressure" || !Number.isFinite(bytes)) return;
      largeGrainMemory.peak = Math.max(largeGrainMemory.peak, bytes);
      largeGrainMemory.count++;
    });
  });
  await page.goto(process.env.HDR_FINISHER_URL);
  await page.waitForFunction(() => state.gpuPreview?.available, null, { timeout: 25000 });
  await page.evaluate(async file => {
    state.gpuMemoryBudget = 2;
    state.gpuPreview.setMemoryBudget(2);
    // Use the reusable source without reading or modifying its saved grade.
    const saving = window.HDRGradeSaving;
    const { prepare, open } = saving;
    saving.prepare = async () => null;
    saving.open = async session => session;
    try {
      const selection = await desktop.grantSourcePath(file);
      await openStagedDesktopSource({ ...selection, rawImportSettings: {
        lens: { mode: "off" }, pixel_cleanup: { even_out_specks: true, speck_threshold: 2.5 },
      } });
    } finally {
      Object.assign(saving, { prepare, open });
    }
  }, PHOTO);
  await page.waitForFunction(() => viewerState().status === "ready", null, { timeout: 35000 });
  const source = await page.evaluate(() => ({ width: state.session.source.width, height: state.session.source.height }));
  assert.deepEqual(source, canon ? { width: 6024, height: 4020 } : { width: 8660, height: 5784 });
}

async function installCapture(page) {
  await page.evaluate(() => {
    const renderer = state.gpuPreview;
    const render = renderer.renderTo;
    const active = { generation: 0, frame: null };
    window.largeGrainCapture = active;
    // The tiled renderer submits its final canvas copy before awaiting validation.
    // Pair the publish hook with this render's own callback, including retries.
    const encode = renderer.encodeTiledGeneration;
    const beforeSubmit = renderer.beforeLibrarySubmit;
    let stage;
    renderer.beforeLibrarySubmit = function (name) {
      beforeSubmit?.call(this, name);
      stage = name;
    };
    const captures = new WeakMap();
    renderer.encodeTiledGeneration = function (...args) {
      const options = args[6];
      const capture = captures.get(options?.onFrameSubmitted);
      if (capture && (!capture.hook || options.beforeLibrarySubmit !== capture.hook)) {
        capture.tiled = true;
        args[6] = { ...options, beforeLibrarySubmit() {
          options.beforeLibrarySubmit?.();
          if (stage === "tiled-publish") capture(args[1].getCurrentTexture());
        } };
        capture.hook = args[6].beforeLibrarySubmit;
      }
      return encode.apply(this, args);
    };
    // Diagnostic only. Read one matching texel from each texture to tell
    // a cleared swap image from missing pixels in the submitted picture.
    async function probe(device, texture, late) {
      const buffer = device.createBuffer({ size: 512, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      try {
        const encoder = device.createCommandEncoder();
        const origin = [Math.floor(texture.width / 2), Math.floor(texture.height / 2)];
        [texture, late].forEach((source, i) => encoder.copyTextureToBuffer(
          { texture: source, origin }, { buffer, offset: i * 256 }, [1, 1]));
        device.queue.submit([encoder.finish()]);
        await buffer.mapAsync(GPUMapMode.READ);
        const View = texture.format === "rgba16float" ? Uint16Array : Uint8Array;
        return [0, 256].map(offset => new View(buffer.getMappedRange(offset, 8))[3]);
      } finally { buffer.destroy(); }
    }
    renderer.renderTo = async function (canvas, session, lane, adjustments, sampler, longEdge, locals, revision, overlay, white, size, options) {
      if (options?.applicationGeneration === undefined || options.denoiseGrainUnderlayer || options.measureOnly) {
        return render.apply(this, arguments);
      }
      let submitted, texture, copyError;
      const copy = source => {
        const { width, height, format } = source;
        texture = this.device.createTexture({ size: [width, height], format, usage: GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST });
        const encoder = this.device.createCommandEncoder();
        encoder.copyTextureToTexture({ texture: source }, { texture }, { width, height });
        this.device.queue.submit([encoder.finish()]);
      };
      const accepted = (region, hdr) => {
        options.onFrameSubmitted?.(region, hdr);
        if (lane !== state.currentView || !state.denoise.enabled
            || state.denoiseRuntime[lane].status !== "ready" || longEdge !== requiredProcessingLongEdge()) return;
        if (copyError) throw copyError;
        const late = canvas.getContext("webgpu").getCurrentTexture();
        // Direct draws call back synchronously. Never substitute a later
        // canvas for a missing tiled capture.
        if (!capture.tiled && !region) copy(late);
        if (!texture) throw Error("No submitted Grain texture for the accepted frame.");
        active.frame?.texture.destroy();
        active.frame = { lane, region, texture, applicationGeneration: options.applicationGeneration,
          tiled: Boolean(submitted), canvasChanged: Boolean(submitted && submitted !== late),
          alphaCodes: submitted && submitted !== late ? probe(this.device, texture, late).catch(String) : null };
        texture = null;
        active.generation++;
      };
      const capture = source => {
        if (submitted) throw Error("Multiple tiled publications for one Grain frame.");
        submitted = source;
        // Queue behind the immediate submit in this same browser task.
        queueMicrotask(() => {
          try { copy(source); } catch (error) { copyError = error; }
        });
      };
      captures.set(accepted, capture);
      try {
        return await render.call(this, canvas, session, lane, adjustments, sampler, longEdge, locals, revision, overlay, white, size,
          { ...options, onFrameSubmitted: accepted });
      } finally {
        texture?.destroy();
      }
    };
  });
}

async function selectGrain(page, lane, method, useGpu) {
  await page.evaluate(async lane => {
    if (state.currentView !== lane) await switchLane(lane);
    if (state.denoise.enabled) await setDenoiseEnabled(false);
    if (state.zoomMode !== "fit") document.querySelector("#zoom-fit").click();
  }, lane);
  // A rendition switch can carry the previous native canvas through Fit.
  // Let the neutral Fit transition finish before enabling the new route so
  // the first captured draw cannot belong to the old patched viewport.
  await page.waitForFunction(lane => state.currentView === lane && state.zoomMode === "fit"
    && !pendingCustomZoom() && previewIdleNow() && viewerState().status === "ready"
    && state.acceptedPresentation?.lane === lane && state.acceptedPresentation.exact,
  lane, { timeout: 40000 });
  return page.evaluate(async ({ lane, method, useGpu }) => {
    state.gpuPreview.enableGradeCleanGrainGpu = useGpu;
    const cleanColor = method !== "clean_grain_off";
    await commitDenoiseControl("method", cleanColor ? method : "clean_grain");
    await commitDenoiseControl("grain_evenness", 0.65);
    await commitDenoiseControl("clean_splotches", cleanColor);
    await commitDenoiseControl("clean_fringes", cleanColor);
    await commitDenoiseControl("splotch_size", "small");
    const generation = window.largeGrainCapture.generation;
    await setDenoiseEnabled(true);
    return generation;
  }, { lane, method, useGpu });
}

async function waitForFrame(page, lane, method, view, previous) {
  try {
    await page.waitForFunction(({ lane, method, view, previous }) => {
    const runtime = state.denoiseRuntime[lane];
    if (runtime.status === "error") throw Error(runtime.error);
    const capture = window.largeGrainCapture;
    const frame = capture.frame;
    const controls = state.gpuPreview.denoiseSourceSelector?.controls;
    const matchingMethod = method === "clean_grain_off"
      ? controls?.method === "clean_grain" && controls.cleanSplotches === false && controls.cleanFringes === false
      : controls?.method === method && controls.cleanSplotches !== false && controls.cleanFringes !== false;
    return state.currentView === lane && state.acceptedPresentation?.exact && previewIdleNow()
      && state.acceptedPresentation.processedLongEdge === requiredProcessingLongEdge()
      && capture.generation > previous && frame?.lane === lane
      && frame.applicationGeneration === state.acceptedPresentation.generation
      && Boolean(frame.region) === (view === "110%")
      && runtime.status === "ready" && matchingMethod;
    }, { lane, method, view, previous }, { timeout: 40000 });
  } catch (error) {
    const stateAtTimeout = await page.evaluate(() => ({
      lane: state.currentView, zoom: state.zoomMode, percent: state.zoomPercent, idle: previewIdleNow(),
      heldZoom: !!pendingCustomZoom(), status: viewerState().status,
      accepted: state.acceptedPresentation, neededEdge: requiredProcessingLongEdge(),
      denoiseStatus: state.denoiseRuntime[state.currentView].status,
      captured: window.largeGrainCapture.generation, captureLane: window.largeGrainCapture.frame?.lane,
      captureRegion: window.largeGrainCapture.frame?.region,
      captureAppGeneration: window.largeGrainCapture.frame?.applicationGeneration,
    })).catch(() => null);
    throw new Error(`${lane} ${method} ${view} after frame ${previous}: ${JSON.stringify(stateAtTimeout)}`, { cause: error });
  }
}

async function saveSamples(page, scratch, stem, lane, useGpu) {
  const sample = await page.evaluate(async () => {
    const { frame } = window.largeGrainCapture;
    const { texture, region } = frame;
    const { format } = texture;
    // Grade guarantees coverage of the visible rectangle on the accepted
    // native frame. Its extra padding can vary with CPU preparation and pan
    // history. Measure the visible picture, using native coordinates.
    const visible = region ? visibleOutputRect(region.frameWidth, region.frameHeight, { includeWhole: true }) : null;
    if (region && (!visible || !window.HDRViewportRequest.covers(region, visible))) {
      throw Error("The finished native capture does not cover the visible viewport.");
    }
    const width = visible?.width ?? texture.width;
    const height = visible?.height ?? texture.height;
    const surface = region?.surfaceRegion || region;
    const offsetX = visible ? visible.x - surface.x : 0;
    const offsetY = visible ? visible.y - surface.y : 0;
    if (offsetX < 0 || offsetY < 0 || offsetX + width > texture.width || offsetY + height > texture.height) {
      throw Error("Visible samples extend outside the submitted texture.");
    }
    const sampledRegion = visible ? { ...visible, frameWidth: region.frameWidth, frameHeight: region.frameHeight } : null;
    // Full-width strips span the horizontal chunk joins at Fit. Widely
    // spaced rows sample different detail and tones at each zoom.
    const rows = 24;
    const tops = [.15, .50, .85].map(fraction => Math.floor((height - rows) * fraction));
    const rowBytes = width * (format === "rgba16float" ? 8 : 4);
    const pitch = Math.ceil(rowBytes / 256) * 256;
    const device = state.gpuPreview.device;
    const buffer = device.createBuffer({ size: pitch * rows * tops.length, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    try {
      const encoder = device.createCommandEncoder();
      tops.forEach((top, index) => encoder.copyTextureToBuffer(
        { texture, origin: { x: offsetX, y: offsetY + top } },
        { buffer, offset: index * pitch * rows, bytesPerRow: pitch, rowsPerImage: rows }, { width, height: rows }));
      device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      const padded = new Uint8Array(buffer.getMappedRange());
      const tight = new Uint8Array(rowBytes * rows * tops.length);
      for (let row = 0; row < rows * tops.length; row++) {
        tight.set(padded.subarray(row * pitch, row * pitch + rowBytes), row * rowBytes);
      }
      const grain = state.gpuPreview.denoiseSourceSelector.cache.grain;
      return { data: tight.toBase64(), meta: { width, height: rows * tops.length, format, region: sampledRegion, tops },
        tiled: frame.tiled, canvasChanged: frame.canvasChanged, alphaCodes: await frame.alphaCodes,
        gpu: Boolean(grain?.gpu), cpu: Boolean(grain?.token), configuredBytes: state.gpuPreview.configuredGpuBudgetBytes() };
    } finally {
      buffer.destroy();
    }
  });
  assert.equal(sample.configuredBytes, 2 * 1024 ** 3, "Wrong graphics setting");
  assert.equal(sample.meta.format === "rgba16float", lane === "hdr", "Wrong finished presentation format");
  assert.equal(sample.gpu, useGpu, `${stem}: wrong Grain route`);
  assert.equal(sample.cpu, !useGpu, `${stem}: missing CPU prepared Grain token`);
  fs.writeFileSync(path.join(scratch, `${stem}.json`), JSON.stringify(sample.meta));
  fs.writeFileSync(path.join(scratch, `${stem}.rgba`), Buffer.from(sample.data, "base64"));
  console.log(JSON.stringify({ case: stem, route: useGpu ? "gpu" : "cpu", tiled: sample.tiled, canvas_changed: sample.canvasChanged,
    submitted_and_late_alpha_codes: sample.alphaCodes, sampled_pixels: sample.meta.width * sample.meta.height }));
  if (sample.canvasChanged) assert.ok(Array.isArray(sample.alphaCodes), String(sample.alphaCodes));
}

function compare(scratch) {
  execFileSync(pythonExecutable(), ["-c", `
import json
from pathlib import Path
import sys
import numpy as np
sys.path.insert(0, sys.argv[1])
from denoise_grade_comparison import capture, compare

def sampled_rows(meta):
    count = meta["height"] // len(meta["tops"])
    origin = meta["region"]["y"]
    return {origin + top + row: band * count + row
            for band, top in enumerate(meta["tops"]) for row in range(count)}


def shared_samples(first, cpu, second, gpu, case):
    assert first["format"] == second["format"], f"Capture format changed: {case}"
    a, b = first["region"], second["region"]
    if a is None or b is None:
        assert first == second, f"Fit capture geometry changed: {case}"
        return cpu, gpu
    assert all(a[key] == b[key] for key in ("frameWidth", "frameHeight")), case
    # Prepared CPU tiles and GPU tiles can cover different viewport padding.
    # Compare only sampled rows and columns with the same native coordinates.
    left = max(a["x"], b["x"])
    right = min(a["x"] + a["width"], b["x"] + b["width"])
    earlier, later = sampled_rows(first), sampled_rows(second)
    overlap = sorted(earlier.keys() & later.keys())
    assert len(overlap) >= 16 and right - left >= 512, f"Insufficient native sample overlap: {case}"
    return (cpu[[earlier[y] for y in overlap], left - a["x"]:right - a["x"]],
            gpu[[later[y] for y in overlap], left - b["x"]:right - b["x"]])


root = Path(sys.argv[2])
failures = []
for case in sys.argv[3:]:
    first, cpu = capture(root, case + "-cpu")
    second, gpu = capture(root, case + "-gpu")
    hdr = "-hdr-" in case
    cpu, gpu = shared_samples(first, cpu, second, gpu, case)
    assert np.isfinite(cpu).all() and np.isfinite(gpu).all(), f"Nonfinite finished pixels: {case}"
    alpha = 1 if hdr else 255
    assert np.all(cpu[..., 3] == alpha) and np.all(gpu[..., 3] == alpha), f"Missing finished pixels: {case}"
    result = compare(cpu, gpu, hdr, first["format"])
    passed = result["mean"] < 1 and result["p99"] < 3
    print(json.dumps({"case": case, "metric": "delta_e_itp" if hdr else "delta_e_2000", **result, "passed": passed}), flush=True)
    if not passed:
        failures.append(case)
assert not failures, "Finished Grain disagreement: " + ", ".join(failures)
`, path.join(__dirname, "helpers"), scratch, ...cases], { stdio: "inherit" });
}



(async () => {
  const start = Date.now();
  assert.ok(process.env.HDR_FINISHER_URL, "Run this driver through tests/run-in-electron.js");
  assert.ok(fs.existsSync(PHOTO), `Missing the reusable RAW at ${PHOTO}`);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "hdr-finisher-large-grain-"));
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage();
    await openPhoto(page);
    if (canon) {
      assert.ok(await page.evaluate(async () => {
        await state.gpuPreview.refreshGrainMemorySample();
        return state.gpuPreview.grainMemorySample?.compactGrainFit;
      }), "Use --canon on the 8 GB MacBook Neo");
    }
    await installCapture(page);
    for (const method of methods) {
      for (const useGpu of [true, false]) {
        for (const lane of lanes) {
          let marker = await selectGrain(page, lane, method, useGpu);
          for (const view of views) {
            if (view === "110%") {
              marker = await page.evaluate(() => {
                const generation = window.largeGrainCapture.generation;
                els.zoomReadout.value = "110%";
                commitZoomReadout();
                return generation;
              });
            }
            await waitForFrame(page, lane, method, view, marker);
            await saveSamples(page, scratch, `${method}-${lane}-${view}-${useGpu ? "gpu" : "cpu"}`, lane, useGpu);
          }
        }
      }
    }
    compare(scratch);
    const memory = await page.evaluate(() => largeGrainMemory);
    console.log(JSON.stringify({ appMemory: memory }));
    if (process.platform === "darwin" && process.arch === "arm64") {
      assert.ok(memory.count > 0, "No app footprint samples");
      assert.ok(memory.peak <= 4e9, `Mac app footprint exceeds 4 GB: ${memory.peak} bytes`);
    }
  } finally {
    try {
      await browser?.close();
    } finally {
      fs.rmSync(scratch, { recursive: true, force: true });
      console.log(JSON.stringify({ duration_ms: Date.now() - start }));
    }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
