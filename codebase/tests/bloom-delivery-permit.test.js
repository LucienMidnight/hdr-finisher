const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const { frontendSource } = require("./frontend-source.js");

function bloomRenderer() {
  const context = vm.createContext({ window: {}, performance,
    GPUBufferUsage: { STORAGE: 1, COPY_DST: 2 } });
  for (const file of ["gpu-allocator.js", "mask-request-coordinator.js", "webgpu-shaders.js", "webgpu-preview.js"]) {
    vm.runInContext(frontendSource(file), context);
  }
  context.window.HDRGeometryMath = { geometryTransformIsNeutral: () => true };
  const renderer = new context.window.HDRWebGPUPreview(null);
  const events = [];
  const texture = (width, height) => ({ width, height, createView() {}, destroy() {} });
  Object.assign(renderer, {
    bloomCanvas: {},
    gpuAllocator: new context.window.HDRGpuAllocator({ budgetBytes: 1e9 }),
    bloomHasRoom: () => true,
    admitGradeMemory: async () => true,
    renderToFrame: async () => ({ texture: texture(128, 96) }),
    hslFrameMapSize: () => null,
    loadProxy: async () => ({ width: 128, height: 96 }),
    releaseAnalysisIntermediate() {},
    bloomTexture: texture,
    retireGpuResource(_bytes, retire) { retire(); },
    bindGraphResources() {},
    device: {
      createBuffer: ({ size }) => ({ size, destroy() {} }),
      createRenderPipeline() {},
      createCommandEncoder: ({ label } = {}) => ({
        finish: () => label || "prefix-copy",
        copyTextureToTexture() {},
        beginRenderPass: () => ({ setPipeline() {}, setBindGroup() {}, draw() {}, end() {} }),
      }),
      queue: { writeBuffer() { events.push("parameters"); },
        submit([name]) { events.push(name); } },
    },
  });
  return { renderer, events, texture };
}

for (const stage of ["prefix-copy", "bloom-pyramid"]) {
  test(`Bloom ${stage} waits for delivery permission and never submits outdated work`, async () => {
    for (const outcome of ["granted", "superseded", "rejected"]) {
      const { renderer, events, texture } = bloomRenderer();
      const entered = Promise.withResolvers();
      const permit = Promise.withResolvers();
      let current = true;
      const options = { beforeDeliverySubmit: () => { entered.resolve(); return permit.promise; } };
      const work = stage === "prefix-copy"
        ? (renderer.buildBloomPyramid = () => "map ready", renderer.buildBloom("prefix", "map", {}, "hdr",
          {}, {}, null, [], 0, 203, {}, options, { identity: "source", sourceLane: "hdr", rendition: "hdr" },
          () => current))
        : renderer.buildBloomPyramid({ texture: texture(128, 96) }, "map", {}, "hdr", options, () => current);
      await entered.promise;
      assert.deepEqual(events, []);
      if (outcome === "rejected") {
        const rejected = assert.rejects(work, /Grade reclaimed delivery/);
        permit.reject(new Error("Grade reclaimed delivery"));
        await rejected;
      } else {
        current = outcome === "granted";
        permit.resolve();
        const result = await work;
        assert.equal(Boolean(result), current);
      }
      assert.deepEqual(events, outcome !== "granted" ? [] : stage === "prefix-copy" ? [stage] : ["parameters", stage]);
      if (outcome !== "granted") {
        assert.ok(!renderer.bloomMap && !renderer.bloomPrefix);
        assert.equal(renderer.gpuAllocator.usedBytes(), 0);
      }
    }
  });
}

test("Bloom retires private inputs after copy even with another draw active, keeping shared maps and fence charges", async () => {
  const { renderer, events, texture } = bloomRenderer();
  delete renderer.retireGpuResource;
  delete renderer.releaseAnalysisIntermediate;
  renderer.activeRenderCount = 2;
  const fence = Promise.withResolvers();
  renderer.device.queue.onSubmittedWorkDone = () => fence.promise;
  const image = label => ({ ...texture(128, 96), format: "rgba16float", destroy() { events.push(label); } });
  const bytes = 128 * 96 * 8;
  renderer.bloomPrefix = { key: "previous", byteSize: bytes, texture: image("old prefix") };
  renderer.bloomMap = { key: "shared", byteSize: bytes, texture: image("shared") };
  renderer.intermediates.set(renderer.bloomCanvas, { base: image("private") });
  renderer.buildBloomPyramid = () => "ready";
  await renderer.buildBloom("prefix", "map", {}, "hdr", {}, {}, null, [], 0, 203, {}, {},
    { identity: "source", sourceLane: "hdr", rendition: "hdr" }, () => true);
  assert.deepEqual(events, ["prefix-copy", "old prefix", "private"]);
  assert.equal(renderer.pendingGpuRetireBytes, bytes * 2);
  assert.equal(renderer.bloomMap.key, "shared");
  fence.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(renderer.pendingGpuRetireBytes, 0);
  assert.equal(renderer.gpuAllocator.usedBytes(), bytes);
});
