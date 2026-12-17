'use strict';
/* EchoAura renderer. In Electron it talks to real devices via window.echoAura.
   In a browser it runs a clearly labelled simulation with the same routing model. */
const $ = s => document.querySelector(s);
const live = typeof window !== 'undefined' && !!window.echoAura;
const demoApps = [
  { id: 'global', name: 'All PC sound' },
  { id: 'app:chrome', name: 'Chrome — YouTube tab' },
  { id: 'app:spotify', name: 'Spotify' },
  { id: 'app:vlc', name: 'VLC' },
  { id: 'app:discord', name: 'Discord' },
];
let devices = [
  { id: 'bt-airpods', name: 'AirPods Pro', kind: 'bluetooth', connected: true, enabled: true, volume: 0.8, muted: false, delayMs: 0, source: 'global', latencyMs: 170, battery: 82 },
  { id: 'bt-buds', name: 'Galaxy Buds', kind: 'bluetooth', connected: true, enabled: true, volume: 0.65, muted: false, delayMs: 30, source: 'global', latencyMs: 200, battery: 64 },
  { id: 'bt-speaker', name: 'JBL Speaker', kind: 'bluetooth', connected: true, enabled: false, volume: 0.9, muted: false, delayMs: 0, source: 'app:spotify', latencyMs: 230, battery: 45 },
  { id: 'usb-dac', name: 'USB DAC Headphones', kind: 'usb', connected: true, enabled: false, volume: 0.7, muted: false, delayMs: 180, source: 'app:vlc', latencyMs: 20, battery: null },
  { id: 'analog', name: 'Laptop Speakers', kind: 'analog', connected: true, enabled: false, volume: 0.5, muted: false, delayMs: 190, source: 'global', latencyMs: 10, battery: null },
];
let apps = demoApps;
let running = false;
let masterVolume = 0.9;

const scenes = [
  { id: 'movie-night', name: 'Movie Night', hint: 'Global sound to every headset, aligned delay' },
  { id: 'study-split', name: 'Study Split', hint: 'Lecture to one headset, music to another' },
  { id: 'party', name: 'Party Speakers', hint: 'All speakers together, stable buffer' },
  { id: 'late-night', name: 'Late Night', hint: 'Speakers muted, headsets only' },
];
const bufferHints = {
  latency: 'Latency: lowest delay, may stutter on Bluetooth.',
  balanced: 'Balanced: recommended for Bluetooth broadcast.',
  stable: 'Stable: smoothest playback, most delay.',
};

function syncSpread() {
  const active = devices.filter(d => d.enabled && d.connected);
  if (active.length < 2) return 0;
  const totals = active.map(d => d.latencyMs + d.delayMs);
  return Math.max(...totals) - Math.min(...totals);
}
function quality(spread) { return spread <= 10 ? 'Excellent' : spread <= 30 ? 'Good' : spread <= 80 ? 'Noticeable echo' : 'Out of sync'; }
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function render() {
  $('#modeChip').textContent = live ? 'Live desktop app' : 'Simulation demo';
  $('#broadcastBtn').textContent = running ? 'Stop broadcast' : 'Start broadcast';
  const enabled = devices.filter(d => d.enabled && d.connected);
  $('#statDevices').textContent = enabled.length;
  $('#statBt').textContent = enabled.filter(d => d.kind === 'bluetooth').length;
  const spread = syncSpread();
  $('#statSync').textContent = `${spread} ms`;
  $('#statQuality').textContent = enabled.length ? quality(spread) : '—';
  const bt = enabled.filter(d => d.kind === 'bluetooth').length;
  const warn = $('#warningLine');
  warn.hidden = bt < 3;
  warn.textContent = bt >= 3 ? 'Three or more Bluetooth streams on one radio can stutter. A second USB Bluetooth dongle helps.' : '';

  $('#deviceList').innerHTML = devices.map(d => `
    <article class="device ${d.enabled ? 'enabled' : ''}" data-id="${esc(d.id)}">
      <div class="device-head">
        <div><h4>${esc(d.name)}</h4><div class="meta">${esc(d.kind)} · latency ${d.latencyMs} ms${d.battery != null ? ` · battery ${d.battery}%` : ''}</div></div>
        <label class="switch"><input type="checkbox" data-act="enabled" ${d.enabled ? 'checked' : ''} aria-label="Enable ${esc(d.name)}"><span class="track"></span></label>
      </div>
      <label class="field">Source
        <select data-act="source" aria-label="Source for ${esc(d.name)}">
          ${apps.map(a => `<option value="${esc(a.id)}" ${a.id === d.source ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}
        </select>
      </label>
      <label class="field">Volume ${Math.round(d.volume * 100)}%
        <span class="row"><input type="range" min="0" max="150" value="${Math.round(d.volume * 100)}" data-act="volume" aria-label="Volume for ${esc(d.name)}">
        <button class="small-btn" data-act="mute" aria-pressed="${d.muted}">${d.muted ? 'Unmute' : 'Mute'}</button></span>
      </label>
      <label class="field">Delay compensation ${d.delayMs} ms
        <input type="range" min="0" max="500" step="5" value="${d.delayMs}" data-act="delay" aria-label="Delay for ${esc(d.name)}">
      </label>
      <div class="meter" aria-hidden="true"><i data-meter="${esc(d.id)}"></i></div>
    </article>`).join('');

  $('#routeList').innerHTML = enabled.length
    ? enabled.map(d => `<div class="route">${esc(apps.find(a => a.id === d.source)?.name || d.source)} → <strong>${esc(d.name)}</strong> · ${Math.round(d.volume * masterVolume * 100)}% · +${d.delayMs} ms</div>`).join('')
    : '<div class="route">No routes yet. Enable a device.</div>';

  $('#sceneList').innerHTML = scenes.map(s => `<button class="scene" data-scene="${s.id}"><strong>${s.name}</strong><span>${s.hint}</span></button>`).join('');
}

async function pushDevice(d) { if (live) await window.echoAura.updateDevice(d.id, d).catch(() => {}); }

document.addEventListener('change', async e => {
  const card = e.target.closest('.device'); if (!card) return;
  const d = devices.find(x => x.id === card.dataset.id); if (!d) return;
  const act = e.target.dataset.act;
  if (act === 'enabled') d.enabled = e.target.checked;
  if (act === 'source') d.source = e.target.value;
  await pushDevice(d); render();
});
document.addEventListener('input', async e => {
  if (e.target.id === 'masterVolume') { masterVolume = e.target.value / 100; render(); return; }
  const card = e.target.closest('.device'); if (!card) return;
  const d = devices.find(x => x.id === card.dataset.id); if (!d) return;
  if (e.target.dataset.act === 'volume') d.volume = e.target.value / 100;
  if (e.target.dataset.act === 'delay') d.delayMs = Number(e.target.value);
  await pushDevice(d); render();
});
document.addEventListener('click', async e => {
  const mute = e.target.closest('[data-act="mute"]');
  if (mute) { const d = devices.find(x => x.id === mute.closest('.device').dataset.id); d.muted = !d.muted; await pushDevice(d); render(); return; }
  const scene = e.target.closest('[data-scene]');
  if (scene) { applyScene(scene.dataset.scene); return; }
  const profile = e.target.closest('[data-profile]');
  if (profile) {
    document.querySelectorAll('[data-profile]').forEach(b => b.classList.toggle('active', b === profile));
    $('#bufferHint').textContent = bufferHints[profile.dataset.profile];
  }
});
function applyScene(id) {
  if (id === 'movie-night') devices.forEach(d => { d.enabled = d.kind === 'bluetooth'; d.source = 'global'; });
  if (id === 'study-split') devices.forEach((d, i) => { d.enabled = i < 2; d.source = i === 0 ? 'app:chrome' : 'app:spotify'; });
  if (id === 'party') devices.forEach(d => { d.enabled = true; d.source = 'global'; d.muted = false; });
  if (id === 'late-night') devices.forEach(d => { d.enabled = d.kind === 'bluetooth'; d.muted = d.kind !== 'bluetooth'; });
  autoAlign(); render();
  $('#statusLine').textContent = `Scene applied: ${scenes.find(s => s.id === id).name}.`;
}
function autoAlign() {
  const active = devices.filter(d => d.enabled && d.connected);
  if (!active.length) return;
  const target = Math.max(...active.map(d => d.latencyMs));
  active.forEach(d => { d.delayMs = Math.max(0, target - d.latencyMs); });
}
$('#alignBtn').addEventListener('click', async () => { autoAlign(); if (live) await window.echoAura.autoAlign().catch(() => {}); render(); $('#statusLine').textContent = 'Delays aligned to the slowest device.'; });
$('#refreshBtn').addEventListener('click', async () => {
  if (live) {
    devices = await window.echoAura.listDevices();
    const liveApps = await window.echoAura.listApps();
    apps = [{ id: 'global', name: 'All PC sound' }, ...liveApps];
  }
  render(); $('#statusLine').textContent = live ? 'Devices refreshed from the operating system.' : 'Simulation devices refreshed.';
});
$('#broadcastBtn').addEventListener('click', async () => {
  const enabled = devices.filter(d => d.enabled && d.connected);
  if (!running && !enabled.length) { $('#statusLine').textContent = 'Enable at least one connected device first.'; return; }
  running = !running;
  if (live) { try { running ? await window.echoAura.start() : await window.echoAura.stop(); } catch (err) { running = false; $('#statusLine').textContent = `Could not start: ${err.message}`; render(); return; } }
  $('#statusLine').textContent = running
    ? `Broadcasting to ${enabled.length} device(s)${live ? '' : ' (simulation)'}. Sync spread ${syncSpread()} ms.`
    : 'Broadcast stopped.';
  render();
});
$('#themeBtn').addEventListener('click', () => {
  const html = document.documentElement;
  html.dataset.theme = html.dataset.theme === 'dark' ? 'light' : 'dark';
  $('#themeBtn').textContent = html.dataset.theme === 'dark' ? '☾' : '☀';
});
$('#themeBtn').textContent = '☾';
// Animated level meters (simulation visual; live levels come from the engine).
setInterval(() => {
  document.querySelectorAll('[data-meter]').forEach(el => {
    const d = devices.find(x => x.id === el.dataset.meter);
    el.style.width = running && d && d.enabled && !d.muted ? `${Math.round((0.35 + Math.random() * 0.6) * d.volume * masterVolume * 100)}%` : '0%';
  });
}, 160);
render();
