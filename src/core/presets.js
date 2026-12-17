'use strict';
function makePreset(name, devices, extra = {}) {
  if (!name || !String(name).trim()) throw new Error('preset name required');
  return {
    id: extra.id || slug(name), name: String(name).trim(),
    createdAt: extra.createdAt || new Date().toISOString(),
    bufferProfile: extra.bufferProfile || 'balanced',
    masterVolume: extra.masterVolume ?? 0.9,
    devices: devices.map(d => ({ id: d.id, enabled: !!d.enabled, volume: d.volume, muted: !!d.muted, delayMs: d.delayMs || 0, source: d.source || 'global' })),
  };
}
function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'preset'; }
function applyPreset(preset, devices) {
  const byId = new Map(preset.devices.map(d => [d.id, d]));
  return devices.map(d => byId.has(d.id) ? { ...d, ...byId.get(d.id) } : { ...d, enabled: false });
}
function builtinScenes() {
  return [
    { id: 'movie-night', name: 'Movie Night', hint: 'Global sound to every headset, aligned delay, balanced buffer', bufferProfile: 'balanced', mode: 'global' },
    { id: 'study-split', name: 'Study Split', hint: 'Lecture app to one headset, music app to another', bufferProfile: 'balanced', mode: 'per-app' },
    { id: 'party', name: 'Party Speakers', hint: 'All speakers together, stable buffer, loudness guard on', bufferProfile: 'stable', mode: 'global' },
    { id: 'late-night', name: 'Late Night', hint: 'Speakers muted, headsets only, low master volume', bufferProfile: 'latency', mode: 'global' },
  ];
}
function serializePreset(p) { return JSON.stringify(p, null, 2); }
function parsePreset(json) {
  const p = typeof json === 'string' ? JSON.parse(json) : json;
  if (!p || !p.name || !Array.isArray(p.devices)) throw new Error('invalid preset');
  return makePreset(p.name, p.devices, p);
}
module.exports = { makePreset, applyPreset, builtinScenes, serializePreset, parsePreset, slug };
