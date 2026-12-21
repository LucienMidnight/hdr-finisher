/* Native base-select options expose focus while their picker is open. Keep
 * those previews out of the document/history until the picker commits. */
(function(root) {
  'use strict';
  function transaction({flush, read, preview, restore, commit}) {
    let baseline, latest, visible, ready=false, closed=false, touched=false;
    const show=value=>{
      if(value===undefined || value===visible) return;
      visible=value; touched=true;
      preview(baseline,value);
    };
    const pending=Promise.resolve(flush()).then(ok=>{
      if(ok===false) throw Error('The previous edit could not be saved.');
      baseline=read(); visible=baseline.value; ready=true;
      if(!closed) show(latest);
    });
    pending.catch(()=>{}); // Report flush failures on close, without an unhandled rejection.
    return {
      choose(value) { if(closed) return; latest=value; if(ready) show(value); },
      close(accept, value=latest) {
        if(closed) return pending;
        closed=true;
        const finish=()=>{
          if(touched) restore(baseline,visible!==baseline.value);
          if(accept && value!==undefined && value!==baseline.value) return commit(value);
        };
        return ready ? Promise.resolve(finish()) : pending.then(finish);
      },
    };
  }
  if(typeof module==='object') module.exports={transaction};
  root.HDRFilmSelectPreview={transaction};
  if(!root.document) return;

  root.bindFilmSelectPreview=function(control) {
    if(!control.matches('select[data-path^="current.film_look."]')) return false;
    let draft=null;
    const key=control.dataset.path.split('.').at(-1);
    const current=()=>state.session?.session_id;
    const trace=(operation,lane)=>{
      if(key==='film_stock') root.HDRDiagnostics?.event?.('grade','film_stock_selection',{
        operation,lane,generation:state.previewGeneration[lane],stock:state.adjustments[lane].film_look.film_stock
      });
    };
    function open() {
      if(draft || !state.session || control.disabled) return;
      const session=current(), lane=state.currentView, openingValue=control.value;
      draft=transaction({
        flush:()=>syncGlobalEditState(),
        read:()=>({value:openingValue, before:structuredClone(state.adjustments), session, lane}),
        preview:(base,value)=>{
          if(current()!==session || state.currentView!==lane) return;
          state.filmSelectDraft=base;
          state.adjustments=structuredClone(base.before);
          const film=state.adjustments[lane].film_look;
          if(value!==base.value) {
            if(key==='film_stock') HDRFilmCharacter.select(film,value);
            else HDRFilmCharacter.set(film,key,value);
          }
          if(lane==='sdr' && value!==base.value) state.adjustments.sdr.linked_to_hdr=false;
          invalidatePreview(lane,{markDirty:false});
          trace('preview',lane);
          debouncePreview(lane);
        },
        restore:(base,changedPicture)=>{
          if(state.filmSelectDraft===base) state.filmSelectDraft=null;
          if(current()!==session || state.currentView!==lane) return;
          state.adjustments=base.before;
          // Escape must retire a different picture. If focus already moved
          // back to the opening value, that render is the one we want to keep.
          if(changedPicture) invalidatePreview(lane,{markDirty:false});
          syncControlsFromState(); renderControlState();
          if(changedPicture) {
            trace('restore',lane);
            debouncePreview(lane);
          }
        },
        commit:value=>{
          if(current()!==session || state.currentView!==lane) return;
          beginGlobalEditGesture(control);
          commitAdjustmentValue(control.dataset.path,value);
          trace('commit',lane);
          endGlobalEditGesture(control);
        },
      });
    }
    function finish(accept,value) {
      const active=draft; draft=null;
      if(active) void active.close(accept,value).catch(error=>console.error(error));
    }
    control.addEventListener('focusin',event=>{
      if(event.target.tagName==='OPTION' && control.matches(':open')) {
        open(); draft?.choose(event.target.value);
      } else if(event.target===control && draft && !control.matches(':open')) finish(true);
    });
    control.addEventListener('focusout',()=>{
      requestAnimationFrame(()=>{if(draft && !control.matches(':open')) finish(true);});
    });
    document.addEventListener('pointerdown',event=>{
      if(draft && !control.contains(event.target)) finish(true);
    },true);
    control.addEventListener('keydown',event=>{
      if(event.key==='Escape' && draft) finish(false);
    },true);
    control.addEventListener('input',event=>{
      event.stopImmediatePropagation();
      if(draft) finish(true,control.value);
      else {
        beginGlobalEditGesture(control);
        commitAdjustmentValue(control.dataset.path,readControlValue(control));
        trace('commit',state.currentView);
        endGlobalEditGesture(control);
      }
    },true);
    return true;
  };
})(typeof window==='object' ? window : globalThis);
