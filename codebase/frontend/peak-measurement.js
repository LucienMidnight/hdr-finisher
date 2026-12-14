const exactScopePeakCache = new Map();
const exactScopePeakInflight = new Map();
const exactHighlightAnchorInflight = new Map();

function exactScopePeakKey(lane = state.currentView) {
  const { gradeSourceIdentity, grainPreparation } = scopePresentationIdentity(lane);
  return [
    state.session?.session_id || "none",
    lane,
    state.editRevision,
    state.previewGeneration?.[lane] ?? 0,
    geometrySignature(),
    projectReferenceWhiteNits(),
    JSON.stringify([gradeSourceIdentity, grainPreparation]),
    JSON.stringify(state.adjustments?.[lane] || {}),
    JSON.stringify(localsBypassed() ? [] : localAdjustments()),
  ].join("|");
}

function peakPreparationMatches(lane, captured) {
  const current = scopePresentationIdentity(lane);
  return current.gradeSourceIdentity === captured.gradeSourceIdentity
    && current.grainPreparation === captured.grainPreparation;
}

// A completed estimate for the current recipe, without starting one.
function cachedExactScopePeak(lane = state.currentView) {
  return exactScopePeakCache.get(exactScopePeakKey(lane)) ?? null;
}

function cancelExactScopePeakMeasurements() {
  for (const flight of exactScopePeakInflight.values()) flight.controller.abort();
  exactScopePeakInflight.clear();
}

/**
 * Estimate the finished peak from bounded source evidence and native patches.
 * A downsample alone can erase isolated speculars. Real source candidates
 * locate those pixels; the GPU ranks them and evaluates a fixed patch budget
 * with bounded masks. This remains an estimate, labelled in the scopes.
 * Export and full-size Proof measure the entire finished image exactly.
 * The historical function/cache names remain for performance-driver callers.
 * Returns null on refusal or when foreground work supersedes the measurement.
 */
async function measureExactScopePeak({ lane = state.currentView, force = false, signal } = {}) {
  if (!state.gpuPreview?.available || !state.session || signal?.aborted) return null;
  // Background measurement paints nothing and yields to foreground work.
  // Importing a source replaces the session this would be measuring, so there
  // is nothing to measure and every reason not to compete for the network and
  // the device while it happens.
  if (state.importInProgress) return null;
  const key = exactScopePeakKey(lane);
  if (!force && exactScopePeakCache.has(key)) return exactScopePeakCache.get(key);
  if (state.previewScheduler?.interacting) {
    state.gradePeakDeferred = true;
    return null;
  }
  // A newer foreground render or viewport can make in-flight work stale
  // without changing the key of a completed, reusable measurement.
  const flightKey = JSON.stringify([key, state.importGeneration, state.gpuRenderSerial, requiredProcessingLongEdge()]);
  let flight = exactScopePeakInflight.get(flightKey);
  if (!flight) {
    const controller = new AbortController();
    flight = { controller, callers: 0, run: null };
    exactScopePeakInflight.set(flightKey, flight);
    flight.run = measureExactScopePeakInner(lane, key, controller.signal).finally(() => {
      if (exactScopePeakInflight.get(flightKey) === flight) exactScopePeakInflight.delete(flightKey);
    });
  }

  flight.callers += 1;
  return new Promise((resolve, reject) => {
    let waiting = true;
    const finish = (complete, value) => {
      if (!waiting) return false;
      waiting = false;
      signal?.removeEventListener("abort", abort);
      flight.callers -= 1;
      complete(value);
      return true;
    };
    const abort = () => {
      if (!finish(resolve, null) || flight.callers) return;
      if (exactScopePeakInflight.get(flightKey) === flight) exactScopePeakInflight.delete(flightKey);
      flight.controller.abort();
    };
    signal?.addEventListener("abort", abort, { once: true });
    flight.run.then(value => finish(resolve, value), error => finish(reject, error));
    if (signal?.aborted) abort();
  });
}

async function measureExactScopePeakInner(lane, key, signal) {
  const started = performance.now();
  // Never attribute a completed estimate to a replaced session or edit.
  const sessionId = state.session.session_id;
  const importGeneration = state.importGeneration;
  const foregroundSerial = state.gpuRenderSerial;
  let measured = null;
  const generation = state.previewGeneration[lane];
  const revision = state.editRevision;
  const requestedEdge = requiredProcessingLongEdge();
  const presentation = scopePresentationIdentity(lane);
  const current = () => !signal?.aborted && state.session?.session_id === sessionId
    && state.importGeneration === importGeneration && !state.importInProgress
    && state.gpuRenderSerial === foregroundSerial
    && state.previewGeneration[lane] === generation && state.editRevision === revision
    && requiredProcessingLongEdge() === requestedEdge && peakPreparationMatches(lane, presentation);
  try {
    const result = await state.gpuPreview.measureEditingPeak(
      els.previewCanvas,
      state.session.session_id,
      lane,
      JSON.parse(JSON.stringify(state.adjustments)),
      sampleCurvePoints,
      localsBypassed() ? [] : JSON.parse(JSON.stringify(localAdjustments())),
      state.editRevision,
      projectReferenceWhiteNits(),
      { width: state.session.source.width, height: state.session.source.height },
      {
        tier: "settled",
        identity: presentation.gradeSourceIdentity,
        measureOnly: true,
        applicationGeneration: state.previewGeneration[lane],
        isCurrent: current,
        signal,
      },
    );
    if (!current() || exactScopePeakKey(lane) !== key) {
      return null;
    }
    if (result?.rendered && Number.isFinite(result.metrics?.exactPeak)) {
      measured = {
        peak: result.metrics.exactPeak,
        longEdge: result.metrics.exactPeakLongEdge,
        exact: false,
        bounded: true,
        tiles: result.metrics.tileCount,
        durationMs: performance.now() - started,
      };
    } else if (result && !result.rendered) {
      measured = { peak: null, exact: false, refusals: result.refusals || [] };
    }
  } catch (error) {
    measured = { peak: null, exact: false, refusals: [String(error?.message || error)] };
  }
  // Only cache against a session that is still the one in hand, or a later
  // session could read this answer as its own.
  if (!current() || exactScopePeakKey(lane) !== key) return null;
  // Refused measurements remain retryable; valid estimates are reused.
  if (Number.isFinite(measured?.peak)) {
    recordEditingMeasurement(lane, {peak: measured.peak});
    exactScopePeakCache.set(key, measured);
    while (exactScopePeakCache.size > 8) exactScopePeakCache.delete(exactScopePeakCache.keys().next().value);
  }
  return measured;
}

/**
 * Resolve Peak Fit's shoulder anchor with bounded editing measurement.
 *
 * HDR measures the finished picture before output highlights. SDR measures
 * its prefix before display grading and locals. The key excludes preview
 * resolution, so every zoom reuses the same value for an unchanged recipe.
 */
const pendingHighlightAnchors = new Map();

function highlightAnchorViewActive() {
  return !document.hidden && !["import", "export"].includes(state.activeWorkflow) && !state.importInProgress;
}

function cancelHighlightAnchorMeasurements() {
  const lane = state.currentView;
  const sessionId = state.session?.session_id;
  const pending = pendingHighlightAnchors.get(lane);
  for (const flight of exactHighlightAnchorInflight.values()) {
    if (flight.sessionId === sessionId && flight.request.lane === lane && !flight.controller.signal.aborted) {
      state.suspendedHighlightAnchor = { sessionId, request: flight.request };
    }
    flight.controller.abort();
  }
  if (pending && pending.sessionId === sessionId) {
    state.suspendedHighlightAnchor = { sessionId, request: pending.request };
  }
  for (const queued of pendingHighlightAnchors.values()) window.clearTimeout(queued.timer);
  pendingHighlightAnchors.clear();
  exactHighlightAnchorInflight.clear();
}

function resumeHighlightAnchorMeasurement(lane) {
  const suspended = state.suspendedHighlightAnchor;
  if (!suspended || lane !== state.currentView || !highlightAnchorViewActive()) return;
  state.suspendedHighlightAnchor = null;
  if (suspended.sessionId === state.session?.session_id && suspended.request.lane === lane
    && !pendingHighlightAnchors.has(lane)) {
    scheduleExactHighlightAnchor(suspended.request);
  }
}

// An exact frame can still be awaiting its highlight reading. A changed
// reading in turn requests another frame, which can queue a new reading.
function proofHighlightState(lane) {
  const sessionId = state.session?.session_id;
  const accepted = state.acceptedPresentation;
  const current = accepted?.lane === lane && accepted.generation === state.previewGeneration[lane];
  const queued = pendingHighlightAnchors.get(lane)?.sessionId === sessionId;
  if (queued && current && !accepted.exact && accepted.reducedNotice) return "parked";
  if (queued) return "pending";
  for (const flight of exactHighlightAnchorInflight.values()) {
    if (flight.sessionId === sessionId && flight.request.lane === lane && !flight.controller.signal.aborted) {
      return "pending";
    }
  }
  if (state.suspendedHighlightAnchor?.sessionId === sessionId
    && state.suspendedHighlightAnchor.request.lane === lane) return "suspended";
  if (state.gpuPreview?.pendingHighlightKeys?.size) return "redrawing";
  if (state.gpuPreview?.available && accepted?.lane === lane && !current) return "redrawing";
  return "ready";
}

function scheduleExactHighlightAnchor(request) {
  const { lane, key } = request;
  // Renderer deduplication is for dispatched work, not for a request that
  // was parked, superseded, or emitted from a render while Grade was hidden.
  state.gpuPreview?.requestedCanonicalHighlightKeys?.delete(key);
  if (!highlightAnchorViewActive()) return;
  for (const flight of exactHighlightAnchorInflight.values()) {
    if (flight.request.lane === lane && flight.request.key !== key) flight.controller.abort();
  }
  const previous = pendingHighlightAnchors.get(lane);
  if (previous) window.clearTimeout(previous.timer);
  const pending = { request, sessionId: state.session?.session_id, timer: null, dispatch: null };
  const dispatch = () => {
    if (pendingHighlightAnchors.get(lane) !== pending) return;
    pending.timer = null;
    if (state.session?.session_id !== pending.sessionId || state.currentView !== lane || !highlightAnchorViewActive()) {
      pendingHighlightAnchors.delete(lane);
      return;
    }
    const scheduler = state.previewScheduler;
    const busy = scheduler?.interacting || scheduler?.frameInFlight || scheduler?.framePending
      || state.gpuDraftInFlight || state.globalEditSyncPending;
    const accepted = state.acceptedPresentation;
    const current = accepted?.lane === lane && accepted.generation === state.previewGeneration[lane];
    // A reduced fallback is a settled refusal, not a frame still being built.
    // Keep the latest anchor parked until presentation or recovery wakes it.
    if (!busy && current && !accepted.exact && accepted.reducedNotice) return;
    if (busy || !accepted?.exact || !current) {
      pending.timer = window.setTimeout(dispatch, 200);
      return;
    }
    pendingHighlightAnchors.delete(lane);
    void measureExactHighlightAnchor(pending.request);
  };
  pending.dispatch = dispatch;
  pendingHighlightAnchors.set(lane, pending);
  pending.timer = window.setTimeout(dispatch, 200);
}

// The polling delay protects active input; once the exact frame is visible
// there is no reason to leave its final anchor waiting for that timer.
function wakePendingHighlightAnchor(lane, { parkedOnly = false } = {}) {
  const pending = pendingHighlightAnchors.get(lane);
  if (!pending || (parkedOnly && pending.timer !== null)) return;
  window.clearTimeout(pending.timer);
  // Leave the presentation callback and its render promise before checking
  // foreground ownership again. Dispatch retains every normal busy guard.
  pending.timer = window.setTimeout(pending.dispatch, 0);
}

async function measureExactHighlightAnchor({ lane, key, used, retryRevision = true }) {
  if (!state.gpuPreview?.available || !state.session || !key || !highlightAnchorViewActive()) return null;
  const sessionId = state.session.session_id;
  const importGeneration = state.importGeneration;
  const foregroundSerial = state.gpuRenderSerial;
  const previewGeneration = state.previewGeneration[lane];
  const revision = state.editRevision;
  const requestedEdge = requiredProcessingLongEdge();
  const presentation = scopePresentationIdentity(lane);
  const previous = exactHighlightAnchorInflight.get(key);
  if (previous && !previous.controller.signal.aborted && previous.current()) return previous.run;
  previous?.controller.abort();
  const controller = new AbortController();
  const { signal } = controller;
  const sameView = () => !signal.aborted && highlightAnchorViewActive()
    && state.session?.session_id === sessionId && state.importGeneration === importGeneration
    && state.currentView === lane && peakPreparationMatches(lane, presentation);
  const current = () => sameView() && state.gpuRenderSerial === foregroundSerial
    && state.editRevision === revision && state.previewGeneration[lane] === previewGeneration
    && requiredProcessingLongEdge() === requestedEdge;
  const restart = () => {
    if (sameView() && !pendingHighlightAnchors.has(lane)) {
      scheduleExactHighlightAnchor({ lane, key, used, retryRevision: false });
    }
    return null;
  };
  const flight = {
    sessionId, request: { lane, key, used, retryRevision }, controller, current, run: null,
  };
  exactHighlightAnchorInflight.set(key, flight);
  flight.run = (async () => {
    try {
      const result = await state.gpuPreview.measureEditingPeak(
        els.previewCanvas,
        sessionId,
        lane,
        JSON.parse(JSON.stringify(state.adjustments)),
        sampleCurvePoints,
        localsBypassed() ? [] : JSON.parse(JSON.stringify(localAdjustments())),
        revision,
        projectReferenceWhiteNits(),
        { width: state.session.source.width, height: state.session.source.height },
        {
          tier: "settled",
          identity: presentation.gradeSourceIdentity,
          measureOnly: true,
          highlightAnchorOnly: true,
          applicationGeneration: previewGeneration,
          isCurrent: current,
          signal,
        },
      );
      if (!current()) return restart();
      if (!Number.isFinite(result?.highlightAnchor?.value)) return null;
      const measured = result.highlightAnchor.value;
      // A request queued during a drag can carry an earlier input's key. The
      // measurement is of the recipe in hand all the same (the checks above),
      // so it is kept as evidence; `used` belongs to that earlier input.
      recordEditingMeasurement(lane, {anchor: measured});
      // One redraw per measured key: if the redraw asks again under a key the
      // measurement can never answer, repeating it would never settle.
      const mismatched = result.highlightAnchor.key !== key;
      if (mismatched && state.lastMismatchedAnchorKey === result.highlightAnchor.key) return measured;
      if (mismatched) state.lastMismatchedAnchorKey = result.highlightAnchor.key;
      if (mismatched
        || Math.abs(measured / Math.max(Number(used) || measured, 1e-9) - 1) > 0.0001) {
        invalidatePreview(lane, { markDirty: false, preserveQueuedProof: true });
        debouncePreview(lane);
      }
      return measured;
    } catch (error) {
      if (!sameView()) return null;
      if (error?.status === 409) {
        // The backend may have committed before the browser received the
        // new revision. Let that write finish before queuing a replacement.
        await state.editCommandQueue;
        return !current() || retryRevision ? restart() : null;
      }
      if (!current()) return restart();
      if (!auxiliaryGpuCancelled(error)) console.warn("Editing highlight anchor measurement failed", error);
      return null;
    } finally {
      if (exactHighlightAnchorInflight.get(key) === flight) exactHighlightAnchorInflight.delete(key);
    }
  })();
  return flight.run;
}
