const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(require.resolve("../desktop/main.js"), "utf8");
const previous = { theme: "default-dark", renderingMode: "auto", appMemoryBytes: null };
const next = { theme: "studio-gray", renderingMode: "cpu", appMemoryBytes: 5000000000 };

function preferencesShell() {
  const handlers = new Map();
  const events = [];
  const parent = { isDestroyed: () => false };
  const library = { ...parent, webContents: {
    isCrashed: () => false,
    send: (_channel, { theme }) => events.push(["library", theme]),
  } };
  const files = new Map([["application-preferences.json", JSON.stringify(previous)]]);
  const failures = {};
  const context = vm.createContext({
    path, app: { getPath: () => "." },
    backend: { url: "http://localhost", authoringSecret: "test" },
    applicationPreferences: previous, renderingMode: previous.renderingMode, preferencesIo: Promise.resolve(),
    windows: new Map([["library", { window: library }]]), mainWindow: parent,
    ipcMain: { handle: (name, callback) => handlers.set(name, callback), on() {} },
    validateSender: () => ({ role: "main" }), sanitizeApplicationPreferences: value => value,
    buildMenu: () => events.push(["menu", context.renderingMode]),
    sendCommand: (command, { mode }) => events.push([command, mode]),
    dialog: { async showMessageBox(window, options) {
      assert.equal(window, parent);
      events.push(["error", options.message]);
    } },
    fs: {
      mkdirSync() {},
      writeFileSync(file, value) {
        if (failures.write) throw new Error("ENOSPC");
        files.set(file, value);
      },
      renameSync(from, to) {
        if (failures.rename) throw new Error("EACCES");
        files.set(to, files.get(from));
        files.delete(from);
      },
      rmSync: file => files.delete(file),
    },
    async fetch(url, options) {
      assert.equal(url, "http://localhost/api/library/memory-setting");
      const { bytes } = JSON.parse(options.body);
      events.push(["budget", bytes]);
      return { ok: true };
    },
  });
  vm.runInContext(source.slice(source.indexOf("function applicationPreferencesPath("), source.indexOf("function directoryPreference(")) +
    source.slice(source.indexOf("function registerIpc()"), source.indexOf("function updateWindowDocumentState()")) +
    "\nregisterIpc();", context);
  return {
    failures, events, context, files,
    current: () => handlers.get("desktop:get-preferences")({}),
    save: value => handlers.get("desktop:set-preferences")({}, value),
  };
}

test("a blocked settings write preserves the saved appearance and native preferences", async () => {
  const { failures, current, files, save, events } = preferencesShell();
  failures.write = true;
  await assert.rejects(save(next), /ENOSPC/);
  assert.deepEqual(await current(), previous);
  assert.deepEqual(JSON.parse(files.get("application-preferences.json")), previous);
  assert.deepEqual(events, [["budget", null], ["error", "Settings could not be saved."]]);

  failures.write = false;
  assert.deepEqual(await save(next), next);
  assert.deepEqual(JSON.parse(files.get("application-preferences.json")), next);
  assert.deepEqual(events.slice(2), [["budget", next.appMemoryBytes], ["menu", "cpu"], ["library", "studio-gray"]]);
});

test("a failed atomic Settings rename restores the earlier live memory setting", async () => {
  const { failures, current, save, files, events } = preferencesShell();
  failures.rename = true;
  await assert.rejects(save(next), /EACCES/);
  assert.deepEqual(await current(), previous);
  assert.equal(files.size, 1);
  assert.deepEqual(events, [["budget", next.appMemoryBytes], ["budget", null], ["error", "Settings could not be saved."]]);
});

test("a failed native rendering-mode save restores the menu and does not reach Grade", async () => {
  const { failures, context, events } = preferencesShell();
  failures.write = true;
  assert.equal(await context.setRenderingMode("gpu"), false);
  assert.deepEqual(events, [["menu", "auto"], ["error", "Settings could not be saved."]]);
  assert.equal(context.renderingMode, "auto");
});

test("Settings and native rendering-mode changes persist in arrival order", async () => {
  const { context, current, files, save } = preferencesShell();
  await Promise.all([save(next), context.setRenderingMode("gpu")]);
  const expected = { ...next, renderingMode: "gpu" };
  assert.deepEqual(JSON.parse(JSON.stringify(await current())), expected);
  assert.deepEqual(JSON.parse(files.get("application-preferences.json")), expected);
});
