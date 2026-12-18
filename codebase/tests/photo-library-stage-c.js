/* Disposable sources only. Stage C sort/filter/HDR and loading regression. */
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const { chromium } = require("playwright");
const { photosPath } = require("./helpers/photos-root.cjs");
const root = path.resolve(__dirname, ".."), output = path.join(root, "output", "library-stage-c");
fs.mkdirSync(output, { recursive: true });
const folder = fs.mkdtempSync(path.join(output, "photos-"));
const fixture = path.join(output, "native-pattern.png");
require("node:child_process").execFileSync(require('../tools/lib/platform.cjs').pythonExecutable(), ["-c", "from PIL import Image; import numpy as np,sys; y,x=np.indices((1800,3000)); a=np.stack([(x%256),(y%256),(((x+y)%2)*255)],axis=2).astype(np.uint8); Image.fromarray(a).save(sys.argv[1])", fixture]);
for (let i = 0; i < 12; i++) fs.copyFileSync(fixture, path.join(folder, `photo-${String(i).padStart(2, "0")}.png`));
fs.mkdirSync(path.join(folder, "z-subfolder"));
(async () => {
 const browser = await chromium.launch({ headless: true, channel: "msedge" });
 try {
  const page = await browser.newPage(), errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem("hdr-finisher:library-show-all-files", "true"));
  page.on("response", async response => {
   if (response.url().endsWith("/api/library/live-plan")) {
    const plan = await response.json().catch(() => null);
    if (plan?.detail_memory && plan.detail_memory.available) console.log("Detail admission:", JSON.stringify(plan.detail_memory));
    if (plan?.detail_memory && !plan.detail_memory.available) {
     const memory = await page.request.get(new URL("/api/library/memory", response.url()).href).then(r=>r.json());
     console.log("Detail refusal accounting:", JSON.stringify({plan:plan.detail_memory,memory}));
    }
   }
  });
  await page.goto(process.env.HDR_FINISHER_URL, { waitUntil: "networkidle" });
  const library = page.frame({ url: /\/library(?:\?|$)/ });
  await library.waitForFunction(() => window.HDRLibrary);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route("**/api/library/folder-stream", async route => { await gate; await route.continue(); });
  const browsing = library.evaluate(folder => HDRLibrary.browse(folder), folder);
  await library.waitForFunction(() => HDRLibrary.getSnapshot().reading);
  assert.equal(await library.locator("#empty-message").textContent(), "Reading folder…");
  release(); await browsing; await page.unroute("**/api/library/folder-stream");
  // Switching rendition while pictures are still arriving must settle without blank cells.
  await library.locator("#hdr-button").click(); await library.locator("#hdr-button").click();
  await library.waitForFunction(() => document.querySelectorAll("#grid-space canvas[data-picture-key]").length === 12);
  await library.locator("#sort-button").click(); await library.locator('#sort-menu [data-sort="name"]').click();
  await library.locator("#sort-dir").click();
  assert.ok((await library.evaluate(() => HDRLibrary.getSnapshot().paths[0])).endsWith("photo-11.png"));
  await library.locator("#sort-dir").click();
  await library.locator("#grid-space .library-cell").filter({ hasText: "photo-00.png" }).click();
  await page.keyboard.press("4");
  await library.waitForFunction(() => HDRLibrary.getSnapshot().marks.rating === 4);
  await page.keyboard.press("p"); await library.waitForFunction(() => HDRLibrary.getSnapshot().marks.pick === "pick");
  await page.keyboard.press("9"); await library.waitForFunction(() => HDRLibrary.getSnapshot().marks.label === "blue");
  await page.keyboard.press("t"); await library.locator("#library-tag-input").fill("Family"); await page.keyboard.press("Enter");
  await library.waitForFunction(() => HDRLibrary.getSnapshot().marks.tags.includes("Family"));
  await library.locator("#filter-button").click();
  await library.getByRole("button",{name:"3 stars",exact:true}).click();
  await library.locator("#filter-pick button[data-value=pick]").click();
  await library.locator("#filter-label button[data-value=blue]").click();
  await library.locator("#filter-search").fill("family");
  assert.equal(await library.evaluate(() => HDRLibrary.getSnapshot().count), 1);
  await library.locator("#filter-search").fill("no matching tag");
  assert.equal(await library.locator("#empty-message").textContent(), "No photos match these filters.");
  await library.locator("#filter-clear").click();
  // The RAW-only toggle was replaced by the RAW-first default and Show all files (November 3).
  assert.equal(await library.locator("#raw-only").count(), 0, "No separate RAW toggle");
  await library.waitForFunction(() => document.querySelectorAll("#grid-space canvas[data-picture-key]").length === 12);
  let nativeRequests = 0;
  page.on("request", request => { if (request.url().endsWith("/api/library/native")) nativeRequests++; });
  assert.equal(nativeRequests, 0);
  let pictureRequests = 0;
  const count = request => { if (request.url().endsWith("/api/library/picture")) pictureRequests++; };
  page.on("request", count);
  await library.locator("#hdr-button").click();
  // Unedited SDR originals are drawn directly and have no HDR version (November 3):
  // HDR turns on, the pictures stay SDR and nothing is decoded again.
  await library.waitForFunction(() => HDRLibrary.getSnapshot().hdr && [...document.querySelectorAll("#grid-space canvas[data-picture-key]")].every(canvas => canvas.dataset.rendition === "sdr"));
  assert.equal(pictureRequests, 0, "HDR toggle reuses scene pictures without requesting a decode");
  await library.locator("#grid-space .library-cell").first().click(); await library.locator("#single-view").click();
  await library.waitForFunction(() => { const picture = document.getElementById("single-picture"); return picture.dataset.picturePath === HDRLibrary.getSnapshot().selected && picture.dataset.rendition === "sdr"; });
  await page.keyboard.press("h");
  await library.waitForFunction(() => !HDRLibrary.getSnapshot().hdr);
  assert.equal(nativeRequests, 0, "Fit browsing never requests native pixels");
  await page.keyboard.press("z");
  await library.waitForFunction(() => HDRLibrary.getSnapshot().native && !HDRLibrary.getSnapshot().nativeLoading);
  assert.equal(await library.evaluate(() => HDRLibrary.getSnapshot().native.width), 3000);
  const stage = await library.locator("#single-stage").boundingBox();
  const centerBefore = await library.evaluate(() => HDRLibrary.getSnapshot().zoomCenter);
  // Each draw stamps data-rendition. A draw into the shown 100% canvas would show the
  // new crop at the old crop's place for a frame: the flicker after a pan.
  await library.evaluate(() => {
    window.nativeDrawsOnScreen = [];
    window.nativeDrawWatch = new MutationObserver(records => { for (const record of records) if (!record.target.hidden) window.nativeDrawsOnScreen.push(record.target.id); });
    for (const canvas of document.querySelectorAll(".native-picture")) window.nativeDrawWatch.observe(canvas, { attributes: true, attributeFilter: ["data-rendition"] });
  });
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2); await page.mouse.down();
  await page.mouse.move(stage.x + stage.width / 2 + 100, stage.y + stage.height / 2 + 80, { steps: 6 }); await page.mouse.up();
  await library.waitForFunction(before => HDRLibrary.getSnapshot().native && !HDRLibrary.getSnapshot().nativeLoading && HDRLibrary.getSnapshot().zoomCenter[0] < before[0], centerBefore);
  assert.deepEqual(await library.evaluate(() => { window.nativeDrawWatch.disconnect(); return window.nativeDrawsOnScreen; }), [], "A new 100% crop is never drawn into the canvas on screen");
  const movedCenter = await library.evaluate(() => HDRLibrary.getSnapshot().zoomCenter);
  const previous = await library.evaluate(() => HDRLibrary.getSnapshot().selected);
  await page.keyboard.press("ArrowRight");
  await library.waitForFunction(previous => document.getElementById("native-picture").dataset.picturePath !== previous && HDRLibrary.getSnapshot().native, previous);
  assert.equal(await library.evaluate(() => HDRLibrary.getSnapshot().zoom), true);
  assert.deepEqual(await library.evaluate(() => HDRLibrary.getSnapshot().zoomCenter), movedCenter);
  // Click a third photo after the pan. Both actions must move the native
  // canvas, even if an enlarged preview has already appeared underneath.
  const clicked = await library.evaluate(() => HDRLibrary.getSnapshot().paths[2]);
  await library.locator("#filmstrip .library-cell").filter({ hasText: path.basename(clicked) }).click();
  await library.waitForFunction(expected => {
    const snap = HDRLibrary.getSnapshot(), canvas = document.getElementById("native-picture");
    return snap.selected === expected && snap.native && !snap.nativeLoading && !canvas.hidden && canvas.dataset.picturePath === expected;
  }, clicked);
  const afterClick = await library.evaluate(() => HDRLibrary.getSnapshot());
  assert.equal(afterClick.zoomScale, 1);
  assert.deepEqual(afterClick.zoomCenter, movedCenter);
  // Simulate sustained pressure before decoding a new photo. Keep the
  // selected preview visible and tell the user why it isn't full detail.
  const refused = afterClick.paths[3];
  await library.evaluate(path => {
    const original = window.fetch;
    // On the next explicit zoom, deny only the initial check. The
    // recheck must go through the real backend before any development.
    window.detailChecks = [];
    window.fetch = (url, options) => {
      if (url === "/api/library/live-plan") {
        const request = JSON.parse(options.body);
        if (request.path === path && request.edge === 100000) {
          window.detailChecks.push(!!request.refresh_detail);
          if (window.detailChecks.length === 4) {
            window.fetch = original;
            return original(url, options);
          }
          return Promise.resolve(Response.json({detail_memory:{available:false,bytes:129665536,limit:3400000000}}));
        }
      }
      return original(url, options);
    };
  }, refused);
  await page.keyboard.press("ArrowRight");
  await library.waitForFunction(expected => {
    const snap = HDRLibrary.getSnapshot();
    return snap.selected === expected && !snap.nativeLoading && !snap.native
      && /memory/i.test(document.getElementById("library-status").textContent);
  }, refused);
  assert.deepEqual(await library.evaluate(() => window.detailChecks), [false,true]);
  assert.ok(await library.locator("#library-status").isVisible());
  assert.ok(await library.locator("#single-picture").isVisible());
  assert.equal(await library.locator("#single-picture").getAttribute("data-picture-path"), refused);
  assert.ok(!await library.locator("#native-picture").isVisible());
  await page.keyboard.press("z");
  assert.equal(await library.locator("#native-picture").isVisible(), false);
  await library.locator("#single-stage").click({ position: { x: stage.width * .65, y: stage.height * .5 } });
  await library.waitForFunction(() => HDRLibrary.getSnapshot().native && !HDRLibrary.getSnapshot().nativeLoading && HDRLibrary.getSnapshot().zoom);
  assert.deepEqual(await library.evaluate(() => window.detailChecks), [false,true,false,true]);
  assert.equal(await library.locator("#native-picture").getAttribute("data-picture-path"), refused);
  await page.screenshot({ path: path.join(output, "native-zoom.png") });
  await page.keyboard.press("f"); await page.keyboard.press("h");
  await library.waitForFunction(() => HDRLibrary.getSnapshot().hdr);
  // Fullscreen entry resets to Fit (Library PRD 5c, November 4), so Z after
  // Escape is needed only if the view is still zoomed.
  await page.keyboard.press("Escape");
  if (await library.evaluate(() => HDRLibrary.getSnapshot().zoom)) await page.keyboard.press("z");
  assert.equal(await library.evaluate(() => HDRLibrary.getSnapshot().zoom), false);
  await library.locator("#grid-view").click();
  await library.waitForFunction(() => document.querySelectorAll("#grid-space canvas[data-picture-key]").length === 12);
  await page.screenshot({ path: path.join(output, "find-and-hdr.png") });
  await library.locator("#add-folder").click();
  await library.waitForFunction(() => document.querySelector("#picker-list .directory-browser-entry"));
  assert.ok(await library.locator("#picker-list .directory-browser-entry").first().evaluate(element => element.classList.contains("directory")), "Subfolders appear before files");
  await library.locator("#picker-cancel").click();
  const samples = [require('./helpers/photos-root.cjs').photosPath("D:/Photos/HDR Test Images/DSC00264.ARW"), require('./helpers/photos-root.cjs').photosPath("D:/Photos/HDR Test Images/DSC04375_DxO-optical-corr-only.dng"), require('./helpers/photos-root.cjs').photosPath("D:/Photos/HDR Test Images/iphone_16_pro_IMG_3324.HEIC")].map(file => photosPath(file));
  if (samples.every(source => fs.existsSync(source))) {
   // Keep a reusable directory for this fixture set. Older Stage C caches
   // can contain a fourth RAW, which changes navigation and memory use.
   const copied = path.join(root, "output", "test-photos", "stage-c-native");
   fs.mkdirSync(copied, { recursive: true });
   for (const source of samples) {
     const photo = path.join(copied, path.basename(source));
     if (!fs.existsSync(photo)) fs.copyFileSync(source, photo, fs.constants.COPYFILE_EXCL);
   }
   // Library stage events, printed only if a native format never arrives.
   await library.evaluate(() => { const inherited = window.HDRLibraryStopwatch; window.stageCLog = []; window.HDRLibraryStopwatch = (stage, fields = {}) => { window.stageCLog.push([stage, (fields.path || "").split(/[\/]/).pop(), fields.route || fields.reason || fields.picture_source || ""].join(" ")); return inherited(stage, fields); }; });
   await library.evaluate(folder => HDRLibrary.browse(folder), copied);
   await library.waitForFunction(() => document.querySelectorAll("#grid-space canvas[data-picture-key]").length === 3);
   // Grid cells can move without changing DOM order. Start at the first sorted photo.
   const paths = await library.evaluate(() => HDRLibrary.getSnapshot().paths);
   assert.deepEqual(paths.map(file => path.basename(file)).sort(), samples.map(file => path.basename(file)).sort());
   await library.locator("#grid-space .library-cell").filter({ hasText: path.basename(paths[0]) }).click();
   await library.locator("#single-view").click();
   await library.waitForFunction(() => document.getElementById("single-picture").dataset.picturePath === HDRLibrary.getSnapshot().selected);
   if (!await library.evaluate(() => HDRLibrary.getSnapshot().zoom)) await page.keyboard.press("z");
   const center = await library.evaluate(() => HDRLibrary.getSnapshot().zoomCenter);
   for (const [i, expected] of paths.entries()) {
    await library.waitForFunction(expected => {
      const snap = HDRLibrary.getSnapshot();
      return snap.selected === expected && snap.native && !snap.nativeLoading
        && document.getElementById("native-picture").dataset.picturePath === expected;
    }, expected, { timeout: 90000 })
     .catch(async error => { throw new Error(error.message + " " + JSON.stringify(await library.evaluate(() => { const s = HDRLibrary.getSnapshot(); return { selected: s.selected, zoom: s.zoom, native: !!s.native, nativeLoading: s.nativeLoading, status: document.querySelector("#library-status")?.textContent, shown: [...document.querySelectorAll("#single-stage canvas[data-picture-path]")].filter(c => !c.hidden).map(c => [c.id,c.dataset.picturePath]), stages: window.stageCLog.filter(line => !/^picture_(window|trace)/.test(line)).slice(-40) }; }))); });
    const snap = await library.evaluate(() => HDRLibrary.getSnapshot());
    if (!snap.native) assert.fail("Detail disappeared after the ready check: " + JSON.stringify(await library.evaluate(() => ({
      selected: HDRLibrary.getSnapshot().selected, status: document.querySelector("#library-status").textContent,
      stages: window.stageCLog.slice(-12)
    }))));
    assert.equal(snap.selected, expected);
    assert.ok(snap.zoom);
    assert.equal(snap.zoomScale, 1);
    assert.deepEqual(snap.zoomCenter, center);
    assert.ok(snap.native.width > 2560 || snap.native.height > 2560, "Native source retains original dimensions");
    // Verify the displayed canvas for each format before navigating away.
    const canvas = library.locator("#native-picture");
    assert.ok(await canvas.isVisible(), "Native detail must be visible");
    await page.screenshot({ path: path.join(output, "native-" + i + ".png") });
    assert.equal(await canvas.getAttribute("data-picture-path"), expected);
    const shown = await library.evaluate(() => HDRLibrary.getSnapshot());
    assert.equal(shown.selected, expected);
    assert.ok(await canvas.isVisible(), "Detail disappeared during the screenshot");
    assert.deepEqual(shown.native, snap.native, "Detail crop changed during the screenshot");
    assert.deepEqual(shown.zoomCenter, center);
    assert.equal(shown.zoomScale, 1);
    console.log("Native format passed:", path.extname(snap.selected), snap.native.width, snap.native.height);
    if (i + 1 < paths.length) {
      const target = path.basename(paths[i + 1]);
      if (/\.dng$/i.test(target)) {
        await library.locator("#filmstrip .library-cell").filter({ hasText: target }).click();
      } else await page.keyboard.press("ArrowRight");
    }
   }
  }
  for (let i = 0; i < 12; i++) assert.deepEqual(fs.readFileSync(path.join(folder, `photo-${String(i).padStart(2, "0")}.png`)), fs.readFileSync(fixture));
  assert.deepEqual(errors, []);
  console.log("Stage C sort/filter/HDR/native zoom and pan passed; reading-folder message and folder-first picker passed; originals unchanged.");
 } catch (error) { console.error("Stage C failed:", error); throw error; } finally { await browser.close(); fs.rmSync(folder,{recursive:true,force:true}); fs.rmSync(fixture,{force:true}); }
})().catch(error => { console.error(error); process.exitCode = 1; });
