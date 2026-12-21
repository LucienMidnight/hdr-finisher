/* HSL authoring uses the existing grade history, presets and slider controls. */
const hslUI = { panels: [], picker: null, stroke: null, overlayRevision: 0, nativePaints: 0 };

function hslCanPick(ui) {
  return Boolean(state.session && state.activeWorkflow === 'grade' && state.gradeMode === ui.scope
    && hslOwner(ui) && !hslBypassed(ui)
    && !ui.host.closest('.control-group.collapsed, details:not([open])'));
}

function stopHslPicking() {
  const ui = hslUI.picker;
  hslUI.picker = null;
  hslUI.stroke = null;
  if (!ui) return;
  ui.host.querySelector('[data-hsl-action="stop"]').hidden = true;
  hslNotice(ui);
}

// Derive the photo cursor from the tools that already own sampling. SVG keeps
// the tip sharp on Retina; opposing theme inks keep it visible on any photo.
function syncPhotoPickCursor() {
  if (hslUI.picker && !hslCanPick(hslUI.picker)) stopHslPicking();
  const pane = els.previewPrimaryPane;
  if (!pane) return;
  const armed = Boolean(hslUI.picker || localRangePickerActive());
  pane.classList.toggle('photo-pick-armed', armed);
  if (!armed) return;
  const style = getComputedStyle(pane);
  const size = parseFloat(style.getPropertyValue('--compact-action-size'));
  const ink = style.getPropertyValue('--text').trim(), edge = style.getPropertyValue('--inverse').trim();
  const path = 'M4 20 L5 16 L12 9 L10 7 L12 5 L14 7 L16 5 C15 3 17 1 19 2 C22 3 23 6 21 8 C20 9 19 9 18 8 L16 10 L18 12 L16 14 L14 12 L7 19 Z';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24"><path d="${path}" fill="${edge}" stroke="${edge}" stroke-width="4" stroke-linejoin="round"/><path d="${path}" fill="${edge}" stroke="${ink}" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
  pane.style.setProperty('--photo-pick-cursor', `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${Math.round(4*size/24)} ${Math.round(20*size/24)}, crosshair`);
}

const hslSliderTips = {
  width: 'Widen the band of colours that get the full adjustment.',
  feather: 'Higher values blend the adjustment into more neighbouring hues.',
  edge_feather: 'Soften the selection across nearby pixels without removing fine colour edges.',
  hue: 'Shift the selected colours around the wheel.',
  saturation: 'Raise to make selected colours richer. Lower to mute them.',
  luminance: 'Raise to brighten selected colours. Lower to darken them.',
  uniformity: 'Raise to pull selected colours closer to the middle of their hue range.',
  opacity: 'Raise to apply more of the adjustment. Zero turns its effect off.',
};
function initializeHslPanels() {
  for (const scope of ['global', 'local']) {
    const host = document.getElementById(`hsl-${scope}-panel`);
    const ui = { host, scope, channel: 'red', range: 0, mode: 'pick', gesture: false, signature: '' };
    hslUI.panels.push(ui);
    host.innerHTML = `<div class="hsl-channels" role="group" aria-label="${scope === 'global' ? 'Channels' : 'Quick starts'}"></div>
      <div class="hsl-customs" role="group" aria-label="Custom channels"></div><div class="hsl-title"><strong></strong>
      <button type="button" class="text-button" data-hsl-action="reset" data-tooltip="Restore this channel’s starting settings.">Reset</button>
      <span></span>
      <button type="button" class="text-button" data-hsl-action="delete" data-tooltip="Delete this custom channel and its adjustment.">Delete</button></div>
      <svg class="hsl-wheel" viewBox="0 0 320 320" aria-label="HSL colour selection wheel"></svg>
      <div class="hsl-sampling">
      <div class="hsl-picker channel-tabs" role="group" aria-label="Sample colours from the photo">
      <button type="button" data-hsl-mode="pick" data-tooltip="Click or drag on the photo to replace the colour selection.">Pick</button>
      <button type="button" data-hsl-mode="add" data-tooltip="Click or drag on the photo to include more colours.">Add</button>
      <button type="button" data-hsl-mode="subtract" data-tooltip="Click or drag on the photo to exclude colours from the selection.">Subtract</button></div>
      <button type="button" class="tool-button hsl-selection-toggle" data-hsl-selection aria-pressed="false" data-tooltip="Show where the active selection applies. Stronger overlay means more coverage.">Show selection</button>
      <button type="button" class="text-button" data-hsl-action="stop" hidden data-tooltip="Stop sampling colours from the photo.">Stop picking</button></div>
      <div class="hsl-sliders"></div><p class="hsl-notice" role="status" aria-live="polite"></p>`;
    const specs = [['width','Range',1,180,1,16],['feather','Hue softness',1,90,1,12],['edge_feather','Edge feather',0,64,.25,0],['hue','Hue',-180,180,1,0],['saturation','Saturation',-100,100,1,0],['luminance','Luminance',-2,2,.01,0],['uniformity','Uniformity',0,100,1,0],['opacity','Amount',0,1,.01,1]];
    for (const [key,label,min,max,step,value] of specs.filter(([key]) => scope === 'global' || key !== 'edge_feather')) {
      const row = document.createElement('div'); row.className = 'control-row instrument-slider-control';
      row.innerHTML = `<div class="control-heading"><label>${label}</label><output></output></div><input type="range" aria-label="HSL ${label}" data-hsl-key="${key}" min="${min}" max="${max}" step="${step}" value="${value}">`;
      host.querySelector('.hsl-sliders').append(row);
      const input = row.querySelector('input');
      row.querySelector('label').dataset.tooltip = hslSliderTips[key];
      input.addEventListener('pointerdown',()=>hslBegin(ui));
      input.addEventListener('input',()=>{
        const channel = hslChannel(ui); if (!channel) return;
        hslBegin(ui);
        const target = ['width','feather'].includes(key) ? channel.recipe.ranges[ui.range] : channel.recipe;
        if (!target) return;
        target[key] = Number(input.value); hslPreview(ui, ['width','feather','edge_feather','opacity'].includes(key)); hslSync(ui);
      });
      input.addEventListener('change',()=>hslEnd(ui));
      input.addEventListener('pointerup',()=>hslEnd(ui));
      input.addEventListener('pointercancel',()=>hslEnd(ui));
      enhanceRangeControl(input);
    }
    bindSliderReadouts(host);
    host.querySelectorAll('[data-hsl-mode]').forEach(button=>button.addEventListener('click',()=>{
      if(!hslCanPick(ui))return;
      stopHslPicking();
      ui.mode=button.dataset.hslMode;ui.pickGeneration=(ui.pickGeneration||0)+1;hslUI.picker=ui;hslNotice(ui,'Click or drag on the main preview. Escape stops picking.');hslSync(ui);
    }));
    host.querySelector('[data-hsl-action="stop"]').onclick=()=>{stopHslPicking();syncPhotoPickCursor();};
    host.querySelector('[data-hsl-action="reset"]').onclick=()=>hslEdit(ui,()=>{
      const c=hslChannel(ui),defaults=HDRHSL.defaultSettings().channels.find(v=>v.id===c.id);
      c.recipe=defaults?defaults.recipe:HDRHSL.newRecipe();
      if(ui.scope==='local')hslOwner(ui).hsl=c.recipe;
      ui.range=0;
    });
    host.querySelector('[data-hsl-action="delete"]').onclick=()=>hslEdit(ui,()=>{
      const owner=hslOwner(ui);owner.hsl.channels=owner.hsl.channels.filter(c=>c.id!==ui.channel);ui.channel='red';ui.range=0;
    });
    host.querySelector('[data-hsl-selection]').onclick=()=>{
      const button=host.querySelector('[data-hsl-selection]');
      button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'));
      void hslSelection(ui);
    };
    hslBindWheel(ui);
  }
  document.addEventListener('pointerdown',hslPickStart,true);
  document.addEventListener('pointermove',hslPickMove,true);
  document.addEventListener('pointerup',hslPickEnd,true);
  document.addEventListener('pointercancel',()=>{hslUI.stroke=null;},true);
  document.addEventListener('keydown',event=>{if(event.key==='Escape'){stopHslPicking();hslClearSelection();renderHslPanels();}});
  window.addEventListener('hdrfinisher:workflowchange',()=>{stopHslPicking();hslClearSelection();syncPhotoPickCursor();});
  // Disclosure changes also invalidate in-flight selection requests.
  document.addEventListener('click',event=>{
    if(event.target.closest('.group-toggle, .disclosure-trigger, summary'))hslClearSelection();
  },true);
  document.addEventListener('toggle',event=>{
    if(!event.target.matches('details')||event.target.open)return;
    syncPhotoPickCursor();
    if(event.target.contains(document.getElementById('hsl-local-panel')))hslClearSelection();
  },true);
  window.addEventListener('resize',()=>hslPlaceOverlay());
  window.addEventListener('scroll',()=>hslPlaceOverlay(),true);
  document.getElementById('hsl-reset').onclick=()=>{const ui=hslUI.panels[0];hslEdit(ui,()=>{hslOwner(ui).hsl=HDRHSL.defaultSettings();hslOwner(ui).hsl_section_enabled=true;ui.channel='red';ui.range=0;});};
  document.getElementById('local-hsl-reset').onclick=()=>{const ui=hslUI.panels[1];if(hslOwner(ui))hslEdit(ui,()=>{hslOwner(ui).hsl=HDRHSL.newRecipe();ui.range=0;});};
  document.getElementById('local-hsl-bypass').onclick=()=>{const ui=hslUI.panels[1];if(hslOwner(ui))hslEdit(ui,()=>{hslOwner(ui).hsl_section_enabled=!hslOwner(ui).hsl_section_enabled;});};
  renderHslPanels();
}

function hslOwner(ui) { return ui.scope==='global'?state.adjustments?.[state.currentView]:selectedLocal()?.[`${state.currentView}_grade`]; }
function hslChannel(ui) {
  const owner=hslOwner(ui);if(!owner)return null;
  if(ui.scope==='local')return {id:'selection',name:'Selection',kind:'custom',recipe:owner.hsl};
  return owner.hsl?.channels.find(c=>c.id===ui.channel)||owner.hsl?.channels[0];
}
function hslNotice(ui,text=''){ui.host.querySelector('.hsl-notice').textContent=text;}
function hslBegin(ui){
  if(ui.gesture)return;ui.gesture=true;
  ui.gestureLocal=ui.scope==='local'?selectedLocal()?.id:null;
  ui.gestureLane=state.currentView;
  ui.before=JSON.stringify([hslOwner(ui)?.hsl,hslOwner(ui)?.hsl_section_enabled]);
  if(ui.scope==='global')beginGlobalEditGesture(ui.host);
  state.previewScheduler?.beginInteraction("hsl");
}
function hslPreview(ui, selectionChanged = false){
  if(ui.host.querySelector('[data-hsl-selection]').getAttribute('aria-pressed')==='true'){
    if(selectionChanged)void hslSelection(ui,{draft:true});
    else if(hslNativeChannel(ui))state.gpuPreview.hslOverlayRequest=hslNativeOverlayRequest;
  }
  if(ui.scope==='local'){hideLocalMaskOverlayForGradePreview();scheduleLocalPreview();}
  else {invalidatePreview(state.currentView);debouncePreview(state.currentView);}
}
function hslEnd(ui){
  if(!ui.gesture)return;ui.gesture=false;state.previewScheduler?.endInteraction();
  if(ui.scope==='global')endGlobalEditGesture(ui.host);
  else if(ui.gestureLocal===selectedLocal()?.id && ui.gestureLane===state.currentView && ui.before!==JSON.stringify([hslOwner(ui)?.hsl,hslOwner(ui)?.hsl_section_enabled]))void commitSelectedLocal({refreshPreview:false});
  if(ui.host.querySelector('[data-hsl-selection]').getAttribute('aria-pressed')==='true')void hslSelection(ui);
}
function hslEdit(ui,fn){hslBegin(ui);try{fn();hslPreview(ui);}catch(error){hslNotice(ui,error.message);}finally{hslSync(ui);hslEnd(ui);}}
function hslAddCustom(ui){
  const channels=hslOwner(ui).hsl.channels;
  if(channels.length>=13)throw Error('All four Custom channels are in use. Delete one to add another.');
  let n=1;while(channels.some(c=>c.name===`Custom ${n}`))n++;
  const c={id:crypto.randomUUID(),name:`Custom ${n}`,kind:'custom',recipe:HDRHSL.newRecipe()};channels.push(c);ui.channel=c.id;ui.range=0;return c;
}
// Match the CPU stage tap: these modules are read only after Global HSL.
const hslDownstreamKeys = new Set(['hsl','hsl_section_enabled','curves_section_enabled',
  'luma_curve','red_curve','green_curve','blue_curve','detail','detail_section_enabled',
  'film_look','film_look_section_enabled','bloom','bloom_section_enabled','vignette','vignette_section_enabled',
  'color_grading','color_grading_section_enabled','output_exposure']);

function hslGlobalDenoiseControls(lane) {
  const settings = state.denoise;
  if (!settings?.enabled || state.denoiseRuntime?.[lane]?.showOriginal) return null;

  return settings.controls;
}

function hslGlobalSelectionKey(ui,sourceOnly=false){
  const lane=state.currentView, adjustments=state.adjustments;
  const channel=hslChannel(ui), recipe=sourceOnly?null:channel?.recipe;
  const linked=lane==='sdr'&&adjustments?.sdr?.linked_to_hdr;
  const beforeHsl=branch=>Object.fromEntries(Object.entries(branch||{}).filter(([key])=>!hslDownstreamKeys.has(key)));
  return stablePreviewJson([state.session?.session_id,lane,state.renderCoordinator?.generation(lane,'source'),
    state.repairSourceGeneration,state.editDocument?.hdr_reference_white_nits,adjustments?.shared?.geometry,
    hslGlobalDenoiseControls(lane),beforeHsl(adjustments?.[lane]),linked?beforeHsl(adjustments.hdr):null,
    channel?.id,recipe?.ranges,recipe?.edge_feather,recipe?.opacity]);
}

function renderHslPanels(){
  if(!hslUI.panels.length)return;
  const identity=`${state.session?.session_id}:${state.currentView}:${state.gradeMode}:${selectedLocal()?.id}`;
  if(hslUI.identity!==identity){hslUI.identity=identity;stopHslPicking();hslClearSelection();}
  syncPhotoPickCursor();
  for(const ui of hslUI.panels){
    const signature=JSON.stringify([hslOwner(ui)?.hsl,hslOwner(ui)?.hsl_section_enabled,ui.channel,ui.range,Boolean(state.session),hslBypassed(ui)]);
    if(signature!==ui.signature){ui.signature=signature;hslSync(ui);}
  }
  refreshHslSelection();
}
function refreshHslSelection(){
  let overlayOwner=hslUI.panels.find(ui=>ui.host.querySelector('[data-hsl-selection]').getAttribute('aria-pressed')==='true');
  // A bypassed tool shows no selection.
  if(overlayOwner&&hslBypassed(overlayOwner)){hslClearSelection();overlayOwner=null;}
  if(overlayOwner&&!overlayOwner.gesture){
    const selectionKey=overlayOwner.scope==='global'
      ?hslGlobalSelectionKey(overlayOwner):`${state.editRevision}:${state.globalEditGeneration}`;
    if(selectionKey!==hslUI.selectionKey){
      hslUI.selectionKey=selectionKey;clearTimeout(hslUI.selectionTimer);
      hslUI.selectionTimer=setTimeout(()=>{if(overlayOwner.host.querySelector('[data-hsl-selection]').getAttribute('aria-pressed')==='true')void hslSelection(overlayOwner);},250);
    }
  }
}
function hslBypassed(ui){
  if(hslOwner(ui)?.hsl_section_enabled===false)return true;
  if(ui.scope==='global')return false;
  return selectedLocal()?.enabled===false||state.adjustments?.shared?.local_adjustments_enabled===false;
}
function hslSync(ui){
  syncPhotoPickCursor();
  const owner=hslOwner(ui),c=hslChannel(ui);ui.host.hidden=!owner;if(!c)return;
  const e=HDRHSL,global=ui.scope==='global';
  if(global)ui.host.closest('.control-group').classList.toggle('modified',!valuesEqual(owner.hsl,e.defaultSettings())||owner.hsl_section_enabled===false);
  if(!global){const toggle=document.getElementById('local-hsl-bypass');toggle.textContent=owner.hsl_section_enabled===false?'Off':'On';toggle.setAttribute('aria-pressed',String(owner.hsl_section_enabled!==false));}
  ui.range=Math.min(Math.max(0,ui.range),Math.max(0,c.recipe.ranges.length-1));
  const strip=ui.host.querySelector('.hsl-channels');strip.replaceChildren();
  const defaults=e.defaultSettings().channels;
  const channels=global?owner.hsl.channels.filter(v=>v.kind!=='custom'):e.BANDS;
  for(const ch of channels){
    const button=document.createElement('button');button.type='button';button.className='hsl-channel text-button';
    button.setAttribute('aria-label',global?`${ch.name} channel`:`${ch.name} quick start`);
    const band=e.BANDS.find(b=>b.id===ch.id);button.style.background=band?.hex||'var(--hsl-fallback-spectrum)';
    button.setAttribute('aria-pressed',String(global&&c.id===ch.id));
    if(global&&!valuesEqual(ch.recipe,defaults.find(d=>d.id===ch.id)?.recipe))button.classList.add('modified');
    button.dataset.tooltip=global
      ? ch.kind==='all' ? 'Adjust all colours together.' : `Adjust the ${ch.name.toLowerCase()} colour band.`
      : `Use ${ch.name.toLowerCase()} as a starting colour for Pick, Add or Subtract.`;
    button.onclick=()=>{
      if(global){ui.channel=ch.id;ui.range=0;hslSync(ui);if(ui.host.querySelector('[data-hsl-selection]').getAttribute('aria-pressed')==='true')void hslSelection(ui);}
      else hslEdit(ui,()=>{const r=hslChannel(ui).recipe;if(ui.mode==='pick')r.ranges=[e.bandRange(ch)];else{if(r.ranges.length>=32)throw Error('Selection is limited to 32 ranges; remove or widen a range.');r.ranges.push({...e.bandRange(ch),subtract:ui.mode==='subtract'});}ui.range=r.ranges.length-1;});
    };strip.append(button);
  }
  const customs=ui.host.querySelector('.hsl-customs');customs.replaceChildren();customs.hidden=!global;
  if(global){
    for(const ch of owner.hsl.channels.filter(v=>v.kind==='custom')){
      const b=document.createElement('button');b.className='text-button';b.type='button';b.dataset.tooltip='Edit this custom colour selection.';b.textContent=ch.name+(!valuesEqual(ch.recipe,e.newRecipe())?' •':'');b.setAttribute('aria-pressed',String(c.id===ch.id));b.onclick=()=>{ui.channel=ch.id;ui.range=0;hslSync(ui);if(ui.host.querySelector('[data-hsl-selection]').getAttribute('aria-pressed')==='true')void hslSelection(ui);};customs.append(b);
    }
    const add=document.createElement('button');add.type='button';add.className='text-button';add.textContent='+ Custom';add.setAttribute('aria-label','Add custom channel');add.disabled=owner.hsl.channels.length>=13;add.dataset.tooltip=add.disabled?'All four Custom channels are in use.':'Create a separate channel for colours you pick.';add.onclick=()=>hslEdit(ui,()=>hslAddCustom(ui));customs.append(add);
  }
  ui.host.querySelector('.hsl-title strong').textContent=c.name;
  ui.host.querySelector('.hsl-title span').textContent=`${c.recipe.ranges.filter(r=>!r.subtract).length} in · ${c.recipe.ranges.filter(r=>r.subtract).length} out`;
  ui.host.querySelector('[data-hsl-action="delete"]').hidden=!(global&&c.kind==='custom');
  // Like the module Reset, the channel Reset appears only once the channel differs from its start.
  const channelReset=ui.host.querySelector('[data-hsl-action="reset"]');
  channelReset.hidden=valuesEqual(c.recipe,defaults.find(v=>v.id===c.id)?.recipe||e.newRecipe());
  channelReset.setAttribute('aria-label',`Reset ${c.name} channel`);
  ui.host.querySelectorAll('[data-hsl-mode]').forEach(b=>{
    b.disabled=!state.session||hslBypassed(ui);
    b.setAttribute('aria-pressed',String(ui.mode===b.dataset.hslMode));
  });
  ui.host.querySelector('[data-hsl-action="stop"]').hidden=hslUI.picker!==ui;
  for(const input of ui.host.querySelectorAll('[data-hsl-key]')){
    const k=input.dataset.hslKey,range=['width','feather'].includes(k),r=c.recipe.ranges[ui.range];
    const stock=defaults.find(v=>v.id===c.id)?.recipe||e.newRecipe();
    input.dataset.defaultValue=String(range?(stock.ranges[0]?.[k]??(k==='width'?16:12)):stock[k]);
    const value=range?r?.[k]??Number(input.defaultValue):c.recipe[k]??stock[k];input.value=String(value);
    input.disabled=!state.session || (range&&(!r||c.kind==='all')) || (k==='uniformity'&&c.kind==='all');
    input.closest('.control-row').querySelector('output').textContent=k==='edge_feather'?`${Number(value).toFixed(2)} px`:k==='opacity'?`${Math.round(value*100)}%`:k==='luminance'?`${Number(value).toFixed(2)} EV`:['width','feather','hue'].includes(k)?`${Math.round(value)}°`:`${Math.round(value)}%`;
    updateRangeVisual(input);
  }
  hslWheel(ui);
}

function hslWheel(ui){
  const svg=ui.host.querySelector('svg'),e=HDRHSL,c=hslChannel(ui);
  if(!c){svg.replaceChildren();ui.wheel=null;return;}
  const node=(tag,attrs,parent=svg)=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v]of Object.entries(attrs))n.setAttribute(k,v);parent.append(n);return n;};
  const pt=(h,r)=>{const a=hslWheelAngle(h)*Math.PI/180;return [160+r*Math.cos(a),160+r*Math.sin(a)];};
  const arc=(a,b,r)=>{const steps=Math.max(2,Math.ceil(Math.abs(b-a)/2));return Array.from({length:steps+1},(_,i)=>`${i?'L':'M'}${pt(a+(b-a)*i/steps,r).join(' ')}`).join(' ');};
  const rgb=h=>e.fromLab([.72,.22*Math.cos(h*Math.PI/180),.22*Math.sin(h*Math.PI/180)]);
  const css=v=>`rgb(${v.map(x=>Math.round(e.clamp(e.encode(x))*255)).join(' ')})`;
  // Ring geometry and input colours are fixed. Share the same SVG nodes
  // across sliders, picker changes and channel switches within this panel.
  if(ui.wheel?.svg!==svg){
    svg.replaceChildren();
    const segments=[];
    for(let h=0;h<360;h+=3){
      const value=rgb(h+1.5);
      const outer=node('path',{d:arc(h,h+3.6,118),stroke:css(value),'stroke-width':26,fill:'none'});
      const inner=node('path',{d:arc(h,h+3.6,88),'stroke-width':16,fill:'none'});
      segments.push({value,outer,inner});
    }
    const title=node('text',{x:160,y:155,'text-anchor':'middle',fill:'currentColor'});
    node('text',{x:160,y:178,'text-anchor':'middle',fill:'currentColor',class:'hsl-polar-caption'}).textContent='outer: source · inner: result';
    ui.wheel={svg,segments,title,handles:node('g',{})};
  }
  const wheel=ui.wheel;
  const channels=ui.scope==='global'?hslOwner(ui).hsl.channels:null;
  for(const {value,outer,inner} of wheel.segments){
    const weight=c.kind==='all'?1:e.selection(value,c.recipe.ranges).weight;
    const opacity=String(.65+.35*weight);
    if(outer.getAttribute('opacity')!==opacity)outer.setAttribute('opacity',opacity);
    const stroke=css(channels?e.applyChannels(value,channels):e.applyPixel(value,c.recipe));
    if(inner.getAttribute('stroke')!==stroke)inner.setAttribute('stroke',stroke);
  }
  if(wheel.title.textContent!==c.name)wheel.title.textContent=c.name;
  const handleKey=JSON.stringify([c.kind,c.recipe.ranges,ui.range,c.recipe.hue]);
  if(wheel.handleKey===handleKey)return;
  wheel.handles.replaceChildren();
  wheel.handleKey=handleKey;
  if(c.kind==='all')return;
  const handleTips = {
    move: 'Drag to move the whole band to another colour.',
    edge: 'Drag to widen or narrow the band of fully selected colours.',
    feather: 'Drag to change how far the selection fades into nearby hues.',
    target: 'Drag to shift the selected colours toward this hue.',
  };
  const handle=(kind,h,r,i,label)=>{const group=node('g',{'data-hsl-handle':kind,'data-range':i,tabindex:0,role:'slider','aria-label':label,'aria-valuemin':0,'aria-valuemax':360,'aria-valuenow':e.wrap(h)},wheel.handles),p=pt(h,r);
    group.dataset.tooltip=handleTips[kind.replace(/-?1$/, '')];
    if(kind.startsWith('edge')){const a=pt(h,r-9),b=pt(h,r+9);node('line',{x1:a[0],y1:a[1],x2:b[0],y2:b[1],stroke:'transparent','stroke-width':16},group);node('line',{x1:a[0],y1:a[1],x2:b[0],y2:b[1],stroke:'currentColor','stroke-width':4},group);}
    else{node('circle',{cx:p[0],cy:p[1],r:11,fill:'transparent'},group);node('circle',{cx:p[0],cy:p[1],r:kind.startsWith('feather')?4:6,fill:kind==='move'?css(rgb(h)):'currentColor',stroke:'currentColor','stroke-width':2},group);}
  };
  c.recipe.ranges.forEach((r,i)=>{const radius=r.subtract?96:142;
    node('path',{d:arc(r.center-r.width-r.feather,r.center+r.width+r.feather,radius),stroke:'currentColor','stroke-width':6,fill:'none',opacity:.25,'data-hsl-handle':'move','data-range':i},wheel.handles);
    node('path',{d:arc(r.center-r.width,r.center+r.width,radius),stroke:'currentColor','stroke-width':5,fill:'none','stroke-dasharray':r.subtract?'4 3':'none','data-hsl-handle':'move','data-range':i},wheel.handles);
    handle('move',r.center,radius,i,`${r.subtract?'Excluded':'Included'} range centre`);
    if(i===ui.range){for(const side of [-1,1]){handle(`edge${side}`,r.center+side*r.width,radius,i,side<0?'Range start':'Range end');handle(`feather${side}`,r.center+side*(r.width+r.feather),radius,i,side<0?'Hue softness start':'Hue softness end');}if(!r.subtract)handle('target',r.center+c.recipe.hue,88,i,'Hue shift target');}
  });
}
function hslRemoveRange(ui,i){
  const c=hslChannel(ui),r=c.recipe.ranges[i];if(!r)return;
  if(c.kind==='band'&&!r.subtract&&c.recipe.ranges.filter(v=>!v.subtract).length<=1){hslNotice(ui,'A band must keep one included range.');return;}
  hslEdit(ui,()=>c.recipe.ranges.splice(i,1));
}
function hslMoveHandle(ui,kind,i,h){
  const e=HDRHSL,c=hslChannel(ui),r=c.recipe.ranges[i];if(!r)return;
  if(kind==='move')r.center=e.wrap(h);
  else if(kind==='target')c.recipe.hue=e.clamp(e.delta(h,r.center),-180,180);
  else {const side=kind.endsWith('-1')?-1:1;
    if(kind.startsWith('edge')){const fixed=r.center-side*r.width;const span=((side*(h-fixed))%360+360)%360;r.width=e.clamp(span/2,1,180);r.center=e.wrap(fixed+side*r.width);}
    else r.feather=e.clamp(side*e.delta(h,r.center+side*r.width),1,90);
  }
}
function hslBindWheel(ui){
  const svg=ui.host.querySelector('svg');let drag=null;
  const hue=event=>{const box=svg.getBoundingClientRect();return hslWheelHue(Math.atan2(event.clientY-box.top-box.height/2,event.clientX-box.left-box.width/2)*180/Math.PI);};
  svg.addEventListener('pointerdown',event=>{const target=event.target.closest('[data-hsl-handle]');if(!target||event.button!==0)return;event.preventDefault();const i=Number(target.dataset.range);ui.range=i;hslBegin(ui);drag={kind:target.dataset.hslHandle,i,offset:target.dataset.hslHandle==='move'?HDRHSL.delta(hslChannel(ui).recipe.ranges[i].center,hue(event)):0};svg.setPointerCapture(event.pointerId);hslSync(ui);});
  svg.addEventListener('pointermove',event=>{if(!drag)return;hslMoveHandle(ui,drag.kind,drag.i,hue(event)+drag.offset);hslPreview(ui,drag.kind!=='target');hslSync(ui);});
  const end=()=>{if(!drag)return;drag=null;hslEnd(ui);};svg.addEventListener('pointerup',end);svg.addEventListener('lostpointercapture',end);svg.addEventListener('pointercancel',end);
  svg.addEventListener('contextmenu',event=>{const target=event.target.closest('[data-hsl-handle]');if(!target)return;event.preventDefault();if(target.dataset.hslHandle!=='target')hslRemoveRange(ui,Number(target.dataset.range));});
  svg.addEventListener('keydown',event=>{const target=event.target.closest('[data-hsl-handle]');if(!target)return;const i=Number(target.dataset.range),kind=target.dataset.hslHandle;
    if(['Delete','Backspace'].includes(event.key)){event.preventDefault();hslRemoveRange(ui,i);return;}
    const direction={ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1}[event.key];if(!direction)return;event.preventDefault();
    const r=hslChannel(ui).recipe.ranges[i],side=kind.endsWith('-1')?-1:1;
    const h=kind==='target'?r.center+hslChannel(ui).recipe.hue:kind==='move'?r.center:r.center+side*(r.width+(kind.startsWith('feather')?r.feather:0));
    hslEdit(ui,()=>{ui.range=i;hslMoveHandle(ui,kind,i,h+direction*(event.shiftKey?5:1));});svg.querySelector(`[data-hsl-handle="${kind}"][data-range="${i}"][tabindex]`)?.focus();
  });
}

function hslPoint(event){
  const preview=activePreviewElement();if(!preview)return null;
  const r=preview.getBoundingClientRect(),pane=els.previewPrimaryPane.getBoundingClientRect(),viewport=els.dropzone.getBoundingClientRect();
  if(!(r.width>0&&r.height>0)||event.clientX<Math.max(r.left,pane.left,viewport.left)||event.clientX>=Math.min(r.right,pane.right,viewport.right)||event.clientY<Math.max(r.top,pane.top,viewport.top)||event.clientY>=Math.min(r.bottom,pane.bottom,viewport.bottom))return null;
  return{x:HDRHSL.clamp((event.clientX-r.left)/r.width),y:HDRHSL.clamp((event.clientY-r.top)/r.height)};
}
function hslPickStart(event){
  const ui=hslUI.picker;
  if(!ui||event.button!==0||!els.previewPrimaryPane.contains(event.target)||event.target.closest('button,input,select,textarea,a,[role="button"]')||!hslCanPick(ui))return;
  const point=hslPoint(event);if(!point)return;
  event.preventDefault();event.stopImmediatePropagation();
  hslUI.stroke={ui,points:[point],lane:state.currentView,session:state.session.session_id,localId:ui.scope==='local'?selectedLocal()?.id:null};
}
function hslPickMove(event){const s=hslUI.stroke;if(!s||!hslCanPick(s.ui))return;event.preventDefault();event.stopImmediatePropagation();const p=hslPoint(event),last=s.points.at(-1);if(p&&s.points.length<512&&Math.hypot(p.x-last.x,p.y-last.y)>.003)s.points.push(p);}
function hslPickEnd(event){const s=hslUI.stroke;hslUI.stroke=null;if(!s||!hslCanPick(s.ui))return;event.preventDefault();event.stopImmediatePropagation();void hslPickSamples(s);}
async function hslFetchStage(ui,points,extra={}, {draft=false, isCurrent=()=>true, saveError="The current edit could not be saved."}={}){
  // Selection requests already carry the in-memory recipe and stage settings.
  // Do not turn every pointer move into a history/save round trip.
  if(!draft){
    if(await syncGlobalEditState()===false)throw Error(saveError);
    await state.editCommandQueue;
  }
  if(!isCurrent())return null;
  if(typeof extra==='function')extra=extra();
  const lane=state.currentView;
  const stageDenoise=()=>ui.scope==='global'?hslGlobalDenoiseControls(lane):null;
  const controls=stageDenoise(), denoiseKey=JSON.stringify(controls);
  const done=globalThis.HDRGradeForeground?.begin();
  try {
  const response=await fetch(`/api/session/${state.session.session_id}/hsl-sample`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({lane:state.currentView,local_id:ui.scope==='local'?selectedLocal()?.id:null,points,adjustments:state.adjustments,local_adjustments:localAdjustments(),denoise_controls:controls,edit_revision:state.editRevision,long_edge:1000,...extra})});
  const result=await safeJson(response);
  if(!isCurrent()||lane!==state.currentView||denoiseKey!==JSON.stringify(stageDenoise()))return null;
  if(!response.ok)throw Error(typeof result.detail==='string'?result.detail:'HSL stage sampling failed.');
  return result;
  } finally { done?.(); }
}
async function hslPickSamples(stroke){
  const {ui}=stroke,identity=hslUI.identity,channel=ui.channel,mode=ui.mode,generation=ui.pickGeneration;
  const current=()=>hslUI.picker===ui&&hslCanPick(ui)&&generation===ui.pickGeneration&&channel===ui.channel&&mode===ui.mode&&identity===hslUI.identity&&stroke.lane===state.currentView&&stroke.session===state.session?.session_id&&(ui.scope!=='local'||stroke.localId===selectedLocal()?.id);
  if(ui.sampling){hslNotice(ui,"Wait for the current colour sample to finish.");return;}ui.sampling=true;
  try{
    hslNotice(ui,'Sampling colours…');
    const result=await hslFetchStage(ui,stroke.points,{},{isCurrent:current,saveError:'Save the current edit before picking colours.'});
    if(!result||!current())return;
    const samples=result.samples.filter(v=>HDRHSL.describe(v).relativeChroma>=.02&&Math.abs(HDRHSL.describe(v).L)>=1e-5);
    if(!samples.length){hslNotice(ui,'That sample is too grey to have a hue. Pick a more colourful area.');return;}
    hslEdit(ui,()=>{
      let c=hslChannel(ui);if(c.kind==='all')c=hslAddCustom(ui);
      const band=HDRHSL.BANDS.find(b=>b.id===c.id);let changed=false;
      for(const rgb of samples){const mode=ui.mode==='pick'?(changed?'add':'pick'):ui.mode;
        try{if(HDRHSL.addSample(c.recipe,rgb,mode,band?.width||16,band?.feather||12))changed=true;}
        catch(error){hslNotice(ui,error.message);break;}
      }
      ui.range=Math.max(0,c.recipe.ranges.length-1);
      if(c.recipe.ranges.length<32)hslNotice(ui,'Colours selected. Click or drag to pick again; Escape stops picking.');
    });
  }catch(error){if(current())hslNotice(ui,error.message);}finally{ui.sampling=false;}
}
function hslVisibleRect(){
  const preview=activePreviewElement();if(!preview)return null;
  const photo=preview.getBoundingClientRect(),pane=els.previewPrimaryPane.getBoundingClientRect(),viewport=els.dropzone.getBoundingClientRect();
  if(!(photo.width>0&&photo.height>0))return null;
  const left=Math.max(photo.left,pane.left,viewport.left),top=Math.max(photo.top,pane.top,viewport.top),right=Math.min(photo.right,pane.right,viewport.right),bottom=Math.min(photo.bottom,pane.bottom,viewport.bottom);
  if(right<=left||bottom<=top||left===photo.left&&top===photo.top&&right===photo.right&&bottom===photo.bottom)return null;
  return{x:(left-photo.left)/photo.width,y:(top-photo.top)/photo.height,width:(right-left)/photo.width,height:(bottom-top)/photo.height};
}
function hslClearSelection(){clearTimeout(hslUI.selectionTimer);clearTimeout(hslUI.viewportTimer);hslUI.overlayRevision++;hslUI.pendingSelection=null;hslUI.exactSelectionKey=null;hslUI.selectionKey=null;document.getElementById('hsl-selection-overlay')?.remove();for(const ui of hslUI.panels)ui.host.querySelector('[data-hsl-selection]').setAttribute('aria-pressed','false');}
function hslPlaceOverlay(image=document.getElementById('hsl-selection-overlay')){
  const preview=activePreviewElement();
  if(!image||!preview)return;
  if(state.activeWorkflow!=='grade'||!previewIsVisible()){hslClearSelection();return;}
  const r=preview.getBoundingClientRect(),pane=els.previewPrimaryPane.getBoundingClientRect();
  const region=image.hslRegion||{x:0,y:0,width:1,height:1};
  Object.assign(image.style,{left:`${r.left-pane.left+region.x*r.width}px`,top:`${r.top-pane.top+region.y*r.height}px`,width:`${region.width*r.width}px`,height:`${region.height*r.height}px`});
  if(image.hslRegion){
    clearTimeout(hslUI.viewportTimer);
    const visible=hslVisibleRect()||{x:0,y:0,width:1,height:1};
    if(!image.hslOwner?.selectionRequest&&(visible.x<region.x-1e-9||visible.y<region.y-1e-9||visible.x+visible.width>region.x+region.width+1e-9||visible.y+visible.height>region.y+region.height+1e-9)){
      hslUI.viewportTimer=setTimeout(()=>{if(document.getElementById('hsl-selection-overlay')===image)void hslSelection(image.hslOwner,{draft:Boolean(image.hslOwner?.gesture),force:true});},60);
    }
  }
}

// Both routes finish their asynchronous work offscreen. Updating the bitmap
// and its placement is one synchronous operation on the mounted surface.
function hslPaintSelection(ui,region,width,height,paint,nativeKey=null,nativeEdge=null){
  if(state.activeWorkflow!=='grade'||!previewIsVisible())return false;
  const previous=document.getElementById('hsl-selection-overlay');
  const canvas=previous||document.createElement('canvas');
  const ctx=canvas.getContext('2d');
  if(!ctx)return false;
  if(!previous){
    canvas.id='hsl-selection-overlay';canvas.setAttribute('aria-hidden','true');
    canvas.style.cssText='position:absolute;pointer-events:none;z-index:3;max-width:none;';
  }
  if(canvas.width!==width)canvas.width=width;
  if(canvas.height!==height)canvas.height=height;
  paint(ctx);
  Object.assign(canvas,{hslOwner:ui,hslRegion:region,hslNativeKey:nativeKey,hslNativeEdge:nativeEdge});
  hslPlaceOverlay(canvas);
  if(!previous)els.previewPrimaryPane.append(canvas);
  return true;
}

function hslNativeChannel(ui,lane=state.currentView,adjustments=state.adjustments){
  if(ui?.scope!=='global'||hslBypassed(ui)||state.renderingMode==='cpu'||!state.gpuPreview?.available
    ||state.activeWorkflow!=='grade'||state.currentView!==lane||state.comparePeekActive)return null;
  const channel=hslChannel(ui),branch=lane==='sdr'&&adjustments.sdr.linked_to_hdr?adjustments.hdr:adjustments[lane];
  if(!channel?.recipe.ranges.length||branch.hsl_section_enabled===false)return null;
  const channels=branch.hsl?.channels;
  if(!channels?.some(c=>c.id===channel.id&&valuesEqual(c.recipe,channel.recipe)))return null;
  const active=channels.filter(c=>HDRHSL.active(c.recipe));
  const index=active.findIndex(c=>c.id===channel.id);
  if(index>=0)return {channel,index};
  // Selecting a hue before grading it must use the same pixels as after grading.
  // The readout can use the first spare slot without enabling a colour operation.
  return active.length<HDRHSL.MAX_CHANNELS?{channel,index:active.length,readoutOnly:true}:null;
}

function hslNativeOverlayRequest(lane, adjustments, edge){
  const ui=hslUI.panels.find(panel=>panel.scope==='global'
    &&panel.host.querySelector('[data-hsl-selection]').getAttribute('aria-pressed')==='true');
  const native=hslNativeChannel(ui,lane,adjustments);
  if(!native)return null;
  const {channel,index}=native;
  const key=hslGlobalSelectionKey(ui),region=hslVisibleRect(),revision=hslUI.overlayRevision;
  const image=document.getElementById('hsl-selection-overlay');
  if(image?.hslNativeKey===key&&image.hslNativeEdge===edge
    &&(!image.hslRegion||region&&region.x>=image.hslRegion.x&&region.y>=image.hslRegion.y
      &&region.x+region.width<=image.hslRegion.x+image.hslRegion.width+1e-9
      &&region.y+region.height<=image.hslRegion.y+image.hslRegion.height+1e-9))return null;
  // One GPU readout is allowed in flight. During a fast drag, the next
  // input can arrive before it completes. Keep the latest finished sample
  // for this gesture, but never cross a source, channel or release boundary.
  const dragSource=ui.gesture?hslGlobalSelectionKey(ui,true):null;
  return { index, selectionRecipe:native.readoutOnly?structuredClone(channel.recipe):null, opacity:channel.recipe.opacity, region, publish(atlas,alpha){
    if(revision!==hslUI.overlayRevision||!hslNativeChannel(ui,lane))return;
    if(key!==hslGlobalSelectionKey(ui)&&!(ui.gesture&&dragSource===hslGlobalSelectionKey(ui,true)))return;
    const r=atlas.region,region=r.x===0&&r.y===0&&r.width===1&&r.height===1?null:r;
    const accent=getComputedStyle(els.previewPrimaryPane).getPropertyValue('--accent').trim();
    if(hslPaintSelection(ui,region,atlas.width,atlas.height,ctx=>{
      const pixels=ctx.createImageData(atlas.width,atlas.height);
      for(let i=0;i<alpha.length;i++)pixels.data[i*4+3]=alpha[i];
      ctx.putImageData(pixels,0,0);
      ctx.globalCompositeOperation='source-in';ctx.fillStyle=accent;
      ctx.fillRect(0,0,atlas.width,atlas.height);
      ctx.globalCompositeOperation='source-over';
    },key,edge))hslUI.nativePaints++;
  }};
}

async function hslSettleGpuSelection(request){
  const {ui,revision}=request,lane=state.currentView,renderer=state.gpuPreview;
  const current=()=>revision===hslUI.overlayRevision&&lane===state.currentView&&!ui.gesture;
  try{
    await state.previewScheduler?.waitForSettle?.();
    if(!current())return;
    await state.gpuDraftInFlight;
    await renderer.hslOverlayReadback?.done;
    if(!current())return;
    const frame=state.acceptedPresentation,edge=frame?.processedLongEdge;
    if(hslNativeChannel(ui,lane)){
      if(edge&&!hslNativeOverlayRequest(lane,state.adjustments,edge))return;
      if(frame?.exact&&frame.lane===lane&&edge){
        await renderGpuDraft(lane,{tier:'refinement',longEdge:edge,
          reason:'hsl-selection-overlay',viewport:state.zoomMode==='custom',preservePicture:true});
        await renderer.hslOverlayReadback?.done;
        if(!current()||!hslNativeOverlayRequest(lane,state.adjustments,edge))return;
      }else if(state.previewScheduler&&(state.previewScheduler.settleTimer
          ||state.previewScheduler.settleAfterFrame||state.previewScheduler.settleTask
          ||state.previewScheduler.frameInFlight||state.previewScheduler.frame!==null)){
        return;
      }
    }
  }catch{ /* A refused GPU readout may still be sampled when settled. */ }
  // A zoom can retire the just-released draw before its overlay arrives.
  // The new viewport already requests the mask on its own Grade frame.
  if(current()&&hslNativeChannel(ui,lane)&&(state.zoomRefinementTimer||state.zoomRefinementInFlight
      ||(typeof pendingCustomZoom==='function'&&pendingCustomZoom())))return;
  if(current())return hslQueueCpuSelection({...request,nativeFallback:true});
}

function hslSelection(ui,{draft=false,force=false}={}){
  const button=ui.host.querySelector('[data-hsl-selection]');
  if(button.getAttribute('aria-pressed')!=='true'||!state.session||state.activeWorkflow!=='grade'||hslBypassed(ui)){hslClearSelection();return;}
  const exactKey=!draft&&ui.scope==='global'?hslGlobalSelectionKey(ui):null;
  if(!force&&exactKey!==null&&exactKey===hslUI.exactSelectionKey)return hslUI.selectionWork;
  hslUI.exactSelectionKey=exactKey;
  if(exactKey!==null)hslUI.selectionKey=exactKey;
  clearTimeout(hslUI.selectionTimer);clearTimeout(hslUI.viewportTimer);
  for(const panel of hslUI.panels)panel.host.querySelector('[data-hsl-selection]').setAttribute('aria-pressed',String(panel===ui));
  // Let an in-flight draft paint even if more pointer moves arrive. Keep
  // just the newest pending request, and fence drafts when settling or hiding.
  if(!draft)hslUI.overlayRevision++;
  const request={ui,draft,key:exactKey,revision:hslUI.overlayRevision,nativePaints:hslUI.nativePaints};
  if(hslNativeChannel(ui)){
    state.gpuPreview.hslOverlayRequest=hslNativeOverlayRequest;
    hslUI.pendingSelection=null;
    return draft?undefined:hslSettleGpuSelection(request);
  }
  return hslQueueCpuSelection(request);
}
function hslQueueCpuSelection(request){
  hslUI.pendingSelection=request;
  hslUI.selectionWork ||= hslDrainSelection();
  return hslUI.selectionWork;
}
async function hslDrainSelection(){
  try{
    while(hslUI.pendingSelection){
      const request=hslUI.pendingSelection;
      hslUI.pendingSelection=null;
      await hslRenderSelection(request);
    }
  }finally{hslUI.selectionWork=null;}
}
async function hslRenderSelection({ui,draft,key,revision,nativePaints,nativeFallback}){
  const isCurrent=()=>revision===hslUI.overlayRevision&&nativePaints===hslUI.nativePaints
    &&!hslBypassed(ui)&&(!hslNativeChannel(ui)||(nativeFallback&&!ui.gesture));
  if(!isCurrent())return;
  ui.selectionRequest=true;
  try{
    const data=await hslFetchStage(ui,[{x:.5,y:.5}],()=>{
      // A save can replace the optimistic document. Key the exact mask to
      // what is actually sent, not the state that first queued the request.
      if(key!==null)key=hslUI.exactSelectionKey=hslUI.selectionKey=hslGlobalSelectionKey(ui);
      return {selection_recipe:hslChannel(ui).recipe,selection_rect:ui.scope==='global'?hslVisibleRect():null,
        long_edge:draft&&ui.scope!=='global'?640:1600};
    },{draft,isCurrent});
    if(!data||!isCurrent())return;
    const image=document.createElement('img');image.src=data.selection_overlay;
    await image.decode();
    if(!isCurrent())return;
    ui.selectionRequest=false;
    hslPaintSelection(ui,data.selection_region,image.naturalWidth,image.naturalHeight,ctx=>{
      ctx.globalCompositeOperation='copy';ctx.drawImage(image,0,0);ctx.globalCompositeOperation='source-over';
    });
  }catch(error){
    // A draft may race a save revision. Keep the last good mask and let
    // the next draft or the settled request use the acknowledged revision.
    if(!draft&&isCurrent()){
      if(key===hslUI.exactSelectionKey)hslUI.exactSelectionKey=null;
      hslNotice(ui,error.message);
    }
  }finally{ui.selectionRequest=false;}
}

function hslWheelAnchors() {
  return [[1,0,0],[1,1,0],[0,1,0],[0,1,1],[0,0,1],[1,0,1]].map((rgb,i)=>{
    const lab=HDRHSL.toLab(rgb);
    return [HDRHSL.wrap(Math.atan2(lab[2],lab[1])*180/Math.PI),210+i*60];
  });
}
function hslWheelAngle(hue) {
  const anchors=hslWheelAnchors();anchors.push([anchors[0][0]+360,570]);
  let h=HDRHSL.wrap(hue);if(h<anchors[0][0])h+=360;
  const i=anchors.findIndex((v,i)=>i<6&&h>=v[0]&&h<=anchors[i+1][0]);
  const [a,b]=[anchors[i],anchors[i+1]];
  return a[1]+(h-a[0])/(b[0]-a[0])*(b[1]-a[1]);
}
function hslWheelHue(angle) {
  const anchors=hslWheelAnchors();anchors.push([anchors[0][0]+360,570]);
  const a=HDRHSL.wrap(angle-210)+210,i=Math.min(5,Math.floor((a-210)/60));
  return HDRHSL.wrap(anchors[i][0]+(a-anchors[i][1])/60*(anchors[i+1][0]-anchors[i][0]));
}
