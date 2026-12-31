'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nt', {
  platforms: () => ipcRenderer.invoke('newtab:platforms'),
  accounts: () => ipcRenderer.invoke('accounts:list'),
  initialPlatform: () => ipcRenderer.invoke('newtab:initial-platform'),
  create: (payload) => ipcRenderer.invoke('newtab:create', payload),
  cancel: () => ipcRenderer.invoke('newtab:cancel'),
});
