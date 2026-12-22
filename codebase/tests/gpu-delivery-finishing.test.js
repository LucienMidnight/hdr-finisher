const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

function fixture(failAt = Infinity) {
  const resources = [], calls = [];
  const step = name => {
    calls.push(name);
    if (calls.length === failAt) throw Error(`Injected ${name}`);
  };
  const resource = properties => {
    const value = { ...properties, destroyed: 0,
      destroy() { this.destroyed++; },
      createView() { step('view'); return {}; },
    };
    resources.push(value);
    return value;
  };
  const pipeline = { getBindGroupLayout() { step('layout'); return {}; } };
  const pass = Object.fromEntries(['setPipeline', 'setBindGroup', 'dispatchWorkgroups',
    'setScissorRect', 'draw', 'end'].map(name => [name, () => step(name)]));
  const device = {
    limits: { maxBufferSize: 256 * 1024 * 1024 },
    queue: { writeBuffer() { step('write'); }, submit() { step('submit'); } },
    createTexture({ size }) { step('texture'); return resource({ width: size[0], height: size[1] }); },
    createBuffer({ size }) {
      step('buffer');
      return resource({ size, data: new ArrayBuffer(size),
        async mapAsync() { step('map'); },
        getMappedRange() { step('mapped range'); return this.data; },
        unmap() { step('unmap'); },
      });
    },
    createShaderModule() { step('module'); return { async getCompilationInfo() { step('compile'); return { messages: [] }; } }; },
    async createComputePipelineAsync() { step('compute pipeline'); return pipeline; },
    async createRenderPipelineAsync() { step('render pipeline'); return pipeline; },
    createBindGroup() { step('bind'); return {}; },
    createCommandEncoder() {
      step('encoder');
      return {
        beginComputePass() { step('compute pass'); return pass; },
        beginRenderPass() { step('render pass'); return pass; },
        copyTextureToBuffer({ origin = [0, 0] }, { buffer, bytesPerRow }, [width, count]) {
          step('copy');
          assert.equal(bytesPerRow % 256, 0);
          const data = new Float32Array(buffer.data);
          data.fill(-999); // Row padding must never reach the encoder.
          for (let y = 0; y < count; y++) for (let x = 0; x < width * 4; x++)
            data[y * bytesPerRow / 4 + x] = (origin[1] + y) * width * 4 + x;
        },
        finish() { step('finish'); return {}; },
      };
    },
  };
  const gpu = { device,
    async waitForSubmittedWork() { step('wait'); },
    createStorageBuffer(params) { return device.createBuffer({ size: params.byteLength }); },
    bindGraphResources() { step('graph bind'); return {}; },
  };
  const context = { window: { HDRGpuParamLayout: { indices: {} }, HDRWebGPUShaders: {} },
    GPUTextureUsage: {}, GPUBufferUsage: {}, GPUMapMode: { READ: 1 } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../frontend/gpu-delivery-finishing.js'), 'utf8'), context);
  const finishing = new context.window.HDRGpuDeliveryFinishing(gpu, async () => step('permit'));
  return { finishing, resources, calls };
}

const job = { params: [0], output: [3, 35], finishing: { sharpening: 'off' }, adjustments: { hdr: {} } };
const layout = { width: 5, height: 37, frame: 1, border: 0, colors: { hdr: [[0, 0, 0], [1, 1, 1]] } };
const paths = {
  async finish(f) { await f.initialize(); await f.finish(f.texture(3, 35), job, 'hdr'); },
  async finishResizedSharpenedFramed(f) {
    await f.initialize();
    await f.finish(f.texture(4, 38), { ...job, photo_output: [3, 35],
      finishing: { sharpening: 'standard' }, framing: layout }, 'hdr');
  },
  async compose(f) { await f.compose(f.texture(3, 35), layout, 'hdr'); },
  async finishRows(f) { await f.finishRows(f.texture(3, 35), job, 'hdr', async () => {}); },
  async read(f) { await f.read(f.texture(3, 135)); },
};

for (const [name, run] of Object.entries(paths)) {
  test(`${name}: job cleanup releases every allocation after failure at any setup or submission step`, async () => {
    const baseline = fixture();
    await run(baseline.finishing);
    baseline.finishing.destroy();
    for (let failAt = 1; failAt <= baseline.calls.length; failAt++) {
      const { finishing, resources } = fixture(failAt);
      await assert.rejects(run(finishing), /Injected/);
      finishing.destroy();
      finishing.destroy(); // The worker's catch and finally both call cleanup.
      assert.ok(resources.every(value => value.destroyed === 1), `${name}, step ${failAt}: leaked or double-destroyed allocation`);
    }
    assert.ok(baseline.resources.every(value => value.destroyed === 1));
  });
}

for (const streamed of [false, true]) {
  test(`readback preserves float samples across padded rows and a partial last strip (streamed=${streamed})`, async () => {
    const { finishing, resources } = fixture();
    const width = 3, height = 135, received = [];
    const send = async (row, count, pixels) => {
      assert.equal(pixels.length, width * count * 4);
      assert.equal(row * width * 4, received.length);
      received.push(...pixels);
    };
    const pixels = await finishing.read(finishing.texture(width, height), streamed ? send : undefined);
    const actual = streamed ? received : Array.from(pixels);
    assert.deepEqual(actual, Array.from({ length: width * height * 4 }, (_, i) => i));
    assert.ok(resources.every(value => value.destroyed === 1));
  });
}

test('native RGB transfer keeps exact sample bits in the same strip, including the partial last row', async () => {
  const { finishing } = fixture();
  const width = 3, height = 35, received = [];
  await finishing.read(finishing.texture(width, height), async (row, count, pixels) => {
    const rgb = finishing.constructor.packRgbRows(pixels);
    assert.equal(rgb.buffer, pixels.buffer);
    assert.equal(rgb.length, width * count * 3);
    assert.equal(received.length, row * width * 3);
    received.push(...rgb);
  });
  assert.deepEqual(received, Array.from({length: width * height * 4}, (_, i) => i).filter(i => i % 4 !== 3));
  const words = Uint32Array.of(42, 0, 1, 2, 3, 0x80000000, 0x7fc00001, 0x7f800000, 4, 43);
  const rgb = finishing.constructor.packRgbRows(new Float32Array(words.buffer, 4, 8));
  assert.deepEqual(Array.from(new Uint32Array(rgb.buffer, rgb.byteOffset, rgb.length)), [0, 1, 2, 0x80000000, 0x7fc00001, 0x7f800000]);
  assert.equal(words[0], 42);
  assert.equal(words.at(-1), 43);
});

test('encoder rejection releases the readback buffer and delivered texture', async () => {
  const { finishing, resources } = fixture();
  await assert.rejects(finishing.read(finishing.texture(3, 35), async () => { throw Error('encoder closed'); }), /encoder closed/);
  assert.ok(resources.every(value => value.destroyed === 1));
});

for(const sharpening of ['off','standard'])test(`framed admission charges photo scratch and the live canvas (${sharpening})`,()=>{
  const {finishing}=fixture(),F=finishing.constructor;
  const job={width:6000,height:4000,photo_output:[3000,2000],output:[7000,5000],
    framing:{},finishing:{sharpening},row_upload:true};
  const bytes=F.reservation(job),photo=3000*2000,canvas=7000*5000;
  assert.ok(bytes>=16*(photo+canvas),'composition textures');
  assert.ok(bytes>=photo*(sharpening==='off'?32:96),'photo finishing scratch');
  assert.ok(bytes>=16*(6000*4000+3000*4000+photo),'resize scratch');
  const old=Math.max(6000*4000*24,16*(6000*4000+7000*4000+canvas),
    canvas*(sharpening==='off'?32:96))+canvas*16+32*1024*1024;
  assert.ok(bytes<old,'canvas must not be processed as photo scratch');
});

test('delivery checks the raw and used SDR anchor without replacing healthy values', async () => {
  const {finishing} = fixture();
  const image = {width: 3, height: 4};
  const job = {id: 'test', streamed: true};
  const measure = (raw, effective, measurement) => {
    finishing.gpu.runPeakReduction = async (_pipeline, _image, _w, _h, _p, _m, _key, _signal, validate) => {
      validate(raw);
      return effective;
    };
    return finishing.measurePeak({}, image, job, 'sdr', {}, measurement);
  };
  assert.equal(await measure(5.25, 5.25, 'maximum'), 5.25);
  assert.equal(await measure(0, .0018, 'maximum'), .0018);
  assert.equal(await measure(65504 ** 2, 2 ** 32, 'robust'), 2 ** 32);
  for (const value of [1e38, NaN, Infinity, -1]) {
    await assert.rejects(measure(value, .0018, 'robust'), error => Boolean(error.invalidAnchor));
  }
  await assert.rejects(measure(5.25, 1e38, 'maximum'), error => error.invalidAnchor.value === 1e38);
});

test('large resize reads each native row once before vertical filtering and bounds unpack storage', async () => {
  const {finishing, resources} = fixture();
  await finishing.initialize();
  const source = finishing.texture(5320, 7968, 'rgba16float');
  const written = [], sampled = [];
  let pending;
  finishing.run = async (mode, src, dst, {first=0, end=dst.height, offset=0, axis}={}) => {
    assert.equal(src.destroyed, 0);
    if (mode === 0) {
      assert.equal(src, source);
      assert.equal(dst.width, source.width);
      assert.ok(dst.height * 2 < source.height);
      assert.ok(end <= dst.height);
      pending = Array.from({length:end}, (_,i) => offset+i);
      sampled.push(...pending);
    } else if (mode === 1 && axis === 0) {
      assert.equal(first, written.length);
      for(let row=first;row<end;row++) written.push(pending[row-offset]);
    } else if (mode === 1) {
      assert.equal(source.destroyed, 1);
      assert.equal(src.height, source.height);
      assert.equal(written.length, source.height);
    }
  };
  const result=await finishing.preparePicture(source,{ ...job, output:[2671,4000] },'hdr');
  assert.deepEqual([result.width,result.height],[2671,4000]);
  const expected=Array.from({length:source.height}, (_,i)=>i);
  assert.deepEqual(sampled,expected);
  assert.deepEqual(written,expected);
  finishing.destroy();
  assert.ok(resources.every(value=>value.destroyed===1));
});
