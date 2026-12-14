const vm = require("node:vm");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { declarations } = require("./frontend-source.js");

function fixture() {
  const identity = { sessionId: "photo", lane: "sdr", generation: 3, geometrySignature: "crop" };
  const state = {
    session: { session_id: "photo", source: { width: 7362, height: 4200 } },
    currentView: "sdr", activeWorkflow: "grade", editRevision: 2, previewGeneration: { sdr: 3 },
    gpuPreview: { activeRenderCount: 0, renderNavigationProxy: async () => null },
    acceptedPresentation: { ...identity, exact: true, processedLongEdge: 1600 },
  };
  const image = { style: {} };
  const timers = new Map();
  const fetches = [];
  let serial = 0, now = 0;
  const outcomes = [];
  const c = vm.createContext({
    state, AbortController, console, els: { navigationThumbImage: image },
    Image: class { async decode() {} },
    performance: { now: () => now },
    HDRDiagnostics: { event: (area, event, fields) => outcomes.push({ area, event, ...fields }) },
    URL: { createObjectURL: () => "blob:thumbnail", revokeObjectURL() {} },
    geometrySignature: () => "crop", navigationWindowWanted: () => true, updateNavigationViewport() {},
    scopePresentationIdentity: () => ({ ...identity, generation: state.previewGeneration.sdr }),
    scopePresentationMatches: (presentation, lane) => lane === state.currentView
      && Object.entries(c.scopePresentationIdentity()).every(([key, value]) => presentation?.[key] === value),
    syncGlobalEditState: async () => true, localsBypassed: () => false, gpuPreviewEligible: () => true,
    sampleCurvePoints() {}, localAdjustments: () => [], projectReferenceWhiteNits: () => 203,
    cpuPreviewReason: () => "tiled", safeJson: response => response.json(),
    fetch: async (url, options) => {
      fetches.push({ url, body: JSON.parse(options.body) });
      return { ok: true, blob: async () => ({}) };
    },
    window: {
      clearTimeout: id => timers.delete(id),
      setTimeout: (fn, delay) => { timers.set(++serial, {fn, at: now + delay}); return serial; },
      HDRWholeImagePreviewPipe: {
        request: (_purpose, _width, options) => ({ ...options, longEdge: 512 }),
      },
    },
  });
  vm.runInContext(declarations("navigationThumbnail", "NAVIGATION_RETRY_LIMIT", "NAVIGATION_MOTION_DELAY_MS",
    "navigationThumbnailBlocker", "scheduleNavigationThumbnail", "wakeNavigationThumbnail",
    "recordNavigationBlock", "finishNavigationThumbnail", "refreshNavigationThumbnail",
    "wholeScopePresentation", "auxiliaryGpuCancelled", "auxiliaryGpuRefusalCancelled"), c);
  async function tick(ms = 0, { wait = true } = {}) {
    const end = now + ms;
    while (true) {
      const next = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      const [id, { fn, at }] = next;
      timers.delete(id);
      now = at;
      const work = fn();
      if (wait) await work;
    }
    now = end;
  }
  const schedule = async options => { c.scheduleNavigationThumbnail(options); await tick(); };
  return { c, state, image, timers, fetches, outcomes, schedule, tick };
}

test("Navigate uses the retained lower picture once active zoom work settles", async () => {
  const { c, state, image, timers, fetches, schedule } = fixture();
  for (const [key, value] of [["gpuDraftInFlight", {}], ["zoomRefinementTimer", 1],
    ["zoomRefinementInFlight", {}], ["importInProgress", true], ["previewScheduler", { interacting: true }]]) {
    state[key] = value;
    assert.ok(c.navigationThumbnailBlocker());
    delete state[key];
  }
  state.zoomScopeTimer = 123;
  assert.equal(c.navigationThumbnailBlocker(), null);
  await schedule();
  assert.equal(fetches.length, 1);
  assert.match(fetches[0].url, /purpose=navigation/);
  assert.equal(fetches[0].body.long_edge, 512);
  assert.equal(image.src, "blob:thumbnail");
  assert.equal(timers.size, 0);
  state.previewGeneration.sdr++;
  await schedule();
  assert.equal(fetches.length, 1);
  assert.equal(timers.size, 0);
});

test("a thrown GPU Navigate failure falls back once", async () => {
  const { c, state, image, fetches, schedule } = fixture();
  state.gpuPreview.renderNavigationProxy = async () => { throw Error("GPU allocation failed"); };
  await schedule();
  assert.equal(fetches.length, 1);
  assert.equal(image.src, "blob:thumbnail");
});

for (const kind of ["superseded", "aborted"]) {
  test(`a ${kind} Navigate render does not run the CPU fallback`, async () => {
    const { c, state, fetches, schedule } = fixture();
    state.gpuPreview.renderNavigationProxy = async () => {
      if (kind === "superseded") {
        state.gpuPreview.lastRenderRefusal = { reason: "superseded-after-masks" };
        return null;
      }
      throw Object.assign(Error("cancelled"), { name: "AbortError" });
    };
    await schedule();
    assert.equal(fetches.length, 0);
  });
}

test("a superseded photo cannot start the Navigate CPU fallback", async () => {
  const { c, state, fetches, schedule } = fixture();
  state.gpuPreview.renderNavigationProxy = async () => {
    state.previewGeneration.sdr++;
    return null;
  };
  await schedule();
  assert.equal(fetches.length, 0);
});


test("a finished scope wakes the pending thumbnail without another presentation", async () => {
  const { c, state, schedule, tick, fetches, outcomes, timers } = fixture();
  vm.runInContext(declarations("runQueuedGpuScopeRequest"), c);
  const scope = Promise.withResolvers();
  c.runGpuScopeRequest = () => scope.promise;
  const accepted = state.acceptedPresentation;
  const inFlight = c.runQueuedGpuScopeRequest({ resolve() {} });
  await schedule();
  assert.equal(timers.size, 0);
  await tick(80);
  assert.equal(fetches.length, 0);
  scope.resolve(true);
  await inFlight;
  await tick();
  assert.equal(state.acceptedPresentation, accepted);
  assert.equal(fetches.length, 1);
  assert.deepEqual(outcomes, [{
    area: "grade", event: "navigation_thumbnail_outcome", lane: "sdr", route: "cpu", outcome: "shown",
    reason: null, blocker: "scope", elapsed_ms: 80, blocked_ms: 80,
  }]);
});

test("a successful edit sync wakes a parked thumbnail without changing the preview", async () => {
  const { c, state, schedule, tick, fetches, outcomes, timers } = fixture();
  vm.runInContext(declarations("syncGlobalEditState"), c);
  let saves = 0;
  c.geometryDraftActive = () => false;
  c.queueEditCommand = async () => ++saves > 1;
  state.globalEditDirty = true;
  state.adjustments = { hdr: {}, sdr: {}, shared: {} };
  const accepted = state.acceptedPresentation;
  await schedule();
  assert.equal(timers.size, 0);
  assert.equal(fetches.length, 0);
  await tick(65);
  assert.equal(await c.syncGlobalEditState(), true);
  await tick();
  assert.equal(state.acceptedPresentation, accepted);
  assert.equal(saves, 2);
  assert.equal(fetches.length, 1);
  assert.equal(outcomes[0].blocker, "edit_sync");
  assert.equal(outcomes[0].blocked_ms, 65);
});

test("two transient GPU cancellations recover within the bound with one CPU fallback", async () => {
  const { c, state, image, schedule, tick, fetches, outcomes, timers } = fixture();
  let gpuAttempts = 0;
  state.gpuPreview.renderNavigationProxy = async () => {
    gpuAttempts++;
    throw Object.assign(Error("preempted"), { name: "AbortError" });
  };
  await schedule();
  assert.equal(gpuAttempts, 1);
  assert.equal(fetches.length, 0);
  await tick(30);
  assert.equal(gpuAttempts, 2);
  assert.equal(fetches.length, 0);
  await tick(60);
  assert.equal(gpuAttempts, 2);
  assert.equal(fetches.length, 1);
  assert.equal(image.src, "blob:thumbnail");
  await schedule();
  assert.equal(timers.size, 0);
  assert.equal(outcomes.length, 1);
  assert.equal(outcomes[0].elapsed_ms, 90);
  assert.equal(outcomes[0].route, "cpu");
});

test("a persistent CPU conflict stops after three coalesced retries", async () => {
  const { c, schedule, tick, outcomes, timers } = fixture();
  let requests = 0;
  c.fetch = async () => {
    requests++;
    return { status: 409, json: async () => ({ detail: "Busy" }) };
  };
  await schedule();
  await tick(180);
  assert.equal(requests, 4);
  await schedule();
  assert.equal(timers.size, 0);
  assert.equal(requests, 4);
  assert.equal(outcomes.length, 1);
  assert.equal(outcomes[0].outcome, "failed");
});

test("an in-flight thumbnail resumes after zoom settles without a new picture", async () => {
  const { state, image, schedule, tick, fetches, c } = fixture();
  const gpu = Promise.withResolvers();
  state.gpuPreview.renderNavigationProxy = () => gpu.promise;
  c.scheduleNavigationThumbnail();
  await tick(0, { wait: false });
  await Promise.resolve();
  state.zoomRefinementInFlight = {};
  gpu.resolve({});
  await new Promise(setImmediate);
  assert.equal(image.src, undefined, "A result from before the zoom cannot replace the thumbnail");
  state.zoomRefinementInFlight = null;
  state.gpuPreview.renderNavigationProxy = async () => null;
  c.wakeNavigationThumbnail();
  await tick();
  assert.equal(fetches.length, 1);
  assert.equal(image.src, "blob:thumbnail");
});

for (const superseded of [false, true]) {
  test(`finishing a ${superseded ? "superseded" : "current"} upload only releases its own Navigate request`, async () => {
    const { c, state, tick, timers, image, fetches } = fixture();
    const parked = Promise.withResolvers(), scopes = Promise.withResolvers();
    const draws = [];
    const session = { session_id: "next", source: state.session.source };
    Object.assign(state, { importGeneration: 1, byteUploadQueue: Promise.resolve() });
    Object.assign(state.gpuPreview, {
      resetSession() {},
      async renderNavigationProxy(id) { draws.push(id); return {}; },
    });
    Object.assign(c, {
      documentTransitionToken: () => "document", FormData: class { append() {} },
      beginPhotoOpenStatus: () => ({ phase() {}, drawing() {}, clear() {} }),
      projectIo: { uploadSource: async () => ({ response: { ok: true }, payload: { session } }) },
      renderExperimentalDngNote() {}, updateExportAvailability() {}, retireActiveSession() {},
      collapseGradeModules() {}, loadDenoiseDocument() {}, recordAcknowledgedLocals() {},
      applyNewSessionPreferences() {}, activateWorkflowTab() {}, invalidatePreview() {},
      renderSession() {}, renderLocalAdjustments() {}, seedExportFieldsFromSession() {},
      settledProxyLongEdge() {}, renderGpuDraft: async () => true, refreshOverlay() {},
      scopeLongEdge() {}, hidePreviewMessage() {}, prepareInactivePreview() {}, previewNeedsRefinement() {},
      scopePresentationIdentity: () => ({ sessionId: state.session.session_id, lane: state.currentView }),
      refreshScopes() {
        state.acceptedPresentation = { ...c.scopePresentationIdentity(), processedLongEdge: 1600 };
        c.scheduleNavigationThumbnail();
        parked.resolve();
        return scopes.promise;
      },
    });
    vm.runInContext(declarations("uploadFile"), c);
    const upload = c.uploadFile({ name: "next.tiff" }, { ownershipGeneration: 1 });
    await parked.promise;
    await tick(100);
    assert.equal(timers.size, 0);
    assert.deepEqual(draws, []);
    if (superseded) {
      state.importGeneration++;
      state.session = { ...session, session_id: "newer" };
      state.acceptedPresentation = { ...c.scopePresentationIdentity(), processedLongEdge: 1600 };
      c.scheduleNavigationThumbnail();
    }
    scopes.resolve();
    assert.equal(await upload, !superseded);
    await tick();
    assert.equal(state.importInProgress, superseded);
    assert.deepEqual(draws, superseded ? [] : ["next"]);
    assert.equal(image.src, superseded ? undefined : "blob:thumbnail");
    assert.equal(fetches.length, 0);
  });
}
