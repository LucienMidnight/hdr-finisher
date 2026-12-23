/* global GPUTextureUsage, GPUBufferUsage, GPUShaderStage */
(() => {
  "use strict";
  const shader = new URL("./high-iso/grade-render.wgsl", document.currentScript.src);
  const planes = 5;
  const pixelBytes = planes * 16;
  const compactPixelBytes = planes * 8;
  const displayTileWidth = 512;
  const displayTileHeight = 256;
  const maxDiskBytes = 96 * 1024**2;
  const transferBytes = 4 * 1024**2;
  const cacheKeyHeader = "X-High-Iso-Cache-Key";
  const end = rect => [rect.x + rect.width, rect.y + rect.height];
  const rect = (x, y, width, height) => ({ x, y, width, height });
  const extent = ({width, height}) => [width, height];
  const fields = ({x, y, width, height}) => [x, y, width, height];
  const cancel = () => new DOMException("Deep Clean preview was replaced.", "AbortError");
  const covers = (outer, inner) => outer.x <= inner.x && outer.y <= inner.y
    && outer.x + outer.width >= inner.x + inner.width && outer.y + outer.height >= inner.y + inner.height;

  function intersect(a,b) {
    const x=Math.max(a.x,b.x), y=Math.max(a.y,b.y);
    const [ar,ab]=end(a), [br,bb]=end(b);
    return rect(x,y,Math.min(ar,br)-x,Math.min(ab,bb)-y);
  }

  const nonempty = area => area.width > 0 && area.height > 0;

  function clippedReductionInput(core, parts) {
    // Match the shader's float32 output-to-input coordinates before taking
    // integer support. Cropping the remap must not drop a fractional tap.
    const sample = (pixel, scale) => Math.fround(pixel * Math.fround(scale));
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const {part,sx,sy} of parts) {
      const [r,b] = end(part);
      left = Math.min(left,Math.floor(sample(part.x,sx)));
      top = Math.min(top,Math.floor(sample(part.y,sy)));
      right = Math.max(right,Math.ceil(sample(r,sx)));
      bottom = Math.max(bottom,Math.ceil(sample(b,sy)));
    }
    return intersect(core,rect(left,top,right-left,bottom-top));
  }

  function transform(tile, flip, width, height) {
    const {x,y} = tile, [right,bottom] = end(tile);
    if (flip === 3) return rect(width-right,height-bottom,tile.width,tile.height);
    if (flip === 5) return rect(y,width-right,tile.height,tile.width);
    if (flip === 6) return rect(height-bottom,x,tile.height,tile.width);
    return tile;
  }

  // The network may split a length, header, row or band at any byte.
  function readerFor(stream) {
    const reader = stream.getReader();
    let pending, offset = 0;
    return {
      async read(target) {
        for (let at = 0; at < target.length;) {
          if (!pending || offset === pending.length) {
            const next = await reader.read();
            if (next.done) throw Error("Deep Clean Bayer stream ended early.");
            pending = next.value;
            offset = 0;
          }
          const count = Math.min(target.length - at, pending.length - offset);
          target.set(pending.subarray(offset, offset+count),at);
          at += count;
          offset += count;
        }
        return target;
      },
      async finish() {
        if (offset !== pending?.length || !(await reader.read()).done) throw Error("Invalid Deep Clean Bayer stream length.");
      },
      close: () => reader.cancel().catch(() => {}),
    };
  }

  async function readJsonFrame(input) {
    const len = new DataView((await input.read(new Uint8Array(4))).buffer).getUint32(0,true);
    if (!len || len > 65536 || len % 4) throw Error("Invalid Deep Clean source frame.");
    const bytes = await input.read(new Uint8Array(len));
    return { bytes, value:JSON.parse(new TextDecoder().decode(bytes)) };
  }

  const programs = new WeakMap();
  function pipelines(device) {
    if (!programs.has(device)) programs.set(device, (async () => {
      const response = await fetch(shader);
      if (!response.ok) throw Error("Deep Clean Grade shader could not be loaded.");
      const { grid, remap } = window.HDRLensGridShader;
      const module = device.createShaderModule({ code: await response.text() + grid + remap });
      const errors = (await module.getCompilationInfo()).messages.filter(m => m.type === "error");
      if (errors.length) throw Error(errors.map(m => m.message).join("\n"));
      const layoutEntries = {
        0: {texture:{sampleType:"unfilterable-float",viewDimension:"2d-array"}},
        1: {storageTexture:{format:"rgba32float",viewDimension:"2d-array"}},
        2: {storageTexture:{format:"rgba16float"}},
        3: {buffer:{type:"storage"}},
        4: {buffer:{type:"storage"}},
        6: {buffer:{type:"uniform"}},
        9: {buffer:{type:"read-only-storage"}},
      };
      const entries = { orient:[0,1,6], geometry:[0,1,6], lens:[0,1,6,9], reduce:[0,3,6], reduceCompact:[0,4,6],
        native:[0,2,6], reduced:[2,3,6], reducedCompact:[2,4,6] };
      return Object.fromEntries(await Promise.all(Object.entries(entries).map(async ([entryPoint, bindings]) => {
        const layout = device.createBindGroupLayout({ entries:bindings.map(binding =>
          ({ binding, visibility:GPUShaderStage.COMPUTE, ...layoutEntries[binding] })) });
        const pipeline = await device.createComputePipelineAsync({
          layout:device.createPipelineLayout({bindGroupLayouts:[layout]}), compute:{module,entryPoint},
        });
        return [entryPoint, {layout,pipeline}];
      })));
    })());
    return programs.get(device);
  }

  function open(renderer, url, signal, {width, height, geometry, cleanFringes = true, strongerHaloCleanup = false, beforeDeliveryTile}) {
    let scene, sceneWidth, sceneHeight, geometryKey;
    function selectGeometry(value) {
      scene = value && window.HDRGeometryResample.scenePlan(width,height,value);
      sceneWidth = scene?.width ?? width;
      sceneHeight = scene?.height ?? height;
      geometryKey = JSON.stringify(value);
    }
    selectGeometry(geometry);
    const {device,gpuAllocator} = renderer;
    const retained = [];
    let module;
    const owned = (resource, reservation) => ({
      resource, release() { resource.destroy(); gpuAllocator.releaseReservation(reservation); },
    });
    const reserve = async (name, bytes, create, context, options) => {
      const reservation = await renderer.reserveDenoiseGpu(name, {highIso:bytes}, context, options);
      try { return owned(create(),reservation); }
      catch (error) { gpuAllocator.releaseReservation(reservation); throw error; }
    };
    const texture = (name, size, format, bytes, extra = 0, context, options) => reserve(name, bytes, () =>
      device.createTexture({ label:name, size, format, usage:GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST | extra }), context, options);
    const buffer = (name, size, usage, context, options) => reserve(name, size, () =>
      device.createBuffer({label:name,size,usage}), context, options);
    let header = {width,height,gain:1};
    let frame, calibration, sceneCalibration, flip, gpuSource, kernels, lensUpload, sensor;
    const adapter = JSON.stringify([renderer.adapterInfo?.vendor,renderer.adapterInfo?.architecture,
      renderer.adapterInfo?.device,navigator.userAgent]);
    const cacheUrl = (w,h) => url + "/fit-cache?" + new URLSearchParams({width:w,height:h,
      adapter: `halo-${strongerHaloCleanup ? "shared" : "dual"}:${cleanFringes ? "guarded-fringes" : "no-fringes"}:${adapter}`.slice(0,512)});
    const cacheable = (w,h) => !scene && w > 0 && h > 0 && pixelBytes*w*h <= maxDiskBytes;
    async function prepareRender() { kernels ??= await pipelines(device); }
    function prepareSensor(action) {
      sensor ??= loadSensor(action).catch(error=>{ sensor = null; throw error; });
      return sensor;
    }
    async function prepareDevelop(action) {
      await prepareSensor(action);
      signal.throwIfAborted();
      module ??= await window.HDRHighIsoGpu.create(device,gpuAllocator,{strongerHaloCleanup});
    }
    async function warm(w,h,current) {
      if (!current()) return;
      // A disk hit should never trigger a redundant RAW decode. HEAD checks
      // only the expected Fit identity, then the draw validates the bytes.
      if (cacheable(w,h)) {
        const response = await fetch(cacheUrl(w,h),{method:"HEAD",signal}).catch(()=>null);
        if (response?.status === 200 || !current()) return;
      }
      return prepareSensor();
    }
    async function installLens(lens, context) {
      let next;
      if (lens) {
        next = await buffer("High ISO lens grid",lens.values.byteLength,GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,context);
        device.queue.writeBuffer(next.resource,0,lens.values);
        lens.buffer = next.resource;
      }
      lensUpload?.release();
      lensUpload = next;
      header.lens = lens;
    }
    async function loadSensor(action) {
      const start = performance.now();
      const compilation = prepareRender();
      void compilation.catch(()=>{});
      const response = await fetch(url, { signal, headers: globalThis.HDRDiagnostics?.headers?.(action) });
      if (!response.ok) throw Object.assign(new Error((await response.json().catch(() => null))?.detail ||
        "Deep Clean Bayer preparation failed."), {status: response.status});
      const input = readerFor(response.body);
      let sceneOwnsReader = false;
      try {
        const {bytes:headerBytes,value} = await readJsonFrame(input);
        const len = headerBytes.byteLength;
        header = value;
        const [w,h] = header.frame;
        if (header.width !== width || header.height !== height) {
          throw Error("The Deep Clean Bayer source changed during RAW development.");
        }
        const validFlip = [0,3,5,6].includes(header.flip);
        const rotated = header.flip === 5 || header.flip === 6;
        if (!validFlip || ![w,h].every(x => Number.isSafeInteger(x) && x >= 64 && x <= device.limits.maxTextureDimension2D)
            || header.width !== 2*(rotated ? h : w) || header.height !== 2*(rotated ? w : h)
            || !(header.gain > 0 && Number.isFinite(header.gain))) throw Error("Invalid Deep Clean Bayer dimensions.");
        if (header.lens) {
          const bytes = header.lens.floats * 4;
          if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > device.limits.maxStorageBufferBindingSize) {
            throw Error("Invalid Deep Clean Lensfun grid size.");
          }
          const prefix = new Uint8Array(4+len+bytes);
          new DataView(prefix.buffer).setUint32(0,len,true);
          prefix.set(headerBytes,4);
          await input.read(prefix.subarray(4+len));
          await installLens(window.HDRBayerLensGrid.readPreparation(prefix.buffer).lens, action);
        }
        const source = await texture("High ISO packed Bayer",[w,h],"rgba32float",w*h*16);
        retained.push(source);
        gpuSource = { texture:source.resource };
        const startUpload = performance.now();
        const band = new Uint8Array(w*16*32);
        for (let y=0;y<h;y+=32) {
          const count = Math.min(32,h-y);
          signal.throwIfAborted();
          await input.read(band.subarray(0,count*w*16));
          device.queue.writeTexture({texture:source.resource,origin:[0,y]},band,{bytesPerRow:w*16},[w,count]);
          if ((y+32) % 256 === 0) await device.queue.onSubmittedWorkDone();
        }
        const uploadMs = performance.now()-startUpload;
        let rowsMs = 0;
        if (header.hasRows) {
          const rows = await buffer("High ISO Sony rows",h*16,GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
          retained.push(rows);
          gpuSource.rows = rows.resource;
          const data = await input.read(new Uint8Array(h*16+8));
          device.queue.writeBuffer(rows.resource,0,data,0,h*16);
          rowsMs = new DataView(data.buffer).getFloat64(h*16,true);
        }
        // Search and demosaic can run while the CPU fits the scene model.
        // Keep consuming the same response, but give the tiles a separate
        // dependency on its validated footer before any scene processing.
        sceneCalibration = (async () => {
          try {
            const {value:{model,modelMs}} = await readJsonFrame(input);
            await input.finish();
            signal.throwIfAborted();
            const {variance,bandSigma,coarseSigma} = model ?? {};
            if (!Array.isArray(variance) || variance.length !== 3
                || ![...variance,bandSigma,modelMs].every(Number.isFinite)
                || !Array.isArray(coarseSigma) || coarseSigma.length !== 3
                || !coarseSigma.every(band => Array.isArray(band) && band.length === 2
                  && band.every(sigma => Number.isFinite(sigma) && sigma >= 0))) {
              throw Error("Invalid Deep Clean scene calibration.");
            }
            renderer.recordStage("high-iso-model",{durationMs:modelMs});
            return {variance,bandSigma,coarseSigma};
          } finally {
            await input.close();
          }
        })();
        void sceneCalibration.catch(()=>{});
        await device.queue.onSubmittedWorkDone();
        renderer.recordStage("high-iso-source", { durationMs:performance.now()-start, uploadMs,
          packedBytes:w*h*16, ...header.cpuMs, rows:rowsMs });
        await compilation;
        signal.throwIfAborted();
        ({frame,calibration,flip} = header);
        limit ??= Math.max(1,Math.floor(renderer.denoiseTileBudget()/tileBytes));
        sceneOwnsReader = true;
      } catch (error) {
        lensUpload?.release();
        lensUpload = null;
        retained.splice(0).forEach(item => item.release());
        gpuSource = null;
        throw error;
      } finally {
        if (!sceneOwnsReader) await input.close();
      }
    }

    const tileCache = new Map();
    const nativeRemaps = new Map();
    let remapBytes = 0;
    let remapWindow;
    let fitted = null;
    let fittedGuide = null;
    let displayed = null;
    let filteredCache, filteredUpload;
    let tail = Promise.resolve();
    let saveTimer, saveAbort, saveFlight;
    let foregroundRuns = 0;
    let foregroundFit = null;
    let closed = false;
    // Fit, native tiles and other Grade consumers share one GPU source. Keep
    // cache eviction and destruction behind the last submitted consumer.
    const run = (current, work, background = false, fitTarget = null) => {
      if (!background) {
        // Only a queue made entirely of draws of this same whole picture
        // can share its preparation. A viewport, guide or recipe edit wins.
        foregroundFit = !foregroundRuns || foregroundFit === fitTarget ? fitTarget : null;
        foregroundRuns++;
        cancelFitSave();
      }
      const check = () => { if (closed || !current()) throw cancel(); };
      const next = tail.then(() => { check(); return work(check); });
      tail = next.catch(() => {});
      if (!background) {
        const finished = () => { foregroundRuns--; queueFitSave(); };
        void next.then(finished,finished);
      }
      return next;
    };
    const compiled = window.HDRHighIsoGpu;
    const nativeLayers = compiled.GRADE_PLANE_LAYERS;
    const compactGrade = () => !beforeDeliveryTile && filteredCache
      && renderer.observeGradeMemory && renderer.grainMemorySample?.compactGrainFit;
    function evictCore(nextUse) {
      let key = tileCache.keys().next().value;
      if (nextUse) {
        let latest = -Infinity;
        for (const held of tileCache.keys()) {
          const use = nextUse(held);
          if (use > latest) { key = held; latest = use; }
        }
      }
      releaseCore(key);
    }
    function releaseCore(key) {
      const entry = tileCache.get(key);
      tileCache.delete(key);
      entry?.dispose();
    }
    const tileBytes = compiled.CORE_EDGE ** 2 * nativeLayers * 16;
    let limit;
    function releaseRemap(entry) {
      remapBytes -= entry.bytes;
      entry.owner.release();
    }
    function forgetRemap(key, entry) {
      nativeRemaps.delete(key);
      entry.forgotten = true;
      if (!entry.readers) releaseRemap(entry);
    }
    function evictRemap() {
      for (const [key, entry] of nativeRemaps) {
        if (entry.readers) continue;
        forgetRemap(key, entry);
        return true;
      }
      return false;
    }
    function clearRemaps() {
      for (const [key, entry] of nativeRemaps) forgetRemap(key, entry);
    }
    function makeRemapRoom(bytes, budget) {
      while (remapBytes+bytes > budget && evictRemap()) {}
      if (remapBytes+bytes > budget) return false;
      while (tileCache.size*tileBytes + remapBytes+bytes > limit*tileBytes) evictCore();
      return true;
    }
    async function keepFiltered(action) {
      limit ??= Math.max(1,Math.floor(renderer.denoiseTileBudget()/tileBytes));
      const filteredBytes = frame[0]*frame[1]*16;
      // Admit one additional immutable source through the same whole-app
      // and graphics headroom check as the original Bayer source. Do not
      // displace the native viewport's correction tiles to retain it.
      if (filteredCache) return;
      try {
        filteredUpload = await texture("High ISO filtered Bayer",frame,"rgba32float",filteredBytes,0,action,{reclaim:false});
      } catch (error) {
        if (!error.grainReason) throw error;
        return;
      }
      filteredCache = {texture:filteredUpload.resource,coverage:compiled.filteredCoverage(frame)};
    }
    async function coreAt(core, timing, nextUse, fitScratch, probeSignal) {
      const key = String(core);
      const hit = tileCache.get(key);
      if (hit) {
        if (!probeSignal) {
          tileCache.delete(key);
          tileCache.set(key,hit);
        }
        return hit;
      }
      if (!probeSignal) {
        limit ??= Math.max(1,Math.floor(renderer.denoiseTileBudget()/tileBytes));
        if ((tileCache.size+1)*tileBytes + remapBytes > limit*tileBytes) evictCore(nextUse);
      }
      const value = await module.prepareTile({frame, core, calibration, sceneCalibration,
        gpuSource, filteredCache, gradePlanes:true, signal:probeSignal ?? signal, timing, fitScratch, cleanFringes});
      if (!probeSignal) tileCache.set(key,value);
      return value;
    }
    function dispatch(encoder, name, area, bindings, config, depth = 1) {
      const {layout,pipeline} = kernels[name];
      const parameter = device.createBuffer({size:128,usage:GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST});
      device.queue.writeBuffer(parameter,0,new Float32Array(config));
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0,device.createBindGroup({layout,entries:[
        ...Object.entries(bindings).map(([binding,resource]) => ({binding:Number(binding), resource})),
        {binding:6,resource:{buffer:parameter}},
      ]}));
      pass.dispatchWorkgroups(Math.ceil(area.width/8),Math.ceil(area.height/8),depth);
      pass.end();
      return parameter;
    }
    const view = texture => texture.createView({dimension:"2d-array"});
    async function submit(encode) {
      if (beforeDeliveryTile) await beforeDeliveryTile();
      device.pushErrorScope("validation");
      let parameters = [], fault;
      try {
        const encoder = device.createCommandEncoder();
        encode(encoder,parameters);
        device.queue.submit([encoder.finish()]);
      } finally {
        fault = await device.popErrorScope();
        await device.queue.onSubmittedWorkDone();
        parameters.forEach(parameter => parameter.destroy());
      }
      if (fault) throw Error(fault.message);
    }
    const probeReservation = signal => signal ? { signal, reclaim:false } : undefined;
    const planesFor = (name, area, layers, action, probeSignal) => texture(name,[...extent(area),layers],"rgba32float",
      area.width*area.height*layers*16,GPUTextureUsage.STORAGE_BINDING,action,probeReservation(probeSignal));
    const outputFor = (area, action, probeSignal) => texture("High ISO preview blend",extent(area),"rgba16float",
      area.width*area.height*8,GPUTextureUsage.STORAGE_BINDING,action,probeReservation(probeSignal));
    function nativeInput(area) {
      const needed = header.lens ? window.HDRBayerLensGrid.lensSourceBounds(header, area) : area;
      const sensor = transform(needed, flip === 5 ? 6 : flip === 6 ? 5 : flip, width, height);
      return {needed, tiles:[...compiled.cores(frame,fields(sensor))]};
    }
    async function onNative(area, check, action, use, timing, scheduled, display = false, batchRemap = false) {
      const {lens} = header;
      const {needed, tiles} = scheduled?.input ?? nativeInput(area);
      const probeSignal = scheduled?.probeSignal;
      if (display) makeDisplayRoom(needed.width*needed.height*nativeLayers*16 + (lens ? area.width*area.height*pixelBytes : 0));
      const oriented = await planesFor("High ISO native planes",needed,nativeLayers,action,probeSignal);
      let corrected;
      try {
        if (lens && batchRemap) corrected = await planesFor("High ISO Lensfun planes",area,planes,action);
        const remap = (encoder,params) => {
          const {gain_width:gw,gain_height:gh,coordinate_width:cw,coordinate_height:ch} = lens;
          const flags = (gw ? 1 : 0) | (cw ? 2 : 0);
          for (let layer=0;layer<planes;layer++) {
            params.push(dispatch(encoder,"lens",area,{0:view(oriented.resource),1:view(corrected.resource),9:{buffer:lens.buffer}},
              [width,height,needed.x,needed.y,...fields(area),0,0,0,layer,1,flags,gw,gh,cw,ch,gw*gh,0]));
          }
        };
        const pending = [];
        const copying = new Set();
        const capacity = batchRemap ? Math.max(1,limit-Math.ceil(remapBytes/tileBytes)) : 1;
        const assemble = async last => {
          const begin = performance.now();
          await submit((encoder,params) => {
            pending.forEach(encode=>encode(encoder,params));
            if (lens && batchRemap && last) remap(encoder,params);
          });
          pending.length = 0;
          copying.clear();
          timing?.("assemble native",performance.now()-begin);
        };
        for (const [index,tile] of tiles.entries()) {
          check();
          const key = String(tile);
          scheduled?.read?.(key);
          const prepared = await coreAt(tile,timing,
            held => copying.has(held) ? -Infinity : scheduled?.nextUse?.(held) ?? Infinity,scheduled?.fitScratch,probeSignal);
          try {
            check();
            copying.add(key);
            const bounds = transform(rect(...tile),flip,2*frame[0],2*frame[1]);
            const part = intersect(bounds, needed);
            pending.push((encoder,params) => {
              if (flip === 0) {
                encoder.copyTextureToTexture({texture:prepared.planes,origin:[part.x-tile[0],part.y-tile[1]]},
                  {texture:oriented.resource,origin:[part.x-needed.x,part.y-needed.y]},[...extent(part),nativeLayers]);
              } else {
                params.push(dispatch(encoder,"orient",part,{0:view(prepared.planes),1:view(oriented.resource)},
                  [width,height,...tile.slice(0,2),...fields(part),needed.x,needed.y,flip,0],nativeLayers));
              }
            });
            // A batch never reads a tile after LRU can recycle its slot.
            // Probes have capacity one and never publish their work tiles.
            const last = index === tiles.length-1;
            if (last || pending.length >= capacity) await assemble(last);
          } finally {
            if (probeSignal && !tileCache.has(key)) prepared.dispose();
          }
        }
        check();
        if (lens && !batchRemap) {
          // Assembling the input may have replenished the native tile memo.
          if (display) makeDisplayRoom(area.width*area.height*pixelBytes);
          corrected = await planesFor("High ISO Lensfun planes",area,planes,action,probeSignal);
          check();
          const begin = performance.now();
          await submit(remap);
          timing?.("Lensfun remap",performance.now()-begin);
        }
        check();
        return await use((corrected || oriented).resource, lens ? area : needed, () => {
          const owner = corrected;
          corrected = null;
          return owner;
        });
      } finally {
        oriented.release();
        corrected?.release();
      }
    }
    // The output lattice may be cropped to an odd size. Only the original
    // Bayer cores have to start and end on whole sensor cells.
    function* sceneTiles(region, aligned = false) {
      const edge = compiled.CORE_EDGE;
      const [right,bottom] = end(region);
      const start = v => aligned ? Math.floor(v/edge)*edge : v;
      for (let y=start(region.y); y<bottom; y+=edge) {
        for (let x=start(region.x); x<right; x+=edge) {
          yield rect(x,y,Math.min(edge,(aligned ? sceneWidth : right)-x),Math.min(edge,(aligned ? sceneHeight : bottom)-y));
        }
      }
    }

    async function onScene(area,check,action,use,timing,scheduled,display,batchRemap) {
      if (!scene) return onNative(area,check,action,use,timing,scheduled,display,batchRemap);
      const tile = scheduled.tile || window.HDRGeometryResample.sceneTile(scene,area);
      return onNative(tile.input,check,action,async source => {
        if (display) makeDisplayRoom(area.width*area.height*pixelBytes);
        let corrected = await planesFor("Deep Clean geometry",area,planes,action,scheduled.probeSignal);
        try {
          check();
          await submit((encoder,params) => params.push(dispatch(encoder,"geometry",area,
            {0:view(source),1:view(corrected.resource)},
            [Number(scene.cubic),0,0,0,...fields(area),0,0,0,0,...tile.rows],planes)));
          check();
          return await use(corrected.resource,area,() => {
            const owner = corrected;
            corrected = null;
            return owner;
          });
        } finally { corrected?.release(); }
      },timing,scheduled,display,batchRemap);
    }

    function withCore(area, check, action, use, timing, fitScratch, display = false, probeSignal) {
      if (scene) return (async () => {
        for (const part of sceneTiles(area)) {
          check();
          await onScene(part,check,action,use,timing,{fitScratch,probeSignal},display,false);
        }
      })();
      if (flip || header.lens) return onNative(area,check,action,use,timing,{fitScratch,probeSignal},display);
      return (async () => {
        for (const tile of compiled.cores(frame,fields(area))) {
          check();
          const prepared = await coreAt(tile,timing,undefined,fitScratch,probeSignal);
          try {
            check();
            await use(prepared.planes,rect(...tile));
          } finally {
            if (probeSignal && !tileCache.has(String(tile))) prepared.dispose();
          }
        }
      })();
    }
    async function reduceNative(check, action, timing, partsFor, reduce, display, fitScratch) {
      const lattice = sceneTiles(rect(0,0,sceneWidth,sceneHeight));
      // Keep the native development lattice. Only the oriented or Lensfun
      // result can be clipped, since its sampler still reads its own border.
      const work = Array.from(lattice,tile => {
        const area = tile;
        const parts = partsFor(area);
        const clip = display && parts.length ? clippedReductionInput(area,parts) : area;
        return {area:clip,parts};
      }).filter(({area,parts}) => parts.length && nonempty(area));
      if (!header.lens && !scene) {
        for (const {area,parts} of work) {
          if (display && flip) {
            await onNative(area,check,action,(source,bounds)=>reduce(area,source,bounds,parts),timing,{fitScratch},true,true);
          } else {
            await withCore(area,check,action,(source,bounds)=>reduce(area,source,bounds,parts),timing,fitScratch,display);
          }
        }
        return work.length;
      }
      // A remap reads overlapping native cores, including ones it will need
      // again in the next output row. Ordinary LRU forgets those before the
      // scan wraps. Use the already known sequence to keep the nearest reads
      // in the same slots. Region, remap and reduction order are unchanged.
      const uses = new Map();
      let index = 0;
      const plan = work.map(({area,parts}) => {
        const tile = scene && window.HDRGeometryResample.sceneTile(scene,area);
        const input = nativeInput(tile?.input ?? area);
        for (const core of input.tiles) {
          const key = String(core);
          if (!uses.has(key)) uses.set(key,[]);
          uses.get(key).push(index++);
        }
        return {area,input,parts,tile};
      });
      // On the compact Grade profile the filtered Bayer remains available
      // for zoom and geometry. Retire each developed core after its last
      // submitted Fit read, before allocating the following view.
      const retire = !display && compactGrade();
      const nextUse = key => uses.get(key)?.[0] ?? Infinity;
      const read = key => uses.get(key).shift();
      for (const {area,input,parts,tile} of plan) {
        await onScene(area,check,action,(source,bounds)=>reduce(area,source,bounds,parts),
          timing,{input,nextUse,read,fitScratch,tile},display,Boolean(fitScratch));
        if (retire) for (const core of input.tiles) {
          const key = String(core);
          if (nextUse(key) === Infinity) releaseCore(key);
        }
      }
      return work.length;
    }
    function blendParams(input, area, dest, controls, size = []) {
      return [width,height,input.x,input.y,...fields(area),dest.x,dest.y,0,0,header.gain,0,0,0,0,0,0,0,
        controls.highIsoLuminance,controls.highIsoColor,controls.highIsoGrain,controls.highIsoShadowColor,0,0,...size];
    }
    const outputEntry = (out, area) => ({texture:out.resource,width:area.width,height:area.height,
      byteSize:area.width*area.height*8,pixelFormat:"rgba16float",dispose:out.release});
    function native(area, controls, current, action, measurement) {
      const probeSignal = measurement
        ? measurement.signal ? AbortSignal.any([signal,measurement.signal]) : signal
        : null;
      return run(() => !probeSignal?.aborted && current(), async check => {
        if (!probeSignal) {
          releaseFit(displayed);
          displayed = null;
        }
        await prepareDevelop(action);
        check();
        const out = await outputFor(area,action,probeSignal);
        try {
          await withCore(area,check,action,async (source,bounds) => {
            const part = intersect(area,bounds);
            await submit((encoder,params) => params.push(dispatch(encoder,"native",part,{0:view(source),2:out.resource.createView()},
              blendParams(bounds,part,area,controls))));
          },null,null,false,probeSignal);
          check();
          return outputEntry(out,area);
        } catch (error) { out.release(); throw error; }
      },Boolean(probeSignal));
    }
    function planRemapWindow(viewport, key) {
      // Use the same sensor footprints for admission and last-use checks.
      // Lens correction and perspective can both extend across tile edges.
      const footprints = [...sceneTiles(viewport,true)].map(core => {
        const bounds = intersect(core,viewport);
        const input = scene ? window.HDRGeometryResample.sceneTile(scene,bounds).input : bounds;
        return { key:String(fields(core)), bounds, sources:nativeInput(input).tiles.map(String) };
      });
      const largest = Math.max(...footprints.map(f => f.sources.length));
      const budget = Math.max(0,limit-largest)*tileBytes;
      return { key, footprints, budget, fits:viewport.width*viewport.height*pixelBytes <= budget };
    }
    function retireRemappedCores({footprints}) {
      if (!tileCache.size || !compactGrade()) return;
      // A pan, eviction or interrupted draw can leave partial coverage.
      // Only the corrected tiles still present can stand in for their inputs.
      const needed = new Set();
      for (const {key,bounds,sources} of footprints) {
        const entry = nativeRemaps.get(key);
        if (!entry || !covers(entry.bounds,bounds)) {
          for (const source of sources) needed.add(source);
        }
      }
      for (const key of tileCache.keys()) if (!needed.has(key)) releaseCore(key);
    }
    function writeNativeLens(area, viewport, controls, current, action, encode, destination, destinationOrigin) {
      return run(current, async check => {
        releaseFit(displayed);
        displayed = null;
        await prepareDevelop(action);
        check();
        if ((!scene && !header.lens) || !viewport || fields(intersect(area,viewport)).some((x,i)=>x!==fields(area)[i])) return null;
        // A disk-only Fit reopen can reach the native view before coreAt
        // or keepFiltered has initialized the shared tile budget.
        limit ??= Math.max(1,Math.floor(renderer.denoiseTileBudget()/tileBytes));
        const windowKey = String(fields(viewport));
        if (remapWindow?.key !== windowKey) {
          remapWindow = planRemapWindow(viewport,windowKey);
        }
        // Do not thrash the cache if the entire working view is too large.
        if (!remapWindow.fits) return null;
        const tiles = sceneTiles(area,true);
        const reads = [];
        const release = () => {
          for (const {entry} of reads) {
            if (--entry.readers === 0 && entry.forgotten) releaseRemap(entry);
          }
        };
        let misses = 0;
        let handedOff = false;
        try {
          // Cache on the native lattice. Adjacent Grade tiles overlap at
          // their halo, so caching their individual remaps spends much of
          // the existing budget on duplicate corrected pixels.
          for (const core of tiles) {
            const key = String(fields(core));
            const bounds = intersect(core,viewport);
            let entry = nativeRemaps.get(key);
            if (entry && !covers(entry.bounds,bounds)) {
              forgetRemap(key,entry);
              entry = null;
            }
            if (entry) {
              nativeRemaps.delete(key);
              nativeRemaps.set(key,entry);
            } else {
              const bytes = bounds.width*bounds.height*pixelBytes;
              if (!makeRemapRoom(bytes,remapWindow.budget)) return null;
              const scratch = module.createFitScratch();
              try {
                await onScene(bounds,check,action,(_source,_bounds,take) => {
                  makeRemapRoom(bytes,remapWindow.budget);
                  entry = { owner:take(), bounds, bytes, readers:0, forgotten:false };
                  nativeRemaps.set(key,entry);
                  remapBytes += bytes;
                },null,{fitScratch:scratch},false,true);
              } finally { scratch.close(); }
              // onScene has waited for all reads of the developed planes.
              retireRemappedCores(remapWindow);
              misses++;
            }
            check();
            entry.readers++;
            reads.push({entry,part:intersect(area,bounds)});
          }
          const origin = { x: area.x - (destinationOrigin?.x || 0), y: area.y - (destinationOrigin?.y || 0) };
          const parameters = encode(encoder => reads.map(({entry,part}) => dispatch(encoder,
            "native",part,{0:view(entry.owner.resource),2:destination.createView()},
            blendParams(entry.bounds,part,origin,controls))));
          handedOff = true;
          return { parameters, hit:misses===0, release };
        } finally {
          if (!handedOff) release();
        }
      });
    }
    async function restoreFit(response,bands,check) {
      const gain = Number(response.headers.get("X-High-Iso-Gain"));
      const input = readerFor(response.body);
      try {
        if (!(gain > 0 && Number.isFinite(gain))) throw Error("Invalid cached Deep Clean source calibration.");
        const chunk = new Uint8Array(transferBytes);
        for (const {sum} of bands) {
          const dest = sum.resource;
          for (let offset=0;offset<dest.size;offset+=chunk.length) {
            check();
            const data = chunk.subarray(0,Math.min(chunk.length,dest.size-offset));
            await input.read(data);
            device.queue.writeBuffer(dest,offset,data);
          }
          await device.queue.onSubmittedWorkDone();
        }
        await input.finish();
        header.gain = gain;
      } finally { await input.close(); }
    }
    function cancelFitSave() {
      clearTimeout(saveTimer);
      saveAbort?.abort();
    }
    function queueFitSave() {
      clearTimeout(saveTimer);
      const picture = fitted;
      if (!picture?.pendingSave || signal.aborted || closed || foregroundRuns || saveAbort || renderer.gradeInteractionActive) return;
      saveTimer = setTimeout(() => {
        const controller = new AbortController();
        const transferSignal = AbortSignal.any([signal,controller.signal]);
        saveAbort = controller;
        const current = () => !transferSignal.aborted && !closed && fitted === picture;
        saveFlight = persistFit(picture,transferSignal,current).then(()=>{
          if (current()) picture.pendingSave = null;
        }).finally(()=>{
          saveAbort = saveFlight = null;
          queueFitSave();
        });
      },350);
    }
    async function persistFit(picture,transferSignal,current) {
      const {target,key,action} = picture.pendingSave;
      const check = () => { if (!current()) throw cancel(); };
      let staging;
      try {
        check();
        // The optional browser body and a bounded readback must fit before
        // retaining any data. Nothing is staged if memory is tight.
        const size = picture.width*picture.height*pixelBytes;
        const reservation = await renderer.reserveDenoiseGpu("High ISO Fit cache transfer",
          {highIso:3*size+transferBytes},action,{reclaim:false,optional:true,signal:transferSignal});
        try {
          check();
          staging = device.createBuffer({size:transferBytes,usage:GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ});
          const chunks = [];
          for (const {sum} of picture.bands) {
            check();
            const buffer = sum.resource;
            for (let offset=0;offset<buffer.size;offset+=transferBytes) {
              check();
              const size = Math.min(transferBytes,buffer.size-offset);
              // Only the bounded GPU copy borrows the source queue. The
              // memory census, staging map and disk upload never own it.
              await run(current,()=>submit(e=>e.copyBufferToBuffer(buffer,offset,staging,0,size)),true);
              check();
              await staging.mapAsync(GPUMapMode.READ,0,size);
              check();
              chunks.push(staging.getMappedRange(0,size).slice(0));
              staging.unmap();
            }
          }
          check();
          const result = await fetch(target,{method:"PUT",signal:transferSignal,headers:{[cacheKeyHeader]:key},
            body:new Blob(chunks,{type:"application/octet-stream"})});
          renderer.recordStage("high-iso-fit-cache-save",{bytes:size,status:result.status});
        } finally {
          staging?.destroy();
          gpuAllocator.releaseReservation(reservation);
        }
      } catch (error) {
        if (error?.name !== "AbortError") renderer.recordStage("high-iso-fit-cache-save",{error:error.message});
      }
    }
    function releaseFit(picture) {
      picture?.bands.forEach(({sum}) => sum.release());
    }
    let middleZoom, zoomLevelEvicted = false;
    function clearMiddleZoom() {
      releaseFit(middleZoom);
      middleZoom = null;
    }
    function clearFits() {
      zoomLevelEvicted = false;
      clearMiddleZoom();
      releaseFit(fitted);
      fitted = null;
      releaseFit(fittedGuide);
      fittedGuide = null;
      releaseFit(displayed);
      displayed = null;
    }
    function makeDisplayRoom(bytes) {
      // These finished native cores are a memo, not an input to retained
      // display terms. Prefer the current view if both cannot stay resident.
      const hasRoom = () => {
        const snapshot = renderer.grainMemorySnapshot(bytes);
        const sample = renderer.grainMemorySample;
        // The reservation below will sample again if this census is stale.
        // A stale sample has zero app headroom, not evidence of pressure.
        const fresh = sample && performance.now() - sample.receivedAt < 5000;
        return fresh ? window.HDRGrainRoute.headroom(snapshot) >= bytes
          : Math.max(snapshot.resident_bytes,snapshot.allocator_bytes) + bytes <= snapshot.reservation_limit_bytes;
      };
      while (!hasRoom() && evictRemap()) {}
      while (tileCache.size && !hasRoom()) evictCore();
      if (middleZoom && !hasRoom()) {
        renderer.recordStage("high-iso-zoom-level-evicted",{longEdge:middleZoom.longEdge});
        zoomLevelEvicted = true;
        clearMiddleZoom();
      }
      if (fitted && !hasRoom()) {
        renderer.recordStage("high-iso-zoom-level-evicted",{longEdge:Math.max(fitted.width,fitted.height)});
        zoomLevelEvicted = true;
        releaseFit(fitted);
        fitted = null;
      }
    }
    const rowsPerBuffer = (width, bytes) => Math.floor(
      Math.min(device.limits.maxStorageBufferBindingSize,device.limits.maxBufferSize)/(width*bytes));
    function fullBands(w,h,rows) {
      const regions = [];
      for (let y=0;y<h;y+=rows) regions.push(rect(0,y,w,Math.min(rows,h-y)));
      return regions;
    }
    async function allocateBands(regions, bands, name, bytes, action, options) {
      for (const region of regions) {
        const label = typeof name === "function" ? name(region) : name;
        const sum = await buffer(label,region.width*region.height*bytes,
          GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,action,options);
        bands.push({region,sum});
      }
    }
    async function prepareMiddleZoom(levels, fitBytes, action, check) {
      if (!levels || middleZoom) return null;
      const candidates = await levels();
      const sample = renderer.grainMemorySample;
      if ((sample?.unifiedMemory ?? renderer.unifiedGrainMemory)
          && (!sample || performance.now() - sample.receivedAt >= 5000)) await renderer.refreshGrainMemorySample();
      check();
      const spare = window.HDRGrainRoute.zoomLevelBudget(renderer.denoiseTileBudget(), fitBytes,
        renderer.grainMemorySnapshot());
      for (const level of candidates) {
        const {width:w,height:h,longEdge} = level;
        const bytes = w*h*compactPixelBytes;
        const rows = rowsPerBuffer(w,compactPixelBytes);
        if (bytes > spare || rows < 1 || w > sceneWidth || h > sceneHeight
            || Math.max(w,h) > device.limits.maxTextureDimension2D) continue;
        const bands = [];
        try {
          // Keep one companion on this route. Fit must complete even if its
          // existing memory reservation cannot also admit an optional level.
          await allocateBands(fullBands(w,h,rows),bands,"High ISO middle zoom terms",compactPixelBytes,action,{reclaim:false,optional:true});
          check();
          return {width:w,height:h,longEdge,bands,bytes,compact:true};
        } catch (error) {
          releaseFit({bands});
          if (!error.grainReason) throw error;
          return null;
        }
      }
      return null;
    }
    async function prepareReduction(check,action,displayRegion,timing) {
      await prepareDevelop(action);
      check();
      if (!displayRegion) clearRemaps();
      await keepFiltered(action);
      // Filter on a coarser lattice. Keep the original 448px
      // reduction partitions and each output pixel's addition order.
      if (!displayRegion && filteredCache) {
        const wholeSensor = [0,0,2*frame[0],2*frame[1]];
        if (!filteredCache.coverage.covers(wholeSensor)) {
          for (const core of compiled.cores(frame,wholeSensor,{edge:2*compiled.CORE_EDGE})) {
            check();
            if (beforeDeliveryTile) await beforeDeliveryTile();
            await module.prepareTile({frame,core,calibration,gpuSource,filteredCache,onlyFilter:true,signal,timing});
          }
        }
      }
    }
    function writeDelivery(destination, controls, current, timing) {
      return run(current, async check => {
        await prepareReduction(check, null, null, timing);
        const destinationView = destination.createView();
        const frameArea = rect(0,0,sceneWidth,sceneHeight);
        const scratch = module.createFitScratch();
        try {
          return await reduceNative(check,null,timing,() => [frameArea], async (area,source,bounds) => {
            const part = intersect(area,bounds);
            await submit((encoder,params) => params.push(dispatch(encoder,"native",part,
              {0:view(source),2:destinationView},blendParams(bounds,part,frameArea,controls))));
          },false,scratch);
        } finally {
          scratch.close();
        }
      });
    }
    async function reduceGrids(grids, check, action, timing, display) {
      const partsFor = native => grids.flatMap(({width:w,height:h,bands,compact}) => {
        const sx = sceneWidth/w, sy = sceneHeight/h;
        const [r,b] = end(native);
        const x = Math.floor(native.x/sx), y = Math.floor(native.y/sy);
        const contribution = rect(x,y,Math.min(w,Math.ceil(r/sx))-x,Math.min(h,Math.ceil(b/sy))-y);
        return bands.map(band => ({band,part:intersect(band.region,contribution),sx,sy,compact}))
          .filter(({part}) => nonempty(part));
      });
      const reduce = async (native,source,bounds,parts) => {
        const begin = performance.now();
        await submit((encoder,params) => {
          for (const {band,part,sx,sy,compact} of parts) {
            params.push(dispatch(encoder,compact ? "reduceCompact" : "reduce",part,
              {0:view(source),[compact ? 4 : 3]:{buffer:band.sum.resource}},
              [width,height,bounds.x,bounds.y,...fields(part),band.region.x,band.region.y,0,0,0,0,0,0,0,0,0,0,0,0,0,0,
                sx,sy,band.region.width,0,...fields(native)],planes));
          }
        });
        timing("reduce",performance.now()-begin);
      };
      const scratch = module.createFitScratch();
      try { return await reduceNative(check,action,timing,partsFor,reduce,display,scratch); }
      finally { scratch?.close(); }
    }
    function fit(outWidth, outHeight, controls, current, action, guide, displayRegion, residentOnly = false, levels,
      { prepareOnly = false, pairedGuide, keepFit } = {}) {
      const targetSize = !guide && !displayRegion && !residentOnly ? outWidth + "x" + outHeight : null;
      let buildingFit = false;
      // Only the ungraded planes can outlive their original draw. Never
      // start obsolete work or blend a replaced set of slider values.
      const canPrepare = () => {
        if (prepareOnly) return (!foregroundRuns || (buildingFit && foregroundFit === targetSize)) && current();
        return current() || (buildingFit && foregroundFit === targetSize && keepFit?.(outWidth, outHeight));
      };
      const pending = run(canPrepare, async check => {
        if (residentOnly && !hasFit(outWidth, outHeight)) return null;
        await prepareRender();
        check();
        const requested = displayRegion || rect(0,0,outWidth,outHeight);
        const bandWidth = !displayRegion || requested.width === outWidth ? outWidth : Math.min(outWidth,displayTileWidth);
        const rowsPerBand = rowsPerBuffer(bandWidth,pixelBytes);
        if (rowsPerBand < 1 || Math.max(...extent(requested)) > device.limits.maxTextureDimension2D) {
          throw Error("The Deep Clean reduced picture exceeds the device's dimensions.");
        }
        // HSL and Bloom use a compact guide grid. Keep one exact companion
        // beside Grade Fit, and share it when both guides use the same size.
        const matches = picture => picture?.width === outWidth && picture.height === outHeight;
        let picture = matches(middleZoom) && !guide && !residentOnly ? middleZoom
          : displayRegion ? displayed : matches(fitted) ? fitted : guide ? fittedGuide : null;
        const missing = new Map();
        const kept = [];
        let reusedPixels = 0;
        if (displayRegion && !picture?.compact) {
          // Store one window in independently owned tiles, so a pan can
          // release tiles leaving the view before reserving the new ones.
          const step = Math.min(displayTileHeight,rowsPerBand);
          const [right,bottom] = end(requested);
          for (let y=Math.floor(requested.y/step)*step;y<bottom;y+=step) {
            for (let x=Math.floor(requested.x/bandWidth)*bandWidth;x<right;x+=bandWidth) {
              const region = rect(x,y,Math.min(bandWidth,outWidth-x),Math.min(step,outHeight-y));
              missing.set(`${x}:${y}`,intersect(region,requested));
            }
          }
          const sameGrid = matches(picture) && picture.bandWidth === bandWidth;
          for (const band of picture?.bands ?? []) {
            const key = `${Math.floor(band.region.x/bandWidth)*bandWidth}:${Math.floor(band.region.y/step)*step}`;
            const wanted = missing.get(key);
            if (sameGrid && wanted && covers(band.region,wanted)) {
              missing.delete(key);
              kept.push(band);
              const part = intersect(band.region,requested);
              reusedPixels += part.width*part.height;
            } else band.sum.release();
          }
          displayed = picture = {width:outWidth,height:outHeight,bandWidth,bands:kept};
        } else if (!matches(picture)) {
          if (guide) {
            releaseFit(fittedGuide);
            fittedGuide = null;
          } else {
            releaseFit(fitted);
            fitted = null;
          }
          for (const region of fullBands(outWidth,outHeight,rowsPerBand)) missing.set(region.y,region);
        }
        let builtFit = false, restoredFit = false;
        if (missing.size) {
          buildingFit = Boolean(targetSize);
          const bands = [];
          const start = performance.now();
          // The delivery broker exposes a read-only copy of this lookup.
          // A reduced guide can consume a matching exact Fit on either turn.
          const target = !displayRegion && (!guide || beforeDeliveryTile) && cacheable(outWidth,outHeight)
            ? cacheUrl(outWidth,outHeight) : null;
          const response = target ? await fetch(target,{signal}).catch(()=>null) : null;
          const key = response?.headers.get(cacheKeyHeader);
          let hit = false, nativeCores = 0;
          const stages = {};
          const timing = (label, ms) => { stages[label] = (stages[label] || 0) + ms; };
          let companion, extraGuide;
          try {
            if (displayRegion) {
              const bytes = [...missing.values()].reduce((sum,r) => sum+r.width*r.height*pixelBytes,0);
              makeDisplayRoom(bytes+requested.width*requested.height*8);
            }
            const name = displayRegion ? region => "High ISO display terms " + fields(region) : "High ISO reduced planes";
            await allocateBands(missing.values(),bands,name,pixelBytes,action,prepareOnly ? {reclaim:false,optional:true} : undefined);
            check();
            if (response?.status === 200) {
              try { await restoreFit(response,bands,check); hit = true; }
              catch (error) {
                if (error.name === "AbortError") throw error;
                await submit(e=> bands.forEach(({sum})=> e.clearBuffer(sum.resource)));
              }
            }
            if (!hit) {
              const filterStarted = performance.now();
              await prepareReduction(check,action,displayRegion,timing);
              if (!displayRegion && !guide) {
                const durationMs = performance.now()-filterStarted;
                renderer.recordStage("high-iso-filter-ready", {
                  width:outWidth,height:outHeight,background:prepareOnly,durationMs,retained:Boolean(filteredCache)
                });
                globalThis.HDRDiagnostics?.event?.("denoise","high_iso_filter_ready",{
                  width:outWidth,height:outHeight,background:prepareOnly,duration_ms:Math.round(durationMs),
                  retained:Boolean(filteredCache)
                },action);
              }
              // Both consumers need the original float planes. Add the guide
              // to the same native walk, preserving the order of contributions
              // within each grid. Never use the compact zoom representation.
              if (pairedGuide) {
                const {width, height} = pairedGuide;
                const rows = rowsPerBuffer(width, pixelBytes);
                if (rows && !(fittedGuide?.width === width && fittedGuide.height === height)) {
                  extraGuide = { width, height, bandWidth: width, bands: [] };
                  try {
                    await allocateBands(fullBands(width,height,rows),extraGuide.bands,
                      "High ISO reduced planes",pixelBytes,action,{reclaim:false});
                    check();
                  } catch (error) {
                    if (!error.grainReason) throw error;
                    releaseFit(extraGuide);
                    extraGuide = null;
                  }
                }
              }
              if (!displayRegion && !guide && !residentOnly) {
                companion = await prepareMiddleZoom(levels,outWidth*outHeight*pixelBytes,action,check);
              }
              const grids = [{width:outWidth,height:outHeight,bands}];
              if (extraGuide) grids.push(extraGuide);
              if (companion) grids.push(companion);
              nativeCores = await reduceGrids(grids,check,action,timing,Boolean(displayRegion));
            }
            check();
            picture = {width:outWidth,height:outHeight,bandWidth,bands:[...kept,...bands]};
            if (displayRegion) displayed = picture;
            else if (guide) fittedGuide = picture;
            else {
              if (extraGuide) {
                releaseFit(fittedGuide);
                fittedGuide = extraGuide;
              }
              fitted = picture;
              builtFit = !hit;
              restoredFit = hit;
              if (companion) middleZoom = companion;
              if (!hit && key) fitted.pendingSave = {target,key,action};
            }
            renderer.recordStage(displayRegion ? "high-iso-display-planes" : "high-iso-fit-planes",
              {durationMs:performance.now()-start,width:outWidth,height:outHeight,region:displayRegion,
                reusedPixels,nativeCores,background:prepareOnly,
                cacheHit:hit,lens:Boolean(header.lens),stages,pairedGuide:extraGuide?.width,middleZoom:companion?.longEdge,middleZoomBytes:companion?.bytes});
          } catch (error) {
            if (!displayRegion && !guide && error.name === "AbortError") {
              globalThis.HDRDiagnostics?.event?.("denoise","high_iso_fit_cancelled",{
                width:outWidth,height:outHeight,background:prepareOnly,duration_ms:Math.round(performance.now()-start)
              },action);
              renderer.recordStage("high-iso-fit-cancelled",{width:outWidth,height:outHeight,
                background:prepareOnly,durationMs:performance.now()-start,stages});
            }
            if (!response?.bodyUsed) await response?.body?.cancel().catch(()=>{});
            bands.forEach(band => band.sum.release());
            releaseFit(extraGuide);
            releaseFit(companion);
            throw error;
          }
        }
        buildingFit = false;
        if (keepFit && !current()) {
          renderer.recordStage("high-iso-fit-retained",{width:outWidth,height:outHeight});
          globalThis.HDRDiagnostics?.event?.("denoise","high_iso_fit_retained",{
            width:outWidth,height:outHeight,paired_guide:Boolean(pairedGuide)
          },action);
          throw cancel();
        }
        if (pairedGuide) return; // Blend only when each consumer is ready.
        if (prepareOnly) {
          // Publish a disk hit before preparing the optional middle. The
          // caller schedules another idle turn so a Fit draw can take over.
          if (restoredFit) return Boolean(!middleZoom && levels);
          if (!builtFit && !middleZoom && levels) {
            const start = performance.now();
            const stages = {};
            const timing = (label, ms) => { stages[label] = (stages[label] || 0) + ms; };
            // Use the same coarse Bayer filtering lattice as a cold Fit.
            // Otherwise Lensfun revisits and repeatedly filters its borders.
            await prepareReduction(check,action,false,timing);
            const companion = await prepareMiddleZoom(levels,outWidth*outHeight*pixelBytes,action,check);
            if (companion) {
              try {
                const nativeCores = await reduceGrids([companion],check,action,timing,false);
                check();
                middleZoom = companion;
                renderer.recordStage("high-iso-middle-zoom-planes",{middleZoom:companion.longEdge,
                  middleZoomBytes:companion.bytes,nativeCores,durationMs:performance.now()-start,stages});
              } catch (error) {
                releaseFit(companion);
                throw error;
              }
            } else renderer.recordStage("high-iso-middle-zoom-skipped",{reason:"no-admissible-level"});
          }
          return;
        }
        const area = requested;
        if (displayRegion && !picture.compact) makeDisplayRoom(area.width*area.height*8);
        const out = await outputFor(area,action);
        try {
          await submit((encoder,params) => {
            for (const {region,sum} of picture.bands) {
              const part = intersect(region,area);
              if (!nonempty(part)) continue;
              params.push(dispatch(encoder,picture.compact ? "reducedCompact" : "reduced",part,
                {2:out.resource.createView(),[picture.compact ? 4 : 3]:{buffer:sum.resource}},
                blendParams(region,part,area,controls,[region.width])));
            }
          });
          check();
          return { ...outputEntry(out,area), ...(displayRegion ? {displayRegion:area} : {}) };
        } catch (error) { out.release(); throw error; }
      },prepareOnly,targetSize);
      return prepareOnly ? pending.finally(queueFitSave) : pending;
    }
    function prepareFitAndGuide(frame, guide, current, action, levels, keepFit) {
      if (hasFit(frame.width,frame.height)
          || (fittedGuide?.width === guide.width && fittedGuide.height === guide.height)) return;
      return fit(frame.width,frame.height,null,current,action,false,null,false,levels,{pairedGuide:guide,keepFit});
    }
    const prepareFit = (w,h,current,levels) => fit(w,h,null,current,null,false,null,false,levels,{prepareOnly:true});
    function clearPictures() {
      clearRemaps();
      remapWindow = null;
      for (const item of tileCache.values()) item.dispose();
      tileCache.clear();
      clearFits();
    }
    function updateLens(url, action) {
      return run(() => !signal.aborted, async check => {
        const start = performance.now();
        await sensor?.catch(()=>{});
        if (gpuSource) {
          const response = await fetch(url,{signal,headers:globalThis.HDRDiagnostics?.headers?.(action)});
          if (!response.ok) throw Object.assign(Error((await response.json().catch(() => null))?.detail
            || "Deep Clean Lensfun setup failed."), {status: response.status});
          const updated = window.HDRBayerLensGrid.readPreparation(await response.arrayBuffer());
          if (updated.width !== width || updated.height !== height) throw Error("The Deep Clean Bayer source changed during RAW development.");
          check();
          clearRemaps();
          remapWindow = null;
          await installLens(updated.lens,action);
          renderer.recordStage("high-iso-lens-setup",{durationMs:performance.now()-start,lens:Boolean(updated.lens)});
        }
        clearFits();
      });
    }
    const hasFit = (w,h) => fitted?.width === w && fitted.height === h;
    const zoomEdges = () => middleZoom && !closed ? [middleZoom.longEdge] : [];
    const takeEvictedZoomLevel = () => {
      const evicted = zoomLevelEvicted;
      zoomLevelEvicted = false;
      return evicted;
    };
    let recipeChange;
    const matchesRecipe = (fringes,strongerHalo) => fringes === cleanFringes && strongerHalo === strongerHaloCleanup;
    function setRecipe(fringes, strongerHalo, current, nextGeometry) {
      const nextKey = JSON.stringify(nextGeometry);
      const unchanged = () => matchesRecipe(fringes,strongerHalo) && nextKey === geometryKey;
      if (unchanged() && !recipeChange) return;
      // The displayed Grade frame is owned by the presenter. Retire the
      // recipe's tiles/Fit here without clearing that frame or the raw Bayer.
      const pending = run(() => !signal.aborted, () => {
        if (!current() || unchanged()) return;
        // A crop or warp changes only the projected grids. Retain the
        // sensor search and developed source tiles across Apply/Undo.
        if (geometryKey !== nextKey) selectGeometry(nextGeometry);
        if (matchesRecipe(fringes,strongerHalo)) {
          clearFits();
          clearRemaps();
          remapWindow = null;
          return;
        }
        clearPictures();
        cleanFringes = fringes;
        if (strongerHalo !== strongerHaloCleanup) {
          strongerHaloCleanup = strongerHalo;
          filteredUpload?.release();
          filteredUpload = filteredCache = null;
          module?.close();
          module = null;
        }
      });
      recipeChange = pending;
      const done = () => { if (recipeChange === pending) recipeChange = null; };
      void pending.then(done,done);
      return pending;
    }
    return {get width() { return sceneWidth; }, get height() { return sceneHeight; },
      get geometryKey() { return geometryKey; }, native,writeNativeLens,writeDelivery,fit,prepareFit,prepareFitAndGuide,hasFit,zoomEdges,takeEvictedZoomLevel,warm,updateLens,setRecipe,matchesRecipe,cancelFitSave,queueFitSave,clearPictures:() => run(() => true,clearPictures),close() {
      if (closed) return;
      closed = true;
      cancelFitSave();
      return Promise.allSettled([tail,sensor,saveFlight]).then(() => {
        clearPictures();
        lensUpload?.release();
        filteredUpload?.release();
        retained.forEach(item => item.release());
        module?.close();
      });
    }};
  }
  window.HDRHighIsoGrade = Object.freeze({open});
})();
