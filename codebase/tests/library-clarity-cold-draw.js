// A saved Global Clarity grade must draw on the Library GPU with no finished tile to reuse.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { pythonExecutable } = require("../tools/lib/platform.cjs");

async function main() {
  const root = path.resolve(__dirname, "..");
  const scratch = fs.mkdtempSync(path.join(root, "output", "library-clarity-"));
  const photo = path.join(scratch, "clarity.png");
  let browser;
  try {
    execFileSync(pythonExecutable(), ["-c", `
import json, sys
from pathlib import Path
from PIL import Image
sys.path.insert(0, 'backend')
from hdr_finisher.sessions import SessionStore
photo = Path(sys.argv[1])
Image.linear_gradient("L").resize((792, 529)).convert("RGB").save(photo)
session = SessionStore().prepare_session(photo, owns_source_path=False)
original = session.edit_document().model_dump(mode="json")
session.adjustments.hdr.detail_section_enabled = True
session.adjustments.hdr.detail.clarity_amount = 65
grade = session.edit_document().model_dump(mode="json")
photo.with_suffix(".png.hdrf").write_text(json.dumps({"format": "HDR Finisher Photo",
    "schema_version": 1, "photo_id": "cold-clarity", "marks": {}, "albums": [],
    "grade": grade, "grade_default": original}), encoding="utf-8")
`, photo], { cwd: root });
    browser = await chromium.launch();
    const page = await browser.newPage();
    const errors = [], responses = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("response", response => {
      if (/\/live-pixels\/|\/clarity-field\//.test(response.url())) {
        responses.push({ url: response.url(), status: response.status(), epoch: response.headers()["x-source-epoch"] });
      }
    });
    await page.goto(process.env.HDR_FINISHER_URL);
    await page.evaluate(() => activateWorkflowTab("import"));
    const result = await page.locator("#library-frame").evaluate(async (frame, photo) => {
      const w = frame.contentWindow;
      const signal = new w.AbortController().signal;
      const meta = await w.HDRLibraryScenes.load(photo, 640, signal, 0, null, { develop: true });
      const canvas = w.document.createElement("canvas");
      w.document.body.append(canvas);
      try {
        const draw = await w.HDRLibraryPictures.show(meta, canvas, signal, () => true, true);
        return { key: meta.key, amount: meta.adjustments.hdr.detail.clarity_amount,
          execution: draw?.execution, rendered: draw?.rendered, width: canvas.width };
      } finally {
        canvas.getContext("webgpu")?.unconfigure();
        canvas.remove();
      }
    }, photo);
    assert.equal(result.amount, 65, "the saved Clarity grade was loaded");
    assert.ok(result.rendered || result.execution === "direct", JSON.stringify(result));
    assert.ok(result.width > 1, "the cold Library canvas was presented");
    const source = responses.find(r => r.url.includes("/live-pixels/" + result.key) && r.status === 200);
    const field = responses.find(r => r.url.includes(result.key + "/clarity-field/") && r.status === 200);
    assert.ok(source?.epoch && field?.epoch, JSON.stringify(responses));
    assert.equal(source.epoch, field.epoch);
    assert.deepEqual(errors, []);
    console.log("Cold Library GPU draw used the saved Global Clarity field.");
  } finally {
    try { await browser?.close(); }
    finally { fs.rmSync(scratch, { recursive: true, force: true }); }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
