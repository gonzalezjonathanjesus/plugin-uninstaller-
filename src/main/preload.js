'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('env', {
  platform: process.platform,
  material: process.argv.includes('--pu-material=1'),
  accent: (process.argv.find((a) => a.startsWith('--pu-accent=')) || '').split('=')[1] || '',
  onAccent: (cb) => ipcRenderer.on('accent', (_e, hex) => cb(hex)),
  onMenu: (cb) => ipcRenderer.on('menu', (_e, msg) => cb(msg)),
  themeChanged: (theme) => ipcRenderer.send('theme-changed', theme),
});

contextBridge.exposeInMainWorld('api', {
  scan: () => ipcRenderer.invoke('scan'),
  related: (groupId) => ipcRenderer.invoke('related', groupId),
  remove: (paths, pkgIds) => ipcRenderer.invoke('remove', { paths, pkgIds }),
  reveal: (p) => ipcRenderer.invoke('reveal', p),
  runUninstaller: (id) => ipcRenderer.invoke('runUninstaller', id),
  confirm: (message, detail) => ipcRenderer.invoke('confirm', { message, detail }),
  onPasswordRequest: (cb) => ipcRenderer.on('password:request', (_e, req) => cb(req)),
  respondPassword: (id, password) => ipcRenderer.send('password:response', { id, password }),
});
