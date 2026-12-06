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
