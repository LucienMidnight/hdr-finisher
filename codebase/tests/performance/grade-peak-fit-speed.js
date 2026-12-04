// Optional saved-grade Exposure replay. See tests/performance/README.md.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { chromium } = require('playwright');
const { ZOOMS, matrixSource, openAndAuthor, position, prepare, gesture, ready, exposure, filmGrain } = require('./grade-realtime-matrix.js');
const { LOCAL_RECIPE, readSteveRecipe, openSteve, setUnboundedPeakFit, verifyMemory } = require('./grade-peak-fit-common.cjs');
const { installOpenMemoryObserver } = require('./grade-realtime-observe.cjs');
const { summarize } = require('./grade-realtime-report.cjs');

// Research-only. Replay the exact compact Detail write rectangles seen during
// a pointer drag, using the same shaders and the retained real tile texture.
function watchCompactStage() {
  const renderer = state.gpuPreview;
  const orig = renderer.encodePackedDetail;
  const draws = [];
  renderer.encodePackedDetail = function (...args) {
    const {texture, local, region, rects} = args[2];
    if (texture && !local && rects?.vertical) draws.push({at:performance.now(),region:{...region},rects:structuredClone(rects)});
    return orig.apply(this,args);
  };
  window.__textureStageCapture = {
    close() { renderer.encodePackedDetail=orig; return draws; }
  };
}

async function replayCompactStage(plan) {
  const renderer=state.gpuPreview, device=renderer.device, graph=renderer.tileGraph;
  if (!device.features.has('timestamp-query')) throw Error('No GPU timestamp queries');
  // The cropped GPU input is no longer the same scene tile for each call.
  // Fixed loops make the timing insensitive to these substituted pixels.
  const source=graph.baseTexture.createView(), size={width:graph.width,height:graph.height};
  if (plan.some(d=>d.region.width>size.width || d.region.height>size.height)) throw Error('Retained texture too small');
  const packed=device.createTexture({size, format:'rgba16float',usage:GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING});
  const pyramid=renderer.makeDetailPyramid(size.width,size.height,true);
  const pipelines=renderer.pipelineFor('rgba16float');
  const P=HDRGpuParamLayout.indices, groupBuffers=plan.map(({region})=>{
    const values=new Float32Array(196);
    values[P.HDR_LANE]=1;
    values[P.SOURCE_PIXEL_SCALE]=1;
    values[P.FRAME_WIDTH]=state.session.source.width;
    values[P.FRAME_HEIGHT]=state.session.source.height;
    values[P.TILE_ORIGIN_X]=region.x;
    values[P.TILE_ORIGIN_Y]=region.y;
    values[P.TILE_VALID_WIDTH]=region.width;
    values[P.TILE_VALID_HEIGHT]=region.height;
    const buffer=device.createBuffer({size:values.byteLength,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.STORAGE});
    device.queue.writeBuffer(buffer,0,values);
    return buffer;
  });
  await device.queue.onSubmittedWorkDone();
  async function trial(mode) {
    const querySet=device.createQuerySet({type:'timestamp',count:2});
    const resolve=device.createBuffer({size:16,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC});
    const read=device.createBuffer({size:16,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    try {
      const encoder=device.createCommandEncoder(), begin=encoder.beginRenderPass.bind(encoder);
      let pass=0;
      const last=(mode==='full'?4:mode==='compactOnly'?3:1)*plan.length;
      encoder.beginRenderPass=(d)=>{
        pass++;
        const stamps={querySet};
        if(pass===1) stamps.beginningOfPassWriteIndex=0;
        if(pass===last) stamps.endOfPassWriteIndex=1;
        return begin(pass===1||pass===last?{...d,timestampWrites:stamps}:d);
      };
      const encode=renderer.encodeClarityPass;
      if(mode==='compactOnly') renderer.encodeClarityPass=function (...args) {
        if(args[2]!==pipelines.detailVerticalPyramid) return encode.apply(this,args);
      };
      try {
        plan.forEach(({region,rects},i)=>{
          renderer.encodePackedDetail(encoder,pipelines,{source,scratch:source,packed:packed.createView(),pyramid,
            binding:{buffer:groupBuffers[i]},region,rects,texture:mode!=='packOnly',sharpen:false});
        });
      } finally { renderer.encodeClarityPass=encode; }
      if(pass!==last)throw Error('Unexpected pass count '+pass+' expected '+last);
      encoder.resolveQuerySet(querySet,0,2,resolve,0);
      encoder.copyBufferToBuffer(resolve,0,read,0,16);
      device.queue.submit([encoder.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const t=new BigUint64Array(read.getMappedRange()), ms=Number(t[1]-t[0])/1e6;
      read.unmap();
      return ms;
    } finally { [querySet,resolve,read].forEach(r=>r.destroy()); }
  }
  device.pushErrorScope('validation');
  const trials=[];
  let error;
  try {
    const modes=['compactOnly','full','packOnly'];
    for(let i=-2;i<9;++i) {
      const row={};
      for(let j=0;j<modes.length;++j) {
        const mode=modes[(i+j+3)%3];
        row[mode]=await trial(mode);
      }
      if(i>=0)trials.push(row);
    }
  } finally {
    error=await device.popErrorScope();
    [packed,pyramid,...groupBuffers].forEach(r=>r.destroy());
  }
  if(error)throw Error(error.message);
  const pixels={pool:0,horizontal:0,vertical:0,packed:0};
  for(const {region,rects} of plan) {
    const compact=HDRGraphScale.detailPyramidPassRects(region,rects.vertical);
    for(const k of ['pool','horizontal','vertical']) pixels[k]+=compact[k].width*compact[k].height;
    pixels.packed+=rects.vertical.width*rects.vertical.height;
  }
  return {size,pixels,tiles:plan.length,trials};
}

async function main() {
  const { installGpuPassProbe } = require('./gpu-pass-probe.cjs');
  const { values } = parseArgs({ options: {
    recipe: { type: 'string', default: LOCAL_RECIPE }, matrix: { type: 'boolean' },
    repeat: { type: 'string', default: '2' }, unbounded: { type: 'boolean' }, grain: { type: 'boolean' },
    'zero-texture': { type: 'boolean' }, 'profile-74': { type: 'boolean' }, 'stage-replay': { type: 'boolean' }, 'stage-zooms': { type: 'string', default: '74' },
    output: { type: 'string', default: 'output/peakfit-speed.json' },
  } });
  const recipe = values.matrix ? null : readSteveRecipe(values.recipe);
  if (!values.matrix && !recipe) {
    console.log(`SKIP: local Steve Peak Fit recipe is absent (${values.recipe})`);
    await global.HDRFinisherElectronTestHarness?.close();
    return;
  }
  assert.ok(global.HDRFinisherElectronTestHarness, 'Run through tests/run-in-electron.js');
  const repeat = Number(values.repeat);
  assert.ok(Number.isInteger(repeat) && repeat > 0, 'Repeat must be a positive integer');
  const { copy, photoHash } = matrixSource();
  const report = { scenario: values.matrix ? 'matrix-peak-fit' : 'steve-DSC05622',
    route: values.unbounded ? 'unbounded reference' : 'bounded', photoHash, textureBypassed: Boolean(values['zero-texture']), cells: [] };
  fs.mkdirSync(path.dirname(values.output), { recursive: true });
  const save = () => fs.writeFileSync(values.output, JSON.stringify(report, null, 2));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(installOpenMemoryObserver);
    if (values['profile-74']) await page.addInitScript(installGpuPassProbe);
    await page.goto(process.env.HDR_FINISHER_URL, { waitUntil: 'networkidle' });
    if (values.unbounded) await page.evaluate(setUnboundedPeakFit, true);
    if (recipe) {
      if (values['zero-texture']) recipe.global_adjustments.hdr.detail.texture_amount = 0;
      await openSteve(page, copy, photoHash, recipe);
    }
    else {
      await openAndAuthor(page, copy, false, true);
      await page.evaluate(() => setDenoiseEnabled(true));
      await ready(page, 95_000);
    }
    const start = await page.evaluate(() => ({ exposure: state.adjustments.hdr.exposure,
      grainAmount: state.adjustments.hdr.film_look.grain_amount }));
    const controls = values.grain ? [exposure, filmGrain] : [exposure];
    const zooms = values['stage-replay'] ? values['stage-zooms'].split(',') : values['profile-74'] ? ['74'] : ZOOMS;
    assert.ok(zooms.every(zoom => ZOOMS.includes(zoom)), 'Unknown zoom');
    for (const zoom of zooms) {
      const viewport = await position(page, zoom, 'collapsed');
      for (const sample of controls) for (let take = 1; take <= repeat; take++) {
        const control = { ...sample, zoom, scopes: 'collapsed', key: `${zoom}/${sample.id}/${take}` };
        const locator = await prepare(page, control);
        if (values['profile-74']) await page.evaluate(() => __gpuPassProbe.start());
        if (values['stage-replay']) await page.evaluate(watchCompactStage);
        await page.evaluate(control => __realtimeMatrix.start(control), control);
        await gesture(page, locator, control);
        let failure;
        await page.waitForFunction(() => __realtimeMatrix.done(), null, { timeout: 35_000 })
          .catch(error => { failure = error.message.split('\n')[0]; });
        const raw = await page.evaluate(() => __realtimeMatrix.finish());
        const gpuProfile = values['profile-74'] ? await page.evaluate(async () => {
          await __gpuPassProbe.stop();
          return { start: __realtimeMatrix.lastStart, batches: __gpuPassProbe.rows.splice(0), errors: __gpuPassProbe.errors.splice(0) };
        }) : undefined;
        if (gpuProfile) Object.assign(gpuProfile,{ start:raw.start, first:raw.first, release:raw.release, accepted:raw.draws.map(f=>f.at) });
        let stageReplay;
        if (values['stage-replay']) {
          const calls = await page.evaluate(() => __textureStageCapture.close());
          const live = raw.draws.filter(f=>f.at<=raw.release);
          const plans = live.slice(1).map((f,i)=>calls.filter(d=>d.at>live[i].at && d.at<=f.at));
          const plan = plans.sort((a,b)=>b.length-a.length)[0];
          assert.ok(plan?.length>0, 'No bounded compact pass plan from live exposure');
          stageReplay=await page.evaluate(replayCompactStage,plan);
          console.log('Texture stage replay',JSON.stringify(stageReplay));
        }
        const cell = { ...summarize(raw), viewport, failure, gpuProfile, stageReplay };
        report.cells.push(cell);
        save();
        console.log(JSON.stringify({ key: cell.key, fps: cell.fps, first: cell.firstLiveMs,
          steady: cell.medianMs, settle: cell.settleMs, exact: Boolean(cell.exact), routes: cell.drawRoutes, failure }));
        assert.ok(raw.inputs > 0 && cell.exact && !cell.fallbacks.length, `Control did not reach an exact GPU picture: ${control.key}`);
        assert.ok(raw.draws.every(draw => draw.transport === 'WebGPU' && draw.edge === cell.exact.requiredEdge),
          `Control presented a lower-resolution or non-GPU frame: ${control.key}`);
        if (zoom !== 'Fit' && sample === exposure) {
          assert.equal(cell.drawRoutes.some(route => route.includes('split Film')), !values.unbounded,
            `Wrong Film route at ${zoom}%`);
        }
        await page.evaluate(async ({ exposure, grainAmount }) => {
          const adjustments = structuredClone(state.adjustments);
          adjustments.hdr.exposure = exposure;
          adjustments.hdr.film_look.grain_amount = grainAmount;
          if (!await queueEditCommand('set_global_adjustments', { adjustments })) throw Error('Restore grade rejected');
          syncControlsFromState();
        }, start);
        await ready(page, 95_000);
      }
    }
    report.memory = verifyMemory(await page.evaluate(() => __realtimeMatrix.memoryObserver));
    save();
    console.log(JSON.stringify(report.memory));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
