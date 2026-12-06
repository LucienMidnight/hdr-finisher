/* One persistent RAM grant channel per Library window. Waiting is not failure. */
(function(root){
  "use strict";
  const cancelled=()=>new DOMException("Cancelled","AbortError");
  const SETTLE_MS=2500, RENEW_MS=400, TTL_MS=1200;
  const foregroundYield=()=>Object.assign(Error("Library yielded to Grade foreground."),{
    foregroundYield:true,libraryRequeue:true,libraryYield:true
  });
  // Local mirror only. Admission and expiration are owned by the Python
  // scheduler. A versioned same-origin hint closes the round-trip gap.
  function createForeground({now=Date.now,timer=setTimeout,clear=clearTimeout}={}){
    const local=new Map(), versions=new Map(), listeners=new Set(), waiters=new Set();
    let server=new Map(), expiry=null, held=false;
    function refresh(){
      if(expiry!==null)clear(expiry);
      const time=now(), deadlines=[];
      for(const map of [local,server])for(const [owner,value] of map){
        if(value.until<=time)map.delete(owner);
        else deadlines.push(value.until);
      }
      expiry=deadlines.length ? timer(refresh,Math.max(1,Math.min(...deadlines)-time)) : null;
      const active=deadlines.length>0;
      if(active===held)return;
      held=active;
      for(const notify of listeners)notify(active);
      if(!held)for(const wake of [...waiters])wake();
    }
    function receive(value){
      const {owner,version,active,until}=value;
      if(version<=(versions.get(owner)||0)||version<(server.get(owner)?.version||0))return;
      versions.set(owner,version);
      server.delete(owner);
      if(active&&until>now())local.set(owner,{version,until});
      else local.delete(owner);
      refresh();
    }
    function snapshot(tickets){
      server=new Map();
      for(const {owner,version,ttl_ms} of tickets){
        const known=versions.get(owner)||0;
        if(version<known)continue;
        if(version===known && !local.has(owner))continue;
        if(version>known)local.delete(owner);
        server.set(owner,{version,until:now()+ttl_ms});
      }
      refresh();
    }
    function wait(signal){
      if(signal?.aborted)return Promise.reject(cancelled());
      if(!held)return Promise.resolve();
      return new Promise((resolve,reject)=>{
        const done=()=>{waiters.delete(wake);signal?.removeEventListener("abort",stop);};
        const wake=()=>{done();resolve();};
        const stop=()=>{done();reject(cancelled());};
        waiters.add(wake);signal?.addEventListener("abort",stop,{once:true});
      });
    }
    function check(stage,path){
      if(held)throw foregroundYield();
      if(stage)root.HDRLibraryForegroundCheckpoint?.({stage,path,at:performance.now()});
    }
    async function retry(task,signal){
      for(;;){
        await wait(signal);
        try{return await task();}catch(error){if(!error.foregroundYield||signal?.aborted)throw error;}
      }
    }
    return {receive,snapshot,wait,check,retry,active:()=>held,subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);}};
  }
  // One Grade page renews its ticket only while there is an in-flight
  // foreground operation, or a recent interaction/completion. Releases
  // revoke existing work handles, which cannot resurrect it on return.
  function createGradeForeground({send,eligible,owner,now=Date.now,timer=setTimeout,clear=clearTimeout}){
    let version=0, idle=0, renewal=null, active=false, sentAt=-Infinity;
    const work=new Set();
    const publish=next=>{
      active=next;sentAt=now();
      send({owner,version:++version,active,until:next?sentAt+TTL_MS:sentAt});
    };
    function update(){
      if(renewal!==null){clear(renewal);renewal=null;}
      const time=now();
      const wanted=eligible()&&(work.size>0||idle>time);
      if(wanted!==active||(wanted&&time-sentAt>=RENEW_MS))publish(wanted);
      if(wanted)renewal=timer(update,Math.max(1,Math.min(sentAt+RENEW_MS,work.size?Infinity:idle)-time));
    }
    function input(){if(eligible()){idle=now()+SETTLE_MS;update();}}
    function begin(){
      if(!eligible())return ()=>{};
      const key={};work.add(key);update();
      return ()=>{if(work.delete(key)){idle=now()+SETTLE_MS;update();}};
    }
    function release(){work.clear();idle=0;update();}
    return {input,begin,release,async run(task){const done=begin();try{return await task();}finally{done();}}};
  }
  function create({foreground, socket=url=>new WebSocket(url),url,changed=()=>{},timer=setTimeout,interval=setInterval,reclaim=async()=>{},collect=async()=>{}}={}){
    const jobs=new Map(); let screenOrder=new Map(); let visible=true; let channel=null,reconnect=null,heartbeat=null,lastMessage=0,closed=false,opening=false,watching=false,openingKnown=false,grade={name:"",bytes:0};
    const send=value=>{if(channel?.readyState===1)channel.send(JSON.stringify(value));};
    function connect(){
      if(closed||channel)return;
      const current=channel=socket(url);
      current.onopen=()=>{lastMessage=Date.now();if(!visible)send({type:"visibility",visible});for(const j of jobs.values())send({type:"ask",id:j.id,path:j.path,kind:j.kind,edge:j.edge,gpu_bytes:j.gpu_bytes,gpu_unified:j.gpu_unified,priority:j.priority,order:j.front?-1:screenOrder.get(j.path)});heartbeat=interval(()=>{if(Date.now()-lastMessage>15000)current.close();else send({type:"heartbeat"});},5000);};
      current.onmessage=event=>{
        lastMessage=Date.now();const value=JSON.parse(event.data);
        if(value.type==="grade-foreground")foreground?.snapshot(value.tickets);
        if(value.type==="grade-opening"){opening=!!value.active;openingKnown=true;}
        if(value.type==="grade"){grade=value;for(const job of jobs.values()){job.status.grade=value.name;if(value.name&&job.kind==="edge-cpu")job.connection.abort();}}
        if(value.type==="reclaim"||value.type==="collect"){
          Promise.resolve().then(()=>value.type==="collect"?collect():reclaim(value.bytes)).catch(error=>{console.debug(error);return 0;}).then(released=>send({type:"reclaimed",epoch:value.epoch,released:released||0}));return;
        }
        const j=jobs.get(value.id);
        if(j&&value.type==="needs-memory"){
          finish(j,"needs more memory");
          j.reject(Object.assign(Error(waitingText({...value,reason:"needs more memory"})),{needsMemory:true,estimate:value.estimate}));return;
        }
        if(j&&value.type==="gpu-too-large"){
          // The server already dropped this ask. Nothing to finish or replay.
          jobs.delete(j.id);j.detach();
          j.reject(Object.assign(Error("The source and draw room exceed the configured GPU budget."),{gpuTooLarge:true}));changed();return;
        }
        if(j){if(value.type==="gpu-preempt"){j.connection.abort();return;}if(value.type==="saving"){j.saveResolve?.();return;}j.status=value;if(value.type==="waiting")j.granted=false;if(value.type==="granted"&&!j.granted){j.granted=true;j.started=true;j.resolve(j);}}
        changed();
      };
      current.onclose=()=>{
        if(channel!==current)return;channel=null;openingKnown=false;clearInterval(heartbeat);
        for(const j of [...jobs.values()])if(j.started){jobs.delete(j.id);j.saveReject?.(cancelled());j.detach();j.connection.abort();}
        changed();if(!closed)reconnect=timer(()=>{reconnect=null;connect();},500);
      };
      current.onerror=()=>current.close();
    }
    function acquire(path,kind,signal,priority=10,edge=2560,gpu_bytes=0,gpu_unified=false,front=false){
      if(closed||signal?.aborted)return Promise.reject(cancelled());
      return new Promise((resolve,reject)=>{
        const id=root.crypto.randomUUID(),j={id,path,kind,edge,gpu_bytes,gpu_unified,front,priority,resolve,reject,connection:new AbortController(),granted:false,status:{type:"waiting",path,reason:"connecting"}};
        const stop=()=>{if(!j.runningTask)finish(j,"cancelled");reject(cancelled());};
        j.detach=()=>signal?.removeEventListener("abort",stop);
        jobs.set(id,j);signal?.addEventListener("abort",stop,{once:true});
        if(channel?.readyState===1)send({type:"ask",id,path,kind,edge,gpu_bytes,gpu_unified,priority,order:front?-1:screenOrder.get(path)});else connect();changed();
      });
    }
    function finish(j,outcome="finished"){
      if(!jobs.delete(j.id))return;
      j.saveReject?.(cancelled());j.detach();send({type:outcome==="cancelled"?"cancel":"finish",id:j.id,outcome});changed();
    }
    // requeueLane: the caller's own queue slot must not be held while waiting
    // for another turn (November 1 Library stall). Throw instead of re-asking.
    async function run(path,kind,signal,task,priority=10,initial=null,{requeueLane=false,edge=2560}={}){
      let grant=initial,front=false;
      for(;;){
        grant ||= await acquire(path,kind,signal,typeof priority==="function"?priority():priority,initial?.edge??edge,initial?.gpu_bytes??0,initial?.gpu_unified??false,front);
        const combined=new AbortController(),stop=()=>combined.abort();
        signal?.addEventListener("abort",stop,{once:true});grant.connection.signal.addEventListener("abort",stop,{once:true});
        if(signal?.aborted||grant.connection.signal.aborted)stop();
        const ownedGrant=grant;
        ownedGrant.runningTask=true;
        let outcome="finished";
        try{
          foreground?.check();
          return await task(grant.id,combined.signal);
        }
        catch(error){
          if((grant.connection.signal.aborted||error.libraryRequeue)&&!signal?.aborted){
            front=!!error.gpuRetry;finish(grant,error.foregroundYield?"yielded":"cancelled");
            if(requeueLane)throw Object.assign(new DOMException("Waiting for another development turn","AbortError"),{laneRequeue:true,front,foregroundYield:!!error.foregroundYield});
            grant=null;await foreground?.wait(signal);continue;
          }
          outcome=error.foregroundYield?"yielded":signal?.aborted?"cancelled":/chang|invalidat/i.test(error.message)?"changed":"finished";throw error;
        }finally{
          signal?.removeEventListener("abort",stop);
          ownedGrant.connection.signal.removeEventListener("abort",stop);finish(ownedGrant,outcome);
        }
      }
    }
    function snapshot(){return {visible,grade,opening,jobs:[...jobs.values()].map(j=>({...j.status,path:j.path,state:j.granted?"running":"waiting",stage:j.granted?"Developing photo":waitingText(j.status)}))};}
    function gradeOpening(){return opening || (watching && !openingKnown);}
    async function waitForGrade(signal,{foreground:includeForeground=true}={}) {
      if(includeForeground&&foreground)await foreground.wait(signal);
      while(gradeOpening()) {
        if(closed || signal?.aborted)throw cancelled();
        await new Promise(resolve=>timer(resolve,25));
      }
      if(closed || signal?.aborted)throw cancelled();
    }
    return {start(){watching=true;connect();},acquire,finish,run,snapshot,gradeOpening,waitForGrade,gpuLost(){for(const j of [...jobs.values()])if(j.gpu_bytes&&j.started){j.connection.abort();finish(j,"cancelled");}},gpuDone(id){const j=jobs.get(id);if(!j)return Promise.reject(cancelled());return new Promise((resolve,reject)=>{j.saveResolve=resolve;j.saveReject=reject;send({type:"gpu-done",id});});},visibility(value){visible=!!value;send({type:"visibility",visible});},viewport(paths){screenOrder=new Map(paths.map((p,i)=>[p,i]));for(const j of jobs.values())send({type:"priority",id:j.id,priority:j.priority,order:j.front?-1:screenOrder.get(j.path)});},release(id){const job=jobs.get(id);if(job)finish(job);},wait(id,signal){return new Promise((resolve,reject)=>{const stop=()=>{signal?.removeEventListener("abort",stop);reject(cancelled());};signal?.addEventListener("abort",stop,{once:true});if(signal?.aborted)stop();});},promote(path,priority,edge=null){for(const j of jobs.values())if(j.path===path&&(edge===null||j.edge===edge)&&j.priority!==priority){j.priority=priority;send({type:"priority",id:j.id,priority});}},close(){closed=true;clearTimeout(reconnect);clearInterval(heartbeat);for(const j of [...jobs.values()]){finish(j,"cancelled");j.connection.abort();j.reject(cancelled());}channel?.close();}};
  }
  function waitingText(value){
    if(value.reason==="needs more memory")return `Needs about ${(value.estimate/1e9).toFixed(1)} GB. Raise “Memory the app may use” in Settings.`;
    if(value.reason==="grade-foreground")return "Waiting for Grade editing to settle";
    if(value.reason==="paused for Grade")return "memory in use by the photo open in Grade";
    if(value.reason==="system reserve")return `not enough free memory on this computer (needs ${(value.estimate/1e9).toFixed(2)} GB, ${(value.free/1e9).toFixed(2)} GB free)`;
    return value.reason==="connecting"?"Connecting to Library scheduler":"Waiting for working memory";
  }
  function previewSupported(path){return /\.(jpe?g|png|webp|avif|heic|heif|jxl|tiff?|3fr|arw|cr2|cr3|dng|erf|fff|iiq|kdc|mef|mos|mrw|nef|nrw|orf|ori|pef|raf|raw|rw2|rwl|srw|x3f)(?:\|copy\||$)/i.test(path);}
  const api={create,createForeground,createGradeForeground,foregroundYield,waitingText,previewSupported};
  if(typeof module!=="undefined")module.exports=api;
  else {
    const foreground=root.HDRLibraryForeground=createForeground();
    let hints=typeof BroadcastChannel==="function" ? new BroadcastChannel("hdr-library-grade-foreground") : null;
    if(hints)hints.onmessage=event=>foreground.receive(event.data);
    root.HDRGradeForegroundSender=value=>{
      foreground.receive(value);
      root.document.getElementById("library-frame")?.contentWindow?.HDRLibraryForeground?.receive(value);
      hints?.postMessage(value);
      root.HDRGradeForegroundTransition?.(value);
      // Do not queue these behind Grade visibility/manual-pause traffic.
      // Even reordered HTTP requests cannot undo a newer release.
      void fetch("/api/library-worker/pause",{method:"POST",keepalive:true,
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({reason:"grade-foreground",owner:value.owner,version:value.version,paused:value.active})}).catch(()=>{});
    };
    root.HDRLibraryGrants=create({foreground,url:location.origin.replace(/^http/,"ws")+"/api/library/grants",changed:()=>root.dispatchEvent(new Event("library-work-changed")),reclaim:bytes=>root.HDRLibraryReclaimWaiting?.(bytes),collect:()=>root.HDRLibraryCollectWaiting?.()});
    root.HDRLibraryGrants.start(); // Cached-only windows also receive Grade priority.
    root.HDRCreateGradeForeground=createGradeForeground;
    root.HDRLibraryGrants.preview=(body,signal,headers={},priority=10)=>!previewSupported(body.path)?Promise.resolve(new Response(null,{status:204})):root.HDRLibraryGrants.run(body.path,"quick",signal,async(grant,shared)=>{
      const response=await fetch("/api/library/preview",{method:"POST",priority:"high",signal:shared,headers:{"Content-Type":"application/json",...headers},body:JSON.stringify({...body,grant})});
      if(response.headers.get("X-Library-Yield"))throw foregroundYield();
      return new Response(response.status===204?null:await response.arrayBuffer(),{status:response.status,headers:response.headers});
    },priority,null,{edge:body.edge??640});
    let nativeVisible=true;
    const visibility=()=>root.HDRLibraryGrants.visibility(nativeVisible&&root.document.visibilityState!=="hidden");
    const desktop=root.hdrFinisherDesktop||root.parent?.hdrFinisherDesktop;
    const nativeState=value=>{nativeVisible=value.visible!==false;visibility();};
    let nativeEvents=0;
    desktop?.onWindowStateChanged?.(value=>{nativeEvents++;nativeState(value);});
    const requestedAt=nativeEvents;
    desktop?.getWindowState?.().then(value=>{if(nativeEvents===requestedAt)nativeState(value);}).catch(()=>{});
    if(root.document.visibilityState==="hidden")visibility();
    root.document.addEventListener("visibilitychange",visibility);
    root.addEventListener("pagehide",()=>{
      root.HDRLibraryGrants.close();
      // Grade may publish its final release later in the same teardown.
      // Keep that keepalive request working after the hint channel closes.
      hints?.close();
      hints=null;
    });
  }
})(typeof window==="undefined"?globalThis:window);
