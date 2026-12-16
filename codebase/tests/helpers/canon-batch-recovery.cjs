// V1-015. Exercise the real one-photo worker and cancel only after confirmed rows.
// Installed in the disposable delivery window. The application code is untouched.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {pythonExecutable} = require('../../tools/lib/platform.cjs');
const {ACTION_HEADER} = require('../../frontend/diagnostics.js');

module.exports = async function checkCanonBatch({page, harness, photo, exportsDir, report, format}) {
  const hidden = page.context().pages().find(p => p.url().endsWith('/static/gpu-delivery.html'));
  assert.ok(hidden);
  const api = async (url, data, action = crypto.randomUUID()) => {
    const reply = await harness.fetch(url, {method: data ? 'POST' : 'GET',
      headers: {'Content-Type':'application/json', [ACTION_HEADER]:action},
      ...(data ? {body:JSON.stringify(data)} : {})});
    assert.ok(reply.ok, await reply.clone().text());
    return reply.json();
  };
  const settings = await page.evaluate(format => {
    activateWorkflowTab('export');
    els.exportFormat.value = format;
    els.exportFormat.dispatchEvent(new Event('change', {bubbles:true}));
    applyExportPreset(format, format === 'avif_gain_map' ? 'maximum_fidelity' : 'web_default');
    els.exportMetadataPolicy.value = 'none';
    els.exportDithering.value = 'off';
    const s = currentExportSettings();
    for (const key of ['output_path','path_grant','overwrite','overwrite_target','edit_revision','editing_measurements'])
      delete s[key];
    return s;
  }, format);
  const summary = report.batchRecovery = {format, settings, cases: []};
  if (format === 'avif_gain_map') {
    assert.equal(settings.quality, 100);
    assert.equal(settings.avif_gain_map_quality, 100);
    assert.equal(settings.avif_bit_depth, 12);
    assert.equal(settings.avif_chroma_subsampling, '444');
    assert.equal(settings.avif_gain_map_chroma_subsampling, '444');
    assert.equal(settings.avif_gain_map_scale, 'full');
  }
  const receiptPath = process.env.HDR_FINISHER_TEST_DELIVERY_BOUNDARIES;
  const readReceipts = () => fs.existsSync(receiptPath)
    ? fs.readFileSync(receiptPath, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
  await hidden.evaluate(() => {
    const send = window.fetch;
    window.__restoreCanon = () => { window.fetch = send; };
    window.fetch = async function(url, options) {
      const state = window.__canon;
      const target = new URL(url, location.href);
      const match = target.pathname.match(/^\/api\/delivery\/gpu\/([^/]+)\/pixels\/(hdr|sdr)$/);
      if (state && match && options?.method === 'POST') {
        const [, id, lane] = match;
        const row = Number(target.searchParams.get('row'));
        const n = Number(target.searchParams.get('rows'));
        const entry = state.jobs[id] ||= {hdr:0, sdr:0};
        if (row !== entry[lane] || !Number.isInteger(n) || n < 1 || n > 32 ||
            options.body.byteLength !== n * 3464 * 16) state.badRows = true;
        if (!state.trigger && lane === state.lane && row === 64) {
          // Only count accepted rows. Pause after the first two responses.
          state.trigger = {id, lane, row, at:Date.now()};
          if (state.mode === 'cancel') {
            await new Promise(resolve => { window.__releaseCanon = resolve; });
          } else if (state.mode === 'disconnect') {
            // Interrupt the next real POST after two acknowledged transfers.
            const controller = new AbortController();
            const pending = send(url, {...options, signal:controller.signal});
            controller.abort(new DOMException('Interrupted row transfer', 'AbortError'));
            return pending;
          } else if (state.mode === 'invalid') {
            const pixels = new Uint8Array(options.body.buffer, options.body.byteOffset, options.body.byteLength).slice().buffer;
            new DataView(pixels).setFloat32(16, lane === 'hdr' ? 1e38 : 1.01, true);
            options = {...options, body:pixels};
          }
        }
        const response = await send(url, options);
        if (response.ok) entry[lane] += n;
        return response;
      }
      return send(url, options);
    };
  });
  const seen = new Set();
  const run = async (mode, lane = null) => {
    const action = crypto.randomUUID();
    const dir = fs.mkdtempSync(path.join(exportsDir, 'batch-'));
    const row = {mode, lane, action, directory:dir};
    summary.cases.push(row);
    const forced = mode === 'cpu';
    await api('/api/delivery/preferences', {force_cpu:forced});
    await hidden.evaluate(({mode,lane}) => {
      window.__canon = {mode, lane, jobs:{}, trigger:null};
      window.__releaseCanon = null;
    }, {mode,lane});
    await harness.selectExportDirectory(dir);
    const selection = await page.evaluate(() => desktop.chooseBatchExportDirectory(''));
    assert.equal(path.resolve(selection.path), dir);
    const started = row.startedAt = Date.now();
    let job = await api('/api/batch-export', {paths:[photo], directory:dir, path_grant:selection.grant,
      preset:{name:'Canon recovery', versions:[{name:'Test', settings, pattern:'{filename}_{version}'}]}}, action);
    const url = '/api/batch-export/' + job.id;
    try {
      while (!['finished','cancelled','failed'].includes(job.state)) {
        if (Date.now() - started > 180000) throw Error('Canon batch action stalled');
        if (mode === 'cancel' && !row.cancelRequested && await hidden.evaluate(() => !!window.__canon.trigger)) {
          row.cancelRequested = Date.now();
          job = await api(url, {action:'cancel'});
          row.cancelReply = job.state;
          await hidden.evaluate(() => window.__releaseCanon());
        }
        await page.waitForTimeout(mode === 'cancel' ? 50 : 200);
        job = await api(url);
      }
    } finally {
      if (!['finished','cancelled','failed'].includes(job.state)) await api(url, {action:'cancel'});
    }
    row.finishedAt = Date.now();
    row.wallSeconds = (row.finishedAt - started) / 1000;
    if (row.cancelRequested) row.cancelMs = row.finishedAt - row.cancelRequested;
    row.state = job.state;
    row.results = job.results;
    row.transfer = await hidden.evaluate(() => window.__canon);
    row.files = fs.readdirSync(dir);
    row.receipts = readReceipts().filter(r => r.action === action);
    console.log('[Canon batch]', mode, lane, job.state, row.wallSeconds, job.results[0]?.renderer, job.results[0]?.fallback_reason);
    assert.ok(!row.transfer.badRows, 'Noncontiguous or oversized transfer');
    const ids = Object.keys(row.transfer.jobs);
    assert.equal(ids.length, forced ? 0 : 1, JSON.stringify(row));
    if (!forced) {
      assert.ok(!seen.has(ids[0]), 'GPU job reused');
      seen.add(ids[0]);
    }
    if (lane) assert.equal(row.transfer.trigger?.row, 64);
    if (mode === 'cancel') {
      assert.ok(['cancelling','cancelled'].includes(row.cancelReply));
      assert.equal(job.state, 'cancelled');
      assert.deepEqual(job.results, []);
      assert.deepEqual(row.files, []);
      assert.ok(!row.receipts.some(r => r.accepted));
      return;
    }
    assert.equal(job.state, 'finished');
    assert.equal(job.results.length, 1);
    const result = job.results[0];
    assert.equal(result.outcome, 'exported', JSON.stringify(result));
    assert.equal(result.renderer, mode === 'gpu' ? 'gpu' : 'cpu', JSON.stringify(result));
    if (mode === 'disconnect') assert.equal(result.fallback_reason, 'Interrupted row transfer');
    if (mode === 'invalid') assert.match(result.fallback_reason, new RegExp('invalid ' + lane + ' pixels', 'i'));
    if (mode === 'gpu') assert.ok(!result.fallback_reason);
    if (forced) assert.match(result.fallback_reason, /CPU forced/i);
    if (mode === 'gpu') assert.deepEqual(row.transfer.jobs[ids[0]], {hdr:5202, sdr:5202});
    assert.equal(path.dirname(result.output_path), dir);
    assert.deepEqual(row.files, [path.basename(result.output_path)]);
    assert.equal(row.receipts.length, 1);
    const [receipt] = row.receipts;
    assert.equal(receipt.accepted, true);
    assert.deepEqual(receipt.gpu_jobs, ids);
    assert.equal(receipt.renderer, result.renderer);
    assert.equal(receipt.fallback_reason, result.fallback_reason);
    if (!forced) assert.deepEqual(receipt.transfers,
      [{output:[3464,5202], streamed:false, row_upload:true, socket_rows:false, direct_rows:true}]);
    assert.ok(receipt.attempts.length);
    const hash = crypto.createHash('sha256').update(fs.readFileSync(result.output_path)).digest('hex');
    assert.equal(hash, receipt.file_sha256);
    const dimensions = execFileSync(pythonExecutable(), ['-c',
      'from PIL import Image; import json,sys; print(json.dumps(Image.open(sys.argv[1]).size))',
      result.output_path], {encoding:'utf8', timeout:10000});
    assert.deepEqual(JSON.parse(dimensions), [3464,5202]);
    return receipt;
  };
  const same = (actual, reference) => {
    assert.deepEqual(actual.source, reference.source);
    assert.deepEqual(actual.sdr_reference, reference.sdr_reference);
    assert.deepEqual(actual.attempts, reference.attempts);
    assert.equal(actual.file_sha256, reference.file_sha256);
  };
  try {
    const cpu = await run('cpu');
    const gpu = await run('gpu');
    assert.deepEqual(gpu.source, cpu.source);
    assert.deepEqual(gpu.sdr_reference, cpu.sdr_reference);
    if (format === 'avif_gain_map') {
      // Use both cancellation points and one of each fault with the slower 12-bit encoder.
      await run('cancel', 'hdr');
      await run('cancel', 'sdr');
      same(await run('disconnect', 'hdr'), cpu);
      same(await run('invalid', 'sdr'), cpu);
      same(await run('gpu'), gpu);
    } else {
      for (const lane of ['hdr','sdr']) {
        await run('cancel', lane);
        same(await run('gpu'), gpu);
        same(await run('disconnect', lane), cpu);
        same(await run('invalid', lane), cpu);
        same(await run('gpu'), gpu);
      }
    }
    // The worker log is forwarded by the parent when the child exits.
    // Its rejection must name this job and the injected pixel, never a prior failure.
    const lines = fs.readFileSync(path.join(harness.userDataDirectory, 'logs/backend.log'), 'utf8').split('\n');
    const events = lines.flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } });
    for (const row of summary.cases) {
      const records = events.filter(event => event.action === row.action);
      const rejected = records.filter(event => event.event === 'gpu_delivery_rejected');
      assert.equal(rejected.length, row.mode === 'invalid' ? 1 : 0);
      if (row.mode === 'invalid') {
        const [detail] = rejected;
        row.rejection = detail;
        assert.equal(detail.job, row.transfer.trigger.id);
        assert.equal(detail.lane, row.lane);
        assert.equal(detail.count, 1);
        assert.deepEqual(detail.first_xy, [1, 64]);
        assert.ok(detail.max_value > detail.limit);
      }
      if (row.mode === 'cancel') {
        assert.ok(records.some(event => event.event === 'batch_control' && event.reason === 'batch_cancel'));
        assert.ok(!records.some(event => event.event === 'batch_rendition_finished'));
      }
    }
    // Recheck after later jobs to catch publication delayed beyond Cancel.
    for (const row of summary.cases.filter(r => r.mode === 'cancel'))
      assert.deepEqual(fs.readdirSync(row.directory), []);
  } finally {
    await hidden.evaluate(() => window.__restoreCanon());
    await api('/api/delivery/preferences', {force_cpu:false});
  }
};
