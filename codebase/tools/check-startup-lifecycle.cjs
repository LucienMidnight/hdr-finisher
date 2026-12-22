// Run through gpu-run-lock.py. Empty-app launch/quit regression, not a GPU driver.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const assert = require('node:assert/strict');
const { Worker } = require('node:worker_threads');
const { installOwnedLaunches, stopOwnedLaunches } = require('../tests/owned-electron-launch.cjs');
installOwnedLaunches();
const { _electron } = require('playwright');
const { listProcesses, treeOf, stopProcessTree } = require('../tests/release/process-tree.cjs');
const desktop = path.resolve(__dirname, '../desktop');
const out = path.resolve(__dirname, process.env.HDR_STARTUP_OUTPUT || '../output/startup-lifecycle');
fs.mkdirSync(out, { recursive: true });
const samples = [];
async function checkRuntime(app, page) {
  const runtime = await app.evaluate(({ app, webContents }, url) => {
    const main = webContents.getAllWebContents().find(contents => contents.getURL() === url);
    const pid = main.getOSProcessId();
    const { sandboxed } = app.getAppMetrics().find(item => item.pid === pid);
    const { electron, chrome, node } = process.versions;
    return { electron, chrome, node, sandboxed, disabled: app.commandLine.hasSwitch('no-sandbox') };
  }, page.url());
  assert.equal(runtime.electron, require('../desktop/package.json').devDependencies.electron);
  assert.equal(runtime.disabled, false);
  // Electron reports OS sandbox status only on macOS and Windows.
  if (process.platform !== 'linux') assert.equal(runtime.sandboxed, true);
  const bridge = await page.evaluate(async () => ({
    version: (await window.hdrFinisherDesktop.environment()).electronVersion,
    frozen: Object.isFrozen(window.hdrFinisherDesktop),
    node: typeof window.process !== 'undefined' || typeof window.require !== 'undefined',
  }));
  assert.deepEqual(bridge, { version: runtime.electron, frozen: true, node: false });
  return runtime;
}

async function run(index, failure = false) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'hdr-finisher-test-startup-'));
  let app, captured = [], usable_ms, healthy_ms, quit_ms, runtime;
  const start = Date.now();
  try {
    const env = { ...process.env, HDR_FINISHER_TEST_MODE: '1', HDR_FINISHER_USER_DATA_DIR: profile };
    delete env.ELECTRON_RUN_AS_NODE;
    if (failure) env.HDR_FINISHER_PYTHON = path.join(profile, 'missing-python.exe');
    app = await _electron.launch({ executablePath: require(path.join(desktop,'node_modules/electron')), args: [desktop], chromiumSandbox: true, env, timeout: 150000 });
    const pid = app.process().pid;
    if (failure) {
      await new Promise(resolve => app.process().once('exit', resolve));
      if (app.process().exitCode !== 1) throw Error('Failure launch did not exit with code 1');
    } else {
      const page = await require("../tests/electron-initial-load").waitForMainWindow(app);
      await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+/, { timeout: 150000 });
      await require("../tests/electron-initial-load").waitForInitialLoad(app, page);
      await page.waitForFunction(() => {
        const library = document.querySelector('#library-frame')?.contentWindow;
        const add = library?.document.querySelector('#empty-add');
        return document.visibilityState === 'visible' && library?.HDRLibrary
          && add && !add.disabled && add.getClientRects().length > 0;
      });
      usable_ms = Date.now() - start;
      const health = await page.evaluate(() => fetch('/health').then(r=>r.json()));
      if (health.status !== 'ok') throw Error('Unhealthy backend');
      healthy_ms = Date.now() - start;
      runtime = await checkRuntime(app, page);
      captured = treeOf(listProcesses(), [{ pid, created: start }]);
      const quitting = Date.now();
      await app.close();
      quit_ms = Date.now() - quitting;
    }
    const report = stopProcessTree(captured);
    if (report.survivors.length || report.notes.length) throw Error(JSON.stringify(report));
    samples.push({ index, failure, runtime, usable_ms, healthy_ms, quit_ms, elapsed_ms: Date.now() - start, processes: captured, survivors: report.survivors });
  } finally {
    stopOwnedLaunches();
    const logs = path.join(profile, 'logs/backend.log');
    if (fs.existsSync(logs)) fs.copyFileSync(logs, path.join(out, `${index}.log`));
    fs.writeFileSync(path.join(out,'report.json'), JSON.stringify(samples,null,2));
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:5});
  }
  console.log(JSON.stringify(samples.at(-1)));
}
(async () => {
  // Two independent busy workers keep moderate CPU activity throughout imports.
  const workers = Array.from({length:process.argv.includes("--quiet") ? 0 : 2},()=>new Worker('for(;;) Math.sqrt(Math.random())',{eval:true}));
  try {
    const count = Number(process.env.HDR_STARTUP_REPEATS || 10);
    for (let i=1;i<=count;i++) await run(i);
    // Missing executable must quit without needing a person to dismiss a modal.
    try { await run('missing-backend', true); }
    catch (error) {
      // Playwright may reject if the app exits before its debugger connects.
      const log = fs.readFileSync(path.join(out,'missing-backend.log'),'utf8');
      if (!log.includes('startup_failed') || !log.includes('ENOENT')) throw error;
      console.log('Missing-backend launch failed promptly with ENOENT; no modal wait.');
    }
  } finally { await Promise.all(workers.map(worker=>worker.terminate())); }
})().catch(error=>{console.error(error);process.exitCode=1});
