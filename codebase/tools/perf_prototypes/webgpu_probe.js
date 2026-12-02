/**
 * Standalone prototype workload, run with tools/gpu-run-lock.py and
 * tests/run-in-electron.js. The desktop provides the adapter, not the grade.
 */
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { chromium } = require("playwright");
const kernels = require("./webgpu_kernels");

async function measure({ shaders, repeats }) {
  const adapter = await navigator.gpu?.requestAdapter({ performancePreference: "high-performance" });
  if (!adapter || adapter.info.isFallbackAdapter) throw Error("Hardware WebGPU adapter unavailable");
  const { vendor, architecture, device: model, description } = adapter.info;
  const device = await adapter.requestDevice();
  const errors = [];
  device.addEventListener("uncapturederror", (e) => errors.push(e.error.message));
  const lost = device.lost.then((e) => { if (e.reason !== "destroyed") errors.push(e.message); });
  const S = GPUBufferUsage.STORAGE, U = GPUBufferUsage.UNIFORM, CS = GPUBufferUsage.COPY_SRC;
  const CD = GPUBufferUsage.COPY_DST, MR = GPUBufferUsage.MAP_READ;
  const W = [1920,1080], F = [7968,5320], offset = [3392,1104];
  const div = (n, d) => n.map(a => Math.ceil(a/d));
  const byteSize = W[0]*W[1]*8;
  const fixture = window.phase1Fixture;
  delete window.phase1Fixture;
  if (fixture.byteLength !== byteSize + div(F,8).reduce((a,b)=>a*b)*4) throw Error("Wrong fixture size");
  const X = "vec2i(1,0)", Y = "vec2i(0,1)";
  const packed = "vec2u", wide = "vec4f";
  let held = [], bytes = 0, peak = 0;
  const track = (handle, size) => { held.push(handle); bytes+=size; peak=Math.max(peak,bytes); return handle; };
  function buffer(name, size, usage) {
    return track(device.createBuffer({label:name, size, usage}), size);
  }
  function plane(name, dims, type=wide, usage=0) {
    const size = dims[0]*dims[1]*(type===packed ? 8 : 16);
    if(size>device.limits.maxStorageBufferBindingSize) throw Error(`${name} exceeds storage binding size`);
    return { handle: buffer(name,size,S|usage), dims, type };
  }
  function uniform(offset, dims, frame, core) {
    const handle = buffer("tile params",32,U|CD);
    device.queue.writeBuffer(handle,0,new Int32Array([...dims,...offset,...frame,...core]));
    return handle;
  }
  const bindings = (reads, writes) => [...reads.map(([n,d])=>[n,d,"read"]),
    ...writes.map(([n,d])=>[n,d,"read_write"])];
  const pipelineCache = new Map();
  async function moduleFor(label, code) {
    const shader=device.createShaderModule({label,code:shaders.common+code});
    const diagnostics=(await shader.getCompilationInfo()).messages.filter(m=>m.type==="error");
    if (diagnostics.length) throw Error(label+"\n"+diagnostics.map(m=>m.lineNum+": "+m.message).join("\n"));
    return shader;
  }
  async function stage(label, input, output, dimensions, body, {custom=false, params=null}={}) {
    const args=bindings(input,output);
    const binding = args.map(([name,p,access],i)=>
      `@group(0) @binding(${i}) var<storage,${access}> ${name}:array<${p.type}>;`).join("\n");
    const uniformSpec = params ? `struct Params { dims:vec2i, offset:vec2i, frame:vec2i, core:vec2i }
      @group(0) @binding(${args.length}) var<uniform> params:Params;` : "";
    const sizes=dimensions.map((d,i)=>`const n${i}=vec2i(${d});`).join("\n");
    const code = binding+uniformSpec+sizes+`const nOut=vec2i(${output[0][1].dims});`+body+(custom ? "" : `
      @compute @workgroup_size(8,8)
      fn main(@builtin(global_invocation_id) id:vec3u){
        let p=vec2i(id.xy);if any(p>=nOut){return;} body(p);
      }`);
    if(!pipelineCache.has(code)) {
      pipelineCache.set(code,await device.createComputePipelineAsync({
        label,layout:"auto",compute:{module:await moduleFor(label,code),entryPoint:"main"}
      }));
    }
    const pipeline=pipelineCache.get(code);
    function bind(u=params) {
      const entries=args.map(([,p],binding)=>({binding,resource:{buffer:p.handle}}));
      if(u) entries.push({binding:args.length,resource:{buffer:u}});
      return device.createBindGroup({label,layout:pipeline.getBindGroupLayout(0),entries});
    }
    const bindGroup=bind();
    const run = (encoder, bg=bindGroup, dim=output[0][1].dims) => {
      const pass=encoder.beginComputePass({label});
      pass.setPipeline(pipeline);
      pass.setBindGroup(0,bg);
      pass.dispatchWorkgroups(...div(dim,8));
      pass.end();
    };
    run.bindUniform=bind;
    return run;
  }
  const filter = (label, src, dst, body) => stage(label,[["src",src]],[["dst",dst]],[src.dims],body);
  async function gauss(label, src, tmp, dst, sig, r) {
    return [await filter(label+" horizontal",src,tmp,evalFactory(shaders.blur,X,sig,r)),
      await filter(label+" vertical",tmp,dst,evalFactory(shaders.blur,Y,sig,r))];
  }
  // The helpers are serialized as shader sources by Node. No browser-side
  // eval or CSP relaxation is necessary.
  function evalFactory(list, ...args) {
    const source = list[JSON.stringify(args)];
    if (!source) throw Error("Missing generated WGSL: "+JSON.stringify(args));
    return source;
  }
  function srcViewport() {
    const input=plane("curated viewport",W,packed,CD|CS);
    device.queue.writeBuffer(input.handle,0,fixture.subarray(0,byteSize));
    return input;
  }
  function diffSanity(src,dst,referenceOffset=0) {
    // Readbacks are outside the timed interval. Compare sampled packed RGB
    // values and reject a no-op, nonfinite output or broken alpha.
    const n = 128;
    const stride = 16;
    const copy = buffer("spot readback",n*stride,CD|MR);
    const encoder = device.createCommandEncoder();
    for(let k=0;k<n;k++){
      const i=Math.floor((k+.5)*dst.dims[0]*dst.dims[1]/n);
      const j=(Math.floor(i/dst.dims[0])*src.dims[0]+i%dst.dims[0])+referenceOffset;
      encoder.copyBufferToBuffer(src.handle,j*8,copy,k*stride,8);
      encoder.copyBufferToBuffer(dst.handle,i*8,copy,k*stride+8,8);
    }
    device.queue.submit([encoder.finish()]);
    return copy.mapAsync(GPUMapMode.READ).then(()=>{
      let changed=0, newNegative=0;
      const d=new Uint16Array(copy.getMappedRange());
      for(let i=0;i<d.length;i+=8) {
        let isChanged=false;
        for(let j=0;j<3;j++){
          const a=d[i+j], b=d[i+4+j];
          if((a&0x7c00)===0x7c00 || (b&0x7c00)===0x7c00) throw Error("Non-finite sample");
          if(!(a&0x8000)&&(b&0x8000)&&(b&0x7fff)) newNegative++;
          if(a!==b) isChanged=true;
        }
        if(d[i+7]!==0x3c00) throw Error("Unwritten output sample");
        changed+=Number(isChanged);
      }
      copy.unmap();
      if(changed===0) throw Error("GPU output was a no-op");
      return {samples:n,changed,newNegative};
    });
  }
  async function grain(input, tileOut, firstParams) {
    const n=input.dims, h=div(n,2), q=div(n,4);
    const f=plane("native level 1 base",n), d0=plane("native bands 0-1",n);
    const h0=plane("half input",h), hX=plane("half B3 scratch",h), h1=plane("half base",h);
    const gH=plane("half guides",h), dH=plane("half correction",h);
    const q0=plane("quarter input",q), qX=plane("quarter B3 scratch",q);
    const q1=plane("quarter L3 low",q), q2=plane("quarter L4 low",q);
    const gQ=plane("quarter guides",q), dQ0=plane("quarter L3 delta",q), dQ=plane("quarter L3-4 delta",q);
    const hColour=plane("half spot repair",h), qColour=plane("quarter spot repair",q);
    const list = [
      await stage("Grain fused native 0–1",[["src",input]],[["smooth0",f],["delta0",d0]],[n],shaders.grainFine,{custom:true}),
      await stage("Grain half pool + max guide",[["src",input],["smooth0",f]],[["dst",h0],["guide",gH]],[n],shaders.grainPool[0]),
    ];
    async function coarse(label,o,tmp,l,g,d,step,prev=null) {
      list.push(await filter(label+" X",o,tmp,evalFactory(shaders.grainCoarse,X,step,null)));
      list.push(await stage(label+" Y/reconstruct",[["src",tmp],["original",o],["guide",g],
        ...(prev ? [["prev",prev]] : [])],[["dst",l],["delta",d]],[o.dims],
        evalFactory(shaders.grainCoarse,Y,step,prev ? "add" : "write")));
    }
    await coarse("Grain half level 2",h0,hX,h1,gH,dH,2);
    list.push(await stage("Grain quarter pool + max guide",[["guide0",gH],["bands",h1]],
      [["dst",q0],["guide",gQ]],[h],shaders.grainPool[1]));
    await coarse("Grain quarter level 3",q0,qX,q1,gQ,dQ0,2);
    await coarse("Grain quarter level 4",q1,qX,q2,gQ,dQ,4,dQ0);
    list.push(await stage("Grain half directional colour repair",[["src",dH],["guide",gH]],
      [["dst",hColour]],[h],shaders.grainColour[0]));
    list.push(await stage("Grain quarter directional colour repair",[["src",dQ],["guide",gQ]],
      [["dst",qColour]],[q],shaders.grainColour[1]));
    const lift = await stage("Grain two-guide native lift",[["src",input],["delta0",d0],["gHalf",gH],
      ["dHalf",hColour],["gQuarter",gQ],["dQuarter",qColour]],[["dst",tileOut]],[n,h,q],shaders.grainLift,{params:firstParams});
    return {list,lift};
  }
  async function hsl(input, feather) {
    const quarter=div(W,4), half=div(W,2);
    const scale=feather>24?8:4, level=div(W,scale);
    const p=plane("HSL pooled 4x4 chroma and guide",quarter);
    const m=plane("HSL guide moments",quarter), c=plane("HSL A/B fit",quarter);
    const a=plane("HSL refined mask/guide",quarter);
    const shifted=plane("HSL half Shift",half);
    const low=plane("HSL feather input",level), temp=plane("HSL blur X",level), b=plane("HSL feather output",level);
    const out=plane("HSL packed output",W,packed,CS);
    const steps = [await filter("HSL 4x4 qualify inputs",input,p,shaders.hslPool),
      await filter("HSL quarter qualify + guide moments",p,m,shaders.hslQualify),
      await filter("HSL quarter f32 guide fit",m,c,shaders.hslFit),
      await stage("HSL quarter refine",[["fit",c],["guide",p]],[["dst",a]],[quarter],shaders.hslRefine),
      await stage("HSL half +4 Shift",[["src",a],["guide",p]],[["dst",shifted]],[quarter,quarter],shaders.hslShift),
      await filter("HSL downsample for Feather",shifted,low,shaders.pool4[String(scale/2)]),
      ...await gauss("HSL Feather "+feather,low,temp,b,feather/(2*scale),Math.ceil(2*feather/scale)),
      await stage("HSL one-pass native guided lift + edit",[["src",input],["mask",b],["coeff",a]],
        [["dst",out]],[W,level,quarter],shaders.hslApply[String(feather)])];
    return {steps,out};
  }
  async function detail(input,radius,clarityPercent=1.2) {
    const half=div(W,2), quarter=div(W,4), td=div(F,8);
    const h0=plane("Detail half input",half), hX=plane("Detail half scratch",half), h=plane("Detail half fine",half);
    const q0=plane("Detail quarter input",quarter), qX=plane("Detail quarter scratch",quarter), q=plane("Detail quarter coarse",quarter);
    const tier=plane("Detail frame Tier-F",td,wide,CD);
    const raw = new Float32Array(fixture.buffer,byteSize);
    const aligned = new Float32Array(raw.length*4);
    for(let i=0;i<raw.length;i++) aligned[i*4]=raw[i];
    device.queue.writeBuffer(tier.handle,0,aligned);
    const tX=plane("Clarity Tier-F scratch",td), t=plane("Clarity Tier-F blurred",td);
    const out=plane("Detail packed output",W,packed,CS);
    const settings=uniform(offset,W,F,W);
    const steps = [await filter("Detail half log-luma",input,h0,shaders.detailPool),
      await filter("Detail quarter log-luma",h0,q0,shaders.pool4["2"]),
      ...await gauss("Detail fine",h0,hX,h,1.43,6),
      ...await gauss("Detail coarse",q0,qX,q,2.87,12),
      ...await gauss("Clarity "+clarityPercent+"% whole-frame Tier-F",tier,tX,t,
        ...(clarityPercent===3 ? [35.94,108] : [14.35,44])),
      await stage("Detail native "+(2*radius+1)+"×"+(2*radius+1)+" Sharpen + Texture + Clarity",
        [["src",input],["fine",h],["coarse",q],["clarity",t]],[["dst",out]],[W,half,quarter,td],
        shaders.detailApply[String(radius)],{params:settings})];
    return {steps,out};
  }
  async function render(out) {
    const module = await moduleFor("Offscreen SDR presentation",shaders.present.replace("WIDTH",W[0]+"u"));
    const pipeline = await device.createRenderPipelineAsync({layout:"auto",vertex:{module,entryPoint:"vs"},
      fragment:{module,entryPoint:"fs",targets:[{format:"rgba8unorm"}]}});
    const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
      entries:[{binding:0,resource:{buffer:out.handle}}]});
    const target=track(device.createTexture({size:W,format:"rgba8unorm",
      usage:GPUTextureUsage.RENDER_ATTACHMENT}),W[0]*W[1]*4).createView();
    return encoder=>{
      const pass=encoder.beginRenderPass({colorAttachments:[{view:target,loadOp:"clear",storeOp:"store",
        clearValue:{r:0,g:0,b:0,a:1}}]});
      pass.setPipeline(pipeline);pass.setBindGroup(0,bind);pass.draw(3);pass.end();
    };
  }
  async function runCase(name, setup, warmups=2) {
    device.pushErrorScope("validation");
    device.pushErrorScope("out-of-memory");
    const { encode, check, conditions }=await setup();
    const ms=[];
    for(let i=-warmups;i<repeats;i++){
      const enc=device.createCommandEncoder({label:name});
      encode(enc);
      const command=enc.finish();
      await device.queue.onSubmittedWorkDone();
      const t=performance.now();
      device.queue.submit([command]);
      await device.queue.onSubmittedWorkDone();
      if(i>=0) ms.push(performance.now()-t);
    }
    const sanity=await check();
    const oom=await device.popErrorScope(), invalid=await device.popErrorScope();
    if(oom||invalid||errors.length) throw Error(`${name}: ${oom?.message??invalid?.message??errors.join(", ")}`);
    const sorted=[...ms].sort((a,b)=>a-b);
    const peakBytes=peak;
    for(const r of held) r.destroy();
    held=[];bytes=0;peak=0;
    return {name,conditions,warmups,samplesMs:ms,medianMs:sorted[(sorted.length-1)/2],
      minMs:sorted[0],maxMs:sorted.at(-1),peakBytes,sanity};
  }
  const results = [];
  const publish = async (name, setup, warmups) => {
    const row=await runCase(name,setup,warmups);
    results.push(row);
    console.log("[phase1] "+JSON.stringify(row));
  };
  await publish("Grain 42 MP",async()=>{
    const core=[1000,768], halo=80, work=core.map(v=>v+2*halo);
    const seed=plane("curated repeat source 512", [512,512],packed,CD);
    for(let y=0;y<512;y++){
      device.queue.writeBuffer(seed.handle,y*512*8,fixture,y*W[0]*8,512*8);
    }
    const input=plane("padded tile input",work,packed,CS);
    const out=plane("tile output core",core,packed,CS);
    const tiles=[];
    for(let y=0;y<F[1];y+=core[1]) for(let x=0;x<F[0];x+=core[0]) {
      const active=core.map((d,i)=>Math.min(d,F[i]-[x,y][i]));
      tiles.push({origin:[x,y],active, seed:uniform([x-halo,y-halo],work,F,active),
        lift:uniform([halo,halo],work,F,active)});
    }
    const seedPipeline=await device.createComputePipelineAsync({layout:"auto",
      compute:{module:await moduleFor("Curated tile input",shaders.seed),entryPoint:"main"}});
    const seedBind = u=>device.createBindGroup({layout:seedPipeline.getBindGroupLayout(0),entries:[
      {binding:0,resource:{buffer:seed.handle}},{binding:1,resource:{buffer:input.handle}},{binding:2,resource:{buffer:u}}]});
    const {list,lift}=await grain(input,out,tiles[0].lift);
    const stageTiles=tiles.map(t=>({origin:t.origin,active:t.active,s:seedBind(t.seed),l:lift.bindUniform(t.lift)}));
    const ink=(enc,t)=>{
      const pass=enc.beginComputePass({label:"Read deterministic tile input"});
      pass.setPipeline(seedPipeline);pass.setBindGroup(0,t.s);pass.dispatchWorkgroups(...div(work,8));pass.end();
      for(const call of list) call(enc);
      lift(enc,t.l,t.active);
    };
    const dx=496, dy=128;
    const shifted={active:core,s:seedBind(uniform([dx-halo,dy-halo],work,F,core)),l:stageTiles[0].l};
    return {encode:enc=>stageTiles.forEach(t=>ink(enc,t)),check:async()=>{
      const n=128;
      const read=buffer("packed Grain overlap readback",n*16,CD|MR);
      const enc=device.createCommandEncoder();
      ink(enc,stageTiles[0]);
      function sample(shifted) {
        for(let k=0;k<n;k++) {
          const x=dx+100+(k*23)%(core[0]-dx-200);
          const y=dy+100+(k*31)%(core[1]-dy-200);
          const i=(y-(shifted?dy:0))*core[0]+x-(shifted?dx:0);
          enc.copyBufferToBuffer(out.handle,i*8,read,k*16+(shifted?8:0),8);
        }
      }
      sample(false);ink(enc,shifted);sample(true);
      ink(enc,stageTiles[0]);
      device.queue.submit([enc.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const d=new Uint32Array(read.getMappedRange());
      let seamMismatch=0;
      for(let i=0;i<d.length;i+=4) if(d[i]!==d[i+2]||d[i+1]!==d[i+3]) seamMismatch++;
      read.unmap();
      if(seamMismatch) throw Error("Packed Grain overlap differs at "+seamMismatch+" sampled pixels");
      const sanity=await diffSanity(input,out,halo*(work[0]+1));
      if(sanity.newNegative) throw Error("New negative Grain channels");
      return {...sanity,seamSamples:n,seamMismatch};
    },conditions:{frame:F,uniquePixels:F[0]*F[1],tileCore:core,halo,tileCount:tiles.length,
      paddedPixels:tiles.length*work[0]*work[1],presentation:"compute only, streamed tile buffer"}};
  },1);
  await publish("Grain 124% viewport",async()=>{
    const input=srcViewport(),out=plane("Grain viewport output",W,packed,CS);
    const {list,lift}=await grain(input,out,uniform([0,0],W,W,W));
    const show=await render(out);
    return {encode:enc=>[...list,lift,show].forEach(f=>f(enc)),check:async()=>{
      const sanity=await diffSanity(input,out);
      if(sanity.newNegative) throw Error("New negative Grain channels");
      return sanity;
    },
      conditions:{frame:W,presentation:"one offscreen SDR draw"}};
  });
  for(const feather of [4,16,48]) await publish("HSL 124% viewport · Feather "+feather,async()=>{
    const input=srcViewport(),{steps,out}=await hsl(input,feather);
    const show=await render(out);
    return {encode:enc=>[...steps,show].forEach(f=>f(enc)),check:()=>diffSanity(input,out),
      conditions:{frame:W,featherPx:feather,edgeShiftPx:4,presentation:"one offscreen SDR draw"}};
  });
  for(const [radius,clarityPercent] of [[1,1.2],[2,1.2],[2,3]]) await publish(
    "Detail 124% viewport · "+(radius*2+1)+"×"+(radius*2+1)+" Sharpen · "+clarityPercent+"% Clarity",async()=>{
    const input=srcViewport(),{steps,out}=await detail(input,radius,clarityPercent);
    const show=await render(out);
    return {encode:enc=>[...steps,show].forEach(f=>f(enc)),check:()=>diffSanity(input,out),
      conditions:{frame:W,clarityField:div(F,8),clarityPercent,sharpenTaps:radius*2+1,presentation:"one offscreen SDR draw"}};
  });
  await publish("Base + HSL + Detail 124% viewport",async()=>{
    const input=srcViewport(),base=plane("Base output",W,packed);
    const baseStep=await filter("Base white balance, tone and exposure",input,base,shaders.base);
    const h=await hsl(base,48),d=await detail(h.out,2);
    const show=await render(d.out);
    return {encode:enc=>[baseStep,...h.steps,...d.steps,show].forEach(f=>f(enc)),
      check:()=>diffSanity(input,d.out),conditions:{frame:W,featherPx:48,edgeShiftPx:4,sharpenTaps:5,
        clarityField:div(F,8),presentation:"one offscreen SDR draw"}};
  });
  device.destroy();
  await lost;
  return {adapter:{vendor,architecture,model,description},gpuMemoryCeilingBytes:2**31,
    appMemoryCeilingBytes:4e9,results};
}

function shaderPayload() {
  const variants=(factory,args)=>Object.fromEntries(args.map(a=>[JSON.stringify(a),factory(...a)]));
  const axes=["vec2i(1,0)","vec2i(0,1)"];
  return {...kernels,grainPool:[kernels.grainPool(false),kernels.grainPool(true)],
    grainCoarse:variants(kernels.grainCoarse,[
      ...[2,4].map(step=>[axes[0],step,null]),[axes[1],2,"write"],[axes[1],4,"add"]
    ]),
    grainLift:kernels.grainLift(),grainColour:[kernels.grainColour(6),kernels.grainColour(7)],
    blur:variants(kernels.blur,axes.flatMap(x=>[[x,.5,2],[x,2,8],[x,3,12],[x,1.43,6],[x,2.87,12],
      [x,14.35,44],[x,35.94,108]])),
    pool4:{"2":kernels.pool4(2),"4":kernels.pool4(4)},
    hslApply:{"4":kernels.hslApply(4,4),"16":kernels.hslApply(4,16),"48":kernels.hslApply(8,48)},
    detailApply:{"1":kernels.detailApply(1),"2":kernels.detailApply(2)}
  };
}

async function main() {
  const [fixturePath]=process.argv.slice(2);
  if (!global.HDRFinisherElectronTestHarness || !fixturePath)
    throw Error("Use gpu-run-lock.py with tests/run-in-electron.js and pass the verified review fixture");
  const fixture=fs.readFileSync(fixturePath);
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage();
    page.on("console",message=>{if(message.text().startsWith("[phase1]")) console.log(message.text());});
    await page.evaluate(n=>{window.phase1Fixture=new Uint8Array(n);},fixture.length);
    for(let pos=0;pos<fixture.length;pos+=1<<20) {
      const bytes=fixture.subarray(pos,pos+(1<<20)).toString("base64");
      await page.evaluate(({pos,bytes})=>{
        const binary=atob(bytes);
        for(let i=0;i<binary.length;i++) window.phase1Fixture[pos+i]=binary.charCodeAt(i);
      },{pos,bytes});
    }
    const result=await page.evaluate(measure,{shaders:shaderPayload(),repeats:5});
    const report={...result,hardware:os.cpus()[0].model,os:`${os.platform()} ${os.release()}`,
      chromium:await browser.version(),source:"Verified curated DSC05622.ARW",
      timeScope:"GPU queue submit through onSubmittedWorkDone; command encoding, startup, transport, fixture upload, readback and scheduling excluded."};
    const output=path.resolve(__dirname,"../../output/review-unified-multiscale/gpu.json");
    fs.mkdirSync(path.dirname(output),{recursive:true});
    fs.writeFileSync(output,JSON.stringify(report,null,2)+"\n");
    console.log(output);
  } finally { await global.HDRFinisherElectronTestHarness.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
