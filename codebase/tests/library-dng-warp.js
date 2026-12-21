/* Focused DNG Library route: real finished pixels, geometry and matched mixed folders. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),folder=path.join(root,'output/library-dng-warp',String(Date.now()));fs.mkdirSync(folder,{recursive:true});
const photoRoot=path.join(require('./helpers/photos-root.cjs').photosRoot(),'HDR Test Images');
const runs=[];
const repeats=process.argv.includes('--measure')?3:1;
const selected=process.argv.find(arg=>arg.startsWith('--sample='))?.slice(9);
const source=process.argv.find(arg=>arg.startsWith('--source='))?.slice(9);
const modes=process.argv.includes('--baseline')?['baseline']:process.argv.includes('--gpu-only')?['gpu']:null;
const samples=process.argv.includes('--geometry-only')?[]:selected?[selected]:['DJI_0071-2.DNG','DSC04375_DxO-optical-corr-only.dng','Leica-X2-L1021324.DNG'];
for(const sample of samples)for(let repeat=0;repeat<repeats;repeat++)for(const mode of (modes||(repeat%2?['gpu','cpu']:['cpu','gpu']))){
 const dir=path.join(folder,`${sample}-${repeat}-${mode}`);fs.mkdirSync(dir);
 for(const [name,src] of [[sample,source||path.join(photoRoot,sample)],['small.png',path.join(root,'tests/fixtures/library_photo.png')]])fs.copyFileSync(src,path.join(dir,name));
 runs.push({dir,mode,repeat,sample});
}
(async()=>{const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-webgpu']});let page;try{
 page=await browser.newPage({viewport:{width:2560,height:1440}});await page.addInitScript(() => localStorage.setItem("hdr-finisher:library-show-all-files", "true"));await page.goto(process.env.HDR_FINISHER_URL);await page.evaluate(()=>activateWorkflowTab('import'));
 const frame=page.frameLocator('#library-frame'),button=frame.locator('#hdr-button');
 await button.click();const clicked=await button.getAttribute('aria-pressed');await page.keyboard.press('h');
 assert.notEqual(await button.getAttribute('aria-pressed'),clicked);
 assert.equal(await button.evaluate(b=>b.matches(':focus-visible')),false,'H must not leave an extra focus ring');
 await page.keyboard.down('h');const held=await button.getAttribute('aria-pressed');await page.keyboard.down('h');assert.equal(await button.getAttribute('aria-pressed'),held);await page.keyboard.up('h');
 await page.keyboard.press('Tab');await button.focus();assert.equal(await button.evaluate(b=>b.matches(':focus-visible')),true,'normal keyboard focus remains visible');await button.evaluate(b=>b.blur());
 console.log('H shortcut matches click; keyboard focus retained');
 const probes=JSON.parse(execFileSync(require('../tools/lib/platform.cjs').pythonExecutable(),[path.join(root,'tests/helpers/library_dng_geometry.py')],{cwd:root,encoding:'utf8',maxBuffer:1<<26}));
 const geometry=await page.locator('#library-frame').evaluate(async(element,probes)=>{
  const w=element.contentWindow;let worst=0;
  for(const probe of probes){
   if(probe.expected_binary)probe.expected=probe.expected_binary.map(value=>new Float32Array(Uint8Array.from(w.atob(value),c=>c.charCodeAt(0)).buffer));
   const data=Uint8Array.from(w.atob(probe.input),c=>c.charCodeAt(0));if(probe.meta.dng_support)probe.meta.dng_support=new Float32Array(probe.meta.dng_support);
   if(probe.reference_samples)probe.meta.sdr_reference.samples=Uint8Array.from(w.atob(probe.reference_samples),c=>c.charCodeAt(0));
   const result=await w.HDRLibraryRGB.develop({mosaic:data,meta:probe.meta,edges:[100000]});
   if(probe.adaptive){
    const edges=[160,640];
    const full=await w.HDRLibraryRGB.develop({mosaic:data,meta:probe.meta,edges:[...edges,100000]});
    const strips=await w.HDRLibraryRGB.develop({mosaic:data,meta:probe.meta,edges});
    if(full.dng_banded||!strips.dng_banded)throw Error("Missing DNG reduction route");
    const identical=(a,b)=>{
     const x=new Uint32Array(a),y=new Uint32Array(b);
     if(x.length!==y.length||x.some((v,i)=>v!==y[i]))throw Error("DNG reduction changed samples");
    };
    for(const edge of edges)for(let c=0;c<3;c++)identical(full.reduced[edge].planes[c],strips.reduced[edge].planes[c]);
    identical(full.samples.buffer,strips.samples.buffer);
    if(JSON.stringify(full.peaks)!==JSON.stringify(strips.peaks))throw Error("DNG strip peaks changed");
   }
   if(probe.adaptive&&result.dng_tiles<=3)throw Error('Synthetic fixture did not exercise adaptive splits');
   for(let c=0;c<probe.expected.length;c++){const actual=new Float32Array(result.reduced[100000].planes[c]);
    for(let i=0;i<actual.length;i++)worst=Math.max(worst,Math.abs(actual[i]-probe.expected[c][i]));}
   const st=probe.meta.sample_stride,sw=Math.ceil(probe.meta.width/st);
   for(let y=0;y<probe.meta.height;y+=st)for(let x=0;x<probe.meta.width;x+=st){
    const i=y*probe.meta.width+x,v=probe.expected.slice(0,3).map(p=>p[i]);
    const luma=v[0]*.2722287+v[1]*.6740818+v[2]*.0536895;
    const bt=probe.meta.acescg_to_bt2020.map(row=>row.reduce((s,k,c)=>s+k*v[c],0));
    const wanted=[Math.max(0,luma),Math.max(0,...v),Math.max(0,...bt)];
    for(let c=0;c<3;c++)worst=Math.max(worst,Math.abs(result.samples[(y/st*sw+x/st)*3+c]-wanted[c]));
   }
  }
  if(worst>=.0001)throw Error('Synthetic warp/edge error exceeds 0.0001: '+worst);
  const probe=probes.find(p=>p.meta.dng_gain_maps?.length),data=Uint8Array.from(w.atob(probe.input),c=>c.charCodeAt(0));
  let submissions=0,cancelled=false;
  try{await w.HDRLibraryRGB.develop({mosaic:data,meta:probe.meta,edges:[100000],beforeSubmit:async()=>{if(++submissions===4)throw Error('test cancellation');}});}catch(error){cancelled=error.message==='test cancellation';}
  if(!cancelled)throw Error('DNG work did not respect a submission cancellation');
  let bounded=false;try{await w.HDRLibraryRGB.develop({mosaic:data,meta:probe.meta,memoryBudget:64});}catch(error){bounded=error.message.includes('budget');}
  if(!bounded)throw Error('DNG work exceeded its reservation');
  const {device}=await w.HDRLibraryGpuRaw.shared.gpu(),create=device.createBuffer.bind(device);let allocations=0,failed=false;
  device.createBuffer=descriptor=>{if(++allocations===5)throw Error('injected GPU allocation failure');return create(descriptor);};
  try{await w.HDRLibraryRGB.develop({mosaic:data,meta:probe.meta,edges:[100000]});}catch(error){failed=error.message==='injected GPU allocation failure';}finally{device.createBuffer=create;}
  if(!failed)throw Error('DNG allocation failure was hidden');
  await w.HDRLibraryRGB.develop({mosaic:data,meta:probe.meta,edges:[100000]});
  return {cases:probes.length,worst,cancellation:cancelled,budget:bounded,allocationFailure:failed};
 },probes);console.log('Geometry',JSON.stringify(geometry));
 const rows=[];
 for(const run of runs){
  console.log('Starting',run.mode,run.repeat);
  await page.request.post(new URL('/api/delivery/preferences',process.env.HDR_FINISHER_URL).href,{data:{force_cpu:run.mode==='cpu'}});
  const result=await page.locator('#library-frame').evaluate(async(element,{run,photo})=>{
   const w=element.contentWindow;if(run.mode==='cpu')w.localStorage.setItem('library-gpu-raw','off');else w.localStorage.removeItem('library-gpu-raw');
   const fetch=w.fetch.bind(w),seen=[],leases=[];w.fetch=async(...args)=>{const response=await fetch(...args);if(String(args[0]).includes('/raw-budget/')&&args[1]?.method==='POST'){const value=await response.clone().json();if(!leases.some(lease=>lease.requested===JSON.parse(args[1].body).bytes))leases.push({requested:JSON.parse(args[1].body).bytes,...value});}if(String(args[0]).includes('/live-scene')&&response.status===204)seen.push(response.headers.get('X-Library-Fallback'));return response;};
   let first=null,finished=null,meta,large,developMs;
   const activity=w.document.querySelector('#library-activity');
   if(activity.hidden)w.document.querySelector('#index-status').click();
   const normalized=p=>p.replaceAll('\\','/');
   const sourcePath=normalized(photo);
   const ticks={grid:0,develop:0},named={grid:0,develop:0};
   let phase='grid';
   // An unedited DNG with a usable camera picture can fill the grid without
   // developing. Watch the same photo from folder open through explicit Develop.
   const interval=w.setInterval(()=>{
    if(!w.HDRLibraryScenes.snapshot().sources.jobs.some(j=>normalized(j.path)===sourcePath&&j.state==='running'))return;
    ticks[phase]++;
    if(!activity.hidden&&[...activity.querySelectorAll('p')].some(line=>line.textContent.includes(run.sample)))named[phase]++;
   },25);
   const begun=performance.now();
   try{
    await w.HDRLibrary.browse(run.dir);
    while(performance.now()-begun<240000){
     const canvases=[...w.document.querySelectorAll('#grid-space .library-cell canvas[data-picture-key]')].filter(c=>!c.hidden);
     const pictures=[...w.document.querySelectorAll('#grid-space .library-cell img')].filter(i=>!i.hidden&&i.src);
     if(first===null&&(canvases.length||pictures.length))first=performance.now()-begun;
     if(canvases.length===2){finished=performance.now()-begun;break;}
     await new Promise(r=>setTimeout(r,25));
    }
    if(finished===null)throw Error('Mixed folder did not finish: '+seen.join(';')+' cells='+JSON.stringify([...w.document.querySelectorAll('#grid-space .library-cell')].map(c=>({text:c.textContent.trim().slice(0,80),canvases:[...c.querySelectorAll('canvas')].map(k=>({hidden:k.hidden,key:k.dataset.pictureKey||'',rendition:k.dataset.rendition||''})),classes:c.className})))+' status='+w.document.querySelector('#library-status')?.textContent+' activity='+activity.textContent.slice(0,300));
    phase='develop';
    const requested=performance.now();
    meta=await w.HDRLibraryScenes.load(photo,640,undefined,10,null,{develop:true});
    developMs=performance.now()-requested;
    if(meta.renderer!==(run.mode==='baseline'?'cpu':run.mode))throw Error('Wrong DNG route: '+JSON.stringify({renderer:meta.renderer,seen}));
    large=await w.HDRLibraryScenes.load(photo,2560,undefined,10,null,{develop:true});
   }finally{w.clearInterval(interval);w.fetch=fetch;}
   // Cache checks, drawing and a finished photo's held Activity line do not
   // count on their own. The Library must paint the name and keep ticking
   // while the matching source job is running.
   if(Math.max(named.grid,named.develop)<3){
    throw Error('No responsive named Activity while DNG source ran: '+JSON.stringify({sample:run.sample,ticks,named}));
   }
   const gpu=await w.HDRLibraryPictures.initialize(),render=gpu.renderTo,lanes={};let captured;
   gpu.renderTo=async function(canvas,...args){const value=await render.call(this,canvas,...args);captured=await this.analyzeScope(canvas,{width:args[9].width,height:args[9].height,tier:'picture',raw:true});return value;};
   try{for(const lane of ['hdr','sdr']){const canvas=w.document.createElement('canvas');w.document.body.append(canvas);await w.HDRLibraryPictures.show(meta,canvas,new w.AbortController().signal,()=>true,lane==='hdr');const bytes=new Uint8Array(captured.halves.buffer);let binary='';for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));lanes[lane]=w.btoa(binary);canvas.remove();}}
   finally{gpu.renderTo=render;}
   return {photo,meta,large,lanes,leases,firstMs:first,finishedMs:finished,developMs,ticks,named};
  },{run,photo:path.join(run.dir,run.sample)});
  rows.push({...run,...result});fs.writeFileSync(path.join(folder,'results.json'),JSON.stringify({rows}));console.log(JSON.stringify({...run,firstMs:result.firstMs,finishedMs:result.finishedMs,developMs:result.developMs,ticks:result.ticks,named:result.named,stages:result.meta.source_timings_ms}));
 }
 const file=path.join(folder,'results.json');fs.writeFileSync(file,JSON.stringify({rows}));
 console.log('Evidence:',file);
 if(!rows.length||modes)return;
 const report=execFileSync(require('../tools/lib/platform.cjs').pythonExecutable(),[path.join(root,'tests/helpers/library_dng_compare.py'),file],{cwd:root,encoding:'utf8',timeout:300000,maxBuffer:1<<26});console.log(report);
}finally{if(page)await page.request.post(new URL('/api/delivery/preferences',process.env.HDR_FINISHER_URL).href,{data:{force_cpu:false}}).catch(()=>{});await browser.close();fs.rmSync(folder,{recursive:true,force:true,maxRetries:10,retryDelay:100});}})().catch(error=>{console.error(error);process.exitCode=1;});
