"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const { declarations } = require("./frontend-source.js");
const ctx = vm.createContext({window:{},URL,document:{currentScript:{src:"https://example.test/high-iso-gpu.js"}}});
vm.runInContext(fs.readFileSync(path.join(__dirname,"../frontend/high-iso-gpu.js"),"utf8"),ctx);
const gpu = ctx.window.HDRHighIsoGpu;
const plain = value=>JSON.parse(JSON.stringify(value));

test("Fit and a shifted native viewport agree on every overlapping high-ISO sensor tile",()=>{
  const frame = [500,600];
  const fit = plain([...gpu.cores(frame,[0,0,1000,1200])]);
  const viewport = plain([...gpu.cores(frame,[407,414,493,670])]);
  const overlapped = fit.filter(([x,y,w,h])=>x<900 && x+w>407 && y<1084 && y+h>414);
  assert.deepEqual(viewport,overlapped);
  assert.deepEqual(viewport.at(-1),[896,896,104,304]);
});

test("high-ISO input reaches beyond the core on the Bayer lattice without reading past a real sensor edge",()=>{
  const frame = [1000,1000];
  const interior = plain(gpu.cropBounds(frame,[501,503,499,499]));
  assert.deepEqual(interior.developed,[220,220,530,532]);
  assert.deepEqual(interior.estimated,[219,219,531,533]);
  assert.deepEqual(interior.input,[178,178,572,574]);
  const edge = plain(gpu.cropBounds(frame,[0,1899,448,101]));
  assert.equal(edge.estimated[0],0);
  assert.equal(edge.estimated[3],1000);
  assert.deepEqual(edge.input,[0,876,296,1000]);
});

function fitTransfer() {
  const reservationPending = Promise.withResolvers(), mapPending = Promise.withResolvers(), uploadPending = Promise.withResolvers();
  const events = [];
  let ownsQueue = false;
  const staging = {
    async mapAsync() {
      assert.equal(ownsQueue, false);
      events.push("map");
      await mapPending.promise;
    },
    getMappedRange: () => Uint8Array.of(3,4,5,6).buffer,
    unmap: () => events.push("unmap"),
    destroy: () => events.push("destroy"),
  };
  const context = vm.createContext({
    Blob, transferBytes: 4, pixelBytes: 80, cacheKeyHeader: "X-High-Iso-Cache-Key",
    cancel: () => new DOMException("replaced","AbortError"), GPUBufferUsage: {}, GPUMapMode: {},
    device: { createBuffer: () => staging },
    renderer: {
      async reserveDenoiseGpu() {
        assert.equal(ownsQueue, false);
        events.push("reserve");
        return reservationPending.promise;
      },
      recordStage: (_stage, result) => events.push(result.status),
    },
    gpuAllocator: { releaseReservation: token => events.push(token) },
    async run(current, work) {
      assert.equal(ownsQueue, false);
      assert.equal(current(), true);
      ownsQueue = true;
      try { return await work(); } finally { ownsQueue = false; }
    },
    async submit(encode) {
      assert.equal(ownsQueue, true);
      encode({ copyBufferToBuffer: (_buffer, offset, _staging, _start, size) => events.push([offset,size]) });
    },
    async fetch(url, { signal, body }) {
      assert.equal(ownsQueue, false);
      assert.equal(url, "/cache");
      assert.deepEqual([...new Uint8Array(await body.arrayBuffer())], [3,4,5,6,3,4,5,6]);
      assert.equal(signal.aborted, false);
      events.push("upload");
      return uploadPending.promise;
    },
  });
  vm.runInContext(declarations("persistFit"), context);
  const abort = new AbortController();
  const picture = { width: 1, height: 1, bands: [{ sum: { resource: {size:8} } }],
    pendingSave: { target:"/cache", key:"key" } };
  return { reservationPending, mapPending, uploadPending, events, abort,
    save: () => context.persistFit(picture,abort.signal,() => !abort.signal.aborted) };
}

const drain = () => new Promise(resolve => setImmediate(resolve));

test("High ISO Fit cache shares only bounded GPU copies with visible work", async () => {
  const f = fitTransfer(), save = f.save();
  assert.deepEqual(f.events, ["reserve"]);
  f.reservationPending.resolve("release");
  await drain();
  assert.deepEqual(f.events, ["reserve", [0,4], "map"]);
  f.mapPending.resolve();
  await drain();
  assert.deepEqual(f.events, ["reserve", [0,4], "map", "unmap", [4,4], "map", "unmap", "upload"]);
  f.uploadPending.resolve({status:204});
  await save;
  assert.deepEqual(f.events.slice(-3), [204, "destroy", "release"]);
});

test("High ISO Fit cache yields at the current readback without copying or uploading the rest", async () => {
  const f = fitTransfer(), save = f.save();
  f.reservationPending.resolve("release");
  await drain();
  assert.deepEqual(f.events, ["reserve", [0,4], "map"]);
  f.abort.abort();
  f.mapPending.resolve();
  await save;
  assert.deepEqual(f.events, ["reserve", [0,4], "map", "destroy", "release"]);
});

test("a compact Deep Clean Fit frees developed cores after their last overlapping remap", async () => {
  for (const compact of [true, false]) {
    const tileCache = new Map(), events = [];
    const context = vm.createContext({
      tileCache, compactGrade: () => compact,
      header:{ lens:true }, scene:null, sceneWidth:3, sceneHeight:1,
      rect: (x,y,width,height) => ({x,y,width,height}), nonempty: () => true,
      sceneTiles: () => [0,1,2],
      nativeInput: area => ({ tiles: [[area], [area+1]] }),
      async onScene(area,check,action,use,timing,{input,read}) {
        for (const core of input.tiles) {
          const key = String(core);
          read(key);
          if (!tileCache.has(key)) {
            events.push("load " + key);
            tileCache.set(key,{dispose: () => events.push("release " + key)});
          }
        }
        await Promise.resolve();
        events.push("done " + area);
      },
    });
    vm.runInContext(declarations("releaseCore", "reduceNative"), context);
    assert.equal(await context.reduceNative(null,null,null,() => [1],null,false,{}),3);
    const expected = ["load 0","load 1","done 0","release 0","load 2","done 1","release 1",
      "load 3","done 2","release 2","release 3"];
    assert.deepEqual(events,compact ? expected : expected.filter(event => !event.startsWith("release")));
    assert.equal(tileCache.size,compact ? 0 : 4);
  }
});

test("Deep Clean keeps shared native inputs until the remapped view has complete coverage", () => {
  const tileCache = new Map([["a",{}],["b",{}]]);
  const nativeRemaps = new Map();
  const keys = [];
  let compact = false;
  const context = vm.createContext({
    tileCache, nativeRemaps, compactGrade: () => compact, fields: r => [r.x],
    sceneTiles: () => [{x:0,y:0,width:8,height:4},{x:8,y:0,width:8,height:4}],
    scene:null, nativeInput: () => ({tiles:[["a"],["b"]]}), limit:8, tileBytes:1024, pixelBytes:80,
    releaseCore(key) { keys.push(key); tileCache.delete(key); },
    intersect: (a,b) => ({x:Math.max(a.x,b.x),y:0,width:Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x),height:4}),
  });
  vm.runInContext(declarations("covers", "planRemapWindow", "retireRemappedCores"), context);
  const view = {x:4,y:0,width:10,height:4};
  nativeRemaps.set("0",{bounds:{x:4,y:0,width:4,height:4}});
  nativeRemaps.set("8",{bounds:{x:8,y:0,width:6,height:4}});
  context.retireRemappedCores(context.planRemapWindow(view,"view"));
  compact = true;
  context.retireRemappedCores(context.planRemapWindow({...view,width:11},"wider"));
  assert.deepEqual(keys,[]);
  context.retireRemappedCores(context.planRemapWindow(view,"view"));
  assert.deepEqual(keys,["a","b"]);
  assert.equal(nativeRemaps.size,2);
});

test("a partial native remap releases only inputs with no remaining lens or warp reads", () => {
  const tileCache = new Map([["1",{}],["2",{}],["3",{}]]);
  const nativeRemaps = new Map();
  const left = { x:0, y:0, width:8, height:4 }, right = {...left, x:8};
  const context = vm.createContext({
    tileCache, nativeRemaps, compactGrade: () => true, fields: r => [r.x],
    sceneTiles: () => [left,right], intersect: r => r, scene: {},
    window: { HDRGeometryResample: { sceneTile: (_,r) => ({ input:{x:r.x+1} }) } },
    nativeInput: r => ({ tiles:r.x === 1 ? [[1],[2]] : [[2],[3]] }),
    releaseCore: key => tileCache.delete(key), limit:8, tileBytes:1024, pixelBytes:80,
  });
  vm.runInContext(declarations("covers","planRemapWindow","retireRemappedCores"),context);
  const plan = context.planRemapWindow({...left,width:16},"view");
  assert.equal(plan.budget, 6*1024);
  nativeRemaps.set("0",{bounds:left});
  nativeRemaps.set("8",{bounds:{...right,width:7}});
  context.retireRemappedCores(plan);
  assert.deepEqual([...tileCache.keys()],["2","3"]);
  nativeRemaps.set("8",{bounds:right});
  context.retireRemappedCores(plan);
  assert.equal(tileCache.size,0);
  assert.equal(nativeRemaps.size,2);
});
