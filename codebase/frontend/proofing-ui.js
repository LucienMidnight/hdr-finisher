(() => {
  let requestGeneration = 0;
  let artifactDirty = true;
  let referenceGeneration = 0;
  let referenceLoading = false;
  let referenceError = "";
  const canForceSdr = globalThis.CSS?.supports("dynamic-range-limit", "standard") === true;
  let phase = "idle";
  let errorMessage = "";
  let reviewSuggestion = "";
  let autoFallbackNotice = false;
  let buildStage = null;

  // A proof build runs through four observable steps, and the encode dominates
  // the wall clock, so the weights are spaced to match rather than evenly.
  const PROOF_BUILD_STAGES = {
    encoding: { percent: 6, copy: () => `Encoding ${proofFormatLabel()} delivery bytes…` },
    reusing: { percent: 45, copy: () => `Reusing the encoded ${proofFormatLabel()} artifact…` },
    reconstructing: { percent: 55, copy: () => `Reconstructing at ${proofTargetShortLabel()}…` },
    decoding: { percent: 82, copy: () => "Decoding the proof preview…" },
    presenting: { percent: 96, copy: () => "Presenting the proof…" },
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
    // The full-size label states whether the export adds finishing the proof
    // does not carry, so it has to follow those two export controls.
    [els.exportResizeMode, els.exportSharpening].forEach((control) => control?.addEventListener("change", renderProofUi));
    for (const control of document.querySelectorAll("[id^=export-watermark-]")) control.addEventListener("input", () => { artifactDirty = true; markProofDirty(); });
    els.chromeProofTarget.addEventListener("change", () => {
      state.proofTarget = els.chromeProofTarget.value;
      if (state.proofPreview !== "sdr") invalidateReference();
    });
    els.chromeProofCustomNits.addEventListener("change", () => {
      const value = Math.round(clamp(Number(els.chromeProofCustomNits.value) || 1000, 100, 10000));
      els.chromeProofCustomNits.value = String(value);
      state.proofCustomNits = value;
      if (state.proofPreview !== "sdr") invalidateReference();
    });
    els.chromeProofDisplay.addEventListener("change", () => {
      state.proofDisplayId = els.chromeProofDisplay.value;
      invalidateReference();
    });
    els.proofPreviewButtons.forEach((button) => button.addEventListener("click", () => {
      state.proofPreview = button.dataset.proofPreview;
      cancelPendingReference();
      renderProofUi();
      void refreshReference();
    }));
    els.chromeProofImage.addEventListener("dragstart", (event) => event.preventDefault());
    window.addEventListener("focus", refreshAutoProofOnFocus);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") refreshAutoProofOnFocus();
    });
    window.addEventListener("hdrfinisher:workflowchange", (event) => {
      if (event.detail?.workflow === "proof") refreshDisplayTelemetry().catch(() => null).finally(renderProofUi);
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
    await refreshDisplayTelemetry().catch(() => null);
    state.proofEnabled = true;
    phase = state.proofDirty ? "updating" : "idle";
    syncProofPresentation();
    renderProofUi();
    if (state.proofDirty || !state.proofArtifact) await refreshProof().catch(() => null);
    else void refreshReference();
  }

  async function buildProofOnDemand() {
    if (!state.session) return;
    state.proofEnabled = true;
    await refreshDisplayTelemetry().catch(() => null);
    // Pressing Build proof rebuilds. Replaying the cached artifact makes the
    // button look inert exactly when someone reaches for it because they
    // suspect the cache rather than the grade.
    await refreshProof({ force: true }).catch(() => null);
  }

  async function openProofExternally() {
    if (!desktop || !state.proofArtifact || state.proofDirty) return;
    try {
      const response = await fetch(`/api/proof/external/${state.proofArtifact.artifact_id}`, { method: "POST" });
      const payload = await parseProofResponse(response, "The external proof link could not be created.");
      await desktop.openProofExternally(`${window.location.origin}${payload.url}`);
      if (window.HDRStatus.get("external-link")?.severity === "error") {
        window.HDRStatus.post({ id: "external-link", severity: "success", message: "External proof opened." });
      }
    } catch (error) {
      window.HDRStatus.post({
        id: "external-link",
        severity: "error",
        message: error?.message || "The external proof could not be opened.",
      });
    }
  }

  function invalidateProof() {
    if (!state.session) return;
    artifactDirty = true;
    markProofDirty();
  }

  function proofPreviewSettled() {
    // Proof generation is intentionally explicit; settled grades only update the authored preview.
  }

  function markProofDirty() {
    state.proofDirty = true;
    if (phase === "updating") cancelPendingProof();
    phase = state.proofArtifact ? "stale" : "idle";
    errorMessage = "";
    renderProofUi();
  }

  function resetProof() {
    state.proofEnabled = false;
    state.proofArtifact = null;
    state.proofReconstruction = null;
    state.proofSdrReconstruction = null;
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
    cancelPendingReference();
    buildStage = null;
  }

  async function refreshProof({ force = false } = {}) {
    if (!state.session) return;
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
    phase = "updating";
    errorMessage = "";
    const mustEncode = force || artifactDirty || !state.proofArtifact
      || state.proofArtifact.format !== state.proofFormat;
    buildStage = PROOF_BUILD_STAGES[mustEncode ? "encoding" : "reusing"];
    renderProofUi();
    const grainDelivery = state.gpuPreview?.beginFineGrainDelivery?.();
    let outcome = "error";
    try {
      if (grainDelivery?.ready) await grainDelivery.ready;
      if (generation !== requestGeneration) return;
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
            output_finishing: currentExportSettings().output_finishing,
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
        if (generation !== requestGeneration) return;
        artifact = payload;
      }
      reportProofStage("decoding");
      const deliveryAvailable = await preloadImage(artifact.url).then(() => true, () => false);
      if (generation !== requestGeneration) return;

      // Native Auto and Force SDR show one encoded artifact. Only a requested
      // simulation or an unavailable native decoder needs a reference image.
      let reference = null;
      const preview = state.proofPreview;
      if (needsReference(preview, deliveryAvailable)) {
        reportProofStage("reconstructing");
        reference = await loadReference(artifact, preview, action);
        if (generation !== requestGeneration) return;
      }
      reportProofStage("presenting");

      state.proofArtifact = artifact;
      state.proofReconstruction = preview !== "sdr" ? reference : null;
      state.proofSdrReconstruction = preview === "sdr" ? reference : null;
      state.proofDeliveryAvailable = deliveryAvailable;
      state.proofDirty = false;
      artifactDirty = false;
      phase = "idle";
      buildStage = null;
      window.HDRStatus.post({ id: "proof", severity: "success", message: "Proof is ready." });
      outcome = "success";
      renderProofUi();
      if (preview !== state.proofPreview) void refreshReference();
    } catch (error) {
      if (generation !== requestGeneration) return;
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
    return preview === "sdr" ? state.proofSdrReconstruction : state.proofReconstruction;
  }

  function cancelPendingReference() {
    referenceGeneration += 1;
    referenceLoading = false;
    referenceError = "";
  }

  function invalidateReference() {
    cancelPendingReference();
    state.proofReconstruction = null;
    state.proofSdrReconstruction = null;
    renderProofUi();
    void refreshReference();
  }

  async function loadReference(artifact, preview, action) {
    const target = preview === "sdr"
      ? { mode: "fixed", peak_nits: 100, display_id: state.proofDisplayId || null }
      : proofTargetRequest();
    const response = await fetch("/api/proof/reconstruction", {
      method: "POST",
      headers: globalThis.HDRDiagnostics?.headers(action, { "Content-Type": "application/json" }) ?? { "Content-Type": "application/json" },
      body: JSON.stringify({ artifact_id: artifact.artifact_id, target }),
    });
    const reference = await parseProofResponse(response, "Chromium proof reconstruction failed.");
    await preloadImage(reference.tile.url);
    return reference;
  }

  async function refreshReference() {
    const artifact = state.proofArtifact;
    const preview = state.proofPreview;
    if (!artifact || !state.proofEnabled || phase === "updating" || !needsReference(preview) || referenceFor(preview)) return;
    const generation = ++referenceGeneration;
    const current = () => generation === referenceGeneration && artifact === state.proofArtifact
      && preview === state.proofPreview;
    referenceLoading = true;
    renderProofUi();
    try {
      const reference = await loadReference(artifact, preview);
      if (!current()) return;
      if (preview === "sdr") state.proofSdrReconstruction = reference;
      else state.proofReconstruction = reference;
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
    const activeResult = needsReference(state.proofPreview) ? referenceFor() : null;
    const activeUrl = activeResult?.tile?.url || (state.proofDeliveryAvailable ? state.proofArtifact?.url : null);
    const forcedSdr = Boolean(canForceSdr && !activeResult && activeUrl && state.proofPreview === "sdr");
    els.chromeProofImage.classList.toggle("proof-force-sdr", forcedSdr);
    if (activeUrl && els.chromeProofImage.getAttribute("src") !== activeUrl) {
      els.chromeProofImage.src = activeUrl;
    }
    const canShow = Boolean(state.proofEnabled && !suspended && activeUrl);
    els.chromeProofImage.style.display = canShow ? "block" : "none";
    els.chromeProofWatermark.style.display = canShow && state.proofWatermarkEnabled ? "flex" : "none";
    if (state.activeWorkflow === "proof" && state.proofEnabled && state.currentView === "hdr" && !state.comparePeekActive) {
      els.viewerBranchNote.textContent = canShow
        ? `Chromium Proof · ${proofSizeLabel()} · ${proofFormatLabel()} · ${proofPreviewLabel()} · scopes: authored HDR.`
        : "Chromium Proof is not current · build or refresh it from the Proof settings rail.";
      els.scopeKindLabel.textContent = "HDR";
    } else {
      els.viewerBranchNote.textContent = branchCopy[state.currentView];
      els.scopeKindLabel.textContent = state.currentView.toUpperCase();
    }
    if (state.session) applyZoomGeometry();
  }

  function renderProofUi() {
    const hasSession = Boolean(state.session);
    const encoderKey = capabilityForFormat[state.proofFormat];
    const encoderReady = state.capabilities[encoderKey]?.status === "available";
    els.chromeProofToggle.disabled = !hasSession || !encoderReady;
    els.chromeProofToggle.checked = state.proofEnabled;
    els.chromeProofWatermarkToggle.checked = state.proofWatermarkEnabled;
    els.chromeProofRefresh.disabled = !hasSession || !encoderReady || phase === "updating";
    els.chromeProofRefresh.textContent = phase === "updating"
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
      message: buildStage ? `${prefix} · ${buildStage.copy()}` : `${prefix}…`,
      progress: buildStage ? buildStage.percent : "indeterminate",
    });
  }

  function proofStatusMessage(encoderReady) {
    if (!state.session) return "Import an image to begin proofing.";
    if (!encoderReady) return state.capabilities[capabilityForFormat[state.proofFormat]]?.detail || "The selected encoder is unavailable.";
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
    if (state.proofArtifact?.fallback_reason) details.push(state.proofArtifact.fallback_reason);
    if (result) {
      details.push(`${result.target_label} · ${result.resolved_headroom.toFixed(2)} stops`);
      if (result.display_label) details.push(result.display_label);
      if (result.capped_by_encoded_headroom) details.push(`capped by encoded ${result.encoded_headroom.toFixed(2)} stops`);
      if (result.display_can_represent === false) details.push("selected reference exceeds this display's reported headroom");
      if (!state.proofDeliveryAvailable) details.push("Chromium cannot decode this delivery. Showing a reconstructed preview.");
      if (autoFallbackNotice && state.proofPreview !== "sdr") details.push("Display headroom unavailable. Using the 1,000-nit simulation.");
    }
    if (referenceLoading) details.push("Preparing the requested preview…");
    if (referenceError) details.push(referenceError);
    if (reviewSuggestion) details.push(reviewSuggestion);
    return details.join(" · ");
  }

  window.HDRProofing.refreshDisplayTelemetry = refreshDisplayTelemetry;

  async function refreshDisplayTelemetry() {
    const previous = JSON.stringify(state.displayTelemetry?.displays || []);
    const previousScopePeak = scopeDisplayPeakNits();
    try {
      const response = await fetch("/api/display");
      if (!response.ok) throw new Error("Display telemetry is unavailable.");
      state.displayTelemetry = await response.json();
    } catch (error) {
      state.displayTelemetry = { source: "unavailable", displays: [], detail: error?.message || "Display telemetry is unavailable." };
    }
    populateDisplayOptions();
    renderHighlightDisplayNote();
    if (state.currentView === "hdr" && previousScopePeak !== scopeDisplayPeakNits()) {
      void refreshScopes(scopeLongEdge("settled")).catch(() => null);
    }
    const changed = previous !== JSON.stringify(state.displayTelemetry?.displays || []);
    return changed;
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
    const changed = await refreshDisplayTelemetry().catch(() => false);
    if (changed && needsReference(state.proofPreview)) invalidateReference();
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

  function proofFormatLabel() {
    return {
      avif_gain_map: "AVIF",
      jpeg_ultrahdr: "JPEG Ultra HDR",
      jpegxl_hdr: "JPEG XL HDR",
    }[state.proofFormat] || "HDR delivery";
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

  function proofTargetShortLabel() {
    if (state.proofTarget === "auto") return "Auto";
    if (state.proofTarget === "full") return "Full";
    const nits = state.proofTarget === "custom" ? state.proofCustomNits : Number(state.proofTarget);
    return `${Number(nits).toLocaleString()} nit`;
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
