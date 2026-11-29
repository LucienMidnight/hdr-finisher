const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs'), path = require('node:path');
test('Library session change keeps owned scenes while releasing ordinary proxies', () => {
  let released=0, ordinary=0;
  class Base {
    constructor(){this.proxies=new Map();}
    resetSession(id){for(const entry of this.proxies.values())entry.texture.destroy();this.proxies.clear();this.sessionId=id;}
    evictGpuCacheEntry(_kind,key){this.proxies.get(key).texture.destroy();this.proxies.delete(key);}
  }
  const context=vm.createContext({window:{},document:{createElement:()=>({})},HDRWebGPUPreview:Base,HDRLibrarySceneScheduler:require('../frontend/library-scene-scheduler')});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../frontend/library-gpu.js'),'utf8')+'\nwindow.TestGPU=HDRLibraryGPU;',context);
  const gpu=new context.window.TestGPU(), held={destroy:()=>{released++;}}, other={destroy:()=>{ordinary++;}};
  gpu.rawPictures={owns:texture=>texture===held,release:texture=>{texture.destroy();gpu.proxies.delete('held');}};
  gpu.proxies.set('held',{texture:held});gpu.proxies.set('other',{texture:other});
  gpu.resetSession('next');assert.equal(released,0);assert.equal(ordinary,1);
  gpu.proxies.set('held',{texture:held});gpu.evictGpuCacheEntry('source-proxy','held');assert.equal(released,1);
});
test('Shared accounting includes retained Library scenes outside the current proxy', () => {
  class Base {
    constructor(){this.proxies=new Map();}
    resourceMemorySnapshot(){return {resident:{totalBytes:40,categories:{}},cached:{totalBytes:40,categories:{}},
      peakLogicalBytes:40,totals:{residentBytes:40,cachedBytes:40,peakLogicalBytes:40}};}
  }
  const context=vm.createContext({window:{},document:{createElement:()=>({})},HDRWebGPUPreview:Base,HDRLibrarySceneScheduler:require('../frontend/library-scene-scheduler')});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../frontend/library-gpu.js'),'utf8')+'\nwindow.TestGPU=HDRLibraryGPU;',context);
  const gpu=new context.window.TestGPU(), texture={};
  gpu.rawPictures={owns:t=>t===texture,snapshot:()=>({bytes:100})};
  gpu.proxies.set('current',{texture,byteSize:40});
  const result=gpu.resourceMemorySnapshot();
  assert.equal(result.resident.totalBytes,100);
  assert.equal(result.cached.totalBytes,100);
  assert.equal(result.resident.categories.libraryRetainedBytes,60);
  assert.equal(result.peakLogicalBytes,100);
});

test('ready surfaces report the configured budget without feeding back shared deductions',async()=>{
 const reports=[];let retained=16;
class Base {
  constructor(){this.deliveryBudgetBytes=32;}
  async initialize(){return true;}
  setDetectedVideoMemory(){}
  memoryBudgetBytes(){return this.deliveryBudgetBytes ?? 1024;}
}
  const context=vm.createContext({window:{},document:{createElement:()=>({})},performance,clearInterval,HDRLibrarySceneScheduler:require('../frontend/library-scene-scheduler'),
  HDRLibraryGpuRaw:{directBytes:()=>retained},HDRWebGPUPreview:Base,HDRLibraryStopwatch:()=>{},crypto:{randomUUID:()=> 'test'},
  fetch:async(url,options)=>{const value=JSON.parse(options.body);reports.push(value);return {ok:true,json:async()=>({budget:value.budget-value.bytes})};}});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../frontend/library-gpu.js'),'utf8'),context);
 const pictures=context.window.HDRLibraryPictures;
 assert.equal(await pictures.readyMemory(100),908);retained=0;assert.equal(await pictures.readyMemory(0),1024);
 assert.deepEqual(reports.map(r=>r.budget),[1024,1024]);assert.ok(reports.every(r=>r.active===false));
 assert.equal((await pictures.initialize()).deliveryBudgetBytes,32);
});

test('the Library renderer receives the detected card before its first setup',async()=>{
 const seen=[];
 class Base {
  constructor(){this.deliveryBudgetBytes=32;}
  async initialize(){return true;}
  setDetectedVideoMemory(info){seen.push(info);}
  memoryBudgetBytes(){return 1024;}
 }
 const info={detected:true,bytes:12884901888,device:'NVIDIA GeForce RTX 4070 Ti',source:'windows'};
 const context=vm.createContext({window:{hdrFinisherDesktop:{videoMemory:async()=>info}},document:{createElement:()=>({})},performance,clearInterval,
  HDRLibrarySceneScheduler:require('../frontend/library-scene-scheduler'),HDRLibraryGpuRaw:{directBytes:()=>0},HDRWebGPUPreview:Base,
  HDRLibraryStopwatch:()=>{},crypto:{randomUUID:()=>'test'},
  fetch:async()=>({ok:true,json:async()=>({budget:1024})})});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../frontend/library-gpu.js'),'utf8'),context);
 await context.window.HDRLibraryPictures.initialize();
 assert.deepEqual(seen,[info]);
});

test('ordinary Library draws do not leave a Grade activity timer running',async()=>{
 const timers=new Set(),drawn=[];
 const setInterval=callback=>{timers.add(callback);return callback;};
 const clearInterval=callback=>timers.delete(callback);
 class Base {
  constructor(){this.surfaceKeys=new Map();this.pipelines=new Map([['rgba16float',{}]]);}
  setDetectedVideoMemory(){}
  async initialize(){this.available=true;this.deliveryActivityTimer=setInterval(()=>this.reportDeliveryActivity());return true;}
  pipelineFor(format){return this.pipelines.get(format);}
  async renderTo(canvas,key){drawn.push(key);this.surfaceKeys.set(canvas,key);return {rendered:true};}
  async waitForSubmittedWork(){}
 }
 const context=vm.createContext({window:{},document:{createElement:()=>({})},performance,structuredClone,setInterval,clearInterval,
  navigator:{gpu:{getPreferredCanvasFormat:()=> 'rgba16float'}},
  HDRLibrarySceneScheduler:require('../frontend/library-scene-scheduler'),HDRWebGPUPreview:Base,
  HDRLibraryStopwatch:()=>{},sampleCurvePoints:()=>{}});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../frontend/library-gpu.js'),'utf8'),context);
 const pictures=context.window.HDRLibraryPictures;
 await pictures.show({path:'photo',key:'one',edge:640,adjustments:{}},{dataset:{}},new AbortController().signal,()=>true);
 assert.deepEqual(drawn,['one']);
 assert.equal(timers.size,0);
});

for (const where of ['a pipeline', 'the Denoise model']) test(`a photo opening in Grade gets the reservation back from a draw waiting on ${where}`,async()=>{
 let opening=false,held=0,leases=0,waitedHolding=false;
 const drawn=[];
 class Base {
  constructor(){this.surfaceKeys=new Map();this.pipelines=new Map();this.proxies=new Map();}
  setDetectedVideoMemory(){}
  memoryBudgetBytes(){return 1024;}
  async initialize(){this.available=true;this.device={createRenderPipelineAsync:async()=>({})};return true;}
  pipelineFor(format,factory){return factory?{base:factory({})}:this.pipelines.get(format);}
  resetSession(id){this.sessionId=id;}
  async fetchDenoiseModel(){return {};}
  async renderTo(canvas,key){
   // The real renderer prepares pipelines again and reads the Denoise model here.
   if(where==='a pipeline'&&leases===1)Object.assign(this.libraryPipelineTokens.get('rgba16float').base,{pipeline:null,pending:null});
   if(where==='a pipeline')await this.prepareLibraryPipelines('rgba16float');
   else await this.fetchDenoiseModel('model');
   drawn.push(key);this.surfaceKeys.set(canvas,key);return {rendered:true};
  }
  async waitForSubmittedWork(){}
 }
 const context=vm.createContext({document:{createElement:()=>({})},performance,structuredClone,setTimeout,AbortSignal,
  navigator:{gpu:{getPreferredCanvasFormat:()=>'rgba16float'}},HDRWebGPUPreview:Base,HDRLibraryStopwatch:()=>{},sampleCurvePoints:()=>{},
  HDRLibraryScreenPreviews:{capture:async()=>{}},
  HDRLibrarySceneScheduler:require('../frontend/library-scene-scheduler'),
  HDRLibraryGrants:{gradeOpening:()=>opening,waitForGrade:async()=>{
   if(opening&&held)waitedHolding=true;
   // Grade presents, ending its opening, only once no reservation is held.
   for(let i=0;opening&&i<40;i++)await new Promise(r=>setTimeout(r,5));
   if(opening)throw Error('deadlock');
  }},
  HDRLibraryScenes:{draw:(task,signal)=>task(signal),quickDraw:(task,signal)=>task(signal),save(){},
   lease:async()=>{held++;if(++leases===1)opening=true;
    return {bytes:1,check:async()=>{},release:async()=>{held--;opening=false;}};}}});
 context.window=context;
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../frontend/library-gpu.js'),'utf8'),context);
 await context.HDRLibraryPictures.show({path:'photo',key:'one',edge:640,route:'library-live',handoff:true,adjustments:{}, width:240,height:160},
  {dataset:{}},new AbortController().signal,()=>true);
 assert.equal(waitedHolding,false);
 assert.deepEqual(drawn,['one'],'the Grade hand-off thumbnail is still drawn');
 assert.equal(leases,2);assert.equal(held,0);
});
