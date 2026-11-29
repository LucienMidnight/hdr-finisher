const assert = require('node:assert/strict');
const { test } = require('node:test');
const vm = require('node:vm');
const { declarations } = require('./frontend-source');

function fixture(lane = 'hdr', layout = 'side-horizontal', method = 'clean_grain') {
  const state = { session: { session_id: 'photo', source: {} }, currentView: lane === 'hdr' ? 'sdr' : 'hdr',
    compareMode: 'lanes', compareLayout: layout, previewGeneration: { hdr: 1, sdr: 1 },
    denoise: { [lane]: { enabled: true, controls: { method } } }, denoiseRuntime: {},
    previewCache: {}, adjustments: {}, gpuPreparedLane: {}, gpuPreview: {
      // The real renderer can return an original when its selector belongs to
      // the active lane. A successful GPU draw alone is not a denoised result.
      renderTo: async (...args) => { events.push('original GPU'); gpuOptions = args.at(-1); return true; },
    } };
  const events = [];
  let finish, gpuOptions;
  const image = { style: { display: 'none' } };
  const canvas = { style: { display: 'none' } };
  const context = vm.createContext({ state, console,
    els: { comparisonImage: image, comparisonCanvas: canvas, previewSecondaryPane: { dataset: {} } },
    gradeSourceIdentity: () => state.session?.session_id, geometrySignature: () => 'geometry',
    gpuPreviewEligible: () => true, settledProxyLongEdge: () => 1600,
    sampleCurvePoints() {}, localsBypassed: () => true, projectReferenceWhiteNits: () => 203,
    clearComparisonPreview() {}, applyZoomGeometry() {}, renderCompareStatus() {},
    decodePreviewImage: async () => {},
    renderPreviewForLane: async (requestedLane, display, edge, options) => {
      events.push(['backend', requestedLane, options.denoiseFallback]);
      await new Promise(resolve => { finish = resolve; });
      state.previewCache[requestedLane] = { generation: 1, geometrySignature: 'geometry', url: 'denoised' };
      return true;
    },
  });
  vm.runInContext(declarations('comparisonNeedsDenoise', 'applyComparisonUrl', 'renderComparisonPreview'), context);
  return { context, state, events, image, finish: () => finish(), gpuOptions: () => gpuOptions };
}

for (const lane of ['hdr', 'sdr']) {
  for (const layout of ['split-vertical', 'split-horizontal', 'side-horizontal', 'side-vertical']) {
    for (const method of ['standard', 'fine_grain', 'clean_grain', 'micro_grain']) {
      test(`${lane} ${method} ${layout} waits for and presents its denoised comparison`, async () => {
        const f = fixture(lane, layout, method);
        const pending = f.context.renderComparisonPreview(lane);
        assert.deepEqual(f.events, [['backend', lane, true]]);
        assert.equal(f.image.style.display, 'none');
        assert.equal(f.state.comparisonRenderedLane, undefined);
        f.finish();
        assert.equal(await pending, true);
        assert.equal(f.image.src, 'denoised');
        assert.equal(f.state.comparisonRenderedLane, lane);
        assert.equal(await f.context.renderComparisonPreview(lane), true);
        assert.equal(f.events.length, 1);
      });
    }
  }
}

for (const change of ['session', 'lane', 'generation', 'geometry', 'layout', 'mode']) {
  test(`late denoised comparison is discarded after ${change} changes`, async () => {
    const f = fixture();
    const pending = f.context.renderComparisonPreview('hdr');
    ({ session: () => f.state.session = { session_id: 'other' },
      lane: () => f.state.currentView = 'hdr', generation: () => f.state.previewGeneration.hdr++,
      geometry: () => f.context.geometrySignature = () => 'new',
      layout: () => f.state.compareLayout = 'single', mode: () => f.state.compareMode = 'before' })[change]();
    f.finish();
    assert.equal(await pending, false);
    assert.equal(f.image.style.display, 'none');
    assert.equal(f.state.comparisonRenderedLane, undefined);
  });
}

test('Denoise off explicitly selects the original GPU source', async () => {
  const f = fixture();
  f.state.denoise.hdr.enabled = false;
  assert.equal(await f.context.renderComparisonPreview('hdr'), true);
  assert.equal(f.gpuOptions().originalSource, true);
  assert.equal(f.gpuOptions().isCurrent(), true);
  assert.deepEqual(f.events, ['original GPU']);
});

test('a comparison decoded after leaving the layout cannot replace its image', async () => {
  const f = fixture();
  let finishDecode;
  f.context.decodePreviewImage = () => new Promise(resolve => { finishDecode = resolve; });
  const pending = f.context.renderComparisonPreview('hdr');
  f.finish();
  await new Promise(resolve => setImmediate(resolve));
  f.state.compareLayout = 'single';
  finishDecode();
  assert.equal(await pending, false);
  assert.equal(f.image.src, undefined);
});

test('a settled denoised picture survives Match and all four layouts without a CPU rerender', async () => {
  const f = fixture();
  const canvas = f.context.els.comparisonCanvas;
  const {state} = f;
  Object.assign(state, { currentView:'hdr', laneSwitchGeneration:1, acceptedPresentation: {
    lane:'hdr', generation:1, exact:true, transport:'WebGPU', sourceSerial:42,
  }});
  Object.assign(f.context, {denoiseNoiseViewActive:()=>false, refinementProxyLongEdge:()=>1600});
  let copied = false;
  Object.assign(state.gpuPreview, {available:true, copyComparisonPicture:async (surface, options)=>{
    assert.equal(surface,canvas);
    assert.equal(options.isCurrent(),true);
    assert.equal(options.sourceSerial,42);
    copied = true;
    return {width:1600,height:1000};
  }});
  vm.runInContext(declarations('retainDenoisedComparison'),f.context);
  await f.context.retainDenoisedComparison('hdr',1);
  assert.equal(copied,true);
  state.currentView='sdr';
  state.previewGeneration.sdr++; // Match invalidates only the SDR generation.
  for (const layout of ['split-vertical','split-horizontal','side-horizontal','side-vertical']) {
    state.compareLayout=layout;
    assert.equal(await f.context.renderComparisonPreview('hdr',{force:true}),true);
    assert.equal(canvas.style.display,'block');
    assert.deepEqual(f.events,[]);
  }
  state.previewGeneration.hdr++;
  const stale=f.context.renderComparisonPreview('hdr',{force:true});
  assert.deepEqual(f.events,[['backend','hdr',true]],'An HDR edit cannot reuse the retained pixels');
  f.finish();
  assert.equal(await stale,false,'The older fallback frame cannot publish');
});

test('Grade split divider moves only the presentation, on either axis', () => {
  const listeners = new Map();
  const properties = new Map();
  const attributes = new Map();
  let captured;
  const handle = {
    addEventListener(type, fn) { listeners.set(type, fn); },
    setAttribute(key, value) { attributes.set(key, value); },
    focus() {},
    setPointerCapture(id) { captured = id; },
    hasPointerCapture(id) { return captured === id; },
    releasePointerCapture() { captured = undefined; },
  };
  const stage = {
    dataset: {compareLayout:'split-vertical'},
    style: {setProperty(name, value) { properties.set(name, value); }},
    querySelector: () => handle,
    getBoundingClientRect: () => ({width:500,height:250}),
  };
  const context = vm.createContext({});
  vm.runInContext(declarations('bindComparisonDivider'), context);
  context.bindComparisonDivider(stage);
  function emit(type, args) {
    const event = {button:0,pointerId:1,preventDefault(){this.prevented=true;},stopPropagation(){this.stopped=true;},...args};
    listeners.get(type)(event);
    return event;
  }
  assert.equal(emit('pointerdown',{clientX:252}).stopped,true);
  assert.equal(captured,1);
  emit('pointermove',{pointerId:2,clientX:20});
  assert.equal(properties.size,0);
  emit('pointermove',{clientX:352,clientY:500});
  assert.equal(properties.get('--comparison-split'),'70%');
  emit('pointerup',{});
  assert.equal(captured,undefined);
  assert.equal(emit('click',{}).stopped,true);
  stage.dataset.compareLayout='side-horizontal';
  assert.equal(emit('pointerdown',{clientX:140}).stopped,undefined);
  stage.dataset.compareLayout='split-horizontal';
  emit('pointerdown',{clientY:175});
  emit('pointermove',{clientX:10,clientY:150});
  assert.equal(properties.get('--comparison-split'),'60%');
  emit('pointercancel',{});
  assert.equal(emit('keydown',{key:'ArrowUp'}).prevented,true);
  assert.equal(attributes.get('aria-valuenow'),'58');
  emit('keydown',{key:'End'});
  assert.equal(properties.get('--comparison-split'),'95%');
  emit('keydown',{key:'Home'});
  assert.equal(properties.get('--comparison-split'),'5%');
});

test("Space-pan takes the divider's pointer before it can capture it", () => {
  const events = new Map();
  const keys = new Map();
  const classes = new Set();
  let capture = null;
  const viewport = {
    classList: { add: name => classes.add(name), remove: name => classes.delete(name) },
    addEventListener: (type, fn, options) => events.set(type, { fn, options }),
    setPointerCapture: id => { capture = id; },
    hasPointerCapture: id => capture === id,
    releasePointerCapture: () => { capture = null; },
    scrollLeft: 100, scrollTop: 150,
  };
  const c = vm.createContext({
    state: { session: {}, activeWorkflow: "grade", zoomMode: "custom" },
    window: { addEventListener: (type, fn) => keys.set(type, fn) },
  });
  vm.runInContext(declarations("bindViewerSpacePan", "bindComparisonDivider"), c);
  c.bindViewerSpacePan(viewport);
  c.bindComparisonDivider({ querySelector: () => null });
  const key = { code: "Space", target: {}, preventDefault() {} };
  const down = { button: 0, pointerId: 5, clientX: 42, clientY: 43, preventDefault() {},
    stopPropagation() { this.stopped = true; } };
  assert.equal(events.get("pointerdown").options.capture, true);
  keys.get("keydown")(key);
  assert.equal(classes.has("space-pan"), true);
  events.get("pointerdown").fn(down);
  assert.equal(down.stopped, true);
  assert.equal(capture, 5);
  events.get("pointermove").fn({ pointerId: 5, clientX: 62, clientY: 33 });
  assert.deepEqual([viewport.scrollLeft, viewport.scrollTop], [80, 160]);
  keys.get("keyup")(key);
  assert.equal(classes.has("space-pan"), false);
  assert.equal(capture, null);
  events.get("pointermove").fn({ pointerId: 5, clientX: 82, clientY: 13 });
  assert.deepEqual([viewport.scrollLeft, viewport.scrollTop], [80, 160]);
});
