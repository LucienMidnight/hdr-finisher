const assert=require('node:assert/strict');
const {chromium}=require('playwright'),fs=require('fs'),path=require('path');
const {photosPath}=require('./helpers/photos-root.cjs');
const out=path.resolve('output/hsl-smooth');fs.mkdirSync(out,{recursive:true});
const tag=process.argv.includes('--before')?'before':'after';
const dragOnly=process.argv.includes('--drag-only');
const rapid=process.argv.includes('--rapid');
(async()=>{const browser=await chromium.launch(),page=await browser.newPage();
try{
await page.addInitScript(() => localStorage.setItem('hdr-finisher:library-show-all-files','true'));
await page.goto(process.env.HDR_FINISHER_URL||'http://127.0.0.1:8765');
await page.waitForFunction(()=>state.gpuPreview?.available,null,{timeout:30000});
const photo=dragOnly?photosPath('D:/Photos/HDR Test Images/DSC05622.ARW'):
 require('./helpers/reuse-test-photo.cjs')(photosPath('D:/Photos/HDR Test Images/IMG_0114.CR2'),path.join(out,'IMG_0114.CR2'));
await page.evaluate(async photo=>{
 state.appPreferences.gradeAutosave=false;
 const grant=await desktop.grantSourcePath(photo);
 const created=await projectIo.createImportJob(fetch,{grant:grant.grant});let job=created.payload;if(!created.response.ok)throw Error(JSON.stringify(job));
 while(!['ready','error','cancelled'].includes(job.state)){await new Promise(r=>setTimeout(r,150));job=(await projectIo.pollImportJob(fetch,job.job_id)).payload;}
 if(job.state!=='ready')throw Error(JSON.stringify(job));
 await activateDesktopSession((await projectIo.fetchSession(fetch,job.session_id)).payload.session,'');activateWorkflowTab('grade');
},photo);
await page.waitForFunction(()=>state.acceptedPresentation?.exact&&viewerState().status==='ready',null,{timeout:180000});
await page.evaluate(()=>{document.querySelector('[data-group="hsl"]').classList.remove('collapsed');hslUI.panels[0].channel='yellow';renderHslPanels();});
const samples=await page.evaluate(()=>[document.querySelector('[data-group="hsl"] .group-toggle'),document.getElementById('hdr-exposure'),document.getElementById('app-menu-button')].filter(Boolean).map(element=>{const box=element.getBoundingClientRect();return{x:Math.floor(box.left+box.width/2),y:Math.floor(box.top+box.height/2)};}).filter(point=>point.x>=0&&point.y>=0&&point.x<innerWidth&&point.y<innerHeight));
assert.ok(samples.length>=2,'Visible interface probes outside the photo');
const sample=()=>Promise.all(samples.map(p=>page.screenshot({clip:{...p,width:1,height:1}})));
const show=()=>page.evaluate(async()=>{const ui=hslUI.panels[0];ui.host.querySelector('[data-hsl-selection]').setAttribute('aria-pressed','true');await hslSelection(ui);});
const overlayReady=()=>page.waitForFunction(()=>{
 const image=document.getElementById('hsl-selection-overlay');if(!image?.width)return false;
 const region=image.hslRegion,visible=typeof hslVisibleRect==='function'?hslVisibleRect():null;
 return !region||!visible||region.x<=visible.x&&region.y<=visible.y&&region.x+region.width>=visible.x+visible.width&&region.y+region.height>=visible.y+visible.height;
},null,{timeout:120000});
if(dragOnly){
 let cpuRequests=0;
 const checkFeather=async(active,value=48)=>{
  await show();
  const result=await page.evaluate(async value=>{
   const ui=hslUI.panels[0],canvas=()=>document.getElementById('hsl-selection-overlay');
   const alpha=()=>{
    const c=canvas();
    return c.getContext('2d').getImageData(0,0,c.width,c.height).data.filter((_,i)=>i%4===3);
   };
   const waitForMask=async()=>{
    const end=performance.now()+15000;
    while(!canvas()?.hslNativeKey||canvas().hslNativeKey!==hslGlobalSelectionKey(ui)){
     if(performance.now()>end)throw Error('No live GPU mask '+JSON.stringify({
      feather:hslChannel(ui).recipe.edge_feather,held:ui.gesture,zoom:state.zoomPercent,
      maskEdge:canvas()?.hslNativeEdge,edge:state.acceptedPresentation?.processedLongEdge,
      target:requiredProcessingLongEdge(),ready:viewerState().status,refusal:state.lastGpuDraftRefusal?.reason}));
     await new Promise(requestAnimationFrame);
    }
   };
   await waitForMask();
   const original=alpha();
   hslBegin(ui);
   hslChannel(ui).recipe.edge_feather=value;
   hslPreview(ui,true);
   await waitForMask();
   const held=alpha(),edge=canvas().hslNativeEdge;
   hslEnd(ui);
   await syncGlobalEditState();
   await state.editCommandQueue;
   await hslSelection(ui,{force:true});
   await waitForMask();
   const settled=alpha();
   return {value,edge,changed:held.some((v,i)=>v!==original[i]),settledEdge:canvas().hslNativeEdge,selected:held.some(v=>v>0),
    equal:held.length===settled.length&&held.every((v,i)=>v===settled[i])};
  },value);
  console.log('Feather held and released',active,result);
  assert.ok(result.selected&&result.equal&&result.changed,JSON.stringify(result));
 };
 if(tag==='after')await checkFeather(false);
 page.on('request',request=>{if(request.url().endsWith('/hsl-sample')){cpuRequests++;console.log('CPU selection',request.postData()?.slice(-360));}});
 await page.evaluate(async()=>{
  const ui=hslUI.panels[0], adjustments=structuredClone(state.adjustments);
  const recipe=adjustments.hdr.hsl.channels.find(c=>c.id===ui.channel).recipe;
  recipe.ranges[0].width=125;
  recipe.saturation=30;recipe.edge_feather=0;
  if(!await queueEditCommand('set_global_adjustments',{adjustments}))throw Error('HSL recipe rejected');
 });
 await page.waitForFunction(()=>state.acceptedPresentation?.exact&&!state.gpuDraftInFlight);
 await show();
 await page.waitForFunction(()=>document.getElementById('hsl-selection-overlay')?.hslNativeKey);
 cpuRequests=0;
 if(tag==='after')await checkFeather(true);
 const result=await page.evaluate(async rapid=>{
  const id='hsl-selection-overlay', overlay=document.getElementById(id), ui=hslUI.panels[0];
  const snapshot=document.createElement('canvas');
  snapshot.width=overlay.width;snapshot.height=overlay.height;
  const snapshotCtx=snapshot.getContext('2d',{willReadFrequently:true});
  snapshotCtx.drawImage(overlay,0,0);
  const alpha=snapshotCtx.getImageData(0,0,overlay.width,overlay.height).data;
  const pixel=alpha.findIndex((v,i)=>i%4===3&&v>=16)>>2;
  if(pixel<0)throw Error('The initial selection is empty');
  const x=pixel%overlay.width,y=Math.floor(pixel/overlay.width);
  snapshot.width=1;snapshot.height=1;
  let running=true,frames=0,empty=0,replaced=0,last=overlay,lastKey=overlay.hslNativeKey;
  const updates=[],start=performance.now();
  const watch=now=>{
   if(!running)return;
   frames++;
   const surface=document.getElementById(id);
   if(surface!==last)replaced++;
   if(surface&&(surface!==last||surface.hslNativeKey!==lastKey)){
    updates.push(now);
    lastKey=surface.hslNativeKey;
   }
   last=surface;
   snapshotCtx.clearRect(0,0,1,1);
   if(surface?.getBoundingClientRect().width) snapshotCtx.drawImage(surface,x,y,1,1,0,0,1,1);
   if(!snapshotCtx.getImageData(0,0,1,1).data[3])empty++;
   requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
  try{
   hslBegin(ui);
   for(let i=0;i<(rapid?120:24);i++){
    if(rapid)hslChannel(ui).recipe.edge_feather=48-i*.25;
    else hslChannel(ui).recipe.ranges[0].width=125+i;
    hslPreview(ui,true);
    if(rapid)await new Promise(requestAnimationFrame);
    else await new Promise(resolve=>setTimeout(resolve,80));
   }
  }finally{running=false;hslEnd(ui);}
  const intervals=updates.slice(1).map((now,i)=>now-updates[i]).sort((a,b)=>a-b);
  return {frames,empty,replaced,paints:updates.length,fps:updates.length*1000/(performance.now()-start),
   medianMs:intervals.length?intervals[Math.floor(intervals.length/2)]:null};
 },rapid);
 assert.ok(result.frames>10,JSON.stringify(result));
 if(tag==='after'){
  assert.ok(result.paints>1,JSON.stringify(result));
  assert.equal(result.empty,0,JSON.stringify(result));
  assert.equal(result.replaced,0,JSON.stringify(result));
  assert.equal(cpuRequests,0,'Active global drag did not request CPU masks');
 }
 console.log(`PASS Show Selection ${tag}`,JSON.stringify({...result,cpuRequests}));
 if(tag==='after'){
  if(!rapid)await page.waitForFunction(()=>{
   const ui=hslUI.panels[0],c=document.getElementById('hsl-selection-overlay');
   return state.acceptedPresentation?.exact&&previewIdleNow()&&c?.hslNativeKey===hslGlobalSelectionKey(ui);
  },null,{timeout:30000});
  assert.equal(cpuRequests,0,'Final Fit mask should come from the same GPU source');
  await page.evaluate(()=>setCustomZoom(100));
  // The readout changes before the Fit canvas is replaced. A held mask
  // at 100% must start on the requested viewport, not an exact Fit frame.
  await page.waitForFunction(()=>{
   const frame=state.acceptedPresentation;
   return state.zoomPercent===100&&!pendingCustomZoom()&&!state.zoomRefinementTimer&&!state.zoomRefinementInFlight
    &&frame?.exact&&frame.processedLongEdge===requiredProcessingLongEdge()
    &&presentationCoversView(state.currentView,frame)&&previewIdleNow();
  },null,{timeout:120000});
  await checkFeather(true,16);
  assert.equal(cpuRequests,0,'Zoomed Feather should use the same native readout');
 }
 return;
}
const alignment=()=>page.evaluate(()=>{const image=document.getElementById('hsl-selection-overlay'),a=activePreviewElement().getBoundingClientRect(),b=image.getBoundingClientRect(),region=image.hslRegion||{x:0,y:0,width:1,height:1};return[Math.abs(a.left+region.x*a.width-b.left),Math.abs(a.top+region.y*a.height-b.top),Math.abs(region.width*a.width-b.width),Math.abs(region.height*a.height-b.height)];});
for(const zoom of [113,'fit',100,75,125,'fit']){
 await page.evaluate(zoom=>{if(zoom==='fit')setZoomMode('fit');else setCustomZoom(zoom);},zoom);
 await page.waitForFunction(()=>state.acceptedPresentation?.exact&&viewerState().status==='ready',null,{timeout:120000});
 if(!await page.locator('#hsl-selection-overlay').count())await show();
 await overlayReady();
 await page.evaluate(()=>document.getElementById('hsl-selection-overlay').style.visibility='hidden');const off=await sample();
 await page.evaluate(()=>document.getElementById('hsl-selection-overlay').style.visibility='');
 await page.waitForFunction(()=>document.getElementById('hsl-selection-overlay')?.width>0,null,{timeout:120000});
 if(tag==='after')assert.deepEqual(await sample(),off,'Panels, toolbar and scopes are unchanged');
 await page.screenshot({path:path.join(out,`${tag}-overlay-${zoom}.png`)});
 if(tag==='after'){
  const boxes=await alignment();
  assert.ok(boxes.every(v=>v<1),'Overlay follows the photo');
 }
 console.log('OVERLAY',zoom,await page.evaluate(()=>{const r=e=>{const b=e.getBoundingClientRect();return{x:b.x,y:b.y,width:b.width,height:b.height}};return {photo:r(activePreviewElement()),overlay:r(document.getElementById('hsl-selection-overlay'))};}));
}
if(tag==='after'){
 await page.evaluate(()=>{setCustomZoom(100);els.dropzone.scrollLeft+=137;els.dropzone.scrollTop+=181;});
 await overlayReady();
 const pan=await alignment();assert.ok(pan.every(v=>v<1),'Active overlay follows pan');
 await page.evaluate(async()=>{await switchLane('sdr');setZoomMode('fit');});await show();
 await page.waitForFunction(()=>document.getElementById('hsl-selection-overlay')?.width>0);
 await page.screenshot({path:path.join(out,'after-sdr-fit.png')});
 await page.evaluate(async()=>{await switchLane('hdr');setZoomMode('fit');});await show();
 await page.locator('[data-group="hsl"] .group-toggle').click();assert.equal(await page.locator('#hsl-selection-overlay').count(),0,'Collapse clears selection');
 await page.locator('[data-group="hsl"] .group-toggle').click();await show();
 await page.locator('[data-group="hdr-tone"] .group-toggle').click();assert.equal(await page.locator('#hsl-selection-overlay').count(),0,'Another section clears selection');
 await show();await page.evaluate(()=>setGradeMode('local'));assert.equal(await page.locator('#hsl-selection-overlay').count(),0);
 await page.evaluate(()=>setGradeMode('global'));await show();
 await page.evaluate(async()=>{
  setGradeMode('local');await assignToolToPending('luminance_range');
  // A changed range makes this an authored mask rather than a pending row.
  selectedMaskLeaf().full_start_ev=-7;if(!await commitSelectedLocal({maskContent:true}))throw Error("Luma fixture commit failed");
  state.localShowMask=true;
 });
 assert.equal(await page.evaluate(()=>Boolean(gpuLumaMaskOverlayOptions())),true,'Authored Luma overlay is available in Grade');
 await page.evaluate(()=>activateWorkflowTab('proof'));
 assert.equal(await page.evaluate(()=>gpuLumaMaskOverlayOptions()),null,'Luma overlay cannot enter Proof');
 assert.equal(await page.evaluate(()=>state.localShowMask),false,'Leaving Grade switches the Local overlay off');
 await page.evaluate(()=>{activateWorkflowTab('grade');setGradeMode('global');});await show();
 for(const workflow of ['proof','export']){
  await page.evaluate(w=>activateWorkflowTab(w),workflow);assert.equal(await page.locator('#hsl-selection-overlay').count(),0,workflow+' clears selection');
  await page.evaluate(()=>activateWorkflowTab('grade'));await show();
 }
}
await page.evaluate(()=>activateWorkflowTab('import'));await page.waitForTimeout(1200);
const library=page.frames().find(f=>/\/library(?:\?|$)/.test(f.url()));
const grid=path.join(out,'grid');fs.mkdirSync(grid,{recursive:true});for(let i=0;i<30;i++)fs.copyFileSync(path.resolve('tests/fixtures/library_photo.png'),path.join(grid,`picture-${i}.png`));
await library.evaluate(folder=>HDRLibrary.browse(folder),grid);
await library.waitForFunction(()=>document.querySelectorAll('#grid-space canvas[data-picture-key],#grid-space canvas[data-stand-in="true"],#grid-space img[data-cpu-fallback="true"]').length>0,null,{timeout:90000});
await page.waitForTimeout(500);
await page.screenshot({path:path.join(out,`${tag}-library.png`)});
if(tag==='after'){
 assert.equal(await page.locator('#hsl-selection-overlay').count(),0,'Leaving Grade removes overlay');
 const points=await page.evaluate(()=>[{x:innerWidth*.45,y:innerHeight*.55},{x:innerWidth*.65,y:innerHeight*.55},{x:innerWidth*.8,y:innerHeight*.75}].map(point=>({x:Math.floor(point.x),y:Math.floor(point.y)})));
 const grab=()=>Promise.all(points.map(p=>page.screenshot({clip:{...p,width:1,height:1}})));
 const returned=await grab();await page.evaluate(()=>hslClearSelection());assert.deepEqual(await grab(),returned,'Grid pixels have no leftover selection');
 console.log('PASS: photo alignment, panel/scope pixels, collapse, section, mode and Library cleanup');
}
console.log('LIBRARY overlay count',await page.locator('#hsl-selection-overlay').count());
}catch(error){console.error(error);throw error;}finally{await browser.close();fs.rmSync(path.join(out,'grid'),{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1});
