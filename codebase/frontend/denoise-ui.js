function loadDenoiseDocument(document) {
  // One Denoise for both renditions (Steve, December 5, 2026). Each lane keeps
  // its own preparation, because an authored SDR has its own source pixels.
  const defaults = defaultDenoiseDocument();
  const saved = document?.denoise;
  const controls = { ...defaults.controls, ...saved?.controls };
  if (controls.method === "standard") controls.method = defaults.controls.method;
  const next = saved
    ? { ...defaults, ...saved, controls, analysis: { ...defaults.analysis, ...saved.analysis } }
    : defaults;
  const sessionId = state.session?.session_id || null;
  const sameSession = state.denoiseDocumentSessionId === sessionId;
  const unchanged = JSON.stringify(next) === JSON.stringify(state.denoise);
  state.denoise = next;
  state.denoiseDocumentSessionId = sessionId;
  if (sameSession && unchanged) {
    renderDenoiseControls();
    return;
  }
  for (const lane of ["hdr", "sdr"]) {
    const previous = state.denoiseRuntime[lane];
    previous?.analysisController?.abort();
    state.denoiseRuntime[lane] = {
      status: state.denoise.enabled ? "dirty" : "off",
      dirty: Boolean(state.denoise.enabled),
      generation: (state.denoiseRuntime[lane]?.generation || 0) + 1,
      showOriginal: false,
      microBackup: sameSession && next.controls.method === "micro_grain" ? previous?.microBackup : null,
      error: "",
    };
  }
  renderDenoiseControls();
}

function microGrainUnavailable(lane) {
  const metadata = state.session?.metadata?.extra;
  if (!metadata?.micro_grain_bayer) return "Fine Grain needs an ordinary Bayer RAW.";
  const source = state.session.source;
  if (source?.width % 2 || source?.height % 2) return "Fine Grain needs complete Bayer cells at the sensor edges.";
  const highlights = state.editDocument?.source?.raw_import_settings?.highlight_reconstruction;
  if (highlights?.enabled && highlights.method === "edge_colour_v1") return "Fine Grain is not available with Edge Colour highlight reconstruction.";
  if (gradeSourceIdentity(lane) === "authored-sdr") return "Fine Grain needs sensor data, not an authored SDR image.";
  if (state.editDocument?.repairs?.length) return "Fine Grain is not available with retouch repairs.";
  return "";
}

function microGrainControlsMatch(lane, controls) {
  const live = state.denoise.controls;
  return live.method === "micro_grain" && live.micro_luminance === controls.microLuminance
    && live.micro_color === controls.microColor && live.micro_detail === controls.microDetail;
}

function highIsoUnavailable(lane) {
  const source = microGrainUnavailable(lane);
  if (source) return source.replace("Fine Grain", "High ISO");
  if (!geometryTransformIsNeutral()) return "High ISO is unavailable with a crop or geometry adjustment.";
  if (state.renderingMode === "cpu" || !state.gpuPreview?.available) return "High ISO needs GPU rendering.";
  const refusal = state.highIsoRefusal;
  if (refusal && state.session && refusal.key === highIsoRefusalKey()) return refusal.reason;
  return "";
}

function highIsoRefusalKey() {
  const { highIsoSourceKey, highIsoLensKey } = highIsoSourceOptions();
  return JSON.stringify([state.session?.session_id, highIsoSourceKey, highIsoLensKey]);
}

// The backend refuses (422) a photo it cannot prepare, e.g. a RAW changed
// since Grade decoded it. Retrying cannot help, so remember the reason for
// this source until the photo or its RAW settings change. Grade then shows
// the picture without High ISO and one steady message, instead of re-asking.
function latchHighIsoUnavailable(error) {
  if (error?.status !== 422 || state.denoise?.controls?.method !== "high_iso" || !state.session) return false;
  state.highIsoRefusal = { key: highIsoRefusalKey(), reason: error.message || "High ISO is unavailable for this photo." };
  state.gpuPreview?.releaseHighIsoSource();
  renderDenoiseControls();
  return true;
}

function highIsoSensorKey(settings) {
  const pixel = settings?.pixel_cleanup;
  const highlights = settings?.highlight_reconstruction;
  return JSON.stringify([pixel?.remove_hot_pixels, pixel?.even_out_specks, pixel?.speck_threshold,
    highlights?.enabled, highlights?.method, highlights?.clipping_threshold, highlights?.edge_colour_expand_percent]);
}

function useMicroGrainCpu(lane, error, action) {
  const runtime = state.denoiseRuntime[lane];
  if (!runtime.microBackup) console.warn("Micro Grain GPU unavailable; using the CPU.", error);
  runtime.microBackup = HDRGrainRoute.microFallback(runtime.microBackup, error, action);
  Object.assign(runtime, { status: "ready", dirty: false, error: "" });
  if (lane === state.currentView) renderDenoiseControls();
}

function clearStaleMicroGrainBackup(lane, sessionId, geometry, sourceIdentity) {
  const runtime = state.denoiseRuntime[lane];
  const key = runtime?.microBackup?.key;
  const renderer = state.gpuPreview;
  // An unkeyed refusal is renderer-wide, not a rejection of this geometry.
  if (!key || !renderer?.available) return;
  const currentKey = renderer.grainSourceKey(sessionId, geometry, sourceIdentity,
    state.repairSourceGeneration || 0, "micro_grain");
  if (key !== currentKey) {
    runtime.microBackup = null;
    runtime.dirty = true;
  }
}

function currentGrainFrame(lane) {
  const frame = state.acceptedPresentation;
  const route = frame?.grainRoute;
  return route && frame.lane === lane && frame.geometrySignature === geometrySignature()
    && route.sessionId === state.session?.session_id && route.method === state.denoise.controls.method
    ? route : null;
}

function renderDenoiseRoute() {
  if (!els.denoiseStatus || !els.denoiseRouteAction) return false;
  const lane = state.currentView;
  const settings = state.denoise;
  const runtime = state.denoiseRuntime[lane];
  if (settings.controls.method === "high_iso") {
    const message = settings.enabled && !runtime.showOriginal
      ? highIsoUnavailable(lane) || runtime.error || (currentGrainFrame(lane) ? "Ready" : "Preparing…") : "";
    els.denoiseRouteAction.hidden = true;
    els.denoiseStatus.hidden = !message;
    if (els.denoiseStatus.textContent !== message) els.denoiseStatus.textContent = message;
    return true;
  }
  const selectedCpu = state.renderingMode === "cpu";
  const displayed = currentGrainFrame(lane);
  const frame = !selectedCpu || displayed?.route === "cpu" ? displayed : null;
  const failure = !selectedCpu && frame?.key && state.gpuPreview?.grainFailures?.get(frame.key);
  const route = HDRGrainRoute.describe({
    method: settings.controls.method, enabled: settings.enabled, original: runtime.showOriginal,
    unavailable: settings.controls.method === "micro_grain" && microGrainUnavailable(lane),
    error: runtime.error, frame, cpuBusy: [...(runtime.grainCpuWork || [])].some(work => work.slow && work.method === settings.controls.method),
    canRetry: failure && state.gpuPreview.grainFailures.canOfferRetry(failure),
    retryNote: selectedCpu ? null : frame?.retryNote,
  });
  els.denoiseRouteAction.hidden = !route?.action;
  if (!route) return false;
  els.denoiseStatus.hidden = !route.message;
  if (els.denoiseRouteAction.textContent !== (route.action || "")) els.denoiseRouteAction.textContent = route.action || "";
  if (els.denoiseStatus.textContent !== route.message) els.denoiseStatus.textContent = route.message;
  return true;
}

async function runDenoiseRouteAction() {
  const lane = state.currentView;
  const frame = currentGrainFrame(lane);
  if (!frame || els.denoiseRouteAction.hidden || state.denoiseRuntime[lane].showOriginal || !state.denoise.enabled) return;
  if (els.denoiseRouteAction.textContent === "Switch to Clean Grain") {
    await commitDenoiseControl("method", "clean_grain");
    return;
  }
  if (state.renderingMode === "cpu") return;
  if (!frame.key || !state.gpuPreview?.grainFailureCanRun(frame.key)) {
    frame.retryNote = "The GPU is still busy or unavailable.";
    renderDenoiseRoute();
    return;
  }
  frame.retryNote = "";
  state.denoiseRuntime[lane].dirty = true;
  await recalculateDenoise(lane, { operation: "retry_grain_gpu" });
}

async function trackGrainCpuWork(lane, method, run) {
  const runtime = state.denoiseRuntime?.[lane];
  if (!runtime || method === "standard") return run();
  const work = { method, slow: false };
  const pending = runtime.grainCpuWork ||= new Set();
  pending.add(work);
  const update = () => {
    if (lane === state.currentView && runtime === state.denoiseRuntime[lane]) renderDenoiseRoute();
  };
  const timer = window.setTimeout(() => { work.slow = true; update(); }, 2000);
  try {
    return await run();
  } finally {
    window.clearTimeout(timer);
    pending.delete(work);
    if (work.slow) update();
  }
}

function renderDenoiseControls() {
  if (!els.denoiseBypass) return;
  if (typeof refreshHslSelection === "function") refreshHslSelection();
  const lane = state.currentView;
  const settings = state.denoise;
  const runtime = state.denoiseRuntime[lane];
  const enabled = Boolean(settings.enabled);
  const group = els.denoiseBypass.closest(".control-group");
  const defaults = defaultDenoiseDocument();
  const modified = !valuesEqual(settings.controls, defaults.controls);
  const micro = settings.controls.method === "micro_grain";
  const highIso = settings.controls.method === "high_iso";
  const unavailable = microGrainUnavailable(lane);
  const experimental = micro || highIso;
  const editable = enabled && (!micro || !unavailable) && (!highIso || !highIsoUnavailable(lane));
  const option = els.denoiseMethod.querySelector('option[value="micro_grain"]');
  if (option) {
    const label = unavailable ? "Fine Grain · Unavailable" : "Fine Grain · Experimental";
    if (option.disabled !== Boolean(unavailable)) option.disabled = Boolean(unavailable);
    if (option.title !== unavailable) option.title = unavailable;
    if (option.textContent !== label) option.textContent = label;
  }
  const highIsoOption = els.denoiseMethod.querySelector('option[value="high_iso"]');
  if (highIsoOption) {
    const reason = highIsoUnavailable(lane);
    highIsoOption.disabled = Boolean(reason);
    highIsoOption.title = reason;
    highIsoOption.textContent = reason ? "High ISO · Unavailable" : "High ISO · Experimental";
  }
  if (els.denoiseMethod.value !== settings.controls.method) els.denoiseMethod.value = settings.controls.method;
  els.denoiseGrainControls.classList.toggle("hidden", experimental);
  els.denoiseMicroControls?.classList.toggle("hidden", !micro);
  els.denoiseHighIsoControls?.classList.toggle("hidden", !highIso);
  els.denoiseAmount.closest(".control-row").classList.toggle("hidden", experimental);
  els.denoiseDetail.closest(".control-row").classList.toggle("hidden", experimental);
  els.denoiseLuminance.closest(".control-row").classList.toggle("hidden", experimental);
  els.denoiseColor.closest(".control-row").classList.toggle("hidden", experimental);
  els.denoiseAdvancedToggle.classList.toggle("hidden", experimental);
  els.denoiseCleanControls.classList.toggle("hidden", settings.controls.method !== "clean_grain");
  els.denoiseCleanFringes.closest("label").classList.toggle("hidden", !highIso && settings.controls.method !== "clean_grain");
  // Color Splotches at 0% is the off switch; older grades saved a separate one.
  const splotches = settings.controls.clean_splotches === false ? 0 : settings.controls.color_splotches;
  els.denoiseCleanFringes.checked = settings.controls.clean_fringes !== false;
  els.denoiseCleanFringes.disabled = !editable;
  const strongerFringe = els.denoiseStrongerFringeRepair;
  const showStrongerFringe = settings.controls.method === "clean_grain" && els.denoiseCleanFringes.checked;
  strongerFringe.closest(".denoise-stronger-fringe-row").classList.toggle("hidden", !showStrongerFringe);
  strongerFringe.checked = settings.controls.stronger_fringe_repair === true;
  strongerFringe.disabled = !editable || !showStrongerFringe;
  const strongerMottle = els.denoiseStrongerMottleRemoval;
  strongerMottle.checked = settings.controls.stronger_mottle_removal ?? defaults.controls.stronger_mottle_removal;
  strongerMottle.disabled = !editable || splotches <= 0;
  const strongerHalo = els.denoiseHighIsoStrongerHaloCleanup;
  strongerHalo.checked = settings.controls.high_iso_stronger_halo_cleanup === true;
  strongerHalo.disabled = !editable;
  els.denoiseProtectEdges.checked = settings.controls.protect_color_edges === true;
  els.denoiseSplotchSize.value = settings.controls.splotch_size;
  els.denoiseSplotchSize.disabled = els.denoiseProtectEdges.disabled = !editable || splotches <= 0;
  els.denoiseBypass.classList.toggle("bypassed", !enabled);
  els.denoiseBypass.setAttribute("aria-pressed", String(enabled));
  group?.classList.toggle("bypassed", !enabled);
  group?.classList.toggle("modified", modified);
  const controls = [
    [els.denoiseAmount, els.denoiseAmountValue, settings.controls.amount],
    [els.denoiseLuminance, els.denoiseLuminanceValue, settings.controls.luminance],
    [els.denoiseColor, els.denoiseColorValue, settings.controls.color_noise],
    [els.denoiseDetail, els.denoiseDetailValue, settings.controls.detail_recovery],
    [els.denoiseFinest, els.denoiseFinestValue, settings.controls.finest_noise ?? 0.5],
    [els.denoiseFine, els.denoiseFineValue, settings.controls.fine_noise ?? 0.5],
    [els.denoiseMedium, els.denoiseMediumValue, settings.controls.medium_noise ?? 0.5],
    [els.denoiseCoarse, els.denoiseCoarseValue, settings.controls.coarse_noise ?? 0.5],
    [els.denoiseEvenness, els.denoiseEvennessValue, settings.controls.grain_evenness],
    [els.denoiseSplotches, els.denoiseSplotchesValue, splotches],
    ...els.denoiseMicroSliders.map(([input, key, output]) => [input, output, settings.controls[key]]),
    ...(els.denoiseHighIsoSliders || []).map(([input, key, output]) => [input, output, settings.controls[key]]),
  ];
  for (const [input, output, value] of controls) {
    input.value = String(value);
    output.textContent = `${Math.round(value * 100)}%`;
    input.disabled = !editable;
    updateRangeVisual(input);
  }
  els.denoiseRecalculate.disabled = !editable || ["preparing", "recalculating"].includes(runtime.status);
  renderDenoiseNoiseViewControl();
  renderDenoiseAdvancedVisibility();
  const labels = { off: "Off", preparing: "Preparing", ready: "Ready", dirty: "Dirty", recalculating: "Recalculating", error: "Error" };
  if (els.denoiseState) els.denoiseState.textContent = labels[runtime.status] || runtime.status;
  if (renderDenoiseRoute()) return;
  // Steve, Nov 21: no status while Denoise works normally; only problems.
  const message = runtime.error || (runtime.status === "error"
    ? "Denoise could not be prepared. The original pipeline remains available." : "");
  els.denoiseStatus.textContent = message;
  els.denoiseStatus.hidden = !message;
}

/**
 * Whether the current preview can show what Denoise removes. Only the WebGPU
 * preview reconstructs denoise, and only once an analysis exists; a dirty
 * analysis still has its previous valid result on screen.
 */
function denoiseNoiseViewAvailable(lane = state.currentView) {
  const runtime = state.denoiseRuntime?.[lane];
  return Boolean(
    state.renderingMode !== "cpu" && state.gpuPreview?.available
    && state.denoise?.enabled && state.denoise.controls.method !== "high_iso"
    && runtime && !runtime.showOriginal && !(state.denoise.controls.method === "micro_grain" && runtime.microBackup)
    && ["ready", "dirty", "recalculating"].includes(runtime.status),
  );
}

function denoiseNoiseViewActive(lane = state.currentView) {
  return Boolean(state.denoiseNoiseView) && denoiseNoiseViewAvailable(lane);
}

function renderDenoiseNoiseViewControl() {
  const active = denoiseNoiseViewActive();
  if (els.denoiseShowNoise) {
    els.denoiseShowNoise.disabled = !denoiseNoiseViewAvailable();
    els.denoiseShowNoise.setAttribute("aria-pressed", String(active));
    els.denoiseShowNoise.lastElementChild.textContent = active ? "Hide noise" : "Show noise";
  }
  els.noiseViewBadge?.classList.toggle("hidden", !active);
  document.body.classList.toggle("denoise-noise-view", active);
}

function toggleDenoiseNoiseView() {
  const lane = state.currentView;
  if (!state.denoiseNoiseView && !denoiseNoiseViewAvailable(lane)) return;
  state.denoiseNoiseView = !state.denoiseNoiseView;
  renderDenoiseNoiseViewControl();
  // A view change, not an edit: a new generation so no pass of the other view
  // is accepted, without marking the grade dirty.
  invalidatePreview(lane, { markDirty: false });
  debouncePreview(lane);
  // Scopes describe the graded picture, so they only refresh on the way back.
  if (!state.denoiseNoiseView) debounceOverlayAndScopes();
}

function restoreDenoiseStatus(lane) {
  const runtime = state.denoiseRuntime[lane];
  runtime.status = !state.denoise.enabled ? "off" : runtime.dirty ? "dirty" : "ready";
  runtime.error = "";
  if (lane === state.currentView) renderDenoiseControls();
}

function invalidateDenoisePreparation(lane, { dirty = false } = {}) {
  const runtime = state.denoiseRuntime[lane];
  if (!runtime) return;
  runtime.generation += 1;
  runtime.analysisController?.abort();
  runtime.analysisController = null;
  runtime.analysisInFlight = null;
  runtime.preparationAfterCommit = null;
  if (dirty) runtime.dirty = true;
  restoreDenoiseStatus(lane);
}

function deferDenoisePreparation(runtime, saving) {
  // A short pause lets rapid releases and toggles collapse onto the final
  // settings. A render that arrives meanwhile waits for the same saved edit.
  const quiet = new Promise(resolve => window.setTimeout(resolve, 120));
  const pending = Promise.all([saving, quiet]).then(([saved]) => {
    if (runtime.preparationAfterCommit === pending) runtime.preparationAfterCommit = null;
    return saved;
  });
  runtime.preparationAfterCommit = pending;
  return pending;
}

/**
 * Show or hide the Advanced denoise controls.
 *
 * PRD 6.3: Amount and Detail Recovery are always visible, Luminance and
 * Colour Noise are Advanced. This changes nothing but visibility -- the
 * values persist, are still written by `renderDenoiseControls`, and still
 * reach the render, which is what "without changing results silently"
 * requires.
 */
function renderDenoiseAdvancedVisibility() {
  const open = Boolean(state.denoiseAdvancedOpen) && state.denoise.controls.method === "clean_grain";
  els.denoiseAdvancedToggle?.setAttribute("aria-expanded", String(open));
  els.denoiseAdvancedPanel?.classList.toggle("hidden", !open);
}

function invalidateSharedDenoiseCompanion(lane) {
  // A shared Denoise edit already manages the active preview. Refreshing its
  // HDR companion must not cancel a new linked SDR render on screen.
  invalidatePreview(lane, { local: true, markDirty: false, cascadeLinkedSdr: false });
}

// The rendition not on screen keeps its own preparation of the shared
// Denoise (an authored SDR has its own pixels), so it starts again.
function followSharedDenoise(lane) {
  const runtime = state.denoiseRuntime[lane];
  if (!runtime) return;
  runtime.showOriginal = !state.denoise.enabled;
  runtime.microBackup = null;
  invalidateDenoisePreparation(lane, { dirty: true });
  invalidateSharedDenoiseCompanion(lane);
}

async function persistDenoiseSettings() {
  if (!state.session) return false;
  const sessionId = state.session.session_id;
  const laneSwitchGeneration = state.laneSwitchGeneration;
  followSharedDenoise(state.currentView === "hdr" ? "sdr" : "hdr");
  const draft = state.denoise;
  const pending = queueEditCommand("set_denoise_settings", { denoise: structuredClone(draft) }, null, { refreshPreview: false });
  state.denoiseSyncPending = pending;
  const applied = await pending;
  const isLatest = state.denoiseSyncPending === pending;
  if (isLatest) state.denoiseSyncPending = null;
  if (applied && state.session?.session_id === sessionId && state.denoise === draft) {
    renderLaneChrome();
    if (isLatest) {
      const other = state.currentView === "hdr" ? "sdr" : "hdr";
      if (state.previewCache?.[other]) invalidateSharedDenoiseCompanion(other);
      if (state.laneSwitchGeneration === laneSwitchGeneration
        && state.compareLayout && state.compareLayout !== "single" && state.compareMode !== "before"
        && typeof renderComparisonPreview === "function") {
        renderComparisonPreview(other, { force: true }).catch(() => null);
      }
    }
  }
  return applied;
}

async function syncDenoiseEditState() {
  if (!state.session) return true;
  const sessionId = state.session.session_id;
  const flushed = flushDeferredDenoisePersist();
  const pending = flushed || state.denoiseSyncPending;
  if (!pending) return true;
  const applied = await pending;
  if (state.session?.session_id !== sessionId) return false;
  if (!applied) return false;
  return state.deferredDenoisePersist || state.denoiseSyncPending ? syncDenoiseEditState() : true;
}

async function setDenoiseEnabled(enabled, { action } = {}) {
  if (!state.session) return;
  globalThis.cancelGradeDenoiseSliderWork?.();
  const sessionId = state.session.session_id;
  const lane = state.currentView;
  const micro = state.denoise.controls.method === "micro_grain";
  state.denoise.enabled = Boolean(enabled);
  const runtime = state.denoiseRuntime[lane];
  runtime.showOriginal = !enabled;
  invalidateDenoisePreparation(lane);
  const generation = runtime.generation;
  const isCurrent = () => state.session?.session_id === sessionId
    && state.denoiseRuntime[lane] === runtime && generation === runtime.generation;
  state.renderCoordinator?.cancelLane(lane, "superseded-by-denoise-toggle", { detach: true });
  invalidatePreview(lane, { markDirty: false });
  if (micro) markScopeUpdating();
  if (!enabled) {
    runtime.status = "off";
    state.denoiseNoiseView = false;
    state.gpuPreview?.cancelDenoiseProcessing?.({ selectOriginal: true });
    renderDenoiseControls();
    const saving = persistDenoiseSettings().catch(() => false);
    const revision = state.editRevision;
    const longEdge = refinementProxyLongEdge();
    // Keep the Denoise picture on screen until the original is ready, rather
    // than a screen-sized underlayer enlarged to the current zoom.
    let rendered = await renderGpuDraft(lane, { longEdge, preservePicture: true });
    const saved = await saving;
    if (!isCurrent() || lane !== state.currentView) return;
    runtime.saveFailed = !saved;
    if (rendered === false && saved && state.editRevision !== revision) {
      rendered = await renderGpuDraft(lane, { longEdge, preservePicture: true });
    }
    if (rendered === false && !transientGpuRefusal() && !previewSourceCapacityRefused() && saved && isCurrent() && lane === state.currentView) {
      rendered = await renderPreviewForLane(lane, true, longEdge, { denoiseFallback: true });
    }
    if (!isCurrent() || lane !== state.currentView) return;
    if (rendered) debounceOverlayAndScopes();
    else if (micro) restoreScopeFreshnessIfIdle();
    renderDenoiseControls();
    return;
  }
  const saving = persistDenoiseSettings().catch(() => false);
  const afterCommit = deferDenoisePreparation(runtime, saving);
  runtime.status = "preparing";
  renderDenoiseControls();
  const applied = await saving;
  if (!isCurrent()) return;
  runtime.saveFailed = !applied;
  if (!applied) {
    if (micro && lane === state.currentView) restoreScopeFreshnessIfIdle();
    denoiseRetryError(lane, "Denoise settings could not be saved.");
    return;
  }
  if (state.renderingMode === "cpu" || runtime.microBackup && state.denoise.controls.method === "micro_grain") {
    await recalculateDenoise(lane, { operation: "enable_grain", action, preservePicture: true });
    return;
  }
  const denoise = state.gpuPreview?.diagnosticsSnapshot?.().denoise;
  const longEdge = refinementProxyLongEdge();
  const geometry = geometrySignature();
  const source = gradeSourceIdentity(lane);
  const expectedIdentity = `${sessionId}:${lane}:${longEdge}:${geometry}:${source}`;
  const cachedMethod = state.gpuPreview?.denoiseSourceSelector?.controls?.method;
  if (!runtime.dirty && denoise?.cacheReady && cachedMethod === state.denoise.controls.method
    && (denoise.identity === expectedIdentity || state.gpuPreview.retargetPreparedDenoise?.(sessionId, lane, longEdge, geometry, source))) {
    state.gpuPreview.selectDenoiseSelectorSource(true);
    runtime.status = "ready";
    renderDenoiseControls();
    // Steve, Nov 25: keep the original on screen until the denoised picture
    // is ready; no soft whole-picture underlayer or quick pass in between.
    let rendered = await renderGpuDraft(lane, { longEdge, preservePicture: true });
    if (!isCurrent()) return;
    if (rendered === false && lane === state.currentView && !transientGpuRefusal() && !previewSourceCapacityRefused()) {
      if (!runtime.microBackup) denoiseRetryError(lane, "The GPU could not draw the denoised preview.");
      rendered = await renderPreviewForLane(lane, true, longEdge, { denoiseFallback: true });
    }
    if (isCurrent() && lane === state.currentView) {
      if (rendered) debounceOverlayAndScopes();
      else if (micro) restoreScopeFreshnessIfIdle();
    }
    renderDenoiseControls();
    return;
  }
  if (await afterCommit && isCurrent()) {
    await recalculateDenoise(lane, { operation: "enable_grain", action, preservePicture: true });
  }
}

// Bytes per pixel of the optional middle levels. Methods that keep the exact
// display lattice can still prewarm these levels without changing that lattice.
function grainZoomMethod(method = state.denoise?.controls?.method) {
  if (method === "clean_grain") return { bytesPerPixel: 16 };
  if (method === "high_iso") return { bytesPerPixel: 40, residentLevels: () =>
    state.gpuPreview?.residentGrainZoomEdges?.(state.session.session_id, highIsoSourceOptions()) };
  return null;
}

function grainZoomPolicy(lane) {
  const denoise = state.denoise;
  if (state.activeWorkflow !== "grade" || lane !== state.currentView
    || state.previewResolutionOverride !== false || state.zoomMode !== "custom"
    || state.zoomPercent <= (state.fitZoomPercent || 0) + 0.001 || !denoise?.enabled
    || state.denoiseRuntime?.[lane]?.showOriginal || !grainZoomMethod()
    || !gpuPreviewEligible(lane) || !gradeGrainGpuEnabled(lane)) return null;
  // A percentage just below 100 can round to the native integer lattice.
  return Math.round(displayedLongEdge("custom")) >= previewTargetLongEdge("full") ? "native" : "reduced";
}

function nativeDenoiseViewport(lane) {
  // Keep the original picture bounded at native zoom too. It can stay on
  // screen while Grain starts, without keeping a native-sized canvas alive.
  // Below 100%, display sizing can still choose the native processing step.
  // Micro computes the same native tiles, but only the visible ones need an
  // HDR presentation surface.
  const nativeMicro = state.denoise?.controls?.method === "micro_grain"
    && gradeGrainGpuEnabled(lane)
    && requiredProcessingLongEdge() === previewTargetLongEdge("full");
  return state.zoomMode === "custom" && (state.zoomPercent >= 100 || nativeMicro || grainZoomPolicy(lane))
    && (Boolean(state.denoise?.enabled) || (gradeGrainGpuPreferred(lane) && !nativeGeometryViewportActive(lane))
      || (state.activeWorkflow === "grade" && lane === state.currentView && Boolean(els.previewCanvas.hdrFrameRegion)
        && !els.previewCanvas.hdrFrameRegion.nativeGeometryViewport));
}

function gradeGrainGpuPreferred(lane) {
  if (state.activeWorkflow !== "grade" || state.renderingMode === "cpu" || !state.gpuPreview) return false;
  const method = state.denoise?.controls?.method;
  if (method === "high_iso") return !highIsoUnavailable(lane);
  if (method === "micro_grain") return HDRGrainRoute.gpuPreferred(method, state.gpuPreview, microGrainUnavailable(lane), state.denoiseRuntime[lane]?.microBackup);
  return HDRGrainRoute.gpuPreferred(method, state.gpuPreview);
}

function gradeGrainGpuEnabled(lane) {
  return Boolean(state.denoise?.enabled) && !state.denoiseRuntime[lane]?.showOriginal
    && gradeGrainGpuPreferred(lane);
}

function highIsoSourceOptions() {
  const source = state.editDocument?.source;
  const settings = source?.raw_import_settings;
  return {
    highIsoSourceKey: JSON.stringify([source?.fingerprint_sha256, highIsoSensorKey(settings)]),
    highIsoLensKey: JSON.stringify(settings?.lens),
    highIsoDimensions: { width: state.session.source.width, height: state.session.source.height,
      cleanFringes: state.denoise.controls.clean_fringes !== false,
      strongerHaloCleanup: state.denoise.controls.high_iso_stronger_halo_cleanup === true },
  };
}

let highIsoFitRefresh = null;

function queueHighIsoRecipeFit(lane) {
  const renderer = state.gpuPreview;
  const sessionId = state.session.session_id;
  const geometry = geometrySignature();
  const runtime = state.denoiseRuntime[lane];
  const { highIsoSourceKey, highIsoLensKey, highIsoDimensions: { cleanFringes, strongerHaloCleanup } } = highIsoSourceOptions();
  const key = JSON.stringify([sessionId, highIsoSourceKey]);
  const refresh = highIsoFitRefresh = { sessionId, lane, geometry, key, lens: highIsoLensKey, cleanFringes, strongerHaloCleanup };
  const current = () => activeHighIsoFitRefresh(lane) === refresh && state.gpuPreview === renderer
    && state.denoiseRuntime[lane] === runtime;
  const idle = () => current() && previewIdleNow() && !pendingCustomZoom()
    && !state.zoomRefinementTimer && !state.zoomRefinementInFlight
    && !runtime.dirty && !runtime.analysisInFlight && !runtime.preparationAfterCommit;
  const retry = () => window.setTimeout(prepare, 200);
  const prepare = async () => {
    if (!current()) return;
    const source = renderer.highIsoSource;
    const picture = source?.picture;
    if (!idle() || source?.key !== key || source.lensKey !== highIsoLensKey
        || !picture?.matchesRecipe(refresh.cleanFringes, refresh.strongerHaloCleanup)) {
      if (state.denoiseRuntime[lane]?.status !== "error") retry();
      return;
    }
    const edge = denoiseUnderlayerEdge();
    const size = gpuFrameSizeAt(edge);
    if (!size || Math.max(size.width, size.height) >= Math.max(picture.width, picture.height)) return;
    try {
      const needsCompanion = await picture.prepareFit(size.width, size.height, idle,
        edge === gradeFitProcessingEdge() ? () => grainZoomLevels(edge) : null);
      if (needsCompanion && current()) {
        retry();
        return;
      }
      // A mid-zoom already on screen can now adopt the resident level.
      // Don't leave its status waiting for a size that had no draw queued.
      if (idle() && state.acceptedPresentation?.processedLongEdge !== requiredProcessingLongEdge()) {
        scheduleZoomRefinement();
      }
      if (highIsoFitRefresh === refresh) highIsoFitRefresh = null;
    } catch (error) {
      // Foreground work takes precedence. A newer recipe or source simply
      // retires this request. An actual GPU refusal is not retried.
      if (error?.name === "AbortError" && current()) retry();
      else if (current()) console.warn("Could not prepare the High ISO zoom base in the background.", error);
    }
  };
  retry();
}

function activeHighIsoFitRefresh(lane) {
  const refresh = highIsoFitRefresh;
  if (!refresh || refresh.lane !== lane || state.currentView !== lane
      || state.session?.session_id !== refresh.sessionId || geometrySignature() !== refresh.geometry
      || !highIsoZoomActive(lane)) return null;
  const { highIsoSourceKey, highIsoLensKey, highIsoDimensions } = highIsoSourceOptions();
  return refresh.key === JSON.stringify([refresh.sessionId, highIsoSourceKey]) && refresh.lens === highIsoLensKey
    && refresh.cleanFringes === highIsoDimensions.cleanFringes
    && refresh.strongerHaloCleanup === highIsoDimensions.strongerHaloCleanup ? refresh : null;
}

function prepareSavedHighIso(lane) {
  if (!state.denoise?.enabled || state.denoise.controls.method !== "high_iso" || !gradeGrainGpuEnabled(lane)
      || !window.HDRHighIsoGrade) return;
  const renderer = state.gpuPreview;
  const sessionId = state.session?.session_id;
  const options = highIsoSourceOptions();
  const size = gpuFrameSizeAt(settledProxyLongEdge());
  const source = renderer.startHighIsoSource(sessionId,options);
  const current = () => state.session?.session_id === sessionId && renderer.highIsoSource === source;
  void source.promise.then(picture=>picture.warm(size?.width,size?.height,current)).catch(()=>{});
}

function gradeSourceIdentity(lane) {
  if (lane !== "sdr") return "source";
  return state.adjustments?.sdr?.use_authored_base !== false
    && state.editDocument?.source?.luminance?.sdr_rendition === "authored" ? "authored-sdr" : "generated-sdr";
}

function denoiseRetryError(lane, detail) {
  const runtime = state.denoiseRuntime[lane];
  runtime.dirty = true;
  runtime.status = "error";
  runtime.error = `${detail} Try Recalculate again.`;
  if (lane === state.currentView) renderDenoiseControls();
  return false;
}

function gradeGrainAction(lane, operation) {
  const session = state.session;
  const method = state.denoise?.controls?.method;
  if (!session || state.activeWorkflow !== "grade" || !state.denoise?.enabled
    || state.denoiseRuntime[lane]?.showOriginal || !(method?.endsWith("_grain") || method === "high_iso")) return null;
  return globalThis.HDRDiagnostics?.start("denoise", operation, { id: session.session_id, name: session.source?.filename },
    { lane, method, zoom_percent: state.zoomPercent });
}

async function recalculateDenoise(lane = state.currentView, options = {}) {
  const action = options.action ?? (options.logAction === false ? undefined
    : gradeGrainAction(lane, options.operation || "prepare_grain"));
  let ready = false, failed = false;
  try {
    const prepare = () => recalculateDenoiseForView(lane, { ...options, action });
    ready = lane === state.currentView && options.logAction !== false && window.HDRGradeForeground
      ? await window.HDRGradeForeground.run(prepare) : await prepare();
    return ready;
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    if (!options.action) action?.finish(failed ? "error" : ready ? "ready" : "stopped");
  }
}

async function recalculateDenoiseForView(lane, options) {
  const settings = state.denoise;
  if (!state.session || !settings.enabled || state.denoiseRuntime[lane]?.showOriginal) return false;
  const runtime = state.denoiseRuntime[lane];
  const sessionId = state.session.session_id;
  const sourceIdentity = gradeSourceIdentity(lane);
  const method = settings.controls.method;
  const workflow = state.activeWorkflow;
  const renderingMode = state.renderingMode;
  const current = () => state.session?.session_id === sessionId && state.denoiseRuntime[lane] === runtime
    && settings.enabled && !runtime.showOriginal && settings.controls.method === method
    && state.activeWorkflow === workflow && state.renderingMode === renderingMode && gradeSourceIdentity(lane) === sourceIdentity;
  const renderFallback = async (edge) => {
    const generation = runtime.generation;
    const rendered = await renderPreviewForLane(lane, true, edge, { denoiseFallback: true });
    if (!current() || generation !== runtime.generation || lane !== state.currentView) return;
    if (rendered) debounceOverlayAndScopes();
    else restoreScopeFreshnessIfIdle();
    return rendered;
  };
  const afterCommit = runtime.preparationAfterCommit;
  if (afterCommit && !(options.force && runtime.saveFailed)) {
    const generation = runtime.generation;
    if (!await afterCommit || !current() || runtime.generation !== generation) return false;
  }
  if (options.force && runtime.saveFailed) {
    const generation = ++runtime.generation;
    runtime.status = "recalculating";
    renderDenoiseControls();
    const saved = await persistDenoiseSettings().catch(() => false);
    if (generation !== runtime.generation) return false;
    if (!current()) {
      if (state.denoiseRuntime[lane] === runtime) restoreDenoiseStatus(lane);
      return false;
    }
    runtime.saveFailed = !saved;
    if (!saved) return denoiseRetryError(lane, "Denoise settings could not be saved.");
  }
  if (method === "high_iso" && highIsoUnavailable(lane)) {
    if (lane === state.currentView) renderDenoiseControls();
    return false;
  }
  if (renderingMode === "cpu") {
    if (!current() || options.renderAfter === false || lane !== state.currentView) return false;
    const generation = runtime.generation;
    runtime.analysisController?.abort();
    runtime.status = options.force ? "recalculating" : "preparing";
    runtime.error = "";
    renderDenoiseControls();
    let rendered = false;
    try {
      rendered = await renderFallback(options.longEdge || refinementProxyLongEdge());
      return Boolean(rendered);
    } finally {
      if (current() && generation === runtime.generation) {
        runtime.dirty = !rendered;
        restoreDenoiseStatus(lane);
      }
    }
  }
  if (!state.gpuPreview?.available) {
    if (settings.controls.method === "micro_grain" && !microGrainUnavailable(lane)) {
      const renderer = state.gpuPreview;
      const reason = renderer?.deviceLost ? "device_lost" : "gpu_unavailable";
      const key = renderer?.deviceLost && renderer.grainSourceKey(sessionId, geometrySignature(), sourceIdentity,
        state.repairSourceGeneration || 0, method);
      const error = Object.assign(new Error("The GPU is unavailable."), { grainReason: reason, grainSourceKey: key });
      if (key && !renderer.grainFailures.get(key)) renderer.noteGrainFailure(key, error, options.action);
      renderer?.grainEvent?.("grain_route", "cpu", reason, options.action);
      useMicroGrainCpu(lane, error, options.action);
    } else {
      denoiseRetryError(lane, "The GPU is unavailable.");
    }
    if (options.renderAfter !== false && lane === state.currentView) {
      await renderFallback(options.longEdge || refinementProxyLongEdge());
    }
    return false;
  }
  if (method === "micro_grain") clearStaleMicroGrainBackup(lane, sessionId, geometrySignature(), sourceIdentity);
  if (method === "micro_grain" && runtime.microBackup && runtime.microBackup.key
    && state.gpuPreview.grainFailureCanRun(runtime.microBackup.key)) {
    runtime.microBackup = null;
    runtime.dirty = true;
  }
  if (method === "micro_grain" && runtime.microBackup) {
    state.gpuPreview.grainEvent?.("grain_gpu_skipped", "cpu", "prior_failure_latched", options.action,
      { prior_reason: runtime.microBackup.reason });
    useMicroGrainCpu(lane, null, options.action);
    if (options.renderAfter !== false && lane === state.currentView) {
      await renderFallback(options.longEdge || refinementProxyLongEdge());
    }
    return false;
  }
  const pixels = sourceIdentity === "authored-sdr" ? "authoredSdr" : "scene";
  // Recalculate replaces preparation for these pixels. Both generated
  // renditions can use the new result, including after a switch of lane.
  if (state.denoiseGrainRefresh?.sessionId !== sessionId) {
    state.denoiseGrainRefresh = { sessionId, scene: 0, authoredSdr: 0 };
  }
  const refreshes = state.denoiseGrainRefresh;
  if (options.force && settings.controls.method !== "standard") refreshes[pixels]++;
  const refresh = refreshes[pixels];
  const longEdge = options.longEdge || refinementProxyLongEdge();
  const { color_splotches, ...preparationControls } = settings.controls;
  const nativePreparation = preparationControls.amount
    && (preparationControls.luminance || preparationControls.color_noise)
    && preparationControls.method === "clean_grain";
  const key = JSON.stringify([
    sessionId, lane, nativePreparation ? "native" : longEdge, geometrySignature(),
    pixels, state.repairSourceGeneration || 0, settings.analysis, refresh,
    settings.controls.method === "standard" ? "standard" : [gradeGrainGpuEnabled(lane), preparationControls],
  ]);
  // Pan, enable and the first edit can all ask for the same setup. Sharing it
  // keeps them from repeatedly replacing the selector and measuring again.
  let pending = runtime.analysisInFlight;
  if (pending?.key !== key) {
    const promise = recalculateDenoiseAnalysis(lane, { longEdge, refresh, action: options.action });
    pending = { key, promise, generation: runtime.generation };
    runtime.analysisInFlight = pending;
  }
  let ready;
  try {
    ready = await pending.promise;
  } finally {
    if (runtime.analysisInFlight === pending) runtime.analysisInFlight = null;
  }
  if (!current() || pending.generation !== runtime.generation) return false;
  if (!ready) {
    if (options.renderAfter !== false && lane === state.currentView && (runtime.status === "error" || runtime.microBackup)) {
      await renderFallback(longEdge);
    } else if (options.renderAfter !== false && lane === state.currentView) {
      restoreScopeFreshnessIfIdle();
    }
    return false;
  }
  if (options.renderAfter !== false) {
    // A recipe checkbox can finish saving after navigation has moved on.
    const currentEdge = nativePreparation || method === "high_iso" ? refinementProxyLongEdge() : longEdge;
    state.gpuPreview.retargetPreparedDenoise?.(state.session.session_id, lane, currentEdge,
      geometrySignature(), sourceIdentity);
    const rendered = await renderGpuDraft(lane, {
      longEdge: currentEdge, action: options.action, preservePicture: Boolean(options.preservePicture),
      reason: nativePreparation && nativeDenoiseViewport(lane) && options.operation === "release_grain_control"
        ? "grade-grain-native-control" : undefined,
    });
    if (!current() || pending.generation !== runtime.generation) return false;
    if (rendered === false && lane === state.currentView && !transientGpuRefusal() && !previewSourceCapacityRefused()) {
      if (!runtime.microBackup) denoiseRetryError(lane, "The GPU could not draw the denoised preview.");
      await renderFallback(currentEdge);
      return false;
    }
    if (lane === state.currentView) {
      if (rendered) debounceOverlayAndScopes();
      else restoreScopeFreshnessIfIdle();
    }
  }
  return true;
}

async function recalculateDenoiseAnalysis(lane = state.currentView, options = {}) {
  const settings = state.denoise;
  if (!state.session || !settings.enabled || state.denoiseRuntime[lane]?.showOriginal
    || state.renderingMode === "cpu" || !state.gpuPreview?.available) return false;
  const sessionId = state.session.session_id;
  const runtime = state.denoiseRuntime[lane];
  const generation = ++runtime.generation;
  const sourceIdentity = gradeSourceIdentity(lane);
  const geometry = geometrySignature();
  const workflow = state.activeWorkflow;
  const method = settings.controls.method;
  const gradeGpuGrain = gradeGrainGpuEnabled(lane);
  const controller = new AbortController();
  runtime.analysisController?.abort();
  runtime.analysisController = controller;
  const ownsStatus = () => state.session?.session_id === sessionId
    && state.denoiseRuntime[lane] === runtime && generation === runtime.generation;
  const current = () => ownsStatus() && !controller.signal.aborted
    && settings.enabled && !runtime.showOriginal && settings.controls.method === method
    && state.activeWorkflow === workflow && state.renderingMode !== "cpu" && gradeSourceIdentity(lane) === sourceIdentity
    && geometrySignature() === geometry;
  const cacheReady = state.gpuPreview.diagnosticsSnapshot().denoise.cacheReady;
  if (!cacheReady) runtime.dirty = true;
  runtime.status = cacheReady ? "recalculating" : "preparing";
  runtime.error = "";
  if (lane === state.currentView) renderDenoiseControls();
  if (gradeGpuGrain && lane === state.currentView && nativeDenoiseViewport(lane)) {
    state.panSourceController?.abort();
  }
  try {
    while (current()) {
      const revision = state.editRevision;
      const isCurrent = () => current() && state.editRevision === revision;
      let ready;
      try {
        ready = await state.gpuPreview.analyzeDenoiseProxy(
          sessionId, lane, structuredClone(state.adjustments),
          options.longEdge || refinementProxyLongEdge(), revision, sourceIdentity,
          denoiseRendererControls(settings.controls), options.refresh ?? 0,
          Math.max(256, state.session.source?.width || 0, state.session.source?.height || 0),
          { signal: controller.signal, isCurrent, gradeGpuGrain, repairGeneration: state.repairSourceGeneration || 0,
            action: options.action, onCpuWork: run => trackGrainCpuWork(lane, method, run),
            ...(method === "high_iso" ? highIsoSourceOptions() : {}) },
        );
      } catch (error) {
        if (!current()) return false;
        if (state.editRevision !== revision) continue;
        if (error?.name === "AbortError" || error?.status === 409) {
          // The backend can reject the old revision before its new revision
          // reaches the browser in the outstanding edit acknowledgement.
          await state.editCommandQueue?.catch(() => false);
          if (current() && state.editRevision !== revision) continue;
          return false;
        }
        if (method === "micro_grain") {
          state.gpuPreview.grainEvent?.("grain_route", "cpu", globalThis.HDRGrainRoute?.failureReason(error), options.action, { lane, method });
          useMicroGrainCpu(lane, error, options.action);
          return false;
        }
        state.gpuPreview.grainEvent?.("grain_preparation_failed", "refused", globalThis.HDRGrainRoute?.failureReason(error), options.action,
          { level: "error", lane, method });
        if (method === "high_iso" && latchHighIsoUnavailable(error)) return false;
        console.warn("Denoise analysis failed.", error);
        return denoiseRetryError(lane, error?.message || error?.detail || "Denoise analysis failed.");
      }
      if (!current()) return false;
      if (state.editRevision !== revision) continue;
      if (!ready) return false;
      runtime.dirty = false;
      restoreDenoiseStatus(lane);
      return true;
    }
    return false;
  } finally {
    if (ownsStatus()) {
      runtime.analysisController = null;
      if (["preparing", "recalculating"].includes(runtime.status)) restoreDenoiseStatus(lane);
    }
  }
}

const CLEAN_GRAIN_FIT_SLIDERS = new Set(["amount", "luminance", "detail_recovery", "fine_noise", "medium_noise"]);

function gradeFineGrainFitRequest(lane) {
  const sessionId = state.session.session_id;
  const sourceIdentity = gradeSourceIdentity(lane);
  const refresh = state.denoiseGrainRefresh?.sessionId === sessionId
    ? state.denoiseGrainRefresh[sourceIdentity === "authored-sdr" ? "authoredSdr" : "scene"] : 0;
  const { width, height } = state.session.source;
  return { sessionId, lane, sourceIdentity, refresh, geometrySignature: geometrySignature(),
    native: Math.max(256, width, height), repairGeneration: state.repairSourceGeneration || 0,
    editRevision: state.editRevision, controls: denoiseRendererControls(state.denoise.controls) };
}

function flushDeferredDenoisePersist() {
  const entry = state.deferredDenoisePersist;
  if (!entry) return null;
  state.deferredDenoisePersist = null;
  return entry.run();
}
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("pagehide", () => { flushDeferredDenoisePersist(); });
}

function clearGradeFineGrainWarmupTimer() {
  if (state.cleanGrainFitWarmupTimer != null) window.clearTimeout(state.cleanGrainFitWarmupTimer);
  state.cleanGrainFitWarmupTimer = null;
}

function scheduleGradeFineGrainWarmup(key, lane) {
  const renderer = state.gpuPreview;
  if (!CLEAN_GRAIN_FIT_SLIDERS.has(key) || !state.previewScheduler?.interacting
      || !renderer?.warmGradeFineGrainFit || !state.session?.source
      || state.denoise.controls.method !== "clean_grain" || !liveGradeGrainSelected(lane)) return;
  const request = gradeFineGrainFitRequest(lane);
  const { controls } = request;
  if (!(controls.amount > 0 && (controls.luminance > 0 || controls.colorNoise > 0))) return;
  state.cleanGrainFitDragLane = lane;
  const runtime = state.denoiseRuntime[lane];
  const current = () => state.session?.session_id === request.sessionId
    && state.gpuPreview === renderer && state.currentView === lane && state.activeWorkflow === "grade"
    && runtime === state.denoiseRuntime[lane] && liveGradeGrainSelected(lane)
    && state.editRevision === request.editRevision && !geometryDraftActive()
    && geometrySignature() === request.geometrySignature
    && gradeSourceIdentity(lane) === request.sourceIdentity
    && (state.repairSourceGeneration || 0) === request.repairGeneration;
  state.cleanGrainFitWarmupTimer = window.setTimeout(() => {
    state.cleanGrainFitWarmupTimer = null;
    if (current() && state.previewScheduler?.interacting) renderer.warmGradeFineGrainFit(request, current);
  }, 225);
}

function endDenoiseSliderGesture(cancelled) {
  state.cleanGrainFitDragLane = null;
  clearGradeFineGrainWarmupTimer();
  if (cancelled) state.gpuPreview?.cancelGradeFineGrainWarmup?.();
}

function cancelGradeDenoiseSliderWork() {
  endDenoiseSliderGesture(true);
}

async function updateLiveDenoiseControl(key, value) {
  const lane = state.currentView;
  const settings = state.denoise;
  const runtime = state.denoiseRuntime[lane];
  clearGradeFineGrainWarmupTimer();
  state.gpuPreview?.cancelGradeFineGrainWarmup?.();
  const max = key === "high_iso_luminance" || key === "high_iso_color" ? 2 : 1;
  const next = clamp(value, 0, max);
  if (settings.controls.method === "micro_grain" && key.startsWith("micro_") && settings.controls[key] === next) return;
  settings.controls[key] = next;
  if (state.acceptedPresentation?.gradeKey) retireStaleGradeExactLabel(lane);
  if (key === "color_splotches" && next > 0 && settings.controls.clean_splotches === false) {
    // The prepared picture has no splotch pass yet; release prepares it.
    settings.controls.clean_splotches = true;
    runtime.splotchesTurnedOn = true;
    return renderDenoiseControls();
  }
  renderDenoiseControls();
  if (runtime.splotchesTurnedOn && key === "color_splotches") return;
  if (key === "grain_evenness" && !liveGrainSelector(key, lane)) return;
  if (!settings.enabled || runtime.status !== "ready" || runtime.showOriginal || state.renderingMode === "cpu") return;
  // Keyboard and typed values can submit a visible draw without pointerdown.
  if (!state.previewScheduler?.interacting) yieldGradeMeasurementsForEdit();
  scheduleGradeFineGrainWarmup(key, lane);
  // Section 5.6: reconstruction is coalesced to one in-flight run plus one
  // latest pending state, so dragging a control costs runs rather than input
  // events and the last value is the one that lands.
  await denoiseInputQueue().submit({
    lane,
    sessionId: state.session?.session_id,
    generation: runtime.generation,
    controls: denoiseRendererControls(settings.controls),
    liveGrainControl: liveGrainControl(key, lane) ? key : null,
  });
}

function liveGradeGrainSelected(lane) {
  const selector = state.gpuPreview?.denoiseSourceSelector;
  return gradeGrainGpuEnabled(lane) && selector?.cache?.grain?.gpu && selector.selected === "resolved"
    && selector.controls?.method === state.denoise.controls.method
    && (state.denoise.controls.method !== "high_iso"
      || selector.cache.grain.highIso?.matchesRecipe(state.denoise.controls.clean_fringes !== false,
        state.denoise.controls.high_iso_stronger_halo_cleanup === true))
    && selector.cache.preparedFrame === JSON.stringify([state.session?.session_id, lane, geometrySignature(), gradeSourceIdentity(lane)]);
}

function liveGrainSelector(key, lane) {
  if (state.renderingMode === "cpu") return false;
  if (liveGradeGrainSelected(lane)) return true;
  const selector = state.gpuPreview?.denoiseSourceSelector;
  return key === "grain_evenness" && selector?.cache?.grain?.token && !selector.cache.grain.stale
    && selector.selected === "resolved"
    && selector.controls?.method === "clean_grain" && state.denoise.controls.method === "clean_grain"
    && selector.cache.preparedFrame === JSON.stringify([state.session?.session_id, lane, geometrySignature(), gradeSourceIdentity(lane)]);
}

function liveGrainControl(key, lane) {
  if (state.denoise.controls.method === "micro_grain") return key.startsWith("micro_");
  if (state.denoise.controls.method === "high_iso") {
    return key.startsWith("high_iso_") && key !== "high_iso_stronger_halo_cleanup";
  }
  return key === "grain_evenness" || (state.denoise.controls.method === "clean_grain"
    && (key === "color_splotches" || key === "splotch_size"));
}

async function commitDenoiseControl(key, value) {
  const lane = state.currentView;
  const settings = state.denoise;
  const runtime = state.denoiseRuntime[lane];
  const sessionId = state.session?.session_id;
  if (!sessionId) return;
  if (key === "method" && value === settings.controls.method) return;
  if (key === "method" || key === "clean_splotches") globalThis.cancelGradeDenoiseSliderWork?.();
  if (key === "color_splotches" && (runtime.splotchesTurnedOn
    || (value > 0 && settings.controls.clean_splotches === false))) {
    runtime.splotchesTurnedOn = false;
    if (value !== undefined) settings.controls.color_splotches = value;
    settings.controls.clean_splotches = false;
    return commitDenoiseControl("clean_splotches", true);
  }
  const previous = settings.controls[key];
  if (value !== undefined) settings.controls[key] = value;
  if (key === "method") {
    runtime.microBackup = null;
    runtime.showOriginal = !settings.enabled;
    state.gpuPreview?.cancelDenoiseProcessing?.({ selectOriginal: false, replaceMethod: true });
  }
  if (key.startsWith("micro_") && runtime.microBackup && settings.enabled && state.renderingMode !== "cpu") {
    invalidateDenoisePreparation(lane);
    const generation = runtime.generation;
    markScopeUpdating();
    const saved = await deferDenoisePreparation(runtime, persistDenoiseSettings().catch(() => false));
    if (state.denoiseRuntime[lane] !== runtime || runtime.generation !== generation) return;
    runtime.saveFailed = !saved;
    if (!saved) {
      restoreScopeFreshnessIfIdle();
      return denoiseRetryError(lane, "Denoise settings could not be saved.");
    }
    useMicroGrainCpu(lane);
    if (lane === state.currentView) {
      invalidatePreview(lane, { markDirty: false });
      const rendered = await renderPreviewForLane(lane, true, refinementProxyLongEdge(), { denoiseFallback: true });
      if (state.denoiseRuntime[lane] === runtime && runtime.generation === generation
        && lane === state.currentView) {
        if (rendered) debounceOverlayAndScopes();
        else restoreScopeFreshnessIfIdle();
      }
    }
    return;
  }
  const needsGrainFit = key === "grain_evenness" && settings.controls.luminance > 0 && settings.controls.grain_evenness > 0
    && state.gpuPreview?.denoiseSourceSelector?.cache?.grain?.fit === null;
  if (!needsGrainFit && runtime.status === "ready" && liveGrainControl(key, lane) && liveGrainSelector(key, lane)) {
    const generation = runtime.generation;
    const saved = await persistDenoiseSettings().catch(() => false);
    if (state.session?.session_id !== sessionId || state.denoiseRuntime[lane] !== runtime
      || runtime.generation !== generation || !settings.enabled) return;
    runtime.saveFailed = !saved;
    if (!saved) return denoiseRetryError(lane, "Denoise settings could not be saved.");
    const controls = denoiseRendererControls(settings.controls);
    const current = state.gpuPreview.denoiseSourceSelector?.controls;
    if (!current) return;
    const viewport = nativeDenoiseViewport(lane);
    if (controls.method === "high_iso") {
      const accepted = state.acceptedPresentation;
      if (accepted?.exact && accepted.lane === lane && accepted.gradeKey === currentWholeFrameKey(lane)
          && accepted.schedulerTier === "settled" && accepted.grainRoute?.method === "high_iso"
          && Object.entries(controls).every(([name, value]) => current[name] === value)) {
        debounceOverlayAndScopes();
        return;
      }
      await denoiseInputQueue().submit({ lane, sessionId, generation: runtime.generation,
        controls, liveGrainControl: key, wholeFrame: true });
      return;
    }
    if (controls.method === "micro_grain") {
      const bounded = viewport || gradeDisplayViewportActive();
      if (bounded && !runtime.microUpdating && state.acceptedPresentation?.exact
        && controls.microLuminance === current.microLuminance && controls.microColor === current.microColor
        && controls.microDetail === current.microDetail) return;
      await denoiseInputQueue().submit({ lane, sessionId, generation: runtime.generation,
        controls, liveGrainControl: key, wholeFrame: true });
      return;
    }
    const exactBlend = (key === "color_splotches" || key === "grain_evenness")
      && state.gpuPreview.hasReducedCleanGrain();
    const settledExact = state.acceptedPresentation?.exact
      && state.acceptedPresentation.lane === lane
      && state.acceptedPresentation.schedulerTier === "settled"
      && state.acceptedPresentation.generation === state.previewGeneration[lane];
    if ((!viewport && !exactBlend) || !settledExact || controls.grainEvenness !== current.grainEvenness
      || controls.colorSplotches !== current.colorSplotches || controls.splotchSize !== current.splotchSize) {
      const render = { lane, sessionId, generation: runtime.generation, controls, liveGrainControl: key };
      const queue = denoiseInputQueue();
      if (!viewport && key === "splotch_size") {
        await queue.submit({ ...render, provisional: true });
        // Let the quick picture reach the screen before the exact draw takes over.
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (settings.controls.splotch_size !== controls.splotchSize) return;
      }
      await queue.submit({ ...render, wholeFrame: true });
    } else if (lane === state.currentView) {
      debounceOverlayAndScopes();
    }
    return;
  }
  if (!settings.enabled && key !== "method") {
    if (settings.controls[key] !== previous && key !== "color_splotches") runtime.dirty = true;
    return persistDenoiseSettings();
  }
  const needsPreparation = state.renderingMode === "cpu" || key === "method" || runtime.status !== "ready"
    || (settings.controls.method !== "standard" && key !== "color_splotches");
  if (!needsPreparation) {
    const saved = await persistDenoiseSettings().catch(() => false);
    // The prepared CPU correction already contains the two blend endpoints.
    if (saved && key === "color_splotches" && settings.enabled && lane === state.currentView
      && state.denoiseRuntime[lane] === runtime) {
      invalidatePreview(lane, { markDirty: false });
      await renderGpuDraft(lane, { longEdge: refinementProxyLongEdge() });
    }
    return saved;
  }
  const releaseValue = settings.controls[key];
  const warmed = state.renderingMode !== "cpu" && state.gpuPreview?.pendingGradeFineGrainFit && state.session.source && CLEAN_GRAIN_FIT_SLIDERS.has(key)
    ? state.gpuPreview.pendingGradeFineGrainFit(gradeFineGrainFitRequest(lane)) : null;
  const highIsoRecipeEdit = settings.controls.method === "high_iso"
    && (key === "high_iso_stronger_halo_cleanup" || key === "clean_fringes");
  const highIsoMethodChange = key === "method" && (previous === "high_iso" || settings.controls.method === "high_iso");
  if ((highIsoRecipeEdit || highIsoMethodChange && state.zoomMode === "custom")
      && settings.controls.method === "high_iso" && gradeGrainGpuEnabled(lane)) queueHighIsoRecipeFit(lane);
  invalidateDenoisePreparation(lane, { dirty: true });
  const generation = runtime.generation;
  invalidatePreview(lane, { markDirty: false });
  const stillCurrent = () => state.session?.session_id === sessionId && state.denoiseRuntime[lane] === runtime
    && runtime.generation === generation && (!warmed || settings.controls[key] === releaseValue);
  if (state.deferredDenoisePersist) {
    state.deferredDenoisePersist.replaced = true;
    state.deferredDenoisePersist = null;
  }
  // Keep the acknowledged source revision stable until the matching warm
  // strips finish. Otherwise saving the slider can invalidate their HTTP
  // requests and turn the release into a second cold calibration. Flush
  // before a session switch or unload so the released value is never lost.
  let savePromise = null;
  const deferred = warmed ? {
    replaced: false,
    run() {
      if (this.replaced || state.session?.session_id !== sessionId) return Promise.resolve(false);
      if (!savePromise) {
        if (state.deferredDenoisePersist === this) state.deferredDenoisePersist = null;
        savePromise = persistDenoiseSettings().catch(() => false);
      }
      return savePromise;
    },
  } : null;
  if (deferred) state.deferredDenoisePersist = deferred;
  const saving = (warmed ? warmed.then(() => stillCurrent() && deferred.run())
    : persistDenoiseSettings()).catch(() => false);
  if (settings.enabled) {
    runtime.status = "recalculating";
    renderDenoiseControls();
    await deferDenoisePreparation(runtime, saving);
  }
  const saved = await saving;
  if (!stillCurrent()) return;
  runtime.saveFailed = !saved;
  if (!settings.enabled) return;
  if (!saved) return denoiseRetryError(lane, "Denoise settings could not be saved.");
  await recalculateDenoise(lane, {
    operation: key === "method" ? "choose_grain_method" : "release_grain_control",
    preservePicture: highIsoRecipeEdit || highIsoMethodChange,
  });
}

/** The renderer's names for a lane's live denoise controls. */
function denoiseRendererControls(controls) {
  return {
    amount: controls.amount,
    luminance: controls.luminance,
    colorNoise: controls.color_noise,
    detailRecovery: controls.detail_recovery,
    finestNoise: controls.finest_noise ?? 0.5,
    fineNoise: controls.fine_noise ?? 0.5,
    mediumNoise: controls.medium_noise ?? 0.5,
    coarseNoise: controls.coarse_noise ?? 0.5,
    method: controls.method,
    grainEvenness: controls.grain_evenness,
    cleanSplotches: controls.clean_splotches !== false,
    cleanFringes: controls.clean_fringes !== false,
    ...(controls.method === "clean_grain" ? {
      guardedFringes: controls.clean_fringes !== false && controls.stronger_fringe_repair === true,
      strongerMottleRemoval: controls.stronger_mottle_removal !== false,
    } : {}),
    protectColorEdges: controls.protect_color_edges === true,
    colorSplotches: controls.clean_splotches === false ? 0 : controls.color_splotches,
    splotchSize: controls.splotch_size,
    ...(controls.method === "micro_grain" ? { microLuminance: controls.micro_luminance,
      microColor: controls.micro_color, microDetail: controls.micro_detail } : {}),
    ...(controls.method === "high_iso" ? { highIsoLuminance: controls.high_iso_luminance, highIsoColor: controls.high_iso_color,
      highIsoGrain: controls.high_iso_grain, highIsoShadowColor: controls.high_iso_shadow_color,
      highIsoStrongerHaloCleanup: controls.high_iso_stronger_halo_cleanup === true } : {}),
  };
}

// Frames a Denoise drag may start per second: the drag cap every other slider
// has (HDRPreviewScheduler maxInteractiveFps).
const DENOISE_DRAG_MAX_FPS = 60;

// Margin, in source pixels, reconstructed around the visible area during a
// drag, so filters that sample neighbours near the viewer edge see denoised
// pixels. Also the grid the region is snapped to (a wavelet tile must start
// on its own grid).
const LIVE_DENOISE_REGION_MARGIN = 64;

/**
 * The part of the denoise frame on screen, or null when that is the whole
 * frame or cannot be mapped (any crop, rotation or perspective moves the
 * output away from the source grid, so those keep whole-frame work).
 */
function liveDenoiseRegion() {
  const source = state.gpuPreview?.denoiseSourceSelector?.original;
  if (!source?.width || !source?.height || !geometryTransformIsNeutral()) return null;
  const visible = visibleOutputRect(source.width, source.height);
  if (!visible) return null;
  const grid = LIVE_DENOISE_REGION_MARGIN;
  const x = Math.max(0, Math.floor((visible.x - grid) / grid) * grid);
  const y = Math.max(0, Math.floor((visible.y - grid) / grid) * grid);
  return {
    x,
    y,
    width: Math.min(source.width, visible.x + visible.width + grid) - x,
    height: Math.min(source.height, visible.y + visible.height + grid) - y,
  };
}

async function runLiveDenoise({ lane, sessionId, generation, controls, wholeFrame = false, liveGrainControl = null, provisional = false }) {
  const isCurrent = () => sessionId === state.session?.session_id
    && generation === state.denoiseRuntime[lane]?.generation && state.denoise?.enabled
    && !state.denoiseRuntime[lane]?.showOriginal
    && (controls.method !== "micro_grain" || microGrainControlsMatch(lane, controls));
  if (!isCurrent()) return;
  if (controls.method === "micro_grain" && state.denoiseRuntime[lane].microBackup) {
    invalidatePreview(lane, { markDirty: false });
    const rendered = await renderPreviewForLane(lane, true, refinementProxyLongEdge(), { denoiseFallback: true, showProgress: false });
    if (rendered && isCurrent() && lane === state.currentView) debounceOverlayAndScopes();
    return;
  }
  const viewport = nativeDenoiseViewport(lane);
  const interacting = !wholeFrame && Boolean(state.previewScheduler?.interacting);
  if (liveGrainControl === "grain_evenness" && controls.luminance > 0 && controls.grainEvenness > 0
    && state.gpuPreview?.denoiseSourceSelector?.cache?.grain?.fit === null) return;
  if (liveGrainControl && lane === state.currentView && liveGrainSelector(liveGrainControl, lane)
    && (viewport || wholeFrame || controls.method === "clean_grain" || controls.method === "micro_grain" || controls.method === "high_iso")) {
    if (liveGrainControl === "splotch_size" && controls.method === "clean_grain") {
      try {
        if (!await state.gpuPreview.ensureSplitCleanGrainCapacity(controls, isCurrent)) return;
      } catch (error) {
        if (!isCurrent()) return;
        // A failed admission belongs to the normal Grain retry/fallback
        // route, not to the slider's provisional render.
        if (!provisional) await recalculateDenoise(lane, { force: true, operation: "release_grain_control" });
        return;
      }
    }
    state.gpuPreview.setDenoiseControls(controls);
    invalidatePreview(lane, { markDirty: false });
    const clean = controls.method === "clean_grain";
    // Native sliders need the coordinator's paced interactive snapshot too:
    // an exact-tier request is cancelled by every newer pointer value.
    const highIso = controls.method === "high_iso";
    const live = (provisional || interacting) && (clean || highIso || !viewport);
    const displayGrain = (highIso || controls.method === "micro_grain") && gradeDisplayViewportActive();
    const rendered = await renderGpuDraft(lane, { longEdge: refinementProxyLongEdge(), viewport: viewport || Boolean(displayGrain),
      tier: live ? "interactive" : "settled",
      reason: viewport && (clean || highIso) ? liveGrainControl === "grain_evenness"
        ? "grade-grain-evenness" : "grade-grain-native-control" : "grade-grain-control" });
    if (!rendered && isCurrent() && controls.method === "micro_grain" && state.denoiseRuntime[lane].microBackup) {
      await renderPreviewForLane(lane, true, refinementProxyLongEdge(), { denoiseFallback: true, showProgress: false });
    }
    if (isCurrent() && (!interacting || !(clean || highIso))) debounceOverlayAndScopes();
    return;
  }
  const startedAt = performance.now();
  // NEXT-01 #4. During a drag only what is on screen is reconstructed: a
  // tiled render (Full, or zoomed in) reconstructs each tile it draws itself,
  // and a whole-frame render zoomed in needs only the visible region. At 200%
  // on a 42 MP frame the whole-frame reconstruction took ~145 ms a step. The
  // rest of the frame is brought up to date once, on release (wholeFrame).
  const region = interacting ? liveDenoiseRegion() : null;
  if (interacting && interactiveDraftGuaranteedTiled(lane) && state.gpuPreview?.setDenoiseControls?.(controls)) {
    state.denoiseWholeFrameStale = { lane, sessionId, generation, controls };
  } else {
    const ready = await state.gpuPreview?.resolveDenoiseProxy?.(controls, region ? { region } : {});
    if (!ready || !isCurrent()) return;
    state.denoiseWholeFrameStale = region ? { lane, sessionId, generation, controls } : null;
  }
  if (!isCurrent() || lane !== state.currentView) return;
  if (interacting) {
    // NEXT-01 #4. During a drag the picture is drawn by the ordinary drag
    // path, so a Denoise drag gets what every other slider has: the 60 fps
    // cap, one frame on the GPU at a time, throttled scopes and the settled
    // pass on release. Drawing a settled frame per reconstruction here, back
    // to back, ran above the cap with frames queued on the GPU and cost 60%
    // more card power than an Exposure drag at Fit.
    invalidatePreview(lane, { markDirty: false });
    debouncePreview(lane);
    // The next reconstruction waits for this one to leave the GPU and for the
    // frame interval, so reconstructions cannot outrun the drawing.
    await state.gpuPreview?.waitForSubmittedWork?.();
    const remaining = 1000 / DENOISE_DRAG_MAX_FPS - (performance.now() - startedAt);
    if (remaining > 0) await new Promise((resolve) => window.setTimeout(resolve, remaining));
    return;
  }
  await renderGpuDraft(lane, { longEdge: refinementProxyLongEdge() });
  if (!isCurrent()) return;
  debounceOverlayAndScopes();
}

async function runDenoiseInput(request) {
  if (request.controls.method !== "micro_grain") return runLiveDenoise(request);
  const runtime = state.denoiseRuntime[request.lane];
  if (request.sessionId !== state.session?.session_id || request.generation !== runtime.generation) return;
  runtime.microUpdating = true;
  if (request.lane === state.currentView) renderDenoiseControls();
  try {
    await runLiveDenoise(request);
  } finally {
    runtime.microUpdating = false;
    if (request.lane === state.currentView && runtime === state.denoiseRuntime[request.lane]) renderDenoiseControls();
  }
}

function denoiseInputQueue() {
  if (!state.denoiseInputQueue) {
    const Queue = window.HDRLatestWorkQueue;
    state.denoiseInputQueue = Queue
      ? new Queue(runDenoiseInput, { onError: (error) => console.warn("Live denoise reconstruction failed.", error) })
      : null;
  }
  return state.denoiseInputQueue || { submit: runDenoiseInput, stats: null };
}

