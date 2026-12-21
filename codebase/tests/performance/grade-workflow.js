'use strict';

// V1-114. Run once under gpu-run-lock.py with tests/run-in-electron.js.
// Preserve the grade, device, cache contents and first-use timings throughout.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright');
const { pythonExecutable } = require('../../tools/lib/platform.cjs');
const { CONTROLS, matrixSource, openAndAuthor, position, prepare, gesture, ready } = require('./grade-realtime-matrix.js');
const { installOpenMemoryObserver } = require('./grade-realtime-observe.cjs');
const { summarize } = require('./grade-realtime-report.cjs');

function installNavigation() {
  performance.setResourceTimingBufferSize(5000);
  const lab = window.__realtimeMatrix;
  const view = () => {
    const pane = els.dropzone;
    return { zoom: state.zoomMode === 'fit' ? 'Fit' : state.zoomPercent,
      x: pane.scrollLeft, y: pane.scrollTop, width: activePreviewElement()?.getBoundingClientRect().width };
  };
  const sample = () => {
    const e = lab.evidence(), canvas = els.previewCanvas;
    const current = !!e.coverage && e.visibleKey === e.key;
    const edge = e.coverage === 'viewport patch' ? canvas.hdrFrameRegion.processingEdge
      : e.coverage === 'whole GPU base' ? canvas.hdrWholeFrame.edge : e.edge;
    const sharp = current && edge === e.requiredEdge && e.exact && e.acceptedKey === e.key
      && e.generation === e.wantedGeneration && presentationCoversView('hdr', state.acceptedPresentation);
    return { at: e.at, ...view(), current, sharp, edge, coverage: e.coverage,
      generation: e.generation, pending: e.pending, ready: e.viewer === 'ready', transport: e.transport, fallback: e.fallback };
  };
  lab.arm = kind => { lab.nav = { kind, from: view(), frames: [], events: [] }; };
  for (const type of ['wheel', 'click', 'pointerdown', 'pointermove', 'pointerup']) {
    document.addEventListener(type, event => {
      const nav = lab.nav;
      if (!nav || !event.isTrusted) return;
      const match = nav.kind === 'pan' ? type.startsWith('pointer') && event.target.closest('#navigation-thumb')
          && (type !== 'pointermove' || event.buttons === 1)
        : nav.kind === 'zoom' ? type === 'wheel' || type === 'click' && event.target.closest('#zoom-actual')
        : type === 'click' && event.target.closest('#zoom-fit');
      if (!match) return;
      nav.events.push({ type, at: performance.now() });
      if (nav.events.length === 1) {
        nav.readyAtInput = lab.ready();
        requestAnimationFrame(function tick() {
          if (lab.nav !== nav) return;
          nav.frames.push(sample());
          requestAnimationFrame(tick);
        });
      }
    }, true);
  }
  // Observe compact Clean Grain preparation even if a later gesture supersedes it.
  const renderer = state.gpuPreview, reduce = renderer.ensureDenoiseGrainReduced;
  // Correlate changes in the retained Film Grain cache with real input and
  // presentation times. Never retain textures, grade keys or photo contents.
  const activity = lab.activity = [];
  const note = (kind, fields) => activity.push({ at: performance.now(), kind, ...fields });
  // Same clock as the visible events. Compare the desktop's pressure
  // notifications and actual cache releases with the independent host
  // samples, even when a trim has to wait for a render to finish.
  window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.data?.type !== 'hdr-memory-pressure' || !event.data.value) return;
    const { pressure, gradePressure, grainReclaim, reclaimLevel, totalBytes } = event.data.value;
    note('memory sample', { pressure, gradePressure, grainReclaim, reclaimLevel, totalBytes });
  });
  const grainEvent = renderer.grainEvent;
  renderer.grainEvent = function (event, route, reason, context, fields) {
    if (event === 'grain_eviction') {
      note('cache reclaim', { reason, bytes: fields.evicted_bytes, count: fields.evicted_count,
        byKind: fields.evicted_bytes_by_kind, pressure: fields.snapshot?.pressure_level,
        requestedBytes: fields.snapshot?.requested_bytes });
    }
    return grainEvent.apply(this, arguments);
  };
  const acquire = renderer.acquireGrainCache;
  renderer.acquireGrainCache = function (slot, key, ...rest) {
    const entry = this.filmCheckpoints.get(slot);
    const hit = acquire.call(this, slot, key, ...rest);
    note('grain lookup', { slot, hit: !!hit, residentBytes: entry?.byteSize ?? 0,
      sameKey: entry?.key === key });
    return hit;
  };
  const evict = renderer.evictGpuCacheEntry;
  renderer.evictGpuCacheEntry = function (kind, key, ...rest) {
    const entry = kind === 'film-checkpoint' && this.filmCheckpoints.get(key);
    const result = evict.call(this, kind, key, ...rest);
    if (entry && this.filmCheckpoints.get(key) !== entry) note('film eviction', { slot: key, bytes: entry.byteSize });
    return result;
  };
  const publish = renderer.publishFilmCheckpoint;
  renderer.publishFilmCheckpoint = function (slot, key, entry) {
    const retained = publish.call(this, slot, key, entry);
    note('film publish', { slot, retained, bytes: entry.byteSize });
    return retained;
  };
  const measure = measureExactScopePeak;
  measureExactScopePeak = async function (...args) {
    const peak = await measure(...args);
    note('peak', { measured: Number.isFinite(peak?.peak), collapsed: state.dockCollapsed });
    return peak;
  };
  const cpu = runScopeRequest;
  runScopeRequest = function (request) {
    note('scope', { tier: request.tier, edge: request.longEdge, collapsed: state.dockCollapsed, cpu: true });
    return cpu(request);
  };
  const scope = runGpuScopeRequest;
  runGpuScopeRequest = function (request) {
    note('scope', { tier: request.tier, edge: request.longEdge, collapsed: state.dockCollapsed });
    return scope(request);
  };
  const drawBase = drawResidentGradeUnderlayer;
  drawResidentGradeUnderlayer = async function (...args) {
    const start = performance.now();
    const drawn = await drawBase(...args);
    note('base finished', { drawn, start, current: hasValidWholeBase(els.previewCanvas, args[0]) });
    return drawn;
  };
  const schedule = scheduleGradeUnderlayer, cancel = cancelGeometryUnderlayer;
  scheduleGradeUnderlayer = function (...args) {
    const previous = geometryUnderlayerTask;
    const result = schedule(...args);
    if (geometryUnderlayerTask && previous !== geometryUnderlayerTask) note('base scheduled');
    return result;
  };
  cancelGeometryUnderlayer = function (...args) {
    const task = geometryUnderlayerTask;
    const result = cancel(...args);
    if (task && task !== geometryUnderlayerTask) note('base cancelled', { queued: task.timer != null });
    return result;
  };
  lab.reductions = [];
  lab.timeOrigin = performance.timeOrigin;
  renderer.ensureDenoiseGrainReduced = function (...args) {
    const call = { start: performance.now(), edge: args[0].longEdge };
    lab.reductions.push(call);
    const result = reduce.apply(this, args);
    const end = () => { call.ms = performance.now() - call.start; };
    void result.then(end, end);
    return result;
  };
}

const ms = n => n == null ? null : Math.round(n);
function navigation(nav, release) {
  const { kind, frames, events, from } = nav;
  const start = events[0].at, end = events.at(-1).at;
  const moves = frames.filter((f, i) => {
    const previous = frames[i - 1] || from;
    return kind === 'pan' ? f.x !== previous.x || f.y !== previous.y : f.width !== previous.width;
  });
  const live = moves.filter(f => f.at <= end);
  const ticks = [start, ...live.map(f => f.at), end];
  const last = frames.at(-1);
  // Count only uninterrupted coverage of the final viewport. A previously sharp
  // patch at pointerdown says nothing about the area exposed during the drag.
  const stable = key => {
    const index = frames.findLastIndex(f => !f[key] || f.x !== last.x || f.y !== last.y || f.width !== last.width);
    return frames[index + 1] ? ms(Math.max(0, frames[index + 1].at - end)) : null;
  };
  let older = 0;
  frames.forEach((f, i) => {
    if (f.coverage && !f.current) older += (frames[i + 1]?.at ?? f.at) - f.at;
  });
  return { kind, readyAtInput: nav.readyAtInput, releaseToInputMs: release == null ? null : ms(start - release),
    inputMs: ms(end - start), firstMoveMs: moves.length ? ms(moves[0].at - start) : null,
    moves: moves.length, liveMoves: live.length,
    // A pause can include delayed pointer delivery from the test driver.
    longestInputGapMs: kind === 'pan' ? ms(Math.max(...events.slice(1).map((e,i) => e.at - events[i].at))) : null,
    longestPauseMs: kind === 'pan' ? ms(Math.max(...ticks.slice(1).map((at,i) => at - ticks[i]))) : null,
    olderMs: ms(older), uncoveredFrames: frames.filter(f => !f.coverage).length,
    currentAfterInputMs: stable('current'), sharpAfterInputMs: stable('sharp'),
    readyAfterInputMs: stable('ready'), idleAfterInputMs: ms(last.at - end) };
}

async function navigate(page, kind, targets, shortPan) {
  const { mouse } = page;
  if (kind === 'zoom') {
    await mouse.move(...targets.center);
    await mouse.wheel(0, -270);
    await delay(70);
    await mouse.wheel(0, -270);
    await delay(70);
    await mouse.click(...targets.actual);
  } else if (kind === 'fit') {
    await mouse.click(...targets.fit);
  } else {
    const box = await page.locator('#navigation-thumb-image').boundingBox();
    assert.ok(box?.width > 0 && box.height > 0, 'Missing navigator');
    const move = (x,y) => mouse.move(box.x + x * box.width, box.y + y * box.height);
    await move(.5, .5);
    await mouse.down();
    const start = performance.now();
    try {
      // Continuous motion to new detail, reverse and revisit the first end.
      for (let i = 1; i <= 60; i++) {
        await delay(Math.max(0, start + i * 25 - performance.now()));
        if (shortPan) {
          // Two short reversals around the original subject, ending at the
          // Navigator centre. The previous zoom may be off-centre.
          const f = Math.sin(i * Math.PI / 15);
          await move(.5 + .021 * f, .5 - .016 * f);
          continue;
        }
        const f = Math.sin(i * Math.PI / 24);
        await move(.5 + .28 * f, .5 - .18 * f);
      }
    } finally { await mouse.up(); }
  }
  await page.waitForFunction(kind => {
    const nav = __realtimeMatrix.nav;
    const lastInput = nav.events.at(-1);
    return lastInput?.type === (kind === 'pan' ? 'pointerup' : 'click')
      && nav.frames.at(-2)?.at > lastInput.at
      && (kind === 'fit' ? state.zoomMode === 'fit' : state.zoomPercent === 100)
      && __realtimeMatrix.ready();
  }, kind, { timeout: 60_000 });
}

// A tile GPU can overlap pass intervals. Count only the advance of the
// latest completion in queue order. The Local grade runs the same spatial
// kernels as Global, so attribute them by their position inside the mask.
function textureStages(row, records) {
  const live = row.draws.filter(d => d.at <= row.release && d.tier === 'interactive');
  assert.ok(live.length > 1, 'Missing first or subsequent Texture draw');
  return live.map(({ generation, route }, index) => {
    const spans = row.spans.filter(s => s.kind === 'tiled generation' && s.generation === generation);
    assert.equal(spans.length, 1, 'Ambiguous tiled draw');
    const { start, end } = spans[0];
    const commands = records.filter(c => c.submittedAt >= start && c.submittedAt <= end)
      .sort((a, b) => a.order - b.order);
    const ms = { upstream: 0, local: 0, halation: 0, grainFinish: 0, scan: 0, display: 0 };
    let latest, local = false, mixes = 0, finishes = 0, composites = 0;
    for (const { passes } of commands) {
      for (const { entryPoint: name, startMs, durationMs } of passes) {
        assert.ok(startMs > 0 && durationMs >= 0 && name && !['unknown','unlabelled'].includes(name),
          'Incomplete GPU timestamps');
        latest ??= startMs;
        const advance = Math.max(0, startMs + durationMs - latest);
        latest += advance;
        if (name === 'localCandidateFragmentMain') local = true;
        if (local) ms.local += advance;
        else if (name.startsWith('spatial')) ms.halation += advance;
        else if (name === 'grainFinishComputeMain') { ms.grainFinish += advance; finishes++; }
        else if (name === 'scanFragmentMain') ms.scan += advance;
        else if (name === 'fragmentMain') { ms.display += advance; composites++; }
        else ms.upstream += advance;
        if (name === 'localDetailMixFragmentMain') {
          assert.ok(local, 'Missing Local candidate');
          local = false;
          mixes++;
        }
      }
    }
    assert.ok(!local && mixes > 0 && mixes === route.upstreamBatches, 'Incomplete Local timing');
    assert.ok(finishes > 0 && finishes === route.batches && composites === finishes, 'Incomplete Film timing');
    return { generation, first: index === 0, pairHits: route.pairHits, ...ms,
      film: ms.halation + ms.grainFinish + ms.scan };
  });
}

async function run(page, report, save, output) {
  const { copy, photoHash } = matrixSource();
  report.photoHash = photoHash;
  await page.addInitScript(installOpenMemoryObserver);
  if (report.textureStages) await page.addInitScript(require('./gpu-pass-probe.cjs').installGpuPassProbe);
  await page.goto(process.env.HDR_FINISHER_URL, { waitUntil: 'networkidle' });
  report.recipe = await openAndAuthor(page, copy, false, false, 5678);
  report.machine = await page.evaluate(() => ({ window: [outerWidth, outerHeight], dpr: devicePixelRatio,
    budget: state.gpuPreview.memoryBudgetBytes(), adapter: state.gpuPreview.diagnosticsSnapshot().adapter }));
  assert.deepEqual(report.machine.window, [1408,794]);
  assert.equal(report.machine.dpr, 2);
  assert.ok(report.machine.budget <= 2 ** 31);
  report.viewport = await position(page, 'Fit', 'collapsed');
  await page.evaluate(installNavigation);
  const start = performance.now();
  await page.evaluate(() => setDenoiseEnabled(true));
  await ready(page, 90_000);
  report.cleanGrainMs = ms(performance.now() - start);
  assert.equal(await page.evaluate(() => state.acceptedPresentation.grainRoute?.method), 'clean_grain');
  const targets = await page.evaluate(() => {
    const center = el => {
      const box = el.getBoundingClientRect();
      return [box.x + box.width / 2, box.y + box.height / 2];
    };
    return { center: center(els.dropzone), actual: center(els.zoomActual), fit: center(els.zoomFit) };
  });
  async function step(key, id, kind, target, wait = false, linearSweep = false) {
    report.active = key;
    const control = id && CONTROLS.find(c => c.id === id);
    if (id) assert.ok(control, id);
    const descriptor = { ...(control || { type: 'navigation', selector: '#dropzone' }),
      key, linearSweep, target: target ?? control?.target, scopes: 'collapsed', inputSamples: [] };
    const locator = id && await prepare(page, descriptor);
    const before = locator && await locator.inputValue();
    const measure = report.textureStages && linearSweep && id === 'texture';
    await page.evaluate(({ descriptor, kind, measure }) => {
      if (measure) {
        if (!state.gpuPreview.device.features.has('timestamp-query')) throw Error('No timestamp-query support');
        __gpuPassProbe.start();
        window.addEventListener('pointerup', __gpuPassProbe.pause, { once: true, capture: true });
      }
      const lab = __realtimeMatrix;
      lab.profile = descriptor.linearSweep;
      lab.start({ ...descriptor, zoom: state.zoomMode === 'fit' ? 'Fit' : state.zoomPercent });
      if (kind) lab.arm(kind);
    }, { descriptor, kind, measure });
    if (id) {
      await gesture(page, locator, descriptor);
      if (!kind || wait) {
        await page.waitForFunction(() => __realtimeMatrix.done(), null, { timeout: 60_000 });
        await ready(page, 60_000);
      }
    }
    const shortPan = report.shortPans && kind === 'pan' && Boolean(id);
    if (kind) await navigate(page, kind, targets, shortPan);
    const { raw, nav } = await page.evaluate(() => {
      const lab = __realtimeMatrix, nav = lab.nav;
      lab.nav = null;
      return { raw: lab.finish(), nav };
    });
    const row = { key, start: raw.start, end: raw.end, edge: raw.last.edge, exact: raw.last.exact,
      spans: raw.spans, fallbacks: [], refusals: raw.refusals };
    report.rows.push(row);
    if (id) {
      const cell = summarize({ ...raw, navigationAt: nav?.events[0]?.at });
      row.inputSamples = raw.inputSamples;
      row.first = raw.first;
      row.release = raw.release;
      row.draws = raw.draws.map(({ at, generation, tier, execution, edge, route }) => ({
        at, generation, tier, execution, edge, grainCacheHit: route?.grainCacheHit,
        ...(linearSweep ? { route } : {}),
        filmCheckpointHit: route?.filmCheckpointHit, filmFinishHit: route?.filmFinishHit,
      }));
      row.slider = { before, after: await locator.inputValue(), inputs: cell.inputs, live: cell.liveDraws,
        dragMs: cell.dragMs, firstMs: cell.firstMs, worstMs: cell.worstMs,
        wholeDragFps: Math.round(10000 * cell.liveDraws / cell.dragMs) / 10, medianFps: cell.fps,
        exactMs: cell.finalPictureMs, settleMs: cell.settleMs, hitches: cell.hitches };
      row.fallbacks = cell.fallbacks;
      if (!cell.liveDraws || cell.firstMs == null || cell.firstMs > 200) report.flags.push(key);
    }
    if (measure) {
      const data = await page.evaluate(async () => {
        await __gpuPassProbe.stop();
        return { records: __gpuPassProbe.rows.splice(0), errors: __gpuPassProbe.errors.splice(0) };
      });
      row.probe = `passes-${report.rows.length}.json`;
      fs.writeFileSync(path.join(output, row.probe), JSON.stringify(data));
      assert.deepEqual(data.errors, []);
      row.stageMs = textureStages(row, data.records);
    }
    if (nav) {
      row.navigation = navigation(nav, raw.release);
      row.trace = nav;
    }
    console.log(JSON.stringify({ key, slider: row.slider && { ...row.slider, hitches: undefined }, nav: row.navigation }));
    save();
    assert.ok(raw.last.exact && raw.last.transport === 'WebGPU' && !raw.last.fallback && !row.fallbacks.length);
    if (id) {
      assert.equal(row.inputSamples.length, raw.inputs);
      assert.ok(raw.inputs && raw.release && raw.last.key !== raw.beforeKey && row.slider.after !== before);
      if (!kind || wait) assert.ok(Number.isFinite(row.slider.exactMs), 'Missing final edit draw');
    }
    if (nav) {
      const n = row.navigation;
      assert.ok(!raw.draws.some(f => f.fallback || f.grain?.reason || f.transport !== 'WebGPU'));
      assert.ok(!raw.droppedSpans, 'Incomplete timing evidence');
      assert.ok(n.moves && n.sharpAfterInputMs !== null && !n.uncoveredFrames, 'Incomplete navigation');
      assert.ok(nav.frames.every(f => !f.fallback && f.transport === 'WebGPU'));
      if (kind === 'pan') {
        const xs = nav.frames.map(f => f.x);
        const high = Math.max(...xs), low = Math.min(...xs);
        if (shortPan) {
          const pane = await page.evaluate(() => {
            const el = els.dropzone;
            return { x: (el.scrollWidth - el.clientWidth) / 2, y: (el.scrollHeight - el.clientHeight) / 2 };
          });
          const last = nav.frames.at(-1);
          const direction = xs.map(x => x > pane.x + 50 ? 1 : x < pane.x - 50 ? -1 : 0).filter(Boolean);
          assert.deepEqual(direction.filter((v, i) => !i || direction[i - 1] !== v), [1, -1, 1, -1],
            'Expected two short round trips');
          assert.ok(high - low < report.viewport.w / 4 && Math.abs(last.x - pane.x) <= 1
            && Math.abs(last.y - pane.y) <= 1, 'Pan did not return to centre');
          assert.ok(nav.frames.every((frame, i) => {
            const previous = nav.frames[i - 1] || nav.from;
            return frame.current || frame.coverage !== 'whole GPU base'
              || (frame.x === previous.x && frame.y === previous.y);
          }), 'Pan moved across an older whole picture');
        } else {
          assert.ok(n.liveMoves > 1 && high - low > report.viewport.w
            && xs.indexOf(high) < xs.indexOf(low) && xs.at(-1) > low + report.viewport.w, 'Pan did not reverse and revisit');
        }
      }
      if (kind === 'zoom') assert.ok(nav.events.some(e => e.type === 'wheel'), 'Missing wheel input');
      if (wait) assert.ok(n.readyAtInput);
      if (key === 'Exposure → zoom') assert.ok(!n.readyAtInput, 'Missed the unsettled edit');
    }
  }

  // Use both directions at the original position. Restore the actual
  // authoring value before the usual short gesture and navigation.
  async function sweep(label, id, from) {
    for (const target of [from + 70, from]) {
      await step(`${label} sweep to ${target}`, id, null, target, false, true);
      const row = report.rows.at(-1);
      const values = row.inputSamples.map(s => Number(s.value));
      const direction = Math.sign(target - Number(row.slider.before));
      assert.equal(Number(row.slider.before), target === from ? from + 70 : from);
      assert.equal(Number(row.slider.after), target);
      assert.ok(values.every((v, i) => !i || direction * (v - values[i-1]) >= 0), 'Sweep reversed');
      const changes = new Set(values.filter(v => v !== Number(row.slider.before))).size;
      row.sweep = { changes, inputHz: Math.round(changes * 10000 / row.slider.dragMs) / 10 };
      assert.ok(row.sweep.inputHz >= 30, 'Input rate cannot exercise 30 changes/s');
      save();
    }
  }

  await step('Shadows', 'shadows');
  await step('HSL Saturation', 'hsl-saturation');
  await step('HSL Edge Feather', 'hsl-feather');
  await step('Clarity', 'clarity');
  await step('Print Contrast', 'print');
  await step('Exposure → zoom', 'exposure', 'zoom');
  await step('Pan new area', null, 'pan');
  await step('Return to Fit', null, 'fit');
  await step('Exposure back', 'exposure', null, .45);
  await step('Exposure → Ready → zoom', 'exposure', 'zoom', undefined, true);
  await step('Pan revisit', null, 'pan');
  if (report.wideDrags) await sweep('Film Grain', 'film-grain', 28);
  await step('Film Grain → Fit', 'film-grain', 'fit');
  await step('Halation → zoom', 'halation', 'zoom');
  if (report.wideDrags) await sweep('Texture without Bloom', 'texture', 25);
  await step('Texture → pan without Bloom', 'texture', 'pan');
  if (report.shortPans) {
    await step('Exposure down → short pan without Bloom', 'exposure', 'pan', -.45);
    await step('Exposure up → short pan without Bloom', 'exposure', 'pan', .95);
  }
  await step('Texture back → Fit', 'texture', 'fit', 25);
  await step('Bloom first', 'bloom');
  await step('Bloom repeat → zoom', 'bloom', 'zoom', 22);
  if (report.wideDrags) await sweep('Texture with Bloom', 'texture', 25);
  await step('Texture → pan with Bloom', 'texture', 'pan');
  if (report.shortPans) {
    await step('Exposure down → short pan with Bloom', 'exposure', 'pan', -.45);
    await step('Exposure up → short pan with Bloom', 'exposure', 'pan', .95);
  }
  await step('Final Fit', null, 'fit');
  const [first, repeated] = report.rows.filter(row => row.key.startsWith('Exposure →')).map(row => row.slider);
  assert.deepEqual([first.before, first.after], [repeated.before, repeated.after], 'Exposure paths diverged');
  const textures = report.rows.filter(row => row.key.startsWith('Texture →'));
  assert.deepEqual(textures.map(r => [r.slider.before, r.slider.after]), [['25','48'], ['25','48']]);
  if (report.compare) {
    report.layouts = [];
    for (const layout of ['side-vertical', 'single', 'side-vertical', 'single']) {
      const begin = performance.now();
      await page.locator('button[data-compare-layout="' + layout + '"]').click();
      await page.waitForFunction(layout => {
        const a = state.acceptedPresentation;
        return state.compareLayout === layout && a?.exact && a.lane === 'hdr' && state.zoomMode === 'fit'
          && a.gradeKey === currentWholeFrameKey('hdr') && a.processedLongEdge === requiredProcessingLongEdge()
          && presentationCoversView('hdr', a) && viewerState().status === 'ready' && previewIdleNow()
          && (layout === 'single' || (state.comparisonRenderedLane === 'sdr'
            && [els.comparisonCanvas, els.comparisonImage].some(n => n.getClientRects().length && n.offsetWidth)));
      }, layout, { timeout: 60000 });
      await ready(page, 35000);
      report.layouts.push({ layout, ms: ms(performance.now() - begin) });
    }
  }
  report.active = null;
}

async function main() {
  const { values } = parseArgs({ options: {
    output: { type: 'string', default: 'output/grade-workflow' },
    'wide-drags': { type: 'boolean', default: false },
    'texture-stages': { type: 'boolean', default: false },
    compare: { type: 'boolean' },
    'short-pans': { type: 'boolean', default: false },
  } });
  assert.ok(!(values['short-pans'] && values['wide-drags']), 'Run diagnostics separately');
  assert.ok(!values['texture-stages'] || values['wide-drags'], 'Texture timestamps require --wide-drags');
  fs.mkdirSync(values.output, { recursive: true });
  const report = { started: new Date(), shortPans: values['short-pans'], wideDrags: values['wide-drags'], rows: [], flags: [], errors: [], memory: [] };
  if (values.compare) report.compare = true;
  if (values['texture-stages']) report.textureStages = true;
  const save = () => fs.writeFileSync(path.join(values.output, 'workflow.json'), JSON.stringify(report));
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', error => report.errors.push(error.message));
  const observer = spawn(pythonExecutable(), ['tools/measure-library-processes.py',
    process.env.HDR_FINISHER_ELECTRON_MAIN_PID, '.25', '--mac-host-trace']);
  const stopped = new Promise(resolve => observer.once('close', resolve));
  observer.on('error', error => report.errors.push(error.message));
  observer.stderr.on('data', text => report.errors.push(String(text)));
  createInterface({ input: observer.stdout }).on('line', line => {
    const { at, totalBytes, availableBytes, systemReserveBytes, macPressureLevel, hostTrace, processes } = JSON.parse(line);
    report.memory.push({ at, totalBytes, availableBytes, systemReserveBytes, macPressureLevel, hostTrace,
      processes: processes.map(({ name, chargedBytes, pid }) => ({ name: path.basename(name), chargedBytes, pid })) });
  });
  try {
    await run(page, report, save, values.output);
  } catch (error) {
    report.errors.push(String(error));
    throw error;
  } finally {
    Object.assign(report, await page.evaluate(() => {
      const lab = window.__realtimeMatrix;
      return { timeOrigin: lab?.timeOrigin, activity: lab?.activity, memoryObserver: lab?.memoryObserver, reductions: lab?.reductions, unfinished: lab?.nav,
        last: lab?.evidence(), sources: performance.getEntriesByType('resource').flatMap(entry => {
          const url = new URL(entry.name);
          const route = url.pathname.match(/\/(source-tile|proxy|proxy-stream)\/hdr$/)?.[1];
          return route ? [{ route, edge: url.searchParams.get('long_edge'), start: entry.startTime, ms: entry.duration }] : [];
        }) };
    }).catch(error => ({ captureError: error.message })));
    observer.kill();
    await stopped;
    save();
    await browser.close();
  }
  try {
    verifyRun(report);
    report.checks = 'passed';
  } catch (error) {
    report.checks = 'failed';
    report.errors.push(error.message);
    throw error;
  } finally { save(); }
}

// Use the independent host clock for the reserve. Desktop samples and
// evictions are observations within each interval, not proof of causation.
// In particular, availableBytes can change source when pressure clears.
function memoryIncidents({ memory, rows, timeOrigin, activity = [] }) {
  const incidents = [];
  let current;
  for (const sample of memory) {
    const at = sample.at - timeOrigin;
    const below = sample.availableBytes < sample.systemReserveBytes;
    // An unavailable pressure code cannot establish or clear a warning.
    if (!below && sample.macPressureLevel == null) continue;
    if (!below && sample.macPressureLevel === 1) {
      if (current) current.normalAt = at;
      current = null;
      continue;
    }
    if (!current) {
      current = { start: at, normalAt: null, belowReserve: 0, low: null, steps: [] };
      incidents.push(current);
    }
    const row = rows.find(r => r.start <= at && at <= r.end);
    if (row && !current.steps.includes(row.key)) current.steps.push(row.key);
    if (below) current.belowReserve++;
    if (!current.low || sample.availableBytes < current.low.availableBytes) {
      const { machBytes, percentBytes } = sample.hostTrace ?? {};
      current.low = { at, availableBytes: sample.availableBytes, machBytes, percentBytes,
        appBytes: sample.totalBytes, pressure: sample.macPressureLevel };
    }
  }
  for (const incident of incidents) {
    const events = activity.filter(e => e.at >= incident.start && e.at < (incident.normalAt ?? Infinity));
    incident.firstWarningAt = events.find(e => e.kind === 'memory sample'
      && ['moderate', 'critical'].includes(e.pressure))?.at ?? null;
    incident.trims = events.filter(e => e.kind === 'cache reclaim').map(({ at, bytes, byKind }) => ({ at, bytes, byKind }));
  }
  return incidents;
}

function verifyRun(report) {
  if (report.textureStages) assert.equal(report.rows.filter(r => r.stageMs).length, 4);
  const m = report.memoryObserver;
  assert.ok(m && !report.captureError, report.captureError || 'Missing memory observer');
  const samples = report.memory;
  report.memoryIncidents = memoryIncidents(report);
  for (const incident of report.memoryIncidents) console.log('Host memory', JSON.stringify(incident));
  console.log('Memory in bytes', { app: Math.max(...samples.map(s => s.totalBytes)), gpu: m.peakAllocatorBytes,
    minimumAvailable: Math.min(...samples.map(s => s.availableBytes)), settled: samples.at(-1)?.totalBytes });
  console.log('Response flags (no live draw or first change beyond 200 ms)', report.flags);
  assert.ok(report.activity && !report.activity.some(event => event.kind === 'scope' && event.collapsed),
    'Hidden scope graph dispatched');
  assert.ok(report.activity.some(event => event.kind === 'peak' && event.collapsed && event.measured),
    'Missing bounded peak evidence while collapsed');
  assert.deepEqual(report.errors, []);
  assert.ok(m.samples && m.peakBytes <= 4e9 && m.peakAllocatorBytes > 0 && m.peakAllocatorBytes <= 2 ** 31);
  assert.ok(samples.length && samples.every((s,i) => !i || s.at - samples[i-1].at < 2000), 'Missing memory samples');
  assert.ok(samples.every(s => s.totalBytes <= 4e9), 'App memory ceiling exceeded');
  assert.ok(samples.every(s => s.systemReserveBytes >= 2e9 && s.availableBytes >= s.systemReserveBytes),
    'Host reserve breached');
  assert.ok(samples.at(-1).totalBytes <= 3.4e9, 'App did not settle under target');
}
module.exports = { navigation, verifyRun, textureStages, memoryIncidents };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
