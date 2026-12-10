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
  return page.evaluate(async ({id,sourceRect,variants,margin = 228,fullCrop = false}) => {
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
      const images = {source:await read(source.texture,rw,rh,0,0)};
      const weights = [controls.amount,controls.luminance,controls.colorNoise,controls.detailRecovery];
      const selector = {cache:{model,grain,adaptiveScratch:scratch}};
      const defaultTile = scratch.tile;
      for (const [variant,cn,tileSpan,splotches] of variants) {
        scratch.tile = tileSpan ? {width:tileSpan,height:tileSpan} : defaultTile;
        const sizes = adaptiveResolveOptions({...controls,strongerMottleRemoval:cn,guardedFringes:false,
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
      uniforms.forEach(buffer => buffer.destroy());
      source.texture.destroy();
      dest?.texture.destroy();
      Object.values(scratch?.textures || {}).forEach(texture => texture.destroy());
    }
  },{...crop,variants});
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

async function run({page,output,only,python,openPhoto,ready,frame}) {
  const approved = process.env.HDR_FINISHER_CN_APPROVED;
  assert.ok(approved && fs.existsSync(path.join(approved,"captures.json")),
    "Set HDR_FINISHER_CN_APPROVED to the approved 2ff5d868 mottle2 directory");
  const approvedRows = JSON.parse(fs.readFileSync(path.join(approved,"captures.json"),"utf8"));
  const photos = [...new Set([...spots,...controls].map(([name])=>name))];
  assert.ok(!only || photos.includes(only), `Unknown CN photo ${only}`);
  const rows = [], scores = [];
  const report = (file, data) => fs.writeFileSync(path.join(output,file),JSON.stringify(data,null,2)+"\n");
  const check = (...args) => JSON.parse(execFileSync(python,[path.join(__dirname,"clean_grain_cn_metrics.py"),...args],
    {encoding:"utf8",env:{...process.env,PYTHONPATH:path.resolve(__dirname,"../../backend")}}));
  const registered = (id, zoom) => ({
    current: path.join(approved, approvedRows.find(r => r.id===id && r.zoom===zoom && r.variant==="current").file),
    cn: path.join(output, rows.find(r => r.id===id && r.zoom===zoom).file),
  });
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
        const parity = check("png",path.join(output,captured.file),path.join(approved,ref.file),JSON.stringify(captured.picture));
        assert.ok(parity.mean < .3 && parity.p99 < 1.5, JSON.stringify({name,id,zoom,...parity}));
        rows.push({...captured,parity});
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
      if (id==="clean" || id==="xtrans") assert.equal(images.current,images.cn,`${id} control changed`);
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
        const score=check("native",file);
        for (const {mean,p99} of Object.values(score.parity)) assert.ok(mean<1 && p99<3,JSON.stringify(score));
        scores.push(score);
        report("parity.json",scores);
        console.log(name,id,JSON.stringify(score));
      } finally { fs.rmSync(directory,{recursive:true,force:true}); }
    }
  }
  console.log(`${rows.length} approved Grade comparisons, ${scores.length} same-input CPU/GPU samples`);
}

module.exports={run};
