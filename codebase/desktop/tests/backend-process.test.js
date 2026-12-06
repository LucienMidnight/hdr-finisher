const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const {
  ownedBackendCommand, createProofScratch, markProofBackend, sweepProofScratch,
  stopBackendProcess, waitForBackendProcessTreeExit,
} = require("../lib/backend-process");
const { waitForBackend } = require("../lib/backend-readiness.cjs");

test("Proof scratch sweep removes stale roots while preserving live owners", async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "proof-sweep-test-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 5000)"]);
  t.after(() => stopBackendProcess(child));
  await once(child, "spawn");
  const dead = spawn(process.execPath, ["-e", ""]);
  await once(dead, "exit");

  const ago = new Date(Date.now() - 10 * 60 * 1000);
  function root(name, { backendPid, stale = true } = {}) {
    const directory = fs.mkdtempSync(path.join(tmp, name));
    fs.writeFileSync(path.join(directory, "tile.rgb"), "temporary pixels");
    if (backendPid) markProofBackend(directory, backendPid);
    if (stale) fs.utimesSync(directory, ago, ago);
    return directory;
  }

  const current = createProofScratch(tmp);
  fs.utimesSync(current, ago, ago);
  const otherDesktop = root(`hdr-proof-${child.pid}-`);
  const liveBackend = root(`hdr-proof-${dead.pid}-`, { backendPid: child.pid });
  const abandoned = root(`hdr-proof-${dead.pid}-`, { backendPid: dead.pid });
  const legacy = root("hdr-proof-");
  const recent = root("hdr-proof-", { stale: false });
  const unrelated = root("other-");
  sweepProofScratch(tmp);
  for (const directory of [current, otherDesktop, liveBackend, recent, unrelated]) {
    assert.ok(fs.existsSync(directory), directory);
  }
  for (const directory of [abandoned, legacy]) assert.ok(!fs.existsSync(directory), directory);

  await stopBackendProcess(child);
  assert.ok(child.signalCode || child.exitCode !== null);
  sweepProofScratch(tmp);
  for (const directory of [otherDesktop, liveBackend]) assert.ok(!fs.existsSync(directory), directory);
});

test("the POSIX owner preserves readiness and missing executable errors", { skip: process.platform === "win32" }, async t => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "hdr-backend-owner-test-"));
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
  assert.throws(() => ownedBackendCommand({ executable: path.join(scratch, "missing"), args: [] }), { code: "ENOENT" });

  const command = ownedBackendCommand({
    executable: process.execPath,
    args: ["-e", "console.log('HDR_FINISHER_READY {\"port\":42}'); setTimeout(() => {}, 8000)"],
  });
  const owner = spawn(command.executable, command.args, { detached: true, stdio: ["ignore", "pipe", "pipe", "pipe"] });
  t.after(() => stopBackendProcess(owner));
  assert.equal((await waitForBackend(owner)).port, 42);
});

test("POSIX startup reports the backend's own exit code", { skip: process.platform === "win32" }, async () => {
  const command = ownedBackendCommand({ executable: process.execPath, args: ["-e", "process.exit(23)"] });
  const owner = spawn(command.executable, command.args, { detached: true, stdio: ["ignore", "pipe", "pipe", "pipe"] });
  await assert.rejects(waitForBackend(owner), /code 23, signal null/);
});

for (const scenario of ["desktop shutdown", "a hard backend exit", "an unresponsive group leader"]) {
  test(`POSIX backend group reaps encoders after ${scenario}`,
    { skip: process.platform === "win32", timeout: 10000 }, async t => {
      const unrelated = spawn(process.execPath, ["-e", "setTimeout(() => {}, 8000)"]);
      t.after(() => stopBackendProcess(unrelated));
      await once(unrelated, "spawn");

      const backend = `
        const { spawn } = require("node:child_process");
        const helper = spawn(process.execPath, ["-e", "console.log('ready'); setTimeout(() => {}, 8000)"],
          {stdio: ["ignore", "pipe", "ignore"]});
        helper.stdout.once("data", () => process.stdout.write(String(helper.pid), () => {
          if (${scenario === "a hard backend exit"}) process.kill(process.pid, "SIGKILL");
        }));
      `;
      const command = ownedBackendCommand({ executable: process.execPath, args: ["-e", backend] });
      const owner = spawn(command.executable, command.args, { detached: true, stdio: ["ignore", "pipe", "pipe", "pipe"] });
      const exiting = once(owner, "exit");
      t.after(async () => {
        if (owner.exitCode === null && owner.signalCode === null) process.kill(-owner.pid, "SIGKILL");
        await exiting;
      });
      const [encoder] = await once(owner.stdout, "data");
      assert.ok(Number(encoder) > 0);
      if (scenario === "a hard backend exit") await exiting;
      if (scenario === "an unresponsive group leader") owner.kill("SIGSTOP");
      await stopBackendProcess(owner);
      assert.ok(owner.signalCode || owner.exitCode !== null, "the group leader must have exited");
      await exiting;
      assert.equal(await waitForBackendProcessTreeExit(owner), true);
      assert.equal(unrelated.exitCode, null);
      assert.equal(unrelated.signalCode, null);
    });
}
