// Selection work can outlast an input interval at native zoom. Finish one
// exact snapshot, then render the scheduler's newest pending edit, as Denoise
// already does. A source, lane or geometry change retires the snapshot. On
// release, a snapshot can present only if it still matches the latest edit.
function pacedPreviewInteraction(lane, reason) {
  if (!state.previewScheduler?.interacting) return false;
  if ((reason ?? state.renderCoordinator?.inFlight?.(lane)?.request.reason) === "drag-coarse") return true;
  if (typeof interactiveDraftGuaranteedTiled === "function" && interactiveDraftGuaranteedTiled(lane)) return true;
  if (state.denoise?.enabled) return true;
  const creativeLane = lane === "sdr" && state.adjustments?.sdr?.linked_to_hdr ? "hdr" : lane;
  const branch = state.adjustments?.[creativeLane];
  const film = branch?.film_look;
  if (film && branch.film_look_section_enabled !== false && (film.look_strength ?? 100) > 0
    && (film.film_stock !== "none" || film.grain_amount > 0)) return true;
  if (branch?.bloom_section_enabled !== false && branch?.bloom?.amount > 0) return true;
  if (branch?.hsl_section_enabled !== false
    && branch?.hsl?.channels?.some(channel => HDRHSL.active(channel.recipe))) return true;
  return state.adjustments?.shared?.local_adjustments_enabled !== false
    && localAdjustments().some(local => local.enabled !== false
      && HDRMaskExpression.firstLeaf(local.mask, "hue_range"));
}

function debouncePreview(lane = state.currentView) {
  clearZoomScopeRefresh();
  if (lane === "hdr" && state.adjustments?.sdr?.linked_to_hdr && state.currentView === "sdr") lane = "sdr";
  state.previewWatchdogRearms = 0;
  if (!state.previewScheduler) {
    queueGpuDraft(lane);
    window.clearTimeout(state.settleTimer);
    state.settleTimer = window.setTimeout(() => settlePreview(lane), 120);
    return;
  }
  state.previewScheduler.schedule(lane, state.previewGeneration[lane]);
}

function queueGpuDraft(lane = state.currentView) {
  state.gpuQueuedLane = lane;
  if (state.gpuRenderFrame !== null) return;
  state.gpuRenderFrame = requestAnimationFrame(() => {
    state.gpuRenderFrame = null;
    const queuedLane = state.gpuQueuedLane;
    state.gpuQueuedLane = null;
    renderGpuDraft(queuedLane).catch(() => null);
  });
}

/**
 * Whether a refused draft is going to be answered by work that is already
 * scheduled, so this path does not have to pay for a CPU frame.
 *
 * PERF-03. At Full a settled render takes seconds and every interactive draft
 * the scheduler dispatches during a drag is refused outright by the tiled
 * encoder -- but only after it has taken the supersession token, so the
 * settled render in flight comes back `superseded-during-render`. Answering
 * that with `renderPreviewForLane` rendered the whole frame on the CPU
 * backend: measured at 7 059 ms for a 7968 px source, with nothing on the
 * canvas while it ran, to produce the stale values the supersession had just
 * rejected.
 *
 * Being superseded is not a failure, and the frame already on screen is a
 * better answer than a slow render of values the user has moved past. But
 * standing down is only safe when something else is certainly coming. An
 * earlier attempt keyed this on `gpuDraftInFlight` being non-null, which is
 * true for refusals that nothing follows, and the viewer never reached Ready
 * at all.
 *
 * So the test is the scheduler's own image generation. `schedule()` bumps it
 * and arms a settle in the same call, so a generation newer than this task's
 * means a newer settle is already armed and will present. Every other
 * refusal, and any supersession that did not come from newer input, still
 * falls back exactly as before.
 */
function supersededByScheduledWork(task) {
  if (state.lastGpuDraftRefusal?.reason !== "superseded-during-render") return false;
  const scheduler = state.previewScheduler;
  if (!scheduler || task?.imageGeneration === undefined) return false;
  return task.imageGeneration !== scheduler.generations.image;
}

/**
 * A renderer generation can lose ownership while it is awaiting a proxy,
 * mask, or highlight reduction. That is cancellation, not a reason to switch
 * execution engines. At Full the CPU fallback is deliberately bounded and
 * may refuse graphs (locals and spatial film are two examples) that the next
 * GPU generation can render exactly. Showing that CPU refusal between two GPU
 * generations turns an ordinary latest-wins race into a false Unavailable.
 */
function transientGpuRefusal(refusal = state.lastGpuDraftRefusal?.reason) {
  const reason = String(refusal || "");
  return reason === "superseded-during-render"
    || reason.startsWith("superseded-")
    // The coordinator's name for the same thing: a queued render replaced by
    // a newer one before it was dispatched.
    || reason === "coalesced-by-newer-render"
    || reason === "geometry-after-offscreen"
    || reason === "grain-reduction-deferred-during-zoom"
    // One GPU retry is already scheduled: keep the frame, no CPU picture yet.
    || reason.startsWith("gpu-retry-scheduled:")
    || reason.startsWith("peak:newer-render-started")
    || reason.startsWith("peak:application-not-current")
    || (reason.startsWith("tiled-encode-failed:") && reason.includes("superseded"));
}

function previewSourceCapacityRefused() {
  return state.lastGpuDraftRefusal?.reason === "preview-source-capacity";
}

function nativeGeometryViewportActive(lane, longEdge = requiredProcessingLongEdge(), capacityRecovery = false) {
  if (state.activeWorkflow !== "grade" || lane !== state.currentView || geometryTransformIsNeutral()
    || state.gpuPreview?.executionOverride === "direct") return false;
  const region = els.previewCanvas.hdrFrameRegion;
  if (capacityRecovery || (region?.capacityRecovery && state.acceptedPresentation?.processedLongEdge === longEdge
    && state.acceptedPresentation.geometrySignature === geometrySignature())) return true;
  if (longEdge !== previewTargetLongEdge("full")) return false;
  const layout = geometryViewportLayout();
  if (!layout) return false;
  if (state.zoomMode === "fit") return layout.fitScale >= 1;
  if (state.zoomMode !== "custom") return false;
  if (state.zoomPercent >= 100) return true;
  const { frame, horizontal, vertical, dpr } = layout;
  const scale = state.zoomPercent / (100 * dpr);
  return frame.width * scale * horizontal > els.dropzone.clientWidth
    || frame.height * scale * vertical > els.dropzone.clientHeight;
}

function geometryViewportLayout() {
  const frame = sourcePixelFrameDimensions();
  if (!frame) return null;
  const dropzone = els.dropzone;
  const horizontal = state.compareLayout === "side-horizontal" ? 2 : 1;
  const vertical = state.compareLayout === "side-vertical" ? 2 : 1;
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const framed = window.HDRPhotoFraming?.layout(frame.width, frame.height, window.HDRPhotoFramingUI?.settings()) || frame;
  return { frame, framed, horizontal, vertical, dpr,
    fitScale: Math.min(dropzone.clientWidth * dpr / (horizontal * framed.width),
      dropzone.clientHeight * dpr / (vertical * framed.height)) };
}

function nativeGeometryOutputRect(frameSize) {
  const { width, height } = frameSize;
  if (state.zoomMode === "fit") return { x: 0, y: 0, width, height };
  if (!state.geometryPresentationPending && state.zoomReferenceFrame?.geometrySignature === geometrySignature()) {
    const visible = visibleOutputRect(width, height, { includeWhole: true, element: activePreviewElement() });
    if (visible) return visible;
  }
  const layout = geometryViewportLayout();
  if (!layout) return null;
  const { frame, framed, horizontal, vertical, dpr } = layout;
  const dropzone = els.dropzone;
  const scale = state.zoomPercent / (100 * dpr);
  const stageWidth = Math.max(dropzone.clientWidth, framed.width * scale * horizontal);
  const stageHeight = Math.max(dropzone.clientHeight, framed.height * scale * vertical);
  const regionAt = (output, display, stage, paneCount, view, scroll) => {
    const pane = paneCount === 2 && els.previewStage?.dataset?.primaryLane === "sdr" ? 1 : 0;
    const center = (pane + 0.5) * stage / paneCount;
    const origin = center - display / 2;
    const near = Math.min(Math.max(0, stage - view), Math.max(0, scroll));
    const start = Math.max(0, Math.floor((near - origin) * output / display));
    const end = Math.min(output, Math.ceil((near + view - origin) * output / display));
    return { start, length: Math.max(0, end - start) };
  };
  const columns = regionAt(width, frame.width * scale, stageWidth, horizontal, dropzone.clientWidth, dropzone.scrollLeft);
  const rows = regionAt(height, frame.height * scale, stageHeight, vertical, dropzone.clientHeight, dropzone.scrollTop);
  return columns.length && rows.length ? { x: columns.start, y: rows.start, width: columns.length, height: rows.length } : null;
}

function resumeOffscreenGeometryPreview(lane) {
  const pending = state.offscreenGeometryPreview;
  if (!pending) return false;
  if (pending.lane !== lane || !pending.isCurrent()) {
    state.offscreenGeometryPreview = null;
    return false;
  }
  if (pending.resuming || !nativeGeometryOutputRect(pending.frameSize)) return true;
  pending.resuming = true;
  void renderGpuDraft(lane, pending.options).then((rendered) => {
    if (rendered && pending.isCurrent()) debounceOverlayAndScopes();
  }).catch((error) => console.warn("Preview after scrolling failed.", error)).finally(() => {
    if (state.offscreenGeometryPreview !== pending) return;
    state.offscreenGeometryPreview = null;
    if (pending.isCurrent()) finishFailedGeometryHandoff();
  });
  return true;
}

let geometryUnderlayerTask = null;

function cancelGeometryUnderlayer({ runningOnly = false } = {}) {
  const task = geometryUnderlayerTask;
  // An already-running idle draw yields to scopes, but a queued refresh
  // can run after the scopes have unwound instead of being silently lost.
  if (runningOnly && (!task || task.timer != null)) return;
  geometryUnderlayerTask = null;
  if (task) {
    window.clearTimeout(task.timer);
    state.renderCoordinator?.cancelUnderlayer(task.lane);
  }
}

function drawResidentGradeUnderlayer(lane, edge, generation, isCurrent) {
  return state.renderCoordinator?.submit({
    lane, longEdge: edge, applicationGeneration: generation, reason: "grade-underlayer",
    backgroundUnderlayer: true, hideStatus: false, isCurrent,
  });
}

function scheduleGradeUnderlayer(lane) {
  const canvas = els.previewCanvas;
  const accepted = state.acceptedPresentation;
  if (state.activeWorkflow !== "grade" || lane !== state.currentView || state.zoomMode !== "custom"
    || !canvas.hdrFrameRegion || regionCoversWholeFrame(canvas.hdrFrameRegion) || canvas.hdrCpuMicroRegion || hasValidWholeBase(canvas, lane)
    || pendingCustomZoom() || state.previewScheduler?.interacting || denoiseNoiseViewActive(lane)
    || accepted?.lane !== lane || accepted?.generation !== state.previewGeneration[lane]) return;
  if (geometryUnderlayerTask?.key === currentWholeFrameKey(lane)) return;
  cancelGeometryUnderlayer();
  const generation = state.previewGeneration[lane];
  const key = currentWholeFrameKey(lane);
  const task = geometryUnderlayerTask = { lane, key, timer: null };
  const isCurrent = () => geometryUnderlayerTask === task && state.activeWorkflow === "grade"
    && state.currentView === lane && state.zoomMode === "custom"
    && currentWholeFrameKey(lane) === key && !geometryDraftActive() && !state.comparePeekActive
    && !state.beforePeekWanted && !state.comparePendingPeek && !state.previewScheduler?.interacting;
  const deadline = performance.now() + 380;
  const dispatch = async () => {
    task.timer = null;
    try {
      if (!isCurrent() || hasValidWholeBase(canvas, lane)) {
        if (geometryUnderlayerTask === task) geometryUnderlayerTask = null;
        return;
      }
      const renderer = state.gpuPreview;
      if (renderer?.activeRenderCount || renderer?.activeScopeCount || state.zoomRefinementTimer
        || state.zoomRefinementInFlight || state.gpuScopeRequestInFlight || state.pendingGpuScopeRequest
        || state.scopeRequestInFlight || state.pendingScopeRequest || navigationThumbnail.controller
        || !state.renderCoordinator?.canStartUnderlayer(lane)) {
        if (performance.now() < deadline) {
          task.timer = window.setTimeout(dispatch, 35);
          return;
        }
      } else await drawResidentGradeUnderlayer(lane, denoiseUnderlayerEdge(), generation, isCurrent);
    } catch {
      // Optional work; an explicit zoom-out can request a normal whole picture.
    }
    if (geometryUnderlayerTask === task) geometryUnderlayerTask = null;
  };
  task.timer = window.setTimeout(dispatch, 175);
}

let previewCapacityRecovery = null;

function clearPreviewCapacityRecovery() {
  if (previewCapacityRecovery) window.clearTimeout(previewCapacityRecovery.timer);
  previewCapacityRecovery = null;
}

function schedulePreviewCapacityRecovery(error, lane, sessionId, generation, tier, longEdge) {
  const zoomMode = state.zoomMode;
  const zoomPercent = state.zoomPercent;
  const revision = state.editRevision;
  const current = () => state.session?.session_id === sessionId && lane === state.currentView
    && generation === state.previewGeneration[lane] && revision === state.editRevision
    && zoomMode === state.zoomMode && zoomPercent === state.zoomPercent && !geometryDraftActive();
  const retryAfter = error.retryAfter ?? performance.now() + 4000;
  const key = JSON.stringify([sessionId, lane, generation, revision, tier, longEdge, retryAfter]);
  if (previewCapacityRecovery?.key === key) return;
  clearPreviewCapacityRecovery();
  const timer = window.setTimeout(async () => {
    previewCapacityRecovery = null;
    if (!current() || !state.previewUnavailableReason) return;
    try {
      const rendered = await renderGpuDraft(lane, { longEdge, tier, reason: "source-capacity-recovery",
        viewport: nativeGeometryViewportActive(lane, longEdge, true) ? true : undefined });
      if (rendered && current()) debounceOverlayAndScopes();
    } catch (error) {
      if (current()) console.warn("Preview capacity recovery failed.", error);
    }
  }, Math.max(0, Math.ceil(retryAfter - performance.now())));
  previewCapacityRecovery = { key, timer };
}

async function settlePreview(lane = state.currentView, task = {}) {
  if (!state.session || state.denoise?.enabled || task.action || state.gradeOpen?.action) {
    return settlePreviewInner(lane, task, task.action ?? state.gradeOpen?.action);
  }
  const action = globalThis.HDRDiagnostics?.start("grade", "settle_preview", gradeDiagnosticPhoto(), { lane });
  try {
    const result = await settlePreviewInner(lane, task, action);
    action?.finish(result === false ? "cancelled" : "success",
      result === false ? { route: "refused", reason: "superseded" } : {});
    return result;
  } catch (error) {
    action?.finish("error", { level: "error", route: "refused", reason: "preview_failed" });
    throw error;
  }
}

async function settlePreviewInner(lane, task, action) {
  const sessionId = state.session?.session_id;
  const signature = state.geometryPresentationPending ? geometrySignature() : null;
  const generation = state.previewGeneration[lane];
  const workGeneration = state.gradeWorkGeneration;
  try {
    const result = await settlePreviewFrame(lane, task, action);
    if (result !== false && generation === state.previewGeneration[lane] && task.isCurrent?.() !== false) {
      scheduleGradeUnderlayer(lane);
    }
    return result;
  } finally {
    if (signature && state.geometryPresentationPending && state.session?.session_id === sessionId
      && lane === state.currentView && generation === state.previewGeneration[lane]
      && workGeneration === state.gradeWorkGeneration && signature === geometrySignature()
      && !state.zoomRefinementTimer && !state.zoomRefinementInFlight
      && !geometryDraftActive() && task.isCurrent?.() !== false
      && !state.offscreenGeometryPreview?.isCurrent()
      && (task.applicationGeneration === undefined || task.applicationGeneration === generation)) {
      finishFailedGeometryHandoff();
    }
  }
}

async function settlePreviewFrame(lane, task, action) {
  const workGeneration = state.gradeWorkGeneration;
  // Rotate/Straighten is an explicit Apply/Cancel transaction. A scheduler
  // task left resident by an earlier grading gesture must never settle the
  // transient geometry on slider release.
  if (!state.session || state.rotateDraftGeometry || state.perspectiveMode) return false;
  if (await syncGlobalEditState() === false) return false;
  if (workGeneration !== state.gradeWorkGeneration) return false;
  // A local slider's `change` handler persists its optimistic value through
  // the serialized edit queue. The scheduler's settle timer is independent of
  // that request and can otherwise snapshot the old revision while the new
  // mask/grade is still being committed. At Full that stale GPU generation is
  // cancelled, then the bounded CPU fallback truthfully refuses locals. Wait
  // for the queue that was present when settling began so the authoritative
  // pass always snapshots one coherent revision.
  const pendingEdits = state.editCommandQueue;
  if (pendingEdits && await pendingEdits === false) return false;
  if (workGeneration !== state.gradeWorkGeneration) return false;
  if (!state.session || state.rotateDraftGeometry || state.perspectiveMode) return false;
  if (task.isCurrent?.() === false) return false;
  if (task.applicationGeneration !== undefined
    && task.applicationGeneration !== state.previewGeneration[lane]) return false;
  if (!task.localCommit
    && state.acceptedPresentation?.lane === lane
    && state.acceptedPresentation.exact
    && state.acceptedPresentation.generation === state.previewGeneration[lane]
    && state.acceptedPresentation.geometrySignature === geometrySignature()
    && state.acceptedPresentation.processedLongEdge === refinementProxyLongEdge()
    && presentationCoversView(lane, state.acceptedPresentation)) {
    // Keeping the exact drag frame emits no new presentation event. Now
    // that the edit is synced, wake its pending Peak Fit measurement.
    wakePendingHighlightAnchor(lane);
    prepareInactivePreview();
    window.HDRProofing?.settled(lane);
    return true;
  }
  const display = lane === state.currentView;
  const detailRestore = state.detailInteractionRestore?.lane === lane
    && state.detailInteractionRestore.longEdge === refinementProxyLongEdge()
    ? state.detailInteractionRestore.longEdge
    : null;
  const longEdge = detailRestore || settledProxyLongEdge();
  if (state.detailInteractionRestore?.lane === lane) state.detailInteractionRestore = null;
  const tier = longEdge >= refinementProxyLongEdge() ? "refinement" : "settled";
  if (display) {
    if (gpuPreviewEligible(lane)) {
      const options = { longEdge, tier, action, preservePicture: task.preservePicture,
        reason: task.imageGeneration !== undefined || task.localCommit ? "grade-edit-settle" : tier };
      let rendered = await renderGpuDraft(lane, options);
      if (task.isCurrent?.() === false) return false;
      if (!rendered && state.offscreenGeometryPreview?.isCurrent()) return false;
      // Latest-wins cancellation is expected while a mask proxy or edit
      // revision changes underneath a Full render. If this is still the
      // current scheduler task, retry once after the serialized edit queue has
      // drained. One bounded retry recovers the real result without turning a
      // normal GPU handoff into an unsupported CPU Full request.
      if (!rendered && transientGpuRefusal() && !supersededByScheduledWork(task)) {
        const retryEdits = state.editCommandQueue;
        if (!retryEdits || await retryEdits !== false) {
          const schedulerCurrent = !state.previewScheduler
            || task.imageGeneration === undefined
            || state.previewScheduler.current?.imageGeneration === task.imageGeneration;
          const applicationCurrent = task.applicationGeneration === undefined
            || task.applicationGeneration === state.previewGeneration[lane];
          if (schedulerCurrent && applicationCurrent && lane === state.currentView) {
            rendered = await renderGpuDraft(lane, options);
          }
        }
      }
      if (rendered) await refreshOverlay(longEdge);
      else if (!supersededByScheduledWork(task) && !transientGpuRefusal() && !previewSourceCapacityRefused()) {
        state.cpuFallbacks.settle.push(state.lastGpuDraftRefusal?.reason || "unknown");
        await renderPreviewForLane(lane, true, longEdge, { showProgress: false, denoiseFallback: state.denoise?.enabled, action });
      }
    } else {
      await renderPreviewForLane(lane, true, longEdge, { showProgress: false, action });
    }
    prepareInactivePreview();
  } else {
    state.previewScheduler?.scheduleInactive(lane, state.previewGeneration[lane]);
  }
  window.HDRProofing?.settled(lane);
}

async function refinePreview(lane, task = {}) {
  if (!state.session || geometryDraftActive() || !previewNeedsRefinement() || lane !== state.currentView) return;
  if (task.applicationGeneration !== undefined && task.applicationGeneration !== state.previewGeneration[lane]) return;
  // Let an in-flight render finish first. Superseding it would throw away work
  // that has already loaded its source and measured its highlight peak, and
  // that render may well leave nothing for refinement to do.
  if (state.gpuDraftInFlight) {
    await state.gpuDraftInFlight.catch(() => null);
    if (!state.session || geometryDraftActive() || !previewNeedsRefinement() || lane !== state.currentView) return;
    if (task.applicationGeneration !== undefined && task.applicationGeneration !== state.previewGeneration[lane]) return;
  }
  const generation = state.previewGeneration[lane];
  const signature = geometrySignature();
  const targetLongEdge = refinementProxyLongEdge();
  markRefining();
  const rendered = gpuPreviewEligible(lane)
    ? await renderGpuDraft(lane, { longEdge: targetLongEdge, tier: "refinement" })
    : false;
  if (rendered || geometryDraftActive() || !previewNeedsRefinement() || lane !== state.currentView || targetLongEdge !== refinementProxyLongEdge()) return;
  if (transientGpuRefusal() || previewSourceCapacityRefused()) return;
  state.cpuFallbacks.refine.push(state.lastGpuDraftRefusal?.reason || "unknown");
  await renderPreviewForLane(lane, true, targetLongEdge, { showProgress: false, denoiseFallback: state.denoise?.enabled });
  if (generation !== state.previewGeneration[lane] || signature !== geometrySignature() || !previewNeedsRefinement()) return;
}

function debounceOverlayAndScopes() {
  window.clearTimeout(state.refreshTimer);
  state.refreshTimer = window.setTimeout(async () => {
    renderOverlayPresetNote();
    await refreshOverlay();
    await refreshScopes();
  }, 120);
}

function refreshOverlayAndScopesImmediately() {
  window.clearTimeout(state.refreshTimer);
  renderOverlayPresetNote();
  if (state.adjustments.shared.overlay_mode === "off") clearPreviewOverlay();
  void (async () => {
    await refreshOverlay();
    await refreshScopes();
  })();
}

async function refreshPreview(options = {}) {
  const longEdge = window.HDRWholeImagePreviewPipe.edgeFor("fitPlaceholder", state.session?.preview?.long_edge || 1600);
  return renderPreviewForLane(state.currentView, true, longEdge, options);
}

async function renderPreviewForLane(
  lane,
  displayWhenReady,
  longEdge = 1600,
  options = {},
) {
  if (!state.session || geometryDraftActive()) return false;
  if (displayWhenReady && state.activeWorkflow === "grade" && state.denoise?.enabled
      && state.denoise.controls.method === "high_iso" && !state.denoiseRuntime[lane]?.showOriginal
      && !highIsoUnavailable(lane)) return false;
  if (state.rawRedevelopGeneration != null && state.rawRedevelopGeneration === state.importGeneration) return false;
  const sessionId = state.session.session_id;
  const workGeneration = state.gradeWorkGeneration;
  if (await syncGlobalEditState() === false || state.session?.session_id !== sessionId
    || workGeneration !== state.gradeWorkGeneration) return false;
  if (geometryDraftActive()) return false;
  const memoryFallback = displayWhenReady && state.lastGpuDraftRefusal?.lane === lane
    && state.lastGpuDraftRefusal.reason === "app-memory-ceiling";
  if (memoryFallback) {
    // The rejected size can be native even when only a screen-sized picture
    // is visible. Do not replace a refused GPU allocation with a native CPU
    // allocation; keep the old picture until this smaller one is decoded.
    longEdge = Math.min(longEdge, denoiseUnderlayerEdge());
    const { isCurrent } = options;
    const { acceptedPresentation, zoomMode, zoomPercent } = state;
    options = { ...options, denoiseFallback: true, memoryFallback: true,
      memoryFallbackCurrent: () => state.acceptedPresentation === acceptedPresentation && state.currentView === lane
        && state.zoomMode === zoomMode && state.zoomPercent === zoomPercent && isCurrent?.() !== false,
    };
  }
  const raw = options.raw ?? !state.gpuPreview?.available;
  const viewport = !options.wholePicture && displayWhenReady && lane === state.currentView && !state.comparePeekActive
    && cpuMicroPreviewSelected(lane, options.denoiseFallback)
    ? cpuMicroViewport(lane) : null;
  const key = JSON.stringify([sessionId, state.editRevision, state.previewGeneration[lane],
    geometrySignature(), longEdge, displayWhenReady, raw, Boolean(options.denoiseFallback), memoryFallback, localsBypassed(),
    state.localPreviewDirty && !localsBypassed() ? localAdjustments() : null, viewport]);
  const inflight = state.cpuPreviewInflight ||= new Map();
  const previous = inflight.get(lane);
  // Scheduler settle, scopes and lane preparation can ask for the same CPU
  // image while it is still computing. Aborting and restarting that request
  // wastes the backend work and can prevent any current frame from finishing.
  if (previous?.key === key) return previous.promise;
  const action = options.action ?? state.gradeOpen?.action;
  const record = { key, sessionId, generation: state.previewGeneration[lane], promise: null };
  const render = async () => {
    if (viewport) {
      const regional = await renderCpuMicroViewport(lane, viewport, action);
      if (regional !== null) return regional;
    }
    return renderPreviewForLaneInner(lane, displayWhenReady, longEdge, { ...options, raw, action });
  };
  const method = state.denoise?.enabled && !state.denoiseRuntime?.[lane]?.showOriginal && state.denoise.controls.method;
  record.promise = method && displayWhenReady ? trackGrainCpuWork(lane, method, render) : render();
  inflight.set(lane, record);
  try {
    return await record.promise;
  } finally {
    if (inflight.get(lane) === record) {
      inflight.delete(lane);
      globalThis.wakeNavigationThumbnail?.();
    }
  }
}

function previewDiagnosticReason(reason) {
  const [code, kind] = String(reason || "renderer-returned-nothing").split(":", 2);
  if (code === "gpu-failed" || code === "gpu-retry-scheduled") {
    return ({ validation: "gpu_validation_error", transport: "transport_timeout", "device-lost": "device_lost",
      allocation: "gpu_allocation_failed" })[kind] || "gpu_render_failed";
  }
  return code.toLowerCase().replace(/[^a-z0-9]+/g, "_");
}

function cpuPreviewReason(lane) {
  if (state.renderingMode === "cpu") return "user-selected-cpu";
  if (!state.gpuPreview?.available) return `gpu-unavailable: ${state.gpuPreview?.detail || "no adapter"}`.slice(0, 1024);
  if (state.gpuFailurePolicy?.disabledFor?.(state.session?.session_id ?? null)) return "gpu-disabled-after-session-failure";
  if (!state.gpuPreview.supportsLocalAdjustments(lane, localsBypassed() ? [] : localAdjustments())) return "unsupported-local-adjustments";
  const refusal = state.lastGpuDraftRefusal;
  return refusal?.lane === lane
    ? `${refusal.reason}${refusal.detail ? `: ${refusal.detail}` : ""}`.slice(0, 1024)
    : "backend-preview-requested";
}

const CPU_PREVIEW_MAX_LONG_EDGE = 16384;  // PreviewRequest.long_edge limit in models.py

async function renderPreviewForLaneInner(
  lane,
  displayWhenReady,
  longEdge = 1600,
  { showProgress = true, progressSteps = [12, 76, 92], raw = !state.gpuPreview?.available,
    denoiseFallback = false, memoryFallback = false, memoryFallbackCurrent = null, action = null, wholePicture = false,
    isCurrent = () => true } = {},
) {
  // Perspective owns its transient preview until Apply/Cancel. Revision-based
  // renders still contain the committed geometry, even when the controls reset.
  if (!state.session || geometryDraftActive()) return false;
  const sessionId = state.session.session_id;
  const workGeneration = state.gradeWorkGeneration;
  if (await syncGlobalEditState() === false) return false;
  if (workGeneration !== state.gradeWorkGeneration || geometryDraftActive()
    || state.session?.session_id !== sessionId || memoryFallbackCurrent?.() === false || !isCurrent()) return false;
  if (raw) return renderRawPreviewForLane(lane, displayWhenReady, longEdge, { showProgress, action, wholePicture });
  const cached = state.previewCache[lane];
  const generation = state.previewGeneration[lane];
  const signature = geometrySignature();
  const microKey = microGrainPreviewKey(lane);
  if (cached?.generation === generation && cached.geometrySignature === signature
    && (cached.microKey ?? null) === microKey
    && (cached.requestedLongEdge || cached.longEdge || 0) >= longEdge) {
    if (displayWhenReady && state.currentView === lane && !state.comparePeekActive) {
      const shown = await showCachedPreview(lane, { skipGpu: denoiseFallback, isCurrent });
      renderCompareStatus();
      return shown;
    }
    renderCompareStatus();
    return true;
  }

  state.previewControllers[lane]?.abort();
  const controller = new AbortController();
  state.previewControllers[lane] = controller;
  if (displayWhenReady && showProgress) setPreviewMessage(gradePreviewLoadingLabel() || `Rendering ${lane.toUpperCase()} preview...`, progressSteps[0]);

  const response = await fetch(`/api/session/${state.session.session_id}/preview/${lane}`, {
    method: "POST",
    headers: grainCpuPreviewHeaders(lane, action),
    body: JSON.stringify({
      edit_revision: state.editRevision,
      include_locals: !localsBypassed(),
      background_preview: !displayWhenReady,
      ...microGrainPreviewRequest(lane),
      local_adjustments: state.localPreviewDirty && !localsBypassed()
        ? localAdjustments()
        : null,
      // The backend renders CPU previews up to 16384 px. For larger pictures
      // (line scans, panoramas) show that size scaled up rather than nothing.
      cpu_fallback_reason: cpuPreviewReason(lane),
      long_edge: Math.min(longEdge, CPU_PREVIEW_MAX_LONG_EDGE),
      execution: cpuPreviewExecution(longEdge, wholePicture),
      hdr_display: mediaQueryMatch("(dynamic-range: high)"),
    }),
    signal: controller.signal,
  }).catch((error) => {
    if (error.name === "AbortError") return { aborted: true };
    console.error(error);
    return null;
  });
  if (!response || response.aborted) return;
  const requestIsCurrent = () => controller === state.previewControllers[lane]
    && !geometryDraftActive()
    && state.session?.session_id === sessionId && memoryFallbackCurrent?.() !== false && isCurrent()
    && generation === state.previewGeneration[lane]
    && microKey === microGrainPreviewKey(lane)
    && signature === geometrySignature();
  if (response.status === 409) {
    const payload = await safeJson(response);
    if (payload?.code === "strip_execution_refused" && displayWhenReady && requestIsCurrent()) {
      const reasons = Array.isArray(payload.refusals) && payload.refusals.length
        ? ` ${payload.refusals.join(", ")}.`
        : "";
      markStripPreviewUnavailable(lane, payload, reasons);
    } else if (displayWhenReady && showProgress && requestIsCurrent()) {
      setPreviewMessage(gradePreviewLoadingLabel() || "A newer adjustment replaced this render.", progressSteps[0]);
    }
    return false;
  }
  if (!response.ok) {
    const payload = await safeJson(response);
    if (displayWhenReady && requestIsCurrent()) {
      const detail = payload?.detail || "Preview failed to render.";
      setPreviewError(detail);
      // A CPU preview failure moves the
      // viewer to Unavailable and keeps the last valid presentation. Clearing
      // the image here destroyed a good frame because a later one failed.
      if (memoryFallback || state.acceptedPresentation?.lane === lane) markPreviewUnavailable(detail);
      else {
        clearPreviewImage();
        clearPreviewOverlay();
      }
    }
    return false;
  }

  if (displayWhenReady && showProgress) setPreviewMessage(gradePreviewLoadingLabel() || "Processing complete. Decoding preview...", progressSteps[1]);
  const previewInfo = previewInfoFromResponse(response, lane);
  const reducedEdge = Number(response.headers.get("X-Preview-Reduced-Edge")) || null;
  const grainRoute = backendGrainFrame(lane, reducedEdge);
  const processedEdge = reducedEdge || longEdge;
  const memoryNotice = memoryFallback && processedEdge < refinementProxyLongEdge()
    ? "The app was short of shared memory, so this preview is reduced. Export is full size." : "";
  let width = Number(response.headers.get("X-Image-Width"));
  let height = Number(response.headers.get("X-Image-Height"));
  const scopePeakHeader = response.headers.get("X-Scope-Peak");
  const responseScopePeak = scopePeakHeader === null ? null : Number(scopePeakHeader);
  const blob = await response.blob();
  if (!requestIsCurrent()) return false;
  const url = URL.createObjectURL(blob);
  if (!(width > 0 && height > 0)) {
    try {
      const decoded = await decodePreviewImage(url);
      width = decoded.naturalWidth;
      height = decoded.naturalHeight;
    } catch (error) {
      URL.revokeObjectURL(url);
      if (requestIsCurrent()) setPreviewError(error.message);
      return false;
    }
    if (!requestIsCurrent()) { URL.revokeObjectURL(url); return false; }
  }
  const previous = state.previewCache[lane];
  if (previous?.url) URL.revokeObjectURL(previous.url);
  state.previewCache[lane] = { url, generation, longEdge: Math.max(width, height) || longEdge, requestedLongEdge: longEdge, reducedEdge, memoryNotice, grainRoute, width, height, microKey, geometrySignature: signature, scopePeak: Number.isFinite(responseScopePeak) ? responseScopePeak : null };
  if (displayWhenReady && state.currentView === lane && !state.comparePeekActive) {
    if (showProgress) setPreviewMessage(gradePreviewLoadingLabel() || "Presenting preview...", progressSteps[2]);
    const keptGpuSurface = !denoiseFallback && !reducedEdge && shouldKeepHdrGpuSurface(lane)
      && await renderGpuDraft(lane)
      && state.gpuSurfaceHdr;
    if (!requestIsCurrent()) return false;
    if (!keptGpuSurface) {
      setGpuSurfaceHdr(lane, false);
      state.previewInfoByLane[lane] = previewInfo;
      if (!await applyPreviewUrl(url, () => requestIsCurrent() && !state.comparePeekActive && lane === state.currentView)) return false;
      if (memoryFallback) {
        els.previewCanvas.hdrWholeFrame = null;
        els.previewCanvas.width = 1;
        els.previewCanvas.height = 1;
      }
      state.previewInfo = previewInfo;
      acceptPresentation(lane, processedEdge >= refinementProxyLongEdge() ? "refinement" : "settled", width, height, previewInfo.transport, denoiseFallback || !gpuPreviewEligible(lane) ? "CPU/backend" : "", null, generation, null, processedEdge, responseScopePeak, false, false, memoryNotice || describeReducedDenoisePreview(reducedEdge), grainRoute);
      els.scopeKindLabel.textContent = lane.toUpperCase();
      renderReadouts();
    }
  } else {
    state.previewInfoByLane[lane] = previewInfo;
  }
  renderCompareStatus();
  return true;
}

// A bounded picture is drawn whole: strips refuse locals and spatial Film.
function cpuPreviewExecution(longEdge, wholePicture = false) {
  return wholePicture || longEdge < previewTargetLongEdge("full") ? "whole" : previewExecutionForTier();
}

function cpuMicroPreviewSelected(lane, fallback = false) {
  const settings = state.denoise;
  const runtime = state.denoiseRuntime?.[lane];
  return state.activeWorkflow === "grade"
    && settings?.enabled && settings.controls.method === "micro_grain" && !runtime?.showOriginal
    && (settings.controls.micro_luminance || settings.controls.micro_color)
    && !microGrainUnavailable(lane)
    && (runtime?.microBackup || fallback || !gpuPreviewEligible(lane));
}

function cpuMicroViewportKey(lane) {
  return JSON.stringify([state.session?.session_id, state.previewGeneration[lane], geometrySignature(), microGrainPreviewKey(lane)]);
}

function cpuMicroViewport(lane) {
  if (state.zoomMode !== "custom" || state.zoomPercent < 100
    || state.cpuMicroViewportRefused === cpuMicroViewportKey(lane)) return null;
  const edge = previewTargetLongEdge("full");
  const { width, height } = gpuFrameSizeAt(edge) || approximateGpuFrameSizeAt(edge);
  const rect = visibleOutputRect(width, height, { element: activePreviewElement() });
  return rect ? { x: rect.x / width, y: rect.y / height, width: rect.width / width, height: rect.height / height } : null;
}

async function renderCpuMicroViewport(lane, viewport, action) {
  const key = cpuMicroViewportKey(lane);
  const generation = state.previewGeneration[lane];
  const controller = new AbortController();
  state.previewControllers[lane]?.abort();
  state.previewControllers[lane] = controller;
  const isCurrent = () => state.previewControllers[lane] === controller
    && key === cpuMicroViewportKey(lane) && lane === state.currentView
    && !geometryDraftActive() && !state.comparePeekActive
    && state.zoomMode === "custom" && state.zoomPercent >= 100;
  const response = await fetch(`/api/session/${state.session.session_id}/preview-raw/${lane}`, {
    method: "POST",
    headers: grainCpuPreviewHeaders(lane, action),
    body: JSON.stringify({
      ...microGrainPreviewRequest(lane),
      micro_grain_viewport: viewport,
      hdr_display: lane === "hdr" && mediaQueryMatch("(dynamic-range: high)"),
      edit_revision: state.editRevision,
      include_locals: !localsBypassed(),
      local_adjustments: state.localPreviewDirty && !localsBypassed() ? localAdjustments() : null,
      generation,
    }),
    signal: controller.signal,
  }).catch(error => {
    if (error.name !== "AbortError") console.error(error);
    return null;
  });
  if (!response || !isCurrent()) return false;
  if (response.status === 204) {
    state.cpuMicroViewportRefused = key;
    return null;
  }
  if (!response.ok) return false;
  const width = Number(response.headers.get("X-Image-Width"));
  const height = Number(response.headers.get("X-Image-Height"));
  const [x, y, frameWidth, frameHeight] = response.headers.get("X-Micro-Region").split(",").map(Number);
  const [baseWidth, baseHeight] = response.headers.get("X-Micro-Underlayer").split(",").map(Number);
  const mediaType = response.headers.get("X-Micro-Media-Type");
  const region = { x, y, width, height, frameWidth, frameHeight };
  const stillCovers = () => isCurrent() && window.HDRViewportRequest.covers(region,
    visibleOutputRect(frameWidth, frameHeight, { includeWhole: true, element: activePreviewElement() }));
  const canvas = els.previewCanvas;
  if (mediaType) {
    const body = await response.blob();
    const split = Number(response.headers.get("X-Micro-Detail-Bytes"));
    const urls = [body.slice(0, split, mediaType), body.slice(split, body.size, mediaType)]
      .map(blob => URL.createObjectURL(blob));
    try {
      await Promise.all(urls.map(decodePreviewImage));
    } catch (error) {
      urls.forEach(url => URL.revokeObjectURL(url));
      if (isCurrent()) console.error(error);
      return isCurrent() ? null : false;
    }
    if (!stillCovers()) {
      urls.forEach(url => URL.revokeObjectURL(url));
      return false;
    }
    // A newer request may have finished decoding while this one was waiting.
    releaseMicroPreviewUrls();
    canvas.hdrCpuMicroUrls = urls;
    els.previewMicroHdrDetail.src = urls[0];
    els.previewMicroHdrDetail.hidden = false;
    els.previewMicroHdrUnderlayer.src = urls[1];
  } else {
    const data = new Uint8ClampedArray(await response.arrayBuffer());
    if (!stillCovers()) return false;
    releaseMicroPreviewUrls();
    const detail = els.previewMicroDetail;
    const base = els.previewMicroUnderlayer;
    detail.width = width;
    detail.height = height;
    base.width = baseWidth;
    base.height = baseHeight;
    const split = width * height * 4;
    detail.getContext("2d").putImageData(new ImageData(data.subarray(0, split), width, height), 0, 0);
    base.getContext("2d").putImageData(new ImageData(data.subarray(split), baseWidth, baseHeight), 0, 0);
    detail.hidden = false;
  }
  canvas.hdrFrameRegion = region;
  canvas.hdrCpuMicroRegion = key;
  canvas.hdrWholeFrame = null;
  canvas.parentElement.setAttribute("data-micro-region", mediaType ? "hdr" : "rgba");
  els.previewImage.style.display = "none";
  canvas.style.display = "block";
  els.emptyState.style.display = "none";
  setGpuSurfaceHdr(lane, false);
  state.previewInfo = state.previewInfoByLane[lane] = mediaType
    ? previewInfoFromResponse({ headers: { get: () => mediaType } }, lane)
    : { mediaType: "application/octet-stream", transport: "Raw RGBA8", colorSpace: "sRGB", transfer: "sRGB", bitDepth: "8-bit" };
  hidePreviewMessage();
  applyZoomGeometry();
  acceptPresentation(lane, "refinement", frameWidth, frameHeight, state.previewInfo.transport, "CPU/backend",
    null, generation, "cpu-viewport", previewTargetLongEdge("full"), null, false, false, "", backendGrainFrame(lane, null));
  renderReadouts();
  return true;
}

function releaseMicroPreviewUrls() {
  const canvas = els.previewCanvas;
  if (!canvas.hdrCpuMicroUrls) return;
  canvas.hdrCpuMicroUrls.forEach(url => URL.revokeObjectURL(url));
  canvas.hdrCpuMicroUrls = null;
  els.previewMicroHdrDetail.removeAttribute("src");
  els.previewMicroHdrUnderlayer.removeAttribute("src");
}

function microGrainPreviewRequest(lane) {
  const controls = state.denoise?.controls;
  return controls?.method === "micro_grain" ? {
    micro_grain_original: Boolean(state.denoiseRuntime[lane]?.showOriginal),
    micro_grain_controls: controls,
  } : {};
}

function grainCpuPreviewHeaders(lane, requestAction = null) {
  const runtime = state.denoiseRuntime?.[lane];
  const action = state.denoise?.enabled && !runtime?.showOriginal && runtime?.microBackup
    ? runtime.microBackup.action : null;
  const headers = { "Content-Type": "application/json" };
  if (!action || action.photo?.id !== state.session?.session_id) {
    return globalThis.HDRDiagnostics?.headers(requestAction, headers) ?? headers;
  }
  runtime.microBackup.action = null;
  state.gpuPreview?.grainEvent?.("grain_cpu_prepare_started", "cpu", runtime.microBackup.reason, action,
    { lane, method: "micro_grain" });
  return HDRDiagnostics.headers(action, { ...headers, "X-HDR-Finisher-Grain-Fallback": "micro" });
}

function microGrainPreviewKey(lane) {
  const settings = state.denoise;
  const controls = settings?.controls;
  return controls?.method === "micro_grain" ? JSON.stringify([
    settings.enabled, state.denoiseRuntime?.[lane]?.showOriginal,
    controls.micro_luminance, controls.micro_color, controls.micro_detail,
  ]) : null;
}

async function renderRawPreviewForLane(lane, displayWhenReady, longEdge, { showProgress = false, action = null, wholePicture = false } = {}) {
  if (!state.session || geometryDraftActive()) return false;
  const generation = state.previewGeneration[lane];
  const signature = geometrySignature();
  const cached = state.previewCache[lane];
  const microKey = microGrainPreviewKey(lane);
  if (cached?.raw && cached.generation === generation && cached.geometrySignature === signature
    && (cached.microKey ?? null) === microKey
    && (cached.requestedLongEdge || cached.longEdge) >= longEdge) {
    if (displayWhenReady && lane === state.currentView && !state.comparePeekActive) applyRawPreview(cached);
    return true;
  }
  state.previewControllers[lane]?.abort();
  const controller = new AbortController();
  state.previewControllers[lane] = controller;
  if (displayWhenReady && showProgress) setPreviewMessage(gradePreviewLoadingLabel() || `Rendering ${lane.toUpperCase()} canvas preview...`, 24);
  const response = await fetch(`/api/session/${state.session.session_id}/preview-raw/${lane}`, {
    method: "POST",
    headers: grainCpuPreviewHeaders(lane, action),
    body: JSON.stringify({
      edit_revision: state.editRevision,
      include_locals: !localsBypassed(),
      background_preview: !displayWhenReady,
      ...microGrainPreviewRequest(lane),
      cpu_fallback_reason: cpuPreviewReason(lane),
      long_edge: Math.min(longEdge, CPU_PREVIEW_MAX_LONG_EDGE),
      generation,
      tier: "settled",
      execution: cpuPreviewExecution(longEdge, wholePicture),
      hdr_display: false,
    }),
    signal: controller.signal,
  }).catch((error) => {
    if (error.name !== "AbortError") console.error(error);
    return null;
  });
  if (!response || controller !== state.previewControllers[lane] || microKey !== microGrainPreviewKey(lane)) return false;
  if (response.status === 409) {
    const payload = await safeJson(response);
    if (payload?.code === "strip_execution_refused" && displayWhenReady && lane === state.currentView) {
      const reasons = Array.isArray(payload.refusals) && payload.refusals.length
        ? ` ${payload.refusals.join(", ")}.`
        : "";
      markStripPreviewUnavailable(lane, payload, reasons);
    }
    return false;
  }
  if (!response.ok) {
    // The raw path already retained the previous frame by returning early.
    // Reporting Unavailable is what turns a silent retention into a truthful
    // one: the viewer is told why the image it can see is still the newest.
    const payload = await safeJson(response);
    if (displayWhenReady && lane === state.currentView) {
      markPreviewUnavailable(payload?.detail || "Preview failed to render.");
    }
    return false;
  }
  const width = Number(response.headers.get("X-Image-Width"));
  const height = Number(response.headers.get("X-Image-Height"));
  const rawGeneration = Number(response.headers.get("X-Generation"));
  const reducedEdge = Number(response.headers.get("X-Preview-Reduced-Edge")) || null;
  const grainRoute = backendGrainFrame(lane, reducedEdge);
  const scopePeakHeader = response.headers.get("X-Scope-Peak");
  const responseScopePeak = scopePeakHeader === null ? null : Number(scopePeakHeader);
  const data = new Uint8ClampedArray(await response.arrayBuffer());
  if (geometryDraftActive() || controller !== state.previewControllers[lane]
    || microKey !== microGrainPreviewKey(lane)
    || generation !== state.previewGeneration[lane] || rawGeneration !== generation || signature !== geometrySignature()) return false;
  const frame = { raw: data, width, height, generation, longEdge: Math.max(width, height) || longEdge, requestedLongEdge: longEdge, reducedEdge, grainRoute, microKey, geometrySignature: signature, scopePeak: Number.isFinite(responseScopePeak) ? responseScopePeak : null };
  state.previewCache[lane] = frame;
  state.previewInfoByLane[lane] = {
    mediaType: "application/octet-stream",
    transport: "Raw RGBA8",
    colorSpace: "sRGB",
    transfer: "sRGB",
    bitDepth: "8-bit",
    notes: "Persistent CPU fallback canvas; export quality is unchanged",
  };
  if (displayWhenReady && lane === state.currentView && !state.comparePeekActive) applyRawPreview(frame);
  return true;
}

function backendGrainFrame(lane, reducedEdge) {
  const settings = state.denoise;
  const method = settings?.controls.method;
  const runtime = state.denoiseRuntime?.[lane];
  if (!settings?.enabled || runtime?.showOriginal || method === "standard") return null;
  const backup = runtime?.microBackup;
  const reason = state.renderingMode === "cpu" ? "user_selected_cpu"
    : backup?.reason ?? (!state.gpuPreview?.available ? "gpu_unavailable"
      : previewDiagnosticReason(state.lastGpuDraftRefusal?.lane === lane ? state.lastGpuDraftRefusal.reason : null));
  return { method, sessionId: state.session.session_id, route: "cpu", key: backup?.key,
    reason, reduced: Boolean(reducedEdge), reducedEdge };
}

function describeReducedDenoisePreview(edge) {
  return edge ? `Denoise is using the CPU here, so the picture is shown at ${edge.toLocaleString()} px. Export is full size.` : "";
}

function applyRawPreview(frame, lane = state.currentView) {
  clearDenoiseDetail();
  let canvas = els.previewCanvas;
  let context = canvas.getContext("2d");
  if (!context) {
    const replacement = document.createElement("canvas");
    replacement.id = canvas.id;
    replacement.className = canvas.className;
    canvas.replaceWith(replacement);
    els.previewCanvas = replacement;
    canvas = replacement;
    context = canvas.getContext("2d");
  }
  canvas.width = frame.width;
  canvas.height = frame.height;
  canvas.hdrWholeFrame = null;
  canvas.hdrMissingPreviewTiles = null;
  context.putImageData(new ImageData(frame.raw, frame.width, frame.height), 0, 0);
  els.previewImage.style.display = "none";
  canvas.style.display = "block";
  els.emptyState.style.display = "none";
  setGpuSurfaceHdr(lane, false);
  state.previewInfo = state.previewInfoByLane[lane];
  hidePreviewMessage();
  clearInteractiveStraightenPreview();
  applyZoomGeometry();
  renderReadouts();
  const rawProcessedEdge = frame.reducedEdge || frame.requestedLongEdge || frame.longEdge;
  acceptPresentation(lane, rawProcessedEdge >= refinementProxyLongEdge() ? "refinement" : "settled", frame.width, frame.height, "Raw RGBA8", "CPU/backend", null, frame.generation, null, rawProcessedEdge, frame.scopePeak, false, false, describeReducedDenoisePreview(frame.reducedEdge), frame.grainRoute);
}

function applyRawComparisonPreview(frame) {
  let canvas = els.comparisonCanvas;
  let context = canvas.getContext("2d");
  if (!context) {
    const replacement = document.createElement("canvas");
    replacement.id = canvas.id;
    replacement.setAttribute("aria-label", canvas.getAttribute("aria-label") || "Settled comparison preview");
    canvas.replaceWith(replacement);
    els.comparisonCanvas = replacement;
    canvas = replacement;
    context = canvas.getContext("2d");
  }
  canvas.width = frame.width;
  canvas.height = frame.height;
  context.putImageData(new ImageData(frame.raw, frame.width, frame.height), 0, 0);
  els.comparisonImage.style.display = "none";
  canvas.style.display = "block";
}

/**
 * Keep the exposure overlay following edits.
 *
 * The overlay is a backend image composited over the GPU preview, so it only
 * changes when it is asked for again. Before this it was asked for only from
 * the GPU settle path, which the refinement pass bypasses: after an exposure
 * drag the zebra stayed on the pre-drag frame indefinitely. The scheduler's
 * scope pass runs at every tier, so it drives this loop instead.
 *
 * One request in flight, newest tier pending: a drag produces a steady stream
 * of overlays at the interactive edge instead of aborting each one before it
 * lands, and the settled request that follows always runs.
 */
function decodePreviewImage(url) {
  return new Promise((resolve, reject) => {
    const decoder = new Image();
    decoder.onload = () => resolve(decoder);
    decoder.onerror = () => reject(new Error("Image element could not load preview data."));
    decoder.src = url;
  });
}

async function applyPreviewUrl(url, isCurrent = () => true) {
  try {
    await decodePreviewImage(url);
  } catch (error) {
    if (isCurrent()) setPreviewError(error.message || "Preview image failed to decode.");
    return false;
  }
  if (!isCurrent()) return false;
  els.previewImage.src = url;

  clearDenoiseDetail();
  els.previewCanvas.style.display = "none";
  els.previewImage.style.display = "block";
  els.emptyState.style.display = "none";
  clearInteractiveStraightenPreview();
  applyZoomGeometry();
  syncOverlayPlacement();
  updateZoomReadout();
  hidePreviewMessage();
  return true;
}

function renderGpuDraft(lane = state.currentView, options = {}) {
  if (state.rawRedevelopGeneration != null && state.rawRedevelopGeneration === state.importGeneration) {
    return Promise.resolve(false);
  }
  const tier = options.tier || "settled";
  const longEdge = Number(options.longEdge) > 0 ? Number(options.longEdge) : settledProxyLongEdge();
  const coordinator = state.renderCoordinator;
  const action = options.action ?? state.gradeOpen?.action;
  if (coordinator) {
    // The visible region is measured here, where the mounted canvas is known,
    // and handed to the coordinator so the deferred pan pass can use the same
    // model without measuring DOM state from inside the state machine.
    const frame = gpuFrameSizeAt(longEdge) || approximateGpuFrameSizeAt(longEdge);
    if (options.viewport !== false) coordinator.noteViewport(lane, visibleOutputRect(frame.width, frame.height));
    coordinator.noteScale(lane, { tier, longEdge });
  }
  const pending = coordinator
    ? coordinator.submit({
      lane,
      tier,
      longEdge,
      reason: options.reason || tier,
      action,
      priority: options.priority || "foreground",
      // The refinement pass is the expensive one at large tiers, so that is
      // where the visible region pays off. Interactive and settled passes stay
      // whole frame: pan and zoom then always show complete pixels, and the ROI
      // pass only improves a region that is already correct. A catch-up pass is
      // the whole-frame follow-up that closes the seam, so it never carries a
      // viewport.
      viewport: options.viewport !== undefined
        ? Boolean(options.viewport)
        : (state.roiPreviewMode === "refinement" && tier === "refinement" && !options.roiCatchUp)
          || (state.zoomMode === "custom" && !options.roiCatchUp),
      catchUp: Boolean(options.roiCatchUp),
      panPass: Boolean(options.panPass),
      allowInactive: Boolean(options.allowInactive),
      hideStatus: options.hideStatus !== false,
      preservePicture: Boolean(options.preservePicture),
      residentHighIsoFit: options.residentHighIsoFit,
      heldZoomViewport: options.heldZoomViewport,
      isCurrent: options.isCurrent,
      coarse: Boolean(options.coarse),
      interactiveSnapshot: (tier === "interactive" || options.reason === "drag-coarse")
        && pacedPreviewInteraction(lane, options.reason || tier),
    })
    : renderGpuDraftInner(lane, { ...options, action });
  state.gpuDraftInFlight = pending;
  // Which tier is holding the device. A settled draft at Full is a multi-second
  // tiled render; an interactive one is refused immediately. Telling them apart
  // is what lets a caller decide whether waiting is worth anything.
  state.gpuDraftInFlightTier = tier;
  void pending.catch(() => null).finally(() => {
    if (state.gpuDraftInFlight === pending) {
      state.gpuDraftInFlight = null;
      state.gpuDraftInFlightTier = null;
      globalThis.wakeNavigationThumbnail?.();
    }
  });
  return pending;
}

function releaseCleanGrainLayers(canvas) {
  for (const layer of canvas.hdrSharpLayers || []) releaseCleanGrainLayer(layer);
  canvas.hdrSharpLayers = null;
  canvas.hdrSharpDetail = null;
}

function clearDenoiseDetail() {
  const canvas = els.previewCanvas;
  releaseCleanGrainLayers(canvas);
  canvas.parentElement.removeAttribute("data-grain-region");
  if (!canvas.hdrFrameRegion && !canvas.parentElement.hasAttribute("data-region")) return;
  canvas.hdrFrameRegion = null;
  if (canvas.hdrCpuMicroRegion) {
    canvas.hdrCpuMicroRegion = null;
    canvas.parentElement.removeAttribute("data-micro-region");
    releaseMicroPreviewUrls();
    els.previewMicroDetail.width = 1;
    els.previewMicroDetail.height = 1;
    els.previewMicroUnderlayer.width = 1;
    els.previewMicroUnderlayer.height = 1;
  }
  canvas.parentElement.removeAttribute("data-region");
  // Release the old swap chain when only the whole picture is showing.
  els.previewDenoiseDetail.width = 1;
  els.previewDenoiseDetail.height = 1;
}

function releaseCleanGrainLayer(layer) {
  layer.renderer.gpuAllocator?.unregister(layer.entry);
  layer.entry = null;
  layer.renderer.releaseGradeGrainSurface(layer.element);
  layer.element.hdrGrainLayer = null;
  layer.element.remove();
  layer.region = null;
}

function cleanGrainLayerIdentity(lane, longEdge, generation = state.previewGeneration[lane]) {
  return JSON.stringify([state.session?.session_id, lane, generation, geometrySignature(),
    state.repairSourceGeneration, gradeSourceIdentity(lane), state.denoise?.controls?.method,
    state.denoiseRuntime[lane]?.showOriginal,
    state.comparePeekActive, longEdge]);
}

function cacheCleanGrainLayer(base, layer, key) {
  const { renderer } = layer;
  const evict = () => {
    releaseCleanGrainLayer(layer);
    base.hdrSharpLayers = base.hdrSharpLayers?.filter(item => item !== layer);
  };
  // The swap is already resident. Register its existing charge as an
  // evictable cache entry, rather than charging it a second time on parking.
  const swap = renderer.gradeCanvasSwaps.get(layer.element);
  const snapshot = renderer.grainMemorySnapshot();
  const spare = renderer.denoiseTileBudget() - renderer.fineGrainReducedBytes()
    - (snapshot.resident_by_kind?.denoiseTileBytes || 0);
  if (!swap || layer.key !== key || snapshot.pressure_level === "critical" || !renderer.gpuAllocator
      || spare < 0 || HDRGrainRoute.headroom(snapshot) <= 0) {
    evict();
    return;
  }
  const bytes = renderer.gradeCanvasSwapCost(swap.width, swap.height, swap.format);
  layer.entry = renderer.gpuAllocator.register({ kind: "grain-preview-layer", bytes, evict });
  layer.element.hidden = true;
}

function drawCleanGrainLayer(base, layer, region, key) {
  layer.renderer.gpuAllocator?.unregister(layer.entry);
  layer.entry = null;
  const previous = base.hdrSharpDetail;
  if (previous && previous !== layer) cacheCleanGrainLayer(base, previous, key);
  for (const cached of base.hdrSharpLayers || []) {
    if (cached !== previous && cached !== layer && cached.key !== key) releaseCleanGrainLayer(cached);
  }
  if (base.hdrSharpLayers) base.hdrSharpLayers = base.hdrSharpLayers.filter(item => item.region);
  layer.key = key;
  layer.region = region;
  base.hdrSharpLayers ||= [];
  if (!base.hdrSharpLayers.includes(layer)) base.hdrSharpLayers.push(layer);
  base.hdrSharpDetail = layer;
  if (!layer.element.isConnected) base.parentElement.append(layer.element);
}

function parkCleanGrainLayers(base, lane) {
  const current = base.hdrSharpDetail;
  for (const layer of base.hdrSharpLayers || []) {
    if (layer !== current) releaseCleanGrainLayer(layer);
  }
  base.hdrSharpLayers = current ? [current] : null;
  base.hdrSharpDetail = null;
  base.hdrFrameRegion = null;
  if (current) cacheCleanGrainLayer(base, current, cleanGrainLayerIdentity(lane, current.longEdge));
}

function currentWholeFrameKey(lane, generation = state.previewGeneration[lane]) {
  const denoise = state.denoise;
  // The edit generation names the pixels, not the serialization of the
  // mutable grade document or Denoise analysis metadata. Saving or warming
  // analysis after the first Fit must not invalidate that same picture.
  return JSON.stringify([state.session?.session_id, lane, geometrySignature(), generation, gradeSourceIdentity(lane),
    state.repairSourceGeneration || 0, Boolean(denoise?.enabled), denoise?.controls.method,
    // Live Denoise edits and Recalculate redraw without a new edit generation.
    denoise?.enabled ? denoiseRendererControls(denoise.controls) : null,
    Boolean(state.denoiseRuntime[lane]?.showOriginal), denoiseNoiseViewActive(lane),
    gpuLumaMaskOverlayOptions(), projectReferenceWhiteNits(),
    Boolean(window.matchMedia?.("(dynamic-range: high)").matches)]);
}

function hasMountedWholeBase(canvas, lane) {
  const base = canvas.hdrWholeFrame;
  return Boolean(base && canvas.style.display !== "none" && canvas.width > 1 && canvas.height > 1
    && !canvas.hdrMissingPreviewTiles
    && base.sessionId === state.session?.session_id && base.lane === lane
    && base.geometrySignature === geometrySignature() && !state.geometryPresentationPending);
}

function hasValidWholeBase(canvas, lane) {
  return hasMountedWholeBase(canvas, lane) && canvas.hdrWholeFrame.key === currentWholeFrameKey(lane);
}

function adoptGradeWholePicture(lane) {
  const canvas = els.previewCanvas;
  const base = canvas.hdrWholeFrame;
  if (!hasValidWholeBase(canvas, lane) || !base.presentation
    || base.edge !== requiredProcessingLongEdge()) return false;
  const frame = base.presentation;
  if (!canvas.hdrFrameRegion && state.acceptedPresentation?.exact
    && state.acceptedPresentation?.lane === lane && state.acceptedPresentation.sourceSerial === frame.sourceSerial
    && state.acceptedPresentation?.processedLongEdge === base.edge
    && state.acceptedPresentation?.generation === frame.generation) return true;
  acceptPresentation(lane, "refinement", frame.width, frame.height, "WebGPU", "", frame.sourceSerial,
    frame.generation, frame.execution, base.edge, null, false, false, "", frame.grainRoute, base.key);
  return true;
}

function regionCoversWholeFrame(region) {
  return region.x === 0 && region.y === 0 && region.width === region.frameWidth && region.height === region.frameHeight;
}

function sharpPatchCoversViewport(region) {
  const visible = nativeGeometryOutputRect({ width: region.frameWidth, height: region.frameHeight });
  return Boolean(visible && window.HDRViewportRequest.covers(region, visible));
}

function adoptCachedCleanGrainPatch(lane) {
  const base = els.previewCanvas;
  if (state.zoomMode !== "custom" || !base.hdrSharpLayers?.length || !state.gpuPreview?.available
    || state.comparePeekActive || denoiseNoiseViewActive(lane) || !gradeGrainGpuEnabled(lane)) return false;
  const key = cleanGrainLayerIdentity(lane, requiredProcessingLongEdge());
  const covered = layer => layer?.region && layer.key === key && sharpPatchCoversViewport(layer.region);
  const current = base.hdrSharpDetail;
  if (covered(current)) return true;
  const cached = base.hdrSharpLayers.find(covered);
  if (!cached) return false;
  drawCleanGrainLayer(base, cached, cached.region, key);
  base.hdrFrameRegion = cached.region;
  applyZoomGeometry();
  return true;
}

function syncSharpPatchVisibility(lane) {
  const canvas = els.previewCanvas;
  const region = canvas.hdrFrameRegion;
  if (!region || canvas.hdrCpuMicroRegion) return;
  const validBase = hasValidWholeBase(canvas, lane);
  const fitView = state.zoomMode === "fit" || (state.activeWorkflow === "grade"
    && state.previewResolutionOverride === false && state.zoomPercent <= state.fitZoomPercent + 0.001);
  if (fitView && (validBase || (highIsoZoomActive(lane) && hasColdHighIsoZoomCover(canvas, lane)))) {
    if (canvas.hdrSharpDetail) parkCleanGrainLayers(canvas, lane);
    else clearDenoiseDetail();
    return;
  }
  // Do not mix a prior grade's sharp patch with a newly refreshed base.
  // During an edit the still-mounted picture stays until its replacement.
  const covered = sharpPatchCoversViewport(region);
  // Zoom-out waits for a matching base before it can leave the patch. Pans
  // and resizes move immediately: show one covering picture while they refine,
  // without mixing an older base and a partial patch.
  const hasCoveringBase = hasMountedWholeBase(canvas, lane);
  const show = (covered || !hasCoveringBase) && (!validBase
    || ((region.gradeKey ?? canvas.hdrWholeFrame.key) === canvas.hdrWholeFrame.key && covered));
  for (const layer of canvas.hdrSharpLayers || []) {
    layer.element.hidden = layer !== canvas.hdrSharpDetail || !show;
  }
  els.previewDenoiseDetail.hidden = Boolean(canvas.hdrSharpDetail) || !show;
}

function denoiseUnderlayerEdge() {
  if (state.activeWorkflow === "grade" && state.previewResolutionOverride === false) return gradeFitProcessingEdge();
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const native = approximateGpuFrameSizeAt(previewTargetLongEdge("full"));
  const width = els.dropzone.clientWidth * dpr / (state.compareLayout === "side-horizontal" ? 2 : 1);
  const height = els.dropzone.clientHeight * dpr / (state.compareLayout === "side-vertical" ? 2 : 1);
  return Math.max(256, Math.floor(previewTargetLongEdge("full")
    * Math.min(1, width / native.width, height / native.height)));
}

function markStripPreviewUnavailable(lane, payload, reasons) {
  markPreviewUnavailable(state.denoise?.enabled
    ? "Denoise couldn’t finish this view. The last picture is still displayed."
    : `${payload.detail || "Bounded Full preview is unavailable for this graph."}${reasons}`);
}

async function renderGpuDraftInner(lane = state.currentView, request = {}) {
  if (request.action || request.allowInactive || request.tier === "interactive" || request.panPass || request.backgroundUnderlayer) {
    return renderGpuDraftForView(lane, request);
  }
  const action = gradeGrainAction(lane, ["grade-grain-control", "grade-grain-native-control", "grade-grain-evenness"].includes(request.reason)
    ? "release_grain_control" : "grade_grain_view");
  if (!action) return renderGpuDraftForView(lane, request);
  let drawn = false, failed = false;
  try {
    drawn = await renderGpuDraftForView(lane, { ...request, action });
    return drawn;
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    action.finish(failed ? "error" : drawn ? "presented" : "stopped");
  }
}

async function renderGpuDraftForView(lane, request) {
  const compareRequest = request.reason === "compare-peek" || request.reason === "compare-restore";
  const presentation = compareRequest ? state.comparePeekPresentation : null;
  if (compareRequest) {
    if (presentation?.lane !== lane || presentation.reason !== request.reason || !presentation.isCurrent()) return false;
    const stillScheduled = request.isCurrent;
    request = { ...request, isCurrent: () => presentation.isCurrent() && stillScheduled?.() !== false };
  }
  const {
    hideStatus = true,
    longEdge = settledProxyLongEdge(),
    allowInactive = false,
    tier = "settled",
    roiCatchUp = false,
    panPass = false,
  } = request;
  const renderStartedAt = performance.now();
  const diagnostics = globalThis.HDRDiagnostics;
  const context = request.action ?? state.gradeOpen?.action;
  const logDecision = tier !== "interactive" && request.reason !== "drag-coarse"
    && !panPass && !request.backgroundUnderlayer && (request.reason === "zoom-scale" || !state.denoise?.enabled);
  const diagnosticFields = () => ({ lane, tier, requested_edge_px: longEdge, photo: gradeDiagnosticPhoto() });
  // Record why a draft declined. A silent false is very hard to diagnose from
  // a failing browser test, and every one of these is a legitimate refusal.
  const refuse = (reason, detail = null) => {
    if (!request.token?.detached && !request.backgroundUnderlayer) {
      state.lastGpuDraftRefusal = { reason, detail, lane, tier, at: performance.now() };
    }
    // Cumulative, because the interesting refusals arrive in bursts during a
    // drag and only the histogram distinguishes "superseded once" from the
    // repeated supersession that PERF-03 is about.
    const key = `${tier}:${reason}`;
    state.gpuDraftRefusals[key] = (state.gpuDraftRefusals[key] || 0) + 1;
    if (logDecision && reason !== "geometry-after-offscreen") diagnostics?.event("grade", "preview_refused", {
      ...diagnosticFields(), route: "refused", reason: previewDiagnosticReason(reason),
      budget_bytes: state.gpuPreview?.memoryBudgetBytes?.(),
    }, context);
    return false;
  };
  if (geometryDraftActive()) return refuse("geometry-draft-active");
  if (!gpuPreviewEligible(lane)) {
    state.gpuPreview?.grainEvent?.("grain_gpu_skipped", "refused",
      state.renderingMode === "cpu" ? "gpu_grain_not_selected" : "gpu_unavailable", request.action, { lane });
    return refuse("gpu-not-eligible");
  }
  if (!state.session || (!allowInactive && lane !== state.currentView)) return refuse("no-session-or-inactive-lane");
  if (state.comparePeekActive && !allowInactive) return refuse("compare-peek-active");
  if (state.globalEditDirty && state.acceptedPresentation?.geometrySignature !== geometrySignature()) return refuse("dirty-edit-with-stale-geometry");
  // The coordinator assigns the dispatch serial when the render actually
  // starts; a superseded or coalesced intent never consumes one.
  const serial = Number(request.dispatchSerial) || 0;
  if (!request.backgroundUnderlayer) {
    state.gpuRenderSerial = serial;
    if (!allowInactive) {
      cancelGeometryUnderlayer();
      state.gpuPreview?.backgroundMaskRequestCoordinator?.cancel();
    }
  }
  const sessionId = state.session.session_id;
  const generation = Number.isFinite(Number(request.applicationGeneration))
    ? Number(request.applicationGeneration)
    : state.previewGeneration[lane];
  const requestedGeometrySignature = geometrySignature();
  const sourceIdentity = gradeSourceIdentity(lane);
  if (state.denoise?.controls?.method === "micro_grain") {
    clearStaleMicroGrainBackup(lane, sessionId, requestedGeometrySignature, sourceIdentity);
  }
  const canvas = els.previewCanvas;
  const heldViewport = request.heldZoomViewport;
  const zoomPercent = heldViewport?.percent ?? state.zoomPercent;
  const displayHighIsoViewport = () => state.denoise?.enabled && state.denoise.controls.method === "high_iso"
    && gradeDisplayViewportActive(longEdge, zoomPercent) && !highIsoUnavailable(lane);
  const liveDenoiseViewport = () => nativeDenoiseViewport(lane) || displayHighIsoViewport();
  const denoiseViewport = state.zoomMode === "custom" && !allowInactive && !request.underlayerOnly && !roiCatchUp
    // A backend Fit picture can leave no measured rect on the request.
    // The bounded path remeasures against the exact output before drawing.
    && liveDenoiseViewport() && Boolean(request.viewport || request.viewportRequested)
    && state.gpuPreview.executionOverride !== "direct";
  const geometryViewport = !allowInactive && !request.underlayerOnly && !roiCatchUp
    && state.activeWorkflow === "grade" && state.zoomMode === "custom"
    && (request.viewportRequested || request.viewport) && !geometryTransformIsNeutral()
    && state.gpuPreview.executionOverride !== "direct";
  const capacityRecovery = request.reason === "source-capacity-recovery";
  const recoveredRegion = canvas.hdrFrameRegion?.capacityRecovery
    && state.acceptedPresentation?.processedLongEdge === longEdge
    && state.acceptedPresentation.geometrySignature === requestedGeometrySignature;
  const nativeGeometryViewport = !allowInactive && !request.underlayerOnly && !request.backgroundUnderlayer
    && !roiCatchUp && request.viewport !== false && (state.zoomMode !== "custom" || request.viewportRequested !== false)
    && nativeGeometryViewportActive(lane, longEdge, capacityRecovery);
  const boundedPresentation = denoiseViewport || nativeGeometryViewport;
  const reducedCleanGrainZoom = denoiseViewport && state.denoise?.controls?.method === "clean_grain" && grainZoomPolicy(lane) === "reduced"
    && longEdge === requiredProcessingLongEdge();
  const sideBySideGeometryViewport = nativeGeometryViewport
    && (state.compareLayout === "side-horizontal" || state.compareLayout === "side-vertical");
  const sourceCapacityRefusal = (error) => {
    if (!allowInactive && !roiCatchUp && !request.coarse && !request.backgroundUnderlayer && tier !== "interactive"
      && request.isCurrent?.() !== false && lane === state.currentView) {
      if (state.previewUnavailableReason !== error.message) markPreviewUnavailable(error.message);
      if (request.reason !== "source-capacity-recovery") {
        schedulePreviewCapacityRecovery(error, lane, sessionId, generation, tier,
          request.recoveryLongEdge || longEdge);
      }
    }
    return refuse("preview-source-capacity", error.message);
  };
  const liveGpuGrain = liveGradeGrainSelected(lane);
  const denoiseActive = state.denoise?.enabled && !state.denoiseRuntime?.[lane]?.showOriginal;
  const denoiseMethod = state.denoise?.controls?.method;
  const microSelected = denoiseMethod === "micro_grain";
  const micro = denoiseActive && microSelected && state.activeWorkflow === "grade" && !microGrainUnavailable(lane);
  const highIso = denoiseActive && denoiseMethod === "high_iso";
  const highIsoActive = highIso && !highIsoUnavailable(lane);
  if ((heldViewport || request.residentHighIsoFit) && !highIsoActive) return refuse("high-iso-unavailable");
  if (highIsoActive && (request.backgroundUnderlayer || request.coarse)) return refuse("high-iso-exact-preview");
  if (request.backgroundUnderlayer && denoiseActive && microSelected && !micro) return refuse("resident-micro-unavailable");
  const microControls = micro ? denoiseRendererControls(state.denoise.controls) : null;
  const microStillCurrent = () => !micro || microGrainControlsMatch(lane, microControls);
  const microRuntime = state.denoiseRuntime[lane];
  const retryMicro = micro && microRuntime.microBackup && tier !== "interactive" && microRuntime.microBackup.key
    && state.gpuPreview.grainFailureCanRun(microRuntime.microBackup.key);
  if (denoiseActive && microSelected && !micro) {
    state.gpuPreview?.grainEvent?.("grain_gpu_skipped", "refused", "unsupported_grain_source", request.action, { lane });
  }
  if (micro && microRuntime.microBackup && !retryMicro) {
    if (request.action) {
      microRuntime.microBackup.action = request.action;
      state.gpuPreview?.grainEvent?.("grain_gpu_skipped", "cpu", "prior_failure_latched", request.action,
        { prior_reason: microRuntime.microBackup.reason, lane });
    }
    return refuse("micro-grain-cpu");
  }
  const wholeFrameKey = currentWholeFrameKey(lane, generation);
  const viewportCurrent = () => request.isCurrent?.() !== false && state.session?.session_id === sessionId
    && (generation === state.previewGeneration[lane]
      || (request.interactiveSnapshot && state.previewScheduler?.interacting))
    && requestedGeometrySignature === geometrySignature();
  const deferOffscreen = (frameSize) => {
    if (!request.coarse && tier !== "interactive") {
      const { editRevision, zoomMode, zoomPercent } = state;
      state.offscreenGeometryPreview = {
        lane, frameSize,
        options: { longEdge, tier, viewport: true, reason: request.reason, preservePicture: request.preservePicture },
        isCurrent: () => state.session?.session_id === sessionId && state.editRevision === editRevision
          && state.previewGeneration[lane] === generation && geometrySignature() === requestedGeometrySignature
          && state.zoomMode === zoomMode && state.zoomPercent === zoomPercent && !geometryDraftActive()
          && nativeGeometryViewportActive(lane, longEdge, capacityRecovery),
      };
    }
    return refuse("geometry-after-offscreen");
  };
  if (nativeGeometryViewport && !gpuFrameSizeAt(longEdge)) {
    try {
      await ensureGeometryCoordinateMap(longEdge, { reportFailure: true });
    } catch (error) {
      if (!viewportCurrent() || error?.status === 409) return refuse("superseded-before-viewport");
      if (error?.status === 507) return sourceCapacityRefusal(error);
      return refuse("geometry-map-unavailable", error?.message);
    }
    if (!viewportCurrent()) return refuse("superseded-before-viewport");
  }
  if (sideBySideGeometryViewport) {
    const frameSize = gpuFrameSizeAt(longEdge);
    if (frameSize && !nativeGeometryOutputRect(frameSize)) return deferOffscreen(frameSize);
  }
  const retireGeometryUnderlayer = nativeGeometryViewport && canvas.hdrWholeFrame
    && canvas.hdrWholeFrame.geometrySignature !== requestedGeometrySignature;
  if (denoiseViewport && !nativeGeometryViewport) {
    const softEdge = denoiseUnderlayerEdge();
    const accepted = state.acceptedPresentation;
    const samePicturePan = liveGpuGrain && panPass && canvas.hdrFrameRegion && accepted?.exact
      && accepted.lane === lane && accepted.generation === generation
      && accepted.geometrySignature === requestedGeometrySignature;
    const reusable = hasValidWholeBase(canvas, lane)
      && (samePicturePan || (canvas.hdrWholeFrame.key === wholeFrameKey
        && (denoiseActive && denoiseMethod === "clean_grain" || canvas.hdrWholeFrame.edge <= softEdge + 1)));
    // A Denoise toggle keeps whatever picture of this photo is showing (Steve,
    // Nov 25): the outgoing view stays until the sharp patch replaces it.
    const showingPicture = canvas.hdrWholeFrame
      || (request.preservePicture && canvas.style.display !== "none" && canvas.width > 1);
    const navigationPatch = canvas.hdrFrameRegion && (request.reason === "zoom-scale" || panPass);
    // The first zoom-in can also start on a covering display canvas.
    const coveringHighIsoDisplay = highIsoActive && accepted?.exact && canvas.hdrMissingPreviewTiles
      && request.reason === "zoom-scale" && accepted.grainRoute?.method === "high_iso"
      && accepted.gradeKey === wholeFrameKey && accepted.processedLongEdge < longEdge
      && presentationCoversView(lane,accepted);
    const retainedUnderlayer = !state.geometryPresentationPending && (micro || highIsoActive || request.preservePicture
      || (canvas.hdrFrameRegion && canvas.hdrWholeFrame) || navigationPatch)
      && (showingPicture || navigationPatch || coveringHighIsoDisplay) && accepted?.lane === lane
      && accepted.geometrySignature === requestedGeometrySignature;
    // A High ISO display draw supplies its own exact viewport. Do not build
    // Fit merely to fill an underlayer, including when a slider invalidates
    // the old frame's exact flag while the frame is still mounted.
    if (!reusable && !retainedUnderlayer && !displayHighIsoViewport()) {
      const drawn = await renderGpuDraftInner(lane, {
        ...request, longEdge: softEdge, viewport: null, panPass: false, roiCatchUp: false, underlayerOnly: true,
        recoveryLongEdge: longEdge,
      });
      if (!drawn) return false;
      if (!viewportCurrent() || lane !== state.currentView || !liveDenoiseViewport()) return refuse("superseded-after-underlayer");
    }
  }
  if (!request.backgroundUnderlayer && denoiseActive && (!microSelected || micro) && (!highIso || highIsoActive)) {
    if (!allowInactive) {
      const regionOnly = Boolean(!reducedCleanGrainZoom && (request.viewport || heldViewport) && liveDenoiseViewport()
        && (heldViewport || longEdge === requiredProcessingLongEdge()) && state.gpuPreview.executionOverride !== "direct");
      if (regionOnly) state.panSourceController?.abort();
      await state.gpuPreview.retireDenoiseZoomResources?.(sessionId, lane, longEdge, regionOnly);
      if (request.isCurrent?.() === false) return refuse("superseded-before-denoise-preparation");
    }
    const expectedIdentity = `${sessionId}:${lane}:${longEdge}:${requestedGeometrySignature}:${sourceIdentity}`;
    const denoise = state.gpuPreview?.diagnosticsSnapshot?.().denoise;
    const runtime = state.denoiseRuntime[lane];
    const grainCache = state.gpuPreview.denoiseSourceSelector?.cache;
    const staleGrainRoute = grainCache?.grain?.gpu && !gradeGrainGpuEnabled(lane);
    const retryGrain = grainCache?.grainFallbackKey && tier !== "interactive" && !state.previewScheduler?.interacting
      && gradeGrainGpuPreferred(lane) && !gradeZoomMoving()
      && await state.gpuPreview.grainFailureReadyForGrade(grainCache.grainFallbackKey,
        () => request.isCurrent?.() !== false && !state.previewScheduler?.interacting && !gradeZoomMoving());
    if (request.isCurrent?.() === false) return refuse("superseded-before-denoise-preparation");
    if (retryGrain || retryMicro) runtime.dirty = true;
    if (staleGrainRoute || runtime.analysisInFlight || runtime.dirty || !denoise?.cacheReady || denoise.identity !== expectedIdentity) {
      const retarget = () => !runtime.analysisInFlight && !runtime.dirty && state.gpuPreview.retargetPreparedDenoise?.(
        sessionId, lane, longEdge, requestedGeometrySignature, sourceIdentity);
      if (staleGrainRoute || !retarget()) {
        let waiting = null;
        if (hideStatus && lane === state.currentView) {
          setIndeterminatePreviewMessage(gradePreviewLoadingLabel() || "Preparing Denoise for this view…");
          waiting = state.previewStatusEntry;
        }
        const ready = await recalculateDenoise(lane, { longEdge, renderAfter: false, action: request.action, logAction: request.tier !== "interactive" });
        if (waiting && state.previewStatusEntry === waiting) hidePreviewMessage();
        if (!ready || request.isCurrent?.() === false) return refuse(runtime.microBackup ? "micro-grain-cpu" : runtime.status === "error"
          ? "denoise-scale-analysis-unavailable" : "superseded-denoise-preparation");
        retarget();
      }
    }
  }
  const fitSize = micro && !request.backgroundUnderlayer ? gpuFrameSizeAt(longEdge) : null;
  if (micro && !request.backgroundUnderlayer && !allowInactive && state.zoomMode === "fit" && !request.preservePicture
    && !request.microQuick && !request.skipMicroQuick && tier !== "interactive"
    && !state.gpuPreview.hasReducedMicroGrain(fitSize?.width, fitSize?.height)) {
    const quick = await renderGpuDraftInner(lane, { ...request, microQuick: true });
    if (!quick || !microStillCurrent() || request.isCurrent?.() === false) return refuse("superseded-after-micro-quick");
  }
  if (request.backgroundUnderlayer && denoiseActive
    && (microRuntime?.dirty || microRuntime?.analysisInFlight)) return refuse("resident-denoise-unavailable");
  const preparedGrain = denoiseActive ? state.gpuPreview.denoiseSourceSelector?.cache?.grain : null;
  const cpuGrainToken = !request.backgroundUnderlayer && preparedGrain?.token;
  if (cpuGrainToken && !allowInactive && state.zoomMode === "fit" && !request.preservePicture && !request.underlayerOnly
    && tier !== "interactive" && canvas.hdrCpuGrainQuickToken !== cpuGrainToken) {
    const quick = await renderGpuDraftInner(lane, { ...request, underlayerOnly: true });
    if (!quick) return false;
    if (request.isCurrent?.() === false) return refuse("superseded-after-cpu-grain-quick");
    canvas.hdrCpuGrainQuickToken = cpuGrainToken;
  }
  // A magnified pass fetches a region of the frame it will produce, so it has
  // to know that frame's exact size first.
  const measureViewport = boundedPresentation ? (heldViewport?.measure || nativeGeometryOutputRect) : null;
  let viewportFrame;
  try {
    viewportFrame = await resolveGpuViewport(longEdge, request.viewport, {
      remeasure: geometryViewport || boundedPresentation, includeWhole: boundedPresentation,
      measure: measureViewport, isCurrent: viewportCurrent,
    });
  } catch (error) {
    if (!viewportCurrent() || error?.status === 409) return refuse("superseded-before-viewport");
    if (error?.status === 507) return sourceCapacityRefusal(error);
    return refuse("geometry-map-unavailable", error?.message);
  }
  if (!viewportFrame) return refuse("superseded-before-viewport");
  const { frameSize, viewport } = viewportFrame;
  if (sideBySideGeometryViewport && frameSize && !viewport) return deferOffscreen(frameSize);
  if (heldViewport && !boundedPresentation) return refuse("high-iso-bounded-preview-unavailable");
  if (boundedPresentation && !viewport) return refuse("superseded-before-viewport");
  const liveEdit = tier === "interactive" && request.reason === "interactive" && state.previewScheduler?.interacting;
  const settledEdit = request.reason === "grade-edit-settle" && (tier === "settled" || tier === "refinement");
  // A stationary edit's exact release only owes the same guarded viewport
  // as the drag. Keep padded coverage for a new view, pan or zoom, and let
  // the pan cache refill any partially composited tile when it becomes visible.
  const stationaryGrainEdit = request.reason === "grade-grain-native-control" || request.reason === "grade-grain-evenness";
  const stationaryEdit = boundedPresentation && (liveEdit || settledEdit || stationaryGrainEdit)
    && !request.coarse && !panPass && !gradeZoomMoving()
    && !pendingCustomZoom() && !state.renderCoordinator?.panPending(lane)
    && !retireGeometryUnderlayer && canvas.hdrWholeFrame?.lane === lane
    && canvas.width > 1 && canvas.style.display !== "none"
    && (liveEdit || (canvas.hdrFrameRegion?.processingEdge === longEdge
      && window.HDRViewportRequest.sameRect(canvas.hdrFrameRegion?.requestedViewport, viewport)));
  const sharpKey = !allowInactive && denoiseViewport && !nativeGeometryViewport && denoiseMethod === "clean_grain"
    && liveGpuGrain && !denoiseNoiseViewActive(lane) ? cleanGrainLayerIdentity(lane, longEdge, generation) : null;
  const activeSharp = sharpKey && canvas.hdrSharpDetail;
  const existingSharp = activeSharp?.key === sharpKey && !window.HDRViewportRequest.covers(activeSharp.region, viewport)
    ? canvas.hdrSharpLayers.find(layer => layer !== activeSharp) : activeSharp;
  const sharpLayer = sharpKey ? existingSharp || {
    renderer: state.gpuPreview, element: Object.assign(document.createElement("canvas"), { className: "grain-preview-layer" }),
    longEdge,
  } : null;
  if (sharpLayer) {
    sharpLayer.element.hdrGrainLayer = sharpLayer;
    sharpLayer.element.setAttribute("aria-hidden", "true");
  }
  const repairSourceGeneration = state.repairSourceGeneration || 0;
  const revision = state.editRevision;
  const adjustmentsSnapshot = JSON.parse(JSON.stringify(state.adjustments));
  const localSnapshot = localsBypassed()
    ? []
    : JSON.parse(JSON.stringify(localAdjustments()));
  const maskOverlay = gpuLumaMaskOverlayOptions();
  let viewportMoved = false;
  const replacingDetail = Boolean(canvas.hdrFrameRegion);
  // This intermediate whole image is not the replacement for the sharp
  // picture. The render that requested it will submit that replacement.
  const retainedDetail = request.underlayerOnly ? canvas.hdrFrameRegion : null;
  const heldSharpDetail = request.reason === "zoom-whole-picture" && state.zoomMode === "custom"
    && replacingDetail && !canvas.hdrCpuMicroRegion && !state.geometryPresentationPending;
  // The ordinary pause settle can run before the calibration timer. At Fit
  // it must not shrink a provisional reconstruction using the old fit.
  // This still draws the live picture. Release installs the exact fit.
  const provisionalFit = !viewport && state.zoomMode === "fit" && state.cleanGrainFitDragLane === lane
    && state.previewScheduler?.interacting && denoiseActive && denoiseMethod === "clean_grain";
  const displayViewport = Boolean(viewport && state.previewResolutionOverride === false && gradeDisplayViewportActive(longEdge, zoomPercent));
  const sourceOptions = {
    identity: sourceIdentity,
    tier: provisionalFit ? "interactive" : tier,
    coarse: Boolean(request.coarse),
    seedFilmCheckpoint: tier === "interactive" && state.previewScheduler?.interacting && Boolean(state.lateGradeDrag),
    seedFilmFinish: tier === "interactive" && state.previewScheduler?.interacting && state.lateGradeDrag === "scan",
    applicationGeneration: generation,
    viewport: viewport || null,
    displayViewport,
    visibleMicroEdit: micro && request.reason === "grade-grain-control" && !panPass && !gradeZoomMoving(),
    // The frame this pass will produce, so that the first magnified pass can
    // fetch only the region it draws.
    frameSize,
    nativeFrameSize: gpuFrameSizeAt(Math.max(state.session.source.width, state.session.source.height)),
    nativeGeometryViewport,
    roiCatchUp,
    panPass,
    gradePreview: state.activeWorkflow === "grade" && Boolean(request.token)
      && !allowInactive && !request.underlayerOnly,
    gradeFitBase: state.activeWorkflow === "grade" && !allowInactive && !viewport
      && !request.backgroundUnderlayer && (state.zoomMode === "fit"
        || request.reason === "zoom-whole-picture" || (state.previewResolutionOverride === false
          && state.zoomPercent <= state.fitZoomPercent + 0.001)),
    residentHighIsoFit: request.residentHighIsoFit,
    cancelCoarseFetches: ["drag-coarse", "zoom-scale", "zoom-current-coarse", "zoom-whole-picture"].includes(request.reason),
    backgroundUnderlayer: request.backgroundUnderlayer,
    cancelUnderlayer: request.backgroundUnderlayer ? () => request.token?.cancel("superseded-at-renderer") : null,
    keepProxies: request.backgroundUnderlayer,
    // The first CPU-backed view still draws only the visible tiles. Core
    // fetching is demand-driven, so there is no separate region warmup.
    minimumRoiFraction: (highIsoActive && (boundedPresentation || displayViewport)
      || boundedPresentation && cpuGrainToken && !preparedGrain.nativeViewportReady && !panPass)
      ? 0 : boundedPresentation && liveGradeGrainSelected(lane) ? 0.18 : undefined,
    noiseView: denoiseNoiseViewActive(lane),
    boundedPresentation,
    visibleOnly: stationaryEdit || (highIsoActive && boundedPresentation),
    reducedCleanGrainZoom,
    underlayerOnly: request.underlayerOnly,
    fineGrainUnderlayer: request.underlayerOnly && !request.backgroundUnderlayer,
    microQuick: Boolean(request.microQuick),
    signal: request.token?.signal,
    cleanGrainZoomMoving: () => gradeZoomMoving(),
    reusePackedGrainOnly: request.reason === "grade-grain-evenness",
    checkpointGrainReduction: state.activeWorkflow === "grade" && !request.backgroundUnderlayer && !allowInactive && !viewport
      && denoiseActive && denoiseMethod === "clean_grain"
      && (state.zoomMode === "fit" || request.reason === "zoom-whole-picture") ? () =>
        ["superseded-by-zoom", "superseded-by-navigation", "zoom-needs-whole-picture"].includes(request.token?.cancelReason)
        && state.currentView === lane && state.session?.session_id === sessionId
        && state.editRevision === revision && currentWholeFrameKey(lane) === wholeFrameKey
        && !geometryDraftActive() : null,
    grainZoomLevels: state.activeWorkflow === "grade" && !allowInactive && !request.backgroundUnderlayer
      && denoiseActive && grainZoomMethod(denoiseMethod)
      && (denoiseMethod === "clean_grain" || !viewport && longEdge === gradeFitProcessingEdge())
      && !request.residentHighIsoFit ? grainZoomLevels : null,
    fineGrainGrade: liveGradeGrainSelected(lane),
    action: request.action,
    originalSource: !denoiseActive
      || (highIso && !highIsoActive)
      || (microSelected && (!micro || !(microControls.microLuminance || microControls.microColor))),
    deferSurface: request.underlayerOnly || (replacingDetail && !boundedPresentation && !viewport),
    keepMountedRegion: request.backgroundUnderlayer || Boolean(heldSharpDetail || retainedDetail),
    coversViewport: boundedPresentation ? (region, width, height) => {
      if (nativeGeometryViewport ? !nativeGeometryViewportActive(lane, longEdge, capacityRecovery) : !liveDenoiseViewport()) return false;
      const visible = measureViewport({ width, height });
      viewportMoved = !window.HDRViewportRequest.covers(region, visible);
      return !viewportMoved;
    } : null,
    onFrameSubmitted: boundedPresentation || request.underlayerOnly || replacingDetail || allowInactive ? (region, hdr) => {
      if (request.backgroundUnderlayer) return;
      if (allowInactive) canvas.hdrWholeFrame = null;
      // The held view still shows its sharp picture. Only the base under it
      // is new; the replay decides what that layout needs next.
      if (heldSharpDetail) {
        setGpuSurfaceHdr(lane, hdr);
        return;
      }
      if (canvas.hdrCpuMicroRegion && !retainedDetail) clearDenoiseDetail();
      if (region) region = { ...region, requestedViewport: viewport, gradeKey: wholeFrameKey, processingEdge: longEdge, lane };
      if (sharpLayer && region) {
        sharpLayer.longEdge = longEdge;
        sharpLayer.presentation = null;
        drawCleanGrainLayer(canvas, sharpLayer, region, sharpKey);
      }
      // This pass drew the visible patch into the plain detail canvas. Retire
      // the Grain layers only; clearing the detail canvas would blank the
      // picture just drawn (black view after Denoise off at 100%+).
      else if (region && !request.underlayerOnly && canvas.hdrSharpLayers) releaseCleanGrainLayers(canvas);
      if (region || retainedDetail) canvas.hdrFrameRegion = nativeGeometryViewport && region
        ? { ...region, nativeGeometryViewport: true, capacityRecovery: capacityRecovery || Boolean(recoveredRegion) }
        : (region || retainedDetail);
      else if (!allowInactive && denoiseActive && denoiseMethod === "clean_grain" && state.zoomMode === "fit" && canvas.hdrSharpDetail) {
        parkCleanGrainLayers(canvas, lane);
      } else clearDenoiseDetail();
      if (heldViewport && region) heldViewport.mount();
      if (retireGeometryUnderlayer) {
        canvas.hdrWholeFrame = null;
        state.gpuPreview.scopeSources?.delete(canvas);
        if (canvas.width !== 1) canvas.width = 1;
        if (canvas.height !== 1) canvas.height = 1;
      }
      if (request.underlayerOnly || (nativeGeometryViewport && region && state.geometryPresentationPending)) {
        els.previewImage.style.display = "none";
        canvas.style.display = "block";
        els.emptyState.style.display = "none";
        state.gpuPreparedLane[lane] = true;
        setGpuSurfaceHdr(lane, hdr);
        if (!retainedDetail) acceptPreviewGeometry(region?.frameWidth || canvas.width, region?.frameHeight || canvas.height, longEdge);
      } else {
        applyZoomGeometry();
        syncSharpPatchVisibility(lane);
        if (region && state.zoomMode === "custom" && sharpPatchCoversViewport(region)) rememberZoomScroll();
      }
    } : null,
    // Adaptive reconstruction reads ungraded source pixels. A slider changes
    // the render, but leaves these pixels useful to its replacement. Keep the
    // load alive while the photo and geometry remain the same.
    isSourceCurrent: !request.backgroundUnderlayer && (state.denoise?.enabled || boundedPresentation)
      ? () => !geometryDraftActive() && state.session?.session_id === sessionId
        && gradeSourceIdentity(lane) === sourceIdentity
        && requestedGeometrySignature === geometrySignature()
        && repairSourceGeneration === (state.repairSourceGeneration || 0)
      : null,
    onSourceProgress: (progress) => {
      if (progress.state !== "building" || !sourceOptions.isCurrent() || !hideStatus) return;
      const completed = Math.max(0, Number(progress.completed) || 0);
      const total = Math.max(1, Number(progress.total) || 1);
      setPreviewMessage(gradePreviewLoadingLabel() || "Loading preview...",
        15 + Math.round(30 * completed / total));
    },
    // WebGPU renders directly into the mounted canvas. Guard inside the
    // renderer, before it resizes or submits to that canvas, because rejecting
    // the result here after await would already be visibly too late. The
    // coordinator's token covers generations and cancellation; these are the
    // app-domain facts it cannot know.
    isCurrent: () => (typeof request.isCurrent === "function" ? request.isCurrent() : true)
      && microStillCurrent()
      && !geometryDraftActive()
      && state.session?.session_id === sessionId
      && gradeSourceIdentity(lane) === sourceIdentity
      && denoiseMethod === state.denoise?.controls?.method
      && denoiseActive === (state.denoise?.enabled && !state.denoiseRuntime?.[lane]?.showOriginal)
      && (generation === state.previewGeneration[lane]
        || (request.interactiveSnapshot && state.previewScheduler?.interacting))
      && requestedGeometrySignature === geometrySignature()
      && (!denoiseActive || request.interactiveSnapshot || wholeFrameKey === currentWholeFrameKey(lane, generation))
      && (allowInactive || lane === state.currentView)
      && (allowInactive || !state.comparePeekActive)
      // A softer drag frame is never shown after release. One still on
      // the GPU when the pointer lifts is dropped before it reaches the
      // canvas; the settled pass that follows the release draws full detail.
      && !(request.coarse && request.reason === "drag-coarse" && !state.previewScheduler?.interacting),
  };
  const renderer = state.gpuPreview;
  const gpuGrain = !request.backgroundUnderlayer && liveGradeGrainSelected(lane) && renderer.denoiseSourceSelector.cache.grain;
  // A fit-driving control can use the previous coefficients during a drag,
  // but even a full-resolution viewport is not exact for the new setting.
  const grainControls = gpuGrain ? renderer.denoiseSourceSelector.controls : null;
  const mismatchFit = denoiseMethod === "clean_grain" && Boolean(gpuGrain && grainControls) && !sourceOptions.originalSource
    && grainControls.grainEvenness > 0 && grainControls.luminance > 0
    && (!gpuGrain.fit || gpuGrain.fitKey !== renderer.fineGrainFitKey({
      ...gradeFineGrainFitRequest(lane), controls: grainControls, model: renderer.denoiseSourceSelector.cache.model,
    }));
  if (!sourceOptions.isCurrent()) return refuse("superseded-before-render");
  try {
    const draw = boundedPresentation
      ? renderer.renderTo.bind(renderer, sharpLayer?.element || els.previewDenoiseDetail) : renderer.render.bind(renderer);
    const render = () => draw(
      sessionId,
      lane,
      adjustmentsSnapshot,
      sampleCurvePoints,
      longEdge,
      localSnapshot,
      state.editRevision,
      maskOverlay,
      projectReferenceWhiteNits(),
      { width: state.session.source.width, height: state.session.source.height },
      sourceOptions,
    );
    const result = await (cpuGrainToken ? trackGrainCpuWork(lane, denoiseMethod, render) : render());
    if (!result) {
      if (sideBySideGeometryViewport && viewportMoved && sourceOptions.isCurrent()
        && !nativeGeometryOutputRect(frameSize)) return deferOffscreen(frameSize);
      const reason = renderer.lastRenderRefusal?.reason;
      if (gpuGrain && (reason?.startsWith("tiled-encode-failed:validation:")
        || reason === "tiled-encode-failed:tile graph allocation failed"
        || reason === "intermediate-allocation-failed")) throw new Error(reason);
      if (viewportMoved && sourceOptions.isCurrent()) {
        // A newer zoom may already be waiting for this same-scale pass to
        // unwind. Only uncovered panning without that owner needs follow-up.
        if (!state.zoomRefinementTimer && !state.renderCoordinator?.notePan(lane)) {
          scheduleZoomRefinement({ continuous: true });
        }
        return refuse("superseded-viewport-changed");
      }
      if (reason === "app-memory-ceiling" && request.reason === "zoom-scale" && !heldViewport && sourceOptions.isCurrent()) {
        // Zoom has no settle fallback of its own. Keep the mounted canvas
        // while the bounded CPU picture for this zoom is prepared.
        refuse(reason);
        return await renderPreviewForLane(lane, true, longEdge, {
          showProgress: false, action: request.action, isCurrent: sourceOptions.isCurrent,
        });
      }
      return refuse(reason || "renderer-returned-nothing");
    }
    // A background submission is not visible until the device has finished
    // the new swap image. Keep the old layout until that fence, then publish
    // its key. Cancelled work cannot unlock navigation.
    if (request.backgroundUnderlayer) await renderer.waitForSubmittedWork?.();
    if (!sourceOptions.isCurrent()) return refuse("superseded-during-render");
    // Live input can advance the Grade key before the coalesced Denoise
    // queue installs its controls. A Fit-sized proxy is not proof that the
    // pixels were prepared for that newer key.
    const fitDenoiseControls = sourceOptions.gradeFitBase && denoiseActive
      && (denoiseMethod === "clean_grain" ? renderer.denoiseSourceSelector?.controls
        : highIsoActive ? grainControls : null);
    const fitDenoiseMismatch = fitDenoiseControls && Object.entries(denoiseRendererControls(state.denoise.controls))
      .some(([key, value]) => fitDenoiseControls[key] !== value);
    const approximate = Boolean(result.approximate || mismatchFit || fitDenoiseMismatch
      || request.microQuick || (micro && tier === "interactive" && !boundedPresentation));
    if (!allowInactive && !boundedPresentation) {
      canvas.hdrWholeFrame = !viewport || result.execution === "direct" ? {
        key: wholeFrameKey, edge: longEdge, sessionId, lane, geometrySignature: requestedGeometrySignature,
        presentation: approximate || wholeFrameKey !== currentWholeFrameKey(lane) ? null
          : { ...result, generation, grainRoute: denoiseActive && denoiseMethod !== "standard"
          ? { method: denoiseMethod, sessionId, route: cpuGrainToken ? "cpu" : "gpu" } : null },
      } : null;
    }
    if (request.underlayerOnly && canvas.hdrFrameRegion?.lane && canvas.hdrFrameRegion.lane !== lane) {
      // The sharp picture of the lane just left must not sit on this one's base.
      for (const layer of canvas.hdrSharpLayers || []) layer.element.hidden = true;
      els.previewDenoiseDetail.hidden = true;
    }
    if (request.underlayerOnly || request.backgroundUnderlayer) return true;
    if (heldSharpDetail) {
      if (hideStatus) hidePreviewMessage();
      syncSharpPatchVisibility(lane);
      return true;
    }
    if (logDecision && diagnostics) {
      const plan = renderer.lastRenderPlan;
      const execution = result.execution || "direct";
      diagnostics.event("grade", "preview_route", {
        ...diagnosticFields(), route: "gpu", reason: "gpu_render_succeeded",
        execution, width_px: result.width, height_px: result.height,
        requested_bytes: plan?.totals?.peakLogicalBytes,
        budget_bytes: plan?.budgetBytes,
        planner_violations: plan?.decision?.violations?.map(violation => violation.rule),
        duration_ms: Math.round(performance.now() - renderStartedAt),
      }, context);
    }
    state.gpuRenderRetries = 0;
    state.gpuFailurePolicy?.noteSuccess(state.session?.session_id ?? null);
    // The coordinator arms the whole-frame catch-up once this pass presents,
    // so the refinement boundary stops being visible as a seam. It owns the
    // deferred follow-up and cancels it on a newer edit or a mode change.
    state.gpuPreparedLane[lane] = true;
    setGpuSurfaceHdr(lane, result.hdr);
    els.previewImage.style.display = "none";
    els.previewCanvas.style.display = "block";
    els.emptyState.style.display = "none";
    state.previewInfo = {
      mediaType: "WebGPU canvas",
      transport: "GPU texture",
      colorSpace: result.hdr ? "Display P3 extended" : "sRGB",
      transfer: "linear canvas",
      bitDepth: result.proxyFormat === "rgba16float" ? "16-bit float proxy" : "32-bit float proxy",
      notes: `Settled WebGPU authoring preview · ${longEdge}px proxy · export quality unchanged`,
    };
      state.previewInfoByLane[lane] = state.previewInfo;
    acceptPresentation(
      lane,
      tier,
      result.width || longEdge,
      result.height || longEdge,
      "WebGPU",
      "",
      result.sourceSerial,
      generation,
      result.execution || "direct",
      result.processedLongEdge || longEdge,
      null,
      request.coarse,
      approximate,
      "",
      denoiseActive && denoiseMethod !== "standard" && (!microSelected || micro) && (!highIso || highIsoActive) ? {
        method: denoiseMethod, sessionId, route: cpuGrainToken ? "cpu" : "gpu",
        key: cpuGrainToken ? renderer.denoiseSourceSelector?.cache?.grainFallbackKey : null,
        reason: cpuGrainToken ? renderer.denoiseSourceSelector?.cache?.grainFallbackReason : null,
        reduced: approximate,
      } : null,
      wholeFrameKey,
    );
    if (sharpLayer && !sharpLayer.element.hidden && state.acceptedPresentation?.exact
        && state.acceptedPresentation.generation === generation) {
      sharpLayer.presentation = state.acceptedPresentation;
    }
    if (highIsoActive && !allowInactive && !activeHighIsoFitRefresh(lane)
        && renderer.matchingHighIsoPicture(sessionId, highIsoSourceOptions())?.takeEvictedZoomLevel()) {
      queueHighIsoRecipeFit(lane);
    }
    const exactEdge = refinementProxyLongEdge();
    const visibleEdge = Math.min(exactEdge, Math.max(1, displayedLongEdge()));
    // Total wall time is the model input on purpose. Feeding
    // the renderer's graph-only stage time here (source and mask waits
    // excluded): at 42 MP it made the controller skip the coarse frame
    // entirely at warm 50%, because a scale change always pays a fresh source
    // upload and that upload is exactly the cost the coarse frame buys down.
    state.previewLatencyController?.record({ graph: previewGraphTimingKey(lane), edge: longEdge,
      exactEdge, visiblePixels: visibleEdge * visibleEdge, elapsedMs: performance.now() - renderStartedAt });
    applyZoomGeometry();
    renderReadouts();
    if (micro || highIso) renderDenoiseControls();
    if (denoiseActive && (!microSelected || micro) && !request.microQuick && !result.approximate && tier !== "interactive") {
      const grain = renderer.denoiseSourceSelector?.cache?.grain;
      if (grain?.gpu) renderer.grainFailures.succeeded(grain.sourceKey);
      renderer?.grainEvent?.("grain_presented", grain && !grain.gpu ? "cpu" : "gpu",
        grain && !grain.gpu ? "cpu_prepared_grain_selected" : grain?.gpu ? "gpu_grain_selected" : "gpu_adaptive_selected",
        request.action, { lane, method: denoiseMethod, long_edge_px: longEdge });
    }
      if (hideStatus) hidePreviewMessage();
      const submittedAt = performance.now();
      requestAnimationFrame((animationFrameAt) => {
        if (serial !== state.gpuRenderSerial || (!allowInactive && (lane !== state.currentView || state.comparePeekActive))
          || (presentation?.reason === "compare-peek" && !presentation.isCurrent())) return;
        if (state.acceptedPresentation?.gradeKey) retireStaleGradeExactLabel(lane);
        // rAF supplies the start of the frame, which can precede this render's
        // submission. Use the callback observation for latency, retaining the
        // frame timestamp independently for trace interpretation.
        const presentedAt = performance.now();
        state.gpuPreview?.recordPresentation?.({
          serial,
          lane,
          longEdge,
          submittedAt,
          presentedAt,
          submitToPresentMs: presentedAt - submittedAt,
          animationFrameAt,
        });
        if (request.action && denoiseActive && denoiseMethod === "clean_grain" && !result.approximate) {
          diagnostics?.event?.("denoise", "grain_frame_visible", {
            lane, long_edge_px: longEdge, duration_ms: presentedAt - renderStartedAt,
            submit_to_present_ms: presentedAt - submittedAt,
          }, request.action);
        }
        window.dispatchEvent(new CustomEvent("hdrfinisher:preview-presented", {
          detail: { serial, sourceSerial: result.sourceSerial, generation, lane, longEdge, submittedAt, presentedAt, sessionId, tier, coarse:Boolean(request.coarse), wholeFrame:!viewport, execution: result.execution },
        }));
        if (maskOverlay) {
          window.dispatchEvent(new CustomEvent("hdrfinisher:mask-presented", {
            detail: {
              localId: maskOverlay.localId,
              generation: serial,
              longEdge,
              requestedAt: submittedAt,
              presentedAt,
              gpuResident: true,
              cpuMaskMs: null,
              byteLength: 0,
            },
          }));
        }
      });
      if (tier !== "interactive") scheduleGradeUnderlayer(lane);
      if (nativeGeometryViewport && !request.coarse && tier !== "interactive") state.offscreenGeometryPreview = null;
      return true;
  } catch (error) {
    if (request.backgroundUnderlayer) return refuse("background-underlayer-failed", error?.message);
    if (request.residentHighIsoFit) return refuse("resident-high-iso-fit-unavailable", error?.message);
    if (!sourceOptions.isCurrent() || error?.name === "AbortError" || (denoiseActive && error?.status === 409)) {
      renderer?.grainEvent?.("grain_cancelled", "refused", "superseded", request.action, { lane, method: denoiseMethod });
      return refuse("superseded-during-render");
    }
    if (error?.status === 507) return sourceCapacityRefusal(error);
    if (highIsoActive) {
      // A permanent refusal shows the picture without High ISO, once.
      if (latchHighIsoUnavailable(error)) return renderGpuDraftForView(lane, request);
      denoiseRetryError(lane, error?.message || "High ISO could not draw the GPU preview.");
      return refuse("high-iso-unavailable", error?.message);
    }
    if (reducedCleanGrainZoom && error?.grainReason === "app_memory_ceiling") {
      // This level did not fit, not this photo's Denoise recipe. Keep the
      // current Fit pixels and allow one quiet capacity retry instead of
      // latching the native Grain source and developing it again on the CPU.
      return sourceCapacityRefusal(error);
    }
    if (micro || (gpuGrain && renderer.denoiseSourceSelector?.cache?.grain === gpuGrain)) {
      const current = () => sourceOptions.isCurrent() && state.gpuPreview === renderer;
      const key = gpuGrain?.sourceKey ?? renderer.grainSourceKey(sessionId, requestedGeometrySignature,
        sourceIdentity, repairSourceGeneration, denoiseMethod);
      const failure = renderer.noteGrainFailure(key, error, request.action);
      if (!failure) return refuse("superseded-during-render");
      if (failure.reason === "javascript_runtime_error") return refuse("gpu-failed:unknown", error.message);
      if (await renderer.recoverGrainFailure(key, failure, current, request.action)) {
        return renderGpuDraftForView(lane, { ...request, skipMicroQuick: true });
      }
      if (!current()) return refuse("superseded-during-render");
      if (!micro) {
        state.denoiseRuntime[lane].dirty = true;
        return renderGpuDraftForView(lane, request);
      }
      renderer?.grainEvent?.("grain_route", "cpu", failure.reason, request.action, { lane, method: denoiseMethod });
      useMicroGrainCpu(lane, Object.assign(new Error(error.message), {
        grainSourceKey: key, grainReason: failure.reason,
      }), request.action);
      return refuse("micro-grain-cpu", error?.message);
    }
    if (error?.grainPreparationReplaced) {
      invalidateDenoisePreparation(lane, { dirty: true });
      if (!request.retriedGrainPreparation) {
        return renderGpuDraftInner(lane, { ...request, retriedGrainPreparation: true });
      }
      denoiseRetryError(lane, "Grain preparation expired.");
      return refuse("denoise-preparation-expired");
    }
    const verdict = state.gpuFailurePolicy
      ? state.gpuFailurePolicy.record(error, { superseded: Boolean(error?.recoverable), work: state.session?.session_id ?? null })
      : {
        kind: error?.recoverable ? "superseded" : "transport",
        recoverable: true,
        retryable: false,
        disabled: false,
        detail: error?.message || "WebGPU draft failed",
      };
    if (verdict.kind === "superseded") {
      console.debug("WebGPU authoring render deferred until geometry commit.", error);
      // Say so. A silent false leaves the previous refusal standing, and the
      // settle pass then reads an old hard refusal (stale geometry, say) as
      // this render's and draws a CPU picture for an ordinary supersession.
      return refuse("superseded-during-render");
    }
    if (verdict.recoverable && !verdict.disabled) {
      // Section 5.8 and the GPU failure rule (master PRD, November 6): keep
      // the device and the accepted frame. Only a temporary cause (timeout,
      // memory other work may hold, a lost device) gets one more GPU try,
      // keeping the frame meanwhile. Anything else, or a second failure, uses
      // the CPU picture for this render; repeated validation failure stops
      // the GPU for this photo only.
      state.gpuPreview.detail = `${verdict.kind} failure: ${verdict.detail}`;
      state.displayInfo.gpu = state.gpuPreview.detail;
      renderReadouts();
      if (verdict.retryable && state.gpuRenderRetries < 1) {
        state.gpuRenderRetries += 1;
        if (logDecision) diagnostics?.event("grade", "preview_retry", {
          ...diagnosticFields(), level: "warn", route: "gpu", reason: previewDiagnosticReason(`gpu-failed:${verdict.kind}`),
          retry_count: state.gpuRenderRetries,
        }, context);
        console.warn(`WebGPU authoring render failed (${verdict.kind}); retrying once on the GPU.`, error);
        window.setTimeout(() => {
          if (state.session) settlePreview(lane, { action: state.session.session_id === sessionId ? context : null }).catch(() => null);
        }, 250);
        return refuse(`gpu-retry-scheduled:${verdict.kind}`);
      }
      console.warn(`WebGPU authoring render failed (${verdict.kind}); using the CPU picture for this render${verdict.workDisabled ? " and for the rest of this photo" : ""}.`, error);
      return refuse(`gpu-failed:${verdict.kind}`, verdict.detail);
    }
    if (logDecision) diagnostics?.event("grade", "preview_failed", {
      ...diagnosticFields(), level: "error", route: "cpu", reason: previewDiagnosticReason(`gpu-failed:${verdict.kind}`),
    }, context);
    console.warn("WebGPU authoring render failed permanently; using raw CPU preview.", error);
    state.gpuPreview.available = false;
    setGpuSurfaceHdr(lane, false);
    state.gpuPreview.detail = `${verdict.kind} failure: ${verdict.detail}`;
    state.displayInfo.gpu = state.gpuPreview.detail;
    renderReadouts();
    return false;
  } finally {
    // A refused presentation may already have configured its new surface.
    // A canvas that was never mounted has no presentation owner to retire it.
    if (sharpLayer && !existingSharp && !canvas.hdrSharpLayers?.includes(sharpLayer)) {
      releaseCleanGrainLayer(sharpLayer);
    }
  }
}

async function resolveGpuViewport(longEdge, measuredViewport, { remeasure, includeWhole, measure, isCurrent }) {
  let frameSize = gpuFrameSizeAt(longEdge);
  if ((measuredViewport || remeasure) && !frameSize) {
    await ensureGeometryCoordinateMap(longEdge, { reportFailure: true });
    frameSize = gpuFrameSizeAt(longEdge);
    if (!frameSize && isCurrent()) throw new Error("The exact preview frame dimensions are unavailable.");
  }
  if (!isCurrent()) return null;
  const viewport = remeasure && frameSize
    ? (measure ? measure(frameSize) : visibleOutputRect(frameSize.width, frameSize.height, { includeWhole }))
    : measuredViewport;
  return { frameSize, viewport };
}

function clearPreviewImage() {
  clearDenoiseDetail();
  els.previewCanvas.hdrWholeFrame = null;
  els.previewCanvas.hdrMissingPreviewTiles = null;
  els.previewImage.onload = null;
  els.previewImage.onerror = null;
  els.previewImage.removeAttribute("src");
  els.previewImage.style.display = "none";
  els.previewCanvas.style.display = "none";
  els.emptyState.style.display = "grid";
  clearPreviewOverlay();
}

function activePreviewElement() {
  if (els.chromeProofImage?.style.display !== "none") return els.chromeProofImage;
  if (els.previewCanvas.style.display === "none") return els.previewImage;
  return els.previewCanvas.hdrFrameRegion ? els.previewCanvas.parentElement : els.previewCanvas;
}

function previewCanvasFrameSize() {
  const canvas = els.previewCanvas;
  return { width: canvas.hdrFrameRegion?.frameWidth || canvas.width,
    height: canvas.hdrFrameRegion?.frameHeight || canvas.height };
}

function visiblePreviewCanvasRect() {
  const { width, height } = previewCanvasFrameSize();
  return visibleOutputRect(width, height);
}

/**
 * The part of the presented canvas the viewer can actually see, in output
 * pixels, or null when the whole frame is visible (Fit).
 *
 * Measured from the mounted canvas and the scrolling dropzone rather than from
 * the zoom model, so centering, scroll position, comparison layouts and any
 * future transform are all accounted for by construction. Returning null for a
 * fully visible frame is deliberate: a Fit viewport has no offscreen tiles to
 * skip and must keep the whole-frame path.
 */
function visibleOutputRect(outputWidth, outputHeight, { includeWhole = false, element = null, box, bounds } = {}) {
  if (!previewIsVisible()) return null;
  const width = Math.max(1, Math.floor(Number(outputWidth) || 0));
  const height = Math.max(1, Math.floor(Number(outputHeight) || 0));
  const canvas = els.previewCanvas;
  box ||= (element || (canvas.hdrFrameRegion ? canvas.parentElement : canvas)).getBoundingClientRect();
  if (!(box.width > 0 && box.height > 0)) return null;
  const viewport = bounds || els.dropzone.getBoundingClientRect();
  const left = Math.max(box.left, viewport.left);
  const top = Math.max(box.top, viewport.top);
  const right = Math.min(box.right, viewport.right);
  const bottom = Math.min(box.bottom, viewport.bottom);
  if (right <= left || bottom <= top) return null;
  const scaleX = width / box.width;
  const scaleY = height / box.height;
  const x = Math.max(0, Math.floor((left - box.left) * scaleX));
  const y = Math.max(0, Math.floor((top - box.top) * scaleY));
  const visibleWidth = Math.min(width - x, includeWhole
    ? Math.ceil((right - box.left) * scaleX) - x : Math.ceil((right - left) * scaleX));
  const visibleHeight = Math.min(height - y, includeWhole
    ? Math.ceil((bottom - box.top) * scaleY) - y : Math.ceil((bottom - top) * scaleY));
  if (!(visibleWidth > 0 && visibleHeight > 0)) return null;
  if (!includeWhole && x === 0 && y === 0 && visibleWidth >= width && visibleHeight >= height) return null;
  return { x, y, width: visibleWidth, height: visibleHeight };
}

function previewIsVisible() {
  return Boolean(state.session && activePreviewElement().style.display !== "none");
}

function previewInfoFromResponse(response, kind) {
  const mediaType = response.headers.get("content-type") || "unknown";
  if (kind === "hdr") {
    if (mediaType.startsWith("image/png")) {
      return {
        mediaType,
        transport: "PNG",
        colorSpace: "sRGB",
        transfer: "sRGB",
        bitDepth: "8-bit",
        notes: "Deterministic HDR-to-SDR preview for a standard-range display",
      };
    }
    return {
      mediaType,
      transport: "AVIF",
      colorSpace: "BT.2020",
      transfer: "PQ",
      bitDepth: "10-bit 4:4:4",
      notes: "Browser-decoded HDR preview",
    };
  }
  return {
    mediaType,
    transport: "PNG",
    colorSpace: "sRGB",
    transfer: "sRGB",
    bitDepth: "8-bit",
    notes: "Embedded or derived SDR fallback",
  };
}

function invalidatePreview(lane, { local = false, markDirty = true, cascadeLinkedSdr = true } = {}) {
  // All Grade edits invalidate the view here, including history, bypass and
  // source geometry changes that make the full Bayer preparation unusable.
  const renderer = state.gpuPreview;
  // As with the other Denoise methods, bypass changes what is drawn, not
  // which sensor belongs to the current method. Real source changes, an
  // incompatible grade and method replacement still retire it.
  if (renderer?.highIsoSource && (state.denoise?.controls.method !== "high_iso"
      || highIsoUnavailable(state.currentView)
      || renderer.highIsoSource.key !== JSON.stringify([state.session?.session_id, highIsoSourceOptions().highIsoSourceKey]))) {
    renderer.releaseHighIsoSource();
  }
  if (lane === state.currentView) {
    cancelGeometryUnderlayer();
    clearPreviewCapacityRecovery();
    const base = els.previewCanvas;
    for (const layer of base?.hdrSharpLayers || []) {
      if (layer !== base.hdrSharpDetail) releaseCleanGrainLayer(layer);
    }
    if (base?.hdrSharpLayers) base.hdrSharpLayers = base.hdrSharpLayers.filter(layer => layer.region);
  }
  window.HDRSourceTransport?.clearCapacityRefusals(state.gpuPreview);
  clearGeometryMapCapacityRefusals();
  if (state.zoomScopeTimer && lane === state.currentView) clearZoomScopeRefresh();
  if (cascadeLinkedSdr && lane === "hdr" && state.adjustments?.sdr?.linked_to_hdr) {
    invalidatePreview("sdr", { local: true, markDirty: false });
  }
  if (markDirty && !local) markGlobalEditDirty();
  // A newer edit makes the pending catch-up obsolete; it would render the old
  // generation into the frame. The same is true of the deferred pan pass: its
  // newly exposed strip belongs to the generation the edit just replaced.
  // The coordinator bumps the generation and cancels both follow-ups; the
  // mirror keeps every existing reader of previewGeneration valid.
  const coordinator = state.renderCoordinator;
  if (coordinator) {
    coordinator.noteEdit(lane, {
      preserveInteractive: pacedPreviewInteraction(lane),
    });
    state.previewGeneration[lane] = coordinator.generation(lane, "edit");
  } else {
    cancelRoiCatchUp();
    cancelRoiPanRefinement();
    state.previewGeneration[lane] += 1;
  }
  if (lane === state.currentView && state.overlayPresented
    && state.overlayPresented.generation !== state.previewGeneration[lane]) {
    // The old overlay remains fully composited while its replacement renders.
    // Dimming here made every slider input look like the overlay toggled off.
    els.previewOverlay.dataset.stale = "true";
  }
  window.HDRProofing?.invalidate(lane);
  renderCompareStatus();
  updateExportAvailability();
  // The generation bump is what moves the viewer to Updating. Reporting it
  // here is what keeps that feedback inside the 100 ms acceptance target,
  // rather than waiting for the render that follows.
  if (lane === state.currentView) renderViewerStatus();
}

function clearPreviewCache({ preservePicture = false } = {}) {
  cancelGeometryUnderlayer();
  clearPreviewCapacityRecovery();
  window.HDRSourceTransport?.clearCapacityRefusals(state.gpuPreview);
  clearGeometryMapCapacityRefusals();
  geometryCoordinateMapRequests.clear();
  geometryCoordinateMapCache.clear();
  geometryFullOutputFrames.clear();
  // Source/project replacement must retire tool transactions, without copying
  // their old snapshots into the newly loaded document.
  state.perspectiveSolveController?.abort();
  state.perspectiveSolveController = null;
  state.perspectiveMode = false;
  clearPerspectiveGpuDraft();
  state.perspectiveApplyOperation = null;
  state.perspectiveFailedDraft = null;
  setPerspectiveStatus("Choose a guide tool or move a slider.", "");
  state.perspectiveDraftGeometry = null;
  state.perspectiveGuides = null;
  state.perspectiveGuidesDirty = false;
  state.perspectiveTool = null;
  state.perspectiveGuideDrag = null;
  state.rotateDraftGeometry = null;
  state.cropMode = false;
  state.cropDraftGeometry = null;
  state.cropEditBaseCrop = null;
  state.cropDrag = null;
  state.geometryTool = null;
  state.straightenGestureActive = false;
  state.straightenPreviewBaseAngle = null;
  state.globalEditDirty = false;
  state.globalEditSyncPending = null;
  state.denoiseSyncPending = null;
  for (const overlay of [els.cropEditorOverlay, els.perspectiveEditorOverlay, els.straightenGridOverlay]) {
    overlay?.classList.add("hidden");
    overlay?.setAttribute("aria-hidden", "true");
  }
  renderGeometryToolState();
  renderPerspectiveControls();
  state.geometryTransformHandoffSignature = null;
  state.detailInteractionRestore = null;
  clearRotateDraftTransformProperties();
  state.previewScheduler?.cancel();
  state.perspectivePreviewController?.abort();
  state.perspectivePreviewController = null;
  window.clearTimeout(state.perspectivePreviewTimer);
  state.perspectivePreviewTimer = 0;
  if (state.perspectivePreviewUrl) URL.revokeObjectURL(state.perspectivePreviewUrl);
  state.perspectivePreviewUrl = null;
  state.scopeRequestInFlight?.controller?.abort();
  state.gpuScopeRequestInFlight?.controller?.abort();
  state.pendingScopeRequest?.resolve(false);
  state.pendingGpuScopeRequest?.resolve(false);
  state.scopeRequestInFlight = null;
  state.pendingScopeRequest = null;
  state.pendingGpuScopeRequest = null;
  state.scopeAwaitingPresentation = null;
  state.scopeUnavailable = null;
  state.scopeResultPresentation = null;
  state.acceptedPresentation = null;
  resetZoomNavigation();
  state.overlayAbortController?.abort();
  state.overlayAbortController = null;
  // The coordinator retires every lane's tokens, retained-frame facts and
  // deferred follow-ups. Its generations stay monotonic, so work already
  // queued by the browser can never publish into the replacement document.
  state.renderCoordinator?.noteSource(null);
  for (const lane of ["hdr", "sdr"]) {
    state.previewControllers[lane]?.abort();
    state.previewControllers[lane] = null;
    const cached = state.previewCache[lane];
    if (cached?.url) URL.revokeObjectURL(cached.url);
    state.previewCache[lane] = null;
    state.previewGeneration[lane] = state.renderCoordinator
      ? state.renderCoordinator.generation(lane, "edit")
      : 0;
  }
  resetLaneCompareHold();
  endBeforePeek();
  state.beforeRenderedKey = null;
  state.comparisonRenderedLane = null;
  state.comparisonRenderedGeneration = null;
  state.comparisonRenderedGeometry = null;
  if (!preservePicture) clearGpuSurfaceHdr();
  state.gpuPreparedLane = { hdr: false, sdr: false };
  // A replacement source can have a completely different orientation. Do not
  // let the previous session's fitted aspect survive until the new GPU canvas
  // has presented its first frame.
  state.zoomReferenceFrame = null;
  state.geometryPresentationPending = false;
  // Keep this monotonic across source/session replacement so an old readback
  // can never collide with the first generation of the new source.
  state.scopeGeneration += 1;
  els.scopeFreshness.textContent = "Waiting";
  els.scopeFreshness.classList.remove("updating");
  if (!preservePicture) clearPreviewImage();
  clearComparisonPreview();
  window.HDRProofing?.reset();
}

function cacheReady(lane) {
  const cached = state.previewCache[lane];
  return Boolean(
    (gpuPreviewEligible(lane) && state.gpuPreparedLane[lane])
    || (cached?.generation === state.previewGeneration[lane]
      && cached.geometrySignature === geometrySignature()
      && (cached.url || cached.raw)),
  );
}

async function showCachedPreview(lane, { skipGpu = false, isCurrent = () => true, reason } = {}) {
  if (geometryDraftActive() || !isCurrent()) return false;
  const sessionId = state.session?.session_id;
  const cached = state.previewCache[lane];
  // Restoring a view is the final presentation, not a grading gesture. The
  // display-bounded default can replace a refined frame with a 1K proxy after
  // comparison/peek or cancelling Perspective, with no scheduler task left to
  // refine it again. Request the selected quality explicitly; geometry may
  // make the returned bitmap smaller than the requested proxy edge.
  if (!skipGpu && !cached?.reducedEdge && gpuPreviewEligible(lane) && state.gpuPreparedLane[lane] && await renderGpuDraft(lane, {
    allowInactive: lane !== state.currentView,
    longEdge: refinementProxyLongEdge(),
    tier: "refinement",
    reason,
  })) return isCurrent();
  const cacheIsCurrent = () => isCurrent() && !geometryDraftActive() && state.session?.session_id === sessionId
    && cached === state.previewCache[lane] && cached?.generation === state.previewGeneration[lane]
    && cached.geometrySignature === geometrySignature();
  if (!cached || !cacheIsCurrent()) return false;
  if (cached.raw) applyRawPreview(cached, lane);
  else if (cached.url) {
    if (!await applyPreviewUrl(cached.url, cacheIsCurrent) || !cacheIsCurrent()) return false;
    const cachedProcessedEdge = cached.reducedEdge || cached.requestedLongEdge || cached.longEdge;
    acceptPresentation(lane, cachedProcessedEdge >= refinementProxyLongEdge() ? "refinement" : "settled", cached.width, cached.height, state.previewInfoByLane[lane].transport, "CPU/backend", null, cached.generation, null, cachedProcessedEdge, cached.scopePeak, false, false, cached.memoryNotice || describeReducedDenoisePreview(cached.reducedEdge), cached.grainRoute);
  }
  state.previewInfo = state.previewInfoByLane[lane];
  renderReadouts();
  if (!skipGpu && lane === state.currentView && !state.comparePeekActive
    && (cached.requestedLongEdge || cached.longEdge || 0) < refinementProxyLongEdge()) {
    debouncePreview(lane);
  }
  return true;
}

/**
 * Whether the editor is actually idle.
 *
 * The inactive lane's preparation is a whole-frame proxy upload for a lane
 * nobody is looking at. `requestIdleCallback` fires on any quiet moment in the
 * event loop, including the gap between a settled frame and the refinement
 * that is about to follow it. This gate is the app's own answer: no draft in
 * flight, no gesture, and no pass queued or running for either lane.
 */
function previewIdleNow() {
  if (!state.session || state.gpuDraftInFlight || geometryDraftActive()) return false;
  if (state.previewScheduler?.interacting) return false;
  const coordinator = state.renderCoordinator;
  if (coordinator) {
    for (const lane of ["hdr", "sdr"]) {
      const laneState = coordinator.state(lane);
      if (laneState.inFlight || laneState.pending
        || laneState.panTimerPending || laneState.catchUpTimerPending) return false;
    }
  }
  return true;
}

function canPreloadInactiveLane(lane, longEdge = settledProxyLongEdge()) {
  return lane !== state.currentView && gpuPreviewEligible(lane)
    && !cpuMicroPreviewSelected(lane) && longEdge < previewTargetLongEdge("full");
}

function prepareInactivePreview({ immediate = false, allowCpu = false } = {}) {
  if (!state.session) return;
  const other = state.currentView === "hdr" ? "sdr" : "hdr";
  if (state.compareLayout !== "single") {
    renderComparisonPreview(other).catch(() => null);
    return;
  }
  if (cacheReady(other)) {
    renderCompareStatus();
    return;
  }
  // An explicit comparison gesture runs now; the automatic path waits for
  // true idle so a background lane cannot compete with the edit on screen.
  if (immediate) {
    if (!state.inactiveSourceController) {
      void preloadInactiveLane(other, state.previewGeneration[other], { immediate, allowCpu });
    }
    return;
  }
  if (!canPreloadInactiveLane(other)) return;
  state.previewScheduler?.scheduleInactive(other, state.previewGeneration[other], previewIdleNow);
}

/**
 * Once a magnified view has settled on the region route, stream the whole
 * frame's source to the device in the background. Later pans copy their
 * region from it instead of downloading it again (PAN-FETCH-01). The renderer
 * declines when the store would crowd the memory budget.
 */
async function holdSourceForPanning(lane, longEdge) {
  // The view may have left this size since the catch-up was armed.
  if (!state.session || lane !== state.currentView || !gpuPreviewEligible(lane)
    || gradeDisplayViewportActive(longEdge) || nativeDenoiseViewport(lane)
    || nativeGeometryViewportActive(lane) || requiredProcessingLongEdge() !== longEdge
    || !state.gpuPreview?.holdSourceForPanning) return;
  const sessionId = state.session.session_id;
  const sourceIdentity = gradeSourceIdentity(lane);
  const signature = geometrySignature();
  const controller = new AbortController();
  state.panSourceController?.abort();
  state.panSourceController = controller;
  try {
    await state.gpuPreview.holdSourceForPanning(
      sessionId, lane, longEdge, signature, state.editRevision, approximateGpuFrameSizeAt(longEdge),
      { identity: sourceIdentity, signal: controller.signal, isCurrent: () => !controller.signal.aborted
        && state.session?.session_id === sessionId && state.currentView === lane
        && gradeSourceIdentity(lane) === sourceIdentity
        && geometrySignature() === signature && requiredProcessingLongEdge() === longEdge },
    );
  } catch (error) {
    // An edit or a zoom ends the stream early; the next settled view asks again.
    if (!controller.signal.aborted) console.debug("Whole-source hold for panning skipped.", error);
  } finally {
    if (state.panSourceController === controller) state.panSourceController = null;
  }
}

async function preloadInactiveLane(lane, generation, { immediate = false, allowCpu = false } = {}) {
  if (!state.session || generation !== state.previewGeneration[lane] || lane === state.currentView) return;
  if (state.compareLayout !== "single" && lane !== state.currentView) {
    await renderComparisonPreview(lane);
    return;
  }
  const longEdge = settledProxyLongEdge();
  if (!immediate && !canPreloadInactiveLane(lane, longEdge)) return;
  const controller = new AbortController();
  state.inactiveSourceController?.abort();
  state.inactiveSourceController = controller;
  const session = state.session;
  const signature = geometrySignature();
  const sourceIdentity = gradeSourceIdentity(lane);
  const isCurrent = () => !controller.signal.aborted && state.session === session
    && lane !== state.currentView && state.compareLayout === "single"
    && gradeSourceIdentity(lane) === sourceIdentity && geometrySignature() === signature
    && generation === state.previewGeneration[lane];
  try {
    if (gpuPreviewEligible(lane) && !cpuMicroPreviewSelected(lane)) {
      try {
        await state.gpuPreview.loadProxy(session.session_id, lane, longEdge, signature, state.editRevision,
          sourceIdentity, { signal: controller.signal, isCurrent });
        if (!isCurrent()) return;
        state.gpuPreparedLane[lane] = true;
      } catch (error) {
        if (isCurrent()) console.debug("Inactive GPU lane preparation skipped.", error);
      }
    }
    if (!isCurrent()) return;
    // CPU has no speculative inactive-lane work. An explicit held Compare
    // may render the missing rendition without presenting it on completion.
    if (!cacheReady(lane) && (allowCpu || state.comparePendingPeek && state.compareHeld)) {
      await renderPreviewForLane(lane, false, longEdge, {
        showProgress: false, denoiseFallback: comparisonNeedsDenoise(lane), isCurrent,
      });
    }
    if (!isCurrent()) return;
    renderCompareStatus();
    // A held comparison gesture asked for this lane before it was ready.
    // Complete the peek now, while the user is still holding.
    if (state.comparePendingPeek && state.compareHeld && !state.comparePeekActive) {
      state.comparePendingPeek = false;
      if (cacheReady(lane)) await peekOtherLane();
    }
  } catch (error) {
    if (isCurrent()) {
      state.comparePendingPeek = false;
      console.debug("Inactive lane preparation skipped.", error);
    }
  } finally {
    if (state.inactiveSourceController === controller) {
      state.inactiveSourceController = null;
      if (!isCurrent()) state.comparePendingPeek = false;
    }
  }
}

