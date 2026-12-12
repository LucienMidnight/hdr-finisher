// Phase 1 exit gate: state-transition tests for the four viewer states.
//
// app.js is a single browser script that touches the DOM at load, so it cannot
// be required directly. deriveViewerState is deliberately pure — it takes a
// snapshot and returns a status — so this suite lifts that function and the two
// constants it depends on out of the source by name and evaluates them in a
// bare context. A missing name fails the test loudly instead of silently
// testing nothing.

const assert = require("node:assert/strict");
const vm = require("node:vm");
const { test } = require("node:test");

const { declarations } = require("./frontend-source.js");

const context = vm.createContext({ state: { activeWorkflow: "proof" } });
vm.runInContext(
  [
    'const PREVIEW_RESOLUTION_OPTIONS = new Set(["1024", "2048", "4096", "full"]);',
    'const DEFAULT_PREVIEW_RESOLUTION = "1024";',
    declarations("normalizedPreviewResolution", "deriveViewerState", "viewerStatusLabel", "gradePreviewLoadingLabel", "loadedDenoiseSliderDrag"),
    'function previewResolutionLabel(value) { return value === "display" ? "Fit / reduced resolution" : value === "full" ? "Full" : `${Math.round(Number(value) / 1024)}K`; }',
    'function pendingCustomZoom() { return globalThis.heldZoom; }',
    'function requiredProcessingLongEdge() { return globalThis.requestedEdge; }',
    'function previewTargetLongEdge() { return 7968; }',
    'function geometrySignature() { return "geometry-a"; }',
    'function previewIsVisible() { return true; }',
    "globalThis.normalizedPreviewResolution = normalizedPreviewResolution;",
    "globalThis.deriveViewerState = deriveViewerState;",
    "globalThis.viewerStatusLabel = viewerStatusLabel;",
  ].join("\n"),
  context,
);
const { deriveViewerState, normalizedPreviewResolution, viewerStatusLabel } = context;

const GEOMETRY = "geometry-a";

function presentation(overrides = {}) {
  return {
    lane: "hdr",
    generation: 7,
    geometrySignature: GEOMETRY,
    requestedTier: "4096",
    tier: "4096",
    exact: true,
    ...overrides,
  };
}

function derive(overrides = {}) {
  return deriveViewerState({
    requestedTier: "4096",
    accepted: presentation(),
    currentGeneration: 7,
    lane: "hdr",
    geometrySignature: GEOMETRY,
    unavailableReason: "",
    ...overrides,
  });
}

test("an exact result at the current generation is Ready", () => {
  const viewer = derive();
  assert.equal(viewer.status, "ready");
  assert.equal(viewer.tier, "4096");
  assert.equal(viewer.presentedTier, "4096");
});

test("zoomed scale change cannot report Ready over the previous exact pixels", () => {
  const viewer = derive({ requiredProcessingEdge: 4200,
    accepted: presentation({ processedLongEdge: 800, requestedTier: "display", tier: "display" }),
    requestedTier: "display" });
  assert.equal(viewer.status, "updating");
  assert.equal(viewer.detail, "scale");
  assert.equal(viewerStatusLabel(viewer), "Preparing view — Fit / reduced resolution");
  const ready = derive({ requiredProcessingEdge: 4200,
    accepted: presentation({ processedLongEdge: 4200, requestedTier: "display", tier: "display" }),
    requestedTier: "display" });
  assert.equal(ready.status, "ready");
});

test("a newer edit generation is Updating, and the same-tier image stays presented", () => {
  const viewer = derive({ currentGeneration: 8 });
  assert.equal(viewer.status, "updating");
  assert.equal(viewer.presentedTier, "4096");
});

test("a stale geometry signature is Updating, not Ready", () => {
  const viewer = derive({ geometrySignature: "geometry-b" });
  assert.equal(viewer.status, "updating");
});

test("with no accepted presentation at all the viewer is Preparing and names no tier", () => {
  const viewer = derive({ accepted: null });
  assert.equal(viewer.status, "preparing");
  assert.equal(viewer.presentedTier, null);
});

test("a tier change is Preparing, and the previous tier is still named", () => {
  // The user has just moved 4K -> Full. The accepted 4K image is still on
  // screen and must be labeled as a 4K result, not as a completed Full one.
  const viewer = deriveViewerState({
    requestedTier: "full",
    accepted: presentation({ requestedTier: "4096", tier: "4096" }),
    currentGeneration: 7,
    lane: "hdr",
    geometrySignature: GEOMETRY,
  });
  assert.equal(viewer.status, "preparing");
  assert.equal(viewer.tier, "full");
  assert.equal(viewer.presentedTier, "4096");
});

test("a non-exact bootstrap placeholder never counts as the selected tier", () => {
  const viewer = derive({ accepted: presentation({ exact: false, tier: null }) });
  assert.equal(viewer.status, "preparing");
  assert.equal(viewer.presentedTier, null);
});

test("a presentation from the other lane does not satisfy this lane", () => {
  const viewer = derive({ accepted: presentation({ lane: "sdr" }) });
  assert.equal(viewer.status, "preparing");
  assert.equal(viewer.presentedTier, null);
});

test("Unavailable outranks every other state and carries its reason", () => {
  const viewer = derive({ unavailableReason: "GPU device lost" });
  assert.equal(viewer.status, "unavailable");
  assert.equal(viewer.detail, "GPU device lost");
  // The last valid presentation is still identified, so the viewer can keep
  // showing it rather than blanking.
  assert.equal(viewer.presentedTier, "4096");
});

test("an unrecognized requested tier falls back to the default rather than propagating", () => {
  const viewer = derive({ requestedTier: "9999", accepted: null });
  assert.equal(viewer.tier, "1024");
  assert.equal(viewer.status, "preparing");
});

test("rapid reversal back to the accepted tier returns to Ready without an intermediate state", () => {
  const accepted = presentation();
  const away = deriveViewerState({
    requestedTier: "2048",
    accepted,
    currentGeneration: 7,
    lane: "hdr",
    geometrySignature: GEOMETRY,
  });
  assert.equal(away.status, "preparing");

  const back = deriveViewerState({
    requestedTier: "4096",
    accepted,
    currentGeneration: 7,
    lane: "hdr",
    geometrySignature: GEOMETRY,
  });
  assert.equal(back.status, "ready");
  assert.equal(back.presentedTier, "4096");
});


// A geometry change is the slow kind of Updating: it invalidates the source
// proxy, so the frame is fetched and re-rolled rather than re-graded. The
// viewer used to report that with the same word it uses for a slider nudge,
// which is what made a crop or rotate look like nothing was happening.

test("a stale geometry signature is reported as geometry work", () => {
  const viewer = derive({ geometrySignature: "geometry-b" });
  assert.equal(viewer.status, "updating");
  assert.equal(viewer.detail, "geometry");
  assert.equal(viewerStatusLabel(viewer), "Applying crop & rotation — 4K");
});

test("an ordinary edit is still just Updating", () => {
  const viewer = derive({ currentGeneration: 8 });
  assert.equal(viewer.status, "updating");
  assert.equal(viewer.detail, "");
  assert.equal(viewerStatusLabel(viewer), "Updating — 4K");
});

test("a geometry change during an edit still names the geometry", () => {
  const viewer = derive({ currentGeneration: 8, geometrySignature: "geometry-b" });
  assert.equal(viewerStatusLabel(viewer), "Applying crop & rotation — 4K");
});

test("Ready and Preparing labels are unchanged", () => {
  assert.equal(viewerStatusLabel(derive()), "Ready — 4K");
  assert.equal(
    viewerStatusLabel(derive({ accepted: presentation({ exact: false, tier: null, requestedTier: "1024" }) })),
    "Preparing 4K",
  );
});

test("Grade uses the requested loading resolution and quiet Ready, keeping real failure details", () => {
  const previous = context.state;
  context.state = { ...previous, activeWorkflow: "grade" };
  const preparing = derive({ accepted: null });
  try {
    context.state.zoomMode = "fit";
    context.requestedEdge = 1546;
    assert.equal(viewerStatusLabel(preparing), "Loading fit resolution...");
    context.state.zoomMode = "custom";
    context.requestedEdge = 3984;
    assert.equal(viewerStatusLabel(preparing), "Loading fit resolution...");
    context.requestedEdge = 7968;
    assert.equal(viewerStatusLabel(preparing), "Loading native resolution...");
    context.heldZoom = { intent: { mode: "fit" } };
    assert.equal(viewerStatusLabel(preparing), "Loading fit resolution...");
    assert.equal(viewerStatusLabel(derive()), "Ready");
    assert.equal(viewerStatusLabel(derive({ unavailableReason: "Device lost" })), "Device lost");
    context.heldZoom = null;
    const accepted = presentation({ sessionId: "photo-1", exact: false });
    Object.assign(context.state, { currentView: "hdr", zoomMode: "fit", session: { session_id: "photo-1" },
      denoiseSliderControl: "denoise-amount", acceptedPresentation: accepted });
    const updating = derive({ accepted });
    assert.equal(viewerStatusLabel(updating), "Updating Denoise…");
    context.state.session = { session_id: "photo-2" };
    assert.equal(viewerStatusLabel(updating), "Loading fit resolution...");
  } finally {
    context.state = previous;
    context.heldZoom = null;
  }
});

// Phase 0 item 8: migration behavior for existing preview preferences. A
// stored resolution from a build whose selector offered other options, or a
// corrupted one, must never reach the renderer as a tier; it lands on the
// default instead. This is the function the application shell applies to the
// stored preference before it touches the selector.
test("an unknown or retired preview resolution migrates to the default", () => {
  assert.equal(normalizedPreviewResolution("1024"), "1024");
  assert.equal(normalizedPreviewResolution("2048"), "2048");
  assert.equal(normalizedPreviewResolution("4096"), "4096");
  assert.equal(normalizedPreviewResolution("full"), "full");
  assert.equal(normalizedPreviewResolution("1080"), "1024");
  assert.equal(normalizedPreviewResolution(""), "1024");
  assert.equal(normalizedPreviewResolution(null), "1024");
  assert.equal(normalizedPreviewResolution("FULL"), "1024");
});
