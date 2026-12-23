'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hd', {
  getInit: () => ipcRenderer.invoke('hd:init'),
  onState: (cb) => {
    const fn = (_e, s) => cb(s);
    ipcRenderer.on('hd:state', fn);
    return () => ipcRenderer.removeListener('hd:state', fn);
  },
  onMode: (cb) => {
    const fn = (_e, m) => cb(m);
    ipcRenderer.on('hd:mode', fn);
    return () => ipcRenderer.removeListener('hd:mode', fn);
  },
  onCaptured: (cb) => {
    const fn = (_e, info) => cb(info);
    ipcRenderer.on('hd:captured', fn);
    return () => ipcRenderer.removeListener('hd:captured', fn);
  },
  onAugmentDetect: (cb) => {
    const fn = (_e, d) => cb(d);
    ipcRenderer.on('hd:augment-detect', fn);
    return () => ipcRenderer.removeListener('hd:augment-detect', fn);
  },
  onAugmentEnd: (cb) => {
    const fn = () => cb();
    ipcRenderer.on('hd:augment-end', fn);
    return () => ipcRenderer.removeListener('hd:augment-end', fn);
  },
  onWinModeWarn: (cb) => {
    const fn = (_e, d) => cb(d);
    ipcRenderer.on('hd:winmode-warn', fn);
    return () => ipcRenderer.removeListener('hd:winmode-warn', fn);
  },
  relaunchAdmin: () => ipcRenderer.invoke('hd:relaunch-admin'),
  showPickBadges: (payload) => ipcRenderer.send('hd:pick-badges', payload),
  hidePickBadges: () => ipcRenderer.send('hd:pick-badges-hide'),
  setHudData: (model) => ipcRenderer.send('hd:hud-data', model),
  onPanelVisible: (cb) => {
    const fn = (_e, v) => cb(v);
    ipcRenderer.on('hd:panel-visible', fn);
    return () => ipcRenderer.removeListener('hd:panel-visible', fn);
  },
  onPickIndex: (cb) => {
    const fn = (_e, i) => cb(i);
    ipcRenderer.on('hd:pick-index', fn);
    return () => ipcRenderer.removeListener('hd:pick-index', fn);
  },
  setInteractive: (v) => ipcRenderer.send('hd:set-interactive', !!v),
  hide: () => ipcRenderer.send('hd:hide'),
  quit: () => ipcRenderer.send('hd:quit'),
});
