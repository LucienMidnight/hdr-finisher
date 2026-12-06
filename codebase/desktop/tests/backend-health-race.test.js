const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { EventEmitter } = require("node:events");

test("a backend that exits while health is being read is not published as ready", async () => {
  const child = Object.assign(new EventEmitter(), { pid: 12345, exitCode: null, signalCode: null });
  const source = fs.readFileSync(require.resolve("../main.js"), "utf8");
  const context = vm.createContext({
    backend: null, backendProcess: null, shuttingDown: false, testMode: true,
    randomSecret: () => "test", backendCommand: () => ({ executable: "stub", args: [], cwd: "." }),
    ownedBackendCommand: command => command, waitForBackendProcessTreeExit: async () => true,
    getBackendLogWriter: () => ({ events: { backend() {} } }),
    os: { tmpdir: () => "." }, sweepProofScratch() {}, createProofScratch: () => "scratch",
    clearProofScratch() {}, markProofBackend() {}, spawn: () => child,
    libraryStage() {}, readline: { createInterface: () => new EventEmitter() },
    require: () => ({ ...require("../lib/backend-readiness.cjs"),
      waitForBackend: async () => ({ protocol_version: 1, backend_version: "1.1.0", port: 1025 }) }),
    process: { platform: "darwin", env: {}, pid: 1 }, applicationPreferences: {},
    app: { getPath: () => ".", getVersion: () => "1.1.0" },
    AbortSignal,
    fetch: async () => ({
      ok: true,
      async json() {
        child.exitCode = 1;
        child.emit("exit", 1, null);
        return { status: "ok" };
      },
    }),
  });
  vm.runInContext(source.slice(source.indexOf("async function startBackend("),
    source.indexOf("async function stopBackend(")), context);
  await assert.rejects(context.startBackend());
  assert.equal(context.backend, null);
});
