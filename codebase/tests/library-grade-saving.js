/* Slice 3 Stage A: one real window, disposable originals and app profile. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");
const { pythonExecutable } = require("../tools/lib/platform.cjs");
const root = path.resolve(__dirname, ".."), output = path.join(root, "output", "library-grade-saving");
fs.mkdirSync(output, { recursive: true });
const folder = fs.mkdtempSync(path.join(output, "photos-"));
const photos = ["first.png", "next.png"].map(name => path.join(folder, name));
for (const photo of photos) fs.copyFileSync(path.join(root, "tests", "fixtures", "library_photo.png"), photo);
const original = fs.readFileSync(photos[0]);
const read = photo => JSON.parse(fs.readFileSync(photo + ".hdrf", "utf8"));
const readBytes = () => fs.readFileSync(photos[0] + ".hdrf");
const exposure = grade => grade.global_adjustments.hdr.exposure;
(async () => {
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  try {
    const page = await browser.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(30000); await page.addInitScript(() => localStorage.setItem("hdr-finisher:library-show-all-files", "true"));
    await page.goto(process.env.HDR_FINISHER_URL, { waitUntil: "networkidle" });
    const open = photo => page.evaluate(async photo => {
      await openDesktopSelection({ kind: "source", ...await desktop.grantSourcePath(photo) });
    }, photo);
    const edit = exposure => page.evaluate(async exposure => {
      const adjustments = structuredClone(state.adjustments);
      adjustments.hdr.exposure = exposure;
      adjustments.sdr.exposure = -.25;
      adjustments.shared.geometry.crop = { x: .1, y: .1, width: .8, height: .8 };
      await queueEditCommand("set_global_adjustments", { adjustments });
    }, exposure);
    const answer = text => page.locator("#app-dialog[open] button").filter({ hasText: text }).click();
    const autosave = page.locator(".top-actions #grade-autosave");
    const metadata = page.locator("#source-rail-expand");
    const revealMetadata = async () => {
      if (await metadata.getAttribute("aria-expanded") === "false") await metadata.click();
    };
    const conflict = async () => {
      await page.locator("#app-dialog[open]").waitFor();
      assert.equal(await page.locator("#app-dialog-title").textContent(), "Grade changed elsewhere");
    };
    const stageConflict = async (mine, theirs, { python = false } = {}) => {
      await edit(mine);
      const sidecar = photos[0] + ".hdrf";
      if (python) {
        execFileSync(pythonExecutable(), ["-c", [
          "import json, pathlib, sys",
          "path = pathlib.Path(sys.argv[1])",
          "doc = json.loads(path.read_text(encoding='utf-8'))",
          "hdr = doc['grade']['global_adjustments']['hdr']",
          "hdr.update(exposure=float(sys.argv[2]), contrast=0.0)",
          "path.write_text(json.dumps(doc), encoding='utf-8')",
        ].join("\n"), sidecar, String(theirs)]);
        assert.match(readBytes().toString(), /"contrast": 0\.0/);
      } else {
        const outside = read(photos[0]);
        outside.grade.global_adjustments.hdr.exposure = theirs;
        fs.writeFileSync(sidecar, JSON.stringify(outside));
      }
      const bytes = readBytes();
      await conflict();
      assert.deepEqual(readBytes(), bytes, "Checking a conflict cannot overwrite the competing writer");
      await answer("Cancel");
      await page.waitForFunction(() => !document.getElementById("app-dialog").open && HDRGradeSaving.conflict());
      return bytes;
    };
    const closeWith = async (choice, bytes) => {
      await page.evaluate(() => desktop.performWindowAction("close"));
      await conflict();
      assert.deepEqual(readBytes(), bytes, "Close cannot overwrite the competing writer before a choice");
      await Promise.all([page.waitForEvent("close"), answer(choice)]);
      assert.ok(page.isClosed(), "Resolving the conflict closes the window on the first request");
    };
    const checkMineOnDisk = async (mine, theirs) => {
      const end = Date.now() + 10000;
      let disk = read(photos[0]);
      while (exposure(disk.grade) !== mine && Date.now() < end) {
        await delay(100);
        disk = read(photos[0]);
      }
      assert.equal(exposure(disk.grade), mine, "The chosen grade must reach the settings file");
      assert.equal(exposure(disk.grade_history.previous_grade), theirs, "The competing grade is kept as the previous grade");
    };
    assert.ok(await autosave.isVisible(), "Mockup autosave button stays in the desktop header before a photo is opened");
    assert.equal(await autosave.textContent(), "Autosave on");
    await open(photos[0]);
    await page.waitForFunction(() => window.HDRGradeSaving.active() && state.acceptedPresentation?.exact, null, { timeout: 60000 });
    await page.waitForTimeout(1200);
    assert.equal(fs.existsSync(photos[0] + ".hdrf"), false, "Looking writes no settings");
    await autosave.click();
    assert.equal(await autosave.getAttribute("aria-pressed"), "false");
    assert.equal(await autosave.textContent(), "Autosave off");
    await edit(.75);
    await page.waitForTimeout(1300);
    assert.equal(fs.existsSync(photos[0] + ".hdrf"), false, "Autosave off writes no settings");
    assert.equal(await page.locator("#grade-save-state").textContent(), "Unsaved changes");
    assert.ok(await page.locator("#grade-unsaved-dot").isVisible());
    await page.evaluate(() => activateWorkflowTab("import"));
    assert.ok(await autosave.isVisible(), "Autosave stays reachable while browsing the Library");
    assert.equal(await page.locator("#app-dialog[open]").count(), 0, "Browsing never asks");
    await page.evaluate(() => activateWorkflowTab("grade"));
    await revealMetadata();
    await page.locator("#grade-save-now").click();
    await page.waitForFunction(() => document.getElementById("grade-save-state").textContent === "No unsaved changes");
    const saved = read(photos[0]).grade;
    assert.equal(saved.global_adjustments.hdr.exposure, .75);
    await open(photos[1]);
    await open(photos[0]);
    assert.equal(await page.evaluate(() => state.adjustments.hdr.exposure), .75);
    assert.deepEqual(await page.evaluate(() => state.editDocument), { ...saved, saved_at: null });
    console.log("PASS: sidecar save and reopen, both grades and crop, autosave off, save state, and browsing.");

    if (process.argv.includes("--close-mine")) {
      const bytes = await stageConflict(2, 3, { python: true });
      await Promise.all([global.HDRFinisherElectronTestHarness.quit(), (async () => {
        await conflict();
        assert.deepEqual(readBytes(), bytes, "Quit leaves the file untouched until the user chooses");
        await answer("Keep my grade");
      })()]);
      assert.ok(page.isClosed(), "Keep my grade completes the first Quit request");
      await checkMineOnDisk(2, 3);
      assert.match(readBytes().toString(), /"contrast": 0\.0/);
      assert.deepEqual(fs.readFileSync(photos[0]), original);
      assert.deepEqual(errors, []);
      console.log("PASS: Quit with Keep my grade exits and saves both the chosen grade and the Python-written previous grade.");
      return;
    }

    await edit(1);
    await revealMetadata();
    const transition = open(photos[1]);
    await page.locator("#app-dialog[open]").waitFor();
    assert.equal(await page.locator("#app-dialog-title").textContent(), "Unsaved changes");
    assert.equal(await page.locator("#app-dialog-message").textContent(), "Save changes to first.png before opening next.png?");
    assert.equal(await metadata.getAttribute("aria-expanded"), "true", "Metadata is open behind the prompt");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.getElementById("app-dialog").open, null, {timeout:10000})
      .catch(() => {throw Error("Escape did not close the unsaved-changes dialog while Metadata was open");});
    await transition;
    assert.equal(await metadata.getAttribute("aria-expanded"), "true", "Escape only closes the dialog");
    assert.equal(await page.evaluate(() => state.session.source.filename), "first.png");
    await open(photos[0]); // Same photo does not ask.
    assert.equal(await page.locator("#app-dialog[open]").count(), 0);
    await autosave.click();
    assert.equal(await autosave.getAttribute("aria-pressed"), "true");
    await page.waitForFunction(() => document.getElementById("grade-save-state").textContent === "All changes saved");
    assert.equal(read(photos[0]).grade.global_adjustments.hdr.exposure, 1);
    console.log("PASS: exact prompt, Escape cancels without closing Metadata, same-photo opening, and turning autosave on saves at once.");

    await autosave.click();
    await edit(1.5);
    let outside = read(photos[0]);
    outside.marks.rating = 5; outside.albums = ["External"]; outside.future = "keep";
    fs.writeFileSync(photos[0] + ".hdrf", JSON.stringify(outside));
    await page.waitForTimeout(1100);
    assert.equal(await page.locator("#app-dialog[open]").count(), 0, "Outside marks are not grade conflicts");
    await revealMetadata();
    await page.locator("#grade-save-now").click();
    await page.waitForFunction(() => document.getElementById("grade-save-state").textContent === "No unsaved changes");
    assert.equal(read(photos[0]).marks.rating, 5); assert.equal(read(photos[0]).future, "keep");

    await edit(2);
    outside = read(photos[0]); outside.grade.global_adjustments.hdr.exposure = 3;
    fs.writeFileSync(photos[0] + ".hdrf", JSON.stringify(outside));
    await page.locator("#app-dialog[open]").waitFor();
    assert.equal(await page.locator("#app-dialog-title").textContent(), "Grade changed elsewhere");
    await answer("Cancel");
    await page.waitForFunction(() => document.getElementById("grade-save-state").textContent === "Saving paused — grade changed elsewhere");
    const blocked = open(photos[1]);
    await page.locator("#app-dialog[open]").waitFor();
    assert.equal(await page.locator("#app-dialog-title").textContent(), "Grade changed elsewhere");
    await answer("Cancel"); await blocked;
    assert.equal(await page.evaluate(() => state.adjustments.hdr.exposure), 2);
    assert.equal(await autosave.getAttribute("aria-pressed"), "false");
    const externalBytes = fs.readFileSync(photos[0] + ".hdrf");
    await page.evaluate(() => desktop.performWindowAction("close"));
    await page.locator("#app-dialog[open]").waitFor();
    assert.equal(await page.locator("#app-dialog-title").textContent(), "Grade changed elsewhere");
    const conflictDialog = page.locator("#app-dialog[open]");
    assert.equal(await conflictDialog.getByRole("button", { name: "Save", exact: true }).count(), 0);
    await conflictDialog.getByRole("button", { name: "Use the file's grade", exact: true }).waitFor();
    await conflictDialog.getByRole("button", { name: "Keep my grade", exact: true }).waitFor();
    await answer("Cancel");
    await page.waitForFunction(() => !document.getElementById("app-dialog").open);
    assert.deepEqual(await page.evaluate(() => ({
      photo: state.session.source.filename, exposure: state.adjustments.hdr.exposure,
      dirty: state.documentDirty, conflict: window.HDRGradeSaving.conflict(),
    })), { photo: "first.png", exposure: 2, dirty: true, conflict: true });
    assert.deepEqual(fs.readFileSync(photos[0] + ".hdrf"), externalBytes, "Close then Cancel leaves the other writer's file untouched");
    // These later pointer clicks can dismiss the compact rail. Open it to reach Resolve.
    await revealMetadata();
    await page.locator("#grade-resolve-conflict").click();
    await page.locator("#app-dialog[open]").waitFor(); await answer("Keep my grade");
    await page.waitForFunction(() => document.getElementById("grade-save-state").textContent === "No unsaved changes");
    assert.equal(read(photos[0]).grade.global_adjustments.hdr.exposure, 2);
    outside = read(photos[0]); outside.grade.global_adjustments.hdr.exposure = 4;
    fs.writeFileSync(photos[0] + ".hdrf", JSON.stringify(outside));
    await page.waitForFunction(() => state.adjustments.hdr.exposure === 4, null, { timeout: 60000 });
    assert.equal(await page.locator("#app-dialog[open]").count(), 0, "A clean external grade is picked up without a question");
    await edit(5);
    await page.reload({ waitUntil: "networkidle" });
    await page.locator("#app-dialog[open]").waitFor();
    assert.equal(await page.locator("#app-dialog-title").textContent(), "Recover unsaved work");
    await answer("Open photo");
    await page.locator("#app-dialog[open] button").filter({ hasText: "Restore unsaved work" }).waitFor();
    await answer("Restore unsaved work");
    await page.waitForFunction(() => state.adjustments.hdr.exposure === 5 && state.documentDirty);
    assert.equal(read(photos[0]).grade.global_adjustments.hdr.exposure, 4, "Recovery is offered; it never silently replaces the saved grade");
    assert.equal(await autosave.getAttribute("aria-pressed"), "false", "Autosave option survives restart");
    assert.deepEqual(fs.readFileSync(photos[0]), original);
    await page.screenshot({ path: path.join(output, "stage-a.png") });
    assert.deepEqual(errors, []);
    console.log("PASS: marks preserve grades; conflict Cancel pauses and repeats on leaving and closing; resolution, clean external reload, offered recovery, originals untouched.");

    for (const [choice, mine, theirs] of [["Use the file's grade", .5, 1.25], ["Keep my grade", -.5, -1.25]]) {
      const bytes = await stageConflict(mine, theirs);
      const switchPhoto = open(photos[1]);
      await conflict();
      assert.deepEqual(readBytes(), bytes, "Opening another photo cannot overwrite the competing writer before a choice");
      await answer(choice);
      await switchPhoto;
      assert.equal(await page.evaluate(() => state.session.source.filename), "next.png", "Resolving the conflict switches photos on the first request");
      if (choice === "Keep my grade") await checkMineOnDisk(mine, theirs);
      else assert.deepEqual(readBytes(), bytes, "Using the file's grade leaves the competing writer's file byte-for-byte intact");
      await open(photos[0]);
      assert.equal(await page.evaluate(() => state.adjustments.hdr.exposure), choice === "Keep my grade" ? mine : theirs);
    }
    const bytes = await stageConflict(.25, -.25);
    await closeWith("Use the file's grade", bytes);
    assert.deepEqual(readBytes(), bytes, "Close with the file's grade never rewrites the competing writer's file");
    assert.deepEqual(fs.readFileSync(photos[0]), original);
    assert.deepEqual(errors, []);
    console.log("PASS: Both conflict choices switch photos and leave the chosen grade on disk. Close with the file's grade closes the window without rewriting the file.");
  } finally {
    try { await browser.close(); } finally { fs.rmSync(folder,{recursive:true,force:true}); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
