/** Run from codebase/ via gpu-run-lock.py and tests/run-in-electron.js.
 * --output <directory> --baseline <previous JSON> --filter <regex over cell IDs>
 * --evenness-study runs Clean Grain and Film Grain on the same heavy grade.
 * --denoise-sliders checks every Clean Grain slider over six zooms.
 * --light-grade uses a typical global-only grade in the Clean Grain replay.
 * --settled-hash hashes the exact tiled picture for filtered zoomed rows.
 * --release-samples keeps matching held/settled pixels for perceptual comparison.
 * --pass2 runs the two Clean Grain controls and a cold 400%-to-Fit handoff.
 * --pass1 selects Film, Curves and Tone Equalizer with Detail, HSL and Local bypassed.
 * --scope-study measures published live Scopes at Fit, 74%, and native zoom.
 * --display-transport checks the 74% viewport without Denoise or a whole source.
 * --pass-probe <file> runs a separate, instrumented subset only.
 * An eligible first run freezes baseline.json. Every run writes matrix.json.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { parseArgs } = require('node:util');
const { chromium } = require('playwright');
const { photosRoot } = require('../helpers/photos-root.cjs');
const { selectLocalDraft, commitLocalDraft } = require('../helpers/local-adjustments');
const { installObserver, installOpenMemoryObserver } = require('./grade-realtime-observe.cjs');
const { summarize, render, baselineEligible } = require('./grade-realtime-report.cjs');

const PHOTO = 'DSC05622.ARW';
const ZOOMS = ['Fit', '74', '100', '124.1'];
const TICK_MS = 25, TICKS = 60, CELL_LIMIT = 12_000, RUN_LIMIT = 18 * 60_000;
const RECIPE = {
  grade: { exposure: .45, shadows: 12, tone_section_enabled: true, curves_section_enabled: true,
    luma_curve: [[0,0],[.25,.19],[.5,.58],[.75,.83],[1,1]],
    hsl_section_enabled: true, detail_section_enabled: true, film_look_section_enabled: true,
    color_grading_section_enabled: true, vignette_section_enabled: true },
  hsl: { ranges: [{ center: 110, width: 155, feather: 24, subtract: false }],
    hue: 12, saturation: 40, luminance: .25, edge_feather: 48 },
  detail: { texture_amount: 25, clarity_amount: 28,
    sharpen_amount: 35, sharpen_radius_px: .8 },
  local: { exposure: .30, clarity: 18, fan: .18 },
  film: {
    halation_enabled: true, halation_amount: 25, halation_radius: .20, grain_enabled: true,
    grain_amount: 28, print_contrast: 12 },
  clean: { method: 'clean_grain', amount: .80, luminance: .85, color_noise: .90, detail_recovery: .35,
    grain_evenness: 1, color_splotches: .80, clean_splotches: true, clean_fringes: true,
    protect_color_edges: true, splotch_size: 'small' }
};
const range = (id, name, selector, target, group = 'global') => ({ id, name, selector, target, group, type: 'range' });
const CONTROLS = [
  range('exposure', 'Exposure', '#hdr-exposure', .97),
  range('shadows', 'Shadows', '#hdr-shadows', 42),
  { id: 'curve', name: 'Luma Curve', selector: '#curve-editor', group: 'global', type: 'canvas' },
  range('hsl-saturation', 'HSL Saturation', '#hsl-global-panel [data-hsl-key="saturation"]', 68),
  range('hsl-feather', 'HSL Edge Feather', '#hsl-global-panel [data-hsl-key="edge_feather"]', 59),
  range('texture', 'Texture', '#detail-texture', 48),
  range('clarity', 'Clarity', '#detail-clarity', 48),
  range('sharpen', 'Sharpen', '#detail-sharpen', 63),
  range('local-exposure', 'Local Exposure', '[data-local-grade="exposure"]', .78, 'local'),
  range('local-clarity', 'Local Clarity', '[data-local-grade="detail.clarity_amount"]', 48, 'local'),
  range('local-fan', 'Local Mask Fan', '[data-local-mask-param="gradient_fan"]', 53, 'local'),
  range('print', 'Print Contrast', '#film-print_contrast', 36),
  range('bloom', 'Bloom Amount', '#bloom-amount', 45),
  range('halation', 'Halation', '#film-halation-amount', 47),
  range('film-grain', 'Film Grain', '#film-grain-amount', 54),
  range('vignette', 'Vignette', '[data-path="current.vignette.amount"]', -46),
  { id: 'color-grading', name: 'Color Grading', selector: '[data-wheel="shadows"] .color-wheel-pad', group: 'global', type: 'canvas' },
  range('clean-amount', 'Clean Grain Amount', '#denoise-amount', .51, 'clean'),
  range('clean-splotches', 'Color Splotches', '#denoise-splotches', .51, 'clean'),
  { id: 'clean-size', name: 'Splotch Size (Small → Large)', selector: '#denoise-splotch-size', group: 'clean', type: 'select', target: 'large' },
  { id: 'clean-size-small', name: 'Splotch Size (Large → Small)', selector: '#denoise-splotch-size', group: 'clean', type: 'select', target: 'small' },
  { id: 'clean-enable', name: 'Clean Grain Fit Enable (warm)', selector: '#denoise-bypass', group: 'clean', type: 'click', fitOnly: true },
  { id: 'clean-enable-cold', name: 'Clean Grain Fit Enable (cold)', selector: '#denoise-bypass', group: 'clean', type: 'click', fitOnly: true },
];
const matrix = ZOOMS.flatMap(zoom => [
  ...CONTROLS.filter(c => !c.fitOnly || zoom === 'Fit').map(c => ({ ...c, zoom, scopes: 'collapsed' })),
  ...(['Fit','124.1'].includes(zoom) ? CONTROLS.filter(c => ['exposure','print'].includes(c.id))
    .map(c => ({ ...c, zoom, scopes: 'histogram' })) : [])
]).sort((a,b) => Number(b.id === 'clean-enable-cold') - Number(a.id === 'clean-enable-cold')).map(c => ({ ...c, key: `${c.zoom}/${c.id}/${c.scopes}` }));
const scopeStudyMatrix = ['Fit', '74', '124.1'].flatMap(zoom =>
  ['collapsed', 'histogram', 'waveform', 'vectorscope'].flatMap(scopes =>
    CONTROLS.filter(c => ['exposure', 'halation'].includes(c.id))
      .map(c => ({ ...c, zoom, scopes, key: `${zoom}/${c.id}/${scopes}` }))));
const pass1Matrix = [
  ...['Fit', '100'].flatMap(zoom => [
    ...CONTROLS.filter(c => ['print', 'bloom', 'halation', 'vignette'].includes(c.id)),
    range('film-strength', 'Film Look Strength', '#film-look-strength', 57),
    range('bloom-radius', 'Bloom Radius', '#bloom-radius', 65),
  ].map(c => ({ ...c, zoom }))),
  { ...CONTROLS.find(c => c.id === 'curve'), zoom: '25.3' },
  { ...range('tone-equalizer', 'Tone Equalizer', '#tone-equalizer-band-value', .8), zoom: '59.6' },
].map(c => ({ ...c, scopes: 'collapsed', key: `${c.zoom}/${c.id}/collapsed` }));
const pass2Matrix = [
  ...['Fit', '132'].map(zoom => ({ ...CONTROLS.find(c => c.id === 'clean-splotches'), zoom })),
  ...['132', '400'].map(zoom => ({ ...range('clean-evenness', 'Grain Evenness', '#denoise-evenness', .45, 'clean'), zoom })),
].map(c => ({ ...c, scopes: 'histogram', key: `${c.zoom}/${c.id}/histogram` }));
const evennessStudyMatrix = [
  ...['Fit', '74', '100', '132', '400'].flatMap(zoom => [
    range('clean-evenness', 'Grain Evenness', '#denoise-evenness', .45, 'clean'),
    CONTROLS.find(c => c.id === 'clean-splotches'),
  ].map(c => ({ ...c, zoom, scopes: 'histogram' }))),
  ...[
    CONTROLS.find(c => c.id === 'clean-amount'),
    ...[['luminance', 'Luminance'], ['color', 'Color Noise'], ['detail', 'Detail Recovery'],
      ['finest', 'Finest Noise'], ['fine', 'Fine Noise'], ['medium', 'Medium Noise'], ['coarse', 'Coarse Noise']]
      .map(([id, name]) => range('clean-' + id, name, '#denoise-' + id, .27, 'clean')),
  ].map(c => ({ ...c, zoom: 'Fit', scopes: 'histogram' })),
  ...ZOOMS.flatMap(zoom => [
    CONTROLS.find(c => c.id === 'film-grain'),
    range('film-grain-size', 'Film Grain Size', '#film-grain-size', 77),
  ].map(c => ({ ...c, zoom, scopes: 'collapsed' }))),
].map(c => ({ ...c, key: `${c.zoom}/${c.id}/${c.scopes}` }));
const denoiseSliderMatrix = ['Fit', '74', '95', '100', '124.1', '165'].flatMap(zoom => [
  ...CONTROLS.filter(c => c.group === 'clean' && c.type === 'range'),
  ...[['luminance', 'Luminance'], ['color', 'Color Noise'], ['detail', 'Detail Recovery'],
    ['finest', 'Finest'], ['fine', 'Fine'], ['medium', 'Medium'], ['coarse', 'Coarse'], ['evenness', 'Grain Evenness']]
    .map(([id, name]) => range('clean-' + id, name, '#denoise-' + id, .27, 'clean')),
].map(c => ({ ...c, zoom, scopes: 'collapsed', key: `${zoom}/${c.id}/collapsed` })));
const CLEAN_CONTROL_FIELDS = { amount: 'amount', splotches: 'colorSplotches', luminance: 'luminance', color: 'colorNoise',
  detail: 'detailRecovery', finest: 'finestNoise', fine: 'fineNoise', medium: 'mediumNoise', coarse: 'coarseNoise', evenness: 'grainEvenness' };
const sha = b => createHash('sha256').update(b).digest('hex');

async function settledPictureHash(page) {
  const picture = await page.evaluate(() => {
    const target = state.gpuPreview.presentationTarget;
    if (!target?.valid || state.acceptedPresentation?.execution !== 'tiled' || !state.acceptedPresentation.exact) {
      throw Error('Hash requires a settled tiled picture');
    }
    const frame = els.previewCanvas.hdrFrameRegion;
    const visible = frame && visibleOutputRect(frame.frameWidth, frame.frameHeight, { includeWhole: true });
    const bounds = target.region ?? { x: 0, y: 0, width: target.width, height: target.height };
    if (visible && !HDRViewportRequest.covers(bounds, visible)) throw Error('Settled target does not cover the view');
    return { ...(visible || bounds), format: target.format };
  });
  const hash = createHash('sha256');
  for (let row = 0; row < picture.height; row += 64) {
    hash.update(await readPictureStrip(page, { ...picture, y: picture.y + row, height: Math.min(64, picture.height - row) }));
  }
  return { ...picture, sha256: hash.digest('hex') };
}

async function readPictureStrip(page, region) {
  const encoded = await page.evaluate(async ({ x, y, width, height, format }) => {
    const { device, presentationTarget: target } = state.gpuPreview;
    if (!target?.valid || target.format !== format) throw Error('The presentation target changed during capture');
    const origin = { x: x - (target.region?.x ?? 0), y: y - (target.region?.y ?? 0) };
    if (origin.x < 0 || origin.y < 0 || origin.x + width > target.width || origin.y + height > target.height) {
      throw Error('The selected presentation pixels are outside the target');
    }
    const rowBytes = width * (format === 'rgba16float' ? 8 : 4);
    const stride = Math.ceil(rowBytes / 256) * 256;
    const buffer = device.createBuffer({ size: stride * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    try {
      const encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer({ texture: target.texture, origin }, { buffer, bytesPerRow: stride }, { width, height });
      device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      const padded = new Uint8Array(buffer.getMappedRange());
      const pixels = new Uint8Array(rowBytes * height);
      for (let row = 0; row < height; row++) pixels.set(padded.subarray(row * stride, row * stride + rowBytes), row * rowBytes);
      return pixels.toBase64();
    } finally { buffer.destroy(); }
  }, region);
  const bytes = Buffer.from(encoded, 'base64');
  assert.equal(bytes.length, region.width * region.height * (region.format === 'rgba16float' ? 8 : 4));
  return bytes;
}
function comparableRecipe(recipe) {
  // A fresh disposable Local has new document and mask IDs. Compare its
  // authored contents and take defaults seriously, without comparing IDs.
  const withoutIds = value => Array.isArray(value) ? value.map(withoutIds)
    : value && typeof value === 'object' ? Object.fromEntries(
      Object.entries(value).filter(([k]) => k !== 'id').map(([k,v]) => [k,withoutIds(v)]))
      : value;
  return withoutIds(recipe);
}

function baselineRecipe(recipe) {
  // Receipts written before these controls were added lack their fields.
  // High ISO controls are inactive in this Clean Grain recipe, and the new
  // fringe option must remain off to match the older Clean Grain output.
  return { ...recipe, clean: {
    high_iso_color: 1, high_iso_grain: .15, high_iso_luminance: 1,
    high_iso_shadow_color: 0, high_iso_stronger_halo_cleanup: false,
    stronger_fringe_repair: false, ...recipe.clean,
  } };
}

async function ready(page, timeout = 20_000) {
  await page.waitForFunction(() => __realtimeMatrix.ready(), null, { timeout }).catch(async error => {
    throw Error(`Start did not reach exact idle: ${JSON.stringify(await page.evaluate(() => __realtimeMatrix.evidence()))}`, { cause: error });
  });
}

async function openAndAuthor(page, photo, pass1, peakFit = false, grainSeed = null, lightGrade = false, lane = 'hdr') {
  await page.evaluate(async photo => {
    state.appPreferences.gradeAutosave = false;
    await openDesktopSelection({ kind: 'source', ...await desktop.grantSourcePath(photo) });
    activateWorkflowTab('grade');
  }, photo);
  await page.waitForFunction(() => state.session && state.gpuPreview?.available && state.acceptedPresentation?.exact
    && !state.gradeOpen, null, { timeout: 120_000 });
  if (lane === 'sdr') await page.locator('#view-sdr').click();
  await page.waitForFunction(lane => state.currentView === lane && state.acceptedPresentation?.lane === lane
    && state.acceptedPresentation.exact, lane);
  await page.evaluate(installObserver);
  if (!lightGrade) {
    const localId = await selectLocalDraft(page, 'linear_gradient');
    await commitLocalDraft(page, 'linear_gradient', localId);
  }
  const recipe = await page.evaluate(async ({ recipe, pass1, peakFit, grainSeed, lightGrade }) => {
    const lane = state.currentView;
    const adjustments = structuredClone(state.adjustments), g = adjustments[lane];
    Object.assign(g, lightGrade ? { exposure: .30, shadows: 8, tone_section_enabled: true } : recipe.grade);
    if (Number.isInteger(grainSeed)) adjustments.shared.film_grain_seed = grainSeed;
    if (peakFit) Object.assign(g, {
      highlight_section_enabled: true, highlight_compression_mode: 'peak_fit',
      highlight_compression_target_nits: 1000,
    });
    if (!lightGrade) {
      Object.assign(g.hsl.channels.find(c => c.id === 'red').recipe, recipe.hsl);
      Object.assign(g.detail, recipe.detail);
      g.vignette.amount = -22;
      Object.assign(g.color_grading.shadows, { hue: 220, saturation: 16 });
      const natural = HDRFilmCharacter.expand(FILM_LOOK_PRESETS.find(p => p.id === 'portra-400-natural').recipe);
      g.film_look = { ...g.film_look, ...natural, ...recipe.film,
        stock_overrides: [...new Set([...natural.stock_overrides,
          ...['grain_amount', 'halation_amount', 'halation_radius', 'print_contrast']])] };
      adjustments.shared.local_adjustments_enabled = !pass1;
      if (pass1) {
        g.detail_section_enabled = false;
        g.hsl_section_enabled = false;
      }
    }
    if (!await queueEditCommand('set_global_adjustments', { adjustments })) throw Error('Grade recipe rejected');
    if (!lightGrade) {
      const local = structuredClone(selectedLocal());
      local[lane + '_grade'].exposure = recipe.local.exposure;
      local[lane + '_grade'].detail.clarity_amount = recipe.local.clarity;
      local.mask.leaf.gradient_fan = recipe.local.fan;
      if (!await queueEditCommand('update_local', { local }, local.id)) throw Error('Local recipe rejected');
    }
    Object.assign(state.denoise.controls, recipe.clean);
    invalidateDenoisePreparation(state.currentView, { dirty: true });
    if (!await persistDenoiseSettings()) throw Error('Denoise recipe rejected');
    if (state.denoise.enabled) throw Error('Expected Clean Grain to start off for the cold row');
    hideLocalMaskOverlayForGradePreview();
    syncControlsFromState();
    syncCurveControlsFromState();
    drawCurveEditor();
    renderDenoiseControls();
    const hsl = hslUI.panels[0];
    hsl.channel = 'red';
    hsl.range = 0;
    hslSync(hsl);
    return { adjustments: structuredClone(state.adjustments), local: structuredClone(selectedLocal()), clean: structuredClone(state.denoise.controls) };
  }, { recipe: RECIPE, pass1, peakFit, grainSeed, lightGrade });
  await ready(page, 90_000);
  return recipe;
}

async function position(page, zoom, scopes) {
  if (await page.evaluate(() => !state.dockCollapsed) !== (scopes !== 'collapsed')) {
    await page.locator('#dock-collapse').click();
  }
  if (scopes !== 'collapsed') await page.locator('#scope-mode').selectOption(scopes);
  await page.evaluate(zoom => {
    if (zoom === 'Fit') setZoomMode('fit'); else setCustomZoom(Number(zoom));
  }, zoom);
  await ready(page, 40_000);
  await page.evaluate(() => {
    const pane = els.dropzone;
    pane.scrollLeft = (pane.scrollWidth - pane.clientWidth) / 2;
    pane.scrollTop = (pane.scrollHeight - pane.clientHeight) / 2;
  });
  await ready(page, 40_000);
  const position = await page.evaluate(() => ({
    zoom: state.zoomMode === 'fit' ? 'Fit' : String(state.zoomPercent), dpr: devicePixelRatio,
    x: els.dropzone.scrollLeft, y: els.dropzone.scrollTop,
    w: els.dropzone.clientWidth, h: els.dropzone.clientHeight,
    scopes: state.dockCollapsed ? 'collapsed' : els.scopeMode.value,
  }));
  assert.equal(position.zoom, zoom);
  assert.equal(position.scopes, scopes);
  return position;
}

async function prepare(page, control) {
  const tabs = { global: '[data-control-mode="global"]', clean: '[data-control-mode="global"]', local: '#grade-mode-local' };
  const tab = page.locator(tabs[control.group]);
  if (await tab.getAttribute('aria-selected') !== 'true') await tab.click();
  if (control.id === 'clean-size-small') {
    if (await page.evaluate(() => state.denoise.controls.splotch_size) !== 'large') {
      await page.evaluate(() => commitDenoiseControl('splotch_size', 'large'));
    }
    await ready(page, 40_000);
  }
  if (control.id === 'clean-enable') {
    await page.evaluate(() => setDenoiseEnabled(false));
    await ready(page, 40_000);
  }
  if (control.id === 'color-grading' || control.id === 'curve') {
    await reveal(page, control.id === 'curve' ? '[data-curve-channel="luma"]' : '#wheel-tab-shadows').then(el => el.click());
  }
  if (['clean-finest', 'clean-fine', 'clean-medium', 'clean-coarse'].includes(control.id)) {
    const advanced = await reveal(page, '#denoise-advanced-toggle');
    if (await advanced.getAttribute('aria-expanded') === 'false') await advanced.click();
  }
  const locator = await reveal(page, control.selector);
  // After the Advanced rows the sticky header can cover Evenness even
  // though Playwright considers it in view. Keep the actual pointer test.
  if (control.id === 'clean-evenness') await locator.evaluate(el => el.scrollIntoView({ block: 'center' }));
  assert.ok(await locator.isEnabled(), `Disabled control: ${control.selector}`);
  await ready(page);
  return locator;
}

async function reveal(page, selector) {
  const locator = page.locator(selector).first();
  await locator.evaluate(el => {
    const parents = [];
    for (let p = el.parentElement; p; p = p.parentElement) parents.unshift(p);
    for (const p of parents) {
      if (p.classList.contains('collapsed')) p.querySelector(':scope > .control-group-header .group-toggle')?.click();
      if (p.tagName === 'DETAILS') p.open = true;
      p.querySelector(':scope > .film-stage-heading[aria-expanded="false"]')?.click();
    }
  });
  await locator.scrollIntoViewIfNeeded();
  return locator;
}

async function gesture(page, locator, control, beforeRelease) {
  if (control.type === 'click') return locator.click();
  if (control.type === 'select') {
    await locator.selectOption(control.target);
    assert.equal(await locator.inputValue(), control.target);
    return;
  }
  const [x, y, dx, dy] = await locator.evaluate((el, c) => {
    const box = el.getBoundingClientRect();
    if (c.id === 'curve') {
      const point = curvePointCanvasPosition([.5, .58]);
      const { width, height } = canvasLogicalSize(el);
      return [box.left + point.x * box.width / width, box.top + point.y * box.height / height, 0, -box.height * .12];
    }
    if (c.id === 'color-grading') {
      const puck = el.querySelector('.color-wheel-puck').getBoundingClientRect();
      return [puck.left + puck.width / 2, puck.top + puck.height / 2, 11, -9];
    }
    const fraction = v => (Number(v) - Number(el.min)) / (Number(el.max) - Number(el.min));
    const thumb = el.closest('.range-shell') ? 0 : parseFloat(getComputedStyle(el, '::-webkit-slider-thumb').width);
    const inset = thumb > 0 && thumb < box.width / 2 ? thumb / 2 : 0;
    const at = v => box.x + Math.max(1, Math.min(box.width - 1, inset + (box.width - inset * 2) * fraction(v)));
    if (fraction(c.target) < 0 || fraction(c.target) > 1) throw Error('Target outside slider range: ' + el.id);
    const x = at(el.value);
    return [x, box.y + box.height / 2, at(c.target) - x, 0];
  }, control);
  assert.ok(await locator.evaluate((el, point) => el.contains(document.elementFromPoint(...point)), [x,y]), 'Cannot hit control');
  await page.mouse.move(x, y);
  await page.mouse.down();
  const start = performance.now();
  // Waiting for each Playwright acknowledgement can pace the linear
  // probe at every other refresh. Allow the next point to be sent on
  // time, with at most two moves outstanding. The workflow still checks
  // distinct inputs received by the slider. Keep ordinary drags serial.
  let pending, failure;
  try {
    for (let i = 1; i <= TICKS; i++) {
      await delay(Math.max(0, start + i * TICK_MS - performance.now()));
      if (failure) throw failure;
      const progress = i / TICKS;
      const f = control.linearSweep ? progress : .75 * progress + .25 * (1 - Math.cos(progress * Math.PI * 3)) / 2;
      const move = page.mouse.move(x + dx * f, y + dy * f);
      if (!control.linearSweep) await move;
      else {
        const previous = pending;
        pending = move.catch(error => { failure ??= error; });
        await previous;
      }
    }
    await pending;
    if (failure) throw failure;
    await beforeRelease?.();
  } finally {
    await pending;
    await page.mouse.up();
  }
}

async function releaseSample(page, output, stem, side, previous = null) {
  const region = previous?.region ?? await page.evaluate(() => {
    const { presentationTarget: target } = state.gpuPreview;
    const frame = els.previewCanvas.hdrFrameRegion;
    if (!target?.valid || !frame || state.acceptedPresentation?.execution !== 'tiled') return null;
    const view = visibleOutputRect(frame.frameWidth, frame.frameHeight, { includeWhole: true });
    return view && { ...view, format: target.format };
  });
  if (!region) {
    const clip = previous?.clip ?? await page.evaluate(() => {
      const image = activePreviewElement().getBoundingClientRect(), view = els.dropzone.getBoundingClientRect();
      const x = Math.ceil(Math.max(image.left, view.left)), y = Math.ceil(Math.max(image.top, view.top));
      return { x, y, width: Math.floor(Math.min(image.right, view.right)) - x,
        height: Math.floor(Math.min(image.bottom, view.bottom)) - y };
    });
    await page.screenshot({ path: path.join(output, `${stem}-${side}.png`), clip });
    return { clip };
  }
  const height = Math.min(region.height, 32);
  const tops = [.15, .5, .85].map(fraction => Math.floor((region.height - height) * fraction));
  const strips = [];
  for (const top of tops) strips.push(await readPictureStrip(page, { ...region, y: region.y + top, height }));
  const file = path.join(output, `${stem}-${side}`);
  fs.writeFileSync(`${file}.json`, JSON.stringify({ width: region.width, height: height * tops.length, format: region.format }));
  fs.writeFileSync(`${file}.rgba`, Buffer.concat(strips));
  return { region };
}

async function restore(page, control, recipe) {
  await page.evaluate(async ({ c, recipe }) => {
    if (c.id.startsWith('clean-enable')) return;
    if (c.group === 'local') {
      if (!await queueEditCommand('update_local', { local: recipe.local }, recipe.local.id)) throw Error('Local restore failed');
      renderLocalAdjustments();
    } else if (c.group === 'clean') {
      if (Object.entries(recipe.clean).every(([k,v]) => state.denoise.controls[k] === v)) return;
      Object.assign(state.denoise.controls, recipe.clean);
      invalidateDenoisePreparation(state.currentView, { dirty: true });
      if (!await persistDenoiseSettings()) throw Error('Denoise restore failed');
      renderDenoiseControls();
      await recalculateDenoise(state.currentView);
    } else {
      if (!await queueEditCommand('set_global_adjustments', { adjustments: recipe.adjustments })) throw Error('Global restore failed');
      syncControlsFromState();
      syncCurveControlsFromState();
      drawCurveEditor();
      hslSync(hslUI.panels[0]);
    }
  }, { c: control, recipe });
  await ready(page, 35_000);
}

async function evennessZoomOut(page, allowWarm = false) {
  const point = await page.evaluate(() => {
    const r = els.dropzone.getBoundingClientRect();
    const renderer = state.gpuPreview;
    const resize = renderer.resizeNativeDenoiseGrain;
    const run = window.__evennessZoomOut = { reductions: [], frames: [], lastWheel: null };
    const onWheel = e => { if (e.isTrusted) run.lastWheel = performance.now(); };
    addEventListener('wheel', onWheel, true);
    renderer.resizeNativeDenoiseGrain = function (...args) {
      run.reductions.push({ at: performance.now(), moving: gradeZoomMoving(), edge: args[0].longEdge });
      return resize.apply(this, args);
    };
    run.stop = () => {
      removeEventListener('wheel', onWheel, true);
      renderer.resizeNativeDenoiseGrain = resize;
      delete window.__evennessZoomOut;
    };
    const tick = at => {
      if (window.__evennessZoomOut !== run) return;
      const canvas = els.previewCanvas, region = canvas.hdrFrameRegion;
      const detail = canvas.hdrSharpDetail?.element || els.previewDenoiseDetail;
      const covers = region && !detail.hidden && sharpPatchCoversViewport(region);
      run.frames.push({ at, visible: previewIsVisible() && (covers || canvas.width > 1),
        current: (covers ? region.gradeKey : canvas.hdrWholeFrame?.key) === currentWholeFrameKey('hdr') });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  try {
    await page.mouse.move(point.x, point.y);
    await page.mouse.wheel(0, 1400); // Past Fit in the first trusted wheel step.
    for (let i = 0; i < 10; i++) {
      await page.waitForTimeout(45);
      await page.mouse.wheel(0, 25);
    }
    await ready(page, 35_000);
    const enteredFitViaWheel = await page.evaluate(() => state.zoomMode === 'fit');
    // With a warm whole picture Grade permits continuous zoom below Fit.
    // Explicitly return to Fit to test the cached exact picture as well.
    if (allowWarm && !enteredFitViaWheel) {
      await page.locator('#zoom-fit').click();
      await ready(page, 35_000);
    }
    const observed = await page.evaluate(() => {
      const { frames, reductions, lastWheel } = window.__evennessZoomOut;
      return { reductions: reductions.map(r => ({ ...r, afterWheelMs: r.at - lastWheel })),
        fit: state.zoomMode === 'fit', scope: els.scopeFreshness.textContent,
        afterWheelToExactMs: performance.now() - lastWheel,
        blank: frames.filter(f => !f.visible).length,
        finalCurrent: Boolean(frames.at(-1)?.current),
        maxFrameGapMs: Math.max(...frames.slice(1).map((f, i) => f.at - frames[i].at)) };
    });
    assert.ok(observed.fit && !observed.blank && observed.finalCurrent, JSON.stringify(observed));
    observed.enteredFitViaWheel = enteredFitViaWheel;
    assert.ok((allowWarm || observed.reductions.length)
      && (!enteredFitViaWheel || observed.reductions.every(r => !r.moving && r.afterWheelMs >= 190)),
      `Cold Fit reduction began during the wheel burst: ${JSON.stringify(observed)}`);
    return observed;
  } finally { await page.evaluate(() => window.__evennessZoomOut?.stop()); }
}

function matrixSource(photo = PHOTO) {
  const fixtureEntry = require('../test-photos.manifest.json').files.find(f => f.name === photo);
  assert.ok(fixtureEntry && !photo.endsWith('.hdrf'), 'Expected a curated test photo, not a saved grade');
  const file = path.join(photosRoot(), 'HDR Test Images', photo);
  const photoHash = sha(fs.readFileSync(file));
  assert.equal(photoHash, fixtureEntry.sha256);
  // The standard opener ignores sidecars for a source selection, but isolate
  // even the filename on disk so no nearby sidecar can affect the baseline.
  const fixture = path.resolve('output/test-photos', 'realtime-matrix');
  fs.mkdirSync(fixture, { recursive: true });
  const copy = path.join(fixture, photo);
  if (!fs.existsSync(copy)) {
    try { fs.linkSync(file, copy); } catch { fs.copyFileSync(file, copy, fs.constants.COPYFILE_EXCL); }
  }
  assert.equal(sha(fs.readFileSync(copy)), photoHash);
  assert.ok(!fs.existsSync(copy + '.hdrf'), 'Remove or move the unexpected matrix sidecar before profiling');
  return { copy, photoHash };
}

async function main() {
  const started = performance.now();
  const { values } = parseArgs({ options: {
    output: { type: 'string', default: 'output/review-realtime-matrix' },
    baseline: { type: 'string' }, filter: { type: 'string' }, 'pass-probe': { type: 'string' },
    pass1: { type: 'boolean' }, pass2: { type: 'boolean' }, 'evenness-study': { type: 'boolean' },
    'scope-study': { type: 'boolean' }, 'display-transport': { type: 'boolean' },
    sdr: { type: 'boolean' }, 'denoise-sliders': { type: 'boolean' }, 'light-grade': { type: 'boolean' }, 'settled-hash': { type: 'boolean' }, 'release-samples': { type: 'boolean' },
  } });
  assert.ok([values.pass1, values.pass2, values['evenness-study'], values['scope-study'], values['denoise-sliders']]
    .filter(Boolean).length <= 1, 'Choose one focused replay');
  assert.ok(!values.sdr || values['denoise-sliders'], 'SDR is for the Clean Grain replay');
  assert.ok(!values['light-grade'] || values['denoise-sliders'], 'Light grade is for the Clean Grain replay');
  const passProbePath = values['pass-probe'];
  if (passProbePath) assert.ok(values.filter && !values.baseline, 'Pass probe needs its own filtered run and cannot compare with the baseline');
  const passProbeCells = [];
  const output = path.resolve(values.output), baselinePath = path.join(output, 'baseline.json');
  const comparison = !passProbePath && (values.baseline ?? (fs.existsSync(baselinePath) ? baselinePath : null));
  const before = comparison ? JSON.parse(fs.readFileSync(comparison)) : null;
  const filter = values.filter ? new RegExp(values.filter, 'i') : null;
  const study = values['evenness-study'];
  const cells = study ? evennessStudyMatrix : values['scope-study'] ? scopeStudyMatrix
    : values.pass2 ? pass2Matrix : values.pass1 ? pass1Matrix : values['denoise-sliders'] ? denoiseSliderMatrix : matrix;
  const selected = cells.filter(c => !filter || filter.test(c.key));
  assert.ok(selected.length, 'No matching matrix cells');
  if (values['release-samples']) assert.ok(filter && selected.every(c => c.group === 'clean' && c.type === 'range'),
    'Release samples require a filtered Clean Grain slider run');
  const displayTransport = values['display-transport'];
  if (displayTransport) assert.ok(selected.every(c => c.zoom === '74' && c.group !== 'clean'),
    'Display transport requires a 74% non-Denoise filter');
  assert.ok(global.HDRFinisherElectronTestHarness, 'Run through tests/run-in-electron.js');
  const { copy, photoHash } = matrixSource();
  const protocol = { ...(values.sdr ? { lane: 'sdr' } : {}), recipe: RECIPE, controls: cells, ...(values['light-grade'] ? { lightGrade: true } : {}), ...(values.pass1 ? { detailHslLocal: false } : {}),
    ...(values['scope-study'] ? { scopeTiming: 'Input generation, picture publication, scope bins/draw and next animation frame' } : {}),
    ...(displayTransport ? { denoise: false, displayTransport: true } : {}), tickMs: TICK_MS, ticks: TICKS, settleTimeoutMs: CELL_LIMIT,
    warmPolicy: 'One fresh source session, authored stack, exact-idle before each gesture. Restore the same values between rows, retain app caches. Cold Fit Enable is first use of Clean Grain in a fresh profile after RAW and the non-Denoise grade settle. Warm Fit Enable re-enables after an off settle without clearing caches.',
    viewport: 'Centered scroll position after every zoom/scope block', appMemoryNominalSampleMs: 500,
    comparisonNoise: 'With one gesture per cell, recheck nontrivial changes larger than 15% and 30 ms before attributing a timing delta.' };
  const protocolHash = sha(JSON.stringify(protocol));
  if (before) {
    assert.ok(baselineEligible(before), "Comparison baseline lacks complete, verified exact pictures or valid memory evidence");
    assert.equal(before.protocolHash, protocolHash, 'Incompatible comparison recipe or gesture protocol');
    assert.equal(before.photoHash, photoHash, 'Incompatible comparison RAW');
  }
  const report = { schema: 1, date: new Date().toISOString(), revision: execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
    photo: PHOTO, photoHash, protocol, protocolHash, cells: [], expected: cells.length, errors: [], complete: false, baselineEligible: false,
    machine: { platform: process.platform, chip: os.cpus()[0].model.trim(), ramGiB: os.totalmem() / 2**30 } };
  fs.mkdirSync(output, { recursive: true });
  const save = () => {
    report.durationSeconds = Math.round((performance.now() - started) / 100) / 10;
    if (passProbePath) {
      fs.mkdirSync(path.dirname(passProbePath), { recursive: true });
      fs.writeFileSync(passProbePath, JSON.stringify({ machine: report.machine, cells: passProbeCells }));
      return;
    }
    fs.writeFileSync(path.join(output, 'matrix.json'), JSON.stringify(report));
    const html = render(report, before);
    assert.ok(Buffer.byteLength(html) < 5e6, 'Heatmap exceeds 5 MB');
    fs.writeFileSync(path.join(output, 'index.html'), html);
  };
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on('pageerror', e => report.errors.push(e.message));
    if (displayTransport) {
      const requests = report.displaySourceRequests = [];
      page.on('response', response => {
        const url = new URL(response.url());
        const type = url.pathname.match(/\/(source-tile|proxy|proxy-stream)\/hdr$/)?.[1];
        const edge = Number(url.searchParams.get('long_edge'));
        if (type && edge > 4096) requests.push({ type, edge, status: response.status(),
          sourceLevel: response.headers()['x-source-level-state'] });
      });
    }
    await page.addInitScript(installOpenMemoryObserver);
    if (passProbePath) await page.addInitScript(require('./gpu-pass-probe.cjs').installGpuPassProbe);
    await page.goto(process.env.HDR_FINISHER_URL, { waitUntil: 'networkidle' });
    // Match an explicitly compared receipt's Grain pattern as well as its controls.
    const grainSeed = before?.authored?.adjustments?.shared?.film_grain_seed ?? (values['denoise-sliders'] ? 5678 : null);
    const recipe = await openAndAuthor(page, copy, values.pass1, false, grainSeed, values['light-grade'], values.sdr ? 'sdr' : 'hdr');
    const checkLayers = values['release-samples'];
    if (checkLayers) assert.equal(await page.evaluate(() => window.HDRDenoiseQuality?.preparedGrain), true);
    report.authored = recipe;
    if (before) assert.deepEqual(comparableRecipe(recipe), comparableRecipe(baselineRecipe(before.authored)), 'Incompatible applied grade recipe');
    Object.assign(report.machine, await page.evaluate(() => ({ window: [outerWidth,outerHeight], dpr: devicePixelRatio,
      gpuBudgetBytes: state.gpuPreview.memoryBudgetBytes(), adapter: state.gpuPreview.diagnosticsSnapshot().adapter,
      source: [state.session.source.width, state.session.source.height] })));
    assert.deepEqual(report.machine.window, [1408,794]);
    assert.equal(report.machine.dpr, 2);
    assert.ok(report.machine.gpuBudgetBytes <= 2**31);
    if (before) for (const field of ['platform','chip','ramGiB','window','dpr','gpuBudgetBytes','source']) {
      assert.deepEqual(report.machine[field], before.machine[field], `Incompatible comparison machine field: ${field}`);
    }
    if (!displayTransport && selected[0].id !== 'clean-enable-cold') {
      const enableStart = performance.now();
      await page.evaluate(() => setDenoiseEnabled(true));
      await ready(page, 60_000);
      report.initialDenoiseToIdleMs = performance.now() - enableStart;
    }
    let block, viewport;
    for (const [index, c] of selected.entries()) {
      await page.evaluate(key => { __realtimeMatrix.phase = 'position / prepare ' + key; }, c.key);
      assert.ok(performance.now() - started < RUN_LIMIT, 'Stopped before the matrix wall-time budget');
      if (block !== c.zoom + c.scopes) {
        viewport = await position(page, c.zoom, c.scopes);
        block = c.zoom + c.scopes;
      }
      const locator = await prepare(page, c);
      const stem = `${c.zoom}-${c.id}`;
      if (checkLayers) await releaseSample(page, output, stem, 'before');
      const beforeValue = ['range','select'].includes(c.type) ? await locator.inputValue() : null;
      const grainBefore = (values.pass2 || study) && await page.evaluate(() => ({
        hits: state.gpuPreview.denoiseTileCounters.hits + (state.gpuPreview.gestureCounters?.reducedHits || 0),
        resolves: state.gpuPreview.denoiseCounters.resolveCalls,
      }));
      await page.evaluate(c => __realtimeMatrix.start(c), { ...c, scopeStudy: Boolean(values['scope-study']),
        denoiseControl: c.group === 'clean' && c.type === 'range' ? CLEAN_CONTROL_FIELDS[c.id.slice('clean-'.length)] : null });
      if (passProbePath) await page.evaluate(() => __gpuPassProbe.start());
      let failure = null;
      let sample = null;
      try {
        await gesture(page, locator, c, values['release-samples'] ? async () => {
          await page.evaluate(() => { __realtimeMatrix.row.sampleHoldAt = performance.now(); });
          await page.waitForFunction(() => state.acceptedPresentation?.gradeKey === currentWholeFrameKey(state.currentView)
            && state.acceptedPresentation.schedulerTier === 'interactive' && !state.gpuDraftInFlight, null, { timeout: 8000 });
          sample = await releaseSample(page, output, stem, 'held');
        } : null);
        await page.waitForFunction(() => __realtimeMatrix.done(), null, { timeout: CELL_LIMIT });
        if (values['scope-study'] && c.scopes !== 'collapsed') {
          await page.waitForFunction(() => __realtimeMatrix.settledScopeOnFrame(), null, { timeout: CELL_LIMIT });
          await page.waitForFunction(() => __realtimeMatrix.settledPeakOnFrame(), null, { timeout: CELL_LIMIT });
        }
      } catch (error) { failure = error.message.split('\n')[0]; }
      const raw = await page.evaluate(() => __realtimeMatrix.finish());
      if (passProbePath) {
        await ready(page, 35_000);
        const probe = await page.evaluate(async () => {
          await __gpuPassProbe.stop();
          return { rows: __gpuPassProbe.rows.splice(0), errors: __gpuPassProbe.errors.splice(0) };
        });
        assert.deepEqual(probe.errors, []);
        assert.ok(probe.rows.length, 'No GPU timestamps captured');
        passProbeCells.push({ key: c.key, start: raw.start, first: raw.first, release: raw.release,
          draws: raw.draws, spans: raw.spans, ...probe,
          scopeRequests: raw.spans.filter(span => span.kind === 'GPU scope request/readback') });
      }
      const afterValue = beforeValue === null ? null : await locator.inputValue();
      const cell = { ...summarize(raw), viewport, failure, controlValues: beforeValue === null ? null : [beforeValue, afterValue],
        loadingDuringDrag: raw.loadingDuringDrag };
      if (checkLayers) {
        assert.equal(raw.last.lane, values.sdr ? 'sdr' : 'hdr');
        assert.ok(sample && !failure && cell.exact && !cell.fallbacks.length, failure || 'Expected exact GPU release');
      }
      if (sample && !failure) await releaseSample(page, output, stem, 'settled', sample);
      if (checkLayers && sample && !failure) {
        const read = side => fs.readFileSync(path.join(output, `${stem}-${side}.${sample.region ? 'rgba' : 'png'}`));
        const held = read('held');
        assert(!held.equals(read('before')), `Prepared slider left the picture unchanged at ${c.key}`);
        assert(held.equals(read('settled')), `Prepared slider changed pixels on release at ${c.key}`);
      }
      if (values['settled-hash'] && !failure && (Number(c.zoom) >= 100
          || (values['denoise-sliders'] && Number(c.zoom) > 0))) cell.settledPicture = await settledPictureHash(page);
      if ((values.pass2 || study) && !failure && c.scopes === 'histogram') {
        await page.waitForFunction(() => scopePresentationMatches(state.scopeResultPresentation, 'hdr')
          && els.scopeFreshness.textContent === 'Settled', null, { timeout: CELL_LIMIT });
        cell.scopeSettled = true;
        cell.denoiseWork = await page.evaluate(before => ({
          hits: state.gpuPreview.denoiseTileCounters.hits + (state.gpuPreview.gestureCounters?.reducedHits || 0) - before.hits,
          resolves: state.gpuPreview.denoiseCounters.resolveCalls - before.resolves,
        }), grainBefore);
      }
      if (beforeValue !== null) assert.notEqual(afterValue, beforeValue, `Control did not change: ${c.key} ${failure ?? ''}`);
      assert.ok(raw.inputs > 0, `No intended control input for ${c.key}: ${failure || 'not observed'}`);
      report.cells.push(cell);
      console.log(JSON.stringify({ key: c.key, fps: cell.fps, worst: cell.worstMs, firstLive: cell.firstLiveMs,
        releaseToExact: cell.finalPictureMs, settle: cell.settleMs,
        draws: cell.liveDraws, inputs: cell.inputs, edge: raw.last.edge, exact: raw.last.exact, pending: raw.last.pending, failure }));
      save();
      if ((values.pass2 || study) && c.id === 'clean-evenness' && c.zoom === '400' && !cell.failure) {
        report.evennessZoomOut = await evennessZoomOut(page, study);
        block = null;
        console.log(JSON.stringify({ evennessZoomOut: report.evennessZoomOut }));
        save();
      }
      await page.evaluate(key => { __realtimeMatrix.phase = 'restore ' + key; }, c.key);
      // A paired Large → Small row is the restoration gesture. Filtered
      // runs missing one half still prepare the same starting size.
      if (c.id !== 'clean-size' || selected[index + 1]?.id !== 'clean-size-small') await restore(page, c, recipe);
    }
    report.complete = !filter && report.cells.length === cells.length;
    report.memoryObserver = await page.evaluate(() => __realtimeMatrix.memoryObserver);
    report.baselineEligible = baselineEligible(report);
    save();
    assert.deepEqual(report.errors, [], 'Grade renderer errors');
    assert.deepEqual(report.cells.filter(c => c.control.startsWith('clean-') && c.type === 'range'
      && (!c.liveDraws || c.loadingDuringDrag.length)).map(c => [c.key, c.liveDraws, c.loadingDuringDrag]), [],
    'Clean Grain sliders must draw during the gesture without a loading message');
    if (displayTransport) {
      const { peakBytes, peakAllocatorBytes } = report.memoryObserver;
      assert.ok(peakBytes > 0 && peakBytes <= 4e9 && peakAllocatorBytes <= 2 ** 31);
      assert.ok(report.cells.every(c => c.exact && !c.failure && !c.fallbacks.length), 'Expected exact GPU viewport');
      const windows = report.displaySourceRequests.filter(r => r.sourceLevel === 'display-window' && r.status === 200);
      assert.ok(windows.length > 1, 'Expected a bounded display probe and at least one source strip');
      assert.ok(report.displaySourceRequests.every(r => r.type === 'source-tile' && r.status !== 507),
        'A display-grid viewport must not request a full source or hit its memory guard');
    }
    if (values.pass1) assert.deepEqual(report.cells.filter(c => c.failure).map(c => [c.key, c.failure]), [],
      'Focused Film and medium-zoom Grade gestures must reach exact settle');
    if (values['scope-study']) assert.deepEqual(report.cells.filter(c => c.failure || !c.exact).map(c => [c.key, c.failure]), [],
      'Every Scope study gesture must reach a matching settled picture and, when open, scope');
    if (report.complete) {
      const { samples, peakBytes, peakAllocatorBytes } = report.memoryObserver;
      assert.ok(samples > 0 && peakBytes <= 4e9, `Whole session app footprint: ${peakBytes} bytes`);
      assert.ok(peakAllocatorBytes <= 2 ** 31, `Whole session allocator high-water: ${peakAllocatorBytes} bytes`);
    }
    if (report.complete) assert.ok(report.baselineEligible,
      'Collection finished without verifying every exact picture. See matrix.json for diagnostics.');
    if (report.baselineEligible && !comparison) fs.writeFileSync(baselinePath, JSON.stringify(report), { flag: 'wx' });
  } finally { await browser.close(); }
}

module.exports = { ZOOMS, CONTROLS, RECIPE, releaseSample, matrixSource, openAndAuthor, position, prepare, gesture, ready, settledPictureHash,
  exposure: CONTROLS.find(control => control.id === 'exposure'),
  filmFinishControls: CONTROLS.filter(control => ['print', 'bloom', 'halation'].includes(control.id)),
  filmGrain: CONTROLS.find(control => control.id === 'film-grain') };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
