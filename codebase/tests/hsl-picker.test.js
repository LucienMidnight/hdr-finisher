const assert = require('node:assert/strict');
const { test } = require('node:test');
const vm = require('node:vm');
const { frontendSource } = require('./frontend-source.js');
const HDRHSL = require('../frontend/hsl-engine.js');

function setup(dpr = 2) {
  const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  const photo = { getBoundingClientRect: () => rect(-600, -400, 3000, 2000) };
  const surface = { closest: () => null };
  const control = { closest: () => ({}) };
  const pane = { contains: target => target === surface, getBoundingClientRect: () => rect(300, 100, 800, 600) };
  let armed = false, cursor = '';
  pane.classList = { toggle(_name, value) { armed = value; } };
  pane.style = { setProperty(_name, value) { cursor = value; } };
  let collapsed = false;
  const stop = { hidden: false }, notice = { textContent: 'Picking' };
  const group = { classList: { toggle(_name, value) { collapsed = value; } }, querySelector: () => null };
  const host = { closest: () => collapsed ? group : null, querySelector: selector => selector === '.hsl-notice' ? notice : stop };
  const context = vm.createContext({ HDRHSL, structuredClone, devicePixelRatio: dpr,
    state: { session: { session_id: 'photo' }, currentView: 'hdr', activeWorkflow: 'grade', gradeMode: 'global', adjustments: { hdr: {} } },
    selectedLocal: () => null, selectedMaskLeaf: owner => owner?.leaf, localGizmoVisible: owner => Boolean(owner?.gizmo),
    getComputedStyle: () => ({ getPropertyValue: name => ({ '--compact-action-size': '26px', '--text': '#f2f2f2', '--inverse': '#0c0c0c' })[name] }),
    activePreviewElement: () => photo, els: { previewPrimaryPane: pane, dropzone: pane } });
  vm.runInContext(frontendSource('control-panel.js') + '\n' + frontendSource('mask-gestures.js') + '\n'
    + frontendSource('hsl-panel.js') + '\nglobalThis.ui = hslUI;', context);
  context.ui.picker = { scope: 'global', host };
  const event = (x, y, target = surface) => ({ clientX: x, clientY: y, button: 0, target,
    preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; } });
  return { context, event, control, group, stop, cursor: () => armed ? cursor : null };
}

for (const dpr of [1, 2]) test(`HSL picks visible image coordinates in CSS points at ${dpr}x, including pan`, () => {
  const { context, event } = setup(dpr);
  const pointer = event(900, 600);
  context.hslPickStart(pointer);
  assert.equal(context.ui.stroke.points[0].x, .5);
  assert.equal(context.ui.stroke.points[0].y, .5);
  assert.equal(pointer.prevented, true);
  context.hslPickMove(event(1050, 650));
  assert.equal(context.ui.stroke.points.length, 2);
  assert.equal(context.ui.stroke.points[1].x, .55);
  assert.equal(context.ui.stroke.points[1].y, .525);
});

test('armed HSL picker cannot steal controls underneath the offscreen image rectangle', () => {
  const { context, event, control } = setup();
  const pointer = event(200, 350, control);
  context.hslPickStart(pointer);
  assert.equal(context.ui.stroke, null);
  assert.equal(pointer.prevented, undefined);
  assert.equal(context.hslPoint(event(1200, 350)), null);
});

test('HSL picker ignores a floating control over the visible picture', () => {
  const { context, event, control } = setup();
  const pointer = event(900, 600, control);
  context.hslPickStart(pointer);
  assert.equal(context.ui.stroke, null);
  assert.equal(pointer.stopped, undefined);
});

test('oversized photo and pane rectangles are both clipped by the scrolling dropzone', () => {
  const { context, event } = setup();
  context.els.previewPrimaryPane.getBoundingClientRect = () => context.activePreviewElement().getBoundingClientRect();
  context.els.dropzone = { getBoundingClientRect: () => ({ left: 300, top: 100, right: 1100, bottom: 700 }) };
  assert.equal(context.hslPoint(event(1200, 350)), null);
  assert.equal(context.hslPoint(event(900, 600)).x, .5);
});

test('2x picker sends normalized coordinates and applies the returned colour to the selected channel', async () => {
  const { context, event } = setup();
  const recipe = HDRHSL.newRecipe();
  const channel = { id: 'red', kind: 'band', recipe };
  const ui = context.ui.picker;
  Object.assign(ui, { channel: 'red', mode: 'pick' });
  context.state.editRevision = 7;
  let saves = 0;
  let acknowledge;
  context.syncGlobalEditState = async () => { saves++; return true; };
  context.state.editCommandQueue = new Promise(resolve => { acknowledge = resolve; });
  context.localAdjustments = () => [];
  context.safeJson = response => response.json();
  context.hslNotice = (_ui, text) => { ui.notice = text; };
  context.hslChannel = () => channel;
  context.hslEdit = (_ui, change) => change();
  let body;
  context.fetch = async (_url, request) => {
    body = JSON.parse(request.body);
    return { ok: true, json: async () => ({ samples: [[.8, .1, .02]], edit_revision: 7 }) };
  };
  context.hslPickStart(event(900, 600));
  const pending = context.hslPickSamples(context.ui.stroke);
  await new Promise(setImmediate);
  assert.equal(saves, 1);
  assert.equal(body, undefined);
  acknowledge();
  await pending;
  assert.equal(saves, 1);
  assert.deepEqual(body.points, [{ x: .5, y: .5 }]);
  assert.equal(body.lane, 'hdr');
  assert.equal(body.edit_revision, 7);
  assert.equal(recipe.ranges.length, 1);
  assert.ok(Math.abs(recipe.ranges[0].center - HDRHSL.describe([.8, .1, .02]).hue) < 1e-10);
  assert.match(ui.notice, /Colours selected/);
});

for (const cancellation of ['stop', 'rearm', 'local', 'collapse', 'bypass']) test(`HSL discards a delayed colour sample after ${cancellation}`, async () => {
  const { context, event, group } = setup();
  const recipe = HDRHSL.newRecipe();
  const ui = context.ui.picker;
  Object.assign(ui, { channel: 'red', mode: 'pick', pickGeneration: 1 });
  context.syncGlobalEditState = async () => true;
  context.hslNotice = () => {};
  context.hslChannel = () => ({ id: 'red', kind: 'band', recipe });
  context.hslEdit = (_ui, change) => change();
  let finish;
  context.hslFetchStage = () => new Promise(resolve => { finish = resolve; });
  context.hslPickStart(event(900, 600));
  const pending = context.hslPickSamples(context.ui.stroke);
  await new Promise(setImmediate);
  if (cancellation === 'stop') context.stopHslPicking();
  if (cancellation === 'rearm') ui.pickGeneration += 1;
  if (cancellation === 'local') {
    ui.scope = 'local';
    context.selectedLocal = () => ({ id: 'another-local' });
  }
  if (cancellation === 'collapse') context.setControlGroupCollapsed(group, true);
  if (cancellation === 'bypass') context.state.adjustments.hdr.hsl_section_enabled = false;
  finish({ samples: [[.8, .1, .02]] });
  await pending;
  assert.equal(recipe.ranges.length, 0);
  assert.equal(ui.sampling, false);
});

test('collapsing HSL releases the photo cursor, cancels the stroke and does not rearm on reopening', () => {
  const { context, event, group, stop, cursor } = setup();
  context.syncPhotoPickCursor();
  assert.match(cursor(), /data:image\/svg\+xml/);
  context.hslPickStart(event(900, 600));
  assert.ok(context.ui.stroke);
  context.setControlGroupCollapsed(group, true);
  assert.equal(context.ui.picker, null);
  assert.equal(context.ui.stroke, null);
  assert.equal(stop.hidden, true);
  assert.equal(cursor(), null);
  for (const collapsed of [true, false]) {
    context.setControlGroupCollapsed(group, collapsed);
    const pointer = event(900, 600);
    context.hslPickStart(pointer);
    assert.equal(pointer.stopped, undefined);
    assert.equal(cursor(), null);
  }
});

test('photo cursor follows HSL and local range owners and clears on exit', () => {
  const { context, cursor } = setup();
  let local = null;
  context.selectedLocal = () => local;
  context.syncPhotoPickCursor();assert.match(cursor(), /4 22, crosshair$/);
  context.stopHslPicking();context.syncPhotoPickCursor();assert.equal(cursor(), null);
  local = {gizmo:true,leaf:{type:'hue_range'}};context.state.gradeMode = 'local';
  context.syncPhotoPickCursor();assert.match(cursor(), /crosshair$/);
  local.gizmo = false;context.syncPhotoPickCursor();assert.equal(cursor(), null);
  local.gizmo = true;local.leaf.type = 'luminance_range';context.syncPhotoPickCursor();assert.match(cursor(), /crosshair$/);
  local.enabled = false;context.syncPhotoPickCursor();assert.equal(cursor(), null);
  local.enabled = true;
  context.state.adjustments.shared = {local_adjustments_enabled:false};context.syncPhotoPickCursor();assert.equal(cursor(), null);
  context.state.adjustments.shared.local_adjustments_enabled = true;
  context.state.activeWorkflow = 'proof';context.syncPhotoPickCursor();assert.equal(cursor(), null);
  context.state.activeWorkflow = 'grade';context.state.session = null;context.syncPhotoPickCursor();assert.equal(cursor(), null);
});

test("Global HSL sends the shared Denoise and rejects a result after bypass", async () => {
  const { context } = setup();
  const controls = { method: "clean_grain", color_noise: .8 };
  const state = context.state;
  state.currentView = "sdr";
  state.denoise = { enabled: true, controls };
  state.denoiseRuntime = { sdr: { showOriginal: false } };
  context.localAdjustments = () => [];
  context.safeJson = response => response.body;
  let finish;
  let body;
  context.fetch = (_url, request) => {
    body = JSON.parse(request.body);
    return new Promise(resolve => { finish = () => resolve({ ok: true, body: { samples: [[1, 0, 0]] } }); });
  };
  const pending = context.hslFetchStage(context.ui.picker, [{ x: .5, y: .5 }], {}, { draft: true });
  assert.deepEqual(body.denoise_controls, controls);
  state.denoiseRuntime.sdr.showOriginal = true;
  finish();
  assert.equal(await pending, null);
  const bypassed = context.hslFetchStage(context.ui.picker, [{ x: .5, y: .5 }], {}, { draft: true });
  assert.equal(body.denoise_controls, null);
  finish();
  assert.deepEqual(await bypassed, { samples: [[1, 0, 0]] });
});

function setupSelection() {
  const { context } = setup();
  const recipe = HDRHSL.newRecipe();
  recipe.ranges = [{ center: 30, width: 20, feather: 10, subtract: false }];
  const ui = context.ui.picker, channel = { id: 'red', recipe };
  Object.assign(ui, { channel: 'red', gesture: true });
  const attributes = new Map([['aria-pressed', 'true']]);
  const button = { getAttribute: name => attributes.get(name), setAttribute: (name, value) => attributes.set(name, value) };
  ui.host = { querySelector: () => button };
  context.ui.panels = [ui];
  context.state.activeWorkflow = 'grade';
  const grade = { hsl: { channels: [channel] } };
  context.state.adjustments = { hdr: grade };
  context.state.gpuPreview = { available: true };
  context.stablePreviewJson = JSON.stringify;
  context.valuesEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  context.previewIsVisible = () => true;
  context.getComputedStyle = () => ({ getPropertyValue: () => '#ff0000' });
  context.hslNotice = () => {};
  context.clearTimeout = () => {};
  context.setTimeout = () => {};
  let canvas, appends = 0;
  const ctx = {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(4*w*h) }),
    putImageData: image => { ctx.alpha = image.data[3]; }, fillRect() {},
    drawImage: image => { ctx.alpha = image.src; },
  };
  context.els.previewPrimaryPane.append = node => { appends++; canvas = node; };
  context.document = {
    getElementById: () => canvas,
    createElement: tag => tag === 'img' ? {
      naturalWidth: 8, naturalHeight: 4, decode: async () => {},
    } : {
      style: {}, getContext: () => ctx, setAttribute() {}, remove: () => { canvas = undefined; },
    },
  };
  const atlas = { region: { x: 0, y: 0, width: 1, height: 1 }, width: 6, height: 4 };
  const native = () => context.hslNativeOverlayRequest('hdr', context.state.adjustments, 100);
  return { context, ui, button, recipe, grade, atlas, native, canvas: () => canvas, appends: () => appends, ctx };
}

test('Feather before a colour edit can paint through moving input but never across a source change or release', () => {
  const h = setupSelection();
  h.recipe.edge_feather = 12;
  const initial = h.native();
  h.recipe.edge_feather = 24;
  initial.publish(h.atlas, [31]);
  assert.equal(h.ctx.alpha, 31);
  const next = h.native();
  h.grade.exposure = 1;
  next.publish(h.atlas, [67]);
  assert.equal(h.ctx.alpha, 31);
  const previous = h.native();
  h.recipe.edge_feather = 48;
  h.ui.gesture = false;
  previous.publish(h.atlas, [99]);
  assert.equal(h.ctx.alpha, 31);
  h.native().publish(h.atlas, [103]);
  assert.equal(h.ctx.alpha, 103);
  assert.equal(h.appends(), 1);
});

test('Show Selection repaints CPU fallback in place and keeps the previous mask through a failed settle', async () => {
  const h = setupSelection();
  h.context.state.gpuPreview.available = false;
  h.context.hslFetchStage = async () => ({ selection_overlay: 23 });
  await h.context.hslSelection(h.ui, { draft: true });
  const first = h.canvas();
  assert.equal(h.ctx.alpha, 23);
  assert.equal(first.style.width, '3000px');
  let complete;
  h.context.hslFetchStage = () => new Promise(resolve => { complete = resolve; });
  const pending = h.context.hslSelection(h.ui, { draft: true });
  assert.equal(h.ctx.alpha, 23);
  complete({ selection_overlay: 67 });
  await pending;
  assert.equal(h.canvas(), first);
  assert.equal(h.appends(), 1);
  assert.equal(h.ctx.alpha, 67);
  h.context.hslFetchStage = async () => { throw Error('save raced'); };
  await h.context.hslSelection(h.ui, { force: true });
  assert.equal(h.canvas(), first);
  assert.equal(h.ctx.alpha, 67);
});

test('Show Selection keeps native pixels through delayed CPU drafts and clears on toggle or bypass', async () => {
  const h = setupSelection();
  h.context.state.gpuPreview.available = false;
  h.context.hslFetchStage = async () => ({ selection_overlay: 17 });
  await h.context.hslSelection(h.ui, { draft: true });
  const first = h.canvas();
  let complete, cpuCalls = 0;
  h.context.hslFetchStage = () => new Promise(resolve => { complete = resolve; cpuCalls++; });
  const pending = h.context.hslSelection(h.ui, { draft: true });
  h.context.state.gpuPreview.available = true;
  h.recipe.saturation = 20;
  h.context.hslSelection(h.ui, { draft: true });
  h.native().publish(h.atlas, [83]);
  complete({ selection_overlay: 34 });
  await pending;
  assert.equal(h.canvas(), first);
  assert.equal(h.ctx.alpha, 83);
  assert.equal(cpuCalls, 1);
  h.recipe.opacity = .8;
  const delayed = h.native();
  h.button.setAttribute('aria-pressed', 'false');
  h.context.hslSelection(h.ui);
  delayed.publish(h.atlas, [71]);
  assert.equal(h.canvas(), undefined);
  h.button.setAttribute('aria-pressed', 'true');
  h.native().publish(h.atlas, [19]);
  h.grade.hsl_section_enabled = false;
  h.context.refreshHslSelection();
  assert.equal(h.canvas(), undefined);
  assert.equal(h.button.getAttribute('aria-pressed'), 'false');
});
