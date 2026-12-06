const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const querySource = fs.readFileSync(require.resolve("../frontend/library-query.js"), "utf8");
const workerSource = fs.readFileSync(require.resolve("../frontend/library-smart-worker.js"), "utf8");

test("a Smart Album counts, shows and copies only photos belonging to the selected canonical pin", async () => {
  const pin = "/Volumes/Shoot/Set", other = "/Volumes/Shoot/set";
  const raw = (path, pins, extra = {}) => ({path, name: path.split("/").at(-1), library_pins: pins, ...extra});
  const original = pin + "/a.NEF", copy = original + "|copy|1";
  const photos = [
    raw(original, [pin]),
    raw(copy, [pin], {source_path: original, copy_id: "1"}),
    raw(other + "/b.NEF", [other]),
    raw(pin + "/kept.NEF", []),
  ];
  let reply;
  const context = vm.createContext({
    self: {postMessage: value => { reply = value; }},
    navigator: {platform: "MacIntel"},
    importScripts: () => vm.runInContext(querySource, context),
    fetch: async () => ({ok: true, json: async () => ({version: "1", photos})}),
  });
  vm.runInContext(workerSource, context);
  async function request(action) {
    await context.self.onmessage({data: {id: 1, action, filters: {folders: [pin]}}});
    assert.equal(reply.error, undefined);
    return reply.result;
  }
  assert.equal((await request("count")).count, 2);
  assert.deepEqual(Array.from(await request("matched"), photo => photo.path), [original, copy]);
  assert.deepEqual(Array.from(await request("paths")), [original, copy]);
});

test("folder scope without membership data uses the host path rules", () => {
  function matched(platform, pin, paths) {
    const context = vm.createContext({navigator: {platform}});
    vm.runInContext(querySource, context);
    const rows = paths.map(path => ({path, name: path}));
    return Array.from(context.HDRLibraryQuery.apply(rows, "name", false, {folders: [pin]}), photo => photo.path);
  }
  assert.deepEqual(matched("MacIntel", "/Set/", ["/Set/a.NEF", "/set/b.NEF", "/Sets/c.NEF"]), ["/Set/a.NEF"]);
  assert.deepEqual(matched("MacIntel", "/Set", ["/Set\\Other/a.NEF"]), []);
  assert.deepEqual(matched("Win32", "C:/Shoot/Set/", ["c:\\shoot\\SET\\a.NEF", "C:/Shoot/Sets/b.NEF"]), ["c:\\shoot\\SET\\a.NEF"]);
});
