/* Shared bounded work with merged demand and priority promotion. */
(function(root){
  "use strict";
  function create(limit=2,now=()=>Date.now(),{heavyLimit=limit,onChange=()=>{},keepRunning=false,preemptLower=false,preemptForCapacity=false,admit=null,fifo=false,foreground=null}={}){
    const jobs=new Map(),waiting=[],failures=[],runningJobs=new Set();let active=0,heavyActive=0,sequence=0;
    const cancelled=()=>new DOMException("Cancelled","AbortError");
    const score=job=>job.cost-Math.min(5,(now()-job.created)/1000);
    const order=(a,b)=>a.priority-b.priority||(!fifo && score(a)-score(b))||a.sequence-b.sequence;
    let ranking=null;
    const demand=job=>{
      job.priority=80;
      for(const user of job.users){
        user.effectivePriority=user.priority<=5||!user.viewport||!ranking?user.priority:ranking(job.path);
        job.priority=Math.min(job.priority,user.effectivePriority);
      }
      job.onDemand?.();
    };
    let borrowPending=false,retry=null;
    function pump(borrow=false){
      if(foreground?.active())return;
      if(admit)for(const job of waiting){
        if(job.admitted||job.admitting||job.controller.signal.aborted)continue;
        job.admitting=true;
        Promise.resolve().then(()=>admit(job)).then(granted=>{
          if(granted===null){ // The route yielded without needing a lane.
            const at=waiting.indexOf(job);if(at>=0)waiting.splice(at,1);
            settle(job,null,null);return;
          }
          job.admitted=granted;
          if(!granted&&!job.controller.signal.aborted&&!job.resourceWaiting){job.resourceWaiting=true;onChange(job,"waiting");}
        },error=>{const at=waiting.indexOf(job);if(at>=0)waiting.splice(at,1);settle(job,error);})
          .finally(()=>{job.admitting=false;if(job.settled||job.admitted||job.controller.signal.aborted)pump();else if(!retry)retry=setTimeout(()=>{retry=null;pump();},100);});
      }
      while(active<limit&&waiting.length){
        waiting.sort((a,b)=>Number(!!b.admitted)-Number(!!a.admitted)||order(a,b));
        let index=waiting.findIndex(job=>(!admit||job.admitted)&&job.priority===waiting[0].priority&&(job.priority===0||!job.heavy||heavyActive<heavyLimit));
        if(index<0){
          // Prefer light work already waiting, but never reserve an empty slot
          // indefinitely. One microtask lets a burst of requests join the queue.
          if(!borrow){
            if(!borrowPending){borrowPending=true;queueMicrotask(()=>{borrowPending=false;pump(true);});}
            break;
          }
          index=waiting.findIndex(job=>!admit||job.admitted);if(index<0)break;
        }
        const job=waiting[index];
        waiting.splice(index,1);
        if(job.controller.signal.aborted){if(jobs.get(job.key)===job)jobs.delete(job.key);continue;}
        job.resourceWaiting=false;active++;if(job.heavy)heavyActive++;job.running=true;job.started=now();runningJobs.add(job);onChange(job,"running");
        Promise.resolve().then(()=>job.task(job.controller.signal,()=>job.priority,job))
          .then(value=>settle(job,null,value),error=>{
            // Lost its admitted turn: give the slot back and wait in line again,
            // rather than hold a slot while another admitted job cannot start.
            if((error?.foregroundYield||error?.laneRequeue&&admit)&&!job.controller.signal.aborted){
              job.requeued=true;job.front=!!error.front;
              if(error.foregroundYield)onChange(job,"foreground-yield",error);
              return;
            }
            settle(job,error);
          })
          .finally(()=>{runningJobs.delete(job);active--;if(job.heavy)heavyActive--;
            if(job.requeued){job.requeued=false;job.running=false;job.admitted=false;job.grant=null;job.resourceWaiting=true;waiting.push(job);onChange(job,"waiting");}
            else if(jobs.get(job.key)===job)jobs.delete(job.key);
            pump();});
      }
    }
    foreground?.subscribe(active=>{if(!active)pump();});
    function settle(job,error,value){
      if(job.settled)return;job.settled=true;
      if(error&&error.name!=="AbortError"&&!error.needsMemory&&!job.controller.signal.aborted){failures.push({path:job.path,reason:error.message});if(failures.length>8)failures.shift();}
      onChange(job,job.controller.signal.aborted ? "cancelled" : error?.name==="AbortError" ? /chang|invalidat/i.test(error.message)?"changed":"cancelled" : error?.needsMemory ? "needs-memory" : error ? "failed" : "completed",error);
      if(jobs.get(job.key)===job)jobs.delete(job.key);
      for(const user of job.users){user.signal?.removeEventListener("abort",user.stop);error?user.reject(error):user.resolve(job.valueFor ? job.valueFor(value,user) : value);}
      job.users.clear();
    }
    function submit(key,task,signal,priority=10,{heavy=false,cost=0,path=key,stage="Preparing photo",edge,log_view,log_step,viewport=true,retainDetached=false,gpuMeta=null,cpuRoute=null,background=false,gpuOnly=false,explicitDevelop=false}={}){
      if(signal?.aborted)return Promise.reject(cancelled());
      let job=jobs.get(key);
      if (job?.controller.signal.aborted) { jobs.delete(key); job = null; }
      if(!job){for(let i=failures.length-1;i>=0;i--)if(failures[i].path===path)failures.splice(i,1);job={key,path,stage,edge,gpuMeta,cpuRoute,log_view,log_step,task,priority,heavy,background,cost:Math.max(0,Math.min(5,cost)),created:now(),sequence:sequence++,controller:new AbortController(),users:new Set()};jobs.set(key,job);waiting.push(job);onChange(job,"waiting");}
      // Work someone asked for is never background, even if idle work started it.
      else if(job.background&&!background){job.background=false;onChange(job,job.running?"running":"waiting");}
      const result=new Promise((resolve,reject)=>{
        const user={signal,resolve,reject,priority,viewport,edge,gpuOnly,explicitDevelop};
        if(retainDetached)job.retainDetached=true;
        if(edge!==undefined){if(!job.edges)job.edges=new Set();job.edges.add(edge);job.onTier?.(edge);}
        user.stop=()=>{const retained=typeof keepRunning==="function"?keepRunning(job):keepRunning;job.users.delete(user);reject(cancelled());demand(job);if(!job.users.size&&!(retained&&job.running)){job.controller.abort();if(!job.running){const index=waiting.indexOf(job);if(index>=0)waiting.splice(index,1);}onChange(job,job.running?"stopping":"cancelled");if(jobs.get(key)===job)jobs.delete(key);}};
        job.users.add(user);demand(job);signal?.addEventListener("abort",user.stop,{once:true});
      });
      if (preemptLower && (!preemptForCapacity || active>=limit)) for (const running of [...runningJobs].sort((a,b)=>b.priority-a.priority))
        if (!running.controller.signal.aborted && running.priority > priority && (typeof preemptLower !== "function" || preemptLower(running,priority))) {
          running.controller.abort();
          if (preemptForCapacity) break;
        }
      pump();return result;
    }
    return Object.freeze({submit,
      promote:(path,priority)=>{for(const job of jobs.values())if(job.path===path){for(const user of job.users)user.priority=Math.min(user.priority,priority);demand(job);}pump();},
      reprioritize:rank=>{ranking=rank;for(const job of [...jobs.values()]){
        demand(job);
        const retained=typeof keepRunning==="function"?keepRunning(job):keepRunning;
        if(job.running&&!job.users.size&&!retained){job.controller.abort();if(jobs.get(job.key)===job)jobs.delete(job.key);onChange(job,"stopping");}
      }},
      invalidate:predicate=>{for(const job of [...jobs.values()])if(predicate(job.path)){job.controller.abort();const index=waiting.indexOf(job);if(index>=0)waiting.splice(index,1);settle(job,cancelled());}},
      stage:(path,stage,waiting=false)=>{for(const job of jobs.values())if(job.path===path&&job.running&&(job.stage!==stage||job.resourceWaiting!==waiting)){job.stage=stage;job.resourceWaiting=waiting;onChange(job,"running");}},snapshot:()=>({failures:[...failures],active,waiting:waiting.filter(j=>!j.controller.signal.aborted).length,jobs:[...new Set([...jobs.values(),...runningJobs])].map(j=>({path:j.path,priority:j.priority,stage:j.stage,background:!!j.background,state:j.controller.signal.aborted?"stopping":j.running&&!j.resourceWaiting?"running":"waiting"}))})});
  }
  const api=Object.freeze({create});
  if(typeof module!=="undefined")module.exports=api;else root.HDRLibrarySceneScheduler=api;
})(typeof window==="undefined"?globalThis:window);
