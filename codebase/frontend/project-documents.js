function sanitizeProjectFilename(value) {
  const base = (String(value || "Untitled").trim().replace(/[<>:"/\\|?*\x00-\x1F]/g, "_") || "Untitled").replace(/[. ]+$/, "");
  const stem = base.replace(/\.hdrfinisher$/i, "").split(".", 1)[0];
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(stem)) {
    throw new Error(`“${stem}” is a reserved Windows filename. Choose another project name.`);
  }
  return base.toLowerCase().endsWith(".hdrfinisher") ? base : `${base}.hdrfinisher`;
}

function projectOpenNeedsSourceRelink(payload) {
  return projectIo.needsSourceRelink(payload);
}

function photoOpenProgressStorage() {
  const desktop = window.hdrFinisherDesktop;
  if (desktop?.setOpenStageTimings) {
    // The desktop engine gets a different local port on each launch, so
    // origin-local storage would lose these samples on restart.
    return {
      getItem: () => JSON.stringify(state.openStageTimings ?? state.appPreferences?.openStageTimings ?? {}),
      setItem: (_, text) => {
        state.openStageTimings = JSON.parse(text);
        void desktop.setOpenStageTimings(state.openStageTimings).catch(error =>
          console.warn("Could not save photo opening estimates.", error));
      },
    };
  }
  try { return window.localStorage; } catch { return undefined; }
}

function beginPhotoOpenStatus(name, generation, { id = "import", kind, cancellable = false } = {}) {
  state.photoOpenStatus?.clear();
  const startedAt = performance.now();
  const estimate = window.HDROpenProgress.create(kind ||
    (/\.(arw|cr2|cr3|dng|nef|nrw|raf|rw2|orf|ori|pef|srw)$/i.test(name) ? "raw" : "image"),
    { storage: photoOpenProgressStorage(), startedAt });
  const opening = `Opening ${name}`;
  const success = id === "project-open" ? "Project opened." : "Source imported.";
  const ids = { nodeId: "preview-status", copyId: "preview-status-copy" };
  const cancel = [{ id: "cancel-import", label: "Cancel import", run: cancelActiveImport }];
  let label = id === "project-open" ? "Reading project" : "Preparing source";
  let targetSession = null, timer = 0;
  const current = () => state.photoOpenStatus === activity && generation === state.importGeneration;
  const publish = () => {
    if (!current()) { activity.clear(); return; }
    const elapsed = Math.floor((performance.now() - startedAt) / 1000);
    status.post({
      ...ids, id, severity: "progress",
      message: `${opening} · ${label} · ${elapsed} s${elapsed >= 10 ? " · still working normally" : ""}`,
      progressId: "preview-progress", progressLabel: opening, progress: estimate.value(),
      actions: cancellable ? cancel : [],
    });
  };
  const close = () => {
    window.clearInterval(timer);
    if (state.photoOpenStatus !== activity) return false;
    state.photoOpenStatus = null;
    return true;
  };
  const complete = (learn) => {
    if (!current() || !close()) return;
    estimate.finish({ learn });
    status.post({ id, severity: "success", message: success });
  };
  const activity = {
    current,
    isDrawing: () => current() && targetSession && targetSession === state.session?.session_id,
    canCancel: () => current() && cancellable,
    phase(next, text) {
      if (!current()) return;
      estimate.advance(next);
      if (text) label = text;
      publish();
    },
    job(job) {
      if (job.state === "ready") estimate.backendHistory(job.phase_history);
      const next = job.state === "ready" ? "draw" : window.HDROpenProgress.phaseGroup(job.phase || "queued");
      const text = job.state === "ready" ? "Drawing the photo" : job.phase_label || "Preparing source";
      activity.phase(next, text);
    },
    drawing(sessionId) {
      targetSession = sessionId;
      activity.phase("draw", "Drawing the photo");
    },
    presented(sessionId) {
      if (sessionId && targetSession === sessionId) complete(true);
    },
    retained: () => complete(false),
    clear() { if (close()) status.clear(id); },
    fail(message) {
      if (current() && close()) status.post({ id, severity: "error", message });
    },
    cancelled() {
      if (current() && close()) status.post({ id, severity: "success",
        message: state.session ? "Import cancelled. Current image kept." : "Import cancelled." });
    },
  };
  state.photoOpenStatus = activity;
  state.previewStatusEntry = null;
  status.clear("viewer");
  publish();
  timer = window.setInterval(publish, 200);
  return activity;
}

function beginProjectOpenStatus(label, generation) {
  const activity = beginPhotoOpenStatus(label, generation, { id: "project-open", kind: "project" });
  activity.phase("decode", "Reading project");
  return activity;
}

function syncProjectBadge() {
  window.HDRGradeSaving?.render();
  if (!els.badge) return;
  const projectName = state.projectPath
    ? String(state.projectPath).split(/[/\\]/).pop()
    : state.session?.source?.filename || "No project";
  els.badge.onclick = () => window.HDRGradeSaving?.reviewGradeNotice();
  els.badge.title = state.session?.grade_notice?.reason || "";
  els.badge.textContent = state.session?.grade_notice ? `${projectName} · Grade needs attention` : state.documentDirty ? `${projectName} · Unsaved` : projectName;
  els.badge.className = `badge ${state.documentDirty || state.session?.grade_notice ? "warn" : "neutral"}`;
}

function syncDesktopDocumentState() {
  syncProjectBadge();
  if (!desktop) return;
  const displayName = state.projectPath
    ? String(state.projectPath).split(/[/\\]/).pop()
    : state.session?.source?.filename || "Untitled";
  const payload = { path: state.projectPath || "", dirty: Boolean(state.documentDirty), displayName,
    sidecar: Boolean(window.HDRGradeSaving?.active()), conflict: Boolean(window.HDRGradeSaving?.conflict()) };
  const key = JSON.stringify(payload);
  if (key === state.desktopDocumentStateKey) return;
  state.desktopDocumentStateKey = key;
  desktop.setDocumentState(payload).catch((error) => {
    state.desktopDocumentStateKey = "";
    console.error("Desktop document state could not be synchronized.", error);
  });
}

function sourcePathForClipboard() {
  return state.editDocument?.source?.durable_path || null;
}

function syncCopySourcePathButton() {
  const sourcePath = sourcePathForClipboard();
  els.copySourcePath.disabled = !sourcePath;
  els.copySourcePath.textContent = "Copy path";
  els.copySourcePath.title = sourcePath
    ? "Copy the full source path"
    : "The original path is unavailable for browser-uploaded files";
}

async function copySourcePath() {
  const sourcePath = sourcePathForClipboard();
  if (!sourcePath) return;
  try {
    await writeClipboardText(sourcePath);
    els.copySourcePath.textContent = "Copied";
  } catch {
    els.copySourcePath.textContent = "Copy failed";
  }
}

function renderSourceFilename(filename) {
  els.sessionName.textContent = filename;
  els.sessionNameTooltip.textContent = filename;
  requestAnimationFrame(syncSourceFilenameOverflow);
}

function syncSourceFilenameOverflow() {
  const overflowed = els.sessionName.scrollHeight > els.sessionName.clientHeight + 1;
  els.sessionNameWrap.classList.toggle("has-overflow", overflowed);
  if (overflowed) {
    els.sessionName.tabIndex = 0;
    els.sessionName.setAttribute("aria-describedby", "session-name-tooltip");
  } else {
    els.sessionName.removeAttribute("tabindex");
    els.sessionName.removeAttribute("aria-describedby");
  }
}

function gradeDiagnosticPhoto() {
  const source = state.editDocument?.source;
  const path = source?.durable_path || state.gradeOpen?.path;
  const id = path || state.session?.session_id;
  return id ? { id, name: path?.split(/[\\/]/).at(-1) || source?.filename || state.session?.source?.filename } : null;
}

async function openDesktopSelection(selection) {
  if (!selection) return;
  if (selection.kind === "project") {
    await openProjectFromPath(selection);
    return;
  }
  renderExperimentalDngNote(selection);
  if (selection.path === state.editDocument?.source?.durable_path && window.HDRGradeSaving?.active() && !selection.replaceSessionId && (selection.itemKey || selection.path) === window.HDRGradeSaving.item()) {
    activateWorkflowTab("grade"); return;
  }
  if (!await confirmUnsavedTransition(`opening ${selection.path?.split(/[/\\]/).pop() || "another photo"}`)) return;
  if (selection.isCurrent && !selection.isCurrent()) return;
  await openStagedDesktopSource(selection);
}

function gradeOpenStage(stage, fields = {}) {
  const open = state.gradeOpen;
  if (!open) return;
  void fetch("/api/library/stopwatch", { method: "POST", keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify([{ stage, time: (performance.timeOrigin + performance.now()) / 1000,
      path: open.path, request: String(open.generation), duration_ms: performance.now() - open.started, ...fields }])
  }).catch(() => {});
}

// Release only the import whose pixels were actually presented. Backend
// readiness alone leaves Library work paused through upload and first draw.
const gradeOpening = window.HDRGradeOpening.create({fetch, socket:url=>new WebSocket(url),
  url:location.origin.replace(/^http/,"ws")+"/api/import-opening", current:id=>id===state.session?.session_id});
window.HDRGradeOpenPresented = sessionId => {
  void gradeOpening.acknowledge(sessionId);
  const activity = state.photoOpenStatus;
  if (activity) window.requestAnimationFrame(() => {
    if (sessionId === state.session?.session_id) activity.presented(sessionId);
  });
};
window.HDRGradeOpenFailed = sessionId => gradeOpening.retire(sessionId);
window.addEventListener("pagehide",()=>gradeOpening.close());
window.addEventListener("hdrfinisher:preview-presented", event => {
  if(event.detail?.generation===state.previewGeneration?.[event.detail.lane] && event.detail.lane===state.currentView)
    window.HDRGradeOpenPresented(event.detail.sessionId);
});

function finishGradeOpen() {
  state.gradeOpen = null;
  for (const panel of document.querySelectorAll(".source-rail, .grade-rail")) {
    panel.inert = state.activeWorkflow === "import";
    panel.removeAttribute("aria-busy");
  }
  renderSessionChrome();
  renderReadouts();
}

function restoreGradeAfterRawRedevelopment(generation) {
  if (generation !== state.importGeneration || generation !== state.rawRedevelopGeneration) return;
  state.rawRedevelopGeneration = null;
  const session = state.session;
  if (!session) return;
  const lane = state.currentView;
  const workGeneration = state.gradeWorkGeneration;
  if (state.acceptedPresentation) {
    state.acceptedPresentation = { ...state.acceptedPresentation, exact: false, sourceSerial: null };
  }
  state.gpuPreview?.resetSession(session.session_id);
  void settlePreview(lane, { applicationGeneration: state.previewGeneration[lane], preservePicture: true })
    .then(() => {
      if (generation === state.importGeneration && state.session === session && lane === state.currentView
        && workGeneration === state.gradeWorkGeneration) refreshOverlayAndScopesImmediately();
    })
    .catch(error => console.error("The retained Grade preview could not be restored.", error));
}

async function openStagedDesktopSource(selection) {
  const generation = claimSessionReplacement();
  const name = selection.path?.split(/[/\\]/).pop() || "photo";
  const openingStatus = beginPhotoOpenStatus(name, generation, { cancellable: true });
  const keepHighIso = Boolean(selection.replaceSessionId && state.gpuPreview?.highIsoSource
    && highIsoSensorKey(selection.rawImportSettings) === highIsoSensorKey(state.editDocument?.source?.raw_import_settings));
  if (!selection.replaceSessionId) {
    const canvas = els.previewCanvas, lane = state.currentView;
    const grainMethod = coveredGrainZoomMethod(lane);
    const keepPicture = Boolean(state.gradeOpen?.keepPicture || (state.activeWorkflow === "grade"
      && state.compareLayout === "single" && !state.comparePeekActive && !geometryDraftActive()
      && grainMethod && (hasMountedWholeBase(canvas, lane)
        || (state.acceptedPresentation?.grainRoute?.method === grainMethod
          && presentationCoversView(lane, state.acceptedPresentation)))));
    state.gradeOpen = { generation, path: selection.path, name, started: Number.isFinite(selection.clickedAt) ? selection.clickedAt - performance.timeOrigin : performance.now(), fromLibrary: selection.fromLibrary, keepPicture };
    gradeOpenStage("grade_open_started");
    retireActiveSession(null, { preservePicture: keepPicture });
    state.session = null;
    state.editDocument = null;
    state.documentDirty = false;
    state.renderCoordinator?.noteSource(null);
    state.gpuPreview?.resetSession();
    if (!keepPicture) clearPreviewImage();
    clearComparisonPreview();
    drawHistogram(null);
    for (const list of [els.technicalPreviewList, els.technicalSourceList, els.sourcePreviewList, els.previewOutputList, els.metadataList]) list?.replaceChildren();
    renderSourceFilename(name);
    state.importInProgress = true;
    activateWorkflowTab("grade");
    for (const panel of document.querySelectorAll(".source-rail, .grade-rail")) { panel.inert = true; panel.setAttribute("aria-busy", "true"); }
    renderSessionChrome();
    gradeOpenStage("grade_open_visible");
  } else {
    window.clearTimeout(state.zoomRefinementTimer);
    state.zoomRefinementTimer = 0;
    clearZoomScopeRefresh();
  }
  const diagnostics = globalThis.HDRDiagnostics;
  const action = diagnostics?.start("grade", "open_photo", { id: selection.path, name });
  const request = (url, options) => fetch(url, { ...options, headers: diagnostics?.headers(action, options?.headers) ?? options?.headers });
  if (state.gradeOpen?.generation === generation) state.gradeOpen.action = action;
  let openingJobId = null, completed = false;
  const finishForeground = selection.replaceSessionId ? window.HDRGradeForeground?.begin() : null;
  try {
    if (state.activeImportJobId) {
      await projectIo.cancelImportJob(fetch, state.activeImportJobId).catch(() => null);
    }
    if (generation !== state.importGeneration) return;
    await state.byteUploadQueue.catch(() => null);
    if (generation !== state.importGeneration) return;
    state.importInProgress = true;
    updateExportAvailability();
    if (selection.checkRawReuse && state.rawRedevelopGeneration == null && !state.globalEditSyncPending
      && !state.globalEditDirty) {
      const session = await projectIo.reuseRawApply(request, selection, state.editRevision).catch(() => null);
      if (generation !== state.importGeneration) return;
      if (session) {
        await activateDesktopSession(session, state.projectPath, generation, {
          replaceSessionId: selection.replaceSessionId, reuseRawSource: true,
          preserveRawDevelopmentDraft: selection.preserveRawDevelopmentDraft,
        });
        if (generation !== state.importGeneration) return;
        completed = true;
        return;
      }
    }
    const recoveryChoice = selection.replaceSessionId ? null : await window.HDRGradeSaving.prepare(selection);
    if (generation !== state.importGeneration || recoveryChoice === "removed-copy") return;
    if (selection.replaceSessionId) {
      state.rawRedevelopGeneration = generation;
      suspendGradeInstruments();
      for (const lane of ["hdr", "sdr"]) state.renderCoordinator?.cancelLane(lane, "superseded-by-source");
      for (const panel of document.querySelectorAll(".source-rail, .grade-rail")) {
        panel.inert = true;
        panel.setAttribute("aria-busy", "true");
      }
      state.gpuPreparedLane = { hdr: false, sdr: false };
      await state.gpuPreview?.releaseForSourceReplacement({ keepHighIso });
      if (generation !== state.importGeneration) return;
    }
    const { response, payload: initialJob } = await projectIo.createImportJob(request, {
      grant: selection.grant,
      rawImportSettings: selection.rawImportSettings,
      replaceSessionId: selection.replaceSessionId,
      itemKey: selection.itemKey,
      recovery: recoveryChoice === "restore",
      openingOwner: await gradeOpening.connect(),
    });
    let job = initialJob;
    if (generation !== state.importGeneration) {
      if (job?.job_id) await projectIo.cancelImportJob(fetch, job.job_id).catch(() => null);
      return;
    }
    if (!response.ok || !job?.job_id) {
      state.importInProgress = false;
      throw new Error(job?.detail || "The source file could not be opened.");
    }
    openingJobId = state.activeImportJobId = job.job_id;
    let firstPoll = true;
    while (generation === state.importGeneration && state.activeImportJobId === job.job_id) {
      if (job.state !== "error" && job.state !== "cancelled") openingStatus.job(job);
      if (job.state === "ready" && job.session_id) {
        const { response: sessionResponse, payload } = await projectIo.fetchSession(request, job.session_id);
        if (generation !== state.importGeneration || state.activeImportJobId !== job.job_id) return;
        state.activeImportJobId = null;
        state.importInProgress = false;
        if (!sessionResponse.ok || !payload?.session) {
          throw new Error(payload?.detail || "The completed source session could not be opened.");
        }
        for (const phase of job.phase_history || []) gradeOpenStage("grade_open_backend_stage", {
          work_stage: phase.phase, duration_ms: phase.duration_ms,
        });
        const retainedProjectPath = selection.replaceSessionId ? state.projectPath : "";
        const gradeSession = selection.replaceSessionId ? payload.session : await window.HDRGradeSaving.open(payload.session, selection.itemKey, () => generation === state.importGeneration, recoveryChoice);
        if (generation !== state.importGeneration) return;
        gradeOpenStage("grade_open_attached");
        state.rawRedevelopGeneration = null;
        await activateDesktopSession(gradeSession, retainedProjectPath, generation, {
          openingJobId, importedSessionId: job.session_id, replaceSessionId: selection.replaceSessionId,
          preserveRawDevelopmentDraft: selection.preserveRawDevelopmentDraft,
          keepHighIso,
        });
        if (generation !== state.importGeneration) return;
        gradeOpenStage("grade_open_controls");
        completed = true;
        finishGradeOpen();
        if (!selection.replaceSessionId) await recordSuccessfulMediaImport(selection.path);
        return;
      }
      if (job.state === "error" || job.state === "cancelled") {
        state.activeImportJobId = null;
        state.importInProgress = false;
        if (job.state === "error") throw new Error(job.error || "The source file could not be opened.");
        else finishCancelledImport();
        return;
      }
      if (!firstPoll) await new Promise((resolve) => window.setTimeout(resolve, 250));
      firstPoll = false;
      const { response: poll, payload } = await projectIo.pollImportJob(request, job.job_id);
      job = payload;
      if (!poll.ok) {
        state.activeImportJobId = null;
        state.importInProgress = false;
        throw new Error(job?.detail || "Import progress could not be read.");
      }
    }
  } catch (error) {
    if (generation !== state.importGeneration) return;
    action?.finish("error", { level: "error", route: "refused", reason: "source_open_failed" });
    gradeOpenStage("grade_open_failed");
    if (!selection.replaceSessionId) {
      retireActiveSession();
      state.session = null;
      state.editDocument = null;
      state.documentDirty = false;
      clearPreviewImage();
      drawHistogram(null);
    }
    state.importInProgress = false;
    finishGradeOpen();
    if (selection.fromLibrary) activateWorkflowTab("import");
    showUploadError(error.message || `Could not open ${name}.`);
  } finally {
    if (!completed) openingStatus.clear();
    finishForeground?.();
    action?.finish(completed ? "success" : "cancelled", completed ? {} : { route: "refused", reason: "source_open_cancelled" });
    if (!completed && openingJobId) void projectIo.cancelImportJob(fetch, openingJobId).catch(()=>{});
    if (generation === state.importGeneration) {
      state.importInProgress = false;
      state.activeImportJobId = null;
      restoreGradeAfterRawRedevelopment(generation);
      finishGradeOpen();
      updateExportAvailability();
    } else if (state.rawRedevelopGeneration === generation) {
      state.rawRedevelopGeneration = null;
    }
  }
}

function retainedRedevelopmentZoom(session) {
  const before = state.session.source;
  const after = session.source;
  const oldGeometry = state.adjustments?.shared?.geometry || {};
  const newGeometry = session.adjustments?.shared?.geometry || {};
  const sameOrientation = ["rotation", "flip_horizontal", "flip_vertical", "straighten_angle",
    "perspective_horizontal", "perspective_vertical", "perspective_rotate"]
    .every(key => (oldGeometry[key] || 0) === (newGeometry[key] || 0));
  const viewport = els.dropzone;
  if (state.zoomMode !== "custom" || !previewIsVisible() || state.cropMode || geometryDraftActive() || !sameOrientation
    || ![before.width, before.height, after.width, after.height, state.zoomPercent]
      .every(value => Number.isFinite(value) && value > 0)
    || (before.width > before.height && after.width < after.height)
    || (before.width < before.height && after.width > after.height)
    || !Number.isFinite(viewport.scrollLeft) || !Number.isFinite(viewport.scrollTop)) return null;

  return {
    percent: clamp(state.zoomPercent, MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT),
    left: viewport.scrollLeft,
    top: viewport.scrollTop,
  };
}

// stayOnTab: a background reload of the open photo (paste, outside change) keeps the current page.
async function activateDesktopSession(session, projectPath, openGeneration = null,
  { stayOnTab = false, openingJobId = null, importedSessionId = null, replaceSessionId = null, reuseRawSource = false, preserveRawDevelopmentDraft = false, keepHighIso = false } = {}) {
  const openingStatus = openGeneration !== null && state.photoOpenStatus?.current() ? state.photoOpenStatus : null;
  const redevelopment = Boolean(replaceSessionId && state.session?.session_id === replaceSessionId
    && session.session_id === replaceSessionId);
  const lane = redevelopment && state.currentView === "sdr" ? "sdr" : "hdr";
  const zoom = redevelopment ? retainedRedevelopmentZoom(session) : null;
  const applyDefaultWhite = !projectPath && !window.HDRGradeSaving?.hasGrade(session.session_id);
  const defaultWhite = Number(state.appPreferences?.defaultReferenceWhiteNits) === 100 ? 100 : 203;
  // A lane, draft or framing change still needs its usual redraw. When
  // the settled picture is already the one Apply would show, keep it too.
  const retainPreview = reuseRawSource && state.activeWorkflow === "grade"
    && (state.zoomMode === "fit" || zoom) && state.compareLayout === "single" && !state.comparePeekActive
    && !state.beforePeekWanted && !state.denoiseNoiseView && !state.denoiseRuntime[lane].showOriginal
    && !state.localPreviewDirty && !state.localMaskDraftDirty && !state.localPointerGesture
    && !state.cropMode && !geometryDraftActive() && !holdingNativeDenoisePictureForFit()
    && scopePresentationMatches(state.acceptedPresentation, lane) && viewerState().status === "ready"
    && (!applyDefaultWhite || session.edit_document.hdr_reference_white_nits === defaultWhite);
  retireActiveSession(session.session_id, { preservePicture: redevelopment || state.gradeOpen?.keepPicture, retainPreview });
  if (!reuseRawSource) gradeOpening.reset(openingJobId, importedSessionId);
  // Re-developing the open photo keeps its panels open (Steve, November 25).
  if (!stayOnTab && !redevelopment) collapseGradeModules();
  state.session = session;
  if (!retainPreview) openingStatus?.drawing(session.session_id);
  if (!retainPreview) state.renderCoordinator?.noteSource(session.session_id);
  state.importInProgress = false;
  if (els.rawSettingsPanel && !(redevelopment && preserveRawDevelopmentDraft)) delete els.rawSettingsPanel.dataset.appliedRecipe;
  state.adjustments = session.adjustments;
  state.editDocument = session.edit_document;
  loadDenoiseDocument(state.editDocument);
  state.editRevision = session.edit_revision || 0;
  recordAcknowledgedLocals(state.editDocument);
  state.documentDirty = Boolean(session.dirty);
  state.selectedLocalId = state.editDocument.local_adjustments[0]?.id || null;
  state.projectPath = projectPath || "";
  state.currentView = lane;
  state.zoomMode = zoom ? "custom" : "fit";
  state.zoomPercent = zoom?.percent ?? 100;
  if (!retainPreview) state.zoomReferenceFrame = null;
  if (applyDefaultWhite) await applyNewSessionPreferences();
  if (openGeneration !== null && openGeneration !== state.importGeneration) return;
  if (!reuseRawSource) state.gpuPreview?.resetSession(session.session_id, { keepHighIso: keepHighIso && redevelopment });
  if (!retainPreview) {
    if (state.gpuPreview) state.gpuPreview.deferDenoiseWarm = true;
    invalidatePreview("hdr", { markDirty: false });
    invalidatePreview("sdr", { markDirty: false });
  }
  activateWorkflowTab(stayOnTab ? state.activeWorkflow : "grade", { focus: false });
  renderSession();
  renderLocalAdjustments();
  seedExportFieldsFromSession();
  if (redevelopment) {
    if (holdingNativeDenoisePictureForFit()) clearDenoiseDetail();
    applyZoomGeometry();
    const viewport = els.dropzone;
    viewport.scrollLeft = clamp(zoom?.left ?? 0, 0, Math.max(0, viewport.scrollWidth - viewport.clientWidth));
    viewport.scrollTop = clamp(zoom?.top ?? 0, 0, Math.max(0, viewport.scrollHeight - viewport.clientHeight));
  }
  if (retainPreview) {
    openingStatus?.retained();
    refreshOverlayAndScopesImmediately();
    hidePreviewMessage();
    prepareInactivePreview();
    syncDesktopDocumentState();
    window.HDRGradeSaving?.activated(session, projectPath);
    return;
  }
  if (!redevelopment) prepareSavedHighIso(lane);
  let gpuReady = await renderGpuDraft(lane, { hideStatus: false, longEdge: settledProxyLongEdge() });
  if (openGeneration !== null && openGeneration !== state.importGeneration) return;
  // The first photo with a film stock waits for that stock's tables, and
  // their arrival re-renders the lane, superseding this draft. That is
  // cancellation, not a GPU failure: draw again on the GPU. Answering it with
  // the CPU preview took over two minutes for a 24 MP film-stock grade.
  if (!gpuReady && transientGpuRefusal()) {
    gpuReady = await renderGpuDraft(lane, { hideStatus: false, longEdge: settledProxyLongEdge() });
    if (openGeneration !== null && openGeneration !== state.importGeneration) return;
  }
  // A second supersession means newer scheduled work will present the frame.
  const sourceCapacityRefused = !gpuReady && previewSourceCapacityRefused();
  const useCpuPreview = !gpuReady && !transientGpuRefusal() && !sourceCapacityRefused;
  const denoiseFallback = useCpuPreview && state.denoise?.enabled;
  if (useCpuPreview) {
    const options = { denoiseFallback };
    if (zoom) await renderPreviewForLane(lane, true, settledProxyLongEdge(), options);
    else await refreshPreview(options);
  }
  if (openGeneration !== null && openGeneration !== state.importGeneration) return;
  gradeOpenStage("grade_open_first_frame");
  if(state.gpuPreview)state.gpuPreview.deferDenoiseWarm = false;
  requestAnimationFrame(()=>{
    if(denoiseFallback || state.currentView!==lane || state.session?.session_id!==session.session_id)return;
    if(state.acceptedPresentation?.generation!==state.previewGeneration[state.currentView]
        ||state.acceptedPresentation?.lane!==state.currentView)return;
    const native = Math.max(session.source.width, session.source.height);
    void state.gpuPreview?.warmDenoiseModel?.(session.session_id, lane, native);
  });

  void Promise.all([
    refreshOverlay(),
    refreshScopes(scopeLongEdge("settled"), { tier: "settled" }),
  ]).catch(error => {
    if (state.session?.session_id === session.session_id) console.error("Photo analysis could not finish.", error);
  });
  if (openGeneration !== null && openGeneration !== state.importGeneration) return;
  if (!denoiseFallback && !sourceCapacityRefused && state.denoise?.enabled) await recalculateDenoise(lane);
  if (openGeneration !== null && openGeneration !== state.importGeneration) return;
  if (!sourceCapacityRefused) hidePreviewMessage();
  prepareInactivePreview();
  if (!denoiseFallback && !sourceCapacityRefused && previewNeedsRefinement()) debouncePreview(lane);
  syncDesktopDocumentState();
  window.HDRGradeSaving?.activated(session, projectPath);
}

function documentTransitionToken() {
  return [
    state.session?.session_id || "",
    state.editRevision,
    state.globalEditGeneration,
    state.documentDirty ? "dirty" : "clean",
  ].join(":");
}

function rememberBrowserProject(path) {
  if (desktop) return;
  const projects = readBrowserRecentProjects().filter(item => item !== path);
  try { localStorage.setItem("hdr-finisher:recent-projects", JSON.stringify([path, ...projects].slice(0, 10))); }
  catch (error) { console.warn("The project could not be added to Recent projects.", error); }
}

function readBrowserRecentProjects() {
  try {
    const projects = JSON.parse(localStorage.getItem("hdr-finisher:recent-projects") || "[]");
    return Array.isArray(projects) ? projects.filter(path => typeof path === "string" && /\.hdrfinisher$/i.test(path)).slice(0, 10) : [];
  } catch { return []; }
}

async function showRecentProjects() {
  try {
    const projects = desktop ? await desktop.listRecentProjects() : readBrowserRecentProjects();
    const dialog = document.getElementById("recent-projects-dialog");
    const list = document.getElementById("recent-projects-list");
    list.replaceChildren();
    document.getElementById("recent-projects-empty").hidden = projects.length > 0;
    for (const path of projects) {
      const item = document.createElement("li"), button = document.createElement("button");
      button.type = "button";
      const name = document.createElement("strong"), location = document.createElement("span");
      name.textContent = path.split(/[/\\]/).pop(); location.textContent = path;
      button.append(name, location);
      button.addEventListener("click", async () => {
        dialog.close();
        try {
          const selection = desktop ? await desktop.grantProjectPath(path, "project-open") : { path };
          await openProjectFromPath(selection);
        } catch (error) { status.post({ id: "project-open", severity: "error", message: error.message }); }
      });
      item.append(button); list.append(item);
    }
    dialog.showModal();
  } catch (error) { status.post({ id: "project-open", severity: "error", message: error.message || "Recent projects could not be read." }); }
}

async function openProjectFromPath(desktopSelection = null) {
  if (!await confirmUnsavedTransition("open another project")) return;
  const confirmedDocument = documentTransitionToken();
  if (desktop) {
    const selection = desktopSelection || await chooseProjectPath(
      "project_open",
      state.appPreferences?.folders?.projectImport || "",
    );
    if (!selection) return;
    if (documentTransitionToken() !== confirmedDocument && !await confirmUnsavedTransition("open another project")) return;
    const replacementGeneration = claimSessionReplacement();
    const activeJobId = state.activeImportJobId;
    state.activeImportJobId = null;
    if (activeJobId) await projectIo.cancelImportJob(fetch, activeJobId).catch(() => null);
    await state.byteUploadQueue.catch(() => null);
    if (replacementGeneration !== state.importGeneration) return;
    const openGeneration = ++state.projectOpenGeneration;
    state.projectOpenController?.abort();
    const controller = new AbortController();
    state.projectOpenController = controller;
    let projectActivated = false;
    els.projectOpen.disabled = true;
    const openingStatus = beginProjectOpenStatus(selection.path?.split(/[\\/]/).pop() || "project", replacementGeneration);
    let resumeGradeSaving;
    try {
      await new Promise((resolve) => window.requestAnimationFrame(resolve));
      resumeGradeSaving = await window.HDRGradeSaving?.pauseForProjectOpen();
      if (openGeneration !== state.projectOpenGeneration) return;
      let result = await projectIo.openDesktopProject(fetch, {
        projectGrant: selection.grant,
        signal: controller.signal,
      }).catch((error) => error.name === "AbortError" ? null : Promise.reject(error));
      if (!result || openGeneration !== state.projectOpenGeneration) return;
      let { response, payload } = result;
      if (openGeneration !== state.projectOpenGeneration) return;
      if (!response.ok && projectOpenNeedsSourceRelink(payload)) {
        const source = await desktop.relinkSource();
        if (!source || openGeneration !== state.projectOpenGeneration) {
          return;
        }
        result = await projectIo.openDesktopProject(fetch, {
          projectGrant: selection.grant,
          sourceGrant: source.grant,
          signal: controller.signal,
        }).catch((error) => error.name === "AbortError" ? null : Promise.reject(error));
        if (!result || openGeneration !== state.projectOpenGeneration) return;
        ({ response, payload } = result);
      }
      if (openGeneration !== state.projectOpenGeneration) return;
      if (!response.ok || !payload?.session) {
        openingStatus.fail(responseErrorMessage(payload, "The project could not be opened."));
        return;
      }
      await activateDesktopSession(payload.session, selection.path, replacementGeneration);
      projectActivated = true;
      return;
    } catch (error) {
      if (error?.name !== "AbortError") {
        openingStatus.fail(error?.message || "The project could not be opened.");
      }
      return;
    } finally {
      resumeGradeSaving?.();
      if (openGeneration === state.projectOpenGeneration) {
        state.projectOpenController = null;
        els.projectOpen.disabled = false;
        if (!projectActivated) {
          hidePreviewMessage();
          openingStatus.clear();
        }
      }
    }
  }
  const path = desktopSelection?.path || await window.HDRDialogs.prompt(
    "Path to a .hdrfinisher project", state.projectPath || "",
    { title: "Open project", confirmLabel: "Open" },
  );
  if (!path) return;
  const replacementGeneration = claimSessionReplacement();
  await state.byteUploadQueue.catch(() => null);
  if (replacementGeneration !== state.importGeneration) return;
  const openingStatus = beginProjectOpenStatus(path.split(/[\\/]/).pop() || "project", replacementGeneration);
  let sourcePath = null;
  let projectActivated = false;
  let resumeGradeSaving;
  try {
    await new Promise((resolve) => window.requestAnimationFrame(resolve));
    resumeGradeSaving = await window.HDRGradeSaving?.pauseForProjectOpen();
    if (replacementGeneration !== state.importGeneration) return;
    let result = await projectIo.openPathProject(fetch, { path });
    if (replacementGeneration !== state.importGeneration) return;
    let { response, payload } = result;
    if (!response.ok && projectOpenNeedsSourceRelink(payload)) {
      sourcePath = await window.HDRDialogs.prompt(
        "The saved source is unavailable or changed. Select the matching original source path.",
        "", { title: "Relink source" },
      );
      if (!sourcePath || replacementGeneration !== state.importGeneration) return;
      result = await projectIo.openPathProject(fetch, { path, sourcePath });
      if (replacementGeneration !== state.importGeneration) return;
      ({ response, payload } = result);
    }
    if (!response.ok || !payload?.session) {
      openingStatus.fail(responseErrorMessage(payload, "The project could not be opened."));
      return;
    }
    await activateDesktopSession(payload.session, path, replacementGeneration);
    if (replacementGeneration !== state.importGeneration) return;
    projectActivated = true;
    rememberBrowserProject(path);
  } catch (error) {
    openingStatus.fail(error?.message || "The project could not be opened.");
  } finally {
    resumeGradeSaving?.();
    if (!projectActivated && replacementGeneration === state.importGeneration) {
      hidePreviewMessage();
      openingStatus.clear();
    }
  }
}

async function saveProjectToPath({ saveAs = false } = {}) {
  if (!saveAs && window.HDRGradeSaving?.active()) return window.HDRGradeSaving.save();
  if (saveAs && window.HDRGradeSaving?.active()) return window.HDRGradeSaving.saveProject();
  return saveProjectFileToPath({ saveAs });
}

async function saveProjectFileToPath({ saveAs = false } = {}) {
  if (!state.session) return false;
  const pendingApplied = await (state.editCommandQueue || Promise.resolve(true));
  const globalsApplied = pendingApplied === false ? false : await syncGlobalEditState();
  if (globalsApplied === false) {
    status.post({ id: "project-save", severity: "error", message: "The project could not be saved because the latest edit failed." });
    return false;
  }
  if (desktop) {
    const suggestedName = `${state.session.source.filename.replace(/\.[^.]+$/, "")}.hdrfinisher`;
    let selection = null;
    try {
      if (!saveAs && state.projectPath) {
        selection = await desktop.grantProjectPath(state.projectPath, "project-save");
      } else {
        const existing = splitOutputPath(state.projectPath);
        const initialDirectory = state.projectPath
          ? existing.directory
          : state.appPreferences?.folders?.projectSave || "";
        selection = await chooseProjectPath(
          "project_save",
          initialDirectory,
          state.projectPath ? `${existing.filename}.hdrfinisher` : suggestedName,
        );
      }
    } catch (error) {
      status.post({ id: "project-save", severity: "error", message: error?.message || "The project could not be saved." });
      return false;
    }
    if (!selection) return false;
    status.post({ id: "project-save", severity: "progress", message: "Saving project…", progress: "indeterminate" });
    let response;
    let payload;
    try {
      ({ response, payload } = await projectIo.saveDesktopProject(fetch, {
        sessionId: state.session.session_id,
        projectGrant: selection.grant,
      }));
    } catch (error) {
      status.post({ id: "project-save", severity: "error", message: error?.message || "The project could not be saved." });
      return false;
    }
    if (!response.ok) {
      status.post({
        id: "project-save",
        severity: "error",
        message: responseErrorMessage(payload, "The project could not be saved."),
      });
      return false;
    }
    state.projectPath = payload.path;
    state.editDocument = payload.document;
    loadDenoiseDocument(state.editDocument);
    state.documentDirty = false;
    syncCopySourcePathButton();
    syncDesktopDocumentState();
    syncProjectBadge();
    status.post({ id: "project-save", severity: "success", message: `Project saved · revision ${payload.revision}` });
    return true;
  }
  const path = await window.HDRDialogs.prompt(
    "Save project path", state.projectPath || `${state.session.source.filename}.hdrfinisher`,
    { title: "Save project", confirmLabel: "Save" },
  );
  if (!path) return false;
  let sourcePath = state.editDocument?.source?.durable_path || null;
  if (!sourcePath) {
    sourcePath = await window.HDRDialogs.prompt(
      "Path to the durable original source (the project stores no source pixels)",
      "", { title: "Durable source path" },
    );
    if (!sourcePath) return false;
  }
  status.post({ id: "project-save", severity: "progress", message: "Saving project…", progress: "indeterminate" });
  let response;
  let payload;
  try {
    ({ response, payload } = await projectIo.savePathProject(fetch, {
      sessionId: state.session.session_id,
      path,
      sourcePath,
    }));
  } catch (error) {
    status.post({ id: "project-save", severity: "error", message: error?.message || "The project could not be saved." });
    return false;
  }
  if (!response.ok) {
    status.post({
      id: "project-save",
      severity: "error",
      message: responseErrorMessage(payload, "The project could not be saved."),
    });
    return false;
  }
  state.projectPath = payload.path;
  rememberBrowserProject(payload.path);
  state.editDocument = payload.document;
  loadDenoiseDocument(state.editDocument);
  state.documentDirty = false;
  syncCopySourcePathButton();
  syncProjectBadge();
  status.post({ id: "project-save", severity: "success", message: `Project saved · revision ${payload.revision}` });
  return true;
}

async function confirmUnsavedTransition(actionLabel) {
  if (window.HDRGradeSaving?.active()) return window.HDRGradeSaving.leave(actionLabel);
  return window.HDRPhotoTransition.leaveCurrentPhoto({
    dirty: Boolean(state.session && state.documentDirty),
    save: () => saveProjectToPath({ saveAs: false }),
    choose: async () => {
      let choice = "cancel";
      if (desktop?.confirmUnsavedTransition) {
        choice = await desktop.confirmUnsavedTransition({ actionLabel });
      } else {
        // One three-way question, not two yes-or-no ones. Asking "save?" and then
        // "discard?" makes Cancel the answer to a question the user was never
        // shown, and it put two native modals in a row on the path that broke the
        // renderer's <select> handling.
        choice = await window.HDRDialogs.choose(
          `Save changes before you ${actionLabel}?`,
          [
            { label: "Cancel", value: "cancel", cancel: true },
            { label: "Discard", value: "discard", destructive: true },
            { label: "Save", value: "save", primary: true },
          ],
          { title: "Unsaved changes" },
        ) || "cancel";
      }
      return choice;
    },
  });
}

