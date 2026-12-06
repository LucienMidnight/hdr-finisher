const assert = require("node:assert/strict");
const vm = require("node:vm");
const {test} = require("node:test");
const {frontendSource} = require("./frontend-source.js");

function batchHarness(api) {
  const source = frontendSource("batch-export.js");
  const slice = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
  const model = {job: null, paths: ["first.raw", "second.raw"], draft: {id: "preset"}, photos: [], directory: "/batch"};
  const statusEntries = new Map(), activity = [], polls = [], selections = [];
  const status = {post: entry => statusEntries.set(entry.id, entry), get: id => statusEntries.get(id), clear: id => statusEntries.delete(id)};
  const ctx = vm.createContext({model, api, status, desktop: null, capture() {}, example() {}, renderGrid() {},
    report: error => { throw error; },
    init: async () => {}, setPhotos: async paths => { selections.push(paths); throw Error("Quick export replaced active selection"); },
    crypto: {randomUUID: () => "request"}, localStorage: {setItem() {}},
    window: {HDRStatus: status, dispatchEvent: event => activity.push(event.detail)},
    CustomEvent: class { constructor(_name, {detail}) { this.detail = detail; } },
    setTimeout: callback => polls.push(callback),
    renderJob: () => ctx.appStatus(model.job, ctx.terminal(model.job), {exported: 0, renamed: 0, failed: 0}),
  });
  vm.runInContext([
    slice("  function terminal(", "  function selectPhoto("),
    slice("  function appStatus(", "  // Observation changes demand"),
    slice("  async function run(", "  function view("),
    slice("  async function quick(", "  let initializing"),
  ].join("\n"), ctx);
  return {ctx, model, statusEntries, activity, polls, selections};
}

const job = (id, state) => ({id, state, results: [], completed: 0, total: 2});
const nextTask = () => new Promise(resolve => setImmediate(resolve));

test("Quick export cannot replace the paused batch or its Resume controls", async () => {
  const requests = [];
  const runningPoll = Promise.withResolvers();
  const h = batchHarness(async (url, data) => {
    requests.push([url, data?.action || null]);
    if (url === "/api/batch-export") return job("first", "running");
    if (data?.action === "pause") return job("first", "paused");
    if (data?.action === "resume") return job("first", "running");
    return runningPoll.promise;
  });
  const {ctx, model, statusEntries, selections} = h;
  assert.equal(await ctx.run(), true);
  await statusEntries.get("batch-export").actions[0].run();
  assert.equal(model.job.state, "paused");
  await ctx.quick(["unrelated.raw"]);
  assert.equal(await ctx.run(), false);
  assert.deepEqual(selections, []);
  assert.equal(model.job.id, "first");
  assert.equal(model.job.state, "paused");
  runningPoll.resolve(job("first", "running"));
  await nextTask();
  assert.equal(model.job.state, "paused", "a poll issued before Pause cannot hide Resume");
  await statusEntries.get("batch-export").actions[0].run();
  assert.equal(model.job.state, "running");
  assert.deepEqual(requests, [["/api/batch-export", null], ["/api/batch-export/first", null],
    ["/api/batch-export/first", "pause"], ["/api/batch-export/first", "resume"]]);
});

test("Export reserves the single job slot even before the start request resolves", async () => {
  const starting = Promise.withResolvers();
  let starts = 0;
  const {ctx, model, selections} = batchHarness(async url => {
    if (url !== "/api/batch-export") return job("first", "running");
    starts++;
    return starting.promise;
  });
  const first = ctx.run();
  assert.equal(model.starting, true);
  await ctx.quick(["unrelated.raw"]);
  assert.equal(await ctx.run(), false);
  assert.deepEqual(selections, []);
  assert.equal(starts, 1);
  starting.resolve(job("first", "running"));
  assert.equal(await first, true);
  assert.equal(model.starting, false);
  assert.equal(model.job.id, "first");
});

test("a superseded job response cannot replace or schedule polls for the new batch", async () => {
  const old = Promise.withResolvers(), fresh = Promise.withResolvers();
  const {ctx, model, activity, polls} = batchHarness(async url => {
    if (url === "/api/batch-export") return job("new", "running");
    return url.endsWith("/old") ? old.promise : fresh.promise;
  });
  model.job = job("old", "paused");
  const stalePoll = ctx.poll("old");
  model.job = job("old", "finished");
  assert.equal(await ctx.run(), true);
  old.resolve(job("old", "paused"));
  await stalePoll;
  assert.equal(model.job.id, "new");
  assert.deepEqual(activity.map(entry => entry.id), ["new"]);
  assert.deepEqual(polls, []);
  fresh.resolve(job("new", "finished"));
  await nextTask();
  assert.equal(model.job.state, "finished");
  assert.deepEqual(polls, []);
});
