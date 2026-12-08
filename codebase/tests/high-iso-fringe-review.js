"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { pythonExecutable } = require("../tools/lib/platform.cjs");
const { chromium } = require("playwright");
const reusePhoto = require("./helpers/reuse-test-photo.cjs");

const reference = path.resolve(process.env.HDR_FINISHER_STEP35_CAPTURES ||
  path.join(__dirname, "../output/review/high-iso-denoise/step35"));
const output = path.resolve(__dirname, "../output/review/high-iso-denoise/step35b/grade");
const wait = { timeout: 120000 };
const only = process.argv.find(arg => arg.startsWith("--photo="))?.slice(8);
const trial = process.argv.includes("--clean-grain-trial");
const shots = [
  ["DSC00512.ARW", ["logo",394,2470,1970,720,570]],
  ["DSC00786.ARW", ["S7",519,5043,2400,1580,760]],
  ["P7310465.ORF", ["lighthouse",260,1652,1174,890,700]],
];

function ready(page, { method = null, zoom = null, after = -1, cleanFringes = true, guarded = false } = {}) {
  return page.waitForFunction(({method,zoom,after,cleanFringes,guarded}) => {
    const runtime = state.denoiseRuntime[state.currentView];
    if (method && runtime.error) throw Error(runtime.error);
    const f = state.acceptedPresentation;
    if (!f?.exact || f.generation <= after || !previewIdleNow() || !presentationCoversView(state.currentView,f)) return false;
    if (zoom && (state.zoomMode !== "custom" || state.zoomPercent !== zoom || !els.previewCanvas.hdrFrameRegion)) return false;
    if (!method) return viewerState().status === "ready" && !f.denoiseEnabled;
    if (f.grainRoute?.method !== method || f.grainRoute.route !== "gpu") return false;
    const selector = state.gpuPreview.denoiseSourceSelector;
    if (selector.controls.cleanFringes !== cleanFringes) return false;
    return method === "high_iso" ? selector.controls.highIsoColor === 1
      : Boolean(selector.controls.guardedFringes) === guarded;
  }, {method,zoom,after,cleanFringes,guarded}, wait).catch(async error => {
    const details = await page.evaluate(() => ({ zoom:state.zoomPercent, held:Boolean(pendingCustomZoom()),
      status:state.denoiseRuntime[state.currentView]?.status, accepted:state.acceptedPresentation,
      controls:state.gpuPreview?.denoiseSourceSelector?.controls }));
    console.error("Grade frame did not match",JSON.stringify({method,zoom,after,cleanFringes,guarded,details}));
    throw error;
  });
}

async function frame(page, [,zoom,x,y]) {
  await page.evaluate(zoom => setCustomZoom(zoom),zoom);
  // A jump between sharp regions may first hold the old viewport. Let the
  // zoom mount before panning so the pan cannot cancel the held request.
  await page.waitForFunction(zoom => state.zoomMode === "custom" && state.zoomPercent === zoom
    && !pendingCustomZoom(),zoom,wait);
  return page.evaluate(([x,y]) => {
    const {width,height} = state.session.source, view = els.dropzone;
    const v = view.getBoundingClientRect();
    const r = activePreviewElement().getBoundingClientRect();
    view.scrollLeft += r.left+x*r.width/width-v.left-view.clientWidth/2;
    view.scrollTop += r.top+y*r.height/height-v.top-view.clientHeight/2;
  },[x,y]);
}

async function screenshot(page, shot, label, rows, compareApproved) {
  const [id,zoom,,,width,height] = shot;
  const info = await page.evaluate(([width,height]) => {
    const v = els.dropzone, r = v.getBoundingClientRect();
    const d = devicePixelRatio;
    const w = Math.min(Math.floor(v.clientWidth)-8, Math.floor(width/d));
    const h = Math.min(Math.floor(v.clientHeight)-8, Math.floor(height/d));
    const x = Math.floor(r.left+(v.clientWidth-w)/2);
    const y = Math.floor(r.top+(v.clientHeight-h)/2);
    const f = state.acceptedPresentation;
    return { clip:{x,y,width:w,height:h}, zoom:state.zoomPercent, region:f.region,
      physicalScale:d, generation:f.generation, lane:state.currentView, exposure:state.adjustments.hdr.exposure,
      window:[innerWidth,innerHeight], route:f.grainRoute, lens:state.editDocument.source.raw_import_settings.lens.mode,
      lensApplied:state.session.metadata.extra?.lens_correction?.applied,
      viewport:[v.scrollLeft,v.scrollTop] };
  },[width,height]);
  assert.equal(info.zoom,zoom);
  const key = id + "-" + label;
  const file = path.join(output,key + ".png");
  await page.screenshot({path:file,clip:info.clip,
    style:".grade-preview-navigator,.zoom-nav,.navigation-thumbnail,.overview-panel,#navigation-thumbnail,#zoom-overview {visibility:hidden !important}"});
  rows.push({ id, label, file, ...info });
  if (!compareApproved) return file;
  const expected = path.join(reference, key + ".png");
  if (!fs.readFileSync(file).equals(fs.readFileSync(expected))) {
    execFileSync(pythonExecutable(), ["-c", `
import colour, cv2, sys
import numpy as np
actual, expected = (cv2.imread(path, cv2.IMREAD_COLOR) for path in sys.argv[1:])
assert actual.shape == expected.shape
def lab(bgr):
    return colour.XYZ_to_Lab(colour.sRGB_to_XYZ(bgr[..., ::-1] / 255.))
delta = colour.delta_E(lab(actual), lab(expected), method="CIE 2000")
mean, tail = delta.mean(), np.percentile(delta, 99.9)
print(f"{sys.argv[1]}: ΔE 2000 mean {mean:.6f}, p99.9 {tail:.6f}, max {delta.max():.6f}")
# Keep the tail below one just-noticeable difference without treating
# 8-bit display rounding on a few pixels as a change to the recipe.
assert mean < .01 and tail < 1, "Grade crop differs from the approved Step 35 look"
`, file, expected], { stdio: "inherit" });
  }
  console.log(key, "matches the Step 35 look");
  return file;
}

async function main() {
  assert.ok(global.HDRFinisherElectronTestHarness, "Use run-in-electron.js under the GPU lock");
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const rows = [], timings = [];
  assert.ok(!only || shots.some(([name]) => name === only), `Unknown photo ${only}`);
  const stateOf = () => page.evaluate(() => ({generation:state.acceptedPresentation?.generation ?? -1,
    mode:state.zoomPercent, ready:state.denoiseRuntime[state.currentView].status}));
  page.on("pageerror", error => console.error("Grade",error));
  page.on("console", msg => {
    if (msg.type() === "error" || msg.type() === "warning" && /shader|high.iso|denoise|webgpu/i.test(msg.text()))
      console.error("Grade",msg.text());
  });
  try {
    await page.goto(process.env.HDR_FINISHER_URL);
    await page.waitForFunction(() => state.gpuPreview?.available,null,wait);
    if (trial) assert.equal(await page.evaluate(() => window.hdrFinisherDesktop.cleanGrainFringeTuning), true);
    let bayerRequests = 0;
    page.on("request", req => { if (new URL(req.url()).pathname.endsWith("/denoise-high-iso")) bayerRequests++; });
    for (const [name,shot] of shots) {
      if (only && only !== name) continue;
      const file = reusePhoto(name,path.resolve(__dirname,"../output/gpu-raw",name));
      let settings = { lens:{mode:"auto"} };
      if (name === "DSC00512.ARW") {
        // Read Steve's framing and grade, then put a disabled copy beside the
        // disposable test photo. Never open or write Steve's original photo.
        const original = process.env.HDR_FINISHER_STEP35_LOGO_GRADE ||
          path.join(os.homedir(),"Desktop/noisy photos/DSC00512.ARW.hdrf");
        const document = JSON.parse(fs.readFileSync(original,"utf8"));
        settings = document.grade.source.raw_import_settings;
        for (const g of [document.grade, document.grade_default]) {
          if (g?.denoise) g.denoise = { ...g.denoise, enabled:false, controls:{method:"clean_grain"} };
        }
        fs.writeFileSync(file + ".hdrf",JSON.stringify(document));
      }
      await page.evaluate(async ([file,settings]) => {
        const selection = await desktop.grantSourcePath(file);
        await openStagedDesktopSource({...selection,rawImportSettings:settings});
      },[file,settings]);
      await ready(page);
      const header = page.locator('[data-group="denoise"] .group-toggle');
      if (await header.getAttribute("aria-expanded") === "false") await header.click();
      const box = page.locator("#denoise-clean-fringes");
      const denoise = page.locator("#denoise-bypass");
      const methods = page.locator("#denoise-method");
      const [id, zoom] = shot;
      await frame(page,shot);
      await ready(page,{zoom});
      await methods.selectOption("high_iso");
      await page.waitForFunction(() => state.denoise.controls.method === "high_iso");
      assert.ok(await box.isVisible() && await box.isChecked());
      const bayerStart = bayerRequests;
      async function capture(label, options, action, compareApproved = false) {
        const after = (await stateOf()).generation;
        const at = performance.now();
        await action();
        await ready(page,{zoom,after,...options});
        timings.push({name,id,label,ms:performance.now()-at});
        return screenshot(page,shot,label,rows,compareApproved);
      }
      const high = { method: "high_iso" };
      const on = await capture("guarded",high,() => denoise.click(),true);
      const off = await capture("off",{...high,cleanFringes:false},() => box.uncheck());
      assert.ok(!fs.readFileSync(on).equals(fs.readFileSync(off)), "The checkbox must change the rendered crop");
      const after = (await stateOf()).generation;
      await box.check();
      await ready(page,{zoom,after,...high});
      assert.equal(bayerRequests-bayerStart,1,"Checkbox must reuse the Bayer upload");

      if (trial && id === "lighthouse") {
        await denoise.click();
        await methods.selectOption("clean_grain");
        await page.waitForFunction(() => state.denoise.controls.method === "clean_grain" && !state.denoise.enabled);
        const clean = { method:"clean_grain" };
        const current = await capture("clean-current",clean,() => denoise.click());
        const guarded = await capture("clean-guarded",{...clean,guarded:true},async () => {
          await page.evaluate(() => {
            window.hdrFinisherCleanGrainGuardedFringes = true;
            invalidatePreview(state.currentView,{markDirty:false});
          });
          await page.locator("#denoise-recalculate").click();
        });
        assert.ok(!fs.readFileSync(current).equals(fs.readFileSync(guarded)), "The opt-in trial must change the rendered crop");
      }
    }
  } finally {
    fs.writeFileSync(path.join(output,"captures.json"),JSON.stringify(rows,null,2)+"\n");
    fs.writeFileSync(path.join(output,"timings.json"),JSON.stringify(timings,null,2)+"\n");
    await browser.close();
  }
}

fs.mkdirSync(output,{recursive:true});
main().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => global.HDRFinisherElectronTestHarness?.close());
