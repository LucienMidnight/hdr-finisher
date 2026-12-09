function clearZoomScopeRefresh() {
  if (!state.zoomScopeTimer) return;
  window.clearTimeout(state.zoomScopeTimer);
  state.zoomScopeTimer = 0;
  restoreScopeFreshnessIfIdle();
}

function yieldGradeMeasurementsForEdit() {
  const interruptedScope = [state.scopeRequestInFlight, state.gpuScopeRequestInFlight,
    state.pendingScopeRequest, state.pendingGpuScopeRequest]
    .some(request => request && !request.controller?.signal.aborted);
  cancelCpuScopeRequests();
  cancelGpuScopeRequests();
  cancelExactScopePeakMeasurements();
  cancelHighlightAnchorMeasurements();
  return interruptedScope;
}

function suspendGradeInstruments() {
  cancelGeometryUnderlayer();
  state.gradeWorkGeneration = (state.gradeWorkGeneration || 0) + 1;
  state.previewScheduler?.cancel();
  state.cpuPreviewInflight?.clear();
  window.clearTimeout(state.refreshTimer);
  window.clearTimeout(state.settleTimer);
  clearZoomScopeRefresh();
  state.zoomRefinementInFlight = null;
  for (const [lane, controller] of Object.entries(state.previewControllers || {})) {
    controller?.abort();
    state.previewControllers[lane] = null;
  }
  state.scopeGeneration += 1;
  cancelCpuScopeRequests();
  cancelGpuScopeRequests();
  cancelHighlightAnchorMeasurements();
  state.scopeAwaitingPresentation = null;
  state.overlayAbortController?.abort();
}

const LIVE_SCOPE_MAX_AGE_MS = 150;
const scopeFrameTimes = new WeakMap();
const LIVE_TILED_SCOPE_EDGE = 384;
const liveTiledScopePacing = new WeakMap();

function liveScopeVisible() {
  return !document.hidden && !state.dockCollapsed && !els.scopeView?.classList.contains("hidden");
}

function liveTiledScopeSlot(renderer) {
  return !state.previewScheduler?.frameInFlight && !state.gpuDraftInFlight
    && !state.zoomRefinementInFlight && !renderer.activeRenderCount && !renderer.activeScopeCount
    && !renderer.scopeProxyFlight && !renderer.geometryUnderlayerRender && !renderer.denoiseRetirement
    && !renderer.deliveryWaitingCount;
}

function gradeLiveScopeInterval(base) {
  if (state.activeWorkflow !== "grade" || !liveScopeVisible()) return base;
  // Aim for 10 visible updates/s despite frame-boundary quantization.
  // Don't increase the shared overlay cadence while it is in use.
  const target = state.adjustments?.shared?.overlay_mode === "off" ? 65 : base;
  const costInterval = state.acceptedPresentation?.execution === "tiled"
    ? liveTiledScopePacing.get(state.gpuPreview)?.interval ?? 0 : 0;
  return Math.max(target, costInterval);
}

function recordLiveTiledScopeCost(renderer, cost) {
  const previous = liveTiledScopePacing.get(renderer);
  const recent = previous?.cost == null ? cost : previous.cost * 0.75 + cost * 0.25;
  // Readback sometimes queues behind the next picture. Back off according
  // to the measured round trip without multiplying every single queue spike.
  liveTiledScopePacing.set(renderer, { cost: recent, interval: Math.max(recent * 2, cost) });
}

function scopeLongEdge(tier) {
  // Interactive scopes favor visible motion; the settled pass restores the
  // denser authoring result immediately after the drag ends.
  const profile = scopeQualityProfile();
  if (tier === "interactive") return Math.min(profile.interactiveEdge, interactiveProxyLongEdge());
  if (tier === "refinement") return Math.min(profile.refinementEdge, refinementProxyLongEdge());
  return Math.min(profile.settledEdge, settledProxyLongEdge());
}

function scopeDisplayPeakNits() {
  return scopeUi.displayPeakNits(state.desktopEnvironment?.currentDisplay, state.displayTelemetry?.displays);
}

function refreshScopes(longEdge = 960, { tier = "settled", generation = null, lane = state.currentView, retryAuxiliary = true } = {}) {
  if (["import", "export"].includes(state.activeWorkflow) || document.hidden || !state.session || geometryDraftActive()) return Promise.resolve(false);
  if (state.rawRedevelopGeneration != null && state.rawRedevelopGeneration === state.importGeneration) {
    return Promise.resolve(false);
  }
  if (state.suspendedHighlightAnchor) resumeHighlightAnchorMeasurement(lane);
  // Scopes describe the lane on screen. A request left over from the lane just
  // switched away from could only be a whole-picture CPU grade, and its answer
  // is discarded on arrival.
  if (lane !== state.currentView) return Promise.resolve(false);
  if (state.zoomScopeTimer) {
    if (tier === "settled") state.scopeAwaitingPresentation = scopePresentationIdentity(lane);
    return Promise.resolve(false);
  }
  // Live scopes use the optimistic edit or the presented pixels. Neither
  // waits for the save, and neither falls back to a parallel CPU grade.
  const live = tier === "interactive" && generation !== null;
  const useGpu = gpuScopeEligible(lane, live && Boolean(state.previewScheduler?.interacting));
  if (live && (!useGpu || !liveScopeVisible())) return Promise.resolve(false);
  const liveProxy = live && state.acceptedPresentation?.execution === "tiled";
  const interactionSignal = live ? state.previewScheduler?.interactionScope?.signal : null;
  if (liveProxy && (!interactionSignal || interactionSignal.aborted
    || !state.gpuPreview.renderLiveScopeProxy || state.denoiseNoiseView
    || !liveTiledScopeSlot(state.gpuPreview))) return Promise.resolve(false);
  if ((state.globalEditDirty || state.globalEditSyncPending) && !(tier === "interactive" && useGpu)) {
    // A deferred or rejected sync can leave edits dirty. Retrying it in a
    // resolved-Promise loop starves input and grows the heap until V8 OOMs.
    const workGeneration = state.gradeWorkGeneration;
    return syncGlobalEditState().then((applied) => workGeneration === state.gradeWorkGeneration && applied && !state.globalEditDirty
      ? refreshScopes(longEdge, { tier, generation, lane, retryAuxiliary })
      : false);
  }
  // Scheduler generations and direct refreshes originate in different
  // counters. Normalize both into one strictly increasing presentation serial
  // so an older response can never become current again.
  const requestGeneration = Math.max(state.scopeGeneration + 1, generation ?? 0);
  state.scopeGeneration = requestGeneration;
  cancelGpuScopeRequests();
  const mode = state.scopeMode;
  const resolution = mode === "waveform"
    ? waveformRequestResolution(tier)
    : mode === "vectorscope" ? vectorscopeRequestResolution(tier)
      : { bins: 256, columns: 256 };
  // During a Grade drag, keep the full tonal axis but sample a smaller
  // grid. Every live waveform column has a sample. Settled settings and
  // user-selected scope regions are independent of the viewer zoom.
  const compact = live && state.activeWorkflow === "grade" && state.previewScheduler?.interacting;
  const liveSample = !compact ? null : state.scopeQuality === "performance" ? [128, 72]
    : state.scopeQuality === "reference" ? [256, 128] : [192, 96];
  if (liveSample && mode === "waveform") resolution.columns = Math.min(resolution.columns, liveSample[0]);
  const effectiveLongEdge = window.HDRWholeImagePreviewPipe.edgeFor("scopes",
    mode === "waveform" ? waveformScopeLongEdge(tier, longEdge) : longEdge);
  const includeLocals = !localsBypassed();
  const scopeRegion = activeScopeRegion();

  const request = {
    sessionId: state.session.session_id,
    presentation: scopePresentationIdentity(lane),
    importGeneration: state.importGeneration,
    rawRedevelopGeneration: state.rawRedevelopGeneration,
    lane,
    mode,
    quality: state.scopeQuality,
    channelMode: state.scopeChannelMode,
    tier,
    generation: requestGeneration,
    longEdge: effectiveLongEdge,
    retryAuxiliary,
    live,
    liveProxy,
    interactionSignal,
    zoomMode: state.zoomMode,
    zoomPercent: state.zoomPercent,
    resolution,
    liveSample,
    maxNits: state.scopeMaxNits,
    edit_revision: state.editRevision,
    include_locals: includeLocals,
    localAdjustments: state.localPreviewDirty && includeLocals
      ? JSON.parse(JSON.stringify(localAdjustments()))
      : null,
    scopeRegion,
    microGrain: microGrainPreviewRequest(lane),
    resolve: null,
    controller: null,
  };

  // Before the first picture, a GPU-eligible lane is about to draw on the
  // canvas: defer its CPU scope instead of building one for a frame that
  // the GPU will replace (November 16).
  const currentPicture = useGpu || scopePresentationMatches(state.acceptedPresentation, lane);
  if (!useGpu && ((gpuPreviewEligible(lane) && (!currentPicture || state.gpuDraftInFlight))
    || (!currentPicture && (state.acceptedPresentation?.execution === "cpu-viewport" || cpuMicroPreviewSelected(lane))))
    && !state.comparePeekActive
    && state.activeWorkflow !== "proof") {
    // The grading render owns source identity. Keep the last scope until the
    // matching picture arrives; a scheduler gesture already owns its settle.
    cancelCpuScopeRequests();
    state.scopeAwaitingPresentation = request.presentation;
    markScopeUpdating();
    return Promise.resolve(false);
  }

  const pending = state.scopeAwaitingPresentation;
  if (tier === "settled" && pending?.sessionId === request.sessionId && pending.lane === lane) {
    state.scopeAwaitingPresentation = null;
  }
  if (useGpu) return enqueueGpuScopeRequest(request);
  return new Promise((resolve) => {
    enqueueScopeRequest({ ...request, resolve });
  });
}

function scopePresentationIdentity(lane) {
  const settings = state.denoise;
  return {
    sessionId: state.session?.session_id,
    lane,
    generation: state.previewGeneration[lane],
    geometrySignature: geometrySignature(),
    gradeSourceIdentity: gradeSourceIdentity(lane),
    denoiseEnabled: Boolean(settings?.enabled),
    denoiseMethod: settings?.enabled ? settings.controls?.method : undefined,
    denoiseOriginal: Boolean(settings?.enabled && state.denoiseRuntime?.[lane]?.showOriginal),
    grainPreparation: settings?.enabled && !state.denoiseRuntime?.[lane]?.showOriginal
      ? state.gpuPreview?.highlightSourceToken?.(null) ?? null : null,
    microKey: settings?.enabled ? microGrainPreviewKey(lane) : null,
    repairSourceGeneration: state.repairSourceGeneration || 0,
    rawSettingsKey: JSON.stringify(state.editDocument?.source?.raw_import_settings ?? null),
  };
}

function scopePresentationMatches(presentation, lane, live = false) {
  const current = scopePresentationIdentity(lane);
  return Boolean(current.sessionId && lane === state.currentView && presentation
    && Object.keys(current).every((key) => (live && key === "generation") || presentation[key] === current[key]));
}

function wholeScopePresentation(presentation) {
  return Boolean(presentation && presentation.execution !== "cpu-viewport"
    && !presentation.approximate && !presentation.coarse);
}

function scopeWaitingForWholePicture(lane) {
  const accepted = state.acceptedPresentation;
  return scopePresentationMatches(state.scopeUnavailable, lane) && wholeScopePresentation(accepted)
    && accepted !== state.scopeUnavailable.accepted;
}

function refreshScopesAfterPresentation(lane) {
  const accepted = state.acceptedPresentation;
  if (accepted && !scopeFrameTimes.has(accepted)) scopeFrameTimes.set(accepted, performance.now());
  if (state.zoomScopeTimer || lane !== state.currentView) return;
  if (state.previewScheduler?.interacting) {
    // The first picture in a new gesture retires any CPU scope that started
    // while Grade was idle. Its response must not hold up the live queue.
    cancelCpuScopeRequests();
    return;
  }
  if (!scopePresentationMatches(accepted, lane)) return;
  const cpu = state.scopeRequestInFlight;
  // A recovered GPU picture replaces the CPU grade already in progress.
  // Compare the accepted frame to the one the fallback started against so
  // an actual GPU refusal does not loop back to the same GPU source.
  const recoveredGpu = cpu && cpu.acceptedAtStart !== accepted && gpuScopeEligible(lane);
  // A display move can replace the accepted preview more than once while
  // the desktop surface and browser media queries settle. Keep requesting
  // the new threshold on acceptance until a matching scope is shown.
  const staleDisplayThreshold = lane === "hdr" && state.lastScope?.preview_kind === "hdr"
    && state.lastScope.stats.at(-1)?.label !== `% > ${scopeDisplayPeakNits()} nit`;
  if (!recoveredGpu && !staleDisplayThreshold && !scopePresentationMatches(state.scopeAwaitingPresentation, lane)
    && !scopeWaitingForWholePicture(lane)) return;
  void refreshScopes(scopeLongEdge("settled"), { tier: "settled", lane });
}

function gpuScopeEligible(lane, live = false) {
  return Boolean(
    state.gpuPreview?.available
    && scopePresentationMatches(state.acceptedPresentation, lane, live)
    && state.acceptedPresentation?.transport === "WebGPU"
    && Number.isInteger(state.acceptedPresentation?.sourceSerial)
    && els.previewCanvas.style.display !== "none"
    && !state.comparePeekActive
    && state.activeWorkflow !== "proof"
  );
}

function auxiliaryGpuCancelled(error) {
  return error?.name === "AbortError" || error?.superseded || error?.cancelled;
}

function auxiliaryGpuRefusalCancelled(renderer, previousRefusal) {
  const refusal = renderer.lastRenderRefusal;
  return refusal !== previousRefusal
    && /superseded|cancelled|newer-render-started|application-not-current/.test(refusal?.reason ?? "");
}

async function runGpuScopeRequest(request) {
  const { lane, mode, tier, generation, resolution, maxNits, scopeRegion } = request;
  const renderer = state.gpuPreview;
  const liveProxy = Boolean(request.liveProxy);
  const signal = request.interactionSignal
    ? AbortSignal.any([request.controller.signal, request.interactionSignal])
    : request.controller?.signal;
  const widthLimit = request.liveSample?.[0] ?? (tier === "interactive"
    ? state.scopeQuality === "performance" ? 192 : state.scopeQuality === "reference" ? 384 : 320
    : state.scopeQuality === "performance" ? 384 : state.scopeQuality === "reference" ? 768 : 640);
  const sampleWidth = Math.max(64, Math.min(widthLimit, resolution.columns));
  const sampleHeight = request.liveSample?.[1] ?? (tier === "interactive"
    ? state.scopeQuality === "performance" ? 128 : state.scopeQuality === "reference" ? 256 : 192
    : state.scopeQuality === "performance" ? 256 : state.scopeQuality === "reference" ? 512 : 384);
  // The scheduler finds a gap on the GPU. A queued request may only get
  // here after another frame started, so leave that picture alone.
  if (tier === "interactive" && state.previewScheduler?.frameInFlight) {
    state.previewScheduler.recordStaleResult();
    return false;
  }
  const accepted = state.acceptedPresentation;
  const live = request.live && state.previewScheduler?.interacting;
  const frameTime = liveProxy ? performance.now() : scopeFrameTimes.get(accepted) ?? performance.now();
  const allowEditAdvance = () => live && state.previewScheduler?.interacting && !state.previewScheduler.settleInFlight;
  const isCurrent = () => !signal?.aborted && !document.hidden
    && !["import", "export", "proof"].includes(state.activeWorkflow) && !geometryDraftActive()
    && (!liveProxy || allowEditAdvance() && renderer === state.gpuPreview
      && state.zoomMode === request.zoomMode && state.zoomPercent === request.zoomPercent
      && !state.denoiseNoiseView)
    && (allowEditAdvance()
      ? performance.now() - frameTime <= LIVE_SCOPE_MAX_AGE_MS
        && scopePresentationMatches(accepted, lane, true)
      : state.acceptedPresentation === accepted && scopePresentationMatches(accepted, lane)
        && scopePresentationMatches(request.presentation, lane))
    && request.importGeneration === state.importGeneration
    && request.rawRedevelopGeneration === state.rawRedevelopGeneration
    && generation === state.scopeGeneration
    && !state.zoomScopeTimer
    && request.sessionId === state.session?.session_id
    && lane === state.currentView && mode === state.scopeMode
    && !state.comparePeekActive
    && (!live || liveScopeVisible());
  if (!isCurrent()) return false;
  if (liveProxy && (!scopePresentationMatches(request.presentation, lane) || !liveTiledScopeSlot(renderer))) return false;
  markScopeUpdating();
  const reschedule = () => {
    if (!isCurrent() || tier === "interactive" || request.retryAuxiliary === false) return false;
    window.setTimeout(() => {
      if (isCurrent()) {
        void refreshScopes(request.longEdge, { tier, lane, retryAuxiliary: false })
          .catch((error) => console.error("Scope recovery failed", error));
      }
    }, 200);
    return false;
  };
  const fallback = async () => {
    if (!isCurrent() || tier === "interactive" || state.globalEditDirty) return false;
    // Requeue the same bounded whole-picture request on the CPU. Cancellation
    // of the GPU request still cancels the fallback, including its peak work.
    const applied = await new Promise(resolve => enqueueScopeRequest({
      ...request, edit_revision: state.editRevision, signal, resolve, gpuFallback: true,
    }));
    // Micro waits for a matching whole-picture source, not a timer. For
    // other failures allow one quiet retry and then wait for the next input.
    if (!applied && !scopePresentationMatches(state.scopeUnavailable, lane)) reschedule();
    return applied;
  };
  // The settled peak estimate needs neither the scope sample nor its bins.
  // Start it beside the graph's read so the two arrive close together. The
  // estimate is single-flight and cached per recipe; it checks its own
  // currency and yields to any newer foreground picture.
  const settledPeak = tier === "settled" && !scopeRegion && !liveProxy;
  let peakRun = null;
  const startPeak = () => {
    if (!settledPeak || peakRun || cachedExactScopePeak(lane) || !isCurrent()) return;
    peakRun = { done: false, value: null };
    peakRun.promise = measureExactScopePeak({ lane, signal }).then(
      value => Object.assign(peakRun, { done: true, value }),
      error => Object.assign(peakRun, { done: true, error }),
    );
  };
  let scopeCanvas = els.previewCanvas;
  let sourceSerial = accepted?.sourceSerial;
  let analysis;
  let analysisRevision;
  let applicationGeneration = accepted?.generation;
  let proxyMs;
  let liveStarted;
  const readScope = (canvas, current = isCurrent) => {
    if (!current()) return null;
    analysisRevision = state.editRevision;
    return renderer.analyzeScope(canvas, {
      width: sampleWidth,
      height: sampleHeight,
      generation,
      tier,
      snapshot: Boolean(live),
      // A save acknowledgement alone cannot change the accepted GPU pixels.
      isCurrent: current,
    });
  };
  try {
    if (liveProxy) {
      // Unlike a viewport read, this samples the current optimistic edit.
      // Hold one recipe across async preparation, not the mutable slider state.
      liveStarted = performance.now();
      applicationGeneration = request.presentation.generation;
      analysis = await renderer.renderLiveScopeProxy(
        request.sessionId, lane, structuredClone(state.adjustments), sampleCurvePoints,
        LIVE_TILED_SCOPE_EDGE, request.include_locals ? structuredClone(localAdjustments()) : [],
        state.editRevision, projectReferenceWhiteNits(),
        { width: state.session.source.width, height: state.session.source.height },
        { applicationGeneration, identity: request.presentation.gradeSourceIdentity, isCurrent, signal,
          canRender: () => !state.previewScheduler?.frameInFlight && !state.gpuDraftInFlight },
        (rendered, current) => {
          proxyMs = performance.now() - liveStarted;
          // The private pixels have already been submitted. Sample them
          // even if the next foreground picture has started scheduling.
          sourceSerial = rendered.sourceSerial;
          return readScope(rendered.canvas, current);
        },
      );
    } else if (accepted?.execution === "tiled" || renderer.scopeSources?.has(scopeCanvas) === false) {
      // A tiled canvas retains only the viewport, and an idle Fit refresh
      // leaves no scope source on the canvas it adopted. Grade a bounded GPU proxy
      // for the whole-picture scope after foreground work has settled.
      if (tier === "interactive") return false;
      const renderProxy = async (revision) => {
        if (!isCurrent()) return null;
        cancelGeometryUnderlayer({ runningOnly: true });
        while (isCurrent() && (state.gpuDraftInFlight || state.gpuPreview.activeRenderCount > 0)) {
          await new Promise((resolve) => window.setTimeout(resolve, 16));
        }
        if (!isCurrent() || revision !== state.editRevision) return null;
        startPeak();
        return state.gpuPreview.renderScopeProxy(
          request.sessionId, lane, state.adjustments, sampleCurvePoints,
          request.longEdge, request.include_locals ? localAdjustments() : [],
          revision, projectReferenceWhiteNits(),
          { width: state.session.source.width, height: state.session.source.height },
          { applicationGeneration: accepted.generation, identity: request.presentation.gradeSourceIdentity,
            isCurrent, signal, cancelCoarseFetches: true },
        );
      };
      const previousRefusal = state.gpuPreview.lastRenderRefusal;
      let revision = state.editRevision;
      let rendered;
      try {
        rendered = await renderProxy(revision);
      } catch (error) {
        if (error?.status !== 409) throw error;
        // A save can reach the backend before its revision reaches the browser.
        await state.editCommandQueue;
        if (!isCurrent() || revision === state.editRevision) return false;
        revision = state.editRevision;
        rendered = await renderProxy(revision);
      }
      if (!isCurrent() || revision !== state.editRevision) return false;
      if (!rendered) {
        if (auxiliaryGpuRefusalCancelled(state.gpuPreview, previousRefusal)) return reschedule();
        return fallback();
      }
      scopeCanvas = rendered.canvas;
      sourceSerial = rendered.sourceSerial;
    }
    if (!liveProxy) {
      const reading = readScope(scopeCanvas);
      startPeak();
      analysis = await reading;
    }
  } catch (error) {
    if (analysisRevision !== undefined && analysisRevision !== state.editRevision) return false;
    if (auxiliaryGpuCancelled(error)) return reschedule();
    if (error?.status === 409) return false;
    return fallback();
  }
  if (!analysis) return analysisRevision === state.editRevision ? fallback() : reschedule();
  if (analysis.sessionId !== request.sessionId
    || analysis.sourceSerial !== sourceSerial
    || analysis.applicationGeneration !== applicationGeneration
    || analysis.geometrySignature !== accepted?.geometrySignature
    || generation !== state.scopeGeneration
    || lane !== state.currentView
    || mode !== state.scopeMode
    || request.sessionId !== state.session?.session_id
    || !isCurrent()) {
    state.previewScheduler?.recordStaleResult();
    return false;
  }
  const presentation = liveProxy ? request.presentation : accepted;
  const metric = liveProxy ? { ...analysis.metric, proxyMs, applicationGeneration } : analysis.metric;
  const build = (exactPeak) => buildGpuScopePayload(analysis, {
    lane,
    mode,
    tier,
    generation,
    bins: resolution.bins,
    columns: resolution.columns,
    maxNits,
    scopeRegion,
    exactPeak,
  });
  // The peak is the one scope number a delivery decision is made on, so on a
  // settled read it uses bounded peak evidence rather than just the proxy
  // the rest of the scope is drawn from. Only settled: during a drag the
  // proxy peak is the right trade, and it is labelled as such.
  let exactPeak = null;
  let graph = null;
  if (tier === "settled" && !scopeRegion) {
    exactPeak = cachedExactScopePeak(lane);
    // An estimate that already landed for this recipe is in the cache.
    if (!exactPeak) {
      // The native peak patches take far longer than the settled graph.
      // Show the finished graph now, with its peak still labelled as the
      // preview's, and replace only that number when the estimate lands.
      // Delivery evidence is recorded once, from the final number.
      graph = { ...build(null), peak_pending: true };
      presentScopePayload(graph, { generation, tier, lane, mode, source: "gpu", presentation, metric, peakPending: true });
      const peakRevision = state.editRevision;
      exactPeak = peakRun ? await peakRun.promise.then(run => {
        if (run.error) throw run.error;
        return run.value;
      }) : await measureExactScopePeak({ lane, signal });
      // The measurement is a render of its own and takes time. Anything that
      // moved underneath it invalidates this payload exactly as it would have
      // above, so the same question is asked again rather than presenting a
      // number against a generation that is no longer on screen.
      if (generation !== state.scopeGeneration
        || lane !== state.currentView
        || !isCurrent()) {
        state.previewScheduler?.recordStaleResult();
        return false;
      }
      if (peakRevision !== state.editRevision) exactPeak = null;
    }
  }
  // Only the peak differs between a payload built with and without the
  // estimate once applyEditingScopePeak below has run, so reuse the bins.
  const payload = graph ? { ...graph, peak_pending: false, stats: graph.stats?.map(stat => ({ ...stat })) } : build(exactPeak);
  if (live && !isCurrent()) return false;
  if (liveProxy) {
    payload.live_whole_picture = true;
    payload.live_denoise_omitted = request.presentation.denoiseEnabled && !request.presentation.denoiseOriginal;
  }
  applyEditingScopePeak(payload, exactPeak, lane);
  recordDisplayedScopePeak(payload, request);
  presentScopePayload(payload, { generation, tier, lane, mode, source: "gpu", presentation, metric });
  return true;
}

function cancelCpuScopeRequests() {
  state.scopeRequestInFlight?.controller?.abort();
  state.pendingScopeRequest?.resolve(false);
  state.pendingScopeRequest = null;
}

function cancelGpuScopeRequests() {
  state.gpuScopeRequestInFlight?.controller?.abort();
  state.pendingGpuScopeRequest?.resolve(false);
  state.pendingGpuScopeRequest = null;
}

function rescheduleGpuScopeAfterPan(lane) {
  const sessionId = state.session?.session_id;
  if (![state.gpuScopeRequestInFlight, state.pendingGpuScopeRequest].some((request) => (
    request?.lane === lane && request.sessionId === sessionId && !request.controller?.signal.aborted
  ))) return;
  cancelGpuScopeRequests();
  state.scopeAwaitingPresentation = scopePresentationIdentity(lane);
  clearZoomScopeRefresh();
  scheduleZoomScopeRefresh({ sessionId, lane, generation: state.previewGeneration[lane],
    signature: geometrySignature(), target: requiredProcessingLongEdge() });
}

function enqueueGpuScopeRequest(request) {
  // A newer GPU scope supersedes CPU work just as a newer CPU request does.
  // In particular, a startup scope must not keep building the old Film grain
  // field after the GPU picture and its replacement scope are already ready.
  const cpu = state.scopeRequestInFlight;
  if (cpu && cpu.generation < request.generation) cpu.controller?.abort();
  if (state.pendingScopeRequest?.generation < request.generation) {
    state.pendingScopeRequest.resolve(false);
    state.pendingScopeRequest = null;
  }
  return new Promise((resolve) => {
    const queued = { ...request, resolve };
    if (state.gpuScopeRequestInFlight) {
      state.pendingGpuScopeRequest?.resolve(false);
      state.pendingGpuScopeRequest = queued;
      markScopeUpdating();
      return;
    }
    void runQueuedGpuScopeRequest(queued);
  });
}

async function runQueuedGpuScopeRequest(request) {
  request.controller = new AbortController();
  state.gpuScopeRequestInFlight = request;
  const liveRenderer = request.liveProxy ? state.gpuPreview : null;
  const started = liveRenderer ? performance.now() : 0;
  let applied = false;
  try {
    applied = await runGpuScopeRequest(request);
  } catch (error) {
    if (!request.controller.signal.aborted) console.error("GPU scope refresh failed", error);
  } finally {
    if (liveRenderer && liveRenderer === state.gpuPreview
      && !request.controller.signal.aborted && !request.interactionSignal?.aborted) {
      recordLiveTiledScopeCost(liveRenderer, performance.now() - started);
    }
    request.resolve(applied);
    if (state.gpuScopeRequestInFlight !== request) return;
    state.gpuScopeRequestInFlight = null;
    const next = state.pendingGpuScopeRequest;
    state.pendingGpuScopeRequest = null;
    if (next) void runQueuedGpuScopeRequest(next);
    else if (!applied) restoreScopeFreshnessIfIdle();
    globalThis.wakeNavigationThumbnail?.();
  }
}

function enqueueScopeRequest(request) {
  const active = state.scopeRequestInFlight;
  if (!active) {
    void runScopeRequest(request);
    return;
  }

  state.pendingScopeRequest?.resolve(false);
  state.pendingScopeRequest = request;
  markScopeUpdating();

  // The last valid scope remains visible while the newest generation replaces
  // obsolete work. Slow scope computation must never queue in front of input.
  active.controller?.abort();
}

function markScopeUpdating() {
  els.scopeFreshness.textContent = "Updating";
  els.scopeFreshness.classList.add("updating");
}

function scopeFreshnessLabel(tier) {
  return scopeUi.freshnessLabel(tier);
}

function restoreScopeFreshnessIfIdle() {
  if (state.scopeRequestInFlight || state.pendingScopeRequest
    || state.gpuScopeRequestInFlight || state.pendingGpuScopeRequest) return;
  if (els.scopeFreshness.textContent !== "Updating") return;
  els.scopeFreshness.classList.remove("updating");
  if (state.scopeUnavailable && scopePresentationMatches(state.scopeUnavailable, state.currentView)) {
    els.scopeFreshness.textContent = "Unavailable";
  } else {
    const current = !state.scopeResultPresentation || scopePresentationMatches(state.scopeResultPresentation, state.currentView);
    els.scopeFreshness.textContent = !state.lastScope || !current ? "Waiting"
      : state.lastScope.peak_pending ? scopeFreshnessLabel("interactive") : scopeFreshnessLabel(state.lastScope.tier);
  }
}

async function runScopeRequest(request) {
  let signal = request.signal;
  const isCurrentPresentation = () => !signal?.aborted && !state.zoomScopeTimer && !geometryDraftActive()
    && !["import", "export"].includes(state.activeWorkflow) && !document.hidden
    && scopePresentationMatches(request.presentation, request.lane)
    && request.importGeneration === state.importGeneration
    && request.rawRedevelopGeneration === state.rawRedevelopGeneration
    && request.generation === state.scopeGeneration && request.mode === state.scopeMode;
  const isCurrent = () => isCurrentPresentation() && request.edit_revision === state.editRevision;
  if (!isCurrent()) {
    request.resolve(false);
    restoreScopeFreshnessIfIdle();
    return;
  }
  const controller = new AbortController();
  signal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  request.controller = controller;
  request.acceptedAtStart = state.acceptedPresentation;
  state.scopeRequestInFlight = request;
  markScopeUpdating();
  let applied = false;

  try {
    const { sessionId, lane, mode, tier, generation, longEdge, resolution, maxNits, edit_revision, include_locals, localAdjustments: requestLocals, channelMode, scopeRegion } = request;
    globalThis.HDRDiagnostics?.event?.("scope", "cpu_scope_started", {
      lane, mode, tier, long_edge_px: longEdge,
      reason: request.gpuFallback ? "gpu_scope_refused" : "no_eligible_gpu_picture",
      transport: request.acceptedAtStart?.transport ?? null,
      execution: request.acceptedAtStart?.execution ?? null,
    });
    const requestedChannels = channelMode === "luma" ? "luma" : "rgb";
    const resolutionQuery = `&bins=${resolution.bins}&columns=${resolution.columns}&channels=${requestedChannels}`
      + (lane === "hdr" ? `&display_peak_nits=${scopeDisplayPeakNits()}` : "");
    const requestScope = (revision) => fetch(`/api/session/${sessionId}/scopes?kind=${lane}&mode=${mode}&long_edge=${longEdge}&max_nits=${maxNits}${resolutionQuery}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        edit_revision: revision,
        include_locals,
        local_adjustments: requestLocals,
        long_edge: longEdge,
        generation,
        tier,
        scope_region: scopeRegion,
        ...request.microGrain,
      }),
      signal,
    });
    let response = await requestScope(edit_revision);
    if (response.status === 409) {
      const conflict = await safeJson(response);
      // Latest-state cancellation intentionally uses 409, but it is not an
      // edit conflict. Reloading the committed document here can replace the
      // optimistic slider value in the middle of a gesture and visibly flash
      // both the preview and the next scope back to an older state.
      if (conflict?.detail === "Stale scope request dropped.") return false;
      if (showUnavailableMicroScope(conflict, request, isCurrent)) return false;
      await (state.editCommandQueue || Promise.resolve());
      if (!isCurrentPresentation()) return false;
      if (state.editRevision === edit_revision) {
        await refreshEditState({ preserveLocalDraft: state.localPreviewDirty });
      }
      request.edit_revision = state.editRevision;
      if (!isCurrent()) return false;
      response = await requestScope(request.edit_revision);
    }
    if (!response.ok) {
      if (!isCurrent()) return false;
      if (response.status === 409 && showUnavailableMicroScope(await safeJson(response), request, isCurrent)) return false;
      if (!isCurrent()) return false;
      els.scopeNote.textContent = `The ${mode} could not be refreshed. It will retry with the next edit.`;
      return false;
    }
    const payload = await response.json();
    if (!isCurrent()) return false;
    if (payload.generation !== null && payload.generation !== generation) return false;
    if (payload.micro_source_long_edge != null) {
      applyEditingScopePeak(payload, null, lane);
    } else if (tier === "settled" && !request.scopeRegion) {
      const measured = await measureExactScopePeak({lane, signal});
      if (!isCurrent()) return false;
      applyEditingScopePeak(payload, measured, lane);
    }
    applyAcceptedCpuScopePeak(payload, request);
    recordDisplayedScopePeak(payload, request);
    presentScopePayload(payload, { generation, tier, lane, mode, source: "cpu",
      metric: { applicationGeneration: request.presentation.generation } });
    applied = true;
    return true;
  } catch (error) {
    if (!signal.aborted && error.name !== "AbortError") console.error(error);
    return false;
  } finally {
    request.resolve(applied);
    // A source reset can detach this request before its fetch unwinds.
    // Only the current owner can advance the single-flight queue.
    if (state.scopeRequestInFlight === request) {
      state.scopeRequestInFlight = null;
      const next = state.pendingScopeRequest;
      state.pendingScopeRequest = null;
      if (next) {
        void runScopeRequest(next);
      } else if (!applied) {
        restoreScopeFreshnessIfIdle();
        if (isCurrent() && scopeWaitingForWholePicture(request.lane)) refreshScopesAfterPresentation(request.lane);
      }
      globalThis.wakeNavigationThumbnail?.();
    }
  }
}

function showUnavailableMicroScope(error, request, isCurrent) {
  if (error?.detail?.code !== "micro_scope_source_unavailable") return false;
  if (!isCurrent()) return true;
  state.scopeUnavailable = { ...request.presentation, accepted: request.acceptedAtStart };
  state.lastScope = null;
  els.scopeFreshness.textContent = "Unavailable";
  els.scopeFreshness.classList.remove("updating");
  drawHistogram(null);
  updateExportAvailability();
  return true;
}

function applyAcceptedCpuScopePeak(payload, request) {
  const accepted = state.acceptedPresentation;
  if (payload?.peak_exact === false || request.scopeRegion || payload?.preview_kind !== "hdr"
    || accepted?.transport === "WebGPU" || accepted?.lane !== request.lane
    || accepted?.generation !== state.previewGeneration[request.lane]
    || accepted?.geometrySignature !== geometrySignature() || !accepted?.exact
    || !Number.isFinite(accepted?.scopePeak)) return;
  const peak = accepted.scopePeak;
  payload.peak_value = peak;
  payload.peak_exact = false;
  payload.peak_measured_long_edge = accepted.processedLongEdge;
  if (Array.isArray(payload.stats) && payload.stats.length) {
    payload.stats[0] = {
      label: "Peak (preview)",
      value: peak >= 1000 ? `${peak.toFixed(0)} nit` : peak >= 99.995 ? `${peak.toFixed(1)} nit` : `${peak.toFixed(2)} nit`,
    };
  }
}

function applyEditingScopePeak(payload, measured, lane) {
  if (!Number.isFinite(measured?.peak)) {
    // A refused bounded measurement leaves only the proxy's scope value.
    // It must not inherit the label reserved for the measured estimate.
    payload.peak_exact = false;
    if (payload.stats?.length) payload.stats[0] = {...payload.stats[0], label: "Peak (preview)"};
    return;
  }
  const peak = lane === "hdr" ? measured.peak / .18 * projectReferenceWhiteNits() : measured.peak;
  payload.peak_value = peak;
  payload.peak_exact = false;
  payload.peak_measured_long_edge = measured.longEdge;
  if (payload.stats?.length) payload.stats[0] = {
    label: "Peak (estimate)",
    value: lane === "hdr" ? `${peak >= 1000 ? peak.toFixed(0) : peak.toFixed(1)} nit` : `${(peak*100).toFixed(1)}%`,
  };
}

function recordDisplayedScopePeak(payload, { tier, lane, scopeRegion }) {
  // Compare delivery with the full-image number the owner actually saw,
  // including a preview-only fallback after bounded measurement was refused.
  // A live drag or a selected scope region is not delivery evidence.
  if (tier !== "settled" || scopeRegion || !Number.isFinite(payload?.peak_value)) return;
  const peak = lane === "hdr" ? payload.peak_value * .18 / projectReferenceWhiteNits() : payload.peak_value;
  recordEditingMeasurement(lane, { peak });
}

function editingMeasurementRecipe() {
  return JSON.stringify([state.session?.session_id, state.editRevision, state.adjustments, localAdjustments(),
    state.denoise, state.editDocument?.sdr_match, localsBypassed()]);
}

function recordEditingMeasurement(lane, values) {
  state.editingMeasurementEvidence ||= {};
  const recipe = editingMeasurementRecipe();
  const previous = state.editingMeasurementEvidence[lane];
  state.editingMeasurementEvidence[lane] = {recipe, values:{...(previous?.recipe === recipe ? previous.values : {}), ...values}};
}

function editingMeasurementsForDelivery() {
  const recipe = editingMeasurementRecipe();
  return Object.fromEntries(Object.entries(state.editingMeasurementEvidence || {})
    .filter(([,evidence]) => evidence.recipe === recipe && !localsBypassed())
    .map(([lane,evidence]) => [lane,evidence.values]));
}

function waveformRequestResolution(tier) {
  const width = Math.max(1, els.histogram.clientWidth);
  if (state.scopeQuality === "performance") {
    return {
      columns: Math.round(clamp(width / 2, 320, 384)),
      bins: tier === "interactive" ? 64 : tier === "refinement" ? 160 : 128,
    };
  }
  if (state.scopeQuality === "reference") {
    return {
      columns: Math.round(tier === "interactive" ? clamp(width * 0.7, 512, 640) : clamp(width, 768, 1024)),
      bins: tier === "interactive" ? 128 : 384,
    };
  }
  return {
    columns: Math.round(tier === "interactive" ? clamp(width * 0.55, 384, 512) : clamp(width * 0.75, 512, 768)),
    bins: tier === "interactive" ? 96 : 256,
  };
}

function waveformScopeLongEdge(tier, requestedLongEdge) {
  const profile = scopeQualityProfile();
  if (tier === "interactive") return Math.min(requestedLongEdge, profile.interactiveEdge);
  if (tier === "refinement") return Math.min(requestedLongEdge, profile.refinementEdge);
  return Math.min(requestedLongEdge, profile.settledEdge);
}

function vectorscopeRequestResolution(tier) {
  return scopeUi.requestResolution(tier, state.scopeQuality);
}

function scopeQualityProfile() {
  return scopeUi.qualityProfile(SCOPE_QUALITY_PROFILES, state.scopeQuality, DEFAULT_SCOPE_QUALITY);
}

function presentScopePayload(payload, { generation, tier, lane, mode, source, metric = null, presentation, peakPending = false }) {
  state.scopeUnavailable = null;
  state.scopeResultPresentation = presentation ?? scopePresentationIdentity(lane);
  state.lastScope = payload;
  els.scopeFreshness.textContent = scopeFreshnessLabel(tier);
  els.scopeFreshness.classList.remove("updating");
  // The graph is final but its peak is still being measured. "Settled"
  // promises the delivery number too, so it waits for that.
  if (peakPending) markScopeUpdating();
  drawHistogram(payload);
  renderDockSummary();
  if (tier !== "interactive") updateExportAvailability();
  const scopeFingerprint = payload.channels.reduce((total, channel, channelIndex) => {
    const channelWeight = channelIndex + 1;
    const binTotal = (channel.bins || []).reduce(
      (sum, value, index) => sum + value * (index + 1) * channelWeight,
      0,
    );
    const gridTotal = (channel.grid || []).reduce(
      (sum, row, rowIndex) => sum + row.reduce(
        (rowSum, value, columnIndex) => rowSum + value * (rowIndex + columnIndex + 2) * channelWeight,
        0,
      ),
      0,
    );
    return total + binTotal + gridTotal;
  }, 0);
  window.dispatchEvent(new CustomEvent("hdrfinisher:scope-presented", {
    detail: {
      generation,
      tier,
      lane,
      mode,
      source,
      metric,
      peakValue: payload.peak_value,
      peakPending,
      fingerprint: scopeFingerprint,
      presentedAt: performance.now(),
    },
  }));
}

function buildGpuScopePayload(analysis, options) {
  return scopeAnalysis.buildGpuScopePayload(analysis, {
    ...options,
    channelMode: state.scopeChannelMode,
    referenceWhite: projectReferenceWhiteNits(),
    displayPeakNits: scopeDisplayPeakNits(),
  });
}

