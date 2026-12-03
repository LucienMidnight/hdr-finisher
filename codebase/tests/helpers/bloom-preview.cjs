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
