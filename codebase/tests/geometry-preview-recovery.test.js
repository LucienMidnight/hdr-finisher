const assert = require("node:assert/strict");
const vm = require("node:vm");
const { test } = require("node:test");
const { declarations, frontendSource } = require("./frontend-source.js");
const { HDRRenderCoordinator } = require("../frontend/render-coordinator.js");

function fixture() {
  const element = () => ({ style: { display: "block", getPropertyValue: () => "" }, classList: { toggle() {} } });
  const els = Object.fromEntries([
    "previewCanvas", "previewImage", "previewStage", "dropzone", "zoomFit", "zoomActual", "previewDenoiseDetail",
    "previewMicroDetail", "previewMicroHdrDetail", "comparisonCanvas", "comparisonImage", "chromeProofImage",
  ].map(name => [name, element()]));
  const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  Object.assign(els.dropzone, { clientWidth: 800, clientHeight: 600, scrollLeft: 0, scrollTop: 0,
    getBoundingClientRect: () => box(0, 0, 800, 600) });
  els.previewStage.dataset = { primaryLane: "hdr" };
  els.previewCanvas.parentElement = { ...element(), toggleAttribute() {} };
  els.chromeProofImage.style.display = els.previewImage.style.display = "none";
  const geometry = { width: 1400, height: 900 };
  const accepted = { lane: "hdr", sessionId: "photo", exact: true, requestedTier: "full", tier: "full",
    processedLongEdge: 4096, generation: 4, geometrySignature: JSON.stringify(geometry) };
  const state = {
    session: { session_id: "photo", source: { width: 6000, height: 4000 } },
    activeWorkflow: "grade", currentView: "hdr", previewGeneration: { hdr: 4 },
    zoomMode: "custom", zoomPercent: 65, editRevision: 8, acceptedPresentation: accepted,
    adjustments: { shared: { geometry } }, denoise: { enabled: false, controls: {} }, gpuPreparedLane: { hdr: true }, previewUnavailableReason: "",
  };
  let retry;
  const context = vm.createContext({
    state, els, performance: { now: () => 1000 },
    window: { devicePixelRatio: 1, setTimeout: (fn, delay) => { retry = { fn, delay }; }, clearTimeout() {} },
    geometryTransformIsNeutral: () => false,
    geometrySignature: () => JSON.stringify(state.adjustments.shared.geometry),
    sourcePixelFrameDimensions: () => state.adjustments.shared.geometry,
    normalizedPreviewResolution: () => "full", previewTargetLongEdge: () => 6000,
    requiredProcessingLongEdge: () => 4096, perspectiveDraftLongEdge: () => 1600,
    previewCanvasFrameSize: () => state.acceptedPresentation,
    geometryDraftActive: () => false, gpuPreviewEligible: () => true, interactiveScaleDecision: () => ({ coarse: false }),
    updateZoomReadout() {}, syncOverlayPlacement() {}, renderCurrentPreviewSize() {}, renderReadouts() {},
    clearRotateDraftTransformProperties() {}, clearInteractiveStraightenPreview() {}, debounceOverlayAndScopes() {},
    noteViewerPan() {}, pendingCustomZoom: () => null, pendingCustomZoomViewport: () => null,
    currentWholeFrameKey: () => "current", renderViewerStatus() { return context.viewerState(); },
  });
  vm.runInContext(frontendSource("viewport-request.js"), context);
  vm.runInContext('let previewCapacityRecovery = null; const PREVIEW_RESOLUTION_OPTIONS = new Set(["full", "auto"]);\n' + declarations(
    "nativeGeometryViewportActive", "geometryViewportLayout", "nativeGeometryOutputRect", "previewIsVisible",
    "activePreviewElement", "visibleOutputRect", "clearPreviewCapacityRecovery", "schedulePreviewCapacityRecovery",
    "refineZoomView", "holdingNativeDenoisePictureForFit", "fitGeometryRegionIsWholePicture", "regionCoversWholeFrame", "hasMountedWholeBase", "hasValidWholeBase", "currentWholeFrameKey", "applyZoomGeometry", "acceptPreviewGeometry",
    "markPreviewUnavailable", "previewStatusText", "finishFailedGeometryHandoff", "viewerState", "deriveViewerState",
    "presentationCoversView", "installPreviewWatchdog", "stopPreviewWatchdog",
  ), context);
  return { context, els, state, accepted, box, retry: () => retry };
}

test("a fully visible picture only returns viewport bounds when whole coverage is requested", () => {
  const { context, box } = fixture();
  const element = { getBoundingClientRect: () => box(100, 100, 600, 400) };
  assert.equal(context.visibleOutputRect(1200, 800, { element }), null);
  assert.deepEqual({ ...context.visibleOutputRect(1200, 800, { element, includeWhole: true }) },
    { x: 0, y: 0, width: 1200, height: 800 });
  element.getBoundingClientRect = () => box(-100, 0, 1000, 600);
  assert.deepEqual({ ...context.visibleOutputRect(1000, 600, { element }) },
    { x: 100, y: 0, width: 800, height: 600 });
});

test("capacity recovery requests the bounded route at the same reduced edge", async () => {
  const { context, state, retry } = fixture();
  state.acceptedPresentation.processedLongEdge = 2048;
  assert.equal(context.nativeGeometryViewportActive("hdr", 4096), false);
  context.markPreviewUnavailable("Source refused");
  context.renderGpuDraft = async (lane, options) => {
    assert.equal(options.longEdge, 4096);
    assert.equal(options.viewport, true);
    assert.equal(context.nativeGeometryViewportActive(lane, options.longEdge, options.reason === "source-capacity-recovery"), true);
    state.acceptedPresentation.processedLongEdge = options.longEdge;
    return true;
  };
  context.schedulePreviewCapacityRecovery({ retryAfter: 5000 }, "hdr", "photo", 4, "refinement", 4096);
  assert.equal(retry().delay, 4000);
  assert.equal(context.viewerState().status, "unavailable");
  await retry().fn();
  assert.equal(context.viewerState().status, "ready");
  assert.equal(state.previewUnavailableReason, "");
});

test("Fit replaces a partial picture even at the same processing edge", async () => {
  const { context, els, state } = fixture();
  state.zoomMode = "fit";
  els.previewCanvas.hdrFrameRegion = { nativeGeometryViewport: true, frameWidth: 900, frameHeight: 700,
    x: 150, y: 100, width: 600, height: 450 };
  let draws = 0;
  context.renderGpuDraft = async (_lane, { longEdge }) => {
    ++draws;
    assert.equal(longEdge, 4096);
    els.previewCanvas.hdrFrameRegion = null;
    return true;
  };
  assert.equal(context.viewerState().status, "updating");
  await context.refineZoomView(null, 4096, "hdr", "photo");
  assert.equal(draws, 1);
  assert.equal(context.viewerState().status, "ready");
});

function mountPartialPicture(readyBase = false) {
  const { context: c, els, state, box, retry } = fixture();
  const attributes = new Set(["data-region", "data-grain-region"]);
  const canvas = els.previewCanvas;
  const region = { x: 400, y: 230, width: 600, height: 440, frameWidth: 1400, frameHeight: 900,
    nativeGeometryViewport: true };
  Object.assign(canvas, {
    width: readyBase ? 1600 : 1, height: readyBase ? 1029 : 1,
    hdrWholeFrame: readyBase ? { key: "previous-grade", lane: "hdr", sessionId: "photo",
      geometrySignature: c.geometrySignature() } : null,
    hdrFrameRegion: region,
  });
  Object.assign(canvas.parentElement, {
    hasAttribute: name => attributes.has(name),
    removeAttribute: name => attributes.delete(name),
    toggleAttribute(name, present) { if (present) attributes.add(name); else attributes.delete(name); },
    getBoundingClientRect: () => {
      const width = Number.parseFloat(canvas.parentElement.style.width);
      const height = Number.parseFloat(canvas.parentElement.style.height);
      return box(Math.max(0, (800 - width) / 2) - els.dropzone.scrollLeft,
        Math.max(0, (600 - height) / 2) - els.dropzone.scrollTop, width, height);
    },
  });
  canvas.getBoundingClientRect = () => {
    const width = Number.parseFloat(canvas.style.width), height = Number.parseFloat(canvas.style.height);
    return box((800 - width) / 2, (600 - height) / 2, width, height);
  };
  Object.assign(els.previewDenoiseDetail, { width: region.width, height: region.height, hidden: false });
  const noop = () => {};
  Object.assign(c, {
    gpuPreviewEligible: () => true, clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
    MIN_ZOOM_PERCENT: 1, MAX_ZOOM_PERCENT: 400,
    cancelGeometryUnderlayer: noop, clearZoomScopeRefresh: noop, scheduleZoomScopeRefresh: noop,
    scheduleGradeUnderlayer() {}, drawResidentGradeUnderlayer: async () => false, adoptGradeWholePicture: () => false,
    scopePresentationIdentity: noop, previewCanvasFrameSize: () => ({ width: region.frameWidth, height: region.frameHeight }),
  });
  vm.runInContext(frontendSource("zoom-navigation.js") + declarations("syncSharpPatchVisibility", "sharpPatchCoversViewport",
    "adoptCachedCleanGrainPatch", "releaseCleanGrainLayers", "clearDenoiseDetail"), c);
  c.currentWholeFrameKey = () => "current";
  c.updateZoomReadout = c.scheduleNavigationThumbnail = c.scheduleZoomScopeRefresh = c.clearZoomScopeRefresh = noop;
  for (const [axis, size, viewport] of [["scrollLeft", "width", 800], ["scrollTop", "height", 600]]) {
    let position = 0;
    const limit = () => Math.max(0, (Number.parseFloat(els.previewStage.style[size]) || viewport) - viewport);
    Object.defineProperty(els.dropzone, axis, {
      get: () => Math.min(position, limit()), set: value => { position = Math.max(0, Math.min(value, limit())); },
    });
  }
  state.zoomMode = "custom";
  state.zoomPercent = 150;
  c.applyZoomGeometry();
  els.dropzone.scrollLeft = 600;
  els.dropzone.scrollTop = 345;
  return { c, els, state, attributes, canvas, region, retry };
}

test("Navigator tracks the latest point while the edited Fit image catches up", async () => {
  const { c, els, state, canvas, retry } = mountPartialPicture(true);
  state.compareLayout = "single";
  Object.assign(els.dropzone, { scrollWidth: 2100, scrollHeight: 1350 });
  c.denoiseNoiseViewActive = () => false;
  c.denoiseUnderlayerEdge = () => 800;
  c.updateNavigationViewport = () => {};
  let finish;
  c.drawResidentGradeUnderlayer = () => new Promise(resolve => { finish = resolve; });
  c.panFromNavigation(.5, .5);
  assert.equal(els.dropzone.scrollLeft, 650, "the current patch can move immediately");
  assert.equal(c.pendingCustomZoom(), null);
  c.panFromNavigation(.8, .8);
  const waiting = retry().fn();
  c.panFromNavigation(.2, .3);
  assert.equal(c.pendingCustomZoom().intent.pan.x, .2);
  assert.equal(els.dropzone.scrollLeft, 650);
  assert.equal(els.previewDenoiseDetail.hidden, false);
  canvas.hdrWholeFrame.key = "current";
  finish(true);
  await waiting;
  assert.equal(c.pendingCustomZoom(), null);
  assert.equal(els.dropzone.scrollLeft, 20);
  assert.equal(els.dropzone.scrollTop, 105);
  assert.equal(els.previewDenoiseDetail.hidden, true);
  c.panFromNavigation(.8, .5);
  assert.equal(els.dropzone.scrollLeft, 1280, "the matching base covers the next move");
  assert.equal(c.pendingCustomZoom(), null);
});

test("a pending Navigator move cannot scroll a different picture", async () => {
  const { c, els, state, retry } = mountPartialPicture(true);
  state.compareLayout = "single";
  Object.assign(els.dropzone, { scrollWidth: 2100, scrollHeight: 1350 });
  c.denoiseNoiseViewActive = () => false;
  c.denoiseUnderlayerEdge = () => 800;
  c.updateNavigationViewport = () => {};
  let finish;
  c.drawResidentGradeUnderlayer = () => new Promise(resolve => { finish = resolve; });
  c.panFromNavigation(.2, .3);
  const waiting = retry().fn();
  state.session = { session_id: "replacement" };
  finish(true);
  await waiting;
  assert.equal(els.dropzone.scrollLeft, 600);
  assert.equal(els.dropzone.scrollTop, 345);
  assert.equal(c.pendingCustomZoom(), null);
});

test("Fit waits for the new grade and a failed GPU and CPU render return to the intact zoom", async () => {
  for (const validBase of [true, false]) {
    const { c, els, state, canvas, region, retry } = mountPartialPicture(validBase);
    const mountedWidth = canvas.parentElement.style.width;
    state.previewScheduler = { interacting: true, cancel() {} };
    c.setZoomMode("fit");
    assert.equal(state.zoomMode, "custom", "the old layout still owns the viewer");
    assert.equal(c.holdingNativeDenoisePictureForFit(), true);
    assert.equal(canvas.parentElement.style.width, mountedWidth);
    assert.equal(els.dropzone.scrollLeft, 600);
    assert.equal(els.previewDenoiseDetail.hidden, false);

    let attempts = 0;
    c.renderGpuDraft = async (_lane, options) => {
      attempts++;
      assert.equal(options.viewport, false);
      assert.equal(canvas.hdrFrameRegion, region);
      if (!validBase) throw new Error("injected render failure");
      return false;
    };
    c.denoiseUnderlayerEdge = () => 1500;
    c.renderPreviewForLane = async (_lane, _display, edge, options) => {
      attempts++;
      assert.equal(edge, 1500);
      assert.equal(options.denoiseFallback, true);
      assert.equal(els.previewDenoiseDetail.hidden, false);
      return false;
    };
    await retry().fn();
    assert.equal(attempts, 2);
    assert.equal(state.zoomMode, "custom");
    assert.equal(state.zoomPercent, 150);
    assert.equal(c.holdingNativeDenoisePictureForFit(), false);
    assert.equal(els.previewDenoiseDetail.hidden, false);
  }
});

test("Fit immediately uses an exact whole picture and clears the sharp overlay", () => {
  const { c, state, canvas, attributes } = mountPartialPicture(true);
  c.currentWholeFrameKey = () => "current";
  canvas.hdrWholeFrame.key = "current";
  c.setZoomMode("fit");
  assert.equal(c.holdingNativeDenoisePictureForFit(), false);
  assert.equal(state.zoomMode, "fit");
  assert.equal(canvas.hdrFrameRegion, null);
  assert.equal(attributes.has("data-grain-region"), false);
  assert.equal(attributes.has("data-region"), false);
});

test("custom zoom-out coalesces steps and keeps the old layout until there is a matching whole picture", async () => {
  const { c, els, state, canvas, retry } = mountPartialPicture();
  const mountedWidth = canvas.parentElement.style.width;
  let now = 1000;
  c.performance.now = () => now;
  c.setCustomZoom(55, { clientX: 400, clientY: 300 }, { continuous: true });
  const timer = retry();
  now += 100;
  c.setCustomZoom(50, { clientX: 400, clientY: 300 }, { continuous: true });
  assert.equal(timer, retry(), "later steps share a single whole-picture request");
  assert.equal(state.zoomPercent, 150);
  assert.equal(canvas.parentElement.style.width, mountedWidth);
  assert.equal(els.previewDenoiseDetail.hidden, false);
  c.denoiseUnderlayerEdge = () => 1500;
  state.gpuPreview = { needsColdCleanGrainReduction: () => true };
  let attempts = 0;
  c.drawResidentGradeUnderlayer = async () => false;
  c.renderGpuDraft = async () => {
    attempts++;
    canvas.width = 1500;
    canvas.height = 964;
    canvas.hdrWholeFrame = { key: "current", lane: "hdr", sessionId: "photo",
      geometrySignature: c.geometrySignature() };
    return true;
  };
  now += 100;
  await timer.fn();
  assert.equal(attempts, 0, "cold Clean Grain work waits for the wheel quiet window");
  assert.equal(retry().delay, 100);
  now += 100;
  await retry().fn();
  assert.equal(attempts, 1);
  assert.notEqual(canvas.parentElement.style.width, mountedWidth);
  assert.equal(state.zoomPercent, 50);
  assert.equal(els.previewDenoiseDetail.hidden, true);
});

test("zoom-out above Fit only waits once the current patch cannot cover the next view", async () => {
  const { c, els, state, canvas, region, retry } = mountPartialPicture(true);
  Object.assign(region, { gradeKey: "current", x: 375, y: 210, width: 650, height: 480 });
  c.scheduleZoomRefinement = () => {};
  assert.equal(c.sharpPatchCoversViewport(region), true);
  c.setCustomZoom(145);
  assert.equal(state.zoomPercent, 145, "a small covered adjustment still moves immediately");
  assert.equal(c.pendingCustomZoom(), null);
  const before = [canvas.parentElement.style.width, els.dropzone.scrollLeft, els.dropzone.scrollTop];
  c.setCustomZoom(90);
  assert.ok(90 > state.fitZoomPercent);
  assert.equal(c.pendingCustomZoom()?.intent.percent, 90);
  assert.equal(state.zoomPercent, 145);
  assert.deepEqual([canvas.parentElement.style.width, els.dropzone.scrollLeft, els.dropzone.scrollTop], before);
  assert.equal(els.previewDenoiseDetail.hidden, false);
  assert.equal(canvas.hdrWholeFrame.key, "previous-grade");
  c.denoiseUnderlayerEdge = () => 1500;
  c.drawResidentGradeUnderlayer = async () => { canvas.hdrWholeFrame.key = "current"; return true; };
  await retry().fn();
  assert.equal(state.zoomPercent, 90);
  assert.equal(els.previewDenoiseDetail.hidden, true, "the current whole picture is now safe to uncover");
});

function mountHighIsoZoom(readyBase) {
  const viewer = mountPartialPicture(readyBase);
  const { c, state, canvas, region } = viewer;
  Object.assign(region, { gradeKey: "current", x: 375, y: 210, width: 650, height: 480 });
  if (canvas.hdrWholeFrame) canvas.hdrWholeFrame.presentation = { grainRoute: { method: "high_iso" } };
  state.denoise = { enabled: true, controls: { method: "high_iso" } };
  c.gradeGrainGpuEnabled = () => true;
  c.highIsoSourceOptions = () => ({});
  c.denoiseUnderlayerEdge = () => 1500;
  c.gpuFrameSizeAt = () => ({ width: 1500, height: 1000 });
  c.scheduleZoomRefinement = () => {};
  return viewer;
}

test("High ISO zoom-out reuses resident Fit terms and keeps the updated denoised picture under later zooms", async () => {
  const { c, els, state, canvas, retry } = mountHighIsoZoom(true);
  state.gpuPreview = { matchingHighIsoPicture: () => ({
    hasFit: (width, height) => width === 1500 && height === 1000,
  }) };
  let draws = 0;
  c.renderGpuDraft = async (_lane, options) => {
    draws++;
    assert.equal(options.residentHighIsoFit, true);
    assert.equal(options.viewport, false);
    assert.equal(els.previewDenoiseDetail.hidden, false);
    canvas.hdrWholeFrame.key = "current";
    return true;
  };
  c.setCustomZoom(90, null, { continuous: true });
  assert.equal(state.zoomPercent, 150);
  await retry().fn();
  assert.equal(state.zoomPercent, 90);
  assert.equal(els.previewDenoiseDetail.hidden, true, "the current denoised Fit is visible outside the patch");
  c.setCustomZoom(80, null, { continuous: true });
  assert.equal(state.zoomPercent, 80);
  assert.equal(c.pendingCustomZoom(), null);
  assert.equal(draws, 1);
});

test("High ISO zoom-out without Fit keeps the old view and renders only the latest destination region", async () => {
  const { c, els, state, canvas, retry } = mountHighIsoZoom(false);
  c.gpuFrameSizeAt = () => null;
  state.gpuPreview = { matchingHighIsoPicture: () => ({
    hasFit: () => assert.fail("a Fit picture cannot match unknown dimensions"),
  }) };
  let now = 1000;
  c.performance.now = () => now;
  c.renderGpuDraft = () => assert.fail("wait for wheel motion to settle");
  c.setCustomZoom(90, null, { continuous: true });
  const mounted = [els.dropzone.scrollLeft, els.dropzone.scrollTop];
  now += 100;
  c.setCustomZoom(80, null, { continuous: true });
  assert.equal(state.zoomPercent, 150);
  assert.deepEqual([els.dropzone.scrollLeft, els.dropzone.scrollTop], mounted);
  assert.equal(els.previewDenoiseDetail.hidden, false);
  await retry().fn();
  assert.equal(retry().delay, 200);
  now += 200;
  c.renderGpuDraft = async (_lane, options) => {
    assert.equal(options.viewport, true);
    const destination = options.heldZoomViewport;
    assert.equal(destination.percent, 80);
    const { frameWidth: width, frameHeight: height } = canvas.hdrFrameRegion;
    const visible = destination.measure({ width, height });
    assert.ok(visible.width > canvas.hdrFrameRegion.width);
    assert.equal(state.zoomPercent, 150);
    Object.assign(canvas.hdrFrameRegion, visible);
    destination.mount();
    assert.equal(options.isCurrent(), true);
    return true;
  };
  await retry().fn();
  assert.equal(c.pendingCustomZoom(), null);
  assert.equal(state.zoomPercent, 80);
  assert.equal(c.sharpPatchCoversViewport(canvas.hdrFrameRegion), true);
  assert.equal(canvas.hdrWholeFrame, null);
});

test("cold Clean Grain stays native on a wider zoom and mounts only the latest covered crop", async () => {
  const { c, state, canvas, retry } = mountHighIsoZoom(false);
  Object.assign(state, { compareLayout: "single", previewResolutionOverride: false });
  state.denoise.controls.method = "clean_grain";
  state.gpuPreview = { needsColdCleanGrainReduction: () => true };
  c.liveGradeGrainSelected = () => true;
  c.requiredProcessingLongEdge = () => 1400;
  let now = 1000;
  c.performance.now = () => now;
  const draws = [];
  c.renderGpuDraft = async (_lane, options) => {
    const destination = options.heldZoomViewport;
    draws.push([options.longEdge, destination?.percent]);
    if (!destination) return false;
    const visible = destination.measure({ width: 1400, height: 900 });
    Object.assign(canvas.hdrFrameRegion, visible);
    destination.mount();
    return true;
  };
  c.setCustomZoom(115, null, { continuous: true });
  c.setCustomZoom(105, null, { continuous: true });
  assert.equal(state.zoomPercent, 150);
  now += 250;
  await retry().fn();
  assert.deepEqual(draws, [[1400, 105]]);
  assert.equal(state.zoomPercent, 105);
  assert.equal(c.sharpPatchCoversViewport(canvas.hdrFrameRegion), true);
  assert.equal(canvas.hdrWholeFrame, null);
  assert.equal(c.pendingCustomZoom(), null);
});

test("cold Clean Grain keeps the native grade until intermediate detail replaces the pre-enable view", async () => {
  const { c, state, canvas, retry } = mountHighIsoZoom(true);
  Object.assign(state, { compareLayout: "single", previewResolutionOverride: false });
  state.denoise.controls.method = "clean_grain";
  state.gpuPreview = { needsColdCleanGrainReduction: () => true };
  c.liveGradeGrainSelected = () => true;
  c.requiredProcessingLongEdge = () => Math.round(1400 * state.zoomPercent / 100);
  const draws = [];
  c.renderGpuDraft = async (_lane, options) => {
    const destination = options.heldZoomViewport;
    draws.push([options.longEdge, state.zoomPercent, destination?.percent]);
    destination.mount();
    return true;
  };
  c.setCustomZoom(80);
  assert.equal(state.zoomPercent, 150);
  await retry().fn();
  assert.deepEqual(draws, [[1120, 150, 80]]);
  assert.equal(state.zoomPercent, 80);
  assert.equal(c.hasValidWholeBase(canvas, "hdr"), false);
});

test("a refused Clean Grain destination keeps the original whole-picture fallback", async () => {
  const { c, state, canvas, retry } = mountHighIsoZoom(false);
  Object.assign(state, { compareLayout: "single", previewResolutionOverride: false });
  state.denoise.controls.method = "clean_grain";
  state.gpuPreview = { needsColdCleanGrainReduction: () => true };
  c.liveGradeGrainSelected = () => true;
  c.requiredProcessingLongEdge = () => 1400;
  const draws = [];
  c.renderGpuDraft = async (_lane, options) => {
    draws.push([options.viewport, state.zoomPercent]);
    if (options.viewport) return false;
    Object.assign(canvas, {width: 800, height: 500, hdrWholeFrame: {
      lane: "hdr", sessionId: "photo", key: "current", geometrySignature: c.geometrySignature(),
    }});
    return true;
  };
  c.setCustomZoom(105);
  await retry().fn();
  assert.deepEqual(draws, [[true, 150], [false, 150]]);
  assert.equal(state.zoomPercent, 105);
});

test("cold High ISO zoom can use the same photo's complete old Fit without accepting it as exact", () => {
  const { c, els, state, canvas } = mountHighIsoZoom(true);
  const previousFit = canvas.hdrWholeFrame;
  c.setCustomZoom(90, null, { continuous: true });
  assert.equal(state.zoomPercent, 90);
  assert.equal(c.pendingCustomZoom(), null);
  assert.equal(els.previewDenoiseDetail.hidden, true, "the complete prior picture covers the wider view");
  assert.equal(canvas.hdrWholeFrame, previousFit);
  assert.equal(c.hasValidWholeBase(canvas, "hdr"), false, "the old recipe is still not an exact Fit");
});

for (const method of ["high_iso", "clean_grain"]) {
  for (const incomplete of ["other photo", "missing tiles", "other lane", "old geometry"]) {
    test(`cold ${method} zoom cannot uncover a base from ${incomplete}`, () => {
      for (const fit of [false, true]) {
        const { c, state, canvas, els } = mountHighIsoZoom(true);
        state.denoise.controls.method = method;
        canvas.hdrWholeFrame.presentation.grainRoute.method = method;
        state.gpuPreview = { needsColdCleanGrainReduction: () => method === "clean_grain" };
        if (incomplete === "other photo") canvas.hdrWholeFrame.sessionId = "other-photo";
        if (incomplete === "other lane") canvas.hdrWholeFrame.lane = "sdr";
        if (incomplete === "old geometry") canvas.hdrWholeFrame.geometrySignature = "old crop";
        if (incomplete === "missing tiles") canvas.hdrMissingPreviewTiles = { missing: [{x:0,y:0,width:100,height:100}] };
        if (fit) c.setZoomMode("fit");
        else c.setCustomZoom(80, null, { continuous: true });
        assert.equal(state.zoomPercent, 150);
        assert.equal(els.previewDenoiseDetail.hidden, false);
        assert.equal(c.pendingCustomZoom().intent.mode, fit ? "fit" : "custom");
        if (!fit) assert.equal(c.pendingCustomZoom().intent.percent, 80);
      }
    });
  }
}

test("High ISO builds cold Fit only when the wheel settles at Fit", async () => {
  const { c, state, canvas, retry } = mountHighIsoZoom(false);
  let now = 1000;
  c.performance.now = () => now;
  const draws = [];
  c.renderGpuDraft = async (_lane, options) => {
    draws.push(options);
    Object.assign(canvas, { width: 1200, height: 800, hdrWholeFrame: {
      key: "current", lane: "hdr", sessionId: "photo", geometrySignature: c.geometrySignature(),
      presentation: { grainRoute: { method: "high_iso" } },
    }});
    return true;
  };
  c.setCustomZoom(90, null, { continuous: true });
  c.setZoomMode("fit", { continuous: true });
  assert.equal(state.zoomPercent, 150);
  await retry().fn();
  assert.equal(retry().delay, 200);
  assert.deepEqual(draws, []);
  now += 200;
  await retry().fn();
  assert.equal(state.zoomMode, "fit");
  assert.equal(draws.length, 1);
  assert.equal(draws[0].viewport, false);
});

for (const explicit of [false, true]) {
  test(`wheel momentum stops at Fit during a hold${explicit ? ", but an explicit smaller zoom wins" : " and after it finishes"}`, async () => {
    const { c, state, canvas, retry } = mountPartialPicture(true);
    const fit = state.fitZoomPercent;
    let now = 1000;
    c.performance.now = () => now;
    c.WheelEvent = { DOM_DELTA_LINE: 1, DOM_DELTA_PAGE: 2 };
    c.requestAnimationFrame = fn => fn();
    c.scheduleZoomRefinement = () => {};
    const roll = deltaY => c.handleViewerWheel({ clientX: 400, clientY: 300, deltaY, deltaMode: 0, preventDefault() {} });
    roll(550);
    const timer = retry();
    assert.equal(c.pendingCustomZoom()?.intent.mode, "fit");
    assert.equal(state.zoomPercent, 150);
    let publish;
    c.denoiseUnderlayerEdge = () => 1500;
    c.drawResidentGradeUnderlayer = () => new Promise(resolve => { publish = resolve; });
    for (let i = 0; i < 10; i++) { now += 50; roll(60); }
    assert.equal(c.pendingCustomZoom()?.intent.mode, "fit");
    const draw = timer.fn();
    assert.equal(typeof publish, "function", "warm resident Fit starts immediately without waiting for wheel momentum");
    if (explicit) { c.setCustomZoom(40); now += 50; roll(60); }
    canvas.hdrWholeFrame.key = "current";
    publish(true);
    await draw;
    assert.equal(state.zoomPercent, explicit ? 40 : fit);
    assert.equal(state.zoomMode, explicit ? "custom" : "fit");
    roll(60);
    assert.equal(state.zoomPercent, explicit ? 40 : fit, "late momentum does not move the newly revealed picture");
    now += 250;
    roll(60);
    assert.ok(state.zoomPercent < (explicit ? 40 : fit), "a new wheel gesture is allowed to zoom out");
  });
}

test("warm resident Fit underlayer runs immediately during continuous wheel zoom without stalling", async () => {
  const { c, state, canvas, retry } = mountPartialPicture(true);
  let now = 1000, residentCalls = 0, completeResident;
  c.performance.now = () => now;
  c.denoiseUnderlayerEdge = () => 1500;
  c.scheduleZoomRefinement = () => {};
  const cancellations = [];
  state.renderCoordinator = { cancelLane: (_lane, reason) => cancellations.push(reason) };
  c.drawResidentGradeUnderlayer = () => {
    residentCalls++;
    return new Promise(resolve => { completeResident = resolve; });
  };
  c.renderGpuDraft = () => assert.fail("A warm resident underlayer must not fall through to cold render");
  c.setZoomMode("fit", { continuous: true });
  const running = retry().fn();
  assert.equal(residentCalls, 1, "warm resident Fit starts immediately without waiting 200 ms for wheel quiet");
  now += 16;
  c.setZoomMode("fit", { continuous: true });
  assert.notEqual(cancellations.at(-1), "superseded-by-zoom", "continuing wheel ticks do not cancel the warm resident draw");
  canvas.hdrWholeFrame.key = "current";
  completeResident(true);
  await running;
  assert.equal(state.zoomMode, "fit");
  assert.equal(c.pendingCustomZoom(), null);
});

test("warm Fit GPU render runs immediately even when resident underlayer misses (e.g. Clean Grain Fit or new Texture)", async () => {
  const { c, state, canvas, retry } = mountPartialPicture(true);
  let now = 1000, gpuCalls = 0, completeGpu;
  c.performance.now = () => now;
  c.denoiseUnderlayerEdge = () => 972;
  c.scheduleZoomRefinement = () => {};
  state.gpuPreview = { needsColdCleanGrainReduction: () => false };
  const cancellations = [];
  state.renderCoordinator = { cancelLane: (_lane, reason) => cancellations.push(reason) };
  c.drawResidentGradeUnderlayer = async () => false;
  c.renderGpuDraft = () => {
    gpuCalls++;
    return new Promise(resolve => { completeGpu = resolve; });
  };
  c.setZoomMode("fit", { continuous: true });
  const running = retry().fn();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(gpuCalls, 1, "warm Fit runs immediately instead of stalling 200 ms per wheel tick");
  now += 16;
  c.setZoomMode("fit", { continuous: true });
  assert.notEqual(cancellations.at(-1), "superseded-by-zoom", "continuing wheel ticks do not cancel warm Fit");
  canvas.hdrWholeFrame.key = "current";
  completeGpu(true);
  await running;
  assert.equal(state.zoomMode, "fit");
  assert.equal(c.pendingCustomZoom(), null);
});

test("cold Clean Grain Fit moves zoom immediately (both custom and Fit) when a covering Fit base is already mounted", () => {
  const { c, state, els } = mountPartialPicture(true);
  let refined = null;
  c.denoiseUnderlayerEdge = () => 972;
  c.scheduleZoomRefinement = options => { refined = options; };
  state.gpuPreview = { needsColdCleanGrainReduction: () => true };
  c.setCustomZoom(80, { clientX: 400, clientY: 300 }, { continuous: true });
  assert.equal(state.zoomMode, "custom");
  assert.equal(state.zoomPercent, 80, "custom zoom-out above Fit must not revert back to 150%");
  assert.equal(c.pendingCustomZoom(), null);
  assert.equal(els.previewDenoiseDetail.hidden, true, "uncovered stale sharp patch hides cleanly over the Fit base");
  assert.equal(refined?.continuous, true);
  refined = null;
  c.setZoomMode("fit", { continuous: true });
  assert.equal(state.zoomMode, "fit", "zoom must never stick waiting for a cold Clean Grain Fit rebuild");
  assert.equal(c.pendingCustomZoom(), null);
  assert.equal(refined?.continuous, true);
});


test("resumed wheel motion cancels a cold Fit handoff and keeps the covered picture when no Fit base is mounted", async () => {
  const { c, state, canvas, retry } = mountPartialPicture(false);
  let now = 1000, completeFirst, draws = 0;
  c.performance.now = () => now;
  c.denoiseUnderlayerEdge = () => 1500;
  c.scheduleZoomRefinement = () => {};
  state.gpuPreview = { needsColdCleanGrainReduction: () => true };
  const cancellations = [];
  state.renderCoordinator = { cancelLane: (_lane, reason) => cancellations.push(reason) };
  c.drawResidentGradeUnderlayer = async () => false;
  c.renderGpuDraft = () => {
    if (++draws === 1) return new Promise(resolve => { completeFirst = resolve; });
    canvas.width = 1500;
    canvas.height = 964;
    canvas.hdrWholeFrame = { key: "current", lane: "hdr", sessionId: "photo",
      geometrySignature: c.geometrySignature() };
    return true;
  };
  c.renderPreviewForLane = () => assert.fail("A cancelled cold handoff must not start a CPU fallback");
  c.setZoomMode("fit", { continuous: true });
  await retry().fn();
  assert.equal(draws, 0, "cold Fit waits for 200 ms of wheel quiet before starting");
  now += 200;
  const first = retry().fn();
  now += 50;
  c.setZoomMode("fit", { continuous: true });
  assert.equal(cancellations.at(-1), "superseded-by-zoom");
  completeFirst(false);
  await first;
  assert.equal(state.zoomMode, "custom");
  assert.ok(c.pendingCustomZoom());
  await retry().fn();
  assert.equal(draws, 1);
  now += 200;
  await retry().fn();
  assert.equal(draws, 2);
  assert.equal(state.zoomMode, "fit");
});

test("deferred Clean Grain zoom reduction retries on GPU instead of falling back to CPU", async () => {
  const { c, state, canvas, retry } = mountPartialPicture(false);
  let now = 1000, gpuCalls = 0, cpuCalls = 0;
  c.performance.now = () => now;
  c.denoiseUnderlayerEdge = () => 1500;
  c.scheduleZoomRefinement = () => {};
  state.gpuPreview = { needsColdCleanGrainReduction: () => true };
  c.drawResidentGradeUnderlayer = async () => false;
  c.renderGpuDraft = async () => {
    if (++gpuCalls === 1) {
      state.lastGpuDraftRefusal = { reason: "grain-reduction-deferred-during-zoom" };
      return false;
    }
    state.lastGpuDraftRefusal = null;
    canvas.width = 1500;
    canvas.height = 964;
    canvas.hdrWholeFrame = { key: "current", lane: "hdr", sessionId: "photo",
      geometrySignature: c.geometrySignature() };
    return true;
  };
  c.renderPreviewForLane = async () => { cpuCalls++; return true; };
  c.setZoomMode("fit", { continuous: true });
  await retry().fn();
  assert.equal(gpuCalls, 0);
  now += 200;
  await retry().fn();
  assert.equal(gpuCalls, 1);
  assert.equal(cpuCalls, 0, "deferred zoom reduction must never fall back to CPU");
  assert.equal(state.zoomMode, "custom");
  assert.ok(c.pendingCustomZoom());
  now += 200;
  await retry().fn();
  assert.equal(gpuCalls, 2);
  assert.equal(cpuCalls, 0);
  assert.equal(state.zoomMode, "fit");
});

function mountPanViewer() {
  const viewer = mountPartialPicture(true);
  const { c, els, state, region } = viewer;
  c.liveGradeGrainSelected = () => false;
  vm.runInContext(declarations("noteViewerPan"), c);
  const timers = new Set();
  const requests = [];
  const coordinator = state.renderCoordinator = new HDRRenderCoordinator({
    sessionId: "photo", regionRoute: true, canCatchUp: () => false,
    setTimer: fn => { timers.add(fn); return fn; },
    clearTimer: fn => timers.delete(fn),
    dispatch: async request => { requests.push(request); return true; },
  });
  Object.assign(state.acceptedPresentation, { transport: "WebGPU", execution: "tiled" });
  coordinator.noteAccepted(state.acceptedPresentation);
  const scroll = () => [els.dropzone.scrollLeft, els.dropzone.scrollTop];
  const notifyScroll = () => {
    coordinator.noteViewport("hdr", c.visibleOutputRect(region.frameWidth, region.frameHeight));
    c.noteViewerPan();
  };
  const exposeNewTiles = () => { els.dropzone.scrollLeft = 1150; els.dropzone.scrollTop = 620; };
  notifyScroll();
  function assertPanRefinesNewView() {
    assert.deepEqual(scroll(), [1150, 620], "panning does not restore either scroll coordinate");
    assert.equal(requests.length, 0, "scroll moves before a render starts");
    assert.equal(timers.size, 1, "one deferred pan refinement is queued");
    const [run] = timers;
    timers.delete(run);
    run();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].panPass, true);
    assert.deepEqual(requests[0].viewport, { x: 766, y: 413, width: 534, height: 400 });
    assert.deepEqual(scroll(), [1150, 620]);
  }
  return { ...viewer, scroll, notifyScroll, exposeNewTiles, assertPanRefinesNewView };
}

test("an uncovered Grade pan shows the new viewport immediately even with a stale whole picture", () => {
  const { c, region, retry, exposeNewTiles, notifyScroll, assertPanRefinesNewView } = mountPanViewer();
  const pans = [];
  c.window.HDRGradeGesture = { pan: covered => pans.push(covered) };
  const hold = c.holdZoomForWholePicture;
  let holds = 0;
  c.holdZoomForWholePicture = intent => { holds++; return hold(intent); };
  assert.equal(c.zoomNeedsWholePicture("hdr"), true);
  exposeNewTiles();
  assert.equal(c.sharpPatchCoversViewport(region), false);
  notifyScroll();
  notifyScroll();
  assert.deepEqual(pans, [false], "records the move once, even if the scroll event repeats");
  assert.equal(holds, 0);
  assert.equal(retry(), undefined, "panning does not request a whole picture for zoom");
  assertPanRefinesNewView();
});

for (const base of ["previous-grade", "current"]) {
  test(`a Clean Grain pan with a ${base} base has one owner for coverage and detail`, async () => {
    const { c, state, canvas, exposeNewTiles, notifyScroll, retry } = mountPanViewer();
    canvas.hdrWholeFrame.key = base;
    c.liveGradeGrainSelected = () => true;
    state.denoise = { controls: { method: "clean_grain" } };
    const bases = [];
    c.scheduleGradeUnderlayer = (lane, options) => bases.push([lane, options.pan]);
    exposeNewTiles();
    notifyScroll();
    assert.deepEqual(bases, [["hdr", true]]);
    assert.equal(state.renderCoordinator.panPending("hdr"), false);
    let draws = 0;
    c.gpuFrameSizeAt = () => ({ width: 1400, height: 900 });
    c.refineZoomView = async () => { draws++; return true; };
    await retry().fn();
    assert.equal(draws, 1);
  });
}

test("an uncovered Grade pan still refines when no tiled frame is available to reuse", async () => {
  const { c, state, region, retry, scroll, exposeNewTiles, notifyScroll } = mountPanViewer();
  state.renderCoordinator.noteAccepted({ ...state.acceptedPresentation, execution: "direct" });
  c.gpuFrameSizeAt = () => ({ width: region.frameWidth, height: region.frameHeight });
  const draws = [];
  c.renderGpuDraft = async (lane, options) => {
    draws.push({ lane, edge: options.longEdge, viewport: c.zoomRefinementViewport(options.longEdge) });
    return true;
  };
  exposeNewTiles();
  notifyScroll();
  assert.deepEqual(scroll(), [1150, 620]);
  assert.equal(draws.length, 0);
  await retry().fn();
  assert.equal(draws.length, 1);
  assert.equal(draws[0].lane, "hdr");
  assert.equal(draws[0].edge, state.acceptedPresentation.processedLongEdge);
  assert.deepEqual({ ...draws[0].viewport }, { x: 766, y: 413, width: 534, height: 401 });
});

for (const mode of ["fit", "custom"]) {
  test(`panning supersedes a held ${mode} zoom without replaying its layout`, async () => {
    const { c, state, canvas, retry, scroll, exposeNewTiles, notifyScroll, assertPanRefinesNewView } = mountPanViewer();
    let finishDraw;
    let isCurrent;
    c.denoiseUnderlayerEdge = () => 1500;
    c.drawResidentGradeUnderlayer = (_lane, _edge, _generation, current) => {
      isCurrent = current;
      return new Promise(resolve => { finishDraw = resolve; });
    };
    if (mode === "fit") c.setZoomMode("fit");
    else c.setCustomZoom(50);
    notifyScroll();
    const rendering = retry().fn();
    assert.equal(isCurrent(), true, "unchanged scroll leaves the pending zoom intact");

    exposeNewTiles();
    assert.deepEqual(scroll(), [1150, 620]);
    if (mode === "custom") notifyScroll();
    // Also cover a render that finishes before the browser delivers the scroll event.
    assert.equal(isCurrent(), false, "the whole-picture request no longer owns the viewport");
    canvas.hdrWholeFrame.key = "current";
    finishDraw(true);
    await rendering;
    if (mode === "fit") notifyScroll();
    assert.equal(state.zoomMode, "custom");
    assert.equal(state.zoomPercent, 150);
    assertPanRefinesNewView();
  });
}

test("a whole picture drawn while the native view was held becomes exact after Fit is applied", () => {
  const { context: c, els, state } = fixture();
  state.zoomMode = "fit";
  c.currentWholeFrameKey = () => "same look";
  const canvas = els.previewCanvas;
  canvas.hdrWholeFrame = { key: "same look", edge: 4096, sessionId: "photo", lane: "hdr",
    geometrySignature: c.geometrySignature(), presentation: {
      generation: 4, sourceSerial: 8, execution: "direct", width: 4096, height: 2653,
    } };
  canvas.width = 4096;
  canvas.height = 2653;
  state.acceptedPresentation = { lane: "hdr", generation: 4, processedLongEdge: 4096, sourceSerial: 8, exact: false };
  let adopts = 0;
  c.acceptPresentation = () => { state.acceptedPresentation.exact = true; adopts++; };
  vm.runInContext(declarations("adoptGradeWholePicture"), c);
  assert.equal(c.adoptGradeWholePicture("hdr"), true);
  assert.equal(c.adoptGradeWholePicture("hdr"), true);
  assert.equal(adopts, 1);
});

test("returning to a matching, already accepted picture clears Unavailable without a redraw", () => {
  const { context, state, accepted } = fixture();
  accepted.processedLongEdge = 5634;
  context.markPreviewUnavailable("Source refused");
  assert.equal(context.viewerState().status, "unavailable");
  context.requiredProcessingLongEdge = () => 5634;
  assert.equal(context.viewerState().status, "ready");
  assert.equal(state.previewUnavailableReason, "");
  assert.equal(state.acceptedPresentation, accepted);
});

test("Unavailable stays until an exact picture matches the current tier, lane, generation, geometry and edge", () => {
  const { context, state, accepted } = fixture();
  state.zoomPercent = 100;
  for (const mismatch of [{ requestedTier: "auto" }, { requestedTier: "display" }, { lane: "sdr" },
    { exact: false }, { generation: 3 }, { geometrySignature: "{}" }, { processedLongEdge: 3900 }]) {
    state.acceptedPresentation = { ...accepted, ...mismatch };
    context.markPreviewUnavailable("Source refused");
    assert.equal(context.viewerState().status, "unavailable", JSON.stringify(mismatch));
  }
  state.previewResolutionOverride = false;
  state.acceptedPresentation = accepted;
  assert.equal(context.viewerState().status, "unavailable");
  state.acceptedPresentation = { ...accepted, requestedTier: "display" };
  assert.equal(context.viewerState().status, "ready");
});

test("pending Before/After measures the right and lower After panes even on HDR", () => {
  const { context, els, state } = fixture();
  state.zoomPercent = 100;
  state.geometryPresentationPending = true;
  state.compareMode = "before";
  els.previewStage.dataset.primaryLane = "sdr";
  state.compareLayout = "side-horizontal";
  els.dropzone.scrollLeft = 1200;
  const horizontal = context.nativeGeometryOutputRect({ width: 1400, height: 900 });
  assert.equal(horizontal?.x, 0);
  assert.equal(horizontal?.width, 600);
  state.compareLayout = "side-vertical";
  els.dropzone.scrollLeft = 200;
  els.dropzone.scrollTop = 700;
  const vertical = context.nativeGeometryOutputRect({ width: 1400, height: 900 });
  assert.equal(vertical?.y, 0);
  assert.equal(vertical?.height, 400);
});

test("an offscreen After pane skips drawing and resumes the same bounded request when scrolled into view", async () => {
  const { context, els, state } = fixture();
  state.compareLayout = "side-horizontal";
  state.geometryPresentationPending = true;
  state.gpuPreview = {};
  state.denoiseRuntime = {};
  state.gpuDraftRefusals = {};
  els.previewStage.dataset.primaryLane = "sdr";
  const frame = { width: 1400, height: 900 };
  const calls = [];
  Object.assign(context, {
    gpuPreviewEligible: () => true, cancelGeometryUnderlayer() {}, gradeSourceIdentity: () => "source",
    nativeDenoiseViewport: () => false, liveGradeGrainSelected: () => false, denoiseNoiseViewActive: () => false,
    gpuLumaMaskOverlayOptions: () => null, projectReferenceWhiteNits: () => 203, gpuFrameSizeAt: () => frame,
    renderGpuDraft: async (lane, options) => { calls.push([lane, options]); return true; },
  });
  vm.runInContext(declarations("resumeOffscreenGeometryPreview", "renderGpuDraftForView", "transientGpuRefusal"), context);
  const request = { longEdge: 4096, tier: "refinement", viewport: true, reason: "source-capacity-recovery" };
  assert.equal(await context.renderGpuDraftForView("hdr", request), false);
  assert.equal(state.previewUnavailableReason, "");
  assert.equal(context.transientGpuRefusal(), true);
  assert.equal(context.resumeOffscreenGeometryPreview("hdr"), true);
  assert.equal(calls.length, 0);
  els.dropzone.scrollLeft = 700;
  assert.equal(context.resumeOffscreenGeometryPreview("hdr"), true);
  assert.equal(context.resumeOffscreenGeometryPreview("hdr"), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "hdr");
  assert.deepEqual({ ...calls[0][1] }, { ...request, preservePicture: undefined });

  els.dropzone.scrollLeft = 0;
  assert.equal(await context.renderGpuDraftForView("hdr", request), false);
  state.previewGeneration.hdr++;
  els.dropzone.scrollLeft = 700;
  assert.equal(context.resumeOffscreenGeometryPreview("hdr"), false);
  assert.equal(calls.length, 1);
  delete els.previewStage;
  els.dropzone.scrollLeft = 0;
  assert.equal(context.nativeGeometryOutputRect(frame)?.width, Math.ceil(800 / .65));
});

test("the GPU handover measures the mounted CPU image instead of the hidden canvas", () => {
  const { context, els, state, accepted, box } = fixture();
  state.zoomPercent = 100;
  state.zoomReferenceFrame = { geometrySignature: accepted.geometrySignature };
  els.previewCanvas.style.display = "none";
  els.previewCanvas.getBoundingClientRect = () => box(0, 0, 0, 0);
  els.previewImage.style.display = "block";
  els.previewImage.getBoundingClientRect = () => box(-325, -70, 1400, 900);
  const visible = context.nativeGeometryOutputRect({ width: 1400, height: 900 });
  assert.equal(visible?.x, 325);
  assert.equal(visible?.y, 70);
  assert.equal(visible?.width, 800);
});

test("a refused tall crop keeps the wide picture's layout until replacement pixels arrive", () => {
  const { context, els, state, accepted } = fixture();
  Object.assign(accepted, { width: 1400, height: 900 });
  state.zoomMode = "fit";
  context.acceptPreviewGeometry(1400, 900, 4096);
  const dimensions = () => [els.previewCanvas.style.width, els.previewCanvas.style.height];
  const wide = dimensions();
  state.adjustments.shared.geometry = { width: 500, height: 1000 };
  state.geometryPresentationPending = true;
  context.markPreviewUnavailable("Source refused");
  assert.equal(state.geometryPresentationPending, false);
  assert.deepEqual(dimensions(), wide);
  context.acceptPreviewGeometry(500, 1000, 4096);
  assert.deepEqual(dimensions(), ["300px", "600px"]);
});

test("Fit rebuild cannot swallow a new 100% click, zoom drag, or uncovered navigator pan", async () => {
  const { c, els, state, region, retry } = mountPartialPicture(true);
  const requested = [];
  state.denoise = { controls: { method: "clean_grain" } };
  let finishFit;
  c.scheduleZoomRefinement = () => requested.push([state.zoomMode, state.zoomPercent, els.dropzone.scrollLeft]);
  c.denoiseUnderlayerEdge = () => 1500;
  c.renderGpuDraft = () => new Promise(resolve => { finishFit = resolve; });
  c.renderPreviewForLane = async () => { assert.fail("obsolete Fit must not fall back to CPU"); };
  c.setZoomMode("fit");
  const rebuild = retry().fn();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(finishFit);
  c.setZoomMode("actual");
  assert.equal(state.zoomPercent, 150, "the mounted patch cannot cover 100% with the old base");
  assert.equal(c.pendingCustomZoom()?.intent.percent, 100, "the explicit click replaces Fit");
  c.requestAnimationFrame = fn => fn();
  c.queueContinuousZoom(180);
  assert.equal(state.zoomPercent, 180);
  vm.runInContext(declarations("noteViewerPan"), c);
  c.liveGradeGrainSelected = () => true;
  c.state.renderCoordinator = { notePan: () => false, cancelPan() {}, cancelLane() {} };
  els.dropzone.scrollLeft = els.dropzone.scrollWidth = 1700;
  assert.equal(c.sharpPatchCoversViewport(region), false);
  c.rememberZoomScroll();
  els.dropzone.scrollLeft = 1300;
  c.noteViewerPan();
  assert.equal(els.dropzone.scrollLeft, 1300, "a pan onto the previous edit moves immediately");
  assert.equal(c.pendingCustomZoom(), null);
  assert.equal(requested.length, 2, "an uncovered pan needs an owner even if the tile scheduler declines");
  els.dropzone.scrollLeft = 1100;
  c.noteViewerPan();
  assert.equal(els.dropzone.scrollLeft, 1100, "a second pan also moves immediately");
  c.currentWholeFrameKey = () => "next edit";
  els.dropzone.scrollLeft = 1300;
  c.noteViewerPan();
  const atPan = els.dropzone.scrollLeft;
  assert.equal(atPan, 1300, "a fresh edit still does not hold the pan");
  assert.equal(c.pendingCustomZoom(), null);
  c.setZoomMode("fit");
  assert.equal(c.pendingCustomZoom()?.intent.mode, "fit", "Fit chosen after a pan is not swallowed");
  assert.equal(els.dropzone.scrollLeft, atPan);
  c.resetZoomNavigation();
  c.currentWholeFrameKey = () => "current";
  finishFit(false);
  await rebuild;
  assert.equal(els.dropzone.scrollLeft, atPan, "obsolete Fit must not replay");
  c.setZoomMode("fit");
  assert.equal(c.pendingCustomZoom()?.intent.mode, "fit", "a new explicit Fit is still accepted");
});

test("a held zoom stops when Before is requested, and replacing the photo forgets it", async () => {
  const { c, state, retry } = mountPartialPicture(true);
  let draws = 0;
  c.drawResidentGradeUnderlayer = c.renderGpuDraft = c.renderPreviewForLane = async () => { draws++; return false; };
  c.setZoomMode("fit");
  state.beforePeekWanted = true;
  await retry().fn();
  assert.equal(draws, 0);
  assert.equal(state.zoomMode, "custom");
  state.beforePeekWanted = false;
  c.setZoomMode("fit");
  assert.ok(c.pendingCustomZoom());
  c.resetZoomNavigation();
  assert.equal(c.pendingCustomZoom(), null);
});

test("Compare crops a custom Grade view without rebuilding the full Fit picture at a smaller scale", async () => {
  const { context: c, state, els, accepted, box } = fixture();
  const source = { width: 5320, height: 7968 };
  state.session.source = source;
  state.previewGeneration.sdr = 4;
  state.previewCache = { sdr: { generation: 4, geometrySignature: c.geometrySignature(), raw: true } };
  els.previewSecondaryPane = { dataset: {} };
  Object.assign(state, { compareLayout: "single", previewResolutionOverride: false, zoomPercent: 13.58,
    denoise: { enabled: true, controls: { method: "clean_grain" } } });
  Object.assign(accepted, { requestedTier: "display", processedLongEdge: 1396 });
  Object.assign(els.dropzone, { clientHeight: 698, getBoundingClientRect: () => box(0, 0, 800, 698) });
  c.window.devicePixelRatio = 2;
  let draws = 0, comparisons = 0;
  const noop = () => {};
  Object.assign(c, { sourcePixelFrameDimensions: () => source, previewTargetLongEdge: () => source.height,
    gradeGrainGpuEnabled: () => true, gradeZoomMoving: () => false,
    cancelGeometryUnderlayer: noop, endBeforePeek: noop, resetLaneCompareHold: () => false,
    renderCompareLayout: () => c.applyZoomGeometry(), scheduleNavigationThumbnail: noop,
    scheduleZoomRefinement: () => { draws++; }, renderCompareStatus: noop, renderComparisonLabels: noop,
    gradeSourceIdentity: () => "source", clearComparisonPreview: noop,
    settledProxyLongEdge: () => c.requiredProcessingLongEdge(),
    applyRawComparisonPreview: () => { comparisons++; } });
  vm.runInContext(declarations("COMPARE_LAYOUTS", "setCompareLayout", "refreshPictureForViewerSize",
    "renderComparisonPreview", "comparisonNeedsDenoise", "comparisonDenoiseNotice",
    "navigationWindowWanted", "gradeFitProcessingEdge", "displayedLongEdge", "requiredProcessingLongEdge",
    "gradeDisplayViewportActive", "grainZoomMethod", "grainZoomPolicy", "residentGrainZoomEdge"), c);
  c.applyZoomGeometry();
  assert.equal(c.viewerState().status, "ready");
  for (const layout of ["side-vertical", "split-horizontal", "side-vertical", "single"]) {
    await c.setCompareLayout(layout);
    assert.equal(c.navigationWindowWanted(), layout === "side-vertical", "navigation follows the visible pane");
    assert.equal(c.requiredProcessingLongEdge(), 1396);
    assert.equal(c.gradeDisplayViewportActive(), false);
    assert.equal(c.grainZoomPolicy("hdr"), null);
    assert.equal(c.viewerState().status, "ready");
    assert.equal(state.acceptedPresentation, accepted);
    assert.equal(state.comparisonRenderedLane, "sdr");
    assert.equal(state.comparisonPresentation.longEdge, 1396);
  }
  assert.equal(comparisons, 1, "moving between layouts reuses the same SDR picture");
  assert.equal(draws, 0);
  state.zoomPercent = 27;
  await c.setCompareLayout("side-vertical");
  assert.equal(c.gradeDisplayViewportActive(), true);
  assert.equal(c.requiredProcessingLongEdge(), Math.round(source.height * .27));
  assert.equal(draws, 1, "a real scale gap still dispatches even without a resize event");
  state.zoomMode = "fit";
  c.applyZoomGeometry();
  assert.equal(state.zoomPercent, 698 / source.height * 100, "Fit still shows the whole photo in each pane");
});

test("a viewer that grows past the sharp picture requests a new viewport", () => {
  const { c, els, state, region } = mountPartialPicture(true);
  vm.runInContext(declarations("refreshPictureForViewerSize"), c);
  let refinements = 0;
  c.scheduleZoomRefinement = () => { refinements++; };
  c.refreshPictureForViewerSize();
  assert.equal(c.pendingCustomZoom(), null, "a covered view needs nothing");
  const originalBounds = els.dropzone.getBoundingClientRect;
  els.dropzone.clientWidth = 1600;
  els.dropzone.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1600, height: 600, right: 1600, bottom: 600 });
  assert.equal(c.sharpPatchCoversViewport(region), false);
  c.refreshPictureForViewerSize();
  assert.equal(els.previewDenoiseDetail.hidden, true);
  els.dropzone.clientWidth = 800;
  els.dropzone.getBoundingClientRect = originalBounds;
  c.refreshPictureForViewerSize();
  assert.equal(els.previewDenoiseDetail.hidden, false, "shrinking restores covered detail immediately");
  assert.equal(c.pendingCustomZoom(), null);
  assert.equal(refinements, 1);
  region.processingEdge = 2048;
  c.refreshPictureForViewerSize();
  assert.equal(refinements, 2, "coverage alone cannot satisfy a new processing scale");
  c.resetZoomNavigation();
  state.zoomMode = "fit";
  state.acceptedPresentation.processedLongEdge = 1200;
  c.refreshPictureForViewerSize();
  assert.equal(refinements, 3, "Fit redraws at the size this display needs");
});

test("after device loss nothing mounted counts as the current picture", () => {
  const { c, state, canvas } = mountPartialPicture(true);
  vm.runInContext(declarations("forgetLostGpuPicture"), c);
  state.acceptedPresentation.transport = "WebGPU";
  canvas.hdrWholeFrame.key = "current";
  assert.equal(c.hasValidWholeBase(canvas, "hdr"), true);
  c.forgetLostGpuPicture();
  assert.equal(c.hasValidWholeBase(canvas, "hdr"), false);
  assert.equal(canvas.hdrFrameRegion, null);
  assert.equal(state.acceptedPresentation, null);
});

test("a visible Fit base cannot inherit Ready from a hidden or uncovered Detail patch", () => {
  const { c, els, state, canvas, region } = mountPartialPicture(true);
  Object.assign(region, { lane: "hdr", gradeKey: "current", processingEdge: 4096 });
  Object.assign(canvas.hdrWholeFrame, { key: "current", edge: 1600, presentation: {} });
  let viewport = { ...region };
  c.visibleOutputRect = () => viewport;
  assert.equal(c.viewerState().status, "ready", "a mounted covering patch is exact");

  const repairs = [];
  let tick;
  Object.assign(c.window, { setInterval: callback => { tick = callback; return 1; }, clearInterval() {} });
  Object.assign(c, { PREVIEW_WATCHDOG_MAX_REARMS: 20, PREVIEW_WATCHDOG_INTERVAL_MS: 1000 });
  state.previewWatchdogRearms = 0;
  state.previewScheduler = { schedule: (...request) => repairs.push(request) };
  c.installPreviewWatchdog();
  tick();
  assert.deepEqual(repairs, []);

  viewport = { ...region, x: region.x - 1 };
  assert.equal(c.viewerState().status, "updating", "a pan exposes the Fit-size base");
  tick();
  assert.deepEqual(repairs, [["hdr", 4]], "the idle viewer requests the missing pixels itself");

  viewport = { ...region };
  els.previewDenoiseDetail.hidden = true;
  assert.equal(c.viewerState().status, "updating", "a covering but hidden patch does not count");
  els.previewDenoiseDetail.hidden = false;
  region.gradeKey = "previous-grade";
  assert.equal(c.viewerState().status, "updating", "a covering but old patch does not count");
  region.gradeKey = "current";
  assert.equal(c.viewerState().status, "ready");
});

test("tiles still showing the previous edit do not inherit Ready from the rest of the canvas", () => {
  const { context: c, els } = fixture();
  els.previewCanvas.hdrMissingPreviewTiles = {
    width: 1400, height: 900, generation: 4, longEdge: 4096,
    missing: [{ x: 900, y: 0, width: 500, height: 900 }],
  };
  c.visibleOutputRect = () => ({ x: 100, y: 0, height: 800, width: 800 });
  assert.equal(c.viewerState().status, "ready");
  c.visibleOutputRect = () => ({ x: 101, y: 0, height: 800, width: 800 });
  assert.equal(c.viewerState().status, "updating", "one visible stale column still needs a render");
  els.previewCanvas.hdrMissingPreviewTiles = null;
  assert.equal(c.viewerState().status, "ready");
});

test("zoom moves the mounted image while Perspective Apply is still waiting for exact pixels", () => {
  const { c, state, canvas } = mountPartialPicture(false);
  const previousWidth = canvas.parentElement.style.width;
  state.geometryPresentationPending = true;
  state.perspectivePhase = "applying";
  state.perspectiveApplyOperation = { sessionId: "photo", signature: c.geometrySignature() };
  state.zoomPercent = 190;
  c.applyZoomGeometry();
  assert.ok(Number.parseFloat(canvas.parentElement.style.width) > Number.parseFloat(previousWidth));
  assert.equal(c.viewerState().status, "updating");
});
