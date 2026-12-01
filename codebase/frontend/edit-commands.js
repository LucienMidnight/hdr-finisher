function markGlobalEditDirty() {
  if (!state.session) return;
  if (typeof unlinkSdrCreativeDraft === "function") { unlinkSdrCreativeDraft(); renderLinkedSdrState(); }
  state.globalEditDirty = true;
  state.globalEditGeneration += 1;
  state.documentDirty = true;
  syncProjectBadge();
  updateExportAvailability();
}

function beginGlobalEditGesture(control) {
  if (!state.session || control?.dataset.historyGestureActive === "true") return;
  if (control) control.dataset.historyGestureActive = "true";
  state.globalEditHistorySequence += 1;
  state.globalEditHistoryGroup = `slider-${state.globalEditHistorySequence}`;
}

function endGlobalEditGesture(control) {
  if (control?.dataset.historyGestureActive !== "true") return;
  delete control.dataset.historyGestureActive;
  const group = state.globalEditHistoryGroup;
  // Flush the final optimistic value while the group is still attached. Any
  // settled syncs emitted during this drag and this final sync collapse into
  // one backend HistoryEntry.
  void syncGlobalEditState().finally(() => {
    if (state.globalEditHistoryGroup === group) state.globalEditHistoryGroup = null;
  });
}

function recordAcknowledgedLocals(documentState) {
  const signatures = new Map();
  const signature = window.HDRWebGPUPreview?.spatialMaskSignature;
  if (signature) {
    const visit = (localId, expression, path) => {
      if (!expression) return;
      signatures.set(`${localId}|${path}`, signature(expression));
      (expression.children || []).forEach((child, index) => visit(localId, child, path ? `${path}.${index}` : String(index)));
    };
    for (const local of documentState?.local_adjustments || []) visit(local.id, local.mask, "");
  }
  state.acknowledgedMaskSignatures = signatures;
}

/** Acknowledged spatial signature, null for a local the backend has not seen. */
function acknowledgedMaskSignature(localId, maskPath = "") {
  if (!state.acknowledgedMaskSignatures) return undefined;
  return state.acknowledgedMaskSignatures.get(`${localId}|${maskPath || ""}`) ?? null;
}

function stablePreviewJson(value) {
  return JSON.stringify(value ?? null, (key, entry) => (entry && typeof entry === "object" && !Array.isArray(entry)
    ? Object.fromEntries(Object.keys(entry).sort().map((name) => [name, entry[name]]))
    : entry));
}

function mergeLocalSdrMatchStatus(optimistic, acknowledged) {
  const recipe = locals => locals.map(({ sdr_match, name, ...local }) => local);
  const newerDraft = stablePreviewJson(recipe(optimistic)) !== stablePreviewJson(recipe(acknowledged));
  for (const local of optimistic) {
    const saved = acknowledged.find(item => item.id === local.id);
    if (local.sdr_match && saved?.sdr_match?.signature === local.sdr_match.signature) {
      local.sdr_match.out_of_date = newerDraft || saved.sdr_match.out_of_date;
    }
  }
}

/**
 * `refreshPreview` is true (always re-render on success), false, or
 * "if-changed": re-render only when the acknowledged document changes what the
 * preview draws. The optimistic edit already rendered its own values, so an
 * acknowledgement that matches them has nothing new to show.
 */
function queueEditCommand(commandType, payload = {}, targetId = null, { refreshPreview = true, globalEditGeneration = null, historyGroup = null, isCurrent = () => true } = {}) {
  if (state.gradeOpen) return Promise.resolve(false);
  if (["undo", "redo", "replace_document", "revert_rendition"].includes(commandType)) discardUnusedLocal();
  const sessionId = state.session?.session_id;
  if (commandType !== "set_global_adjustments" && state.globalEditDirty) {
    return syncGlobalEditState().then((applied) => state.session?.session_id === sessionId && applied && !state.globalEditDirty
      ? queueEditCommand(commandType, payload, targetId, { refreshPreview, globalEditGeneration, historyGroup, isCurrent })
      : false);
  }
  // Retouch changes repairs/source, not the global adjustment values. A
  // slider edit that arrives while it is queued or rendering owns those.
  const adjustmentGeneration = commandType === "set_repairs" ? state.globalEditGeneration : globalEditGeneration;
  const applied = globalThis.HDRGradeSaving?.queueing?.(sessionId);
  state.editCommandQueue = (state.editCommandQueue || Promise.resolve()).then(async () => {
    if (!sessionId || state.session?.session_id !== sessionId || !isCurrent()) return false;
    const response = await fetch(`/api/session/${state.session.session_id}/edit-commands`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ commands: [{ expected_revision: state.editRevision, command_type: commandType, target_id: targetId, history_group: historyGroup, payload }] }),
    });
    const result = await safeJson(response);
    if (state.session?.session_id !== sessionId) return false;
    if (response.status === 409) {
      await refreshEditState();
      throw new Error(result?.detail?.message || "The edit state changed in another request.");
    }
    if (!response.ok) throw new Error(result?.detail || "The local edit was rejected.");
    if (result.dirty) state.documentDirty = true;
    globalThis.HDRGradeSaving?.trackRecovery?.(sessionId, result);
    // Do not replace the object graph that a newer optimistic stroke is still
    // mutating. A response for an earlier queued commit otherwise detaches the
    // active gesture and can make its erase disappear on pointerup.
    const optimisticLocals = (state.localMaskCommitDepth > 0 || state.localPointerGesture)
      ? state.editDocument?.local_adjustments
      : null;
    const draftGeometry = geometryDraftActive() ? state.adjustments.shared.geometry : null;
    const previousGeometrySignature = geometrySignature();
    const shownInputs = refreshPreview === "if-changed"
      ? stablePreviewJson([state.adjustments, state.editDocument?.local_adjustments]) : null;
    const creativeBefore=stablePreviewJson([state.adjustments,state.editDocument?.local_adjustments,
      state.editDocument?.repairs,state.editDocument?.denoise,state.editDocument?.hdr_reference_white_nits]);
    const previousRepairs = JSON.stringify(state.editDocument?.repairs || []);
    const rawChanged = JSON.stringify(state.editDocument?.source?.raw_import_settings) !== JSON.stringify(result.document.source?.raw_import_settings);
    state.editRevision = result.revision;
    state.editDocument = result.document;
    state.session.repair_rendering = result.repair_rendering || [];
    if (rawChanged) {
      const { response, payload } = await projectIo.fetchSession(fetch, sessionId);
      const session = payload?.session;
      if (!response.ok || !session) throw new Error("Could not refresh the re-developed RAW source.");
      if (state.session?.session_id !== sessionId || state.editRevision !== result.revision) return false;
      state.session = session;
      state.renderCoordinator?.noteSource(sessionId);
      state.gpuPreview?.resetSession(sessionId);
      state.gpuPreparedLane = { hdr: false, sdr: false };
      resetLocalSourceMasks();
      clearNavigationThumbnail();
      for (const lane of ["hdr", "sdr"]) {
        invalidateDenoisePreparation(lane, { dirty: true });
      }
      renderRawImportControls(session);
    }
    await resetRepairSource(previousRepairs, result.document, result.source_epoch);
    if (state.session?.session_id !== sessionId || state.editRevision !== result.revision) return false;
    // A Denoise-only acknowledgement cannot own a newer Global draft, such
    // as the shared Local eye while its save waits behind this response.
    const preserveNewerGlobalEdit = adjustmentGeneration === null
      ? commandType === "set_denoise_settings" && Boolean(state.globalEditDirty || state.globalEditSyncPending)
      : adjustmentGeneration !== state.globalEditGeneration;
    const optimisticAdjustments = preserveNewerGlobalEdit ? state.adjustments : null;
    if (optimisticAdjustments && commandType === "set_denoise_settings"
      && result.document.global_adjustments?.sdr?.linked_to_hdr === false) {
      // Editing SDR Denoise independently can unlink it. Keep the newer
      // Global values without accidentally restoring the old SDR link on save.
      if (optimisticAdjustments.sdr) optimisticAdjustments.sdr.linked_to_hdr = false;
      const sync = state.globalEditSyncPayload;
      if (sync?.sessionId === sessionId && sync.adjustments.sdr) sync.adjustments.sdr.linked_to_hdr = false;
    }
    recordAcknowledgedLocals(result.document);
    if (commandType === "replace_document") loadDenoiseDocument(state.editDocument);
    if (optimisticLocals) {
      mergeLocalSdrMatchStatus(optimisticLocals, result.document.local_adjustments);
      state.editDocument.local_adjustments = optimisticLocals;
    }
    if (optimisticAdjustments) state.editDocument.global_adjustments = optimisticAdjustments;
    state.documentDirty = preserveNewerGlobalEdit || Boolean(result.dirty);
    state.adjustments = optimisticAdjustments || result.document.global_adjustments;
    if (state.localSdrUnlinkPending?.sessionId === sessionId) {
      if (["update_local", "create_local", "undo", "redo", "replace_document", "revert_rendition"].includes(commandType)) {
        state.localSdrUnlinkPending = null;
      } else if (commandType === "set_global_adjustments" && state.adjustments.sdr.linked_to_hdr) {
        state.adjustments.sdr.linked_to_hdr = false;
      }
    }
    if (draftGeometry) state.adjustments.shared.geometry = draftGeometry;
    const geometryChanged = geometrySignature() !== previousGeometrySignature;
    if (geometryChanged) state.geometryPresentationPending = true;
    if (state.geometryTransformHandoffSignature
      && state.geometryTransformHandoffSignature !== geometrySignature()) {
      state.geometryTransformHandoffSignature = null;
      clearRotateDraftTransformProperties();
      clearInteractiveStraightenPreview();
    }
    renderLocalAdjustments();
    if (commandType === "undo" || commandType === "redo" || commandType === "revert_rendition") {
      // History and revert responses replace the complete serialized edit document. Keep
      // the visible controls in the same transaction as the state and preview;
      // otherwise the pixels move while sliders retain their pre-history values.
      loadDenoiseDocument(state.editDocument);
      if (!localAdjustments().some((local) => local.id === state.selectedLocalId)) {
        state.selectedLocalId = localAdjustments()[0]?.id || null;
        renderLocalAdjustments();
      }
      els.hdrReferenceWhite.value = String(projectReferenceWhiteNits());
      renderLaneChrome();
      syncCurveControlsFromState();
      drawCurveEditor();
      drawToneEqualizerEditor(state.currentView);
      renderOverlayPresetNote();
      updateExportAvailability();
    }
    // A global-edit save used to
    // start a new render generation for values already on screen, both during
    // a drag (the scope pass saves) and after release, where it cost a
    // duplicate render and the settle debounce before the settled pass.
    const previewInputsChanged = rawChanged || (refreshPreview === "if-changed"
      ? stablePreviewJson([state.adjustments, state.editDocument?.local_adjustments]) !== shownInputs
      : refreshPreview);
    const framingOnlyHistory=!rawChanged && ["undo","redo"].includes(commandType) && creativeBefore===stablePreviewJson([
      state.adjustments,state.editDocument?.local_adjustments,state.editDocument?.repairs,
      state.editDocument?.denoise,state.editDocument?.hdr_reference_white_nits]);
    if (typeof window.HDRPhotoFramingUI!=="undefined") {
      window.HDRPhotoFramingUI.render();applyZoomGeometry();window.HDRProofing?.invalidate();
    }
    if (geometryChanged || (previewInputsChanged && !framingOnlyHistory)) {
      invalidatePreview("hdr", { local: true });
      invalidatePreview("sdr", { local: true });
      debouncePreview(state.currentView);
    }
    if (status.get("edit")?.severity === "error") {
      if (result.recovery_durable === false) status.clear?.("edit");
      else status.post({ id: "edit", severity: "success", message: "Edits saved." });
    }
    return true;
  }).catch((error) => {
    console.error(error);
    status.post({ id: "edit", severity: "error", message: error.message });
    return false;
  }).finally(() => applied?.());
  return state.editCommandQueue;
}

async function syncGlobalEditState() {
  // Dropdown highlights are preview-only, never document/history writes.
  if (state.filmSelectDraft) return true;
  if (!state.session) return true;
  const sessionId = state.session.session_id;
  // Perspective owns a transaction-local copy represented in the shared
  // adjustment object for transient previews. Never persist it before Apply.
  if (geometryDraftActive()) return true;
  if (!state.globalEditDirty) {
    const pending = state.globalEditSyncPending;
    if (!pending) return true;
    const applied = await pending;
    if (state.session?.session_id !== sessionId) return false;
    if (!applied) return false;
    return state.globalEditDirty || state.globalEditSyncPending ? syncGlobalEditState() : true;
  }
  state.globalEditDirty = false;
  const generation = state.globalEditGeneration;
  const historyGroup = state.globalEditHistoryGroup;
  const adjustments = JSON.parse(JSON.stringify(state.adjustments));
  if (state.localSdrUnlinkPending?.sessionId === sessionId
    && linkedSdrCreativeSignature(adjustments.sdr) === state.localSdrUnlinkPending.creative) {
    adjustments.sdr.linked_to_hdr = true;
  }
  // A plain global save only re-renders if the backend's document differs from
  // the optimistic values already drawn.
  const sync = { sessionId, adjustments };
  const pending = queueEditCommand("set_global_adjustments", { adjustments }, null, {
    globalEditGeneration: generation, historyGroup, refreshPreview: "if-changed",
  });
  state.globalEditSyncPayload = sync;
  state.globalEditSyncPending = pending;
  const applied = await pending;
  if (state.globalEditSyncPayload === sync) state.globalEditSyncPayload = null;
  if (state.session?.session_id !== sessionId) return false;
  if (state.globalEditSyncPending === pending) state.globalEditSyncPending = null;
  if (!applied) state.globalEditDirty = true;
  globalThis.HDRGradeSaving?.render?.();
  if (!applied && state.perspectiveApplyOperation?.signature === geometrySignature()) {
    setPerspectiveStatus("Perspective changes could not be saved. Try Reset again or review the edit error.", "failed");
  }
  if (!applied) return false;
  return state.globalEditDirty || state.globalEditSyncPending ? syncGlobalEditState() : true;
}

async function resetRepairSource(previousRepairs, documentState, sourceEpoch) {
  if (previousRepairs === JSON.stringify(documentState.repairs || [])) return;
  // Only enabled recipes and their order affect native repair pixels.
  // A different RAW source is reset independently by its import/edit path.
  const oldRepairs = JSON.parse(previousRepairs).filter(r => r.enabled);
  const newRepairs = (documentState.repairs || []).filter(r => r.enabled);
  const changedRepairs = (from, to) => from.filter(record => !to.some(r =>
    r.id === record.id && stablePreviewJson(r.recipe) === stablePreviewJson(record.recipe)));
  const oldIds = new Set(oldRepairs.map(r => r.id));
  const newIds = new Set(newRepairs.map(r => r.id));
  const reordered = JSON.stringify(oldRepairs.filter(r => newIds.has(r.id)).map(r => r.id)) !==
    JSON.stringify(newRepairs.filter(r => oldIds.has(r.id)).map(r => r.id));
  const records = reordered ? [...oldRepairs, ...newRepairs] :
    [...changedRepairs(oldRepairs, newRepairs), ...changedRepairs(newRepairs, oldRepairs)];
  if (!records.length) return;

  state.repairSourceGeneration = (state.repairSourceGeneration || 0) + 1;
  const sessionId = state.session.session_id, revision = state.editRevision;
  const displayed = state.acceptedPresentation;
  const fitSource = state.zoomMode === "fit" && displayed?.exact && displayed.lane === state.currentView
    ? displayed : null;
  state.gpuPreparedLane = { hdr: false, sdr: false };
  resetLocalSourceMasks();
  clearNavigationThumbnail();
  for (const lane of ["hdr", "sdr"]) {
    invalidateDenoisePreparation(lane, { dirty: true });
    invalidatePreview(lane, { local: true });
  }
  renderLaneChrome();
  const renderer = state.gpuPreview;
  if (renderer) await HDRSourceTransport.refreshRepairs(renderer, {
    sessionId, editRevision: revision, fitSource, sourceEpoch,
    sourceSize: [state.session.source.width, state.session.source.height],
    geometry: documentState.global_adjustments.shared.geometry,
    records,
    isCurrent: () => state.session?.session_id === sessionId && state.editRevision === revision,
  });
}

function resetLocalSourceMasks() {
  state.localMaskDraftController?.abort();
  state.localMaskDraftGeneration += 1;
  for (const pending of localAuthoritativeMaskRequests.values()) pending.controller?.abort();
  localAuthoritativeMaskRequests.clear();
  for (const pending of localComparisonMaskRequests.values()) pending.controller?.abort();
  localComparisonMaskRequests.clear();
  localAuthoritativeMaskCache.clear();
  localComparisonMaskCache.clear();
  localComparisonCompositeCache.clear();
}

async function refreshEditState({ preserveLocalDraft = false } = {}) {
  if (!preserveLocalDraft) state.localSdrUnlinkPending = null;
  if (!state.session) return;
  const sessionId = state.session.session_id;
  const optimisticLocals = preserveLocalDraft
    ? state.editDocument?.local_adjustments
    : null;
  const response = await fetch(`/api/session/${state.session.session_id}/edit-state`);
  const result = await safeJson(response);
  if (!response.ok || state.session?.session_id !== sessionId) return;
  if (result.dirty) state.documentDirty = true;
  globalThis.HDRGradeSaving?.trackRecovery?.(sessionId, result);
  const draftGeometry = geometryDraftActive() ? state.adjustments.shared.geometry : null;
  const previousGeometrySignature = geometrySignature();
  const previousRepairs = JSON.stringify(state.editDocument?.repairs || []);
  state.editRevision = result.revision;
  state.editDocument = result.document;
  await resetRepairSource(previousRepairs, result.document, result.source_epoch);
  if (state.session?.session_id !== sessionId || state.editRevision !== result.revision) return;
  recordAcknowledgedLocals(result.document);
  loadDenoiseDocument(state.editDocument);
  if (optimisticLocals) state.editDocument.local_adjustments = optimisticLocals;
  state.documentDirty = state.globalEditDirty || Boolean(result.dirty);
  state.adjustments = result.document.global_adjustments;
  if (draftGeometry) state.adjustments.shared.geometry = draftGeometry;
  if (state.geometryPresentationPending || geometrySignature() !== previousGeometrySignature) {
    state.geometryPresentationPending = true;
    invalidatePreview("hdr", { local: true });
    invalidatePreview("sdr", { local: true });
    debouncePreview(state.currentView);
  }
  // Rebuilding the active range input releases pointer capture. Keep the
  // existing control alive while its optimistic local object is still in use.
  if (!preserveLocalDraft) renderLocalAdjustments();
}

