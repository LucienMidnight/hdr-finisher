"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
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
  assert.deepEqual(interior.input,[180,180,570,572]);
  const edge = plain(gpu.cropBounds(frame,[0,1899,448,101]));
  assert.equal(edge.estimated[0],0);
  assert.equal(edge.estimated[3],1000);
  assert.deepEqual(edge.input,[0,878,294,1000]);
});
