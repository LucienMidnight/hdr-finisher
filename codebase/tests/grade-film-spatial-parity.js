/**
 * Exact GPU parity at the physical frame edges, using the real Grade ROI
 * renderer and no canvas conversion. Run through tests/run-in-electron.js.
 */
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { source } = require("./helpers/reuse-test-photo.cjs");
const { filmCheckpointMask } = require("./helpers/film-checkpoint-masks.cjs");
const maskArg = process.argv.indexOf("--mask");
const maskKind = maskArg < 0 ? "gradient" : process.argv[maskArg + 1];
const rasterCase = maskKind !== "gradient";
const authoredMask = filmCheckpointMask(maskKind);

const ready = page => page.waitForFunction(() => {
  const accepted = state.acceptedPresentation;
  return viewerState().status === "ready" && accepted?.exact
    && accepted.generation === state.previewGeneration.hdr
    && !state.gpuDraftInFlight && !state.zoomRefinementTimer && !state.zoomRefinementInFlight
    && !state.renderCoordinator?.inFlight("hdr") && !state.renderCoordinator?.panPending("hdr")
    && !pendingCustomZoom();
}, null, { timeout: 90000 });

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.addInitScript(() => {
      // Ask for the HDR canvas format even when the display itself is SDR.
      const match = window.matchMedia.bind(window);
      window.matchMedia = query => query === "(dynamic-range: high)" ? { matches: true } : match(query);
      window.filmParityMemory = { peak: 0, count: 0 };
      window.addEventListener("message", event => {
        const bytes = event.data?.value?.totalBytes;
        if (event.origin !== location.origin || event.data?.type !== "hdr-memory-pressure" || !Number.isFinite(bytes)) return;
        filmParityMemory.peak = Math.max(filmParityMemory.peak, bytes);
        filmParityMemory.count++;
      });
    });
    await page.goto(process.env.HDR_FINISHER_URL);
    await page.waitForFunction(() => state.gpuPreview?.available, null, { timeout: 30000 });
    await page.evaluate(async file => {
      state.appPreferences.gradeAutosave = false;
      state.gpuMemoryBudget = 2;
      state.gpuPreview.setMemoryBudget(2);
      // Read the curated source, never its saved grade or sidecar.
      const saving = window.HDRGradeSaving;
      const { prepare, open } = saving;
      saving.prepare = async () => null;
      saving.open = async session => session;
      try {
        await openStagedDesktopSource({ ...await desktop.grantSourcePath(file), rawImportSettings: {
          lens: { mode: "off" },
        } });
      } finally {
        Object.assign(saving, { prepare, open });
      }
    }, source("DSC00264.ARW"));
    await ready(page);
    await page.evaluate(async mask => {
      const document = structuredClone(state.editDocument);
      const grade = document.global_adjustments.hdr;
      grade.highlight_section_enabled = false;
      grade.detail_section_enabled = true;
      grade.detail = { ...grade.detail, clarity_amount: 22, texture_amount: 18, softness: 32, microcontrast: 24 };
      grade.film_look_section_enabled = true;
      Object.assign(grade.film_look, {
        film_stock: "kodak_portra_400",
        halation_enabled: true, halation_amount: 15, halation_radius: 0.45,
        film_resolution: 65, scan_sharpening: 29, grain_enabled: true, grain_amount: 22,
      });
      grade.hsl_section_enabled = true;
      grade.hsl = HDRHSL.defaultSettings();
      Object.assign(grade.hsl.channels.find(channel => channel.id === "red").recipe, {
        saturation: 35, edge_feather: 16, ranges: [{ center: 80, width: 95, feather: 22, subtract: false }],
      });
      const local = newLocalAdjustment("linear_gradient");
      local.mask = mask;
      if (mask.leaf?.type !== "linear_gradient") local.hdr_grade.exposure = 0.4;
      Object.assign(local.hdr_grade.detail, { clarity_amount: 35, clarity_radius_percent: 0.25, sharpen_amount: 30, texture_amount: 18 });
      document.local_adjustments = [local];
      if (!await queueEditCommand("replace_document", { document })) throw Error("Film parity grade was rejected");
      // Use native bounded Grade on both zooms, not the whole-frame 74% proxy.
      Object.assign(state.denoise.hdr.controls, {
        method: "clean_grain", amount: 0.7, splotch_size: "small",
        clean_splotches: true, clean_fringes: true, grain_evenness: 0.65,
      });
      await setDenoiseEnabled(true);
    }, authoredMask);
    await ready(page);

    let checkpointHits = 0;
    for (const zoom of rasterCase ? [100] : [74, 100]) {
      await page.evaluate(zoom => setCustomZoom(zoom), zoom);
      await ready(page);
      for (const edge of rasterCase ? ["bottom-right"] : ["top-left", "bottom-right"]) {
        await page.evaluate(edge => {
          const far = edge === "bottom-right";
          const view = els.dropzone;
          view.scrollLeft = far ? view.scrollWidth : 0;
          view.scrollTop = far ? view.scrollHeight : 0;
        }, edge);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await ready(page);

        const result = await page.evaluate(async ({ zoom, edge, maskKind, rasterCase }) => {
          const renderer = state.gpuPreview;
          const encode = renderer.encodeTiledGeneration;
          const p = HDRGpuParamLayout.indices;
          const phaseMetrics = [];
          let capture, route, splitGraph, splitAssembly;
          const take = async (target, viewport) => {
            if (!target?.valid || target.format !== "rgba16float"
                || !HDRViewportRequest.covers(target.region, viewport)) {
              throw Error("Missing retained half-float presentation over the requested viewport");
            }
            const rowBytes = viewport.width * 8;
            const pitch = Math.ceil(rowBytes / 256) * 256;
            const { device } = renderer;
            const buffer = device.createBuffer({
              size: pitch * viewport.height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
            });
            try {
              const encoder = device.createCommandEncoder();
              encoder.copyTextureToBuffer({ texture: target.texture,
                origin: [viewport.x - target.region.x, viewport.y - target.region.y] },
              { buffer, bytesPerRow: pitch }, [viewport.width, viewport.height]);
              device.queue.submit([encoder.finish()]);
              await buffer.mapAsync(GPUMapMode.READ);
              const padded = new Uint8Array(buffer.getMappedRange());
              const raw = new Uint8Array(rowBytes * viewport.height);
              for (let y = 0; y < viewport.height; y++) raw.set(padded.subarray(y * pitch, y * pitch + rowBytes), y * rowBytes);
              return raw;
            } finally { buffer.destroy(); }
          };
          renderer.encodeTiledGeneration = async function (...args) {
            const [, , frame, , , params, options] = args;
            const viewport = options.viewport;
            if (!options.gradePreview || !options.boundedPresentation || !viewport || options.tier !== route?.tier
                || options.measureOnly || options.backgroundUnderlayer || options.panPass || options.roiCatchUp
                || options.singlePhaseFilm) return encode.apply(this, args);
            if (state.zoomPercent !== zoom || frame.longEdge !== requiredProcessingLongEdge()
                || (edge === "top-left" ? (viewport.x > 0 || viewport.y > 0)
                  : (viewport.x + viewport.width < frame.width || viewport.y + viewport.height < frame.height))) {
              throw Error(`Viewport does not touch ${edge} at ${zoom}%: ${JSON.stringify({ viewport, width: frame.width, height: frame.height })}`);
            }
            if (!(params[p.HALATION_ENABLED] > 0
                && params[p.HALATION_AMOUNT] > 0 && params[p.FILM_RESOLUTION] < 1
                && params[p.STRUCTURE_ENABLED] > 0 && params[p.STRUCTURE_SOFTNESS] > 0 && params[p.SCAN_SHARPENING] > 0
                && params[p.HSL_CHANNEL_COUNT] > 0 && options.hslFrameMap?.view
                && options.activeLocals.some(({ hdr_grade: grade }) => HDRGraphScale.localClarityActive(grade)
                  && grade.detail.texture_amount !== 0 && grade.detail.sharpen_amount > 0))) {
              throw Error("The requested spatial, HSL and Local passes were not all enabled");
            }

            // Force fresh pixels even at the same app generation. Compare
            // the same visible rectangle in the padded reference and the
            // guarded viewer draws, without relying on retained tiles.
            this.tileScheduler?.accepted.clear();
            if (route.edited) params[p.HALATION_AMOUNT] *= 1.7;
            if (route.grainEdit) {
              params[p.EXPOSURE] += 0.8;
              params[p.GRAIN_AMOUNT] *= 1.8;
            }
            if (route.pointwise) {
              params[p.FILM_RESOLUTION] = 1;
              params[p.STRUCTURE_ENABLED] = 0;
              params[p.SCAN_SHARPENING] = 0;
            }
            if (route.finish) {
              // Keep the same source, scanner and grade. Structure needs a
              // different scratch route, so bypass it for post-Film reuse.
              params[p.STRUCTURE_ENABLED] = 0;
              if (route.finish === "strength") {
                params[p.FILM_LOOK_STRENGTH] *= 0.67;
                params[p.FILM_FINISH_STRENGTH] *= 0.67;
              }
              if (route.finish === "vignette") {
                params[p.VIGNETTE_ENABLED] = 1;
                params[p.VIGNETTE_AMOUNT] = -0.7;
              }
            }
            const uncropped = route.reference && !rasterCase;
            const locals = route.maskEdit ? options.activeLocals.map(local => {
              const next = structuredClone(local);
              if (maskKind === "luma") Object.assign(next.mask.leaf, {
                full_end_ev: -1, reference_end_ev: 0, fade_out_end_ev: 1,
              });
              else if (maskKind === "composed") next.mask.inverted = true;
              else if (maskKind === "erase") next.mask.leaf.strokes.find(stroke => stroke.erase).opacity = 0.2;
              else next.mask.leaf.mask_feather = 0.06;
              return next;
            }) : options.activeLocals;
            args[6] = { ...options, visibleOnly: true, singlePhaseFilm: uncropped,
              activeLocals: locals, seedFilmCheckpoint: route.seed || options.seedFilmCheckpoint,
              seedFilmFinish: route.finish === "seed" || options.seedFilmFinish,
              requireTilePeak: uncropped, onFrameSubmitted: (region, hdr) => {
                options.onFrameSubmitted?.(region, hdr);
                capture = take(this.presentationTarget, viewport);
              } };
            const globalHits = this.detailCacheCounters.globalHits;
            const grainKey = this.grainCacheKey;
            const disabled = this.disableFilmCheckpoint;
            let outcome;
            if (route.reference) {
              this.grainCacheKey = () => null;
              this.disableFilmCheckpoint = true;
            }
            try {
              outcome = await encode.apply(this, args);
            } finally {
              this.grainCacheKey = grainKey;
              this.disableFilmCheckpoint = disabled;
            }
            const metrics = outcome?.metrics;
            if (["settled", "refinement"].includes(route.name) && !metrics?.filmCheckpointHit
                && this.detailCacheCounters.globalHits <= globalHits) {
              throw Error(`No global Detail cache hits for ${route.name}`);
            }
            if (metrics?.filmCheckpointHit && metrics.upstreamBatches !== 0) {
              throw Error("Checkpoint hit re-encoded the upstream grade");
            }
            if (!outcome?.rendered || !(metrics?.foregroundTiles > 1)
                || (uncropped ? metrics.filmSpatialTiles !== 0 || !Number.isFinite(metrics.exactPeak)
                  : metrics.filmSpatialTiles <= 0 || metrics.exactPeak !== null)) {
              throw Error(`Wrong route for ${route.name}: ${JSON.stringify(outcome)}`);
            }
            if (!rasterCase && !route.reference && !route.finish && !route.grainEdit && !route.pointwise) {
              const graph = this.tileGraph;
              if (splitGraph && (graph !== splitGraph || graph.denoiseCoreAssembly !== splitAssembly)) {
                throw Error(`Bounded Film replaced its graph or Denoise assembly for ${route.name}`);
              }
              splitGraph = graph;
              splitAssembly = graph.denoiseCoreAssembly;
            }
            phaseMetrics.push({ route: route.name, tiles: metrics.foregroundTiles, graph: metrics.tileWidth,
              split: metrics.filmSpatialTiles, peak: metrics.exactPeak, hslFeatherBytes: metrics.hslFrameMapBytes,
              filmCheckpointHit: metrics.filmCheckpointHit, filmFinishHit: metrics.filmFinishHit,
              grainCacheHit: metrics.grainCacheHit });
            return outcome;
          };
          const draw = async next => {
            route = next;
            for (let attempt = 0; attempt < 2; attempt++) {
              capture = null;
              const ok = await renderGpuDraft("hdr", { longEdge: requiredProcessingLongEdge(), tier: route.tier });
              if (ok && capture) return capture;
              // A pending viewer update can supersede a synthetic request.
              // Retry a refused capture once, never a pixel or route mismatch.
              if (capture) await capture;
              if (!state.lastGpuDraftRefusal?.reason?.startsWith("superseded")) break;
              await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            }
            throw Error(`No ${route.name} capture: ${JSON.stringify(state.lastGpuDraftRefusal)}`);
          };
          const compare = (ref, got) => {
            if (ref.length !== got.length) throw Error("Presentation rectangles disagree");
            let differing = 0, first = -1;
            for (let i = 0; i < ref.length; i++) {
              if (ref[i] !== got[i]) { if (first < 0) first = i; differing++; }
            }
            return { differing, first, expected: ref[first], actual: got[first] };
          };
          try {
            if (rasterCase) {
              // Compare within the same split route so a different, unrelated
              // mask rasterizer cannot account for any pixel differences.
              const tier = "settled";
              const drawMask = (name, route) => draw({ name, tier, ...route });
              const ref = await drawMask("uncached base", { reference: true });
              const halation = await drawMask("uncached Halation edit", { reference: true, edited: true });
              if (!compare(ref, halation).differing) throw Error("Halation did not affect the reference");
              await drawMask("seed raster checkpoint", { seed: true });
              const reused = compare(halation, await drawMask("warm Halation edit", { edited: true }));
              if (!phaseMetrics.at(-1).filmCheckpointHit) throw Error("Stable raster did not hit the pre-Film cache");
              const rebuilt = await drawMask("changed raster misses checkpoint", { maskEdit: true });
              if (phaseMetrics.at(-1).filmCheckpointHit) throw Error("Changed mask used stale pre-Film pixels");
              const warmChanged = await drawMask("edited raster reuses rebuilt checkpoint", { maskEdit: true });
              if (!phaseMetrics.at(-1).filmCheckpointHit) throw Error("Edited raster did not rebuild the checkpoint");
              const changed = await drawMask("uncached mask edit", { reference: true, maskEdit: true });
              if (!compare(ref, changed).differing) throw Error(`${maskKind} edit did not change the reference image`);
              return { zoom, edge, maskKind, pixels: ref.length / 8, edited: reused,
                maskEdit: compare(changed, rebuilt), rebuiltCheckpoint: compare(changed, warmChanged), phaseMetrics };
            }
            const ref = await draw({ name: "uncropped reference", tier: "settled", reference: true });
            if (ref.length < 512 * 512 * 8 || !ref.some((value, i) => i % 8 < 6 && value !== 0)) {
              throw Error("Half-float reference was blank or did not cross tile boundaries");
            }
            const editedReference = zoom === 100 && edge === "bottom-right"
              ? await draw({ name: "edited reference", tier: "settled", reference: true, edited: true })
              : null;
            if (editedReference && !compare(ref, editedReference).differing) {
              throw Error("The Halation edit did not affect the finished pixels");
            }
            const live = compare(ref, await draw({ name: "live", tier: "interactive", reference: false }));
            const settled = compare(ref, await draw({ name: "settled", tier: "settled", reference: false }));
            const refinement = compare(ref, await draw({ name: "refinement", tier: "refinement", reference: false }));
            let edited = null;
            if (editedReference) {
              edited = compare(editedReference,
                await draw({ name: "edited checkpoint", tier: "interactive", reference: false, edited: true }));
              if (!phaseMetrics.at(-1).filmCheckpointHit) throw Error("A Halation amount change missed the warm checkpoint");
            }
            const reusedFinish = {};
            let grainEdit = null, pointwise = null;
            if (editedReference) {
              const grainRef = await draw({ name: "uncached Exposure and Amount", tier: "settled", reference: true, grainEdit: true });
              grainEdit = compare(grainRef, await draw({ name: "memoized Exposure and Amount", tier: "interactive", grainEdit: true }));
              if (!phaseMetrics.at(-1).grainCacheHit) throw Error("The Exposure and Amount edit did not exercise the warm Grain memo");
              const strengthRef = await draw({ name: "uncropped Look Strength", tier: "settled", reference: true, finish: "strength" });
              const vignetteRef = await draw({ name: "uncropped Vignette", tier: "settled", reference: true, finish: "vignette" });
              await draw({ name: "seed Film Finish", tier: "refinement", finish: "seed" });
              for (const [finish, expected] of [["strength", strengthRef], ["vignette", vignetteRef]]) {
                const got = await draw({ name: `reuse Film Finish for ${finish}`, tier: "interactive", finish });
                if (!phaseMetrics.at(-1).filmFinishHit) throw Error(`No Film Finish hit for ${finish}: ${JSON.stringify(phaseMetrics)}`);
                reusedFinish[finish] = compare(expected, got);
              }
              const fullScan = await draw({ name: "uncropped pointwise Scan", tier: "settled", reference: true, pointwise: true });
              pointwise = compare(fullScan, await draw({ name: "bounded pointwise Scan", tier: "interactive", pointwise: true }));
            }
            return { zoom, edge, pixels: ref.length / 8, live, settled, refinement, edited, grainEdit, pointwise, reusedFinish, phaseMetrics };
          } finally {
            renderer.encodeTiledGeneration = encode;
          }
        }, { zoom, edge, maskKind, rasterCase });
        for (const tier of rasterCase ? [] : ["live", "settled", "refinement"]) assert.equal(result[tier].differing, 0, JSON.stringify(result));
        if (result.edited) assert.equal(result.edited.differing, 0, JSON.stringify(result));
        if (result.grainEdit) assert.equal(result.grainEdit.differing, 0, JSON.stringify(result));
        if (result.pointwise) assert.equal(result.pointwise.differing, 0, JSON.stringify(result));
        for (const comparison of [result.maskEdit, result.rebuiltCheckpoint].filter(Boolean)) {
          assert.equal(comparison.differing, 0, JSON.stringify(result));
        }
        for (const compare of Object.values(result.reusedFinish || {})) assert.equal(compare.differing, 0, JSON.stringify(result));
        checkpointHits += result.phaseMetrics.filter(row => row.filmCheckpointHit).length;
        console.log(JSON.stringify(result));
      }
    }
    const memory = await page.evaluate(() => filmParityMemory);
    assert.ok(checkpointHits > 0, "The exact replay never exercised the checkpoint");
    console.log(JSON.stringify({ appMemory: memory }));
    if (process.platform === "darwin" && process.arch === "arm64") {
      assert.ok(memory.count > 0, "No app footprint samples");
      assert.ok(memory.peak <= 4e9, `Mac app footprint exceeds 4 GB: ${memory.peak} bytes`);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
