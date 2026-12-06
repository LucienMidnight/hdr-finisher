const { test } = require("node:test");
const assert = require("node:assert/strict");
const { selectionCounts, enabled, applicable } = require("../frontend/library-manage-grades.js");

test("Manage Grades enables only when a selected photo has an indexed import", () => {
  assert.equal(enabled([]), false);
  assert.equal(enabled([{import_waiting: false}, {}]), false);
  assert.equal(enabled([{}, {import_waiting: true}]), true);
});

test("Manage Grades separates waiting, unaffected, and unresolved photos at selection scale", () => {
  const rows = [{newer: "mine"}, {newer: "file"}, {newer: null}, {newer: null}];
  assert.deepEqual(selectionCounts(24000, rows), {
    selected: 24000, waiting: 4, skipped: 23996, newer: {mine: 1, file: 1, unknown: 2},
  });
  assert.deepEqual(applicable(rows, "newer"), rows.slice(0, 2));
  for (const choice of ["mine", "file", "both"]) assert.deepEqual(applicable(rows, choice), rows);
});

test("settings polling refreshes offscreen imports and Undo without reopening on the first poll", async () => {
  const fs = require("node:fs"), vm = require("node:vm");
  const source = fs.readFileSync(require.resolve("../frontend/photo-library.js"), "utf8");
  const script = source.slice(source.indexOf("  let writerEvent ="), source.indexOf("  // One poll at a time."));
  const photo = {path:"offscreen.png", storage:"sidecar", edited:false};
  const reply = {photos:[], import_paths:[photo.path], events:[], undo_available:true,
    manage_grades:{copies_version:4, waiting:0, total:1}};
  let reopens = 0, details = 0, undo = false;
  const context = vm.createContext({ state:{active:true, allPhotos:[photo]}, document:{hidden:false},
    api:async (_, {paths}) => { assert.equal(paths.length, 0); return reply; },
    shownCells:() => [], selected:() => null, paintGrid(){}, paintFilm(){}, updateSingleCaption(){},
    reopen:async () => { reopens++; }, updateDetails(){ details++; }, $:() => ({}),
    culling:{undoAvailable:() => undo, setUndo(value){ undo = value; }}, console });
  const poll = vm.runInContext(script + "\npollSettings", context);
  await poll();
  assert.equal(reopens, 0);
  assert.equal(photo.import_waiting, true);
  assert.equal(undo, true);
  assert.equal(details, 1);
  reply.import_paths = [];
  reply.manage_grades.copies_version++;
  await poll();
  assert.equal(photo.import_waiting, false);
  assert.equal(reopens, 1);
});
