const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const HDRGrainRoute = require("../frontend/grain-route");
const { HDRLatestWorkQueue } = require('../frontend/latest-work-queue.js');
const { frontendSource, declarations } = require('./frontend-source.js');

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function harness() {
  const calls = { saves: [], renders: [], scopes: 0, resolves: [], yielded: 0 };
  const state = {
    session: { session_id: 'first' }, currentView: 'hdr', editRevision: 0,
    adjustments: { shared: { geometry: {} } },
    denoise: { enabled: true, controls: {}, analysis: {} },
    denoiseRuntime: { hdr: { generation: 0, status: 'ready', dirty: true } },
    gpuPreview: { available: true, diagnosticsSnapshot: () => ({ denoise: {} }),
      cancelDenoiseProcessing() {}, analyzeDenoiseProxy: async () => true,
      resolveDenoiseProxy: async controls => { calls.resolves.push(controls); return true; } },
  };
  const context = vm.createContext({ state, HDRGrainRoute, els: {}, console, performance, structuredClone, AbortController,
    document: { documentElement: { dataset: { defaultStrongerMottleRemoval: "true" } } },
    window: { HDRLatestWorkQueue, setTimeout, clearTimeout },
    refinementProxyLongEdge: () => 1024, geometrySignature: () => '',
    renderGpuDraft: async lane => { calls.renders.push(lane); return true; },
    renderPreviewForLane: async () => true,
    renderLaneChrome() {}, invalidatePreview() {}, clamp: (x, a, b) => Math.min(b, Math.max(a, x)),
    debounceOverlayAndScopes: () => { calls.scopes++; }, markScopeUpdating() {}, restoreScopeFreshnessIfIdle() {},
    yieldGradeMeasurementsForEdit: () => { calls.yielded++; },
    queueEditCommand: async (...args) => { calls.saves.push({ sessionId: state.session?.session_id, args }); return true; },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../frontend/denoise-ui.js'), 'utf8'), context);
  function replace() {
    state.session = { session_id: 'second' };
    state.denoise = { enabled: true, controls: {}, analysis: {} };
    state.denoiseRuntime = { hdr: { generation: 0, status: 'ready', dirty: true } };
  }
  return { state, context, calls, replace };
}

test('Denoise off starts saving its own photo alongside a delayed redraw', async () => {
  const h = harness(), redraw = deferred();
  h.context.renderGpuDraft = () => redraw.promise;
  const pending = h.context.setDenoiseEnabled(false);
  h.replace();
  redraw.resolve();
  await pending;
  assert.equal(h.calls.saves.length, 1);
  assert.equal(h.calls.saves[0].sessionId, 'first');
  assert.equal(h.calls.saves[0].args[1].denoise.enabled, false);
});

test('a Denoise change restarts the other rendition, which shares the same Denoise', async () => {
  const h = harness();
  const invalidated = [];
  h.context.invalidatePreview = (lane) => invalidated.push(lane);
  h.state.denoiseRuntime.sdr = { generation: 3, status: 'ready', dirty: false, showOriginal: true };
  assert.equal(await h.context.persistDenoiseSettings(), true);
  assert.equal(h.calls.saves[0].args[1].denoise.enabled, true);
  const sdr = h.state.denoiseRuntime.sdr;
  assert.deepEqual([sdr.dirty, sdr.status, sdr.generation, sdr.showOriginal], [true, 'dirty', 4, false]);
  assert.deepEqual(invalidated, ['sdr']);
  assert.equal(h.state.denoiseRuntime.hdr.generation, 0);
});

test('saving shared Denoise from linked SDR invalidates only the inactive HDR preview', async () => {
  const { context, state } = harness();
  vm.runInContext(declarations('invalidatePreview'), context);
  Object.assign(context, {
    cancelGeometryUnderlayer() {}, clearPreviewCapacityRecovery() {},
    clearGeometryMapCapacityRefusals() {}, cancelRoiCatchUp() {}, cancelRoiPanRefinement() {},
    renderCompareStatus() {}, updateExportAvailability() {}, renderViewerStatus() {},
  });
  state.currentView = 'sdr';
  state.adjustments.sdr = { linked_to_hdr: true };
  state.previewGeneration = { hdr: 8, sdr: 11 };
  state.previewCache = { hdr: { generation: 8 } };

  assert.equal(await context.persistDenoiseSettings(), true);
  assert.ok(state.previewGeneration.hdr > 8, 'inactive HDR needs the new shared settings');
  assert.equal(state.previewGeneration.sdr, 11, 'saving must not retire the active SDR render');
});

test('Denoise enable does not start analysis for a replacement photo after saving', async () => {
  const h = harness(), save = deferred();
  h.context.queueEditCommand = () => save.promise;
  let analyses = 0;
  h.state.gpuPreview.analyzeDenoiseProxy = async () => { analyses++; return true; };
  const pending = h.context.setDenoiseEnabled(true);
  h.replace();
  save.resolve(true);
  await pending;
  assert.equal(analyses, 0);
});

for (const fails of [false, true]) {
  test(`replaced Denoise analysis ignores stale ${fails ? 'failure' : 'success'}`, async () => {
    const h = harness(), analysis = deferred();
    h.state.gpuPreview.analyzeDenoiseProxy = () => analysis.promise;
    const oldRuntime = h.state.denoiseRuntime.hdr;
    const pending = h.context.recalculateDenoise();
    h.replace();
    if (fails) analysis.reject(new Error('old photo failure'));
    else analysis.resolve(true);
    assert.equal(await pending, false);
    assert.equal(oldRuntime.status, 'preparing');
    assert.equal(h.state.denoiseRuntime.hdr.status, 'ready');
    assert.deepEqual(h.calls.renders, []);
    assert.equal(h.calls.scopes, 0);
  });
}

test('queued Denoise slider work is discarded when its photo is replaced', async () => {
  const h = harness(), resolve = deferred();
  h.state.gpuPreview.resolveDenoiseProxy = controls => {
    h.calls.resolves.push(controls);
    return resolve.promise;
  };
  const first = h.context.updateLiveDenoiseControl('amount', 0.2);
  const second = h.context.updateLiveDenoiseControl('amount', 0.8);
  h.replace();
  resolve.resolve(true);
  await Promise.all([first, second]);
  assert.equal(h.calls.yielded, 2);
  assert.equal(h.calls.resolves.length, 1);
  assert.deepEqual(h.calls.renders, []);
  assert.equal(h.state.denoiseWholeFrameStale, undefined);
});

test('Denoise analysis and toggle still finish for their original photo', async () => {
  const h = harness();
  await h.context.setDenoiseEnabled(true);
  assert.equal(h.state.denoiseRuntime.hdr.status, 'ready');
  assert.deepEqual(h.calls.renders, ['hdr']);
  await h.context.setDenoiseEnabled(false);
  assert.equal(h.state.denoiseRuntime.hdr.status, 'off');
  assert.equal(h.calls.saves.length, 2);
});

test('Recalculate retries a failed save when enabling Denoise', async () => {
  const h = harness();
  let saves = 0;
  h.context.queueEditCommand = async () => {
    if (++saves === 1) throw Error('The save failed');
    return true;
  };
  await h.context.setDenoiseEnabled(true);
  assert.equal(h.state.denoiseRuntime.hdr.status, 'error');
  assert.match(h.state.denoiseRuntime.hdr.error, /try Recalculate/i);
  assert.equal(await h.context.recalculateDenoise('hdr', { force: true }), true);
  assert.equal(saves, 2);
  assert.equal(h.state.denoiseRuntime.hdr.status, 'ready');
});

test('Denoise enable retains its lane when the save spans a lane switch', async () => {
  const h = harness(), save = deferred();
  h.state.denoise = { enabled: true, controls: {}, analysis: {} };
  h.state.denoiseRuntime.sdr = { generation: 0, status: 'ready', dirty: true };
  h.context.queueEditCommand = () => save.promise;
  const lanes = [];
  h.state.gpuPreview.analyzeDenoiseProxy = async (_, lane) => { lanes.push(lane); return true; };
  const pending = h.context.setDenoiseEnabled(true);
  h.state.currentView = 'sdr';
  save.resolve(true);
  await pending;
  assert.deepEqual(lanes, ['hdr']);
});

test('replacing a document in the same session invalidates its old Denoise analysis', async () => {
  const h = harness(), analysis = deferred();
  h.state.gpuPreview.analyzeDenoiseProxy = () => analysis.promise;
  const pending = h.context.recalculateDenoise();
  h.replace();
  h.state.session.session_id = 'first';
  analysis.resolve(true);
  assert.equal(await pending, false);
  assert.deepEqual(h.calls.renders, []);
});

function renderer(fetch, globals = {}) {
  const context = vm.createContext({ window: {}, performance, console, fetch, AbortController, AbortSignal, DOMException, URLSearchParams,
    GPUTextureUsage: { TEXTURE_BINDING: 1, COPY_DST: 2 }, ...globals });
  for (const file of ['webgpu-shaders.js', 'webgpu-preview.js']) {
    vm.runInContext(frontendSource(file), context);
  }
  return new context.window.HDRWebGPUPreview(null);
}

test('Denoise reconstruction takes the server model after GPU or CPU publication', async () => {
  const raw = {a: .1}, floored = {a: .4}, version = "test";
  const description = {key: "source", source_width: 32, source_height: 16, version};
  const json = new TextEncoder().encode(JSON.stringify(description));
  const length = Math.ceil(json.length / 4) * 4;
  const body = new ArrayBuffer(4 + length + 16);
  new DataView(body).setUint32(0, length, true);
  const header = new Uint8Array(body, 4, length);
  header.fill(32); header.set(json);
  const jsonResponse = model => ({ok: true, status: 200, json: async () => model});
  for (const fallback of [false, true]) {
    const sent = [];
    const gpu = renderer(async (url, options) => {
      if (options.method === "POST") {
        sent.push(JSON.parse(options.body));
        return jsonResponse(floored);
      }
      if (url.includes("source=true")) return {ok: true, status: 200, headers: new Headers(),
        arrayBuffer: async () => body};
      if (url.includes("fallback_reason")) return jsonResponse(raw);
      return {ok: true, status: 204};
    }, {TextDecoder, HDRDenoiseMeasurement: {
      acquire: (_device, _key, signal, task) => task(signal),
      measure: async () => {
        if (fallback) throw new Error("Simulated memory refusal");
        return {model: raw, version, duration_ms: 1, measured_pixels: 512};
      },
    }});
    gpu.available = true;
    gpu.device = {};
    gpu.resourceMemorySnapshot = () => ({totals: {peakLogicalBytes: 0}});
    gpu.memoryBudgetBytes = () => 1000;
    const model = await gpu.fetchDenoiseModel("/api/session/test/denoise-model/hdr");
    assert.equal(model, floored);
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].model, raw);
    assert.equal(sent[0].route, fallback ? "CPU fallback" : undefined);
  }
});

test('cold Grade Fit prepares Grain with the native noise measurement', async () => {
  const h = harness();
  const requests = [];
  h.state.session.source = { width: 5202, height: 3464 };
  h.state.denoise.controls.method = 'clean_grain';
  const gpu = h.state.gpuPreview = renderer(async (url, options) => {
    requests.push([url, options?.method]);
    return url.includes('/denoise-measurement/')
      ? Response.json({ a: 0, b: 0, c: 0 }) : new Response(null, { status: 409 });
  });
  gpu.available = true;
  gpu.sessionId = 'first';
  gpu.deferDenoiseWarm = true;
  assert.equal(await h.context.recalculateDenoise(), false);
  assert.equal(requests.length, 2);
  assert.match(requests[0][0], /denoise-measurement\/hdr\?long_edge=5202&/);
  assert.match(requests[1][0], /denoise-grain\/hdr\?long_edge=1024&/);
  assert.equal(requests[1][1], 'POST');
  assert.equal(h.state.denoiseRuntime.hdr.status, 'dirty');
  assert.equal(h.state.denoiseRuntime.hdr.error, '');
  assert.equal(h.state.denoiseRuntime.hdr.dirty, true);
  assert.deepEqual(h.calls.renders, []);
});

test('Grade shares a Grain recalculation across generated renditions and isolates an authored SDR base', async () => {
  const h = harness();
  h.state.denoise.controls.method = 'clean_grain';
  h.state.denoiseRuntime.sdr = { generation: 0 };
  h.state.adjustments.sdr = { use_authored_base: true };
  const calls = [];
  h.state.gpuPreview.analyzeDenoiseProxy = async (_, lane, _grade, _edge, _revision, _source, _controls, refresh) => {
    calls.push([lane, refresh]);
    return true;
  };
  const calculate = (lane, force = false) => h.context.recalculateDenoise(lane, { force, renderAfter: false });

  assert.equal(await calculate('hdr', true), true);
  assert.equal(await calculate('sdr'), true);
  h.state.editDocument = { source: { luminance: { sdr_rendition: 'authored' } } };
  assert.equal(await calculate('sdr'), true);
  assert.equal(await calculate('sdr', true), true);
  assert.equal(await calculate('hdr'), true);
  h.state.adjustments.sdr.use_authored_base = false;
  assert.equal(await calculate('sdr', true), true);
  assert.equal(await calculate('hdr'), true);
  h.replace();
  assert.equal(await calculate('hdr'), true);

  assert.deepEqual(calls, [
    ['hdr', 1], ['sdr', 1], ['sdr', 0], ['sdr', 1],
    ['hdr', 1], ['sdr', 2], ['hdr', 2], ['hdr', 0],
  ]);
});

test('expired Grain tiles are not user cancels and a fresh preparation can be read', async () => {
  const requests = [];
  const uploads = [];
  let destroyed = 0;
  const gpu = renderer(async url => {
    requests.push(url);
    return url.includes('/old?') ? new Response(null, { status: 409 }) : new Response(new Uint8Array(64));
  });
  gpu.device = {
    createTexture: () => ({ destroy: () => { destroyed++; } }),
    queue: { writeTexture: (_, body) => uploads.push(body.byteLength) },
  };
  gpu.denoiseTileBudget = () => 0;
  const before = { url: '/denoise-grain/hdr', token: 'old' };
  const after = { url: before.url, token: 'new' };
  const frame = { width: 2, height: 2 };
  const tile = { x: 0, y: 0, ...frame };
  const load = grain => gpu.preparedGrainTile(grain, tile, frame);
  const expired = error => error.grainPreparationReplaced && error.name !== 'AbortError';
  await assert.rejects(load(before), expired);
  await assert.rejects(load(before), expired);
  assert.equal(requests.length, 1);
  assert.equal(destroyed, 1);
  assert.deepEqual(uploads, []);
  assert.equal((await load(after)).grainToken, 'new');
  assert.deepEqual(uploads, [64]);
});

test('prepared native Grain uploads at most two cores per fence and can reuse partial edges', async () => {
  const source = { width: 1025, height: 2 };
  const grain = { token: "native", url: "/grain" };
  const fetched = [], uploaded = [], fences = [];
  const gpu = renderer(async url => {
    const q = new URL(url, "https://test.invalid").searchParams;
    fetched.push(Number(q.get("x")));
    return new Response(new Uint8Array(Number(q.get("width")) * 2 * 16));
  });
  gpu.device = {
    createTexture: () => ({}),
    queue: {
      writeTexture: (_, body) => uploaded.push(body.byteLength),
      onSubmittedWorkDone: async () => fences.push([...uploaded]),
    },
  };
  const cores = [512, 512, 1].map((width, i) => ({ x: i * 512, y: 0, width, height: 2 }));
  const key = core => core.x;
  const load = () => gpu.loadPreparedGrainCores(grain, source, cores.filter(core => !gpu.denoiseTiles.has(key(core))),
    key, () => {}, () => true);
  await load();
  await load();
  assert.deepEqual(fetched, [0, 512, 1024]);
  assert.deepEqual(fences, [[16384, 16384], [16384, 16384, 32]]);
  assert.equal(gpu.denoiseTiles.get(1024).grainToken, grain.token);
  assert.equal(gpu.preparedGrainUploadBytes, 0);
});

test('CPU Clean Grain Fit bounds the native work per request and drains each upload', async () => {
  const source = { width: 1300, height: 870 };
  const grain = { token: 'cpu-fit', url: '/grain', width: 8660, height: 5784 };
  const region = { x: 119, y: 17, width: 1000, height: 191 };
  const covered = new Uint8Array(region.width * region.height);
  let staging = 0, fences = 0;
  const gpu = renderer(async url => {
    const q = new URL(url, 'https://test.invalid').searchParams;
    const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(key => Number(q.get(key)));
    assert.equal(Number(q.get('frame_width')), source.width);
    assert.equal(Number(q.get('frame_height')), source.height);
    assert.ok(w * grain.width / source.width <= 4096);
    assert.ok(h * grain.height / source.height <= 384);
    assert.equal(gpu.preparedGrainUploadBytes, w * h * 32);
    assert.equal(staging, w * h * 32);
    const bytes = new Uint8Array(w * h * 16);
    bytes[0] = x - region.x > 0 ? 1 : 0;
    bytes[1] = y - region.y;
    return new Response(bytes);
  });
  gpu.gpuAllocator = { deferRetirement(bytes) {
    assert.equal(staging, 0);
    staging = bytes;
    return () => { staging -= bytes; };
  } };
  const writes = [];
  gpu.device = {
    createTexture: () => ({}),
    queue: {
      writeTexture: ({ origin: { x, y } }, body, layout, { width, height }) => {
        const tag = new Uint8Array(body, 0, 2);
        assert.equal(tag[0], Number(x > 0));
        assert.equal(tag[1], y);
        assert.equal(layout.bytesPerRow, width * 16);
        for (let row = y; row < y + height; row++) {
          for (let col = x; col < x + width; col++) covered[row * region.width + col]++;
        }
        writes.push({ x, y, width, height });
      },
      onSubmittedWorkDone: async () => {
        fences++;
        assert.equal(fences, writes.length);
        assert.ok(staging > 0);
      },
    },
  };
  gpu.canRetainDenoiseTile = () => false;
  await gpu.preparedGrainTile(grain, region, source);
  assert.ok(writes.some(v => v.x > 0) && writes.some(v => v.y > 0));
  assert.ok(covered.every(count => count === 1));
  assert.equal(gpu.preparedGrainUploadBytes, 0);
  assert.equal(staging, 0);
});

test('a settled calibration retry refreshes stale shared-memory headroom without retrying permanent failures', async () => {
  const gpu = renderer(null, { HDRGrainRoute });
  gpu.available = true;
  gpu.device = {};
  gpu.grainMemorySample = { unifiedMemory: true, receivedAt: performance.now() - 6000 };
  let refreshes = 0, headroom = 50;
  gpu.grainMemorySnapshot = () => ({ budget_bytes: 1112, resident_bytes: 0, allocator_bytes: 0,
    app_headroom_bytes: headroom, requested_bytes: 100 });
  gpu.refreshGrainMemorySample = async () => { refreshes++; headroom = 200; };
  gpu.noteGrainFailure("temporary", { grainReason: "app_memory_ceiling" });
  gpu.noteGrainFailure("validation", { grainReason: "gpu_validation_error" });
  assert.equal(await gpu.grainFailureReadyForGrade("validation"), false);
  assert.equal(await gpu.grainFailureReadyForGrade("temporary", () => false), false);
  assert.equal(refreshes, 0);
  assert.equal(await gpu.grainFailureReadyForGrade("temporary"), true);
  assert.equal(refreshes, 1);
  assert.equal(gpu.startGrainRetry("temporary"), true);
  assert.equal(await gpu.grainFailureReadyForGrade("temporary"), false);
  assert.equal(refreshes, 1);
});

test('prepared Grain can warm a native viewport without allocating a GPU texture', async () => {
  const seen = [];
  const gpu = renderer(async url => {
    seen.push(new URLSearchParams(url.split('?')[1]));
    return new Response(null, { status: 204 });
  });
  const grain = { url: '/denoise-grain/hdr', token: 'viewport' };
  const region = { x: 1024, y: 512, width: 2048, height: 1024 };
  const result = await gpu.requestPreparedGrain(grain, region, { width: 7968, height: 5320 }, null, true);
  assert.equal(result.status, 204);
  assert.deepEqual(Object.fromEntries(seen[0]), {
    x: '1024', y: '512', width: '2048', height: '1024',
    frame_width: '7968', frame_height: '5320', warm_only: 'true',
  });
});

test('a stale edit revision retries against the latest edit without reporting an error', async () => {
  const h = harness(), first = deferred(), edit = deferred();
  h.state.editCommandQueue = edit.promise;
  const revisions = [];
  h.state.gpuPreview.analyzeDenoiseProxy = async (...args) => {
    revisions.push(args[4]);
    if (revisions.length === 1) {
      await first.promise;
      assert.equal(args.at(-1).isCurrent(), true);
      throw Object.assign(new Error('Stale Denoise revision dropped.'), { status: 409 });
    }
    return true;
  };
  const pending = h.context.recalculateDenoise('hdr', { renderAfter: false });
  first.resolve();
  await Promise.resolve();
  assert.equal(h.state.editRevision, 0);
  h.state.editRevision++;
  edit.resolve(true);
  assert.equal(await pending, true);
  assert.deepEqual(revisions, [0, 1]);
  assert.equal(h.state.denoiseRuntime.hdr.status, 'ready');
  assert.equal(h.state.denoiseRuntime.hdr.error, '');
});

test('source invalidation clears busy status and cancels the owning preparation', async () => {
  const h = harness(), result = deferred();
  let signal;
  h.state.gpuPreview.analyzeDenoiseProxy = async (...args) => {
    signal = args.at(-1).signal;
    return result.promise;
  };
  const pending = h.context.recalculateDenoise();
  assert.equal(h.state.denoiseRuntime.hdr.status, 'preparing');
  h.context.invalidateDenoisePreparation('hdr', { dirty: true });
  assert.equal(signal.aborted, true);
  assert.equal(h.state.denoiseRuntime.hdr.status, 'dirty');
  result.resolve(true);
  assert.equal(await pending, false);
  assert.deepEqual(h.calls.renders, []);
});

test('a rapid on-off-on and two slider releases prepare only the final saved controls', async () => {
  const h = harness();
  const settings = h.state.denoise;
  settings.controls.method = 'clean_grain';
  const controls = [];
  h.state.gpuPreview.analyzeDenoiseProxy = async (...args) => { controls.push(args[6]); return true; };
  const toggles = [h.context.setDenoiseEnabled(true), h.context.setDenoiseEnabled(false), h.context.setDenoiseEnabled(true)];
  const edits = [h.context.commitDenoiseControl('luminance', 0.3), h.context.commitDenoiseControl('luminance', 0.6)];
  await Promise.all([...toggles, ...edits]);
  assert.deepEqual(controls.map(value => value.luminance), [0.6]);
  assert.equal(h.state.denoiseRuntime.hdr.status, 'ready');
});


test('new, method-less and retired Simple Denoise use Clean Grain', () => {
  const h = harness();
  vm.runInContext(declarations('defaultDenoiseDocument'), h.context);
  const settings = h.state.denoise;
  h.context.loadDenoiseDocument({ denoise: { enabled: true, controls: { amount: 0.75 } } });
  assert.equal(h.state.denoise.controls.method, 'clean_grain');
  assert.equal(h.state.denoise.controls.amount, 0.75);
  h.context.loadDenoiseDocument({ denoise: { enabled: true, controls: { method: 'standard', detail_recovery: 0.27 } } });
  assert.equal(h.state.denoise.controls.method, 'clean_grain');
  assert.equal(h.state.denoise.controls.detail_recovery, 0.27);
  assert.equal(h.state.denoise.enabled, true);
  assert.deepEqual([h.state.denoiseRuntime.hdr.status, h.state.denoiseRuntime.sdr.status], ['dirty', 'dirty']);
  h.context.loadDenoiseDocument({});
  assert.equal(h.state.denoise.controls.method, 'clean_grain');
  assert.equal(h.state.denoise.controls.amount, 0.60);
  assert.equal(h.state.denoise.enabled, false);
  assert.notEqual(h.state.denoise, settings);
});

test('Denoise sliders and Splotch Size stay editable through preparation and error', () => {
  const h = harness();
  vm.runInContext(declarations('defaultDenoiseDocument'), h.context);
  const element = () => {
    const classes = new Set(), ancestors = new Map();
    return {
      classList: { toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); },
        contains: name => classes.has(name) },
      setAttribute() {}, querySelector: () => null,
      closest(selector) {
        if (!ancestors.has(selector)) ancestors.set(selector, element());
        return ancestors.get(selector);
      },
    };
  };
  Object.assign(h.context.els, Object.fromEntries([
    'Bypass', 'Method', 'GrainControls', 'Amount', 'Detail', 'AdvancedToggle',
    'CleanControls', 'CleanFringes', 'StrongerFringeRepair', 'StrongerMottleRemoval', 'HighIsoStrongerHaloCleanup', 'ProtectEdges', 'SplotchSize', 'Luminance', 'Color', 'Finest', 'Fine', 'Medium', 'Coarse',
    'Evenness', 'Splotches', 'Recalculate', 'Status', 'AmountValue', 'LuminanceValue', 'ColorValue',
    'DetailValue', 'FinestValue', 'FineValue', 'MediumValue', 'CoarseValue', 'EvennessValue', 'SplotchesValue',
  ].map(name => ['denoise' + name, element()])), { denoiseMicroSliders: [] });
  Object.assign(h.context, { valuesEqual: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    updateRangeVisual() {}, renderDenoiseNoiseViewControl() {} });
  h.state.denoise = { ...vm.runInContext("defaultDenoiseDocument()", h.context), enabled: true };
  for (const status of ['preparing', 'recalculating', 'error']) {
    h.state.denoiseRuntime.hdr.status = status;
    h.context.renderDenoiseControls();
    assert.equal(h.context.els.denoiseAmount.disabled, false, status);
    assert.equal(h.context.els.denoiseSplotchSize.disabled, false, status);
    assert.equal(h.context.els.denoiseRecalculate.disabled, status !== 'error', status);
  }
  h.state.denoise.controls.clean_splotches = false;
  h.context.renderDenoiseControls();
  const strongerRow = h.context.els.denoiseStrongerFringeRepair.closest('.denoise-stronger-fringe-row');
  assert.equal(strongerRow.classList.contains('hidden'), false);
  const rendererControls = () => h.context.denoiseRendererControls(h.state.denoise.controls);
  assert.equal(rendererControls().guardedFringes, false);
  assert.equal(h.context.els.denoiseCleanFringes.checked, true);
  assert.equal(h.context.els.denoiseStrongerFringeRepair.checked, false);
  assert.equal(h.context.els.denoiseStrongerFringeRepair.disabled, false);
  h.state.denoise.controls.stronger_fringe_repair = true;
  assert.equal(rendererControls().guardedFringes, true);
  h.state.denoise.controls.clean_fringes = false;
  h.context.renderDenoiseControls();
  assert.equal(strongerRow.classList.contains('hidden'), true);
  assert.equal(rendererControls().guardedFringes, false);
  assert.equal(h.context.els.denoiseStrongerFringeRepair.checked, true);
  assert.equal(h.context.els.denoiseStrongerFringeRepair.disabled, true);
  assert.equal(h.context.els.denoiseProtectEdges.checked, false);
  assert.equal(h.context.els.denoiseSplotchSize.disabled, true);
  assert.equal(h.context.els.denoiseProtectEdges.disabled, true);
  assert.equal(h.context.els.denoiseStrongerMottleRemoval.checked, true);
  assert.equal(h.context.els.denoiseStrongerMottleRemoval.disabled, true);
  // An older grade saved with splotch cleanup off shows the slider at 0%.
  assert.equal(h.context.els.denoiseSplotches.value, '0');
  assert.equal(h.context.els.denoiseSplotches.disabled, false);
  h.state.denoise.controls.clean_fringes = true;
  h.state.denoise.controls.clean_splotches = true;
  h.context.window.HDRDenoiseQuality = { preparedGrain: true };
  h.context.renderDenoiseControls();
  const mottle = h.context.els.denoiseStrongerMottleRemoval;
  assert.equal(mottle.closest('.checkbox-row').classList.contains('hidden'), true);
  assert.equal(mottle.disabled, true);
  assert.equal(h.context.els.denoiseSplotches.disabled, false);
  assert.equal(strongerRow.classList.contains('hidden'), false);
  h.state.denoise.controls.method = 'standard';
  h.context.renderDenoiseControls();
  assert.equal(strongerRow.classList.contains('hidden'), true);
});

test('Native CPU Clean Grain tiles only match the same fringe recipe', () => {
  const h = harness(), gpu = renderer();
  vm.runInContext(declarations('defaultDenoiseDocument'), h.context);
  const saved = vm.runInContext('defaultDenoiseDocument().controls', h.context);
  const controls = stronger => h.context.denoiseRendererControls({ ...saved, stronger_fringe_repair: stronger });
  const frame = { width: 1280, height: 720 };
  for (const stronger of [false, true]) {
    const grain = { ...frame, token: 'prepared', controls: controls(stronger) };
    assert.equal(gpu.nativePreparedGrain(frame, grain, controls(stronger)), true);
    assert.equal(gpu.nativePreparedGrain(frame, grain, controls(!stronger)), false);
  }
});

test('Native CPU Clean Grain tiles can never serve the opposite mottle recipe', () => {
  const h = harness(), gpu = renderer();
  vm.runInContext(declarations('defaultDenoiseDocument'), h.context);
  const saved = vm.runInContext('defaultDenoiseDocument().controls', h.context);
  assert.equal(saved.stronger_mottle_removal, true);
  const controls = enabled => h.context.denoiseRendererControls({ ...saved, stronger_mottle_removal: enabled });
  const frame = { width: 1280, height: 720 };
  for (const enabled of [false, true]) {
    const grain = { ...frame, token: 'prepared', controls: controls(enabled) };
    assert.equal(grain.controls.strongerMottleRemoval, enabled);
    assert.equal(gpu.nativePreparedGrain(frame, grain, controls(enabled)), true);
    assert.equal(gpu.nativePreparedGrain(frame, grain, controls(!enabled)), false);
  }
});

test('Missing mottle settings resolve to on in Grade, options and the native recipe match', async () => {
  const h = harness(), gpu = renderer();
  vm.runInContext(declarations('adaptiveDenoiseSizes', 'adaptiveResolveOptions'), h.context);
  const omitted = { method: 'clean_grain' };
  const on = h.context.denoiseRendererControls(omitted);
  assert.equal(on.strongerMottleRemoval, true);
  gpu.available = true;
  gpu.analyzeAdaptiveDenoise = async (...args) => args[7].strongerMottleRemoval;
  assert.equal(await gpu.analyzeDenoiseProxy("photo", "hdr", {}, 700, 0, "source", omitted), true);
  assert.equal(await gpu.analyzeDenoiseProxy("photo", "hdr", {}, 700, 0, "source",
    { ...omitted, stronger_mottle_removal: false }), false);
  for (const [value, expected] of [[undefined, true], [false, false], [true, true]]) {
    const controls = { ...on, strongerMottleRemoval: value };
    const options = h.context.window.adaptiveResolveOptions || vm.runInContext('adaptiveResolveOptions', h.context);
    assert.equal(options(controls).strongerMottleRemoval, expected);
    const frame = { width: 1280, height: 720 };
    const grain = { ...frame, token: 'mottle', controls };
    assert.equal(gpu.nativePreparedGrain(frame, grain, { ...on, strongerMottleRemoval: expected }), true);
    assert.equal(gpu.nativePreparedGrain(frame, grain, { ...on, strongerMottleRemoval: !expected }), false);
  }
});

test('Reset from Deep Clean prepares and draws the Clean Grain defaults', async () => {
  const h = harness();
  vm.runInContext(declarations('defaultDenoiseDocument', 'resetControlGroup'), h.context);
  h.state.denoise.controls.method = 'high_iso';
  let method;
  h.state.gpuPreview.analyzeDenoiseProxy = async (...args) => { method = args[6].method; return true; };
  const originalCommit = h.context.commitDenoiseControl;
  let pending;
  h.context.commitDenoiseControl = (...args) => { pending = originalCommit(...args); };
  h.context.resetControlGroup('denoise');
  await pending;
  assert.equal(h.state.denoise.controls.method, 'clean_grain');
  assert.equal(h.state.denoise.controls.amount, 0.60);
  assert.equal(method, 'clean_grain');
  assert.deepEqual(h.calls.renders, ['hdr']);
});


test("native Denoise cores cover overlapping consumers once, including physical photo edges", () => {
  const helpers = vm.runInNewContext(declarations("ADAPTIVE_DENOISE_TILE", "nativeDenoiseCores", "nativeDenoiseSourceRect")
    + "\n({ nativeDenoiseCores, nativeDenoiseSourceRect })");
  const frame = { width: 1741, height: 1205 };
  const picture = { x: 388, y: 388, width: 1288, height: 817 };
  const clarity = { x: 514, y: 500, width: 766, height: 552 };
  const cores = [...helpers.nativeDenoiseCores(picture, frame), ...helpers.nativeDenoiseCores(clarity, frame)];
  const key = ({ x, y }) => x + "," + y;
  const union = new Map(cores.map(core => [key(core), core]));
  assert.equal(union.size, 12);
  assert.ok(cores.length > union.size);
  assert.deepEqual({ ...union.get("1536,1024") }, { x: 1536, y: 1024, width: 205, height: 181 });
  for (const core of union.values()) assert.equal(core.x % 16 + core.y % 16, 0);

  // Unpadded consumer boundaries snap first, including a consumer exactly
  // on core boundaries. The margin is then added once, clipped to the photo.
  assert.deepEqual({ ...helpers.nativeDenoiseSourceRect(picture, frame, 106) },
    { x: 0, y: 0, width: 1741, height: 1205 });
  assert.deepEqual({ ...helpers.nativeDenoiseSourceRect({ x: 512, y: 512, width: 512, height: 512 }, frame, 106) },
    { x: 406, y: 406, width: 724, height: 724 });
  assert.deepEqual({ ...helpers.nativeDenoiseSourceRect({ x: 513, y: 511, width: 511, height: 514 }, frame, 106) },
    { x: 406, y: 0, width: 724, height: 1205 });
});

test("source bypass requires every ready core from the same native preparation and epoch", () => {
  const context = vm.createContext({ window: {}, performance });
  for (const name of ["webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const gpu = new context.window.HDRWebGPUPreview(null);
  const frame = { sessionId: "photo", lane: "hdr", longEdge: 7300, geometrySignature: "{}",
    sourceIdentity: "source", sourceEpoch: 9, pixelFormat: "rgba16float", workingSpace: "acescg",
    width: 7300, height: 5003, preparation: 4 };
  const options = { boundedPresentation: true };
  const selector = gpu.denoiseSourceSelector = {
    selected: "resolved", identity: "photo:hdr:7300:{}:source", generation: 4,
    controls: { method: "clean_grain", colorSplotches: 1 }, cache: {
      algorithmVersion: vm.runInContext("ADAPTIVE_DENOISE_ALGORITHM_VERSION", context),
      grain: { gpu: true, fitKey: "fit", width: frame.width, height: frame.height },
    },
  };
  gpu.nativeDenoiseCoreSource = frame;
  const region = { x: 406, y: 0, width: 1236, height: 618,
    denoiseCoreCoverage: { x: 512, y: 0, width: 1024, height: 512 } };
  const source = () => gpu.residentNativeDenoiseSource(region, options, "photo", "hdr", 7300, "{}", "source");
  const prefix = gpu.nativeDenoiseCorePrefix(frame, selector, true, false);
  const first = { ready: true }, last = { ready: false };
  gpu.denoiseTiles.set(prefix + "|512,0", first);
  assert.equal(source(), null);
  gpu.denoiseTiles.set(prefix + "|1024,0", last);
  assert.equal(source(), null);
  last.ready = true;
  assert.deepEqual(Array.from(source().entries), [first, last]);
  assert.equal(source().proxy.texture, undefined);
  selector.controls.colorSplotches = .5;
  assert.equal(source(), null, "a new strength cannot reuse already blended colour cores");
  selector.controls.colorSplotches = 1;
  selector.controls.grainEvenness = .7;
  assert.deepEqual(Array.from(source().entries), [first, last], "Evenness reuses the exact same resolved colour cores");
  delete selector.controls.grainEvenness;
  selector.generation += 1;
  assert.equal(source(), null);
  selector.generation -= 1;
  gpu.proxies.set("repaired", { ...frame, sourceEpoch: 10 });
  assert.equal(source(), null);
  gpu.proxies.delete("repaired");
  options.noiseView = true;
  assert.equal(source(), null);
});

test("CPU native core upload releases staging accounting on mid-pair abort and survives scale retirement", async () => {
  const gpu = renderer(null);
  let deferredBytes = 0, submittedWaits = 0, destroyedTextures = 0;
  gpu.gpuAllocator = {
    register(entry) { return entry; },
    unregister() {},
    touch() {},
    release() {},
    deferRetirement(bytes) {
      deferredBytes += bytes;
      return () => { deferredBytes -= bytes; };
    },
  };
  gpu.device = {
    createTexture() { return { destroy() { destroyedTextures += 1; } }; },
    queue: {
      writeTexture() {},
      async onSubmittedWorkDone() { submittedWaits += 1; },
    },
  };
  const grain = { token: "tok-1", stale: false };
  const source = { width: 1024, height: 512 };
  let active = true;
  const loaded = [];
  let firstLoaded;
  const waitFirst = new Promise(resolve => { firstLoaded = resolve; });
  gpu.requestPreparedGrain = async (_grain, core) => ({
    async arrayBuffer() {
      if (core.x === 512) {
        await waitFirst;
        active = false;
      }
      return new ArrayBuffer(core.width * core.height * 16);
    },
  });
  await assert.rejects(
    gpu.loadPreparedGrainCores(
      grain, source,
      [{ x: 0, y: 0, width: 512, height: 512 }, { x: 512, y: 0, width: 512, height: 512 }],
      core => `grain-core|tok-1|${core.x},${core.y}`,
      key => { loaded.push(key); firstLoaded(); },
      () => active,
    ),
    { name: "AbortError" },
  );
  assert.equal(gpu.preparedGrainUploadBytes, 0, "staging bytes always release on abort");
  assert.equal(deferredBytes, 0, "allocator retirement always releases on abort");
  assert.equal(submittedWaits, 1, "completed texture upload still fences before returning");
  assert.equal(destroyedTextures, 0);
  assert.deepEqual(loaded, ["grain-core|tok-1|0,0"]);

  // Scale change on CPU route drops legacy halo tiles but keeps native CPU cores.
  gpu.denoiseTiles.set("legacy-halo", { texture: { destroy() { destroyedTextures += 1; } }, byteSize: 64, ready: true });
  gpu.lastPresentedFrame = { sessionId: "s", lane: "hdr", longEdge: 2000 };
  gpu.presentationTarget = { byteSize: 0, texture: { destroy() {} } };
  gpu.denoiseSourceSelector = { cache: { grain } };
  await gpu.retireDenoiseZoomResources("s", "hdr", 7300, false);
  assert.equal(gpu.denoiseTiles.has("grain-core|tok-1|0,0"), true);
  assert.equal(gpu.denoiseTiles.has("legacy-halo"), false);
});

test("paused Denoise release flushes its deferred save on photo switch without double-saving", async () => {
  const h = harness();
  const { state, context } = h;
  state.session.source = { width: 1200, height: 800 };
  state.denoise.enabled = true;
  state.denoise.controls.method = "clean_grain";
  state.denoise.controls.amount = 0.8;
  state.denoiseRuntime.hdr.status = "ready";
  let finishWarm;
  const warmPromise = new Promise(resolve => { finishWarm = resolve; });
  state.gpuPreview.pendingGradeDenoiseGrainFit = () => warmPromise;
  context.gradeDenoiseGrainFitRequest = () => ({ fitKey: "k" });
  const savedSessions = [];
  context.persistDenoiseSettings = async () => {
    savedSessions.push(state.session?.session_id);
    return true;
  };
  const committing = context.commitDenoiseControl("amount");
  await Promise.resolve();
  assert.deepEqual(savedSessions, [], "save waits while warm calibration runs");
  assert.ok(state.deferredDenoisePersist, "deferred save is registered");
  // Simulate retireActiveSession flushing before installing the replacement photo.
  await context.flushDeferredDenoisePersist();
  state.session = { session_id: "second", source: { width: 1200, height: 800 } };
  finishWarm();
  await committing;
  assert.deepEqual(savedSessions, ["first"], "flushed once for the outgoing photo and never saved onto the new photo");
  assert.equal(state.deferredDenoisePersist, null);
});

test("packed Color Splotches refusal keeps a warm blended view within the same budget", () => {
  const gpu = renderer(null, require("../frontend/viewport-request.js"));
  const proxy = {
    sessionId: "s", lane: "hdr", geometrySignature: "{}", sourceIdentity: "src",
    sourceEpoch: 1, width: 2048, height: 2048, pixelFormat: "rgba16float", workingSpace: "acescg",
  };
  let evicted = 0, waited = 0;
  gpu.waitForSubmittedWork = async () => { waited += 1; return true; };
  gpu.evictGpuCacheEntry = () => { evicted += 1; };
  const viewport = [{ haloRect: { x: 0, y: 0, width: 512, height: 512 } }];
  gpu.nativeDenoiseBudget = () => 512 ** 2 * 16 - 1;
  const plan = bpp => gpu.planTiledNativeInputs(proxy, viewport, [],
    bpp === 16 ? "packed" : "blended", bpp, 0, 0, false, false, null, bpp === 16);
  const half = plan(8);
  const [key] = half.cores.keys();
  gpu.denoiseTiles.set(key, { byteSize: 512 ** 2 * 8, ready: true, texture: { destroy() {} } });
  assert.equal(plan(16), null);
  assert.equal(gpu.denoiseTiles.get(key).ready, true);
  assert.equal(plan(8).evict.length, 0);
  assert.equal(evicted, 0, "warm blended cores stay intact when packed view exceeds budget");
  assert.equal(waited, 0, "budget refusal avoids waiting on a queue fence");
});

test("shared Denoise save refreshes the visible comparison pane after commit", async () => {
  const h = harness();
  const { state, context } = h;
  state.compareLayout = "split-vertical";
  state.compareMode = "renditions";
  state.editRevision = 1;
  state.laneSwitchGeneration = 0;
  const comparisons = [];
  let finishSave;
  context.queueEditCommand = async () => {
    await new Promise(resolve => { finishSave = resolve; });
    state.editRevision = 2;
    return true;
  };
  context.renderComparisonPreview = async (lane, options) => {
    comparisons.push({ lane, force: options?.force, revision: state.editRevision });
    return true;
  };
  const saving = context.persistDenoiseSettings();
  assert.deepEqual(comparisons, [], "comparison pane waits for the saved revision");
  finishSave();
  assert.equal(await saving, true);
  assert.deepEqual(comparisons, [{ lane: "sdr", force: true, revision: 2 }]);
});

test("quick lane switch flushes deferred and pending shared Denoise saves before rendering", async () => {
  const h = harness();
  const { state, context } = h;
  vm.runInContext(declarations("switchLane", "resetLaneCompareHold", "cancelLaneComparePresentation"), h.context);
  state.compareLayout = "single";
  state.editRevision = 1;
  state.laneSwitchGeneration = 0;
  state.previewGeneration = { hdr: 1, sdr: 1 };
  state.adjustments = { hdr: { luma_curve: [] }, sdr: { luma_curve: [] } };
  state.denoise.enabled = true;
  state.denoiseRuntime.sdr = { generation: 0, status: "ready", dirty: false };
  const events = [];
  let finishSave;
  context.queueEditCommand = async () => {
    events.push("save:start");
    await new Promise(resolve => { finishSave = resolve; });
    state.editRevision += 1;
    events.push(`save:done:rev${state.editRevision}`);
    return true;
  };
  let deferredRun = 0;
  state.deferredDenoisePersist = {
    run() {
      deferredRun += 1;
      return context.persistDenoiseSettings();
    },
  };
  Object.assign(context, {
    cancelGeometryUnderlayer() {},
    endBeforePeek() {},
    abandonPerspectiveDraft() {},
    syncGlobalEditState: async () => true,
    cacheReady: () => false,
    suspendGradeInstruments() {},
    retainDenoisedComparison: async () => {},
    currentCurveValues: () => [],
    renderLocalAdjustments() {},
    syncCurveControlsFromState() {},
    renderCurveChannelTabs() {},
    drawCurveEditor() {},
    renderReadouts() {},
    gpuPreviewEligible: () => false,
    transientGpuRefusal: () => false,
    previewSourceCapacityRefused: () => false,
    settledProxyLongEdge: () => 1200,
    scopeLongEdge: () => 640,
    refreshOverlay: async () => {},
    refreshScopes: async () => {},
    prepareInactivePreview() {},
    renderPreviewForLane: async (lane) => {
      events.push(`render:${lane}:rev${state.editRevision}`);
      return true;
    },
  });
  const switching = context.switchLane("sdr");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(deferredRun, 1);
  assert.deepEqual(events, ["save:start"], "incoming lane does not render before deferred Denoise save commits");
  finishSave();
  await switching;
  assert.deepEqual(events, ["save:start", "save:done:rev2", "render:sdr:rev2"]);

  // Also cover an already-in-flight shared Denoise save when switching back.
  events.length = 0;
  const inFlight = context.persistDenoiseSettings();
  const switchingBack = context.switchLane("hdr");
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ["save:start"], "incoming lane waits for in-flight shared Denoise save");
  finishSave();
  await Promise.all([inFlight, switchingBack]);
  assert.deepEqual(events, ["save:start", "save:done:rev3", "render:hdr:rev3"]);
});

test("opening split Compare during a pending shared Denoise save waits and renders the saved revision", async () => {
  const h = harness();
  const { state, context } = h;
  vm.runInContext(declarations("renderComparisonPreview", "comparisonNeedsDenoise", "comparisonDenoiseNotice",
    "clearComparisonPreview", "renderComparisonLabels"), h.context);
  state.compareLayout = "split-vertical";
  state.compareMode = "renditions";
  state.editRevision = 1;
  state.laneSwitchGeneration = 0;
  state.previewGeneration = { hdr: 1, sdr: 1 };
  state.previewCache = { hdr: null, sdr: null };
  state.denoise.enabled = true;
  state.denoiseRuntime.sdr = { generation: 0, status: "ready", dirty: false, showOriginal: false };
  const drawnRevisions = [];
  let finishSave;
  context.els = {
    previewSecondaryPane: { dataset: {} },
    comparisonCanvas: { style: { display: "none" } },
    comparisonImage: { style: { display: "none" }, removeAttribute() {} },
  };
  context.invalidatePreview = (lane) => {
    state.previewGeneration[lane] = (state.previewGeneration[lane] || 0) + 1;
  };
  context.gradeSourceIdentity = () => "source";
  context.settledProxyLongEdge = () => 1200;
  context.applyZoomGeometry = () => {};
  context.renderCompareStatus = () => {};
  context.applyComparisonUrl = async () => true;
  context.queueEditCommand = async () => {
    await new Promise(resolve => { finishSave = resolve; });
    state.editRevision = 2;
    return true;
  };
  context.renderPreviewForLane = async (lane) => {
    drawnRevisions.push({ lane, rev: state.editRevision, gen: state.previewGeneration[lane] });
    state.previewCache[lane] = {
      generation: state.previewGeneration[lane],
      geometrySignature: "",
      url: `blob:rev${state.editRevision}`,
    };
    return true;
  };

  const saving = context.persistDenoiseSettings();
  const comparing = context.renderComparisonPreview("sdr", { force: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(drawnRevisions, [], "comparison preview does not fetch or cache pre-save pixels");
  finishSave();
  await Promise.all([saving, comparing]);
  assert.ok(drawnRevisions.length >= 1 && drawnRevisions.every(r => r.rev === 2),
    `expected only rev 2 comparison draws, got ${JSON.stringify(drawnRevisions)}`);
  assert.equal(state.comparisonRenderedLane, "sdr");
  assert.equal(state.comparisonRenderedGeneration, state.previewGeneration.sdr);
});

test("HDR -> SDR -> HDR round-trip during a pending shared Denoise save still refreshes split Compare", async () => {
  const h = harness();
  const { state, context } = h;
  vm.runInContext(declarations("switchLane", "resetLaneCompareHold", "cancelLaneComparePresentation",
    "renderComparisonPreview", "comparisonNeedsDenoise", "comparisonDenoiseNotice",
    "clearComparisonPreview", "renderComparisonLabels"), h.context);
  state.compareLayout = "split-vertical";
  state.compareMode = "renditions";
  state.editRevision = 1;
  state.laneSwitchGeneration = 0;
  state.previewGeneration = { hdr: 1, sdr: 1 };
  state.previewCache = { hdr: null, sdr: null };
  state.comparisonRenderedLane = "sdr";
  state.comparisonRenderedGeneration = 1;
  state.comparisonRenderedGeometry = "";
  state.adjustments = { hdr: { luma_curve: [] }, sdr: { luma_curve: [] } };
  state.denoise.enabled = true;
  state.denoiseRuntime.sdr = { generation: 0, status: "ready", dirty: false, showOriginal: false };
  const drawn = [];
  let finishSave;
  context.els = {
    previewSecondaryPane: { dataset: {} },
    comparisonCanvas: { style: { display: "none" } },
    comparisonImage: { style: { display: "block" }, removeAttribute() {} },
  };
  context.invalidatePreview = (lane) => {
    state.previewGeneration[lane] = (state.previewGeneration[lane] || 0) + 1;
  };
  Object.assign(context, {
    cancelGeometryUnderlayer() {},
    endBeforePeek() {},
    abandonPerspectiveDraft() {},
    syncGlobalEditState: async () => true,
    cacheReady: (lane) => lane === "hdr",
    renderLocalAdjustments() {},
    gradeSourceIdentity: () => "source",
    settledProxyLongEdge: () => 1200,
    applyZoomGeometry() {},
    renderCompareStatus() {},
    applyComparisonUrl: async () => true,
    queueEditCommand: async () => {
      await new Promise(resolve => { finishSave = resolve; });
      state.editRevision = 2;
      return true;
    },
    renderPreviewForLane: async (lane) => {
      drawn.push({ lane, rev: state.editRevision });
      state.previewCache[lane] = {
        generation: state.previewGeneration[lane],
        geometrySignature: "",
        url: `blob:rev${state.editRevision}`,
      };
      return true;
    },
  });

  const saving = context.persistDenoiseSettings();
  const toSdr = context.switchLane("sdr");
  const backToHdr = context.switchLane("hdr");
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(drawn, [], "comparison does not redraw before save commits");
  finishSave();
  await Promise.all([saving, toSdr, backToHdr]);
  assert.deepEqual(drawn, [{ lane: "sdr", rev: 2 }]);
  assert.equal(state.comparisonRenderedLane, "sdr");
  assert.equal(state.comparisonRenderedGeneration, state.previewGeneration.sdr);
});

test("cold 9000×512 resident Clean Grain delivery calibrates CN at zero Evenness", async () => {
  const calls = {targets: [], reserved: [], submitted: 0, uploads: 0};
  const gpu = renderer(null, {
    GPUBufferUsage: {STORAGE: 1, COPY_SRC: 2, MAP_READ: 4, COPY_DST: 8},
    GPUMapMode: {READ: 1},
  });
  gpu.device = {
    limits: {maxTextureDimension2D: 16384, maxBufferSize: 524288, maxStorageBufferBindingSize: 524288},
    createBuffer: ({size}) => ({size, destroy() {}, async mapAsync() {}, getMappedRange() {
      const statistics = new Float32Array(size / 4);
      for (let i = 0; i < statistics.length; i += 4) statistics.set([1, 2, 1, 1], i);
      return statistics.buffer;
    }}),
    createCommandEncoder: () => ({copyBufferToBuffer() {}, finish() {}}),
    queue: {submit: () => calls.submitted++},
    pushErrorScope() {}, async popErrorScope() {},
  };
  gpu.denoiseGrainFits = new Map();
  gpu.ensureSplitCleanGrainPipelines = gpu.ensureGrainFitPipeline = async () => ({});
  gpu.createAdaptiveDenoiseScratch = () => ({textures: {}});
  gpu.reserveDenoiseGpu = async (_key, allocations) => { calls.reserved.push(allocations); };
  gpu.loadProxyRegion = async () => { calls.uploads++; throw Error("Delivery already owns its native texture"); };
  const source = {width: 9000, height: 512, pixelFormat: "rgba16float", workingSpace: "acescg", texture: {}};
  const controls = {method: "clean_grain", amount: .6, luminance: .5, colorNoise: .5, detailRecovery: .5,
    grainEvenness: 0, colorSplotches: .5, strongerMottleRemoval: true};
  const request = {sessionId: "wide", lane: "hdr", native: source.width, model: {}, controls,
    current: () => true};
  gpu.encodeAdaptiveDenoise = (_encoder, _selector, _weights, _sizes, target, _out, _origin, resident) => {
    assert.equal(resident, source);
    calls.targets.push([target.x, target.y, target.width, target.height]);
    return {paramBuffer: {destroy() {}}};
  };
  const calibration = await gpu.calibrateDenoiseGrain(request, {deliveryGrainSource: source});
  assert.equal(calibration.width, 9000);
  assert.equal(calibration.height, 512);
  assert.equal(calibration.fit.length, 2);
  assert.ok(calibration.fit.every(([scale, offset]) => scale > .7 && scale < .71 && offset === 0));
  // This deliberately small readback limit admits the real strip, not a 9000² estimate.
  assert.deepEqual(calls.targets, [[0, 0, 9000, 512]]);
  assert.equal(calls.reserved[0].sourceStrip, 0);
  assert.equal(calls.reserved[0].uploadAndResponses, 0);
  assert.equal(calls.submitted, 1);
  assert.equal(calls.uploads, 0);
  const withoutCn = await gpu.calibrateDenoiseGrain({...request, controls: {...controls, strongerMottleRemoval: false}},
    {deliveryGrainSource: source});
  // The later shared reference calibration is also used with CN off.
  assert.deepEqual(withoutCn.fit, calibration.fit);
  assert.equal(calls.submitted, 2);
});

test("unfused Clean Grain dispatches fit their slots and retain the zero-Evenness CN guide", () => {
  const gpu = renderer(null, {GPUBufferUsage: {UNIFORM: 1, COPY_DST: 2}});
  const texture = {createView: () => ({})};
  const stages = new Proxy({}, {get: (_, name) => name === "boxXY" || name === "bandXY" ? undefined : name});
  gpu.adaptiveDenoisePipelines = {
    split: stages, splitLayouts: {}, dummySampled: texture, dummyStorage32: texture, dummyStorage16: texture,
  };
  for (const guardedFringes of [false, true]) {
    const invoked = [];
    let slot, stage, uniform;
    gpu.device = {
      limits: {maxBufferSize: 1 << 20},
      createBindGroup: descriptor => descriptor,
      createBuffer: ({size}) => ({size}),
      queue: {writeBuffer: (buffer, start, values) => {
        assert.equal(start, 0);
        assert.equal(buffer.size, values.byteLength);
        uniform = values;
      }},
    };
    const encoder = {beginComputePass: () => ({
      setPipeline: value => { stage = value; },
      setBindGroup: (_index, group, [offset]) => {
        const {buffer, size} = group.entries.find(({binding}) => binding === 6).resource;
        assert.ok(offset + size <= buffer.size);
        slot = offset / 4;
      },
      dispatchWorkgroups: (x, y) => {
        assert.ok(x > 0 && y > 0);
        invoked.push({stage, slot});
      },
      end() {},
    })};
    const fit = [[.7, .2], [.8, .3]];
    const rect = {x: 0, y: 0, width: 144, height: 128};
    const planes = Object.fromEntries(["n", "h", "q", "cn"].map(name => [name, Array(32).fill(texture)]));
    const grain = {split: true, fit};
    const model = {a: .001, b: .001, c: 0, band_sigmas: Array(3).fill([1, .6, .36, .21, .12])};
    const {dispatches, tiles} = gpu.encodeAdaptiveDenoise(encoder,
      {cache: {grain, model, adaptiveScratch: {margin: 384, planes}}}, [.6, .5, .5, .5],
      {method: "clean_grain", grainEvenness: 0, colorSplotches: .5, cleanSplotches: true, cleanFringes: true,
        strongerMottleRemoval: true, protectColorEdges: true, splotchSize: "large", guardedFringes},
      rect, {texture}, rect, {...rect, texture});
    assert.equal(tiles, 1);
    assert.equal(dispatches, invoked.length);
    const deltas = invoked.filter(row => row.stage === "delta").map(({slot}) => [
      uniform[slot + 20], uniform[slot + 19], uniform[slot + 27],
    ]);
    assert.deepEqual(deltas, fit.map(([scale, offset]) => [-1, Math.fround(scale), Math.fround(offset)]));
    assert.ok(invoked.some(({stage, slot}) => stage === "mottleOutput" && uniform[slot + 21] === 0));
  }
});

test("the Clean Grain delivery smoke rejects a bypass of either encoder rendition", () => {
  const {verifyCnDeliveryInputs} = require("./helpers/cn-delivery-inputs.cjs");
  const off = {hdr_f16: "hdr off", sdr_jpeg: "sdr off"};
  const on = {hdr_f16: "hdr on", sdr_jpeg: "sdr on"};
  for (const renderer of ["gpu", "cpu"]) {
    verifyCnDeliveryInputs(renderer, on, off);
    assert.throws(() => verifyCnDeliveryInputs(renderer, {...on, hdr_f16: off.hdr_f16}, off), /HDR delivery/);
    assert.throws(() => verifyCnDeliveryInputs(renderer, {...on, sdr_jpeg: off.sdr_jpeg}, off), /SDR delivery/);
  }
});

test("a padded Clean Grain request can reuse the validated reads but a wider tile plan still needs its source", () => {
  const context = vm.createContext({ window: {}, performance, HDRViewportRequest: require("../frontend/viewport-request.js").HDRViewportRequest });
  for (const name of ["webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const gpu = new context.window.HDRWebGPUPreview(null);
  const frame = gpu.nativeDenoiseCoreSource = {
    sessionId: "test", lane: "hdr", longEdge: 4000, geometrySignature: "{}", sourceIdentity: "source",
    sourceEpoch: 7, pixelFormat: "rgba16float", workingSpace: "acescg", width: 4000, height: 3000, preparation: 8,
  };
  const selector = gpu.denoiseSourceSelector = {
    selected: "resolved", identity: "test:hdr:4000:{}:source", generation: 8,
    controls: { method: "clean_grain", cleanSplotches: true, colorSplotches: 1 },
    cache: { algorithmVersion: vm.runInContext("ADAPTIVE_DENOISE_ALGORITHM_VERSION", context),
      grain: { gpu: true, fitKey: "test", width: 4000, height: 3000 } },
  };
  const options = { boundedPresentation: true, gradePreview: true };
  const prefix = gpu.nativePackedDenoisePrefix(options, frame, selector);
  assert.ok(prefix);
  const rect = { x: 256, y: 256, width: 1536, height: 1024 };
  const region = { ...rect, denoiseCoreCoverage: { x: 512, y: 512, width: 1024, height: 512 } };
  const source = () => gpu.residentNativeDenoiseSource(region, options, "test", "hdr", 4000, "{}", "source");
  const core = { ready: true, byteSize: 512 * 512 * 16 };
  const key = prefix + "|512,512";
  gpu.denoiseTiles.set(key, core);
  assert.equal(source(), null);
  const remember = (region, keys) => gpu.rememberNativeDenoiseSource({ ...frame, region }, selector,
    prefix, keys && new Map(keys.map(k => [k, {}])));
  remember(rect, [key]);
  const other = { ...rect, x: 1792 };
  const otherKey = prefix + "|2048,512";
  gpu.denoiseTiles.set(otherKey, { ...core });
  remember(other, [otherKey]);
  assert.deepEqual(Array.from(source().entries), [core], "return to the first view without another raw upload");
  remember({ ...rect, x: 0 }, null);
  assert.deepEqual(Array.from(source().entries), [core], "a partial pan cannot replace complete coverage");
  const candidate = source();
  assert.deepEqual(Array.from(candidate.entries), [core]);
  gpu.nativeDenoiseBudget = () => 3 * core.byteSize;
  const plan = width => gpu.planTiledNativeInputs(candidate.proxy,
    [{ haloRect: { x: 512, y: 512, width, height: 512 } }], [], prefix, 16, 0, 256, false);
  assert.deepEqual(Array.from(plan(512).cores.keys()), [key]);
  assert.equal(plan(513), null, "one new pixel across the boundary needs a second core");
  region.x++;
  assert.equal(source(), null);
  region.x--;
  core.ready = false;
  assert.equal(source(), null);
  core.ready = true;
  selector.cache.grain.fitKey = "changed";
  assert.equal(source(), null);
  selector.cache.grain.fitKey = "test";
  gpu.denoiseTiles.delete(key);
  assert.equal(source(), null);
  const otherSource = gpu.residentNativeDenoiseSource({ ...other,
    denoiseCoreCoverage: { x: 2048, y: 512, width: 1024, height: 512 } },
    options, "test", "hdr", 4000, "{}", "source");
  assert.deepEqual(Array.from(otherSource.entries), [gpu.denoiseTiles.get(otherKey)],
    "losing a core in one view leaves the other view usable");
});
