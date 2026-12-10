const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { sanitizeOpenStageTimings } = require("../desktop/lib/application-preferences");

const source = fs.readFileSync(require.resolve("../desktop/main.js"), "utf8");
const savedTimings = { raw: { decode: [4500] } };
const previous = { theme: "default-dark", renderingMode: "auto", appMemoryBytes: null, openStageTimings: savedTimings };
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
    validateSender: () => ({ role: "main" }), sanitizeApplicationPreferences: value => value, sanitizeOpenStageTimings,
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
    save: async value => structuredClone(await handlers.get("desktop:set-preferences")({}, value)),
    learn: value => handlers.get("desktop:set-open-stage-timings")({}, value),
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
  const expected = { ...next, openStageTimings: savedTimings };
  assert.deepEqual(await save(next), expected);
  assert.deepEqual(JSON.parse(files.get("application-preferences.json")), expected);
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
  const { context, current, events, files, save, learn } = preferencesShell();
  const openStageTimings = { raw: { decode: [4500, 4900] } };
  await learn(openStageTimings);
  assert.deepEqual(events, [], "Learning timings should not reapply any user settings.");
  await Promise.all([save({ ...next, openStageTimings: savedTimings }), context.setRenderingMode("gpu")]);
  const expected = { ...next, renderingMode: "gpu", openStageTimings };
  assert.deepEqual(JSON.parse(JSON.stringify(await current())), expected);
  assert.deepEqual(JSON.parse(files.get("application-preferences.json")), expected);
});

test("Grade restores the saved appearance and Settings after desktop save failures", async () => {
  const transaction = preferencesShell();
  const nodes = new Map(), published = [], rendererRequests = [];
  const element = () => ({
    value: "", children: [], dataset: {}, events: {},
    classList: { toggle() {} },
    style: { setProperty(name, value) { this[name] = value; } },
    addEventListener(name, listener) { this.events[name] = listener; },
    fire(name) { return this.events[name]({ target: this }); },
    setAttribute(name, value) { this[name] = value; },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    querySelectorAll: () => [],
    reportValidity: () => true,
  });
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, element());
    return nodes.get(id);
  };
  const root = element();
  const context = vm.createContext({
    console: { warn() {} }, Option: function () {}, Event: function () {},
    document: { documentElement: root, getElementById: node, createElement: element,
      querySelectorAll: () => [], querySelector: () => null, addEventListener() {} },
    window: { HDRAppearance: { apply: value => value, normalize: (value = { preset: "purple", color: "" }) => value },
      addEventListener() {}, dispatchEvent() {}, setTimeout() {} },
    async fetch(url, options) {
      rendererRequests.push([url, options?.method || "GET"]);
      const budget = transaction.events.findLast(([event]) => event === "budget")?.[1] ?? 4e9;
      return { ok: true, json: async () => ({ minimumBytes: 4e9, maximumBytes: 7e9, defaultBytes: 4e9, ceilingBytes: budget }) };
    },
  });
  const appSource = fs.readFileSync(require.resolve("../frontend/application-shell.js"), "utf8");
  vm.runInContext(appSource, context);
  const app = context.window.HDRApplicationShell;
  await app.init({ desktop: { getPreferences: transaction.current, setPreferences: transaction.save },
    onPreferencesChanged: value => published.push(value) });
  assert.equal(root.dataset.theme, "modern-dark");
  transaction.failures.write = true;
  node("theme-option-list").children.find(option => option.dataset.themeOption === "studio-gray").fire("click");
  node("settings-faster-dragging").checked = true;
  node("settings-faster-dragging").fire("change");
  assert.equal(root.dataset.theme, "studio-gray");
  await new Promise(setImmediate);
  assert.equal(root.dataset.theme, "modern-dark");
  assert.equal(node("settings-faster-dragging").checked, false);
  assert.equal(published.at(-1).theme, "modern-dark");
  assert.equal(transaction.events.filter(([name]) => name === "error").length, 1);

  transaction.failures.write = false;
  transaction.failures.rename = true;
  const memory = node("settings-app-memory");
  memory.value = "5";
  memory.fire("change");
  await new Promise(setImmediate);
  assert.equal(memory.value, "4");
  assert.equal(app.preferences().appMemoryBytes, null);
  assert.deepEqual(transaction.events.filter(([name]) => name === "budget"), [["budget", 5e9], ["budget", null]]);
  assert.ok(!rendererRequests.some(([url, method]) => url.endsWith("memory-setting") && method === "POST"));

  transaction.failures.rename = false;
  memory.value = "6";
  memory.fire("change");
  await new Promise(setImmediate);
  assert.equal(memory.value, "6");
  assert.equal((await transaction.current()).appMemoryBytes, 6e9);
  assert.equal((await transaction.current()).theme, "modern-dark");
});
