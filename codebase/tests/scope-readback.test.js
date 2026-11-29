const assert = require("node:assert/strict");
const { test } = require("node:test");

global.window = {};
global.GPUMapMode = { READ: 1 };
global.performance = { now: () => 20 };
const { HDRScopeReadback } = require("../frontend/scope-readback.js");

function mappedBuffer(values, { reject = false } = {}) {
  let state = "unmapped";
  let unmapped = 0;
  return {
    get mapState() { return state; },
    async mapAsync() {
      if (reject) throw new Error("map failed");
      state = "mapped";
    },
    getMappedRange: () => values.buffer,
    unmap() { state = "unmapped"; unmapped += 1; },
    get unmapped() { return unmapped; },
  };
}

test("scope analysis unpacks padded half-float rows and releases its resource", async () => {
  const words = new Uint16Array(128);
  words.set([1, 2, 3, 4, 5, 6, 7, 8]);
  const readBuffer = mappedBuffer(words);
  const source = {
    lane: "hdr", serial: 9, applicationGeneration: 4,
    geometrySignature: "{}", sessionId: "session",
  };
  const canvas = {};
  let flushed = 0;
  const renderer = {
    scopeSources: new Map([[canvas, source]]),
    instrumentationEnabled: false,
    activeScopeCount: 1,
    flushDeferredDestroy: () => { flushed += 1; },
  };
  const resource = { readBuffer, bytesPerRow: 256, busy: true };

  const result = await HDRScopeReadback.readAnalysis(renderer, {
    canvas, source, resource, width: 2, height: 1, generation: 6, tier: "settled",
    startedAt: 10, encodedAt: 12, submittedAt: 14, halfToFloat: (value) => value,
  });

  assert.deepEqual(Array.from(result.pixels), [1, 2, 3, 5, 6, 7]);
  assert.deepEqual(Array.from(result.cellPeaks), [4, 8]);
  assert.equal(result.metric.byteLength, 256);
  assert.equal(resource.busy, false);
  assert.equal(renderer.activeScopeCount, 0);
  assert.equal(readBuffer.unmapped, 1);
  assert.equal(flushed, 1);
});

test("a stale scope source publishes nothing but still releases its resource", async () => {
  const readBuffer = mappedBuffer(new Uint16Array(128));
  const canvas = {};
  const source = { lane: "hdr" };
  const renderer = {
    scopeSources: new Map([[canvas, { lane: "sdr" }]]),
    instrumentationEnabled: false,
    activeScopeCount: 1,
    flushDeferredDestroy() {},
  };
  const resource = { readBuffer, bytesPerRow: 256, busy: true };

  const result = await HDRScopeReadback.readAnalysis(renderer, {
    canvas, source, resource, width: 1, height: 1, generation: 1, tier: "interactive",
    startedAt: 0, encodedAt: 0, submittedAt: 0, halfToFloat: (value) => value,
  });

  assert.equal(result, null);
  assert.equal(resource.busy, false);
  assert.equal(renderer.activeScopeCount, 0);
  assert.equal(readBuffer.unmapped, 1);
});

test("an outdated requested edit is discarded before scope unpacking", async () => {
  const canvas = {}, source = { lane: "hdr" };
  let read = false, current = true;
  const readBuffer = mappedBuffer(new Uint16Array(128));
  const map = readBuffer.mapAsync;
  readBuffer.mapAsync = async (...args) => { await map(...args); current = false; };
  readBuffer.getMappedRange = () => { read = true; throw Error("unpack should not start"); };
  const resource = { readBuffer, bytesPerRow: 256, busy: true };
  const renderer = { scopeSources: new Map([[canvas, source]]), instrumentationEnabled: false,
    activeScopeCount: 1, flushDeferredDestroy() {} };
  const result = await HDRScopeReadback.readAnalysis(renderer, {
    canvas, source, resource, width: 1, height: 1, generation: 1, tier: "interactive",
    startedAt: 0, encodedAt: 0, submittedAt: 0, halfToFloat: (value) => value, isCurrent: () => current,
  });
  assert.equal(result, null);
  assert.equal(read, false);
  assert.equal(resource.busy, false);
  assert.equal(renderer.activeScopeCount, 0);
});

test("peak readback returns the maximum and releases the bounded target", async () => {
  const words = new Uint16Array([3, 0, 0, 0, 9, 0, 0, 0, 4, 0, 0, 0]);
  const readBuffer = mappedBuffer(words);
  const target = { readBuffer, busy: true };

  assert.equal(await HDRScopeReadback.readPeak(target, (value) => value), 9);
  assert.equal(target.busy, false);
  assert.equal(readBuffer.unmapped, 1);
});

test("a failed peak mapping returns null and frees the target", async () => {
  const readBuffer = mappedBuffer(new Uint16Array(0), { reject: true });
  const target = { readBuffer, busy: true };

  assert.equal(await HDRScopeReadback.readPeak(target, (value) => value), null);
  assert.equal(target.busy, false);
  assert.equal(readBuffer.unmapped, 0);
});

test("a hand-off readback releases its GPU copy instead of retaining another scope pool", async () => {
  const readBuffer=mappedBuffer(new Uint16Array(128));let destroyed=0;
  readBuffer.destroy=()=>destroyed++;
  const resource={readBuffer,bytesPerRow:256,busy:true,texture:{destroy:()=>destroyed++},paramBuffer:{destroy:()=>destroyed++}};
  const renderer={scopeSources:new Map(),scopeResources:new Map([['1x1',[resource]]]),activeScopeCount:1,flushDeferredDestroy(){}};
  const result=await HDRScopeReadback.readAnalysis(renderer,{canvas:{},source:{},resource,width:1,height:1,
    raw:'rgba',snapshot:true,transient:true});
  assert.equal(result.body.byteLength,256);assert.equal(destroyed,3);
  assert.equal(renderer.scopeResources.size,0);assert.equal(renderer.activeScopeCount,0);
});


test("scope encoding failure releases the busy resource before readback starts", async () => {
  const vm = require("node:vm");
  const { frontendSource } = require("./frontend-source.js");
  const context = vm.createContext({ window: { HDRScopeReadback }, performance,
    GPUShaderStage: { COMPUTE: 1 } });
  for (const name of ["webgpu-shaders.js", "webgpu-preview.js"]) {
    vm.runInContext(frontendSource(name), context);
  }
  const renderer = new context.window.HDRWebGPUPreview(null);
  renderer.available = true;
  const canvas = {};
  renderer.scopeSources.set(canvas, { params: [] });
  const resource = { readBuffer: { mapState: "unmapped" }, busy: false };
  renderer.acquireScopeResource = () => resource;
  let flushed = 0;
  renderer.flushDeferredDestroy = () => { flushed++; };
  const failure = new Error("device unavailable");
  renderer.device = { queue: { writeBuffer() { throw failure; } } };
  await assert.rejects(renderer.analyzeScope(canvas), error => error === failure);
  assert.equal(resource.busy, false);
  assert.equal(renderer.activeScopeCount, 0);
  assert.equal(flushed, 1);
});


test("a partially allocated scope resource is released when its final buffer fails", () => {
  const vm = require("node:vm");
  const { frontendSource } = require("./frontend-source.js");
  const context = vm.createContext({ window: {}, GPUShaderStage: { COMPUTE: 1 },
    GPUTextureUsage: { RENDER_ATTACHMENT: 1, COPY_SRC: 2 },
    GPUBufferUsage: { COPY_DST: 1, MAP_READ: 2, STORAGE: 4 } });
  for (const name of ["webgpu-shaders.js", "webgpu-preview.js"]) vm.runInContext(frontendSource(name), context);
  const renderer = new context.window.HDRWebGPUPreview(null);
  const created = [];
  const make = () => {
    const value = { destroyed: false, destroy() { this.destroyed = true; } };
    created.push(value);
    return value;
  };
  const failure = new Error("buffer allocation failed");
  renderer.device = { createTexture: make, createBuffer() {
    if (created.length === 2) throw failure;
    return make();
  } };
  assert.throws(() => renderer.acquireScopeResource(64, 32), error => error === failure);
  assert.equal(created.length, 2);
  assert.ok(created.every(value => value.destroyed));
  assert.equal(renderer.scopeResources.size, 0);
});
