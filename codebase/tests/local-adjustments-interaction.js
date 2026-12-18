const { chromium } = require("playwright");
const { importTestPattern } = require("./helpers/import-test-pattern");
const { selectLocalDraft, commitLocalDraft } = require("./helpers/local-adjustments");
const path = require("path");
const fs = require("fs");

const baseUrl = process.env.HDR_FINISHER_URL || "http://127.0.0.1:8765";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function overlayPixelCount(page) {
  return page.locator("#local-mask-overlay").evaluate((canvas) => {
    const context = canvas.getContext("2d");
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let visible = 0;
    for (let index = 3; index < pixels.length; index += 4) {
      if (pixels[index] > 0) visible += 1;
    }
    return visible;
  });
}

async function canvasVariationCount(locator) {
  return locator.evaluate((canvas) => {
    const context = canvas.getContext("2d");
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const base = [pixels[0], pixels[1], pixels[2], pixels[3]];
    let varied = 0;
    for (let index = 0; index < pixels.length; index += 16) {
      if (
        Math.abs(pixels[index] - base[0])
        + Math.abs(pixels[index + 1] - base[1])
        + Math.abs(pixels[index + 2] - base[2])
        + Math.abs(pixels[index + 3] - base[3]) > 20
      ) varied += 1;
    }
    return varied;
  });
}

(async () => {
  const outputDirectory = path.resolve(__dirname, "../output/local-adjustments");
  fs.mkdirSync(outputDirectory, { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    channel: process.env.HDR_FINISHER_BROWSER_CHANNEL || "msedge",
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const pageErrors = [];
  const requestFailures = [];
  const supersededSourceCancellations = [];
  const cancelledActivity = [];
  // Observe the app's own AbortSignal. Network cancellation alone cannot
  // establish that a superseded draw deliberately released its claim.
  await page.addInitScript(() => {
    const original = window.fetch;
    const reports = window.activityReports = [];
    window.fetch = function (url, options) {
      const promise = original.apply(this, arguments);
      if (url === "/api/delivery/gpu/activity" && options?.method === "POST") {
        const report = { body: options.body, id: JSON.parse(options.body).id };
        reports.push(report);
        promise.then(response => { report.ok = response.ok; }, error => {
          if (error.name === "AbortError" && options.signal?.aborted)
            report.cancelledAt = reports.length;
        });
      }
      return promise;
    };
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText || "unknown failure";
    if (failure === "net::ERR_ABORTED" && /\/(preview|scopes)(\/|\?)/.test(request.url())) return;
    if (failure === "net::ERR_ABORTED" && request.method() === "POST"
        && request.url() === new URL("/api/delivery/gpu/activity", baseUrl).href) {
      cancelledActivity.push(request.postData());
      return;
    }
    // Source requests may be superseded by a newer state or a different
    // draw of the same pixels (for example, viewport tiles replaced by Fit).
    // Keep aborts pending until we can verify state or replacement coverage.
    if (failure === "net::ERR_ABORTED" && request.method() === "GET") {
      const url = new URL(request.url());
      const match = url.pathname.match(/^\/api\/session\/([^/]+)\/(?:proxy(?:-stream)?|source-tile)\/(hdr|sdr)$/);
      if (match && url.searchParams.has("edit_revision") && url.searchParams.has("geometry_signature")) {
        supersededSourceCancellations.push({
          sessionId: match[1],
          lane: match[2],
          editRevision: Number(url.searchParams.get("edit_revision")),
          geometrySignature: url.searchParams.get("geometry_signature"),
          url: request.url(),
        });
        return;
      }
    }
    if (failure === "net::ERR_ABORTED" && /\/local-mask\/[^/]+\/preview$/.test(new URL(request.url()).pathname)) return;
    // The best-effort Denoise warm-up (no edit revision) may be dropped; it never feeds a frame.
    if (failure === "net::ERR_ABORTED" && request.method() === "GET" && /\/denoise-measurement\/(hdr|sdr)$/.test(new URL(request.url()).pathname) && !new URL(request.url()).searchParams.has("edit_revision")) return;
    if (failure === "net::ERR_ABORTED" && request.method() === "GET" && /\/local-mask\/[^/]+$/.test(new URL(request.url()).pathname)) return;
    requestFailures.push(`${request.method()} ${request.url()}: ${failure}`);
  });

  try {
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    assert(await page.locator(".local-stack-surface").count() === 1, "The persistent local-adjustment list surface is missing.");
    const creationTools = await page.locator("[data-local-tool]").count();
    assert(creationTools >= 5 && await page.locator("[data-local-tool]:disabled").count() === creationTools, "Local creation tools should require a loaded source.");
    await importTestPattern(page);
    await page.locator("#grade-workflow-panel").waitFor({ state: "visible", timeout: 30000 });
    await page.locator("#preview-status").waitFor({ state: "hidden", timeout: 60000 }).catch(() => null);

    const localToggle = page.locator("#grade-mode-local");
    await localToggle.click();
    assert(await localToggle.getAttribute("aria-selected") === "true", "Local mode was not selected.");
    assert(await page.locator("#local-adjustments-group").evaluate((node) => !node.classList.contains("collapsed")), "Local group remained collapsed.");
    assert(await page.locator('[data-control-panel="global"]').isHidden(), "Global controls remained visible in Local mode.");

    const expectedTools = ["brush", "linear_gradient", "luminance_range", "path"];
    for (let index = 0; index < expectedTools.length; index += 1) {
      const tool = expectedTools[index];
      const button = page.locator(`[data-local-tool="${tool}"]`);
      const draftId = await selectLocalDraft(page, tool);
      await page.waitForFunction((assignedTool) => selectedMaskLeaf(selectedLocal())?.type === assignedTool, tool);
      await page.waitForFunction((count) => document.querySelectorAll("#local-adjustment-list > li").length === count, index + 1);
      assert(await button.getAttribute("aria-pressed") === "true", `${tool} did not expose immediate active state.`);
      if (tool !== "path") {
        assert(!await button.isDisabled(), `${tool} must remain available to create another adjustment.`);
      }
      if (tool !== "brush") await commitLocalDraft(page, tool, draftId);
      let gpuLuma = false;
      if (tool === "luminance_range") {
        gpuLuma = await page.evaluate(() => Boolean(state.gpuPreview?.available));
        if (gpuLuma) {
          await page.waitForFunction(() => {
            const resources = window.HDRFinisherPerformance.gpuSnapshot().resources;
            return resources.sceneLuminanceTextures > 0 && resources.localMasks > 0;
          });
        } else {
          await page.waitForFunction(() => {
            const local = selectedLocal();
            const cached = local ? localAuthoritativeMaskCache.get(local.id) : null;
            return Boolean(cached && cached.signature === localMaskSpatialSignature(local.mask));
          });
        }
      }
      const visiblePixels = await overlayPixelCount(page);
      if (tool === "brush") {
        assert(visiblePixels === 0, "A new brush mask should start empty instead of painting a default blob.");
      } else if (tool === "luminance_range" && gpuLuma) {
        assert(await page.locator("#preview-canvas").isVisible(), "The GPU-resident Luma overlay did not remain on the preview canvas.");
      } else {
        assert(visiblePixels > 100, `${tool} did not render a visible preview gizmo.`);
      }
      const visibilityBefore = await page.evaluate(() => ({
        revision: state.editRevision,
        document: JSON.stringify(state.editDocument),
        localId: selectedLocal().id,
      }));
      const gizmoToggle = page.locator("#local-gizmo-toggle");
      await gizmoToggle.click();
      assert(await gizmoToggle.textContent() === "Show gizmo to edit", `${tool} did not expose the hidden-gizmo state.`);
      assert(await gizmoToggle.getAttribute("aria-pressed") === "true", `${tool} gizmo toggle did not expose its pressed state.`);
      const maskOverlay = page.locator("#local-mask-overlay");
      assert(!await maskOverlay.evaluate((canvas) => canvas.classList.contains("editing")), `${tool} kept invisible gizmo hit-testing enabled.`);
      const visibilityAfter = await page.evaluate(() => ({
        revision: state.editRevision,
        document: JSON.stringify(state.editDocument),
        hidden: state.localHiddenGizmoIds.has(selectedLocal().id),
        enabled: selectedLocal().enabled,
      }));
      assert(visibilityAfter.hidden, `${tool} did not remember gizmo visibility by adjustment ID.`);
      assert(visibilityAfter.enabled !== false, `${tool} hiding disabled the local adjustment.`);
      assert(visibilityAfter.revision === visibilityBefore.revision && visibilityAfter.document === visibilityBefore.document,
        `${tool} gizmo visibility entered project state or undo history.`);
      if (visiblePixels > 100 && tool !== "luminance_range") {
        const hiddenPixels = await overlayPixelCount(page);
        assert(hiddenPixels > 100, `${tool} hiding the gizmo also removed the mask overlay.`);
      }
      const editBefore = await page.evaluate(() => JSON.stringify(selectedMaskLeaf(selectedLocal())));
      const hiddenOverlayBox = await maskOverlay.boundingBox();
      await page.mouse.click(hiddenOverlayBox.x + 20, hiddenOverlayBox.y + 20);
      assert(await page.evaluate(() => state.localPointerGesture === null), `${tool} accepted an editing gesture while hidden.`);
      assert(await page.evaluate(() => JSON.stringify(selectedMaskLeaf(selectedLocal()))) === editBefore, `${tool} changed after a hidden-gizmo pointer gesture.`);
      await gizmoToggle.click();
      assert(await gizmoToggle.textContent() === "Hide gizmo", `${tool} did not restore its gizmo.`);
      await page.locator("#preview-primary-pane").screenshot({
        path: path.join(outputDirectory, `local-adjustments-${tool.replaceAll("_", "-")}-overlay-qa.png`),
      });
      // Preserve the empty-brush check, then save content before switching tools.
      if (tool === "brush") await commitLocalDraft(page, tool, draftId);
    }
    const localRows = page.locator("#local-adjustment-list .local-adjustment-select[data-local-id]");
    await localRows.first().click();
    await page.locator("#local-gizmo-toggle").click();
    await localRows.nth(1).click();
    assert(await page.locator("#local-gizmo-toggle").textContent() === "Hide gizmo", "Gizmo visibility leaked to a different adjustment.");
    await localRows.first().click();
    assert(await page.locator("#local-gizmo-toggle").textContent() === "Show gizmo to edit", "Per-adjustment gizmo visibility was lost after switching adjustments.");
    await page.locator("#local-gizmo-toggle").click();
    const featherSamples = await page.evaluate(() => [0, 0.08, 0.25, 0.5, 0.75, 1].map((amount) => {
      const settings = brushStrokeSettings({
        brush_radius: 0.05,
        brush_hardness: 1 - amount,
        brush_flow: 1,
        brush_opacity: 1,
        brush_smoothing: 0.35,
        strokes: [],
      });
      return { radius: settings.radius, innerRadius: settings.radius * settings.hardness };
    }));
    assert(featherSamples.every((sample, index) => index === 0 || sample.radius > featherSamples[index - 1].radius), "Brush Feather response is not strictly monotonic.");
    assert(featherSamples.every((sample) => Math.abs(sample.innerRadius - 0.05) < 1e-8), "Brush Feather changed the solid brush core.");
    const maskFeatherSmoothing = await page.evaluate(() => {
      const size = 129;
      const source = document.createElement("canvas");
      source.width = size;
      source.height = size;
      const context = source.getContext("2d");
      context.fillStyle = "rgb(255, 38, 61)";
      context.beginPath();
      context.arc(size / 2, size / 2, 10, 0, Math.PI * 2);
      context.fill();
      return [0, 0.25, 0.5, 0.75, 1].map((amount) => {
        const output = postProcessBrushMaskPreview(source, { mask_shift_edge: 0, mask_feather: amount * 0.05 }, size, size);
        const alpha = output.getContext("2d").getImageData(0, 0, size, size).data.filter((_, index) => index % 4 === 3);
        const peak = Math.max(...alpha);
        return {
          peak,
          softPixels: alpha.filter((value) => value > 2 && value < peak - 2).length,
          outside: alpha[Math.floor(size / 2) * size + Math.floor(size / 2) + 25],
        };
      });
    });
    assert(maskFeatherSmoothing.slice(1).every((sample) => Math.abs(sample.peak - maskFeatherSmoothing[0].peak) <= 2), `Mask Feather changed peak density: ${JSON.stringify(maskFeatherSmoothing)}`);
    assert(maskFeatherSmoothing.every((sample, index) => index === 0 || sample.softPixels > maskFeatherSmoothing[index - 1].softPixels), `Mask Feather did not progressively smooth the edge: ${JSON.stringify(maskFeatherSmoothing)}`);
    assert(maskFeatherSmoothing.at(-1).outside > 2, `Maximum Mask Feather is still too narrow: ${JSON.stringify(maskFeatherSmoothing)}`);
    await page.screenshot({ path: path.join(outputDirectory, "local-adjustments-overlay-qa.png"), fullPage: false });

    const brushRow = localRows.first();
    await brushRow.click();
    const brushSize = page.locator(".local-mask-subpanel").first().locator('input[type="range"]').first();
    const brushPanel = page.locator("details.local-mask-subpanel").first();
    if (!await brushPanel.evaluate(panel => panel.open)) await brushPanel.locator("summary").click();
    await brushSize.fill("0.1");
    await brushSize.dblclick();
    assert(await brushSize.inputValue() === "0.025", "Double-click did not reset the dynamic Brush Size slider to its declared default.");
    const eraser = page.locator("#local-eraser");
    assert(!(await eraser.isDisabled()), "Erase should be available for a selected brush mask.");

    const overlay = page.locator("#local-mask-overlay");
    const overlayBox = await overlay.boundingBox();
    assert(overlayBox && overlayBox.width > 40 && overlayBox.height > 40, "Local mask overlay is not drawable.");
    let editResponse = page.waitForResponse((response) => response.url().includes("/edit-commands") && response.request().method() === "POST");
    await page.mouse.move(overlayBox.x + overlayBox.width * 0.30, overlayBox.y + overlayBox.height * 0.42);
    await page.mouse.down();
    await page.mouse.move(overlayBox.x + overlayBox.width * 0.60, overlayBox.y + overlayBox.height * 0.52, { steps: 8 });
    await page.mouse.up();
    assert((await editResponse).ok(), "Brush paint stroke edit command failed.");

    await eraser.click();
    assert(await eraser.getAttribute("aria-pressed") === "true", "Erase did not activate for the brush mask.");
    editResponse = page.waitForResponse((response) => response.url().includes("/edit-commands") && response.request().method() === "POST");
    await page.mouse.move(overlayBox.x + overlayBox.width * 0.35, overlayBox.y + overlayBox.height * 0.45);
    await page.mouse.down();
    await page.mouse.move(overlayBox.x + overlayBox.width * 0.55, overlayBox.y + overlayBox.height * 0.55, { steps: 5 });
    await page.mouse.up();
    assert((await editResponse).ok(), "Brush/Erase stroke edit command failed.");

    await localRows.nth(1).click();
    assert(await eraser.count() === 0, "Erase should be absent from non-brush settings.");
    assert(await page.evaluate(() => !state.localErase), "Erase remained active after selecting a non-brush mask.");
    editResponse = page.waitForResponse((response) => response.url().includes("/edit-commands") && response.request().method() === "POST");
    await page.mouse.move(overlayBox.x + overlayBox.width * 0.25, overlayBox.y + overlayBox.height * 0.35);
    await page.mouse.down();
    await page.mouse.move(overlayBox.x + overlayBox.width * 0.75, overlayBox.y + overlayBox.height * 0.65, { steps: 4 });
    await page.mouse.up();
    assert((await editResponse).ok(), "Gradient gesture edit command failed.");

    await localRows.nth(2).click();
    const previewBox = await page.locator("#preview-canvas").boundingBox();
    assert(previewBox && previewBox.width > 40 && previewBox.height > 40, "The active preview surface is unavailable for Luma editing.");
    editResponse = page.waitForResponse((response) => response.url().includes("/edit-commands") && response.request().method() === "POST");
    await page.mouse.move(previewBox.x + previewBox.width * .373, previewBox.y + previewBox.height * .14);
    await page.mouse.down();
    await page.mouse.move(previewBox.x + previewBox.width * .41, previewBox.y + previewBox.height * .14, { steps: 3 });
    await page.mouse.up();
    assert((await editResponse).ok(), "Luminance-range handle gesture edit command failed.");
    assert(Number(await page.locator("#local-mask-tree-summary input").nth(1).inputValue()) > -8, "Luminance-range handle did not update its EV value.");

    await localRows.nth(3).click();
    editResponse = page.waitForResponse((response) => response.url().includes("/edit-commands") && response.request().method() === "POST");
    await page.mouse.move(overlayBox.x + overlayBox.width * 0.30, overlayBox.y + overlayBox.height * 0.30);
    await page.mouse.down();
    await page.mouse.move(overlayBox.x + overlayBox.width * 0.38, overlayBox.y + overlayBox.height * 0.38, { steps: 3 });
    await page.mouse.up();
    const pathResponse = await editResponse;
    if (!pathResponse.ok()) {
      throw new Error(`Path-node gesture edit command failed (${pathResponse.status()}): ${await pathResponse.text()}`);
    }
    await localRows.nth(1).click();

    const histogram = page.locator("#histogram");
    await page.locator("#scope-mode").selectOption("waveform");
    await page.waitForFunction(() => document.querySelector("#scope-title")?.textContent?.toLowerCase().includes("waveform"));
    assert(await canvasVariationCount(histogram) > 100, "Waveform canvas remained visually blank after local edits.");
    await page.locator("#analysis-dock").screenshot({ path: path.join(outputDirectory, "local-adjustments-waveform-qa.png") });

    await page.locator("#scope-mode").selectOption("histogram");
    await page.waitForFunction(() => document.querySelector("#scope-title")?.textContent?.toLowerCase().includes("histogram"));
    assert(await canvasVariationCount(histogram) > 100, "Histogram canvas remained visually blank after local edits.");
    await page.locator("#analysis-dock").screenshot({ path: path.join(outputDirectory, "local-adjustments-histogram-qa.png") });

    await page.locator("#scope-mode").selectOption("vectorscope");
    await page.waitForFunction(() => document.querySelector("#scope-title")?.textContent?.toLowerCase().includes("vectorscope"));
    assert(await canvasVariationCount(histogram) > 100, "Vectorscope canvas remained visually blank after local edits.");

    const localRailShot = path.join(outputDirectory, "local-adjustments-local-qa.png");
    await page.locator(".grade-rail").screenshot({ path: localRailShot });

    await page.locator("#grade-mode-global").click();
    assert(await localToggle.getAttribute("aria-selected") === "false", "Local mode remained selected after returning to Global.");
    const tabs = page.locator("#control-mode-global .lane-switch [role='tab']");
    assert(await tabs.count() === 2, "HDR and SDR folder tabs were not rendered.");
    assert(await tabs.first().getAttribute("aria-selected") === "true", "HDR folder tab was not selected.");
    await tabs.nth(1).click();
    assert(await tabs.nth(1).getAttribute("aria-selected") === "true", "SDR folder tab did not select.");

    const geometryGroup = page.locator('[data-group="geometry"]');
    if (await geometryGroup.evaluate((element) => element.classList.contains("collapsed"))) {
      await geometryGroup.locator(".group-toggle").click();
    }
    assert(await page.locator("#crop-tool-toggle").isVisible() && await page.locator("#rotate-tool-toggle").isVisible(), "Crop and Rotate tool buttons are not both in the side panel.");
    assert(await page.locator("#crop-tool-toggle").evaluate((button) => button.closest(".grade-rail") !== null), "Crop remained in the preview toolbar instead of the control panel.");
    await page.locator("#crop-tool-toggle").click();
    assert(await page.locator("#crop-tool-settings").isVisible(), "Crop settings did not open in the side panel.");
    assert(await page.locator("#crop-editor-overlay").isVisible(), "Crop frame did not open over the viewer.");
    assert(await page.locator("#crop-ratio option").count() >= 12, "Crop aspect-ratio presets are missing.");
    const geometryBeforeCropDraft = await page.evaluate(() => JSON.stringify(state.adjustments.shared.geometry));
    const previewRectBeforeCropDraft = await page.evaluate(() => {
      const rect = activePreviewElement().getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    });
    await page.locator("#crop-ratio").selectOption("16:9");
    await page.waitForTimeout(100);
    const cropDraftState = await page.evaluate(() => ({
      committed: JSON.stringify(state.adjustments.shared.geometry),
      draft: JSON.parse(JSON.stringify(state.cropDraftGeometry)),
      preview: (() => { const rect = activePreviewElement().getBoundingClientRect(); return { width: rect.width, height: rect.height }; })(),
    }));
    assert(cropDraftState.committed === geometryBeforeCropDraft, "Selecting a crop ratio changed committed preview geometry before Apply.");
    assert(cropDraftState.draft.ratio_mode === "16:9", "Crop ratio was not stored in the side-panel draft.");
    assert(Math.abs(cropDraftState.preview.width - previewRectBeforeCropDraft.width) < 0.5 && Math.abs(cropDraftState.preview.height - previewRectBeforeCropDraft.height) < 0.5, "Selecting a crop ratio resized the preview image before Apply.");
    const geometryReset = geometryGroup.locator('[data-reset-group="geometry"]');
    assert(await geometryReset.isVisible(), "Crop & Rotate reset was hidden while draft geometry was modified.");
    assert(!await geometryReset.isDisabled(), "Crop & Rotate reset was disabled while draft geometry was modified.");
    await page.locator("#crop-guide").selectOption("x");
    await page.waitForTimeout(50);
    assert(await canvasVariationCount(page.locator("#crop-guide-canvas")) > 2, "X-pattern crop guide did not render.");
    await page.locator("#crop-guide").selectOption("golden");
    await page.waitForTimeout(50);
    assert(await canvasVariationCount(page.locator("#crop-guide-canvas")) > 2, "Golden-ratio crop guide did not render.");
    await page.locator("#crop-cancel").click();
    assert(await page.locator("#crop-tool-settings").isHidden(), "Crop settings did not close on Cancel.");
    assert(await page.locator("#crop-editor-overlay").isHidden(), "Crop frame did not close on Cancel.");
    assert(await page.evaluate(() => JSON.stringify(state.adjustments.shared.geometry)) === geometryBeforeCropDraft, "Cancel did not discard the crop draft.");

    await page.locator("#crop-tool-toggle").click();
    await page.locator("#crop-ratio").selectOption("4:3");
    const previewRectBeforeCropApply = await page.evaluate(() => {
      const rect = activePreviewElement().getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    });
    await page.locator("#crop-done").click();
    assert(await page.evaluate(() => state.adjustments.shared.geometry.ratio_mode) === "4:3", "Apply crop did not commit the selected aspect ratio.");
    const cropHandoff = await page.evaluate(() => {
      const rect = activePreviewElement().getBoundingClientRect();
      return {
        pending: state.geometryPresentationPending,
        width: rect.width,
        height: rect.height,
      };
    });
    if (cropHandoff.pending) {
      assert(
        Math.abs(cropHandoff.width - previewRectBeforeCropApply.width) < 0.5
          && Math.abs(cropHandoff.height - previewRectBeforeCropApply.height) < 0.5,
        `Applying crop changed viewer zoom before the cropped preview was presented: ${JSON.stringify({ before: previewRectBeforeCropApply, during: cropHandoff })}`,
      );
    }
    const appliedCrop = await page.waitForFunction(() => {
      const preview = activePreviewElement();
      // A regional GPU preview mounts a frame wrapper, not a full bitmap.
      // Check the rendered region's full-frame dimensions against the wrapper.
      const { width, height } = preview instanceof HTMLImageElement
        ? { width: preview.naturalWidth, height: preview.naturalHeight }
        : previewCanvasFrameSize();
      const bitmap = width / height;
      if (!(height > 0 && Math.abs(bitmap - 4 / 3) < 0.01)) return false;
      const rect = preview.getBoundingClientRect();
      return { bitmap, displayed: rect.width / rect.height };
    }, null, { timeout: 30000 });
    const appliedCropRatios = await appliedCrop.jsonValue();
    await appliedCrop.dispose();
    assert(await page.evaluate(() => !state.geometryPresentationPending), "Crop preview handoff remained pending after the cropped frame was presented.");
    assert(Math.abs(appliedCropRatios.displayed - appliedCropRatios.bitmap) < 0.01, `Applied crop was stretched in the viewer: ${JSON.stringify(appliedCropRatios)}`);

    await page.locator("#rotate-tool-toggle").click();
    assert(await page.locator("#rotate-tool-settings").isVisible() && await page.locator("#crop-tool-settings").isHidden(), "Rotate did not reveal only its requisite side-panel settings.");
    const straighten = page.locator("#crop-straighten");
    const straightenBox = await straighten.boundingBox();
    assert(straightenBox, "Straighten slider is unavailable.");
    // Earlier crop/grade anchor work must finish before this draft-only snapshot.
    await page.waitForFunction(() => pendingHighlightAnchors.size === 0 && exactHighlightAnchorInflight.size === 0
      && !state.gpuDraftInFlight,
    null, { timeout: 30000 });
    const straightenStart = await page.evaluate(() => {
      const preview = activePreviewElement();
      const rect = preview.getBoundingClientRect();
      return {
        angle: state.adjustments.shared.geometry.straighten_angle,
        generation: { ...state.previewGeneration },
        frameWidth: rect.width,
        frameHeight: rect.height,
        cssWidth: parseFloat(preview.style.width),
        cssHeight: parseFloat(preview.style.height),
        zoom: state.zoomPercent,
        src: preview instanceof HTMLImageElement ? preview.currentSrc : "canvas",
      };
    });
    await page.mouse.move(straightenBox.x + straightenBox.width / 2, straightenBox.y + straightenBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(straightenBox.x + straightenBox.width * 0.62, straightenBox.y + straightenBox.height / 2, { steps: 10 });
    const straightenInteractive = await page.evaluate(() => ({
      angle: state.adjustments.shared.geometry.straighten_angle,
      transform: activePreviewElement().style.getPropertyValue("--interactive-straighten-angle"),
      scale: activePreviewElement().style.getPropertyValue("--interactive-straighten-scale"),
      clipPath: activePreviewElement().style.clipPath,
      generation: { ...state.previewGeneration },
      gridHidden: els.straightenGridOverlay.classList.contains("hidden"),
      gridWidth: parseFloat(els.straightenGridOverlay.style.width),
      gridHeight: parseFloat(els.straightenGridOverlay.style.height),
      cssWidth: parseFloat(activePreviewElement().style.width),
      cssHeight: parseFloat(activePreviewElement().style.height),
      zoom: state.zoomPercent,
    }));
    assert(Math.abs(straightenInteractive.angle) > 0.5 && straightenInteractive.transform.includes("deg"), `Straighten did not update the viewer immediately: ${JSON.stringify(straightenInteractive)}`);
    assert(Math.abs(parseFloat(straightenInteractive.transform) + straightenInteractive.angle) < 0.2, `Interactive Straighten rotated opposite to the authoritative geometry direction: ${JSON.stringify(straightenInteractive)}`);
    assert(straightenInteractive.scale === "1" && !straightenInteractive.clipPath, `Interactive Straighten zoomed or clipped the image instead of moving it behind the fixed grid: ${JSON.stringify(straightenInteractive)}`);
    assert(!straightenInteractive.gridHidden, "Straighten grid was not visible while dragging the slider.");
    assert(Math.abs(straightenInteractive.gridWidth - straightenStart.frameWidth) < 1 && Math.abs(straightenInteractive.gridHeight - straightenStart.frameHeight) < 1, `Straighten grid did not retain the image aspect ratio: ${JSON.stringify({ straightenStart, straightenInteractive })}`);
    assert(await canvasVariationCount(page.locator("#straighten-grid-overlay")) > 100, "Straighten grid canvas did not draw its dense alignment lines.");
    const straightenHdrGenerations = straightenInteractive.generation.hdr - straightenStart.generation.hdr;
    const straightenSdrGenerations = straightenInteractive.generation.sdr - straightenStart.generation.sdr;
    assert(straightenHdrGenerations === 0 && straightenSdrGenerations === 0, `Straighten scheduled an authoritative render before Apply: ${JSON.stringify({ straightenStart, straightenInteractive })}`);
    await page.locator("#preview-primary-pane").screenshot({ path: path.join(outputDirectory, "straighten-grid-overlay-qa.png") });
    await page.mouse.up();
    assert(await page.locator("#straighten-grid-overlay").isHidden(), "Straighten grid remained visible after releasing the slider.");
    await page.waitForTimeout(250);
    const releasedStraighten = await page.evaluate(() => {
      const preview = activePreviewElement();
      return {
        angle: state.adjustments.shared.geometry.straighten_angle,
        transform: preview.style.getPropertyValue("--interactive-straighten-angle"),
        src: preview instanceof HTMLImageElement ? preview.currentSrc : "canvas",
        generation: { ...state.previewGeneration },
        draftOpen: Boolean(state.rotateDraftGeometry),
        cssWidth: parseFloat(preview.style.width),
        cssHeight: parseFloat(preview.style.height),
        zoom: state.zoomPercent,
      };
    });
    assert(Math.abs(releasedStraighten.angle - straightenInteractive.angle) < 0.01, `Straighten changed after pointer release: ${JSON.stringify({ straightenInteractive, releasedStraighten })}`);
    assert(releasedStraighten.transform === straightenInteractive.transform, `Straighten replaced its visual draft after pointer release: ${JSON.stringify({ straightenInteractive, releasedStraighten })}`);
    assert(releasedStraighten.src === straightenStart.src, `Straighten replaced the preview source before Apply: ${JSON.stringify({ straightenStart, releasedStraighten })}`);
    assert(JSON.stringify(releasedStraighten.generation) === JSON.stringify(straightenStart.generation), `Straighten generated a preview before Apply: ${JSON.stringify({ straightenStart, releasedStraighten })}`);
    assert(
      Math.abs(releasedStraighten.cssWidth - straightenStart.cssWidth) < 0.5
        && Math.abs(releasedStraighten.cssHeight - straightenStart.cssHeight) < 0.5
        && Math.abs(releasedStraighten.zoom - straightenStart.zoom) < 0.01,
      `Releasing Straighten changed the fitted viewer scale: ${JSON.stringify({ straightenStart, straightenInteractive, releasedStraighten })}`,
    );
    assert(releasedStraighten.draftOpen, "Straighten closed its transaction on pointer release.");
    await page.locator("#crop-tool-toggle").click();
    const straightenCropCancel = await page.evaluate(() => ({
      angle: state.adjustments.shared.geometry.straighten_angle,
      transform: activePreviewElement().style.getPropertyValue("--interactive-straighten-angle"),
      cropMode: state.cropMode,
      draftOpen: Boolean(state.rotateDraftGeometry),
    }));
    assert(Math.abs(straightenCropCancel.angle - straightenStart.angle) < 0.01, `Opening Crop applied rather than cancelled Straighten: ${JSON.stringify({ straightenStart, straightenCropCancel })}`);
    assert(straightenCropCancel.transform === "" && straightenCropCancel.cropMode && !straightenCropCancel.draftOpen, `Rotate-to-Crop did not cleanly cancel: ${JSON.stringify(straightenCropCancel)}`);

    await page.locator("#crop-cancel").click();
    await page.locator("#rotate-tool-toggle").click();
    await page.evaluate((angle) => {
      beginStraightenGesture();
      updateStraightenInteractive(angle);
      finishStraightenGesture();
      els.rotateApply.click();
    }, releasedStraighten.angle);
    await page.waitForFunction(() => state.geometryTransformHandoffSignature === null, null, { timeout: 30000 });
    const appliedStraighten = await page.evaluate(() => ({
      angle: state.adjustments.shared.geometry.straighten_angle,
      transform: activePreviewElement().style.getPropertyValue("--interactive-straighten-angle"),
      draftOpen: Boolean(state.rotateDraftGeometry),
    }));
    assert(Math.abs(appliedStraighten.angle - releasedStraighten.angle) < 0.01 && appliedStraighten.transform === "" && !appliedStraighten.draftOpen, `Apply rotation did not commit Straighten cleanly: ${JSON.stringify({ releasedStraighten, appliedStraighten })}`);

    const vignetteGroup = page.locator(".vignette-group");
    if (await vignetteGroup.evaluate((element) => element.classList.contains("collapsed"))) {
      await vignetteGroup.locator(".group-toggle").click();
    }
    await page.locator("#vignette-center-handle").waitFor({ state: "visible" });
    const vignettePlacement = await page.evaluate(() => {
      const frame = activePreviewElement().getBoundingClientRect();
      const handle = els.vignetteCenterHandle.getBoundingClientRect();
      return {
        frameCenterX: frame.left + frame.width / 2,
        frameCenterY: frame.top + frame.height / 2,
        handleCenterX: handle.left + handle.width / 2,
        handleCenterY: handle.top + handle.height / 2,
      };
    });
    assert(Math.abs(vignettePlacement.frameCenterX - vignettePlacement.handleCenterX) < 2 && Math.abs(vignettePlacement.frameCenterY - vignettePlacement.handleCenterY) < 2, `Vignette center was not placed in cropped output space: ${JSON.stringify(vignettePlacement)}`);

    const vignetteDragStart = await page.evaluate(() => {
      const frame = activePreviewElement().getBoundingClientRect();
      const handle = els.vignetteCenterHandle.getBoundingClientRect();
      return {
        frameWidth: frame.width,
        centerX: state.adjustments[state.currentView].vignette.center_x,
        handleX: handle.left + handle.width / 2,
        handleY: handle.top + handle.height / 2,
      };
    });
    const vignetteDragPixels = 24;
    await page.mouse.move(vignetteDragStart.handleX + 10, vignetteDragStart.handleY);
    await page.mouse.down();
    await page.mouse.move(vignetteDragStart.handleX + 10 + vignetteDragPixels, vignetteDragStart.handleY, { steps: 3 });
    await page.mouse.up();
    const expectedVignetteCenterX = vignetteDragStart.centerX + vignetteDragPixels / vignetteDragStart.frameWidth;
    const vignetteCenterAfterDrag = await page.evaluate(() => state.adjustments[state.currentView].vignette.center_x);
    assert(Math.abs(vignetteCenterAfterDrag - expectedVignetteCenterX) < 0.005, `Vignette center jumped to the pointer instead of preserving its grab offset: ${JSON.stringify({ vignetteCenterAfterDrag, expectedVignetteCenterX })}`);
    await page.waitForTimeout(500);
    const vignetteCenterAfterRefresh = await page.evaluate(() => state.adjustments[state.currentView].vignette.center_x);
    assert(Math.abs(vignetteCenterAfterRefresh - vignetteCenterAfterDrag) < 0.0001, `Vignette center changed after the drag ended: ${JSON.stringify({ vignetteCenterAfterDrag, vignetteCenterAfterRefresh })}`);

    const globalRailShot = path.join(outputDirectory, "local-adjustments-global-qa.png");
    await page.locator(".grade-rail").screenshot({ path: globalRailShot });

    if (pageErrors.length) throw new Error(`Browser errors: ${pageErrors.join(" | ")}`);
    if (supersededSourceCancellations.length) {
      const activeSource = await page.evaluate(() => ({
        sessionId: state.session?.session_id || null,
        editRevision: state.editRevision,
        geometrySignature: geometrySignature(),
      }));
      for (const cancelled of supersededSourceCancellations) {
        const isSuperseded = cancelled.sessionId !== activeSource.sessionId
          || cancelled.editRevision !== activeSource.editRevision
          || cancelled.geometrySignature !== activeSource.geometrySignature;
        if (!isSuperseded) {
          // Wait for the existing live render to finish. Do not force a new
          // render: that could conceal the loss of the original replacement.
          // An off-lane transport is not proof for the lane it requested.
          const complete = await page.waitForFunction(source => {
            const a = state.acceptedPresentation;
            return source.sessionId === state.session?.session_id && source.lane === state.currentView
              && source.editRevision === state.editRevision && source.geometrySignature === geometrySignature()
              && scopePresentationMatches(a, source.lane) && wholeScopePresentation(a) && a.exact
              && a.processedLongEdge === requiredProcessingLongEdge() && viewerState().status === 'ready'
              && !els.previewCanvas.hdrMissingPreviewTiles
              && activePreviewElement()?.getBoundingClientRect().width > 0;
          }, cancelled, { timeout: 30000 }).then(async handle => { await handle.dispose(); return true; }, () => false);
          if (!complete) requestFailures.push('GET '+cancelled.url+': net::ERR_ABORTED without a complete current picture');
        }
      }
    }
    if (cancelledActivity.length) {
      const reports = await page.evaluate(() => window.activityReports);
      const recovered = reports.filter(report => report.id && report.cancelledAt
        && reports.slice(report.cancelledAt).some(next => next.id === report.id && next.ok));
      for (const body of cancelledActivity) {
        const index = recovered.findIndex(report => report.body === body);
        if (index < 0) requestFailures.push("GPU activity aborted without explicit cancellation and a later successful report from the same client");
        else recovered.splice(index, 1);
      }
      console.log("GPU activity cancellations checked:", cancelledActivity.length);
    }
    if (requestFailures.length) throw new Error(`Request failures: ${requestFailures.join(" | ")}`);
    console.log(JSON.stringify({ locals: expectedTools.length, localRailShot, globalRailShot }));
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
