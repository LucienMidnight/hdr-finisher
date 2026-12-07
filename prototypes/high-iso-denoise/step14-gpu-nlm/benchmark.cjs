"use strict";

const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { chromium } = require("../../../codebase/node_modules/playwright");

const codebase = path.resolve(__dirname, "../../../codebase");
const scratch = path.join(codebase, "output/step14-gpu-nlm");
const variants = ["staged", "direct"];
const halo = 31;
const sizeCases = [
  { label: "viewport", frame: [784, 477], core: [704, 397], origin: [40, 40] },
  { label: "42 MP", frame: [2660, 3984] },
  { label: "50 MP case", frame: [2892, 4330] },
];

// Reference NPZ is the unmodified CPU result. Transport binary f32, not JSON floats.
function readReference(file) {
  const { pythonExecutable } = require("../../../codebase/tools/lib/platform.cjs");
  const raw = execFileSync(pythonExecutable(), ["-c", `
import numpy as np, sys
with np.load(sys.argv[1]) as f:
    p = f['packed']
    if p.ndim != 3 or p.shape[2] != 4 or f['output'].shape != p.shape:
        raise ValueError("expected a same-size packed RGGB input/output pair")
    sys.stdout.buffer.write(np.asarray([p.shape[1], p.shape[0]], dtype='<u4').tobytes())
    for key, size in [('noise', 8), ('project', 4), ('neutral', 4), ('packed', p.size), ('output', p.size)]:
        a = np.asarray(f[key], dtype='<f4')
        if a.size != size or not np.isfinite(a).all():
            raise ValueError(f'invalid {key}')
        sys.stdout.buffer.write(a.tobytes())
`, file], { maxBuffer: 32 * 1024 * 1024 });
  const frame = [raw.readUInt32LE(0), raw.readUInt32LE(4)];
  const floats = new Float32Array(raw.buffer, raw.byteOffset + 8, (raw.length - 8) / 4);
  const [a0, b0, a1, b1, a2, b2, a3, b3] = floats;
  const calibration = {
    noiseA: [a0, a1, a2, a3],
    noiseB: [b0, b1, b2, b3],
    project: [...floats.slice(8, 12)],
    neutral: [...floats.slice(12, 16)],
  };
  if (!calibration.noiseB.every(x => x > 0)) throw Error("Variance must stay positive");
  const inputEnd = 72 + frame[0] * frame[1] * 16;
  return { frame, calibration, bytes: raw.subarray(72, inputEnd).toString("base64"),
    expected: floats.subarray((inputEnd - 8) / 4) };
}

function sources() {
  const read = name => readFileSync(["direct", "synthetic"].includes(name)
    ? path.join(__dirname, `${name}.wgsl`)
    : path.join(codebase, "frontend/high-iso", `nlm-${name}.wgsl`), "utf8");
  const gauss = (r, sigma) => {
    const k = Array.from({ length: 2*r+1 }, (_, i) => Math.exp(-0.5 * ((i-r)/sigma)**2));
    const mass = k.reduce((sum, x) => sum + x);
    return k.map(x => x/mass);
  };
  const k2 = gauss(8, 2), k3 = gauss(9, 3);
  const decl = (name, k) => `const ${name} = array<f32, ${k.length}>(${k.join(",")});\n`;
  const common = read("common");
  const filters = Object.fromEntries(variants.map(v => [v, common + read("filter") + read(v)]));
  return { filters, prepare: common + decl("K2", k2) + decl("K3", k3) + read("prepare") + read("synthetic"),
    pilotEnergy: k3.reduce((s, x) => s + x*x, 0)**2 };
}

// Runs entirely in the Electron renderer. Keep the initialized pipelines across cases.
async function init({ program, calibration, halo }) {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter || adapter.info.isFallbackAdapter) throw Error("No hardware WebGPU adapter");
  const device = await adapter.requestDevice();
  let gpuFailure;
  device.lost.then(info => { gpuFailure = Error(`Device lost (${info.reason}): ${info.message}`); });
  device.addEventListener("uncapturederror", e => { gpuFailure = e.error; });
  const check = () => { if (gpuFailure) throw gpuFailure; };
  const makeModule = async (label, code) => {
    const module = device.createShaderModule({ label, code });
    const info = await module.getCompilationInfo();
    const errors = info.messages.filter(m => m.type === "error");
    if (errors.length) throw Error(`${label}: ${errors.map(m => `${m.lineNum}:${m.linePos} ${m.message}`).join("\n")}`);
    return module;
  };
  const prepare = await makeModule("NLM preparation", program.prepare);
  const pipeline = (module, entryPoint, constants) => device.createComputePipelineAsync({
    label: entryPoint, layout: "auto", compute: { module, entryPoint, constants },
  });
  const [horizontal, vertical, generate] = await Promise.all(
    ["horizontal", "vertical", "generate"].map(e => pipeline(prepare, e)));
  const filters = Object.fromEntries(await Promise.all(Object.entries(program.filters)
    .map(async ([v, source]) => [v, await pipeline(await makeModule(v, source), "nlm")])));
  filters["staged-compensated"] = await pipeline(await makeModule("staged-compensated", program.filters.staged),
    "nlm", { COMPENSATE_BOX: 1 });
  const params = device.createBuffer({ label: "NLM params", size: 112, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const zones = new Float32Array(61*61);
  for (let dy = -30; dy <= 30; dy++) {
    for (let dx = -30; dx <= 30; dx++) zones[(dy+30)*61+dx+30] = 6*(1-Math.exp(-(dx*dx+dy*dy)/36));
  }
  const lut = device.createBuffer({ label: "Offset pilot deadzones", size: zones.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(lut, 0, zones);
  const tex = GPUTextureUsage;
  const bind = (p, ...resources) => device.createBindGroup({
    layout: p.getBindGroupLayout(0), entries: resources.map(([binding, resource]) => ({ binding, resource })),
  });
  const pass = (encoder, p, group, w, h, wx, wy) => {
    const compute = encoder.beginComputePass();
    compute.setPipeline(p);
    compute.setBindGroup(0, group);
    compute.dispatchWorkgroups(Math.ceil(w/wx), Math.ceil(h/wy));
    compute.end();
  };
  const b64 = bytes => {
    const block = 8192;
    let binary = "";
    for (let i = 0; i < bytes.length; i += block) binary += String.fromCharCode(...bytes.subarray(i, i+block));
    return btoa(binary);
  };

  window.step14Run = async ({ frame, core = frame, origin = [0, 0], bytes, variant, tile, compare }) => {
    const [w, h] = frame, [cw, ch] = core, [ox, oy] = origin;
    if (Math.min(w, h) < 64 || Math.min(cw, ch, tile) < 1 || ox < 0 || oy < 0 || ox+cw > w || oy+ch > h) {
      throw Error("Invalid core/frame dimensions (minimum 64x64 source)");
    }
    const inputShape = frame;
    const outputShape = core;
    const [tw, th] = [Math.min(tile, cw), Math.min(tile, ch)];
    const [aw, ah] = [tw + 2*halo, th + 2*halo];
    const prep = [aw, ah+18];
    const owned = [];
    let logicalBytes = params.size + lut.size;
    const texture = (label, size, usage) => {
      const t = device.createTexture({ label, size, format: "rgba32float", usage });
      owned.push(t);
      logicalBytes += 16 * size[0] * size[1];
      return t;
    };
    try {
      const input = texture("Packed frame", inputShape, tex.TEXTURE_BINDING | (bytes ? tex.COPY_DST : tex.STORAGE_BINDING));
      const result = texture("Denoised core", outputShape, tex.STORAGE_BINDING | tex.COPY_SRC);
      const scratch = (label, shape) => texture(label, shape, tex.STORAGE_BINDING | tex.TEXTURE_BINDING);
      const raw = scratch("P atlas", [aw, ah]), v = scratch("V atlas", [aw, ah]), b = scratch("B atlas", [aw, ah]);
      const t2 = scratch("Horizontal V", prep), t3 = scratch("Horizontal B", prep);
      const src = input.createView(), dst = result.createView();
      const pr = raw.createView(), pv = v.createView(), pb = b.createView();
      const h2 = t2.createView(), h3 = t3.createView();
      const cfg = [0, { buffer: params }];
      const bindH = bind(horizontal, cfg, [1, src], [2, h2], [3, h3], [6, pr]);
      const bindV = bind(vertical, cfg, [4, h2], [5, h3], [7, pv], [8, pb]);
      const nlm = filters[variant];
      const bindNlm = bind(nlm, cfg, [1, pr], [2, pv], [3, pb], [4, { buffer: lut }], [5, dst]);
      if (bytes) {
        device.queue.writeTexture({ texture: input }, Uint8Array.from(atob(bytes), c => c.charCodeAt(0)),
          { bytesPerRow: w*16 }, [w, h]);
      } else {
        const encoder = device.createCommandEncoder();
        pass(encoder, generate, bind(generate, [9, src]), w, h, 16, 8);
        device.queue.submit([encoder.finish()]);
      }
      await device.queue.onSubmittedWorkDone();
      check();
      // Only one tile in flight. Upload, synthetic fill, shader compilation and
      // output readback are deliberately outside the reported timing.
      const blocks = [], wall = performance.now();
      const uniforms = new ArrayBuffer(112), ints = new Int32Array(uniforms), floats = new Float32Array(uniforms);
      floats.set([...calibration.noiseA, ...calibration.noiseB, ...calibration.project, ...calibration.neutral, program.pilotEnergy], 8);
      const [wx, wy] = variant === "direct" ? [14, 14] : [16, 8];
      for (let y = 0; y < ch; y += tile) {
        for (let x = 0; x < cw; x += tile) {
          const bw = Math.min(tile, cw-x), bh = Math.min(tile, ch-y);
          ints.set([w, h, ox+x, oy+y, bw, bh, x, y]);
          device.queue.writeBuffer(params, 0, uniforms);
          const encoder = device.createCommandEncoder();
          pass(encoder, horizontal, bindH, bw+2*halo, bh+2*halo+18, 16, 8);
          pass(encoder, vertical, bindV, bw+2*halo, bh+2*halo, 16, 8);
          pass(encoder, nlm, bindNlm, bw, bh, wx, wy);
          const command = encoder.finish();
          const start = performance.now();
          device.queue.submit([command]);
          await device.queue.onSubmittedWorkDone();
          blocks.push(performance.now() - start);
          check();
        }
      }
      const wallMs = performance.now() - wall;
      // For timing cases sample a few pixels, not the full output. Read the
      // whole requested rectangle for the CPU parity runs.
      const encoder = device.createCommandEncoder();
      const stride = compare ? Math.ceil(cw*16/256)*256 : 16;
      const targets = compare ? [[0, 0]] : [[0, 0], [cw>>1, ch>>1], [cw-1, ch-1]];
      const readback = device.createBuffer({ size: compare ? stride*ch : 16*targets.length,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      owned.push(readback);
      logicalBytes += readback.size;
      targets.forEach(([x, y], i) => encoder.copyTextureToBuffer(
        { texture: result, origin: [x, y] }, { buffer: readback, offset: i*16, ...(compare ? { bytesPerRow: stride } : {}) },
        compare ? [cw, ch] : [1, 1]));
      device.queue.submit([encoder.finish()]);
      await readback.mapAsync(GPUMapMode.READ);
      check();
      const mapped = new Uint8Array(readback.getMappedRange());
      let payload;
      if (compare) {
        const data = new Uint8Array(cw*ch*16);
        for (let j = 0; j < ch; j++) data.set(mapped.subarray(j*stride, j*stride+cw*16), j*cw*16);
        payload = b64(data);
      } else if (!new Float32Array(mapped.buffer).every(Number.isFinite)) {
        throw Error("Nonfinite result in synthetic timing sample");
      }
      readback.unmap();
      const sorted = [...blocks].sort((a, b) => a-b);
      return { core, frame, tile, submits: blocks.length, gpuMs: blocks.reduce((a, b) => a+b, 0),
        wallMs, p50TileMs: sorted[Math.floor(sorted.length/2)], maxTileMs: sorted.at(-1), logicalBytes, payload };
    } finally {
      for (const resource of owned.reverse()) resource.destroy();
    }
  };
  window.step14Close = () => device.destroy();
  const { vendor, architecture, device: name, description, isFallbackAdapter } = adapter.info;
  return { vendor, architecture, name, description, isFallbackAdapter,
    workgroupStorage: device.limits.maxComputeWorkgroupStorageSize, limit2d: device.limits.maxTextureDimension2D };
}

function parity(result, reference, [ox, oy]) {
  const raw = Buffer.from(result.payload, "base64");
  const actual = new Float32Array(raw.buffer, raw.byteOffset, raw.length/4);
  const [w, h] = result.core, [fw] = reference.frame;
  const errors = new Float32Array(actual.length);
  if (actual.length !== w*h*4) throw Error("Wrong readback size");
  let i = 0;
  for (let y = oy; y < oy+h; y++) {
    for (let j = 4*(y*fw+ox); j < 4*(y*fw+ox+w); j++, i++) {
      const x = Math.abs(actual[i] - reference.expected[j]);
      if (!Number.isFinite(x)) throw Error(`Nonfinite GPU result at channel sample ${i}`);
      errors[i] = x;
    }
  }
  errors.sort();
  const stats = { maxDN: errors.at(-1), p999DN: errors[Math.ceil(errors.length*0.999)-1] };
  return { ...stats, pass: stats.maxDN <= 1e-3 && stats.p999DN <= 1e-4 };
}

async function main() {
  if (!global.HDRFinisherElectronTestHarness) throw Error("Run using tests/run-in-electron.js under the GPU lock");
  const args = process.argv.slice(2);
  const picked = args.find(a => a.startsWith("--variant="))?.slice(10);
  if (picked && ![...variants, "staged-compensated"].includes(picked)) throw Error(`Unknown variant: ${picked}`);
  const pathArg = args.find(a => a.startsWith("--reference="))?.slice(12);
  const reference = readReference(pathArg || path.join(scratch, "reference-DSC00786-192.npz"));
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const gpu = await page.evaluate(init, { program: sources(), calibration: reference.calibration, halo });
  console.log("adapter", JSON.stringify(gpu));
  const run = params => page.evaluate(input => window.step14Run(input), params);
  const selected = picked ? [picked] : variants;
  try {
    let exact = true;
    for (const variant of selected) {
      const { frame, bytes } = reference;
      for (const [origin, core] of [[[0, 0], frame], [[41, 47], [107, 93]]]) {
        const result = await run({ variant, frame, bytes, core, origin, tile: 80, compare: true });
        const stats = parity(result, reference, origin);
        console.log("parity", JSON.stringify({ variant, core, origin, ...stats }));
        exact &&= stats.pass;
      }
    }
    if (!exact) {
      process.exitCode = 1;
      if (!args.includes("--timing-on-parity-failure")) throw Error("CPU parity failed");
      console.error("CPU parity failed; timings below are diagnostic only");
    }
    if (args.includes("--parity-only")) return;
    for (const variant of selected) {
      const warm = await run({ variant, frame: [174, 174], core: [112, 112], origin: [31, 31], tile: 112 });
      console.log("scout", JSON.stringify({ variant, ...warm }));
      const tile = warm.gpuMs < 45 ? 224 : 112;
      for (const { label, ...sizes } of sizeCases) {
        if (label !== "viewport" && args.includes("--viewport-only")) continue;
        for (let trial = 1; trial <= (label === "viewport" ? 3 : 1); trial++) {
          const result = await run({ variant, ...sizes, tile });
          console.log("timing", JSON.stringify({ variant, label, trial, ...result }));
        }
      }
    }
  } finally {
    await page.evaluate(() => window.step14Close());
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => global.HDRFinisherElectronTestHarness?.close());
