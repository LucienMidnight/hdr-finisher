// Heavy-grade zooms and drags, judged by the picture that is visible.
//
//   .venv/bin/python tools/gpu-run-lock.py --label heavy-zoom -- node tests/run-in-electron.js tests/performance/grade-heavy-zoom.js
//     [--input <shared test photo>] [--settings <heavy-grade.json>] [--zooms 30,45,60,80,100] [--output <json>]
//
// --cold-film runs cold Clean Grain, then Deep Clean with three stock changes
// during Fit. --no-cover models an evicted base, --no-film omits the edits,
// and --idle-enable checks zoomed enable and the background Fit instead.
// --reversals replays a short series of magnified zoom-outs and checks the visible resolution.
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
const watch = (page, measureScale = false) => page.evaluate(measureScale => {
  window.heavyFrames = [];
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
      fit: measureScale ? state.zoomMode === 'fit' : undefined,
      cssWidth: measureScale ? activePreviewElement().getBoundingClientRect().width : undefined,
      edge: covers ? state.acceptedPresentation?.processedLongEdge : canvas.hdrWholeFrame?.edge });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}, measureScale);
const frames = page => page.evaluate(() => { const value = window.heavyFrames; window.heavyFrames = null; return value; });
const memory = page => page.evaluate(() => {
  const r = state.gpuPreview, resident = r.resourceMemorySnapshot().resident;
  return { residentMB: Math.round(resident.totalBytes / 1e6), allocatorMB: Math.round(r.gpuAllocator.usedBytes() / 1e6),
    tileBudgetMB: Math.round(r.denoiseTileBudget() / 1e6), denoiseTileMB: Math.round(resident.categories.denoiseTileBytes / 1e6),
    reducedMB: Math.round(r.denoiseGrainReducedBytes() / 1e6), appHeadroomMB: Math.round((r.grainMemorySnapshot().app_headroom_bytes ?? -1) / 1e6),
    gpuBudgetMB: Math.round(r.memoryBudgetBytes() / 1e6), appMB: Math.round((r.grainMemorySample?.totalBytes || 0) / 1e6),
    ceilingMB: Math.round((r.grainMemorySample?.ceilingBytes || 0) / 1e6),
    unavailable: state.previewUnavailableReason, refusal: state.lastGpuDraftRefusal?.reason, refusals: { ...state.gpuDraftRefusals },
    tiled: (({ nativeDenoiseCores, denoiseTileResolves, denoiseTileHits, foregroundTiles, durationMs, coreReconstructedPixels, sourceRoute, workingSetBytes } = {}) => ({
      nativeDenoiseCores, denoiseTileResolves, denoiseTileHits, foregroundTiles, durationMs: Math.round(durationMs), coreReconstructedPixels, sourceRoute, graphMB: Math.round(workingSetBytes / 1e6) }))(r.tiledExecutionMetrics || {}),
    accepted: { edge: state.acceptedPresentation?.processedLongEdge, execution: state.acceptedPresentation?.execution, exact: state.acceptedPresentation?.exact } };
});
const distinct = list => list.filter((frame, i) => i && frame.key !== list[i - 1].key);

async function zoomTo(page, percent, continuous = false) {
  await watch(page);
  const started = await page.evaluate(async ({ percent, continuous }) => {
    const from = state.zoomPercent;
    if (continuous) {
      for (let i = 1; i < 16; i++) {
        queueContinuousZoom(from + (percent - from) * i / 16);
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
    }
    const at = performance.now();
    if (continuous) queueContinuousZoom(percent);
    else if (percent === 'fit') setZoomMode('fit');
    else setCustomZoom(percent);
    return at;
  }, { percent, continuous });
  let failure = null;
  try { await settled(page); } catch (error) { failure = error.message.split('\n')[0]; }
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  const list = await frames(page);
  const sharp = list.find(frame => frame.currentShown && frame.exact && (percent === 'fit' ? Math.abs(frame.zoom - list.at(-1).zoom) < 0.01 && !frame.covers
    : frame.covers && Math.abs(frame.zoom - percent) < 0.01));
  const atScale = continuous ? list : list.filter(frame => Math.abs(frame.zoom - percent) < 0.01);
  return { baseFrames: atScale.filter(frame => !frame.covers).length, firstEdge: atScale[0]?.edge,
    ms: sharp ? Math.round(sharp.at - started) : null, failure,
    stale: list.filter(frame => !frame.currentShown).length, lone: list.filter(frame => frame.lone).length,
    blank: list.filter(frame => frame.blank).length, frames: list.length };
}

async function coldFilm(page, row) {
  await page.evaluate(() => {
    const r = state.gpuPreview, original = r.recordStage;
    window.coldEvents = [];
    r.recordStage = function (name, info, ...rest) {
      if (/^high-iso-(filter-ready|fit-|display-planes)|denoise-grain-reduced-(checkpoint|resumed)/.test(name))
        coldEvents.push({ at: performance.now(), name, ...info });
      return original.call(this, name, info, ...rest);
    };
    setCustomZoom(886);
  });
  await settled(page);
  const elapsed = () => page.evaluate(() => performance.now());
  if (process.argv.includes('--idle-enable')) {
    await page.evaluate(async () => {
      if (state.denoise.enabled) await setDenoiseEnabled(false);
      await commitDenoiseControl('method', 'high_iso');
    });
    const start = await elapsed();
    await page.evaluate(() => setDenoiseEnabled(true));
    await settled(page);
    await row('visible Deep Clean', { ms: Math.round(await elapsed() - start) });
    await page.waitForFunction(() => state.viewerTierStatusEntry?.message?.includes('Deep Clean')
      && viewerState().status === 'ready' && !residentHighIsoZoomFit());
    await page.waitForFunction(() => residentHighIsoZoomFit() && !activeHighIsoFitRefresh('hdr')?.running,
      null, { timeout: 60000 });
    const events = await page.evaluate(() => coldEvents);
    await row('idle Fit ready', { ms: Math.round(await elapsed() - start), events });
    assert.ok(events.some(e => e.name === 'high-iso-fit-planes' && e.background));
    await row('return after idle', await zoomTo(page, 'fit'));
    return;
  }
  const enable = await elapsed();
  await page.evaluate(async () => {
    if (state.denoise.enabled) await setDenoiseEnabled(false);
    await commitDenoiseControl('method', 'clean_grain');
    await setDenoiseEnabled(true);
  });
  await settled(page);
  await row('enable Clean Grain', { ms: Math.round(await elapsed() - enable) });
  // Model eviction of the old whole-picture cover without changing any
  // visible pixels. Require an exact mounted crop before the interruption.
  if (process.argv.includes('--no-cover')) await page.evaluate(() => {
    const canvas = els.previewCanvas;
    if (!canvas.hdrFrameRegion || !sharpPatchCoversViewport(canvas.hdrFrameRegion)
        || canvas.hdrFrameRegion.gradeKey !== currentWholeFrameKey('hdr')) throw Error('No current native cover');
    canvas.hdrWholeFrame = null;
  });
  for (const percent of [869, 582, 869, 582, 43.7]) {
    const step = await zoomTo(page, percent, percent === 582);
    await row('step ' + percent, step);
    assert.ok(step.ms != null, 'No exact picture at ' + percent);
  }
  const deep = await elapsed();
  await page.evaluate(() => commitDenoiseControl('method', 'high_iso'));
  await settled(page);
  await row('switch Deep Clean', { ms: Math.round(await elapsed() - deep) });
  await row('first 49', await zoomTo(page, 49));
  const fit = await page.evaluate(() => {
    const at = performance.now();
    setZoomMode('fit');
    return at;
  });
  // Wait for the whole-sensor stage so each edit lands during Fit assembly.
  await page.waitForFunction(at => coldEvents.some(e => e.at >= at && e.name === 'high-iso-filter-ready')
    || (state.zoomMode === 'fit' && viewerState().status === 'ready' && !pendingCustomZoom()), fit, { timeout: 60000 });
  const edits = await page.evaluate(async change => {
    const events = [];
    const first = performance.now();
    for (const [after, stock] of [[500, 'kodak_portra_400'], [1500, 'kodak_portra_160'], [3000, 'kodak_portra_400']]) {
      await new Promise(resolve => setTimeout(resolve, Math.max(0, first + after - performance.now())));
      if (!change) continue;
      const control = document.querySelector('#film-stock');
      control.value = stock;
      events.push({stock, at: performance.now()});
      control.dispatchEvent(new Event('input', {bubbles: true}));
    }
    return events;
  }, !process.argv.includes('--no-film'));
  await settled(page);
  const end = await elapsed();
  const result = await page.evaluate(() => ({
    method: state.acceptedPresentation.grainRoute?.method, stock: state.adjustments.hdr.film_look.film_stock,
    current: hasValidWholeBase(els.previewCanvas, 'hdr'), fit: state.zoomMode === 'fit', events: coldEvents,
  }));
  await row('Fit with stock selections', { ms: Math.round(end-fit), fromSwitch: Math.round(end-deep),
    lastStockMs: edits.length ? Math.round(end-edits.at(-1).at) : null, edits, ...result });
  assert.equal(result.method, 'high_iso');
  assert.ok(result.current && result.fit, 'Fit did not show the current grade');
  if (edits.length) {
    assert.equal(result.stock, edits.at(-1).stock);
    const afterInput = result.events.filter(e => e.at >= edits[0].at);
    assert.equal(afterInput.filter(e => e.name === 'high-iso-fit-cancelled' && !e.background).length, 0,
      'A stock selection discarded the running foreground Fit');
  }
  const clip = await page.evaluate(() => {
    const box = els.dropzone.getBoundingClientRect();
    return { x: Math.round(box.left + box.width / 2) - 100, y: Math.round(box.top + box.height / 2) - 80,
      width: 200, height: 160 };
  });
  const crop = await page.screenshot({clip});
  for (const percent of [49, 100, 49, 'fit']) {
    const step = await zoomTo(page, percent);
    await row('warm ' + percent, step);
    assert.ok(step.ms != null, 'Missing warm view at ' + percent);
  }
  assert.ok(crop.equals(await page.screenshot({clip})), 'Returning to Fit changed the centre crop');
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

async function filmZoomOut(page) {
  await page.evaluate(() => setZoomMode('fit'));
  await settled(page);
  const initial = await page.evaluate(() => {
    if (!hasValidWholeBase(els.previewCanvas, 'hdr')) throw Error('No current Fit base before zoom and edit');
    const key = els.previewCanvas.hdrWholeFrame.key;
    setCustomZoom(150);
    return key;
  });
  await settled(page);
  await page.evaluate(() => {
    // Hold the optional idle refresh and the requested draw separately so this
    // always exercises the handoff from a current patch over an old picture.
    cancelGeometryUnderlayer();
    const schedule = scheduleGradeUnderlayer, draw = drawResidentGradeUnderlayer;
    scheduleGradeUnderlayer = () => {};
    const gate = new Promise(resolve => { window.releaseFilmBase = resolve; });
    drawResidentGradeUnderlayer = async (...args) => { await gate; return draw(...args); };
    window.restoreFilmBase = () => { scheduleGradeUnderlayer = schedule; drawResidentGradeUnderlayer = draw; };
    commitAdjustmentValue('hdr.film_look.look_strength', 37, { manual: true });
  });
  try {
    await settled(page);
    const start = await page.evaluate(preFilm => {
      const canvas = els.previewCanvas, region = canvas.hdrFrameRegion;
      if (canvas.hdrWholeFrame?.key !== preFilm || hasValidWholeBase(canvas, 'hdr')
        || region?.gradeKey !== currentWholeFrameKey('hdr') || !sharpPatchCoversViewport(region)) {
        throw Error('Film edit did not leave a current sharp patch covering the older complete picture');
      }
      const view = els.dropzone.getBoundingClientRect();
      return { fit: state.fitZoomPercent, zoom: state.zoomPercent, width: activePreviewElement().getBoundingClientRect().width,
        x: view.left + view.width / 2, y: view.top + view.height / 2 };
    }, initial);
    await watch(page, true);
    await page.mouse.move(start.x, start.y);
    await page.mouse.wheel(0, Math.log(start.zoom / (1.3 * start.fit)) / 0.0022);
    await page.waitForFunction(fit => pendingCustomZoom()?.intent.percent > fit, start.fit, { timeout: 6000 });
    await page.mouse.wheel(0, 270); // Cross Fit while the base is still blocked.
    for (let i = 0; i < 8; i++) await page.mouse.wheel(0, 28);
    await page.waitForFunction(() => pendingCustomZoom()?.intent.mode === 'fit', null, { timeout: 6000 }).catch(async error => {
      console.error('Wheel did not reach held Fit:', await page.evaluate(() => ({ zoom: state.zoomPercent,
        fit: state.fitZoomPercent, requested: requestedZoomPercent(), mode: pendingCustomZoom()?.intent.mode,
        stopped: Boolean(wheelFitStop) })));
      throw error;
    });
    await page.evaluate(() => releaseFilmBase());
    await settled(page);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const list = await frames(page);
    const old = list.filter(frame => Math.abs(frame.zoom - start.zoom) < 0.001);
    const atFit = list.filter(frame => frame.fit);
    const result = { startZoom: start.zoom, fitZoom: await page.evaluate(() => state.fitZoomPercent), finalZoom: list.at(-1)?.zoom,
      startEdge: old[0]?.edge, finalEdge: atFit.at(-1)?.edge,
      heldFrames: old.length, fitFrames: atFit.length, frames: list.length,
      stale: list.filter(frame => !frame.currentShown).length,
      lone: list.filter(frame => frame.lone).length, blank: list.filter(frame => frame.blank).length };
    assert.ok(old.length > 0 && atFit.length > 0, JSON.stringify(result));
    assert.equal(old.length + atFit.length, list.length, 'Only the held scale and Fit may be visible');
    assert.equal(result.finalZoom, result.fitZoom);
    assert.ok(old.every(frame => frame.cssWidth === start.width));
    assert.ok(atFit.every(frame => frame.cssWidth === atFit[0].cssWidth), 'Proxy replacement changed the visible Fit scale');
    assert.notEqual(result.startEdge, result.finalEdge, 'The handoff replaced the proxy');
    // getBoundingClientRect reports widths quantized to CSS layout pixels.
    assert.ok(Math.abs(atFit[0].cssWidth - start.width * result.fitZoom / start.zoom) < 1 / 32, 'Fit scale follows the source, not the new proxy');
    return result;
  } finally {
    await page.evaluate(() => { releaseFilmBase(); restoreFilmBase(); });
  }
}

async function zoomedPicker(page) {
  const panel = page.locator('#hsl-global-panel');
  await page.evaluate(() => {
    setZoomMode('fit');
    document.querySelector('[data-group="hsl"]').classList.remove('collapsed');
  });
  await settled(page);
  const photoPoint = () => page.evaluate(() => {
    const photo = activePreviewElement().getBoundingClientRect(), view = els.dropzone.getBoundingClientRect();
    const left = Math.max(photo.left, view.left), top = Math.max(photo.top, view.top);
    return { x: left + (Math.min(photo.right, view.right) - left) * 0.35,
      y: top + (Math.min(photo.bottom, view.bottom) - top) * 0.40 };
  });
  const cursorAt = point => page.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y)).cursor, point);
  const mode = name => panel.getByRole('button', { name, exact: true }).click();
  const pipette = /data:image\/svg\+xml/;
  await mode('Pick');
  assert.match(await cursorAt(await photoPoint()), pipette, 'Fit shows the picker on the photo');
  const mat = await page.evaluate(() => {
    const photo = activePreviewElement().getBoundingClientRect(), view = els.dropzone.getBoundingClientRect();
    return photo.top - view.top > 8 ? { x: photo.left + photo.width / 2, y: (view.top + photo.top) / 2 }
      : { x: (view.left + photo.left) / 2, y: photo.top + photo.height / 2 };
  });
  assert.doesNotMatch(await cursorAt(mat), pipette, 'The surrounding mat does not show the picker');
  await mode('Stop picking');
  await page.evaluate(() => setCustomZoom(150));
  await settled(page);
  await page.waitForFunction(() => els.previewCanvas.parentElement.hasAttribute('data-region')
    && !els.navigationThumb.classList.contains('hidden'));
  const navTitle = page.locator('.navigation-thumb-title');
  const navImage = page.locator('#navigation-thumb-image');
  const center = (box, x = 0.5, y = 0.5) => ({ x: box.x + box.width * x, y: box.y + box.height * y });
  const move = point => page.mouse.move(point.x, point.y, { steps: 5 });
  for (const name of ['Pick', 'Add', 'Subtract']) {
    await mode(name);
    const point = await photoPoint();
    assert.match(await cursorAt(point), pipette, `${name} over the photo while Navigator is shown`);
    assert.equal(await cursorAt(center(await navTitle.boundingBox())), 'grab');
    assert.equal(await cursorAt(center(await navImage.boundingBox())), 'crosshair');
    if (name === 'Subtract') break;
    // The inspector can evict the JSON behind a RAW transfer. Count the
    // actual samples delivered to the picker after its currency checks.
    await page.evaluate(() => {
      const fetchStage = hslFetchStage;
      window.heavySampleCount = null;
      hslFetchStage = async (...args) => {
        hslFetchStage = fetchStage;
        const result = await fetchStage(...args);
        window.heavySampleCount = result?.samples?.length;
        return result;
      };
    });
    const sampled = page.waitForResponse(response => response.url().endsWith('/hsl-sample'));
    if (name === 'Pick') await page.mouse.click(point.x, point.y);
    else {
      await move(point);
      await page.mouse.down();
      await move({ x: point.x + 80, y: point.y });
      assert.ok(await page.evaluate(() => hslUI.stroke?.points.length > 1), 'Dragging collects more than one photo point');
      await page.mouse.up();
    }
    const response = await sampled;
    assert.equal(response.status(), 200);
    await page.waitForFunction(() => !hslUI.panels[0].sampling);
    assert.ok(await page.evaluate(() => window.heavySampleCount) > (name === 'Pick' ? 0 : 1));
  }
  await mode('Stop picking');
  assert.doesNotMatch(await cursorAt(await photoPoint()), pipette);
  const titleBefore = center(await navTitle.boundingBox());
  await move(titleBefore);
  await page.mouse.down();
  await move({ x: titleBefore.x - 24, y: titleBefore.y - 24 });
  await page.mouse.up();
  assert.notDeepEqual(center(await navTitle.boundingBox()), titleBefore, 'Navigator can still be dragged');
  const nav = await navImage.boundingBox();
  await move(center(nav, 0.35));
  await page.mouse.down();
  const navigation = () => page.evaluate(() => ({
    scroll: els.dropzone.scrollLeft, outline: els.navigationThumbViewport.style.left,
    held: Boolean(pendingCustomZoom()?.intent.pan),
    current: els.previewCanvas.hdrFrameRegion?.gradeKey === currentWholeFrameKey('hdr'),
  }));
  const before = await navigation();
  await move(center(nav, 0.72));
  await page.mouse.up();
  const moved = await navigation();
  assert.notEqual(moved.outline, before.outline, 'Navigator tracks the pointer immediately');
  if (moved.held) {
    assert.ok(moved.current, 'Only the current grade may be held while the whole picture catches up');
    assert.equal(moved.scroll, before.scroll);
  } else assert.notEqual(moved.scroll, before.scroll);
  await settled(page);
  assert.notEqual(await page.evaluate(() => els.dropzone.scrollLeft), before.scroll, 'Dragging the overview still pans the photo');
  await page.locator('#grade-mode-local').click();
  for (const tool of ['hue_range', 'luminance_range']) {
    await page.locator(`[data-local-tool="${tool}"]`).click();
    await page.waitForFunction(tool => selectedMaskLeaf()?.type === tool && localGizmoVisible(selectedLocal()), tool);
    const point = await photoPoint();
    assert.match(await cursorAt(point), pipette, `${tool} shows its picker on the regional photo`);
    await move(point);
    await page.mouse.down();
    assert.equal(await page.evaluate(() => state.localPointerGesture?.type), 'luminance_sample');
    await move({ x: point.x + 80, y: point.y });
    assert.ok(await page.evaluate(() => state.localPointerGesture?.points.length > 1));
    await page.mouse.up();
    await page.waitForFunction(() => !state.localPointerGesture);
    await settled(page);
  }
  return { globalModes: 3, localModes: 2, navigatorCursors: 2, navigatorDrags: 2 };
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
    if (!process.argv.includes('--cold-film')) await page.evaluate(async settings => {
      const adjustments = structuredClone(state.adjustments);
      adjustments.hdr = settings.global_adjustments.hdr;
      adjustments.sdr = { ...adjustments.sdr, ...settings.global_adjustments.sdr };
      await queueEditCommand('set_global_adjustments', { adjustments });
      Object.assign(state.denoise.controls, settings.denoise.hdr.controls);
      if (settings.denoise.hdr.enabled) await setDenoiseEnabled(true);
    }, settings);
    await settled(page, 180000);
    await page.waitForTimeout(3000);
    report.source = await page.evaluate(() => state.session.source && { width: state.session.source.width, height: state.session.source.height });
    report.gpuBudgetBytes = await page.evaluate(() => state.gpuPreview.memoryBudgetBytes());
    if (process.platform === 'darwin' && process.arch === 'arm64') {
      assert.ok(report.gpuBudgetBytes <= 2 * 1024 ** 3, `Mac GPU budget exceeds 2 GiB: ${report.gpuBudgetBytes} bytes`);
    }
    const row = async (action, value) => {
      const entry = { action, ...value, memory: await memory(page) };
      report.rows.push(entry);
      fs.writeFileSync(output, JSON.stringify(report, null, 1));
      const { memory: m, ...timing } = entry;
      console.log(JSON.stringify({ ...timing, edge: m.accepted.edge, execution: m.accepted.execution, unavailable: m.unavailable, refusal: m.refusal,
        resident: m.residentMB, tiles: m.denoiseTileMB, reduced: m.reducedMB, budget: m.tileBudgetMB, app: m.appMB, ceiling: m.ceilingMB, headroom: m.appHeadroomMB }));
    };
    await row('opened', {});
    if (process.argv.includes('--cold-film')) {
      await coldFilm(page, row);
    } else if (process.argv.includes('--reversals')) {
      assert.equal(await page.evaluate(() => state.acceptedPresentation?.grainRoute?.method), 'clean_grain');
      // Continuous coverage on short zoom-outs after a native draw.
      for (const zoom of [571.4, 491, 285.8, 222.9, 197.5, 100]) {
        const continuous = [491, 222.9, 197.5].includes(zoom);
        const step = await zoomTo(page, zoom, continuous);
        await row(`step ${zoom}`, step);
        assert.ok(step.ms != null, 'Missing exact view at ' + zoom);
        if (continuous && report.window === '1408x794' && report.photo === 'DSC00264.ARW') {
          assert.equal(step.baseFrames, 0, 'Lost native coverage while zooming out to ' + zoom);
        }
      }
    } else {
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
      await row('Film edit then wheel to Fit', await filmZoomOut(page));
      await row('zoomed photo picker and Navigator', await zoomedPicker(page));
    }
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
