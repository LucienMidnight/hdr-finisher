const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch();
  const harness = global.HDRFinisherElectronTestHarness;
  try {
    const dir = fs.mkdtempSync(path.join(harness.userDataDirectory, "grade-files-"));
    const photo = path.join(dir, "source.png");
    fs.copyFileSync(path.join(__dirname, "fixtures/library_photo.png"), photo);
    const original = fs.readFileSync(photo);
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(15000);
    await page.goto(process.env.HDR_FINISHER_URL, { waitUntil: "networkidle" });
    await page.evaluate(async ({ dir, photo }) => {
      const prefs = await desktop.getPreferences();
      prefs.folders.presetSave = dir;
      await desktop.setPreferences(prefs);
      if ((await desktop.getPreferences()).folders.presetSave !== dir) throw Error("Preset folder not isolated");
      await openDesktopSelection({ kind: "source", ...await desktop.grantSourcePath(photo) });
    }, { dir, photo });
    await page.waitForFunction(() => state.acceptedPresentation?.exact, null, { timeout: 60000 });

    const modal = page.locator("#group-preset-dialog");
    const search = modal.locator("#group-preset-search");
    const row = name => modal.getByRole("option", { name, exact: true });
    const open = async () => {
      await page.locator('[data-group="hdr-tone"] .group-preset').click();
      await modal.waitFor();
    };
    const save = async name => {
      await modal.locator("#group-preset-name").fill(name);
      await modal.locator("#group-preset-save").click();
      await row(name).waitFor();
    };
    const list = () => page.evaluate(() => desktop.listGradingPresets("hdr-tone"));
    const values = (items, name) => items.find(item => item.name === name).values;
    const exposure = () => page.evaluate(() => state.adjustments.hdr.exposure);
    const start = await exposure();
    await open();
    await save("Test Base");
    await modal.locator("#group-preset-close").click();
    await page.locator("#hdr-exposure").evaluate(control => {
      control.value = "0.5";
      control.dispatchEvent(new Event("input", { bubbles: true }));
      control.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.waitForFunction(() => state.adjustments.hdr.exposure === 0.5 && state.acceptedPresentation?.exact);
    const raised = await exposure();
    assert.ok(raised > start);
    await open();
    await save("Test Light");
    const saved = await list();
    assert.equal(saved.length, 2);
    assert.equal(values(saved, "Test Base")["hdr.exposure"], start);
    assert.equal(values(saved, "Test Light")["hdr.exposure"], raised);

    await search.fill("light");
    assert.equal(await modal.getByRole("option").count(), 1);
    await search.press("Escape");
    await row("Test Base").waitFor();
    assert.equal(await search.inputValue(), "");
    await page.keyboard.press("Escape");
    await modal.waitFor({ state: "hidden" });
    await open();
    await row("Test Light").waitFor();
    await search.fill("test");
    await search.press("ArrowDown");
    const focused = () => page.evaluate(() => document.activeElement.closest('[role="option"]')?.ariaLabel);
    const first = await focused();
    await page.keyboard.press("ArrowDown");
    const second = await focused();
    assert.deepEqual([first, second].sort(), ["Test Base", "Test Light"]);
    await page.keyboard.press("ArrowUp");
    assert.equal(await focused(), first);
    if (first !== "Test Base") await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await modal.waitFor({ state: "hidden" });
    assert.equal(await exposure(), start);
    console.log("PASS keyboard search, both Escapes and applying the selected grade");

    await open();
    const exportSelected = async names => {
      const file = path.join(dir, names.length + ".json");
      await harness.selectExportPath(file);
      await modal.locator("#group-preset-export").click();
      await page.waitForFunction(n => els.groupPresetStatus.textContent.includes("Exported " + n), names.length);
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      assert.equal(data.format, "hdr-finisher-grading-presets");
      assert.deepEqual(data.presets.map(p => p.name).sort(), names);
      for (const preset of data.presets) {
        assert.deepEqual(preset.values, values(saved, preset.name));
        assert.equal(preset.groupId, "hdr-tone");
        assert.equal(preset.id, undefined);
      }
      return file;
    };
    await row("Test Base").locator("strong").click();
    const single = await exportSelected(["Test Base"]);
    await row("Test Light").locator("strong").click({ modifiers: ["Shift"] });
    const pair = await exportSelected(["Test Base", "Test Light"]);
    const importFile = async (file, expected) => {
      await harness.selectGradingPresetFile(file);
      await modal.locator("#group-preset-import").click();
      await row(expected).waitFor();
    };
    await importFile(pair, "Test Light (imported)");
    await importFile(single, "Test Base (imported 2)");
    const imported = await list();
    assert.equal(imported.length, 5);
    for (const preset of imported) {
      assert.deepEqual(preset.values, values(saved, preset.name.replace(/ \(imported.*$/, "")));
    }
    console.log("PASS single and pair file round trips with repeated name collisions");

    await row("Test Light (imported)").getByText("Rename").click();
    await page.locator("#app-dialog-input").fill("Renamed");
    await page.locator("#app-dialog-actions").getByText("Rename").click();
    await row("Renamed").waitFor();
    const renamed = await list();
    assert.equal(renamed.length, 5);
    assert.deepEqual(values(renamed, "Renamed"), values(saved, "Test Light"));
    const update = async action => {
      await row("Renamed").getByText("Update").click();
      await page.locator("#app-dialog-actions").getByText(action).click();
    };
    await update("Cancel");
    assert.deepEqual(await list(), renamed);
    await update("Update");
    await page.waitForFunction(() => els.groupPresetStatus.textContent.includes("Updated"));
    await modal.locator("#group-preset-close").click();
    await open();
    await row("Renamed").waitFor();
    const reopened = await list();
    assert.equal(reopened.length, 5);
    for (const preset of reopened) {
      assert.deepEqual(preset.values, preset.name === "Renamed" ? values(saved, "Test Base") : values(renamed, preset.name));
    }
    await modal.locator("#group-preset-close").click();
    await page.evaluate(() => openGroupPresetDialog(document.querySelector('[data-group="denoise"]')));
    assert.deepEqual(await row("Default").getByRole("button").allTextContents(), ["Apply"]);
    await modal.locator("#group-preset-name").fill("Default");
    await modal.locator("#group-preset-save").click();
    assert.deepEqual(await page.evaluate(() => desktop.listGradingPresets("denoise")), []);
    assert.deepEqual(fs.readFileSync(photo), original);
    assert.deepEqual(errors, []);
    console.log("PASS rename, cancelled and confirmed Update, built-in protection and original photo");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
