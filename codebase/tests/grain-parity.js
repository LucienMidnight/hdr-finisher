// Film grain: the WebGPU preview matches the CPU export.
//
// The GPU gathers developed grains and the CPU splats the same packed
// grains. Their union and tonal calibration agree up to rounding. The test
// renders one picture through both and asks how much grain adds to their
// disagreement: the difference with grain on, less the difference with grain
// off, which is the rest of the graph's own GPU/CPU gap. The grain view map
// isolates the field on a grey card, where nothing else can hide a drift.
//
// Cases cover both film types, both lanes, sub-pixel grain (clamped to one
// pixel) and grain several pixels across.
//
//   node tests/run-in-electron.js tests/grain-parity.js
//   node tests/run-in-electron.js tests/grain-parity.js --seed
//   HDR_FINISHER_URL=http://127.0.0.1:8000 node tests/grain-parity.js

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { chromium } = require("playwright");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const baseUrl = process.env.HDR_FINISHER_URL || "http://127.0.0.1:8765";
const seedCheck = process.argv.includes("--seed");
const LONG_EDGE = seedCheck ? 384 : 1200;
// In 0..1 of an 8-bit channel. Grain at Amount 100 moves pixels by tens of
// levels. Measured 2026-09-26: 0.02-0.07 levels mean and at most 1 level
// anywhere, across both film types and lanes.
const MAX_GRAIN_MEAN_DIFFERENCE = 0.1 / 255;
const MAX_GRAIN_P999_DIFFERENCE = 2 / 255;

const CASES = [
  { lane: "sdr", film_type: "color_negative", format: "35mm", size: 30, chroma: 0, map: false, stock: "kodak_vision3_500t" },
  { lane: "hdr", film_type: "color_negative", format: "35mm", size: 30, chroma: 0, map: false, stock: "kodak_vision3_50d" },
  { lane: "sdr", film_type: "color_negative", format: "super8", size: 60, chroma: 40, map: false, strength: 50 },
  { lane: "sdr", film_type: "color_negative", format: "super8", size: 60, chroma: 40, map: false, stock: "kodak_portra_400", tone: 0 },
  { lane: "hdr", film_type: "color_negative", format: "super8", size: 60, chroma: 40, map: false, stock: "kodak_portra_400", color: 0 },
  { lane: "sdr", film_type: "color_negative", format: "super8", size: 60, chroma: 40, map: false, stock: "fujifilm_velvia_100" },
  { lane: "sdr", film_type: "color_negative", format: "35mm", size: 50, chroma: 40, map: false },
  { lane: "sdr", film_type: "color_negative", format: "super8", size: 60, chroma: 40, map: false },
  { lane: "sdr", film_type: "color_negative", format: "super16", size: 100, chroma: 0, map: true },
  { lane: "hdr", film_type: "color_negative", format: "super8", size: 60, chroma: 40, map: false },
  { lane: "sdr", film_type: "black_and_white", format: "super8", size: 60, chroma: 40, map: false },
  { lane: "hdr", film_type: "black_and_white", format: "super16", size: 100, chroma: 0, map: true },
];

function writeFixture() {
  const python = require('../tools/lib/platform.cjs').pythonExecutable();
  const target = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "grain-parity-")), "grain_tones.tiff");
  // Every tone from deep shadow to highlight, with a band of saturated colour
  // so each dye layer develops differently.
  const script = `
import numpy as np, tifffile, sys
w = ${LONG_EDGE}
h = w * 2 // 3
y, x = np.mgrid[:h, :w].astype(np.float32)
luma = 0.002 * np.power(1500.0, x / w)
rgb = np.stack([luma, luma, luma], axis=-1)
band = (y > 0.5 * h) & (y < 0.75 * h)
rgb[band] *= np.array([1.6, 0.7, 0.35], dtype=np.float32)
tifffile.imwrite(sys.argv[1], rgb.astype(np.float32), photometric="rgb")
`;
  execFileSync(python, ["-c", script, target]);
  return target;
}

async function checkPatternControl(page, session) {
  const initial = parseInt(session.edit_document.source.fingerprint_sha256.slice(0, 8), 16) & 0x7fffffff;
  const group = page.locator('[data-group="film-look"]');
  const header = group.locator(':scope > .control-group-header .group-toggle');
  if (await header.getAttribute("aria-expanded") !== "true") await header.click();
  const field = group.getByRole("textbox", { name: "Grain pattern" });
  assert.equal(await field.inputValue(), String(initial));
  await field.fill("a12");
  assert.equal(await field.inputValue(), "12");
  await field.press("Escape");
  assert.equal(await field.inputValue(), String(initial));
  assert.equal(await page.evaluate(() => state.editRevision), session.edit_revision);

  // Commit one edit, then one undo must return all the way to the starting pattern.
  await field.fill("99999999999999");
  await field.press("Enter");
  await page.waitForFunction(() => state.editDocument.global_adjustments.shared.film_grain_seed === 0x7fffffff);
  assert.equal(await field.inputValue(), "2147483647");
  assert.equal(await page.evaluate(() => queueEditCommand("undo")), true);
  assert.equal(await field.inputValue(), String(initial));

  await group.getByRole("button", { name: "New pattern" }).click();
  await page.waitForFunction(seed => state.editDocument.global_adjustments.shared.film_grain_seed !== seed, initial);
  assert.equal(await page.evaluate(() => queueEditCommand("undo")), true);
  assert.equal(await field.inputValue(), String(initial));
  const output = path.resolve(__dirname, "../output/review/grain-pattern");
  await field.locator("xpath=../..").screenshot({ path: path.join(output, "grain-pattern.png") });
  return { initial, field };
}

async function cpuDelivery(page, session, folder, label) {
  const prefs = await page.request.post(`${baseUrl}/api/delivery/preferences`, { data: { force_cpu: true } });
  assert.ok(prefs.ok(), await prefs.text());
  const harness = global.HDRFinisherElectronTestHarness;
  assert.ok(harness, "--seed requires the Electron test runner");
  const file = path.join(folder, `${label}.jpg`);
  await harness.selectExportPath(file);
  const grant = await page.evaluate(() => window.hdrFinisherDesktop.chooseExportPath({ extension: "jpg", suggestedName: "grain.jpg" }));
  const settings = { format: "jpeg_ultrahdr", quality: 95, dithering: "off" };
  const endpoint = `${baseUrl}/api/session/${session.session_id}`;
  const exported = await page.request.post(endpoint + "/export", { data: { ...settings, output_path: file, path_grant: grant.grant } });
  assert.ok(exported.ok(), await exported.text());
  assert.equal((await exported.json()).renderer, "cpu");
  const sha = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  const proof = await page.request.post(endpoint + "/proof/artifact", { data: { ...settings, full_size: true } });
  assert.ok(proof.ok(), await proof.text());
  const artifact = await proof.json();
  assert.equal(artifact.renderer, "cpu");
  assert.equal(artifact.sha256, sha, "CPU Proof must preserve the same pattern as Export");
  return sha;
}

(async () => {
  const fixturePath = writeFixture();
  const browser = await chromium.launch({ headless: true,
    ...(process.platform === "win32" ? { channel: "msedge" } : {}) });
  const [width, height] = require("../tools/lib/platform.cjs").machineSettings().windowSize.split("x").map(Number);
  const page = await browser.newPage({ viewport: { width, height } });
  // preview-raw is an SDR byte surface; pin the canvas to standard range so
  // the comparison is between two encodings of the same thing.
  await page.addInitScript(() => {
    const inherited = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      const result = inherited(query);
      if (query !== "(dynamic-range: high)") return result;
      return new Proxy(result, {
        get(target, property) {
          if (property === "matches") return false;
          const value = Reflect.get(target, property, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    };
  });
  try {
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.waitForFunction(() => state.gpuPreview?.detail !== "WebGPU has not been initialized");
    if (!await page.evaluate(() => state.gpuPreview?.available)) throw new Error("WebGPU is unavailable");
    const sessionResponse = await page.request.post(`${baseUrl}/api/session`, {
      multipart: {
        file: { name: "grain_tones.tiff", mimeType: "image/tiff", buffer: fs.readFileSync(fixturePath) },
      },
    });
    if (!sessionResponse.ok()) throw new Error(`Fixture session failed with HTTP ${sessionResponse.status()}.`);
    const { session } = await sessionResponse.json();
    await page.evaluate((loadedSession) => activateDesktopSession(loadedSession, ""), session);
    const pattern = seedCheck ? await checkPatternControl(page, session) : null;
    const cases = seedCheck ? [{ lane: "sdr", film_type: "color_negative", format: "super8", size: 60, chroma: 40 }] : CASES;

    // The app's own startup and settle passes can repaint the canvas at its
    // own preview size between this render and the capture; they are stood
    // down first, and a size mismatch is taken again rather than failed.
    await page.evaluate(async (ids) => {
      await Promise.all(ids.map(id => window.HDRFilmStocks.request(id)));
    }, [...new Set(cases.map(item => item.stock).filter(Boolean))]);
    const compare = async (...args) => {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const result = await compareOnce(...args);
        if (!String(result.error || "").includes(" vs CPU ")) return result;
      }
      return compareOnce(...args);
    };
    const compareOnce = async (testCase, amount) => page.evaluate(async ({ testCase, amount, longEdge, checkSeed }) => {
      state.previewScheduler?.cancel();
      while (state.gpuDraftInFlight) await state.gpuDraftInFlight.catch(() => null);
      const lane = testCase.lane;
      state.adjustments[lane].film_look_section_enabled = true;
      Object.assign(state.adjustments[lane].film_look, {
        film_stock: testCase.stock || "none",
        stock_tone: testCase.tone ?? 100, stock_color: testCase.color ?? 100,
        look_strength: testCase.strength ?? 100,
        grain_enabled: true,
        grain_amount: amount,
        grain_size: testCase.size,
        grain_chroma: testCase.chroma,
        grain_film_format: testCase.format,
        grain_film_type: testCase.film_type,
        grain_view_map: testCase.map && amount > 0,
      });
      if (!await renderGpuDraft(lane, { longEdge })) return { error: `GPU render failed: ${JSON.stringify(state.lastGpuDraftRefusal)}` };
      await state.gpuPreview.device.queue.onSubmittedWorkDone();
      const image = await new Promise((resolve, reject) => {
        const element = new Image();
        element.onload = () => resolve(element);
        element.onerror = reject;
        element.src = els.previewCanvas.toDataURL("image/png");
      });
      const surface = document.createElement("canvas");
      surface.width = els.previewCanvas.width;
      surface.height = els.previewCanvas.height;
      surface.getContext("2d").drawImage(image, 0, 0);
      const gpu = surface.getContext("2d").getImageData(0, 0, surface.width, surface.height).data;
      const response = await fetch(`/api/session/${state.session.session_id}/preview-raw/${lane}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adjustments: state.adjustments, local_adjustments: [], long_edge: longEdge, hdr_display: false }),
      });
      if (!response.ok) return { error: `CPU reference failed with HTTP ${response.status}` };
      const cpu = new Uint8ClampedArray(await response.arrayBuffer());
      const size = [surface.width, surface.height, Number(response.headers.get("X-Image-Width")), Number(response.headers.get("X-Image-Height"))];
      if (size[0] !== size[2] || size[1] !== size[3]) return { error: `GPU ${size[0]}x${size[1]} vs CPU ${size[2]}x${size[3]}` };
      const differences = [];
      for (let index = 0; index < cpu.length; index += 4) {
        for (let channel = 0; channel < 3; channel += 1) differences.push(Math.abs(gpu[index + channel] - cpu[index + channel]));
      }
      const digest = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).join(",");
      const patterns = checkSeed ? { gpu: await digest(gpu), cpu: await digest(cpu) } : undefined;
      return { size, differences, patterns };
    }, { testCase, amount, longEdge: LONG_EDGE, checkSeed: seedCheck });

    const failures = [];
    function checkDifference(testCase, neutral, grained, seedLabel = "") {
      if (grained.error) throw new Error(`${JSON.stringify(testCase)}: ${grained.error}`);
      // A map replaces the picture, so the neutral picture is no baseline for it.
      const added = grained.differences.map((value, index) => (
        testCase.map ? value : Math.max(0, value - neutral.differences[index])
      ) / 255);
      const mean = added.reduce((sum, value) => sum + value, 0) / added.length;
      const sorted = [...added].sort((left, right) => left - right);
      const p999 = sorted[Math.floor(sorted.length * 0.999)];
      const max = sorted[sorted.length - 1];
      const passed = mean <= MAX_GRAIN_MEAN_DIFFERENCE && p999 <= MAX_GRAIN_P999_DIFFERENCE;
      if (!passed) failures.push({ ...testCase, mean, p999 });
      const label = `${testCase.lane} ${testCase.film_type} ${testCase.format} size ${testCase.size}${testCase.stock ? ` ${testCase.stock}` : ""}${testCase.strength ? ` mix ${testCase.strength}` : ""}${testCase.map ? " map" : ""}`;
      console.log(
        `${label.padEnd(48)}${seedLabel} ${grained.size[0]}x${grained.size[1]}  `
        + `added GPU/CPU difference: mean ${(mean * 255).toFixed(3)} levels, p99.9 ${(p999 * 255).toFixed(1)}, max ${(max * 255).toFixed(0)}  `
        + `${passed ? "PASS" : "FAIL"}`,
      );
    }
    for (const testCase of cases) {
      await page.evaluate((lane) => switchLane(lane), testCase.lane);
      const neutral = await compare(testCase, 0);
      if (neutral.error) throw new Error(neutral.error);
      const grained = await compare(testCase, 100);
      checkDifference(testCase, neutral, grained, pattern ? " source seed" : "");
      if (pattern) {
        const folder = path.dirname(fixturePath);
        const initialExport = await cpuDelivery(page, session, folder, "source-pattern");
        // Same lower 16 bits. Dropping the upper bits would give identical tiles.
        const edited = pattern.initial ^ (1 << 20);
        await pattern.field.fill(String(edited));
        await pattern.field.press("Tab");
        await page.waitForFunction(seed => state.editDocument.global_adjustments.shared.film_grain_seed === seed
          && !state.globalEditDirty && !state.globalEditSyncPending && previewIdleNow(), edited);
        const changed = await compare(testCase, 100);
        checkDifference(testCase, neutral, changed, " edited seed");
        for (const renderer of ["gpu", "cpu"]) assert.notEqual(changed.patterns[renderer], grained.patterns[renderer]);
        assert.notEqual(await cpuDelivery(page, session, folder, "edited-pattern"), initialExport,
          "CPU export ignored the edited pattern");
        console.log("Pattern edit changes the GPU photo and the CPU export. CPU Proof and Export agree byte for byte.");
      }
    }
    if (failures.length) throw new Error(`Grain GPU and CPU preview disagree: ${JSON.stringify(failures)}`);
    console.log("Film grain matches between the WebGPU and CPU previews.");
  } finally {
    await browser.close();
    fs.rmSync(path.dirname(fixturePath), { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
