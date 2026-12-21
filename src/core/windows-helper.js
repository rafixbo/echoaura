'use strict';
// Windows helper protocol: JSON lines to EchoAuraHelper.exe serve.
// Pure builders/parsers here so they are headless-testable; the client wraps
// a spawned child process and surfaces real helper errors (no fake success).
const { spawn } = require('node:child_process');
const { normalizeDevice } = require('./devices');

// Decide exactly which endpoints get a render stream. This is the
// double-sound guard, enforced again inside the native helper:
// - one stream per physical device group (Stereo wins over Hands-Free),
// - never a second copy to the Windows default device group: it already
//   plays the original sound directly, a rendered copy is heard twice,
// - virtual cable endpoints are capture sources, never render targets.
// If the Windows default IS a virtual cable, capture is inaudible and every
// enabled physical device gets exactly one copy (the clean setup).
function planWindowsBroadcast(devices) {
  const all = (devices || []).map(d => normalizeDevice(d));
  const capture = all.find(d => d.isDefault) || null;
  const skipped = [];
  const byId = new Map();
  for (const d of all.filter(d => d.enabled && d.connected)) {
    if (byId.has(d.id)) { skipped.push({ id: d.id, name: d.name, reason: 'duplicate-endpoint' }); continue; }
    byId.set(d.id, d);
  }
  const rank = { stereo: 0, standard: 1, 'hands-free': 2 };
  const byGroup = new Map();
  for (const d of byId.values()) {
    const prev = byGroup.get(d.groupKey);
    if (!prev) { byGroup.set(d.groupKey, d); continue; }
    const keep = rank[d.endpointRole] < rank[prev.endpointRole] ? d : prev;
    const drop = keep === d ? prev : d;
    byGroup.set(d.groupKey, keep);
    skipped.push({ id: drop.id, name: drop.name, reason: 'merged-sibling-endpoint' });
  }
  const targets = []; const direct = [];
  for (const d of byGroup.values()) {
    if (d.isVirtual) { skipped.push({ id: d.id, name: d.name, reason: 'virtual-endpoint-is-capture-source' }); continue; }
    if (capture && !capture.isVirtual && d.groupKey === capture.groupKey) { direct.push(d); continue; }
    targets.push(d);
  }
  return {
    targets, direct, skipped,
    capture: capture ? { id: capture.id, name: capture.name, isVirtual: capture.isVirtual } : null,
    virtualCapture: !!(capture && capture.isVirtual),
    audibleCapture: !!(capture && !capture.isVirtual && !direct.length),
  };
}

function buildStartCommand(devices) {
  const targets = planWindowsBroadcast(devices).targets
    .map(d => ({
      id: d.id,
      volume: Math.min(1.5, Math.max(0, Number(d.volume) || 0)),
      muted: !!d.muted,
      delayMs: Math.min(1000, Math.max(0, Math.round(Number(d.delayMs) || 0))),
    }));
  if (!targets.length) throw new Error('enable at least one connected device');
  return { cmd: 'start', devices: targets };
}
function buildVolumeCommand(device) {
  return { cmd: 'set-volume', id: device.id, volume: device.volume, muted: !!device.muted };
}
function buildDelayCommand(device) {
  return { cmd: 'set-delay', id: device.id, delayMs: device.delayMs };
}
function parseHelperEvent(line) {
  const text = String(line || '').trim();
  if (!text) return null;
  try {
    const obj = JSON.parse(text);
    return obj && typeof obj.event === 'string' ? obj : null;
  } catch { return null; }
}

class WindowsHelperClient {
  constructor(helperPath, spawnFn = spawn) {
    this.helperPath = helperPath;
    this.spawnFn = spawnFn;
    this.child = null;
    this.buffer = '';
    this.waiters = [];
    this.lastError = null;
  }
  ensureRunning() {
    if (this.child) return this.child;
    const child = this.spawnFn(this.helperPath, ['serve'], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.child = child;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => this.onData(chunk));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { this.lastError = String(chunk).trim() || this.lastError; });
    child.on('error', err => this.failAll(new Error(`Windows helper failed to start: ${err.message}`)));
    child.on('exit', code => {
      const was = this.child;
      this.child = null;
      if (was) this.failAll(new Error(this.lastError || `Windows helper exited (code ${code})`));
    });
    return child;
  }
  onData(chunk) {
    this.buffer += chunk;
    let idx;
    while ((idx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, idx);
      this.buffer = this.buffer.slice(idx + 1);
      const event = parseHelperEvent(line);
      if (!event) continue;
      this.waiters = this.waiters.filter(w => !w(event));
    }
  }
  failAll(err) {
    const waiters = this.waiters;
    this.waiters = [];
    for (const w of waiters) w({ event: 'error', message: err.message });
  }
  send(command) {
    const child = this.ensureRunning();
    child.stdin.write(JSON.stringify(command) + '\n');
  }
  // Send a command and wait for one of the named events (error always wins).
  request(command, events, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Windows helper did not respond in time')), timeoutMs);
      this.waiters.push(event => {
        if (event.event === 'error') { clearTimeout(timer); reject(new Error(event.message || 'Windows helper error')); return true; }
        if (events.includes(event.event)) { clearTimeout(timer); resolve(event); return true; }
        return false;
      });
      try { this.send(command); } catch (err) { clearTimeout(timer); reject(err); }
    });
  }
  async start(devices) {
    // A second start while one is in flight must not open a second set of
    // render streams to the same ears.
    if (this.starting) return this.starting;
    this.starting = this.request(buildStartCommand(devices), ['started'])
      .finally(() => { this.starting = null; });
    return this.starting;
  }
  async stop() {
    if (!this.child) return { event: 'stopped' };
    return this.request({ cmd: 'stop' }, ['stopped'], 5000).catch(() => ({ event: 'stopped' }));
  }
  updateDevice(device) {
    if (!this.child) return;
    this.send(buildVolumeCommand(device));
    this.send(buildDelayCommand(device));
  }
  dispose() {
    if (!this.child) return;
    try { this.child.stdin.write(JSON.stringify({ cmd: 'quit' }) + '\n'); } catch { /* already gone */ }
    try { this.child.kill(); } catch { /* already gone */ }
    this.child = null;
  }
}

module.exports = { planWindowsBroadcast, buildStartCommand, buildVolumeCommand, buildDelayCommand, parseHelperEvent, WindowsHelperClient };
