const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),folder=fs.mkdtempSync(path.join(root,'output','compare-'));
execFileSync(require('../tools/lib/platform.cjs').pythonExecutable(),['-c',"from PIL import Image; from pathlib import Path; import sys; im=Image.open(sys.argv[1]).resize((3000,2000)); [im.save(Path(sys.argv[2])/n) for n in ['a.png','b.png','c.png']]",path.join(root,'tests','fixtures','sdr_gradient.png'),folder]);
(async()=>{const browser=await chromium.launch({headless:true});try{
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 // The disposable PNGs are hidden by the default RAW filter.
 await page.addInitScript(()=>localStorage.setItem('hdr-finisher:library-show-all-files','true'));
 await page.goto(process.env.HDR_FINISHER_URL,{waitUntil:'networkidle'});await page.evaluate(()=>activateWorkflowTab('import'));
 const host=page.locator('#library-frame'),frame=page.frameLocator('#library-frame');await host.evaluate((e,p)=>e.contentWindow.HDRLibrary.browse(p),folder);await frame.locator('.library-cell canvas[data-picture-key]').first().waitFor();
 // Compare each draw with the recipe returned for that exact source crop.
 const sources=new Map();
 page.on('response',response=>{
  if(new URL(response.url()).pathname!=='/api/library/native'||!response.ok())return;
  const path=response.request().postDataJSON().path;
  sources.set(path,response.json().catch(()=>null));
 });
 await host.evaluate(e=>{
  const w=e.contentWindow,pictures=w.HDRLibraryPictures;
  w.HDRLibraryPictures={...pictures,async show(meta,canvas,signal,current,...rest){
   const result=await pictures.show(meta,canvas,signal,current,...rest);
   if(current()&&!signal.aborted&&canvas.closest('.compare-side')){
    canvas.compareDraw={path:meta.path,key:meta.key,route:meta.route,grade:meta.grade_identity,
      edge:meta.edge,adjustments:structuredClone(meta.adjustments)};
   }
   return result;
  }};
 });
 const checkOriginals=async (names,checkPixels=false)=>{
  const panes=await frame.locator('.compare-native').evaluateAll(nodes=>nodes.map(c=>({
    draw:c.compareDraw,path:c.dataset.picturePath,visible:c.checkVisibility(),width:c.width,height:c.height
  })));
  for(const [i,name] of names.entries()){
   if(!name)continue;
   const pane=panes[i],original=path.join(folder,name),source=await sources.get(original);
   assert.ok(source?.adjustments?.sdr&&source.adjustments.hdr,'Missing native source settings for '+name);
   assert.equal(pane.path,original);
   assert.equal(pane.draw.path,original);
   assert.ok(pane.visible&&pane.width>0&&pane.height>0);
   assert.equal(pane.draw.key,source.key);
   assert.deepEqual(pane.draw.adjustments,source.adjustments);
   if(checkPixels){
    // Draw the untouched native response independently at the same position.
    // Compare colour on the compositor, including the canvas presentation.
    const stage=frame.locator('.compare-stage').nth(i),box=await stage.boundingBox();
    const capture=()=>page.screenshot({clip:{x:Math.floor(box.x+box.width/2)-100,
      y:Math.floor(box.y+box.height/2)-80,width:200,height:160}});
    const actual=await capture();
    try{
     await stage.evaluate(async(stage,meta)=>{
      const w=stage.ownerDocument.defaultView,reference=stage.querySelector('.compare-native').cloneNode(false);
      reference.classList.add('test-reference');
      stage.append(reference);
      await w.HDRLibraryPictures.show(meta,reference,new AbortController().signal,()=>true,w.HDRLibrary.getSnapshot().hdr);
      await new Promise(resolve=>w.requestAnimationFrame(()=>w.requestAnimationFrame(resolve)));
     },source);
     const expected=await capture();
     assert.ok(actual.equals(expected),name+' differs from its original native rendering');
     execFileSync(require('../tools/lib/platform.cjs').pythonExecutable(),['-c',
       'from PIL import Image; import sys,io; im=Image.open(io.BytesIO(sys.stdin.buffer.read())).convert("RGB"); assert any(lo<hi for lo,hi in im.getextrema())'],{input:actual});
    }finally{await stage.locator('.test-reference').evaluateAll(nodes=>nodes.forEach(n=>n.remove()));}
   }
  }
 };
 const snapshot=()=>host.evaluate(e=>e.contentWindow.HDRLibrary.getSnapshot());
 const nativePair=async()=>{try{
  await page.waitForFunction(()=>document.querySelector('#library-frame').contentWindow.HDRLibrary.getSnapshot().compare.sides.every(s=>s.native),null,{timeout:60000});
 }catch(error){
  console.error('Native zoom',JSON.stringify((await snapshot()).compare),await frame.locator('.compare-note').allTextContents(),errors);
  throw error;
 }};
 const checkFilmstrip=async()=>{const geometry=await host.evaluate(e=>{const d=e.contentDocument,f=d.querySelector('#filmstrip'),r=f.getBoundingClientRect();return {height:f.clientHeight,content:d.querySelector('#film-space').offsetHeight,bottom:r.bottom,footer:d.querySelector('.library-footer').getBoundingClientRect().top};});assert.ok(geometry.height>=geometry.content,`Filmstrip clipped: ${JSON.stringify(geometry)}`);assert.ok(geometry.bottom<=geometry.footer,'Filmstrip falls below footer');};
 const wheelZoom=async(stage,picture)=>{
  const read=()=>snapshot().then(s=>({zoom:s.zoom,scale:s.zoomScale})),width=()=>frame.locator(picture).evaluate(e=>e.getBoundingClientRect().width);
  const box=await frame.locator(stage).boundingBox();await page.mouse.move(box.x+box.width*.35,box.y+box.height*.4);
  const before=await read(),beforeWidth=await width();let after=before;
  for(let i=0;i<20&&!(after.zoom&&(!before.zoom||after.scale>before.scale));i++){await page.mouse.wheel(0,-400);await page.waitForTimeout(150);after=await read();}
  assert.ok(after.zoom&&(!before.zoom||after.scale>before.scale),`Wheel up must zoom in: ${JSON.stringify({before,after})}`);
  assert.ok(await width()>beforeWidth,'Wheel zoom must enlarge the actual picture');
  for(let i=0;i<8&&after.zoom;i++){await page.mouse.wheel(0,3000);await page.waitForTimeout(150);after=await read();}
  assert.equal(after.zoom,false,'Wheel down must return to the whole photo');
 };
 await frame.locator('#library-grid').focus();await page.keyboard.press('[');await page.waitForFunction(()=>document.querySelector('#library-frame').contentWindow.HDRLibrary.getSnapshot().compare.enabled);
 let s=await snapshot();assert.equal(path.basename(s.compare.left),'a.png');assert.equal(path.basename(s.selected),'b.png');assert.deepEqual(s.selection,[s.selected]);
 await frame.locator('.compare-fit[data-picture-path]').nth(1).waitFor();await checkFilmstrip();
 const filmWidths=[];
 for(const size of [140,360]){await frame.locator('#thumbnail-size').evaluate((e,size)=>{e.value=size;e.dispatchEvent(new Event('input',{bubbles:true}));},size);filmWidths.push(await frame.locator('#filmstrip .library-cell').first().evaluate(e=>e.getBoundingClientRect().width));await checkFilmstrip();}
 assert.ok(filmWidths[1]>filmWidths[0],'Thumbnail slider must resize filmstrip images');
 await frame.locator('#thumbnail-size').evaluate(e=>{e.value=190;e.dispatchEvent(new Event('input',{bubbles:true}));});
 const fitWidth=await frame.locator('.compare-fit').nth(1).evaluate(e=>e.getBoundingClientRect().width);
 await frame.locator('#zoom-button').click();await nativePair();
 assert.ok(await frame.locator('.compare-fit').nth(1).evaluate((e,w)=>e.getBoundingClientRect().width>w,fitWidth),'Compare 100% must enlarge the actual picture');
 await frame.locator('.compare-native').nth(1).waitFor({state:'visible'});
 await checkOriginals(['a.png','b.png'],true);
 await frame.locator('#zoom-button').click();assert.equal((await snapshot()).zoom,false);
 await frame.locator('#filmstrip').focus();await page.keyboard.press('z');await nativePair();
 const area=await frame.locator('.compare-stage').nth(1).boundingBox();await page.mouse.move(area.x+area.width/2,area.y+area.height/2);await page.mouse.down();await page.mouse.move(area.x+area.width/2-100,area.y+area.height/2-50,{steps:6});await page.mouse.up();
 await nativePair();await checkOriginals(['a.png','b.png']);
 s=await snapshot();assert.ok(s.zoomCenter[0]>.5);const center=s.zoomCenter;
 await page.keyboard.press('ArrowRight');await page.waitForFunction(()=>document.querySelector('#library-frame').contentWindow.HDRLibrary.getSnapshot().selected.endsWith('c.png'));s=await snapshot();assert.equal(path.basename(s.compare.left),'a.png');assert.deepEqual(s.zoomCenter,center);
 await page.keyboard.press('4');await page.waitForFunction(()=>document.querySelector('#library-frame').contentWindow.HDRLibrary.getSnapshot().marks?.rating===4);await page.keyboard.press('Control+z');await page.waitForFunction(()=>document.querySelector('#library-frame').contentWindow.HDRLibrary.getSnapshot().marks?.rating===0);
 await frame.locator('#compare-button').click();assert.equal(await frame.locator('[data-compare-state=compare-enabled]').textContent(),'Enabled');for(const layout of ['top','split','side']){await frame.locator('#compare-layout').selectOption(layout);await page.waitForFunction(layout=>document.querySelector('#library-frame').contentWindow.HDRLibrary.getSnapshot().compare.layout===layout,layout);}
 await frame.locator('#compare-names').uncheck();await frame.locator('.compare-caption').first().waitFor({state:'hidden'});await frame.locator('#compare-names').check();await frame.locator('.compare-caption').first().waitFor({state:'visible'});assert.equal(await frame.locator('[data-compare-state=compare-names]').textContent(),'Enabled');await checkFilmstrip();await frame.locator('#compare-enabled').uncheck();await page.waitForFunction(()=>!document.querySelector('#library-frame').contentWindow.HDRLibrary.getSnapshot().compare.enabled);await checkFilmstrip();await frame.locator('#compare-button').click();await frame.locator('#single-picture[data-picture-path]').waitFor();await wheelZoom('#single-stage','#single-picture');await frame.locator('#compare-button').click();assert.equal(await frame.locator('[data-compare-state=compare-enabled]').textContent(),'Disabled');await frame.locator('#compare-enabled').check();await page.waitForFunction(()=>document.querySelector('#library-frame').contentWindow.HDRLibrary.getSnapshot().compare.enabled);await checkFilmstrip();
 await frame.locator('#compare-button').click();await wheelZoom('.compare-stage >> nth=1','.compare-fit >> nth=1');
 await frame.locator('#hdr-button').click();assert.ok((await snapshot()).hdr);
 await frame.locator('.compare-stage').nth(1).dblclick();assert.equal(await page.locator('#app-dialog[open]').count(),0);

 // Create two real virtual items and compare their independent identities.
 await host.evaluate(async(e,{folder,photo})=>{const w=e.contentWindow;for(let i=0;i<2;i++){const r=await w.fetch('/api/library/virtual-copies',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'create',paths:[photo],start:'clean'})});if(!r.ok)throw new Error(await r.text());}await w.HDRLibrary.browse(folder);},{folder,photo:path.join(folder,'b.png')});
 await frame.locator('.library-cell[data-path*="|copy|"]').first().waitFor();await frame.locator('.library-cell[data-path*="|copy|"]').first().click();await page.keyboard.press('[');
 await page.waitForFunction(()=>{const c=document.querySelector('#library-frame').contentWindow.HDRLibrary.getSnapshot().compare;return c.left?.includes('|copy|')&&c.right?.includes('|copy|')&&c.left!==c.right;});
 // Confirm the saved exposure on the actual screen preview beside native detail.
 const editedPath=path.join(folder,'a.png');await page.evaluate(async photo=>openDesktopSelection({kind:'source',...await desktop.grantSourcePath(photo)}),editedPath);
 await page.waitForFunction(()=>!state.importInProgress&&!state.gradeOpen&&HDRGradeSaving.ready());await page.locator('.top-actions #grade-autosave').click();
 await page.evaluate(async()=>{const a=structuredClone(state.adjustments);a.hdr.exposure=1;await queueEditCommand('set_global_adjustments',{adjustments:a});});await page.waitForFunction(()=>state.documentDirty);assert.equal(await page.evaluate(()=>HDRGradeSaving.save({waitForDisk:true})),true);
 await page.evaluate(()=>activateWorkflowTab('import'));await host.evaluate((e,p)=>e.contentWindow.HDRLibrary.browse(p),folder);
 const grade=JSON.parse(fs.readFileSync(editedPath+'.hdrf','utf8')).grade;
 assert.equal(grade.global_adjustments.hdr.exposure,1);
 await frame.locator('#grid-view').click();
 const cell=frame.locator('#grid-space .library-cell[data-path$="a.png"]');
 await cell.locator('canvas[data-picture-key]').first().waitFor({state:'attached',timeout:60000});
 await cell.click({timeout:60000});await page.keyboard.press('[');
 await page.waitForFunction(p=>document.querySelector('#library-frame').contentWindow.HDRLibrary.getSnapshot().compare.left===p,editedPath);
 if((await snapshot()).zoom)await page.keyboard.press('z');await page.keyboard.press('z');
 try{await page.waitForFunction(p=>{
   const d=document.querySelector('#library-frame').contentDocument;
   const left=d.querySelector('[data-side="left"] .compare-fit'),draw=left?.compareDraw;
   return left?.dataset.picturePath===p&&left.checkVisibility()&&draw?.path===p&&draw.grade
     &&draw.key===left.dataset.pictureKey&&draw.edge===2560&&draw.adjustments?.hdr?.exposure===1
     &&d.querySelector('[data-side="right"] .compare-native')?.checkVisibility();
 },editedPath,{timeout:60000});}catch(error){
   console.error('Saved comparison',JSON.stringify((await snapshot()).compare),
    await frame.locator('.compare-note').allTextContents(),await frame.locator('.compare-fit').evaluateAll(nodes=>nodes.map(c=>({
      path:c.dataset.picturePath,key:c.dataset.pictureKey,route:c.compareDraw?.route,grade:c.compareDraw?.grade,
      exposure:c.compareDraw?.adjustments?.hdr?.exposure,edge:c.compareDraw?.edge}))));
   throw error;
 }
 assert.equal((await snapshot()).compare.sides[0].native,false);
 assert.match(await frame.locator('.compare-note').first().textContent(),/Screen preview enlarged.*Check detail in Grade/);
 await checkOriginals([null,'b.png']);
 assert.deepEqual(errors,[]);console.log('PASS: compare pins, Single and Compare wheel zoom, right-only marks/Undo, locked native pan, layouts, captions, HDR, independent virtual copies and mixed edited/native zoom.');
}finally{await browser.close();fs.rmSync(folder,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
