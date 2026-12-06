/* Real Library review from folder checks, using only disposable photos and grades. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const { chromium } = require("playwright");
const output = path.join(__dirname, "../output/manage-grades-review");
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "hdr-manage-grades-")));
const folder = path.join(scratch, "Manage Grades review");
fs.mkdirSync(folder);
fs.mkdirSync(output, { recursive: true });
const fixture = path.join(__dirname, "fixtures/library_photo.png");
const names = ["01 local.png", "02 imported.png", "03 newer imported.png", "04 newer local.png",
  "05 both.png", "06 unknown.png", "07 unchanged.png"];
const seed = path.join(scratch, "seed.png");
const photos = names.map(name => path.join(folder, name));
for (const photo of [seed, ...photos]) fs.copyFileSync(fixture, photo);
const sidecar = photo => photo + ".hdrf";
const read = photo => JSON.parse(fs.readFileSync(sidecar(photo), "utf8"));
const write = (photo, document) => {
  const pending = sidecar(photo) + ".new";
  fs.writeFileSync(pending, JSON.stringify(document));
  fs.renameSync(pending, sidecar(photo));
};
const exposure = grade => grade.global_adjustments.hdr.exposure;
async function waitUntil(check, message) {
  const deadline = Date.now() + 30000;
  do {
    if (await check()) return;
    await delay(100);
  } while (Date.now() < deadline);
  assert.fail(message);
}

(async () => {
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  try {
    const page = await browser.newPage(), errors = [];
    page.setDefaultTimeout(30000);
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem("hdr-finisher:library-show-all-files", "true");
      localStorage.setItem("hdr-finisher:application-preferences:v1", JSON.stringify({theme: "modern-dark"}));
    });
    await page.goto(process.env.HDR_FINISHER_URL, { waitUntil: "networkidle" });
    await page.evaluate(async photo => openDesktopSelection({kind:"source", ...await desktop.grantSourcePath(photo)}), seed);
    await page.waitForFunction(() => HDRGradeSaving.ready());
    const startingGrade = await page.evaluate(() => structuredClone(state.editDocument));
    startingGrade.saved_at = "2026-12-02T00:00:00Z";
    startingGrade.global_adjustments.hdr.exposure = .25;
    for (const photo of photos) write(photo, {
      format:"HDR Finisher Photo", schema_version:1, photo_id:randomUUID(), marks:{}, albums:[], grade:startingGrade,
    });
    await page.evaluate(() => activateWorkflowTab("import"));
    const host = page.locator("#library-frame"), frame = page.frameLocator("#library-frame");
    await host.evaluate((element, folder) => element.contentWindow.HDRLibrary.browse(folder), folder);
    const library = page.frame({url: /\/library(?:\?|$)/});
    const post = (route, body) => library.evaluate(async ({route, body}) => {
      const response = await fetch(route, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)});
      if (!response.ok) throw Error(await response.text());
      return response.json();
    }, {route, body});
    const cell = index => frame.locator('#library-grid .library-cell[data-path]').filter({
      has: frame.locator(".name").filter({hasText: new RegExp(`^${names[index].replace(".", "[.]")}$`)}),
    });
    const badge = index => cell(index).locator(".library-import-badge");
    await cell(photos.length - 1).waitFor();
    // Visible names arrive before the first folder check has read every grade.
    await waitUntil(async () => {
      const {photos: indexed} = await post("/api/library/settings-status", {paths:photos});
      return indexed.length === photos.length && indexed.every(photo => photo.edited);
    }, "First folder check did not index all starting grades");
    for (let i = 0; i < photos.length; i++) {
      await cell(i).locator("[data-picture-key]:visible").first().waitFor({timeout:90000});
    }
    await cell(0).click({button:"right"});
    const manage = frame.getByRole("menuitem", {name:/^Manage Grades/});
    assert.ok(await manage.isDisabled());
    await cell(0).press("Escape");
    const unchanged = fs.readFileSync(sidecar(photos[6]));
    const imports = photos.slice(0, 6).map((photo, i) => {
      const document = read(photo);
      document.grade.global_adjustments.hdr.exposure = 1 + i;
      document.grade.saved_at = i === 5 ? null : i === 3 ? "2026-12-01T00:00:00Z" : "2026-12-04T00:00:00Z";
      write(photo, document);
      return read(photo).grade;
    });
    await frame.locator("#more-button").click();
    await frame.locator("#check-photos").click();
    for (let i = 0; i < 6; i++) await badge(i).waitFor();
    assert.equal(await badge(6).count(), 0);
    assert.equal(await library.locator("html").getAttribute("data-theme"), "modern-dark");
    await page.screenshot({path:path.join(output, "grid-badge.png")});

    const dialog = frame.getByRole("dialog", {name:"Manage Grades"});
    const checkCounts = async (waiting, skipped) => {
      await dialog.waitFor();
      const counts = dialog.locator(".library-manage-counts [data-count]");
      assert.deepEqual(await counts.evaluateAll(items => items.map(item => Number(item.dataset.count))), [waiting, skipped]);
      assert.ok(await dialog.getByRole("checkbox").isChecked());
    };
    await frame.locator("#library-grid").press("ControlOrMeta+a");
    await cell(0).click({button:"right"});
    assert.ok(await manage.isEnabled());
    await manage.click();
    await checkCounts(6, 1);
    await dialog.locator("summary").click();
    await dialog.locator("tbody tr").first().waitFor();
    assert.equal(await dialog.locator("tbody tr").count(), 6);
    await page.screenshot({path:path.join(output, "mixed-selection.png")});
    await dialog.getByRole("button", {name:"Cancel", exact:true}).click();
    assert.deepEqual(photos.slice(0, 6).map(photo => read(photo).grade), imports);

    const submit = async (choice, done) => {
      await dialog.locator(`input[value="${choice}"]`).check();
      await dialog.locator('button[type="submit"]').click();
      await dialog.waitFor({state:"hidden"});
      await waitUntil(() => library.evaluate(async done => {
        const status = await (await fetch("/api/library/settings-status")).json();
        return !status.manage_grades.waiting && status.manage_grades.done === done && !status.manage_grades.skipped;
      }, done), "Manage Grades did not finish the expected batch");
    };
    await badge(0).click();
    await checkCounts(1, 0);
    await submit("mine", 1);
    await badge(0).waitFor({state:"hidden"});
    assert.deepEqual(read(photos[0]).grade, startingGrade);
    assert.deepEqual(read(photos[0]).grade_history.previous_grade, imports[0]);

    await cell(1).click();
    await frame.locator("#single-view").click();
    await frame.locator("#single-caption .library-import-badge").click();
    await checkCounts(1, 0);
    await submit("file", 1);
    await frame.locator("#single-caption .library-import-badge").waitFor({state:"hidden"});
    assert.deepEqual(read(photos[1]).grade, imports[1]);
    await frame.locator("#grid-view").click();

    await cell(2).click();
    await cell(4).click({modifiers:["Shift"]});
    await cell(5).click({modifiers:["ControlOrMeta"]});
    // Exclude Keep Both's fixture, while leaving the undated grade selected.
    await cell(4).click({modifiers:["ControlOrMeta"]});
    await cell(2).click({button:"right"});
    await manage.click();
    await checkCounts(3, 0);
    await submit("newer", 2);
    await badge(2).waitFor({state:"hidden"});
    await badge(3).waitFor({state:"hidden"});
    assert.deepEqual(read(photos[2]).grade, imports[2]);
    assert.deepEqual(read(photos[3]).grade, startingGrade);
    assert.ok(await badge(5).isVisible());
    assert.deepEqual(read(photos[5]).grade, imports[5]);

    await badge(4).click();
    await submit("both", 1);
    await badge(4).waitFor({state:"hidden"});
    const both = read(photos[4]);
    assert.equal(exposure(both.grade), .25);
    assert.deepEqual(both.virtual_copies.map(copy => copy.grade), [imports[4]]);
    assert.deepEqual(fs.readFileSync(sidecar(photos[6])), unchanged);

    const autosave = page.locator("#grade-autosave");
    if (await autosave.getAttribute("aria-pressed") === "true") await autosave.click();
    assert.equal(await autosave.getAttribute("aria-pressed"), "false");
    const key = photos[4] + "|copy|" + both.virtual_copies[0].photo_id;
    const copyCell = frame.locator("#library-grid .library-cell").filter({
      has: frame.locator(".name").filter({ hasText: /05 both[.]png.*Copy 1/ }),
    });
    const openCopy = async () => {
      await copyCell.dblclick();
      await page.waitForFunction(key => HDRGradeSaving.ready() && HDRGradeSaving.item() === key, key);
    };
    const editCopy = exposure => page.evaluate(async exposure => {
      const adjustments = structuredClone(state.adjustments);
      adjustments.hdr.exposure = exposure;
      if (!await queueEditCommand("set_global_adjustments", { adjustments })) throw Error("Copy edit failed");
    }, exposure);
    await openCopy();
    // Undo must protect a newer grade even before it reaches the sidecar.
    await post("/api/library/writer", {action:"pause"});
    try {
      await editCopy(1.75);
      await Promise.all([
        page.evaluate(async photo => openDesktopSelection({kind:"source", ...await desktop.grantSourcePath(photo)}), seed),
        page.getByRole("dialog", {name:"Unsaved changes"}).getByRole("button", {name:"Save", exact:true}).click(),
      ]);
      await page.waitForFunction(key => HDRGradeSaving.ready() && HDRGradeSaving.item() !== key, key);
      const queued = await post("/api/library/settings-status", {paths:[key]});
      assert.equal(queued.paused, true);
      assert.equal(queued.waiting, 1);
      assert.deepEqual(read(photos[4]), both);
      await page.evaluate(() => activateWorkflowTab("import"));
      const [undo] = await Promise.all([
        page.waitForResponse(response => response.url().endsWith("/api/library/undo") && response.request().method() === "POST"),
        frame.locator("#library-undo").click(),
      ]);
      assert.equal(undo.status(), 400);
      assert.match((await undo.json()).detail, /A new virtual copy changed/);
      assert.deepEqual(read(photos[4]), both);
    } finally {
      await post("/api/library/writer", {action:"resume"});
    }
    await waitUntil(() => read(photos[4]).virtual_copies[0]?.grade.global_adjustments.hdr.exposure === 1.75,
      "The newer copy grade did not survive Undo and reach its sidecar");
    const afterUndo = read(photos[4]);
    assert.deepEqual(afterUndo.grade, both.grade);
    assert.deepEqual(afterUndo.virtual_copies.map(copy => copy.photo_id), both.virtual_copies.map(copy => copy.photo_id));
    console.log("Keep both + Undo: the queued newer copy grade survived, and the original grade stayed unchanged.");

    // A folder check can forget the virtual copy before its open Grade saves.
    await openCopy();
    await page.evaluate(() => activateWorkflowTab("import"));
    both.virtual_copies = [];
    write(photos[4], both);
    await frame.locator("#more-button").click();
    await frame.locator("#check-photos").click();
    await copyCell.waitFor({ state: "hidden" });
    await page.evaluate(() => activateWorkflowTab("grade"));
    await editCopy(2.5);
    await page.waitForFunction(() => HDRGradeSaving.conflict());
    const restore = page.getByRole("button", { name: "Restore virtual copy", exact: true });
    await restore.waitFor();
    assert.deepEqual(read(photos[4]), both, "Nothing is written before the user restores the copy");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await editCopy(3.5);
    const leaveCopy = page.evaluate(async photo => openDesktopSelection({kind:"source", ...await desktop.grantSourcePath(photo)}), seed);
    await page.getByRole("button", { name: "Restore later", exact: true }).click();
    await leaveCopy;
    await page.waitForFunction(key => HDRGradeSaving.ready() && HDRGradeSaving.item() !== key, key);
    assert.deepEqual(read(photos[4]), both, "Leaving Grade keeps the recovery without recreating the copy");
    await page.evaluate(() => activateWorkflowTab("import"));
    await frame.locator("#index-status").click();
    await frame.locator("#library-activity").getByRole("button", { name: "Restore virtual copy", exact: true }).click();
    await waitUntil(() => read(photos[4]).virtual_copies.length > 0, "Library Activity did not restore the copy");
    const restored = read(photos[4]);
    assert.deepEqual(restored.grade, both.grade);
    assert.equal(restored.virtual_copies[0].photo_id, key.split("|copy|")[1]);
    assert.equal(exposure(restored.virtual_copies[0].grade), 3.5);

    // With no open Grade session, startup must offer Restore for the stale key.
    await copyCell.dblclick();
    await page.waitForFunction(key => HDRGradeSaving.ready() && HDRGradeSaving.item() === key, key);
    await editCopy(4.5);
    await page.evaluate(async () => {
      await state.editCommandQueue;
      const response = await fetch("/api/library/grade/" + state.session.session_id, {
        method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({action: "durability"}),
      });
      if (!response.ok || !(await response.json()).recovery_durable) throw new Error("Copy draft is not durable");
      const closed = await fetch("/api/session/current", {method: "DELETE"});
      if (!closed.ok) throw new Error("Session did not close");
    });
    restored.virtual_copies = [];
    write(photos[4], restored);
    await page.reload({ waitUntil: "networkidle" });
    await restore.waitFor();
    await restore.click();
    await waitUntil(() => read(photos[4]).virtual_copies.length > 0, "Startup did not restore the copy");
    assert.equal(exposure(read(photos[4]).virtual_copies[0].grade), 4.5);
    assert.deepEqual(errors, []);
    console.log("PASS: indexed badges, mixed and Single review, Cancel, all four choices, undated skip, and removed-copy restoration from Activity and startup.");
  } finally {
    await browser.close();
    fs.rmSync(scratch, { recursive:true, force:true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
