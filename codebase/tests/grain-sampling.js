const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const { pythonExecutable } = require('../tools/lib/platform.cjs');

const scales = [.25, .4, .5, .7];
const pitches = [.31, .32, 1.479];
const count = 128 * 128;

// Compare integer values produced by the actual GPU code with the NumPy
// implementation, including negative cells and a seed with both halves set.
const cpu = JSON.parse(execFileSync(pythonExecutable(), ['-c', `
import json, sys
sys.path.insert(0, "backend")
import numpy as np
from hdr_finisher import film_grain as g
i = np.arange(256, dtype=np.int32)
h = g.cell_hash(i - 128, 5 - i * 31, g.seed_hash(0xb83fb4bf, 223))
p = g.grain_bits(h, i % g.MAX_GRAINS_PER_CELL)
c = np.searchsorted(g.POISSON_CDF, g._uniform(h), side="left")
print(json.dumps(np.stack([h, p, c], axis=1).ravel().tolist()))
`], { encoding: 'utf8' }));

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(process.env.HDR_FINISHER_URL, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => state.gpuPreview?.available);
    const results = await page.evaluate(async ({ scales, pitches, count }) => {
      const device = state.gpuPreview.device;
      const cases = scales.flatMap(scale => pitches.map(pitch => ({
        scale: Math.fround(scale), pitch: Math.fround(Math.max(scale, pitch)),
      })));
      const edge = Math.fround(0.25 * 0.75);
      const module = device.createShaderModule({ code: HDRWebGPUShaders.SHADER_SOURCE + `
        @group(0) @binding(20) var<storage, read_write> samples: array<u32>;
        @compute @workgroup_size(64)
        fn testFootprint(@builtin(global_invocation_id) worker: vec3u) {
          let index = worker.x;
          if (index < 256u) {
            let i = i32(index);
            let hash = grainCell(vec2i(i - 128, 5 - i * 31), grainSeed(223u));
            samples[index * 3u] = hash;
            samples[index * 3u + 1u] = grainPack(hash, index % 9u);
            samples[index * 3u + 2u] = grainCount(f32(hash >> 8u) / 16777216.0);
          }
          let site = index % ${count}u;
          let band = index / ${count}u;
          let scales = array<f32, ${cases.length}>(${cases.map(c => c.scale).join(', ')});
          let pitches = array<f32, ${cases.length}>(${cases.map(c => c.pitch).join(', ')});
          let gammas = array<f32, ${cases.length}>(${cases.map(c =>
            grainVarianceGain(c.pitch, c.scale, edge, false).toFixed(10)).join(', ')});
          let scale = scales[band];
          let pitch = pitches[band];
          let full = vec2f(f32(site % 128u) + 54.0, f32(site / 128u) + 123.0);
          let edge = ${edge};
          let mid = grainCoverageStats(grainDevelop(0.5), 0.45, edge).y;
          let coarse = grainLayerNoise(full, pitch, scale, 0.5, 223u, 0.45, 0.12, edge, mid, gammas[band]);
          let start = full / scale;
          let end = (full + 1.0) / scale;
          var fine = 0.0;
          // Area-overlap average of actual native pixels, also at fractional
          // ratios where a reduced pixel only sees part of some pixels.
          for (var y = floor(start.y); y < end.y; y += 1.0) {
            for (var x = floor(start.x); x < end.x; x += 1.0) {
              let pos = vec2f(x, y);
              let weight = min(end, pos + 1.0) - max(start, pos);
              fine += weight.x * weight.y * grainLayerNoise(pos, pitch / scale, 1.0, 0.5,
                223u, 0.45, 0.12, edge, mid, 1.0);
            }
          }
          samples[768u + 2u * index] = bitcast<u32>(coarse);
          samples[769u + 2u * index] = bitcast<u32>(fine * scale * scale);
        }
      ` });
      const failures = (await module.getCompilationInfo()).messages.filter(m => m.type === 'error');
      if (failures.length) throw new Error(failures.map(e => e.message).join('\n'));
      const pipeline = await device.createComputePipelineAsync({ layout: 'auto',
        compute: { module, entryPoint: 'testFootprint' } });
      const { count: paramCount, indices } = HDRGpuParamLayout;
      const pixels = cases.length * count;
      const bytes = (768 + pixels * 2) * 4;
      const params = new Float32Array(paramCount);
      params[indices.GRAIN_SEED_LOW] = 0xb4bf;
      params[indices.GRAIN_SEED_HIGH] = 0xb83f;
      const settings = device.createBuffer({ size: params.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      const out = device.createBuffer({ size: bytes,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
      const read = device.createBuffer({ size: bytes,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
      try {
        device.queue.writeBuffer(settings, 0, params);
        const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
          { binding: 1, resource: { buffer: settings } },
          { binding: 20, resource: { buffer: out } },
        ] });
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline); pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(pixels / 64); pass.end();
        encoder.copyBufferToBuffer(out, 0, read, 0, bytes);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        const mapped = read.getMappedRange();
        const values = new Float32Array(mapped, 768 * 4);
        const rms = cases.map((row, band) => {
          const spread = column => {
            let sum = 0, energy = 0;
            const start = band * count * 2;
            for (let i = start + column; i < start + count * 2; i += 2) {
              sum += values[i];
              energy += values[i] ** 2;
            }
            return Math.sqrt(energy / count - (sum / count) ** 2);
          };
          return { ...row, ratio: spread(0) / spread(1) };
        });
        return { rms, integers: Array.from(new Uint32Array(mapped, 0, 768)) };
      } finally { read.destroy(); out.destroy(); settings.destroy(); }
    }, { scales, pitches, count });
    assert.deepEqual(results.integers, cpu);
    console.log('GPU reduced/native box RMS ratios:', results.rms);
    for (const row of results.rms) {
      if (row.scale <= .5) assert.ok(row.ratio > .80 && row.ratio < 1.20, JSON.stringify(row));
    }
    console.log('PASS: packed CPU/GPU grains match exactly and reduced GPU grain retains native box RMS');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
