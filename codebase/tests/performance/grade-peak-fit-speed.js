// Optional saved-grade Exposure replay. See tests/performance/README.md.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { chromium } = require('playwright');
const { ZOOMS, matrixSource, openAndAuthor, position, prepare, gesture, ready, exposure, filmFinishControls, filmGrain } = require('./grade-realtime-matrix.js');
const { LOCAL_RECIPE, readSteveRecipe, openSteve, setUnboundedPeakFit, verifyMemory } = require('./grade-peak-fit-common.cjs');
const { installOpenMemoryObserver } = require('./grade-realtime-observe.cjs');
const { summarize } = require('./grade-realtime-report.cjs');
const { filmCheckpointMask } = require('../helpers/film-checkpoint-masks.cjs');

async function main() {
  const { values } = parseArgs({ options: {
    recipe: { type: 'string', default: LOCAL_RECIPE }, matrix: { type: 'boolean' },
    repeat: { type: 'string', default: '2' }, unbounded: { type: 'boolean' }, grain: { type: 'boolean' },
    hsl: { type: 'boolean' }, 'hsl-feather': { type: 'boolean' }, texture: { type: 'boolean' },
    clarity: { type: 'boolean' }, 'clarity-probe': { type: 'boolean' }, 'clarity-off': { type: 'boolean' },
    'film-finish': { type: 'boolean' }, 'film-probe': { type: 'boolean' }, 'clarity-radius': { type: 'boolean' },
    filter: { type: 'string' }, 'film-ablation': { type: 'string' },
    'matrix-mask': { type: 'string' }, 'matrix-photo': { type: 'string' }, 'no-film-checkpoint': { type: 'boolean' },
    output: { type: 'string', default: 'output/peakfit-speed.json' },
  } });
  if (values['matrix-mask'] || values['matrix-photo']) {
    assert.ok(values.matrix, '--matrix-mask and --matrix-photo require --matrix');
  }
  const recipe = values.matrix ? null : readSteveRecipe(values.recipe);
  if (!values.matrix && !recipe) {
    console.log(`SKIP: local Steve Peak Fit recipe is absent (${values.recipe})`);
    await global.HDRFinisherElectronTestHarness?.close();
    return;
  }
  assert.ok(global.HDRFinisherElectronTestHarness, 'Run through tests/run-in-electron.js');
  const repeat = Number(values.repeat);
  assert.ok(Number.isInteger(repeat) && repeat > 0, 'Repeat must be a positive integer');
  const { copy, photoHash } = matrixSource(values['matrix-photo']);
  const report = { scenario: values.matrix ? 'matrix-peak-fit' : 'steve-DSC05622',
    route: values.unbounded ? 'unbounded reference' : 'bounded', photo: path.basename(copy), photoHash, cells: [] };
  const probe = Boolean(values['clarity-probe'] || values['film-probe']);
  const filter = values.filter ? new RegExp(values.filter) : null;
  const ablation = values['film-ablation'];
  if (ablation) assert.ok(values['film-probe'] && ['grain', 'grain-halation', 'bloom-blend'].includes(ablation),
    'Film ablation requires --film-probe and one of grain, grain-halation or bloom-blend');
  if (probe) report.probe = ablation || 'timestamps';
  if (values['matrix-mask']) report.mask = values['matrix-mask'];
  if (values['no-film-checkpoint']) report.disableFilmCheckpoint = true;
  fs.mkdirSync(path.dirname(values.output), { recursive: true });
  const save = () => fs.writeFileSync(values.output, JSON.stringify(report, null, 2));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(installOpenMemoryObserver);
    if (probe) await page.addInitScript(require('./gpu-pass-probe.cjs').installGpuPassProbe);
    if (ablation) await installFilmAblation(page, ablation);
    await page.goto(process.env.HDR_FINISHER_URL, { waitUntil: 'networkidle' });
    if (values['no-film-checkpoint']) {
      // Isolate pre-Film/Finish reuse. Disabling the renderer's Film test
      // switch would also turn off the unrelated exact Grain cache.
      await page.evaluate(() => { state.gpuPreview.filmCheckpointKey = () => null; });
    }
    if (values.unbounded) await page.evaluate(setUnboundedPeakFit, true);
    if (recipe) await openSteve(page, copy, photoHash, recipe);
    else {
      await openAndAuthor(page, copy, false, true);
      if (values['matrix-mask']) await page.evaluate(async mask => {
        const local = { ...structuredClone(selectedLocal()), mask };
        if (!await queueEditCommand('update_local', { local }, local.id)) throw Error('Local mask recipe rejected');
      }, filmCheckpointMask(values['matrix-mask']));
      await page.evaluate(() => setDenoiseEnabled(true));
      await ready(page, 95_000);
    }
    if (values['clarity-off']) {
      await page.evaluate(async () => {
        const adjustments = structuredClone(state.adjustments);
        adjustments.hdr.detail.clarity_amount = 0;
        if (!await queueEditCommand('set_global_adjustments', { adjustments })) throw Error('Clarity ablation rejected');
        syncControlsFromState();
      });
      await ready(page, 95_000);
    }
    const start = await page.evaluate(() => structuredClone(state.adjustments));
    const controls = [exposure];
    if (values['film-finish'] || values['film-probe']) controls.push(filmFinishControls[0]);
    if (values.grain || values['film-finish']) controls.push(filmGrain);
    if (values['film-finish']) {
      controls.push(...filmFinishControls.slice(1).map(control =>
        control.id === 'bloom' ? { ...control, target: Number(start.hdr.bloom.amount) < 50 ? 94 : 6 } : control));
      controls.push({ id: 'scan', name: 'Scan Sharpening', selector: '#film-scan_sharpening',
        target: Number(start.hdr.film_look.scan_sharpening) < 50 ? 72 : 18, group: 'global', type: 'range' });
    }
    if (values.texture) controls.push({ id: 'texture', name: 'Texture', selector: '#detail-texture',
      target: 48, group: 'global', type: 'range' });
    if (values.clarity) controls.push({ id: 'clarity', name: 'Clarity', selector: '#detail-clarity',
      // The stored grade is +42. A run to +48 only emits six input events,
      // which caps the measured rate before the renderer even starts work.
      target: start.hdr.detail.clarity_amount > 0 ? -48 : 48, group: 'global', type: 'range' });
    if (values['clarity-radius']) controls.push({ id: 'clarity-radius', name: 'Clarity Radius',
      selector: '#detail-clarity-radius', target: start.hdr.detail.clarity_radius_percent < 1.6 ? 2.8 : .3,
      group: 'global', type: 'range' });
    if (values.hsl) for (const [key, name, target] of [['saturation', 'Saturation', 68], ['hue', 'Hue', 64]]) {
      controls.push({ id: 'hsl-' + key, name: 'HSL ' + name,
        selector: '#hsl-global-panel [data-hsl-key="' + key + '"]', target, group: 'global', type: 'range' });
    }
    if (values['hsl-feather']) controls.push({ id: 'hsl-feather', name: 'HSL Feather',
      selector: '#hsl-global-panel [data-hsl-key="edge_feather"]', target: 59, group: 'global', type: 'range' });
    const keyFor = (zoom, sample, take) => `${zoom}/${sample.id}/${take}`;
    const takes = Array.from({ length: repeat }, (_, i) => i + 1);
    for (const zoom of ZOOMS) {
      if (filter && !controls.some(sample => takes.some(take => filter.test(keyFor(zoom, sample, take))))) continue;
      const viewport = await position(page, zoom, 'collapsed');
      for (const sample of controls) for (const take of takes) {
        const control = { ...sample, zoom, scopes: 'collapsed', key: keyFor(zoom, sample, take) };
        if (filter && !filter.test(control.key)) continue;
        const locator = await prepare(page, control);
        await locator.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }));
        await page.evaluate(control => __realtimeMatrix.start(control), control);
        if (probe) await page.evaluate(extents => __gpuPassProbe.start({ extents }), Boolean(values['film-probe']));
        await gesture(page, locator, control);
        let failure;
        await page.waitForFunction(() => __realtimeMatrix.done(), null, { timeout: 35_000 })
          .catch(error => { failure = error.message.split('\n')[0]; });
        const raw = await page.evaluate(() => __realtimeMatrix.finish());
        const cell = { ...summarize(raw), viewport, failure };
        if (probe) cell.probe = await page.evaluate(async () => {
          await __gpuPassProbe.stop();
          return { rows: __gpuPassProbe.rows.splice(0), errors: __gpuPassProbe.errors.splice(0),
            fences: __gpuPassProbe.fences.splice(0) };
        });
        report.cells.push(cell);
        save();
        console.log(JSON.stringify({ key: cell.key, fps: cell.fps, first: cell.firstLiveMs,
          steady: cell.medianMs, settle: cell.settleMs, exact: Boolean(cell.exact), routes: cell.drawRoutes, failure }));
        assert.ok(raw.inputs > 0 && cell.exact && !cell.fallbacks.length, `Control did not reach an exact GPU picture: ${control.key}`);
        assert.ok(raw.draws.every(draw => draw.transport === 'WebGPU' && draw.edge === cell.exact.requiredEdge),
          `Control presented a lower-resolution or non-GPU frame: ${control.key}`);
        if (zoom !== 'Fit' && sample === exposure) {
          assert.equal(cell.drawRoutes.some(route => route.includes('split Film')), !values.unbounded,
            `Wrong Film route at ${zoom}%`);
        }
        await page.evaluate(async adjustments => {
          if (!await queueEditCommand('set_global_adjustments', { adjustments })) throw Error('Restore grade rejected');
          syncControlsFromState();
        }, start);
        await ready(page, 95_000);
      }
    }
    assert.ok(report.cells.length, 'No gestures matched the filter');
    report.memory = verifyMemory(await page.evaluate(() => __realtimeMatrix.memoryObserver));
    save();
    console.log(JSON.stringify(report.memory));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}

// Preserve pass layout, halo, parameter bindings and compute dispatch. These
// deliberately wrong pixels are a diagnostic of shader work, not a candidate.
async function installFilmAblation(page, ablation) {
  let shader = fs.readFileSync(path.resolve(__dirname, '../../frontend/webgpu-shaders.js'), 'utf8');
  if (ablation.startsWith('grain')) {
    const line = '        develop = grainDevelopment(film.rgb);';
    const at = shader.indexOf(line, shader.indexOf('fn grainFinishComputeMain('));
    assert.ok(at >= 0, 'Grain ablation anchor missing');
    shader = shader.slice(0, at) + `        if (grainAtlasRegion.mode < 3u) {
          textureStore(filmDetailOutput, coordinate, storeFilm(filmAfterGrain(film.rgb, vec3f(0.0))));
          return;
        }
` + shader.slice(at);
  }
  if (ablation === 'grain-halation') {
    const start = shader.indexOf('fn filmAfterHalation(');
    const end = shader.indexOf('fn filmAfterGrain(', start);
    const gate = 'p[${GPU_PARAMS.HALATION_ENABLED}] > 0.5';
    assert.equal(shader.slice(start, end).split(gate).length, 3, 'Halation ablation anchors missing');
    shader = shader.slice(0, start) + shader.slice(start, end).replaceAll(gate,
      gate + ' && p[${GPU_PARAMS.HALATION_AMOUNT}] < 0.0') + shader.slice(end);
  }
  if (ablation === 'bloom-blend') {
    const line = 'if (amount <= 0.0) { return rgb; }';
    const at = shader.indexOf(line, shader.indexOf('fn applyBloom('));
    assert.ok(at >= 0, 'Bloom ablation anchor missing');
    shader = shader.slice(0, at) + 'if (amount >= 0.0) { return rgb; }' + shader.slice(at + line.length);
  }
  await page.route('**/webgpu-shaders.js*', route => route.fulfill({ body: shader, contentType: 'application/javascript' }));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
