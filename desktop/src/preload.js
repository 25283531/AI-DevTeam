'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  list: () => ipcRenderer.invoke('tabs:list'),
  create: (accountId, platform, url, role) => ipcRenderer.invoke('tabs:create', { accountId, platform, url, role }),
  close: (id) => ipcRenderer.invoke('tabs:close', id),
  activate: (id) => ipcRenderer.invoke('tabs:activate', id),
  reload: (id) => ipcRenderer.invoke('tabs:reload', id),
  probe: (id) => ipcRenderer.invoke('tabs:probe', id),
  setLayout: (bounds) => ipcRenderer.send('layout:update', bounds),
  accounts: () => ipcRenderer.invoke('accounts:list'),
  info: () => ipcRenderer.invoke('app:info'),
  newtabOpen: (platform) => ipcRenderer.invoke('newtab:open', platform),
  onChanged: (cb) => ipcRenderer.on('tabs:changed', (_event, data) => cb(data)),
});
