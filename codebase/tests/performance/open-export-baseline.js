// Whole waits for opening a photo in Grade and exporting it, with the
// backend stages behind each wait. Measurement only: no app behaviour changes.
//
//   .venv/bin/python tools/gpu-run-lock.py --label perf-open-export -- \
//     node tests/run-in-electron.js tests/performance/open-export-baseline.js \
//     --photo sony|canon|steve [--formats avif_gain_map,jpeg_ultrahdr] [--proof avif_gain_map,jpeg_ultrahdr] \
//     [--zooms 50,100] [--output output/open-export-baseline/<photo>-<n>.json]
//
// One app launch = one cold open, the zooms, each export in turn and an
// optional full-size Proof. Repeat by relaunching (open-export-baseline-campaign.cjs).
// --check-delivery-agreement instead makes two independent exports and a
// full-size Proof per format, checking encoder inputs, bytes and perceptual agreement.
// --memory-trace adds paired Windows private-commit samples. --canon-web-default
// replays the original paired Canon AVIF preset, optionally followed by Ultra HDR.
// With --photo canon, --cap-nits 1000 --proof-only opens a disposable capped
// grade and checks one full-size GPU Proof without scheduling edits during it.
//   sony   DSC08360.ARW, no sidecar: the default new-RAW look.
//   canon  IMG_0114.CR2 with its curated .hdrf sidecar, loaded by Grade's normal attach.
//   steve  DSC05622.ARW with a current shared-Denoise recipe in local-test-media/recipes/steve-DSC05622.json.
// The sidecar is written beside this check's reused photo copy only; the
// curated photos and the local recipe are read, never written.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {isDeepStrictEqual} = require('node:util');
const {spawn, execFileSync, execFile} = require('node:child_process');
const execute = require('node:util').promisify(execFile);
const {chromium} = require('playwright');
const reusePhoto = require('../helpers/reuse-test-photo.cjs');
const {pythonExecutable} = require('../../tools/lib/platform.cjs');
const {ACTION_HEADER} = require('../../frontend/diagnostics.js');

const root = path.resolve(__dirname, '../..');
const option = (name, fallback) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback;
const which = option('--photo', 'sony');
const PHOTOS = {
  sony: {file: 'DSC08360.ARW', sidecar: null},
  canon: {file: 'IMG_0114.CR2', sidecar: 'curated'},
  steve: {file: 'DSC05622.ARW', sidecar: path.join(root, 'local-test-media/recipes/steve-DSC05622.json')},
};
const spec = PHOTOS[which];
assert.ok(Object.hasOwn(PHOTOS, which), `Unknown --photo ${which}`);
const checkDelivery = process.argv.includes('--check-delivery-agreement');
// Opt in for Windows diagnosis only. Keep the normal benchmark cadence unchanged.
const traceMemory = process.argv.includes('--memory-trace');
if (traceMemory) assert.equal(process.platform, 'win32', 'Memory trace needs Windows private commit');
const proofOnly = process.argv.includes('--proof-only');
const replayCanon = process.argv.includes('--canon-web-default');
const batchRecovery = option('--canon-batch-recovery', null);
if (process.argv.includes('--canon-batch-recovery')) assert.ok(replayCanon && ['jpeg_ultrahdr','avif_gain_map'].includes(batchRecovery),
  'Batch recovery needs the Windows Canon replay and an explicit gain-map format');
const sets = Number(option('--canon-sets', '1'));
if (sets !== 1) {
  assert.ok(replayCanon && !batchRecovery && [2, 3].includes(sets),
    'Repeat two or three sets separately from the batch recovery check');
}
const compareAvif = checkDelivery && !proofOnly;
const avifPreset = compareAvif ? (replayCanon ? 'web_default' : 'maximum_fidelity') : null;
const capNits = process.argv.includes('--cap-nits') ? Number(option('--cap-nits')) : null;
if (proofOnly || capNits !== null) assert.ok(checkDelivery && (capNits === null ||
  (which === 'canon' && Number.isFinite(capNits) && capNits >= 600 && capNits <= 10000)));
const formats = option('--formats', 'avif_gain_map,jpeg_ultrahdr').split(',').filter(Boolean);
const proofFormats = checkDelivery ? [...new Set(formats)] : option('--proof', '').split(',').filter(Boolean);
const exportFormats = proofOnly ? [] : checkDelivery ? proofFormats.flatMap(format => [format, format]) : formats;
const zooms = option('--zooms', checkDelivery ? ',' : '50,100').split(',').filter(Boolean).map(Number);
if (checkDelivery) assert.ok(formats.length && formats.every(format => ['avif_gain_map', 'jpeg_ultrahdr'].includes(format)));
if (replayCanon) {
  assert.ok(traceMemory && compareAvif && which === 'canon', 'Canon replay needs paired Windows memory tracing');
  assert.deepEqual(formats, formats.length === 1 ? ['avif_gain_map'] : ['avif_gain_map', 'jpeg_ultrahdr']);
}
const folder = path.join(root, 'output/open-export-baseline');
let exportsDir;
// Reports are written only inside output/open-export-baseline, as new .json files.
const output = path.resolve(option('--output', path.join(folder, `${which}-${Date.now()}-${process.pid}.json`)));
{
  const relative = path.relative(folder, output);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || path.extname(output) !== '.json')
    throw Error(`--output must be a .json file inside ${folder}: ${output}`);
}
const harness = global.HDRFinisherElectronTestHarness;
const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const EXPORT_TIMEOUT_MS = Number(option('--export-timeout-s', '1200')) * 1000;

// Test-only Windows limits from the v1 scorecard. Keep raw samples on failure.
// The relay may repeat a cached census. Compare capture times, not page receipt.
function checkWindowsMemory({observer, relay}) {
  assert.ok(observer.length && relay.length, 'Incomplete Windows process trace');
  const end = observer.at(-1).mono;
  for (const row of observer) {
    assert.ok(row.physical > 0 && row.available >= Math.max(2e9, row.physical / 10),
      'Windows available memory fell below the system reserve');
  }
  for (const samples of [observer, relay]) {
    let settled = false;
    for (const row of samples) {
      const time = row.mono ?? row.sampleId;
      assert.ok(Number.isFinite(time) && row.processes.length, 'Missing Windows census');
      assert.equal(row.processes.reduce((sum, p) => sum + p.chargedBytes, 0), row.bytes,
        'Process charges do not reconcile with the Windows total');
      assert.ok(row.bytes <= 6.6e9, 'Exceeded Windows brief peak');
      if (time >= end - 2) {
        assert.ok(row.bytes < 5.4e9, 'Windows memory did not settle');
        settled = true;
      }
    }
    assert.ok(settled, 'Missing Windows settled sample');
  }
}

// Whole-app footprint (macOS phys_footprint / Windows charged) of the Electron
// tree, once a second, using the shared export-speed sampler.
function sampleMemory() {
  const child = spawn(pythonExecutable(), ['-u', '-c', `
import json, os, sys, time
from export_speed_profile import process_category, process_rows
root = int(sys.argv[1])
trace = sys.argv[2] == "trace"
if trace:
    from hdr_finisher.resource_preflight import windows_memory_status
while True:
    try:
        rows = process_rows(root)
    except OSError:
        if trace: raise
        time.sleep(0.25); continue
    if not rows: break
    total = sum((r.get("chargedBytes") or r.get("workingSetBytes") or 0) for r in rows)
    by = {}
    for r in rows:
        c = process_category(r, root)
        by[c] = by.get(c, 0) + (r.get("chargedBytes") or r.get("workingSetBytes") or 0)
    sample = {"t": time.time(), "bytes": total, "by": by}
    if trace:
        memory = windows_memory_status()
        sample.update(mono=time.monotonic(), processes=rows, available=memory.available_bytes,
                      physical=memory.ullTotalPhys)
    print(json.dumps(sample))
    time.sleep(.2 if trace else 1)
`, String(process.env.HDR_FINISHER_ELECTRON_MAIN_PID), traceMemory ? 'trace' : 'normal'], {cwd: path.join(root, 'tools')});
  const samples = [];
  let buffer = '';
  child.stdout.on('data', chunk => {
    const lines = (buffer + chunk).split('\n');
    buffer = lines.pop();
    for (const line of lines.filter(Boolean)) { try { samples.push(JSON.parse(line)); } catch {} }
  });
  if (traceMemory) child.stderr.on('data', chunk => process.stderr.write(chunk));
  return {child, samples, peak(from, to) {
    const inside = samples.filter(s => s.t * 1000 >= from && s.t * 1000 <= to);
    const top = inside.reduce((best, s) => (!best || s.bytes > best.bytes ? s : best), null);
    return top && {gb: Math.round(top.bytes / 1e6) / 1000, by: Object.fromEntries(Object.entries(top.by).map(([k, v]) => [k, Math.round(v / 1e6) / 1000])), samples: inside.length};
  }};
}

function backendLog() {
  const file = path.join(harness.userDataDirectory, 'logs/backend.log');
  let cursor = null;
  return {
    mark() { cursor = fs.statSync(file, {throwIfNoEntry: false}) ?? null; },
    since() {
      const fd = fs.openSync(file, 'r');
      try {
        const stat = fs.fstatSync(fd);
        if (cursor && (cursor.ino !== stat.ino || cursor.dev !== stat.dev || cursor.size > stat.size))
          throw Error('Backend log rotated during the measured action');
        return fs.readFileSync(fd).subarray(cursor?.size ?? 0).toString('utf8').split('\n').filter(Boolean)
        .map(line => {
          try { return JSON.parse(line); } catch {}
          // Library-style lines: "[area] event {json}".
          const match = /^\[([a-z_]+)\] ([a-z_]+) (\{.*\})$/.exec(line);
          if (!match) return null;
          try { return {area: match[1], event: match[2], ...JSON.parse(match[3])}; } catch { return null; }
        }).filter(Boolean);
      } finally { fs.closeSync(fd); }
    },
  };
}

const traceLines = file => file && fs.existsSync(file)
  ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
const round1 = value => Math.round(value * 10) / 10;

async function compareDecoded(format, first, second) {
  const compared = await execute(pythonExecutable(), ['-c',
    "import json,sys; from pathlib import Path; sys.path.insert(0,'tests/helpers'); from delivery_comparison import decoded_lanes,metric; a,b=(decoded_lanes(Path(p),sys.argv[1],203) for p in sys.argv[2:]); print(json.dumps({lane:metric(a[lane],b[lane],lane) for lane in ('hdr','sdr')}))",
    format, first, second], {
    cwd: root, encoding: 'utf8', timeout: 180000,
    env: {...process.env, PYTHONPATH: path.join(root, 'backend')},
  });
  return JSON.parse(compared.stdout);
}

async function checkAgreement(report) {
  const rows = traceLines(process.env.HDR_FINISHER_TEST_DELIVERY_BOUNDARIES);
  const issues = [];
  const renderer = /^(1|true|yes|on)$/i.test(process.env.HDR_FINISHER_FORCE_CPU_DELIVERY?.trim() || '') ? 'cpu' : 'gpu';
  const gpuJobs = new Set();
  const pairs = [];
  for (const format of proofFormats) {
    const proof = report.proofs.find(row => row.format === format);
    const exports = report.exports.filter(row => row.format === format);
    const expected = [...exports.map(row => ({...row, kind: 'export'})),
      {action: proof.action, sha256: proof.artifact.sha256, kind: 'proof'}];
    const jobs = expected.map(({action, sha256, kind}) => {
      const matches = rows.filter(row => row.action === action && row.kind === kind && row.format === format);
      assert.equal(matches.length, 1, `Expected one fresh ${format} ${kind} for ${action}`);
      const job = matches[0];
      if (process.platform === 'win32' && which === 'canon' && renderer === 'gpu' && !isDeepStrictEqual(job.transfers,
          [{output:[3464,5202], streamed:false, row_upload:true, socket_rows:false, direct_rows:true}]))
        issues.push(format + ' ' + kind + ' did not use the Windows row transfer');
      if (!job.accepted || job.renderer !== renderer || !job.attempts.length || job.file_sha256 !== sha256)
        issues.push(`${format} ${kind} did not produce the expected ${renderer} file`);
      if (job.gpu_jobs.length !== (renderer === 'gpu' ? 1 : 0) || job.gpu_jobs.some(id => gpuJobs.has(id)))
        issues.push(`${format} ${kind} did not submit an independent ${renderer} job`);
      job.gpu_jobs.forEach(id => gpuJobs.add(id));
      for (const {hdr} of job.attempts) {
        if (job.ceiling_nits != null && (!Number.isFinite(hdr.peak_nits) || hdr.peak_nits > job.ceiling_nits))
          issues.push(`${format} ${kind} exceeded its exact pre-encode HDR ceiling`);
      }
      if (capNits !== null && job.ceiling_nits !== capNits)
        issues.push(format + ' ' + kind + ' did not use the authored ' + capNits + '-nit cap');
      if (job.ceiling_nits != null) {
        const decoded = job.attempts.at(-1)?.decoded_peak_nits;
        if (!Number.isFinite(decoded) || decoded > job.ceiling_nits * (1 + job.encoding_allowance))
          issues.push(`${format} ${kind} exceeded its existing decoded HDR ceiling`);
      }
      return job;
    });
    if (proofOnly) continue;
    assert.equal(jobs.length, 3, `Expected two ${format} exports and a full-size Proof`);
    const [a, b, c] = jobs;
    let proofFile;
    const files = new Map(exports.map(row => [row.action, path.join(exportsDir, row.action + (format === 'avif_gain_map' ? '.avif' : '.jpg'))]));
    const fileFor = async row => {
      if (row.kind !== 'proof') return files.get(row.action);
      if (!proofFile) {
        const response = await harness.fetch(new URL(proof.url, process.env.HDR_FINISHER_URL).pathname);
        assert.ok(response.ok);
        proofFile = path.join(exportsDir, proof.action + (format === 'avif_gain_map' ? '.avif' : '.jpg'));
        fs.writeFileSync(proofFile, Buffer.from(await response.arrayBuffer()));
      }
      return proofFile;
    };
    for (const [first, second, comparison] of [[a,b,'repeat'], [a,c,'export 1 vs Proof'], [b,c,'export 2 vs Proof']]) {
      const fields = format === 'avif_gain_map' ? ['hdr_y4m','sdr_y4m'] : ['hdr_f16','sdr_jpeg','jpeg_target_nits'];
      const stages = [
        ['delivery source', first.source, second.source],
        ['SDR source', first.sdr_reference, second.sdr_reference],
        ['finished HDR', first.attempts.map(row => row.hdr), second.attempts.map(row => row.hdr)],
        ['finished SDR', first.attempts.map(row => row.sdr), second.attempts.map(row => row.sdr)],
        ...fields.map(key => [key, first.attempts.map(row => row[key]), second.attempts.map(row => row[key])]),
        ['encoded bytes', first.attempts.map(row => row.encoded_sha256), second.attempts.map(row => row.encoded_sha256)],
        ['file bytes', first.file_sha256, second.file_sha256],
      ];
      const differences = stages.filter(([, before, after]) => !isDeepStrictEqual(before, after)).map(([stage]) => stage);
      const byteIdentical = first.file_sha256 === second.file_sha256;
      let perceptual = {hdr: {mean: 0, p999: 0, passed: true}, sdr: {mean: 0, p999: 0, passed: true}};
      if (!byteIdentical) {
        perceptual = await compareDecoded(format, await fileFor(first), await fileFor(second));
      }
      pairs.push({format, comparison, first: first.action, second: second.action, differences, byteIdentical, perceptual});
      if (!perceptual.hdr.passed || !perceptual.sdr.passed) issues.push(format + ' ' + comparison + ' exceeded perceptual limits');
    }
  }
  report.deliveryAgreement = {renderer, jobs: rows, pairs, issues};
  assert.equal(issues.length, 0, issues.join('; '));
}

const top = (stages, n = 12) => Object.entries(stages).sort((a, b) => b[1] - a[1]).slice(0, n)
  .map(([name, ms]) => ({name, ms: Math.round(ms)}));

function gpuEvents(records) {
  return records.filter(r => /^gpu_delivery_(rendered|turn|rejected)$|^delivery_(route|retry)$/.test(r.event || ''))
    .map(({event, route, reason, format, total_ms, width, height, error, time, ...rest}) => ({event, route, reason, format, total_ms, width, height, error, time,
      ...(event === 'gpu_delivery_rejected' ? {rejection: rest} : {}),
      timings: Object.fromEntries(Object.entries(rest).filter(([k, v]) => typeof v === 'number' && !/^(seq|pid|priority)$/.test(k)))}));
}

const actionRecords = (records, action) => records.filter(r => (r.action ?? r.action_id) === action);
const processPressure = (records, from, to) => records.filter(r => r.time * 1000 >= from && r.time * 1000 <= to
    && /pressure|cache_trim/i.test(r.event || ''))
  .map(r => ({event: r.event, reason: r.reason, level: r.pressure_level}));

// The app's own footprint samples (what its 4 GB ceiling is judged on).
const appFootprint = (page, from, to) => page.evaluate(({from, to}) => {
  const rows = (window.__baselineFootprint || []).filter(row => row.t >= from && row.t <= to);
  const peak = rows.reduce((best, row) => Math.max(best, row.bytes), 0);
  return {gb: rows.length ? Math.round(peak / 1e6) / 1000 : null, samples: rows.length};
}, {from, to});

// One rAF loop in the page records the first visible picture and the first
// frame where the current grade is shown exactly at the requested scale. It is
// armed in the same page task that starts the action, and each frame is timed
// with performance.now() inside its callback, so no frame can predate the action.
const installWatch = page => page.evaluate(() => {
  window.__baselineArm = (kind, percent) => {
    const w = window.__baselineWatch = {kind, percent, first: null, exact: null, started: performance.now(), frames: 0, presented: []};
    const onPresented = event => w.presented.push({at: performance.now(), ...structuredClone(event.detail || {})});
    window.addEventListener('hdrfinisher:preview-presented', onPresented);
    w.stop = () => window.removeEventListener('hdrfinisher:preview-presented', onPresented);
    const tick = () => {
      if (window.__baselineWatch !== w || w.exact !== null) return;
      const at = performance.now();
      w.frames++;
      const canvas = els.previewCanvas;
      const visible = state.session && previewIsVisible() && canvas.width > 1;
      const region = canvas.hdrFrameRegion;
      const detail = canvas.hdrSharpDetail?.element || els.previewDenoiseDetail;
      const covers = Boolean(region) && !detail.hidden && detail.width > 1 && sharpPatchCoversViewport(region);
      const visibleKey = covers ? region.gradeKey : canvas.hdrWholeFrame?.key;
      // A direct whole-canvas draw carries no frame key; its accepted generation names it.
      const keyOk = visibleKey === undefined
        ? !covers && (canvas.width === state.acceptedPresentation?.processedLongEdge || canvas.height === state.acceptedPresentation?.processedLongEdge)
        : visibleKey === currentWholeFrameKey('hdr');
      // For an open, a picture counts only once it belongs to the new session.
      const ownPicture = kind !== 'open' || Boolean(state.session && state.session.session_id !== w.previousSession);
      if (w.first === null && visible && ownPicture) w.first = at;
      const exactShown = visible && ownPicture && !state.gradeOpen && keyOk
        && Boolean(state.acceptedPresentation?.exact) && state.acceptedPresentation.processedLongEdge === requiredProcessingLongEdge()
        && state.acceptedPresentation.generation === state.previewGeneration.hdr && viewerState().status === 'ready';
      const zoomOk = kind !== 'zoom' ? state.zoomMode === 'fit' && !covers
        : state.zoomMode !== 'fit' && Math.abs(state.zoomPercent - percent) < 0.01 && !pendingCustomZoom()
          && !state.zoomRefinementTimer && !state.zoomRefinementInFlight && !state.gpuDraftInFlight;
      w.covers = covers;
      if (exactShown && zoomOk) w.exact = at;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return w;
  };
});

async function finishWatch(page, timeout) {
  try {
    await page.waitForFunction(() => window.__baselineWatch?.exact !== null, null, {timeout, polling: 100});
  } catch (error) {
    const debug = await page.evaluate(() => {
      const canvas = els.previewCanvas, region = canvas.hdrFrameRegion;
      const detail = canvas.hdrSharpDetail?.element || els.previewDenoiseDetail;
      return {watchFrames: window.__baselineWatch?.frames, zoomMode: state.zoomMode, zoomPercent: state.zoomPercent, pending: Boolean(pendingCustomZoom()),
        refinementTimer: Boolean(state.zoomRefinementTimer), refinementInFlight: Boolean(state.zoomRefinementInFlight), draft: Boolean(state.gpuDraftInFlight),
        accepted: state.acceptedPresentation && {exact: state.acceptedPresentation.exact, edge: state.acceptedPresentation.processedLongEdge, generation: state.acceptedPresentation.generation},
        required: requiredProcessingLongEdge(), generation: state.previewGeneration.hdr, status: viewerState().status, visible: previewIsVisible(), canvasWidth: canvas.width,
        region: Boolean(region), detailHidden: detail?.hidden, covers: Boolean(region) && sharpPatchCoversViewport(region),
        regionKey: region?.gradeKey, wholeKey: canvas.hdrWholeFrame?.key, current: currentWholeFrameKey('hdr')};
    });
    throw Error(`${error.message.split('\n')[0]} ${JSON.stringify(debug)}`);
  }
  return page.evaluate(() => {
    const w = window.__baselineWatch; w.stop();
    return {startedAtMs: performance.timeOrigin + w.started, endedAtMs: performance.timeOrigin + w.exact, firstMs: w.first === null ? null : w.first - w.started, exactMs: w.exact - w.started, frames: w.frames, sharpPatch: Boolean(w.covers),
      presented: w.presented.map(p => ({ms: Math.round(p.at - w.started), generation: p.generation, lane: p.lane}))};
  });
}

async function openPhoto(page, photo, log, memory, report, expectedGrade) {
  log.mark();
  await page.evaluate(photo => {
    const w = window.__baselineArm('open');
    w.previousSession = state.session?.session_id ?? null;
    window.__baselineOpening = (async () => openDesktopSelection({kind: 'source', ...await desktop.grantSourcePath(photo),
      clickedAt: performance.timeOrigin + w.started}))().then(() => 'done', error => `failed: ${error?.message || error}`);
  }, photo);
  const opened = await page.evaluate(() => window.__baselineOpening);
  if (opened !== 'done') throw Error(`Open ${opened}`);
  const timing = await finishWatch(page, 600000);
  await page.waitForTimeout(1500);
  const records = log.since();
  const stopwatch = records.filter(r => /^page_grade_open_/.test(r.event || '') && r.event !== 'page_grade_open_backend_stage');
  const phases = {};
  for (const r of records) {
    if (r.event === 'page_grade_open_backend_stage' && r.work_stage) phases[r.work_stage] = (phases[r.work_stage] || 0) + (r.duration_ms || 0);
  }
  const events = {};
  for (const r of records) events[r.event] = (events[r.event] || 0) + 1;
  const session = await page.evaluate(() => ({source: state.session?.source && {width: state.session.source.width, height: state.session.source.height},
    denoise: Boolean(state.editDocument?.denoise?.enabled),
    localIds: state.editDocument?.local_adjustments?.map(row => row.id) ?? [],
    highlightEnabled: state.editDocument?.global_adjustments?.hdr?.highlight_section_enabled,
    execution: state.acceptedPresentation?.execution,
    edge: state.acceptedPresentation?.processedLongEdge, fit: state.fitZoomPercent}));
  if (expectedGrade) {
    assert.deepEqual(session.localIds, expectedGrade.local_adjustments.map(row => row.id), 'Saved local adjustments were not loaded');
    assert.equal(session.denoise, expectedGrade.denoise?.enabled === true, 'Saved shared Denoise did not load');
    assert.equal(session.highlightEnabled, expectedGrade.global_adjustments.hdr.highlight_section_enabled, 'Saved HDR target setting did not load');
  }
  const {startedAtMs: from, endedAtMs: to} = timing;
  report.open = {...timing, appFootprint: await appFootprint(page, from, to), gpu: gpuEvents(records), session, stopwatch: stopwatch.map(r => ({event: r.event, ms: Math.round(r.duration_ms)})),
    backendPhasesMs: phases, logEventCounts: events, memory: memory.peak(from, to)};
  report.open.raw = records.filter(r => !/helper_hold|startup|page_loaded/.test(r.event || '')
    && /import|raw|lens|denoise|grade|source|fingerprint|index|preview|memory|gpu/i.test(`${r.area} ${r.event}`)).slice(0, 400);
}

async function zoomTo(page, percent, memory) {
  await page.evaluate(percent => {
    window.__baselineArm(percent === 'fit' ? 'fit' : 'zoom', percent);
    if (percent === 'fit') setZoomMode('fit'); else setCustomZoom(percent);
  }, percent);
  const timing = await finishWatch(page, Number(option('--zoom-timeout-s', '180')) * 1000);
  const {startedAtMs: from, endedAtMs: to} = timing;
  return {percent, ...timing, memory: memory.peak(from, to), appFootprint: await appFootprint(page, from, to)};
}

async function exportOnce(page, format, log, memory, photo) {
  const file = path.join(exportsDir, `${which}-${Date.now()}.${format === 'avif_gain_map' ? 'avif' : 'jpg'}`);
  await page.evaluate(({format, checkDelivery, avifPreset}) => {
    activateWorkflowTab('export');
    els.exportFormat.value = format;
    els.exportFormat.dispatchEvent(new Event('change', {bubbles: true}));
    if (avifPreset && format === 'avif_gain_map') applyExportPreset(format, avifPreset);
    if (checkDelivery) {
      // Proof checks the encoded picture and doesn't apply descriptive export metadata.
      els.exportMetadataPolicy.value = 'none';
      els.exportDithering.value = 'off';
    }
  }, {format, checkDelivery, avifPreset});
  const {settings, source, sessionId} = await page.evaluate(() => ({settings: currentExportSettings(),
    source: {width: state.session.source.width, height: state.session.source.height}, sessionId: state.session.session_id}));
  await harness.selectExportPath(file);
  await page.waitForTimeout(1000);
  log.mark();
  const traceFile = process.env.HDR_FINISHER_EXPORT_STAGE_TRACE_FILE;
  const traceBefore = traceLines(traceFile).length;
  const started = Date.now();
  // This export's own request: the session export POST and its reply.
  const reply = page.waitForResponse(response => response.request().method() === 'POST'
    && new URL(response.url()).pathname === `/api/session/${sessionId}/export`, {timeout: EXPORT_TIMEOUT_MS});
  reply.catch(() => {}); // A setup failure can happen before the reply is awaited.
  await page.evaluate(() => {
    window.__exportDone = null;
    const from = performance.timeOrigin + performance.now();
    const finish = outcome => { window.__exportDone = {from, to: performance.timeOrigin + performance.now(), outcome}; };
    exportCurrentSession().then(() => finish('returned'), error => finish(`threw: ${error?.message || error}`));
  });
  const statuses = [];
  for (;;) {
    const entry = await page.evaluate(() => { const v = window.HDRStatus?.get('export'); return v && {severity: v.severity, message: v.message}; });
    if (entry && (!statuses.length || statuses.at(-1).message !== entry.message)) statuses.push({t: (Date.now() - started) / 1000, ...entry});
    if (await page.evaluate(() => window.__exportDone !== null)) break;
    if (Date.now() - started > EXPORT_TIMEOUT_MS) throw Error(`Export did not finish in ${EXPORT_TIMEOUT_MS / 1000} s`);
    await page.waitForTimeout(200);
  }
  const done = await page.evaluate(() => window.__exportDone);
  const final = await page.evaluate(() => { const v = window.HDRStatus?.get('export'); return v && {severity: v.severity, message: v.message}; });
  if (final && statuses.at(-1)?.message !== final.message) statuses.push({t: (Date.now() - started) / 1000, ...final});
  const response = await reply.catch(error => { throw Error(`No export reply: ${error.message}`); });
  const payload = await response.json().catch(() => null);
  const {from, to} = done;
  const wall = (to - from) / 1000;
  await page.waitForTimeout(1500);
  const action = await response.request().headerValue(ACTION_HEADER);
  const logged = log.since();
  const records = actionRecords(logged, action);
  const timings = records.filter(r => r.event === 'export_timing');
  const timing = timings.at(-1) || null;
  // Completed means: this request succeeded, the promise returned, the status says
  // completed, the named file exists and is not empty, exactly one export clock
  // was logged for this format, and exactly one new stage trace belongs to it.
  const newTrace = traceLines(traceFile).slice(traceBefore);
  const problems = [];
  if (done.outcome !== 'returned') problems.push(`export call ${done.outcome}`);
  if (!response.ok() || payload?.accepted !== true) problems.push(`export was not accepted (HTTP ${response.status()})`);
  if (!action || timings.some(t => t.photo?.id !== photo)) problems.push('Export timing did not match the requested action and source');
  if (path.resolve(payload?.output_path || '') !== path.resolve(file)) problems.push(`reply names ${payload?.output_path}, expected ${file}`);
  if (!['success', 'attention'].includes(final?.severity) || !/^Export completed/.test(final?.message || '')) problems.push(`status ${JSON.stringify(final)}`);
  if (!fs.existsSync(file) || fs.statSync(file).size === 0) problems.push('exported file missing or empty');
  if (timings.length !== 1 || timing.format !== format || timing.outcome !== 'exported') problems.push(`export clock records ${JSON.stringify(timings.map(t => [t.format, t.outcome]))}`);
  // The desktop log stamps the launcher PID, which can differ from the
  // Python worker PID on Windows. Match every logged slice (the log caps arrays at 16).
  if (traceFile && (newTrace.length !== 1 || newTrace[0].format !== format || newTrace[0].photo !== photo
      || !Array.isArray(newTrace[0].stage_trace) || !newTrace[0].stage_trace.length
      || !isDeepStrictEqual(newTrace[0].stage_trace.slice(0, 16), timing?.stage_trace)))
    problems.push(`stage trace lines ${JSON.stringify(newTrace.map(t => [path.basename(t.photo), t.format]))}`);
  if (problems.length) { fs.rmSync(file, {force: true}); throw Error(`${format} export not completed: ${problems.join('; ')}`); }
  // Opening the container header only checks dimensions without decoding the image.
  const [width, height] = JSON.parse(execFileSync(pythonExecutable(), ['-c',
    'from PIL import Image; import json, sys; print(json.dumps(Image.open(sys.argv[1]).size))', file], {encoding: 'utf8', timeout: 10000}));
  assert.deepEqual({width, height}, source, `${format} export was not at source dimensions`);
  const retries = records.filter(r => r.event === 'ceiling_retry');
  const refused = records.filter(r => r.event === 'ceiling_refused');
  const result = records.filter(r => r.event === 'delivery_result').at(-1) || null;
  const fallbacks = records.filter(r => /fallback|refus/i.test(`${r.event} ${r.reason}`) && r.event !== 'export_timing')
    .map(r => ({event: r.event, reason: r.reason, route: r.route, detail: r.detail || r.message}));
  // Split encode/decode/correction slices into the first attempt and the retries using the trace.
  let ceiling = null;
  if (traceFile) {
    const slices = newTrace[0].stage_trace || [];
    const firstRetry = retries.length ? Math.min(...retries.map(r => r.time)) : Infinity;
    const lastSliceEnd = slices.length ? Math.max(...slices.map(s => s[3])) : 0;
    const sum = (filter) => slices.filter(filter).reduce((n, s) => n + (s[3] - s[2]), 0);
    const ceilingNames = /ceiling|encode|decode|gain|avif|jpeg|ultrahdr|container|correct|verify|repack|filter/i;
    ceiling = {firstRetryAt: Number.isFinite(firstRetry) ? round1(firstRetry - from / 1000) : null,
      afterFirstCheckS: Number.isFinite(firstRetry) ? round1(sum(s => s[2] >= firstRetry)) : 0,
      verifyS: round1(sum(s => /ceiling_verify/.test(s[1]))),
      encodeLikeFirstPassS: round1(sum(s => s[2] < firstRetry && ceilingNames.test(s[1]))),
      lastSliceEndS: round1(lastSliceEnd - from / 1000), sliceCount: slices.length};
    const byStageAfter = {};
    for (const s of slices.filter(s => s[2] >= firstRetry)) byStageAfter[`${s[0]}/${s[1]}`] = (byStageAfter[`${s[0]}/${s[1]}`] || 0) + (s[3] - s[2]) * 1000;
    ceiling.retryStagesMs = top(byStageAfter, 10);
  }
  const gpu = gpuEvents(records);
  const lanes = timing ? Object.fromEntries(Object.entries(timing.lanes).map(([lane, stages]) => [lane, top(stages, 14)])) : null;
  const size = fs.existsSync(file) ? fs.statSync(file).size : null;
  const out = {format, width, height, action, wallSeconds: wall, statusSeconds: round1(statuses.at(-1).t), statuses, finalStatus: statuses.at(-1), backendTotalMs: timing?.total_ms ?? null,
    unattributedMs: timing?.unattributed_ms ?? null, route: timing?.route ?? result?.route ?? null, lanes,
    encoderTimingsMs: timing?.encoder_timings_ms ?? null, ceilingRetries: retries.map(r => ({retry: r.retry_count, peak: r.peak_nits, target: r.target_nits, allowed: r.allowed_nits, t: round1(r.time - from / 1000)})),
    ceilingRefused: refused.length, ceiling, fallbacks, processPressure: processPressure(logged, from, to), gpu, appFootprint: await appFootprint(page, from, to), bytes: size, sha256: size ? sha256(file) : null,
    settings: {quality: settings.quality, jpeg_gain_map_quality: settings.jpeg_gain_map_quality, jpeg_gain_map_scale: settings.jpeg_gain_map_scale,
      avif_gain_map_quality: settings.avif_gain_map_quality, avif_gain_map_scale: settings.avif_gain_map_scale, avif_bit_depth: settings.avif_bit_depth,
      guarantee_hdr_peak: settings.guarantee_hdr_peak, resize: settings.output_finishing?.resize_mode},
    memory: memory.peak(from, to)};
  if (checkDelivery) fs.renameSync(file, path.join(exportsDir, action + path.extname(file)));
  else fs.rmSync(file, {force: true});
  return out;
}

async function leaveCuratedGradeNotice(page) {
  const dialog = page.locator('#app-dialog[open]');
  if (!await dialog.count()) return null;
  const title = await dialog.locator('#app-dialog-title').textContent();
  const message = await dialog.locator('#app-dialog-message').textContent();
  assert.ok(which === 'canon' && title === 'Grade needs attention', 'Unexpected in-app dialog: ' + title + ' ' + message);
  // Keep the loaded grade exactly as it is. The other choices can author
  // changes or save over this test's disposable sidecar.
  await dialog.getByRole('button', {name: 'Leave as is', exact: true}).click();
  await dialog.waitFor({state: 'hidden'});
  return {title, message};
}

async function proofOnce(page, format, log, memory) {
  const source = await page.evaluate(({format, checkDelivery, avifPreset}) => {
    activateWorkflowTab('proof');
    document.querySelector('[data-proof-preview="delivered"]').click();
    for (const [id, value] of [['chrome-proof-format', format], ['chrome-proof-size', 'full']]) {
      const select = document.getElementById(id); select.value = value; select.dispatchEvent(new Event('change', {bubbles: true}));
    }
    if (avifPreset && format === 'avif_gain_map') applyExportPreset(format, avifPreset);
    if (checkDelivery) els.exportDithering.value = 'off';
    return {id: state.session.session_id, width: state.session.source.width, height: state.session.source.height};
  }, {format, checkDelivery, avifPreset});
  log.mark();
  const responses = [];
  const requests = [];
  const collectRequest = request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.includes('/proof/')) requests.push(request);
  };
  page.on('request', collectRequest);
  const collect = response => {
    const endpoint = new URL(response.url()).pathname;
    if (response.request().method() === 'POST' &&
        (endpoint === `/api/session/${source.id}/proof/artifact` || endpoint === '/api/proof/reconstruction')) responses.push(response);
  };
  page.on('response', collect);
  try {
    await page.evaluate(() => {
      window.__proofStart = performance.now();
      window.HDRStatus.post({id: 'proof', severity: 'progress', message: 'measuring'});
      document.getElementById('chrome-proof-refresh').click();
    });
    const result = await page.waitForFunction(() => {
      const final = window.HDRStatus?.get('proof');
      if (final?.severity === 'error') return {error: final.message};
      if (final?.severity !== 'success' || state.proofDirty || !state.proofArtifact) return null;
      const url = state.proofDeliveryAvailable ? state.proofArtifact.url : state.proofReconstruction?.tile?.url;
      const img = els.chromeProofImage;
      if (!url || !img.complete || !img.naturalWidth || !img.checkVisibility() ||
          img.currentSrc !== new URL(url, location.href).href) return null;
      const {artifact_id: id, width, height, full_size: full, format, renderer, sha256} = state.proofArtifact;
      return {from: performance.timeOrigin + window.__proofStart, to: performance.timeOrigin + performance.now(),
        view: state.proofPreview, url, direct: state.proofDeliveryAvailable, artifact: {id, width, height, full, format, renderer, sha256}};
    }, null, {timeout: EXPORT_TIMEOUT_MS});
    const {from, to, error, view, url, direct, artifact} = await result.jsonValue();
    if (error) throw Error(`Full-size Proof failed: ${error}`);
    const builds = responses.filter(r => new URL(r.url()).pathname.endsWith('/proof/artifact'));
    assert.equal(builds.length, 1, 'Expected one Proof artifact response');
    assert.ok(builds[0].ok(), 'Proof artifact request failed');
    const payload = await builds[0].json();
    assert.equal(payload.artifact_id, artifact.id, 'Shown Proof is not this artifact');
    assert.equal(payload.format, format, 'Wrong Proof format');
    assert.equal(payload.full_size, true, 'Proof was not full size');
    assert.deepEqual([payload.width, payload.height], [source.width, source.height], 'Proof did not match source dimensions');
    const action = await builds[0].request().headerValue(ACTION_HEADER);
    assert.ok(action, 'No diagnostic action ID for Proof request');
    assert.equal(view, 'delivered');
    let toggle = null;
    if (['avif_gain_map', 'jpeg_ultrahdr'].includes(format)) {
      assert.ok(direct, 'Expected Chromium to show the actual gain-map artifact');
      assert.equal(requests.length, 1, 'Auto should only request the encoded artifact');
    }
    if (['avif_gain_map', 'jpeg_ultrahdr'].includes(format)) {
      const read = () => page.evaluate(() => ({
        range: getComputedStyle(els.chromeProofImage).getPropertyValue('dynamic-range-limit'),
        url: els.chromeProofImage.currentSrc, id: state.proofArtifact?.artifact_id,
        dirty: state.proofDirty,
      }));
      await leaveCuratedGradeNotice(page);
      const auto = await read();
      await page.getByRole('button', {name: 'Force SDR', exact: true}).click();
      const forced = await read();
      assert.deepEqual(forced, {...auto, range: 'standard'}, 'Force SDR must change only the rendered range');
      await page.getByRole('button', {name: 'Auto', exact: true}).click();
      assert.deepEqual(await read(), auto, 'Auto must restore the same delivered image');
      assert.equal(requests.length, 1, 'Toggling must not rebuild or reconstruct Proof');
      toggle = {auto: auto.range, forced: forced.range, sameArtifact: true};
    }
    const resources = await page.evaluate(start => performance.getEntriesByType('resource')
      .filter(e => e.startTime >= start && e.name.includes('/proof/'))
      .map(e => ({url: e.name.replace(location.origin, ''), startS: (e.startTime - start) / 1000,
        durationS: e.duration / 1000, status: e.responseStatus})), await page.evaluate(() => window.__proofStart));
    const logged = log.since();
    const records = actionRecords(logged, action);
    const trace = traceMemory ? {from, to, events: records.map(({time, event, area, duration_ms}) =>
      ({time, event, area, duration_ms}))} : undefined;
    return {format, wallSeconds: (to - from) / 1000, artifact, view, url, direct, action, toggle, resources, trace,
      gpu: gpuEvents(records), processPressure: processPressure(logged, from, to),
      appFootprint: await appFootprint(page, from, to),
      ceilingRetries: records.filter(r => r.event === 'ceiling_retry').length,
      memory: memory.peak(from, to)};
  } finally {
    page.off('response', collect);
    page.off('request', collectRequest);
  }
}

(async () => {
  // Every path, including the missing-recipe skip, ends in the finally below:
  // a graceful harness.close() after a pass, the forced owned-tree stop after a failure.
  let browser;
  const report = {photo: spec.file, which, window: process.env.HDR_FINISHER_ELECTRON_WINDOW_SIZE,
    startedAt: new Date().toISOString(), errors: []};
  const save = () => fs.writeFileSync(output, JSON.stringify(report, null, 1), {flag: 'wx'});
  let memory = null;
  let snapshotMain;
  const main = [];
  let sampling = false;
  const captureMain = async () => {
    if (sampling) return;
    sampling = true;
    try {
      const {main: usage} = await harness.memory();
      main.push({t: Date.now(), ...usage});
    } finally {
      sampling = false;
    }
  };
  try {
    fs.mkdirSync(folder, {recursive: true});
    const realFolder = path.join(fs.realpathSync(root), 'output/open-export-baseline');
    const realParent = fs.realpathSync(path.dirname(output));
    if (fs.realpathSync(folder) !== realFolder || (realParent !== realFolder && path.dirname(realParent) !== realFolder))
      throw Error('Baseline report must stay inside its scratch directory');
    if (fs.existsSync(output)) throw Error(`Report already exists: ${output}`);
    exportsDir = fs.mkdtempSync(path.join(folder, 'exports-'));
    browser = await chromium.launch();
    if (spec.sidecar && spec.sidecar !== 'curated' && !fs.existsSync(spec.sidecar)) {
      console.log(`SKIP: missing local recipe ${spec.sidecar}`);
      report.skipped = 'missing local recipe';
      return;
    }
    const photo = reusePhoto(reusePhoto.source(spec.file), path.join(folder, spec.file));
    let expectedGrade;
    report.sidecar = 'none (default new-RAW look)';
    if (spec.sidecar === 'curated') {
      fs.copyFileSync(reusePhoto.source(spec.file + '.hdrf'), photo + '.hdrf');
      fs.chmodSync(photo + '.hdrf', 0o666);
      const sidecar = JSON.parse(fs.readFileSync(photo + '.hdrf', 'utf8'));
      expectedGrade = sidecar.grade;
      // Apply the cap to the disposable sidecar before opening Grade. No
      // edit or save competes for the GPU during the Proof build.
      if (capNits !== null) {
        Object.assign(expectedGrade.global_adjustments.hdr, {
          exposure: 3, highlight_section_enabled: true, highlight_compression_mode: 'clip',
          highlight_compression_target_nits: capNits,
        });
        fs.writeFileSync(photo + '.hdrf', JSON.stringify(sidecar));
        report.capNits = capNits;
      }
      assert.notEqual(expectedGrade.denoise?.enabled, true, 'The Canon baseline requires Denoise off');
      report.sidecar = 'curated IMG_0114.CR2.hdrf (Denoise off; copied beside the reused photo)';
    } else if (spec.sidecar) {
      const recipe = JSON.parse(fs.readFileSync(spec.sidecar, 'utf8'));
      assert.equal(recipe.source.fingerprint_sha256, sha256(photo), 'Recipe belongs to a different RAW');
      assert.equal(recipe.denoise?.schema_version, 2, 'Save a current shared-Denoise portrait recipe before rerunning this baseline');
      assert.equal(recipe.denoise.enabled, true, 'The portrait baseline requires shared Denoise on');
      expectedGrade = recipe;
      const grade = {...recipe, source: {...recipe.source, durable_path: null}};
      fs.writeFileSync(photo + '.hdrf', JSON.stringify({format: 'HDR Finisher Photo', schema_version: 1,
        photo_id: crypto.randomUUID().replaceAll('-', ''), source: {filename: path.basename(photo)}, contains_source_pixels: false,
        marks: {rating: 0, pick: 'unmarked', label: '', tags: []}, grade}));
      report.sidecar = 'local-test-media/recipes/steve-DSC05622.json as sidecar grade';
    }
    if (traceMemory) {
      report.avifPreset = avifPreset;
      report.omitDeliveryRecording = harness.omitDeliveryRecording === true;
      assert.ok(report.omitDeliveryRecording, 'Hidden network capture would duplicate the measured transfer');
    }
    memory = sampleMemory();
    if (traceMemory) {
      await captureMain();
      snapshotMain = setInterval(() => captureMain().catch(error => report.errors.push(error.message)), 1000);
    }
    const log = backendLog();
    const page = await browser.newPage();
    page.on('pageerror', error => report.errors.push(error.message));
    if (traceMemory) {
      report.httpErrors = [];
      page.on('response', res => {
        if (res.status() >= 400) report.httpErrors.push({t: Date.now(), status: res.status(), path: new URL(res.url()).pathname});
      });
    }
    await page.addInitScript(trace => {
      window.__baselineFootprint = [];
      window.addEventListener('message', event => {
        const bytes = event.data?.value?.totalBytes;
        if (event.origin !== location.origin || event.data?.type !== 'hdr-memory-pressure' || !Number.isFinite(bytes)) return;
        const row = {t: Date.now(), bytes};
        if (trace) {
          const {sampleId, processes, pressure, gradeBytes, reservedBytes} = event.data.value;
          Object.assign(row, {sampleId, processes, pressure, gradeBytes, reservedBytes});
        }
        window.__baselineFootprint.push(row);
      });
      try { performance.setResourceTimingBufferSize(100000); } catch {}
    }, traceMemory);
    for (const name of ['close', 'crash']) page.on(name, () => console.error(`[baseline] page ${name} at ${new Date().toISOString()}`));
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) console.error(`[baseline] navigated ${frame.url()}`); });
    await page.goto(process.env.HDR_FINISHER_URL, {waitUntil: 'networkidle'});
    await installWatch(page);
    await page.waitForFunction(() => window.HDRFinisherPerformance?.gpuSnapshot?.()?.available === true, null, {timeout: 180000});
    await page.evaluate(() => { state.appPreferences.gradeAutosave = false; });
    await page.waitForTimeout(3000); // Let startup work settle before the timed open.
    await openPhoto(page, photo, log, memory, report, expectedGrade);
    report.gradeNotice = await leaveCuratedGradeNotice(page);
    console.log(JSON.stringify({open: {firstMs: report.open.firstMs, exactMs: report.open.exactMs, session: report.open.session, memory: report.open.memory}}));
    report.zooms = [];
    for (const zoom of zooms) {
      report.zooms.push(await zoomTo(page, zoom, memory));
      console.log(JSON.stringify({zoom: report.zooms.at(-1)}));
    }
    report.zooms.push(await zoomTo(page, 'fit', memory));
    await page.evaluate(() => activateWorkflowTab('grade'));
    await page.waitForTimeout(2000);
    if (batchRecovery) {
      await require('../helpers/canon-batch-recovery.cjs')({
        page, harness, photo, exportsDir, report, format:batchRecovery,
      });
    }
    report.exports = [];
    if (sets > 1) report.exportSets = sets;
    for (const format of Array.from({length: sets}, () => exportFormats).flat()) {
      const row = await exportOnce(page, format, log, memory, photo);
      report.exports.push(row);
      console.log(JSON.stringify({export: {format, wall: row.wallSeconds, route: row.route, retries: row.ceilingRetries.length, status: row.finalStatus, memory: row.memory}}));
      await page.waitForTimeout(3000);
    }
    if (proofFormats.length) {
      report.proofs = [];
      for (const format of proofFormats) {
        const proof = await proofOnce(page, format, log, memory);
        proof.matchingExports = report.exports.filter(exported => exported.format === format)
          .map(exported => ({action: exported.action, hashMatches: exported.sha256 === proof.artifact.sha256}));
        report.proofs.push(proof);
        console.log(JSON.stringify({proof}));
      }
      report.proof = report.proofs[0];
    }
    if (traceMemory) {
      // Preserve both clocks. The page gets cached samples, sometimes more than
      // once. Its receipt time is distinct from the backend's monotonic sample ID.
      const {roles} = await harness.memory();
      await page.waitForTimeout(10000);
      const relay = await page.evaluate(() => window.__baselineFootprint);
      clearInterval(snapshotMain);
      report.windowsMemory = {roles, relay, observer: memory.samples.slice(), main};
      assert.equal(memory.child.exitCode, null, 'Windows observer stopped early');
    }
    if (process.argv.includes('--reopen')) {
      await page.evaluate(async () => {
        activateWorkflowTab('grade');
        await closePhotoInGrade();
        if (state.session) throw Error('Grade did not close');
      });
      const repeat = {};
      await openPhoto(page, photo, log, memory, repeat, expectedGrade);
      report.reopen = repeat.open;
      assert.deepEqual(report.reopen.session.source, report.open.session.source);
      console.log(JSON.stringify({ reopen: { firstMs: report.reopen.firstMs, exactMs: report.reopen.exactMs } }));
    }
    report.wholeRunPeak = memory.peak(0, Date.now());
    if (sets > 1) {
      // Maintain the same open document, with no pressure calls or forced cleanup.
      // Compare each pair against the final fresh Proof of that format.
      const pairs = [];
      for (let i = 0; i < sets; i++) {
        const start = i * exportFormats.length;
        const group = {...report, deliveryAgreement: null, exports: report.exports.slice(start, start + exportFormats.length)};
        try {
          await checkAgreement(group);
        } finally {
          // Keep the failed pair and its measured errors even when agreement throws.
          if (group.deliveryAgreement) {
            pairs.push(...group.deliveryAgreement.pairs);
            report.deliveryAgreement = {...group.deliveryAgreement, pairs};
          }
        }
      }
      const {jobs} = report.deliveryAgreement;
      assert.equal(jobs.length, report.exports.length + report.proofs.length);
      assert.equal(new Set(jobs.flatMap(job => job.gpu_jobs)).size, jobs.length, 'GPU turn reused across sets');
      for (const pair of pairs) assert.deepEqual(pair.differences, [], pair.comparison);
    } else if (checkDelivery) await checkAgreement(report);
    if (traceMemory) checkWindowsMemory(report.windowsMemory);
    // Decode both worker controls after the measured session. Measure JPEG
    // at the actual fallback settings and AVIF at Maximum Fidelity.
    if (batchRecovery) {
      const [cpu, gpu] = report.batchRecovery.cases;
      const pixels = report.batchRecovery.decoded = await compareDecoded(batchRecovery,
        cpu.results[0].output_path, gpu.results[0].output_path);
      assert.ok(pixels.hdr.passed && pixels.sdr.passed, JSON.stringify(pixels));
    }
    report.errors.push(...(harness.deliveryErrors || []));
    if (report.errors.length) throw Error('Renderer errors made this launch invalid');
    report.completed = true;
  } catch (error) {
    if (traceMemory && memory && !report.windowsMemory) {
      report.partialMemory = {observer: memory.samples.slice(), main};
    }
    report.errors.push(String(error.stack || error));
    process.exitCode = 1;
    console.error(error);
  } finally {
    try {
      if (exportsDir) save();
    } finally {
      try {
        clearInterval(snapshotMain);
        memory?.child.kill();
        if (exportsDir) fs.rmSync(exportsDir, {recursive: true, force: true});
        reusePhoto.cleanup();
      } finally {
        // The wrapper already owns Electron even if setup failed before newPage.
        await harness.close();
      }
    }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
