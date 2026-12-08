const assert = require('node:assert/strict');
const vm = require('node:vm');
const { test } = require('node:test');
const { frontendSource, declarations } = require('./frontend-source.js');
const source = frontendSource('webgpu-preview.js');
const begin = source.indexOf('      let encodeError = null;', source.indexOf('async encodeTiledGeneration'));
const end = source.indexOf('      if (seedInput && isCurrent()', begin);

function encoding({ cancelled = false, throws = false, patchCoversViewport = null, microBand = false,
  swap = false, keepMountedRegion = false, sharedPeak = false, beforeDeliverySubmit, deliveryTiles = 0, sharedDevice, tileFault } = {}) {
  let scopes = 0, released = 0, freed = 0, submissions = 0, current = true, releaseCopy;
  const dropped = [], display = [];
  const previousRegion = { processingEdge: 7968 };
  const canvas = { isConnected: swap, width: 7968, height: 5320, hdrFrameRegion: previousRegion };
  const target = swap ? { width: 3984, height: 2660, texture: { createView() {} } } : null;
  let fenceStarted;
  const waitingOnFence = new Promise(resolve => { fenceStarted = resolve; });
  const renderer = {
    // Denoised tiles whose fill never reached the queue are forgotten.
    dropDenoiseTiles: (keys) => dropped.push(...keys),
    device: sharedDevice || {
      pushErrorScope: () => scopes++, popErrorScope: async () => { scopes--; return null; },
      createCommandEncoder: () => {
        if (throws) throw Error('encode failure');
        return { finish: () => ({}), copyTextureToTexture: () => display.push('copy'),
          beginRenderPass: () => ({ setViewport() {}, setScissorRect() {}, setPipeline() {},
            setBindGroup() {}, draw() {}, end() {} }),
        };
      },
      queue: { submit: () => submissions++, writeBuffer() {} },
    },
    recordStage: () => {}, recordSubmission: () => {}, presentationTarget: target,
    scopeSources: new Map(), gradeCanvasSwaps: new Map(), configureSurface: () => display.push('configure'),
    noteGradeCanvasSwap() {}, bindGraphResources() {}, waitForSubmittedWork: () => new Promise(resolve => {
      releaseCopy = resolve;
      fenceStarted();
    }),
  };
  const peakTarget = swap || deliveryTiles ? null : { busy: true };
  const filmTiles = Array.from({ length: deliveryTiles }, (_, x) => {
    const rect = { x, y: 0, width: 1, height: 1 };
    return { rect, haloRect: rect };
  });
  const encodeDevice = renderer.device;
  const context = vm.createContext({ renderer, cancelled, peakTarget,
    sharedScopePeak: sharedPeak ? { target: peakTarget, first: true } : null,
    floatPeak:false, floatPeakRead:null, hslTileOwner:null, hslTileEngine:null, hslOverlay:null, hslOverlayAtlas:null,
    hslViewHit:null, hslViewPlan:null, admitHslView:false, hslCapacity:null, keepHsl:false, hslViewBuilt:false, hslView:null,
    tileParams:{ fault: tileFault }, slots:new Float32Array(0),
    lane: 'hdr', longEdge: 1600, options: { coversViewport: () => patchCoversViewport,
      gradeMemory: swap, keepMountedRegion, onFrameSubmitted: region => display.push(region?.frameWidth ?? 'whole'),
      beforeDeliverySubmit, delivery: deliveryTiles ? { texture: {} } : null },
    measureOnly: !swap, regionOnly: false, pictureRegion: patchCoversViewport === null ? null : {},
    croppedPicture: false, retainedFrame: true, surface: { format: 'rgba16float' }, context: { getCurrentTexture: () => ({}) },
    canvas, proxy: { width: 3984, height: 2660 },
    encodeDevice: renderer.device, sameDevice: () => renderer.device === encodeDevice,
    isCurrent: () => current && renderer.device === encodeDevice,
    presentation: { current: () => current, release: () => released++ }, presentationTarget: target,
    localBuffers: [{ buffer: { destroy: () => freed++ } }],
    denoiseParamBuffers: [{ destroy: () => freed++ }],
    cleanGrainTransientTextures: cancelled || throws ? [{ destroy: () => freed++ }] : [],
    microBandSources: new Map(microBand ? [[0, { texture: { destroy: () => freed++ } }]] : []),
    denoiseTilesUnsubmitted: ['unwritten'], denoiseTilesCreated: ['unwritten'], denoiseTilesUsed: [],
    denoiseTileKey: () => null, denoiseSource: null, denoiseControls: {}, noiseView: Boolean(deliveryTiles),
    mark: null, denoiseActive: false, highIso: null,
    params: new Float32Array(0), stride: 0, sourceView: {}, baseView: {}, pipelines: {},
    graph: { sourceTexture: {}, finishTexture: {} }, tileWrites: new Map(), hslFrameMap: null,
    planIndexOf: new Map(filmTiles.map((tile, index) => [tile, index])),
    detailResultView: {}, detailPyramid: false, clarityFrame: null,
    deliveryClarityPlans: new Map(), deliveryClarityMaps: new Map(),
    plan: { tiles: [] }, foregroundTiles: [],
    corePrefix: null, corePins: [], tileAllocator: null, nativePlan: null, useNativeCores: false, discardClarityFrame() {},
    filmSpatialPlan: null, filmSpatialInput: null, filmInputSubmitted: false, tiledGrainCache: null, tiledGrainCacheSubmitted: false, checkpointHit: false,
    filmTiles, upstreamTiles: [], processedUpstream: 0,
    allocationHalo: 0, hslViewRefusal: null,
    scaleContract: require('../frontend/graph-scale.js').HDRGraphScale,
  });
  const run = vm.runInContext(declarations('isObjectKey') + `\n(async function() { ${source.slice(begin, end)} return { rendered: true }; }).call(renderer)`, context);
  return { run, peakTarget, dropped, canvas, previousRegion, display, renderer,
    // If the encoder fails before reaching the fence, report that failure.
    readyToCopy: () => Promise.race([waitingOnFence, run.then(() => assert.fail('No swap fence'))]),
    finishCopy: () => releaseCopy(true), supersede: () => { current = false; },
    counts: () => ({ scopes, released, freed, submissions }) };
}

test('Cancellation closes validation scope, releases peak target and temporary buffers', async () => {
  const f = encoding({ cancelled: true });
  assert.equal((await f.run).rendered, false);
  assert.deepEqual(f.counts(), { scopes: 0, released: 1, freed: 3, submissions: 0 });
  assert.equal(f.peakTarget.busy, false);
  assert.deepEqual(f.dropped, ['unwritten']);
  const batched = encoding({ cancelled: true, sharedPeak: true });
  assert.equal((await batched.run).rendered, false);
  assert.equal(batched.peakTarget.busy, true, 'the batch still owns the shared grid');
  assert.equal(batched.counts().submissions, 0);
});

test('An encoder exception receives the same cleanup and still propagates', async () => {
  const f = encoding({ throws: true });
  await assert.rejects(f.run, /encode failure/);
  assert.deepEqual(f.counts(), { scopes: 0, released: 1, freed: 3, submissions: 0 });
  assert.equal(f.peakTarget.busy, false);
  assert.deepEqual(f.dropped, ['unwritten']);
});

test('Success balances the scope and keeps the peak reserved for readback', async () => {
  const f = encoding(); assert.equal((await f.run).rendered, true);
  assert.deepEqual(f.counts(), { scopes: 0, released: 1, freed: 2, submissions: 1 });
  assert.equal(f.peakTarget.busy, true);
  // The final submission wrote every tile, so none is forgotten.
  assert.deepEqual(f.dropped, []);
});

test('A native patch left behind by a pan does not submit a replacement picture', async () => {
  const f = encoding({ patchCoversViewport: false, microBand: true });
  assert.equal((await f.run).rendered, false);
  assert.equal(f.counts().submissions, 0);
  assert.equal(f.counts().scopes, 0);
  assert.equal(f.counts().freed, 3);
  assert.equal(f.peakTarget.busy, false);
});

test('A resized Grade swap keeps the old picture until offscreen work is ready', async () => {
  const f = encoding({ swap: true, patchCoversViewport: true });
  await f.readyToCopy();
  assert.equal(f.canvas.width, 7968);
  assert.equal(f.canvas.hdrFrameRegion, f.previousRegion);
  assert.deepEqual(f.display, []);
  f.finishCopy();
  assert.equal((await f.run).rendered, true);
  assert.equal(f.canvas.width, 3984);
  assert.deepEqual(f.display, ['configure', 'copy', 3984]);
});

test('A superseded resized swap leaves the visible canvas and region intact', async () => {
  const f = encoding({ swap: true, patchCoversViewport: true });
  await f.readyToCopy();
  f.supersede();
  f.finishCopy();
  assert.equal((await f.run).rendered, false);
  assert.equal(f.canvas.width, 7968);
  assert.equal(f.canvas.hdrFrameRegion, f.previousRegion);
  assert.deepEqual(f.display, []);
});

test('A replacement whole base behind a held sharp patch does not clear the mounted region', async () => {
  const f = encoding({ swap: true, keepMountedRegion: true });
  await f.readyToCopy();
  assert.equal(f.canvas.hdrFrameRegion, f.previousRegion);
  f.finishCopy();
  assert.equal((await f.run).rendered, true);
  assert.equal(f.canvas.width, 3984);
  assert.equal(f.canvas.hdrFrameRegion, f.previousRegion);
  assert.deepEqual(f.display, ['configure', 'copy', 'whole']);
});

const trimStart = source.indexOf('    scheduleTileCacheTrim()');
const trimEnd = source.indexOf('    /** Encode', trimStart);
const countStart = source.indexOf('    get resourceRenderCount()');
const countEnd = source.indexOf('    destroyAfterActiveRenders(', countStart);
test('Cache trim waits for submitted work and overlapping active renders', async () => {
  let drain, release, trimmed = 0;
  const Preview = vm.runInNewContext(`(class { ${source.slice(trimStart, trimEnd)} })`);
  const preview = new Preview();
  preview.device = { queue: { onSubmittedWorkDone: () => new Promise(resolve => { drain = resolve; }) } };
  preview.destroyAfterActiveRenders = callback => { release = callback; };
  preview.trimDetailBandTiles = preview.trimMaskTiles = preview.trimDenoiseTiles = () => trimmed++;
  preview.scheduleTileCacheTrim(); assert.equal(trimmed, 0); assert.equal(drain, undefined);
  release(); assert.equal(trimmed, 0); assert.equal(typeof drain, 'function');
  drain(); await preview.pendingCacheTrim; assert.equal(trimmed, 3);
});

test('A render starting during queue drain requires another lifetime wait and drain', async () => {
  let trimmed = 0;
  const releases = [], drains = [];
  const Preview = vm.runInNewContext(`(class { ${source.slice(countStart, countEnd)} ${source.slice(trimStart, trimEnd)} })`);
  const preview = new Preview();
  preview.activeRenderCount = 0;
  preview.device = { queue: { onSubmittedWorkDone: () => new Promise(resolve => drains.push(resolve)) } };
  preview.destroyAfterActiveRenders = callback => releases.push(callback);
  preview.trimDetailBandTiles = preview.trimMaskTiles = preview.trimDenoiseTiles = () => trimmed++;
  preview.scheduleTileCacheTrim(); releases[0]();
  preview.activeRenderCount = 1; drains[0](); await Promise.resolve();
  assert.equal(trimmed, 0); assert.equal(releases.length, 2); assert.equal(drains.length, 1);
  preview.activeRenderCount = 0; releases[1](); assert.equal(drains.length, 2);
  assert.equal(trimmed, 0); drains[1](); await preview.pendingCacheTrim; assert.equal(trimmed, 3);
});

test('Device replacement does not trim the replacement device caches', async () => {
  let drain, trimmed = 0;
  const Preview = vm.runInNewContext(`(class { ${source.slice(trimStart, trimEnd)} })`);
  const preview = new Preview();
  preview.device = { queue: { onSubmittedWorkDone: () => new Promise(resolve => { drain = resolve; }) } };
  preview.destroyAfterActiveRenders = callback => callback();
  preview.trimDetailBandTiles = preview.trimMaskTiles = preview.trimDenoiseTiles = () => trimmed++;
  preview.scheduleTileCacheTrim(); preview.device = {}; drain(); await preview.pendingCacheTrim;
  assert.equal(trimmed, 0);
});

test('Repeated trim requests share one device obligation and allow later trims', async () => {
  let trimmed = 0;
  const releases = [], drains = [];
  const Preview = vm.runInNewContext(`(class { ${source.slice(trimStart, trimEnd)} })`);
  const preview = new Preview();
  preview.device = { queue: { onSubmittedWorkDone: () => new Promise(resolve => drains.push(resolve)) } };
  preview.destroyAfterActiveRenders = callback => releases.push(callback);
  preview.trimDetailBandTiles = preview.trimMaskTiles = preview.trimDenoiseTiles = () => trimmed++;
  const first = preview.scheduleTileCacheTrim();
  for (let i = 0; i < 100; i++) assert.equal(preview.scheduleTileCacheTrim(), first);
  assert.equal(releases.length, 1);
  releases[0](); drains[0](); await first;
  assert.equal(trimmed, 3); assert.equal(preview.pendingCacheTrim, null);
  const next = preview.scheduleTileCacheTrim();
  assert.notEqual(next, first); assert.equal(releases.length, 2);
  releases[1](); drains[1](); await next;
  assert.equal(trimmed, 6);
});

test('Old trim completion cannot clear a replacement device obligation', async () => {
  const drains = [];
  const Preview = vm.runInNewContext(`(class { ${source.slice(trimStart, trimEnd)} })`);
  const preview = new Preview();
  const device = () => ({ queue: { onSubmittedWorkDone: () => new Promise(resolve => drains.push(resolve)) } });
  preview.device = device(); preview.destroyAfterActiveRenders = callback => callback();
  preview.trimDetailBandTiles = preview.trimMaskTiles = () => {};
  const old = preview.scheduleTileCacheTrim();
  preview.device = device(); const next = preview.scheduleTileCacheTrim();
  drains[0](); await old; assert.equal(preview.pendingCacheTrim, next);
  drains[1](); await next; assert.equal(preview.pendingCacheTrim, null);
});

test('The first and final partial creative batch cannot submit without a fresh delivery permit', async () => {
  for (const cancel of [false, true]) {
    const started = Promise.withResolvers(), allow = Promise.withResolvers();
    const checks = [];
    const f = encoding({ deliveryTiles: 1, beforeDeliverySubmit: fresh => {
      checks.push(fresh);
      started.resolve();
      return allow.promise;
    } });
    await Promise.race([started.promise, f.run.then(() => assert.fail('Render finished without waiting for permit'))]);
    assert.equal(f.counts().submissions, 0);
    if (cancel) f.supersede();
    allow.resolve();
    assert.equal((await f.run).rendered, !cancel);
    assert.equal(f.counts().submissions, cancel ? 0 : 2);
    assert.deepEqual(checks, cancel ? [true] : [true, false]);
  }
});

function validationDevice() {
  const stack = [];
  return {
    stack, pops: 0,
    createCommandEncoder: () => ({ finish: () => ({}), copyTextureToTexture() {} }),
    pushErrorScope: () => stack.push({ fault: null }),
    async popErrorScope() {
      assert.ok(stack.length, 'Cannot pop an empty validation stack');
      this.pops++;
      return stack.pop().fault;
    },
    queue: {
      writeBuffer({ fault }) {
        if (fault) stack.at(-1).fault = { message: fault };
      },
      submit() {},
    },
  };
}

test('An overlapping tile render cannot pop another render’s validation error', async () => {
  const device = validationDevice(), a = Promise.withResolvers(), b = Promise.withResolvers();
  const first = encoding({ sharedDevice: device, beforeDeliverySubmit: () => a.promise });
  const second = encoding({ sharedDevice: device, beforeDeliverySubmit: () => b.promise, tileFault: 'bad B buffer' });
  assert.equal(device.stack.length, 0, 'Neither suspended encoder leaves a scope on the device');

  a.resolve();
  assert.equal((await first.run).rendered, true);
  b.resolve();
  const failed = await second.run;
  assert.equal(failed.rendered, false);
  assert.match(failed.refusals[0], /bad B buffer/);
  assert.equal(device.stack.length, 0);
});

test('An old tiled render cannot pop scopes from a replacement device', async () => {
  const old = validationDevice(), replacement = validationDevice(), permit = Promise.withResolvers();
  const f = encoding({ sharedDevice: old, beforeDeliverySubmit: () => permit.promise });
  f.renderer.device = replacement;
  permit.resolve();
  assert.equal((await f.run).rendered, false);
  assert.equal(old.stack.length, 0);
  assert.ok(old.pops > 0);
  assert.equal(replacement.pops, 0);
});
