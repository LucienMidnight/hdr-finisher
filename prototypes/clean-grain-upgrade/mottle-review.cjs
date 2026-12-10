"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const {capture} = require("./edge-review.cjs");
const {getRows,installStockShader} = require("./phase2-parity.cjs");

// Native Grade crops chosen before the comparison, at natural exposure.
const spots = [
  ["DSC05293.ARW",8000,"chair","Foreground chair",[640,4384,240,208]],
  ["DSC05293.ARW",8000,"table","Wood table",[3120,4624,272,224]],
  ["DSC05293.ARW",8000,"seat","Booth seat",[6048,3616,256,224]],
  ["DSC00786.ARW",12800,"body","Dark camera body",[3296,320,256,224]],
  ["DSC00786.ARW",12800,"s7","Blue S and metal 7",[4864,2264,416,248]],
  ["DSC00786.ARW",12800,"redT","Red T* and surround",[5320,200,512,512]],
  ["DSC00512.ARW",6400,"logo","Red ROG logo",[2336,1872,248,192]],
];
const controls = [
  ["DSC05622.ARW",10000,"skin","Cheek",[3920,1576,320,240]],
  ["DSC04375.ARW",100,"clean","ISO 100",[3200,2200,320,240]],
  ["DSCF6495.RAF",3200,"xtrans","X-Trans dark area",[1600,1200,512,384]],
];
const timingVariants = [["current","Current Clean Grain",0,false],["s","S · Broad Mottle",8,false]];
const variants = [timingVariants[0],["high_iso","High ISO"],timingVariants[1]];
// Registered flat material at native scale. The chair includes the entire
// shadow Steve marked in the 200% Grade capture, not just its central tile.
const shadowCrops = {
  chair: [255,4347,425,280],
  seat: [5968,3536,432,304],
  body: [3176,288,432,304],
};
function recipe(strongerMottle) {
  if (!strongerMottle) return {spots,variants,timingVariants};
  const pair = [timingVariants[0],["aw","AW · Protected wide average",9,false],["cn","CN · Two-scale chroma NLM",10,false]];
  return {
    spots: [...spots,["DSC00786.ARW",12800,"body-wide","Dark camera body · wider shadow",[3008,192,640,384]]],
    variants: [pair[0],["high_iso","High ISO"],...pair.slice(1)], timingVariants:pair,
  };
}

async function run({page,output,only,python,openPhoto,ready,frame,expectedClean,strongerMottle}) {
  const {spots,variants,timingVariants} = recipe(strongerMottle);
  const trials = timingVariants.slice(1);
  const lastTrial = trials.at(-1)[0];
  const parityOnly = process.argv.includes("--parity");
  const cnOnly = process.argv.includes("--cn-only");
  assert.ok(!cnOnly || strongerMottle, "--cn-only requires --clean-grain-mottle2");
  const captureVariants = cnOnly ? [trials.at(-1)] : variants;
  const receipt = file => path.join(output,file);
  const read = file => only && fs.existsSync(receipt(file))
    ? JSON.parse(fs.readFileSync(receipt(file))).filter(row=>row.name!==only) : [];
  const rows = parityOnly || cnOnly
    ? fs.existsSync(receipt("captures.json")) ? JSON.parse(fs.readFileSync(receipt("captures.json"))) : []
    : read("captures.json");
  const parity = read("parity.json");
  const failures = [];
  const save = (file, data) => fs.writeFileSync(receipt(file),JSON.stringify(data,null,2)+"\n");
  const photos = [...new Set([...spots,...controls].map(([name])=>name))];
  assert.ok(!only || photos.includes(only), `Unknown mottle photo ${only}`);
  for (const name of photos) {
    if (only && name!==only) continue;
    await openPhoto(page,name);
    const photoSpots = spots.filter(row=>row[0]===name);
    const header = page.locator('[data-group="denoise"] .group-toggle');
    if (await header.getAttribute("aria-expanded")==="false") await header.click();
    for (const [variant,,upgrade] of !parityOnly && photoSpots.length ? captureVariants : [trials.at(-1)]) {
      const highIso = variant==="high_iso";
      await page.evaluate(async ({upgrade,highIso}) => {
        setZoomMode("fit");
        if (state.denoise.enabled) await setDenoiseEnabled(false);
        window.hdrFinisherCleanGrainUpgrade = upgrade || 0;
        if (!highIso) {
          await commitDenoiseControl("amount",.60);
          await commitDenoiseControl("color_noise",.75);
        }
      },{upgrade,highIso});
      await page.locator("#denoise-method").selectOption(highIso ? "high_iso" : "clean_grain");
      await page.waitForFunction(highIso=>state.denoise.controls.method === (highIso ? "high_iso" : "clean_grain"),highIso);
      await page.evaluate(() => setDenoiseEnabled(true));
      const options = highIso ? {method:"high_iso"} : expectedClean(false,upgrade);
      if (!highIso) await page.evaluate(async upgrade => {
        if ((state.gpuPreview.denoiseSourceSelector?.controls?.cleanGrainUpgrade || 0)!==upgrade) {
          invalidatePreview(state.currentView,{markDirty:false});
          await recalculateDenoise(state.currentView,{force:true});
        }
      },upgrade);
      await ready(page,{zoom:"fit",...options});
      for (const spot of parityOnly ? [] : photoSpots) {
        const [,,id,,[x,y,w,h]]=spot;
        for (const zoom of [100,200]) {
          await frame(page,[id,zoom,x+w/2,y+h/2]);
          await ready(page,{zoom,...options});
          const row = {...await capture(page,output,spot,variant,zoom),crop:spot[4]};
          const prior = rows.findIndex(other => other.file === row.file);
          if (prior < 0) rows.push(row);
          else rows[prior] = row;
        }
        save("captures.json",rows);
      }
      if (variant!==lastTrial) continue;
      if (strongerMottle) await page.evaluate(() => state.gpuPreview.ensureCleanGrainMottlePipelines(2));
      assert.ok(await installStockShader(page), "Set HDR_FINISHER_COMPARE_CLEAN_GRAIN_REVISION="
        + (strongerMottle ? "c653e190" : "dd186525"));
      const samples = [...photoSpots,...controls.filter(row=>row[0]===name)].map(([, , id, , rect])=>{
        const shadow = strongerMottle && shadowCrops[id];
        return [id,shadow || rect,Boolean(shadow)];
      });
      // The halo line is on the lit lettering. Sample the dark inner rim
      // separately, including both speckles Steve marked at 200%.
      if (strongerMottle && name==="DSC00512.ARW") {
        samples.push(["earbud-rim",[2560,1920,96,128]],["earbud-upper-rim",[2496,1888,48,48],true]);
      }
      if (strongerMottle && name==="DSC00786.ARW") {
        samples.push(["red-lettering",[5376,240,420,280],true],["blue-lettering",[4944,2264,408,288],true]);
        samples.push(["red-seams",[5376,144,512,464],true,256]);
      }
      for (const [id,sourceRect,fullCrop,tileSpan] of samples) {
        const variants = timingVariants.map(([key,,mask,guard])=>[key,mask,guard]);
        if (tileSpan) variants.push(["cnTiled",10,false,tileSpan]);
        const checkBlend = strongerMottle && (id === "red-seams" || id === "earbud-upper-rim");
        if (checkBlend) variants.push(["currentHalf",0,false,null,.5],["cnHalf",10,false,null,.5]);
        const {images,...meta} = await getRows(page,{id,sourceRect,fullCrop,margin:strongerMottle ? 336 : 228},variants);
        assert.equal(images.current,images.previous,"Stock native RGBA16F readback differs from the frozen shader");
        const exact = Object.fromEntries(trials.map(([key])=>[key,images.current===images[key]]));
        if (id==="clean" || id==="xtrans") assert.ok(Object.values(exact).every(Boolean),`${id} control changed`);
        let seamCapture;
        if (tileSpan && !parityOnly) {
          const shot = rows.find(r => r.id==="redT" && r.zoom===100 && r.variant==="cn");
          assert.ok(shot.contentScale.every(s=>s===1), "Expected one capture pixel per native pixel");
          seamCapture = {file:receipt(shot.file),origin:shot.image.slice(0,2).map(v=>-v*shot.physicalScale)};
        }
        let shadowCapture;
        if (strongerMottle && id==="chair" && !parityOnly) {
          const shots = Object.fromEntries(["current","aw","high_iso","cn"].map(key=>
            [key,rows.find(r=>r.id===id && r.zoom===200 && r.variant===key)]));
          if (Object.values(shots).every(Boolean)) {
            for (const shot of Object.values(shots)) {
              assert.deepEqual(shot.image,shots.cn.image);
              assert.deepEqual(shot.contentScale,[2,2]);
            }
            // Keep the native and screenshot crops registered.
            const [x,y] = shots.cn.image;
            assert.deepEqual(sourceRect,[45-x,150-y,425,280]);
            shadowCapture = Object.fromEntries(Object.entries(shots).map(([key,shot])=>[key,receipt(shot.file)]));
          }
        }
        function captures(id, zoom) {
          if (parityOnly) return;
          const match = Object.fromEntries(["current","aw","high_iso","cn"].map(key=>
            [key,rows.find(row=>row.id===id && row.zoom===zoom && row.variant===key)]));
          if (!Object.values(match).every(Boolean)) return;
          for (const shot of Object.values(match)) {
            assert.deepEqual(shot.image,match.cn.image);
            assert.deepEqual(shot.contentScale,[zoom/100,zoom/100]);
          }
          return Object.fromEntries(Object.entries(match).map(([key,shot])=>[key,receipt(shot.file)]));
        }
        const redBackgroundCapture = tileSpan && captures("redT",100);
        const upperRimCapture = id==="earbud-upper-rim" && captures("logo",200);
        const directory = fs.mkdtempSync(receipt("readback-"));
        try {
          const file=path.join(directory,"meta.json");
          for (const [key,bytes] of Object.entries(images)) {
            fs.writeFileSync(path.join(directory,key+".rgba16f"),Buffer.from(bytes,"base64"));
          }
          fs.writeFileSync(file,JSON.stringify({...meta,id,name,tileSpan,seamCapture,shadowCapture,checkBlend,
            redBackgroundCapture,upperRimCapture,
            checkShadow:strongerMottle && Boolean(shadowCrops[id]),variants:trials.map(([key])=>key)}));
          const score=JSON.parse(execFileSync(python,[path.join(__dirname,"mottle_parity.py"),file],{encoding:"utf8"}));
          score.stockExact = true;
          score.trialExact = strongerMottle ? exact : exact.s;
          for (const {mean,p99} of Object.values(score.parity)) assert.ok(mean<1 && p99<3,JSON.stringify(score));
          parity.push(score);
          save("parity.json",parity);
          console.log(name,id,JSON.stringify(score));
          assert.ok(!score.qualityFailures?.length, score.qualityFailures?.join("\n"));
        } catch (error) {
          failures.push(new Error(`${name} ${id}`,{cause:error}));
          console.error(name,id,error.stderr || error.message);
        } finally { fs.rmSync(directory,{recursive:true,force:true}); }
      }
    }
  }
  console.log(`${rows.length} matched Grade captures, ${parity.length} same-input CPU/GPU samples`);
  if (failures.length) throw new AggregateError(failures,`${failures.length} mottle sample checks failed`);
}

module.exports={run,recipe};
