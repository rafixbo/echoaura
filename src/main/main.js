'use strict';
// Electron main: window, tray, IPC to the broadcast engine + platform backend.
const path = require('node:path');
const { execFile } = require('node:child_process');
let electron;
try { electron = require('electron'); } catch { electron = null; }
const { BroadcastEngine } = require('../core/engine');
const backends = require('../core/backends');
const { JsonStore } = require('../core/store');
const { WindowsHelperClient, planWindowsBroadcast } = require('../core/windows-helper');

const engine = new BroadcastEngine();
let store = null; let combineModuleIndex = null; let windowsHelper = null; let lastBackend = null;
function helperPath() {
  // Packaged: helper ships via extraResources next to the app (not in asar).
  if (electron && electron.app && electron.app.isPackaged) return path.join(process.resourcesPath, 'EchoAuraHelper.exe');
  return path.join(__dirname, '..', '..', 'native', 'windows', 'EchoAuraHelper.exe');
}
function getWindowsHelper() {
  if (!windowsHelper) windowsHelper = new WindowsHelperClient(helperPath());
  return windowsHelper;
}

function run(cmd, args) {
  return new Promise((resolve, reject) => execFile(cmd, args, { timeout: 15000 }, (err, stdout, stderr) =>
    err ? reject(new Error(stderr || err.message)) : resolve(stdout)));
}
async function listDevices() {
  if (process.platform === 'linux') {
    const out = await run('pactl', ['list', 'sinks']);
    return backends.parsePactlSinks(out).map(d => store ? store.recallDevice(d) : d);
  }
  if (process.platform === 'win32') {
    const out = await run(helperPath(), backends.windowsHelperArgs('list-devices'));
    return backends.parseWindowsDevices(out);
  }
  const out = await run('system_profiler', ['SPAudioDataType']);
  return backends.macosParseDevices(out);
}
async function listApps() {
  if (process.platform === 'linux') return backends.parsePactlSinkInputs(await run('pactl', ['list', 'sink-inputs']));
  if (process.platform === 'win32') {
    return JSON.parse(await run(helperPath(), backends.windowsHelperArgs('list-apps'))).apps || [];
  }
  return [];
}
async function applyLinuxBroadcast() {
  const cmd = backends.linuxCombineCommand(engine.devices);
  if (!cmd) return { mode: 'single-device' };
  const out = await run(cmd[0], cmd.slice(1));
  combineModuleIndex = Number(String(out).trim()) || null;
  await run('pactl', ['set-default-sink', 'echoaura_broadcast']).catch(() => {});
  return { mode: 'combine-sink', moduleIndex: combineModuleIndex };
}
async function stopLinuxBroadcast() {
  if (combineModuleIndex != null) await run(...[backends.linuxUnloadCommand(combineModuleIndex)[0], backends.linuxUnloadCommand(combineModuleIndex).slice(1)]).catch(() => {});
  combineModuleIndex = null;
}
function registerIpc(ipcMain) {
  ipcMain.handle('echoaura:list-devices', async () => { const d = await listDevices(); engine.setDevices(d); return engine.devices; });
  ipcMain.handle('echoaura:list-apps', async () => { const a = await listApps(); engine.setApps(a); return engine.apps; });
  ipcMain.handle('echoaura:update-device', async (_e, id, patch) => {
    const d = engine.updateDevice(id, patch); store?.rememberDevice(d);
    if (process.platform === 'linux') {
      await run(...[backends.linuxVolumeCommand(d)[0], backends.linuxVolumeCommand(d).slice(1)]).catch(() => {});
      await run(...[backends.linuxMuteCommand(d)[0], backends.linuxMuteCommand(d).slice(1)]).catch(() => {});
    }
    if (process.platform === 'win32' && engine.running) getWindowsHelper().updateDevice(d);
    return d;
  });
  ipcMain.handle('echoaura:auto-align', () => engine.autoAlign());
  ipcMain.handle('echoaura:start', async () => {
    if (engine.running) return { ...engine.status(), backend: lastBackend, alreadyRunning: true };
    let backend;
    if (process.platform === 'win32') {
      // One stream per physical device; the Windows default group already
      // plays directly and never receives a second copy (double sound).
      const plan = planWindowsBroadcast(engine.devices);
      if (!plan.targets.length && !plan.direct.length) {
        throw new Error('enable at least one connected device');
      }
      let event = { devices: [] };
      if (plan.targets.length) {
        // Real helper first: only report running when WASAPI fan-out started.
        event = await getWindowsHelper().start(engine.devices);
      }
      backend = {
        mode: plan.targets.length ? 'wasapi-loopback-fanout' : 'direct-default-only',
        devices: event.devices,
        captureName: event.captureName || (plan.capture && plan.capture.name) || null,
        virtualCapture: event.virtualCapture != null ? event.virtualCapture : plan.virtualCapture,
        audibleCapture: plan.audibleCapture,
        direct: plan.direct.map(d => d.name),
        skipped: plan.skipped,
      };
    } else if (process.platform === 'linux') {
      backend = await applyLinuxBroadcast();
    } else {
      backend = { mode: backends.platformCapabilities(process.platform).backend };
    }
    engine.start();
    lastBackend = backend;
    return { ...engine.status(), backend };
  });
  ipcMain.handle('echoaura:stop', async () => {
    if (process.platform === 'linux') await stopLinuxBroadcast();
    if (process.platform === 'win32' && windowsHelper) await windowsHelper.stop();
    lastBackend = null;
    return engine.stop();
  });
  ipcMain.handle('echoaura:status', () => ({ ...engine.status(), capabilities: backends.platformCapabilities(process.platform) }));
  ipcMain.handle('echoaura:settings', (_e, patch) => {
    if (patch) for (const [k, v] of Object.entries(patch)) store?.set(k, v);
    return store ? store.data : {};
  });
}
if (electron && electron.app) {
  const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage } = electron;
  // A second EchoAura instance would open a second helper and render a
  // second copy of the mix into the same earbuds. Allow exactly one.
  if (!app.requestSingleInstanceLock()) {
    app.quit();
  } else {
  let mainWindow = null;
  app.on('second-instance', () => {
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); }
  });
  app.whenReady().then(() => {
    store = new JsonStore(path.join(app.getPath('userData'), 'settings.json'));
    registerIpc(ipcMain);
    const win = mainWindow = new BrowserWindow({
      width: 1180, height: 800, minWidth: 860, minHeight: 600, backgroundColor: '#1b1b1f',
      title: 'EchoAura', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
    });
    win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
    try {
      const tray = new Tray(nativeImage.createEmpty());
      tray.setToolTip('EchoAura');
      tray.setContextMenu(Menu.buildFromTemplate([
        { label: 'Open EchoAura', click: () => win.show() },
        { label: 'Stop broadcast', click: async () => { if (windowsHelper) await windowsHelper.stop(); engine.stop(); } },
        { type: 'separator' }, { label: 'Quit', click: () => app.quit() },
      ]));
    } catch { /* tray is optional */ }
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', () => { if (windowsHelper) windowsHelper.dispose(); });
  }
}
module.exports = { engine, listDevices, listApps, registerIpc, helperPath };
