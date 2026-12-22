/* One serial hidden renderer, reusing Grade's class, masks, stocks and Denoise. */
(async () => {
  let activity=null,stalled=false;
  const nativeFetch=globalThis.fetch.bind(globalThis);
  // Track returned bytes as well as completed stages. Never count the periodic
  // renderer-liveness poll: it continues even when a GPU fence is stuck.
  globalThis.fetch=async(url,options)=>{
    const watched=activity&&!String(url).includes("/permit")&&!String(url).endsWith("/complete");
    const current=watched?activity:null;
    const response=await nativeFetch(url,options);
    if(stalled)throw Error("GPU delivery stalled.");
    current?.progress();
    if(!current||[204,205,304].includes(response.status)||!response.body?.getReader)return response;
    const reader=response.body.getReader();
    return new Response(new ReadableStream({
      async pull(controller){try{const {done,value}=await reader.read();
        if(done)controller.close();else{current.progress();controller.enqueue(value);}
      }catch(error){controller.error(error);}},
      cancel(reason){return reader.cancel(reason);}
    }),{status:response.status,statusText:response.statusText,headers:response.headers});
  };
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const canvas=document.createElement("canvas");let gpu,identity=null,initializing;
  async function initialize(beforeNext = async () => {}) {
    if(gpu?.available)return gpu;
    if(!initializing) initializing=(async()=>{
      gpu=new HDRWebGPUPreview(canvas);
      if(!await gpu.initialize(()=>beforeNext(()=>identity!==null)))throw Error("WebGPU is unavailable.");
      return gpu;
    })().finally(()=>{initializing=null;});
    return initializing;
  }
  HDRIdleWarmup.run("delivery", async beforeNext => {
    await initialize(beforeNext);
    await gpu.warmPipelines("rgba16float",beforeNext);
  },()=>identity!==null);
  setInterval(()=>fetch("/api/delivery/gpu/permit").catch(()=>{}),1000);
  // A job asks before each small batch of GPU work (about 700 times per photo).
  // Each ask is a ~3 ms request with the GPU idle, so a "ready" answer is
  // reused for PERMIT_REUSE_MS: Grade or a more urgent job still takes the GPU
  // back within about a tenth of a second plus the batch already running.
  const PERMIT_REUSE_MS=100;let permitted=-Infinity;
  // Hand-over is normal scheduling; preserve the broker requeue reason.
  const yielded=reason=>Object.assign(Error(reason),{deliveryPreempted:true});
  const deliveryBudgetError=(job,reason,required)=>Object.assign(Error(reason),{
    memoryRefused:job.gpu_budget_cap===null||required<=job.gpu_budget_cap,
  });
  async function reserveDeliveryBudget(job, minimumBytes){
    const lease=await fetch(`/api/delivery/gpu/${job.id}/reserve`,{method:"POST",
      headers:{"Content-Type":"application/json"},body:JSON.stringify({bytes:job.budget,minimum_bytes:minimumBytes})});
    if(lease.status===507)throw Error("GPU delivery working set does not fit the app memory ceiling.");
    if(!lease.ok)throw yielded("Grade needs the shared GPU memory budget.");
    job.budget=(await lease.json()).bytes;
  }
  async function permit(forceFresh=false){
    if(forceFresh!==true && performance.now()-permitted<PERMIT_REUSE_MS)return;
    permitted=-Infinity;
    for(;;){const response=await fetch(`/api/delivery/gpu/permit${identity?"?identity="+identity:""}`);if(!response.ok)throw Error("Delivery scheduler unavailable.");
      const value=await response.json();
      if(value.cancelled)throw Error("GPU delivery job cancelled.");
      if(value.preempt)throw yielded(value.reason);
      activity?.progress();
      if(value.ready){permitted=performance.now();return;}await pause(30);}
  }
  async function finishStreamedLane(job,lane,capture,finishing,timing){
    if(job.row_file_upload){
      const endpoint=`/api/delivery/gpu/${job.id}/pixels/${lane}`;
      return await finishing.finishRows(capture,job,lane,async(row,rows,pixels)=>{
        const response=await fetch(`${endpoint}?row=${row}&rows=${rows}`,{
          method:"POST",body:new Blob([pixels]),
        });
        if(!response.ok)throw Error("GPU encoder strip handoff failed.");
      },timing);
    }
    return sendSocketRows(job,lane,send=>finishing.finishRows(capture,job,lane,send,timing));
  }
  async function sendSocketRows(job,lane,read){
    let socket,packet,reply;
    try{
      await read(async(row,rows,pixels)=>{
        if(!socket){
          const url=new URL(`/api/delivery/gpu/${job.id}/rows/${lane}`,location.href);
          url.protocol=url.protocol==="https:"?"wss:":"ws:";
          socket=new WebSocket(url);
          await new Promise((resolve,reject)=>{
            socket.onopen=resolve;
            socket.onclose=()=>reject(Error("GPU encoder strip connection failed."));
          });
          socket.onmessage=()=>reply?.resolve();
          socket.onclose=()=>reply?.reject(Error("GPU encoder strip handoff failed."));
          if(!job.deep_clean)packet=new Uint8Array(pixels.byteLength+4);
        }
        if(socket.readyState!==WebSocket.OPEN)throw Error("GPU encoder strip connection closed.");
        if(!job.deep_clean){
          new DataView(packet.buffer).setUint32(0,row,true);
          packet.set(new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.byteLength),4);
        }
        await new Promise((resolve,reject)=>{
          reply={resolve,reject};
          socket.send(job.deep_clean?pixels:packet.subarray(0,pixels.byteLength+4));
        });
        reply=null;
      });
    }finally{socket?.close();}
  }
  // Reconstruct only the native source. The worker grades and encodes
  // it in CPU strips after every section has been accepted by the broker.
  async function deliverGrain(job) {
    const {columns, rows, model} = job.grain_tiles;
    const {width, height, id, adjustments} = job;
    const edge = Math.max(width, height), device = gpu.device;
    const minimum = 256 * 1024 ** 2;
    if (job.budget < minimum) throw deliveryBudgetError(job, "Insufficient memory for GPU Clean Grain.", minimum);
    await reserveDeliveryBudget(job, minimum);
    if (gpu.setMemoryBudget(job.budget / 1024 ** 3) > job.budget)
      throw Error("GPU Clean Grain cannot fit the granted budget.");
    await permit(true);
    const signature = JSON.stringify(adjustments.shared.geometry);
    const current = () => identity === id && gpu.sessionId === id && gpu.device === device && !gpu.deviceLost;
    if (!await gpu.analyzeDenoiseProxy(id, "hdr", adjustments, edge, 0, id, job.denoise.controls, 0, edge,
        {deliveryGrainModel:model, beforeDeliverySubmit:permit, isCurrent:current}))
      throw Error("GPU Clean Grain preparation refused.");
    const selector = gpu.denoiseSourceSelector, controls = selector.controls;
    const {grain, adaptiveScratch} = selector.cache;
    if (!grain?.gpu || !grain.split || grain.token || grain.width !== width || grain.height !== height ||
        grain.nativeEdge !== edge || !current()) throw Error("Unexpected GPU Clean Grain source.");
    const weights = [controls.amount, controls.luminance, controls.colorNoise, controls.detailRecovery];
    const sizes = adaptiveResolveOptions(controls);
    const border = Math.ceil(adaptiveScratch.margin / 16) * 16;
    const stripUpload = {device, maxWidth:columns + 2 * border, maxRows:rows + 2 * border,
      slots:2, chunkBytes:Math.min(8 * 1024 ** 2, device.limits.maxBufferSize), ring:[], retired:[]};
    const bytes = columns * rows * 8;
    const lease = await gpu.reserveDenoiseGpu("native-grain-delivery", {
      source:stripUpload.maxWidth * stripUpload.maxRows * 8, staging:4 * stripUpload.chunkBytes,
      output:bytes, readback:bytes, write:bytes,
    });
    let target, buffer;
    try {
      target = gpu.createDenoiseTexture(columns, rows, "native-grain-output");
      buffer = device.createBuffer({size:bytes, usage:GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ});
      for (let y = 0; y < height; y += rows) {
        for (let x = 0; x < width; x += columns) {
          await permit(true);
          const tile = {x, y, width:Math.min(columns, width-x), height:Math.min(rows, height-y)};
          const left = Math.max(0, x-border), top = Math.max(0, y-border);
          const rect = {x:left, y:top, width:Math.min(width,x+columns+border)-left,
            height:Math.min(height,y+rows+border)-top};
          const source = await gpu.loadProxyRegion(id, "hdr", edge, signature, 0, id, null, rect,
            {stripUpload, transient:true, isCurrent:current, signal:AbortSignal.timeout(15000)});
          if (!current() || !source || source.width !== width || source.height !== height ||
              source.sourceEpoch !== grain.sourceEpoch || source.workingSpace !== grain.workingSpace ||
              Object.keys(rect).some(key => source.region[key] !== rect[key]))
            throw Error("Stale or missing native Clean Grain pixels.");
          await permit();
          const stride = Math.ceil(tile.width * 8 / 256) * 256, length = stride * tile.height;
          let params;
          try {
            const encoder = device.createCommandEncoder();
            params = gpu.encodeAdaptiveDenoise(encoder, selector, weights, sizes, tile, target, tile, source);
            encoder.copyTextureToBuffer({texture:target.texture}, {buffer,bytesPerRow:stride}, [tile.width,tile.height]);
            device.queue.submit([encoder.finish()]);
            await buffer.mapAsync(GPUMapMode.READ, 0, length);
            const response = await fetch(`/api/delivery/gpu/${id}/grain?x=${x}&y=${y}`, {
              // Blob storage survived acknowledgement in the main process
              // for almost a whole photo. Keep only this mapped section.
              method:"POST", body:new Uint8Array(buffer.getMappedRange(0, length)),
            });
            if (!response.ok || !current()) throw Error("GPU Clean Grain section was refused.");
          } finally {
            buffer.unmap();
            params?.paramBuffer.destroy();
          }
        }
      }
    } finally {
      buffer?.destroy();
      target?.texture.destroy();
      await gpu.releaseDenoiseGrainStrip(stripUpload);
      gpu.gpuAllocator.releaseReservation(lease);
    }
  }

  // Finish this async frame before polling again: a suspended polling frame
  // otherwise keeps the completed photo in its parameters and registers.
  async function runJob(job){
    let finishing;
    const diagnostics = globalThis.HDRDiagnostics;
    const action = job.action ? { id: job.action } : null;
    const started = performance.now();
    const complete = payload => stalled?Promise.resolve():fetch(`/api/delivery/gpu/${job.id}/complete`, {
      method: "POST", headers: diagnostics?.headers(action, { "Content-Type": "application/json" }) ?? { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    try{
      identity=job.id;permitted=-Infinity;stalled=false;
      activity=new HDRDeliveryActivity(()=>{
        stalled=true;
        // Destroying the device releases outstanding maps, textures and GPU
        // commands. Reload the isolated worker rather than reuse a suspended
        // async frame. The backend result releases its reservation/spool and
        // follows the established one-attempt CPU fallback.
        gpu?.device?.destroy();finishing?.destroy();
        setTimeout(()=>location.reload(),2000);
        nativeFetch(`/api/delivery/gpu/${job.id}/complete`,{method:"POST",
          headers:{"Content-Type":"application/json"},body:JSON.stringify({error:
            "GPU export stopped after 60 seconds without progress. Retrying on the CPU."})})
          .catch(()=>{}).finally(()=>location.reload());
      });
      const localProgress=activity.progress.bind(activity);let reported=0;
      activity.progress=()=>{localProgress();const now=performance.now();
        if(now-reported>=1000){reported=now;
          nativeFetch(`/api/delivery/gpu/${job.id}/progress`,{method:"POST"}).catch(()=>{});}};
      const timings={};let mark=started;
      const stamp=(name,lane)=>{const now=performance.now(),spent=now-mark;timings[name]=(timings[name]||0)+spent;
        if(lane)timings[`${lane}_${name}`]=spent;mark=now;activity?.progress();};
      await initialize();
      if(gpu.adapterInfo?.fallback)throw Error("No hardware GPU is available.");
      gpu.resetSession(job.id);
      if (job.grain_tiles) {
        gpu.device.pushErrorScope("out-of-memory");
        gpu.device.pushErrorScope("validation");
        try {
          await deliverGrain(job);
        } finally {
          const validation = await gpu.device.popErrorScope(), oom = await gpu.device.popErrorScope();
          if (validation || oom) throw Error((validation || oom).message);
        }
        stamp("grain_ms");
        gpu.resetSession(null);
        await complete({timings_ms:timings, total_ms:performance.now()-started});
        return;
      }
      if(job.operation === "retouch") {
        const m=job.retouch;
        const required=(m.input_count+m.scratch_count+2*m.output_count)*4+4*1024*1024;
        if(required>job.budget)throw Error("GPU repair exceeds the existing shared memory budget.");
        const lease=await fetch(`/api/delivery/gpu/${job.id}/reserve`,{method:"POST",
          headers:{"Content-Type":"application/json"},body:JSON.stringify({bytes:required})});
        if(!lease.ok)throw yielded("Grade needs the shared GPU memory budget.");
        await permit();
        const response=await fetch(`/api/delivery/gpu/${job.id}/retouch-source`);
        if(!response.ok)throw Error("GPU repair input handoff failed.");
        const result=await HDRRetouchGPU.run(gpu.device,m,await response.arrayBuffer(),permit,job.budget);
        await permit();
        const stored=await fetch(`/api/delivery/gpu/${job.id}/pixels/retouch`,{method:"POST",body:new Blob([result.pixels])});
        if(!stored.ok)throw Error("GPU repair result handoff failed.");
        await fetch(`/api/delivery/gpu/${job.id}/complete`,{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({reserved_bytes:result.reservedBytes,total_ms:performance.now()-started})});
        return;
      }
      if(job.operation === "dng_correction") {
        const required=HDRLibraryGpuRaw.rawBudget(job.dng,[100000]);
        if(required>job.budget)throw Error("GPU DNG correction exceeds the available shared memory budget.");
        const lease=await fetch(`/api/delivery/gpu/${job.id}/reserve`,{method:"POST",
          headers:{"Content-Type":"application/json"},body:JSON.stringify({bytes:required})});
        if(!lease.ok)throw yielded("Grade needs the shared GPU memory budget.");
        await permit();
        const response=await fetch(`/api/delivery/gpu/${job.id}/dng-source`);
        if(!response.ok)throw Error("GPU DNG input handoff failed.");
        const body=await response.arrayBuffer();
        const inputHandoffMs=performance.now()-started;
        if(body.byteLength!==job.dng.mosaic_bytes)throw Error("Incomplete DNG input.");
        const result=await HDRLibraryRGB.develop({meta:job.dng,mosaic:new Uint8Array(body),
          edges:[100000],beforeSubmit:permit,memoryBudget:required});
        await permit();
        const handingOff=performance.now();
        const stored=await fetch(`/api/delivery/gpu/${job.id}/pixels/dng`,{method:"POST",body:new Blob(result.reduced[100000].planes)});
        if(!stored.ok)throw Error("GPU DNG result handoff failed.");
        const diagnostics={timings_ms:result.timings,memory_peak_bytes:result.memory_peak_bytes,
          reserved_bytes:required,tiles:result.dng_tiles,max_source_bytes:result.dng_max_source_bytes,
          input_handoff_and_initialization_ms:inputHandoffMs,output_handoff_ms:performance.now()-handingOff};
        await fetch(`/api/delivery/gpu/${job.id}/complete`,{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({dng_diagnostics:diagnostics,timings_ms:result.timings,total_ms:performance.now()-started})});
        return;
      }
      if(job.operation === "edge_colour") {
        const required=job.width*job.height*44+64*1024*1024;
        if(required>job.budget)throw Error(`GPU edge colour needs ${required} bytes; shared budget has ${job.budget}.`);
        const lease=await fetch(`/api/delivery/gpu/${job.id}/reserve`,{method:"POST",
          headers:{"Content-Type":"application/json"},body:JSON.stringify({bytes:required})});
        if(!lease.ok)throw yielded("Grade needs the shared GPU memory budget.");
        await permit();
        const {device}=await HDRLibraryGpuRaw.shared.gpu();
        const owned=new Set();let live=0,peak=0;
        const release=b=>{if(owned.delete(b)){live-=b.size;b.destroy();}};
        const make=size=>{if(live+size>required)throw Error("GPU edge colour exceeded its reservation.");
          const b=device.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST});
          owned.add(b);live+=size;peak=Math.max(peak,live);return b;};
        const read=async(buffer,size)=>{
          if(live+size>required)throw Error("GPU edge colour readback exceeded its reservation.");
          const b=device.createBuffer({size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
          owned.add(b);live+=size;peak=Math.max(peak,live);
          const enc=device.createCommandEncoder();enc.copyBufferToBuffer(buffer,0,b,0,size);device.queue.submit([enc.finish()]);
          await b.mapAsync(GPUMapMode.READ);const copy=b.getMappedRange().slice(0);release(b);return copy;
        };
        device.pushErrorScope("out-of-memory");device.pushErrorScope("validation");
        let diagnostics;
        try {
          const bytes=job.width*job.height*4,inputs=[];
          for(let k=0;k<4;k++){
            const response=await fetch(`/api/delivery/gpu/${job.id}/edge-source/${k}`);
            if(!response.ok)throw Error("GPU edge-colour input handoff failed.");
            const body=await response.arrayBuffer();
            if(body.byteLength!==bytes)throw Error("Incomplete edge-colour input.");
            const b=make(bytes);device.queue.writeBuffer(b,0,body);inputs.push(b);
          }
          diagnostics=await HDREdgeColour.reconstruct({device,planes:inputs.slice(0,3),ratio:inputs[3],
            width:job.width,height:job.height,expand:job.expand,toBT:job.toBT,fromBT:job.fromBT,make,release,read,beforeSubmit:permit});
          for(const [plane,b] of diagnostics.planes.entries()){
            const body=await read(b,bytes);
            release(b);
            const stored=await fetch(`/api/delivery/gpu/${job.id}/pixels/edge?plane=${plane}`,{method:"POST",body:new Blob([body])});
            if(!stored.ok)throw Error("GPU edge-colour result handoff failed.");
          }
          delete diagnostics.planes;
        } finally {
          await device.queue.onSubmittedWorkDone().catch(()=>{});for(const b of owned)release(b);
          const validation=await device.popErrorScope(),oom=await device.popErrorScope();
          // The hidden RAW scratch device is separate from the creative
          // device. Windows can leave its now-empty heaps privately committed
          // after the buffers are destroyed. Retire this turn before handing
          // its reservation back to Library or the CPU.
          const platform = globalThis.navigator?.userAgentData?.platform || globalThis.navigator?.platform || "";
          if (/^Win/.test(platform))
            await HDRLibraryGpuRaw.shared.retireIdleDevice(device);
          if(validation||oom)throw Error((validation||oom).message);
        }
        diagnostics={...diagnostics,algorithm_version:"hdr-finisher-edge-colour-v1",
          stage:"acescg_after_camera_conversion_before_lens_correction",expand_percent:job.expand,memory_peak_bytes:peak};
        await fetch(`/api/delivery/gpu/${job.id}/complete`,{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({edge_diagnostics:diagnostics,total_ms:performance.now()-started})});
        return;
      }
      if(job.raw){
        // RAW scratch is released before the creative graph starts.
        const scratch=HDRLibraryGpuRaw.rawBudget(job.raw);
        if(scratch>job.budget)throw deliveryBudgetError(job,"GPU RAW development exceeds the available memory budget.",scratch);
        await reserveDeliveryBudget(job,Math.ceil(scratch));
        await permit();
        const response=await fetch(`/api/delivery/gpu/${job.id}/raw-sensor`);
        if(!response.ok)throw Error("GPU RAW sensor handoff failed.");
        const body=await response.arrayBuffer(),length=new DataView(body).getUint32(0,true);
        const meta=JSON.parse(new TextDecoder().decode(new Uint8Array(body,4,length)));
        const result=await HDRLibraryGpuRaw.developRaw({meta,
          mosaic:new Uint8Array(body,4+length,meta.mosaic_bytes),
          lensData:meta.lens_grid?new Float32Array(body,4+length+meta.lens_offset,meta.lens_grid.floats):null,
          edges:[job.raw.edge],beforeSubmit:permit,memoryBudget:scratch});
        await permit();
        const picture=result.reduced[job.raw.edge];
        const robust={luma:HDRLibraryGpuRaw.quantile(result.samples,0,.9999),
          channel:HDRLibraryGpuRaw.quantile(result.samples,1,.9999),bt2020:HDRLibraryGpuRaw.quantile(result.samples,2,.9999)};
        const text=new TextEncoder().encode(JSON.stringify({peaks:result.peaks,robust,timings:result.timings}));
        const header=new Uint8Array(text.length+((4-(text.length%4))%4)).fill(32);header.set(text);
        const prefix=new Uint32Array([header.length]);
        const stored=await fetch(`/api/delivery/gpu/${job.id}/raw-developed`,{method:"POST",
          body:new Blob([prefix,header,...picture.planes])});
        if(!stored.ok)throw Error("GPU RAW development handoff failed.");
        stamp("raw_development_ms");
      }
      gpu.executionOverride="tiled";
      const [width,height]=job.deep_clean ? job.native : [job.width,job.height];
      // Reserve all full-frame finishing scratch before admitting the creative
      // graph. It can choose its existing tiled route within the remainder.
      if([...job.output,...(job.photo_output||job.output)].some(value=>value>gpu.device.limits.maxTextureDimension2D))
        throw Error("Framed output exceeds the GPU texture limit.");
      // Count the largest live finishing stage, including the two-pass resize
      // and six float scratch images used by sharpening. An unsharpened export
      // must not be refused for sharpening buffers it never allocates.
      const reserve=HDRGpuDeliveryFinishing.reservation(job);
      const deepSourceBytes=job.deep_clean?width*height*8:0;
      const finishingMinimum=Math.ceil(reserve/.8);
      const creativeMinimum=reserve+deepSourceBytes+256*1024*1024;
      if(job.budget<finishingMinimum)throw deliveryBudgetError(job,"GPU delivery finishing exceeds the available memory budget.",finishingMinimum);
      if(job.budget<creativeMinimum)throw deliveryBudgetError(job,"Insufficient memory for the delivery graph.",creativeMinimum);
      await reserveDeliveryBudget(job,Math.max(finishingMinimum,creativeMinimum));
      const creativeBudget=job.budget-reserve;
      gpu.setMemoryBudget(creativeBudget/(1024**3));
      finishing=new HDRGpuDeliveryFinishing(gpu,permit);
      if(!job.streamed||job.full_finish)await finishing.initialize();
      gpu.device.pushErrorScope("out-of-memory");gpu.device.pushErrorScope("validation");
      stamp("setup_ms");
      let deepSource, deepGuide;
      try{
        // Without an authored SDR base both lanes start from the same source
        // pixels (render_cache.geometry_source_proxy), so the SDR lane reuses the
        // HDR upload instead of fetching ~0.9 s of identical pixels again. The
        // alias carries no bytes of its own so memory is not counted twice.
        const sharedSource=!(job.authored_sdr&&job.adjustments.sdr?.use_authored_base&&!job.adjustments.sdr?.linked_to_hdr);let hdrSource=null;
        const edge=Math.max(256,width,height);
        if(job.deep_clean){
          const controller=new AbortController();
          const controls=job.denoise.controls;
          const picture=window.HDRHighIsoGrade.open(gpu,`/api/delivery/gpu/${job.id}/deep-clean-source`,controller.signal,{
            width:job.width,height:job.height,geometry:job.adjustments.shared.geometry,
            cleanFringes:controls.clean_fringes,strongerHaloCleanup:controls.high_iso_stronger_halo_cleanup,
            beforeDeliveryTile:async()=>{await permit();activity?.progress();},
          });
          const lease=await gpu.reserveDenoiseGpu("Deep Clean delivery scene",{highIso:deepSourceBytes},null,{reclaim:false});
          let texture;
          try{
            if (picture.width!==width || picture.height!==height) throw Error("Deep Clean geometry dimensions disagree with delivery.");
            texture=finishing.texture(width,height,"rgba16float");
            deepSource={ texture,width,height,longEdge:edge,workingSpace:"acescg",pixelFormat:"rgba16float",
              sessionId:job.id, sourceEpoch:0, nativeFrameSize:{width,height}, bindGroups:new Map(), byteSize:deepSourceBytes };
            const sceneControls={
              highIsoLuminance:controls.high_iso_luminance,highIsoColor:controls.high_iso_color,
              highIsoGrain:controls.high_iso_grain,highIsoShadowColor:controls.high_iso_shadow_color,
            };
            await picture.writeDelivery(texture,sceneControls,()=>!stalled,(stage,ms)=>{const key="deep_clean_"+stage.replaceAll(" ","_")+"_ms";
              timings[key]=(timings[key]||0)+ms;});
            const guideEdge = gpu.deepCleanDeliveryGuideEdge(job.adjustments, job.lanes, job.white);
            if (guideEdge && guideEdge < edge) {
              deepGuide = await picture.fit(Math.max(1,Math.round(width*guideEdge/edge)),
                Math.max(1,Math.round(height*guideEdge/edge)),sceneControls,()=>!stalled,null,true);
            }
          }finally{
            controller.abort();
            await picture.close();
            // The preparation uses the same allocator as the graph. Keep
            // charging its resolved scene until both lanes finish with it.
            if(deepSource)deepSource.lease=lease;
            else gpu.gpuAllocator.releaseReservation(lease);
          }
          stamp("deep_clean_scene_ms");
        }
        // Chromium can retain POST bodies through the entire job. About
        // a third of the 24 MP Sony RGB lane kept the hidden renderer
        // bounded. Count acknowledged bytes across lanes for larger photos.
        const collectAfterBytes=96*1024**2;
        let acknowledgedRgbBytes=0;
        for(const lane of job.lanes||["hdr","sdr"]){
          await permit();
          const signature=JSON.stringify(job.adjustments.shared.geometry);
          const sourceIdentity=lane==="sdr"&&!sharedSource?"authored-sdr":"source";
          if(lane==="sdr"&&sharedSource&&hdrSource&&gpu.proxies.get(hdrSource.identity)===hdrSource){
            const prefix=`${job.id}:hdr:`,identity=`${job.id}:sdr:`+hdrSource.identity.slice(prefix.length);
            if(hdrSource.identity.startsWith(prefix)&&!gpu.proxies.has(identity))
              gpu.aliasSourceProxy(hdrSource,lane,identity);
          }
          const proxy=deepSource?{ ...deepSource,lane,geometrySignature:signature,sourceIdentity,
            identity:`${job.id}:${lane}:${edge}:${signature}:${sourceIdentity}` }
            :await gpu.loadProxy(job.id,lane,edge,signature,0,sourceIdentity);
          if(lane==="hdr")hdrSource=proxy;
          stamp("source_ms",lane);
          const denoise=job.denoise;
          const controls=denoise?.controls;
          if(!deepSource&&denoise?.enabled&&controls.amount>0&&(controls.luminance>0||controls.color_noise>0)){
            const grain=job.grain_reconstruction&&controls.method==="clean_grain";
            if(!await gpu.analyzeDenoiseProxy(job.id,lane,job.adjustments,edge,0,sourceIdentity,controls,0,edge,
              grain?{deliveryGrainSource:proxy,beforeDeliverySubmit:permit}:{}))
              throw Error("GPU Denoise analysis failed.");
          }
          else gpu.denoiseSourceSelector && (gpu.denoiseSourceSelector.selected="original");
          stamp("denoise_ms",lane);
          const renderCreative=async(adjustments,locals)=>{
            const texture=finishing.texture(proxy.width,proxy.height,"rgba16float"), delivery={texture};
            const result=await gpu.renderTo(canvas,job.id,lane,adjustments,sampleCurvePoints,edge,locals,0,null,job.white,
              {width:job.width,height:job.height},{identity:sourceIdentity,delivery,beforeDeliverySubmit:permit,measureOnly:true,
                deliverySource:deepSource?proxy:null,
                deliveryGuide:deepGuide?{...proxy,...deepGuide,bindGroups:new Map()}:deepSource?proxy:null});
            if(!result?.rendered && result?.execution!=="direct")throw Error(`GPU delivery refused the grade: ${result?.reason||JSON.stringify(result?.refusals)}`);
            if(!delivery.params)throw Error("GPU delivery produced no finished image.");
            job.params=delivery.params;
            return texture;
          };
          const highlight=job.adjustments[lane];
          const baseline=highlight?.highlight_section_enabled && highlight.highlight_compression_mode==="peak_fit"
            && highlight.highlight_compression_peak_measurement!=="manual"
            ? highlightDetailBaseline(lane,job.adjustments,job.locals) : null;
          job.detailPeak=baseline
            ? await finishing.measureDetailBaseline(await renderCreative(baseline.adjustments,baseline.locals),job,lane) : null;
          const capture=await renderCreative(job.adjustments,job.locals);
          stamp("creative_ms",lane);
          if(job.streamed&&!job.full_finish){
            // Grain needs the creative allocations released before readback.
            // A plain streamed pair can reuse its source within the same
            // reservation, as the full-frame handoff already does.
            if(!job.row_file_upload&&!deepSource){gpu.resetSession(job.id);hdrSource=null;}
            await finishStreamedLane(job,lane,capture,finishing,job.deep_clean
              ? (stage,ms)=>{timings[`${lane}_strip_${stage}_ms`]=ms;} : undefined);
            stamp("finish_readback_and_handoff_ms",lane);
            continue;
          }
          if(job.retire_before_finish&&!deepSource){
            // On large sources, do not keep the native proxy and creative
            // graph resident through resize just to save the other lane's upload.
            await gpu.waitForSubmittedWork();
            gpu.resetSession(job.id);hdrSource=null;
          }
          const endpoint=`/api/delivery/gpu/${job.id}/pixels/${lane}`;
          const sendRows=async(row,rows,pixels)=>{
            // Acknowledged before readback reuses this band. Avoid retaining
            // Blob bodies across consecutive large Windows gain-map jobs.
            if(job.rgb_rows)pixels=HDRGpuDeliveryFinishing.packRgbRows(pixels);
            const body=job.direct_rows?pixels:new Blob([pixels]);
            const uploaded=await fetch(`${endpoint}?row=${row}&rows=${rows}`,{method:"POST",body});
            if(!uploaded.ok)throw Error("GPU encoder strip handoff failed.");
            if(job.rgb_rows){
              acknowledgedRgbBytes+=pixels.byteLength;
              if(acknowledgedRgbBytes>=collectAfterBytes){
                await window.hdrDeliveryMemory?.releaseUploads();
                acknowledgedRgbBytes=0;
              }
            }
          };
          const texture=await finishing.finish(capture,job,lane);stamp("finishing_ms",lane);
          if(job.row_upload){
            if(job.socket_rows)await sendSocketRows(job,lane,send=>finishing.read(texture,send));
            else await finishing.read(texture,sendRows);
            stamp("readback_and_handoff_ms",lane);
            continue;
          }
          const pixels=await finishing.read(texture);stamp("readback_ms",lane);
          // A Blob body sends the same bytes but stays out of DevTools request events, which a
          // test connection copies in full and can overflow (release README, October 18).
          const uploaded=await fetch(endpoint,{method:"POST",body:new Blob([pixels])});
          if(!uploaded.ok)throw Error("GPU encoder handoff failed.");
          stamp("handoff_ms",lane);
        }
      }finally{
        deepGuide?.dispose();
        if(deepSource){
          finishing?.release(deepSource.texture);
          gpu.gpuAllocator.releaseReservation(deepSource.lease);
        }
        const validation=await gpu.device.popErrorScope(),oom=await gpu.device.popErrorScope();
        if(validation||oom)throw Error((validation||oom).message);
      }
      finishing.destroy();finishing=null;gpu.resetSession(null);
      await complete({timings_ms:timings,total_ms:performance.now()-started});
      diagnostics?.event("gpu", "delivery_worker_finished", {
        route: "gpu", reason: "gpu_delivery_succeeded", duration_ms: Math.round(performance.now() - started),
      }, action);
    }catch(error){
      if(error.deliveryPreempted)console.info("GPU delivery yielded",error.message);
      else console.error("GPU delivery",error);
      finishing?.destroy();finishing=null;gpu?.resetSession(null);
      if (action) diagnostics?.event("gpu", "delivery_worker_failed", {
        level: "warn", route: "refused", reason: error.deliveryPreempted ? "gpu_preempted" : "gpu_delivery_failed",
        duration_ms: Math.round(performance.now() - started),
      }, action);
      await complete({error:error.message,...(error.memoryRefused?{memory_refused:true}:{}),
        ...(error.invalidAnchor?{invalid_anchor:error.invalidAnchor}:{})}).catch(()=>{});
      await pause(100);
    }finally{
      activity?.stop();activity=null;identity=null;finishing?.destroy();gpu?.resetSession(null);
    }
  }
  for(;;){
    try{
      if(stalled)await new Promise(()=>{});
      const response=await fetch("/api/delivery/gpu/next");if(!response.ok)throw Error("Delivery queue unavailable.");
      const job=await response.json();
      if(!job){await pause(50);continue;}
      await window.hdrDeliveryMemory?.idle(false);
      try{await runJob(job);}
      finally{await window.hdrDeliveryMemory?.idle(true);}
    }catch(error){
      console.error("GPU delivery",error);
      await pause(100);
    }
  }
})();
