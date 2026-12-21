'use strict';
/* EchoAura renderer. In Electron it talks to real devices via window.echoAura.
   In a browser it runs a clearly labelled simulation with the same routing model.

   Backend device contract (all optional, older backends still work):
     isDefault    - this endpoint is the Windows default output device.
     groupKey     - endpoints of one physical device share a group key.
     endpointRole - 'stereo' | 'hands-free' | 'standard'.
     isVirtual    - virtual cable endpoint (for example VB-CABLE).
   window.echoAura.start() may resolve to:
     { backend: { captureName, direct: [names],
                  skipped: [{ name, reason }], virtualCapture } }
   The Windows default device plays directly once and is never sent a second
   copy; a Hands-Free endpoint is merged into its Stereo sibling and can never
   be enabled on its own. That is what prevents double sound in the earbuds. */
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
  { id: 'bt-buds-stereo', name: 'Aurora Buds Pro Stereo', kind: 'bluetooth', connected: true, enabled: true, volume: 0.8, muted: false, delayMs: 0, source: 'global', latencyMs: 170, battery: 82, isDefault: true, groupKey: 'aurora-buds', endpointRole: 'stereo', isVirtual: false },
  { id: 'bt-buds-handsfree', name: 'Aurora Buds Pro Hands-Free', kind: 'bluetooth', connected: true, enabled: false, volume: 0.8, muted: false, delayMs: 0, source: 'global', latencyMs: 90, battery: 82, isDefault: false, groupKey: 'aurora-buds', endpointRole: 'hands-free', isVirtual: false },
  { id: 'bt-galaxy', name: 'Galaxy Buds', kind: 'bluetooth', connected: true, enabled: true, volume: 0.65, muted: false, delayMs: 30, source: 'global', latencyMs: 200, battery: 64, isDefault: false, groupKey: 'galaxy-buds', endpointRole: 'stereo', isVirtual: false },
  { id: 'bt-speaker', name: 'JBL Speaker', kind: 'bluetooth', connected: true, enabled: false, volume: 0.9, muted: false, delayMs: 0, source: 'app:spotify', latencyMs: 230, battery: 45, isDefault: false, groupKey: 'jbl-speaker', endpointRole: 'standard', isVirtual: false },
  { id: 'virtual-cable', name: 'CABLE Input (VB-Audio Virtual Cable)', kind: 'virtual', connected: true, enabled: false, volume: 1, muted: false, delayMs: 0, source: 'global', latencyMs: 5, battery: null, isDefault: false, groupKey: 'vb-cable', endpointRole: 'standard', isVirtual: true },
  { id: 'usb-dac', name: 'USB DAC Headphones', kind: 'usb', connected: true, enabled: false, volume: 0.7, muted: false, delayMs: 180, source: 'app:vlc', latencyMs: 20, battery: null, isDefault: false, groupKey: 'usb-dac', endpointRole: 'standard', isVirtual: false },
  { id: 'analog', name: 'Laptop Speakers', kind: 'analog', connected: true, enabled: false, volume: 0.5, muted: false, delayMs: 190, source: 'global', latencyMs: 10, battery: null, isDefault: false, groupKey: 'laptop-speakers', endpointRole: 'standard', isVirtual: false },
];
let apps = demoApps;
let running = false;
let busy = false;
let masterVolume = 0.9;
let lastBackend = null;

const scenes = [
  { id: 'movie-night', name: 'Movie Night', hint: 'Global sound to every headset, aligned delay', icon: 'film' },
  { id: 'study-split', name: 'Study Split', hint: 'Lecture to one headset, music to another', icon: 'book' },
  { id: 'party', name: 'Party Speakers', hint: 'All speakers together, stable buffer', icon: 'speaker' },
  { id: 'late-night', name: 'Late Night', hint: 'Speakers muted, headsets only', icon: 'moon' },
];
const bufferHints = {
  latency: 'Latency: lowest delay, may stutter on Bluetooth.',
  balanced: 'Balanced: recommended for Bluetooth broadcast.',
  stable: 'Stable: smoothest playback, most delay.',
};

/* Inline SVG icons (stroke style, currentColor). No emoji anywhere. */
const ICON_PATHS = {
  play: '<path d="M8 5.5v13l11-6.5-11-6.5Z"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5 5l1.8 1.8M17.2 17.2 19 19M19 5l-1.8 1.8M6.8 17.2 5 19"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z"/>',
  bluetooth: '<path d="m7 8 10 8-5 4V4l5 4L7 16"/>',
  headphones: '<path d="M4 15v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="7" rx="2"/><rect x="17" y="14" width="4" height="7" rx="2"/>',
  speaker: '<path d="M11 5 6.5 9H3v6h3.5L11 19V5Z"/><path d="M15 9.5a4 4 0 0 1 0 5M17.5 7a7.5 7.5 0 0 1 0 10"/>',
  usb: '<path d="M9 3v6M15 3v6M7 9h10v3a5 5 0 0 1-10 0V9Z"/><path d="M12 17v4"/>',
  cable: '<path d="M9 3v5a3 3 0 0 0 6 0V3"/><path d="M9 21v-5a3 3 0 0 1 6 0v5"/><path d="M6 3h6M12 21h6"/>',
  volume: '<path d="M11 5 6.5 9H3v6h3.5L11 19V5Z"/><path d="M15 9.5a4 4 0 0 1 0 5"/>',
  muted: '<path d="M11 5 6.5 9H3v6h3.5L11 19V5Z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  chevron: '<path d="m6 9.5 6 6 6-6"/>',
  film: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 10h4M3 14h4M17 10h4M17 14h4"/>',
  book: '<path d="M5 4a2 2 0 0 1 2-2h13v18H7a2 2 0 0 0-2 2V4Z"/><path d="M5 18a2 2 0 0 1 2-2h13"/>',
};
function icon(name, cls) {
  return `<svg class="${cls || ''}" viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS[name] || ''}</svg>`;
}
function deviceIcon(d) {
  if (d.isVirtual || d.kind === 'virtual') return 'cable';
  if (d.kind === 'bluetooth') return d.endpointRole === 'hands-free' ? 'headphones' : 'bluetooth';
  if (d.kind === 'usb') return 'usb';
  return 'speaker';
}

function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
const isHandsFree = d => d.endpointRole === 'hands-free';
const eligible = d => d.connected !== false && !isHandsFree(d);
const enabledDevices = () => devices.filter(d => d.enabled && eligible(d));
const defaultDevice = () => devices.find(d => d.isDefault && !isHandsFree(d));

function normalizeDevice(d) {
  const out = Object.assign({
    kind: 'standard', connected: true, enabled: false, volume: 0.8, muted: false,
    delayMs: 0, source: 'global', latencyMs: 0, battery: null,
    isDefault: false, groupKey: d.id, endpointRole: 'standard', isVirtual: false,
  }, d);
  if (isHandsFree(out)) out.enabled = false; // merged endpoint: never a second stream
  return out;
}

function syncSpread() {
  const active = enabledDevices();
  if (active.length < 2) return 0;
  const totals = active.map(d => (d.latencyMs || 0) + (d.delayMs || 0));
  return Math.max(...totals) - Math.min(...totals);
}
function quality(spread) { return spread <= 10 ? 'Excellent' : spread <= 30 ? 'Good' : spread <= 80 ? 'Noticeable echo' : 'Out of sync'; }

function badgesFor(d) {
  const badges = [];
  if (d.isDefault) badges.push(`<span class="badge default">${icon('check')}Windows default · direct sound</span>`);
  if (isHandsFree(d)) badges.push(`<span class="badge merged-badge">Hands-Free endpoint · merged, no second stream</span>`);
  if (d.isVirtual) badges.push(`<span class="badge virtual">Virtual cable</span>`);
  return badges.length ? `<div class="badges">${badges.join('')}</div>` : '';
}

function sliderField(d, act, label, value, min, max, step, display, aria) {
  const pct = Math.round(((value - min) / (max - min)) * 100);
  return `<div class="field">
    <span class="field-label"><span>${label}</span><output data-out="${act}">${display}</output></span>
    <span class="range-wrap">
      <span class="range-track"><i class="range-fill" style="width:${pct}%"></i></span>
      <input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-act="${act}" aria-label="${esc(aria)}">
    </span>
  </div>`;
}

function sourceDropdown(d) {
  const current = apps.find(a => a.id === d.source) || apps[0];
  const options = apps.map(a => `
    <button type="button" class="select-option" role="option" tabindex="-1"
      aria-selected="${a.id === d.source}" data-value="${esc(a.id)}">
      ${icon('check', 'check')}<span>${esc(a.name)}</span>
      ${a.id === 'global' ? '<span class="opt-tag">Everything</span>' : '<span class="opt-tag">One app</span>'}
    </button>`).join('');
  return `<div class="field">
    <span class="field-label"><span>Source</span></span>
    <div class="dropdown" data-dropdown="${esc(d.id)}">
      <button type="button" class="select-btn" data-act="source-btn" aria-haspopup="listbox"
        aria-expanded="false" aria-label="Source for ${esc(d.name)}: ${esc(current.name)}">
        <span class="select-value">${esc(current.name)}</span>${icon('chevron')}
      </button>
      <div class="select-menu" role="listbox" aria-label="Source for ${esc(d.name)}">${options}</div>
    </div>
  </div>`;
}

function renderDevices() {
  $('#deviceList').innerHTML = devices.map(d => {
    const merged = isHandsFree(d);
    const meta = `${d.kind} · latency ${d.latencyMs || 0} ms${d.battery != null ? ` · battery ${d.battery}%` : ''}${d.connected === false ? ' · disconnected' : ''}`;
    return `<article class="device ${d.enabled && !merged ? 'enabled' : ''} ${merged ? 'merged' : ''}" data-id="${esc(d.id)}">
      <div class="device-head">
        <div class="device-title">
          <span class="device-icon">${icon(deviceIcon(d))}</span>
          <div><h4>${esc(d.name)}</h4><div class="meta">${esc(meta)}</div></div>
        </div>
        <label class="switch" ${merged ? 'data-tip="Merged into the Stereo endpoint"' : ''}>
          <input type="checkbox" data-act="enabled" ${d.enabled && !merged ? 'checked' : ''}
            ${merged || d.connected === false ? 'disabled' : ''}
            aria-label="${merged ? `${esc(d.name)} is merged and cannot be enabled separately` : `Enable ${esc(d.name)}`}">
          <span class="track"></span>
        </label>
      </div>
      ${badgesFor(d)}
      ${sourceDropdown(d)}
      <div class="field">
        <span class="field-label"><span>Volume</span><output data-out="volume">${Math.round(d.volume * 100)}%</output></span>
        <span class="row">
          <span class="range-wrap">
            <span class="range-track"><i class="range-fill" style="width:${Math.round((d.volume / 1.5) * 100)}%"></i></span>
            <input type="range" min="0" max="150" value="${Math.round(d.volume * 100)}" data-act="volume" aria-label="Volume for ${esc(d.name)}">
          </span>
          <button type="button" class="mute-btn" data-act="mute" aria-pressed="${!!d.muted}"
            aria-label="${d.muted ? 'Unmute' : 'Mute'} ${esc(d.name)}" data-tip="${d.muted ? 'Unmute' : 'Mute'}">${icon(d.muted ? 'muted' : 'volume')}</button>
        </span>
      </div>
      ${sliderField(d, 'delay', 'Delay compensation', d.delayMs, 0, 500, 5, `${d.delayMs} ms`, `Delay for ${d.name}`)}
      <div class="meter" aria-hidden="true"><i data-meter="${esc(d.id)}"></i></div>
    </article>`;
  }).join('');
}

function renderMeta() {
  const enabled = enabledDevices();
  const bt = enabled.filter(d => d.kind === 'bluetooth').length;
  const spread = syncSpread();
  $('#statDevices').textContent = enabled.length;
  $('#statBt').textContent = bt;
  $('#statSync').textContent = `${spread} ms`;
  $('#statQuality').textContent = enabled.length ? quality(spread) : '—';

  const warnings = [];
  if (bt >= 3) warnings.push('Three or more Bluetooth streams on one radio can stutter. A second USB Bluetooth dongle helps.');
  const def = defaultDevice();
  const virtualCapture = !!(lastBackend && lastBackend.virtualCapture) || !!(def && def.isVirtual);
  if (def && !def.isVirtual && !def.enabled && enabled.length && !virtualCapture) {
    warnings.push(`“${def.name}” is the Windows default and is not enabled here, but Windows still plays to it directly — it will be audible in the room. Enable it, mute it in Windows, or use a virtual cable (Windows sound setup).`);
  }
  const warn = $('#warningLine');
  warn.hidden = !warnings.length;
  warn.textContent = warnings.join(' ');

  $('#routeList').innerHTML = enabled.length
    ? enabled.map(d => {
        const source = apps.find(a => a.id === d.source)?.name || d.source;
        const direct = d.isDefault && !d.isVirtual;
        return `<div class="route"><span>${esc(source)}</span><span class="arrow" aria-hidden="true">→</span><strong>${esc(d.name)}</strong>${direct ? '<span class="direct-tag">Direct · played once by Windows</span>' : ''}<span class="route-meta">${d.muted ? 'Muted' : `${Math.round(d.volume * masterVolume * 100)}%`} · +${d.delayMs} ms</span></div>`;
      }).join('')
    : '<div class="route">No routes yet. Enable a device.</div>';
}

function render() {
  document.body.classList.toggle('running', running);
  $('#modeChip').textContent = live ? 'Live desktop app' : 'Simulation demo';
  const btn = $('#broadcastBtn');
  btn.disabled = busy;
  btn.innerHTML = busy
    ? (running ? 'Stopping…' : 'Starting…')
    : `${icon(running ? 'stop' : 'play')}${running ? 'Stop broadcast' : 'Start broadcast'}`;
  $('#eqCaption').textContent = running
    ? `Broadcasting to ${enabledDevices().length} device(s) — one stream each`
    : 'Idle — start a broadcast to see levels';
  renderDevices();
  renderMeta();
  $('#sceneList').innerHTML = scenes.map(s => `
    <button type="button" class="scene" data-scene="${s.id}">
      <span class="scene-icon">${icon(s.icon)}</span>
      <span><strong>${s.name}</strong><span>${s.hint}</span></span>
    </button>`).join('');
}

/* ---------- Backend calls ---------- */
const pushTimers = new Map();
function pushDevice(d, immediate) {
  if (!live) return;
  const send = () => window.echoAura.updateDevice(d.id, d).catch(() => {});
  if (immediate) { send(); return; }
  clearTimeout(pushTimers.get(d.id));
  pushTimers.set(d.id, setTimeout(send, 160));
}
async function loadFromBackend() {
  const list = await window.echoAura.listDevices();
  devices = (list || []).map(normalizeDevice);
  const liveApps = await window.echoAura.listApps().catch(() => []);
  apps = [{ id: 'global', name: 'All PC sound' }, ...(liveApps || [])];
}

/* ---------- Custom dropdown behaviour ---------- */
function closeDropdowns(except) {
  document.querySelectorAll('.dropdown.open').forEach(dd => {
    if (dd === except) return;
    dd.classList.remove('open', 'open-up');
    dd.querySelector('.select-btn')?.setAttribute('aria-expanded', 'false');
  });
}
function openDropdown(dd, focusSelected) {
  closeDropdowns(dd);
  const btn = dd.querySelector('.select-btn');
  const menu = dd.querySelector('.select-menu');
  dd.classList.add('open');
  btn.setAttribute('aria-expanded', 'true');
  const rect = btn.getBoundingClientRect();
  const spaceBelow = window.innerHeight - rect.bottom;
  dd.classList.toggle('open-up', spaceBelow < 300 && rect.top > spaceBelow);
  if (focusSelected) {
    (menu.querySelector('[aria-selected="true"]') || menu.querySelector('.select-option'))?.focus();
  }
}
function chooseSource(dd, option) {
  const d = devices.find(x => x.id === dd.dataset.dropdown);
  if (!d || !option) return;
  d.source = option.dataset.value;
  closeDropdowns();
  pushDevice(d, true);
  render();
  document.querySelector(`[data-dropdown="${CSS.escape(d.id)}"] .select-btn`)?.focus();
}
document.addEventListener('click', e => {
  const btn = e.target.closest('[data-act="source-btn"]');
  if (btn) {
    const dd = btn.closest('.dropdown');
    if (dd.classList.contains('open')) closeDropdowns();
    else openDropdown(dd, false);
    return;
  }
  const option = e.target.closest('.select-option');
  if (option) { chooseSource(option.closest('.dropdown'), option); return; }
  if (!e.target.closest('.dropdown')) closeDropdowns();
});
document.addEventListener('keydown', e => {
  const dd = e.target.closest?.('.dropdown');
  if (e.key === 'Escape' && document.querySelector('.dropdown.open')) {
    const open = document.querySelector('.dropdown.open');
    closeDropdowns();
    open.querySelector('.select-btn')?.focus();
    return;
  }
  if (!dd) return;
  const options = [...dd.querySelectorAll('.select-option')];
  const index = options.indexOf(document.activeElement);
  if (e.target.closest('[data-act="source-btn"]')) {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
      e.preventDefault();
      openDropdown(dd, true);
    }
    return;
  }
  if (index < 0) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); options[Math.min(index + 1, options.length - 1)].focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); options[Math.max(index - 1, 0)].focus(); }
  else if (e.key === 'Home') { e.preventDefault(); options[0].focus(); }
  else if (e.key === 'End') { e.preventDefault(); options[options.length - 1].focus(); }
  else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); chooseSource(dd, options[index]); }
  else if (e.key === 'Tab') closeDropdowns();
});

/* ---------- Device controls ---------- */
function paintRange(input) {
  const wrap = input.closest('.range-wrap');
  const fill = wrap?.querySelector('.range-fill');
  if (fill) fill.style.width = `${((input.value - input.min) / (input.max - input.min)) * 100}%`;
}
document.addEventListener('change', e => {
  const card = e.target.closest('.device'); if (!card) return;
  const d = devices.find(x => x.id === card.dataset.id); if (!d) return;
  if (e.target.dataset.act === 'enabled') {
    if (isHandsFree(d)) { d.enabled = false; return; }
    d.enabled = e.target.checked;
    pushDevice(d, true);
    render();
    document.querySelector(`.device[data-id="${CSS.escape(d.id)}"] [data-act="enabled"]`)?.focus();
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'masterVolume') {
    masterVolume = e.target.value / 100;
    paintRange(e.target);
    $('#masterValue').textContent = `${e.target.value}%`;
    renderMeta();
    return;
  }
  const card = e.target.closest('.device'); if (!card) return;
  const d = devices.find(x => x.id === card.dataset.id); if (!d) return;
  paintRange(e.target);
  if (e.target.dataset.act === 'volume') {
    d.volume = e.target.value / 100;
    card.querySelector('[data-out="volume"]').textContent = `${e.target.value}%`;
  }
  if (e.target.dataset.act === 'delay') {
    d.delayMs = Number(e.target.value);
    card.querySelector('[data-out="delay"]').textContent = `${d.delayMs} ms`;
  }
  pushDevice(d, false);
  renderMeta();
});
document.addEventListener('click', async e => {
  const mute = e.target.closest('[data-act="mute"]');
  if (mute) {
    const d = devices.find(x => x.id === mute.closest('.device').dataset.id);
    d.muted = !d.muted;
    pushDevice(d, true);
    render();
    document.querySelector(`.device[data-id="${CSS.escape(d.id)}"] [data-act="mute"]`)?.focus();
    return;
  }
  const scene = e.target.closest('[data-scene]');
  if (scene) { applyScene(scene.dataset.scene); return; }
  const profile = e.target.closest('[data-profile]');
  if (profile) {
    document.querySelectorAll('[data-profile]').forEach(b => {
      b.classList.toggle('active', b === profile);
      b.setAttribute('aria-pressed', String(b === profile));
    });
    $('#bufferHint').textContent = bufferHints[profile.dataset.profile];
  }
});

function applyScene(id) {
  const pool = devices.filter(eligible);
  if (id === 'movie-night') devices.forEach(d => { d.enabled = eligible(d) && d.kind === 'bluetooth'; d.source = 'global'; });
  if (id === 'study-split') {
    const firstTwo = pool.filter(d => d.kind === 'bluetooth').slice(0, 2);
    devices.forEach(d => { d.enabled = firstTwo.includes(d); });
    if (firstTwo[0]) firstTwo[0].source = 'app:chrome';
    if (firstTwo[1]) firstTwo[1].source = 'app:spotify';
  }
  if (id === 'party') devices.forEach(d => { d.enabled = eligible(d) && !d.isVirtual; d.source = 'global'; d.muted = false; });
  if (id === 'late-night') devices.forEach(d => { d.enabled = eligible(d) && d.kind === 'bluetooth'; d.muted = eligible(d) && d.kind !== 'bluetooth'; });
  autoAlign();
  devices.forEach(d => pushDevice(d, true));
  render();
  $('#statusLine').textContent = `Scene applied: ${scenes.find(s => s.id === id).name}. Hands-Free endpoints stay merged.`;
}
function autoAlign() {
  const active = enabledDevices();
  if (!active.length) return;
  const target = Math.max(...active.map(d => d.latencyMs || 0));
  active.forEach(d => { d.delayMs = Math.max(0, target - (d.latencyMs || 0)); });
}
$('#alignBtn').addEventListener('click', async () => {
  autoAlign();
  if (live) await window.echoAura.autoAlign().catch(() => {});
  devices.forEach(d => pushDevice(d, true));
  render();
  $('#statusLine').textContent = 'Delays aligned to the slowest device.';
});
$('#refreshBtn').addEventListener('click', async () => {
  closeDropdowns();
  if (live) {
    try { await loadFromBackend(); }
    catch (err) { $('#statusLine').textContent = `Could not refresh devices: ${err.message}`; return; }
  }
  render();
  $('#statusLine').textContent = live ? 'Devices refreshed from the operating system.' : 'Simulation devices refreshed.';
});

/* ---------- Broadcast start/stop with backend report ---------- */
function simulationBackend() {
  const def = defaultDevice();
  const enabled = enabledDevices();
  return {
    captureName: def ? def.name : 'All PC sound',
    direct: def && def.enabled && !def.isVirtual ? [def.name] : [],
    skipped: devices.filter(isHandsFree).map(d => ({ name: d.name, reason: 'Hands-Free endpoint merged into its Stereo sibling' })),
    virtualCapture: !!(def && def.isVirtual),
    copies: enabled.filter(d => d !== def).length,
  };
}
function describeBackend(backend, enabledCount) {
  const parts = [`Broadcasting to ${enabledCount} device(s)${live ? '' : ' (simulation)'}.`];
  if (backend) {
    if (backend.virtualCapture) {
      parts.push(`Capturing ${backend.captureName || 'the virtual cable'} silently — no audible default device, no double sound.`);
    } else {
      if (backend.captureName) parts.push(`Capture source: ${backend.captureName}.`);
      if (backend.direct?.length) parts.push(`${backend.direct.join(', ')} plays directly once; EchoAura sends one copy to each other enabled device.`);
    }
    if (backend.skipped?.length) {
      parts.push(`Skipped to prevent double sound: ${backend.skipped.map(s => `${s.name} (${s.reason})`).join('; ')}.`);
    }
  }
  parts.push(`Sync spread ${syncSpread()} ms.`);
  return parts.join(' ');
}
$('#broadcastBtn').addEventListener('click', async () => {
  if (busy) return;
  const enabled = enabledDevices();
  if (!running && !enabled.length) { $('#statusLine').textContent = 'Enable at least one connected device first.'; return; }
  busy = true; render();
  try {
    if (!running) {
      const result = live ? await window.echoAura.start() : { backend: simulationBackend() };
      lastBackend = result?.backend || null;
      running = true;
      busy = false; render();
      $('#statusLine').textContent = describeBackend(lastBackend, enabled.length);
    } else {
      if (live) await window.echoAura.stop();
      running = false;
      lastBackend = null;
      busy = false; render();
      $('#statusLine').textContent = 'Broadcast stopped.';
    }
  } catch (err) {
    running = false;
    busy = false; render();
    $('#statusLine').textContent = `Could not ${running ? 'stop' : 'start'}: ${err.message}`;
  }
});

/* ---------- Windows sound setup dialog ---------- */
const dialog = $('#setupDialog');
function openSetup() { if (!dialog.open) dialog.showModal(); }
$('#setupBtn').addEventListener('click', openSetup);
$('#setupBtn2').addEventListener('click', openSetup);
$('#dialogClose').addEventListener('click', () => dialog.close());
$('#dialogDone').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', e => {
  const rect = dialog.getBoundingClientRect();
  const inside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
  if (!inside) dialog.close();
});

/* ---------- Theme ---------- */
function paintTheme() {
  const dark = document.documentElement.dataset.theme === 'dark';
  $('#themeBtn').innerHTML = icon(dark ? 'sun' : 'moon');
  $('#themeBtn').setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
  $('#themeBtn').dataset.tip = dark ? 'Light theme' : 'Dark theme';
}
try {
  const saved = localStorage.getItem('echoaura-theme');
  if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved;
} catch { /* storage unavailable: keep the default dark theme */ }
$('#themeBtn').addEventListener('click', () => {
  const html = document.documentElement;
  html.dataset.theme = html.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('echoaura-theme', html.dataset.theme); } catch { /* ignore */ }
  paintTheme();
});
paintTheme();

/* ---------- Equalizer bars + scrollspy + meters ---------- */
const eqHeights = [34, 52, 71, 88, 64, 45, 78, 96, 58, 40, 69, 84, 100, 73, 50, 36, 62, 90, 76, 55, 42, 67, 82, 60, 47, 72, 54, 38];
$('#eqBars').innerHTML = eqHeights.map((h, i) =>
  `<span style="--h:${h};animation-delay:${(i % 7) * 90}ms;animation-duration:${820 + (i % 5) * 110}ms"></span>`).join('');

const navItems = [...document.querySelectorAll('[data-nav]')];
const spy = new IntersectionObserver(entries => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      navItems.forEach(item => item.classList.toggle('active', item.dataset.nav === entry.target.id));
    }
  });
}, { rootMargin: '-30% 0px -60% 0px' });
['broadcast', 'devices', 'scenes', 'routing', 'setup'].forEach(id => {
  const el = document.getElementById(id);
  if (el) spy.observe(el);
});

/* Animated level meters (simulation visual; live levels come from the engine). */
setInterval(() => {
  document.querySelectorAll('[data-meter]').forEach(el => {
    const d = devices.find(x => x.id === el.dataset.meter);
    el.style.width = running && d && d.enabled && !d.muted && !isHandsFree(d)
      ? `${Math.round((0.35 + Math.random() * 0.6) * Math.min(d.volume, 1) * masterVolume * 100)}%`
      : '0%';
  });
}, 160);

paintRange($('#masterVolume'));
render();
if (live) {
  loadFromBackend()
    .then(render)
    .catch(() => { $('#statusLine').textContent = 'Could not load devices from the desktop app. Try Refresh devices.'; });
}
