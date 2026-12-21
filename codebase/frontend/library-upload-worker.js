/* Uploads a large Library request body off the frame's main thread. */
const uploads=new Map(),streams=new Map();
const CHUNK=32*1024*1024,COLLECT_BYTES=64*1024*1024;
// Each request leaves a copy of its body here until the next garbage
// collection. Without one, a full-size scene was held here a second time
// until its upload ended (about +1 GB for 48 MP, November 5). The desktop app
// starts with --expose-gc; elsewhere this does nothing.
const collect=async()=>{if(typeof gc==='function')try{await gc({type:'major',execution:'async'});}catch{}};
// Full-size detail arrives in bounded bands (open, write..., end or cancel)
// and goes to the backend's admitted receiving buffer in 32 MB requests
// (4 MB requests ran at about 115 MB/s; November 5).
async function streamMessage({id,stream:{kind,key,url,total,headers},buffer}){
  const reply=value=>self.postMessage({id,...value});
  if(kind==='open'){
    streams.set(key,{token:crypto.randomUUID().replaceAll('-',''),url,total,headers,offset:0,collectAt:COLLECT_BYTES,controller:new AbortController()});
    reply({ok:true,status:200});return;
  }
  const s=streams.get(key);
  if(!s){if(kind!=='cancel')reply({ok:false,status:410,text:JSON.stringify({detail:'Full-size detail upload expired; try again.'})});return;}
  const upload='/api/library/native-upload/'+s.token;
  if(kind==='cancel'){
    s.controller.abort();
    // A finalizing stream keeps ownership of DELETE until its POST unwinds.
    if(s.finalizing)return;
    streams.delete(key);
    await fetch(upload,{method:'DELETE'}).catch(()=>{});return;
  }
  try{
    if(kind==='write'){
      const view=new Uint8Array(buffer);buffer=null;
      for(let at=0;at<view.length;at+=CHUNK){
        const chunk=view.subarray(at,Math.min(view.length,at+CHUNK));
        const response=await fetch(upload+'?offset='+s.offset+'&total='+s.total,{method:'POST',headers:s.headers,body:chunk,signal:s.controller.signal});
        // A refused receiving buffer: the producer unwinds and releases its
        // GPU planes and scheduler grant before asking for memory again.
        if(response.status===202){reply({ok:false,status:503,text:JSON.stringify({detail:'Waiting for memory to save detail; request it again.'})});return;}
        if(!response.ok){reply({ok:false,status:response.status,text:await response.text()});return;}
        s.offset+=chunk.byteLength;
        if(s.offset>=s.collectAt){s.collectAt=s.offset+COLLECT_BYTES;await collect();}
      }
      reply({ok:true,status:200});return;
    }
    if(kind==='end'){
      s.finalizing=true;
      try{
        const response=await fetch(s.url,{method:'POST',headers:{...s.headers,'X-Library-Native-Upload':s.token},signal:s.controller.signal});
        reply({ok:response.ok,status:response.status,text:await response.text()});
      }finally{streams.delete(key);await fetch(upload,{method:'DELETE'}).catch(()=>{});await collect();}
    }
  }catch(error){reply({ok:false,status:0,error:String(error?.message||error)});}
}
// Large, framed Library downloads have an exact length. Response.arrayBuffer
// can retain a complete second set of chunks while it joins the final body.
async function sourceBuffer(response) {
  const length = Number(response.headers.get('content-length'));
  if (!response.ok || !length || response.headers.get('content-type') !== 'application/octet-stream')
    return response.arrayBuffer();
  // Fetch byte streams can fill the final allocation directly. With a
  // default reader, hundreds of MB of dead chunks survived until the
  // completed body was handed to the window.
  let reader, direct = false;
  try {
    reader = response.body.getReader({mode:'byob'});
    direct = true;
  } catch {
    reader = response.body.getReader();
  }
  try {
    const referenceSize = Number(response.headers.get('x-library-reference-bytes'));
    if (!Number.isSafeInteger(referenceSize) || referenceSize < 0 || referenceSize >= length)
      throw Error('Invalid Library reference length.');
    if (direct) {
      const fill = async size => {
        let target = new Uint8Array(size);
        for (let offset = 0; offset < size;) {
          // Each read transfers ownership and returns a view of the
          // filled portion. Recover the whole backing store for the next.
          const {done, value} = await reader.read(target.subarray(offset));
          if (done || !value.byteLength) throw Error('Incomplete Library source.');
          offset += value.byteLength;
          target = new Uint8Array(value.buffer);
        }
        return target.buffer;
      };
      const primary = await fill(length - referenceSize);
      const reference = referenceSize ? await fill(referenceSize) : null;
      if (!(await reader.read(new Uint8Array(1))).done)
        throw Error('Library source exceeds its declared length.');
      return reference ? [primary, reference] : primary;
    }
    const bytes = new Uint8Array(length - referenceSize);
    const reference = referenceSize ? new Uint8Array(referenceSize) : null;
    let offset = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      if (value.byteLength > length - offset) throw Error('Library source exceeds its declared length.');
      const primary = Math.min(value.byteLength, Math.max(0, bytes.length - offset));
      if (primary) bytes.set(value.subarray(0, primary), offset);
      if (primary < value.byteLength) reference.set(value.subarray(primary), offset + primary - bytes.length);
      offset += value.byteLength;
    }
    if (offset !== length) throw Error('Incomplete Library source.');
    return reference ? [bytes.buffer, reference.buffer] : bytes.buffer;
  } catch (error) {
    await reader.cancel().catch(()=>{});
    throw error;
  } finally {
    reader.releaseLock();
  }
}
self.onmessage=async({data})=>{
  if(data.cancel){uploads.get(data.cancel)?.abort();return;}
  if(data?.stream){await streamMessage(data);return;}
  let {id,url,body,headers,responseType,priority}=data||{};const controller=new AbortController();uploads.set(id,controller);
  try{
    const request=fetch(url,{method:'POST',headers,body,priority,signal:controller.signal});
    // Fetch owns its request now; the message must not retain another body root.
    body=null;data.body=null;
    const response=await request;
    if(responseType==='buffer'){
      const buffer=await sourceBuffer(response),headerEntries=[...response.headers.entries()];
      self.postMessage({id,ok:response.ok,status:response.status,body:buffer,headerEntries},Array.isArray(buffer) ? buffer : [buffer]);
    }else{
      const text=await response.text();self.postMessage({id,ok:response.ok,status:response.status,text});
    }
  }catch(error){self.postMessage({id,ok:false,status:0,error:String(error?.message||error)});}
  finally{uploads.delete(id);
    // Transferred bodies belong to this isolate, not the page's collection.
    if(typeof gc==='function')try{void Promise.resolve(gc({type:'major',execution:'async',flavor:'last-resort'})).catch(()=>{});}catch{}
  }
};
