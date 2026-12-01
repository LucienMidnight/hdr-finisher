const assert = require("node:assert/strict");
const vm = require("node:vm");
const test = require("node:test");

const { declarations } = require("./frontend-source.js");
function scaleFixture(width, height, geometry = {}, zoomMode = "fit", zoomPercent = 100, denoise = null) {
  const view = { width: 1200, height: 800 };
  const state = { session: { source: { width, height } }, adjustments: { shared: { geometry } },
    previewResolutionOverride: false, zoomMode, zoomPercent, compareLayout: "single", fitZoomPercent: Math.min(1200 / width, 800 / height) * 100,
    activeWorkflow: "grade", currentView: "hdr", denoise: { hdr: denoise } };
  const context = vm.createContext({ state, window: { devicePixelRatio: 1 },
    els: { dropzone: { getBoundingClientRect: () => view } },
    gpuPreviewEligible: () => true, gradeGrainGpuEnabled: lane => Boolean(state.denoise[lane]?.enabled),
    previewTargetLongEdge: () => Math.max(width, height) });
  vm.runInContext(declarations("requiredProcessingLongEdge", "gradeFitProcessingEdge",
    "steppedProcessingLongEdge", "reducedGrainZoomEdge", "grainZoomEdgeFits", "displayedLongEdge", "cleanGrainZoomPolicy"), context);
  return { edge: () => context.requiredProcessingLongEdge(), state, view, window: context.window };
}

function scaleFor(...args) {
  return scaleFixture(...args).edge();
}

test("Fit uses the source scale needed by the displayed aspect and crop", () => {
  assert.equal(scaleFor(2400, 1600), 1200);
  assert.equal(scaleFor(2400, 1600, { crop: { width: 0.5, height: 0.5 } }), 2400);
});

test("Clean Grain uses stepped reductions until the padded native ROI is near four screen areas", () => {
  const clean = { enabled: true, controls: { method: "clean_grain" } };
  assert.equal(scaleFor(7968, 5320, {}, "custom", 30, clean), 2817);
  assert.equal(scaleFor(7968, 5320, {}, "custom", 45, clean), 3984);
  assert.equal(scaleFor(7968, 5320, {}, "custom", 49.9, clean), 3984);
  assert.equal(scaleFor(7968, 5320, {}, "custom", 50, clean), 3984);
  assert.equal(scaleFor(7968, 5320, {}, "custom", 60.6, clean), 5634);
  assert.equal(scaleFor(7968, 5320, {}, "custom", 69.9, clean), 5634);
  assert.equal(scaleFor(7968, 5320, {}, "custom", 70, clean), 7968);
  assert.equal(scaleFor(7968, 5320, {}, "custom", 100, clean), 7968);
  assert.equal(scaleFor(7968, 5320, {}, "fit", 60.6, clean), 1198);
  assert.equal(scaleFor(7968, 5320, {}, "custom", 60.6, { ...clean, enabled: false }), 5634);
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

test("100% and magnified zoom use native, below 100% uses a fixed step that covers the display", () => {
  assert.equal(scaleFor(2400, 1600, {}, "custom", 50), 1200);
  assert.equal(scaleFor(2400, 1600, {}, "custom", 100), 2400);
  assert.equal(scaleFor(2400, 1600, {}, "custom", 300), 2400);
});

test("arbitrary zoom percentages share a few processing sizes", () => {
  // A wheel zoom lands anywhere; each distinct size used to be a new resized
  // copy of the whole source and a new set of masks.
  const sizes = new Set();
  for (let percent = 12; percent < 100; percent += 0.37) {
    const edge = scaleFor(7968, 5320, {}, "custom", percent);
    assert.ok(edge >= Math.floor(7968 * percent / 100), `${percent}% is covered by ${edge}`);
    assert.ok(edge <= Math.ceil(7968 * percent / 100 * Math.SQRT2) + 1 || edge <= 1409, `${percent}% is not oversampled beyond one step`);
    sizes.add(edge);
  }
  assert.deepEqual([...sizes].sort((a, b) => a - b), [1198, 1409, 1992, 2817, 3984, 5634, 7968]);
  assert.equal(scaleFor(7968, 5320, {}, "custom", 98.288), 7968, "near 100% is processed at native, not at a 98% copy");
  assert.equal(scaleFor(7968, 5320, {}, "custom", 78.878), 7968);
  assert.equal(scaleFor(7968, 5320, {}, "custom", 63.3), 5634);
  assert.equal(scaleFor(7968, 5320, {}, "custom", 5), 1198);
});

test("a middle-zoom Clean Grain level the machine cannot keep steps down, and only there", () => {
  const clean = { enabled: true, controls: { method: "clean_grain" } };
  const edgeAt = (zoom, budget, denoise = clean) => {
    const f = scaleFixture(7968, 5320, {}, "custom", zoom, denoise);
    f.state.gpuPreview = { configuredGpuBudgetBytes: () => budget };
    return f.edge();
  };
  const small = 2 ** 31, large = 6 * 2 ** 30;
  assert.equal(edgeAt(60, large), 5634);
  assert.equal(edgeAt(60, small), 3984);
  assert.equal(edgeAt(45, small), 3984);
  assert.equal(edgeAt(30, small), 2817);
  assert.equal(edgeAt(80, small), 7968, "native zooms are unaffected");
  assert.equal(edgeAt(60, small, { ...clean, enabled: false }), 5634);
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
  const runLevels = async (width, height) => {
    const view = { width: 1200, height: 800 };
    const state = {
      session: { source: { width, height } }, adjustments: { shared: { geometry: {} } },
      previewResolutionOverride: false, zoomMode: "fit", zoomPercent: 100, compareLayout: "single",
      fitZoomPercent: Math.min(1200 / width, 800 / height) * 100,
      activeWorkflow: "grade", currentView: "hdr", denoise: { hdr: clean },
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
      "requiredProcessingLongEdge", "gradeFitProcessingEdge", "steppedProcessingLongEdge",
      "reducedGrainZoomEdge", "grainZoomEdgeFits", "grainZoomLevels", "displayedLongEdge", "cleanGrainZoomPolicy",
    ), context);
    const levels = await context.grainZoomLevels();
    state.zoomMode = "custom";
    const requested = percent => { state.zoomPercent = percent; return context.requiredProcessingLongEdge(); };
    return { edges: levels.map(l => l.longEdge), requested };
  };

  // 6000x4000: 35% (2121), 45% (3000), 68% (4243) come before 1500.
  const mid = await runLevels(6000, 4000);
  assert.deepEqual([...mid.edges], [2121, 3000, 4243, 1500]);
  assert.equal(mid.requested(35), 2121);
  assert.equal(mid.requested(45), 3000);
  assert.equal(mid.requested(68), 4243);

  // 7951x5320: 68% zoom and Fit prewarm land on the exact same canonical edge (3976, not 3975).
  const odd = await runLevels(7951, 5320);
  assert.equal(odd.requested(68), 3976);
  assert.ok(odd.edges.includes(3976), `expected 3976 in ${JSON.stringify(odd.edges)}`);
});
