// Test-only readback faults in the hidden real Electron delivery renderer.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {chromium} = require('playwright');
const {pythonExecutable} = require('../tools/lib/platform.cjs');
const {ACTION_HEADER} = require('../frontend/diagnostics.js');

const harness = global.HDRFinisherElectronTestHarness;
assert.ok(harness, 'Run with tests/run-in-electron.js under the shared GPU lock');
const root = path.resolve(__dirname, '..');
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

async function run() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'hdr-guard-delivery-test-'));
  const receipt = [];
  try {
    const file = path.join(scratch, 'gradient.tiff');
    execFileSync(pythonExecutable(), ['tests/helpers/gpu_delivery_fixture.py', 'make', file], {
      cwd: root, env: {...process.env, PYTHONPATH: path.join(root, 'backend')},
    });
    const browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(process.env.HDR_FINISHER_URL);
    const api = async (url, payload, method = 'POST', action) => {
      const result = await harness.fetch(url, {method,
        headers: {'Content-Type': 'application/json', ...(action ? {[ACTION_HEADER]: action} : {})},
        ...(payload === undefined ? {} : {body: JSON.stringify(payload)})});
      assert.ok(result.ok, await result.clone().text());
      return result.json();
    };
    const grant = await page.evaluate(source => window.hdrFinisherDesktop.grantSourcePath(source), file);
    const {session: {session_id: id}} = await api('/api/desktop/session', {grant: grant.grant});
    const state = await api('/api/session/' + id + '/edit-state', undefined, 'GET');
    const {hdr, sdr} = state.document.global_adjustments;
    hdr.highlight_section_enabled = false;
    Object.assign(sdr, {highlight_section_enabled: true, highlight_compression_mode: 'peak_fit',
      highlight_compression_peak_measurement: 'maximum'});
    await api('/api/session/' + id + '/edit-state?expected_revision=' + state.revision, state.document, 'PUT');

    let delivery;
    for (let i = 0; i < 200 && !delivery; i++) {
      delivery = page.context().pages().find(p => p.url().includes('gpu-delivery.html'));
      if (!delivery) await page.waitForTimeout(50);
    }
    assert.ok(delivery, 'Hidden delivery renderer did not start');
    await delivery.evaluate(() => {
      const check = window.__deliveryGuardCheck = {fault: null, seen: [], injected: 0};
      const finishing = HDRGpuDeliveryFinishing.prototype;
      const laneFor = new WeakMap();
      const inject = (lane, pixels) => {
        if (check.fault === lane && !check.injected) {
          pixels[4] = lane === 'hdr' ? 1e38 : 1.01;
          check.injected += 1;
        }
        return pixels;
      };
      const finish = finishing.finish;
      finishing.finish = async function(capture, job, lane) {
        check.seen.push([job.id, lane]);
        const texture = await finish.call(this, capture, job, lane);
        laneFor.set(texture, lane);
        return texture;
      };
      const read = finishing.read;
      finishing.read = async function(texture, sendRows) {
        const lane = laneFor.get(texture);
        if (sendRows) return read.call(this, texture, (row, rows, pixels) => sendRows(row, rows, inject(lane, pixels)));
        return inject(lane, await read.call(this, texture));
      };
      const finishRows = finishing.finishRows;
      finishing.finishRows = async function(capture, job, lane, sendRows) {
        check.seen.push([job.id, lane]);
        return finishRows.call(this, capture, job, lane, (row, rows, pixels) => sendRows(row, rows, inject(lane, pixels)));
      };
      const peak = HDRWebGPUPreview.prototype.runPeakReduction;
      HDRWebGPUPreview.prototype.runPeakReduction = function(...args) {
        const validate = args[8];
        if (validate && check.fault === 'anchor' && !check.injected) {
          args[8] = () => { check.injected += 1; validate(1e38); };
        }
        return peak.apply(this, args);
      };
    });

    let cpu, gpu;
    for (const [name, fault, forced] of [
      ['forced-cpu', null, true], ['valid-before', null, false], ['hdr', 'hdr', false],
      ['sdr', 'sdr', false], ['anchor', 'anchor', false], ['valid-after', null, false],
    ]) {
      await api('/api/delivery/preferences', {force_cpu: forced});
      await delivery.evaluate(fault => Object.assign(window.__deliveryGuardCheck, {fault, seen: [], injected: 0}), fault);
      const file = path.join(scratch, name + '.jpg');
      await harness.selectExportPath(file);
      const destination = await page.evaluate(() => window.hdrFinisherDesktop.chooseExportPath({extension: 'jpg', suggestedName: 'guard.jpg'}));
      const action = 'delivery-guard-' + name;
      const result = await api('/api/session/' + id + '/export', {
        format: 'jpeg_ultrahdr', quality: 95, dithering: 'off', guarantee_hdr_peak: false,
        metadata_policy: 'none', output_path: file, path_grant: destination.grant,
      }, 'POST', action);
      assert.ok(result.accepted, JSON.stringify(result));
      assert.equal(result.renderer, forced || fault ? 'cpu' : 'gpu', JSON.stringify(result));
      const hash = sha(file);
      if (forced) cpu = hash;
      else if (fault) assert.equal(hash, cpu, name + ' fallback changed the forced-CPU file');
      else if (gpu) assert.equal(hash, gpu, 'Unmodified GPU take changed');
      else gpu = hash;

      const {seen, injected} = await delivery.evaluate(() => window.__deliveryGuardCheck);
      assert.equal(new Set(seen.map(([job]) => job)).size, forced ? 0 : 1, 'Expected one independent GPU turn');
      assert.equal(injected, fault ? 1 : 0);
      let rejection = null;
      if (fault) {
        const log = path.join(harness.userDataDirectory, 'logs/backend.log');
        const deadline = Date.now() + 5000;
        while (!rejection && Date.now() < deadline) {
          rejection = fs.readFileSync(log, 'utf8').split('\n').map(line => {
            try { return JSON.parse(line); } catch { return null; }
          }).find(row => row?.action === action && row.event === 'gpu_delivery_rejected');
          if (!rejection) await new Promise(resolve => setTimeout(resolve, 25));
        }
        assert.ok(rejection, 'No rejection in backend.log for ' + fault);
        assert.equal(rejection.lane, fault === 'hdr' ? 'hdr' : 'sdr');
        assert.equal(rejection.count, 1);
        assert.deepEqual(rejection.first_xy, fault === 'anchor' ? null : [1, 0]);
        assert.ok(rejection.max_value > rejection.limit);
      }
      receipt.push({name, renderer: result.renderer, fallbackReason: result.fallback_reason,
        sha256: hash, gpuJobs: [...new Set(seen.map(([job]) => job))], rejection});
    }
    console.log(JSON.stringify({deliveryGuard: receipt}));
  } finally {
    fs.rmSync(scratch, {recursive: true, force: true});
    await harness.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
