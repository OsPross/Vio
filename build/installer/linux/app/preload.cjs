'use strict';
// Narrow bridge for the installer window: no Node, only these calls.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vio', {
  state: () => ipcRenderer.invoke('state'),
  latest: () => ipcRenderer.invoke('latest'),
  news: (version) => ipcRenderer.invoke('news', version),
  running: (dir, anywhere) => ipcRenderer.invoke('running', dir, Boolean(anywhere)),
  pickDir: (current) => ipcRenderer.invoke('pick-dir', current),
  install: (opts) => ipcRenderer.invoke('install', opts),
  uninstall: (opts) => ipcRenderer.invoke('uninstall', opts),
  launch: () => ipcRenderer.invoke('launch'),
  window: (action) => ipcRenderer.invoke('window', action),
  onProgress: (fn) => ipcRenderer.on('progress', (_e, ev) => fn(ev)),
});
