// Adaptive denoise: the WebGPU preview against the Python the export runs.
//
//   node tests/run-in-electron.js tests/denoise-adaptive-parity.js
//
// The page denoises its source proxy on the GPU; this test then fetches that
// same proxy (rgba16f, the format the GPU loaded) and the noise model the
// backend measured for it, runs backend/hdr_finisher/denoise_adaptive.py on
// exactly those pixels in a Python subprocess, and compares pixel by pixel.
// The GPU stores its result in half floats, so agreement is to half-float
// precision, not bitwise. A mismatch in edge handling, band order, the control
// mapping or the tile margin would show as errors far larger than that.
// Experimental methods use the native source before the Fit resize. Compare
// that result with both native Python and the editor's own 100% resolution.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");
const { ensureLargeNoisySource } = require("./large-noisy-tiff.js");

const WIDTH = 1500;
const HEIGHT = 1000;
const ROOT = path.resolve(__dirname, "..");
const PYTHON = process.platform === "win32"
  ? require('../tools/lib/platform.cjs').pythonExecutable()
  : path.join(ROOT, ".venv", "bin", "python");

function argument(name, fallback = null) {
  const index = process.argv.indexOf(name);
  return index >= 0 && index + 1 < process.argv.length ? process.argv[index + 1] : fallback;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function halfToFloat(bits) {
  const sign = bits & 0x8000 ? -1 : 1;
  const exponent = (bits >> 10) & 0x1f;
  const fraction = bits & 0x03ff;
  if (exponent === 0) return sign * 2 ** -14 * (fraction / 1024);
  if (exponent === 31) return fraction ? NaN : sign * Infinity;
  return sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
}

async function checkPreparedRounding(page) {
  await page.evaluate(async () => {
    const renderer = state.gpuPreview;
    const { device } = renderer;
    // Zero chroma isolates the final Evenness write. Include both tie
    // directions, negative values and wider steps in the highlights.
    const step = 2 ** -10;
    const samples = [
      [1, -1, 1 + step, step / 2],
      [-1, 1, -1 - step, -step / 2],
      [1, -1, 1 - step / 2, step * 0.75],
      [32, -32, 64, step * 24],
    ];
    const width = samples.length;
    const fields = new Float16Array(samples.flatMap(row => [...row, 0, 0, 0, 0]));
    const words = new Uint32Array(fields.buffer);
    for (let x = 0; x < width; x++) words[x * 4 + 3] = 2; // CPU-prepared record
    const expected = new Float16Array(samples.flatMap(([r, g, b, offset]) =>
      [r + offset, g + offset, b + offset, 1]));
    const texture = device.createTexture({ size: [width, 1], format: "rgba32uint",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    const output = renderer.createDenoiseTexture(width, 1, "cpu-prepared-rounding");
    const readback = device.createBuffer({ size: 256, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    let uniforms;
    try {
      device.queue.writeTexture({ texture }, words, { bytesPerRow: width * 16 }, [width, 1]);
      const encoder = device.createCommandEncoder();
      const origin = { x: 510, y: 0 };
      const items = [0, 2].map(x => ({ prepared: { texture }, sourceOffset: { x, y: 0 },
        target: { x: origin.x + x, y: 0, width: 2, height: 1 } }));
      uniforms = renderer.encodePreparedDenoiseBatch(encoder, items, output, origin,
        { method: "clean_grain", grainEvenness: 1, colorSplotches: 1 }).paramBuffer;
      encoder.copyTextureToBuffer({ texture: output.texture }, { buffer: readback, bytesPerRow: 256 }, [width, 1]);
      device.queue.submit([encoder.finish()]);
      await readback.mapAsync(GPUMapMode.READ);
      const actual = new Float16Array(readback.getMappedRange(), 0, expected.length);
      for (let i = 0; i < expected.length; i++) {
        if (actual[i] !== expected[i]) throw Error(`CPU-prepared channel ${i} gave ${actual[i]}, expected ${expected[i]}`);
      }
    } finally {
      readback.destroy();
      uniforms?.destroy();
      output.texture.destroy();
      texture.destroy();
    }
  });
  console.log("CPU-prepared Clean Grain rounding across adjacent tiles matched nearest half exactly.");
}

async function checkSplitGrainSeams(page) {
  const result = await page.evaluate(async () => {
    const renderer = state.gpuPreview;
    await renderer.ensureCleanGrainMottlePipelines(3);
    const { device } = renderer;
    // Both physical edges end in partial quarter cells. There are exact
    // native, wide and non-aligned strip boundaries in the interior.
    const width = 1147, height = 803;
    const pitch = Math.ceil(width / 16) * 16;
    const image = new Float32Array(pitch * height * 4);
    let seed = 157;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const at = (y * pitch + x) * 4;
      for (let c = 0; c < 3; c++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        image[at + c] = (x < 519 ? .003 : .033) + .03 * (seed / 2 ** 32 - .5)
          + ((x + y) % 157 === 0 ? .08 * c : 0);
      }
      image[at + 3] = 1;
    }
    const texture = device.createTexture({ size: [width, height], format: "rgba32float",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC });
    const source = { texture, width, height };
    const model = { a: .00029, b: .000016, c: .001, band_sigmas: Array.from({ length: 3 }, () => [1, .6, .36, .21, .12]) };
    const controls = { method: "clean_grain", grainEvenness: .65, cleanFringes: true,
      cleanSplotches: true, protectColorEdges: true, splotchSize: "large", colorSplotches: .83,
      strongerMottleRemoval: false,
      finestNoise: .55, fineNoise: .67, mediumNoise: .35, coarseNoise: .5 };
    const weights = [.7, .8, .5, .62];
    const grain = { split: true, fit: [[.87, .13], [.93, .07]] };
    const wideTile = { width: 1024, height: 768 };
    const full = { x: 0, y: 0, width, height };
    const cut = 613;
    const strips = [{ ...full, height: cut }, { ...full, y: cut, height: height - cut }];
    device.queue.writeTexture({ texture }, image, { bytesPerRow: pitch * 16, rowsPerImage: height }, [width, height]);
    const pipelines = renderer.adaptiveDenoisePipelines;
    const fused = pipelines.split;
    const separate = { ...fused, boxXY: null, bandXY: null, colourBoxes: null };
    async function capture(tile, regions, stages = fused) {
      pipelines.split = stages;
      const scratch = renderer.createSplitCleanGrainScratch(340, tile);
      const selector = { cache: { model, grain, adaptiveScratch: scratch } };
      const filtered = device.createTexture({ size: [width, height], format: "rgba32uint",
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC });
      const buffer = device.createBuffer({ size: pitch * height * 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
      const uniforms = [];
      try {
        device.pushErrorScope("validation");
        let validation;
        let tiles = 0, dispatches = 0;
        try {
          const encoder = device.createCommandEncoder();
          for (const region of regions) {
            const encoded = renderer.encodeAdaptiveDenoise(encoder, selector, weights, controls, region,
              { texture: filtered, cleanGrainDelta: true }, { x: 0, y: 0 }, source);
            uniforms.push(encoded.paramBuffer);
            tiles += encoded.tiles;
            dispatches += encoded.dispatches;
          }
          encoder.copyTextureToBuffer({ texture: filtered }, { buffer, bytesPerRow: pitch * 16 }, [width, height]);
          device.queue.submit([encoder.finish()]);
        } finally {
          validation = device.popErrorScope();
        }
        const fault = await validation;
        if (fault) throw Error(fault.message);
        await buffer.mapAsync(GPUMapMode.READ);
        return { tiles, dispatches, fields: new Uint32Array(buffer.getMappedRange()).slice() };
      } finally {
        pipelines.split = fused;
        buffer.destroy();
        filtered.destroy();
        uniforms.forEach(buffer => buffer.destroy());
        Object.values(scratch.textures).forEach(texture => texture.destroy());
      }
    }
    async function checkResumedFit() {
      const proxy = { sessionId: renderer.sessionId, lane: "hdr", width: 287, height: 201, longEdge: 287 };
      Object.assign(controls, { amount: weights[0], luminance: weights[1], colorNoise: weights[2], detailRecovery: weights[3] });
      const selector = { selected: "resolved", controls, cache: { model, grain: { ...grain, width, height, nativeEdge: width } } };
      const oldSelector = renderer.denoiseSourceSelector;
      const loadProxyRegion = renderer.loadProxyRegion;
      const strips = [];
      let interrupt = false, requests = 0;
      const checkpointKey = "test-wide-fit-checkpoint";
      const exactKey = "test-wide-fit-exact";
      const reduce = () => renderer.resizeNativeDenoiseGrain(proxy, 0, selector, () => true, exactKey, undefined, undefined,
        // Exercise the wide workspace explicitly. This synthetic selector
        // has no resident Grade tile set for the compact path.
        { checkpointKey, canCheckpoint: () => true, measurementOnly: true });
      renderer.denoiseSourceSelector = selector;
      renderer.loadProxyRegion = async (_session, _lane, _edge, _geometry, _revision, _identity, _key, region) => {
        if (interrupt && ++requests === 2) throw new DOMException("Pause between Fit strips", "AbortError");
        const strip = device.createTexture({ size: [region.width, region.height], format: "rgba32float",
          usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING });
        strips.push(strip);
        const encoder = device.createCommandEncoder();
        encoder.copyTextureToTexture({ texture, origin: region }, { texture: strip }, [region.width, region.height]);
        device.queue.submit([encoder.finish()]);
        return { texture: strip, width, height, region };
      };
      async function readFit(entry) {
        const rowBytes = Math.ceil(proxy.width * 8 / 256) * 256;
        const readback = device.createBuffer({ size: rowBytes * proxy.height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        let blended;
        try {
          device.pushErrorScope("validation");
          let error;
          try {
            blended = renderer.blendReducedCleanGrain(entry, controls);
            const encoder = device.createCommandEncoder();
            encoder.copyTextureToBuffer({ texture: blended.texture }, { buffer: readback, bytesPerRow: rowBytes }, [proxy.width, proxy.height]);
            device.queue.submit([encoder.finish()]);
          } finally {
            error = await device.popErrorScope();
          }
          if (error) throw Error(error.message);
          await readback.mapAsync(GPUMapMode.READ);
          const pixels = new Uint16Array(readback.getMappedRange()).slice();
          for (let y = 0; y < proxy.height; y++) for (let x = 0; x < proxy.width; x++) {
            if (pixels[y * rowBytes / 2 + x * 4 + 3] !== 0x3c00) throw Error("Missing pixel in the finished Fit picture");
          }
          return pixels;
        } finally {
          readback.destroy();
          blended?.texture.destroy();
        }
      }
      try {
        const baseline = await readFit(await reduce());
        renderer.releaseDenoiseGrainReduced(exactKey);
        interrupt = true;
        try {
          await reduce();
          throw Error("Fit reduction did not pause");
        } catch (error) {
          if (error.name !== "AbortError") throw error;
        }
        interrupt = false;
        const checkpoint = renderer.denoiseGrainReduced.get(checkpointKey);
        if (!checkpoint?.wideTile || checkpoint.nextChunk !== 1) throw Error("Missing wide Fit checkpoint");
        const resumed = await reduce();
        if (resumed.texture !== checkpoint.texture) throw Error("Fit did not reuse the checkpoint picture");
        const resumedPixels = await readFit(resumed);
        return baseline.every((sample, index) => sample === resumedPixels[index]);
      } finally {
        renderer.loadProxyRegion = loadProxyRegion;
        renderer.denoiseSourceSelector = oldSelector;
        renderer.releaseDenoiseGrainReduced(exactKey);
        renderer.releaseDenoiseGrainReduced(checkpointKey);
        strips.forEach(strip => strip.destroy());
      }
    }
    const layerComparisons = [];
    // Use the production mix shared with direct delivery. Capture the actual
    // brightness on both sides in f32 before the preview texture rounds RGB.
    const crop = { x: 491, y: 479, width: 113, height: 89 };
    const probe = await device.createComputePipelineAsync({
      layout: "auto", compute: { entryPoint: "brightnessProbe",
        module: device.createShaderModule({ code: window.HDRWebGPUShaders.GRAIN_DENOISE_SHADER_SOURCE + `
@compute @workgroup_size(8,8)
fn brightnessProbe(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(dstTex))) { return; }
  let p = vec2i(id.xy);
  let layers = unpackGrainLayers(textureLoad(preparedTex,p+vec2i(${crop.x},${crop.y}),0));
  let light = layers.source.rgb + dot(layers.bands,ap.model);
  let rgb = mixGrainLayers(layers).rgb;
  let negative = any((light >= vec3f(0.)) & (rgb < vec3f(0.)));
  textureStore(dstTex,p,vec4f(dot(light,ACES_LUMA),dot(rgb,ACES_LUMA),length(rgb-light),select(0.,1.,negative)));
}` }) },
    });
    async function checkPackedCrop(fields, settings = weights) {
      const preparedBands = window.HDRDenoiseQuality?.preparedGrain === true;
      if (!preparedBands) throw Error("Missing v1 prepared layers");
      const [amount, luminance, colorNoise, detailRecovery] = settings;
      const live = { ...controls, amount, luminance, colorNoise, detailRecovery };
      const packed = device.createTexture({ size: [width, height], format: "rgba32uint",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
      const result = renderer.createDenoiseTexture(width, height, "full-packed-blend-test");
      const direct = renderer.createDenoiseTexture(crop.width, crop.height, "cropped-packed-blend-test");
      const rowBytes = Math.ceil(crop.width * 8 / 256) * 256;
      const bytes = rowBytes * crop.height;
      const scratch = preparedBands && renderer.createSplitCleanGrainScratch(340, wideTile);
      const brightness = device.createTexture({ size: [crop.width, crop.height], format: "rgba32float",
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC });
      const readback = device.createBuffer({ size: bytes * 5, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
      const uniforms = [];
      try {
        device.queue.writeTexture({ texture: packed }, fields, { bytesPerRow: pitch * 16 }, [width, height]);
        const encode = () => {
          const encoder = device.createCommandEncoder();
          uniforms.push(renderer.encodePreparedDenoise(encoder, { texture: packed, preparedBands }, full, result,
            full, live).paramBuffer);
          const pass = encoder.beginComputePass();
          pass.setPipeline(probe);
          pass.setBindGroup(0, device.createBindGroup({ layout: probe.getBindGroupLayout(0), entries: [
            { binding: 4, resource: brightness.createView() },
            { binding: 6, resource: { buffer: uniforms[0], size: 112 } },
            { binding: 8, resource: packed.createView() },
          ] }));
          pass.dispatchWorkgroups(Math.ceil(crop.width / 8), Math.ceil(crop.height / 8));
          pass.end();
          encoder.copyTextureToBuffer({ texture: brightness },
            { buffer: readback, bytesPerRow: 2 * rowBytes, offset: bytes * 3 }, [crop.width, crop.height]);
          // Two partial writes cover the view. Neither shares the packed source
          // origin with the output, just like clipping native cache cores.
          const left = { ...crop, width: 512 - crop.x };
          const right = { ...crop, x: 512, width: crop.width - left.width };
          for (const rect of [left, right]) {
            uniforms.push(renderer.encodePreparedDenoise(encoder, { texture: packed, preparedBands }, rect, direct,
              crop, live, rect).paramBuffer);
          }
          for (const [texture, origin, offset] of [[result.texture, crop, 0], [direct.texture, full, bytes]]) {
            encoder.copyTextureToBuffer({ texture, origin }, { buffer: readback, bytesPerRow: rowBytes, offset }, [crop.width, crop.height]);
          }
          if (preparedBands) {
            // The same layers without cache compression, as used for delivery.
            const selector = { cache: { model, grain, adaptiveScratch: scratch } };
            uniforms.push(renderer.encodeAdaptiveDenoise(encoder, selector, settings, controls, crop,
              { texture: direct.texture }, crop, source).paramBuffer);
            encoder.copyTextureToBuffer({ texture: direct.texture },
              { buffer: readback, bytesPerRow: rowBytes, offset: 2 * bytes }, [crop.width, crop.height]);
          }
          device.queue.submit([encoder.finish()]);
        };
        device.pushErrorScope("validation");
        try { encode(); } finally {
          const error = await device.popErrorScope();
          if (error) throw Error(error.message);
        }
        await readback.mapAsync(GPUMapMode.READ);
        const pixels = new Uint16Array(readback.getMappedRange());
        if (preparedBands) {
          const values = new Float32Array(pixels.buffer, 3 * bytes);
          let changed = false;
          for (let y = 0; y < crop.height; y++) for (let x = 0; x < crop.width; x++) {
            const i = y * rowBytes / 2 + x * 4;
            const before = values[i], after = values[i+1];
            if (!(Math.abs(before - after) <= 1e-8 + 5e-7 * Math.abs(before)) || values[i+3] !== 0)
              throw Error("Colour changed brightness or channel floor " + JSON.stringify({ x, y, before, after }));
            changed ||= values[i+2] > 0;
          }
          if (!changed) throw Error("Colour check did not exercise the correction");
          const pair = new Uint8Array(bytes * 2);
          pair.set(new Uint8Array(pixels.buffer, 0, bytes));
          pair.set(new Uint8Array(pixels.buffer, 2 * bytes, bytes), bytes);
          layerComparisons.push({ amount, width: crop.width, height: crop.height, rowBytes, data: pair.toBase64() });
        }
        for (let y = 0; y < crop.height; y++) for (let x = 0; x < crop.width * 4; x++) {
          const i = y * rowBytes / 2 + x;
          if (pixels[i] !== pixels[bytes / 2 + i]) return false;
        }
        return true;
      } finally {
        if (scratch) Object.values(scratch.textures).forEach(texture => texture.destroy());
        readback.destroy();
        brightness.destroy();
        packed.destroy();
        result.texture.destroy();
        direct.texture.destroy();
        uniforms.forEach(buffer => buffer.destroy());
      }
    }
    try {
      const baseline = await capture(undefined, [full]);
      const packedCropExact = await checkPackedCrop(baseline.fields);
      if (window.HDRDenoiseQuality?.preparedGrain) {
        for (const live of [[.15, .45, .45, .85], [1, 1, 1, .1]]) {
          if (!await checkPackedCrop(baseline.fields, live)) throw Error("Layer weights changed a crop boundary");
        }
      }
      const wide = await capture(wideTile, [full]);
      const streamed = await capture(wideTile, strips);
      const reference = await capture(wideTile, strips, separate);
      const different = [0, 0, 0];
      for (let y = 0; y < height; y++) for (let x = 0; x < width * 4; x++) {
        const at = y * pitch * 4 + x;
        if (baseline.fields[at] !== wide.fields[at]) different[0]++;
        if (baseline.fields[at] !== streamed.fields[at]) different[1]++;
        if (reference.fields[at] !== streamed.fields[at]) different[2]++;
      }
      const coefficients = [];
      for (const [amount, luminance, colorNoise, detailRecovery, fineNoise, mediumNoise, grainEvenness] of [
        [.70, .80, .5, .62, .67, .35, .65],
        [.15, .80, .5, .62, .67, .35, .65],
        [1.00, .80, .5, .62, .67, .35, .65],
        [.70, .35, .5, .62, .67, .35, .65],
        [.70, .80, .9, .62, .67, .35, .20],
        [.70, .80, .5, .20, .19, .97, .65],
      ]) {
        const settings = { ...controls, amount, luminance, colorNoise, detailRecovery, fineNoise, mediumNoise, grainEvenness };
        const measure = unfused => renderer.measureDenoiseGrain(renderer.sessionId, "hdr", width, null, null, null,
          model, settings, null, () => true, { residentSource: source, unfused });
        const before = await measure(true);
        const after = await measure(false);
        if (!before.fit.every((band, i) => band.every((value, j) => Object.is(value, after.fit[i][j])))) {
          throw Error("Fused fit changed coefficients: " + JSON.stringify({ settings, before: before.fit, after: after.fit }));
        }
        coefficients.push(after.fit);
      }
      if (JSON.stringify(coefficients[0]) !== JSON.stringify(coefficients[4])) {
        throw Error("Chroma or nonzero Evenness changed exact fit coefficients");
      }
      const resumedFitExact = await checkResumedFit();
      controls.splotchSize = "small";
      const small = await capture(wideTile, strips);
      const smallReference = await capture(wideTile, strips, separate);
      for (let y = 0; y < height; y++) for (let x = 0; x < width * 4; x++) {
        const at = y * pitch * 4 + x;
        if (small.fields[at] !== smallReference.fields[at]) throw Error("Small Clean Grain changed packed bits");
      }
      const request = { sessionId: renderer.sessionId, lane: "hdr", sourceIdentity: "source", native: width,
        geometrySignature: "test-fit", repairGeneration: 0, refresh: 0, model, controls, current: () => true };
      request.fitKey = renderer.denoiseGrainFitKey(request);
      const cached = { fit: coefficients[0], width, height };
      renderer.rememberDenoiseGrainFit(request.fitKey, cached);
      let warmFitHitMs = 0;
      try {
        for (let i = 0; i < 12; i++) {
          const start = performance.now();
          if (await renderer.calibrateDenoiseGrain(request) !== cached) throw Error("Warm calibration did not reuse its exact fit");
          warmFitHitMs = Math.max(warmFitHitMs, performance.now() - start);
        }
      } finally {
        renderer.denoiseGrainFits.delete(request.fitKey);
      }
      return { layerComparisons, different, pixels: width * height, tiles: [baseline.tiles, wide.tiles, streamed.tiles], resumedFitExact, packedCropExact,
        coefficients, warmFitHitMs, workgroupStorageLimit: device.limits.maxComputeWorkgroupStorageSize,
        dispatches: {
          large: { fused: streamed.dispatches / streamed.tiles, separate: reference.dispatches / reference.tiles },
          small: { fused: small.dispatches / small.tiles, separate: smallReference.dispatches / smallReference.tiles },
        } };
    } finally {
      texture.destroy();
    }
  });
  const comparisons = result.layerComparisons;
  delete result.layerComparisons;
  assert(comparisons.length === 3, "Missing Clean Grain brightness comparisons");
  for (const { amount, width, height, rowBytes, data } of comparisons) {
    execFileSync(PYTHON, ["-c", `
import sys
import numpy as np
sys.path.insert(0, ${JSON.stringify(path.join(ROOT, "backend"))})
from hdr_finisher.delivery_colour import compare_finished_pixels
from hdr_finisher.preview import _hdr_to_sdr_display
images = np.frombuffer(sys.stdin.buffer.read(), "<f2").reshape(2, ${height}, ${rowBytes / 8}, 4)[:, :, :${width}, :3].astype(np.float32)
assert np.isfinite(images).all()
for lane, pair in (("hdr", images), ("sdr", [_hdr_to_sdr_display(rgb) for rgb in images])):
    difference = compare_finished_pixels(*pair, lane)
    print(f"Prepared cache at ${amount} vs direct {lane} {difference.metric}, mean {difference.mean:.4f}, p99.9 {difference.p999:.4f}")
    assert difference.passed
`], { input: Buffer.from(data, "base64"), stdio: ["pipe", "inherit", "inherit"] });
  }
  assert(result.tiles[1] < result.tiles[0] && result.tiles[2] >= result.tiles[1], JSON.stringify(result));
  assert(result.different.every(count => count === 0), "Wide Clean Grain tile or strip is not byte-identical: " + JSON.stringify(result));
  assert(result.resumedFitExact === true, "Resuming wide Fit changed the picture");
  assert(result.packedCropExact === true, "Clipping a packed color tile changed the blended pixels");
  if (result.workgroupStorageLimit >= 16384) {
    assert(Object.values(result.dispatches).every(({ fused, separate }) => fused < separate),
      "Workgroup fusion did not reduce dispatches");
  }
  console.log("Clean Grain packed tile/strip parity", JSON.stringify(result));
}

(async () => {
  const url = argument("--url", process.env.HDR_FINISHER_URL || "http://127.0.0.1:8765");
  const source = ensureLargeNoisySource(WIDTH, HEIGHT);
  const browser = await chromium.launch({
    headless: true,
    channel: argument("--channel", "msedge"),
    args: ["--enable-unsafe-webgpu", "--enable-features=Vulkan,UseSkiaRenderer"],
  });
  const page = await browser.newPage(process.env.HDR_FINISHER_ELECTRON_WINDOW_SIZE
    ? {} : { viewport: { width: 1280, height: 900 } });
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "hdr-finisher-adaptive-parity-"));

  try {
    await page.goto(url, { waitUntil: "networkidle" });
    await page.setInputFiles("#file-input", source);
    await page.waitForFunction(() => state.session?.session_id, null, { timeout: 300000 });
    await page.waitForFunction(() => state.gpuPreview?.available === true, null, { timeout: 120000 });
    await page.waitForFunction(() => viewerState().status === "ready", null, { timeout: 300000 });
    await page.waitForTimeout(900);
    await checkSplitGrainSeams(page);
    await checkPreparedRounding(page);

    await page.evaluate(() => {
      // Fine and Clean originally used CPU preparation in this check. Keep
      // that route so zero-evenness and CPU preparation reuse are exercised.
      state.gpuPreview.enableGradeCleanGrainGpu = false;
      const group = document.querySelector(".denoise-group .group-toggle");
      if (group.getAttribute("aria-expanded") !== "true") group.click();
    });
    assert(await page.evaluate(() => !document.getElementById("denoise-specks")
      && document.getElementById("denoise-splotch-size").value === "small"),
    "Clean Grain should start at Small with no Dark Specks control.");
    assert(await page.evaluate(() => !document.getElementById("denoise-legacy-method-row")),
      "The removed wavelet presets are still in the panel.");
    // With optional corrections disabled, Clean Grain still uses the same
    // native split wavelet as the full recipe.
    await page.evaluate(async () => {
      await commitDenoiseControl("stronger_mottle_removal", false);
      await commitDenoiseControl("grain_evenness", 0);
      await commitDenoiseControl("clean_splotches", false);
      await commitDenoiseControl("clean_fringes", false);
    });
    await page.evaluate(() => document.querySelector("#denoise-bypass").click());
    await page.waitForFunction(
      () => ["ready", "error"].includes(state.denoiseRuntime[state.currentView].status),
      null, { timeout: 300000 },
    );
    const status = await page.evaluate(() => state.denoiseRuntime[state.currentView]);
    assert(status.status === "ready", "Adaptive denoise did not become ready: " + JSON.stringify(status));
    await page.waitForFunction(() => viewerState().status === "ready", null, { timeout: 300000 });

    // Uneven size and detail settings, so the per-size mapping has to agree on
    // both sides rather than only at the neutral defaults.
    await page.evaluate(() => document.getElementById("denoise-advanced-toggle").click());
    for (const [id, value] of [["denoise-finest", 0.65], ["denoise-fine", 0.3], ["denoise-medium", 0.8], ["denoise-coarse", 0.95], ["denoise-amount", 0.6], ["denoise-detail", 0.7]]) {
      await page.evaluate(([target, next]) => {
        const input = document.getElementById(target);
        input.value = String(next);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }, [id, value]);
    }
    await page.waitForFunction(
      () => state.gpuPreview.denoiseSourceSelector?.controls?.coarseNoise === 0.95
        && state.gpuPreview.denoiseSourceSelector?.controls?.detailRecovery === 0.7,
      null, { timeout: 120000 },
    );
    await page.waitForFunction(() => viewerState().status === "ready", null, { timeout: 300000 });
    assert(await page.evaluate(() => !document.getElementById("denoise-size-controls").hidden
      && document.getElementById("denoise-coarse-value").textContent === "95%"),
    "The noise size controls are not showing their values under Adaptive.");

    const readResult = () => page.evaluate(async () => {
      await state.editCommandQueue;
      const renderer = state.gpuPreview;
      const selector = state.gpuPreview.denoiseSourceSelector;
      const { session_id: sessionId } = state.session;
      const { currentView: lane, editRevision } = state;
      const geometry = JSON.stringify(state.adjustments.shared?.geometry || {});
      const edge = refinementProxyLongEdge();
      const original = await renderer.loadProxy(sessionId, lane, edge, geometry, editRevision, "source");
      // The regular screen draw can supersede this diagnostic resolve while
      // the first Clean Grain region is still uploading. Let that draw
      // finish and read the same prepared controls after it settles.
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          if (await renderer.resolveDenoiseProxy(selector.controls, { source: original })) break;
        } catch (error) {
          if (error.name !== "AbortError" || attempt === 4 || renderer.denoiseSourceSelector !== selector) throw error;
        }
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      const region = await renderer.readDenoiseResolvedRegion(original.width, original.height, 0, 0);
      let gpu=null;
      if(region){
        // readDenoiseResolvedRegion returns plain numbers; pack them as float32 for transport.
        const floats=region.values instanceof Float32Array?region.values:Float32Array.from(region.values);
        const bytes=new Uint8Array(floats.buffer,floats.byteOffset,floats.byteLength);
        let binary='';for(let offset=0;offset<bytes.length;offset+=32768)binary+=String.fromCharCode(...bytes.subarray(offset,offset+32768));
        gpu=btoa(binary);
      }
      return {
        sessionId,
        lane,
        editRevision,
        geometry,
        width: original.width,
        height: original.height,
        algorithm: selector.cache.algorithmVersion,
        model: selector.cache.model,
        controls: selector.controls,
        preparation: selector.cache.grain?.token,
        gpu,
      };
    });
    const context = await readResult();
    assert(context.algorithm === "adaptive-atrous-v1", `The GPU ran ${context.algorithm}.`);
    assert(context.gpu, "The GPU result could not be read back.");
    const gpuBytes=Buffer.from(context.gpu,'base64');delete context.gpu;
    const gpuPixels=new Float32Array(gpuBytes.buffer,gpuBytes.byteOffset,gpuBytes.byteLength/4);
    assert(gpuPixels.length===context.width*context.height*4,"The GPU result has the wrong size.");

    // The exact proxy the GPU denoised, as the half floats it loaded.
    const proxyUrl=new URL(`/api/session/${context.sessionId}/proxy/${context.lane}?long_edge=${Math.max(context.width,context.height)}&format=rgba16f`
      +`&edit_revision=${context.editRevision}&geometry_signature=${encodeURIComponent(context.geometry)}`,url);
    const response=await page.request.get(proxyUrl.href);
    assert(response.ok(),`Proxy fetch failed: ${response.status()}`);
    const headers=response.headers();
    const proxy={width:Number(headers['x-image-width']),height:Number(headers['x-image-height']),
      bytesPerRow:Number(headers['x-bytes-per-row']),format:headers['x-pixel-format']};
    const raw=await response.body();
    assert(proxy.width === context.width && proxy.height === context.height,
      `The fetched proxy is ${proxy.width}x${proxy.height}, the GPU denoised ${context.width}x${context.height}.`);
    assert(proxy.format === "rgba16float", `Expected a half-float proxy, got ${proxy.format}.`);

    const pixels = new Float32Array(context.width * context.height * 4);
    for (let y = 0; y < context.height; y += 1) {
      for (let x = 0; x < context.width * 4; x += 1) {
        pixels[y * context.width * 4 + x] = halfToFloat(raw.readUInt16LE(y * proxy.bytesPerRow + x * 2));
      }
    }
    const inputPath = path.join(scratch, "proxy.f32");
    const outputPath = path.join(scratch, "reference.f32");
    fs.writeFileSync(inputPath, Buffer.from(pixels.buffer));
    const nativePath = path.join(scratch, "native.f32");
    const nativeUrl = new URL(`/api/session/${context.sessionId}/proxy/${context.lane}?long_edge=${WIDTH}&format=rgba32f`
      + `&edit_revision=${context.editRevision}&geometry_signature=${encodeURIComponent(context.geometry)}`, url);
    const nativeResponse = await page.request.get(nativeUrl.href);
    assert(nativeResponse.ok(), `Native proxy fetch failed: ${nativeResponse.status()}`);
    const nativeRaw = await nativeResponse.body();
    const nativeRowBytes = Number(nativeResponse.headers()["x-bytes-per-row"]);
    assert(Number(nativeResponse.headers()["x-image-width"]) === WIDTH
      && Number(nativeResponse.headers()["x-image-height"]) === HEIGHT
      && nativeResponse.headers()["x-pixel-format"] === "rgba32float", "Expected the whole float32 native source.");
    fs.writeFileSync(nativePath, Buffer.concat(Array.from({ length: HEIGHT }, (_, row) => (
      nativeRaw.subarray(row * nativeRowBytes, row * nativeRowBytes + WIDTH * 16)
    ))));
    const nativePixels = new Float32Array(fs.readFileSync(nativePath).buffer.slice(0));
    function compare(method, context, gpuPixels, native = false) {
      fs.writeFileSync(path.join(scratch, "model.json"), JSON.stringify({ ...context.model, controls: context.controls }));
      execFileSync(PYTHON, ["-c", `
import json, sys
import numpy as np
sys.path.insert(0, ${JSON.stringify(path.join(ROOT, "backend"))})
from hdr_finisher import denoise_adaptive as da
from hdr_finisher.preview import downsample_image
spec = json.load(open(${JSON.stringify(path.join(scratch, "model.json"))}))
image = np.fromfile(${JSON.stringify(native ? nativePath : inputPath)}, dtype=np.float32).reshape(${native ? HEIGHT : context.height}, ${native ? WIDTH : context.width}, 4)
model = da.AdaptiveNoiseModel(a=spec["a"], b=spec["b"], c=spec["c"], band_sigmas=tuple(tuple(row) for row in spec["band_sigmas"]))
c = spec["controls"]
controls = da.AdaptiveControls(amount=c["amount"], luminance=c["luminance"], color_noise=c["colorNoise"], detail_recovery=c["detailRecovery"], finest_noise=c["finestNoise"], fine_noise=c["fineNoise"], medium_noise=c["mediumNoise"], coarse_noise=c["coarseNoise"],
  method=c["method"], grain_evenness=c.get("grainEvenness",1), clean_fringes=c.get("cleanFringes",True),
  clean_splotches=c.get("cleanSplotches",True), stronger_mottle_removal=c.get("strongerMottleRemoval",False),
  color_splotches=c.get("colorSplotches",1), splotch_size=c.get("splotchSize","small"))
result = da.resolve_adaptive(image, model, controls)
downsample_image(result, ${Math.max(context.width, context.height)}).astype(np.float32).tofile(${JSON.stringify(outputPath)})
  `], { stdio: "inherit" });
      const reference = new Float32Array(fs.readFileSync(outputPath).buffer.slice(0));

      // Compare RGB only; the GPU writes an opaque alpha.
      let worst = 0;
      let beyond = 0;
      let removedEnergy = 0;
      let count = 0;
      for (let index = 0; index < reference.length; index += 4) {
        for (let channel = 0; channel < 3; channel += 1) {
          const expected = reference[index + channel];
          const produced = gpuPixels[index + channel];
          const error = Math.abs(produced - expected);
          // Half precision rounds at about 1e-3 of the value.
          const allowance = 2e-3 * Math.abs(expected) + 1e-4;
          worst = Math.max(worst, error / allowance);
          if (error > allowance) beyond += 1;
          const removed = (native ? nativePixels : pixels)[index + channel] - expected;
          removedEnergy += removed * removed;
          count += 1;
        }
      }
      const fraction = beyond / count;
      console.log(`${method}: GPU vs Python on ${context.width}x${context.height}: worst ${worst.toFixed(2)}x the half-float allowance, `
        + `${(fraction * 100).toFixed(4)}% of samples beyond it (${beyond}/${count}); removed RMS ${Math.sqrt(removedEnergy / count).toExponential(3)}`);
      assert(Math.sqrt(removedEnergy / count) > 1e-5, "The reference removed nothing, so parity would prove nothing.");
      assert(fraction < 1e-4 && worst < 8,
        `The GPU adaptive denoise disagrees with the Python reference beyond half-float precision.`);
    }
    assert(context.preparation, "Wavelet-only Clean Grain should prepare the native split bands.");

    const waitReady = () => page.waitForFunction(() => {
      const runtime = state.denoiseRuntime[state.currentView];
      if (runtime.status === "error") throw Error(runtime.error);
      return runtime.status === "ready" && viewerState().status === "ready"
        && state.acceptedPresentation?.processedLongEdge === requiredProcessingLongEdge()
        && previewIdleNow();
    }, null, { timeout: 90000 });
    const change = (id, value, release = true) => page.evaluate(([id, value, release]) => {
      const control = document.getElementById(id);
      control.value = value;
      control.dispatchEvent(new Event(release ? "change" : "input", { bubbles: true }));
    }, [id, value, release]);
    const nextPixels = result => {
      assert(result.width === proxy.width && result.height === proxy.height, "Denoise changed the proxy resolution.");
      assert(result.gpu, "The prepared GPU result could not be read.");
      const bytes = Buffer.from(result.gpu, "base64");
      return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
    };

    async function compareZoom(method, fit, fitPixels) {
      await page.evaluate(() => document.getElementById("zoom-actual").click());
      await waitReady();
      const actual = await readResult();
      assert(actual.width === WIDTH && actual.height === HEIGHT && actual.gpu, "Expected native Grain pixels.");
      assert(fit.preparation && fit.preparation === actual.preparation,
        `${method} replaced the native preparation on zoom.`);
      const actualBytes = Buffer.from(actual.gpu, "base64");
      compare(`${method} at 100%`, actual,
        new Float32Array(actualBytes.buffer, actualBytes.byteOffset, actualBytes.byteLength / 4), true);
      const fitPath = path.join(scratch, "fit.f32");
      const actualPath = path.join(scratch, "actual.f32");
      fs.writeFileSync(fitPath, Buffer.from(fitPixels.buffer, fitPixels.byteOffset, fitPixels.byteLength));
      fs.writeFileSync(actualPath, actualBytes);
      execFileSync(PYTHON, ["-c", `
import sys
import numpy as np
sys.path.insert(0, ${JSON.stringify(path.join(ROOT, "backend"))})
from hdr_finisher.delivery_colour import compare_finished_pixels
from hdr_finisher.preview import _hdr_to_sdr_display, downsample_image
fit = np.fromfile(${JSON.stringify(fitPath)}, np.float32).reshape(${fit.height}, ${fit.width}, 4)[..., :3]
full = np.fromfile(${JSON.stringify(actualPath)}, np.float32).reshape(${HEIGHT}, ${WIDTH}, 4)[..., :3]
actual = downsample_image(full, ${Math.max(fit.width, fit.height)})
for lane, pair in (("sdr", [_hdr_to_sdr_display(rgb) for rgb in (fit, actual)]), ("hdr", (fit, actual))):
    difference = compare_finished_pixels(*pair, lane)
    print(f"${method}: Fit vs downscaled 100% {lane.upper()} {difference.metric}, "
          f"mean {difference.mean:.4f}, p99.9 {difference.p999:.4f}")
    assert difference.passed
`], { stdio: "inherit" });
      await page.evaluate(() => document.getElementById("zoom-fit").click());
      await waitReady();
      assert(fit.preparation === await page.evaluate(() => state.gpuPreview.denoiseSourceSelector.cache.grain.token),
        `${method} replaced the native preparation on return to Fit.`);
    }

    await compareZoom("Wavelet-only Clean Grain", context, gpuPixels);

    const fineStart = performance.now();
    await change("denoise-evenness", 1, false);
    await change("denoise-evenness", 1);
    await waitReady();
    const fine = await readResult();
    console.log("Clean Grain without colour cleaning preparation and readback ms", Math.round(performance.now() - fineStart));
    const finePixels = nextPixels(fine);
    await compareZoom("Clean Grain without colour cleaning", fine, finePixels);

    const cleanStart = performance.now();
    await page.evaluate(() => commitDenoiseControl("clean_splotches", true));
    await waitReady();
    const clean = await readResult();
    console.log("Clean Grain preview preparation and readback ms", Math.round(performance.now() - cleanStart));
    const cleanPixels = nextPixels(clean);
    await compareZoom("Clean Grain", clean, cleanPixels);
    const prepToken = await page.evaluate(() => state.gpuPreview.denoiseSourceSelector.cache.grain.token);
    const dragStart = performance.now();
    await change("denoise-splotches", 0, false);
    await page.waitForFunction(() => {
      const controls = state.gpuPreview.denoiseSourceSelector?.controls;
      return controls?.colorSplotches === 0 && previewIdleNow();
    }, null, { timeout: 30000 });
    const off = nextPixels(await readResult());
    console.log("Clean Grain blend preview and readback ms", Math.round(performance.now() - dragStart));
    assert(Buffer.from(off.buffer, off.byteOffset, off.byteLength).equals(
      Buffer.from(finePixels.buffer, finePixels.byteOffset, finePixels.byteLength)), "Color Splotches at zero differs from turning colour cleaning off.");
    assert(prepToken === await page.evaluate(() => state.gpuPreview.denoiseSourceSelector.cache.grain.token),
      "A live blend rebuilt the preparation.");
    await page.evaluate(() => document.querySelector("#denoise-show-noise").click());
    await page.waitForFunction(() => !document.querySelector("#noise-view-badge").classList.contains("hidden"));
    await page.evaluate(() => document.querySelector("#denoise-recalculate").click());
    await waitReady();
    assert(prepToken !== await page.evaluate(() => state.gpuPreview.denoiseSourceSelector.cache.grain.token),
      "Recalculate did not replace the grain preparation.");
    assert(pageErrors.length === 0, "Page errors: " + JSON.stringify(pageErrors));
    console.log("Adaptive denoise: the GPU preview matches the export's Python to half-float precision.");
  } finally {
    await browser.close();
    fs.rmSync(scratch, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
