async function applyComparisonUrl(url, isCurrent = () => true) {
  try {
    await decodePreviewImage(url);
  } catch (error) {
    console.warn(error);
    return false;
  }
  if (!isCurrent()) return false;
  els.comparisonImage.src = url;
  els.comparisonCanvas.style.display = "none";
  els.comparisonImage.style.display = "block";
  els.comparisonImage.style.visibility = "";
  return true;
}

// The GPU renderer owns one lane/scale's Denoise selector. An inactive
// rendition must use the backend's Denoise for its own source, rather than draw
// an original proxy or replace the active viewer's preparation.
function comparisonNeedsDenoise(lane) {
  return Boolean(state.denoise?.enabled && !state.denoiseRuntime?.[lane]?.showOriginal);
}

function comparisonDenoiseNotice(lane) {
  return state.denoise?.controls?.method === "high_iso" && comparisonNeedsDenoise(lane)
    ? "Denoise not applied" : "";
}

function renderComparisonLabels() {
  const before = state.compareMode === "before";
  const frame = state.comparisonPresentation;
  const label = lane => lane.toUpperCase() + (!before && frame?.lane === lane && frame.denoiseNotice
    ? " · " + frame.denoiseNotice : "");
  if (els.comparisonLabelHdr) els.comparisonLabelHdr.textContent = before ? "BEFORE" : label("hdr");
  if (els.comparisonLabelSdr) els.comparisonLabelSdr.textContent = before ? "AFTER" : label("sdr");
}

/**
 * Track the render in flight for the current lane.
 *
 * Two grading renders racing means the loser is abandoned after it has already
 * paid for its source upload and its highlight-peak measurement. Refinement is
 * the one caller that can start while another render is still running, so it
 * waits on this instead of superseding it.
 */
/**
 * The exact size of the frame a render at `longEdge` produces, or null until
 * the coordinate map for that size has said what geometry makes of it.
 */
function clearComparisonPreview({ keepRenderedState = false } = {}) {
  els.comparisonImage.removeAttribute("src");
  els.comparisonImage.style.display = "none";
  els.comparisonCanvas.style.display = "none";
  if (!keepRenderedState) {
    state.comparisonRenderedLane = null;
    state.comparisonRenderedGeneration = null;
    state.comparisonRenderedGeometry = null;
    state.comparisonPresentation = null;
    state.beforeRenderedKey = null;
  }
  renderComparisonLabels();
}

/**
 * The picture before any grading: the grade this file was imported with, no
 * local adjustments and no Denoise. Crop, rotation and the other shared
 * settings stay, so Before and After line up pixel for pixel.
 */
async function beforeAdjustments() {
  const sessionId = state.session.session_id;
  if (state.beforeStartingGrade?.sessionId !== sessionId) {
    const response = await fetch(`/api/session/${sessionId}/starting-adjustments`);
    if (!response.ok) throw new Error("The starting grade for Before could not be loaded.");
    state.beforeStartingGrade = { sessionId, adjustments: await response.json() };
  }
  const before = JSON.parse(JSON.stringify(state.beforeStartingGrade.adjustments));
  before.shared = JSON.parse(JSON.stringify(state.adjustments.shared));
  return before;
}

function setCompareMode(mode) {
  const next = mode === "before" ? "before" : "lanes";
  document.querySelectorAll("[data-compare-mode]").forEach((item) => {
    item.setAttribute("aria-checked", String(item.dataset.compareMode === next));
  });
  if (state.compareMode === next) return;
  const restore = resetLaneCompareHold();
  endBeforePeek();
  state.compareMode = next;
  state.comparisonRenderedLane = null;
  state.beforeRenderedKey = null;
  renderLaneChrome();
  renderCompareLayout();
  if (restore) void restoreActiveLane();
  if (state.compareLayout !== "single" && state.session) {
    const other = state.currentView === "hdr" ? "sdr" : "hdr";
    renderComparisonPreview(other, { force: true }).catch(() => null);
  }
  status.post({ id: "compare", severity: "success", message: next === "before"
    ? "Comparing Before / After. Tap V to switch, hold V to peek, or use a split layout."
    : "Comparing HDR / SDR." });
}

/**
 * Draw the Before picture of the selected rendition into the comparison pane.
 * It never touches the main preview, its caches or its measurements.
 */
async function renderBeforePreview({ force = false } = {}) {
  if (!state.session) return false;
  const lane = state.currentView;
  if (!gpuPreviewEligible(lane)) {
    status.post({ id: "compare", severity: "attention", dismissible: true,
      message: "Before / After needs the GPU preview, which is not available right now." });
    return false;
  }
  const sessionId = state.session.session_id;
  const edge = settledProxyLongEdge();
  const key = JSON.stringify([sessionId, lane, geometrySignature(), edge, projectReferenceWhiteNits()]);
  if (!force && state.beforeRenderedKey === key && els.comparisonCanvas.style.display !== "none") return true;
  els.previewSecondaryPane.dataset.lane = lane;
  try {
    const result = await state.gpuPreview.renderTo(
      els.comparisonCanvas, sessionId, lane, await beforeAdjustments(), sampleCurvePoints, edge, [],
      state.editRevision, null, projectReferenceWhiteNits(),
      { width: state.session.source.width, height: state.session.source.height },
      { keepProxies: true, originalSource: true },
    );
    if (!result || state.compareMode !== "before" || lane !== state.currentView
      || state.session?.session_id !== sessionId) return false;
  } catch (error) {
    console.warn("Before preview could not be rendered.", error);
    return false;
  }
  els.comparisonImage.style.display = "none";
  els.comparisonCanvas.style.display = "block";
  state.beforeRenderedKey = key;
  state.comparisonRenderedLane = null;
  applyZoomGeometry();
  return true;
}

async function beginBeforePeek() {
  if (!state.session || state.compareLayout !== "single" || state.beforePeekWanted) return;
  cancelGeometryUnderlayer();
  state.beforePeekWanted = true;
  const shown = await renderBeforePreview();
  if (!shown || !state.beforePeekWanted) {
    if (!shown) state.beforePeekWanted = false;
    return;
  }
  els.previewStage.dataset.beforePeek = "true";
  status.post({ id: "compare", severity: "attention", message: "Showing Before. Press V to return to your grade." });
}

function endBeforePeek() {
  if (!state.beforePeekWanted && !els.previewStage.dataset.beforePeek) return;
  state.beforePeekWanted = false;
  delete els.previewStage.dataset.beforePeek;
  if (state.compareLayout === "single") clearComparisonPreview({ keepRenderedState: true });
  status.clear("compare");
}

async function switchLane(lane) {
  if (!["hdr", "sdr"].includes(lane)) return;
  if (state.currentView !== lane) globalThis.cancelGradeDenoiseSliderWork?.();
  cancelGeometryUnderlayer();
  const switchGeneration = ++state.laneSwitchGeneration;
  const restore = resetLaneCompareHold();
  endBeforePeek();
  abandonPerspectiveDraft();
  if (state.rotateDraftGeometry) closeRotateMode(false);
  // A lane change is a presentation boundary. Commit the newest optimistic
  // global state and any pending shared Denoise save before either lane renders
  // so a round trip cannot replace a settled draft with an older revision.
  if (await syncGlobalEditState() === false
    || (typeof syncDenoiseEditState === "function" && await syncDenoiseEditState() === false)
    || switchGeneration !== state.laneSwitchGeneration) {
    if (restore && switchGeneration === state.laneSwitchGeneration) await restoreActiveLane();
    return;
  }
  if (state.currentView === lane && cacheReady(lane)) {
    if (restore) await restoreActiveLane();
    renderLaneChrome();
    renderLocalAdjustments();
    if (state.compareLayout && state.compareLayout !== "single" && state.compareMode !== "before") {
      await renderComparisonPreview(lane === "hdr" ? "sdr" : "hdr");
    }
    return;
  }
  suspendGradeInstruments();
  const outgoing = state.currentView;
  if (outgoing !== lane && state.denoiseRuntime[outgoing]?.analysisInFlight) {
    invalidateDenoisePreparation(outgoing);
  }
  // Keep a settled denoised picture before switching the viewer's sole GPU
  // selector. The inactive lane otherwise has to wait for a full CPU grade.
  if (outgoing !== lane) await retainDenoisedComparison(outgoing, switchGeneration);
  if (switchGeneration !== state.laneSwitchGeneration) return;
  state.currentView = lane;
  state.renderCoordinator?.noteActiveLane(lane);
  state.selectedCurvePoint = Math.min(state.selectedCurvePoint ?? 0, currentCurveValues().length - 1);
  renderLaneChrome();
  // Local controls belong to the selected rendition too. Update them before
  // waiting for preview/scopes so rapid HDR/SDR switching never leaves the
  // previous lane's values or slider positions visible during rendering.
  renderLocalAdjustments();
  syncCurveControlsFromState();
  renderCurveChannelTabs();
  drawCurveEditor();
  renderReadouts();
  const attemptedGpu = gpuPreviewEligible(lane);
  const rendered = attemptedGpu && await renderGpuDraft(lane, { longEdge: settledProxyLongEdge() });
  if (switchGeneration !== state.laneSwitchGeneration || lane !== state.currentView) return;
  if (attemptedGpu && !rendered && (previewSourceCapacityRefused()
    || state.lastGpuDraftRefusal?.reason === "geometry-after-offscreen")) return;
  const denoiseFallback = !rendered && state.denoise.enabled && (!attemptedGpu || !transientGpuRefusal());
  if (!rendered && !(cacheReady(lane) && await showCachedPreview(lane, { skipGpu: denoiseFallback }))) {
    if (switchGeneration !== state.laneSwitchGeneration || lane !== state.currentView) return;
    await renderPreviewForLane(lane, true, settledProxyLongEdge(), { showProgress: false, denoiseFallback });
  }
  if (switchGeneration !== state.laneSwitchGeneration || lane !== state.currentView) return;
  const denoiseIdentity = state.gpuPreview?.diagnosticsSnapshot?.().denoise?.identity || "";
  if (!denoiseFallback && state.denoise.enabled && !denoiseIdentity.includes(`:${lane}:`)) {
    state.denoiseRuntime[lane].status = "dirty";
    await recalculateDenoise();
    if (switchGeneration !== state.laneSwitchGeneration || lane !== state.currentView) return;
  } else if (!state.denoise.enabled && denoiseIdentity && !denoiseIdentity.includes(`:${lane}:`)) {
    state.gpuPreview?.evictDenoiseCache?.();
  }
  // GPU scopes read the presented canvas. Wait until this lane has replaced
  // the previous lane's canvas before sampling it.
  await Promise.all([refreshOverlay(), refreshScopes(scopeLongEdge("settled"), { tier: "settled", lane })]);
  if (state.compareLayout !== "single") {
    const other = lane === "hdr" ? "sdr" : "hdr";
    await renderComparisonPreview(other, { force: true });
  }
  prepareInactivePreview();
  if (!denoiseFallback && previewNeedsRefinement()) debouncePreview(lane);
}

function arrangeLaneControlGroups(lane) {
  const panel = els.lanePanels.find((candidate) => candidate.dataset.lanePanel === lane);
  if (!panel) return;
  const groupOrder = [`${lane}-highlights`, `${lane}-tone`, `${lane}-equalizer`,
    "curves", `${lane}-color`, "hsl", "color-grading",
    "black-and-white", "detail", "film-look", "bloom", "vignette"];
  let index = 0;
  for (const groupName of groupOrder) {
    const group = document.querySelector(`.control-group[data-group="${groupName}"]`);
    if (!group) continue;
    if (panel.children[index] !== group) panel.insertBefore(group, panel.children[index] || null);
    index++;
  }
}

function renderLaneChrome() {
  const lane = state.currentView;
  arrangeLaneControlGroups(lane);
  document.body.dataset.activeLane = lane;
  // Before / After keeps Before on the left or top and the grade on the right
  // or bottom, which is where the layout rules put the "sdr" side.
  const before = state.compareMode === "before";
  els.previewStage.dataset.primaryLane = before ? "sdr" : lane;
  els.previewStage.dataset.compareMode = before ? "before" : "lanes";
  renderComparisonLabels();
  els.previewPrimaryPane.dataset.lane = lane;
  els.previewSecondaryPane.dataset.lane = lane === "hdr" ? "sdr" : "hdr";
  els.viewButtons.forEach((button) => {
    const active = button.dataset.kind === lane;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
  });
  els.proofLaneButtons.forEach((button) => {
    const active = button.dataset.proofLane === lane;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
    button.tabIndex = active ? 0 : -1;
  });
  els.lanePanels.forEach((panel) => panel.classList.toggle("hidden", panel.dataset.lanePanel !== lane));
  els.viewerBranchNote.textContent = branchCopy[lane];
  els.scopeKindLabel.textContent = lane.toUpperCase();
  renderScopeControlAvailability();
  state.previewInfo = state.previewInfoByLane[lane];
  renderDenoiseControls();
  els.filmLookSdrActions?.classList.toggle("hidden", lane !== "sdr");
  els.colorGradingSdrActions?.classList.toggle("hidden", lane !== "sdr");
  els.vignetteSdrActions?.classList.toggle("hidden", lane !== "sdr");
  els.detailSdrActions?.classList.toggle("hidden", lane !== "sdr");
  els.blackAndWhiteSdrActions?.classList.toggle("hidden", lane !== "sdr");
  const match = state.editDocument?.sdr_match;
  els.sdrMatchEntireActions?.classList.toggle("hidden", lane !== "sdr");
  if (els.sdrMatchEntire) {
    els.sdrMatchEntire.textContent = match?.rematch_required ? "↻ Rematch HDR" : "Match HDR";
    els.sdrMatchEntire.classList.toggle("rematch-required", Boolean(match?.rematch_required));
  }
  els.sdrMatchModuleActions?.forEach(row => row.classList.toggle("hidden", lane !== "sdr"));
  refreshSdrMatchButtons();
  if (els.sdrMatchEntireStatus) {
    els.sdrMatchEntireStatus.textContent = state.adjustments?.sdr?.linked_to_hdr
      ? "Linked to HDR · HDR edits update SDR live. SDR creative edits unlink."
      : match?.link_fallback_reason ? `Independent SDR · couldn’t link: ${match.link_fallback_reason}.`
      : match?.rematch_required ? "Rematch required · repairs changed"
      : match?.materialized_status === "needs_review"
      ? "Independent SDR · Match needs review"
      : match?.materialized_status === "matched"
        ? "Independent SDR · Matched values are editable. Match again after HDR edits."
        : "";
  }
  renderLinkedSdrState();
  syncControlsFromState();
  drawToneEqualizerEditor(lane);
  window.HDRProofing?.syncLane();
  renderCompareStatus();
  updateControlReadouts();
  renderControlState();
}

function renderCompareStatus() {
  if (!state.session) {
    els.compareLayoutButtons.forEach((button) => { button.disabled = true; });
    return;
  }
  const other = state.currentView === "hdr" ? "sdr" : "hdr";
  const ready = cacheReady(other);
  els.compareLayoutButtons.forEach((button) => { button.disabled = false; });
  // Readiness does not gate the control. Inactive-lane work
  // is deferred to true idle, so disabling the control would make the
  // deferral unreachable; an explicit click or held comparison starts the
  // load now instead. `dataset.prepared` keeps the state observable to
  // diagnostics and tests.
  els.compareButton.dataset.prepared = String(ready);
}

function bindCompareControl() {
  bindComparisonDivider(els.previewStage);
  els.compareLayoutButtons.forEach((button) => {
    button.addEventListener("click", async () => {
      const layout = button.dataset.compareLayout;
      if (layout === "single" && state.compareLayout === "single") {
        const other = state.currentView === "hdr" ? "sdr" : "hdr";
        // Explicit comparison intent: warm the other lane now. `switchLane`
        // renders it either way, but the preload marks the lane prepared so a
        // following hold-to-peek is instant.
        if (!cacheReady(other)) prepareInactivePreview({ immediate: true });
        await switchLane(other);
        return;
      }
      await setCompareLayout(layout);
    });
  });
}

function bindComparisonDivider(stage) {
  const handle = stage.querySelector(".comparison-divider");
  if (!handle) return;
  let position = 50, drag = null;
  const axis = () => {
    const layout = stage.dataset.compareLayout;
    return layout === "split-vertical" ? "x" : layout === "split-horizontal" ? "y" : null;
  };
  const moveTo = (value) => {
    position = Math.max(5, Math.min(95, value));
    stage.style.setProperty("--comparison-split", `${position}%`);
    handle.setAttribute("aria-valuenow", String(Math.round(position)));
  };
  const coordinate = (event, direction) => direction === "x" ? event.clientX : event.clientY;
  handle.addEventListener("pointerdown", (event) => {
    const direction = axis();
    if (event.button !== 0 || drag || !direction) return;
    drag = { id: event.pointerId, direction, start: coordinate(event, direction), position };
    handle.focus({ preventScroll: true });
    handle.setPointerCapture(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
  });
  handle.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.id || axis() !== drag.direction) return;
    const rect = stage.getBoundingClientRect();
    const size = drag.direction === "x" ? rect.width : rect.height;
    if (size) moveTo(drag.position + 100 * (coordinate(event, drag.direction) - drag.start) / size);
    event.stopPropagation();
  });
  const finish = (event) => {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    event.stopPropagation();
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) handle.addEventListener(type, finish);
  handle.addEventListener("click", (event) => event.stopPropagation());
  handle.addEventListener("keydown", (event) => {
    const direction = axis();
    if (!direction) return;
    const [decrease, increase] = direction === "x" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
    if (event.key === decrease) moveTo(position - 2);
    else if (event.key === increase) moveTo(position + 2);
    else if (event.key === "Home") moveTo(5);
    else if (event.key === "End") moveTo(95);
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
}

function beginCompareHold() {
  if (state.compareMode === "before") {
    // Tap V to switch to Before and tap again to return; hold V to peek.
    if (!state.session || state.compareLayout !== "single" || state.compareHeld) return;
    state.compareHeld = true;
    state.beforePeekPressedAt = performance.now();
    state.beforePeekWasShowing = Boolean(state.beforePeekWanted);
    if (!state.beforePeekWasShowing) void beginBeforePeek();
    return;
  }
  if (!state.session || state.compareHeld || state.compareHoldTimer || state.comparePeekActive) return;
  if (state.compareLayout !== "single") {
    const other = state.currentView === "hdr" ? "sdr" : "hdr";
    switchLane(other).catch(() => null);
    return;
  }
  state.compareHeld = true;
  state.compareHoldTimer = window.setTimeout(() => {
    state.compareHoldTimer = null;
    if (state.compareHeld) void peekOtherLane();
  }, 180);
}

async function endCompareHold() {
  if (state.compareMode === "before") {
    if (!state.compareHeld) return;
    state.compareHeld = false;
    const tapped = performance.now() - state.beforePeekPressedAt < 250;
    if (state.beforePeekWasShowing || !tapped) endBeforePeek();
    return;
  }
  if (state.compareLayout !== "single") return;
  if (!state.compareHeld) return;
  state.compareHeld = false;
  state.comparePendingPeek = false;
  if (state.compareHoldTimer) {
    window.clearTimeout(state.compareHoldTimer);
    state.compareHoldTimer = null;
    const other = state.currentView === "hdr" ? "sdr" : "hdr";
    if (cacheReady(other)) await switchLane(other);
    return;
  }
  if (state.comparePeekActive) await restoreActiveLane();
}

async function peekOtherLane() {
  if (!state.compareHeld || state.compareLayout !== "single") return false;
  cancelGeometryUnderlayer();
  const other = state.currentView === "hdr" ? "sdr" : "hdr";
  if (!cacheReady(other)) {
    // Explicit comparison intent: prepare the lane now instead of leaving the
    // gesture inert, and let the preload complete it.
    state.comparePendingPeek = true;
    prepareInactivePreview({ immediate: true, allowCpu: true });
    return false;
  }
  state.comparePendingPeek = false;
  state.comparePeekActive = true;
  const presentation = laneComparePresentation(other, "compare-peek");
  window.HDRProofing?.syncLane();
  clearPreviewOverlay();
  let shown = await showCachedPreview(other, presentation);
  if (!shown && presentation.isCurrent()) {
    const prepared = await renderPreviewForLane(other, false, settledProxyLongEdge(), {
      showProgress: false, denoiseFallback: comparisonNeedsDenoise(other), isCurrent: presentation.isCurrent,
    });
    if (prepared && presentation.isCurrent()) shown = await showCachedPreview(other, { ...presentation, skipGpu: true });
  }
  if (!presentation.isCurrent()) return false;
  if (!shown) {
    await restoreActiveLane();
    return false;
  }
  els.viewerBranchNote.textContent = [branchCopy[other], comparisonDenoiseNotice(other),
    "Release V to return to the authored preview."].filter(Boolean).join(" ");
  return true;
}

async function restoreActiveLane() {
  state.comparePeekActive = false;
  const lane = state.currentView;
  const presentation = laneComparePresentation(lane, "compare-restore");
  window.HDRProofing?.syncLane();
  const shown = await showCachedPreview(lane, presentation);
  if (!presentation.isCurrent()) return;
  state.comparePeekPresentation = null;
  renderLaneChrome();
  if (!shown) debouncePreview(lane);
  await refreshOverlay();
}

function cancelLaneComparePresentation() {
  const previous = state.comparePeekPresentation;
  state.comparePeekPresentation = null;
  if (!previous) return;
  const { lane, reason } = previous;
  const coordinator = state.renderCoordinator;
  coordinator?.dropPending(lane, "compare-changed", reason);
  if (coordinator?.state(lane).inFlight?.reason === reason) coordinator.cancelInFlight(lane, "compare-changed");
}

function laneComparePresentation(lane, reason) {
  cancelLaneComparePresentation();
  const { session, currentView, compareLayout, compareMode, laneSwitchGeneration, activeWorkflow } = state;
  const peeking = reason === "compare-peek";
  const presentation = { lane, reason, isCurrent: () => state.comparePeekPresentation === presentation
    && session === state.session && currentView === state.currentView && compareLayout === state.compareLayout
    && compareMode === state.compareMode && laneSwitchGeneration === state.laneSwitchGeneration
    && activeWorkflow === state.activeWorkflow && state.comparePeekActive === peeking
    && (!peeking || state.compareHeld) };
  state.comparePeekPresentation = presentation;
  return presentation;
}

function resetLaneCompareHold() {
  const restore = state.comparePeekActive || state.comparePeekPresentation?.reason === "compare-restore";
  if (state.compareHoldTimer != null) window.clearTimeout(state.compareHoldTimer);
  state.compareHoldTimer = null;
  state.compareHeld = false;
  state.comparePendingPeek = false;
  state.comparePeekActive = false;
  cancelLaneComparePresentation();
  return restore;
}

async function setCompareLayout(layout) {
  if (!COMPARE_LAYOUTS.has(layout)) return;
  cancelGeometryUnderlayer();
  endBeforePeek();
  const restore = resetLaneCompareHold();
  state.compareLayout = layout;
  renderCompareLayout();
  if (restore || (layout === "single" && state.activeWorkflow !== "grade")) {
    await restoreActiveLane();
  } else if (state.session && state.activeWorkflow === "grade") {
    // Changing panes need not resize the dropzone. Reconcile the visible
    // patch here, including when a switch back uncovers more of the photo.
    refreshPictureForViewerSize();
    renderViewerStatus();
    scheduleNavigationThumbnail();
  }
  if (layout === "single" || layout !== state.compareLayout) return;
  const other = state.currentView === "hdr" ? "sdr" : "hdr";
  await renderComparisonPreview(other);
}

function renderCompareLayout() {
  const layout = COMPARE_LAYOUTS.has(state.compareLayout) ? state.compareLayout : "single";
  els.previewStage.dataset.compareLayout = layout;
  els.previewStage.querySelector(".comparison-divider")?.setAttribute(
    "aria-orientation", layout === "split-horizontal" ? "vertical" : "horizontal");
  els.previewSecondaryPane.setAttribute("aria-hidden", String(layout === "single"));
  els.compareLayoutButtons.forEach((button) => {
    const active = button.dataset.compareLayout === layout;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  if (layout === "single") clearComparisonPreview({ keepRenderedState: true });
  applyZoomGeometry();
  syncOverlayPlacement();
  renderCompareStatus();
}

async function retainDenoisedComparison(lane, switchGeneration) {
  const accepted = state.acceptedPresentation;
  const sessionId = state.session?.session_id;
  const generation = state.previewGeneration[lane];
  const geometry = geometrySignature();
  if (!sessionId || state.compareMode === "before" || state.comparePeekActive
    || state.localShowMask || denoiseNoiseViewActive(lane) || !comparisonNeedsDenoise(lane)
    || accepted?.lane !== lane || accepted.generation !== generation || !accepted.exact
    || accepted.transport !== "WebGPU" || accepted.grainRoute?.route === "original"
    || (comparisonDenoiseNotice(lane) && accepted.grainRoute?.method !== "high_iso")) return;
  const isCurrent = () => state.laneSwitchGeneration === switchGeneration && state.session?.session_id === sessionId
    && state.currentView === lane && state.previewGeneration[lane] === generation
    && state.acceptedPresentation === accepted && geometrySignature() === geometry;
  try {
    const picture = await state.gpuPreview?.copyComparisonPicture?.(els.comparisonCanvas, {
      sessionId, lane, generation, geometry, sourceSerial: accepted.sourceSerial,
      maxLongEdge: Math.max(settledProxyLongEdge(), refinementProxyLongEdge()), isCurrent,
    });
    if (!picture || !isCurrent()) return;
    state.comparisonRenderedLane = lane;
    state.comparisonRenderedGeneration = generation;
    state.comparisonRenderedGeometry = geometry;
    state.comparisonPresentation = {
      lane, generation, longEdge: Math.max(picture.width, picture.height),
      transport: "WebGPU", exact: true, retained: true, sessionId, resourceGeneration: picture.resourceGeneration,
    };
    renderComparisonLabels();
  } catch (error) {
    console.warn("Could not retain denoised picture for Compare.", error);
  }
}

async function renderComparisonPreview(lane, { force = false } = {}) {
  if (state.compareMode === "before") {
    return state.compareLayout === "single" ? false : renderBeforePreview({ force });
  }
  if (!state.session || state.compareLayout === "single" || lane === state.currentView) return false;
  if (typeof syncDenoiseEditState === "function" && (state.deferredDenoisePersist || state.denoiseSyncPending)) {
    if (await syncDenoiseEditState() === false) return false;
    if (!state.session || state.compareLayout === "single" || state.compareMode === "before" || lane === state.currentView) return false;
  }
  const sessionId = state.session.session_id;
  const layout = state.compareLayout;
  const generation = state.previewGeneration[lane];
  const sourceIdentity = gradeSourceIdentity(lane);
  const signature = geometrySignature();
  const isCurrent = () => state.session?.session_id === sessionId
    && state.compareLayout === layout && state.compareMode !== "before"
    && lane !== state.currentView && generation === state.previewGeneration[lane]
    && gradeSourceIdentity(lane) === sourceIdentity && geometrySignature() === signature;
  const presentation = state.comparisonPresentation;
  const matches = state.comparisonRenderedLane === lane
    && state.comparisonRenderedGeneration === generation
    && state.comparisonRenderedGeometry === signature;
  const retained = presentation?.retained && presentation.sessionId === sessionId
    && state.gpuPreview?.available && presentation.resourceGeneration === state.gpuPreview.resourceGeneration
    && comparisonNeedsDenoise(lane);
  const alreadyRendered = matches && (!presentation?.retained || retained)
    && (els.comparisonCanvas.style.display !== "none" || els.comparisonImage.style.display !== "none");
  // Match edits the SDR grade, not the retained HDR pixels. The same
  // finished picture also works when moving between split and side-by-side.
  if (matches && retained) {
    els.previewSecondaryPane.dataset.lane = lane;
    els.comparisonImage.style.display = "none";
    els.comparisonCanvas.style.display = "block";
    applyZoomGeometry();
    renderCompareStatus();
    return true;
  }
  if (!force && alreadyRendered && presentation?.longEdge === settledProxyLongEdge()) return true;

  els.previewSecondaryPane.dataset.lane = lane;
  if (!alreadyRendered) clearComparisonPreview();
  if (!comparisonNeedsDenoise(lane) && gpuPreviewEligible(lane)) {
    try {
      const result = await state.gpuPreview.renderTo(
        els.comparisonCanvas,
        state.session.session_id,
        lane,
        state.adjustments,
        sampleCurvePoints,
        settledProxyLongEdge(),
        localsBypassed() ? [] : localAdjustments(),
        state.editRevision,
        null,
        projectReferenceWhiteNits(),
        { width: state.session.source.width, height: state.session.source.height },
        { identity: sourceIdentity, originalSource: true, isCurrent },
      );
      if (result && isCurrent()) {
        state.gpuPreparedLane[lane] = true;
        els.comparisonImage.style.display = "none";
        els.comparisonCanvas.style.display = "block";
        state.comparisonRenderedLane = lane;
        state.comparisonRenderedGeneration = generation;
        state.comparisonRenderedGeometry = signature;
        state.comparisonPresentation = {
          lane,
          generation,
          longEdge: settledProxyLongEdge(),
          transport: "WebGPU",
          exact: true,
        };
        renderComparisonLabels();
        applyZoomGeometry();
        renderCompareStatus();
        return true;
      }
    } catch (error) {
      console.warn("Comparison WebGPU render failed; using the settled backend preview.", error);
    }
  }

  if (!isCurrent()) return false;
  let cached = state.previewCache[lane];
  if (!(cached?.generation === generation && cached.geometrySignature === signature && (cached.raw || cached.url))) {
    await renderPreviewForLane(lane, false, settledProxyLongEdge(), {
      showProgress: false,
      denoiseFallback: comparisonNeedsDenoise(lane),
      raw: !state.gpuPreview?.available,
    });
    cached = state.previewCache[lane];
  }
  if (!isCurrent() || !cached || cached.generation !== generation
    || cached.geometrySignature !== signature) return false;
  if (cached.raw) applyRawComparisonPreview(cached);
  else if (cached.url) {
    const applied = await applyComparisonUrl(cached.url, isCurrent);
    if (!applied) return false;
  } else return false;
  state.comparisonRenderedLane = lane;
  state.comparisonRenderedGeneration = generation;
  state.comparisonRenderedGeometry = signature;
  state.comparisonPresentation = {
    lane,
    generation,
    longEdge: settledProxyLongEdge(),
    transport: cached.raw ? "CPU" : "CPU (encoded)",
    exact: true,
    denoiseNotice: comparisonDenoiseNotice(lane),
  };
  renderComparisonLabels();
  applyZoomGeometry();
  renderCompareStatus();
  return true;
}

