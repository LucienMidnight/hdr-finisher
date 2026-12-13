"use strict";

// Actual delivery through the desktop broker, using read-only curated RAWs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {createHash} = require("node:crypto");
const {promisify} = require("node:util");
const execute = promisify(require("node:child_process").execFile);
const {chromium} = require("playwright");
const reusePhoto = require("./helpers/reuse-test-photo.cjs");
const {pythonExecutable} = require("../tools/lib/platform.cjs");

const harness = global.HDRFinisherElectronTestHarness;
const photo = process.argv.find(arg => arg.startsWith("--photo="))?.slice(8) || "P7310446.ORF";
const route = process.argv.includes("--cpu-only") ? ["cpu"] : process.argv.includes("--parity") ? ["gpu","cpu"] : ["gpu"];
const reduced = process.argv.includes("--reduced");
const gradeParity = process.argv.includes("--grade-parity");
const geometry = process.argv.includes("--geometry");
const correction = {perspective_horizontal:12,perspective_vertical:-7,perspective_rotate:2};
const crop = {x:.08,y:.13,width:.76,height:.74};
assert.ok(!gradeParity || !reduced,"Grade native samples require native delivery.");
const digest = body => createHash("sha256").update(body).digest("hex");
const fixtures = path.resolve(process.env.HDR_DEEP_CLEAN_RESULTS || "output/deep-clean-export");
const flagValue = name => process.argv.find(arg => arg.startsWith(name+"="))?.slice(name.length+1);
const reference = flagValue("--save-reference");
const compareTo = flagValue("--compare-reference");
const expectedHash = flagValue("--sha256");
const baselineRenderer = flagValue("--baseline-renderer");
const variant = (reduced ? "-reduced" : gradeParity ? "-grade" : "") + (geometry ? "-geometry" : "");
const referenceFile = (folder,renderer) => path.resolve(folder, `${photo}-${renderer}${variant}.jpg`);

// Compare the encoded file with the backend's geometry and finishing math.
// Proof must match the whole file, so it must have these dimensions too.
async function checkDimensions(file,source,adjustments,finishing) {
  const {stdout}=await execute(pythonExecutable(),["-c",`
import json, sys
from PIL import Image
from hdr_finisher.finishing import geometry_output_dimensions, resolve_output_dimensions
from hdr_finisher.models import GeometryAdjustments, OutputFinishingSettings
width, height, geometry, finishing = json.loads(sys.argv[2])
native = geometry_output_dimensions(width, height, GeometryAdjustments(**geometry))
with Image.open(sys.argv[1]) as image:
    print(json.dumps(dict(native=native, expected=resolve_output_dimensions(
        *native, OutputFinishingSettings(**finishing)), actual=image.size)))
`,file,JSON.stringify([source.width,source.height,adjustments.shared.geometry,finishing])],
    {env:{...process.env,PYTHONPATH:path.resolve("backend")}});
  const dimensions=JSON.parse(stdout);
  assert.notDeepEqual(dimensions.native,[source.width,source.height]);
  assert.deepEqual(dimensions.actual,dimensions.expected,"Incorrect Deep Clean output dimensions");
  return dimensions;
}

// Open a saved crop and apply Perspective with Deep Clean already showing.
// Exercise the SDR handoff that can leave the switch on but show the original.
async function checkGeometryInGrade(page,api,base,expected) {
  const starting=await api(base+"/edit-state",undefined,"GET");
  const original=structuredClone(starting.document.global_adjustments.shared.geometry);
  Object.assign(starting.document.global_adjustments.shared.geometry,
    {perspective_horizontal:0,perspective_vertical:0,perspective_rotate:0});
  await api(base+`/edit-state?expected_revision=${starting.revision}`,starting.document,"PUT");
  const {session}=await api(base,undefined,"GET");
  await page.evaluate(async session=>{
    state.appPreferences.gradeAutosave=false;
    await activateDesktopSession(session,"");
  },session);
  const ready=async (lane,zoom)=> {
    await page.waitForFunction(({lane,zoom})=>{
      const frame=state.acceptedPresentation;
      const error=highIsoUnavailable(lane) || state.denoiseRuntime[lane].error;
      if(error)throw Error(error);
      return state.currentView===lane && frame?.lane===lane && frame.exact
        && !state.geometryPresentationPending && previewIdleNow() && !pendingCustomZoom()
        && !state.zoomRefinementTimer && frame.processedLongEdge===requiredProcessingLongEdge()
        && (zoom ? state.zoomMode==="custom" && state.zoomPercent===zoom : state.zoomMode==="fit")
        && frame.geometrySignature===geometrySignature() && frame.generation===state.previewGeneration[lane]
        && presentationCoversView(lane,frame);
    },{lane,zoom},{timeout:120000}).catch(async error=>{
      const detail=await page.evaluate(()=>({
        lane:state.currentView,zoom:state.zoomPercent,phase:state.perspectivePhase,
        viewer:viewerState(),frame:state.acceptedPresentation,refusal:state.lastGpuDraftRefusal,
      }));
      throw Error(`Deep Clean ${lane} at ${zoom||"Fit"} failed: ${JSON.stringify(detail)}`,{cause:error});
    });
    const view=await page.evaluate(()=>{
      const frame=state.acceptedPresentation;
      return {enabled:state.denoise.enabled,selected:liveGradeGrainSelected(frame.lane),
        method:frame.grainRoute?.method,route:frame.grainRoute?.route,
        phase:state.perspectivePhase,lane:frame.lane,zoom:state.zoomPercent,size:[frame.width,frame.height]};
    });
    assert.equal(view.enabled,true);
    assert.equal(view.selected,true,JSON.stringify(view));
    assert.equal(view.method,"high_iso",JSON.stringify(view));
    assert.equal(view.route,"gpu",JSON.stringify(view));
    return view;
  };
  const cropHdr=await ready("hdr");
  await page.evaluate(()=>switchLane("sdr"));
  const cropSdr=await ready("sdr");
  let sensorReads=0;
  const trackSource=request=>{if(new URL(request.url()).pathname.endsWith("/denoise-high-iso"))sensorReads++;};
  page.on("request",trackSource);
  const applyStart=Date.now();
  assert.equal(await page.evaluate(async correction=>{
    openPerspectiveMode();
    Object.assign(state.adjustments.shared.geometry,correction);
    await renderPerspectiveDraftPreview();
    return commitPerspectiveMode();
  },correction),true,"Perspective Apply failed");
  const fit=await ready("sdr");
  const applyMs=Date.now()-applyStart;
  page.off("request",trackSource);
  assert.equal(fit.phase,"applied");
  assert.equal(sensorReads,0,"Perspective must reuse the prepared sensor");
  const saved=await api(base+"/edit-state",undefined,"GET");
  assert.deepEqual(saved.document.global_adjustments.shared.geometry,original);
  assert.deepEqual(saved.document.denoise,starting.document.denoise);
  await page.evaluate(()=>setCustomZoom(150));
  const native=await ready("sdr",150);
  assert.deepEqual(native.size,expected);
  return {cropHdr,cropSdr,fit,native,applyMs,sensorReads};
}

async function gradeSamples(page, root, session, edit, nativeSize) {
  await page.waitForFunction(() => state.gpuPreview?.available, null, {timeout:30000});
  const samples = await page.evaluate(async ({id,width,height,c,geometry,nativeSize}) => {
    const renderer=state.gpuPreview,device=renderer.device;
    const controller=new AbortController();
    const picture=window.HDRHighIsoGrade.open(renderer,`/api/session/${id}/denoise-high-iso`,controller.signal,{
      width,height,...(geometry?{geometry}:{}),cleanFringes:c.clean_fringes,strongerHaloCleanup:c.high_iso_stronger_halo_cleanup,
    });
    const weights={highIsoLuminance:c.high_iso_luminance,highIsoColor:c.high_iso_color,
      highIsoGrain:c.high_iso_grain,highIsoShadowColor:c.high_iso_shadow_color};
    const [w,h]=nativeSize;
    const boxes=[[0,0],[400,416],[Math.floor(w/2),Math.floor(h/2)]];
    if(geometry)boxes.push([w-256,h-192]);
    const records=[];
    try {
      if(picture.width!==w || picture.height!==h)throw Error(`Grade scene size ${picture.width}×${picture.height} differs from ${w}×${h}`);
      for(const [x,y] of boxes){
        const rect={x,y,width:256,height:192};
        const scene=await picture.native(rect,weights,()=>true);
        const stride=rect.width*8;
        const staging=device.createBuffer({size:stride*rect.height,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
        try {
          const encoder=device.createCommandEncoder();
          encoder.copyTextureToBuffer({texture:scene.texture},{buffer:staging,bytesPerRow:stride},[rect.width,rect.height]);
          device.queue.submit([encoder.finish()]);
          await staging.mapAsync(GPUMapMode.READ);
          records.push({rect,data:new Uint8Array(staging.getMappedRange()).toBase64()});
        }finally{staging.destroy();scene.dispose();}
      }
      return records;
    }finally{controller.abort();await picture.close();}
  },{id:session.session_id,width:session.source.width,height:session.source.height,c:edit.document.denoise.controls,
    geometry:geometry?edit.document.global_adjustments.shared.geometry:null,nativeSize});
  const metadata = samples.map(({rect,data},index)=>{
    const file=path.join(root,`grade-${index}.rgba16`);
    fs.writeFileSync(file,Buffer.from(data,"base64"));
    return {...rect,file};
  });
  const input=path.join(root,"grade.json");
  // Native samples are already in output coordinates. The Python comparator
  // applies only the remaining creative adjustments to each sample.
  const adjustments=structuredClone(edit.document.global_adjustments);
  if(geometry)adjustments.shared.geometry={};
  fs.writeFileSync(input,JSON.stringify({samples:metadata,adjustments}));
  const {stdout}=await execute(pythonExecutable(),["tests/helpers/deep_clean_delivery_compare.py",
    "--grade",path.join(root,"gpu.jpg"),input],{env:{...process.env,PYTHONPATH:path.resolve("backend")}});
  return JSON.parse(stdout);
}

(async () => {
  fs.mkdirSync(fixtures,{recursive:true});
  const root = fs.mkdtempSync(path.join(fixtures, "run-"));
  const source = reusePhoto(reusePhoto.source(photo), path.resolve("output/deep-clean-export", photo));
  const rows = [];
  let browser;
  const api = async (route, data, method = "POST") => {
    const response = await harness.fetch(route, {method, headers:{"Content-Type":"application/json"},
      ...(data === undefined ? {} : {body:JSON.stringify(data)})});
    assert.ok(response.ok, await response.clone().text());
    return response.json();
  };
  try {
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(process.env.HDR_FINISHER_URL);
    // The forced fallback on a 42 MP RAW can outlast Node fetch's default
    // response-header timeout. Use the authenticated renderer's usual fetch.
    // DevTools copies the hidden worker's WebSocket traffic. Its backlog can
    // delay page.evaluate returning well after the app has the saved file.
    const deliver = async(route,data) => {
      const driverStart=performance.now();
      const response=await page.evaluate(async({route,data})=>{
        const requestStart=performance.now();
        const result=await fetch(route,{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify(data)});
        const body=await result.text();
        return {ok:result.ok,body,seconds:(performance.now()-requestStart)/1000,completedAt:Date.now()};
      },{route,data});
      const driverSeconds=(performance.now()-driverStart)/1000;
      const driverReturnSeconds=(Date.now()-response.completedAt)/1000;
      assert.ok(response.ok,response.body);
      return {payload:JSON.parse(response.body),seconds:response.seconds,driverSeconds,driverReturnSeconds};
    };
    await page.evaluate(() => {
      window.deepCleanMemory = {peak:0,last:0,samples:0};
      addEventListener("message",({origin,data}) => {
        const bytes=data?.value?.totalBytes;
        if(origin!==location.origin||data?.type!=="hdr-memory-pressure"||!Number.isFinite(bytes))return;
        const memory=window.deepCleanMemory;
        memory.peak=Math.max(memory.peak,bytes); memory.last=bytes; memory.samples++;
      });
    });
    const grant = await page.evaluate(file => window.hdrFinisherDesktop.grantSourcePath(file), source);
    const {session} = await api("/api/desktop/session", {grant:grant.grant,
      raw_import_settings:{lens:{mode:process.argv.includes("--lens")?"auto":"off"}}});
    const base = `/api/session/${session.session_id}`;
    const edit = await api(base + "/edit-state", undefined, "GET");
    edit.document.denoise.enabled = true;
    Object.assign(edit.document.denoise.controls, {method:"high_iso",high_iso_luminance:1.27,
      high_iso_color:1.33,high_iso_grain:.37,high_iso_shadow_color:.43,
      high_iso_stronger_halo_cleanup:true,clean_fringes:false});
    Object.assign(edit.document.global_adjustments.hdr, {exposure:1,highlight_section_enabled:true,
      highlight_compression_target_nits:1000});
    // Per-pixel finishing only, so Grade's independently rendered native
    // samples can be compared without substituting a crop's Peak Fit anchor.
    if(gradeParity)edit.document.global_adjustments.hdr.highlight_compression_mode="fixed_cap";
    if(geometry)Object.assign(edit.document.global_adjustments.shared.geometry,{crop,...correction});
    await api(base + `/edit-state?expected_revision=${edit.revision}`, edit.document, "PUT");
    for(const renderer of route){
      await api("/api/delivery/preferences", {force_cpu:renderer === "cpu"});
      const file = path.join(root,renderer+".jpg");
      await harness.selectExportPath(file);
      const destination = await page.evaluate(() => window.hdrFinisherDesktop.chooseExportPath({
        extension:"jpg", suggestedName:"deep-clean.jpg",
      }));
      const settings = {format:"jpeg_ultrahdr",quality:95,dithering:"off",
        jpeg_gain_map_quality:95,jpeg_gain_map_scale:"full",guarantee_hdr_peak:true,
        output_finishing:reduced?{resize_mode:"long_edge",long_edge:1200}:{resize_mode:"original"}};
      await page.evaluate(()=>{window.deepCleanMemory={peak:0,last:0,samples:0};});
      const delivery=await deliver(base+"/export",{...settings,output_path:file,path_grant:destination.grant});
      const exported=delivery.payload;
      const row={photo,renderer,export_seconds:delivery.seconds,export_driver_seconds:delivery.driverSeconds,
        export_driver_return_seconds:delivery.driverReturnSeconds,exported,
        export_memory:await page.evaluate(()=>window.deepCleanMemory)};
      rows.push(row); console.log(JSON.stringify(row));
      assert.ok(exported.accepted,JSON.stringify(exported));
      assert.equal(exported.renderer,renderer,JSON.stringify(exported));
      assert.ok(row.export_memory.peak <= 4_400_000_000 || process.platform !== "darwin", "Export memory ceiling");
      if(geometry)row.dimensions=await checkDimensions(file,session.source,edit.document.global_adjustments,settings.output_finishing);
      row.export_sha256=digest(fs.readFileSync(file));
      if(expectedHash)assert.equal(row.export_sha256,expectedHash,"Export differs from the baseline file.");
      if(reference || compareTo){
        const target=referenceFile(reference || compareTo,baselineRenderer || renderer);
        const {stdout}=await execute(pythonExecutable(),["tests/helpers/deep_clean_delivery_compare.py",
          reference?"--save-reference":"--compare-reference",file,target],
          {env:{...process.env,PYTHONPATH:path.resolve("backend")}});
        if(!reference){
          row.baseline=JSON.parse(stdout);
          assert.ok(row.baseline.exact || Object.values(row.baseline.differences).every(x=>x.mean<=.5&&x.p999<=3),
            JSON.stringify(row.baseline));
        }
      }
      if(process.argv.includes("--export-only")) continue;
      await page.evaluate(()=>{window.deepCleanMemory={peak:0,last:0,samples:0};});
      const artifact=await deliver(base+"/proof/artifact",{...settings,full_size:!reduced,long_edge:1200,force:true});
      const proof=artifact.payload;
      Object.assign(row,{proof_seconds:artifact.seconds,proof_driver_seconds:artifact.driverSeconds,
        proof_driver_return_seconds:artifact.driverReturnSeconds,proof});
      row.proof_memory=await page.evaluate(()=>window.deepCleanMemory);
      assert.equal(proof.renderer,renderer,JSON.stringify(proof));
      const delivered=await harness.fetch(`/api/proof/artifact/${proof.artifact_id}.jpg`);
      assert.ok(delivered.ok);
      row.exactFile=digest(Buffer.from(await delivered.arrayBuffer()))===digest(fs.readFileSync(file));
      const {stdout}=await execute(pythonExecutable(),["-c",
        "import sys;from pathlib import Path;from hdr_finisher.hdr_delivery import check_decoded_hdr_ceiling;print(check_decoded_hdr_ceiling(Path(sys.argv[1]),'jpeg_ultrahdr',1000))",file],
        {env:{...process.env,PYTHONPATH:path.resolve("backend")}});
      row.decoded_peak=Number(stdout.trim());
      console.log(JSON.stringify(row));
      assert.equal(row.exactFile,true,"Proof did not contain the same encoded image as Export.");
      assert.ok(row.decoded_peak<=1010 && row.decoded_peak>0,row.decoded_peak);
      assert.ok(row.proof_memory.peak <= 4_400_000_000 || process.platform !== "darwin", "Proof memory ceiling");
      if(reduced){
        const reconstructed=await api("/api/proof/reconstruction",{artifact_id:proof.artifact_id,target:{mode:"full"}});
        assert.ok(reconstructed.tile.peak_nits>0);
        const tile=await harness.fetch(reconstructed.tile.url);
        assert.ok(tile.ok);
        row.reconstructed_bytes=(await tile.arrayBuffer()).byteLength;
        assert.ok(row.reconstructed_bytes>1024,"The reduced Proof did not reconstruct a picture.");
      }
    }
    if(gradeParity){
      const grade=await gradeSamples(page,root,session,edit,rows[0].dimensions?.native||[session.source.width,session.source.height]);
      rows.push({grade}); console.log(JSON.stringify({grade}));
      assert.ok(Object.values(grade).every(x=>x.mean<=.5&&x.p999<=3),JSON.stringify(grade));
    }
    if(route.length===2){
      const {stdout}=await execute(pythonExecutable(),["tests/helpers/deep_clean_delivery_compare.py",
        path.join(root,"gpu.jpg"),path.join(root,"cpu.jpg")],
        {env:{...process.env,PYTHONPATH:path.resolve("backend")}});
      const parity=JSON.parse(stdout);
      rows.push(parity); console.log(JSON.stringify(parity));
      assert.ok(Object.values(parity).every(x=>x.mean<=.5&&x.p999<=3),JSON.stringify(parity));
    }
    if(geometry && gradeParity){
      await api("/api/delivery/preferences",{force_cpu:false});
      const gradeViews=await checkGeometryInGrade(page,api,base,rows[0].dimensions.native);
      rows.push({gradeViews});console.log(JSON.stringify({gradeViews}));
    }
  }finally{
    await api("/api/delivery/preferences",{force_cpu:false}).catch(()=>{});
    const helperDir=process.env.HDR_FINISHER_APP_DATA_DIR;
    const backendLog=helperDir&&path.resolve(helperDir,"../logs/backend.log");
    if(backendLog&&fs.existsSync(backendLog)){
      const stages=[];
      for(const line of fs.readFileSync(backendLog,"utf8").split("\n")){
        if(!line.includes('"event":"export_timing"')&&!line.includes('"event":"delivery_result"')
          &&!line.includes("gpu_delivery_rendered"))continue;
        try{
          const row=JSON.parse(line.slice(line.indexOf("{")));
          if(row.photo&&row.photo.name!==photo)continue;
          delete row.stage_trace; delete row.photo;
          stages.push(row);
        }catch{/* Ignore logs from a concurrent writer's partial line. */}
      }
      rows.push({stages});
    }
    await browser?.close();
    reusePhoto.cleanup();
    fs.rmSync(root,{recursive:true,force:true});
    fs.mkdirSync(fixtures,{recursive:true});
    fs.writeFileSync(path.join(fixtures,`${photo}-${route.join("-")}${variant}.json`),JSON.stringify(rows,null,2));
  }
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>harness.close());
