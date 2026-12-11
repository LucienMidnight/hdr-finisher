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
const digest = body => createHash("sha256").update(body).digest("hex");
const fixtures = path.resolve("output/deep-clean-export");

(async () => {
  fs.mkdirSync(fixtures,{recursive:true});
  const root = fs.mkdtempSync(path.join(fixtures, "run-"));
  const source = reusePhoto(reusePhoto.source(photo), path.join(root, photo));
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
      let start=performance.now();
      const exported=await api(base+"/export",{...settings,output_path:file,path_grant:destination.grant});
      const row={photo,renderer,export_seconds:(performance.now()-start)/1000,exported,
        export_memory:await page.evaluate(()=>window.deepCleanMemory)};
      rows.push(row); console.log(JSON.stringify(row));
      assert.ok(exported.accepted,JSON.stringify(exported));
      assert.equal(exported.renderer,renderer,JSON.stringify(exported));
      assert.ok(row.export_memory.peak <= 4_400_000_000 || process.platform !== "darwin", "Export memory ceiling");
      if(process.argv.includes("--export-only")) continue;
      await page.evaluate(()=>{window.deepCleanMemory={peak:0,last:0,samples:0};});
      start=performance.now();
      const proof=await api(base+"/proof/artifact",{...settings,full_size:!reduced,long_edge:1200,force:true});
      row.proof_seconds=(performance.now()-start)/1000; row.proof=proof;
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
        if(!line.includes('"event":"export_timing"')&&!line.includes("gpu_delivery_rendered"))continue;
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
    fs.writeFileSync(path.join(fixtures,`${photo}-${route.join("-")}${reduced?"-reduced":""}.json`),JSON.stringify(rows,null,2));
  }
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>harness.close());
