'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ready } = require('./grade-realtime-matrix.js');
const { installObserver } = require('./grade-realtime-observe.cjs');

const LOCAL_RECIPE = path.resolve(__dirname, '../../local-test-media/recipes/steve-DSC05622.json');

function readSteveRecipe(file = LOCAL_RECIPE) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  return JSON.parse(text);
}

async function openSteve(page, photo, photoHash, recipe) {
  const hdr = recipe.global_adjustments?.hdr;
  assert.equal(hdr?.highlight_section_enabled, true, 'Steve recipe must enable Highlight Compression');
  assert.equal(hdr.highlight_compression_mode, 'peak_fit');
  assert.equal(recipe.source?.fingerprint_sha256, photoHash, 'Local recipe belongs to a different RAW');
  const doc = structuredClone(recipe);
  doc.source.durable_path = photo;
  await page.evaluate(async ({ photo, settings }) => {
    state.appPreferences.gradeAutosave = false;
    await openDesktopSelection({ kind: 'source', ...await desktop.grantSourcePath(photo), rawImportSettings: settings });
    activateWorkflowTab('grade');
  }, { photo, settings: doc.source.raw_import_settings });
  await page.waitForFunction(() => state.session && state.gpuPreview?.available && state.acceptedPresentation?.exact
    && !state.gradeOpen, null, { timeout: 120_000 });
  await page.evaluate(installObserver);
  await page.evaluate(async document => {
    const id = state.session.session_id;
    const response = await fetch(`/api/library/grade/${id}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'load', document, reuse_source: true, preserve_recovery: true }),
    });
    if (!response.ok) throw Error(`Local grade load failed (${response.status})`);
    const { session } = await response.json();
    await activateDesktopSession(session, '', null, { stayOnTab: true });
    hideLocalMaskOverlayForGradePreview();
  }, doc);
  await ready(page, 110_000);
}

// Recreate the previous route without modifying the grade, forcing a peak
// request, or changing the editor's source-fetch and tile-planning inputs.
function setUnboundedPeakFit(enabled) {
  if (enabled && !window.__restorePeakFitGate) {
    const original = usesBoundedGradeTilePath;
    const mode = HDRGpuParamLayout.indices.HIGHLIGHT_MODE;
    usesBoundedGradeTilePath = (params, ...args) => params[mode] !== 1 && original(params, ...args);
    window.__restorePeakFitGate = () => { usesBoundedGradeTilePath = original; };
  } else if (!enabled && window.__restorePeakFitGate) {
    window.__restorePeakFitGate();
    delete window.__restorePeakFitGate;
  }
}

function verifyMemory({ samples, peakBytes, peakAllocatorBytes }) {
  assert.ok(peakAllocatorBytes > 0 && peakAllocatorBytes <= 2 ** 31, `GPU allocator peak ${peakAllocatorBytes} bytes`);
  if (process.platform === 'darwin' && process.arch === 'arm64') {
    assert.ok(samples > 0 && peakBytes <= 4e9, `Mac app footprint ${peakBytes} bytes (${samples} samples)`);
  }
  return { samples, peakBytes, peakAllocatorBytes };
}

module.exports = { LOCAL_RECIPE, readSteveRecipe, openSteve, setUnboundedPeakFit, verifyMemory };
