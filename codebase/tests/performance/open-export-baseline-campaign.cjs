// Rerun the whole open/export baseline with one command, one locked app launch at a time,
// then print a summary table. Measurement only.
//
//   node tests/performance/open-export-baseline-campaign.cjs [--reps 2] [--photos sony,canon,steve]
//     [--first-rep 1] [--proof-photo sony] [--proof-format avif_gain_map] [--label perf-baseline] [--out output/open-export-baseline/<stamp>]
//   node tests/performance/open-export-baseline-campaign.cjs --summarize <folder> [--runs sony-1,canon-1]
//
// Exits non-zero if any launch failed. The summary covers only the launches this
// invocation completed (listed in runs.json). Each invocation creates a new folder.
//
// Each launch: cold open → Fit exact → 50% → 100% → Fit, then AVIF and JPEG Ultra HDR
// exports (order alternates by repetition). The proof photo adds a full-size Proof on its first launch.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {machineSettings} = require('../../tools/lib/platform.cjs');

const root = path.resolve(__dirname, '../..');
const option = (name, fallback) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback;
const baseline = path.join(root, 'output/open-export-baseline');
const python = path.join(root, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python');

const range = (values, digits = 1) => {
  const v = values.filter(Number.isFinite);
  if (!v.length) return '—';
  const lo = Math.min(...v).toFixed(digits), hi = Math.max(...v).toFixed(digits);
  return lo === hi ? lo : `${lo}–${hi}`;
};

const complete = run => run?.completed === true && run.errors?.length === 0;

function summarize(folder, names) {
  if (!names.every(name => /^(sony|canon|steve)-[1-9]\d*$/.test(name))) throw Error('Invalid run name');
  const runs = names.map(name => JSON.parse(fs.readFileSync(path.join(folder, `${name}.json`), 'utf8')))
    .filter(complete);
  const lines = ['| Photo | Action | Whole wait (s) | Route | Retries | Tree peak (GB) | App footprint (GB) |', '| --- | --- | ---: | --- | ---: | ---: | ---: |'];
  const photos = [...new Set(runs.map(r => r.which))];
  for (const which of photos) {
    const mine = runs.filter(r => r.which === which);
    const peak = rows => `${range(rows.map(r => r?.memory?.gb), 2)} | ${range(rows.map(r => r?.appFootprint?.gb), 2)}`;
    lines.push(`| ${which} | Open → first picture | ${range(mine.map(r => r.open?.firstMs / 1000))} | | | | |`);
    lines.push(`| ${which} | Open → exact Fit | ${range(mine.map(r => r.open?.exactMs / 1000))} | | | ${peak(mine.map(r => r.open))} |`);
    for (const zoom of [50, 100]) {
      const z = mine.map(r => r.zooms?.find(row => row.percent === zoom));
      lines.push(`| ${which} | Zoom ${zoom}% exact | ${range(z.map(row => row?.exactMs / 1000))} | | | ${peak(z)} |`);
    }
    for (const format of ['avif_gain_map', 'jpeg_ultrahdr']) {
      const exports = mine.flatMap(r => (r.exports || []).filter(row => row.format === format));
      for (const route of new Set(exports.map(row => row.route))) {
        const e = exports.filter(row => row.route === route);
        lines.push(`| ${which} | Export ${format} | ${range(e.map(row => row.wallSeconds))} | ${route ?? 'unknown'} | ${range(e.map(row => row.ceilingRetries.length), 0)} | ${peak(e)} |`);
      }
    }
    const proofs = mine.map(r => r.proof).filter(Boolean);
    if (proofs.length) lines.push(`| ${which} | Full-size Proof ${proofs[0].format} | ${range(proofs.map(p => p.wallSeconds))} | ${proofs[0].artifact?.renderer ?? ''} | ${range(proofs.map(p => p.ceilingRetries), 0)} | ${peak(proofs)} |`);
  }
  const text = lines.join('\n');
  return text + '\n';
}

if (process.argv.includes('--summarize')) {
  const folder = path.resolve(option('--summarize'));
  const listed = option('--runs', null);
  const names = listed ? listed.split(',') : JSON.parse(fs.readFileSync(path.join(folder, 'runs.json'), 'utf8')).completed;
  process.stdout.write(summarize(folder, names));
  return;
}

const reps = Number(option('--reps', '2'));
const photos = option('--photos', 'sony,canon').split(',');
if (new Set(photos).size !== photos.length || !photos.every(name => ['sony', 'canon', 'steve'].includes(name)))
  throw Error('Choose each photo at most once: sony, canon, steve');
const firstRep = Number(option('--first-rep', '1'));
if (![reps, firstRep, reps + firstRep].every(Number.isSafeInteger) || reps < 1 || firstRep < 1)
  throw Error('--reps and --first-rep must be positive integers');
const proofPhoto = option('--proof-photo', 'sony');
const proofFormat = option('--proof-format', 'avif_gain_map');
const label = option('--label', 'perf-open-export');
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const out = path.resolve(option('--out', path.join(baseline, `${stamp}-${process.pid}`)));
if (path.dirname(out) !== baseline) throw Error(`--out must be a new child directory of ${baseline}`);
fs.mkdirSync(baseline, {recursive: true});
if (fs.realpathSync(baseline) !== path.join(fs.realpathSync(root), 'output/open-export-baseline'))
  throw Error('Baseline output must not be redirected outside its scratch directory');
fs.mkdirSync(out);
const env = {...process.env, HDR_FINISHER_ELECTRON_WINDOW_SIZE: process.env.HDR_FINISHER_ELECTRON_WINDOW_SIZE || machineSettings().windowSize,
  HDR_FINISHER_EXPORT_STAGE_TRACE: '1'};
if (process.platform !== 'win32') env.TMPDIR = env.TMPDIR || '/tmp';

const runId = `${stamp}-${process.pid}`;
const completed = [], failed = [];
const record = () => fs.writeFileSync(path.join(out, 'runs.json'), JSON.stringify({runId, completed, failed}, null, 1));
for (let rep = firstRep; rep < firstRep + reps; rep++) {
  for (const which of photos) {
    const formats = rep % 2 ? 'avif_gain_map,jpeg_ultrahdr' : 'jpeg_ultrahdr,avif_gain_map';
    const args = [path.join(root, 'tools/gpu-run-lock.py'), '--label', `${label}-${which}-${rep}`, '--', 'node', 'tests/run-in-electron.js',
      'tests/performance/open-export-baseline.js', '--photo', which, '--formats', formats, '--output', path.join(out, `${which}-${rep}.json`)];
    const name = `${which}-${rep}`;
    if (which === proofPhoto && rep === 1) args.push('--proof', proofFormat);
    const started = Date.now();
    console.log(`[campaign] ${which} rep ${rep}: ${formats}${which === proofPhoto && rep === 1 ? ' + proof' : ''}`);
    const run = spawnSync(python, args, {cwd: root, env: {...env, HDR_FINISHER_EXPORT_STAGE_TRACE_FILE: path.join(out, `${name}.trace.jsonl`)},
      stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28});
    fs.writeFileSync(path.join(out, `${name}.log`), `${run.stdout}\n${run.stderr}`);
    let report = null;
    try { report = JSON.parse(fs.readFileSync(path.join(out, `${name}.json`), 'utf8')); } catch {}
    const ok = run.status === 0 && complete(report);
    (ok ? completed : failed).push(name);
    record();
    console.log(`[campaign] ${name}: ${ok ? 'completed' : 'FAILED'} (exit ${run.status}${run.signal ? ` ${run.signal}` : ''}) after ${Math.round((Date.now() - started) / 1000)} s`);
  }
}
const summary = summarize(out, completed);
fs.writeFileSync(path.join(out, 'summary.md'), summary, {flag: 'wx'});
process.stdout.write(summary);
if (failed.length) {
  console.error(`[campaign] failed launches: ${failed.join(', ')}`);
  process.exitCode = 1;
}
