const {test}=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../frontend/library-grants');
const tick=()=>new Promise(r=>setImmediate(r));
function setup(foreground){
 const sockets=[],timers=[];
 const grants=create({foreground,url:'ws://local/api/library/grants',socket:()=>{const s={readyState:0,sent:[],send(v){this.sent.push(JSON.parse(v));},close(){this.readyState=3;this.onclose();},open(){this.readyState=1;this.onopen();},receive(v){this.onmessage({data:JSON.stringify(v)});}};sockets.push(s);return s;},timer:fn=>timers.push(fn),interval:()=>null});
 return {grants,sockets,timers};
}
test('one ask waits without HTTP retries, is promoted and cancels immediately',async()=>{
 const {grants,sockets}=setup(),abort=new AbortController();
 const pending=grants.acquire('scan.dng','source',abort.signal,80);sockets[0].open();
 assert.equal(sockets[0].sent.length,1);const id=sockets[0].sent[0].id;
 sockets[0].receive({type:'waiting',id,reason:'paused for Grade',grade:'scan.dng'});
 grants.promote('scan.dng',10);assert.equal(sockets[0].sent[1].type,'priority');
 assert.equal(grants.snapshot().jobs[0].state,'waiting');
 abort.abort();await assert.rejects(pending,{name:'AbortError'});
 assert.equal(sockets[0].sent.at(-1).type,'cancel');assert.equal(grants.snapshot().jobs.length,0);grants.close();
});
test('reconnect resubmits waiting work once and aborts and restarts active work',async()=>{
 const {grants,sockets,timers}=setup();let attempts=0;
 const active=grants.run('photo.jpg','source',null,async(id,signal)=>{attempts++;if(attempts===1)await new Promise((r,j)=>signal.addEventListener('abort',()=>j(new DOMException('lost','AbortError'))));return 42;});
 const waiting=grants.acquire('scan.dng','source');sockets[0].open();
 sockets[0].receive({type:'granted',id:sockets[0].sent[0].id});await tick();
 sockets[0].close();await tick();timers.shift()();sockets[1].open();
 assert.equal(sockets[1].sent.filter(v=>v.type==='ask'&&v.path==='scan.dng').length,1);
 for(const j of sockets[1].sent.filter(v=>v.type==='ask'))sockets[1].receive({type:'granted',id:j.id});
 assert.equal(await active,42);grants.finish(await waiting);grants.close();
});
test('a terminal GPU capacity refusal is typed and not replayed on reconnect',async()=>{
 const {grants,sockets,timers}=setup(),controller=new AbortController();
 const oversized=grants.acquire('repaired.arw','source',controller.signal,10,640,2_109_988_864,true);
 const fitting=grants.acquire('other.arw','source',controller.signal,10,640,500_000_000,true);
 sockets[0].open();const [first,second]=sockets[0].sent;
 sockets[0].receive({type:'waiting',id:first.id,reason:'system reserve'});
 sockets[0].receive({type:'gpu-too-large',id:first.id});
 await assert.rejects(oversized,error=>error.gpuTooLarge===true&&!error.gpuUnavailable&&!error.needsMemory);
 assert.deepEqual(grants.snapshot().jobs.map(job=>job.path),['other.arw']);
 assert.equal(sockets[0].sent.length,2,'No finish is needed for a dropped ask');
 sockets[0].close();timers.shift()();sockets[1].open();
 assert.deepEqual(sockets[1].sent.filter(value=>value.type==='ask').map(value=>value.id),[second.id]);
 controller.abort();await assert.rejects(fitting,{name:'AbortError'});grants.close();
});
test('finishing and changed outcomes release their grant exactly once',async()=>{
 const {grants,sockets}=setup();const work=grants.run('photo.jpg','quick',null,async()=>{throw Error('Photo changed during read');});sockets[0].open();sockets[0].receive({type:'granted',id:sockets[0].sent[0].id});
 await assert.rejects(work,/changed/);assert.equal(sockets[0].sent.at(-1).outcome,'changed');assert.equal(grants.snapshot().jobs.length,0);grants.close();
});


test('changed source work leaves no queue failure',async()=>{
 const {create:queue}=require('../frontend/library-scene-scheduler');
 const states=[],sources=queue(1,undefined,{onChange:(_,state)=>states.push(state)});
 await assert.rejects(sources.submit('photo',async()=>{throw new DOMException('Source settings changed during development.','AbortError');}),{name:'AbortError'});
 assert.deepEqual(sources.snapshot().failures,[]);assert.ok(states.includes('changed'));
});


test('thirty paused cells send one ask each without polling',async()=>{
 const {grants,sockets}=setup(),abort=new AbortController();
 const pending=Array.from({length:30},(_,i)=>grants.acquire(`scan-${i}.dng`,'source',abort.signal));
 const settled=Promise.allSettled(pending);sockets[0].open();
 for(const ask of [...sockets[0].sent])sockets[0].receive({type:'waiting',id:ask.id,reason:'paused for Grade',grade:'scan.dng'});
 await tick();await tick();
 assert.equal(sockets[0].sent.length,30);assert.equal(grants.snapshot().jobs.length,30);
 sockets[0].receive({type:'grade',name:'next.dng',bytes:4e9});assert.ok(grants.snapshot().jobs.every(j=>j.grade==='next.dng'));
 abort.abort();assert.ok((await settled).every(r=>r.status==='rejected'));grants.close();
});


test('hidden window class changes use the channel and survive reconnect',async()=>{
 const {grants,sockets,timers}=setup();
 grants.visibility(false);
 const abort=new AbortController(),pending=grants.acquire('hidden.jpg','source',abort.signal);
 sockets[0].open();assert.deepEqual(sockets[0].sent[0],{type:'visibility',visible:false});
 sockets[0].close();timers.shift()();sockets[1].open();
 assert.deepEqual(sockets[1].sent[0],{type:'visibility',visible:false});
 grants.visibility(true);assert.deepEqual(sockets[1].sent.at(-1),{type:'visibility',visible:true});
 abort.abort();await assert.rejects(pending,{name:'AbortError'});grants.close();
});


test('native minimisation keeps a visible Chromium page in eventually until restored',async()=>{
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
 const listeners={},sockets=[];let native;
 const document={visibilityState:'visible',addEventListener:(type,fn)=>listeners[type]=fn};
 const root={document,crypto:require('node:crypto').webcrypto,dispatchEvent:()=>{},addEventListener:()=>{},
  hdrFinisherDesktop:{onWindowStateChanged:fn=>native=fn,getWindowState:async()=>({visible:true})}};
 class Socket{constructor(){this.readyState=0;this.sent=[];sockets.push(this);}send(v){this.sent.push(JSON.parse(v));}close(){this.readyState=3;this.onclose();}}
 const context={window:root,location:{origin:'http://local'},WebSocket:Socket,DOMException,AbortController,Event,
  setTimeout,clearTimeout,setInterval:()=>null,clearInterval};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../frontend/library-grants.js'),'utf8'),context);
 await tick();const abort=new AbortController(),pending=root.HDRLibraryGrants.acquire('a.jpg','source',abort.signal);
 sockets[0].readyState=1;sockets[0].onopen();
 native({visible:false});assert.equal(sockets[0].sent.at(-1).visible,false);
 listeners.visibilitychange();assert.equal(sockets[0].sent.at(-1).visible,false);
 native({visible:true});assert.equal(sockets[0].sent.at(-1).visible,true);
 document.visibilityState='hidden';listeners.visibilitychange();native({visible:true});
 assert.equal(sockets[0].sent.at(-1).visible,false);
 abort.abort();await assert.rejects(pending,{name:'AbortError'});root.HDRLibraryGrants.close();
});


test('GPU completion keeps the grant until the bounded save is acknowledged and finished',async()=>{
 const {grants,sockets}=setup();
 let saving=false;
 const work=grants.run('photo.jpg','source',null,async id=>{await grants.gpuDone(id);saving=true;return 42;});
 sockets[0].open();const id=sockets[0].sent[0].id;
 sockets[0].receive({type:'granted',id});await tick();
 assert.equal(sockets[0].sent.at(-1).type,'gpu-done');
 assert.equal(grants.snapshot().jobs.length,1);assert.equal(saving,false);
 sockets[0].receive({type:'saving',id});assert.equal(await work,42);
 assert.equal(saving,true);assert.equal(sockets[0].sent.at(-1).type,'finish');grants.close();
});

test('disconnect while waiting to save cancels that attempt and restarts without hanging',async()=>{
 const {grants,sockets,timers}=setup();let attempts=0;
 const work=grants.run('photo.jpg','source',null,async id=>{attempts++;if(attempts===1)await grants.gpuDone(id);return 42;});
 sockets[0].open();sockets[0].receive({type:'granted',id:sockets[0].sent[0].id});await tick();
 sockets[0].close();await tick();timers.shift()();sockets[1].open();
 sockets[1].receive({type:'granted',id:sockets[1].sent[0].id});
 assert.equal(await work,42);assert.equal(attempts,2);grants.close();
});


test('GPU retry returns once at the front with its original atomic descriptor',async()=>{
 const {grants,sockets}=setup();
 const initial=grants.acquire('photo.raw','source',null,10,640,1234,true);
 sockets[0].open();sockets[0].receive({type:'granted',id:sockets[0].sent[0].id});
 let attempts=0;
 const work=grants.run('photo.raw','source',null,async()=>{
  if(++attempts===1)throw Object.assign(Error('oom'),{libraryRequeue:true,gpuRetry:true});return 42;
 },10,await initial);
 await tick();const retry=sockets[0].sent.filter(v=>v.type==='ask').at(-1);
 assert.equal(retry.order,-1);assert.equal(retry.edge,640);assert.equal(retry.gpu_bytes,1234);assert.equal(retry.gpu_unified,true);
 sockets[0].receive({type:'granted',id:retry.id});assert.equal(await work,42);grants.close();
});

test('device loss releases active GPU grants and leaves waiting asks live',async()=>{
 const {grants,sockets}=setup();
 const a=grants.acquire('a.raw','source',null,10,640,123),b=grants.acquire('b.raw','source',null,10,640,123);
 sockets[0].open();const asks=sockets[0].sent.filter(v=>v.type==='ask');
 sockets[0].receive({type:'granted',id:asks[0].id});const active=await a;
 grants.gpuLost();assert.equal(active.connection.signal.aborted,true);
 assert.equal(grants.snapshot().jobs.length,1);
 sockets[0].receive({type:'granted',id:asks[1].id});grants.finish(await b);grants.close();
});


test('visible filmstrip promotion does not turn screen neighbour work into now work',async()=>{
 const {grants,sockets}=setup(),controller=new AbortController();
 const pending=[grants.acquire('photo','source',controller.signal,50,640),grants.acquire('photo','source',controller.signal,50,2560)];
 const done=Promise.allSettled(pending);sockets[0].open();grants.promote('photo',10,640);
 const promotions=sockets[0].sent.filter(v=>v.type==='priority');
 assert.equal(promotions.length,1);assert.equal(promotions[0].id,sockets[0].sent[0].id);
 controller.abort();await done;grants.close();
});


test('terminal memory outcome releases once without running or recording a broken photo',async()=>{
 const {grants,sockets}=setup();const {create:queue}=require('../frontend/library-scene-scheduler');
 const states=[],sources=queue(1,undefined,{onChange:(_,state)=>states.push(state)});let ran=false;
 const work=sources.submit('big.avif',()=>grants.run('big.avif','source',null,async()=>{ran=true;}));
 await tick();sockets[0].open();const id=sockets[0].sent[0].id;
 sockets[0].receive({type:'needs-memory',id,estimate:2.362e9});
 await assert.rejects(work,e=>e.needsMemory===true);
 assert.equal(ran,false);assert.deepEqual(sources.snapshot().failures,[]);
 assert.ok(states.includes('needs-memory'));assert.equal(grants.snapshot().jobs.length,0);
 assert.equal(sockets[0].sent.filter(v=>v.type==='finish').length,1);
 // A new viewport demand can make one fresh attempt.
 const retry=grants.acquire('big.avif','source');const next=sockets[0].sent.at(-1).id;
 sockets[0].receive({type:'granted',id:next});grants.finish(await retry);grants.close();
});


test('reclamation acknowledgement waits for cache release and preserves queued requests',async()=>{
 let done;const released=new Promise(r=>done=r),sent=[];
 const socket={readyState:1,send:v=>sent.push(JSON.parse(v)),close(){}};
 const grants=create({url:'ws://test',socket:()=>socket,interval:()=>null,reclaim:bytes=>{assert.equal(bytes,123);return released;}});
 const abort=new AbortController(),pending=grants.acquire('photo','source',abort.signal);
 socket.onopen();socket.onmessage({data:JSON.stringify({type:'reclaim',id:'blocked',epoch:4,bytes:123})});
 await tick();assert.equal(sent.filter(v=>v.type==='reclaimed').length,0);
 done(128);await tick();assert.equal(sent.filter(v=>v.type==='reclaimed').length,1);assert.equal(sent.find(v=>v.type==='reclaimed').released,128);
 assert.equal(grants.snapshot().jobs.length,1);
 abort.abort();await assert.rejects(pending,{name:'AbortError'});grants.close();
});


test('dead-upload collection acknowledges without evicting cache entries',async()=>{
 const sockets=[],calls=[];
 const grants=create({url:'ws://local',socket:()=>{const s={readyState:1,send(v){calls.push(JSON.parse(v));},close(){}};sockets.push(s);return s;},interval:()=>null,collect:async()=>{calls.push('collect');return 0;},reclaim:async()=>{throw Error('Cache eviction was not requested');}});
 const controller=new AbortController();const pending=grants.acquire('ordinary.dng','source',controller.signal);
 sockets[0].onmessage({data:JSON.stringify({type:'collect',epoch:4})});await tick();await tick();
 assert.ok(calls.includes('collect'));assert.deepEqual(calls.at(-1),{type:'reclaimed',epoch:4,released:0});
 controller.abort();await assert.rejects(pending,{name:'AbortError'});grants.close();
});

test('direct pictures cover RAW and SDR formats; mezzanine-only formats need no preview grant',()=>{
 const {previewSupported}=require('../frontend/library-grants');
 for(const p of ['ordinary.DNG','camera.ARW','image.JPG','image.png','image.cr2|copy|version','image.tif','image.heic','image.avif','image.jxl'])assert.ok(previewSupported(p));
 for(const p of ['DSC01287.exr','image.pfm','image.hdr'])assert.equal(previewSupported(p),false);
});

test('a preempted turn is handed back instead of re-asked inside the caller slot',async()=>{
 const {grants,sockets}=setup();let attempts=0;
 const work=grants.run('photo.arw','source',null,async(id,signal)=>{attempts++;await new Promise((r,j)=>signal.addEventListener('abort',()=>j(new DOMException('preempted','AbortError'))));},10,null,{requeueLane:true});
 sockets[0].open();const id=sockets[0].sent[0].id;sockets[0].receive({type:'granted',id});await tick();
 sockets[0].receive({type:'gpu-preempt',id});
 await assert.rejects(work,error=>error.laneRequeue===true);
 assert.equal(attempts,1);assert.equal(sockets[0].sent.filter(v=>v.type==='ask').length,1);
 assert.equal(sockets[0].sent.at(-1).type,'cancel');assert.equal(grants.snapshot().jobs.length,0);grants.close();
});


test('Grade cancels rejected-GPU CPU work and releases its grant',async()=>{
 const {grants,sockets}=setup();
 const work=grants.run('photo.arw','edge-cpu',null,async(id,signal)=>{
  await new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('cancelled','AbortError'))));
 },80,null,{requeueLane:true});
 sockets[0].open();const id=sockets[0].sent[0].id;sockets[0].receive({type:'granted',id});await tick();
 sockets[0].receive({type:'grade',name:'opening'});
 await assert.rejects(work,{name:'AbortError'});
 assert.equal(grants.snapshot().jobs.length,0);
 assert.equal(sockets[0].sent.at(-1).type,'cancel');
 grants.close();
});


test('quick admission uses the requested camera-picture edge',async()=>{
 const {grants,sockets}=setup();
 const work=grants.run('dxo.dng','quick',null,async()=>true,10,null,{edge:640});
 sockets[0].open();const ask=sockets[0].sent[0];
 assert.equal(ask.edge,640);assert.equal(ask.kind,'quick');
 sockets[0].receive({type:'granted',id:ask.id});assert.equal(await work,true);grants.close();
});

for(const visible of [true,false])test(`new native visibility ${visible} wins over a stale startup snapshot`,async()=>{
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
 let native,resolveSnapshot;
 const root={document:{visibilityState:'visible',addEventListener:()=>{}},crypto:require('node:crypto').webcrypto,
  dispatchEvent:()=>{},addEventListener:()=>{},hdrFinisherDesktop:{onWindowStateChanged:fn=>native=fn,
   getWindowState:()=>new Promise(resolve=>resolveSnapshot=resolve)}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../frontend/library-grants.js'),'utf8'),{
  window:root,location:{origin:'http://local'},DOMException,AbortController,Event,
  WebSocket:class {constructor(){this.readyState=0;}send(){}close(){}},
  setTimeout,clearTimeout,setInterval:()=>null,clearInterval});
 native({visible});resolveSnapshot({visible:!visible});await tick();
 assert.equal(root.HDRLibraryGrants.snapshot().visible,visible);
 root.HDRLibraryGrants.close();
});

test('Library draws wait through Grade backend readiness until picture release, with cancellation',async()=>{
 const {grants,sockets,timers}=setup();const signal=new AbortController();
 const pending=grants.acquire('photo','quick',signal.signal);sockets[0].open();
 sockets[0].receive({type:'grade-opening',active:true});
 let started=false;const draw=grants.waitForGrade(signal.signal).then(()=>{started=true;});
 await tick();assert.equal(started,false);assert.equal(grants.snapshot().opening,true);
 sockets[0].receive({type:'grade-opening',active:false});timers.shift()();await draw;
 assert.equal(started,true);
 sockets[0].receive({type:'grade-opening',active:true});const cancelled=grants.waitForGrade(signal.signal);
 signal.abort();timers.shift()();await assert.rejects(cancelled,{name:'AbortError'});
 await assert.rejects(pending,{name:'AbortError'});grants.close();
});

 test('a cached-only Library subscribes before drawing and waits for its initial priority state',async()=>{
 const {grants,sockets,timers}=setup();grants.start();assert.equal(sockets.length,1);sockets[0].open();
 let drew=false;const draw=grants.waitForGrade().then(()=>{drew=true;});await tick();assert.equal(drew,false);
 sockets[0].receive({type:'grade-opening',active:true});timers.shift()();await tick();assert.equal(drew,false);
 sockets[0].receive({type:'grade-opening',active:false});timers.shift()();await draw;assert.equal(drew,true);grants.close();
});


test('foreground release ignores an old server echo and wakes waiters without clearing Grade opening',async()=>{
 const {createForeground}=require('../frontend/library-grants'),foreground=createForeground();
 const {grants,sockets}=setup(foreground);
 grants.start();sockets[0].open();
 sockets[0].receive({type:'grade-opening',active:true});
 foreground.receive({owner:'editor',version:2,active:true,until:Date.now()+1200});
 let resumed=false;const waiting=foreground.wait().then(()=>resumed=true);
 foreground.receive({owner:'editor',version:3,active:false,until:Date.now()});
 sockets[0].receive({type:'grade-foreground',tickets:[{owner:'editor',version:2,ttl_ms:1200}]});
 await waiting;assert.equal(resumed,true);
 assert.equal(foreground.active(),false);assert.equal(grants.gradeOpening(),true);
 sockets[0].receive({type:'grade-foreground',tickets:[{owner:'another-editor',version:3,ttl_ms:1200}]});
 foreground.receive({owner:'another-editor',version:2,active:false,until:Date.now()});
 assert.equal(foreground.active(),true);
 sockets[0].receive({type:'grade-foreground',tickets:[]});
 assert.equal(foreground.active(),false);
 grants.close();
});

test('a cancelled running task keeps its grant until its cleanup acknowledges',async()=>{
 const {grants,sockets}=setup(),abort=new AbortController(),held=Promise.withResolvers();
 const work=grants.run('raw','source',abort.signal,async()=>{await held.promise;return 42;});
 sockets[0].open();const {id}=sockets[0].sent[0];sockets[0].receive({type:'granted',id});await tick();
 abort.abort();
 assert.equal(sockets[0].sent.filter(value=>value.type==='finish'||value.type==='cancel').length,0);
 held.resolve();await work;
 assert.equal(sockets[0].sent.at(-1).id,id);
 grants.close();
});

test('delayed completion and failed preparation release after the last live owner plus 2.5 seconds',async()=>{
 const {createGradeForeground}=require('../frontend/library-grants');
 let now=0, timer, sent=[];
 const grade=createGradeForeground({eligible:()=>true,owner:'grade',now:()=>now,send:value=>sent.push(value),
   timer:(fn,ms)=>(timer={fn,at:now+ms}),clear:()=>{timer=null;}});
 const advance=ms=>{now+=ms;if(timer?.at<=now)timer.fn();};
 const render=grade.begin();
 await assert.rejects(grade.run(async()=>{throw Error('preparation failed');}),/failed/);
 advance(400);advance(400);
 assert.ok(sent.every(value=>value.active));
 render();advance(2499);assert.equal(sent.at(-1).active,true);
 advance(1);assert.equal(sent.at(-1).active,false);
 assert.equal(timer,null);
});
