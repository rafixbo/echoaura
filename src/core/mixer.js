'use strict';
// Sample-level mixing primitives used by the broadcast engine and unit tests.
function dbToGain(db) { return Math.pow(10, db / 20); }
function gainToDb(g) { return g <= 0 ? -Infinity : 20 * Math.log10(g); }
function percentToGain(p) { return Math.min(1.5, Math.max(0, p / 100)); }
function applyGain(samples, gain, muted = false) {
  const g = muted ? 0 : gain;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = softClip(samples[i] * g);
  return out;
}
function softClip(x) { return Math.max(-1, Math.min(1, x)); }
function mixBuffers(buffers, gains = []) {
  const len = Math.max(0, ...buffers.map(b => b.length));
  const out = new Float32Array(len);
  buffers.forEach((b, idx) => {
    const g = gains[idx] ?? 1;
    for (let i = 0; i < b.length; i++) out[i] += b[i] * g;
  });
  for (let i = 0; i < len; i++) out[i] = Math.max(-1, Math.min(1, out[i]));
  return out;
}
class DelayLine {
  constructor(sampleRate = 48000, maxDelayMs = 1000, channels = 2) {
    this.sampleRate = sampleRate; this.channels = channels;
    this.capacity = Math.ceil(sampleRate * maxDelayMs / 1000) * channels + channels;
    this.buf = new Float32Array(this.capacity);
    this.write = 0; this.delayMs = 0;
  }
  setDelayMs(ms) { this.delayMs = Math.min(1000, Math.max(0, ms)); }
  get delayFrames() { return Math.round(this.sampleRate * this.delayMs / 1000); }
  process(input) {
    const out = new Float32Array(input.length);
    const delaySamples = this.delayFrames * this.channels;
    for (let i = 0; i < input.length; i++) {
      this.buf[this.write] = input[i];
      const read = (this.write - delaySamples + this.capacity * 2) % this.capacity;
      out[i] = delaySamples === 0 ? input[i] : this.buf[read];
      this.write = (this.write + 1) % this.capacity;
    }
    return out;
  }
  reset() { this.buf.fill(0); this.write = 0; }
}
class RingBuffer {
  constructor(capacity) { this.capacity = capacity; this.buf = new Float32Array(capacity); this.head = 0; this.size = 0; this.dropped = 0; }
  push(samples) {
    for (const s of samples) {
      if (this.size === this.capacity) { this.dropped++; this.head = (this.head + 1) % this.capacity; this.size--; }
      this.buf[(this.head + this.size) % this.capacity] = s; this.size++;
    }
  }
  pull(n) {
    const out = new Float32Array(n);
    const take = Math.min(n, this.size);
    for (let i = 0; i < take; i++) out[i] = this.buf[(this.head + i) % this.capacity];
    this.head = (this.head + take) % this.capacity; this.size -= take;
    return out;
  }
  get fillRatio() { return this.capacity ? this.size / this.capacity : 0; }
}
// Closed-loop drift correction: nudge resample ratio in ppm to hold target fill.
function driftCorrectionPpm(fillRatio, target = 0.5, maxPpm = 500) {
  const err = fillRatio - target;
  return Math.max(-maxPpm, Math.min(maxPpm, Math.round(err * 2000)));
}
function resampleLinear(samples, ratio) {
  if (ratio === 1) return Float32Array.from(samples);
  const outLen = Math.floor(samples.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio, lo = Math.floor(pos), frac = pos - lo;
    const a = samples[lo] || 0, b = samples[Math.min(samples.length - 1, lo + 1)] || 0;
    out[i] = a + (b - a) * frac;
  }
  return out;
}
function peakLevel(samples) { let p = 0; for (const s of samples) p = Math.max(p, Math.abs(s)); return p; }
function rmsLevel(samples) { if (!samples.length) return 0; let s = 0; for (const x of samples) s += x * x; return Math.sqrt(s / samples.length); }
module.exports = { dbToGain, gainToDb, percentToGain, applyGain, softClip, mixBuffers, DelayLine, RingBuffer, driftCorrectionPpm, resampleLinear, peakLevel, rmsLevel };
