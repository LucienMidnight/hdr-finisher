"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createRequire } = require("node:module");

const root = path.resolve(__dirname, "../..");

// Optional exact comparison with the frozen pre-trial shader, keeping the
// host, source samples, GPU and dispatch graph constant.
function shaderAtRevision(ref, shader) {
  if (!ref) return null;
  assert.match(ref, /^[a-f0-9]{8,40}$/i);
  const file = "codebase/frontend/webgpu-shaders.js";
  const code = execFileSync("git", ["show", `${ref}:${file}`], { cwd:root, encoding:"utf8" });
  const module = {exports:{}};
  new Function("require", "module", code)(createRequire(path.join(root,file)),module);
  return module.exports.HDRWebGPUShaders[shader];
}

function oldShader() {
  return shaderAtRevision(process.env.HDR_FINISHER_COMPARE_CLEAN_GRAIN_REVISION,
    "SPLIT_CLEAN_GRAIN_SHADER_SOURCE");
}

const phase2Variants = [["current",0,false],["b",2,false],["f",4,false],["bf",6,false],["bfg",6,true]];

async function getRows(page, crop, variants = phase2Variants) {
  return page.evaluate(async ({id,sourceRect,variants,margin = 228,fullCrop = false}) => {
    const renderer = state.gpuPreview;
    const doc = state.denoise.controls;
    const { controls, cache:{model,grain} } = renderer.denoiseSourceSelector;
    if (variants.some(([, , guarded]) => guarded)) await renderer.ensureGuardedFringePipelines();
    const { device, adaptiveDenoisePipelines:pipelines } = renderer;
    const old = window.cgPhase2OldSplit;
    const split = pipelines.split;
    const span = 512;
    const { width, height } = grain;
    // Phase 1's cheek skin screen excludes the dark backdrop and hair.
    const [left,top,w,h] = id === "cheek"
      ? [sourceRect[0]+950,sourceRect[1]+445,310,175] : sourceRect;
    // The lettering fixtures span the ordinary tile boundaries. Read each
    // as one bounded tile, retaining the 16-pixel reconstruction phase.
    const x = fullCrop ? (left & ~15) : Math.floor((left + w/2)/span)*span;
    const y = fullCrop ? (top & ~15) : Math.floor((top + h/2)/span)*span;
    const target = { x,y,width:Math.min(span,width-x),height:Math.min(span,height-y) };
    // Sample up to 160² pixels inside the actual Phase 1 rectangle and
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
      dest = renderer.createDenoiseTexture(target.width,target.height,"cg2-phase1-crop-parity");
      const images = {source:await read(source.texture,rw,rh,0,0)};
      const weights = [controls.amount,controls.luminance,controls.colorNoise,controls.detailRecovery];
      const selector = {cache:{model,grain,adaptiveScratch:scratch}};
      const defaultTile = scratch.tile;
      for (const [variant,upgrade,guarded,tileSpan,splotches] of [...variants,...(old ? [["previous",0,false]] : [])]) {
        scratch.tile = tileSpan ? {width:tileSpan,height:tileSpan} : defaultTile;
        pipelines.split = variant === "previous" ? old : split;
        const sizes = adaptiveResolveOptions({...controls,cleanGrainUpgrade:upgrade,guardedFringes:guarded,
          colorSplotches:splotches ?? controls.colorSplotches});
        device.pushErrorScope("validation");
        let validation;
        try {
          const encoder = device.createCommandEncoder();
          uniforms.push(renderer.encodeAdaptiveDenoise(encoder,selector,weights,sizes,target,dest,target,source).paramBuffer);
          device.queue.submit([encoder.finish()]);
        } finally { validation = device.popErrorScope(); }
        const fault = await validation;
        if (fault) throw Error(fault.message);
        images[variant] = await read(dest.texture,sw,sh,sx-x,sy-y);
      }
      return { images,model,fit:grain.fit,controls:doc,region:[rx,ry,rw,rh],tile:[x,y],sample:[sx,sy,sw,sh] };
    } finally {
      pipelines.split = split;
      uniforms.forEach(buffer => buffer.destroy());
      source.texture.destroy();
      dest?.texture.destroy();
      Object.values(scratch?.textures || {}).forEach(texture => texture.destroy());
    }
  },{...crop,variants});
}

async function installStockShader(page, source = oldShader()) {
  if (!source) return false;
  await page.evaluate(async code => {
    const {device,adaptiveDenoisePipelines:{split,splitLayouts}} = state.gpuPreview;
    const old = {...split};
    const module = device.createShaderModule({code});
    const layout = device.createPipelineLayout({bindGroupLayouts:[splitLayouts.shared]});
    for (const [key,entryPoint] of [["band","splitBandMain"],["bandXY","splitBandXYMain"],
      ["spotGuides","splitSpotGuidesMain"],["output","splitOutputMain"]]) {
      if (split[key]) old[key] = await device.createComputePipelineAsync({layout,compute:{module,entryPoint}});
    }
    window.cgPhase2OldSplit = old;
  }, source);
  return true;
}

async function run({page,output,only,python,openPhoto,enable}) {
  const rows = JSON.parse(fs.readFileSync(path.join(output,"../baseline/captures.json")))
    .filter(row => row.variant === "current" && row.id !== "fit");
  rows.push(...JSON.parse(fs.readFileSync(path.join(output,"../phase1/control/DSC04375.ARW.json")))
    .controlRows.filter(row => row.variant === "current"));
  const frozen = oldShader();
  const directory = fs.mkdtempSync(path.join(output,"parity-work-"));
  const receipt = path.join(output,only ? `parity-${path.parse(only).name}.json` : "parity.json");
  const results = [];
  try {
    for (const name of new Set(rows.map(row => row.name))) {
      if (only && name !== only) continue;
      await openPhoto(page,name);
      await enable(page);
      if (frozen) await installStockShader(page, frozen);
      for (const crop of rows.filter(row => row.name === name)) {
        const {images,...meta} = await getRows(page,crop);
        for (const [variant,bytes] of Object.entries(images)) {
          fs.writeFileSync(path.join(directory,variant+".rgba16f"),Buffer.from(bytes,"base64"));
        }
        const metaPath = path.join(directory,"meta.json");
        fs.writeFileSync(metaPath, JSON.stringify(meta));
        const scores = JSON.parse(execFileSync(python,[path.join(__dirname,"phase2_parity.py"),metaPath],{encoding:"utf8"}));
        const row = {name,id:crop.id,sample:meta.sample,...scores};
        console.log(JSON.stringify(row));
        results.push(row);
        fs.writeFileSync(receipt,JSON.stringify(results,null,2)+"\n");
      }
    }
  } finally { fs.rmSync(directory,{recursive:true,force:true}); }
  assert.ok(results.length);
  const failures = results.flatMap(row => Object.entries(row.variants)
    .filter(([,v]) => !(v.mean < 1 && v.p99 < 3)).map(([variant]) => `${row.name}/${row.id}/${variant}`));
  assert.deepEqual(failures, [],"Phase 1 crop parity");
  if (frozen) assert.ok(results.every(row => row.previousEqual), "Stock differs from the pre-trial shader");
  for (const variant of ["b","f","bf"]) assert.ok(results.some(row => row.variants[variant].different > 0),
    `The ${variant} switch did not change any sampled GPU pixels`);
}

module.exports = {run,getRows,installStockShader,shaderAtRevision};
