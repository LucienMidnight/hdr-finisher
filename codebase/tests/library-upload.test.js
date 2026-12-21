const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
test('streamed detail bands transfer once, upload bounded pieces and release ownership',async()=>{
 const chunks=[],calls=[];let worker;
 const context={ArrayBuffer,Uint8Array,AbortController,crypto:require('node:crypto').webcrypto,
  setTimeout:fn=>setImmediate(fn),self:{postMessage:data=>worker.onmessage({data})},
  fetch:async(url,options)=>{
   calls.push([url,options]);
   if(url.includes('?offset=')){chunks.push(Buffer.from(options.body));return {ok:true,status:200};}
   return {ok:true,status:200,text:async()=>'{"native_ready":true}'};
  }};
 vm.runInNewContext(fs.readFileSync(require.resolve('../frontend/library-upload-worker.js'),'utf8'),context);
 class Worker{
  constructor(){worker=this;}
  postMessage(data,transfer){const received=structuredClone(data,{transfer});context.self.onmessage({data:received});}
 }
 const page={ArrayBuffer,URL,Worker,DOMException,setTimeout,clearTimeout,crypto:require('node:crypto').webcrypto,document:{currentScript:{src:'http://app/static/library-upload.js'}},window:{}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../frontend/library-upload.js'),'utf8'),page);
 const parts=[new Uint8Array([1,2,3,4]).buffer,new Uint8Array(40*1024*1024).fill(7).buffer];
 const expected=Buffer.concat(parts.map(p=>Buffer.from(p)));
 const upload=page.window.HDRLibraryUpload.stream('/api/library/raw-developed',{total:expected.length});
 assert.equal((await upload.open()).ok,true);
 for(const part of parts)assert.equal((await upload.write(part)).ok,true);
 const result=await upload.end();
 assert.equal(result.ok,true);assert.deepEqual(JSON.parse(result.text),{native_ready:true});
 assert.ok(parts.every(p=>p.byteLength===0),'window relinquishes each band');
 assert.ok(chunks.length>2&&chunks.every(c=>c.length<=32*1024*1024));assert.deepEqual(Buffer.concat(chunks),expected);
 assert.equal(calls.at(-1)[1].method,'DELETE');
 assert.ok(calls.at(-2)[1].headers['X-Library-Native-Upload']);
});


test('receiving memory refusal releases the producer instead of polling with its planes held',async()=>{
 const calls=[];let reply;
 const context={Uint8Array,AbortController,crypto:require('node:crypto').webcrypto,
  self:{postMessage:data=>reply=data},
  fetch:async(url,options)=>{calls.push([url,options.method]);return {ok:true,status:202};}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../frontend/library-upload-worker.js'),'utf8'),context);
 await context.self.onmessage({data:{id:1,stream:{kind:'open',key:'k',url:'/api/library/live-developed',total:16}}});
 await context.self.onmessage({data:{id:2,stream:{kind:'write',key:'k'},buffer:new ArrayBuffer(16)}});
 assert.equal(reply.status,503);assert.match(JSON.parse(reply.text).detail,/Waiting for memory/);
 // The producer (sendStreamed) cancels on any refusal, then frees its GPU planes.
 await context.self.onmessage({data:{stream:{kind:'cancel',key:'k'}}});
 assert.equal(calls.length,2,'one admission, then ownership release; never poll while holding full output');
 assert.equal(calls.at(-1)[1],'DELETE');
});

test('cancelling during finalization aborts the POST and releases the receiving buffer once',async()=>{
 const calls=[],replies=[];let finishSignal;
 const context={Uint8Array,AbortController,crypto:require('node:crypto').webcrypto,
  self:{postMessage:data=>replies.push(data)},
  fetch:async(url,{method,signal,headers})=>{
   calls.push({url,method,headers});
   if(url==='/api/library/live-developed'){
    finishSignal=signal;
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
   }
   return {ok:true,status:200};
  }};
 vm.runInNewContext(fs.readFileSync(require.resolve('../frontend/library-upload-worker.js'),'utf8'),context);
 const send=(kind,id,extra)=>context.self.onmessage({data:{id,stream:{kind,key:'k',url:'/api/library/live-developed',total:16},...extra}});
 await send('open',1);
 await send('write',2,{buffer:new ArrayBuffer(16)});
 const finalizing=send('end',3);
 assert.equal(finishSignal.aborted,false);
 await send('cancel');
 await send('cancel');
 assert.equal(finishSignal.aborted,true);
 await finalizing;
 const token=calls.find(call=>call.url==='/api/library/live-developed').headers['X-Library-Native-Upload'];
 assert.deepEqual(calls.filter(call=>call.method==='DELETE').map(call=>call.url),['/api/library/native-upload/'+token]);
 assert.equal(replies.find(reply=>reply.id===3).ok,false);
});

test('cancelling a stream detaches its abort listener and never starts a replacement worker',async()=>{
 const {getEventListeners}=require('node:events');
 let current,created=0;
 class Worker {
  constructor(){current=this;created++;}
  postMessage(){}
  terminate(){}
 }
 const page={URL,Worker,DOMException,setTimeout,clearTimeout,crypto:require('node:crypto').webcrypto,
  document:{currentScript:{src:'http://app/static/library-upload.js'}},window:{}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../frontend/library-upload.js'),'utf8'),page);
 const {signal}=new AbortController();
 const upload=page.window.HDRLibraryUpload.stream('/api/library/live-developed',{total:16,signal});
 const pending=assert.rejects(upload.open(),/Library upload could not start/);
 current.onerror();await pending;
 assert.equal(getEventListeners(signal,'abort').length,1);
 upload.cancel();
 assert.equal(getEventListeners(signal,'abort').length,0);assert.equal(created,1);
});

test('source downloads fill one exact buffer and reject short or extra data',async()=>{
 const context={Uint8Array,AbortController,self:{}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../frontend/library-upload-worker.js'),'utf8'),context);
 const read=length=>{
   const response=new Response(new ReadableStream({start(controller){
     controller.enqueue(Uint8Array.of(1,2));controller.enqueue(Uint8Array.of(3));controller.close();
   }}),{headers:{'content-type':'application/octet-stream','content-length':String(length)}});
   response.arrayBuffer=()=>assert.fail('joined a second complete body');
   return context.sourceBuffer(response);
 };
 assert.deepEqual([...new Uint8Array(await read(3))],[1,2,3]);
 await assert.rejects(read(4),/Incomplete/);
 await assert.rejects(read(2),/exceeds/);
});

test('a native reference crosses network chunks without joining the two renditions',async()=>{
 const context={Uint8Array,AbortController,self:{}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../frontend/library-upload-worker.js'),'utf8'),context);
 const read=size=>context.sourceBuffer(new Response(new ReadableStream({start(controller){
   controller.enqueue(Uint8Array.of(1,2));controller.enqueue(Uint8Array.of(3,4,5));
   controller.enqueue(Uint8Array.of(6,7));controller.close();
 }}),{headers:{'content-type':'application/octet-stream','content-length':'7','x-library-reference-bytes':String(size)}}));
 for(const size of [2,3,5]){
   const [primary,reference]=await read(size);
   const expected=[1,2,3,4,5,6,7];
   assert.deepEqual([...new Uint8Array(primary)],expected.slice(0,-size));
   primary.transfer(0);
   assert.deepEqual([...new Uint8Array(reference)],expected.slice(-size));
 }
 for(const size of [-1,7,8,1.5])await assert.rejects(read(size),/Invalid Library reference/);
});

test('byte stream fills the promised source and independent reference across partial reads',async()=>{
 const context={Uint8Array,AbortController,self:{}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../frontend/library-upload-worker.js'),'utf8'),context);
 const read=(length,reference=0)=>{
   const body=new ReadableStream({type:'bytes',start(controller){
     controller.enqueue(Uint8Array.of(1,2));controller.enqueue(Uint8Array.of(3,4,5,6));
     controller.close();
   }});
   return context.sourceBuffer(new Response(body,{headers:{'content-type':'application/octet-stream',
     'content-length':String(length),'x-library-reference-bytes':String(reference)}}));
 };
 assert.deepEqual([...new Uint8Array(await read(6))],[1,2,3,4,5,6]);
 const [primary,reference]=await read(6,2);
 assert.deepEqual([...new Uint8Array(primary)],[1,2,3,4]);
 primary.transfer(0);
 assert.deepEqual([...new Uint8Array(reference)],[5,6]);
 await assert.rejects(read(7),/Incomplete/);
 await assert.rejects(read(5),/exceeds/);
});
