// A tight crop or rotation at Fit must reach "Ready" with the right picture.
// Magnified Fit draws the cropped frame as a bounded region on the detail
// layer (the display canvas is retired to 1x1). The viewer must still call
// that exact, current picture Ready, both when the region is Tiled and when it
// is Direct, and the picture shown must be the cropped frame, not a stale one.
//   node tests/run-in-electron.js tests/crop-fit-ready.js
const assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const python = require("../tools/lib/platform.cjs").pythonExecutable();

const SHAPES = [
  { tag: "tight-wide", crop: { x: 0, y: 0.125, width: 0.25, height: 0.28 } },
  { tag: "tight-narrow", crop: { x: 0.28, y: 0.125, width: 0.18, height: 0.28 } },
  { tag: "tiny-square", crop: { x: 0.5, y: 0.3, width: 0.06, height: 0.34 } },
  { tag: "rotate-90", crop: { x: 0.2, y: 0.3, width: 0.5, height: 0.1 }, rotation: 90 },
  { tag: "rotate-270", crop: { x: 0.3, y: 0.6, width: 0.6, height: 0.08 }, rotation: 270 },
  { tag: "straighten-7", crop: { x: 0.05, y: 0.15, width: 0.22, height: 0.5 }, straighten: 7 },
];

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crop-fit-ready-"));
  const photo = path.join(root, "crop-fit.tiff");
  // A wide, dark frame with two small bright marks and a noisy band, so a
  // tight crop is far smaller than the viewer and Fit magnifies it.
  execFileSync(python, ["-c", `
import sys, numpy as np, tifffile
image = np.full((320, 1800, 3), .024, np.float32)
image[106:109, 274:277] = .72
image[106:109, 453:456] = .72
image[:, 850:1750] = .155 + np.random.default_rng(179).normal(0, .045, (320, 900, 1)).astype(np.float32)
tifffile.imwrite(sys.argv[1], image, photometric="rgb")
`, photo]);
  const browser = await chromium.launch(), page = await browser.newPage();
  const base = process.env.HDR_FINISHER_URL || "http://127.0.0.1:8765";
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const failures = [];
  try {
    await page.goto(base);
    await page.waitForFunction(() => state.gpuPreview?.available, null, { timeout: 30000 });
    await page.evaluate(async (file) => {
      const grant = await desktop.grantSourcePath(file);
      let job = (await projectIo.createImportJob(fetch, { grant: grant.grant })).payload;
      while (!["ready", "error", "cancelled"].includes(job.state)) {
        await new Promise((resolve) => setTimeout(resolve, 150));
        job = (await projectIo.pollImportJob(fetch, job.job_id)).payload;
      }
      if (job.state !== "ready") throw Error(JSON.stringify(job));
      const session = (await projectIo.fetchSession(fetch, job.session_id)).payload.session;
      await activateDesktopSession(session, "");
      activateWorkflowTab("grade");
    }, photo);
    const ready = () => viewerState().status === "ready";
    await page.waitForFunction(ready, null, { timeout: 120000 });
    for (const execution of ["tiled", "direct"]) {
      for (const shape of SHAPES) {
        const label = `${execution} ${shape.tag}`;
        await page.evaluate(async ({ shape, execution }) => {
          if (state.zoomMode !== "fit") setZoomMode?.("fit");
          state.gpuPreview.executionOverride = execution === "direct" ? "direct" : null;
          const document = structuredClone(state.editDocument);
          const geometry = document.global_adjustments.shared.geometry;
          Object.assign(geometry.crop, shape.crop);
          geometry.rotation = shape.rotation ?? 0;
          geometry.straighten_angle = shape.straighten ?? 0;
          if (!await queueEditCommand("replace_document", { document })) throw Error("Crop rejected");
        }, { shape, execution });
        const settled = await page.waitForFunction(() => {
          const accepted = state.acceptedPresentation, scheduler = state.previewScheduler;
          return viewerState().status === "ready" && accepted?.exact
            && accepted.geometrySignature === geometrySignature()
            && !scheduler?.frameInFlight && !scheduler?.framePending && !scheduler?.settleInFlight
            && !state.gpuDraftInFlight;
        }, null, { timeout: 60000 }).then(() => true, () => false);
        const report = await page.evaluate(() => {
          const canvas = els.previewCanvas, accepted = state.acceptedPresentation, region = canvas.hdrFrameRegion;
          const layer = canvas.hdrSharpDetail?.element || els.previewDenoiseDetail;
          const frame = gpuFrameSizeAt?.(accepted?.processedLongEdge);
          return {
            status: viewerState().status, label: els.previewQualityStatus?.textContent,
            zoom: state.zoomMode, canvas: [canvas.width, canvas.height], canvasShown: canvas.style.display,
            accepted: accepted && { exact: accepted.exact, edge: accepted.processedLongEdge, tier: accepted.tier,
              requestedTier: accepted.requestedTier, gen: accepted.generation === state.previewGeneration[state.currentView],
              geometry: accepted.geometrySignature === geometrySignature(), width: accepted.width, height: accepted.height },
            requiredEdge: requiredProcessingLongEdge(),
            region: region && { frame: [region.frameWidth, region.frameHeight], rect: [region.x, region.y, region.width, region.height],
              edge: region.processingEdge, keyMatch: region.gradeKey === currentWholeFrameKey(state.currentView),
              lane: region.lane, nativeGeometryViewport: region.nativeGeometryViewport },
            layer: layer && { hidden: layer.hidden, size: [layer.width ?? layer.naturalWidth, layer.height ?? layer.naturalHeight] },
            frame,
            wholeBase: Boolean(canvas.hdrWholeFrame),
            visible: region ? visibleOutputRect(region.frameWidth, region.frameHeight,
              { includeWhole: true, element: activePreviewElement() }) : null,
            unavailable: state.previewUnavailableReason,
          };
        });
        console.log(label, settled ? "ready" : "STUCK", JSON.stringify(report));
        if (!settled) { failures.push(label); continue; }
        // The picture shown is the cropped frame: its aspect matches the crop.
        const frame = report.region?.frame || report.frame && [report.frame.width, report.frame.height];
        if (frame && !shape.rotation && !shape.straighten) {
          const expected = (shape.crop.width * 1800) / (shape.crop.height * 320);
          const aspect = frame[0] / frame[1];
          if (Math.abs(aspect / expected - 1) > 0.04) failures.push(`${label} aspect ${aspect} != ${expected}`);
        }
        // The accepted picture is the one on screen, at the frame's own size.
        const shown = report.region ? report.region.frame : report.canvas;
        if (shown.join("x") !== `${report.accepted?.width}x${report.accepted?.height}`)
          failures.push(`${label} shows ${shown.join("x")}, accepted ${report.accepted?.width}x${report.accepted?.height}`);
        // Every shape here is smaller than the viewer, so the Tiled route draws
        // the magnified Fit picture as one region (the case that stuck).
        if (execution === "tiled" && !report.region?.nativeGeometryViewport)
          failures.push(`${label} did not use the Fit geometry region`);
        if (report.region) {
          // A Ready region must cover the whole cropped frame at Fit.
          const [w, h] = report.region.frame, r = report.region.rect;
          if (!(r[0] <= 0 && r[1] <= 0 && r[0] + r[2] >= w && r[1] + r[3] >= h) || report.layer?.hidden)
            failures.push(`${label} region does not cover the Fit frame`);
        }
      }
    }
    await page.evaluate(() => { state.gpuPreview.executionOverride = null; });
    assert.deepEqual(errors, []);
    assert.deepEqual(failures, []);
    console.log("crop-fit-ready passed");
  } finally {
    await browser.close().catch(() => null);
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
