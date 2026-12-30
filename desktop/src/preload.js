'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  list: () => ipcRenderer.invoke('tabs:list'),
  create: (accountId, platform, url) => ipcRenderer.invoke('tabs:create', { accountId, platform, url }),
  close: (id) => ipcRenderer.invoke('tabs:close', id),
  activate: (id) => ipcRenderer.invoke('tabs:activate', id),
  accounts: () => ipcRenderer.invoke('accounts:list'),
  info: () => ipcRenderer.invoke('app:info'),
  newtabOpen: () => ipcRenderer.invoke('newtab:open'),
  onChanged: (cb) => ipcRenderer.on('tabs:changed', (_e, data) => cb(data)),
});
