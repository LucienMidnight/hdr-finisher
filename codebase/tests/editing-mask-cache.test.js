const assert = require('node:assert/strict');
const vm = require('node:vm');
const {test} = require('node:test');
const { frontendSource } = require('./frontend-source.js');
const context = vm.createContext({window:{}, document:{}, navigator:{}, performance, console});
for (const file of ['graph-scale.js', 'webgpu-shaders.js', 'webgpu-preview.js']) {
  vm.runInContext(frontendSource(file), context);
}
const proto = context.window.HDRWebGPUPreview.prototype;

test('measurement and magnified masks cannot evict unchanged Fit bitmaps', () => {
  const mib = 1024*1024, destroyed = [];
  const fit = {byteSize:48*mib, lastUseSerial:1};
  const native = {byteSize:150*mib, magnifiedMask:true, lastUseSerial:1};
  const analysis = {byteSize:80*mib, editingMeasurement:true, lastUseSerial:1};
  const target = Object.create(proto);
  Object.assign(target, {localMasks:new Map([['fit',fit], ['native',native], ['analysis',analysis]]), maskUseSerial:2,
    destroyAfterActiveRenders:callback=>callback(), destroyLocalMaskEntry:entry=>destroyed.push(entry)});
  const newNative = {byteSize:20*mib};
  target.localMasks.set('new-native', newNative);
  target.retainLocalMask(newNative, 8000);
  assert.equal(target.localMasks.get('fit'), fit);
  assert.equal(target.localMasks.get('analysis'), analysis);
  assert.equal(target.localMasks.has('native'), false);
  const newAnalysis = {byteSize:20*mib};
  target.localMasks.set('new-analysis', newAnalysis);
  target.retainEditingMask(newAnalysis);
  assert.equal(target.localMasks.get('fit'), fit);
  assert.equal(target.localMasks.get('new-native'), newNative);
  assert.equal(target.localMasks.has('analysis'), false);
  assert.equal(destroyed.length, 2);
});

test('all resident masks needed by a frame survive the first cache trim', () => {
  const mib = 1024*1024;
  const locals = [1, 2, 3].map(index => ({id:String(index), mask:{operator:'leaf', leaf:{type:'brush', strokes:[index]}}}));
  const entries = locals.map(local => {
    const signature = JSON.stringify({operator:'leaf', leaf:{...local.mask.leaf, mask_opacity:1}, children:[]});
    return [`session:1600:{}:cpu-spatial-leaf:${signature}`, {byteSize:40*mib, editingMeasurement:true, lastUseSerial:1}];
  });
  const target = Object.create(proto);
  Object.assign(target, {localMasks:new Map(entries), maskUseSerial:2,
    destroyAfterActiveRenders:callback=>callback(), destroyLocalMaskEntry:()=>assert.fail('active mask was evicted')});
  target.markResidentMaskFrame('session', locals, 1600, '{}');
  target.retainEditingMask(entries[0][1]);
  assert.equal(target.localMasks.size, 3);
  for (const [, entry] of entries) assert.equal(entry.lastUseSerial, 2);
});

test('regional graph outputs are protected before loading another local', () => {
  const region = {x:100,y:200,width:600,height:400};
  const local = {id:'graph',mask:{operator:'intersect',children:[
    {operator:'leaf',leaf:{type:'luminance_range'}}, {operator:'leaf',leaf:{type:'path'}}]}};
  const key = 'session:graph:7968:{}:gpu-mask-graph:node(leaf:luminance_range,leaf:path):region:' + JSON.stringify(region);
  const entry = {byteSize:200*1024*1024,magnifiedMask:true,lastUseSerial:1};
  const target = Object.create(proto);
  Object.assign(target,{localMasks:new Map([[key,entry]]),maskUseSerial:2,
    destroyAfterActiveRenders:fn=>fn(),destroyLocalMaskEntry:()=>assert.fail('current graph was evicted')});
  target.markResidentMaskFrame('session',[local],7968,'{}',region);
  target.retainLocalMask({byteSize:1},7968);
  assert.equal(target.localMasks.get(key),entry); assert.equal(entry.lastUseSerial,2);
});


test('scope picture renders serialize shared canvas ownership and recover after rejection',async()=>{
  const target=Object.create(proto),calls=[];let release;
  target.renderScopeProxyFrame=async id=>{calls.push(id);if(id==='first')await new Promise(r=>release=r);if(id==='bad')throw Error('refused');return id;};
  const first=target.renderScopeProxy('first');
  const second=target.renderScopeProxy('second');
  assert.deepEqual(calls,['first']);release();
  assert.deepEqual(await Promise.all([first,second]),['first','second']);
  await assert.rejects(target.renderScopeProxy('bad'),/refused/);
  assert.equal(await target.renderScopeProxy('last'),'last');
  assert.equal(target.scopeProxyFlight,null);
});

test('a queued stale scope picture never starts a render',async()=>{
  const target=Object.create(proto);let release,current=true;const calls=[];
  target.renderScopeProxyFrame=async id=>{calls.push(id);await new Promise(r=>release=r);};
  const first=target.renderScopeProxy('first');
  const args=['stale',null,null,null,null,null,null,null,null,{isCurrent:()=>current}];
  const queued=target.renderScopeProxy(...args);current=false;release();await first;
  assert.equal(await queued,null);assert.deepEqual(calls,['first']);
});

test('mask diagnostics are opt-in and retain the newest events across mask types', () => {
  const target = Object.create(proto);
  target.setInstrumentationEnabled();
  target.setInstrumentationEnabled(false);
  target.recordMaskEvent({ kind: 'gpu-mask-extent' });
  assert.equal(target.performanceMetrics.maskEvents.length, 0);
  target.setInstrumentationEnabled();
  for (let id = 0; id < 600; id++) {
    target.recordMaskEvent({ kind: id % 2 ? 'gpu-luma' : 'cpu-spatial-leaf', id });
  }
  assert.deepEqual(Array.from(target.performanceMetrics.maskEvents, event => event.id),
    Array.from({ length: 480 }, (_, index) => index + 120));
  target.setInstrumentationEnabled(false);
  target.recordMaskEvent({ kind: 'oriented-luminance-tile', id: 600 });
  assert.equal(target.performanceMetrics.maskEvents.at(-1).id, 599);
});

test('regional luma refinements survive cache pressure while the frame uses them', async () => {
  const mib = 1024 * 1024, destroyed = [], passes = [];
  const region = { x: 100, y: 200, width: 600, height: 400 };
  const scene = { width: 600, height: 400, frameWidth: 7968, frameHeight: 5320,
    regionIdentity: `:region:${JSON.stringify(region)}` };
  const locals = [0.01, 0.02].map((feather, i) => ({
    id: String(i), mask: { operator: 'leaf', inverted: i === 1,
      leaf: { type: 'luminance_range', mask_feather: feather } },
  }));
  const target = Object.create(proto);
  Object.assign(target, { localMasks: new Map(), maskUseSerial: 1,
    loadSceneLuminance: async () => scene, createMaskTexture: () => ({}),
    device: { queue: { writeBuffer() {}, submit() {} }, createCommandEncoder: () => ({ finish() {} }) },
    createStorageBuffer() {}, createMaskBindGroup() {}, maskPipelines: { qualify: 'qualify' },
    encodeMaskPass: () => passes.push('qualify'),
    refineLumaMask: entry => { entry.byteSize = 90 * mib; passes.push('refine'); },
    destroyAfterActiveRenders: fn => fn(), destroyLocalMaskEntry: entry => destroyed.push(entry),
  });
  const load = local => target.loadGpuLumaMask('session', local, 7968, 7, '{}');
  const first = await load(locals[0]), second = await load(locals[1]);
  assert.notEqual(first, second);
  assert.deepEqual(passes, ['qualify', 'refine', 'qualify', 'refine']);
  target.maskUseSerial++;
  target.markResidentMaskFrame('session', locals, 7968, '{}', region);
  assert.equal(await load(locals[0]), first);
  assert.equal(await load(locals[1]), second);
  assert.equal(passes.length, 4);
  assert.equal(destroyed.length, 0);
  target.maskUseSerial++;
  target.markResidentMaskFrame('session', [locals[0]], 7968, '{}', region);
  await load(locals[0]);
  assert.deepEqual(destroyed, [second], 'a mask no longer used by the frame can be evicted');
});
