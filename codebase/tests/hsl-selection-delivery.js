// Shared colour selection on a real photo: full-size GPU and forced-CPU export of a
// copy of Balanced Rock with Steve's Global HSL (or --local hue-mask) settings.
// The finished pre-encode GPU/CPU gap is measured with HSL neutral first; the active edit may add at
// most 0.15 mean / 0.5 p99 to it. Wide Feather must visibly change each renderer's
// own pixels. Also check the 1000-nit HDR ceiling and Proof/export byte identity.
// node tests/run-in-electron.js tests/hsl-selection-delivery.js [--local | --all | --detail | --neutral-only | --clean-grain | --film-spatial | --developed-grain | --wide-feather]
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require('playwright');const {execFileSync}=require('node:child_process');
const {photosPath}=require('./helpers/photos-root.cjs');
const local=process.argv.includes('--local'),all=process.argv.includes('--all'),keep=process.argv.includes('--keep');
const detailFixture=process.argv.includes('--detail-fixture');
const detail=process.argv.includes('--detail')||detailFixture,neutralOnly=process.argv.includes('--neutral-only');
const wideFeather=process.argv.includes('--wide-feather');
const bloom=process.argv.includes('--bloom');
const bloomCases=bloom&&process.argv.includes('--crop-denoise');
const bloomReview=bloom&&process.argv.includes('--review');
const developedGrain=process.argv.includes('--developed-grain');
const filmSpatial=process.argv.includes('--film-spatial')||bloom||developedGrain;
const cleanSdrOnly=process.argv.includes('--clean-grain-sdr-only');
const cleanGrain=process.argv.includes('--clean-grain')||cleanSdrOnly;
const strictFootprint=process.platform==='darwin'&&process.arch==='arm64'&&(cleanGrain||developedGrain||os.totalmem()<=8*1024**3);
assert.ok([local,all,detail,neutralOnly,cleanGrain,filmSpatial].filter(Boolean).length<2
 && !(wideFeather&&(local||all||detail||neutralOnly||filmSpatial)),'Choose one delivery case selector');
const python=require('../tools/lib/platform.cjs').pythonExecutable(),env={...process.env,PYTHONPATH:path.resolve(__dirname,'../backend')};
const settled=()=>state.acceptedPresentation?.exact&&state.acceptedPresentation.lane===state.currentView
 &&state.acceptedPresentation.generation===state.previewGeneration[state.currentView]&&viewerState().status==='ready';
(async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'hsl-selection-delivery-'));
 let photo;
 if(bloomReview){
  photo=path.resolve(process.argv[process.argv.indexOf('--review')+1]);
 }else if(detailFixture){
  photo=path.join(root,'odd-detail.tiff');
  execFileSync(python,[path.join(__dirname,'helpers/gpu_delivery_fixture.py'),'make',photo,'detail'],{env});
 }else if(filmSpatial){
  photo=path.join(root,'odd-film-spatial.tiff');
  execFileSync(python,[path.join(__dirname,'helpers/gpu_delivery_fixture.py'),'make',photo,bloomCases?'bloom':'film-spatial'],{env});
 }else{
  const original=photosPath('D:/Photos/HDR Test Images/IMG_0114.CR2');
  const photos=path.resolve('output/test-photos');fs.mkdirSync(photos,{recursive:true});
  photo=path.join(photos,'IMG_0114.CR2');if(!fs.existsSync(photo))fs.copyFileSync(original,photo);
 }
 const browser=await chromium.launch(),page=await browser.newPage(),base=process.env.HDR_FINISHER_URL||'http://127.0.0.1:8765';
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 if(bloomCases||bloomReview)page.on('console',m=>{if(['error','warning'].includes(m.type()))console.log('[page]',m.type(),m.text().slice(0,300));});
 await page.addInitScript(()=>{
  window.deliveryFootprint=[];
  window.addEventListener('message',event=>{
   const bytes=event.data?.value?.totalBytes;
   if(event.origin===location.origin&&event.data?.type==='hdr-memory-pressure'&&Number.isFinite(bytes))deliveryFootprint.push(bytes);
  });
 });
 const api=async(route,data)=>{const r=await page.request.post(new URL(route,base).href,{data,timeout:900000});assert.ok(r.ok(),await r.text());return r.json();};
 try{
  await page.goto(base);await page.waitForFunction(()=>state.gpuPreview?.available,null,{timeout:30000});
  const session=await page.evaluate(async photo=>{const grant=await desktop.grantSourcePath(photo);const c=await projectIo.createImportJob(fetch,{grant:grant.grant});let job=c.payload;
   while(!['ready','error','cancelled'].includes(job.state)){await new Promise(r=>setTimeout(r,150));job=(await projectIo.pollImportJob(fetch,job.job_id)).payload;}
   if(job.state!=='ready')throw Error(JSON.stringify(job));const s=(await projectIo.fetchSession(fetch,job.session_id)).payload.session;await activateDesktopSession(s,'');activateWorkflowTab('grade');return s;},photo);
  await page.waitForFunction(settled,null,{timeout:300000});
  // The RAW route's GPU/CPU gap exists with HSL neutral on this photo, so HSL is
  // judged by what it adds: active agreement within neutral + (0.15 mean, 0.5 p99).
 const deliver=async(tag,format='jpeg_ultrahdr',wideBaseline, options={})=>{
   // Use the Export workflow's normal hand-off. Grade may still be preparing
   // Denoise after a settled first picture and correctly preempts delivery.
   await page.locator('[data-workflow-tab="export"]').click();
   const dir=path.join(root,tag);fs.mkdirSync(dir);const timings={};
   const captureDir=process.env.HDR_FINISHER_TEST_CAPTURE_DIR;
   const captures=()=>captureDir&&fs.existsSync(captureDir)?fs.readdirSync(captureDir):[];
   const existingCaptures=new Set(captures());
   try{
   const proofSupported=format==='jpeg_ultrahdr';
   for(const forced of options.cpuOnly?[true]:[false,true]){
    await api('/api/delivery/preferences',{force_cpu:forced});const file=path.join(dir,forced?'cpu.jpg':'gpu.jpg');
    await global.HDRFinisherElectronTestHarness.selectExportPath(file);
    const grant=await page.evaluate(()=>window.hdrFinisherDesktop.chooseExportPath({extension:'jpg',suggestedName:'hsl.jpg'}));
    const settings={format,quality:95,jpeg_chroma_subsampling:'444',jpeg_gain_map_quality:95,jpeg_gain_map_scale:'full',dithering:'off',guarantee_hdr_peak:true,output_finishing:{resize_mode:'original',sharpening:'off'}};
    const memoryStart=await page.evaluate(()=>deliveryFootprint.length);
    console.log("scenario start " + tag + (forced ? " CPU export" : " GPU export"));
    const t=Date.now();const exported=await api(`/api/session/${session.session_id}/export`,{...settings,output_path:file,path_grant:grant.grant});
    timings[forced?'cpu_export_s':'gpu_export_s']=(Date.now()-t)/1000;
    assert.ok(exported.accepted);assert.equal(exported.renderer,forced?'cpu':'gpu',JSON.stringify(exported));
    if(proofSupported){
     console.log("scenario start " + tag + (forced ? " CPU Proof" : " GPU Proof"));
     const proof=await api(`/api/session/${session.session_id}/proof/artifact`,{...settings,full_size:true});assert.equal(proof.renderer,exported.renderer);
     const bytes=await page.request.get(new URL(`/api/proof/artifact/${proof.artifact_id}.jpg`,base).href);assert.ok(bytes.ok());
     const proofBytes=await bytes.body();
     if(!fs.readFileSync(file).equals(proofBytes)){fs.writeFileSync(file.replace(/\.jpg$/,'-proof.jpg'),proofBytes);
      assert.fail('Proof equals delivered bytes');}
    }
    // A tiny crop can finish between the desktop's periodic samples; then
    // take the next sample, still against the same app footprint limit.
    await page.waitForFunction(from=>deliveryFootprint.length>from,memoryStart,{timeout:15000}).catch(()=>null);
    const memory=await page.evaluate(from=>{const samples=deliveryFootprint.slice(from);return {peakBytes:Math.max(0,...samples),samples:samples.length};},memoryStart);
    console.log(JSON.stringify({tag,renderer:exported.renderer,proofByteIdentical:proofSupported?true:null,...memory}));
    timings[forced?'cpu_memory':'gpu_memory']=memory;
   }
   if(options.consume)await options.consume(dir);
   if(options.cpuOnly)return timings;
   const mode=filmSpatial&&!bloomCases?'compare-film-spatial':format==='sdr_jpeg'?'compare-sdr':'compare';
   const args=[path.join(__dirname,'helpers/gpu_delivery_fixture.py'),mode,dir];
   if(wideBaseline)args.push(path.join(root,wideBaseline));
   const result=JSON.parse(execFileSync(python,args,{env,encoding:'utf8'}));
   console.log(tag,JSON.stringify({...result,...timings}));
   if(strictFootprint){
    for(const memory of [timings.gpu_memory,timings.cpu_memory])
     assert.ok(memory.samples>0&&memory.peakBytes<=4e9,`${tag}: Mac app footprint ${JSON.stringify(memory)}`);
   }
   for(const lane of proofSupported?['hdr','sdr']:['sdr'])
    assert.ok(result[lane].passed,`${tag}/${lane}: finished renderer agreement ${JSON.stringify(result[lane])}`);
   if(proofSupported)
    assert.ok(result.peak_nits<=1000&&Object.values(result.finished_peak_nits).every(nits=>nits<=1000),
     JSON.stringify({finished:result.finished_peak_nits,decoded:result.peak_nits}));
   /* Both read-only helper calls enforce the shared encoding allowance. */return result;
   }finally{
    // The oracle has read these full-resolution planes. Release just this
    // case's captures, including the two Proof captures, before the next case.
    if(!keep)for(const entry of captures()){
     if(/^[a-f0-9]{64}$/.test(entry)&&!existingCaptures.has(entry))
      fs.rmSync(path.join(captureDir,entry),{recursive:true,force:true});
    }
   }
  };
  const configure=(active,localMode=local,wide=wideFeather)=>page.evaluate(async ({local,active,wideFeather})=>{
   activateWorkflowTab('grade');
   for(const lane of ['hdr','sdr']){const b=state.adjustments[lane];b.highlight_section_enabled=true;b.highlight_compression_mode='peak_fit';
    if(lane==='hdr'){b.highlight_compression_target_nits=1000;b.highlight_compression_start_nits=400;}
    if(!local){const r=b.hsl.channels.find(c=>c.id==='yellow').recipe;r.ranges[0].width=15;r.ranges[0].feather=21;r.luminance=active?.8:0;r.uniformity=0;r.opacity=1;r.edge_feather=wideFeather?48:6;b.hsl_section_enabled=true;}}
   state.globalEditDirty=true;await syncGlobalEditState();
   if(local&&active){setGradeMode('local');await assignToolToPending('hue_range');
    Object.assign(selectedMaskLeaf(),{hue_center:109,hue_width:24,hue_smoothness:41,saturation_floor:.04,edge:3,edge_feather:6,edge_detail:75});
    selectedLocal().sdr_grade.exposure=1.05;selectedLocal().hdr_grade.exposure=1.05;
    if(!await commitSelectedLocal({maskContent:true}))throw Error('Local mask commit failed');setGradeMode('global');}
   state.previewScheduler?.cancel();while(state.gpuDraftInFlight)await state.gpuDraftInFlight.catch(()=>null);
  },{local:localMode,active,wideFeather:wide});
  if(all||wideFeather){
   // A second renderer has never uploaded a curve or drawn a neutral job.
   // Force the compact source to 32-bit float (not filterable on this device).
   const cold=await page.evaluate(async sourceSession=>{
    const canvas=document.createElement('canvas'), gpu=new HDRWebGPUPreview(canvas);
    await gpu.initialize();
    const device=gpu.device, load=gpu.loadProxy.bind(gpu);
    if(!device||gpu.curveBuffer)throw Error('Not a cold GPU renderer');
    const uploaded=[];
    gpu.loadProxy=async(id,lane,edge,geometry,revision,identity,options)=>{
     const proxy=await load(id,lane,edge,geometry,revision,identity,options);
     if(edge!==1024)return proxy;
     if(!options?.hslFrameSource)throw Error('Expected the bounded compact HSL source');
     const query=new URLSearchParams({long_edge:edge,format:'rgba32f',edit_revision:revision,
      geometry_signature:geometry,hsl_frame_source:true});
     const r=await fetch('/api/session/'+id+'/proxy/'+lane+'?'+query);
     if(!r.ok||r.headers.get('X-Pixel-Format')!=='rgba32float')throw Error('Expected the unfilterable source');
     const size={width:proxy.width,height:proxy.height};
     const texture=device.createTexture({size,format:'rgba32float',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
     uploaded.push(texture);
     device.queue.writeTexture({texture},await r.arrayBuffer(),{bytesPerRow:Number(r.headers.get('X-Bytes-Per-Row'))},size);
     return {...proxy,texture,pixelFormat:'rgba32float'};
    };
    const grade=structuredClone(state.adjustments);
    const recipe=grade.hdr.hsl.channels.find(c=>c.id==='yellow').recipe;
    Object.assign(recipe,{edge_feather:48,luminance:.8});
    grade.hdr.hsl_section_enabled=true;
    // Simulate the surface mode changing between planning and presentation.
    // The canvas is still configured normally to stay portable across displays.
    const configureSurface=gpu.configureSurface.bind(gpu);
    let surfaceChecks=0;
    gpu.configureSurface=(...args)=>{
     const configured=configureSurface(...args);
     return args[0]===canvas&&++surfaceChecks===2?{...configured,hdr:!configured.hdr}:configured;
    };
    device.pushErrorScope('validation');
    try{
     const result=await gpu.renderTo(canvas,sourceSession.session_id,'hdr',grade,sampleCurvePoints,1280,[],
      state.editRevision,null,state.hdrReferenceWhiteNits||203,sourceSession.source);
     await gpu.waitForSubmittedWork();
     const error=await device.popErrorScope();
     return {rendered:Boolean(result?.width>0&&gpu.lastPresentedFrame?.sessionId===sourceSession.session_id),reason:result?.reason,
      mode:gpu.scopeSources.get(canvas)?.params[GPU_PARAMS.HSL_SHARED_SELECTION],
      mapBytes:gpu.hslFrameMap?.byteSize,uploaded:uploaded.length,error:error?.message};
    }finally{uploaded.forEach(texture=>texture.destroy());device.destroy();}
   },session);
   assert.ok(cold.rendered&&cold.mapBytes>0&&cold.uploaded===1&&cold.mode===3&&!cold.error,JSON.stringify(cold));
   console.log('Cold rgba32float wide-Feather job passed');
  }
  if(bloomCases||bloomReview){
   const {readBloomGrade}=require('./helpers/bloom-preview.cjs');
   const cases=bloomReview?[JSON.parse(fs.readFileSync(photo.replace(/\.tiff$/,'.json'),'utf8'))]:[
    {tag:'crop-light',crop:{x:0,y:.125,width:.25,height:.28}},
    {tag:'crop-no-light',crop:{x:.28,y:.125,width:.18,height:.28}},
    {tag:'denoise',denoise:true,threshold:42},
   ];
   for(const scenario of cases){
    await page.evaluate(async ({crop,threshold,denoise,exposure})=>{
     activateWorkflowTab('grade');
     if(state.currentView!=='hdr')await switchLane('hdr');
     const document=structuredClone(state.editDocument);
     document.global_adjustments.sdr.linked_to_hdr=false;
     Object.assign(document.global_adjustments.shared.geometry.crop,crop??{x:0,y:0,width:1,height:1});
     for(const lane of ['hdr','sdr']){
      const grade=document.global_adjustments[lane];
      grade.bloom={amount:100,threshold:threshold??20,radius:42};
      grade.exposure=exposure??0;
      if(lane==='hdr')grade.highlight_compression_target_nits=1000;
     }
     document.denoise.enabled=Boolean(denoise);
     if(denoise)Object.assign(document.denoise.controls,{method:'clean_grain',amount:1,luminance:1,color_noise:1,
      grain_evenness:.8,clean_splotches:true,clean_fringes:true,splotch_size:'large'});
     if(!await queueEditCommand('replace_document',{document}))throw Error('Bloom test grade rejected');
    },scenario);
    const edge=Math.max(session.source.width,session.source.height);
    const shots={};
    for(const key of ['before','after']){
     const {data,...shot}=await readBloomGrade(page,{edge,before:key==='before',timeDrag:bloomReview});
     shots[key]={...shot,data:Buffer.from(data,'base64')};
     console.log(scenario.tag,key,JSON.stringify(shot));
    }
    await deliver(scenario.tag,'jpeg_ultrahdr',undefined,{
     cpuOnly:bloomReview,
     consume:dir=>{
      for(const key of ['before','after'])fs.writeFileSync(path.join(dir,`${key}.rgba16`),shots[key].data);
      const helper=path.join(__dirname,'helpers/gpu_delivery_fixture.py');
      if(bloomReview){
       console.log(execFileSync(python,[helper,'bloom-review',dir,photo,JSON.stringify(scenario),
        path.resolve('output/bloom-parity/review')],{env,encoding:'utf8'}));
      }else{
       console.log(execFileSync(python,[helper,'compare-bloom-grade',dir],{env,encoding:'utf8'}));
      }
     },
    });
   }
   assert.deepEqual(errors,[]);console.log('PASS');return;
  }
  if(filmSpatial){
   await configure(false);
   await page.evaluate(async ({bloom,developedGrain})=>{
    const document=structuredClone(state.editDocument);
    document.global_adjustments.sdr.linked_to_hdr=false;
    for(const lane of ['hdr','sdr']){
     const grade=document.global_adjustments[lane];
     grade.film_look_section_enabled=true;
     Object.assign(grade.film_look,{film_stock:'none',look_strength:100,grain_enabled:developedGrain,grain_amount:28,grain_chroma:35,
      halation_enabled:true,halation_amount:25,halation_radius:.7});
     if(bloom){
      grade.bloom={amount:42,threshold:25,radius:63};
      grade.vignette.amount=-23;
     }
    }
    if(!await queueEditCommand('replace_document',{document}))throw Error('Film spatial grade rejected');
    state.previewScheduler?.cancel();while(state.gpuDraftInFlight)await state.gpuDraftInFlight.catch(()=>null);
   },{bloom,developedGrain});
   if(bloom) await require('./helpers/bloom-preview.cjs')(page);
   await deliver(bloom?'bloom-halation-odd-ultra-hdr':developedGrain?'developed-grain-ultra-hdr':'halation-odd-ultra-hdr');
   assert.deepEqual(errors,[]);console.log('PASS');return;
  }
  if(cleanGrain){
   await configure(false);
   await page.evaluate(async()=>{
    const document=structuredClone(state.editDocument);
    // One Denoise for both renditions (Steve, December 5, 2026).
    document.denoise.enabled=true;
    Object.assign(document.denoise.controls,{method:'clean_grain',amount:.7,luminance:.8,color_noise:.8,
     grain_evenness:.65,clean_splotches:true,clean_fringes:true,splotch_size:'large',color_splotches:.8});
    if(!await queueEditCommand('replace_document',{document}))throw Error('Clean Grain grade rejected');
   });
   if(!cleanSdrOnly){
    const neutralTag='clean-grain-ultra-hdr';
    const hdr=await deliver(neutralTag,'jpeg_ultrahdr',wideFeather?neutralTag:undefined);
    assert.ok(hdr.hdr.denoise_passed&&hdr.sdr.denoise_passed,JSON.stringify(hdr));
    if(wideFeather){
     await configure(true,false);
     const wide=await deliver('clean-grain-wide-feather','jpeg_ultrahdr',neutralTag);
     for(const lane of ['hdr','sdr']){
      assert.ok(wide[lane].denoise_passed,JSON.stringify(wide[lane]));
      assert.ok(wide[lane].mean<=hdr[lane].mean+.15&&wide[lane].p99<=hdr[lane].p99+.5,
       `${lane}: wide Feather with Clean Grain adds a GPU/CPU difference ${JSON.stringify({off:hdr[lane],on:wide[lane]})}`);
     }
     assert.deepEqual(errors,[]);console.log('PASS');return;
    }
   }
   // Proof supports HDR/gain-map formats, so the SDR Proof picture is
   // verified inside that same JPEG. Standalone SDR JPEG exports only.
   const sdr=await deliver('clean-grain-sdr','sdr_jpeg');
   assert.ok(sdr.sdr.denoise_passed,JSON.stringify(sdr));
   assert.deepEqual(errors,[]);console.log('PASS');return;
  }
  // --all shares the identical neutral renderer/ceiling/Proof checks. Keep
  // standalone modes self-contained; never reuse results from another run.
  await configure(false);const off=await deliver('neutral','jpeg_ultrahdr',all||wideFeather?'neutral':undefined);
  const compare=(on, label)=>{
   for(const lane of ['hdr','sdr']){
    assert.ok(on[lane].mean<=off[lane].mean+.15&&on[lane].p99<=off[lane].p99+.5,
     `${lane}: ${label} adds a GPU/CPU difference ${JSON.stringify({off:off[lane],on:on[lane]})}`);
   }
  };
  if(detail){
   await page.evaluate(async()=>{
    activateWorkflowTab('grade');
    const document=structuredClone(state.editDocument);
    document.global_adjustments.hdr.detail_section_enabled=true;
    Object.assign(document.global_adjustments.hdr.detail,{texture_amount:50,clarity_amount:42,
      sharpen_amount:80,sharpen_radius_px:.8,sharpen_threshold:10});
    document.global_adjustments.sdr.detail_section_enabled=true;
    Object.assign(document.global_adjustments.sdr.detail,{texture_amount:65,clarity_amount:-38});
    const adjustment=newLocalAdjustment('linear_gradient');
    Object.assign(adjustment.mask.leaf,{start:{x:.15,y:.23},end:{x:.84,y:.71}});
    adjustment.hdr_grade.exposure=.15;
    Object.assign(adjustment.hdr_grade.detail,{texture_amount:-50,clarity_amount:36});
    Object.assign(adjustment.sdr_grade.detail,{texture_amount:-40,clarity_amount:25});
    document.local_adjustments=[adjustment];
    if(!await queueEditCommand('replace_document',{document}))throw Error('Detail grade rejected');
    state.previewScheduler?.cancel();while(state.gpuDraftInFlight)await state.gpuDraftInFlight.catch(()=>null);
   });
   compare(await deliver('global-local-detail'),'Detail');
  }else if(!neutralOnly){
   const failures=[];
   for(const [localMode,wide] of all?[[false,false],[false,true],[true,false]]:[[local,wideFeather]]){
    const tag=localMode?'local':wide?'global-wide-feather':'global';
    try{
     // Remove the global edit before comparing the local hue mask alone.
     if(all&&localMode)await configure(false,false);
     await configure(true,localMode,wide);
     compare(await deliver(tag,'jpeg_ultrahdr',wide?'neutral':undefined),'HSL');
    }catch(error){
     // A failed case must not hide the independent Local or wide-Feather result.
     if(!all)throw error;
     console.error(tag,error);
     failures.push(error);
    }
   }
   if(failures.length)throw new AggregateError(failures,'HSL delivery cases failed');
  }
  assert.deepEqual(errors,[]);console.log('PASS');
 }finally{await api('/api/delivery/preferences',{force_cpu:false}).catch(()=>{});await browser.close();if(keep)console.log('kept',root);else fs.rmSync(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
