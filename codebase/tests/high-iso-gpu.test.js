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
