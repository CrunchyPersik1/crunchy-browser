'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('omni', {
  onData: (cb) => ipcRenderer.on('omni:data', (_e, data) => cb(data)),
  onHighlight: (cb) => ipcRenderer.on('omni:highlight', (_e, index) => cb(index)),
  onTheme: (cb) => ipcRenderer.on('omni:theme', (_e, theme) => cb(theme)),
  pick: (index) => ipcRenderer.send('omni:pick', index),
  hide: () => ipcRenderer.send('omni:hide')
})
