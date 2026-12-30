'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  list: () => ipcRenderer.invoke('tabs:list'),
  create: (accountId, platform) => ipcRenderer.invoke('tabs:create', { accountId, platform }),
  close: (id) => ipcRenderer.invoke('tabs:close', id),
  activate: (id) => ipcRenderer.invoke('tabs:activate', id),
  accounts: () => ipcRenderer.invoke('accounts:list'),
  info: () => ipcRenderer.invoke('app:info'),
  onChanged: (cb) => ipcRenderer.on('tabs:changed', (_e, data) => cb(data)),
});
