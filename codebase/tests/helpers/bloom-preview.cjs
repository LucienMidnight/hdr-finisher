const assert = require("node:assert/strict");
const { installFilmParityCapture, waitForFilmParityIdle } = require("./film-parity-capture.cjs");

module.exports = async function checkBloomPreview(page) {
  await page.locator('[data-group="bloom"] .group-toggle').click();
  for (const label of ["Amount", "Threshold", "Radius"]) {
    assert.ok(await page.locator('[data-group="bloom"]').getByRole("slider", { name: label, exact: true }).isVisible(),
      `Bloom ${label} is available`);
  }
  await waitForFilmParityIdle(page);
  await installFilmParityCapture(page);
  const reports = await page.evaluate(async () => {
    const renderer = state.gpuPreview;
    const grade = structuredClone(state.adjustments);
    const proxySize = state.session.source;
    const native = Math.max(proxySize.width, proxySize.height);
    const lane = "hdr";
    const previous = renderer.executionOverride;
    const canvas = els.previewCanvas;
    const render = (edge, route, adjustments = grade) => window.__filmParity.capture(async (submitted) => {
      renderer.executionOverride = route;
      const result = await renderer.renderTo(canvas, state.session.session_id, lane, adjustments, sampleCurvePoints,
        edge, [], state.editRevision, null, projectReferenceWhiteNits(), proxySize,
        { gradePreview: true, keepProxies: true, onFrameSubmitted: submitted });
      if (!result || (result.execution ?? result.metrics?.execution ?? (result.rendered && "tiled")) !== route)
        return { error: `Bloom ${route} refused: ${JSON.stringify(renderer.lastRenderRefusal || result)}` };
      return {};
    });
    const compare = (a, b) => window.__filmParity.compare(a.id, b.id);
    const drop = (...shots) => shots.forEach(shot => window.__filmParity.drop(shot.id));
    try {
      const fit = await render(900, "direct");
      await renderer.waitForSubmittedWork();
      const prefix = renderer.bloomPrefix, map = renderer.bloomMap;
      if (!prefix || !map || Math.max(map.texture.width, map.texture.height) !== 512) throw Error("No canonical 512px Bloom map");
      const smaller = structuredClone(grade);
      smaller.hdr.bloom.amount /= 2;
      const mix = await render(900, "direct", smaller);
      if (!renderer.lastPresentedFrame?.filmFinishHit) throw Error("Amount reran the Film finishing pass");
      if (compare(fit, mix).differing === 0 || renderer.bloomMap !== map) throw Error("Amount must change the pixels and reuse the map");
      const wide = structuredClone(grade);
      wide.hdr.bloom.radius = 32;
      const wider = await render(900, "direct", wide);
      if (!renderer.lastPresentedFrame?.filmFinishHit) throw Error("Radius reran the Film finishing pass");
      if (compare(fit, wider).differing === 0 || renderer.bloomMap === map || renderer.bloomPrefix !== prefix)
        throw Error("Radius must rebuild only the map");
      drop(fit, mix, wider);
      const fitAgain = await render(900, "direct");
      const canonical = renderer.bloomMap;
      const direct = await render(native, "direct");
      const tiled = await render(native, "tiled");
      if (canonical !== renderer.bloomMap) throw Error("Fit and native/tiled preview did not share the map");
      const pixels = compare(direct, tiled);
      drop(fitAgain, direct, tiled);
      return pixels;
    } finally {
      renderer.executionOverride = previous;
      window.__filmParity.clear();
    }
  });
  assert.equal(reports.maxDelta, 0, JSON.stringify(reports));
  console.log("Bloom preview", JSON.stringify(reports));
};

module.exports.readBloomGrade = async function readBloomGrade(page, { edge, before = false, timeDrag = false }) {
  // This probe draws its own Direct picture, so it needs the exact current
  // Grade accepted and no work in flight, not the viewer's "ready" label. That
  // label stays "updating" after a tight crop at Fit with a tiled picture (an
  // existing display issue, reproduced without the Bloom change).
  await page.waitForFunction(() => {
    const scheduler = state.previewScheduler, accepted = state.acceptedPresentation;
    return accepted?.exact && accepted.lane === state.currentView
      && accepted.generation === state.previewGeneration[state.currentView]
      && accepted.geometrySignature === geometrySignature()
      // Returning from Export can queue another Fit draw after a crop.
      // Wait for both lanes before borrowing the shared renderer.
      && previewIdleNow() && !state.zoomRefinementTimer && !state.zoomRefinementInFlight
      && !scheduler?.frameInFlight && !scheduler?.framePending && !scheduler?.settleInFlight
      && pendingHighlightAnchors.size === 0 && exactHighlightAnchorInflight.size === 0;
  }, null, { timeout: 180000 });
  await page.evaluate(() => {
    state.previewScheduler?.cancel();
    state.renderCoordinator?.cancelFollowUps(state.currentView);
  });
  return page.evaluate(async ({ edge, before, timeDrag }) => {
    const renderer = state.gpuPreview;
    const render = renderer.renderToFrame.bind(renderer);
    const prepareBloom = renderer.prepareBloom;
    const loadProxy = renderer.loadProxy;
    const previous = renderer.executionOverride;
    // The crop can still trigger a layout redraw. Give the native test
    // picture its own render serial so the viewer cannot supersede it.
    const canvas = document.createElement("canvas");
    const grade = structuredClone(state.adjustments);
    const source = state.session.source;
    if (state.denoise.enabled) {
      const selectorIdentity = `${state.session.session_id}:hdr:${edge}:${geometrySignature()}:${gradeSourceIdentity("hdr")}`;
      const selected = () => renderer.denoiseSourceSelector?.selected === "resolved"
        && renderer.denoiseSourceSelector.identity === selectorIdentity;
      if (!selected()) await recalculateDenoiseAnalysis("hdr", { longEdge: edge });
      if (!selected()) throw Error("Grade did not select the native Denoise reconstruction.");
    }
    // Reproduce the original Grade guide for the review only. The displayed
    // picture keeps its Denoise reconstruction in both columns.
    if (before) {
      renderer.prepareBloom = function (args) {
        return prepareBloom.call(this, { ...args, options: { ...args.options, originalSource: true } });
      };
      renderer.loadProxy = function (...args) {
        const options = args.at(-1);
        if (options?.bloomFrameSource) args[args.length - 1] = { ...options, bloomFrameSource: undefined };
        return loadProxy.apply(this, args);
      };
    }
    renderer.releaseBloom();
    renderer.executionOverride = "direct";
    let buffer;
    try {
      const draw = () => render(canvas, state.session.session_id, "hdr", grade, sampleCurvePoints,
        edge, [], state.editRevision, null, projectReferenceWhiteNits(), source,
        { identity: gradeSourceIdentity("hdr"), gradePreview: true, keepProxies: true });
      const started = performance.now();
      const result = await draw();
      if (!result || renderer.lastPresentedFrame?.execution !== "direct") {
        throw Error(`Direct Grade refused: ${JSON.stringify(renderer.lastRenderRefusal || result)}`);
      }
      await renderer.waitForSubmittedWork();
      const frameMs = performance.now() - started;
      const texture = renderer.intermediates.get(canvas)?.finishTexture;
      const { width, height } = texture;
      const bytesPerRow = Math.ceil(width * 8 / 256) * 256;
      const device = renderer.device;
      buffer = device.createBuffer({ size: bytesPerRow * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow }, { width, height });
      device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      const bytes = new Uint8Array(buffer.getMappedRange());
      const raw = new Uint8Array(width * height * 8);
      for (let y = 0; y < height; y++) raw.set(bytes.subarray(y * bytesPerRow, y * bytesPerRow + width * 8), y * width * 8);
      const guide = [renderer.bloomPrefix?.texture.width, renderer.bloomPrefix?.texture.height];
      const warmMs = [];
      if (timeDrag) {
        const prefix = renderer.bloomPrefix, pyramid = renderer.bloomMap;
        for (const amount of [80, 70, 50, 65, 75]) {
          grade.hdr.bloom.amount = amount;
          const t = performance.now();
          const warm = await draw();
          await renderer.waitForSubmittedWork();
          if (!warm || renderer.bloomPrefix !== prefix || renderer.bloomMap !== pyramid) {
            throw Error("Warm Bloom Amount rebuilt its guide.");
          }
          warmMs.push(performance.now() - t);
        }
      }
      let packed = "";
      for (let i = 0; i < raw.length; i += 16384) packed += String.fromCharCode(...raw.subarray(i, i + 16384));
      return { width, height, data: btoa(packed), frameMs, guide, warmMs };
    } finally {
      buffer?.destroy();
      renderer.releaseAnalysisIntermediate(canvas);
      renderer.prepareBloom = prepareBloom;
      renderer.loadProxy = loadProxy;
      renderer.executionOverride = previous;
      renderer.releaseBloom();
    }
  }, { edge, before, timeDrag });
};
