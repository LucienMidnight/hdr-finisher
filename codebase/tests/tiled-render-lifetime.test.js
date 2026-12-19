const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const { frontendSource } = require("./frontend-source.js");

const source = frontendSource("webgpu-preview.js");
// The renderer's halo math is the declared processing-scale contract, which the
// page loads as its own script. The harness mirrors that script set.
const graphScaleSource = frontendSource("graph-scale.js");
const shaderSource = frontendSource("webgpu-shaders.js");

function loadPreview() {
  const context = vm.createContext({
    window: { HDRTileScheduler: { DEFAULT_TILE_SIZE: 512 } },
    // The renderer inspects the surface before it requests a source, because
    // a retained frame's format decides whether a region fetch is safe.
    navigator: { gpu: { getPreferredCanvasFormat: () => "bgra8unorm" } },
    OffscreenCanvas: class {
      constructor(width, height) { Object.assign(this, { width, height }); }
      getContext() { return { configure() {} }; }
    },
    performance: { now: () => Date.now() },
    console,
    fetch: async () => { throw new Error("unexpected fetch"); },
    GPUTextureUsage: {
      COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16,
    },
    GPUBufferUsage: {
      MAP_READ: 1, MAP_WRITE: 2, COPY_SRC: 4, COPY_DST: 8, UNIFORM: 64, STORAGE: 128, QUERY_RESOLVE: 512,
    },
  });
  vm.runInContext(graphScaleSource, context);
  vm.runInContext(shaderSource, context);
  vm.runInContext(source, context);
  return context.window.HDRWebGPUPreview;
}

test("direct renderTiledTo calls retain resources until their async lifetime ends", async () => {
  const Preview = loadPreview();
  const preview = new Preview(null);
  preview.available = true;
  preview.device = {};
  let rejectProxy;
  preview.loadProxy = () => new Promise((_resolve, reject) => { rejectProxy = reject; });
  const canvas = { getContext: () => ({ configure() {} }) };
  const adjustments = { shared: { geometry: {} } };

  const render = preview.renderTiledTo(canvas, "session", "hdr", adjustments, null);
  assert.equal(preview.activeRenderCount, 1);
  let destroyed = false;
  preview.destroyAfterActiveRenders(() => { destroyed = true; });
  assert.equal(destroyed, false);

  rejectProxy(new Error("synthetic proxy failure"));
  await assert.rejects(render, /synthetic proxy failure/);

  assert.equal(preview.activeRenderCount, 0);
  assert.equal(destroyed, true);
  assert.equal(preview.deferredDestroy.length, 0);
});

for (const lane of ["hdr", "sdr"]) {
  test(`a peak measurement after display invalidation cannot clear the mounted ${lane} picture`, async () => {
    let visible = "photo";
    const context = { configure() { visible = "cleared"; } };
    const canvas = { width: 1492, height: 996, getContext: () => context };
    const preview = new (loadPreview())(canvas);
    preview.available = true;
    preview.device = {};
    const adjustments = { shared: { geometry: {} }, hdr: {}, sdr: { linked_to_hdr: true } };
    for (const measureOnly of [true, false]) {
      preview.invalidateSurfaces();
      preview.loadProxy = async () => {
        assert.equal(visible, "photo", "the existing picture must survive while the source loads");
        return null;
      };
      const result = await preview.renderTiledTo(canvas, "session", lane, adjustments,
        null, 7968, [], 0, null, 203, { width: 7968, height: 5320 }, { measureOnly });
      assert.equal(result.rendered, false);
      assert.equal(visible, "photo", "refusing an unfinished frame leaves the photo untouched");
    }
  });
}

test("pressure eviction retains referenced mask and detail textures until renders and scopes drain", () => {
  const preview = new (loadPreview())(null);
  const destroyed = [];
  for (const [kind, cache] of [["mask-tile", preview.maskTiles], ["detail-band-tile", preview.detailBandTiles]]) {
    cache.set(kind, { texture: { destroy: () => destroyed.push(kind) } });
  }
  preview.activeRenderCount = 2;
  preview.activeScopeCount = 1;
  preview.evictGpuCacheEntry("mask-tile", "mask-tile");
  preview.evictGpuCacheEntry("detail-band-tile", "detail-band-tile");
  assert.equal(preview.maskTiles.size, 0);
  assert.equal(preview.detailBandTiles.size, 0);
  assert.deepEqual(destroyed, []);
  preview.finishActiveRender();
  preview.finishActiveRender();
  assert.deepEqual(destroyed, []);
  preview.activeScopeCount = 0;
  preview.flushDeferredDestroy();
  assert.deepEqual(destroyed, ["mask-tile", "detail-band-tile"]);
  preview.flushDeferredDestroy();
  assert.equal(destroyed.length, 2);
  preview.maskTiles.set("idle", { texture: { destroy: () => destroyed.push("idle") } });
  preview.evictGpuCacheEntry("mask-tile", "idle");
  assert.equal(destroyed.at(-1), "idle");
});

test("cache replacement and local trimming retain textures used by an active render", () => {
  const preview = new (loadPreview())(null);
  let destroyed = 0;
  const entry = () => ({byteSize: 100, texture: {destroy: () => destroyed++}});
  preview.activeRenderCount = 1;
  preview.releaseGpuCacheValue("mask-tile", entry());
  preview.releaseGpuCacheValue("detail-band-tile", entry());
  preview.cacheBudgetBytes = () => 0;
  preview.maskTiles.set("mask", entry());
  preview.detailBandTiles.set("detail", entry());
  assert.equal(preview.trimMaskTiles(), 0);
  assert.equal(preview.trimDetailBandTiles(), 0);
  assert.equal(destroyed, 0);
  preview.finishActiveRender();
  assert.equal(destroyed, 4);
});

test("below-native Clean Grain requests a bounded original when a Local mask reads source colour", async () => {
  for (const type of ["hue_range", "luminance_range"]) {
    const preview = new (loadPreview())(null);
    preview.available = true;
    preview.sessionId = "photo";
    preview.device = {};
    const edge = 5896;
    const region = { x: 512, y: 512, width: 1536, height: 1024 };
    preview.roiRegionFor = () => region;
    preview.prefetchZoomMasks = () => {};
    const requested = [];
    preview.loadProxy = (...args) => { requested.push(args.at(-1)); return null; };
    const canvas = { getContext: () => ({}) };
    const adjustments = { shared: { geometry: {} }, hdr: {} };
    const local = { id: "local", enabled: true, opacity: 1, hdr_grade: { exposure: 1 },
      mask: { operator: "leaf", leaf: { type } } };
    await preview.renderToFrame(canvas, "photo", "hdr", adjustments, null, edge, [local], 0, null, 203,
      { width: 7968, height: 5320 }, {
        viewport: region, frameSize: { width: edge, height: 3936 },
        displayViewport: true, reducedCleanGrainZoom: true, boundedPresentation: true,
      });
    assert.equal(requested.length, 1, type);
    assert.equal(requested[0].region, region);
    assert.equal(requested[0].requireRegion, true);
    assert.equal(requested[0].displayWindow, true);
  }
});

test("the same tiled buffer size after device rebuild uses only the replacement device", async () => {
  const ownedBy = owner => ({
    createBuffer: ({ size }) => ({ size, owner, destroyed: false, destroy() { this.destroyed = true; } }),
    createBindGroup: ({ buffer }) => assert.equal(buffer.owner, owner),
    queue: { writeBuffer: buffer => assert.equal(buffer.owner, owner) },
  });
  const preview = new (loadPreview())(null);
  const a = ownedBy('A'), b = ownedBy('B');
  preview.device = a;
  preview.initialize = () => { preview.device = b; return true; };
  const draw = () => {
    const buffer = preview.ensureTileCompositeParams({ size: 1024 });
    preview.device.queue.writeBuffer(buffer);
    preview.device.createBindGroup({ buffer });
    return buffer;
  };
  const old = draw();
  preview.activeRenderCount = 1;
  assert.equal(await preview.rebuild(), true);
  assert.notEqual(draw(), old);
  assert.equal(old.destroyed, false, 'in-flight old work keeps its resource until it unwinds');
  preview.finishActiveRender();
  assert.equal(old.destroyed, true);
});
