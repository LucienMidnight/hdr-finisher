// P6 (Preview Responsiveness Tuning Sprint): drag frames are paced at 60 fps
// whatever the display's refresh rate, and an interactive scope never runs
// while a preview frame is in flight.

const assert = require("node:assert/strict");
const { test } = require("node:test");

global.window = global;
let animationFrames = [];
global.requestAnimationFrame = (callback) => {
  animationFrames.push(callback);
  return animationFrames.length;
};
global.cancelAnimationFrame = () => {};
const timers = [];
global.window.setTimeout = (callback, delay) => { timers.push({ callback, delay }); return timers.length; };
global.window.clearTimeout = () => {};

require("../frontend/preview-scheduler.js");

async function runDisplay(refreshHz, durationMs, { frameMs = 1 } = {}) {
  animationFrames = [];
  const starts = [];
  const scheduler = new global.HDRPreviewScheduler({
    onFrame: async () => {
      starts.push(clock);
      await new Promise((resolve) => setImmediate(resolve));
    },
  });
  const interval = 1000 / refreshHz;
  let clock = 0;
  // Continuous input: a new task every vsync, as a 1 kHz mouse coalesces to.
  for (clock = 0; clock <= durationMs; clock += interval) {
    const task = { imageGeneration: Math.round(clock), inputAt: clock };
    scheduler.current = task;
    scheduler.requestFrame(task);
    const due = animationFrames;
    animationFrames = [];
    for (const callback of due) await callback(clock);
    for (let settle = 0; settle < 3; settle += 1) await new Promise((resolve) => setImmediate(resolve));
  }
  return { starts, fps: (starts.length * 1000) / durationMs };
}

test("drag frames are capped at 60 fps on a 164 Hz display", async () => {
  const { fps, starts } = await runDisplay(164, 2000);
  assert.ok(fps <= 63, `presented ${fps.toFixed(1)} fps`);
  assert.ok(fps >= 45, `presented only ${fps.toFixed(1)} fps`);
  for (let index = 1; index < starts.length; index += 1) {
    assert.ok(starts[index] - starts[index - 1] >= 1000 / 60 - 2.5, `frames ${starts[index] - starts[index - 1]} ms apart`);
  }
});

test("a 60 Hz display still gets every frame", async () => {
  const { fps } = await runDisplay(60, 2000);
  assert.ok(fps >= 58, `presented only ${fps.toFixed(1)} fps`);
});

test("an interactive scope waits for the frame in flight", async () => {
  animationFrames = [];
  timers.length = 0;
  const events = [];
  let releaseFrame;
  const scheduler = new global.HDRPreviewScheduler({
    onFrame: () => new Promise((resolve) => { events.push("frame-start"); releaseFrame = () => { events.push("frame-end"); resolve(); }; }),
    onScope: async () => { events.push("scope"); },
  });
  const task = { imageGeneration: 1, scopeGeneration: 1, inputAt: 0 };
  scheduler.current = task;
  scheduler.requestFrame(task);
  const frame = animationFrames.shift()(0);
  await Promise.resolve();
  scheduler.armInteractiveScope(task);
  const scopeTimer = timers.at(-1);
  assert.ok(scopeTimer.delay >= 100 || scopeTimer.delay === 0, `scope delay ${scopeTimer.delay}`);
  await scopeTimer.callback();
  assert.deepEqual(events, ["frame-start"], "the scope must not run while the frame is in flight");
  releaseFrame();
  await frame;
  for (let settle = 0; settle < 3; settle += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(events, ["frame-start", "frame-end", "scope"]);
});

test("a due live scope gets a slot before the next coalesced drag frame", async () => {
  animationFrames = [];
  const events = [], complete = [];
  const scheduler = new global.HDRPreviewScheduler({
    onFrame: ({ imageGeneration }) => new Promise(resolve => {
      events.push(`frame-${imageGeneration}`);
      complete.push(resolve);
    }),
    onScope: ({ scopeGeneration }) => events.push(`scope-${scopeGeneration}`),
  });
  scheduler.beginInteraction();
  const first = scheduler.schedule("hdr", 1);
  const firstDraw = animationFrames.shift()(0);
  assert.deepEqual(events, [`frame-${first.imageGeneration}`]);
  const next = scheduler.schedule("hdr", 2);
  scheduler.startInteractiveScope(next);
  const latest = scheduler.schedule("hdr", 3);
  complete.shift()();
  await firstDraw;
  assert.deepEqual(events, [`frame-${first.imageGeneration}`, `scope-${latest.scopeGeneration}`]);
  const secondDraw = animationFrames.shift()(17);
  complete.shift()();
  await secondDraw;
  assert.deepEqual(events, [`frame-${first.imageGeneration}`, `scope-${latest.scopeGeneration}`, `frame-${latest.imageGeneration}`]);
});

test("interactive scopes run at most every 100 ms", () => {
  const scheduler = new global.HDRPreviewScheduler({});
  assert.ok(scheduler.timings.interactiveScopeMs >= 100);
});

test("the due check uses Grade's live cadence without starting extra scope work", () => {
  const task = {};
  let calls = 0;
  let interval = 140;
  const scheduler = new global.HDRPreviewScheduler({
    interactiveScopeInterval: () => interval,
    onScope: () => { calls++; },
  });
  scheduler.current = task;
  scheduler.lastScopeStartedAt = performance.now() - 105;
  scheduler.startInteractiveScope(task);
  assert.equal(calls, 0);
  interval = 65;
  scheduler.startInteractiveScope(task);
  scheduler.startInteractiveScope(task);
  assert.equal(calls, 1);
});

test("release and cancel each abort the current gesture's live scope", () => {
  const scheduler = new global.HDRPreviewScheduler({});
  scheduler.beginInteraction();
  const first = scheduler.interactionScope.signal;
  scheduler.beginInteraction();
  assert.equal(scheduler.interactionScope.signal, first);
  scheduler.endInteraction();
  assert.equal(first.aborted, true);
  scheduler.beginInteraction();
  const next = scheduler.interactionScope.signal;
  assert.equal(next.aborted, false);
  scheduler.cancel();
  assert.equal(next.aborted, true);
  assert.equal(scheduler.interacting, false);
});

test("navigation cancels queued work but the next frame and scope are still interactive", async () => {
  animationFrames = [];
  const events = [];
  const scheduler = new global.HDRPreviewScheduler({
    onFrame: task => events.push(["picture", task.applicationGeneration, scheduler.frameDuringInteraction]),
    onScope: task => events.push(["scope", task.applicationGeneration, scheduler.interactionScope.signal]),
  });
  scheduler.beginInteraction();
  const oldSignal = scheduler.interactionScope.signal;
  scheduler.schedule("hdr", 1);
  scheduler.cancel({ keepInteraction: true });
  assert.equal(oldSignal.aborted, true);
  assert.equal(scheduler.current, null);
  const signal = scheduler.interactionScope.signal;
  assert.notEqual(signal, oldSignal);
  animationFrames = []; // Deliver only the animation frame that survived cancellation.
  scheduler.schedule("hdr", 2);
  await animationFrames.shift()(0);
  assert.deepEqual(events, [["picture", 2, true], ["scope", 2, signal]]);
  scheduler.cancel();
  assert.equal(signal.aborted, true);
});
