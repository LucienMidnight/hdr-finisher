(() => {
  let requestGeneration = 0;
  let artifactDirty = true;
  let artifactFinishingKey = null;
  let buildingFinishingKey = null;
  let referenceGeneration = 0;
  let referenceLoading = false;
  let referenceError = "";
  const references = new Map();
  let buildPreparation = null;
  const canForceSdr = globalThis.CSS?.supports("dynamic-range-limit", "standard") === true;
  let phase = "idle";
  let errorMessage = "";
  let reviewSuggestion = "";
  let autoFallbackNotice = false;
  let buildStage = null;

  // The build reports stages but not how much encoding work remains.
  const PROOF_BUILD_STAGES = {
    encoding: () => `Encoding ${proofFormatLabel()} delivery bytes…`,
    reusing: () => `Reusing the encoded ${proofFormatLabel()} artifact…`,
    decoding: () => "Decoding the proof preview…",
    presenting: () => "Presenting the proof…",
  };

  bindProofEvents();
  window.HDRProofing = {
    invalidate: invalidateProof,
    reset: resetProof,
    settled: proofPreviewSettled,
    syncLane: renderProofUi,
    render: renderProofUi,
    reviewExportFormat,
  };
  refreshDisplayTelemetry().catch(() => null).finally(renderProofUi);
  renderProofUi();

  function bindProofEvents() {
    els.chromeProofToggle.addEventListener("click", toggleProof);
    els.chromeProofWatermarkToggle.addEventListener("change", () => {
      state.proofWatermarkEnabled = els.chromeProofWatermarkToggle.checked;
      syncProofPresentation();
    });
    els.chromeProofRefresh.addEventListener("click", buildProofOnDemand);
    els.openProofExternal?.addEventListener("click", openProofExternally);
    els.chromeProofFormat.addEventListener("change", () => {
      state.proofFormat = els.chromeProofFormat.value;
      artifactDirty = true;
      markProofDirty();
    });
    els.chromeProofSize.addEventListener("change", () => {
      state.proofSize = els.chromeProofSize.value === "full" ? "full" : "reduced";
      artifactDirty = true;
      markProofDirty();
    });
    for (const control of [els.exportResizeMode, els.exportLongEdge, els.exportWidth, els.exportHeight,
      els.exportPreventEnlargement, els.exportSharpening]) {
      control?.addEventListener("input", checkProofFinishing);
      control?.addEventListener("change", checkProofFinishing);
    }
    for (const control of document.querySelectorAll("[id^=export-watermark-]")) control.addEventListener("input", () => { artifactDirty = true; markProofDirty(); });
    els.chromeProofTarget.addEventListener("change", () => {
      state.proofTarget = els.chromeProofTarget.value;
      if (state.proofPreview === "hdr") invalidateReference();
      else renderProofUi();
    });
    els.chromeProofCustomNits.addEventListener("change", () => {
      const value = Math.round(clamp(Number(els.chromeProofCustomNits.value) || 1000, 100, 10000));
      els.chromeProofCustomNits.value = String(value);
      state.proofCustomNits = value;
      if (state.proofPreview === "hdr") invalidateReference();
    });
    els.chromeProofDisplay.addEventListener("change", () => {
      state.proofDisplayId = els.chromeProofDisplay.value;
      invalidateReference();
    });
    els.proofPreviewButtons.forEach((button) => button.addEventListener("click", () => {
      if (state.proofPreview !== button.dataset.proofPreview) {
        state.proofPreview = button.dataset.proofPreview;
        cancelPendingReference();
      }
      renderProofUi();
      void refreshReference();
    }));
    els.chromeProofImage.addEventListener("dragstart", (event) => event.preventDefault());
    window.addEventListener("focus", refreshAutoProofOnFocus);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") refreshAutoProofOnFocus();
    });
    window.addEventListener("hdrfinisher:workflowchange", (event) => {
      if (event.detail?.workflow === "proof") refreshDisplayTelemetry().catch(() => null).finally(() => {
        renderProofUi();
        void refreshReference();
      });
      else renderProofUi();
    });
  }

  async function toggleProof() {
    if (!state.session) return;
    if (state.proofEnabled) {
      state.proofEnabled = false;
      cancelPendingProof();
      phase = "idle";
      syncProofPresentation();
      renderProofUi();
      return;
    }
    state.proofEnabled = true;
    renderProofUi();
    if (state.proofDirty || !state.proofArtifact) await prepareProofBuild(false);
    else void refreshReference();
  }

  async function buildProofOnDemand() {
    if (!state.session) return;
    state.proofEnabled = true;
    // Pressing Build proof rebuilds. Replaying the cached artifact makes the
    // button look inert exactly when someone reaches for it because they
    // suspect the cache rather than the grade.
    await prepareProofBuild(true);
  }

  async function prepareProofBuild(force) {
    if (buildPreparation || phase === "updating") return;
    const preparation = {
      sessionId: state.session.session_id, importGeneration: state.importGeneration,
      lane: state.currentView, finishingKey: JSON.stringify(currentOutputFinishing()),
    };
    const current = () => buildPreparation === preparation && state.proofEnabled
      && state.session?.session_id === preparation.sessionId && state.importGeneration === preparation.importGeneration
      && state.currentView === preparation.lane;
    buildPreparation = preparation;
    renderProofUi();
    try {
      await refreshDisplayTelemetry();
      if (!current()) return;
      // Acknowledging a queued edit invalidates Proof. Let it finish before
      // taking the request's edit revision and starting the new build.
      preparation.syncingEdits = true;
      const applied = await syncDenoiseEditState() && await syncGlobalEditState()
        && await (state.editCommandQueue || Promise.resolve(true));
      if (!current()) return;
      preparation.syncingEdits = false;
      if (!applied) {
        showProofFailure("Proof paused because the latest edit could not be saved. Review the edit error and try again.");
        return;
      }
      // Keep the click through highlight and display redraws. An edit
      // acknowledged above may have advanced the revision before this wait.
      const revision = state.editRevision;
      const deadline = Date.now() + 120000;
      let measurementPending = false;
      for (;;) {
        const highlights = proofHighlightState(preparation.lane);
        if (highlights === "pending") measurementPending = true;
        if (highlights === "ready") {
          if (measurementPending && !Number.isFinite(editingMeasurementsForDelivery()[preparation.lane]?.anchor)) {
            showProofFailure("Proof paused because the highlight reading is unavailable. Check the grade and try again.");
            return;
          }
          break;
        }
        if (highlights === "parked" || highlights === "suspended" || Date.now() >= deadline) {
          showProofFailure("Proof paused because highlight measurement could not finish. Return to Grade and try again when the preview is ready.");
          return;
        }
        if (!preparation.waitingForHighlights) {
          preparation.waitingForHighlights = true;
          renderProofUi();
        }
        await new Promise(resolve => window.setTimeout(resolve, 40));
        if (!current() || state.editRevision !== revision) return;
      }
      if (!checkProofFinishing() || !current()) return;
      buildPreparation = null;
      await refreshProof({ force });
    } catch (error) {
      if (current()) showProofFailure(error?.message || "The latest edit could not be prepared for Proof.");
    } finally {
      if (buildPreparation === preparation) {
        buildPreparation = null;
        renderProofUi();
      }
    }
  }

  async function openProofExternally() {
    const artifact = state.proofArtifact;
    const canOpen = () => artifact && artifact === state.proofArtifact && checkProofFinishing()
      && !state.proofDirty && phase !== "updating";
    if (!desktop || !canOpen()) return;
    try {
      const response = await fetch(`/api/proof/external/${artifact.artifact_id}`, { method: "POST" });
      const payload = await parseProofResponse(response, "The external proof link could not be created.");
      if (!canOpen()) return;
      await desktop.openProofExternally(`${window.location.origin}${payload.url}`);
      if (window.HDRStatus.get("external-link")?.severity === "error") {
        window.HDRStatus.post({ id: "external-link", severity: "success", message: "External proof opened." });
      }
    } catch (error) {
      if (!canOpen()) return;
      window.HDRStatus.post({
        id: "external-link",
        severity: "error",
        message: error?.message || "The external proof could not be opened.",
      });
    }
  }

  function invalidateProof(_lane, { preserveQueuedProof = false } = {}) {
    if (!state.session) return;
    artifactDirty = true;
    markProofDirty(preserveQueuedProof || buildPreparation?.syncingEdits);
  }

  function checkProofFinishing() {
    // Also called from render/open and after async work. A preset can write
    // controls directly without firing input, and a live encode owns the
    // finishing settings it was started with, not the current controls.
    const expected = buildPreparation?.finishingKey ?? buildingFinishingKey ?? (state.proofDirty ? null : artifactFinishingKey);
    if (expected === null || expected === JSON.stringify(currentOutputFinishing())) return true;
    artifactDirty = true;
    markProofDirty();
    return false;
  }

  function proofPreviewSettled() {
    // Proof generation is intentionally explicit; settled grades only update the authored preview.
  }

  function markProofDirty(preserveQueuedProof = false) {
    state.proofDirty = true;
    if (phase === "updating" || (buildPreparation && !preserveQueuedProof)) cancelPendingProof();
    else cancelPendingReference();
    phase = state.proofArtifact ? "stale" : "idle";
    errorMessage = "";
    renderProofUi();
  }

  function resetProof() {
    state.proofEnabled = false;
    state.proofArtifact = null;
    artifactFinishingKey = null;
    state.proofReconstruction = null;
    state.proofSdrReconstruction = null;
    references.clear();
    state.proofDeliveryAvailable = true;
    state.proofPreview = "delivered";
    // A full-size proof costs more than an export, so a new image never
    // inherits that choice from the last one.
    state.proofSize = "reduced";
    state.proofDirty = true;
    artifactDirty = true;
    phase = "idle";
    errorMessage = "";
    reviewSuggestion = "";
    cancelPendingProof();
    els.chromeProofImage.removeAttribute("src");
    els.chromeProofImage.style.display = "none";
    renderProofUi();
  }

  function cancelPendingProof() {
    requestGeneration += 1;
    buildingFinishingKey = null;
    buildPreparation = null;
    cancelPendingReference();
    buildStage = null;
  }

  async function refreshProof({ force = false } = {}) {
    if (!state.session) return;
    checkProofFinishing();
    const diagnostics = globalThis.HDRDiagnostics;
    const action = diagnostics?.start("proof", "build_proof", gradeDiagnosticPhoto(), { format: state.proofFormat });
    const encoderKey = capabilityForFormat[state.proofFormat];
    const capability = state.capabilities[encoderKey];
    if (capability?.status !== "available") {
      action?.finish("refused", { route: "refused", reason: "encoder_unavailable" });
      showProofFailure(capability?.detail || "The selected proof encoder is unavailable.");
      return;
    }
    cancelPendingReference();
    const generation = ++requestGeneration;
    const outputFinishing = currentOutputFinishing();
    buildingFinishingKey = JSON.stringify(outputFinishing);
    const current = () => generation === requestGeneration && checkProofFinishing();
    phase = "updating";
    errorMessage = "";
    const mustEncode = force || artifactDirty || !state.proofArtifact
      || state.proofArtifact.format !== state.proofFormat;
    buildStage = PROOF_BUILD_STAGES[mustEncode ? "encoding" : "reusing"];
    renderProofUi();
    const grainDelivery = state.gpuPreview?.beginDenoiseGrainDelivery?.();
    let outcome = "error";
    try {
      if (grainDelivery?.ready) await grainDelivery.ready;
      if (!current()) return;
      let artifact = state.proofArtifact;
      if (!mustEncode) diagnostics?.event("proof", "artifact_reused", {}, action);
      if (mustEncode) {
        const artifactResponse = await fetch(`/api/session/${state.session.session_id}/proof/artifact`, {
          method: "POST",
          headers: diagnostics?.headers(action, { "Content-Type": "application/json" }) ?? { "Content-Type": "application/json" },
          body: JSON.stringify({
            adjustments: state.adjustments,
            edit_revision: state.editRevision,
            editing_measurements: editingMeasurementsForDelivery(),
            format: state.proofFormat,
            quality: Number(els.exportQuality.value) || 85,
            jpeg_gain_map_quality: Number(els.jpegGainMapQuality.value) || 100,
            jpeg_gain_map_scale: els.jpegGainMapScale.value || "full",
            guarantee_hdr_peak: els.exportGuaranteePeak?.checked === true,
            export_with_frame: els.exportWithFrame?.checked !== false,
            watermark: currentExportSettings().watermark,
            output_finishing: outputFinishing,
            jpeg_chroma_subsampling: els.jpegUltrahdrChromaSubsampling.value || "420",
            avif_bit_depth: Number(els.avifBitDepth.value) || 10,
            avif_chroma_subsampling: els.avifChromaSubsampling.value || "420",
            avif_gain_map_chroma_subsampling: "444",
            avif_gain_map_quality: Number(els.avifGainMapQuality.value) || Number(els.exportQuality.value) || 85,
            avif_gain_map_scale: els.avifGainMapScale.value || "half",
            jpegxl_precision: els.jpegxlPrecision.value || "uint12",
            jpegxl_high_fidelity: els.jpegxlHighFidelity.checked,
            dithering: els.exportDithering.disabled ? "off" : els.exportDithering.value || "auto",
            long_edge: Math.min(1200, state.session.preview?.long_edge || 1200),
            full_size: state.proofSize === "full",
            force,
          }),
        });
        const payload = await parseProofResponse(artifactResponse, "Chromium proof encoding failed.");
        if (!current()) return;
        artifact = payload;
      }
      reportProofStage("decoding");
      const deliveryAvailable = await preloadImage(artifact.url).then(() => true, () => false);
      if (!current()) return;

      reportProofStage("presenting");
      state.proofArtifact = artifact;
      artifactFinishingKey = buildingFinishingKey;
      buildingFinishingKey = null;
      state.proofReconstruction = null;
      state.proofSdrReconstruction = null;
      references.clear();
      state.proofDeliveryAvailable = deliveryAvailable;
      state.proofDirty = false;
      artifactDirty = false;
      phase = "idle";
      buildStage = null;
      outcome = "success";
      // A browser decode failure does not invalidate the encoded file. Keep
      // it available externally even if its reference cannot be shown here.
      if (needsReference(state.proofPreview)) await refreshReference(action);
      if (!current() || state.proofDirty) return;
      if (!referenceError) window.HDRStatus.post({ id: "proof", severity: "success", message: "Proof is ready." });
      renderProofUi();
    } catch (error) {
      if (!current()) return;
      buildingFinishingKey = null;
      buildStage = null;
      showProofFailure(error?.message || "Chromium proof failed.");
    } finally {
      grainDelivery?.release();
      if (generation !== requestGeneration) action?.finish("cancelled", { route: "refused", reason: "superseded" });
      else if (outcome === "error") action?.finish("error", { level: "error", route: "refused", reason: "proof_failed" });
      else action?.finish("success", { delivery_available: state.proofDeliveryAvailable });
    }
  }

  function needsReference(preview, deliveryAvailable = state.proofDeliveryAvailable) {
    return !deliveryAvailable || preview === "hdr" || (preview === "sdr" && !canForceSdr);
  }

  function referenceFor(preview = state.proofPreview) {
    const saved = references.get(preview);
    return saved?.key === referenceKey(referenceTarget(preview)) ? saved.reference : null;
  }

  function cancelPendingReference() {
    referenceGeneration += 1;
    referenceLoading = false;
    referenceError = "";
  }

  function invalidateReference() {
    cancelPendingReference();
    renderProofUi();
    void refreshReference();
  }

  function referenceTarget(preview) {
    const display_id = state.proofDisplayId || null;
    if (preview === "sdr") return { mode: "fixed", peak_nits: 100, display_id };
    if (preview === "delivered") return Number.isFinite(selectedDisplay()?.nominal_headroom)
      ? { mode: "auto", display_id } : { mode: "fixed", peak_nits: 1000, display_id };
    return proofTargetRequest();
  }

  function referenceKey(target) {
    const display = selectedDisplay();
    return JSON.stringify([target, display?.nominal_headroom, display?.max_luminance_nits]);
  }

  async function loadReference(artifact, target, action) {
    const response = await fetch("/api/proof/reconstruction", {
      method: "POST",
      headers: globalThis.HDRDiagnostics?.headers(action, { "Content-Type": "application/json" }) ?? { "Content-Type": "application/json" },
      body: JSON.stringify({ artifact_id: artifact.artifact_id, target }),
    });
    const reference = await parseProofResponse(response, "Chromium proof reconstruction failed.");
    await preloadImage(reference.tile.url);
    return reference;
  }

  async function refreshReference(action) {
    const artifact = state.proofArtifact;
    const preview = state.proofPreview;
    if (!artifact || !state.proofEnabled || state.activeWorkflow !== "proof" || state.proofDirty || phase === "updating"
      || !needsReference(preview) || referenceFor(preview) || referenceLoading) return;
    const target = referenceTarget(preview);
    const key = referenceKey(target);
    const generation = ++referenceGeneration;
    const current = () => generation === referenceGeneration && artifact === state.proofArtifact
      && preview === state.proofPreview && key === referenceKey(referenceTarget(preview));
    referenceLoading = true;
    referenceError = "";
    renderProofUi();
    try {
      const reference = await loadReference(artifact, target, action);
      if (!current()) return;
      if (preview === "sdr") state.proofSdrReconstruction = reference;
      if (preview === "hdr") state.proofReconstruction = reference;
      references.set(preview, { key, reference });
    } catch (error) {
      if (current()) referenceError = error?.message || "The reference preview could not be displayed.";
    } finally {
      if (current()) {
        referenceLoading = false;
        renderProofUi();
      }
    }
  }

  async function parseProofResponse(response, fallbackMessage) {
    const body = await response.text();
    let payload = null;
    if (body) {
      try {
        payload = JSON.parse(body);
      } catch (_error) {
        if (response.ok) throw new Error(fallbackMessage);
      }
    }
    if (response.ok && payload !== null) return payload;

    const detail = payload?.detail;
    const message = typeof detail === "string"
      ? detail
      : detail?.message || payload?.message || body.trim() || `${fallbackMessage} (HTTP ${response.status})`;
    throw new Error(message);
  }

  function proofTargetRequest() {
    if (state.proofTarget === "auto") {
      if (Number.isFinite(selectedDisplay()?.nominal_headroom)) {
        return { mode: "auto", display_id: state.proofDisplayId || null };
      }
      return { mode: "fixed", peak_nits: 1000, display_id: state.proofDisplayId || null };
    }
    if (state.proofTarget === "full") return { mode: "full", display_id: state.proofDisplayId || null };
    const peakNits = state.proofTarget === "custom" ? state.proofCustomNits : Number(state.proofTarget);
    return { mode: "fixed", peak_nits: peakNits, display_id: state.proofDisplayId || null };
  }

  function showProofFailure(message) {
    phase = "error";
    errorMessage = message;
    state.proofDirty = true;
    window.HDRStatus.post({ id: "proof", severity: "error", message });
    renderProofUi();
  }

  function syncProofPresentation() {
    const suspended = state.activeWorkflow !== "proof" || state.currentView !== "hdr" || state.comparePeekActive;
    const useReference = needsReference(state.proofPreview);
    const activeResult = useReference ? referenceFor() : null;
    const activeUrl = useReference ? activeResult?.tile?.url : state.proofArtifact?.url;
    const forcedSdr = Boolean(canForceSdr && !activeResult && activeUrl && state.proofPreview === "sdr");
    els.chromeProofImage.classList.toggle("proof-force-sdr", forcedSdr);
    if (activeUrl && els.chromeProofImage.getAttribute("src") !== activeUrl) {
      els.chromeProofImage.src = activeUrl;
    } else if (!activeUrl) els.chromeProofImage.removeAttribute("src");
    const canShow = Boolean(state.proofEnabled && !suspended && activeUrl);
    els.chromeProofImage.style.display = canShow ? "block" : "none";
    els.chromeProofWatermark.style.display = canShow && state.proofWatermarkEnabled ? "flex" : "none";
    if (state.activeWorkflow === "proof" && state.proofEnabled && state.currentView === "hdr" && !state.comparePeekActive) {
      els.viewerBranchNote.textContent = canShow
        ? `${state.proofDirty ? "Stale Chromium Proof" : "Chromium Proof"} · ${proofSizeLabel()} · ${proofFormatLabel(state.proofArtifact.format)} · ${activeResult ? "Reconstructed preview" : proofPreviewLabel()} · scopes: authored HDR.`
        : "Authored HDR · No proof preview shown.";
      els.scopeKindLabel.textContent = "HDR";
    } else {
      els.viewerBranchNote.textContent = branchCopy[state.currentView];
      els.scopeKindLabel.textContent = state.currentView.toUpperCase();
    }
    if (state.session) applyZoomGeometry();
  }

  function renderProofUi() {
    if (!checkProofFinishing()) return;  // Invalidation renders the stale state.
    const hasSession = Boolean(state.session);
    const encoderKey = capabilityForFormat[state.proofFormat];
    const encoderReady = state.capabilities[encoderKey]?.status === "available";
    els.chromeProofToggle.disabled = !hasSession || !encoderReady;
    els.chromeProofToggle.checked = state.proofEnabled;
    els.chromeProofWatermarkToggle.checked = state.proofWatermarkEnabled;
    els.chromeProofRefresh.disabled = !hasSession || !encoderReady || phase === "updating" || Boolean(buildPreparation);
    els.chromeProofRefresh.textContent = phase === "updating" || buildPreparation
      ? "Building proof…"
      : state.proofArtifact ? "Refresh proof" : "Build proof";
    if (els.openProofExternal) {
      els.openProofExternal.classList.toggle("hidden", !desktop);
      els.openProofExternal.disabled = !desktop || !state.proofArtifact || state.proofDirty || phase === "updating";
    }
    els.chromeProofFormat.value = state.proofFormat;
    els.chromeProofSize.value = state.proofSize;
    els.chromeProofWatermark.textContent = state.proofArtifact && !state.proofArtifact.full_size
      ? "PROOF · REDUCED"
      : "PROOF";
    els.chromeProofTarget.value = state.proofTarget;
    els.chromeProofTarget.disabled = phase === "updating";
    els.chromeProofCustomNits.value = String(state.proofCustomNits);
    els.chromeProofCustomNits.disabled = phase === "updating";
    els.chromeProofCustomField.classList.toggle("hidden", state.proofTarget !== "custom");
    els.chromeProofDisplay.disabled = phase === "updating" || !(state.displayTelemetry?.displays || []).length;
    for (const option of els.chromeProofFormat.options) {
      const key = capabilityForFormat[option.value];
      option.disabled = state.capabilities[key]?.status !== "available";
    }
    syncProofBuildStatus();
    els.chromeProofStatus.textContent = proofStatusMessage(encoderReady);
    els.chromeProofStatus.dataset.state = phase;
    els.proofPreviewSwitch.classList.toggle("hidden", !state.proofArtifact);
    els.proofPreviewButtons.forEach((button) => {
      const active = button.dataset.proofPreview === state.proofPreview;
      button.disabled = !hasSession || phase === "updating" || (!state.proofArtifact && button.dataset.proofPreview !== "hdr");
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
      if (button.dataset.proofPreview !== "hdr") {
        button.tabIndex = active || (state.proofPreview === "hdr" && button.dataset.proofPreview === "delivered") ? 0 : -1;
      }
    });
    syncProofPresentation();
    renderWorkflowContext();
  }

  function reportProofStage(name) {
    buildStage = PROOF_BUILD_STAGES[name] || null;
    syncProofBuildStatus();
  }

  // Building a proof is long enough to need the same visible progress the viewer
  // dock gives imports, and it must be legible from any workflow stage.
  function syncProofBuildStatus() {
    if (phase !== "updating") {
      if (window.HDRStatus.get("proof")?.severity === "progress") window.HDRStatus.clear("proof");
      return;
    }
    const prefix = state.proofArtifact ? "Rebuilding proof" : "Building proof";
    window.HDRStatus.post({
      id: "proof",
      nodeId: "proof-build-status",
      copyId: "proof-build-status-copy",
      severity: "progress",
      message: buildStage ? `${prefix} · ${buildStage()}` : `${prefix}…`,
      progress: "indeterminate",
    });
  }

  function proofStatusMessage(encoderReady) {
    if (!state.session) return "Import an image to begin proofing.";
    if (!encoderReady) return state.capabilities[capabilityForFormat[state.proofFormat]]?.detail || "The selected encoder is unavailable.";
    if (buildPreparation?.waitingForHighlights) return "Waiting for highlight measurement before building Proof…";
    if (phase === "error") return state.proofArtifact ? `${errorMessage} The last valid proof remains available.` : errorMessage;
    if (phase === "updating") return state.proofArtifact
      ? "Building from the delivery settings. The previous proof remains visible until the new one is ready."
      : "Encoding the first Chromium proof…";
    if (state.proofEnabled && state.currentView === "sdr") return "Chromium Proof pauses on the authored SDR grade. Switch to HDR above to resume it, then use Force SDR to check the file.";
    if (state.proofArtifact && state.proofDirty) return `STALE PROOF · ${proofFormatLabel()}. Refresh to include the latest adjustments or delivery settings.`;
    if (!state.proofArtifact) return `${proofFormatLabel()}. Build the proof when you are ready to review.`;
    const result = needsReference(state.proofPreview) ? referenceFor() : null;
    const details = [proofSizeLabel(), `${proofFormatLabel()} · ${proofPreviewLabel()}`];
    details.push(...(state.proofArtifact?.measurement_warnings || []));
    details.push(...(state.proofArtifact?.delivery_notes || []));
    if (state.proofArtifact?.renderer === "gpu+cpu") details.push("GPU Clean Grain · CPU finishing and encoding");
    if (state.proofArtifact?.fallback_reason) details.push(state.proofArtifact.fallback_reason);
    if (result) {
      details.push(`${result.target_label} · ${result.resolved_headroom.toFixed(2)} stops`);
      if (result.display_label) details.push(result.display_label);
      if (result.capped_by_encoded_headroom) details.push(`capped by encoded ${result.encoded_headroom.toFixed(2)} stops`);
      if (result.display_can_represent === false) details.push("selected reference exceeds this display's reported headroom");
      if (autoFallbackNotice && state.proofPreview === "hdr") details.push("Display headroom unavailable. Using the 1,000-nit simulation.");
    }
    if (!state.proofDeliveryAvailable) details.push(result
      ? "Chromium cannot decode this delivery. Showing a reconstructed preview."
      : "Chromium cannot decode this delivery. No proof preview is shown yet.");
    if (referenceLoading) details.push("Preparing the requested preview…");
    if (referenceError) details.push(referenceError);
    if (reviewSuggestion) details.push(reviewSuggestion);
    return details.join(" · ");
  }

  window.HDRProofing.refreshDisplayTelemetry = refreshDisplayTelemetry;

  async function refreshDisplayTelemetry() {
    let telemetry;
    try {
      const response = await fetch("/api/display");
      if (!response.ok) throw new Error("Display telemetry is unavailable.");
      telemetry = await response.json();
    } catch (error) {
      telemetry = { source: "unavailable", displays: [], detail: error?.message || "Display telemetry is unavailable." };
    }
    const previous = referenceKey(referenceTarget(state.proofPreview));
    const previousScopePeak = scopeDisplayPeakNits();
    state.displayTelemetry = telemetry;
    populateDisplayOptions();
    renderHighlightDisplayNote();
    if (state.currentView === "hdr" && previousScopePeak !== scopeDisplayPeakNits()) {
      void refreshScopes(scopeLongEdge("settled")).catch(() => null);
    }
    if (previous !== referenceKey(referenceTarget(state.proofPreview)) && needsReference(state.proofPreview)) {
      invalidateReference();
    }
  }

  function populateDisplayOptions() {
    const displays = state.displayTelemetry?.displays || [];
    const previous = state.proofDisplayId;
    els.chromeProofDisplay.replaceChildren();
    for (const display of displays) {
      const option = document.createElement("option");
      option.value = display.id;
      const headroom = Number.isFinite(display.nominal_headroom) ? ` · ${display.nominal_headroom.toFixed(2)} stops` : " · headroom unavailable";
      option.textContent = `${display.name}${display.primary ? " · primary" : ""}${headroom}`;
      els.chromeProofDisplay.append(option);
    }
    if (displays.length) {
      const selected = displays.find((display) => display.id === previous)
        || displays.find((display) => display.primary)
        || displays[0];
      state.proofDisplayId = selected.id;
      els.chromeProofDisplay.value = selected.id;
      autoFallbackNotice = false;
    } else {
      const option = document.createElement("option");
      option.value = "";
      option.textContent = "Display telemetry unavailable";
      els.chromeProofDisplay.append(option);
      state.proofDisplayId = "";
    }
    const autoOption = [...els.chromeProofTarget.options].find((option) => option.value === "auto");
    const autoAvailable = displays.some((display) => Number.isFinite(display.nominal_headroom));
    if (autoOption) autoOption.disabled = !autoAvailable;
    if (!autoAvailable && state.proofTarget === "auto") fallbackFromUnavailableAuto();
  }

  function fallbackFromUnavailableAuto() {
    state.proofTarget = "1000";
    els.chromeProofTarget.value = "1000";
    autoFallbackNotice = true;
  }

  async function refreshAutoProofOnFocus() {
    if (state.activeWorkflow !== "proof" || state.proofTarget !== "auto") return;
    await refreshDisplayTelemetry().catch(() => null);
  }

  function selectedDisplay() {
    return (state.displayTelemetry?.displays || []).find((display) => display.id === state.proofDisplayId) || null;
  }

  function reviewExportFormat(format) {
    if (["sdr_jpeg", "sdr_png", "sdr_jpegxl"].includes(format)) return;
    const label = {
      avif_gain_map: "AVIF + gain map",
      jpeg_ultrahdr: "JPEG Ultra HDR",
      jpegxl_hdr: "JPEG XL HDR",
    }[format] || "HDR delivery";
    if (state.proofFormat !== format) {
      state.proofFormat = format;
      artifactDirty = true;
      markProofDirty();
    }
    reviewSuggestion = `Proof settings now match the selected ${label} export.`;
    activateWorkflowTab("proof", { focus: true });
    els.chromeProofFormat.focus();
    renderProofUi();
  }

  function proofFormatLabel(format = state.proofFormat) {
    return {
      avif_gain_map: "AVIF",
      jpeg_ultrahdr: "JPEG Ultra HDR",
      jpegxl_hdr: "JPEG XL HDR",
    }[format] || "HDR delivery";
  }

  // Full Proof uses the selected export finishing and framing. Reduced Proof
  // runs that delivery graph on a smaller source and is labelled accordingly.
  function proofSizeLabel() {
    const artifact = state.proofArtifact;
    if (!artifact) return state.proofSize === "full" ? "Full size" : "Reduced";
    const size = `${Number(artifact.width).toLocaleString()} × ${Number(artifact.height).toLocaleString()} px`;
    if (!artifact.full_size) return `REDUCED PROOF ${size} · not the export's pixels`;
    return `Full size ${size} · delivery settings`;
  }

  function proofPreviewLabel() {
    if (state.proofPreview === "delivered") return "Auto";
    if (state.proofPreview === "sdr") return "Force SDR";
    return `reference ${proofTargetLabel()}`;
  }

  function proofTargetLabel() {
    if (state.proofTarget === "auto") {
      const display = selectedDisplay();
      return display ? `Auto · ${display.name}` : "Auto · current display";
    }
    if (state.proofTarget === "full") return "Full encoded range";
    const nits = state.proofTarget === "custom" ? state.proofCustomNits : Number(state.proofTarget);
    return `${Number(nits).toLocaleString()} nits`;
  }

  function preloadImage(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = resolve;
      image.onerror = () => reject(new Error("The proof image could not be displayed."));
      image.src = url;
    });
  }

  function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
  }
})();
