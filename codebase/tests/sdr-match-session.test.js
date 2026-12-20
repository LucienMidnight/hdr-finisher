const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

test('module matches follow the SDR lane and current photo, restoring the normal tip after a match', () => {
 const button = {dataset: {tip: 'Copy HDR bloom settings once.'}};
 const state = {currentView: 'sdr'};
 const context = vm.createContext({state, els: {sdrMatchModuleActions: [button]}});
 vm.runInContext(fs.readFileSync(path.join(__dirname, '../frontend/sdr-match-ui.js'), 'utf8'), context);
 context.refreshSdrMatchButtons();
 assert.equal(button.disabled, true);
 assert.match(button.dataset.tooltip, /Open a photo/);
 state.session = {session_id: 'old'};
 state.sdrMatchInFlight = 'old';
 context.refreshSdrMatchButtons();
 assert.equal(button.disabled, true);
 assert.match(button.dataset.tooltip, /Wait/);
 state.session = {session_id: 'new'};
 context.refreshSdrMatchButtons();
 assert.equal(button.disabled, false);
 assert.equal(button.hidden, false);
 assert.equal(button.dataset.tooltip, undefined);
 assert.equal(button.dataset.tip, 'Copy HDR bloom settings once.');
 state.currentView = 'hdr';
 context.refreshSdrMatchButtons();
 assert.equal(button.hidden, true);
});

test('a truncated Match candidate response stops the GPU worker without rejecting', async () => {
 const calls = [], errors = [];
 const context = vm.createContext({
  state: {session: {session_id: 'photo', source: {width: 800, height: 600}},
   gpuPreview: {renderMatchCandidate: () => calls.push('render')}},
  fetch: async url => {
   calls.push(url);
   return {ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected end of JSON'); }};
  },
  performance, console: {warn: (_message, error) => errors.push(error.name)},
 });
 vm.runInContext(fs.readFileSync(path.join(__dirname, '../frontend/sdr-match-ui.js'), 'utf8'), context);
 await context.serveSdrMatchCandidates('photo', 2, () => false);
 assert.deepEqual(calls, ['/api/session/photo/sdr-match/candidate?wait_ms=500']);
 assert.deepEqual(errors, ['SyntaxError']);
});

for (const responseStatus of [200, 409, 500]) {
 test(`a Match response (${responseStatus}) for a replaced photo cannot update the new photo`, async () => {
  let finish, requested;
  const pending = new Promise(resolve => { requested = resolve; });
  const messages = [], effects = [];
  const document = { global_adjustments: {} };
  const context = {
   state: { session: {session_id: 'old'}, editDocument: document, editRevision: 2, renderingMode: 'cpu' },
   els: { sdrMatchEntire: {} }, syncGlobalEditState: async () => true,
   setIndeterminatePreviewMessage() {}, hidePreviewMessage: () => effects.push('hide'), renderLaneChrome: () => effects.push('chrome'),
   fetch: () => { requested(); return new Promise(resolve => { finish = resolve; }); },
   safeJson: response => response.json(),
   refreshEditState: async () => effects.push('refresh'),
   responseErrorMessage: result => result.detail,
   status: { post: message => messages.push(message) }, console: { error() {} },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../frontend/sdr-match-ui.js'), 'utf8'), context);
  const flight = context.setSdrMatch();
  await pending;
  context.state.session = {session_id: 'new'};
  finish({status: responseStatus, ok: responseStatus === 200, json: async () => ({revision: 99, document: {}, detail: 'old error'})});
  assert.equal(await flight, false);
  assert.equal(context.state.editDocument, document);
  assert.equal(context.state.editRevision, 2);
  assert.deepEqual(messages, []);
  assert.deepEqual(effects, []);
 });
}

test('whole Match hands an outstanding recovery ticket to Grade saving', async () => {
 const tracked = [];
 const result = {revision: 3, dirty: true, recovery_ticket: 7, recovery_durable: false,
  document: {global_adjustments: {sdr: {}}}};
 const noop = () => {};
 const context = vm.createContext({
  state: {session: {session_id: 'photo'}, editDocument: {}, editRevision: 2, renderingMode: 'cpu',
   previewControllers: {}, previewCache: {}, gpuPreparedLane: {}, currentView: 'hdr', compareLayout: 'single'},
  els: {}, syncGlobalEditState: async () => true, setIndeterminatePreviewMessage: noop,
  fetch: async () => ({status: 200, ok: true, json: async () => result}),
  safeJson: response => response.json(), recordAcknowledgedLocals: noop, loadDenoiseDocument: noop,
  HDRGradeSaving: {trackRecovery: (id, payload) => tracked.push([id, payload.recovery_ticket, payload.recovery_durable])},
  invalidatePreview: noop, renderLaneChrome: noop, renderLocalAdjustments: noop, prepareInactivePreview: noop,
  syncDesktopDocumentState: noop, status: {post: noop}, hidePreviewMessage: noop,
 });
 vm.runInContext(fs.readFileSync(path.join(__dirname, '../frontend/sdr-match-ui.js'), 'utf8'), context);
 assert.equal(await context.setSdrMatch(), true);
 assert.deepEqual(tracked, [['photo', 7, false]]);
});

test('a Match error still belongs to the photo that requested it', async () => {
 const messages = [], effects = [];
 const context = {
  state: {session: {session_id: 'current'}, editDocument: {}, renderingMode: 'cpu'}, els: {},
  syncGlobalEditState: async () => true, setIndeterminatePreviewMessage() {},
  fetch: async () => ({status:500,ok:false,json:async()=>({detail:'Cannot match this photo'})}),
  safeJson: response=>response.json(), responseErrorMessage: result=>result.detail,
  hidePreviewMessage: ()=>effects.push('hide'), renderLaneChrome: ()=>effects.push('chrome'),
  status: {post: message=>messages.push(message)}, console: {error(){}},
 };
 vm.createContext(context);
 vm.runInContext(fs.readFileSync(path.join(__dirname, '../frontend/sdr-match-ui.js'), 'utf8'), context);
 assert.equal(await context.setSdrMatch(),false);
 assert.equal(messages.length,1);assert.equal(messages[0].message,'Cannot match this photo');
 assert.deepEqual(effects,['hide','chrome']);
});


test('candidate polling distinguishes a not-yet-open bridge from an explicitly closed one', async () => {
 const activeHeaders = ['0', 'closed'];
 let polls = 0, timers = 0;
 const context = vm.createContext({
  state: {session: {session_id: 'photo', source: {width: 800, height: 600}}},
  fetch: async (_url, options) => {
   assert.equal(options.cache, "no-store");
   polls++;
   assert.ok(activeHeaders.length, 'closed candidate bridge was queried again');
   const active = activeHeaders.shift();
   return {ok: true, status: 204, headers: {get: () => active}};
  },
  window: {setTimeout(resolve) { timers++; resolve(); }},
  performance,
 });
 vm.runInContext(fs.readFileSync(path.join(__dirname, '../frontend/sdr-match-ui.js'), 'utf8'), context);
 await context.serveSdrMatchCandidates('photo', 2, () => false);
 assert.equal(polls, 2);
 assert.equal(timers, 1);
});
