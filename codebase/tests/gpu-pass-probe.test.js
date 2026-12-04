const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const { installGpuPassProbe } = require('./performance/gpu-pass-probe.cjs');

function fixture(failReadback = false) {
  const buffers = [], queries = [], descriptors = [], draws = [], copies = [];
  class GPUTexture {
    constructor(label, width, height) { Object.assign(this, { label, width, height, format: 'rgba16float' }); }
    createView() { return { texture: this }; }
  }
  class GPUQueue {
    submit(commands) { this.commands = commands; }
    async onSubmittedWorkDone() {}
  }
  class GPUDevice {
    constructor() { this.features = new Set(['timestamp-query']); this.queue = new GPUQueue(); }
    createRenderPipeline(descriptor) { return { descriptor }; }
    createComputePipeline(descriptor) { return { descriptor }; }
    createQuerySet() {
      const query = { destroy() { this.destroyed = true; } }; queries.push(query); return query;
    }
    createBuffer() {
      const buffer = { data: new ArrayBuffer(4096),
        async mapAsync() { if (failReadback) throw Error('readback failed'); },
        getMappedRange() { return this.data; }, unmap() { this.unmapped = true; },
        destroy() { this.destroyed = true; } };
      buffers.push(buffer); return buffer;
    }
    createCommandEncoder() {
      const begin = descriptor => {
        descriptors.push(descriptor);
        return { setPipeline(pipeline) { this.pipeline = pipeline; }, draw(count) { draws.push(count); },
          setViewport() {}, setScissorRect() {}, end() {} };
      };
      return { beginRenderPass: begin, beginComputePass: begin,
        resolveQuerySet(query, first, count, target) {
          new BigUint64Array(target.data).set(Array.from({ length: count }, (_, index) => BigInt(index + 1) * 1000000n));
        },
        copyBufferToBuffer(source, sourceOffset, target) { new Uint8Array(target.data).set(new Uint8Array(source.data)); },
        copyTextureToTexture(source, target, size) { copies.push({ source, target, size }); },
        finish() { return {}; } };
    }
  }
  const context = { GPUDevice, GPUQueue, GPUTexture, GPUBufferUsage: { QUERY_RESOLVE: 1, COPY_SRC: 2, COPY_DST: 4, MAP_READ: 8 },
    GPUMapMode: { READ: 1 }, performance, window: {}, BigUint64Array };
  vm.runInNewContext(`(${installGpuPassProbe.toString()})()`, context);
  return { device: new GPUDevice(), probe: context.window.__gpuPassProbe, GPUTexture, buffers, queries, descriptors, draws, copies };
}

test('GPU pass probe leaves disabled encoders untouched', () => {
  const { device, buffers } = fixture();
  const encoder = device.createCommandEncoder();
  device.queue.submit([encoder.finish()]);
  assert.equal(buffers.length, 0);
});

test('GPU pass probe preserves drawing and records named passes, extents, copies and fences', async () => {
  const { device, probe, GPUTexture, buffers, queries, descriptors, draws, copies } = fixture();
  const pipeline = device.createRenderPipeline({ fragment: { entryPoint: 'finishFragmentMain' } });
  probe.start({ extents: true });
  const encoder = device.createCommandEncoder();
  const target = { texture: new GPUTexture('Finish', 64, 32) };
  const source = { texture: new GPUTexture('Locals', 64, 32) };
  const attachments = [{ view: target.texture.createView(), loadOp: 'load', storeOp: 'store' }];
  const pass = encoder.beginRenderPass({ colorAttachments: attachments });
  pass.setViewport(0, 0, 64, 32, 0, 1);
  pass.setScissorRect(2, 3, 45, 20);
  pass.setPipeline(pipeline); pass.draw(3); pass.end();
  encoder.copyTextureToTexture(source, target, [64, 32, 1]);
  device.queue.submit([encoder.finish()]);
  await device.queue.onSubmittedWorkDone();
  await probe.stop();
  assert.equal(descriptors[0].colorAttachments, attachments);
  assert.equal(descriptors[0].timestampWrites.beginningOfPassWriteIndex, 0);
  assert.equal(descriptors[0].timestampWrites.endOfPassWriteIndex, 1);
  assert.deepEqual(draws, [3]);
  assert.deepEqual(copies, [{ source, target, size: [64, 32, 1] }]);
  assert.equal(probe.rows[0].passes[0].entryPoint, 'finishFragmentMain');
  assert.equal(probe.rows[0].passes[0].durationMs, 1);
  assert.equal(JSON.stringify(probe.rows[0].passes[0].target), '["Finish",64,32]');
  assert.equal(JSON.stringify(probe.rows[0].passes[0].viewport), '[0,0,64,32]');
  assert.equal(JSON.stringify(probe.rows[0].passes[0].rect), '[2,3,45,20]');
  assert.equal(JSON.stringify(probe.rows[0].copies), JSON.stringify([
    { afterPass: 1, src: 'Locals', dst: 'Finish', width: 64, height: 32, format: 'rgba16float' },
  ]));
  assert.equal(probe.fences.length, 1);
  assert.ok(probe.fences[0].readyAt >= probe.fences[0].calledAt);
  assert.ok(buffers.every(buffer => buffer.destroyed));
  assert.ok(queries.every(query => query.destroyed));
});

test('GPU pass probe reports failed readback and releases resources', async () => {
  const { device, probe, buffers, queries } = fixture(true);
  probe.start();
  const encoder = device.createCommandEncoder();
  encoder.beginComputePass().end();
  device.queue.submit([encoder.finish()]);
  await probe.stop();
  assert.equal(probe.errors.length, 1);
  assert.match(probe.errors[0], /readback failed/);
  assert.ok(buffers.every(buffer => buffer.destroyed));
  assert.ok(queries.every(query => query.destroyed));
});
