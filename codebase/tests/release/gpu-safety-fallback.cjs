'use strict';
// Drivers emit this note only after an independently verified CPU result.
// The release runner reports it without changing its exit-code classification.
const fs = require('node:fs');
const path = require('node:path');
const PREFIX = '[gpu-safety-fallback] ';
const EDGE_EVENT = 'picture_development_gpu_rejected';
const DELIVERY_EVENT = 'gpu_delivery_rejected';

function enabled(settings, platform = process.platform) {
  return platform === 'win32' && [true, 'verified-cpu'].includes(settings.allowGpuSafetyFallback);
}

function libraryEdgeFallback(allowed, events, photo, edge) {
  if (!allowed) return null;
  const relevant = events.filter(e => e.path === photo);
  const rejected = relevant.filter(e => e.stage === EDGE_EVENT);
  if (rejected.length !== 1 || rejected[0].attempt !== 1 ||
      relevant.some(e => ['picture_development_gpu_retry', 'picture_preparation_retry'].includes(e.stage))) return null;
  const { reason } = rejected[0];
  const match = /^(?:GPU edge colour produced ([1-9]\d*) invalid pixels; using the CPU\.|GPU edge colour read invalid pixels \(([1-9]\d*) rejected, input magnitude [^)]+\); using the CPU\.)$/.exec(reason);
  const transport = /^GPU RAW source exceeds finite half-float transport \(sample \d+: ([-+]?(?:\d+(?:\.\d+)?(?:e[-+]?\d+)?|Infinity)|NaN)\)\.$/.exec(reason);
  const invalidTransport = transport && (!Number.isFinite(Number(transport[1])) || Math.abs(Number(transport[1])) > 65504);
  if (!match && !invalidTransport) return null;
  const afterGuard = relevant.slice(relevant.indexOf(rejected[0]) + 1);
  // Library wraps the typed error at the one-attempt development boundary.
  const routed = afterGuard.findIndex(e => e.stage === 'picture_source_gpu_fallback'
    && e.reason === 'Development stopped after 1 attempt: ' + reason);
  if (routed < 0 || !afterGuard.slice(routed + 1)
    .some(e => e.stage === 'picture_source_cpu_completed' && e.edge === edge)) return null;
  // The RAW transport guard stops at the first unrepresentable sample.
  return { event: EDGE_EVENT, operation: match ? 'Library Edge Colour' : 'Library RAW transport', photo: path.basename(photo),
    renderer: 'cpu', count: match ? Number(match[1] || match[2]) : 1, reason };
}

function deliveryGuards(log) {
  return log.split(/\r?\n/).flatMap(line => {
    try {
      const row = JSON.parse(line);
      return row.event === DELIVERY_EVENT && typeof row.job === 'string' && row.job &&
        Number.isSafeInteger(row.count) && row.count > 0 ? [row] : [];
    } catch { return []; }
  });
}
function readDeliveryGuards(profile) {
  try { return deliveryGuards(fs.readFileSync(path.join(profile, 'logs', 'backend.log'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return []; }
}
function finishedDeliveryFallback(allowed, before, after, result, photo, operation) {
  if (!allowed || result.renderer !== 'cpu') return null;
  const fresh = after.filter(row => !before.some(previous => previous.job === row.job));
  if (fresh.length !== 1) return null;
  const row = fresh[0];
  if (!['hdr', 'sdr'].includes(row.lane)) return null;
  const reason = row.stage === 'peak_fit_anchor' && row.lane === 'sdr'
    ? 'GPU delivery returned an invalid SDR Peak Fit anchor.'
    : !row.stage ? 'GPU delivery returned invalid ' + row.lane.toUpperCase() + ' pixels.' : null;
  if (!reason || result.fallback_reason !== reason) return null;
  return { event: DELIVERY_EVENT, operation, photo: path.basename(photo), renderer: 'cpu',
    count: row.count, reason, job: row.job, lane: row.lane, ...(row.stage ? { stage: row.stage } : {}) };
}

function fallbackNotes(log) {
  return log.split(/\r?\n/).flatMap(line => {
    if (!line.startsWith(PREFIX)) return [];
    try {
      const note = JSON.parse(line.slice(PREFIX.length));
      const valid = [EDGE_EVENT, DELIVERY_EVENT].includes(note.event) && note.renderer === 'cpu' &&
        Number.isSafeInteger(note.count) && note.count > 0 &&
        [note.reason, note.photo, note.operation].every(s => typeof s === 'string' && s.trim());
      return valid ? [note] : [];
    } catch { return []; }
  });
}
function printFallback(note) {
  console.log(PREFIX + JSON.stringify(note));
}
module.exports = { enabled, libraryEdgeFallback, deliveryGuards, readDeliveryGuards,
  finishedDeliveryFallback, fallbackNotes, printFallback };
