const assert = require('node:assert/strict');
const vm = require('node:vm');
const { indices } = require('../frontend/gpu-param-layout.js').HDRGpuParamLayout;
const { test } = require('node:test');
const { declarations, frontendSource } = require('./frontend-source.js');
function fixture() {
  const jobs = [], cache = new Map(), inflight = new Map();
  const state = { session: { session_id: 'one', source: { width: 8000, height: 5000 } },
    adjustments: {}, editRevision: 1, previewGeneration: { hdr: 2 }, importGeneration: 3,
    currentView: 'hdr', requestedEdge: 1600, gpuPreview: { available: true,
      measureEditingPeak: (...args) => new Promise((resolve, reject) => jobs.push({ resolve, reject, options: args.at(-1) })) } };
  const identity = { gradeSourceIdentity: 'generated-sdr', grainPreparation: 'grain-a' };
  const context = vm.createContext({ AbortController, localsBypassed: () => false, state, exactScopePeakCache: cache, exactScopePeakInflight: inflight,
    scopePresentationIdentity: () => ({ ...identity }), geometrySignature: () => 'geometry',
    previewTargetLongEdge: () => 8000, performance: { now: () => 1 }, els: { previewCanvas: {} },
    sampleCurvePoints: () => {}, localAdjustments: () => [], projectReferenceWhiteNits: () => 203,
    requiredProcessingLongEdge: () => state.requestedEdge,
    recordEditingMeasurement: () => {} });
  vm.runInContext(declarations('exactScopePeakKey', 'peakPreparationMatches', 'measureExactScopePeak', 'measureExactScopePeakInner',
    'cancelExactScopePeakMeasurements'), context);
  return { state, identity, jobs, cache, inflight, run: options => context.measureExactScopePeak(options),
    yieldToEdit: context.cancelExactScopePeakMeasurements };
}
const result = { rendered: true, metrics: { exactPeak: 3, exactPeakLongEdge: 8000, tileCount: 100 } };

test('Exact peak reuses only the same SDR source and Clean Grain preparation', async () => {
  const { state, identity, jobs, run } = fixture();
  state.currentView = 'sdr';
  state.previewGeneration.sdr = 2;
  const first = run();
  assert.equal(jobs[0].options.identity, 'generated-sdr');
  jobs[0].resolve(result);
  assert.equal((await first).peak, 3);
  assert.equal((await run()).peak, 3);
  assert.equal(jobs.length, 1);

  identity.gradeSourceIdentity = 'authored-sdr';
  const authored = run();
  assert.equal(jobs[1].options.identity, 'authored-sdr');
  identity.grainPreparation = 'grain-b';
  assert.equal(jobs[1].options.isCurrent(), false);
  jobs[1].resolve(result);
  assert.equal(await authored, null);
  const replacement = run();
  jobs[2].resolve(result);
  assert.equal((await replacement).peak, 3);
  identity.grainPreparation = 'grain-c';
  const renewed = run();
  jobs[3].resolve(result);
  assert.equal((await renewed).peak, 3);
});

function peakRenderer() {
  const context = vm.createContext({ window: {}, document: { createElement: () => ({}) }, performance,
    AbortController, AbortSignal, structuredClone,
    GPUTextureUsage: { TEXTURE_BINDING: 1, COPY_DST: 2, RENDER_ATTACHMENT: 4, COPY_SRC: 8 } });
  for (const name of ['tone-engine.js', 'graph-scale.js', 'viewport-request.js',
    'hsl-selection-gpu.js', 'webgpu-shaders.js', 'webgpu-preview.js']) {
    vm.runInContext(frontendSource(name), context);
  }
  context.HDRTone = context.window.HDRTone;
  context.window.HDRHslSelectionGpu = context.HDRHslSelectionGpu;
  return new context.window.HDRWebGPUPreview(null);
}

test('Repeated robust highlight anchor measurements retain one dedicated set of intermediates', async () => {
  const renderer = peakRenderer(), viewer = {};
  renderer.editingAnalysisCanvas = {};
  renderer.device = { createTexture: () => ({ destroy() {} }) };
  const source = { width: 1600, height: 1068, workingSpace: 'acescg' };
  renderer.loadProxy = async () => source;
  renderer.highlightAnchorRequest = () => ({ key: 'anchor' });
  renderer.ensurePeakReductionPipeline = async () => ({});
  renderer.runPeakReduction = async (_pipeline, film) => {
    assert.ok(film);
    return 3;
  };
  const canvases = [];
  renderer.renderTo = async (canvas, _session, _lane, adjustments) => {
    assert.equal(adjustments.hdr.highlight_section_enabled, false);
    canvases.push(canvas);
    renderer.scopeSources.set(canvas, renderer.ensureIntermediate(canvas, source.width, source.height));
    return source;
  };
  for (const revision of [1, 2, 3]) {
    const result = await renderer.measureEditingPeak(viewer, 'session', 'hdr',
      { hdr: { highlight_section_enabled: true, highlight_compression_peak_measurement: 'robust' } },
      () => {}, [], revision, 203, { width: 8000, height: 5340 }, { highlightAnchorOnly: true });
    assert.equal(result.highlightAnchor.value, 3);
  }
  assert.equal(renderer.intermediates.size, 1);
  assert.notEqual(canvases[0], renderer.editingAnalysisCanvas);
  assert.notEqual(canvases[0], viewer);
  renderer.resetSession();
  assert.equal(renderer.intermediates.size, 0);
  assert.equal(renderer.highlightAnchorCanvas, null);
});

test('Concurrent robust anchors never measure a newer edit on their shared canvas', async () => {
  const renderer = peakRenderer();
  const source = { width: 1600, height: 1068, workingSpace: 'acescg' };
  const compiling = Promise.withResolvers(), pipeline = Promise.withResolvers();
  const reducing = Promise.withResolvers(), readback = Promise.withResolvers();
  const rendered = [];
  renderer.loadProxy = async () => source;
  renderer.highlightAnchorRequest = (_lane, adjustments) => ({ key: `anchor-${adjustments.hdr.exposure}` });
  renderer.ensurePeakReductionPipeline = async () => {
    compiling.resolve();
    return pipeline.promise;
  };
  renderer.renderTo = async (canvas, _session, _lane, _adjustments, _curveSampler, _edge, _locals, revision) => {
    rendered.push(revision);
    const frame = renderer.scopeSources.get(canvas) || { ...source, filmTexture: {} };
    frame.filmTexture.value = revision;
    renderer.scopeSources.set(canvas, frame);
    return source;
  };
  renderer.runPeakReduction = async (_pipeline, film, _width, _height, _params, _method, key) => {
    if (key === 'anchor-1') {
      reducing.resolve();
      await readback.promise;
    }
    renderer.peakReductionCache.set(key, film.value);
    return film.value;
  };
  const measure = (revision, isCurrent) => renderer.measureEditingPeak({}, 'session', 'hdr',
    { hdr: { highlight_compression_peak_measurement: 'robust', exposure: revision } },
    () => {}, [], revision, 203, source, { highlightAnchorOnly: true, isCurrent });
  let stale = false;
  const first = measure(1, () => !stale);
  await compiling.promise;
  const skipped = measure(2, () => false);
  const latest = measure(3);
  pipeline.resolve({});
  await reducing.promise;
  await new Promise(resolve => setImmediate(resolve));
  const duringReadback = [...rendered];
  stale = true;
  readback.resolve();
  const [firstResult, skippedResult, latestResult] = await Promise.all([first, skipped, latest]);
  assert.deepEqual(duringReadback, [1]);
  assert.deepEqual(rendered, [1, 3]);
  assert.equal(firstResult, null);
  assert.equal(skippedResult, null);
  assert.equal(latestResult.highlightAnchor.value, 3);
  assert.equal(renderer.peakReductionCache.get('anchor-1'), 1);
  assert.equal(renderer.peakReductionCache.get('anchor-3'), 3);
});

test('A scene viewport with Hue and Luma preserves the globally aligned source window', () => {
  const renderer = peakRenderer();
  const sourceSize = { width: 7968, height: 5320 };
  const frame = { ...sourceSize, longEdge: sourceSize.width, workingSpace: 'acescg' };
  renderer.lastPresentedFrame = frame;
  renderer.retainedTiledFrame = () => true;
  renderer.configureSurface = () => ({ hdr: true, format: 'rgba16float' });
  renderer.composedTileHalo = () => ({ halo: 0 });
  renderer.executionOverrideFor = () => 'tiled';
  const hue = { operator: 'leaf', leaf: { type: 'hue_range', hue_center: 90 } };
  const luma = { operator: 'leaf', leaf: { type: 'luminance_range', mask_feather: 0 } };
  const union = { operator: 'intersect', children: [hue, luma] };
  const options = { viewport: { x: 792, y: 648, width: 1691, height: 895 }, tileSize: 509 };
  const region = renderer.roiRegionFor({}, {}, 'session', 'hdr', { hdr: {} }, sourceSize, 203,
    options, [{ mask: union }], sourceSize.width);
  assert.ok(region && region.width < frame.width && region.height < frame.height);
  assert.equal(region.alignment, 4);
  assert.equal(region.x % 4, 0);
  assert.equal(region.y % 4, 0);
  assert.ok(region.x < 509 && region.y < 509);
  assert.ok(region.x + region.width > 2545 && region.y + region.height > 2036);
  luma.leaf.mask_feather = .001;
  assert.equal(renderer.roiRegionFor({}, {}, 'session', 'hdr', { hdr: {} }, sourceSize, 203,
    options, [{ mask: union }], sourceSize.width), null);
});

for (const origin of ['scope', 'source']) {
  test(`Cancelling ${origin} aborts mask loads for peak candidate ranking`, async () => {
    const renderer = peakRenderer(), source = new AbortController(), scope = new AbortController();
    renderer.sourceAbortSignal = () => source.signal;
    renderer.editingCandidateCache = new Map([['session:hdr:{}:undefined', {
      width: 1024, height: 512, samples: [[1, 2, .5, .6, .7]], working_space: 'acescg',
    }]]);
    renderer.device = { createTexture: () => ({ destroy() {} }), queue: { writeTexture() {} } };
    renderer.uploadParamsAndCurves = renderer.markResidentMaskFrame = renderer.highlightAnchorRequest = () => {};
    renderer.pipelineFor = () => ({});
    const loading = Promise.withResolvers(), finish = Promise.withResolvers();
    renderer.loadEditingMask = async (...args) => {
      const signal = args.at(-1);
      signal.addEventListener('abort', () => finish.resolve(null), { once: true });
      loading.resolve({ signal });
      return finish.promise;
    };
    const ranking = renderer.rankEditingPeakCandidates('session', 'hdr', { hdr: {} }, () => {},
      [{ opacity: 1, hdr_grade: {} }], 1, 203, { width: 1024, height: 512 }, () => true, scope.signal);
    const { signal } = await Promise.race([loading.promise, ranking.then(() => { throw new Error('No mask load'); })]);
    try {
      assert.equal(signal.aborted, false);
      (origin === 'scope' ? scope : source).abort();
      assert.equal(signal.aborted, true);
    } finally {
      finish.resolve(null);
    }
    assert.equal(await ranking, null);
  });
}

test('Concurrent peak requests share one bounded measurement, including forced requests', async () => {
  const f = fixture(), first = f.run(), second = f.run({ force: true });
  assert.equal(f.jobs.length, 1); assert.equal(f.jobs[0].options.isCurrent(), true);
  f.jobs[0].resolve(result); const [a, b] = await Promise.all([first, second]);
  assert.equal(a, b); assert.equal(a.exact, false); assert.equal(a.bounded, true); assert.equal(f.inflight.size, 0);
  assert.equal(await f.run(), a); assert.equal(f.jobs.length, 1);
});

test('Starting an edit cancels even a shared peak, and settling measures the final recipe', async () => {
  const f = fixture(), first = f.run(), other = f.run();
  f.state.previewScheduler = { interacting: true };
  f.yieldToEdit();
  assert.equal(f.jobs[0].options.signal.aborted, true);
  assert.equal(await f.run({ force: true }), null);
  assert.equal(f.state.gradePeakDeferred, true);
  assert.equal(f.jobs.length, 1);
  f.state.previewScheduler.interacting = false;
  const final = f.run();
  f.jobs[0].resolve(result);
  assert.deepEqual(await Promise.all([first, other]), [null, null]);
  assert.equal(f.cache.size, 0);
  assert.equal(f.inflight.size, 1);
  f.jobs[1].resolve({ ...result, metrics: { ...result.metrics, exactPeak: 4 } });
  assert.equal((await final).peak, 4);
});

for (const change of ['generation', 'revision', 'session', 'import', 'zoom']) {
  test(`A changed ${change} cancels obsolete measurement and cannot cache its peak`, async () => {
    const f = fixture(), job = f.run();
    if (change === 'generation') f.state.previewGeneration.hdr++;
    if (change === 'revision') f.state.editRevision++;
    if (change === 'session') f.state.session.session_id = 'two';
    if (change === 'import') f.state.importInProgress = true;
    if (change === 'zoom') f.state.requestedEdge = 8000;
    assert.equal(f.jobs[0].options.isCurrent(), false);
    f.jobs[0].resolve(result); assert.equal(await job, null);
    assert.equal(f.cache.size, 0); assert.equal(f.inflight.size, 0);
  });
}

test('A transient refusal can retry instead of poisoning the completed cache', async () => {
  const f = fixture(), first = f.run();
  f.jobs[0].resolve({ rendered: false, refusals: ['superseded'] });
  assert.equal((await first).exact, false); assert.equal(f.cache.size, 0);
  const second = f.run(); assert.equal(f.jobs.length, 2); f.jobs[1].resolve(result);
  assert.equal((await second).bounded, true);
});

test('A valid shorter-edge result retains its disclosure and remains reusable', async () => {
  const f = fixture(), first = f.run();
  f.jobs[0].resolve({ rendered: true, metrics: { exactPeak: 3, exactPeakLongEdge: 4608, tileCount: 81 } });
  const measured = await first; assert.equal(measured.exact, false);
  assert.equal(await f.run(), measured); assert.equal(f.jobs.length, 1);
});

test('Old completion cannot remove or satisfy a newer edit measurement', async () => {
  const f = fixture(), first = f.run(); f.state.previewGeneration.hdr++;
  const second = f.run(); assert.equal(f.jobs.length, 2);
  f.jobs[0].resolve(result); assert.equal(await first, null); assert.equal(f.inflight.size, 1);
  const duplicate = f.run(); assert.equal(f.jobs.length, 2);
  f.jobs[1].resolve(result); assert.equal((await second), (await duplicate));
  assert.equal(f.inflight.size, 0); assert.equal(f.cache.size, 1);
});

test('Cancelling one scope leaves the shared measurement available to the other callers', async () => {
  const f = fixture(), controller = new AbortController(), other = new AbortController();
  const scope = f.run({ signal: controller.signal });
  const independent = f.run(), remaining = f.run({ signal: other.signal });
  assert.equal(f.jobs.length, 1);
  controller.abort();
  assert.equal(await scope, null);
  assert.equal(f.cache.size, 0);
  assert.equal(f.jobs[0].options.isCurrent(), true);
  f.jobs[0].resolve(result);
  assert.equal((await independent).peak, 3);
  assert.equal(await independent, await remaining);
});

test('Cancelling every scope aborts its measurement and a replacement starts fresh', async () => {
  const f = fixture(), first = new AbortController(), second = new AbortController();
  const a = f.run({ signal: first.signal }), b = f.run({ signal: second.signal });
  assert.equal(f.jobs.length, 1);
  first.abort();
  assert.equal(f.jobs[0].options.signal.aborted, false);
  second.abort();
  assert.equal(f.jobs[0].options.signal.aborted, true);
  assert.equal(await a, null);
  assert.equal(await b, null);
  const replacement = f.run();
  assert.equal(f.jobs.length, 2);
  f.jobs[0].resolve(result);
  assert.equal(f.cache.size, 0);
  f.jobs[1].resolve(result);
  assert.equal((await replacement).peak, 3);
});

test('A zoom or foreground render can supersede a running scope at the same grade revision', async () => {
  for (const advance of [state => state.requestedEdge++, state => { state.gpuRenderSerial = 1; }]) {
    const f = fixture();
    const stale = f.run();
    advance(f.state);
    const fresh = f.run();
    assert.equal(f.jobs.length, 2);
    f.jobs[0].resolve(result);
    assert.equal(await stale, null);
    f.jobs[1].resolve(result);
    assert.equal((await fresh).peak, 3);
  }
});

test('Overlapping peak measurements release only their own patch textures', async () => {
  const renderer = peakRenderer();
  const size = { width: 512, height: 256 };
  const patches = [0, 128, 256, 384].map(x => ({ x, y: 0, width: 128, height: 128 }));
  renderer.rankEditingPeakCandidates = async () => ({ ...size, working_space: 'acescg', patches });
  renderer.roiSourceHalo = () => 0;
  renderer.retireGpuResource = (_, release) => release();
  const loaded = [];
  renderer.loadProxyRegion = async (...args) => {
    const key = args[6];
    if (args[8].probeOnly) return size;
    const source = { released: 0, texture: { destroy: () => source.released++ } };
    loaded.push(source);
    renderer.proxies.set(key, source);
    return source;
  };
  const entered = Promise.withResolvers(), continueFirst = Promise.withResolvers();
  renderer.renderTiledTo = async (...args) => {
    const options = args[11];
    const source = await options.analysisSource;
    if (args[7] === 1 && options.analysisPatch.x === 0) {
      entered.resolve();
      await continueFirst.promise;
    }
    assert.equal(source.released, 0, 'a measurement must render only from its own live textures');
    return { rendered: true, metrics: { exactPeak: args[7] + options.analysisPatch.x } };
  };
  const measure = revision => renderer.measureEditingPeak({}, 'session', 'hdr',
    { hdr: { film_look: { film_stock: 'velvia' } }, shared: {} }, () => {}, [], revision, 203, size,
    { highlightAnchorOnly: true });
  const first = measure(1);
  await Promise.race([entered.promise, first.then(() => { throw new Error('First patch did not enter rendering'); })]);
  try {
    assert.equal(loaded.length, 2, 'start only the current patch and one lookahead while a render is busy');
    const result = await measure(2);
    assert.equal(result.metrics.exactPeak, 386);
    assert.equal(result.metrics.tileCount, 4);
  } finally {
    continueFirst.resolve();
    await first;
  }
  assert.equal((await first).metrics.exactPeak, 385);
  assert.deepEqual(loaded.map(source => source.released), Array(8).fill(1));
  assert.equal(renderer.proxies.size, 0);
});

test('Maximum Peak Fit includes the darkening Vignette centre within the native patch budget', () => {
  const renderer = peakRenderer();
  const samples = Array.from({ length: 17 }, (_, i) => [i * 128, 0]);
  const evidence = { samples, width: 2130, height: 1510 };
  const values = new Uint16Array(samples.length * 4).fill(0x3c00);
  const select = (x, y, amount = -2, enabled = 1, anchor = true) =>
    renderer.selectEditingPeakPatches(evidence, values, anchor, {
      [indices.HDR_LANE]: 0, [indices.HIGHLIGHT_COLOR_HANDLING]: 0,
      [indices.VIGNETTE_ENABLED]: enabled, [indices.VIGNETTE_AMOUNT]: amount,
      [indices.VIGNETTE_CENTER_X]: x, [indices.VIGNETTE_CENTER_Y]: y,
    });
  const flat = select(.5, .5);
  assert.equal(flat.length, 16);
  assert.ok(flat.some(p => p.x === 1024 && p.y === 640));
  // Preserve a unique brightest source even when halo budgeting trims the tail.
  values.set([0x4000, 0x4000, 0x4000], 16 * 4);
  const edge = select(1, 1);
  assert.equal(edge.length, 16);
  assert.equal(edge[0].x, 2048);
  assert.deepEqual({ ...edge[1] }, { x: 2048, y: 1408, width: 82, height: 102 });
  const duplicate = select(1, 0);
  assert.equal(new Set(duplicate.map(p => p.x)).size, 16);
  for (const patches of [select(1, 1, 0), select(1, 1, 2), select(1, 1, -2, 0), select(1, 1, -2, 1, false)]) {
    assert.deepEqual(patches, duplicate);
  }
});

test('Maximum Peak Fit preserves saturated highlights that do not rank by luma', () => {
  const renderer = peakRenderer();
  const otherPatches = 16, blueX = otherPatches * 128;
  const samples = Array.from({ length: otherPatches + 1 }, (_, i) => [i * 128, 0]);
  const evidence = { samples, width: blueX + 128, height: 128 };
  const values = new Uint16Array(samples.length * 4);
  for (let i = 0; i < otherPatches; i++) values.set([0x3600, 0x3600, 0x3600, 0x3c00], i * 4); // .375
  values.set([0, 0, 0x4000, 0x3c00], otherPatches * 4); // blue 2.0
  const selected = (anchor, handling) => renderer.selectEditingPeakPatches(evidence, values, anchor, {
    [indices.HDR_LANE]: 1, [indices.LINKED_SDR]: 0, [indices.HIGHLIGHT_COLOR_HANDLING]: handling,
  });
  assert.equal(selected(true, 0).length, 16);
  assert.ok(!selected(true, 0).some(patch => patch.x === blueX));
  assert.ok(!selected(false, 2).some(patch => patch.x === blueX));
  for (const handling of [1, 2, 3]) assert.equal(selected(true, handling)[0].x, blueX);

  // Raw-channel and BT.2020 modes are not interchangeable near a tie.
  values.set([0x3c00, 0, 0, 0x3c00]); // red 1.0
  values.set([0, 0, 0x3bff, 0x3c00], otherPatches * 4); // blue 0.99951171875
  assert.equal(selected(true, 1)[0].x, 0);
  assert.equal(selected(true, 2)[0].x, blueX);
  assert.equal(selected(true, 3)[0].x, blueX);
});

test('SDR editing measurements use the accepted rendition and reject a replaced Grain preparation', async () => {
  for (const identity of ['authored-sdr', 'generated-sdr']) {
    const renderer = peakRenderer(), sourceCalls = [], drawCalls = [];
    renderer.device = {};
    renderer.lastPresentedFrame = { sessionId: 'one', lane: 'sdr', geometrySignature: '{}',
      applicationGeneration: 3, sourceIdentity: identity };
    renderer.denoiseSourceSelector = { selected: 'resolved', controls: {}, cache: { grain: { token: 'first' } } };
    renderer.loadProxy = async (...args) => {
      sourceCalls.push(args[5]);
      return { workingSpace: 'srgb' };
    };
    renderer.highlightAnchorRequest = (_lane, _adjustments, proxy) => ({ key: proxy.sourceIdentity || identity });
    renderer.ensurePeakReductionPipeline = async () => ({});
    renderer.renderTo = async (canvas, ...args) => {
      drawCalls.push(args.at(-1).identity);
      renderer.scopeSources.set(canvas, { filmTexture: {} });
      return { width: 10 };
    };
    const reduction = Promise.withResolvers(), reducing = Promise.withResolvers();
    renderer.runPeakReduction = () => { reducing.resolve(); return reduction.promise; };
    const pending = renderer.measureEditingPeak({}, 'one', 'sdr',
      { sdr: { highlight_section_enabled: true, highlight_compression_peak_measurement: 'robust' } },
      () => {}, [], 1, 100, { width: 10, height: 10 }, { highlightAnchorOnly: true, applicationGeneration: 3 });
    await reducing.promise;
    assert.deepEqual(sourceCalls, [identity]);
    assert.deepEqual(drawCalls, [identity]);
    renderer.denoiseSourceSelector.cache.grain.token = 'replacement';
    reduction.resolve(4);
    assert.equal(await pending, null);
  }
});
