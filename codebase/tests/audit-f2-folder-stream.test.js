const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(require.resolve("../frontend/photo-library.js"), "utf8");
const feedSource = fs.readFileSync(require.resolve("../frontend/library-file-commands.js"), "utf8");
const tick = () => new Promise(setImmediate);
const slice = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));

async function folder() {
  const scan = new AbortController();
  const state = {photos: [], allPhotos: [], sort: "name", filters: {}, selection: new Set(), index: -1, anchor: -1,
    view: "grid", path: "/photos", scan, size: 190};
  let next;
  const reader = {read: () => new Promise(resolve => {next = resolve;}), releaseLock() {}};
  const context = vm.createContext({
    state, performance, TextDecoder, window: {}, HDRLibraryDialogs: {},
    grid: {scrollTop: 0, offsetWidth: 900, clientHeight: 600}, film: {scrollLeft: 0}, space: {style: {}},
    selected: () => state.photos[state.index], HDRLibraryQuery: require("../frontend/library-query.js"), showAllFiles: true,
    HDRLibraryLayout: require("../frontend/library-layout.js"), aborted: error => error.name === "AbortError", gridLaneWidth: 15,
    HDRLibraryStopwatch() {}, paintGrid() {}, paintFilm() {}, paintFilterButton() {}, updateDetails() {}, status() {},
    readDates: async () => {}, readVisibleFacts: async () => {}, compare: {enabled: () => false}, setView: view => {state.view = view;},
    requestAnimationFrame: fn => queueMicrotask(fn), setTimeout: (fn, delay) => delay ? 1 : (queueMicrotask(fn), 0), clearTimeout() {},
    fetch: async () => ({ok: true, body: {getReader: () => reader}}),
  });
  vm.runInContext(feedSource, context);
  context.HDRLibraryFileCommands = context.window.HDRLibraryFileCommands;
  vm.runInContext(slice("  const deleteTargets", "  async function filesChanged") +
    slice("  function measureGrid(", "  let reviewGrid") + slice("  async function openFolderStream(", "  window.HDRLibraryFolderAction") +
    slice("  function applyQuery(", "  let factsQueryTimer") + "\nthis.feed = fileFeed;", context);
  const ready = context.openFolderStream(state.path, scan);
  await tick();
  return {
    state, context, ready, paths: () => Array.from(state.photos, row => row.path),
    async event(kind, data = {}) {
      next({value: new TextEncoder().encode(JSON.stringify({kind,...data}) + "\n"), done: false});
      await tick();
    },
    async deleted(path, removed_copies = []) {
      await context.feed.receive({revision: 1, recent_changes: [{revision: 1, changes: [{old: path, new: "Trash"}], removed_copies}]});
    },
    async close() {next({done: true});await tick();},
  };
}

const original = {path: "/photos/a.NEF", name: "a.NEF"};
const copy = {path: original.path + "|copy|1", source_path: original.path, name: "a copy", copy_id: "1"};
const survivor = {path: "/photos/b.NEF", name: "b.NEF"};

test("a deleted original and its virtual copy stay out of a live folder after the next check", async () => {
  const lib = await folder();
  await lib.event("rows", {photos: [original, copy, survivor]});
  await lib.ready;
  await lib.event("indexed");
  await lib.event("checked");
  assert.deepEqual(lib.paths(), [original.path, copy.path, survivor.path]);
  await lib.deleted(original.path, [copy.path]);
  assert.deepEqual(lib.paths(), [survivor.path]);
  await lib.event("checked", {manual: true, removed: 0});
  assert.deepEqual(lib.paths(), [survivor.path]);
  assert.equal(lib.state.photos[lib.state.index].path, survivor.path);
  await lib.close();
});

test("an indexed page already in flight cannot restore a deleted photo family", async () => {
  const lib = await folder();
  await lib.event("rows", {photos: [survivor], ordered: true, offset: 0, total: 3});
  await lib.deleted(original.path);
  await lib.event("rows", {photos: [original, copy], ordered: true, offset: 1, total: 3});
  await lib.event("indexed");
  await lib.event("checked");
  assert.deepEqual(lib.paths(), [survivor.path]);
  // An actual later discovery at the same path is not blocked by the old delete.
  await lib.event("changes", {photos: [{...original,bytes: 200,mtime_ns: 300}]});
  await lib.event("checked");
  assert.deepEqual(lib.paths(), [original.path,survivor.path]);
  await lib.close();
});
