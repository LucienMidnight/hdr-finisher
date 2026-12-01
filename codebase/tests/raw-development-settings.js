// Run through tests/run-in-electron.js under the shared GPU lock.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
const reusePhoto = require("./helpers/reuse-test-photo.cjs");

async function openPhoto(page, file) {
  await page.evaluate(async file => {
    const selection = await desktop.grantSourcePath(file);
    await openStagedDesktopSource(selection);
  }, file);
  await page.waitForFunction(() => viewerState().status === "ready", null, { timeout: 60000 });
}

async function main() {
  const raw = reusePhoto("IMG_7723.CR3", path.join(__dirname, "../output/raw-development-settings/IMG_7723.CR3"));
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "hdr-finisher-raw-development-test-"));
  const png = path.join(scratch, "finished.png");
  fs.copyFileSync(path.join(__dirname, "fixtures/library_photo.png"), png);
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(process.env.HDR_FINISHER_URL);
    await page.waitForFunction(() => state.gpuPreview?.available, null, { timeout: 60000 });
    await openPhoto(page, raw);
    assert.equal(await page.locator("#denoise-amount-value").textContent(), "60%");
    assert.equal(await page.locator('[data-value-path="current.detail.clarity_radius_percent"]').textContent(), "1.20%");
    await page.locator("#raw-settings-toggle").click();
    const group = page.getByRole("group", { name: "Source re-development" });
    const develop = group.getByRole("button", { name: "Re-develop source" });
    const hot = group.getByLabel("Remove hot pixels");
    const specks = group.getByLabel("Even out harsh specks");
    const threshold = group.getByRole("slider", { name: "Speck threshold" });
    const lens = group.locator("#lens-mode");
    const pressed = () => develop.getAttribute("aria-pressed");
    const recipe = () => page.evaluate(() => state.editDocument.source.raw_import_settings);
    const revision = () => page.evaluate(() => state.editRevision);
    const buttonFace = () => develop.evaluate(el => getComputedStyle(el).background);
    assert.ok(await group.isVisible());
    assert.ok(await group.evaluate(el => Number.parseFloat(getComputedStyle(el).borderTopWidth) > 0));
    assert.equal(await pressed(), "true");
    const appliedFace = await buttonFace();
    const start = await recipe();
    const initialRevision = await revision();
    let jobs = 0;
    page.on("request", request => {
      if (request.method() === "POST" && new URL(request.url()).pathname === "/api/import-jobs") jobs++;
    });
    await develop.press("Enter");
    assert.equal(await revision(), initialRevision);
    assert.equal(jobs, 0);
    await hot.uncheck();
    assert.equal(await pressed(), "false");
    assert.notEqual(await buttonFace(), appliedFace);
    await hot.check();
    assert.equal(await pressed(), "true");
    await hot.uncheck();
    await threshold.focus();
    await threshold.press("ArrowRight");
    const draftThreshold = Number(await threshold.inputValue());
    assert.notEqual(draftThreshold, start.pixel_cleanup.speck_threshold);
    await specks.uncheck();
    assert.equal(await threshold.isVisible(), false);
    const lensMode = start.lens.mode === "off" ? "auto" : "off";
    await lens.selectOption(lensMode);
    assert.equal(await pressed(), "false");
    assert.deepEqual(await recipe(), start);
    assert.equal(await revision(), initialRevision);
    assert.equal(jobs, 0);
    await develop.click();
    await page.waitForFunction(() => els.applyRawSettings.getAttribute("aria-pressed") === "true"
      && !els.applyRawSettings.disabled, null, { timeout: 60000 });
    assert.equal(jobs, 1);
    assert.equal(await revision(), initialRevision + 1);
    const applied = await recipe();
    assert.equal(applied.lens.mode, lensMode);
    assert.deepEqual(applied.pixel_cleanup, {
      remove_hot_pixels: false, even_out_specks: false, speck_threshold: draftThreshold,
    });
    for (const [command, expected] of [["undo", start], ["redo", applied]]) {
      const result = await page.evaluate(async command => ({
        ok: await queueEditCommand(command), status: status.get("edit")?.message,
      }), command);
      assert.ok(result.ok, `${command}: ${result.status || "edit not accepted"}`);
      assert.deepEqual(await recipe(), expected);
      assert.equal(await pressed(), "true");
    }
    await openPhoto(page, png);
    assert.equal(await page.locator("#apply-raw-settings").isDisabled(), true);
    console.log("Fresh defaults, grouped RAW draft, one development, undo/redo and non-RAW availability passed.");
  } finally {
    await browser?.close();
    reusePhoto.cleanup();
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
