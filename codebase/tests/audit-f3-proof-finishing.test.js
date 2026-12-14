const assert = require("node:assert/strict");
const vm = require("node:vm");
const {test} = require("node:test");
const {declarations, frontendSource} = require("./frontend-source.js");

function proofHarness() {
  const node = () => {
    const listeners = new Map();
    return {value: "", checked: false, options: [], style: {}, dataset: {}, classList: {toggle() {}},
      addEventListener(name, fn) { listeners.set(name, fn); }, fire(name) { return listeners.get(name)?.({}); },
      replaceChildren() {}, append() {}, getAttribute(name) { return this[name]; }, removeAttribute(name) { delete this[name]; }};
  };
  const els = new Proxy({proofPreviewButtons: []}, {get(target, id) { return target[id] ??= node(); }});
  Object.assign(els.exportResizeMode, {value: "long_edge"});
  Object.assign(els.exportLongEdge, {value: "1600"});
  Object.assign(els.exportWidth, {value: "1600"});
  Object.assign(els.exportHeight, {value: "900"});
  Object.assign(els.exportSharpening, {value: "off"});
  Object.assign(els.exportPreventEnlargement, {checked: true});
  const state = {session: {session_id: "photo"}, currentView: "hdr", activeWorkflow: "proof", proofDirty: true,
    proofEnabled: true, proofFormat: "avif_gain_map", proofSize: "full", proofTarget: "1000", proofPreview: "delivered",
    capabilities: {avif: {status: "available"}}};
  const requests = [], opened = [];
  const response = payload => ({ok: true, json: async () => payload, text: async () => JSON.stringify(payload)});
  const artifact = (id, width) => ({artifact_id: id, url: `/proof/${id}`, width, height: width / 2, full_size: true, format: state.proofFormat});
  const ctx = vm.createContext({state, els, capabilityForFormat: {avif_gain_map: "avif"}, branchCopy: {hdr: "HDR"},
    document: {addEventListener() {}, getElementById: () => node(), createElement: node, querySelectorAll: () => []},
    window: {addEventListener() {}, location: {origin: "http://localhost"}, HDRStatus: {get() {}, post() {}, clear() {}}},
    desktop: {openProofExternally: async link => opened.push(link)}, Image: class {set src(_value) { queueMicrotask(this.onload); }},
    applyZoomGeometry() {}, renderWorkflowContext() {}, renderHighlightDisplayNote() {}, scopeDisplayPeakNits: () => 1000,
    editingMeasurementsForDelivery: () => ({}), syncDenoiseEditState: async () => true, syncGlobalEditState: async () => true,
    fetch: async (url, options) => {
      if (url === "/api/display") return response({displays: []});
      const body = options?.body && JSON.parse(options.body);
      requests.push({url, body});
      if (url.endsWith("/proof/artifact")) return response(artifact(String(requests.length), body.output_finishing.long_edge));
      if (url.startsWith("/api/proof/external/")) return response({url: `/external/${url.split("/").at(-1)}`});
      return response({});
    },
  });
  vm.runInContext(declarations("pendingHighlightAnchors", "exactHighlightAnchorInflight", "proofHighlightState", "currentOutputFinishing", "currentExportSettings", "requestSessionExport") + "\n"
    + frontendSource("proofing-ui.js"), ctx);
  return {ctx, els, state, requests, opened, artifact, response, build: () => els.chromeProofRefresh.fire("click")};
}

for (const [setting, property, value, event] of [
  ["exportLongEdge", "value", "1200", "input"],
  ["exportSharpening", "value", "strong", "change"],
  ["exportPreventEnlargement", "checked", false, "change"],
  ["exportResizeMode", "value", "fit", "change"],
  ["exportWidth", "value", "1440", "input"],
  ["exportHeight", "value", "840", "change"],
]) {
  test(`changing ${setting} keeps old Proof pixels stale until refreshing with export's finishing`, async () => {
    const {ctx, els, state, requests, opened, build} = proofHarness();
    if (["exportWidth", "exportHeight"].includes(setting)) els.exportResizeMode.value = "fit";
    await build();
    const previous = state.proofArtifact;
    assert.equal(state.proofDirty, false);
    assert.equal(els.openProofExternal.disabled, false);
    els[setting][property] = value;
    els[setting].fire(event);
    assert.equal(state.proofDirty, true);
    assert.equal(state.proofArtifact, previous);
    assert.equal(els.chromeProofImage.src, previous.url);
    assert.equal(els.chromeProofImage.style.display, "block");
    assert.match(els.chromeProofStatus.textContent, /stale/i);
    assert.equal(els.openProofExternal.disabled, true);
    await els.openProofExternal.fire("click");
    assert.equal(opened.length, 0);
    await build();
    await ctx.requestSessionExport("/tmp/delivery.avif", false);
    const [oldRequest, rebuilt, exported] = requests;
    assert.equal(rebuilt.body.full_size, true);
    assert.notDeepEqual(rebuilt.body.output_finishing, oldRequest.body.output_finishing);
    assert.deepEqual(rebuilt.body.output_finishing, exported.body.output_finishing);
    assert.notEqual(state.proofArtifact, previous);
    assert.equal(els.openProofExternal.disabled, false);
    await els.openProofExternal.fire("click");
    assert.deepEqual(opened, [`http://localhost/external/${state.proofArtifact.artifact_id}`]);
  });
}

test("inactive dimensions do not stale Proof and a programmatic finishing change does", async () => {
  const {ctx, els, state, build} = proofHarness();
  await build();
  els.exportWidth.value = "12";
  els.exportWidth.fire("input");
  assert.equal(state.proofDirty, false);
  els.exportSharpening.value = "subtle";
  ctx.window.HDRProofing.render();
  assert.equal(state.proofDirty, true);
  assert.equal(els.openProofExternal.disabled, true);
});

test("a finishing change during encoding or an external-link request cannot approve an old Proof", async () => {
  const {ctx, els, state, opened, artifact, response, build} = proofHarness();
  await build();
  const previous = state.proofArtifact;
  const encoded = Promise.withResolvers(), encoding = Promise.withResolvers();
  const external = Promise.withResolvers(), opening = Promise.withResolvers();
  const fetch = ctx.fetch;
  let hold = "export";
  ctx.fetch = (url, options) => {
    if (hold === "proof" && url.endsWith("/proof/artifact")) { encoding.resolve(); return encoded.promise; }
    if (url.startsWith("/api/proof/external/")) { opening.resolve(); return external.promise; }
    return fetch(url, options);
  };
  const link = els.openProofExternal.fire("click");
  await opening.promise;
  hold = "proof";
  const obsolete = build();
  await encoding.promise;
  els.exportLongEdge.value = "1200";
  // Simulate a preset applying its DOM values without a change event.
  encoded.resolve(response(artifact("obsolete", 1600)));
  external.resolve(response({url: "/old-proof"}));
  await Promise.all([obsolete, link]);
  assert.equal(state.proofArtifact, previous);
  assert.equal(state.proofDirty, true);
  assert.equal(els.openProofExternal.disabled, true);
  assert.deepEqual(opened, []);
});

function measuringProof() {
  const harness = proofHarness();
  const {ctx, state} = harness;
  Object.assign(state, {
    gpuPreview: {available: true}, previewGeneration: {hdr: 1}, editRevision: 7,
    acceptedPresentation: {lane: "hdr", generation: 1, exact: true},
  });
  const queue = vm.runInContext("pendingHighlightAnchors", ctx);
  const flights = vm.runInContext("exactHighlightAnchorInflight", ctx);
  queue.set("hdr", {sessionId: "photo"});
  const timers = [];
  ctx.window.setTimeout = resolve => timers.push(resolve);
  const next = async () => {
    assert.equal(timers.length, 1);
    timers.shift()();
    await new Promise(setImmediate);
  };
  return {...harness, queue, flights, timers, next};
}

test("Build Proof waits through the queue, running measurement and linked redraw and sends the current anchor once", async () => {
  const {ctx, state, els, requests, build, queue, flights, next} = measuringProof();
  ctx.syncGlobalEditState = async () => {
    state.editRevision++;
    ctx.window.HDRProofing.invalidate("hdr");
    return true;
  };
  const pending = build();
  await new Promise(setImmediate);
  assert.match(els.chromeProofStatus.textContent, /Waiting for highlight/);
  assert.equal(els.chromeProofRefresh.disabled, true);
  await build();
  queue.clear();
  flights.set("reading", {sessionId: "photo", request: {lane: "hdr"}, controller: new AbortController()});
  await next();
  assert.equal(requests.length, 0);
  ctx.editingMeasurementsForDelivery = () => ({hdr: {anchor: 0.25}});
  state.previewGeneration.hdr++;
  for (const lane of ["sdr", "hdr"]) ctx.window.HDRProofing.invalidate(lane, {preserveQueuedProof: true});
  flights.clear();
  await next();
  assert.equal(requests.length, 0);
  state.acceptedPresentation.generation++;
  await next();
  await pending;
  assert.equal(requests.length, 1);
  assert.equal(requests[0].body.edit_revision, 8);
  assert.equal(requests[0].body.editing_measurements.hdr.anchor, 0.25);
  assert.equal(state.proofDirty, false);
});

for (const [reason, interrupt] of Object.entries({
  edit: ({ctx}) => ctx.window.HDRProofing.invalidate("hdr"),
  revision: ({state}) => state.editRevision++,
  photo: ({state}) => state.session = {session_id: "another"},
  import: ({state}) => state.importGeneration = 2,
  cancel: ({els}) => els.chromeProofToggle.fire("click"),
  reset: ({ctx}) => ctx.window.HDRProofing.reset(),
  size: ({els}) => els.chromeProofSize.fire("change"),
  finishing: ({els}) => els.exportLongEdge.value = "1200",
})) {
  test(`an early Proof request stops on ${reason} while highlights settle`, async () => {
    const h = measuringProof();
    const pending = h.build();
    await new Promise(setImmediate);
    interrupt(h);
    h.queue.clear();
    await h.next();
    await pending;
    assert.equal(h.requests.length, 0);
    assert.equal(h.els.chromeProofRefresh.disabled, false);
  });
}

test("a parked highlight measurement explains why Proof cannot proceed and allows retry", async () => {
  const {build, els, requests, state, queue} = measuringProof();
  Object.assign(state.acceptedPresentation, {exact: false, reducedNotice: "reduced"});
  await build();
  assert.match(els.chromeProofStatus.textContent, /measurement could not finish/);
  assert.equal(els.chromeProofRefresh.disabled, false);
  assert.equal(requests.length, 0);
  queue.clear();
  state.acceptedPresentation.exact = true;
  await build();
  assert.equal(requests.length, 1);
});

test("other photos, lanes and superseded highlight readings cannot block Proof", async () => {
  const {build, requests, queue, flights} = measuringProof();
  queue.set("hdr", {sessionId: "other"});
  const controller = new AbortController();
  flights.set("other", {sessionId: "photo", request: {lane: "sdr"}, controller});
  const aborted = new AbortController();
  aborted.abort();
  flights.set("obsolete", {sessionId: "photo", request: {lane: "hdr"}, controller: aborted});
  await build();
  assert.equal(requests.length, 1);
});

test("a failed reading cannot start an unmeasured encode", async () => {
  const {build, queue, next, requests, els} = measuringProof();
  const pending = build();
  await new Promise(setImmediate);
  queue.clear();
  await next();
  await pending;
  assert.match(els.chromeProofStatus.textContent, /highlight reading is unavailable/);
  assert.equal(requests.length, 0);
  assert.equal(els.chromeProofRefresh.disabled, false);
});

test("a real edit while display telemetry is still loading cancels the early click", async () => {
  const {ctx, build, requests, els} = proofHarness();
  const display = Promise.withResolvers();
  const fetch = ctx.fetch;
  ctx.fetch = async (...args) => { await display.promise; return fetch(...args); };
  const pending = build();
  ctx.window.HDRProofing.invalidate("hdr");
  display.resolve();
  await pending;
  assert.equal(requests.length, 0);
  assert.equal(els.chromeProofRefresh.disabled, false);
});
