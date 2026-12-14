const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {run}=require('../desktop/quick-library-test.cjs');
test('unset quick switch touches no app, page, filesystem or backend capability',async()=>{
  const trap=new Proxy({},{get(){throw Error('ordinary startup must stay inert');}});
  await run({app:trap,window:trap,backend:trap,configPath:''});
});
function uploads(Worker){
  const context={window:{},document:{currentScript:{src:'http://localhost/static/library-upload.js'}},URL,Worker,ArrayBuffer,DOMException,TextDecoder,Map,setTimeout,clearTimeout};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../frontend/library-upload.js'),'utf8'),context);
  return context.window.HDRLibraryUpload;
}
test('worker construction and asynchronous start failures reject promptly',async()=>{
  await assert.rejects(uploads(class{constructor(){throw Error('start failed');}}).send('/upload',{}),/start failed/);
  let worker;const api=uploads(class{constructor(){worker=this;}postMessage(){}terminate(){}});
  const task=api.send('/upload',{body:new ArrayBuffer(8)});worker.onerror();await assert.rejects(task,/could not start/);
});
test('backend error status reaches caller and transferred buffer is listed',async()=>{
  let worker,message,transfer;const api=uploads(class{constructor(){worker=this;}postMessage(m,t){message=m;transfer=t;}terminate(){}});
  const body=new ArrayBuffer(8),task=api.send('/upload',{body});assert.equal(transfer[0],body);
  worker.onmessage({data:{id:message.id,ok:false,status:409,text:'changed'}});
  const result=await task;assert.equal(result.ok,false);assert.equal(result.status,409);assert.equal(result.text,'changed');
});
test('cancelled photo settles and tells the worker to abort',async()=>{
  const messages=[];const api=uploads(class{postMessage(m){messages.push(m);}terminate(){}});
  const controller=new AbortController(),task=api.send('/upload',{body:new ArrayBuffer(8),signal:controller.signal});
  controller.abort();await assert.rejects(task,{name:'AbortError'});assert.equal(messages.at(-1).cancel,messages[0].id);
  await assert.rejects(api.send('/upload',{signal:controller.signal}),{name:'AbortError'});
});
test('worker converts HTTP and network failures into settled responses',async()=>{
  const replies=[];let fetchCall;
  const context={self:{postMessage:v=>replies.push(v)},AbortController,fetch:async(url,args)=>{fetchCall=args;return {ok:false,status:503,text:async()=>'{"detail":"unavailable"}'};}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../frontend/library-upload-worker.js'),'utf8'),context);
  await context.self.onmessage({data:{id:1,url:'/upload',body:new ArrayBuffer(8)}});
  assert.equal(replies[0].status,503);assert.ok(fetchCall.signal);
  context.fetch=async()=>{throw Error('network failed');};await context.self.onmessage({data:{id:2,url:'/upload'}});
  assert.match(replies[1].error,/network failed/);
});
test('quick check refuses ordinary and external profiles before touching page or backend',async()=>{
  const trap=new Proxy({},{get(){throw Error('unexpected capability access');}});
  await assert.rejects(run({app:{getPath:()=> 'C:\\Users\\Steve\\AppData\\Roaming\\hdr-finisher-desktop'},window:trap,backend:trap,configPath:'x'}),/test- profile/);
  await assert.rejects(run({app:{getPath:()=> 'D:\\scratch\\test-quick'},window:trap,backend:trap,configPath:'C:\\elsewhere\\quick-config.json'}),/inside the test profile/);
});

test('upload releases the transferred message root and collects its worker heap',async()=>{
 const body=new ArrayBuffer(16),data={id:7,url:'/upload',body};let sent,collections=0;
 const context={self:{postMessage:()=>{}},AbortController,Promise,
  gc:options=>{collections++;assert.equal(options.flavor,'last-resort');},
  fetch:async(url,args)=>{sent=args.body;return {ok:true,status:200,text:async()=>''};}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../frontend/library-upload-worker.js'),'utf8'),context);
 await context.self.onmessage({data});assert.equal(sent,body);assert.equal(data.body,null);assert.equal(collections,1);
});

test('source response headers and bytes survive worker transfer, including error JSON',async()=>{
 let worker,message;const api=uploads(class{constructor(){worker=this;}postMessage(m){message=m;}terminate(){}});
 const task=api.fetchSource('/source',{body:'{}'});assert.equal(message.responseType,'buffer');
 const body=new TextEncoder().encode('{"detail":"no source"}').buffer;
 worker.onmessage({data:{id:message.id,ok:false,status:422,body,headerEntries:[['content-type','application/json']]}});
 const response=await task;assert.equal(response.status,422);assert.equal(response.headers.get('Content-Type'),'application/json');
 assert.equal(await response.arrayBuffer(),body);assert.equal((await response.json()).detail,'no source');
 const replies=[];const context={self:{postMessage:(value,transfer)=>replies.push({value,transfer})},AbortController,
  fetch:async()=>({ok:true,status:200,headers:new Map([['x-meta','yes']]),arrayBuffer:async()=>body})};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../frontend/library-upload-worker.js'),'utf8'),context);
 await context.self.onmessage({data:{id:9,url:'/source',responseType:'buffer'}});
 assert.equal(replies[0].value.body,body);assert.equal(replies[0].transfer[0],body);
});


test('picture progress uses page time, ignores pre-browse events and duplicate draws',()=>{
 const {pictures}=require('../tools/library-quick-metrics.cjs');
 const result=pictures([{stage:'picture_shown',path:'D:/copy/a.jpg',at:99},
  {stage:'picture_shown',path:'D:/copy/a.jpg',at:250},
  {stage:'picture_shown',path:'D:/copy/a.jpg',at:900},
  {stage:'picture_camera_preview_decoded',path:'D:/copy/a.jpg',at:200}],100);
 assert.equal(result.shown.get('D:/copy/a.jpg'),.15);assert.equal(result.preview.get('D:/copy/a.jpg'),.1);
 assert.equal(result.shown.size,1);
});
test('a displayed CPU result does not hide a GPU fallback or turn planned CPU work into a failure',()=>{
 const {sourceFallbacks}=require('../tools/library-quick-metrics.cjs');
 const events=[
  {at:99,path:'prior',stage:'picture_source_gpu_fallback'},
  {at:120,path:'raw',stage:'picture_source_cpu_selected',reason:'gpu-too-large'},
  {at:150,path:'image',stage:'picture_development_gpu_fallback',reason:'device lost'},
  {at:160,path:'image',stage:'picture_source_gpu_fallback',reason:'device lost'},
  {at:180,path:'image',stage:'picture_source_cpu_completed'},
  {at:200,path:'image',stage:'picture_shown'},
 ];
 assert.deepEqual(sourceFallbacks(events,100),[{path:'image',reason:'device lost'}]);
});

test('photo coverage includes every eligible photo, not just the pictured subset',()=>{
 const {coverage}=require('../tools/library-quick-metrics.cjs');
 const files=Array.from({length:33},(_,index)=>`/photos/${index}.jpg`);
 const shown=new Map(files.slice(0,29).map(file=>[file,1]));
 assert.deepEqual(coverage(files,shown),{eligible:33,pictured:29,complete:false,missing:files.slice(29)});
 for(const file of files)shown.set(file,1);
 assert.equal(coverage(files,shown).complete,true);
 assert.equal(coverage([],shown).complete,false);
});
test('per-photo diagnostics separate unrequested files, memory waits and decode failures',()=>{
 const {photoDiagnostics}=require('../tools/library-quick-metrics.cjs');
 const files=['/camera/a.ARW','/camera/b.exr','/camera/c.raf','/camera/d.dng'];
 const events=[{stage:'picture_work_waiting',path:files[0],at:200},
  {stage:'picture_shown',path:files[0],at:700,reason:'camera picture'},
  {stage:'picture_shown',path:files[0],at:1700,reason:'camera picture'},
  {stage:'picture_work_waiting',path:files[1],at:200},
  {stage:'picture_work_failed',path:files[1],at:500,reason:'decode failed'},
  {stage:'picture_work_waiting',path:files[3],at:300}];
 const log=[{request:'a',path:files[0],granted_at:1,wait_ms:20},
  {request:'d',path:files[3],granted_at:null,wait_ms:60000,reason:'system reserve'}]
  .map(d=>'[library] library_grant_completed '+JSON.stringify(d)).join('\n');
 const result=photoDiagnostics(files,events,100,log,{jobs:[{path:files[3],reason:'system reserve'}]},{});
 assert.equal(result.photos[0].first_picture_s,.6);
 assert.equal(result.photos[0].request_to_picture_s,.5);
 assert.equal(result.by_type.ARW.granted,1);
 assert.equal(result.by_type.EXR.failures,1);
 assert.equal(result.by_type.RAF.requested,0);
 assert.equal(result.by_type.DNG.ungranted,1);
 assert.deepEqual(result.by_type.DNG.wait_reasons,['system reserve']);
 assert.equal(result.photos[3].pending_grants[0].reason,'system reserve');
});
test('same-named photos in different folders are counted separately',()=>{
 const {pictures,coverage}=require('../tools/library-quick-metrics.cjs');
 const files=['D:/one/a.jpg','D:/two/a.jpg'];
 const shown=pictures([{stage:'picture_shown',path:files[0],at:200}],100).shown;
 assert.deepEqual(coverage(files,shown),{eligible:2,pictured:1,complete:false,missing:[files[1]]});
});
test('viewport coverage excludes unvisited rows but still catches a visible photo never requested',()=>{
 const {viewportCoverage}=require('../tools/library-quick-metrics.cjs');
 const files=Array.from({length:33},(_,i)=>`/photos/${i}.arw`);
 const seen=files.slice(0,6).map(path=>({path}));
 const shown=new Map(files.slice(0,6).map(path=>[path,1]));
 const result=viewportCoverage(files,seen,shown);
 assert.equal(result.complete,true);assert.equal(result.eligible,6);
 assert.equal(result.unvisited.length,27);
 shown.delete(files[5]);
 assert.deepEqual(viewportCoverage(files,seen,shown).missing,[files[5]]);
 assert.equal(viewportCoverage(files,[],shown).complete,false);
});
test('hidden windows and absent frame evidence invalidate drawing-gap measurements',()=>{
 const {visibility}=require('../tools/library-quick-metrics.cjs');
 assert.equal(visibility({hidden:true,native_hidden:false,frames:300}).valid,false);
 assert.equal(visibility({hidden:false,native_hidden:false,frames:0}).valid,false);
 assert.equal(visibility({hidden:false,native_hidden:false,frames:300}).valid,true);
 assert.equal(visibility({hidden:false,native_hidden:true,frames:300}).valid,false);
 assert.equal(visibility({hidden:false,frames:300}).valid,false);
 assert.equal(visibility().valid,false);
});
test('native hide and minimize events stay recorded even after the window returns',()=>{
 const {EventEmitter}=require('node:events');
 const {observeVisibility}=require('../desktop/quick-library-test.cjs');
 for(const event of ['hide','minimize']){
  const window=Object.assign(new EventEmitter(),{isVisible:()=>true,isMinimized:()=>false});
  const observer=observeVisibility(window);
  assert.equal(observer.result.hidden,false);
  window.emit(event);window.emit('show');window.emit('restore');
  assert.equal(observer.result.hidden,true);
  observer.stop();assert.equal(window.listenerCount(event),0);
 }
 for(const state of [{visible:false,minimized:false},{visible:true,minimized:true}]){
  const window=Object.assign(new EventEmitter(),{isVisible:()=>state.visible,isMinimized:()=>state.minimized});
  const observer=observeVisibility(window);assert.equal(observer.result.hidden,true);observer.stop();
 }
});


test('picture wait includes browse/scroll time before the probe was queued',()=>{
 const {photoDiagnostics}=require('../tools/library-quick-metrics.cjs');
 const files=['/photos/a.arw','/photos/b.arw'];
 const events=[{stage:'picture_work_waiting',path:files[0],at:200},{stage:'picture_work_waiting',path:files[1],at:1500},
  {stage:'picture_shown',path:files[0],at:2000,reason:'camera picture'},{stage:'picture_shown',path:files[1],at:2000,reason:'camera picture'}];
 const rows=photoDiagnostics(files,events,100,'',{}, {}, {},[{at:100},{at:1300}]).photos;
 assert.equal(rows[0].action_to_picture_s,1.9);assert.equal(rows[1].action_to_picture_s,.7);
 assert.equal(rows[1].request_to_picture_s,.5);
});

test('diagnostics retain renderer progress and native visibility without an unbounded console log',()=>{
 const {EventEmitter}=require('node:events'),os=require('node:os');
 const {observeDiagnostics}=require('../desktop/quick-library-test.cjs');
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'hdr-finisher-test-diagnostic-'));
 const webContents=new EventEmitter(),stages=[];
 const window={webContents,isVisible:()=>true,isMinimized:()=>false,isFocused:()=>false,getBounds:()=>({width:1408,height:794})};
 const observer=observeDiagnostics(window,profile,value=>stages.push(value),{cache:path.join(profile,'Cache')});
 try {
  webContents.emit('console-message',{},1,'QUICK_LIBRARY_STAGE:observe');
  for(let index=0;index<25;index++)webContents.emit('console-message',{},1,'message '+index);
  webContents.emit('console-message',{},1,'QUICK_LIBRARY_PROGRESS:'+JSON.stringify({frames:20,hidden:true,last_frame_ms:90000}));
  const result=JSON.parse(fs.readFileSync(path.join(profile,'quick-diagnostic.json'),'utf8'));
  assert.deepEqual(stages,['observe']);
  assert.equal(result.visible,true);assert.equal(result.focused,false);
  assert.equal(result.progress.hidden,true);assert.equal(result.progress.frames,20);
  assert.equal(result.messages.length,20);assert.equal(result.messages[0],'message 6');
  assert.equal(result.cache,path.join(profile,'Cache'));
 } finally {observer.stop();fs.rmSync(profile,{recursive:true,force:true});}
 assert.equal(webContents.listenerCount('console-message'),0);
});

function observation(initiallyHidden=false,single=null) {
 const source=fs.readFileSync(path.join(__dirname,'../tools/quick-library-scenario.js'),'utf8');
 const listeners=new Map(),frames=new Map(),intervals=new Set();
 let nextFrame=0,clock=0;
 const document={hidden:initiallyHidden,visibilityState:initiallyHidden?'hidden':'visible',
  addEventListener:(name,callback)=>{if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(callback);},
  removeEventListener:(name,callback)=>listeners.get(name)?.delete(callback),
  querySelectorAll:()=>[],getElementById:name=>name==='library-grid'?{getBoundingClientRect:()=>({top:0,bottom:100})}:null};
 const context={document,console:{log(){}},performance:{now:()=>clock,timeOrigin:0},
  requestAnimationFrame:callback=>{frames.set(++nextFrame,callback);return nextFrame;},cancelAnimationFrame:handle=>frames.delete(handle),
  setTimeout:callback=>{clock+=1000;queueMicrotask(callback);},setInterval:callback=>{intervals.add(callback);return callback;},clearInterval:callback=>intervals.delete(callback),
  window:{HDRLibraryStopwatch(){},addEventListener(){},removeEventListener(){}},
  HDRLibrary:{getSnapshot:()=>({total:1,paths:['/photo.jpg']}),browse:async()=>{}},
  HDRLibraryScenes:{snapshot:()=>({})},HDRLibraryGrants:{snapshot:()=>({})},
  fetch:async()=>({ok:true}),localStorage:{setItem(){}}};
 const config={folder:'/photos',seconds:1};
 if(single){
  const paths=['/other/a.jpg','/photos/a.jpg','/photos/b.jpg','/photos/c.jpg'];
  let index=0;
  const canvas={dataset:{pictureEdge:'2560'},getBoundingClientRect:()=>({width:100})};
  const select=i=>{index=i;canvas.dataset.picturePath=paths[i];};
  const cell={dataset:{path:paths[1]},click:()=>select(1)};
  document.querySelector=selector=>selector.startsWith('#grid-space')?cell:canvas;
  document.getElementById=id=>id==='single-view'?{click(){}}:id==='single-picture'?canvas:null;
  document.body={dispatchEvent:({key})=>{if(!single.stuck)select(index+(key==='ArrowRight'?1:-1));}};
  context.KeyboardEvent=function(type,{key}){this.key=key;};
  context.getComputedStyle=()=>({display:'block',visibility:'visible'});
  context.HDRLibrary.getSnapshot=()=>({paths,selected:paths[index],sort:'name'});
  Object.assign(config,{singleMode:true,steps:single.steps,back:single.back,pace:0});
 }
 const result=vm.runInNewContext(`(${source})(${JSON.stringify(config)})`,context);
 return {result,frames,intervals,listeners,
  draw(ms=0){clock+=ms;const pending=[...frames.values()];frames.clear();for(const callback of pending)callback(clock);},
  hide(){document.hidden=true;document.visibilityState='hidden';for(const callback of [...listeners.get('visibilitychange')||[]])callback();}};
}

test('Single checks each forward and return picture and averages the two middle step times',async()=>{
 const check=observation(false,{steps:2,back:true});
 for(const ms of [7,60,20,10,41,1]){await new Promise(setImmediate);check.draw(ms);}
 const {single,errors}=await check.result;
 assert.equal(errors.length,0);
 assert.deepEqual(Array.from(single.steps,s=>s.name),['b.jpg','c.jpg','b.jpg','a.jpg']);
 assert.equal(single.step_median_ms,30.5);
});

test('Single rejects a missed arrow even when the old sharp picture still matches the selection',async()=>{
 const check=observation(false,{steps:1,stuck:true});
 await new Promise(setImmediate);check.draw(7);
 const result=await check.result;
 assert.equal(result.stage,'single step 1');
 assert.match(result.errors.join('\n'),/b\.jpg.*a\.jpg/);
});

test('visible observation still waits for an actual animation frame',async()=>{
 const check=observation();let settled=false;check.result.then(()=>{settled=true;});
 await new Promise(setImmediate);assert.equal(settled,false);
 check.draw();const result=await check.result;
 assert.equal(result.stage,'done');assert.equal(result.errors.length,0);assert.equal(result.probe.frames,1);
 assert.equal(check.intervals.size,0);assert.equal(check.listeners.get('visibilitychange').size,0);
});

test('already hidden observation reports the cause instead of waiting forever for a frame',async()=>{
 const check=observation(true),result=await check.result;
 assert.equal(result.stage,'observe: final frame');assert.match(result.errors.join('\n'),/hidden or occluded/);
 assert.equal(result.probe.hidden,true);assert.equal(check.intervals.size,0);
 assert.equal(check.listeners.get('visibilitychange').size,0);
});

test('occlusion during a pending frame rejects and cancels only that frame',async()=>{
 const check=observation();await new Promise(setImmediate);
 assert.equal(check.frames.size,2);check.hide();const result=await check.result;
 assert.match(result.errors.join('\n'),/became hidden or occluded/);
 assert.equal(check.frames.size,1);assert.equal(result.probe.frames,0);
 assert.equal(check.intervals.size,0);assert.equal(check.listeners.get('visibilitychange').size,0);
});
