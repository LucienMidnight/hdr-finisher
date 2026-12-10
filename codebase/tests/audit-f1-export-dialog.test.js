const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { declarations } = require("./frontend-source.js");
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

test("export asks again for a different occupant and binds each retry to its approval", async () => {
  const pathGrant = "export-grant", outputPath = "/tmp/delivery.jpg";
  const identity = inode => ({ device: "1", inode, size: "3", modifiedNs: "4" });
  const native = identity("2"), first = identity("3"), later = identity("4");
  const attempts = [], prompts = [], statuses = [];
  const context = vm.createContext({
    performance,
    state: { session: { session_id: "photo" } },
    els: { exportFormat: { value: "sdr_jpeg" }, exportFilename: { value: "delivery" },
      exportDirectory: { value: "/tmp" }, exportConfirmButton: {},
      exportResult: { classList: { add() {} } }, exportStatus: {} },
    desktop: { chooseExportPath: async () => ({ path: outputPath, grant: pathGrant, overwriteTarget: native }),
      setOperationProgress() {} },
    status: { post: status => statuses.push(status) },
    window: { setTimeout() {}, clearTimeout() {}, HDRDialogs: { confirm(message) {
      prompts.push(message);
      return true;
    } } },
    syncGlobalEditState: async () => true, safeJson: async response => response.payload,
    buildExportOutputPath: () => outputPath, exportExtensionForFormat: () => ".jpg",
    sanitizeFilename: name => name,
    currentExportSettings: (path, overwrite, grant, overwrite_target) =>
      ({ path, overwrite, grant, overwrite_target }),
    fetch: async (_url, options) => {
      attempts.push(JSON.parse(options.body));
      if (attempts.length === 4) return { ok: true, payload: {} };
      const overwrite_target = [first, later, null][attempts.length - 1];
      return { status: 409, payload: { detail: { code: "overwrite_required", output_path: outputPath,
        message: "Replace it?", overwrite_target } } };
    },
  });
  vm.runInContext(declarations("exportWithDiagnostics", "requestSessionExport"), context);
  await context.exportWithDiagnostics();
  assert.equal(prompts.length, 3);
  assert.deepEqual(attempts, [native, first, later, null].map(overwrite_target =>
    ({ path: outputPath, overwrite: Boolean(overwrite_target), grant: pathGrant, overwrite_target })));
  assert.equal(statuses.at(-1).severity, "success");
});
