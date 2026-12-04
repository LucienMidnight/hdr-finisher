// Optional saved-grade Exposure replay. See tests/performance/README.md.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { chromium } = require('playwright');
const { ZOOMS, matrixSource, openAndAuthor, position, prepare, gesture, ready, exposure, filmGrain } = require('./grade-realtime-matrix.js');
const { LOCAL_RECIPE, readSteveRecipe, openSteve, setUnboundedPeakFit, verifyMemory } = require('./grade-peak-fit-common.cjs');
const { installOpenMemoryObserver } = require('./grade-realtime-observe.cjs');
const { summarize } = require('./grade-realtime-report.cjs');

async function main() {
  const { values } = parseArgs({ options: {
    recipe: { type: 'string', default: LOCAL_RECIPE }, matrix: { type: 'boolean' },
    repeat: { type: 'string', default: '2' }, unbounded: { type: 'boolean' }, grain: { type: 'boolean' },
    hsl: { type: 'boolean' }, 'hsl-feather': { type: 'boolean' }, texture: { type: 'boolean' },
    clarity: { type: 'boolean' }, 'clarity-probe': { type: 'boolean' }, 'clarity-off': { type: 'boolean' },
    output: { type: 'string', default: 'output/peakfit-speed.json' },
  } });
  const recipe = values.matrix ? null : readSteveRecipe(values.recipe);
  if (!values.matrix && !recipe) {
    console.log(`SKIP: local Steve Peak Fit recipe is absent (${values.recipe})`);
    await global.HDRFinisherElectronTestHarness?.close();
    return;
  }
  assert.ok(global.HDRFinisherElectronTestHarness, 'Run through tests/run-in-electron.js');
  const repeat = Number(values.repeat);
  assert.ok(Number.isInteger(repeat) && repeat > 0, 'Repeat must be a positive integer');
  const { copy, photoHash } = matrixSource();
  const report = { scenario: values.matrix ? 'matrix-peak-fit' : 'steve-DSC05622',
    route: values.unbounded ? 'unbounded reference' : 'bounded', photoHash, cells: [] };
  fs.mkdirSync(path.dirname(values.output), { recursive: true });
  const save = () => fs.writeFileSync(values.output, JSON.stringify(report, null, 2));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(installOpenMemoryObserver);
    if (values['clarity-probe']) await page.addInitScript(require('./gpu-pass-probe.cjs').installGpuPassProbe);
    await page.goto(process.env.HDR_FINISHER_URL, { waitUntil: 'networkidle' });
    if (values.unbounded) await page.evaluate(setUnboundedPeakFit, true);
    if (recipe) await openSteve(page, copy, photoHash, recipe);
    else {
      await openAndAuthor(page, copy, false, true);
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
    const start = await page.evaluate(() => ({ hsl: structuredClone(state.adjustments.hdr.hsl), exposure: state.adjustments.hdr.exposure,
      grainAmount: state.adjustments.hdr.film_look.grain_amount, textureAmount: state.adjustments.hdr.detail.texture_amount,
      clarityAmount: state.adjustments.hdr.detail.clarity_amount }));
    const controls = [exposure];
    if (values.grain) controls.push(filmGrain);
    if (values.texture) controls.push({ id: 'texture', name: 'Texture', selector: '#detail-texture',
      target: 48, group: 'global', type: 'range' });
    if (values.clarity) controls.push({ id: 'clarity', name: 'Clarity', selector: '#detail-clarity',
      // The stored grade is +42. A run to +48 only emits six input events,
      // which caps the measured rate before the renderer even starts work.
      target: start.clarityAmount > 0 ? -48 : 48, group: 'global', type: 'range' });
    if (values.hsl) for (const [key, name, target] of [['saturation', 'Saturation', 68], ['hue', 'Hue', 64]]) {
      controls.push({ id: 'hsl-' + key, name: 'HSL ' + name,
        selector: '#hsl-global-panel [data-hsl-key="' + key + '"]', target, group: 'global', type: 'range' });
    }
    if (values['hsl-feather']) controls.push({ id: 'hsl-feather', name: 'HSL Feather',
      selector: '#hsl-global-panel [data-hsl-key="edge_feather"]', target: 59, group: 'global', type: 'range' });
    for (const zoom of ZOOMS) {
      const viewport = await position(page, zoom, 'collapsed');
      for (const sample of controls) for (let take = 1; take <= repeat; take++) {
        const control = { ...sample, zoom, scopes: 'collapsed', key: `${zoom}/${sample.id}/${take}` };
        const locator = await prepare(page, control);
        await locator.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }));
        await page.evaluate(control => __realtimeMatrix.start(control), control);
        if (values['clarity-probe']) await page.evaluate(() => __gpuPassProbe.start());
        await gesture(page, locator, control);
        let failure;
        await page.waitForFunction(() => __realtimeMatrix.done(), null, { timeout: 35_000 })
          .catch(error => { failure = error.message.split('\n')[0]; });
        const raw = await page.evaluate(() => __realtimeMatrix.finish());
        const cell = { ...summarize(raw), viewport, failure };
        if (values['clarity-probe']) cell.probe = await page.evaluate(async () => {
          await __gpuPassProbe.stop();
          return { rows: __gpuPassProbe.rows.splice(0), errors: __gpuPassProbe.errors.splice(0) };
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
        await page.evaluate(async ({ exposure, grainAmount, textureAmount, clarityAmount, hsl }) => {
          const adjustments = structuredClone(state.adjustments);
          adjustments.hdr.exposure = exposure;
          if (hsl) adjustments.hdr.hsl = hsl;
          adjustments.hdr.film_look.grain_amount = grainAmount;
          adjustments.hdr.detail.texture_amount = textureAmount;
          adjustments.hdr.detail.clarity_amount = clarityAmount;
          if (!await queueEditCommand('set_global_adjustments', { adjustments })) throw Error('Restore grade rejected');
          syncControlsFromState();
        }, start);
        await ready(page, 95_000);
      }
    }
    report.memory = verifyMemory(await page.evaluate(() => __realtimeMatrix.memoryObserver));
    save();
    console.log(JSON.stringify(report.memory));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
