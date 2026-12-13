/* Real workspace transitions, interrupted save, re-open and full file agreement. */
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { chromium } = require("playwright");
const reusePhoto = require("./helpers/reuse-test-photo.cjs");

(async () => {
  const browser = await chromium.launch();
  const harness = global.HDRFinisherElectronTestHarness;
  try {
    const folder = fs.realpathSync(fs.mkdtempSync(path.join(harness.userDataDirectory, "workflow-")));
    const raw = reusePhoto("IMG_0790.CR2", path.resolve("output/workspace-roundtrip/IMG_0790.CR2"));
    const next = path.join(folder, "next.png");
    fs.copyFileSync(path.join(__dirname, "fixtures/library_photo.png"), next);
    const page = await browser.newPage();
    page.setDefaultTimeout(90000);
    const base = process.env.HDR_FINISHER_URL;
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(base, { waitUntil: "networkidle" });
    const open = photo => page.evaluate(async photo => {
      await openDesktopSelection({ kind: "source", ...await desktop.grantSourcePath(photo) });
    }, photo);
    const ready = async photo => {
      await page.waitForFunction(() => !state.importInProgress && !state.gradeOpen && HDRGradeSaving.ready()
        && state.acceptedPresentation?.exact && viewerState().status === "ready"
        && state.acceptedPresentation.generation === state.previewGeneration[state.currentView]
        && !state.gpuDraftInFlight && !state.denoiseInputQueue?.running);
      assert.equal(await page.evaluate(() => state.session.source.filename), path.basename(photo));
    };
    const save = () => page.evaluate(() => HDRGradeSaving.save({ waitForDisk: true }));
    await page.locator(".top-actions #grade-autosave[aria-pressed=true]").click();
    for (let i = 0; i < 2; i++) {
      const pending = open(raw);
      await page.waitForFunction(() => state.gradeOpen && state.activeWorkflow === "grade");
      await page.evaluate(() => activateWorkflowTab("import"));
      await pending;
      await page.waitForFunction(() => !state.gradeOpen && !state.importInProgress && !state.session
        && state.activeWorkflow === "import");
      assert.equal(fs.existsSync(raw + ".hdrf"), false);
    }
    console.log("PASS cancelled two RAW opens in Library");
    await open(raw);
    await ready(raw);
    await page.evaluate(() => setDenoiseEnabled(true));
    await ready(raw);
    await page.evaluate(async () => {
      const adjustments = structuredClone(state.adjustments);
      adjustments.hdr.exposure = .25;
      Object.assign(adjustments.shared.geometry, {
        crop: { x: .25, y: .25, width: .5, height: .5 }, perspective_vertical: 4,
      });
      await queueEditCommand("set_global_adjustments", { adjustments });
    });
    await ready(raw);
    const repair = await page.evaluate(async () => {
      const { width, height } = state.session.source;
      const x = Math.floor(width / 2), y = Math.floor(height / 2);
      const id = crypto.randomUUID();
      if (!await commitRetouch([{ id, name: "Centre spot", enabled: true, recipe: {
        mode: "inpaint", method: "original-detail", source_size: [width, height],
        search_rect: [x - 48, y - 48, x + 48, y + 48], points: [{ x: .5, y: .5 }],
        radius_px: 6, settings: { seed: 20261028 },
      } }])) throw Error(document.getElementById("retouch-status").textContent);
      return { id, route: state.session.repair_rendering[0].renderer };
    });
    assert.equal(repair.route, "gpu");
    await ready(raw);
    console.log("PASS Clean Grain, crop, perspective and GPU Inpaint");

    // Reject just the save request, leaving recovery and ordinary status checks live.
    let rejected = 0;
    const fail = async route => {
      if (route.request().method() === "POST" && route.request().postDataJSON()?.action === "save") {
        rejected++;
        await route.fulfill({ status: 503, json: { detail: "Test save unavailable" } });
      } else await route.continue();
    };
    await page.route("**/api/library/grade/*", fail);
    assert.equal(await save(), false);
    await page.unroute("**/api/library/grade/*", fail);
    assert.equal(rejected, 1);
    assert.equal(await page.evaluate(() => state.documentDirty), true);
    assert.equal(fs.existsSync(raw + ".hdrf"), false);
    assert.equal(await save(), true);
    const bytes = fs.readFileSync(raw + ".hdrf");
    const { grade } = JSON.parse(bytes);
    assert.equal(grade.global_adjustments.hdr.exposure, .25);
    assert.equal(grade.global_adjustments.shared.geometry.perspective_vertical, 4);
    assert.equal(grade.global_adjustments.shared.geometry.crop.width, .5);
    assert.equal(grade.denoise.enabled, true);
    assert.equal(grade.denoise.controls.method, "clean_grain");
    assert.equal(grade.repairs[0].id, repair.id);
    console.log("PASS failed save retained edits and retry published the intended grade");

    const active = await page.evaluate(() => {
      const gpu = state.gpuPreview;
      const render = gpu.renderTo;
      let draws = 0;
      gpu.renderTo = function (...args) {
        if (state.activeWorkflow === "import") draws++;
        return render.apply(this, args);
      };
      window.finishHiddenCheck = () => { gpu.renderTo = render; return draws; };
      setCustomZoom(95, null, { continuous: true });
      activateWorkflowTab("import");
      return state.session.session_id;
    });
    const hidden = [];
    const watch = request => {
      // Library uses its own live-* sessions to draw saved grades during the handoff.
      const url = new URL(request.url());
      if (url.pathname.startsWith("/api/session/" + active + "/") &&
          /\/(preview|source-tile|denoise)/.test(url.pathname)) hidden.push(url.pathname);
    };
    page.on("request", watch);
    // Cover both the wheel debounce and the delayed Grade preview watchdog.
    await page.waitForTimeout(5000);
    page.off("request", watch);
    assert.deepEqual(hidden, []);
    assert.equal(await page.evaluate(() => window.finishHiddenCheck()), 0);
    assert.equal(await page.evaluate(() => state.activeWorkflow), "import");
    await page.evaluate(() => activateWorkflowTab("grade"));
    await ready(raw);
    await page.evaluate(() => ejectCurrentSession());
    assert.equal(await page.evaluate(() => state.session), null);
    await open(raw);
    await ready(raw);
    const reopened = await page.evaluate(() => ({
      id: state.session.session_id, grade: state.editDocument, route: state.session.repair_rendering[0].renderer,
    }));
    for (const key of ["global_adjustments", "denoise", "repairs"])
      assert.deepEqual(reopened.grade[key], grade[key], "Reopened " + key);
    assert.equal(reopened.route, "gpu");
    console.log("PASS left during zoom, returned to Grade and reopened all saved settings");

    const file = path.join(folder, "proof.jpg");
    const post = async (route, data) => {
      const url = new URL("/api/session/" + reopened.id + "/" + route, base);
      const response = await page.request.post(url.href, { data, timeout: 240000 });
      assert.ok(response.ok(), await response.text());
      const result = await response.json();
      // Clean Grain uses the CPU for normal file delivery (V1-016).
      assert.equal(result.renderer, "cpu", result.message || result.fallback_reason);
      assert.doesNotMatch(result.fallback_reason || "", /Retouch CPU fallback/);
      return result;
    };
    const settings = {
      format: "jpeg_ultrahdr", metadata_policy: "none", quality: 95,
      jpeg_chroma_subsampling: "444", jpeg_gain_map_quality: 95,
      jpeg_gain_map_scale: "full", dithering: "off", guarantee_hdr_peak: true,
      output_finishing: { resize_mode: "original", sharpening: "off" },
    };
    const proof = await post("proof/artifact", { ...settings, full_size: true });
    assert.equal(proof.full_size, true);
    const artifact = await page.request.get(new URL(proof.url, base).href);
    assert.ok(artifact.ok());
    await harness.selectExportPath(file);
    const grant = await page.evaluate(() => desktop.chooseExportPath({ extension: "jpg", suggestedName: "proof.jpg" }));
    const result = await post("export", { ...settings, output_path: file, path_grant: grant.grant });
    assert.ok(result.accepted, result.message);
    assert.ok(fs.readFileSync(file).equals(await artifact.body()), "Full Proof differs from export");
    await open(next);
    await ready(next);
    assert.equal(await page.evaluate(() => state.editDocument.repairs.length), 0);
    assert.ok(fs.readFileSync(raw + ".hdrf").equals(bytes));
    assert.deepEqual(errors, []);
    console.log("PASS full Proof and export bytes, independent next photo and untouched saved grade");
  } finally {
    try { await browser.close(); } finally { reusePhoto.cleanup(); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
