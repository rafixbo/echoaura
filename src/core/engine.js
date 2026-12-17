'use strict';
const { normalizeDevice, bluetoothWarning } = require('./devices');
const { buildRoutes, validateRoutes, normalizeApp } = require('./routing');
const { applyAlignment, syncSpreadMs, syncQuality, bufferProfile } = require('./latency');
const { DelayLine, applyGain, peakLevel } = require('./mixer');

class BroadcastEngine {
  constructor(opts = {}) {
    this.devices = []; this.apps = []; this.running = false;
    this.masterVolume = opts.masterVolume ?? 0.9;
    this.bufferProfileName = opts.bufferProfile || 'balanced';
    this.delayLines = new Map(); this.listeners = new Map(); this.stats = { frames: 0, peak: 0, reconnects: 0 };
  }
  on(event, fn) { if (!this.listeners.has(event)) this.listeners.set(event, []); this.listeners.get(event).push(fn); return this; }
  emit(event, data) { for (const fn of this.listeners.get(event) || []) fn(data); }
  setDevices(list) {
    const before = new Set(this.devices.map(d => d.id));
    this.devices = list.map(normalizeDevice);
    for (const d of this.devices) {
      if (!before.has(d.id) && this.running) { this.stats.reconnects++; this.emit('device-reconnected', d); }
      if (!this.delayLines.has(d.id)) this.delayLines.set(d.id, new DelayLine(d.sampleRate, 1000, d.channels));
      this.delayLines.get(d.id).setDelayMs(d.delayMs);
    }
    this.emit('devices', this.devices);
    return this.devices;
  }
  setApps(list) { this.apps = list.map(normalizeApp); this.emit('apps', this.apps); return this.apps; }
  updateDevice(id, patch) {
    const d = this.devices.find(x => x.id === id);
    if (!d) throw new Error(`unknown device ${id}`);
    Object.assign(d, normalizeDevice({ ...d, ...patch, id }));
    this.delayLines.get(id)?.setDelayMs(d.delayMs);
    this.emit('device-updated', d);
    return d;
  }
  autoAlign() { this.devices = applyAlignment(this.devices); for (const d of this.devices) this.delayLines.get(d.id)?.setDelayMs(d.delayMs); return this.devices; }
  routes() { return buildRoutes(this.devices); }
  validate() { return validateRoutes(this.routes(), this.devices, this.apps); }
  start() {
    const errors = this.validate();
    if (errors.length) throw new Error(errors.join('; '));
    if (!this.routes().length) throw new Error('enable at least one connected device');
    this.running = true; this.emit('started', this.status()); return this.status();
  }
  stop() { this.running = false; for (const dl of this.delayLines.values()) dl.reset(); this.emit('stopped', this.status()); return this.status(); }
  // Push one source frame; returns per-device processed frames (gain+delay).
  processFrame(source, samples) {
    if (!this.running) return {};
    const out = {};
    for (const route of this.routes().filter(r => r.source === source)) {
      const d = this.devices.find(x => x.id === route.deviceId);
      const gained = applyGain(samples, d.volume * this.masterVolume, d.muted);
      out[d.id] = this.delayLines.get(d.id).process(gained);
      this.stats.peak = Math.max(this.stats.peak, peakLevel(out[d.id]));
    }
    this.stats.frames++;
    return out;
  }
  status() {
    const spread = syncSpreadMs(this.devices);
    return {
      running: this.running, routes: this.routes(),
      enabledDevices: this.devices.filter(d => d.enabled && d.connected).length,
      bluetoothEnabled: this.devices.filter(d => d.enabled && d.kind === 'bluetooth').length,
      warning: bluetoothWarning(this.devices),
      syncSpreadMs: spread, syncQuality: syncQuality(spread),
      buffer: bufferProfile(this.bufferProfileName), masterVolume: this.masterVolume,
      stats: { ...this.stats },
    };
  }
}
module.exports = { BroadcastEngine };
