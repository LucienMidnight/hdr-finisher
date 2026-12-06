const assert = require("node:assert/strict");
const vm = require("node:vm");
const { test } = require("node:test");

const { declaration: definition, declarations } = require("./frontend-source.js");

test("a Retouch acknowledgement cannot overwrite a slider edit made during source refresh", async () => {
  const sourceRefresh = Promise.withResolvers(), refreshStarted = Promise.withResolvers();
  const initial = { hdr: { exposure: 0 }, sdr: {} };
  const state = { session: { session_id: "photo" }, currentView: "hdr", editRevision: 1,
    adjustments: structuredClone(initial), editDocument: { global_adjustments: initial, repairs: [] },
    globalEditGeneration: 0, globalEditDirty: false };
  const requests = [];
  const context = vm.createContext({
    state, window: {}, console,
    geometryDraftActive: () => false, geometrySignature: () => "frame",
    stablePreviewJson: JSON.stringify,
    resetRepairSource: async () => {
      if (requests.length === 1) {
        refreshStarted.resolve();
        await sourceRefresh.promise;
      }
    },
    recordAcknowledgedLocals() {}, renderLocalAdjustments() {}, syncProjectBadge() {},
    updateExportAvailability() {}, invalidatePreview() {}, debouncePreview() {},
    status: { get() {} }, safeJson: response => response.json(),
    fetch: async (_url, { body }) => {
      const command = JSON.parse(body).commands[0];
      requests.push(command);
      return { ok: true, json: async () => ({ revision: command.expected_revision + 1, dirty: true,
        document: { global_adjustments: structuredClone(command.payload.adjustments || initial), repairs: [{ id: "repair" }] } }) };
    },
  });
  vm.runInContext(declarations("queueEditCommand", "syncGlobalEditState", "markGlobalEditDirty"), context);
  const repair = context.queueEditCommand("set_repairs", { repairs: [{ id: "repair" }] });
  await refreshStarted.promise;
  state.adjustments.hdr.exposure = 0.7;
  context.markGlobalEditDirty();
  sourceRefresh.resolve();
  assert.equal(await repair, true);
  assert.deepEqual(state.editDocument.repairs, [{ id: "repair" }]);
  assert.equal(state.adjustments.hdr.exposure, 0.7);
  assert.equal(await context.syncGlobalEditState(), true);
  assert.equal(requests[1].payload.adjustments.hdr.exposure, 0.7);
});

test("framing keeps its acknowledgement without overwriting a newer Global draft", async () => {
  const started = Promise.withResolvers(), response = Promise.withResolvers();
  const adjustments = {hdr: {exposure: 0}, sdr: {}};
  const framing = {enabled: true};
  const state = {session: {session_id: "photo"}, currentView: "hdr", editRevision: 1,
    adjustments: structuredClone(adjustments), editDocument: {global_adjustments: adjustments},
    globalEditGeneration: 0};
  const sent = [];
  const context = vm.createContext({state, window: {}, console, safeJson: res => res.json(),
    geometryDraftActive: () => false, geometrySignature: () => "frame", resetRepairSource() {},
    recordAcknowledgedLocals() {}, renderLocalAdjustments() {}, syncProjectBadge() {},
    updateExportAvailability() {}, invalidatePreview() {}, debouncePreview() {}, status: {get() {}},
    fetch: async (_url, {body}) => {
      const [command] = JSON.parse(body).commands;
      sent.push(command);
      if (command.command_type === "set_photo_framing") {
        started.resolve();
        await response.promise;
      }
      return {ok: true, json: async () => ({revision: command.expected_revision + 1, dirty: true,
        document: {global_adjustments: structuredClone(command.payload.adjustments || adjustments), framing}})};
    },
  });
  vm.runInContext(declarations("queueEditCommand", "syncGlobalEditState", "markGlobalEditDirty", "stablePreviewJson"), context);
  const framed = context.queueEditCommand("set_photo_framing", {framing});
  await started.promise;
  state.adjustments.hdr.exposure = 0.7;
  context.markGlobalEditDirty();
  response.resolve();
  assert.equal(await framed, true);
  assert.deepEqual(state.editDocument.framing, framing);
  assert.equal(state.adjustments.hdr.exposure, 0.7);
  assert.equal(await context.syncGlobalEditState(), true);
  assert.equal(sent[1].payload.adjustments.hdr.exposure, 0.7);
});

for (const operation of ["refreshScopes()", 'queueEditCommand("undo")']) {
  for (const scenario of ["perspective draft", "rejected sync", "deferred sync"]) {
    test(`${operation} stops retrying with ${scenario}`, async () => {
      let syncCalls = 0;
      const context = vm.createContext({ document: {hidden:false}, localsBypassed: () => false,
        discardUnusedLocal: () => false, gpuScopeEligible: () => false,
        state: { session: {}, currentView: "hdr", globalEditDirty: true,
          perspectiveMode: scenario === "perspective draft" },
        // Bound a regression before it can starve the test process or OOM.
        syncGlobalEditState: async () => {
          if (++syncCalls > 10) throw new Error("Unbounded edit-sync retry");
          return scenario !== "rejected sync";
        },
      });
      vm.runInContext(`${definition("geometryDraftActive")}\n${definition("refreshScopes")}\n${definition("queueEditCommand")}`, context);
      assert.equal(await vm.runInContext(operation, context), false);
      assert.ok(syncCalls <= 1, `Retried sync ${syncCalls} times`);
    });
  }
}

test("scope refresh proceeds after one successful sync", async () => {
  let syncCalls = 0;
  const context = vm.createContext({ document: {hidden:false}, localsBypassed: () => false,
    state: { session: { session_id: "test" }, currentView: "hdr", globalEditDirty: true,
      previewGeneration: { hdr: 1 }, scopeGeneration: 0, scopeMode: "histogram" },
    syncGlobalEditState: async () => { syncCalls++; context.state.globalEditDirty = false; return true; },
    activeScopeRegion: () => null,
    geometrySignature: () => "frame",
    microGrainPreviewRequest: () => ({}),
    window: { HDRWholeImagePreviewPipe: { edgeFor: (_purpose, edge) => Math.min(1600, edge) } },
    gpuScopeEligible: () => true,
    enqueueGpuScopeRequest: async () => true,
  });
  vm.runInContext(declarations("geometryDraftActive", "gradeSourceIdentity", "microGrainPreviewKey",
    "scopePresentationIdentity", "scopePresentationMatches", "refreshScopes", "cancelGpuScopeRequests"), context);
  assert.equal(await vm.runInContext("refreshScopes()", context), true);
  assert.equal(syncCalls, 1);
});


for(const activeWorkflow of ["import","export"]){
  test(`hidden Grade in ${activeWorkflow} schedules no scopes or edit sync`,async()=>{
    const context=vm.createContext({document:{hidden:false},state:{activeWorkflow,session:{},globalEditDirty:true},
      syncGlobalEditState:()=>{throw Error("hidden work started");}});
    vm.runInContext(definition("refreshScopes"),context);
    assert.equal(await vm.runInContext("refreshScopes()",context),false);
  });
}

test("leaving Grade cancels queued and running instruments without clearing the photo",()=>{
  const calls=[];const session={session_id:"retained"};
  const context=vm.createContext({window:{clearTimeout(){}},cancelGeometryUnderlayer:()=>calls.push("underlayer"),state:{session,scopeGeneration:4,
    previewScheduler:{cancel:()=>calls.push("scheduler")},
    scopeRequestInFlight:{controller:{abort:()=>calls.push("scope")}},
    pendingScopeRequest:{resolve:value=>calls.push(value)},
    pendingGpuScopeRequest:{resolve:value=>calls.push(value)},
    overlayAbortController:{abort:()=>calls.push("overlay")},scopeAwaitingPresentation:{} }});
  vm.runInContext(declarations("clearZoomScopeRefresh", "cancelCpuScopeRequests", "cancelGpuScopeRequests",
    "exactHighlightAnchorInflight", "pendingHighlightAnchors", "cancelHighlightAnchorMeasurements", "suspendGradeInstruments")
    + ";suspendGradeInstruments()", context);
  assert.deepEqual(calls,["underlayer","scheduler","scope",false,false,"overlay"]);
  assert.equal(context.state.scopeGeneration,5);
  assert.equal(context.state.session,session);
  assert.equal(context.state.pendingScopeRequest,null);
  assert.equal(context.state.pendingGpuScopeRequest,null);
});

function pendingGeometryFixture(syncGlobalEditState) {
  const calls = [];
  const state = { session: { session_id: "photo" }, currentView: "hdr", previewGeneration: { hdr: 9 },
    geometryPresentationPending: true, geometryTransformHandoffSignature: null };
  const context = vm.createContext({ state, window: {}, syncGlobalEditState,
    geometrySignature: () => "reset geometry", geometryDraftActive: () => false,
    clearRotateDraftTransformProperties: () => calls.push("rotate"),
    clearInteractiveStraightenPreview: () => calls.push("straighten"),
    applyZoomGeometry: () => calls.push(state.geometryPresentationPending ? "blocked" : "zoom"),
    renderCurrentPreviewSize() {}, renderReadouts() {}, renderViewerStatus() {},
  });
  vm.runInContext(declarations("settlePreviewInner", "settlePreviewFrame", "finishFailedGeometryHandoff",
    "previewStatusText", "markPreviewUnavailable"), context);
  return { state, context, calls };
}

test("a refused Reset with no transform signature unblocks geometry and clears Straighten", () => {
  const { state, context, calls } = pendingGeometryFixture();
  context.markPreviewUnavailable("Source capacity refused the reset");
  assert.equal(state.geometryPresentationPending, false);
  assert.match(state.previewUnavailableReason, /capacity/);
  assert.deepEqual(calls, ["rotate", "straighten", "zoom"]);
});

test("a rejected edit save ends its own pending geometry, but not a newer edit's", async () => {
  let respond;
  const sync = () => new Promise(resolve => { respond = resolve; });
  const { state, context, calls } = pendingGeometryFixture(sync);
  const replaced = context.settlePreviewInner("hdr", { applicationGeneration: 9 });
  state.previewGeneration.hdr++;
  respond(false);
  assert.equal(await replaced, false);
  assert.equal(state.geometryPresentationPending, true);
  assert.deepEqual(calls, []);
  const current = context.settlePreviewInner("hdr", { applicationGeneration: 10 });
  respond(false);
  assert.equal(await current, false);
  assert.equal(state.geometryPresentationPending, false);
  assert.deepEqual(calls, ["rotate", "straighten", "zoom"]);
});

test("a refreshed 409 edit document schedules the acknowledged geometry without saving it again", async () => {
  const calls = [];
  const state = { session: { session_id: "photo" }, currentView: "sdr", adjustments: { rotation: 90 } };
  const document = { global_adjustments: { rotation: 0 } };
  const context = vm.createContext({ state, geometryDraftActive: () => false,
    geometrySignature: () => String(state.adjustments.rotation),
    fetch: async () => ({ ok: true }), safeJson: async () => ({ revision: 3, document }),
    resetRepairSource: async () => {}, recordAcknowledgedLocals() {}, loadDenoiseDocument() {}, renderLocalAdjustments() {},
    invalidatePreview: (lane, { local }) => calls.push([lane, local]), debouncePreview: lane => calls.push(lane),
  });
  vm.runInContext(definition("refreshEditState"), context);
  await context.refreshEditState();
  assert.equal(state.geometryPresentationPending, true);
  assert.deepEqual(calls, [["hdr", true], ["sdr", true], "sdr"]);
});

test("Before and uncached lane peeks cancel the underlayer before starting work", async () => {
  const calls = [];
  const context = vm.createContext({
    state: { session: {}, compareLayout: "single", currentView: "hdr", compareHeld: true },
    cancelGeometryUnderlayer: () => calls.push("cancel"),
    renderBeforePreview: async () => { calls.push("before"); return false; },
    cacheReady: () => false,
    prepareInactivePreview: () => calls.push("other lane"),
  });
  vm.runInContext(declarations("beginBeforePeek", "peekOtherLane"), context);
  await context.beginBeforePeek();
  assert.deepEqual(calls, ["cancel", "before"]);
  await context.peekOtherLane();
  assert.deepEqual(calls, ["cancel", "before", "cancel", "other lane"]);
});

for (const unlink of [false, true]) {
  test(`the shared Local eye stays off through Denoise acknowledgements (SDR unlink: ${unlink})`, async () => {
    const { declarations } = require("./frontend-source.js");
    const adjustment = enabled => ({ shared: { local_adjustments_enabled: enabled }, sdr: { linked_to_hdr: true } });
    const state = { currentView: "hdr", session: { session_id: "photo" },
      adjustments: adjustment(true), editRevision: 1, globalEditGeneration: 0 };
    let saved = adjustment(true);
    let finishFirst;
    let requestStarted;
    const started = new Promise(resolve => { requestStarted = resolve; });
    const sent = [];
    const redraw = [];
    const noop = () => {};
    const context = vm.createContext({ state, console, window: {}, status: { get: () => null, post: noop },
      resolveAdjustmentPath: path => path, renderVignetteCenter: noop, renderLocalMaskOverlay: noop,
      renderControlState: noop, syncProjectBadge: noop, updateExportAvailability: noop,
      geometryDraftActive: () => false, geometrySignature: () => "{}", invalidatePreview: noop, resetRepairSource: noop,
      recordAcknowledgedLocals: noop, debouncePreview: () => redraw.push(state.adjustments.shared.local_adjustments_enabled),
      renderLocalAdjustments: () => redraw.push(state.adjustments.shared.local_adjustments_enabled),
      safeJson: response => response.body,
      fetch: async (_url, request) => {
        const [command] = JSON.parse(request.body).commands;
        sent.push(command.command_type);
        if (sent.length === 1) {
          await new Promise(resolve => { finishFirst = resolve; requestStarted(); });
          if (unlink) saved.sdr.linked_to_hdr = false;
        }
        if (command.command_type === "set_global_adjustments") saved = command.payload.adjustments;
        return { ok: true, body: { revision: command.expected_revision + 1,
          document: { global_adjustments: structuredClone(saved) } } };
      },
    });
    vm.runInContext(declarations("toggleSectionBypass", "getValueByPath", "setValueByPath", "markGlobalEditDirty",
      "syncGlobalEditState", "queueEditCommand", "stablePreviewJson"), context);
    const earlier = context.queueEditCommand("set_denoise_settings", {});
    await started;
    context.toggleSectionBypass({ dataset: { sectionPath: "shared.local_adjustments_enabled" } });
    const later = context.queueEditCommand("set_denoise_settings", {});
    finishFirst();
    assert.equal(await earlier, true);
    assert.equal(await later, true);
    assert.deepEqual(sent, ["set_denoise_settings", "set_global_adjustments", "set_denoise_settings"]);
    assert.equal(saved.shared.local_adjustments_enabled, false);
    assert.equal(state.adjustments.shared.local_adjustments_enabled, false);
    assert.equal(saved.sdr.linked_to_hdr, !unlink);
    assert.equal(state.adjustments.sdr.linked_to_hdr, !unlink);
    assert.ok(redraw.length > 0 && redraw.every(enabled => enabled === false));
  });
}
