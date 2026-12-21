const assert = require("node:assert/strict");
const test = require("node:test");
const HDRGrainRoute = require("../frontend/grain-route");
const { HDRViewportRequest } = require("../frontend/viewport-request");
const { Failures, failureReason, describe, headroom } = HDRGrainRoute;

const vm = require("node:vm");
const { declarations, frontendSource } = require("./frontend-source");
const device = {}, rebuilt = {};
const snapshot = { budget_bytes: 1000, resident_bytes: 850, allocator_bytes: 830, requested_bytes: 100 };

test("the help line appears only when the slower CPU route is used or the method cannot run", () => {
  const route = (frame, extra = {}) => describe({ method: "clean_grain", enabled: true, frame, ...extra });
  assert.deepEqual(route({ route: "gpu" }), { message: "" });
  assert.deepEqual(route({ route: "gpu", reduced: true }), { message: "" });
  assert.deepEqual(route(null, { enabled: false }), { message: "" });
  assert.deepEqual(route({ route: "gpu" }, { original: true }), { message: "" });
  assert.deepEqual(route(null), { message: "" });
  assert.match(route(null, { cpuBusy: true }).message, /on the CPU/);
  assert.match(route({ route: "gpu" }, { cpuBusy: true }).message, /on the CPU/);
  assert.equal(route(null, { unavailable: "Denoise is unavailable for this source." }).message,
    "Denoise is unavailable for this source.");
  assert.equal(route(null, { method: "standard" }), null);
  const memory = route({ route: "cpu", reason: "gpu_budget_exceeded" }, { canRetry: true });
  assert.deepEqual(memory, { message: "Clean Grain is using the slower CPU because graphics memory was short. "
    + "Export is unchanged.", action: "Retry on GPU" });
  const reduced = route({ route: "cpu", reason: "gpu_unavailable", reduced: true, reducedEdge: 4096 });
  assert.match(reduced.message, /Preview limited to 4,096 px\. Export is full size/);
  const forced = route({ route: "cpu", reason: "gpu_grain_not_selected" });
  assert.equal(forced.action, null);
  assert.match(forced.message, /GPU Denoise is turned off/);
});

test("CPU activity appears after two seconds and clears when the request completes", async () => {
  let elapsed, finish;
  const state = {
    currentView: "hdr", session: { session_id: "photo" },
    denoise: { enabled: true, controls: { method: "clean_grain" } },
    denoiseRuntime: { hdr: {} },
  };
  const els = { denoiseRouteAction: {}, denoiseStatus: {} };
  const context = vm.createContext({ HDRGrainRoute, state, els, geometrySignature: () => "{}",
    window: { setTimeout: (fn, ms) => { assert.equal(ms, 2000); elapsed = fn; }, clearTimeout() {} },
  });
  vm.runInContext(declarations("currentGrainFrame", "renderDenoiseRoute", "trackGrainCpuWork"), context);
  context.renderDenoiseRoute();
  const before = els.denoiseStatus.textContent;
  const work = context.trackGrainCpuWork("hdr", "clean_grain", () => new Promise(resolve => { finish = resolve; }));
  assert.equal(els.denoiseStatus.textContent, before);
  elapsed();
  assert.match(els.denoiseStatus.textContent, /on the CPU/);
  finish();
  await work;
  assert.equal(els.denoiseStatus.textContent, before);
});

test("the offered action checks GPU recovery", async () => {
  const calls = [];
  const state = {
    currentView: "hdr", session: { session_id: "photo" },
    denoise: { enabled: true, controls: { method: "clean_grain" } },
    denoiseRuntime: { hdr: {} }, gpuPreview: { grainFailureCanRun: () => false },
    acceptedPresentation: { lane: "hdr", geometrySignature: "{}", grainRoute: {
      method: "clean_grain", sessionId: "photo", route: "cpu", key: "source", reason: "device_lost",
    } },
  };
  const els = { denoiseRouteAction: { hidden: false, textContent: "Retry on GPU" } };
  const context = vm.createContext({ state, els, geometrySignature: () => "{}", renderDenoiseRoute() {},
    recalculateDenoise: lane => calls.push(lane), commitDenoiseControl: (...args) => calls.push(args),
  });
  vm.runInContext(declarations("currentGrainFrame", "runDenoiseRouteAction"), context);
  await context.runDenoiseRouteAction();
  assert.deepEqual(calls, []);
  assert.match(state.acceptedPresentation.grainRoute.retryNote, /still busy/);
  state.gpuPreview.grainFailureCanRun = () => true;
  await context.runDenoiseRouteAction();
  assert.deepEqual(calls, ["hdr"]);
});

test("budget denial waits until the actual request fits, then grants one retry", () => {
  const failures = new Failures();
  failures.record("photo", "gpu_budget_exceeded", snapshot, device);
  assert.equal(failures.takeRetry("photo", { ...snapshot, resident_bytes: 805 }, device, true), false);
  const recovered = { ...snapshot, allocator_bytes: 780, resident_bytes: 790 };
  assert.equal(failures.takeRetry("photo", recovered, device, true), true);
  failures.record("photo", "gpu_budget_exceeded", snapshot, device);
  assert.equal(failures.takeRetry("photo", recovered, rebuilt, true), false);
  failures.succeeded("photo");
  assert.equal(failures.get("photo"), null);
});

test("temporary source failures expire, sticky failures survive a device rebuild", () => {
  let now = 1000;
  const failures = new Failures({ now: () => now, ttlMs: 300, transportDelayMs: 50 });
  failures.record("size", "source_too_large", snapshot, device);
  failures.record("transport", "transport_timeout", snapshot, device);
  failures.record("lost", "device_lost", snapshot, device);
  assert.equal(failures.takeRetry("transport", snapshot, device, true), false);
  assert.equal(failures.takeRetry("lost", snapshot, rebuilt, false), false);
  assert.equal(failures.takeRetry("lost", snapshot, device, true), false);
  assert.equal(failures.takeRetry("lost", snapshot, rebuilt, true), true);
  now += 50;
  assert.equal(failures.takeRetry("transport", snapshot, device, true), true);
  now += 250;
  assert.equal(failures.get("transport"), null);
  assert.equal(failures.takeRetry("size", snapshot, rebuilt, true), false);
  assert.equal(failures.get("size").reason, "source_too_large");
});

test("cancellations do not latch and validation and source limits are distinct", () => {
  const failures = new Failures();
  assert.equal(failureReason({ name: "AbortError" }, true), "superseded");
  assert.equal(failures.record("photo", "superseded", snapshot, device), null);
  assert.equal(failures.get("photo"), null);
  assert.equal(failureReason(new Error("Clean Grain calibration exceeds the supported source size.")), "source_too_large");
  const lensFailure = { grainReason: "unsupported_lens_correction" };
  const lens = failures.record("lens", failureReason(lensFailure), snapshot, device);
  assert.equal(failures.canRetry(lens, snapshot, rebuilt, true), false);
  assert.equal(failureReason(new Error("Invalid Clean Grain calibration statistics")), "gpu_validation_error");
  assert.equal(failureReason({ name: "TimeoutError" }), "transport_timeout");
  assert.equal(failureReason(new Error("The GPU device was lost.")), "device_lost");
});

test("an exception in Grade does not mark the photo's GPU Grain preparation invalid", () => {
  const failures = new Failures();
  for (const error of [new TypeError("Invalid value used as weak map key"),
    new ReferenceError("Invalid shader variable"), new RangeError("Invalid typed array length")]) {
    const reason = failureReason(error);
    assert.equal(reason, "javascript_runtime_error");
    const failure = failures.record("photo", reason, snapshot, device);
    assert.equal(failures.canRetry(failure, snapshot, device, true), false);
    assert.equal(failures.get("photo"), null, "the next Grade request can use GPU Grain");
  }
  assert.equal(failureReason(new TypeError("Failed to fetch")), "transport_timeout");
  assert.equal(failureReason({ name: "GPUValidationError", message: "texture format mismatch" }), "gpu_validation_error");
});

test("an unclassified refusal can retry once after a device replacement", () => {
  const failures = new Failures();
  const replacement = {};
  failures.record("unknown", "grain_gpu_error", snapshot, device);
  failures.record("invalid", "gpu_validation_error", snapshot, device);
  assert.equal(failures.takeRetry("unknown", snapshot, device, true), false);
  assert.equal(failures.takeRetry("unknown", snapshot, replacement, true), true);
  assert.equal(failures.takeRetry("unknown", snapshot, {}, true), false);
  assert.equal(failures.takeRetry("invalid", snapshot, replacement, true), false);
});

function mockGpuMemorySnapshot(renderer, residentBytes) {
  renderer.resourceMemorySnapshot = () => ({
    resident: { totalBytes: residentBytes(), categories: {} },
    transient: { totalBytes: renderer.pendingGpuRetireBytes },
  });
}

test("reclaim drains submitted work, preserves the visible proxy and skips pinned entries", async () => {
  const context = vm.createContext({ window: {}, performance });
  for (const name of ["webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const renderer = new context.window.HDRWebGPUPreview(null);
  const visible = { lane: "hdr", longEdge: 1600, geometrySignature: "{}" };
  renderer.lastPresentedFrame = visible;
  const presentation = renderer.presentationTarget = {};
  const events = [];
  renderer.grainEvent = (event, route, reason, context, fields) => events.push({ event, route, reason, action: context?.id, ...fields });
  const released = [];
  let drained = false;
  const entries = new Map();
  const proxies = new Map([["visible", visible], ["old", { ...visible, longEdge: 1000 }]]);
  proxies.get = key => {
    const entry = entries.get(key);
    entries.delete(key);
    entries.set(key, entry);
    return Map.prototype.get.call(proxies, key);
  };
  renderer.proxies = proxies;
  for (const [key, kind, pins] of [
    ["pinned", "denoise-grain-reduced", 1], ["visible", "source-proxy", 0], ["old", "source-proxy", 0],
  ]) {
    entries.set(key, { key, kind, pins, bytes: 100, evict: () => released.push(key) });
  }
  renderer.gpuAllocator = {
    entries,
    unregister: entry => entries.delete(entry.key),
    usedBytes: () => entries.size * 100,
    reserve: ({ bytes }) => { assert.ok(drained); return bytes; },
  };
  mockGpuMemorySnapshot(renderer, () => entries.size * 100);
  renderer.memoryBudgetBytes = () => 400;
  renderer.waitForSubmittedWork = async () => { drained = true; };
  assert.equal(await renderer.reserveDenoiseGpu("denoise-grain-fit", { strip: 120 }, { id: "trace" }), 120);
  assert.deepEqual(released, ["old"]);
  assert.deepEqual([...entries.keys()], ["pinned", "visible"]);
  assert.equal(renderer.presentationTarget, presentation);
  assert.equal(events[0].event, "grain_eviction");
  assert.equal(events[0].presentation_kept, true);
  assert.equal(events[0].evicted_bytes_by_kind["source-proxy"], 100);
  assert.equal(events[1].event, "grain_gpu_reserved");
  assert.equal(events[1].reason, "gpu_reservation_granted");
  assert.equal(events[1].action, "trace");
  assert.equal(events[1].snapshot.requested_bytes, 120);
  assert.equal(events[1].snapshot.resident_bytes, 200);
});

test("Grade shares the app ceiling and reclaims after the final active scope", async () => {
  const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
  for (const name of ["webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const renderer = new context.window.HDRWebGPUPreview(null);
  let resident = 100;
  mockGpuMemorySnapshot(renderer, () => resident);
  renderer.memoryBudgetBytes = () => 1000;
  const reclaim = renderer.reclaimGrainResources;
  let pressureReclaims = 0;
  renderer.reclaimGrainResources = function (snapshot, action, reservation) {
    if (!reservation) pressureReclaims++;
    return reclaim.call(this, snapshot, action, reservation);
  };
  const sample = { unifiedMemory: true, sampleId: 1, totalBytes: 360, ceilingBytes: 500, reservedBytes: 40 };
  renderer.activeScopeCount = 1;
  renderer.acceptGrainMemorySample({ ...sample, grainReclaim: true });
  assert.equal(pressureReclaims, 0);
  resident += 60;
  assert.equal(headroom(renderer.grainMemorySnapshot()), 40);
  await assert.rejects(renderer.reserveDenoiseGpu("grain", { strip: 41 }), { grainReason: "app_memory_ceiling" });
  renderer.activeScopeCount = 0;
  renderer.flushDeferredDestroy();
  renderer.flushDeferredDestroy();
  assert.equal(pressureReclaims, 1);
  renderer.acceptGrainMemorySample({ ...sample, sampleId: 2, unifiedMemory: false });
  assert.equal(headroom(renderer.grainMemorySnapshot()), 740);
});

test("pressure preserves presented mask tiles and reservations evict them last", () => {
  const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
  for (const name of ["webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const renderer = new context.window.HDRWebGPUPreview(null);
  const released = [];
  const entries = new Map(["visible-a", "old", "visible-b"].map(key => [key, {
    key, kind: "mask-tile", bytes: 100, evict: () => released.push(key),
  }]));
  renderer.presentedMaskKeys = new Set(["visible-a", "visible-b"]);
  renderer.gpuAllocator = { entries, unregister: entry => entries.delete(entry.key), usedBytes: () => entries.size * 100 };
  mockGpuMemorySnapshot(renderer, () => entries.size * 100);
  renderer.memoryBudgetBytes = () => 333;
  renderer.acceptGrainMemorySample({ unifiedMemory: false, pressure: "warning", grainReclaim: true });
  assert.deepEqual(released, ["old"]);
  assert.equal(renderer.reclaimGrainResources(renderer.grainMemorySnapshot(90)), false);
  assert.equal(renderer.reclaimGrainResources(renderer.grainMemorySnapshot(150)), true);
  assert.deepEqual(released, ["old", "visible-a"]);
  assert.deepEqual([...entries.keys()], ["visible-b"]);
});

test("a live Grain reservation releases an unused source proxy immediately", async () => {
  const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const renderer = new context.window.HDRWebGPUPreview(null);
  renderer.gpuAllocator.setBudget(400);
  const destroyed = [];
  for (const [key, longEdge, pins] of [["visible", 1600, 0], ["render", 2000, 1], ["old", 600, 0]]) {
    const proxy = { lane: "hdr", longEdge, byteSize: 100, texture: { destroy: () => destroyed.push(key) } };
    renderer.proxies.set(key, proxy);
    if (pins) renderer.gpuAllocator.pin(proxy.allocatorEntry);
  }
  renderer.lastPresentedFrame = renderer.proxies.get("visible");
  mockGpuMemorySnapshot(renderer, () => renderer.proxies.size * 100);
  renderer.memoryBudgetBytes = () => 400;
  renderer.waitForSubmittedWork = async () => {};
  renderer.activeRenderCount = 1;
  assert.equal((await renderer.reserveDenoiseGpu("grain", { strip: 120 }, { id: "render" })).bytes, 120);
  assert.deepEqual(destroyed, ["old"]);
  assert.deepEqual([...renderer.proxies.keys()], ["visible", "render"]);
});

test("a live Grain reservation reclaims only mask tiles not pinned by the render", async () => {
  const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) {
    vm.runInContext(frontendSource(name), context);
  }
  const renderer = new context.window.HDRWebGPUPreview(null);
  renderer.gpuAllocator = new context.window.HDRGpuAllocator({ budgetBytes: 250 });
  const destroyed = [];
  for (const key of ["current", "previous"]) {
    renderer.maskTiles.set(key, { key, byteSize: 100, texture: { destroy: () => destroyed.push(key) } });
  }
  renderer.presentedMaskKeys = new Set(["previous"]);
  renderer.gpuAllocator.pin(renderer.maskTiles.get("current").allocatorEntry);
  mockGpuMemorySnapshot(renderer, () => renderer.maskTiles.size * 100);
  renderer.memoryBudgetBytes = () => 250;
  renderer.waitForSubmittedWork = async () => assert.deepEqual(destroyed, ["previous"]);
  renderer.activeRenderCount = 1;
  const reservation = await renderer.reserveDenoiseGpu("grain", { strip: 120 }, { id: "render" });
  assert.equal(reservation.bytes, 120);
  assert.deepEqual([...renderer.maskTiles.keys()], ["current"]);
  assert.deepEqual(destroyed, ["previous"]);
});

test("Grain cannot reclaim a mask collected while another render batch is loading", async () => {
  const context = vm.createContext({ window: {}, performance, AbortController, HDRGrainRoute: { headroom } });
  for (const name of ["gpu-allocator.js", "mask-request-coordinator.js", "webgpu-shaders.js", "webgpu-preview.js"]) {
    vm.runInContext(frontendSource(name), context);
  }
  const renderer = new context.window.HDRWebGPUPreview(null);
  renderer.gpuAllocator = new context.window.HDRGpuAllocator({ budgetBytes: 250 });
  renderer.activeRenderCount = 1;
  mockGpuMemorySnapshot(renderer, () => renderer.maskTiles.size * 100);
  renderer.memoryBudgetBytes = () => 250;
  renderer.waitForSubmittedWork = async () => {};
  renderer.loadSceneMaskRegion = async () => null;
  renderer.markResidentMaskFrame = () => {};
  const destroyed = [];
  const makeMask = (key) => {
    const mask = { key, byteSize: 100, texture: { destroy: () => destroyed.push(key) } };
    renderer.maskTiles.set(key, mask);
    return mask;
  };
  const early = makeMask("early");
  makeMask("unused");
  const finish = Promise.withResolvers();
  renderer.loadLocalMaskTiles = async (_session, batch) => ({ localIndex: batch.localIndex,
    entries: new Map([["tile", batch.localIndex === 0 ? early : await finish.promise]]) });
  renderer.maskRequestCoordinator = new context.window.HDRMaskRequestCoordinator(2);
  const source = frontendSource("webgpu-preview.js");
  const start = source.indexOf("      const sceneMaskSource = options.analysisMasks");
  const end = source.indexOf("      const rasterKey", start);
  const cleanup = source.match(/^        for \(const pin of maskPins\).*$/m)[0];
  Object.assign(context, { renderer, early, maskPins: new Set(), isCurrent: () => true, proxy: {}, params: {},
    activeLocals: [{}, {}], foregroundTiles: [{ key: "tile" }], maskIndices: [[0], [1]],
    longEdge: 3200, editRevision: 4, measureOnly: false, identity: "viewport", options: { sessionId: "session" } });
  const collect = vm.runInContext(`(async function () {
    const plan = { tiles: foregroundTiles };
    const filmSpatialPlan = null;
    const batchedTiles = false;
    const upstreamTiles = foregroundTiles;
    const upstreamMembers = foregroundTiles;
    const maskBatches = activeLocals.map((local, localIndex) => ({ local, localIndex }));
    try { ${source.slice(start, end)} return maskMatrix; }
    finally { ${cleanup} }
  }).call(renderer)`, context);
  await new Promise(setImmediate);
  let reservation;
  try {
    reservation = await renderer.reserveDenoiseGpu("grain", { strip: 120 }, { id: "independent calibration" });
    assert.deepEqual(destroyed, ["unused"]);
  } finally {
    finish.resolve(early);
    if (reservation) renderer.gpuAllocator.releaseReservation(reservation);
    await collect;
  }
  assert.equal((await collect)[0][0].texture, early.texture);
  assert.equal(early.allocatorEntry.pins, 0);
});

for (const type of ['hue_range', 'luminance_range']) {
  test(`Grain cannot reclaim a regional analytic leaf while ${type} is loading`, async () => {
    const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
    for (const name of ['gpu-allocator.js', 'webgpu-shaders.js', 'webgpu-preview.js']) {
      vm.runInContext(frontendSource(name), context);
    }
    const renderer = new context.window.HDRWebGPUPreview(null);
    renderer.gpuAllocator = new context.window.HDRGpuAllocator({ budgetBytes: 250 });
    renderer.activeRenderCount = 1;
    renderer.gpuAnalyticMasksEnabled = true;
    mockGpuMemorySnapshot(renderer, () => renderer.maskTiles.size * 100);
    renderer.memoryBudgetBytes = () => 250;
    renderer.waitForSubmittedWork = async () => {};
    renderer.hueContextIdentity = () => 'source';
    renderer.retainLocalMask = () => {};
    renderer.maskPipelines = {};
    renderer.createMaskTexture = () => ({});
    renderer.createStorageBuffer = () => ({ destroy() {} });
    renderer.device = { createCommandEncoder: () => ({ finish() {} }), queue: { writeBuffer() {}, submit() {} } };
    renderer.encodeMaskPass = () => {};
    renderer.createMaskBindGroup = (left) => assert.equal(left.destroyed, false);
    const tile = key => ({ key, width: 4, height: 4, byteSize: 100,
      texture: { destroyed: false, destroy() { this.destroyed = true; } } });
    const active = tile('graph-leaf'), unused = tile('unused'), pins = new Set();
    renderer.maskTiles.set(active.key, active);
    renderer.maskTiles.set(unused.key, unused);
    renderer.loadGpuAnalyticRegion = (_session, batch, _edge, _geometry, _signature, _current, _proxy, retainMask) => {
      if (batch.local.mask.operator !== 'leaf') return null;
      retainMask?.(active);
      return { entries: new Map([['region', active]]) };
    };
    const sibling = Promise.withResolvers(), siblingStarted = Promise.withResolvers();
    renderer.loadGpuHueLeaf = renderer.loadGpuLumaMask = () => {
      siblingStarted.resolve();
      return sibling.promise;
    };
    const region = { x: 0, y: 0, width: 4, height: 4 }, proxy = { region, lane: 'hdr' };
    const local = { id: 'compound', mask: { operator: 'union', children: [
      { operator: 'leaf', leaf: { type: 'linear_gradient', start: { x: 0, y: 0 }, end: { x: 1, y: 1 },
        gradient_midpoint_1: .25, gradient_midpoint_2: .75 } },
      { operator: 'leaf', leaf: { type } },
    ] } };
    const graph = renderer.loadLocalMaskTiles('session', { local, localIndex: 0, tiles: [{ key: 'tile', haloRect: region }] },
      3200, 1, '{}', () => true, undefined, proxy, null, type === 'hue_range' ? { lane: 'hdr', proxy } : null,
      false, entry => pins.add(renderer.gpuAllocator.pin(entry.allocatorEntry)));
    await Promise.race([siblingStarted.promise, graph.then(() => { throw new Error('No sibling mask load'); })]);
    const reservation = await renderer.reserveDenoiseGpu('grain', { strip: 120 }, { id: 'calibration' });
    sibling.resolve({ width: 4, height: 4, texture: {} });
    try {
      assert.equal((await graph).entries.get('tile').kind, 'gpu-mask-graph');
      assert.equal(active.texture.destroyed, false);
      assert.equal(unused.texture.destroyed, true);
    } finally {
      for (const pin of pins) renderer.gpuAllocator.unpin(pin);
      renderer.gpuAllocator.releaseReservation(reservation);
    }
  });
}

test("idle pressure keeps active Grain work until a real allocation or critical pressure", () => {
  const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) {
    vm.runInContext(frontendSource(name), context);
  }
  const renderer = new context.window.HDRWebGPUPreview(null);
  renderer.gpuAllocator = new context.window.HDRGpuAllocator({ budgetBytes: 1000 });
  const destroyed = [];
  function register(kind, key, bytes) {
    renderer.gpuAllocator.register({ kind, key, bytes, evict: () => destroyed.push(key) });
  }
  const selector = renderer.denoiseSourceSelector = {
    selected: "resolved", original: { width: 320, height: 240, workingSpace: "acescg" },
    controls: { method: "clean_grain" }, cache: { grain: { gpu: true, fitKey: "photo" } },
  };
  const reduced = renderer.reducedGrainKey(selector.original, selector);
  renderer.presentedDenoiseTileKeys = new Set(["visible"]);
  register("denoise-grain-reduced", reduced, 200);
  register("denoise-tile", "visible", 200);
  register("denoise-tile", "offscreen", 100);
  register("denoise-grain-reduced", "previous", 100);
  mockGpuMemorySnapshot(renderer, () => renderer.gpuAllocator.usedBytes() - renderer.pendingGpuRetireBytes);
  renderer.memoryBudgetBytes = () => 1000;

  renderer.acceptGrainMemorySample({ unifiedMemory: false, pressure: "moderate", grainReclaim: true });
  assert.deepEqual(destroyed, ["offscreen"]);
  assert.equal(renderer.reclaimGrainResources(renderer.grainMemorySnapshot(650)), true);
  assert.deepEqual(destroyed, ["offscreen", "previous", reduced]);

  renderer.acceptGrainMemorySample({ unifiedMemory: false, pressure: "critical", grainReclaim: true });
  assert.deepEqual(destroyed, ["offscreen", "previous", reduced, "visible"]);
});

test("app ceiling reclaim stops at its shortfall and preserves Fit and visible Denoise", () => {
  const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) {
    vm.runInContext(frontendSource(name), context);
  }
  const renderer = new context.window.HDRWebGPUPreview({ hdrWholeFrame: {
    sessionId: "photo", lane: "hdr", edge: 1300, geometrySignature: "{}",
  } });
  renderer.gpuAllocator = new context.window.HDRGpuAllocator({ budgetBytes: 1000 });
  renderer.memoryBudgetBytes = () => 1000;
  mockGpuMemorySnapshot(renderer, () => renderer.gpuAllocator.usedBytes() - renderer.pendingGpuRetireBytes);
  const source = { sessionId: "photo", lane: "hdr", geometrySignature: "{}", sourceIdentity: "source" };
  const destroyed = [];
  function put(cache, key, extra) {
    cache.set(key, { ...extra, byteSize: 100, texture: { destroy: () => destroyed.push(key) } });
  }
  const region = {};
  renderer.lastPresentedFrame = { ...source, longEdge: 8000, sourceRegion: region, tier: "interactive" };
  put(renderer.denoiseTiles, "active-denoise", {});
  put(renderer.proxies, "fit-nearest", { ...source, longEdge: 1300 });
  put(renderer.proxies, "active-region", { ...source, longEdge: 8000, region });
  put(renderer.proxies, "fit-extra", { ...source, longEdge: 1600 });
  put(renderer.proxies, "photo:analysis:live-scope", { ...source, longEdge: 500 });
  put(renderer.proxies, "stale", { ...source, sessionId: "old", longEdge: 1300 });
  put(renderer.denoiseTiles, "offscreen-denoise", {});
  put(renderer.denoiseTiles, "offscreen-core", { nativeCore: true });
  renderer.retainPresentedTiles([], ["active-denoise"]);

  const snapshot = (over, requested_bytes = null, pressure_level = "moderate") => ({
    ...renderer.grainMemorySnapshot(requested_bytes), app_ram_bytes: 1000 + over, app_budget_bytes: 1000, pressure_level,
  });
  assert.equal(renderer.reclaimGrainResources(snapshot(80)), true);
  assert.deepEqual(destroyed, ["stale"]);
  assert.equal(renderer.reclaimGrainResources(snapshot(100, 75), null, false, true), true);
  assert.deepEqual(destroyed, ["stale", "offscreen-denoise", "fit-extra"]);
  assert.equal(renderer.reclaimGrainResources(snapshot(0)), true);
  assert.deepEqual(destroyed, ["stale", "offscreen-denoise", "fit-extra", "offscreen-core"]);
  assert.equal(renderer.reclaimGrainResources(snapshot(0)), false);
  assert.equal(renderer.reclaimGrainResources(snapshot(50, null, "critical")), true);
  assert.deepEqual(destroyed, ["stale", "offscreen-denoise", "fit-extra", "offscreen-core", "active-denoise"]);
  assert.ok(renderer.proxies.has("fit-nearest") && renderer.proxies.has("active-region"));
});

test("Clean Grain's Fit result survives moderate pressure after the original proxy is retired", () => {
  const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) {
    vm.runInContext(frontendSource(name), context);
  }
  const renderer = new context.window.HDRWebGPUPreview(null);
  renderer.gpuAllocator = new context.window.HDRGpuAllocator({ budgetBytes: 1000 });
  renderer.memoryBudgetBytes = () => 1000;
  mockGpuMemorySnapshot(renderer, () => renderer.gpuAllocator.usedBytes() - renderer.pendingGpuRetireBytes);
  const sourceFrame = { width: 320, height: 240, workingSpace: "acescg" };
  const selector = renderer.denoiseSourceSelector = {
    selected: "resolved", original: null,
    controls: { method: "clean_grain", cleanSplotches: true, cleanFringes: false },
    cache: { grain: { gpu: true, fitKey: "photo" } },
  };
  renderer.lastPresentedFrame = { lane: "hdr", sessionId: "photo", geometrySignature: "{}" };
  assert.doesNotThrow(() => renderer.reclaimGrainResources({ ...renderer.grainMemorySnapshot(), pressure_level: "moderate" }));
  renderer.denoiseGrainReduced = new Map();
  const key = renderer.reducedGrainKey(sourceFrame, selector);
  const released = [];
  for (const id of [key, "different settings"]) {
    renderer.denoiseGrainReduced.set(id, { sourceFrame });
    renderer.gpuAllocator.register({ kind: "denoise-grain-reduced", key: id, bytes: 100, evict: () => released.push(id) });
  }
  renderer.reclaimGrainResources({ ...renderer.grainMemorySnapshot(), pressure_level: "moderate" });
  assert.deepEqual(released, ["different settings"]);
  renderer.reclaimGrainResources({ ...renderer.grainMemorySnapshot(), pressure_level: "critical" });
  assert.deepEqual(released, ["different settings", key]);
});

test("Denoise trimming leaves borrowed native cores alive until their reader unpins them", () => {
  const context = vm.createContext({ window: {}, performance });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const renderer = new context.window.HDRWebGPUPreview(null);
  renderer.gpuAllocator = new context.window.HDRGpuAllocator({ budgetBytes: 1000 });
  renderer.denoiseTileBudget = () => 100;
  const destroyed = [];
  for (const key of ["borrowed", "offscreen", "visible"]) {
    renderer.denoiseTiles.set(key, { nativeCore: true, byteSize: 100, texture: { destroy: () => destroyed.push(key) } });
  }
  renderer.retainPresentedTiles([], ["visible"]);
  const pin = renderer.gpuAllocator.pin(renderer.denoiseTiles.get("borrowed").allocatorEntry);
  renderer.trimDenoiseTiles();
  assert.deepEqual(destroyed, ["offscreen", "visible"]);
  renderer.gpuAllocator.unpin(pin);
  renderer.trimDenoiseTiles([], 100);
  assert.deepEqual(destroyed, ["offscreen", "visible", "borrowed"]);
});

test("idle cache trimming keeps presented Denoise tiles until a real allocation needs them", async () => {
  const context = vm.createContext({ window: {}, performance });
  vm.runInContext(frontendSource("webgpu-shaders.js"), context);
  vm.runInContext(frontendSource("webgpu-preview.js"), context);
  const renderer = new context.window.HDRWebGPUPreview(null);
  const destroyed = [];
  renderer.device = { queue: { onSubmittedWorkDone: async () => {} } };
  renderer.denoiseTileBudget = () => 100;
  for (const key of ["visible", "offscreen"]) {
    renderer.denoiseTiles.set(key, { byteSize: 100, texture: { destroy: () => destroyed.push(key) } });
  }
  renderer.retainPresentedTiles([], ["visible"]);

  await renderer.scheduleTileCacheTrim();
  assert.deepEqual(destroyed, ["offscreen"]);
  assert.deepEqual([...renderer.denoiseTiles.keys()], ["visible"]);
  renderer.trimDenoiseTiles([], 100);
  assert.deepEqual(destroyed, ["offscreen", "visible"]);
});

for (const [label, deselect] of [
  ["toggle", renderer => renderer.selectDenoiseSelectorSource(false)],
  ["cancel", renderer => renderer.cancelDenoiseProcessing()],
]) {
  test(`idle reclaim releases Direct Grain after ${label} deselects the result`, () => {
    const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
    for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) {
      vm.runInContext(frontendSource(name), context);
    }
    const renderer = new context.window.HDRWebGPUPreview(null);
    renderer.gpuAllocator = new context.window.HDRGpuAllocator({ budgetBytes: 1000 });
    mockGpuMemorySnapshot(renderer, () => renderer.gpuAllocator.usedBytes() - renderer.pendingGpuRetireBytes);
    const selector = renderer.denoiseSourceSelector = {
      selected: "resolved", original: { width: 320, height: 240, workingSpace: "acescg" },
      controls: { method: "clean_grain" }, cache: { grain: { gpu: true, fitKey: "photo" } },
    };
    const reduced = renderer.reducedGrainKey(selector.original, selector);
    const destroyed = [];
    renderer.gpuAllocator.register({ kind: "denoise-grain-reduced", key: reduced, bytes: 200, evict: () => destroyed.push(reduced) });
    const sample = { unifiedMemory: false, pressure: "moderate", grainReclaim: true };

    renderer.acceptGrainMemorySample(sample);
    assert.deepEqual(destroyed, []);
    deselect(renderer);
    renderer.acceptGrainMemorySample(sample);
    assert.deepEqual(destroyed, [reduced]);
  });
}

test("replacing a tiled frame makes its mask tiles reclaimable without new GPU growth", () => {
  const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) {
    vm.runInContext(frontendSource(name), context);
  }
  const renderer = new context.window.HDRWebGPUPreview(null);
  renderer.gpuAllocator = new context.window.HDRGpuAllocator({ budgetBytes: 1000 });
  mockGpuMemorySnapshot(renderer, () => renderer.gpuAllocator.usedBytes() - renderer.pendingGpuRetireBytes);
  const destroyed = [];
  renderer.maskTiles.set("visible", { byteSize: 100, texture: { destroy: () => destroyed.push("visible") } });
  renderer.retainPresentedTiles(["visible"]);
  const sample = { unifiedMemory: false, pressure: "moderate", grainReclaim: true };
  renderer.acceptGrainMemorySample(sample);
  assert.deepEqual(destroyed, []);
  renderer.retainPresentedTiles();
  renderer.acceptGrainMemorySample(sample);
  assert.deepEqual(destroyed, ["visible"]);
});

test("moderate reclaim keeps only the most recent matching Clean Grain Fit while bypassed", () => {
  const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) {
    vm.runInContext(frontendSource(name), context);
  }
  const renderer = new context.window.HDRWebGPUPreview(null);
  renderer.denoiseGrainReduced = new Map();
  renderer.gpuAllocator = new context.window.HDRGpuAllocator({ budgetBytes: 1000 });
  renderer.memoryBudgetBytes = () => 1000;
  mockGpuMemorySnapshot(renderer, () => renderer.gpuAllocator.usedBytes() - renderer.pendingGpuRetireBytes);
  const selector = renderer.denoiseSourceSelector = {
    selected: "original", original: null,
    controls: { method: "clean_grain", cleanSplotches: true },
    cache: { grain: { gpu: true, fitKey: "photo" } },
  };
  const released = [];
  const put = (width, suffix = "") => {
    const sourceFrame = { width, height: width, workingSpace: "acescg" };
    const key = renderer.reducedGrainKey(sourceFrame, selector) + suffix;
    renderer.denoiseGrainReduced.set(key, { sourceFrame });
    renderer.gpuAllocator.register({ kind: "denoise-grain-reduced", key, bytes: 100, evict: () => released.push(key) });
    return key;
  };
  const older = put(240), committed = put(320), stale = put(480, "|old-controls");
  renderer.reclaimGrainResources({ ...renderer.grainMemorySnapshot(), pressure_level: "moderate" });
  assert.deepEqual(released, [older, stale]);
  renderer.reclaimGrainResources(renderer.grainMemorySnapshot(980));
  assert.deepEqual(released, [older, stale, committed]);

  // The same opportunistic trim must keep the last Fit view in either lane
  // while Clean Grain is on. The other lane can have different controls.
  renderer.denoiseGrainReduced.clear();
  renderer.lastPresentedFrame = { lane: "hdr", sessionId: "photo", geometrySignature: "{}" };
  selector.selected = "resolved";
  const active = put(250);
  const alternate = put(260, "|sdr");
  Object.assign(renderer.denoiseGrainReduced.get(alternate), {
    sessionId: "photo", geometrySignature: "{}", sourceLanes: new Set(["sdr"]),
  });
  const obsolete = put(270, "|old-source");
  renderer.reclaimGrainResources({ ...renderer.grainMemorySnapshot(), pressure_level: "moderate" });
  assert.deepEqual(released, [older, stale, committed, obsolete]);
  assert.ok(!released.includes(active) && !released.includes(alternate));
  renderer.reclaimGrainResources({ ...renderer.grainMemorySnapshot(), pressure_level: "critical" });
  assert.deepEqual(new Set(released.slice(-2)), new Set([active, alternate]));
});

test("native tiles do not evict warm middle zooms under budget or grow past the GPU admission limit", () => {
  const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const renderer = new context.window.HDRWebGPUPreview({ hdrWholeFrame: { edge: 1610 } });
  renderer.gpuAllocator = new context.window.HDRGpuAllocator({ budgetBytes: 1000 });
  renderer.memoryBudgetBytes = () => 1000;
  renderer.denoiseTileBudget = () => 400;
  let resident = 500;
  renderer.denoiseGrainReduced = new Map();
  renderer.resourceMemorySnapshot = () => ({
    resident: { totalBytes: resident, categories: { denoiseTileBytes: 200 } },
    transient: { totalBytes: 0 },
  });
  for (const [edge, byteSize] of [[1610, 28], [3984, 200], [2817, 100]]) {
    renderer.denoiseGrainReduced.set(edge, { byteSize, sourceFrame: { longEdge: edge } });
  }
  assert.equal(renderer.nativeDenoiseBudget(), 400);
  assert.equal(renderer.nativeDenoiseBudget(100), 500, "active cores may use the scratch they replace");
  resident = 880;
  assert.equal(renderer.nativeDenoiseBudget(), 220, "only 20 bytes of shared graphics headroom remain");
  assert.deepEqual([...renderer.denoiseGrainReduced.keys()], [1610, 3984, 2817]);
});

test("a reduced Clean Grain frame needs exact native preparation metadata, not a second source texture", () => {
  const context = vm.createContext({ window: {}, performance });
  for (const name of ["webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const renderer = new context.window.HDRWebGPUPreview(null);
  const grain = { gpu: true, width: 7968, height: 5320, workingSpace: "acescg", sourceEpoch: 3, pixelFormat: "rgba16float" };
  renderer.denoiseSourceSelector = { identity: "photo:hdr:3984:{}:source", selected: "resolved",
    controls: { method: "clean_grain" },
    cache: { grain, preparedFrame: '["photo","hdr","{}","source"]' } };
  // Let the real selector check its exact lane and level independently of the
  // shader's current algorithm version, which is unrelated to this test.
  renderer.adaptiveDenoiseSelected = () => renderer.denoiseSourceSelector.selected === "resolved";
  const size = { width: 3984, height: 2660 };
  const frame = renderer.reducedCleanGrainFrame("photo", "hdr", 3984, "{}", "source", size);
  assert.equal(frame.width, 3984);
  assert.equal(frame.sourceEpoch, 3);
  assert.equal(frame.texture, undefined);
  assert.equal(frame.byteSize, 0);
  assert.equal(renderer.reducedCleanGrainFrame("photo", "hdr", 2817, "{}", "source", size), null);
  assert.equal(renderer.reducedCleanGrainFrame("photo", "sdr", 3984, "{}", "authored-sdr", size), null);
  assert.equal(renderer.reducedCleanGrainFrame("photo", "hdr", 3984, "{}", "source", null), null);
  vm.runInContext(frontendSource("geometry-math.js"), context);
  const selector = renderer.denoiseSourceSelector;
  const guide = (source = frame, lane = "hdr") => renderer.cleanGrainGuideFrame(
    source, lane, "source", "{}", {}, grain, selector);
  assert.deepEqual([guide().width, guide().height], [1024, 684]);
  assert.equal(guide({ ...frame, sourceEpoch: 4 }), null);
  assert.equal(guide({ ...frame, workingSpace: "srgb" }), null);
  assert.equal(guide(frame, "sdr"), null);
  const offer = (picture = frame, transform = {}) =>
    renderer.sharedGrainGuide(picture, "hdr", "source", "{}", transform, grain, selector);
  grain.split = true;
  renderer.denoiseGrainReduced = new Map();
  assert.equal(offer(), null, "baked slider values cannot be shared");
  context.window.HDRDenoiseQuality = { preparedGrain: true };
  Object.assign(selector.controls, { amount: .18, colorNoise: .23 });
  assert.deepEqual([offer().width, offer().height], [1024, 684]);
  assert.equal(offer({ ...frame, sourceEpoch: 4 }), null);
  assert.equal(offer({ ...frame, longEdge: 1024 }), null);
  assert.equal(offer({ ...frame, region: { x: 0, y: 0, width: 90, height: 120 } }), null);
  renderer.denoiseGrainReduced.set(renderer.reducedGrainKey(guide(), selector), {});
  selector.controls.amount = .9;
  assert.equal(offer(), null, "the existing guide is valid at another live strength");
  selector.controls.splotchSize = "large";
  assert.ok(offer(), "a changed reconstruction needs a fresh guide");
  grain.stale = true;
  assert.equal(offer(), null);
  assert.equal(guide(), null);
  assert.equal(renderer.reducedCleanGrainFrame("photo", "hdr", 3984, "{}", "source", size), null);
});

test("pressure takes visited middle-zoom Clean Grain before the Fit level", () => {
  const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const renderer = new context.window.HDRWebGPUPreview({ hdrWholeFrame: {
    edge: 1610, sessionId: "photo", lane: "hdr", geometrySignature: "{}" } });
  renderer.gpuAllocator = new context.window.HDRGpuAllocator({ budgetBytes: 5000 });
  renderer.memoryBudgetBytes = () => 5000;
  mockGpuMemorySnapshot(renderer, () => renderer.gpuAllocator.usedBytes() - renderer.pendingGpuRetireBytes);
  const selector = renderer.denoiseSourceSelector = {
    selected: "resolved", original: { width: 9000, height: 6000, longEdge: 9000, workingSpace: "acescg" },
    controls: { method: "clean_grain", cleanSplotches: true }, cache: { grain: { gpu: true, fitKey: "photo" } },
  };
  renderer.lastPresentedFrame = { lane: "hdr", sessionId: "photo", geometrySignature: "{}" };
  renderer.denoiseGrainReduced = new Map();
  const released = [];
  for (const longEdge of [1610, 4331, 6124]) {
    const sourceFrame = { width: longEdge, height: 1000, longEdge, workingSpace: "acescg" };
    const key = renderer.reducedGrainKey(sourceFrame, selector);
    renderer.denoiseGrainReduced.set(key, { sourceFrame });
    renderer.gpuAllocator.register({ kind: "denoise-grain-reduced", key, bytes: 100, evict: () => released.push(longEdge) });
  }
  renderer.reclaimGrainResources({ ...renderer.grainMemorySnapshot(), pressure_level: "moderate" });
  assert.deepEqual(released, [4331, 6124]);
});

test("Clean Grain measurements share exact reductions without displacing the viewer", async () => {
  const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const renderer = new context.window.HDRWebGPUPreview(null);
  renderer.gpuAllocator = new context.window.HDRGpuAllocator({ budgetBytes: 5000 });
  renderer.memoryBudgetBytes = () => 5000;
  mockGpuMemorySnapshot(renderer, () => renderer.gpuAllocator.usedBytes());
  renderer.denoiseGrainReduced = new Map();

  const selector = renderer.denoiseSourceSelector = {
    selected: "resolved", controls: { method: "clean_grain", splotchSize: "small" },
    cache: { grain: { gpu: true, width: 4000, height: 3000, fitKey: "fit", sourceKey: "photo" } },
  };
  const frame = edge => ({ width: edge, height: edge / 2, longEdge: edge, lane: "hdr", workingSpace: "acescg" });
  const key = proxy => renderer.reducedGrainKey(proxy, selector);
  const make = (proxy, metadata) => ({ sourceFrame: proxy, sourceLanes: new Set(["hdr"]), byteSize: 100,
    texture: { destroy() {} }, ...metadata });
  const retain = (proxy, entry, budget = 500) => renderer.retainDenoiseGrainReduced(key(proxy), entry, budget);
  const lookup = (proxy, measurementOnly, hslGuide) => renderer.ensureDenoiseGrainReduced(proxy, 1, () => true,
    false, null, null, null, null, null, selector, { measurementOnly, hslGuide });

  const guide = frame(1024), scope = frame(960);
  const smallKey = key(guide), small = make(guide, { hslGuideSourceKey: "photo", hslGuideFitKey: "fit" });
  assert.ok(retain(guide, small));
  const scopeKey = key(scope), measured = make(scope, { measurementOnly: true });
  assert.ok(retain(scope, measured));
  selector.controls = { ...selector.controls, splotchSize: "large" };
  const largeKey = key(guide), large = make(guide, { hslGuideSourceKey: "photo", hslGuideFitKey: "fit" });
  assert.ok(retain(guide, large));
  const unusedZoom = frame(1600), unusedZoomKey = key(unusedZoom);
  assert.ok(retain(unusedZoom, make(unusedZoom, { prefetched: true })));
  assert.ok(retain(frame(2400), make(frame(2400))));

  assert.equal((await lookup(guide, true)).texture, large.texture, "measurement borrows the identical viewer texture");
  assert.equal([...renderer.denoiseGrainReduced.keys()][2], largeKey, "borrowing does not change the viewer's cache order");
  const peak = frame(900), peakKey = key(peak);
  assert.ok(retain(peak, make(peak, { measurementOnly: true })), "a full cache can replace older measurement work");
  assert.ok(!renderer.denoiseGrainReduced.has(scopeKey), "the new measurement removes the stale one first");
  assert.ok(retain(scope, make(scope, { measurementOnly: true })));
  assert.ok(!renderer.denoiseGrainReduced.has(unusedZoomKey), "current measurements can use an unvisited zoom's slot");
  assert.ok(renderer.denoiseGrainReduced.has(peakKey), "a matching measurement is not stale");

  const snapshot = renderer.grainMemorySnapshot();
  assert.ok(renderer.reclaimGrainResources({ ...snapshot, pressure_level: "moderate" }));
  assert.equal(renderer.denoiseGrainReduced.get(smallKey)?.texture, small.texture, "ordinary reclaim keeps the other Splotch Size guide");
  assert.equal(renderer.denoiseGrainReduced.get(largeKey)?.texture, large.texture);
  assert.ok(renderer.denoiseGrainReduced.has(peakKey), "ordinary reclaim keeps the current measurement warm");

  selector.cache.grain.fitKey = "temporary-amount";
  const temporary = make(guide), temporaryKey = key(guide);
  assert.ok(retain(guide, temporary));
  assert.equal((await lookup(guide, false, true)).texture, temporary.texture);
  assert.ok(renderer.denoiseGrainReduced.has(smallKey) && renderer.denoiseGrainReduced.has(largeKey),
    "a temporary Amount edit leaves the Size pair available for undo");
  selector.cache.grain.fitKey = "fit";
  assert.equal((await lookup(guide, false, true)).texture, large.texture);
  assert.ok(!renderer.denoiseGrainReduced.has(temporaryKey), "returning to the Size pair releases the unused Amount guide");

  for (const edge of [1600, 2400, 2600]) assert.ok(retain(frame(edge), make(frame(edge))));
  assert.ok(!renderer.denoiseGrainReduced.has(peakKey), "the next picture removes the scope-only entry first");
  assert.equal(renderer.denoiseGrainReducedBytes(), 500);
  assert.equal(renderer.denoiseGrainReduced.size, 5);
  assert.equal(retain(scope, measured), false, "measurement cannot take a full viewer slot");
  assert.equal(retain(scope, measured, 450), false, "measurement cannot reclaim viewer bytes");
  assert.ok(renderer.reclaimGrainResources({ ...renderer.grainMemorySnapshot(), pressure_level: "critical" }));
  assert.equal(renderer.denoiseGrainReduced.size, 0, "the unchanged hard budget can still reclaim both guides");

  const fit = frame(1280), viewport = frame(3200);
  renderer.canvas = { hdrWholeFrame: { edge: fit.longEdge } };
  selector.controls = { ...selector.controls, splotchSize: "small" };
  const activeFitKey = key(fit);
  assert.ok(retain(fit, make(fit)));
  assert.ok(retain(guide, small));
  selector.controls = { ...selector.controls, splotchSize: "large" };
  const inactiveFitKey = key(fit);
  assert.ok(retain(fit, make(fit)));
  assert.ok(retain(guide, large));
  assert.ok(retain(unusedZoom, make(unusedZoom, { prefetched: true })));
  selector.controls = { ...selector.controls, splotchSize: "small" };
  const viewportLevel = make(viewport, { displayRegion: { x: 0, y: 0, width: 1500, height: 1000 } });
  assert.ok(renderer.retainDenoiseGrainReduced(key(viewport), viewportLevel, 500, activeFitKey));
  assert.ok(!renderer.denoiseGrainReduced.has(inactiveFitKey), "leaving Fit replaces the inactive Fit recipe");
  assert.ok(retain(scope, measured), "the scope can now replace the unused zoom instead of recomputing continuously");
  assert.ok(renderer.denoiseGrainReduced.has(activeFitKey) && renderer.denoiseGrainReduced.has(smallKey)
    && renderer.denoiseGrainReduced.has(largeKey), "the active Fit and both Size guides remain warm");
});

test("reclaim frees the shortfall that reservations and growth cause below the app ceiling", () => {
  const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const renderer = new context.window.HDRWebGPUPreview(null);
  renderer.gpuAllocator = new context.window.HDRGpuAllocator({ budgetBytes: 10000 });
  renderer.memoryBudgetBytes = () => 10000;
  mockGpuMemorySnapshot(renderer, () => 0);
  renderer.grainMemorySample = { unifiedMemory: true, ceilingBytes: 4000, totalBytes: 3900, reservedBytes: 300,
    gpuBytes: 500, receivedAt: performance.now() };
  const released = [];
  for (let key = 0; key < 5; key++) {
    renderer.gpuAllocator.register({ kind: "denoise-tile", key, bytes: 100, evict: () => released.push(key) });
  }
  const snapshot = renderer.grainMemorySnapshot(150);
  assert.equal(snapshot.app_headroom_bytes, 0);
  assert.equal(snapshot.app_deficit_bytes, 200);
  renderer.reclaimGrainResources(snapshot);
  assert.equal(released.length, 4, "150 requested plus the 200 already overdrawn");
});

test("one view's native cores may use the scratch they replace, and no more", () => {
  const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const renderer = new context.window.HDRWebGPUPreview(null);
  renderer.gpuAllocator = new context.window.HDRGpuAllocator({ budgetBytes: 10000 });
  renderer.denoiseTileBudget = () => 200;
  assert.equal(renderer.nativeDenoiseBudget(), 200);
  assert.equal(renderer.nativeDenoiseBudget(100), 300);
  const destroyed = [];
  for (let key = 0; key < 4; key++) {
    renderer.denoiseTiles.set(key, { nativeCore: true, byteSize: 100, texture: { destroy: () => destroyed.push(key) } });
  }
  renderer.retainPresentedTiles([], [1, 2, 3]);
  renderer.nativeCoreViewBytes = 300;
  renderer.trimDenoiseTiles();
  assert.deepEqual(destroyed, [0], "the view's cores stay; other cores go first");
  renderer.retainPresentedTiles();
  assert.equal(renderer.nativeCoreViewBytes, 0, "leaving the view gives its extra back");
  renderer.trimDenoiseTiles();
  assert.equal(destroyed.length, 2);
});

test("the new sharp canvas is counted before funding optional packed native cores", () => {
  const context = vm.createContext({ window: {}, performance, HDRViewportRequest });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const renderer = new context.window.HDRWebGPUPreview(null);
  const bytes = 512 ** 2 * 8;
  renderer.memoryBudgetBytes = () => 100 * bytes;
  renderer.denoiseTileBudget = () => 5 * bytes;
  const frame = { width: 1536, height: 512 };
  const plan = (width, packed, swap = 0) => renderer.planTiledNativeInputs(frame,
    [{ haloRect: { x: 0, y: 0, width, height: 512 } }], [],
    packed ? "packed" : "compact", packed ? 16 : 8, 0, 0, true, false, null, packed, swap);
  assert.equal(plan(1024, true).cores.size, 2);
  assert.equal(plan(1024, true, 2 * bytes), null, "do not allocate packed cores that will not fit once the canvas mounts");

  const cold = plan(1536, false);
  assert.equal(cold.reserved, 3 * bytes);
  for (const key of cold.cores.keys()) renderer.denoiseTiles.set(key, { nativeCore: true, ready: true, byteSize: bytes });
  renderer.retainPresentedTiles([], [...cold.cores.keys()]);
  renderer.nativeCoreViewBytes = cold.reserved;
  renderer.denoiseTileBudget = () => bytes;
  const warm = plan(1024, false);
  assert.equal(warm.cores.size, 2, "the smaller ready viewport still needs no new bytes");
  assert.equal(warm.reserved, 2 * bytes, "padding cannot keep the oversized reservation alive");
});

test("memory retired by an admission estimate is free before the render it admits", async () => {
  const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const renderer = new context.window.HDRWebGPUPreview(null);
  renderer.unifiedGrainMemory = true;
  renderer.grainMemorySample = { unifiedMemory: true, ceilingBytes: 4000, totalBytes: 100, reservedBytes: 0, gpuBytes: 0,
    receivedAt: performance.now() };
  mockGpuMemorySnapshot(renderer, () => 0);
  renderer.memoryBudgetBytes = () => 10000;
  renderer.waitForSubmittedWork = async () => {};
  Object.defineProperty(renderer, "resourceRenderCount", { value: 1 });
  const order = ["old"];
  renderer.deferredDestroy.push(() => order.push("someone else's"));
  assert.equal(await renderer.admitGradeMemory("tiled", () => {
    renderer.deferredDestroy.push(() => order.push("middle level"));
    return 10;
  }), true);
  assert.deepEqual(order, ["old", "middle level"]);
  assert.equal(renderer.deferredDestroy.length, 1);
});

test("a stale census does not delay a resident Grade draw but is required for growth or known pressure", async () => {
  const context = vm.createContext({ window: {}, performance });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const renderer = new context.window.HDRWebGPUPreview(null);
  renderer.unifiedGrainMemory = true;
  mockGpuMemorySnapshot(renderer, () => 0);
  const sample = totalBytes => ({ unifiedMemory: true, ceilingBytes: 4000, totalBytes, reservedBytes: 0, gpuBytes: 0 });
  let refreshes = 0;
  renderer.refreshGrainMemorySample = async () => {
    refreshes++;
    renderer.grainMemorySample = { ...sample(100), receivedAt: performance.now() };
  };
  renderer.grainMemorySample = { ...sample(100), receivedAt: -Infinity };
  assert.equal(await renderer.admitGradeMemory("tiled", () => 0), true);
  assert.equal(refreshes, 0);
  assert.equal(await renderer.admitGradeMemory("tiled", () => 10), true);
  assert.equal(refreshes, 1);
  renderer.grainMemorySample = { ...sample(4001), receivedAt: -Infinity };
  assert.equal(await renderer.admitGradeMemory("tiled", () => 0), true);
  assert.equal(refreshes, 2);
});

test("Fit's native pass also fills the middle zooms, every pixel once, within the Denoise share", async () => {
  const regionWidth = 7968, regionHeight = 5320;
  const resource = label => ({ label, createView() { return this; }, destroy() { this.destroyed = true; } });
  const pass = { setPipeline() {}, setBindGroup() {}, dispatchWorkgroups() {}, end() {} };
  const context = vm.createContext({ window: { HDRSourceTransport: { SOURCE_TILE_REQUEST_EDGE: 8192, clearCapacityRefusals() {} } }, performance,
    DOMException, AbortSignal, GPUTextureUsage: {}, GPUBufferUsage: {} });
  for (const name of ["webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const build = async (budget, levels, prepare, displayRegion) => {
    const renderer = new context.window.HDRWebGPUPreview(null);
    renderer.resetSession("photo");
    const blocks = new Map(), heights = [], filtered = [], copies = [];
    renderer.device = {
      limits: { maxTextureDimension2D: 8192, maxComputeWorkgroupsPerDimension: 65535, maxBufferSize: 268435456 },
      createTexture: desc => resource(desc.label), createBuffer: () => resource("buffer"), createBindGroup() {},
      queue: { submit() {}, onSubmittedWorkDone: async () => {}, writeBuffer(_buffer, _offset, v) {
        if (v[9]) return;
        const key = `${v[2]}x${v[3]}`;
        blocks.set(key, [...(blocks.get(key) || []), { y: v[6], h: v[7], x: v[10], w: v[11] }]);
      } },
      createCommandEncoder: () => ({ beginComputePass: () => pass, finish() {},
        copyTextureToTexture(from, to, extent) { copies.push([from.texture, to.texture, ...extent]); } }),
      pushErrorScope() {}, popErrorScope: async () => null,
    };
    Object.assign(renderer, {
      ensureDenoiseGrainResizePipelines: async () => [1, 2, 3].map(() => ({ getBindGroupLayout() {} })),
      reserveDenoiseGpu: async () => null, releaseDenoiseGrainStrip: async () => {}, denoiseTileBudget: () => budget,
      adaptiveDenoiseFor: () => true, recordStage() {}, grainMemorySnapshot: () => ({ budget_bytes: 1e12, reservation_limit_bytes: 1e12, resident_bytes: 0, allocator_bytes: 0 }),
      loadProxyRegion: async (...args) => ({ width: regionWidth, height: regionHeight, region: args[7] }),
      encodeAdaptiveDenoise: (_encoder, _selector, _weights, _sizes, region) => { filtered.push(region); heights.push(region.height); return { paramBuffer: resource("p") }; },
    });
    renderer.denoiseSourceSelector = { controls: { method: "clean_grain" },
      cache: { grain: { gpu: true, width: regionWidth, height: regionHeight, nativeEdge: regionWidth, fitKey: "fit" } } };
    const proxy = { width: 1285, height: 858, longEdge: 1285, sessionId: "photo", lane: "hdr", geometrySignature: "{}" };
    prepare?.(renderer);
    await renderer.ensureDenoiseGrainReduced(proxy, 4, () => true, false, undefined, undefined, null, async () => levels,
      undefined, null, { displayRegion });
    return { renderer, blocks, heights, filtered, copies, proxy };
  };
  // Caller orders by real zoom policy (35%, 45-68%, then remaining).
  const levels = [[2817, 1881], [3984, 2660], [1992, 1330]].map(([width, height]) => ({ width, height, longEdge: width }));
  const { renderer, blocks, heights, proxy } = await build(400e6, levels);
  assert.ok(Math.max(...heights) <= 512, "no strip spills into a second row of reconstruction tiles");
  for (const { width, height } of [proxy, ...levels]) {
    const rects = blocks.get(`${width}x${height}`);
    assert.equal(rects.reduce((sum, r) => sum + r.w * r.h, 0), width * height, `${width}: no gap or overlap`);
    assert.ok(rects.every(r => r.x >= 0 && r.y >= 0 && r.x + r.w <= width && r.y + r.h <= height));
  }
  assert.deepEqual([...renderer.denoiseGrainReduced.values()].map(entry => entry.sourceFrame.longEdge).sort(), [1285, 1992, 2817, 3984]);
  // The large Grade source already triggers cache trimming on the 8 GB
  // unified profile. Fit still owes its compact HSL guide, but not zooms.
  const guide = { width: 1024, height: 684, longEdge: 1024, hslCompanion: true };
  const reservations = [];
  const trimmed = await build(400e6, [guide, ...levels], gpu => {
    gpu.denoiseSourceSelector.cache.grain.split = true;
    gpu.observeGradeMemory = true;
    gpu.grainMemorySample = { unifiedMemory: true, gradeCacheTrim: false, receivedAt: -Infinity };
    gpu.refreshGrainMemorySample = async () => {
      gpu.grainMemorySample = { unifiedMemory: true, gradeCacheTrim: true, receivedAt: performance.now() };
    };
    gpu.reserveDenoiseGpu = async (_kind, allocations) => { reservations.push(allocations); };
  });
  assert.deepEqual([...trimmed.blocks.keys()].sort(), ["1024x684", "1285x858"]);
  assert.ok(Math.max(...trimmed.heights) <= 512);
  assert.equal(reservations[0].fitTileScratch, undefined);
  const zoom = { ...proxy, ...levels[0] };
  const requested = await trimmed.renderer.ensureDenoiseGrainReduced(zoom, 4, () => true, false,
    undefined, undefined, null, async () => levels.slice(1));
  assert.equal(requested.width, zoom.width);
  assert.equal(reservations.length, 2);
  assert.deepEqual([...trimmed.blocks.keys()].sort(), ["1024x684", "1285x858", "2817x1881"]);
  const zoomBlocks = trimmed.blocks.get("2817x1881");
  assert.equal(zoomBlocks.reduce((sum, r) => sum + r.w * r.h, 0), zoom.width * zoom.height);
  const compact = await build(400e6, levels, gpu => {
    gpu.denoiseSourceSelector.cache.grain.split = true;
    gpu.observeGradeMemory = true;
    gpu.grainMemorySample = { unifiedMemory: true, compactGrainFit: true, gradeCacheTrim: false, receivedAt: performance.now() };
    gpu.reserveDenoiseGpu = async (_kind, allocations) => { reservations.push(allocations); };
  });
  assert.equal(reservations.at(-1).fitTileScratch, undefined);
  assert.ok(Math.max(...compact.heights) <= 512);
  assert.deepEqual([...compact.blocks.keys()].sort(), [...blocks.keys()].sort());
  // A full column must reconstruct each native row once. The rows used
  // by both adjacent resizes are copied as packed integer fields.
  context.window.HDRDenoiseQuality = { preparedGrain: true };
  const shared = [{ ...guide, sharedGuide: true }];
  const enableShared = gpu => {
    gpu.denoiseSourceSelector.cache.grain.split = true;
    gpu.observeGradeMemory = true;
    gpu.grainMemorySample = { unifiedMemory: true, compactGrainFit: true, receivedAt: performance.now() };
  };
  // An intermediate view owns the old picture while a cropped reduction
  // runs. Keep the ordinary 512-row workspace there too, without cutting
  // coverage or changing the choice on a larger machine.
  const view = { x: 100, y: 50, width: 980, height: 730 };
  for (const small of [false, true]) {
    const cropped = await build(400e6, [], gpu => {
      enableShared(gpu);
      gpu.grainMemorySample.compactGrainFit = small;
      gpu.reserveDenoiseGpu = async (_kind, allocations) => { reservations.push(allocations); };
    }, view);
    assert.equal(Boolean(reservations.at(-1).fitTileScratch), !small);
    const rects = [...cropped.blocks.values()].flat();
    assert.equal(rects.reduce((sum, r) => sum + r.w * r.h, 0), view.width * view.height);
    if (small) assert.ok(Math.max(...cropped.heights) <= 512);
  }
  const paired = await build(400e6, shared, enableShared);
  assert.deepEqual([...paired.blocks.keys()].sort(), ["1024x684", "1285x858"]);
  const ends = new Map();
  for (const rect of paired.filtered) {
    assert.equal(rect.y, ends.get(rect.x) || 0);
    assert.ok(rect.height > 0 && rect.height <= 512);
    ends.set(rect.x, rect.y + rect.height);
  }
  assert.ok(ends.size > 1 && [...ends.values()].every(y => y === regionHeight));
  assert.equal(paired.copies.length, 2 * (paired.filtered.length - ends.size));
  for (let i = 0; i < paired.copies.length; i += 2) {
    const [from, to, width, height] = paired.copies[i];
    assert.deepEqual(paired.copies[i + 1], [to, from, width, height]);
    assert.ok(to.destroyed && from.destroyed);
  }
  for (const { width, height } of [proxy, guide]) {
    const covered = new Uint8Array(width * height);
    for (const r of paired.blocks.get(width + "x" + height)) {
      for (let y = r.y; y < r.y + r.h; y++) {
        for (let x = r.x; x < r.x + r.w; x++) covered[y * width + x]++;
      }
    }
    assert.ok(covered.every(n => n === 1), "both outputs cover every pixel exactly once");
  }
  const low = await build(20e6, shared, enableShared);
  assert.deepEqual([...low.blocks.keys()], ["1285x858"]);
  assert.equal(low.copies.length, 0);
  const charges = [];
  const fallback = await build(400e6, shared, gpu => {
    enableShared(gpu);
    gpu.reserveDenoiseGpu = async (_kind, allocations, _action, { reclaim }) => {
      charges.push(allocations);
      if (!reclaim) throw Object.assign(Error("tight"), { grainReason: "app_memory_ceiling" });
    };
  });
  assert.equal(charges.length, 2);
  assert.ok(charges[0].filteredOverlap > 0);
  assert.deepEqual([...fallback.blocks.keys()], ["1285x858"]);
  assert.deepEqual(fallback.filtered, low.filtered, "no new strip uploads before admission");
  delete context.window.HDRDenoiseQuality;
  const roomy = await build(400e6, levels, gpu => {
    gpu.denoiseSourceSelector.cache.grain.split = true;
    gpu.observeGradeMemory = true;
    gpu.grainMemorySample = { unifiedMemory: true, gradeCacheTrim: false, receivedAt: performance.now() };
    gpu.reserveDenoiseGpu = async (_kind, allocations) => { reservations.push(allocations); };
  });
  assert.ok(reservations.at(-1).fitTileScratch > 0);
  assert.deepEqual([...roomy.blocks.keys()].sort(), [...blocks.keys()].sort());
  // Only what the Denoise share can keep is prepared; Fit itself always is.
  const small = await build(120e6, levels);
  assert.deepEqual([...small.renderer.denoiseGrainReduced.values()].map(entry => entry.sourceFrame.longEdge).sort(), [1285, 2817]);
  // The reduced-level cap is independent of native tile retention. The
  // reservation still checks the real shared memory before building either.
  const withUnpinned = await build(120e6, levels, renderer => {
    renderer.denoiseTiles.set("native-0", { byteSize: 40e6, texture: resource("t0") });
  });
  assert.deepEqual([...withUnpinned.renderer.denoiseGrainReduced.values()].map(entry => entry.sourceFrame.longEdge).sort(), [1285, 2817]);
  assert.equal(withUnpinned.renderer.denoiseTiles.size, 1, "native tile stays when the reduced cache fills");
  const withPinned = await build(120e6, levels, renderer => {
    const entry = { byteSize: 40e6, texture: resource("t1") };
    renderer.denoiseTiles.set("native-1", entry);
    entry.allocatorEntry = { pins: 1 };
  });
  assert.deepEqual([...withPinned.renderer.denoiseGrainReduced.values()].map(entry => entry.sourceFrame.longEdge).sort(), [1285, 2817]);
  assert.equal(withPinned.renderer.denoiseTiles.size, 1, "pinned native tile preserved");
  const huge = await build(1e12, [...levels, { width: 9000, height: 6009, longEdge: 9000 }]);
  assert.ok(![...huge.renderer.denoiseGrainReduced.values()].some(entry => entry.width > 8192), "no level exceeds the texture limit");
  const edited = await build(400e6, levels, renderer => {
    for (const longEdge of [1285, 1285, 1992, 2817, 3984]) renderer.denoiseGrainReduced.set(`old-${renderer.denoiseGrainReduced.size}`, {
      texture: resource("old"), byteSize: longEdge ** 2 * 10, sessionId: "photo", sourceLanes: new Set(["hdr"]),
      sourceFrame: { width: longEdge, height: Math.round(longEdge / 1.5), longEdge },
    });
  });
  assert.deepEqual([...edited.renderer.denoiseGrainReduced.values()].map(entry => entry.sourceFrame.longEdge).sort(),
    [1285, 1285, 1992, 2817, 3984], "an earlier slider value leaves only its Fit, for an undo");
  const failing = await build(400e6, Promise.reject(new Error("no size")));
  assert.deepEqual([...failing.renderer.denoiseGrainReduced.values()].map(entry => entry.sourceFrame.longEdge), [1285]);
});

test("an interrupted Fit reduction resumes only unfinished strips and publishes after the last completes", async () => {
  const strips = [], destroyed = [], stages = [];
  const writes = [];
  const regionWidth = 2048, regionHeight = 3072;
  let preempt = true, current = true, picture;
  const resource = label => ({ createView() { return this; }, destroy() { destroyed.push(label); } });
  const pass = { setPipeline() {}, setBindGroup() {}, dispatchWorkgroups() {}, end() {} };
  const pipeline = { getBindGroupLayout() {} };
  const context = vm.createContext({ window: { HDRSourceTransport: { SOURCE_TILE_REQUEST_EDGE: 8192, clearCapacityRefusals() {} } }, performance,
    DOMException, AbortSignal, GPUTextureUsage: {}, GPUBufferUsage: {} });
  for (const name of ["webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const renderer = new context.window.HDRWebGPUPreview(null);
  renderer.resetSession("photo");
  renderer.device = {
    limits: { maxTextureDimension2D: 8192, maxComputeWorkgroupsPerDimension: 65535, maxBufferSize: 268435456 },
    createTexture: desc => {
      const texture = resource(desc.label);
      if (desc.label === "grain-reduced") picture = texture;
      return texture;
    },
    createBuffer: () => resource("buffer"), createBindGroup() {},
    queue: { writeBuffer(_buffer, _offset, v) {
      if (!v[9] && v[2] === 1024 && v[3] === 1536) writes.push([v[6], v[7], v[10], v[11]]);
    }, submit() {}, onSubmittedWorkDone: async () => {} },
    createCommandEncoder: () => ({ beginComputePass: () => pass, finish() {}, copyTextureToTexture() {} }),
    pushErrorScope() {}, popErrorScope: async () => null,
  };
  renderer.ensureDenoiseGrainResizePipelines = async () => [pipeline, pipeline, pipeline];
  renderer.reserveDenoiseGpu = async () => null;
  renderer.releaseDenoiseGrainStrip = async () => {};
  renderer.denoiseTileBudget = () => 1e9;
  renderer.adaptiveDenoiseFor = () => true;
  renderer.recordStage = (name, fields) => stages.push({ name, ...fields });
  renderer.loadProxyRegion = async (_session, _lane, _edge, _geometry, _revision, _identity, _epoch, region) => {
    if (preempt && strips.length === 2) {
      current = false;
      if (preempt === "upload") throw Object.assign(new Error("Upload superseded"), { superseded: true });
      throw new DOMException("Zoom changed.", "AbortError");
    }
    return { width: regionWidth, height: regionHeight, region };
  };
  renderer.encodeAdaptiveDenoise = (_encoder, _selector, _weights, _sizes, region) => {
    strips.push(region.y);
    return { paramBuffer: resource("adaptive parameter buffer") };
  };
  const proxy = { width: 1024, height: 1536, longEdge: 1536, sessionId: "photo", lane: "hdr", geometrySignature: "perspective" };
  renderer.denoiseSourceSelector = {
    controls: { method: "clean_grain" },
    cache: { grain: { gpu: true, width: regionWidth, height: regionHeight, nativeEdge: regionHeight, fitKey: "perspective" } },
  };
  const draw = (interactive = false, revision = 4, signal, levels) => renderer.ensureDenoiseGrainReduced(proxy, revision,
    () => current, interactive, signal, undefined, () => !current, levels);
  await assert.rejects(draw(), { name: "AbortError" });
  const retained = picture;
  assert.ok(!destroyed.includes("grain-reduced"), "zoom freed scratch but must keep the filtered strips");
  assert.equal(await draw(true), null, "a live render must not sample a partial reduction");
  preempt = false;
  current = true;
  const completed = await draw();
  assert.equal(completed.texture, retained);
  assert.ok(strips.length > 2);
  assert.equal(new Set(strips).size, strips.length, "the same native strip was filtered twice");
  assert.equal(stages.find(stage => stage.name === "denoise-grain-reduced-resumed")?.nextChunk, 2);
  assert.equal(renderer.denoiseGrainReductionFlights.size, 0);
  assert.equal([...renderer.denoiseGrainReduced.values()].some(entry => entry.nextChunk !== undefined), false);

  renderer.releaseDenoiseGrainReduced();
  strips.length = 0;
  preempt = true;
  await assert.rejects(draw(), { name: "AbortError" });
  const obsolete = picture;
  preempt = false;
  current = true;
  const edited = await draw(false, 5);
  assert.notEqual(edited.texture, obsolete, "an edit must not take over an older partial output");
  assert.deepEqual(strips.slice(2, 4), strips.slice(0, 2), "the new edit must start at the first native strip");

  renderer.releaseDenoiseGrainReduced();
  strips.length = writes.length = 0;
  preempt = true;
  await assert.rejects(draw(false, 4, undefined, async () => [
    { width: 683, height: 1024, longEdge: 1024, hslCompanion: true },
  ]), { name: "AbortError" });
  const withCompanion = picture;
  const interruptedStride = writes[0][1];
  writes.length = 0;
  preempt = false;
  current = true;
  const withoutCompanion = await draw();
  assert.notEqual(writes[0][1], interruptedStride, "the companion changed the strip layout");
  const coverage = new Uint8Array(proxy.width * proxy.height);
  for (const [y, h, x, w] of writes) {
    for (let row = y; row < y + h; row++) {
      for (let column = x; column < x + w; column++) coverage[row * proxy.width + column]++;
    }
  }
  assert.ok(coverage.every(count => count === 1), "a different layout must fill the whole Fit picture");
  assert.notEqual(withoutCompanion.texture, withCompanion, "a mismatched partial picture is discarded");

  renderer.releaseDenoiseGrainReduced();
  strips.length = 0;
  const guide = revision => renderer.ensureDenoiseGrainReduced(proxy, revision, () => current, false,
    undefined, undefined, () => true, undefined, undefined, renderer.denoiseSourceSelector,
    { guideControls: { method: "clean_grain", amount: .6 } });
  preempt = "upload";
  await assert.rejects(guide(7), { superseded: true });
  const interruptedGuide = picture;
  current = true;
  preempt = false;
  assert.equal((await guide(8)).texture, interruptedGuide);
  assert.equal(new Set(strips).size, strips.length, "changing Bloom resumes the same native reconstruction");

  renderer.releaseDenoiseGrainReduced();
  let release;
  const reserve = renderer.reserveDenoiseGpu;
  renderer.reserveDenoiseGpu = () => new Promise(resolve => { release = resolve; });
  const owner = draw();
  await Promise.resolve();
  const waiter = new AbortController();
  const waiting = draw(false, 4, waiter.signal);
  waiter.abort();
  assert.equal(await waiting, null, "a superseded waiter doesn't block on its predecessor");
  release(null);
  await owner;
  renderer.reserveDenoiseGpu = reserve;
  assert.equal(renderer.denoiseGrainReductionFlights.size, 0);

  renderer.releaseDenoiseGrainReduced();
  strips.length = writes.length = 0;
  context.window.HDRDenoiseQuality = { preparedGrain: true };
  renderer.observeGradeMemory = true;
  renderer.grainMemorySample = { compactGrainFit: true, receivedAt: performance.now() };
  renderer.grainMemorySnapshot = () => ({ budget_bytes: 1e9, resident_bytes: 0, allocator_bytes: 0 });
  renderer.denoiseSourceSelector.cache.grain.split = true;
  const shared = () => draw(false, 9, undefined, async () => [
    { width: 683, height: 1024, longEdge: 1024, hslCompanion: true, sharedGuide: true },
  ]);
  preempt = true;
  await assert.rejects(shared(), { name: "AbortError" });
  const partial = picture;
  assert.ok(destroyed.includes("grain-resize-overlap"));
  assert.ok([...renderer.denoiseGrainReduced.values()].every(level => level.nextChunk !== undefined));
  current = true;
  preempt = false;
  assert.equal((await shared()).texture, partial);
  assert.equal(strips[2], 2 * writes[2][0] - 13, "the resumed strip reconstructs its own leading halo");
  assert.deepEqual([...renderer.denoiseGrainReduced.values()].map(v => v.width), [1024],
    "only Fit can be published after resuming without the first compact strips");
});

test("unchanged Grade bytes can include a newly idle proxy after the last upload", () => {
  const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) {
    vm.runInContext(frontendSource(name), context);
  }
  const renderer = new context.window.HDRWebGPUPreview(null);
  renderer.gpuAllocator.setBudget(1000);
  mockGpuMemorySnapshot(renderer, () => renderer.gpuAllocator.usedBytes());
  const destroyed = [];
  const sample = { unifiedMemory: false, pressure: "moderate", grainReclaim: true };
  for (const key of ["old", "shown"]) {
    renderer.proxies.set(key, { sessionId: key, longEdge: 1500, byteSize: 100,
      texture: { destroy: () => destroyed.push(key) } });
  }
  renderer.lastPresentedFrame = renderer.proxies.get("shown");
  renderer.proxyInflight.set("loading", {});
  renderer.acceptGrainMemorySample(sample);
  assert.deepEqual(destroyed, []);
  renderer.proxyInflight.clear();
  renderer.acceptGrainMemorySample(sample);
  assert.deepEqual(destroyed, ["old"]);
  assert.equal(renderer.gpuAllocator.usedBytes(), 100);
  assert.equal(renderer.proxies.get("shown"), renderer.lastPresentedFrame);
});

test("a queued retirement can fund the next Grain reservation without evicting another proxy", async () => {
  const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) {
    vm.runInContext(frontendSource(name), context);
  }
  const renderer = new context.window.HDRWebGPUPreview(null);
  renderer.gpuAllocator.setBudget(500);
  renderer.memoryBudgetBytes = () => 500;
  renderer.available = true;
  const done = Promise.withResolvers();
  renderer.device = { queue: { onSubmittedWorkDone: () => done.promise } };
  mockGpuMemorySnapshot(renderer, () => renderer.gpuAllocator.usedBytes() - renderer.pendingGpuRetireBytes);
  const destroyed = [];
  for (const key of ["replaced", "other"]) {
    renderer.proxies.set(key, { byteSize: 200, texture: {destroy: () => destroyed.push(key)} });
  }
  renderer.evictGpuCacheEntry("source-proxy", "replaced", true);
  assert.equal(renderer.gpuAllocator.usedBytes(),400);
  const job = renderer.reserveDenoiseGpu("denoise-grain-resize", { strip:200 }, {});
  done.resolve();
  assert.equal((await job).bytes,200);
  assert.equal(renderer.gpuAllocator.usedBytes(),400);
  assert.deepEqual(destroyed,["replaced"]);
});

test("retiring a missed Clean Grain window preserves readers and charges the old source until its fence", async () => {
  const context = vm.createContext({ window: {}, performance, HDRGrainRoute: { headroom } });
  for (const name of ["gpu-allocator.js", "webgpu-shaders.js", "webgpu-preview.js"]) {
    vm.runInContext(frontendSource(name), context);
  }
  const renderer = new context.window.HDRWebGPUPreview(null);
  renderer.gpuAllocator.setBudget(1000);
  const done = Promise.withResolvers();
  renderer.device = { queue:{ onSubmittedWorkDone: () => done.promise } };
  const destroyed = [];
  const old = { byteSize:100, texture:{destroy: () => destroyed.push("old")} };
  renderer.proxies.set("window",old);
  renderer.activeRenderCount = 1;
  const plan = {key:"window", previous:old, held:old};
  renderer.denoiseGrainReduced = new Map();
  renderer.denoiseTileBudget = () => 200;
  const prior = { sessionId:"test", sourceLanes:new Set(["hdr"]), byteSize:120, displayRegion:{}, preparedBands:true,
    texture:{destroy: () => destroyed.push("preview")} };
  assert.ok(renderer.retainDenoiseGrainReduced("prior", prior, 200));
  renderer.gpuAllocator.pin(prior.allocatorEntry);
  const retire = () => renderer.retireGrainWindow(plan, {sessionId:"test",lane:"hdr"},100);
  retire();
  plan.held = null;
  renderer.activeScopeCount = 1;
  retire();
  renderer.activeScopeCount = 0;
  renderer.activeRenderCount = 2;
  retire();
  renderer.activeRenderCount = 1;
  renderer.gpuAllocator.pin(old.allocatorEntry);
  retire();
  assert.deepEqual(destroyed, []);
  assert.equal(renderer.proxies.get("window"),old);
  renderer.gpuAllocator.unpin(old.allocatorEntry);
  renderer.gpuAllocator.unpin(prior.allocatorEntry);
  retire();
  assert.deepEqual(destroyed, ["old","preview"]);
  assert.equal(renderer.proxies.has("window"),false);
  assert.equal(plan.previous,undefined);
  assert.equal(renderer.gpuAllocator.usedBytes(),220);
  done.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(renderer.gpuAllocator.usedBytes(),0);
});
