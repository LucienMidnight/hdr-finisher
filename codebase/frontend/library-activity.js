/* Activity reads the backend's library-wide health; file writing has no Cancel. */
(() => {
  "use strict";
  const count = value => Number(value || 0).toLocaleString();
  function writerText(writer) {
    if (!writer.waiting) return "Settings files up to date";
    if (writer.paused) return `Writing settings paused · ${count(writer.waiting)} waiting`;
    if (writer.busy) return `Writing settings waits while Grade is busy · ${count(writer.waiting)} waiting`;
    return `Writing settings: ${count(writer.done)} of ${count(writer.total)}`;
  }
  function manageText(writer) {
    const job = writer.manage_grades;
    if (writer.paused && job.waiting) return `Manage Grades paused · ${count(job.waiting)} waiting`;
    if (writer.busy && job.waiting) return "Manage Grades waits while Grade is busy";
    return `Manage Grades: ${count(job.done)} of ${count(job.total)} checked`;
  }
  function indexText(index) {
    if (index.membership?.state === "updating") return `Updating Library membership ? ${count(index.membership.done)} checked`;
    if (index.membership?.state === "failed") return "Library membership update needs attention";
    if (index.state === "failed") return "Indexing stopped · Re-scan to try again";
    if (index.state === "retrying") return "Indexing is waiting to try again";
    if (index.state === "off") return "Background indexing is off";
    if (index.paused) return "Indexing paused";
    if (index.state !== "indexing") return "Library index up to date";
    if (index.waiting) return "Indexing waits while Grade is busy";
    return index.total ? `Indexing ${index.folder} · ${count(index.done)} of ${count(index.total)}` : `Indexing ${index.folder} · reading folders`;
  }
  function checkText(index) {
    const checks = index.checks, running = checks?.running;
    if (!running?.requested && !running?.changed && !checks?.requested?.length) return "";
    if (index.waiting || index.checkWaiting) return "Checking folders waits while Grade is busy";
    return `Checking for new photos${running ? " · " + running.path.split(/[\\/]/).at(-1) : ""}`;
  }
  // A virtual copy's key is "<file>|copy|<id>"; people see the file name.
  const fileName = path => { const [file, copy] = String(path).split("|copy|"); return file.split(/[\\/]/).at(-1) + (copy ? " (copy)" : ""); };
  function sceneWork(health, snapshot = {}, accepts = () => true) {
    const scene = Object.values(snapshot).flatMap(queue => queue.jobs || []).filter(job => job.path);
    // Idle look-ahead and startup upkeep are not pictures anyone asked for:
    // they get their own plain line and never count as active work.
    const asked = new Set(scene.filter(job => !job.background).map(job => job.path));
    const quiet = new Set(scene.filter(job => job.background && !asked.has(job.path)).map(job => job.path));
    const grants = health.grants || [], upkeep = grants.some(job => job.kind === "upkeep");
    const all = [...scene, ...(health.preparation || []), ...(health.helper.jobs || []), ...grants.filter(job => job.kind !== "upkeep"), ...(typeof window!=="undefined"?window.HDRLibraryGrants?.snapshot().jobs||[]:[])].filter(job => job.path && !quiet.has(job.path));
    const jobs = [...new Map(all.map(job=>[job.path,job])).values()];
    const waiting=jobs.filter(j=>j.state==="waiting").length;
    const running=jobs.length-waiting;
    const failures=[...new Map([...Object.values(snapshot).flatMap(queue=>queue.failures || []), ...(health.picture_errors || [])].filter(item=>accepts(item.path)).map(item=>[item.path,item])).values()];
    const entries=jobs.map(j=>[j.path,`${fileName(j.path)} · ${j.state==="waiting" ? "Waiting: " : j.state==="stopping" ? "Stopping after current step: " : ""}${j.stage}${health.helper.paused && j.state!=="waiting" ? " · current work still finishing" : ""}`]);
    const background=[...(upkeep ? ["In the background: checking the library after startup"] : []), ...(quiet.size ? ["In the background: preparing thumbnails ahead of time"] : [])];
    return {jobs, failures, background, entries, text:`Library pictures · ${running} active · ${waiting} waiting`, lines:entries.map(entry=>entry[1])};
  }
  // Each message stays on screen at least `ms` so it can be read. Only the
  // display lags; the work itself is never held back. A message replaced or
  // finished sooner stays until its time is up, then shows the latest state.
  function createHold(ms = 1500, now = () => performance.now()) {
    const shown = new Map();
    return Object.freeze({ apply(current) {
      const t = now(); let wait = null; const lines = [];
      for (const [key, text] of current) if (!shown.has(key)) shown.set(key, { text, at: t });
      for (const [key, item] of [...shown]) {
        const want = current.has(key) ? current.get(key) : null;
        if (want !== item.text) {
          if (t - item.at >= ms) { if (want === null) { shown.delete(key); continue; } item.text = want; item.at = t; }
          else wait = Math.min(wait ?? Infinity, item.at + ms - t);
        }
        lines.push([key, item.text]);
      }
      return { lines, wait };
    } });
  }
  function summary(health, accepts = () => true) {
    const writer = health.writer, index = health.index, jobs = [];
    if (writer.waiting) jobs.push(writerText(writer));
    if (writer.manage_grades?.waiting) jobs.push(manageText(writer));
    if (checkText(index)) jobs.push(checkText(index));
    if (index.membership?.state === "updating" || index.membership?.state === "failed" || index.state === "indexing" || index.state === "retrying" || index.paused) jobs.push(indexText(index));
    if (health.file_commands?.jobs?.length) jobs.unshift(`File commands: ${health.file_commands.jobs[0].done} of ${health.file_commands.jobs[0].total}`);
    const pause=(typeof window!=="undefined"?window.HDRLibraryGrants?.snapshot().jobs:health.grants)?.find(j=>j.reason==="paused for Grade");
    if(pause)return `Library paused: memory is in use by ${pause.grade} in Grade`;
    const work = sceneWork(health, typeof window !== "undefined" ? window.HDRLibraryScenes?.snapshot() : undefined, accepts);
    if (work.jobs.length || health.helper.manual_paused) jobs.unshift(work.jobs.length ? work.text : "Library reading paused");
    const problems = work.failures.filter(item => !item.ignored).length + (health.file_commands?.attention?.length || 0) + (writer.manage_grades?.skipped || 0) + writer.attention.reduce((sum, group) => sum + group.count, 0) + (health.conflicts || []).length + (index.checks?.folders || []).filter(folder => folder.failure || folder.warnings?.length).length;
    const extra = problems ? ` · Needs attention: ${count(problems)}` : index.state === "failed" || index.state === "retrying" || health.helper.failure || health.helper.recovering ? " · Needs attention" : "";
    return (jobs[0] || "Activity") + (jobs.length > 1 ? ` +${jobs.length - 1}` : "") + extra;
  }
  function create({ button, panel, api, status, onHealth, onPictureError, acceptsPhoto = () => true }) {
    let health = null, exports = null, timer = null, due = Infinity;
    const pending = new Set(), buttonHold = createHold(), lineHold = createHold();
    // Show the next held message when its time is up.
    const later = wait => {
      if (wait == null) return;
      const at = performance.now() + wait;
      if (timer && due <= at) return;
      clearTimeout(timer); due = at;
      timer = setTimeout(() => { timer = null; due = Infinity; if (health) update(health, false); }, wait + 20);
    };
    const node = (tag, text, className) => { const item = document.createElement(tag); item.textContent = text; if (className) item.className = className; return item; };
    async function refresh() {
      const values = await Promise.allSettled([api("/api/library/health"), api("/api/batch-export")]);
      if (values[1].status === "fulfilled") exports = values[1].value;
      if (values[0].status === "fulfilled") update(values[0].value);
    }
    function action(label, key, route, body) {
      const item = node("button", label, "text-button"); item.type = "button"; item.dataset.action = key;
      item.setAttribute("aria-disabled", String(pending.has(key)));
      item.addEventListener("click", async () => {
        if (pending.has(key)) return;
        pending.add(key); item.setAttribute("aria-disabled", "true"); item.setAttribute("aria-busy", "true");
        try { await api(route, body); await refresh(); }
        catch (error) { status(error.message); }
        finally { pending.delete(key); render(); }
      });
      return item;
    }
    function render() {
      if (!health || panel.hidden) return;
      const scrollTop = panel.scrollTop;
      const focused = panel.contains(document.activeElement) ? document.activeElement.dataset.action : null;
      const writer = health.writer, index = health.index;
      panel.replaceChildren(node("h2", "Activity", "panel-title"));
      const built=window.HDRLibraryBuildPreviews?.snapshot();
      if(built?.usage){const u=built.usage;panel.append(node('p',`Protected screen previews: ${(u.protected_bytes/1024**3).toFixed(2)} of ${(u.limit_bytes/1024**3).toFixed(0)} GiB · ${u.protected_previews} HDR/SDR files${u.protected_bytes>=u.limit_bytes?' · Limit reached: discard some previews before building more':''}`));}
      if(built?.job){const j=built.job,section=node('section','','library-activity-job');section.append(node('p',`Build previews: ${j.done} of ${j.total} · ${j.state}${j.skipped?` · ${j.skipped} skipped (${j.notice})`:''}${j.error?' · '+j.error:''}`));if(['running','paused'].includes(j.state)){const cancel=node('button','Cancel building previews','text-button');cancel.onclick=()=>window.HDRLibraryBuildPreviews.cancel();section.append(cancel);}panel.append(section);}
      const work = sceneWork(health, window.HDRLibraryScenes?.snapshot(), acceptsPhoto);
      if(work.jobs.some(j=>j.reason==="paused for Grade")){
        const section=node("section","","library-activity-job");
        section.append(node("h3","This photo needs the app's memory while it is open in Grade. Close it in Grade to resume Library browsing.","panel-title"));
        const close=node("button","Close photo in Grade","text-button");close.onclick=()=>window.dispatchEvent(new Event("library-close-grade"));
        section.append(close);panel.append(section);
      }
      // Keys: "\u0000" the count line, "\u0001…" background lines, else a photo path.
      const header = work.text + (health.helper.paused ? " · Reading paused" : "");
      const held = lineHold.apply(new Map([...(work.jobs.length ? [["\u0000", header]] : []), ...work.entries, ...work.background.map(line => ["\u0001" + line, line])]));
      later(held.wait);
      const pictures = held.lines.filter(([key]) => !key.startsWith("\u0001")).sort(([a], [b]) => (b === "\u0000") - (a === "\u0000"));
      const quiet = held.lines.filter(([key]) => key.startsWith("\u0001")).map(([, text]) => text);
      if (pictures.length || health.helper.pending || health.helper.manual_paused) {
        const section = node("section", "", "library-activity-job");
        if (pictures[0]?.[0] !== "\u0000") section.append(node("p", header));
        for (const [, line] of pictures) section.append(node("p", line));
        section.append(action(health.helper.manual_paused ? "Resume reading" : "Pause reading", "scenes-pause", "/api/library/scene-work", {action:health.helper.manual_paused ? "resume" : "pause"}));
        panel.append(section);
      }
      for (const line of quiet) panel.append(node("p", line));
      for (const job of exports?.jobs || (exports?.id ? [exports] : [])) {
        const section = node("section", "", "library-activity-job");
        const seconds = job.estimated_seconds;
        const remaining = seconds < 60 ? `${Math.round(seconds)}s` : `${Math.round(seconds / 60)} min`;
        const time = seconds ? ` · about ${remaining} left` : "";
        const percent = job.progress === 1 ? 100 : Math.min(99, Math.round(100 * (job.progress || 0)));
        const stage = job.state === "running" && job.stage ? ` · ${job.stage} ${percent}%` : "";
        section.append(node("p", `Export: ${count(job.completed)} of ${count(job.total)} · ${job.state}${stage}${time}`));
        if (["running", "queued", "paused"].includes(job.state)) section.append(
          action(job.state === "paused" ? "Resume export" : "Pause export", `export-pause:${job.id}`, `/api/batch-export/${job.id}`, {action:job.state === "paused" ? "resume" : "pause"}),
          action("Cancel export", `export-cancel:${job.id}`, `/api/batch-export/${job.id}`, {action:"cancel"}));
        for (const result of job.results || []) section.append(node("p", `${result.output_path || result.path || result.file || result.photo || result.item_key || "Photo"}${result.version ? " "+result.version : ""}: ${result.outcome || result.status}${result.reason ? " · " + result.reason : ""}`));
        if (job.directory) { const reveal = node("button", "Show in Explorer", "text-button"); reveal.addEventListener("click", () => {
          const host = parent !== window ? parent : window;
          if (host.batchExport?.reveal) host.batchExport.reveal(job.directory);
          else host.hdrFinisherDesktop?.revealPath?.(job.directory);
        }); section.append(reveal); }
        panel.append(section);
      }
      if (writer.manage_grades?.waiting) {
        const managing = node("section", "", "library-activity-job");
        managing.append(node("p", manageText(writer)));
        if (writer.manage_grades.waiting && !writer.waiting) managing.append(action(writer.paused ? "Resume writing" : "Pause writing", "writer-pause", "/api/library/writer", {action: writer.paused ? "resume" : "pause"}));
        panel.append(managing);
      }
      if (writer.waiting) {
        const writing = node("section", "", "library-activity-job");
        writing.append(node("p", writerText(writer)));
        writing.append(action(writer.paused ? "Resume writing" : "Pause writing", "writer-pause", "/api/library/writer", { action: writer.paused ? "resume" : "pause" }));
        panel.append(writing);
      }
      if (checkText(index)) panel.append(node("p", checkText(index)));
      const indexing = node("section", "", "library-activity-job"); indexing.append(node("p", indexText(index)));
      if (index.state === "indexing" || index.state === "retrying" || index.paused) indexing.append(action(index.paused ? "Resume indexing" : "Pause indexing", "index-pause", "/api/library/index", { action: index.paused ? "resume" : "pause" }));
      const rescan = action("Re-scan pinned folders now", "index-rescan", "/api/library/index", { action: "rescan" }); rescan.disabled = index.enabled === false;
      indexing.append(rescan, action(index.enabled === false ? "Turn background indexing on" : "Turn background indexing off", "index-enable", "/api/library/index", { action: index.enabled === false ? "enable" : "disable" }));
      for(const job of health.file_commands?.jobs || []) {
        const section=node("section","","library-activity-job");section.append(node("p",`${job.action}: ${job.done} of ${job.total}`),action(job.paused?"Resume command":"Pause command",`file-pause:${job.id}`,"/api/library/file-jobs",{id:job.id,action:job.paused?"resume":"pause"}),action("Cancel remaining",`file-cancel:${job.id}`,"/api/library/file-jobs",{id:job.id,action:"cancel"}));panel.append(section);
      }
      panel.append(indexing, node("h3", "Needs attention", "panel-title"));
      for(const failure of work.failures) {
        const item = node(failure.revision ? "button" : "p", `${fileName(failure.path)} · ${failure.reason}${failure.ignored ? " · Ignored" : ""}`, failure.revision ? "text-button library-picture-error-link" : "");
        if (failure.revision) { item.type = "button"; item.dataset.action = "picture-error:" + failure.path; item.addEventListener("click", () => onPictureError?.(failure)); }
        panel.append(item);
      }
      for(const item of health.file_commands?.attention || []) {const section=node("section","","library-activity-job");section.append(node("p",item.message),node("p",`Recorded photo and settings locations: ${(item.locations || [item.old,item.new]).join(" · ")}`),action("Try again",`file-retry:${item.id}`,"/api/library/file-jobs",{id:item.id,action:"resume"}));panel.append(section);}
      for (const entry of writer.manage_grades?.recent || []) panel.append(node("p", `${fileName(entry.path)} · ${entry.reason}`));
      if (writer.manage_grades?.skipped) panel.append(action(`Dismiss Manage Grades skips (${count(writer.manage_grades.skipped)})`,
        "dismiss-manage-grades-skips", "/api/library/manage-grades/dismiss-skips", {}));
      if (!work.failures.length && !writer.manage_grades?.skipped && !(health.file_commands?.attention?.length) && !writer.attention.length && !(health.conflicts || []).length && !health.helper.failure && !health.helper.recovering && index.state !== "failed" && index.state !== "retrying" && !(index.checks?.folders || []).some(folder => folder.failure || folder.warnings?.length)) panel.append(node("p", "Nothing needs attention."));
      for (const group of writer.attention) {
        const item = node("section", "", "library-activity-job");
        if (group.reason === "grade_copy_removed") {
          item.append(node("p", group.folder, "library-activity-folder"),
            node("p", "These virtual copies were removed elsewhere. Their grades are kept in the Library. If a copy is open in Grade, restore it there."));
          for (const path of group.photos) item.append(node("p", fileName(path)),
            action("Restore virtual copy", `restore-copy:${path}`, "/api/library/restore-removed-copy", { paths: [path] }));
          panel.append(item); continue;
        }
        if (group.reason === "grade_conflict") {
          item.append(node("p", group.folder, "library-activity-folder"),
            node("p", `${group.photos.map(path => path.split(/[\\/]/).at(-1)).join(", ")}: grade changed elsewhere. Saving is paused. Both grades are kept safely; resolve the choice in Grade.`));
          panel.append(item); continue;
        }
        item.append(node("p", group.folder, "library-activity-folder"), node("p", `${count(group.count)} photos: ${group.explanation}. Marks are safe in the library; writing will retry automatically.`));
        if (group.reason === "unreadable") item.append(node("p", group.photos.map(path => path.split(/[\\/]/).at(-1)).join(", ")));
        item.append(action("Try again", `retry:${group.folder}:${group.reason}`, "/api/library/writer", { action: "retry", folder: group.folder, reason: group.reason })); panel.append(item);
      }
      for (const conflict of health.conflicts || []) {
        const item = node("section", "", "library-activity-job");
        item.append(node("p", conflict.folder, "library-activity-folder"), node("p", conflict.message));
        for (const file of conflict.files) item.append(node("p", file.split(/[\\/]/).at(-1)));
        panel.append(item);
      }
      for (const folder of index.checks?.folders || []) {
        for (const warning of folder.warnings || []) panel.append(node("p", warning));
        if (folder.failure) panel.append(node("p", `${folder.path}: ${folder.offline ? "Folder is not connected; photos and marks are kept" : "Folder check could not finish; it will try again"}`));
      }
      if (health.helper.recovering) panel.append(node("p", "The Library helper is restarting. Saved marks are safe; browsing will resume automatically."));
      if (health.helper.failure) panel.append(node("p", "The Library helper stopped after repeated problems. Saved marks are safe; restart the app to browse again."));
      if (index.state === "retrying") panel.append(node("p", "Indexing could not finish. Saved marks are safe; it will try again automatically, or choose Re-scan now."));
      if (index.state === "failed") panel.append(node("p", "Indexing stopped. Saved marks are safe; choose Re-scan to try again."));
      if (focused) ([...panel.querySelectorAll("button")].find(item => item.dataset.action === focused) || button).focus({preventScroll:true});
      panel.scrollTop = scrollTop;
    }
    function update(next, fetched = true) {
      const complete = next;
      next = {...next,picture_errors:(next.picture_errors || []).filter(item=>acceptsPhoto(item.path))};
      health = next; button.hidden = false;
      const text = (window.HDRLibraryBuildPreviews?.snapshot().job && ["running","paused"].includes(window.HDRLibraryBuildPreviews.snapshot().job.state) ? "Build previews · " : "") + summary(next, acceptsPhoto);
      const held = buttonHold.apply(new Map([["button", text]]));
      button.textContent = held.lines[0][1]; later(held.wait);
      if (fetched) onHealth?.(complete); render();
    }
    window.addEventListener("library-work-changed", () => { queueMicrotask(() => { if (health) update(health, false); }); });
    function close() { panel.hidden = true; button.setAttribute("aria-expanded", "false"); }
    button.addEventListener("click", () => { panel.hidden = !panel.hidden; button.setAttribute("aria-expanded", String(!panel.hidden)); render(); if (!panel.hidden) panel.querySelector("button")?.focus(); });
    document.addEventListener("pointerdown", event => { if (!panel.contains(event.target) && !button.contains(event.target)) close(); });
    document.addEventListener("keydown", event => { if (event.key === "Escape" && !panel.hidden) { event.preventDefault(); event.stopPropagation(); close(); button.focus(); } });
    return Object.freeze({ refresh, update });
  }
  const exported = Object.freeze({ create, summary, writerText, indexText, sceneWork, createHold });
  if (typeof module !== "undefined") module.exports = exported;
  else window.HDRLibraryActivity = exported;
})();
