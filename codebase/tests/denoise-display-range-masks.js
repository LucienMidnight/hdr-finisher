// Cold 74% with GPU Clean Grain and both kinds of Local source-dependent masks.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { matrixSource, ready } = require("./performance/grade-realtime-matrix.js");
const { installObserver } = require("./performance/grade-realtime-observe.cjs");

async function main() {
  const { copy } = matrixSource();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [], sources = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("response", response => {
      const url = new URL(response.url());
      const type = url.pathname.match(/\/(source-tile|proxy|proxy-stream)\/hdr$/)?.[1];
      if (type) sources.push({ type, edge: Number(url.searchParams.get("long_edge")),
        level: response.headers()["x-source-level-state"], status: response.status() });
    });
    await page.goto(process.env.HDR_FINISHER_URL);
    await page.evaluate(async photo => {
      state.appPreferences.gradeAutosave = false;
      await openDesktopSelection({ kind: "source", ...await desktop.grantSourcePath(photo) });
      activateWorkflowTab("grade");
    }, copy);
    await page.waitForFunction(() => state.session && state.gpuPreview?.available && state.acceptedPresentation?.exact
      && !state.gradeOpen, null, { timeout: 120_000 });
    await page.evaluate(installObserver);
    await page.evaluate(async () => {
      const adjustments = structuredClone(state.adjustments);
      adjustments.shared.local_adjustments_enabled = true;
      if (!await queueEditCommand("set_global_adjustments", { adjustments })) throw Error("Local adjustments disabled");
      for (const [id, leaf] of [
        ["hue-audit", { type: "hue_range", hue_center: 109, hue_width: 76, hue_smoothness: 40 }],
        ["luminance-audit", { type: "luminance_range", mask_feather: .01, reference_start_ev: -10, reference_end_ev: 8 }],
      ]) {
        const local = { id, name: id, mask: { operator: "leaf", leaf }, hdr_grade: { exposure: .5 } };
        if (!await queueEditCommand("create_local", { local })) throw Error("Local mask rejected: " + id);
      }
      hideLocalMaskOverlayForGradePreview();
      Object.assign(state.denoise.hdr.controls, { method: "clean_grain", amount: .8 });
      invalidateDenoisePreparation("hdr", { dirty: true });
      if (!await persistDenoiseSettings()) throw Error("Clean Grain recipe rejected");
      await setDenoiseEnabled(true);
    });
    await ready(page, 90_000);
    const fromFit = await page.evaluate(() => state.zoomMode === "fit" && liveGradeGrainSelected("hdr"));
    assert.ok(fromFit, "Fit must have an exact GPU Clean Grain picture");
    sources.length = 0;
    await page.evaluate(() => setCustomZoom(74));
    try { await ready(page, 90_000); }
    catch (error) {
      const refusal = await page.evaluate(() => state.lastGpuDraftRefusal);
      console.error(JSON.stringify({ refusal, sources }));
      throw error;
    }
    const final = await page.evaluate(() => {
      const render = state.gpuPreview.diagnosticsSnapshot().resources.tiledExecution;
      const originals = localAdjustments().map(local => local.mask.leaf.type);
      return { zoom: state.zoomPercent, ...__realtimeMatrix.evidence(), originals,
        display: gradeDisplayViewportActive(), method: state.gpuPreview.denoiseSourceSelector.controls?.method,
        bounded: render?.sourceRoute === "region" && render.sourceTextureBytes < render.sourceFrameBytes };
    });
    assert.equal(final.zoom, 74);
    assert.deepEqual(final.originals, ["hue_range", "luminance_range"]);
    assert.ok(final.exact && final.display && final.bounded && final.execution === "tiled" && !final.fallback, JSON.stringify(final));
    assert.equal(final.method, "clean_grain");
    assert.equal(final.grain?.route, "gpu", "the settled viewport uses GPU Clean Grain");
    const transfers = sources.filter(source => source.edge === final.edge && source.status === 200);
    assert.ok(transfers.length > 0 && transfers.every(source =>
      source.type === "source-tile" && source.level === "display-window"), JSON.stringify(sources));
    assert.deepEqual(errors, []);
    console.log("Cold 74% zoom presented the exact GPU Clean Grain picture with both Local Range masks.");
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
