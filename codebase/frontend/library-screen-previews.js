/* Finished screen previews: persistent Fit pictures, never detail previews. */
window.HDRLibraryScreenPreviews = (() => {
  let pending = 0;
  const captures=[];
  const pipelines = new WeakMap();
  // A 25-40 MB capture body streamed by the frame's own fetch blocks its main
  // thread for most of a second. The upload worker owns the whole request.
  const upload=(url,body,signal)=>HDRLibraryUpload.send(url,{body,signal});
  const display = () => ({display_width:Math.min(2560,Math.round(screen.width*(devicePixelRatio||1))),
    display_height:Math.min(2560,Math.round(screen.height*(devicePixelRatio||1)))});
  function query(path,hdr) { return new URLSearchParams({path,lane:hdr?'hdr':'sdr',...display()}); }
  function capture(gpu,meta,canvas,hdr,isCurrent=()=>true,signal) {
    if (meta.denoise_notice) return;
    const current=()=>!signal?.aborted&&isCurrent();
    if (window.HDRLibraryForeground?.active() && !meta.buildPreview && !meta.handoff)return;
    if (!current() || meta.edge !== 2560 || meta.route !== 'library-live' || (!meta.buildPreview && pending >= 2)) return;
    pending++;
    const status={lane:hdr?'hdr':'sdr',stage:'readback'};captures.push(status);if(captures.length>20)captures.shift();
    HDRLibraryStopwatch('picture_stored_screen_preview_capture',{path:meta.path,picture_size:'screen preview'});
    const params = query(meta.path,hdr);
    if(meta.buildPreview)params.set("protected","true");
    for (const [key,value] of Object.entries({grade_identity:meta.screen_grade_identity || meta.grade_identity,source_key:meta.source_key,cache_epoch:meta.cache_epoch || 0,
      source_width:meta.source_width,source_height:meta.source_height})) params.set(key,value);
    // Commands are submitted after the current draw; mapping/HTTP/encoding
    // are deliberately not awaited by the draw or its scene lease.
    const read=()=>gpu.analyzeScope(canvas,{width:meta.width,height:meta.height,tier:'picture',raw:'rgba',snapshot:true});
    const task=read()
      .then(async pixels => {
        if (!current()) { status.stage='superseded';return; }
        status.stage='upload';
        if (!pixels) throw Error('No finished GPU pixels for screen preview.');
        for (const name of ['width','height','stride']) params.set(name,pixels[name]);
        const response = await upload('/api/library/stored-screen-preview?'+params,pixels.body,signal);
        status.http=response.status;
        // Opportunistic uploads can lose their indexed photo/grade before
        // arrival. Only an explicit Build Previews request needs an error.
        if (!meta.buildPreview && response.status===409) { status.stage='superseded';return; }
        if (!response.ok || (meta.buildPreview && response.status!==200)) throw Error('Stored screen preview was not saved: '+response.status);
        status.stage='accepted';
      }).catch(error=>{
        if (!current() || error.foregroundYield && !meta.buildPreview && !meta.handoff) { status.stage='superseded';return; }
        throw error;
      }).finally(()=>pending--);
    if(meta.buildPreview || meta.handoff)return task;
    void task.catch(error=>{status.stage='failed';status.error=error.message;console.debug('Stored screen preview:',error.message);});
  }
  const shader = `
    override white:f32=203.0;
    @group(0) @binding(0) var picture:texture_2d<u32>;
    @vertex fn vertex(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
      var p=array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3));return vec4f(p[i],0,1);
    }
    fn encode(v:vec3f)->vec3f {let a=abs(v);return sign(v)*select(1.055*pow(a,vec3f(1.0/2.4))-.055,a*12.92,a<=vec3f(.0031308));}
    fn pq(v:vec3f)->vec3f {let p=pow(v,vec3f(1.0/78.84375));return 10000.0*pow(max(p-.8359375,vec3f(0))/max(18.8515625-18.6875*p,vec3f(.000001)),vec3f(1.0/.1593017578125));}
    fn p3(v:vec3f)->vec3f {return vec3f(dot(v,vec3f(1.3435782526,-.2821796705,-.0613985821)),dot(v,vec3f(-.0652974528,1.0757879158,-.0104904631)),dot(v,vec3f(.0028217873,-.0195984945,1.0167767073)));}
    fn aces(v:vec3f)->vec3f {return vec3f(dot(v,vec3f(.9746957086,.0216339017,.0036703891)),dot(v,vec3f(.0016784991,.9977360501,.0005854508)),dot(v,vec3f(.0048862547,.0211319326,.9739818130)));}
    fn srgb(v:vec3f)->vec3f {return vec3f(dot(v,vec3f(1.7048873310,-.6241572745,-.0808867739)),dot(v,vec3f(-.1295209353,1.1383993260,-.0087792418)),dot(v,vec3f(-.0241270599,-.1246206123,1.1488221099)));}
    @fragment fn sdr(@builtin(position) p:vec4f)->@location(0) vec4f {return vec4f(vec3f(textureLoad(picture,vec2i(p.xy),0).rgb)/255.0,1);}
    @fragment fn hdr(@builtin(position) p:vec4f)->@location(0) vec4f {return vec4f(encode(p3(pq(vec3f(textureLoad(picture,vec2i(p.xy),0).rgb)/65535.0)/203.0)),1);}
    @fragment fn hdrSdr(@builtin(position) p:vec4f)->@location(0) vec4f {let rgb=max(srgb(aces(pq(vec3f(textureLoad(picture,vec2i(p.xy),0).rgb)/65535.0)*(.18/white))),vec3f(0));return vec4f(encode(rgb/(vec3f(1)+rgb)),1);}
  `;
  async function load(photo,canvas,signal,current,hdr,admit=async()=>{}) {
    hdr = HDRLibraryQuery.displayHDR(photo,hdr);
    const started=performance.now();
    const stage=(name,at)=>HDRLibraryStopwatch('picture_stored_screen_preview_'+name,{path:photo.path,rendition:hdr?'hdr':'sdr',picture_size:'screen preview',duration_ms:performance.now()-at});
    const response=await fetch('/api/library/stored-screen-preview?'+query(photo.path,hdr),{signal});
    if(response.status===204)return null;
    if(!response.ok)return null;
    const meta={...JSON.parse(response.headers.get('X-Preview-Meta')),route:'stored-screen-preview',edge:2560,cache_hit:true};
    const body=await response.arrayBuffer();
    stage("fetch",started);
    const setupStarted=performance.now();
    if(!current()||signal.aborted)throw new DOMException('Invalidated','AbortError');
    await window.HDRLibraryGrants?.waitForGrade(signal);
    const gpu=await HDRLibraryPictures.initialize();
    await admit(meta);
    canvas.width=meta.width;canvas.height=meta.height;
    const context=canvas.getContext('webgpu'),surface=gpu.configureSurface(canvas,context,hdr);
    let cache=pipelines.get(gpu.device);if(!cache){cache=new Map();pipelines.set(gpu.device,cache);}
    const id=surface.format+':'+hdr+':'+meta.white;
    let pipeline=cache.get(id);
    if(!pipeline){const module=gpu.device.createShaderModule({code:shader});pipeline=await gpu.device.createRenderPipelineAsync({layout:'auto',
      vertex:{module,entryPoint:'vertex'},fragment:{module,entryPoint:hdr?(surface.hdr?'hdr':'hdrSdr'):'sdr',...(!surface.hdr&&hdr?{constants:{white:meta.white}}:{}),targets:[{format:surface.format}]},primitive:{topology:'triangle-list'}});cache.set(id,pipeline);}
    stage("setup",setupStarted);
    const uploadStarted=performance.now();
    const texture=gpu.device.createTexture({size:[meta.width,meta.height],format:hdr?'rgba16uint':'rgba8uint',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
    try {
      window.HDRLibraryForeground?.check("stored-preview-upload",photo.path);
      gpu.device.queue.writeTexture({texture},body,{bytesPerRow:meta.width*(hdr?8:4)},[meta.width,meta.height]);
      stage("upload",uploadStarted);
      if(!current()||signal.aborted)throw new DOMException('Invalidated','AbortError');
      const drawStarted=performance.now();
      const encoder=gpu.device.createCommandEncoder(),pass=encoder.beginRenderPass({colorAttachments:[{view:context.getCurrentTexture().createView(),loadOp:'clear',storeOp:'store'}]});
      pass.setPipeline(pipeline);pass.setBindGroup(0,gpu.device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:texture.createView()}]}));pass.draw(3);pass.end();
      window.HDRLibraryForeground?.check("stored-preview-draw",photo.path);
      gpu.device.queue.submit([encoder.finish()]);await gpu.device.queue.onSubmittedWorkDone();
      stage("gpu_draw",drawStarted);
    } finally {await gpu.device.queue.onSubmittedWorkDone().catch(()=>{});texture.destroy();}
    canvas.dataset.picturePath=photo.path;canvas.dataset.pictureEdge='2560';canvas.dataset.pictureKey=meta.key;
    canvas.dataset.rendition=hdr?'hdr':'sdr';
    HDRLibraryStopwatch('picture_stored_screen_preview_draw',{path:photo.path,rendition:hdr?'hdr':'sdr',picture_size:'screen preview',step:'sharp draw',duration_ms:performance.now()-started});
    return meta;
  }
  return Object.freeze({capture,load,display,tryCapture:()=>{if(pending>=2)return false;pending++;return true;},endCapture:()=>pending--,snapshot:()=>({pending,captures})});
})();
