const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const { leaveCurrentPhoto } = require("../../frontend/photo-transition");

const source = fs.readFileSync(require.resolve("../main.js"), "utf8");
const nextTurn = () => new Promise(resolve => setImmediate(resolve));

test("a failed Windows session-end dialog is logged without allowing a dirty project to close", async () => {
  const window = new EventEmitter();
  let blocked = 0, saves = 0;
  const warnings = [];
  const error = Error("window unavailable");
  const context = vm.createContext({
    isMain: true, window, record: {},
    saveWindowBounds() { saves++; }, documentState: { dirty: true, displayName: "Photo" }, leaveCurrentPhoto,
    dialog: { async showMessageBox() { throw error; } },
    console: { warn: (_message, cause) => warnings.push(cause) },
  });
  vm.runInContext(source.slice(source.indexOf('if (isMain) window.on("query-session-end"'),
    source.indexOf('window.on("closed"')), context);
  window.emit("query-session-end", { preventDefault() { blocked++; } });
  await nextTurn();
  assert.equal(saves, 1);
  assert.equal(blocked, 1);
  assert.deepEqual(warnings, [error]);
});

async function startStubBackend({ mainWindow = null, windows = new Map(), ...overrides } = {}) {
  const status = new PassThrough();
  const child = Object.assign(new EventEmitter(), { pid: 123, exitCode: null, signalCode: null,
    stdio: [null, null, null, status] });
  const context = vm.createContext({
    backend: null, backendProcess: null, shuttingDown: false, testMode: true,
    randomSecret: () => "test", backendCommand: () => ({ executable: "stub", args: [], cwd: "." }),
    ownedBackendCommand: command => command, waitForBackendProcessTreeExit: async () => true,
    getBackendLogWriter: () => ({ events: { backend() {} }, logPath: "engine.log" }),
    os: { tmpdir: () => "." }, sweepProofScratch() {}, createProofScratch: () => "scratch",
    clearProofScratch() {}, markProofBackend() {}, spawn: () => child,
    libraryStage() {}, readline: { createInterface: () => new EventEmitter() },
    require: () => ({ ...require("../lib/backend-readiness.cjs"),
      waitForBackend: async () => ({ protocol_version: 1, backend_version: "1.1.0", port: 1025 }) }),
    process: { platform: "darwin", env: {}, pid: 1 }, applicationPreferences: {},
    app: { getPath: () => ".", getVersion: () => "1.1.0" },
    AbortSignal, fetch: async () => ({ ok: true, json: async () => ({ status: "ok" }) }),
    mainWindow, windows, documentState: { dirty: true }, lastDiagnosticMemory: { totalBytes: 1 },
    ...overrides,
  });
  vm.runInContext(source.slice(source.indexOf("async function startBackend("),
    source.indexOf("async function stopBackend(")), context);
  await context.startBackend();
  return { child, context };
}

test("a failed backend-exit dialog is logged without authorizing shutdown", async () => {
  const warnings = [];
  const error = Error("window unavailable");
  let quits = 0;
  const { child } = await startStubBackend({
    mainWindow: { isDestroyed: () => false },
    dialog: { async showMessageBox() { throw error; } },
    console: { warn: (_message, cause) => warnings.push(cause) },
    beginShutdown() { quits++; },
  });
  child.emit("exit", 1);
  await nextTurn();
  assert.deepEqual(warnings, [error]);
  assert.equal(quits, 0);
});

test("unexpected backend exit stops polling and tells the surviving Library to restart", async () => {
  const window = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    webContents: { isCrashed: () => false, getURL: () => "http://localhost/library", send() {} },
  });
  const stopped = [];
  const notices = [];
  const { child, context } = await startStubBackend({
    windows: new Map([["library", { window }]]),
    clearInterval: timer => stopped.push(timer),
    dialog: { async showMessageBox(parent, options) { notices.push({ parent, ...options }); return { response: 0 }; } },
    shell: { showItemInFolder() {} },
  });
  context.backend.memoryTimer = "poller";
  child.emit("exit", null, "SIGKILL");
  child.stdio[3].end("23\n");
  await nextTurn();
  assert.equal(context.backend, null);
  assert.equal(context.lastDiagnosticMemory, null);
  assert.deepEqual(stopped, ["poller"]);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].parent, window);
  assert.match(notices[0].detail, /Restart HDR Finisher/);
  assert.match(notices[0].detail, /Exit status: 23/);
  assert.doesNotMatch(notices[0].detail, /Unsaved edits/);

  Object.assign(context, { isMain: false, window, record: { window, ready: true }, saveWindowBounds() {} });
  vm.runInContext(source.slice(source.indexOf('window.on("close",'), source.indexOf('if (isMain) window.on("query-session-end"')), context);
  let prevented = false;
  window.emit("close", { preventDefault() { prevented = true; } });
  assert.equal(prevented, false, "Library close cannot depend on IPC after the backend exits");
});
