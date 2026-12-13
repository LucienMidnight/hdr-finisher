// V1-016. Exercise the shipping Clean Grain policy without a forced renderer.
// The two encodes use separate sessions. Only the file bytes, receipts and
// measurements travel between them, never a cached rendered frame.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
const reusePhoto = require("./helpers/reuse-test-photo.cjs");
const { pythonExecutable } = require("../tools/lib/platform.cjs");

const harness = global.HDRFinisherElectronTestHarness;
const photos = new Map([
  ["IMG_0790.CR2", "avif_gain_map"],
  ["DSC08360.ARW", "jpeg_ultrahdr"],
  ["IMG_0114.CR2", "jpeg_ultrahdr"],
]);
const only = process.argv.find(arg => arg.startsWith("--photo="))?.slice(8);
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

async function request(page, route, data, method = "POST") {
  const response = await page.request.fetch(new URL(route, process.env.HDR_FINISHER_URL).href,
    { method, data, timeout: 480000 });
  assert.ok(response.ok(), await response.text());
  return response.status() === 204 ? null : response.json();
}

async function openGrade(page, file) {
  const grant = await page.evaluate(file => desktop.grantSourcePath(file), file);
  const { session } = await request(page, "/api/desktop/session", {
    grant: grant.grant, raw_import_settings: { lens: {mode: "off"},
      pixel_cleanup: { even_out_specks: true, speck_threshold: 2.5 } },
  });
  const base = "/api/session/" + session.session_id;
  const { document, revision } = await request(page, base + "/edit-state", undefined, "GET");
  document.denoise.enabled = true;
  Object.assign(document.denoise.controls, { method: "clean_grain", clean_splotches: true,
    clean_fringes: true, grain_evenness: 1 });
  Object.assign(document.global_adjustments.hdr,
    { highlight_section_enabled: true, highlight_compression_target_nits: 1000 });
  await request(page, base + "/edit-state?expected_revision=" + revision, document, "PUT");
  const saved = await request(page, base + "/edit-state", undefined, "GET");
  assert.equal(saved.document.denoise.enabled, true);
  const controls = saved.document.denoise.controls;
  assert.equal(controls.method, "clean_grain");
  assert.ok(controls.amount > 0 && (controls.luminance > 0 || controls.color_noise > 0));
  return { base, shape: [session.source.height, session.source.width], controls };
}

function checkReceipt(job, kind, format, shape, sha) {
  assert.equal(job.kind, kind);
  assert.equal(job.format, format);
  assert.equal(job.accepted, true);
  assert.equal(job.renderer, "cpu");
  assert.deepEqual(job.gpu_jobs, [], "The normal CPU route must not reject a GPU job first");
  assert.equal(job.file_sha256, sha);
  assert.equal(job.ceiling_nits, 1000);
  assert.ok(job.attempts.length);
  for (const {hdr, sdr} of job.attempts) {
    for (const lane of [hdr, sdr]) assert.deepEqual(lane.shape.slice(0, 2), shape);
    assert.ok(Number.isFinite(hdr.peak_nits) && hdr.peak_nits <= 1000, JSON.stringify(hdr));
  }
  const decoded = job.attempts.at(-1).decoded_peak_nits;
  assert.ok(Number.isFinite(decoded) && decoded <= 1010, "Decoded peak " + decoded);
}

// Compare the actual named export to its own decode. Gain-map compression
// fidelity is advisory. The exact ceiling and Proof checks above are required.
function fidelity(file) {
  const script = `from pathlib import Path
import json,sys
sys.path.insert(0,"tests/helpers")
from delivery_comparison import finished_capture,own_fidelity
from hdr_finisher.hdr_delivery import check_decoded_hdr_ceiling
file=Path(sys.argv[1]).resolve()
_,m=finished_capture(file)
assert Path(m["output_path"])==file and m["renderer"]=="cpu" and m["ceiling_nits"]==1000,m
peak=check_decoded_hdr_ceiling(file,m["format"],1000)
report=own_fidelity(file)
assert set(report["lanes"])=={"hdr","sdr"}
print(json.dumps(dict(decoded_peak_nits=peak,encoding_fidelity=report)))`;
  return JSON.parse(execFileSync(pythonExecutable(), ["-c", script, file],
    { encoding: "utf8", env: {...process.env, PYTHONPATH: path.resolve("backend")} }));
}

async function checkPhoto(page, scratch, photo, format) {
  const source = reusePhoto(photo, path.resolve("output/realtime-matrix", photo));
  const extension = format === "avif_gain_map" ? "avif" : "jpg";
  const file = path.join(scratch, photo + "." + extension);
  const settings = await page.evaluate(format => {
    els.exportFormat.value = format;
    applyExportPreset(format, "maximum_fidelity");
    const { quality, dithering, jpeg_gain_map_quality, jpeg_gain_map_scale, jpeg_chroma_subsampling,
      avif_bit_depth, avif_chroma_subsampling, avif_gain_map_quality, avif_gain_map_scale } = currentExportSettings();
    return { format, quality, dithering, jpeg_gain_map_quality, jpeg_gain_map_scale, jpeg_chroma_subsampling,
      avif_bit_depth, avif_chroma_subsampling, avif_gain_map_quality, avif_gain_map_scale,
      avif_gain_map_chroma_subsampling: "444", guarantee_hdr_peak: true,
      output_finishing: {resize_mode: "original", sharpening: "off"} };
  }, format);
  assert.equal(settings.quality, 100);
  const codec = extension === "jpg" ? "jpeg" : "avif";
  assert.equal(settings[codec + "_gain_map_quality"], 100);
  assert.equal(settings[codec + "_gain_map_scale"], "full");
  assert.equal(settings[codec + "_chroma_subsampling"], "444");
  if (codec === "avif") assert.equal(settings.avif_bit_depth, 12);
  const boundary = process.env.HDR_FINISHER_TEST_DELIVERY_BOUNDARIES;
  const start = fs.existsSync(boundary) ? fs.statSync(boundary).size : 0;
  console.log("Opening", photo, format);
  const first = await openGrade(page, source);
  await harness.selectExportPath(file);
  const grant = await page.evaluate(extension => desktop.chooseExportPath({
    extension, suggestedName: "dark." + extension }), extension);
  const exported = await request(page, first.base + "/export",
    {...settings, metadata_policy: "none", output_path: file, path_grant: grant.grant});
  assert.ok(exported.accepted && exported.renderer === "cpu", JSON.stringify(exported));
  const sha = digest(fs.readFileSync(file));
  console.log("Export ready", photo, sha);
  await request(page, "/api/session/current", undefined, "DELETE");

  const second = await openGrade(page, source);
  assert.notEqual(second.base, first.base);
  assert.deepEqual(second.controls, first.controls);
  const proof = await request(page, second.base + "/proof/artifact", {...settings, full_size: true, force: true});
  assert.equal(proof.renderer, "cpu", JSON.stringify(proof));
  assert.equal(proof.full_size, true);
  const response = await harness.fetch(proof.url);
  assert.ok(response.ok);
  assert.equal(digest(Buffer.from(await response.arrayBuffer())), sha, "Full-size Proof differs from Export");
  await request(page, "/api/session/current", undefined, "DELETE");
  const jobs = fs.readFileSync(boundary).subarray(start).toString().trim().split("\n").map(JSON.parse);
  assert.equal(jobs.length, 2);
  checkReceipt(jobs[0], "export", format, first.shape, sha);
  checkReceipt(jobs[1], "proof", format, first.shape, sha);
  assert.deepEqual(jobs[1].source, jobs[0].source);
  for (const lane of ["hdr", "sdr"]) assert.deepEqual(jobs[1].attempts.map(a => a[lane]),
    jobs[0].attempts.map(a => a[lane]), "Independent CPU " + lane + " frames differ");
  console.log(JSON.stringify({photo, settings, jobs, ...fidelity(file)}));
  fs.rmSync(file);
}

(async () => {
  assert.ok(!only || photos.has(only), "Choose a listed dark RAW");
  assert.notEqual(process.env.HDR_FINISHER_GPU_GRAIN_DELIVERY, "1");
  const browser = await chromium.launch();
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "clean-grain-dark-"));
  try {
    const page = await browser.newPage();
    await page.goto(process.env.HDR_FINISHER_URL, {waitUntil: "networkidle"});
    const policy = await request(page, "/api/delivery/preferences", undefined, "GET");
    assert.equal(policy.effective_force_cpu, false);
    for (const [photo, format] of photos) {
      if (!only || only === photo) await checkPhoto(page, scratch, photo, format);
    }
    console.log("Clean Grain dark RAW delivery PASS");
  } finally {
    reusePhoto.cleanup();
    fs.rmSync(scratch, {recursive:true, force:true});
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
