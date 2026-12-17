'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('echoAura', {
  listDevices: () => ipcRenderer.invoke('echoaura:list-devices'),
  listApps: () => ipcRenderer.invoke('echoaura:list-apps'),
  updateDevice: (id, patch) => ipcRenderer.invoke('echoaura:update-device', id, patch),
  autoAlign: () => ipcRenderer.invoke('echoaura:auto-align'),
  start: () => ipcRenderer.invoke('echoaura:start'),
  stop: () => ipcRenderer.invoke('echoaura:stop'),
  status: () => ipcRenderer.invoke('echoaura:status'),
  settings: patch => ipcRenderer.invoke('echoaura:settings', patch),
});
