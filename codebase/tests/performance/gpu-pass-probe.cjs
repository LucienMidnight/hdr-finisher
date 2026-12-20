function installGpuPassProbe() {
  const pipelines = new WeakMap();
  const commands = new WeakMap();
  const querySets = new Map();
  let submission = 0;
  const views = new WeakMap();
  const bindings = new WeakMap();
  const addresses = new WeakMap();
  const pending = new Set();
  const rows = [];
  const errors = [];
  const fences = [];
  let enabled = false;
  let extents = false;
  const devicePrototype = GPUDevice.prototype;
  const createView = GPUTexture.prototype.createView;
  GPUTexture.prototype.createView = function (...args) {
    const view = createView.apply(this, args);
    if (enabled && extents) views.set(view, this);
    return view;
  };
  const createBindGroup = devicePrototype.createBindGroup;
  devicePrototype.createBindGroup = function (descriptor) {
    const group = createBindGroup.call(this, descriptor);
    if (enabled && extents) {
      const address = descriptor.entries.find(entry => entry.binding === 10)?.resource?.buffer;
      if (addresses.has(address)) bindings.set(group, addresses.get(address));
    }
    return group;
  };
  const writeBuffer = GPUQueue.prototype.writeBuffer;
  GPUQueue.prototype.writeBuffer = function (buffer, offset, data, ...rest) {
    if (enabled && extents && offset === 0 && data instanceof Int32Array && data.length === 12 && buffer.size === 48)
      addresses.set(buffer, Array.from(data.slice(4, 9)));
    return writeBuffer.call(this, buffer, offset, data, ...rest);
  };
  for (const method of ['createRenderPipeline', 'createComputePipeline']) {
    const original = devicePrototype[method];
    devicePrototype[method] = function (descriptor) {
      const pipeline = original.call(this, descriptor);
      pipelines.set(pipeline, descriptor.fragment?.entryPoint || descriptor.compute?.entryPoint || descriptor.label || method);
      return pipeline;
    };
  }
  for (const method of ['createRenderPipelineAsync', 'createComputePipelineAsync']) {
    const original = devicePrototype[method];
    if (!original) continue;
    devicePrototype[method] = async function (descriptor) {
      const pipeline = await original.call(this, descriptor);
      pipelines.set(pipeline, descriptor.fragment?.entryPoint || descriptor.compute?.entryPoint || descriptor.label || method);
      return pipeline;
    };
  }
  const createEncoder = devicePrototype.createCommandEncoder;
  devicePrototype.createCommandEncoder = function (...args) {
    const encoder = createEncoder.apply(this, args);
    if (!enabled || !this.features.has('timestamp-query')) return encoder;
    const device = this;
    // Metal can exhaust its counter sample buffers over a long drag.
    // Each command resolves into its own buffer before the queue executes
    // the next command, so the same timestamp indices can be written again.
    if (!querySets.has(device)) querySets.set(device, device.createQuerySet({ type: 'timestamp', count: 512 }));
    const querySet = querySets.get(device);
    const resolve = device.createBuffer({ size: 4096, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    const read = device.createBuffer({ size: 4096, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const passes = [];
    const record = { encodedAt: performance.now(), passes, querySet, resolve, read };
    if (extents) {
      record.label = args[0]?.label || '';
      record.copies = [];
      const copy = encoder.copyTextureToTexture.bind(encoder);
      encoder.copyTextureToTexture = function (source, target, size) {
        record.copies.push({ afterPass: passes.length, src: source.texture.label, dst: target.texture.label,
          width: size.width ?? size[0], height: size.height ?? size[1], format: target.texture.format });
        return copy(source, target, size);
      };
    }
    for (const method of ['beginRenderPass', 'beginComputePass']) {
      const original = encoder[method].bind(encoder);
      encoder[method] = function (descriptor = {}) {
        if (passes.length >= 256) throw Error('GPU pass probe capacity exceeded');
        const index = passes.length * 2;
        const pass = original({ ...descriptor, timestampWrites: {
          querySet, beginningOfPassWriteIndex: index, endOfPassWriteIndex: index + 1,
        } });
        const row = { kind: method, entryPoint: 'unknown' };
        passes.push(row);
        if (extents) {
          row.label = descriptor.label;
          if (method === 'beginRenderPass') {
            const texture = views.get(descriptor.colorAttachments?.[0]?.view);
            if (texture) row.target = [texture.label, texture.width, texture.height];
            for (const [setter, key, count] of [['setViewport', 'viewport', 4], ['setScissorRect', 'rect', 4]]) {
              const set = pass[setter].bind(pass);
              pass[setter] = (...value) => { row[key] = value.slice(0, count); return set(...value); };
            }
          } else {
            const dispatch = pass.dispatchWorkgroups.bind(pass);
            pass.dispatchWorkgroups = (x, y, z) => { row.groups = [x, y ?? 1, z ?? 1]; return dispatch(x, y, z); };
            const set = pass.setBindGroup.bind(pass);
            pass.setBindGroup = (index, group, ...rest) => {
              if (index === 0 && bindings.has(group)) row.work = bindings.get(group);
              return set(index, group, ...rest);
            };
          }
        }
        const setPipeline = pass.setPipeline.bind(pass);
        pass.setPipeline = pipeline => { row.entryPoint = pipelines.get(pipeline) || 'unlabelled'; return setPipeline(pipeline); };
        return pass;
      };
    }
    const finish = encoder.finish.bind(encoder);
    encoder.finish = function (...finishArgs) {
      if (passes.length) {
        encoder.resolveQuerySet(querySet, 0, passes.length * 2, resolve, 0);
        encoder.copyBufferToBuffer(resolve, 0, read, 0, passes.length * 16);
      }
      const command = finish(...finishArgs);
      commands.set(command, record);
      return command;
    };
    return encoder;
  };
  const submit = GPUQueue.prototype.submit;
  GPUQueue.prototype.submit = function (buffers) {
    const list = Array.from(buffers);
    const submittedAt = performance.now();
    const result = submit.call(this, list);
    for (const buffer of list) {
      const record = commands.get(buffer);
      if (!record) continue;
      const order = submission++;
      const observation = (async () => {
        try {
          if (record.passes.length) {
            await record.read.mapAsync(GPUMapMode.READ);
            const timestamps = new BigUint64Array(record.read.getMappedRange());
            rows.push({ order, encodedAt: record.encodedAt, submittedAt, label: record.label, copies: record.copies,
              readbackReadyAt: performance.now(),
              passes: record.passes.map((pass, index) => ({ ...pass,
                startMs: Number(timestamps[index * 2]) / 1e6,
                durationMs: Number(timestamps[index * 2 + 1] - timestamps[index * 2]) / 1e6 })) });
            record.read.unmap();
          } else if (record.copies?.length) rows.push({ encodedAt: record.encodedAt, submittedAt,
            label: record.label, copies: record.copies, passes: [] });
        } finally { record.read.destroy(); record.resolve.destroy(); }
      })().catch(error => errors.push(String(error)));
      pending.add(observation);
      observation.finally(() => pending.delete(observation));
    }
    return result;
  };
  const submittedWorkDone = GPUQueue.prototype.onSubmittedWorkDone;
  GPUQueue.prototype.onSubmittedWorkDone = function (...args) {
    const result = submittedWorkDone.apply(this, args);
    if (enabled && extents) {
      const calledAt = performance.now();
      const observation = result.then(() => fences.push({ calledAt, readyAt: performance.now() }),
        error => errors.push(String(error)));
      pending.add(observation);
      observation.finally(() => pending.delete(observation));
    }
    return result;
  };
  window.__gpuPassProbe = { rows, errors, fences, start: (options = {}) => {
    extents = Boolean(options.extents);
    enabled = true;
  }, pause: () => { enabled = false; }, stop: async () => {
    enabled = false;
    await Promise.all(pending);
    for (const set of querySets.values()) set.destroy();
    querySets.clear();
  } };
}

module.exports = { installGpuPassProbe };
