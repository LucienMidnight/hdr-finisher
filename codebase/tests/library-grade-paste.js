/* Real Library clipboard/dialog/Undo using disposable photos and profile. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'output', 'library-grade-paste');
fs.mkdirSync(output, {recursive:true});
const review = path.join(root,'output','review','paste-grade-redesign');
fs.mkdirSync(review,{recursive:true});
const folder = fs.mkdtempSync(path.join(output, 'photos-'));
const photos = ['copied.png','target.png','other.png'].map(name => path.join(folder,name));
for (const photo of photos) fs.copyFileSync(path.join(root,'tests','fixtures','library_photo.png'),photo);
const originals = photos.map(photo => fs.readFileSync(photo));
(async () => {
  const browser = await chromium.launch({headless:true,channel:'msedge'});
  try {
    const page = await browser.newPage(), errors=[];
    page.on('pageerror', error=>{errors.push(error.message);console.error('Page error:',error.message);}); page.setDefaultTimeout(30000);
    await page.addInitScript(() => localStorage.setItem("hdr-finisher:library-show-all-files", "true"));
    if(process.env.HDR_W2_BEFORE==='1')for(const name of ['grade-paste.js','photo-library.js']) {
      const body=require('node:child_process').execFileSync('git',['show','97078dba:codebase/frontend/'+name],{cwd:root,encoding:'utf8'});
      await page.route('**/'+name+'*',route=>route.fulfill({body,contentType:'application/javascript'}));
    }
    await page.goto(process.env.HDR_FINISHER_URL,{waitUntil:'networkidle'});
    const api = (route, body) => page.evaluate(async ({route,body}) => {
      const response=await fetch('/api/library/'+route,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      const result=await response.json(); if(!response.ok)throw Error(JSON.stringify(result)); return result;
    },{route,body});
    const written = async photo => {
      await page.waitForFunction(async photo => { const result=await fetch('/api/library/settings-status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({paths:[photo]})}).then(r=>r.json());return result.photos[0]?.storage==='sidecar';},photo);
    };
    const savedWhen=async (photo,predicate)=>{
      const deadline=Date.now()+30000;
      while(Date.now()<deadline){try{const saved=JSON.parse(fs.readFileSync(photo+'.hdrf','utf8'));if(predicate(saved))return saved;}catch{}await page.waitForTimeout(75);}
      throw Error('Settings writer did not reach expected saved contents: '+photo);
    };
    const open=photo=>page.evaluate(async photo=>{await openDesktopSelection({kind:'source',...await desktop.grantSourcePath(photo)});},photo);
    const edit=exposure=>page.evaluate(async exposure=>{const adjustments=structuredClone(state.adjustments);adjustments.hdr.exposure=exposure;await queueEditCommand('set_global_adjustments',{adjustments});await HDRGradeSaving.save();},exposure);
    await open(photos[0]);await page.waitForFunction(()=>HDRGradeSaving.ready());
    await edit(.75);await written(photos[0]);
    // Saved targets have a visible previous grade, so stale drawings are detectable.
    for(const photo of photos.slice(1)){await open(photo);await edit(.25);await written(photo);}
    await page.evaluate(()=>activateWorkflowTab('import'));
    const iframe=page.locator('#library-frame'), frame=page.frameLocator('#library-frame');
    await iframe.evaluate((el,folder)=>el.contentWindow.HDRLibrary.browse(folder),folder);
    const cell=key=>frame.locator('.library-cell').filter({has:frame.locator('.name').filter({hasText:key})});
    const physical=name=>cell(new RegExp('^'+name.replace('.','[.]')+'$'));
    await iframe.evaluate(el => {
      const w=el.contentWindow, d=w.document;
      w.__pasteFeedback=[];
      w.__pastePublications=0;
      new w.MutationObserver(records=>{
        for(const record of records)for(const node of record.addedNodes)
          if(node.textContent.startsWith('Pasted grade onto '))w.__pastePublications++;
      }).observe(d.querySelector('#library-status'),{childList:true,subtree:true});
      d.addEventListener('click',event=>{
        if(!event.target.closest('.grade-paste-dialog .button-primary'))return;
        const start=w.performance.now(), row={confirmedAt:start};w.__pasteFeedback.push(row);
        const check=()=>{
          const cells=[...d.querySelectorAll('.library-cell[aria-selected="true"]')];
          const hidden=cells.length&&cells.every(c=>![...c.querySelectorAll('canvas[data-picture-key]')].some(n=>!n.hidden&&w.getComputedStyle(n).visibility!=='hidden'));
          if(hidden&&row.oldPixelsHiddenMs===undefined)row.oldPixelsHiddenMs=w.performance.now()-start;
          if(hidden&&d.body.textContent.includes('Preparing adjustments'))row.feedbackMs=w.performance.now()-start;
          else if(w.performance.now()-start<1500)w.requestAnimationFrame(check);
        };w.requestAnimationFrame(check);
      },true);
    });
    await physical('target.png').waitFor();
    await physical('target.png').click({button:'right'});
    await frame.getByRole('menuitem',{name:/^Create virtual copy/}).click();
    const create=frame.getByRole('dialog',{name:'Create Virtual Copy of target.png',exact:true});
    await create.locator('select').selectOption('current');await create.locator('input').fill('Paste target');
    await create.getByRole('button',{name:'Create copy',exact:true}).click();
    const copyCell=cell('target.png · Paste target');await copyCell.waitFor();await written(photos[1]);
    const copy=(await savedWhen(photos[1],saved=>saved.virtual_copies?.some(copy=>copy.name==='Paste target'))).virtual_copies.find(copy=>copy.name==='Paste target');
    const copyPath=photos[1]+'|copy|'+copy.photo_id, targets=[photos[1],photos[2],copyPath];
    await physical('copied.png').click();await frame.locator('#library-grid').press(`${process.platform === "darwin" ? "Meta" : "Control"}+c`);
    await page.waitForFunction(async()=>{const result=await fetch('/api/library/grade-copy').then(response=>response.json());return result.name==='copied.png';});
    // Text shortcuts remain native; a paste into a text control cannot open a grade dialog.
    const text=frame.locator('#library-tag-input');await text.fill('normal text');await text.selectText();
    await text.press(`${process.platform === "darwin" ? "Meta" : "Control"}+c`);await text.press('ArrowRight');await text.press(`${process.platform === "darwin" ? "Meta" : "Control"}+v`);
    assert.equal(await text.inputValue(),'normal textnormal text');
    assert.equal(await frame.locator('dialog[open]').count(),0);
    const firstCheck = page.waitForResponse(response => response.url().endsWith('/api/library/grade-paste') && JSON.parse(response.request().postData()).preview);
    await physical('target.png').click();await frame.locator('#library-grid').press(`${process.platform === "darwin" ? "Meta" : "Control"}+v`);
    const dialog=frame.getByRole('dialog',{name:'Paste Grade From copied.png',exact:true});await dialog.waitFor();
    await firstCheck.then(async response => {
      const checked = await response.json();
      assert.equal(checked.count, 1); assert.equal(checked.unchecked, 0);
    });
    await dialog.locator('.button-primary:enabled').waitFor();
    await dialog.screenshot({path:path.join(review,'normal.png')});
    async function capture(name) {
      const opened = await dialog.locator('details[open]').evaluateAll(nodes => { const ids=nodes.map(n=>n.dataset.group); for(const n of nodes)n.open=false; return ids; });
      await dialog.locator('.grade-paste-choices').evaluate(el => { el.scrollTop=0; });
      await frame.locator('.grade-paste-dialog[open]:not([data-preview-state="checking"])').waitFor();
      await dialog.screenshot({path:path.join(review,name)});
      await dialog.locator('details').evaluateAll((nodes,ids)=>{for(const n of nodes)if(ids.includes(n.dataset.group))n.open=true;},opened);
    }
    const choose=dialog.getByRole('button',{name:'Choose what to paste',exact:true});
    assert.equal(await choose.getAttribute('aria-expanded'),'false');await choose.click();
    await dialog.getByRole('button',{name:'Separately',exact:true}).click();
    for (const button of await dialog.getByRole('button',{name:'None',exact:true}).all()) await button.click();
    const exposure=dialog.locator('input[data-setting="global_adjustments.hdr.exposure"]');
    await exposure.evaluate(el=>el.closest('details').open=true);await exposure.check();
    assert.equal(await dialog.locator('details[data-group="sdr-tone"]').evaluate(el=>el.open),false);
    await dialog.locator('.button-primary:enabled').waitFor();
    await dialog.locator('.grade-paste-lane-headers').evaluate(el=>el.scrollIntoView({block:'start'}));
    await capture('normal.png');
    const hdrMaster=dialog.getByRole('checkbox',{name:'HDR side',exact:true});
    await hdrMaster.uncheck();
    assert.equal(await exposure.isDisabled(),true);
    assert.equal(await dialog.locator('input[data-setting="denoise.enabled"]').isDisabled(),false);
    await capture('hdr-off.png');
    await hdrMaster.check();
    await dialog.getByRole('button',{name:'Same on both sides',exact:true}).click();
    await capture('linked.png');
    await dialog.getByRole('button',{name:'Separately',exact:true}).click();
    // Restore the selective HDR-only choice after the linked review.
    const sdrExposure=dialog.locator('input[data-setting="global_adjustments.sdr.exposure"]');
    await sdrExposure.evaluate(el=>el.closest('details').open=true); await sdrExposure.uncheck();
    const originalSize=await page.evaluate(()=>({width:innerWidth,height:innerHeight}));
    for(const size of [{width:1100,height:720},{width:1408,height:794}]) {
      await browser.newPage({viewport:size});
      for (const linked of [true,false]) {
        await dialog.getByRole('button',{name:linked?'Same on both sides':'Separately',exact:true}).click();
        const bounds=await dialog.boundingBox(); assert.ok(bounds.width<=size.width-80 && bounds.height<=size.height-80);
        assert.equal(await dialog.locator('details[data-group^="sdr-"]:visible').count(),linked?0:12);
        assert.equal(await dialog.locator('details[data-group="sdr-bloom"]:visible').count(),linked?0:1);
        const name=`${size.width}x${size.height}-${linked?'linked':'separate'}`;
        await capture(name+'.png');
        await page.screenshot({path:path.join(review,name+'-window.png')});
        const before=await dialog.locator('.app-dialog-actions').boundingBox();
        await dialog.locator('.grade-paste-choices').evaluate(el=>{el.scrollTop=el.scrollHeight;});
        assert.deepEqual(await dialog.locator('.app-dialog-actions').boundingBox(),before);
        await page.screenshot({path:path.join(review,name+'-modules-window.png')});
      }
    }
    await browser.newPage({viewport:originalSize});
    await sdrExposure.evaluate(el=>el.closest('details').open=true); await sdrExposure.uncheck();
    await dialog.locator('.button-primary:enabled').waitFor();
    const firstPaste=page.waitForResponse(response=>response.url().endsWith('/api/library/grade-paste')&&!JSON.parse(response.request().postData()).preview);
    // Hold one genuine preparation request long enough to capture the progress box.
    let releasePreparation;
    const preparationGate=new Promise(resolve=>{releasePreparation=resolve;});
    await page.route('**/api/library/grade-prepare',async route=>{await preparationGate;await route.continue();},{times:1});
    await dialog.getByRole('button',{name:'Paste grade',exact:true}).click();
    try {
      const preparing=frame.getByRole('dialog',{name:'Preparing photos for paste',exact:true});
      await preparing.waitFor();
      await preparing.screenshot({path:path.join(review,'preparing.png')});
    } finally { releasePreparation(); }
assert.equal((await firstPaste).status(),200);await written(photos[1]);
    await frame.locator('#library-grid').press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+v`);
    await dialog.waitFor();
    await dialog.locator('.button-primary:disabled').waitFor();
    await frame.locator('dialog[data-preview-state="matching"]').waitFor();
    assert.equal(await dialog.locator('.button-primary').isDisabled(),true);
    await dialog.screenshot({path:path.join(review,'no-change.png')});
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
    // Undo the single confirmation before the bulk transaction.
    const firstUndo=page.waitForResponse(response=>response.url().endsWith('/api/library/undo'));
    await frame.locator('#library-grid').press(`${process.platform === "darwin" ? "Meta" : "Control"}+z`);assert.equal((await firstUndo).status(),200);await written(photos[1]);
    const describe=await api('grade-copy');
    assert.deepEqual(describe.selection.settings,['global_adjustments.hdr.exposure']);
    if (process.env.HDR_L3_DIALOG_ONLY === '1') {
      const feedback=await iframe.evaluate(el=>el.contentWindow.__pasteFeedback);
      assert.ok(feedback.length && feedback.every(row=>row.feedbackMs<=100),JSON.stringify(feedback));
      console.log(JSON.stringify({checks:'linked/separate layouts at 1100x720 and 1408x794, independent disclosures, fixed actions, selective paste, remembered choices, immediate pending feedback, no-change preview, Undo',screenshots:review,feedback}));
      return;
    }
    const scene=target=>iframe.evaluate((el,target)=>el.contentWindow.HDRLibraryScenes.load(target,640),target);
    const drawn=async keys=>page.waitForFunction(keys=>{
      const doc=document.querySelector('#library-frame').contentDocument;
      return Object.entries(keys).every(([path,key])=>[...doc.querySelectorAll('#grid-space .library-cell')]
        .some(cell=>cell.dataset.path===path&&[...cell.querySelectorAll('canvas[data-picture-key]')]
          .some(canvas=>!canvas.hidden&&canvas.dataset.pictureKey===key)));
    },keys,{timeout:60000});
    const oldScenes={},oldKeys={};
    for(const target of targets){oldScenes[target]=await scene(target);oldKeys[target]=oldScenes[target].key;}
    await drawn(oldKeys);
    await physical('target.png').click();await physical('other.png').click({modifiers:[process.platform === 'darwin' ? 'Meta' : 'Control']});await copyCell.click({modifiers:[process.platform === 'darwin' ? 'Meta' : 'Control']});
    assert.equal((await iframe.evaluate(el=>el.contentWindow.HDRLibraryCommands.selection())).length,3);
    await frame.locator('#library-grid').press(`${process.platform === "darwin" ? "Meta" : "Control"}+Shift+v`);await dialog.waitFor();
    assert.equal(await choose.getAttribute('aria-expanded'),'true');
    await exposure.evaluate(el=>el.closest('details').open=true);assert.equal(await exposure.isChecked(),true);
    assert.equal(await dialog.locator('input[data-setting="global_adjustments.sdr.exposure"]').isChecked(),false);
    // The open photo is a target; its reload must not flash the Grade page.
    await page.evaluate(()=>{window.__pages=[];addEventListener('hdrfinisher:workflowchange',event=>window.__pages.push(event.detail.workflow));});
    const pasted=page.waitForResponse(response=>response.url().endsWith('/api/library/grade-paste')&&!JSON.parse(response.request().postData()).preview);
    const publications=await iframe.evaluate(el=>el.contentWindow.__pastePublications);
    await dialog.getByRole('button',{name:'Paste onto 3 photos',exact:true}).click();
    const result=await (await pasted).json();assert.equal(result.count,3);assert.equal(result.undo_available,true);
    await page.waitForFunction(before=>document.querySelector('#library-frame').contentWindow.__pastePublications>before,publications);
    const pastedKeys={};
    for(const target of targets){
      const picture=await scene(target);
      assert.equal(picture.source_key,oldScenes[target].source_key,'Paste reuses the developed scene');
      assert.equal(picture.adjustments.hdr.exposure,.75);
      assert.notEqual(picture.key,oldKeys[target]);pastedKeys[target]=picture.key;
    }
    await drawn(pastedKeys);

    await savedWhen(photos[1],saved=>saved.grade.global_adjustments.hdr.exposure===.75&&saved.virtual_copies?.find(copy=>copy.name==='Paste target')?.grade.global_adjustments.hdr.exposure===.75);
    await savedWhen(photos[2],saved=>saved.grade.global_adjustments.hdr.exposure===.75);
    assert.deepEqual(await page.evaluate(()=>window.__pages.filter(page=>page!=='import')),[],'paste stays on the Library');
    let saved=JSON.parse(fs.readFileSync(photos[1]+'.hdrf','utf8'));assert.equal(saved.grade.global_adjustments.hdr.exposure,.75);assert.equal(saved.virtual_copies.find(copy=>copy.name==='Paste target').grade.global_adjustments.hdr.exposure,.75);
    assert.equal(JSON.parse(fs.readFileSync(photos[2]+'.hdrf','utf8')).grade.global_adjustments.hdr.exposure,.75);
    const undo=page.waitForResponse(response=>response.url().endsWith('/api/library/undo'));
    await frame.locator('#library-grid').press(`${process.platform === "darwin" ? "Meta" : "Control"}+z`);const restored=await(await undo).json();assert.equal(restored.grade_changed,true);
    await savedWhen(photos[1],saved=>saved.grade.global_adjustments.hdr.exposure===.25&&saved.virtual_copies?.find(copy=>copy.name==='Paste target')?.grade.global_adjustments.hdr.exposure===.25);
    await savedWhen(photos[2],saved=>saved.grade.global_adjustments.hdr.exposure===.25);
    for(const target of targets){const picture=await scene(target);assert.equal(picture.key,oldKeys[target]);assert.equal(picture.source_key,oldScenes[target].source_key);assert.equal(picture.adjustments.hdr.exposure,.25);}
    await drawn(oldKeys);
    saved=JSON.parse(fs.readFileSync(photos[1]+'.hdrf','utf8'));assert.equal(saved.grade.global_adjustments.hdr.exposure,.25);assert.equal(saved.virtual_copies.find(copy=>copy.name==='Paste target').grade.global_adjustments.hdr.exposure,.25);
    for(let i=0;i<photos.length;i++)assert.deepEqual(fs.readFileSync(photos[i]),originals[i]);
    const feedback=await iframe.evaluate(el=>el.contentWindow.__pasteFeedback);
    fs.writeFileSync(path.join(output,process.env.HDR_W2_BEFORE==='1'?'before.json':'after.json'),JSON.stringify({feedback,load:require('node:os').loadavg(),machine:'MacBook Neo A18 Pro / 8 GB'},null,2));
    if(process.env.HDR_W2_BEFORE!=='1')assert.ok(feedback.filter(r=>r.feedbackMs!==undefined).length>=2&&feedback.every(r=>r.feedbackMs<=100),'confirmed paste hides old pixels with progress within 100 ms: '+JSON.stringify(feedback));
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({checks:'native text clipboard, single confirmation, expandable picker, remembered HDR exposure only, three targets including virtual copy, live redraw reuses stored scenes, single Undo restores saved grades and drawings',screenshots:output}));
  }finally{try { await browser.close(); } finally { fs.rmSync(folder,{recursive:true,force:true}); }}
})().catch(error=>{console.error(error);process.exitCode=1;});
