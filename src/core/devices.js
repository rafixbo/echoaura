'use strict';
const KINDS = ['bluetooth', 'usb', 'hdmi', 'analog', 'virtual', 'unknown'];
function classifyDevice(name = '', id = '') {
  const s = `${name} ${id}`.toLowerCase();
  if (/bluez|bluetooth|a2dp|airpods|buds|headset|earbuds|neckband|bt[-_ ]/.test(s)) return 'bluetooth';
  if (/usb|dac/.test(s)) return 'usb';
  if (/hdmi|displayport|dp[-_ ]/.test(s)) return 'hdmi';
  if (/combine|virtual|loopback|echoaura/.test(s)) return 'virtual';
  if (/analog|speaker|headphone|line|realtek|alsa/.test(s)) return 'analog';
  return 'unknown';
}
function normalizeDevice(raw = {}) {
  const id = String(raw.id || raw.name || '').trim();
  if (!id) throw new Error('device id required');
  const name = String(raw.name || id).trim();
  const kind = KINDS.includes(raw.kind) ? raw.kind : classifyDevice(name, id);
  return {
    id, name, kind,
    connected: raw.connected !== false,
    isDefault: !!raw.isDefault,
    sampleRate: clampInt(raw.sampleRate, 8000, 192000, 48000),
    channels: clampInt(raw.channels, 1, 8, 2),
    volume: clampNum(raw.volume, 0, 1.5, 0.8),
    muted: !!raw.muted,
    enabled: !!raw.enabled,
    delayMs: clampInt(raw.delayMs, 0, 1000, 0),
    source: raw.source || 'global',
    battery: raw.battery == null ? null : clampInt(raw.battery, 0, 100, 0),
    latencyMs: raw.latencyMs == null ? estimateLatencyMs(kind) : clampInt(raw.latencyMs, 0, 2000, 0),
  };
}
function clampNum(v, lo, hi, dflt) { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt; }
function clampInt(v, lo, hi, dflt) { return Math.round(clampNum(v, lo, hi, dflt)); }
function estimateLatencyMs(kind) {
  return { bluetooth: 180, usb: 20, hdmi: 40, analog: 10, virtual: 30, unknown: 60 }[kind] ?? 60;
}
function dedupeDevices(list) {
  const seen = new Map();
  for (const d of list.map(normalizeDevice)) if (!seen.has(d.id)) seen.set(d.id, d);
  return [...seen.values()];
}
function sortDevices(list) {
  const rank = { bluetooth: 0, usb: 1, analog: 2, hdmi: 3, virtual: 4, unknown: 5 };
  return [...list].sort((a, b) => (b.enabled - a.enabled) || (rank[a.kind] - rank[b.kind]) || a.name.localeCompare(b.name));
}
function bluetoothWarning(devices) {
  const n = devices.filter(d => d.enabled && d.kind === 'bluetooth' && d.connected).length;
  if (n >= 4) return 'Four or more Bluetooth audio streams on one radio usually drop out. Use a second USB Bluetooth dongle.';
  if (n === 3) return 'Three Bluetooth A2DP streams on one radio can stutter. A second dongle helps.';
  return null;
}
module.exports = { KINDS, classifyDevice, normalizeDevice, dedupeDevices, sortDevices, estimateLatencyMs, bluetoothWarning, clampNum, clampInt };
