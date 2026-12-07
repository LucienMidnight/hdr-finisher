(function () {
  // The Bayer endpoint caps the requested region at 2048² pixels.
  // AHD adds 12 pixels per edge, rounded out to the Bayer phase.
  const BAYER_REQUEST_PIXELS = 2048 ** 2;
  const BAYER_PADDING = 26;

  function bayerWorkLimit(device, width, height) {
    const { maxComputeWorkgroupsPerDimension, maxBufferSize,
      maxStorageBufferBindingSize, maxTextureDimension2D } = device.limits;
    const maxEdge = 16 * maxComputeWorkgroupsPerDimension;
    if (Math.max(width, height) > maxEdge) {
      return { reason: "source_too_large", width_px: width, height_px: height, max_dispatch_dimension_px: maxEdge };
    }
    const requestedBytes = Math.max(width * height * 4, 65536 * 4);
    const maxBytes = Math.min(maxBufferSize, maxStorageBufferBindingSize);
    if (requestedBytes > maxBytes) {
      return { reason: "source_too_large", requested_bytes: requestedBytes, max_buffer_bytes: maxBytes };
    }
    return null;
  }

  function regionLimit(device, { width, height }) {
    const textureLimit = device.limits.maxTextureDimension2D;
    if (Math.max(width, height) > textureLimit) {
      return { reason: "source_too_large", width_px: width, height_px: height, max_texture_dimension_px: textureLimit };
    }
    if (width * height > BAYER_REQUEST_PIXELS) {
      return { reason: "source_too_large", width_px: width, height_px: height, max_request_pixels: BAYER_REQUEST_PIXELS };
    }
    return bayerWorkLimit(device, width + BAYER_PADDING, height + BAYER_PADDING);
  }

  const pipelinesByDevice = new WeakMap();
  const labTablesByDevice = new WeakMap();
  const lensPipelinesByDevice = new WeakMap();

  function readPreparation(body) {
    const size = new DataView(body).getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(body, 4, size)));
    const values = new Float32Array(body, 4 + size);
    const { lens } = header;
    if (!lens && values.length === 0) return header;
    const validSize = (w, h) => (w === 0 && h === 0) || [w, h].every(n => Number.isSafeInteger(n) && n >= 2);
    if (!lens || !validSize(lens.gain_width, lens.gain_height)
        || !validSize(lens.coordinate_width, lens.coordinate_height)) throw Error("Invalid Micro Grain lens grid.");
    const gainCount = lens.gain_width * lens.gain_height;
    if (!values.length || values.length !== lens.floats
        || values.length !== gainCount + 6 * lens.coordinate_width * lens.coordinate_height
        || !values.every((v, i) => Number.isFinite(v) && (i >= gainCount || v > 0))) {
      throw Error("Invalid Micro Grain lens grid values.");
    }
    // The binary payload is needed for bounds and one upload, not cache keys.
    return { ...header, lens: { ...lens, values } };
  }

  function lensSourceBounds({ width, height, lens }, rect) {
    if (!lens?.coordinate_width) return rect;
    const { coordinate_width: gw, coordinate_height: gh, values } = lens;
    const gainCount = lens.gain_width * lens.gain_height;
    // Within a grid cell each channel's map is bilinear, so its extrema
    // on the clipped cell occur at its corners, including interior nodes.
    const knots = (first, count, extent, nodes) => {
      const start = first * (nodes - 1) / Math.max(1, extent - 1);
      const end = (first + count - 1) * (nodes - 1) / Math.max(1, extent - 1);
      const points = [start];
      for (let k = Math.floor(start) + 1; k < end; k++) points.push(k);
      if (end > start) points.push(end);
      return points.map(p => {
        const low = Math.floor(p);
        return [low, Math.min(low + 1, nodes - 1), p - low];
      });
    };
    const cols = knots(rect.x, rect.width, width, gw), rows = knots(rect.y, rect.height, height, gh);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [y0, y1, fy] of rows) {
      for (const [x0, x1, fx] of cols) {
        const a = gainCount + 6 * (y0 * gw + x0), b = gainCount + 6 * (y0 * gw + x1);
        const c = gainCount + 6 * (y1 * gw + x0), d = gainCount + 6 * (y1 * gw + x1);
        const blend = k => (values[a + k] * (1 - fx) + values[b + k] * fx) * (1 - fy)
          + (values[c + k] * (1 - fx) + values[d + k] * fx) * fy;
        for (let k = 0; k < 6; k += 2) {
          const x = blend(k), y = blend(k + 1);
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        }
      }
    }
    const index = (v, extent) => Math.floor(Math.max(0, Math.min(v, extent - 1)));
    // Keys uses -1 through +2. Keep the CPU route's spare pixel on each
    // side for rounding differences in the GPU's grid interpolation.
    const x = Math.max(0, index(minX, width) - 2), y = Math.max(0, index(minY, height) - 2);
    return { x, y, width: Math.min(width, index(maxX, width) + 4) - x,
      height: Math.min(height, index(maxY, height) + 4) - y };
  }

  function lensPipeline(device) {
    if (!lensPipelinesByDevice.has(device)) {
      const { grid, remap } = window.HDRLensGridShader;
      const module = device.createShaderModule({ code: /* wgsl */ `
struct LensWindow { dims: vec4f, tile: vec4f, dst: vec4f, misc: vec4f, lensc: vec4f };
@group(0) @binding(6) var<uniform> p: LensWindow;
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(5) var dst: texture_storage_2d<rgba16float, write>;
fn OW() -> i32 { return i32(p.dims.x); }
fn OH() -> i32 { return i32(p.dims.y); }
${grid}
fn readVignetted(fr: i32, fc: i32) -> vec3f {
  let px = textureLoad(src, vec2i(fc, fr) - vec2i(p.dims.zw), 0).rgb;
  if (hasGain()) { return px * gain(f32(fr), f32(fc)); }
  return px;
}
fn at(k: i32, fr: i32, fc: i32) -> f32 { return readVignetted(fr, fc)[k]; }
${remap}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(p.tile.zw))) { return; }
  let out = vec2i(p.tile.xy) + vec2i(id.xy);
  var value: vec3f;
  if (hasGeometry()) {
    for (var k = 0; k < 3; k++) { value[k] = remapChannel(k, out.yx); }
  } else { value = readVignetted(out.y, out.x); }
  textureStore(dst, out - vec2i(p.dst.xy), vec4f(value * p.misc.x, 1.));
}` });
      const visibility = GPUShaderStage.COMPUTE;
      const bindGroupLayout = device.createBindGroupLayout({ entries: [
        { binding: 0, visibility, texture: { sampleType: "unfilterable-float" } },
        { binding: 5, visibility, storageTexture: { format: "rgba16float" } },
        { binding: 6, visibility, buffer: { type: "uniform" } },
        { binding: 9, visibility, buffer: { type: "read-only-storage" } },
      ] });
      const layout = device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] });
      lensPipelinesByDevice.set(device, device.createComputePipelineAsync({ layout, compute: { module, entryPoint: "main" } }));
    }
    return lensPipelinesByDevice.get(device);
  }

  function ahdLabTable(device) {
    if (!labTablesByDevice.has(device)) {
      const floats = new Float32Array(65536);
      const round = Math.fround;
      for (let index = 0; index < floats.length; index++) {
        const code = round(index / 65535);
        floats[index] = code > round(.008856) ? Math.pow(code, round(1/3)) : round(round(round(7.787)*code)+round(16/116));
      }
      const table = device.createBuffer({ size: floats.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(table, 0, floats);
      labTablesByDevice.set(device, table);
    }
    return labTablesByDevice.get(device);
  }

  function ahdPipelines(device) {
    if (!pipelinesByDevice.has(device)) {
      pipelinesByDevice.set(device, Promise.all(window.HDRMicroGrainAhdSources().map(async code => {
        const module = device.createShaderModule({ code });
        const errors = (await module.getCompilationInfo()).messages.filter(message => message.type === "error");
        if (errors.length) throw new Error(errors.map(message => message.message).join("; "));
        return device.createComputePipelineAsync({ layout: "auto", compute: { module, entryPoint: "main" } });
      })));
    }
    return pipelinesByDevice.get(device);
  }

  async function readBayer(grain, region, controls, revision, current, retain, signal, action) {
    const { x, y, width, height } = region;
    const request = new URLSearchParams({ x, y, width, height, revision, retain });
    const response = await fetch(`${grain.url}/region?${request}`, {
      method: "POST",
      signal,
      headers: globalThis.HDRDiagnostics?.headers?.(action, { "Content-Type": "application/json" })
        ?? { "Content-Type": "application/json" },
      body: JSON.stringify({ method: "micro_grain", micro_luminance: controls.microLuminance,
        micro_color: controls.microColor, micro_detail: controls.microDetail }),
    });
    const superseded = !current() || response.status === 409;
    if (superseded || !response.ok) {
      // Rejected Bayer bodies still own a connection and buffered samples.
      // Drain neither: cancel the body, keeping the original failure reason.
      await response.body?.cancel?.().catch(() => null);
      if (superseded) throw new DOMException("Micro Grain was replaced.", "AbortError");
      throw new Error(`Micro Grain could not read Bayer samples (${response.status}).`);
    }
    return response.arrayBuffer();
  }

  async function develop(device, grain, region, body, current) {
    const { width, height } = region;
    const headerSize = new DataView(body).getUint32(0, true);
    const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(body, 4, headerSize)));
    const { width: bayerWidth, height: bayerHeight } = meta;
    const pixels = bayerWidth * bayerHeight;
    const padded = Math.ceil(meta.mosaic_bytes / 4) * 4;
    const gateBytes = body.byteLength - 4 - headerSize - padded;
    const bayerFits = (w, h) => bayerWidth >= w && bayerHeight >= h
      && bayerWidth <= w + BAYER_PADDING && bayerHeight <= h + BAYER_PADDING;
    if (!Number.isSafeInteger(bayerWidth) || !Number.isSafeInteger(bayerHeight)
      || (!bayerFits(width, height) && !bayerFits(height, width)) || meta.mosaic_bytes !== pixels * 2
      || gateBytes !== pixels) throw new Error("Invalid Micro Grain Bayer samples.");
    const limit = bayerWorkLimit(device, bayerWidth, bayerHeight);
    if (limit) {
      const error = new Error("Micro Grain Bayer samples exceed a device limit.");
      error.grainLimit = limit;
      throw error;
    }
    const pipelines = await ahdPipelines(device);
    if (!current()) throw new DOMException("Micro Grain was replaced.", "AbortError");
    const owned = [];
    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    const make = (size, usage = storage) => {
      const buffer = device.createBuffer({ size, usage });
      owned.push(buffer);
      return buffer;
    };
    let texture;
    try {
      const mosaic = make(padded);
      const gateAt = 4 + headerSize + padded;
      const gate = make(body.byteLength - gateAt);
      const [ints, horizontal, vertical, votes] = Array.from({ length: 4 }, () => make(pixels * 4));
      const labTable = ahdLabTable(device);
      const params = new ArrayBuffer(22 * 16);
      const uint = new Uint32Array(params), float = new Float32Array(params);
      uint.set([meta.width, meta.height, meta.flip, meta.phase_width, ...meta.offset, ...meta.crop], 0);
      uint.set(meta.cfa, 8);
      uint.set([0, 1, 2, 3], 12);
      float.set(meta.black, 16);
      float.set(meta.wb, 24);
      float.set(meta.inv_range, 36);
      meta.aces.forEach((row, index) => float.set(row, 40 + 4 * index));
      meta.lab.forEach((row, index) => float.set(row, 52 + 4 * index));
      const uniform = make(params.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      texture = device.createTexture({ label: "micro-grain-demosaic", size: [width, height], format: "rgba32float",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING });
      device.queue.writeBuffer(uniform, 0, params);
      device.queue.writeBuffer(mosaic, 0, body, 4 + headerSize, padded);
      device.queue.writeBuffer(gate, 0, body, gateAt);
      const bindings = [
        [uniform, mosaic, ints], [uniform, ints, horizontal, vertical],
        [uniform, ints, horizontal, votes, labTable, , , , , , vertical],
        [uniform, ints, horizontal, votes, texture.createView(), gate, , , , , vertical],
      ];
      device.pushErrorScope("validation");
      const encoder = device.createCommandEncoder();
      for (const [index, pipeline] of pipelines.entries()) {
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0),
          entries: bindings[index].flatMap((resource, binding) => [{ binding, resource: index === 3 && binding === 4
            ? resource : { buffer: resource } }]) }));
        pass.dispatchWorkgroups(Math.ceil(meta.width / 16), Math.ceil(meta.height / 16));
        pass.end();
      }
      device.queue.submit([encoder.finish()]);
      const fault = await device.popErrorScope();
      if (fault) throw new Error(fault.message);
      if (!current()) throw new DOMException("Micro Grain was replaced.", "AbortError");
      return { texture, width: grain.width, height: grain.height, region };
    } catch (error) {
      texture?.destroy();
      throw error;
    } finally {
      owned.forEach(buffer => buffer.destroy());
    }
  }

  window.HDRMicroGrainGpu = Object.freeze({ readBayer, develop, ahdPipelines, regionLimit, BAYER_PADDING,
    readPreparation, lensSourceBounds, lensPipeline });
})();
