const { chromium } = require("playwright");
const { importTestPattern } = require("./helpers/import-test-pattern");

const baseUrl = process.env.HDR_FINISHER_URL || "http://127.0.0.1:8000";

async function geometry(curve) {
  return curve.evaluate(() => ({ ...curveEditorLayout(), rect: els.curveEditor.getBoundingClientRect().toJSON() }));
}

function curvePointPosition({ left, right, top, bottom, rect }, x, y) {
  return {
    x: left + x * (rect.width - left - right),
    y: rect.height - bottom - y * (rect.height - top - bottom),
  };
}

(async () => {
  const browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  try {
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await importTestPattern(page);
    await page.waitForFunction(() => document.body.dataset.workflow === "grade");

    // Curves must be available in each grade lane. Local adjustments now have
    // their own mode; unrelated Global modules must not pin this editor test.
    for (const lane of ["sdr", "hdr"]) {
      await page.locator(`#view-${lane}`).click();
      await page.waitForFunction(active => document.body.dataset.activeLane === active, lane);
      if (!await page.locator(`[data-lane-panel="${lane}"] [data-group="curves"]`).isVisible()) {
        throw new Error(`Curves are unavailable in the ${lane.toUpperCase()} grade folder`);
      }
    }

    const gpuAvailable = await page.evaluate(() => Boolean(window.HDRFinisherPerformance.gpuSnapshot()?.available));
    if (gpuAvailable) await page.evaluate(() => window.HDRFinisherPerformance.enableGpuInstrumentation(true));
    await page.locator('[data-group="curves"] .group-toggle').click();

    const curve = page.locator("#curve-editor");
    const pointCount = () => page.evaluate(
      () => window.HDRFinisherPerformance.authoringState().adjustments.hdr.luma_curve.length,
    );
    if (await pointCount() !== 5) {
      throw new Error(`Expected three editable default points plus two endpoints; received ${await pointCount()} total points.`);
    }

    const box = await curve.boundingBox();
    if (!box) throw new Error("Curve editor was not visible.");
    await page.waitForFunction(
      () => {
        const canvas = document.querySelector("#curve-editor");
        return canvas && canvas.width >= Math.floor(canvas.clientWidth * window.devicePixelRatio);
      },
      null,
      { timeout: 2000 },
    );
    const plot = await geometry(curve);
    const addedPoint = curvePointPosition(plot, 0.375, 0.375);
    await page.mouse.move(box.x + addedPoint.x, box.y + addedPoint.y);
    await page.mouse.down();
    await page.mouse.move(box.x + addedPoint.x + 16, box.y + addedPoint.y - 12, { steps: 3 });
    await page.mouse.up();
    if (await pointCount() !== 6) throw new Error("Pressing the curve line did not add a point.");
    const createdPoint = await page.evaluate(() => {
      const curve = window.HDRFinisherPerformance.authoringState().adjustments.hdr.luma_curve;
      return curve.find(([x]) => x > 0.375 && x < 0.5);
    });
    if (!createdPoint || createdPoint[0] <= 0.375 || createdPoint[1] <= 0.375) {
      throw new Error(`A newly created point did not follow the original drag: ${JSON.stringify(createdPoint)}`);
    }

    const movedPoint = curvePointPosition(plot, createdPoint[0], createdPoint[1]);
    await curve.click({ position: movedPoint });
    if (await pointCount() !== 6) throw new Error("Left-clicking a point should select it without removing it.");

    await curve.click({ position: movedPoint, button: "right" });
    if (await pointCount() !== 5) throw new Error("Right-clicking the new point did not remove it.");

    const middle = curvePointPosition(plot, 0.5, 0.5);
    await page.mouse.move(box.x + middle.x, box.y + middle.y);
    await page.mouse.down();
    await page.mouse.move(box.x + middle.x + 12, box.y + middle.y - 8, { steps: 3 });
    await page.mouse.up();
    if (await pointCount() !== 5) throw new Error("Dragging a point should adjust it without removing it.");

    const dragged = await page.evaluate(() => currentCurveValues()[2]);
    const travelX = (dragged[0] - .5) * (box.width - plot.left - plot.right);
    const travelY = (dragged[1] - .5) * (box.height - plot.top - plot.bottom);
    if (Math.abs(travelX - 3) > .2 || Math.abs(travelY - 2) > .2) {
      throw new Error(`Small drag moved the point by ${travelX}, ${travelY} instead of 3, 2`);
    }
    await curve.focus();
    const beforeCtrlNudge = await page.evaluate(() => {
      const curveValues = window.HDRFinisherPerformance.authoringState().adjustments.hdr.luma_curve;
      return curveValues.reduce((nearest, point) => Math.abs(point[0] - 0.5) < Math.abs(nearest[0] - 0.5) ? point : nearest)[1];
    });
    await page.keyboard.press("Control+ArrowUp");
    const afterCtrlNudge = await page.evaluate(() => {
      const curveValues = window.HDRFinisherPerformance.authoringState().adjustments.hdr.luma_curve;
      return curveValues.reduce((nearest, point) => Math.abs(point[0] - 0.5) < Math.abs(nearest[0] - 0.5) ? point : nearest)[1];
    });
    if (!(afterCtrlNudge > beforeCtrlNudge && afterCtrlNudge - beforeCtrlNudge <= 0.0011)) {
      throw new Error(`Ctrl curve keyboard nudge was not fine: before=${beforeCtrlNudge}, after=${afterCtrlNudge}.`);
    }
    await page.keyboard.press("Shift+ArrowUp");
    const afterShiftNudge = await page.evaluate(() => {
      const curveValues = window.HDRFinisherPerformance.authoringState().adjustments.hdr.luma_curve;
      return curveValues.reduce((nearest, point) => Math.abs(point[0] - 0.5) < Math.abs(nearest[0] - 0.5) ? point : nearest)[1];
    });
    if (!(afterShiftNudge - afterCtrlNudge > 0.009 && afterShiftNudge - afterCtrlNudge < 0.011)) {
      throw new Error(`Shift should retain ordinary curve movement: ctrl=${afterCtrlNudge}, shift=${afterShiftNudge}.`);
    }

    if (gpuAvailable) {
      await page.waitForFunction(() => window.HDRFinisherPerformance.gpuSnapshot().renders.length > 0);
      const gpu = await page.evaluate(async () => {
        await state.gpuPreview.device.queue.onSubmittedWorkDone();
        return window.HDRFinisherPerformance.gpuSnapshot();
      });
      if (!gpu.renders.some((render) => render.lane === "hdr")) {
        throw new Error(`Curve edits did not render through WebGPU: ${JSON.stringify(gpu.renders)}`);
      }
      if (!gpu.stages.some((stage) => stage.stage === "grading")) {
        throw new Error("Curve edits did not submit a GPU grading pass.");
      }
    }

    for (const [lane, channel] of [["hdr", "luma"], ["hdr", "red"], ["sdr", "luma"]]) {
      await page.locator(`#view-${lane}`).click();
      await page.waitForFunction(active => document.body.dataset.activeLane === active, lane);
      const group = page.locator(`[data-lane-panel="${lane}"] [data-group="curves"]`);
      if (!await curve.isVisible()) await group.locator(".group-toggle").click();
      await group.locator(`[data-curve-channel="${channel}"]`).click();
      const guidePositions = await page.evaluate(() => {
        const native = projectReferenceWhiteNits;
        const canvas = els.curveEditor;
        const ctx = canvas.getContext("2d");
        const moveTo = ctx.moveTo;
        ctx.save();
        ctx.strokeStyle = uiToken("--curve-reference-line");
        const color = ctx.strokeStyle;
        ctx.restore();
        const layout = curveEditorLayout();
        const { width } = canvasLogicalSize(canvas);
        const marks = [];
        try {
          ctx.moveTo = function (x, y) {
            if (ctx.strokeStyle === color && y === layout.top) marks.push((x - layout.left) / (width - layout.left - layout.right));
            moveTo.call(ctx, x, y);
          };
          return [100, 203].map(white => {
            marks.length = 0;
            projectReferenceWhiteNits = () => white;
            drawCurveEditor();
            return marks[0];
          });
        } finally {
          ctx.moveTo = moveTo;
          projectReferenceWhiteNits = native;
        }
      });
      const desired = lane === "hdr" ? .563 : .665;
      if (guidePositions.some(x => !Number.isFinite(x) || Math.abs(x - desired) > .002)) {
        throw new Error(`${lane} curve white guide should be at ${desired}: ${guidePositions}`);
      }

      // Point 3 is still untouched, including in the headroom when in SDR.
      const current = await geometry(curve);
      const pt = curvePointPosition(current, .75, .75);
      const x = current.rect.x + pt.x;
      const y = current.rect.y + pt.y;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y - 12, { steps: 3 });
      await page.mouse.up();
      const actual = await page.evaluate(([lane, channel]) =>
        window.HDRFinisherPerformance.authoringState().adjustments[lane][`${channel}_curve`][3][1], [lane, channel]);
      const plotHeight = current.rect.height - current.top - current.bottom;
      if (Math.abs((actual - .75) * plotHeight - 3) > .2) {
        throw new Error(`${lane} ${channel} point did not follow the drag: ${actual}`);
      }
    }

    if (pageErrors.length) throw new Error(`Browser errors: ${pageErrors.join(" | ")}`);
    console.log(`Curve editor interaction browser test passed (WebGPU ${gpuAvailable ? "verified" : "unavailable in headless Chrome"}).`);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
