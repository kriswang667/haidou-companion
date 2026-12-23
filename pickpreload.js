'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pk', {
  onData: (cb) => { ipcRenderer.on('pick:data', (_e, d) => cb(d)); },
});
