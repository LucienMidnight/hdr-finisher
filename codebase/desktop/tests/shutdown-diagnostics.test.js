const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync(require.resolve("../main.js"), "utf8");
for (const response of [Error("no response"), { ok: false, status: 503 }, { ok: true, status: 200 }]) {
  test("shutdown completes with delivery status " + (response.status ?? "unavailable"), async () => {
    const warnings = [];
    const steps = [];
    const context = vm.createContext({
      backend: { url: "http://127.0.0.1", authoringSecret: "test" }, AbortSignal, performance,
      shuttingDown: false, forceClose: false, quitRequested: false, shutdownComplete: false,
      failedTest: false, windows: new Map(), backendLogWriter: null,
      deliveryWindow: { isDestroyed: () => false, destroy: () => steps.push("delivery window") },
      crypto: { randomUUID: () => "test" },
      desktopEvent(area, event, fields) {
        if (area === "app" && event === "delivery_shutdown_failed") warnings.push({ ...fields });
      },
      recentProjects: { flush: async () => {} }, gradingPresetIo: Promise.resolve(), preferencesIo: Promise.resolve(),
      async fetch(url, options) {
        assert.equal(url, "http://127.0.0.1/api/batch-export/shutdown");
        assert.equal(options.method, "POST");
        steps.push("notify");
        if (response instanceof Error) throw response;
        return response;
      },
      async stopBackend() { steps.push("backend"); }, app: { quit() { steps.push("quit"); } },
    });
    vm.runInContext(source.slice(source.indexOf("async function beginShutdown("),
      source.indexOf("const gotLock = ")), context);
    await context.beginShutdown();
    assert.deepEqual(steps, ["notify", "delivery window", "backend", "quit"]);
    assert.equal(warnings.length, response.ok ? 0 : 1);
    if (response instanceof Error) assert.deepEqual(warnings[0], {
      action: "test", level: "warn", reason: "request_failed", error_message: response.message,
    });
    else if (!response.ok) assert.deepEqual(warnings[0], {
      action: "test", level: "warn", reason: "http_error", http_status: 503,
    });
  });
}
