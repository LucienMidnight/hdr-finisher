const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const { frontendSource } = require("./frontend-source.js");

const source = frontendSource("webgpu-preview.js");
const graphScaleSource = frontendSource("graph-scale.js");
const shaderSource = frontendSource("webgpu-shaders.js");
const context = vm.createContext({
  window: {},
  GPUTextureUsage: { TEXTURE_BINDING: 1, COPY_SRC: 2, COPY_DST: 4 },
  performance: { now: () => 1 },
  console,
});
vm.runInContext(graphScaleSource, context);
vm.runInContext(shaderSource, context);
vm.runInContext(source, context);
const Preview = context.window.HDRWebGPUPreview;

test("Film input reserves before allocation and never spends pending retirement or app headroom", async () => {
  const preview = new Preview(null);
  const allocator = preview.gpuAllocator;
  allocator.setBudget(192);
  let appHeadroom = 63, allocations = 0, destructions = 0, complete;
  const fence = new Promise(resolve => { complete = resolve; });
  preview.device = {
    queue: { onSubmittedWorkDone: () => fence },
    createTexture() {
      assert.equal(allocator.snapshot().reservedBytes, 64);
      ++allocations;
      return { destroy: () => ++destructions };
    },
  };
  preview.grainMemorySnapshot = () => ({
    allocator_bytes: allocator.usedBytes(), resident_bytes: 0, app_headroom_bytes: appHeadroom,
  });
  const region = { x: 0, y: 0, width: 4, height: 2 };
  assert.equal(preview.allocateFilmInput(region), null);
  assert.equal(allocations, 0);
  appHeadroom = 256;
  const retire = allocator.deferRetirement(129);
  assert.equal(preview.allocateFilmInput(region), null);
  retire();
  const entry = preview.allocateFilmInput(region);
  assert.equal(allocations, 1);
  assert.equal(preview.acquireFilmCheckpoint("direct", "upstream"), null, "an unvalidated fill is not visible");
  assert.ok(preview.publishFilmCheckpoint("direct", "upstream", entry));
  preview.releaseFilmInput(entry, true);
  allocator.setBudget(1);
  assert.equal(destructions, 0, "a GPU reader still owns the checkpoint");
  complete();
  await fence;
  allocator.enforceBudget();
  assert.equal(destructions, 1);
  assert.equal(preview.acquireFilmCheckpoint("direct", "upstream"), null);
});

test("committed Denoise bypass keeps its one picture so turning it back on is instant", () => {
  const preview = new Preview(null);
  const released = [];
  const texture = label => ({ destroy: () => released.push(label) });
  const original = { texture: texture("source") };
  const selector = preview.denoiseSourceSelector = {
    selected: "resolved", original,
    resolved: { texture: texture("resolved") },
    cache: { adaptiveScratch: { textures: { current: texture("scratch") } } },
  };
  assert.equal(preview.cancelDenoiseProcessing(), true);
  assert.equal(preview.denoiseSourceSelector, selector);
  assert.equal(selector.selected, "original");
  assert.equal(preview.denoiseRetirement ?? null, null);
  assert.deepEqual(released, []);
});

for (const [name, options] of [
  ["method replacement", { selectOriginal: false, replaceMethod: true }],
]) {
  test(`committed Denoise ${name} retires only Denoise pixels before the next render`, async () => {
    const preview = new Preview(null);
    const released = [];
    const texture = label => ({ destroy: () => released.push(label) });
    let finishGpuWork;
    const fence = new Promise(resolve => { finishGpuWork = resolve; });
    preview.device = { queue: { onSubmittedWorkDone: () => fence } };
    const original = { texture: texture("source") };
    const accepted = { texture: texture("accepted") };
    preview.proxies.set("source", original);
    preview.lastPresentedFrame = accepted;
    const warmModel = preview.denoiseModelWarm = {};
    const selector = preview.denoiseSourceSelector = {
      selected: "resolved", original,
      resolved: { texture: texture("resolved") },
      cache: { adaptiveScratch: { textures: { current: texture("scratch") } } },
    };
    preview.denoiseTiles.set("old-token", { texture: texture("old-token") });
    preview.denoiseTiles.set("unmarked-endpoint", { texture: texture("endpoint"), endpoints: true });
    preview.denoiseGrainReduced = new Map([["old-reduced", { texture: texture("reduced") }]]);

    preview.selectDenoiseSelectorSource(false);
    preview.selectDenoiseSelectorSource(true);
    preview.cancelDenoiseProcessing({ selectOriginal: false });
    assert.equal(preview.denoiseSourceSelector, selector);
    assert.deepEqual(released, []);

    preview.activeRenderCount = 1;
    preview.cancelDenoiseProcessing(options);
    assert.equal(preview.denoiseSourceSelector, null);
    assert.equal(preview.denoiseTiles.size, 0);
    assert.equal(preview.denoiseGrainReduced.size, 0);
    assert.deepEqual(released, []);
    let rendered = false;
    preview.renderToFrame = () => { rendered = true; };
    const next = preview.renderTo({});
    preview.finishActiveRender();
    await Promise.resolve();
    assert.equal(rendered, false);
    assert.deepEqual(released.sort(), ["endpoint", "old-token", "reduced", "resolved", "scratch"]);
    finishGpuWork();
    await next;
    assert.equal(rendered, true);
    assert.equal(preview.proxies.get("source"), original);
    assert.equal(preview.lastPresentedFrame, accepted);
    assert.equal(preview.denoiseModelWarm, warmModel);
  });
}

test("direct model reproduces the approved two-level 24MP logical baseline", () => {
  const model = Preview.directPreviewMemoryModel(6000, 4000);

  assert.equal(model.pixelCount, 24_000_000);
  assert.equal(model.categories.sourceBytes, 24_000_000 * 8);
  assert.equal(model.categories.gradingBytes, 24_000_000 * 8 * 4);
  assert.equal(model.categories.detailBytes, 24_000_000 * 8 * 2);
  assert.equal(model.categories.spatialBytes, 1500 * 1000 * 8 * 2);
  assert.equal(model.categories.denoiseEvidenceBytes, 180_000_000);
  assert.equal(model.categories.denoiseReconstructionScratchBytes, 48_000_000);
  assert.equal(model.categories.denoiseResolvedBytes, 192_000_000);
  assert.equal(model.plannedBytes, 1_788_000_000);
  assert.equal(model.peakLogicalBytes, model.plannedBytes);
});

test("static models are named and deterministic for 24MP, 42MP, and 8K", () => {
  const first = Preview.staticPreviewMemoryModels();
  const second = Preview.staticPreviewMemoryModels();

  assert.deepEqual(JSON.parse(JSON.stringify(first)), JSON.parse(JSON.stringify(second)));
  assert.deepEqual(JSON.parse(JSON.stringify(first.map(({ id, width, height }) => [id, width, height]))), [
    ["24MP", 6000, 4000],
    ["42MP", 7000, 6000],
    ["8K UHD", 7680, 4320],
  ]);
  assert.ok(first.every((entry) => entry.peakLogicalBytes > entry.residentBytes));
});

test("live diagnostics count all four grading textures and separate byte lifetimes", () => {
  const preview = new Preview(null);
  const canvas = {};
  preview.intermediates.set(canvas, {
    width: 400,
    height: 200,
    baseTexture: {},
    filmTexture: {},
    finishTexture: {},
    localTexture: {},
    detailATexture: {},
    detailBTexture: {},
    spatialATexture: {},
    spatialBTexture: {},
    compositeParamBuffer: { size: 256 },
  });
  preview.proxies.set("source", { byteSize: 640_000 });
  preview.sceneLuminance.set("luma", { byteSize: 160_000 });
  preview.localMasks.set("mask", { byteSize: 80_000, kind: "gpu-mask-graph" });
  preview.scopeResources.set("scope", [{ byteSize: 4096 }]);
  preview.localParamBuffers.set("local", { size: 128 });
  preview.paramBuffer = { size: 1024 };
  preview.curveBuffer = { size: 2048 };
  preview.denoiseSourceSelector = {
    cache: { byteSize: 32_000, textureCount: 6, levels: [{}, {}] },
    resolved: { byteSize: 640_000 },
  };
  preview.performanceMetrics.presentations.push({ width: 400, height: 200 });

  const resources = preview.diagnosticsSnapshot().resources;
  const expectedGrading = (400 * 200 * 8 * 4)
    + (400 * 200 * 8 * 2)
    // A frame under 2048 px holds its spatial pair at full resolution.
    + (400 * 200 * 8 * 2);
  assert.equal(resources.gradingIntermediateBytes, expectedGrading);
  assert.equal(resources.memory.resident.categories.gradingCoreBytes, 400 * 200 * 8 * 4);
  assert.equal(resources.memory.resident.categories.gradingDetailBytes, 400 * 200 * 8 * 2);
  assert.equal(resources.memory.cached.totalBytes, 640_000 + 160_000 + 80_000 + 32_000);
  assert.equal(resources.memory.retainedPresentationOverlapBytes, 400 * 200 * 8);
  assert.equal(
    resources.memory.peakLogicalBytes,
    resources.memory.resident.totalBytes + resources.memory.retainedPresentationOverlapBytes,
  );
  assert.equal(resources.memory.transient.totalBytes, 0);
  assert.equal(resources.memory.transient.complete, true);
});

test("memory model includes retained-presentation overlap only in peak", () => {
  const model = Preview.directPreviewMemoryModel(1024, 512, {
    detailActive: false,
    spatialActive: false,
    denoiseLevels: 0,
    retainedPresentationOverlapBytes: 1024 * 512 * 8,
  });

  assert.equal(model.residentBytes, 1024 * 512 * 8 * 5);
  assert.equal(model.transientBytes, 0);
  assert.equal(model.cachedBytes, 1024 * 512 * 8);
  assert.equal(model.peakLogicalBytes, model.residentBytes + model.retainedPresentationOverlapBytes);
});

const HDRGrainRoute = require("../frontend/grain-route");
context.HDRGrainRoute = HDRGrainRoute;
context.GPUTextureUsage = { COPY_DST: 1, COPY_SRC: 2, STORAGE_BINDING: 4, TEXTURE_BINDING: 8 };
vm.runInContext(frontendSource("gpu-allocator.js"), context);

const ceiling = 4_000_000_000;
function sample(preview, id, bytes, measurement = "physical-footprint") {
  preview.acceptGrainMemorySample({ sampleId: id, ceilingBytes: ceiling, totalBytes: bytes,
    reservedBytes: 0, unifiedMemory: true, measurement });
}

test("Grade charges the soft and sharp swaps once, including during parking and the next census", () => {
  const base = { width: 2000, height: 1000 };
  const sharp = { width: 1000, height: 800, hdrGrainLayer: {} };
  const preview = new Preview(base);
  preview.gpuAllocator = new context.window.HDRGpuAllocator({ budgetBytes: 2 ** 30 });
  preview.presentationTarget = { byteSize: 6_400_000 };
  preview.noteGradeCanvasSwap(base, "bgra8unorm");
  sample(preview, 1, 3_000_000_000);
  const baselineBytes = preview.grainMemorySample.gpuBytes;
  preview.noteGradeCanvasSwap(sharp, "rgba16float");
  const baseBytes = base.width * base.height * 4 * 3;
  const sharpBytes = sharp.width * sharp.height * 8 * 3;
  assert.equal(preview.cachedGrainCanvasBytes(), sharpBytes);
  const { categories } = preview.resourceMemorySnapshot().resident;
  assert.equal(categories.canvasSwapBytes, baseBytes + sharpBytes);
  assert.equal(categories.presentationSurfaceBytes, preview.presentationTarget.byteSize);
  assert.equal(preview.grainMemorySnapshot().app_headroom_bytes, 1_000_000_000 - sharpBytes);

  sharp.hdrGrainLayer.entry = preview.gpuAllocator.register({ kind: "grain-preview-layer", bytes: sharpBytes });
  assert.equal(preview.grainMemorySnapshot().app_headroom_bytes, 1_000_000_000 - sharpBytes);
  sample(preview, 1, 3_000_000_000);
  assert.equal(preview.grainMemorySample.gpuBytes, baselineBytes, "the same census does not swallow new GPU bytes");
  sample(preview, 2, 3_000_000_000 + sharpBytes);
  assert.equal(preview.grainMemorySnapshot().app_headroom_bytes, 1_000_000_000 - sharpBytes);
  sample(preview, 3, 3_000_000_000, "proportional-resident");
  assert.equal(preview.grainMemorySnapshot().app_headroom_bytes,
    1_000_000_000 - baseBytes - sharpBytes - preview.presentationTarget.byteSize);
});

test("Grade checks native source growth before starting an upload and rechecks the census after draining", async () => {
  for (const [width, height] of [[7952, 5304], [9504, 6336], [11648, 8736]]) {
    const events = [];
    const canvas = { width: 2000, height: 1000, getContext: () => ({}) };
    const preview = new Preview(canvas);
    preview.available = preview.observeGradeMemory = true;
    preview.sessionId = "photo";
    preview.noteGradeCanvasSwap(canvas, "bgra8unorm");
    const visible = preview.lastPresentedFrame = {};
    const target = preview.presentationTarget = { byteSize: 8_000_000, valid: true };
    preview.memoryBudgetBytes = () => 2 ** 31;
    preview.loadProxy = () => { events.push("upload"); return null; };
    preview.reclaimGrainResources = () => events.push("reclaim");
    preview.waitForSubmittedWork = async () => events.push("drain");
    const render = () => preview.renderToFrame(canvas, "photo", "hdr", { hdr: {} }, null,
      width, [], 0, null, 203, { width, height }, { frameSize: { width, height } });

    sample(preview, 1, 3_700_000_000);
    preview.refreshGrainMemorySample = async () => {
      events.push("census");
      sample(preview, 2, 3_800_000_000);
    };
    assert.equal(await render(), false);
    assert.equal(preview.lastRenderRefusal.reason, "app-memory-ceiling");
    assert.deepEqual(events, ["reclaim", "drain", "census"]);
    assert.equal(preview.lastPresentedFrame, visible);
    assert.equal(preview.presentationTarget, target);
    assert.deepEqual([canvas.width, canvas.height], [2000, 1000]);

    events.length = 0;
    preview.refreshGrainMemorySample = async () => {
      events.push("census");
      sample(preview, 3, 1_500_000_000);
    };
    await render();
    assert.deepEqual(events, ["reclaim", "drain", "census", "upload"]);
  }
});

test("the tiled shared-memory refusal leaves the visible canvas and target untouched", async () => {
  const canvas = { width: 2000, height: 1000 };
  const preview = new Preview(canvas);
  const visible = preview.lastPresentedFrame = {};
  const target = preview.presentationTarget = { byteSize: 8_000_000, valid: true };
  preview.noteGradeCanvasSwap(canvas, "bgra8unorm");
  preview.graphActivity = () => ({});
  preview.composedTileHalo = () => ({ halo: 0 });
  preview.tileViewportRequest = () => ({ fit: true });
  preview.memoryBudgetBytes = () => 2 ** 31;
  const events = [];
  preview.ensurePresentationTarget = () => { throw Error("visible target was replaced"); };
  preview.ensureTileGraph = () => { throw Error("graph was allocated"); };
  preview.waitForSubmittedWork = async () => events.push("drain");
  preview.refreshGrainMemorySample = async () => {
    events.push("census");
    sample(preview, 2, 4_010_000_000);
  };
  sample(preview, 1, 4_020_000_000);
  class Scheduler { plan() { return { tiles: [] }; } }
  Scheduler.DEFAULT_TILE_SIZE = 512;
  const result = await preview.encodeTiledGeneration(canvas, {}, { width: 9504, height: 6336 },
    { format: "rgba16float" }, {}, new Float32Array(1024), { Scheduler, gradeMemory: true });
  assert.equal(result.appMemoryRefused, true);
  assert.deepEqual(events, ["drain", "census"]);
  assert.equal(preview.lastPresentedFrame, visible);
  assert.equal(preview.presentationTarget, target);
  assert.equal(target.valid, true);
  assert.deepEqual([canvas.width, canvas.height], [2000, 1000]);
});

test("Denoise tiles already used by the visible frame still obey the retention allowance", () => {
  const preview = new Preview(null);
  const destroyed = [];
  preview.denoiseTileBudget = () => 100;
  preview.denoiseGrainReducedBytes = () => 16;
  preview.device = { createTexture: () => ({ destroy() {} }) };
  for (const key of ["old", "onscreen-1", "onscreen-2"]) {
    preview.denoiseTiles.set(key, { byteSize: 64, texture: { destroy: () => destroyed.push(key) } });
  }
  preview.presentedDenoiseTileKeys = new Set(["onscreen-1", "onscreen-2"]);
  assert.equal(preview.trimDenoiseTiles(["onscreen-1", "onscreen-2"]), 64);
  assert.deepEqual(destroyed, ["old", "onscreen-1"]);
  assert.deepEqual([...preview.denoiseTiles.keys()], ["onscreen-2"]);
  preview.activeRenderCount = 1;
  assert.equal(preview.denoiseTile("scratch-only", 4, 4), null);
  const endpoint = preview.denoiseTile("endpoint", 4, 4, true, true);
  assert.equal(endpoint.transient, true);
  assert.deepEqual([...preview.denoiseTiles.keys()], ["onscreen-2"]);
});

test("a tiled memory preflight can drain and release rebuildable Denoise tiles without releasing the picture", async () => {
  const preview = new Preview(null);
  const target = preview.presentationTarget = { byteSize: 16, valid: true };
  preview.activeRenderCount = 1;
  const events = [];
  preview.denoiseTiles.set("shown", { byteSize: 24, texture: { destroy: () => events.push("release-tile") } });
  preview.presentedDenoiseTileKeys = new Set(["shown"]);
  sample(preview, 1, ceiling + 1);
  preview.waitForSubmittedWork = async () => events.push("drain");
  preview.refreshGrainMemorySample = async () => {
    events.push("census");
    sample(preview, 2, ceiling - 16);
  };
  assert.equal(await preview.admitGradeMemory("tiled-preview", () => 8), true);
  assert.deepEqual(events, ["drain", "release-tile", "census"]);
  assert.equal(preview.denoiseTiles.size, 0);
  assert.equal(preview.presentationTarget, target);
  assert.equal(target.valid, true);
});

test("Film Grain cache key survives non-grain edits and invalidates on grain geometry changes", () => {
  const { HDRGpuParamLayout: layout } = require("../frontend/gpu-param-layout.js");
  const idx = layout.indices;
  const preview = new Preview(null);
  const proxy = { width: 1285, height: 858 };
  const params = new Float32Array(layout.count);
  params[idx.FILM_LOOK_ENABLED] = 1;
  params[idx.FILM_FINISH_STRENGTH] = 1;
  params[idx.FILM_RESPONSE_ENABLED] = 1;
  params[idx.FILM_LOOK_STRENGTH] = 1;
  params[idx.GRAIN_ENABLED] = 1;
  params[idx.GRAIN_AMOUNT] = 0.28;
  params[idx.GRAIN_SIZE] = 0.3;
  params[idx.GRAIN_SOFTNESS] = 0.15;
  params[idx.SOURCE_PIXEL_SCALE] = 0.161;
  params[idx.HDR_LANE] = 1;

  const base = preview.grainCacheKey(proxy, params);
  assert.ok(base);
  // Exposure, Print Contrast, Grain Amount, Grain Chroma, Film Stock and Vignette keep the same key.
  params[idx.EXPOSURE] = 1.2;
  params[idx.FILM_PRINT_EXPOSURE_GAIN] = 1.4;
  params[idx.GRAIN_AMOUNT] = 0.75;
  params[idx.GRAIN_CHROMA] = 0.9;
  params[idx.FILM_STOCK_SLOT] = 3;
  params[idx.VIGNETTE_AMOUNT] = -0.5;
  assert.equal(preview.grainCacheKey(proxy, params), base);
  // The table is independent of the editing lane, which selects the dose.
  params[idx.HDR_LANE] = 0;
  assert.equal(preview.grainCacheKey(proxy, params), base);
  // Grain geometry changes invalidate the table.
  params[idx.GRAIN_SIZE] = 0.45;
  assert.notEqual(preview.grainCacheKey(proxy, params), base);
  params[idx.GRAIN_SIZE] = 0.3;
  params[idx.GRAIN_SEED_LOW] = 7;
  assert.notEqual(preview.grainCacheKey(proxy, params), base);
  params[idx.GRAIN_SEED_LOW] = 0;
  params[idx.GRAIN_VIEW_MAP] = 1;
  assert.equal(preview.grainCacheKey(proxy, params), null);
});

test("Film Grain cache shares the 96 MiB Film checkpoint allowance and yields to pre-Film checkpoints", () => {
  context.GPUBufferUsage = { STORAGE: 0x80, COPY_DST: 0x08, UNIFORM: 0x40 };
  context.HDRViewportRequest = require("../frontend/viewport-request.js").HDRViewportRequest;
  const preview = new Preview(null);
  const allocator = preview.gpuAllocator;
  allocator.setBudget(512 * 1024 * 1024);
  const destroyed = [];
  preview.device = {
    limits: { maxStorageBufferBindingSize: 128 * 1024 * 1024, maxBufferSize: 256 * 1024 * 1024 },
    queue: { onSubmittedWorkDone: () => Promise.resolve() },
    createBuffer: ({ label, size }) => ({ label, size, destroy: () => destroyed.push(label) }),
    createTexture: ({ label }) => ({ label, destroy: () => destroyed.push(label) }),
  };
  preview.grainMemorySnapshot = () => ({
    allocator_bytes: allocator.usedBytes(), resident_bytes: 0, app_headroom_bytes: 512 * 1024 * 1024,
  });
  const cap = 96 * 1024 * 1024;
  // Allocate a full Fit atlas (three dyes, eight byte-packed levels per pixel).
  const fitRegion = { x: 0, y: 0, width: 1285, height: 858 };
  const fitGrain = preview.allocateGrainCache("direct-grain", "fit-key", fitRegion, 0, 8 * 1024 * 1024);
  assert.ok(fitGrain);
  assert.equal(fitGrain.partial, false);
  assert.equal(fitGrain.byteSize, fitRegion.width * fitRegion.height * 24);
  assert.ok(preview.publishFilmCheckpoint("direct-grain", "fit-key", fitGrain));
  preview.releaseFilmInput(fitGrain, false);
  // A 12 B/pixel zoom memo fits the live view even with 32 MiB reserved.
  const midRegion = { x: 121, y: 64, width: 2817, height: 1792 };
  const midGrain = preview.allocateGrainCache("tiled-grain", "mid-key", midRegion, 0, 32 * 1024 * 1024, false, true);
  assert.ok(midGrain);
  assert.equal(midGrain.partial, false);
  assert.equal(midGrain.byteSize, midRegion.width * midRegion.height * 12);
  assert.ok(midGrain.byteSize <= cap - 32 * 1024 * 1024);
  assert.ok(preview.publishFilmCheckpoint("tiled-grain", "mid-key", midGrain));
  preview.releaseFilmInput(midGrain, false);
  const live = preview.acquireGrainCache("tiled-grain", "mid-key", midRegion);
  assert.equal(live, midGrain);
  preview.releaseFilmInput(live, false);
  assert.ok(preview.filmCheckpointBytes() <= cap);
  // A large pre-Film input checkpoint (80 MiB) can evict idle grain caches to publish inside 96 MiB.
  const preFilm = preview.allocateFilmInput({ x: 0, y: 0, width: 4096, height: 2560 });
  assert.ok(preFilm);
  assert.ok(preview.publishFilmCheckpoint("tiled", "pre-film-key", preFilm));
  preview.releaseFilmInput(preFilm, false);
  assert.ok(preview.filmCheckpointBytes() <= cap);
  assert.ok(destroyed.some(label => String(label).startsWith("film-grain-cache:")));
  // Never retire a submitted input while its owner still holds it.
  allocator.pin(preFilm.allocatorEntry);
  preview.retireIdleFilmCheckpoint("tiled");
  assert.equal(preview.filmCheckpoints.get("tiled"), preFilm);
  allocator.unpin(preFilm.allocatorEntry);
  preview.retireIdleFilmCheckpoint("tiled");
  const next = 41_000_000;
  const available = preview.grainCacheCapacity("tiled-grain", next);
  assert.equal(available.maxBytes, cap - next);
  const view = { x: 50, y: 20, width: 2054, height: 1282 };
  const zoom = preview.allocateGrainCache("tiled-grain", "view", view, 0, next, false, true);
  assert.equal(zoom.partial, false);
  assert.ok(preview.publishFilmCheckpoint("tiled-grain", "view", zoom));
  preview.releaseFilmInput(zoom, false);
  const room = preview.grainCacheCapacity("direct-grain", next + 8_820_240);
  assert.ok(fitGrain.byteSize > room.sharedBytes && fitGrain.byteSize <= room.maxBytes);
  const memo = preview.allocateGrainCache("direct-grain", "fit", fitRegion, 0, next + 8_820_240, false, true);
  assert.equal(memo.partial, false);
  assert.ok(preview.publishFilmCheckpoint("direct-grain", "fit", memo));
  preview.releaseFilmInput(memo, false);
  assert.equal(preview.filmCheckpoints.get("tiled-grain"), zoom);
  assert.ok(preview.filmCheckpointBytes() + next + 8_820_240 <= cap);

  const allocate = x => preview.allocateGrainCache("tiled-grain", "view", { ...view, x }, 0, next, false, true);
  const held = preview.acquireGrainCache("tiled-grain", "view", view);
  assert.equal(allocate(3000), null, "a reader owns the old memo");
  preview.releaseFilmInput(held, false);
  const partial = allocate(700);
  assert.ok(partial);
  assert.equal(preview.filmCheckpoints.get("tiled-grain"), zoom, "keep overlapping fallback until publication");
  preview.releaseFilmInput(partial, false);
  const replacement = allocate(3000);
  assert.ok(replacement);
  assert.equal(preview.filmSpatialInputs.has(zoom), false, "avoid holding the disjoint memo during rendering");
  assert.equal(preview.filmCheckpoints.get("direct-grain"), memo, "Fit stays warm");
  preview.releaseFilmInput(replacement, false);
});

test("encodePreparedDenoiseBatch packs multiple packed cores into one compute pass and one uniform buffer", () => {
  context.GPUBufferUsage = { STORAGE: 0x80, COPY_DST: 0x08, UNIFORM: 0x40 };
  const preview = new Preview(null);
  let buffersCreated = 0, passesOpened = 0, dispatches = 0;
  const writes = [];
  preview.adaptiveDenoisePipelines = { preparedLayout: "layout", prepared: "pipeline" };
  preview.device = {
    limits: { minUniformBufferOffsetAlignment: 256 },
    createBuffer: (desc) => { buffersCreated++; return { ...desc, destroy() {} }; },
    createBindGroup: (desc) => desc,
    queue: { writeBuffer: (_buf, _off, data) => writes.push(data.byteLength) },
  };
  const encoder = {
    beginComputePass: () => {
      passesOpened++;
      return { setPipeline() {}, setBindGroup() {}, dispatchWorkgroups() { dispatches++; }, end() {} };
    },
  };
  const tex = () => ({ texture: { createView: () => ({}) } });
  const items = [
    { prepared: tex(), target: { x: 0, y: 0, width: 512, height: 512 }, sourceOffset: { x: 0, y: 0 } },
    { prepared: tex(), target: { x: 512, y: 0, width: 512, height: 512 }, sourceOffset: { x: 0, y: 0 } },
    { prepared: tex(), target: { x: 0, y: 512, width: 512, height: 512 }, sourceOffset: { x: 0, y: 0 } },
  ];
  const res = preview.encodePreparedDenoiseBatch(encoder, items, tex(), { x: 0, y: 0 }, 0.8);
  assert.equal(buffersCreated, 1);
  assert.equal(passesOpened, 1);
  assert.equal(dispatches, 3);
  assert.equal(writes.length, 1);
  assert.equal(res.dispatches, 3);
});

test("Grade protects shared host room after reservations and only charges graphics growth", async () => {
  const preview = new Preview(null);
  const reading = { unifiedMemory: true, sampleId: 1, ceilingBytes: 4e9, totalBytes: 2e9,
    reservedBytes: 100e6, hostHeadroomBytes: 500e6, measurement: "physical-footprint" };
  preview.presentationTarget = { byteSize: 70e6 };
  preview.acceptGrainMemorySample(reading);
  preview.presentationTarget.byteSize += 50e6;
  assert.equal(preview.grainMemorySnapshot().host_headroom_bytes, 350e6);
  preview.acceptGrainMemorySample({ ...reading, hostHeadroomBytes: 0 });
  assert.equal(preview.grainMemorySnapshot().host_headroom_bytes, 0);
  await assert.rejects(preview.reserveDenoiseGpu("prefetch", { strip: 1024 }, null, { reclaim: false, optional: true }),
    error => error.grainReason === "system_reserve");
  assert.equal(preview.gpuAllocator.snapshot().reservedBytes, 0);
  const work = await preview.reserveDenoiseGpu("filtered", { sensor: 1024 }, null, { reclaim: false });
  preview.gpuAllocator.releaseReservation(work);
  assert.equal(await preview.admitGradeMemory("tiled-preview", () => 1024), true);
  assert.equal(await preview.admitGradeMemory("resident", () => 0), true);
  preview.acceptGrainMemorySample({ ...reading, hostHeadroomBytes: 4e9, sampleId: 2 });
  assert.equal(preview.grainMemorySnapshot().app_headroom_bytes, 1.9e9);
});

test("each Deep Clean guide has one private blend while the main picture lives through the draw", async () => {
  const preview = new Preview(null);
  preview.activeRenderCount = 2;
  const releases = [];
  const highIso = { async fit(width, height) {
    return { width, height, byteSize: width * height * 8, dispose: () => releases.push(width) };
  } };
  const selector = { cache: { grain: { gpu: true, highIso } }, controls: {} };
  for (const width of [1285, 1024]) {
    const input = await preview.ensureDenoiseGrainReduced({ width, height: 600 }, 1, () => true, false,
      null, null, null, null, null, selector, { highIsoGuide: width === 1024 });
    input.releaseAfterRender();
  }
  assert.deepEqual(releases, [1024]);
  preview.activeRenderCount = 0;
  preview.flushDeferredDestroy();
  assert.deepEqual(releases, [1024, 1285]);
});
