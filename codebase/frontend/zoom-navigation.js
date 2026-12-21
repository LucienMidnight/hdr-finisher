let heldZoom = null;
let queuedContinuousZoom = null;
let zoomMotionTimer = 0;
let zoomMotionAnchor = null;
let wheelFitStop = null;
const CONTINUOUS_ZOOM_SETTLE_MS = 200;

function gradeZoomMoving() {
  const held = pendingCustomZoom();
  const motionAt = held?.coldDeferred ? held.motionAt : null;
  return Boolean(queuedContinuousZoom || (state.zoomRefinementTimer && state.zoomRefinementTimer === zoomMotionTimer)
    || (motionAt != null && performance.now() - motionAt < CONTINUOUS_ZOOM_SETTLE_MS));
}

function discardQueuedZoom() {
  queuedContinuousZoom = null;
  zoomMotionAnchor = null;
}

function requestedZoomPercent() {
  const held = pendingCustomZoom()?.intent;
  return queuedContinuousZoom?.percent ?? (held?.mode === "fit" ? state.paneFitZoomPercent : held?.percent)
    ?? state.zoomPercent ?? 100;
}

function queueContinuousZoom(percent, anchor = null) {
  if (state.activeWorkflow !== "grade") {
    setCustomZoom(percent, anchor, { continuous: true });
    return;
  }
  if (queuedContinuousZoom) {
    queuedContinuousZoom.percent = percent;
    queuedContinuousZoom.anchor = anchor;
    queuedContinuousZoom.steps++;
    return;
  }
  cancelGeometryUnderlayer();
  const intent = queuedContinuousZoom = { percent, anchor, steps: 1, lane: state.currentView, session: state.session?.session_id };
  requestAnimationFrame(() => {
    if (queuedContinuousZoom !== intent) return;
    queuedContinuousZoom = null;
    if (state.session?.session_id !== intent.session || state.currentView !== intent.lane
      || state.activeWorkflow !== "grade") return;
    setCustomZoom(intent.percent, intent.anchor, { continuous: true, steps: intent.steps });
  });
}
let lastZoomScroll = null;

/** The photo or its device was replaced; no earlier zoom or pan intent applies. */
function resetZoomNavigation() {
  discardQueuedZoom();
  window.clearTimeout(heldZoom?.timer);
  heldZoom = null;
  wheelFitStop = null;
  lastZoomScroll = null;
  window.clearTimeout(state.zoomRefinementTimer);
  state.zoomRefinementTimer = 0;
  zoomMotionTimer = 0;
  state.panRefinement = null;
}

function rememberZoomScroll() {
  const previous = lastZoomScroll;
  lastZoomScroll = { sessionId: state.session?.session_id, lane: state.currentView,
    left: els.dropzone.scrollLeft, top: els.dropzone.scrollTop };
  return Boolean(previous && previous.sessionId === lastZoomScroll.sessionId && previous.lane === lastZoomScroll.lane
    && (previous.left !== lastZoomScroll.left || previous.top !== lastZoomScroll.top));
}

function interruptHeldZoom(lane) {
  if (!pendingCustomZoom()) return false;
  window.clearTimeout(heldZoom?.timer);
  heldZoom = null;
  state.renderCoordinator?.cancelLane(lane, "superseded-by-navigation", { detach: true });
  return true;
}

function pendingCustomZoom() {
  return heldZoom && heldZoom.lane === state.currentView
    && heldZoom.sessionId === state.session?.session_id ? heldZoom : null;
}

function cancelHeldZoomForPan() {
  const task = pendingCustomZoom();
  if (!task) return false;
  window.clearTimeout(task.timer);
  heldZoom = null;
  const coordinator = state.renderCoordinator;
  const reason = "superseded-by-pan";
  coordinator?.cancelUnderlayer(task.lane, reason);
  coordinator?.dropPending(task.lane, reason, "zoom-whole-picture");
  if (coordinator?.inFlight(task.lane)?.request.reason === "zoom-whole-picture") {
    coordinator.cancelInFlight(task.lane, reason);
  }
  return true;
}

function zoomNeedsWholePicture(lane) {
  const canvas = els.previewCanvas;
  return state.activeWorkflow === "grade" && canvas.style.display !== "none"
    && Boolean(canvas.hdrFrameRegion || canvas.hdrWholeFrame) && ((highIsoZoomActive(lane) ? !hasHighIsoZoomBase(canvas, lane) : !hasValidWholeBase(canvas, lane)));
}

function highIsoZoomActive(lane) {
  return state.denoise?.controls?.method === "high_iso" && gradeGrainGpuEnabled(lane);
}

function coveredGrainZoomMethod(lane) {
  if (highIsoZoomActive(lane)) return "high_iso";
  return null;
}

function hasHighIsoZoomBase(canvas, lane) {
  return canvas.hdrWholeFrame?.presentation?.grainRoute?.method === "high_iso" && hasValidWholeBase(canvas, lane);
}

function residentHighIsoZoomFit(edge = denoiseUnderlayerEdge()) {
  const size = gpuFrameSizeAt(edge);
  const picture = state.gpuPreview?.matchingHighIsoPicture?.(state.session?.session_id, highIsoSourceOptions());
  return Boolean(size && picture?.hasFit(size.width, size.height));
}

function hasColdHighIsoZoomCover(canvas, lane) {
  // The same photo's complete old picture can cover motion even if no
  // refresh is queued (method switch or eviction). It is never exact for
  // the new grade. Once current Fit terms are ready, the held-zoom path
  // can draw those without a cold reduction.
  return hasMountedWholeBase(canvas, lane) && !residentHighIsoZoomFit();
}

function noteHeldZoomMotion(task, at = performance.now()) {
  task.motionAt = at;
  if (task.coldRunning && !task.restart) {
    task.restart = true;
    // Another burst arrived after the last quiet window. Retire its cold GPU
    // work at the next checkpoint, leaving the current picture and intent held.
    state.renderCoordinator?.cancelLane(task.lane, "superseded-by-zoom", { detach: true });
  }
}

function shouldHoldZoomForWholePicture(lane) {
  if (!state.session?.session_id || !zoomNeedsWholePicture(lane)) return false;
  const canvas = els.previewCanvas;
  if (highIsoZoomActive(lane)) return !hasColdHighIsoZoomCover(canvas, lane);
  // During a cold Clean Grain rebuild the previous grade can cover motion
  // only if the entire photo is still mounted in the same view and geometry.
  return !(hasMountedWholeBase(canvas, lane)
    && state.gpuPreview?.needsColdCleanGrainReduction?.(denoiseUnderlayerEdge()));
}

function holdZoomForWholePicture(intent) {
  const lane = state.currentView;
  const sessionId = state.session?.session_id;
  if (!intent.viewport && !shouldHoldZoomForWholePicture(lane)) return false;
  const existing = pendingCustomZoom();
  if (existing) {
    if (existing.viewportRunning && existing.intent.viewport !== intent.viewport) {
      existing.restart = true;
      state.renderCoordinator?.cancelLane(lane, "superseded-by-zoom", { detach: true });
    }
    existing.intent = intent;
    if (intent.continuous) noteHeldZoomMotion(existing);
    else {
      existing.motionAt = null;
      if (!existing.running && existing.schedule) existing.schedule(0);
    }
    return true;
  }
  window.clearTimeout(state.zoomRefinementTimer);
  state.zoomRefinementTimer = 0;
  clearZoomScopeRefresh();
  cancelGeometryUnderlayer();
  state.previewScheduler?.cancel({ keepInteraction: true });
  state.renderCoordinator?.cancelLane(lane, "zoom-needs-whole-picture", { detach: true });
  rememberZoomScroll();
  const task = heldZoom = { lane, sessionId, intent, scroll: lastZoomScroll,
    motionAt: intent.continuous ? performance.now() : null, timer: 0, schedule: null,
    residentMissedKey: null, coldDeferred: false, coldRunning: false, deferDelay: null };
  renderViewerStatus();
  window.HDRGradeGesture?.zoomHold();
  // The old layout is still mounted. Only the latest intent is replayed.
  const renderWhole = async () => {
    task.timer = 0;
    task.deferDelay = null;
    // The scroll can change before its event is delivered. Never replay a
    // deferred layout over the new position, even in that gap.
    const inSession = () => pendingCustomZoom() === task && state.activeWorkflow === "grade"
      && !state.comparePeekActive && !state.beforePeekWanted && !geometryDraftActive()
      && (task.mounted || (els.dropzone.scrollLeft === task.scroll.left && els.dropzone.scrollTop === task.scroll.top));
    try {
      if (!inSession()) return;
      task.running = true;
      const generation = state.previewGeneration[lane];
      const wholeKey = currentWholeFrameKey(lane);
      const current = () => inSession() && !task.restart && generation === state.previewGeneration[lane];
      const edge = denoiseUnderlayerEdge();
      const draw = async (render) => {
        const finish = window.HDRGradeGesture?.zoomRender();
        let result;
        try { return result = await render(); }
        finally { finish?.(result ? "success" : current() ? "refused" : "cancelled"); }
      };
      // Always try the resident Fit underlayer immediately so continuous wheel
      // zoom never stalls waiting for wheel inertia to end.
      const highIso = highIsoZoomActive(lane);
      const residentFit = highIso && residentHighIsoZoomFit(edge);

      let drawn = (highIso) || task.residentMissedKey === wholeKey ? false
        : await draw(() => drawResidentGradeUnderlayer(lane, edge, generation, current)).catch(() => false);
      if (task.intent.viewport && current()) {
        if (residentFit && task.residentMissedKey !== wholeKey) {
          drawn = await draw(() => renderGpuDraft(lane, { tier: "refinement", longEdge: edge, viewport: false,
            preservePicture: true, residentHighIsoFit: true, reason: "zoom-whole-picture", isCurrent: current })).catch(() => false);
          if (!current()) return;
          drawn = drawn && hasHighIsoZoomBase(els.previewCanvas, lane);
        }
        if (!drawn) {
          const viewport = task.intent.viewport;
          if (!viewport) {
            task.restart = true;
            return;
          }
          task.residentMissedKey = wholeKey;
          const remaining = task.motionAt == null ? 0
            : CONTINUOUS_ZOOM_SETTLE_MS - (performance.now() - task.motionAt);
          if (remaining > 0) {
            task.deferDelay = Math.ceil(remaining);
            return;
          }
          // Keep the last covered view in place. Only the destination's
          // visible pixels are owed, even if there has never been a Fit draw.
          const heldZoomViewport = { ...viewport, mount: () => {
            task.mounted = true;
            viewport.mount();
          } };
          task.viewportRunning = true;
          drawn = await draw(() => renderGpuDraft(lane, { tier: "refinement", longEdge: viewport.edge, viewport: true,
            heldZoomViewport, preservePicture: true, reason: "zoom-scale", isCurrent: current }));
          // A refused Clean Grain patch still owes the original
          // whole-picture fallback. Never replay a superseded destination.
          if (highIso || drawn || task.mounted || !current()) return;
          task.viewportRunning = false;
        }
      }
      if (!drawn && current()) {
        task.residentMissedKey = wholeKey;
        // Both Grain methods can need a whole-sensor pass. Wait for the
        // wheel to settle only when the required Fit is not resident.
        const coldCleanGrain = Boolean(state.gpuPreview?.needsColdCleanGrainReduction?.(edge));
        const deferReduction = coldCleanGrain || (highIso && !residentFit);
        if (deferReduction) {
          task.coldDeferred = true;
          const remaining = task.motionAt == null ? 0
            : CONTINUOUS_ZOOM_SETTLE_MS - (performance.now() - task.motionAt);
          if (remaining > 0) {
            task.deferDelay = Math.ceil(remaining);
            return;
          }
          task.coldRunning = true;
        }
        drawn = await draw(() => renderGpuDraft(lane, { tier: "refinement", longEdge: edge, viewport: false,
          preservePicture: true, reason: "zoom-whole-picture" })).catch(() => false);
        if (!drawn && current()
            && (state.lastGpuDraftRefusal?.reason === "grain-reduction-deferred-during-zoom" || (deferReduction && gradeZoomMoving()))) {
          task.coldDeferred = true;
          task.motionAt = Math.max(task.motionAt ?? 0, performance.now());
          task.restart = true;
        }
      }
      if (!drawn && current() && !(typeof transientGpuRefusal === "function" && transientGpuRefusal())) {
        drawn = await draw(() => renderPreviewForLane(lane, true, edge, {
          denoiseFallback: true, raw: false, wholePicture: true, showProgress: false, isCurrent: current,
        }));
      }
      if (!inSession() || task.restart) return;
      const latest = task.intent;
      heldZoom = null;
      // Live Denoise edits change the picture without a new edit generation.
      if (generation !== state.previewGeneration[lane] || wholeKey !== currentWholeFrameKey(lane)) {
        if (latest.pan) return;
        holdZoomForWholePicture(latest);
        return;
      }
      if (!drawn || zoomNeedsWholePicture(lane)) return;
      if (latest.pan) {
        applyNavigationPan(latest.pan);
        syncSharpPatchVisibility(lane);
      } else if (latest.mode === "fit") setZoomMode("fit", { replay: true });
      else setCustomZoom(latest.percent, latest.anchor, { continuous: latest.continuous, replay: true });
    } catch (error) {
      if (inSession() && !task.restart) console.warn("Could not refresh the whole Grade picture for zoom", error);
    } finally {
      task.running = false;
      task.coldRunning = false;
      task.viewportRunning = false;
      if (task.deferDelay != null && inSession()) {
        const delay = task.deferDelay;
        task.deferDelay = null;
        task.schedule(delay);
      } else if (task.restart && inSession()) {
        task.restart = false;
        task.schedule(0);
      } else {
        if (heldZoom === task) heldZoom = null;
        if (task.intent.pan && !pendingCustomZoom()) updateNavigationViewport();
        if (state.session?.session_id === sessionId && state.currentView === lane) renderViewerStatus();
      }
    }
  };
  task.schedule = (delay) => {
    window.clearTimeout(task.timer);
    task.timer = window.setTimeout(renderWhole, delay);
  };
  task.schedule(0);
  return true;
}

function setZoomMode(mode, { replay = false, continuous = false } = {}) {
  if (state.gradeOpen?.keepPicture) return;
  if (!replay) discardQueuedZoom();
  if (mode === "actual") {
    setCustomZoom(100);
    return;
  }
  if (mode === "custom") {
    setCustomZoom(state.zoomPercent);
    return;
  }
  const changed = state.zoomMode !== "fit";
  if (changed) globalThis.cancelGradeDenoiseSliderWork?.();
  // A click on the already mounted Fit view still replaces a held scale.
  const interrupted = !changed && !replay && interruptHeldZoom(state.currentView);
  const initialPercent = state.zoomPercent;
  if (changed) {
    if (!replay) {
      window.HDRGradeGesture?.zoomStep(initialPercent, state.paneFitZoomPercent, continuous);
      if (holdZoomForWholePicture({ mode: "fit", continuous })) return;
    }
    cancelGeometryUnderlayer();
  }
  state.zoomMode = "fit";
  syncSharpPatchVisibility(state.currentView);


  els.dropzone.scrollLeft = 0;
  els.dropzone.scrollTop = 0;
  rememberZoomScroll();
  applyZoomGeometry();
  if (changed || interrupted) {
    adoptGradeWholePicture(state.currentView);
    scheduleZoomRefinement({ continuous });
  }

  scheduleNavigationThumbnail();
}

function holdingNativeDenoisePictureForFit() {
  const canvas = els.previewCanvas, region = canvas.hdrFrameRegion;
  return pendingCustomZoom()?.intent.mode === "fit"
    || ((state.zoomMode === "fit" && Boolean(region))
      && !hasValidWholeBase(canvas, state.currentView) && !fitGeometryRegionIsWholePicture(region));
}

// A magnified crop or rotation at Fit is drawn as one bounded region over the
// whole frame, with the display canvas retired and no whole-picture catch-up.
// That region is the Fit picture itself, not a zoomed picture waiting for one.
function fitGeometryRegionIsWholePicture(region) {
  return Boolean(region?.nativeGeometryViewport && regionCoversWholeFrame(region)
    && region.lane === state.currentView && nativeGeometryViewportActive(state.currentView, region.processingEdge));
}

const navigationThumbnail = { timer: 0, intent: null, key: "", url: "", failedKey: "" };
const NAVIGATION_RETRY_LIMIT = 3;
const NAVIGATION_MOTION_DELAY_MS = 50;

function resetNavigationThumbnail() {
  if (navigationThumbnail.url) URL.revokeObjectURL(navigationThumbnail.url);
  navigationThumbnail.key = navigationThumbnail.url = navigationThumbnail.failedKey = "";
  els.navigationThumbImage.removeAttribute("src");
  els.navigationThumb.classList.add("hidden");
}

function clearNavigationThumbnail() {
  const intent = navigationThumbnail.intent;
  if (intent) finishNavigationThumbnail(intent, "cancelled");
  resetNavigationThumbnail();
}

const NAVIGATION_WINDOW_MODES = ["auto", "always", "off"];
const NAVIGATION_WINDOW_MARGIN_PX = 12;
// Viewer-relative placement lasts until the app closes, across photos and zooms.
let navigationWindowPosition = null;

/**
 * Whether the Navigate window belongs on screen. Auto shows it for any view
 * closer than Fit, because Fit is the largest view with nothing off screen.
 */
function navigationWindowWanted() {
  if (!state.session || state.activeWorkflow === "import" || state.navigationWindowMode === "off") return false;
  if (state.navigationWindowMode === "always") return true;
  return state.zoomMode === "custom" && state.zoomPercent > (state.paneFitZoomPercent || 100) * 1.001;
}

/**
 * The size of the overview picture for an image of this aspect ratio inside a
 * viewer of this size. It stays a modest corner inset for ordinary pictures.
 * A very wide strip (a line-scan panorama) or a very tall one keeps a short
 * edge that can still be clicked, and is squeezed along its long edge once it
 * would otherwise leave the viewer.
 */
function navigationWindowSize(aspect, viewWidth, viewHeight) {
  const ratio = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const minEdge = 28;
  const chrome = 2 * NAVIGATION_WINDOW_MARGIN_PX + 16;
  const widthLimit = Math.max(minEdge, Math.min(viewWidth * 0.6, viewWidth - chrome));
  const heightLimit = Math.max(minEdge, Math.min(viewHeight * 0.5, viewHeight - chrome - 16));
  let width = Math.min(clamp(viewWidth * 0.22, 120, 260), clamp(viewHeight * 0.3, 90, 220) * ratio);
  let height = width / ratio;
  if (height < minEdge) { height = minEdge; width = height * ratio; }
  if (width < minEdge) { width = minEdge; height = width / ratio; }
  return { width: Math.round(Math.min(width, widthLimit)), height: Math.round(Math.min(height, heightLimit)) };
}

function setNavigationWindowMode(mode) {
  state.navigationWindowMode = NAVIGATION_WINDOW_MODES.includes(mode) ? mode : "auto";
  document.querySelectorAll("[data-navigation-window]").forEach((item) => {
    item.setAttribute("aria-checked", String(item.dataset.navigationWindow === state.navigationWindowMode));
  });
  scheduleNavigationThumbnail();
}

function applyNavigationPan({ x, y }) {
  const pane = els.dropzone;
  pane.scrollLeft = x * pane.scrollWidth - pane.clientWidth / 2;
  pane.scrollTop = y * pane.scrollHeight - pane.clientHeight / 2;
  updateNavigationViewport();
}

function panFromNavigation(x, y) {
  const lane = state.currentView;
  const canvas = els.previewCanvas;
  const region = canvas.hdrFrameRegion;
  const pending = pendingCustomZoom();
  const pan = { x, y };
  // A gesture can outrun the sharp patch before the latest edit reaches
  // Fit. Share the zoom handoff and replace only the destination during
  // the wait. Never move the actual viewport across a previous grade.
  if (pending?.intent.pan) {
    pending.intent.pan = pan;
    noteHeldZoomMotion(pending);
    updateNavigationViewport();
    return;
  }
  if (!pending && region && state.activeWorkflow === "grade" && state.zoomMode === "custom"
      && state.compareLayout === "single" && !state.comparePeekActive && !state.beforePeekWanted
      && !geometryDraftActive() && !denoiseNoiseViewActive(lane) && hasMountedWholeBase(canvas, lane)
      && !hasValidWholeBase(canvas, lane) && !highIsoZoomActive(lane)) {
    const pane = els.dropzone;
    const left = clamp(x * pane.scrollWidth - pane.clientWidth / 2, 0, pane.scrollWidth - pane.clientWidth);
    const top = clamp(y * pane.scrollHeight - pane.clientHeight / 2, 0, pane.scrollHeight - pane.clientHeight);
    const box = canvas.parentElement.getBoundingClientRect();
    const dx = pane.scrollLeft - left, dy = pane.scrollTop - top;
    const target = visibleOutputRect(region.frameWidth, region.frameHeight, {
      includeWhole: true, box: { left: box.left + dx, right: box.right + dx, width: box.width,
        top: box.top + dy, bottom: box.bottom + dy, height: box.height },
    });
    if (target && !window.HDRViewportRequest.covers(region, target)
        && holdZoomForWholePicture({ mode: "custom", percent: state.zoomPercent, continuous: true, pan })) {
      updateNavigationViewport();
      return;
    }
  }
  applyNavigationPan(pan);
}

function updateNavigationViewport() {
  const visible = navigationWindowWanted() && Boolean(els.navigationThumbImage.src);
  els.navigationThumb.classList.toggle("hidden", !visible);
  if (!visible) return;
  const preview = activePreviewElement();
  const { width: frameWidth, height: frameHeight } = preview === els.previewCanvas.parentElement
    ? previewCanvasFrameSize() : { width: preview.naturalWidth || preview.width, height: preview.naturalHeight || preview.height };
  if (!(frameWidth > 0 && frameHeight > 0)) return;
  // Start at bottom-right; a dragged window stays inside the picture area,
  // clear of scroll bars, as the viewer or overview changes size.
  const panel = els.navigationThumb.parentElement.getBoundingClientRect();
  const frame = els.dropzone.getBoundingClientRect();
  const size = navigationWindowSize(frameWidth / frameHeight, els.dropzone.clientWidth, els.dropzone.clientHeight);
  els.navigationThumbImage.parentElement.style.width = `${size.width}px`;
  els.navigationThumbImage.parentElement.style.height = `${size.height}px`;
  const windowBox = els.navigationThumb.getBoundingClientRect();
  const right = clamp(navigationWindowPosition?.right ?? NAVIGATION_WINDOW_MARGIN_PX,
    NAVIGATION_WINDOW_MARGIN_PX, Math.max(NAVIGATION_WINDOW_MARGIN_PX, els.dropzone.clientWidth - windowBox.width - NAVIGATION_WINDOW_MARGIN_PX));
  const bottom = clamp(navigationWindowPosition?.bottom ?? NAVIGATION_WINDOW_MARGIN_PX,
    NAVIGATION_WINDOW_MARGIN_PX, Math.max(NAVIGATION_WINDOW_MARGIN_PX, els.dropzone.clientHeight - windowBox.height - NAVIGATION_WINDOW_MARGIN_PX));
  if (navigationWindowPosition) navigationWindowPosition = { right, bottom };
  els.navigationThumb.style.right = `${panel.right - (frame.left + els.dropzone.clientLeft + els.dropzone.clientWidth) + right}px`;
  els.navigationThumb.style.bottom = `${panel.bottom - (frame.top + els.dropzone.clientTop + els.dropzone.clientHeight) + bottom}px`;
  const rect = visibleOutputRect(frameWidth, frameHeight)
    || { x: 0, y: 0, width: frameWidth, height: frameHeight };
  const pan = pendingCustomZoom()?.intent.pan;
  if (pan) {
    rect.x = clamp(pan.x * frameWidth - rect.width / 2, 0, frameWidth - rect.width);
    rect.y = clamp(pan.y * frameHeight - rect.height / 2, 0, frameHeight - rect.height);
  }
  const outline = els.navigationThumbViewport.style;
  outline.left = `${rect.x / frameWidth * 100}%`;
  outline.top = `${rect.y / frameHeight * 100}%`;
  outline.width = `${rect.width / frameWidth * 100}%`;
  outline.height = `${rect.height / frameHeight * 100}%`;
}

function scheduleNavigationThumbnail({ continuous = false } = {}) {
  const nav = navigationThumbnail;
  const sessionId = state.session?.session_id, lane = state.currentView;
  if (nav.intent && (!navigationWindowWanted() || nav.intent.sessionId !== sessionId || nav.intent.lane !== lane)) {
    finishNavigationThumbnail(nav.intent, "cancelled");
  }
  if (nav.url && (nav.sessionId !== sessionId || nav.lane !== lane)) resetNavigationThumbnail();
  updateNavigationViewport();
  if (!navigationWindowWanted()) {
    nav.failedKey = "";
    return;
  }
  const intent = nav.intent ||= { sessionId, lane, wantedAt: performance.now(), blocked: new Map(), retries: 0, gpuCancellations: 0 };
  if (continuous) intent.motionUntil = performance.now() + NAVIGATION_MOTION_DELAY_MS;
  wakeNavigationThumbnail();
}

function navigationThumbnailBlocker() {
  const lane = state.currentView;
  if (state.importInProgress) return "import";
  if (state.zoomRefinementTimer || state.zoomRefinementInFlight) return "zoom";
  if (state.previewScheduler?.interacting) return "interaction";
  const work = state.renderCoordinator?.state(lane);
  if (state.gpuDraftInFlight || state.cpuPreviewInflight?.has(lane)
    || work?.inFlight || work?.pending || state.gpuPreview?.activeRenderCount > 0) return "render";
  if (state.gpuScopeRequestInFlight || state.scopeRequestInFlight || state.gpuPreview?.activeScopeCount > 0) return "scope";
  const accepted = state.acceptedPresentation;
  if (!scopePresentationMatches(accepted, lane) || !(accepted.processedLongEdge > 0)) return "presentation";
  return null;
}

function recordNavigationBlock(intent, blocker, now = performance.now()) {
  if (intent.blocker === blocker) return;
  if (intent.blocker) intent.blocked.set(intent.blocker,
    (intent.blocked.get(intent.blocker) || 0) + now - intent.blockedSince);
  intent.blocker = blocker;
  intent.blockedSince = now;
}

function finishNavigationThumbnail(intent, outcome, reason = null) {
  const nav = navigationThumbnail;
  if (nav.intent !== intent) return;
  nav.intent = null;
  window.clearTimeout(nav.timer);
  nav.timer = 0;
  intent.controller?.abort();
  if (outcome === "cached") return;
  if (outcome === "failed") nav.failedKey = intent.key;
  const now = performance.now();
  recordNavigationBlock(intent, null, now);
  const [blocker, blockedMs] = [...intent.blocked].reduce((longest, pair) => pair[1] > longest[1] ? pair : longest, [null, 0]);
  globalThis.HDRDiagnostics?.event?.("grade", "navigation_thumbnail_outcome", {
    lane: intent.lane, route: intent.route ?? null, outcome, reason, blocker,
    elapsed_ms: Math.round(now - intent.wantedAt), blocked_ms: Math.round(blockedMs),
  });
}

function wakeNavigationThumbnail() {
  const nav = navigationThumbnail, intent = nav.intent;
  if (!intent) return;
  if (!navigationWindowWanted() || state.session?.session_id !== intent.sessionId || state.currentView !== intent.lane) {
    finishNavigationThumbnail(intent, "cancelled");
    return;
  }
  if (intent.running) { intent.wakeAfterWork = true; return; }
  window.clearTimeout(nav.timer);
  nav.timer = 0;
  const blocker = navigationThumbnailBlocker();
  if (blocker) { recordNavigationBlock(intent, blocker); return; }
  const now = performance.now();
  const delay = Math.max(0, (intent.motionUntil || 0) - now, (intent.retryAt || 0) - now);
  recordNavigationBlock(intent, delay ? (intent.retryAt > now ? "retry" : "motion") : null, now);
  nav.timer = window.setTimeout(() => {
    nav.timer = 0;
    return refreshNavigationThumbnail(intent);
  }, delay);
}

async function refreshNavigationThumbnail(intent) {
  const nav = navigationThumbnail;
  if (nav.intent !== intent || intent.running) return;
  if (!navigationWindowWanted() || state.session?.session_id !== intent.sessionId || state.currentView !== intent.lane) {
    finishNavigationThumbnail(intent, "cancelled");
    return;
  }
  const blocker = navigationThumbnailBlocker();
  if (blocker) { recordNavigationBlock(intent, blocker); return; }
  const { sessionId, lane } = intent;
  const readRequest = () => {
    const request = window.HDRWholeImagePreviewPipe.request("navigation", state.session.source.width,
      { sessionId, lane, editRevision: state.editRevision, generation: state.previewGeneration[lane],
        geometrySignature: geometrySignature(), includeLocals: !localsBypassed() });
    const presentation = scopePresentationIdentity(lane);
    return { request, presentation, key: JSON.stringify([request, presentation]) };
  };
  const cached = key => nav.key === key || nav.failedKey === key;
  if (!state.globalEditDirty && !state.globalEditSyncPending && cached(readRequest().key)) {
    finishNavigationThumbnail(intent, "cached");
    return;
  }

  intent.running = true;
  let retry = false;
  let url = null;
  try {
    recordNavigationBlock(intent, "edit_sync");
    if (await syncGlobalEditState() === false) {
      return; // A later successful edit sync, not a timer, retries the save.
    }
    if (nav.intent !== intent || state.session?.session_id !== sessionId || state.currentView !== lane) return;
    const blocker = navigationThumbnailBlocker();
    if (blocker) { recordNavigationBlock(intent, blocker); return; }
    const { request, presentation, key } = readRequest();
    if (cached(key)) { finishNavigationThumbnail(intent, "cached"); return; }
    if (intent.key !== key) {
      Object.assign(intent, { key, retries: 0, gpuCancellations: 0, useCpu: false, retryAt: 0 });
    }
    recordNavigationBlock(intent, null);
    const controller = intent.controller = new AbortController();
    const isCurrent = () => !controller.signal.aborted && nav.intent === intent
      && scopePresentationMatches(presentation, lane) && scopePresentationMatches(state.acceptedPresentation, lane)
      && state.editRevision === request.editRevision && !state.globalEditDirty
      && geometrySignature() === request.geometrySignature && navigationWindowWanted()
      && request.includeLocals === !localsBypassed()
      && !state.previewScheduler?.interacting && !state.gpuDraftInFlight
      && !state.zoomRefinementTimer && !state.zoomRefinementInFlight;

    const retryTransient = reason => {
      if (!isCurrent()) return;
      if (intent.retries >= NAVIGATION_RETRY_LIMIT) {
        finishNavigationThumbnail(intent, "failed", reason);
        return;
      }
      intent.retries++;
      intent.retryAt = performance.now() + 30 * intent.retries;
      recordNavigationBlock(intent, "retry");
      retry = true;
    };
    let blob;
    if (!intent.useCpu && intent.gpuCancellations < 2 && gpuPreviewEligible(lane) && state.activeWorkflow !== "proof") {
      intent.route = "gpu";
      const renderer = state.gpuPreview;
      const previousRefusal = renderer.lastRenderRefusal;
      try {
        blob = await renderer.renderNavigationProxy(sessionId, lane, state.adjustments, sampleCurvePoints,
          request.includeLocals ? localAdjustments() : [], request.editRevision, projectReferenceWhiteNits(),
          { width: state.session.source.width, height: state.session.source.height },
          { applicationGeneration: request.generation, isCurrent, signal: controller.signal });
      } catch (error) {
        if (auxiliaryGpuCancelled(error)) {
          if (isCurrent()) intent.gpuCancellations++;
          retryTransient("gpu_cancelled");
          return;
        }
      }
      if (!blob && auxiliaryGpuRefusalCancelled(renderer, previousRefusal)) {
        if (isCurrent()) intent.gpuCancellations++;
        retryTransient("gpu_cancelled");
        return;
      }
    }
    if (!isCurrent()) return;
    if (!blob) {
      intent.useCpu = true;
      intent.route = "cpu";
      const response = await fetch(`/api/session/${sessionId}/preview/${lane}?purpose=navigation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ edit_revision: request.editRevision, include_locals: request.includeLocals,
          cpu_fallback_reason: `navigation-thumbnail: ${cpuPreviewReason(lane)}`.slice(0, 1024),
          long_edge: request.longEdge, execution: "whole", hdr_display: false }),
        signal: controller.signal,
      });
      if (!isCurrent()) return;
      if (response.status === 409) {
        const conflict = await safeJson(response);
        retryTransient("preview_conflict");
        return;
      }
      if (!response.ok) { finishNavigationThumbnail(intent, "failed", "preview_unavailable"); return; }
      blob = await response.blob();
    }
    if (!blob || !isCurrent()) return;
    url = URL.createObjectURL(blob);
    // Decode off-screen so a failed or superseded result never replaces the
    // current overview, even briefly.
    const decoded = new Image();
    decoded.src = url;
    await decoded.decode();
    if (!isCurrent()) return;
    const previous = nav.url;
    Object.assign(nav, { url, key, sessionId, lane });
    els.navigationThumbImage.src = url;
    url = null;
    if (previous) URL.revokeObjectURL(previous);
    updateNavigationViewport();
    finishNavigationThumbnail(intent, "shown");
  } catch (error) {
    if (nav.intent === intent && !auxiliaryGpuCancelled(error)) {
      console.warn("Navigation thumbnail unavailable", error);
      finishNavigationThumbnail(intent, "failed", "render_failed");
    }
  } finally {
    if (url) URL.revokeObjectURL(url);
    intent.controller = null;
    intent.running = false;
    if (nav.intent === intent && (retry || intent.wakeAfterWork)) {
      intent.wakeAfterWork = false;
      wakeNavigationThumbnail();
    }
  }
}

function scheduleZoomScopeRefresh({ sessionId, lane, generation, signature, target }) {
  // Keep the last scope visible while foreground work settles at this zoom.
  cancelCpuScopeRequests();
  if (state.gpuScopeRequestInFlight || state.pendingGpuScopeRequest) cancelGpuScopeRequests();
  state.zoomScopeTimer = window.setTimeout(() => {
    const scopeOwed = scopePresentationMatches(state.scopeAwaitingPresentation, lane);
    if (state.session?.session_id !== sessionId || state.currentView !== lane
      || state.previewGeneration[lane] !== generation || state.importInProgress
      || ["import", "export"].includes(state.activeWorkflow) || document.hidden
      || state.previewScheduler?.current) {
      clearZoomScopeRefresh();
      return;
    }
    if (geometryDraftActive()) {
      if (scopeOwed) {
        restoreScopeFreshnessIfIdle();
        scheduleZoomScopeRefresh({ sessionId, lane, generation, signature, target });
      } else clearZoomScopeRefresh();
      return;
    }
    if (geometrySignature() !== signature || requiredProcessingLongEdge() !== target) {
      clearZoomScopeRefresh();
      return;
    }

    const work = state.renderCoordinator?.state(lane);
    if (state.comparePeekActive || state.zoomRefinementTimer || state.zoomRefinementInFlight
      || state.gpuDraftInFlight || state.previewScheduler?.interacting
      || state.gpuPreview?.activeRenderCount > 0 || state.cpuPreviewInflight?.has(lane)
      || work?.inFlight || work?.pending || work?.panTimerPending) {
      scheduleZoomScopeRefresh({ sessionId, lane, generation, signature, target });
      return;
    }
    const accepted = state.acceptedPresentation;
    const currentPicture = scopePresentationMatches(accepted, lane);
    const exact = currentPicture && accepted.exact && accepted.processedLongEdge === target
      && presentationCoversView(lane, accepted);
    const lowerPicture = currentPicture && accepted.processedLongEdge > 0
      && accepted.processedLongEdge < target;
    if (!exact && !lowerPicture && !scopeOwed) {
      clearZoomScopeRefresh();
      return;
    }

    state.zoomScopeTimer = 0;
    void Promise.resolve().then(() => refreshScopes(scopeLongEdge("settled"), { tier: "settled", lane }))
      .catch((error) => console.error("Zoom scope refresh failed", error))
      .finally(restoreScopeFreshnessIfIdle);
  }, 200);
}

// A layout change can retire a viewport during encode without submitting
// another draw. Update stale progress even if the mounted picture now fits.
function reconcileCancelledCompareZoom(flight, refusal, recovering) {
  const { lane, target } = flight;
  if (state.zoomRefinementInFlight !== flight || state.zoomRefinementTimer || gradeZoomMoving()
    || state.activeWorkflow !== "grade" || state.previewResolutionOverride !== false
    || state.comparePeekActive || state.beforePeekWanted || pendingCustomZoom() || geometryDraftActive()) return;
  const viewer = renderViewerStatus();
  if (recovering || (viewer.detail !== "scale" && !viewer.coarse)) return;
  const cancelledEncode = refusal === "tiled-encode-failed:superseded-during-encode"
    && state.lastGpuDraftRefusal.lane === lane && state.lastGpuDraftRefusal.tier === "refinement";
  if (!cancelledEncode && requiredProcessingLongEdge() === target) return;

  // Only reclaim a missing scale if no edit, pan or renderer owns it.
  const work = state.renderCoordinator?.state(lane);
  const scheduler = state.previewScheduler;
  if (work?.inFlight || work?.pending || work?.panTimerPending || work?.catchUpTimerPending
    || state.cpuPreviewInflight?.has(lane) || scheduler?.interacting || scheduler?.framePending
    || scheduler?.frameInFlight || scheduler?.frame != null || scheduler?.settleTimer != null
    || scheduler?.settleInFlight) return;
  scheduleZoomRefinement({ recovering: true });
}

function scheduleZoomRefinement({ continuous = false, recovering = false, pan = false } = {}) {
  clearZoomScopeRefresh();
  if (!state.session || ((!gpuPreviewEligible(state.currentView))
    && !holdingNativeDenoisePictureForFit() && !pendingCustomZoom())) return;
  const lane = state.currentView;
  const sessionId = state.session.session_id;
  if ([state.scopeRequestInFlight, state.pendingScopeRequest, state.gpuScopeRequestInFlight, state.pendingGpuScopeRequest]
    .some((request) => request?.lane === lane && request.sessionId === sessionId)) {
    state.scopeAwaitingPresentation = scopePresentationIdentity(lane);
  }
  window.clearTimeout(state.zoomRefinementTimer);
  // A pending adjustment settle from the previous scale can otherwise race
  // this zoom and start a whole-frame CPU fallback at the new edge.
  // Drop its live-scope signal too, but keep the current slider drag active.
  state.previewScheduler?.cancel({ keepInteraction: true });
  state.panRefinement = null;
  // A zoom owns a new scale even before its deferred dispatch runs. Retire
  // the previous scale's catch-up/pan now, rather than letting that work
  // supersede the new viewport or fill the device queue in the meantime.
  const target = requiredProcessingLongEdge();
  const mode = state.zoomMode;
  const percent = state.zoomPercent;
  const previous = state.zoomRefinementInFlight;
  const sameScale = mode === "custom" && previous?.mode === mode && previous.target === target
    && previous.sessionId === sessionId && previous.lane === lane
    && previous.generation === state.previewGeneration[lane]
    && (pan || (previous.region && zoomRenderCoversNewView(previous.region, zoomRefinementViewport(target))));
  if (pan) state.renderCoordinator?.cancelFollowUps?.(lane);
  else if (!sameScale) state.renderCoordinator?.cancelLane(lane, "superseded-by-zoom", { detach: true });
  state.inactiveSourceController?.abort();
  state.inactiveSourceController = null;
  // Zoom changes the requested processing scale without changing the edit
  // generation. Recompute the visible status before the replacement starts.
  renderViewerStatus();
  scheduleZoomScopeRefresh({
    sessionId, lane, generation: state.previewGeneration[lane],
    signature: geometrySignature(), target: requiredProcessingLongEdge(),
  });
  // Single navigation actions need no gesture debounce. Retain it for wheel
  // and slider input so a gesture replaces pending work instead of flooding it.
  const ownsZoom = () => state.session?.session_id === sessionId && state.currentView === lane
    && state.zoomMode === mode && (mode === "fit" || state.zoomPercent === percent);
  const currentScale = () => ownsZoom() && requiredProcessingLongEdge() === target;
  const scheduledGeneration = state.previewGeneration[lane];
  const dispatch = async timer => {
    // Keep the timer identity until the prior flight unwinds. A newer zoom
    // can still replace this queued intent, including at the very same edge.
    if (sameScale) await previous.done.catch(() => false);
    if (state.zoomRefinementTimer !== timer) return;
    state.zoomRefinementTimer = 0;
    state.panRefinement = null;
    if (pan && (scheduledGeneration !== state.previewGeneration[lane] || state.activeWorkflow !== "grade")) return;
    if (pendingCustomZoom() || !ownsZoom()) { globalThis.wakeNavigationThumbnail?.(); return; }
    if (!currentScale()) {
      scheduleZoomRefinement();
      return;
    }
    const generation = state.previewGeneration[lane];
    const layout = state.compareLayout;
    const current = () => currentScale() && generation === state.previewGeneration[lane];
    const action = globalThis.HDRDiagnostics?.start("grade", "zoom", gradeDiagnosticPhoto(), {
      lane, requested_edge_px: target,
    });
    const previousRefusal = state.lastGpuDraftRefusal;
    const region = mode === "custom" ? zoomRefinementViewport(target) : null;
    const done = refineZoomView(action, target, lane, sessionId, current);
    const flight = { mode, target, sessionId, lane, generation, region, done };
    state.zoomRefinementInFlight = flight;
    try {
      const rendered = await done;
      const refusal = state.lastGpuDraftRefusal !== previousRefusal ? state.lastGpuDraftRefusal?.reason : null;
      const accepted = state.acceptedPresentation;
      const missingCoverage = current() && state.activeWorkflow === "grade" && !state.previewUnavailableReason
        && accepted?.lane === lane && accepted.exact && accepted.processedLongEdge === target
        && accepted.generation === generation && !presentationCoversView(lane, accepted);
      if (!current() || (rendered === false && refusal && transientGpuRefusal(refusal))) {
        action?.finish("cancelled", { route: "refused", reason: "superseded", render_reason: refusal });
        if ((layout !== "single" || state.compareLayout !== "single")
          && ownsZoom() && generation === state.previewGeneration[lane]) {
          reconcileCancelledCompareZoom(flight, refusal, recovering);
        }
      } else if (rendered === false || missingCoverage) {
        action?.finish("refused", { route: "refused", reason: "zoom_render_refused", render_reason: refusal });
      } else {
        window.HDRGradeGesture?.zoomSharp();
        action?.finish("success");
      }
    } catch (error) {
      action?.finish("error", { level: "error", route: "refused", reason: "zoom_render_failed" });
      throw error;
    } finally {
      if (state.zoomRefinementInFlight === flight) {
        state.zoomRefinementInFlight = null;
        globalThis.wakeNavigationThumbnail?.();
      }
    }
  };
  // Re-arm only the timer, never the whole zoom transaction. The callback
  // reads the viewport at dispatch. A new edit or scale retires this owner.
  const delay = continuous ? (state.denoise?.controls?.method === "high_iso"
    && residentGrainZoomEdge() === target ? 40 : CONTINUOUS_ZOOM_SETTLE_MS) : 0;
  const arm = (wait = delay) => {
    const timer = window.setTimeout(() => dispatch(timer), wait);
    state.zoomRefinementTimer = timer;
    zoomMotionTimer = continuous ? timer : 0;
    if (pan) state.panRefinement = { timer, rearm(wait) {
      if (state.zoomRefinementTimer !== timer) return;
      window.clearTimeout(timer);
      arm(wait);
    } };
  };
  arm();
  if (pan && mode === "custom" && !state.previewScheduler?.interacting) {
    scheduleGradeUnderlayer(lane, { pan: true });
  }
}

function zoomRefinementViewport(edge) {
  const frame = gpuFrameSizeAt(edge) || approximateGpuFrameSizeAt(edge);
  return nativeGeometryOutputRect(frame);
}

function zoomRenderCoversNewView(previous, next) {
  return Boolean(previous && next && previous.width * previous.height <= 1.5 * next.width * next.height
    && window.HDRViewportRequest.covers(previous, next));
}

async function refineZoomView(action, target, lane, sessionId, isCurrent = () => true) {
  const draw = async (render) => {
    const finish = window.HDRGradeGesture?.zoomRender();
    let result;
    try { return result = await render(); }
    finally { finish?.(result ? "success" : isCurrent() ? "refused" : "cancelled"); }
  };

  if (state.activeWorkflow === "grade" && state.previewResolutionOverride === false
    && state.zoomPercent <= state.fitZoomPercent + 0.001 && adoptGradeWholePicture(lane)) return true;
  const exactAtTarget = () => {
    const frame = state.acceptedPresentation;
    return frame?.lane === lane && frame.exact && frame.processedLongEdge === target
      && frame.generation === state.previewGeneration[lane] && frame.geometrySignature === geometrySignature()
      && !holdingNativeDenoisePictureForFit() && !pendingCustomZoom()
      && presentationCoversView(lane, frame);
  };
  // Fit may have replaced the accepted record while the previous native
  // picture was parked. If it still covers this viewport, adopt it instead
  // of submitting the same pixels again.
  if (state.zoomMode === "custom" && !exactAtTarget() && adoptCachedCleanGrainPatch(lane)) {
    syncSharpPatchVisibility(lane);
    const frame = els.previewCanvas.hdrSharpDetail.presentation;
    if (frame?.exact && frame.processedLongEdge === target) {
      acceptPresentation(lane, frame.schedulerTier, frame.width, frame.height, frame.transport, frame.fallbackReason,
        frame.sourceSerial, frame.generation, frame.execution, target, frame.scopePeak, false, false, "", frame.grainRoute, frame.gradeKey);
      return true;
    }
  }
  let rendered = true;
  if (!exactAtTarget()) {
    const decision = interactiveScaleDecision(lane);
    if (decision.coarse && decision.edge < target && !state.denoise?.enabled
      && !holdingNativeDenoisePictureForFit() && !pendingCustomZoom()) {
      // Zoom can require the tiled renderer even for its reduced pass.
      // Interactive tier explicitly refuses tiles; refinement tier accepts
      // them while the coarse flag keeps the presentation truthful.
      await draw(() => renderGpuDraft(lane, { tier: "refinement", longEdge: responseCoarseLongEdge(target),
        coarse: true, reason: "zoom-current-coarse", action }));
    }
    // A failed, cancelled, or superseded coarse pass never cancels the exact
    // obligation. A newer zoom owns its own request and wins at presentation.
    if (!isCurrent() || state.session?.session_id !== sessionId || state.currentView !== lane
      || requiredProcessingLongEdge() !== target) return;
    if (!exactAtTarget()) {
      rendered = await draw(() => renderGpuDraft(lane, { tier: "refinement", longEdge: target, reason: "zoom-scale", action }));
    }
  } else {
    noteViewerPan();
  }
  return rendered;
}

function shouldKeepHdrGpuSurface(lane) {
  return lane === state.currentView
    && Boolean(state.gpuPreview?.available)
    && !state.comparePeekActive;
}

function setCustomZoom(percent, anchor = null, { continuous = false, replay = false, steps = 1 } = {}) {
  if (state.gradeOpen?.keepPicture) return;
  if (!continuous && !replay) discardQueuedZoom();
  const nextPercent = clamp(Number(percent) || 100, MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT);
  const previousPercent = state.zoomPercent;
  const previousFit = state.fitZoomPercent;
  const previousPaneFit = state.paneFitZoomPercent;
  const previousMode = state.zoomMode;
  const changed = previousMode !== "custom" || Math.abs(previousPercent - nextPercent) > 0.001;
  if (changed) globalThis.cancelGradeDenoiseSliderWork?.();
  const lane = state.currentView;
  const newIntent = (changed || pendingCustomZoom()) && !replay;
  const intent = { mode: "custom", percent: nextPercent, anchor, continuous };
  if (newIntent) {
    window.HDRGradeGesture?.zoomStep(previousPercent, nextPercent, continuous, steps);
    if (nextPercent <= previousFit + 0.001 && holdZoomForWholePicture(intent)) return;
  }
  const canvas = els.previewCanvas;
  const region = canvas.hdrFrameRegion;
  const highIsoViewport = nextPercent > previousFit + 0.001 && highIsoZoomActive(lane);
  // With no denoised base, expanding off the patch would uncover the
  // pre-enable grade. Use the same bounded handoff as a missing base.
  const cleanViewport = newIntent && region && nextPercent < previousPercent
    && nextPercent > previousFit + .001 && state.previewResolutionOverride === false
    && state.compareLayout === "single" && state.denoise?.controls?.method === "clean_grain"
    && !hasValidWholeBase(canvas, lane) && liveGradeGrainSelected(lane)
    && state.gpuPreview?.needsColdCleanGrainReduction?.(denoiseUnderlayerEdge());
  const checkCoverage = cleanViewport || newIntent && region && (highIsoViewport ? !hasHighIsoZoomBase(canvas, lane)
    && !hasColdHighIsoZoomCover(canvas, lane)
    : nextPercent < previousPercent && shouldHoldZoomForWholePicture(lane));
  const previousScroll = checkCoverage && { left: els.dropzone.scrollLeft, top: els.dropzone.scrollTop };
  const anchoredRect = anchor?.previewElement?.getBoundingClientRect();
  const oldRect = previewIsVisible()
    ? (anchoredRect?.width > 0 ? anchoredRect : activePreviewElement().getBoundingClientRect()) : null;
  const anchorX = anchor?.clientX ?? (els.dropzone.getBoundingClientRect().left + els.dropzone.clientWidth / 2);
  const anchorY = anchor?.clientY ?? (els.dropzone.getBoundingClientRect().top + els.dropzone.clientHeight / 2);
  // Scroll positions are reported in whole CSS pixels. Keep the exact
  // photo point for a stationary pointer so those roundings do not accumulate
  // over a wheel or trackpad burst. A moved pointer anchors its new point.
  const sessionId = state.session?.session_id;
  const oldAnchor = continuous && !replay && gradeZoomMoving() ? zoomMotionAnchor : null;
  const reuseAnchor = oldAnchor?.sessionId === sessionId && oldAnchor?.lane === lane
    && oldAnchor?.x === anchorX && oldAnchor?.y === anchorY;
  const normalizedX = reuseAnchor ? oldAnchor.normalizedX
    : oldRect?.width ? clamp((anchorX - oldRect.left) / oldRect.width, 0, 1) : 0.5;
  const normalizedY = reuseAnchor ? oldAnchor.normalizedY
    : oldRect?.height ? clamp((anchorY - oldRect.top) / oldRect.height, 0, 1) : 0.5;
  const previousAnchor = zoomMotionAnchor;
  zoomMotionAnchor = continuous && oldRect ? { sessionId, lane, x: anchorX, y: anchorY, normalizedX, normalizedY } : null;
  state.zoomMode = "custom";
  state.zoomPercent = nextPercent;
  applyZoomGeometry();

  if (oldRect) {
    const newRect = activePreviewElement().getBoundingClientRect();
    const left = els.dropzone.scrollLeft + newRect.left + normalizedX * newRect.width - anchorX;
    const top = els.dropzone.scrollTop + newRect.top + normalizedY * newRect.height - anchorY;
    els.dropzone.scrollLeft = left;
    els.dropzone.scrollTop = top;
    if (zoomMotionAnchor && (Math.abs(els.dropzone.scrollLeft - left) > 1
      || Math.abs(els.dropzone.scrollTop - top) > 1)) zoomMotionAnchor = null;
  }
  // Even above Fit, a wider view can uncover the old grade. Check the real
  // anchored layout (including clamped scrolling) before it can paint. If it
  // would leave the patch, restore the mounted view and refresh its base first.
  if (checkCoverage && !sharpPatchCoversViewport(region)) {
    if (highIsoViewport || cleanViewport) {
      const box = activePreviewElement().getBoundingClientRect();
      const bounds = els.dropzone.getBoundingClientRect();
      const left = els.dropzone.scrollLeft, top = els.dropzone.scrollTop;
      const nextAnchor = zoomMotionAnchor;
      intent.viewport = {
        edge: requiredProcessingLongEdge(), percent: nextPercent, cleanGrain: cleanViewport,
        measure: ({ width, height }) => visibleOutputRect(width, height, { includeWhole: true, box, bounds }),
        mount: () => {
          state.zoomMode = "custom";
          state.zoomPercent = nextPercent;
          zoomMotionAnchor = nextAnchor;
          applyZoomGeometry();
          els.dropzone.scrollLeft = left;
          els.dropzone.scrollTop = top;
          rememberZoomScroll();
          scheduleNavigationThumbnail({ continuous });
        },
      };
    }
    state.zoomMode = previousMode;
    state.zoomPercent = previousPercent;
    zoomMotionAnchor = previousAnchor;
    applyZoomGeometry();
    els.dropzone.scrollLeft = previousScroll.left;
    els.dropzone.scrollTop = previousScroll.top;
    // Measuring the discarded layout can hide its scrollbars. Restore the
    // mounted view's Fit threshold along with its scroll and zoom.
    state.fitZoomPercent = previousFit;
    state.paneFitZoomPercent = previousPaneFit;
    syncOverlayPlacement();
    holdZoomForWholePicture(intent);
    return;
  }
  const interrupted = newIntent && interruptHeldZoom(lane);
  if (changed) cancelGeometryUnderlayer();
  rememberZoomScroll();
  adoptCachedCleanGrainPatch(lane);
  const hadRegion = Boolean(els.previewCanvas.hdrFrameRegion);
  syncSharpPatchVisibility(lane);
  if (hadRegion && !els.previewCanvas.hdrFrameRegion) applyZoomGeometry();
  syncOverlayPlacement();
  scheduleNavigationThumbnail({ continuous });
  // A replay can return to the zoom it started from, whose sharp picture the
  // new base just hid.
  if (changed || replay || interrupted) scheduleZoomRefinement({ continuous });
}

function applyZoomGeometry() {
  if (state.gradeOpen?.keepPicture) return;
  const preview = activePreviewElement();
  const visible = previewIsVisible();
  els.dropzone.classList.toggle("zoom-custom", state.zoomMode === "custom");
  els.zoomFit.classList.toggle("active", state.zoomMode === "fit");
  els.zoomActual.classList.toggle("active", state.zoomMode === "custom" && Math.abs(state.zoomPercent - 100) < 0.01);
  if (!visible) {
    updateZoomReadout();
    return;
  }
  const applyingPerspective = state.perspectivePhase === "applying" && state.perspectiveApplyOperation?.signature;
  if (state.geometryPresentationPending && !state.perspectiveDraftFrame && !applyingPerspective) {
    updateZoomReadout();
    syncOverlayPlacement();
    return;
  }

  // Geometry can change the rendered frame's dimensions. Size the viewer from
  // the current bitmap, not the original source, or a crop is stretched back
  // into the source aspect ratio after it is applied.
  const canvasActive = preview === els.previewCanvas || preview === els.previewCanvas.parentElement;
  const { width: renderedWidth, height: renderedHeight } = canvasActive
    ? previewCanvasFrameSize() : { width: preview.naturalWidth, height: preview.naturalHeight };
  const renderedFrameWidth = Math.max(1, renderedWidth || state.session.source.width);
  const renderedFrameHeight = Math.max(1, renderedHeight || state.session.source.height);
  const renderedAspect = renderedFrameWidth / renderedFrameHeight;
  const interactiveRotateAngle = Number.parseFloat(
    preview.style.getPropertyValue("--interactive-rotate-angle"),
  ) || 0;
  const interactiveQuarterTurns = Math.round(Math.abs(interactiveRotateAngle) / 90) % 4;
  const interactiveRotationSwapsAxes = interactiveQuarterTurns % 2 === 1;
  const sessionId = state.session?.session_id || null;
  const geometrySignature = JSON.stringify(state.adjustments?.shared?.geometry || {});
  const retainedFrame = state.zoomReferenceFrame?.sessionId === sessionId
    && state.zoomReferenceFrame.geometrySignature !== geometrySignature ? state.zoomReferenceFrame : null;
  const previewFrameReady = canvasActive
    ? Boolean(state.gpuPreparedLane[state.currentView])
    : Boolean(preview.complete && preview.naturalWidth > 0);
  if (previewFrameReady && !retainedFrame && !interactiveRotationSwapsAxes && (
    !state.zoomReferenceFrame
    || state.zoomReferenceFrame.sessionId !== sessionId
    || state.zoomReferenceFrame.geometrySignature !== geometrySignature
  )) {
    state.zoomReferenceFrame = {
      sessionId,
      geometrySignature,
      longEdge: state.zoomReferenceFrame?.sessionId === sessionId
        ? state.zoomReferenceFrame.longEdge
        : Math.max(renderedFrameWidth, renderedFrameHeight),
      aspect: renderedAspect,
    };
  }
  // Settled/local previews can replace the interactive bitmap with a slightly
  // different proxy size (for example 726px -> the 768px settled minimum).
  // CSS geometry must use one stable per-session reference or every such swap
  // looks like a zoom and shifts the scroll position at custom magnification.
  // Keep one aspect for the whole geometry state. Interactive and settled
  // proxies can differ by a pixel after crop/rotation rounding; using each
  // bitmap's aspect made ordinary grading gestures appear to shift the image.
  // A geometry-signature change captures a new aspect, while tonal/color edits
  // can freely swap proxy resolution without changing viewport placement.
  const referenceLongEdge = state.zoomReferenceFrame?.sessionId === sessionId
    ? state.zoomReferenceFrame.longEdge
    : Math.max(renderedFrameWidth, renderedFrameHeight);
  const referenceAspect = state.zoomReferenceFrame?.sessionId === sessionId
    && state.zoomReferenceFrame.geometrySignature === geometrySignature
    && Number.isFinite(state.zoomReferenceFrame.aspect)
    ? state.zoomReferenceFrame.aspect
    : renderedAspect;
  // Actual-size and custom zoom are defined in source/output pixels, including
  // while Rotate is transforming the previously committed bitmap. Falling
  // back to the smaller proxy frame during a draft makes the image zoom out;
  // accepting the authoritative frame then jumps back to source size. Use the
  // transaction's original geometry because that is the bitmap currently
  // receiving the CSS transform. A committed handoff returns above while its
  // old bitmap is still mounted.
  const draftFrame = applyingPerspective || state.perspectiveDraftFrame?.signature === geometrySignature
    ? state.perspectiveDraftFrame : null;
  const draftScale = Math.min(1, perspectiveDraftLongEdge() / Math.max(state.session.source.width, state.session.source.height));
  const sourceFrame = draftFrame
    ? { width: draftFrame.width / draftScale, height: draftFrame.height / draftScale }
    : retainedFrame ? retainedFrame.sourceFrame
      : sourcePixelFrameDimensions(state.rotateDraftGeometry || state.adjustments?.shared?.geometry);
  if (!draftFrame && !retainedFrame && !state.rotateDraftGeometry && state.zoomReferenceFrame?.sessionId === sessionId) {
    state.zoomReferenceFrame.sourceFrame = sourceFrame;
  }
  const sourceWidth = sourceFrame?.width
    || (referenceAspect >= 1 ? referenceLongEdge : referenceLongEdge * referenceAspect);
  const sourceHeight = sourceFrame?.height
    || (referenceAspect >= 1 ? referenceLongEdge / referenceAspect : referenceLongEdge);
  const frameWidth = Math.max(1, els.dropzone.clientWidth);
  const frameHeight = Math.max(1, els.dropzone.clientHeight);
  const paneWidth = state.compareLayout === "side-horizontal" ? frameWidth / 2 : frameWidth;
  const paneHeight = state.compareLayout === "side-vertical" ? frameHeight / 2 : frameHeight;
  const photoFraming = window.HDRPhotoFramingUI?.settings();
  const showFraming = !state.cropMode && !geometryDraftActive()
    && (!["export","proof"].includes(state.activeWorkflow) || els.exportWithFrame?.checked !== false);
  const framed = window.HDRPhotoFraming?.layout(sourceWidth, sourceHeight, showFraming ? photoFraming : null)
    || {width:sourceWidth,height:sourceHeight};
  const fitSourceWidth = interactiveRotationSwapsAxes ? framed.height : framed.width;
  const fitSourceHeight = interactiveRotationSwapsAxes ? framed.width : framed.height;
  const deviceRatio = Math.max(1, Number(window.devicePixelRatio) || 1);
  const fitPercent = Math.min(paneWidth * deviceRatio / fitSourceWidth,
    paneHeight * deviceRatio / fitSourceHeight) * 100;
  // Compare can crop the displayed photo without changing its pixel
  // scale. Keep Grade's processing threshold on the same single-view
  // basis as gradeFitProcessingEdge. Navigation still fits each pane.
  state.paneFitZoomPercent = fitPercent;
  state.fitZoomPercent = state.activeWorkflow === "grade" && state.previewResolutionOverride === false
    ? Math.min(frameWidth * deviceRatio / fitSourceWidth, frameHeight * deviceRatio / fitSourceHeight) * 100
    : fitPercent;
  const percent = state.zoomMode === "fit" ? fitPercent : state.zoomPercent;
  const displayWidth = Math.max(1, sourceWidth * percent / (100 * deviceRatio));
  const displayHeight = Math.max(1, sourceHeight * percent / (100 * deviceRatio));
  const framedWidth=framed.width*percent/(100*deviceRatio),framedHeight=framed.height*percent/(100*deviceRatio);
  const visualDisplayWidth = interactiveRotationSwapsAxes ? framedHeight : framedWidth;
  const visualDisplayHeight = interactiveRotationSwapsAxes ? framedWidth : framedHeight;
  if(window.HDRPhotoFraming){
    for(const pane of [els.previewPrimaryPane,els.previewSecondaryPane])if(pane)
      window.HDRPhotoFraming.draw(pane,framed,photoFraming,{scale:percent/(100*deviceRatio),visible:showFraming && els.chromeProofImage?.style.display!=="block"});
    window.HDRPhotoFramingUI?.render();
  }

  const stageContentWidth = state.compareLayout === "side-horizontal" ? visualDisplayWidth * 2 : visualDisplayWidth;
  const stageContentHeight = state.compareLayout === "side-vertical" ? visualDisplayHeight * 2 : visualDisplayHeight;
  els.previewStage.style.width = `${Math.max(frameWidth, stageContentWidth)}px`;
  els.previewStage.style.height = `${Math.max(frameHeight, stageContentHeight)}px`;
  els.previewImage.style.width = `${displayWidth}px`;
  els.previewImage.style.height = `${displayHeight}px`;
  const pictureCanvas = els.previewCanvas;
  const pictureFrame = pictureCanvas.parentElement;
  const region = pictureCanvas.hdrFrameRegion;
  pictureFrame.toggleAttribute("data-region", Boolean(region));
  pictureFrame.toggleAttribute("data-grain-region", Boolean(region && pictureCanvas.hdrSharpDetail));
  if (region) {
    pictureFrame.style.width = `${displayWidth}px`;
    pictureFrame.style.height = `${displayHeight}px`;
    const detail = (pictureCanvas.hdrSharpDetail?.element || els.previewDenoiseDetail);
    const place = (element, bounds) => {
      element.style.left = `${100 * bounds.x / bounds.frameWidth}%`;
      element.style.top = `${100 * bounds.y / bounds.frameHeight}%`;
      element.style.width = `${100 * bounds.width / bounds.frameWidth}%`;
      element.style.height = `${100 * bounds.height / bounds.frameHeight}%`;
    };
    const surface = region.surfaceRegion;
    place(detail, surface ? { ...surface, frameWidth: region.frameWidth, frameHeight: region.frameHeight } : region);
    detail.style.clipPath = surface ? `inset(${100 * (region.y - surface.y) / surface.height}% `
      + `${100 * (surface.x + surface.width - region.x - region.width) / surface.width}% `
      + `${100 * (surface.y + surface.height - region.y - region.height) / surface.height}% `
      + `${100 * (region.x - surface.x) / surface.width}%)` : "";
    pictureCanvas.style.width = "100%";
    pictureCanvas.style.height = "100%";
  } else {
    pictureCanvas.style.width = `${displayWidth}px`;
    pictureCanvas.style.height = `${displayHeight}px`;
  }
  els.comparisonImage.style.width = `${displayWidth}px`;
  els.comparisonImage.style.height = `${displayHeight}px`;
  els.comparisonCanvas.style.width = `${displayWidth}px`;
  els.comparisonCanvas.style.height = `${displayHeight}px`;
  if (els.chromeProofImage) {
    els.chromeProofImage.style.width = `${framedWidth}px`;
    els.chromeProofImage.style.height = `${framedHeight}px`;
  }
  if (els.chromeProofWatermark) {
    els.chromeProofWatermark.style.width = `${framedWidth}px`;
    els.chromeProofWatermark.style.height = `${framedHeight}px`;
  }
  // Past 100% one source pixel covers more than one device pixel. Show it as
  // a flat square, the way an inspection zoom should; at and below 100% the
  // compositor keeps its smooth filtering so Fit does not alias.
  const magnified = percent > 100.5;
  for (const element of [els.previewCanvas, els.previewDenoiseDetail, els.comparisonCanvas, els.previewImage, els.comparisonImage]) {
    element.classList.toggle("pixel-magnified", magnified);
  }
  for (const layer of pictureCanvas.hdrSharpLayers || []) layer.element.classList.toggle("pixel-magnified", magnified);
  state.zoomPercent = percent;
  updateZoomReadout();
  syncOverlayPlacement();
}

function updateZoomReadout() {
  const percent = Math.max(0.01, state.zoomPercent || 100);
  if (document.activeElement !== els.zoomReadout) {
    els.zoomReadout.value = formatZoomPercent(percent);
  }
  els.zoomSlider.value = String(zoomPercentToSlider(clamp(percent, MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT)));
  els.zoomSlider.setAttribute("aria-valuetext", state.zoomMode === "fit" ? `Fit, ${formatZoomPercent(percent)}` : formatZoomPercent(percent));
  updateRangeVisual(els.zoomSlider);
}

function formatZoomPercent(percent) {
  const digits = percent < 10 ? 1 : 0;
  return `${Number(percent).toFixed(digits)}%`;
}

function commitZoomReadout() {
  const raw = els.zoomReadout.value.trim();
  if (/^fit/i.test(raw)) {
    setZoomMode("fit");
    return;
  }
  const percent = Number.parseFloat(raw.replace("%", ""));
  if (Number.isFinite(percent)) setCustomZoom(percent);
  else updateZoomReadout();
}

function stepZoom(direction) {
  const current = state.zoomPercent || 100;
  const epsilon = 0.001;
  const next = direction > 0
    ? ZOOM_STEPS.find((value) => value > current + epsilon) ?? MAX_ZOOM_PERCENT
    : [...ZOOM_STEPS].reverse().find((value) => value < current - epsilon) ?? MIN_ZOOM_PERCENT;
  setCustomZoom(next);
}

function handleViewerWheel(event) {
  if (event.isTrusted) window.HDRGradeForeground?.input();
  if (state.gradeOpen?.keepPicture) { event.preventDefault(); return; }
  const candidates = [activePreviewElement()];
  if (state.compareLayout !== "single") {
    if (els.comparisonCanvas.style.display !== "none") candidates.push(els.comparisonCanvas);
    if (els.comparisonImage.style.display !== "none") candidates.push(els.comparisonImage);
  }
  const preview = candidates.find((candidate) => {
    if (!candidate) return false;
    const rect = candidate.getBoundingClientRect();
    return event.clientX >= rect.left && event.clientX <= rect.right
      && event.clientY >= rect.top && event.clientY <= rect.bottom;
  });
  if (!preview) return;
  event.preventDefault();
  const delta = event.deltaMode === WheelEvent.DOM_DELTA_LINE
    ? event.deltaY * 16
    : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
      ? event.deltaY * els.dropzone.clientHeight
      : event.deltaY;
  if (!delta) return;
  const now = performance.now();
  const lane = state.currentView, session = state.session?.session_id;
  // A slow whole-picture refresh must not bank momentum below Fit. Ignore
  // the tail of this outward burst even if the picture finishes in the
  // middle of it. A reversal or explicit zoom still takes effect, and a new
  // burst can continue below Fit after the hold.
  if (wheelFitStop && delta > 0 && state.activeWorkflow === "grade" && wheelFitStop.lane === lane && wheelFitStop.session === session
    && (pendingCustomZoom() || now - wheelFitStop.at <= CONTINUOUS_ZOOM_SETTLE_MS)) {
    wheelFitStop.at = now;
    const task = pendingCustomZoom();
    if (task?.intent.mode === "fit" && task.intent.continuous) noteHeldZoomMotion(task, now);
    else if (state.zoomMode === "fit" && state.zoomRefinementTimer && state.zoomRefinementTimer === zoomMotionTimer) {
      scheduleZoomRefinement({ continuous: true });
    }
    return;
  }
  wheelFitStop = null;
  const requested = requestedZoomPercent();
  const nextPercent = clamp(requested * Math.exp(-delta * 0.0022), MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT);
  if (Math.abs(nextPercent - requested) <= 0.001) return;
  const fit = state.paneFitZoomPercent;
  if (delta > 0 && requested > fit && nextPercent <= fit && state.activeWorkflow === "grade"
    && (pendingCustomZoom() || zoomNeedsWholePicture(lane))) {
    wheelFitStop = { lane, session, at: now };
    // Use real Fit so the scale is calculated once the zoom scrollbars are
    // gone, not replayed as a custom percent measured with them present.
    setZoomMode("fit", { continuous: true });
    return;
  }
  queueContinuousZoom(nextPercent, { clientX: event.clientX, clientY: event.clientY, previewElement: preview });
}

function zoomPercentToSlider(percent) {
  return Math.log(percent / MIN_ZOOM_PERCENT) / Math.log(MAX_ZOOM_PERCENT / MIN_ZOOM_PERCENT) * 100;
}

function sliderToZoomPercent(value) {
  return MIN_ZOOM_PERCENT * Math.pow(MAX_ZOOM_PERCENT / MIN_ZOOM_PERCENT, clamp(value, 0, 100) / 100);
}

