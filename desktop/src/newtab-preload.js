'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('nt', {
  platforms: () => ipcRenderer.invoke('newtab:platforms'),
  create: (payload) => ipcRenderer.invoke('newtab:create', payload),
  cancel: () => ipcRenderer.invoke('newtab:cancel'),
});
