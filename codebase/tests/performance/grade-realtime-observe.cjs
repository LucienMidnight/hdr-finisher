// Installed only in the disposable Grade renderer. No new GPU work or OS census.
function installObserver() {
  const renderer = state.gpuPreview;
  const lane = state.currentView;
  const lab = window.__realtimeMatrix = { row: null,
    phase: 'author recipe', memoryObserver: { samples: 0, peakBytes: 0, peakAllocatorBytes: 0,
      firstAt: null, lastAt: null, ...window.__matrixOpenMemory } };
  const allocator = renderer.gpuAllocator;
  const active = new Set();
  const recordSpan = (row, span) => {
    if (row.spans.length < 4096) row.spans.push(span);
    else row.droppedSpans++;
  };
  const begin = (kind, generation, appAction) => {
    const row = lab.row;
    if (!row) return;
    const span = { kind, start: performance.now(), generation, appAction: appAction?.id ?? null };
    active.add(span);
    return () => {
      if (!active.delete(span)) return;
      span.end = performance.now();
      if (lab.row === row && (lab.profile || span.kind !== 'tiled generation')
        && span.end - span.start >= 0.25) recordSpan(row, span);
    };
  };
  window.HDRGradeMatrixSpan = begin;
  const wrap = (owner, method, kind, identity = () => ({})) => {
    const original = owner[method];
    if (typeof original !== 'function') throw Error('Missing diagnostic hook: ' + method);
    owner[method] = function (...args) {
      if (!lab.row) return original.apply(this, args);
      const { generation, action } = identity(args);
      const end = begin(kind, generation ?? state.previewGeneration[lane], action);
      let result;
      try { result = original.apply(this, args); } catch (error) { end(); throw error; }
      if (result instanceof Promise) {
        // Observe the original promise, retaining cancellation and rejection semantics.
        void result.then(end, end);
      } else end();
      return result;
    };
  };
  wrap(renderer, 'admitGradeMemory', 'memory admission', args => ({ action: args[3] }));
  wrap(renderer, 'ensureIntermediate', 'direct scratch lookup/allocation');
  wrap(renderer, 'encodeTiledGeneration', 'tiled generation', args => ({
    generation: args[6]?.applicationGeneration, action: args[6]?.action
  }));
  wrap(renderer, 'measureDenoiseGrain', 'Clean Grain calibration (includes readback)', args => ({ action: args[9]?.action }));
  wrap(renderer, 'ensureDenoiseGrainReduced', 'Clean Grain Fit solve/cache', args => ({ action: args[5] }));
  wrap(renderer, 'waitForSubmittedWork', 'GPU queue wait', () => {
    const renders = [...active].filter(s => s.kind === 'tiled generation');
    const render = renders.length === 1 ? renders[0] : null;
    return { generation: render?.generation ?? state.acceptedPresentation?.generation, action: render ? { id: render.appAction } : null };
  });
  const scopes = { runGpuScopeRequest };
  wrap(scopes, 'runGpuScopeRequest', 'GPU scope request/readback', ([request]) => ({
    generation: request.presentation?.generation
  }));
  runGpuScopeRequest = scopes.runGpuScopeRequest;
  const schedule = state.previewScheduler.schedule;
  state.previewScheduler.schedule = function (...args) {
    const task = schedule.apply(this, args);
    if (lab.row?.scopeStudy) lab.row.scopeInputs.set(task.applicationGeneration, task.inputAt);
    return task;
  };
  const latestScopeStage = {};
  for (const [name, original, install] of [
    ['binMs', buildGpuScopePayload, fn => { buildGpuScopePayload = fn; }],
    ['canvasMs', drawHistogram, fn => { drawHistogram = fn; }],
  ]) install(function (...args) {
    if (!lab.row?.scopeStudy) return original.apply(this, args);
    const started = performance.now();
    const result = original.apply(this, args);
    latestScopeStage[name] = performance.now() - started;
    return result;
  });
  const onScope = state.previewScheduler.callbacks.onScope;
  state.previewScheduler.callbacks.onScope = task => {
    const row = lab.row;
    if (row?.scopeStudy) row.scopeAttempts[task.tier] = (row.scopeAttempts[task.tier] || 0) + 1;
    return onScope(task);
  };
  window.addEventListener('hdrfinisher:scope-presented', ({ detail }) => {
    const row = lab.row;
    if (!row) return;
    if (detail.tier === 'interactive') row.liveScopeTimes.push(detail.presentedAt);
    if (!row.scopeStudy) return;
    const generation = state.scopeResultPresentation?.generation;
    const scope = { ...detail, generation, inputAt: row.scopeInputs.get(generation),
      currentPictureGeneration: state.acceptedPresentation?.generation,
      ...latestScopeStage };
    for (const key of Object.keys(latestScopeStage)) delete latestScopeStage[key];
    row.scopePublishes.push(scope);
    requestAnimationFrame(() => {
      // First compositor opportunity after issuing the 2D canvas commands.
      scope.onFrameAt = performance.now();
    });
  });
  const refuseRender = renderer.refuseRender;
  renderer.refuseRender = function (reason, quiet) {
    const row = lab.row;
    if (row && quiet && this.liveScopeFlight) row.liveScopeRefusals[reason] = (row.liveScopeRefusals[reason] || 0) + 1;
    return refuseRender.call(this, reason, quiet);
  };
  wrap(renderer, 'renderScopeProxy', 'separate whole-picture scope render');
  wrap(renderer, 'analyzeScope', 'scope sample/readback');
  if (window.__matrixOpenMemory) {
    wrap(renderer, 'measureEditingPeak', 'settled peak (rank and native patches)');
    wrap(renderer, 'rankEditingPeakCandidates', 'peak candidates (transport and rank)');
  }
  wrap(renderer, 'prepareHslFrameMap', 'whole-picture HSL Feather preparation');
  wrap(renderer, 'encodeCompactHslMap', 'HSL Feather map encode/submit');
  lab.profile = Boolean(window.__gpuPassProbe);
  if (lab.profile) {
    wrap(state.previewScheduler.callbacks, 'onFrame', 'scheduled frame');
    for (const [method, kind] of [
      ['resizeNativeDenoiseGrain', 'resize resolved Grain base'],
      ['resolveDenoiseProxy', 'resolve Denoise base'],
      ['loadPreparedGrainCores', 'fetch/pack native Grain cores'],
      ['encodePreparedDenoiseBatch', 'encode cached Grain mix'],
    ]) wrap(renderer, method, kind);
  }

  // enforceBudget already computes usedBytes() after every positive charge
  // (except deferred retirement). Observe that result and the rare retirement
  // charge without asking for a resource snapshot on every animation frame.
  lab.bump = bytes => {
    if (lab.row) lab.row.allocatorBytes = Math.max(lab.row.allocatorBytes, bytes);
  };
  for (const method of ['enforceBudget', 'deferRetirement']) {
    const original = allocator[method];
    allocator[method] = function (...args) {
      const result = original.apply(this, args);
      const bytes = this.usedBytes();
      lab.memoryObserver.peakAllocatorBytes = Math.max(bytes, lab.memoryObserver.peakAllocatorBytes);
      if (lab.row) lab.bump(bytes);
      return result;
    };
  }
  window.addEventListener('message', event => {
    const value = event.data?.value;
    if (event.origin !== location.origin || event.data?.type !== 'hdr-memory-pressure'
      || !Number.isFinite(value?.totalBytes)) return;
    const sample = { at: performance.now(), bytes: value.totalBytes, ceiling: value.ceilingBytes };
    lab.latestMemory = sample;
    const summary = lab.memoryObserver;
    summary.samples++;
    if (sample.bytes > summary.peakBytes) {
      summary.peakBytes = sample.bytes;
      summary.peakAt = sample.at;
      summary.peakCell = lab.row?.key ?? null;
      summary.peakPhase = lab.phase;
      summary.peakProcesses = value.processes;
      summary.peakAccounting = renderer.resourceMemorySnapshot();
    }
    summary.firstAt ??= sample.at;
    summary.lastAt = sample.at;
    lab.row?.memory.push(sample);
  });

  function visible(a) {
    const canvas = els.previewCanvas, region = canvas.hdrFrameRegion;
    if (!previewIsVisible()) return null;
    if (a.transport !== 'WebGPU') {
      const image = els.previewImage;
      return image.style.display !== 'none' && image.complete && image.naturalWidth > 1
        ? { key: a.gradeKey ?? null, coverage: 'whole image' } : null;
    }
    const detail = canvas.hdrSharpDetail?.element || els.previewDenoiseDetail;
    if (region && detail && !detail.hidden && detail.width > 1 && sharpPatchCoversViewport(region)) {
      return { key: region.gradeKey ?? null, coverage: 'viewport patch' };
    }
    if (canvas.style.display !== 'none' && canvas.width > 1 && canvas.hdrWholeFrame) {
      return { key: canvas.hdrWholeFrame.key, coverage: 'whole GPU base' };
    }
    if (canvas.style.display !== 'none' && canvas.width > 1 && canvas.hdrMissingPreviewTiles
        && presentationCoversView(a.lane, a)) {
      return { key: a.gradeKey, coverage: 'tiled GPU viewport' };
    }
    return null;
  }

  const denoiseValue = (key, field) => field && key
    ? JSON.parse(key).find(part => part?.method === 'clean_grain')?.[field] : null;
  function draw(a, at) {
    const r = lab.row;
    if (!r || r.first === null || a === r.before || !a || a.lane !== lane) return;
    const shown = visible(a);
    if (!shown || (a.gradeKey && shown.key !== a.gradeKey)) return;
    // A new generation can redraw the same slider value.
    const key = shown.key || a.gradeKey || String(a.generation);
    const prior = r.draws.at(-1);
    const value = denoiseValue(a.gradeKey, r.denoiseControl);
    if (r.denoiseControl && (value == null || value === r.beforeValue
        || (value === prior?.denoiseValue && !a.exact))) return;
    if ((!prior && key === r.beforeKey && a.processedLongEdge === r.before.processedLongEdge)
      || (prior?.key === key && prior.edge === a.processedLongEdge && (prior.exact || !a.exact)
        && prior.transport === a.transport && prior.coverage === shown.coverage)) return;
    r.draws.push({ at, key, denoiseValue: value, generation: a.generation, edge: a.processedLongEdge, exact: a.exact,
      lane: a.lane, tier: a.schedulerTier, transport: a.transport, execution: a.execution,
      route: a.execution === 'tiled' && renderer.lastPresentedFrame?.applicationGeneration === a.generation
        ? (() => { const m = renderer.tiledExecutionMetrics; return m && { source: m.sourceRoute,
          filmSplit: m.filmSpatialTiles > 0, splitGrainCores: m.nativePackedDenoiseCores,
          filmCheckpointHit: m.filmCheckpointHit, filmFinishHit: m.filmFinishHit,
          processedPixels: m.processedPixels, filmSpatialBytes: m.filmSpatialBytes, batches: m.gradeBatches,
          ...(lab.profile ? { detailHits: m.detailCacheHits, detailMisses: m.detailCacheMisses,
            detailPasses: m.detailAnalysisPasses, pairHits: m.pairHits, visibleTiles: m.visibleCount, foregroundTiles: m.foregroundTiles,
            upstreamTiles: m.upstreamTiles, upstreamBatches: m.upstreamBatches, submissions: m.submissions,
            tileSize: m.tileSize, workingTile: [m.tileWidth, m.tileHeight], upstreamTile: [m.upstreamWidth, m.upstreamHeight],
            viewport: m.viewport, roi: m.roi, encodeMs: m.encodeMs, grainCacheHit: m.grainCacheHit,
            nativeGrainCores: m.nativeDenoiseCores, denoiseTileResolves: m.denoiseTileResolves,
            denoiseTileHits: m.denoiseTileHits } : {}),
          hslFrameMapBytes: m.hslFrameMapBytes || 0, halo: m.halo }; })()
        : a.execution === 'direct' ? { filmCheckpointHit: renderer.lastPresentedFrame?.filmCheckpointHit,
          filmFinishHit: renderer.lastPresentedFrame?.filmFinishHit,
          grainCacheHit: renderer.lastPresentedFrame?.applicationGeneration === a.generation
            ? renderer.lastPresentedFrame.grainCacheHit : undefined } : null,
      coverage: shown.coverage, grain: a.grainRoute, grainSplit: !!a.grainRoute
        && renderer.denoiseSourceSelector?.cache?.grain?.split != null, fallback: a.fallbackReason || a.reducedNotice || null });
  }
  addEventListener('hdrfinisher:preview-presented', ({ detail: e }) => {
    const a = state.acceptedPresentation;
    if (a?.transport === 'WebGPU' && a.lane === e.lane && a.generation === e.generation
      && a.sourceSerial === e.sourceSerial && a.sessionId === e.sessionId) draw(a, performance.now());
  });
  const accept = acceptPresentation;
  acceptPresentation = function (...args) {
    const result = accept.apply(this, args);
    const a = state.acceptedPresentation;
    if (lab.row && a?.transport !== 'WebGPU') requestAnimationFrame(() => {
      if (state.acceptedPresentation === a) draw(a, performance.now());
    });
    return result;
  };

  function hit(event, row) {
    return event.isTrusted && event.target instanceof Element && event.target.closest(row.selector);
  }
  const beginInput = (row, event) => {
    const at = performance.now();
    row.first ??= at;
    row.inputs++;
    row.inputSamples?.push({ at, value: event.target.value });
  };
  for (const type of ['input', 'change', 'pointerdown', 'pointermove', 'pointerup', 'click']) {
    document.addEventListener(type, event => {
      const r = lab.row;
      if (!r) return;
      const matches = event.target instanceof Element && event.target.closest(r.selector);
      if (type === 'pointerdown' && hit(event, r)) r.pointer = event.pointerId;
      if (type === 'pointerup' && event.isTrusted && r.pointer === event.pointerId
        && !['click', 'select'].includes(r.type)) {
        r.release ??= performance.now();
        r.pointer = null;
      }
      if (!matches) return;
      // Instrument sliders emit DOM input from their trusted pointer handlers.
      if (type === 'input' && r.type === 'range' && r.pointer != null
        || type === 'pointermove' && r.type === 'canvas' && event.isTrusted && event.buttons === 1) beginInput(r, event);
      if (type === 'click' && r.type === 'click' && event.isTrusted || type === 'change' && r.type === 'select') {
        beginInput(r, event);
        r.release = r.first;
      }
    }, true);
  }

  lab.start = descriptor => {
    const a = state.acceptedPresentation;
    const row = lab.row = { ...descriptor, start: performance.now(), first: null, release: null, inputs: 0,
      allocatorBytes: allocator.usedBytes(), before: a, beforeKey: currentWholeFrameKey(lane), draws: [],
      memory: [], spans: [], liveScopeTimes: [], liveScopeRefusals: {}, droppedSpans: 0, refusalsBefore: { ...state.gpuDraftRefusals },
      scopeInputs: new Map(), scopeAttempts: {}, scopePublishes: [], loadingDuringDrag: [] };
    row.beforeValue = denoiseValue(row.beforeKey, row.denoiseControl);
    if (row.group === 'clean' && row.type === 'range') requestAnimationFrame(function sample() {
      if (lab.row !== row) return;
      if (row.first !== null && row.release === null) {
        draw(state.acceptedPresentation, performance.now());
        const message = (state.previewStatusEntry || state.viewerTierStatusEntry)?.message;
        if (row.sampleHoldAt == null && message && /^Loading/i.test(message) && !row.loadingDuringDrag.includes(message)) row.loadingDuringDrag.push(message);
      }
      requestAnimationFrame(sample);
    });
    return row.start;
  };
  const pending = (background) => {
    const s = state.previewScheduler, c = state.renderCoordinator?.state(lane);
    return state.importInProgress || state.gradeOpen || state.globalEditSyncPending || state.globalEditDirty
      || state.gpuDraftInFlight || state.denoiseInputQueue?.running || state.localMaskCommitDepth
      || state.denoiseRuntime[lane]?.analysisInFlight || ['preparing', 'recalculating'].includes(state.denoiseRuntime[lane]?.status)
      || state.zoomRefinementTimer || state.zoomRefinementInFlight || pendingCustomZoom()
      || s?.interacting || s?.frameInFlight || s?.framePending || s?.frame != null
      || s?.settleTimer != null || s?.settleAfterFrame || s?.settleInFlight
      // The scheduler retains the timeout handle after it fires. A stale
      // handle with no refinement needed is not pending image work.
      || s?.refinementTimer != null && previewNeedsRefinement()
      || state.cleanGrainFitWarmupTimer != null || state.denoiseRuntime[lane]?.preparationAfterCommit
      || state.cpuPreviewInflight?.get(lane)?.generation === state.previewGeneration[lane]
      || c?.inFlight || c?.pending || c?.panTimerPending || c?.catchUpTimerPending
      || pendingHighlightAnchors.size || exactHighlightAnchorInflight.size
      || background && (geometryUnderlayerTask || renderer.activeRenderCount
        || renderer.activeScopeCount || state.zoomScopeTimer || state.scopeRegionRefreshTimer
        || state.scopeRequestInFlight || state.gpuScopeRequestInFlight || state.pendingGpuScopeRequest
        || state.pendingScopeRequest || hslUI.selectionWork || hslUI.pendingSelection);
  };
  function evidence() {
    const a = state.acceptedPresentation, key = currentWholeFrameKey(lane);
    const shown = a && visible(a);
    return { at: performance.now(), lane: a?.lane, generation: a?.generation, wantedGeneration: state.previewGeneration[lane],
      acceptedKey: a?.gradeKey ?? null, visibleKey: shown?.key ?? null, key, coverage: shown?.coverage ?? null,
      exact: a?.exact ?? false, edge: a?.processedLongEdge ?? null, requiredEdge: requiredProcessingLongEdge(),
      execution: a?.execution ?? null, grain: a?.grainRoute ?? null, transport: a?.transport ?? null,
      fallback: a?.fallbackReason || a?.reducedNotice || state.previewUnavailableReason || null,
      pending: Boolean(pending(false)), viewer: viewerState().status };
  }
  lab.evidence = evidence;
  const exact = e => e.lane === lane && e.generation === e.wantedGeneration
    && e.acceptedKey === e.key && e.visibleKey === e.key && e.coverage
    && e.edge === e.requiredEdge && e.exact && !e.pending && e.viewer === 'ready';
  lab.ready = () => !pending(true) && exact(evidence());
  lab.done = () => {
    const r = lab.row;
    if (!r || r.release === null) return false;
    const e = evidence();
    if (e.key === r.beforeKey || !exact(e)) return false;
    // An accepted proxy is not an exact visible picture. Pair the observed
    // presentation with the final grade key and then require a drained view.
    if (!r.draws.some(f => f.key === e.key && f.generation === e.generation && f.edge === e.edge && f.exact)) return false;
    r.settled ??= e;
    return true;
  };
  lab.settledScopeOnFrame = () => lab.row.scopePublishes.some(scope =>
    scope.tier === 'settled' && scope.generation === lab.row.settled?.generation && scope.onFrameAt != null);
  // The settled graph may be shown before its bounded peak estimate.
  lab.settledPeakOnFrame = () => lab.row.scopePublishes.some(scope => scope.tier === 'settled'
    && scope.generation === lab.row.settled?.generation && scope.onFrameAt != null && !scope.peakPending);
  lab.finish = () => {
    const row = lab.row;
    const { at: end, ...last } = evidence();
    for (const span of active) {
      if (span.start >= row.start && (lab.profile || span.kind !== 'tiled generation')) recordSpan(row, { ...span, end, openAtEnd: true });
      active.delete(span);
    }
    const refusals = Object.fromEntries(Object.entries(state.gpuDraftRefusals || {})
      .map(([k, v]) => [k, v - (row.refusalsBefore[k] || 0)]).filter(([, v]) => v > 0));
    lab.row = null;
    return { ...row, before: undefined, refusalsBefore: undefined, scopeInputs: undefined,
      end, last, refusals, latestMemory: lab.latestMemory };
  };
}

// Observe application startup and source opening before there is a renderer
// instance to instrument. Do not start an extra allocator or process census.
function installOpenMemoryObserver() {
  const report = window.__matrixOpenMemory = { samples: 0, peakBytes: 0, firstAt: null, lastAt: null };
  window.addEventListener('message', event => {
    if (window.__realtimeMatrix) return;
    const value = event.data?.value;
    if (event.origin !== location.origin || event.data?.type !== 'hdr-memory-pressure'
      || !Number.isFinite(value?.totalBytes)) return;
    const at = performance.now();
    report.samples++;
    report.firstAt ??= at;
    report.lastAt = at;
    if (value.totalBytes > report.peakBytes) {
      Object.assign(report, { peakBytes: value.totalBytes, peakAt: at, peakCell: null,
        peakPhase: 'app startup / source open', peakProcesses: value.processes });
    }
  });
}

module.exports = { installObserver, installOpenMemoryObserver };
