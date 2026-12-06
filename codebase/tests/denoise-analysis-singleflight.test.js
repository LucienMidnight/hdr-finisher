const HDRGrainRoute = require("../frontend/grain-route");
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {test} = require('node:test');
const {declarations} = require('./frontend-source.js');

for (const operation of ['enable', 'recalculate']) {
  test(`CPU mode ${operation} presents Clean Grain without entering the available GPU renderer`, async () => {
    const pixels = [];
    const state = {renderingMode: 'cpu', activeWorkflow: 'grade', currentView: 'hdr', session: {session_id: 'photo'},
      denoise: {enabled: operation !== 'enable', controls: {method: 'clean_grain', amount: 0.6, luminance: 0.5}},
      denoiseRuntime: {hdr: {generation: 1, status: 'dirty'}}, gpuPreview: {available: true,
        diagnosticsSnapshot() { assert.fail('CPU mode read the GPU Denoise selector'); },
        analyzeDenoiseProxy() { assert.fail('CPU mode entered GPU analysis'); },
      }};
    const context = vm.createContext({state, window: {setTimeout: fn => fn()},
      persistDenoiseSettings: async () => true, renderDenoiseControls() {}, invalidatePreview() {},
      renderGpuDraft() { assert.fail('CPU mode attempted a GPU draw'); },
      renderPreviewForLane: async (lane, display, edge, options) => {
        assert.equal(options.denoiseFallback, true);
        pixels.push({lane, display, edge, amount: state.denoise.controls.amount});
        return true;
      },
      refinementProxyLongEdge: () => 1600, debounceOverlayAndScopes() {},
    });
    vm.runInContext(declarations('setDenoiseEnabled', 'deferDenoisePreparation', 'invalidateDenoisePreparation',
      'restoreDenoiseStatus', 'recalculateDenoise', 'recalculateDenoiseForView', 'recalculateDenoiseAnalysis',
      'gradeSourceIdentity', 'gradeGrainAction', 'gradeGrainGpuPreferred', 'denoiseNoiseViewAvailable'), context);
    if (operation === 'enable') await context.setDenoiseEnabled(true);
    else assert.equal(await context.recalculateDenoise('hdr', {force: true}), true);
    assert.deepEqual(pixels, [{lane: 'hdr', display: true, edge: 1600, amount: 0.6}]);
    assert.equal(state.denoiseRuntime.hdr.status, 'ready');
    assert.equal(context.gradeGrainGpuPreferred('hdr'), false);
    assert.equal(context.denoiseNoiseViewAvailable('hdr'), false);
  });
}

test('Denoise method controls recover after a rejected save, missing GPU, or expired preparation', async () => {
  for (const scenario of ['save', 'unavailable', 'failed']) {
    const runtime = { generation: 0, status: 'ready' };
    const state = { currentView: 'hdr', session: { session_id: 'photo' }, adjustments: {}, denoiseRuntime: { hdr: runtime },
      denoise: { enabled: true, controls: { method: 'standard' } },
      gpuPreview: { available: scenario !== 'unavailable', diagnosticsSnapshot: () => ({ denoise: {} }),
        analyzeDenoiseProxy: async () => { throw new Error('Preparation failed'); } } };
    const context = vm.createContext({ state, HDRGrainRoute, console, AbortController, structuredClone, window: { setTimeout, clearTimeout }, renderDenoiseControls: () => {}, invalidatePreview: () => {},
      persistDenoiseSettings: async () => scenario !== 'save', refinementProxyLongEdge: () => 1600,
      geometrySignature: () => '{}', denoiseRendererControls: controls => controls,
      renderPreviewForLane: async () => true, debounceOverlayAndScopes() {} });
    vm.runInContext(declarations('restoreDenoiseStatus', 'gradeGrainGpuPreferred', 'gradeGrainGpuEnabled', 'gradeSourceIdentity', 'denoiseRetryError', 'recalculateDenoise', 'recalculateDenoiseForView', 'recalculateDenoiseAnalysis', 'trackGrainCpuWork', 'liveGrainControl', 'invalidateDenoisePreparation', 'deferDenoisePreparation', 'commitDenoiseControl', 'gradeGrainAction'), context);
    await context.commitDenoiseControl('method', 'clean_grain');
    assert.equal(runtime.status, 'error', scenario);
    assert.match(runtime.error, /try|retry|again/i, scenario);
  }
});

for (const clean_color of [false, true]) {
const toggle = 'enableGradeCleanGrainGpu';
test(`Grade only prepares GPU Clean Grain while Denoise is enabled (clean color: ${clean_color})`, async () => {
  const routes = [];
  const settings = { enabled: true, controls: { method: 'clean_grain', clean_splotches: clean_color, clean_fringes: clean_color } };
  const runtime = { generation: 0 };
  const gpuPreview = {
    available: true,
    diagnosticsSnapshot: () => ({ denoise: {} }),
    analyzeDenoiseProxy: async (...args) => { routes.push(args.at(-1).gradeGpuGrain); return true; },
  };
  const state = {
    activeWorkflow: 'grade', currentView: 'hdr', session: { session_id: 'photo' }, adjustments: {},
    denoise: settings , denoiseRuntime: { hdr: runtime }, gpuPreview,
  };
  const context = vm.createContext({
    state, HDRGrainRoute, window: { setTimeout, clearTimeout }, AbortController, structuredClone, renderDenoiseControls: () => {}, nativeDenoiseViewport: () => false, geometrySignature: () => "{}",
    denoiseRendererControls: controls => controls, refinementProxyLongEdge: () => 1600,
  });
  vm.runInContext(declarations('restoreDenoiseStatus', 'gradeGrainGpuPreferred', 'gradeGrainGpuEnabled',
    'gradeSourceIdentity', 'recalculateDenoiseAnalysis', 'trackGrainCpuWork'), context);
  const prepare = () => context.recalculateDenoiseAnalysis('hdr', { renderAfter: false });
  assert.equal(await prepare(), true);
  gpuPreview[toggle] = false;
  assert.equal(await prepare(), true);
  delete gpuPreview[toggle];
  runtime.showOriginal = true;
  assert.equal(await prepare(), false);
  runtime.showOriginal = false;
  settings.enabled = false;
  assert.equal(await prepare(), false);
  assert.deepEqual(routes, [true, false]);
});
}

test('Match and Undo select separate Denoise preparations at the same SDR size', async () => {
  const identities = [];
  const state = { currentView: 'sdr', session: { session_id: 'photo' }, denoiseRuntime: { sdr: { generation: 0 } },
    denoise: { enabled: true, controls: { method: 'standard' } },
    editDocument: { source: { luminance: { sdr_rendition: 'authored' } } },
    adjustments: { sdr: {use_authored_base: true} },
    gpuPreview: { available: true, diagnosticsSnapshot: () => ({ denoise: {} }),
      analyzeDenoiseProxy: async (...args) => { identities.push(args[5]); return true; } } };
  const context = vm.createContext({ state, HDRGrainRoute, console, AbortController, structuredClone, window: { setTimeout, clearTimeout }, renderDenoiseControls: () => {},
    refinementProxyLongEdge: () => 1600, geometrySignature: () => '{}', denoiseRendererControls: controls => controls });
  vm.runInContext(declarations('restoreDenoiseStatus', 'gradeGrainGpuPreferred', 'gradeGrainGpuEnabled', 'gradeSourceIdentity', 'recalculateDenoiseAnalysis', 'trackGrainCpuWork'), context);
  await context.recalculateDenoiseAnalysis('sdr', { renderAfter: false });
  state.adjustments.sdr.use_authored_base = false;
  await context.recalculateDenoiseAnalysis('sdr', { renderAfter: false });
  state.adjustments.sdr.use_authored_base = true;
  await context.recalculateDenoiseAnalysis('sdr', { renderAfter: false });
  assert.notEqual(identities[0], identities[1]);
  assert.equal(identities[0], identities[2]);
});
function setup() {
 let resolve;
 const work = new Promise(r => {resolve=r;});
 const calls=[];const renders=[];
 const state={session:{session_id:'photo'},gpuPreview:{available:true},denoise:{enabled:true,controls:{method:'standard'},analysis:{algorithm_version:'adaptive'}},denoiseRuntime:{hdr:{}},currentView:'hdr'};
 const context=vm.createContext({state,window:{},geometrySignature:()=> '{}',refinementProxyLongEdge:()=>7968,recalculateDenoiseAnalysis:(...args)=>{calls.push(args);return work;},renderGpuDraft:(...args)=>renders.push(args),debounceOverlayAndScopes:()=>{}});
 vm.runInContext(declarations('gradeSourceIdentity', 'recalculateDenoise', 'recalculateDenoiseForView', 'gradeGrainAction'),context);
 return {context,state,calls,renders,resolve};
}
test('enable, pan and drag share one setup for the same photo, scale and geometry',async()=>{
 const f=setup();
 const a=f.context.recalculateDenoise('hdr');
 const b=f.context.recalculateDenoise('hdr',{longEdge:7968,renderAfter:false});
 const c=f.context.recalculateDenoise('hdr',{longEdge:7968,renderAfter:false});
 assert.equal(f.calls.length,1);f.resolve(true);
 assert.deepEqual(await Promise.all([a,b,c]),[true,true,true]);
 assert.equal(f.renders.length,1);assert.equal(f.state.denoiseRuntime.hdr.analysisInFlight,null);
});
test('disable during shared setup does not render denoise on',async()=>{
 const f=setup();const a=f.context.recalculateDenoise('hdr');
 f.state.denoise.enabled=false;f.resolve(true);
 assert.equal(await a,false);assert.equal(f.renders.length,0);
});
test('different scales do not share setup',async()=>{
 const f=setup();const a=f.context.recalculateDenoise('hdr',{longEdge:960,renderAfter:false});
 const b=f.context.recalculateDenoise('hdr',{longEdge:7968,renderAfter:false});
 assert.equal(f.calls.length,2);f.resolve(true);await Promise.all([a,b]);
});

test('interactive preparation completes with logging disabled', async () => {
  const f = setup();
  const prepared = f.context.recalculateDenoise('hdr', { logAction: false, renderAfter: false });
  f.resolve(true);
  assert.equal(await prepared, true);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0][1].action, undefined);
});
