"use strict";

// One optional Grade capture, for native calibration and the missing ISO 100
// control. Reuse the Phase 0 reader and screenshot functions with isolated
// output. No changes to the app, Phase 0 source, or captures.
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const codebase = path.resolve(__dirname, "../../codebase");
const driver = path.join(codebase, "tests/high-iso-fringe-review.js");
const output = path.join(codebase, "output/review/clean-grain-upgrade/phase1/control");
const baseline = path.join(codebase, "output/review/clean-grain-upgrade/baseline/captures.json");
const registered = JSON.parse(fs.readFileSync(baseline))
  .filter(row => row.variant === "current" && row.id !== "fit");
const original = fs.readFileSync(driver, "utf8");
const end = original.lastIndexOf("\nmain().catch");
if (end < 0) throw Error("Phase 0 driver entry point moved");
const phase0 = new Module(driver, module);
phase0.filename = driver;
phase0.paths = Module._nodeModulePaths(path.dirname(driver));
phase0._compile(original.slice(0, end).replace(
  "../output/review/high-iso-denoise/step35b/grade", JSON.stringify(output).slice(1, -1)).replace("#zoom-overview {", "#zoom-overview,#navigation-thumb {") + `
module.exports = { openBaselinePhoto, baselineScreenshot, ready, frame, expectedClean, chromium };
`, driver);

async function main() {
  const { openBaselinePhoto, baselineScreenshot, ready, frame, expectedClean, chromium } = phase0.exports;
  const wanted = process.argv.slice(2);
  const controlName = "DSC04375.ARW";
  fs.mkdirSync(output, {recursive: true});
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(process.env.HDR_FINISHER_URL);
    await page.waitForFunction(() => state.gpuPreview?.available);
    for (const name of wanted) {
      console.log("Opening", name);
      await openBaselinePhoto(page, name);
      const control = ["iso100", "ISO 100 fine texture and colour", 100, .52, .48];
      const origin = registered.find(row => row.name === name);
      if (!origin && name !== controlName) throw Error(`No Phase 0 crop for ${name}`);
      await page.evaluate(async () => {
        setZoomMode("fit");
        if (state.denoise.enabled) await setDenoiseEnabled(false);
      });
      await ready(page, {zoom: "fit"});
      const crop = name === controlName ? control : null;
      if (crop) {
        await frame(page, [crop[0], ...crop.slice(2)], true);
        await ready(page, {zoom: crop[2]});
      }
      const controlRows = [];
      const takeControl = async variant => {
        if (name !== controlName) return;
        // Redirect only this capture, without writing into the baseline.
        const row = await baselineScreenshot(page, name, crop, variant);
        controlRows.push(row);
      };
      await takeControl("off");
      await page.evaluate(() => setDenoiseEnabled(true));
      await ready(page, {zoom: crop?.[2] || "fit", ...expectedClean(false)});
      const calibration = await page.evaluate(() => {
        const {model, grain} = state.gpuPreview.denoiseSourceSelector.cache;
        return { model, fit: grain.fit, nativeEdge: grain.nativeEdge,
          dynamicRangeHigh: matchMedia("(dynamic-range: high)").matches };
      });
      if (!calibration.fit || !calibration.dynamicRangeHigh) throw Error(`Unexpected Grade calibration for ${name}`);
      await takeControl("current");
      fs.writeFileSync(path.join(output, `${name}.json`), JSON.stringify({ calibration, controlRows }, null, 2) + "\n");
      console.log(name, JSON.stringify(calibration));
    }
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => global.HDRFinisherElectronTestHarness?.close());
