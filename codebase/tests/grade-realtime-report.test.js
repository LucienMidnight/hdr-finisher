const assert = require("node:assert/strict");
const test = require("node:test");
const { baselineEligible, summarize } = require("./performance/grade-realtime-report.cjs");

test("a visited realtime cell must have a verified exact picture to qualify a baseline", () => {
  const raw = { start: 0, first: 1, release: 3, end: 10, draws: [], spans: [], memory: [],
    type: "range", inputs: 1, last: { exact: true }, allocatorBytes: 0 };
  const timedOut = { ...summarize(raw), failure: "visible settle timed out" };
  const report = { complete: true, expected: 1, cells: [timedOut], errors: [],
    memoryObserver: { samples: 4, peakBytes: 2e9, peakAllocatorBytes: 2 ** 30 } };
  assert.equal(baselineEligible(report), false);
  assert.equal(baselineEligible({ ...report, cells: [{ ...timedOut, failure: null }] }), false,
    "an exact flag on the last frame is not a verified presentation");

  const interrupted = summarize({ ...raw, navigationAt: 120, draws: [{ at: 130 }], end: 1500 });
  assert.deepEqual(interrupted.hitches.map(h => h.ms), [117], "count only the delay before navigation");
  assert.equal(interrupted.firstMs, null, 'a zoom draw cannot count as first slider feedback');
  assert.equal(interrupted.finalPictureMs, null);
  assert.equal(baselineEligible({ ...report, cells: [interrupted] }), false);
  assert.deepEqual(summarize({ ...raw, end: 1500 }).hitches.map(h => h.ms), [1497]);

  const settled = { at: 7, exact: true, generation: 4, key: "new-grade", edge: 4000 };
  report.cells = [summarize({ ...raw, settled, draws: [{ ...settled, at: 6 }] })];
  assert.equal(baselineEligible(report), true);
  assert.equal(baselineEligible({ ...report, complete: false }), false);
  assert.equal(baselineEligible({ ...report, errors: ["page error"] }), false);
  assert.equal(baselineEligible({ ...report, memoryObserver: { ...report.memoryObserver, peakBytes: 4e9 + 1 } }), false);
});

test("a picture drawn during the release capture hold does not pass the live drag gate", () => {
  const settled = { at: 210, exact: true, generation: 4, key: "final-amount", edge: 1285 };
  const raw = { key: "Fit/clean-amount/collapsed", id: "clean-amount", denoiseControl: "amount", type: "range",
    start: 0, first: 10, sampleHoldAt: 100, release: 180, settled, end: 220, inputs: 20,
    draws: [{ at: 130, denoiseValue: 0.51 }, { ...settled, at: 200, denoiseValue: 0.51 }],
    last: settled, spans: [], memory: [], allocatorBytes: 0 };
  const result = summarize(raw);
  assert.equal(result.liveDraws, 0);
  assert.equal(result.firstLiveMs, null);
  assert.equal(result.dragMs, 90);
  assert.equal(result.finalPictureMs, 20);
  const report = { complete: true, expected: 1, cells: [{ ...result, loadingDuringDrag: [] }], errors: [],
    memoryObserver: { samples: 4, peakBytes: 2e9, peakAllocatorBytes: 2 ** 30 } };
  assert.equal(baselineEligible(report), false);
});

test("Texture timestamps use queue order and include shared spatial passes inside Local", () => {
  const { textureStages } = require("./performance/grade-workflow.js");
  const route = { batches: 1, upstreamBatches: 1, pairHits: 0 };
  const row = { release: 40, spans: [], draws: [] };
  const records = [];
  for (const generation of [1, 2]) {
    const start = generation * 10;
    row.spans.push({ kind: "tiled generation", start, end: start + 9, generation });
    row.draws.push({ generation, at: start + 9, tier: "interactive", route });
    const pass = (entryPoint, offset, durationMs) => ({ entryPoint, startMs: start + offset, durationMs });
    records.unshift({ order: 1, submittedAt: start + 1, passes: [
      pass("detailCompositeFragmentMain", 0, 2), pass("localCandidateFragmentMain", 1, 2),
      pass("detailQuarterPoolFragmentMain", 1, 3), pass("localDetailMixFragmentMain", 2, 3),
    ] });
    records.unshift({ order: 2, submittedAt: start + 2, passes: [
      pass("spatialExtractFragmentMain", 2, 2), pass("grainFinishComputeMain", 4, 3),
      pass("scanFragmentMain", 4, 4), pass("fragmentMain", 6, 3),
    ] });
  }
  const frames = textureStages(row, records);
  assert.deepEqual(frames.map(f => [f.first, f.upstream, f.local, f.film, f.display]),
    [[true, 2, 3, 3, 1], [false, 2, 3, 3, 1]]);
  assert.throws(() => textureStages(row, records.slice(1)), /Incomplete Film/);
});

test("a wide drag drains the last mouse move before releasing a failed sweep", async () => {
  const { gesture } = require("./performance/grade-realtime-matrix.js");
  let rejectFirst;
  const events = [];
  const mouse = {
    down() { events.push("down"); },
    move(x) {
      if (!x) return;
      events.push("move");
      if (!rejectFirst) return new Promise((_, reject) => { rejectFirst = reject; });
      rejectFirst(new Error("first move failed"));
      return new Promise(resolve => setImmediate(() => { events.push("drained"); resolve(); }));
    },
    up() { events.push("up"); },
  };
  const locator = { evaluate: (_, arg) => Array.isArray(arg) ? true : [0, 0, 60, 0] };
  await assert.rejects(gesture({ mouse }, locator, { linearSweep: true }), /first move failed/);
  assert.deepEqual(events, ["down", "move", "move", "drained", "up"]);
});
