/* Real clipped photographs: Grade first frame, Library completion and delivery.
 * Work only on disposable copies; never save owner photos/projects.
 */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const reusePhoto=require('./helpers/reuse-test-photo.cjs');
const {execFileSync,spawn}=require('node:child_process'),{chromium}=require('playwright');
const {createInterface}=require('node:readline'),{once}=require('node:events');
const {Readable}=require('node:stream'),{pipeline}=require('node:stream/promises');
const {photosPath}=require('./helpers/photos-root.cjs');
const pixelCleanup=process.argv.includes('--pixel-cleanup');
const sampleMemory=process.argv.includes('--sample-memory');
const forceRecovery=process.argv.includes('--force-library-edge-recovery');
const {machineSettings,pythonExecutable}=require('../tools/lib/platform.cjs');
const safety=require('./release/gpu-safety-fallback.cjs');
const allowGpuFallback=safety.enabled(machineSettings());
const root=path.resolve(__dirname,'..'),python=pythonExecutable();
assert.ok(!forceRecovery || allowGpuFallback,'Synthetic recovery requires the Windows verified-CPU setting');
async function saveResponse(url,file) {
 const response=await global.HDRFinisherElectronTestHarness.fetch(url);
 assert.ok(response.ok, 'Could not read '+url+' (HTTP '+response.status+'): '+(response.ok?'':await response.text()));
 // Pixel buffers can be tens of MiB. Do not hold each entire response in the
 // Playwright API context and serialize it back over the driver connection.
 await pipeline(Readable.fromWeb(response.body),fs.createWriteStream(file));
 return Object.fromEntries(response.headers);
}
const folder=path.join(root,'output/edge-colour-raw',String(Date.now()));fs.mkdirSync(folder,{recursive:true});
const samples=[require('./helpers/photos-root.cjs').photosPath('D:/Photos/HDR Test Images/DSC00264.ARW'),require('./helpers/photos-root.cjs').photosPath('D:/Photos/HDR Test Images/IMG_3129.CR2')].map(file=>photosPath(file));
// Reuse the RAW bytes, but hide any grade left by an earlier delivery run.
// Opening a saved sidecar correctly takes precedence over import settings.
const photos=samples.filter(p=>fs.existsSync(p)).map(p=>reusePhoto(p,path.join(folder,path.basename(p))));
assert.equal(photos.length,2,'Both requested clipped-highlight photos must be available');
(async()=>{
 const browser=await chromium.launch();const page=await browser.newPage(),rows=[];
 const samples=[],censusErrors=[];
 const observer=sampleMemory?spawn(python,[path.join(root,'tools/measure-library-processes.py'),
  process.env.HDR_FINISHER_ELECTRON_MAIN_PID,'0.2'],{windowsHide:true}):null;
 const closed=observer?once(observer,'close').catch(error=>censusErrors.push(String(error))):null;
 if(observer){
  createInterface({input:observer.stdout}).on('line',line=>{
   try{samples.push(JSON.parse(line));}catch(error){censusErrors.push(String(error));}
  });
  observer.stderr.on('data',chunk=>censusErrors.push(String(chunk)));
 }
 const deliveryGuards=()=>allowGpuFallback?safety.readDeliveryGuards(global.HDRFinisherElectronTestHarness.userDataDirectory):[];
 try{
  await page.goto(process.env.HDR_FINISHER_URL);
  await page.waitForFunction(()=>window.HDRFinisherPerformance?.gpuSnapshot?.()?.available,{timeout:120000});
  const memorySetting=sampleMemory?await (await page.request.get(new URL('/api/library/memory-setting',process.env.HDR_FINISHER_URL).href)).json():null;
  await page.evaluate(()=>{window.__edgeFrames=[];window.addEventListener('hdrfinisher:preview-presented',e=>__edgeFrames.push({at:performance.now(),...e.detail}));});
  for(const photo of photos){
   const row={photo};
   for(const cpu of [true,false]){
    await page.request.post(new URL('/api/delivery/preferences',process.env.HDR_FINISHER_URL).href,{data:{force_cpu:cpu}});
    const result=await page.evaluate(async({photo,cpu,pixelCleanup})=>{
     const start=performance.now();__edgeFrames.length=0;
     const grant=await desktop.grantSourcePath(photo);
     const created=await projectIo.createImportJob(fetch,{grant:grant.grant,rawImportSettings:{pixel_cleanup:{remove_hot_pixels:pixelCleanup,even_out_specks:pixelCleanup,speck_threshold:2.5},highlight_reconstruction:{enabled:true,method:'edge_colour_v1',edge_colour_expand_percent:.5}}});
     let job=created.payload;if(!created.response.ok)throw Error(JSON.stringify(job));
     while(!['ready','error','cancelled'].includes(job.state)){await new Promise(r=>setTimeout(r,100));job=(await projectIo.pollImportJob(fetch,job.job_id)).payload;}
     if(job.state!=='ready')throw Error(JSON.stringify(job));
     const session=(await projectIo.fetchSession(fetch,job.session_id)).payload.session;
     await activateDesktopSession(session,'');
     return {start,session,job};
    },{photo,cpu,pixelCleanup});
    if(pixelCleanup){
     assert.equal(result.session.edit_document.source.raw_import_settings.pixel_cleanup.remove_hot_pixels,true);
     assert.equal(result.session.metadata.extra.raw_pixel_cleanup.enabled,true);
     assert.equal(result.session.metadata.extra.raw_pixel_cleanup.supported,true);
     assert.equal(await page.locator('#raw-remove-hot-pixels').isChecked(),true);
     assert.equal(await page.locator('#raw-remove-hot-pixels').isEnabled(),true);
     assert.equal(result.session.edit_document.source.raw_import_settings.pixel_cleanup.even_out_specks,true);
     assert.equal(result.session.metadata.extra.raw_pixel_cleanup.specks_enabled,true);
     assert.equal(await page.locator('#raw-even-out-specks').isChecked(),true);
     assert.equal(await page.locator('#raw-even-out-specks').isEnabled(),true);
     assert.equal(await page.locator('#raw-speck-threshold').inputValue(),'2.5');
    }
    await page.waitForFunction(()=>__edgeFrames.some(e=>e.generation===state.previewGeneration[state.currentView]&&e.lane===state.currentView)&&state.acceptedPresentation?.exact&&viewerState().status==='ready',null,{timeout:180000});
    const timing=await page.evaluate(start=>({firstFrameMs:__edgeFrames.find(e=>e.generation===state.previewGeneration[state.currentView]&&e.lane===state.currentView).at-start,exactMs:performance.now()-start}),result.start);
    const name=path.basename(photo)+(cpu?'.cpu':'.gpu');
    const proxy=await saveResponse(`/api/session/${result.session.session_id}/proxy/hdr?long_edge=2560&format=rgba32f`,path.join(folder,name+'.bin'));
    const record={...timing,backendMs:result.job.elapsed_ms,phaseHistory:result.job.phase_history,session:result.session,proxy,file:name+'.bin'};
    row[cpu?'cpu':'gpu']=record;
    fs.writeFileSync(path.join(folder,'results.json'),JSON.stringify({folder,rows:[...rows,row]},null,2));
    if(cpu)continue;
    const diagnostic=JSON.stringify(result.session.metadata.extra.raw_development);
    assert.ok(diagnostic.includes("'renderer': 'gpu'"),`Grade must use GPU reconstruction: ${diagnostic}`);
    const id=result.session.session_id;
    const saved=await page.evaluate(async id=>{
     for(const action of ['attach','capture','save']){const r=await fetch('/api/library/grade/'+id,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action})});if(!r.ok)throw Error(await r.text());}
     return true;
    },id);assert.ok(saved);
    await page.evaluate(()=>activateWorkflowTab('import'));
    const library=page.frame({url:/\/library(?:\?|$)/});assert.ok(library);
    const libraryStarted=Date.now();
    const inject=forceRecovery&&photo===photos[0];
    row.library=await library.evaluate(async({photo,folder,inject})=>{
     await HDRLibrary.browse(folder);const start=performance.now(),events=[];
     const originalLog=window.HDRLibraryStopwatch,edgeColour=window.HDREdgeColour;
     let injected=false;
     if(inject)window.HDREdgeColour={async reconstruct(args){
      await edgeColour.reconstruct(args);
      injected=true;
      // Exercise recovery after the real GPU allocations have been live.
      // The original numerical guards are tested separately with bad samples.
      throw Object.assign(Error('GPU edge colour produced 1 invalid pixels; using the CPU.'),
       {gpuInvalidPixels:true,gpuUnavailable:true});
     }};
     window.HDRLibraryStopwatch=(stage,fields)=>{
      if(fields?.path===photo)events.push({stage,...fields});
      return originalLog?.(stage,fields);
     };
     try{
      // Use the same GPU attempt and automatic CPU recovery as Library,
      // not the lower-level GPU-only operation that throws on rejection.
      const meta=await HDRLibraryScenes.load(photo,2560,undefined,10,null,{develop:true});
      const ms=performance.now()-start;
      // Retained GPU scenes publish the identical prepared pixels on demand.
      await meta?.directScene?.store();
      return {ms,meta,events,injected,location:(await(await fetch('/api/library/cache-settings')).json()).location};
     }finally{window.HDRLibraryStopwatch=originalLog;if(inject)window.HDREdgeColour=edgeColour;}
    },{photo,folder,inject});
    if(observer){
     const sampled=samples.filter(s=>s.at>=libraryStarted&&s.at<=Date.now());
     assert.ok(sampled.length>0,'Independent memory census must cover Library development');
     const peak=sampled.reduce((a,b)=>a.totalBytes>=b.totalBytes?a:b);
     row.library.memory={samples:sampled.length,ceilingBytes:memorySetting.ceilingBytes,peak};
     console.log(JSON.stringify({libraryMemory:path.basename(photo),bytes:peak.totalBytes,ceilingBytes:memorySetting.ceilingBytes}));
    }
    const libraryMeta=row.library.meta;
    assert.ok(libraryMeta?.key&&libraryMeta.edge===2560,'Library must complete the requested source tier');
    if(inject)assert.equal(libraryMeta.renderer,'cpu','Requested recovery must complete on the CPU');
    if(libraryMeta.renderer==='gpu'){
     assert.ok(libraryMeta.edge_colour?.applied,'Library must actually apply GPU Edge Colour');
    }else{
     assert.equal(libraryMeta.renderer,'cpu','A safety recovery must return the CPU-prepared scene');
     row.library.safetyFallback=safety.libraryEdgeFallback(allowGpuFallback,row.library.events,photo,2560);
     assert.ok(row.library.safetyFallback,'Library did not complete GPU Edge Colour or a verified, opted-in CPU recovery: '+JSON.stringify(row.library.events));
    }
    row.library.file=path.basename(photo)+'.library.bin';
    row.library.proxy=await saveResponse('/api/library/live-pixels/'+row.library.meta.key,path.join(folder,row.library.file));
    fs.writeFileSync(path.join(folder,'results.json'),JSON.stringify({folder,rows:[...rows,row]},null,2));
    await page.evaluate(()=>activateWorkflowTab('grade'));
    const deliveryDoc=structuredClone(result.session.edit_document);
    deliveryDoc.global_adjustments.hdr.highlight_section_enabled=true;
    const edited=await page.request.put(new URL(`/api/session/${id}/edit-state?expected_revision=${result.session.edit_revision}`,process.env.HDR_FINISHER_URL).href,{data:deliveryDoc});
    assert.ok(edited.ok(),await edited.text());
    // Proof and export share the same selected source and the same paired GPU
    // render. A modest delivery size keeps this focused source-change check short.
    const target=path.join(folder,path.basename(photo)+'.jpg');
    await global.HDRFinisherElectronTestHarness.selectExportPath(target);
    const grant=await page.evaluate(()=>hdrFinisherDesktop.chooseExportPath({extension:'jpg',suggestedName:'edge.jpg'}));
    const settings={format:'jpeg_ultrahdr',quality:95,jpeg_chroma_subsampling:'444',jpeg_gain_map_quality:95,jpeg_gain_map_scale:'full',dithering:'off',guarantee_hdr_peak:true,output_finishing:{resize_mode:'long_edge',long_edge:1024,sharpening:'off'}};
    const beforeExport=deliveryGuards();
    const exported=await page.request.post(new URL(`/api/session/${id}/export`,process.env.HDR_FINISHER_URL).href,{data:{...settings,output_path:target,path_grant:grant.grant},timeout:240000});
    row.export=await exported.json();assert.ok(exported.ok()&&row.export.accepted,JSON.stringify(row.export));
    const afterExport=deliveryGuards();
    const exportFallback=safety.finishedDeliveryFallback(allowGpuFallback,beforeExport,afterExport,row.export,photo,'RAW check Export');
    if(!exportFallback)assert.equal(row.export.renderer,'gpu',JSON.stringify(row.export));
    const proof=await page.request.post(new URL(`/api/session/${id}/proof/artifact`,process.env.HDR_FINISHER_URL).href,{data:{...settings,full_size:true},timeout:240000});
    row.proof=await proof.json();assert.ok(proof.ok(),JSON.stringify(row.proof));
    const afterProof=deliveryGuards();
    const proofFallback=safety.finishedDeliveryFallback(allowGpuFallback,afterExport,afterProof,row.proof,photo,'RAW check Proof');
    if(row.proof.renderer==='cpu'&&!proofFallback){
     assert.ok(exportFallback&&afterProof.length===afterExport.length
       &&row.proof.fallback_reason===row.export.fallback_reason,'CPU Proof must reuse the verified recovery or have its own rejection');
    }
    row.deliveryFallbacks=[exportFallback,proofFallback].filter(Boolean);
    await saveResponse(row.proof.url,target+'.proof.jpg');
    assert.equal(row.proof.renderer,row.export.renderer);
    // Check the same exact bytes after both photos and the independent
    // comparison. Do not build a formatted diff of two binary JPEGs.
    row.deliveryIdentity=fs.readFileSync(target).equals(fs.readFileSync(target+'.proof.jpg'));
   }
   rows.push(row);fs.writeFileSync(path.join(folder,'results.json'),JSON.stringify({folder,rows},null,2));
   console.log(JSON.stringify({photo:path.basename(photo),cpuFirstFrameMs:row.cpu.firstFrameMs,gpuFirstFrameMs:row.gpu.firstFrameMs,libraryMs:row.library.ms,delivery:row.export.renderer}));
  }
  console.log(execFileSync(python,[path.join(__dirname,'helpers/edge_colour_raw_compare.py'),path.join(folder,'results.json')],{encoding:'utf8',maxBuffer:1<<24}));
  if(pixelCleanup){
   // Real UI event path: drag and release update a draft until Apply.
   await page.evaluate(()=>activateWorkflowTab('grade'));
   if(await page.locator('#raw-settings-toggle').getAttribute('aria-expanded')!=='true')
    await page.locator('#raw-settings-toggle').click();
   assert.equal(await page.locator('#raw-speck-threshold').isVisible(),true);
   const inputOnly=await page.evaluate(()=>{
    window.__speckFetch=window.fetch;window.__speckRequests=0;
    window.fetch=(url,options)=>{if(String(url).endsWith('/api/import-jobs')&&options?.method==='POST')__speckRequests++;return __speckFetch(url,options);};
    for(const value of ['2.6','2.8','3.0']){els.rawSpeckThreshold.value=value;els.rawSpeckThreshold.dispatchEvent(new Event('input',{bubbles:true}));}
    return {requests:__speckRequests,readout:els.rawSpeckThresholdValue.textContent};
   });
   assert.deepEqual(inputOnly,{requests:0,readout:'×3.0'});
   await page.locator('#raw-speck-threshold').dispatchEvent('change');
   assert.equal(await page.locator('#apply-raw-settings').getAttribute('aria-pressed'),'false');
   await page.locator('#raw-even-out-specks').uncheck();
   assert.equal(await page.locator('#raw-speck-threshold').isVisible(),false);
   assert.equal(await page.evaluate(()=>__speckRequests),0);
   await page.locator('#apply-raw-settings').click();
   await page.waitForFunction(()=>state.editDocument?.source.raw_import_settings.pixel_cleanup.speck_threshold===3
     && !state.editDocument.source.raw_import_settings.pixel_cleanup.even_out_specks && !els.applyRawSettings.disabled,null,{timeout:180000});
   assert.equal(await page.locator('#apply-raw-settings').getAttribute('aria-pressed'),'true');
   assert.equal(await page.evaluate(()=>__speckRequests),1);
   await page.evaluate(()=>{window.fetch=__speckFetch;delete window.__speckFetch;delete window.__speckRequests;});
   console.log('Pixel cleanup UI: draft changes and one combined source re-development passed.');
  }
  for(const row of rows){
   if(row.library.injected)console.log('Synthetic Library rejection, with exact recovery checks: '+path.basename(row.photo));
   else if(row.library.safetyFallback)safety.printFallback(row.library.safetyFallback);
   for(const note of row.deliveryFallbacks)safety.printFallback(note);
  }
  console.log('Results: '+folder);
  assert.deepEqual(rows.filter(row=>!row.deliveryIdentity).map(row=>path.basename(row.photo)),[],
   'Proof and export must use the same encoded bytes');
  if(observer){
   assert.deepEqual(censusErrors,[],'Independent app memory census must succeed');
   for(const row of rows)assert.ok(row.library.memory.peak.totalBytes<=row.library.memory.ceilingBytes,
    path.basename(row.photo)+' exceeded the unchanged app setting during Library development');
  }
 }finally{
  if(observer){
   observer.kill();
   await closed;
   fs.writeFileSync(path.join(folder,'memory.jsonl'),samples.map(row=>JSON.stringify(row)).join('\n'));
  }
  reusePhoto.cleanup();await page.request.post(new URL('/api/delivery/preferences',process.env.HDR_FINISHER_URL).href,{data:{force_cpu:false}}).catch(()=>{});await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>reusePhoto.cleanup());
