'use strict'

const { contextBridge, ipcRenderer } = require('electron')

// Клиент browser action: даёт window.browserAction.activate() для попапов расширений
try {
  const { injectBrowserAction } = require('electron-chrome-extensions/browser-action')
  injectBrowserAction()
} catch (err) {
  console.error('browser-action недоступен:', err && err.message)
}

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args)
const listen = (channel, cb) => {
  const handler = (_event, payload) => cb(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api = {
  platform: process.platform,
  on: listen,

  state: {
    request: () => invoke('state:request'),
    theme: () => invoke('state:theme')
  },

  tabs: {
    create: (url, opts) => invoke('tabs:new', url, opts),
    close: (id) => invoke('tabs:close', id),
    activate: (id) => invoke('tabs:activate', id),
    move: (id, index) => invoke('tabs:move', id, index),
    tearOff: (id, x, y) => invoke('tabs:tear-off', id, x, y),
    menu: (id, point) => invoke('tabs:menu', id, point)
  },

  nav: {
    go: (input) => invoke('nav:go', input),
    back: () => invoke('nav:back'),
    forward: () => invoke('nav:forward'),
    reload: () => invoke('nav:reload'),
    stop: () => invoke('nav:stop'),
    home: () => invoke('nav:home')
  },

  ui: {
    chromeExtra: (px) => invoke('ui:chrome-extra', px),
    focusPage: () => invoke('ui:focus-page'),
    focusChrome: () => invoke('ui:focus-chrome'),
    menu: (point) => invoke('ui:menu', point)
  },

  window: {
    minimize: () => invoke('window:minimize'),
    maximize: () => invoke('window:maximize'),
    close: () => invoke('window:close')
  },

  omni: {
    query: (text, rect) => invoke('omni:query', text, rect),
    highlight: (index) => invoke('omni:highlight', index),
    commit: (payload) => invoke('omni:commit', payload),
    hide: () => invoke('omni:hide'),
    reposition: (rect) => invoke('omni:reposition', rect)
  },

  find: {
    start: (text, forward) => invoke('find:start', text, forward),
    next: (text, forward) => invoke('find:next', text, forward),
    stop: () => invoke('find:stop')
  },

  settings: {
    all: () => invoke('settings:all'),
    set: (key, value) => invoke('settings:set', key, value)
  },

  proxy: {
    test: () => invoke('proxy:test'),
    state: () => invoke('proxy:state'),
    info: () => invoke('net:info')
  },

  importData: {
    yandex: () => invoke('import:yandex'),
    passwordsCsv: () => invoke('import:passwords-csv')
  },

  defaultBrowser: {
    status: () => invoke('default:status'),
    make: () => invoke('default:make')
  },

  history: {
    list: (q) => invoke('history:list', q),
    remove: (id) => invoke('history:remove', id),
    clear: () => invoke('history:clear')
  },

  bookmarks: {
    list: () => invoke('bookmarks:list'),
    toggle: (payload) => invoke('bookmarks:toggle', payload),
    remove: (id) => invoke('bookmarks:remove', id)
  },

  downloads: {
    list: () => invoke('downloads:list'),
    action: (id, what) => invoke('downloads:action', id, what),
    clear: () => invoke('downloads:clear'),
    openFolder: () => invoke('downloads:open-folder'),
    chooseFolder: () => invoke('downloads:choose-folder')
  },

  passwords: {
    list: () => invoke('passwords:list'),
    remove: (id) => invoke('passwords:remove', id),
    reveal: (id) => invoke('passwords:reveal', id),
    clear: () => invoke('passwords:clear'),
    available: () => invoke('passwords:available'),
    resolve: (id, save) => invoke('pw:resolve', id, save)
  },

  extensions: {
    list: () => invoke('extensions:list'),
    installFolder: () => invoke('extensions:install-folder'),
    installCrx: () => invoke('extensions:install-crx'),
    installById: (id) => invoke('extensions:install-id', id),
    remove: (id) => invoke('extensions:remove', id),
    setEnabled: (id, enabled) => invoke('extensions:set-enabled', id, enabled),
    open: (id, page) => invoke('extensions:open', id, page),
    reveal: (id) => invoke('extensions:reveal', id)
  },

  app: {
    info: () => invoke('app:info'),
    openPage: (name) => invoke('app:open-page', name),
    openProfile: () => invoke('app:open-profile'),
    openExternal: (url) => invoke('app:open-external', url)
  },

  data: {
    clearCache: () => invoke('data:clear-cache'),
    clearCookies: () => invoke('data:clear-cookies'),
    clearAll: () => invoke('data:clear-all')
  }
}

contextBridge.exposeInMainWorld('crunchy', api)
