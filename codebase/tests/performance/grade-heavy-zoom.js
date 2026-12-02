// Heavy-grade zooms and drags, judged by the picture that is visible.
//
//   .venv/bin/python tools/gpu-run-lock.py --label heavy-zoom -- node tests/run-in-electron.js tests/performance/grade-heavy-zoom.js
//     [--input <shared test photo>] [--settings <heavy-grade.json>] [--zooms 30,45,60,80,100] [--output <json>]
//
// Every animation frame names the canvas on screen and the grade generation it
// was drawn for. A slow accepted render hidden behind an old patch counts as slow.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { machineSettings } = require('../../tools/lib/platform.cjs');
const { photosPath } = require('../helpers/photos-root.cjs');

const option = (name, fallback) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback;
const photoFolder = machineSettings().sharedTestPhotos;
const input = path.resolve(option('--input', path.join(photoFolder, 'DSC00264.ARW')));
const settings = JSON.parse(fs.readFileSync(path.resolve(option('--settings',
  path.join(__dirname, '../../../docs/technical/audits/2026-11-29-pc/heavy-grade.json'))), 'utf8'));
const output = path.resolve(option('--output', 'output/performance/heavy-zoom.json'));
const zooms = option('--zooms', '30,45,60,80,100').split(',').map(Number);
const report = { photo: path.basename(input), window: machineSettings().windowSize, rows: [], errors: [] };

async function settled(page, timeout = 60000) {
  await page.waitForFunction(() => state.acceptedPresentation?.generation === state.previewGeneration.hdr
    && !state.zoomRefinementTimer && !state.zoomRefinementInFlight && !state.gpuDraftInFlight
    && !pendingCustomZoom() && (state.previewUnavailableReason || (viewerState().status === 'ready'
    && state.acceptedPresentation.exact)), null, { timeout });
}

// What is on screen: a sharp patch that covers the view, the whole base, or neither.
const watch = page => page.evaluate(() => {
  window.heavyFrames = [];
  const drawn = new WeakMap();
  const whole = () => els.previewCanvas.hdrWholeFrame?.key;
  const tick = at => {
    if (!window.heavyFrames) return;
    const canvas = els.previewCanvas, region = canvas.hdrFrameRegion;
    const detail = canvas.hdrSharpDetail?.element || els.previewDenoiseDetail;
    const shown = Boolean(region) && !detail.hidden && detail.width > 1;
    const covers = shown && sharpPatchCoversViewport(region);
    const current = currentWholeFrameKey('hdr');
    const visibleKey = covers ? region.gradeKey : whole();
    window.heavyFrames.push({ at, covers, lone: shown && !covers && !hasValidWholeBase(canvas, 'hdr'),
      blank: !previewIsVisible() || (!covers && canvas.width <= 1), key: visibleKey, currentShown: visibleKey === current,
      exact: Boolean(state.acceptedPresentation?.exact) && state.acceptedPresentation.processedLongEdge === requiredProcessingLongEdge(),
      zoom: state.zoomMode === 'fit' ? state.fitZoomPercent : state.zoomPercent,
      edge: covers ? state.acceptedPresentation?.processedLongEdge : canvas.hdrWholeFrame?.edge });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
const frames = page => page.evaluate(() => { const value = window.heavyFrames; window.heavyFrames = null; return value; });
const memory = page => page.evaluate(() => {
  const r = state.gpuPreview, resident = r.resourceMemorySnapshot().resident;
  return { residentMB: Math.round(resident.totalBytes / 1e6), allocatorMB: Math.round(r.gpuAllocator.usedBytes() / 1e6),
    tileBudgetMB: Math.round(r.denoiseTileBudget() / 1e6), denoiseTileMB: Math.round(resident.categories.denoiseTileBytes / 1e6),
    reducedMB: Math.round(r.fineGrainReducedBytes() / 1e6), appHeadroomMB: Math.round((r.grainMemorySnapshot().app_headroom_bytes ?? -1) / 1e6),
    gpuBudgetMB: Math.round(r.memoryBudgetBytes() / 1e6), appMB: Math.round((r.grainMemorySample?.totalBytes || 0) / 1e6),
    ceilingMB: Math.round((r.grainMemorySample?.ceilingBytes || 0) / 1e6),
    unavailable: state.previewUnavailableReason, refusal: state.lastGpuDraftRefusal?.reason, refusals: { ...state.gpuDraftRefusals },
    tiled: (({ nativeDenoiseCores, denoiseTileResolves, denoiseTileHits, foregroundTiles, durationMs, coreReconstructedPixels, sourceRoute, workingSetBytes } = {}) => ({
      nativeDenoiseCores, denoiseTileResolves, denoiseTileHits, foregroundTiles, durationMs: Math.round(durationMs), coreReconstructedPixels, sourceRoute, graphMB: Math.round(workingSetBytes / 1e6) }))(r.tiledExecutionMetrics || {}),
    accepted: { edge: state.acceptedPresentation?.processedLongEdge, execution: state.acceptedPresentation?.execution, exact: state.acceptedPresentation?.exact } };
});
const distinct = list => list.filter((frame, i) => i && frame.key !== list[i - 1].key);

async function zoomTo(page, percent) {
  await watch(page);
  const started = await page.evaluate(percent => {
    const at = performance.now();
    if (percent === 'fit') setZoomMode('fit'); else setCustomZoom(percent);
    return at;
  }, percent);
  let failure = null;
  try { await settled(page); } catch (error) { failure = error.message.split('\n')[0]; }
  const list = await frames(page);
  const sharp = list.find(frame => frame.currentShown && frame.exact && (percent === 'fit' ? Math.abs(frame.zoom - list.at(-1).zoom) < 0.01 && !frame.covers
    : frame.covers && Math.abs(frame.zoom - percent) < 0.01));
  return { ms: sharp ? Math.round(sharp.at - started) : null, failure,
    stale: list.filter(frame => !frame.currentShown).length, lone: list.filter(frame => frame.lone).length,
    blank: list.filter(frame => frame.blank).length, frames: list.length };
}

async function drag(page, seconds = 3) {
  await watch(page);
  // Real pointer input: synthetic events never start the app's drag.
  const control = page.locator('#hdr-exposure');
  await control.scrollIntoViewIfNeeded();
  const box = await control.boundingBox();
  const y = box.y + box.height / 2;
  const x = value => box.x + box.width * value;
  await page.mouse.move(x(0.5), y);
  const result = { started: await page.evaluate(() => performance.now()), steps: 0 };
  await page.mouse.down();
  const start = Date.now();
  while (Date.now() - start < seconds * 1000) {
    await page.mouse.move(x(0.5 + 0.05 * Math.sin((Date.now() - start) / 400)), y);
    result.steps++;
    await page.waitForTimeout(12);
  }
  await page.mouse.up();
  result.released = await page.evaluate(() => performance.now());
  let failure = null;
  try { await settled(page); } catch (error) { failure = error.message.split('\n')[0]; }
  const list = await frames(page);
  const during = distinct(list).filter(frame => frame.at <= result.released);
  const gaps = during.slice(1).map((frame, i) => frame.at - during[i].at);
  return { steps: result.steps, failure, picturesPerSecond: Math.round(10 * during.length / seconds) / 10,
    firstMs: during[0] ? Math.round(during[0].at - result.started) : null,
    worstGapMs: gaps.length ? Math.round(Math.max(...gaps)) : null,
    settleMs: Math.round((list.find(frame => frame.at > result.released && frame.currentShown)?.at ?? NaN) - result.released),
    lone: list.filter(frame => frame.lone).length, blank: list.filter(frame => frame.blank).length };
}

(async () => {
  const relative = path.relative(photoFolder, input);
  assert.ok(!relative.startsWith('..') && !path.isAbsolute(relative), 'Use only a shared test photo, never an original');
  if (!fs.existsSync(input)) fs.copyFileSync(photosPath(`D:/Photos/HDR Test Images/${path.basename(input)}`), input);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  let folder;
  try {
    folder = fs.mkdtempSync(path.join(photoFolder, 'test-heavy-zoom-'));
    const photo = path.join(folder, path.basename(input));
    try { fs.linkSync(input, photo); } catch { fs.copyFileSync(input, photo); }  // exFAT has no links
    page.on('pageerror', error => report.errors.push(error.message));
    await page.addInitScript(() => {
      window.heavyMemory = { peak: 0, count: 0 };
      window.addEventListener('message', event => {
        const bytes = event.data?.value?.totalBytes;
        if (event.origin !== location.origin || event.data?.type !== 'hdr-memory-pressure' || !Number.isFinite(bytes)) return;
        heavyMemory.peak = Math.max(heavyMemory.peak, bytes);
        heavyMemory.count++;
      });
    });
    await page.goto(process.env.HDR_FINISHER_URL, { waitUntil: 'networkidle' });
    await page.evaluate(() => { state.appPreferences.gradeAutosave = false; });
    await page.evaluate(async photo => {
      await openDesktopSelection({ kind: 'source', ...await desktop.grantSourcePath(photo) });
      activateWorkflowTab('grade');
      document.querySelector('[data-group="hdr-tone"]').classList.remove('collapsed');
    }, photo);
    await settled(page, 180000);
    await page.evaluate(async settings => {
      const adjustments = structuredClone(state.adjustments);
      adjustments.hdr = settings.global_adjustments.hdr;
      adjustments.sdr = { ...adjustments.sdr, ...settings.global_adjustments.sdr };
      await queueEditCommand('set_global_adjustments', { adjustments });
      Object.assign(state.denoise.hdr.controls, settings.denoise.hdr.controls);
      if (settings.denoise.hdr.enabled) await setDenoiseEnabled(true);
    }, settings);
    await settled(page, 180000);
    await page.waitForTimeout(3000);
    report.source = await page.evaluate(() => state.session.source && { width: state.session.source.width, height: state.session.source.height });
    const row = async (action, value) => {
      const entry = { action, ...value, memory: await memory(page) };
      report.rows.push(entry);
      fs.writeFileSync(output, JSON.stringify(report, null, 1));
      const { memory: m, ...timing } = entry;
      console.log(JSON.stringify({ ...timing, edge: m.accepted.edge, execution: m.accepted.execution, unavailable: m.unavailable, refusal: m.refusal,
        resident: m.residentMB, tiles: m.denoiseTileMB, reduced: m.reducedMB, budget: m.tileBudgetMB, app: m.appMB, ceiling: m.ceilingMB, headroom: m.appHeadroomMB }));
    };
    await row('opened', {});
    await row('fit drag', await drag(page));
    for (const zoom of zooms) {
      await row(`zoom ${zoom}`, await zoomTo(page, zoom));
      await row(`drag ${zoom}`, await drag(page));
      if (zoom >= 80) {
        await watch(page);
        await page.evaluate(() => { els.dropzone.scrollLeft += els.dropzone.clientWidth * 1.2; });
        await page.waitForTimeout(100);
        let failure = null;
        try { await settled(page); } catch (error) { failure = error.message.split('\n')[0]; }
        const list = await frames(page);
        await row(`pan ${zoom}`, { failure, lone: list.filter(frame => frame.lone).length, blank: list.filter(frame => frame.blank).length });
      }
      await row(`fit after ${zoom}`, await zoomTo(page, 'fit'));
      await page.waitForTimeout(800);
    }
    for (const zoom of zooms) await row(`step ${zoom}`, await zoomTo(page, zoom));
    await row('last drag', await drag(page));
    report.memory = await page.evaluate(() => heavyMemory);
    console.log(JSON.stringify({ appMemory: report.memory }));
    if (process.platform === 'darwin' && process.arch === 'arm64') {
      assert.ok(report.memory.count > 0, 'No app footprint samples');
      assert.ok(report.memory.peak <= 4e9, `Mac app footprint exceeds 4 GB: ${report.memory.peak} bytes`);
    }
    const problems = report.rows.filter(entry => entry.lone || entry.blank || entry.stale || entry.failure || entry.memory.unavailable || entry.picturesPerSecond === 0);
    assert.deepEqual(report.errors, []);
    assert.deepEqual(problems.map(entry => [entry.action, entry.lone, entry.blank, entry.stale, entry.failure, entry.memory.unavailable, entry.picturesPerSecond]), []);
  } finally {
    fs.writeFileSync(output, JSON.stringify(report, null, 1));
    await browser.close();
    if (folder) fs.rmSync(folder, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
