const assert = require("node:assert/strict");
const test = require("node:test");
const { HslSelectionGpu } = require("../frontend/hsl-selection-gpu.js");
global.GPUBufferUsage = { STORAGE: 1 };
global.GPUTextureUsage = { TEXTURE_BINDING: 1, STORAGE_BINDING: 2, COPY_SRC: 4, COPY_DST: 8, RENDER_ATTACHMENT: 16 };

test("HSL parameter buffers survive encoding and are destroyed with retired submission resources", () => {
  const created = [];
  const engine = new HslSelectionGpu({ createBuffer({ size }) {
    const buffer = { destroyed: false, getMappedRange: () => new ArrayBuffer(size),
      unmap() {}, destroy() { this.destroyed = true; } };
    created.push(buffer);
    return buffer;
  } });
  const buffer = engine.paramBuffer(new Float32Array([1, 2, 3, 4]));
  assert.equal(buffer.destroyed, false, "unsubmitted bind groups still need this buffer");
  engine.dropRetired();
  assert.equal(buffer.destroyed, true);
  engine.paramBuffer(new Float32Array([5, 6, 7, 8]));
  engine.release();
  assert.ok(created.every(buffer => buffer.destroyed), "abandoned encoders must also release buffers");
});


test("a partially allocated HSL working set is released when allocation throws", () => {
  const created = [];
  const failure = new Error("texture allocation failed");
  const engine = new HslSelectionGpu({ createTexture() {
    if (created.length === 3) throw failure;
    const texture = { destroyed: false, destroy() { this.destroyed = true; } };
    created.push(texture);
    return texture;
  } });
  assert.throws(() => engine.ensure(64, 64, 1, 4), error => error === failure);
  assert.equal(created.length, 3);
  assert.ok(created.every(texture => texture.destroyed));
  assert.equal(engine.capacity, null);
  assert.equal(Object.keys(engine.textures).length, 0);
});

function rendererHarness() {
  const vm = require("node:vm");
  const { frontendSource } = require("./frontend-source.js");
  const context = vm.createContext({ window: {}, HDRHslSelectionGpu: HslSelectionGpu, GPUTextureUsage, performance,
    GPUBufferUsage: { STORAGE: 1, COPY_SRC: 2, COPY_DST: 4, MAP_READ: 8 }, GPUMapMode: { READ: 1 },
    HDRTone: require("../frontend/tone-engine.js") });
  for (const file of ["gpu-allocator.js", "mask-request-coordinator.js", "graph-scale.js", "mask-loader.js", "webgpu-shaders.js", "webgpu-preview.js"]) {
    vm.runInContext(frontendSource(file), context);
  }
  const renderer = new context.window.HDRWebGPUPreview(null);
  const fences = [];
  renderer.device = {
    queue: { onSubmittedWorkDone: () => new Promise((resolve, reject) => fences.push({ resolve, reject })) },
    createTexture() {
      return { destroyed: false, destroy() { this.destroyed = true; } };
    },
  };
  renderer.gpuAllocator = new context.window.HDRGpuAllocator({ budgetBytes: 1e9 });
  renderer.hslSelectionTemplate = new HslSelectionGpu(renderer.device);
  const settle = async (deviceLost = false) => {
    await Promise.resolve();
    fences.splice(0).forEach(({ resolve, reject }) => deviceLost ? reject(new Error("device lost")) : resolve());
    await Promise.resolve();
  };
  const lease = (canvas, route, width, height, keep = true) => {
    const owner = renderer.acquireHslSelection(canvas, route, HslSelectionGpu.capacity(width, height, 1, 4), keep);
    owner.engine.ensure(width, height, 1, 4);
    return owner;
  };
  return { renderer, lease, settle };
}

test("parked views and zoom levels do not accumulate HSL scratch, but equal-shape redraws reuse it", async () => {
  const { renderer, lease, settle } = rendererHarness();
  const fit = {}, sharp = {};
  const start = lease(fit, "direct", 100, 80);
  const fitBytes = start.engine.bytes();
  renderer.finishHslSelection(start);
  assert.equal(lease(fit, "direct", 100, 80), start);
  renderer.finishHslSelection(start);
  for (let round = 0; round < 2; round++) {
    for (const [canvas, route, width, height] of [
      [sharp, "tiled", 64, 128], [sharp, "tiled", 192, 48], [fit, "direct", 100, 80],
    ]) {
      renderer.useHslSelectionCanvas(canvas, route);
      const owner = lease(canvas, route, width, height);
      renderer.finishHslSelection(owner);
      await settle();
      assert.equal(renderer.hslSelectionResources.size, 1);
      assert.equal(renderer.gpuAllocator.usedBytes(), HslSelectionGpu.capacityBytes(HslSelectionGpu.capacity(width, height, 1, 4)));
    }
    assert.equal(renderer.gpuAllocator.usedBytes(), fitBytes);
  }
});

test("releasing a tiled canvas keeps unfinished encoding pinned and retires it through its queue fence", async () => {
  const { renderer, lease, settle } = rendererHarness();
  const canvas = {};
  const owner = lease(canvas, "tiled", 64, 96);
  const textures = Object.values(owner.engine.textures);
  const bytes = owner.engine.bytes();
  renderer.releaseGradeGrainSurface(canvas);
  renderer.gpuAllocator.setBudget(0);
  assert.equal(renderer.hslSelectionEngines.has(canvas), false);
  assert.equal(renderer.gpuAllocator.usedBytes(), bytes);
  assert.ok(textures.every(texture => !texture.destroyed));
  renderer.finishHslSelection(owner);
  assert.ok(textures.every(texture => texture.destroyed));
  assert.equal(renderer.hslSelectionResources.size, 0);
  assert.equal(renderer.gpuAllocator.usedBytes(), bytes);
  await settle();
  assert.equal(renderer.gpuAllocator.usedBytes(), 0);
});

test("an idle selection is evictable and rebuilding cannot reuse its destroyed textures", async () => {
  const { renderer, lease, settle } = rendererHarness();
  const canvas = {};
  const idle = lease(canvas, "direct", 100, 80);
  const textures = Object.values(idle.engine.textures);
  renderer.finishHslSelection(idle);
  renderer.gpuAllocator.setBudget(0);
  assert.equal(renderer.hslSelectionEngines.has(canvas), false);
  assert.ok(textures.every(texture => texture.destroyed));
  await settle();
  assert.equal(renderer.gpuAllocator.usedBytes(), 0);
  renderer.gpuAllocator.setBudget(1e9);
  const next = lease(canvas, "direct", 100, 80);
  assert.notEqual(next.engine, idle.engine);
  renderer.finishHslSelection(next);
});


test("view coverage keeps only final lanes after its scratch has actually left the queue", async () => {
  const { renderer, lease, settle } = rendererHarness();
  const canvas = {};
  const owner = lease(canvas, "tiled", 128, 128);
  const heldScratch = owner.engine.bytes();
  const plan = { rect: { x: 20, y: 40, width: 512, height: 512 }, capacity: { layers: 1 },
    bytes: 512 * 512 * 4, format: "r32float" };
  renderer.device.createTexture = () => ({ createView() {}, destroy() { this.destroyed = true; } });
  const coverage = renderer.allocateTiledHslCoverage(owner, plan);
  coverage.key = "qualified source";
  assert.equal(renderer.gpuAllocator.usedBytes(), heldScratch + coverage.bytes);
  const scratch = owner.engine.takeScratch();
  renderer.retireHslResource(scratch.bytes, scratch.destroy);
  renderer.finishHslSelection(owner);
  assert.equal(renderer.gpuAllocator.usedBytes(), heldScratch + coverage.bytes);
  assert.equal(renderer.hslAllocatedBytes(), heldScratch + coverage.bytes);
  await settle();
  assert.equal(renderer.gpuAllocator.usedBytes(), coverage.bytes);
  assert.equal(coverage.texture.destroyed, undefined);
  renderer.gpuAllocator.setBudget(0);
  assert.equal(coverage.texture.destroyed, true);
  const retired = renderer.hslSelectionReleaseFence;
  assert.ok(retired, "retirement of coverage still blocks allocation until its charge is gone");
  assert.equal(renderer.gpuAllocator.usedBytes(), coverage.bytes);
  await settle(true);
  await retired;
  assert.equal(renderer.gpuAllocator.usedBytes(), 0);
  assert.equal(renderer.hslSelectionReleaseFence, null, "device loss must unblock future view allocations");
});

test("HSL charges actual reduced f32 textures and fenced parameter buffers", async () => {
  const { renderer, lease, settle } = rendererHarness();
  const allocations = new Map();
  const bpp = { r32float: 4, rg32float: 8, rgba32float: 16 };
  renderer.device.createTexture = ({ size: [w, h, layers], format }) => {
    const texture = { destroy() { allocations.delete(this); } };
    allocations.set(texture, w * h * layers * bpp[format]);
    return texture;
  };
  renderer.device.createBuffer = ({ size }) => ({ destroy() {}, unmap() {}, getMappedRange: () => new ArrayBuffer(size) });
  const owner = lease({}, "tiled", 103, 97);
  const actual = [...allocations.values()].reduce((a, b) => a + b, 0);
  assert.equal(owner.engine.bytes(), actual);
  assert.ok(actual < 103 * 97 * 21);
  owner.engine.paramBuffer(new Float32Array(8));
  assert.equal(renderer.gpuAllocator.usedBytes(), actual + 32);
  renderer.finishHslSelection(owner);
  assert.equal(renderer.hslAllocatedBytes(), actual + 32);
  await settle();
  assert.equal(renderer.gpuAllocator.usedBytes(), actual);
});

test("compact HSL refuses a map when its output fits but its leased scratch does not", async () => {
  const { renderer } = rendererHarness();
  const budget = 2 * 1024 ** 3;
  renderer.setMemoryBudget(2);
  renderer.gpuAllocator.register({ kind: "resident-picture", bytes: budget - 8 * 1024 ** 2, pinned: true });
  const source = { width: 1024, height: 683 };
  const entry = { layers: 1 };
  let acquired = false;
  renderer.acquireHslSelection = () => { acquired = true; };
  assert.equal(await renderer.encodeCompactHslMap({}, source, [], entry, () => true), false);
  assert.equal(acquired, false);
  assert.equal(entry.texture, undefined);
  assert.equal(renderer.gpuAllocator.usedBytes(), budget - 8 * 1024 ** 2);
  assert.equal(await renderer.encodeCompactHslMap({}, { width: 1025, height: 2 }, [], entry, () => true), false);
});

test("wide HSL Show Selection admits tile parameters with its atlas and charges them through the GPU fence", async () => {
  const { renderer, settle } = rendererHarness();
  const width = 1024, height = 1024, tileSize = 256;
  const captures = (width / tileSize) * (height / tileSize);
  const atlasBytes = width * height * 8, paramBytes = captures * 48;
  const budget = 2 * 1024 ** 3;
  renderer.setMemoryBudget(2);
  const allocator = renderer.gpuAllocator;
  const buffers = [];
  renderer.device.createBuffer = ({ size }) => {
    const data = new ArrayBuffer(size);
    const buffer = { size, async mapAsync() {}, getMappedRange: () => data, unmap() {},
      destroy() { this.destroyed = true; } };
    buffers.push(buffer);
    return buffer;
  };
  let published = 0;
  const request = { publish(_atlas, alpha) { published = alpha.length; } };
  const resident = allocator.register({ kind: "resident-picture", bytes: budget - atlasBytes, pinned: true });
  assert.equal(renderer.startHslOverlay(request, width, height, captures), null);
  assert.equal(buffers.length, 0, "the atlas alone fitting is not enough to start capture");

  allocator.resize(resident, budget - atlasBytes - paramBytes);
  const atlas = renderer.startHslOverlay(request, width, height, captures);
  renderer.device.createBindGroup = () => ({});
  atlas.mapEngine.pipelines = { captureOverlay: { getBindGroupLayout: () => ({}) } };
  const encoder = { beginComputePass: () => ({ setPipeline() {}, setBindGroup() {}, dispatchWorkgroups() {}, end() {} }),
    copyBufferToBuffer() {} };
  for (let y = 0; y < height; y += tileSize) {
    for (let x = 0; x < width; x += tileSize) {
      atlas.written += atlas.mapEngine.captureOverlay(encoder, atlas, { x, y, width: tileSize, height: tileSize },
        { x: 0, y: 0 }, 0, 1, {}, { width, height });
    }
  }
  const allocated = buffers.reduce((bytes, buffer) => bytes + buffer.size, resident.bytes);
  assert.equal(allocated, budget);
  assert.equal(allocator.usedBytes(), allocated);
  renderer.encodeHslOverlayCopy(encoder, atlas);
  renderer.publishHslOverlay(atlas, () => true);
  await atlas.done;
  assert.equal(published, width * height);
  assert.equal(allocator.usedBytes(), budget, "the GPU fence still owns the atlas and parameter charge");
  await settle();
  assert.equal(allocator.usedBytes(), resident.bytes);
  assert.ok(buffers.every(buffer => buffer.destroyed));
});

test("compact HSL scratch stays pinned until an asynchronous delivery permit resolves", async () => {
  const { renderer, settle } = rendererHarness();
  let submits = 0, permit;
  renderer.device.queue.submit = () => { submits++; };
  renderer.device.createBuffer = ({size}) => ({
    getMappedRange: () => new ArrayBuffer(size), unmap() {}, destroy() {},
  });
  renderer.device.createTexture = () => ({ createView: () => ({}), destroy() {} });
  renderer.device.createCommandEncoder = () => ({ copyTextureToTexture() {}, finish() {} });
  renderer.encodeHslSelection = (engine, _encoder, _pipelines, _view, _binding, {width, height}) => {
    engine.ensure(width, height, 1, HslSelectionGpu.geometry(1).cell);
    return { token: {} };
  };
  const source = { width: 1024, height: 17, texture: renderer.device.createTexture() };
  const entry = { layers: 1 };
  const flight = renderer.encodeCompactHslMap({}, source, new Float32Array(4), entry, () => true,
    () => new Promise(resolve => { permit = resolve; }));
  assert.equal(submits, 0);
  const [owner] = renderer.hslSelectionResources.values();
  assert.ok(owner.inUse && owner.allocatorEntry.pins > 0 && entry.allocatorEntry.pins > 0);
  permit();
  assert.equal(await flight, true);
  assert.equal(submits, 1);
  assert.equal(owner.inUse, false);
  await settle();
});

test("Fit and native HSL use the same gate at a rounded crop cutoff", () => {
  const { renderer } = rendererHarness();
  renderer.hslSelectionChannels = () => [{ edge_feather: 48 }];
  const sourceSize = { width: 4097, height: 501 };
  for (const nativeWidth of [1024, 1025]) {
    const nativeFrameSize = { width: nativeWidth, height: 501 };
    for (const proxy of [
      { width: 251, height: 122, longEdge: 1000, nativeFrameSize },
      { ...nativeFrameSize, longEdge: 4097, nativeFrameSize },
    ]) {
      assert.equal(Boolean(renderer.hslFrameMapChannels(proxy, [], sourceSize)), nativeWidth > 1024);
    }
  }
});

test("wide HSL reuses a reduced native Clean Grain base across zooms and grade-only edits", async () => {
  const { renderer, settle } = rendererHarness();
  const native = { width: 6000, height: 4000 };
  const original = { width: 1024, height: 683, longEdge: 1024, sourceEpoch: 4, workingSpace: "acescg", texture: {} };
  const captureInputs = [], reduces = [];
  const companionRequests = [];
  const wideTileAllowed = [];
  renderer.fineGrainReduced = new Map();
  let compact;

  renderer.pipelineFor = () => ({});
  renderer.prepareLibraryPipelines = async () => {};
  renderer.hslSelectionChannels = () => [{ edge_feather: 48 }];
  renderer.adaptiveDenoiseSelected = () => true;
  renderer.loadProxy = async (_id, _lane, edge) => {
    assert.equal(edge, original.width);
    return original;
  };
  renderer.ensureFineGrainReduced = async (source, _revision, _current, _interactive, _signal,
    _action, _checkpoint, levels, _moving, selector, { allowWideTile = true } = {}) => {
    if (source.width > 1024) {
      companionRequests.push(...await levels(source.width));
      compact = [selector.cache.grain.fitKey, selector.controls.amount];
    } else if (!compact) {
      compact = [selector.cache.grain.fitKey, selector.controls.amount];
    }
    if (source.width === 1024) {
      reduces.push(compact);
      wideTileAllowed.push(allowWideTile);
    }
    return { ...source, cleanGrainDelta: true, calibration: compact };
  };
  renderer.blendReducedCleanGrain = source => ({ ...source, byteSize: 1024 * 683 * 8,
    texture: { ...renderer.device.createTexture(), resolved: source.calibration } });
  renderer.encodeCompactHslMap = async (_pipelines, source, _params, entry) => {
    captureInputs.push(source.texture.resolved);
    entry.texture = renderer.device.createTexture();
    entry.byteSize = source.width * source.height * 4;
    return true;
  };

  const selector = renderer.denoiseSourceSelector = {
    selected: "resolved", controls: { method: "clean_grain", amount: .6, luminance: .7, colorNoise: .8 },
    cache: { preparedFrame: JSON.stringify(["photo", "hdr", "{}", "source"]),
      grain: { gpu: true, fitKey: "calibration-1" } },
  };
  const adjustments = { hdr: {}, sdr: {}, shared: { geometry: {} } };
  const map = (width, options = {}) => renderer.prepareHslFrameMap({
    proxy: { width, nativeFrameSize: native, sessionId: "photo", sourceEpoch: 4, workingSpace: "acescg" },
    lane: "hdr", adjustments, params: [], editRevision: 4, referenceWhiteNits: 203,
    sourceSize: native, options, current: () => true,
  });
  const fit = await map(1280, { gradeFitBase: true });
  assert.equal(companionRequests.length, 1);
  assert.equal(companionRequests[0].width, 1024);
  assert.equal(await map(6000), fit, "zoom alone must not replace the whole-frame map");
  adjustments.hdr.exposure = .25;
  assert.notEqual(await map(6000), fit, "Exposure replaces coverage but reuses the Denoise base");
  compact = null;
  selector.controls = { ...selector.controls, amount: .4 };
  renderer.grainMemorySample = { unifiedMemory: true, totalBytes: 0, ceilingBytes: 4e9, reservedBytes: 0,
    gpuBytes: 0, receivedAt: performance.now() };
  assert.notEqual(await map(6000, { gradePreview: true, viewport: { x: 0, y: 0, width: 1024, height: 683 } }), fit);
  compact = null;
  selector.cache.grain = { ...selector.cache.grain, fitKey: "calibration-2" };
  const recalibrated = await map(6000);
  assert.notEqual(recalibrated.key, fit.key);
  assert.notEqual(await map(1280, { originalSource: true }), recalibrated);
  assert.deepEqual(captureInputs, [
    ["calibration-1", .6], ["calibration-1", .6], ["calibration-1", .4], ["calibration-2", .4], undefined,
  ]);
  assert.deepEqual(reduces, [["calibration-1", .6], ["calibration-1", .4], ["calibration-2", .4]]);
  assert.deepEqual(wideTileAllowed, [true, false, true], "only the magnified Grade guide uses smaller scratch");
  await settle();
});
