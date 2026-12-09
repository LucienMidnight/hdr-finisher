/* Settings-file saving is independent of Grade's rendering and edit commands. */
(() => {
  let current = null, currentPath = null, currentName = null, readySession = null, loadedGrade = false, result = {}, busy = false, saving = false, lastChange = 0, lastToken = "", asking = false, leaving = false, conflictShown = false;
  // Reopening the same photo is a new attachment. Loading its chosen grade
  // can replace the backend session ID without changing the attachment.
  let attachment = null;
  let replacement = null;
  const sessionIsCurrent = id => id === current && id === state.session?.session_id;
  const replacing = () => Boolean(replacement && sessionIsCurrent(replacement.id));
  const byId = id => document.getElementById(id);
  let recovery = null, observedSession = null;
  const queuedEdits = new Map();
  function queueing(id) {
    if (!id || id !== current) return;
    queuedEdits.set(id, (queuedEdits.get(id) || 0) + 1);
    render();
    return () => {
      const count = queuedEdits.get(id);
      if (count > 1) queuedEdits.set(id, count - 1);
      else queuedEdits.delete(id);
      render();
    };
  }
  const applying = () => Boolean(queuedEdits.get(current) || state.globalEditDirty || state.globalEditSyncPending
    || state.deferredDenoisePersist || state.denoiseSyncPending);
  function rememberRecovery(id, reply) {
    const ticket = reply?.recovery_ticket;
    if (id !== current || ticket == null || recovery?.id === id && ticket < recovery.ticket) return false;
    const durable = reply.recovery_durable || (recovery?.id === id && recovery.ticket === ticket && recovery.durable);
    recovery = { id, ticket, durable };
    return true;
  }
  function trackRecovery(id, reply) {
    if (rememberRecovery(id, reply)) render();
  }
  function readSessionRecovery() {
    // RAW Apply and Source Interpretation publish a full session payload,
    // rather than going through the edit-command acknowledgement.
    const session = state.session;
    if (!session || session === observedSession || session.session_id !== current) return;
    observedSession = session;
    rememberRecovery(session.session_id, session);
  }
  const recoveryPending = () => Boolean(recovery && recovery.id === current && !recovery.durable);
  const autosave = () => state.appPreferences?.gradeAutosave !== false;
  const renderText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  async function command(action, detail = {}, id = current) {
    const response = await fetch(`/api/library/grade/${id}`, { method: "POST",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...detail }) });
    const payload = await response.json();
    if (!response.ok) throw new Error(projectIo.responseErrorMessage(payload, "The grade could not be saved."));
    trackRecovery(id, payload);
    return payload;
  }
  function render() {
    readSessionRecovery();
    const auto = autosave();
    const button = byId("grade-autosave");
    button.setAttribute("aria-pressed", String(auto));
    renderText(button.querySelector("span"), auto ? "Autosave on" : "Autosave off");
    const visible = Boolean(current && state.session?.session_id === current);
    byId("grade-saving-controls").hidden = !visible;
    if (!visible) return;
    if (Object.hasOwn(result, "name")) currentName = result.name ? `${state.session.source.filename} · ${result.name}` : null;
    renderText(els.sessionName, currentName || state.session.source.filename);
    const dirty = state.documentDirty;
    const token = `${state.editRevision}:${state.globalEditGeneration}:${dirty}`;
    if (token !== lastToken) { lastToken = token; lastChange = performance.now(); if (dirty) window.HDRGradeLibraryPictures?.changed(`${state.session?.session_id}:${state.previewGeneration.hdr}:${state.previewGeneration.sdr}:${state.globalEditGeneration}`); }
    renderText(byId("grade-save-state"), replacing() ? "Loading the file's grade…"
      : result.grade_notice ? "Saving paused — grade needs attention" : result.copy_removed ? "Saving paused — virtual copy removed" : result.conflict ? "Saving paused — grade changed elsewhere"
      : applying() || recoveryPending() ? "Saving…"
      : result.reason ? "Waiting to write settings — grade kept safely in the Library"
      : saving || result.pending ? "Saving…" : dirty ? "Unsaved changes"
      : auto ? "All changes saved" : "No unsaved changes");
    byId("grade-save-now").hidden = byId("grade-revert-saved").hidden = auto || !dirty;
    byId("grade-resolve-conflict").hidden = !result.conflict;
    const dot = byId("grade-unsaved-dot");
    dot.hidden = !dirty && !result.conflict && !recoveryPending();
  }
  async function flush({ durable = true } = {}) {
    const id = current;
    while (true) {
      // A released Clean Grain control can still be waiting for its preview
      // warmup rather than the edit queue. Save the settings, not the warmup.
      if ((state.deferredDenoisePersist || state.denoiseSyncPending) && !await syncDenoiseEditState())
        throw new Error("The latest edit could not be saved. Your grade remains open.");
      const queue = state.editCommandQueue;
      if (await (queue || Promise.resolve(true)) === false || await syncGlobalEditState() === false)
        throw new Error("The latest edit could not be saved. Your grade remains open.");
      if (queue !== state.editCommandQueue || state.deferredDenoisePersist || state.denoiseSyncPending) continue;
      readSessionRecovery();
      if (!durable || !id || id !== current || !recoveryPending()) return;
      const generation = state.globalEditGeneration, waiting = recovery;
      const acknowledged = await command("durability", {}, id);
      // A Library revert or discard may have retired the ticket entirely.
      if (acknowledged.recovery_ticket === null && recovery === waiting) recovery = null;
      if (!recoveryPending() && queue === state.editCommandQueue && generation === state.globalEditGeneration
        && !state.deferredDenoisePersist && !state.denoiseSyncPending) return;
    }
  }
  async function load(grade, id, revision) {
    const attached = attachment;
    // `load` replaces the only backend editing session. Discarding its reply
    // would strand edits against the retired session, so fence input before
    // sending it, not just before installing the reply.
    const { promise, resolve } = Promise.withResolvers();
    const pending = replacement = { id, promise };
    try {
      render();
      const payload = await command("load", { document: grade, expected_revision: revision }, id);
      if (attached !== attachment || !sessionIsCurrent(id)) return false;
      const next = current = payload.session.session_id;
      recovery = null;
      loadedGrade = true;
      result = {};
      await activateDesktopSession(payload.session, "", state.importGeneration, { stayOnTab: true });
      if (attached !== attachment || !sessionIsCurrent(next)) return false;
      syncDesktopDocumentState();
      render();
      return true;
    } finally {
      if (replacement === pending) {
        replacement = null;
        globalThis.wakeNavigationThumbnail?.();
      }
      resolve();
    }
  }
  function chooseRemovedCopy(name, { open = false, allowDefer = false } = {}) {
    return window.HDRDialogs.choose(
      `The virtual copy for ${name} was removed elsewhere. Your grade is still in the Library. Restore the copy with your grade?`,
      [...(open ? [{ label: "Cancel", value: "cancel", cancel: true }] : []),
       ...(allowDefer ? [{ label: "Restore later", value: "later", cancel: !open }] : []),
       { label: "Restore virtual copy", value: "restore_copy", primary: true }],
      { title: "Virtual copy removed elsewhere" });
  }
  async function offerRemovedCopy(path) {
    const name = path.split("|copy|", 1)[0].split(/[/\\]/).pop() || "photo";
    if (await chooseRemovedCopy(name, { allowDefer: true }) !== "restore_copy") return;
    const response = await fetch("/api/library/restore-removed-copy", { method: "POST",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ paths: [path] }) });
    const payload = await response.json();
    if (!response.ok) throw new Error(projectIo.responseErrorMessage(payload, "The copy could not be queued for restoration."));
    status.post({ id: "grade-save", severity: "info", message: "Restoring the virtual copy. See Library Activity for progress." });
  }
  let conflictReply = null;
  const leaveStayedOpen = (detail, actionLabel) => {
    status.post({ id: "grade-save", severity: "attention",
      message: actionLabel === "closing the app" ? `The app stayed open. ${detail}` : `The grade stayed open. ${detail}` });
    return false;
  };
  async function resolve({ allowDefer = false, actionLabel, onBlocked } = {}) {
    const blocked = detail => {
      onBlocked?.();
      return leaveStayedOpen(detail, actionLabel);
    };
    if (asking) return blocked("A grade choice is already open.");
    asking = true;
    let finishReply;
    const id = current;
    const attached = attachment;
    const isCurrent = () => attached === attachment && sessionIsCurrent(id);
    try {
      await flush();
      if (!isCurrent()) return blocked("The current photo changed while checking the grade.");
      const checked = await command("check", { unsaved: state.documentDirty }, id);
      if (!isCurrent()) return blocked("The current photo changed while checking the grade.");
      result = checked;
      if (!result.conflict) { conflictShown = false; return true; }
      conflictShown = true;
      const name = currentName || state.session.source.filename;
      const choice = checked.copy_removed ? await chooseRemovedCopy(name, { open: true, allowDefer }) : await window.HDRDialogs.choose(
        `The grade for ${name} changed elsewhere while you were working. Nothing was overwritten. Choose which grade to use; the other will be kept as the previous grade. Keep both brings the file's grade in as a virtual copy.`,
        [{ label: "Cancel", value: "cancel", cancel: true },
         { label: "Keep both", value: "both" }, { label: "Use the file's grade", value: "file" }, { label: "Keep my grade", value: "mine", primary: true }],
        { title: "Grade changed elsewhere" });
      if (!isCurrent()) return blocked("The current photo changed while waiting for your choice.");
      if (choice === "later") {
        await flush();
        return isCurrent() ? "later" : blocked("The current photo changed while keeping the draft.");
      }
      // The dialog has closed, but a new leave must see the settled reply.
      conflictReply = new Promise(resolve => { finishReply = resolve; });
      const generation = state.globalEditGeneration;
      const resolved = await command("resolve", { choice: choice || "cancel",
        external_fingerprint: checked.external_fingerprint, expected_revision: checked.revision }, id);
      if (!isCurrent()) return blocked("The current photo changed while applying your choice.");
      result = resolved;
      if (!result.conflict) conflictShown = false;
      if (!choice || choice === "cancel") return actionLabel ? blocked("You cancelled the grade choice.") : false;
      if (result.changed_again || result.resolution_retry || result.conflict)
        return blocked(result.resolution_message || "The grade conflict is still unresolved. Review it before trying again.");
      if (applying() || generation !== state.globalEditGeneration || result.revision !== state.editRevision)
        return blocked("The grade was edited again. The newer edits are still open.");
      if (result.reload) {
        if (!await load(result.grade, id, result.revision)) return blocked("The file's grade did not finish loading.");
      }
      else state.documentDirty = Boolean(result.dirty);
      if (resolved.resolution_message) status.post({ id: "grade-save", severity: "info", message: resolved.resolution_message });
      return true;
    } catch (error) {
      return blocked(error.message);
    } finally {
      conflictReply = null;
      finishReply?.();
      asking = false;
      render();
      syncDesktopDocumentState();
    }
  }
  let tickFlight = Promise.resolve(), revertFlight = Promise.resolve(), saveFlight = null;
  let projectOpenPauses = 0;
  async function pauseForProjectOpen() {
    projectOpenPauses += 1;
    // Drain a check/save already in flight before the backend replaces its session.
    await tickFlight;
    await saveFlight;
    let released = false;
    return () => { if (!released) { released = true; projectOpenPauses -= 1; } };
  }
  async function save({ automatic = false, waitForDisk = false, actionLabel, onBlocked } = {}) {
    const id = current;
    if (!automatic) {
      await revertFlight;
      while (saveFlight || busy) {
        const previous = saveFlight;
        const completed = await (previous || tickFlight);
        if (id !== current) return false;
        if (!waitForDisk && previous && completed && !state.documentDirty && !applying() && !recoveryPending())
          return true;
      }
    }
    if (!id || id !== current || busy) return false;
    const flight = performSave({ automatic, waitForDisk, actionLabel, onBlocked });
    saveFlight = flight;
    try { return await flight; }
    finally { if (saveFlight === flight) saveFlight = null; }
  }
  async function performSave({ automatic, waitForDisk, actionLabel, onBlocked }) {
    const id = current, attached = attachment;
    const isCurrent = () => attached === attachment && sessionIsCurrent(id);
    busy = true; saving = true; render();
    try {
      await flush({ durable: false });  // The save command is itself a recovery barrier.
      if (!isCurrent()) return false;
      const savedToken = `${state.editRevision}:${state.globalEditGeneration}`;
      const saved = await command("save", {}, id);
      if (!isCurrent()) return false;
      result = saved;
      if (result.picture && result.picture.revision === state.editRevision && savedToken === `${state.editRevision}:${state.globalEditGeneration}`)
        window.HDRGradeLibraryPictures?.available(result.picture);
      if(waitForDisk){
        const started=performance.now();
        // Saving is queued durably first; Close also requires the file write.
        while(result.pending&&!result.reason&&!result.conflict&&performance.now()-started<10000){
          await new Promise(resolve=>setTimeout(resolve,100));
          if (!isCurrent()) return false;
          const checked=await command("check",{unsaved:false},id);
          if (!isCurrent()) return false;
          result=checked;
        }
      }
      if (result.grade_notice) { busy = false; await reviewGradeNotice(); return false; }
      if (!result.conflict) conflictShown = false;
      state.documentDirty = Boolean(result.dirty) || result.conflict || savedToken !== `${state.editRevision}:${state.globalEditGeneration}`;
      if (result.conflict && (!automatic || !conflictShown)) {
        busy = false;
        return await resolve({ actionLabel, onBlocked });
      }
      return !result.conflict && !state.documentDirty && !applying() && !recoveryPending() && (!waitForDisk || (!result.reason && !result.pending));
    } catch (error) {
      if (attached !== attachment) return false;
      if (isCurrent()) state.documentDirty = true;
      if (actionLabel) {
        onBlocked?.();
        return leaveStayedOpen(error.message, actionLabel);
      }
      status.post({ id: "grade-save", severity: "error", message: error.message });
      return false;
    } finally { busy = false; saving = false; render(); syncDesktopDocumentState(); }
  }
  async function leave(actionLabel) {
    const attached = attachment;
    if (!current) return null;
    const isCurrent = () => attached === attachment && sessionIsCurrent(current);
    let outcome = "vetoed", reason = "photo_changed";
    const block = (why, detail) => {
      reason = why;
      return detail ? leaveStayedOpen(detail, actionLabel) : false;
    };
    const photoChanged = () => block("photo_changed", "The current photo changed while checking the grade.");
    const finish = (why = "allowed") => {
      if (!isCurrent()) return photoChanged();
      outcome = "allowed"; reason = why;
      return true;
    };
    leaving = true;  // The background check must not ask or report over this choice.
    try {
      if (replacement) await replacement.promise;
      await saveFlight;
      if (!isCurrent()) return photoChanged();
      await flush({ durable: false });
      if (conflictReply) await conflictReply;
      if (!isCurrent()) return photoChanged();
      // Resolve a known competing grade before offering Save or Discard.
      // The conflict choice itself keeps or replaces the current draft.
      if (result.conflict) {
        const choice = await resolve({ allowDefer: true, actionLabel });
        if (choice === "later") return finish("restore_deferred");
        if (!choice) return block("conflict_unresolved");
      }
      // With Autosave off, let the user drop a dirty draft before asking
      // SQLite to commit it. Save still requires the normal durability gate.
      if (autosave() || !state.documentDirty) {
        await flush();
        if (!isCurrent()) return photoChanged();
        const id = current;
        const checked = await command("check", { unsaved: state.documentDirty }, id);
        if (!isCurrent() || id !== current) return photoChanged();
        result = checked;
        if (!result.conflict) conflictShown = false;
        if (result.conflict) {
          const choice = await resolve({ allowDefer: true, actionLabel });
          if (choice === "later") return finish("restore_deferred");
          if (!choice) return block("conflict_unresolved");
        }
        if (applying() || recoveryPending()) await flush();
      }
      if (!isCurrent()) return photoChanged();
      const before = actionLabel.startsWith("opening ") ? actionLabel : actionLabel.includes("close") ? "closing the app" : actionLabel;
      let saveChoice = "save", saveExplained = false;
      const allowed = await window.HDRPhotoTransition.leaveCurrentPhoto({ dirty: state.documentDirty,
        save: () => isCurrent() && save({ actionLabel, onBlocked: () => { saveExplained = true; } }), choose: async () => {
          if (autosave()) return "save";
          const choice = await window.HDRDialogs.choose(
            `Save changes to ${currentName || state.session.source.filename} before ${before}?`,
            [{ label: "Cancel", value: "cancel", cancel: true }, { label: "Don't save", value: "discard" },
             { label: "Save", value: "save", primary: true }], { title: "Unsaved changes" });
          saveChoice = choice;
          return choice;
        } });
      if (!allowed) return saveChoice === "save"
        ? block("save_failed", saveExplained ? null : "The grade could not be saved. Check its save status and try again.")
        : block("cancelled", "You cancelled the save choice.");
      if (saveChoice === "discard") {
        if (!isCurrent()) return photoChanged();
        await command("discard", {}, current);
        if (isCurrent()) recovery = null;
      }
      return finish();
    } catch (error) {
      return block("error", error.message);
    } finally {
      leaving = false;
      globalThis.HDRDiagnostics?.event?.("grade", "leave_outcome", {
        action_label: actionLabel, revision: state.editRevision, outcome, reason,
      });
    }
  }
  async function prepare(selection) {
    const response = await fetch("/api/library/open-settings", { method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: selection.path, item_key: selection.itemKey || null }) });
    const payload = await response.json();
    if (!response.ok) throw new Error(projectIo.responseErrorMessage(payload, "The photo settings could not be read."));
    if (payload.copy_removed) {
      await offerRemovedCopy(selection.itemKey);
      return "removed-copy";
    }
    if (!payload.recovery) return null;
    return chooseRecovery(selection.path?.split(/[/\\]/).pop() || "photo");
  }
  function chooseRecovery(name) {
    return window.HDRDialogs.choose(
      `Unsaved work for ${name} was kept after the app stopped. Restore it?`,
      [{ label: "Leave saved grade", value: "discard", cancel: true }, { label: "Restore unsaved work", value: "restore", primary: true }],
      { title: "Recover unsaved work" });
  }
  async function open(session, itemKey = null, isCurrent = () => true, recoveryChoice = null) {
    readySession = null;
    const attached = await command("attach", { item_key: itemKey, initialize: true, default_white: Number(state.appPreferences?.defaultReferenceWhiteNits) === 100 ? 100 : 203 }, session.session_id);
    if (!isCurrent()) return session;
    attachment = {};
    current = session.session_id; currentPath = attached.path; currentName = attached.name ? `${session.source.filename} · ${attached.name}` : null; result = { conflict: attached.conflict };
    conflictShown = false;
    loadedGrade = true;
    if (!attached.grade && attached.session) session = attached.session;
    else if (!attached.grade) {
      const fetched = await projectIo.fetchSession(fetch, session.session_id);
      if (!isCurrent()) return session;
      session = fetched.payload.session;
    }
    if (attached.grade && recoveryChoice !== "restore") {
      const payload = await command("load", { document: attached.grade, preserve_recovery: true, reuse_source: true });
      if (!isCurrent()) return session;
      session = payload.session; current = session.session_id;
    }
    if (attached.recovery) {
      const choice = recoveryChoice || await chooseRecovery(session.source.filename);
      if (!isCurrent()) return session;
      if (choice === "restore") {
        const payload = await command("load", { document: attached.recovery, recovery: true, reuse_source: true });
        if (!isCurrent()) return session;
        session = payload.session; current = session.session_id;
      } else await command("discard");
    }
    return session;
  }
  async function tick() {
    if (projectOpenPauses || !current || readySession !== current || busy || asking || leaving || state.importInProgress || state.session?.session_id !== current) return;
    const sessionId = current;
    const isCurrent = () => current === sessionId && state.session?.session_id === sessionId;
    const { editRevision, globalEditGeneration, editCommandQueue } = state;
    const canReload = () => isCurrent() && !leaving && !applying() && !pointers.size
      && !state.importInProgress && !state.rawRedevelopGeneration
      && !state.documentDirty && !state.localPreviewDirty
      && !state.localPointerGesture && !state.localPathDraft && !state.cropMode && !geometryDraftActive()
      && !state.previewScheduler?.interacting && !state.filmSelectDraft
      && state.editRevision === editRevision && state.globalEditGeneration === globalEditGeneration
      && state.editCommandQueue === editCommandQueue;
    busy = true;
    try {
      const checked = await command("check", { unsaved: state.documentDirty }, sessionId);
      if (!isCurrent() || leaving) return;
      result = checked;
      if (!result.conflict) conflictShown = false;
      if (result.session) await refresh(result.session);
      if (result.reload) {
        // The sidecar check used an earlier clean snapshot. A newer local
        // edit must reach the normal conflict check, not be replaced here.
        if (!canReload()) return;
        await editCommandQueue;
        if (!canReload()) return;
        if (!await load(result.grade, sessionId, editRevision)) return;
        status.post({ id: "grade-external", severity: "info", message: `The grade for ${state.session.source.filename} changed elsewhere. Grade now shows the file's grade.` });
      }
      render();
      if (result.conflict && !conflictShown) { busy = false; await resolve(); return; }
      if (!result.conflict && !result.grade_notice && state.documentDirty && autosave() && performance.now() - lastChange >= 900) {
        busy = false; await save({ automatic: true });
      }
    } catch (error) {
      if (isCurrent() && !leaving) status.post({ id: "grade-save", severity: "error", message: error.message });
    } finally { busy = false; render(); }
  }
  function activated(session, projectPath) {
    readySession = session.session_id;
    if (projectPath || session.session_id !== current) { current = null; attachment = null; recovery = null; result = {}; }
    render();
    if (session.grade_notice && !session.grade_notice.dismissed) void reviewGradeNotice();
  }
  let noticeSession = null;
  async function reviewGradeNotice() {
    const session = state.session;
    const report = result.grade_notice || session?.grade_notice;
    if (!report || asking || noticeSession === session?.session_id) return;
    asking = true; noticeSession = session.session_id;
    try {
      const choices = [{label:"Leave as is", value:"leave", cancel:true},
        {label:"Revert to original",value:"original"},
        {label:"Continue without them",value:"continue",primary:true}];
      if (report.issues?.every(item => item.kind === "look")) choices.push({label:"Dismiss notice",value:"dismiss"});
      const action = await window.HDRDialogs.choose(report.reason + " Affected: " + report.sections.join(", ") + ". The original grade is kept when replaced.", choices, {title:"Grade needs attention"});
      if (!action || action === "leave") return;
      const url = current ? "/api/library/grade-read-choices" : "/api/session/" + session.session_id + "/grade-read-choice";
      let body = {action};
      if (current) {
        const health = await fetch("/api/library/health").then(r=>r.json());
        const record = health.picture_errors.find(item=>item.path === currentPath);
        if (!record) throw Error("Refresh the Library picture to review its latest warning.");
        body.photos = [{path:currentPath,revision:record.revision}];
      }
      const response = await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const payload = await response.json();
      if (!response.ok) throw Error(projectIo.responseErrorMessage(payload,"The choice could not be saved."));
      if (payload.session) {
        if (current) await refresh(payload.session);
        else await activateDesktopSession(payload.session, state.projectPath, null, {stayOnTab:true});
      }
      result = {}; render(); syncDesktopDocumentState();
    } catch(error) {status.post({id:"grade-read",severity:"error",message:error.message});}
    finally {asking = false;}
  }
  async function saveProject() {
    const dirty = state.documentDirty;
    const saved = await saveProjectFileToPath({ saveAs: true });
    if (saved && dirty) {
      await command("capture", { unsaved: true });
      state.documentDirty = true;
      syncDesktopDocumentState(); render();
    }
    return saved;
  }
  async function offerRecovery() {
    if (!desktop || state.session) return;
    const response = await fetch("/api/library/grade-recovery");
    const { photos = [] } = await response.json();
    if (!photos.length) return;
    const photo = photos.find(photo => photo.copy_removed) || photos[0];
    if (photo.copy_removed) return offerRemovedCopy(photo.path);
    const choice = await window.HDRDialogs.choose(
      `Unsaved work for ${photo.path.split(/[/\\]/).pop()} was kept after the app stopped. Open the photo to review it?`,
      [{ label: "Later", value: "later", cancel: true }, { label: "Open photo", value: "open", primary: true }],
      { title: "Recover unsaved work" });
    if (choice === "open") await openDesktopSelection({ kind: "source", ...await desktop.grantSourcePath(photo.path.split("|copy|",1)[0]), itemKey: photo.path });
  }
  async function refresh(session) {
    if (!session) return;
    if (session.session_id !== current) attachment = {};
    current = session.session_id; readySession = null;
    if (session.recovery_ticket === null) recovery = null;
    await activateDesktopSession(session, "", null, { stayOnTab: true });
    state.documentDirty = Boolean(session.dirty); result = {}; render(); syncDesktopDocumentState();
  }
  // The revert choices open as a menu under the button. The current grade is kept as the previous grade.
  const revertPopover = document.createElement("div");
  revertPopover.className = "window-menu-popover grade-revert-popover"; revertPopover.hidden = true;
  revertPopover.setAttribute("role", "menu"); revertPopover.setAttribute("aria-label", "Revert grade");
  document.body.append(revertPopover);
  let answerRevert = null;
  function closeRevert(value = null) {
    if (!answerRevert) return;
    revertPopover.hidden = true; byId("grade-revert-menu").setAttribute("aria-expanded", "false");
    const answer = answerRevert; answerRevert = null; answer(value);
  }
  function chooseRevert(choices) {
    return new Promise(resolve => {
      const origin = byId("grade-revert-menu"), bounds = origin.getBoundingClientRect();
      revertPopover.replaceChildren(...choices.map(([value, label]) => {
        const button = document.createElement("button"); button.type = "button"; button.textContent = label; button.setAttribute("role", "menuitem");
        button.addEventListener("click", () => closeRevert(value)); return button;
      }));
      answerRevert = resolve; revertPopover.hidden = false; origin.setAttribute("aria-expanded", "true");
      revertPopover.style.left = `${Math.max(0, Math.min(bounds.left, innerWidth - revertPopover.offsetWidth))}px`;
      revertPopover.style.top = `${Math.max(0, Math.min(bounds.bottom + 2, innerHeight - revertPopover.offsetHeight))}px`;
      revertPopover.querySelector("button").focus({ preventScroll: true });
    });
  }
  document.addEventListener("pointerdown", event => { if (!revertPopover.contains(event.target)) closeRevert(); });
  window.addEventListener("blur", () => closeRevert());
  window.addEventListener("resize", () => closeRevert());
  revertPopover.addEventListener("keydown", event => {
    const items = [...revertPopover.querySelectorAll("button")], at = items.indexOf(document.activeElement);
    if (["Escape", "Tab"].includes(event.key)) { event.preventDefault(); event.stopPropagation(); closeRevert(); }
    else if (["ArrowDown", "ArrowUp"].includes(event.key)) { event.preventDefault(); event.stopPropagation(); items[(at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus({ preventScroll: true }); }
  });
  async function revertMenu(forced = null) {
    if (asking || saving) return;
    asking = true; byId("grade-revert-menu").disabled = true; byId("grade-revert-saved").disabled = true;
    try {
    if (busy) await tickFlight;
    await flush();
    const request = async target => {
      const response = await fetch("/api/library/grade-reverts", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({paths:[currentPath],target}) });
      const payload = await response.json();if (!response.ok) throw new Error(projectIo.responseErrorMessage(payload,"The grade could not be reverted."));return payload;
    };
    const {counts} = await request(null);
    const names = {previous:"Restore previous grade",saved:"Revert to last saved",session:"Revert to last session",original:"Revert to original"};
    const choices = Object.entries(names).filter(([key])=>counts[key]);
    if (!forced && !choices.length) { status.post({id:"grade-revert",severity:"info",message:"There is no earlier grade to go back to."}); return; }
    const choice = forced || await chooseRevert(choices);
    if (!choice) return;
    const result = await request(choice);await refresh(result.session);
    } finally { asking = false; byId("grade-revert-menu").disabled = false; byId("grade-revert-saved").disabled = false; }
  }
  byId("grade-revert-menu").addEventListener("click",()=>{ revertFlight = revertMenu().catch(error=>status.post({id:"grade-revert",severity:"error",message:error.message})); });
  window.HDRGradeSaving = { revertOriginal: async () => {
    if (current) return revertMenu("original");
    const response=await fetch(`/api/session/${state.session.session_id}/grade-read-choice`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"original"})});
    const value=await response.json();
    if(!response.ok)throw Error(projectIo.responseErrorMessage(value,"The photo could not be reverted."));
    await activateDesktopSession(value.session,state.projectPath,null,{stayOnTab:true});
  }, reviewGradeNotice: () => {noticeSession = null; return reviewGradeNotice();}, pauseForProjectOpen, refresh, prepare, open, save, saveProject, leave, render, activated, resolve, offerRecovery,
    trackRecovery, queueing, replacing,
    item: () => currentPath, ready: () => Boolean(current && readySession === current),
    active: () => Boolean(current && state.session?.session_id === current),
    hasGrade: id => id === current && loadedGrade, conflict: () => Boolean(result.conflict) };
  byId("grade-autosave").addEventListener("click", async () => {
    const enabled = !autosave();
    window.HDRApplicationShell.setGradeAutosave(enabled);
    if (enabled && current && state.documentDirty) await save();
    render();
  });
  byId("grade-save-now").addEventListener("click", () => save());
  byId("grade-resolve-conflict").addEventListener("click", () => resolve());
  byId("grade-revert-saved").addEventListener("click", async () => {
    try { revertFlight = revertMenu("saved"); await revertFlight; } catch (error) { status.post({id:"grade-revert",severity:"error",message:error.message}); }
  });
  const foreground=window.HDRGradeForeground=window.HDRCreateGradeForeground({
    owner:crypto.randomUUID(),send:window.HDRGradeForegroundSender,
    eligible:()=>state.activeWorkflow==="grade"&&!document.hidden&&document.hasFocus(),
  });
  const editTarget=event=>event.target.closest?.(
    "input,select,textarea,canvas,.instrument,.geometry-controls,.source-rail,.grade-rail,.dropzone"
  );
  // Capture before Grade controls (including keyboard shortcuts) can mutate
  // a draft. Navigation and window controls can still open the leave gate.
  for (const type of ["pointerdown", "click", "wheel", "keydown", "beforeinput", "input", "change"]) {
    window.addEventListener(type, event => {
      if (!replacing() || (type === "keydown" ? event.key === "Tab"
        : !event.target.closest?.(".workspace-main, .grade-rail, .source-rail"))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, { capture: true, passive: false });
  }
  const pointers=new Map();
  // A release outside the window may never arrive. Heartbeat only while the
  // pointer still looks held, with a generous limit for motionless gestures.
  const POINTER_SILENCE_MS=30000;
  const finishPointer=id=>{
    const held=pointers.get(id);
    if(!held)return;
    pointers.delete(id);
    clearTimeout(held.timeout);
    held.finish();
  };
  const renewPointer=(id,held)=>{
    clearTimeout(held.timeout);
    held.timeout=setTimeout(()=>finishPointer(id),POINTER_SILENCE_MS);
  };
  window.addEventListener("pointerdown",event=>{
    if(!event.isTrusted||!editTarget(event)||state.activeWorkflow!=="grade"||document.hidden||!document.hasFocus())return;
    const id=event.pointerId;
    const held=pointers.get(id)||{finish:foreground.begin(),type:event.pointerType};
    pointers.set(id,held);
    renewPointer(id,held);
  },true);
  for(const type of ["pointerup","pointercancel","lostpointercapture"])
    window.addEventListener(type,event=>finishPointer(event.pointerId),true);
  for(const type of ["pointermove","pointerover"])
    window.addEventListener(type,event=>{
      const held=pointers.get(event.pointerId);
      if(!event.isTrusted||!held)return;
      if(event.buttons===0)finishPointer(event.pointerId);
      else renewPointer(event.pointerId,held);
    },{capture:true,passive:true});
  window.addEventListener("mouseup",event=>{
    if(event.isTrusted&&event.buttons===0)
      for(const [id,held] of pointers)if(held.type==="mouse")finishPointer(id);
  },true);
  for(const type of ["wheel","keydown","input"])
    window.addEventListener(type,event=>{
      if(event.isTrusted&&(editTarget(event)||type==="keydown"&&!event.target.closest?.("[role=tablist]")))foreground.input();
    },{capture:true,passive:true});
  const releaseForeground=()=>{
    for(const held of pointers.values())clearTimeout(held.timeout);
    pointers.clear();foreground.release();
  };
  window.addEventListener("blur",releaseForeground);
  window.addEventListener("pagehide",releaseForeground,true);
  // This separate notification only controls visibility of the existing
  // request-scoped Grade/Proof leases. It never owns the foreground ticket.
  let pauseFlight = Promise.resolve();
  const syncGradeLeases = () => {
    pauseFlight = pauseFlight.catch(() => {}).then(() => {
      // A queued notification may outlive a rapid tab switch. Only the current
      // view can acquire a hold or re-enable request leases at send time.
      const active = !document.hidden && ["grade", "proof"].includes(state.activeWorkflow);
      const action = active ? "Grade view entered" : "Grade view left";
      return fetch("/api/library-worker/pause", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: "grading", paused:false, action, grade_active:active }) });
    });
    return pauseFlight.catch(() => {});
  };
  const syncGradeView = () => {
    if (state.activeWorkflow !== "grade" || document.hidden) releaseForeground();
    const active = !document.hidden && ["grade", "proof"].includes(state.activeWorkflow);
    if (!active) suspendGradeInstruments();
    void syncGradeLeases().then(() => {
      if (active && state.session && !document.hidden && ["grade", "proof"].includes(state.activeWorkflow)) void refreshScopes();
    });
  };
  window.addEventListener("hdrfinisher:workflowchange", syncGradeView);
  document.addEventListener("visibilitychange", syncGradeView);
  window.setInterval(() => { if (!busy && !asking) tickFlight = tick(); }, 500);
})();
