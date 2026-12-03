// Phase 3 item 3: the processing-scale contract.
//
// Every spatial module in the preview graph is asked, at a scale that is not
// necessarily native, where its radius is and how far past its own rectangle it
// reads. `frontend/graph-scale.js` declares that contract and computes the tile
// halo from it; the renderer consumes it rather than carrying a second copy of
// the arithmetic. These tests pin the two things a seam would come from:
//
//  1. a radius whose authored unit is not converted (or is converted twice), and
//  2. a halo that is shorter than the radius it is supposed to cover.
//
// The shader expressions are re-derived independently here, not imported from
// the module, so a change to one side that the other does not follow fails.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const { frontendSource } = require("./frontend-source.js");

const { HDRGraphScale: Scale } = require("../frontend/graph-scale.js");
const { HDRViewportRequest: Request } = require("../frontend/viewport-request.js");

function loadRendererContext() {
  const context = vm.createContext({
    window: {},
    performance: { now: () => 1 },
    console,
  });
  vm.runInContext(frontendSource("graph-scale.js"), context);
  vm.runInContext(frontendSource("webgpu-shaders.js"), context);
  vm.runInContext(frontendSource("webgpu-preview.js"), context);
  return context;
}

const loadPreview = () => loadRendererContext().window.HDRWebGPUPreview;

const Preview = loadPreview();

const NATIVE = { width: 4096, height: 2304 };
const DISPLAY = { width: 1024, height: 576 };

// A parameter set with the film stage, Detail and the spatial pair switched on,
// filled with the defaults `buildParams` would produce for a 35 mm gate.
function activeParams(overrides = {}) {
  const params = new Float32Array(166);
  params[78] = 1;   // film stage enabled
  params[79] = 1;   // film look strength
  params[85] = 1;   // halation enabled
  params[86] = 0.5;
  params[88] = 0.2; // halation radius (film plane, percent)
  params[92] = 1;   // lens filter
  params[93] = 0.5;
  params[95] = 0.5; // lens spatial size
  params[97] = 1;   // Detail enabled, for Softness/Microcontrast (NEXT-01 #2)
  params[98] = 0.4; // softness
  params[99] = 0.3; // microcontrast
  params[108] = 1;  // film resolution 100%
  params[140] = 36;
  params[141] = 24;
  params[142] = 0;
  params[148] = 1;  // Detail enabled
  params[149] = 0.6;
  params[150] = 0.5;
  params[151] = 0.75;
  params[152] = 0.4;
  params[153] = 0.8;
  params[155] = 1;
  for (const [index, value] of Object.entries(overrides)) params[Number(index)] = value;
  return params;
}

test("the declared contract names every module the sprint asks about", () => {
  const ids = Scale.MODULE_SCALE_CONTRACT.map((entry) => entry.id);
  for (const required of [
    "detail", "detail-local", "denoise", "grain", "lens-filter", "halation",
    "softness", "masks", "geometry",
  ]) {
    assert.ok(ids.includes(required), `missing scale contract for ${required}`);
  }
  assert.equal(new Set(ids).size, ids.length, "contract ids must be unique");
  assert.ok(Scale.CONTRACT_VERSION >= 1);
  for (const entry of Scale.MODULE_SCALE_CONTRACT) {
    for (const field of ["unit", "radius", "halo", "coarse", "cache", "cpuFallback"]) {
      assert.equal(typeof entry[field], "string", `${entry.id} is missing ${field}`);
      assert.ok(entry[field].length > 0, `${entry.id}.${field} must not be empty`);
    }
    assert.equal(Scale.moduleContract(entry.id), entry);
  }
  assert.equal(Scale.moduleContract("not-a-module"), null);
});

test("processing scale is the CPU reference's source_pixel_scale", () => {
  // min(1, processing_edge / source_long_edge), the convention `detail.py`,
  // `sessions.py` and `render_cache.py` all use.
  assert.equal(Scale.processingScaleFor(NATIVE, DISPLAY), 0.25);
  assert.equal(Scale.processingScaleFor(NATIVE, { width: 2048, height: 1152 }), 0.5);
  assert.equal(Scale.processingScaleFor(NATIVE, NATIVE), 1);
  // CSS magnification never buys more pixels than the source has.
  assert.equal(Scale.processingScaleFor(DISPLAY, NATIVE), 1);
  // A region proxy's texture carries a fraction of the frame, but its width and
  // height stay the frame's, so the scale is unchanged.
  assert.equal(Scale.processingScaleFor(NATIVE, { width: 4096, height: 2304, region: { x: 0, y: 0 } }), 0.25 * 4);
  // Missing source dimensions fall back to the frame, as the renderer's own
  // derivation did before it was moved here.
  assert.equal(Scale.processingScaleFor(null, DISPLAY), 1);
  // Native crop preserves the authored radius; only source downsampling
  // changes pixel pitch. A source-region upload retains the same metadata.
  const croppedSource = { width: 7362, height: 4920 };
  assert.equal(Scale.processingScaleFor(croppedSource, { width: 4608, height: 4608, longEdge: 7362 }), 1);
  assert.equal(Scale.processingScaleFor(croppedSource,
    { width: 1002, height: 1002, longEdge: 1600, region: { x: 400, y: 400 } }), 1600 / 7362);
  // The renderer's static surface is the same function, not a copy.
  assert.equal(Preview.processingScaleFor(NATIVE, DISPLAY), Scale.processingScaleFor(NATIVE, DISPLAY));
});

test("a radius authored in source pixels converts by the processing scale", () => {
  const native = Scale.detailRadii(NATIVE.width, NATIVE.height, activeParams({ 153: 3 }), [], "hdr");
  const display = Scale.detailRadii(DISPLAY.width, DISPLAY.height, activeParams({ 153: 3, 155: 0.25 }), [], "hdr");
  // Sharpen: 3 source pixels is 3 processing pixels at native, 0.75 at 0.25.
  assert.equal(native.global[3], 3);
  assert.equal(display.global[3], 0.75);
  // Texture and clarity are frame-relative, so they follow the frame, not the
  // scale: the display frame is a quarter of the size and its radii are too.
  assert.equal(native.global[0] / display.global[0], 4);
  assert.equal(native.global[2] / display.global[2], 4);
  // The local Detail radius converts through the same scale.
  const local = { id: "l1", enabled: true, opacity: 1, hdr_grade: { detail: { sharpen_radius_px: 3 } } };
  const localNative = Scale.detailRadii(NATIVE.width, NATIVE.height, activeParams(), [local], "hdr");
  const localDisplay = Scale.detailRadii(DISPLAY.width, DISPLAY.height, activeParams({ 155: 0.25 }), [local], "hdr");
  assert.equal(localNative.locals[0][3], 3);
  assert.equal(localDisplay.locals[0][3], 0.75);
});

test("the Detail halo covers the shader's reach at maximum radii", () => {
  const width = 7680;
  const height = 4320;
  const params = activeParams({ 151: 3, 153: 3, 155: 1 });
  const local = {
    id: "l1",
    enabled: true,
    opacity: 1,
    hdr_grade: { detail: { clarity_amount: 40, clarity_radius_percent: 3, sharpen_radius_px: 3 } },
  };

  // The shader's own expressions, re-derived: `detailRadii()` and
  // `localDetailRadii()` from webgpu-preview.js.
  const diagonal = Math.hypot(width, height);
  const shaderRadii = [
    Math.max(0.35, diagonal * 0.0003),
    Math.max(0.70, diagonal * 0.0012),
    Math.max(0.30, 3 * 1),
  ];
  // Enumerate bilinear positions across both cell phases. Each fetched
  // level texel can read four sigma further and pools a whole source cell.
  const support = (sigma, step) => {
    const r = Math.floor(Math.max(3, Math.round(Math.sqrt(4 * sigma * sigma + 1))) / 2);
    const dense = Math.sqrt(Math.max(.01, r * (r + 1) - (step * step - 1) / 12 - step * step / 6)) / step;
    const taps = Math.ceil(4 * dense);
    return Math.max(...Array.from({ length: step }, (_, p) => {
      const first = Math.floor((p + .5) / step - .5);
      return Math.max(p - (first - taps) * step, (first + 2 + taps) * step - 1 - p);
    }));
  };
  const gate = Math.round(2 * shaderRadii[1]);
  const bandReach = Math.max(support(shaderRadii[0], 2), support(shaderRadii[1], 4)) + gate;
  // A local's Clarity map is built inside the tile: the B-spline spans two
  // coarse texels either side, each blurred texel reads `taps` texels either
  // side, and each texel averages a whole block.
  const map = Scale.clarityMapPlan(Math.max(0.50, diagonal * 3 / 100));
  const shaderReach = Math.ceil(Math.max(bandReach, (map.taps + 2.5) * map.scale) + 2);

  const halo = Scale.detailReach(width, height, params, [local], "hdr");
  const ownGlobalReach = bandReach;
  const globalOff = Float32Array.from(params);
  globalOff[148] = 0;
  assert.equal(Scale.detailReach(width, height, globalOff, [local], "hdr"), shaderReach);
  assert.equal(halo, ownGlobalReach + shaderReach);
  assert.equal(Scale.detailReach(width, height, globalOff, [local, local], "hdr"), 2 * shaderReach);
  assert.equal(halo, Preview.detailTileHalo(width, height, params, [local], "hdr"));
  // Global Clarity reads a frame-level map, so however wide its radius it adds
  // nothing to the halo: only texture and sharpen remain.
  assert.equal(Scale.detailReach(width, height, params, [], "hdr"), bandReach);
  assert.equal(
    Scale.detailReach(width, height, activeParams({ 151: 0.2, 153: 3, 155: 1 }), [], "hdr"),
    Scale.detailReach(width, height, params, [], "hdr"),
  );
  // A local whose Clarity is off builds no map and needs no map reach.
  const clarityOff = { ...local, hdr_grade: { detail: { ...local.hdr_grade.detail, clarity_amount: 0 } } };
  assert.equal(Scale.detailReach(width, height, params, [clarityOff], "hdr"), ownGlobalReach);
  const localTexture = { ...clarityOff, hdr_grade: { detail: { texture_amount: -30, sharpen_radius_px: 3 } } };
  assert.equal(Scale.detailReach(width, height, globalOff, [localTexture], "hdr"), ownGlobalReach);
  assert.equal(Scale.detailReach(width, height, params, [localTexture], "hdr"), 2 * ownGlobalReach);
  // The halo grows with the radius it covers rather than being a constant.
  const smallLocal = {
    id: "l1",
    enabled: true,
    opacity: 1,
    hdr_grade: { detail: { clarity_amount: 40, clarity_radius_percent: 0.2, sharpen_radius_px: 0.3 } },
  };
  const smaller = Scale.detailReach(
    width, height, activeParams({ 151: 0.2, 153: 0.3, 155: 0.25 }), [smallLocal], "hdr",
  );
  assert.ok(halo > smaller);
});

test("a small frame reserves all three Sharpen box passes at radius jumps", () => {
  // On a small frame Texture's reach cannot hide an undersized Sharpen halo.
  for (const [sigma, reach] of [[0.3, 0], [0.349, 0], [0.35, 3], [0.8, 3], [1.7, 6], [3, 9]]) {
    assert.equal(Scale.sharpenBlurReach(sigma), reach);
    const params = activeParams({ 149: 0, 153: sigma, 155: 1 });
    assert.equal(Scale.detailReach(64, 40, params, [], "hdr"), Math.max(1, reach));
    const local = { hdr_grade: { detail: { sharpen_radius_px: sigma, sharpen_amount: 30 } } };
    assert.equal(Scale.detailReach(64, 40, activeParams({ 148: 0 }), [local], "hdr"), Math.max(1, reach));
  }
});

test("the Clarity map spends exactly the requested blur, on a level a few texels wide", () => {
  for (const sigma of [0.5, 2, 5.99, 6, 14.4, 54.1, 107.9, 216.3, 400]) {
    const plan = Scale.clarityMapPlan(sigma);
    assert.equal(plan.scale, 2 ** plan.level);
    if (plan.level === 0) {
      // Too narrow to shrink: the dense blur is the whole blur.
      assert.ok(sigma < 2 * Scale.CLARITY_MAP_MIN_TEXELS);
      assert.equal(plan.denseSigma, sigma);
      assert.equal(plan.reach, plan.taps);
    } else {
      // The blur is between the minimum and twice it at the chosen level ...
      const texels = sigma / plan.scale;
      assert.ok(plan.scale <= 32 && texels >= Scale.CLARITY_MAP_MIN_TEXELS, `${sigma}: ${texels}`);
      if (plan.scale < 32) assert.ok(texels < 2 * Scale.CLARITY_MAP_MIN_TEXELS);
      if (sigma >= 192) assert.equal(plan.scale, 32);
      // ... and the box average and the B-spline's own spread plus the dense
      // blur's add up to it exactly, in variance.
      const inherent = (1 - 4 ** -plan.level) / 12 + 1 / 3;
      assert.ok(Math.abs(plan.denseSigma ** 2 + inherent - texels ** 2) < 1e-9);
      assert.equal(plan.reach, Math.ceil((plan.taps + 2.5) * plan.scale));
    }
    assert.equal(plan.taps, Math.ceil(Scale.CLARITY_MAP_TAP_REACH * plan.denseSigma));
  }
  // The level follows the radius; the map shrinks as the blur widens, so its
  // cost does not.
  assert.equal(Scale.clarityMapPlan(54.1).scale, 16);
  assert.equal(Scale.clarityMapPlan(216.3).scale, 32);
  // Sigma is a fraction of the frame diagonal, clamped to the slider's range.
  assert.equal(Scale.claritySigma(6000, 4000, 3), Math.hypot(6000, 4000) * 0.03);
  assert.equal(Scale.claritySigma(6000, 4000, 9), Math.hypot(6000, 4000) * 0.03);
  assert.equal(Scale.claritySigma(10, 10, 0.2), 0.5);
});

test("the Clarity frame map's reach is declared only while global Clarity runs", () => {
  const on = activeParams({ 150: 0.3, 151: 3 });
  const off = activeParams({ 150: 0, 151: 3 });
  const plan = Scale.clarityMapPlan(Scale.claritySigma(6000, 4000, 3));
  assert.equal(Scale.clarityMapReach(6000, 4000, on), plan.reach);
  assert.equal(Scale.clarityMapReach(6000, 4000, off), 0);
});

test("the film-plane halation reach follows the processing scale", () => {
  const radius = 0.2;
  const native = Scale.spatialReachDetail(NATIVE.width, NATIVE.height, activeParams({ 92: 0, 88: radius }));
  const display = Scale.spatialReachDetail(DISPLAY.width, DISPLAY.height, activeParams({ 92: 0, 88: radius }));
  // The physical radius is the same, so its pixel reach is proportional to the
  // frame's pixels-per-mm: a quarter-size frame reaches a quarter as far. The
  // blur is counted in texels of each frame's own spatial grid.
  const nativeGrid = Scale.spatialGridScale(NATIVE.width, NATIVE.height);
  const displayGrid = Scale.spatialGridScale(DISPLAY.width, DISPLAY.height);
  const ratio = (native.blurTexels * nativeGrid) / (display.blurTexels * displayGrid);
  assert.ok(Math.abs(ratio - 4) < 0.01, `expected a 4x pixel reach ratio, got ${ratio}`);
  assert.ok(native.total > display.total);
  // A radius of zero switches the stage off in the parameter build, so the
  // halation contribution is zero.
  const off = Scale.spatialReachDetail(NATIVE.width, NATIVE.height, activeParams({ 85: 0, 92: 0 }));
  assert.equal(off.blurTexels, 0);
});

test("the spatial grid keeps the default halation glow at two texels or more", () => {
  // NEXT-01 #1: on a fixed quarter grid the 0.2% glow was half a texel on a
  // Fit preview, so the effect and its map went blocky and changed with zoom.
  assert.equal(Scale.spatialGridScale(905, 603), 1);
  assert.equal(Scale.spatialGridScale(3990, 2660), 2);
  assert.equal(Scale.spatialGridScale(7980, 5320), 4);
  for (const width of [600, 905, 1500, 2047, 2048, 3000, 4095, 4096, 7980, 12000]) {
    const height = Math.round(width * 2 / 3);
    const { blurTexels } = Scale.spatialReachDetail(width, height, activeParams({ 88: 0.2 }));
    assert.ok(blurTexels >= 1.9, `${width} px: the default glow is ${blurTexels} texels`);
  }
  // Every grid divides the four-pixel halo alignment, so a tile's grid lines
  // up with the frame's whichever scale the frame uses.
  for (const scale of [1, 2, 4]) assert.equal(Scale.SPATIAL_SCALE % scale, 0);
});

test("the spatial reach is anchored to the quarter-resolution grid and capped", () => {
  const maxed = activeParams({ 95: 100, 88: 100 });
  const detail = Scale.spatialReachDetail(NATIVE.width, NATIVE.height, maxed);
  // Each blur retains its cap of 64 quarter-resolution texels. Lens and
  // halation now run in sequence, so their reaches add instead of competing.
  assert.equal(detail.blurTexels, 128);
  const lensOnly = Scale.spatialReachDetail(NATIVE.width, NATIVE.height, activeParams({ 95: 100, 85: 0 }));
  const haloOnly = Scale.spatialReachDetail(NATIVE.width, NATIVE.height, activeParams({ 88: 100, 92: 0 }));
  assert.equal(lensOnly.blurTexels, 64);
  assert.equal(haloOnly.blurTexels, 64);
  assert.equal(Scale.spatialReach(NATIVE.width, NATIVE.height, maxed) % Scale.SPATIAL_SCALE, 0);
  // The full-resolution reads are capped too: halation's edge source at 16,
  // the structure blur at 24, the film-resolution blur at 32.
  const structure = Scale.spatialReachDetail(NATIVE.width, NATIVE.height, activeParams({ 92: 0, 85: 0, 95: 0 }));
  assert.equal(structure.blurTexels, 0);
  assert.ok(structure.direct >= Math.round(Math.hypot(NATIVE.width, NATIVE.height) * 0.06 / 100));
  assert.equal(Scale.spatialReach(NATIVE.width, NATIVE.height, activeParams()), Scale.spatialReachDetail(NATIVE.width, NATIVE.height, activeParams()).total);
  // The lens reach grows with Size until it reaches the unchanged cap.
  const small = Scale.spatialReachDetail(NATIVE.width, NATIVE.height, activeParams({ 95: 0.25 }));
  const larger = Scale.spatialReachDetail(NATIVE.width, NATIVE.height, activeParams({ 95: 2 }));
  assert.ok(small.blurTexels < larger.blurTexels && larger.blurTexels <= 128);
});

test("capped coarse Halation reserves a neighboring cell with or without Mist", () => {
  const halo = activeParams({ 85: 1, 88: 100, 92: 0, 97: 0, 108: 1 });
  const both = activeParams({ 85: 1, 88: 100, 95: 100, 97: 0, 108: 1 });
  const grid = Scale.spatialGridScale(NATIVE.width, NATIVE.height);
  assert.equal(grid, 4);
  assert.equal(Scale.spatialReach(NATIVE.width, NATIVE.height, halo), 256 + grid + 16);
  assert.equal(Scale.spatialReach(NATIVE.width, NATIVE.height, both), 512 + 2 * grid + 16);
});

test("the composed reach composes Detail and the film stage, and rounds to the grid", () => {
  const params = activeParams();
  const local = { id: "l1", enabled: true, opacity: 1, hdr_grade: { detail: { sharpen_amount: 40 } } };
  const both = Scale.composedReach(NATIVE.width, NATIVE.height, params, [local], "hdr");
  assert.equal(both.halo, Math.ceil((both.detailHalo + both.spatialHalo) / 4) * 4);
  assert.ok(both.detailHalo > 0 && both.spatialHalo > 0);
  assert.equal(both.halo, Preview.prototype.composedTileHalo.call(null, NATIVE.width, NATIVE.height, params, [local], "hdr").halo);

  // Detail alone keeps its own reach: there is no grid to align to.
  const detailOnly = Scale.composedReach(NATIVE.width, NATIVE.height, activeParams({ 85: 0, 92: 0, 97: 0, 108: 0.5, 79: 0 }), [], "hdr");
  assert.equal(detailOnly.spatialHalo, 0);
  assert.equal(detailOnly.halo, detailOnly.detailHalo);

  // Nothing active reserves nothing. Detail's switch drives both 148 and
  // 97 (its Softness/Microcontrast, which run in the film stage).
  const idle = Scale.composedReach(NATIVE.width, NATIVE.height, activeParams({ 78: 0, 79: 0, 148: 0, 97: 0 }), [], "hdr");
  // Softness/Microcontrast reserve a film-stage reach with Film Look off.
  const structureOnly = Scale.composedReach(NATIVE.width, NATIVE.height, activeParams({ 78: 0, 79: 0, 148: 0 }), [], "hdr");
  assert.ok(structureOnly.spatialHalo > 0);
  assert.deepEqual(idle, { halo: 0, detailHalo: 0, spatialHalo: 0 });
});

test("the denoise grid rounds a composed halo up, never down", () => {
  for (const levels of [1, 2, 3, 4]) {
    const step = 2 ** levels;
    for (const halo of [0, 1, 3, 16, 17, 31, 32, 33, 127]) {
      const aligned = Scale.alignReach(halo, step);
      assert.ok(aligned >= halo, `alignment shrank ${halo} at ${step}`);
      assert.equal(aligned % step, 0);
      assert.equal(Scale.alignReach(aligned, step), aligned, "alignment must be idempotent");
    }
  }
  assert.equal(Scale.alignReach(7, 1), 7);
  assert.equal(Scale.alignReach(0, 8), 0);
});

test("halo allocation buckets stay fixed within each 64 px interval", () => {
  for (const alignment of [1, 2, 4, 8, 16, 32, 64, 128]) {
    const first = Math.max(64, alignment);
    assert.equal(Scale.bucketTileHalo(0, alignment), 0);
    for (let halo = 513; halo <= 576; halo++) {
      const bucket = Scale.bucketTileHalo(halo, alignment);
      assert.equal(bucket, Math.ceil(halo / first) * first);
      assert.equal(bucket % Scale.SPATIAL_SCALE, 0);
      assert.equal(bucket % alignment, 0);
    }
  }
});

test("stage-local Film partitions only the pending tiles' post-Local extent", () => {
  const frame = { x: 0, y: 0, width: 5321, height: 7966 };
  const tileSize = 512;
  const tile = (x, y) => ({ key: `${x},${y}`, rect: Scale.intersectPassRect({ x, y, width: tileSize, height: tileSize }, frame) });
  for (const alignment of [1, 4, 8, 16, 32]) {
    const upstream = Scale.upstreamTileHalo(173, 39, alignment);
    assert.ok(upstream >= 212);
    assert.equal(upstream % 4, 0);
    assert.equal(upstream % alignment, 0);
    const spatial = 348;
    const composed = Scale.bucketTileHalo(212 + spatial, alignment);
    for (const pending of [[tile(0, 0), tile(512, 512)], [tile(2048, 3072)],
      [tile(5120, 7680), tile(4608, 7168)], [tile(0, 7680)], [tile(5120, 0)]]) {
      const viewport = pending.map(t => t.rect).reduce(Scale.unionPassRect);
      const fetchHalo = alignment <= Scale.SPATIAL_SCALE ? upstream + spatial : composed;
      const source = Scale.expandPassRect(viewport, fetchHalo, fetchHalo, frame);
      const plan = Scale.filmSpatialTilePlan(frame, pending, tileSize, spatial, upstream, alignment, composed);
      assert.deepEqual(plan.filmTiles.map(t => [t.key, t.rect]), pending.map(t => [t.key, t.rect]));
      let area = 0;
      for (const { rect, haloRect } of plan.upstreamTiles) {
        assert.equal(rect.x % 4, 0);
        assert.equal(rect.y % 4, 0);
        assert.equal(haloRect.x % alignment, 0);
        assert.equal(haloRect.y % alignment, 0);
        assert.ok(Request.covers(plan.region, rect));
        assert.ok(Request.covers(source, haloRect));
        assert.ok(haloRect.width <= plan.upstreamWork.width && haloRect.height <= plan.upstreamWork.height);
        area += rect.width * rect.height;
      }
      assert.equal(area, plan.region.width * plan.region.height);
      for (const { haloRect } of plan.filmTiles) {
        assert.ok(Request.covers(plan.region, haloRect));
        assert.equal(haloRect.x % Scale.spatialGridScale(frame.width, frame.height), 0);
        assert.equal(haloRect.y % Scale.spatialGridScale(frame.width, frame.height), 0);
        assert.ok(haloRect.width <= plan.graphWork.width && haloRect.height <= plan.graphWork.height);
      }
    }
  }
  assert.equal(Scale.filmSpatialTilePlan(frame, [], tileSize, 348, 212), null);
  assert.equal(Scale.filmSpatialTilePlan(frame, [tile(0, 0)], tileSize, 0, 212), null);
  const pointwise = Scale.filmSpatialTilePlan(frame, [tile(0, 0)], tileSize, 0, 212, 4, 0, true);
  assert.deepEqual(pointwise.filmTiles[0].haloRect, tile(0, 0).rect);
  assert.ok(pointwise.upstreamTiles[0].haloRect.width > pointwise.region.width);
});

test("stage-local Film gives Mist, Halation, Scatter, Structure and Scan the same input as the frame", () => {
  const { indices: P } = require("../frontend/gpu-param-layout.js").HDRGpuParamLayout;
  for (const frame of [{ x: 0, y: 0, width: 5321, height: 7966 }, { x: 0, y: 0, width: 2659, height: 3983 },
    { x: 0, y: 0, width: 1299, height: 1919 }]) {
    for (const overrides of [{ 88: 100, 95: 100, 108: 0, [P.SCAN_SHARPENING]: 1 },
      { 88: 100, 92: 0 }, { 85: 0, 95: 100 }, { 85: 0, 92: 0, 108: 0, [P.SCAN_SHARPENING]: 1 }]) {
      const params = activeParams(overrides);
      const halo = Scale.spatialReach(frame.width, frame.height, params);
      const support = Scale.filmPassSupport(frame.width, frame.height, params);
      for (const x of [0, 512, Math.floor(frame.width / 512) * 512]) {
        for (const y of [0, 512, Math.floor(frame.height / 512) * 512]) {
          const rect = Scale.intersectPassRect({ x, y, width: 512, height: 512 }, frame);
          const { haloRect } = Scale.filmSpatialTilePlan(frame, [{ rect }], 512, halo, 0).filmTiles[0];
          const bounds = { x: 0, y: 0, width: haloRect.width, height: haloRect.height };
          const { input } = Scale.filmTilePassRects(Scale.tilePassRect(rect, haloRect), bounds, support);
          assert.ok(Request.covers(bounds, input));
          assert.deepEqual({ ...input, x: input.x + haloRect.x, y: input.y + haloRect.y },
            Scale.filmTilePassRects(rect, frame, support).input);
        }
      }
    }
  }
});

test("cropped Film tiles preserve every visible pixel's support on medium and native zooms", () => {
  const picture = { x: 369, y: 619, width: 1571, height: 819 };
  const tileSize = 512, alignment = 16;
  for (const frame of [{ x: 0, y: 0, width: 2817, height: 1881 }, { x: 0, y: 0, width: 7968, height: 5320 }]) {
    const params = activeParams({ 88: 1, 95: 3, 108: 0.7, 155: frame.width / 7968 });
    const support = Scale.filmPassSupport(frame.width, frame.height, params);
    const halo = Scale.spatialReach(frame.width, frame.height, params);
    const pending = [0, 512, 1024, 1536].flatMap(x => [512, 1024].map(y =>
      ({ key: `${x},${y}`, rect: { x, y, width: tileSize, height: tileSize } })));
    const original = Scale.filmSpatialTilePlan(frame, pending, tileSize, halo, 0, alignment);
    const cropped = Scale.filmSpatialTilePlan(frame, pending, tileSize, halo, 0, alignment, 0, false, picture, support);
    assert.equal(cropped.filmTiles.reduce((sum, { rect }) => sum + rect.width * rect.height, 0), picture.width * picture.height);
    assert.ok(cropped.region.width * cropped.region.height < original.region.width * original.region.height);
    for (const tile of cropped.filmTiles) {
      const { haloRect } = tile;
      assert.equal(haloRect.x % alignment, 0);
      assert.equal(haloRect.y % alignment, 0);
      assert.ok(Request.covers(haloRect, Scale.filmTilePassRects(tile.rect, frame, support).input));
      assert.equal(Scale.gradeTileMembers(tile)[0].rect.width, tileSize);
    }
  }
});

test("a Film Finish checkpoint survives the blend and Vignette, but not replaced inputs", () => {
  const { indices: P } = require("../frontend/gpu-param-layout.js").HDRGpuParamLayout;
  const { window } = loadRendererContext();
  window.HDRFilmStocks = { version: 1 };
  const preview = new window.HDRWebGPUPreview();
  const params = new Float32Array(P.GRAIN_GAMMA_B + 1);
  for (const index of [P.FILM_LOOK_ENABLED, P.FILM_RESPONSE_ENABLED, P.FILM_LOOK_STRENGTH, P.FILM_FINISH_STRENGTH,
    P.FILM_STOCK_SLOT]) params[index] = 1;
  const key = () => preview.filmFinishKey("pre-Film grade", params);
  const original = key();
  assert.ok(original);
  params[P.FILM_LOOK_STRENGTH] = params[P.FILM_FINISH_STRENGTH] = 0.55;
  params[P.VIGNETTE_AMOUNT] = -0.5;
  assert.equal(key(), original);
  for (const index of [P.LENS_SCATTER, P.LENS_SIZE, P.HALATION_AMOUNT, P.GRAIN_SEED_HIGH]) {
    params[index] = 0.5;
    assert.notEqual(key(), original);
    params[index] = 0;
  }
  window.HDRFilmStocks.version++;
  assert.notEqual(key(), original);
  params[P.FILM_LOOK_STRENGTH] = 0;
  assert.equal(key(), null);
});

test("the local-detail switch is one rule for the chain, the metrics and the halo", () => {
  assert.equal(Scale.localDetailActive({ detail: { sharpen_amount: 1 } }), true);
  assert.equal(Scale.localDetailActive({ detail: { clarity_amount: -0.5 } }), true);
  assert.equal(Scale.localDetailActive({ detail: { texture_amount: 0.0000005 } }), false);
  assert.equal(Scale.localDetailActive({ detail: {} }), false);
  assert.equal(Scale.localDetailActive(undefined), false);
  // A local whose only active module is Detail still reserves a detail halo.
  const local = { id: "l1", enabled: true, opacity: 1, hdr_grade: { detail: { sharpen_amount: 40 } } };
  const composed = Scale.composedReach(
    NATIVE.width, NATIVE.height, activeParams({ 148: 0, 97: 0, 79: 0 }), [local], "hdr",
  );
  assert.ok(composed.detailHalo > 0);
  assert.equal(composed.spatialHalo, 0);
});

test("cache identities include the processing scale and upstream inputs", () => {
  const params = activeParams();
  const baseline = Preview.detailBandIdentity(params, "proxy:source-a:4096");
  // The scale slot is part of the identity: the same grade at another scale is
  // another band, because the radii it packs are different.
  const rescaled = activeParams({ 155: 0.25 });
  assert.notEqual(Preview.detailBandIdentity(rescaled, "proxy:source-a:4096"), baseline);
  // The upstream identity (which carries the proxy's long edge) is too.
  assert.notEqual(Preview.detailBandIdentity(params, "proxy:source-a:1024"), baseline);
  // Live amounts and the sharpen threshold consume bands, not create them.
  const dragging = activeParams({ 149: -0.9, 150: 0.9, 152: 1.5, 154: 0.4 });
  assert.equal(Preview.detailBandIdentity(dragging, "proxy:source-a:4096"), baseline);
  // Local bands are keyed by the preceding local's identity plus this local's
  // parameters, so an earlier local changing invalidates downstream bands.
  const localValues = activeParams();
  const localBefore = Preview.detailBandIdentity(localValues, "source|local-a:v1", "local");
  assert.notEqual(Preview.detailBandIdentity(localValues, "source|local-a:v2", "local"), localBefore);
});

test("the viewport request carries the declared processing scale", () => {
  const scale = Scale.processingScaleFor(NATIVE, DISPLAY);
  const request = Request.build({
    lane: "hdr",
    sessionId: "s1",
    geometrySignature: "{}",
    applicationGeneration: 1,
    editRevision: 0,
    output: DISPLAY,
    source: NATIVE,
    scale,
  });
  assert.equal(request.scale, 0.25);
  assert.ok(Object.isFrozen(request), "the request is immutable");
  assert.equal(Request.build({ output: DISPLAY, source: NATIVE }).scale, 1, "an omitted scale stays native");
});

test("global Clarity and packed Detail only key on their pixel inputs", () => {
  const context = loadRendererContext();
  const Preview = context.window.HDRWebGPUPreview;
  const packedKey = vm.runInContext("globalPackedDetailIdentity", context);
  const { HDRGpuParamLayout: { indices: P, count } } = require("../frontend/gpu-param-layout.js");
  const renderer = Object.create(Preview.prototype);
  const proxy = { sessionId: "photo", geometrySignature: "crop", sourceIdentity: "RAW",
    sourceEpoch: 12, width: 5320, height: 7968, pixelFormat: "rgba16float", workingSpace: "acescg" };
  const params = new Float32Array(count);
  params[P.CURVES_ENABLED] = 15;
  params[P.HSL_CHANNEL_COUNT] = 1;
  params[P.HSL_SHARED_SELECTION] = 1;
  const { CHANNEL_BASE: hsl, SELECTION_LANE_OFFSET: mapping } = require("../frontend/hsl-engine.js");
  params[hsl + 4] = 1;
  renderer.curveSampleCache = new Map([["hdr:packed", { signature: "authored", samples: Float32Array.of(0, 1) }]]);
  const options = { lane: "hdr", detailCurveSignatures: renderer.detailCurveSignatures("hdr", []) };
  const denoise = ["native", "prepared", { amount: .8 }];
  const key = (values = params, source = proxy, render = options, reconstruction = denoise) => {
    const clarity = renderer.tiledBaseGradeIdentity(source, values, render, reconstruction, values[P.HSL_SHARED_SELECTION] > .5);
    return [clarity, packedKey(values, clarity)];
  };
  const baseline = key();
  const changing = slots => {
    const edited = params.slice();
    slots.forEach(slot => { edited[slot] += 1; });
    return key(edited);
  };
  for (const slot of [
    P.EXPOSURE, P.CONTRAST, P.CONTRAST_PIVOT, P.WHITE_BALANCE_KELVIN, P.TINT, P.COLOR_ENABLED,
    P.SOURCE_LINEAR_SRGB, P.SOURCE_PIXEL_SCALE, P.HDR_LANE, P.BLACKS, P.WHITES, P.SHADOWS, P.MIDTONES, P.HIGHLIGHTS,
    P.SHADOWS_CENTER, P.SHADOWS_WIDTH, P.MIDTONES_CENTER, P.MIDTONES_WIDTH, P.HIGHLIGHTS_CENTER, P.HIGHLIGHTS_WIDTH,
    P.TONE_LIMITER, P.TONE_KNEE, P.TONE_GREY, P.TONE_PEAK, P.SATURATION, P.VIBRANCE,
    P.HIGHLIGHT_DESATURATION, P.HIGHLIGHT_DESATURATION_START, P.SHADOW_DESATURATION, P.SHADOW_DESATURATION_START,
    P.CURVES_ENABLED, P.HSL_CHANNEL_COUNT, ...[0,1,2,3,4,5,6,7,8,9,10,11,136].map(offset => hsl + offset),
    ...Object.entries(P).filter(([name]) => /^(TONE_EQUALIZER_|PRIMARIES_MATRIX_|BLACK_AND_WHITE_|COLOR_GRADING_)/.test(name)).map(([, index]) => index),
  ]) {
    const [clarity, bands] = changing([slot]);
    assert.notEqual(clarity, baseline[0], `Clarity input slot ${slot}`);
    assert.notEqual(bands, baseline[1], `packed Detail input slot ${slot}`);
  }
  for (const slot of [
    ...Object.entries(P).filter(([name]) => /^(FILM_|GRAIN_|HALATION_|LENS_|VIGNETTE_)/.test(name)).map(([, index]) => index),
    P.STRUCTURE_SOFTNESS, P.SCAN_SHARPENING, P.OUTPUT_EXPOSURE_GAIN, P.HIGHLIGHT_ANCHOR,
    P.CLARITY_AMOUNT, P.CLARITY_RADIUS, P.SHARPEN_THRESHOLD,
    P.HSL_COVERAGE_OFFSET_X, P.HSL_COVERAGE_OFFSET_Y, hsl + mapping,
  ]) assert.deepEqual(changing([slot]), baseline, `not a base/band input: slot ${slot}`);
  const sharpen = changing([P.SHARPEN_AMOUNT]);
  assert.equal(sharpen[0], baseline[0]);
  assert.notEqual(sharpen[1], baseline[1], "zero Sharpen tiles omit the native Sharpen channels");
  const texture = changing([P.TEXTURE_AMOUNT]);
  assert.equal(texture[0], baseline[0]);
  assert.notEqual(texture[1], baseline[1], "Sharpen-only bands must not supply Texture");
  const stronger = params.slice();
  stronger[P.TEXTURE_AMOUNT] = -.2;
  assert.deepEqual(key(stronger), texture, "nonzero Texture adjustments reuse the same bands");
  const radius = changing([P.SHARPEN_RADIUS]);
  assert.equal(radius[0], baseline[0]);
  assert.notEqual(radius[1], baseline[1]);
  const pointwise = params.slice();
  pointwise[P.HSL_SHARED_SELECTION] = 0;
  assert.notEqual(key(pointwise)[0], baseline[0]);
  assert.deepEqual(key(params, { ...proxy, coreOnly: true, region: { x: 512, y: 512 } }), baseline);
  const variants = [
    key(params, { ...proxy, geometrySignature: "straightened" }),
    key(params, { ...proxy, sourceEpoch: 13 }),
    key(params, { ...proxy, sourceIdentity: "repaired" }),
    key(params, { ...proxy, width: 4000 }),
    key(params, proxy, { ...options, lane: "sdr" }),
    key(params, proxy, options, null),
    key(params, proxy, options, ["region", "prepared", { amount: .8 }]),
    key(params, proxy, options, ["native", "prepared", { amount: .9 }]),
  ];
  renderer.curveSampleCache.set("hdr:packed", { signature: "authored", samples: Float32Array.of(.1, 1) });
  variants.push(key(params, proxy, { ...options, detailCurveSignatures: renderer.detailCurveSignatures("hdr", []) }));
  for (const [clarity, bands] of variants) {
    assert.notEqual(clarity, baseline[0]);
    assert.notEqual(bands, baseline[1]);
  }
});

test("a retained padded HSL coverage contains the complete smaller drag footprint", () => {
  const context = loadRendererContext();
  context.HDRViewportRequest = Request;
  const renderer = Object.create(context.window.HDRWebGPUPreview.prototype);
  const proxy = { sessionId: "photo", lane: "hdr", geometrySignature: "crop", sourceIdentity: "RAW",
    sourceEpoch: 12, regionTransport: true, width: 5320, height: 7968, pixelFormat: "rgba16float", workingSpace: "acescg" };
  const params = activeParams();
  const { HDRGpuParamLayout: { indices: P } } = require("../frontend/gpu-param-layout.js");
  params[P.HSL_SHARED_SELECTION] = 1;
  params[P.HSL_CHANNEL_COUNT] = 1;
  params[207] = 1; // Feather requests spatial samples.
  const visible = { x: 1200, y: 2400, width: 2776, height: 1160 };
  const work = { width: 960, height: 960 };
  const tiles = Request.build({ output: proxy }).tiles.map(rect => ({ rect, haloRect: rect }));
  const bounds = visibleOnly => renderer.tiledHslBounds(proxy, params,
    Request.foregroundTiles(tiles, Request.build({ output: proxy, visible, visibleOnly, minimumRoiFraction: .18 }).workRoi),
    work, 16, 128, true);
  const padded = bounds(false);
  const drag = bounds(true);
  assert.notDeepEqual(drag.rect, padded.rect);
  assert.ok(Request.covers(padded.rect, drag.rect), "the padded atlas already contains the drag's halos and Clarity reads");
  const edit = params.slice();
  edit[P.FILM_LOOK_STRENGTH] = .9;
  const key = renderer.tiledHslKey(proxy, params, {}, null);
  const warm = { coverage: { key, rect: padded.rect, channels: ["blue", "green"] } };
  assert.deepEqual(Array.from(renderer.retainedTiledHslLanes(warm, renderer.tiledHslKey(proxy, edit, {}, null),
    ["green", "blue"], drag.rect)), [1, 0]);
  assert.equal(renderer.retainedTiledHslLanes(warm, key, ["blue"], { ...padded.rect, width: padded.rect.width + 1 }), null);
  assert.equal(renderer.retainedTiledHslLanes(warm, key, ["new feather"], drag.rect), null);
  edit[P.EXPOSURE] = .3;
  assert.equal(renderer.retainedTiledHslLanes(warm, renderer.tiledHslKey(proxy, edit, {}, null), ["blue"], drag.rect), null);
});

test("a stationary drag reserves already warm Denoise padding without reconstructing new cores", () => {
  const context = loadRendererContext();
  context.HDRViewportRequest = Request;
  const renderer = Object.create(context.window.HDRWebGPUPreview.prototype);
  const bpp = 8, bytes = 512 ** 2 * bpp;
  const current = "source|0,0", padding = "source|512,0", other = "prior-source|0,0";
  renderer.nativeDenoiseBudget = () => bytes * 2;
  renderer.denoiseTiles = new Map([current, padding, other].map(key => [key, { ready: true, byteSize: bytes }]));
  renderer.presentedDenoiseTileKeys = new Set([current, padding, other]);
  const proxy = { coreOnly: true, width: 1536, height: 512 };
  const tiles = [{ haloRect: { x: 0, y: 0, width: 512, height: 512 } }];
  const plan = renderer.planTiledNativeInputs(proxy, tiles, [], null, "source", bpp, 0, 0, true);
  assert.deepEqual(Array.from(plan.cores.keys()), [current]);
  assert.deepEqual(Array.from(plan.padding), [padding]);
  assert.deepEqual(Array.from(plan.evict), [other]);
  assert.equal(plan.reserved, bytes * 2);
  assert.equal(renderer.denoiseTiles.size, 3, "planning neither allocates nor evicts");
});

test("native planning needs only live readers and lets an already funded core set stay warm", () => {
  const context = loadRendererContext();
  context.HDRViewportRequest = Request;
  const renderer = Object.create(context.window.HDRWebGPUPreview.prototype);
  const bpp = 16, bytes = 512 ** 2 * bpp;
  renderer.nativeDenoiseBudget = () => bytes - 1;
  renderer.nativeCoreViewBytes = bytes;
  renderer.denoiseTiles = new Map([["grain|512,0", { ready: true, byteSize: bytes }]]);
  const proxy = { width: 1536, height: 512, region: { x: 512, y: 0, width: 512, height: 512 } };
  const tile = x => ({ haloRect: { x, y: 0, width: 512, height: 512 } });
  const plan = (foreground, reused, clarity, prepared, outcome) =>
    renderer.planTiledNativeInputs(proxy, foreground, reused, clarity, "grain", bpp, 0, 0, true, prepared, outcome);
  assert.deepEqual(Array.from(plan([tile(512)], [tile(0)], null, false).cores.keys()), ["grain|512,0"]);
  const overBudget = {};
  assert.equal(plan([tile(512)], [], { chunks: [{ region: tile(1024).haloRect }] }, false, overBudget), null);
  assert.equal(overBudget.reason, "budget-or-cache-only");
  renderer.nativeDenoiseBudget = () => bytes * 2;
  const uncovered = {};
  assert.equal(plan([tile(1024)], [], null, false, uncovered), null, "GPU needs the real source support");
  assert.equal(uncovered.reason, "source-coverage");
  const pending = {};
  renderer.denoiseTiles.set("grain|512,0", { ready: false, byteSize: bytes });
  assert.equal(plan([tile(512)], [], null, true, pending), null, "in-flight cores refuse as pending");
  assert.equal(pending.reason, "pending");
  renderer.denoiseTiles.set("grain|512,0", { ready: true, byteSize: bytes });
  assert.ok(plan([tile(1024)], [], null, true), "CPU cores read from their preparation, not the GPU source");
});

test("the renderer's declared contract is the module's", () => {
  // The renderer runs in its own VM realm, so its arrays do not share the host
  // Array prototype. Compare contents, not realms.
  const idsOf = (contract) => Array.from(contract, (entry) => entry.id).join("|");
  assert.equal(idsOf(Preview.graphScaleContract()), idsOf(Scale.MODULE_SCALE_CONTRACT));
});

test("textureless Clean Grain frames key Global HSL on the reconstructed pixels", () => {
  const renderer = new Preview(null);
  const grain = { gpu: true, width: 7968, height: 5320, workingSpace: "acescg",
    sourceEpoch: 12, pixelFormat: "rgba16float" };
  renderer.denoiseSourceSelector = {
    controls: { method: "clean_grain" },
    cache: { grain, preparedFrame: JSON.stringify(["photo", "hdr", "{}", "RAW"]) },
  };
  renderer.adaptiveDenoiseFor = () => true;
  const frame = renderer.reducedCleanGrainFrame("photo", "hdr", 3984, "{}", "RAW", { width: 3984, height: 2660 });
  assert.equal(frame.texture, undefined, "the raw source mip was skipped");
  const reduced = { ...frame, texture: {} };
  const params = activeParams();
  const key = (source = frame, reconstruction = reduced, grade = params) =>
    renderer.tiledHslKey(source, grade, { fineGrainReduced: reconstruction }, null);
  assert.notEqual(key(), null);
  assert.equal(key({ ...frame }), key(), "new source descriptors do not invalidate the same reduction");
  assert.notEqual(key(frame, { ...reduced, texture: {} }), key(), "fresh reconstruction cannot hit old coverage");
  const edited = params.slice();
  edited[1] += 1;
  assert.notEqual(key(frame, reduced, edited), key(), "an upstream grade change invalidates coverage");
  for (const texture of [undefined, null, 42, "not a texture"]) {
    assert.equal(renderer.hslPrepareKey(texture, params, frame.width, frame.height), null);
    assert.equal(renderer.lensTextureToken(texture), null);
  }
});

test("Grade batches publish each 512 core at its original position, including short edges", () => {
  const bounds = { x: 0, y: 0, width: 1216, height: 1135 };
  const core = (x, y) => {
    const rect = Scale.intersectPassRect({ x, y, width: 512, height: 512 }, bounds);
    return { rect, haloRect: Scale.expandPassRect(rect, 60, 60, bounds), key: `${x}/${y}` };
  };
  const tiles = [core(512, 512), core(1024, 512), core(512, 1024), core(1024, 1024)];
  const planned = Scale.batchGradeTiles(tiles, { width: 632, height: 632 }, 700000, 1024);
  assert.equal(planned.tiles.length, 1);
  const [batch] = planned.tiles;
  assert.deepEqual(Scale.gradeTileMembers(batch).map(tile => tile.key).sort(), tiles.map(tile => tile.key).sort());
  // Simulate copying packed pixels using the renderer's frame-to-work offset.
  const sample = (x, y) => (x * 1021 + y * 509) >>> 0;
  const { haloRect: halo } = batch;
  const packed = Uint32Array.from({ length: halo.width * halo.height }, (_, i) =>
    sample(halo.x + i % halo.width, halo.y + Math.floor(i / halo.width)));
  for (const { rect } of Scale.gradeTileMembers(batch)) {
    const local = Scale.tilePassRect(rect, halo);
    for (let y = 0; y < rect.height; y++) {
      for (const x of [0, rect.width - 1]) {
        assert.equal(packed[(local.y + y) * halo.width + local.x + x], sample(rect.x + x, rect.y + y));
      }
    }
  }
});

test("Grade batches split across the shared allocation cap and never fill holes", () => {
  const tiles = Array.from({ length: 15 }, (_, i) => {
    const x = i % 5 * 512 + 512, y = Math.floor(i / 5) * 512 + 512;
    return { key: i, rect: { x, y, width: 512, height: 512 },
      haloRect: { x: x - 156, y: y - 156, width: 824, height: 824 } };
  });
  const work = { width: 824, height: 824 };
  const plan = Scale.batchGradeTiles(tiles, work, 1_600_000, 2000);
  assert.ok(plan.tiles.length > 1 && plan.tiles.length < tiles.length);
  assert.ok(plan.work.width * plan.work.height <= 1_600_000);
  assert.ok(plan.work.width <= 2000 && plan.work.height <= 2000);
  assert.equal(plan.tiles.flatMap(Scale.gradeTileMembers).length, 15);
  assert.ok(plan.tiles.reduce((sum, tile) => sum + tile.haloRect.width * tile.haloRect.height, 0)
    < tiles.length * 824 ** 2);
  assert.equal(Scale.batchGradeTiles(tiles, work, 3_000_000, 1024).tiles.length, 15);
  assert.equal(Scale.batchGradeTiles([tiles[0], tiles[1], tiles[5]], work, 4_000_000, 4096).tiles.length, 2);
  const base = work.width * work.height * 68 + Scale.detailPyramidBytes(work.width, work.height, true);
  const fits = (width, height) => width * height * 68 + Scale.detailPyramidBytes(width, height, true) - base <= 64 * 2 ** 20;
  const sized = Scale.batchGradeTiles(tiles, work, 2_000_000, 4096, fits);
  assert.ok(fits(sized.work.width, sized.work.height));
  assert.ok(sized.tiles.length < tiles.length);
  assert.equal(sized.tiles.flatMap(Scale.gradeTileMembers).length, 15);
});

test("Sharpen and Clarity without Texture do not reserve Texture's halo", () => {
  const { HDRGpuParamLayout: { indices: P } } = require("../frontend/gpu-param-layout.js");
  const width = 7968, height = 5320;
  const params = activeParams({ [P.TEXTURE_AMOUNT]: 0, [P.SHARPEN_RADIUS]: 3 });
  assert.equal(Scale.detailReach(width, height, params), 9);
  assert.deepEqual(Scale.detailPassSupport(width, height, params), { bandReach: 0, textureReach: 0, blur: 9, sharpen: true });
  assert.ok(Scale.detailReach(width, height, activeParams({ [P.SHARPEN_RADIUS]: 3 })) > 50);
  params[P.SHARPEN_AMOUNT] = 0;
  assert.equal(Scale.detailReach(width, height, params), 0);
});

test("tiled film only writes the support actually read by the next pass", () => {
  const bounds = { x: 0, y: 0, width: 100, height: 100 };
  const area = (x, y, width, height) => ({ x, y, width, height });
  const output = area(36, 20, 8, 6);
  const writes = Scale.filmTilePassRects(output, bounds, {
    grid: 4, structureRadius: 2, scanRadius: 3, scatterRadius: 4,
    halation: true, halationRadius: 2, halationEdge: 1, bloom: true, lobes: [1, 2],
  });
  assert.deepEqual(writes.output, output);
  assert.deepEqual(writes.scan, area(34, 18, 12, 10));
  assert.deepEqual(writes.finish, area(31, 15, 18, 16));
  assert.deepEqual(writes.halation, {
    output: area(7, 3, 6, 6), across: [area(7, 1, 6, 10)], extract: area(5, 1, 10, 10),
  });
  assert.deepEqual(writes.scatter, area(19, 3, 42, 42));
  assert.deepEqual(writes.lens, area(15, 0, 50, 49));
  assert.deepEqual(writes.mist, {
    output: area(3, 0, 14, 13), across: [area(3, 0, 14, 14), area(3, 0, 14, 15)],
    extract: area(1, 0, 18, 15),
  });
  assert.deepEqual(writes.input, area(4, 0, 72, 60));
});

test("Detail grows vertical bands for Texture, then the horizontal pass only down its read axis", () => {
  const area = (x, y, width, height) => ({ x, y, width, height });
  const bounds = area(0, 0, 100, 90);
  const composite = area(0, 16, 8, 10);
  const support = { bandReach: 4, textureReach: 11, blur: 9, sharpen: true };
  assert.deepEqual(Scale.detailTilePassRects(composite, bounds, support), {
    composite, vertical: area(0, 12, 12, 18), horizontal: area(0, 3, 12, 36), logLuma: area(0, 3, 21, 36), input: area(0, 1, 23, 40),
  });
  assert.deepEqual(Scale.detailTilePassRects(composite, bounds, support, area(0, 0, 32, 32)), {
    composite, vertical: area(0, 0, 32, 32), horizontal: area(0, 0, 32, 41), logLuma: area(0, 0, 41, 41), input: area(0, 0, 43, 43),
  });
});

test("Clarity reduction keeps the base block phase and clips only to stored pixels", () => {
  const area = (x, y, width, height) => ({ x, y, width, height });
  assert.deepEqual(Scale.clarityBasePassRect(area(2, 3, 4, 3), 8, area(9, 14, 54, 29)), area(7, 10, 32, 19));
  const tile = area(13, 7, 90, 123);
  const plan = { scale: 4, baseScale: 2, taps: 2, width: 23, height: 32, baseWidth: 46, baseHeight: 62 };
  assert.deepEqual(Scale.localClarityTilePassRects(area(39, 49, 12, 12), tile, plan), {
    vertical: area(8, 11, 7, 7), horizontal: area(8, 9, 7, 11), level: area(6, 9, 11, 11),
    base: area(12, 17, 22, 22), input: area(23, 33, 44, 44),
  });
});


test("Texture writes the exact sampled pyramid cells for an unaligned tile crop", () => {
  const region = { x: 101, y: 202, width: 63, height: 67 };
  const packed = { x: 15, y: 19, width: 19, height: 28 };
  const { half, quarter } = Scale.detailPyramidPassRects(region, packed, [3, 5]);
  assert.deepEqual(half.vertical, { x: 7, y: 9, width: 11, height: 15 });
  assert.deepEqual(quarter.vertical, { x: 3, y: 4, width: 7, height: 9 });
  assert.deepEqual(quarter.pool, { x: 0, y: 0, width: 15, height: 18 });
  assert.deepEqual(half.pool, { x: 0, y: 0, width: 30, height: 34 });
});
