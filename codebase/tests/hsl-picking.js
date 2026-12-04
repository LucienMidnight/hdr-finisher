const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { photosPath } = require('./helpers/photos-root.cjs');
const reusePhoto = require('./helpers/reuse-test-photo.cjs');

async function ready(page) {
  await page.waitForFunction(() => state.acceptedPresentation?.exact
    && viewerState().status === 'ready' && !state.gpuDraftInFlight
    && !state.globalEditDirty && !state.globalEditSyncPending, null, { timeout: 120000 });
}

async function photoCursor(page, point) {
  return page.evaluate(({ x, y }) => {
    const hit = document.elementFromPoint(x, y);
    if (!hit || !els.previewPrimaryPane.contains(hit)) throw Error('Test point is not on the photo');
    return getComputedStyle(hit).cursor;
  }, point);
}

async function assertNotPicking(page, point, reason) {
  await page.waitForFunction(() => !hslUI.picker && !els.previewPrimaryPane.classList.contains('photo-pick-armed'));
  assert.doesNotMatch(await photoCursor(page, point), /data:image\/svg\+xml/, reason);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  try {
    assert.equal(await page.evaluate(() => Boolean(hslUI.stroke || state.localPointerGesture?.type === 'luminance_sample')), false, reason);
  } finally { await page.mouse.up(); }
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  const samples = [];
  const results = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') console.error(message.text()); });
  page.on('response', async response => {
    if (/\/(hsl-sample|local-hue-sample)$/.test(response.url())) {
      try { samples.push({ status: response.status(), request: response.request().postDataJSON(), result: await response.json() }); } catch {}
    }
  });
  try {
    await page.goto(process.env.HDR_FINISHER_URL || 'http://127.0.0.1:8765');
    await page.waitForFunction(() => state.gpuPreview?.available);
    const source = photosPath('D:/Photos/HDR Test Images/DSC00264.ARW');
    const photo = reusePhoto(source, path.resolve('output/hsl-h1/DSC00264.ARW'));
    await page.evaluate(async photo => {
      state.appPreferences.gradeAutosave = false;
      await openDesktopSelection({ kind: 'source', ...await desktop.grantSourcePath(photo) });
      activateWorkflowTab('grade');
      document.querySelector('[data-group="hsl"]').classList.remove('collapsed');
    }, photo);
    await ready(page);
    for (const lane of ['hdr', 'sdr']) {
      await page.evaluate(async lane => { setGradeMode('global'); await switchLane(lane); }, lane);
      await ready(page);
      const probe = await page.evaluate(async () => {
        const positions = [];
        for (let row = 1; row < 5; row++) for (let column = 1; column < 5; column++) positions.push({ x: column / 5, y: row / 5 });
        const sample = await hslFetchStage(hslUI.panels[0], positions);
        const colors = sample.samples.map(rgb => HDRHSL.describe(rgb));
        const index = colors.reduce((best, color, index) => color.relativeChroma > colors[best].relativeChroma ? index : best, 0);
        const box = activePreviewElement().getBoundingClientRect();
        return { hue: colors[index].hue, x: box.left + box.width * positions[index].x, y: box.top + box.height * positions[index].y };
      });
      const globalPanel = page.locator('#hsl-global-panel');
      await globalPanel.getByRole('button', { name: 'All channel', exact: true }).click();
      await globalPanel.getByRole('button', { name: 'Pick', exact: true }).click();
      const colorResponse = page.waitForResponse(response => response.url().endsWith('/hsl-sample'));
      await page.mouse.click(probe.x, probe.y);
      const color = await (await colorResponse).json();
      await page.waitForFunction(() => !hslUI.panels[0].sampling);
      const picked = await page.evaluate(() => ({ recipe: hslChannel(hslUI.panels[0]).recipe, kind: hslChannel(hslUI.panels[0]).kind, notice: hslUI.panels[0].host.querySelector('.hsl-notice').textContent }));
      assert.equal(picked.kind, 'custom');
      const expectedHue = require('../frontend/hsl-engine.js').describe(color.samples[0]).hue;
      assert.ok(Math.abs(picked.recipe.ranges[0].center - expectedHue) < 1e-6, 'The clicked pixel determines the picked hue');
      await globalPanel.getByRole('button', { name: 'Stop picking', exact: true }).click();
      await ready(page);
      const handle = globalPanel.locator('[data-hsl-handle="move"][tabindex]').first();
      await globalPanel.locator('svg').evaluate(element => element.scrollIntoView({ block: 'center' }));
      const handleBox = await handle.boundingBox();
      assert.ok(handleBox, 'Picked hue has a visible wheel gizmo');
      await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(handleBox.x + handleBox.width / 2 + 15, handleBox.y + handleBox.height / 2 + 15, { steps: 4 });
      await page.mouse.up();
      await ready(page);
      assert.notEqual(await page.evaluate(() => hslChannel(hslUI.panels[0]).recipe.ranges[0].center), expectedHue, 'Dragging the wheel updates the hue');
      const beforeCancel = await page.evaluate(() => JSON.stringify(hslChannel(hslUI.panels[0]).recipe));
      await globalPanel.getByRole('button', { name: 'Pick', exact: true }).click();
      await page.evaluate(() => {
        globalThis.h1Fetch = window.fetch;
        globalThis.h1SampleReceived = false;
        window.fetch = async (...args) => {
          const response = await globalThis.h1Fetch(...args);
          if (String(args[0]).endsWith('/hsl-sample')) {
            globalThis.h1SampleReceived = true;
            await new Promise(resolve => { globalThis.h1ReleaseSample = resolve; });
          }
          return response;
        };
      });
      await page.mouse.click(probe.x, probe.y);
      await page.waitForFunction(() => globalThis.h1SampleReceived);
      assert.match(await photoCursor(page, probe), /data:image\/svg\+xml/, 'Armed HSL puts the pipette on the photo');
      const globalFold = page.locator('[data-group="hsl"] .group-toggle');
      await globalFold.click();
      assert.equal(await globalFold.getAttribute('aria-expanded'), 'false');
      await page.evaluate(() => { window.fetch = globalThis.h1Fetch; globalThis.h1ReleaseSample(); });
      await page.waitForFunction(() => !hslUI.panels[0].sampling);
      assert.equal(await page.evaluate(() => JSON.stringify(hslChannel(hslUI.panels[0]).recipe)), beforeCancel, 'Collapse discards the delayed sample');
      await assertNotPicking(page, probe, 'Collapsed HSL cannot sample');
      await globalFold.click();
      await assertNotPicking(page, probe, 'Reopening HSL does not rearm the picker');
      const globalPick = globalPanel.getByRole('button', { name: 'Pick', exact: true });
      await globalPick.click();
      const globalBypass = page.getByRole('button', { name: 'Toggle HSL preview', exact: true });
      await globalBypass.click();
      assert.equal(await globalPick.isDisabled(), true);
      await assertNotPicking(page, probe, 'Bypassed Global HSL cannot sample');
      await globalBypass.click();
      await assertNotPicking(page, probe, 'Re-enabling Global HSL does not rearm the picker');
      if (lane === 'hdr') {
        await globalPick.click();
        await page.locator('[data-workflow-tab="proof"]').click();
        await page.locator('[data-workflow-tab="grade"]').click();
        await ready(page);
        await assertNotPicking(page, probe, 'Returning to Grade does not rearm Global HSL');
      }
      await globalPick.click();
      await page.keyboard.press('Escape');
      await assertNotPicking(page, probe, 'Escape cancels Global HSL');
      await page.locator('#grade-mode-local').click();
      await page.locator('[data-local-tool="hue_range"]').click();
      await page.waitForFunction(() => selectedMaskLeaf()?.type === 'hue_range');
      assert.equal(await page.evaluate(() => getComputedStyle(els.localMaskOverlay).pointerEvents), 'auto');
      await page.mouse.move(probe.x, probe.y);
      await page.mouse.down();
      assert.equal(await page.evaluate(() => state.localPointerGesture?.type), 'luminance_sample');
      await page.mouse.move(probe.x + 12, probe.y, { steps: 4 });
      const gizmo = await page.evaluate(() => {
        renderLocalMaskOverlay();
        const canvas = els.localMaskOverlay;
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        return { points: state.localPointerGesture.points.length, drawn: pixels.some((value, index) => index % 4 === 3 && value > 0) };
      });
      assert.ok(gizmo.points > 1, 'Dragging adds sample points');
      assert.equal(gizmo.drawn, true, 'Sampling gizmo paints visible pixels');
      await page.mouse.up();
      await page.waitForFunction(() => selectedMaskLeaf()?.hue_center != null, null, { timeout: 15000 });
      await ready(page);
      const oldCenter = await page.evaluate(() => selectedMaskLeaf().hue_center);
      await page.evaluate(() => {
        globalThis.h1Fetch = window.fetch;
        globalThis.h1EditReceived = false;
        window.fetch = async (...args) => {
          const response = await globalThis.h1Fetch(...args);
          if (String(args[0]).endsWith('/edit-commands')) {
            globalThis.h1EditReceived = true;
            await new Promise(resolve => setTimeout(resolve, 600));
          }
          return response;
        };
        state.adjustments[state.currentView].tint = 1;
        state.globalEditDirty = true;
        globalThis.h1Save = syncGlobalEditState();
      });
      await page.waitForFunction(() => globalThis.h1EditReceived);
      const sampled = page.waitForResponse(response => response.url().endsWith('/local-hue-sample'));
      await page.mouse.click(probe.x, probe.y);
      await page.evaluate(() => globalThis.h1Save);
      assert.equal((await sampled).status(), 200);
      await page.waitForFunction(oldCenter => selectedMaskLeaf().hue_center !== oldCenter, oldCenter);
      await page.evaluate(() => { window.fetch = globalThis.h1Fetch; });
      await ready(page);
      assert.notEqual(await page.evaluate(() => selectedMaskLeaf().hue_center), oldCenter, 'Picking waits for the current upstream edit instead of losing the selection');
      const localBypass = page.getByRole('button', { name: 'Toggle Local Adjustments', exact: true });
      await localBypass.click();
      await assertNotPicking(page, probe, 'Bypassed Local masks cannot sample');
      await localBypass.click();
      assert.match(await photoCursor(page, probe), /data:image\/svg\+xml/, 'The enabled range gizmo still owns its picker');
      await page.keyboard.press('Escape');
      await assertNotPicking(page, probe, 'Escape cancels the Local range gizmo');
      const localPanel = page.locator('#hsl-local-panel');
      const localFold = page.locator('[data-local-grade-section="hsl"] summary');
      if (!await localPanel.isVisible()) await localFold.click();
      const localPick = localPanel.getByRole('button', { name: 'Pick', exact: true });
      await localPick.click();
      const localResponse = page.waitForResponse(response => response.url().endsWith('/hsl-sample'));
      await page.mouse.click(probe.x, probe.y);
      const localColor = await (await localResponse).json();
      await page.waitForFunction(() => !hslUI.panels[1].sampling);
      assert.ok(Math.abs(await page.evaluate(() => selectedLocal()[`${state.currentView}_grade`].hsl.ranges[0].center)
        - require('../frontend/hsl-engine.js').describe(localColor.samples[0]).hue) < 1e-6);
      await localFold.click();
      await assertNotPicking(page, probe, 'Collapsed Local HSL cannot sample');
      await localFold.click();
      await assertNotPicking(page, probe, 'Reopening Local HSL does not rearm the picker');
      await localPick.click();
      const localHslBypass = page.getByRole('button', { name: 'Toggle local HSL', exact: true });
      await localHslBypass.click();
      assert.equal(await localPick.isDisabled(), true);
      await assertNotPicking(page, probe, 'Bypassed Local HSL cannot sample');
      await localHslBypass.click();
      await assertNotPicking(page, probe, 'Re-enabling Local HSL does not rearm the picker');
      await ready(page);
      results.push({ lane, expectedHue, pickedHue: picked.recipe.ranges[0].center, gizmo,
        sampledHue: await page.evaluate(() => selectedMaskLeaf().hue_center) });
      console.log(`${lane}: Global and Local sampling, cursor cancellation, bypass and range gizmo passed`);
    }
    await page.locator('#grade-mode-global').click();
    await page.locator('#hsl-global-panel').getByRole('button', { name: 'Pick', exact: true }).click();
    await page.evaluate(async replacement => {
      const choose = window.HDRDialogs.choose;
      window.HDRDialogs.choose = (message, choices, options) => options?.title === 'Unsaved changes'
        ? Promise.resolve('discard') : choose(message, choices, options);
      try { await openDesktopSelection({ kind: 'source', ...await desktop.grantSourcePath(replacement) }); }
      finally { window.HDRDialogs.choose = choose; }
    }, path.resolve('tests/fixtures/library_photo.png'));
    await ready(page);
    assert.match(await page.evaluate(() => sourcePathForClipboard()), /library_photo\.png$/);
    await assertNotPicking(page, await page.evaluate(() => {
      const box = activePreviewElement().getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    }), 'Switching photos does not carry over the picker');
    console.log('Photo replacement clears the picker and cursor');
    assert.deepEqual(errors, []);
    assert.ok(samples.every(sample => sample.status === 200), 'Every colour sampling request succeeds');
    fs.mkdirSync('output/hsl-h1', { recursive: true });
    fs.writeFileSync('output/hsl-h1/result.json', JSON.stringify({ machine: process.platform, results, sampleStatuses: samples.map(sample => sample.status) }, null, 2));
  } finally {
    await browser.close();
    reusePhoto.cleanup();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
