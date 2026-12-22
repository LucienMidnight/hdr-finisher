// Every font in the app comes from the type tokens in visual-tokens.css, and
// no size token is below the agreed minimum of 11px.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const dir=path.join(__dirname,'../frontend');
const MIN_PX=11;
const tokens=fs.readFileSync(path.join(dir,'visual-tokens.css'),'utf8');
const sources=fs.readdirSync(dir).filter(f=>/\.(css|html|js)$/.test(f)&&!/^(webgpu-shaders|gpu-)/.test(f));
const splash='../desktop/splash';
for(const file of fs.readdirSync(path.join(dir,splash))){
 if(/\.(css|html|js)$/.test(file))sources.push(splash+'/'+file);
}
const withoutFontFaces=text=>text.replace(/@font-face\s*\{[^}]*\}/g,'');

test('size tokens never go below the minimum',()=>{
 const sizes=[...tokens.matchAll(/--font-size-([\w-]+):\s*([^;]+);/g)];
 assert.ok(sizes.length>=8);
 assert.ok(tokens.includes(`--font-size-min: ${MIN_PX}px;`));
 for(const [,name,value] of sizes)for(const px of value.matchAll(/(\d+(?:\.\d+)?)px/g))assert.ok(Number(px[1])>=MIN_PX,`--font-size-${name} is ${value}`);
});

test('font sizes, weights and families are written with tokens',()=>{
 const bad=[];
 for(const file of sources){
  const text=withoutFontFaces(fs.readFileSync(path.join(dir,file),'utf8'));
  text.split(/\r?\n/).forEach((line,i)=>{
   if(file==='visual-tokens.css'&&/^\s*--/.test(line))return;
   for(const m of line.matchAll(/(?<![-\w])(font-size|font-weight|font-family|font)\s*:\s*([^;}"']+)/g)){
    const [,prop,value]=m;
    if(/^(inherit|initial|0)\s*$/.test(value.trim()))continue;
    if(prop==='font-size'&&/^var\(--font-size-[\w-]+\)\s*$/.test(value.trim()))continue;
    if(prop==='font-weight'&&/^var\(--(font-weight-|panel-title-|group-title-)[\w-]+\)\s*$/.test(value.trim()))continue;
    if(prop==='font-family'&&/^var\(--(font-(title|body|mono)|panel-title-font-family|group-title-font-family)\)\s*$/.test(value.trim()))continue;
    if(prop==='font'&&!/\d(px|em|rem|pt)|\b[1-9]00\b|sans-serif|monospace|system-ui|Afacad|Segoe/.test(value))continue;
    if(prop==='font-size'&&/var\(--((page|panel|group)-title|tab)-font-size\)/.test(value))continue;
    bad.push(`${file}:${i+1} ${m[0].trim()}`);
   }
   if(/\.font\s*=\s*["'`]/.test(line)||/['"]font-size['"]\s*:/.test(line))bad.push(`${file}:${i+1} ${line.trim().slice(0,120)}`);
  });
 }
 assert.deepEqual(bad,[]);
});

test('old font aliases are gone',()=>{
 for(const file of sources){
  const text=fs.readFileSync(path.join(dir,file),'utf8');
  assert.doesNotMatch(text,/var\(--(sans|mono|display|font-sans|font-display|font-technical)\b/,file);
 }
});

test('editor and splash styles use the shared palette and type metrics',()=>{
 const bad=[];
 for(const file of sources.filter(name=>name.endsWith('.css')&&name!=='visual-tokens.css')){
  const css=fs.readFileSync(path.join(dir,file),'utf8').replace(/\/\*[^]*?\*\//g,'');
  for(const [,property,value] of css.matchAll(/(?:^|[;{])\s*([\w-]+)\s*:\s*([^;}]+)/g)){
   const color=/#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})\b|\b(?:rgba?|hsla?|oklch|oklab)\(/i;
   const metric=/^(?:letter-spacing|line-height)$/.test(property)&&/^-?[\d.]/.test(value)&&value.trim()!=='0';
   if(color.test(value)||metric)bad.push(`${file}: ${property}: ${value}`);
  }
 }
 assert.deepEqual(bad,[]);
});

// Keep this check usable in the deterministic job, which runs Node without
// npm install. Inspect declarations, not picker values, SVG paths, or the
// colours of the image/overlay pixels drawn into a canvas.
function styleFindings(source, file) {
 const findings=[];
 const report=(kind,detail)=>findings.push({file,kind,detail});
 const css=(text)=>{
  const clean=withoutFontFaces(text.replace(/\/\*[^]*?\*\//g,'').replace(/url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)/gi,'url()'));
  for(const [,selector,block] of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)){
   const icon=/(?:\bsvg|\.window-control img|[.-]icon(?:\.sm)?|\.product-(?:logo|mark)|\.mark)(?:::[\w-]+)?\s*$/i.test(selector)
     || /(?:^|;)\s*(?:-webkit-)?mask:\s*(?:url|var)\(/i.test(block);
   for(const [,key,raw] of block.matchAll(/(?:^|;)\s*([\w-]+)\s*:\s*([^;]+)/g)){
    const prop=key.toLowerCase(),value=raw.replace(/\s*!important\s*$/i,'').trim();
    const detail=selector.trim()+' { '+key+': '+value+' }';
    if(file==='visual-tokens.css'&&key.startsWith('--')){
     if(/\bcolor-mix\s*\(/i.test(value)&&!['--accent-strong','--accent-low'].includes(key))report('mix',detail);
     continue;
    }
    const literal=value.replace(/var\(\s*--[\w-]+\s*\)/gi,'').trim();
    if(/\bcolor-mix\s*\(/i.test(value))report('mix',detail);
    else if(/#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})\b|\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color|light-dark)\s*\(/i.test(literal)
      || /(?<![\w-])(?:black|white|red|green|blue|gray|grey|yellow|orange|cyan|magenta|purple|lime|pink)\b/i.test(literal)
      || (/^(?:color|background(?:-color)?|fill|stroke|[\w-]+-color)$/.test(prop)&&/^[a-z]+$/i.test(literal)&&!/^(none|currentColor|transparent|CanvasText|Highlight|inherit|initial|unset|revert)$/i.test(literal)))report('colour',detail);
    if(/^border(?:-[\w-]+)?-radius$/.test(prop)){
     const corners=value.replace(/var\(\s*--radius-[\w-]+\s*\)/g,'').trim();
     if(!/^(?:(?:0|inherit|initial|unset|\/)\s*)*$/.test(corners))report('corner',detail);
    }
    if(/^(?:box|text)-shadow$/.test(prop)&&!/^(?:none|inherit|initial|unset|[,\s]*)$/.test(literal))report('shadow',detail);
    if(/^(?:filter|backdrop-filter|--[\w-]+-filter)$/.test(prop)&&/\b(?:drop-shadow|brightness|invert|grayscale|hue-rotate|saturate|contrast)\(/i.test(literal))report('effect',detail);
    if(/^(?:font(?:-size|-weight|-family)?|letter-spacing|line-height)$/.test(prop)&&!/^(?:inherit|initial|unset|0|[\s/]*)$/.test(literal))report('type',detail);
    if(icon&&value!=='100%'&&/^(?:(?:min-|max-)?(?:width|height)|flex(?:-basis)?)$/.test(prop)&&/\d(?:px|r?em|pt|%)/.test(literal))report('icon',detail);
   }
  }
 };
 if(file.endsWith('.css'))css(source);
 else {
  for(const [,style] of source.matchAll(/<style\b[^>]*>([^]*?)<\/style>/gi))css(style.replaceAll('{{','{').replaceAll('}}','}'));
  for(const [,quote,style] of source.matchAll(/(?:\sstyle\s*=|\.style\.cssText\s*=)\s*(["'`])([^]*?)\1/gi))css('inline{'+style+'}');
  for(const [,prop,q,val] of source.matchAll(/\.style\.(\w+)\s*=\s*(["'`])([^]*?)\2/g)){
   css('inline{'+prop.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())+':'+val+'}');
  }
  for(const [,prop,q,val] of source.matchAll(/\bstyle\.setProperty\(\s*["']([\w-]+)["']\s*,\s*(["'`])([^]*?)\2/g))css('inline{'+prop+':'+val+'}');
  if(/\bcolor-mix\s*\(/i.test(source)&&!findings.some(f=>f.kind==='mix'))report('mix','colour recipe outside the palette');
  if(/\bbackgroundColor\s*:[^;\n]*#[a-f0-9]{6}\b/i.test(source))report('native','window background');
 }
 return findings;
}

test('design check catches literal and mixed UI styles without treating image data as styling',()=>{
 for(const [file,source,kind] of [
  ['new.css','a{display:block;color:color-mix(in srgb,var(--accent),transparent)}','mix'],
  ['visual-tokens.css',':root{--new:color-mix(in srgb,var(--accent),white)}','mix'],
  ['new.css','a:hover{background:linear-gradient(white,var(--panel))}','colour'],
  ['new.css','a{border-top-left-radius:2px!important}','corner'],
  ['new.css','a{border-radius:var(--space-4)}','corner'],
  ['new.js',"x.style.borderRadius='4px'",'corner'],
  ['new.css','.product-logo{max-width:130px}','icon'],
  ['new.css','a{box-shadow:0 0 1px var(--shadow)}','shadow'],
  ['new.css','a{filter:drop-shadow(0 0 2px var(--accent))}','effect'],
  ['new.css','@media(width>500px){button svg{width:16px}}','icon'],
  ['new.html','<style>button:focus{font:12px system-ui}</style>','type'],
  ['new.html','<div style="border-radius:50%"></div>','corner'],
  ['new.js',"x.style.setProperty('--edge', 'oklch(70% 0 0)')",'colour'],
  ['new.js',"x.style.borderColor='red'",'colour'],
  ['new.js',"x.style.cssText='display:block;letter-spacing:.1em'",'type'],
 ])assert.ok(styleFindings(source,file).some(item=>item.kind===kind),source);
 assert.deepEqual(styleFindings('input.value="#ff263d"; ctx.fillStyle="rgb(1 2 3)"; x.style.color="var(--text)"','new.js'),[]);
 assert.deepEqual(styleFindings('button svg{width:var(--chevron-size);fill:currentColor}a{border-radius:var(--radius-1) 0;box-shadow:var(--plate-lift)}','new.css'),[]);
});

test('editor, Library, launcher, Proof and splash cannot add hardcoded styles during V1-126',()=>{
 // Outstanding review counts, not approved values. Remove each entry as
 // Steve signs off the replacement. A new file or category starts at zero.
 const pending={
  'hsl.css':{effect:1},
  'launcher.html':{effect:1},
  'photo-library.css':{mix:2},
  'styles.css':{effect:10,mix:24,colour:1},
  'visual-controls.css':{mix:5},
  '../backend/hdr_finisher/main.py':{colour:3,type:1},
  '../desktop/main.js':{native:1},
  '../desktop/lib/splash-window.js':{native:1},
  '../../docs/design/component-sheet.html':{mix:4,shadow:1},
 };
 const files=[...sources,...fs.readdirSync(dir).filter(f=>f.endsWith('.js')&&!sources.includes(f)), '../backend/hdr_finisher/main.py', '../desktop/main.js',
  '../desktop/lib/splash-window.js','../../docs/design/component-sheet.html'];
 const findings=files.flatMap(file=>styleFindings(fs.readFileSync(path.join(dir,file),'utf8'),file));
 const counts={};
 for(const {file,kind} of findings){
  counts[file]??={};
  counts[file][kind]=(counts[file][kind]||0)+1;
 }
 const excess=findings.filter(({file,kind})=>counts[file][kind]>(pending[file]?.[kind]??0));
 assert.deepEqual(excess,[]);
});
