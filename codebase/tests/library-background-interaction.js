const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync, spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const { pythonExecutable } = require("../tools/lib/platform.cjs");
const LIMIT = process.platform === "win32" && process.env.HDR_FINISHER_MEMORY_PROFILE !== "unified-8gb"
  ? 6_000_000_000 : 4_000_000_000;
const round = value => Math.round(value * 10) / 10;
const { chromium } = require("playwright");

(async () => {
  const codebase = path.resolve(__dirname, "..");
  const output = path.join(codebase, "output", "library-background");
  fs.mkdirSync(output, { recursive: true });
  const option = (name) => {
    const index = process.argv.indexOf(name);
    return index >= 0 ? process.argv[index + 1] : null;
  };
  const corpus = option("--corpus");
  let photos, scratch;
  if (corpus) {
    const rows = JSON.parse(fs.readFileSync(corpus, "utf8")).rows;
    const groups = new Map();
    for (const row of rows) {
      if (!row.embedded_preview?.size || row.error || row.excluded) continue;
      const suffix = path.extname(row.path).toLowerCase();
      const group = groups.get(suffix) || [];
      if (group.length < 2) group.push(row.path);
      groups.set(suffix, group);
    }
    photos = [...groups.values()].flat();
    assert.ok(photos.length >= 5, "The corpus must contain several previewable camera formats");
  } else {
    const folder = scratch = fs.mkdtempSync(path.join(output, "photos-"));
    execFileSync(pythonExecutable(), ["-c", "from PIL import Image; import numpy as np,sys; Image.fromarray(np.random.default_rng(42).integers(0,256,(2000,3000,3),dtype=np.uint8)).save(sys.argv[1])", path.join(folder, "photo-0.png")]);
    photos = Array.from({ length: 12 }, (_, i) => path.join(folder, `photo-${i}.png`));
    for (const photo of photos.slice(1)) fs.linkSync(photos[0], photo);
  }
  const gradeSource = option("--grade-source") || require("./helpers/reuse-test-photo.cjs").source("DSC00264.ARW");
  let browser, observer, peakBytes=0, samples=0;
  const harness=global.HDRFinisherElectronTestHarness;
  assert.ok(harness,"Run this check in Electron through the GPU lock.");
  try {
    browser = await chromium.launch();
    observer=spawn(pythonExecutable(),[path.join(codebase,"tools/measure-library-processes.py"),
      process.env.HDR_FINISHER_ELECTRON_MAIN_PID,".25"],{windowsHide:true});
    createInterface({input:observer.stdout}).on("line",line=>{
      const sample=JSON.parse(line);peakBytes=Math.max(peakBytes,sample.totalBytes);samples++;
    });
    observer.stderr.on("data",value=>process.stderr.write(value));
    const page = await browser.newPage();
    await page.goto(process.env.HDR_FINISHER_URL, { waitUntil: "networkidle" });
    const limit=await harness.fetch("/api/library/memory-setting",{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({bytes:LIMIT})
    });
    assert.ok(limit.ok,`Set disposable memory limit: HTTP ${limit.status} ${limit.ok ? "" : await limit.text()}`);
    assert.equal((await limit.json()).ceilingBytes,LIMIT);
    await page.evaluate(async (source) => {
      window.HDRApplicationShell.setGradeAutosave(false);
      const selection = await desktop.grantSourcePath(source);
      await openDesktopSelection({ kind: "source", ...selection });
    }, gradeSource);
    await page.waitForFunction(() => state.acceptedPresentation?.exact && viewerState().status === "ready", null, { timeout: 60000 });
    await page.waitForFunction(() => !HDRLibraryGrants.gradeOpening(), null, {timeout:10000});
    await page.evaluate(() => {
      window.thumbnailRetries = 0;
      window.loadTestThumbnail = async (path, size) => {
        const deadline = Date.now() + 30000;
        while (Date.now() < deadline) {
          const response = await fetch(`/api/media-browser/thumbnail?path=${encodeURIComponent(path)}&size=${size}`);
          if (response.status === 202) {
            window.thumbnailRetries += 1;
            await new Promise(resolve => setTimeout(resolve, 100));
            continue;
          }
          if (!response.ok) throw new Error(`Thumbnail HTTP ${response.status}: ${await response.text()}`);
          return (await response.blob()).size;
        }
        throw new Error("Thumbnail retry timeout");
      };
    });
    const before = await page.evaluate(() => state.acceptedPresentation.generation);
    console.log("[library] grade ready; queueing paused thumbnails");
    const helper = await page.evaluate(async (paths) => {
      const pause = await fetch("/api/library-worker/pause", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "manual", paused: true }) });
      if (!pause.ok) throw new Error("Could not pause helper");
      window.thumbnailResults = Promise.all(paths.map(path => window.loadTestThumbnail(path, 128)));
      window.thumbnailResults.catch(() => {});
      return (await fetch("/api/library-worker/status")).json();
    }, photos);
    console.log("[library] helper", helper);
    assert.ok(helper.decode_workers >= 1,"Helper started its decode lane");
    assert.ok(helper.running && helper.paused);
    await page.waitForFunction(() => window.thumbnailRetries > 0);
    console.log("[library] thumbnails queued; adjusting grade");
    await page.evaluate(() => {
      const control = document.querySelector("#hdr-exposure");
      control.value = "0.5";
      control.dispatchEvent(new Event("input", { bubbles: true }));
      control.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.waitForFunction((before) => state.acceptedPresentation?.generation > before
      && state.acceptedPresentation.exact && viewerState().status === "ready", before, { timeout: 60000 });
    await page.evaluate(async () => {
      await fetch("/api/library-worker/pause", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "manual", paused: false }) });
    });
    const sizes = await page.evaluate(() => window.thumbnailResults);
    assert.ok(sizes.every(size => size > 0));
    const measured = await foregroundInteraction(page, photos, scratch, codebase);
    assert.ok(samples>0 && peakBytes>0 && peakBytes<LIMIT,`App reached ${peakBytes} bytes (limit ${LIMIT})`);
    console.log(JSON.stringify({ helperPid: helper.pid, priority: helper.priority, thumbnails: sizes.length,
      gradingWhilePaused: true, gradeSource, peakBytes, samples, ...measured }));
    await page.evaluate(() => { state.documentDirty = false; syncDesktopDocumentState(); });
  } finally {
    observer?.kill();
    try { await browser?.close(); }
    finally { if(scratch)fs.rmSync(scratch,{recursive:true,force:true}); }
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });


async function foregroundInteraction(page, photos, scratch, codebase) {
  const grade=JSON.parse(fs.readFileSync(path.join(codebase,
    "../docs/technical/audits/2026-11-29-pc/heavy-grade.json"),"utf8")).global_adjustments;
  await page.evaluate(async adjustments=>{
    await queueEditCommand("set_global_adjustments",{adjustments});
    invalidatePreview(state.currentView,{markDirty:false});
    debouncePreview(state.currentView);
  },grade);
  await page.waitForFunction(()=>state.acceptedPresentation?.exact
    && state.acceptedPresentation.generation===state.previewGeneration[state.currentView]
    && viewerState().status==="ready"&&!window.HDRLibraryForeground.active(),null,{timeout:60000});
  const library=page.locator("#library-frame");
  if(scratch){
    await page.locator('[data-workflow-tab="import"]').click();
    await page.waitForFunction(()=>{
      const w=document.querySelector("#library-frame").contentWindow;
      return w.HDRLibrary?.getSnapshot().active;
    });
    // The disposable PNG sources are hidden by Library's default RAW/HDR filter.
    const grid=page.frameLocator("#library-frame");
    await grid.locator("#library-grid").click({button:"right"});
    await grid.getByText("Show all files",{exact:true}).click();
    await library.evaluate((frame,folder)=>{void frame.contentWindow.HDRLibrary.browse(folder);},scratch);
    await page.waitForFunction(()=>{
      const w=document.querySelector("#library-frame").contentWindow;
      return w.HDRLibrary?.getSnapshot().count>0;
    },null,{timeout:60000});
    console.log("[library] foreground test folder loaded");
    await page.locator('[data-workflow-tab="grade"]').click();
  }
  const tone=page.locator('[data-group="hdr-tone"]');
  if((await tone.getAttribute("class")).includes("collapsed"))await tone.locator(".control-group-header").click();
  await page.waitForFunction(()=>document.hasFocus()&&!window.HDRLibraryForeground.active());
  const slider=page.locator("#hdr-exposure");
  await slider.scrollIntoViewIfNeeded();
  const bounds=await slider.boundingBox();
  assert.ok(bounds?.width>40,"Exposure slider is visible");
  const libraryTab=await page.locator('[data-workflow-tab="import"]').boundingBox();
  const y=bounds.y+bounds.height/2;
  await page.mouse.move(bounds.x+.42*bounds.width,y);

  await page.evaluate(()=>{
    const w=document.querySelector("#library-frame").contentWindow;
    const absolute=()=>performance.timeOrigin+performance.now();
    const m=window.__foregroundGrade={tickets:[],submits:[],pictures:[],events:[],inputs:[],tiles:[],baseline:state.previewGeneration.hdr};
    window.HDRGradeForegroundTransition=value=>{
      if(m.tickets.at(-1)?.active!==value.active)m.tickets.push({active:value.active,at:absolute()});
    };
    const submit=w.GPUQueue.prototype.submit;
    w.GPUQueue.prototype.submit=function(...args){
      m.submits.push({at:absolute()});
      return submit.apply(this,args);
    };
    const log=w.HDRLibraryStopwatch;
    w.HDRLibraryStopwatch=(stage,fields)=>{
      if(/foreground_yield|development_gpu_retry|development_failed|preparation_retry|picture_work_failed/.test(stage))
        m.events.push({stage,path:fields?.path,at:absolute()});
      log(stage,fields);
    };
    document.getElementById("hdr-exposure").addEventListener("input",()=>m.inputs.push(absolute()),true);
    let previous=state.acceptedPresentation;
    const sample=()=>{
      if(state.activeWorkflow!=="grade")return;
      const picture=state.acceptedPresentation;
      if(picture!==previous && picture?.lane==="hdr" && picture.generation>m.baseline && previewIsVisible()) {
        m.pictures.push({at:absolute(),sharp:picture.exact,generation:picture.generation});
      }
      previous=picture;
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
    window.addEventListener("hdrfinisher:workflowchange",event=>{
      if(event.detail.workflow!=="import")return;
      m.switchEvent=absolute();
      const ready=()=>{
        const cell=[...w.document.querySelectorAll("#grid-space .library-cell")].find(el=>
          el.querySelector("canvas[data-picture-key]:not([hidden])") ||
          [...el.querySelectorAll("img[src]:not([hidden])")].some(image=>image.complete&&image.naturalWidth>0));
        if(cell)m.tiles.push(absolute());else if(state.activeWorkflow==="import")requestAnimationFrame(ready);
      };
      requestAnimationFrame(ready);
    });
    document.querySelector('[data-workflow-tab="import"]').addEventListener("click",()=>{m.switchInput=absolute();},true);
  });
  // Explicitly developing these genuinely uncached scenes uses the same shared
  // Library lanes, GPU and transport as a Develop command; it also keeps
  // demand alive when the docked Library is offscreen.
  const completed = [];
  const develop = (paths, group) => library.evaluate((frame,{paths,group})=>{
    const w=frame.contentWindow;
    const ctl=new w.AbortController();
    w["__foreground"+group]=Promise.all(paths.map(async source=>{
      const value=await w.HDRLibraryScenes.load(source,640,ctl.signal,10,null,{develop:true});
      if(!value)throw Error("No developed scene for "+source);
      w.HDRLibraryScenes.save(value,true);
      return {key:value.key,path:source};
    }));
    w["__foreground"+group].catch(error=>w["__foregroundError"]=error.message);
  },{paths,group});
  // Warm one completed product and leave enough other work to compete.
  await develop(photos.slice(0,1),"Before");
  completed.push(...await library.evaluate(frame=>frame.contentWindow.__foregroundBefore));
  console.log("[library] one scene complete; starting uncached background work");
  await page.evaluate(()=>{window.__foregroundGrade.submits.length=0;});
  await develop(photos.slice(1,12),"Work");
  await page.waitForFunction(()=>window.__foregroundGrade.submits.length>0,null,{timeout:60000});
  await page.mouse.down();
  for(let i=0;i<26;i++){
    await page.mouse.move(bounds.x+bounds.width*(.42+.25*i/26),y);
    await page.waitForTimeout(23);
  }
  await page.mouse.up();
  const dragInputs=await page.evaluate(()=>window.__foregroundGrade.inputs.length);
  assert.ok(dragInputs>=2,"The trusted drag changed Exposure multiple times");
  await page.waitForFunction(()=>{
    const m=window.__foregroundGrade;
    return m.pictures.some(p=>p.sharp&&p.at>=m.inputs.at(-1)) && viewerState().status==="ready";
  },null,{timeout:20000});
  // Acquire from real trusted keyboard input and click Library before the
  // grace ends. The gate must be clear inside the workflow-change listener.
  await slider.press("ArrowRight");
  assert.ok(await page.evaluate(()=>window.HDRLibraryForeground.active()),"Ticket active before Library return");
  await page.mouse.click(libraryTab.x+libraryTab.width/2, libraryTab.y+libraryTab.height/2);
  if(scratch)await page.waitForFunction(()=>window.__foregroundGrade.tiles.length>0,null,{timeout:60000});
  completed.push(...await library.evaluate(frame=>frame.contentWindow.__foregroundWork));
  const after=await library.evaluate(async(frame,rows)=>{
    const w=frame.contentWindow, result=[];
    const ctrl=new w.AbortController();
    for(const entry of rows){
      const value=await w.HDRLibraryScenes.load(entry.path,640,ctrl.signal,0,null,{cachedOnly:true});
      result.push(value?.key===entry.key);
    }
    return {result,queues:w.HDRLibraryScenes.snapshot(),held:w.HDRLibraryForeground.active()};
  },completed);
  const m=await page.evaluate(()=>window.__foregroundGrade);
  const firstHold=m.tickets.find(ticket=>ticket.active);
  const firstRelease=m.tickets.find(ticket=>!ticket.active&&ticket.at>firstHold?.at);
  const finalRelease=m.tickets.filter(ticket=>!ticket.active).at(-1);
  const first=m.pictures.find(p=>p.at>=m.inputs[0]);
  const endInput=m.inputs[dragInputs-1];
  const sharp=m.pictures.find(p=>p.sharp&&p.at>=endInput);
  const last=m.submits.filter(item=>item.at<=firstHold?.at).at(-1);
  const heldSubmissions=m.submits.filter(item=>m.tickets.findLast(ticket=>ticket.at<=item.at)?.active);
  const inDrag=m.pictures.filter(p=>p.at>=m.inputs[0]&&p.at<=endInput).map(p=>p.at);
  const visible=[m.inputs[0],...inDrag,endInput];
  const longest=Math.max(...visible.slice(1).map((at,i)=>at-visible[i]));
  assert.ok(firstHold&&firstRelease&&last&&first&&sharp,"Observed input, ticket, Library and Grade picture boundaries");
  assert.equal(heldSubmissions.length,0,"No new Library submission after the ticket's local checkpoint");
  assert.ok(m.events.some(e=>e.stage==="picture_work_foreground_yield"),"A running Library lane intentionally yielded");
  const failureRetries=m.events.filter(e=>/retry|failed/.test(e.stage)).length;
  assert.equal(failureRetries,0);
  assert.ok(after.result.every(Boolean),"Completed Library scenes remained reusable");
  assert.equal(after.held,false);
  assert.ok(finalRelease.at<=m.switchEvent && m.switchEvent-finalRelease.at<50,"Tab returns with the ticket already cleared");
  return { pictureMs:round(first.at-m.inputs[0]), sharpMs:round(sharp.at-m.inputs[0]),
    longestDragGapMs:round(longest), ticketToLastLibrarySubmissionMs:round(last.at-firstHold.at),
    libraryReturnToFirstTileMs:scratch?round(m.tiles[0]-m.switchInput):null,
    tabSwitchMs:round(m.switchEvent-m.switchInput), heldSubmissions:heldSubmissions.length,
    yields:m.events.filter(e=>e.stage==="picture_work_foreground_yield").length, failureRetries, retainedScenes:completed.length };
}
