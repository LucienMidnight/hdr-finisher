/* An unedited gain-map source must use the intended rendition on both screens. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const reusePhoto = require("./helpers/reuse-test-photo.cjs");
const { chromium } = require("playwright");
const { pythonExecutable } = require("../tools/lib/platform.cjs");

(async () => {
  const browser = await chromium.launch();
  try {
    const original = reusePhoto.source("5M071612_finished.avif");
    const photo = reusePhoto(original, path.resolve("output/library-iso-source/urbanscape.avif"));
    const bytesBefore = fs.readFileSync(photo);
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(60000);
    await page.goto(process.env.HDR_FINISHER_URL, { waitUntil: "networkidle" });
    await page.evaluate(() => activateWorkflowTab("import"));
    const library = await page.locator("#library-frame").evaluate(async (element, path) => {
      const w = element.contentWindow;
      const gpu = await w.HDRLibraryPictures.initialize();
      const render = gpu.renderTo;
      const meta = await w.HDRLibraryScenes.load(path, 2560, undefined, 10, null, { develop: true });
      if (!meta.has_reference || meta.renderer !== "gpu") throw Error("Gain-map GPU preparation missing its SDR base");
      const canvas = w.document.createElement("canvas");
      const lanes = {};
      // Read before the Library releases the finished picture.
      gpu.renderTo = async function(target, key, lane, ...args) {
        const result = await render.call(this, target, key, lane, ...args);
        if (target !== canvas || key !== meta.key) return result;
        const { width, height } = meta;
        const raw = await this.analyzeScope(target, { width, height, tier: "picture", raw: true });
        const bytes = new Uint8Array(raw.halves.buffer, raw.halves.byteOffset, raw.halves.byteLength);
        let binary = "";
        for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
        lanes[lane] = w.btoa(binary);
        return result;
      };
      try {
        for (const hdr of [false, true]) {
          await w.HDRLibraryPictures.show(meta, canvas, new w.AbortController().signal, () => true, hdr);
          const lane = hdr ? "hdr" : "sdr";
          if (!lanes[lane] || canvas.dataset.rendition !== lane) throw Error("Missing Library rendition " + lane);
        }
      } finally {
        gpu.renderTo = render;
        await meta.directScene?.store();
      }
      return lanes;
    }, photo);

    await page.evaluate(async photo => openDesktopSelection({ kind: "source", ...await desktop.grantSourcePath(photo) }), photo);
    await page.waitForFunction(() => state.acceptedPresentation?.exact && HDRGradeSaving.ready());
    await page.locator("#view-sdr").click();
    await page.waitForFunction(() => state.acceptedPresentation?.exact && state.acceptedPresentation.lane === "sdr"
      && state.gpuPreview.scopeSources.get(els.previewCanvas)?.lane === "sdr");
    const grade = await page.evaluate(async () => {
      // Request the full source so the comparison does not include Fit resampling.
      if (state.gpuPreview.scopeSources.get(els.previewCanvas)?.height !== 1920) {
        state.previewScheduler?.cancel();
        while (state.gpuDraftInFlight) await state.gpuDraftInFlight.catch(() => null);
        if (!await renderGpuDraft("sdr", { longEdge: 1920 })) throw Error("Full SDR Grade preview unavailable");
      }
      const gpu = state.gpuPreview;
      const canvas = els.previewCanvas;
      const surface = gpu.scopeSources.get(canvas);
      const { width, height } = surface;
      const raw = await gpu.analyzeScope(canvas, { width, height, tier: "picture", raw: true });
      if (!raw?.halves || gpu.scopeSources.get(canvas) !== surface) throw Error("SDR picture changed during readback");
      const bytes = new Uint8Array(raw.halves.buffer, raw.halves.byteOffset, raw.halves.byteLength);
      let binary = "";
      for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
      return btoa(binary);
    });
    const results = execFileSync(pythonExecutable(), [path.join(__dirname, "helpers/unedited_gainmap.py"), photo], {
      input: JSON.stringify({ library, grade }), encoding: "utf8", cwd: path.join(__dirname, ".."),
    });
    console.log(results.trim());
    assert.deepEqual(fs.readFileSync(photo), bytesBefore);
    assert.equal(fs.existsSync(photo + ".hdrf"), false);
    assert.deepEqual(errors, []);
  } finally {
    try { await browser.close(); } finally { reusePhoto.cleanup(); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
