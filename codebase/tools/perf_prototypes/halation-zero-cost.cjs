// Never use this diagnostic's deliberately altered pixels for picture review.
// Run through tests/run-in-electron.js, inside the usual GPU lock.
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const root = path.resolve(__dirname, '../..');
const read = name => fs.readFileSync(path.join(root, 'frontend', name), 'utf8');
const once = (source, anchor, replacement) => {
  if (source.split(anchor).length !== 2) throw Error('Unexpected diagnostic anchor: ' + anchor);
  return source.replace(anchor, replacement);
};

const keepSplit = process.env.HALATION_KEEP_SPLIT === '1';
const source = read('gpu-params.js');
const anchor = /params\[GPU_PARAMS\.HALATION_ENABLED\] = [^;]+;/g;
if (Array.from(source.matchAll(anchor)).length !== 1) throw Error('Unexpected Halation parameter assignment');
const files = { 'gpu-params.js': source.replace(anchor, 'params[GPU_PARAMS.HALATION_ENABLED] = 0;') };
if (keepSplit) {
  let tiled = once(read('webgpu-preview.js'), 'const pointwiseCheckpoint = (options.seedFilmCheckpoint || Boolean(cachedTiledCheckpoint))',
    'const floorSplit = options.gradePreview && options.gradeMemory && !measureOnly;\n' +
    '      const pointwiseCheckpoint = (floorSplit || options.seedFilmCheckpoint || Boolean(cachedTiledCheckpoint))');
  tiled = once(tiled, 'if (!checkpointHit && filmSpatialPlan && spatialHalo === 0 && (!options.seedFilmCheckpoint || !checkpointKey))',
    'if (!floorSplit && !checkpointHit && filmSpatialPlan && spatialHalo === 0 && (!options.seedFilmCheckpoint || !checkpointKey))');
  tiled = once(tiled, '      const batchedTiles = upstreamTiles.length',
    '      if (floorSplit && options.tier === "interactive") {\n' +
    '        const totals = tiles => tiles.reduce((n, t) => n + t.haloRect.width * t.haloRect.height, 0);\n' +
    '        window.__halationFloorPlan = { halo, detailHalo, spatialHalo, upstreamPixels: totals(upstreamTiles), filmPixels: totals(filmTiles) };\n' +
    '      }\n      const batchedTiles = upstreamTiles.length');
  files['webgpu-preview.js'] = tiled;
}

const target = path.join(root, 'tests/performance/grade-peak-fit-speed.js');
let driver = fs.readFileSync(target, 'utf8');
const entry = '    if (probe) await page.addInitScript';
driver = once(driver, entry, `    for (const [name, body] of Object.entries(${JSON.stringify(files)})) {
      await page.route('**/' + name + '*', route => route.fulfill({ body, contentType: 'application/javascript' }));
    }
` + entry);
driver = once(driver, '        report.cells.push(cell);',
  '        cell.plan = await page.evaluate(() => window.__halationFloorPlan);\n        report.cells.push(cell);');
driver = once(driver, "route.includes('split Film')), !values.unbounded,",
  `route.includes('split Film')), ${keepSplit},`);

const run = new Module(target, module);
run.filename = target;
run.paths = Module._nodeModulePaths(path.dirname(target));
run._compile(driver, target);
