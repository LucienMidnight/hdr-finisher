const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {createGradeForeground}=require("../frontend/library-grants");

function harness(detached=false) {
  const requests = [], listeners = [], tickets=[];
  let now=0;
  const timers = new Map();
  let suspended = 0;
  let tick;
  const c = { suspendGradeInstruments:()=>suspended++, state: { activeWorkflow: "grade" },
    crypto:{randomUUID:()=>"grade"},
    HDRCreateGradeForeground:options=>createGradeForeground({...options,now:()=>now,timer:c.setTimeout,clear:c.clearTimeout}),
    HDRGradeForegroundSender:ticket=>tickets.push(ticket),
    document: { hasFocus:()=>true, createElement: () => ({hidden:true,contains:()=>true,setAttribute(){},addEventListener(){}}), body:{append(){}},
      getElementById: () => ({hidden:true,contains:()=>true,addEventListener(){}}),
      addEventListener: (name, fn, capture) => listeners.push({surface:"document",name,fn,capture}) },
    addEventListener: (name, fn, capture) => listeners.push({surface:"window",name,fn,capture}),
    setInterval(fn){tick=fn;}, setTimeout: (fn,ms) => {const id=Symbol();timers.set(id,{fn,at:now+ms});return id;}, clearTimeout:id=>timers.delete(id),
    HDRLibraryHost:{isDetached:()=>detached}, fetch: async (url,options)=>{requests.push(JSON.parse(options.body));return {ok:true};} };
  c.window=c; vm.createContext(c);
  vm.runInContext(fs.readFileSync(path.join(__dirname,"../frontend/grade-saving.js"),"utf8"),c);
  const flush=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
  return {c,requests,tickets,poll:()=>tick(),get suspended(){return suspended;},
    advance(ms){
      const end=now+ms;
      while(true){
        const next=[...timers].filter(([,task])=>task.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];
        if(!next)break;
        const [id,{fn,at}]=next;now=at;timers.delete(id);fn();
      }
      now=end;
    },
    async fire(name,{swallowed=false,elementBlur=false,trusted=true,pointerId=1,pointerType="mouse",buttons=1,onTarget=()=>{}}={}) {
      let stopped = false;
    // A canvas tool stops the event during document capture (HSL) or at the target (Retouch).
    for(const l of listeners.filter(l=>l.name===name).sort((a,b)=>Number(Boolean(b.capture))-Number(Boolean(a.capture)))) {
      if(elementBlur && !l.capture)continue;
      if(swallowed && !(l.surface==="window" && l.capture))continue;
        l.fn({target:{closest:()=>true},isTrusted:trusted,pointerId,pointerType,buttons,
          preventDefault(){},stopImmediatePropagation(){stopped = true;}});
        if (stopped) break;
    }
      if (!stopped) onTarget();
    await flush();
  }};
}

test("Grade does not reload an external edit over a slider change made while checking", async () => {
  const {c, poll} = harness();
  const session = {session_id: "original", source: {filename: "photo.png"}};
  const external = {session_id: "external", source: session.source};
  const actions = [], checks = [], activated = [], messages = [];
  const {promise, resolve} = Promise.withResolvers();
  const node = () => ({setAttribute() {}, querySelector: () => ({})});
  Object.assign(c, {
    els: {sessionName: {}}, performance: {now: () => 0},
    syncDesktopDocumentState() {}, geometryDraftActive: () => false,
    status: {post: value => messages.push(value)},
    activateDesktopSession: async next => {
      c.state.session = next;
      c.state.documentDirty = Boolean(next.dirty);
      c.HDRGradeSaving.activated(next);
      activated.push(next.session_id);
    },
    fetch: async (_url, {body}) => {
      const {action, unsaved} = JSON.parse(body);
      actions.push(action);
      if (action === "check") checks.push(unsaved);
      const payload = action === "attach" ? {session} : action === "load" ? {session: external}
        : checks.length === 1 ? await promise : unsaved ? {} : {reload: true, grade: {}};
      return {ok: true, json: async () => payload};
    },
  });
  Object.assign(c.state, {session, documentDirty: false, globalEditGeneration: 0, editRevision: 0,
    previewGeneration: {hdr: 1, sdr: 1}});
  c.document.getElementById = node;
  await c.HDRGradeSaving.open(session);
  c.HDRGradeSaving.activated(session);
  const drain = async () => (await c.HDRGradeSaving.pauseForProjectOpen())();

  poll();
  c.state.globalEditGeneration++;
  c.state.documentDirty = true;
  resolve({reload: true, grade: {}});
  await drain();
  assert.deepEqual(activated, []);
  assert.equal(c.state.documentDirty, true);
  assert.deepEqual(messages, []);
  poll();
  await drain();
  assert.deepEqual(checks, [false, true]);

  c.state.documentDirty = false;
  poll();
  await drain();
  assert.deepEqual(actions, ["attach", "check", "check", "check", "load"]);
  assert.deepEqual(activated, ["external"]);
  assert.equal(c.state.documentDirty, false, "a reloaded grade is clean, not unknown");
});

test("Grade shows Saving until the newest ticket is durable", async () => {
  const {c} = harness();
  const session = {session_id: "one", source: {filename: "photo.png"}};
  const nodes = new Map();
  c.document.getElementById = id => {
    if (!nodes.has(id)) nodes.set(id, {setAttribute() {}, addEventListener() {}, querySelector: () => ({})});
    return nodes.get(id);
  };
  Object.assign(c, {els: {sessionName: {}}, performance: {now: () => 0}, status: {post() {}}});
  Object.assign(c.state, {session, documentDirty: false, editRevision: 0, globalEditGeneration: 0});
  c.fetch = async () => ({ok: true, json: async () => ({session})});
  const saving = c.HDRGradeSaving;
  await saving.open(session);
  saving.activated(session);
  const label = () => nodes.get("grade-save-state").textContent;
  assert.equal(label(), "All changes saved");
  const editApplied = saving.queueing("one");
  assert.equal(label(), "Saving…");
  saving.trackRecovery("one", {recovery_ticket: 1, recovery_durable: false});
  editApplied();
  saving.trackRecovery("one", {recovery_ticket: 2, recovery_durable: false});
  saving.trackRecovery("one", {recovery_ticket: 1, recovery_durable: true});
  saving.trackRecovery("other", {recovery_ticket: 3, recovery_durable: true});
  assert.equal(label(), "Saving…");
  saving.trackRecovery("one", {recovery_ticket: 2, recovery_durable: true});
  saving.trackRecovery("one", {recovery_ticket: 2, recovery_durable: false});
  assert.equal(label(), "All changes saved");
});

for (const transition of ["opening another photo", "closing the app"]) {
  test(transition + " waits for recovery and stops on a write error", async () => {
    const {c} = harness();
    const session = {session_id: "one", source: {filename: "photo.png"}};
    c.document.getElementById = () => ({setAttribute() {}, addEventListener() {}, querySelector: () => ({})});
    const {promise, resolve} = Promise.withResolvers();
    const {promise: started, resolve: requested} = Promise.withResolvers();
    const actions = [], errors = [];
    Object.assign(c, {els: {sessionName: {}}, performance: {now: () => 0},
      status: {post: value => errors.push(value)}, syncGlobalEditState: async () => true,
      projectIo: {responseErrorMessage: value => value.detail},
      HDRPhotoTransition: {leaveCurrentPhoto: async () => true}});
    Object.assign(c.state, {session, documentDirty: false, editRevision: 1, globalEditGeneration: 0});
    c.fetch = async (_url, {body}) => {
      const {action} = JSON.parse(body);
      actions.push(action);
      if (action === "durability") { requested(); return promise; }
      return {ok: true, json: async () => ({session})};
    };
    const saving = c.HDRGradeSaving;
    await saving.open(session);
    saving.trackRecovery("one", {recovery_ticket: 1, recovery_durable: false});
    let finished = false;
    const leave = saving.leave(transition)
      .then(allowed => { finished = true; return allowed; });
    await started;
    assert.equal(finished, false);
    assert.deepEqual(actions, ["attach", "durability"]);
    resolve({ok: false, json: async () => ({detail: "database or disk is full"})});
    assert.equal(await leave, false);
    assert.equal(errors.at(-1).severity, "attention");
    assert.match(errors.at(-1).message, /stayed open.*disk is full/);
  });
}


function savingHarness(request) {
  const {c, poll, fire} = harness();
  const session = {session_id: "photo", source: {filename: "photo.png"}};
  const nodes = new Map(), actions = [], errors = [];
  let now = 0;
  c.document.getElementById = id => {
    if (!nodes.has(id)) nodes.set(id, {setAttribute() {}, querySelector: () => ({})});
    return nodes.get(id);
  };
  Object.assign(c, {
    els: {sessionName: {}}, performance: {now: () => now},
    status: {post: error => errors.push(error)}, syncGlobalEditState: async () => true,
    syncDesktopDocumentState() {}, geometryDraftActive: () => false,
    projectIo: {responseErrorMessage: value => value.detail},
    HDRPhotoTransition: require("../frontend/photo-transition.js"),
    activateDesktopSession: async next => {
      c.state.session = next;
      c.state.documentDirty = Boolean(next.dirty);
      c.HDRGradeSaving.activated(next);
    },
    fetch: async (url, {body}) => {
      const data = JSON.parse(body);
      const {action, choice} = data;
      actions.push(action);
      if (action === "attach") return {ok: true, json: async () => ({session})};
      const reply = await request(action, url.split("/").at(-1), choice, data);
      return {ok: !reply.detail, json: async () => reply};
    },
  });
  Object.assign(c.state, {session, documentDirty: false, editRevision: 1,
    globalEditGeneration: 0, previewGeneration: {hdr: 1, sdr: 1}});
  return {c, session, actions, errors, poll, fire, saving: c.HDRGradeSaving,
    advance: () => { now = 1000; }, label: () => nodes.get("grade-save-state").textContent};
}

test("Grade fences slider input while replacing the backend session for an external grade", async () => {
  const {declarations} = require("./frontend-source.js");
  const started = Promise.withResolvers(), response = Promise.withResolvers();
  const replacement = {session_id: "external", source: {filename: "photo.png"}};
  const {c, session, saving, poll, fire, actions, errors} = savingHarness(async action => {
    if (action === "check") return {reload: true, grade: {}};
    if (action === "load") { started.resolve(); return response.promise; }
    return {};
  });
  await saving.open(session);
  saving.activated(session);
  const noop = () => {};
  const adjustments = {hdr: {exposure: 0}, shared: {local_adjustments_enabled: true}};
  Object.assign(c.state, {adjustments, currentView: "hdr", globalEditHistorySequence: 0});
  Object.assign(c, {syncProjectBadge: noop, updateExportAvailability: noop, renderVignetteCenter: noop,
    renderLocalMaskOverlay: noop, syncRangeControlFromState: noop, updateControlReadouts: noop,
    renderControlState: noop, invalidatePreview: noop, debouncePreview: noop});
  vm.runInContext(declarations("markGlobalEditDirty", "beginGlobalEditGesture", "syncGlobalEditState",
    "queueEditCommand", "commitAdjustmentValue", "toggleSectionBypass", "resolveAdjustmentPath",
    "getValueByPath", "setValueByPath"), c);
  const edit = () => { c.state.documentDirty = true; c.state.globalEditGeneration++; };
  poll();
  await started.promise;
  await fire("keydown", {onTarget: edit});
  await fire("input", {onTarget: edit});
  assert.equal(c.state.globalEditGeneration, 0, "the retiring session cannot accept user edits");
  assert.equal(await c.syncGlobalEditState(), false, "a Global save cannot target the retiring session");
  const control = {dataset: {}};
  c.beginGlobalEditGesture(control);
  c.markGlobalEditDirty();
  c.commitAdjustmentValue("hdr.exposure", 1);
  c.toggleSectionBypass({dataset: {sectionPath: "shared.local_adjustments_enabled"}});
  assert.deepEqual(control.dataset, {});
  assert.equal(c.state.globalEditGeneration, 0);
  assert.equal(c.state.documentDirty, false);
  assert.equal(adjustments.hdr.exposure, 0);
  assert.equal(adjustments.shared.local_adjustments_enabled, true);
  const leave = saving.leave("closing the app");
  await Promise.resolve();
  assert.deepEqual(actions, ["attach", "check", "load"], "Close waits for the replacement");
  response.resolve({session: replacement});
  assert.equal(await leave, true);
  assert.equal(c.state.session, replacement);
  assert.equal(await c.syncGlobalEditState(), true);
  c.beginGlobalEditGesture(control);
  await fire("input", {onTarget: c.markGlobalEditDirty});
  assert.equal(control.dataset.historyGestureActive, "true");
  assert.equal(c.state.globalEditGeneration, 1, "the new session can accept input");
  assert.ok(errors.every(message => message.severity !== "error"));
});

for (const action of ["save", "close"]) {
  test(`Grade ${action} waits for a released Clean Grain edit still deferred by preview warmup`, async () => {
    const {declarations} = require("./frontend-source.js");
    const acknowledgement = Promise.withResolvers(), started = Promise.withResolvers();
    const h = savingHarness(async request => request === "save" ? {dirty: false} : {});
    const {c, saving, session, actions} = h;
    await saving.open(session);
    saving.activated(session);
    vm.runInContext(declarations("syncDenoiseEditState", "flushDeferredDenoisePersist"), c);
    c.state.deferredDenoisePersist = {run() {
      c.state.editCommandQueue = acknowledgement.promise.then(value => {
        assert.equal(value, 0.65);
        c.state.editRevision++;
        c.state.documentDirty = true;
        return true;
      });
      started.resolve();
      return c.state.editCommandQueue;
    }};
    const result = action === "save" ? saving.save() : saving.leave("closing the app");
    await Promise.race([started.promise, result.then(() => assert.fail(`${action} skipped the deferred edit`))]);
    assert.deepEqual(actions, ["attach"]);
    acknowledgement.resolve(0.65);
    assert.equal(await result, true);
    assert.equal(actions.at(-1), "save");
    assert.equal(c.state.editRevision, 2);
  });
}

for (const pathToConflict of ["known conflict", "Autosave check", "Unsaved changes → Save"]) {
  test(`A leave through ${pathToConflict} can use the file's grade despite a new backend session ID`, async () => {
    const requests = [], choices = [];
    const reloaded = {session_id: "reloaded", source: {filename: "photo.png"}};
    const {c, session, saving, poll, errors} = savingHarness(async (action, id, choice) => {
      requests.push([action, id]);
      if ((action === "check" && id === session.session_id) || action === "save") return {conflict: true};
      if (action === "resolve") return choice === "file" ? {reload: true, grade: {}, dirty: true, revision: 1} : {conflict: true};
      if (action === "load") return {session: reloaded};
      return {};
    });
    await saving.open(session);
    saving.activated(session);
    c.state.documentDirty = true;
    c.state.appPreferences = {gradeAutosave: pathToConflict === "Autosave check"};
    c.HDRDialogs = {choose: async (_message, _options, {title}) => {
      choices.push(title);
      return title === "Unsaved changes" ? "save" : "file";
    }};
    if (pathToConflict === "known conflict") {
      const choose = c.HDRDialogs.choose;
      c.HDRDialogs.choose = async () => "cancel";
      poll();
      (await saving.pauseForProjectOpen())();
      c.HDRDialogs.choose = choose;
      assert.equal(saving.conflict(), true);
    }
    assert.equal(await saving.leave("opening another photo"), true);
    assert.deepEqual(choices, pathToConflict === "Unsaved changes → Save"
      ? ["Unsaved changes", "Grade changed elsewhere"] : ["Grade changed elsewhere"]);
    assert.equal(c.state.session, reloaded);
    assert.equal(c.state.documentDirty, false);
    assert.equal(saving.active(), true);
    assert.deepEqual(requests.at(-1), pathToConflict === "known conflict" ? ["check", "reloaded"] : ["load", "photo"]);
    assert.deepEqual(errors, []);
  });
}

test("A late conflict reload cannot replace a photo opened since the leave started", async () => {
  const {promise: loadStarted, resolve: startLoad} = Promise.withResolvers();
  const {promise: loadResponse, resolve: finishLoad} = Promise.withResolvers();
  const {c, session, saving, errors} = savingHarness(async action => {
    if (action === "check") return {conflict: true};
    if (action === "resolve") return {reload: true, grade: {}, dirty: true, revision: 1};
    if (action === "load") { startLoad(); return loadResponse; }
    return {};
  });
  await saving.open(session);
  saving.activated(session);
  c.state.documentDirty = true;
  c.HDRDialogs = {choose: async () => "file"};
  const leaving = saving.leave("closing the app");
  await loadStarted;
  const another = {session_id: "another", source: {filename: "another.png"}};
  await saving.open(another);
  c.state.session = another;
  saving.activated(another);
  finishLoad({session: {session_id: "reloaded", source: session.source}});
  assert.equal(await leaving, false);
  assert.equal(c.state.session, another);
  assert.equal(c.state.documentDirty, true);
  assert.equal(errors.at(-1).severity, "attention");
  assert.match(errors.at(-1).message, /app stayed open/);
});

test("Quit sends the exact reviewed grade token and explains a rejected choice", async () => {
  const fingerprint = "e".repeat(64);
  const message = "The grade was edited again. The newer edits are still open.";
  const events = [], choices = [];
  const { c, session, saving, errors } = savingHarness(async (action, _id, _choice, data) => {
    if (action === "check") return { conflict: true, revision: 1, external_fingerprint: fingerprint };
    if (action === "resolve") {
      choices.push(data);
      return { conflict: true, revision: 2, resolution_retry: true, resolution_message: message };
    }
    return {};
  });
  await saving.open(session);
  saving.activated(session);
  c.state.documentDirty = true;
  c.HDRDialogs = { choose: async () => "mine" };
  c.HDRDiagnostics = { event: (area, event, detail) => events.push([area, event, detail.outcome]) };
  assert.equal(await saving.leave("closing the app"), false);
  assert.deepEqual(choices, [{ action: "resolve", choice: "mine", external_fingerprint: fingerprint, expected_revision: 1 }]);
  assert.equal(c.state.documentDirty, true);
  assert.deepEqual(events, [["grade", "leave_outcome", "vetoed"]]);
  assert.equal(errors.at(-1).severity, "attention");
  assert.ok(errors.at(-1).message.includes(message));
});

test("Autosave off can discard a failed recovery without waiting for durability", async () => {
  const h = savingHarness(async action => action === "discard" ? {discarded: true} : {detail: "disk full"});
  const {c, session, saving} = h;
  await saving.open(session);
  saving.activated(session);
  Object.assign(c.state, {documentDirty: true, appPreferences: {gradeAutosave: false}});
  saving.trackRecovery(session.session_id, {recovery_ticket: 3, recovery_durable: false});
  c.HDRDialogs = {choose: async (_message, choices) => {
    assert.ok(choices.some(choice => choice.value === "discard"));
    return "discard";
  }};
  assert.equal(await saving.leave("closing the app"), true);
  assert.deepEqual(h.actions, ["attach", "discard"]);
  assert.deepEqual(h.errors, []);
});

test("the background check stays quiet while Save changes is open", async () => {
  const h = savingHarness(async action => action === "discard" ? {discarded: true} : {detail: "disk full"});
  const {c, session, saving} = h;
  await saving.open(session);
  saving.activated(session);
  Object.assign(c.state, {documentDirty: true, appPreferences: {gradeAutosave: false}});
  c.HDRDialogs = {choose: async () => {
    h.poll();
    await new Promise(resolve => setImmediate(resolve));
    return "discard";
  }};
  assert.equal(await saving.leave("closing the app"), true);
  assert.deepEqual(h.actions, ["attach", "discard"]);
  assert.deepEqual(h.errors, []);
});

test("Autosave off still blocks leaving when a requested save or discard fails", async () => {
  const h = savingHarness(async () => ({detail: "disk full"}));
  const {c, session, saving} = h;
  await saving.open(session);
  saving.activated(session);
  Object.assign(c.state, {documentDirty: true, appPreferences: {gradeAutosave: false}});
  saving.trackRecovery(session.session_id, {recovery_ticket: 3, recovery_durable: false});
  c.HDRDialogs = {choose: async () => "save"};
  assert.equal(await saving.leave("opening another photo"), false);
  c.HDRDialogs.choose = async () => "discard";
  assert.equal(await saving.leave("opening another photo"), false);
  assert.deepEqual(h.actions, ["attach", "save", "discard"]);
  assert.match(h.errors.at(-1).message, /stayed open.*disk full/);
});

for (const transition of ["manual Save", "leave"]) {
  test(transition + " joins a running autosave and does not save the same draft again", async () => {
    const {promise: writing, resolve: finish} = Promise.withResolvers();
    const {promise: started, resolve: start} = Promise.withResolvers();
    const h = savingHarness(async action => {
      if (action === "save") { start(); return writing; }
      return {};
    });
    const {c, session, saving} = h;
    await saving.open(session);
    saving.activated(session);
    c.state.documentDirty = true;
    saving.render();
    h.advance();
    h.poll();
    await started;
    let complete = false;
    const pending = (transition === "leave" ? saving.leave("closing the app") : saving.save())
      .then(value => { complete = true; return value; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(complete, false);
    finish({dirty: false, recovery_durable: true});
    assert.equal(await pending, true);
    assert.equal(h.actions.filter(action => action === "save").length, 1);
    assert.equal(h.label(), "All changes saved");
  });
}

test("a source replacement payload is tracked before the next check or leave", async () => {
  const h = savingHarness(async () => ({detail: "database or disk is full"}));
  const {c, session, saving} = h;
  await saving.open(session);
  saving.activated(session);
  Object.assign(c.state, {session: {...session, recovery_ticket: 4, recovery_durable: false}, documentDirty: true});
  saving.render();
  assert.equal(h.label(), "Saving…");
  assert.equal(await saving.leave("closing the app"), false);
  assert.deepEqual(h.actions, ["attach", "durability"]);
  assert.match(h.errors.at(-1).message, /stayed open.*disk is full/);
});

for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) {
  test(`Grade resumes when a canvas tool consumes ${end}`, async () => {
    const h=harness();await h.fire("pointerdown");h.advance(3000);
    assert.equal(h.tickets.at(-1).active,true,"A stationary held pointer still owns Grade");
    await h.fire(end,{swallowed:true});h.advance(2499);
    assert.equal(h.tickets.at(-1).active,true);
    h.advance(1);assert.equal(h.tickets.at(-1).active,false);
  });
}

for (const end of ["pointermove", "pointerover", "mouseup"]) {
  test(`Grade recovers a missed release when ${end} reports no buttons down`, async () => {
    const h=harness();await h.fire("pointerdown");h.advance(5000);
    await h.fire(end,{buttons:0,swallowed:true});
    h.advance(2499);assert.equal(h.tickets.at(-1).active,true);
    h.advance(1);assert.equal(h.tickets.at(-1).active,false);
  });
}

test("Grade stops renewing a missing release after 30 seconds without pointer activity", async () => {
  const h=harness();await h.fire("pointerdown");h.advance(29000);
  await h.fire("pointermove"); // Live, held movement resets the backstop.
  h.advance(32499);assert.equal(h.tickets.at(-1).active,true);
  h.advance(1);assert.equal(h.tickets.at(-1).active,false);
  const released=h.tickets.length;
  h.advance(30000);assert.equal(h.tickets.length,released);
});

test("moving focus between controls keeps the ticket; leaving the window releases it", async()=>{
  const h=harness();await h.fire("pointerdown");await h.fire("blur",{elementBlur:true});
  assert.deepEqual(h.tickets.map(r=>r.active),[true]);
  await h.fire("blur");assert.deepEqual(h.tickets.map(r=>r.active),[true,false]);
});

test("hiding Grade releases an interrupted gesture",async()=>{
  const h=harness();await h.fire("pointerdown");h.c.document.hidden=true;
  await h.fire("visibilitychange");assert.deepEqual(h.tickets.map(r=>r.active),[true,false]);
});

test("trusted wheel and drag movement renew the ticket with the Library detached",async()=>{
  const h=harness(true);await h.fire("input",{trusted:false});
  assert.equal(h.tickets.length,0);
  await h.fire("wheel");h.advance(350);
  await h.fire("pointerdown");h.advance(350);await h.fire("pointermove");
  await h.fire("pointerup");
  h.advance(2499);assert.equal(h.tickets.at(-1).active,true);
  h.advance(1);assert.equal(h.tickets.at(-1).active,false);
  assert.deepEqual(h.requests,[],"No legacy gesture pause was sent");
});

test("Library return revokes work immediately while a visibility request is still queued",async()=>{
  const h=harness();let unblock;
  h.c.fetch=async(url,options)=>{
    h.requests.push(JSON.parse(options.body));
    if(h.requests.length===1)await new Promise(resolve=>{unblock=resolve;});
    return {ok:true};
  };
  await h.fire("hdrfinisher:workflowchange");
  await h.fire("pointerdown");
  const finish=h.c.HDRGradeForeground.begin();
  h.c.state.activeWorkflow="import";await h.fire("hdrfinisher:workflowchange");
  assert.deepEqual(h.tickets.map(r=>r.active),[true,false]);
  assert.equal(h.suspended,1);
  h.c.state.activeWorkflow="grade";await h.fire("hdrfinisher:workflowchange");
  finish();h.advance(500);
  assert.deepEqual(h.tickets.map(r=>r.active),[true,false],"Old completion cannot revive the ticket");
  h.c.state.activeWorkflow="import";await h.fire("hdrfinisher:workflowchange");
  assert.equal(h.requests.length,1);
  unblock();for(let i=0;i<50;i++)await Promise.resolve();
  assert.equal(h.requests.length,4);
  assert.ok(h.requests.slice(1).every(r=>!r.paused&&r.grade_active===false));
});

test("repeated Grade edit notifications keep unchanged save labels intact", async () => {
  const {c} = harness();
  const session = {session_id: "photo", source: {filename: "photo.png"}};
  const nodes = new Map(), writes = [], notifications = [];
  const textNode = key => ({
    text: "",
    get textContent() { return this.text; },
    set textContent(value) { this.text = value; writes.push([key, value]); },
  });
  const node = id => {
    if (!nodes.has(id)) {
      const span = textNode(`${id} span`);
      nodes.set(id, Object.defineProperties(textNode(id), {
        setAttribute: {value() {}}, querySelector: {value: () => span},
      }));
    }
    return nodes.get(id);
  };
  c.document.getElementById = node;
  c.els = {sessionName: textNode("name")};
  c.performance = {now: () => 0};
  c.HDRGradeLibraryPictures = {changed: key => notifications.push(key)};
  c.fetch = async () => ({ok: true, json: async () => ({session, name: "Copy"})});
  Object.assign(c.state, {session, documentDirty: false, editRevision: 4,
    globalEditGeneration: 0, previewGeneration: {hdr: 1, sdr: 2}});
  await c.HDRGradeSaving.open(session);
  c.HDRGradeSaving.activated(session);
  assert.equal(c.els.sessionName.textContent, "photo.png · Copy");
  assert.equal(node("grade-save-state").textContent, "All changes saved");

  writes.length = 0;
  c.state.documentDirty = true;
  c.state.globalEditGeneration++;
  c.HDRGradeSaving.render();
  c.state.globalEditGeneration++;
  c.HDRGradeSaving.render();
  assert.deepEqual(writes, [["grade-save-state", "Unsaved changes"]]);
  assert.deepEqual(notifications, ["photo:1:2:1", "photo:1:2:2"]);
  assert.equal(node("grade-unsaved-dot").hidden, false);
});
