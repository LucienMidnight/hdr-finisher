/* The batch owns Library identities, never the live Grade document. */
(() => {
  const model = {paths:[],photos:[],presets:[],draft:null,saved:null,version:0,job:null,starting:false,selected:new Set(),directory:"",grant:null,anchor:0,closedJob:null};
  const $ = id => document.getElementById(id);
  const node = (tag, text = "", cls = "") => { const e = document.createElement(tag); e.textContent=text; e.className=cls; return e; };
  const button = (text, fn) => { const b=node("button",text,"button-secondary"); b.type="button"; b.onclick=()=>Promise.resolve(fn()).catch(report); return b; };
  const help = (element, text) => { element.classList.add("tooltip-trigger"); element.dataset.tooltip=text; element.tabIndex=0; element.setAttribute("aria-description",text); return element; };
  const report = error => status.post({id:"batch-export",severity:"error",message:error.message||String(error)});
  async function api(url, data, method="POST", action=null) { const r=await fetch(url,data === undefined?{}:{method,headers:globalThis.HDRDiagnostics?.headers(action, {"Content-Type":"application/json"}) ?? {"Content-Type":"application/json"},body:JSON.stringify(data)}); const p=await r.json(); if(!r.ok) throw Error(typeof p.detail==="string"?p.detail:"Export request failed."); return p; }
  async function presetURL() { const directory=state.appPreferences?.folders?.presetSave || await desktop?.getDefaultPresetDirectory?.(); return `/api/export-presets${directory?`?directory=${encodeURIComponent(directory)}`:""}`; }
  function settings() { const s=currentExportSettings(); delete s.output_path; delete s.path_grant; delete s.overwrite; delete s.overwrite_target; delete s.edit_revision; delete s.editing_measurements; return s; }
  function capture() { if(!model.draft)return; const v=model.draft.versions[model.version]; v.settings=settings(); v.quality_preset=els.exportPreset.value; v.pattern=$("batch-pattern").value; v.subfolder=$("batch-subfolder").value; v.name=$("batch-version-name").value.trim()||`Version ${model.version+1}`; v.reference_white=Number($("batch-white").value)||null; model.draft.name=$("batch-preset-name").value.trim()||"Untitled preset"; $("batch-modified").textContent=JSON.stringify(model.draft)!==JSON.stringify(model.saved)?"Unsaved changes":""; example(); }
  function applyVersion() {
    const v=model.draft.versions[model.version], s=v.settings;
    const controls={format:"exportFormat",quality:"exportQuality",jpeg_gain_map_quality:"jpegGainMapQuality",jpeg_gain_map_scale:"jpegGainMapScale",avif_bit_depth:"avifBitDepth",avif_chroma_subsampling:"avifChromaSubsampling",avif_gain_map_quality:"avifGainMapQuality",avif_gain_map_scale:"avifGainMapScale",sdr_png_bit_depth:"sdrPngBitDepth",jpegxl_precision:"jpegxlPrecision",dithering:"exportDithering",metadata_policy:"exportMetadataPolicy"};
    for(const [key,id] of Object.entries(controls)) if(s[key]!=null&&els[id]) els[id].value=String(s[key]);
    els.jpegxlHighFidelity.checked=s.jpegxl_high_fidelity===true;
    for(const key of ["title","caption","creator","copyright"]) $("export-metadata-"+key).value=s.metadata_template?.[key]||"";
    $("export-metadata-strip-location").checked=s.metadata_strip_location===true;
    $("export-metadata-strip-serials").checked=s.metadata_strip_serials===true;
    els.jpegChromaSubsampling.value=s.jpeg_chroma_subsampling||"420"; els.jpegUltrahdrChromaSubsampling.value=s.jpeg_chroma_subsampling||"420";
    const f=s.output_finishing||{}; for(const [key,id] of Object.entries({resize_mode:"exportResizeMode",long_edge:"exportLongEdge",width:"exportWidth",height:"exportHeight",sharpening:"exportSharpening"}))if(f[key]!=null)els[id].value=String(f[key]);
    if(els.exportWithFrame)els.exportWithFrame.checked=s.export_with_frame!==false;
    const watermark=s.watermark||{};
    for(const [key,fallback] of Object.entries({mode:"off",text:"HDR Finisher",position:"bottom_right",size:4,opacity:1})) {
      $("export-watermark-"+key).value=key==="opacity"?(watermark[key]??fallback)*100:(watermark[key]??fallback);
    }
    els.exportPreventEnlargement.checked=f.prevent_enlargement!==false; if(els.exportGuaranteePeak)els.exportGuaranteePeak.checked=s.guarantee_hdr_peak===true; els.exportPreset.value=v.quality_preset||"custom";
    $("batch-pattern").value=v.pattern; $("batch-subfolder").value=v.subfolder; $("batch-version-name").value=v.name; $("batch-white").value=String(v.reference_white||"");
    if(typeof applyZoomGeometry==="function")applyZoomGeometry();window.HDRProofing?.invalidate();
    syncDimensionUnits(); renderFormatCards(); renderOutputFinishingControls(); updateExportAvailability(); els.exportQualityValue.textContent=els.exportQuality.value; els.jpegGainMapQualityValue.textContent=els.jpegGainMapQuality.value; els.avifGainMapQualityValue.textContent=els.avifGainMapQuality.value; example();
  }
  function syncDimensionUnits(){for(const id of ["export-long-edge","export-width","export-height"]){const input=$(id);input.style.width=`${Math.max(1,input.value.length)+0.5}ch`;}}
  function choose(preset) { model.draft=structuredClone(preset); model.saved=structuredClone(preset); model.version=0; $("batch-preset-name").value=preset.name; $("batch-modified").textContent=""; renderTabs(); applyVersion(); renderPresets(); renderGrid(); }
  function renderTabs() {
    const select=$("batch-version-select");
    select.replaceChildren(...model.draft.versions.map((v,i)=>new Option(v.name,String(i))));
    select.value=String(model.version);
  }
  let closeMenu;
  function menu(anchor, actions) {
    closeMenu?.();
    const popup=node("div","","window-menu-popover");popup.setAttribute("role","menu");
    anchor.setAttribute("aria-expanded","true");
    const dismiss=event=>{if(!popup.contains(event.target)&&!anchor.contains(event.target))close();};
    const close=()=>{popup.remove();anchor.setAttribute("aria-expanded","false");document.removeEventListener("pointerdown",dismiss);document.removeEventListener("keydown",keys);window.removeEventListener("resize",close);closeMenu=null;};
    const keys=event=>{
      const items=[...popup.querySelectorAll("button:not(:disabled)")],i=items.indexOf(document.activeElement);
      if(event.key==="Escape"){event.preventDefault();close();anchor.focus();}
      else if(["ArrowDown","ArrowUp","Home","End"].includes(event.key)){event.preventDefault();items[event.key==="Home"?0:event.key==="End"?items.length-1:(i+(event.key==="ArrowDown"?1:-1)+items.length)%items.length]?.focus();}
      else if(event.key==="Tab")close();
    };
    for(const [label,fn,disabled=false] of actions){const item=button(label,()=>{close();anchor.focus();return fn();});item.disabled=disabled;item.setAttribute("role","menuitem");popup.append(item);}
    document.body.append(popup);
    const rect=anchor.getBoundingClientRect();popup.style.position="fixed";popup.style.left=`${Math.max(8,Math.min(rect.right-popup.offsetWidth,window.innerWidth-popup.offsetWidth-8))}px`;popup.style.top=`${Math.min(rect.bottom+4,window.innerHeight-popup.offsetHeight-8)}px`;
    document.addEventListener("pointerdown",dismiss);document.addEventListener("keydown",keys);window.addEventListener("resize",close);closeMenu=close;popup.querySelector("button:not(:disabled)")?.focus();
  }
  function menuButton(label, actions){const b=button("…",()=>menu(b,actions()));b.className="top-icon-button";b.setAttribute("aria-label",label);b.title=label;b.setAttribute("aria-haspopup","menu");b.setAttribute("aria-expanded","false");return b;}
  async function namedSave(asNew=false){
    capture();const name=await HDRDialogs.prompt("Preset name",model.draft.name,{title:asNew?"Save settings as preset":"Save export preset",confirmLabel:"Save"});
    if(!name?.trim())return;$("batch-preset-name").value=name.trim();await save(asNew);
  }
  async function newPreset(){
    const name=await HDRDialogs.prompt("Preset name","New export preset",{title:"New export preset",confirmLabel:"Create"});if(!name?.trim())return;
    const version={name:"Version 1",pattern:"{filename}_{version}",subfolder:"",settings:settings(),quality_preset:els.exportPreset.value,reference_white:null};
    choose({id:crypto.randomUUID().replaceAll("-",""),name:name.trim(),versions:[version]});
    $("batch-modified").textContent="Unsaved changes";
  }
  function presetActions(){return [["New preset…",newPreset],["Save preset",()=>namedSave()],["Save current settings as preset…",()=>namedSave(true)],["Revert changes",()=>choose(model.saved)],["Rename preset…",()=>rename(model.draft)],["Duplicate preset",()=>duplicate(model.draft)],["Delete preset",()=>removePreset(model.draft),!model.presets.some(p=>p.id===model.draft?.id)]];}
  function versionActions(){return [["Add version",()=>{capture();const v=structuredClone(model.draft.versions[model.version]);v.name=`Version ${model.draft.versions.length+1}`;model.draft.versions.push(v);model.version=model.draft.versions.length-1;renderTabs();applyVersion();capture();}],
    ["Rename version…",async()=>{const name=await HDRDialogs.prompt("Version name",model.draft.versions[model.version].name,{title:"Rename output version",confirmLabel:"Rename"});if(name?.trim()){$("batch-version-name").value=name.trim();capture();renderTabs();}}],
    ["Remove version",()=>{capture();model.draft.versions.splice(model.version,1);model.version=0;renderTabs();applyVersion();capture();},model.draft.versions.length<2]];}
  function formatName(version) { return [...els.exportFormat.options].find(o=>o.value===version.settings.format)?.textContent || version.settings.format; }
  const HDR_FORMATS=["avif_gain_map","jpeg_ultrahdr","jpegxl_hdr"];
  // An SDR-only photo only loses something when the preset has an HDR version.
  function hdrSkipped(photo,versions=model.draft?.versions||[]){return !!photo.sdr_only&&versions.some(v=>HDR_FORMATS.includes(v.settings.format));}
  function largeAvifRisk(photo,versions=model.draft?.versions||[]){return Boolean(state.machineRamBytes>0&&state.machineRamBytes<16*1024**3&&(photo.megapixels||0)>50&&versions.some(v=>v.settings.format==="avif_gain_map"&&(v.settings.output_finishing?.resize_mode||"original")==="original"));}
  const OUTCOMES={exported:"Exported",renamed:"Renamed",skipped:"Skipped",failed:"Failed"};
  // The written file relative to the export folder, keeping its sub-folder.
  function writtenName(output,directory){if(!output)return "—";const unify=value=>String(value).replace(/\\/g,"/").replace(/\/+$/,"");const file=unify(output),folder=directory?unify(directory)+"/":"";const relative=folder&&file.toLowerCase().startsWith(folder.toLowerCase())?file.slice(folder.length):file.split("/").pop();return String(output).includes("\\")?relative.replace(/\//g,"\\"):relative;}
  function fileCount(photo) { return (model.draft?.versions||[]).filter(v=>!photo.sdr_only||!HDR_FORMATS.includes(v.settings.format)).length; }
  function renderPresets() {
    const presets=model.draft&&!model.presets.some(p=>p.id===model.draft.id)?[...model.presets,model.draft]:model.presets;
    $("batch-preset-list").replaceChildren(...presets.map(p=>{
      const row=node("div","","batch-preset-row"),b=button("",()=>choose(p));b.className="batch-preset";b.setAttribute("aria-pressed",String(p.id===model.draft?.id));
      b.append(node("strong",p.name),node("span",p.versions.map(formatName).join(" + ")));
      const actions=()=>[["Rename…",()=>rename(p)],["Duplicate",()=>duplicate(p)],["Delete",()=>removePreset(p)]];
      const more=menuButton(`Actions for ${p.name}`,actions);row.append(b,more);b.oncontextmenu=event=>{event.preventDefault();menu(more,actions());};return row;
    }));
  }
  async function loadPresets(){const p=await api(await presetURL());model.presets=p.presets;if(!model.draft)choose(model.presets.find(p=>p.id===localStorage.getItem("last-export-preset"))||{id:crypto.randomUUID().replaceAll("-",""),name:"My export",versions:[{name:"Version 1",pattern:"{filename}_{version}",subfolder:"",settings:settings(),quality_preset:els.exportPreset.value,reference_white:null}]});else renderPresets();}
  async function save(asNew=false){capture();if(asNew)model.draft.id=crypto.randomUUID().replaceAll("-","");const p=await api(await presetURL(),model.draft);choose(p);await loadPresets();}
  async function rename(p){
    const name=await HDRDialogs.prompt("Preset name",p.name,{title:"Rename export preset",confirmLabel:"Rename"});if(!name?.trim())return;
    if(p.id!==model.draft.id)choose(p);$("batch-preset-name").value=name.trim();await save();
  }
  async function duplicate(p){choose(p);model.draft.name=p.name+" copy";$("batch-preset-name").value=model.draft.name;await save(true);}
  async function removePreset(p){if(!await window.HDRDialogs.confirm(p.name,{title:"Delete export preset?",confirmLabel:"Delete",destructive:true}))return;const url=await presetURL();await api(url.replace("?",`/${p.id}?`)+(url.includes("?")?"":`/${p.id}`),{},"DELETE");model.draft=null;await loadPresets();}
  function example(){
    if(!model.draft)return;
    const photo=model.photos[0]||{source_path:"example.raw",copy_name:"Copy 1",rating:3};
    const version=model.draft.versions[model.version];
    try {
      const name=HDRExportPatterns.render(version.pattern,photo,1,version.name,model.draft.name);
      $("batch-example").textContent=`Example: ${version.subfolder?`${version.subfolder}/`:""}${name}${exportExtensionForFormat(version.settings.format)} · Invalid filename characters become _.`;
    }catch(error){$("batch-example").textContent=error.message;}
    const patternHelp=$("batch-pattern-help");patternHelp.dataset.tooltip=$("batch-example").textContent;patternHelp.setAttribute("aria-description",patternHelp.dataset.tooltip);
    $("batch-summary").textContent=`Each uses its last saved grade.${model.photos.some(p=>p.unsaved)?" Unsaved changes in Grade are not exported.":""}${model.photos.some(p=>hdrSkipped(p))?" HDR versions are skipped for SDR-only photos.":""}${model.photos.some(p=>p.hdr_compatibility==="unknown")?" HDR compatibility will be checked during export.":""}`;
    $("batch-footer-count").hidden=true;
    const files=model.photos.reduce((n,p)=>n+fileCount(p),0);
    $("batch-count").textContent=`${model.photos.length} ${model.photos.length===1?"photo":"photos"} · ${model.draft.versions.length} ${model.draft.versions.length===1?"version":"versions"} · ${files} ${files===1?"file":"files"}${model.selected.size?` · ${model.selected.size} selected`:""}`;
    const flagged=model.photos.filter(p=>p.unsaved||hdrSkipped(p)||largeAvifRisk(p)).length;
    $("batch-notice").hidden=!flagged;
    $("batch-notice").textContent=`${flagged} ${flagged===1?"photo needs":"photos need"} a look before exporting. Details are on each photo below.`;
    $("batch-empty").hidden=!!model.photos.length;
    $("batch-run").textContent=`Export ${files} ${files===1?"file":"files"}`;
    $("batch-footer-count").textContent=`${model.photos.length} ${model.photos.length===1?"photo":"photos"} · ${model.draft.versions.length} ${model.draft.versions.length===1?"version":"versions"} · ${files} ${files===1?"file":"files"}`;
    $("batch-run").disabled=!files||batchBusy();
  }

  function terminal(job){return ["finished","failed","cancelled"].includes(job.state);}
  function batchBusy() { return model.starting || Boolean(model.job && !terminal(model.job)); }
  function refuseBusyBatch() {
    if (!batchBusy()) return false;
    status.post({id: "batch-export-admission", severity: "attention", dismissible: true,
      message: model.starting ? "An export batch is starting." : "An export batch is already active. Use the controls on the Export page to resume or cancel it."});
    return true;
  }
  function selectPhoto(index,event={}) {
    const photo=model.photos[index]; if(!photo)return;
    if(event.shiftKey){if(!event.ctrlKey&&!event.metaKey)model.selected.clear();for(let i=Math.min(model.anchor,index);i<=Math.max(model.anchor,index);i++)model.selected.add(model.photos[i].path);}
    else {if(!event.ctrlKey&&!event.metaKey)model.selected.clear();if(model.selected.has(photo.path))model.selected.delete(photo.path);else model.selected.add(photo.path);model.anchor=index;}
    for(const tile of $("batch-grid").children)tile.setAttribute("aria-selected",String(model.selected.has(tile.dataset.path)));
    example();
  }
  function renderGrid(){
    const grid=$("batch-grid");if(!grid)return;
    // Keep decoded images and keyboard focus in place while progress is polled.
    const old=new Map([...grid.children].map(e=>[e.dataset.path,e]));
    const byPhoto=new Map();
    for(const result of model.job?.results||[]){
      let group=byPhoto.get(result.photo);
      if(!group)byPhoto.set(result.photo,group=[]);
      group.push(result);
    }
    const tiles=model.photos.map((p,index)=>{
      let row=old.get(p.path);
      if(!row){
        row=node("div","","batch-photo");row.dataset.path=p.path;row.tabIndex=0;row.setAttribute("role","option");
        const picture=node("div","","batch-picture"),canvas=node("canvas");canvas.hidden=true;
        picture.append(canvas);row.append(picture,node("div","","batch-caption"));
      }
      row.onclick=event=>selectPhoto(index,event);row.onkeydown=event=>{if([" ","Enter"].includes(event.key)){event.preventDefault();selectPhoto(index,event);}};
      row.setAttribute("aria-selected",String(model.selected.has(p.path)));
      const picture=row.firstChild;
      const caption=row.lastChild;caption.replaceChildren(node("strong",p.name+(p.copy_name?` · ${p.copy_name}`:"")),node("small",`${fileCount(p)} ${fileCount(p)===1?"file":"files"}`));
      for(const flag of [p.unsaved?"Unsaved changes in Grade · last saved grade used":"",hdrSkipped(p)?"SDR only · HDR version skipped":"",largeAvifRisk(p)?"Native AVIF above 50 MP may swap or fail under 16 GB RAM · resize or use HDR JPEG XL":""])if(flag)caption.append(node("span",flag,"batch-flag"));
      picture.querySelectorAll(".batch-badge,progress").forEach(e=>e.remove());
      const results=byPhoto.get(p.path)||[],active=model.job?.active_photo===p.path&&!terminal(model.job);
      const skipped=results.filter(r=>r.outcome==="skipped").length,failed=results.some(r=>r.outcome==="failed");
      const label=failed?"Failed":active?(model.job.stage||"Exporting…"):skipped?`${skipped} skipped`:results.length?"Done":"";
      if(label)picture.append(node("span",label,"batch-badge"));
      if(active){const meter=node("progress","","status-entry-progress batch-photo-progress");meter.max=100;meter.value=100*(model.job.photo_progress??((model.job.photo_completed||0)/Math.max(1,model.job.photo_total||model.draft.versions.length)));meter.setAttribute("aria-label",`Export progress for ${p.name}`);picture.append(meter);}
      return row;
    });
    if(tiles.length!==grid.children.length||tiles.some((e,i)=>e!==grid.children[i]))grid.replaceChildren(...tiles);
    syncTiles();
    example();
  }
  function renderJob(){
    const j=model.job,strip=$("batch-run-strip");strip.hidden=!j||model.closedJob===j.id;if(!j)return;
    const done=terminal(j),counts=Object.fromEntries(["exported","renamed","skipped","failed"].map(k=>[k,j.results.filter(r=>r.outcome===k).length]));
    $("batch-progress").textContent=done?`${j.state==="cancelled"?"Cancelled · ":""}${counts.exported+counts.renamed} ${counts.exported+counts.renamed===1?"file":"files"} exported · ${counts.renamed} renamed · ${counts.skipped} skipped${counts.failed?` · ${counts.failed} failed`:""}`:`${j.state==="paused"?"Paused · ":""}Exporting ${Math.min(j.completed+1,j.total)} of ${j.total} ${j.total===1?"file":"files"}`;
    $("batch-eta").textContent=done?"":[j.stage,j.estimated_seconds?`about ${remaining(j.estimated_seconds)} left`:""].filter(Boolean).join(" · ");
    $("batch-meter").hidden=done;$("batch-meter").max=100;$("batch-meter").value=100*overall(j);
    $("batch-pause").hidden=$("batch-cancel").hidden=done;$("batch-pause").textContent=j.state==="paused"?"Resume":"Pause";
    $("batch-reveal").hidden=$("batch-close").hidden=!done;
    $("batch-results").hidden=!done;
    appStatus(j,done,counts);
    $("batch-results").replaceChildren(...j.results.map(r=>{const item=node("li","","batch-result");item.append(node("span",writtenName(r.output_path,j.directory)),node("span",`${model.photos.find(p=>p.path===r.photo)?.name||r.photo} · ${r.version}`),node("span",(OUTCOMES[r.outcome]||r.outcome)+(r.renderer?` · ${r.renderer === "gpu+cpu" ? "GPU Clean Grain · CPU finishing and encoding" : r.renderer.toUpperCase()}`:"")+(r.fallback_reason?` · ${r.fallback_reason}`:"")+(r.grade_warning?` · Grade needs attention: ${r.grade_warning}`:"")+(r.reason?` · ${r.reason}`:""),`batch-outcome batch-outcome-${r.outcome}`));return item;}));
  }
  // The shared status bar shows export progress from any page.
  function appStatus(j,done,counts){
    const bar=window.HDRStatus;if(!bar)return;
    if(!done){bar.post({id:"batch-export",severity:"progress",message:`${j.state==="paused"?"Export paused":"Exporting"} ${Math.min(j.completed+1,j.total)} of ${j.total}${j.stage&&j.state!=="paused"?` · ${j.stage}`:""}${j.estimated_seconds?` · about ${remaining(j.estimated_seconds)} left`:""}`,progress:100*overall(j),progressLabel:"Overall export progress",showProgressImmediately:j.total>1||j.state==="paused",actions:[
      {label:j.state==="paused"?"Resume the current export":"Pause the current export",icon:j.state==="paused"?"player-play":"player-pause",run:()=>control(j.state==="paused"?"resume":"pause",j.id).catch(report)},
      {label:"Cancel the current export",icon:"ban",run:()=>control("cancel",j.id).catch(report)}]});return;}
    if(bar.get("batch-export")?.severity!=="progress")return;
    const written=counts.exported+counts.renamed;
    bar.post({id:"batch-export",severity:counts.failed||j.state==="failed"?"attention":"success",message:`${j.state==="cancelled"?"Export cancelled":"Export finished"} · ${written} ${written===1?"file":"files"}${counts.failed?` · ${counts.failed} failed`:""}`,dismissible:!!counts.failed});
  }
  // Live progress from the export's own stages; finished files before the first report.
  function overall(j){return Number.isFinite(j.progress)?j.progress:j.completed/Math.max(1,j.total);}
  function remaining(seconds){return seconds<60?`${seconds}s`:`${Math.round(seconds/60)} min`;}
  // Observation changes demand, while progress polls only update badges.
  const tileJobs=new Map();
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      const job=tileJobs.get(entry.target);if(!job)continue;
      job.visible=entry.isIntersecting&&document.body.dataset.workflow==="export";
      if(!job.visible){job.controller?.abort();job.controller=null;continue;}
      startTile(entry.target,job);
    }
  });
  function startTile(row,job){
    if(job.done||job.controller||!job.visible)return;
    const owner=$("library-frame")?.contentWindow,tiles=owner?.HDRLibraryLiveTiles;
    if(!tiles){setTimeout(()=>{if(row.isConnected)startTile(row,job);},100);return;}
    const controller=new AbortController();job.controller=controller;
    const current=()=>row.isConnected&&job.visible&&!controller.signal.aborted&&document.body.dataset.workflow==="export";
    tiles.draw(row.dataset.path,row.querySelector("canvas"),controller.signal,current,false).then(meta=>{
      if(current()&&meta){job.done=true;row.firstChild.classList.remove("failed");}
    }).catch(error=>{if(current()){row.firstChild.classList.add("failed");row.firstChild.setAttribute("aria-label",error.message);}})
      .finally(()=>{if(job.controller===controller)job.controller=null;});
  }
  function syncTiles(){
    for(const [row,job] of tileJobs)if(!row.isConnected){job.controller?.abort();observer.unobserve(row);tileJobs.delete(row);}
    for(const row of $("batch-grid")?.children||[]){
      if(!tileJobs.has(row)){const job={visible:false,done:false,controller:null};tileJobs.set(row,job);observer.observe(row);}
    }
  }
  window.addEventListener("hdrfinisher:webgpulost",()=>{
    for(const [row,job] of tileJobs){job.controller?.abort();job.controller=null;job.done=false;row.querySelector("canvas").hidden=true;startTile(row,job);}
  });
  let photoRequest=0;
  async function setPhotos(paths){
    const request=++photoRequest;
    const next=[...new Set(paths)],changed=JSON.stringify(next)!==JSON.stringify(model.paths);
    model.paths=next;
    const result=await api("/api/batch-export/photos",{paths:next});
    if(request!==photoRequest)return false;
    model.photos=result.photos;
    if(changed){model.directory=sourceDirectory();model.grant=null;$("batch-directory").value=model.directory;$("batch-directory").title=model.directory;}
    model.selected.clear();model.anchor=0;renderGrid();return true;
  }
  function sourceDirectory(){const source=model.photos[0]?.source_path||"";return source.slice(0,Math.max(source.lastIndexOf("/"),source.lastIndexOf("\\"))+1);}
  async function authorizeDirectory(){
    if(!desktop||!model.directory)return;
    if(model.directory.replace(/[\\/]+$/,"")===sourceDirectory().replace(/[\\/]+$/,"") ){
      const selected=await desktop.defaultBatchExportDirectory(model.paths[0]);model.directory=selected.path;model.grant=selected.grant;$("batch-directory").value=model.directory;$("batch-directory").title=model.directory;
    }else if(!model.grant)await folder();
  }
  async function folder(){const selected=await desktop?.chooseBatchExportDirectory?.(model.directory);if(selected){model.directory=selected.path;model.grant=selected.grant;}else if(!desktop)model.directory=$("batch-directory").value;$("batch-directory").value=model.directory;$("batch-directory").title=model.directory;return selected;}
  async function run(preset=model.draft, paths=model.paths) {
    if (refuseBusyBatch()) return false;
    // Reserve the job slot before a folder picker, confirmation or request can
    // yield to another Export or Quick export action.
    model.starting = true;
    try {
      status.clear("batch-export-admission");
      capture();
      example();
      if (!paths.length) throw Error("Add photos from the Library before exporting.");
      if (!model.directory) await folder();
      if (!model.directory) return false;
      if (desktop) {
        await authorizeDirectory();
        if (!model.grant) return false;
      }
      if (model.photos.some(p=>p.unsaved) && !await HDRDialogs.confirm("The photo open in Grade has unsaved changes. This batch exports its last saved grade.",
        {title:"Export saved grades",confirmLabel:"Export"})) return false;
      const job = await api("/api/batch-export", {paths, preset, directory:model.directory, path_grant:model.grant}, "POST", {id:crypto.randomUUID()});
      model.grant = null;
      publishJob(job);
      void poll(job.id);
      localStorage.setItem("last-export-preset", preset.id);
      return true;
    } finally {
      model.starting = false;
      example();
    }
  }

  function publishJob(job) {
    model.job = job;
    window.dispatchEvent(new CustomEvent("batch-export-activity", {detail:job}));
    renderJob();
    renderGrid();
  }

  async function poll(id) {
    const before = model.job;
    if (!before || before.id !== id || terminal(before)) return;
    try {
      const job = await api(`/api/batch-export/${id}`);
      // Identity also fences the response from an intervening pause, resume
      // or cancel acknowledgement for the same job.
      if (model.job === before && job.id === id) {
        status.clear("batch-export-poll");
        publishJob(job);
      }
    } catch (error) {
      if (model.job?.id === id && !terminal(model.job))
        status.post({id:"batch-export-poll", severity:"attention", message:error.message, dismissible:true});
    } finally {
      if (model.job?.id === id && !terminal(model.job)) setTimeout(() => void poll(id), 500);
    }
  }

  let controlling = null;
  async function control(action, id = model.job?.id) {
    if (!id || controlling === id || model.job?.id !== id || terminal(model.job)) return;
    controlling = id;
    try {
      const job = await api(`/api/batch-export/${id}`, {action});
      if (model.job?.id === id && !terminal(model.job) && job.id === id) publishJob(job);
    } finally {
      if (controlling === id) controlling = null;
    }
  }
  function view(grid){
    const gridButton = $("batch-view-grid");
    if (gridButton) {
      const host = document.querySelector(grid ? ".batch-header .batch-tools" : ".viewer-tools");
      host?.prepend(gridButton);
      gridButton.classList.toggle("batch-preview-grid-toggle", !grid);
    }
    document.body.classList.toggle("batch-export-grid",grid);$("batch-grid").hidden=!grid;$("batch-empty").hidden=!!model.photos.length;$("batch-grid-panel").classList.toggle("batch-preview",!grid);for(const kind of ["grid","preview"]){const b=$("batch-view-"+kind);b.classList.toggle("active",grid===(kind==="grid"));b.setAttribute("aria-pressed",String(grid===(kind==="grid")));}}
  async function open(paths=[],options={}){await init();if(!await setPhotos(paths))return;activateWorkflowTab("export",{focus:true,batch:true});view(options.fromLibrary!==false);}
  async function quick(paths){
    if (refuseBusyBatch()) return;
    await init();
    if (refuseBusyBatch() || !await setPhotos(paths) || refuseBusyBatch()) return;
    const dialog = node("dialog", "", "application-dialog app-dialog batch-quick-dialog");
    const heading = node("h2", "Quick export…");
    heading.id = "batch-quick-title";
    dialog.setAttribute("aria-labelledby", heading.id);
    dialog.addEventListener("close", () => dialog.remove(), { once: true });

    const select = help(node("select"), "Choose which versions to export from each photo’s last saved grade.");
    select.setAttribute("aria-label", "Export preset");
    for (const preset of model.presets) select.append(new Option(preset.name, preset.id));
    const last = localStorage.getItem("last-export-preset");
    select.value = model.presets.find(p => p.id === last)?.id || model.presets[0]?.id || "";
    const selectedPreset = () => model.presets.find(p => p.id === select.value);
    const examples = node("p"), note = node("p");
    note.setAttribute("aria-live", "polite");

    const destination = help(node("input"), "Exported files go here. Each version may use its own subfolder.");
    destination.setAttribute("aria-label", "Destination folder");
    destination.value = model.directory;
    destination.readOnly = !!desktop;
    const folderRow = node("div", "", "directory-picker-row");
    folderRow.append(destination, button("Choose folder…", async () => {
      await folder();
      destination.value = model.directory;
    }));
    const start = button("Export", async () => {
      const preset = selectedPreset();
      if (!preset) return;
      if (!refuseBusyBatch()) {
        model.directory = destination.value;
        await run(preset, paths);
      }
      dialog.close();
    });
    function describe() {
      const preset = selectedPreset();
      start.disabled = !preset;
      examples.textContent = preset ? preset.versions.map(version => {
        const prefix = version.subfolder ? `${version.subfolder}/` : "";
        const example = HDRExportPatterns.render(version.pattern, model.photos[0] || {source_path:"example.raw"}, 1, version.name, preset.name);
        return `${version.name}: ${prefix}${example}${exportExtensionForFormat(version.settings.format)}`;
      }).join("\n") : "Create an export preset on the Export page first.";
      const messages = [`${model.photos.length} ${model.photos.length === 1 ? "photo" : "photos"}. Each uses its last saved grade.`];
      if (model.photos.some(p => p.unsaved)) messages.push("Unsaved changes in Grade will not be exported.");
      if (preset && model.photos.some(p => hdrSkipped(p, preset.versions))) messages.push("HDR versions are skipped for SDR-only photos.");
      if (model.photos.some(p => p.hdr_compatibility === "unknown")) messages.push("HDR compatibility will be checked during export.");
      note.textContent = messages.join(" ");
    }
    select.onchange = describe;
    describe();

    const header = node("div", "", "application-dialog-header");
    const content = node("div", "", "app-dialog-content");
    const actions = node("div", "", "app-dialog-actions");
    header.append(heading);
    content.append(select, examples, folderRow, note);
    actions.append(button("Open Export page", async () => {
      await open(paths);
      dialog.close();
    }), button("Cancel", () => dialog.close()), start);
    dialog.append(header, content, actions);
    document.body.append(dialog);
    dialog.showModal();
  }
  let initializing;
  function init(){return initializing ||= buildUI();}
  async function buildUI(){document.body.classList.add("batch-export-ready");const rail=node("aside","","batch-preset-rail panel");rail.id="batch-preset-rail";
    const railHead=node("div","","workflow-rail-header");const collapse=button("",()=>{
      const collapsed=document.body.classList.toggle("batch-presets-collapsed");
      collapse.setAttribute("aria-expanded",String(!collapsed));
      collapse.setAttribute("aria-label",collapsed?"Expand export presets":"Collapse export presets");
      collapse.title=collapsed?"Expand export presets":"Collapse export presets";
      scheduleLayoutSettled();
    });
    collapse.id="batch-presets-collapse";collapse.className="source-rail-expand panel-collapse-button";
    collapse.setAttribute("aria-expanded","true");collapse.setAttribute("aria-label","Collapse export presets");collapse.setAttribute("aria-controls","batch-preset-list");collapse.title="Collapse export presets";
    railHead.append(node("h2","Export Presets","panel-title"),menuButton("Export preset actions",presetActions),collapse);
    const list=node("div");list.id="batch-preset-list";const name=node("input");name.id="batch-preset-name";name.hidden=true;
    const modified=node("p","","helper");modified.id="batch-modified";modified.setAttribute("aria-live","polite");rail.append(railHead,list,name,modified);document.body.append(rail);
    const sheet=$("export-sheet"),scroll=node("div","","batch-settings-scroll control-panel-scroll");sheet.querySelector(".panel-title").textContent="Export Settings";
    sheet.append(scroll);
    const section=(title,id)=>{const e=node("details","","batch-settings-section");if(id)e.id=id;e.open=true;const summary=node("summary"),body=node("div","","batch-settings-body");summary.append(node("h2",title,"export-section-title"));e.append(summary,body);scroll.append(e);return body;};
    const field=(label,control)=>{const l=node("label","","batch-setting-row");l.append(node("span",label),control);return l;};
    const editor=section("Output version","batch-preset-editor"),tabs=node("div","","batch-version-row");tabs.id="batch-versions";
    const select=node("select");select.id="batch-version-select";select.setAttribute("aria-label","Output version");select.onchange=()=>{capture();model.version=Number(select.value);applyVersion();};
    select.dataset.tooltip="Choose which output version to edit. Export writes all versions.";
    const versionName=node("input");versionName.id="batch-version-name";versionName.hidden=true;
    help(editor.parentElement.querySelector("summary"),"Each output version creates a separate file from the same saved photo edits, with its own export settings (format, size and naming). Changes here affect only the selected version. Export creates all versions.");
    tabs.append(select,menuButton("Output version actions",versionActions));editor.append(tabs,versionName);
    const formatSection=els.exportFormat.closest("section"),profileSection=els.exportPreset.closest("section");
    const format=section("Format & quality");format.append(field("Format",els.exportFormat),field("Quality profile",els.exportPreset),els.exportQualityRow,els.jpegxlFidelitySettings,els.exportFormatNote,$("export-preset-note"));formatSection.remove();profileSection.remove();
    els.exportFormat.setAttribute("aria-label","Format");els.exportFormat.removeAttribute("aria-labelledby");els.exportPreset.setAttribute("aria-label","Quality profile");els.exportPreset.removeAttribute("aria-labelledby");
    const finishing=section("Size & sharpening");
    const resizeField=field("Resize",els.exportResizeMode);
    resizeField.firstElementChild.dataset.tooltip="Keep cropped size, set longest edge, or fit within width and height.";
    finishing.append(resizeField);
    const dimensionInputs=new Map(["export-long-edge","export-width","export-height"].map(id=>[id,$(id)]));
    for(const [id,label] of [["export-long-edge","Long edge"],["export-width","Width"],["export-height","Height"]]){
      const input=dimensionInputs.get(id),unit=node("span","","batch-unit-field"),suffix=node("span","px");suffix.setAttribute("aria-hidden","true");unit.append(input,suffix);
      const row=field(label,unit);input.setAttribute("aria-label",`${label} in pixels`);input.addEventListener("input",syncDimensionUnits);
      if(id==="export-long-edge"){$("export-long-edge-row").replaceChildren(row);finishing.append($("export-long-edge-row"));}
      else {if(id==="export-width")$("export-fit-row").replaceChildren();$("export-fit-row").append(row);}
    }
    finishing.append($("export-fit-row"));
    const framed=els.exportWithFrame.closest("label"),framingNote=$("export-framing-note");framingNote.hidden=true;
    framed.replaceChildren(help(node("span","Export with frame"),framingNote.textContent),els.exportWithFrame);framed.classList.add("batch-setting-row");finishing.append(framed,framingNote);
    const prevent=els.exportPreventEnlargement.closest("label");prevent.replaceChildren(node("span","Prevent enlargement"),els.exportPreventEnlargement);prevent.classList.add("batch-setting-row");finishing.append(prevent,field("Output sharpening",els.exportSharpening),$("export-sharpening-note"));
    const watermarkSection=section("Text watermark");
    const watermarkFields=$("export-watermark-mode").closest("fieldset");
    watermarkFields.querySelector("legend").remove();
    for(const label of [...watermarkFields.querySelectorAll("label")]) {
      const control=label.querySelector("input,select");
      watermarkSection.append(field(label.firstChild.textContent.trim(),control));
    }
    watermarkSection.append(watermarkFields.querySelector(".helper"));
    const naming=section("File naming"),pattern=node("input");pattern.id="batch-pattern";pattern.value="{filename}_{version}";pattern.setAttribute("aria-label","File name pattern");
    pattern.dataset.tooltip="Filename template for this version. Hover the label for a live example.";
    const patternRow=node("div","","batch-pattern-row"),tokens=node("select");tokens.setAttribute("aria-label","Insert filename token");tokens.append(new Option("Insert token…",""));
    tokens.dataset.tooltip="Insert a photo detail or sequence number into the file name.";
    for(const token of ["filename","copy","sequence:3","date:YYYYMMDD","rating","version","preset"])tokens.append(new Option(`{${token}}`,token));
    tokens.onchange=()=>{if(!tokens.value)return;pattern.setRangeText(`{${tokens.value}}`,pattern.selectionStart,pattern.selectionEnd,"end");tokens.value="";pattern.focus();capture();};
    const patternLabel=help(node("label","File name pattern"),"Filename preview");patternLabel.id="batch-pattern-help";patternLabel.htmlFor=pattern.id;
    patternRow.append(patternLabel,pattern,tokens);const exampleText=node("p","","helper");exampleText.id="batch-example";exampleText.hidden=true;pattern.setAttribute("aria-describedby",exampleText.id);naming.append(patternRow,exampleText);
    const advanced=els.jpegAdvancedSettings;advanced.classList.add("batch-settings-section");advanced.querySelector(":scope > summary").textContent="Advanced settings";scroll.append(advanced);
    const body=advanced.querySelector(".advanced-settings-body"),codec=node("details","","batch-advanced-group");codec.append(node("summary","Codec"));
    const codecBody=node("div","","batch-advanced-body");for(const child of [...body.children])if(child.id!=="export-metadata-policy-field"&&child.id!=="export-reference-white")codecBody.append(child);codec.append(codecBody);
    const subgroup=(title,...children)=>{const d=node("details","","batch-advanced-group"),b=node("div","","batch-advanced-body");d.append(node("summary",title));b.append(...children);d.append(b);return d;};
    const white=node("select");white.id="batch-white";white.append(new Option("Photo's saved reference white",""),new Option("100 nits","100"),new Option("203 nits","203"));
    white.dataset.tooltip="Keep each photo's saved HDR reference white or override for this version.";
    const subfolder=node("input");subfolder.id="batch-subfolder";subfolder.value="";
    subfolder.dataset.tooltip="Optional subfolder inside the destination for this output version.";
    body.replaceChildren(codec,subgroup("Metadata",$("export-metadata-policy-field")),subgroup("Reference white",field("Reference white",white),$("export-reference-white")),subgroup("Subfolder",field("Subfolder",subfolder)));
    const footer=node("section","","batch-export-footer");footer.append(node("h2","Destination","export-section-title"));const dest=node("input");dest.id="batch-directory";dest.readOnly=!!desktop;dest.setAttribute("aria-label","Destination folder");dest.onchange=()=>{dest.title=dest.value;model.directory=dest.value;model.grant=null;};
    const destRow=node("div","","directory-picker-row");destRow.append(dest,button("Browse…",folder));const footerCount=node("p","","helper");footerCount.id="batch-footer-count";const summary=node("p","","helper");summary.id="batch-summary";
    const runButton=button("Export files",()=>run());runButton.id="batch-run";runButton.className="button-primary";footer.append(destRow,footerCount,summary,runButton);sheet.append(footer);
    runButton.dataset.tooltip="Export every listed photo from saved edits only. SDR-only photos skip HDR versions.";
    sheet.querySelector(".export-settings").remove();sheet.querySelector(".sheet-actions").remove();
    const panel=node("section","","batch-grid-panel panel");panel.id="batch-grid-panel";
    const header=node("div","","batch-header"),title=node("div","","batch-heading"),count=node("span","","helper");count.id="batch-count";title.append(node("h2","Export Batch","panel-title"),count);
    const batchActionTips = {
      "Add Library selection": "Add currently selected Library photos to this export batch.",
      "Select all": "Select every photo in the batch list.",
      "Remove": "Remove selected photos from the batch list. Keeps files on disk.",
      "Clear": "Clear the batch list. Photos and grades on disk stay untouched.",
      "pause": "Pause or resume the active batch export.",
      "cancel": "Cancel remaining exports. Already finished files stay saved.",
      "reveal": "Show exported files in your system file manager.",
    };
    const tools=node("div","","batch-tools");
    for(const [kind,icon] of [["grid","M4 4h6v6h-6z M14 4h6v6h-6z M4 14h6v6h-6z M14 14h6v6h-6z"],["preview","M4 4h16v11h-16z M4 19h3 M10.5 19h3 M17 19h3"]]){const b=button("",()=>view(kind==="grid"));b.id="batch-view-"+kind;b.className="tool-button";b.setAttribute("aria-label",kind==="grid"?"Grid":"Preview");b.title=kind==="grid"?"Grid":"Preview";const svg=document.createElementNS("http://www.w3.org/2000/svg","svg"),path=document.createElementNS(svg.namespaceURI,"path");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");path.setAttribute("d",icon);svg.append(path);b.append(svg);tools.append(b);}
    for(const [label,fn] of [["Add Library selection",()=>window.dispatchEvent(new CustomEvent("batch-export-add-selection"))],["Select all",()=>{model.selected=new Set(model.photos.map(p=>p.path));renderGrid();}],["Remove",()=>setPhotos(model.paths.filter(p=>!model.selected.has(p)))],["Clear",()=>setPhotos([])]]){const b=button(label,fn);b.className="tool-button";b.title=batchActionTips[label];b.setAttribute("aria-label",label);if(label==="Add Library selection")b.classList.add("batch-add-selection");tools.append(b);}
    header.append(tools);const statusbar=node("div","","batch-statusbar");statusbar.append(title);const notice=node("p","","batch-notice");notice.id="batch-notice";notice.hidden=true;
    const grid=node("div");grid.id="batch-grid";grid.setAttribute("role","listbox");grid.setAttribute("aria-label","Photos in this batch");grid.setAttribute("aria-multiselectable","true");
    grid.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="a"){e.preventDefault();model.selected=new Set(model.paths);renderGrid();}};
    const empty=node("p","Add a Library selection, or open a photo in Grade to add it here.","helper batch-empty");empty.id="batch-empty";
    const strip=node("section","","batch-run-strip");strip.id="batch-run-strip";strip.hidden=true;
    const line=node("div","","batch-run-line"),progress=node("strong"),eta=node("span","","helper"),actions=node("div","","batch-tools");progress.id="batch-progress";progress.setAttribute("aria-live","polite");eta.id="batch-eta";
    for(const [id,label,fn] of [["pause","Pause",()=>control(model.job?.state==="paused"?"resume":"pause")],["cancel","Cancel",()=>control("cancel")],["reveal","Show in Explorer",()=>desktop?.revealPath?.(model.job?.results.find(r=>r.output_path)?.output_path)],["close","Close",()=>{model.closedJob=model.job?.id;renderJob();}]]){const b=button(label,fn);b.id="batch-"+id;if(batchActionTips[id])b.title=batchActionTips[id];actions.append(b);}
    line.append(progress,eta,actions);const meter=node("progress","","status-entry-progress");meter.id="batch-meter";meter.setAttribute("aria-label","Overall export progress");const results=node("ul");results.id="batch-results";strip.append(line,meter,results);scroll.append(strip);panel.append(header,notice,grid,empty,statusbar);document.body.append(panel);view(true);
    $("export-sheet").addEventListener("change",()=>capture());$("export-sheet").addEventListener("input",()=>capture());placeStatusDock();await loadPresets();}
  // Keep one live dock. Library reserves its row inside the iframe; the parent
  // overlays that row so status actions and tooltips stay in their owning document.
  const statusDock = $("viewer-status-dock");
  const statusDockSlot = document.createComment("viewer status dock slot");
  statusDock.before(statusDockSlot);
  const libraryFrame = $("library-frame");
  const libraryHost = $("library-host");
  let libraryStatusRow = null;
  const libraryStatusObserver = new ResizeObserver(()=>placeStatusDock());
  libraryStatusObserver.observe(libraryHost);
  function prepareLibraryStatus(){
    const doc = libraryFrame.contentDocument;
    const footer = doc?.querySelector(".library-footer");
    if(!footer)return;
    libraryStatusRow = doc.createElement("div");
    libraryStatusRow.className = "shared-status-row";
    libraryStatusRow.style.cssText = "height:var(--status-bar-h);flex:0 0 var(--status-bar-h)";
    libraryStatusRow.hidden = true;
    footer.before(libraryStatusRow);
    libraryStatusObserver.observe(footer);
    libraryStatusObserver.observe(libraryStatusRow);
    // An iframe top layer cannot cover an overlay in its parent document.
    // Keep the reserved row, but remove that overlay while a modal/menu is open.
    new MutationObserver(placeStatusDock).observe(doc.body, {
      attributes: true, attributeFilter: ["open", "data-floating-surface"], childList: true, subtree: true,
    });
    placeStatusDock();
  }
  libraryFrame.addEventListener("load",prepareLibraryStatus);
  if(libraryFrame.contentDocument?.readyState==="complete")prepareLibraryStatus();
  function placeStatusDock(){
    const inLibrary = document.body.dataset.workflow==="import";
    if(libraryStatusRow)libraryStatusRow.hidden=!inLibrary || document.body.classList.contains("library-review");
    statusDock.classList.toggle("library-status-dock",inLibrary);
    statusDock.style.visibility = inLibrary && libraryFrame.contentDocument?.querySelector("dialog:modal, [data-floating-surface]:popover-open")
      ? "hidden" : "";
    const panel = $("batch-grid-panel");
    if(inLibrary && libraryStatusRow){
      if(statusDock.parentElement!==libraryHost)libraryHost.append(statusDock);
      const rect=libraryStatusRow.getBoundingClientRect(),frame=libraryFrame.getBoundingClientRect();
      statusDock.style.left=`${frame.left+rect.left}px`;
      statusDock.style.top=`${frame.top+rect.top}px`;
      statusDock.style.width=`${rect.width}px`;
      return;
    }
    statusDock.style.left=statusDock.style.top=statusDock.style.width="";
    if(document.body.dataset.workflow==="export" && panel) panel.insertBefore(statusDock,panel.querySelector(".batch-statusbar"));
    else statusDockSlot.after(statusDock);
  }
  new MutationObserver(()=>{
    placeStatusDock();
    for(const [row,job] of tileJobs){
      if(document.body.dataset.workflow!=="export"){job.visible=false;job.controller?.abort();job.controller=null;}
      else {observer.unobserve(row);observer.observe(row);}
    }
    if(document.body.dataset.workflow==="export")init().then(async()=>{if(!model.paths.length&&window.HDRGradeSaving?.item()){if(await setPhotos([window.HDRGradeSaving.item()]))view(false);}}).catch(report);}).observe(document.body,{attributes:true,attributeFilter:["data-workflow"]});
  new MutationObserver(placeStatusDock).observe(document.body,{attributes:true,attributeFilter:["class"]});
  window.batchExport={open,quick,reveal:path=>desktop?.revealPath?.(path),activity:()=>model.job,add:paths=>setPhotos([...model.paths,...paths]),control};
})();
