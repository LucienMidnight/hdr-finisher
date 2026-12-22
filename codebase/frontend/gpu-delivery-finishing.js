/* Delivery finishing on the shared renderer's device. CPU order and controls:
 * completed film -> separable Lanczos3 -> edge-aware multiscale -> limiter.
 * rgba32float scratch avoids introducing half-float rounding in repeated blur.
 */
window.HDRGpuDeliveryFinishing = class HDRGpuDeliveryFinishing {
  static streamRows(job) {
    // Native Deep Clean sends exact RGB, so a 64-row readback fits within
    // the existing bounded host transfer. Keep Grain's 32-row protocol.
    if(!job.row_file_upload)return job.deep_clean ? 64 : 32;
    const stride=Math.ceil(job.output[0]*16/256)*256;
    return Math.max(32,Math.min(256,Math.floor((16*1024**2)/stride/32)*32));
  }
  static reservation(job) {
    const [width,height]=job.deep_clean ? job.native : [job.width,job.height];
    const native=width*height;
    const [pw,ph]=job.photo_output||job.output, photo=pw*ph;
    const canvas=job.output[0]*job.output[1];
    if(job.streamed&&!job.full_finish){
      const stride=Math.ceil(width*16/256)*256;
      const rgb=job.deep_clean&&!job.row_file_upload;
      return native*8+Math.min(height,this.streamRows(job))*(width*16+(rgb?width*24:stride))+32*1024*1024;
    }
    const resize=(width!==pw||height!==ph)?16*(native+pw*height+photo):0;
    // Photo scratch retires before framing. Canvas storage is still charged
    // for composition, readback and handoff (including row alignment).
    const readRows=Math.min(job.row_upload?32:128,job.output[1]);
    const readback=Math.ceil(job.output[0]*16/256)*256*readRows;
    return Math.max(native*24,resize,photo*(job.finishing.sharpening==="off"?32:96),
      job.framing?16*(photo+canvas):0,
      canvas*16+(job.row_upload?job.output[0]*32*16:canvas*16)+readback)+32*1024*1024;
  }
  constructor(gpu, permit) { this.gpu=gpu; this.device=gpu.device; this.permit=permit; this.owned=new Set(); }
  // Rows per submission. Each submission waits for the GPU, so 128-row strips of
  // a 42 MP image spent more time in round trips than in work. About 4 M pixels
  // keeps each submission to a few milliseconds of GPU time, so Grade can still
  // take the GPU back promptly. The split never changes a pixel.
  strip(width) { return Math.min(4096,Math.max(128,Math.floor(4194304/Math.max(1,width)/8)*8)); }
  texture(width,height,format="rgba32float") {
    const value=this.device.createTexture({size:[width,height],format,
      usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT});
    this.owned.add(value); return value;
  }
  // Own buffers as well as textures: setup can fail before a local finally.
  own(value) { this.owned.add(value); return value; }
  release(value) { if(this.owned.delete(value)) value.destroy(); }
  destroy() { for(const value of this.owned) value.destroy(); this.owned.clear(); }
  async initialize() {
    const code=`
@group(0) @binding(0) var src:texture_2d<f32>;
@group(0) @binding(1) var fine:texture_2d<f32>;
@group(0) @binding(2) var medium:texture_2d<f32>;
@group(0) @binding(3) var residual:texture_2d<f32>;
@group(0) @binding(4) var dst:texture_storage_2d<rgba32float,write>;
@group(0) @binding(5) var<storage,read> p:array<f32>;
@group(0) @binding(6) var<storage,read_write> ranges:array<atomic<u32>>;
fn at(t:texture_2d<f32>,q:vec2i)->vec4f { return textureLoad(t,clamp(q,vec2i(0),vec2i(textureDimensions(t))-1),0); }
fn order(v:f32)->u32 { let b=bitcast<u32>(v); return select(b^0x80000000u,~b,(b&0x80000000u)!=0u); }
fn unorder(b:u32)->f32 { return bitcast<f32>(select(~b,b^0x80000000u,(b&0x80000000u)!=0u)); }
fn luma(v:vec3f)->f32 { return dot(v,select(vec3f(.2126,.7152,.0722),vec3f(.2722287,.6740818,.0536895),p[3]>0.5)); }
fn encode(v:f32)->f32 { let x=max(v,0.); return select(1.055*pow(x,1./2.4)-.055,12.92*x,x<=.0031308); }
fn decode(v:f32)->f32 { let x=max(v,0.); return select(pow((x+.055)/1.055,2.4),x/12.92,x<=.04045); }
fn sinc(v:f32)->f32 { if(abs(v)<1e-7){return 1.;} let a=v*3.141592653589793; return sin(a)/a; }
fn lanczos(v:f32)->f32 { if(abs(v)>=3.){return 0.;} return sinc(v)*sinc(v/3.); }
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id:vec3u) {
 let q=vec2i(i32(id.x),i32(id.y)+i32(p[8])); let size=vec2i(textureDimensions(dst));
 if(any(q>=size) || q.y>=i32(p[10])){return;} let mode=i32(p[0]); var value=vec4f(0.,0.,0.,1.);
 if(mode==0) {
   let stored=at(src,q+vec2i(0,i32(p[9]))); value=vec4f(stored.rgb*stored.a,1.);
   for(var c=0;c<3;c++){ atomicMin(&ranges[c],order(value[c])); atomicMax(&ranges[c+3],order(value[c])); }
 } else if(mode==1) {
   let axis=i32(p[1]); let scale=f32(textureDimensions(src)[axis])/f32(size[axis]); let support=max(1.,scale);
   let center=(f32(q[axis])+.5)*scale; let first=max(0,i32(floor(center-support*3.+.5)));
   let last=min(i32(textureDimensions(src)[axis]),i32(floor(center+support*3.+.5)));
   var total=vec3f(0.); var weight=0.;
   for(var i=first;i<last;i++){var pos=q-vec2i(0,i32(p[9]));pos[axis]=i;let w=lanczos((f32(i)+.5-center)/support);total+=at(src,pos).rgb*w;weight+=w;}
   var rgb=total/max(weight,1e-8);
   if(axis==1){for(var c=0;c<3;c++){rgb[c]=clamp(rgb[c],unorder(atomicLoad(&ranges[c])),unorder(atomicLoad(&ranges[c+3])));}}
   value=vec4f(rgb,1.);
 } else if(mode==2) {
   let y=luma(at(src,q).rgb); var signal=encode(y); if(p[3]>.5){signal=log2(max(y,1e-7)/.18);} value=vec4f(signal,0.,0.,1.);
 } else if(mode==3) {
   let r=i32(p[2]); let axis=i32(p[1]); var sum=0.;
   for(var i=-r;i<=r;i++){var pos=q;pos[axis]+=i;sum+=at(src,pos).r;} value=vec4f(sum/f32(2*r+1),0.,0.,1.);
 } else if(mode==4) { value=vec4f(abs(at(src,q).r-at(fine,q).r),0.,0.,1.);
 } else if(mode==5) {
   let rgb=at(src,q).rgb;let signal=at(fine,q).r;let bases=at(medium,q).rg;
   let f=signal-bases.r;let m=bases.r-bases.g;
   let gx=abs(at(medium,q+vec2i(1,0)).g-bases.g);let gy=abs(at(medium,q+vec2i(0,1)).g-bases.g);
   let structure=length(vec2f(gx,gy));let noise=at(residual,q).r;
   var mask=clamp(.18+2.8*structure/(structure+noise+1e-6),0.,1.);
   if(abs(f)+abs(m)<=1e-7){mask=0.;} let detail=mask*(p[4]*f+p[5]*m);
   var low=signal;var high=signal;
   for(var y=-1;y<=1;y++){for(var x=-1;x<=1;x++){let v=at(fine,q+vec2i(x,y)).r;low=min(low,v);high=max(high,v);}}
   let allowance=p[6]*(high-low);let sharpened=clamp(signal+detail,low-allowance,high+allowance);
   var targetY=decode(sharpened);if(p[3]>.5){targetY=.18*exp2(clamp(sharpened,-32.,16.));}
   var gain=1.;let y=luma(rgb);if(y>1e-7 && abs(sharpened-signal)>1e-7){gain=targetY/y;}
   value=vec4f(rgb*gain,1.);
 } else if(mode==6) {value=vec4f(at(src,q).r,at(fine,q).r,0.,1.);}
 // The shared output shader maps SDR hue into gamut after finishing.
 else if(mode==7) {value=vec4f(at(src,q).rgb,1.);}
 textureStore(dst,q,value);
}`;
    const module=this.device.createShaderModule({code});
    const info=await module.getCompilationInfo(); const errors=info.messages.filter(v=>v.type==="error");
    if(errors.length) throw Error(errors.map(v=>v.message).join("; "));
    this.pipeline=await this.device.createComputePipelineAsync({layout:"auto",compute:{module,entryPoint:"main"}});
    this.ranges=this.own(this.device.createBuffer({size:24,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}));
    this.device.queue.writeBuffer(this.ranges,0,new Uint32Array([0xffffffff,0xffffffff,0xffffffff,0,0,0]));
  }
  async run(mode,src,dst,{axis=0,radius=0,hdr=false,amounts=[0,0],allowance=.12,fine=src,medium=src,residual=src,first=0,end=dst.height,offset=0}={}) {
    const buffer=this.own(this.device.createBuffer({size:48,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}));
    try {
      const rows=this.strip(dst.width);
      for(let row=first;row<end;row+=rows){
        await this.permit();
        this.device.queue.writeBuffer(buffer,0,new Float32Array([mode,axis,radius,hdr?1:0,...amounts,allowance,0,row,offset,end,0]));
        const group=this.device.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[
          {binding:0,resource:src.createView()},{binding:1,resource:fine.createView()},
          {binding:2,resource:medium.createView()},{binding:3,resource:residual.createView()},
          {binding:4,resource:dst.createView()},{binding:5,resource:{buffer}},{binding:6,resource:{buffer:this.ranges}},
        ]});
        const encoder=this.device.createCommandEncoder();const pass=encoder.beginComputePass();
        pass.setPipeline(this.pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(Math.ceil(dst.width/8),Math.ceil(Math.min(rows,end-row)/8));pass.end();
        this.device.queue.submit([encoder.finish()]);await this.gpu.waitForSubmittedWork();
      }
    } finally {this.release(buffer);}
  }
  async blur(src,radius){
    const a=this.texture(src.width,src.height),b=this.texture(src.width,src.height);
    await this.run(3,src,a,{axis:0,radius});await this.run(3,a,b,{axis:1,radius});this.release(a);return b;
  }
  async measurePeak(pipeline, image, job, lane, params, measurement) {
    const P=window.HDRGpuParamLayout.indices;
    const {width,height}=image;
    const key=job.id+":"+lane+":delivery";
    if(lane!=="sdr")return this.gpu.runPeakReduction(pipeline,image,width,height,params,measurement,key);

    // The SDR-v2 reduction sees the captured (signed) SDR channels either
    // directly or through positive luma weights summing to one. Unpacking
    // two finite half floats and the resize range clamp bound each channel.
    let maximum=65504**2;
    if((!job.streamed||job.full_finish) && job.finishing.sharpening!=="off"){
      // Sharpening limits the encoded signal to local high + allowance *
      // range. The encoded signal starts nonnegative. Decode that worst
      // case, then bound targetY/y using the same y > 1e-7 gate as the shader.
      const allowance=job.finishing.sharpening==="strong"?.18:.12;
      const high=1.055*(maximum*(1+2**-20))**(1/2.4)-.055;
      const target=Math.pow(((1+allowance)*high+.055)/1.055,2.4);
      // Outward allowance for both WGSL pow evaluations (exp2/log2) and
      // f32 arithmetic, not a tolerance on the delivered image.
      maximum*=target/1e-7*(1+2**-13);
    }
    if(params[P.HIGHLIGHT_COLOR_HANDLING]<=.5)maximum*=1+2**-20;
    const validate=(value,limit)=>{
      if(!Number.isFinite(value)||value<0||value>limit){
        throw Object.assign(Error("GPU delivery returned an invalid SDR Peak Fit anchor."),{
          invalidAnchor:{value:Number.isFinite(value)?value:String(value),limit,measurement},
        });
      }
    };
    // Check the atomic readback before the normal floor or the Robust
    // histogram can hide a bad maximum. Validate the value actually used
    // too: the upper histogram edge can round up, but never above 2^32.
    const anchor=await this.gpu.runPeakReduction(pipeline,image,width,height,params,measurement,key,
      undefined,value=>validate(value,maximum));
    validate(anchor,measurement==="robust"?Math.max(maximum,2**32):maximum);
    return anchor;
  }
  async preparePicture(capture,job,lane){
    this.device.queue.writeBuffer(this.ranges,0,new Uint32Array([0xffffffff,0xffffffff,0xffffffff,0,0,0]));
    const hdr=lane==="hdr";
    const [width,height]=job.photo_output || job.output;
    const resize=width!==capture.width || height!==capture.height;
    const rows=this.strip(capture.width);
    let image;
    // Keep the original workspace when a band plus the half-float
    // capture would cost as much as the full unpacked input.
    if(resize && rows*2<capture.height){
      // Horizontal Lanczos never crosses rows. Accumulate the range over
      // all native samples before clamping in the vertical pass.
      const band=this.texture(capture.width,rows);
      image=this.texture(width,capture.height);
      for(let first=0;first<capture.height;first+=rows){
        const end=Math.min(first+rows,capture.height);
        await this.run(0,capture,band,{offset:first,end:end-first});
        await this.run(1,band,image,{axis:0,first,end,offset:first});
      }
      this.release(band);this.release(capture);
    }else{
      image=this.texture(capture.width,capture.height);
      await this.run(0,capture,image);this.release(capture);
      if(resize){
        const horizontal=this.texture(width,image.height);
        await this.run(1,image,horizontal,{axis:0});this.release(image);image=horizontal;
      }
    }
    if(resize){
      const resized=this.texture(width,height);
      await this.run(1,image,resized,{axis:1});this.release(image);image=resized;
    }
    if(job.finishing.sharpening!=="off"){
      const signal=this.texture(width,height);await this.run(2,image,signal,{hdr});
      const fine=await this.blur(signal,1),medium=await this.blur(fine,2),packed=this.texture(width,height);
      await this.run(6,fine,packed,{fine:medium});this.release(medium);
      const absolute=this.texture(width,height);await this.run(4,signal,absolute,{fine});this.release(fine);
      const residual=await this.blur(absolute,1);this.release(absolute);
      const sharp=this.texture(width,height);const strength=job.finishing.sharpening;
      await this.run(5,image,sharp,{hdr,fine:signal,medium:packed,residual,
        amounts:{subtle:[.22,.08],standard:[.38,.14],strong:[.58,.22]}[strength],allowance:strength==="strong"?.18:.12});
      for(const texture of [image,signal,packed,residual])this.release(texture);image=sharp;
    }
    const clipped=this.texture(width,height);await this.run(7,image,clipped,{hdr});this.release(image);image=clipped;
    return image;
  }
  peakParams(job,width,height){
    const P=window.HDRGpuParamLayout.indices, params=new Float32Array(job.params);
    params[P.TILE_VALID_WIDTH]=params[P.FRAME_WIDTH]=width;
    params[P.TILE_VALID_HEIGHT]=params[P.FRAME_HEIGHT]=height;
    params[P.TILE_ORIGIN_X]=params[P.TILE_ORIGIN_Y]=0;
    return params;
  }
  async finish(capture,job,lane){
    const image=await this.preparePicture(capture,job,lane);
    const {width,height}=image;
    const gpu=this.gpu,P=window.HDRGpuParamLayout.indices,params=this.peakParams(job,width,height);
    if(params[P.HIGHLIGHT_MODE]===1 && job.adjustments[lane].highlight_compression_peak_measurement!=="manual"){
      params[P.HIGHLIGHT_ANCHOR]=job.detailPeak ?? await this.reduceDeliveryPeak(image,job,lane,params);
    }
    const finished=this.texture(width,height);
    const buffer=this.own(gpu.createStorageBuffer(params));this.device.queue.writeBuffer(buffer,0,params);
    const pipeline=await this.device.createRenderPipelineAsync({layout:gpu.pipelineLayout,
      vertex:{module:gpu.module,entryPoint:"vertexMain"},fragment:{module:gpu.module,entryPoint:"outputPictureFragmentMain",targets:[{format:"rgba32float"}]},primitive:{topology:"triangle-list"}});
    const dummy=this.texture(1,1,"rgba16float");
    const bind=gpu.bindGraphResources(image.createView(),dummy.createView(),{buffer},dummy.createView());
    try{
      const rows=this.strip(width);
      for(let row=0;row<height;row+=rows){await this.permit();const encoder=this.device.createCommandEncoder();
        const pass=encoder.beginRenderPass({colorAttachments:[{view:finished.createView(),loadOp:row?"load":"clear",storeOp:"store"}]});
        pass.setScissorRect(0,row,width,Math.min(rows,height-row));pass.setPipeline(pipeline);pass.setBindGroup(0,bind);pass.draw(3);pass.end();
        this.device.queue.submit([encoder.finish()]);await gpu.waitForSubmittedWork();}
    }finally{this.release(buffer);this.release(image);this.release(dummy);}
    return job.framing ? await this.compose(finished,job.framing,lane) : finished;
  }
  async compose(photo,layout,lane){
    const code=`
@group(0) @binding(0) var photo:texture_2d<f32>;
@group(0) @binding(1) var canvas:texture_storage_2d<rgba32float,write>;
@group(0) @binding(2) var<storage,read> p:array<f32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id:vec3u){
 let q=vec2i(i32(id.x),i32(id.y)+i32(p[2])); let size=vec2i(textureDimensions(canvas));
 if(any(q>=size)){return;}
 let inset=i32(p[0]);let border=i32(p[1]);let content=q-vec2i(inset);
 var color=vec4f(p[8],p[9],p[10],1.);
 if(all(q>=vec2i(border))&&all(q<size-vec2i(border))){color=vec4f(p[4],p[5],p[6],1.);}
 if(all(content>=vec2i(0))&&all(content<vec2i(textureDimensions(photo)))){color=textureLoad(photo,content,0);}
 textureStore(canvas,q,color);
}`;
    const module=this.device.createShaderModule({code});
    const pipeline=await this.device.createComputePipelineAsync({layout:"auto",compute:{module,entryPoint:"main"}});
    const colors=layout.colors[lane],values=new Float32Array([layout.frame+layout.border,layout.border,0,0,...colors[0],0,...colors[1],0]);
    const buffer=this.own(this.device.createBuffer({size:values.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}));
    const canvas=this.texture(layout.width,layout.height);
    this.device.queue.writeBuffer(buffer,0,values);
    const bind=this.device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
      {binding:0,resource:photo.createView()},{binding:1,resource:canvas.createView()},{binding:2,resource:{buffer}}]});
    try{
      const rows=this.strip(layout.width);
      for(let row=0;row<layout.height;row+=rows){
        await this.permit();values[2]=row;this.device.queue.writeBuffer(buffer,0,values);
        const encoder=this.device.createCommandEncoder(),pass=encoder.beginComputePass();
        pass.setPipeline(pipeline);pass.setBindGroup(0,bind);pass.dispatchWorkgroups(Math.ceil(layout.width/8),Math.ceil(Math.min(rows,layout.height-row)/8));pass.end();
        this.device.queue.submit([encoder.finish()]);await this.gpu.waitForSubmittedWork();
      }
    }finally{this.release(buffer);this.release(photo);}
    return canvas;
  }
  async reduceDeliveryPeak(image,job,lane,params){
    const {gpu,device}=this,P=window.HDRGpuParamLayout.indices;
    let pipeline;
    if(job.streamed&&!job.full_finish){
      this.streamPeakPipeline ??= device.createComputePipelineAsync({layout:"auto",compute:{
        module:device.createShaderModule({code:window.HDRWebGPUShaders.PEAK_REDUCTION_SHADER_SOURCE+`
@compute @workgroup_size(8,8) fn deliveryPeak(@builtin(global_invocation_id) id:vec3u){
  if(any(id.xy>=textureDimensions(peakSource))){return;}
  let stored=textureLoad(peakSource,vec2i(id.xy),0);
  let sdrV2=(peakParams[${P.HDR_LANE}]<0.5 || peakParams[${P.LINKED_SDR}]>0.5) && peakParams[${P.SDR_PEAK_LANE}]>0.5;
  recordPeak(peakSignalOf(stored.rgb*stored.a,sdrV2));
}`}),entryPoint:"deliveryPeak"}});
      pipeline=await this.streamPeakPipeline;
    }else{
      pipeline=await gpu.ensurePeakReductionPipeline("finishedPeakReductionMain");
    }
    await this.permit();
    return this.measurePeak(pipeline,image,job,lane,params,job.adjustments[lane].highlight_compression_peak_measurement);
  }
  async measureDetailBaseline(capture,job,lane){
    const image=job.streamed&&!job.full_finish ? capture : await this.preparePicture(capture,job,lane);
    try{
      return await this.reduceDeliveryPeak(image,job,lane,this.peakParams(job,image.width,image.height));
    }finally{
      // All baseline resources are retired before the actual picture starts.
      this.release(image);
    }
  }
  async finishRows(capture,job,lane,sendRows,timing){
    const {gpu,device}=this,P=window.HDRGpuParamLayout.indices;
    const {SHADER_SOURCE}=window.HDRWebGPUShaders;
    const width=capture.width,height=capture.height,rows=Math.min(HDRGpuDeliveryFinishing.streamRows(job),height);
    const rgb=job.deep_clean&&!job.row_file_upload;
    const stride=rgb?width*12:Math.ceil(width*16/256)*256;
    const params=this.peakParams(job,width,height);
    const start=timing?performance.now():0;
    if(params[P.HIGHLIGHT_MODE]===1 && job.adjustments[lane].highlight_compression_peak_measurement!=="manual"){
      params[P.HIGHLIGHT_ANCHOR]=job.detailPeak ?? await this.reduceDeliveryPeak(capture,job,lane,params);
    }
    timing?.("peak",performance.now()-start);
    const module=device.createShaderModule({code:SHADER_SOURCE+`
@fragment fn deliveryStrip(input:VertexOut)->@location(0) vec4f {
  return vec4f(scopeOutputAt(frameCoordinate(vec2i(input.position.xy))),1.0);
}`});
    const pipeline=await device.createRenderPipelineAsync({layout:gpu.pipelineLayout,vertex:{module,entryPoint:"vertexMain"},
      fragment:{module,entryPoint:"deliveryStrip",targets:[{format:"rgba32float"}]},primitive:{topology:"triangle-list"}});
    const strip=this.texture(width,rows),dummy=this.texture(1,1,"rgba16float");
    const buffer=this.own(gpu.createStorageBuffer(params));
    const readback=this.own(device.createBuffer({size:stride*rows+(rgb?4:0),
      usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}));
    const output=rgb?null:new Float32Array(width*rows*4);
    const rowHeader=rgb?new DataView(new ArrayBuffer(4)):null;
    const bind=gpu.bindGraphResources(capture.createView(),dummy.createView(),{buffer},dummy.createView());
    let mapMs=0,sendMs=0, packed, packPipeline, packGroup;
    try{
      if(rgb){
        // The fragment still computes the same RGBA32F output. Pack the
        // unchanged RGB bits on the GPU instead of shipping unused alpha.
        const module=device.createShaderModule({code:`
@group(0) @binding(0) var source:texture_2d<f32>;
@group(0) @binding(1) var<storage,read_write> packed:array<f32>;
@compute @workgroup_size(8,8) fn pack(@builtin(global_invocation_id) id:vec3u){
  let size=textureDimensions(source);
  if(any(id.xy>=size)){return;}
  let rgb=textureLoad(source,vec2i(id.xy),0).rgb;
  let pixel=(id.y*size.x+id.x)*3u+1u;
  packed[pixel]=rgb.r; packed[pixel+1u]=rgb.g; packed[pixel+2u]=rgb.b;
}`});
        const layout=device.createBindGroupLayout({entries:[
          {binding:0,visibility:GPUShaderStage.COMPUTE,texture:{sampleType:"unfilterable-float"}},
          {binding:1,visibility:GPUShaderStage.COMPUTE,buffer:{type:"storage"}},
        ]});
        packPipeline=await device.createComputePipelineAsync({layout:device.createPipelineLayout({bindGroupLayouts:[layout]}),
          compute:{module,entryPoint:"pack"}});
        packed=this.own(device.createBuffer({size:stride*rows+4,
          usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST}));
        packGroup=device.createBindGroup({layout,entries:[
          {binding:0,resource:strip.createView()},{binding:1,resource:{buffer:packed}},
        ]});
      }
      for(let row=0;row<height;row+=rows){
        await this.permit();
        const count=Math.min(rows,height-row);
        params[P.TILE_ORIGIN_Y]=row;
        device.queue.writeBuffer(buffer,0,params);
        const renderStart=timing?performance.now():0;
        const encoder=device.createCommandEncoder();
        const pass=encoder.beginRenderPass({colorAttachments:[{view:strip.createView(),loadOp:"clear",storeOp:"store"}]});
        pass.setScissorRect(0,0,width,count);pass.setPipeline(pipeline);pass.setBindGroup(0,bind);pass.draw(3);pass.end();
        if(rgb){
          rowHeader.setUint32(0,row,true);
          device.queue.writeBuffer(packed,0,rowHeader);
          const pack=encoder.beginComputePass();
          pack.setPipeline(packPipeline);pack.setBindGroup(0,packGroup);
          pack.dispatchWorkgroups(Math.ceil(width/8),Math.ceil(count/8));pack.end();
          encoder.copyBufferToBuffer(packed,0,readback,0,stride*count+4);
        }else{
          encoder.copyTextureToBuffer({texture:strip},{buffer:readback,bytesPerRow:stride},[width,count]);
        }
        device.queue.submit([encoder.finish()]);
        await readback.mapAsync(GPUMapMode.READ);
        let packet;
        if(rgb){
          packet=new Uint8Array(readback.getMappedRange(),0,stride*count+4);
        }else{
          const mapped=new Float32Array(readback.getMappedRange());
          if(stride===width*16)output.set(mapped.subarray(0,width*count*4));
          else for(let offset=0;offset<count;offset++)output.set(mapped.subarray(offset*stride/4,offset*stride/4+width*4),offset*width*4);
          readback.unmap();
          packet=output.subarray(0,width*count*4);
        }
        const sendStart=timing?performance.now():0;
        mapMs+=sendStart-renderStart;
        try{await sendRows(row,count,packet);}
        finally{if(rgb)readback.unmap();}
        if(timing)sendMs+=performance.now()-sendStart;
      }
    }finally{
      this.release(buffer);this.release(readback);this.release(packed);
      for(const texture of [strip,dummy,capture])this.release(texture);
      timing?.("render_and_map",mapMs);
      timing?.("transfer",sendMs);
    }
  }
  // The direct JPEG receiver only consumes RGB. Pack forward in the
  // reusable readback strip, preserving all float bits for validation.
  static packRgbRows(pixels) {
    const words=new Uint32Array(pixels.buffer,pixels.byteOffset,pixels.length);
    let out=0;
    for(let i=0;i<words.length;i+=4){
      words[out++]=words[i];words[out++]=words[i+1];words[out++]=words[i+2];
    }
    return pixels.subarray(0,out);
  }
  async read(texture,sendRows){
    const width=texture.width,height=texture.height,stride=Math.ceil(width*16/256)*256;
    const rows=Math.max(1,Math.min(sendRows?32:128,Math.floor(this.device.limits.maxBufferSize/stride)));
    const output=new Float32Array(width*(sendRows?rows:height)*4);
    const buffer=this.own(this.device.createBuffer({size:stride*rows,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}));
    try{for(let row=0;row<height;row+=rows){await this.permit();const count=Math.min(rows,height-row),encoder=this.device.createCommandEncoder();
      encoder.copyTextureToBuffer({texture,origin:[0,row]},{buffer,bytesPerRow:stride},[width,count]);this.device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);const mapped=new Float32Array(buffer.getMappedRange());
      for(let y=0;y<count;y++)output.set(mapped.subarray(y*stride/4,y*stride/4+width*4),((sendRows?0:row)+y)*width*4);
      buffer.unmap();
      if(sendRows)await sendRows(row,count,output.subarray(0,width*count*4));}
    }finally{this.release(buffer);this.release(texture);}return output;
  }
};
