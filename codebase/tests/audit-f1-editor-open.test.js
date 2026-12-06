const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const vm = require("node:vm");
const { isProjectPath, isSourcePath, pathKey } = require("../desktop/lib/validation");

const source = fs.readFileSync(require.resolve("../desktop/main.js"), "utf8");
const nextTurn = () => new Promise(resolve => setImmediate(resolve));

function editorShell() {
  const app = new EventEmitter();
  const handlers = new Map();
  const grants = new Map();
  const opens = [];
  const library = { role: "library", window: { isDestroyed: () => false } };
  const windows = new Map([["library", library]]);
  app.requestSingleInstanceLock = () => true;
  app.addRecentDocument = () => {};
  const context = vm.createContext({
    app, process: { argv: [] }, path, isProjectPath, isSourcePath, pathKey,
    crashReporter: {}, dialog: {}, shell: {},
    applicationArgs: argv => argv.filter(isProjectPath),
    processDiagnostics: null, installProcessDiagnostics() {}, beginShutdown() {},
    windows, mainWindow: null, backend: { url: "http://localhost" },
    awaitingStartupReveal: false, shuttingDown: false, rendererReady: false,
    pendingProjectOpen: null, editorOpenIntent: 0, knownProjectPaths: new Set(),
    ipcMain: { handle: (name, callback) => handlers.set(name, callback), on() {} },
    validateSender: event => event.record,
    sendDisplayState() {},
    grantPath(filePath, intent) {
      return new Promise(resolve => grants.set(filePath, () => resolve({ path: filePath, grant: intent })));
    },
    async createWindow() {
      assert.equal(windows.has("main"), false);
      const window = context.mainWindow = {
        isDestroyed: () => false, isMinimized: () => false, show() {}, focus() {},
        webContents: { isCrashed: () => false, send: (channel, selection) => opens.push([channel, { ...selection }]) },
      };
      windows.set("main", { role: "main", window, ready: false, readiness: Promise.withResolvers() });
      return window;
    },
  });
  vm.runInContext(source.slice(source.indexOf("function registerIpc()"), source.indexOf("function updateWindowDocumentState()")) +
    source.slice(source.indexOf("function focusEditor("), source.indexOf("async function choosePhotoTransition(")) +
    source.slice(source.indexOf("const gotLock = "), source.indexOf("  app.whenReady().then(")) +
    "\n}\nregisterIpc();", context);
  return {
    app, context, windows, grants, opens,
    ready: () => handlers.get("desktop:renderer-ready")({ record: windows.get("main") }),
    openSource: () => handlers.get("desktop:open-source-in-main")({ record: library }, "photo.arw", "item"),
  };
}

test("Finder reopens Grade from detached Library and waits for its ready handshake", async () => {
  const { app, windows, ready, grants, opens } = editorShell();
  const event = { preventDefault() {} };
  app.emit("open-file", event, "project.hdrfinisher");
  assert.ok(windows.has("main"));
  assert.equal(grants.size, 0);
  await ready();
  grants.get("project.hdrfinisher")();
  await nextTurn();
  assert.deepEqual(opens, [["desktop:open-request", { kind: "project", path: "project.hdrfinisher", grant: "project-open" }]]);
});

test("a slow second-instance open cannot replace a newer Finder selection", async () => {
  const { app, ready, grants, opens } = editorShell();
  app.emit("second-instance", {}, ["HDR Finisher", "earlier.hdrfinisher"]);
  await ready();
  assert.ok(grants.has("earlier.hdrfinisher"));
  app.emit("open-file", { preventDefault() {} }, "later.hdrfinisher");
  await nextTurn();
  grants.get("later.hdrfinisher")();
  await nextTurn();
  grants.get("earlier.hdrfinisher")();
  await nextTurn();
  assert.deepEqual(opens.map(([, selection]) => selection.path), ["later.hdrfinisher"]);
});

test("a Library photo opens in the newly started editor only after it is ready", async () => {
  const { windows, ready, grants, opens, openSource } = editorShell();
  const opening = openSource();
  assert.ok(windows.has("main"));
  assert.equal(grants.size, 0);
  await ready();
  await nextTurn();
  grants.get("photo.arw")();
  assert.equal(await opening, true);
  assert.deepEqual(opens, [["desktop:open-request", { kind: "source", path: "photo.arw", grant: "source-open", itemKey: "item" }]]);
});

test("activation and OS open cannot create an editor after the image engine stops", async () => {
  const { app, context, windows } = editorShell();
  context.backend = null;
  app.emit("activate");
  app.emit("open-file", { preventDefault() {} }, "project.hdrfinisher");
  await nextTurn();
  assert.equal(windows.has("main"), false);
});
