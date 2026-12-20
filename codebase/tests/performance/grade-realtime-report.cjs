'use strict';

const fs = require('node:fs');
const path = require('node:path');

function reportTokens() {
  const frontend = path.resolve(__dirname, '../../frontend');
  return fs.readFileSync(path.join(frontend, 'visual-tokens.css'), 'utf8')
    .replace(/^@font-face[^\n]+$/gm, face => {
      if (!face.includes('BebasNeue-Regular.ttf') && !face.includes('Afacad[wght].ttf')) return '';
      return face.replace(/url\("\.\/([^"]+)"\)/, (_, file) =>
        'url("data:font/ttf;base64,' + fs.readFileSync(path.join(frontend, file)).toString('base64') + '")');
    });
}
let tokens;

const round = (n, places = 1) => n == null ? null : Number(n.toFixed(places));
const percentile = (values, p) => {
  if (!values.length) return null;
  const xs = [...values].sort((a,b) => a-b);
  const i = (xs.length - 1) * p, lower = Math.floor(i);
  return xs[lower] + (xs[Math.ceil(i)] - xs[lower]) * (i - lower);
};
function attribute(start, end, spans, generation, generationAtEnd) {
  const candidates = spans.filter(s => s.end > start && s.start < end);
  const boundaries = [...new Set([start, end, ...candidates.flatMap(s => [Math.max(start,s.start),Math.min(end,s.end)])])]
    .sort((a,b) => a-b);
  const rank = kind => kind === 'tiled GPU queue wait' ? 8 : kind === 'GPU queue wait' ? 7
    : kind.includes('calibration') ? 6 : kind.includes('solve') ? 5 : kind.includes('readback') ? 4 : 3;
  const totals = new Map();
  for (let i = 1; i < boundaries.length; i++) {
    const a = boundaries[i-1], b = boundaries[i];
    const covering = candidates.filter(s => s.start <= a && s.end >= b).sort((x,y) => rank(y.kind) - rank(x.kind));
    // A concurrent scope request is evidence of overlap, not proof it held
    // up the photo. Give it its own label, never the whole overlapped gap.
    const chosen = covering[0];
    const kind = chosen?.kind ?? 'unattributed';
    totals.set(kind, (totals.get(kind) || 0) + b - a);
  }
  const owners = [...new Set(candidates.map(s => s.generation).filter(n => n != null))];
  return { ms: round(end-start), generation, generationAtEnd, spanGenerations: owners,
    spanActionIds: [...new Set(candidates.map(s => s.appAction).filter(Boolean))],
    overlapMs: Object.fromEntries([...totals].sort((a,b) => b[1]-a[1]).map(([k,v]) => [k,round(v)])) };
}

function summarize(raw) {
  const { start, first, release, settled, draws, spans, memory, type } = raw;
  const settleAt = settled?.at ?? null;
  const finalDrawAt = settled == null ? null : draws.find(f => f.generation === settled.generation
    && f.key === settled.key && f.edge === settled.edge && f.exact)?.at ?? null;
  // A pixel capture can hold the last value after pointer motion ends.
  // Late pictures can qualify the colour sample, but not the timed drag.
  const liveEnd = release == null ? null : Math.min(release, raw.sampleHoldAt ?? release);
  const live = liveEnd == null ? [] : draws.filter((f, i) => f.at <= liveEnd
    && (!raw.denoiseControl || f.denoiseValue !== draws[i - 1]?.denoiseValue));
  const intervals = live.slice(1).map((f,i) => f.at - live[i].at);
  const identified = first != null && release != null;
  const firstDelay = identified && draws.length && draws[0].at < (raw.navigationAt ?? Infinity)
    ? draws[0].at - first : null;
  const tail = live.length ? liveEnd - live.at(-1).at : null;
  const noDraw = identified && !live.length && liveEnd > first ? liveEnd-first : null;
  const windows = [];
  const window = (kind, a,b, after, from) => {
    if (a != null && b != null && b-a > 100) windows.push({ kind, fromInputMs: round(a-first),
      ...attribute(a,b,spans,from ?? null,after ?? null) });
  };
  if (identified) {
    // Partition live time, then account for release to visibly exact (or the
    // failed observation cutoff). Report first feedback across release too,
    // but do not double-count intervals when ranking bottlenecks.
    if (live.length) {
      window('first live draw',first,live[0].at,live[0].generation);
      live.slice(1).forEach((f,i) => window('live draw gap',live[i].at,f.at,f.generation,live[i].generation));
      window('last draw to end of drag',live.at(-1).at,liveEnd,null,live.at(-1).generation);
    } else window('no live draw',first,liveEnd);
    // An immediate zoom or pan ends observation of the isolated edit.
    // Its completion and background work belong to the navigation trace.
    const outcome = settled ? 'release to exact' : raw.navigationAt != null ? 'release to navigation' : 'release to timeout';
    window(outcome, release, settleAt ?? raw.navigationAt ?? raw.end, settled?.generation ?? raw.last.generation,
      live.at(-1)?.generation);
  }
  const app = memory.map(s => s.bytes);
  const spanTotals = {};
  const releaseSpanTotals = {};
  for (const s of spans) spanTotals[s.kind] = (spanTotals[s.kind] || 0) + s.end - s.start;
  if (release != null && settleAt != null) for (const s of spans) {
    const overlap = Math.min(s.end, settleAt) - Math.max(s.start, release);
    if (overlap > 0) releaseSpanTotals[s.kind] = (releaseSpanTotals[s.kind] || 0) + overlap;
  }
  const drawRoutes = [...new Set(draws.map(f => [f.transport, f.execution, f.grain?.route, f.grainSplit ? 'split Clean Grain' : null, f.route?.source,
    f.route?.filmSplit ? 'split Film' : null, f.route?.clarityScale ? 'multiscale Clarity ×'+f.route.clarityScale : null,
    f.route?.splitGrainCores ? 'split Grain cores' : null, f.edge + ' px', f.coverage].filter(Boolean).join(' / ')))];
  const fallbacks = [...new Set(draws.flatMap(f => [f.fallback,f.grain?.reason]).concat(raw.last.fallback).filter(Boolean))];
  const drag = type === 'range' || type === 'canvas';
  const median = percentile(intervals,.5);
  const liveScopes = (raw.liveScopeTimes || []).filter(at => identified && at >= first && at < liveEnd).length;
  const liveScopeFrames = (raw.scopePublishes || []).filter(s => s.tier === 'interactive' && s.onFrameAt >= first && s.onFrameAt < liveEnd);
  const scopeMeasurement = s => {
    const picture = draws.find(f => f.generation === s.generation);
    return { generation: s.generation, pictureGenerationAtScope: s.currentPictureGeneration, fingerprint: s.fingerprint,
      inputToScopeMs: s.inputAt != null ? round(s.onFrameAt - s.inputAt) : null,
      firstInputToScopeMs: round(s.onFrameAt - first),
      pictureToScopeMs: picture ? round(s.onFrameAt - picture.at) : null,
      canvasToFrameMs: round(s.onFrameAt - s.presentedAt), metric: s.metric,
      binMs: round(s.binMs), canvasMs: round(s.canvasMs) };
  };
  const settledScope = raw.scopes !== 'collapsed' && (raw.scopePublishes || []).find(s => s.tier === 'settled'
    && s.generation === settled?.generation && s.onFrameAt != null);
  // The settled graph can be shown before its peak estimate; both count.
  const peakScope = settledScope && (raw.scopePublishes || []).find(s => s.tier === 'settled'
    && s.generation === settled.generation && s.onFrameAt != null && !s.peakPending);
  return { key: raw.key, control: raw.id, name: raw.name, zoom: raw.zoom, scopes: raw.scopes, type,
    inputs: raw.inputs, dragMs: identified ? round(liveEnd-first) : null, liveDraws: live.length,
    liveScopes, liveScopesPerSecond: identified && liveEnd > first ? round(liveScopes * 1000 / (liveEnd - first), 2) : null,
    liveScopeRefusals: raw.liveScopeRefusals,
    ...(raw.scopeStudy ? { shownPicturesPerSecond: identified && liveEnd > first ? round(live.length * 1000 / (liveEnd - first), 2) : null,
      onFrameScopesPerSecond: identified && liveEnd > first ? round(liveScopeFrames.length * 1000 / (liveEnd - first), 2) : null,
      scopeAttempts: raw.scopeAttempts, liveScopeFrames: liveScopeFrames.map(scopeMeasurement),
      scopeSettle: settledScope ? { ...scopeMeasurement(settledScope), releaseToScopeMs: round(settledScope.onFrameAt - release),
        graphFirst: Boolean(settledScope.peakPending), releaseToPeakMs: peakScope ? round(peakScope.onFrameAt - release) : null,
        peakFingerprintMatches: peakScope ? peakScope.fingerprint === settledScope.fingerprint : null } : null } : {}),
    medianMs: round(median), fps: median > 0 ? round(1000/median) : null,
    p95Ms: round(percentile(intervals,.95)), worstFrameMs: intervals.length ? round(Math.max(...intervals)) : null,
    worstMs: drag && identified ? round(Math.max(0,...intervals,live.length ? live[0].at-first : noDraw ?? 0,tail ?? 0)) : null,
    firstMs: round(firstDelay), firstLiveMs: live.length ? round(live[0].at-first) : null, tailMs: round(tail),
    settleMs: settleAt != null ? round(settleAt-release) : null,
    finalPictureMs: finalDrawAt != null ? round(Math.max(0, finalDrawAt-release)) : null,
    appGB: app.length ? round(Math.max(...app)/1e9,3) : null, appSamples: app.length,
    appSampleTimesMs: memory.map(s => round(s.at-start)),
    appCeilingGB: raw.latestMemory ? raw.latestMemory.ceiling/1e9 : null,
    gpuMiB: round(raw.allocatorBytes/2**20), drawRoutes, fallbacks, refusals: raw.refusals,
    exact: settled ?? null, last: settled ? undefined : raw.last,
    draws: draws.map(({at, key, ...f}) => ({ ...f, atMs: round(at-first) })),
    spanTotalsMs: Object.fromEntries(Object.entries(spanTotals).map(([k,v]) => [k,round(v)])),
    releaseSpanTotalsMs: Object.fromEntries(Object.entries(releaseSpanTotals).map(([k,v]) => [k,round(v)])),
    droppedSpans: raw.droppedSpans, hitches: windows, elapsedMs: round(raw.end-start) };
}
function baselineEligible(report) {
  const memory = report.memoryObserver;
  return report.complete === true && report.cells.length > 0 && report.cells.length === report.expected
    && report.errors.length === 0 && memory?.samples > 0
    && Number.isFinite(memory.peakBytes) && memory.peakBytes <= 4e9
    && Number.isFinite(memory.peakAllocatorBytes) && memory.peakAllocatorBytes <= 2 ** 31
    && report.cells.every(cell => !cell.failure && cell.exact?.exact === true && Number.isFinite(cell.finalPictureMs)
      && (!cell.loadingDuringDrag || cell.type !== 'range' || !cell.control.startsWith('clean-')
        || (cell.liveDraws > 0 && !cell.loadingDuringDrag.length)));
}

const esc = value => String(value ?? '—').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const fmt = n => n == null ? '—' : n;
const delta = (n,b) => n == null || b == null ? '—' : (n-b >= 0 ? '+' : '')+round(n-b);
function ranking(cells) {
  const sums = new Map();
  for (const cell of cells) for (const gap of cell.hitches) for (const [k, ms] of Object.entries(gap.overlapMs)) {
    sums.set(k,(sums.get(k)||0)+ms);
  }
  return [...sums.entries()].sort((a,b) => b[1]-a[1]);
}
function render(report, before) {
  const prior = new Map(before?.cells.map(c => [c.key,c]));
  const cells = report.cells;
  const closed = cells.filter(c => c.scopes === 'collapsed');
  const zooms = report.protocol?.detailHslLocal === false ? ['Fit','25.3','59.6','100'] : ['Fit','74','100','124.1'];
  const color = (good, warn, n) => n == null ? 'missing' : good ? 'good' : warn ? 'warn' : 'bad';
  const measure = (r, k, cls, label, p) => `<span class="${cls}">${fmt(r[k])} <small>${label}${p ? ' · Δ '+delta(r[k],p[k]) : ''}</small></span>`;
  const tile = c => {
    if (!c) return '<td class="missing">—</td>';
    const p = prior.get(c.key);
    return `<td class="cell"><a href="#${esc(c.key)}">${measure(c,'fps',color(c.fps>=20,c.fps>=15,c.fps),'FPS',p)}
      ${measure(c,'worstMs',color(c.worstMs<=100,c.worstMs<=200,c.worstMs),'gap ms',p)}
      ${measure(c,'settleMs',color(c.settleMs<=350,c.settleMs<=1500,c.settleMs),'exact ms',p)}</a></td>`;
  };
  const table = [...new Map(closed.map(c => [c.control,c.name]))].map(([id,name]) =>
    `<tr><th scope="row">${esc(name)}</th>${zooms.map(z => tile(closed.find(c => c.control===id && c.zoom===z))).join('')}</tr>`).join('');
  const scopes = cells.filter(c => c.scopes === 'histogram').map(c => {
    const b = closed.find(x => x.zoom===c.zoom && x.control===c.control);
    return `<tr><th>${esc(c.zoom)} · ${esc(c.name)}</th><td>${fmt(b?.fps)} → ${fmt(c.fps)} (${delta(c.fps,b?.fps)})</td>
      <td>${fmt(b?.worstMs)} → ${fmt(c.worstMs)} (${delta(c.worstMs,b?.worstMs)})</td>
      <td>${fmt(b?.settleMs)} → ${fmt(c.settleMs)} (${delta(c.settleMs,b?.settleMs)})</td></tr>`;
  }).join('');
  const scopeStudy = report.protocol?.scopeTiming && cells.filter(c => c.scopes !== 'collapsed').map(c => {
    const b = closed.find(x => x.zoom === c.zoom && x.control === c.control);
    const old = prior.get(c.key);
    const lag = c.liveScopeFrames.map(s => s.pictureToScopeMs).filter(Number.isFinite);
    const target = c.shownPicturesPerSecond == null ? null : round(Math.min(10, .8 * c.shownPicturesPerSecond));
    return `<tr><th><a href="#${esc(c.key)}">${esc(c.zoom)} · ${esc(c.name)} · ${esc(c.scopes)}</a></th>
      <td>${old ? fmt(old.onFrameScopesPerSecond) + ' → ' : ''}${fmt(c.onFrameScopesPerSecond)} / ${fmt(target)}</td>
      <td>${fmt(b?.shownPicturesPerSecond)} → ${fmt(c.shownPicturesPerSecond)}</td>
      <td>${fmt(c.liveScopeFrames[0]?.firstInputToScopeMs)}</td>
      <td>${lag.length ? Math.max(...lag) + ' (' + lag.length + ')' : '—'}</td>
      <td>${fmt(c.scopeSettle?.releaseToScopeMs)}</td></tr>`;
  }).join('');
  const list = ranking(cells);
  const rankings = list.map(([kind, ms]) => `<li>${esc(kind)} <strong>${Math.round(ms).toLocaleString('en-US')} ms</strong></li>`).join('');
  const hot = [...cells].filter(c => c.worstMs != null).sort((a,b) => b.worstMs-a.worstMs).slice(0,8)
    .map(c => `<li><a href="#${esc(c.key)}">${esc(c.zoom)} · ${esc(c.name)} · ${esc(c.scopes)}</a> <strong>${c.worstMs} ms</strong></li>`).join('');
  const detail = cells.map(c => `<tr id="${esc(c.key)}"><th>${esc(c.zoom)} · ${esc(c.name)} <small>${esc(c.scopes)}</small></th>
    <td>${fmt(c.medianMs)} / ${fmt(c.p95Ms)} / ${fmt(c.worstFrameMs)}</td><td>${fmt(c.firstMs)} / ${fmt(c.tailMs)} / ${fmt(c.settleMs)}</td>
    <td>${c.liveDraws} / ${c.inputs}</td><td>${fmt(c.appGB)} (${c.appSamples}) / ${fmt(c.gpuMiB)}</td>
    <td>${esc(c.drawRoutes.join('; '))} ${c.fallbacks.length ? '<br>Fallback: '+esc(c.fallbacks.join('; ')) : ''}
      ${c.failure ? '<br>'+esc(c.failure) : ''}</td>
    <td><details><summary>${c.hitches.length} &gt;100 ms</summary><ul>${c.hitches.map(h =>
      `<li>${esc(h.kind)} ${h.ms} ms · ${esc(Object.entries(h.overlapMs).map(([k,v])=>k+' '+v+' ms').join(', '))}
        ${h.spanGenerations.length ? '<small> · work generations '+esc(h.spanGenerations.join(', '))+'</small>' : ''}</li>`).join('')}</ul></details></td></tr>`).join('');
  const timedRam = Math.max(0,...cells.map(c => c.appGB ?? 0));
  const ram = report.memoryObserver?.peakBytes ? round(report.memoryObserver.peakBytes/1e9,3) : timedRam;
  const budget = cells.find(c => c.appCeilingGB > 0)?.appCeilingGB;
  const peakExceeded = budget != null && ram > budget;
  const { samples = 0, firstAt, lastAt } = report.memoryObserver || {};
  const cadence = samples > 1 ? round((lastAt-firstAt)/(samples-1)) : null;
  const gpu = Math.max(0,...cells.map(c => c.gpuMiB ?? 0));
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Grade interactivity · MacBook Neo</title><style>
${tokens ??= reportTokens()}
:root{color-scheme:dark;background:var(--app);color:var(--text);font:var(--font-size-lg)/var(--line-height-normal) var(--font-body)}
body{max-width:1260px;margin:var(--space-40) auto;padding:0 var(--space-24)}
h1{font:var(--font-weight-medium) var(--font-size-display)/var(--line-height-none) var(--font-title);margin:var(--space-8) 0}
h2{font-size:var(--font-size-2xl);margin:var(--space-28) 0 var(--space-8)}h3{font-size:var(--font-size-xl)}
p{max-width:78ch;color:var(--body)}small{color:inherit;font-size:var(--font-size-xs)}a{color:var(--accent-strong)}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
th,td{border-bottom:1px solid var(--border);padding:var(--space-8);text-align:left}
thead,tbody tr:target{background:var(--raised)}.scroll{overflow:auto}
.cell a{display:flex;flex-wrap:wrap;gap:var(--space-3);text-decoration:none;color:inherit}
.cell span{border-radius:var(--radius-1);padding:var(--space-2) var(--space-5);white-space:nowrap;color:var(--inverse)}
.cell .missing,.missing{background:var(--raised);color:var(--muted)}
.good{background:var(--ready)}.warn{background:var(--attention)}.bad{background:var(--blocking)}
.stats,.columns{display:flex;gap:var(--space-16);flex-wrap:wrap}
.stats div,.columns section{background:var(--panel);padding:var(--space-16);border-radius:var(--radius-2)}
.columns section{flex:1;min-width:14rem}.stats strong{font-size:var(--font-size-3xl);display:block}
summary{cursor:pointer}ul,ol{padding-left:var(--space-24)}.fine{font-size:var(--font-size-sm)}
a:focus-visible,summary:focus-visible{outline:2px solid var(--accent)}
.budget{border-inline-start:var(--space-3) solid var(--blocking);padding-inline-start:var(--space-8);color:var(--error-text)}
</style><body><header><small>PERFORMANCE LAB · MACBOOK NEO</small><h1>Grade interactivity matrix</h1>
<p>${esc(report.photo)} · HDR · Clean Grain + HSL + Detail + Local + Portra 400 Natural · ${esc(report.machine.window?.join(' × '))} points at ${esc(report.machine.dpr)}×
<br>${esc(report.date)} · ${esc(report.revision.slice(0,8))}${before ? ' compared with '+esc(before.revision.slice(0,8)) : ''}</p></header>
<div class="stats"><div><small>Cells measured</small><strong>${cells.length} / ${report.expected}</strong></div>
<div><small>Session app footprint peak</small><strong>${ram || '—'} GB</strong><small>${timedRam || '—'} GB in timed cells</small></div><div><small>Allocator high-water</small><strong>${report.memoryObserver?.peakAllocatorBytes ? Math.round(report.memoryObserver.peakAllocatorBytes / 2 ** 20) : gpu || '—'} MiB</strong></div>
<div><small>Exact verified</small><strong>${cells.filter(c=>c.settleMs!=null).length} / ${cells.length}</strong></div></div>
${report.baselineEligible === false ? '<p>This collection is not eligible to serve as a baseline.</p>' : ''}
${peakExceeded ? `<p class="budget">The sampled app footprint exceeded the ${budget.toFixed(1)} GB ceiling${timedRam <= budget ? ' outside the timed cells' : ''}. The limit was unchanged.</p>` : ''}
<h2>Collapsed Scopes</h2><p>Each cell shows median live cadence, worst live gap (including first and last feedback), and release to exact.
Green meets the lab's reading guide (≥20 FPS, ≤100 ms gap, or ≤350 ms settle). Amber is intermediate. These are guide colours, not release gates. No FPS is inferred from fewer than two live draws. Click a cell for the evidence.</p>
<div class="scroll"><table><thead><tr><th>Control</th><th>Fit</th><th>74%</th><th>100%</th><th>124.1%</th></tr></thead><tbody>${table}</tbody></table></div>
<h2>Histogram effect</h2><p>Collapsed → open (delta). Opening Scopes changes the available viewport. Processing edges are in the cell evidence.</p>
<div class="scroll"><table><thead><tr><th>Control</th><th>FPS</th><th>Worst gap ms</th><th>Exact settle ms</th></tr></thead><tbody>${scopes}</tbody></table></div>
${scopeStudy ? `<h2>Live scope timing</h2><p>Scope timing uses the first animation frame after the graph draw, not hardware scanout.
At zoom an optimistic whole-picture scope can show a generation before the viewport does. Lag compares only matching visible picture generations.</p>
<div class="scroll"><table><thead><tr><th>Zoom · control · scope</th><th>Scope updates/s vs target</th>
<th>Pictures/s collapsed → open</th><th>First scope ms</th><th>Max matched lag ms (pairs)</th><th>Settled scope ms after release</th>
</tr></thead><tbody>${scopeStudy}</tbody></table></div>` : ''}
<h2>Where the waits landed</h2><div class="columns"><section><h3>Largest live gaps</h3><ol>${hot}</ol></section>
<section><h3>Overlap within hitches</h3><ol>${rankings}</ol></section></div>
<p>Overlap is not proof of causation. Queue waits may include older or cancelled work. Encode spans are CPU-side, not GPU pass timings. Uncovered time is unattributed. No extra GPU fences or readbacks were added.</p>
<h2>Cell evidence</h2><div class="scroll fine"><table><thead><tr><th>Control</th><th>Median / p95 / worst inter-draw ms</th><th>First / tail / exact ms</th>
<th>Live / inputs</th><th>GB (samples) / MiB</th><th>Observed routes and edges</th><th>Hitch evidence</th></tr></thead><tbody>${detail}</tbody></table></div>
<p class="fine">Visible-change clock is the app's animation-frame presentation signal, not a hardware scanout or queue submission timestamp. Exact requires a matching grade key, lane, generation, edge and viewport coverage, with refinement idle. The app samples physical footprint on its existing 500 ms nominal timer${cadence == null ? "." : " (" + samples + " samples, " + cadence + " ms mean spacing in this run)."} The allocator measures tracked GPU charges, not OS process footprint. A blank means unobserved or not applicable.</p>
</body></html>`;
}
module.exports = { summarize, render, ranking, baselineEligible };
