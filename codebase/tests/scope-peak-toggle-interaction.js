const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.HDR_FINISHER_URL || 'http://127.0.0.1:8000');
    await page.waitForFunction(() => state.gpuPreview?.available, null, { timeout: 120000 });
    const response = await page.request.post(`${process.env.HDR_FINISHER_URL || 'http://127.0.0.1:8000'}/api/session`, {
      multipart: { file: { name: 'hdr_headroom.tiff', mimeType: 'image/tiff', buffer: fs.readFileSync(path.join(__dirname, 'fixtures/hdr_headroom.tiff')) } },
    });
    assert.ok(response.ok());
    const { session } = await response.json();
    await page.evaluate(session => activateDesktopSession(session, ''), session);
    await page.waitForFunction(() => viewerState().status === 'ready' && !state.gpuDraftInFlight
      && !state.previewScheduler.frameInFlight && !state.gpuScopeRequestInFlight && !state.scopeRequestInFlight
      && !state.pendingGpuScopeRequest && !pendingHighlightAnchors.size && !exactHighlightAnchorInflight.size, null, { timeout: 120000 });
    await page.evaluate(() => {
      state.previewScheduler.cancel(); clearTimeout(state.refreshTimer);
      window.peakToggleCalls = 0;
      const measure = measureExactScopePeak;
      measureExactScopePeak = (...args) => { window.peakToggleCalls++; return measure(...args); };
    });
    assert.equal(await page.locator('#scope-exact-peak').count(), 0);
    for (let i=0; i<2; i++) {
      const before = await page.evaluate(() => window.peakToggleCalls);
      await page.evaluate(async () => {
        exactScopePeakCache.clear();
        await refreshScopes(scopeLongEdge('settled'), {tier:'settled'});
      });
      await page.waitForFunction(() => !state.gpuScopeRequestInFlight && !state.scopeRequestInFlight
        && !els.scopeFreshness.classList.contains('updating'), null, {timeout:30000});
      assert((await page.evaluate(() => window.peakToggleCalls)) > before, 'Settled scopes must always request the bounded peak');
    }
    await page.evaluate(async () => {
      invalidatePreview(state.currentView, { markDirty: false });
      await refreshScopes(scopeLongEdge('settled'), { tier: 'settled' });
      if (els.scopeFreshness.textContent !== 'Updating') throw new Error('Expected scopes to wait for replacement preview');
      await renderGpuDraft(state.currentView, { longEdge: requiredProcessingLongEdge() });
    });
    await page.waitForFunction(() => !state.scopeAwaitingPresentation && !state.gpuScopeRequestInFlight
      && !els.scopeFreshness.classList.contains('updating') && els.scopeFreshness.textContent === 'Settled', null, { timeout: 30000 });
    // The 70 px TIFF above is smaller than the 256 px tile API minimum.
    // Keep its preview-only case and use a tile-capable source for evidence.
    const larger = await page.request.post(new URL('/api/session', page.url()).href, {
      multipart: { file: { name: 'library_photo.png', mimeType: 'image/png',
        buffer: fs.readFileSync(path.join(__dirname, 'fixtures/library_photo.png')) } },
    });
    assert.ok(larger.ok());
    await page.evaluate(session => activateDesktopSession(session, ''), (await larger.json()).session);
    await page.waitForFunction(() => viewerState().status === 'ready' && !state.gpuDraftInFlight
      && !state.gpuScopeRequestInFlight && !state.scopeRequestInFlight);
    await page.locator('#dock-collapse').click();
    await page.evaluate(async () => {
      if (!state.dockCollapsed) throw Error('Expected a closed graph');
      exactScopePeakCache.clear();
      window.hiddenPeaks = [];
      const measure = measureExactScopePeak;
      measureExactScopePeak = async options => {
        const result = await measure(options);
        hiddenPeaks.push([options.lane, result, state.gpuRenderSerial, state.previewGeneration.sdr]);
        return result;
      };
      await switchLane('sdr');
      await refreshScopes(scopeLongEdge('refinement'), { tier: 'refinement' });
    });
    const peaks = await page.evaluate(() => hiddenPeaks);
    assert.ok(peaks.some(([lane, result]) => lane === 'sdr' && Number.isFinite(result?.peak)), JSON.stringify(peaks));
    assert.equal(await page.evaluate(() => state.lastScope), null);
    await page.locator('#dock-collapse').click();
    await page.waitForFunction(() => state.lastScope?.preview_kind === 'sdr' && !state.lastScope.peak_pending
      && scopePresentationMatches(state.scopeResultPresentation, 'sdr')
      && els.scopeFreshness.textContent === 'Settled', null, { timeout: 30000 });
    assert.ok(await page.evaluate(() =>
      state.lastScope.peak_value === cachedExactScopePeak('sdr').peak));
    assert.deepEqual(errors, []);
    console.log('PASS: Automatic editing peak settles and resumes after preview replacement.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
