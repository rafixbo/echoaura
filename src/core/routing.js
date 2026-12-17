'use strict';
// Routing model: every enabled device listens to exactly one source.
// source = 'global' (whole PC mix) or an app id (per-app / per-tab where separable).
function createRoute(deviceId, source = 'global') {
  if (!deviceId) throw new Error('deviceId required');
  return { deviceId, source: source || 'global' };
}
function buildRoutes(devices) {
  return devices.filter(d => d.enabled && d.connected).map(d => createRoute(d.id, d.source));
}
function routesBySource(routes) {
  const out = new Map();
  for (const r of routes) { if (!out.has(r.source)) out.set(r.source, []); out.get(r.source).push(r.deviceId); }
  return out;
}
function validateRoutes(routes, devices, apps) {
  const errors = [];
  const deviceIds = new Set(devices.map(d => d.id));
  const appIds = new Set(['global', ...apps.map(a => a.id)]);
  const seen = new Set();
  for (const r of routes) {
    if (!deviceIds.has(r.deviceId)) errors.push(`unknown device ${r.deviceId}`);
    if (!appIds.has(r.source)) errors.push(`unknown source ${r.source}`);
    if (seen.has(r.deviceId)) errors.push(`duplicate route for ${r.deviceId}`);
    seen.add(r.deviceId);
  }
  return errors;
}
function isBroadcast(routes) {
  const by = routesBySource(routes);
  return [...by.values()].some(ids => ids.length > 1);
}
function describeRoute(route, devices, apps) {
  const d = devices.find(x => x.id === route.deviceId);
  const src = route.source === 'global' ? 'All PC sound' : (apps.find(a => a.id === route.source)?.name || route.source);
  return `${src} -> ${d ? d.name : route.deviceId}`;
}
// Browser tabs: only separable when the browser exposes a distinct audio
// process/session per tab. Otherwise the honest unit is the whole browser app.
function tabRoutingSupport(browserName = '') {
  const b = browserName.toLowerCase();
  if (/chrome|chromium|edge|brave|opera/.test(b)) return { level: 'per-tab-process', note: 'Chromium exposes renderer audio processes; tabs with active audio can often be separated, silent tabs cannot.' };
  if (/firefox/.test(b)) return { level: 'per-app', note: 'Firefox mixes tabs into one audio session; route the whole browser.' };
  return { level: 'per-app', note: 'Route the whole application.' };
}
function normalizeApp(raw = {}) {
  const id = String(raw.id || raw.name || '').trim();
  if (!id) throw new Error('app id required');
  return { id, name: String(raw.name || id), pid: raw.pid ? Number(raw.pid) : null, playing: !!raw.playing, volume: Math.min(1.5, Math.max(0, Number(raw.volume ?? 1))) };
}
module.exports = { createRoute, buildRoutes, routesBySource, validateRoutes, isBroadcast, describeRoute, tabRoutingSupport, normalizeApp };
