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

// Both actual finishers receive the same pre-highlight float32 input.
async function verifyCeilingBoundary(delivery) {
  await delivery.waitForFunction(() => Boolean(window.HDRGpuDeliveryFinishing && window.HDRWebGPUPreview));
  const results = await delivery.evaluate(async () => {
    const gpu = new HDRWebGPUPreview(document.createElement('canvas'));
    if (!await gpu.initialize()) throw new Error(gpu.detail);
    const {indices: P, count} = window.HDRGpuParamLayout;
    // The creative pass normally allocates these bindings before finishing.
    // This fixture starts after that pass and does not use any curves.
    gpu.ensureStorageBuffers(count * Float32Array.BYTES_PER_ELEMENT, 16);
    const output = [];
    try {
      for (const white of [100, 203]) {
        const ceiling = 400;
        const target = ceiling * .18 / white;
        const audit = [0.716458797454834, 0.5566814541816711, 0.7165409922599792];
        const vectors = [audit.map(value => value * 100 / white), [target, target, target],
          [target * 1.2, 0, 0], [0, target * 1.2, 0], [0, 0, target * 1.2],
          [target * .25, target * .25, target * .25]];
        const width = vectors.length, height = 1;
        const params = new Float32Array(count);
        params[P.HDR_LANE] = 1;
        params[P.HIGHLIGHT_MODE] = 3;
        params[P.HIGHLIGHT_TARGET] = target;
        params[P.HIGHLIGHT_TARGET_NITS] = ceiling;
        params[P.PROJECT_REFERENCE_WHITE_NITS] = white;
        const job = { output: [width, height], params, finishing: { sharpening: 'off' },
          adjustments: { hdr: {} } };
        for (const streamed of [false, true]) {
          const runner = new HDRGpuDeliveryFinishing(gpu, async () => {});
          try {
            const capture = runner.texture(width, height);
            gpu.device.queue.writeTexture({ texture: capture }, new Float32Array(vectors.flatMap(rgb => [...rgb, 1])),
              { bytesPerRow: width * 16 }, [width, height]);
            let rgba;
            if (streamed) {
              await runner.finishRows(capture, job, 'hdr', (_row, _count, pixels) => { rgba = [...pixels]; });
            } else {
              await runner.initialize();
              rgba = [...await runner.read(await runner.finish(capture, job, 'hdr'))];
            }
            output.push({ white, ceiling, streamed, rgb: vectors.map((_, i) => rgba.slice(i * 4, i * 4 + 3)) });
          } finally {
            runner.destroy();
          }
        }
      }
      return output;
    } finally {
      gpu.device.destroy();
    }
  });
  assert.equal(results.length, 4);
  const checked = execFileSync(pythonExecutable(), ['-c', `
import json, sys
import numpy as np
from hdr_finisher.adjustments import hdr_output_peak_nits
from hdr_finisher.gpu_delivery import _validate_delivery_rgb
peaks = []
for row in json.load(sys.stdin):
    rgb = np.asarray([row["rgb"]], np.float32)
    job = {"id": "audit-ceiling-boundary", "white": row["white"], "finishing": {"sharpening": "off"}}
    _validate_delivery_rgb(rgb, "hdr", job, ceiling=row["ceiling"])
    peak = float(hdr_output_peak_nits(rgb, row["white"]).max())
    assert row["ceiling"] * .99 < peak <= row["ceiling"], (row, peak)
    peaks.append({"white": row["white"], "streamed": row["streamed"], "peak": peak})
print(json.dumps(peaks))`], {
    cwd: root, env: {...process.env, PYTHONPATH: path.join(root, 'backend')},
    input: JSON.stringify(results), encoding: 'utf8',
  });
  console.log(JSON.stringify({ exactBoundary: JSON.parse(checked) }));
}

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
    if (process.argv.includes('--ceiling-boundary')) {
      await verifyCeilingBoundary(delivery);
      return;
    }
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
