// Run with gpu-run-lock.py and tests/run-in-electron.js from codebase.
// Two curated RAWs by default. --photo limits a run to one of them.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { parseArgs } = require('node:util');
const { chromium } = require('playwright');
const { gesture, matrixSource, settledPictureHash, ZOOMS, RECIPE, releaseSample } = require('./grade-realtime-matrix.js');

const PHOTOS = ['DSC05622.ARW', '_DSC7970.ARW'];
const SLIDERS = [
  ['Luminance', '#denoise-high-iso-luminance', .62, 'highIsoLuminance'],
  ['Color', '#denoise-high-iso-color', .63, 'highIsoColor'],
  ['Grain', '#denoise-high-iso-grain', .38, 'highIsoGrain'],
  ['Shadow Color kept', '#denoise-high-iso-shadow-color', .43, 'highIsoShadowColor'],
  ['Exposure', '#hdr-exposure', .6],
  ['Clarity', '#detail-clarity', 38],
];
const HALO = '#denoise-high-iso-stronger-halo-cleanup';

function installProbe() {
  const probe = window.__highIsoMatrix = { row: null, stages: [], peakBytes: 0, memorySamples: 0 };
  const renderer = state.gpuPreview;
  const original = renderer.recordStage;
  renderer.recordStage = function (stage, detail) {
    if (stage.startsWith('high-iso-')) probe.stages.push({ stage, at: performance.now(), ...detail });
    else if (probe.row && stage === 'tiled-render') {
      const { durationMs, encodeMs, tier, sourceRoute, visibleCount, denoiseTileHits, denoiseTileResolves,
        nativeDenoiseCores, detailGlobalCacheMisses } = detail;
      probe.stages.push({ stage, at: performance.now(), durationMs, encodeMs, tier, sourceRoute,
        visibleCount, denoiseTileHits, denoiseTileResolves, nativeDenoiseCores, detailGlobalCacheMisses });
    }
    if (probe.row && stage !== 'tiled-render' && !stage.startsWith('high-iso-')) {
      const { reason, tier, longEdge, durationMs } = detail || {};
      probe.stages.push({ stage, at: performance.now(), reason, tier, longEdge, durationMs });
    }
    return original.call(this, stage, detail);
  };
  addEventListener('message', event => {
    const bytes = event.data?.value?.totalBytes;
    if (event.origin === location.origin && event.data?.type === 'hdr-memory-pressure' && Number.isFinite(bytes)) {
      probe.peakBytes = Math.max(probe.peakBytes, bytes);
      probe.memorySamples++;
    }
  });
  for (const type of ['pointerdown', 'input', 'pointerup', 'click']) {
    document.addEventListener(type, event => {
      const row = probe.row;
      if (!row?.selector || !(event.target instanceof Element)) return;
      const hit = event.target.closest(row.selector);
      if (row.kind === 'range') {
        if (type === 'pointerdown' && hit && event.isTrusted) row.pointer = event.pointerId;
        if (type === 'input' && hit && row.pointer != null) {
          row.inputs.push(performance.now());
          if (row.selector.startsWith('#denoise-high-iso-')) {
            const runtime = state.denoiseRuntime.hdr;
            (row.inputStates ??= []).push({ status: runtime.status, original: runtime.showOriginal,
              selected: Boolean(liveGradeGrainSelected('hdr')), generation: runtime.generation,
              interacting: state.previewScheduler?.interacting, pending: state.denoiseInputQueue?.running });
          }
        }
        if (type === 'pointerup' && event.isTrusted && row.pointer === event.pointerId) {
          row.release = performance.now();
          row.pointer = null;
        }
      } else if (type === 'click' && hit && event.isTrusted) {
        row.inputs.push(performance.now());
        row.release = row.inputs[0];
      }
    }, true);
  }
  const zoom = () => state.zoomMode === 'fit' ? 'Fit' : String(state.zoomPercent);
  const scroll = () => [els.dropzone.scrollLeft, els.dropzone.scrollTop];
  function evidence() {
    const a = state.acceptedPresentation;
    const canvas = els.previewCanvas, region = canvas.hdrFrameRegion;
    const patch = canvas.hdrSharpDetail?.element || els.previewDenoiseDetail;
    // A draft can cover the screen before the requested quality is ready.
    // Check its mounted pixel identity separately from exact-view coverage.
    const shownKey = region && patch && !patch.hidden && patch.width > 1 && sharpPatchCoversViewport(region)
      ? region.gradeKey : canvas.hdrWholeFrame?.key ?? (canvas.hdrMissingPreviewTiles
        && presentationCoversView('hdr', a) ? a?.gradeKey : null);
    return {
      key: a?.gradeKey, generation: a?.generation, sourceSerial: a?.sourceSerial,
      refusals: { ...state.gpuDraftRefusals }, session: state.session?.session_id, zoom: zoom(), scroll: scroll(), edge: a?.processedLongEdge,
      route: a?.grainRoute, transport: a?.transport, execution: a?.execution,
      tiledSource: a?.execution === 'tiled' ? renderer.tiledExecutionMetrics?.sourceRoute : null,
      exact: a?.exact === true && a?.generation === state.previewGeneration.hdr
        && a?.gradeKey === currentWholeFrameKey('hdr') && a?.lane === 'hdr',
      shown: Boolean(a?.gradeKey && shownKey === a.gradeKey && previewIsVisible()),
      covered: Boolean(a && previewIsVisible() && presentationCoversView('hdr', a)),
      fallback: a?.fallbackReason || a?.reducedNotice || state.previewUnavailableReason || null,
    };
  }
  addEventListener('hdrfinisher:preview-presented', ({ detail }) => {
    const row = probe.row, a = state.acceptedPresentation;
    if (!row?.inputs.length || !a || detail.lane !== 'hdr' || detail.sessionId !== state.session?.session_id
      || a.generation !== detail.generation || a.sourceSerial !== detail.sourceSerial) return;
    const frame = evidence();
    row.frames.push({ ...frame, at: detail.presentedAt });
  });
  probe.start = action => {
    const row = probe.row = { ...action, before: evidence(), stageStart: probe.stages.length, inputs: [], frames: [], release: null,
      loadingDuringDrag: [] };
    if (row.kind === 'range') requestAnimationFrame(function sampleDrag() {
      if (probe.row !== row || row.release !== null) return;
      if (row.inputs.length) {
        const frame = evidence();
        if (frame.key && frame.key !== row.frames.at(-1)?.key) row.frames.push({ ...frame, at: performance.now() });
        const message = (state.previewStatusEntry || state.viewerTierStatusEntry)?.message;
        if (message && /^Loading/i.test(message) && !row.loadingDuringDrag.includes(message)) row.loadingDuringDrag.push(message);
      }
      requestAnimationFrame(sampleDrag);
    });
    if (row.kind === 'view') requestAnimationFrame(function sampleView() {
      if (probe.row !== row) return;
      if (row.release !== null && zoom() === row.zoom) {
        const frame = evidence();
        // Returning to a resident Fit can adopt a mounted picture without
        // submitting a GPU draw, so no preview-presented event is expected.
        if (frame.exact && frame.covered && frame.transport === 'WebGPU' && frame.route?.method === row.method
            && viewerState().status === 'ready') {
          row.frames.push({ ...frame, at: performance.now(), observation: 'view at refresh' });
          return;
        }
      }
      requestAnimationFrame(sampleView);
    });
  };
  probe.mark = () => { probe.row.release = performance.now(); probe.row.inputs.push(probe.row.release); };
  probe.done = action => {
    const a = evidence();
    const latest = probe.row?.frames.find(f => f.exact && f.covered && f.generation === a.generation
      && f.sourceSerial === a.sourceSerial && f.zoom === a.zoom && f.scroll.every((value, i) => value === a.scroll[i]));
    const error = state.denoiseRuntime.hdr?.error;
    if (action.method && error) throw Error(error);
    if (!(a.exact && a.covered && a.transport === 'WebGPU' && !a.fallback && a.zoom === action.zoom
        && viewerState().status === 'ready' && previewIdleNow() && !state.gradeOpen
        && !state.denoiseInputQueue?.running && !state.globalEditSyncPending)) return false;
    if (action.method && (a.route?.method !== action.method || a.route?.route !== 'gpu')) return false;
    if (!action.method && state.denoise.enabled) return false;
    if (action.halo !== undefined && (state.denoise.controls.high_iso_stronger_halo_cleanup !== action.halo
      || state.gpuPreview.denoiseSourceSelector?.controls?.highIsoStrongerHaloCleanup !== action.halo)) return false;
    if (action.kind === 'pan' && a.scroll[0] === probe.row.before.scroll[0]) return false;
    if (action.kind === 'range' && a.key === probe.row.before.key) return false;
    if (!latest || probe.row.release === null) return false;
    probe.row.final = { ...a, visibleAt: latest.at, readyAt: performance.now() };
    return true;
  };
  probe.finish = () => {
    const { stageStart, ...row } = probe.row;
    probe.row = null;
    const transfers = performance.getEntriesByType('resource')
      .filter(e => e.responseEnd >= row.inputs[0] && e.duration > 100)
      .map(e => ({ path: new URL(e.name).pathname, start: e.startTime, duration: e.duration }));
    return { ...row, transfers, stages: probe.stages.slice(stageStart), last: evidence() };
  };
}

function summarize(row) {
  const { inputs, frames, release, before, final } = row;
  const first = inputs[0];
  const value = frame => row.denoiseControl && frame.key
    ? JSON.parse(frame.key).find(part => part?.method === 'high_iso')?.[row.denoiseControl] : frame.key;
  const beforeValue = value(before);
  const visible = frames.filter(f => (f.shown || f.covered) && (!row.method || f.route?.method === row.method)
    && (row.kind !== 'range' || (value(f) != null && value(f) !== beforeValue)));
  const live = visible.filter(f => f.at >= first && f.at <= release);
  const changed = live.filter((f, i) => !i || value(f) !== value(live[i - 1]) || f.edge !== live[i - 1].edge).length;
  const duration = release - first;
  const elapsed = (end, start) => Number.isFinite(end) && Number.isFinite(start)
    ? Math.round(Math.max(0, end - start) * 10) / 10 : null;
  return { ...row, firstPictureMs: elapsed(visible[0]?.at, first), gestureMs: elapsed(release, first),
    settleMs: elapsed(final?.visibleAt, release), readyMs: elapsed(final?.readyAt, release),
    actionToPictureMs: elapsed(final?.visibleAt, first), livePictures: row.kind === 'range' ? changed : null,
    liveFps: row.kind === 'range' && duration > 0 ? Math.round(changed * 10000 / duration) / 10 : null };
}

async function reveal(page, selector) {
  const target = page.locator(selector);
  const group = target.locator('xpath=ancestor::section[contains(@class,"control-group")][1]');
  if (await group.count() && await group.locator('.group-toggle').getAttribute('aria-expanded') === 'false')
    await group.locator('.group-toggle').click();
  await target.scrollIntoViewIfNeeded();
  return target;
}

async function main() {
  assert.ok(global.HDRFinisherElectronTestHarness, 'Run with tests/run-in-electron.js under the shared GPU lock');
  const { values } = parseArgs({ options: {
    output: { type: 'string', default: 'output/performance/high-iso-matrix.json' },
    photo: { type: 'string' }, geometry: { type: 'boolean' }, neighbourhood: { type: 'boolean' }, 'guide-samples': { type: 'boolean' },
    zooms: { type: 'string', default: [...ZOOMS, '165'].join(',') },
    filter: { type: 'string' }, 'settled-hash': { type: 'boolean' },
  } });
  assert.ok(!values.photo || PHOTOS.includes(values.photo), 'Choose a curated matrix photo');
  const zooms = values.zooms.split(',');
  assert.ok(zooms.every(zoom => [...ZOOMS, '165'].includes(zoom)), 'Choose zooms from Fit,74,100,124.1,165');
  const filter = new RegExp(values.filter ?? '.');
  assert.ok(SLIDERS.some(([label]) => filter.test(label)), 'No matching slider');
  const fixtures = (values.photo ? [values.photo] : PHOTOS).map(name => ({ name, ...matrixSource(name) }));
  const output = path.resolve(values.output);
  const report = { schema: 1, date: new Date().toISOString(), revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    machine: { platform: process.platform, chip: os.cpus()[0].model.trim(), ramGiB: os.totalmem() / 2**30 },
    protocol: 'HDR Grade, Lensfun Auto, no sidecar, collapsed scopes. Cold first Deep Clean enable after normal Fit. Trusted 60-step/25 ms pointer drags; changed WebGPU pictures observed at refresh. One DOM scroll step at 100%.',
    photos: [], errors: [] };
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const save = () => fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  const browser = await chromium.launch();
  let page;
  try {
    page = await browser.newPage();
    page.on('pageerror', e => report.errors.push(e.message));
    await page.goto(process.env.HDR_FINISHER_URL, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => state.gpuPreview?.available);
    Object.assign(report.machine, await page.evaluate(() => ({ window: [outerWidth, outerHeight], dpr: devicePixelRatio,
      gpuBudgetBytes: state.gpuPreview.memoryBudgetBytes() })));
    if (process.platform === 'darwin') assert.deepEqual(report.machine.window, [1408, 794]);
    await page.evaluate(() => { state.appPreferences.gradeAutosave = false; });
    await page.evaluate(installProbe);

    for (const { name, copy, photoHash } of fixtures) {
      const photo = { name, photoHash, rows: [] };
      report.photos.push(photo);
      async function run(action, act) {
        const spec = { method: 'high_iso', zoom: 'Fit', ...action };
        await page.evaluate(spec => __highIsoMatrix.start(spec), spec);
        let completed = false;
        try {
          await act();
          await page.waitForFunction(spec => __highIsoMatrix.done(spec), spec, { timeout: 75_000 });
          completed = true;
        } finally {
          const result = summarize(await page.evaluate(() => __highIsoMatrix.finish()));
          if (completed && values['settled-hash'] && Number(spec.zoom) >= 100 && spec.kind === 'range'
              && spec.selector?.startsWith('#denoise-high-iso-')) {
            result.settledPicture = await settledPictureHash(page);
          }
          if (completed && values['guide-samples'] && spec.method && spec.zoom === 'Fit') {
            result.capture = await releaseSample(page, path.dirname(output), path.basename(output), name + '-' + photo.rows.length);
          }
          photo.rows.push(result);
          const { settleMs, liveFps, readyMs, actionToPictureMs, last } = result;
          console.log(JSON.stringify({ name, action: spec.name, zoom: spec.zoom, settleMs, liveFps,
            readyMs, actionToPictureMs, route: last.route, exact: last.exact, covered: last.covered }));
          save();
        }
      }
      await run({ name: 'Open ungraded RAW to Fit', method: null }, () => page.evaluate(async file => {
        const grant = await desktop.grantSourcePath(file);
        __highIsoMatrix.mark();
        await openStagedDesktopSource({ ...grant, rawImportSettings: { lens: { mode: 'auto' } } });
        activateWorkflowTab('grade');
      }, copy));
      photo.source = await page.evaluate(() => ({ width: state.session.source.width, height: state.session.source.height,
        lens: state.editDocument?.source?.raw_import_settings?.lens }));
      if (await page.evaluate(() => !state.dockCollapsed)) await page.locator('#dock-collapse').click();
      if (values.neighbourhood) {
        photo.neighbourhood = { hsl: RECIPE.hsl, detail: RECIPE.detail, bloom: 45 };
        await run({ name: 'Apply HSL, detail and Bloom', method: null }, () => page.evaluate(async look => {
          const adjustments = structuredClone(state.adjustments);
          const g = adjustments.hdr;
          g.hsl_section_enabled = g.detail_section_enabled = g.bloom_section_enabled = true;
          Object.assign(g.hsl.channels.find(c => c.id === 'red').recipe, look.hsl);
          Object.assign(g.detail, look.detail);
          g.bloom.amount = look.bloom;
          __highIsoMatrix.mark();
          if (!await queueEditCommand('set_global_adjustments', { adjustments })) throw Error('Look rejected');
          syncControlsFromState();
        }, photo.neighbourhood));
        assert.ok(await page.evaluate(() => state.adjustments.hdr.bloom.amount === 45
          && state.adjustments.hdr.detail.texture_amount === 25
          && state.adjustments.hdr.hsl.channels.find(c => c.id === 'red').recipe.edge_feather === 48));
      }
      await (await reveal(page, '#denoise-method')).selectOption('high_iso');
      assert.equal(await page.locator('#denoise-bypass').getAttribute('aria-pressed'), 'false');

      const click = (name, selector, fields) => run({ name, selector, kind: 'click', ...fields },
        () => page.locator(selector).click());
      await click('Cold High ISO enable to Fit', '#denoise-bypass');
      if (values.geometry) {
        photo.geometry = { perspective_horizontal:12, perspective_vertical:-7, perspective_rotate:2,
          crop:{ x:.08, y:.13, width:.76, height:.74 } };
        await run({ name:'Perspective and crop', kind:'view' }, () => page.evaluate(async geometry => {
          openPerspectiveMode();
          Object.assign(state.adjustments.shared.geometry,geometry);
          await renderPerspectiveDraftPreview();
          __highIsoMatrix.mark();
          if (!await commitPerspectiveMode()) throw Error('Perspective Apply failed');
        },photo.geometry));
        assert.equal(await page.evaluate(() => state.perspectivePhase), 'applied');
      }
      for (const [index, zoom] of zooms.entries()) {
        if (zoom === '100') {
          await click('Zoom to 100%', '#zoom-actual', { zoom });
          await run({ name: 'Pan at 100%', kind: 'pan', zoom }, () => page.evaluate(() => {
            const pane = els.dropzone;
            __highIsoMatrix.mark();
            pane.scrollLeft += pane.scrollLeft > 560 ? -560 : 560;
          }));
        } else if (zoom !== 'Fit') {
          await run({ name: `Zoom to ${zoom}%`, kind: 'view', zoom }, () => page.evaluate(zoom => {
            __highIsoMatrix.mark();
            setCustomZoom(Number(zoom));
          }, zoom));
        } else if (index > 0) {
          await click('Return to Fit', '#zoom-fit', { kind: 'view' });
        }
        for (const [label, selector, target, denoiseControl] of SLIDERS.filter(([label]) => filter.test(label))) {
          const slider = await reveal(page, selector), value = Number(await slider.inputValue());
          assert.ok(await slider.isEnabled(), selector);
          // The side panel can finish changing the Fit rectangle between
          // Apply and the next input. Keep both observations, before edits.
          if (values['guide-samples'] && values.geometry && !photo.beforeFirstDrag && zoom === 'Fit') {
            photo.beforeFirstDrag = await releaseSample(page, path.dirname(output), path.basename(output), name + '-before-drag');
          }
          const zoomTarget = zoom === '100' ? (label === 'Clarity' ? 12 : target * .5)
            : zoom === '74' || zoom === '165' ? target * .75 : target;
          const next = Math.abs(value - zoomTarget) < Math.abs(target) * .05 ? target * .4 : zoomTarget;
          await run({ name: label, selector, kind: 'range', zoom, denoiseControl }, () =>
            gesture(page, slider, { id: selector, type: 'range', target: next }));
          assert.notEqual(Number(await slider.inputValue()), value, selector);
        }
      }
      if (zooms.at(-1) !== 'Fit') await click('Return to Fit', '#zoom-fit', { kind: 'view' });
      await reveal(page, HALO);
      await click('Stronger light-halo cleanup on', HALO, { halo: true });
      await click('Stronger light-halo cleanup off', HALO, { halo: false });
    }
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.photos.flatMap(photo => photo.rows.filter(row => row.kind === 'range'
      && row.selector.startsWith('#denoise-high-iso-') && (!row.livePictures || row.loadingDuringDrag.length))
      .map(row => [photo.name, row.zoom, row.name, row.livePictures, row.loadingDuringDrag])), [],
    'Deep Clean sliders must draw during the gesture without a loading message');
    report.complete = true;
  } catch (error) {
    report.errors.push(error.stack ?? String(error));
    throw error;
  } finally {
    try {
      report.memory = await page?.evaluate(() => ({ peakBytes: __highIsoMatrix.peakBytes,
        samples: __highIsoMatrix.memorySamples }));
    } catch { /* startup failures have no renderer census */ }
    save();
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
