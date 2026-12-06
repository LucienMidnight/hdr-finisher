const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { isExportPath, pathKey, safeSuggestedName } = require("../desktop/lib/validation");

test("a file arriving after the Save dialog gets no overwrite approval", async () => {
  const filePath = path.resolve("export.jpg");
  const handlers = new Map();
  const files = new Map();
  const context = vm.createContext({
    ipcMain: { handle: (name, callback) => handlers.set(name, callback), on() {} },
    mainWindow: {},
    path, pathKey, safeSuggestedName, isExportPath, grantedExportPaths: new Set(),
    process: { platform: "darwin" },
    fs: { statSync: name => files.get(name) },
    dialog: { async showSaveDialog() { assert.equal(files.has(filePath), false); return { filePath }; } },
    async grantPath(name, intent) {
      assert.equal(intent, "export-file");
      files.set(name, { isFile: () => true, dev: 1n, ino: 2n, size: 3n, mtimeNs: 4n });
      return { path: name, grant: "export-grant" };
    },
  });
  const source = fs.readFileSync(require.resolve("../desktop/main.js"), "utf8");
  vm.runInContext(source.slice(source.indexOf("function validateSender("),
    source.indexOf("function updateWindowDocumentState()")) +
    '\nvalidateSender = () => ({ role: "main" });\nregisterIpc();', context);
  const selection = await handlers.get("desktop:choose-export-path")({}, { directory: path.dirname(filePath) });
  assert.equal(selection.path, filePath);
  assert.equal(selection.grant, "export-grant");
  assert.ok(files.has(filePath));
  assert.equal(Boolean(selection.overwriteTarget), false);
});
