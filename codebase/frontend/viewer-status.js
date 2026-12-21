function gpuPreviewEligible(lane = state.currentView) {
  return state.renderingMode !== "cpu"
    && Boolean(state.gpuPreview?.available)
    // GPU failure rule: a photo whose preview repeatedly failed validation
    // stays on the CPU for this session; other photos keep the GPU.
    && !state.gpuFailurePolicy?.disabledFor?.(state.session?.session_id ?? null)
    && state.gpuPreview.supportsLocalAdjustments(lane, localsBypassed() ? [] : localAdjustments());
}

/** @returns {PreviewResolution} */
function previewNeedsRefinement() {
  const accepted = state.acceptedPresentation;
  return !selectedTierReady()
    || !presentationCoversView(state.currentView, accepted)
    || accepted?.generation !== state.previewGeneration[state.currentView]
    || accepted?.geometrySignature !== geometrySignature()
    || accepted?.processedLongEdge !== requiredProcessingLongEdge();
}

/**
 * @typedef {"ready"|"updating"|"preparing"|"reduced"|"unavailable"} ViewerStatus
 */

/**
 * Viewer states are derived, never stored. A stored status drifts out
 * of agreement with the image on screen; a derived one is always a statement
 * about the presentation the viewer can actually see.
 *
 * `detail` says why the viewer is not Ready: the reason it is unavailable,
 * or "geometry" when what is outstanding is a crop or rotation rather than a
 * grading change. Both are derived from the same snapshot; neither is stored.
 *
 * @returns {{ status: ViewerStatus, tier: PreviewResolution, presentedTier: PreviewResolution|null, detail: string }}
 */
function deriveViewerState({
  requestedTier,
  accepted,
  currentGeneration,
  lane,
  geometrySignature: currentGeometrySignature,
  requiredProcessingEdge = null,
  presentationCoversView = true,
  unavailableReason = "",
} = {}) {
  const tier = requestedTier === "display" ? "display"
    : PREVIEW_RESOLUTION_OPTIONS.has(requestedTier) ? requestedTier : DEFAULT_PREVIEW_RESOLUTION;
  const laneMatches = Boolean(accepted) && accepted.lane === lane;
  const presentedTier = laneMatches ? (accepted.tier || null) : null;
  if (unavailableReason) return { status: "unavailable", tier, presentedTier, detail: unavailableReason };
  if (laneMatches && accepted.generation === currentGeneration && accepted.requestedTier === tier
      && accepted.geometrySignature === currentGeometrySignature && accepted.reducedNotice) {
    return { status: "reduced", tier, presentedTier, detail: accepted.reducedNotice };
  }
  // The selected tier owns the viewer only once it has produced an exact
  // result of its own. Anything else is still a placeholder, however good it
  // looks, and must be labeled as one.
  const selectedTierAccepted = laneMatches && accepted.exact === true && accepted.requestedTier === tier;
  if (!selectedTierAccepted) return { status: "preparing", tier, presentedTier, detail: "",
    coarse: Boolean(laneMatches && accepted.coarse && accepted.generation === currentGeneration) };
  const geometryCurrent = accepted.geometrySignature === currentGeometrySignature;
  const scaleCurrent = presentationCoversView && (requiredProcessingEdge == null
    || accepted.processedLongEdge === requiredProcessingEdge);
  const current = accepted.generation === currentGeneration && geometryCurrent && scaleCurrent;
  // A geometry change is the slow one -- it invalidates the source proxy, so
  // the whole frame is fetched and re-rolled rather than re-graded. Saying so
  // is the difference between a viewer that looks busy and one that looks
  // stuck.
  return { status: current ? "ready" : "updating", tier, presentedTier,
    detail: !geometryCurrent ? "geometry" : !scaleCurrent ? "scale" : "" };
}

// An accepted patch is a render result, not a promise that it is still
// mounted or covers the view after panning. The Fit base may still be visible.
function presentationCoversView(lane, accepted) {
  if (state.activeWorkflow !== "grade" || lane !== state.currentView || state.comparePeekActive) return true;
  if (state.perspectiveMode || state.geometryPresentationPending || state.perspectiveDraftFrame
    || pendingCustomZoom() || (state.zoomMode === "fit" && holdingNativeDenoisePictureForFit())) return false;
  const canvas = els.previewCanvas;
  if (canvas.style.display === "none") return Boolean(els.previewImage?.style.display !== "none"
    && els.previewImage?.naturalWidth !== 0);
  const region = canvas.hdrFrameRegion;
  const base = canvas.hdrWholeFrame;
  const matchingBase = () => hasValidWholeBase(canvas, lane) && base.edge === accepted?.processedLongEdge
    && Boolean(base.presentation);
  if (!region) {
    if (canvas.width === 1 && canvas.height === 1) return false;
    const partial = canvas.hdrMissingPreviewTiles;
    if (partial) {
      if (partial.generation !== accepted?.generation || partial.longEdge !== accepted?.processedLongEdge) return false;
      const visible = visibleOutputRect(partial.width, partial.height,
        { includeWhole: true, element: activePreviewElement() });
      return Boolean(visible && !window.HDRViewportRequest.foregroundTiles(partial.missing, visible).length);
    }
    return !base || matchingBase();
  }
  const layer = (canvas.hdrSharpDetail?.element || els.previewDenoiseDetail);
  if (!layer || layer.hidden || (layer.naturalWidth ?? layer.width) <= 1) return matchingBase();
  const match = (region.lane === lane && region.gradeKey === currentWholeFrameKey(lane)
      && region.processingEdge === accepted?.processedLongEdge);
  if (!match) return false;
  const visible = visibleOutputRect(region.frameWidth, region.frameHeight, { includeWhole: true, element: activePreviewElement() });
  return Boolean(visible && (window.HDRViewportRequest.covers(region, visible) || matchingBase()));
}

function viewerState(lane = state.currentView) {
  const edge = requiredProcessingLongEdge();
  const requestedTier = state.previewResolutionOverride === false ? "display" : normalizedPreviewResolution();
  const accepted = state.acceptedPresentation;
  const currentGeneration = state.previewGeneration[lane];
  const signature = geometrySignature();
  const coversView = presentationCoversView(lane, accepted);
  if (state.previewUnavailableReason && coversView && lane === state.currentView) {
    if (accepted?.exact && accepted.lane === lane && accepted.requestedTier === requestedTier
      && accepted.generation === currentGeneration && accepted.geometrySignature === signature
      && accepted.processedLongEdge === edge) {
      state.previewUnavailableReason = "";
    }
  }
  return deriveViewerState({
    requestedTier,
    accepted,
    currentGeneration,
    lane,
    geometrySignature: signature,
    requiredProcessingEdge: edge,
    presentationCoversView: coversView,
    unavailableReason: state.previewUnavailableReason || "",
  });
}

function viewerStatusLabel(viewer = viewerState(), gradeLoading = gradePreviewLoadingLabel()) {
  if (gradeLoading) {
    if (viewer.status === "unavailable") return viewer.detail || "Preview unavailable";
    if (viewer.status === "reduced") return viewer.detail;
    return viewer.status === "ready" ? "Ready" : gradeLoading;
  }
  const tierLabel = previewResolutionLabel(viewer.tier);
  if (viewer.status === "unavailable") {
    return `${tierLabel} unavailable${viewer.detail ? ` — ${viewer.detail}` : ""}`;
  }
  if (viewer.status === "reduced") return viewer.detail;
  if (viewer.status === "preparing") {
    if (viewer.coarse) return `Coarse — refining to ${tierLabel}`;
    const showing = viewer.presentedTier
      ? ` — showing previous ${previewResolutionLabel(viewer.presentedTier)} result`
      : "";
    return `Preparing ${tierLabel}${showing}`;
  }
  if (viewer.status === "updating") {
    if (viewer.detail === "geometry") return `Applying crop & rotation — ${tierLabel}`;
    if (viewer.detail === "scale") return `Preparing view — ${tierLabel}`;
    return `Updating — ${tierLabel}`;
  }
  return `Ready — ${tierLabel}`;
}

function renderViewerStatus() {
  if (typeof renderRetouchRoute === "function") renderRetouchRoute();
  const viewer = viewerState();
  // Background navigation work does not make the visible picture inexact.
  const preparingZoom = viewer.status === "ready" && state.activeWorkflow === "grade"
    && state.denoise?.controls?.method === "high_iso" && activeHighIsoFitRefresh(state.currentView)?.running;
  const label = state.perspectiveApplyOperation && state.perspectivePhase === "applying"
    ? `Applying perspective — ${previewResolutionLabel(viewer.tier)}`
    : state.perspectiveMode ? "Perspective draft — Apply or Cancel"
    : preparingZoom ? "Preparing Deep Clean zoom…" : viewerStatusLabel(viewer);
  if (els.previewQualityStatus) els.previewQualityStatus.textContent = label;
  const openingFailure = state.openingPreviewFailure;
  const alreadyReported = viewer.status === "unavailable" && openingFailure?.sessionId === state.session?.session_id
    && openingFailure?.reason === state.previewUnavailableReason;
  if (!alreadyReported) state.openingPreviewFailure = null;
  // Let the status bar's default Ready show after the viewer settles, so
  // messages about other work keep the whole slot when needed.
  state.viewerTierStatusEntry = alreadyReported || viewer.status === "ready" && !preparingZoom && !state.perspectiveMode
    && !(state.perspectiveApplyOperation && state.perspectivePhase === "applying") ? null : {
    nodeId: "viewer-tier-status",
    severity: viewer.status === "unavailable" ? "error" : viewer.status === "reduced" ? "info" : "progress",
    message: label,
    progress: preparingZoom || ["preparing", "updating"].includes(viewer.status) ? "indeterminate" : null,
  };
  syncViewerStatusEntry();
  return viewer;
}

function selectedTierReady(lane = state.currentView) {
  // PRD 2.2: after the selected tier has produced a valid result, interaction
  // keeps processing at that resolution. It never drops to a smaller proxy and
  // then jumps back up once the control settles.
  const accepted = state.acceptedPresentation;
  return Boolean(accepted
    && accepted.lane === lane
    && accepted.exact === true
    && accepted.requestedTier === (state.previewResolutionOverride === false ? "display" : normalizedPreviewResolution()));
}

function applyPreviewResolution(value, { schedule = true } = {}) {
  const previous = `${state.previewResolutionOverride}:${state.previewResolution}`;
  state.previewResolutionOverride = value !== "auto";
  if (state.previewResolutionOverride) state.previewResolution = normalizedPreviewResolution(value);
  if (previous !== `${state.previewResolutionOverride}:${state.previewResolution}`) state.previewUnavailableReason = "";
  if (previous !== `${state.previewResolutionOverride}:${state.previewResolution}`) {
    // The denoise selector is bound to one long edge -- its identity contains
    // it -- and the renderer pins every render to the retained original's edge
    // so that live denoise controls keep hitting the evidence they were
    // analysed against. That pin outranks the requested tier, so leaving a
    // selector from the outgoing tier in place made this selector inert: the
    // renderer was asked for 1024 and kept returning the 7968 frame, while the
    // viewer reported "Ready - 1K" over it.
    //
    // A tier change invalidates a resolution-bound cache by definition, the
    // same way a lane change does where renderPreviewForLane already evicts.
    state.gpuPreview?.evictDenoiseCache?.();
  }
  // PRD 8: changing tiers must not reset the GPU session or clear the current
  // preview. Proxy levels are keyed by long edge and trimmed by the renderer's
  // own LRU, so the outgoing tier is retired only when the budget requires it.
  if (state.denoise?.enabled) {
    invalidateDenoisePreparation(state.currentView, { dirty: true });
    if (schedule) window.setTimeout(() => recalculateDenoise(), 300);
  }
  if (state.session) {
    invalidatePreview(state.currentView, { markDirty: false });
    if (schedule) debouncePreview(state.currentView);
  }
  renderReadouts();
  renderCurrentPreviewSize();
  renderViewerStatus();
}

function retireStaleGradeExactLabel(lane) {
  const accepted = state.acceptedPresentation;
  if (accepted?.lane === lane && accepted.exact && accepted.gradeKey
      && accepted.gradeKey !== currentWholeFrameKey(lane)) {
    state.acceptedPresentation = { ...accepted, exact: false, tier: null };
  }
}

function acceptPresentation(lane, schedulerTier, width, height, transport, fallbackReason = "", sourceSerial = null, generation = state.previewGeneration[lane], execution = null, processedLongEdge = null, scopePeak = null, coarse = false, approximate = false, reducedNotice = "", grainRoute = null, gradeKey = null) {
  const longEdge = Math.max(Number(width) || 0, Number(height) || 0);
  const requestedTier = state.previewResolutionOverride === false ? "display" : normalizedPreviewResolution();
  // Exactness is a fact about the resolution this frame was processed at, not
  // about how large the picture that came out of it is. Geometry trims the
  // frame: a 1.8 degree straighten at the 4K tier processes every pixel at
  // 4096 and presents 4011. Judging by the presented edge therefore left any
  // straightened or cropped image permanently "Preparing", dropped every
  // gesture back to the bootstrap proxy, and missed the preview cache on each
  // request -- all three of the symptoms reported for a tier change.
  const processedEdge = Number(processedLongEdge) > 0 ? Number(processedLongEdge) : longEdge;
  // `tier` is what this image actually is, not what the user asked for. A
  // bootstrap proxy accepted while the selected tier is still preparing must
  // never be labeled with the selected tier.
  //
  // The test is equality, not "at least". A frame processed above the selected
  // tier is not that tier either: selecting 1K while a Full frame is resident
  // used to satisfy `>=` and report "Ready - 1K" over 7968 pixels of Full.
  // Someone who picks a smaller tier is asking for less work, and saying it
  // happened when it did not is the same lie in the other direction. If a
  // render ever does overshoot, this reports Preparing and the scheduler
  // renders the tier properly, which self-heals instead of misreporting.
  const exact = !approximate && (gradeKey === null || gradeKey === currentWholeFrameKey(lane))
    && longEdge > 0 && processedEdge === requiredProcessingLongEdge();
  // The size a Fit view was last processed at: the mask bitmaps of that size
  // are the ones every zoom level reuses (see maskOverviewLongEdge).
  if (state.zoomMode === "fit" && exact) state.fitProcessingLongEdge = processedEdge;
  state.acceptedPresentation = {
    ...scopePresentationIdentity(lane),
    ...(gradeKey === null ? {} : { gradeKey }),
    generation,
    requestedTier,
    tier: exact ? (requestedTier === "display" ? "display"
      : processedEdge === previewTargetLongEdge(requestedTier) ? requestedTier : "native-region") : null,
    exact,
    approximate: Boolean(approximate),
    coarse: Boolean(coarse) && !exact,
    processedLongEdge: processedEdge,
    schedulerTier,
    width: Number(width) || null,
    height: Number(height) || null,
    longEdge,
    transport,
    execution,
    sourceSerial,
    scopePeak: Number.isFinite(scopePeak) ? scopePeak : null,
    fallbackReason,
    reducedNotice,
    grainRoute,
  };
  if (lane === state.currentView) globalThis.HDRGradeGesture?.picture(state.acceptedPresentation);
  if (transport !== "WebGPU" && lane === state.currentView && longEdge > 0) {
    const sessionId=state.session?.session_id;
    window.requestAnimationFrame?.(()=>{
      if (state.session?.session_id === sessionId && lane === state.currentView && state.previewGeneration[lane] === generation) {
        window.HDRGradeOpenPresented?.(sessionId);
        if (exact) wakePendingHighlightAnchor(lane, { parkedOnly: true });
      }
    });
  }
  // Start the source's measurement once a picture is visible, before Denoise
  // is enabled or the first zoom asks for it. No source upload or reconstruction.
  if (transport === "WebGPU" && state.gpuPreview?.warmDenoiseModel) {
    const native = Math.max(state.session?.source?.width || 0, state.session?.source?.height || 0);
    void state.gpuPreview?.warmDenoiseModel?.(state.session.session_id, "hdr", native);
  }
  if (exact || reducedNotice) state.previewUnavailableReason = "";
  if (lane === state.currentView && width && height) {
    acceptPreviewGeometry(width, height, longEdge);
  }
  renderCurrentPreviewSize();
  renderReadouts();
  // The overview follows the picture: refresh it once this frame has settled.
  scheduleNavigationThumbnail();
  finishPerspectivePresentation();
  renderViewerStatus();
  // The coordinator keeps the same record, so its follow-up decisions (pan
  // candidate, catch-up freshness) read one source of truth.
  state.renderCoordinator?.noteAccepted(state.acceptedPresentation);
  refreshScopesAfterPresentation(lane);
  if (lane === state.currentView) renderDenoiseRoute();
}

function acceptPreviewGeometry(width, height, longEdge) {
  if (state.gradeOpen?.keepPicture) {
    state.gradeOpen.keepPicture = false;
    els.dropzone.scrollLeft = 0;
    els.dropzone.scrollTop = 0;
  }
  if (state.geometryTransformHandoffSignature === geometrySignature()) {
    state.geometryTransformHandoffSignature = null;
    clearRotateDraftTransformProperties();
    clearInteractiveStraightenPreview();
  }
  const sessionId = state.session?.session_id || null;
  state.zoomReferenceFrame = {
    sessionId,
    geometrySignature: geometrySignature(),
    // Proxy resolution can change between interactive, settled, and refined
    // presentations. Preserve the session's display scale while accepting
    // the authoritative aspect ratio of the newly presented geometry.
    longEdge: state.zoomReferenceFrame?.sessionId === sessionId
      ? state.zoomReferenceFrame.longEdge
      : longEdge,
    aspect: Number(width) / Number(height),
  };
  state.geometryPresentationPending = false;
  if (!state.perspectiveMode) state.perspectiveDraftFrame = null;
  applyZoomGeometry();
  if (state.adjustments.shared.geometry.perspective_horizontal
    || state.adjustments.shared.geometry.perspective_vertical) void ensureGeometryCoordinateMap();
}

// Response details arrive as text, {message}, or FastAPI's list of
// {msg} items. Never show "[object Object]".
function previewStatusText(value) {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(previewStatusText).filter(Boolean).join("; ");
  if (typeof value === "object") return previewStatusText(value.message ?? value.msg ?? value.detail ?? value.reason ?? "");
  return String(value);
}

function markPreviewUnavailable(reason) {
  window.HDRGradeOpenFailed?.(state.session?.session_id);
  reason = previewStatusText(reason);
  if (state.perspectiveApplyOperation?.signature === geometrySignature()) {
    setPerspectiveStatus(`Perspective saved, but the preview failed: ${reason}. Change preview tier or try again.`, "previewFailed");
  }
  // Unavailable keeps the last valid presentation on screen. It reports that
  // the selected tier could not be produced; it never blanks the viewer.
  state.previewUnavailableReason = String(reason || "").trim() || "Preview failed to render";
  if (state.photoOpenStatus?.isDrawing()) {
    state.openingPreviewFailure = { sessionId: state.session.session_id, reason: state.previewUnavailableReason };
    state.photoOpenStatus.fail(state.previewUnavailableReason);
  }
  // A geometry commit normally hands its temporary CSS transform to the first
  // accepted authoritative frame. If this tier is truthfully unavailable,
  // that frame will never arrive. End the handoff here so the retained last
  // frame remains usable and the user can select another tier or keep editing.
  finishFailedGeometryHandoff();
  renderCurrentPreviewSize();
  renderReadouts();
  renderViewerStatus();
}

function finishFailedGeometryHandoff() {
  if (!state.geometryPresentationPending && state.geometryTransformHandoffSignature !== geometrySignature()) return;
  state.geometryTransformHandoffSignature = null;
  state.geometryPresentationPending = false;
  if (geometryDraftActive()) return;
  clearRotateDraftTransformProperties();
  clearInteractiveStraightenPreview();
  applyZoomGeometry();
}

function markRefining() {
  renderCurrentPreviewSize();
  renderViewerStatus();
}

function previewExecutionMode() {
  // The four modes in PRD 8. Execution is a renderer decision; it is tracked
  // separately from the tier so neither can be read off the other.
  const accepted = state.acceptedPresentation;
  const gpu = accepted ? accepted.transport === "WebGPU" : Boolean(state.gpuPreview?.available);
  const tiled = accepted ? accepted.execution === "tiled" : state.gpuPreview?.lastRenderPlan?.decision?.mode === "tiled";
  if (!gpu) return "direct-cpu";
  return tiled ? "tiled-gpu" : "direct-gpu";
}

function previewExecutionLabel() {
  const execution = previewExecutionMode();
  const engine = execution === "direct-cpu" ? "CPU" : "GPU";
  const mode = execution === "tiled-gpu" ? "Tiled" : "Direct";
  const budget = state.gpuMemoryBudget === "auto" || state.gpuMemoryBudget === undefined
    ? (window.HDRGpuBudget?.autoLabel?.(state.gpuPreview?.gpuBudget) || "Auto")
    : `${state.gpuMemoryBudget} GiB`;
  if (engine !== "GPU") return `Direct CPU · budget ${budget}`;
  const backoff = state.gpuPreview?.allocationBackoff ? " · allocation backoff" : "";
  return `${mode} GPU · budget ${budget}${backoff}`;
}

/**
 * The Technical readout: what the preview is showing and why, in plain words.
 *
 * Thirteen rows chosen by the owner (ledger 9.6). Everything else, including
 * generations, caches and the controller's state, lives under Diagnostics.
 */
function setGpuSurfaceHdr(lane, active) {
  if (lane === "hdr" || lane === "sdr") state.gpuSurfaceHdrByLane[lane] = Boolean(active);
  state.gpuSurfaceHdr = Boolean(state.gpuSurfaceHdrByLane.hdr);
}

function clearGpuSurfaceHdr() {
  state.gpuSurfaceHdrByLane = { hdr: false, sdr: false };
  state.gpuSurfaceHdr = false;
}

function syncViewerStatusEntry() {
  if (state.photoOpenStatus?.current()) return;
  // Library owns its own previews. Discard progress from a suspended
  // Grade draw, including late callbacks, without losing preview errors.
  if (state.activeWorkflow === "import") {
    if (state.previewStatusEntry?.severity === "progress") state.previewStatusEntry = null;
    if (state.viewerTierStatusEntry?.severity === "progress") state.viewerTierStatusEntry = null;
  }
  const next = state.previewStatusEntry || state.viewerTierStatusEntry;
  if (!next) {
    status.clear("viewer");
    return;
  }
  const normalized = {
    id: "viewer",
    ...next,
  };
  const current = status.get("viewer");
  if (current
    && current.message === normalized.message
    && current.severity === normalized.severity
    && current.progress === normalized.progress
    && current.nodeId === normalized.nodeId) return;
  status.post(normalized);
}

function setIndeterminatePreviewMessage(message) {
  state.previewStatusEntry = {
    nodeId: "preview-status",
    copyId: "preview-status-copy",
    progressId: "preview-progress",
    severity: "progress",
    message,
    progress: "indeterminate",
  };
  syncViewerStatusEntry();
}

function setPreviewError(message) {
  window.HDRGradeOpenFailed?.(state.session?.session_id);
  message = previewStatusText(message) || "Preview failed to render.";
  if (state.perspectiveApplyOperation?.signature === geometrySignature()) {
    setPerspectiveStatus(`Perspective saved, but the preview failed: ${message}. Change preview tier or try again.`, "previewFailed");
  }
  if (state.photoOpenStatus?.isDrawing()) {
    state.previewStatusEntry = null;
    state.photoOpenStatus.fail(message);
    return;
  }
  state.previewStatusEntry = {
    nodeId: "preview-status",
    copyId: "preview-status-copy",
    severity: "error",
    message,
  };
  syncViewerStatusEntry();
}

function hidePreviewMessage() {
  state.previewStatusEntry = null;
  syncViewerStatusEntry();
}

