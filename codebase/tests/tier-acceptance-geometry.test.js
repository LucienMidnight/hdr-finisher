// Geometry trims the frame; it does not lower the tier.
//
// A straighten or a crop makes the presented picture smaller than the selected
// tier's long edge even though every pixel of it was processed at that tier.
// Acceptance used to compare the *presented* edge against the tier target, so
// any straightened or cropped image was never accepted as exact. That is one
// cause with three visible symptoms: the viewer said "Preparing {tier}"
// forever, every gesture fell back to the bootstrap proxy because
// selectedTierReady() was false, and the preview cache never matched its own
// entries so each request re-fetched a frame it already held.
//
// app.js is a single browser script that touches the DOM at load, so these
// tests lift the functions out of the source by name and run them in a bare
// context with the surrounding shell stubbed. A missing name fails the test
// loudly instead of silently testing nothing.

const assert = require("node:assert/strict");
const vm = require("node:vm");
const { test } = require("node:test");

const { declarations } = require("./frontend-source.js");

// 6000 x 4000 source, straightened by 1.8 degrees. The backend returns a frame
// trimmed to the largest inscribed rectangle, so a 4096 request presents 4011.
const SOURCE = { width: 6000, height: 4000 };
const STRAIGHTENED = { width: 4011, height: 2607 };

function shell({ previewResolution = "4096" } = {}) {
  const state = {
    previewResolution,
    currentView: "hdr",
    gradeKey: "current",
    previewGeneration: { hdr: 7, sdr: 0 },
    acceptedPresentation: null,
    previewUnavailableReason: "",
    session: { session_id: "s1", source: SOURCE },
    adjustments: { shared: { geometry: { perspective_horizontal: 0, perspective_vertical: 0 } } },
    zoomReferenceFrame: null,
    geometryTransformHandoffSignature: null,
    geometryPresentationPending: false,
  };
  const context = vm.createContext({
    state,
    els: { previewCanvas: { style: { display: "block" } } },
    geometrySignature: () => "straighten:-1.8",
    currentWholeFrameKey: () => state.gradeKey,
    applyZoomGeometry() {},
    clearRotateDraftTransformProperties() {},
    clearInteractiveStraightenPreview() {},
    ensureGeometryCoordinateMap() {},
    renderCurrentPreviewSize() {},
    renderReadouts() {},
    refreshScopesAfterPresentation() {},
    scheduleNavigationThumbnail() {},
    renderViewerStatus() {}, presentationCoversView: () => true,
    gpuPreviewEligible: () => true,
  });
  vm.runInContext(
    [
      'const PREVIEW_RESOLUTION_OPTIONS = new Set(["1024", "2048", "4096", "full"]);',
      'const DEFAULT_PREVIEW_RESOLUTION = "1024";',
      declarations(
        "normalizedPreviewResolution", "previewTargetLongEdge", "requiredProcessingLongEdge", "grainZoomPolicy", "grainZoomMethod", "residentGrainZoomEdge", "grainZoomStep",
        "steppedProcessingLongEdge", "deriveViewerState", "finishPerspectivePresentation",
        "acceptPreviewGeometry", "acceptPresentation", "residentAuthoringLongEdge", "renderDenoiseRoute", "currentGrainFrame",
        "scopePresentationIdentity", "gradeSourceIdentity", "microGrainPreviewKey", "retireStaleGradeExactLabel",
      ),
      "globalThis.api = { acceptPresentation, deriveViewerState, residentAuthoringLongEdge, previewTargetLongEdge, retireStaleGradeExactLabel };",
    ].join("\n"),
    context,
  );
  return { state, ...context.api };
}

function viewerStatus({ state, deriveViewerState }) {
  return deriveViewerState({
    requestedTier: state.previewResolution,
    accepted: state.acceptedPresentation,
    currentGeneration: state.previewGeneration.hdr,
    lane: "hdr",
    geometrySignature: "straighten:-1.8",
    unavailableReason: state.previewUnavailableReason,
  }).status;
}

test("the tier target still comes from the source, not from the trimmed frame", () => {
  const app = shell();
  assert.equal(app.previewTargetLongEdge("4096"), 4096);
});

test("a straightened 4K render is exact, and the viewer is Ready", () => {
  const app = shell();
  app.acceptPresentation(
    "hdr", "settled", STRAIGHTENED.width, STRAIGHTENED.height,
    "WebGPU", "", 1, 7, "direct", 4096,
  );
  assert.equal(app.state.acceptedPresentation.exact, true);
  assert.equal(app.state.acceptedPresentation.tier, "4096");
  assert.equal(app.state.acceptedPresentation.processedLongEdge, 4096);
  // The presented picture is genuinely smaller than the tier, and is recorded
  // as such. Only the claim of exactness changed.
  assert.equal(app.state.acceptedPresentation.longEdge, 4011);
  assert.equal(viewerStatus(app), "ready");
});

test("the same straightened frame at the 1K tier is exact too", () => {
  const app = shell({ previewResolution: "1024" });
  app.acceptPresentation("hdr", "settled", 1003, 652, "WebGPU", "", 1, 7, "direct", 1024);
  assert.equal(app.state.acceptedPresentation.exact, true);
  assert.equal(viewerStatus(app), "ready");
});

test("a bootstrap proxy is still refused, however it is presented", () => {
  const app = shell();
  app.acceptPresentation("hdr", "settled", 1003, 652, "WebGPU", "", 1, 7, "direct", 1024);
  assert.equal(app.state.acceptedPresentation.exact, false);
  assert.equal(app.state.acceptedPresentation.tier, null);
  assert.equal(viewerStatus(app), "preparing");
});

test("with no processed edge reported, the presented edge still decides", () => {
  const app = shell();
  app.acceptPresentation("hdr", "settled", 1003, 652, "WebGPU", "", 1, 7, "direct", null);
  assert.equal(app.state.acceptedPresentation.exact, false);
  app.acceptPresentation("hdr", "settled", 4096, 2731, "WebGPU", "", 1, 7, "direct", null);
  assert.equal(app.state.acceptedPresentation.exact, true);
});

test("the resident short-circuit accepts the straightened frame", () => {
  const app = shell();
  app.acceptPresentation(
    "hdr", "settled", STRAIGHTENED.width, STRAIGHTENED.height,
    "WebGPU", "", 1, 7, "direct", 4096,
  );
  // Without this, a settled pass re-rendered the whole frame on every gesture
  // instead of recognising the tier already resident on the canvas.
  assert.equal(app.residentAuthoringLongEdge(), 4096);
});

test("the resident short-circuit still declines a frame processed below the tier", () => {
  const app = shell();
  app.acceptPresentation("hdr", "settled", 1003, 652, "WebGPU", "", 1, 7, "direct", 1024);
  assert.equal(app.residentAuthoringLongEdge(), null);
});

// Selecting a smaller tier is a request for less work, and a frame processed
// above the tier is not that tier. A resident Full frame used to satisfy the
// "at least the tier" test and report "Ready - 1K" over 7968 pixels of Full,
// which also told the scheduler there was nothing left to do -- so the
// selector looked inert.

test("a Full frame does not satisfy a smaller selected tier", () => {
  const app = shell({ previewResolution: "1024" });
  app.acceptPresentation("hdr", "refinement", 4000, 6000, "WebGPU", "", 1, 7, "tiled", 6000);
  assert.equal(app.state.acceptedPresentation.exact, false);
  assert.equal(app.state.acceptedPresentation.tier, null);
  assert.equal(viewerStatus(app), "preparing");
  // And the scheduler must still see work outstanding, or nothing re-renders.
  assert.equal(app.residentAuthoringLongEdge(), null);
});

test("the same frame does satisfy the Full tier it was processed at", () => {
  const app = shell({ previewResolution: "full" });
  app.acceptPresentation("hdr", "refinement", 4000, 6000, "WebGPU", "", 1, 7, "tiled", 6000);
  assert.equal(app.state.acceptedPresentation.exact, true);
  assert.equal(app.state.acceptedPresentation.tier, "full");
  assert.equal(viewerStatus(app), "ready");
});

test("a straightened Full frame is exact at Full", () => {
  // Geometry still trims: processed at the source edge, presented smaller.
  const app = shell({ previewResolution: "full" });
  app.acceptPresentation("hdr", "refinement", 3915, 5874, "WebGPU", "", 1, 7, "tiled", 6000);
  assert.equal(app.state.acceptedPresentation.exact, true);
  assert.equal(viewerStatus(app), "ready");
});

test("native geometry routing follows the zoom processing step and the clipped photo", () => {
  const source = { width: 7968, height: 5312 };
  const frame = { width: 7849, height: 5139 };
  const dropzone = { clientWidth: 1336, clientHeight: 640, getBoundingClientRect() { return this; } };
  const state = { session: { source }, activeWorkflow: "grade", currentView: "hdr", zoomMode: "custom",
    previewResolutionOverride: false };
  const context = vm.createContext({ state, els: { dropzone, previewCanvas: {} }, window: { devicePixelRatio: 2 },
    geometryTransformIsNeutral: () => false, sourcePixelFrameDimensions: () => frame });
  vm.runInContext('const PREVIEW_RESOLUTION_OPTIONS = new Set(["full"]);\n' + declarations(
    "normalizedPreviewResolution", "previewTargetLongEdge", "requiredProcessingLongEdge", "grainZoomMethod", "residentGrainZoomEdge", "grainZoomStep",
    "steppedProcessingLongEdge", "displayedLongEdge", "nativeGeometryViewportActive", "geometryViewportLayout",
    "grainZoomPolicy", "gradeFitProcessingEdge", "reducedGrainZoomEdge", "grainZoomEdgeFits",
  ), context);
  for (const percent of [99, 90, 75]) {
    state.zoomPercent = percent;
    assert.equal(context.requiredProcessingLongEdge(), Math.round(source.width * percent / 100));
    assert.equal(context.nativeGeometryViewportActive("hdr"), false, `${percent}% is not a native geometry pass`);
  }
  state.zoomPercent = 65;
  assert.equal(context.requiredProcessingLongEdge(), Math.round(source.width * .65));
  assert.equal(context.nativeGeometryViewportActive("hdr"), false);
  state.zoomPercent = 100;
  assert.equal(context.nativeGeometryViewportActive("hdr", 1600), false);
  frame.width = 1500;
  frame.height = 1000;
  assert.equal(context.nativeGeometryViewportActive("hdr"), true, "Actual size keeps the existing sharp-first crop path");
  state.zoomPercent = 99;
  assert.equal(context.nativeGeometryViewportActive("hdr"), false, "The photo fits at the native processing step");
});


test("a Fit-sized approximate Grain frame or a previous Grade key cannot claim exactness", () => {
  const app = shell({ previewResolution: "1024" });
  app.state.zoomMode = "fit";
  const accept = (key, approximate = false) => app.acceptPresentation(
    "hdr", "interactive", 1024, 682, "WebGPU", "", 1, 7, "direct", 1024, null, false, approximate, "", null, key,
  );
  accept("current", true);
  assert.equal(app.state.acceptedPresentation.exact, false);
  assert.equal(app.state.acceptedPresentation.tier, null);
  accept("previous");
  assert.equal(app.state.acceptedPresentation.exact, false);
  accept("current");
  assert.equal(app.state.acceptedPresentation.exact, true);
  app.state.gradeKey = "next";
  app.retireStaleGradeExactLabel("hdr");
  assert.equal(app.state.acceptedPresentation.gradeKey, "current");
  assert.equal(app.state.acceptedPresentation.exact, false);
  assert.equal(app.state.acceptedPresentation.tier, null);
});
