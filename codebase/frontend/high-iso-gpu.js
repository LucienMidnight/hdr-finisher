/* global GPUTextureUsage, GPUBufferUsage, GPUShaderStage */
(() => {
  "use strict";

  const shaderDirectory = new URL("./high-iso/", document.currentScript.src);
  const NLM_ATLAS_HALO = 31;
  const NLM_SOURCE_HALO = 40;
  // Aligned to the quarter-size chroma lattice in cropBounds.
  const DEVELOP_HALO = 30;
  const COARSE_CHROMA_STEP = 4;
  const CORE_EDGE = 448;
  const GRADE_PLANE_LAYERS = 3;
  const rgbaBytes = 16;
  const texUsage = () => GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING |
    GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST;

  const gaussian = (r, sigma) => {
    const values = Array.from({ length: 2*r+1 }, (_, i) => Math.exp(-0.5 * ((i-r)/sigma)**2));
    const sum = values.reduce((a,b) => a+b);
    return values.map(x => x/sum);
  };
  const decl = (name, k) => `const ${name} = array<f32,${k.length}>(${k.map(x => x.toExponential()).join(",")});\n`;
  const fringeKernels = [["K125",5,1.25],["K14",6,1.4],["K085",4,.85]];
  const kernelSource = specs => specs.map(([k,r,s]) => decl(k,gaussian(r,s))).join("");
  const wgsl = async name => {
    const response = await fetch(new URL(`${name}.wgsl`, shaderDirectory));
    if (!response.ok) throw Error(`Denoise shader ${name}: HTTP ${response.status}`);
    return response.text();
  };
  const fringeShader = async () => kernelSource(fringeKernels) + await wgsl("fringe");
  const cleanFringeShader = async () => (await Promise.all([fringeShader(), wgsl("fringe-clean-grain")])).join("\n");
  const pilot = gaussian(9, 3);
  const sharedPilot = gaussian(6, 2);
  const pilotEnergy = k => k.reduce((s, x) => s + x*x, 0)**2;

  // 19 compare/exchanges, specialized to return only the fifth element.
  function median9() {
    const pairs = [[1,2],[4,5],[7,8],[0,1],[3,4],[6,7],[1,2],[4,5],[7,8],
      [0,3],[5,8],[4,7],[3,6],[1,4],[2,5],[4,7],[4,2],[6,4],[4,2]];
    return `fn median9(p: vec2i) -> vec4f {
      ${Array.from({length:9},(_,i)=>`var a${i} = textureLoad(input,
        reflect101(p+vec2i(${i%3-1},${Math.floor(i/3)-1})),0);`).join("\n")}
      ${pairs.map(([i,j],k)=>`let m${k} = min(a${i}, a${j});
        a${j} = max(a${i}, a${j}); a${i} = m${k};`).join("\n")}
      return a4;
    }\n`;
  }
  const b3 = [1, 4, 6, 4, 1].map(x => x/16);
  const b3x2 = Array(13).fill(0);
  for (let i=0; i<5; i++) for (let j=0; j<5; j++) b3x2[i+2*j] += b3[i]*b3[j];
  const annulus = [];
  for (let y=-4; y<=4; y++) for (let x=-4; x<=4; x++) {
    if (x*x+y*y>=10 && x*x+y*y<=17) annulus.push(`vec2i(${x},${y})`);
  }

  // Generate a straight-line Batcher network specialized to the annulus.
  // Only ranks N/2−1 and N/2 are used, so discard the other outputs and
  // any comparators that cannot reach them. The padded high inputs stay put.
  function annulusMedian(n) {
    const merge = (start,count,stride) => stride*2>=count ? [[start,start+stride]]
      : [...merge(start,count,stride*2),...merge(start+stride,count,stride*2),
        ...Array.from({length:count/(2*stride)-1},(_,i)=>[start+(2*i+1)*stride,start+(2*i+2)*stride])];
    const sort = (start,count) => count===1 ? [] : [
      ...sort(start,count/2),...sort(start+count/2,count/2),...merge(start,count,1),
    ];
    const lower = n/2-1, upper = n/2;
    const live = new Set([lower,upper]);
    const statements = [];
    for (const [i,j] of sort(0,2**Math.ceil(Math.log2(n))).reverse()) {
      if (j>=n || (!live.has(i) && !live.has(j))) continue;
      statements.push(`{ let lo = s${i}; let hi = s${j};` +
        (live.has(i)?` s${i} = min(lo,hi);`:"") + (live.has(j)?` s${j} = max(lo,hi);`:"") + " }");
      live.add(i);
      live.add(j);
    }
    const inputs = Array.from({length:n},(_,i)=>`var s${i} = (*samples)[${i}];`);
    return `fn middle(samples: ptr<function,array<vec3f,ANNULUS_N>>) -> vec3f {
      ${inputs.join("\n")}
      ${statements.reverse().join("\n")}
      return (s${lower}+s${upper})*0.5;
    }\n`;
  }

  function cropBounds([w, h], [x, y, cw, ch], developHalo = DEVELOP_HALO) {
    if (![w, h, x, y, cw, ch].every(Number.isSafeInteger) || Math.min(w,h)<64 ||
        Math.min(x,y)<0 || Math.min(cw,ch)<1 || x+cw>2*w || y+ch>2*h) {
      throw Error("Invalid high-ISO sensor tile");
    }
    const max = [w,h];
    const outer = (lo, hi, margin) => lo.map((v,i) => Math.max(0,v-margin))
      .concat(hi.map((v,i) => Math.min(max[i],v+margin)));
    const near = [Math.floor(x/2), Math.floor(y/2)];
    const far = [Math.ceil((x+cw)/2), Math.ceil((y+ch)/2)];
    const developed = outer(near,far,developHalo);
    if (developHalo) {
      // Half/quarter pooling must start on the same image grid across tiles.
      for (let i=0;i<2;i++) {
        developed[i] -= developed[i]%2;
        developed[i+2] = Math.min(max[i],developed[i+2]+developed[i+2]%2);
      }
    }
    // The impulse pass needs a valid NLM estimate one cell beyond each output
    // edge, including where independently cached filter tiles meet.
    const estimated = outer(developed.slice(0,2),developed.slice(2),1);
    // The search reads pilot centres to 30+9 cells and patch variances to
    // 30+1+8 cells. Add two cells for the median anchor and outer rim.
    const input = outer(developed.slice(0,2),developed.slice(2),NLM_SOURCE_HALO + 2);
    return { developed, estimated, input };
  }
  const sizeOf = ([x,y,r,b]) => [r-x,b-y];

  // The whole-sensor texture holds only non-overlapping NLM cores. A consumer
  // also needs its develop halo, so an incomplete cache is a hit only if every
  // contributing core has finished. Callers serialize writes and consumers.
  function filteredCoverage(frame, edge = CORE_EDGE) {
    const ready = new Set();
    const key = ([x,y]) => y * 2 * frame[0] + x;
    return {
      covers: bounds => Array.from(cores(frame, bounds, {edge})).every(core => ready.has(key(core))),
      remember(bounds) {
        const [x,y,w,h] = bounds;
        for (const core of cores(frame,bounds,{edge})) {
          if (core[0] >= x && core[1] >= y && core[0]+core[2] <= x+w && core[1]+core[3] <= y+h) {
            ready.add(key(core));
          }
        }
      },
    };
  }

  // Fit and viewports request the same sensor-lattice tiles, including when
  // only part of a tile is visible. Clipping is useful for a crop-only test.
  // Each tile's core is in native pixels and source bounds in packed cells.
  function* cores([packedW,packedH], [x,y,w,h], {edge = CORE_EDGE, clip = false} = {}) {
    if (!Number.isSafeInteger(edge) || edge<2 || edge%2) throw Error("Invalid high-ISO core edge");
    cropBounds([packedW,packedH],[x,y,w,h]);
    for (let j=Math.floor(y/edge)*edge; j<y+h; j+=edge) {
      for (let i=Math.floor(x/edge)*edge; i<x+w; i+=edge) {
        const left=clip?Math.max(i,x):i, top=clip?Math.max(j,y):j;
        const right=Math.min(i+edge,clip?x+w:2*packedW);
        const bottom=Math.min(j+edge,clip?y+h:2*packedH);
        yield [left,top,right-left,bottom-top];
      }
    }
  }

  const descriptor = (binding, type) => ({
    binding, visibility: GPUShaderStage.COMPUTE,
    ...(type === "texture" ? { texture: { sampleType: "unfilterable-float" } }
      : type === "target" || type === "planes" ? { storageTexture: {
        access: "write-only", format: "rgba32float", viewDimension: type === "planes" ? "2d-array" : "2d",
      } }
      : { buffer: { type } }),
  });
  async function kernel(device, module, entryPoint, descriptors, constants, workgroup = [8,8]) {
    const layout = device.createBindGroupLayout({ entries: descriptors.map(([n,t]) => descriptor(n,t)) });
    const pipeline = await device.createComputePipelineAsync({ label: `high-iso ${entryPoint}`,
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }), compute: { module, entryPoint, constants } });
    return (encoder, [w,h], bindings) => {
      const entries = descriptors.map(([binding,type]) => {
        const value = bindings[binding];
        return { binding, resource: ["texture", "target", "planes"].includes(type) ? value.createView() : { buffer: value } };
      });
      const pass = encoder.beginComputePass({ label: `high-iso ${entryPoint}` });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, device.createBindGroup({ layout, entries }));
      pass.dispatchWorkgroups(Math.ceil(w/workgroup[0]), Math.ceil(h/workgroup[1]));
      pass.end();
    };
  }
  async function compile(device, strongerHaloCleanup) {
    const module = async (label, code) => {
      const m = device.createShaderModule({ label, code });
      const errors = (await m.getCompilationInfo()).messages.filter(e => e.type === "error");
      if (errors.length) throw Error(`${label}: ${errors.map(e => `${e.lineNum} ${e.message}`).join("\n")}`);
      return m;
    };
    const [common, filter, staged, prepare, green, scene, coarse, grade, fringe] = await Promise.all([
      ...["nlm-common", "nlm-filter", "nlm-staged", "nlm-halo-pilot", "green", "scene", "coarse-chroma", "grade-planes"].map(wgsl),
      fringeShader(),
    ]);
    const [nlmPrep, nlm, cfaGreen, late, ...ahd] = await Promise.all([
      module("NLM guides", common + decl("K2",gaussian(8,2)) + decl("K3",pilot) + decl("K2Shared",sharedPilot) + median9() + prepare),
      module("NLM filter", common + filter + staged),
      module("Reconcile greens", decl("K08",gaussian(3,.8)) + green),
      module("Scene repairs", decl("K3",gaussian(12,3)) + decl("B3",b3) + decl("B3x2",b3x2) +
        kernelSource([["K075",3,.75],["K055",2,.55],["K16",7,1.6],["K07",3,.7]]) + fringe +
        `const ANNULUS_N = ${annulus.length};\nconst ANNULUS = array<vec2i,ANNULUS_N>(${annulus.join(",")});\n` +
        annulusMedian(annulus.length) + scene + coarse + grade),
      ...window.HDRHighIsoAhdSources().map((source,i) => module(`Float AHD ${i}`,source)),
    ]);
    const U = "uniform", T = "texture", S = "target", R = "read-only-storage", W = "storage";
    const specs = [];
    const add = (name, m, entry, bindings, constants, workgroup) =>
      specs.push([name, kernel(device,m,entry,bindings,constants,workgroup)]);
    const tuning = { SHARED_PILOT:strongerHaloCleanup };
    add("nlmAnchor",nlmPrep,"anchor",[[0,U],[1,T],[9,S],[10,S]],undefined,[16,8]);
    add("nlmH",nlmPrep,"bilateralHorizontal",[[0,U],[1,T],[2,S],[3,S],[6,S],[11,T],[12,T]],tuning,[16,8]);
    add("nlmV",nlmPrep,"bilateralVertical",[[0,U],[4,T],[5,T],[7,S],[8,S],[11,T],[12,T]],tuning,[16,8]);
    add("nlm",nlm,"nlm",[[0,U],[1,T],[2,T],[3,T],[4,R],[5,S],[6,S]],undefined,[16,8]);
    add("clampImpulse",nlm,"clampImpulse",[[0,U],[5,S],[7,T],[8,T]]);
    add("correctRows",cfaGreen,"correctRows",[[1,T],[3,S],[4,R]]);
    add("greenBlurX",cfaGreen,"greenBlurX",[[0,U],[1,T],[3,S]]);
    for (const name of ["greenBlurY","greenResidualX"]) add(name,cfaGreen,name,[[1,T],[2,T],[3,S]]);
    for (const name of ["greenResidual","reconcile"]) add(name,cfaGreen,name,[[0,U],[1,T],[2,T],[3,S]]);
    add("ahdGreen",ahd[0],"main",[[0,U],[1,T],[2,W],[3,W]],undefined,[16,16]);
    add("ahdVote",ahd[1],"main",[[0,U],[1,T],[2,R],[3,W],[4,R],[10,R]],undefined,[16,16]);
    add("ahdScene",ahd[2],"main",[[0,U],[1,T],[2,R],[3,R],[4,S],[10,R]],undefined,[16,16]);
    for (const [name, ins, uniform] of [
      ["fields",2,true],["mixGrain",3,true],["features",1,true],["tensors",1,false],
      ["tangentEndpoint",2,false],["speckEvidence",4,false],["repairSpecks",2,true],
      ["medianGuide",2,false],["guidedColour",4,true],
      ["chromaQuarter",2,false],["liftGuide",2,false],["poolGuide",1,false],
      ["guideResidual",1,false],["halfGuideNoise",2,false],
    ]) {
      add(name,late,name,[...(uniform?[[0,U]]:[]), ...Array.from({length:ins},(_,i)=>[i+1,T]),[5,S]]);
    }
    add("chromaHalf",late,"chromaHalf",[[0,U],[1,T],[2,T],[5,S],[7,S]]);
    for (const [i, axis] of [[0,0],[1,1]]) {
      add(`fieldsBlur${i}`,late,"fieldsBlur",[[1,T],[5,S]],{axis});
      add(`guideNoise${i}`,late,"guideNoise",[[1,T],[5,S]],{axis});
      for (const step of new Set([2,COARSE_CHROMA_STEP])) {
        add(`coarseBlur${step}_${i}`,late,"coarseBlur",[[1,T],[2,T],[5,S]],{axis,step});
      }
      for (let k=0;k<6;k++) add(`blur${k}_${i}`,late,"gaussian",[[1,T],[5,S]],{axis,kernel:k});
    }
    for (const band of [0,1,2]) {
      add(`coarseWiener${band}`,late,"coarseWiener",[[0,U],[1,T],[2,T],[3,T],[5,S]],
        {band,radiusBox:band === 0 ? 2 : 1});
    }
    add("repairFringe",late,"repairFringe",[[0,U],[1,T],[2,T],[3,T],[4,T],[5,S],[7,S]]);
    add("applyCoarse",late,"applyCoarse",[[0,U],[1,T],[2,T],[3,T],[4,T],[5,S],[7,S],[8,T],[9,T],[10,T],[11,T]]);
    add("full",late,"shadowGate",[[0,U],[1,T],[5,S]],{floorColour:0});
    add("gentle",late,"shadowGate",[[0,U],[1,T],[5,S]],{floorColour:.30});
    add("gradePlanes",late,"gradePlanes",[[0,U],[1,T],[2,T],[3,T],[4,T],[6,"planes"],[11,T]]);
    return Object.fromEntries(await Promise.all(specs.map(async ([k,v]) => [k,await v])));
  }

  function allocation(device, allocator, note) {
    const releases = new Map();
    function own(label, bytes, create) {
      const { overBytes } = allocator.enforceBudget({ incomingBytes: bytes });
      if (overBytes) throw Error(`High-ISO ${label} exceeds the available GPU budget`);
      const permit = allocator.reserve({ kind: "high-iso", bytes });
      try {
        const resource = create();
        note?.(allocator.usedBytes());
        releases.set(resource, () => { resource.destroy(); allocator.releaseReservation(permit); });
        return resource;
      } catch (error) { allocator.releaseReservation(permit); throw error; }
    }
    function drop(resource) { releases.get(resource)?.(); releases.delete(resource); }
    return {
      texture: (label,size) => own(label,size[0]*size[1]*(size[2] ?? 1)*rgbaBytes,() => device.createTexture({
        label: `high-iso ${label}`, size, format:"rgba32float", usage:texUsage(),
      })),
      buffer: (label, size, usage) => own(label,size,() => device.createBuffer({ label:`high-iso ${label}`,size,usage })),
      drop,
      close: () => { for (const v of releases.keys()) drop(v); },
    };
  }

  function bayerParams(cal, sourceShape, developed, estimated, input, energy) {
    const [w,h] = sizeOf(developed);
    const nlm = new ArrayBuffer(112);
    new Int32Array(nlm).set([...sourceShape,estimated[0]-input[0],estimated[1]-input[1],
      ...sizeOf(estimated),developed[0]-estimated[0],developed[1]-estimated[1]]);
    new Float32Array(nlm).set([...cal.noiseA,...cal.noiseB,...cal.project,...cal.neutral,energy],8);
    const green = new ArrayBuffer(48);
    new Float32Array(green).set([...cal.noiseA,...cal.noiseB]);
    new Uint32Array(green).set(cal.cfa.flatMap((v,i)=>v===1?[i]:[]),8);
    const ahd = new ArrayBuffer(22*16);
    new Uint32Array(ahd).set([2*w,2*h]);
    new Uint32Array(ahd).set(cal.cfa,8);
    const a = new Float32Array(ahd);
    a.set(cal.noiseB,16); a.set(cal.noiseA,20); a.set(cal.whiteBalance,24); a.set(cal.inverseRange,36);
    cal.acescg.forEach((row,i)=>a.set(row,40+4*i)); cal.lab.forEach((row,i)=>a.set(row,52+4*i));
    return { nlm,green,ahd };
  }

  function sceneParams(cal, developed, [x,y,cw,ch], cleanFringes) {
    const scene = new ArrayBuffer(160);
    const s = new Float32Array(scene);
    s.set([...cal.luma,cal.luma.reduce((x,y)=>x+y,0)]);
    cal.opponent.forEach((row,i)=>s.set(row,4+4*i));
    s.set(cal.varianceLuma,12); s.set([...cal.variance,cal.bandSigma],16); s[20]=cal.readSigmaY;
    s[21]=cleanFringes ? 1 : 0;
    new Int32Array(scene).set([x-2*developed[0],y-2*developed[1],cw,ch],24);
    cal.coarseSigma.forEach((sigma,i)=>s.set(sigma,28+4*i));
    return scene;
  }

  // Use the caller's WebGPU device and allocator. No lens, rotation,
  // calibration gain, display transform or Grade adjustment is applied here.
  async function create(device, allocator, {strongerHaloCleanup = false} = {}) {
    const energy = pilotEnergy(strongerHaloCleanup ? sharedPilot : pilot);
    const pipeline = await compile(device,strongerHaloCleanup);
    const persistent = allocation(device,allocator);
    let closed = false;
    let sessions = 0;
    const uniform = () => GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
    const storage = () => GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    const lut = new Float32Array(61*61);
    for (let y=-30;y<=30;y++) for (let x=-30;x<=30;x++) {
      lut[(y+30)*61+x+30] = 6*(1-Math.exp(-(x*x+y*y)/(strongerHaloCleanup ? 16 : 36)));
    }
    const lab = new Float32Array(65536);
    const f = Math.fround;
    for (let i=0;i<lab.length;i++) {
      const value = f(i/65535);
      lab[i] = value>f(.008856) ? Math.pow(value,f(1/3)) : f(f(f(7.787)*value)+f(16/116));
    }
    let lutBuffer, labBuffer;
    try {
      lutBuffer = persistent.buffer("pilot overlap",lut.byteLength,storage());
      labBuffer = persistent.buffer("AHD Lab",lab.byteLength,storage());
      device.queue.writeBuffer(lutBuffer,0,lut); device.queue.writeBuffer(labBuffer,0,lab);
    } catch (error) { persistent.close(); throw error; }

    const signalCheck = signal => signal?.throwIfAborted();
    const batch = async (label, record, encode, signal) => {
      signalCheck(signal);
      device.pushErrorScope("validation");
      const start = performance.now();
      let error;
      try {
        const encoder = device.createCommandEncoder({ label });
        encode(encoder);
        device.queue.submit([encoder.finish()]);
      } catch (e) { error = e; }
      const fault = await device.popErrorScope();
      if (error || fault) throw error ?? new Error(fault.message);
      await device.queue.onSubmittedWorkDone();
      if (record) record(label,performance.now()-start);
      signalCheck(signal);
    };
    // Only one developed shape is retained during a Fit build. The caller
    // serializes tile submissions and releases this workspace with the Fit job.
    function createFitScratch() {
      const scratch = allocation(device,allocator);
      const free = new Map(), sizes = new Map();
      let shape, active = false;
      return {
        begin(sceneShape) {
          if (active) throw Error("High-ISO Fit scratch already in use");
          if (shape !== String(sceneShape)) {
            scratch.close(); free.clear(); sizes.clear();
            shape = String(sceneShape);
          }
          active = true;
          const busy = new Set();
          return {
            texture(label,size) {
              const key = String(size);
              const available = free.get(key);
              const resource = available?.pop() ?? scratch.texture(label,size);
              sizes.set(resource,key);
              busy.add(resource);
              return resource;
            },
            drop(resource) {
              if (!busy.delete(resource)) return;
              const key = sizes.get(resource);
              if (!free.has(key)) free.set(key,[]);
              free.get(key).push(resource);
            },
            close() {
              for (const resource of busy) this.drop(resource);
              active = false;
            },
          };
        },
        close() { scratch.close(); free.clear(); sizes.clear(); },
      };
    }
    // frame: packed width/height. core: unrotated native [x, y, w, h].
    // readPacked gets absolute packed [left, top, right, bottom] bounds and
    // returns signed Float32 RGGB cells and a matching optional row profile.
    // The caller owns the returned pre-gate tile and each gated result.
    async function prepareTile({ frame, core, calibration, sceneCalibration, readPacked, gpuSource,
      filteredCache, onlyFilter = false, gradePlanes, timing, capture,
      signal, memory, fitScratch, cleanFringes = true }) {
      if (closed) throw Error("High-ISO GPU module is closed");
      if (onlyFilter) {
        if (!filteredCache) throw Error("A High-ISO filtered-only tile needs a destination");
        if (filteredCache.coverage.covers(core)) return;
      }
      const bounds = cropBounds(frame,core,onlyFilter ? 0 : DEVELOP_HALO);
      const {developed} = bounds;
      const packedShape = sizeOf(developed);
      const reuse = !onlyFilter && filteredCache?.coverage.covers([...developed.slice(0,2),...packedShape].map(n=>2*n));
      // The unfiltered branch needs only the develop context, not the extra
      // search/guide context beyond it.
      const input = reuse ? developed : bounds.input;
      const rawShape = sizeOf(input);
      const sceneShape = packedShape.map(n=>n*2), coreShape = core.slice(2);
      const estimateShape = sizeOf(bounds.estimated);
      const atlas = estimateShape.map(n=>n+2*NLM_ATLAS_HALO);
      const prepShape = [atlas[0],atlas[1]+18];
      if (Math.max(...sceneShape,...rawShape,...prepShape)>device.limits.maxTextureDimension2D ||
          sceneShape[0]*sceneShape[1]*4>Math.min(device.limits.maxBufferSize,device.limits.maxStorageBufferBindingSize) ||
          Math.ceil(Math.max(...sceneShape,...prepShape)/8)>device.limits.maxComputeWorkgroupsPerDimension) {
        throw Error("High-ISO Bayer tile exceeds a WebGPU device limit");
      }
      const tile = allocation(device,allocator,memory);
      const retained = allocation(device,allocator,memory);
      const uniforms = bayerParams(calibration,rawShape,developed,bounds.estimated,input,energy);
      const localPackedCore = [Math.floor(core[0]/2)-developed[0],Math.floor(core[1]/2)-developed[1],
        Math.ceil((core[0]+core[2])/2)-Math.floor(core[0]/2), Math.ceil((core[1]+core[3])/2)-Math.floor(core[1]/2)];
      const localRawCore = [localPackedCore[0]+developed[0]-input[0],localPackedCore[1]+developed[1]-input[1],
        ...localPackedCore.slice(2)];
      const localSceneCore = [core[0]-2*developed[0],core[1]-2*developed[1],...coreShape];
      const report = async (key, t, rect = localSceneCore) => {
        if (capture) await capture(key, t, rect);
      };
      const stage = (label, encode) => batch(label,timing,encode,signal);
      let prepared, gateParams, planes, scratch;
      sessions++;
      try {
        const start = performance.now();
        signalCheck(signal);
        if (!onlyFilter && !capture) scratch = fitScratch?.begin(sceneShape);
        const combined = scratch && reuse;
        const inputCopies = [];
        let raw = tile.texture("packed Bayer",rawShape);
        let rows = null;
        if (gpuSource) {
          const uploaded = raw;
          if (gpuSource.rows) rows = tile.buffer("row offsets",rawShape[1]*rgbaBytes,storage());
          const copyInput = e => {
            e.copyTextureToTexture({texture:gpuSource.texture,origin:input.slice(0,2)}, {texture:uploaded}, rawShape);
            if (rows) e.copyBufferToBuffer(gpuSource.rows,input[1]*rgbaBytes,rows,0,rows.size);
          };
          if (combined) inputCopies.push(copyInput);
          else {
            const e = device.createCommandEncoder();
            copyInput(e);
            device.queue.submit([e.finish()]);
          }
        } else {
          const body = await readPacked(input,signal);
          signalCheck(signal);
          timing?.("source",performance.now()-start);
          if (!(body.packed instanceof Float32Array) || body.packed.length !== rawShape[0]*rawShape[1]*4 ||
              (body.rows != null && (!(body.rows instanceof Float32Array) || body.rows.length !== rawShape[1]*4))) {
            throw Error("Invalid high-ISO Bayer region or row profile");
          }
          const writing = performance.now();
          device.queue.writeTexture({texture:raw},body.packed,{bytesPerRow:rawShape[0]*rgbaBytes},rawShape);
          if (timing) {
            await device.queue.onSubmittedWorkDone();
            timing("upload",performance.now()-writing);
          }
          if (body.rows) {
            rows = tile.buffer("row offsets",body.rows.byteLength,storage());
            device.queue.writeBuffer(rows,0,body.rows);
          }
        }
        if (rows) {
          const corrected = tile.texture("row-corrected Bayer",rawShape);
          const uncorrected = raw;
          const correct = e=>pipeline.correctRows(e,rawShape,{1:uncorrected,3:corrected,4:rows});
          if (combined) inputCopies.push(correct);
          else {
            await stage("row offsets",correct);
            tile.drop(uncorrected); tile.drop(rows);
          }
          raw = corrected;
        }
        await report("corrected",raw,localRawCore);
        const config = {};
        for (const [key,buffer] of Object.entries(uniforms)) {
          config[key] = tile.buffer(key,buffer.byteLength,uniform());
          device.queue.writeBuffer(config[key],0,buffer);
        }
        const filtered = tile.texture("NLM result",packedShape);
        if (reuse) {
          const copyFiltered = e=>e.copyTextureToTexture(
            {texture:filteredCache.texture,origin:developed.slice(0,2)}, {texture:filtered}, packedShape);
          if (combined) inputCopies.push(copyFiltered);
          else await stage("reuse Bayer NLM",copyFiltered);
        } else {
          const rawAtlas = tile.texture("NLM samples",atlas);
          const variance = tile.texture("NLM variance",atlas);
          const coarse = tile.texture("NLM pilot",atlas);
          const h2 = tile.texture("NLM horizontal variance",prepShape);
          const h3 = tile.texture("NLM horizontal pilot",prepShape);
          const guide = tile.texture("NLM median anchor",rawShape);
          const scale = tile.texture("NLM anchor range scale",rawShape);
          await stage("Bayer NLM",e=>{
            pipeline.nlmAnchor(e,rawShape,{0:config.nlm,1:raw,9:guide,10:scale});
            const extra = {11:guide,12:scale};
            pipeline.nlmH(e,prepShape,{0:config.nlm,1:raw,2:h2,3:h3,6:rawAtlas,...extra});
            pipeline.nlmV(e,atlas,{0:config.nlm,4:h2,5:h3,7:variance,8:coarse,...extra});
            // The horizontal guide intermediates are dead after nlmV. Reuse
            // their storage for the colour fit and light/confidence.
            pipeline.nlm(e,estimateShape,{0:config.nlm,1:rawAtlas,2:variance,3:coarse,4:lutBuffer,5:h2,6:h3});
            pipeline.clampImpulse(e,packedShape,{0:config.nlm,5:filtered,7:h2,8:h3});
            if (filteredCache && core.every(n=>n%2===0)) {
              e.copyTextureToTexture({texture:filtered,origin:localPackedCore.slice(0,2)},
                {texture:filteredCache.texture,origin:core.slice(0,2).map(n=>n/2)},localPackedCore.slice(2));
            }
          });
          if (filteredCache && core.every(n=>n%2===0)) filteredCache.coverage.remember(core);
          for (const t of [rawAtlas,variance,coarse,h2,h3,guide,scale]) tile.drop(t);
        }
        if (onlyFilter) {
          retained.close();
          sessions--;
          return;
        }
        await report("nlm",filtered,localPackedCore);

        const configureScene = async () => {
          const modelStart = performance.now();
          const sceneCal = sceneCalibration ? {...calibration, ...await sceneCalibration} : calibration;
          signalCheck(signal);
          if (sceneCalibration) timing?.("scene model wait",performance.now()-modelStart);
          const scene = sceneParams(sceneCal,developed,core,cleanFringes);
          gateParams = config.scene = retained.buffer("scene",scene.byteLength,uniform());
          device.queue.writeBuffer(config.scene,0,scene);
        };
        const tempTile = scratch ?? tile;
        // In a Fit batch, pooled outputs can be recycled after their last
        // encoded read. Other resources stay alive until the submission ends.
        const done = resource => { if (!scratch) tile.drop(resource); };
        function* develop() {
          // A filtered-cache hit already read the exact develop rectangle.
          // Otherwise crop that same context out of the larger search input.
          const original = reuse ? raw : tempTile.texture("untreated Bayer context",packedShape);
          const g0 = tempTile.texture("green horizontal",packedShape);
          const g1 = tempTile.texture("green vertical",packedShape);
          const both = [original,filtered];
          const green = both.map(()=>tempTile.texture("reconciled Bayer",packedShape));
          yield ["green reconciliation",e=>{
            if (!reuse) e.copyTextureToTexture({texture:raw,origin:[developed[0]-input[0],developed[1]-input[1]]},
              {texture:original},packedShape);
            both.forEach((src,i)=>{
              const next = (name,prev,dst)=>pipeline[name](e,packedShape,{0:config.green,1:src,2:prev,3:dst});
              next("greenBlurX",null,g0); next("greenBlurY",g0,g1); next("greenResidual",g1,g0);
              next("greenResidualX",g0,g1); next("reconcile",g1,green[i]);
            });
          }];
          for (const t of [g0,g1]) tempTile.drop(t);
          if (!reuse) tempTile.drop(original);
          done(raw); done(filtered);
          const [untreated, developedRgb] = both.map(()=>tempTile.texture("ACEScg sensor context",sceneShape));
          const ahdBytes = sceneShape[0]*sceneShape[1]*4;
          const [gh,gv,votes] = ["AHD horizontal","AHD vertical","AHD votes"].map(n=>tile.buffer(n,ahdBytes,storage()));
          yield ["float AHD",e=>{
            for (const [i,dst] of [untreated,developedRgb].entries()) {
              // The outer two pixels of the C interpolation planes are zero.
              e.clearBuffer(gh); e.clearBuffer(gv);
              pipeline.ahdGreen(e,sceneShape,{0:config.ahd,1:green[i],2:gh,3:gv});
              pipeline.ahdVote(e,sceneShape,{0:config.ahd,1:green[i],2:gh,3:votes,4:labBuffer,10:gv});
              pipeline.ahdScene(e,sceneShape,{0:config.ahd,1:green[i],2:gh,3:votes,4:dst,10:gv});
            }
          }];
          for (const t of green) tempTile.drop(t);
          for (const buf of [gh,gv,votes]) done(buf);
          yield ["untreated",untreated]; yield ["developed",developedRgb];
          yield ["scene calibration"];

          const sceneTex = name=>tempTile.texture(name,sceneShape);
          const field = sceneTex("luminance fields"), blurred = sceneTex("blurred luminance fields");
          const temp = sceneTex("separable blur"), mixed = sceneTex("fine grain blend");
          const run = (e,name,ins,dst,shape=sceneShape)=>pipeline[name](e,shape,{
            ...Object.fromEntries(ins.map((x,i)=>[i+1,x])),0:config.scene,5:dst,
          });
          const blur = (e,k,src,dst,scratch=temp)=> {
            run(e,`blur${k}_0`,[src],scratch); run(e,`blur${k}_1`,[scratch],dst);
          };
          yield ["fine grain and guides",e=>{
            run(e,"fields",[developedRgb,untreated],field);
            run(e,"fieldsBlur0",[field],temp); run(e,"fieldsBlur1",[temp],blurred);
            run(e,"mixGrain",[developedRgb,field,blurred],mixed);
          }];
          tempTile.drop(developedRgb);
          if (!gradePlanes) for (const t of [untreated,field]) tempTile.drop(t);
          yield ["mixed",mixed];
          const features = sceneTex("unrepaired luma and chroma"), work = sceneTex("colour scratch");
          const tensors = sceneTex("edge tensors"), shoulders = sceneTex("chroma shoulders");
          const fringe = sceneTex("fringe repair");
          yield ["fringe repair",e=>{
            run(e,"features",[mixed],features);
            blur(e,0,features,work); run(e,"tensors",[work],tensors);
            blur(e,1,tensors,work);
            if (cleanFringes) blur(e,2,features,shoulders);
            pipeline.repairFringe(e,sceneShape,{
              0:config.scene,1:mixed,2:features,3:work,4:shoulders,5:fringe,7:tensors,
            });
            // Keep the two luminance endpoints in the old blur scratch.
            // The following colour passes borrow work for their separable blurs.
            pipeline.tangentEndpoint(e,sceneShape,{1:mixed,2:tensors,5:temp});
          }];
          yield ["fringe",fringe];
          if (capture) yield ["tangent endpoints",temp];
          const repaired = sceneTex("repaired chroma");
          yield ["speck repair",e=>{
            blur(e,3,features,tensors,work); blur(e,4,features,shoulders,work);
            run(e,"speckEvidence",[mixed,features,tensors,shoulders],work);
            run(e,"repairSpecks",[fringe,work],repaired);
          }];
          for (const t of [mixed,fringe,shoulders]) tempTile.drop(t);
          yield ["repaired",repaired];
          const guided = sceneTex("guided colour");
          yield ["guided colour",e=>{
            run(e,"features",[repaired],features);
            blur(e,5,features,tensors,work); run(e,"medianGuide",[features,tensors],work);
            run(e,"guidedColour",[repaired,work,features,blurred],guided);
          }];
          for (const t of [repaired,tensors,work]) tempTile.drop(t);

          const half = packedShape, quarter = half.map(n=>Math.ceil(n/2));
          const make = (name,shape)=>tempTile.texture(name,shape);
          const halfChroma = make("half chroma and variance",half);
          const halfWork = make("half chroma scratch",half);
          const halfLow = make("half chroma lowpass",half);
          const halfGuide = make("half chromaticity guide",half);
          const quarterChroma = make("quarter chroma and variance",quarter);
          const quarterWork = make("quarter chroma scratch",quarter);
          const quarterLow = make("quarter chroma lowpass",quarter);
          const quarterGuide = make("quarter chromaticity guide",quarter);
          const band3Deltas = make("band 3 deltas",quarter);
          const normalized = sceneTex("chroma lift guide");
          yield ["coarse chroma lift guide",e=>{
            run(e,"features",[guided],features);
            pipeline.chromaHalf(e,half,{0:config.scene,1:features,2:blurred,5:halfChroma,7:quarterLow});
            run(e,"liftGuide",[features,quarterLow],normalized);
            run(e,"poolGuide",[normalized],halfWork,half);
            run(e,"poolGuide",[halfWork],quarterLow,quarter);
            run(e,"guideResidual",[quarterLow],quarterWork,quarter);
            run(e,"guideNoise0",[quarterWork],quarterChroma,quarter);
            run(e,"guideNoise1",[quarterChroma],quarterGuide,quarter);
            run(e,"halfGuideNoise",[halfWork,quarterGuide],halfGuide,half);
          }];
          if (!gradePlanes) tempTile.drop(blurred);
          // Reuse guide and lowpass intermediates for the separable taps
          // and final band sums. The layout still uses four half and five
          // quarter textures, with no added passes.
          yield ["coarse chroma bands",e=>{
            const lowpass = (step,src,tmp,dst,guide,shape)=>{
              run(e,`coarseBlur${step}_0`,[src,guide],tmp,shape);
              run(e,`coarseBlur${step}_1`,[tmp,guide],dst,shape);
            };
            lowpass(2,halfChroma,halfWork,halfLow,halfGuide,half);
            run(e,"coarseWiener0",[halfChroma,halfLow,halfGuide],halfWork,half);
            run(e,"chromaQuarter",[halfLow,halfChroma],quarterChroma,quarter);
            lowpass(2,quarterChroma,quarterWork,quarterLow,quarterGuide,quarter);
            run(e,"coarseWiener1",[quarterChroma,quarterLow,quarterGuide],band3Deltas,quarter);
            lowpass(COARSE_CHROMA_STEP,quarterLow,quarterWork,quarterChroma,quarterGuide,quarter);
            run(e,"coarseWiener2",[quarterLow,quarterChroma,band3Deltas],quarterWork,quarter);
          }];
          for (const t of [halfChroma,halfLow,quarterChroma,quarterLow,band3Deltas]) tempTile.drop(t);
          prepared = retained.texture("pre-gate ACEScg and Y guide",coreShape);
          const extra = make("extra slider corrections",coreShape);
          yield ["coarse chroma lift",e=>pipeline.applyCoarse(e,coreShape,{
            0:config.scene,1:features,2:normalized,3:halfGuide,4:quarterGuide,5:prepared,
            7:extra,8:guided,9:halfWork,10:quarterWork,11:temp,
          })];
          for (const t of [guided,features,normalized,temp,halfGuide,quarterGuide,halfWork,quarterWork]) tempTile.drop(t);
          yield ["pre_gate",prepared,[0,0,...coreShape]];
          yield ["extra",extra,[0,0,...coreShape]];
          if (gradePlanes) {
            planes = retained.texture("live slider planes", [...coreShape,GRADE_PLANE_LAYERS]);
            yield ["Grade slider planes",e=> pipeline.gradePlanes(e,coreShape,{
              0:config.scene,1:prepared,2:untreated,3:field,4:blurred,6:planes,11:extra,
            })];
          }
        }
        if (scratch) {
          // The Bayer search can overlap the scene fit. Join it here so
          // demosaic and the scene passes can share one Fit submission.
          await configureScene();
          await stage("late Bayer development",encoder=>{
            for (const encode of inputCopies) encode(encoder);
            for (const [,encode] of develop()) if (typeof encode === "function") encode(encoder);
          });
        } else {
          for (const [name,work,rect] of develop()) {
            if (name === "scene calibration") await configureScene();
            else if (typeof work === "function") await stage(name,work);
            else await report(name,work,rect);
          }
        }
        if (gradePlanes && !capture) retained.drop(prepared);
      } catch (error) {
        await device.queue.onSubmittedWorkDone().catch(()=>{});
        retained.close(); sessions--; throw error;
      } finally {
        // Each submitted batch was awaited, including in the error path.
        scratch?.close();
        tile.close();
      }
      let disposed = false;
      let activeGates = 0;
      return Object.freeze({
        texture: gradePlanes && !capture ? null : prepared, planes, core: Object.freeze([...core]),
        async gate(mode, options = {}) {
          if (disposed || (gradePlanes && !capture) || !["full","gentle"].includes(mode)) throw Error("Unavailable high-ISO gate");
          activeGates++;
          const output = allocation(device,allocator,memory);
          try {
            const texture = output.texture(`shadow gate ${mode}`,coreShape);
            await batch(`shadow ${mode}`,options.timing??timing,
              e=>pipeline[mode](e,coreShape,{0:gateParams,1:prepared,5:texture}),options.signal??signal);
            return { texture, dispose: output.close };
          } catch (error) { output.close(); throw error; }
          finally {
            if (--activeGates===0 && disposed) retained.close();
          }
        },
        dispose() {
          if (disposed) return;
          disposed = true; sessions--;
          if (!activeGates) retained.close();
        },
      });
    }
    return Object.freeze({ prepareTile, createFitScratch, close() {
      if (sessions) throw Error("Release the prepared high-ISO tiles before closing");
      if (!closed) { closed = true; persistent.close(); }
    } });
  }

  window.HDRHighIsoGpu = Object.freeze({ create, cores, cropBounds, filteredCoverage, CORE_EDGE, GRADE_PLANE_LAYERS,
    cleanFringeShader });
})();
