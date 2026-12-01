const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function control(value = '') {
  const attributes = new Map();
  const classes = new Set();
  const listeners = new Map();
  return {value, checked: false, disabled: true, dataset: {}, options: [],
    classList: {toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); },
      add(name) { classes.add(name); }, contains(name) { return classes.has(name); }},
    setAttribute(name, text) { attributes.set(name, text); },
    getAttribute(name) { return attributes.get(name) || null; },
    addEventListener(name, listener) { listeners.set(name, listener); },
    emit(name, target = this) { return listeners.get(name)?.({ target }); },
    matches() { return true; },
    querySelectorAll() { return []; }, querySelector() { return null; }};
}

function context() {
  const names = ['rawSettingsSection', 'rawSettingsPanel', 'rawSettingsToggle', 'rawHighlightGroup',
    'rawPixelCleanupGroup', 'rawRemoveHotPixels', 'rawEvenOutSpecks', 'rawSpeckThreshold', 'rawSpeckThresholdRow', 'rawSpeckThresholdValue', 'lensMode', 'lensDistortion', 'lensChromaticAberration',
    'lensVignetting', 'lensFocal', 'lensAperture', 'lensDistance', 'manualLensControls', 'lensSettingsNote',
    'lensProfile', 'lensProfileSearch', 'applyRawSettings', 'rawHighlightMethod', 'rawHighlightThreshold', 'rawHighlightThresholdValue',
    'rawEdgeColourExpand', 'rawHighlightBypass'];
  const els = Object.fromEntries(names.map(name => [name, control()]));
  els.rawPixelCleanupGroup.querySelectorAll = () => [els.rawRemoveHotPixels, els.rawEvenOutSpecks, els.rawSpeckThreshold];
  els.lensProfile.append = option => els.lensProfile.options.push(option);
  Object.defineProperty(els.lensProfile, 'innerHTML', {set() { this.options = []; }});
  const state = {rawSettingsOpen: false, lensProfileGeneration: 0, editDocument: {source: {raw_import_settings: {
    pixel_cleanup: {remove_hot_pixels: true, even_out_specks: true, speck_threshold: 3.2}, highlight_reconstruction: {enabled: true, method: 'edge_colour_v1',
      clipping_threshold: 1.1, edge_colour_expand_percent: 1.5}}}}};
  const result = {els, state, document: {createElement: () => control()},
    window: {setTimeout, clearTimeout},
    fetch: async () => ({ok: true}), safeJson: async () => ({profiles: []}),
    isRawSession: session => session?.raw === true,
    renderRawHighlightState() {}, optionalPositiveNumber: value => Number(value) || null,
    loadLensProfiles() {}, updateRangeVisual() {}};
  vm.createContext(result);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../frontend/session-import.js'), 'utf8'), result);
  return result;
}

test('Pixel cleanup is enabled only for supported Bayer RAW and restores saved state', () => {
  const fixture = context();
  const {els} = fixture;
  fixture.renderRawImportControls({raw: true, session_id: 'bayer', source: {suffix: '.arw'},
    metadata: {extra: {raw_pipeline: 'camera_linear_signed_ahd_opposed_v3', raw_pixel_cleanup: {supported: true}}}});
  assert.equal(els.rawRemoveHotPixels.disabled, false);
  assert.equal(els.rawRemoveHotPixels.checked, true);
  assert.equal(els.rawEvenOutSpecks.checked, true);
  assert.equal(els.rawSpeckThreshold.disabled, false);
  assert.equal(els.rawSpeckThreshold.value, '3.2');
  assert.equal(els.rawSpeckThresholdValue.textContent, '×3.2');
  assert.equal(els.rawSpeckThresholdRow.hidden, false);
  assert.equal(els.rawHighlightMethod.value, 'edge_colour_v1');
  assert.equal(els.rawEdgeColourExpand.value, '1.5');
  for (const session of [null, {raw: false, source: {suffix: '.png'}, metadata: {}}, {raw: true, source: {suffix: '.raf'},
    metadata: {extra: {raw_pixel_cleanup: {supported: false}}}}, {raw: true, source: {suffix: '.dng'},
    metadata: {extra: {raw_mosaiced: false}}}]) {
    fixture.renderRawImportControls(session);
    assert.equal(els.rawRemoveHotPixels.disabled, true);
    assert.equal(els.rawEvenOutSpecks.disabled, true);
    assert.equal(els.rawSpeckThreshold.disabled, true);
    assert.match(els.rawPixelCleanupGroup.title, /Bayer.*X-Trans.*linear DNG/);
  }
});

test('RAW payload carries the checkbox without changing other development controls', () => {
  const fixture = context();
  fixture.els.rawHighlightMethod.value = 'edge_colour_v1';
  fixture.els.rawHighlightThreshold.value = '1.1';
  fixture.els.rawEdgeColourExpand.value = '1.5';
  fixture.els.lensMode.value = 'off';
  fixture.els.rawRemoveHotPixels.checked = true;
  const on = fixture.rawImportSettingsPayload();
  fixture.els.rawRemoveHotPixels.checked = false;
  const off = fixture.rawImportSettingsPayload();
  assert.equal(on.pixel_cleanup.remove_hot_pixels, true);
  assert.equal(off.pixel_cleanup.remove_hot_pixels, false);
  assert.equal(on.highlight_reconstruction.method, 'edge_colour_v1');
  assert.equal(on.highlight_reconstruction.edge_colour_expand_percent, 1.5);
  delete on.pixel_cleanup; delete off.pixel_cleanup;
  assert.deepEqual(on, off);
});


test('Missing saved cleanup fields mean on and the threshold round trips', () => {
  const fixture = context();
  const {els, state} = fixture;
  state.editDocument.source.raw_import_settings.pixel_cleanup = {};
  fixture.renderRawImportControls({raw: true, session_id: 'bayer', source: {suffix: '.arw'},
    metadata: {extra: {raw_pixel_cleanup: {supported: true}}}});
  // Steve, November 25: both cleanup options are on by default.
  assert.equal(els.rawRemoveHotPixels.checked, true);
  assert.equal(els.rawEvenOutSpecks.checked, true);
  assert.equal(els.rawSpeckThresholdRow.hidden, false);
  assert.equal(els.rawSpeckThreshold.value, '2.5');
  els.rawEvenOutSpecks.checked = false;
  fixture.renderRawSpeckControls();
  assert.equal(els.rawSpeckThresholdRow.hidden, true);
  els.rawEvenOutSpecks.checked = true;
  els.rawSpeckThreshold.value = '4';
  fixture.renderRawSpeckControls();
  assert.equal(els.rawSpeckThresholdRow.hidden, false);
  assert.equal(els.rawSpeckThresholdValue.textContent, '×4.0');
  const payload = fixture.rawImportSettingsPayload();
  assert.equal(payload.pixel_cleanup.even_out_specks, true);
  assert.equal(payload.pixel_cleanup.speck_threshold, 4);
});


test('same-session RAW restore resets highlights but an unrelated repaint keeps a draft', () => {
  const fixture = context();
  const {els, state} = fixture;
  const session = {raw: true, session_id: 'bayer', source: {suffix: '.arw'},
    metadata: {extra: {raw_pipeline: 'camera_linear_signed_ahd_opposed_v3'}}};
  fixture.renderRawImportControls(session);
  els.rawHighlightThreshold.value = '1.2';
  fixture.renderRawImportControls(session);
  assert.equal(els.rawHighlightThreshold.value, '1.2');

  const restored = {enabled: false, method: 'opposed_color_v1', clipping_threshold: .95, edge_colour_expand_percent: .25};
  state.editDocument.source.raw_import_settings.highlight_reconstruction = restored;
  fixture.renderRawImportControls(session);
  assert.equal(els.rawHighlightThreshold.value, '0.95');
  assert.equal(els.rawHighlightMethod.value, 'opposed_color_v1');
  assert.equal(els.rawEdgeColourExpand.value, '0.25');
  assert.deepEqual(JSON.parse(JSON.stringify(fixture.rawImportSettingsPayload().highlight_reconstruction)), restored);
});


test('new RAW selects its saved manual Lensfun profile outside the current search', async () => {
  const fixture = context();
  const {els, state} = fixture;
  const first = 'Camera|One|Mount|Lens|First';
  const second = 'Camera|Two|Mount|Lens|Second';
  const settings = state.editDocument.source.raw_import_settings;
  function open(id, profile_id) {
    settings.lens = {mode: 'manual', profile_id, distortion: true};
    fixture.renderRawImportControls({raw: true, session_id: id, source: {suffix: '.arw'}, metadata: {extra: {}}});
  }
  open('one', first);
  const formerSearch = fixture.loadLensProfiles();
  open('two', second);
  await Promise.all([formerSearch, fixture.loadLensProfiles()]);
  assert.equal(els.lensProfile.value, second);
  assert.ok(els.lensProfile.options.some(option => option.value === second));

  els.lensProfile.value = first;
  els.lensDistortion.checked = false;
  assert.equal(fixture.rawImportSettingsPayload({includeDevelopmentDraft: false}).lens.profile_id, second);
  assert.equal(fixture.rawImportSettingsPayload({includeDevelopmentDraft: false}).lens.distortion, true);
  assert.equal(fixture.rawImportSettingsPayload().lens.profile_id, first);
});

test('RAW development stays pending on all control edits until one batch is applied', async () => {
  const fixture = context();
  const {els, state} = fixture;
  const session = state.session = {session_id: 'bayer', source: {suffix: '.arw'},
    metadata: {extra: {raw_pixel_cleanup: {supported: true}}}};
  const settings = state.editDocument.source.raw_import_settings;
  settings.lens = {mode: 'auto', profile_id: 'Auto result', database_version: 'bundled'};
  let grants = 0;
  const jobs = [];
  Object.assign(fixture, {
    desktop: {grantSourcePath: async path => { grants++; return {path}; }},
    sourcePathForClipboard: () => '/photos/bayer.arw',
    openStagedDesktopSource(selection) {
      jobs.push(selection.rawImportSettings);
      Object.assign(settings, selection.rawImportSettings);
      fixture.renderRawImportControls(session);
    },
  });
  fixture.bindRawDevelopmentControls();
  fixture.renderRawImportControls(session);
  const pressed = () => els.applyRawSettings.getAttribute('aria-pressed');
  assert.equal(pressed(), 'true');
  await els.applyRawSettings.emit('click');
  assert.equal(grants, 0, 'already applied does not request a source grant');

  const input = (name, property, value, event = 'input') => {
    els[name][property] = value;
    els.rawSettingsPanel.emit(event, els[name]);
  };
  for (const [name, property, value] of [
    ['rawRemoveHotPixels', 'checked', false],
    ['rawEvenOutSpecks', 'checked', false],
    ['rawSpeckThreshold', 'value', '3.5'],
    ['lensMode', 'value', 'off'],
    ['lensDistortion', 'checked', false],
    ['lensChromaticAberration', 'checked', false],
    ['lensVignetting', 'checked', false],
    ['lensFocal', 'value', '50'],
    ['lensAperture', 'value', '4'],
    ['lensDistance', 'value', '2'],
  ]) {
    const previous = els[name][property];
    input(name, property, value);
    assert.equal(pressed(), 'false', name);
    input(name, property, previous, 'change');
    assert.equal(pressed(), 'true', name);
  }
  input('rawRemoveHotPixels', 'checked', false, 'change');
  input('rawSpeckThreshold', 'value', '3.4', 'change');
  input('rawEvenOutSpecks', 'checked', false, 'change');
  input('lensMode', 'value', 'off', 'change');
  assert.equal(els.rawSpeckThresholdValue.textContent, '×3.4');
  assert.equal(els.rawSpeckThresholdRow.hidden, true);
  assert.equal(jobs.length, 0);
  assert.equal(grants, 0);
  fixture.renderRawImportControls(session);
  assert.equal(pressed(), 'false', 'repainting unrelated controls keeps the draft');

  const submitted = els.applyRawSettings.emit('click');
  assert.equal(els.applyRawSettings.disabled, true);
  await els.applyRawSettings.emit('click');
  await submitted;
  assert.equal(grants, 1);
  assert.equal(jobs.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(jobs[0].pixel_cleanup)), {
    remove_hot_pixels: false, even_out_specks: false, speck_threshold: 3.4,
  });
  assert.equal(jobs[0].lens.mode, 'off');
  assert.equal(pressed(), 'true');
  assert.equal(els.applyRawSettings.disabled, false);
  fixture.renderRawImportControls({source: {suffix: '.png'}});
  assert.equal(pressed(), 'false');
  assert.equal(els.applyRawSettings.disabled, true);
});

test('applying RAW highlight reconstruction leaves pending source development alone', async () => {
  const fixture = context();
  const {els, state} = fixture;
  state.session = {session_id: 'bayer', source: {suffix: '.arw'}, metadata: {extra: {}}};
  state.editDocument.source.raw_import_settings.lens = {mode: 'auto'};
  fixture.renderRawImportControls(state.session);
  els.rawRemoveHotPixels.checked = false;
  els.lensMode.value = 'off';
  els.rawHighlightThreshold.value = '1.2';
  fixture.renderRawDevelopmentDraft();
  let job;
  Object.assign(fixture, {
    desktop: {grantSourcePath: async path => ({path})},
    sourcePathForClipboard: () => '/photos/bayer.arw',
    openStagedDesktopSource(selection) {
      job = selection.rawImportSettings;
      state.editDocument.source.raw_import_settings = job;
      fixture.renderRawImportControls(state.session);
    },
  });
  await fixture.applyRawImportSettings({includeDevelopmentDraft: false});
  assert.equal(job.highlight_reconstruction.clipping_threshold, 1.2);
  assert.equal(job.pixel_cleanup.remove_hot_pixels, true);
  assert.equal(job.lens.mode, 'auto');
  assert.equal(els.rawRemoveHotPixels.checked, false);
  assert.equal(els.lensMode.value, 'off');
  assert.equal(els.applyRawSettings.getAttribute('aria-pressed'), 'false');
});
