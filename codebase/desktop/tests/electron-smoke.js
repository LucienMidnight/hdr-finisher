const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { installOwnedLaunches, stopOwnedLaunches } = require("../../tests/owned-electron-launch.cjs");
installOwnedLaunches();
const { _electron: electron } = require("playwright");
const electronExecutable = require("electron");

async function presentedPreviewSnapshot(page) {
  await page.waitForFunction(() => [els.chromeProofImage, els.previewCanvas, els.previewImage].some((element) => {
    const rect = element.getBoundingClientRect();
    return getComputedStyle(element).display !== "none" && rect.width > 2 && rect.height > 2;
  }), null, { timeout: 30000 });
  return page.evaluate(() => {
    const element = [els.chromeProofImage, els.previewCanvas, els.previewImage].find((candidate) => {
      const rect = candidate.getBoundingClientRect();
      return getComputedStyle(candidate).display !== "none" && rect.width > 2 && rect.height > 2;
    });
    const rect = element.getBoundingClientRect();
    const sourceWidth = element instanceof HTMLCanvasElement ? element.width : element.naturalWidth;
    const sourceHeight = element instanceof HTMLCanvasElement ? element.height : element.naturalHeight;
    const canvas = document.createElement("canvas");
    canvas.width = sourceWidth;
    canvas.height = sourceHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(element, 0, 0, sourceWidth, sourceHeight);
    const sample = (x, y) => Array.from(context.getImageData(
      Math.round((sourceWidth - 1) * x), Math.round((sourceHeight - 1) * y), 1, 1,
    ).data.slice(0, 3));
    return {
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      corners: [sample(.08, .08), sample(.92, .08), sample(.92, .92), sample(.08, .92)],
    };
  });
}

function assertPresentedLike(actual, expected, label, colorTolerance = 35) {
  const dimensionTolerance = Math.max(3, Math.max(expected.width, expected.height) * .02);
  assert.ok(Math.abs(actual.width - expected.width) <= dimensionTolerance, `${label} width changed: ${JSON.stringify({ actual, expected })}`);
  assert.ok(Math.abs(actual.height - expected.height) <= dimensionTolerance, `${label} height changed: ${JSON.stringify({ actual, expected })}`);
  actual.corners.forEach((color, index) => {
    const distance = Math.max(...color.map((channel, channelIndex) => Math.abs(channel - expected.corners[index][channelIndex])));
    assert.ok(distance <= colorTolerance, `${label} corner ${index} changed orientation/color: ${JSON.stringify({ actual, expected, distance })}`);
  });
}

async function main() {
  const checkpoint = (label) => process.stdout.write(`[electron-smoke] ${label}\n`);
  const desktopDirectory = path.resolve(__dirname, "..");
  const codebase = path.resolve(desktopDirectory, "..");
  const packaged = process.argv.includes("--packaged");
  const sourceFixturePath = path.join(codebase, "tests", "fixtures", "sdr_gradient.png");
  const pathlessDropFixturePath = process.env.HDR_FINISHER_DROP_FIXTURE
    || path.join(codebase, "tests", "fixtures", "blender_linear_rec2020.exr");
  const pathlessDropName = path.basename(pathlessDropFixturePath);
  const outputDirectory = path.join(codebase, "output", "electron-smoke");
  fs.mkdirSync(outputDirectory, { recursive: true });
  // Native imports may write sidecars; keep the original fixtures read-only.
  const fixtureDirectory = fs.mkdtempSync(path.join(outputDirectory, "sources-"));
  const sourcePath = path.join(fixtureDirectory, path.basename(sourceFixturePath));
  const pathlessDropPath = path.join(fixtureDirectory, pathlessDropName);
  fs.copyFileSync(sourceFixturePath, sourcePath);
  fs.copyFileSync(pathlessDropFixturePath, pathlessDropPath);
  const projectPath = path.join(outputDirectory, "electron-smoke.hdrfinisher");
  const exportPath = path.join(outputDirectory, "electron-smoke.png");
  const userDataPath = fs.mkdtempSync(path.join(outputDirectory, "test-user-data-"));
  fs.writeFileSync(path.join(userDataPath, "application-preferences.json"), JSON.stringify({
    schemaVersion: 1,
    defaultReferenceWhiteNits: 203,
    renderingMode: "auto",
    folders: { projectSave: outputDirectory, projectImport: outputDirectory, fileSave: "", fileImport: "", presetSave: "" },
    shortcuts: {},
    shortcutPresets: {},
    updates: { checkAutomatically: false, dismissedVersion: "" },
  }));
  fs.rmSync(projectPath, { force: true });
  fs.rmSync(exportPath, { force: true });

  const defaultPackagedExecutable = process.platform === "darwin"
    ? path.join(codebase, "dist-electron", "mac-arm64", "HDR Finisher.app", "Contents", "MacOS", "HDR Finisher")
    : process.platform === "linux"
      ? path.join(codebase, "dist-electron", "linux-unpacked", "hdr-finisher")
      : path.join(codebase, "dist-electron", "win-unpacked", "HDR Finisher.exe");
  const packagedExecutable = process.env.HDR_FINISHER_PACKAGED_EXECUTABLE || defaultPackagedExecutable;
  const executablePath = packaged ? packagedExecutable : electronExecutable;
  // The smoke runner may execute inside a nested Windows/Linux sandbox where
  // Chromium's own process sandbox cannot initialize. This switch is confined
  // to test launches and is never applied by the packaged application itself.
  const launchArgs = process.platform === "darwin" ? [] : ["--no-sandbox"];
  if (!packaged) launchArgs.push(".");
  const testOzonePlatform = process.env.HDR_FINISHER_TEST_OZONE_PLATFORM;
  if (["x11", "wayland"].includes(testOzonePlatform)) launchArgs.push(`--ozone-platform=${testOzonePlatform}`);
  const diagnostics = [];
  let electronApp;
  let passed = false;
  try {
    electronApp = await electron.launch({
      executablePath,
      args: launchArgs,
      cwd: desktopDirectory,
      env: { ...process.env, HDR_FINISHER_TEST_MODE: "1", HDR_FINISHER_USER_DATA_DIR: userDataPath, HDR_FINISHER_DISABLE_GPU: "1" },
    });
    electronApp.process().stdout.on("data", (data) => diagnostics.push(`[main stdout] ${data}`));
    electronApp.process().stderr.on("data", (data) => diagnostics.push(`[main stderr] ${data}`));
    const observeWindow = (page) => {
      page.on("console", (message) => diagnostics.push(`[renderer ${message.type()}] ${message.text()}`));
      page.on("pageerror", (error) => diagnostics.push(`[renderer error] ${error.stack || error}`));
    };
    electronApp.windows().forEach(observeWindow);
    electronApp.on("window", observeWindow);
    // The startup splash opens first and closes once the app is ready, and the
    // hidden GPU delivery window is not the app either: wait for the main window.
    const isMainWindow = (page) => !page.isClosed() && /^https?:\/\/[^/]+\/(?:[?#].*)?$/.test(page.url());
    let window = electronApp.windows().find(isMainWindow);
    for (const deadline = Date.now() + 120000; !window; window = electronApp.windows().find(isMainWindow)) {
      if (Date.now() > deadline) throw new Error(`Main window did not open: ${electronApp.windows().map((page) => page.url()).join(", ")}`);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    // The Library owns the start screen; the shared import input is the ready signal.
    await window.waitForFunction(() => document.body?.dataset.ready === "true", null, { timeout: 60000 });
    checkpoint("window ready");
    // The editor opens once a picture is loaded; the Library covers it until then.
    await window.locator("#file-input").setInputFiles(sourcePath);
    await window.waitForFunction(() => document.querySelector("#session-name")?.textContent.includes("sdr_gradient.png"), null, { timeout: 120000 });
    await window.waitForFunction(() => document.body.dataset.workflow === "grade");
    checkpoint("editor ready");
    const nativeMacChrome = process.platform === "darwin";
    const selectMenuItem = async (menuLabel, itemLabel, customMenuLabel, selector) => {
      if (nativeMacChrome) {
        await electronApp.evaluate(({ Menu, BrowserWindow }, { menuLabel, itemLabel }) => {
          const item = Menu.getApplicationMenu()?.items.find((item) => item.label === menuLabel)
            ?.submenu?.items.find((item) => item.label === itemLabel);
          if (!item || !item.enabled) throw new Error(`Native menu item unavailable: ${menuLabel} > ${itemLabel}`);
          item.click(undefined, BrowserWindow.getAllWindows().find((win) => !win.webContents.getURL().includes("gpu-delivery.html")));
        }, { menuLabel, itemLabel });
      } else {
        await window.getByRole("button", { name: "Application menus", exact: true }).click();
        await window.locator(".window-menu-trigger").filter({ hasText: customMenuLabel }).hover();
        await window.locator(selector).click();
      }
    };
    if (nativeMacChrome) {
      assert.equal(await window.locator(".window-chrome").isVisible(), false);
      assert.equal(await window.locator(".window-menu-bar").isVisible(), false);
      assert.equal(await window.locator(".window-controls").isVisible(), false);
      const nativeWindow = await electronApp.evaluate(({ BrowserWindow, Menu }) => ({
        titleBarHeight: BrowserWindow.getAllWindows().find((win) => !win.webContents.getURL().includes("gpu-delivery.html")).getBounds().height - BrowserWindow.getAllWindows().find((win) => !win.webContents.getURL().includes("gpu-delivery.html")).getContentBounds().height,
        menus: Menu.getApplicationMenu().items.map((item) => item.label),
      }));
      // November 6 unified toolbar: inset traffic lights sit over the content
      // (titleBarStyle hiddenInset), and the toolbar leaves room for them. The
      // bounds/content difference varies while the window settles, so it is not checked.
      assert.equal(await window.locator(".product-lockup").evaluate((el) => getComputedStyle(el).paddingLeft), "74px", "macOS toolbar must leave room for the traffic lights");
      assert.ok(nativeWindow.menus.includes("File"));
      assert.ok(nativeWindow.menus.includes("Window"));
    }
    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((win) => !win.webContents.getURL().includes("gpu-delivery.html")).setSize(1100, 720));
    await window.waitForFunction(() => document.querySelector(".app-shell")?.classList.contains("compact-workspace"));
    const compactLayout = await window.evaluate(() => ({
      horizontalOverflow: document.documentElement.scrollWidth - window.innerWidth,
      sourceCollapsed: document.querySelector(".source-rail")?.classList.contains("collapsed"),
      gradeWidth: document.querySelector(".grade-rail")?.getBoundingClientRect().width,
      dockCollapsed: document.querySelector("#analysis-dock")?.classList.contains("collapsed"),
    }));
    assert.ok(compactLayout.horizontalOverflow <= 0);
    assert.equal(compactLayout.sourceCollapsed, true);
    assert.ok(compactLayout.gradeWidth >= 300);
    assert.equal(compactLayout.dockCollapsed, false);
    await window.locator("#source-rail-expand").click();
    const compactMetadataOverlay = await window.evaluate(() => {
      const source = document.querySelector(".source-rail")?.getBoundingClientRect();
      const viewer = document.querySelector(".viewer-panel")?.getBoundingClientRect();
      const grade = document.querySelector(".grade-rail")?.getBoundingClientRect();
      const toolbar = document.querySelector(".top-bar")?.getBoundingClientRect();
      return {
        sourceTop: source?.top,
        sourceBottom: source?.bottom,
        viewerTop: viewer?.top,
        gradeTop: grade?.top,
        expectedTop: toolbar?.bottom,
        viewportBottom: window.innerHeight,
      };
    });
    assert.ok(Math.abs(compactMetadataOverlay.sourceTop - compactMetadataOverlay.expectedTop) <= 0.5,
      `Compact Metadata overlay covered the Electron app toolbar: ${JSON.stringify(compactMetadataOverlay)}`);
    assert.ok(Math.abs(compactMetadataOverlay.sourceTop - compactMetadataOverlay.viewerTop) <= 0.5,
      `Compact Metadata overlay did not align with the viewer: ${JSON.stringify(compactMetadataOverlay)}`);
    assert.ok(Math.abs(compactMetadataOverlay.sourceTop - compactMetadataOverlay.gradeTop) <= 0.5,
      `Compact Metadata overlay did not align with the Control Panel: ${JSON.stringify(compactMetadataOverlay)}`);
    assert.ok(Math.abs(compactMetadataOverlay.sourceBottom - compactMetadataOverlay.viewportBottom) <= 0.5,
      `Compact Metadata overlay escaped the window bottom: ${JSON.stringify(compactMetadataOverlay)}`);
    await window.screenshot({ path: path.join(outputDirectory, "metadata-overlay-compact.png") });
    await window.keyboard.press("Escape");
    assert.equal(await window.title(), "HDR Finisher");
    const initialNativeTitle = await electronApp.evaluate(async ({ BrowserWindow }) => {
      const deadline = Date.now() + 30000;
      let title = "";
      while (Date.now() < deadline) {
        title = BrowserWindow.getAllWindows().find((win) => !win.webContents.getURL().includes("gpu-delivery.html"))?.getTitle() || "";
        if (title === "HDR Finisher") break;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      return title;
    });
    assert.equal(initialNativeTitle, "HDR Finisher");
    assert.equal(await window.locator(".window-chrome").isVisible(), false);
    assert.equal(await window.locator(".top-bar").isVisible(), true);
    if (!nativeMacChrome) {
      assert.equal(await window.getByRole("button", { name: "Application menus", exact: true }).isVisible(), true);
      for (const action of ["minimize", "toggle-maximize", "close"]) {
        const control = window.locator(`.top-bar .window-controls [data-window-action="${action}"]`);
        assert.equal(await control.isVisible(), true);
        const button = await control.boundingBox(), bar = await window.locator(".top-bar").boundingBox();
        assert.ok(button.x >= bar.x && button.y >= bar.y && button.x + button.width <= bar.x + bar.width && button.y + button.height <= bar.y + bar.height);
      }
    }
    const headerGeometry = await window.evaluate(() => ({
      // Each workflow panel has its own header; measure the one on screen.
      heights: [".rail-title-row", ".viewer-bar", ".control-title-row"].map((selector) => [...document.querySelectorAll(selector)]
        .find((element) => element.getClientRects().length)?.getBoundingClientRect().height),
      sourceCollapsed: document.querySelector(".source-rail")?.classList.contains("collapsed"),
      logoHeight: document.querySelector(".product-logo")?.getBoundingClientRect().height,
    }));
    assert.deepEqual(headerGeometry.heights.slice(1), [40, 40]);
    if (!headerGeometry.sourceCollapsed) assert.equal(headerGeometry.heights[0], 40);
    assert.ok(headerGeometry.logoHeight > 0);
    for (const [toggle, popover, screenshotName] of [
      ["#overlay-toggle", "#overlay-popover", "viewer-overlays-anchored.png"],
      ["#frame-toggle", "#frame-popover", "viewer-frame-anchored.png"],
    ]) {
      await window.locator(toggle).click();
      const anchorGeometry = await window.evaluate(([toggleSelector, popoverSelector]) => {
        const button = document.querySelector(toggleSelector)?.getBoundingClientRect();
        const panel = document.querySelector(popoverSelector)?.getBoundingClientRect();
        return {
          gap: panel?.top - button?.bottom,
          rightError: Math.abs(panel?.right - button?.right),
        };
      }, [toggle, popover]);
      assert.ok(Math.abs(anchorGeometry.gap - 6) <= 0.5, `Viewer popover was detached from its button: ${JSON.stringify(anchorGeometry)}`);
      assert.ok(anchorGeometry.rightError <= 0.5, `Viewer popover did not align to its button: ${JSON.stringify(anchorGeometry)}`);
      await window.screenshot({ path: path.join(outputDirectory, screenshotName) });
      await window.keyboard.press("Escape");
    }
    // The header keeps Autosave and Recent projects; the other project and app
    // commands move into the window menu.
    assert.equal(await window.locator(".top-actions #grade-autosave").count(), 1);
    assert.equal(await window.locator(".top-actions :is(#project-open, #project-save, #settings-open, #help-open)").count(), 0);
    for (const [width, height] of [[1280, 720], [1366, 768], [1440, 900], [1600, 900], [1920, 1080]]) {
      // The OS may clamp or adjust the size later (macOS CI's small screen); poll until
      // the page matches the window's current content size (a fixed pause raced on CI).
      const mainContentSize = () => electronApp.evaluate(({ BrowserWindow }) => {
        const bounds = BrowserWindow.getAllWindows().find((item) => !item.webContents.getURL().includes("gpu-delivery.html")).getContentBounds();
        return [bounds.width, bounds.height];
      });
      await electronApp.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows().find((item) => !item.webContents.getURL().includes("gpu-delivery.html")).setSize(...size), [width, height]);
      for (const deadline = Date.now() + 10000; ;) {
        const [content, page] = await Promise.all([mainContentSize(), window.evaluate(() => [window.innerWidth, window.innerHeight])]);
        if (Math.abs(content[0] - page[0]) <= 1 && Math.abs(content[1] - page[1]) <= 1) break;
        if (Date.now() > deadline) throw new Error(`Window resize did not settle at ${width}x${height}: content ${content}, page ${page}`);
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      // A layout at a size the OS would not give the window (macOS CI's virtual
      // screen) cannot be judged; record it and check the sizes it does reach.
      const reached = await mainContentSize();
      if (Math.abs(reached[0] - width) > 1 || Math.abs(reached[1] - height) > 1) {
        checkpoint(`layout ${width}x${height} skipped: window reached ${reached[0]}x${reached[1]}`);
        continue;
      }
      await window.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const layout = await window.evaluate(() => {
        // Measure the instance on screen; each workflow panel has its own header.
        const rect = (selector) => ([...document.querySelectorAll(selector)].find((element) => element.getClientRects().length)
          || document.querySelector(selector))?.getBoundingClientRect();
        const source = document.querySelector(".source-rail");
        const sourceHeader = rect(".source-rail .rail-title-row");
        const sourceCollapse = rect("#source-rail-expand");
        const viewer = rect(".viewer-panel");
        const viewerBar = rect(".viewer-bar");
        const viewerLane = rect(".viewer-lane");
        const viewerTools = rect(".viewer-tools");
        return {
          viewport: [window.innerWidth, window.innerHeight],
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          chromeHeight: rect(".window-chrome")?.height,
          centerHeaderHeight: rect(".viewer-bar")?.height,
          centerWidth: viewer?.width,
          viewerToolbarFits: Boolean(viewerBar && viewerTools
            && viewerTools.left >= viewerBar.left
            && viewerTools.right <= viewerBar.right
            && document.querySelector(".viewer-tools").scrollWidth <= document.querySelector(".viewer-tools").clientWidth),
          viewerToolbarSingleRow: Boolean(viewerBar && viewerLane && viewerTools
            && Math.abs(viewerBar.height - 40) <= 0.5
            && viewerLane.width > 0
            && Math.abs((viewerTools.top + viewerTools.height / 2) - (viewerLane.top + viewerLane.height / 2)) <= 0.5),
          viewerToolbarCentered: Boolean(viewerBar && viewerLane && viewerTools
            && Math.abs((viewerTools.left + viewerTools.width / 2) - (viewerLane.right + (viewerBar.right - viewerLane.right) / 2)) <= 0.75),
          persistentViewerMenus: ["#overlay-toggle", "#frame-toggle"].every((selector) => {
            const control = rect(selector);
            return control && control.width > 0 && control.left >= viewerBar.left && control.right <= viewerBar.right;
          }),
          metadataCollapseCentered: Boolean(sourceHeader && sourceCollapse
            && Math.abs((sourceCollapse.top + sourceCollapse.height / 2) - (sourceHeader.top + sourceHeader.height / 2)) <= 0.5
            && (source?.classList.contains("collapsed")
              ? Math.abs((sourceCollapse.left + sourceCollapse.width / 2) - (sourceHeader.left + sourceHeader.width / 2)) <= 0.5
              : Math.abs(sourceHeader.right - sourceCollapse.right - 12) <= 0.5)),
          rightHeaderHeight: rect(".control-title-row")?.height,
          leftHeaderHeight: source?.classList.contains("collapsed") ? null : rect(".rail-title-row")?.height,
          gradeBottom: rect(".grade-rail")?.bottom,
        };
      });
      assert.ok(layout.overflow <= 0, `Electron shell overflowed at ${width}x${height}: ${JSON.stringify(layout)}`);
      assert.equal(layout.chromeHeight, 0, `Custom chrome height changed at ${width}x${height}`);
      assert.equal(layout.viewerToolbarFits, true, `Viewer toolbar escaped beneath the Control Panel at ${width}x${height}: ${JSON.stringify(layout)}`);
      assert.equal(layout.viewerToolbarSingleRow, true, `Viewer toolbar changed rows at ${width}x${height}: ${JSON.stringify(layout)}`);
      assert.equal(layout.viewerToolbarCentered, true, `Viewer toolbar was not centered in the available header space at ${width}x${height}: ${JSON.stringify(layout)}`);
      assert.equal(layout.persistentViewerMenus, true, `Overlays or Preview disappeared at ${width}x${height}: ${JSON.stringify(layout)}`);
      assert.equal(layout.metadataCollapseCentered, true, `Metadata collapse control was not centered at ${width}x${height}: ${JSON.stringify(layout)}`);
      assert.equal(layout.centerHeaderHeight, 40, `Center header height changed at ${width}x${height}`);
      assert.equal(layout.rightHeaderHeight, 40, `Right header height changed at ${width}x${height}`);
      if (layout.leftHeaderHeight !== null) assert.equal(layout.leftHeaderHeight, 40, `Left header height changed at ${width}x${height}`);
      assert.ok(Math.abs(layout.gradeBottom - layout.viewport[1]) <= 1, `Right rail left a bottom shape/gap at ${width}x${height}: ${JSON.stringify(layout)}`);
    }
    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((win) => !win.webContents.getURL().includes("gpu-delivery.html")).setSize(1800, 900));
    await window.waitForFunction(() => !document.querySelector(".app-shell")?.classList.contains("compact-workspace"));
    await window.screenshot({ path: path.join(outputDirectory, "custom-shell-full.png") });
    await window.screenshot({ path: path.join(outputDirectory, "custom-shell-top.png"), clip: { x: 0, y: 0, width: 1800, height: 138 } });
    if (!nativeMacChrome) {
      await window.getByRole("button", { name: "Application menus", exact: true }).click();
      await window.locator(".window-menu-trigger").filter({ hasText: /^File$/ }).hover();
      await window.screenshot({ path: path.join(outputDirectory, "custom-shell-file-menu.png"), clip: { x: 0, y: 0, width: 520, height: 360 } });
      await window.keyboard.press("Escape");
    }
    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((win) => !win.webContents.getURL().includes("gpu-delivery.html")).setSize(1100, 720));
    await window.waitForFunction(() => document.querySelector(".app-shell")?.classList.contains("compact-workspace"));
    assert.equal(await window.evaluate(() => typeof window.require), "undefined");
    const environment = await window.evaluate(() => window.hdrFinisherDesktop.environment());
    assert.equal(environment.electronVersion, require("../package.json").devDependencies.electron);
    checkpoint(`Electron ${environment.electronVersion}`);
    assert.equal(environment.apiVersion, 2);
    assert.equal(environment.packaged, packaged);
    if (packaged) {
      const { backendCommand } = require("../lib/runtime");
      const resourcesPath = await electronApp.evaluate(() => process.resourcesPath);
      const { executable, cwd } = backendCommand({ isPackaged: true, resourcesPath });
      require("node:child_process").execFileSync(executable, ["--check-image-decoders"], {
        cwd, stdio: "inherit", windowsHide: true, timeout: 30000,
      });
    }
    assert.equal(typeof environment.sessionType, "string");
    assert.ok(["development", "deb", "flatpak", "standalone"].includes(environment.distributionChannel));
    assert.ok(environment.currentDisplay?.label);
    if (environment.platform === "linux") {
      if (testOzonePlatform === "x11") assert.equal(environment.nativeWayland, false);
      assert.equal(await window.locator("#hdr-presentation-warning").isVisible(), true);
      assert.match(await window.locator("#hdr-presentation-warning").textContent(), /Non-authoritative SDR preview/i);
    }
    const frontendSource = await window.evaluate(async () => {
      const sources = [...document.scripts].map((script) => script.src).filter(Boolean);
      return (await Promise.all(sources.map((source) => fetch(source).then((response) => response.text())))).join("\n");
    });
    assert.match(frontendSource, /Windows shell integrations and catalog applications/);
    assert.doesNotMatch(frontendSource, /That dropped file type is not supported by HDR Finisher/);

    await selectMenuItem("Edit", "Settings…", "File", "#settings-open");
    await window.locator("#settings-dialog").waitFor({ state: "visible" });
    assert.equal(await window.locator(".top-actions #hdr-reference-white").count(), 0);
    await window.locator("#hdr-reference-white").selectOption("100");
    await window.waitForFunction(async () => (await window.hdrFinisherDesktop.getPreferences()).defaultReferenceWhiteNits === 100);
    await window.waitForFunction(() => !els.hdrReferenceWhite.disabled && projectReferenceWhiteNits() === 100);
    await window.locator("#hdr-reference-white").selectOption("203");
    await window.waitForFunction(async () => (await window.hdrFinisherDesktop.getPreferences()).defaultReferenceWhiteNits === 203);
    await window.waitForFunction(() => !els.hdrReferenceWhite.disabled && projectReferenceWhiteNits() === 203);
    assert.ok(await window.locator(".shortcut-row").count() > 100, "settings should expose application and continuous-control commands");
    await window.locator('[data-settings-tab="locations"]').click();
    const defaultPresetDirectory = await window.evaluate(() => window.hdrFinisherDesktop.getDefaultPresetDirectory());
    assert.equal(await window.locator("#settings-folder-presetSave").inputValue(), defaultPresetDirectory);
    assert.equal(fs.existsSync(path.join(defaultPresetDirectory, "Keyboard Shortcuts")), true);
    assert.equal(fs.existsSync(path.join(defaultPresetDirectory, "Grading")), true);
    await window.locator('[data-settings-tab="shortcuts"]').click();
    assert.equal(await window.locator(".shortcut-hardware-note strong").count(), 0);
    assert.match(await window.locator(".shortcut-hardware-note").textContent(), process.platform === "darwin" ? /⌃.*10× finer.*⇧.*snap/i : /Ctrl.*10× finer.*Shift.*snap/i);
    const analysisShortcut = window.locator(".shortcut-row").filter({ hasText: "Toggle analysis panel" }).first();
    assert.equal(await analysisShortcut.locator(".shortcut-record").textContent(), "Not assigned");
    const screenshotShortcutPrevented = await window.evaluate(() => {
      const event = new KeyboardEvent("keydown", {
        key: "4",
        code: "Digit4",
        metaKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    });
    assert.equal(screenshotShortcutPrevented, false, "macOS screenshot shortcuts should pass through untouched");
    await window.locator("#shortcut-search").fill("hdr.exposure");
    const exposureIncrease = window.locator(".shortcut-row").filter({ hasText: "Increase Exposure" }).first();
    await exposureIncrease.locator(".shortcut-record").click();
    await window.keyboard.press("i");
    const savedPreferences = await window.evaluate(() => window.hdrFinisherDesktop.getPreferences());
    assert.equal(savedPreferences.shortcuts["control:hdr.exposure:increase"], "I");
    await window.locator("#settings-close").click();
    for (const modifier of ["Control", "Meta", "Alt", "Shift"]) {
      await window.keyboard.press(modifier);
      assert.equal(await window.locator("#directory-browser").getAttribute("open"), null, `${modifier} alone must not open Import`);
    }
    const shortcutModifierContract = await window.evaluate((platform) => {
      const dispatch = (options) => {
        const event = new KeyboardEvent("keydown", { key: ",", code: "Comma", bubbles: true, cancelable: true, ...options });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      };
      return platform === "darwin"
        ? { primary: dispatch({ metaKey: true }), nonPrimary: dispatch({ ctrlKey: true }) }
        : { primary: dispatch({ ctrlKey: true }), nonPrimary: dispatch({ metaKey: true }) };
    }, environment.platform);
    assert.equal(shortcutModifierContract.primary, true, "the platform primary modifier should activate Mod shortcuts");
    assert.equal(shortcutModifierContract.nonPrimary, false, "the non-primary OS modifier must not impersonate Mod");
    await window.locator("#settings-dialog").waitFor({ state: "visible" });
    await window.locator("#settings-close").click();

    await selectMenuItem("Help", "HDR Finisher help", "Help", "#help-open");
    await window.locator("#help-document h1").waitFor({ state: "visible" });
    assert.equal(await window.locator("#help-document h1").textContent(), "Five-Minute Quick Start");
    await window.locator("#help-search").fill("reference white");
    await window.waitForFunction(() => document.querySelector("#help-document h1")?.textContent.includes("result"));
    assert.ok(await window.locator(".help-search-result").count() > 0);
    await window.locator("#help-close").click();

    const backendOrigin = new URL(window.url()).origin;
    const unauthorized = await fetch(`${backendOrigin}/api/capabilities`);
    assert.equal(unauthorized.status, 401);
    assert.equal(await window.evaluate(() => fetch("/api/capabilities").then((response) => response.status)), 200);
    const capabilities = await window.evaluate(() => fetch("/api/capabilities").then((response) => response.json()));
    if (packaged) {
      const capabilityMap = capabilities.capabilities;
      for (const key of ["avif_encoder", "avif_decoder", "avif_gain_map_tool", "ultrahdr_encoder", "ultrahdr_decoder"]) {
        assert.equal(capabilityMap[key]?.status, "available", `${key} should be bundled in the macOS package`);
      }
    }

    // The export summary updates after the control; let it settle before comparing.
    await window.waitForFunction(() => document.querySelector("#export-reference-white")?.textContent.includes("203 nits"), null, { timeout: 10000 }).catch(() => {});
    const referenceWhiteContract = await window.evaluate(() => ({
      selected: document.querySelector("#hdr-reference-white")?.value,
      bandAnchor: document.querySelector("#false-color-band-anchor")?.value,
      ceiling: document.querySelector("#false-color-ceiling")?.value,
      preflight: document.querySelector("#export-reference-white")?.textContent,
    }));
    assert.deepEqual(referenceWhiteContract, {
      selected: "203",
      bandAnchor: "project",
      ceiling: "1000",
      preflight: "HDR reference white: 203 nits",
    });

    // Start the import coverage from a fresh renderer with no picture open.
    await window.reload({ waitUntil: "domcontentloaded" });
    await window.waitForFunction(() => document.body?.dataset.ready === "true", null, { timeout: 60000 });
    await window.locator("#file-input").setInputFiles(sourcePath);
    await window.evaluate(({ base64, name }) => {
      const binary = atob(base64);
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      window.__electronSmokeSourceFile = new File([bytes], name, { type: "image/png" });
    }, { base64: fs.readFileSync(sourcePath).toString("base64"), name: path.basename(sourcePath) });
    await window.waitForFunction(() => document.querySelector("#session-name")?.textContent.includes("sdr_gradient.png"));
    checkpoint("uploaded source ready");
    const initialSessionId = await window.evaluate(() => state.session.session_id);
    await window.evaluate(() => {
      const transfer = new DataTransfer();
      transfer.items.add(window.__electronSmokeSourceFile);
      document.querySelector(".rail-title-row").dispatchEvent(new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
      }));
    });
    await window.waitForFunction((previousId) => state.session?.session_id !== previousId, initialSessionId);
    checkpoint("filesystem drop ready");

    // Geometry assertions need a clean edit-command queue. The preceding
    // upload/drop coverage intentionally replaces an active session and is a
    // separate desktop-import contract.
    await window.reload({ waitUntil: "domcontentloaded" });
    await window.waitForFunction(() => document.body?.dataset.ready === "true", null, { timeout: 60000 });
    await window.locator("#file-input").setInputFiles(sourcePath);
    await window.waitForFunction(() => document.querySelector("#session-name")?.textContent.includes("sdr_gradient.png"));
    const beforeRotation = await presentedPreviewSnapshot(window);
    checkpoint("rotation baseline captured");
    const rotationBaselineState = await window.evaluate(() => ({
      src: activePreviewElement() instanceof HTMLImageElement ? activePreviewElement().currentSrc : "canvas",
      generation: { ...state.previewGeneration },
    }));
    await window.evaluate(() => {
      els.rotateToolToggle.click();
      els.rotateRight.click();
    });
    await window.waitForTimeout(250);
    const duringRotation = await window.evaluate(() => {
      const preview = activePreviewElement();
      const rect = preview.getBoundingClientRect();
      return {
        rotation: state.adjustments.shared.geometry.rotation,
        transform: preview.style.getPropertyValue("--interactive-rotate-angle"),
        src: preview instanceof HTMLImageElement ? preview.currentSrc : "canvas",
        generation: { ...state.previewGeneration },
        width: rect.width,
        height: rect.height,
        draftOpen: Boolean(state.rotateDraftGeometry),
      };
    });
    checkpoint("rotation draft captured");
    assert.ok(
      Math.abs((duringRotation.width / duringRotation.height) - (beforeRotation.height / beforeRotation.width)) < .02,
      `Interactive clockwise rotation did not swap the presented aspect: ${JSON.stringify({ beforeRotation, duringRotation })}`,
    );
    assert.equal(duringRotation.rotation, 90);
    assert.equal(duringRotation.transform, "90deg");
    assert.equal(duringRotation.src, rotationBaselineState.src, "Rotate must not replace the preview while its draft is open");
    assert.deepEqual(duringRotation.generation, rotationBaselineState.generation, "Rotate must not schedule a settled preview before Apply");
    assert.equal(duringRotation.draftOpen, true);
    const rotateToCropCancel = await window.evaluate(() => {
      els.cropToolToggle.click();
      return {
        rotation: state.adjustments.shared.geometry.rotation,
        transform: activePreviewElement().style.getPropertyValue("--interactive-rotate-angle"),
        rotateDraftOpen: Boolean(state.rotateDraftGeometry),
        cropMode: state.cropMode,
        geometryTool: state.geometryTool,
      };
    });
    assert.deepEqual(rotateToCropCancel, {
      rotation: 0,
      transform: "",
      rotateDraftOpen: false,
      cropMode: true,
      geometryTool: "crop",
    }, "Leaving Rotate for Crop must cancel the draft");
    const cancelledRotation = await presentedPreviewSnapshot(window);
    assertPresentedLike(cancelledRotation, beforeRotation, "Cancelled Rotate -> Crop frame");
    checkpoint("rotate to crop cancellation ready");

    await window.evaluate(() => {
      closeCropMode(false);
      els.rotateToolToggle.click();
      els.rotateRight.click();
      els.rotateApply.click();
    });
    const appliedRotation = await window.evaluate(() => ({
      rotation: state.adjustments.shared.geometry.rotation,
      transform: activePreviewElement().style.getPropertyValue("--interactive-rotate-angle"),
      draftOpen: Boolean(state.rotateDraftGeometry),
      handoff: state.geometryTransformHandoffSignature,
    }));
    assert.equal(appliedRotation.rotation, 90);
    assert.equal(appliedRotation.transform, "90deg", "Apply must retain the visual draft until the committed frame presents");
    assert.equal(appliedRotation.draftOpen, false);
    assert.ok(appliedRotation.handoff, "Apply must track the committed preview handoff");
    await window.waitForFunction(() => state.geometryTransformHandoffSignature === null, null, { timeout: 30000 });
    const settledRotationPixels = await presentedPreviewSnapshot(window);
    checkpoint("rotation settled captured");
    const expectedClockwise = {
      width: settledRotationPixels.width,
      height: settledRotationPixels.height,
      corners: [beforeRotation.corners[3], beforeRotation.corners[0], beforeRotation.corners[1], beforeRotation.corners[2]],
    };
    assertPresentedLike(settledRotationPixels, expectedClockwise, "Applied clockwise rotation", 100);
    checkpoint("rotation apply ready");

    // Use a clean renderer/session for the slider case. The first case ends
    // deliberately inside Crop so its settled pixels can be observed without
    // a later UI action becoming part of the handoff assertion.
    await window.reload({ waitUntil: "domcontentloaded" });
    await window.waitForFunction(() => document.body?.dataset.ready === "true", null, { timeout: 60000 });
    await window.locator("#file-input").setInputFiles(sourcePath);
    await window.waitForFunction(() => document.querySelector("#session-name")?.textContent.includes("sdr_gradient.png"));
    // Session metadata becomes visible before the first preview frame is
    // necessarily presented on slower Windows runners. Capture a presented
    // frame before comparing preview identity across the straighten gesture.
    await presentedPreviewSnapshot(window);

    const straightenBaseline = await window.evaluate(() => ({
      src: activePreviewElement() instanceof HTMLImageElement ? activePreviewElement().currentSrc : "canvas",
      generation: { ...state.previewGeneration },
    }));
    await window.evaluate(() => {
      els.rotateToolToggle.click();
      beginStraightenGesture();
      updateStraightenInteractive(11.7);
      updateStraightenInteractive(18.4);
    });
    await window.waitForTimeout(250);
    const straightenDuring = await window.evaluate(() => ({
      angle: state.adjustments.shared.geometry.straighten_angle,
      transform: activePreviewElement().style.getPropertyValue("--interactive-straighten-angle"),
      src: activePreviewElement() instanceof HTMLImageElement ? activePreviewElement().currentSrc : "canvas",
      generation: { ...state.previewGeneration },
      gestureActive: state.straightenGestureActive,
      draftOpen: Boolean(state.rotateDraftGeometry),
    }));
    checkpoint("straighten draft captured");
    assert.equal(straightenDuring.angle, 18.4);
    assert.equal(straightenDuring.transform, "-18.4deg");
    assert.equal(straightenDuring.src, straightenBaseline.src, "Pausing the held slider must not replace the preview");
    assert.deepEqual(straightenDuring.generation, straightenBaseline.generation, "The slider must not schedule a preview before Apply");
    assert.equal(straightenDuring.gestureActive, true);
    assert.equal(straightenDuring.draftOpen, true);
    await window.evaluate(() => finishStraightenGesture());
    await window.waitForTimeout(250);
    const straightenReleased = await window.evaluate(() => ({
      angle: state.adjustments.shared.geometry.straighten_angle,
      transform: activePreviewElement().style.getPropertyValue("--interactive-straighten-angle"),
      src: activePreviewElement() instanceof HTMLImageElement ? activePreviewElement().currentSrc : "canvas",
      generation: { ...state.previewGeneration },
      draftOpen: Boolean(state.rotateDraftGeometry),
    }));
    assert.deepEqual(straightenReleased, {
      angle: 18.4,
      transform: "-18.4deg",
      src: straightenBaseline.src,
      generation: straightenBaseline.generation,
      draftOpen: true,
    }, "Releasing the slider must leave the unchanged visual draft open");
    const straightenToCropCancel = await window.evaluate(() => {
      els.cropToolToggle.click();
      return {
        angle: state.adjustments.shared.geometry.straighten_angle,
        transform: activePreviewElement().style.getPropertyValue("--interactive-straighten-angle"),
        cropMode: state.cropMode,
        draftOpen: Boolean(state.rotateDraftGeometry),
      };
    });
    assert.deepEqual(straightenToCropCancel, { angle: 0, transform: "", cropMode: true, draftOpen: false });
    await window.evaluate(() => {
      closeCropMode(false);
      els.rotateToolToggle.click();
      beginStraightenGesture();
      updateStraightenInteractive(18.4);
      finishStraightenGesture();
      els.rotateApply.click();
    });
    const straightenApplied = await window.evaluate(() => ({
      angle: state.adjustments.shared.geometry.straighten_angle,
      transform: activePreviewElement().style.getPropertyValue("--interactive-straighten-angle"),
      draftOpen: Boolean(state.rotateDraftGeometry),
      handoff: state.geometryTransformHandoffSignature,
    }));
    assert.equal(straightenApplied.angle, 18.4);
    assert.equal(straightenApplied.transform, "-18.4deg");
    assert.equal(straightenApplied.draftOpen, false);
    assert.ok(straightenApplied.handoff, "Straighten must commit only when Apply is pressed");
    await window.waitForFunction(() => state.geometryTransformHandoffSignature === null, null, { timeout: 30000 });
    checkpoint("straighten slider cancellation ready");
    await window.reload({ waitUntil: "domcontentloaded" });
    await window.waitForFunction(() => document.body?.dataset.ready === "true", null, { timeout: 60000 });

    await window.locator("#file-input").setInputFiles(pathlessDropPath);
    await window.evaluate(async () => {
      const selected = document.querySelector("#file-input").files[0];
      const pathlessFile = new File([await selected.arrayBuffer()], selected.name, { type: selected.type });
      const transfer = new DataTransfer();
      transfer.items.add(pathlessFile);
      document.querySelector(".rail-title-row").dispatchEvent(new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
      }));
    });
    await window.waitForFunction(
      (expectedName) => document.querySelector("#session-name")?.textContent.includes(expectedName),
      pathlessDropName,
      { timeout: 120000 },
    );
    checkpoint("pathless drop ready");
    const droppedExrMetadata = await window.evaluate(() => ({
      source: state.session.source,
      metadata: state.session.metadata,
    }));
    await window.evaluate(() => ejectCurrentSession());
    await window.waitForFunction(() => !state.session);

    await electronApp.evaluate(({ dialog }, selectedPath) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [selectedPath] });
    }, pathlessDropPath);
    await window.evaluate(async () => {
      const selection = await window.hdrFinisherDesktop.openSource();
      await openDesktopSelection({ kind: "source", ...selection });
    });
    checkpoint("staged desktop open returned");
    await window.waitForFunction(
      (expectedName) => document.querySelector("#session-name")?.textContent.includes(expectedName),
      pathlessDropName,
      { timeout: 30000 },
    );
    checkpoint("staged desktop session visible");
    const importedExrMetadata = await window.evaluate(() => ({
      source: state.session.source,
      metadata: state.session.metadata,
    }));
    assert.equal(importedExrMetadata.source.suffix, ".exr");
    // Phase timings are deliberately per-run telemetry; the staged desktop
    // path should otherwise produce the same source and interpretation data.
    if (droppedExrMetadata.metadata?.extra) delete droppedExrMetadata.metadata.extra.import_timings_ms;
    if (importedExrMetadata.metadata?.extra) delete importedExrMetadata.metadata.extra.import_timings_ms;
    if (droppedExrMetadata.metadata?.extra) delete droppedExrMetadata.metadata.extra.analysis_timings_ms;
    if (importedExrMetadata.metadata?.extra) delete importedExrMetadata.metadata.extra.analysis_timings_ms;
    assert.deepEqual(importedExrMetadata, droppedExrMetadata);
    checkpoint("staged desktop metadata verified");
    // Packaged portable builds keep presets beside the executable. Use this
    // run's disposable library so earlier smoke runs cannot prompt to replace.
    await window.evaluate(async (directory) => {
      const preferences = await window.hdrFinisherDesktop.getPreferences();
      preferences.folders.presetSave = directory;
      await window.hdrFinisherDesktop.setPreferences(preferences);
    }, path.join(userDataPath, "smoke-presets"));
    const exposureBeforeShortcut = await window.locator("#hdr-exposure").inputValue();
    await window.keyboard.press("i");
    await window.waitForFunction(
      (previous) => Math.abs(Number(document.querySelector("#hdr-exposure")?.value) - (Number(previous) + 0.05)) < 1e-8,
      exposureBeforeShortcut,
    );
    await window.keyboard.press("Control+i");
    const exposureAfterShortcuts = Number(exposureBeforeShortcut) + 0.055;
    await window.waitForFunction(
      (expected) => Math.abs(Number(document.querySelector("#hdr-exposure")?.value) - expected) < 1e-8,
      exposureAfterShortcuts,
    );
    assert.equal(await window.locator("#grade-modified-summary").textContent(), "");
    assert.equal(await window.locator('[data-modified-count="hdr-tone"]').textContent(), "");
    assert.ok((await window.locator('[data-group="hdr-tone"]').getAttribute("class")).includes("modified"));
    assert.equal(await window.locator('[data-group="hdr-tone"] .group-reset').isVisible(), true);
    await window.locator('[data-group="hdr-tone"] .group-preset').click();
    await window.locator("#group-preset-dialog").waitFor({ state: "visible" });
    await window.locator("#group-preset-name").fill("Smoke Tone Match");
    await window.locator("#group-preset-save").click();
    const savedToneRow = window.locator(".group-preset-row").filter({ hasText: "Smoke Tone Match" });
    await savedToneRow.waitFor({ state: "visible" });
    assert.equal(await savedToneRow.getByRole("button", { name: "Delete" }).isVisible(), true);
    const savedTonePresets = await window.evaluate(() => window.hdrFinisherDesktop.listGradingPresets("hdr-tone"));
    assert.equal(savedTonePresets.length, 1);
    assert.equal(savedTonePresets[0].recipeVersion, 1);
    assert.equal(savedTonePresets[0].values["hdr.exposure"], exposureAfterShortcuts);
    await window.locator("#group-preset-close").click();
    await window.evaluate(() => {
      commitAdjustmentValue("hdr.exposure", 1.25);
      commitAdjustmentValue("hdr.saturation", 0.4);
    });
    await window.locator('[data-group="hdr-tone"] .group-preset').click();
    await window.locator(".group-preset-row").filter({ hasText: "Smoke Tone Match" }).getByRole("button", { name: "Apply" }).click();
    // Apply reads the preset through the backend before it sets values.
    await window.waitForFunction(
      (expected) => Math.abs(Number(document.querySelector("#hdr-exposure")?.value) - expected) < 1e-8,
      exposureAfterShortcuts,
      { timeout: 10000 },
    ).catch(() => {});
    assert.equal(Number(await window.locator("#hdr-exposure").inputValue()), exposureAfterShortcuts);
    assert.equal(Number(await window.locator("#hdr-saturation").inputValue()), 0.4, "a Tone preset must not alter Color controls");
    assert.equal(await window.locator("#film-reference-model").count(), 0);
    await window.locator('[data-group="film-look"] .group-preset').click();
    const filmPresetCount = await window.evaluate(() => FILM_LOOK_PRESETS.length);
    await window.waitForFunction(count => document.querySelectorAll(".group-preset-row.built-in").length === count, filmPresetCount);
    assert.equal(await window.locator(".group-preset-row.built-in").count(), filmPresetCount);
    assert.equal(await window.locator(".group-preset-row.built-in").getByRole("button", { name: "Delete" }).count(), 0);
    const cleanCinemaRow = window.locator(".group-preset-row.built-in").filter({ hasText: "Clean Cinema" });
    assert.match(await cleanCinemaRow.textContent(), /Clean 35mm cinema print with fine grain\./);
    await cleanCinemaRow.getByRole("button", { name: "Apply" }).click();
    await window.waitForFunction(() => state.adjustments.hdr.film_look?.film_stock === "kodak_vision3_250d", null, { timeout: 10000 }).catch(() => {});
    const appliedFilmModel = await window.evaluate(() => state.adjustments.hdr.film_look);
    assert.equal(appliedFilmModel.film_stock, "kodak_vision3_250d");
    assert.equal(appliedFilmModel.print_paper, "kodak_2383");
    assert.deepEqual(Object.keys(appliedFilmModel).sort(), Object.keys(await window.evaluate(() => defaultFilmLook())).sort());

    // Keep the destination lookup pending while the filename is edited.
    // A packaged backend can answer more slowly than the filename input.
    let releaseProjectDirectory;
    const projectDirectoryGate = new Promise((resolve) => { releaseProjectDirectory = resolve; });
    await window.route("**/api/media-browser?*", async (route) => {
      if (new URL(route.request().url()).searchParams.get("mode") === "project_save") {
        await projectDirectoryGate;
      }
      await route.continue();
    });
    await window.evaluate(() => { saveProjectToPath({ saveAs: true }); });
    await window.locator("#directory-browser").waitFor({ state: "visible" });
    assert.equal(await window.locator("#directory-browser").getAttribute("data-mode"), "project_save");
    assert.equal(await window.locator("#directory-browser-filename").inputValue(), "blender_linear_rec2020.hdrfinisher");
    await window.locator("#directory-browser-filename").fill("electron-smoke.hdrfinisher");
    const saveDisabledWhileLoading = await window.locator("#directory-browser-select").isDisabled();
    releaseProjectDirectory();
    assert.equal(saveDisabledWhileLoading, true, "typing a filename must not enable Save before its folder is ready");
    await window.locator("#directory-browser-select").click();
    await window.locator("#directory-browser").waitFor({ state: "hidden" });
    await window.unroute("**/api/media-browser?*");
    checkpoint("project save returned");
    await window.waitForFunction(() => document.querySelector('[data-status-id="project-save"]')?.textContent.includes("Project saved"));
    checkpoint("project saved");
    assert.equal(fs.existsSync(projectPath), true);
    const savedProject = await window.evaluate(() => state.editDocument);
    assert.equal(savedProject.schema_version, 4);
    assert.equal(savedProject.hdr_reference_white_nits, 203);
    assert.equal(savedProject.global_adjustments.shared.false_color_band_anchor, "project");
    assert.equal(savedProject.global_adjustments.shared.false_color_ceiling_nits, 1000);
    assert.equal(Object.hasOwn(savedProject.global_adjustments.shared, "overlay_preset"), false);
    // The saved state reaches the native title asynchronously.
    const savedNativeTitle = await electronApp.evaluate(async ({ BrowserWindow }) => {
      const deadline = Date.now() + 10000;
      let title = "";
      while (Date.now() < deadline) {
        title = BrowserWindow.getAllWindows().find((win) => !win.webContents.getURL().includes("gpu-delivery.html"))?.getTitle() || "";
        if (title === "HDR Finisher") break;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      return title;
    });
    assert.equal(savedNativeTitle, "HDR Finisher");
    await selectMenuItem("File", "Open project…", "File", "#project-open");
    await window.locator("#directory-browser").waitFor({ state: "visible" });
    assert.equal(await window.locator("#directory-browser").getAttribute("data-mode"), "project_open");
    const savedProjectRow = window.locator(".directory-browser-entry.supported").filter({ hasText: "electron-smoke.hdrfinisher" });
    await savedProjectRow.waitFor({ state: "visible" });
    assert.equal(await savedProjectRow.count(), 1);
    await window.locator("#directory-browser-cancel").click();
    await window.locator("#directory-browser").waitFor({ state: "hidden" });

    await electronApp.evaluate(({ dialog }, selectedPath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: selectedPath });
    }, exportPath);
    await window.evaluate(async () => {
      const choice = document.querySelector("#export-format");
      choice.value = "sdr_png";
      choice.dispatchEvent(new Event("change", { bubbles: true }));
      await exportCurrentSession();
    });
    await window.waitForFunction(() => document.querySelector("#export-result-path")?.textContent.endsWith("electron-smoke.png"));
    checkpoint("export ready");
    assert.equal(fs.existsSync(exportPath), true);
    assert.ok(fs.statSync(exportPath).size > 0);

    await electronApp.evaluate(({ dialog }, selectedPath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: selectedPath });
    }, exportPath);
    // Save only supplies a path. The app asks about the file actually
    // occupying that path, including one replaced after the native dialog.
    const occupant = Buffer.from("Different file at the selected export path");
    fs.writeFileSync(exportPath, occupant);
    const prompt = window.getByRole("dialog", { name: "Overwrite file" });
    for (const choice of ["Cancel", "Overwrite"]) {
      await window.evaluate(() => {
        window.smokeExportFinished = false;
        void exportCurrentSession().then(() => { window.smokeExportFinished = true; });
      });
      await prompt.waitFor({ state: "visible", timeout: 15000 });
      assert.deepEqual(fs.readFileSync(exportPath), occupant);
      await prompt.getByRole("button", { name: choice, exact: true }).click();
      await window.waitForFunction(() => window.smokeExportFinished, null, { timeout: 30000 });
      const result = fs.readFileSync(exportPath);
      if (choice === "Cancel") assert.deepEqual(result, occupant);
      else assert.equal(result.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    }
    checkpoint("export overwrite and cancellation verified");

    await electronApp.evaluate(({ dialog }) => {
      dialog.showSaveDialog = async () => ({ canceled: true });
    });
    const beforeCancel = fs.readFileSync(exportPath);
    await window.evaluate(() => exportCurrentSession());
    assert.deepEqual(fs.readFileSync(exportPath), beforeCancel);

    const nativeTitle = await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((win) => !win.webContents.getURL().includes("gpu-delivery.html")).getTitle());
    process.stdout.write(JSON.stringify({ environment, projectPath, exportPath, title: nativeTitle, capabilities }) + "\n");
    passed = true;
  } catch (error) {
    for (const [index, page] of (electronApp?.windows() || []).entries()) {
      if (page.isClosed() || !/^https?:/.test(page.url())) continue;
      await page.screenshot({ path: path.join(outputDirectory, `failure-window-${index}.png`), timeout: 5000 }).catch(() => {});
      diagnostics.push(`[window ${index}] ${await page.locator("body").innerText().catch(() => "unavailable")}`);
    }
    throw error;
  } finally {
    fs.writeFileSync(path.join(outputDirectory, "diagnostics.log"), diagnostics.join("\n"));
    // Never let cleanup hang the job (a failed run can leave a prompt open).
    if (electronApp) {
      const bounded = (promise, ms) => {
        let timer;
        return Promise.race([promise.catch(() => {}), new Promise(resolve => { timer = setTimeout(resolve, ms); })])
          .finally(() => clearTimeout(timer));
      };
      if (process.platform === "darwin") {
        await bounded(electronApp.evaluate(({ app }) => app.quit()), 15000);
      }
      await bounded(electronApp.close(), 30000);
    }
    const cleanup = stopOwnedLaunches();
    if (cleanup?.survivors.length || cleanup?.notes.length) {
      passed = false;
      console.error(`[electron-smoke] Process cleanup failed: ${JSON.stringify(cleanup)}`);
    }
    const logs = path.join(userDataPath, "logs");
    if (fs.existsSync(logs)) fs.cpSync(logs, path.join(outputDirectory, "logs"), { recursive: true });
    fs.rmSync(fixtureDirectory, { recursive: true, force: true, maxRetries: 5 });
    if (passed) {
      fs.rmSync(userDataPath, { recursive: true, force: true, maxRetries: 5 });
    } else {
      console.error(`[electron-smoke] Retained profile: ${userDataPath}`);
      for (const name of ["desktop.log", "backend.log"]) {
        const log = path.join(logs, name);
        if (fs.existsSync(log)) console.error(`[electron-smoke] ${name}\n${fs.readFileSync(log, "utf8").trimEnd().split("\n").slice(-40).join("\n")}`);
      }
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
