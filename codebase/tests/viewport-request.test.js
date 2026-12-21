const assert = require("node:assert/strict");
const test = require("node:test");

const { HDRViewportRequest } = require("../frontend/viewport-request.js");

test("Fit produces a whole-output request with no padding to amplify", () => {
  const request = HDRViewportRequest.build({
    lane: "hdr",
    sessionId: "session",
    output: { width: 4000, height: 3000 },
    source: { width: 8000, height: 6000 },
    halo: 0,
  });

  assert.equal(request.fit, true);
  assert.deepEqual({ ...request.roi }, { x: 0, y: 0, width: 4000, height: 3000 });
  assert.deepEqual({ ...request.sourceRect }, { x: 0, y: 0, width: 8000, height: 6000 });
  assert.equal(request.telemetry.haloAmplification, 1);
  assert.equal(request.telemetry.outputPixels, 12_000_000);
  assert.ok(Object.isFrozen(request));
  assert.ok(Object.isFrozen(request.roi));
});

test("a magnified viewport is padded by the minimum ROI fraction and clamped", () => {
  const request = HDRViewportRequest.build({
    output: { width: 4000, height: 3000 },
    source: { width: 8000, height: 6000 },
    visible: { x: 1000, y: 800, width: 400, height: 300 },
    minimumRoiFraction: 0.25,
    halo: 0,
  });

  // 25% of 400/300 is 100/75 on each side.
  assert.deepEqual({ ...request.roi }, { x: 900, y: 725, width: 600, height: 450 });
  assert.equal(request.fit, false);
  assert.equal(request.telemetry.roiPixels, 600 * 450);
  assert.equal(request.telemetry.haloAmplification, 1);
});

test("a completed patch is presentable only while it covers the latest view", () => {
  const patch = HDRViewportRequest.build({
    output: { width: 5202, height: 3464 },
    visible: { x: 1000, y: 800, width: 1200, height: 1000 },
    minimumRoiFraction: .15,
  }).roi;
  const viewport = { x: 1000, y: 800, width: 1200, height: 1000 };
  assert.equal(HDRViewportRequest.covers(patch, viewport), true);
  assert.equal(HDRViewportRequest.covers(patch, { ...viewport, x: 1100 }), true);
  assert.equal(HDRViewportRequest.covers(patch, { ...viewport, x: 2500 }), false);
  assert.equal(HDRViewportRequest.covers(patch, { ...viewport, y: 2000 }), false);
  assert.equal(HDRViewportRequest.covers(patch, null), false);
});

test("stationary drags draw guarded visible tiles without changing the padded target", () => {
  const options = { output: { width: 5320, height: 7968 }, minimumRoiFraction: .18,
    visible: { x: 1200, y: 2400, width: 2776, height: 1160 }, tileSize: 512, halo: 96 };
  const settled = HDRViewportRequest.build(options);
  const drag = HDRViewportRequest.build({ ...options, visibleOnly: true });
  assert.deepEqual(drag.roi, settled.roi, "same texture size and origin");
  assert.deepEqual(drag.workRoi, { x: 1198, y: 2398, width: 2780, height: 1164 });
  const compact = HDRViewportRequest.build({ ...options,
    minimumRoiFraction: HDRViewportRequest.guardedFraction(options.visible) });
  assert.ok(HDRViewportRequest.covers(compact.roi, drag.workRoi));
  assert.equal(compact.halo, options.halo);
  assert.ok(compact.telemetry.roiPixels < settled.telemetry.roiPixels);
  const fullTiles = HDRViewportRequest.build({ output: options.output }).tiles;
  const workTiles = HDRViewportRequest.foregroundTiles(fullTiles, drag.workRoi);
  const paddedTiles = HDRViewportRequest.foregroundTiles(fullTiles, settled.workRoi);
  assert.ok(workTiles.length < paddedTiles.length);
  assert.ok(workTiles.every(tile => paddedTiles.includes(tile) && tile.x % 512 === 0 && tile.y % 512 === 0));
  assert.equal(drag.halo, settled.halo, "sampling support is not compositor padding");
  const moved = { ...options.visible, x: 1250 };
  assert.ok(!HDRViewportRequest.covers(drag.workRoi, moved));
  assert.ok(HDRViewportRequest.covers(settled.workRoi, moved));
  assert.deepEqual(HDRViewportRequest.build({ ...options, visible: moved }).workRoi,
    HDRViewportRequest.build({ ...options, visible: moved }).roi);
  assert.deepEqual(HDRViewportRequest.build({ ...options, visible: { ...options.visible, x: 0, y: 0 }, visibleOnly: true }).workRoi,
    { x: 0, y: 0, width: 2778, height: 1162 });
});

test("padding clamps to the output instead of leaving it", () => {
  const request = HDRViewportRequest.build({
    output: { width: 1000, height: 1000 },
    visible: { x: 0, y: 0, width: 100, height: 100 },
    minimumRoiFraction: 0.5,
  });
  assert.deepEqual({ ...request.roi }, { x: 0, y: 0, width: 200, height: 200 });
});

test("the halo expands the processed region and is reported as amplification", () => {
  const request = HDRViewportRequest.build({
    output: { width: 1000, height: 1000 },
    visible: { x: 400, y: 400, width: 200, height: 200 },
    minimumRoiFraction: 0,
    halo: 60,
  });
  assert.deepEqual({ ...request.roi }, { x: 400, y: 400, width: 200, height: 200 });
  assert.deepEqual({ ...request.haloRect }, { x: 340, y: 340, width: 320, height: 320 });
  assert.equal(request.telemetry.processedPixels, 320 * 320);
  assert.ok(Math.abs(request.telemetry.haloAmplification - (320 * 320) / (200 * 200)) < 1e-9);
});

test("tiles are anchored to the global grid and clipped to the region", () => {
  const request = HDRViewportRequest.build({
    output: { width: 2000, height: 2000 },
    visible: { x: 900, y: 900, width: 300, height: 300 },
    minimumRoiFraction: 0,
    halo: 0,
    tileSize: 512,
  });

  // The region spans the 1024 boundary in both axes, so it touches four global
  // tiles, each clipped to the region rather than to the whole tile.
  assert.equal(request.tiles.length, 4);
  assert.deepEqual({ ...request.tiles[0] }, { x: 900, y: 900, width: 124, height: 124 });
  assert.deepEqual({ ...request.tiles[1] }, { x: 1024, y: 900, width: 176, height: 124 });
  assert.deepEqual({ ...request.tiles[2] }, { x: 900, y: 1024, width: 124, height: 176 });
  assert.deepEqual({ ...request.tiles[3] }, { x: 1024, y: 1024, width: 176, height: 176 });
  assert.equal(request.telemetry.visibleTiles, 4);
  // Anchoring is to the global grid: the same region keys the same way at any
  // pan or zoom that leaves it alone.
  const again = HDRViewportRequest.build({
    output: { width: 2000, height: 2000 },
    visible: { x: 900, y: 900, width: 300, height: 300 },
    minimumRoiFraction: 0,
    halo: 0,
    tileSize: 512,
  });
  assert.deepEqual(again.tiles.map((tile) => ({ ...tile })), request.tiles.map((tile) => ({ ...tile })));
});

test("the source rect maps the padded ROI back to source pixels", () => {
  const request = HDRViewportRequest.build({
    output: { width: 4000, height: 3000 },
    source: { width: 8000, height: 6000 },
    visible: { x: 1000, y: 1000, width: 500, height: 500 },
    minimumRoiFraction: 0,
    halo: 0,
  });
  // 2x scale, plus the one-pixel guard the mapping adds to stay conservative.
  assert.deepEqual({ ...request.sourceRect }, { x: 2000, y: 2000, width: 1001, height: 1001 });
});

test("a degenerate visible region is rejected instead of silently rendered", () => {
  assert.throws(
    () => HDRViewportRequest.build({
      output: { width: 100, height: 100 },
      visible: { x: 50, y: 50, width: 0, height: 0 },
    }),
    /visible region with area/,
  );
});

test("compareWithLegacy finds the worst pointwise difference over the overlap", () => {
  const legacy = new Float32Array([
    1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3,
    4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6,
  ]);
  const roi = new Float32Array([1, 1, 1, 1, 2.5, 2, 2, 2]);
  const result = HDRViewportRequest.compareWithLegacy({
    roiPixels: roi,
    roiWidth: 2,
    roiRect: { x: 0, y: 0, width: 2, height: 1 },
    legacyPixels: legacy,
    legacyWidth: 3,
    legacyRect: { x: 0, y: 0, width: 3, height: 2 },
    channels: 4,
    tolerance: 0.4,
  });
  assert.equal(result.comparedPixels, 2);
  assert.equal(result.maxAbsDifference, 0.5);
  assert.equal(result.withinTolerance, false);
  assert.equal(HDRViewportRequest.compareWithLegacy({
    roiPixels: roi,
    roiWidth: 2,
    roiRect: { x: 0, y: 0, width: 2, height: 1 },
    legacyPixels: legacy,
    legacyWidth: 3,
    legacyRect: { x: 0, y: 0, width: 3, height: 2 },
    channels: 4,
    tolerance: 0.5,
  }).withinTolerance, true);
});

test("compareWithLegacy only compares the intersection of the two rects", () => {
  const legacy = new Float32Array(4 * 4 * 4).fill(1);
  const roi = new Float32Array(2 * 2 * 4).fill(1);
  const result = HDRViewportRequest.compareWithLegacy({
    roiPixels: roi,
    roiWidth: 2,
    roiRect: { x: 2, y: 2, width: 2, height: 2 },
    legacyPixels: legacy,
    legacyWidth: 4,
    legacyRect: { x: 0, y: 0, width: 4, height: 4 },
    channels: 4,
    tolerance: 0,
  });
  assert.equal(result.comparedPixels, 4);
  assert.equal(result.withinTolerance, true);
});

test("foreground tiles are the ones intersecting the viewport, in plan order", () => {
  const tiles = [
    { rect: { x: 0, y: 0, width: 512, height: 512 } },
    { rect: { x: 512, y: 0, width: 512, height: 512 } },
    { rect: { x: 0, y: 512, width: 512, height: 512 } },
    { rect: { x: 512, y: 512, width: 512, height: 512 } },
  ];

  // Fit: no viewport means every tile is foreground.
  assert.equal(HDRViewportRequest.foregroundTiles(tiles, null).length, 4);

  const corner = HDRViewportRequest.foregroundTiles(tiles, { x: 0, y: 0, width: 500, height: 500 });
  assert.deepEqual(corner, [tiles[0]]);

  // A viewport crossing the 512 boundary touches the two top tiles only.
  const strip = HDRViewportRequest.foregroundTiles(tiles, { x: 500, y: 0, width: 100, height: 100 });
  assert.deepEqual(strip, [tiles[0], tiles[1]]);

  // A viewport entirely offscreen processes nothing.
  assert.deepEqual(
    HDRViewportRequest.foregroundTiles(tiles, { x: 2000, y: 2000, width: 100, height: 100 }),
    [],
  );

  // Plain rects are accepted as well as plan entries.
  assert.deepEqual(
    HDRViewportRequest.foregroundTiles([tiles[0].rect], { x: 0, y: 0, width: 10, height: 10 }),
    [tiles[0].rect],
  );
});

test("the pan cache partitions tiles by their accepted generation", () => {
  const tiles = [
    { key: "a|0,0,512,512|h0" },
    { key: "a|512,0,512,512|h0" },
    { key: "a|0,512,512,512|h0" },
    { key: "a|512,512,512,512|h0" },
  ];
  const accepted = new Map([
    ["a|0,0,512,512|h0", 7],
    ["a|512,0,512,512|h0", 6],
    ["a|0,512,512,512|h0", 7],
  ]);
  const partition = HDRViewportRequest.partitionByGeneration(
    tiles,
    (key) => (accepted.has(key) ? accepted.get(key) : null),
    7,
  );

  // Only the tiles accepted at exactly this generation are cache hits; an
  // older generation is pending, which is what keeps an edit from reusing
  // stale pixels.
  assert.deepEqual(partition.cached.map((tile) => tile.key), [tiles[0].key, tiles[2].key]);
  assert.deepEqual(partition.pending.map((tile) => tile.key), [tiles[1].key, tiles[3].key]);
  assert.equal(partition.cached.length + partition.pending.length, tiles.length);
});

test("the pan cache treats every tile as pending without an accepted ledger", () => {
  const tiles = [{ key: "a|0,0,512,512|h0" }, { rect: { x: 0, y: 0, width: 512, height: 512 } }];

  const missing = HDRViewportRequest.partitionByGeneration(tiles, undefined, 3);
  assert.equal(missing.cached.length, 0);
  assert.equal(missing.pending.length, 2);

  // A tile without a key cannot be matched to the ledger, so it must run.
  const keyed = HDRViewportRequest.partitionByGeneration(tiles, () => 3, 3);
  assert.deepEqual(keyed.cached.map((tile) => tile.key), [tiles[0].key]);
  assert.deepEqual(keyed.pending, [tiles[1]]);
});

test("the pan cache compares generations as numbers", () => {
  const tiles = [{ key: "a|0,0,512,512|h0" }];
  const partition = HDRViewportRequest.partitionByGeneration(tiles, () => "5", 5);
  // The ledger stores numbers; a string match is not a generation match.
  assert.equal(partition.cached.length, 0);
  assert.equal(partition.pending.length, 1);
});

test("magnified navigation retains sharp coverage across short zoom-outs within the normal tile grid", () => {
  const output = { width: 5320, height: 7968 };
  const visible = { x: 2303, y: 3836, width: 720, height: 301 };
  const wider = { x: 2144, y: 3772, width: 1041, height: 435 };
  const request = (view, zoom) => HDRViewportRequest.build({ output, visible: view,
    minimumRoiFraction: HDRViewportRequest.guardedFraction(view, zoom) });
  assert.ok(HDRViewportRequest.covers(request(visible, 285.8).workRoi, wider));
  assert.ok(!HDRViewportRequest.covers(request(visible, 100).workRoi, wider));
  for (const x of [0, 17, 511, 512, 1200, 2303, 4600]) {
    const view = { ...visible, x };
    const normal = HDRViewportRequest.sourceFetchRegion(view, output.width, output.height, 512, 0, .18);
    for (const zoom of [100, 110, 124, 200, 300, 800]) {
      const { workRoi } = request(view, zoom);
      assert.ok(HDRViewportRequest.covers(normal, workRoi));
      assert.ok(HDRViewportRequest.covers(workRoi, view));
      const native = request({ x: 0, y: 0, width: Math.ceil(view.width * zoom / 100),
        height: Math.ceil(view.height * zoom / 100) }, 100).roi;
      assert.ok(workRoi.width <= native.width && workRoi.height <= native.height);
    }
  }
});
