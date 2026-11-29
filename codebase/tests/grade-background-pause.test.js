const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function harness() {
  const detached = false;
  const requests = [], listeners = [];
  const timers = new Map();
  let suspended = 0;
  let tick;
  const c = { suspendGradeInstruments:()=>suspended++, state: { activeWorkflow: "grade" },
    document: { createElement: () => ({hidden:true,contains:()=>true,setAttribute(){},addEventListener(){}}), body:{append(){}},
      getElementById: () => ({hidden:true,contains:()=>true,addEventListener(){}}),
      addEventListener: (name, fn, capture) => listeners.push({surface:"document",name,fn,capture}) },
    addEventListener: (name, fn, capture) => listeners.push({surface:"window",name,fn,capture}),
    setInterval(fn){tick=fn;}, setTimeout: fn => {const id=Symbol();timers.set(id,fn);return id;}, clearTimeout:id=>timers.delete(id),
    HDRLibraryHost:{isDetached:()=>detached}, fetch: async (url,options)=>{requests.push(JSON.parse(options.body));return {ok:true};} };
  c.window=c; vm.createContext(c);
  vm.runInContext(fs.readFileSync(path.join(__dirname,"../frontend/grade-saving.js"),"utf8"),c);
  return {c,requests,poll:()=>tick(),get suspended(){return suspended;},async fire(name,{swallowed=false,elementBlur=false}={}) {
    // A canvas tool stops the event during document capture (HSL) or at the target (Retouch).
    for(const l of listeners.filter(l=>l.name===name).sort((a,b)=>Number(Boolean(b.capture))-Number(Boolean(a.capture)))) {
      if(elementBlur && !l.capture)continue;
      if(swallowed && !(l.surface==="window" && l.capture))continue;
      l.fn({target:{closest:()=>true}});
    }
    for(const [id,fn] of [...timers]){timers.delete(id);fn();}
    for(let i=0;i<8;i++)await Promise.resolve();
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
    assert.equal(errors.at(-1).message, "database or disk is full");
  });
}


function savingHarness(request) {
  const {c, poll} = harness();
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
    fetch: async (_url, {body}) => {
      const {action} = JSON.parse(body);
      actions.push(action);
      if (action === "attach") return {ok: true, json: async () => ({session})};
      const reply = await request(action);
      return {ok: !reply.detail, json: async () => reply};
    },
  });
  Object.assign(c.state, {session, documentDirty: false, editRevision: 1,
    globalEditGeneration: 0, previewGeneration: {hdr: 1, sdr: 1}});
  return {c, session, actions, errors, poll, saving: c.HDRGradeSaving,
    advance: () => { now = 1000; }, label: () => nodes.get("grade-save-state").textContent};
}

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
  assert.equal(h.errors.at(-1).message, "disk full");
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
  assert.equal(h.errors.at(-1).message, "database or disk is full");
});

for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) {
  test(`Grade resumes when a canvas tool consumes ${end}`, async () => {
    const h=harness();await h.fire("pointerdown");await h.fire(end,{swallowed:true});
    assert.deepEqual(h.requests.map(r=>r.paused),[true,false]);
  });
}
test("leaving Grade releases an interrupted gesture", async()=>{
  const h=harness();await h.fire("pointerdown");h.c.state.activeWorkflow="import";
  await h.fire("hdrfinisher:workflowchange");
  assert.equal(h.suspended,1);
  assert.equal(h.requests.at(-1).grade_active,false);
  assert.deepEqual(h.requests.map(r=>r.paused),[true,false]);
});

test("moving focus between controls keeps the gesture paused; leaving the window releases it", async()=>{
  const h=harness();await h.fire("pointerdown");await h.fire("blur",{elementBlur:true});
  assert.deepEqual(h.requests.map(r=>r.paused),[true]);
  await h.fire("blur");assert.deepEqual(h.requests.map(r=>r.paused),[true,false]);
});
test("hiding Grade releases an interrupted gesture",async()=>{
  const h=harness();await h.fire("pointerdown");h.c.document.hidden=true;
  await h.fire("visibilitychange");assert.deepEqual(h.requests.map(r=>r.paused),[true,false]);
});

test("Grade gestures send the accepted pause reason and release it after the gesture", async () => {
  const documentEvents = new Map(), windowEvents = new Map(), timers = new Map(), requests = [];
  const context = {
    state: { activeWorkflow: "grade" },
    document: {
      createElement: () => ({ setAttribute() {}, addEventListener() {} }),
      body: { append() {} },
      getElementById: () => ({ addEventListener() {} }),
      addEventListener: (name, handler) => documentEvents.set(name, handler),
    },
    addEventListener: (name, handler) => windowEvents.set(name, handler),
    suspendGradeInstruments() {},
    setInterval() {},
    setTimeout: handler => { const id = Symbol(); timers.set(id, handler); return id; },
    clearTimeout: id => timers.delete(id),
    fetch: async (url, options) => {
      const body = JSON.parse(options.body);
      assert.equal(url, "/api/library-worker/pause");
      // These are the backend's public pause reasons. A UI-only name is rejected.
      assert.ok(["grading", "export", "manual"].includes(body.reason));
      requests.push(body);
      return { ok: true };
    },
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../frontend/grade-saving.js"), "utf8"), context);
  const control = { target: { closest: () => true } };
  documentEvents.get("pointerdown")(control);
  for(let i=0;i<8;i++)await Promise.resolve();
  assert.deepEqual(requests.map(({reason,paused})=>({reason,paused})), [{ reason: "grading", paused: true }]);
  windowEvents.get("pointerup")();
  for (const callback of timers.values()) callback();
  for(let i=0;i<8;i++)await Promise.resolve();
  assert.deepEqual(requests.map(({reason,paused})=>({reason,paused})), [{ reason: "grading", paused: true }, { reason: "grading", paused: false }]);
  context.state.activeWorkflow = "library";
  documentEvents.get("pointerdown")(control);
  assert.equal(requests.length, 2);
});


test("a delayed hold cannot re-enable Grade after rapid tab changes",async()=>{
  const h=harness();let finish;
  h.c.fetch=async(url,options)=>{
    h.requests.push(JSON.parse(options.body));
    if(h.requests.length===1)await new Promise(resolve=>{finish=resolve;});
    return {ok:true};
  };
  await h.fire("pointerdown");
  h.c.state.activeWorkflow="import";await h.fire("hdrfinisher:workflowchange");
  h.c.state.activeWorkflow="grade";await h.fire("hdrfinisher:workflowchange");
  h.c.state.activeWorkflow="import";await h.fire("hdrfinisher:workflowchange");
  assert.equal(h.requests.length,1);
  finish();for(let i=0;i<50;i++)await Promise.resolve();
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
