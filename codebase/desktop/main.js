const libraryAppStarted = Date.now();
const { app, BrowserWindow, clipboard, crashReporter, dialog, ipcMain, Menu, screen, session, shell } = require("electron");
const { execFile, spawn } = require("node:child_process");
const os = require("node:os");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");
const { Writable } = require("node:stream");
const {
  allowedDocumentationUrl,
  allowedProjectUrl,
  allowedProofUrl,
  isExportPath,
  isProjectPath,
  isSourcePath,
  pathKey,
  withinGrantedPath,
  safeSuggestedName,
} = require("./lib/validation");
const { backendCommand: resolveBackendCommand } = require("./lib/runtime");
const {
  ownedBackendCommand, createProofScratch, markProofBackend, clearProofScratch, sweepProofScratch,
  stopBackendProcess, waitForBackendProcessTreeExit,
} = require("./lib/backend-process");
const { distributionChannel, linuxSessionState, serializeDisplay, updatesManagedByStore } = require("./lib/display-state");
const { cachedUpdateResult } = require("./lib/updates");
const { DEFAULT_WINDOW_BOUNDS, clampWindowBounds } = require("./lib/window-bounds");
const { windowChromeOptions } = require("./lib/window-chrome");
const { installProcessDiagnostics } = require("./lib/process-diagnostics");
const { createRecentProjects } = require("./lib/recent-projects");
const { detectVideoMemory } = require("./lib/video-memory");
const { DEFAULT_APPLICATION_PREFERENCES, defaultAppMemoryBytes, sanitizeApplicationPreferences, sanitizeOpenStageTimings } = require("./lib/application-preferences");

const { leaveCurrentPhoto } = require(app.isPackaged ? "./shared/photo-transition" : "../frontend/photo-transition");
const { createSplashWindow } = require("./lib/splash-window");
const { readWindowBackgrounds } = require("./lib/window-backgrounds");
const windowBackgrounds = readWindowBackgrounds(app.isPackaged);

if (!app.isPackaged) app.setVersion(require("./package.json").version);

const APP_ID = process.env.FLATPAK_ID || "org.hdrfinisher.app";
const SOURCE_FILTERS = [
  { name: "HDR and camera images", extensions: ["exr", "tif", "tiff", "hdr", "pfm", "heic", "heif", "avif", "jxl", "png", "jpg", "jpeg", "dng", "arw", "cr2", "cr3", "nef", "nrw", "raf", "rw2", "orf", "ori", "pef", "srw"] },
  { name: "All files", extensions: ["*"] },
];
const GRADING_PRESET_GROUPS = new Set([
  "hdr-tone", "hdr-highlights", "hdr-equalizer", "hdr-color", "hdr-zones",
  "sdr-base", "sdr-tone", "sdr-highlights", "sdr-equalizer", "sdr-color", "sdr-zones",
  "hdr-hsl", "sdr-hsl",
  "hdr-curves", "sdr-curves", "hdr-color-grading", "sdr-color-grading",
  "hdr-film-look", "sdr-film-look", "hdr-vignette", "sdr-vignette",
  "hdr-detail", "sdr-detail",
  "hdr-black-and-white", "sdr-black-and-white",
  "denoise",
]);

if (process.env.HDR_FINISHER_TEST_MODE === "1" && !process.env.HDR_FINISHER_USER_DATA_DIR) {
  process.env.HDR_FINISHER_USER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "hdr-finisher-test-desktop-"));
}
if (process.env.HDR_FINISHER_USER_DATA_DIR) {
  app.setPath("userData", path.resolve(process.env.HDR_FINISHER_USER_DATA_DIR));
}
if (process.env.HDR_FINISHER_DISABLE_GPU === "1") {
  app.commandLine.appendSwitch("in-process-gpu");
  app.disableHardwareAcceleration();
}

// The app reclaims renderer garbage through V8, without attaching DevTools.
app.commandLine.appendSwitch("js-flags", [app.commandLine.getSwitchValue("js-flags"), "--expose-gc"].filter(Boolean).join(" "));

const recentProjects = createRecentProjects(path.join(app.getPath("userData"), "recent-projects.json"));

let deliveryWindow = null;
async function collectDeliveryMemory(level = 'moderate') {
  if (deliveryWindow && !deliveryWindow.isDestroyed())
    await require('./memory-pressure.cjs').notifyChromiumPressure(deliveryWindow.webContents, level);
}
let backend = null;
let backendProcess = null;
let mainWindow = null;
let shuttingDown = false;
let shutdownComplete = false;
let failedTest = false;
const testMode = process.env.HDR_FINISHER_TEST_MODE === "1"
  || (Boolean(process.env.HDR_FINISHER_USER_DATA_DIR) && /(?:^|[-_])test[-_]/i.test(path.basename(app.getPath("userData"))));
if (testMode) require("./lib/test-mode.cjs").installTestDialogs(dialog, {
  fail: () => { failedTest = true; void beginShutdown(); },
});
const untitledDocumentState = { path: "", dirty: false, displayName: "Untitled" };
let documentState = untitledDocumentState;
let renderingMode = "auto";
let applicationPreferences = null;
let preferencesIo = Promise.resolve();
let updateCheckCache = null;
let updateCheckCacheWrite = Promise.resolve();
let pendingProjectOpen = null;
let editorOpenIntent = 0;
let rendererReady = false;
let splash = null;
// At launch the main window loads hidden behind the splash and is shown by
// revealMainWindow(); a main window opened later shows itself when ready.
let awaitingStartupReveal = false;
const windows = new Map();
let libraryWindowState = null;
let libraryCommandState = { selected: 0, copied: false, active: false };
let libraryPasteRequest = 0;
const pendingLibraryPastes = new Map();
const libraryCommands = new Set(["copy-grade", "paste-grade", "paste-grade-choose", "quick-export", "add-export-selection"]);
let processDiagnostics = null;
let windowFailure = null;
const knownProjectPaths = new Set();
const grantedExportPaths = new Set();

function applicationPreferencesPath() {
  return path.join(app.getPath("userData"), "application-preferences.json");
}

function updateCheckCachePath() {
  return path.join(app.getPath("userData"), "update-check-cache.json");
}

function inPreferencesOrder(operation) {
  const result = preferencesIo.then(operation);
  preferencesIo = result.catch(() => {});
  return result;
}

function loadApplicationPreferences() {
  try {
    applicationPreferences = sanitizeApplicationPreferences(JSON.parse(fs.readFileSync(applicationPreferencesPath(), "utf8")));
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("Could not load application preferences:", error);
    applicationPreferences = sanitizeApplicationPreferences(DEFAULT_APPLICATION_PREFERENCES);
  }
  renderingMode = applicationPreferences.renderingMode;
}

function setRenderingMode(mode) {
  if (!["auto", "gpu", "cpu"].includes(mode)) return false;
  return inPreferencesOrder(async () => {
    try {
      await saveApplicationPreferences({ ...applicationPreferences, renderingMode: mode });
    } catch (error) {
      buildMenu(); // Restore the radio item after a failed native menu click.
      showPreferencesError(error);
      return false;
    }
    try { sendCommand("rendering-mode", { mode }); }
    catch (error) { console.warn("Could not update Grade's rendering mode:", error); }
    return true;
  });
}

async function setBackendMemorySetting(engine, bytes) {
  if (!engine) throw new Error("The image engine is unavailable.");
  const response = await fetch(`${engine.url}/api/library/memory-setting`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-HDR-Finisher-Token": engine.authoringSecret },
    body: JSON.stringify({ bytes }),
  });
  if (!response.ok) throw new Error(await response.text());
}

async function saveApplicationPreferences(next, { notify = true } = {}) {
  const previous = applicationPreferences;
  const memoryChanged = next.appMemoryBytes !== previous.appMemoryBytes;
  const engine = backend;
  const destination = applicationPreferencesPath();
  const temporary = `${destination}.tmp`;
  try {
    fs.mkdirSync(app.getPath("userData"), { recursive: true });
    fs.writeFileSync(temporary, JSON.stringify(next, null, 2));
    if (memoryChanged) await setBackendMemorySetting(engine, next.appMemoryBytes);
    fs.renameSync(temporary, destination);
  } catch (error) {
    try { fs.rmSync(temporary, { force: true }); }
    catch (cause) { console.warn("Could not remove the temporary settings file:", cause); }
    if (memoryChanged && engine && backend === engine) {
      // Settings may already have sent the new budget to the engine.
      try { await setBackendMemorySetting(engine, previous.appMemoryBytes); }
      catch (cause) {
        throw new Error(`${error.message}\n\nThe image engine could not restore the previous memory setting. Restart HDR Finisher to restore it.`, { cause });
      }
    }
    throw error;
  }
  applicationPreferences = next;
  if (!notify) return next;
  renderingMode = next.renderingMode;
  buildMenu();
  const library = windows.get("library")?.window;
  if (library && !library.isDestroyed() && !library.webContents.isCrashed()) {
    try {
      library.webContents.send("desktop:library-window", { action: "theme", theme: next.theme, accent: next.accent, developedBadge: next.developedBadge });
    } catch (error) { console.warn("Could not update the Library appearance:", error); }
  }
  return next;
}

function showPreferencesError(error) {
  const parent = mainWindow || windows.get("library")?.window;
  const options = { type: "error", message: "Settings could not be saved.", detail: error.message, buttons: ["OK"] };
  const shown = parent && !parent.isDestroyed() ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options);
  void shown.catch(cause => console.warn("Could not show the settings save error:", cause));
}

function directoryPreference(key, fallbackName) {
  return applicationPreferences?.folders?.[key] || app.getPath(fallbackName);
}

function ensurePresetLibrary(directory) {
  fs.mkdirSync(directory, { recursive: true });
  fs.mkdirSync(path.join(directory, "Keyboard Shortcuts"), { recursive: true });
  fs.mkdirSync(path.join(directory, "Grading"), { recursive: true });
  return directory;
}

function defaultPresetDirectory() {
  const candidates = [];
  if (process.env.PORTABLE_EXECUTABLE_DIR) candidates.push(path.join(path.resolve(process.env.PORTABLE_EXECUTABLE_DIR), "HDR Finisher Presets"));
  if (app.isPackaged && process.platform !== "darwin") candidates.push(path.join(path.dirname(app.getPath("exe")), "HDR Finisher Presets"));
  for (const candidate of candidates) {
    try {
      fs.accessSync(path.dirname(candidate), fs.constants.W_OK);
      ensurePresetLibrary(candidate);
      fs.accessSync(candidate, fs.constants.W_OK);
      return candidate;
    } catch {}
  }
  return ensurePresetLibrary(path.join(app.getPath("userData"), "HDR Finisher Presets"));
}

function gradingPresetDirectory() {
  const library = ensurePresetLibrary(applicationPreferences?.folders?.presetSave || defaultPresetDirectory());
  return path.join(library, "Grading");
}

async function pathExists(filePath) {
  try {
    await fs.promises.access(filePath);
    return true;
  } catch {
    return false;
  }
}

let gradingPresetIo = Promise.resolve();
const gradingPresetMaxLength = 200000;
function inGradingPresetOrder(operation) {
  const result = gradingPresetIo.then(operation);
  // Return errors to callers without letting one failed operation close the queue.
  gradingPresetIo = result.catch(() => {});
  return result;
}

function cleanGradingPresetPayload(value) {
  const groupId = typeof value?.groupId === "string" ? value.groupId : "";
  const name = typeof value?.name === "string" ? value.name.trim().replace(/\s+/g, " ") : "";
  if (!GRADING_PRESET_GROUPS.has(groupId)) throw new Error("Unknown grading preset group.");
  if (!name || name.length > 80) throw new Error("Preset names must contain 1 to 80 characters.");
  if (!value.values || typeof value.values !== "object" || Array.isArray(value.values)) throw new Error("Invalid grading preset values.");
  const values = JSON.parse(JSON.stringify(value.values));
  if (JSON.stringify(values).length > gradingPresetMaxLength) throw new Error("The grading preset is too large.");
  const recipeVersion = Number.isInteger(value?.recipeVersion) && value.recipeVersion > 0 ? value.recipeVersion : 1;
  return { groupId, name, recipeVersion, values, ...(value.app_version ? {app_version:value.app_version} : {}), ...(value.section_versions ? {section_versions:value.section_versions} : {}) };
}

function gradingPresetFilename(groupId, name) {
  const slug = name.normalize("NFKD").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "preset";
  const identity = crypto.createHash("sha256").update(`${groupId}\0${name.toLocaleLowerCase("en-US")}`).digest("hex").slice(0, 12);
  return `${groupId}--${slug}--${identity}.hdrf-grade.json`;
}

function listGradingPresets(groupId) {
  if (!GRADING_PRESET_GROUPS.has(groupId)) throw new Error("Unknown grading preset group.");
  const directory = gradingPresetDirectory();
  return inGradingPresetOrder(async () => {
    const filenames = (await fs.promises.readdir(directory)).filter((filename) => {
      if (!filename.endsWith(".hdrf-grade.json")) return false;
      const match = /^([a-z-]+)--[a-zA-Z0-9-]+--[0-9a-f]{12}\.hdrf-grade\.json$/.exec(filename);
      // Preserve the read cap and still validate all candidates by payload.
      return !match || !GRADING_PRESET_GROUPS.has(match[1]) || match[1] === groupId;
    }).slice(0, 500);
    const presets = [];
    for (const filename of filenames) {
      try {
        // Read at most one byte beyond the largest UTF-8 representation of a
        // file within the character limit. A larger file always fails below.
        let source = "";
        for await (const chunk of fs.createReadStream(path.join(directory, filename), {
          encoding: "utf8", end: gradingPresetMaxLength * 3,
        })) source += chunk;
        if (source.length > gradingPresetMaxLength) continue;
        const preset = cleanGradingPresetPayload(JSON.parse(source));
        if (preset.groupId === groupId) presets.push({ id: filename, ...preset });
      } catch { /* Unreadable or invalid preset files are not listed. */ }
    }
    return presets.sort((left, right) => left.name.localeCompare(right.name));
  });
}

function saveGradingPreset(value) {
  const preset = cleanGradingPresetPayload(value);
  const source = JSON.stringify({ schemaVersion: 1, ...preset });
  if (source.length > gradingPresetMaxLength) throw new Error("The grading preset is too large.");
  const directory = gradingPresetDirectory();
  const filename = gradingPresetFilename(preset.groupId, preset.name);
  const destination = path.join(directory, filename);
  const temporary = `${destination}.tmp`;
  return inGradingPresetOrder(async () => {
    if (await pathExists(destination)) {
      const original = await fs.promises.readFile(destination);
      const digest = crypto.createHash("sha256").update(original).digest("hex");
      const backup = `${destination}.${digest}.backup`;
      if (!(await pathExists(backup))) await fs.promises.writeFile(backup, original, {flag:"wx"});
    }
    await fs.promises.writeFile(temporary, source);
    await fs.promises.rename(temporary, destination);
    return { id: filename, ...preset };
  });
}

function deleteGradingPreset(presetId) {
  if (typeof presetId !== "string" || path.basename(presetId) !== presetId || !presetId.endsWith(".hdrf-grade.json")) {
    throw new Error("Invalid grading preset.");
  }
  const file = path.join(gradingPresetDirectory(), presetId);
  return inGradingPresetOrder(async () => {
    await fs.promises.rm(file, { force: true });
    return true;
  });
}

function semverParts(version) {
  const match = String(version || "").trim().replace(/^v/i, "").match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
  return match ? match.slice(1).map(Number) : null;
}

function isNewerVersion(candidate, current) {
  const next = semverParts(candidate);
  const installed = semverParts(current);
  if (!next || !installed) return false;
  for (let index = 0; index < 3; index += 1) {
    if (next[index] !== installed[index]) return next[index] > installed[index];
  }
  return false;
}

async function checkForUpdates({ force = false } = {}) {
  const now = Date.now();
  const currentVersion = app.getVersion();
  if (updatesManagedByStore()) {
    return {
      status: "managed",
      currentVersion,
      message: "Updates are managed by your Flatpak software center.",
      checkedAt: new Date(now).toISOString(),
    };
  }
  if (!updateCheckCache) {
    try {
      const cached = JSON.parse(await fs.promises.readFile(updateCheckCachePath(), "utf8"));
      if (Number.isFinite(cached.checkedAt) && cached.result && typeof cached.result === "object") updateCheckCache ??= cached;
    } catch (error) {
      if (error.code !== "ENOENT") console.warn("Could not read the update cache:", error);
    }
  }
  const cachedResult = cachedUpdateResult(updateCheckCache, currentVersion, now);
  if (!force && cachedResult) return cachedResult;
  const cacheResult = async (result) => {
    const cache = updateCheckCache = { checkedAt: now, result };
    // A manual check can overlap the automatic one. Save in completion order.
    updateCheckCacheWrite = updateCheckCacheWrite
      .then(() => fs.promises.writeFile(updateCheckCachePath(), JSON.stringify(cache)))
      .catch((error) => console.warn("Could not save the update cache:", error));
    await updateCheckCacheWrite;
    return result;
  };
  try {
    const response = await fetch("https://api.github.com/repos/LucienMidnight/hdr-finisher/releases/latest", {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2026-03-10",
        "User-Agent": `HDR-Finisher/${currentVersion}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}.`);
    const release = await response.json();
    const latestVersion = String(release.tag_name || "").replace(/^v/i, "");
    const releaseUrl = typeof release.html_url === "string" ? release.html_url : "";
    const parsedReleaseUrl = new URL(releaseUrl);
    if (!allowedProjectUrl(parsedReleaseUrl.toString())) {
      throw new Error("Unexpected release URL.");
    }
    const result = {
      status: isNewerVersion(latestVersion, currentVersion) ? "available" : "current",
      currentVersion,
      latestVersion,
      releaseName: typeof release.name === "string" ? release.name.slice(0, 160) : "",
      releaseUrl,
      checkedAt: new Date(now).toISOString(),
    };
    return cacheResult(result);
  } catch (error) {
    const result = { status: "unavailable", currentVersion, message: error?.message || "Update check failed.", checkedAt: new Date(now).toISOString() };
    return cacheResult(result);
  }
}

function randomSecret() {
  return crypto.randomBytes(32).toString("hex");
}

function applicationArgs(argv) {
  return argv.filter((value) => isProjectPath(value));
}

function backendCommand() {
  return resolveBackendCommand({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    desktopDirectory: __dirname,
  });
}

let backendLogWriter;
function getBackendLogWriter() {
  if (!backendLogWriter) {
    const logPath = path.join(app.getPath("userData"), "logs", "backend.log");
    let log;
    try {
      log = require("./lib/rotating-log").create(logPath, {backups:7}).stream;
    } catch (error) {
      // Startup and shutdown must still run when diagnostics cannot be opened.
      console.error("Could not initialize backend diagnostics:", error.message);
      log = new Writable({ write(_chunk, _encoding, done) { done(); } });
    }
    const write = require("./lib/backend-log").create(log);
    backendLogWriter = {log, write, events: require("./lib/event-log").create(write), logPath};
  }
  return backendLogWriter;
}
function libraryStage(event, fields = {}) {
  getBackendLogWriter().write(`[library] ${event} ${JSON.stringify({ time: Date.now() / 1000, ...fields })}`);
}

let lastDiagnosticMemory = null;
function desktopEvent(area, event, fields = {}) {
  getBackendLogWriter().events.ingest({ area, event, level: "info", ...fields }, "main", process.pid);
}

async function recordSessionHeader() {
  const { logPath } = getBackendLogWriter();
  const commit = app.isPackaged
    ? await fs.promises.readFile(path.join(process.resourcesPath, "build-commit.txt"), "utf8").catch(() => null)
    : await new Promise(resolve => {
      const root = path.resolve(__dirname, "../..").replaceAll("\\", "/");
      execFile("git", ["-c", `safe.directory=${root}`, "-C", root, "rev-parse", "HEAD"],
        { windowsHide: true, timeout: 2000 }, (error, stdout) => resolve(error ? null : stdout));
    });
  desktopEvent("app", "session_started", {
    version: app.getVersion(), commit: commit?.trim() || null, platform: process.platform,
    arch: process.arch, system_ram_bytes: os.totalmem(), app_memory_setting_bytes: applicationPreferences.appMemoryBytes,
    app_memory_ceiling_bytes: applicationPreferences.appMemoryBytes ?? defaultAppMemoryBytes(),
    log_path: logPath,
  });
}

async function startBackend() {
  const authoringSecret = randomSecret();
  const controlSecret = randomSecret();
  const command = ownedBackendCommand(backendCommand());
  const {log, logPath, write:writeBackendLog, events} = getBackendLogWriter();
  sweepProofScratch(os.tmpdir());
  const proofScratchRoot = createProofScratch(os.tmpdir());
  const current = backendProcess = { authoringSecret, controlSecret, log, logPath, proofScratchRoot };
  const child = current.child = spawn(command.executable, command.args, {
    detached: process.platform !== "win32",
    cwd: command.cwd,
    env: {
      ...process.env,
      // Return freed native image allocations promptly on unified-memory Macs.
      // This changes allocator reuse policy, not any application memory budget.
      ...(process.platform === "darwin" ? { MallocSpaceEfficient: "1" } : {}),
      HDR_FINISHER_MEMORY_BYTES: applicationPreferences.appMemoryBytes == null ? "" : String(applicationPreferences.appMemoryBytes),
      HDR_FINISHER_DESKTOP_SECRET: authoringSecret,
      HDR_FINISHER_DESKTOP_PID: String(process.pid),
      HDR_FINISHER_DESKTOP_CONTROL_SECRET: controlSecret,
      HDR_FINISHER_APP_DATA_DIR: app.getPath("userData"),
      HDR_FINISHER_PROOF_ROOT: proofScratchRoot,
      PYTHONUNBUFFERED: "1",
    },
    windowsHide: true,
    stdio: process.platform === "win32" ? ["ignore", "pipe", "pipe"] : ["ignore", "pipe", "pipe", "pipe"],
  });
  // The desktop can terminate the backend before Python's exit handlers run.
  // Keep its scratch available until the last native helper is out.
  current.cleanScratch = () => current.scratchCleanup ??= waitForBackendProcessTreeExit(child).then(exited => {
    if (exited) clearProofScratch(proofScratchRoot);
    else console.warn("Keeping Proof scratch while a backend process is still running.");
  }).catch(error => console.warn("Could not verify backend exit before Proof scratch cleanup:", error));
  const clearExitedBackendScratch = () => { void current.cleanScratch(); };
  child.once("exit", clearExitedBackendScratch);
  child.once("error", clearExitedBackendScratch);
  const backendStarted = Date.now();
  libraryStage("backend_process_started", { pid: child.pid });
  readline.createInterface({ input: child.stderr }).on("line", line => events.backend(line, child.pid));

  const { readBackendExitCode, waitForBackend } = require("./lib/backend-readiness.cjs");
  const backendExitCode = readBackendExitCode(child);
  const readiness = waitForBackend(child, {
    backendExitCode,
    write: writeBackendLog,
    idleMs: testMode ? 45000 : 90000,
    totalMs: testMode ? 120000 : 300000,
    onProgress: (phase, elapsed) => {
      libraryStage("backend_startup_progress", { phase, duration_ms: elapsed });
      if (elapsed >= 10000) splash?.step(`Starting image engine: ${phase}...`, 0.1, 0.5);
    },
  });

  try {
    markProofBackend(proofScratchRoot, child.pid);
  } catch (error) {
    console.warn(`Could not record Proof scratch ownership: ${error.message}`);
  }
  const ready = await readiness;
  libraryStage("backend_ready", { duration_ms: Date.now() - backendStarted });
  if (ready.protocol_version !== 1 || ready.backend_version !== app.getVersion()) {
    throw new Error(`Desktop/backend version mismatch (${app.getVersion()} / ${ready.backend_version}).`);
  }
  const url = `http://127.0.0.1:${ready.port}`;
  const health = await fetch(`${url}/health`, { signal: AbortSignal.timeout(10000) });
  const healthPayload = await health.json();
  if (!health.ok || healthPayload.status !== "ok") {
    throw new Error("The image-processing backend failed its health check.");
  }
  if (shuttingDown) return;
  if (child.exitCode != null || child.signalCode != null) {
    throw new Error("The image-processing backend exited during its startup health check.");
  }
  current.url = url;
  backend = current;
  child.once("exit", async (code, signal) => {
    if (backend !== current) return;
    backend = null;
    if (current.memoryTimer) clearInterval(current.memoryTimer);
    lastDiagnosticMemory = null;
    const editor = windows.get("main");
    if (editor) {
      editor.readiness.resolve(false);
      editor.closeRequest?.acknowledge?.(false);
      cancelLibraryPastesFor(editor.window);
    }
    if (shuttingDown) return;
    const status = code ?? await backendExitCode ?? signal ?? "unknown";
    if (shuttingDown) return;
    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : windows.get("library")?.window;
    if (parent && !parent.isDestroyed()) {
      const dirty = parent === mainWindow && documentState.dirty;
      dialog.showMessageBox(parent, {
        type: "error",
        title: "HDR Finisher backend stopped",
        message: "The image-processing backend stopped unexpectedly.",
        detail: `${dirty ? "Unsaved edits are still visible; keep this window open while recording any values you need.\n\n" : ""}Restart HDR Finisher to use the image engine again.\n\nExit status: ${status}\n\nLog: ${logPath}`,
        buttons: dirty ? ["Keep Window Open", "Open Logs", "Quit Without Saving"] : ["Open Logs", "Quit"],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      }).then(async ({ response }) => {
        if ((dirty && response === 1) || (!dirty && response === 0)) {
          shell.showItemInFolder(logPath);
          return;
        }
        if ((dirty && response === 2) || (!dirty && response === 1)) await beginShutdown();
      }).catch((error) => console.warn("Could not handle the backend-exit dialog:", error));
    }
  });
}

async function stopBackend() {
  if (!backendProcess) return;
  const current = backendProcess;
  backend = backendProcess = null;
  if (current.memoryTimer) clearInterval(current.memoryTimer);
  try {
    if (current.child) await stopBackendProcess(current.child);
  } catch (error) {
    console.warn(`Backend termination failed: ${error.message}`);
  } finally {
    if (current.cleanScratch) await current.cleanScratch();
    else clearProofScratch(current.proofScratchRoot);
    // The shutdown action still writes to this log after backend termination.
  }
}

async function grantPath(filePath, intent) {
  const response = await fetch(`${backend.url}/api/desktop/grant`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-HDR-Finisher-Control": backend.controlSecret },
    body: JSON.stringify({ path: filePath, intent }),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.detail || "The selected path could not be authorized.");
  return payload;
}

function validateSender(event) {
  if (!backend || !event.senderFrame) throw new Error("Missing desktop sender.");
  const sender = new URL(event.senderFrame.url);
  const expected = new URL(backend.url);
  if (sender.origin !== expected.origin || event.senderFrame !== event.sender.mainFrame) {
    throw new Error("Desktop request rejected from an unexpected frame.");
  }
  const record = [...windows.values()].find((entry) => entry.window.webContents === event.sender);
  if (!record) throw new Error("Unknown desktop window.");
  return record;
}

function currentDisplayState(window = mainWindow) {
  if (!window || window.isDestroyed()) return null;
  const display = screen.getDisplayMatching(window.getBounds());
  const serialized = serializeDisplay(display);
  // DXGI reports physical desktop coordinates, not Electron's DIPs.
  if (serialized && process.platform === "win32") {
    serialized.physicalBounds = screen.dipToScreenRect(null, display.bounds);
  }
  return serialized;
}

function desktopEnvironment(window = mainWindow) {
  const sessionState = process.platform === "linux"
    ? linuxSessionState({
      ozonePlatform: app.commandLine.getSwitchValue("ozone-platform")
        || app.commandLine.getSwitchValue("ozone-platform-hint"),
    })
    : { sessionType: process.platform, nativeWayland: false };
  return {
    apiVersion: 2,
    platform: process.platform,
    unifiedMemory: process.env.HDR_FINISHER_MEMORY_PROFILE === "unified-8gb" ||
      (process.platform === "darwin" && process.arch === "arm64"),
    electronVersion: process.versions.electron,
    appVersion: app.getVersion(),
    packaged: app.isPackaged,
    renderingMode,
    distributionChannel: distributionChannel({ packaged: app.isPackaged }),
    sessionType: sessionState.sessionType,
    nativeWayland: sessionState.nativeWayland,
    currentDisplay: currentDisplayState(window),
  };
}

function sendDisplayState(record) {
  if (!record.ready || record.window.isDestroyed()) return;
  record.window.webContents.send("desktop:display-state", desktopEnvironment(record.window));
}

function scheduleWindowDisplayState(record) {
  clearTimeout(record.displayTimer);
  record.displayTimer = setTimeout(() => sendDisplayState(record), 120);
}

function scheduleDisplayState() {
  for (const record of windows.values()) scheduleWindowDisplayState(record);
}

function checkedLibraryState(snapshot) {
  // A UI snapshot grants no filesystem access and contains no pixel buffers.
  const text = JSON.stringify(snapshot);
  if (!snapshot || typeof snapshot !== "object" || text.length > 2_000_000) throw new Error("Invalid Library state.");
  return JSON.parse(text);
}

function cancelLibraryPastesFor(window) {
  for (const [requestId, pending] of pendingLibraryPastes) {
    if (pending.editor === window || pending.requester === window) finishLibraryPaste(requestId, false);
  }
}

function finishLibraryPaste(requestId, allowed) {
  const pending = pendingLibraryPastes.get(requestId);
  if (!pending) return false;
  clearTimeout(pending.timer);
  pendingLibraryPastes.delete(requestId);
  pending.resolve(allowed === true);
  return true;
}

function registerIpc() {
  ipcMain.on("desktop:diagnostic-event", (event, value) => {
    if (!value || typeof value !== "object") return;
    let role;
    try {
      role = deliveryWindow && !deliveryWindow.isDestroyed() && event.sender === deliveryWindow.webContents
        && event.senderFrame === event.sender.mainFrame ? "delivery_worker" : `renderer_${validateSender(event).role}`;
    } catch { return; }
    if (Object.hasOwn(value, "requested_bytes")) {
      value.app_ram_bytes = lastDiagnosticMemory?.totalBytes ?? null;
      value.app_ram_sample_age_ms = lastDiagnosticMemory ? Date.now() - lastDiagnosticMemory.sampledAt : null;
      value.system_free_bytes = os.freemem();
    }
    getBackendLogWriter().events.ingest(value, role, event.sender.getOSProcessId());
  });
  const handle = (channel, callback) => ipcMain.handle(channel, async (event, ...args) => {
    const record = validateSender(event);
    if (record.role !== "main") throw new Error("This command requires the main window.");
    return callback(...args);
  });

  handle("desktop:recent-projects", () => recentProjects.list());

  // Window commands resolve their sender; photo commands remain main-only.
  const handleWindow = (channel, callback) => ipcMain.handle(channel, async (event, ...args) => {
    const record = validateSender(event);
    return callback(record, ...args);
  });
  ipcMain.handle('desktop:delivery-memory-idle', async (event, idle) => {
    if (!deliveryWindow || deliveryWindow.isDestroyed() || event.sender !== deliveryWindow.webContents
        || event.senderFrame !== event.sender.mainFrame) return;
    // The hidden worker can release completed HTTP bodies during a large
    // transfer. At idle also collect buffers that went out of scope with
    // runJob. A following job must not cancel the previous collection.
    if (idle === true || idle === 'uploads') await collectDeliveryMemory().catch(error =>
      libraryStage('chromium_pressure_error', {reason:error.message}));
  });
  handleWindow("desktop:reclaim-library-storage", async record => {
    // Decision 20: references have been evicted for an actual waiting job.
    // Reuse the existing dead-upload release, without inventing OS pressure.
    await Promise.all([require('./memory-pressure.cjs').notifyChromiumPressure(record.window.webContents, 'moderate'),
      collectDeliveryMemory('moderate')]);
    return true;
  });
  handleWindow("desktop:set-library-command-state", (record, next = {}) => {
    libraryCommandState = { selected: Math.max(0, Number(next.selected) || 0), copied: Boolean(next.copied), active: record.role === "library" || Boolean(next.active) };
    buildMenu(); return true;
  });
  handle("desktop:send-library-command", (command) => {
    if (!libraryCommands.has(command)) throw new Error("Unknown Library command.");
    windows.get("library")?.window.webContents.send("desktop:menu-command", { command }); return true;
  });
  handleWindow("desktop:forward-library-action", (record, action, detail = {}) => {
    if (record.role !== "library" || !["command-state", "grade-replaced", "quick-export", "export-selection", "add-export-selection", "close-grade"].includes(action)) throw new Error("Invalid Library action.");
    if (!mainWindow || mainWindow.isDestroyed()) throw new Error("The grading window is unavailable.");
    mainWindow.webContents.send("desktop:library-window", { ...detail, action });
    if (["quick-export", "export-selection"].includes(action)) { mainWindow.show(); mainWindow.focus(); }
    return true;
  });
  handleWindow("desktop:prepare-library-paste", (record, paths) => {
    if (record.role !== "library" || !Array.isArray(paths) || paths.some(value => typeof value !== "string")) throw new Error("Invalid paste selection.");
    const editor = mainWindow;
    if (!rendererReady || !editor || editor.isDestroyed() || editor.webContents.isCrashed()) return false;
    const requestId = ++libraryPasteRequest;
    return new Promise(resolve => {
      const timer = setTimeout(() => finishLibraryPaste(requestId, false), 300000);
      pendingLibraryPastes.set(requestId, { resolve, timer, editor, requester: record.window });
      try {
        editor.show(); editor.focus();
        editor.webContents.send("desktop:library-window", { action: "prepare-paste", requestId, paths });
      } catch {
        finishLibraryPaste(requestId, false);
      }
    });
  });
  handleWindow("desktop:complete-library-paste", (record, requestId, allowed) => {
    if (record.role !== "main" || pendingLibraryPastes.get(requestId)?.editor !== record.window) return false;
    return finishLibraryPaste(requestId, allowed);
  });
  handleWindow("desktop:open-drop-in-main", async (record, dropped) => {
    if (record.role !== "library") throw new Error("Only Library can forward a dropped file.");
    if (typeof dropped?.path === "string") {
      const filePath = dropped.path;
      if (isProjectPath(filePath)) {
        return forwardLibraryOpen(async () => {
          const selection = await grantPath(filePath, "project-open");
          knownProjectPaths.add(pathKey(selection.path || filePath));
          return { kind: "project", ...selection };
        });
      }
      if (isSourcePath(filePath)) return forwardLibraryOpen(async () => ({ kind: "source", ...(await grantPath(filePath, "source-open")) }));
      throw new Error("This file type cannot be opened in HDR Finisher.");
    }
    if (isSourcePath(dropped?.name) && dropped.bytes instanceof ArrayBuffer) {
      return forwardLibraryOpen(() => ({ kind: "byte-source", name: dropped.name, bytes: dropped.bytes }));
    }
    throw new Error("The dropped file could not be read. Use File › Open to select it.");
  });
  handleWindow("desktop:open-source-in-main", (record, filePath, itemKey) => {
    if (record.role !== "library") throw new Error("Only the library window can request a source open.");
    if (!isSourcePath(filePath)) throw new Error("Select a supported source image.");
    if (itemKey != null && (typeof itemKey !== "string" || itemKey.length > 32768)) throw new Error("Invalid Library item.");
    return forwardLibraryOpen(async () => ({ kind: "source", ...(await grantPath(filePath, "source-open")), itemKey }));
  });
  handle("desktop:pop-out-library", async (snapshot) => {
    if (!windows.has("library")) libraryWindowState = checkedLibraryState(snapshot);
    const window = await createWindow("library"); window.show(); window.focus(); return true;
  });
  handleWindow("desktop:get-library-window", () => ({ detached: windows.has("library"), state: libraryWindowState, theme: applicationPreferences.theme, accent: applicationPreferences.accent, developedBadge: applicationPreferences.developedBadge }));
  handleWindow("desktop:dock-library", (record, snapshot) => {
    if (record.role !== "library") throw new Error("Only Library can dock itself.");
    libraryWindowState = checkedLibraryState(snapshot);
    record.allowClose = true; record.window.close(); return true;
  });
  handle("desktop:focus-library", () => {
    const window = windows.get("library")?.window;
    if (window && !window.isDestroyed()) { window.show(); window.focus(); }
  });
  handleWindow("desktop:choose-source-in-main", (record) => {
    if (record.role !== "library") throw new Error("Only Library can request the grading browser.");
    return forwardLibraryOpen(() => ({ action: "choose-source" }), "desktop:library-window");
  });
  handleWindow("desktop:environment", (record) => desktopEnvironment(record.window));
  // The active card's dedicated video memory, read once: the preview's Auto
  // memory budget is half of it (Preview Responsiveness Tuning Sprint P2).
  let videoMemory = null;
  handleWindow("desktop:video-memory", () => {
    videoMemory = videoMemory || detectVideoMemory({ app });
    return videoMemory;
  });
  handleWindow("desktop:renderer-ready", (record) => {
    record.ready = true;
    if (record.role === "main") {
      rendererReady = true;
      record.readiness.resolve(true);
      void dispatchPendingOpenPaths();
    }
    sendDisplayState(record);
    return true;
  });
  handleWindow("desktop:get-window-state", (record) => ({
    maximized: record.window.isMaximized(),
    fullscreen: record.window.isFullScreen(),
    visible: record.window.isVisible() && !record.window.isMinimized(),
  }));
  handleWindow("desktop:perform-window-action", (record, action) => {
    const window = record.window;
    if (action === "minimize") window.minimize();
    else if (action === "toggle-maximize") window.isMaximized() ? window.unmaximize() : window.maximize();
    else if (action === "fullscreen") window.setFullScreen(!window.isFullScreen());
    else if (action === "close") window.close();
    else throw new Error("Unknown window action.");
    return true;
  });
  handleWindow("desktop:perform-native-edit", (record, action) => {
    const method = { cut: "cut", copy: "copy", paste: "paste", "select-all": "selectAll" }[action];
    if (!method) throw new Error("Unknown edit action.");
    record.window.webContents[method]();
    return true;
  });
  handle("desktop:perform-shell-action", async (action) => {
    if (action !== "about") throw new Error("Unknown shell action.");
    await dialog.showMessageBox(mainWindow, {
      title: "HDR Finisher",
      message: `HDR Finisher ${app.getVersion()}`,
      detail: "Offline HDR finishing and gain-map export.",
      buttons: ["OK"],
    });
    return true;
  });
  handle("desktop:get-preferences", () => applicationPreferences);
  handle("desktop:get-default-preset-directory", () => defaultPresetDirectory());
  handle("desktop:import-grading-preset-file", async () => {
    const result = await dialog.showOpenDialog(mainWindow, {title:"Import grading presets", properties:["openFile"], filters:[{name:"HDR Finisher presets",extensions:["json"]}]});
    if (result.canceled || !result.filePaths.length) return null;
    const file = result.filePaths[0];
    if ((await fs.promises.stat(file)).size > 2*1024*1024) throw Error("Preset file is too large (2 MiB maximum).");
    return fs.promises.readFile(file, "utf8");
  });
  handle("desktop:export-grading-preset-file", async (text) => {
    if (typeof text !== "string" || text.length > 2*1024*1024) throw Error("Invalid preset file.");
    const { format, presets } = JSON.parse(text);
    if (format !== "hdr-finisher-grading-presets") throw Error("Invalid preset file.");
    const result = await dialog.showSaveDialog(mainWindow, {title:"Export grading presets", defaultPath:require(app.isPackaged ? "./shared/grading-preset-files" : "../frontend/grading-preset-files").exportName(presets, presets[0]?.groupId?.replace(/^(hdr|sdr)-/, "")), filters:[{name:"HDR Finisher presets",extensions:["json"]}]});
    if (result.canceled || !result.filePath) return false;
    await fs.promises.writeFile(result.filePath, text, "utf8");
    return true;
  });
  handle("desktop:list-grading-presets", (groupId) => listGradingPresets(groupId));
  handle("desktop:save-grading-preset", (preset) => saveGradingPreset(preset));
  handle("desktop:delete-grading-preset", (presetId) => deleteGradingPreset(presetId));
  handle("desktop:set-preferences", (value) => inPreferencesOrder(async () => {
    try {
      const next = sanitizeApplicationPreferences(value);
      return await saveApplicationPreferences({ ...next, openStageTimings: applicationPreferences.openStageTimings });
    }
    catch (error) {
      showPreferencesError(error);
      throw error;
    }
  }));
  handle("desktop:set-open-stage-timings", (value) => inPreferencesOrder(async () => {
    const openStageTimings = sanitizeOpenStageTimings(value);
    await saveApplicationPreferences({ ...applicationPreferences, openStageTimings }, { notify: false });
  }));
  handle("desktop:choose-library-cache-directory", async () => {
    const result = await dialog.showOpenDialog(mainWindow, {title:"Choose Library cache folder", properties:["openDirectory", "createDirectory"]});
    return result.canceled ? null : result.filePaths[0];
  });
  handle("desktop:library-cache-options", async () => {
    const directory = process.env.PORTABLE_EXECUTABLE_DIR || (app.isPackaged ? path.dirname(process.execPath) : null);
    if (!directory) return {};
    const probe = path.join(directory, `.hdr-cache-probe-${crypto.randomUUID()}`);
    try { await fs.promises.writeFile(probe, "", {flag:"wx"}); return {portable:path.join(directory, "Cache")}; }
    catch { return {}; }
    finally {
      try { await fs.promises.unlink(probe); }
      catch (error) { if (error.code !== "ENOENT") console.warn("Could not remove the Library cache probe:", error); }
    }
  });
  handle("desktop:reveal-library-cache-directory", async (folder) => {
    if (typeof folder !== "string" || !path.isAbsolute(folder)) throw new Error("Invalid cache folder.");
    await fs.promises.mkdir(folder, {recursive:true});
    const problem = await shell.openPath(folder);
    if (problem) throw new Error(problem);
  });
  handle("desktop:choose-preference-directory", async (key) => {
    if (!["projectSave", "projectImport", "fileSave", "fileImport", "presetSave"].includes(key)) throw new Error("Unknown folder preference.");
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "Choose default folder",
      defaultPath: applicationPreferences.folders[key] || (key === "presetSave" ? defaultPresetDirectory() : app.getPath(key.startsWith("project") ? "documents" : "pictures")),
      properties: ["openDirectory", "createDirectory"],
    });
    if (result.canceled) return null;
    return key === "presetSave" ? ensurePresetLibrary(result.filePaths[0]) : result.filePaths[0];
  });
  handle("desktop:reveal-preference-directory", (key) => {
    if (key !== "presetSave") throw new Error("Only the preset library can be revealed from settings.");
    const directory = ensurePresetLibrary(applicationPreferences.folders.presetSave || defaultPresetDirectory());
    shell.showItemInFolder(directory);
    return directory;
  });
  handle("desktop:check-for-updates", (options) => checkForUpdates(options));
  handle("desktop:open-project-website", async (url) => {
    const target = new URL(String(url || "https://github.com/LucienMidnight/hdr-finisher"));
    if (!allowedProjectUrl(target.toString())) {
      throw new Error("Only the HDR Finisher GitHub project can be opened.");
    }
    await shell.openExternal(target.toString());
    return true;
  });
  handle("desktop:open-documentation", async (url) => {
    if (!allowedDocumentationUrl(url)) throw new Error("Only trusted HDR Finisher documentation links can be opened.");
    await shell.openExternal(url);
    return true;
  });
  handle("desktop:write-clipboard-text", (value) => {
    if (typeof value !== "string" || value.length > 32768) throw new Error("Invalid clipboard text.");
    clipboard.writeText(value);
    return true;
  });
  handle("desktop:open-source", async () => {
    const result = await dialog.showOpenDialog(mainWindow, { title: "Import source image", defaultPath: directoryPreference("fileImport", "pictures"), properties: ["openFile"], filters: SOURCE_FILTERS });
    return result.canceled ? null : grantPath(result.filePaths[0], "source-open");
  });
  handle("desktop:grant-source-path", async (filePath) => {
    const resolved = path.resolve(String(filePath || ""));
    if (!isSourcePath(resolved)) throw new Error("Select a supported source image.");
    return grantPath(resolved, "source-open");
  });
  handle("desktop:grant-project-path", async (filePath, intent) => {
    if (!["project-open", "project-save"].includes(intent)) throw new Error("Unknown project path intent.");
    let resolved = path.resolve(String(filePath || ""));
    if (intent === "project-save" && !isProjectPath(resolved)) resolved = `${resolved}.hdrfinisher`;
    if (!isProjectPath(resolved)) throw new Error("Select an HDR Finisher project file.");
    const exists = await pathExists(resolved);
    if (intent === "project-open" && !exists) throw new Error("Select an existing HDR Finisher project.");
    const selection = await grantPath(resolved, intent);
    knownProjectPaths.add(pathKey(selection.path || resolved));
    return { ...selection, exists };
  });
  handle("desktop:relink-source", async () => {
    const result = await dialog.showOpenDialog(mainWindow, { title: "Relink original source", properties: ["openFile"], filters: SOURCE_FILTERS });
    return result.canceled ? null : grantPath(result.filePaths[0], "source-relink");
  });
  handle("desktop:confirm-unsaved-transition", async (options = {}) => {
    return choosePhotoTransition(options.actionLabel);
  });
  handleWindow("desktop:complete-photo-close", (record, allowed) => {
    if (record.role !== "main" || record.window !== mainWindow) return false;
    const request = record.closeRequest;
    if (!request?.acknowledge || (allowed === true && request.command !== "close-photo")) return false;
    request.acknowledge(allowed === true);
    return allowed === true;
  });
  handle("desktop:default-batch-export-directory", async (photo) => {
    const response = await fetch(`${backend.url}/api/batch-export/photos`, {
      method: "POST", headers: {"Content-Type":"application/json", "X-HDR-Finisher-Token":backend.authoringSecret},
      body: JSON.stringify({paths:[photo]}),
    });
    const payload = await response.json();
    if (!response.ok || !payload.photos?.[0]?.source_path) throw new Error("The photo's source folder is unavailable.");
    const selection = await grantPath(path.dirname(payload.photos[0].source_path), "export-directory");
    grantedExportPaths.add(pathKey(selection.path));
    return selection;
  });
  handle("desktop:choose-batch-export-directory", async (initialPath) => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "Choose export folder",
      defaultPath: typeof initialPath === "string" && initialPath ? initialPath : directoryPreference("fileSave", "pictures"),
      properties: ["openDirectory", "createDirectory"],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const selection = await grantPath(result.filePaths[0], "export-directory");
    grantedExportPaths.add(pathKey(selection.path || result.filePaths[0]));
    return selection;
  });
  handle("desktop:choose-export-path", async (options = {}) => {
    const extension = typeof options.extension === "string" ? options.extension.replace(/^\./, "") : "jpg";
    const suggested = safeSuggestedName(options.suggestedName, `hdr_finisher_export.${extension}`);
    const result = await dialog.showSaveDialog(mainWindow, {
      title: "Export finished image",
      defaultPath: path.join(typeof options.directory === "string" && options.directory ? options.directory : directoryPreference("fileSave", "pictures"), suggested),
      filters: [{ name: typeof options.formatName === "string" ? options.formatName : "Finished image", extensions: [extension] }],
    });
    if (result.canceled || !result.filePath || !isExportPath(result.filePath)) return null;
    const resolved = path.resolve(result.filePath);
    const selection = await grantPath(resolved, "export-file");
    grantedExportPaths.add(pathKey(selection.path || resolved));
    // The native dialog returns a path without the identity of any file it
    // confirmed. Let the export request check for an existing target.
    return selection;
  });
  handle("desktop:resolve-dropped-files", async (paths) => {
    if (!Array.isArray(paths) || paths.length > 16) throw new Error("Invalid dropped-file request.");
    const results = [];
    for (const filePath of paths) {
      if (isProjectPath(filePath)) {
        const selection = await grantPath(filePath, "project-open");
        knownProjectPaths.add(pathKey(selection.path || filePath));
        results.push({ kind: "project", ...selection });
      } else if (isSourcePath(filePath)) {
        results.push({ kind: "source", ...(await grantPath(filePath, "source-open")) });
      }
    }
    return results;
  });
  // Activity in the Library window can reveal a finished batch too.
  handleWindow("desktop:reveal-path", async (_record, filePath) => {
    const resolved = path.resolve(String(filePath || ""));
    if (!withinGrantedPath(resolved, grantedExportPaths)) throw new Error("Only exports created in this run can be revealed.");
    shell.showItemInFolder(resolved);
    return true;
  });
  handle("desktop:open-path", async (filePath) => {
    const resolved = path.resolve(String(filePath || ""));
    if (!withinGrantedPath(resolved, grantedExportPaths)) throw new Error("Only exports created in this run can be opened.");
    return shell.openPath(resolved);
  });
  handle("desktop:open-proof", async (url) => {
    if (!allowedProofUrl(url, backend.url)) throw new Error("Only local read-only proof URLs can be opened.");
    await shell.openExternal(url);
    return true;
  });
  handleWindow("desktop:set-document-state", async (record, next = {}) => {
    if (record.role !== "main" || record.window !== mainWindow) throw new Error("This command requires the main window.");
    const nextPath = typeof next.path === "string" ? next.path : "";
    if (nextPath && !knownProjectPaths.has(pathKey(nextPath))) throw new Error("Unknown project path.");
    const remembered = nextPath && nextPath !== documentState.path
      ? recentProjects.remember(nextPath).catch((error) => console.warn("The project could not be added to Recent projects.", error))
      : null;
    documentState = {
      path: nextPath,
      dirty: Boolean(next.dirty),
      sidecar: Boolean(next.sidecar),
      conflict: Boolean(next.conflict),
      displayName: safeSuggestedName(next.displayName, "Untitled"),
    };
    if (documentState.path) app.addRecentDocument(documentState.path);
    updateWindowDocumentState();
    if (!documentState.dirty && record.closeRequest?.command === "save") record.closeRequest.acknowledge?.(true);
    // Handle the window update and save acknowledgement before waiting for I/O.
    await remembered;
    return true;
  });
  ipcMain.on("desktop:set-operation-progress", (event, progress = {}) => {
    // Unlike invoke handlers, event listeners have no rejected promise to
    // return to the renderer. Ignore late events from a closed window.
    let record;
    try { record = validateSender(event); } catch { return; }
    if (record.role !== "main" || !progress || typeof progress !== "object"
        || !mainWindow || mainWindow.isDestroyed()) return;
    const value = progress.value;
    mainWindow?.setProgressBar(Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : -1, {
      mode: ["normal", "paused", "error", "indeterminate"].includes(progress.state) ? progress.state : "normal",
    });
  });
}

function updateWindowDocumentState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const marker = documentState.dirty ? " *" : "";
  mainWindow.setTitle(`HDR Finisher${marker}`);
  if (process.platform === "darwin") {
    mainWindow.setDocumentEdited(documentState.dirty);
    mainWindow.setRepresentedFilename(documentState.path || "");
  }
  buildMenu();
}

function sendCommand(command, payload = null) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("desktop:menu-command", { command, payload });
}

function sendLibraryMenuCommand(command) {
  const library = windows.get("library")?.window;
  if (library?.isFocused()) library.webContents.send("desktop:menu-command", { command });
  else sendCommand(command);
}

function sendWindowState(window = mainWindow) {
  if (!window || window.isDestroyed()) return;
  window.webContents.send("desktop:window-state", {
    maximized: window.isMaximized(),
    fullscreen: window.isFullScreen(),
    visible: window.isVisible() && !window.isMinimized(),
  });
}

function buildMenu() {
  if (process.platform !== "darwin") {
    Menu.setApplicationMenu(null);
    return;
  }
  const hasDocument = Boolean(documentState.displayName && documentState.displayName !== "Untitled");
  const template = [
    {
      label: "File",
      submenu: [
        { label: "Import source…", click: () => sendCommand("open-source") },
        { label: "Open project…", click: () => sendCommand("open-project") },
        { label: "Open recent…", click: () => sendCommand("recent-projects") },
        { type: "separator" },
        { label: "Save", enabled: hasDocument, click: () => sendCommand("save") },
        { label: "Save as…", enabled: hasDocument, click: () => sendCommand("save-as") },
        { type: "separator" },
        { label: "Export…", enabled: hasDocument, click: () => sendCommand("export") },
        { type: "separator" },
        { label: "Revert HDR", enabled: hasDocument, click: () => sendCommand("revert-hdr") },
        { label: "Revert SDR", enabled: hasDocument, click: () => sendCommand("revert-sdr") },
        { type: "separator" },
        process.platform === "darwin" ? { role: "close" } : { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { label: "Undo", enabled: hasDocument, click: () => sendCommand("undo") },
        { label: "Redo", enabled: hasDocument, click: () => sendCommand("redo") },
        { type: "separator" },
        { label: "Copy grade", enabled: libraryCommandState.active && libraryCommandState.selected === 1, click: () => sendLibraryMenuCommand("copy-grade") },
        { label: "Paste grade", enabled: libraryCommandState.active && libraryCommandState.selected > 0 && libraryCommandState.copied, click: () => sendLibraryMenuCommand("paste-grade") },
        { label: "Paste grade (choose settings)…", enabled: libraryCommandState.active && libraryCommandState.selected > 0 && libraryCommandState.copied, click: () => sendLibraryMenuCommand("paste-grade-choose") },
        { label: "Quick export…", enabled: libraryCommandState.active && libraryCommandState.selected > 0, click: () => sendLibraryMenuCommand("quick-export") },
        { type: "separator" },
        { label: "Settings…", click: () => sendCommand("settings") },
        { type: "separator" },
        {
          label: "Rendering mode",
          submenu: [
            { label: "Auto (recommended)", type: "radio", checked: renderingMode === "auto", click: () => setRenderingMode("auto") },
            { label: "GPU preferred", type: "radio", checked: renderingMode === "gpu", click: () => setRenderingMode("gpu") },
            { label: "CPU compatibility", type: "radio", checked: renderingMode === "cpu", click: () => setRenderingMode("cpu") },
          ],
        },
        { type: "separator" },
        { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll", label: "Select all" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "resetZoom", label: "Actual size" },
        { role: "zoomIn", label: "Zoom in" },
        { role: "zoomOut", label: "Zoom out" },
        { type: "separator" },
        {
          label: "Preview compares",
          submenu: [
            { label: "HDR / SDR", type: "radio", checked: true, click: () => sendCommand("compare-mode", { mode: "lanes" }) },
            { label: "Before / after", type: "radio", click: () => sendCommand("compare-mode", { mode: "before" }) },
          ],
        },
        {
          label: "Navigate window",
          submenu: ["always", "auto", "off"].map((mode) => ({
            label: { always: "Always show", auto: "Auto", off: "Off" }[mode],
            type: "radio",
            checked: (applicationPreferences?.navigationWindow || "auto") === mode,
            click: () => sendCommand("navigation-window", { mode }),
          })),
        },
        { type: "separator" },
        { role: "togglefullscreen", label: "Toggle full screen" },
      ],
    },
    { label: "Window", submenu: [{ role: "minimize" }, { role: "zoom" }] },
    {
      label: "Help",
      submenu: [
        { label: "HDR Finisher help", click: () => sendCommand("help") },
        { label: "Check for updates…", click: () => sendCommand("check-updates") },
        { type: "separator" },
        { label: "Open logs", click: () => shell.showItemInFolder(getBackendLogWriter().logPath) },
        { label: "About HDR Finisher", click: () => dialog.showMessageBox(mainWindow, { title: "HDR Finisher", message: `HDR Finisher ${app.getVersion()}`, detail: "Offline HDR finishing and gain-map export.", buttons: ["OK"] }) },
      ],
    },
  ];
  if (process.platform === "darwin") {
    template.unshift({
      label: app.name,
      submenu: [
        { role: "about" },
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers", label: "Hide others" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" },
      ],
    });
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function windowStatePath(role) {
  return path.join(app.getPath("userData"), role === "main" ? "window-state.json" : `window-state-${role}.json`);
}

function restoredBounds(role) {
  const statePath = windowStatePath(role);
  try {
    const value = JSON.parse(fs.readFileSync(statePath, "utf8"));
    const display = screen.getAllDisplays().find((candidate) => {
      const area = candidate.workArea;
      return value.x < area.x + area.width && value.x + value.width > area.x && value.y < area.y + area.height && value.y + value.height > area.y;
    });
    if (display) return clampWindowBounds(value, display.workArea);
  } catch (error) {
    if (error.code !== "ENOENT") console.warn(`Could not restore ${role} window bounds:`, error);
  }
  const primary = screen.getPrimaryDisplay();
  return clampWindowBounds(DEFAULT_WINDOW_BOUNDS, primary.workArea);
}

function saveWindowBounds(record) {
  const window = record.window;
  if (window.isDestroyed() || window.isMinimized()) return;
  try { fs.writeFileSync(windowStatePath(record.role), JSON.stringify(window.getNormalBounds())); }
  catch (error) { console.warn(`Could not save window bounds: ${error.message}`); }
}

async function createWindow(role = "main") {
  if (windows.has(role)) return windows.get(role).window;
  const isMain = role === "main";
  if (shuttingDown || (!backend && !(isMain && awaitingStartupReveal))) throw new Error("The image engine is unavailable.");
  if (isMain) rendererReady = false;
  const window = new BrowserWindow({
    ...restoredBounds(role),
    minWidth: 1100,
    minHeight: 720,
    show: false,
    ...windowChromeOptions(),
    // Library uses native chrome, including Windows snap.
    ...(isMain ? {} : { frame: true }),
    backgroundColor: windowBackgrounds.themes.get(applicationPreferences.theme) || windowBackgrounds.splash,
    icon: path.join(__dirname, "assets", "icon.png"),
    title: isMain ? "HDR Finisher" : "HDR Finisher — Library",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      additionalArguments: [`--hdr-finisher-theme=${applicationPreferences.theme}`, `--hdr-finisher-accent=${JSON.stringify(applicationPreferences.accent)}`,
        ...(testMode && process.env.HDR_FINISHER_CLEAN_GRAIN_UPGRADE === "1" ? ["--hdr-finisher-clean-grain-upgrade"] : [])],
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webviewTag: false,
      ...(isMain && awaitingStartupReveal ? { backgroundThrottling: false } : {}),
    },
  });
  libraryStage("window_created", { role });
  window.webContents.on("did-finish-load", () => libraryStage("page_loaded", { role }));
  window.webContents.on("console-message", ({ level, message, sourceId, lineNumber }) => {
    const severity = { 2: "warning", 3: "error" }[level] || level;
    if (severity !== "warning" && severity !== "error") return;
    libraryStage("renderer_console", { role, level: severity, message: String(message).slice(0, 2000),
      source: sourceId?.split(/[?#]/, 1)[0], line: lineNumber });
  });
  const record = { role, window, ready: false, displayTimer: null };
  if (isMain) record.readiness = Promise.withResolvers();
  windows.set(role, record);
  if (isMain) {
    mainWindow = window;
    windowFailure = processDiagnostics.attachWindow(window);
  }
  buildMenu();
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.setMenuBarVisibility(false);
  window.webContents.on("will-navigate", (event, url) => {
    if (!backend || new URL(url).origin !== new URL(backend.url).origin) event.preventDefault();
  });
  window.webContents.on("render-process-gone", (_event, details) => {
    cancelLibraryPastesFor(window);
    record.closeRequest?.acknowledge?.(false);
    record.readiness?.resolve(false);
    record.ready = false;
    desktopEvent("app", "renderer_exited", { level: "warn", role, exit_reason: details.reason, exit_code: details.exitCode });
  });
  window.on("close", (event) => {
    saveWindowBounds(record);
    if (!isMain) {
      if (!record.allowClose && !shuttingDown && backend && record.ready && !record.window.webContents.isCrashed()
          && record.window.webContents.getURL().includes("/library")) {
        event.preventDefault(); record.window.webContents.send("desktop:library-window", { action: "close" });
      }
      return;
    }
    if (record.allowClose || shuttingDown) return;
    event.preventDefault();
    void requestClose(record);
  });
  if (isMain) window.on("query-session-end", (event) => {
    saveWindowBounds(record);
    if (documentState.sidecar) return; // Acknowledged edits already have durable recovery.
    if (leaveCurrentPhoto({ dirty: documentState.dirty, systemExit: true })) return;
    event.preventDefault();
    dialog.showMessageBox(window, {
      type: "warning",
      title: "Save changes before signing out",
      message: `HDR Finisher prevented Windows from closing ${documentState.displayName}.`,
      detail: "Save or discard the document, then retry shutdown, restart, or sign out.",
      buttons: ["OK"],
      noLink: true,
    }).catch((error) => console.warn("Could not show the Windows session-end dialog:", error));
  });
  window.on("closed", () => {
    cancelLibraryPastesFor(window);
    record.closeRequest?.acknowledge?.(false);
    record.readiness?.resolve(false);
    clearTimeout(record.displayTimer);
    windows.delete(role);
    if (!isMain && !shuttingDown && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("desktop:library-window", { action: "docked", state: libraryWindowState });
    }
    if (isMain) {
      mainWindow = null;
      windowFailure = null;
      rendererReady = false;
      documentState = untitledDocumentState;
      if (!shuttingDown) buildMenu();
    }
    if (!windows.size && !shuttingDown) void beginShutdown();
  });
  for (const eventName of ["maximize", "unmaximize", "enter-full-screen", "leave-full-screen", "minimize", "restore", "hide", "show"]) {
    window.on(eventName, () => sendWindowState(window));
  }
  for (const eventName of ["move", "resize", "enter-full-screen", "leave-full-screen"]) {
    window.on(eventName, () => scheduleWindowDisplayState(record));
  }
  window.once("ready-to-show", () => {
    if (isMain && awaitingStartupReveal) return;
    if (!window.isDestroyed()) {
      window.show();
      libraryStage("window_visible", { role, duration_ms: Date.now() - libraryAppStarted });
    }
  });
  const secondaryPage = !app.isPackaged && process.env.HDR_FINISHER_DEV_LIBRARY_BROWSER === "1"
    ? "/static/media-browser-standalone.html"
    : !app.isPackaged && process.env.HDR_FINISHER_DEV_LIBRARY_WINDOW === "1"
      ? "/static/window-foundation.html" : "/library";
  try {
    // Without a backend yet, the hidden main window waits; the splash shows.
    if (!isMain || backend) await window.loadURL(isMain ? backend.url : `${backend.url}${secondaryPage}`);
  } catch (error) {
    // Another same-origin navigation can supersede this page load. The
    // backend is already ready; only genuine load failures reach startup.
    if (error.code !== "ERR_ABORTED" || error.errno !== -3) {
      if (!window.isDestroyed()) window.destroy();
      throw error;
    }
  }
  if (isMain) updateWindowDocumentState();
  return window;
}

function revealMainWindow() {
  if (!awaitingStartupReveal) return;
  awaitingStartupReveal = false;
  if (mainWindow && !mainWindow.isDestroyed() && !shuttingDown) {
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.setBackgroundThrottling(true);
    libraryStage("window_visible", { role: "main", duration_ms: Date.now() - libraryAppStarted });
  }
  splash?.close();
  splash = null;
}

function focusEditor(window) {
  if (awaitingStartupReveal) {
    if (splash?.isOpen()) splash.window.focus();
    return;
  }
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

async function ensureEditorWindow() {
  const closing = windows.get("main")?.closeRequest;
  if (closing) await closing.done;
  if (!backend || shuttingDown) throw new Error("The image engine is unavailable.");
  if (!windows.has("main")) await createWindow();
  const record = windows.get("main");
  if (!record || record.window.isDestroyed()) throw new Error("The grading window is unavailable.");
  focusEditor(record.window);
  return record;
}

function canOpenInEditor(record) {
  return backend && !shuttingDown && record?.ready && !record.closeRequest
    && record.window === mainWindow && !record.window.isDestroyed() && !record.window.webContents.isCrashed();
}

async function forwardLibraryOpen(select, channel = "desktop:open-request") {
  const intent = ++editorOpenIntent;
  pendingProjectOpen = null;
  const record = await ensureEditorWindow();
  if (!record.ready) await record.readiness.promise;
  if (intent !== editorOpenIntent) return false;
  if (!canOpenInEditor(record)) throw new Error("The grading window is unavailable.");
  const selection = await select();
  if (intent !== editorOpenIntent) return false;
  if (!canOpenInEditor(record)) throw new Error("The grading window is unavailable.");
  record.window.webContents.send(channel, selection);
  return true;
}

function reportEditorOpenError(error, message = "The grading window could not open.") {
  if (shuttingDown || !backend) return;
  const parent = mainWindow || windows.get("library")?.window;
  const options = { type: "error", message, detail: error.message, buttons: ["OK"] };
  const shown = parent && !parent.isDestroyed() ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options);
  void shown.catch(cause => console.warn("Could not show the open error:", cause));
}

function queueProjectOpen(filePath) {
  pendingProjectOpen = { filePath };
  editorOpenIntent++;
  void dispatchPendingOpenPaths();
}

async function dispatchPendingOpenPaths() {
  const request = pendingProjectOpen;
  if (!request || !backend || shuttingDown) return;
  const { filePath } = request;
  let record;
  try {
    record = await ensureEditorWindow();
    if (request !== pendingProjectOpen || !canOpenInEditor(record) || request.editor === record) return;
    request.editor = record;
    const selection = await grantPath(filePath, "project-open");
    if (request !== pendingProjectOpen || !canOpenInEditor(record)) return;
    const selectedPath = selection.path || path.resolve(filePath);
    knownProjectPaths.add(pathKey(selectedPath));
    app.addRecentDocument(selectedPath);
    record.window.webContents.send("desktop:open-request", { kind: "project", ...selection });
    pendingProjectOpen = null;
  } catch (error) {
    if (request === pendingProjectOpen && (!record || canOpenInEditor(record))) {
      pendingProjectOpen = null;
      reportEditorOpenError(error, "The project could not be opened.");
    }
  } finally {
    if (request.editor === record) request.editor = null;
  }
}

async function choosePhotoTransition(actionLabel = "continue", closing = false) {
  if (!documentState.dirty) return "discard";
  const label = typeof actionLabel === "string" && actionLabel.length <= 80 ? actionLabel : "continue";
  const choice = await dialog.showMessageBox(mainWindow, {
    type: "warning",
    title: "Save changes?",
    message: `Save changes to ${documentState.displayName}?`,
    detail: closing ? "Unsaved editing changes will be lost if you close now."
      : `Unsaved editing changes will be lost if you ${label}.`,
    buttons: ["Save", "Discard", "Cancel"],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  });
  return ["save", "discard", "cancel"][choice.response] || "cancel";
}

async function requestClose(record, quit = false) {
  const { window } = record;
  const isCurrent = () => !shuttingDown && mainWindow === window && !window.isDestroyed();
  if (!isCurrent()) return;
  if (record.closeRequest) {
    if (quit) record.closeRequest.quit = true;
    return;
  }
  const done = Promise.withResolvers();
  const request = record.closeRequest = { quit, done: done.promise };
  const vetoed = reason => desktopEvent("app", "photo_close_outcome", {
    operation: request.quit ? "quit" : "close", outcome: "vetoed", reason,
  });
  const askRenderer = (command) => {
    if (!isCurrent() || !backend || !record.ready || window.webContents.isCrashed()) return false;
    return new Promise(resolve => {
      request.command = command;
      request.acknowledge = (allowed) => {
        request.acknowledge = null;
        resolve(allowed);
      };
      window.webContents.send("desktop:menu-command", { command });
    });
  };
  try {
    if (windowFailure?.hasFailed()) {
      // Acknowledged photo edits remain in recovery after renderer loss.
      vetoed("renderer_failed");
      await windowFailure.showFailure();
      return;
    }
    const allowed = documentState.sidecar && backend ? await askRenderer("close-photo") : await leaveCurrentPhoto({
      dirty: documentState.dirty,
      choose: () => choosePhotoTransition("close now", true),
      save: () => askRenderer("save"),
    });
    if (!allowed) { vetoed("photo_transition_declined"); return; }
    if (!isCurrent()) return;
    if (windowFailure?.hasFailed()) { vetoed("renderer_failed"); return; }
    if (!request.quit && windows.has("library") && backend) {
      // Library stays connected to the same engine, so retire Grade's photo
      // and pending imports before releasing the window that owns them.
      window.setEnabled(false);
      try {
        const response = await fetch(`${backend.url}/api/session/current`, {
          method: "DELETE",
          headers: { "X-HDR-Finisher-Token": backend.authoringSecret },
        });
        if (!response.ok) throw new Error("The image engine could not release the current photo.");
      } finally {
        if (isCurrent()) window.setEnabled(true);
      }
    }
    if (!isCurrent()) return;
    if (request.quit) void beginShutdown();
    else {
      record.allowClose = true;
      window.close();
    }
  } catch (error) {
    vetoed("close_error");
    if (isCurrent()) await dialog.showMessageBox(window, {
      type: "error", message: "Grade could not close.", detail: error.message, buttons: ["OK"],
    }).catch(cause => console.warn("Could not show the Grade close error:", cause));
  } finally {
    record.closeRequest = null;
    done.resolve();
    if (!shuttingDown) void dispatchPendingOpenPaths();
  }
}

async function beginShutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  const action = crypto.randomUUID();
  const started = performance.now();
  desktopEvent("app", "action_started", { action, operation: "shutdown" });
  // before-quit waits for shutdownComplete, so a failed step must still stop
  // the backend, clear Proof scratch and let the app quit.
  try {
    for (const record of [...windows.values()]) {
      saveWindowBounds(record);
      if (!record.window.isDestroyed()) record.window.destroy();
    }
    if (backend) {
      try {
        const response = await fetch(`${backend.url}/api/batch-export/shutdown`, {method:"POST",
          headers:{"X-HDR-Finisher-Token":backend.authoringSecret},signal:AbortSignal.timeout(7000)});
        if (!response.ok) desktopEvent("app", "delivery_shutdown_failed", {
          action, level: "warn", reason: "http_error", http_status: response.status,
        });
      } catch (error) {
        desktopEvent("app", "delivery_shutdown_failed", {
          action, level: "warn", reason: "request_failed", error_message: error.message,
        });
      }
    }
    if (deliveryWindow && !deliveryWindow.isDestroyed()) deliveryWindow.destroy();
    deliveryWindow = null;
  } finally {
    try {
      await stopBackend();
      desktopEvent("app", "action_finished", {
        action, operation: "shutdown", outcome: "success", duration_ms: Math.round(performance.now() - started),
      });
    } finally {
      backendLogWriter?.events.flush();
      if (backendLogWriter) await new Promise(resolve => backendLogWriter.log.end(resolve));
      await Promise.all([recentProjects.flush(), gradingPresetIo, preferencesIo]);
      shutdownComplete = true;
      if (failedTest) app.exit(1);
      else app.quit();
    }
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  processDiagnostics = installProcessDiagnostics({
    app, crashReporter, dialog, shell,
    isShuttingDown: () => shuttingDown,
    getDocumentState: () => documentState,
    onRendererGone: () => {
      rendererReady = false;
      const record = windows.get("main");
      if (record) record.ready = false;
    },
    quit: beginShutdown,
  });
  const initialProjectPath = applicationArgs(process.argv).at(-1);
  if (initialProjectPath) queueProjectOpen(initialProjectPath);
  app.on("second-instance", (_event, argv) => {
    const filePath = applicationArgs(argv).at(-1);
    if (filePath) queueProjectOpen(filePath);
    else if (backend) void ensureEditorWindow().catch(error => reportEditorOpenError(error));
    else if (awaitingStartupReveal && splash?.isOpen()) splash.window.focus();
  });
  app.on("open-file", (event, filePath) => {
    event.preventDefault();
    if (!isProjectPath(filePath)) return;
    queueProjectOpen(filePath);
  });
  app.on("before-quit", (event) => {
    if (shutdownComplete) return;
    event.preventDefault();
    if (shuttingDown) return;
    const editor = windows.get("main");
    if (editor && !editor.window.isDestroyed()) void requestClose(editor, true);
    else beginShutdown();
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") beginShutdown();
  });
  app.on("before-quit", () => backendLogWriter?.events.flush());
  app.on("child-process-gone", (_event, details) => {
    if (details.type === "GPU") desktopEvent("gpu", "gpu_process_exited",
      { level: "warn", exit_reason: details.reason, exit_code: details.exitCode });
  });
  app.on("activate", () => {
    if (backend && !mainWindow) void ensureEditorWindow().catch(error => reportEditorOpenError(error));
  });
  app.whenReady().then(async () => {
    libraryStage("app_start", { time: libraryAppStarted / 1000 });
    libraryStage("app_ready");
    app.setAppUserModelId(APP_ID);
    if (process.platform === "darwin") app.dock?.setIcon(app.isPackaged
      ? path.join(process.resourcesPath, "icon.png") : path.join(__dirname, "assets", "icon.png"));
    loadApplicationPreferences();
    void recordSessionHeader().catch(error => console.error("Could not log session header:", error.message));
    const action = crypto.randomUUID();
    desktopEvent("app", "action_started", { action, operation: "startup" });
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
    try {
      // Python imports and window construction are independent startup work.
      // Start Python before BrowserWindow construction can occupy this thread.
      // The hidden main window is created before the splash so it stays the
      // first window, which test launchers rely on.
      const shellStarted = Date.now();
      awaitingStartupReveal = true;
      const backendStarting = startBackend();
      const windowCreating = createWindow();
      splash = createSplashWindow({
        BrowserWindow, app,
        backgroundColor: windowBackgrounds.splash,
        icon: path.join(__dirname, "assets", "icon.png"),
        isShuttingDown: () => shuttingDown,
        onVisible: () => libraryStage("splash_visible", { duration_ms: Date.now() - libraryAppStarted }),
      });
      splash?.step("Starting image engine…", 0.04, 0.5);
      void backendStarting.then(() => splash?.step("Image engine ready", 0.5), () => {});
      await Promise.all([backendStarting, windowCreating]);
      libraryStage("desktop_startup_join", { duration_ms: Date.now() - shellStarted });
      desktopEvent("app", "action_finished", {
        action, operation: "startup", outcome: shuttingDown ? "cancelled" : "success",
        duration_ms: Date.now() - libraryAppStarted,
      });
      if (shuttingDown || !mainWindow || mainWindow.isDestroyed()) return;
      const activeBackend = backend;
      if (!activeBackend) throw new Error("The image engine stopped during startup.");
      session.defaultSession.webRequest.onBeforeSendHeaders({ urls: [`${activeBackend.url}/*`, `${activeBackend.url.replace("http:","ws:")}/*`] }, (details, callback) => {
        // Never touch details.uploadData here: touching it makes Electron copy a
        // whole upload body (a library handoff is 25-60 MB) into this process.
        // That copy stalls the window while the photo is saved.
        details.requestHeaders["X-HDR-Finisher-Token"] = activeBackend.authoringSecret;
        callback({ requestHeaders: details.requestHeaders });
      });
      registerIpc();
      // One non-overlapping observer counts Electron (including GPU host RAM),
      // Python and late helpers together, before the hard four-GB limit.
      let memorySampling = false, memoryLastLog = 0, memoryLastLevel = null;
      const memoryPressureRelay = require('./memory-pressure.cjs');
      const memoryTrimGate = memoryPressureRelay.pressureGate();
      const gradeTrimGate = memoryPressureRelay.pressureGate();
      const emptyTrimGuard = memoryPressureRelay.emptyTrimGuard();
      const memoryTimer = activeBackend.memoryTimer = setInterval(async () => {
        if (memorySampling || shuttingDown || backend !== activeBackend) return;
        memorySampling = true;
        try {
          const response = await fetch(`${activeBackend.url}/api/library/memory`, {
            headers:{"X-HDR-Finisher-Token":activeBackend.authoringSecret}, signal:AbortSignal.timeout(2000)});
          if (!response.ok) throw Error(`Memory sampling failed (${response.status})`);
          const value = await memoryPressureRelay.withDeadline(response.json());
          if (backend !== activeBackend) return;
          lastDiagnosticMemory = {totalBytes: value.totalBytes, sampledAt: Date.now()};
          // The backend's level comes from measurement and the OS only, never
          // from a refused admission. Trim once when it rises, then at most
          // once per cool-down while it lasts.
          const decision = emptyTrimGuard(value, memoryTrimGate(value.level || "none"),
            !!gradeTrimGate(value.gradePressure || "none"));
          const trimLevel = decision.trimLevel;
          value.reclaim = !!trimLevel;
          value.reclaimLevel = trimLevel || "none";
          value.grainReclaim = decision.grainReclaim;
          const memoryFields = {app_ram_bytes: value.totalBytes, budget_bytes: value.ceilingBytes,
            system_free_bytes: os.freemem(), reserved_bytes: value.reservedBytes,
            cache_bytes: memoryPressureRelay.cacheBytes(value), grade_bytes: value.gradeBytes,
            system_pressure: value.pressure || "none"};
          if (decision.entered) desktopEvent("memory", "cache_trim_paused", {
            route: "cpu", reason: "no_reclaimable_resources", pressure_level: value.level || "none", ...memoryFields});
          if (decision.resumed) desktopEvent("memory", "cache_trim_resumed", {
            route: "cpu", reason: decision.resumed, pressure_level: value.level || "none", ...memoryFields});
          if (trimLevel) desktopEvent("memory", "cache_trim_requested", {
            route: "cpu", reason: memoryPressureRelay.trimReason(value), pressure_level: trimLevel, ...memoryFields});
          if (trimLevel) libraryStage("memory_trim", {level:trimLevel, totalBytes:value.totalBytes,
            targetBytes:value.targetBytes, ceilingBytes:value.ceilingBytes, pressure:value.pressure, waiting:value.waiting});
          if (Date.now()-memoryLastLog > 60000 || value.level !== memoryLastLevel || trimLevel) {
            memoryLastLog = Date.now();
            memoryLastLevel = value.level;
            libraryStage("app_memory", {...value, main:process.memoryUsage(),
              electron:app.getAppMetrics().map(item=>({pid:item.pid,type:item.type,bytes:item.memory.workingSetSize*1024,
                role:item.pid===mainWindow?.webContents.getOSProcessId() ? "main-window" :
                  item.pid===deliveryWindow?.webContents.getOSProcessId() ? "hidden-gpu-delivery-window" : "other"}))});
          }
          for (const record of windows.values()) if (!record.window.isDestroyed()) record.window.webContents.send("desktop:memory-pressure",value);
          if (value.reclaim) {
            // Cache owners release references above. Chromium also needs its
            // native pressure notification to discard dead upload/readback
            // storage in renderer, browser and GPU host processes.
            const pressureStarted = Date.now();
            try {
              await Promise.all([
                ...[...windows.values()].filter(record => !record.window.isDestroyed())
                  .map(record => memoryPressureRelay.notifyChromiumPressure(record.window.webContents, trimLevel)),
                collectDeliveryMemory(trimLevel),
              ]);
            } catch (error) {
              libraryStage("chromium_pressure_error", {reason:error.message});
            }
            if (backend !== activeBackend) return;
            libraryStage("chromium_pressure_timing", {level:trimLevel,duration_ms:Date.now()-pressureStarted});
            const reclaimed=await fetch(`${activeBackend.url}/api/library/memory-reclaim`, {method:"POST",
              headers:{"X-HDR-Finisher-Token":activeBackend.authoringSecret,"Content-Type":"application/json"},
              body:JSON.stringify({pressure:trimLevel}),signal:AbortSignal.timeout(2000)});
            await memoryPressureRelay.withDeadline(reclaimed.arrayBuffer());
          }
        } catch (error) {
          if (backend !== activeBackend) return;
          desktopEvent("memory", "memory_sample_failed", { level: "warn", route: "refused", reason: "memory_sample_failed" });
          libraryStage("memory_controller_error", {reason:error.message});
          console.error("Memory controller:",error.message);
        }
        finally { memorySampling = false; }
      }, 500);
      memoryTimer.unref();
      for (const eventName of ["display-added", "display-removed", "display-metrics-changed"]) {
        screen.on(eventName, scheduleDisplayState);
      }
      buildMenu();
      splash?.step("Loading interface…", 0.55, 0.78);
      const contents = mainWindow.webContents;
      // The Library frame and the main page finish in either order; each takes
      // the next bar position as it arrives.
      const laterSteps = [[0.8, 0.9], [0.92, 0.97]];
      const laterStep = (text) => splash?.step(text, ...(laterSteps.shift() || [0.97, 0.97]));
      contents.once("dom-ready", () => laterStep("Building workspace…"));
      const frameLoaded = (_event, isMainFrame) => {
        if (isMainFrame) return;
        contents.removeListener("did-frame-finish-load", frameLoaded);
        laterStep("Library loaded");
      };
      contents.on("did-frame-finish-load", frameLoaded);
      // A stalled page must not leave the app hidden behind the splash.
      const revealFallback = setTimeout(() => revealMainWindow(), 20000);
      try {
        await mainWindow.loadURL(backend.url);
      } finally {
        contents.removeListener("did-frame-finish-load", frameLoaded);
      }
      // Earlier versions loaded a Starting page first; keep Back from
      // returning to anything before the app.
      mainWindow.webContents.navigationHistory.clear();
      splash?.step("Ready", 1);
      // Let the bar finish before the window swaps.
      await new Promise((resolve) => setTimeout(resolve, 300));
      clearTimeout(revealFallback);
      revealMainWindow();
      if (backend === activeBackend && process.env.HDR_FINISHER_QUICK_LIBRARY_CONFIG) {
        void require("./quick-library-test.cjs").run({app, window:mainWindow, backend})
          .catch(error => console.error("Quick Library check:", error));
      }
      setTimeout(async () => {
      if (shuttingDown || backend !== activeBackend) return;
      deliveryWindow = new BrowserWindow({show:false, webPreferences:{
        preload:path.join(__dirname, 'delivery-memory-preload.cjs'),
        contextIsolation:true, nodeIntegration:false, sandbox:true, backgroundThrottling:false,
      }});
      await deliveryWindow.loadURL(`${activeBackend.url}/static/gpu-delivery.html`).catch(error => console.error("GPU delivery startup",error));
      }, 1000);
      if (!app.isPackaged && (process.env.HDR_FINISHER_DEV_LIBRARY_WINDOW === "1" || process.env.HDR_FINISHER_DEV_LIBRARY_BROWSER === "1")) {
        await createWindow("library");
      }
    } catch (error) {
      desktopEvent("app", "action_finished", {
        level: "error", action, operation: "startup", outcome: "error", route: "refused", reason: "startup_failed", error: error.message, log_path: getBackendLogWriter().logPath,
        duration_ms: Date.now() - libraryAppStarted,
      });
      splash?.close();
      await stopBackend();
      if (shuttingDown) return;
      console.error(`[startup] ${error.stack || error}; log: ${getBackendLogWriter().logPath}`);
      if (testMode) { failedTest = true; await beginShutdown(); return; }
      await dialog.showMessageBox({ type: "error", title: "HDR Finisher could not start", message: "HDR Finisher could not start its image-processing backend.", detail: error.message, buttons: ["Quit"] });
      beginShutdown();
    }
  });
}
