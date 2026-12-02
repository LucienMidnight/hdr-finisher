function claimSessionReplacement() {
  state.projectOpenGeneration += 1;
  state.projectOpenController?.abort();
  state.projectOpenController = null;
  return ++state.importGeneration;
}

async function importByteFile(file, actionLabel = "import another source", confirmedDocument = null, ownershipGeneration = null) {
  if (confirmedDocument === null) {
    if (!await confirmUnsavedTransition(actionLabel)) return false;
    confirmedDocument = documentTransitionToken();
  } else if (documentTransitionToken() !== confirmedDocument) {
    if (!await confirmUnsavedTransition(actionLabel)) return false;
    confirmedDocument = documentTransitionToken();
  }
  return uploadFile(file, { confirmedDocument, ownershipGeneration });
}

async function uploadFile(file, { confirmedDocument = documentTransitionToken(), ownershipGeneration = null } = {}) {
  const generation = ownershipGeneration ?? claimSessionReplacement();
  if (generation !== state.importGeneration) return false;
  const activeJobId = state.activeImportJobId;
  state.activeImportJobId = null;
  if (activeJobId) await projectIo.cancelImportJob(fetch, activeJobId).catch(() => null);
  if (generation !== state.importGeneration) return false;
  const previousUpload = state.byteUploadQueue;
  let releaseUpload;
  state.byteUploadQueue = new Promise((resolve) => { releaseUpload = resolve; });
  await previousUpload.catch(() => null);
  if (generation !== state.importGeneration) {
    releaseUpload();
    return false;
  }
  if (documentTransitionToken() !== confirmedDocument && !await confirmUnsavedTransition("import another source")) {
    releaseUpload();
    return false;
  }
  renderExperimentalDngNote(file);
  const formData = new FormData();
  formData.append("file", file);
  status.post({ id: "import", severity: "progress", message: "Loading image and building session…", progress: "indeterminate" });
  state.importInProgress = true;
  updateExportAvailability();
  setPreviewMessage("Reading source file...", 8);
  const startedAt = performance.now();
  const ticker = window.setInterval(() => {
    const elapsed = (performance.now() - startedAt) / 1000;
    const detail = elapsed >= 10
      ? "The decoder is still working; the interface remains responsive"
      : "Reading and decoding source data";
    setIndeterminatePreviewMessage(`${detail} · ${elapsed.toFixed(1)}s elapsed`);
  }, 250);
  try {
    const { response, payload } = await projectIo.uploadSource(fetch, formData);
    if (generation !== state.importGeneration) return false;
    if (!response.ok || !payload?.session) {
      const detail = payload?.detail || `Upload failed with HTTP ${response.status}.`;
      showUploadError(detail);
      return false;
    }
    retireActiveSession();
    collapseGradeModules();
    state.session = payload.session;
    state.renderCoordinator?.noteSource(payload.session.session_id);
    if (els.rawSettingsPanel) delete els.rawSettingsPanel.dataset.initialized;
    setPreviewMessage("Source decoded. Preparing preview...", 28);
    state.adjustments = payload.session.adjustments;
    state.editDocument = payload.session.edit_document;
    loadDenoiseDocument(state.editDocument);
    state.editRevision = payload.session.edit_revision || 0;
    recordAcknowledgedLocals(state.editDocument);
    state.documentDirty = Boolean(payload.session.dirty);
    state.selectedLocalId = null;
    state.projectPath = "";
    state.currentView = "hdr";
    await applyNewSessionPreferences();
    if (generation !== state.importGeneration || state.session?.session_id !== payload.session.session_id) return false;
    activateWorkflowTab("grade", { focus: false });
    state.gpuPreview?.resetSession(payload.session.session_id);
    invalidatePreview("hdr", { markDirty: false });
    invalidatePreview("sdr", { markDirty: false });
    renderSession();
    renderLocalAdjustments();
    seedExportFieldsFromSession();
    const gpuReady = await renderGpuDraft("hdr", { hideStatus: false, longEdge: settledProxyLongEdge() });
    if (generation !== state.importGeneration || state.session?.session_id !== payload.session.session_id) return false;
    await Promise.all([
      gpuReady ? Promise.resolve(true) : refreshPreview({ progressSteps: [36, 76, 92] }),
      refreshOverlay(),
      refreshScopes(scopeLongEdge("settled"), { tier: "settled" }),
    ]);
    if (generation !== state.importGeneration || state.session?.session_id !== payload.session.session_id) return false;
    hidePreviewMessage();
    prepareInactivePreview();
    if (previewNeedsRefinement()) debouncePreview("hdr");
    status.post({ id: "import", severity: "success", message: "Source imported." });
    return true;
  } catch (error) {
    if (generation !== state.importGeneration) return false;
    console.error(error);
    // The upload response can be lost after the backend has already activated
    // the new session. Reconcile with backend truth before reporting failure so
    // the frontend never continues editing a session whose owned source was
    // retired by a completed upload.
    const currentResult = await projectIo.fetchCurrentSession(fetch).catch(() => null);
    const currentResponse = currentResult?.response;
    const currentPayload = currentResult?.payload;
    if (
      generation === state.importGeneration
      && currentResponse?.ok
      && currentPayload?.session
      && currentPayload.session.session_id !== state.session?.session_id
    ) {
      await activateDesktopSession(currentPayload.session, "");
      hidePreviewMessage();
      return true;
    }
    showUploadError("The upload could not reach the local HDR Finisher server.");
    return false;
  } finally {
    window.clearInterval(ticker);
    releaseUpload();
    if (generation === state.importGeneration) {
      state.importInProgress = false;
      updateExportAvailability();
    }
  }
}

function showUploadError(message) {
  status.post({ id: "import", severity: "error", message });
  if (state.session) {
    hidePreviewMessage();
    renderSession();
  } else {
    setPreviewError(message);
    clearPreviewImage();
    clearPreviewOverlay();
  }
}

async function ejectCurrentSession() {
  if (!state.session) return;
  if (!await confirmUnsavedTransition("eject the current image")) return;
  const generation = claimSessionReplacement();
  const activeJobId = state.activeImportJobId;
  state.activeImportJobId = null;
  if (activeJobId) await projectIo.cancelImportJob(fetch, activeJobId).catch(() => null);
  await state.byteUploadQueue.catch(() => null);
  if (generation !== state.importGeneration) return;
  try {
    const response = await projectIo.ejectCurrentSession(fetch);
    if (!response.ok) throw Error(projectIo.responseErrorMessage(await safeJson(response), "The photo could not be closed. It remains open in Grade."));
    clearCurrentSessionView();
  } catch (error) {
    showUploadError(error.message);
  }
}

function clearCurrentSessionView() {
  retireActiveSession();
  state.session = null;
  state.renderCoordinator?.noteSource(null);
  renderExperimentalDngNote();
  renderRawImportControls(null);
  if (els.rawSettingsPanel) delete els.rawSettingsPanel.dataset.initialized;
  state.adjustments = defaultAdjustments();
  state.editDocument = null;
  loadDenoiseDocument(null);
  els.hdrReferenceWhite.value = String(state.appPreferences?.defaultReferenceWhiteNits || 203);
  els.hdrReferenceWhite.disabled = false;
  state.editRevision = 0;
  recordAcknowledgedLocals(null);
  state.documentDirty = false;
  state.selectedLocalId = null;
  state.projectPath = "";
  state.currentView = "hdr";
  activateWorkflowTab("import", { focus: false });
  state.lastScope = null;
  state.lastExportPath = "";
  state.lastExportMessage = "";
  state.gpuPreview?.resetSession();
  state.previewInfo = {
    mediaType: "n/a",
    transport: "n/a",
    colorSpace: "n/a",
    transfer: "n/a",
    bitDepth: "n/a",
    notes: "No preview yet",
  };
  clearPreviewImage();
  clearPreviewOverlay();
  syncProjectBadge();
  renderSourceFilename("No active image");
  syncCopySourcePathButton();
  els.metadataList.innerHTML = "";
  els.sourceSettingsPanel.classList.add("hidden");
  els.interpretationMode.value = "auto";
  els.interpretationColorSpace.value = "auto";
  els.interpretationTransfer.value = "auto";
  els.interpretationLinearReference.value = "scene_0_18";
  state.sourceSettingsOpen = true;
  state.metadataOpen = true;
  els.exportStatus.textContent = "Choose a format and destination.";
  els.exportResult.classList.add("hidden");
  els.exportFilename.value = "hdr_finisher_export";
  els.exportDirectory.value = state.defaultExportDirectory;
  syncControlsFromState();
  drawHistogram([]);
  renderReadouts();
  hidePreviewMessage();
  renderSessionChrome();
  state.selectedCurveChannel = "luma";
  state.selectedCurvePoint = Math.floor(currentCurveValues().length / 2);
  state.selectedToneEqualizerBand = 6;
  renderCurveChannelTabs();
  syncCurveControlsFromState();
  drawCurveEditor();
  drawToneEqualizerEditor();
  renderOverlayPresetNote();
  renderMetadataVisibility();
  renderInterpretationGate();
  renderLaneChrome();
  renderControlState();
  updateExportAvailability();
}

async function closePhotoInGrade() {
  if (!state.session) return;
  const session=state.session.session_id;
  const resume=await window.HDRGradeSaving.pauseForProjectOpen();
  try {
    await window.HDRPhotoTransition.saveAndClose({
      drain:async()=>{
        if(await (state.editCommandQueue||Promise.resolve(true))===false || await syncGlobalEditState()===false)
          throw Error("The latest edit could not be saved. The photo remains open in Grade.");
      },
      save:async()=>{
        if(state.session?.session_id!==session)return false;
        const saved=window.HDRGradeSaving.active()?await window.HDRGradeSaving.save({waitForDisk:true}):!state.documentDirty||await saveProjectToPath();
        return saved&&!state.documentDirty;
      },
      close:async()=>{
        if(state.session?.session_id!==session||state.documentDirty)throw Error("The photo in Grade changed. Close it again when it is ready.");
        const response=await fetch("/api/session/current",{method:"DELETE"});
        if(!response.ok)throw Error("The photo could not be closed. It remains open in Grade.");
      },reset:clearCurrentSessionView
    });
  } finally {resume();}
}

async function requestSourceImport() {
  if (!desktop) {
    els.fileInput.click();
    return;
  }
  const currentSourceDirectory = splitOutputPath(sourcePathForClipboard()).directory;
  await openMediaBrowser("source", currentSourceDirectory || state.appPreferences?.folders?.fileImport || "");
}

async function applyInterpretationOverride() {
  if (!state.session) return;
  let session = state.session;
  const importGeneration = state.importGeneration;
  const generation = state.interpretationGeneration = (state.interpretationGeneration || 0) + 1;
  const isCurrent = () => state.session === session && state.importGeneration === importGeneration
    && state.interpretationGeneration === generation;
  const override = interpretationPayload();
  status.post({ id: "interpretation", severity: "progress", message: "Re-interpreting source file…", progress: "indeterminate" });
  setPreviewMessage("Re-interpreting source file...", 8);
  try {
    const response = await fetch(`/api/session/${state.session.session_id}/interpretation`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(override),
    });
    const payload = await safeJson(response);
    if (!isCurrent()) return;
    if (!response.ok || !payload?.session) {
      status.post({ id: "interpretation", severity: "error", message: payload?.detail || "Interpretation override failed." });
      setPreviewError(payload?.detail || "Interpretation override failed.");
      return;
    }
    session = state.session = payload.session;
    state.renderCoordinator?.noteSource(payload.session.session_id);
    setPreviewMessage("Interpretation applied. Preparing preview...", 28);
    state.adjustments = payload.session.adjustments;
    state.editDocument = payload.session.edit_document;
    loadDenoiseDocument(state.editDocument);
    state.editRevision = payload.session.edit_revision || 0;
    recordAcknowledgedLocals(state.editDocument);
    state.documentDirty = Boolean(payload.session.dirty);
    invalidatePreview("hdr");
    invalidatePreview("sdr");
    state.gpuPreview?.resetSession(payload.session.session_id);
    renderSession();
    renderLocalAdjustments();
    const gpuReady = await renderGpuDraft(state.currentView, { hideStatus: false, longEdge: settledProxyLongEdge() });
    if (!isCurrent()) return;
    await Promise.all([
      gpuReady ? Promise.resolve(true) : refreshPreview({ progressSteps: [36, 76, 92] }),
      refreshOverlay(),
      refreshScopes(scopeLongEdge("settled"), { tier: "settled" }),
    ]);
    if (!isCurrent()) return;
    hidePreviewMessage();
    prepareInactivePreview();
    if (previewNeedsRefinement()) debouncePreview(state.currentView);
    status.post({ id: "interpretation", severity: "success", message: "Source interpretation applied." });
  } catch (error) {
    if (!isCurrent()) return;
    console.error(error);
    const message = "Interpretation override could not reach the local HDR Finisher server.";
    status.post({ id: "interpretation", severity: "error", message });
    setPreviewError(message);
  }
}

async function resetInterpretationToAuto() {
  if (!state.session) return;
  els.interpretationMode.value = "auto";
  els.interpretationColorSpace.value = "auto";
  els.interpretationTransfer.value = "auto";
  els.interpretationLinearReference.value = "scene_0_18";
  renderSourceSettingsControls();
  await applyInterpretationOverride();
}

function setImportCancelVisible(visible) {
  state.previewCancelVisible = Boolean(visible);
  syncViewerStatusEntry();
}

function defaultInterpretationValue(session) {
  if (isDevelopedRawSession(session)) return "auto";
  const transfer = (session.source.transfer_function || "").toLowerCase();
  const colorSpace = (session.source.source_color_space || "").toLowerCase();
  if (colorSpace.includes("2020")) return "linear_bt2020";
  if (colorSpace.includes("acescg")) return "linear_acescg";
  if (colorSpace.includes("display p3") || colorSpace === "p3") return "linear_p3";
  return "linear_srgb";
}

function syncInterpretationControls(session) {
  const developedRaw = isDevelopedRawSession(session);
  const mode = session.source.interpretation_mode === "manual" ? "manual" : "auto";
  els.interpretationMode.value = mode;
  els.interpretationColorSpace.value = defaultInterpretationValue(session);
  els.interpretationTransfer.value = developedRaw ? "auto" : defaultTransferValue(session);
  els.interpretationLinearReference.value = session.source.linear_reference || "scene_0_18";
  const needsReview = Boolean(session.analysis.needs_color_override);
  els.sourceSettingsNote.textContent = sourceInterpretationStatus(session);
  els.sourceSettingsNote.classList.toggle("warning", needsReview);
}

function sourceInterpretationStatus(session) {
  if (isDevelopedRawSession(session)) {
    return "Camera-native RAW developed through its camera profile into the ACEScg working space.";
  }
  if (session.analysis.needs_color_override && session.source.interpretation_mode === "manual") {
    return "Source interpretation is incomplete. Choose both primaries and transfer.";
  }
  if (session.source.interpretation_mode === "manual") {
    const colorSpace = session.source.source_color_space || "unknown";
    const transfer = session.source.transfer_function || "unknown";
    const reference = session.source.linear_reference === "diffuse_white_1_0"
      ? "1.0 diffuse white normalized to 0.18"
      : "0.18 scene-linear diffuse white";
    return `Manual source interpretation applied: ${colorSpace} primaries + ${transfer} transfer + ${reference}.`;
  }
  return session.analysis.needs_color_override
    ? "Auto detection found an ambiguous source interpretation."
    : "Auto detection found a consistent source interpretation.";
}

function renderSourceSettingsVisibility() {
  els.sourceSettingsPanel.classList.toggle("hidden", !state.sourceSettingsOpen || !state.session);
  els.sourceSettingsToggle.setAttribute("aria-expanded", String(state.sourceSettingsOpen && Boolean(state.session)));
}

function renderSourceSettingsControls() {
  const developedRaw = isDevelopedRawSession(state.session);
  const manual = els.interpretationMode.value === "manual" && !developedRaw;
  els.interpretationMode.disabled = developedRaw;
  els.interpretationColorSpace.disabled = !manual;
  els.interpretationTransfer.disabled = !manual;
  els.interpretationLinearReference.disabled = !manual || els.interpretationTransfer.value !== "linear";
  els.applyInterpretationButton.disabled = developedRaw;
  els.resetInterpretationButton.disabled = developedRaw;
}

function isDevelopedRawSession(session) {
  return Boolean(
    session?.metadata?.extra?.raw_input &&
      session?.metadata?.extra?.decoder_normalized_to_acescg,
  );
}

function isRawSession(session) {
  return Boolean(session && [".dng", ".arw", ".cr2", ".cr3", ".nef", ".nrw", ".raf", ".rw2", ".orf", ".ori", ".pef", ".srw"].includes(session.source.suffix));
}

function isDngImportCandidate(candidate) {
  if (!candidate) return false;
  const source = candidate.source || candidate;
  const value = source.suffix || source.path || source.name || source.filename || source.format || "";
  return String(value).toLowerCase().replace(/^dng$/, ".dng").endsWith(".dng");
}

function renderExperimentalDngNote(candidate = null) {
  els.experimentalDngNote?.classList.toggle("hidden", !isDngImportCandidate(candidate));
}

function renderRawImportControls(session) {
  const visible = isRawSession(session);
  const bridgeQualified = Boolean(
    visible &&
      session?.metadata?.extra?.raw_mosaiced !== false &&
      String(session?.metadata?.extra?.raw_pipeline || "").startsWith("camera_linear_"),
  );
  setSourceModuleAvailability(
    els.rawSettingsSection,
    visible,
    "RAW Development is available only for RAW sources.",
  );
  setSourceModuleAvailability(
    els.rawHighlightGroup,
    bridgeQualified,
    visible
      ? "Highlight Reconstruction is unavailable for this RAW sensor or color pipeline."
      : "Highlight Reconstruction is available only for supported mosaiced RAW sources.",
  );
  setSourceModuleAvailability(els.rawPixelCleanupGroup,
    visible && session?.metadata?.extra?.raw_pixel_cleanup?.supported === true,
    "Pixel cleanup is available only for supported Bayer RAW sensors, not X-Trans, linear DNG or finished images.");
  const panel = els.rawSettingsPanel?.dataset;
  if (!visible) {
    if (panel) delete panel.appliedRecipe;
    state.rawSettingsOpen = false;
    els.rawSettingsPanel?.classList.add("hidden");
    els.rawSettingsToggle?.setAttribute("aria-expanded", "false");
    renderRawDevelopmentDraft();
    return;
  }
  const settings = state.editDocument?.source?.raw_import_settings;
  const { pixel_cleanup: cleanup, lens } = editableRawDevelopment(settings, session);
  const recipe = JSON.stringify({ pixel_cleanup: cleanup, lens });
  const resetDraft = panel.sessionId !== String(session.session_id) || panel.appliedRecipe !== recipe;
  if (resetDraft) {
    state.lensProfileGeneration += 1;
    els.rawRemoveHotPixels.checked = cleanup.remove_hot_pixels;
    els.rawEvenOutSpecks.checked = cleanup.even_out_specks;
    els.rawSpeckThreshold.value = String(cleanup.speck_threshold);
    els.lensMode.value = lens.mode;
    els.lensDistortion.checked = lens.distortion;
    els.lensChromaticAberration.checked = lens.chromatic_aberration;
    els.lensVignetting.checked = lens.vignetting;
    els.lensFocal.value = lens.focal_length_mm ?? "";
    els.lensAperture.value = lens.aperture ?? "";
    els.lensDistance.value = lens.focus_distance_m ?? "";
    selectManualLensProfile(lens.profile_id);
    panel.sessionId = String(session.session_id);
    panel.appliedRecipe = recipe;
  }
  renderRawDevelopmentDraft();
  els.rawSettingsPanel.classList.toggle("hidden", !state.rawSettingsOpen);
  els.rawSettingsToggle.setAttribute("aria-expanded", String(state.rawSettingsOpen));
  const applied = session.metadata.extra?.lens_correction;
  els.lensSettingsNote.dataset.tooltip = applied?.applied
    ? `Applied ${applied.profile?.lens_maker || ""} ${applied.profile?.lens_model || "selected profile"}. Re-development is required after changing these controls.`
    : applied?.warning || applied?.reason || "Auto applies only one exact profile match. Off and Manual are always available.";
  if (resetDraft && els.lensMode.value === "manual") loadLensProfiles();
  if (bridgeQualified) {
    const highlight = settings?.highlight_reconstruction || {};
    const recipe = JSON.stringify([highlight.enabled, highlight.method, highlight.clipping_threshold,
      highlight.edge_colour_expand_percent]);
    const group = els.rawHighlightGroup.dataset;
    const changed = group.sessionId !== String(session.session_id) || group.recipe !== recipe;
    if (changed) {
      els.rawHighlightMethod.value = highlight.method || "opposed_color_v1";
      els.rawHighlightThreshold.value = String(highlight.clipping_threshold ?? 1.0);
      if (els.rawEdgeColourExpand) els.rawEdgeColourExpand.value = String(highlight.edge_colour_expand_percent ?? 0.5);
      group.sessionId = String(session.session_id);
      group.recipe = recipe;
    }
    renderRawHighlightState({ enabled: changed ? highlight.enabled !== false
      : els.rawHighlightBypass.getAttribute("aria-pressed") === "true" });
  }
}

function setSourceModuleAvailability(module, available, unavailableReason) {
  if (!module) return;
  module.classList.toggle("module-unavailable", !available);
  module.setAttribute("aria-disabled", String(!available));
  module.title = available ? "" : unavailableReason;
  module.querySelectorAll("button, input, select, textarea").forEach((control) => {
    control.disabled = !available;
  });
  if (available) return;
  const toggle = module.querySelector(".group-toggle, .disclosure-trigger");
  toggle?.setAttribute("aria-expanded", "false");
  if (module.classList.contains("control-group")) module.classList.add("collapsed");
  module.querySelector(":scope > .disclosure-content")?.classList.add("hidden");
}

// Edge colour (prototype, October 2026). Re-developing the RAW is slow, so
// Expand is presets plus a typed field rather than a slider.
function rawEdgeColourExpand() {
  const typed = Number(els.rawEdgeColourExpand?.value);
  if (!Number.isFinite(typed) || String(els.rawEdgeColourExpand?.value ?? "").trim() === "") return 0.5;
  return Math.min(3, Math.max(0, typed));
}

function renderRawHighlightState({ enabled }) {
  if (!els.rawHighlightGroup) return;
  if (els.rawEdgeColourControls) {
    els.rawEdgeColourControls.hidden = els.rawHighlightMethod.value !== "edge_colour_v1";
    const expand = rawEdgeColourExpand();
    els.rawEdgeColourControls.querySelectorAll("[data-edge-expand]").forEach((button) => {
      button.setAttribute("aria-pressed", String(Math.abs(Number(button.dataset.edgeExpand) - expand) < 1e-6));
      button.disabled = !enabled;
    });
    els.rawEdgeColourExpand.disabled = !enabled;
  }
  const modified = els.rawHighlightMethod.value !== "opposed_color_v1"
    || Math.abs(Number(els.rawHighlightThreshold.value) - 1) > 1e-8;
  els.rawHighlightBypass.classList.toggle("bypassed", !enabled);
  els.rawHighlightBypass.setAttribute("aria-pressed", String(enabled));
  els.rawHighlightGroup.classList.toggle("bypassed", !enabled);
  els.rawHighlightGroup.classList.toggle("modified", modified);
  els.rawHighlightMethod.disabled = !enabled;
  els.rawHighlightThreshold.disabled = !enabled;
  els.rawHighlightThresholdValue.textContent = Number(els.rawHighlightThreshold.value).toFixed(3);
  updateRangeVisual(els.rawHighlightThreshold);
}

function selectManualLensProfile(id) {
  if (id && ![...els.lensProfile.options].some(option => option.value === id)) {
    // A saved profile can be outside the current search results. Its ID
    // encodes the camera and lens names even if no correction was applied.
    const [maker, camera, , lensMaker, lens] = id.split("|");
    const option = document.createElement("option");
    option.value = id;
    option.textContent = lens ? `${maker} ${camera} · ${lensMaker} ${lens}`.trim() : id;
    els.lensProfile.append(option);
  }
  els.lensProfile.value = id || "";
}

async function loadLensProfiles() {
  const generation = ++state.lensProfileGeneration;
  const query = els.lensProfileSearch.value.trim();
  const response = await fetch(`/api/lens-profiles?q=${encodeURIComponent(query)}&limit=250`);
  const payload = await safeJson(response);
  if (generation !== state.lensProfileGeneration) return;
  if (!response.ok) return;
  const selected = els.lensProfile.value;
  els.lensProfile.innerHTML = "";
  const prompt = document.createElement("option");
  prompt.value = "";
  prompt.textContent = payload.profiles?.length ? "Choose a Lensfun profile" : "No matching profiles";
  els.lensProfile.append(prompt);
  for (const profile of payload.profiles || []) {
    const option = document.createElement("option");
    option.value = profile.id;
    option.textContent = `${profile.camera_maker} ${profile.camera_model} · ${profile.lens_maker} ${profile.lens_model}`.trim();
    option.title = `${profile.mount || "Unknown mount"} · ${profile.distortion ? "distortion" : "no distortion data"} · ${profile.chromatic_aberration ? "CA" : "no CA data"} · ${profile.vignetting ? "vignetting" : "no vignetting data"}`;
    els.lensProfile.append(option);
  }
  selectManualLensProfile(selected);
}

function optionalPositiveNumber(element) {
  const value = Number(element.value);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function renderRawSpeckControls() {
  if (els.rawSpeckThresholdRow) els.rawSpeckThresholdRow.hidden = !els.rawEvenOutSpecks?.checked;
  if (els.rawSpeckThreshold) {
    els.rawSpeckThreshold.disabled = !els.rawEvenOutSpecks?.checked || els.rawEvenOutSpecks.disabled;
    updateRangeVisual(els.rawSpeckThreshold);
  }
  if (els.rawSpeckThresholdValue) els.rawSpeckThresholdValue.textContent = `×${Number(els.rawSpeckThreshold?.value || 2.5).toFixed(1)}`;
}

// Resolved Lensfun provenance is not an editable setting.
function editableRawDevelopment(settings, session) {
  const cleanup = settings?.pixel_cleanup;
  const lens = settings?.lens;
  const mode = lens?.mode ?? (session?.source.suffix === ".dng"
    && session.metadata.extra?.raw_mosaiced === false ? "off" : "auto");
  return {
    pixel_cleanup: {
      remove_hot_pixels: cleanup?.remove_hot_pixels !== false,
      even_out_specks: cleanup?.even_out_specks !== false,
      speck_threshold: cleanup?.speck_threshold ?? 2.5,
    },
    lens: {
      mode,
      profile_id: mode === "manual" ? lens?.profile_id ?? null : null,
      distortion: lens?.distortion !== false,
      chromatic_aberration: lens?.chromatic_aberration !== false,
      vignetting: lens?.vignetting !== false,
      focal_length_mm: lens?.focal_length_mm ?? null,
      aperture: lens?.aperture ?? null,
      focus_distance_m: lens?.focus_distance_m ?? null,
    },
  };
}

function rawDevelopmentDraft() {
  const mode = els.lensMode.value;
  return {
    pixel_cleanup: {
      remove_hot_pixels: els.rawRemoveHotPixels.checked,
      even_out_specks: els.rawEvenOutSpecks.checked,
      speck_threshold: Number(els.rawSpeckThreshold.value),
    },
    lens: {
      mode,
      profile_id: mode === "manual" ? els.lensProfile.value || null : null,
      distortion: els.lensDistortion.checked,
      chromatic_aberration: els.lensChromaticAberration.checked,
      vignetting: els.lensVignetting.checked,
      focal_length_mm: optionalPositiveNumber(els.lensFocal),
      aperture: optionalPositiveNumber(els.lensAperture),
      focus_distance_m: optionalPositiveNumber(els.lensDistance),
    },
  };
}

function rawLensInvalidNumber() {
  return [els.lensFocal, els.lensAperture, els.lensDistance].find(({ validity }) =>
    validity?.badInput || validity?.rangeUnderflow || validity?.rangeOverflow);
}

function rawDevelopmentIsApplied() {
  return !rawLensInvalidNumber()
    && JSON.stringify(rawDevelopmentDraft()) === els.rawSettingsPanel.dataset.appliedRecipe;
}

function renderRawDevelopmentDraft() {
  renderRawSpeckControls();
  els.manualLensControls?.classList.toggle("hidden", els.lensMode?.value !== "manual");
  const panel = els.rawSettingsPanel?.dataset;
  const available = Boolean(panel?.appliedRecipe);
  if (!els.applyRawSettings) return;
  els.applyRawSettings.disabled = !available || state.rawDevelopmentApply?.sessionId === panel.sessionId;
  els.applyRawSettings.setAttribute("aria-pressed", String(available && rawDevelopmentIsApplied()));
}

function bindRawDevelopmentControls() {
  els.rawSettingsToggle?.addEventListener("click", () => {
    state.rawSettingsOpen = !state.rawSettingsOpen;
    renderRawImportControls(state.session);
  });
  const updateDraft = (event) => {
    if (event.target !== els.lensProfileSearch && event.target.matches("input, select")) {
      renderRawDevelopmentDraft();
    }
  };
  els.rawSettingsPanel?.addEventListener("input", updateDraft);
  els.rawSettingsPanel?.addEventListener("change", updateDraft);
  els.lensMode?.addEventListener("change", () => {
    if (els.lensMode.value === "manual" && els.lensProfile.options.length <= 1) loadLensProfiles();
  });
  let lensSearchTimer = 0;
  els.lensProfileSearch?.addEventListener("input", () => {
    window.clearTimeout(lensSearchTimer);
    lensSearchTimer = window.setTimeout(loadLensProfiles, 250);
  });
  els.applyRawSettings?.addEventListener("click", () => applyRawImportSettings());
}

function rawImportSettingsPayload({ includeDevelopmentDraft = true } = {}) {
  const settings = state.editDocument?.source?.raw_import_settings;
  const applied = editableRawDevelopment(settings, state.session);
  const development = includeDevelopmentDraft ? rawDevelopmentDraft() : applied;
  return {
    white_balance: "as_shot",
    demosaic: "ahd",
    ...development,
    lens: settings?.lens && JSON.stringify(development.lens) === JSON.stringify(applied.lens)
      ? settings.lens : { ...development.lens, database_version: null },
    highlight_reconstruction: (includeDevelopmentDraft && settings?.highlight_reconstruction) || {
      enabled: els.rawHighlightBypass?.getAttribute("aria-pressed") === "true",
      method: els.rawHighlightMethod?.value || "opposed_color_v1",
      clipping_threshold: Number(els.rawHighlightThreshold?.value || 1.0),
      edge_colour_expand_percent: rawEdgeColourExpand(),
    },
  };
}

async function applyRawImportSettings({ includeDevelopmentDraft = true } = {}) {
  if (!desktop || !isRawSession(state.session)) return;
  const sessionId = state.session.session_id;
  if (state.rawDevelopmentApply?.sessionId === sessionId) return;
  if (includeDevelopmentDraft) {
    if (rawDevelopmentIsApplied()) return;
    const invalid = rawLensInvalidNumber();
    if (invalid) {
      invalid.reportValidity();
      return;
    }
  }
  const sourcePath = sourcePathForClipboard();
  if (!sourcePath) {
    els.lensSettingsNote.dataset.tooltip = "Save or relink the durable source before re-development.";
    return;
  }
  const rawImportSettings = rawImportSettingsPayload({ includeDevelopmentDraft });
  if (rawImportSettings.lens.mode === "manual" && !rawImportSettings.lens.profile_id) {
    els.lensSettingsNote.dataset.tooltip = "Choose a manual Lensfun profile or switch to Auto/Off.";
    return;
  }
  // Capture the draft and owner before waiting for the grant.
  const flight = state.rawDevelopmentApply = { sessionId };
  const generation = state.importGeneration;
  renderRawDevelopmentDraft();
  try {
    const selection = await desktop.grantSourcePath(sourcePath);
    if (!selection || state.session?.session_id !== sessionId || state.importGeneration !== generation) return;
    await openStagedDesktopSource({
      ...selection,
      rawImportSettings,
      replaceSessionId: sessionId,
      checkRawReuse: !includeDevelopmentDraft,
      preserveRawDevelopmentDraft: !includeDevelopmentDraft,
    });
  } finally {
    if (state.rawDevelopmentApply === flight) {
      state.rawDevelopmentApply = null;
      renderRawDevelopmentDraft();
    }
  }
}

function defaultTransferValue(session) {
  const transfer = (session.source.transfer_function || "").toLowerCase();
  if (transfer.includes("pq")) return "pq";
  if (transfer.includes("hlg")) return "hlg";
  if (transfer.includes("srgb")) return "srgb";
  return "linear";
}

function interpretationPayload() {
  if (els.interpretationMode.value !== "manual") return { color_space: null, transfer_function: null, linear_reference: null };
  const mapped = interpretationPayloadFromColorSpace(els.interpretationColorSpace.value);
  const transfer = interpretationTransferPayload(els.interpretationTransfer.value, mapped.transfer_function);
  return {
    color_space: mapped.color_space,
    transfer_function: transfer,
    linear_reference: transfer === "LINEAR" ? els.interpretationLinearReference.value : null,
  };
}

function interpretationPayloadFromColorSpace(value) {
  if (value === "auto") return { color_space: null, transfer_function: null };
  return interpretationPayloadLegacy(value);
}

function interpretationTransferPayload(value, fallback) {
  if (value === "auto") return fallback ?? null;
  if (value === "pq") return "PQ";
  if (value === "hlg") return "HLG";
  if (value === "srgb") return "sRGB";
  return "LINEAR";
}

function interpretationPayloadLegacy(value) {
  if (value === "linear_acescg") return { color_space: "ACEScg", transfer_function: "LINEAR" };
  if (value === "linear_bt2020") return { color_space: "BT.2020", transfer_function: "LINEAR" };
  if (value === "linear_p3") return { color_space: "Display P3", transfer_function: "LINEAR" };
  return { color_space: "sRGB", transfer_function: "LINEAR" };
}

function overrideMessage(session) {
  if (session.source.interpretation_mode === "manual") return sourceInterpretationStatus(session);
  const note = session.metadata.extra?.color_space_note;
  if (note) return note;
  if (session.analysis.needs_color_override) return "This file needs a color interpretation override before export decisions are trustworthy.";
  return "Auto source interpretation looks consistent.";
}

function interpretationSummary(session) {
  if (isDevelopedRawSession(session)) return "Auto: camera-native RAW profile → ACEScg working";
  const mode = session.source.interpretation_mode === "manual" ? "Manual" : "Auto";
  const colorSpace = session.source.source_color_space || "unknown primaries";
  const transfer = session.source.transfer_function || "unknown transfer";
  return `${mode}: ${colorSpace} + ${transfer}`;
}

function openManualInterpretation() {
  if (!state.session) return;
  revealSourceRail();
  state.sourceSettingsOpen = true;
  els.interpretationMode.value = "manual";
  renderSourceSettingsVisibility();
  renderSourceSettingsControls();
  els.interpretationColorSpace.focus();
}

function renderInterpretationGate() {
  const needsReview = Boolean(state.session?.analysis?.needs_color_override);
  const visible = needsReview;
  if (!visible) return status.clear("source-interpretation");
  status.post({
    id: "source-interpretation",
    nodeId: "interpretation-gate",
    copyId: "interpretation-gate-copy",
    severity: "attention",
    message: `Source interpretation needs review — ${overrideMessage(state.session)}`,
    persistent: true,
    actions: [
      { label: "Set manually", id: "manual-interpretation", run: openManualInterpretation },
    ],
  });
}

function retireActiveSession(replacementSessionId = null, { preservePicture = false, retainPreview = false } = {}) {
  if (typeof flushDeferredDenoisePersist === "function") flushDeferredDenoisePersist();
  if (state.session?.session_id && state.session.session_id !== replacementSessionId) window.HDRGradeOpenFailed?.(state.session.session_id);
  suspendGradeInstruments();
  status.clear("match");
  status.clear("grade-save");
  state.scopeAwaitingPresentation = null;
  // End every document-owned timer, controller, selection, draft, and cache
  // before a replacement document is installed. Generations remain monotonic
  // so callbacks already queued by the browser cannot publish into the next
  // session even after their controller has been aborted.
  cancelRoiCatchUp();
  cancelRoiPanRefinement();
  clearNavigationThumbnail();
  window.clearTimeout(state.zoomRefinementTimer);
  state.zoomRefinementTimer = 0;
  clearZoomScopeRefresh();
  window.clearTimeout(state.localMaskDraftTimer);
  state.localMaskDraftTimer = 0;
  state.localMaskDraftController?.abort();
  state.localMaskDraftController = null;
  state.localMaskDraftPending = null;
  state.localMaskDraftGeneration += 1;
  state.localMaskDraftDirty = false;
  for (const pending of localComparisonMaskRequests.values()) {
    window.clearTimeout(pending.timer);
    pending.controller?.abort();
  }
  for (const pending of localAuthoritativeMaskRequests.values()) pending.controller?.abort();
  localAuthoritativeMaskRequests.clear();
  localComparisonMaskRequests.clear();
  localAuthoritativeMaskCache.clear();
  localComparisonMaskCache.clear();
  localComparisonCompositeCache.clear();
  localBrushMaskCanvasCache.clear();
  if (localMaskOverlayFrame) window.cancelAnimationFrame(localMaskOverlayFrame);
  localMaskOverlayFrame = 0;
  if (pathMarchingAntFrame) window.cancelAnimationFrame(pathMarchingAntFrame);
  pathMarchingAntFrame = 0;
  window.clearTimeout(state.pathMaskProgressTimer);
  state.pathMaskProgressTimer = 0;
  state.pathMaskProgressTarget = null;
  state.pathMaskProgressStartedAt = 0;
  state.selectedLocalId = null;
  state.selectedSubMaskId = null;
  state.pendingLocalAdjustment = null;
  state.localUnusedAdjustment = null;
  state.pendingSubMask = null;
  state.localTool = null;
  state.localCreationTool = null;
  state.localPointerGesture = null;
  state.localPathDraft = null;
  state.localPathCreatePendingId = null;
  state.selectedPathNode = null;
  state.hoveredPathTarget = null;
  state.localPathCursor = null;
  state.pathInvalidGesture = false;
  state.localBrushCursor = null;
  state.localBrushPreviewPinned = false;
  state.localBrushVisibleBounds = null;
  state.localAdjustmentMenuId = null;
  state.localShowMask = false;
  state.localHiddenGizmoIds.clear();
  state.denoiseNoiseView = false;
  state.localPreviewDirty = false;
  state.localMaskCommitDepth = 0;
  state.localMaskCommitRefreshPending = false;
  state.localMaskCommitSettlePending = false;
  state.localErase = false;
  if (!retainPreview) clearPreviewCache({ preservePicture });
}

async function cancelActiveImport() {
  if (!state.importInProgress && !state.gradeOpen) return;
  const libraryOpen = Boolean(state.gradeOpen?.fromLibrary);
  const loadingGrade = Boolean(state.gradeOpen);
  const jobId = state.activeImportJobId;
  const redeveloping = state.rawRedevelopGeneration === state.importGeneration;
  state.importGeneration += 1;
  const cancelledGeneration = state.importGeneration;
  if (redeveloping) state.rawRedevelopGeneration = cancelledGeneration;
  state.activeImportJobId = null;
  state.importInProgress = false;
  setImportCancelVisible(false);
  if (loadingGrade) {
    retireActiveSession();
    state.session = null;
    state.editDocument = null;
    state.documentDirty = false;
    state.gpuPreview?.resetSession();
    clearPreviewImage();
    clearComparisonPreview();
    drawHistogram(null);
  }
  setIndeterminatePreviewMessage("Cancelling import...");
  updateExportAvailability();
  if (jobId) {
    await projectIo.cancelImportJob(fetch, jobId).catch(() => null);
  }
  if (cancelledGeneration !== state.importGeneration) return;
  restoreGradeAfterRawRedevelopment(cancelledGeneration);
  finishCancelledImport();
  finishGradeOpen();
  if (libraryOpen) activateWorkflowTab("import");
}

function finishCancelledImport() {
  state.importInProgress = false;
  setImportCancelVisible(false);
  hidePreviewMessage();
  if (!state.session) clearPreviewImage();
  status.post({
    id: "import",
    severity: "success",
    message: state.session ? "Import cancelled. Current image kept." : "Import cancelled.",
  });
  updateExportAvailability();
}

