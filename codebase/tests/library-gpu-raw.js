/* GPU-developed camera RAW grid thumbnails in the real app, against Grade's
 * CPU development of the same photos (finished SDR and HDR pictures, agreed
 * perceptual limits). Photos are copied first; originals are only read.
 * Samples: HDR_FINISHER_GPU_RAW_SAMPLES (semicolon-separated paths), else a
 * the approved shared camera RAW samples. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..'), out = path.join(root, 'output', 'library-gpu-raw');
const python = require('../tools/lib/platform.cjs').pythonExecutable();
const defaults = [
  require('./helpers/photos-root.cjs').photosPath('D:/Photos/HDR Test Images/IMG_0790.CR2'),
  require('./helpers/photos-root.cjs').photosPath('D:/Photos/HDR Test Images/2025_0730_1331_3.arw'),
  require('./helpers/photos-root.cjs').photosPath('D:/Photos/HDR Test Images/A7R00619.ARW'),
  require('./helpers/photos-root.cjs').photosPath('D:/Photos/HDR Test Images/DSC_3931.NEF'),
  require('./helpers/photos-root.cjs').photosPath('D:/Photos/HDR Test Images/IMG_7723.CR3'),
];
const samples = process.env.HDR_FINISHER_GPU_RAW_SAMPLES ? process.env.HDR_FINISHER_GPU_RAW_SAMPLES.split(';') : defaults;
for(const sample of samples)assert.ok(fs.existsSync(sample),'Missing curated RAW sample: '+sample);
fs.mkdirSync(out, { recursive: true });
const folder = fs.mkdtempSync(path.join(out, 'photos-'));
const permanent = path.join(root, 'output', 'test-photos', 'gpu-raw');
fs.mkdirSync(permanent, {recursive:true});
const photos = samples.map(sample => {
  if(path.resolve(sample).startsWith(path.resolve(root,'output/test-photos')+path.sep))return sample;
  const copy = path.join(permanent, path.basename(sample));
  if(!fs.existsSync(copy))fs.copyFileSync(sample, copy);
  return copy;
});
const png = path.join(folder, 'not-raw.png');
fs.copyFileSync(path.join(root, 'tests', 'fixtures', 'sdr_gradient.png'), png);

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.HDR_FINISHER_URL, { waitUntil: 'networkidle' });
    const frame = page.frame({ url: /\/library(?:\?|$)/ }) || page.mainFrame();
    await frame.waitForFunction(() => window.HDRLibraryGpuRaw, null, { timeout: 60000 });
    // A narrow, odd-sized sensor makes every row cheap to compare, including
    // the seams and a partial final workgroup. Check signed pixels before
    // display, full-sensor measurements and the actual scratch allocation.
    const strips = await frame.evaluate(async () => {
      const width = 127, height = 5507, n = width * height;
      const codes = Uint16Array.from({length:n}, (_, i) => (i * 1873 ^ (i >> 3)) & 16383);
      const identity = [[1,0,0],[0,1,0],[0,0,1]];
      const meta = {
        width, height, flip:6, sample_stride:7, cfa_raw:[0,1,3,2], cfa_rgb:[0,1,1,2],
        raw_black:[512,512,512,512], raw_white:[16383,16383,16383,16383],
        rgb_black:[512,512,512], rgb_white:[16383,16383,16383], wb:[2,1,1.5],
        threshold:0.95, calibration_gain:1, camera_to_acescg:identity, xyz_cam:identity, acescg_to_bt2020:identity,
      };
      // Different subpixel offsets per colour expose a swapped or overwritten plane.
      meta.lens_grid = {coordinate_width:2, coordinate_height:2};
      const lensData = new Float32Array([0,width-1].flatMap(y => [0,height-1].flatMap(x =>
        [x+.25,y-.75,x-.5,y+.5,x+.75,y+.25])));
      const run = (preview,edges=[640,2560]) => HDRLibraryGpuRaw.developRaw({mosaic:new Uint8Array(codes.buffer),meta,lensData,edges,preview});
      const full = await run(false), banded = await run(true);
      const same = (a,b) => {
        const x = new Uint32Array(a), y = new Uint32Array(b);
        return x.length === y.length && x.every((v,i) => v === y[i]);
      };
      for (const edge of [640,2560]) {
        if (!full.reduced[edge].planes.every((plane,c) => same(plane,banded.reduced[edge].planes[c])))
          throw Error('Different RAW pixels across preview strips at '+edge);
      }
      if (!same(full.samples.buffer,banded.samples.buffer) || JSON.stringify(full.peaks)!==JSON.stringify(banded.peaks))
        throw Error('Different RAW measurements across preview strips');
      return {full:full.memory_peak_bytes, banded:banded.memory_peak_bytes};
    });
    assert.ok(strips.banded < strips.full, JSON.stringify(strips));
    const result = await frame.evaluate(async ({ photos, png }) => {
      const settings = await (await fetch('/api/library/cache-settings')).json();
      const rows = [];
      for (const photo of photos) {
        const started = performance.now();
        const meta = await HDRLibraryGpuRaw.thumbnail(photo, 640);
        rows.push({ path: photo, ms: Math.round(performance.now() - started), key: meta?.key, route: meta?.route, cache_hit: !!meta?.cache_hit, gpu_ms: meta?.gpu_development_ms });
      }
      const again = await HDRLibraryGpuRaw.thumbnail(photos[0], 640);
      const skipped = await HDRLibraryGpuRaw.thumbnail(png, 640).then(()=>null,error=>error.message);
      return { location: settings.location, rows, againCached: !!again?.cache_hit, againKey: again?.key, skipped };
    }, { photos, png });
    fs.writeFileSync(path.join(out, 'app-result.json'), JSON.stringify(result, null, 1));
    assert.deepEqual(errors, [], 'No page errors');
    for (const row of result.rows) assert.equal(row.route, 'gpu-raw-thumbnail', `${path.basename(row.path)} took the GPU route`);
    assert.ok(result.againCached && result.againKey === result.rows[0].key, 'A repeat request is answered from the cache');
    assert.match(result.skipped, /no supported GPU development route/, 'Unsupported RAW development reports its refusal without switching to CPU');
    const report = JSON.parse(execFileSync(python, [path.join(root, 'tools', 'gpu_raw_prototype', 'compare_library.py'), path.join(out, 'app-result.json')], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 24 }).trim().split('\n').at(-1));
    console.log(JSON.stringify({ rows: result.rows.map(r => ({ photo: path.basename(r.path), app_ms: r.ms, gpu_ms: r.gpu_ms })), compare: report }));
    for (const row of report.photos) {
      for (const lane of ['sdr', 'hdr']) assert.ok(row[lane].passed, `${row.photo} ${lane}: mean ${row[lane].mean}, p99.9 ${row[lane].p999}`);
    }
  } finally {
    await browser.close();
    assert.ok(path.resolve(folder).startsWith(path.resolve(out)+path.sep));
    fs.rmSync(folder, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
