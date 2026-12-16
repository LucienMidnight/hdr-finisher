// Real Electron Save flow and AVIF publication, using only disposable targets.
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {chromium} = require('playwright');
const {resolveInterpretation} = require('./helpers/resolve-interpretation.js');

const harness = global.HDRFinisherElectronTestHarness;
assert.ok(harness, 'Run with tests/run-in-electron.js under the shared GPU lock');

async function json(url, body) {
  const response = await harness.fetch(url, body ? {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
  } : {});
  assert.ok(response.ok, `HTTP ${response.status} at ${url}`);
  return response.json();
}

function assertAvif(file, result, renderer) {
  assert.equal(result.accepted, true, JSON.stringify(result));
  assert.equal(result.renderer, renderer, JSON.stringify(result));
  assert.equal(result.output_path, file);
  const header = fs.readFileSync(file).subarray(4, 12);
  assert.equal(header.toString('ascii'), 'ftypavif');
}

async function run() {
  const parent = process.argv.find(arg => arg.startsWith('--scratch-parent='))?.slice('--scratch-parent='.length);
  const scratch = fs.realpathSync(fs.mkdtempSync(path.join(parent || os.tmpdir(), 'hdr-export-overwrite-')));
  console.log('Testing overwrite protection in', scratch);
  try {
    const browser = await chromium.launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(17000);
    await page.goto(process.env.HDR_FINISHER_URL, {waitUntil: 'networkidle'});
    await page.setInputFiles('#file-input', path.join(__dirname, 'fixtures/hdr_headroom.tiff'));
    await page.waitForFunction(() => state.session?.session_id && !state.importInProgress);
    await resolveInterpretation(page);
    await page.waitForFunction(() => viewerState().status === 'ready');
    const requestPath = `/api/session/${await page.evaluate(() => state.session.session_id)}/export`;
    await page.evaluate(() => activateWorkflowTab('export'));
    await page.selectOption('#export-format', 'avif_gain_map');
    const overwrite = page.getByRole('dialog', {name: 'Overwrite file'})
      .getByRole('button', {name: 'Overwrite', exact: true});
    const exportResponse = () => page.waitForResponse(response =>
      new URL(response.url()).pathname === requestPath && response.request().method() === 'POST');
    const confirm = async () => {
      const [reply] = await Promise.all([exportResponse(), overwrite.click()]);
      return reply;
    };
    const conflict = async (response, file, bytes) => {
      assert.equal(response.status(), 409);
      const {detail} = await response.json();
      assert.equal(detail.code, 'overwrite_required');
      assert.equal(detail.output_path, file);
      const stat = fs.statSync(file, {bigint: true});
      const {device, sha256, ...identity} = detail.overwrite_target;
      assert.equal(sha256, createHash('sha256').update(bytes).digest('hex'));
      // Node and Python report different device numbers on Windows.
      if (process.platform !== 'win32') assert.equal(device, String(stat.dev));
      assert.deepEqual(identity, {inode: String(stat.ino), size: String(stat.size), modifiedNs: String(stat.mtimeNs)});
      assert.deepEqual(fs.readFileSync(file), bytes);
      await overwrite.waitFor();
      return detail.overwrite_target;
    };
    const original = Buffer.from('file that occupied the chosen name');
    const fixedTime = new Date('2025-01-01T00:00:00Z');
    const start = async file => {
      // Test-mode Save dialog returns a path, not permission to overwrite it.
      await harness.selectExportPath(file);
      fs.writeFileSync(file, original);
      fs.utimesSync(file, fixedTime, fixedTime);
      // Export's default workspace shows batch controls. Invoke the same
      // single-photo handler as the Export button, without switching modes.
      const [reply] = await Promise.all([exportResponse(), page.evaluate(() => { void exportCurrentSession(); })]);
      return conflict(reply, file, original);
    };

    await json('/api/delivery/preferences', {force_cpu: false});
    const file = path.join(scratch, 'rival.avif');
    let delivery;
    for (let i = 0; i < 200 && !delivery; i++) {
      delivery = page.context().pages().find(candidate => candidate.url().includes('gpu-delivery.html'));
      if (!delivery) await page.waitForTimeout(50);
    }
    assert.ok(delivery, 'Hidden GPU delivery renderer did not start');
    await delivery.waitForFunction(() => document.readyState === 'complete' && Boolean(window.HDRGpuDeliveryFinishing));
    await delivery.evaluate(() => {
      // Pause a real export after the backend has accepted the approval and
      // received the render job, but before it can encode/publish the AVIF.
      const fetch = window.fetch;
      const gate = window.__overwriteExportGate = {entered: false};
      const released = new Promise(resolve => { gate.release = resolve; });
      window.fetch = async function (url, options) {
        if (!gate.entered && options?.method === 'POST' && /\/api\/delivery\/gpu\/[^/]+\/pixels\/hdr(?:\?|$)/.test(String(url))) {
          gate.entered = true;
          window.fetch = fetch;
          await released;
        }
        return fetch.call(this, url, options);
      };
    });
    const first = await start(file);
    const rival = Buffer.from('different file added by an independent writer during export');
    const [refused] = await Promise.all([confirm(), (async () => {
      await delivery.waitForFunction(() => window.__overwriteExportGate.entered, null, {timeout: 10000});
      try {
        assert.equal((await json(requestPath + '/progress')).running, true);
        assert.deepEqual(fs.readFileSync(file), original);
        const pending = path.join(scratch, 'rival.tmp');
        fs.writeFileSync(pending, rival);
        fs.renameSync(pending, file);
      } finally {
        await delivery.evaluate(() => window.__overwriteExportGate.release());
      }
    })()]);
    const second = await conflict(refused, file, rival);
    assert.notEqual(second.inode, first.inode);
    assert.deepEqual(refused.request().postDataJSON().overwrite_target, first);
    const replaced = await confirm();
    assert.equal(replaced.status(), 200);
    assert.deepEqual(replaced.request().postDataJSON().overwrite_target, second);
    assertAvif(file, await replaced.json(), 'gpu');
    await overwrite.waitFor({state: 'hidden'});
    await page.waitForFunction(file => state.lastExportPath === file, file);

    await json('/api/delivery/preferences', {force_cpu: true});
    // An external editor changes the same file while the prompt is open.
    // Leave the file ID, byte count and timestamp exactly as approved.
    const edited = path.join(scratch, 'edited.avif');
    const before = await start(edited);
    const changed = Buffer.from(original);
    changed[changed.length - 1] ^= 1;
    fs.writeFileSync(edited, changed);
    fs.utimesSync(edited, fixedTime, fixedTime);
    const stale = await confirm();
    assert.deepEqual(stale.request().postDataJSON().overwrite_target, before);
    const after = await conflict(stale, edited, changed);
    assert.notEqual(after.sha256, before.sha256);
    assert.deepEqual(after, {...before, sha256: after.sha256});
    await page.getByRole('dialog', {name: 'Overwrite file'}).getByRole('button', {name: 'Cancel'}).click();
    await page.waitForFunction(() => !els.exportConfirmButton.disabled);
    assert.deepEqual(fs.readFileSync(edited), changed);
    assert.equal(fs.readdirSync(scratch).some(name => name.startsWith('.hdr-export-')), false);
    console.log('PASS same-size edit required a new approval and survived Cancel.');

    const ordinary = path.join(scratch, 'approved.avif');
    const identity = await start(ordinary);
    const approved = await confirm();
    assert.equal(approved.status(), 200);
    assert.deepEqual(approved.request().postDataJSON().overwrite_target, identity);
    assertAvif(ordinary, await approved.json(), 'cpu');
    console.log('PASS: CPU overwrite published after approval. An in-flight GPU overwrite preserved the rival until a second approval, then published AVIF.');
  } finally {
    await harness.close();
    fs.rmSync(scratch, {recursive: true, force: true});
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
