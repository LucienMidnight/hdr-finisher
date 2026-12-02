// Shared colour selection on the real GPU against its CPU reference: whole frame,
// a halo tile (interior must match the frame), reduced scale, Global/Local equality,
// unsampled emptiness and preparation reuse. Runs in an isolated window.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {_electron}=require('playwright');
(async()=>{
 const root=path.resolve(__dirname,'..');
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'hdr-test-selection-'));
 let app;
 try {
  const fixturePath=path.join(profile,'fixture.json');
  require('node:child_process').execFileSync(require('../tools/lib/platform.cjs').pythonExecutable(),
    [path.join(root,'tools/hsl_selection_fixture.py'),fixturePath],{stdio:'inherit'});
  const fixture=JSON.parse(fs.readFileSync(fixturePath));
 app=await _electron.launch({executablePath:require('../desktop/node_modules/electron'),args:[path.join(root,'tools/hsl-prototype/electron-main.cjs')],env:{...process.env,HDR_FINISHER_USER_DATA_DIR:profile,HSL_PROTOTYPE_TEST:'1'}});
  const page=await app.firstWindow();await page.waitForFunction(()=>window.hslPrototype?.ready);
  await page.addScriptTag({content:fs.readFileSync(path.join(root,'frontend/hsl-selection-gpu.js'),'utf8')});
  const report=await page.evaluate(async f=>{
   const adapter=await navigator.gpu.requestAdapter();if(!adapter)throw Error('No GPU adapter');
   const device=await adapter.requestDevice();const errors=[];device.addEventListener('uncapturederror',e=>errors.push(e.error.message));
   const engine=await new HDRHslSelectionGpu(device).initialize();
   const all=new Float32Array(f.width*f.height*4);f.fields.flat().forEach((v,i)=>all.set(v,i*4));
   function seed(c) {
    const cell=HDRHslSelectionGpu.geometry(c.scale).cell;
    const ox=Math.floor(c.x/cell), oy=Math.floor(c.y/cell);
    const cw=Math.ceil((c.x+c.width)/cell)-ox, ch=Math.ceil((c.y+c.height)/cell)-oy;
    const raw=new Float64Array(cw*ch*2), counts=new Uint32Array(cw*ch), guide=new Float32Array(c.width*c.height);
    for (let y=0;y<c.height;y++) for (let x=0;x<c.width;x++) {
     const at=((y+c.y)*f.width+x+c.x)*4;
     const k=(Math.floor((y+c.y)/cell)-oy)*cw+Math.floor((x+c.x)/cell)-ox;
     raw[k*2]+=all[at]; raw[k*2+1]+=all[at+1]; counts[k]++;
     guide[y*c.width+x]=all[at+2];
    }
    const chroma=Float32Array.from(raw,(v,k)=>v/counts[k>>1]);
    device.queue.writeTexture({texture:engine.textures.guide},guide,{bytesPerRow:c.width*4},[c.width,c.height]);
    device.queue.writeTexture({texture:engine.textures.coarse},chroma,{bytesPerRow:cw*8},[cw,ch]);
   }
   let alphaMatches = false;
   async function run(c,channels,{prepareKey=null,selectKey=null}={}){
    const encoder=device.createCommandEncoder();
    engine.ensure(c.width,c.height,channels.length,HDRHslSelectionGpu.geometry(c.scale).cell);
    if(!engine.isPrepared(prepareKey)) seed(c);
    const token=engine.encode(encoder,{width:c.width,height:c.height,originX:c.x,originY:c.y,scale:c.scale,channels,prepareKey,selectKey}),layers=token.layers;
    const row=Math.ceil(c.width*4/256)*256;
    const read=device.createBuffer({size:row*c.height*layers,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    encoder.copyTextureToBuffer({texture:engine.textures.output},{buffer:read,bytesPerRow:row,rowsPerImage:c.height},{width:c.width,height:c.height,depthOrArrayLayers:layers});
    const capture = c.name === 'edge-0-64-50-scale-1';
    let alpha, atlas;
    if(capture){
     const rect={x:153,y:52,width:60,height:20}, width=30, height=10, size=4*width*height;
     atlas={rect,width,height,step:2,buffer:device.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC})};
     alpha=device.createBuffer({size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
     const origin={x:0,y:0};
     const issued = engine.captureOverlay(encoder,atlas,{...origin,width:184,height:c.height},origin,1,.75)
       + engine.captureOverlay(encoder,atlas,{x:184,y:0,width:c.width-184,height:c.height},origin,1,.75);
     if(issued!==width*height)throw Error('Coverage crops do not partition the sampled viewport');
     encoder.copyBufferToBuffer(atlas.buffer,0,alpha,0,size);
    }
    device.queue.submit([encoder.finish()]);engine.commit(token);engine.dropRetired();await read.mapAsync(GPUMapMode.READ);
    const v=new Float32Array(read.getMappedRange().slice(0));read.unmap();read.destroy();
    const at = (lane,x,y)=>v[(lane*c.height+y)*row/4+x];
    if(capture){
     await alpha.mapAsync(GPUMapMode.READ);
     alphaMatches=new Uint32Array(alpha.getMappedRange()).every((a,i)=>
       a===Math.round(at(1,atlas.rect.x+i%atlas.width*atlas.step,atlas.rect.y+Math.floor(i/atlas.width)*atlas.step)*.75*115));
     alpha.destroy();atlas.buffer.destroy();
    }
    return at;
   }
   const result={cases:{},errors,tileSeamMax:0}; let whole=null,wholeCase=null;
   for(const c of f.cases){
    const at=await run(c,c.channels||f.channels),diff=[];
    if (c.name === 'edge-0-64-50-scale-1') result.featheredNeutral = at(0, 180, 64);
    const [ix,iy,iw,ih]=c.interior||[0,0,c.width,c.height];
    for(let lane=0;lane<2;lane++)for(let y=iy;y<iy+ih;y++)for(let x=ix;x<ix+iw;x++){
     const g=at(lane,x,y);if(!Number.isFinite(g))throw Error('Non-finite coverage');diff.push(Math.abs(g-c.weights[lane][y][x]));
    }
    if(c.interior && whole && wholeCase.scale===c.scale && c.channels){
     for(let lane=0;lane<2;lane++)for(let y=iy;y<iy+ih;y++)for(let x=ix;x<ix+iw;x++)
      result.tileSeamMax=Math.max(result.tileSeamMax,Math.abs(at(lane,x,y)-whole(lane,x+c.x,y+c.y)));
    }
    if(!c.interior){whole=at;wholeCase=c;}
    diff.sort((a,b)=>a-b);
    result.cases[c.name]={mean:diff.reduce((a,b)=>a+b,0)/diff.length,p99:diff[Math.floor(diff.length*.99)],max:diff.at(-1)};
   }
   // Local adapter: equal settings give identical coverage (same lane maths).
   const full=f.cases[0];
   const global=await run(full,[f.channels[0]]);
   const local=await run(full,[{ranges:[{center:109,width:15,feather:21,subtract:false}],floor:.02}]);
   let equal=true;for(let y=0;y<full.height;y++)for(let x=0;x<full.width;x++)if(global(0,x,y)!==local(0,x,y))equal=false;
   result.equalGlobalLocal=equal;
   // Preparation reuse: range edits keep the prepared serial; a new key rebuilds.
   await run(full,f.channels,{prepareKey:'above:1',selectKey:'a'});const serial=engine.serial;
   const t0=performance.now();await run(full,[{ranges:[{center:109,width:24,feather:41}],floor:.04}],{prepareKey:'above:1',selectKey:'b'});
   result.rangeEditMs=performance.now()-t0;result.reused=engine.serial===serial;
   const t1=performance.now();await run(full,[{...f.channels[0],edge:8,edge_feather:16,edge_detail:100}],{prepareKey:'above:1',selectKey:'edges'});
   result.edgeEditMs=performance.now()-t1;result.edgesReused=engine.serial===serial;
   await run(full,f.channels,{prepareKey:'above:2',selectKey:'b'});result.invalidated=engine.serial!==serial;
   // Compare offset, banded output to the same monolithic GPU selection,
   // including coverage on both sides of a band join and Show selection.
   const feathered = f.cases.find(c => c.name === 'edge-0-64-50-scale-0.5');
   const source = {x:0,y:0,width:f.width,height:f.height};
   const rect = {x:17,y:6,width:f.width-28,height:f.height-11};
   result.banded = [];
   for(const channels of [feathered.channels.slice(0,1), feathered.channels, [...feathered.channels, ...feathered.channels, feathered.channels[0]]]){
    const expected = await run(feathered,channels);
    const geo = HDRHslSelectionGpu.geometry(feathered.scale,channels[0]);
    const plan = HDRHslSelectionGpu.planCoverage(rect,source,{reach:geo.reach,alignment:1,cell:geo.cell,
     width:233,height:f.height,channels:channels.length,limit:8e6,maxDimension:device.limits.maxTextureDimension2D});
    if(!plan || plan.bands.length<2)throw Error('Expected a band join');
    const {capacity,format}=plan, size=[rect.width,rect.height,capacity.layers];
    const texture=device.createTexture({size,format,usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|
      GPUTextureUsage.COPY_SRC});
    const coverage={rect,texture,view:texture.createView({dimension:'2d-array'})};
    for(const band of plan.bands){
     const {read}=band;
     const encoder=device.createCommandEncoder();
     engine.ensure(capacity.width,capacity.height,capacity.layers,geo.cell);
     seed({...read,scale:feathered.scale});
     engine.encode(encoder,{width:read.width,height:read.height,originX:read.x,originY:read.y,scale:feathered.scale,channels});
     engine.copyCoverage(encoder,coverage,band);
     device.queue.submit([encoder.finish()]);engine.dropRetired();
    }
    const row=Math.ceil(rect.width*4/256)*256;
    const out=device.createBuffer({size:row*rect.height*capacity.layers,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    const overlaySize=rect.width*rect.height*4;
    const overlay=device.createBuffer({size:overlaySize,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
    const overlayRead=device.createBuffer({size:overlaySize,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    const encoder=device.createCommandEncoder();
    encoder.copyTextureToBuffer({texture},{buffer:out,bytesPerRow:row,rowsPerImage:rect.height},size);
    engine.captureOverlay(encoder,{rect,width:rect.width,height:rect.height,step:1,buffer:overlay},rect,rect,channels.length-1,.73,coverage.view);
    encoder.copyBufferToBuffer(overlay,0,overlayRead,0,overlaySize);
    device.queue.submit([encoder.finish()]);engine.dropRetired();
    await Promise.all([out.mapAsync(GPUMapMode.READ),overlayRead.mapAsync(GPUMapMode.READ)]);
    const pixels=new Float32Array(out.getMappedRange()),alpha=new Uint32Array(overlayRead.getMappedRange());
    let max=0, sameOverlay=true;
    for(let lane=0;lane<channels.length;lane++)for(let y=0;y<rect.height;y++)for(let x=0;x<rect.width;x++){
     const v=pixels[(lane*rect.height+y)*row/4+x];
     max=Math.max(max,Math.abs(v-expected(lane,x+rect.x,y+rect.y)));
     if(lane===channels.length-1 && alpha[y*rect.width+x]!==Math.round(v*.73*115))sameOverlay=false;
    }
    result.banded.push({format,bands:plan.bands.length,max,sameOverlay});
    [texture,out,overlay,overlayRead].forEach(resource=>resource.destroy());
   }
   result.alphaMatches = alphaMatches;
   engine.destroy();device.destroy();return result;
  },fixture);
  for(const [name,c] of Object.entries(report.cases)){
   assert.ok(c.mean<.0001&&c.p99<.002,`${name}: ${JSON.stringify(c)}`);
  }
  assert.ok(report.equalGlobalLocal,'Equal Global/Local settings produced different coverage');
  assert.ok(report.reused&&report.edgesReused&&report.invalidated,JSON.stringify(report));assert.deepEqual(report.errors,[]);
  assert.equal(fixture.tile_seam_max,0);assert.equal(report.tileSeamMax,0,'GPU tile joins');
  assert.ok(report.edgeEditMs<=report.rangeEditMs*1.2+10,'Edge edit exceeds proposed timing allowance');
  assert.ok(fixture.selected_mean>.8);assert.ok(fixture.noisy_std_after<fixture.noisy_std_before*.3);assert.ok(fixture.fringe_mean>.8);assert.ok(fixture.neutral_mean<.001);
  assert.ok(report.featheredNeutral > .15, 'Feather must extend into the neutral patch');
  assert.ok(report.alphaMatches, 'Show selection must sample exactly the coverage the renderer applies');
  for (const c of report.banded) {
   assert.ok(c.max === 0 && c.sameOverlay, JSON.stringify(c));
  }
  console.log('PASS shared selection GPU/CPU',JSON.stringify(report));
 }finally{try{await app?.close();}finally{fs.rmSync(profile,{recursive:true,force:true});}}
})().catch(e=>{console.error(e);process.exitCode=1});
