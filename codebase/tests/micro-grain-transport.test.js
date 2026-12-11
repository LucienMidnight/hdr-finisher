const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadGpu(response) {
  const context = vm.createContext({ window: {}, URLSearchParams, DOMException, TextDecoder,
    fetch: async () => response });
  for (const file of ["bayer-lens-grid.js", "micro-grain-gpu.js"])
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../frontend", file), "utf8"), context);
  return context.window.HDRMicroGrainGpu;
}

function harness(response) {
  return (current = () => true) => loadGpu(response).readBayer(
    { url: "/grain" }, { x: 0, y: 0, width: 16, height: 16 }, {}, 1, current, false,
  );
}

for (const reason of ["superseded", "conflict", "server failure"]) {
  test(`Micro Grain cancels an unread ${reason} response`, async () => {
    let cancelled = 0;
    let read = false;
    const response = {
      ok: reason !== "server failure", status: reason === "conflict" ? 409 : 503,
      body: { cancel: async () => { cancelled++; } },
      arrayBuffer: async () => { read = true; return new ArrayBuffer(4); },
    };
    const readBayer = harness(response);
    await assert.rejects(readBayer(() => reason !== "superseded"), error =>
      reason === "server failure" ? /503/.test(error.message) : error.name === "AbortError");
    assert.equal(cancelled, 1);
    assert.equal(read, false);
  });
}

test("Micro Grain retains the original error if response cancellation fails", async () => {
  const readBayer = harness({ ok: false, status: 503,
    body: { cancel: async () => { throw new Error("already closed"); } } });
  await assert.rejects(readBayer(), /503/);
});

test("Micro Grain reads a current successful response without cancelling it", async () => {
  const body = new ArrayBuffer(4);
  let cancelled = false;
  const readBayer = harness({ ok: true, status: 200,
    body: { cancel: async () => { cancelled = true; } }, arrayBuffer: async () => body });
  assert.equal(await readBayer(), body);
  assert.equal(cancelled, false);
});

test("Micro Grain lens bounds cover interior grid nodes, all colours and the bicubic halo", () => {
  const { readPreparation, lensSourceBounds } = loadGpu();
  const lens = { gain_width: 2, gain_height: 2, coordinate_width: 3, coordinate_height: 3, floats: 58 };
  const header = Buffer.from(JSON.stringify({ width: 65, height: 65, lens }));
  const padded = Math.ceil(header.length / 4) * 4;
  const body = new ArrayBuffer(4 + padded + lens.floats * 4);
  new DataView(body).setUint32(0, padded, true);
  const text = new Uint8Array(body, 4, padded);
  text.fill(32);
  text.set(header);
  const values = new Float32Array(body, 4 + padded);
  values.fill(1, 0, 4);
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 3; x++) {
      const px = x * 32, py = y * 32;
      values.set([px, py, x === 1 && y === 1 ? 58 : px, py, px, y === 1 ? 6 : py], 4 + (y * 3 + x) * 6);
    }
  }
  const grain = readPreparation(body);
  const mapped = lensSourceBounds(grain, { x: 16, y: 16, width: 33, height: 33 });
  // Green reaches x=61 on the interior y=32 node row. Blue reaches y=3
  // at the clipped top edge. The halo and frame clamp apply to both.
  assert.deepEqual({ ...mapped }, { x: 14, y: 1, width: 51, height: 51 });
  const corner = lensSourceBounds(grain, { x: 62, y: 62, width: 3, height: 3 });
  assert.deepEqual({ ...corner }, { x: 60, y: 58, width: 5, height: 7 });
  values[4] = NaN;
  assert.throws(() => readPreparation(body), /Invalid Bayer lens grid/);
});
