// Compare the rendered Grade pixels, including the borders of every visible
// tile, against the old Peak Fit route. Run through tests/run-in-electron.js.
'use strict';

const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { ZOOMS, matrixSource, openAndAuthor, position, ready } = require('./performance/grade-realtime-matrix.js');
const { LOCAL_RECIPE, readSteveRecipe, openSteve, setUnboundedPeakFit, verifyMemory } = require('./performance/grade-peak-fit-common.cjs');
const { installOpenMemoryObserver } = require('./performance/grade-realtime-observe.cjs');

async function capture(page, zoom, unbounded, stress) {
  await page.evaluate(setUnboundedPeakFit, unbounded);
  try {
    return await page.evaluate(async ({ zoom, stress, unbounded }) => {
      const gpu = state.gpuPreview;
      const { renderToFrame, encodeTiledGeneration, uploadParamsAndCurves } = gpu;
      const p = HDRGpuParamLayout.indices;
      let image, evidence, packed;

      async function read(texture, origin, width, height, { filmWhite, target, viewport }) {
        if (texture.format !== 'rgba16float') throw Error(`Expected HDR rgba16float, got ${texture.format}`);
        const row = width * 8, pitch = Math.ceil(row / 256) * 256;
        const { device } = gpu;
        const buffer = device.createBuffer({ size: pitch * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        try {
          const encoder = device.createCommandEncoder();
          encoder.copyTextureToBuffer({ texture, origin }, { buffer, bytesPerRow: pitch }, [width, height]);
          device.queue.submit([encoder.finish()]);
          await buffer.mapAsync(GPUMapMode.READ);
          const bytes = new Uint8Array(row * height);
          const padded = new Uint8Array(buffer.getMappedRange());
          for (let y = 0; y < height; y++) bytes.set(padded.subarray(y * pitch, y * pitch + row), y * row);
          const digest = await crypto.subtle.digest('SHA-256', bytes);
          const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
          const linear = new Float64Array(65536);
          for (let half = 0; half < linear.length; half++) {
            const signal = halfToFloat(half), abs = Math.abs(signal);
            linear[half] = Math.sign(signal) * (abs <= 0.04045 ? abs / 12.92 : ((abs + 0.055) / 1.055) ** 2.4);
          }
          const bt2020 = (data, i) => {
            const r = linear[data[i]], g = linear[data[i + 1]], b = linear[data[i + 2]];
            // Undo the presentation encoding (linear Display P3 to BT.2020).
            return [(.753833*r + .198597*g + .047570*b) * filmWhite,
              (.045744*r + .941777*g + .012479*b) * filmWhite,
              (-.001210*r + .017602*g + .983609*b) * filmWhite];
          };
          const pq = nits => {
            const x = (Math.max(nits, 0) / 10000) ** (2610 / 16384);
            return ((3424 / 4096 + (2413 / 128) * x) / (1 + (2392 / 128) * x)) ** (2523 / 32);
          };
          const ictcp = ([r, g, b]) => {
            const l = pq((1688*r + 2146*g + 262*b) / 4096);
            const m = pq((683*r + 2951*g + 462*b) / 4096);
            const s = pq((99*r + 309*g + 3688*b) / 4096);
            return [(l + m) / 2, (6610*l - 13613*m + 7003*s) / 4096, (17933*l - 17390*m - 543*s) / 4096];
          };
          const summarize = ({ count, errors, sum }) => {
            if (!count) return null;
            errors.sort((a, b) => a - b);
            const i = .999 * (count - 1), j = Math.floor(i), zeros = count - errors.length;
            const value = k => errors[k - zeros] ?? 0;
            return { count, mean: sum / count, p999: value(j) + (i - j) * (value(Math.ceil(i)) - value(j)) };
          };
          const group = () => ({ count: 0, errors: [], sum: 0 });
          const record = (group, error) => {
            group.count++;
            if (error > 0) { group.errors.push(error); group.sum += error; }
          };
          const pixels = new Uint16Array(bytes.buffer);
          const ref = unbounded ? null : window.__peakFitRefPixels;
          if (unbounded) window.__peakFitRefPixels = pixels;
          else window.__peakFitRefPixels = null;
          const all = group(), seam = group(), nearCeiling = group();
          const tileSize = HDRTileScheduler.DEFAULT_TILE_SIZE;
          let peak = 0, differingPixels = 0, maxDelta = 0, alphaDifferences = 0;
          for (let i = 0; i < pixels.length; i += 4) {
            const rgb = bt2020(pixels, i), high = Math.max(...rgb);
            peak = Math.max(peak, high);
            if (ref?.length !== pixels.length) continue;
            let beforeHigh = high, delta = 0;
            if (pixels[i] !== ref[i] || pixels[i+1] !== ref[i+1] || pixels[i+2] !== ref[i+2] || pixels[i+3] !== ref[i+3]) {
              differingPixels++;
              alphaDifferences += Number(pixels[i+3] !== ref[i+3]);
              const before = bt2020(ref, i);
              beforeHigh = Math.max(...before);
              const [i0, t0, p0] = ictcp(before), [i1, t1, p1] = ictcp(rgb);
              delta = 720 * Math.hypot(i0 - i1, (t0 - t1) / 2, p0 - p1);
              maxDelta = Math.max(maxDelta, delta);
            }
            record(all, delta);
            if (Math.max(high, beforeHigh) > .95 * target) record(nearCeiling, delta);
            if (viewport) {
              const x = (viewport.x + (i / 4) % width) % tileSize;
              const y = (viewport.y + Math.floor(i / 4 / width)) % tileSize;
              if (x <= 1 || y <= 1 || x >= tileSize - 2 || y >= tileSize - 2) record(seam, delta);
            }
          }
          const difference = ref?.length === pixels.length ? { differingPixels, alphaDifferences, maxDelta,
            all: summarize(all), seam: summarize(seam), nearCeiling: summarize(nearCeiling) } : undefined;
          return { hash, width, height, maxNits: peak, difference };
        } finally { buffer.destroy(); }
      }

      const inputs = params => ({ mode: params[p.HIGHLIGHT_MODE], anchor: params[p.HIGHLIGHT_ANCHOR],
        target: params[p.HIGHLIGHT_TARGET_NITS], filmWhite: params[p.FILM_REFERENCE_WHITE_NITS] });
      gpu.uploadParamsAndCurves = function (lane, adjustments, curves, params, ...rest) {
        // An HDR display can itself cap the highlights. Lift that presentation
        // cap only in the stress case so it cannot hide a Peak Fit breach.
        if (stress && params[p.HIGHLIGHT_MODE] === 1) params[p.HDR_DISPLAY_HEADROOM] = 1e6;
        packed = inputs(params);
        return uploadParamsAndCurves.call(this, lane, adjustments, curves, params, ...rest);
      };
      gpu.renderToFrame = function (...args) {
        const options = args[11];
        if (!options?.gradePreview || options.tier !== 'settled' || options.underlayerOnly
            || options.backgroundUnderlayer || options.measureOnly) return renderToFrame.apply(this, args);
        // Reproduce release of a stationary edit. The old settled route owns
        // the padded ROI, while the new route may draw only the guarded view.
        args[11] = { ...options, visibleOnly: true };
        if (zoom === 'Fit') args[11].onPresented = texture => {
          options.onPresented?.(texture);
          evidence = { ...packed, direct: true };
          image = read(texture, [0, 0], texture.width, texture.height, evidence);
        };
        return renderToFrame.apply(this, args);
      };
      gpu.encodeTiledGeneration = async function (...args) {
        const [, , proxy, , , params, options] = args;
        const viewport = options.viewport;
        if (!options.gradePreview || !options.boundedPresentation || !viewport || options.tier !== 'settled'
            || options.measureOnly || options.backgroundUnderlayer || options.panPass || options.roiCatchUp) {
          return encodeTiledGeneration.apply(this, args);
        }
        this.tileScheduler?.accepted.clear();
        evidence = { ...inputs(params), viewport, source: proxy.region, frameAnchor: options.frameHighlightAnchor };
        args[6] = { ...options, onFrameSubmitted: (region, hdr) => {
          options.onFrameSubmitted?.(region, hdr);
          const target = this.presentationTarget;
          evidence.region = region;
          if (!target?.valid || !HDRViewportRequest.covers(target.region, viewport)) throw Error('Visible rectangle was not drawn');
          image = read(target.texture, [viewport.x - target.region.x, viewport.y - target.region.y],
            viewport.width, viewport.height, evidence);
        } };
        const result = await encodeTiledGeneration.apply(this, args);
        Object.assign(evidence, { tiles: result?.metrics?.foregroundTiles, split: result?.metrics?.filmSpatialTiles,
          tilePeak: result?.metrics?.exactPeak });
        return result;
      };
      try {
        const rendered = await renderGpuDraft('hdr', { longEdge: requiredProcessingLongEdge(), tier: 'settled' });
        if (!rendered || !image) throw Error(`No ${zoom} capture: ${JSON.stringify({ evidence, refusal: state.lastGpuDraftRefusal })}`);
        return { ...await image, ...evidence };
      } finally {
        Object.assign(gpu, { renderToFrame, encodeTiledGeneration, uploadParamsAndCurves });
      }
    }, { zoom, stress, unbounded });
  } finally {
    await page.evaluate(setUnboundedPeakFit, false);
  }
}

async function compare(page, zoom, stress = false) {
  await position(page, zoom, 'collapsed');
  const ref = await capture(page, zoom, true, stress);
  await ready(page, 90_000);
  const got = await capture(page, zoom, false, stress);
  console.log(JSON.stringify({ zoom, stress, ref, got }));
  assert.equal(ref.mode, 1);
  assert.equal(got.mode, 1);
  assert.equal(got.anchor, ref.anchor, 'Both routes use the same frame anchor');
  assert.ok(Number.isFinite(got.anchor) && got.anchor > 0);
  assert.equal(got.target, ref.target);
  assert.equal(got.width, ref.width);
  assert.equal(got.height, ref.height);
  assert.deepEqual(got.viewport, ref.viewport);
  for (const picture of [ref, got]) {
    assert.ok(picture.maxNits > 1 && picture.maxNits <= picture.target * (1 + 1 / 1024),
      'Readback is nonblank and below the target after half-float rounding');
  }
  assert.ok(got.difference && got.difference.alphaDifferences === 0, 'Every visible pixel must have the same coverage');
  for (const area of ['all', 'seam', 'nearCeiling']) {
    // Same HDR perceptual limits as delivery. Check seams and highlights
    // separately so the large interior cannot hide damage at a boundary.
    const stats = got.difference[area];
    if (!stats) continue;
    assert.ok(stats.mean < 1 && stats.p999 <= 3, `${zoom} ${area} ΔE ITP: ${JSON.stringify(stats)}`);
  }
  if (zoom === 'Fit') {
    assert.ok(ref.direct && got.direct, 'Fit uses the unchanged Direct graph');
    assert.equal(got.hash, ref.hash, 'Unchanged Fit graph is byte-identical');
  } else {
    assert.ok(ref.tiles > 1 && ref.split === 0 && Number.isFinite(ref.tilePeak), 'Expected the old halo-wide peak route');
    assert.ok(got.tiles > 1 && got.split > 0 && got.tilePeak === null, 'Expected bounded split Film with no diagnostic peak');
    assert.equal(got.frameAnchor, got.anchor, 'Bounded tiles carry the prepared frame anchor');
  }
  if (stress) assert.ok(got.maxNits >= 990 && got.difference.nearCeiling, 'Stress picture did not reach the 1000-nit ceiling');
}

async function main() {
  const steve = process.argv.includes('--steve');
  const recipe = steve ? readSteveRecipe() : null;
  if (steve && !recipe) {
    console.log(`SKIP: local Steve Peak Fit recipe is absent (${LOCAL_RECIPE})`);
    await global.HDRFinisherElectronTestHarness?.close();
    return;
  }
  const { copy, photoHash } = matrixSource();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(installOpenMemoryObserver);
    await page.addInitScript(() => {
      const match = window.matchMedia.bind(window);
      window.matchMedia = query => query === '(dynamic-range: high)' ? { matches: true } : match(query);
    });
    await page.goto(process.env.HDR_FINISHER_URL, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => state.gpuPreview?.available);
    await page.evaluate(() => {
      const measure = state.gpuPreview.measureEditingPeak;
      window.peakFitAnchorEvidence = [];
      state.gpuPreview.measureEditingPeak = async function (...args) {
        const result = await measure.apply(this, args);
        if (args[9]?.highlightAnchorOnly && Number.isFinite(result?.highlightAnchor?.value)) {
          peakFitAnchorEvidence.push(result.highlightAnchor.value);
        }
        return result;
      };
    });
    if (recipe) await openSteve(page, copy, photoHash, recipe);
    else {
      await openAndAuthor(page, copy, false, true);
      await page.evaluate(() => setDenoiseEnabled(true));
      await ready(page, 95_000);
    }
    for (const zoom of ZOOMS) await compare(page, zoom);
    if (!recipe) {
      await page.evaluate(async () => {
        const adjustments = structuredClone(state.adjustments);
        Object.assign(adjustments.hdr, { exposure: 3.5, highlight_compression_start_nits: 400,
          highlight_compression_color_handling: 'smooth_rolloff' });
        Object.assign(adjustments.hdr.film_look, { film_stock: 'none', print_exposure: 0.85 });
        if (!await queueEditCommand('set_global_adjustments', { adjustments })) throw Error('Ceiling stress grade rejected');
      });
      await ready(page, 95_000);
      await compare(page, '100', true);
    }
    const [anchors, memory] = await page.evaluate(() => [peakFitAnchorEvidence, __realtimeMatrix.memoryObserver]);
    assert.ok(anchors.some(anchor => anchor > 0), 'The independent canonical anchor measurement did not finish');
    console.log(JSON.stringify({ measuredAnchors: anchors, memory: verifyMemory(memory) }));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
