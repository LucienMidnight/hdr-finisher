// Run the real polling loop with small inputs and check reachability after each
// completed job, including upload failure and scheduler cancellation.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
async function worker(budgetCheck){
  const refs=[],errors=[],events=[];let pending,active,uploads=0,completion,clock=0,creativeBudget,retired;
  const track=buffer=>{refs.push(new WeakRef(buffer));return buffer;};
  const buffer=size=>track(new ArrayBuffer(size));
  const plane=()=>new Float32Array(buffer(16384));
  const device={limits:{maxTextureDimension2D:16384},
    queue:{writeBuffer(){},submit(){},onSubmittedWorkDone:async()=>{}},
    createBuffer:({size})=>({size,destroy(){},mapAsync:async()=>{},getMappedRange:()=>buffer(size)}),
    createCommandEncoder:()=>({copyBufferToBuffer(){},finish(){}}),
    pushErrorScope(){},popErrorScope:async()=>null};
  class GPU{
    constructor(){this.device=device;this.proxies=new Map();}
    async initialize(){this.available=true;return true;}
    resetSession(){this.proxies.clear();}
    setMemoryBudget(gib){creativeBudget=gib*1024**3;}
    async loadProxy(){return {width:64,height:64,identity:'source'};}
    async renderTo(...args){
      const {beforeDeliverySubmit,delivery}=args.at(-1);
      await beforeDeliverySubmit();
      if(active.forcePermit){
        assert.equal(active.permitCalls,1,'ordinary pacing reuses the recent grant');
        await beforeDeliverySubmit(true);
        assert.fail('prepare-time grant must not carry over to the first creative submission');
      }
      delivery.params=[];return {execution:'direct'};
    }
  }
  const admission={window:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../frontend/gpu-delivery-finishing.js"),"utf8"),admission);
  class Finishing{
    static reservation(job){return admission.window.HDRGpuDeliveryFinishing.reservation(job);}
    async initialize(){}
    texture(){return {};}
    async finish(){return {};}
    async read(){return plane();}
    destroy(){}
  }
  const fetch=async(url,options)=>{
    if(url.endsWith('/next'))return new Promise(resolve=>{pending=job=>resolve({ok:true,json:async()=>job});});
    if(url.endsWith('/complete')){
      if(active.operation==='edge_colour'&&uploads>0)assert.ok(retired,'release Edge Colour scratch before returning the turn');
      completion=JSON.parse(options.body);
    }
    if(url.endsWith('/reserve')){
      if(active.refuseReservation)return {ok:false};
      const request=JSON.parse(options.body),bytes=Math.min(request.bytes,1_200_000_000);
      if(request.minimum_bytes!==undefined)assert.ok(request.minimum_bytes<=bytes);
      return {ok:true,json:async()=>({bytes})};
    }
    if(url.includes('/permit')){const reason=active.forcePermit
      ? (++active.permitCalls>1 ? 'Grade took priority during preparation.' : null) : active.yieldReason;
      return {ok:true,json:async()=>({ready:!reason,
      preempt:!!reason,reason,cancelled:active.cancel})};}
    if(url.includes('/pixels/')||url.endsWith('/raw-developed')){
      uploads++;if(active.fail)throw Error('upload failed');
    }
    return {ok:true,arrayBuffer:async()=>{
      if(url.endsWith('/raw-sensor')){
        const text=new TextEncoder().encode(JSON.stringify({mosaic_bytes:16384}));
        const out=buffer(4+text.length+16384);new DataView(out).setUint32(0,text.length,true);
        new Uint8Array(out,4,text.length).set(text);return out;
      }
      return buffer(url.includes('/edge-source/') ? 64*64*4 : 64*64*16);
    }};
  };
  let resolveIdle;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../frontend/delivery-activity.js'),'utf8')+'\n'+fs.readFileSync(path.join(__dirname,'../frontend/gpu-delivery.js'),'utf8'),{
    document:{createElement:()=>({})},window:{hdrDeliveryMemory:{idle:value=>{if(value)resolveIdle();}}},
    performance:{now:()=>clock+=active?.forcePermit?1:101},navigator:{userAgentData:{platform:'Windows'}},fetch,setTimeout,setInterval:()=>{},clearInterval(){},
    HDRDeliveryActivity:class {progress(){} stop(){}},console:{error:(...args)=>errors.push(args),info:(...args)=>events.push(args)},
    HDRIdleWarmup:{run(){}},HDRWebGPUPreview:GPU,HDRGpuDeliveryFinishing:Finishing,
    HDRRetouchGPU:{run:async()=>({pixels:plane(),reservedBytes:65536})},
    HDRLibraryRGB:{develop:async()=>({reduced:{100000:{planes:[plane(),plane(),plane()]}},timings:{}})},
    HDRLibraryGpuRaw:{rawBudget:()=>65536,shared:{gpu:async()=>({device}),retireIdleDevice:async value=>{
      assert.equal(value,device);retired=true;
    }},quantile:()=>0,
      developRaw:async()=>({reduced:{640:{planes:[plane(),plane(),plane()]}},samples:[],timings:{}})},
    HDREdgeColour:{reconstruct:async({make,beforeSubmit})=>{await beforeSubmit();return {planes:[make(16384),make(16384),make(16384)]};}},
    GPUBufferUsage:{STORAGE:1,COPY_SRC:2,COPY_DST:4,MAP_READ:8},GPUMapMode:{READ:1},
    sampleCurvePoints(){},TextEncoder,TextDecoder,
    Blob:class{constructor(parts){for(const part of parts){const data=part.buffer||part;if(data instanceof ArrayBuffer)track(data);}}},
  });
  if(process.argv.includes('--fresh-permit')){
    active={id:'prepare-then-yield',forcePermit:true,permitCalls:0,width:64,height:64,output:[64,64],budget:4e9,
      adjustments:{shared:{geometry:{}},sdr:{}},denoise:{},finishing:{sharpening:'off'}};
    const idle=new Promise(resolve=>{resolveIdle=resolve;});
    while(!pending)await new Promise(setImmediate);
    const deliver=pending;pending=null;deliver(active);await idle;
    assert.equal(active.permitCalls,2);
    assert.equal(completion.error,'Grade took priority during preparation.');
    assert.equal(uploads,0);
    return;
  }
  if(budgetCheck){
    for(const streamed of [false,true]) for(const cap of [256*1024**2,2*1024**3,null]){
      const budget=256*1024*1024;
      active={id:`budget-${streamed}-${cap}`,width:64,height:64,output:[64,64],streamed,budget,
        gpu_budget_cap:cap,finishing:{sharpening:'off'}};
      completion=null;
      const idle=new Promise(resolve=>{resolveIdle=resolve;});
      while(!pending)await new Promise(setImmediate);
      const deliver=pending;pending=null;deliver(active);await idle;
      assert.match(completion.error,/Insufficient memory for the delivery graph/);
      assert.equal(Boolean(completion.memory_refused),cap!==budget);
      assert.equal(uploads,0,'preflight must refuse before uploading');
    }
    return;
  }
  for(const operation of ['retouch','dng_correction','edge_colour','finishing','raw']){
    for(const outcome of ['success','failure','cancelled','grade-preempted','priority-preempted','reservation-preempted']){
      // Invalidation must be tested after allocation, so cancellation happens at
      // the second permit (after a retouch computation or DNG development).
      refs.length=0;errors.length=0;events.length=0;uploads=0;completion=null;creativeBudget=undefined;retired=false;
      const job={id:operation+outcome,operation,width:64,height:64,output:[64,64],budget:4e9,
        adjustments:{shared:{geometry:{}},sdr:{}},denoise:{},finishing:{sharpening:'off'},
        retouch:{input_count:4096,scratch_count:4096,output_count:4096},dng:{mosaic_bytes:65536},
        fail:outcome==='failure',refuseReservation:outcome==='reservation-preempted',cancel:false};
      if(operation==='raw')job.raw={edge:640};
      active=job;
      // Cancel at the upload boundary: the following permit detects it. For
      // finishing this is the SDR permit, after HDR has completed its readback.
      let permitCalls=0;
      Object.defineProperty(job,'cancel',{get(){return outcome==='cancelled'&&++permitCalls>(operation==='finishing'?2:1);}});
      let yieldCalls=0;
      const reason=outcome==='reservation-preempted'?'Grade needs the shared GPU memory budget.':outcome==='grade-preempted'?'GPU delivery released the shared memory budget for Grade.':
        outcome==='priority-preempted'?'A higher-priority delivery needs the GPU.':null;
      Object.defineProperty(job,'yieldReason',{get(){return !job.refuseReservation&&reason&&++yieldCalls>(operation==='finishing'?2:1)?reason:null;}});
      const idle=new Promise(resolve=>{resolveIdle=resolve;});
      while(!pending)await new Promise(setImmediate);
      const deliver=pending;pending=null;deliver(job);await idle;
      for(let n=0;n<3;n++){await new Promise(setImmediate);global.gc();}
      if(!job.refuseReservation)assert.ok(refs.length>0,`${operation} ${outcome}: no photo buffers exercised`);
      assert.equal(refs.filter(ref=>ref.deref()).length,0,`${operation} ${outcome}: completed buffers retained`);
      if(outcome==='success'){
        assert.ok(uploads>0,`${operation}: no output delivered`);assert.equal(completion.error,undefined);
        if(operation==='edge_colour')assert.equal(uploads,3,'Each Edge Colour result plane is handed off');
        if(operation==='finishing'||operation==='raw')
          assert.equal(creativeBudget,1_200_000_000-Finishing.reservation(job),'use the actual grant, not the original quote');
      }
      else if(reason){
        assert.equal(completion.error,reason,'broker must receive the existing requeue reason');
        assert.equal(errors.length,0,'expected hand-over must not be a renderer error');
        assert.ok(events.some(args=>args.includes(reason)),'hand-over must remain diagnosable');
      }else {
        assert.match(completion.error,outcome==='cancelled'?/cancelled/:/upload failed/);
        assert.equal(errors.length,1,'real delivery failures must still be logged');
      }
    }
  }
}
if(process.argv.includes('--lifetime-worker')){
  worker(process.argv.includes('--budget')).then(()=>process.exit(0),error=>{console.error(error);process.exit(1);});
}else{
  const {test}=require('node:test'),{spawnSync}=require('node:child_process');
  test('completed delivery buffers are unreachable before the next job, on success, failure, cancellation and hand-over',()=>{
    const child=spawnSync(process.execPath,['--expose-gc',__filename,'--lifetime-worker'],{encoding:'utf8',timeout:20000});
    assert.equal(child.status,0,child.stderr||child.error?.message);
  });
  test('delivery distinguishes temporary GPU occupancy from the fixed graph limit',()=>{
    const child=spawnSync(process.execPath,['--expose-gc',__filename,'--lifetime-worker','--budget'],{encoding:'utf8',timeout:20000});
    assert.equal(child.status,0,child.stderr||child.error?.message);
  });
  test('first creative submission renews a still-cached grant after source preparation',()=>{
    const child=spawnSync(process.execPath,['--expose-gc',__filename,'--lifetime-worker','--fresh-permit'],{encoding:'utf8',timeout:20000});
    assert.equal(child.status,0,child.stderr||child.error?.message);
  });
}
