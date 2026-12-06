/* Slice 3 Stage A: one real window, disposable originals and app profile. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, ".."), output = path.join(root, "output", "library-grade-reverts");
fs.mkdirSync(output, { recursive: true });
const folder = fs.mkdtempSync(path.join(output, "photos-"));
const photos = ["first.png", "next.png"].map(name => path.join(folder, name));
for (const photo of photos) fs.copyFileSync(path.join(root, "tests", "fixtures", "library_photo.png"), photo);
const original = fs.readFileSync(photos[0]);
const read = photo => JSON.parse(fs.readFileSync(photo + ".hdrf", "utf8"));
(async () => {
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  try {
    const page = await browser.newPage(), errors = [];
    page.setDefaultTimeout(30000);
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem("hdr-finisher:library-show-all-files", "true"));
    await page.goto(process.env.HDR_FINISHER_URL, { waitUntil: "networkidle" });
    const written = async photo => {
      const deadline=Date.now()+30000;
      while(Date.now()<deadline) {
        const saved=await page.evaluate(photo=>fetch('/api/library/settings-status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({paths:[photo]})}).then(r=>r.json()),photo);
        if(saved.photos[0]?.storage==='sidecar') return;
        await page.waitForTimeout(100);
      }
      throw new Error('Settings writer did not finish within 30 seconds.');
    };
    const open = photo => page.evaluate(async photo => {
      await openDesktopSelection({ kind: "source", ...await desktop.grantSourcePath(photo) });
    }, photo);
    const edit = (exposure, openMenu = false) => page.evaluate(async ({ exposure, openMenu }) => {
      const adjustments = structuredClone(state.adjustments);
      adjustments.hdr.exposure = exposure;
      adjustments.sdr.exposure = -.25;
      adjustments.shared.geometry.crop = { x: .1, y: .1, width: .8, height: .8 };
      await queueEditCommand("set_global_adjustments", { adjustments });
      if (openMenu) document.getElementById("grade-revert-menu").click();
    }, { exposure, openMenu });
    await open(photos[0]);
    await page.waitForFunction(() => window.HDRGradeSaving.active());
    await page.locator("#grade-autosave").click();
    await edit(.75);
    await page.evaluate(() => HDRGradeSaving.save());
    await written(photos[0]);
    const saved = read(photos[0]);
    saved.grade.source.durable_path = path.join(folder, "elsewhere", "before.png");
    saved.grade.source.filename = "before.png";
    saved.grade.app_version = "0.9.0";
    const savedBytes = Buffer.from(JSON.stringify(saved));
    fs.writeFileSync(photos[0] + ".hdrf", savedBytes);

    await edit(2);
    const revert = async (label, { menuOpened = false } = {}) => {
      console.log("Grade revert",label);
      if (!menuOpened) await page.locator('#grade-revert-menu').click();
      await page.locator('.grade-revert-popover:not([hidden])').waitFor();
      const response = page.waitForResponse(r => r.url().endsWith('/api/library/grade-reverts') && JSON.parse(r.request().postData()).target !== null);
      await page.locator('.grade-revert-popover button').filter({hasText:new RegExp('^'+label+'$')}).click();
      const reply = await response;
      assert.equal(reply.status(),200);
      if (label === "Revert to last saved") assert.equal((await reply.json()).session.dirty, false);
      await page.locator('.grade-revert-popover').waitFor({state:'hidden'});
      const value={'Revert to original':0,'Restore previous grade':2,'Revert to last session':0,'Revert to last saved':.75}[label];
      await page.waitForFunction(value=>state.adjustments.hdr.exposure===value,value,{timeout:15000});
    };
    await revert('Revert to original');
    assert.equal(await page.evaluate(()=>state.adjustments.hdr.exposure),0);
    assert.equal(await page.evaluate(()=>state.documentDirty),true);
    assert.equal(read(photos[0]).grade.global_adjustments.hdr.exposure,.75);
    await revert('Restore previous grade');
    assert.equal(await page.evaluate(()=>state.adjustments.hdr.exposure),2);
    const manual = page.waitForResponse(r => r.url().endsWith('/api/library/grade-reverts') && JSON.parse(r.request().postData()).target === "saved");
    await page.locator('#grade-revert-saved').click();
    assert.equal((await (await manual).json()).session.dirty, false, "Revert is clean with Autosave off");
    await page.waitForFunction(()=>state.adjustments.hdr.exposure===.75 && !state.documentDirty,null,{timeout:15000});
    assert.deepEqual(fs.readFileSync(photos[0] + ".hdrf"), savedBytes);

    await page.locator("#grade-autosave").click();
    await page.waitForFunction(() => state.appPreferences.gradeAutosave === true);
    // Open the menu with the edit so its normal pause covers the autosave debounce.
    await edit(2, true);
    await revert("Revert to last saved", { menuOpened: true });
    await page.waitForFunction(() => !state.documentDirty);
    await page.waitForTimeout(1600); // Allow the 900 ms debounce and the next 500 ms Autosave tick.
    assert.equal(await page.evaluate(() => state.documentDirty), false);
    assert.deepEqual(fs.readFileSync(photos[0] + ".hdrf"), savedBytes, "Autosave must not rewrite the reverted sidecar");
    assert.equal(await page.locator("#app-dialog[open]").count(), 0);
    await page.locator("#grade-autosave").click();

    await revert('Revert to last session');
    assert.equal(await page.evaluate(()=>state.adjustments.hdr.exposure),0);
    await page.evaluate(()=>HDRGradeSaving.save());
    await written(photos[0]);
    console.log("open next");
    await open(photos[1]);
    await page.evaluate(()=>activateWorkflowTab('import'));
    const frame=page.frameLocator('#library-frame');
    await page.locator('#library-frame').evaluate((el,folder)=>el.contentWindow.HDRLibrary.browse(folder),folder);
    await frame.locator('.library-cell').first().waitFor();
    await page.evaluate(photo=>fetch('/api/library/marks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({paths:[photo],change:{rating:4,add_tag:'Keep'}})}),photos[0]);
    await frame.locator('.library-cell').first().click({button:'right'});
    await frame.locator('button').filter({hasText:/^Restore previous grade…$/}).click();
    await frame.locator('dialog[open]').waitFor();
    assert.match(await frame.locator('dialog[open]').innerText(),/1 photo goes back to its previous grade.*Marks and tags are not touched/s);
    const libraryRevert = page.waitForResponse(r=>r.url().endsWith('/api/library/grade-reverts') && JSON.parse(r.request().postData()).target==='previous');
    await frame.locator('dialog[open] button').filter({hasText:/^Restore$/}).click();
    assert.equal((await libraryRevert).status(),200);
    await written(photos[0]);
    assert.equal(read(photos[0]).grade.global_adjustments.hdr.exposure,.75);
    assert.equal(read(photos[0]).marks.rating,4);
    const undo=page.waitForResponse(r=>r.url().endsWith('/api/library/undo'));
    await frame.locator('#library-grid').press('Control+z');
    assert.equal((await undo).status(),200); await written(photos[0]);
    assert.equal(read(photos[0]).grade.global_adjustments.hdr.exposure,0);
    assert.equal(read(photos[0]).marks.rating,4);
    assert.deepEqual(fs.readFileSync(photos[0]),original);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({checks:'four Grade reverts, saved revert clean with Autosave on and off, sidecar unchanged, counted Library confirmation, one Undo, marks kept'}));
  } finally { try { await browser.close(); } finally { fs.rmSync(folder,{recursive:true,force:true}); } }
})().catch(error=>{console.error(error);process.exitCode=1;});
