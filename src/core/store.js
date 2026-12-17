'use strict';
const fs = require('node:fs');
const path = require('node:path');
const DEFAULTS = { theme: 'system', seedColor: '#6750A4', masterVolume: 0.9, bufferProfile: 'balanced', autoAlign: true, startMinimized: false, launchAtLogin: false, devices: {}, presets: [], lastScene: null };
function mergeSettings(saved = {}) {
  return { ...DEFAULTS, ...saved, devices: { ...DEFAULTS.devices, ...(saved.devices || {}) }, presets: Array.isArray(saved.presets) ? saved.presets : [] };
}
class JsonStore {
  constructor(file) { this.file = file; this.data = mergeSettings(this.read()); }
  read() { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return {}; } }
  save() { fs.mkdirSync(path.dirname(this.file), { recursive: true }); const tmp = `${this.file}.tmp`; fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2)); fs.renameSync(tmp, this.file); }
  get(key) { return this.data[key]; }
  set(key, value) { this.data[key] = value; this.save(); return value; }
  rememberDevice(device) {
    this.data.devices[device.id] = { enabled: device.enabled, volume: device.volume, muted: device.muted, delayMs: device.delayMs, source: device.source };
    this.save();
  }
  recallDevice(device) { const s = this.data.devices[device.id]; return s ? { ...device, ...s } : device; }
}
module.exports = { JsonStore, mergeSettings, DEFAULTS };
