const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{execFileSync}=require("node:child_process");
const { createHash } = require("node:crypto");
const root=fs.mkdtempSync(path.join(os.tmpdir(),"hdr-gpu-smoke-"));
const python=require('../tools/lib/platform.cjs').pythonExecutable();
const helper=path.join(__dirname,"helpers/gpu_delivery_fixture.py");
const env={...process.env,PYTHONPATH:path.resolve(__dirname,"../backend")};
const strongerOnly=process.argv.includes("--stronger-fringe-only");

const cnOnly=process.argv.includes("--cn-only");

function verifyIndependentDelivery(exported, proof, renderer, proofSha) {
  assert.equal(exported.kind,"export");
  assert.equal(proof.kind,"proof");
  for (const row of [exported,proof]) {
    assert.equal(row.renderer,renderer);
    if (renderer === "gpu") assert.ok(!row.fallback_reason,JSON.stringify(row));
    assert.equal(row.ceiling_nits,1000);
    assert.ok(row.attempts.length);
    for (const {hdr} of row.attempts) {
      assert.ok(Number.isFinite(hdr.peak_nits) && hdr.peak_nits <= 1000,JSON.stringify(hdr));
    }
    const decoded=row.attempts.at(-1).decoded_peak_nits;
    assert.ok(Number.isFinite(decoded) && decoded <= 1010,JSON.stringify(row));
  }
  for (const row of [exported,proof]) {
    assert.equal(row.gpu_jobs.length,renderer === "gpu" ? 1 : 0,`Unexpected GPU job count in ${row.kind}`);
  }
  assert.deepEqual(proof.attempts,exported.attempts,"Proof changed the finished pixels or codec inputs");
  assert.equal(proofSha,exported.file_sha256);
  assert.equal(proof.file_sha256,exported.file_sha256);
  console.log("Independent Clean Grain delivery",JSON.stringify({renderer, fallback:false,
    finishedPeak:Math.max(...exported.attempts.map(a=>a.hdr.peak_nits)),
    decodedPeak:exported.attempts.at(-1).decoded_peak_nits,proofEqual:true}));
}
async function authoredSdr(page, api) {
  const fixture = path.join(root,"authored.jpg");
  execFileSync(python,[helper,"make-authored",path.join(root,"fixture.tiff"),fixture],{env});
  const upload = await page.request.post(api("/api/session"),{multipart:{file:{name:"authored.jpg",mimeType:"image/jpeg",buffer:fs.readFileSync(fixture)}}});
  assert.ok(upload.ok(),await upload.text());
  const {session} = await upload.json();
  await page.evaluate(async session => {
    await activateDesktopSession(session, "");
    await switchLane("sdr");
  },session);
  await page.waitForFunction(()=>state.currentView === "sdr" && previewIdleNow() && state.gpuPreview?.available);
  assert.equal(await page.evaluate(()=>gradeSourceIdentity("sdr")),"authored-sdr");
  const settings = {format:"jpeg_ultrahdr",quality:95,jpeg_chroma_subsampling:"444",
    jpeg_gain_map_quality:95,jpeg_gain_map_scale:"full",dithering:"off",guarantee_hdr_peak:true};
  const route = part => api(`/api/session/${session.session_id}/${part}`);
  await page.request.post(api("/api/delivery/preferences"),{data:{force_cpu:true}});
  for (const name of ["off","on"]) {
    if (name === "on") {
      await page.evaluate(async ()=>{
        state.denoise.controls.amount = 1;
        state.denoise.controls.luminance = 1;
        await setDenoiseEnabled(true);
        applyExecutionOverride("tiled");
      });
      await page.waitForFunction(()=>state.acceptedPresentation?.lane === "sdr"
        && state.acceptedPresentation.transport === "WebGPU" && state.acceptedPresentation.execution === "tiled"
        && state.denoiseRuntime.sdr.status === "ready" && previewIdleNow());
      const grade = await page.evaluate(async ()=>{
        const gpu=state.gpuPreview, target=gpu.presentationTarget;
        return {...await gpu.readPresentationRegion(target.width,target.height),format:target.format};
      });
      fs.writeFileSync(path.join(root,"grade.json"),JSON.stringify(grade));
    }
    const target = path.join(root,`${name}.jpg`);
    await global.HDRFinisherElectronTestHarness.selectExportPath(target);
    const grant = await page.evaluate(()=>window.hdrFinisherDesktop.chooseExportPath({extension:"jpg",suggestedName:"authored.jpg"}));
    const response = await page.request.post(route("export"),{data:{...settings,output_path:target,path_grant:grant.grant}});
    const result = await response.json();
    assert.equal(result.renderer,"cpu",JSON.stringify(result));
    if (name === "on") {
      const proofResponse = await page.request.post(route("proof/artifact"),{data:{...settings,full_size:true}});
      const proof = await proofResponse.json();
      assert.ok(proofResponse.ok(),JSON.stringify(proof));
      assert.equal(proof.renderer,"cpu");
      assert.equal(proof.sha256,createHash("sha256").update(fs.readFileSync(target)).digest("hex"));
    }
  }
  const agreement = execFileSync(python,[helper,"compare-authored",root],{env,encoding:"utf8"});
  console.log("Authored SDR Grade versus CPU export and byte-identical Proof",agreement.trim());

  const authoredProxy = await page.evaluate(()=>[...state.gpuPreview.proxies.values()].find(proxy=>
    proxy.lane === "sdr" && proxy.sourceIdentity === "authored-sdr")?.workingSpace);
  assert.equal(authoredProxy,"linear-srgb");
  const switched = await page.evaluate(async ()=>{
    const confirm = window.HDRDialogs.confirm;
    window.HDRDialogs.confirm = async ()=>true;
    try { return await setSdrMatch(); }
    finally { window.HDRDialogs.confirm = confirm; }
  });
  assert.equal(switched,true,await page.evaluate(()=>status.get("match")?.message));
  const waitForSdr = ()=>page.waitForFunction(()=>state.acceptedPresentation?.lane === "sdr"
    && state.acceptedPresentation.transport === "WebGPU" && state.acceptedPresentation.exact
    && state.acceptedPresentation.generation === state.previewGeneration.sdr && previewIdleNow());
  await waitForSdr();
  const matched = await page.evaluate(()=>({
    identity:gradeSourceIdentity("sdr"),
    space:[...state.gpuPreview.proxies.values()].find(proxy=>proxy.lane === "sdr" && proxy.sourceIdentity === "generated-sdr")?.workingSpace,
  }));
  assert.deepEqual(matched,{identity:"generated-sdr",space:"acescg"});
  assert.equal(await page.evaluate(()=>queueEditCommand("undo")),true);
  await waitForSdr();
  assert.equal(await page.evaluate(()=>gradeSourceIdentity("sdr")),"authored-sdr");
  assert.match(await page.evaluate(()=>state.gpuPreview.denoiseSourceSelector.identity),/:authored-sdr$/);
  console.log("Authored Match/Undo: linear sRGB → ACEScg → authored linear sRGB");

  await page.evaluate(async ()=>{
    state.gpuPreview.enableGradeCleanGrainGpu=false;
    await commitDenoiseControl("method","clean_grain");
    await commitDenoiseControl("grain_evenness",0.65);
    await commitDenoiseControl("clean_splotches", false);
    await commitDenoiseControl("clean_fringes", false);
  });
  await page.waitForFunction(()=>{
    const selector = state.gpuPreview.denoiseSourceSelector;
    return selector?.identity.endsWith(":authored-sdr") && selector.controls.cleanSplotches === false && selector.controls.cleanFringes === false
      && selector.cache?.grain?.token && !selector.cache.grain.gpu && previewIdleNow();
  });
  const fallback = await page.evaluate(async ()=>{
    const gpu = state.gpuPreview, render = gpu.renderTo;
    let attempts = 0;
    gpu.renderTo = function(canvas, session, lane, ...args) {
      if (lane === "sdr" && (canvas === els.previewCanvas || canvas === els.previewDenoiseDetail)) {
        attempts++;
        throw new GPUValidationError("Injected Grade Denoise validation failure");
      }
      return render.call(this,canvas,session,lane,...args);
    };
    try {
      await recalculateDenoise("sdr",{force:true});
      return {attempts,renderer:state.acceptedPresentation.renderer,
        transport:state.acceptedPresentation.transport, status:state.denoiseRuntime.sdr.status};
    } finally { gpu.renderTo = render; }
  });
  assert.equal(fallback.attempts,1,JSON.stringify(fallback));
  assert.notEqual(fallback.transport,"WebGPU");
  assert.equal(fallback.status,"error");
  console.log("Grade validation failure: one GPU attempt, then CPU",JSON.stringify(fallback));
}

(async()=>{
  execFileSync(python,[helper,"make",path.join(root,"fixture.tiff"),"denoise"],{env});
  const browser=await chromium.launch();
  const page=await browser.newPage();
  const base=process.env.HDR_FINISHER_URL||"http://127.0.0.1:8765";
  const api=route=>new URL(route,base).href;
  try{
    await page.goto(process.env.HDR_FINISHER_URL||"http://127.0.0.1:8765");
    const upload = async name => {
      const response=await page.request.post(api("/api/session"),{multipart:{
        file:{name,mimeType:"image/tiff",buffer:fs.readFileSync(path.join(root,name))}}});
      if(!response.ok())throw Error(await response.text());
      return (await response.json()).session;
    };
    let stockSession, cnSession;
    if (global.HDRFinisherElectronTestHarness) {
      // The hidden renderer starts after the main window. Wait for its
      // real queue poll instead of accidentally exercising a cold fallback.
      const context = page.context();
      const delivery = context.pages().find(candidate => candidate.url().includes("gpu-delivery.html"))
        || await context.waitForEvent("page", {
          predicate: candidate => candidate.waitForURL("**/static/gpu-delivery.html", {timeout: 4000})
            .then(() => true, () => false), timeout: 10000,
        });
      await delivery.waitForFunction(() => performance.getEntriesByType("resource")
        .some(entry => new URL(entry.name).pathname === "/api/delivery/gpu/next"));
    }
    const guardedCase = ["clean_grain", "large", true, true, true, 0, true];
    const cnPair = [false, true].map(on => ["clean_grain", "small", true, true, false, 0, false, on]);
    const cnBoundaries = new Map();
    const cases = cnOnly ? cnPair : strongerOnly ? [guardedCase] : [
      ["standard", "small", true, true, false, 1], // Saved Simple with the default Clean Grain passes.
      ["clean_grain", "small", false, false],
      ["clean_grain", "small", true, false],
      ["clean_grain", "small", false, true],
      ["clean_grain", "small", true, true],
      ["clean_grain", "small", true, true, false],
      ["clean_grain", "large", true, true],
      guardedCase, ...cnPair,
    ];
    for (const [method, size, splotches, fringes, protectEdges = true, evenness = splotches || fringes ? 0 : 0.65, guarded = false, cnOption] of cases) {
      const cn = cnOption === true;
      const cnPaired = cnOption !== undefined;
      const independent = guarded || cnPaired;
      if (cnPaired && !cnSession) {
        execFileSync(python,[helper,"make",path.join(root,"cn-shadow.tiff"),"denoise-cn"],{env});
        cnSession = await upload("cn-shadow.tiff");
      }
      const session = cnPaired ? cnSession : (stockSession ??= await upload("fixture.tiff"));
      const output = path.join(root, `${method}-${size}-${splotches}-${fringes}${protectEdges ? "" : "-unprotected"}${guarded ? "-stronger" : ""}${cnPaired ? `-cn-${cn}` : ""}`);
      fs.mkdirSync(output);
      console.log("Denoise delivery", method, size, { splotches, fringes, protectEdges });
      // Use the renderer's normal authenticated request path for the
      // current document, not Playwright's Node keep-alive pool. A completed
      // CPU/GPU comparison can leave those sockets idle until Uvicorn closes
      // them. Still require the first response and the following revision PUT.
      const editState=await page.evaluate(async id => {
        const response=await fetch('/api/session/'+id+'/edit-state');
        if(!response.ok) throw Error('Cannot read current edit state: '+response.status);
        return response.json();
      },session.session_id);
      for (const lane of ["hdr", "sdr"]) {
        editState.document.denoise.enabled = true;
        editState.document.denoise.controls.method = method;
        editState.document.denoise.controls.splotch_size = size;
        editState.document.denoise.controls.grain_evenness = evenness;
        editState.document.denoise.controls.clean_splotches = splotches;
        editState.document.denoise.controls.clean_fringes = fringes;
        editState.document.denoise.controls.stronger_fringe_repair = guarded;
        editState.document.denoise.controls.stronger_mottle_removal = cn;
        editState.document.denoise.controls.color_splotches = cnPaired ? .5 : 1;
        editState.document.denoise.controls.protect_color_edges = protectEdges;
      }
      // The clipped calibration fixture exceeds 1000 nits without an authored cap.
      editState.document.global_adjustments.hdr.highlight_section_enabled=true;
      const changed=await page.request.put(api(`/api/session/${session.session_id}/edit-state?expected_revision=${editState.revision}`),{data:editState.document});
      if(!changed.ok())throw Error(await changed.text());
      const applied = await changed.json();
      for (const lane of ["hdr", "sdr"]) assert.equal(applied.document.denoise.controls.method, "clean_grain");
      assert.equal(applied.document.denoise.controls.stronger_fringe_repair,guarded);
      assert.equal(applied.document.denoise.controls.stronger_mottle_removal,cn);
      const boundary = () => JSON.parse(fs.readFileSync(process.env.HDR_FINISHER_TEST_DELIVERY_BOUNDARIES,"utf8").trim().split("\n").at(-1));
      const settings = {format:"jpeg_ultrahdr",quality:95,jpeg_chroma_subsampling:"444",
        jpeg_gain_map_quality:95,jpeg_gain_map_scale:"full",dithering:"off",guarantee_hdr_peak:true,
        output_finishing:independent ? {sharpening:"off"} : {resize_mode:"long_edge",long_edge:72,sharpening:"standard"}};
      for(const forced of [false,true]){
        const policy=await page.request.post(api("/api/delivery/preferences"),{data:{force_cpu:forced}});
        assert.ok(policy.ok(),await policy.text());
        assert.equal((await policy.json()).effective_force_cpu,forced);
        const target=path.join(output,forced?"cpu.jpg":"gpu.jpg");
        await global.HDRFinisherElectronTestHarness.selectExportPath(target);
        const grant=await page.evaluate(()=>window.hdrFinisherDesktop.chooseExportPath({extension:"jpg",suggestedName:"fixture.jpg"}));
        console.log("export requested",forced);
        const backendLog=path.join(global.HDRFinisherElectronTestHarness.userDataDirectory,"logs/backend.log");
        const logStart=fs.existsSync(backendLog)?fs.readFileSync(backendLog,"utf8").length:0;
        const response=await page.request.post(api(`/api/session/${session.session_id}/export`),{data:{...settings,
          output_path:target,path_grant:grant.grant},timeout:240000});
        const result=await response.json();console.log(JSON.stringify(result));
        if(!result.accepted || result.renderer!==(forced?"cpu":"gpu"))throw Error(`Wrong renderer: ${JSON.stringify(result)}`);
        const exportBoundary=independent ? boundary() : null;
        if(!forced){
          const events=fs.readFileSync(backendLog,"utf8").slice(logStart).split("\n").filter(Boolean);
          assert.ok(events.some(line=>line.includes("gpu_delivery_rendered")
            && /"(?:finish_)?readback_and_handoff_ms"/.test(line)),
            "GPU Grain did not use the strip handoff");
          assert.ok(!events.some(line=>line.includes("denoise_grain_prepared")), "GPU Grain used CPU preparation");
        }
        const proofResponse=await page.request.post(api(`/api/session/${session.session_id}/proof/artifact`),{data:{
          ...settings,full_size:true,force:independent,
          // Same native pixels, different cache key so Proof also runs the worker.
          ...(independent ? {output_finishing:{resize_mode:"long_edge",long_edge:192,sharpening:"off"}} : {}),
        },timeout:240000});
        const proof=await proofResponse.json();
        const [width,height]=independent ? [192,128] : [72,48];
        if(!proofResponse.ok()||proof.renderer!==result.renderer||proof.width!==width||proof.height!==height)
          throw Error(`Proof did not share delivery: ${JSON.stringify(proof)}`);
        console.log("Proof shares",proof.renderer,"delivery");
        if (independent) {
          verifyIndependentDelivery(exportBoundary,boundary(),result.renderer,proof.sha256);
          if (cnPaired) {
            // Fingerprint the encoder inputs, not just files or the saved checkbox.
            const {hdr_f16, sdr_jpeg} = exportBoundary.attempts.at(-1);
            assert.ok(hdr_f16 && sdr_jpeg,JSON.stringify(exportBoundary.attempts.at(-1)));
            const inputs = [hdr_f16, sdr_jpeg];
            if (cn) {
              const off = cnBoundaries.get(result.renderer);
              assert.ok(off,"CN on must be paired with a stock delivery");
              assert.notDeepEqual(inputs,off,`CN ignored in ${result.renderer} delivery`);
              console.log("CN changed encoder inputs",JSON.stringify({renderer:result.renderer,
                hdr:inputs[0]!==off[0],sdr:inputs[1]!==off[1]}));
            } else cnBoundaries.set(result.renderer,inputs);
          }
          continue;
        }
        const markedPath=path.join(output,forced?"cpu-marked.jpg":"gpu-marked.jpg");
        await global.HDRFinisherElectronTestHarness.selectExportPath(markedPath);
        const markedGrant=await page.evaluate(()=>window.hdrFinisherDesktop.chooseExportPath({extension:"jpg",suggestedName:"marked.jpg"}));
        const watermark={mode:"rendition_test",text:"Test",size:15,opacity:1,position:"bottom_right"};
        const markedResponse=await page.request.post(api(`/api/session/${session.session_id}/export`),{data:{
          format:"jpeg_ultrahdr",output_path:markedPath,path_grant:markedGrant.grant,quality:95,dithering:"off",watermark,
          output_finishing:{resize_mode:"long_edge",long_edge:384,sharpening:"standard"}},timeout:240000});
        const marked=await markedResponse.json();
        if(!marked.accepted||marked.renderer!==result.renderer)throw Error(`Watermarked delivery failed: ${JSON.stringify(marked)}`);
        const markedProofResponse=await page.request.post(api(`/api/session/${session.session_id}/proof/artifact`),{data:{
          format:"jpeg_ultrahdr",quality:95,dithering:"off",full_size:true,watermark,
          output_finishing:{resize_mode:"long_edge",long_edge:384,sharpening:"standard"}},timeout:240000});
        const markedProof=await markedProofResponse.json();
        const sha=createHash("sha256").update(fs.readFileSync(markedPath)).digest("hex");
        if(!markedProofResponse.ok()||markedProof.sha256!==sha)throw Error("Watermarked full Proof differs from export");
        console.log("Watermark export/Proof identical",marked.renderer);

      }
      const result=JSON.parse(execFileSync(python,[helper,"compare",output],{env,encoding:"utf8"}));console.log(JSON.stringify(result));
      if(!result.hdr.passed||!result.sdr.passed)throw Error("Finished renderer agreement exceeds mean < 1 / P99.9 <= 3.");
      if(!result.hdr.denoise_passed||!result.sdr.denoise_passed)throw Error("Denoise delivery perceptual limits exceeded.");
    }
    if (!strongerOnly && !cnOnly) await authoredSdr(page,api);
  }finally{await page.request.post(api("/api/delivery/preferences"),{data:{force_cpu:false}}).catch(()=>{});await browser.close();fs.rmSync(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
