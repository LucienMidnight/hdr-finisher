"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {execFileSync} = require("node:child_process");

const spots = [
  ["DSC05293.ARW",8000,"chair","Foreground chair",[640,4384,240,208]],
  ["DSC05293.ARW",8000,"table","Wood table",[3120,4624,272,224]],
  ["DSC05293.ARW",8000,"seat","Booth seat",[6048,3616,256,224]],
  ["DSC00786.ARW",12800,"body","Dark camera body",[3296,320,256,224]],
  ["DSC00786.ARW",12800,"s7","Blue S and metal 7",[4864,2264,416,248]],
  ["DSC00786.ARW",12800,"redT","Red T* and surround",[5320,200,512,512]],
  ["DSC00512.ARW",6400,"logo","Red ROG logo",[2336,1872,248,192]],
  ["DSC00786.ARW",12800,"body-wide","Dark camera body · wider shadow",[3008,192,640,384]],
];
const controls = [
  ["DSC05622.ARW",10000,"skin","Cheek",[3920,1576,320,240]],
  ["DSC04375.ARW",100,"clean","ISO 100",[3200,2200,320,240]],
  ["DSCF6495.RAF",3200,"xtrans","X-Trans dark area",[1600,1200,512,384]],
];
// Registered flat material at native scale. The chair includes the entire
// shadow Steve marked in the 200% Grade capture, not just its central tile.
const shadowCrops = {
  chair: [255,4347,425,280],
  seat: [5968,3536,432,304],
  body: [3176,288,432,304],
};
async function getRows(page, crop, variants) {
  await page.evaluate(({id,sourceRect,variants,margin = 228,fullCrop = false}) => {
    const receipt = {stage:"source",done:false};
    window.cleanGrainReviewReadback = receipt;
    const readback = (async () => {
      const renderer = state.gpuPreview;
      const doc = state.denoise.controls;
      const { controls, cache:{model,grain} } = renderer.denoiseSourceSelector;
      const { device } = renderer;
      const span = 512;
      const { width, height } = grain;
      const [left,top,w,h] = sourceRect;
      // The lettering fixtures span the ordinary tile boundaries. Read each
      // as one bounded tile, retaining the 16-pixel reconstruction phase.
      const x = fullCrop ? (left & ~15) : Math.floor((left + w/2)/span)*span;
      const y = fullCrop ? (top & ~15) : Math.floor((top + h/2)/span)*span;
      const target = { x,y,width:Math.min(span,width-x),height:Math.min(span,height-y) };
      // Sample up to 160² pixels inside the registered area and
      // its centre's production tile. This leaves the original tile halo.
      const sample = (at, count, core, coreCount) => {
        const lo = Math.max(at,core), hi = Math.min(at+count,core+coreCount);
        const size = Math.min(160,hi-lo);
        return [Math.min(hi-size,Math.max(lo,Math.round(at+(count-size)/2))), size];
      };
      const [sx,sw] = fullCrop ? [left,w] : sample(left,w,x,target.width);
      const [sy,sh] = fullCrop ? [top,h] : sample(top,h,y,target.height);
      if (sx+sw>x+target.width || sy+sh>y+target.height) throw Error(`Crop outside the ${id} tile`);
      if (sw < 32 || sh < 32) throw Error(`Too small a sample for ${id}`);
      const pad = (at,count,limit) => {
        const a = Math.max(0,Math.floor((at-margin)/4)*4);
        const b = Math.min(limit,Math.ceil((at+count+margin)/4)*4);
        return [a,b-a];
      };
      const [rx,rw] = pad(x,target.width,width);
      const [ry,rh] = pad(y,target.height,height);
      const source = await renderer.loadProxyRegion(state.session.session_id,state.currentView,grain.nativeEdge,
        geometrySignature(),state.editRevision,
        gradeSourceIdentity(state.currentView),null,{x:rx,y:ry,width:rw,height:rh},{transient:true});
      if (source?.pixelFormat !== "rgba16float" || source.workingSpace !== "acescg"
        || source.region.width !== rw || source.region.height !== rh || source.region.x !== rx || source.region.y !== ry) {
        source?.texture.destroy();
        throw Error(`Not the expected native ACEScg region for ${id}`);
      }
      let scratch, dest;
      const uniforms = [];
      const read = async (texture, w, h, ox, oy) => {
        const stride = Math.ceil(w*8/256)*256;
        const buffer = device.createBuffer({size:stride*h,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
        try {
          const encoder = device.createCommandEncoder();
          encoder.copyTextureToBuffer({texture,origin:[ox,oy]}, {buffer,bytesPerRow:stride}, [w,h]);
          device.queue.submit([encoder.finish()]);
          await buffer.mapAsync(GPUMapMode.READ);
          const raw = new Uint8Array(buffer.getMappedRange());
          const bytes = new Uint8Array(w*h*8);
          for (let row=0; row<h; row++) bytes.set(raw.subarray(row*stride,row*stride+w*8),row*w*8);
          return bytes.toBase64();
        } finally { buffer.destroy(); }
      };
      try {
        scratch = renderer.createSplitCleanGrainScratch(margin);
        dest = renderer.createDenoiseTexture(target.width,target.height,"clean-grain-cn-crop-parity");
        receipt.stage = "source readback";
        const images = {source:await read(source.texture,rw,rh,0,0)};
        const weights = [controls.amount,controls.luminance,controls.colorNoise,controls.detailRecovery];
        const selector = {cache:{model,grain,adaptiveScratch:scratch}};
        const defaultTile = scratch.tile;
        for (const [variant,cn,tileSpan,splotches] of variants) {
          scratch.tile = tileSpan ? {width:tileSpan,height:tileSpan} : defaultTile;
          const sizes = adaptiveResolveOptions({...controls,strongerMottleRemoval:cn,guardedFringes:false,
            colorSplotches:splotches ?? controls.colorSplotches});
          receipt.stage = variant + " dispatch";
          device.pushErrorScope("validation");
          let validation;
          try {
            const encoder = device.createCommandEncoder();
            uniforms.push(renderer.encodeAdaptiveDenoise(encoder,selector,weights,sizes,target,dest,target,source).paramBuffer);
            device.queue.submit([encoder.finish()]);
          } finally { validation = device.popErrorScope(); }
          const fault = await validation;
          if (fault) throw Error(fault.message);
          receipt.stage = variant + " readback";
          images[variant] = await read(dest.texture,sw,sh,sx-x,sy-y);
        }
        return { images,model,fit:grain.fit,controls:doc,region:[rx,ry,rw,rh],tile:[x,y],sample:[sx,sy,sw,sh] };
      } finally {
        uniforms.forEach(buffer => buffer.destroy());
        source.texture.destroy();
        dest?.texture.destroy();
        Object.values(scratch?.textures || {}).forEach(texture => texture.destroy());
      }
    })();
    // Poll a receipt instead of asking CDP to await a large GPU readback.
    readback.then(value => Object.assign(receipt,{value,done:true}),
      error => Object.assign(receipt,{error:String(error),done:true}));
  },{...crop,variants});
  try {
    await page.waitForFunction(() => window.cleanGrainReviewReadback?.done, null,{timeout:30000});
    const {value,error} = await page.evaluate(() => window.cleanGrainReviewReadback);
    if (error) throw Error(error);
    return value;
  } catch (error) {
    const stage = await page.evaluate(() => window.cleanGrainReviewReadback?.stage).catch(() => "unavailable");
    throw Error(`CN review ${crop.id} at ${stage}: ${error.message}`);
  } finally {
    await page.evaluate(() => { delete window.cleanGrainReviewReadback; }).catch(() => {});
  }
}

function pngSize(png) {
  assert.equal(png.toString("ascii",12,16),"IHDR");
  return [png.readUInt32BE(16),png.readUInt32BE(20)];
}

async function capture(page, output, spot, variant, zoom) {
  const [name,iso,id,subject] = spot;
  const info = await page.evaluate(() => {
    const v = els.dropzone;
    const image = activePreviewElement().getBoundingClientRect();
    const {width,height} = state.session.source;
    const f = state.acceptedPresentation;
    const d = devicePixelRatio;
    return {
      zoom:state.zoomPercent, window:[innerWidth,innerHeight], physicalScale:d,
      sourceSize:[width,height], route:f.grainRoute?.route || f.transport,
      exposure:state.adjustments.hdr.exposure, acceptedRegion:f.region,
      viewport:[v.scrollLeft,v.scrollTop, v.clientWidth,v.clientHeight],
      picture:[Math.max(v.getBoundingClientRect().left,image.left), Math.max(v.getBoundingClientRect().top,image.top),
        Math.min(v.getBoundingClientRect().right,image.right), Math.min(v.getBoundingClientRect().bottom,image.bottom)]
        .map((n,i) => i < 2 ? Math.ceil(n*d) : Math.floor(n*d)),
      image:[image.left,image.top,image.width,image.height],
      contentScale:[image.width*d/width,image.height*d/height]
    };
  });
  assert.equal(info.exposure,0);
  assert.equal(info.zoom,zoom);
  assert.equal(info.physicalScale,2,"Capture on a 2× Retina display");
  assert.ok(info.contentScale.every(v => Math.abs(v-zoom/100) < .001),JSON.stringify(info));
  const file = `${path.parse(name).name}-${id}-${zoom}-${variant}.png`;
  const png = await page.screenshot({scale:"device",
    style:".grade-preview-navigator,.zoom-nav,.navigation-thumbnail,.overview-panel,#navigation-thumbnail,#zoom-overview,#navigation-thumb {visibility:hidden !important}"});
  const pixels = pngSize(png);
  assert.deepEqual(pixels,info.window.map(n => n*info.physicalScale),
    "PNG must contain the entire Grade window at native backing resolution");
  fs.writeFileSync(path.join(output,file),png);
  return {name,iso,id,subject,variant,file,pixels,...info};
}

// Synthetic checks complement the real photos: their signed read-noise
// colours and flat join cannot be left to chance in a particular RAW crop.
async function syntheticCn(page) {
  return page.evaluate(async () => {
    const gpu = state.gpuPreview, {device} = gpu;
    await gpu.ensureSplitCleanGrainPipelines();
    await gpu.ensureCleanGrainMottlePipelines(3);
    const stages = gpu.adaptiveDenoisePipelines.split;
    const {boxXY,bandXY} = stages;
    const scratch = gpu.createSplitCleanGrainScratch(384);
    const loadProxyRegion = gpu.loadProxyRegion, priorReduced = gpu.denoiseGrainReduced;
    gpu.denoiseGrainReduced = new Map();
    const priorFits = gpu.denoiseGrainFits;
    gpu.denoiseGrainFits = new Map();
    const uniforms = [], textures = [];
    const own = texture => (textures.push(texture), texture);
    const extent = (width,height) => ({x:0,y:0,width,height});
    const model = {a:.0003,b:.00008,c:0,band_sigmas:Array.from({length:3},()=>[1,.6,.36,.21,.12])};
    const film = {a:0,b:.0001,c:0,band_sigmas:model.band_sigmas};
    const signed = extent(144,128), seam = extent(768,64);
    const stock = {method:"clean_grain",luminance:.5,amount:.6,colorNoise:.5,detailRecovery:.5,
      colorSplotches:.5,grainEvenness:0,strongerMottleRemoval:false};
    const luma = [.2722287,.6740818,.0536895];
    const opponent = rgb => [(rgb[0]-rgb[2])*Math.SQRT1_2,(rgb[0]+rgb[2]-2*rgb[1])/Math.sqrt(6)];
    const norm = ([u,v]) => Math.hypot(u,v);
    const rgb = (y,u,v) => {
      const raw = [u*Math.SQRT1_2+v/Math.sqrt(6),-2*v/Math.sqrt(6),-u*Math.SQRT1_2+v/Math.sqrt(6)];
      const fix = y-raw.reduce((sum,c,i)=>sum+c*luma[i],0);
      return raw.map(c=>c+fix);
    };
    const source = (frame,region) => {
      const {width,height,x,y} = region;
      const texture = device.createTexture({size:[width,height],format:"rgba16float",
        usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING});
      const data = new Float16Array(width*height*4);
      for (let j=0;j<height;j++) for (let i=0;i<width;i++) {
        const xx=x+i, yy=y+j;
        const colour = frame === seam ? (xx<432 ? rgb(.035,.03,.014) : rgb(.007,.0015,-.002))
          : rgb(.0001+.004*Math.sin(2*xx+7*yy),
            .009*Math.sin(xx/11)+.003*Math.cos(19*xx+7*yy),
            -.009*Math.cos((xx+yy)/17)+.003*Math.sin(11*xx+17*yy));
        data.set([...colour,1],4*(j*width+i));
      }
      device.queue.writeTexture({texture},data,{bytesPerRow:width*8},[width,height]);
      return {texture,width:frame.width,height:frame.height,region,workingSpace:"acescg",pixelFormat:"rgba16float"};
    };
    const read = async (texture,{width,height}) => {
      const stride=Math.ceil(width*8/256)*256;
      const buffer=device.createBuffer({size:stride*height,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
      try {
        const encoder=device.createCommandEncoder();
        encoder.copyTextureToBuffer({texture},{buffer,bytesPerRow:stride},[width,height]);
        device.queue.submit([encoder.finish()]);
        await buffer.mapAsync(GPUMapMode.READ);
        const data=new Float16Array(buffer.getMappedRange());
        return Array.from({length:width*height},(_,i)=>{
          const at=Math.floor(i/width)*stride/2+4*(i%width);
          return [data[at],data[at+1],data[at+2]];
        });
      } finally {buffer.destroy();}
    };
    const selector = (frame,controls) => ({
      controls,
      cache:{model:frame===seam ? film : model,adaptiveScratch:scratch,grain:{...frame,
        split:true,gpu:true,nativeEdge:frame.width,fit:[[.4,.1],[.5,.15]],fitKey:"cn-review"}},
    });
    const render = async (frame,controls,span) => {
      scratch.tile = {width:span,height:span};
      const input=source(frame,frame); own(input.texture);
      const dest=gpu.createDenoiseTexture(frame.width,frame.height,"cn-synthetic-output"); own(dest.texture);
      const encoder=device.createCommandEncoder();
      const {paramBuffer,dispatches}=gpu.encodeAdaptiveDenoise(encoder,selector(frame,controls),
        [controls.amount,controls.luminance,controls.colorNoise,controls.detailRecovery],
        adaptiveResolveOptions(controls),frame,dest,frame,input);
      uniforms.push(paramBuffer);
      device.queue.submit([encoder.finish()]);
      return { pixels:await read(dest.texture,frame),dispatches };
    };
    const fit = async (controls) => {
      const reduced=extent(72,64), key="synthetic-cn-"+controls.strongerMottleRemoval;
      gpu.loadProxyRegion=async (...args)=>source(signed,args[7]);
      const entry=await gpu.resizeNativeDenoiseGrain({...reduced,longEdge:72,sessionId:key,lane:"hdr",
        geometrySignature:"{}",sourceIdentity:"source",workingSpace:"acescg"},
      0,selector(signed,controls),()=>true,key,undefined,null);
      try {
        const result=gpu.blendReducedCleanGrain(entry,controls);
        try {return await read(result.texture,reduced);}
        finally {result.texture.destroy();}
      } finally {gpu.releaseDenoiseGrainReduced(key);}
    };
    const signedResizeRecord = async controls => {
      // This prepared sample has positive red at zero Splotches and signed
      // red after the CN blend. Losing the CN field clamps that red away.
      const base=[.001,.009,-.019], end=rgb(base.reduce((sum,c,i)=>sum+c*luma[i],0),-.011,-.004);
      const uv=opponent(end.map((c,i)=>c-base[i]));
      const module=device.createShaderModule({code:`
        @group(0) @binding(0) var output: texture_storage_2d<rgba32uint,write>;
        @compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
          if (any(id.xy >= textureDimensions(output))) { return; }
          textureStore(output,vec2i(id.xy),vec4u(
            pack2x16float(vec2f(${base[0]},${base[1]})),pack2x16float(vec2f(${base[2]},0.)),
            pack2x16float(vec2f(${uv[0]},${uv[1]})),0x80000000u));
        }`});
      const pipeline=await device.createComputePipelineAsync({layout:"auto",compute:{module,entryPoint:"main"}});
      const encode = (encoder,candidate) => {
        const pass=encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0,device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
          {binding:0,resource:candidate.texture.createView()},
        ]}));
        pass.dispatchWorkgroups(Math.ceil(candidate.width/8),Math.ceil(candidate.height/8));
        pass.end();
      };
      const texture=own(device.createTexture({size:[signed.width,signed.height],format:"rgba32uint",
        usage:GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.TEXTURE_BINDING}));
      const encoder=device.createCommandEncoder();
      encode(encoder,{...signed,texture});
      device.queue.submit([encoder.finish()]);
      const result=gpu.blendReducedCleanGrain({...signed,texture},controls);
      let full;
      try {full=(await read(result.texture,signed))[0];}
      finally {result.texture.destroy();}
      const original=gpu.encodeAdaptiveDenoise;
      try {
        gpu.encodeAdaptiveDenoise=(command,_selector,_weights,_sizes,_target,candidate)=>{
          encode(command,candidate);
          return null;
        };
        return {native:full,reduced:(await fit(controls))[0]};
      } finally {gpu.encodeAdaptiveDenoise=original;}
    };
    const subtractive = (off,on) => off.reduce((result,stock,i)=>{
      const actual=on[i];
      // One normalized float16 rounding in these already blended outputs.
      const tolerance=(Math.hypot(...stock)+Math.hypot(...actual))*2**-11+4*2**-25;
      const gain=norm(opponent(actual))-norm(opponent(stock));
      result.excess+=gain>tolerance;
      result.changed+=actual.some((v,j)=>v!==stock[j]);
      return result;
    },{excess:0,changed:0});
    const percentile = (a,p) => a.sort((b,c)=>b-c)[Math.floor((a.length-1)*p)];
    device.pushErrorScope("validation");
    try {
      const cn={...stock,strongerMottleRemoval:true};
      const variants=[];
      for (const strength of [.01,.25,.5,.75,1]) {
        const {pixels:before}=await render(signed,{...stock,colorSplotches:strength},512);
        const {pixels:after}=await render(signed,{...cn,colorSplotches:strength},512);
        variants.push({strength,...subtractive(before,after)});
      }
      const before=await fit(stock), after=await fit(cn);
      const signedRecord=await signedResizeRecord(cn);
      const {pixels:native}=await render(signed,cn,512);
      const {pixels:nativeOff}=await render(signed,stock,512);
      // Compare the CN change, so resampling of the high-frequency source
      // does not masquerade as a colour shift between Fit and 100%.
      const fromNative=after.map((_,i)=>{
        const x=(i%72)*2,y=Math.floor(i/72)*2;
        const n=[y*144+x,y*144+x+1,(y+1)*144+x,(y+1)*144+x+1].reduce((sum,k)=>{
          const a=opponent(native[k]),b=opponent(nativeOff[k]);
          return sum.map((v,j)=>v+(a[j]-b[j])*.25);
        },[0,0]);
        return rgb(0,...n).map((c,j)=>c+before[i][j]);
      });
      const seamControl={...cn,colorSplotches:1};
      const {pixels:single}=await render(seam,seamControl,768);
      const {pixels:tiled}=await render(seam,seamControl,512);
      const display=colour=>{
        const [r,g,b] = colour;
        const o=[1.70505*r-.62179*g-.08326*b,-.13026*r+1.1408*g-.01055*b,-.024*r-.12897*g+1.15297*b];
        const [R,G,B]=o.map(v=>255*(v<=.0031308 ? 12.92*Math.max(0,v) : 1.055*Math.min(1,v)**(1/2.4)-.055));
        return [R-G,B-G];
      };
      const changes=tiled.map((c,i)=>display(c).map((v,j)=>v-display(single[i])[j]));
      const strip=x=>changes.reduce((mean,value,i)=>i%768>=x && i%768<x+8
        ? mean.map((v,j)=>v+value[j]/(8*64)) : mean,[0,0]);
      const left=strip(504),right=strip(512);
      const seamScore={step:norm(right.map((c,i)=>c-left[i])),p99:percentile(changes.map(norm),.99)};
      const unfused=[];
      for (const guardedFringes of [false,true]) {
        const large={...cn,guardedFringes,splotchSize:"large",protectColorEdges:true,grainEvenness:1};
        if (guardedFringes) await gpu.ensureGuardedFringePipelines();
        const fused=await render(signed,large,512);
        stages.boxXY=stages.bandXY=null;
        try {
          const separate=await render(signed,large,512);
          const error=separate.pixels.map((c,i)=>norm(opponent(c).map((v,j)=>v-opponent(fused.pixels[i])[j])));
          unfused.push({guardedFringes,dispatches:separate.dispatches,p99:percentile(error,.99)});
        } finally {stages.boxXY=boxXY; stages.bandXY=bandXY;}
      }
      const wide = extent(9000,512);
      let wideCalibration = null;
      if (device.limits.maxTextureDimension2D >= wide.width) {
        const texture = own(device.createTexture({size:[wide.width,wide.height],format:"rgba16float",
          usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING}));
        const data = new Float16Array(wide.width*wide.height*4);
        const small = new Float16Array(128*128*4);
        for (let i=0; i<small.length; i+=4) {
          const x=i/4%128, y=Math.floor(i/(4*128));
          small.set([...rgb(.015+.006*Math.sin(x*.3+y*.1),.001*Math.sin(x),.001*Math.cos(y)),1],i);
        }
        for (let y=0; y<wide.height; y++) {
          const row=small.subarray((y%128)*512,(y%128+1)*512);
          for (let x=0; x<wide.width; x+=128) data.set(row.subarray(0,Math.min(128,wide.width-x)*4),
            4*(y*wide.width+x));
        }
        device.queue.writeTexture({texture},data,{bytesPerRow:wide.width*8},[wide.width,wide.height]);
        const {fit,width,height} = await gpu.calibrateDenoiseGrain({
          sessionId:"synthetic-wide-delivery", lane:"hdr", native:wide.width, model,
          fitKey:"synthetic-wide-delivery", controls:cn, current:()=>true,
        }, {deliveryGrainSource:{...wide,texture,workingSpace:"acescg",pixelFormat:"rgba16float"}});
        wideCalibration={fit,width,height};
      }
      return {variants,fit:subtractive(before,after),fitNative:[after,fromNative],signedRecord,seam:seamScore,unfused,wideCalibration,textureLimit:device.limits.maxTextureDimension2D};
    } finally {
      gpu.loadProxyRegion=loadProxyRegion;
      gpu.releaseDenoiseGrainReduced();
      gpu.denoiseGrainReduced=priorReduced;
      gpu.denoiseGrainFits=priorFits;
      Object.values(scratch.textures).forEach(tex=>tex.destroy());
      textures.forEach(tex=>tex.destroy());
      uniforms.forEach(buffer=>buffer.destroy());
      const error=await device.popErrorScope();
      if (error) throw Error(error.message);
    }
  });
}

function references(output, historical) {
  const shared = path.resolve(__dirname,"../../output/clean-grain-cn");
  const original = path.resolve(__dirname,"../../output/review/clean-grain-upgrade/mottle2");
  const approved = process.env.HDR_FINISHER_CN_APPROVED || (historical ? original : shared);
  const baseline = process.env.HDR_FINISHER_CN_REVIEW_BASELINE;
  for (const ref of [shared,original,approved,baseline]) {
    if (ref && fs.existsSync(ref)) {
      assert.notEqual(fs.realpathSync(output),fs.realpathSync(ref),"Never overwrite CN reference pictures");
    }
  }
  const rows = directory => JSON.parse(fs.readFileSync(path.join(directory,"captures.json"),"utf8"));
  if (historical) return {approved,approvedRows:rows(approved),baseline};
  // Never generate a reference from the run under test. The approved
  // pictures stay on the Neo and the exact framing and hashes travel in Git.
  const {captures:approvedRows,revision} = require("../fixtures/clean-grain-cn-neo.json");
  const {createHash} = require("node:crypto");
  for (const {file,sha256} of approvedRows) {
    const picture = path.join(approved,file);
    assert.ok(fs.existsSync(picture),`Missing approved picture ${picture}. Set HDR_FINISHER_CN_APPROVED to the Neo set from ${revision}`);
    assert.equal(createHash("sha256").update(fs.readFileSync(picture)).digest("hex"),sha256,
      `Changed CN reference ${file}`);
  }
  console.log("Verified approved Clean Grain reference set",revision,approvedRows.length);
  return {approved,approvedRows,baseline};
}

async function run({page,output,only,python,openPhoto,ready,frame}) {
  const historical = process.argv.includes("--cn-reference-model");
  const syntheticOnly = process.argv.includes("--cn-synthetic-only");
  const refs = syntheticOnly ? null : references(output,historical);
  const {fitNative,...synthetic} = await syntheticCn(page);
  const check = (args, input) => JSON.parse(execFileSync(python,[path.join(__dirname,"clean_grain_cn_metrics.py"),...args],
    {encoding:"utf8",input,env:{...process.env,PYTHONPATH:path.resolve(__dirname,"../../backend")}}));
  synthetic.fitNative = check(["fit-native"],JSON.stringify(fitNative));
  fs.writeFileSync(path.join(output,"synthetic.json"),JSON.stringify(synthetic,null,2)+"\n");
  console.log("CN signed blend, Fit/native, flat tile joins and unfused passes",JSON.stringify(synthetic));
  assert.ok(synthetic.variants.every(row=>!row.excess && row.changed>0),JSON.stringify(synthetic.variants));
  assert.ok(!synthetic.fit.excess && synthetic.fit.changed>0,JSON.stringify(synthetic.fit));
  assert.ok(synthetic.signedRecord.native[0]<-.001,JSON.stringify(synthetic.signedRecord));
  assert.deepEqual(synthetic.signedRecord.reduced,synthetic.signedRecord.native,"Fit clamped the signed CN record");
  assert.ok(synthetic.fitNative.mean<.3 && synthetic.fitNative.p99<1.5,JSON.stringify(synthetic.fitNative));
  assert.ok(Math.max(synthetic.seam.step,synthetic.seam.p99)<1,JSON.stringify(synthetic.seam));
  assert.ok(synthetic.unfused.every(row=>row.p99<.00002),JSON.stringify(synthetic.unfused));
  if (synthetic.textureLimit >= 9000) {
    assert.equal(synthetic.wideCalibration.width,9000);
    assert.equal(synthetic.wideCalibration.height,512);
    assert.ok(synthetic.wideCalibration.fit?.length === 2
      && synthetic.wideCalibration.fit.some(([scale,offset])=>scale<1 || offset>0), JSON.stringify(synthetic.wideCalibration));
  }
  if (syntheticOnly) return;
  const {approved,approvedRows,baseline} = refs;
  const baselineRows = baseline && JSON.parse(fs.readFileSync(path.join(baseline,"captures.json"),"utf8"));
  const photos = [...new Set([...spots,...controls].map(([name])=>name))];
  assert.ok(!only || photos.includes(only), `Unknown CN photo ${only}`);
  const rows = [], scores = [], mismatches = [], sampleErrors = [];
  // Only for isolating the change in noise measurement since the reference
  // captures. This diagnostic must never stand in for the shipping check.
  if (historical) {
    console.log("Diagnostic only: pre-447fb303 Grade measurement");
    await page.evaluate(() => {
      const gpu = state.gpuPreview;
      const measure = gpu.fetchDenoiseModel.bind(gpu);
      gpu.fetchDenoiseModel = (url, options) =>
        measure(url.replace("&clean_grain=true",""), {...options,allowCpuFallback:false});
    });
  }
  const report = (file, data) => fs.writeFileSync(path.join(output,file),JSON.stringify(data,null,2)+"\n");
  const registered = (id, zoom, original = false) => {
    const shot = rows.find(r => r.id===id && r.zoom===zoom);
    const stock = original
      ? path.join(approved,approvedRows.find(r => r.id===id && r.zoom===zoom && r.variant==="current").file)
      : path.join(output,shot.stockFile);
    return {current:stock, cn:path.join(output,shot.file)};
  };
  for (const name of photos) {
    if (only && name!==only) continue;
    await openPhoto(page,name);
    await page.evaluate(async () => {
      await commitDenoiseControl("amount",.60);
      await commitDenoiseControl("color_noise",.75);
    });
    await page.evaluate(() => setDenoiseEnabled(true));
    const options = {method:"clean_grain",cn:true};
    await ready(page,{zoom:"fit",...options});
    const photoSpots = spots.filter(row=>row[0]===name);
    for (const spot of photoSpots) {
      const [,,id,,[x,y,w,h]]=spot;
      for (const zoom of [100,200]) {
        await frame(page,[id,zoom,x+w/2,y+h/2]);
        await ready(page,{zoom,...options});
        const captured = await capture(page,output,spot,"cn",zoom);
        const ref = approvedRows.find(r => r.id===id && r.zoom===zoom && r.variant==="cn");
        assert.deepEqual(captured.image,ref.image,`${name}/${id}: capture must stay registered`);
        if (!historical) assert.deepEqual(captured.picture,ref.picture,"Grade comparison area changed");
        const parity = check(["png",path.join(output,captured.file),path.join(approved,ref.file),JSON.stringify(captured.picture)]);
        if (!(parity.mean < .3 && parity.p99 < 1.5)) {
          mismatches.push({name,id,zoom,...parity});
          console.error("Approved Grade mismatch", JSON.stringify(mismatches.at(-1)));
        }
        const prior = baselineRows?.find(r=>r.id===id && r.zoom===zoom && r.variant==="cn");
        const reviewDelta = prior && check(["png",path.join(output,captured.file),path.join(baseline,prior.file),JSON.stringify(captured.picture)]);
        // Measure relative changes against the same noise estimate. The
        // separate comparison above always gates against the approved CN.
        let stockFile;
        if (["chair:200","logo:200","redT:100"].includes(id+":"+zoom)) {
          await page.evaluate(() => commitDenoiseControl("stronger_mottle_removal",false));
          await ready(page,{...options,zoom,cn:false});
          const stock = await capture(page,output,spot,"current",zoom);
          assert.deepEqual(stock.image,captured.image);
          stockFile = stock.file;
          await page.evaluate(() => commitDenoiseControl("stronger_mottle_removal",true));
          await ready(page,{...options,zoom});
        }
        rows.push({...captured,stockFile,historical,parity,reviewDelta});
        report("captures.json",rows);
      }
    }
    const samples = [...photoSpots,...controls.filter(row=>row[0]===name)].map(([, , id, , rect]) =>
      [id,shadowCrops[id] || rect,Boolean(shadowCrops[id])]);
    if (name==="DSC00512.ARW") {
      samples.push(["earbud-rim",[2560,1920,96,128]],["earbud-upper-rim",[2496,1888,48,48],true]);
    }
    if (name==="DSC00786.ARW") {
      samples.push(["red-lettering",[5376,240,420,280],true],["blue-lettering",[4944,2264,408,288],true],
        ["red-seams",[5376,144,512,464],true,256]);
    }
    for (const [id,sourceRect,fullCrop,tileSpan] of samples) {
      const modes = [["current",false],["cn",true]];
      if (tileSpan) modes.push(["cnTiled",true,tileSpan]);
      const checkBlend = id==="red-seams" || id==="earbud-upper-rim";
      if (checkBlend) modes.push(["currentHalf",false,null,.5],["cnHalf",true,null,.5]);
      const {images,...meta} = await getRows(page,{id,sourceRect,fullCrop,margin:336},modes);
      if (id==="clean" || id==="xtrans") {
        const a=Buffer.from(images.current,"base64"), b=Buffer.from(images.cn,"base64");
        const changed=Array.from({length:a.length/8},(_,i)=>i).filter(i=>!a.subarray(i*8,i*8+8).equals(b.subarray(i*8,i*8+8)));
        console.log(id,"control",JSON.stringify({strength:meta.controls.color_splotches,changed:changed.length,
          first:changed.slice(0,8).map(i=>[i,a.subarray(i*8,i*8+8).toString("hex"),b.subarray(i*8,i*8+8).toString("hex")])}));
        assert.ok(a.equals(b),`${id} control changed`);
      }
      const shot = tileSpan && rows.find(r => r.id==="redT" && r.zoom===100);
      const seamCapture = shot && {file:path.join(output,shot.file),origin:shot.image.slice(0,2).map(v=>-v*shot.physicalScale)};
      const shadowCapture = id==="chair" && registered("chair",200);
      const redBackgroundCapture = tileSpan && registered("redT",100);
      const upperRimCapture = id==="earbud-upper-rim" && registered("logo",200);
      const directory = fs.mkdtempSync(path.join(output,"readback-"));
      try {
        const file=path.join(directory,"meta.json");
        for (const [key,bytes] of Object.entries(images)) {
          fs.writeFileSync(path.join(directory,key+".rgba16f"),Buffer.from(bytes,"base64"));
        }
        fs.writeFileSync(file,JSON.stringify({...meta,id,name,tileSpan,seamCapture,shadowCapture,checkBlend,
          redBackgroundCapture,upperRimCapture,checkShadow:Boolean(shadowCrops[id])}));
        const score=check(["native",file]);
        for (const {mean,p99} of Object.values(score.parity)) assert.ok(mean<1 && p99<3,JSON.stringify(score));
        scores.push(score);
        report("parity.json",scores);
        console.log(name,id,JSON.stringify(score));
        // Preserve the original absolute and relative guards as well as
        // measuring the isolated switch above on the current calibration.
        if (shadowCapture || redBackgroundCapture || upperRimCapture) {
          check(["registered", JSON.stringify({
            chair:shadowCapture && registered("chair",200,true),
            plate:redBackgroundCapture && registered("redT",100,true),
            rim:upperRimCapture && registered("logo",200,true),
          })]);
        }
      } catch (error) {
        console.error("Native comparison failed",name,id,error.message);
        sampleErrors.push({name,id,error:error.message});
      } finally { fs.rmSync(directory,{recursive:true,force:true}); }
    }
  }
  report("failures.json",{mismatches,sampleErrors});
  assert.deepEqual({mismatches,sampleErrors}, {mismatches:[],sampleErrors:[]}, "Clean Grain quality checks failed");
  console.log(`${rows.length} approved Grade comparisons, ${scores.length} same-input CPU/GPU samples`);
}

module.exports={run,references};
