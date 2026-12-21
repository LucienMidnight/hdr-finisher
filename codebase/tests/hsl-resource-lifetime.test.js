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
  for (const file of ["geometry-math.js", "gpu-allocator.js", "mask-request-coordinator.js", "graph-scale.js", "mask-loader.js", "webgpu-shaders.js", "webgpu-preview.js"]) {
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
  const lease = (width, height, keep = true) => {
    const owner = renderer.acquireHslSelection(HslSelectionGpu.capacity(width, height, 1, 4), keep);
    owner.engine.ensure(width, height, 1, 4);
    return owner;
  };
  return { renderer, lease, settle };
}

test("Local Hue retains one warm workspace per size and pins unfinished work", async () => {
  const { renderer, lease, settle } = rendererHarness();
  const owner = lease(100, 80);
  const size = owner.engine.bytes();
  const textures = Object.values(owner.engine.textures);
  renderer.finishHslSelection(owner);
  assert.equal(lease(100, 80), owner);
  renderer.releaseHslSelection();
  assert.equal(renderer.hslMaskEngine, null);
  assert.equal(renderer.gpuAllocator.usedBytes(), size);
  assert.ok(textures.every(texture => !texture.destroyed));
  renderer.finishHslSelection(owner);
  await settle();
  assert.ok(textures.every(texture => texture.destroyed));
  assert.equal(renderer.gpuAllocator.usedBytes(), 0);
  const next = lease(64, 128);
  assert.notEqual(next, owner);
  renderer.finishHslSelection(next);
  renderer.gpuAllocator.setBudget(0);
  await settle();
  assert.equal(renderer.hslMaskEngine, null);
  assert.equal(renderer.gpuAllocator.usedBytes(), 0);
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
  const owner = lease(103, 97);
  const actual = [...allocations.values()].reduce((a, b) => a + b, 0);
  assert.equal(owner.engine.bytes(), actual);
  assert.ok(actual < 103 * 97 * 21);
  owner.engine.paramBuffer(new Float32Array(8));
  assert.equal(renderer.gpuAllocator.usedBytes(), actual + 32);
  renderer.finishHslSelection(owner);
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
  assert.equal(await renderer.encodeCompactHslMap({}, source, new Float32Array(1), entry, () => true), false);
  assert.equal(acquired, false);
  assert.equal(entry.texture, undefined);
  assert.equal(renderer.gpuAllocator.usedBytes(), budget - 8 * 1024 ** 2);
  assert.equal(await renderer.encodeCompactHslMap({}, { width: 1025, height: 2 }, new Float32Array(1), entry, () => true), false);
});

test("wide HSL Show Selection admits tile parameters with its atlas and charges them through the GPU fence", async () => {
  const { renderer, settle } = rendererHarness();
  const width = 1024, height = 1024, tileSize = 256;
  const captures = (width / tileSize) * (height / tileSize);
  const atlasBytes = width * height * 8, paramBytes = captures * 44;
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
  const encoder = { beginComputePass: () => ({ setPipeline() {}, setBindGroup() {}, dispatchWorkgroups() {}, end() {} }),
    copyBufferToBuffer() {} };
  for (let y = 0; y < height; y += tileSize) {
    for (let x = 0; x < width; x += tileSize) {
      renderer.encodeHslOverlay(encoder, {}, atlas, {}, {}, { x, y, width: tileSize, height: tileSize },
        { x: 0, y: 0 }, null);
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
  renderer.device.queue.writeBuffer = () => {};
  renderer.device.createBuffer = ({size}) => ({
    getMappedRange: () => new ArrayBuffer(size), unmap() {}, destroy() {},
  });
  renderer.device.createTexture = () => ({ createView: () => ({}), destroy() {} });
  renderer.device.createBindGroup = () => ({});
  renderer.createStorageBuffer = () => renderer.device.createBuffer({ size: 16 });
  renderer.device.createCommandEncoder = () => ({ beginComputePass: () => ({
    setPipeline() {}, setBindGroup() {}, dispatchWorkgroups() {}, end() {},
  }), finish() {} });
  const source = { width: 1024, height: 17, texture: renderer.device.createTexture() };
  const entry = { layers: 1 };
  const flight = renderer.encodeCompactHslMap({}, source, new Float32Array(4), entry, () => true,
    () => new Promise(resolve => { permit = resolve; }));
  assert.equal(submits, 0);
  assert.ok(entry.allocatorEntry.pins > 0);
  const full = renderer.compactHslWorkingBytes(1024, 17, new Float32Array(4), 1);
  assert.equal(renderer.gpuAllocator.usedBytes(), full);
  permit();
  assert.equal(await flight, true);
  assert.equal(submits, 1);
  assert.equal(renderer.gpuAllocator.usedBytes(), full);
  await settle();
  assert.equal(renderer.gpuAllocator.usedBytes(), entry.byteSize);
});

test("Fit and native HSL use the same gate on both sides of the map size", () => {
  const { renderer } = rendererHarness();
  renderer.hslSelectionChannels = () => [{ edge_feather: 48 }];
  const sourceSize = { width: 4097, height: 501 };
  for (const nativeWidth of [1024, 1025]) {
    const nativeFrameSize = { width: nativeWidth, height: 501 };
    for (const proxy of [
      { width: 251, height: 122, longEdge: 1000, nativeFrameSize },
      { ...nativeFrameSize, longEdge: 4097, nativeFrameSize },
    ]) {
      assert.equal(Boolean(renderer.hslFrameMapChannels(proxy, Object.assign([], { 198: 1 }), sourceSize)), true);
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
  renderer.denoiseGrainReduced = new Map();
  let compact;

  renderer.pipelineFor = () => ({});
  renderer.prepareLibraryPipelines = async () => {};
  renderer.hslSelectionChannels = () => [{ edge_feather: 48 }];
  renderer.adaptiveDenoiseSelected = () => true;
  let downloads = 0;
  renderer.loadProxy = async (_id, _lane, edge) => {
    downloads++;
    assert.equal(edge, original.width);
    return original;
  };
  renderer.ensureDenoiseGrainReduced = async (source, _revision, _current, _interactive, _signal,
    _action, _checkpoint, levels, _moving, selector, { allowWideTile = true, guideControls } = {}) => {
    if (source.width > 1024) {
      companionRequests.push(...await levels(source.width));
      compact = [selector.cache.grain.fitKey, selector.controls.amount];
    } else if (!compact) {
      compact = [selector.cache.grain.fitKey, guideControls.amount];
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
    selected: "resolved", controls: { method: "clean_grain", amount: .6, luminance: .5, colorNoise: .75,
      detailRecovery: .5, finestNoise: .5, fineNoise: .5, mediumNoise: .5, coarseNoise: .5,
      grainEvenness: 1, colorSplotches: 1 },
    cache: { preparedFrame: JSON.stringify(["photo", "hdr", "{}", "source"]),
      grain: { ...native, gpu: true, fitKey: "calibration-1",
        sourceEpoch: 4, workingSpace: "acescg", pixelFormat: "rgba16float" } },
  };
  const adjustments = { hdr: {}, sdr: {}, shared: { geometry: {} } };
  const map = (width, options = {}) => renderer.prepareHslFrameMap({
    proxy: { width, nativeFrameSize: native, sessionId: "photo", sourceEpoch: 4, workingSpace: "acescg" },
    lane: "hdr", adjustments, params: Object.assign([], { 198: 1 }), editRevision: 4, referenceWhiteNits: 203,
    sourceSize: native, options, current: () => true,
  });
  const fit = await map(1280, { gradeFitBase: true });
  assert.equal(companionRequests.length, 1);
  assert.equal(companionRequests[0].width, 1024);
  assert.equal(await map(6000), fit, "zoom alone must not replace the whole-frame map");
  adjustments.hdr.exposure = .25;
  const exposed = await map(6000);
  assert.notEqual(exposed, fit, "Exposure replaces coverage but reuses the Denoise base");
  compact = null;
  selector.controls = { ...selector.controls, amount: .4 };
  renderer.grainMemorySample = { unifiedMemory: true, totalBytes: 0, ceilingBytes: 4e9, reservedBytes: 0,
    gpuBytes: 0, receivedAt: performance.now() };
  const zoom = { gradePreview: true, viewport: { x: 0, y: 0, width: 1024, height: 683 } };
  assert.equal(await map(6000, zoom), exposed, "Amount must keep the calibrated guide");
  const beforeZoom = downloads;
  selector.controls = { ...selector.controls, splotchSize: "large" };
  assert.notEqual(await map(6000, zoom), exposed, "a different cleanup radius changes the reference");
  assert.equal(downloads, beforeZoom, "the native GPU reduction already supplies the pixels");
  compact = null;
  selector.cache.grain = { ...selector.cache.grain, fitKey: "calibration-2" };
  const recalibrated = await map(1280, { gradeFitBase: true });
  assert.equal(companionRequests.length, 1, "a changed Amount cannot supply the reference from the Fit pass");
  assert.notEqual(recalibrated.key, fit.key);
  assert.notEqual(await map(1280, { originalSource: true }), recalibrated);
  assert.deepEqual(captureInputs, [
    ["calibration-1", .6], ["calibration-1", .6], ["calibration-1", .6], ["calibration-2", .6], undefined,
  ]);
  assert.deepEqual(reduces, [["calibration-1", .6], ["calibration-1", .6], ["calibration-2", .6]]);
  assert.deepEqual(wideTileAllowed, [true, false, true], "only the magnified Grade guide uses smaller scratch");
  await settle();
});

test("Deep Clean reuses confirmed guide geometry after proxy eviction, without retaining its texture", async () => {
  const { renderer } = rendererHarness();
  const proxy = { sessionId: "photo", sourceEpoch: 4, workingSpace: "acescg" };
  const grain = { gpu: true, highIso: {}, nativeEdge: 7968 };
  const geometry = '{"perspective_horizontal":12}';
  const selector = renderer.denoiseSourceSelector = { selected: "resolved",
    cache: { grain, preparedFrame: JSON.stringify(["photo", "hdr", geometry, "source"]) } };
  let loads = 0;
  renderer.loadProxy = async () => ({ ...proxy, longEdge: 1024, width: 1024, height: 649,
    texture: { id: ++loads }, allocatorEntry: {}, pixelFormat: "rgba16float" });
  const load = (lane = "hdr", shape = geometry, options = {}, current = true) =>
    renderer.loadGrainGuide(proxy, lane, 1024, shape, 1, "source", { isCurrent: () => current },
      selector, { gradePreview: true, ...options });
  await load("hdr", geometry, {}, false);
  assert.ok((await load()).texture, "a cancelled response cannot seed the guide");
  const frame = await load();
  assert.equal(loads, 2);
  assert.deepEqual([frame.width, frame.height, frame.texture, frame.allocatorEntry], [1024, 649, undefined, undefined]);
  for (const request of [() => load("sdr"), () => load("hdr", "{}"),
    () => load("hdr", geometry, { delivery: true }), () => load("hdr", geometry, { beforeDeliverySubmit() {} }),
    () => load("hdr", geometry, { gradePreview: false })]) assert.ok((await request()).texture);
  proxy.sourceEpoch++;
  assert.ok((await load()).texture);
  assert.equal((await load()).sourceEpoch, 5);
  grain.stale = true;
  assert.ok((await load()).texture);
});

test("Deep Clean shares a foreground Fit with the requested guide and leaves other consumers alone", async () => {
  const { renderer } = rendererHarness();
  const requests = [];
  const grain = { nativeEdge: 7968, highIso: {
    async prepareFitAndGuide(frame, source, current, action, levels) {
      requests.push([frame.width, frame.height, source.width, source.height, await levels()]);
    },
  } };
  const fit = {width:1285, height:858, longEdge:1285};
  const guide = {width:1024, height:684, longEdge:1024};
  const run = (changes, frame=fit, current=()=>true) => renderer.prepareDeepCleanGuide(
    grain, frame, guide, {gradePreview:true,gradeFitBase:true,grainZoomLevels:async edge=>[edge], ...changes},current);
  await run({});
  for (const change of [{gradeFitBase:false}, {gradePreview:false}, {tier:"interactive"}, {delivery:true},
    {residentHighIsoFit:true}, {deliveryGuide:{}}, {beforeDeliverySubmit:()=>{}}, {measureOnly:true},
    {scopeAnalysis:true}, {noiseView:true}]) await run(change);
  await run({}, guide);
  await run({}, {...fit,region:{}});
  await run({}, {...fit,longEdge:7968});
  await run({}, fit, ()=>false);
  assert.deepEqual(requests, [[1285,858,1024,684,[1285]]]);
});
