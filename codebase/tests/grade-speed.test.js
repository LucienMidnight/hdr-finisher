const assert = require('node:assert/strict');
const vm = require('node:vm');
const { test } = require('node:test');
const { frontendSource, declarations } = require('./frontend-source.js');
const { HDRGpuParamLayout } = require('../frontend/gpu-param-layout.js');
const { HDRViewportRequest } = require('../frontend/viewport-request.js');

const context = vm.createContext({ window: { HDRViewportRequest }, HDRViewportRequest, performance: { now: () => 0 }, console,
  HDRTone: require('../frontend/tone-engine.js'),
  GPUTextureUsage: { TEXTURE_BINDING: 4, COPY_DST: 2, RENDER_ATTACHMENT: 16 },
  GPUBufferUsage: { STORAGE: 1, COPY_DST: 2 } });
vm.runInContext(frontendSource('graph-scale.js'), context);
vm.runInContext(frontendSource('webgpu-shaders.js'), context);
vm.runInContext(frontendSource('webgpu-preview.js'), context);
const Preview = context.window.HDRWebGPUPreview;
const indices = HDRGpuParamLayout.indices;

test('a smaller HSL view can replace an over-cap tile engine after its fence', () => {
  const preview = new Preview(null);
  const scratch = 221_100_000;
  const view = 191_100_000;
  preview.hslSelectionResources.set({}, { byteSize: scratch });
  preview.gpuAllocator = { usedBytes: () => 999_000_000, budgetBytes: 1_000_000_000 };
  assert.equal(preview.tiledHslSwapRefusal(view, scratch), null);
  assert.equal(preview.tiledHslSwapRefusal(view), 'fits-cap');
  preview.hslRetiringBytes = 10_000_000;
  assert.equal(preview.tiledHslSwapRefusal(view, scratch), 'fits-cap');
  preview.hslRetiringBytes = 0;
  assert.equal(preview.tiledHslSwapRefusal(view, 180_000_000), 'fits-cap');
  preview.hslSelectionResources.clear();
  preview.hslSelectionResources.set({}, { byteSize: 12_000_000 });
  assert.equal(preview.tiledHslSwapRefusal(16_000_000, 12_000_000), 'admit-allocator');
});

test('scheduled coarse requests reach the renderer without downgrading settled requests', async () => {
  const requests = [];
  const state = { currentView: 'hdr', session: { session_id: 'grain-test', source: { width: 7968, height: 5320 } },
    previewGeneration: { hdr: 1 }, gpuDraftRefusals: {}, adjustments: {},
    denoise: { hdr: { enabled: false, controls: {} } }, denoiseRuntime: { hdr: {} },
    gpuPreview: { render: async (...args) => { requests.push(args.at(-1)); return null; } } };
  const ui = vm.createContext({ state, performance, geometryDraftActive: () => false,
    gpuPreviewEligible: () => true, geometrySignature: () => '{}', localsBypassed: () => true,
    gpuLumaMaskOverlayOptions: () => null, gpuFrameSizeAt: () => ({ width: 1024, height: 683 }),
    denoiseNoiseViewActive: () => false, sampleCurvePoints() {}, projectReferenceWhiteNits: () => 203,
    currentWholeFrameKey: () => 'mock-whole-frame',
    gradeGrainAction: () => null, resolveGpuViewport: async () => ({ frameSize: { width: 1024, height: 683 }, viewport: null }), window: { HDRViewportRequest: { covers: () => false } }, liveGradeGrainSelected: () => null, nativeGeometryViewportActive: () => null, nativeDenoiseViewport: () => null, els: { previewCanvas: { style: {} } }, gradeSourceIdentity: () => null, cancelGeometryUnderlayer: () => null });
  vm.runInContext(declarations('renderGpuDraftInner', 'renderGpuDraftForView') + '\nglobalThis.render = renderGpuDraftInner;', ui);
  for (const request of [{ tier: 'refinement', coarse: true }, { tier: 'interactive' }, { tier: 'settled' }]) {
    await ui.render('hdr', { ...request, longEdge: 1024 });
    const actual = requests.at(-1);
    assert.equal(actual.coarse, Boolean(request.coarse));
    assert.equal(actual.tier, request.tier);
  }
  assert.equal(requests.length, 3);
});

test('Global HSL and Local hue reuse only the same upstream picture', () => {
  const preview = new Preview(null);
  const params = new Float32Array(HDRGpuParamLayout.count);
  const source = { texture: {}, width: 256, height: 200, sourceEpoch: 1 };
  const keys = () => [
    preview.hslPrepareKey(source.texture, params, source.width, source.height, source.sourceEpoch),
    preview.hueContextIdentity({ lane: 'hdr', params }, source),
  ];
  const original = keys();
  for (const field of ['WHITES', 'TONE_LIMITER', 'TONE_GREY', 'TONE_PEAK', 'TONE_KNEE', 'EXPOSURE',
    'BLACK_AND_WHITE_MAGENTAS', 'PRIMARIES_MATRIX_22', 'TONE_EQUALIZER_ADJUSTMENT_EV_15']) {
    params[indices[field]] = 0.5;
    keys().forEach((key, i) => assert.notEqual(key, original[i], field));
    params[indices[field]] = 0;
  }
  for (const field of ['CURVES_ENABLED', 'HIGHLIGHT_ANCHOR', 'FILM_LOOK_ENABLED', 'COLOR_GRADING_ENABLED', 'HSL_CHANNEL_COUNT']) {
    params[indices[field]] = 1;
    assert.deepEqual(keys(), original, field);
    params[indices[field]] = 0;
  }
  source.sourceEpoch = 2;
  keys().forEach((key, i) => assert.notEqual(key, original[i]));
});

test('lens glow identity follows its source and kernel and ignores downstream edits', () => {
  const preview = new Preview(null);
  const proxy = { identity: 'proxy-a', texture: {}, sourceEpoch: 1, width: 1200, height: 800 };
  const recipe = { shared: { geometry: {} }, hdr: { exposure: 0 }, sdr: { exposure: 0, film_look: {} } };
  const params = new Float32Array(HDRGpuParamLayout.count);
  const key = () => preview.lensGlowCacheKey(proxy, 'sdr', recipe, [], params);
  const original = key();
  Object.assign(recipe.sdr.film_look, { lens_strength: 2, grain_amount: 45, halation_amount: 6, film_stock: 'kodak_portra_400' });
  params[indices.LENS_SCATTER] = 0.6;
  params[indices.HIGHLIGHT_ANCHOR] = 5;
  assert.equal(key(), original);
  for (const edit of [
    () => { recipe.sdr.exposure = 1; },
    () => { params[indices.LENS_SIZE] = 2; },
    () => { params[indices.LENS_FILTER] = 3; },
    () => { params[indices.FILM_GATE_HEIGHT_MM] = 7.41; },
    () => { proxy.width = 900; },
    () => { params[indices.SOURCE_PIXEL_SCALE] = 0.5; },
    () => { recipe.shared.geometry.crop = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 }; },
    () => { proxy.region = { x: 128, y: 0, width: 500, height: 500 }; },
    () => { proxy.sourceEpoch += 1; },
    () => { proxy.texture = {}; },
    () => { params[indices.TONE_PEAK] = 1; },
    () => { params[indices.PROJECT_REFERENCE_WHITE_NITS] = 100; },
    () => { recipe.sdr.linked_to_hdr = true; params[indices.LINKED_SDR] = 1; },
  ]) {
    const before = key();
    edit();
    assert.notEqual(key(), before);
  }
  assert.notEqual(preview.lensGlowCacheKey(proxy, 'hdr', recipe, [], params), key());
});

test('Clean Grain live controls use 60% only when no Amount is supplied', () => {
  const preview = new Preview(null);
  const selector = preview.denoiseSourceSelector = { selected: 'resolved', cache: {} };
  for (const [controls, expected] of [
    [{ method: 'clean_grain' }, 0.60],
    [{ method: 'clean_grain', amount: 0.75 }, 0.75],
    [{ method: 'standard' }, 0.75],
  ]) {
    assert.equal(preview.setDenoiseControls(controls), true);
    assert.equal(selector.controls.amount, expected);
  }
});

test('tiled Mist follows Denoise refresh, fit and the live reconstruction recipe', () => {
  const preview = new Preview(null);
  const controls = { amount: 0.75 };
  const selector = { cache: { identity: 'model-1', grain: { fitKey: 'fit-1' } } };
  const options = {};
  const key = () => JSON.stringify(preview.lensGlowDenoiseKey(selector, controls, options));
  for (const edit of [() => { selector.cache.identity = 'model-2'; },
    () => { selector.cache.grain.fitKey = 'fit-2'; }, () => { controls.amount = 0.5; },
    () => { options.microQuick = true; }, () => { options.quickCpuGrain = true; }]) {
    const before = key();
    edit();
    assert.notEqual(key(), before);
  }
});

test('Direct Mist follows an in-place CPU Grain settlement and its source epoch', async () => {
  const preview = new Preview(null);
  const texture = {};
  const original = { width: 64, height: 64, sourceEpoch: 4 };
  const selector = { original, resolved: { texture }, selected: 'resolved',
    cache: { grain: { token: 'native', controls: { amount: 0.75, luminance: 0.5, colorNoise: 0.75, detailRecovery: 0.5 } } } };
  preview.denoiseSourceSelector = selector;
  preview.ensureAdaptiveDenoisePipelines = async () => {};
  const routes = [];
  preview.preparedGrainTile = async () => ({});
  preview.encodeAdaptiveDenoise = () => { routes.push('wavelet'); return { dispatches: 1, tiles: 1 }; };
  preview.encodePreparedDenoise = () => { routes.push('prepared'); return { dispatches: 1, tiles: 1 }; };
  preview.device = { createCommandEncoder: () => ({ finish() {} }), queue: { submit() {}, async onSubmittedWorkDone() {} } };
  const key = () => JSON.stringify(preview.lensGlowSourceKey(selector.resolved, false));
  const resolve = quick => preview.resolveAdaptiveDenoise(selector, [0.75, 0.5, 0.75, 0.5], {},
    preview.denoiseSelectorGeneration, 0, null, null, null, original, () => true, null, quick);
  assert.equal(await resolve(true), true);
  const underlayer = key();
  assert.equal(await resolve(false), true);
  assert.deepEqual(routes, ['wavelet', 'prepared']);
  assert.equal(selector.resolved.texture, texture);
  assert.equal(selector.resolved.sourceEpoch, 4);
  const settled = key();
  assert.notEqual(settled, underlayer);
  selector.resolvedVersion += 1;
  assert.notEqual(key(), settled);
  const newer = key();
  selector.resolvedQuickCpuGrain = true;
  assert.notEqual(key(), newer);
});

test('reduced Clean Grain blends use the cached base and strength, not temporary textures', () => {
  const preview = new Preview(null);
  const base = { texture: {}, width: 64, height: 64, cleanGrainDelta: true };
  preview.createDenoiseTexture = () => ({ texture: {} });
  preview.encodePreparedDenoise = () => ({ paramBuffer: { destroy() {} } });
  preview.device = { createCommandEncoder: () => ({ finish() {} }), queue: { submit() {} } };
  const first = preview.blendReducedCleanGrain(base, 0.5);
  const next = preview.blendReducedCleanGrain(base, 0.5);
  const key = proxy => JSON.stringify(preview.lensGlowSourceKey(proxy, false));
  assert.notEqual(first.texture, next.texture);
  assert.equal(key(first), key(next));
  assert.notEqual(key(first), key(preview.blendReducedCleanGrain(base, 0.75)));
  assert.notEqual(key(first), key(preview.blendReducedCleanGrain({ ...base, texture: {} }, 0.5)));
});

test('tiled Mist can keep overlapping halo rectangles across same-epoch region uploads', () => {
  const preview = new Preview(null);
  const first = { texture: {}, identity: 'region-1', sourceIdentity: 'source', sessionId: 'session', lane: 'hdr',
    width: 1200, height: 800, longEdge: 1200, geometrySignature: '{}', regionTransport: true, sourceEpoch: 0,
    region: { x: 0, y: 0, width: 900, height: 800 } };
  const next = { ...first, texture: {}, identity: 'region-2', region: { ...first.region, x: 300 } };
  const params = new Float32Array(HDRGpuParamLayout.count);
  const key = (proxy, reuse) => preview.lensGlowCacheKey(proxy, 'hdr', { hdr: {} }, [], params, null, reuse);
  assert.equal(key(first, true), key(next, true));
  assert.notEqual(key(first, false), key(next, false));
  assert.notEqual(key(first, true), key({ ...next, sourceEpoch: 1 }, true));
  assert.notEqual(key(first, true), key({ ...next, sourceIdentity: 'another-source' }, true));
});

test('tiled Mist waits for ready tiles, replaces changed masks and checks live GPU headroom', () => {
  const preview = new Preview(null);
  const pending = new Map();
  const firstRect = { x: 0, y: 0, width: 64, height: 64 };
  const secondRect = { ...firstRect, x: 64 };
  const masks = [{ key: 'brush', texture: {} }];
  const destroyed = [];
  let otherBytes = 0;
  preview.memoryBudgetBytes = () => 6000;
  preview.resourceMemorySnapshot = () => ({ resident: { totalBytes: otherBytes
    + [...preview.lensGlowTiles.values()].reduce((total, entry) => total + entry.byteSize, 0) } });
  preview.device = { createTexture: () => { const texture = { destroy: () => destroyed.push(texture) }; return texture; } };
  preview.setLensGlowTileFrameKey('frame');
  const tile = (rect, currentMasks = masks, frame = 'frame') => preview.lensGlowTileFor(frame, rect, 4, currentMasks, pending);
  const first = tile(firstRect);
  assert.equal(first.ready, false);
  assert.equal(tile(firstRect), null);
  first.ready = true;
  assert.equal(tile(firstRect), first);
  otherBytes += 1500;
  assert.equal(tile(secondRect), null);
  otherBytes = 0;
  assert.ok(tile(secondRect));
  const replacement = tile(firstRect, [{ ...masks[0], texture: {} }]);
  assert.notEqual(replacement, first);
  assert.equal(replacement.ready, false);
  assert.deepEqual(destroyed, [first.texture]);
  preview.setLensGlowTileFrameKey(null);
  assert.equal(preview.lensGlowTiles.size, 0);
  assert.equal(destroyed.length, 3);
  assert.equal(tile(firstRect), null);
});

test('a scissored Mist cache entry cannot answer a larger draw or exact peak job', () => {
  const preview = new Preview(null);
  const pending = new Map();
  const rect = { x: 0, y: 0, width: 64, height: 64 };
  preview.memoryBudgetBytes = () => 1e6;
  preview.resourceMemorySnapshot = () => ({ resident: { totalBytes: 0 } });
  preview.device = { createTexture: () => ({ destroy() {} }) };
  preview.setLensGlowTileFrameKey('frame');
  const tile = region => preview.lensGlowTileFor('frame', rect, 4, [], pending, region);
  const smaller = tile({ x: 1, y: 2, width: 10, height: 8 });
  smaller.ready = true;
  assert.equal(tile({ x: 2, y: 3, width: 2, height: 2 }), smaller);
  const full = tile();
  assert.notEqual(full, smaller);
  assert.equal(full.ready, false);
  full.ready = true;
  assert.equal(tile({ x: 2, y: 3, width: 2, height: 2 }), full);
});

test('lens cache skips only the summed glow and keeps the same Film finish', () => {
  const preview = new Preview(null);
  const texture = name => ({ name, createView: () => name });
  const allocations = [];
  preview.device = {
    createTexture(descriptor) {
      allocations.push(descriptor);
      return texture('weights');
    },
    createBindGroup: ({ entries }) => entries[0].resource,
  };
  const graph = Object.fromEntries(['film', 'finish', 'spatialA', 'spatialB', 'lensGlow']
    .map(name => [name + 'Texture', texture(name)]));
  graph.spatialGrid = 4;
  const passes = [];
  let copies = 0;
  const encoder = { beginRenderPass: () => ({ setViewport() {}, setScissorRect() {},
    setPipeline: pipeline => passes.push(pipeline), setBindGroup() {}, draw() {}, end() {} }),
    copyTextureToTexture: () => { copies++; } };
  const pipelines = Object.fromEntries(['response', 'lensWeights', 'lensExtract', 'lensHorizontal', 'lensVertical', 'lens',
    'scatter', 'finish', 'scan', 'structure', 'extract', 'blurHorizontal', 'blurVertical']
    .map(name => [name, name]));
  const params = new Float32Array(HDRGpuParamLayout.count);
  for (const field of ['FILM_RESPONSE_ENABLED', 'FILM_LOOK_STRENGTH', 'LENS_FILTER', 'LENS_SCATTER', 'FILM_RESOLUTION', 'HALATION_ENABLED']) params[indices[field]] = 1;
  const render = () => preview.encodeFilmChain(encoder, pipelines, graph, 'original', () => ({}),
    params, 1200, 800, { lensGlowKey: 'same' });
  assert.equal(render(), true);
  assert.equal(allocations.length, 1);
  assert.equal(allocations[0].format, 'r32float');
  assert.deepEqual(passes.slice(0, 2), ['lensWeights', 'lensExtract']);
  assert.equal(passes.filter(pass => pass === 'lensVertical').length, 8,
    'a cache miss runs one vertical pass for each of the eight fitted Mist lobes');
  assert.ok(passes.includes('finish'));
  assert.equal(copies, 1);
  graph.lensGlowKey = 'same';
  passes.length = 0;
  assert.equal(render(), true);
  assert.ok(!passes.includes('lensWeights'));
  assert.ok(!passes.includes('lensVertical'));
  assert.ok(passes.includes('blurVertical'));
  assert.ok(passes.includes('finish'));
  assert.equal(copies, 1);
  preview.encodeFilmChain(encoder, pipelines, graph, 'original', () => ({}), params, 1200, 800);
  assert.equal(graph.lensGlowKey, 'same');
  assert.equal(copies, 1);
  graph.lensGlowKey = null;
  passes.length = 0;
  const lensWeightEncoders = new WeakSet();
  const tiled = commands => preview.encodeFilmChain(commands, pipelines, graph, 'original', () => ({}),
    params, 1200, 800, { lensWeightEncoders });
  tiled(encoder);
  tiled(encoder);
  tiled({ ...encoder });
  assert.equal(passes.filter(pass => pass === 'lensWeights').length, 2,
    'the first tile writes weights in each command buffer before any dependent blur');
  assert.equal(passes.filter(pass => pass === 'lensVertical').length, 24,
    'every tile still runs all eight blur lobes');
  params[indices.LENS_SCATTER] = 0;
  assert.equal(render(), false);
});

test('lens glow is charged to existing resident GPU admission', () => {
  const options = { spatialActive: true, denoiseLevels: 0 };
  const baseline = Preview.directPreviewMemoryModel(1200, 800, options);
  const cached = Preview.directPreviewMemoryModel(1200, 800, { ...options, lensGlowCache: true });
  assert.equal(cached.plannedBytes - baseline.plannedBytes, baseline.categories.spatialBytes / 2);
  const plan = Preview.buildRenderPlan({ width: 1200, height: 800, ...options, lensGlowCache: true });
  assert.equal(plan.entries.find(entry => entry.id === 'lens-glow').bytes, cached.categories.lensGlowBytes);
});

test('film detail dispatches over the whole partial tile without a frame scratch texture', () => {
  const preview = new Preview(null);
  const encoded = [];
  const order = [];
  const inputs = new Map();
  const encoder = {
    beginRenderPass: () => ({ setViewport() {}, setScissorRect() {},
      setPipeline(name) { this.name = name; order.push(name); },
      setBindGroup(index, source) { if (index === 0) inputs.set(this.name, source); }, draw() {}, end() {} }),
    beginComputePass: () => ({ setPipeline({ name }) { this.name = name; },
      setBindGroup(index, entries) { this.entries = entries; },
      dispatchWorkgroups(width, height) {
        order.push(this.name);
        encoded.push({ name: this.name, width, height, entries: this.entries });
      }, end() {} }),
  };
  preview.device = { createBindGroup: ({entries}) => Object.fromEntries(entries.map(({binding, resource}) => [binding, resource])) };
  preview.filmStockBinding = () => ({ buffer: 'stock' });
  const pipelines = Object.fromEntries(['scatter','structure'].map(name => [name, {
    name, getBindGroupLayout: () => name,
  }]));
  Object.assign(pipelines, { response: 'response', lens: 'lens', finish: 'finish', scan: 'scan' });
  const graph = { filmTexture: { createView: () => 'film' }, finishTexture: { createView: () => 'finish' } };
  const params = new Float32Array(HDRGpuParamLayout.count);
  const parameterBinding = { buffer: 'tile parameters', offset: 256, size: params.byteLength };
  const set = (name, value) => { params[indices[name]] = value; };
  set('FILM_RESPONSE_ENABLED', 1);
  set('FILM_LOOK_STRENGTH', 1);
  set('FILM_RESOLUTION', 1);
  set('STRUCTURE_ENABLED', 1);
  const render = () => preview.encodeFilmChain(encoder, pipelines, graph, 'original', source => source,
    params, 257, 129, { parameterBinding });
  render();
  assert.deepEqual(encoded, []);
  order.length = 0;
  set('FILM_RESOLUTION', 0);
  set('STRUCTURE_SOFTNESS', 0.8);
  set('STRUCTURE_MICROCONTRAST', -0.5);
  render();
  assert.deepEqual(order, ['lens', 'scatter', 'finish', 'scan', 'structure']);
  assert.equal(inputs.get('lens'), 'original', 'Lens reads the already stored input without copying it');
  assert.deepEqual(encoded.map(({name}) => name), ['scatter', 'structure']);
  const block = context.window.HDRWebGPUShaders.FILM_DETAIL_BLOCK;
  assert.deepEqual(encoded.map(({name,width,height,entries}) => [name,width,height,entries[0],entries[8]]), [
    ['scatter', Math.ceil(257/block.width), Math.ceil(129/block.height), 'finish', 'film'],
    ['structure', Math.ceil(257/block.width), Math.ceil(129/block.height), 'film', 'finish'],
  ]);
  assert.ok(encoded.every(({entries}) => entries[1] === parameterBinding));
  assert.equal(encoded[1].entries[6].buffer, 'stock');
  encoded.length = 0;
  set('GRAIN_ENABLED', 1);
  set('GRAIN_VIEW_MAP', 1);
  render();
  assert.deepEqual(encoded.map(({name}) => name), ['scatter']);
  encoded.length = 0;
  set('FILM_RESPONSE_ENABLED', 0);
  render();
  assert.deepEqual(encoded.map(({name}) => name), ['structure']);
});

test('presentation records processing resolution and never accepts a draft as settled', () => {
  const state = { currentView: 'sdr', previewGeneration: { hdr: 1, sdr: 1 }, zoomMode: 'fit',
    adjustments: { shared: { geometry: {} } } };
  let requiredEdge = 1200;
  const ui = vm.createContext({ state, els: {}, Number, Math, normalizedPreviewResolution: () => 'display',
    requiredProcessingLongEdge: () => requiredEdge, geometrySignature: () => '{}',
    applyZoomGeometry() {}, renderCurrentPreviewSize() {}, renderReadouts() {},
    scheduleNavigationThumbnail() {}, finishPerspectivePresentation() {}, renderViewerStatus() {},
    refreshScopesAfterPresentation() {} });
  vm.runInContext(declarations('acceptPreviewGeometry', 'acceptPresentation', 'scopePresentationIdentity', 'gradeSourceIdentity',
    'microGrainPreviewKey', 'renderDenoiseRoute', 'currentGrainFrame') + '\nglobalThis.accept = acceptPresentation;', ui);
  ui.accept('sdr', 'interactive', 1200, 800, 'WebGPU', '', null, 1, 'direct', 1200, null, false, true);
  assert.equal(state.acceptedPresentation.exact, false);
  assert.equal(state.acceptedPresentation.approximate, true);
  ui.accept('sdr', 'settled', 1200, 800, 'WebGPU', '', null, 1, 'direct', 1200);
  assert.equal(state.acceptedPresentation.exact, true);
  assert.equal(state.acceptedPresentation.approximate, false);
  requiredEdge = 4096;
  for (const [width, processedEdge, exact] of [[4011, 4096, true], [4011, 8192, false],
    [4011, 2048, false], [4096, null, true], [0, null, false]]) {
    ui.accept('sdr', 'settled', width, width / 2, 'WebGPU', '', null, 1, 'direct', processedEdge);
    assert.equal(state.acceptedPresentation.exact, exact);
    assert.equal(state.acceptedPresentation.processedLongEdge, processedEdge || width);
  }
});

function tiledFixture(width = 64) {
  const preview = new Preview({});
  const detail = {};
  const texture = () => ({ createView: () => ({}), destroy() {} });
  const graph = Object.fromEntries(['source', 'base', 'local', 'detailScratch', 'detailResult', 'detailLogLuma', 'film', 'finish']
    .map(name => [name + 'Texture', texture()]));
  graph.spatialGrid = 4;
  const noop = () => {};
  const draw = { setViewport: noop, setScissorRect: noop, setPipeline: noop, setBindGroup: noop, draw: noop, end: noop };
  const region = { x: 0, y: 0, width, height: 64 };
  const used = [];
  const context = { getCurrentTexture: texture };
  const Scheduler = require('../frontend/tile-scheduler.js').HDRTileScheduler;
  Object.assign(preview, {
    device: {
      createBuffer: ({ size }) => ({ size, destroy: noop }),
      createCommandEncoder: () => ({ beginRenderPass: () => draw, copyTextureToTexture: noop, copyTextureToBuffer: noop, finish: noop }),
      createTexture: texture, pushErrorScope: noop, popErrorScope: async () => null,
      queue: { submit: noop, writeBuffer: noop },
    },
    tileViewportRequest: (_session, _lane, frame, _source, options, _geometry, tileSize, halo) =>
      HDRViewportRequest.build({ output: frame, visible: options.viewport, visibleOnly: options.visibleOnly,
        minimumRoiFraction: options.minimumRoiFraction ?? 0, tileSize, halo }),
    composedTileHalo: () => ({ halo: 0 }),
    memoryBudgetBytes: () => 2 ** 20, resourceMemorySnapshot: () => ({ resident: { totalBytes: 0 } }),
    ensurePresentationTarget: (width, height) => ({ width, height, texture: texture() }),
    ensureTileGraph: (...args) => {
      if (args.at(-1) && !graph.detailPyramid) graph.detailPyramid = preview.makeDetailPyramid(width, 64, true);
      return graph;
    }, ensureScopePeakTarget: () => null, bindGraphResources: noop,
    configureSurface: noop, loadSceneMaskRegion: async () => null, markResidentMaskFrame: noop,
    scheduleTileCacheTrim: noop, recordSubmission: noop, recordFrameMasks: noop,
    encodeFilmChain: (_encoder, _pipelines, _graph, _source, _bind, _params, _width, _height, { lensGlowTile }) => used.push(lensGlowTile),
  });
  const params = new Float32Array(HDRGpuParamLayout.count);
  const proxy = { identity: 'photo', ...region, texture: texture(), pixelFormat: 'rgba16float' };
  return { preview, detail, context, Scheduler, proxy, params, used };
}

test('the bounded zoom canvas reuses Mist tiles and invalidates them on a changed input', async () => {
  const { preview, detail, context, Scheduler, proxy, params, used } = tiledFixture();
  for (const field of ['FILM_RESPONSE_ENABLED', 'FILM_LOOK_STRENGTH', 'LENS_FILTER', 'LENS_SCATTER']) params[indices[field]] = 1;
  const render = async (exposure, { measureOnly = false, comparison = false } = {}) => {
    const result = await preview.encodeTiledGeneration(comparison ? {} : detail, context, proxy, { format: 'rgba16float' }, {}, params, {
      Scheduler, measureOnly, tileSize: 64, boundedPresentation: !measureOnly && !comparison, lensGlowRecipe: { hdr: { exposure } },
    });
    assert.equal(result.rendered, true);
  };
  await render(0);
  await render(0);
  assert.ok(used[0]?.ready, 'the finished tile is retained on the detail canvas');
  assert.equal(used[1], used[0]);
  await render(1, { measureOnly: true });
  assert.equal(used[2], null);
  assert.equal(preview.lensGlowTiles.size, 1);
  await render(1);
  assert.ok(used[3]?.ready);
  assert.notEqual(used[3], used[0]);

  const viewerGlow = preview.presentedLensGlowTileFrameKey;
  assert.ok(viewerGlow);
  preview.retainPresentedTiles(['visible-mask'], ['visible-denoise'], viewerGlow);
  await render(1, { comparison: true });
  assert.deepEqual([...preview.presentedMaskKeys], ['visible-mask']);
  assert.deepEqual([...preview.presentedDenoiseTileKeys], ['visible-denoise']);
  assert.equal(preview.presentedLensGlowTileFrameKey, viewerGlow);
});

test('a Clarity ROI covers downstream readers and pads the base chunks for B&W', () => {
  const preview = new Preview(null);
  const proxy = { width: 5120, height: 3900 };
  const params = new Float32Array(HDRGpuParamLayout.count);
  params[indices.CLARITY_RADIUS] = 1.1;
  params[indices.BLACK_AND_WHITE_ENABLED] = 1;
  params[indices.BLACK_AND_WHITE_REDS] = 0.5;
  const entry = { textures: [] };
  preview.clarityMapTextures = () => entry;
  const rect = { x: 1700, y: 900, width: 512, height: 512 };
  const consumerHalo = 264;
  const alignment = 8;
  const args = {
    proxy, params, identity: 'same source', tiles: [{ rect }], workWidth: 768, workHeight: 768,
    consumerHalo, alignment,
  };
  const reach = preview.clarityFrameReach(proxy, params, consumerHalo, alignment);
  const map = preview.planClarityFrameMap(args);
  const scale = map.plan.baseScale;
  const leftmost = Math.min(...map.chunks.map(({ texels }) => texels.x * scale));
  const rightmost = Math.max(...map.chunks.map(({ texels }) => (texels.x + texels.width) * scale));
  assert.ok(leftmost <= rect.x - consumerHalo - map.plan.reach);
  assert.ok(rightmost >= rect.x + rect.width + consumerHalo + map.plan.reach);
  assert.ok(map.chunks.length > 1);
  for (const { texels, region } of map.chunks) {
    assert.equal(region.x % alignment, 0);
    assert.equal(region.y % alignment, 0);
    assert.ok(region.width <= args.workWidth && region.height <= args.workHeight);
    assert.ok(region.x >= rect.x - reach.source);
    assert.ok(region.x + region.width <= rect.x + rect.width + reach.source);
    for (const [x, w, t, n] of [[region.x, region.width, texels.x, texels.width],
      [region.y, region.height, texels.y, texels.height]]) {
      assert.ok(x <= t * scale - 4);
      assert.ok(x + w >= (t + n) * scale + 4);
    }
  }
  map.commit();
  assert.equal(preview.planClarityFrameMap(args).chunks.length, 0, 'a covered ROI needs no additional base work');

  // Holes outside this ROI, even on the same rows, must not widen the plan.
  // Separated holes inside it still produce precisely their bounding rectangle.
  const x = leftmost / scale + 3;
  const y = map.chunks[0].texels.y + 2;
  map.state.covered[y * map.columns + x] = 0;
  map.state.covered[(y + 2) * map.columns + x + 4] = 0;
  const repair = preview.planClarityFrameMap(args);
  assert.deepEqual(Array.from(repair.chunks, ({ texels }) => ({ ...texels })), [{ x, y, width: 5, height: 3 }]);
  repair.commit();
  assert.equal(preview.planClarityFrameMap(args).chunks.length, 0);
});

test('tiled global Detail bands follow the curve LUT and source epoch', async () => {
  const { preview, detail, context, Scheduler, proxy, params } = tiledFixture();
  params[indices.DETAIL_ENABLED] = 1;
  params[indices.SHARPEN_AMOUNT] = 1;
  params[indices.CURVES_ENABLED] = 1;
  const samples = (signature, start) => ({ signature, samples: Float32Array.of(start, 1) });
  preview.curveSampleCache.set('hdr:packed', samples('original curve', 0));
  preview.localCurveOffsets = new Map([['other', 4096]]);
  const render = async () => {
    const result = await preview.encodeTiledGeneration(detail, context, proxy, { format: 'rgba16float' }, {}, params, {
      Scheduler, gradePreview: true, tileSize: 64, boundedPresentation: true,
      detailCurveSignatures: preview.detailCurveSignatures('hdr', [{ id: 'other' }]),
    });
    assert.equal(result.rendered, true);
    return [preview.detailCacheCounters.globalHits, preview.detailCacheCounters.globalMisses];
  };
  assert.deepEqual(await render(), [0, 1]);
  preview.curveSampleCache.set('hdr:local:other:packed', samples('changed local curve', .25));
  assert.deepEqual(await render(), [1, 1], 'a local curve must not affect Global Detail');
  preview.curveSampleCache.set('hdr:packed', samples('moved a point with the same channel enabled', .25));
  assert.deepEqual(await render(), [1, 2]);
  proxy.sourceEpoch = 2;
  assert.deepEqual(await render(), [1, 3]);
  assert.deepEqual(await render(), [2, 3]);
});

test('tiled Detail retains only the presented input and skips unseen interactive writes', async () => {
  const { preview, detail, context, Scheduler, proxy, params } = tiledFixture();
  params[indices.DETAIL_ENABLED] = 1;
  params[indices.SHARPEN_AMOUNT] = 0.5;
  const render = async ({ tier = 'interactive', measureOnly = false, delivery = null } = {}) => {
    const result = await preview.encodeTiledGeneration(detail, context, proxy, { format: 'rgba16float' }, {}, params, {
      Scheduler, tier, measureOnly, delivery, tileSize: 64, boundedPresentation: !measureOnly && !delivery,
    });
    assert.equal(result.rendered, true);
    return result.metrics;
  };
  await render({ tier: 'settled' });
  const [settledKey] = preview.detailBandTiles.keys();
  assert.ok(settledKey);
  params[indices.SHARPEN_AMOUNT] = 0.75;
  const amount = await render();
  assert.equal(amount.detailGlobalCacheHits, 1);
  assert.equal(amount.detailAnalysisPasses, 0);
  params[indices.SHARPEN_AMOUNT] = 0;
  assert.equal((await render()).detailAnalysisPasses, 0);
  assert.ok(preview.detailBandTiles.has(settledKey), 'an amount drag can cross zero');
  params[indices.SHARPEN_AMOUNT] = 0.75;
  assert.equal((await render()).detailGlobalCacheHits, 1);

  params[indices.EXPOSURE] = 0.5;
  const unsettled = await render();
  assert.equal(unsettled.detailCacheMisses, 0, 'no texture to fill or copy');
  assert.equal(unsettled.detailAnalysisPasses, 2, 'the scratch bands still compute');
  assert.equal(preview.detailBandTiles.size, 0, 'the replaced input retires');
  assert.equal((await render()).detailCacheMisses, 1, 'a repeated interactive input is warm');
  const [warmKey] = preview.detailBandTiles.keys();
  assert.notEqual(warmKey, settledKey);

  for (const options of [{ measureOnly: true }, { delivery: { texture: {} } }]) {
    const auxiliary = await render(options);
    assert.equal(auxiliary.detailCacheHits, 0);
    assert.equal(auxiliary.detailCacheMisses, 0);
    assert.equal(auxiliary.detailAnalysisPasses, 2);
    assert.deepEqual([...preview.detailBandTiles.keys()], [warmKey]);
  }
  params[indices.EXPOSURE] = 1;
  assert.equal((await render({ tier: 'settled' })).detailCacheMisses, 1);
  assert.equal(preview.detailBandTiles.size, 1);
  assert.ok(!preview.detailBandTiles.has(warmKey));
});

test('a warm Detail core with a missing neighbour computes scratch without recopying the core', async () => {
  const { preview, detail, context, Scheduler, proxy, params } = tiledFixture(128);
  params[indices.DETAIL_ENABLED] = 1;
  params[indices.SHARPEN_AMOUNT] = 0.5;
  params[indices.STRUCTURE_ENABLED] = 1;
  params[indices.STRUCTURE_SOFTNESS] = 0.4;
  // Real composed reach supplies neighbours to the assembler. Keep the
  // fixture's presentation rectangle the same between warm and live passes.
  preview.composedTileHalo = () => ({ halo: 8, detailHalo: 8, spatialHalo: 0 });
  const render = tier => preview.encodeTiledGeneration(detail, context, proxy, { format: 'rgba16float' }, {}, params, {
    Scheduler, tier, tileSize: 64, boundedPresentation: true,
  });
  assert.equal((await render('settled')).rendered, true);
  const [[, existing], [missingKey]] = [...preview.detailBandTiles];
  preview.evictGpuCacheEntry('detail-band-tile', missingKey);
  let existingWrites = 0;
  const commandEncoder = preview.device.createCommandEncoder;
  preview.device.createCommandEncoder = () => ({
    ...commandEncoder(),
    copyTextureToTexture: (src, dst) => { if (dst.texture === existing.texture) existingWrites++; },
  });
  const { metrics } = await render('interactive');
  assert.equal(metrics.detailGlobalCacheHits, 1);
  assert.equal(metrics.detailAnalysisPasses, 4);
  assert.equal(existingWrites, 0);
  assert.equal(preview.detailBandTiles.size, 2);
});

test('bounded HSL coverage survives adjustment edits but not upstream changes or cancelled writes', async () => {
  const HSL = require('../frontend/hsl-engine.js');
  vm.runInContext(frontendSource('hsl-selection-gpu.js'), context);
  const HslSelectionGpu = context.HDRHslSelectionGpu;
  Object.assign(context, { HDRHSL: HSL, HDRHslSelectionGpu: HslSelectionGpu });
  const { preview, detail, context: surfaceContext, Scheduler, proxy, params } = tiledFixture(256);
  preview.device.limits = { maxTextureDimension2D: 8192 };
  preview.device.queue.onSubmittedWorkDone = async () => {};
  preview.device.createTexture = descriptor => ({
    ...descriptor, depthOrArrayLayers: descriptor.size?.[2] || 1,
    createView: () => ({}), destroy() {},
  });
  preview.device.createBuffer = ({ size }) => ({ size, getMappedRange: () => new ArrayBuffer(size), unmap() {}, destroy() {} });
  preview.hslSelectionTemplate = new HslSelectionGpu(preview.device);
  const viewport = { x: 64, y: 0, width: 73, height: 64 };
  preview.composedTileHalo = () => ({ halo: 40, detailHalo: 0, spatialHalo: 0 });
  preview.planClarityFrameMap = () => null;
  const settings = HSL.defaultSettings();
  settings.channels[5].recipe.luminance = 0.6;
  settings.channels[6].recipe.saturation = 12;
  let uploadedSlots;
  preview.device.queue.writeBuffer = (_buffer, _offset, value) => { if (value.length > params.length) uploadedSlots = value; };
  let current = true, cancel = false;
  const dispatch = HslSelectionGpu.prototype.dispatch;
  HslSelectionGpu.prototype.dispatch = () => {};
  preview.encodeHslSelection = (engine) => {
    if (cancel) current = false;
    return engine ? { view: engine.outputView() } : null;
  };
  let gen = 0;
  const render = async () => {
    HSL.pack(params, settings);
    params[indices.HSL_SHARED_SELECTION] = 1;
    return preview.encodeTiledGeneration(detail, surfaceContext, proxy, { format: 'rgba16float' }, {}, params, {
      Scheduler, gradePreview: true, tileSize: 64, boundedPresentation: true, tier: 'interactive', viewport,
      applicationGeneration: ++gen, isCurrent: () => current,
    });
  };
  try {
    const built = await render();
    assert.equal(built.rendered, true);
    assert.ok(built.metrics.hslCoverageBytes > 0 && built.metrics.hslSelectionPixels > 0);
    assert.equal(built.metrics.hslCoverageHit, false);
    assert.ok(built.metrics.hslCoveragePeakBytes <= 200_000_000);
    settings.channels[5].recipe.luminance = 1.2;
    settings.channels[6].recipe.opacity = 0.5;
    params[indices.CURVES_ENABLED] = 1;
    const same = await render();
    assert.equal(same.metrics.hslCoverageHit, true);
    assert.equal(same.metrics.hslSelectionPixels, 0);
    settings.channels[5].recipe.luminance = 0;
    const crossed = await render();
    assert.equal(crossed.metrics.hslCoverageHit, true, 'a dropped first lane does not evict the second');
    settings.channels[5].recipe.luminance = -0.05;
    assert.equal((await render()).metrics.hslCoverageHit, true, 'crossing zero preserves both coverage lanes');
    const [first, second] = [settings.channels[5], settings.channels[6]];
    const otherChannels = settings.channels.filter(c => c !== first && c !== second).slice(0, 4);
    otherChannels.forEach(c => { c.recipe.luminance = 0.3; });
    assert.equal((await render()).metrics.hslCoverageHit, false, 'a new selection recipe requires new coverage');
    const originalOrder = settings.channels;
    settings.channels = [second, first, ...otherChannels.reverse()];
    assert.equal((await render()).metrics.hslCoverageHit, true, 'reordering reads through to the original layers');
    assert.deepEqual(Array.from({ length: 6 }, (_, i) =>
      uploadedSlots[HSL.CHANNEL_BASE + i * HSL.CHANNEL_STRIDE + HSL.SELECTION_LANE_OFFSET]), [6, 5, 4, 3, 2, 1]);
    settings.channels = originalOrder;
    params[indices.EXPOSURE] = 1;
    cancel = true;
    assert.equal((await render()).rendered, false);
    assert.equal(preview.hslSelectionEngines.has(detail), false);
    current = true;
    cancel = false;
    assert.equal((await render()).metrics.hslCoverageHit, false, 'a cancelled atlas never counts as complete');
    settings.channels[5].recipe.edge_feather = 2;
    assert.equal((await render()).metrics.hslCoverageHit, false, 'a feather change invalidates selection');
    let queueDone;
    preview.device.queue.onSubmittedWorkDone = () => new Promise(resolve => { queueDone = resolve; });
    preview.releaseHslSelectionCanvas(detail);
    let scopes = 0;
    preview.device.pushErrorScope = () => { scopes++; };
    const superseded = render();
    await new Promise(resolve => setImmediate(resolve));
    current = false;
    queueDone();
    assert.equal((await superseded).rendered, false);
    assert.equal(scopes, 0, 'a request superseded at the fence never opens a GPU validation scope');
    assert.equal(preview.hslSelectionEngines.has(detail), false, 'the superseded render never takes a selection lease');
    current = true;
    preview.device.queue.onSubmittedWorkDone = async () => {};
    preview.device.limits.maxTextureDimension2D = 64;
    const fallback = await render();
    assert.equal(fallback.rendered, true);
    assert.equal(fallback.metrics.hslCoverageBytes, 0, 'oversize coverage keeps the regular tiled selection');
    assert.ok(fallback.metrics.hslSelectionPixels > 0);
    preview.device.limits.maxTextureDimension2D = 8192;
    preview.device.queue.onSubmittedWorkDone = () => new Promise(resolve => { queueDone = resolve; });
    preview.retireHslResource(200_000_000, () => {});
    const overlap = await render();
    assert.equal(overlap.rendered, true);
    assert.equal(overlap.metrics.hslCoverageBytes, 0, 'scratch still on the queue counts against view admission');
    assert.ok(overlap.metrics.hslSelectionPixels > 0);
    queueDone();
    await Promise.resolve();
    preview.device.queue.onSubmittedWorkDone = async () => {};
    assert.ok((await render()).metrics.hslCoverageBytes > 0, 'the view can build when that scratch has retired');
  } finally {
    HslSelectionGpu.prototype.dispatch = dispatch;
  }
});

test('Clarity-only tiled Grade skips global bands until Texture or Sharpen is enabled', async () => {
  const { preview, detail, context, Scheduler, proxy, params } = tiledFixture();
  const allocate = preview.ensureTileGraph;
  const scratchRequests = [];
  preview.ensureTileGraph = (...args) => {
    scratchRequests.push(args.at(-3));
    return allocate(...args);
  };
  // The GPU parity driver checks the finished map and pixels separately.
  preview.planClarityFrameMap = () => null;
  params[indices.DETAIL_ENABLED] = 1;
  params[indices.CLARITY_AMOUNT] = 0.3;
  const render = async () => {
    const result = await preview.encodeTiledGeneration(detail, context, proxy, { format: 'rgba16float' }, {}, params, {
      Scheduler, gradePreview: true, tileSize: 64, boundedPresentation: true,
    });
    assert.equal(result.rendered, true);
    return preview.tiledExecutionMetrics.detailBandStacks;
  };
  assert.equal(await render(), 0);
  params[indices.TEXTURE_AMOUNT] = -0.3;
  assert.equal(await render(), 1);
  params[indices.TEXTURE_AMOUNT] = 0;
  assert.equal(await render(), 0);
  params[indices.SHARPEN_AMOUNT] = 0.4;
  assert.equal(await render(), 1);
  assert.deepEqual(scratchRequests, [false, true, false, true]);
});

test('one bounded Grade batch publishes only its completely drawn pan cores and keeps 512-wide Detail bands', async () => {
  const { preview, detail, context, Scheduler, proxy, params } = tiledFixture(1536);
  preview.device.limits = { maxTextureDimension2D: 8192 };
  preview.device.queue.onSubmittedWorkDone = async () => {};
  preview.planClarityFrameMap = () => null;
  params[indices.DETAIL_ENABLED] = 1;
  params[indices.SHARPEN_AMOUNT] = .35;
  params[indices.SHARPEN_RADIUS] = 1.6;
  const accept = [];
  preview.tileScheduler = new Scheduler({ tileSize: 512 });
  const original = preview.tileScheduler.acceptTile.bind(preview.tileScheduler);
  preview.tileScheduler.acceptTile = (key, generation) => { accept.push(key); original(key, generation); };
  const render = viewport => preview.encodeTiledGeneration(detail, context, proxy, { format: 'rgba16float' }, {}, params, {
    Scheduler, gradeMemory: true, gradePreview: true, boundedPresentation: true, tier: 'settled',
    viewport, tileSize: 512, visibleOnly: true, minimumRoiFraction: .75, applicationGeneration: 1,
  });
  const cropped = await render({ x: 502, y: 0, width: 540, height: 64 });
  assert.equal(cropped.rendered, true);
  assert.equal(cropped.metrics.gradeBatches, 1);
  assert.equal(cropped.metrics.foregroundTiles, 3);
  assert.equal(accept.length, 1, 'the clipped border cores are not accepted for panning');
  assert.deepEqual([...preview.detailBandTiles.values()].map(entry => entry.width), [512, 512, 512]);
  const full = await render({ x: 0, y: 0, width: 1536, height: 64 });
  assert.equal(full.rendered, true);
  assert.equal(full.metrics.gradeBatches, 1);
  assert.equal(full.metrics.detailGlobalCacheHits, 3);
  assert.equal(new Set(accept).size, 3, 'the fully drawn frame accepts all original pan keys');
  params[indices.DETAIL_ENABLED] = 0;
  const pointwise = await render({ x: 0, y: 0, width: 1536, height: 64 });
  assert.equal(pointwise.metrics.gradeBatches, 3, 'a pointwise grade needs no larger scratch rectangle');
});

test('abandoned and validation-rejected Detail writes do not become cache hits', async () => {
  for (const failure of ['cancelled', 'validation', 'cancelled-after-submit']) {
    const { preview, detail, context, Scheduler, proxy, params } = tiledFixture(128);
    params[indices.DETAIL_ENABLED] = 1;
    params[indices.SHARPEN_AMOUNT] = 1;
    let current = true;
    let inject = true;
    const band = preview.detailBandTile.bind(preview);
    preview.detailBandTile = (...args) => {
      const entry = band(...args);
      if (inject && failure.startsWith('cancelled')) current = false;
      return entry;
    };
    preview.device.popErrorScope = async () => (
      inject && failure === 'validation' ? { message: 'test rejected batch' } : null
    );
    const render = () => preview.encodeTiledGeneration(detail, context, proxy, { format: 'rgba16float' }, {}, params, {
      Scheduler, gradePreview: true, tileSize: 64, boundedPresentation: true,
      isCurrent: () => current, tileBatchSize: failure === 'cancelled-after-submit' ? 1 : 4,
    });
    assert.equal((await render()).rendered, false, failure);
    assert.equal(preview.detailBandTiles.size, 0, failure);
    const before = preview.detailCacheCounters.globalHits;
    current = true;
    inject = false;
    assert.equal((await render()).rendered, true, failure);
    assert.equal(preview.detailBandTiles.size, 2, failure);
    assert.equal(preview.detailCacheCounters.globalHits - before, 0, failure);
  }
});

test('only a Direct viewer presentation releases the previous tiled pins', async () => {
  const texture = { createView: () => ({}) };
  const canvas = { getContext: () => ({ getCurrentTexture: () => texture }) };
  const preview = new Preview(canvas);
  const proxy = { width: 64, height: 48, longEdge: 64, texture, identity: 'source', workingSpace: 'acescg' };
  const noop = () => {};
  const pass = { setPipeline: noop, setBindGroup: noop, draw: noop, end: noop };
  context.HDRTone = require("../frontend/tone-engine.js");
  Object.assign(preview, {
    available: true, sessionId: 'photo',
    device: { createCommandEncoder: () => ({ beginRenderPass: () => pass, finish: noop }), queue: { submit: noop, writeBuffer: noop } },
    loadProxy: async () => proxy, roiRegionFor: () => null, evictStaleProxies: noop,
    configureSurface: () => ({ format: 'rgba16float' }), pipelineFor: () => ({}),
    composedTileHalo: () => ({ halo: 0 }), planRender: () => ({ decision: { mode: 'direct' } }),
    highlightAnchorRequest: () => null, uploadParamsAndCurves: noop, bindGraphResources: noop, encodeFilmChain: noop,
    ensureIntermediate: () => ({ baseTexture: texture, finishTexture: texture, compositeParamBuffer: { size: Infinity } }),
  });
  const comparison = { getContext: canvas.getContext };
  const present = (options, target = canvas) => preview.renderToFrame(target, 'photo', 'hdr', { hdr: {}, sdr: {}, shared: {} },
    () => [], 64, [], 1, null, 203, null, options);
  preview.retainPresentedTiles(['visible-mask'], ['visible-denoise'], 'visible-glow');
  assert.equal((await present({ measureOnly: true })).execution, 'direct');
  assert.equal((await present({ underlayerOnly: true })).execution, 'direct');
  assert.equal((await present({}, comparison)).execution, 'direct');
  assert.deepEqual([...preview.presentedMaskKeys], ['visible-mask']);
  assert.deepEqual([...preview.presentedDenoiseTileKeys], ['visible-denoise']);
  assert.equal(preview.presentedLensGlowTileFrameKey, 'visible-glow');
  assert.equal((await present({})).execution, 'direct');
  assert.equal(preview.presentedMaskKeys.size, 0);
  assert.equal(preview.presentedDenoiseTileKeys.size, 0);
  assert.equal(preview.presentedLensGlowTileFrameKey, null);
});

function stockFixture() {
  const rows = Array.from({ length: 256 }, (_, i) => [i / 30, i / 40, i / 50]);
  const table = { size: 2, domain_min: [0, 0, 0], domain_max: [1, 2, 3],
    values: Array.from({ length: 24 }, (_, i) => i / 100) };
  return { format: 'hdr-finisher-film-stock/2', type: 'negative', film_density_max: [1, 2, 3],
    input_matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], coupler_matrix: Array(9).fill(0),
    film_log_exposure_range: [-3, 4], print_log_exposure_range: [-4, 3],
    preflash_raw: [1, 1, 1], print_warmth_log_shift: [0, 0, 0], print_tint_log_shift: [0, 0, 0],
    film_curves_plain: rows, film_curves_corrected: rows, print_curves: rows,
    print_table: table, scan_table: table };
}

function filmStockHarness(fail = () => null) {
  const paths = [];
  const base = stockFixture();
  const calibrated = { ...base, scan_table: { ...base.scan_table, values: base.scan_table.values.map(x => x / 2) } };
  const rowsFor = contrast => base.print_curves.map(row => row.map(x => Math.fround(x * (1 + contrast / 100))));
  const ctx = vm.createContext({ window: {}, console, URLSearchParams, Float32Array, fetch: async path => {
    paths.push(path);
    const refused = fail(path);
    if (refused) return refused;
    const url = new URL(path, 'http://local.test');
    if (url.pathname.endsWith('/print-curve')) {
      const data = new DataView(new ArrayBuffer(256 * 3 * 4));
      rowsFor(Number(url.searchParams.get('contrast'))).flat().forEach((x, i) => data.setFloat32(i * 4, x, true));
      return { ok: true, arrayBuffer: () => data.buffer };
    }
    const stock = url.searchParams.has('lab_levels') ? calibrated : base;
    return { ok: true, json: () => stock };
  } });
  vm.runInContext(frontendSource('gpu-param-layout.js'), ctx);
  vm.runInContext(frontendSource('film-stocks.js'), ctx);
  return { stocks: ctx.window.HDRFilmStocks, paths, base, calibrated, rowsFor };
}

test('print contrast shares the calibrated stock and writes exact rows after each slot warms', async () => {
  const { stocks, paths, calibrated, rowsFor } = filmStockHarness();
  const uploads = new Map();
  const gpu = new Map();
  const writes = [];
  const queue = { writeBuffer(_buffer, byteOffset, values) {
    writes.push(values.byteLength);
    const index = Math.floor(byteOffset / (stocks.slotFloats * 4));
    if (!gpu.has(index)) gpu.set(index, new Float32Array(stocks.slotFloats));
    gpu.get(index).set(values, (byteOffset / 4) % stocks.slotFloats);
  } };
  const id = 'kodak_portra_800';
  const film = { push_pull: 2, print_paper: 'kodak_2383', lab_levels: true };
  const first = { ...film, print_contrast: 1 };
  const load = stocks.request(id, first);
  assert.equal(stocks.request(id, first), load);
  await Promise.all([load, stocks.request(id, { ...film, print_contrast: 2 })]);

  for (let contrast = 1; contrast <= 12; contrast++) {
    const recipe = { ...film, print_contrast: contrast };
    await stocks.request(id, recipe);
    const slot = stocks.slot(id, recipe);
    assert.ok(slot > 0);
    writes.length = 0;
    stocks.writeLoadedSlots(queue, {}, uploads);
    assert.deepEqual(gpu.get(slot - 1), stocks.packFilmStock({ ...calibrated, print_curves: rowsFor(contrast) }));
    if (contrast > 8) assert.deepEqual(writes, [3072]);
  }
  assert.equal(stocks.loadedCount, 8);
  const basePath = '/api/film-stocks/kodak_portra_800_push2?paper=kodak_2383&lab_levels=true';
  assert.deepEqual(paths.filter(path => !path.includes('/print-curve?')), [basePath]);
  assert.equal(paths.length, 13);
  assert.ok(paths.includes('/api/film-stocks/kodak_portra_800_push2/print-curve?paper=kodak_2383&contrast=12'));

  // The base recipe was evicted as a slot, but the exact data still lives
  // with its variants. Returning to zero must restore the unmodified rows.
  await stocks.request(id, film);
  const baseSlot = stocks.slot(id, film);
  writes.length = 0;
  stocks.writeLoadedSlots(queue, {}, uploads);
  assert.deepEqual(writes, [3072]);
  assert.deepEqual(gpu.get(baseSlot - 1), stocks.packFilmStock(calibrated));
  assert.equal(paths.length, 13);
});

test('stock loads redraw only previews that looked up a missing slot without waiting', async () => {
  const { stocks, paths } = filmStockHarness();
  const notices = [];
  stocks.onLoad(id => notices.push(id));
  const id = 'kodak_portra_400';
  await stocks.request(id, { print_contrast: 64 });
  assert.deepEqual(notices, []);
  assert.equal(stocks.slot(id, { print_contrast: 65 }), 0);
  await stocks.request(id, { print_contrast: 65 });
  assert.deepEqual(notices, [id]);
  assert.ok(stocks.slot(id, { print_contrast: 65 }) > 0);

  await stocks.request('fujifilm_velvia_100', { print_contrast: 80, print_paper: 'kodak_2383', lab_levels: true });
  assert.equal(paths.at(-1), '/api/film-stocks/fujifilm_velvia_100?lab_levels=true');
  assert.equal(stocks.slot('fujifilm_velvia_100', { print_contrast: -80, lab_levels: true }),
    stocks.slot('fujifilm_velvia_100', { lab_levels: true }));
});


test('stock preparation retries transport errors in base and Print tables, not missing or invalid data', async () => {
  const requests = new Map();
  const { stocks } = filmStockHarness(path => {
    requests.set(path, (requests.get(path) ?? 0) + 1);
    if (path.includes('kodak_ektar_100')) return { ok: false, status: 404 };
    if (path.includes('kodak_portra_160')) return { ok: true, json: () => ({ format: 'unknown' }) };
    if (requests.get(path) !== 1) return null;
    if (path.includes('print-curve')) throw new TypeError('response connection lost');
    return { ok: false, status: 503 };
  });
  const film = { film_stock: 'kodak_portra_400', print_paper: 'kodak_2383', print_contrast: 44 };
  assert.equal(await stocks.prepare({ film_look: film }), true);
  assert.ok(stocks.slot(film.film_stock, film) > 0);
  assert.deepEqual([...requests.values()], [2, 2]);
  for (const id of ['kodak_ektar_100', 'kodak_portra_160']) {
    const grade = { film_look: { film_stock: id } };
    assert.equal(await stocks.prepare(grade), false);
    assert.equal(await stocks.prepare(grade), false);
    assert.equal(requests.get(`/api/film-stocks/${id}`), 1);
  }
});

test('a failed stock never draws a stock-less frame as exact and a later request can recover', async () => {
  let attempts = 0;
  const { stocks } = filmStockHarness(() => ++attempts <= 2 ? { ok: false, status: 503 } : null);
  const branch = { film_look: { film_stock: 'kodak_portra_400' } };
  context.window.HDRFilmStocks = stocks;
  try {
    const preview = new Preview(null);
    preview.available = true;
    preview.sessionId = 'photo';
    const canvas = { getContext: () => assert.fail("unqualified frame entered the GPU graph") };
    const result = await preview.renderToFrame(canvas, 'photo', 'hdr', { hdr: branch }, () => [], 64, [], 1);
    assert.equal(result, false);
    assert.equal(preview.lastRenderRefusal.reason, 'film-stock-unavailable');
    assert.equal(attempts, 2);
    assert.equal(await stocks.prepare(branch), true);
    assert.ok(stocks.slot(branch.film_look.film_stock) > 0);
  } finally {
    delete context.window.HDRFilmStocks;
  }
});

test('ordinary bounded Grade shares the cropped path across tiers without narrowing peak consumers', () => {
  const usesBoundedPath = vm.runInContext('usesBoundedGradeTilePath', context);
  const params = new Float32Array(HDRGpuParamLayout.count);
  const options = { gradePreview: true, boundedPresentation: true, viewport: { x: 1, y: 2, width: 3, height: 4 } };
  for (const tier of ['interactive', 'settled', 'refinement']) {
    const draw = { ...options, tier };
    for (const mode of [0, 2, 3, 4]) {
      params[indices.HIGHLIGHT_MODE] = mode;
      assert.equal(usesBoundedPath(params, draw), true, mode);
    }
    params[indices.HIGHLIGHT_MODE] = 0;
    for (const consumer of ['measureOnly', 'delivery', 'analysisPatch', 'neutralPaperAnchor', 'peakReadback',
      'requireTilePeak', 'roiCatchUp', 'noiseView', 'microQuick', 'hslOverlay', 'highlightAnchorOnly', 'scopeAnalysis',
      'auxiliaryFrame', 'underlayerOnly', 'backgroundUnderlayer']) {
      assert.equal(usesBoundedPath(params, { ...draw, [consumer]: true }), false, consumer);
    }
    assert.equal(usesBoundedPath(params, { ...draw, overlayIndex: 0 }), false, 'Local Show mask');
    assert.equal(usesBoundedPath(params, draw, true), false, 'Micro Grain');
    assert.equal(usesBoundedPath(params, { ...draw, viewport: null }), false, 'no viewport');
    assert.equal(usesBoundedPath(params, { ...draw, boundedPresentation: false }), false, 'unbounded');
    assert.equal(usesBoundedPath(params, { ...draw, gradePreview: false }), false, 'other workflows');
    params[indices.NOISE_VIEW] = 1;
    assert.equal(usesBoundedPath(params, draw), false, 'Show noise GPU parameter');
    params[indices.NOISE_VIEW] = 0;
    for (const mode of [1, -1]) {
      params[indices.HIGHLIGHT_MODE] = mode;
      assert.equal(usesBoundedPath(params, draw), false, mode === 1 ? 'Peak Fit' : 'anchor measurement');
    }
  }
});

test('gesture diagnostics count each resolve once and evaluate each zoom key once', () => {
  let at = 0, keyReads = 0, layoutReads = 0, key = 'today';
  const rafs = [], events = [];
  const canvas = { width: 640, height: 480, style: {},
    hdrWholeFrame: { key, lane: 'hdr', sessionId: 'photo', geometrySignature: 'geo', edge: 640 } };
  const renderer = { denoiseCounters: { resolveCalls: 10 }, gestureCounters: { tileResolves: 5 } };
  const state = { session: { session_id: 'photo' }, activeWorkflow: 'grade', currentView: 'hdr',
    zoomPercent: 40, fitZoomPercent: 40, gpuPreview: renderer, previewGeneration: { hdr: 2 } };
  const ui = vm.createContext({ state, window: { addEventListener() {} }, els: { previewCanvas: canvas, previewDenoiseDetail: {} },
    HDRDiagnostics: { event: (_group, name, fields) => events.push({ name, fields }) },
    performance: { now: () => at }, requestAnimationFrame: cb => rafs.push(cb),
    setTimeout() {}, clearTimeout() {}, pendingCustomZoom: () => null, holdingNativeDenoisePictureForFit: () => false,
    requiredProcessingLongEdge: () => 640, geometrySignature: () => 'geo',
    currentWholeFrameKey: () => { keyReads++; return key; },
    previewIsVisible: () => true, sharpPatchCoversViewport: () => { layoutReads++; return true; } });
  vm.runInContext(declarations('hasValidWholeBase'), ui);
  vm.runInContext(frontendSource('grade-gesture-diagnostics.js'), ui);
  const gesture = ui.window.HDRGradeGesture;
  gesture.beginSlider('detail.texture');
  renderer.denoiseCounters.resolveCalls += 3;
  renderer.gestureCounters.tileResolves += 2; // two of the same resolves finished in tiles
  gesture.endSlider();
  assert.equal(events.shift().fields.denoise_resolves, 3);

  gesture.zoomStep(100, 40, false);
  at = 50; rafs.shift()(at);
  assert.equal(keyReads, 1);
  key = 'new-grade';
  at = 250; rafs.shift()(at);
  assert.equal(keyReads, 2);
  let zoom = events.shift().fields;
  assert.equal(zoom.sharp_ms, 50);
  assert.equal(zoom.stale_frames, 1);
  assert.equal(layoutReads, 0);

  canvas.hdrFrameRegion = { gradeKey: key, lane: 'hdr', processingEdge: 640 };
  canvas.hdrSharpDetail = { element: {}, longEdge: 640 };
  state.acceptedPresentation = { exact: true, lane: 'hdr', processedLongEdge: 640, generation: 2, geometrySignature: 'geo' };
  gesture.zoomStep(40, 100, false);
  at = 500; rafs.shift()(at);
  assert.equal(keyReads, 3);
  assert.equal(layoutReads, 1);
  zoom = events.shift().fields;
  assert.equal(zoom.sharp_ms, 250);
  assert.equal(zoom.stale_frames, 0);
});


test('a cancelled Mist generation evicts its incomplete tile and the next draw caches it', async () => {
  const { preview, detail, context, Scheduler, proxy, params, used } = tiledFixture();
  for (const field of ['FILM_RESPONSE_ENABLED', 'FILM_LOOK_STRENGTH', 'LENS_FILTER', 'LENS_SCATTER']) params[indices[field]] = 1;
  let current = true, cancel = true, destroys = 0;
  const createTexture = preview.device.createTexture;
  preview.device.createTexture = desc => desc?.label === 'lens-glow-tile'
    ? { ...createTexture(), destroy() { destroys++; } } : createTexture();
  const encode = preview.encodeFilmChain;
  preview.encodeFilmChain = (...args) => {
    encode(...args);
    if (cancel && used.at(-1)) current = false;
  };
  const render = () => preview.encodeTiledGeneration(detail, context, proxy, { format: 'rgba16float' }, {}, params, {
    Scheduler, tileSize: 64, boundedPresentation: true, lensGlowRecipe: { hdr: {} }, isCurrent: () => current,
  });
  assert.equal((await render()).rendered, false);
  assert.equal(used[0]?.ready, false);
  assert.equal(preview.lensGlowTiles.size, 0);
  assert.equal(destroys, 1);
  current = true;
  cancel = false;
  assert.equal((await render()).rendered, true);
  assert.ok(used[1]?.ready);
  assert.notEqual(used[1], used[0]);
  assert.equal((await render()).rendered, true);
  assert.equal(used[2], used[1]);
});


test('Local Texture crossing zero retains warm bands only for the same upstream picture', async () => {
  const { preview, detail, context, Scheduler, proxy, params } = tiledFixture();
  const before = { id: 'before', opacity: 1, mask: {}, hdr_grade: { exposure: 0 } };
  const local = { id: 'texture', opacity: 1, mask: {}, hdr_grade: { detail: { texture_amount: 30 } } };
  preview.localCurveOffsets = new Map([[local.id, 16]]);
  preview.curveSampleCache.set('hdr:packed', { signature: 'global LUT' });
  preview.curveSampleCache.set('hdr:local:texture:packed', { signature: 'local LUT' });
  preview.maskTileBatch = { plan: ({ locals, tiles }) => locals.map((_, localIndex) => ({ localIndex, tiles })) };
  preview.maskRequestCoordinator = { run: async (_generation, batches) => ({ current: true,
    results: batches.map(({ localIndex, tiles }) => ({ localIndex,
      entries: new Map(tiles.map(({ key }) => [key, { texture: proxy.texture }])) })) }) };
  const render = async (amount, tier = 'interactive') => {
    local.hdr_grade.detail.texture_amount = amount;
    const activeLocals = [before, local];
    const result = await preview.encodeTiledGeneration(detail, context, proxy, { format: 'rgba16float' }, {}, params, {
      Scheduler, tier, tileSize: 64, boundedPresentation: true, gradePreview: true, activeLocals,
      detailCurveSignatures: amount ? preview.detailCurveSignatures('hdr', activeLocals) : null,
    });
    assert.equal(result.rendered, true, result.refusals?.join(', '));
    return result.metrics;
  };

  assert.equal((await render(30, 'settled')).detailLocalCacheMisses, 1);
  const [warmBand] = preview.detailBandTiles.keys();
  assert.equal((await render(0)).detailAnalysisPasses, 0);
  assert.ok(preview.detailBandTiles.has(warmBand));
  const reused = await render(-30);
  assert.equal(reused.detailLocalCacheHits, 1);
  assert.equal(reused.detailAnalysisPasses, 0);

  before.hdr_grade.exposure = 1;
  assert.equal((await render(0)).detailAnalysisPasses, 0);
  assert.equal(preview.detailBandTiles.size, 0);
  const changed = await render(-30);
  assert.equal(changed.detailLocalCacheHits, 0);
  assert.equal(changed.detailAnalysisPasses, 7);
});


test('a separate scope measurement receives the exact peak without replacing viewer metrics', async () => {
  const { preview, detail, context, Scheduler, proxy, params } = tiledFixture();
  const texture = proxy.texture;
  preview.ensureScopePeakTarget = () => ({ texture });
  preview.readScopePeak = async () => 7.125;
  const viewerMetrics = { exactPeak: 1 };
  preview.tiledExecutionMetrics = viewerMetrics;
  const result = await preview.encodeTiledGeneration(detail, context, proxy, { format: 'rgba16float' }, {}, params, {
    Scheduler, tileSize: 64, measureOnly: true,
  });
  assert.equal(result.rendered, true);
  assert.equal(result.metrics.exactPeak, 7.125);
  assert.equal(preview.tiledExecutionMetrics, viewerMetrics);
});


test("an odd tile charges and retires all four Texture pyramid planes", () => {
  const preview = new Preview({});
  const created = [];
  preview.device = { createTexture: spec => {
    const texture = { spec, releases: 0, destroy() { this.releases++; } };
    created.push(texture);
    return texture;
  } };
  preview.recordAllocation = () => {};
  preview.recordAllocationFailure = () => {};
  preview.retireGpuResource = (_bytes, release) => release();
  const plan = preview.tileGraphBytes(259, 261, "rgba16float", false, false, 4, true, false, true);
  const graph = preview.ensureTileGraph(259, 261, "rgba16float", "rgba16float", false, false, 4, false, true, false, true);
  assert.equal(graph.byteSize, plan);
  const planes = created.filter(texture => texture.spec.label?.startsWith("detail-pyramid"));
  assert.equal(planes.length, 4);
  const bytes = planes.reduce((sum, texture) => sum + 4 * texture.spec.size.width * texture.spec.size.height, 0);
  assert.equal(plan - preview.tileGraphBytes(259, 261, "rgba16float", false, false, 4), bytes);
  assert.equal(preview.ensureTileGraph(259, 261, "rgba16float", "rgba16float", false, false, 4, false, true, false, true), graph);
  preview.destroyTileGraph("tileGraph", true);
  assert.ok(planes.every(texture => texture.releases === 1));
  assert.equal(preview.tileGraph, null);
});
