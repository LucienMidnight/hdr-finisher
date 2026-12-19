const assert = require("node:assert/strict");
const vm = require("node:vm");
const test = require("node:test");

const { declarations } = require("./frontend-source.js");
function scaleFixture(width, height, geometry = {}, zoomMode = "fit", zoomPercent = 100, denoise = null) {
  const view = { width: 1200, height: 800 };
  const state = { session: { source: { width, height }, metadata: { extra: { signed_bayer_denoise: true } } }, adjustments: { shared: { geometry } },
    previewResolutionOverride: false, zoomMode, zoomPercent, compareLayout: "single", fitZoomPercent: Math.min(1200 / width, 800 / height) * 100,
    activeWorkflow: "grade", currentView: "hdr", denoise: denoise  };
  const context = vm.createContext({ state, window: { devicePixelRatio: 1 },
    els: { dropzone: { getBoundingClientRect: () => view } },
    gradeGrainGpuPreferred: () => true, nativeGeometryViewportActive: () => false,
    gpuPreviewEligible: () => true, gradeGrainGpuEnabled: lane => Boolean(state.denoise?.enabled)
      && (state.denoise.controls.method !== "high_iso" || !context.highIsoUnavailable(lane)),
    gradeSourceIdentity: () => "source",
    geometryTransformIsNeutral: () => !state.adjustments.shared.geometry.crop,
    previewTargetLongEdge: () => Math.max(width, height),
    highIsoSensorKey: () => "sensor" });
  vm.runInContext(declarations("requiredProcessingLongEdge", "grainZoomMethod", "residentGrainZoomEdge", "grainZoomStep", "gradeFitProcessingEdge", "gradeDisplayViewportActive",
    "steppedProcessingLongEdge", "reducedGrainZoomEdge", "grainZoomEdgeFits", "displayedLongEdge", "grainZoomPolicy",
    "highIsoUnavailable", "highIsoSourceOptions", "nativeDenoiseViewport"), context);
  return { edge: () => context.requiredProcessingLongEdge(), bounded: () => Boolean(context.nativeDenoiseViewport("hdr")),
    displayViewport: () => context.gradeDisplayViewportActive(), state, view, window: context.window };
}

function scaleFor(...args) {
  return scaleFixture(...args).edge();
}

test("Fit uses the source scale needed by the displayed aspect and crop", () => {
  assert.equal(scaleFor(2400, 1600), 1200);
  assert.equal(scaleFor(2400, 1600, { crop: { width: 0.5, height: 0.5 } }), 2400);
});

test("Clean Grain and the original picture use one display lattice below 100%", () => {
  const clean = { enabled: true, controls: { method: "clean_grain" } };
  for (const percent of [30, 45, 60.6, 69.9, 70, 74, 99.9, 99.999, 100, 124.1]) {
    const expected = Math.min(7968, Math.round(7968 * percent / 100));
    assert.equal(scaleFor(7968, 5320, {}, "custom", percent, clean), expected);
    assert.equal(scaleFor(7968, 5320, {}, "custom", percent, { ...clean, enabled: false }), expected);
  }
  assert.equal(scaleFor(7968, 5320, {}, "fit", 60.6, clean), 1198);
});

test("Clean Grain bypass keeps a visible patch at display zoom while its GPU result is parked", () => {
  const f = scaleFixture(7968, 5320, {}, "custom", 95.765, { enabled: false, controls: { method: "clean_grain" } });
  f.window.devicePixelRatio = 2;
  assert.equal(f.bounded(), false);
  f.state.gpuPreview = { denoiseSourceSelector: { selected: "original", cache: { grain: { gpu: true, split: true } } } };
  assert.equal(f.edge(), 7631);
  assert.equal(f.bounded(), true);
  f.state.zoomPercent = 74;
  assert.equal(f.bounded(), true);
  f.state.previewResolutionOverride = true;
  assert.equal(f.bounded(), false);
  f.state.previewResolutionOverride = false;
  f.state.zoomMode = "fit";
  assert.equal(f.bounded(), false);
});

test("Fit shares an edge across panel layouts and at or below Fit", () => {
  const f = scaleFixture(7968, 5320);
  assert.equal(f.edge(), 1198);
  f.view.height = 600;
  f.state.zoomMode = "custom";
  f.state.zoomPercent = 12;
  assert.equal(f.edge(), 1198);
  f.state.zoomMode = "fit";
  assert.equal(f.edge(), 1198);
  f.window.innerHeight = 1600;
  assert.equal(f.edge(), 899, "a new window/display class recalculates");
});

test("a quarter-turn recomputes Fit without undersampling portrait sources", () => {
  assert.equal(scaleFor(1600, 2400, { rotation: 90 }), 1200);
});

test("100% and magnified zoom use native, below 100% uses display pixels", () => {
  assert.equal(scaleFor(2400, 1600, {}, "custom", 50), 1200);
  assert.equal(scaleFor(2400, 1600, {}, "custom", 100), 2400);
  assert.equal(scaleFor(2400, 1600, {}, "custom", 300), 2400);
});

test("custom Grade sizing tracks physical zoom, even on a high-DPI monitor", () => {
  const f = scaleFixture(7968, 5320, {}, "custom", 74);
  f.window.devicePixelRatio = 2;
  assert.equal(f.edge(), 5896);
  assert.equal(f.displayViewport(), true);
  f.state.previewResolutionOverride = true;
  assert.equal(f.displayViewport(), false, "manual resolution retains its whole-picture policy");
  f.state.previewResolutionOverride = false;
  f.state.zoomPercent = 100;
  assert.equal(f.displayViewport(), false, "native zoom retains its source policy");
  f.state.zoomPercent = 78.878;
  assert.equal(f.edge(), Math.round(7968 * .78878));
  f.state.zoomPercent = 5;
  assert.equal(f.edge(), 2396, "zooming out to Fit keeps the resident Fit picture");
  assert.equal(f.displayViewport(), false);
});

test("the storage budget does not silently lower the Grade display scale", () => {
  const clean = { enabled: true, controls: { method: "clean_grain" } };
  const f = scaleFixture(7968, 5320, {}, "custom", 74, clean);
  for (const budget of [2 ** 31, 6 * 2 ** 30]) {
    f.state.gpuPreview = { configuredGpuBudgetBytes: () => budget };
    assert.equal(f.edge(), 5896);
  }
});

test("Fit keeps one size whether or not the photo was opened side by side", () => {
  const f = scaleFixture(7968, 5320);
  f.state.compareLayout = "side-horizontal";
  const opened = f.edge();
  f.state.compareLayout = "single";
  assert.equal(f.edge(), opened);
  assert.equal(opened, 1198);
});

test("Clean Grain prewarm uses canonical zoom edges and prioritizes 35%, 45% and 68%", async () => {
  const clean = { enabled: true, controls: { method: "clean_grain" } };
  const budget = 2 ** 31;
  const runLevels = async (width, height, denoise = clean) => {
    const view = { width: 1200, height: 800 };
    const state = {
      session: { source: { width, height } }, adjustments: { shared: { geometry: {} } },
      previewResolutionOverride: false, zoomMode: "fit", zoomPercent: 100, compareLayout: "single",
      fitZoomPercent: Math.min(1200 / width, 800 / height) * 100,
      activeWorkflow: "grade", currentView: "hdr", denoise,
      gpuPreview: { configuredGpuBudgetBytes: () => budget },
    };
    const context = vm.createContext({
      state, window: { devicePixelRatio: 1 },
      els: { dropzone: { getBoundingClientRect: () => view } },
      gpuPreviewEligible: () => true, gradeGrainGpuEnabled: () => true,
      previewTargetLongEdge: () => Math.max(width, height),
      geometryTransformIsNeutral: () => true,
      gpuFrameSizeAt: edge => ({ width: edge, height: Math.round(edge * height / width) }),
    });
    vm.runInContext(declarations(
      "requiredProcessingLongEdge", "grainZoomMethod", "residentGrainZoomEdge", "grainZoomStep", "gradeFitProcessingEdge", "steppedProcessingLongEdge",
      "reducedGrainZoomEdge", "grainZoomEdgeFits", "grainZoomLevels", "displayedLongEdge", "grainZoomPolicy",
    ), context);
    const levels = await context.grainZoomLevels();
    state.zoomMode = "custom";
    const requested = percent => { state.zoomPercent = percent; return context.requiredProcessingLongEdge(); };
    return { edges: levels.map(l => l.longEdge), requested };
  };

  // 6000x4000: 35% (2121), 45% (3000), 68% (4243) come before 1500.
  const mid = await runLevels(6000, 4000);
  assert.deepEqual([...mid.edges], [2121, 3000, 4243, 1500]);
  assert.equal(mid.requested(35), 2100);
  assert.equal(mid.requested(45), 2700);
  assert.equal(mid.requested(68), 4080);

  // A legacy prewarm level stays canonical. It cannot change the display lattice.
  const odd = await runLevels(7951, 5320);
  assert.equal(odd.requested(68), 5407);
  assert.ok(odd.edges.includes(3976), `expected 3976 in ${JSON.stringify(odd.edges)}`);
  const highIso = await runLevels(7968, 5320, { enabled: true, controls: { method: "high_iso" } });
  assert.deepEqual([...highIso.edges], [2817, 1992], "larger terms use the same level table with their own byte charge");
  assert.equal(highIso.requested(68), 5418, "a prewarm candidate is not a resident level");
});

test("High ISO draws a warm middle level but keeps near-native, edited geometry and stale lens views exact", () => {
  const method = { enabled: true, controls: { method: "high_iso" } };
  const f = scaleFixture(7968, 5320, {}, "custom", 71.2, method);
  const settings = { lens: "auto" };
  f.state.editDocument = { source: { raw_import_settings: settings } };
  let preparedKey;
  f.state.gpuPreview = { available: true,
    residentGrainZoomEdges: (_id, options) => {
      const projection = JSON.stringify(options.highIsoDimensions.geometry);
      preparedKey ??= projection;
      return projection === preparedKey && options.highIsoLensKey === JSON.stringify("auto")
        ? [2817, 1992] : [];
    } };
  assert.equal(f.edge(), 2817);
  f.state.zoomPercent = 41.5;
  assert.equal(f.edge(), 2817);
  f.state.zoomPercent = 94.5;
  assert.equal(f.edge(), 7530);
  f.state.zoomPercent = 49.6;
  settings.lens = "off";
  assert.equal(f.edge(), 3952);
  settings.lens = "auto";
  f.state.adjustments.shared.geometry.crop = { width: 0.8, height: 0.8 };
  assert.equal(f.edge(), 3952);
  assert.equal(f.bounded(), true, "crop keeps Deep Clean active without using the uncropped middle level");
  delete f.state.adjustments.shared.geometry.crop;
  assert.equal(f.edge(), 2817);
  f.state.denoiseRuntime = { hdr: { showOriginal: true } };
  assert.equal(f.edge(), 3952);
  f.state.denoiseRuntime.hdr.showOriginal = false;
  f.state.denoise.enabled = false;
  assert.equal(f.edge(), 3952);
});

test("a duplicate Mac display report keeps the current Clean Grain Fit draw, actual changes redraw", async () => {
  const currentDisplay = { id: "screen", colorSpace: "P3", scaleFactor: 2, colorDepth: 30 };
  const environment = { currentDisplay, platform: "darwin" };
  const draw = { priority: "foreground", token: { isCurrent: () => true }, request: { longEdge: 1440 } };
  const calls = [];
  const state = {
    session: {}, activeWorkflow: "grade", currentView: "hdr", zoomMode: "fit",
    denoise: { enabled: true, controls: { method: "clean_grain" } },
    gpuPreview: { denoiseGrainReductionFlights: new Map([["fit", {}]]), invalidateSurfaces: () => calls.push("surface") },
    renderCoordinator: { inFlight: () => draw },
  };
  let changed, gamut = "p3";
  const c = vm.createContext({
    state, els: {}, document: { addEventListener() {} }, window: { innerWidth: 1408, innerHeight: 794 },
    desktop: { rendererReady() {}, environment: () => environment, onMenuCommand() {}, onOpenRequest() {},
      onDisplayStateChanged(listener) { changed = listener; } },
    buildDisplayProbe: () => ({ colorGamut: gamut, dynamicRange: "high" }),
    gradeFitProcessingEdge: () => 1440, renderReadouts() {}, clearGpuSurfaceHdr() {},
    invalidatePreview: (lane, options) => calls.push([lane, options.markDirty, options.preserveQueuedProof]),
    settlePreview: async lane => calls.push(lane),
  });
  vm.runInContext(declarations("initializeDesktopBridge"), c);
  await c.initializeDesktopBridge();
  const update = (props = {}) => changed({ ...environment, currentDisplay: { ...state.desktopEnvironment.currentDisplay, ...props } });
  const redraw = props => {
    update(props);
    assert.deepEqual(calls.splice(0), ["surface", ["hdr", false, true], "hdr"]);
  };
  update();
  assert.deepEqual(calls, []);
  redraw({ id: "other" });
  redraw({ colorSpace: "Rec.2020" });
  redraw({ scaleFactor: 1 });
  gamut = "srgb";
  redraw();
  c.window.innerWidth++;
  redraw();
  draw.request.longEdge = 2000;
  redraw();
  draw.request.longEdge = 1440;
  draw.token.isCurrent = () => false;
  redraw();
  draw.token.isCurrent = () => true;
  state.gpuPreview.denoiseGrainReductionFlights.clear();
  redraw();
  Object.assign(state, { zoomMode: "custom", previewResolutionOverride: false, compareLayout: "single" });
  state.denoise.controls.method = "high_iso";
  c.els.previewCanvas = { hdrFrameRegion: { processingEdge: 3855 } };
  for (const height of [881, 794]) {
    c.window.innerHeight = height;
    update();
    update();
    assert.deepEqual(calls, [], "same-screen fullscreen reports leave viewport work to the resize observer");
  }
  redraw({ id: "external" });
  redraw({ scaleFactor: 2 });
  gamut = "p3";
  redraw();
  state.compareLayout = "side-horizontal";
  redraw();
  state.activeWorkflow = "import";
  update();
  assert.deepEqual(calls, []);
  redraw({ colorDepth: 24 });
});
