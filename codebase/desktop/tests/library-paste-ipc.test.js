const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

test("Library paste preparation is cancelled when its editor or requester disappears", async () => {
  const handlers = new Map();
  const timers = new Set();
  const requests = [];
  let crashed = false, sendFailed = false;
  const mainWindow = {
    isDestroyed: () => false, show() {}, focus() {},
    webContents: {
      isCrashed: () => crashed,
      send(_channel, message) {
        if (sendFailed) throw Error("Renderer is gone");
        requests.push(message);
      },
    },
  };
  const library = { role: "library", window: {} };
  const replacement = { role: "library", window: {} };
  const editor = { role: "main", window: mainWindow };
  const source = fs.readFileSync(require.resolve("../main.js"), "utf8");
  const context = vm.createContext({
    ipcMain: { handle: (name, callback) => handlers.set(name, callback), on() {} },
    validateSender: event => event.record,
    mainWindow, rendererReady: true, libraryPasteRequest: 0, pendingLibraryPastes: new Map(),
    setTimeout: callback => { timers.add(callback); return callback; },
    clearTimeout: callback => timers.delete(callback),
  });
  const start = source.indexOf("function cancelLibraryPastesFor(");
  vm.runInContext(source.slice(start < 0 ? source.indexOf("function registerIpc()") : start,
    source.indexOf("function updateWindowDocumentState()")) + "\nregisterIpc();", context);
  const prepare = record => handlers.get("desktop:prepare-library-paste")({ record }, ["photo"]);
  const complete = id => handlers.get("desktop:complete-library-paste")({ record: editor }, id, true);
  const first = prepare(library), second = prepare(replacement);
  assert.equal(timers.size, 2);
  context.cancelLibraryPastesFor?.(library.window);
  assert.equal(timers.size, 1);
  assert.equal(await first, false);
  assert.equal(await complete(requests[0].requestId), false);
  assert.equal(await complete(requests[1].requestId), true);
  assert.equal(await second, true);
  const third = prepare(replacement);
  context.cancelLibraryPastesFor(mainWindow);
  assert.equal(timers.size, 0);
  assert.equal(await third, false);

  crashed = true;
  assert.equal(await prepare(replacement), false);
  assert.equal(timers.size, 0);
  crashed = false;
  context.rendererReady = false;
  assert.equal(await prepare(replacement), false);
  assert.equal(timers.size, 0);
  context.rendererReady = true;
  sendFailed = true;
  assert.equal(await prepare(replacement), false);
  assert.equal(timers.size, 0);
  assert.equal(context.pendingLibraryPastes.size, 0);
});
