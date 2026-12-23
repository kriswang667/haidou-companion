'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hud', {
  onData: (cb) => { ipcRenderer.on('hud:data', (_e, d) => cb(d)); },
  setHeight: (h) => ipcRenderer.send('hd:hud-size', h),
});
