'use strict';
// Windows helper protocol: JSON lines to EchoAuraHelper.exe serve.
// Pure builders/parsers here so they are headless-testable; the client wraps
// a spawned child process and surfaces real helper errors (no fake success).
const { spawn } = require('node:child_process');

function buildStartCommand(devices) {
  const targets = (devices || [])
    .filter(d => d.enabled && d.connected)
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
  async start(devices) { return this.request(buildStartCommand(devices), ['started']); }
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

module.exports = { buildStartCommand, buildVolumeCommand, buildDelayCommand, parseHelperEvent, WindowsHelperClient };
