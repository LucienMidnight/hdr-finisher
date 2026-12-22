const assert = require('node:assert/strict');
const vm = require('node:vm');
const { test } = require('node:test');
const { frontendSource, declarations } = require('./frontend-source.js');
const { HDRGpuParamLayout } = require('../frontend/gpu-param-layout.js');
const { HDRViewportRequest } = require('../frontend/viewport-request.js');

const context = vm.createContext({ window: { HDRViewportRequest }, HDRViewportRequest, performance: { now: () => 0 }, console,
  HDRTone: require('../frontend/tone-engine.js'), HDRGrainRoute: require('../frontend/grain-route.js'),
  GPUTextureUsage: { TEXTURE_BINDING: 4, COPY_DST: 2, RENDER_ATTACHMENT: 16 },
  GPUBufferUsage: { STORAGE: 1, COPY_DST: 2 } });
vm.runInContext(frontendSource('graph-scale.js'), context);
vm.runInContext(frontendSource('webgpu-shaders.js'), context);
vm.runInContext(frontendSource('webgpu-preview.js'), context);
const Preview = context.window.HDRWebGPUPreview;
const indices = HDRGpuParamLayout.indices;

test('scheduled coarse requests reach the renderer without downgrading settled requests', async () => {
  const requests = [];
  const state = { currentView: 'hdr', session: { session_id: 'grain-test', source: { width: 7968, height: 5320 } },
    previewGeneration: { hdr: 1 }, gpuDraftRefusals: {}, adjustments: {},
    denoise: { enabled: false, controls: {} }, denoiseRuntime: { hdr: {} },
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
  for (const field of ['WHITES', 'TONE_LIMITER', 'TONE_GREY', 'TONE_KNEE', 'EXPOSURE',
    'BLACK_AND_WHITE_MAGENTAS', 'PRIMARIES_MATRIX_22', 'TONE_EQUALIZER_ADJUSTMENT_EV_15']) {
    params[indices[field]] = 0.5;
    keys().forEach((key, i) => assert.notEqual(key, original[i], field));
    params[indices[field]] = 0;
  }
  for (const field of ['CURVES_ENABLED', 'HIGHLIGHT_ANCHOR', 'HIGHLIGHT_TARGET', 'FILM_LOOK_ENABLED', 'COLOR_GRADING_ENABLED', 'HSL_CHANNEL_COUNT']) {
    params[indices[field]] = 1;
    assert.deepEqual(keys(), original, field);
    params[indices[field]] = 0;
  }
  source.sourceEpoch = 2;
  keys().forEach((key, i) => assert.notEqual(key, original[i]));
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

test('High ISO middle levels can be reblended for sliders, but not a different sensor, lens or checkbox recipe', () => {
  const preview = new Preview(null);
  const lens = { highIsoSourceKey: 'sensor', highIsoLensKey: 'auto', highIsoDimensions: {} };
  preview.highIsoSource = { key: JSON.stringify(['photo', 'sensor']), lensKey: 'auto' };
  preview.denoiseSourceSelector = {
    selected: 'resolved', cache: { grain: { highIso: {
      matchesRecipe: (fringes, stronger) => fringes && !stronger,
      zoomEdges: () => [2817],
    } } },
  };
  assert.deepEqual([...preview.residentGrainZoomEdges('photo', lens)], [2817]);
  assert.equal(preview.setDenoiseControls({ method: 'high_iso', highIsoLuminance: 0.83 }), true);
  assert.deepEqual([...preview.residentGrainZoomEdges('photo', lens)], [2817],
    'a slider edit reblends existing terms instead of reusing old finished pixels');
  for (const [photo, options] of [['new-photo', lens], ['photo', { ...lens, highIsoLensKey: 'off' }],
    ['photo', { ...lens, highIsoSourceKey: 'changed-raw' }],
    ['photo', { ...lens, highIsoDimensions: { strongerHaloCleanup: true } }],
    ['photo', { ...lens, highIsoDimensions: { cleanFringes: false } }]]) {
    assert.equal(preview.residentGrainZoomEdges(photo, options).length, 0);
  }
  preview.denoiseSourceSelector.selected = 'original';
  assert.equal(preview.residentGrainZoomEdges('photo', lens).length, 0);
});

test('the saved High ISO checkbox changes Fit identity without replacing the RAW source', async () => {
  const preview = new Preview(null);
  const options = { highIsoSourceKey: 'sensor', highIsoLensKey: 'auto', gradeGpuGrain: true };
  const { window } = context;
  context.AbortController = AbortController;
  const selections = [];
  const picture = {
    width: 5000, height: 4000, close() {},
    matchesRecipe(fringes, strongerHaloCleanup) {
      const current = selections.at(-1);
      return current?.fringes === fringes && current.strongerHaloCleanup === strongerHaloCleanup;
    },
    setRecipe(fringes, strongerHaloCleanup, current) {
      assert.equal(current(), true);
      selections.push({ fringes, strongerHaloCleanup });
    },
  };
  window.HDRHighIsoGrade = { open: () => picture };
  try {
    const prepare = (strongerHaloCleanup = false) => preview.prepareHighIsoDenoise('photo', 'hdr',
      { identity: 'frame', sourceIdentity: 'source' }, 'geometry', preview.denoiseSelectorGeneration,
      { method: 'high_iso', highIsoStrongerHaloCleanup: strongerHaloCleanup },
      { ...options, highIsoDimensions: { strongerHaloCleanup } });
    assert.equal(await prepare(), true);
    const original = preview.highIsoSource;
    const defaultFit = preview.denoiseSourceSelector.cache.grain.fitKey;
    assert.equal(preview.setDenoiseControls({ method: 'high_iso', highIsoStrongerHaloCleanup: true }), false,
      'the halo checkbox is not a live blend of the old Fit');
    assert.equal(preview.setDenoiseControls({ method: 'high_iso', cleanFringes: false }), false,
      'the fringe checkbox is not a live blend of the old Fit');
    assert.equal(await prepare(true), true);
    assert.equal(preview.highIsoSource, original);
    assert.notEqual(preview.denoiseSourceSelector.cache.grain.fitKey, defaultFit);
    assert.equal(await prepare(), true);
    assert.equal(preview.denoiseSourceSelector.cache.grain.fitKey, defaultFit);
    assert.deepEqual(selections, [false, true, false].map(strongerHaloCleanup => ({ fringes: true, strongerHaloCleanup })));
  } finally {
    preview.releaseHighIsoSource();
    delete window.HDRHighIsoGrade;
    delete context.AbortController;
  }
});

test('the tiled grade input follows Denoise refresh, fit and the live reconstruction recipe', () => {
  const preview = new Preview(null);
  const controls = { amount: 0.75 };
  const selector = { cache: { identity: 'model-1', grain: { fitKey: 'fit-1' } } };
  const options = {};
  const key = () => JSON.stringify(preview.denoiseInputKey(selector, controls, options));
  for (const edit of [() => { selector.cache.identity = 'model-2'; },
    () => { selector.cache.grain.fitKey = 'fit-2'; }, () => { controls.amount = 0.5; },
    () => { options.quickCpuGrain = true; }]) {
    const before = key();
    edit();
    assert.notEqual(key(), before);
  }
});

test('the Direct grade input follows an in-place CPU Grain settlement and its source epoch', async () => {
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
  const key = () => JSON.stringify(preview.sourceTextureKey(selector.resolved));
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
  const controls = { colorSplotches: .5, grainEvenness: .65 };
  const first = preview.blendReducedCleanGrain(base, controls);
  const next = preview.blendReducedCleanGrain(base, controls);
  const key = proxy => JSON.stringify(preview.sourceTextureKey(proxy));
  assert.notEqual(first.texture, next.texture);
  assert.equal(key(first), key(next));
  assert.notEqual(key(first), key(preview.blendReducedCleanGrain(base, { ...controls, colorSplotches: .75 })));
  assert.notEqual(key(first), key(preview.blendReducedCleanGrain({ ...base, texture: {} }, controls)));
  assert.notEqual(key(first), key(preview.blendReducedCleanGrain(base, { ...controls, grainEvenness: 0 })));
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
  const pipelines = Object.fromEntries(['scatter'].map(name => [name, {
    name, getBindGroupLayout: () => name,
  }]));
  Object.assign(pipelines, { response: 'response', finish: 'finish', scan: 'scan' });
  const graph = { filmTexture: { createView: () => 'film' }, finishTexture: { createView: () => 'finish' } };
  const params = new Float32Array(HDRGpuParamLayout.count);
  const parameterBinding = { buffer: 'tile parameters', offset: 256, size: params.byteLength };
  const set = (name, value) => { params[indices[name]] = value; };
  set('FILM_RESPONSE_ENABLED', 1);
  set('FILM_LOOK_STRENGTH', 1);
  set('FILM_RESOLUTION', 1);
  const render = () => preview.encodeFilmChain(encoder, pipelines, graph, 'original', source => source,
    params, 257, 129, { parameterBinding });
  render();
  assert.deepEqual(encoded, []);
  order.length = 0;
  set('FILM_RESOLUTION', 0);
  render();
  assert.deepEqual(order, ['scatter', 'finish', 'scan', 'response']);
  assert.deepEqual(encoded.map(({name}) => name), ['scatter']);
  const block = context.window.HDRWebGPUShaders.FILM_DETAIL_BLOCK;
  assert.deepEqual(encoded.map(({name,width,height,entries}) => [name,width,height,entries[0],entries[8]]), [
    ['scatter', Math.ceil(257/block.width), Math.ceil(129/block.height), 'original', 'film'],
  ]);
  assert.ok(encoded.every(({entries}) => entries[1] === parameterBinding));
  encoded.length = 0;
  set('GRAIN_ENABLED', 1);
  set('GRAIN_VIEW_MAP', 1);
  render();
  assert.deepEqual(encoded.map(({name}) => name), ['scatter']);
  encoded.length = 0;
  set('FILM_RESPONSE_ENABLED', 0);
  render();
  assert.deepEqual(encoded.map(({name}) => name), []);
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
    'renderDenoiseRoute', 'currentGrainFrame') + '\nglobalThis.accept = acceptPresentation;', ui);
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
    scheduleTileCacheTrim: noop, recordSubmission: noop, recordFrameMasks: noop, encodeFilmChain: noop,
  });
  const params = new Float32Array(HDRGpuParamLayout.count);
  const proxy = { identity: 'photo', ...region, texture: texture(), pixelFormat: 'rgba16float' };
  return { preview, detail, context, Scheduler, proxy, params, used };
}

test('tiled delivery copies every finished tile without a display target or canvas swap', async () => {
  const { preview, detail, context, Scheduler, proxy, params } = tiledFixture(150);
  const delivery = { texture: {} };
  const copies = [];
  const encoder = preview.device.createCommandEncoder;
  preview.device.createCommandEncoder = () => ({
    ...encoder(),
    copyTextureToTexture(source, target, size) {
      if (target.texture === delivery.texture) copies.push([...target.origin, ...size]);
    },
  });
  preview.ensurePresentationTarget = () => assert.fail('delivery allocated a display target');
  context.getCurrentTexture = () => assert.fail('delivery presented a canvas frame');
  const result = await preview.encodeTiledGeneration(detail, context, proxy, { format: 'rgba16float' }, {}, params, {
    Scheduler, tileSize: 64, delivery, tileBatchSize: 2,
  });
  assert.equal(result.rendered, true);
  assert.deepEqual(copies.sort((a, b) => a[0] - b[0]), [[0, 0, 64, 64], [64, 0, 64, 64], [128, 0, 22, 64]]);
  assert.equal(delivery.params.length, params.length);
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

test('Clarity-only tiled Grade reuses analysis across magnitudes and signs', async () => {
  const { preview, detail, context, Scheduler, proxy, params } = tiledFixture();
  const pipelines = Object.fromEntries([1, 2, 4, 8].map(i => [`detailOctave${i}`, {}]));
  const render = async (amount, tier = 'interactive') => {
    params[indices.DETAIL_ENABLED] = 1;
    params[indices.CLARITY_AMOUNT] = amount;
    const result = await preview.encodeTiledGeneration(detail, context, proxy, { format: 'rgba16float' }, pipelines, params, {
      Scheduler, gradePreview: true, tileSize: 64, boundedPresentation: true, tier,
    });
    assert.equal(result.rendered, true);
    return result.metrics;
  };
  assert.ok((await render(.3, 'settled')).detailAnalysisPasses >= 5);
  assert.equal((await render(-.4)).detailAnalysisPasses, 0);
  assert.equal((await render(0)).detailAnalysisPasses, 0);
  assert.equal((await render(.8)).detailAnalysisPasses, 0);
});

test('one bounded Grade batch publishes only its completely drawn pan cores and keeps 512-wide Detail bands', async () => {
  const { preview, detail, context, Scheduler, proxy, params } = tiledFixture(1536);
  preview.available = true;
  preview.device.limits = { maxTextureDimension2D: 8192 };
  preview.device.queue.onSubmittedWorkDone = async () => {};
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
  assert.equal(preview.lastPresentedFrame.tiledQueueComplete, true,
    'the cropped frame has already waited for its presentation submission');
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

test('a split Film draw reuses complete inputs only during a matching Detail drag', async () => {
  const { preview, detail, context, Scheduler, proxy, params } = tiledFixture(1536);
  preview.available = true;
  preview.device.limits = { maxTextureDimension2D: 8192 };
  preview.device.queue.onSubmittedWorkDone = async () => {};
  params[indices.DETAIL_ENABLED] = 1;
  params[indices.SHARPEN_AMOUNT] = .35;
  params[indices.SHARPEN_RADIUS] = 1.6;
  params[indices.FILM_RESPONSE_ENABLED] = 1;
  params[indices.FILM_LOOK_STRENGTH] = 1;
  params[indices.FILM_RESOLUTION] = .6;
  delete preview.composedTileHalo;
  const env = vm.createContext({ window: {} });
  vm.runInContext(frontendSource('gpu-allocator.js'), env);
  preview.gpuAllocator = new env.window.HDRGpuAllocator({ budgetBytes: 2 ** 31 });
  preview.resourceMemorySnapshot = () => ({ resident: { totalBytes: 0 }, transient: { totalBytes: 0 } });
  preview.memoryBudgetBytes = () => 2 ** 31;
  let generation = 0;
  const render = (x = 502) => preview.encodeTiledGeneration(detail, context, proxy, { format: 'rgba16float' }, {}, params, {
    Scheduler, gradeMemory: true, gradePreview: true, boundedPresentation: true, tier: 'interactive',
    viewport: { x, y: 0, width: 540, height: 64 }, tileSize: 512, visibleOnly: true,
    minimumRoiFraction: .75, applicationGeneration: ++generation,
  });
  preview.setGradeInteractionActive(true, 'detail.sharpen_amount');
  const cold = await render();
  assert.equal(cold.rendered, true);
  assert.ok(cold.metrics.detailAnalysisPasses > 0);
  params[indices.SHARPEN_AMOUNT] = .6;
  const warm = await render();
  assert.ok(warm.metrics.pairHits > 0);
  assert.equal(warm.metrics.detailAnalysisPasses, 0);
  params[indices.EXPOSURE] = 1;
  assert.equal((await render()).metrics.pairHits, 0);
  params[indices.SHARPEN_RADIUS] = 2;
  assert.equal((await render()).metrics.pairHits, 0);
  assert.equal((await render(55)).metrics.pairHits, 0);
  assert.ok((await render(55)).metrics.pairHits > 0);
  preview.setGradeInteractionActive(false);
  assert.equal(preview.detailBandTiles.size, 0, 'release retires the drag inputs');
  assert.equal((await render(55)).metrics.pairHits, 0);

  preview.setGradeInteractionActive(true, 'detail.sharpen_amount');
  preview.grainReclaimPressure = 'moderate';
  assert.equal((await render()).metrics.pairHits, 0);
  preview.grainReclaimPressure = 'none';
  preview.device.popErrorScope = async () => ({ message: 'rejected test draw' });
  assert.equal((await render()).rendered, false);
  preview.device.popErrorScope = async () => null;
  const retry = await render();
  assert.equal(retry.metrics.pairHits, 0, 'a failed encoder cannot publish inputs');
  assert.ok((await render()).metrics.pairHits > 0);
  preview.setGradeInteractionActive(false);
  preview.setGradeInteractionActive(true, 'exposure');
  assert.equal((await render()).metrics.pairHits, 0);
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

test('a rejected tiled viewport update cannot be reused as an accepted frame', async () => {
  const { preview, detail, context, Scheduler, proxy, params } = tiledFixture(128);
  const format = 'rgba16float';
  const target = preview.ensurePresentationTarget(64, 64);
  preview.presentationTarget = target;
  preview.ensurePresentationTarget = () => target;
  let submissions = 0, presentations = 0;
  preview.device.queue.submit = () => submissions++;
  const render = applicationGeneration => preview.encodeTiledGeneration(detail, context, proxy, { format }, {}, params, {
    Scheduler, gradePreview: true, tileSize: 64, boundedPresentation: true,
    viewport: { x: 0, y: 0, width: 64, height: 64 }, visibleOnly: true,
    applicationGeneration, sessionId: 'photo', lane: 'hdr',
    onFrameSubmitted: () => presentations++,
  });
  const retained = () => preview.retainedTiledFrame('photo', 'hdr', '{}', format);
  assert.equal((await render(1)).rendered, true);
  assert.equal(retained(), true);

  submissions = 0;
  preview.device.popErrorScope = async () => ({ message: 'rejected viewport update' });
  const failed = await render(2);
  assert.equal(failed.rendered, false);
  assert.match(failed.refusals[0], /rejected viewport update/);
  assert.ok(submissions > 0, 'tile work reached the queue');
  assert.equal(presentations, 1, 'the rejected frame was not published');
  assert.equal(retained(), false);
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
  preview.retainPresentedTiles(['visible-mask'], ['visible-denoise']);
  assert.equal((await present({ measureOnly: true })).execution, 'direct');
  assert.equal((await present({ underlayerOnly: true })).execution, 'direct');
  assert.equal((await present({}, comparison)).execution, 'direct');
  assert.deepEqual([...preview.presentedMaskKeys], ['visible-mask']);
  assert.deepEqual([...preview.presentedDenoiseTileKeys], ['visible-denoise']);
  assert.equal((await present({})).execution, 'direct');
  assert.equal(preview.presentedMaskKeys.size, 0);
  assert.equal(preview.presentedDenoiseTileKeys.size, 0);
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
      'requireTilePeak', 'roiCatchUp', 'noiseView', 'hslOverlay', 'highlightAnchorOnly', 'scopeAnalysis',
      'auxiliaryFrame', 'underlayerOnly', 'backgroundUnderlayer']) {
      assert.equal(usesBoundedPath(params, { ...draw, [consumer]: true }), false, consumer);
    }
    assert.equal(usesBoundedPath(params, { ...draw, overlayIndex: 0 }), false, 'Local Show mask');
    assert.equal(usesBoundedPath(params, { ...draw, viewport: null }), false, 'no viewport');
    assert.equal(usesBoundedPath(params, { ...draw, boundedPresentation: false }), false, 'unbounded');
    assert.equal(usesBoundedPath(params, { ...draw, gradePreview: false }), false, 'other workflows');
    params[indices.NOISE_VIEW] = 1;
    assert.equal(usesBoundedPath(params, draw), false, 'Show noise GPU parameter');
    params[indices.NOISE_VIEW] = 0;
    params[indices.HIGHLIGHT_MODE] = -1;
    assert.equal(usesBoundedPath(params, draw), false, 'anchor measurement');
  }
});

test('bounded Peak Fit requires the same prepared frame anchor in the tile parameters', () => {
  const usesBoundedPath = vm.runInContext('usesBoundedGradeTilePath', context);
  const params = new Float32Array(HDRGpuParamLayout.count);
  for (const tier of ['interactive', 'settled', 'refinement']) {
    const draw = { gradePreview: true, boundedPresentation: true, viewport: { x: 1, y: 2, width: 3, height: 4 }, tier };
    params[indices.HIGHLIGHT_MODE] = 1;
    // A finite packed source estimate alone doesn't prove the producer has
    // prepared the shoulder for the whole frame; a tile reduction can't do it.
    params[indices.HIGHLIGHT_ANCHOR] = 2.5;
    for (const frameHighlightAnchor of [undefined, NaN, Infinity, -1, 0.5]) {
      assert.equal(usesBoundedPath(params, { ...draw, frameHighlightAnchor }), false, 'unprepared Peak Fit');
    }
    const peakFit = { ...draw, frameHighlightAnchor: 2.5 };
    assert.equal(usesBoundedPath(params, peakFit), true, 'Peak Fit with the shared frame anchor');
    for (const consumer of ['measureOnly', 'highlightAnchorOnly', 'analysisPatch', 'peakReadback', 'requireTilePeak', 'delivery']) {
      assert.equal(usesBoundedPath(params, { ...peakFit, [consumer]: true }), false, consumer);
    }
    params[indices.HIGHLIGHT_ANCHOR] = 0;
    assert.equal(usesBoundedPath(params, { ...draw, frameHighlightAnchor: 0 }), true, 'black frame');
    params[indices.HIGHLIGHT_MODE] = -1;
    assert.equal(usesBoundedPath(params, { ...draw, frameHighlightAnchor: 0 }), false, 'anchor measurement');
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
  vm.runInContext(declarations('hasMountedWholeBase', 'hasValidWholeBase'), ui);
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
  assert.ok(changed.detailAnalysisPasses > 0);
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


test("an odd tile charges and retires both compact Detail scales", () => {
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
  const planes = created.filter(texture => texture.spec.label === "detail-size-pyramid");
  assert.equal(planes.length, 4);
  const bytes = planes.reduce((sum, texture) => sum + (texture.spec.format === "rgba16float" ? 8 : 4) * texture.spec.size.width * texture.spec.size.height, 0);
  assert.equal(plan - preview.tileGraphBytes(259, 261, "rgba16float", false, false, 4), bytes);
  assert.equal(preview.ensureTileGraph(259, 261, "rgba16float", "rgba16float", false, false, 4, false, true, false, true), graph);
  preview.destroyTileGraph("tileGraph", true);
  assert.ok(planes.every(texture => texture.releases === 1));
  assert.equal(preview.tileGraph, null);
});

test('Clean Grain borrows native pixels only when the entire padded edit is current and covered', () => {
  const preview = new Preview(null);
  const frame = { sessionId: 'sony', lane: 'hdr', geometrySignature: '{}', sourceIdentity: 'source',
    width: 3000, height: 2000 };
  const grain = { width: 4000, height: 2667, nativeEdge: 4000, sourceEpoch: 3, sourceKey: 'repair-1',
    workingSpace: 'acescg', pixelFormat: 'rgba16float', fitKey: 'first' };
  const view = { x: 600, y: 300, width: 1500, height: 1200 };
  const plan = preview.cleanGrainSourceWindow(frame, grain, view, 151);
  assert.deepEqual({ ...plan.region }, { x: 648, y: 248, width: 2304, height: 1904 });
  const source = { ...frame, ...grain, longEdge: grain.nativeEdge, region: plan.region, grainSourceKey: grain.sourceKey };
  preview.proxies.set(plan.key, source);
  const borrow = (g = {}, f = {}, region = view, margin = 151) =>
    preview.cleanGrainSourceWindow({ ...frame, ...f }, { ...grain, ...g }, region, margin)?.held;
  assert.equal(borrow({ fitKey: 'new-strength' }), source);
  assert.equal(borrow({}, {}, { ...view, width: 1000 }), source);
  assert.equal(borrow({}, {}, view, 155), null);
  assert.equal(borrow({}, {}, { ...view, x: 610 }), null);
  for (const change of [{ sourceEpoch: 4 }, { sourceKey: 'repair-2' }, { workingSpace: 'linear-srgb' }])
    assert.equal(borrow(change), null);
  for (const change of [{ geometrySignature: 'crop' }, { lane: 'sdr' }, { sessionId: 'canon' }, { sourceIdentity: 'authored-sdr' }])
    assert.equal(borrow({}, change), null);
  assert.deepEqual({ ...preview.cleanGrainSourceWindow(frame, grain,
    { x: 0, y: 0, width: frame.width, height: frame.height }, 151).region },
    { x: 0, y: 0, width: 4000, height: 2667 });
});

test('delivery can reuse only the resident native half-float source of the guide rendition', () => {
  const preview = new Preview(null);
  const proxy = { sessionId: 'job', lane: 'sdr', geometrySignature: '{}', sourceIdentity: 'source', longEdge: 1024 };
  const grain = { width: 3464, height: 5202, nativeEdge: 5202, sourceEpoch: 5, workingSpace: 'acescg' };
  const original = { ...proxy, ...grain, texture: { destroy() {} }, identity: "job:sdr", longEdge: 5202, pixelFormat: 'rgba16float' };
  const read = changes => {
    const source = { ...original, ...changes };
    preview.proxies.set(source.identity, source);
    return preview.cleanGrainDeliverySource(proxy, { original: source, cache: { grain } });
  };
  assert.equal(read({}).texture, original.texture);
  for (const change of [{ lane: 'hdr' }, { sourceIdentity: 'authored-sdr' }, { sessionId: 'old' },
    { width: 1024 }, { region: {} }, { sourceEpoch: 4 }, { pixelFormat: 'rgba32float' }]) assert.equal(read(change), null);
  assert.equal(preview.cleanGrainDeliverySource(proxy, { original, cache: { grain } }), null);
});

test("tiled drags prepare offscreen and recheck the edit before replacing the visible frame", async () => {
  for (const supersede of [false, true]) {
    const { preview, detail, context, Scheduler, proxy, params } = tiledFixture(1536);
    preview.available = true;
    preview.device.limits = { maxTextureDimension2D: 8192 };
    let submits = 0, copies = 0, current = true, release;
    const previousPresentation = new Promise(resolve => { release = resolve; });
    preview.device.queue.submit = () => { submits++; };
    preview.device.queue.onSubmittedWorkDone = async () => {};
    const acquire = context.getCurrentTexture;
    context.getCurrentTexture = () => { copies++; return acquire(); };
    const drawing = preview.encodeTiledGeneration(detail, context, proxy, { format: "rgba16float" }, {}, params, {
      Scheduler, gradeMemory: true, gradePreview: true, boundedPresentation: true, tier: "interactive",
      viewport: { x: 502, y: 0, width: 540, height: 64 }, tileSize: 512, visibleOnly: true,
      minimumRoiFraction: .75, applicationGeneration: 2, previousPresentation, isCurrent: () => current,
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(submits > 0);
    assert.equal(copies, 0);
    current = !supersede;
    release();
    const result = await drawing;
    assert.equal(result.rendered, !supersede);
    assert.equal(copies, supersede ? 0 : 1);
    if (!supersede) assert.equal(preview.lastPresentedFrame.tiledQueueComplete, true);
  }
});

test('only a replacement edit needing the same Deep Clean Fit can keep the native pass', () => {
  const renderer = new Preview(null);
  const picture = { geometryKey: 'null', matchesRecipe: (fringes, strong) => fringes && !strong };
  const source = { key: JSON.stringify(['photo', 'raw']), lensKey: 'lens', picture };
  renderer.highIsoSource = source;
  renderer.denoiseSourceSelector = {selected:'resolved', cache:{grain:{highIso:picture}}};
  const options = { highIsoSourceKey:'raw', highIsoLensKey:'lens', highIsoDimensions:{geometry:null} };
  const token = {cancelReason:'superseded-by-edit'};
  const state = { activeWorkflow:'grade', currentView:'hdr', session:{session_id:'photo'}, gpuPreview:renderer,
    denoiseRuntime:{hdr:{}}, previewResolutionOverride:false, fitZoomPercent:18, zoom:18 };
  const c = vm.createContext({state, geometrySignature: () => 'same', highIsoZoomActive: () => true,
    geometryDraftActive: () => false, requestedZoomPercent: () => state.zoom, gradeFitProcessingEdge: () => 1456,
    gpuFrameSizeAt: () => ({width:1456,height:972}), highIsoSourceOptions: () => options});
  vm.runInContext(declarations('keepHighIsoFitForEdit'), c);
  const wanted = c.keepHighIsoFitForEdit('hdr', token, 1456);
  assert.ok(wanted(1456,972));
  assert.equal(wanted(1456,970),false);
  for (const [owner, key, value] of [[token,'cancelReason','superseded-by-navigation'],
    [state,'zoom',49],[state,'currentView','sdr'],[state,'activeWorkflow','library'],
    [renderer,'grainReclaimPressure','warning'],[renderer,'deviceLost',true],
    [renderer,'resourceGeneration',23],[renderer,'highIsoSource',{...source}],
    [options,'highIsoLensKey','other'],[options.highIsoDimensions,'strongerHaloCleanup',true],
    [options.highIsoDimensions,'geometry',{rotation:1}], [state.denoiseRuntime.hdr,'dirty',true]]) {
    const original = owner[key];
    owner[key] = value;
    assert.equal(wanted(1456,972),false,key);
    owner[key] = original;
  }
});

test('a superseded Deep Clean draw can finish loading Fit but cannot blend or present it', async () => {
  for (const compatible of [true,false]) {
    let live = true, allocations = 0, released = 0, blends = 0;
    const device = {
      limits:{maxStorageBufferBindingSize:4096,maxBufferSize:4096,maxTextureDimension2D:1024},
      createShaderModule:()=>({getCompilationInfo:async()=>({messages:[]})}),
      createBindGroupLayout(){},createPipelineLayout(){},createComputePipelineAsync(){},
      createBuffer:({size})=>({size,destroy(){released++;}}),
      createTexture(){blends++; throw Error('stale blend');},
      queue:{writeBuffer(){live=false;},async onSubmittedWorkDone(){}},
    };
    const c = vm.createContext({window:{HDRHighIsoGpu:{},HDRLensGridShader:{}}, document:{currentScript:{src:'https://test.invalid/a'}},
      navigator:{userAgent:'test'}, URL, URLSearchParams, Response, DOMException, performance, clearTimeout, GPUBufferUsage:{},
      GPUTextureUsage:{}, GPUShaderStage:{}, fetch:async url => url instanceof URL ? new Response('shader')
        : new Response(new Uint8Array(4*3*80),{headers:{'X-High-Iso-Gain':'1'}})});
    vm.runInContext(frontendSource('high-iso-grade.js'), c);
    const renderer = {device, gpuAllocator:{releaseReservation(){}}, recordStage(){},
      async reserveDenoiseGpu(){allocations++;}};
    const picture = c.window.HDRHighIsoGrade.open(renderer,'/raw',new AbortController().signal,{width:8,height:6});
    await assert.rejects(picture.fit(4,3,{},()=>live,null,false,null,false,null,
      {keepFit:(w,h)=>compatible && w===4 && h===3}), {name:'AbortError'});
    assert.equal(blends,0);
    assert.equal(picture.hasFit(4,3),compatible);
    if (compatible) await picture.prepareFit(4,3,()=>true);
    assert.equal(allocations,1);
    await picture.close();
    assert.equal(released,1);
  }
});
