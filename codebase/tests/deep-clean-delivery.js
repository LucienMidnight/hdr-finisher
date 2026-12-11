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
assert.ok(!gradeParity || !reduced,"Grade native samples require native delivery.");
const digest = body => createHash("sha256").update(body).digest("hex");
const fixtures = path.resolve(process.env.HDR_DEEP_CLEAN_RESULTS || "output/deep-clean-export");
const flagValue = name => process.argv.find(arg => arg.startsWith(name+"="))?.slice(name.length+1);
const reference = flagValue("--save-reference");
const compareTo = flagValue("--compare-reference");
const expectedHash = flagValue("--sha256");
const baselineRenderer = flagValue("--baseline-renderer");
const variant = reduced ? "-reduced" : gradeParity ? "-grade" : "";
const referenceFile = (folder,renderer) => path.resolve(folder, `${photo}-${renderer}${variant}.jpg`);

async function gradeSamples(page, root, session, edit) {
  await page.waitForFunction(() => state.gpuPreview?.available, null, {timeout:30000});
  const samples = await page.evaluate(async ({id,width,height,c}) => {
    const renderer=state.gpuPreview,device=renderer.device;
    const controller=new AbortController();
    const picture=window.HDRHighIsoGrade.open(renderer,`/api/session/${id}/denoise-high-iso`,controller.signal,{
      width,height,cleanFringes:c.clean_fringes,strongerHaloCleanup:c.high_iso_stronger_halo_cleanup,
    });
    const weights={highIsoLuminance:c.high_iso_luminance,highIsoColor:c.high_iso_color,
      highIsoGrain:c.high_iso_grain,highIsoShadowColor:c.high_iso_shadow_color};
    const boxes=[[0,0],[400,416],[Math.floor(width/2),Math.floor(height/2)]];
    const records=[];
    try {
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
  },{id:session.session_id,width:session.source.width,height:session.source.height,c:edit.document.denoise.controls});
  const metadata = samples.map(({rect,data},index)=>{
    const file=path.join(root,`grade-${index}.rgba16`);
    fs.writeFileSync(file,Buffer.from(data,"base64"));
    return {...rect,file};
  });
  const input=path.join(root,"grade.json");
  fs.writeFileSync(input,JSON.stringify({samples:metadata,adjustments:edit.document.global_adjustments}));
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
      const grade=await gradeSamples(page,root,session,edit);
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
