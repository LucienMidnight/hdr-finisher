// Phase 0 exit gate: "Diagnostic totals agree with allocations in deterministic
// tests." The sibling webgpu-memory-diagnostics suite checks the static logical
// models against approved baselines using hand-built fixtures. This suite instead
// drives the real allocation code paths through a recording GPUDevice stub and
// proves that resourceMemorySnapshot() reports exactly the bytes the renderer
// actually asked the device to create, with destroyed resources removed. It runs
// deterministically on any machine and therefore does not depend on a live
// WebGPU adapter.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const { frontendSource } = require("./frontend-source.js");

// Kept in step with webgpu-preview.js, where 160 and 161 carry the tile origin
// and 166 the Show noise view flag, and 167-174 describe the Clarity map.
const PARAM_COUNT = require("../frontend/gpu-param-layout.js").HDRGpuParamLayout.count;

const BYTES_PER_PIXEL = {
  rgba32float: 16, rg32float: 8,
  rgba16float: 8,
  r32float: 4,
  rg16float: 4,
  r16float: 2,
  r8unorm: 1,
};

function createRecordingDevice() {
  const live = new Map();
  let nextId = 0;
  const ledger = {
    created: [],
    destroyed: [],
    get liveTextureBytes() {
      return [...live.values()]
        .filter((entry) => entry.kind === "texture")
        .reduce((sum, entry) => sum + entry.byteSize, 0);
    },
    get liveBufferBytes() {
      return [...live.values()]
        .filter((entry) => entry.kind === "buffer")
        .reduce((sum, entry) => sum + entry.byteSize, 0);
    },
    get liveBytes() {
      return [...live.values()].reduce((sum, entry) => sum + entry.byteSize, 0);
    },
    bytesCreatedSince(mark) {
      return ledger.created.slice(mark).reduce((sum, entry) => sum + entry.byteSize, 0);
    },
  };

  function register(kind, byteSize, detail) {
    const id = nextId;
    nextId += 1;
    const entry = { id, kind, byteSize, ...detail };
    live.set(id, entry);
    ledger.created.push(entry);
    const handle = {
      __id: id,
      mapState: "unmapped",
      destroy() {
        if (live.delete(id)) ledger.destroyed.push(entry);
      },
    };
    // GPUBuffer exposes `size`; the diagnostics read it for parameter buffers.
    if (kind === "buffer") handle.size = byteSize;
    else Object.assign(handle, detail);
    return handle;
  }

  const device = {
    limits: { maxTextureDimension2D: 16384, maxBufferSize: 2 ** 31 },
    createTexture(descriptor) {
      const width = descriptor.size.width ?? descriptor.size[0];
      const height = descriptor.size.height ?? descriptor.size[1] ?? 1;
      const bytesPerPixel = BYTES_PER_PIXEL[descriptor.format];
      assert.ok(
        bytesPerPixel,
        'test stub does not know the byte size of format "' + descriptor.format + '"',
      );
      const depth = descriptor.size.depthOrArrayLayers ?? descriptor.size[2] ?? 1;
      return register("texture", width * height * depth * bytesPerPixel, {
        width,
        height,
        format: descriptor.format,
      });
    },
    createBuffer(descriptor) {
      return register("buffer", descriptor.size, { size: descriptor.size });
    },
  };

  return { device, ledger };
}

function loadPreviewModule(overrides) {
  const source = frontendSource("webgpu-preview.js");
  // The renderer's halo math is the declared processing-scale contract, which
  // the page loads as its own script. The harness mirrors that script set.
  const graphScaleSource = frontendSource("graph-scale.js");
  const shaderSource = frontendSource("webgpu-shaders.js");
  const allocatorSource = fs.readFileSync(
    path.join(__dirname, "../frontend/gpu-allocator.js"),
    "utf8",
  );
  const budgetSource = fs.readFileSync(
    path.join(__dirname, "../frontend/gpu-budget.js"),
    "utf8",
  );
  const context = vm.createContext({
    window: {},
    performance: { now: () => 1 },
    console,
    GPUTextureUsage: {
      COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16,
    },
    GPUBufferUsage: {
      MAP_READ: 1, MAP_WRITE: 2, COPY_SRC: 4, COPY_DST: 8, UNIFORM: 64,
      STORAGE: 128, QUERY_RESOLVE: 512,
    },
    ...overrides,
  });
  vm.runInContext(graphScaleSource, context);
  vm.runInContext(allocatorSource, context);
  vm.runInContext(budgetSource, context);
  vm.runInContext(frontendSource("hsl-selection-gpu.js"), context);
  vm.runInContext(shaderSource, context);
  vm.runInContext(source, context);
  return { Preview: context.window.HDRWebGPUPreview, Hsl: context.HDRHslSelectionGpu };
}

function createPreview(overrides) {
  const { Preview, Hsl } = loadPreviewModule(overrides);
  const preview = new Preview(null);
  const { device, ledger } = createRecordingDevice();
  preview.device = device;
  // recordAllocation is a no-op unless instrumentation is on.
  preview.instrumentationEnabled = true;
  return { preview, ledger, Hsl };
}

test("a pan releases its previous source before drawing but charges it until submitted copies finish", async () => {
  for (const reader of ["none", "render", "scope", "upload", "pin", "alias"]) {
    const { preview, ledger } = createPreview();
    const allocator = preview.gpuAllocator;
    const current = { sessionId: "s", lane: "hdr", geometrySignature: "{}", sourceIdentity: "src" };
    const region = (x) => {
      const identity = `s:hdr:512:{}:src:region:${x},0,128,64`;
      const entry = { ...current, ...cacheTexture(preview, 128, 64), identity, regionTransport: true };
      preview.proxies.set(identity, entry);
      return entry;
    };
    const old = region(0);
    const next = region(64);
    let finish;
    const done = new Promise(resolve => { finish = resolve; });
    preview.device.queue = { onSubmittedWorkDone: () => done };
    preview.activeRenderCount = reader === "render" ? 2 : 1;
    if (reader === "scope") preview.activeScopeCount = 1;
    if (reader === "upload") preview.proxyInflight.set("other", {});
    if (reader === "alias") preview.aliasSourceProxy(old, "sdr", "job:sdr:source");
    const pin = reader === "pin" && allocator.pin(old.allocatorEntry);
    preview.evictStaleProxies({ ...current, keep: next.identity });
    assert.equal(ledger.liveBytes, next.byteSize + (reader === "none" ? 0 : old.byteSize), reader);
    assert.equal(allocator.usedBytes(), next.byteSize + old.byteSize, reader);
    assert.equal(preview.proxies.get(next.identity), next);
    if (pin) allocator.unpin(pin);
    preview.proxyInflight.clear();
    preview.activeScopeCount = 0;
    while (preview.activeRenderCount) preview.finishActiveRender();
    await Promise.resolve();
    assert.equal(ledger.liveBytes, next.byteSize, reader);
    assert.equal(allocator.snapshot().pendingRetireBytes, old.byteSize, reader);
    finish();
    await Promise.resolve();
    assert.equal(allocator.usedBytes(), next.byteSize, reader);
  }
});

test("delivery source alias shares the charge and pin, not texture ownership", () => {
  for (const removeAliasFirst of [true, false]) {
    const { preview } = createPreview();
    const allocator = preview.gpuAllocator;
    allocator.setBudget(1024);
    let destroyed = 0;
    const texture = { destroy() { destroyed += 1; } };
    const hdr = { identity: "job:hdr:source", lane: "hdr", texture, byteSize: 256 };
    preview.proxies.set(hdr.identity, hdr);
    const sdr = preview.aliasSourceProxy(hdr, "sdr", "job:sdr:source");
    assert.equal(preview.proxies.get(sdr.identity).texture, texture);
    assert.equal(allocator.usedBytes(), 256);
    assert.equal(sdr.allocatorEntry, hdr.allocatorEntry);

    const pin = allocator.pin(sdr.allocatorEntry);
    allocator.setBudget(0);
    assert.equal(allocator.usedBytes(), 256);
    assert.equal(destroyed, 0);
    allocator.unpin(pin);

    if (removeAliasFirst) {
      preview.evictGpuCacheEntry("source-proxy", sdr.identity);
      assert.equal(allocator.usedBytes(), 256);
      assert.equal(preview.proxies.get(hdr.identity).texture, texture);
      assert.equal(destroyed, 0);
    }
    allocator.enforceBudget();
    assert.equal(preview.proxies.size, 0);
    assert.equal(allocator.usedBytes(), 0);
    assert.equal(destroyed, 1);
  }
});

test("grading residency reports the four core textures the device actually created", () => {
  const { preview, ledger } = createPreview();
  const canvas = {};

  preview.ensureIntermediate(canvas, 640, 480, false, false);

  const fullSizeTextures = ledger.created.filter(
    (entry) => entry.kind === "texture" && entry.width === 640 && entry.height === 480,
  );
  // The historic diagnostic counted three grading textures while
  // ensureIntermediate allocated four (Base, Film, Finish, Local).
  assert.equal(fullSizeTextures.length, 4);

  const resources = preview.diagnosticsSnapshot().resources;
  assert.equal(resources.memory.resident.categories.gradingCoreBytes, ledger.liveTextureBytes);
  assert.equal(resources.memory.resident.categories.gradingCoreBytes, 640 * 480 * 8 * 4);
  assert.equal(resources.gradingIntermediateBytes, ledger.liveTextureBytes);
});

test("session reset destroys the finished Direct texture as well as its companions", () => {
  const { preview, ledger } = createPreview();
  preview.ensureIntermediate({}, 640, 480, true, true, true);
  preview.activeRenderCount = 1;
  preview.resetSession("next");
  assert.equal(preview.intermediates.size, 0);
  assert.ok(ledger.liveBytes > 0, "the old encoder can still own the texture");
  preview.finishActiveRender();
  assert.equal(ledger.liveBytes, 0);
  assert.equal(ledger.destroyed.length, ledger.created.length);
});

test("tile graph allocation failure rolls back partial textures and keeps the previous graph", () => {
  const { preview, ledger } = createPreview();
  const graph = preview.ensureTileGraph(64, 64, "rgba16float", "rgba16float");
  const bytes = ledger.liveBytes;
  const allocate = preview.device.createTexture;
  let attempts = 0;
  preview.device.createTexture = descriptor => {
    if (++attempts === 8) throw Error("GPU allocation refused");
    return allocate(descriptor);
  };
  assert.equal(preview.ensureTileGraph(128, 128, "rgba16float", "rgba16float", true, true), null);
  assert.equal(attempts, 8);
  assert.equal(preview.tileGraph, graph);
  assert.equal(ledger.liveBytes, bytes);
  assert.equal(ledger.destroyed.length, 7);
  assert.equal(preview.gpuAllocator.usedBytes(), bytes);
});

test("resident total equals live device bytes across detail, spatial, scope, and parameter allocations", () => {
  const { preview, ledger } = createPreview();
  const canvas = {};

  preview.ensureIntermediate(canvas, 640, 480, true, true);
  preview.ensureStorageBuffers(PARAM_COUNT * 4, 1024 * 4);
  const scope = preview.acquireScopeResource(256, 256);
  assert.ok(scope);

  const memory = preview.diagnosticsSnapshot().resources.memory;
  assert.equal(memory.resident.totalBytes, ledger.liveBytes);

  const categories = memory.resident.categories;
  assert.equal(categories.gradingCoreBytes, 640 * 480 * 8 * 4);
  assert.equal(categories.gradingDetailBytes, 640 * 480 * 8 * 2);
  // A frame under 2048 px runs its spatial stage at full resolution.
  assert.equal(categories.gradingSpatialBytes, 640 * 480 * 8 * 2);
  assert.equal(categories.parameterBufferBytes, PARAM_COUNT * 4 + 1024 * 4);
  // The scope pool reports its texture, its row-aligned read buffer, and its
  // parameter buffer as one byte size, so it covers every scope-owned buffer.
  assert.equal(
    categories.scopeBytes,
    256 * 256 * 8 + Math.ceil((256 * 8) / 256) * 256 * 256 + PARAM_COUNT * 4,
  );
  assert.equal(
    Object.values(categories).reduce((sum, value) => sum + value, 0),
    memory.resident.totalBytes,
  );
});

test("a resize destroys the previous graph and residency follows the live device set", () => {
  const { preview, ledger } = createPreview();
  const canvas = {};

  preview.ensureIntermediate(canvas, 640, 480, true, true);
  const beforeResize = preview.diagnosticsSnapshot().resources.memory.resident.totalBytes;
  assert.equal(beforeResize, ledger.liveBytes);

  preview.ensureIntermediate(canvas, 320, 240, true, true);

  assert.equal(ledger.destroyed.length, 8);
  const afterResize = preview.diagnosticsSnapshot().resources.memory.resident.totalBytes;
  assert.equal(afterResize, ledger.liveBytes);
  assert.equal(
    afterResize,
    320 * 240 * 8 * 6 + 320 * 240 * 8 * 2,
  );
});

test("the recordAllocation ledger matches the bytes each call asked the device to create", () => {
  const { preview, ledger } = createPreview();
  const canvas = {};

  const beforeBase = ledger.created.length;
  preview.ensureIntermediate(canvas, 800, 600, false, false);
  const baseAllocation = preview.performanceMetrics.allocations.at(-1);
  assert.equal(baseAllocation.kind, "grading-intermediates");
  assert.equal(baseAllocation.bytes, ledger.bytesCreatedSince(beforeBase));

  const beforeDetail = ledger.created.length;
  preview.ensureIntermediate(canvas, 800, 600, false, true);
  const detailAllocation = preview.performanceMetrics.allocations.at(-1);
  assert.equal(detailAllocation.kind, "grading-detail-intermediates");
  assert.equal(detailAllocation.bytes, ledger.bytesCreatedSince(beforeDetail));

  const beforeSpatial = ledger.created.length;
  preview.ensureIntermediate(canvas, 800, 600, true, true);
  const spatialAllocation = preview.performanceMetrics.allocations.at(-1);
  assert.equal(spatialAllocation.kind, "grading-spatial-intermediates");
  assert.equal(spatialAllocation.bytes, ledger.bytesCreatedSince(beforeSpatial));

  const beforeScope = ledger.created.length;
  preview.acquireScopeResource(320, 200);
  const scopeAllocation = preview.performanceMetrics.allocations.at(-1);
  assert.equal(scopeAllocation.kind, "scope");
  assert.equal(scopeAllocation.bytes, ledger.bytesCreatedSince(beforeScope));

  assert.equal(preview.diagnosticsSnapshot().resources.memory.resident.totalBytes, ledger.liveBytes);
});

test("the planned model for the resident graph agrees with the measured grading categories", () => {
  const { preview } = createPreview();
  const canvas = {};

  preview.ensureIntermediate(canvas, 1024, 1024, true, true);

  const memory = preview.diagnosticsSnapshot().resources.memory;
  const planned = memory.planned;
  assert.ok(planned);
  assert.equal(planned.width, 1024);
  assert.equal(planned.height, 1024);
  assert.equal(planned.categories.gradingBytes, memory.resident.categories.gradingCoreBytes);
  assert.equal(planned.categories.detailBytes, memory.resident.categories.gradingDetailBytes);
  assert.equal(planned.categories.spatialBytes, memory.resident.categories.gradingSpatialBytes);
  // No presentation has been recorded, so peak carries no retained overlap yet.
  assert.equal(memory.retainedPresentationOverlapBytes, 0);
  assert.equal(memory.peakLogicalBytes, memory.resident.totalBytes);
});

function cacheTexture(preview, width, height) {
  return {
    texture: preview.device.createTexture({
      size: { width, height }, format: "rgba16float", usage: 1,
    }),
    width,
    height,
    byteSize: width * height * 8,
  };
}

test("every cache map registers through the allocator, so a set is an allocation", () => {
  const { preview } = createPreview();
  preview.detailBandTiles.set("detail:1", cacheTexture(preview, 32, 16));
  preview.maskTiles.set("mask:1", cacheTexture(preview, 16, 16));
  preview.sceneLuminance.set("scene:1", cacheTexture(preview, 64, 8));
  preview.localMasks.set("local:1", cacheTexture(preview, 8, 8));
  preview.proxies.set("session:hdr:1600:{}:source", cacheTexture(preview, 96, 24));

  const snapshot = preview.gpuAllocator.snapshot();
  assert.equal(snapshot.byKind["detail-band-tile"].bytes, 32 * 16 * 8);
  assert.equal(snapshot.byKind["mask-tile"].bytes, 16 * 16 * 8);
  assert.equal(snapshot.byKind["scene-luminance"].bytes, 64 * 8 * 8);
  assert.equal(snapshot.byKind["local-mask"].bytes, 8 * 8 * 8);
  assert.equal(snapshot.byKind["source-proxy"].bytes, 96 * 24 * 8);
  assert.equal(snapshot.registeredBytes, (32 * 16 + 16 * 16 + 64 * 8 + 8 * 8 + 96 * 24) * 8);

  for (const map of [preview.detailBandTiles, preview.maskTiles, preview.sceneLuminance,
    preview.localMasks, preview.proxies]) {
    for (const entry of map.values()) {
      assert.ok(entry.allocatorEntry, "every cache entry must carry its registration");
    }
  }
  // Deleting through the map releases the registration with it.
  preview.maskTiles.delete("mask:1");
  assert.equal(preview.gpuAllocator.snapshot().byKind["mask-tile"], undefined);
});

test("a Detail band hit refreshes cache order without re-registering its texture", () => {
  const { preview, ledger } = createPreview();
  const band = cacheTexture(preview, 16, 16);
  preview.detailBandTiles.set("older", band);
  preview.detailBandTiles.set("newer", cacheTexture(preview, 16, 16));
  const registration = band.allocatorEntry;
  preview.gpuAllocator.pin(registration);
  const before = ledger.liveBytes;
  assert.equal(preview.detailBandTile("older", 16, 16, "global", "global").hit, true);
  assert.deepEqual([...preview.detailBandTiles.keys()], ["newer", "older"]);
  assert.equal(band.allocatorEntry, registration);
  assert.equal([...preview.gpuAllocator.entries.values()].at(-1), registration);
  assert.equal(registration.pins, 1);
  assert.equal(preview.gpuAllocator.usedBytes(), before);
});

test("luminance refinement scratch growth and release update registered device bytes", () => {
  const { preview, ledger } = createPreview();
  const entry = cacheTexture(preview, 32, 16);
  entry.width = 32;
  entry.height = 16;
  preview.localMasks.set("luma", entry);
  const before = ledger.liveBytes;
  preview.lumaFeatherScratch(entry, 2);
  assert.ok(ledger.liveBytes > before);
  assert.equal(preview.gpuAllocator.usedBytes(), ledger.liveBytes);
  preview.releaseLumaFeatherScratch(entry);
  assert.equal(ledger.liveBytes, before);
  assert.equal(preview.gpuAllocator.usedBytes(), before);
});

test("growing a retained mask enforces pressure without evicting the value being refined", () => {
  const { preview } = createPreview();
  const old = cacheTexture(preview, 8, 8);
  const growing = cacheTexture(preview, 8, 8);
  preview.localMasks.set("old", old);
  preview.localMasks.set("growing", growing);
  preview.gpuAllocator.setBudget(1024);
  growing.byteSize = 900;
  preview.retainLocalMask(growing, 1600);
  assert.equal(preview.localMasks.has("old"), false);
  assert.equal(preview.localMasks.get("growing"), growing);
  assert.equal(preview.gpuAllocator.usedBytes(), 900);
});

test("budget pressure evicts the global LRU across cache kinds, through each entry's release", () => {
  const { preview, ledger } = createPreview();
  preview.detailBandTiles.set("detail:lru", cacheTexture(preview, 24, 24));
  preview.maskTiles.set("mask:lru", cacheTexture(preview, 24, 24));
  assert.equal(preview.gpuAllocator.usedBytes(), 2 * 24 * 24 * 8);

  preview.gpuAllocator.setBudget(24 * 24 * 8);
  // The detail tile was registered first, so it is the LRU victim; the mask
  // tile survives, and the victim's texture is destroyed through its owner.
  assert.equal(preview.detailBandTiles.size, 0);
  assert.equal(preview.maskTiles.size, 1);
  assert.equal(preview.gpuAllocator.evictions, 1);
  assert.equal(preview.gpuAllocator.usedBytes(), 24 * 24 * 8);
  assert.equal(ledger.destroyed.length >= 1, true);
  assert.ok(preview.maskTiles.get("mask:lru").allocatorEntry);
});

test("evicted textures stay charged through the active encoder and the owning queue fence", async () => {
  const { preview, ledger } = createPreview();
  let finish;
  preview.device.queue = { onSubmittedWorkDone: () => new Promise(resolve => { finish = resolve; }) };
  const retiring = cacheTexture(preview, 8, 8);
  const warm = cacheTexture(preview, 8, 8);
  let destroys = 0;
  const destroy = retiring.texture.destroy;
  retiring.texture.destroy = () => { destroys++; destroy(); };
  preview.denoiseTiles.set("retiring", retiring);
  preview.maskTiles.set("warm", warm);
  preview.activeRenderCount = 1;
  preview.gpuAllocator.setBudget(warm.byteSize);
  assert.equal(preview.denoiseTiles.has("retiring"), false);
  assert.equal(preview.maskTiles.has("warm"), true);
  assert.equal(preview.gpuAllocator.usedBytes(), ledger.liveBytes);
  assert.equal(preview.resourceMemorySnapshot().transient.totalBytes, retiring.byteSize);
  assert.equal(destroys, 0);
  preview.evictGpuCacheEntry("denoise-tile", "retiring");
  // Independent fixture: exercise the retirement fence, not the idle trim.
  preview.scheduleTileCacheTrim = () => {};
  preview.finishActiveRender();
  await Promise.resolve();
  assert.equal(destroys, 1);
  assert.equal(preview.gpuAllocator.snapshot().pendingRetireBytes, retiring.byteSize);
  finish();
  await Promise.resolve();
  assert.equal(preview.resourceMemorySnapshot().transient.totalBytes, 0);
  assert.equal(preview.gpuAllocator.usedBytes(), ledger.liveBytes);
  assert.equal(destroys, 1);
});

test("committed bypass retires Detail, Film and Global Feather but keeps accepted pixels and hue masks", () => {
  const { preview, ledger, Hsl } = createPreview();
  const canvas = {};
  const direct = preview.ensureIntermediate(canvas, 320, 160, true, true, true);
  const tiled = preview.ensureTileGraph(64, 64, "rgba16float", "rgba16float");
  const accepted = preview.lastPresentedFrame = { completion: "accepted" };
  preview.scopeSources.set(canvas, { spatialTexture: direct.finishTexture });
  preview.hslSelectionTemplate = new Hsl(preview.device);
  const map = preview.hslFrameMap = {
    texture: preview.device.createTexture({ size: [16, 16], format: "r32float" }), byteSize: 16 * 16 * 4,
  };
  map.allocatorEntry = preview.gpuAllocator.register({ kind: "hsl-frame-map", bytes: map.byteSize });
  const hueMask = preview.acquireHslSelection(Hsl.capacity(32, 32, 2, 4), true);
  hueMask.engine.ensure(32, 32, 2, 4);
  preview.finishHslSelection(hueMask);
  const bytesBefore = ledger.liveBytes;
  assert.equal(preview.resourceMemorySnapshot().resident.totalBytes, bytesBefore);
  assert.equal(preview.gpuAllocator.snapshot().byKind["hsl-selection"].bytes, hueMask.engine.bytes());

  preview.activeRenderCount = 1;
  preview.retireInactiveGradeScratch({ detail: false, clarity: false, spatial: false, hsl: true }, () => true);
  assert.equal(ledger.liveBytes, bytesBefore);
  preview.finishActiveRender();
  assert.equal(preview.hslMaskEngine, hueMask);
  assert.equal(preview.hslFrameMap, null);
  assert.ok(direct.detailATexture, "local Detail is still using the pair");

  preview.retireInactiveGradeScratch({ detail: true, clarity: true, spatial: true, hsl: true }, () => true);
  assert.equal(direct.detailATexture, null);
  assert.equal(direct.spatialATexture, null);
  assert.equal(tiled.detailScratchTexture, null);
  assert.equal(preview.lastPresentedFrame, accepted);
  assert.equal(preview.gpuAllocator.snapshot().byKind["hsl-selection"].bytes, hueMask.engine.bytes());
  assert.equal(preview.resourceMemorySnapshot().resident.totalBytes, ledger.liveBytes);
});

test("calibrated Auto lowers the budget, adopts the allocator, and reports its source", () => {
  const { preview } = createPreview();
  preview.adapterInfo = {
    fallback: true, description: "software", vendor: "sw",
    limits: { maxBufferSize: 256 * 1024 * 1024, maxTextureDimension2D: 16384 },
  };
  const budget = preview.calibrateGpuBudget();
  assert.ok(budget);
  assert.equal(budget.budgetBytes, 512 * 1024 * 1024);
  assert.equal(budget.source, "software-adapter");
  assert.equal(preview.memoryBudgetBytes(), 512 * 1024 * 1024);
  assert.equal(preview.gpuAllocator.budgetBytes, 512 * 1024 * 1024);
  assert.equal(preview.diagnosticsSnapshot().resources.budget.calibration.source, "software-adapter");
});

test("an explicit budget setting outranks the calibration, and Auto returns to it", () => {
  const { preview } = createPreview();
  preview.adapterInfo = {
    fallback: true, description: "software", vendor: "sw",
    limits: { maxBufferSize: 256 * 1024 * 1024, maxTextureDimension2D: 16384 },
  };
  preview.calibrateGpuBudget();
  assert.equal(preview.setMemoryBudget(4), 4 * 1024 * 1024 * 1024);
  assert.equal(preview.gpuAllocator.budgetBytes, 4 * 1024 * 1024 * 1024);
  assert.equal(preview.setMemoryBudget("auto"), 512 * 1024 * 1024);
  assert.equal(preview.gpuAllocator.budgetBytes, 512 * 1024 * 1024);
});

test("a failed allocation probe downgrades Auto before a single preview is planned", () => {
  const { preview } = createPreview();
  preview.adapterInfo = {
    fallback: false, description: "full", vendor: "vendor",
    limits: { maxBufferSize: 256 * 1024 * 1024, maxTextureDimension2D: 16384 },
  };
  preview.probeGpuAllocation = () => false;
  const budget = preview.calibrateGpuBudget();
  assert.equal(budget.budgetBytes, 1024 * 1024 * 1024);
  assert.equal(budget.source, "probe-downgrade");
  assert.equal(preview.memoryBudgetBytes(), 1024 * 1024 * 1024);
  assert.equal(preview.gpuAllocator.budgetBytes, 1024 * 1024 * 1024);
});

test("the tiled working graph and the retained presentation are pinned reservations", () => {
  const { preview } = createPreview();
  const graph = preview.ensureTileGraph(64, 32, "rgba16float", "rgba16float", false, false);
  const target = preview.ensurePresentationTarget(64, 32, "rgba16float");
  assert.ok(graph);
  assert.ok(target);

  preview.gpuAllocator.setBudget(1);
  assert.ok(preview.gpuAllocator.entries.has(graph.allocatorEntry.id), "the tile graph must not be evicted");
  assert.ok(preview.gpuAllocator.entries.has(target.allocatorEntry.id), "the retained frame must not be evicted");
  assert.equal(preview.gpuAllocator.snapshot().overBudgetBytes > 0, true);
  assert.equal(preview.gpuAllocator.evictions, 0);

  const graphEntryId = graph.allocatorEntry.id;
  preview.destroyTileGraph();
  assert.equal(preview.gpuAllocator.entries.has(graphEntryId), false);
});

test("the full-precision Detail plane is charged to the tile graph until it retires", () => {
  const { preview, ledger } = createPreview();
  const graph = preview.ensureTileGraph(128, 64, "rgba16float", "rgba16float", false, false, 4, false, true, true);
  assert.equal(graph.detailLogLumaTexture.format, "r32float");
  assert.equal(preview.gpuAllocator.usedBytes(), 128 * 64 * (7 * 8 + 4));
  assert.equal(graph.byteSize, ledger.liveTextureBytes);
  preview.destroyTileGraph("tileGraph", true);
  assert.equal(ledger.liveTextureBytes, 0);
  assert.equal(preview.gpuAllocator.usedBytes(), 0);
});

test("a detected card raises Auto to half its video memory, and a manual limit still wins", () => {
  const GIB = 1024 * 1024 * 1024;
  const { preview } = createPreview();
  preview.adapterInfo = {
    fallback: false, description: "lovelace", vendor: "nvidia",
    limits: { maxBufferSize: 2 * GIB, maxTextureDimension2D: 16384 },
  };
  preview.probeGpuAllocation = () => true;
  preview.setDetectedVideoMemory({ bytes: 12 * GIB, device: "NVIDIA GeForce RTX 4070 Ti" });
  assert.equal(preview.gpuBudget.source, "detected-vram");
  assert.equal(preview.memoryBudgetBytes(), 6 * GIB);
  assert.equal(preview.gpuAllocator.budgetBytes, 6 * GIB);
  // Admission plans against the calibrated Auto, not the 2 GiB fallback.
  assert.equal(preview.planRender(7968, 5320).budgetBytes, 6 * GIB);
  assert.equal(preview.minimumExecutionDecision(7968, 5320) !== null, true);
  // A lower manual limit overrides Auto, and returning to Auto restores it.
  assert.equal(preview.setMemoryBudget(1), GIB);
  assert.equal(preview.setMemoryBudget("auto"), 6 * GIB);
});

test("releasing a private Grade surface charges its graph and swap through the queue fence", async () => {
  const { preview, ledger } = createPreview();
  const fence = Promise.withResolvers();
  preview.device.queue = { onSubmittedWorkDone: () => fence.promise };
  const canvas = { width: 320, height: 240 };
  const graph = preview.ensureIntermediate(canvas, canvas.width, canvas.height, true, true, true);
  graph.compositeParamBuffer = preview.device.createBuffer({ size: 1024 });
  preview.noteGradeCanvasSwap(canvas, "rgba16float");
  const bytes = preview.gradeCanvasSwapBytes() + ledger.liveBytes;
  preview.scopeSources.set(canvas, graph);
  preview.activeScopeCount = 1;
  preview.releaseGradeGrainSurface(canvas);
  assert.equal(preview.scopeSources.has(canvas), false);
  assert.equal(preview.intermediates.has(canvas), false);
  assert.equal(preview.pendingGpuRetireBytes, bytes);
  assert.ok(ledger.liveBytes > 0);
  preview.activeScopeCount = 0;
  preview.flushDeferredDestroy();
  assert.equal(ledger.liveBytes, 0);
  assert.equal(preview.pendingGpuRetireBytes, bytes);
  await Promise.resolve();
  fence.resolve();
  await Promise.resolve();
  assert.equal(preview.pendingGpuRetireBytes, 0);
});

test("the live scope borrows only an automatic peak, preferring an exact cache hit", () => {
  const { preview } = createPreview();
  const { indices: p, count } = require("../frontend/gpu-param-layout.js").HDRGpuParamLayout;
  const params = new Float32Array(count);
  params[p.HIGHLIGHT_MODE] = 1;
  params[p.HIGHLIGHT_ANCHOR] = 3;
  const source = { sessionId: "photo", sourceIdentity: "source" };
  const hdr = { highlight_compression_peak_measurement: "manual" };
  const borrow = () => preview.borrowHighlightAnchor(preview.highlightAnchorRequest("hdr", { hdr }, source, params),
    "hdr", source, params);
  let borrowed = 0;
  preview.carriedHighlightAnchor = () => { borrowed++; return 9; };
  assert.equal(borrow(), 3);
  hdr.highlight_compression_peak_measurement = "maximum";
  const anchor = preview.highlightAnchorRequest("hdr", { hdr }, source, params);
  assert.equal(borrow(), 9);
  preview.peakReductionCache.set(anchor.key, 7);
  assert.equal(borrow(), 7);
  params[p.HIGHLIGHT_MODE] = 0;
  assert.equal(borrow(), 3);
  assert.equal(borrowed, 1);
});

test("idle cleanup starts after live scope readback and reset or rebuild invalidates old work", async () => {
  let next = 0;
  const timers = new Map();
  const { preview } = createPreview({
    document: { createElement: () => ({}) },
    setTimeout: (fn, delay) => { assert.equal(delay, 1000); timers.set(++next, fn); return next; },
    clearTimeout: id => timers.delete(id),
  });
  preview.sessionId = "photo";
  preview.initialize = async () => true;
  preview.liveScopeSource = () => ({});
  const start = read => preview.renderLiveScopeProxy("photo", "hdr", {}, null, 384, [], 0, 203, null,
    { isCurrent: () => true, canRender: () => true }, read);
  const canvasResult = () => ({ canvas: preview.liveScopeAnalysisCanvas });
  preview.renderScopeProxyFrame = async () => canvasResult();
  assert.equal(await start(() => "warm"), "warm");
  assert.equal(timers.size, 1);

  const render = Promise.withResolvers(), readStarted = Promise.withResolvers(), readback = Promise.withResolvers();
  preview.renderScopeProxyFrame = () => render.promise;
  const flight = start((_rendered, isCurrent) => { readStarted.resolve(isCurrent); return readback.promise; });
  assert.equal(timers.size, 0, "the previous idle timer cannot outlive a new draw");
  render.resolve(canvasResult());
  const isCurrent = await readStarted.promise;
  assert.equal(timers.size, 0, "no timeout during readback");
  assert.equal(await start(() => assert.fail("live work must not overlap")), null);
  const originalKey = "photo:hdr:384:source";
  const liveKey = originalKey + ":analysis:live-scope";
  preview.proxies.set(originalKey, { texture: { destroy() {} } });
  preview.proxies.set(liveKey, { texture: { destroy() {} } });
  let retired = 0;
  preview.hslMaskEngine = { attached: true, engine: { destroy: () => retired++ } };

  preview.resetSession("photo");
  assert.equal(preview.liveScopeAnalysisCanvas, null);
  assert.equal(isCurrent(), false);
  assert.equal(retired, 1);
  readback.resolve("stale");
  assert.equal(await flight, null);
  assert.equal(timers.size, 0, "an old completion must not rearm");

  preview.renderScopeProxyFrame = async () => canvasResult();
  assert.equal(await start(() => "new"), "new");
  preview.proxies.set(originalKey, { texture: { destroy() {} } });
  preview.proxies.set(liveKey, { texture: { destroy() {} } });
  timers.values().next().value();
  assert.equal(timers.size, 0);
  assert.equal(preview.proxies.has(originalKey), true);
  assert.equal(preview.proxies.has(liveKey), false);
  assert.equal(preview.liveScopeAnalysisCanvas, null);

  assert.equal(await start(() => "again"), "again");
  assert.equal(timers.size, 1);
  assert.equal(await preview.rebuild(), true);
  assert.equal(timers.size, 0);
  assert.equal(preview.liveScopeAnalysisCanvas, null);
});

test("ordinary mask loaders skip the private live scope dimensions", async () => {
  const { preview } = createPreview();
  const live = { identity: "photo:hdr:384:{}:source:analysis:live-scope",
    sessionId: "photo", geometrySignature: "{}", longEdge: 384, width: 384, height: 257 };
  const normal = { ...live, identity: "photo:hdr:384:{}:source", height: 256 };
  preview.proxies.set(live.identity, live);
  preview.proxies.set(normal.identity, normal);
  const canRead = () => true;
  preview.resamplePlan = () => ({ width: 384, height: 256 });
  preview.loadGpuResampledMask = (...args) => args[4].height;
  assert.equal(await preview.loadGpuResampledLeaf("photo", {}, 384, "{}", canRead), 256);
  const heights = [];
  preview.analyticMaskFrame = (_id, _edge, _geometry, _width, height) => { heights.push(height); return null; };
  preview.loadGpuAnalyticLeaf("photo", {}, 384, "{}", canRead);
  preview.loadGpuAnalyticLeaf("photo", {}, 384, "{}", canRead, live);
  assert.deepEqual(heights, [256, 257], "only the live caller may opt in to the live dimensions");
});

test("compact native denoise zoom keeps the Fit placeholder and charges released scratch through its fence", async () => {
  const { preview, ledger } = createPreview();
  const canvas = {};
  const graph = preview.ensureIntermediate(canvas, 640, 480, true, true, true);
  const original = ledger.liveTextureBytes;
  const finish = graph.finishTexture;
  preview.placeholderSource = {canvas, sessionId:"photo", lane:"hdr", geometrySignature:"crop",
    intermediate:graph, texture:finish};
  preview.grainMemorySample = {compactGrainFit:true};
  const fence = Promise.withResolvers();
  preview.device.queue = { onSubmittedWorkDone: () => fence.promise };
  for (const [renders, scopes, compact] of [[1,1,true],[2,0,true],[1,0,false]]) {
    preview.activeRenderCount = renders;
    preview.activeScopeCount = scopes;
    preview.grainMemorySample.compactGrainFit = compact;
    preview.retainDenoiseFitPicture(canvas);
    assert.equal(ledger.liveTextureBytes, original);
  }
  preview.grainMemorySample.compactGrainFit = true;
  preview.retainDenoiseFitPicture(canvas);
  preview.retainDenoiseFitPicture(canvas);
  assert.equal(preview.placeholderFor(canvas,"photo","hdr","crop"), finish);
  assert.equal(preview.placeholderFor(canvas,"photo","hdr","other"), null);
  assert.equal(ledger.liveTextureBytes,640*480*8);
  assert.equal(preview.pendingGpuRetireBytes, original-ledger.liveTextureBytes);
  const snapshot = preview.diagnosticsSnapshot().resources;
  assert.equal(snapshot.gradingIntermediateBytes,ledger.liveTextureBytes);
  assert.equal(snapshot.memory.resident.categories.gradingCoreBytes,ledger.liveTextureBytes);
  fence.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(preview.pendingGpuRetireBytes,0);
  const restored = preview.ensureIntermediate(canvas,640,480,true,true,true);
  assert.equal(restored.finishTexture,finish);
  assert.equal(ledger.liveTextureBytes,original);
  assert.ok(restored.baseTexture && restored.filmTexture && restored.localTexture);
});

test("a failed Fit scratch rebuild leaves the finished picture usable for the next draw", () => {
  const { preview, ledger } = createPreview();
  const canvas = {};
  const graph = preview.ensureIntermediate(canvas, 640, 480, true, true, true);
  const finish = graph.finishTexture;
  preview.placeholderSource = { canvas, sessionId: "photo", lane: "hdr", geometrySignature: "crop",
    intermediate: graph, texture: finish };
  preview.grainMemorySample = { compactGrainFit: true };
  preview.activeRenderCount = 1;
  preview.retainDenoiseFitPicture(canvas);

  const create = preview.device.createTexture;
  let attempts = 0;
  preview.device.createTexture = descriptor => {
    if (++attempts === 4) throw new Error("device allocation failed");
    return create(descriptor);
  };
  assert.equal(preview.ensureIntermediate(canvas, 640, 480, true, true, true), null);
  assert.equal(ledger.liveTextureBytes, 640 * 480 * 8);
  assert.equal(preview.placeholderFor(canvas, "photo", "hdr", "crop"), finish);
  preview.device.createTexture = create;
  const restored = preview.ensureIntermediate(canvas, 640, 480);
  assert.equal(restored.finishTexture, finish);
  assert.equal(ledger.liveTextureBytes, 4 * 640 * 480 * 8);
});
