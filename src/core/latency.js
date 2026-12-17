'use strict';
const { estimateLatencyMs } = require('./devices');
// Align devices: delay the fast ones so all arrive together at the slowest.
function computeAlignment(devices) {
  const active = devices.filter(d => d.enabled && d.connected);
  if (!active.length) return { targetMs: 0, delays: {} };
  const targetMs = Math.max(...active.map(d => d.latencyMs ?? estimateLatencyMs(d.kind)));
  const delays = {};
  for (const d of active) delays[d.id] = Math.max(0, targetMs - (d.latencyMs ?? estimateLatencyMs(d.kind)));
  return { targetMs, delays };
}
function applyAlignment(devices) {
  const { delays } = computeAlignment(devices);
  return devices.map(d => delays[d.id] == null ? d : { ...d, delayMs: delays[d.id] });
}
function totalLatencyMs(device) { return (device.latencyMs ?? estimateLatencyMs(device.kind)) + (device.delayMs || 0); }
function syncSpreadMs(devices) {
  const active = devices.filter(d => d.enabled && d.connected);
  if (active.length < 2) return 0;
  const totals = active.map(totalLatencyMs);
  return Math.max(...totals) - Math.min(...totals);
}
function syncQuality(spreadMs) {
  if (spreadMs <= 10) return 'excellent';
  if (spreadMs <= 30) return 'good';
  if (spreadMs <= 80) return 'noticeable echo';
  return 'out of sync';
}
// Auto estimate from a click/clap measurement: measured arrival minus known buffer.
function estimateFromMeasurement(measuredMs, bufferMs = 40) {
  return Math.max(0, Math.round(measuredMs - bufferMs));
}
function bufferProfile(name) {
  const profiles = {
    latency: { captureMs: 20, elasticMs: 60, renderMs: 20, label: 'Lowest delay, may stutter on Bluetooth' },
    balanced: { captureMs: 40, elasticMs: 120, renderMs: 40, label: 'Recommended for Bluetooth broadcast' },
    stable: { captureMs: 80, elasticMs: 250, renderMs: 80, label: 'Smoothest, most delay' },
  };
  return profiles[name] || profiles.balanced;
}
module.exports = { computeAlignment, applyAlignment, totalLatencyMs, syncSpreadMs, syncQuality, estimateFromMeasurement, bufferProfile };
