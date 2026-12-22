const assert = require("node:assert/strict");
const vm = require("node:vm");
const {test} = require("node:test");
const {declarations, frontendSource} = require("./frontend-source.js");

const nextTask = () => new Promise(resolve => setImmediate(resolve));
const rawFrame = value => ({raw: Uint8ClampedArray.of(value, 0, 0, 255), width: 1, height: 1,
  generation: 1, requestedLongEdge: 1600, geometrySignature: "frame"});
const urlFrame = url => ({url, width: 1, height: 1, generation: 1, requestedLongEdge: 1600, geometrySignature: "frame"});

function compareHarness() {
  const state = {session: {session_id: "photo"}, currentView: "hdr", compareLayout: "single", compareMode: "lanes",
    previewCache: {hdr: rawFrame(49)}, previewGeneration: {hdr: 1, sdr: 1}, previewControllers: {},
    previewInfoByLane: {hdr: {transport: "CPU"}, sdr: {transport: "CPU"}}, denoise: {enabled: false, controls: {}}};
  const branchCopy = {hdr: "HDR authored", sdr: "SDR authored"};
  const timers = new Map(), presentations = [], pixels = [];
  const els = {previewImage: {src: "hdr", style: {}}, viewerBranchNote: {textContent: branchCopy.hdr},
    previewCanvas: {style: {}, getContext: () => ({putImageData: image => pixels.push(image.data[0])})}, emptyState: {style: {}}};
  const noop = () => {};
  const ctx = vm.createContext({state, els, branchCopy, AbortController, console,
    ImageData: class {constructor(data) { this.data = data; }},
    window: {setTimeout: fn => {const id = Symbol(); timers.set(id, fn); return id;}, clearTimeout: id => timers.delete(id)},
    geometryDraftActive: () => false, geometrySignature: () => "frame", gradeSourceIdentity: () => "scene",
    gpuPreviewEligible: () => false, settledProxyLongEdge: () => 1600, refinementProxyLongEdge: () => 1600,
    syncGlobalEditState: async () => true, localsBypassed: () => false, renderCompareStatus: noop, renderReadouts: noop, clearPreviewOverlay: noop, clearDenoiseDetail: noop,
    cancelGeometryUnderlayer: noop, clearInteractiveStraightenPreview: noop, setGpuSurfaceHdr: noop, applyZoomGeometry: noop,
    syncOverlayPlacement: noop, updateZoomReadout: noop, hidePreviewMessage: noop, refreshOverlay: noop,
    acceptPresentation: lane => presentations.push(lane),
  });
  vm.runInContext(frontendSource("preview-pipeline.js") + "\n" + declarations("beginCompareHold", "endCompareHold", "peekOtherLane",
    "restoreActiveLane", "cancelLaneComparePresentation", "laneComparePresentation", "comparisonNeedsDenoise",
    "comparisonDenoiseNotice"), ctx);
  ctx.cpuPreviewExecution = () => "direct";
  ctx.clearDenoiseDetail = noop;
  ctx.cancelGeometryUnderlayer = noop;
  ctx.renderLaneChrome = () => { els.viewerBranchNote.textContent = branchCopy[state.currentView]; };
  const hold = () => {
    ctx.beginCompareHold();
    const [id, fn] = timers.entries().next().value;
    timers.delete(id);
    fn();
  };
  return {state, ctx, els, hold, presentations, pixels};
}

for (const releaseEarly of [false, true]) {
  test(`cold CPU Compare ${releaseEarly ? "does not present after release" : "shows the other rendition then restores"}`, async () => {
    const {ctx, state, els, hold, presentations, pixels} = compareHarness();
    const request = Promise.withResolvers(), response = Promise.withResolvers();
    ctx.fetch = async (url, {body}) => { request.resolve({url, body: JSON.parse(body)}); return response.promise; };
    hold();
    await nextTask();
    assert.equal(state.comparePendingPeek, true);
    assert.equal(state.comparePeekActive, undefined);
    const sent = await Promise.race([request.promise, nextTask().then(() => assert.fail("Compare never requested a CPU preview"))]);
    assert.match(sent.url, /\/preview-raw\/sdr$/);
    assert.equal(sent.body.background_preview, true);
    if (releaseEarly) await ctx.endCompareHold();
    const headers = new Map([["X-Image-Width", "1"], ["X-Image-Height", "1"], ["X-Generation", "1"]]);
    response.resolve({ok: true, headers, arrayBuffer: async () => Uint8Array.of(83, 0, 0, 255).buffer});
    await nextTask();
    assert.equal(state.previewCache.sdr?.raw[0], 83);
    if (releaseEarly) {
      assert.deepEqual(pixels, []);
      assert.equal(els.viewerBranchNote.textContent, "HDR authored");
    } else {
      assert.deepEqual(pixels, [83]);
      assert.deepEqual(presentations, ["sdr"]);
      assert.notEqual(els.viewerBranchNote.textContent, "HDR authored");
      assert.equal(state.comparePeekActive, true);
      await ctx.endCompareHold();
      assert.deepEqual(pixels, [83, 49]);
      assert.deepEqual(presentations, ["sdr", "hdr"]);
    }
    assert.equal(state.currentView, "hdr");
    assert.equal(state.comparePendingPeek, false);
    assert.equal(Boolean(state.comparePeekActive), false);
    assert.equal(els.viewerBranchNote.textContent, "HDR authored");
  });
}

test("a late cached SDR decode cannot repaint after HDR Compare restore", async () => {
  const {ctx, state, els, hold, presentations} = compareHarness();
  state.previewCache = {hdr: urlFrame("hdr-restored"), sdr: urlFrame("sdr-peek")};
  const decodes = new Map();
  ctx.decodePreviewImage = url => {
    const pending = Promise.withResolvers();
    decodes.set(url, pending);
    return pending.promise;
  };
  hold();
  assert.ok(decodes.has("sdr-peek"));
  const restore = ctx.endCompareHold();
  decodes.get("hdr-restored").resolve();
  await restore;
  decodes.get("sdr-peek").resolve();
  await nextTask();
  assert.equal(els.previewImage.src, "hdr-restored");
  assert.deepEqual(presentations, ["hdr"]);
  assert.equal(els.viewerBranchNote.textContent, "HDR authored");
});
