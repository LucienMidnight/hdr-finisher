const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const compareSource = fs.readFileSync(require.resolve("../frontend/library-compare.js"), "utf8");
const librarySource = fs.readFileSync(require.resolve("../frontend/photo-library.js"), "utf8");
const tick = () => new Promise(setImmediate);
const hold = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return {promise, resolve};
};

function harness(api, load, draw) {
  class Element {
    listeners = new Map();
    nodes = new Map();
    style = {setProperty() {}};
    dataset = {};
    classList = {toggle() {}};
    clientWidth = 800;
    clientHeight = 600;
    node(key) {
      if (!this.nodes.has(key)) this.nodes.set(key, new Element());
      return this.nodes.get(key);
    }
    querySelector(key) { return this.node(key); }
    querySelectorAll(key) { return key === ".compare-side" ? [this.node("left"), this.node("right")] : []; }
    addEventListener(type, callback) { this.listeners.set(type, callback); }
    before() {}
    append() {}
    setAttribute() {}
    replaceChildren() {}
    cloneNode() { return new Element(); }
    replaceWith() {}
    getBoundingClientRect() { return {left: 0, top: 0}; }
  }
  const ids = new Element(), byId = id => ids.node(id);
  const document = {getElementById: byId, createElement: () => new Element(), createTextNode: text => text, addEventListener() {}, body: new Element()};
  const rows = folder => ["a", "b"].map(name => ({path: folder + "/" + name, name}));
  const state = {view: "grid", active: true, cells: new Map(), filmCells: new Map(), photos: rows("old"), index: 0};
  const selected = () => state.photos[state.index];
  const zoom = {enabled: false, x: .5, y: .5, scale: 1};
  const context = vm.createContext({
    document, window: {}, AbortController, devicePixelRatio: 1, setTimeout: () => 1, clearTimeout() {},
    HDRLibraryQuery: {rawTypes: new Set()},
    HDRLibraryZoom: {fitCovers: () => false, fitScale: () => .25, wheel: () => .5, anchor: () => ({x: .5, y: .5}), center: (x,y) => ({x,y})},
    state, selected, $: byId, grid: byId("library-grid"), HDRLibraryScenes: {},
    clearPrefetch() {}, clearCells() {}, paintGrid() {}, select: index => { state.index = index; },
  });
  const start = librarySource.indexOf("  function setView(");
  const end = librarySource.indexOf("  function setReview(", start);
  vm.runInContext(compareSource + librarySource.slice(start, end), context);
  const compare = context.window.HDRLibraryCompare.create({
    api, load, draw, selected, active: () => state.active, photos: () => state.photos, allPhotos: () => state.photos,
    choose: path => { state.index = Math.max(0, state.photos.findIndex(p => p.path === path)); },
    setView: () => context.setView("single", false, true), status: message => assert.fail(message), strip: () => null,
    zoom: () => zoom, setZoom: (enabled,x,y,scale) => Object.assign(zoom,{enabled,x,y,scale}),
  });
  context.compare = compare;
  return {compare, state, context, selected, zoom, navigate(folder) {
    state.index = 0;
    state.photos = rows(folder);
    context.setView("grid");
  }};
}

test("cancelled Compare draws cannot erase newer panes or disable wheel zoom", async () => {
  const pending = [];
  const {compare, zoom} = harness(async () => ({enabled: true, left: "old/a", right: "old/b"}),
    (_photo, _edge, canvas, controller) => {
      const load = hold();
      pending.push({...load, canvas, controller});
      return load.promise;
    });
  await compare.command("on");
  const old = compare.show(), fresh = compare.show();
  assert.equal(pending.length, 4);
  for (const draw of pending.slice(2)) {
    draw.canvas.painted = true;
    draw.resolve({width: 1600, height: 1200});
  }
  await fresh;
  for (const draw of pending.slice(0, 2)) {
    assert.equal(draw.controller.signal.aborted, true);
    draw.resolve(undefined);
  }
  await old;
  for (const side of compare.surfaces()) {
    assert.equal(side.fit.painted, true);
    let consumed = false;
    side.stage.listeners.get("wheel")({deltaY: -20, clientX: 400, clientY: 300, preventDefault() { consumed = true; }});
    assert.equal(consumed, true);
    assert.equal(zoom.enabled, true);
  }
});

function coldCell(context, photo, {standIn = null} = {}) {
  const waiting = [], cellScene = hold();
  let startedDeveloping = false;
  function element() {
    return {isConnected: true, hidden: false, dataset: {}, style: {}, classList: {add() {}, remove() {}},
      append() {}, remove() {}, setAttribute() {}, addEventListener() {}, removeAttribute() {}, querySelector: () => null,
      decode: async () => {}, getContext: () => null};
  }
  context ??= vm.createContext({state: {view: "grid", active: true}, AbortController});
  const {state} = context;
  Object.assign(context, {
    space: {}, performance, make: element, thumbnailEdge: () => 640, pictureIdentity: row => row.path,
    pasteProgress: new Map(), pictureErrors: {paint() {}, canPrepare: () => true, failed: () => null},
    HDRLibraryTrace: {begin() {}, present() {}}, HDRLibraryStopwatch() {}, hydrateVisible: async () => {},
    HDRLibraryFinishedThumbnails: {load: async () => null}, embeddedStandIn: async () => standIn,
    aborted: err => err.name === "AbortError", URL: {createObjectURL: () => "blob:tiff", revokeObjectURL() {}},
    sleep: () => {const done = hold();waiting.push(done);return done.promise;},
    navigationGate: {settled: async () => {}}, colourNote() {}, drawPicture: async (meta, canvas) => {canvas.pixels = meta.key;},
    refreshedShown() {}, overlays: null, removeUnreadable: (_photo, error) => assert.fail(error),
  });
  context.document ??= {};
  context.document.createElement = element;
  context.window ??= {};
  state.cells ??= new Map(); state.filmCells ??= new Map();
  context.HDRLibraryScenes.load = async (_path,_edge,_signal,_priority,_trace,{beforeSource}) => {
    await beforeSource();
    startedDeveloping = true;
    return cellScene.promise;
  };
  const start = librarySource.indexOf("  function makeCell(");
  const end = librarySource.indexOf("  // Finished cached-picture cells", start);
  vm.runInContext(librarySource.slice(start, end), context);
  const cell = context.makeCell(photo, element(), 0);
  return {cell, waiting, cellScene, developing: () => startedDeveloping};
}

test("a cold filmstrip tile yields to the two Compare Fits, then develops without a Single Fit", async () => {
  const fits = [hold(), hold()];let loads = 0;
  const {compare, context, state} = harness(async () => ({enabled: true, left: "old/a", right: "old/b"}),
    () => fits[loads++].promise);
  await compare.command("on");
  const showing = compare.show();
  const tile = coldCell(context, {path: "old/c.exr", name: "c.exr"});
  await tick();
  assert.equal(tile.developing(), false);
  fits[0].resolve({width: 1600, height: 1200});
  tile.waiting.shift().resolve();
  await tick();
  assert.equal(tile.developing(), false);
  fits[1].resolve({width: 1600, height: 1200});
  await showing;
  tile.waiting.shift().resolve();
  await tick();
  assert.equal(state.fitMeta, undefined);
  assert.equal(tile.developing(), true);
  tile.cellScene.resolve({key: "third-photo", bitmap: true});
  await tick();
  assert.equal(tile.cell.fallback.hidden, false);
  assert.equal(tile.cell.fallback.pixels, "third-photo");
});

test("a decoded embedded TIFF stands in before its developed tile is ready", async () => {
  const context = vm.createContext({state: {view: "grid", active: true}, AbortController, HDRLibraryScenes: {}});
  const {cell, cellScene} = coldCell(context, {path: "old/a.tiff", name: "a.tiff"}, {standIn: {}});
  await tick();
  assert.equal(cell.canvas.hidden, false);
  assert.equal(cell.canvas.style.visibility, "");
  assert.equal(cell.canvas.src, "blob:tiff");
  assert.equal(cell.fallback.hidden, true);
  cellScene.resolve({key: "developed-tiff", bitmap: true});
  await tick();
  assert.equal(cell.canvas.hidden, true);
  assert.equal(cell.fallback.hidden, false);
  assert.equal(cell.fallback.pixels, "developed-tiff");
});

test("a delayed Compare reply and a queued key cannot select photos in a new folder", async () => {
  const first = hold(), sent = [];
  const {compare, state, selected, navigate} = harness((_url, command) => {
    sent.push(command);
    return first.promise;
  });
  const old = compare.command("on");
  const queued = compare.command("move");
  await tick();
  navigate("new");
  state.index = 1;
  first.resolve({enabled: true, left: "old/a", right: "old/b"});
  await Promise.all([old,queued]);
  assert.equal(sent.length, 1);
  assert.equal(state.view, "grid");
  assert.equal(compare.enabled(), false);
  assert.equal(selected().path, "new/b");
});

test("each original retains its own native colour settings when a bitmap Fit has none", async () => {
  const native = {"old/a": {sdr: {exposure: 0.25}}, "old/b": {sdr: {exposure: -0.75}}};
  const draws = new Map();
  let recipe;
  const {compare, zoom} = harness(async (url, body) => url.endsWith("/native")
    ? {path: body.path, adjustments: native[body.path], width: 800, height: 600, crop_x: 0, crop_y: 0}
    : {enabled: true, left: "old/a", right: "old/b"},
  async (photo, _edge, canvas) => {
    canvas.dataset.picturePath = photo.path;
    return {width: 1600, height: 1200, adjustments: photo.path === "old/a" ? recipe : undefined};
  }, async meta => draws.set(meta.path, meta.adjustments));
  await compare.command("on");
  zoom.enabled = true;
  await compare.show();
  assert.deepEqual(Object.fromEntries(draws), native);
  recipe = {sdr: {exposure: 0.5}};
  draws.clear();
  await compare.show();
  assert.deepEqual(Object.fromEntries(draws), {...native, "old/a": recipe});
});
