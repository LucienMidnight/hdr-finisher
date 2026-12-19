const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const baseUrl = process.env.HDR_FINISHER_URL || "http://127.0.0.1:8765";

function sameBuffer(left, right) {
  return left.length === right.length && left.equals(right);
}

(async () => {
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on("dialog", (dialog) => dialog.accept());
  try {
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.waitForFunction(() => state.gpuPreview?.available === true);
    // A denoised source uses the same CPU-filtered proxy for every trial.
    // Keep the difficult headroom scene as a real refusal check, then
    // exercise the complete editing workflow on both supported routes.
    await checkMatch(page, "hdr_headroom.tiff", { denoise: true, expectRefusal: true });
    await checkMatch(page, "hdr_headroom.tiff", { denoise: true });
    await checkMatch(page, "hdr_match_scene.tiff", { denoise: true });
    await checkMatch(page, "hdr_match_scene.tiff", { denoise: false });
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

async function checkMatch(page, fixture, { denoise, expectRefusal = false }) {
  const interactionRequests = { tracking: false, cpuSdrPreviews: 0, sdrProxies: 0, sdrProxyUrls: [] };
  const observeRequest = (request) => {
    if (!interactionRequests.tracking) return;
    const pathname = new URL(request.url()).pathname;
    if (request.method() === "POST" && /\/preview\/sdr$/.test(pathname)) interactionRequests.cpuSdrPreviews += 1;
    if (request.method() === "GET" && /\/proxy\/sdr$/.test(pathname)) {
      interactionRequests.sdrProxies += 1;
      interactionRequests.sdrProxyUrls.push(request.url());
    }
  };
  page.on("request", observeRequest);
  try {
    const fixturePath = path.join(__dirname, "fixtures", fixture);
    const sessionResponse = await page.request.post(`${baseUrl}/api/session`, {
      multipart: { file: { name: path.basename(fixturePath), mimeType: "image/tiff", buffer: fs.readFileSync(fixturePath) } },
    });
    if (!sessionResponse.ok()) throw new Error(`Fixture session failed with HTTP ${sessionResponse.status()}.`);
    const { session } = await sessionResponse.json();
    await page.evaluate((loadedSession) => activateDesktopSession(loadedSession, ""), session);

    const authored = await page.evaluate(async ({denoise, expectRefusal}) => {
      state.adjustments.hdr.exposure = 0.35;
      state.adjustments.hdr.contrast = 0.18;
      state.adjustments.hdr.film_look.grain_amount = 12;
      state.adjustments.hdr.film_look.grain_size = 41;
      state.adjustments.hdr.highlight_desaturation = 18;
      state.adjustments.hdr.hsl_section_enabled = false;
      state.adjustments.hdr.curves_section_enabled = false;
      state.adjustments.hdr.red_curve = [[0, 0], [.5, .53], [1, 1]];
      markGlobalEditDirty();
      if (!await syncGlobalEditState()) throw new Error("Could not save HDR Match fixture grade: " + status.get("edit")?.message);
      const local = newLocalAdjustment("linear_gradient");
      local.name = "Masked lamp control";
      // The ordinary lamp lift now fits. Keep a second, harder masked
      // change to exercise refusal and unchanged history on the same photo.
      local.hdr_grade.exposure = expectRefusal ? 3 : 0.4;
      local.hdr_grade.highlights = 0.65;
      local.hdr_grade.saturation = 0.12;
      if (!await queueEditCommand("create_local", { local })) throw new Error("Could not save HDR Match fixture local: " + status.get("edit")?.message);
      state.denoise.enabled = denoise;
      state.denoise.controls.amount = 0.72;
      state.denoise.controls.luminance = 0.81;
      if (!await persistDenoiseSettings()) throw new Error("Could not save HDR Match fixture Denoise: " + status.get("edit")?.message);
      return {
        revision: state.editRevision,
        beforeSdr: JSON.stringify(state.adjustments.sdr),
        denoise: structuredClone(state.denoise),
      };
    }, {denoise, expectRefusal});

    await page.locator("#view-sdr").click();
    const editState = async () => {
      const response = await page.request.get(`${baseUrl}/api/session/${session.session_id}/edit-state`);
      assert.ok(response.ok());
      return response.json();
    };
    const before = expectRefusal ? await editState() : null;
    const matchStartedAt = Date.now();
    const matchResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "POST" && /\/sdr-match$/.test(new URL(response.url()).pathname)
    ), { timeout: 120000 });
    await page.locator("#sdr-match-entire").click();
    const matchResponse = await matchResponsePromise;
    if (expectRefusal) {
      assert.equal(matchResponse.status(), 400);
      const { detail } = await matchResponse.json();
      const errors = /P95 luma ([\d.]+), OKLab ([\d.]+)\)/.exec(detail);
      assert.ok(errors && (Number(errors[1]) > 0.06 || Number(errors[2]) > 0.05), detail);
      await page.waitForFunction(() => !state.sdrMatchInFlight && !els.sdrMatchEntire.disabled);
      assert.deepEqual(await editState(), before, "refusal must preserve edits and history");
      const editor = await page.evaluate(() => ({
        revision: state.editRevision, sdr: JSON.stringify(state.adjustments.sdr),
        severity: status.get("match")?.severity,
      }));
      assert.equal(editor.revision, authored.revision);
      assert.equal(editor.sdr, authored.beforeSdr);
      assert.equal(editor.severity, "error");
      console.log("Unsafe Match refused with edits intact:", detail);
      return;
    }
    if (!matchResponse.ok()) {
      throw new Error(`HDR Match failed with HTTP ${matchResponse.status()}: ${await matchResponse.text()}`);
    }
    const timing = JSON.parse(await matchResponse.headerValue("x-sdr-match-timing"));
    if (denoise) {
      assert.equal(timing.candidate_renderer, "cpu");
      assert.equal(timing.denoise_input, "bounded_cpu_proxy");
      assert.equal(timing.gpu_candidates, 0);
      assert.ok(timing.cpu_creative_passes > 0);
    } else if (timing?.candidate_renderer !== "gpu" || !timing.gpu_candidates || !timing.cpu_certified_quality) {
      throw new Error(`Fixture did not use GPU candidates with exact certification: ${JSON.stringify(timing)}`);
    }
    console.log(`HDR Match response: ${Date.now() - matchStartedAt} ms; ${timing.gpu_candidates} GPU candidates`);
    await page.waitForFunction((revision) => (
      state.editRevision > revision && state.editDocument?.sdr_match?.materialized_status && !els.sdrMatchEntire.disabled
    ), authored.revision, { timeout: 30000 });
    await page.waitForFunction(() => state.acceptedPresentation?.lane === "sdr"
      && state.acceptedPresentation.generation === state.previewGeneration.sdr
      && state.acceptedPresentation.exact && !state.gpuDraftInFlight
      && viewerState().status === "ready", null, { timeout: 30000 });

    assert.deepEqual(await page.evaluate(() => state.denoise), authored.denoise, "Match preserves shared Denoise");
    const matched = await page.evaluate(async () => {
      const match = state.editDocument.sdr_match;
      const local = state.editDocument.local_adjustments[0];
      const luma = state.adjustments.sdr.luma_curve;
      const localCurves = ["luma_curve", "red_curve", "green_curve", "blue_curve"];
      const curveKeys = ["curves_section_enabled", ...localCurves];
      const curveNeutral = (points) => points.every(([x, y]) => Math.abs(x - y) < 0.000001);
      state.gpuPreview.setInstrumentationEnabled(true);
      const rendered = !await presentMatchedSdrPreview({ longEdge: refinementProxyLongEdge(), tier: "refinement" });
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      const accepted = state.acceptedPresentation;
      // Local curves, Detail and colour wheels all run on the GPU since
      // phase 3 of the viewport-bounded preview; none sends a local to the CPU.
      const curveLocal = JSON.parse(JSON.stringify(local));
      curveLocal.sdr_grade.luma_curve = [[0, 0], [0.5, 0.6], [1, 1]];
      const detailLocal = JSON.parse(JSON.stringify(local));
      detailLocal.sdr_grade.detail.texture_amount = 1;
      const wheelLocal = JSON.parse(JSON.stringify(local));
      wheelLocal.sdr_grade.color_grading.highlights.luminance_ev = 0.1;
      return {
        revision: state.editRevision,
        generation: state.previewGeneration.sdr,
        status: match.materialized_status,
        metrics: match.materialized_metrics,
        highlightEnabled: state.adjustments.sdr.highlight_section_enabled,
        highlightMode: state.adjustments.sdr.highlight_compression_mode,
        lumaPoints: luma.length,
        lumaNeutral: curveNeutral(luma),
        globalCurvesCopied: curveKeys.every((name) => JSON.stringify(state.adjustments.sdr[name]) === JSON.stringify(state.adjustments.hdr[name])),
        fiveBands: state.adjustments.sdr.tone_equalizer_nodes.length === 5,
        exposureKept: state.adjustments.sdr.exposure === state.adjustments.hdr.exposure,
        outputComp: state.adjustments.sdr.output_exposure,
        zonesNeutral: ["blacks", "shadows", "midtones", "highlights", "whites"]
          .every(name => state.adjustments.sdr[name] === 0),
        localPoints: local.sdr_grade.luma_curve.length,
        localCurvesNeutral: localCurves.every((name) => curveNeutral(local.sdr_grade[name])),
        localTonalMaterialized: ["exposure", "highlights", "midtones", "shadows", "blacks", "contrast"]
          .some((name) => Math.abs(Number(local.sdr_grade[name]) || 0) > 0.000001),
        localMaskPreserved: local.mask.leaf.type === "linear_gradient" && local.name === "Masked lamp control",
        grainCopied: state.adjustments.sdr.film_look.grain_amount === state.adjustments.hdr.film_look.grain_amount
          && state.adjustments.sdr.film_look.grain_size === state.adjustments.hdr.film_look.grain_size,
        gpuEligible: gpuPreviewEligible("sdr"),
        gpuRendered: rendered,
        gpuRefusal: state.lastGpuDraftRefusal,
        acceptedLane: accepted?.lane,
        acceptedGeneration: accepted?.generation,
        acceptedTransport: accepted?.transport,
        helperEligibilityCorrect: state.gpuPreview.supportsLocalAdjustments("sdr", [curveLocal])
          && state.gpuPreview.supportsLocalAdjustments("sdr", [detailLocal])
          && state.gpuPreview.supportsLocalAdjustments("sdr", [wheelLocal]),
        recipe: JSON.stringify(state.adjustments.sdr),
      };
    });
    if (!["matched", "needs_review"].includes(matched.status)
      || !matched.exposureKept || matched.outputComp <= 0
      || !matched.highlightEnabled
      || !["soft_ceiling", "peak_fit"].includes(matched.highlightMode) || matched.lumaPoints !== 5
      || !matched.lumaNeutral || !matched.globalCurvesCopied || !matched.fiveBands || !matched.zonesNeutral || matched.localPoints !== 5
      || !matched.localCurvesNeutral || !matched.localTonalMaterialized || !matched.localMaskPreserved
      || !matched.grainCopied
      || !matched.gpuEligible || !matched.gpuRendered || matched.acceptedLane !== "sdr"
      || matched.acceptedGeneration !== matched.generation || matched.acceptedTransport !== "WebGPU"
      || !matched.helperEligibilityCorrect) {
      throw new Error(`Visible SDR materialization contract failed: ${JSON.stringify(matched)}`);
    }
    if (matched.metrics.p95_luma_error > 0.05 || matched.metrics.p95_oklab_error > 0.05) {
      throw new Error(`Committed match exceeded its safety gate: ${JSON.stringify(matched.metrics)}`);
    }

    assert.equal(await page.evaluate(() => state.adjustments.sdr.linked_to_hdr), false);
    const matchedDocument = await page.evaluate(() => structuredClone(state.editDocument));
    interactionRequests.tracking = true;
    const exposureInteraction = await page.evaluate(() => {
      const beforeGeneration = state.previewGeneration.sdr;
      const beforeExposure = state.adjustments.sdr.exposure;
      commitAdjustmentValue("sdr.exposure", Math.min(4, beforeExposure + 0.5), { manual: true });
      return { beforeGeneration, beforeExposure };
    });
    await page.waitForFunction(({ beforeGeneration }) => (
      state.previewGeneration.sdr > beforeGeneration
      && state.acceptedPresentation?.lane === "sdr"
      && state.acceptedPresentation?.generation === state.previewGeneration.sdr
      && state.acceptedPresentation?.transport === "WebGPU"
    ), exposureInteraction, { timeout: 15_000 });
    // Leave enough time for the settled scheduler to expose any late CPU
    // fallback that followed an optimistic GPU frame.
    await page.waitForTimeout(600);
    interactionRequests.tracking = false;
    const exposureResult = await page.evaluate(() => ({
      exposure: state.adjustments.sdr.exposure,
      generation: state.previewGeneration.sdr,
      acceptedGeneration: state.acceptedPresentation?.generation,
      acceptedTransport: state.acceptedPresentation?.transport,
      gpuEligible: gpuPreviewEligible("sdr"),
    }));
    if (exposureResult.exposure <= exposureInteraction.beforeExposure
      || exposureResult.acceptedGeneration !== exposureResult.generation
      || exposureResult.acceptedTransport !== "WebGPU" || !exposureResult.gpuEligible
      || interactionRequests.cpuSdrPreviews !== 0) {
      throw new Error(`Matched SDR exposure left the resident WebGPU path: ${JSON.stringify({
        exposureInteraction, exposureResult, interactionRequests,
      })}`);
    }

    await page.evaluate(() => syncGlobalEditState());
    const edited = await page.evaluate(() => structuredClone(state.editDocument));
    const expected = structuredClone(matchedDocument);
    expected.global_adjustments.sdr.exposure = edited.global_adjustments.sdr.exposure;
    assert.deepEqual(edited.global_adjustments, expected.global_adjustments,
      "moving Exposure preserves every other matched control");
    assert.deepEqual(edited.local_adjustments, expected.local_adjustments);
    // Compare actual GPU pixels with the original recipe plus only Exposure.
    // Identical recipes on the same GPU must be byte-identical, not approximate.
    const images = await page.evaluate(async expected => {
      state.previewScheduler?.cancel();
      if (state.gpuDraftInFlight) await state.gpuDraftInFlight.catch(() => null);
      const read = async adjustments => {
        const canvas = document.createElement('canvas');
        const result = await state.gpuPreview.renderTo(canvas, state.session.session_id, 'sdr', adjustments,
          sampleCurvePoints, 768, state.editDocument.local_adjustments, state.editRevision, null,
          projectReferenceWhiteNits(), {width: state.session.source.width, height: state.session.source.height},
          {measureOnly:true, scopeAnalysis:true, sourceLane:'hdr', frameAnchor:true});
        if (!result) throw Error('GPU reference refused');
        const pixels = await state.gpuPreview.analyzeScope(canvas, {width:canvas.width,height:canvas.height,tier:'picture',raw:true});
        return Array.from(pixels.halves);
      };
      return [await read(state.adjustments), await read(expected.global_adjustments)];
    }, expected);
    assert.deepEqual(images[0], images[1], 'picture changes only by the edited control');

    const interactionCleanup = await page.evaluate(async (matchedRecipe) => {
      await syncGlobalEditState();
      const undone = await queueEditCommand("undo");
      return {
        undone,
        revision: state.editRevision,
        restored: JSON.stringify(state.adjustments.sdr) === matchedRecipe,
      };
    }, matched.recipe);
    if (!interactionCleanup.undone || !interactionCleanup.restored) {
      throw new Error(`Could not restore the matched recipe after the exposure performance check: ${JSON.stringify(interactionCleanup)}`);
    }

    const previewBody = { edit_revision: interactionCleanup.revision, long_edge: 768, hdr_display: false, include_locals: true };
    const firstPreview = await page.request.post(`${baseUrl}/api/session/${session.session_id}/preview/sdr`, {
      data: previewBody,
    });
    const secondPreview = await page.request.post(`${baseUrl}/api/session/${session.session_id}/preview/sdr`, {
      data: previewBody,
    });
    const firstBytes = await firstPreview.body();
    const secondBytes = await secondPreview.body();
    if (!firstPreview.ok() || !secondPreview.ok() || !sameBuffer(firstBytes, secondBytes)) {
      throw new Error(`Materialized SDR denoise/grain preview was not deterministic: ${JSON.stringify({
        firstStatus: firstPreview.status(), secondStatus: secondPreview.status(),
        firstLength: firstBytes.length, secondLength: secondBytes.length,
        firstPrefix: firstBytes.subarray(0, 32).toString("hex"),
        secondPrefix: secondBytes.subarray(0, 32).toString("hex"),
      })}`);
    }

    const history = await page.evaluate(async (matchedRecipe) => {
      const undone = await queueEditCommand("undo");
      const undoState = {
        undone,
        status: state.editDocument.sdr_match.materialized_status,
        sdr: JSON.stringify(state.adjustments.sdr),
      };
      const redone = await queueEditCommand("redo");
      return {
        undoState,
        redone,
        restored: JSON.stringify(state.adjustments.sdr) === matchedRecipe,
        status: state.editDocument.sdr_match.materialized_status,
      };
    }, matched.recipe);
    if (!history.undoState.undone || history.undoState.status !== null
      || history.undoState.sdr !== authored.beforeSdr || !history.redone || !history.restored
      || !history.status) {
      throw new Error(`Match Undo/Redo was not atomic: ${JSON.stringify(history)}`);
    }

    interactionRequests.tracking = false;
    const modules = [
      { group: "hsl", button: "hsl-match-hdr", keys: ["hsl", "hsl_section_enabled"],
        setup: { hsl_section_enabled: true }, copies: true },
      { group: "curves", button: "curves-match-hdr",
        keys: ["curves_section_enabled", "luma_curve", "red_curve", "green_curve", "blue_curve"],
        setup: { curves_section_enabled: false, red_curve: [[0, 0], [.5, .46], [1, 1]] }, copies: true },
      { group: "sdr-tone", button: "tone-match-hdr",
        keys: ["tone_section_enabled", "exposure", "output_exposure", "contrast", "blacks", "shadows", "midtones", "highlights", "whites",
          "tone_equalizer_section_enabled", "tone_equalizer_nodes"], setup: { exposure: matchedDocument.global_adjustments.sdr.exposure + .15, output_exposure: 0 } },
      { group: "sdr-highlights", button: "highlight-match-hdr",
        keys: ["highlight_section_enabled", "highlight_compression_mode", "highlight_compression_start_percent",
          "highlight_compression_softness", "highlight_compression_color_handling", "highlight_compression_peak_detail",
          "highlight_compression_bias", "highlight_compression_attenuation", "highlight_compression_peak_measurement"],
        setup: { highlight_compression_start_percent: 50 } },
    ];
    for (const { group, button, keys, setup, copies } of modules) {
      const before = await page.evaluate(async setup => {
        const adjustments = structuredClone(state.adjustments);
        Object.assign(adjustments.sdr, setup);
        if (Object.keys(setup).length) await queueEditCommand("set_global_adjustments", { adjustments });
        return { revision: state.editRevision, document: structuredClone(state.editDocument) };
      }, setup);
      const groupToggle = page.locator(`[data-group="${group}"] .group-toggle`).first();
      if (await groupToggle.getAttribute("aria-expanded") !== "true") await groupToggle.click();
      await page.locator(`#${button}`).click();
      await page.waitForFunction(revision => state.editRevision > revision && !state.sdrMatchInFlight,
        before.revision, { timeout: 15000 });
      const after = await page.evaluate(() => structuredClone(state.editDocument));
      const expected = structuredClone(before.document);
      for (const key of keys) {
        if (copies) assert.deepEqual(after.global_adjustments.sdr[key], expected.global_adjustments.hdr[key], button);
        expected.global_adjustments.sdr[key] = after.global_adjustments.sdr[key];
      }
      if (button === "tone-match-hdr") {
        const slider = page.locator('input[data-path="sdr.output_exposure"]');
        assert(await slider.isVisible());
        assert((await page.locator('output[data-value-path="sdr.output_exposure"]').innerText()).endsWith(" EV"));
        assert(after.global_adjustments.sdr.output_exposure > 0);
      }
      assert.notDeepEqual(after.global_adjustments.sdr, before.document.global_adjustments.sdr, button);
      assert.deepEqual(after, expected, `${button} changed another module`);
      const undone = await page.evaluate(async () => {
        await queueEditCommand("undo");
        return structuredClone(state.editDocument);
      });
      assert.deepEqual(undone, before.document, `${button} must be exactly one Undo step`);
      if (Object.keys(setup).length) await page.evaluate(() => queueEditCommand("undo"));
    }

    const reset = await page.evaluate(async () => {
      state.adjustments.sdr = JSON.parse(JSON.stringify(defaultAdjustments().sdr));
      const applied = await queueEditCommand("set_global_adjustments", {
        adjustments: JSON.parse(JSON.stringify(state.adjustments)),
      });
      return {
        applied,
        lumaNeutral: state.adjustments.sdr.luma_curve.every(([x, y]) => Math.abs(x - y) < 1e-7),
      };
    });
    const resetRevision = await page.evaluate(() => state.editRevision);
    const resetPreview = await page.request.post(`${baseUrl}/api/session/${session.session_id}/preview/sdr`, {
      data: { edit_revision: resetRevision, long_edge: 768, hdr_display: false, include_locals: true },
    });
    const resetBytes = await resetPreview.body();
    if (!reset.applied || !reset.lumaNeutral || sameBuffer(firstBytes, resetBytes)) {
      throw new Error(`Resetting visible modules did not remove the match effect: ${JSON.stringify(reset)}`);
    }

    console.log(JSON.stringify({
      preparedRevision: authored.revision,
      matchedRevision: matched.revision,
      status: matched.status,
      metrics: matched.metrics,
      visibleCurves: { global: matched.lumaPoints, local: matched.localPoints },
      directWebGpu: matched.gpuRendered && matched.acceptedGeneration === matched.generation,
      exposureInteraction: { ...exposureResult, requests: interactionRequests },
      undoRedo: history.undoState.undone && history.redone && history.restored,
      resetRemovedEffect: !sameBuffer(firstBytes, resetBytes),
    }));
  } finally {
    page.off("request", observeRequest);
  }
}
