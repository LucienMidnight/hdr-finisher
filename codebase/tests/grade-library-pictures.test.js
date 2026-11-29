const test=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../frontend/grade-library-pictures.js');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function setup(){
  const sent=[],tasks=[],stored=[],finished=[];
  let frame={sessionId:'session',revision:1,lane:'hdr',clean:true},wait;
  const api=create({snapshot:()=>frame,capture:async()=>({body:new ArrayBuffer(16)}),
    store:async(packet,lane,pixels)=>{stored.push(packet.grade_identity);if(wait)await wait;return true;},
    sources:async packet=>{finished.push(packet.grade_identity);return {scenes:[]};},
    send:packet=>sent.push(packet),defer:work=>tasks.push(work),now:()=>100});
  return {api,sent,tasks,stored,finished,setFrame:value=>frame={...frame,...value},wait:value=>wait=value};
}
test('publication starts after saving, defers capture, and preserves release timing',async()=>{
  const s=setup();s.api.changed();s.api.released();
  assert.equal(s.sent.length,0);
  s.api.available({path:'photo',revision:1,grade_identity:'saved',available_at:900});
  assert.equal(s.stored.length,0);assert.equal(s.sent[0].stage,'pending');
  await s.tasks.shift()();
  assert.deepEqual(s.stored,['saved']);assert.deepEqual(s.finished,['saved']);
  assert.equal(s.sent[1].stage,'picture');assert.equal(s.sent[1].settled_at,100);
  assert.equal(s.sent[2].captured_lane,'hdr');
});
test('an older asynchronous capture never publishes after a newer save',async()=>{
  const s=setup();let release;
  s.wait(new Promise(resolve=>release=resolve));
  s.api.available({path:'photo',revision:1,grade_identity:'old'});
  const first=s.tasks.shift()();await tick();
  s.setFrame({revision:2});s.api.available({path:'photo',revision:2,grade_identity:'new'});
  release();await first;await s.tasks.shift()();
  assert.deepEqual(s.sent.filter(p=>p.stage==='picture').map(p=>p.grade_identity),['new']);
  assert.deepEqual(s.finished,['new']);
});
test('a new edit cancels old Library work without waiting for another save',async()=>{
  const s=setup();let release;
  s.api.changed('first edit');
  s.wait(new Promise(resolve=>release=resolve));
  s.api.available({path:'photo',revision:1,grade_identity:'previous'});
  const old=s.tasks.shift()();await tick();
  s.api.changed('first edit');
  assert.equal(s.sent.at(-1).stage,'pending');
  s.api.changed('new edit');
  assert.equal(s.sent.at(-1).superseded,true);
  assert.equal(s.sent.at(-1).grade_identity,'previous');
  release();await old;
  assert.deepEqual(s.finished,[]);
  assert.ok(!s.sent.some(packet=>packet.stage==='picture'));
});
test('superseded screen capture skips upload and an opportunistic 409 is not a failure',async()=>{
  const vm=require('node:vm');
  const {frontendSource}=require('./frontend-source');
  let current=true,release,uploads=0;
  const logs=[],window={};
  vm.runInNewContext(frontendSource('library-screen-previews.js'),{
    window,screen:{width:2560,height:1440},devicePixelRatio:1,URLSearchParams,
    HDRLibraryStopwatch(){},console:{debug(...args){logs.push(args);}},
    HDRLibraryUpload:{async send(){uploads++;return {ok:false,status:409};}},
  });
  const api=window.HDRLibraryScreenPreviews;
  const meta={path:'photo',edge:2560,width:32,height:16,route:'library-live',handoff:true};
  const pixels={width:32,height:16,stride:256,body:new ArrayBuffer(4096)};
  const gpu={analyzeScope:()=>new Promise(resolve=>release=resolve)};
  const stale=api.capture(gpu,meta,{},false,()=>current);
  current=false;release(pixels);
  await stale;assert.equal(uploads,0);
  current=true;gpu.analyzeScope=async()=>pixels;
  await api.capture(gpu,meta,{},false,()=>current);
  assert.equal(uploads,1);
  assert.equal(api.snapshot().captures.at(-1).stage,'superseded');
  await assert.rejects(api.capture(gpu,{...meta,buildPreview:true},{},false,()=>current),/409/);
  assert.equal(api.snapshot().pending,0);
  assert.deepEqual(logs,[]);
});
test('zoom or overlays without a clean full frame use only the developed-source fallback',async()=>{
  const s=setup();s.setFrame({clean:false,reason:'Tiled frame'});
  s.api.available({path:'photo',revision:1,grade_identity:'saved'});await s.tasks.shift()();
  assert.deepEqual(s.stored,[]);assert.deepEqual(s.finished,['saved']);
  assert.equal(s.sent.at(-1).reason,'Tiled frame');assert.equal(s.sent.at(-1).captured_lane,null);
});
test('a frame for an older revision is never labeled with the saved grade',async()=>{
  const s=setup();s.api.available({path:'photo',revision:2,grade_identity:'new'});await s.tasks.shift()();
  assert.deepEqual(s.stored,[]);assert.deepEqual(s.finished,['new']);
});

test('acknowledging the same edit keeps its release time; a new edit resets it',async()=>{
  let clock=10;const sent=[],tasks=[];
  const api=create({snapshot:()=>({sessionId:'s',revision:1,lane:'hdr',clean:true}),capture:async()=>null,
    store:async()=>true,sources:async()=>({scenes:[]}),send:p=>sent.push(p),defer:work=>tasks.push(work),now:()=>clock});
  api.changed('edit-1');clock=20;api.released();clock=80;api.changed('edit-1');
  api.available({revision:1,grade_identity:'a',available_at:100});assert.equal(sent.at(-1).settled_at,20);
  api.changed('edit-2');api.available({revision:1,grade_identity:'b',available_at:100});assert.equal(sent.at(-1).settled_at,80);
});

for(const failure of ['capture','store'])test(failure+' failure falls back to the developed source',async()=>{
  const sent=[],tasks=[];let loans=0;
  const api=create({snapshot:()=>({sessionId:'s',revision:1,lane:'hdr',clean:true}),
    capture:async()=>{if(failure==='capture')throw Error('device lost');return {};},
    store:async()=>{throw Error('upload interrupted');},sources:async()=>{loans++;return {scenes:[]};},
    send:p=>sent.push(p),defer:f=>tasks.push(f)});
  api.available({revision:1,grade_identity:'saved'});await tasks.shift()();
  assert.equal(loans,1);assert.equal(sent.at(-1).stage,'sources');
  assert.equal(sent.at(-1).captured_lane,null);assert.match(sent.at(-1).reason,/capture failed/);
});
test('closing Grade cancels a queued publication',async()=>{
  const s=setup();s.api.available({revision:1,grade_identity:'saved'});s.api.dispose();
  await s.tasks.shift()();assert.deepEqual(s.stored,[]);assert.deepEqual(s.finished,[]);
});
test('changing photos before capture clears the pending hand-off',async()=>{
  const s=setup();s.api.available({revision:1,grade_identity:'saved'});s.setFrame({sessionId:'other'});
  await s.tasks.shift()();assert.equal(s.sent.at(-1).stage,'failed');assert.deepEqual(s.finished,[]);
});

test('a second photo in the same page publishes under its own session and saved identity',async()=>{
  const s=setup();
  s.api.available({path:'first',revision:1,grade_identity:'first-grade'});await s.tasks.shift()();
  s.setFrame({sessionId:'second-session',revision:7});
  s.api.available({path:'second',revision:7,grade_identity:'second-grade'});await s.tasks.shift()();
  const packets=s.sent.filter(p=>p.stage==='picture');
  assert.deepEqual(packets.map(p=>[p.path,p.sessionId,p.grade_identity]),[
    ['first','session','first-grade'],['second','second-session','second-grade']]);
});

test('a save waits for its presented Grade frame instead of prematurely taking the fallback',async()=>{
  const s=setup();s.setFrame({waiting:true,clean:false});
  s.api.available({path:'photo',revision:1,grade_identity:'saved'});
  const work=s.tasks.shift()();await tick();
  assert.deepEqual(s.finished,[]);
  s.setFrame({waiting:false,clean:true});await work;
  assert.deepEqual(s.stored,['saved']);assert.equal(s.sent.find(p=>p.stage==='picture').source,'Grade picture');
});
