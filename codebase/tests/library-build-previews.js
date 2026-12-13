/* Exercise protected screen previews in a fresh Library, including interrupted builds. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch();
  try {
    // Library indexes canonical paths. On macOS the profile can be under the /var alias.
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(global.HDRFinisherElectronTestHarness.userDataDirectory, "previews-")));
    const original = fs.readFileSync(path.join(__dirname, "fixtures/library_photo.png"));
    const paths = ["first.png", "second.png"].map(name => path.join(dir, name));
    for (const photo of paths) fs.writeFileSync(photo, original);
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(30000);
    await page.addInitScript(() => localStorage.setItem("hdr-finisher:library-show-all-files", "true"));
    await page.goto(process.env.HDR_FINISHER_URL, { waitUntil: "networkidle" });
    await page.evaluate(() => activateWorkflowTab("import"));
    const host = page.locator("#library-frame");
    const frame = page.frameLocator("#library-frame");
    await host.evaluate((el, dir) => el.contentWindow.HDRLibrary.browse(dir), dir);
    await frame.locator("#library-grid .library-cell[data-path]").nth(1).waitFor();
    const usage = () => host.evaluate(el => el.contentWindow.HDRLibraryBuildPreviews.refresh());
    assert.equal((await usage()).protected_previews, 0);
    const cpu = [];
    page.on("request", request => {
      if (request.url().includes("/built-previews/cpu")) cpu.push(request.url());
    });
    // Cancel between photos, after the first two renditions have reached disk.
    const interrupted = await host.evaluate(async (el, paths) => {
      const w = el.contentWindow;
      const builds = w.HDRLibraryBuildPreviews;
      const stop = () => {
        if (builds.snapshot().job?.done === 1) {
          w.removeEventListener("library-work-changed", stop);
          builds.cancel();
        }
      };
      w.addEventListener("library-work-changed", stop);
      try { return await builds.run(paths); }
      finally { w.removeEventListener("library-work-changed", stop); }
    }, paths);
    assert.equal(interrupted.job.state, "cancelled", JSON.stringify(interrupted.job));
    assert.equal(interrupted.job.done, 1);
    assert.equal(interrupted.usage.protected_previews, 2);
    console.log("PASS cancelled after one photo, exactly two protected renditions");

    const build = host.evaluate((el, paths) => el.contentWindow.HDRLibraryBuildPreviews.start({ paths }), paths);
    await frame.getByRole("button", { name: "Build previews", exact: true }).click();
    await build;
    await page.waitForFunction(() => ["finished", "failed"].includes(
      document.getElementById("library-frame").contentWindow.HDRLibraryBuildPreviews.snapshot().job?.state));
    const result = await host.evaluate(el => el.contentWindow.HDRLibraryBuildPreviews.snapshot().job);
    assert.equal(result.state, "finished", JSON.stringify(result));
    assert.equal(result.done, paths.length);
    assert.equal(result.skipped, 0);
    assert.equal((await usage()).protected_previews, 4);
    assert.deepEqual(cpu, []);

    await page.reload({ waitUntil: "networkidle" });
    await page.evaluate(() => activateWorkflowTab("import"));
    assert.equal((await usage()).protected_previews, 4);
    const read = photo => host.evaluate(async (el, path) => {
      const w = el.contentWindow;
      const canvas = w.document.createElement("canvas");
      const found = [];
      for (const hdr of [false, true]) {
        const picture = await w.HDRLibraryScreenPreviews.load({ path }, canvas, new w.AbortController().signal, () => true, hdr);
        if (picture) found.push([canvas.dataset.picturePath, canvas.dataset.rendition, picture.route]);
      }
      return found;
    }, photo);
    const expected = path => ["sdr", "hdr"].map(lane => [path, lane, "stored-screen-preview"]);
    for (const photo of paths) assert.deepEqual(await read(photo), expected(photo));
    const discard = host.evaluate((el, paths) => el.contentWindow.HDRLibraryBuildPreviews.discard({ paths }), paths.slice(0, 1));
    await frame.getByRole("button", { name: "Discard previews", exact: true }).click();
    await discard;
    assert.equal((await usage()).protected_previews, 2);
    assert.deepEqual(await read(paths[0]), []);
    assert.deepEqual(await read(paths[1]), expected(paths[1]));
    for (const photo of paths) assert.deepEqual(fs.readFileSync(photo), original);
    assert.deepEqual(errors, []);
    console.log("PASS rebuilt, reopened HDR and SDR, discarded only the selected pair and preserved originals");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
