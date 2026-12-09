const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { leaveCurrentPhoto } = require('../../frontend/photo-transition');

const source = fs.readFileSync(path.join(__dirname, '../main.js'), 'utf8');
const nextTurn = () => new Promise(resolve => setImmediate(resolve));

function setupClose({ dirty = true, sidecar = false, library = false } = {}) {
  const handlers = new Map();
  const events = [];
  const diagnostics = [];
  const prompts = [];
  const retirements = [];
  const window = {
    isDestroyed: () => false,
    close: () => events.push('close'),
    setEnabled: enabled => events.push(enabled ? 'enable' : 'disable'),
    webContents: { isCrashed: () => false, send: (_channel, { command }) => events.push(command) },
  };
  const editor = { role: 'main', window, ready: true };
  const context = vm.createContext({
    ipcMain: { handle: (name, callback) => handlers.set(name, callback), on() {} },
    validateSender: event => event.record, mainWindow: window, windowFailure: null,
    shuttingDown: false, beginShutdown: () => events.push('quit'), dispatchPendingOpenPaths() {},
    desktopEvent: (area, event, data) => diagnostics.push([area, event, data.operation, data.outcome, data.reason]),
    documentState: { dirty, sidecar, displayName: 'Project' },
    safeSuggestedName: value => value, updateWindowDocumentState() {}, leaveCurrentPhoto,
    backend: { url: 'http://localhost', authoringSecret: 'test' },
    windows: new Map(library ? [['library', {}]] : []),
    dialog: { showMessageBox(_parent, options) {
      if (options.type === 'error') { events.push('error'); return Promise.resolve({ response: 0 }); }
      return new Promise(resolve => prompts.push(response => resolve({ response })));
    } },
    fetch(url, options) {
      assert.equal(url, 'http://localhost/api/session/current');
      assert.equal(options.method, 'DELETE');
      assert.equal(options.headers['X-HDR-Finisher-Token'], 'test');
      return new Promise(resolve => retirements.push(ok => resolve({ ok })));
    },
  });
  vm.runInContext(source.slice(source.indexOf('function registerIpc()'), source.indexOf('function updateWindowDocumentState()')) +
    source.slice(source.indexOf('async function choosePhotoTransition('), source.indexOf('async function beginShutdown()')) +
    '\nregisterIpc();', context);
  return {
    context, events, prompts, retirements, diagnostics,
    close: quit => context.requestClose(editor, quit),
    complete: allowed => handlers.get('desktop:complete-photo-close')({ record: editor }, allowed),
    saved: () => handlers.get('desktop:set-document-state')({ record: editor }, { dirty: false }),
  };
}

test('overlapping window close and Quit share one decision, and Cancel clears both', async () => {
  const { close, context, events, prompts, diagnostics } = setupClose();
  const attempt = close();
  await close(true);
  assert.equal(prompts.length, 1);
  prompts[0](2);
  await attempt;
  assert.deepEqual(events, []);
  assert.deepEqual(diagnostics, [['app', 'photo_close_outcome', 'quit', 'vetoed', 'photo_transition_declined']]);

  context.documentState.dirty = false;
  await close();
  assert.deepEqual(events, ['close']);
});

test('repeated Quit waits for the single outstanding Save acknowledgement', async () => {
  const { close, saved, events, prompts } = setupClose();
  const attempt = close(true);
  prompts[0](0);
  await nextTurn();
  await close(true);
  assert.equal(prompts.length, 1);
  assert.deepEqual(events, ['save']);
  await saved();
  await attempt;
  assert.deepEqual(events, ['save', 'quit']);
});

test('a cancelled project Save cannot close Grade on a later clean document state', async () => {
  const { close, complete, saved, events, prompts } = setupClose();
  const attempt = close(true);
  prompts[0](0);
  await nextTurn();
  await complete(false);
  await attempt;
  await saved();
  assert.deepEqual(events, ['save']);
  await close();
  assert.deepEqual(events, ['save', 'close']);
});

test('a close decision cannot close a replacement editor', async () => {
  const { close, context, events, prompts } = setupClose();
  const attempt = close();
  context.mainWindow = { close() { events.push('replacement closed'); } };
  prompts[0](1);
  await attempt;
  assert.deepEqual(events, []);
});

test('closing Grade with Library open waits for the backend to retire the photo', async () => {
  const { close, complete, events, retirements } = setupClose({ sidecar: true, library: true });
  const cancelled = close(true);
  assert.deepEqual(events, ['close-photo']);
  await complete(false);
  await cancelled;
  assert.equal(retirements.length, 0);

  const attempt = close();
  await complete(true);
  await nextTurn();
  assert.deepEqual(events, ['close-photo', 'close-photo', 'disable']);
  assert.equal(retirements.length, 1);
  retirements[0](true);
  await attempt;
  assert.deepEqual(events, ['close-photo', 'close-photo', 'disable', 'enable', 'close']);
});

test('a failed session retirement leaves Grade available for another close attempt', async () => {
  const { close, events, retirements } = setupClose({ dirty: false, library: true });
  const attempt = close();
  await nextTurn();
  retirements[0](false);
  await attempt;
  assert.deepEqual(events, ['disable', 'enable', 'error']);

  const retry = close();
  await nextTurn();
  retirements[1](true);
  await retry;
  assert.deepEqual(events, ['disable', 'enable', 'error', 'disable', 'enable', 'close']);
});

for (const outcome of ['cancelled','failed','saved']) {
  test(`desktop Save reports ${outcome} without retaining an abandoned close`, async () => {
    const answers = [];
    const context = vm.createContext({
      desktop: {completePhotoClose:async allowed=>answers.push(allowed)},
      saveProjectToPath:async()=>{if(outcome==='failed')throw Error('Write failed');return outcome==='saved';},
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../../frontend/desktop-commands.js'),'utf8'),context);
    const saving=context.handleDesktopCommand('save');
    if(outcome==='failed')await assert.rejects(saving,/Write failed/);
    else assert.equal(await saving,outcome==='saved');
    assert.deepEqual(answers,outcome==='saved'?[]:[false]);
  });
}
