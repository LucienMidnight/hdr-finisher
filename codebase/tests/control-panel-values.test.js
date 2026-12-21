const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const HDRHSL=require('../frontend/hsl-engine.js');
function context(){const c=vm.createContext({HDRHSL});for(const name of ['adjustment-controls.js','range-controls.js','hsl-panel.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../frontend',name),'utf8'),c);return c;}

test('fine slider markings use the latest value once and cannot reappear after pointer leave', () => {
 const c=context(), frames=[], shellEvents={}, controlEvents={};
 let appendedTicks=0, scale;
 const output={dataset:{},textContent:'0.2'}, tag={textContent:''};
 const row={querySelector: selector => selector==='output' ? output : tag};
 const shell={dataset:{}, querySelector:()=>scale,
  addEventListener:(type,fn)=>{shellEvents[type]=fn;},
  append:(_origin,node)=>{scale=node;}};
 const slider={value:'0.2',min:'0',max:'1',dataset:{},
  closest:selector=>selector==='.range-shell'?shell:row,
  addEventListener:(type,fn)=>{controlEvents[type]=fn;}};
 Object.assign(c,{clamp:(v,lo,hi)=>Math.min(hi,Math.max(lo,v)), window:{addEventListener(){}},
  requestAnimationFrame:fn=>frames.push(fn), document:{
   body:{classList:{add(){},remove(){}}},
   createElement:()=>({style:{},setAttribute(){},querySelectorAll:()=>[],
    append(node){if(node.className.startsWith('slider-tick '))appendedTicks++;}}),
  }});
 const input=(value,text)=>{slider.value=value;controlEvents.input();output.textContent=text;};
 const nextFrame=()=>frames.splice(0).forEach(fn=>fn());
 c.installSliderMarkings(slider,shell);
 shellEvents.pointerenter({ctrlKey:true});
 appendedTicks=0;
 input('0.37','0.4');
 input('0.48','0.5');
 nextFrame();
 assert.equal(output.textContent,'0.48');
 assert.equal(appendedTicks,41);
 input('0.61','0.6');
 shellEvents.pointerleave();
 nextFrame();
 assert.equal(output.textContent,'0.6');
 assert.equal(tag.textContent,'');
 assert.equal(shell.dataset.modifier,'');
});
test('edited status ignores object key order and default roundoff but preserves real changes and array order',()=>{
 const c=context();assert.equal(vm.runInContext('valuesEqual({a:1,b:{hue:27.567096839175015}},{b:{hue:27.567096839175008},a:1})',c),true);
 assert.equal(vm.runInContext('valuesEqual({hue:27},{hue:27.01})',c),false);
 assert.equal(vm.runInContext('valuesEqual([1,2],[2,1])',c),false);
 assert.equal(vm.runInContext('valuesEqual({a:1},{a:1,b:2})',c),false);
});
test('print exposure shows small changes in signed stops',()=>{
 const c=context();for(const [v,text] of [[0,'0.00 EV'],[.14,'+0.14 EV'],[-.03,'-0.03 EV']])assert.equal(vm.runInContext(`formatControlValue('current.film_look.print_exposure',${v})`,c),text);
});
test('HSL primary directions match grading hues and wheel dragging round-trips',()=>{
 const c=context();for(const [i,rgb] of [[1,0,0],[1,1,0],[0,1,0],[0,1,1],[0,0,1],[1,0,1]].entries()){
  const lab=HDRHSL.toLab(rgb),h=HDRHSL.wrap(Math.atan2(lab[2],lab[1])*180/Math.PI);c.hue=h;
  assert(Math.abs(vm.runInContext('hslWheelAngle(hue)',c)-(210+i*60))<1e-9);
 }
 for(let h=0;h<360;h+=3){c.hue=h;assert(Math.abs(HDRHSL.delta(vm.runInContext('hslWheelHue(hslWheelAngle(hue))',c),h))<1e-9);}
});

test('a readout populated after binding accepts a typed percentage without clamping it to maximum',()=>{
 const listeners={};
 const slider={value:'0.5',min:'0',max:'1',step:'0.01',disabled:false,dispatchEvent(){}};
 const row={querySelectorAll:()=>[slider],querySelector:()=>({textContent:'Amount'})};
 const output={textContent:'',dataset:{},classList:{add(){},remove(){}},closest:()=>row,
  setAttribute(){},removeAttribute(){},focus(){},addEventListener:(name,fn)=>{listeners[name]=fn;}};
 const c=context();Object.assign(c,{state:{session:{}},clamp:(v,lo,hi)=>Math.min(hi,Math.max(lo,v)),
  document:{createRange:()=>({selectNodeContents(){}})},
  window:{getSelection:()=>({removeAllRanges(){},addRange(){}}),setTimeout(){}},
  requestAnimationFrame:fn=>fn(),Event:class{},root:{querySelectorAll:()=>[output]}});
 vm.runInContext('bindSliderReadouts(root)',c);
 output.textContent='50%';
 listeners.dblclick({preventDefault(){}});
 assert.equal(output.textContent,'50');
 output.textContent='70';listeners.keydown({key:'Enter',preventDefault(){}});
 assert.equal(slider.value,'0.7');
 output.textContent='70%';listeners.dblclick({preventDefault(){}});
 output.textContent='30';listeners.keydown({key:'Enter',preventDefault(){}});
 assert.equal(slider.value,'0.3');
});

test('a 0-200% readout takes typed percentages instead of clamping to 200%',()=>{
 const bind=(sliderValue,shown,max)=>{
  const listeners={};
  const slider={value:sliderValue,min:'0',max,step:'0.01',disabled:false,dispatchEvent(){}};
  const row={querySelectorAll:()=>[slider],querySelector:()=>({textContent:'Luminance'})};
  const output={textContent:'',dataset:{},classList:{add(){},remove(){}},closest:()=>row,
   setAttribute(){},removeAttribute(){},focus(){},addEventListener:(name,fn)=>{listeners[name]=fn;}};
  const c=context();Object.assign(c,{state:{session:{}},clamp:(v,lo,hi)=>Math.min(hi,Math.max(lo,v)),
   document:{createRange:()=>({selectNodeContents(){}})},
   window:{getSelection:()=>({removeAllRanges(){},addRange(){}}),setTimeout(){}},
   requestAnimationFrame:fn=>fn(),Event:class{},root:{querySelectorAll:()=>[output]}});
  vm.runInContext('bindSliderReadouts(root)',c);
  return (typed)=>{output.textContent=shown;listeners.dblclick({preventDefault(){}});
   output.textContent=typed;listeners.keydown({key:'Enter',preventDefault(){}});return slider.value;};
 };
 assert.equal(bind('1','100%','2')('90'),'0.9');
 assert.equal(bind('1','100%','2')('150'),'1.5');
 assert.equal(bind('0','0%','2')('90'),'0.9');
 // A slider whose value already is the percentage keeps typed numbers as-is.
 assert.equal(bind('40','40%','100')('90'),'90');
});

test('Grade readout sync updates only changed labels, including replacement controls', () => {
 const c=context(), writes=[];
 const field=(key,value)=>{
  let text=value;
  return {dataset:{valuePath:key},get textContent(){return text;},set textContent(next){text=next;writes.push([key,next]);}};
 };
 const control=(key,value)=>{
  let aria=value;
  return {getAttribute:()=>aria,setAttribute:(_name,next)=>{aria=next;writes.push([key,next]);}};
 };
 const exposure=field('exposure','0'), contrast=field('contrast','10'), typed=field('typed','15');
 typed.dataset.editing='true';
 const controls={exposure:control('exposure aria','0'),contrast:control('contrast aria',null),typed:control('typed aria','20')};
 Object.assign(c,{els:{valueOutputs:[exposure,contrast,typed]},state:{adjustments:{exposure:1,contrast:10,typed:20}},
  getValueByPath:(adjustments,key)=>adjustments[key], formatControlValue:(_key,value)=>String(value),
  syncTintPurityVisuals(){},
  document:{querySelector:selector=>controls[selector.match(/"([^"]+)"/)[1]]},
 });
 c.updateControlReadouts();
 assert.deepEqual(writes,[['exposure','1'],['exposure aria','1'],['contrast aria','10']]);
 assert.equal(typed.textContent,'15');
 writes.length=0;
 c.updateControlReadouts();
 assert.deepEqual(writes,[]);
});

test('Tone inputs update readouts and preview immediately but paint the affected highlight graph once', () => {
 const c=context(), frames=new Map(), readouts=[], previews=[], graphs=[];
 let frame=0;
 const adjustments={hdr:{exposure:0},sdr:{exposure:0}};
 const noOp=()=>{};
 Object.assign(c,{
  state:{adjustments,currentView:'hdr'},
  els:{controlRows:[],viewButtons:[],sectionBypasses:[],gradeModifiedSummary:{},curveGroupState:{},
   curveReset:{closest:()=>null},highlightCompressionGraph:{},sdrHighlightCompressionGraph:{}},
  document:{querySelector:()=>null,querySelectorAll:()=>[]},
  controlGroups:{'hdr-tone':['hdr.exposure']},defaultAdjustments:()=>({hdr:{exposure:0},sdr:{exposure:0}}),
  getValueByPath:source=>source.hdr.exposure,
  setValueByPath:(_adjustments,path,value)=>{const [lane,key]=path.split('.');adjustments[lane][key]=value;},
  syncRangeControlFromState:noOp,updateControlReadouts:()=>readouts.push(adjustments.hdr.exposure),
  syncHighlightCompressionMinimum:noOp,syncHighlightCompressionSourcePeak:noOp,syncSdrHighlightCompressionSourcePeak:noOp,
  invalidatePreview:lane=>previews.push(adjustments[lane].exposure),debouncePreview:noOp,
  requestAnimationFrame:cb=>{frames.set(++frame,cb);return frame;},
  cancelAnimationFrame:id=>frames.delete(id),
  renderHighlightCompressionControls:()=>graphs.push(['hdr',adjustments.hdr.exposure]),
  renderSdrHighlightCompressionControls:()=>graphs.push(['sdr',adjustments.sdr.exposure]),
  renderHslPanels:noOp,renderFilmGrainChroma:noOp,renderFilmStockControls:noOp,renderFilmStockDots:noOp,
  renderGeometryResetState:noOp,laneCurvesModified:()=>false,syncDesktopDocumentState:noOp,
 });
 c.commitAdjustmentValue('hdr.exposure',.1,{rangeGroup:'hdr-tone'});
 c.commitAdjustmentValue('hdr.exposure',.2,{rangeGroup:'hdr-tone'});
 assert.deepEqual(readouts,[.1,.2]);
 assert.deepEqual(previews,[.1,.2]);
 assert.deepEqual(graphs,[]);
 assert.equal(frames.size,1);
 frames.values().next().value();
 assert.deepEqual(graphs,[['hdr',.2]]);
 c.commitAdjustmentValue('hdr.exposure',.3,{rangeGroup:'hdr-tone'});
 c.flushToneControlState();
 assert.deepEqual(graphs,[['hdr',.2],['hdr',.3]]);
 assert.equal(frames.size,0);
});

test('a module slider keeps its readout, reset and lane in sync without touching unrelated panels', () => {
 const c=context();
 const noOp=()=>{};
 for (const lane of ['hdr','sdr']) {
  for (const [group,key] of [['detail','texture_amount'],['black_and_white','reds'],['bloom','amount'],['vignette','amount']]) {
   const path='current.'+group+'.'+key;
   const defaults=()=>({[lane]:{[group]:{[key]:0,other:0}}});
   const adjustments=defaults(), previews=[];
   const flags={};
   const badge=name=>({classList:{toggle:(_cls,on)=>{flags[name]=on;}}});
   const button={...badge('lane'),dataset:{kind:lane}};
   const reset={closest:()=>badge('module')};
   const output={dataset:{valuePath:path},textContent:'0'};
   const control={getAttribute:()=>control.aria,setAttribute:(_attr,text)=>{control.aria=text;}};
   const read=(source,p)=>source[lane][group][p.split('.').at(-1)];
   Object.assign(c,{
    state:{adjustments,currentView:lane},defaultAdjustments:defaults,
    els:{controlRows:[{...badge('row'),dataset:{controlPath:path}}],valueOutputs:[output,{dataset:{valuePath:'unrelated'}}],
     viewButtons:[button],bloomReset:reset,vignetteReset:reset},
    document:{querySelector:sel=>sel.startsWith('.')?badge('module'):control},
    getValueByPath:(source,p)=>{assert.equal(p,path);return read(source,p);},
    setValueByPath:(source,p,v)=>{source[lane][group][key]=v;},
    formatControlValue:(_path,value)=>String(value),syncRangeControlFromState:noOp,
    syncDesktopDocumentState:noOp,filmStockUiContext:()=>null,laneCurvesModified:()=>false,
    invalidatePreview:noOp,debouncePreview:target=>previews.push([target,read(adjustments,path)]),
   });
   c.commitAdjustmentValue(path,20);
   assert.equal(output.textContent,'20');
   assert.equal(control.aria,'20');
   assert.deepEqual(flags,{row:true,module:true,lane:true});
   adjustments[lane][group].other=1;
   c.commitAdjustmentValue(path,0);
   assert.deepEqual(flags,{row:false,module:true,lane:true});
   adjustments[lane][group].other=0;
   c.commitAdjustmentValue(path,0);
   assert.deepEqual(flags,{row:false,module:false,lane:false});
   assert.deepEqual(previews,[[lane,20],[lane,0],[lane,0]]);
  }
 }
});
