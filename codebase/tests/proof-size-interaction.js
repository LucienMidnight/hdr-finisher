const { resolveInterpretation } = require("./helpers/resolve-interpretation.js");
// Proof size: a reduced proof says it is reduced, and a full-size proof is
// built at the selected export size with output finishing included.
//
//   node tests/run-in-electron.js tests/proof-size-interaction.js
//
// The byte-for-byte equality of a full-size proof and an export is pinned in
// tests/test_proof_export_identity.py. This covers the part a person sees: the
// size choice, the labels, and that changing the size makes the proof stale.

const fs = require("fs");
const os = require("os");
const { execFileSync } = require("node:child_process");
const path = require("path");
const { chromium } = require("playwright");
const { ensureLargeNoisySource } = require("./large-noisy-tiff.js");

const baseUrl = process.env.HDR_FINISHER_URL || "http://127.0.0.1:8000";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

(async () => {
  const browser = await chromium.launch({ headless: true, channel: "msedge", args: ["--enable-unsafe-webgpu"] });
  const page = await browser.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const proofPosts = [];
  page.on("request", request => {
    if (request.method() === "POST" && new URL(request.url()).pathname.includes("/proof/")) proofPosts.push(request.url());
  });

  const proofReady = () => page.waitForFunction(() => Boolean(state.proofArtifact)
    && state.proofDirty === false
    && document.querySelector("#chrome-proof-status")?.dataset.state === "idle", null, { timeout: 900000 });
  const read = () => page.evaluate(() => ({
    size: document.querySelector("#chrome-proof-size").value,
    fullSize: state.proofArtifact?.full_size ?? null,
    width: state.proofArtifact?.width ?? null,
    height: state.proofArtifact?.height ?? null,
    dirty: state.proofDirty,
    status: document.querySelector("#chrome-proof-status").textContent,
    watermark: document.querySelector("#chrome-proof-watermark").textContent,
    note: document.querySelector("#viewer-branch-note")?.textContent || els.viewerBranchNote.textContent,
    source: [state.session.source.width, state.session.source.height],
  }));

  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "hdr-proof-size-"));
  try {
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    // Keep the large noisy samples and dimensions, with an explicit sRGB
    // profile in a bitmap format that does not require TIFF/HDR confirmation.
    const fixture = path.join(fixtureRoot, "noisy-srgb.png");
    execFileSync(require('../tools/lib/platform.cjs').pythonExecutable(), ["-c",
      "from PIL import Image, ImageCms; import sys; Image.open(sys.argv[1]).save(sys.argv[2], icc_profile=ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes())",
      ensureLargeNoisySource(), fixture]);
    await page.setInputFiles("#file-input", fixture);
    await page.waitForFunction(() => state.session?.session_id, null, { timeout: 900000 });
    await page.waitForTimeout(500);
    await resolveInterpretation(page, { transfer: "srgb" });
    await page.waitForFunction(() => viewerState().status === "ready", null, { timeout: 900000 });

    await page.evaluate(() => activateWorkflowTab("proof", { focus: false }));
    const initial = await read();
    assert(initial.size === "reduced", `Proof size should default to reduced: ${JSON.stringify(initial)}`);
    const longEdge = Math.max(...initial.source);
    assert(longEdge > 1600, `The fixture must be larger than a reduced proof: ${JSON.stringify(initial.source)}`);

    await page.click("#chrome-proof-refresh");
    await proofReady();
    const reduced = await read();
    assert(proofPosts.length === 1 && proofPosts[0].endsWith("/proof/artifact"),
      "Opening Auto must not render any reference target");
    const visible = () => page.evaluate(() => ({src: els.chromeProofImage.currentSrc, id: state.proofArtifact.artifact_id,
      range: getComputedStyle(els.chromeProofImage).getPropertyValue("dynamic-range-limit")}));
    const auto = await visible();
    await page.getByRole("button", { name: "Force SDR", exact: true }).click();
    const forced = await visible();
    assert(forced.range === "standard" && forced.src === auto.src && forced.id === auto.id,
      "Force SDR must keep the delivered file");
    await page.getByRole("button", { name: "Auto", exact: true }).click();
    assert(proofPosts.length === 1, "Auto/Force SDR switching must not build an image");
    await page.getByText("Simulate a display", { exact: true }).click();
    const requestedReference = page.waitForResponse(response =>
      new URL(response.url()).pathname === "/api/proof/reconstruction" && response.request().method() === "POST");
    await page.getByRole("button", { name: "Show simulation", exact: true }).click();
    const reference = await requestedReference;
    assert(reference.ok() && reference.request().postDataJSON().artifact_id === auto.id,
      "Simulation must reconstruct that artifact only on request");
    await page.waitForFunction(() => {
      const tile = state.proofReconstruction?.tile?.url;
      return tile && els.chromeProofImage.currentSrc === new URL(tile, location.href).href
        && els.chromeProofImage.complete && els.chromeProofImage.naturalWidth > 0;
    }, null, { timeout: 120000 });
    assert(proofPosts.length === 2, "Show simulation must request one target and not re-encode the artifact");
    await page.getByRole("button", { name: "Force SDR", exact: true }).click();
    await page.selectOption("#chrome-proof-target", "400");
    assert(proofPosts.length === 2, "Changing a simulation target while viewing Force SDR must not reconstruct it");
    const newTarget = page.waitForResponse(response => new URL(response.url()).pathname === "/api/proof/reconstruction");
    await page.getByRole("button", { name: "Show simulation", exact: true }).click();
    const targetResponse = await newTarget;
    const targetPayload = await targetResponse.json();
    assert(targetResponse.request().postDataJSON().target.peak_nits === 400 && targetPayload.requested_peak_nits === 400,
      "Showing simulation again must use the new target, not the old cached picture");
    await page.getByRole("button", { name: "Auto", exact: true }).click();
    const toggle = page.locator("#chrome-proof-toggle");
    await toggle.click();
    await toggle.click();
    assert((await visible()).id === auto.id && proofPosts.length === 3, "An unchanged proof must reopen without another encode or reference");
    assert(reduced.fullSize === false, `A reduced proof must not report full size: ${JSON.stringify(reduced)}`);
    assert(Math.max(reduced.width, reduced.height) === 1200, `Reduced proof long edge: ${JSON.stringify(reduced)}`);
    assert(/REDUCED PROOF/.test(reduced.status) && /not the export's pixels/.test(reduced.status),
      `The status must label a reduced proof: ${reduced.status}`);
    assert(reduced.watermark === "PROOF · REDUCED", `The watermark must label a reduced proof: ${reduced.watermark}`);
    assert(/REDUCED PROOF/.test(reduced.note), `The viewer note must label a reduced proof: ${reduced.note}`);

    await page.selectOption("#chrome-proof-size", "full");
    const stale = await read();
    assert(stale.dirty === true && /STALE PROOF/.test(stale.status),
      `Changing the size must make the proof stale: ${JSON.stringify(stale)}`);

    await page.click("#chrome-proof-refresh");
    await page.waitForFunction(() => state.proofArtifact?.full_size === true, null, { timeout: 900000 });
    await proofReady();
    const full = await read();
    assert(full.width === full.source[0] && full.height === full.source[1],
      `A full-size proof must be the source's size: ${JSON.stringify(full)}`);
    assert(/Full size/.test(full.status) && /delivery settings/.test(full.status),
      `The status must say what a full-size proof is: ${full.status}`);
    assert(full.watermark === "PROOF", `A full-size proof carries the plain watermark: ${full.watermark}`);

    // Full Proof must encode the same finishing selection as export. Changing
    // sharpening/resize makes it stale, then refreshing produces a new artifact.
    const oldArtifact = await page.evaluate(() => state.proofArtifact.artifact_id);
    await page.evaluate(() => {
      els.exportSharpening.value = "standard";
      els.exportSharpening.dispatchEvent(new Event("change", { bubbles: true }));
      els.exportResizeMode.value = "long_edge";
      els.exportResizeMode.dispatchEvent(new Event("change", { bubbles: true }));
      els.exportLongEdge.value = "600";
      els.exportLongEdge.dispatchEvent(new Event("change", { bubbles: true }));
    });
    assert((await read()).dirty, "Finishing changes must mark the existing Proof stale");
    const finishedRequest = page.waitForRequest(request => request.method() === "POST"
      && /\/proof\/artifact$/.test(new URL(request.url()).pathname));
    await page.click("#chrome-proof-refresh");
    const finishing = (await finishedRequest).postDataJSON().output_finishing;
    assert(finishing.resize_mode === "long_edge" && finishing.long_edge === 600
      && finishing.sharpening === "standard", `Proof must carry selected finishing: ${JSON.stringify(finishing)}`);
    await proofReady();
    const sharpened = await read();
    assert(sharpened.width === 600 && sharpened.height === 400 && sharpened.fullSize,
      `Full Proof must use the export canvas: ${JSON.stringify(sharpened)}`);
    const finishedArtifact = (await visible()).id;
    assert(finishedArtifact !== oldArtifact,
      "Finishing must not reuse the old artifact");
    const output = path.resolve("output", "proof-size-interaction");
    fs.mkdirSync(output, { recursive: true });
    await page.screenshot({ path: path.join(output, "full-size-proof.png") });

    await page.evaluate(() => activateWorkflowTab("grade", { focus: false }));
    await page.waitForFunction(() => viewerState().status === "ready");
    await page.evaluate(() => {
      const original = window.fetch;
      const release = Promise.withResolvers();
      const pending = window.proofTestEdit = { status: null, release, original };
      window.fetch = async (...args) => {
        if (!String(args[0]).endsWith("/edit-commands")) return original(...args);
        window.fetch = original;
        const response = await original(...args);
        pending.status = response.status;
        await release.promise;
        return response;
      };
    });
    try {
      await page.evaluate(() => {
        const slider = document.querySelector('input[data-path="hdr.exposure"]');
        slider.value = "0.65";
        slider.dispatchEvent(new Event("input", { bubbles: true }));
        void syncGlobalEditState();
      });
      const status = await page.waitForFunction(() => window.proofTestEdit.status, null, { timeout: 30000 });
      assert(await status.jsonValue() === 200, "The changed grade must be saved by the backend");
      await page.evaluate(() => activateWorkflowTab("proof", { focus: false }));
      assert((await read()).dirty, "Changing a Grade control must mark the old delivery stale");
      const pendingRevision = await page.evaluate(() => state.editRevision);
      const postsBeforeRefresh = proofPosts.length;
      const telemetry = page.waitForResponse(response => new URL(response.url()).pathname === "/api/display");
      const nextBuild = page.waitForRequest(request => request.method() === "POST"
        && /\/proof\/artifact$/.test(new URL(request.url()).pathname));
      await page.click("#chrome-proof-refresh");
      await telemetry;
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert(proofPosts.length === postsBeforeRefresh, "Proof must not send an old edit revision while the save is pending");
      await page.evaluate(() => window.proofTestEdit.release.resolve());
      const gradeRequest = (await nextBuild).postDataJSON();
      assert(gradeRequest.edit_revision > pendingRevision && gradeRequest.adjustments.hdr.exposure === 0.65,
        "Refresh must wait for the edit acknowledgement and send the latest grade revision");
      await proofReady();
      assert((await visible()).id !== finishedArtifact,
        "The changed grade must replace the old delivery");
    } finally {
      await page.evaluate(() => {
        window.proofTestEdit.release.resolve();
        window.fetch = window.proofTestEdit.original;
        delete window.proofTestEdit;
      });
    }

    // Only Chromium's copy is corrupt. The actual temporary artifact still
    // exists in the backend and can supply a reference from its encoded bytes.
    await page.route(/\/api\/proof\/artifact\/[^/?]+$/, route => route.fulfill({
      status: 200, contentType: "image/jpeg", body: "not a JPEG",
    }));
    await page.selectOption("#chrome-proof-size", "reduced");
    const fallbackRequest = page.waitForResponse(response => new URL(response.url()).pathname === "/api/proof/reconstruction");
    await page.click("#chrome-proof-refresh");
    const fallbackResponse = await fallbackRequest;
    const fallback = await fallbackResponse.json();
    assert(fallbackResponse.ok() && fallback.requested_peak_nits !== 400, "The native Auto fallback must not borrow the optional 400-nit simulation");
    await page.waitForFunction(tile => els.chromeProofImage.currentSrc === new URL(tile, location.href).href
      && els.chromeProofImage.complete && els.chromeProofImage.naturalWidth > 0, fallback.tile.url);
    assert((await visible()).id === fallback.artifact_id && /Chromium cannot decode.*reconstructed preview/.test((await read()).status),
      "A native decode failure must show the reconstructed picture of the same file and identify it");
    const failedReferenceUrl = /\/api\/proof\/reconstruction$/;
    await page.route(failedReferenceUrl, route => route.fulfill({ status: 501, json: { detail: "Reference decoder unavailable" } }));
    await page.getByRole("button", { name: "Force SDR", exact: true }).click();
    await page.waitForFunction(() => els.chromeProofStatus.textContent.includes("Reference decoder unavailable"));
    assert(await page.evaluate(() => els.chromeProofImage.style.display === "none" && !els.chromeProofImage.hasAttribute("src")
      && els.viewerBranchNote.textContent.includes("Authored HDR") && !els.openProofExternal.disabled),
      "If reconstruction also fails, show authored HDR clearly and keep the encoded file available externally");
    await page.getByRole("button", { name: "Auto", exact: true }).click();
    await page.waitForFunction(tile => els.chromeProofImage.currentSrc === new URL(tile, location.href).href, fallback.tile.url);

    assert(pageErrors.length === 0, `Page errors: ${pageErrors.join(" | ")}`);
    console.log(JSON.stringify({ reduced, full, sharpenedStatus: sharpened.status }, null, 2));
  } finally {
    try { await browser.close(); }
    finally { fs.rmSync(fixtureRoot, { recursive: true, force: true }); }
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
