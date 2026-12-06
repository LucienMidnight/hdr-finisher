const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { declarations } = require('./frontend-source.js');
function fixture() {
  const timers = new Map(), jobs = []; let serial = 0;
  const state = { activeWorkflow: 'grade', session: {session_id:'one'}, currentView:'hdr', previewGeneration:{hdr:1},
    acceptedPresentation:{lane:'hdr',exact:true,generation:1}, gpuPreview:{requestedCanonicalHighlightKeys:new Set()}, previewScheduler:{} };
  const context = vm.createContext({state, document: { hidden: false }, window:{setTimeout:(fn,ms) => {timers.set(++serial,{fn,ms});return serial;},clearTimeout:id => timers.delete(id)},
    measureExactHighlightAnchor:r => jobs.push(r)});
  vm.runInContext(declarations('exactHighlightAnchorInflight', 'pendingHighlightAnchors', 'highlightAnchorViewActive',
    'scheduleExactHighlightAnchor', 'wakePendingHighlightAnchor', 'cancelHighlightAnchorMeasurements', 'resumeHighlightAnchorMeasurement'), context);
  return {state,jobs,context,timerCount:()=>timers.size,wake:context.wakePendingHighlightAnchor,schedule:context.scheduleExactHighlightAnchor, tick:(maxDelay=Infinity) => {const batch=[...timers].filter(([,job])=>job.ms<=maxDelay);batch.forEach(([id])=>timers.delete(id));batch.forEach(([,job])=>job.fn());}};
}
test('Native anchors coalesce latest inputs and wait for foreground presentation', () => {
  const f=fixture(); f.state.previewScheduler.interacting=true;
  f.schedule({lane:'hdr',key:'old'}); f.schedule({lane:'hdr',key:'new'}); f.tick(); assert.equal(f.jobs.length,0);
  f.state.previewScheduler.interacting=false; f.state.gpuDraftInFlight={}; f.tick(); assert.equal(f.jobs.length,0);
  f.state.gpuDraftInFlight=null; f.state.previewGeneration.hdr=2; f.tick(); assert.equal(f.jobs.length,0);
  f.state.acceptedPresentation.generation=2; f.tick(); assert.equal(f.jobs.length,1); assert.equal(f.jobs[0].key,'new');
});
test('Pending native work is discarded on session or lane replacement', () => {
  for(const replacement of ['session','lane']) {const f=fixture();f.schedule({lane:'hdr',key:'old'});
    if(replacement==='session') f.state.session.session_id='two';else f.state.currentView='sdr';
    f.tick();assert.equal(f.jobs.length,0);}
});

test('Presentation wakes the queued measurement without the polling delay', () => {
  const f=fixture();
  f.schedule({lane:'hdr',key:'old'});
  f.schedule({lane:'hdr',key:'new'});
  f.tick(0); assert.equal(f.jobs.length,0,'the fallback poll is still deferred');
  f.wake('hdr'); f.wake('hdr'); f.tick(0);
  assert.equal(f.jobs.length,1);
  assert.equal(f.jobs[0].key,'new');
  f.tick(); assert.equal(f.jobs.length,1);
});
test('Presentation wake preserves interaction, generation and session guards', () => {
  for(const reason of ['interaction','frame','generation','session']) {
    const f=fixture();f.schedule({lane:'hdr',key:'one'});
    if(reason==='interaction') f.state.previewScheduler.interacting=true;
    if(reason==='frame') f.state.gpuDraftInFlight={};
    if(reason==='generation') f.state.previewGeneration.hdr++;
    if(reason==='session') f.state.session.session_id='two';
    f.wake('hdr');f.tick();assert.equal(f.jobs.length,0,reason);
  }
});

test('A GPU fence retiring after presentation wakes without another poll', () => {
  const f=fixture(); f.state.previewScheduler.frameInFlight=true;
  f.schedule({lane:'hdr',key:'one'}); f.wake('hdr'); f.tick(0);
  assert.equal(f.jobs.length,0);
  f.state.previewScheduler.frameInFlight=false;
  f.wake('hdr'); f.tick(0);
  assert.equal(f.jobs.length,1);
  f.tick(); assert.equal(f.jobs.length,1);
});

test('A current reduced fallback parks the anchor and an exact presentation wakes it', () => {
  const f = fixture();
  f.state.acceptedPresentation = { lane: 'hdr', exact: false, generation: 1, reducedNotice: 'Reduced' };
  f.state.previewScheduler.interacting = true;
  f.schedule({ lane: 'hdr', key: 'old' });
  f.tick();
  assert.equal(f.timerCount(), 1, 'active input still polls');
  f.state.previewScheduler.interacting = false;
  f.tick();
  assert.equal(f.timerCount(), 0, 'settled refusal has no recurring timer');

  f.schedule({ lane: 'hdr', key: 'latest' });
  f.tick();
  assert.equal(f.timerCount(), 0);
  assert.deepEqual(f.jobs, []);

  f.state.previewGeneration.hdr++;
  f.state.acceptedPresentation = { lane: 'hdr', exact: true, generation: 2 };
  f.wake('hdr', { parkedOnly: true });
  f.tick(0);
  assert.equal(f.jobs.length, 1);
  assert.equal(f.jobs[0].key, 'latest');
  assert.equal(f.timerCount(), 0);
});

function measurementFixture() {
  const f = fixture();
  const calls = [], evidence = [], warnings = [];
  const identity = { gradeSourceIdentity: 'authored-sdr', grainPreparation: 'grain-a' };
  Object.assign(f.state, {
    editRevision: 10, adjustments: { hdr: {} }, gpuRenderSerial: 1,
  });
  f.state.session.source = { width: 2000, height: 1500 };
  Object.assign(f.state.gpuPreview, {
    available: true,
    measureEditingPeak: (...args) => {
      const work = Promise.withResolvers();
      calls.push({ revision: args[6], options: args.at(-1), ...work });
      return work.promise;
    },
  });
  Object.assign(f.context, {
    AbortController, els: { previewCanvas: {} },
    console: { warn: (...args) => warnings.push(args) },
    localsBypassed: () => true, sampleCurvePoints() {},
    requiredProcessingLongEdge: () => 1600, projectReferenceWhiteNits: () => 203,
    scopePresentationIdentity: () => ({ ...identity }),
    recordEditingMeasurement: (_lane, value) => evidence.push(value.anchor),
    invalidatePreview() {}, debouncePreview() {}, auxiliaryGpuCancelled: () => false,
  });
  vm.runInContext(declarations('peakPreparationMatches', 'measureExactHighlightAnchor'), f.context);
  return { ...f, calls, evidence, warnings, identity };
}

test('A native anchor cannot publish after its SDR source or Grain preparation changes', async () => {
  for (const [field, replacement] of [['gradeSourceIdentity', 'generated-sdr'], ['grainPreparation', 'grain-b']]) {
    const f = measurementFixture();
    f.state.currentView = 'sdr';
    f.state.previewGeneration.sdr = 1;
    const measured = f.context.measureExactHighlightAnchor({ lane: 'sdr', key: 'current', used: 1 });
    assert.equal(f.calls[0].options.identity, 'authored-sdr');
    f.identity[field] = replacement;
    assert.equal(f.calls[0].options.isCurrent(), false);
    f.calls[0].resolve({ highlightAnchor: { key: 'current', value: 2 } });
    assert.equal(await measured, null);
    assert.deepEqual(f.evidence, []);
  }
});

test('An anchor that races a write restarts with the acknowledged revision', async () => {
  const f = measurementFixture();
  const request = { lane: 'hdr', key: 'current', used: 1 };
  const measured = f.context.measureExactHighlightAnchor(request);
  const write = Promise.withResolvers();
  f.state.editCommandQueue = write.promise;
  f.calls[0].reject(Object.assign(Error('Edit revision mismatch'), { status: 409 }));
  await Promise.resolve();
  assert.equal(f.timerCount(), 0, 'wait for the write acknowledgement');
  f.state.editRevision++;
  write.resolve(true);
  assert.equal(await measured, null);
  assert.deepEqual(f.warnings, []);
  f.tick();
  assert.equal(f.calls[1].revision, 11);
  f.calls[1].resolve({ highlightAnchor: { key: 'current', value: 2 } });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.evidence, [2]);
});

test('Suspending Grade cancels queued and running anchors without publishing', async () => {
  const f = measurementFixture();
  const measured = f.context.measureExactHighlightAnchor({ lane: 'hdr', key: 'current', used: 1 });
  f.schedule({ lane: 'hdr', key: 'current', used: 1 });
  assert.ok(f.timerCount());
  f.state.activeWorkflow = 'export';
  f.context.cancelHighlightAnchorMeasurements();
  assert.equal(f.calls[0].options.signal.aborted, true);
  assert.equal(f.calls[0].options.isCurrent(), false);
  f.calls[0].resolve({ highlightAnchor: { key: 'current', value: 2 } });
  assert.equal(await measured, null);
  f.tick();
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.evidence, []);
});

test('Returning from Export restarts the interrupted anchor only for the same photo', () => {
  for (const samePhoto of [true, false]) {
    const f = fixture();
    f.schedule({ lane: 'hdr', key: 'latest' });
    f.state.activeWorkflow = 'export';
    f.context.cancelHighlightAnchorMeasurements();
    f.tick();
    assert.deepEqual(f.jobs, []);
    if (!samePhoto) f.state.session.session_id = 'next';
    f.state.activeWorkflow = 'grade';
    f.context.resumeHighlightAnchorMeasurement('hdr');
    f.tick();
    assert.deepEqual(f.jobs.map(job => job.key), samePhoto ? ['latest'] : []);
  }
});
