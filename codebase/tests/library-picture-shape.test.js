const test=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
function gate(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};}
for(const route of ['camera-raw-gpu','cached-picture']) test(`Library ${route} keeps old shape during loading`,async()=>{
 const raw=gate(),rawStarted=gate(),pixels=gate(),renderStarted=gate(),pipeline=gate(),pipelineStarted=gate();
 const canvas={width:600,height:400,dataset:{}},controller=new AbortController();
 class Base {
  constructor(){this.surfaceKeys=new Map();this.pipelines=new Map();this.device={createRenderPipelineAsync:async descriptor=>{pipelineStarted.resolve();await pipeline.promise;return {descriptor};}};}
  pipelineFor(format,factory){return {base:factory({format})};}
  setDetectedVideoMemory(){}
  async initialize(){this.deliveryActivityTimer=1;return true;}
  async renderTo(target,key,lane){assert.equal(lane,'sdr');renderStarted.resolve();await pixels.promise;target.width=400;target.height=600;return {rendered:true};}
  async waitForSubmittedWork(){}
 }
 const context=vm.createContext({window:{},navigator:{gpu:{getPreferredCanvasFormat:()=> 'bgra8unorm'}},document:{createElement:()=>({})},HDRWebGPUPreview:Base,
  performance,structuredClone,clearInterval:()=>{},sampleCurvePoints:()=>{},HDRLibraryStopwatch:()=>{},HDRLibrarySceneScheduler:require('../frontend/library-scene-scheduler'),
  HDRLibraryRawGPU:{create:()=>({get:()=>false,configure(){},convert:()=>{rawStarted.resolve();return raw.promise;}})}});
 vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'../frontend/library-gpu.js'),'utf8'),context);
 const pictures=context.window.HDRLibraryPictures;
 const pending=pictures.show({key:'portrait',width:400,height:600,route,unedited_raw:true,adjustments:{hdr:{}}},canvas,controller.signal,()=>true,true);
 if(route==='camera-raw-gpu'){
  await rawStarted.promise;assert.deepEqual([canvas.width,canvas.height],[600,400],'RAW conversion retains accepted shape');raw.resolve();
 }
 await pipelineStarted.promise;assert.deepEqual([canvas.width,canvas.height],[600,400],'Pending compilation retains accepted shape');pipeline.resolve();
 await renderStarted.promise;assert.deepEqual([canvas.width,canvas.height],[600,400],'Pixel fetch retains accepted shape');
 pixels.resolve();await pending;assert.deepEqual([canvas.width,canvas.height],[400,600],'Presentation changes shape');
 await pictures.show({key:'stale',width:900,height:300},canvas,controller.signal,()=>false);
 assert.deepEqual([canvas.width,canvas.height],[400,600],'Stale picture does not resize');
});

test('Library sends the saved HDR target through its GPU graph', async()=>{
 let presentedTarget;
 class Base {
  constructor(){this.surfaceKeys=new Map();this.prepareLibraryDraw=async()=>{};}
  setDetectedVideoMemory(){}
  async initialize(){this.deliveryActivityTimer=1;return true;}
  async renderTo(canvas,key,lane,adjustments){assert.equal(lane,'hdr');presentedTarget=adjustments.hdr.highlight_compression_target_nits;return {rendered:true};}
  async waitForSubmittedWork(){}
 }
 const context=vm.createContext({window:{}, document:{createElement:()=>({})}, navigator:{gpu:{}}, HDRWebGPUPreview:Base,
  performance,structuredClone,clearInterval:()=>{},sampleCurvePoints:()=>{},HDRLibraryStopwatch:()=>{},
  HDRLibrarySceneScheduler:require('../frontend/library-scene-scheduler')});
 vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'../frontend/library-gpu.js'),'utf8'),context);
 const canvas={dataset:{}};
 await context.window.HDRLibraryPictures.show({key:'cap',width:640,height:320,edge:640,route:'cached-picture',
  adjustments:{hdr:{highlight_section_enabled:true,highlight_compression_target_nits:400}}},
  canvas,new AbortController().signal,()=>true,true);
 assert.equal(presentedTarget,400);
 assert.equal(canvas.dataset.peakNits,'400');
});

test('a Clean Grain pair releases each texture and both draw handles, including interruption',async()=>{
 const events=[];
 const controller=new AbortController();
 let stop=false;
 class Base {
  constructor(){
   this.surfaceKeys=new Map();this.denoiseTiles=new Map();
   this.prepareLibraryDraw=async()=>{};this.prepareLibraryPipelines=async()=>{};
  }
  setDetectedVideoMemory(){}
  async initialize(){return true;}
  async analyzeDenoiseProxy(key,lane,...args){
   const {onGrain,screenGrainToken}=args.at(-1);
   events.push([lane,screenGrainToken]);
   const token=screenGrainToken || lane;
   this.denoiseTiles.set(lane,{grainToken:token});
   onGrain({url:'/grain/'+lane,token});
   return true;
  }
  async renderTo(){return {rendered:true};}
  async waitForSubmittedWork(){}
  dropDenoiseTiles(keys){
   for(const key of keys){events.push('free '+key);this.denoiseTiles.delete(key);}
   if(stop)controller.abort();
  }
 }
 const context=vm.createContext({window:{},document:{createElement:()=>({dataset:{},getContext:()=>({unconfigure(){}})})},
  navigator:{gpu:{getPreferredCanvasFormat:()=>'bgra8unorm'}},HDRWebGPUPreview:Base,
  fetch:async(url,options)=>events.push(options.method+' '+url),
  performance,structuredClone,clearInterval(){},sampleCurvePoints(){},HDRLibraryStopwatch(){},
  HDRLibrarySceneScheduler:require('../frontend/library-scene-scheduler')});
 vm.runInContext(fs.readFileSync(require.resolve('../frontend/library-gpu.js'),'utf8'),context);
 const meta={key:'pair',edge:2560,adjustments:{hdr:{}},denoise:{enabled:true,controls:{method:'clean_grain'}}};
 const run=()=>context.window.HDRLibraryPictures.showScreens(meta,controller.signal,()=>true,['sdr','hdr']);
 await run();
 assert.deepEqual(events,[['sdr',undefined],'free sdr',['hdr','sdr'],'free hdr','DELETE /grain/hdr/sdr','DELETE /grain/sdr/sdr']);
 events.length=0;meta.has_reference=true;
 await run();
 assert.deepEqual(events,[['sdr',undefined],'free sdr','DELETE /grain/sdr/sdr',['hdr',undefined],'free hdr','DELETE /grain/hdr/hdr']);
 events.length=0;meta.has_reference=false;stop=true;
 await run();
 assert.deepEqual(events,[['sdr',undefined],'free sdr','DELETE /grain/sdr/sdr']);
});

test('a saved Fit cannot reset the renderer during native Compare detail',async()=>{
 const started=gate(),release=gate(),events=[];
 class Base {
  constructor(){this.surfaceKeys=new Map();this.proxies=new Map();this.prepareLibraryDraw=async()=>{};}
  setDetectedVideoMemory(){}
  async initialize(){return true;}
  async renderTo(canvas,key){
   events.push('start '+key);
   if(key==='crop'){started.resolve();await release.promise;}
   events.push('finish '+key);
   return {rendered:true};
  }
  async waitForSubmittedWork(){}
 }
 const scheduler=require('../frontend/library-scene-scheduler'),draws=scheduler.create(1);
 const scenes={draw:(render,signal,priority,path)=>draws.submit(path,render,signal,priority),
  lease:async()=>({check(){},release(){}}),save(){}};
 const context=vm.createContext({window:{},document:{createElement:()=>({})},navigator:{gpu:{}},HDRWebGPUPreview:Base,
  AbortSignal,performance,structuredClone,clearInterval(){},sampleCurvePoints(){},HDRLibraryStopwatch(){},
  HDRLibraryScenes:scenes,HDRLibrarySceneScheduler:scheduler});
 vm.runInContext(fs.readFileSync(require.resolve('../frontend/library-gpu.js'),'utf8'),context);
 const pictures=context.window.HDRLibraryPictures,gpu=await pictures.initialize();
 gpu.resetSession=key=>{gpu.sessionId=key;};
 const show=(key,route)=>pictures.show({key,path:key,width:640,height:320,edge:640,route,adjustments:{hdr:{},sdr:{}}},
  {dataset:{}},new AbortController().signal,()=>true);
 const crop=show('crop','native-png');
 await started.promise;
 const fit=show('edit','library-live');
 await new Promise(setImmediate);
 release.resolve();
 await Promise.all([crop,fit]);
 assert.deepEqual(events,['start crop','finish crop','start edit','finish edit']);
});

test('direct preview rows preserve crop, orientation, channel clamps and opaque alpha', () => {
  const context = vm.createContext({window:{}, document:{createElement:()=>({})}, HDRWebGPUPreview:class {}, HDRLibrarySceneScheduler:require('../frontend/library-scene-scheduler'),
    Float16Array:globalThis.Float16Array || Float32Array});
  vm.runInContext(fs.readFileSync(require.resolve('../frontend/library-gpu.js'), 'utf8'), context);
  const planes = [[0,1,2,3,4,5], [-1,2,3,4,5,6], [66000,7,8,9,10,11]].map(p => Float32Array.from(p));
  for (const [flip, order] of [[0,[0,1,2,3,4,5]], [3,[5,4,3,2,1,0]], [5,[2,5,1,4,0,3]], [6,[3,0,4,1,5,2]]]) {
    const width = flip >= 5 ? 2 : 3, height = 6 / width;
    const direct = {rawWidth:3, rawHeight:2, flip};
    const expected = order.map(i => [i, i === 0 ? 0 : i+1, i === 0 ? 65504 : i+6, 1]);
    assert.deepEqual([...context.libraryDirectPixels(planes,direct,{left:0,top:0,width,height})],expected.flat());
    assert.deepEqual([...context.libraryDirectPixels(planes,direct,{left:1,top:1,width:1,height:1})],expected[width+1]);
  }
});
