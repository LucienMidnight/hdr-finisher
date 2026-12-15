// Test-only bridge between a cold batch worker and Electron's bounded GPU readback.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {execFileSync, spawn} = require("node:child_process");
const {createInterface} = require("node:readline");
const {setTimeout:pause} = require("node:timers/promises");
const {pythonExecutable} = require("../../tools/lib/platform.cjs");
const {MemoryMonitor} = require("../../tools/library-memory-monitor.cjs");
const {defaultAppMemoryBytes} = require("../../desktop/lib/application-preferences");
const read = file => JSON.parse(fs.readFileSync(file,"utf8"));
function write(file, value) {
  fs.writeFileSync(file+".tmp", JSON.stringify(value));
  fs.renameSync(file+".tmp",file);
}

module.exports = async function trial(mode, source, harness, readback, others) {
  const six = mode === "six" || mode === "production-six";
  assert.equal(process.platform,"darwin","The saved trial digests and one-worker recipe are for the Neo");
  const smoke = /^queue(?:-rows|-cpu|-socket)?-smoke$/.test(mode);
  const queueCount = smoke ? 2 : /^queue(?:-rows|-cpu)?$/.test(mode) ? 20 : 0;
  assert.ok(queueCount || six || ["production","production-proof","production-cancel","production-reject","production-refuse","production-yield","survey","pair","gpu","gpu-predict","gpu-sample","gpu-miss","default-sample","cpu","proof","reject","cancel","cancel-predict","default"].includes(mode));
  const modes = six ? ["1","2","3","4","5","6"] : mode === "survey" ? ["cpu","gpu","gpu-sample"] : mode === "pair" ? ["cpu","gpu"] : [mode];
  const profile = harness.userDataDirectory, root = path.join(profile,"test-grain-batch");
  const evidence = fs.mkdtempSync(path.resolve("output/grain-native-readback/batch-"+mode+"-"));
  console.log("Evidence",evidence);
  const browser = await require("playwright").chromium.launch();
  const page = await browser.newPage(), errors = [], samples = [];
  page.on("pageerror", e=>errors.push(e.message));
  if (mode === "queue-socket-smoke") {
    page.context().on("requestfailed", request=>{
      const route = new URL(request.url()).pathname;
      if (route.includes("delivery-")) console.log("Transfer failed", route, request.failure()?.errorText);
    });
    page.context().on("response", response=>{
      const route = new URL(response.url()).pathname;
      if (route.includes("delivery-") && (!response.ok() || route.includes("/proxy"))) {
        console.log("Transfer", route, response.status());
      }
    });
  }
  await page.goto(process.env.HDR_FINISHER_URL,{waitUntil:"networkidle"});
  await page.waitForFunction(()=>state.gpuPreview?.available);
  assert.ok(fs.existsSync(root), "Missing test instrumentation");
  if (!queueCount) for (const raw of [source,...others]) {
    execFileSync(pythonExecutable(), ["tests/helpers/delivery_capture/grain_batch.py", root, raw, mode],
    {stdio:"inherit", env:{...process.env, ...(process.platform==="darwin" ? {MallocSpaceEfficient:"1"} : {}),
      PYTHONPATH:path.resolve("backend"), HDR_FINISHER_TEST_MODE:"1"}});
  }
  const memory = new MemoryMonitor(defaultAppMemoryBytes());
  const observer = spawn(pythonExecutable(), ["tools/measure-library-processes.py",
    process.env.HDR_FINISHER_ELECTRON_MAIN_PID,".25","--mac-host-trace"]);
  const stopped = new Promise(resolve=>observer.on("close",resolve));
  observer.on("error", e=>errors.push(e.message));
  observer.stderr.on("data", data=>errors.push(String(data)));
  let folder;
  createInterface({input:observer.stdout}).on("line", line=>{
    const sample = JSON.parse(line);
    memory.sample(sample);
    samples.push(sample);
    if (memory.violation && folder && fs.existsSync(folder)) {
      fs.writeFileSync(path.join(six ? root : folder,"stop"),memory.violation.reason);
    }
  });
  const end = Date.now() + (queueCount === 20 ? 1800000 : six ? 600000 : 300000);
  function check() {
    if (memory.violation && (!queueCount || !folder || !fs.existsSync(folder))) throw Error("Trial stopped for " + memory.violation.reason);
    if (fs.existsSync(path.join(root,"error.json"))) throw Error(read(path.join(root,"error.json")));
    assert.ok(Date.now()<end, "Trial deadline");
    assert.deepEqual(errors,[]);
  }
  try {
    await pause(2500);
    assert.ok(samples.length && !memory.violation);
    const sections = [];
    await page.exposeFunction("grainSectionComplete",(id,tile)=>{
      sections.push(tile);
      write(path.join(folder,"sections.json"),{id,sections});
    });
    await page.exposeFunction("cancelGrainBatch",()=>fs.writeFileSync(path.join(folder,"stop"),""));
    write(path.join(root,"start.json"),{source,modes,six,productionSix:mode === "production-six"});
    for (const part of modes) {
      folder = path.join(root,part);
      const ready = path.join(folder,"ready.json"), reply = path.join(folder,"reply.json");
      let attempted = false, completed = 0;
      while (!fs.existsSync(path.join(folder,"done.json"))) {
        check();
        if (queueCount && completed < queueCount) {
          const receipt = path.join(folder, (completed + 1) + ".json");
          if (fs.existsSync(receipt)) {
            const row = read(receipt);
            console.log(++completed, "/", queueCount, path.basename(row.source), row.shape, row.peaks, "published");
          }
        }
        if (mode === "production-yield" && !attempted && fs.existsSync(path.join(folder,"section-ticks.json"))) {
          attempted = true;
          const response = await page.request.post(new URL("/api/delivery/gpu/activity", process.env.HDR_FINISHER_URL).href,
            {data:{id:"grade-interaction",active:true,bytes:0,budget:2*1024**3}});
          assert.ok(response.ok() && (await response.json()).reserved > 0);
        }
        if (!attempted && fs.existsSync(ready)) {
          attempted = true;
          sections.length = 0;
          const request = read(ready);
          console.log(part,"starting cold GPU preparation");
          try {
            const result = await page.evaluate(readback, request);
            // Prior workers keep their own copy until comparison. Only
            // Chromium's origin-private storage owns this new return.
            const files = fs.readdirSync(path.join(profile,"File System"),{recursive:true,withFileTypes:true})
              .filter(e=>e.isFile()).map(e=>path.join(e.parentPath,e.name))
              .filter(p=>fs.statSync(p,{throwIfNoEntry:false})?.size===result.size);
            assert.equal(files.length,1);
            fs.copyFileSync(files[0],path.join(folder,"native.rgba"),fs.constants.COPYFILE_EXCL);
            write(reply,{...result,id:request.id});
            console.log(part,result.chunks.length,"sections",result.setupMs,result.nativeMs);
            await page.evaluate(async()=> (await navigator.storage.getDirectory()).removeEntry("native.rgba"));
          } catch (error) {
            if (part !== "cancel" || !error.message.includes("Cancelled after first GPU section")) {
              console.error(error);
              if (!fs.existsSync(reply)) write(reply,{error:error.message});
              else throw error;
            }
          } finally {
            await page.evaluate(()=>state.gpuPreview.resetSession(null));
          }
        }
        await pause(queueCount ? 200 : 25);
      }
      if (queueCount) {
        const rows = read(path.join(folder, "delivery.json"));
        assert.equal(rows.length, queueCount);
        for (const row of rows) {
          assert.ok(samples.some(s=>s.processes.some(p=>p.pid===row.pid && p.chargedBytes>0)), "Worker not counted");
          console.log(row.name, row.renderer, row.interval_s.toFixed(2), row.publication_s.toFixed(2));
        }
        continue;
      }
      if (!["proof","production-proof"].includes(part)) {
        const pid = read(path.join(folder,"pid.json"));
        assert.ok(samples.some(s=>s.processes.some(p=>p.pid===pid && p.chargedBytes>0)), "Worker not counted");
        if (six) {
          console.log(part, "/ 6", read(path.join(folder,"done.json")).photo, "published");
          continue;
        }
        const queue = read(path.join(folder,"queue.json"));
        console.log(part,"publication",queue.publication_s,"queue",queue.elapsed);
      }
      if (part !== "production-cancel" && part !== "cancel" && part !== "cancel-predict") console.log(read(path.join(folder,"delivery.json")));
    }
    while (!fs.existsSync(path.join(root,"complete.json"))) { check(); await pause(100); }
    if (six) {
      const rows = read(path.join(root,"results.json"));
      assert.equal(new Set(rows.map(row=>row.pid)).size, 6);
      console.log("Publications",rows.map(row=>row.publication_s), "queue",read(path.join(root,"queue.json")).elapsed);
    }
    await pause(1500);
    check();
    assert.ok(samples.length && Date.now()-memory.last.at<2000);
    assert.ok(samples.every((s,i)=>s.availableBytes>=s.systemReserveBytes && (!i || s.at-samples[i-1].at<2000)));
    assert.ok(samples.every(s=>Number.isFinite(s.hostTrace?.machBytes) && Number.isFinite(s.hostTrace.percentBytes)));
    assert.ok(samples.some(s=>s.hostTrace.otherLargest?.length));
    assert.deepEqual(memory.failures(),[]);
    assert.equal(memory.report().overCeilingBytes,0);
    console.log("PASS",mode,"peak",memory.peakBytes,"available",Math.min(...samples.map(s=>s.availableBytes)));
  } finally {
    observer.kill();
    await stopped;
    write(path.join(evidence,"memory.json"),{errors,samples,...memory.report()});
    for (const filename of fs.readdirSync(root,{recursive:true})) {
      if (!filename.endsWith(".json")) continue;
      const target = path.join(evidence,filename);
      fs.mkdirSync(path.dirname(target),{recursive:true});
      fs.copyFileSync(path.join(root,filename),target);
    }
    fs.copyFileSync(path.join(profile,"logs/backend.log"),path.join(evidence,"backend.log"));
    // Keep failed receipts and logs, discard only our test outputs and input links.
    if (six && fs.existsSync(path.join(root,"queue.json"))) {
      for (const file of fs.readdirSync(root)) {
        if (file.endsWith(".jxl")) fs.unlinkSync(path.join(root,file));
      }
    }
    if (!queueCount) {
      for (const part of modes) {
        const owned = path.join(root, part);
        if (!fs.existsSync(owned) || !(fs.existsSync(path.join(owned, "queue.json")) ||
            fs.existsSync(path.join(owned, "done.json")) || (six && fs.existsSync(path.join(root,"queue.json"))))) continue;
        for (const file of fs.readdirSync(owned)) {
          if (/\.(rgb|rgba|jxl)$/.test(file)) fs.unlinkSync(path.join(owned,file));
        }
      }
    }
    if (queueCount && folder && fs.existsSync(path.join(folder, "queue.json"))) {
      for (const name of fs.readdirSync(folder)) {
        if (name.endsWith(".jxl")) fs.unlinkSync(path.join(folder, name));
      }
      fs.rmSync(path.join(folder,"inputs"), {recursive:true,force:true});
    }
  }
};
