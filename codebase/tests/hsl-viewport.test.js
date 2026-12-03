const assert = require('node:assert/strict');
const { test } = require('node:test');
const vm = require('node:vm');
const { declarations } = require('./frontend-source.js');

test('2x selection requests the clipped viewport and places its cropped overlay in full-photo coordinates', () => {
  const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  const photo = { getBoundingClientRect: () => rect(-600, -400, 3000, 2000) };
  const pane = { getBoundingClientRect: () => rect(300, 100, 800, 600) };
  const image = { hslOwner: {}, style: {} };
  let scheduled;
  const context = vm.createContext({ devicePixelRatio: 2, activePreviewElement: () => photo,
    els: { previewPrimaryPane: pane, dropzone: pane }, state: { activeWorkflow: 'grade' }, hslUI: {},
    document: { getElementById: () => image }, previewIsVisible: () => true,
    clearTimeout() {}, setTimeout: callback => { scheduled = callback; } });
  vm.runInContext(declarations('hslVisibleRect', 'hslPlaceOverlay'), context);
  const region = context.hslVisibleRect();
  assert.equal(region.x, .3);
  assert.equal(region.y, .25);
  assert.equal(region.width, 800 / 3000);
  assert.equal(region.height, .3);
  image.hslRegion = region;
  context.hslPlaceOverlay();
  assert.deepEqual(image.style, { left: '0px', top: '0px', width: '800px', height: '600px' });
  assert.equal(scheduled, undefined);
  photo.getBoundingClientRect = () => rect(-700, -400, 3000, 2000);
  context.hslPlaceOverlay();
  assert.equal(image.style.left, '-100px');
  assert.equal(typeof scheduled, 'function');
  scheduled = undefined;
  image.hslOwner.selectionRequest = 2;
  context.hslPlaceOverlay();
  assert.equal(scheduled, undefined, 'Pan does not flood an in-flight selection request');
});

test('selection keeps the last bitmap until the next decodes and ignores a cleared response', async () => {
  let active;
  const button = { getAttribute: () => 'true', setAttribute() {} };
  const ui = { scope: 'global', host: { querySelector: () => button } };
  let deliver;
  let decode;
  const requests = [];
  const recipe = {ranges:[{center:10,width:16,feather:12}]};
  const previous = { bitmap: 'previous', width: 8, height: 8, remove: () => { active = null; },
    getContext: () => ({ drawImage: image => { previous.bitmap = image.src; } }) };
  active = previous;
  const stage = { exposure: 0 };
  let refresh;
  const context = vm.createContext({ state: { session: { session_id: 'photo' }, activeWorkflow: 'grade',
    currentView: 'hdr', gradeMode: 'global', adjustments: { hdr: stage } },
    hslUI: { panels: [ui], overlayRevision: 0, identity: 'photo:hdr:global:undefined', nativePaints: 0 },
    setTimeout: cb => { refresh = cb; },
    document: { getElementById: () => active, createElement: () => ({ naturalWidth: 8, naturalHeight: 8,
      decode: () => new Promise(resolve => { decode = resolve; }) }) },
    els: { previewPrimaryPane: { append: image => { active = image; } } }, clearTimeout() {},
    hslBypassed: () => false, hslChannel: () => ({ id:'red',recipe }), hslVisibleRect: () => null,
    selectedLocal: () => null, hslOwner: () => stage, hslSync() {}, syncPhotoPickCursor() {},
    hslFetchStage: (_ui, _points, request, {draft}) => {
      const {selection_recipe, long_edge} = request();
      requests.push([selection_recipe.ranges[0].width, long_edge, draft]);
      return new Promise(resolve => { deliver = resolve; });
    }, hslPlaceOverlay() {}, previewIsVisible: () => true,
    hslNotice: (_ui, message) => assert.fail(message) });
  vm.runInContext(declarations('hslDownstreamKeys', 'hslGlobalDenoiseControls', 'hslGlobalSelectionKey', 'refreshHslSelection', 'stablePreviewJson', 'renderHslPanels', 'hslNativeChannel', 'hslSelection', 'hslQueueCpuSelection', 'hslDrainSelection', 'hslRenderSelection', 'hslPaintSelection', 'hslClearSelection'), context);
  const first = context.hslSelection(ui);
  assert.equal(active, previous);
  deliver({ selection_overlay: 'valid-png' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(active.bitmap, 'previous', 'Fetch completion must not clear the old bitmap before decode');
  decode();await first;
  assert.equal(active, previous);
  assert.equal(active.bitmap, 'valid-png');
  recipe.saturation = 20;
  stage.color_grading = { shadows: { saturation: 35 } };
  stage.vignette = { amount: -20 };
  context.state.editRevision = 2;
  context.hslSelection(ui);
  assert.equal(requests.length, 1, 'Unchanged coverage on release needs no request');
  context.renderHslPanels();
  assert.equal(refresh, undefined, 'Downstream edits do not schedule an overlay refresh');
  stage.exposure = .5;
  context.renderHslPanels();
  assert.equal(typeof refresh, 'function', 'An upstream edit does schedule an overlay refresh');
  const live = context.hslSelection(ui, {draft:true});
  recipe.ranges[0].width = 20;
  context.hslSelection(ui, {draft:true});
  recipe.ranges[0].width = 30;
  context.hslSelection(ui, {draft:true});
  assert.deepEqual(requests, [[16,1600,false],[16,640,true]], 'At most one live request in flight');
  deliver({selection_overlay:'first-drag-png'});
  await new Promise(resolve => setImmediate(resolve));
  decode();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(active.bitmap,'first-drag-png','The picture updates even while inputs are still arriving');
  assert.deepEqual(requests.at(-1), [30,640,true], 'Only the newest pending recipe is fetched');
  context.hslSelection(ui); // releasing the drag replaces the pending draft with a detailed result
  deliver({selection_overlay:'late-drag-png'});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(active.bitmap,'first-drag-png','No late draft replaces the overlay after release');
  assert.deepEqual(requests.at(-1), [30,1600,false]);
  deliver({selection_overlay:'settled-png'});
  await new Promise(resolve => setImmediate(resolve));
  decode();await live;
  assert.equal(active.bitmap,'settled-png');
  const second = context.hslSelection(ui, { force: true });
  context.hslClearSelection();
  deliver({ selection_overlay: 'stale-png' });await second;
  assert.equal(active, null, 'A late response cannot resurrect a cleared selection');
});

test('Global HSL release does not launch CPU fallback while settled GPU render is queued', async () => {
  const button = { getAttribute: () => 'true', setAttribute() {} };
  const ui = { scope: 'global', channel: 'red', gesture: false, host: { querySelector: () => button } };
  const recipe = { ranges: [{ center: 10, width: 16, feather: 12 }], hue: 20, saturation: 0, luminance: 0, uniformity: 0, opacity: 100 };
  const stage = { exposure: 0, hsl_section_enabled: true, hsl: { channels: [{ id: 'red', kind: 'preset', recipe }] } };
  let cpuFallbacks = 0;
  const active = { hslNativeKey: null, hslNativeEdge: null };
  const context = vm.createContext({
    state: {
      session: { session_id: 'photo' }, activeWorkflow: 'grade', currentView: 'hdr',
      renderingMode: 'gpu', comparePeekActive: false,
      adjustments: { hdr: stage, sdr: { linked_to_hdr: true } },
      gpuPreview: { available: true, hslOverlayReadback: null },
      gpuDraftInFlight: Promise.resolve(),
      acceptedPresentation: { lane: 'hdr', exact: false, processedLongEdge: 4000 },
      previewScheduler: { settleTimer: 1, settleAfterFrame: null, settleTask: null, frameInFlight: false, frame: null },
    },
    HDRHSL: { active: () => true },
    valuesEqual: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    hslUI: { panels: [ui], overlayRevision: 1, nativePaints: 0 },
    document: { getElementById: () => active },
    hslBypassed: () => false, hslChannel: () => stage.hsl.channels[0],
    hslVisibleRect: () => null, selectedLocal: () => null, hslOwner: () => stage,
    hslQueueCpuSelection: () => { cpuFallbacks++; },
    renderGpuDraft: async () => true,
  });
  vm.runInContext(declarations('hslDownstreamKeys', 'hslGlobalDenoiseControls', 'hslGlobalSelectionKey', 'stablePreviewJson', 'hslNativeChannel', 'hslNativeOverlayRequest', 'hslSettleGpuSelection'), context);
  await context.hslSettleGpuSelection({ ui, revision: 1 });
  assert.equal(cpuFallbacks, 0, 'pending GPU settle must not trigger a premature CPU /hsl-sample fallback');
});

test('a narrow active channel refreshes the wide selection shown on the CPU', () => {
  const HDRHSL = require('../frontend/hsl-engine.js');
  const hsl = HDRHSL.defaultSettings();
  const yellow = hsl.channels.find(c => c.id === 'yellow');
  const red = hsl.channels.find(c => c.id === 'red');
  Object.assign(yellow.recipe, { edge_feather: 48, luminance: .8 });
  Object.assign(red.recipe, { edge_feather: 6 });
  const ui = { scope: 'global', host: { querySelector: () => ({ getAttribute: () => 'true' }) } };
  let scheduled;
  const requests = [];
  const context = vm.createContext({ HDRHSL,
    state: { session: { session_id: 'photo' }, currentView: 'hdr', adjustments: { hdr: {hsl, hsl_section_enabled:true} } },
    hslUI: { panels: [ui] }, hslChannel: () => yellow, hslBypassed: () => false,
    clearTimeout() {}, setTimeout: callback => { scheduled = callback; }, hslSelection: owner => requests.push(owner),
  });
  vm.runInContext(declarations('hslDownstreamKeys', 'hslGlobalDenoiseControls', 'hslGlobalSelectionKey',
    'refreshHslSelection', 'stablePreviewJson'), context);
  context.hslUI.selectionKey = context.hslGlobalSelectionKey(ui);
  red.recipe.edge_feather = 8;
  context.refreshHslSelection();
  assert.equal(scheduled, undefined, 'a neutral channel does not change coverage');
  red.recipe.luminance = .4;
  context.refreshHslSelection();
  assert.equal(typeof scheduled, 'function');
  scheduled();
  scheduled = undefined;
  red.recipe.luminance = .6;
  context.refreshHslSelection();
  assert.equal(scheduled, undefined, 'the narrow channel stays active');
  red.recipe.edge_feather = 48;
  context.refreshHslSelection();
  assert.equal(typeof scheduled, 'function');
  scheduled();
  assert.deepEqual(requests, [ui, ui]);
});
