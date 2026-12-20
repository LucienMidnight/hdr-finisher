const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');

function setup(text, options = {}){
  const events={},timers=new Map();let sequence=0;
  class Element {
    constructor(){this.dataset={};this.childNodes=[];this.nodeType=1;this.isConnected=true;this.classList={remove(){},add(){}};this.style={};}
    matches(selector){return selector===':popover-open'&&this.open;}
    closest(){return this;}
    contains(){return false;}
    querySelector(){return null;}
    querySelectorAll(){return [];}
    getAttribute(){return null;}
    setAttribute(){}
    removeAttribute(){}
    hasAttribute(){return false;}
    getClientRects(){return [{}];}
    getBoundingClientRect(){return {left:20,right:60,top:20,bottom:40,width:40,height:20};}
    showPopover(){this.open=true;}
    hidePopover(){this.open=false;}
  }
  const tooltip=new Element(),trigger=new Element();trigger.dataset.tooltip=text;
  const heading=new Element();
  if(options.slider){
    trigger.matches=selector=>selector==='input[type="range"]'||selector==='input, select';
    heading.dataset.tooltip=options.slider;
    trigger.querySelector=selector=>selector.includes('.control-heading')?heading:null;
    trigger.value='1';
  }
  if(options.trigger)trigger.getBoundingClientRect=()=>options.trigger;
  if(options.tooltip)tooltip.getBoundingClientRect=()=>options.tooltip;
  // A trigger can live in a wide rail without its help moving to that rail's edge.
  const rail={getBoundingClientRect:()=>({left:700})};
  trigger.closest=selector=>selector.includes('.grade-panel')?rail:trigger;
  const document={readyState:'complete',body:{append(){}},documentElement:new Element(),createElement:()=>tooltip,getElementById:()=>null,addEventListener:(name,fn)=>events[name]=fn};
  const context={window:{addEventListener(){}},document,Element,MutationObserver:class{observe(){}},performance,innerWidth:options.width||1000,innerHeight:options.height||700,
    getComputedStyle:()=>({fontSize:'12px'}),setTimeout:fn=>{timers.set(++sequence,fn);return sequence;},clearTimeout:id=>timers.delete(id)};
  vm.runInNewContext(fs.readFileSync('frontend/tooltips.js','utf8'),context);
  const escape=()=>{const event={key:'Escape',preventDefault(){this.prevented=true;},stopPropagation(){this.stopped=true;}};events.keydown(event);return event;};
  return {hover:()=>events.pointerover({target:trigger}),escape,tooltip,timers,trigger,heading,help:context.window.HDRTooltips};
}
test('range help follows the current heading and keeps live control warnings',()=>{
  const ui=setup('',{slider:'Lift dark tones.'});
  assert.equal(ui.help.delay,2500);
  ui.hover();
  assert.equal(ui.timers.size,1);
  ui.heading.dataset.tooltip='Lift shadows without changing black.';
  [...ui.timers.values()][0]();
  assert.equal(ui.tooltip.textContent,ui.heading.dataset.tooltip);
  ui.trigger.dataset.nativeTooltip='Unavailable at this size.';
  assert.equal(ui.help.textFor(ui.trigger),ui.trigger.dataset.nativeTooltip);
  ui.trigger.dataset.tooltip='Use the selected channel.';
  assert.equal(ui.help.textFor(ui.trigger),ui.trigger.dataset.tooltip);
  const row={dataset:{nativeTooltip:'Quality is unavailable for lossless files.'}};
  ui.trigger.closest=selector=>selector==='.disabled-setting'?row:null;
  assert.equal(ui.help.textFor(ui.trigger),row.dataset.nativeTooltip);
  ui.trigger.matches=selector=>selector==='select'||selector==='input, select';
  ui.trigger.selectedOptions=[{textContent:'A long option name'}];
  ui.trigger.scrollWidth=125;ui.trigger.clientWidth=75;
  ui.trigger.closest=()=>null;
  assert.equal(ui.help.textFor(ui.trigger),'A long option name · Use the selected channel.');
});
test('Escape cancels pending help but still reaches the dialog',()=>{
  const help=setup('Explains the action');help.hover();assert.equal(help.timers.size,1);
  const event=help.escape();assert.equal(help.timers.size,0);assert.equal(event.prevented,undefined);assert.equal(event.stopped,undefined);assert.equal(help.tooltip.hidden,true);
});
test('empty help never starts a timer or intercepts dialog Escape',()=>{
  const help=setup('');help.hover();assert.equal(help.timers.size,0);assert.equal(help.escape().prevented,undefined);
});
test('Escape consumes the key only when help is actually visible',()=>{
  const help=setup('Explains the action');help.hover();[...help.timers.values()][0]();assert.equal(help.tooltip.hidden,false);
  const event=help.escape();assert.equal(event.prevented,true);assert.equal(event.stopped,true);assert.equal(help.tooltip.hidden,true);
});

test('help stays beside its trigger within a wide control rail',()=>{
  const help=setup('Explains highlights',{trigger:{left:920,top:200,bottom:220,width:100},tooltip:{width:260,height:80},width:1408});
  help.hover();[...help.timers.values()][0]();
  assert.equal(help.tooltip.style.left,'840px');
  assert.equal(help.tooltip.style.top,'227px');
});
test('help flips above and clamps at the minimum window edge',()=>{
  const help=setup('Explains the control',{trigger:{left:1030,top:670,bottom:690,width:60},tooltip:{width:260,height:80},width:1100,height:720});
  help.hover();[...help.timers.values()][0]();
  assert.equal(help.tooltip.style.left,'832px');
  assert.equal(help.tooltip.style.top,'583px');
});
