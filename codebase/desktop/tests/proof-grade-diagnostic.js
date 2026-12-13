const fs = require("node:fs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { leaveSavedGradeAsIs } = require("../../tests/helpers/saved-grade-notice");
const { _electron: electron, chromium } = require("playwright");

const project = process.env.HDR_FINISHER_TEST_PROJECT || "C:\\Users\\Steve\\Desktop\\_DSC2743.hdrfinisher";

(async () => {
  const output = path.resolve(__dirname, "../output/proof-grade-diagnostic");
  fs.mkdirSync(output, { recursive: true });
  const browserUrl = process.env.HDR_FINISHER_URL;
  const userData = browserUrl ? null : fs.mkdtempSync(path.join(output, "test-profile-"));
  if (userData) fs.writeFileSync(path.join(userData, "application-preferences.json"), JSON.stringify({
    schemaVersion: 1, renderingMode: "auto", updates: { checkAutomatically: false },
  }));
  const app = browserUrl ? null : await electron.launch({
      executablePath: require("electron"),
      args: [path.resolve(__dirname, "..") ],
      env: { ...process.env, HDR_FINISHER_USER_DATA_DIR: userData },
    });
  const browser = browserUrl ? await chromium.launch({
    headless: process.env.HDR_FINISHER_HEADED !== "1",
    channel: "msedge",
  }) : null;
  const page = browserUrl ? await browser.newPage({ viewport: { width: 1680, height: 1000 } }) : await app.firstWindow();
  try {
    if (browserUrl) await page.goto(browserUrl, { waitUntil: "networkidle" });
    else await require('../../tests/electron-initial-load.js').waitForInitialLoad(app, page);
    const source = path.basename(project) === 'DSC00950.hdrfinisher'
      ? require('../../tests/helpers/reuse-test-photo.cjs').source('DSC00950.ARW') : null;
    if (source) await global.HDRFinisherElectronTestHarness.selectRelinkSource(source);
    await page.evaluate(async ({project, source}) => {
      const selected = await desktop.grantProjectPath(project, 'project-open');
      const relink = source ? await desktop.relinkSource() : null;
      const {response, payload} = await projectIo.openDesktopProject(fetch, {
        projectGrant:selected.grant, sourceGrant:relink?.grant,
      });
      if (!response.ok) throw Error(JSON.stringify(payload));
      await activateDesktopSession(payload.session, project);
    }, {project, source});
    await page.waitForFunction(() => typeof state !== "undefined" && state.session?.session_id && state.acceptedPresentation, null, { timeout: 180000 });
    const gradeNotice = await leaveSavedGradeAsIs(page);
    await page.evaluate(() => applyPreviewResolution("1024"));
    // A late highlight measurement can change the grade and invalidate an
    // in-progress Proof. Compare against the settled picture we capture.
    await page.waitForFunction(() => !pendingHighlightAnchors.size && !exactHighlightAnchorInflight.size
      && state.acceptedPresentation?.exact && state.acceptedPresentation.lane === "hdr"
      && state.acceptedPresentation?.generation === state.previewGeneration.hdr, null, { timeout: 120000 });
    await page.locator("#preview-primary-pane").screenshot({ path: path.join(output, "grade.png") });

    await page.locator('[data-workflow-tab="proof"]').click();
    await page.locator("#chrome-proof-watermark-toggle").uncheck();
    const formats = ["avif_gain_map", "jpeg_ultrahdr"];
    const results = {
      gradeNotice,
      environment: await page.evaluate(() => ({
        userAgent: navigator.userAgent,
        dynamicRangeHigh: matchMedia("(dynamic-range: high)").matches,
        videoDynamicRangeHigh: matchMedia("(video-dynamic-range: high)").matches,
        gamutP3: matchMedia("(color-gamut: p3)").matches,
        gamutRec2020: matchMedia("(color-gamut: rec2020)").matches,
        screenColorDepth: screen.colorDepth,
        displayInfo: state.displayInfo,
        displayTelemetry: state.displayTelemetry,
        presentationCapability: state.presentationCapability,
      })),
    };
    const readyImage = () => page.waitForFunction(() =>
      els.chromeProofImage.complete && els.chromeProofImage.naturalWidth > 0);
    const preview = () => page.evaluate(() => ({
      artifactId: state.proofArtifact?.artifact_id,
      file: els.chromeProofImage.currentSrc,
      range: getComputedStyle(els.chromeProofImage).getPropertyValue("dynamic-range-limit"),
    }));
    const pane = page.locator("#preview-primary-pane");
    for (const format of formats) {
      const option = page.locator('#chrome-proof-format option[value="' + format + '"]');
      if (await option.isDisabled()) continue;
      await page.locator("#chrome-proof-format").selectOption(format);
      await page.locator("#chrome-proof-refresh").click();
      await page.waitForFunction(selected => {
        if (!state.proofDirty && state.proofArtifact?.format === selected) return true;
        if (!els.chromeProofRefresh.disabled) throw Error(selected + " failed: " + els.chromeProofStatus.textContent);
        return false;
      }, format, { timeout: 240000 });
      await page.getByRole("button", { name: "Auto", exact: true }).click();
      await readyImage();
      const auto = await preview();
      assert.ok(auto.artifactId && auto.file, "Auto must decode the delivered artifact");
      await pane.screenshot({ path: path.join(output, format + "-delivered.png") });

      await page.getByRole("button", { name: "Force SDR", exact: true }).click();
      await readyImage();
      const forcedSdr = await preview();
      assert.equal(forcedSdr.artifactId, auto.artifactId, "Force SDR keeps the delivered artifact");
      assert.equal(forcedSdr.file, auto.file, "Force SDR decodes the same file");
      assert.equal(forcedSdr.range, "standard");
      await pane.screenshot({ path: path.join(output, format + "-sdr.png") });

      await page.getByRole("button", { name: "Auto", exact: true }).click();
      const settings = page.locator("details.proof-reference-settings");
      if (!await settings.evaluate(el => el.open)) await settings.locator("summary").click();
      await page.locator("#chrome-proof-target").selectOption("1000");
      const requested = page.waitForResponse(response => new URL(response.url()).pathname === "/api/proof/reconstruction"
        && response.request().method() === "POST", { timeout: 240000 });
      await page.getByRole("button", { name: "Show simulation", exact: true }).click();
      const response = await requested;
      assert.ok(response.ok(), "The 1000-nit simulation must build successfully");
      assert.equal(response.request().postDataJSON().artifact_id, auto.artifactId);
      await page.waitForFunction(() => {
        const tile = state.proofReconstruction?.tile?.url;
        return tile && els.chromeProofImage.currentSrc === new URL(tile, location.href).href
          && els.chromeProofImage.complete && els.chromeProofImage.naturalWidth > 0;
      }, null, { timeout: 240000 });
      await pane.screenshot({ path: path.join(output, format + "-hdr.png") });
      results[format] = await page.evaluate(() => ({
        artifact: state.proofArtifact,
        reconstruction: state.proofReconstruction,
      }));
      results[format].sdr = { sameArtifact: true, range: forcedSdr.range };
    }
    assert.ok(formats.some(format => results[format]), "No installed Proof format was exercised");
    fs.writeFileSync(path.join(output, "results.json"), JSON.stringify(results, null, 2));
    console.log("PASS proof-grade-diagnostic", JSON.stringify({ formats: formats.filter(format => results[format]), output }));
  } finally {
    if (browser) await browser.close();
    if (app) {
      await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
      if (!app.process().killed) app.process().kill();
    }
    if (userData) fs.rmSync(userData, { recursive: true, force: true });
  }
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
