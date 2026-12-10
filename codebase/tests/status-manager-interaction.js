const { chromium } = require("playwright");
const fs = require("node:fs/promises");
const path = require("node:path");
const { photosRoot } = require("./helpers/photos-root.cjs");

const baseUrl = process.env.HDR_FINISHER_URL || "http://127.0.0.1:8000";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function checkRawOpen(page, screenshotFolder) {
  const raw = path.join(photosRoot(), "HDR Test Images", "DSC00512.ARW");
  await fs.access(raw);
  await fs.mkdir(screenshotFolder, { recursive: true });
  await page.evaluate(async (file) => {
    const grant = await desktop.grantSourcePath(file);
    const host = document.getElementById("application-status-entries");
    const watch = window.__rawStatusCheck = { samples: [], done: false };
    const sample = () => {
      const entries = [...host.querySelectorAll(":scope > .status-entry:not([hidden])")];
      const [entry] = entries;
      const bar = entry?.querySelector("progress");
      const value = bar?.hasAttribute("value") ? bar.value : null;
      const current = {
        entries: entries.length, channel: entry?.dataset.statusId,
        copy: entry?.querySelector(".status-entry-copy")?.textContent,
        bars: entry?.querySelectorAll("progress").length,
        actions: entry?.querySelectorAll("#cancel-import").length,
        folded: Boolean(host.querySelector('[data-status-id="overflow"]')),
        value, success: Boolean(entry?.classList.contains("status-success")),
        picture: Boolean(state.acceptedPresentation?.longEdge
          && state.acceptedPresentation.sessionId === state.session?.session_id),
      };
      if (current.channel === "import" || watch.samples.length) watch.samples.push(current);
      if (current.channel === "import" && current.success) {
        watch.done = true;
        observer.disconnect();
      }
    };
    const observer = new MutationObserver(sample);
    observer.observe(host, { attributes: true, childList: true, subtree: true });
    void openDesktopSelection({ kind: "source", ...grant }).catch(error => {
      watch.error = error.message;
    });
  }, raw);

  const waitForBar = async (above) => {
    const handle = await page.waitForFunction((minimum) => {
      const watch = window.__rawStatusCheck;
      if (watch.error) throw Error(watch.error);
      return watch.samples.at(-1)?.value > minimum ? watch.samples.at(-1).value : false;
    }, above, { timeout: 15000 });
    return handle.jsonValue();
  };
  const dock = page.locator("#viewer-status-dock");
  const first = await waitForBar(0);
  const observedValue = () => page.evaluate(() => window.__rawStatusCheck.samples.at(-1)?.value);
  const cropWhileOpening = async () => {
    const value = await observedValue();
    if (value == null) return null;
    const png = await dock.screenshot({ scale: "css" });
    return await observedValue() == null ? null : { png, value };
  };
  const earlyCrop = await cropWhileOpening();
  await waitForBar(first + 3);
  let laterCrop;
  for (let attempt = 0; attempt < 12; attempt++) {
    const crop = await cropWhileOpening();
    if (!crop) break;
    laterCrop = crop;
    if (crop.value >= first + 20) break;
    await page.waitForTimeout(100);
  }
  await page.waitForFunction(() => window.__rawStatusCheck.done, null, { timeout: 30000 });
  const samples = await page.evaluate(() => window.__rawStatusCheck.samples);
  const work = samples.filter(sample => !sample.success);
  assert(work.length > 2 && work.every(sample => sample.entries === 1 && sample.channel === "import"
    && sample.bars <= 1 && sample.actions === 1 && !sample.folded), "A RAW open displayed duplicated or missing activity.");
  assert(work.some(sample => sample.copy.includes("Drawing the photo")), "RAW opening did not keep the drawing stage on the same line.");
  const values = work.map(sample => sample.value).filter(value => value !== null);
  assert(values.length > 2 && values.at(-1) > values[0] && values.every((value, i) =>
    value < 100 && (!i || value >= values[i - 1])), "RAW progress did not advance monotonically below 100%.");
  assert(samples.at(-1).picture && samples.at(-1).bars === 0, "RAW opening finished before a picture or left its bar behind.");
  assert(earlyCrop && laterCrop && laterCrop.value > earlyCrop.value, "Could not capture two distinct in-progress status crops.");
  await page.waitForFunction(async () => (await desktop.getPreferences()).openStageTimings?.raw?.decode?.length);
  await page.evaluate(async () => {
    const preferences = await desktop.getPreferences();
    delete preferences.openStageTimings;
    await desktop.setPreferences(preferences);
  });
  const preferencesFile = path.join(path.dirname(process.env.HDR_FINISHER_APP_DATA_DIR), "application-preferences.json");
  const saved = JSON.parse(await fs.readFile(preferencesFile, "utf8"));
  assert(saved.openStageTimings?.raw?.decode?.length > 0, "Saving ordinary settings lost the learned RAW timings.");
  await Promise.all([
    fs.writeFile(path.join(screenshotFolder, "raw-open-1.png"), earlyCrop.png),
    fs.writeFile(path.join(screenshotFolder, "raw-open-2.png"), laterCrop.png),
  ]);
  console.log(`RAW status: one activity throughout, ${values[0].toFixed(1)}% → ${values.at(-1).toFixed(1)}% before first picture.`);
}

(async () => {
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  try {
    await page.goto(baseUrl, { waitUntil: "networkidle" });

    const startup = await page.evaluate(() => ({
      dockVisible: getComputedStyle(document.getElementById("viewer-status-dock")).visibility === "visible",
      dockLive: document.getElementById("viewer-status-dock").hasAttribute("aria-live"),
      ready: document.querySelector('[data-status-id="application"]')?.textContent,
    }));
    assert(startup.dockVisible, "The status bar must remain visible with no image loaded.");
    assert(!startup.dockLive, "The status bar container must not duplicate live-region announcements.");
    assert(startup.ready === "Ready", "The empty workspace should expose a Ready status entry.");

    await page.evaluate(() => {
      HDRStatus.post({ id: "save-test", severity: "progress", message: "Saving…", progress: 25 });
      HDRStatus.post({ id: "export-test", severity: "progress", message: "Exporting…", progress: "indeterminate" });
      HDRStatus.update("save-test", { message: "Saving revision 2…", progress: 60 });
    });
    assert(await page.locator('[data-status-id="save-test"]').count() === 1, "Updating a channel must replace its entry.");
    assert(await page.locator("#application-status-entries > .status-entry:visible").count() === 1, "Only one activity may be visible.");
    assert(await page.locator('[data-status-id="overflow"]').textContent() === "+1", "The other activity should be counted.");
    assert(await page.locator('[data-status-id="overflow"]').evaluate((marker) => HDRTooltips.textFor(marker)) === "Exporting…", "Hover should name the other activity.");
    assert(await page.locator('[data-status-id="save-test"] progress').count() === 0, "The progress bar should not flash for quick work.");
    await page.locator('[data-status-id="save-test"] progress').waitFor();
    assert((await page.locator('[data-status-id="save-test"] progress').getAttribute("value")) === "60", "Determinate progress did not update.");
    assert(await page.locator('[data-status-id="application"]').count() === 0, "Ready must yield the single fixed row to active status.");
    const fixedRow = await page.evaluate(() => {
      const dock = document.getElementById("viewer-status-dock").getBoundingClientRect();
      return [...document.querySelectorAll("#application-status-entries > .status-entry:not([hidden])")].every((entry) => {
        const rect = entry.getBoundingClientRect();
        return rect.top >= dock.top - 1 && rect.bottom <= dock.bottom + 1;
      });
    });
    assert(fixedRow, "Status entries escaped into a second row below the fixed bar.");
    await page.evaluate(() => {
      HDRStatus.clear("save-test");
      HDRStatus.clear("export-test");
    });
    assert((await page.locator('[data-status-id="application"]').textContent()) === "Ready", "Ready did not return when the fixed bar became idle.");
    await page.evaluate(() => setIndeterminatePreviewMessage("Preparing test view…"));
    assert(await page.locator("#preview-status").count() === 1, "Preview progress did not use the fixed status row.");
    assert(await page.locator("#viewer-status-dock .status-entry").count() === 1, "Preview progress created a second status row.");
    await page.evaluate(() => hidePreviewMessage());
    assert((await page.locator('[data-status-id="application"]').textContent()) === "Ready", "Preview completion did not restore the idle status.");

    const result = await page.evaluate(async () => {
      const host = document.createElement("div");
      host.id = "status-manager-test-host";
      document.body.append(host);
      const fallback = document.createElement('button');
      fallback.textContent = 'Status test focus target';
      document.body.append(fallback);
      const manager = HDRStatusManager.create(host, {
        successTimeoutMs: 220,
        focusFallback: () => fallback,
      });
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

      manager.post({ id: "retry", severity: "error", message: "Save failed" });
      await wait(300);
      const errorPersistent = Boolean(host.querySelector('[data-status-id="retry"][role="alert"]'));
      manager.post({ id: "retry", severity: "success", message: "Saved" });
      const replacedBySuccess = host.querySelectorAll('[data-status-id="retry"]').length === 1
        && host.querySelector('[data-status-id="retry"]')?.getAttribute("role") === "status";
      await wait(280);
      const retryDismissed = !host.querySelector('[data-status-id="retry"]');

      manager.post({ id: "hover", severity: "success", message: "Hover me" });
      const hover = host.querySelector('[data-status-id="hover"]');
      hover.dispatchEvent(new MouseEvent("mouseenter"));
      await wait(300);
      const hoverPaused = hover.isConnected;
      hover.dispatchEvent(new MouseEvent("mouseleave"));
      await wait(260);
      const hoverDismissed = !hover.isConnected;

      manager.post({ id: "focus", severity: "success", message: "Focus me" });
      const focused = host.querySelector('[data-status-id="focus"]');
      focused.focus();
      await wait(300);
      const focusPaused = focused.isConnected;
      fallback.focus();
      await wait(260);
      const focusDismissed = !focused.isConnected;

      window.__statusActionRan = false;
      manager.post({
        id: "action",
        severity: "attention",
        message: "Decision needed",
        action: { label: "Act", run: () => { window.__statusActionRan = true; } },
      });
      host.querySelector('[data-status-id="action"] button').click();
      const actionRan = window.__statusActionRan;

      manager.post({ id: "dismiss", severity: "error", message: "Dismiss me" });
      const dismiss = host.querySelector('[data-status-id="dismiss"] .status-entry-dismiss');
      dismiss.focus();
      dismiss.click();
      const dismissRemoved = !host.querySelector('[data-status-id="dismiss"]');
      const dismissFocusRestored = document.activeElement === fallback;
      host.remove();
      fallback.remove();
      return {
        errorPersistent, replacedBySuccess, retryDismissed,
        hoverPaused, hoverDismissed, focusPaused, focusDismissed,
        actionRan, dismissRemoved, dismissFocusRestored,
      };
    });

    for (const [name, passed] of Object.entries(result)) assert(passed, `Status manager lifecycle failed: ${name}`);
    const rawShots = process.argv.find((arg) => arg.startsWith("--raw-status-shots="));
    if (rawShots) await checkRawOpen(page, rawShots.slice("--raw-status-shots=".length));
    if (pageErrors.length) throw new Error(`Browser errors: ${pageErrors.join(" | ")}`);
    console.log("Status manager interaction checks passed.");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
