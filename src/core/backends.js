'use strict';
// Platform backends. Linux is fully command-driven (PipeWire/PulseAudio via
// pactl). Windows uses the bundled WASAPI helper (native/windows). macOS uses
// CoreAudio device listing; multi-output needs an aggregate device (honest limit).
const { classifyDevice } = require('./devices');

function parsePactlSinks(text) {
  const devices = [];
  let cur = null;
  for (const line of String(text).split(/\r?\n/)) {
    const sink = line.match(/^Sink #(\d+)/);
    if (sink) { if (cur) devices.push(cur); cur = { index: Number(sink[1]) }; continue; }
    if (!cur) continue;
    const m = line.match(/^\s*(Name|Description|State|Sample Specification|Mute):\s*(.+)$/);
    if (m) cur[m[1]] = m[2].trim();
    const vol = line.match(/Volume:.*?(\d+)%/);
    if (vol && cur.volume == null) cur.volume = Number(vol[1]) / 100;
  }
  if (cur) devices.push(cur);
  return devices.filter(d => d.Name).map(d => ({
    id: d.Name, name: d.Description || d.Name, kind: classifyDevice(d.Description || '', d.Name),
    connected: d.State !== 'SUSPENDED' || true, volume: d.volume ?? 0.8,
    muted: d.Mute === 'yes',
    sampleRate: Number((d['Sample Specification'] || '').match(/(\d+)Hz/)?.[1] || 48000),
    channels: Number((d['Sample Specification'] || '').match(/(\d+)ch/)?.[1] || 2),
  }));
}
function parsePactlSinkInputs(text) {
  const apps = []; let cur = null;
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^Sink Input #(\d+)/);
    if (m) { if (cur) apps.push(cur); cur = { index: Number(m[1]) }; continue; }
    if (!cur) continue;
    const app = line.match(/application\.name = "([^"]+)"/);
    if (app) cur.name = app[1];
    const pid = line.match(/application\.process\.id = "(\d+)"/);
    if (pid) cur.pid = Number(pid[1]);
    const sink = line.match(/^\s*Sink:\s*(\d+)/);
    if (sink) cur.sinkIndex = Number(sink[1]);
  }
  if (cur) apps.push(cur);
  return apps.filter(a => a.name).map(a => ({ id: `app:${a.pid || a.name}`, name: a.name, pid: a.pid || null, sinkInputIndex: a.index, playing: true }));
}
function linuxCombineCommand(devices, sinkName = 'echoaura_broadcast') {
  const slaves = devices.filter(d => d.enabled && d.connected).map(d => d.id);
  if (slaves.length < 2) return null;
  return ['pactl', 'load-module', 'module-combine-sink', `sink_name=${sinkName}`,
    'sink_properties=device.description=EchoAura_Broadcast', `slaves=${slaves.join(',')}`, 'latency_compensate=true'];
}
function linuxVolumeCommand(device) {
  return ['pactl', 'set-sink-volume', device.id, `${Math.round(device.volume * 100)}%`];
}
function linuxMuteCommand(device) { return ['pactl', 'set-sink-mute', device.id, device.muted ? '1' : '0']; }
function linuxMoveAppCommand(sinkInputIndex, sinkName) {
  return ['pactl', 'move-sink-input', String(sinkInputIndex), sinkName];
}
function linuxUnloadCommand(moduleIndex) { return ['pactl', 'unload-module', String(moduleIndex)]; }

function windowsHelperArgs(action, payload = {}) {
  const allowed = ['list-devices', 'list-apps', 'start', 'stop', 'set-volume', 'set-delay', 'status'];
  if (!allowed.includes(action)) throw new Error(`unknown helper action ${action}`);
  return [action, JSON.stringify(payload)];
}
function parseWindowsDevices(json) {
  const list = typeof json === 'string' ? JSON.parse(json) : json;
  return (list.devices || list).map(d => ({ ...d, kind: d.kind || classifyDevice(d.name, d.id) }));
}
function macosParseDevices(text) {
  const devices = [];
  for (const block of String(text).split(/\n(?=\s{8}\S)/)) {
    const name = block.match(/^\s{8}(.+):\s*$/m)?.[1];
    if (!name || /output/i.test(name) === false && !/speaker|headphone|airpods|bluetooth/i.test(block)) continue;
    devices.push({ id: name.trim(), name: name.trim(), kind: classifyDevice(name, block) });
  }
  return devices;
}
function platformCapabilities(platform) {
  const table = {
    win32: { broadcast: true, perApp: true, perTab: 'chromium-process', backend: 'WASAPI loopback + multi-render helper', note: 'Process loopback needs Windows 10 2004+; multi-device fan-out is user-mode, no driver.' },
    linux: { broadcast: true, perApp: true, perTab: 'per-app', backend: 'PipeWire/PulseAudio combine-sink + sink-input moves', note: 'Needs PipeWire or PulseAudio with pactl.' },
    darwin: { broadcast: 'aggregate-device', perApp: false, perTab: 'per-app', backend: 'CoreAudio aggregate/multi-output device', note: 'macOS has no loopback fan-out API; create a Multi-Output Device in Audio MIDI Setup, EchoAura controls volume/delay model.' },
  };
  return table[platform] || { broadcast: false, perApp: false, backend: 'unsupported', note: `Unsupported platform ${platform}` };
}
module.exports = { parsePactlSinks, parsePactlSinkInputs, linuxCombineCommand, linuxVolumeCommand, linuxMuteCommand, linuxMoveAppCommand, linuxUnloadCommand, windowsHelperArgs, parseWindowsDevices, macosParseDevices, platformCapabilities };
