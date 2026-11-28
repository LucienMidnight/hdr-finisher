const {test} = require('node:test');
const assert = require('node:assert/strict');
const {HDRSourceTransport} = require('../frontend/source-transport.js');

test('Retouch still cancels locally if the backend cancel notification cannot be sent', async () => {
  const vm = require('node:vm');
  const {frontendSource} = require('./frontend-source.js');
  const clicks = new Map(), requests = [], errors = [];
  const cancelError = new TypeError('Network connection lost');
  const addEventListener = () => {};
  const context = vm.createContext({
    els: {localMaskOverlay: {addEventListener}}, window: {addEventListener},
    state: {session: {session_id: 'photo'}}, bindSliderReadouts() {},
    document: {querySelector() {}, addEventListener, getElementById: id => ({
      addEventListener: (type, callback) => { if (type === 'click') clicks.set(id, callback); },
    })},
    fetch: async (url, {body}) => { requests.push([url, JSON.parse(body)]); throw cancelError; },
    console: {warn: (_message, error) => errors.push(error)},
  });
  vm.runInContext(frontendSource('retouch-ui.js') + '\nretouchUI.requestId = "repair"; bindRetouchEvents();', context);
  clicks.get('retouch-cancel')();
  assert.equal(vm.runInContext('retouchUI.cancelled', context), true);
  await new Promise(setImmediate);
  assert.deepEqual(requests, [['/api/session/photo/retouch/cancel', {request_id: 'repair'}]]);
  assert.deepEqual(errors, [cancelError]);
});

test('Retouch only announces a real fallback and clears it after undo or photo switch', () => {
  const vm = require('node:vm');
  const {frontendSource} = require('./frontend-source.js');
  const notices = new Map();
  const normal = [{ name: 'Heal', mode: 'heal', renderer: 'cpu', fallback_reason: null },
    { name: 'Clone', mode: 'clone', renderer: 'cpu', fallback_reason: null }];
  const fallback = { name: 'Spot', mode: 'inpaint', renderer: 'cpu', fallback_reason: 'Device unavailable' };
  const state = { session: { source: { filename: 'first.jpg' }, repair_rendering: normal } };
  const context = vm.createContext({ state, status: {
    clear: id => notices.delete(id), get: id => notices.get(id), post: notice => notices.set(notice.id, notice),
  } });
  vm.runInContext(frontendSource('retouch-ui.js'), context);
  const render = () => context.renderRetouchRoute();
  render();
  assert.equal(notices.size, 0);
  state.session.repair_rendering = [...normal, fallback];
  render();
  assert.match(notices.get('retouch-route').message, /first.jpg.*Spot.*Device unavailable/);
  assert.doesNotMatch(notices.get('retouch-route').message, /Heal|Clone/);
  state.session.repair_rendering = normal;
  render();
  assert.equal(notices.size, 0);
  state.session.repair_rendering = [fallback];
  render();
  state.session = { source: { filename: 'second.jpg' } };
  render();
  assert.equal(notices.size, 0);
});

test('Retouch metadata and disabled drafts leave warm renderer state intact, but recipe order does not', async () => {
  const vm = require('node:vm');
  const {declarations} = require('./frontend-source.js');
  const calls = [];
  const state = { session: { session_id: 'photo', source: { width: 8, height: 6 } },
    repairSourceGeneration: 1, gpuPreview: {} };
  const context = vm.createContext({ state, resetLocalSourceMasks: () => calls.push('masks'),
    clearNavigationThumbnail() {}, invalidateDenoisePreparation: lane => calls.push(lane),
    invalidatePreview() {}, renderLaneChrome() {}, HDRSourceTransport: {
      refreshRepairs: (_renderer, options) => calls.push(Array.from(options.records, r => r.id)),
    } });
  vm.runInContext(declarations('resetRepairSource', 'stablePreviewJson'), context);
  const first = { id: 'first', name: 'Spot 1', enabled: true, recipe: { radius_px: 7 } };
  const second = { ...first, id: 'second' };
  const renamed = { ...first, name: 'Tree dust' };
  const disabled = { ...first, id: 'disabled', enabled: false };
  const run = (previous, repairs, epoch) => context.resetRepairSource(JSON.stringify(previous),
    { repairs, global_adjustments: { shared: { geometry: {} } } }, epoch);
  for (const [old, next] of [[first, renamed], [renamed, first], [first, renamed]]) {
    await run([old, second], [next, second, disabled], 5);
    assert.equal(state.repairSourceGeneration, 1);
    assert.deepEqual(calls, []);
  }
  await run([renamed, second, disabled], [second, renamed], 6);
  assert.equal(state.repairSourceGeneration, 2);
  assert.deepEqual(calls, ['masks', 'hdr', 'sdr', ['first', 'second', 'second', 'first']]);
});

function fixture() {
  const pixels = new Float32Array(8*6*4).fill(1);
  const texture = {pixels, destroyed:false, destroy(){this.destroyed=true;}};
  const proxy = {texture, width:8, height:6, longEdge:256, lane:'hdr', sessionId:'photo',
    geometrySignature:'{}', sourceIdentity:'source', workingSpace:'acescg', pixelFormat:'rgba32float'};
  const reduced = {...proxy, width:4, height:3, texture:{destroy(){this.destroyed=true;}}};
  const renderer = {proxies:new Map([['native',proxy],['reduced',reduced]]), resourceGeneration:0,
    device:{queue:{writeTexture({texture,origin}, data, layout, size){
      const samples = new Float32Array(data);
      for(let y=0;y<size.height;y++) for(let x=0;x<size.width;x++) for(let c=0;c<4;c++) {
        texture.pixels[((origin.y+y)*(texture.width||8)+origin.x+x)*4+c] = samples[y*layout.bytesPerRow/4+x*4+c];
      }
    }}},
    resetSession(){this.resourceGeneration++;for(const p of this.proxies.values())p.texture.destroy();this.proxies.clear();},
    sourceAbortSignal(){return new AbortController().signal;},
    destroyAfterActiveRenders(fn){fn();},recordStage(){},
  };
  const options = {sessionId:'photo', editRevision:3, sourceEpoch:4, sourceSize:[8,6],
    geometry:{crop:{x:0,y:0,width:1,height:1}},
    records:[{enabled:true,recipe:{search_rect:[2,1,5,4]}}], isCurrent:()=>true};
  const respond = (url) => {
    const q = new URL(url,'http://test').searchParams;
    assert.equal(q.get('edit_revision'),'3');
    const data = new Float32Array(3*3*4).fill(7);
    return new Response(data.buffer,{headers:{
      'X-Geometry-Signature':'{}','X-Edit-Revision':'3','X-Source-Epoch':'4',
      'X-Pixel-Format':'rgba32float','X-Working-Space':'acescg',
      'X-Tile-X':'2','X-Tile-Y':'1','X-Tile-Width':'3','X-Tile-Height':'3',
      'X-Output-Width':'8','X-Output-Height':'6','X-Bytes-Per-Row':'48',
    }});
  };
  return {renderer,options,proxy,reduced,respond};
}

test('repair refresh changes only bounded native pixels and discards reduced evidence', async t => {
  const f=fixture(); let calls=0;
  t.mock.method(globalThis,'fetch',async url=>{calls++;return f.respond(url);});
  assert.equal(await HDRSourceTransport.refreshRepairs(f.renderer,f.options),true);
  assert.equal(calls,1);
  assert.equal(f.renderer.proxies.get('native'),f.proxy);
  assert.equal(f.proxy.texture.destroyed,false);
  assert.equal(f.reduced.texture.destroyed,true);
  for(let y=0;y<6;y++)for(let x=0;x<8;x++)for(let c=0;c<4;c++) {
    assert.equal(f.proxy.texture.pixels[(y*8+x)*4+c],x>=2&&x<5&&y>=1&&y<4?7:1);
  }
});

for(const failure of ['refused','stale','truncated'])test(`repair ${failure} refresh drops native cache for full reload`,async t=>{
  const f=fixture();
  t.mock.method(globalThis,'fetch',async url=>{
    if(failure==='refused')return new Response('',{status:409});
    if(failure==='stale')f.renderer.resourceGeneration++;
    const response=f.respond(url);
    if(failure==='truncated')return new Response(new ArrayBuffer(0),{headers:response.headers});
    return response;
  });
  assert.equal(await HDRSourceTransport.refreshRepairs(f.renderer,f.options),false);
  assert.equal(f.renderer.proxies.size,0);
  assert.equal(f.proxy.texture.destroyed,true);
});

test('resampled geometry uses the ordinary full source loader', async t=>{
  const f=fixture();f.options.geometry.straighten_angle=2;
  t.mock.method(globalThis,'fetch',async()=>{throw Error('must not request partial resampled pixels');});
  assert.equal(await HDRSourceTransport.refreshRepairs(f.renderer,f.options),false);
  assert.equal(f.renderer.proxies.size,0);
  assert.equal(f.proxy.texture.destroyed,true);
});

test('native region updates use texture-local coordinates', async t=>{
  const f=fixture();
  f.proxy.region={x:1,y:1,width:4,height:4};f.proxy.regionTransport=true;
  f.proxy.texture.width=4;f.proxy.texture.pixels=new Float32Array(4*4*4).fill(1);
  t.mock.method(globalThis,'fetch',async url=>f.respond(url));
  assert.equal(await HDRSourceTransport.refreshRepairs(f.renderer,f.options),true);
  for(let y=0;y<4;y++)for(let x=0;x<4;x++)for(let c=0;c<4;c++) {
    assert.equal(f.proxy.texture.pixels[(y*4+x)*4+c],x>=1&&y<3?7:1);
  }
});

for(const refused of [false,true])test(`held source bytes remain charged during ${refused?'failed':'successful'} refresh`,async t=>{
  const f=fixture();let liveBytes=0;
  f.proxy.byteSize=8*6*16;
  f.renderer.gpuAllocator={reserve({bytes}){liveBytes+=bytes;return{bytes};},releaseReservation(r){liveBytes-=r.bytes;}};
  t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(liveBytes,f.proxy.byteSize,'detached native texture disappeared from memory accounting');
    return refused?new Response('',{status:409}):f.respond(url);
  });
  assert.equal(await HDRSourceTransport.refreshRepairs(f.renderer,f.options),!refused);
  assert.equal(liveBytes,0,'temporary source reservation leaked');
});

test('Fit source refresh updates only the affected filtered box and retains the texture', async t => {
  const f = fixture();
  const width = 513, height = 385, fitWidth = 256, fitHeight = 192;
  const texture = {width:fitWidth,pixels:new Float32Array(fitWidth*fitHeight*4).fill(1),
    destroy(){this.destroyed=true;}};
  const proxy = {...f.proxy,texture,width:fitWidth,height:fitHeight,longEdge:fitWidth};
  f.renderer.proxies = new Map([['fit',proxy]]);
  f.options.sourceSize = [width,height];
  f.options.fitSource = {lane:'hdr',processedLongEdge:fitWidth,geometrySignature:'{}'};
  f.options.records = [{enabled:true,recipe:{search_rect:[201,111,214,122]}}];
  const [left,top,right,bottom] = [97,52,110,64];
  t.mock.method(globalThis,'fetch',async url=>{
    const q = new URL(url,'http://test').searchParams;
    assert.deepEqual(['x','y','width','height'].map(key=>Number(q.get(key))),
      [left,top,right-left,bottom-top]);
    return new Response(new Float32Array((right-left)*(bottom-top)*4).fill(7).buffer,{headers:{
      'X-Geometry-Signature':'{}','X-Edit-Revision':'3','X-Source-Epoch':'4',
      'X-Pixel-Format':'rgba32float','X-Working-Space':'acescg',
      'X-Tile-X':left,'X-Tile-Y':top,'X-Tile-Width':right-left,'X-Tile-Height':bottom-top,
      'X-Output-Width':fitWidth,'X-Output-Height':fitHeight,'X-Bytes-Per-Row':(right-left)*16,
    }});
  });
  assert.equal(await HDRSourceTransport.refreshRepairs(f.renderer,f.options),true);
  assert.equal(f.renderer.proxies.get('fit'),proxy);
  assert.equal(texture.destroyed,undefined);
  for(let y=0;y<fitHeight;y++)for(let x=0;x<fitWidth;x++){
    assert.equal(texture.pixels[(y*fitWidth+x)*4], x>=left&&x<right&&y>=top&&y<bottom ? 7 : 1);
  }
});
