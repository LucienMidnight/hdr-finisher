"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");
const { pythonExecutable, machineSettings } = require("../tools/lib/platform.cjs");

const codebase = path.resolve(__dirname, "..");
const tools = path.resolve(codebase,"../prototypes/high-iso-denoise/step15-baseline");
const scratch = path.resolve(process.env.HDR_FINISHER_HIGH_ISO_PARITY_REFERENCE || path.join(codebase,"output/step15-baseline"));
const reference = path.join(scratch,"reference.json");

async function start(strongerHaloCleanup) {
  const gpu = await navigator.gpu?.requestAdapter({powerPreference:"high-performance"});
  if (!gpu || gpu.info.isFallbackAdapter) throw Error("Hardware WebGPU required");
  const device = await gpu.requestDevice();
  let fault;
  device.addEventListener("uncapturederror", ev => { fault ||= ev.error; });
  device.lost.then(info => { fault ||= Error(`GPU device lost: ${info.message}`); });
  const allocator = new window.HDRGpuAllocator({budgetBytes:2*1024**3});
  const module = await window.HDRHighIsoGpu.create(device,allocator,{strongerHaloCleanup});
  const idle = allocator.usedBytes();
  const from64 = s => new Float32Array(Uint8Array.from(atob(s),v=>v.charCodeAt(0)).buffer);
  function setup({frame, input, rows, calibration, core, capture}) {
    const raw = from64(input), profile = rows ? from64(rows) : null;
    const readPacked = ([x,y,r,b]) => {
      const packed = new Float32Array((r-x)*(b-y)*4);
      for (let j=y;j<b;j++) packed.set(raw.subarray((j*frame[0]+x)*4,(j*frame[0]+r)*4),(j-y)*(r-x)*4);
      return {packed,rows:profile?.subarray(y*4,b*4)};
    };
    window.step15.photo = {frame,core,calibration,readPacked,capture};
  }
  function setupTiming({frame,rows,calibration,url}) {
    const profile = rows ? from64(rows) : null;
    window.step15.photo = {frame,calibration,readPacked:async ([x,y,r,b],signal)=>{
      const response = await fetch(`${url}?x=${x}&y=${y}&right=${r}&bottom=${b}`,{signal});
      if (!response.ok) throw Error(`Bayer timing fixture HTTP ${response.status}`);
      return {packed:new Float32Array(await response.arrayBuffer()),rows:profile?.subarray(y*4,b*4)};
    }};
  }
  async function bytes(texture,[x,y,w,h],layer = 0) {
    const stride = Math.ceil(w*16/256)*256;
    const permit = allocator.enforceBudget({incomingBytes:stride*h});
    if (permit.overBytes) throw Error("High-ISO diagnostic readback exceeds budget");
    const reservation = allocator.reserve({kind:"high-iso-diagnostics",bytes:stride*h});
    let buffer;
    try {
      buffer = device.createBuffer({size:stride*h,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
      const e = device.createCommandEncoder();
      e.copyTextureToBuffer({texture,origin:[x,y,layer]}, {buffer,bytesPerRow:stride},[w,h]);
      device.queue.submit([e.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      const data = new Uint8Array(buffer.getMappedRange());
      const compact = new Uint8Array(w*h*16);
      for (let i=0;i<h;i++) compact.set(data.subarray(i*stride,i*stride+w*16),i*w*16);
      const blocks = [];
      for (let i=0;i<compact.length;i+=8192) blocks.push(String.fromCharCode(...compact.subarray(i,i+8192)));
      return btoa(blocks.join(""));
    } finally { buffer?.destroy(); allocator.releaseReservation(reservation); }
  }
  async function run(core, { capture = true, preGate = capture, gateModes = ["full","gentle"], filteredCache, allPlanes = false } = {}) {
    const stages = {}, data = {}, all = window.step15.photo;
    const start = performance.now();
    const initial = allocator.usedBytes();
    let peak = initial;
    const onStage = (name,elapsed) => { stages[name] = (stages[name]??0)+elapsed; };
    const prepared = await module.prepareTile({...all,core,filteredCache,gradePlanes:preGate,timing:onStage,memory:used=>{ peak=Math.max(peak,used); },
      capture: preGate ? async (key,texture,rect) => {
        if (key !== "tangent endpoints") data[key] = await bytes(texture,rect);
      } : undefined});
    try {
      const previous = Object.keys(stages);
      for (const mode of gateModes) {
        const result = await prepared.gate(mode);
        try { if (capture) data[mode] = await bytes(result.texture,[0,0,...core.slice(2)]); }
        finally { result.dispose(); }
      }
      if (preGate && data.full) {
        const baseline = from64(data.full);
        const defaults = from64(await bytes(prepared.planes,[0,0,...core.slice(2)]));
        for (let i=0;i<baseline.length;i++) {
          if (i%4!==3 && !Object.is(baseline[i],defaults[i])) throw Error("Grade defaults differ from the full shadow gate.");
        }
      }
      if (allPlanes) {
        for (let layer=0;layer<window.HDRHighIsoGpu.GRADE_PLANE_LAYERS;layer++) {
          data["grade"+layer] = await bytes(prepared.planes,[0,0,...core.slice(2)],layer);
        }
      }
      const extra = Object.keys(stages).filter(s=>!previous.includes(s));
      if (extra.join(",")!==gateModes.map(m=>`shadow ${m}`).join(",")) throw Error("Gate reused an earlier compute stage");
    } finally { prepared.dispose(); }
    if (allocator.usedBytes()!==initial) throw Error("High-ISO tile allocation leaked");
    if (fault) throw fault;
    return {data,stages,wall:performance.now()-start,peak};
  }
  window.step15 = {
    setup,setupTiming,run,photo:null,
    async verifyFringe(core) {
      const photo = window.step15.photo;
      const { opponent } = photo.calibration;
      async function readFringe(cleanFringes) {
        const data = {};
        // Leave cleanFringes unspecified when testing the shipping default.
        const flags = cleanFringes ? {} : { cleanFringes: false };
        const tile = await module.prepareTile({...photo,core,...flags,capture:async (name,texture,rect) => {
          if (["mixed","fringe","tangent endpoints"].includes(name)) data[name] = await bytes(texture,rect);
        }});
        tile.dispose();
        return data;
      }
      const off = await readFringe(false);
      const guarded = await readFringe(true);
      if (off.fringe !== off.mixed) throw Error("Fringe off changed the input colour");
      if (guarded["tangent endpoints"] !== off["tangent endpoints"]) throw Error("Fringe checkbox changed edge-tangent luminance");
      if (guarded.mixed !== off.mixed) throw Error("Fringe checkbox changed upstream preparation");
      const c = (v,i) => Math.hypot(...opponent.map(row => row[0]*v[i]+row[1]*v[i+1]+row[2]*v[i+2]));
      const input = from64(off.mixed);
      const output = from64(guarded.fringe);
      let changed = 0;
      for (let i=0; i<input.length; i+=4) {
        const before = c(input,i);
        // Float32 RGB reconstruction can round by a few ULPs. Keep the
        // tolerance at roundoff, relative to this pixel's RGB scale.
        const eps = 3e-7*Math.max(1,Math.abs(input[i]),Math.abs(input[i+1]),Math.abs(input[i+2]));
        const after = c(output,i);
        if (after > before + eps) throw Error(`Guarded fringe added chroma at pixel ${i/4}`);
        if (before - after > eps) changed++;
        for (let k=0;k<3;k++) if (input[i+k]>=0 && output[i+k]<0) {
          throw Error(`Guarded fringe made channel ${k} negative at pixel ${i/4}`);
        }
      }
      if (!changed) throw Error("Guarded fixture did not exercise fringe correction");
      if (fault) throw fault;
      return input.length / 4;
    },
    async verifyReuse(tiles) {
      const photo = window.step15.photo;
      const {frame} = photo;
      const texture = device.createTexture({size:frame,format:"rgba32float",
        usage:GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST});
      const gpu = window.HDRHighIsoGpu;
      const coverage = gpu.filteredCoverage(frame);
      const filteredCache = {texture,coverage};
      try {
        const whole = [0,0,2*frame[0],2*frame[1]];
        for (const core of gpu.cores(frame,whole,{edge:2*gpu.CORE_EDGE})) {
          await module.prepareTile({...photo,core,filteredCache,onlyFilter:true});
        }
        const seam = 2*gpu.CORE_EDGE;
        const edge = 2*Math.min(...frame);
        if (edge>seam) {
          tiles.push([seam-24,200,edge-seam+24,64],[200,seam-24,64,edge-seam+24]);
        }
        for (const core of tiles) {
          const fresh = await run(core,{allPlanes:true});
          const cached = await run(core,{allPlanes:true,filteredCache});
          if (cached.stages["Bayer NLM"] !== undefined || cached.stages["reuse Bayer NLM"] === undefined
            || Object.keys(fresh.data).some(name=>fresh.data[name]!==cached.data[name])) {
            throw Error("High-ISO filtered Bayer reuse changed a native tile or repeated NLM");
          }
        }
      } finally { texture.destroy(); }
    },
    close() {
      module.close();
      if (allocator.usedBytes()!==0) throw Error("High-ISO persistent allocation leaked");
      if (fault) throw fault;
      device.destroy();
    },
  };
  return {adapter:gpu.info.description || gpu.info.device || gpu.info.architecture || gpu.info.vendor,idle};
}

const args = process.argv.slice(2);
const pilotMode = args.find(a=>a.startsWith("--pilot="))?.slice(8) ?? "fix1";
assert.ok(["fix1","fix2"].includes(pilotMode), "Choose --pilot=fix1 or --pilot=fix2");
const selected = args.filter(a=>a.startsWith("--key=")).map(a=>a.slice(6));
const stages = ["corrected","nlm","untreated","developed","mixed","fringe","repaired","pre_gate","extra","full","gentle"];
const packed = new Set(["corrected","nlm"]);

function views(rect,width,height) {
  return Object.fromEntries(stages.map(name=>{
    const scale = packed.has(name) ? 2 : 1;
    assert(rect.every(v=>v%scale===0),"Fixture cores must align to the Bayer lattice");
    return [name,Buffer.alloc((width/scale)*(height/scale)*16)];
  }));
}
function insert(values,main,tile,part) {
  for (const [name,b64] of Object.entries(part)) {
    const whole = values[name];
    const scale = packed.has(name) ? 2 : 1;
    const row = main[2]*16/scale, piece = tile[2]*16/scale;
    const at = (tile[0]-main[0])*16/scale + (tile[1]-main[1])/scale*row;
    const source = Buffer.from(b64,"base64");
    assert.equal(source.byteLength,piece*(tile[3]/scale),`readback bytes for ${name}`);
    for (let i=0;i<tile[3]/scale;i++) source.copy(whole,at+i*row,i*piece,(i+1)*piece);
  }
}

async function crops(page,manifest,folder) {
  for (const [key,record] of Object.entries(manifest.crops)) {
    if (selected.length && !selected.includes(key)) continue;
    for (const mode of Object.keys(record.modes)) {
      if (args.includes("--no-rows") && mode==="rows") continue;
      const {core,shape:frame,calibration} = record;
      await page.evaluate(data=>window.step15.setup(data),{
        frame,calibration,core,input:fs.readFileSync(path.join(scratch,`${key}-input.f32`),"base64"),
        rows:mode==="rows" ? fs.readFileSync(path.join(scratch,`${key}-rows.f32`),"base64") : null,
      });
      const tiles = args.includes("--single-tile") ? [core] : await page.evaluate(({frame,core})=>
        Array.from(window.HDRHighIsoGpu.cores(frame,core,{clip:true})),{frame,core});
      if (args.includes("--fringe-contract") && key === "786-blueS") {
        const pixels = await page.evaluate(core=>window.step15.verifyFringe(core),core);
        console.log(`${key} ${mode}: ${pixels} pixels checked for non-negative, shrink-only fringe and exact tangent endpoints`);
      }
      if (["786-blueS","786-dim-ring","0790-shadow"].includes(key)) {
        await page.evaluate(tiles=>window.step15.verifyReuse(tiles),tiles);
        console.log(`${key} ${mode}: larger Fit filter and native cached tiles are bit-identical`);
      }
      const output = views(core,...core.slice(2));
      for (const tile of tiles) {
        const {data,...timing} = await page.evaluate(tile=>window.step15.run(tile),tile);
        insert(output,core,tile,data);
        if (args.includes("--tile-log")) console.log("crop tile",JSON.stringify({key,mode,tile,...timing}));
      }
      for (const [name,data] of Object.entries(output)) fs.writeFileSync(path.join(folder,`${key}-${mode}-${name}.f32`),data);
      if (tiles.length>1 && ["786-blueS","0790-shadow"].includes(key)) {
        const single = await page.evaluate(core=>window.step15.run(core,{preGate:false}),core);
        for (const [name,bytes] of Object.entries(single.data)) {
          fs.writeFileSync(path.join(folder,`${key}-${mode}-single-${name}.f32`),Buffer.from(bytes,"base64"));
        }
      }
      console.log(`${key} ${mode}: ${tiles.length} tile(s), both gates and exact Grade defaults`);
    }
  }
}

async function timing(page, folder) {
  const photos = path.join(machineSettings().photosRoot,"HDR Test Images");
  const harness = global.HDRFinisherElectronTestHarness;
  const results = [];
  for (const [name, trials] of [["DSC00786.ARW",3],["DSC00636.ARW",0]]) {
    const photoDir = path.join(folder,name);
    execFileSync(pythonExecutable(),[path.join(tools,"capture_source.py"),path.join(photos,name),
      "--output",photoDir],{stdio:"inherit"});
    const {frame,calibration,hasRows,ms,preparedBytes,rowFits,prepPeakBytes} =
      JSON.parse(fs.readFileSync(path.join(photoDir,"source.json"),"utf8"));
    const url = new URL("/static/__step15_fixture__/tile",page.url()).toString();
    const fd = fs.openSync(path.join(photoDir,"packed.f32"),"r");
    const pattern = `${url}**`;
    await page.route(pattern,async route=>{
      const q = new URL(route.request().url()).searchParams;
      const [x,y,r,b] = ["x","y","right","bottom"].map(k=>Number(q.get(k)));
      assert([x,y,r,b].every(Number.isSafeInteger) && x>=0 && y>=0 && r<=frame[0] && b<=frame[1] && x<r && y<b);
      const stride = (r-x)*16;
      const body = Buffer.alloc(stride*(b-y));
      for (let j=y;j<b;j++) assert.equal(fs.readSync(fd,body,(j-y)*stride,stride,(j*frame[0]+x)*16),stride);
      await route.fulfill({contentType:"application/octet-stream",body});
    });
    try {
      await page.evaluate(options=>window.step15.setupTiming(options),{
        frame,calibration,url,rows:hasRows?fs.readFileSync(path.join(photoDir,"rows.f32"),"base64"):null,
      });
      console.log("CPU photo preparation",JSON.stringify({name,ms,preparedBytes,rowFits,prepPeakBytes}));
      const width=2*frame[0], height=2*frame[1];
      const viewport=[Math.floor((width-1408)/2),Math.floor((height-794)/2),1408,794];
      const shots = [{label:"whole frame",core:[0,0,width,height]}];
      for (let i=0;i<trials;i++) shots.push({label:`100% viewport ${i+1}`,core:viewport});
      for (const {label,core} of shots) {
        const tiles = await page.evaluate(({frame,core})=>
          Array.from(window.HDRHighIsoGpu.cores(frame,core,{clip:true})),{frame,core});
        const stages = {};
        let peakApp = 0, samples = 0, gpuBytes = 0, longest = 0, tileWall = 0;
        let samplingDone = false;
        const sample = async () => {
          const response = await harness.fetch("/api/library/memory?fresh=true");
          if (response.status === 503) return;
          if (!response.ok) throw Error(`App memory census HTTP ${response.status}`);
          const reading = await response.json();
          assert(Number.isFinite(reading.totalBytes) && reading.totalBytes>0,"Missing app memory census");
          if (process.platform==="darwin") assert.equal(reading.ceilingBytes,4e9);
          peakApp = Math.max(peakApp,reading.totalBytes);
          samples++;
        };
        let sampleError;
        const start = performance.now();
        const sampler = (async()=>{
          while (!samplingDone) {
            await sample();
            await new Promise(resolve=>setTimeout(resolve,250));
          }
        })().catch(error=>{sampleError=error;});
        try {
          for (const tile of tiles) {
            const r = await page.evaluate(tile=>window.step15.run(tile,{capture:false}),tile);
            for (const [stage,ms] of Object.entries(r.stages)) stages[stage]=(stages[stage]??0)+ms;
            gpuBytes=Math.max(gpuBytes,r.peak);
            longest=Math.max(longest,r.wall);
            tileWall+=r.wall;
          }
        } finally { samplingDone=true; await sampler; }
        if (sampleError) throw sampleError;
        assert(samples>0,"No app footprint samples");
        if (process.platform==="darwin") assert(peakApp<=4e9,`Mac app footprint ${peakApp} exceeds 4 GB`);
        const record={name,label,core,tiles:tiles.length,stages,tileWall,driverWall:performance.now()-start,
          longest,gpuBytes,peakApp,samples,cpuPrep:ms,preparedBytes,prepPeakBytes};
        results.push(record);
        console.log("GPU timing",JSON.stringify(record));
      }
    } finally {
      await page.unroute(pattern);
      fs.closeSync(fd);
    }
  }
  const review = path.join(codebase,"output/review/high-iso-denoise/step15-app-baseline");
  fs.mkdirSync(review,{recursive:true});
  fs.writeFileSync(path.join(review,"timings.json"),JSON.stringify({results},null,2)+"\n");
}

async function main() {
  if (!global.HDRFinisherElectronTestHarness) throw Error("Run with tests/run-in-electron.js and the shared GPU lock");
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const staticUrl = new URL("/static/",page.url());
  for (const file of ["gpu-allocator.js","library-gpu-raw.js","high-iso-gpu.js"]) {
    const present = await page.evaluate(file=>({
      "gpu-allocator.js":window.HDRGpuAllocator,"library-gpu-raw.js":window.HDRHighIsoAhdSources,
      "high-iso-gpu.js":window.HDRHighIsoGpu,
    })[file]!=null,file);
    if (!present) await page.addScriptTag({url:new URL(file,staticUrl).toString()});
  }
  console.log("WebGPU",JSON.stringify(await page.evaluate(start,pilotMode === "fix2")));
  try {
    if (args.includes("--compile-only")) return;
    if (args.includes("--timing-only")) {
      fs.mkdirSync(scratch,{recursive:true});
      const folder = fs.mkdtempSync(path.join(scratch,"gpu-timing-"));
      try { await timing(page,folder); }
      finally { fs.rmSync(folder,{recursive:true,force:true}); }
      return;
    }
    const manifest = JSON.parse(fs.readFileSync(reference,"utf8"));
    assert.equal(manifest.pilot_mode,pilotMode,"Use CPU references for the same Bayer pilot");
    assert.equal(manifest.fringe_recipe, "guarded-7px", "Regenerate CPU references for the guarded fringe recipe");
    assert(selected.every(k=>manifest.crops[k]),"All selected crops need a CPU reference");
    if (args.includes("--verify-source")) {
      const photos = path.join(machineSettings().photosRoot,"HDR Test Images");
      const names = new Set(Object.values(manifest.crops).map(row=>row.photo));
      for (const photo of names) execFileSync(pythonExecutable(),[path.join(tools,"capture_source.py"),
        path.join(photos,photo),"--verify-reference"],{stdio:"inherit"});
    }
    const folder = fs.mkdtempSync(path.join(scratch,"gpu-readback-"));
    try {
      await crops(page,manifest,folder);
      execFileSync(pythonExecutable(),[path.join(tools,"compare.py"),folder,...selected,...(args.includes("--no-rows")?["--no-rows"]:[])],{stdio:"inherit"});
    } finally { fs.rmSync(folder,{recursive:true,force:true}); }
  } finally { await page.evaluate(()=>window.step15.close()); }
}

main().catch(e=>{ console.error(e); process.exitCode=1; })
  .finally(()=>global.HDRFinisherElectronTestHarness?.close());
