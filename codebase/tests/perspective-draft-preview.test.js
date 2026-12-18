const assert = require("node:assert/strict");
const vm = require("node:vm");
const { test } = require("node:test");

const { declaration: definition } = require("./frontend-source.js");

function contextFor(fetch) {
  const perspectiveStatus = { textContent: "Draft ready." };
  const context = vm.createContext({
    AbortController,
    console: { error: () => {} },
    els: { perspectiveStatus },
    fetch,
    status: { post: () => {}, clear: () => {} },
    renderViewerStatus: () => {},
    localAdjustments: () => [],
    localsBypassed: () => false,
    mediaQueryMatch: () => false,
    perspectiveDraftLongEdge: () => 1024,
    state: {
      adjustments: { shared: { geometry: {} } },
      currentView: "hdr",
      editRevision: 7,
      perspectiveMode: true,
      perspectivePreviewController: null,
      session: { session_id: "session-1" },
    },
  });
  vm.runInContext(definition("setPerspectiveStatus") + definition("renderPerspectiveDraftPreview"), context);
  return { context, perspectiveStatus };
}

test("perspective draft cancellation leaves the current status alone", async () => {
  const aborted = Object.assign(new Error("aborted"), { name: "AbortError" });
  const { context, perspectiveStatus } = contextFor(async () => { throw aborted; });

  await vm.runInContext("renderPerspectiveDraftPreview()", context);

  assert.equal(perspectiveStatus.textContent, "Draft ready.");
});

test("perspective draft transport failure is visible in its status", async () => {
  const { context, perspectiveStatus } = contextFor(async () => {
    throw new Error("Backend disconnected.");
  });

  await vm.runInContext("renderPerspectiveDraftPreview()", context);

  assert.equal(perspectiveStatus.textContent, "Backend disconnected.");
});

test("a new Perspective draft uses the last edit acknowledged while opening", async () => {
  const { context } = contextFor(() => assert.fail("Unexpected CPU preview"));
  const { state } = context, revisions = [];
  state.gpuPreview = { available: true };
  state.perspectiveDraftGeometry = {};
  context.renderPerspectiveGpuDraft = async () => { revisions.push(state.editRevision); return true; };
  let first, second;
  state.editCommandQueue = new Promise(resolve => { first = resolve; });
  const request = context.renderPerspectiveDraftPreview();
  assert.deepEqual(revisions, []);
  state.editCommandQueue = new Promise(resolve => { second = resolve; });
  state.editRevision++;
  first(true);
  await Promise.resolve();
  assert.deepEqual(revisions, []);
  state.editRevision++;
  second(true);
  await request;
  assert.deepEqual(revisions, [9]);
});

for (const change of ["close", "reopen", "session", "lane"]) {
  test("a waiting Perspective draft is discarded on " + change, async () => {
    const { context } = contextFor(() => assert.fail("Unexpected CPU preview"));
    const { state } = context;
    state.gpuPreview = { available: true };
    state.perspectiveDraftGeometry = {};
    context.renderPerspectiveGpuDraft = async () => assert.fail("Obsolete draft started");
    let release;
    state.editCommandQueue = new Promise(resolve => { release = resolve; });
    const request = context.renderPerspectiveDraftPreview();
    if (change === "close") state.perspectiveMode = false;
    if (change === "reopen") state.perspectiveDraftGeometry = {};
    if (change === "session") state.session = { session_id: "other" };
    if (change === "lane") state.currentView = "sdr";
    release(true);
    await request;
  });
}

test("a warm Perspective drag can draw while a command is pending", async () => {
  const { context } = contextFor(() => assert.fail("Unexpected CPU preview"));
  const { state } = context;
  state.gpuPreview = { available: true };
  state.perspectiveGpuDraft = {};
  let drawn = false, release;
  context.renderPerspectiveGpuDraft = async () => { drawn = true; return true; };
  state.editCommandQueue = new Promise(resolve => { release = resolve; });
  const request = context.renderPerspectiveDraftPreview();
  assert.ok(drawn);
  release(true);
  await request;
});
