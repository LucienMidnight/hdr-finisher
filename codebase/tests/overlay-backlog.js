const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const c = require('./performance/heavy-project-review-common');
(async () => {
  const browser = await chromium.launch({headless:true, channel:'msedge'});
  let memory, scratch, popout;
  try {
    const page = await browser.newPage();
    page.on('console',m=>{if(m.text().startsWith('Library'))console.log(m.text());});
    await page.goto(process.env.HDR_FINISHER_URL || 'http://127.0.0.1:8000');
    const photo = require('./helpers/photos-root.cjs').photosPath('D:/Photos/HDR Test Images/iphone_16_pro_IMG_3324.HEIC');
    await page.locator('#file-input').setInputFiles(photo);
    await page.waitForFunction(() => state.session && state.gpuPreview?.available && viewerState().status === 'ready');
    await page.evaluate(async () => {
      commitAdjustmentValue('current.film_look.grain_amount', 50);
      commitAdjustmentValue('current.film_look.halation_amount', 30);
      commitAdjustmentValue('shared.overlay_mode', 'false_color');
      await syncGlobalEditState();
      await refreshOverlay(960);
    });
    await page.waitForFunction(() => state.overlayPresented && els.previewOverlay.naturalWidth > 0);
    console.log("Overlay presented");
    assert.equal(await page.locator('#preview-overlay').isVisible(), true);
    // Let the app present the edited preview before cancelling residual work.
    // Cancelling while the viewer is still Updating lets the watchdog rearm
    // the settle, which can supersede the explicit post-burst overlay request.
    await page.waitForFunction(() => {
      const scheduler = state.previewScheduler;
      return viewerState().status === 'ready' && scheduler.frame == null
        && !scheduler.frameInFlight && scheduler.settleTimer == null && !scheduler.settleInFlight
        && !state.gpuDraftInFlight && !state.liveOverlay?.running;
    });
    // Different edges prevent the requests from sharing one cached frame flight.
    // The backend keeps the newest request to ARRIVE, not the newest sent: the
    // browser opens about 6 connections per host, so the last few requests
    // race each other to the server. Any overlay the app itself sends during
    // the burst is counted, because it is newer and may rightly win instead.
    const { statuses: burst, appOverlays } = await page.evaluate(async () => {
      state.previewScheduler.cancel(); clearTimeout(state.refreshTimer);
      const send = window.fetch;
      let appOverlays = 0;
      window.fetch = (url, init) => { if (String(url).includes('/overlay/')) appOverlays++; return send(url, init); };
      try {
        const adjustments = structuredClone(state.adjustments);
        const requests = [];
        for (let i=0; i<40; i++) {
          const grade = structuredClone(adjustments);
          requests.push(send(`/api/session/${state.session.session_id}/overlay/hdr`, {
            method:'POST', headers:{'Content-Type':'application/json'},
            body:JSON.stringify({adjustments:grade, long_edge:960+i})
          }).then(async r => { await r.arrayBuffer(); return r.status; }));
        }
        return { statuses: await Promise.all(requests), appOverlays };
      } finally { window.fetch = send; }
    });
    console.log(JSON.stringify({ burstStatuses: burst, appOverlays }));
    assert(burst.every(s => s === 200 || s === 409), `Unexpected overlay statuses: ${burst}`);
    assert(burst.includes(409), 'Superseded overlay requests were not dropped');
    if (appOverlays === 0) {
      // Nothing newer than the burst reached the lane, so the newest arrival
      // must have been rendered, and it can only be one of the final requests
      // still in flight together.
      assert(burst.lastIndexOf(200) >= burst.length - 6, `Newest overlay request was dropped: ${burst}`);
    }
    // What the user sees: after a burst, the overlay is current again.
    const previousOverlayUrl = await page.evaluate(async () => {
      await syncGlobalEditState();
      const before = els.previewOverlay.dataset.objectUrl;
      await refreshOverlay(960);
      return before;
    });
    await page.waitForFunction(previousUrl => {
      const overlay = state.overlayPresented;
      const image = els.previewOverlay;
      return overlay?.lane === state.currentView && overlay.revision === state.editRevision
        && overlay.generation === state.previewGeneration[state.currentView] && !overlay.interim
        && overlay.longEdge === 960 && image.naturalWidth > 0
        && image.dataset.objectUrl && image.dataset.objectUrl !== previousUrl;
    }, previousOverlayUrl);
    assert.equal(await page.locator('#preview-overlay').isVisible(), true);
    const root = path.resolve(__dirname, '../output');
    scratch = fs.mkdtempSync(path.join(root, 'overlay-backlog-'));
    fs.copyFileSync(path.resolve(__dirname, 'fixtures/library_photo.png'), path.join(scratch, 'retained.png'));
    await page.evaluate(() => activateWorkflowTab('import'));
    const opened = page.context().waitForEvent('page');
    await page.frameLocator('#library-frame').locator('#popout-library').click();
    popout = await opened;
    await popout.locator('#library-grid').click({button:'right'});
    await popout.getByText('Show all files', {exact:true}).click();
    await popout.evaluate(folder => { void HDRLibrary.browse(folder); }, scratch);
    const retained = () => popout.evaluate(() => {
      const cell = document.querySelector('#grid-space .library-cell');
      const picture = cell?.querySelector('canvas[data-picture-key]:not([hidden]), img[src]:not([hidden])');
      return picture?.getBoundingClientRect().width > 0
        && getComputedStyle(picture).visibility === 'visible'
        && (picture.dataset.pictureKey || (picture.complete && picture.naturalWidth && picture.src));
    });
    await popout.waitForFunction(() => document.querySelector(
      '#grid-space .library-cell canvas[data-picture-key]:not([hidden]), #grid-space .library-cell img[src]:not([hidden])'));
    const retainedKey = await retained();
    assert(retainedKey, 'Separate Library shows the retained tile before the drag');
    await page.bringToFront();
    await page.evaluate(() => activateWorkflowTab('grade'));
    memory = c.sampler();
    const selector = '[data-path="hdr.exposure"]';
    await c.reveal(page, selector);
    const waitForForeground = active => page.waitForFunction(async active => {
      if (HDRLibraryForeground.active() !== active) return false;
      const status = await fetch('/api/library-worker/status');
      return status.ok && (await status.json()).pause_owners.includes('grade-foreground') === active;
    }, active, { polling: 100 });
    await waitForForeground(false);
    const box = await page.locator(selector).boundingBox();
    assert(box);
    await page.evaluate(selector => {
      window.overlayDrag = { firstInput: null, frames: [], released: null };
      const metric = window.overlayDrag;
      const input = document.querySelector(selector);
      input.addEventListener('input', () => { metric.firstInput ??= performance.now(); });
      window.addEventListener('pointerup', () => { metric.released = performance.now(); }, {capture:true, once:true});
      let previous = state.acceptedPresentation;
      const sample = () => {
        const picture = state.acceptedPresentation;
        if (metric.firstInput != null && metric.released == null && picture !== previous && picture?.lane === state.currentView && previewIsVisible())
          metric.frames.push(performance.now());
        previous = picture;
        if (metric.released == null) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    }, selector);
    await page.mouse.move(box.x+box.width*.5, box.y+box.height/2);
    await page.mouse.down();
    const cold = path.resolve(__dirname, 'fixtures/sdr_gradient.png');
    const picture = () => popout.evaluate(async photo => {
      const r = await fetch('/api/library/picture', {method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({path:photo,edge:320,quality:'quick',priority:50})});
      if(r.status===202) return {pending:true, yielded:r.headers.get('X-Library-Yield')==='grade-foreground'};
      if(!r.ok) throw Error(`Library picture HTTP ${r.status}: ${await r.text()}`);
      const meta=await r.json();
      const pixels=await fetch(meta.pixels_url || `/api/library/pixels/${meta.key}`);
      if(!pixels.ok) throw Error(`Library pixels HTTP ${pixels.status}`);
      return {pending:false, bytes:(await pixels.arrayBuffer()).byteLength};
    }, cold);
    await waitForForeground(true);
    const moving = await picture();
    assert(moving.pending && moving.yielded, `Cold Library picture did not yield to the drag: ${JSON.stringify(moving)}`);
    assert.equal(await retained(), retainedKey, 'The same painted Library tile remains visible during the drag');
    const start = Date.now();
    let moves = 0;
    while (Date.now()-start < 26500) {
      await page.mouse.move(box.x+box.width*(.5+.1*Math.sin(moves++/8)), box.y+box.height/2);
      await page.waitForTimeout(100);
    }
    await page.waitForTimeout(Math.max(0, 30000-(Date.now()-start)));
    const held = await picture();
    assert.equal(await retained(), retainedKey, 'The painted tile survives a motionless held drag');
    await page.mouse.up();
    const latency = await page.evaluate(() => {
      const {firstInput, frames} = window.overlayDrag;
      const gaps = frames.slice(1).map((at,i)=>at-frames[i]).sort((a,b)=>a-b);
      return {firstMs:frames[0]-firstInput, frames:frames.length, p95GapMs:gaps[Math.floor(gaps.length*.95)]};
    });
    console.log(JSON.stringify({dragLatency:latency, held}));
    assert(latency.firstMs >= 0 && latency.frames > 10, 'The drag must produce measurable Grade frames');
    assert(held.pending && held.yielded, 'Cold work must still yield when the pointer stops moving before release');
    await page.evaluate(async () => { await syncGlobalEditState(); await refreshOverlay(960); });
    await page.waitForFunction(() => state.overlayPresented?.revision === state.editRevision);
    const release = await page.evaluate(() => performance.timeOrigin + window.overlayDrag.released);
    let ready;
    while (Date.now()-release < 10000) {
      ready = await picture();
      if (!ready.pending) break;
      await page.waitForTimeout(100);
    }
    const catchUpMs = Date.now()-release;
    assert(ready?.bytes > 0 && catchUpMs < 10000, `Cold Library picture did not catch up in 10 s: ${catchUpMs} ms`);
    assert.equal(await retained(), retainedKey, 'The painted tile remains in place after Library catches up');
    const recovered = await page.evaluate(async () => {
      const health = await fetch('/health');
      const library = await fetch('/api/library/options');
      return health.ok && library.ok && state.gpuPreview.available;
    });
    assert(recovered, 'Editor/Library did not recover after drag');
    const samples = memory.rows.map(row => row.processes.filter(p => /python|backend/i.test(p.name)).reduce((n,p)=>n+(p.privateBytes ?? p.chargedBytes ?? 0),0)).filter(Boolean);
    assert(samples.length >= 5, 'Backend process memory samples missing');
    const growth = Math.max(...samples)-samples[0];
    assert(growth <= 2*1024**3, `Backend growth exceeded 2 GiB: ${growth}`);
    console.log(JSON.stringify({burstStatuses:burst.reduce((a,n)=>(a[n]=(a[n]||0)+1,a),{}),dragMoves:moves,memoryGrowthBytes:growth,catchUpMs,recovered}));
  } finally {
    memory?.stop();
    try { await popout?.close(); await browser.close(); }
    finally { if(scratch) fs.rmSync(scratch,{recursive:true,force:true}); }
  }
})().catch(e=>{ console.error(e); process.exitCode=1; });
