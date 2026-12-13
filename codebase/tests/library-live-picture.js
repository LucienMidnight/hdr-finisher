const cnOnly=process.argv.includes('--cn-only');
if(!cnOnly && process.platform!=='win32'){console.log('Skipped: PC-only personal-library / very-large-file check (see docs/technical/test-photos.md).');process.exit(0);}
const reusePhoto=require('./helpers/reuse-test-photo.cjs');
/* Compare live finished pixels with Grade's numerical renderer before any file codec. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),folder=path.join(root,'output/library-live-picture',String(Date.now()));
fs.mkdirSync(folder,{recursive:true});
const photos=[];
function preparePictures(){
if(cnOnly){
 const python=require('../tools/lib/platform.cjs').pythonExecutable();
 const fixture=path.join(folder,'off.tiff');
 execFileSync(python,[path.join(__dirname,'helpers/gpu_delivery_fixture.py'),'make',fixture,'denoise-cn'],
   {cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'backend')}});
 for(const variant of ['off','on','omitted','zero']){
  const file=path.join(folder,variant+'.tiff');
  if(file!==fixture)fs.copyFileSync(fixture,file);
  photos.push(file);
 }
 execFileSync(python,['-c',`
import sys,json
from pathlib import Path
sys.path.insert(0,'backend')
from hdr_finisher.sessions import SessionStore
store=SessionStore()
for p in map(Path,sys.argv[1:]):
    frame=store.prepare_session(p,owns_source_path=False)
    grade=frame.edit_document().model_dump(mode='json')
    grade['denoise']['enabled']=True
    controls=grade['denoise']['controls']
    controls.update(color_splotches=0. if p.stem=='zero' else .5,grain_evenness=0.)
    if p.stem=='omitted':
        del controls['stronger_mottle_removal']
    else:
        controls['stronger_mottle_removal']=p.stem=='on'
    sidecar={'format':'HDR Finisher Photo','schema_version':1,'photo_id':p.stem,
             'marks':{},'albums':[],'grade':grade,'grade_default':frame.edit_document().model_dump(mode='json')}
    Path(str(p)+'.hdrf').write_text(json.dumps(sidecar),encoding='utf8')
`,...photos],{cwd:root});
 return;
}
const sources=[reusePhoto.source('DSC06615.ARW'),path.join(root,'tests/fixtures/sdr_gradient.png')];
photos.push(...sources.map(source=>{const p=path.join(folder,path.basename(source));return reusePhoto(source,p);}));
const edited=path.join(folder,'edited.png');fs.copyFileSync(sources[1],edited);photos.push(edited);
const stageVariants=process.argv.includes('--stages')
 ? ['exposure','geometry','local','denoise','halation','grain'].map(stage=>path.join(folder,stage+'.png')) : [];
for(const photo of stageVariants)fs.copyFileSync(sources[1],photo);
photos.push(...stageVariants);
execFileSync(require('../tools/lib/platform.cjs').pythonExecutable(),['-c',`
import sys,json
from pathlib import Path
sys.path.insert(0,'backend')
from hdr_finisher.sessions import SessionStore
from hdr_finisher.models import LocalAdjustment
p=Path(sys.argv[1]);session=SessionStore().prepare_session(p,owns_source_path=False)
a=session.edit_document().model_dump(mode='json');b=json.loads(json.dumps(a))
b['global_adjustments']['hdr']['exposure']=.6
b['global_adjustments']['sdr']['exposure']=.3
b['global_adjustments']['shared']['geometry']['rotation']=90
local=LocalAdjustment();local.hdr_grade.exposure=.25;local.sdr_grade.exposure=.15
b['local_adjustments']=[local.model_dump(mode='json')]
b['denoise']['enabled']=True
# Permanent saved Film Look fixture: no dependence on an owner's sidecar edits.
for lane in ('hdr','sdr'):
 b['global_adjustments'][lane]['film_look'].update(film_stock='kodak_portra_400',grain_amount=24,grain_size=30,halation_amount=4,halation_enabled=True,grain_enabled=True)
def sidecar(path, grade):
 path.with_name(path.name+'.hdrf').write_text(json.dumps({'format':'HDR Finisher Photo','schema_version':1,'photo_id':path.stem,'marks':{},'albums':[],'grade':grade,'grade_default':a}),encoding='utf8')
sidecar(p,b)
steps=('exposure','geometry','local','denoise','halation','grain')
for variant in map(Path,sys.argv[2:]):
 grade=json.loads(json.dumps(b))
 step=steps.index(variant.stem)
 if step<1: grade['global_adjustments']['shared']['geometry']=a['global_adjustments']['shared']['geometry']
 if step<2: grade['local_adjustments']=[]
 if step<3: grade['denoise']['enabled']=False
 for lane in ('hdr','sdr'):
  film=grade['global_adjustments'][lane]['film_look']
  if step<4: grade['global_adjustments'][lane]['film_look']=a['global_adjustments'][lane]['film_look']
  elif step<5: film['grain_enabled']=False
 sidecar(variant,grade)
`,edited,...stageVariants],{cwd:root});
}
(async()=>{let browser;try{
 preparePictures();
 browser=await chromium.launch();
 const page=await browser.newPage();await page.goto(process.env.HDR_FINISHER_URL);await page.evaluate(()=>activateWorkflowTab('import'));
 const result=await page.locator('#library-frame').evaluate(async(element,photos)=>{
  const w=element.contentWindow,gpu=await w.HDRLibraryPictures.initialize(),original=gpu.renderTo,rows=[];
  const captures = new Map();
  gpu.renderTo=async function(canvas,key,lane,...args){
   const expected=captures.get(canvas);
   if(!expected)return original.call(this,canvas,key,lane,...args);
   if(expected.key!==key || expected.lane!==lane)throw Error('Unexpected live picture draw');
   const result=await original.call(this,canvas,key,lane,...args);
   if(result?.rendered || result?.execution==='direct'){
    const source=this.scopeSources.get(canvas);
    if(!source || expected.pixels)throw Error('Missing or duplicate live picture surface');
    const raw=await this.analyzeScope(canvas,{width:expected.width,height:expected.height,tier:'picture',raw:true});
    if(!raw?.halves || source!==this.scopeSources.get(canvas))throw Error('Live picture surface changed during readback');
    expected.pixels=raw.halves;
   }
   return result;
  };
  const location=(await(await w.fetch('/api/library/cache-settings')).json()).location;
  for(const photo of photos){
   const meta=await w.HDRLibraryScenes.load(photo,640,undefined,10,null,{develop:true}),lanes={};
   for(const lane of ['hdr','sdr']){
    const canvas=w.document.createElement('canvas');w.document.body.append(canvas);
    const expected={key:meta.key,lane:meta.unedited_raw?'sdr':lane,width:meta.width,height:meta.height};
    captures.set(canvas,expected);
    try {
     await w.HDRLibraryPictures.show(meta,canvas,new w.AbortController().signal,()=>true,lane==='hdr');
     if(!expected.pixels || canvas.dataset.rendition!==expected.lane)throw Error('No current live pixel capture for '+photo+'/'+lane);
     const bytes=new Uint8Array(expected.pixels.buffer,expected.pixels.byteOffset,expected.pixels.byteLength);
     let binary='';for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
     lanes[lane]=w.btoa(binary);
    } finally {captures.delete(canvas);canvas.remove();}
   }
   rows.push({photo,meta,lanes});
  }
  gpu.renderTo=original;return {location,rows};
 },photos);
 if(cnOnly){
  const [off,on,omitted,zero]=result.rows;
  for(const row of result.rows)assert.ok(row.meta.denoise.enabled && !row.meta.denoise_notice);
  for(const lane of ['hdr','sdr']){
   assert.ok(on.lanes[lane]===off.lanes[lane] && omitted.lanes[lane]===on.lanes[lane],
    lane+" used the inactive mottle setting");
   assert.ok(zero.lanes[lane]!==off.lanes[lane],lane+" ignored Color Splotches");
  }
 }
 const file=path.join(folder,'pixels.json');fs.writeFileSync(file,JSON.stringify(result));
 const output=execFileSync(require('../tools/lib/platform.cjs').pythonExecutable(),[path.join(root,'tests/helpers/library_live_compare.py'),file],{cwd:root,encoding:'utf8',maxBuffer:1<<24});
 const report=JSON.parse(output.trim().split('\n').at(-1));console.log(JSON.stringify(report));
 for(const row of report)for(const check of row.checks)assert.ok(check.passed,JSON.stringify({photo:row.photo,...check}));
 // Optional real-photo extension; the saved synthetic Film Look fixture above always runs.
 if(process.env.HDR_FINISHER_FILM_PHOTOS)await require('./helpers/library-film-look')({page,folder});
}finally{
 try{await browser?.close();}
 finally{reusePhoto.cleanup();fs.rmSync(folder,{recursive:true,force:true});}
}})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>reusePhoto.cleanup());
