'use strict'

const { BrowserWindow } = require('electron')
const path = require('node:path')
const { PRELOAD_DIR, RENDERER_DIR } = require('./config')

/**
 * Выпадающий список подсказок адресной строки.
 * Отдельное окно, потому что WebContentsView страницы всегда рисуется
 * поверх HTML хром-панели — обычный div под ним не видно.
 */
class Omnibox {
  constructor(app) {
    this.app = app
    this.win = null
    this.owner = null
    this.items = []
    this.visible = false
  }

  ensure(owner) {
    if (this.win && !this.win.isDestroyed()) {
      if (this.owner !== owner) {
        try {
          this.win.setParentWindow(owner.win)
        } catch {}
        this.owner = owner
      }
      return this.win
    }
    this.owner = owner
    this.win = new BrowserWindow({
      width: 640,
      height: 320,
      parent: owner.win,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      show: false,
      hasShadow: false,
      webPreferences: {
        preload: path.join(PRELOAD_DIR, 'popup.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false
      }
    })
    this.win.loadFile(path.join(RENDERER_DIR, 'popup.html'))
    this.win.webContents.on('did-finish-load', () => {
      this.win.webContents.send('omni:theme', this.app.settings.get('theme'))
    })
    return this.win
  }

  async show(owner, rect, items, query) {
    const win = this.ensure(owner)
    this.items = items
    const rowHeight = 38
    const height = Math.min(420, Math.max(52, items.length * rowHeight + 14))
    const width = Math.max(360, Math.round(rect.width))

    let x = rect.x
    let y = rect.y + rect.height + 6
    const cb = owner.win.getContentBounds()
    const screenH = cb.y + cb.height
    if (y + height > screenH - 8) {
      y = Math.max(8, rect.y - height - 6)
    }
    const bounds = {
      x: Math.round(cb.x + x),
      y: Math.round(cb.y + y),
      width,
      height
    }
    try {
      win.setBounds(bounds)
    } catch {}

    if (!win.webContents.isLoading()) {
      win.webContents.send('omni:data', { items, query, theme: this.app.settings.get('theme') })
    } else {
      win.webContents.once('did-finish-load', () => {
        win.webContents.send('omni:data', { items, query, theme: this.app.settings.get('theme') })
      })
    }
    if (!win.isVisible()) win.showInactive()
    this.visible = true
    return true
  }

  highlight(index) {
    if (this.win && !this.win.isDestroyed() && this.visible) {
      this.win.webContents.send('omni:highlight', index)
    }
  }

  hide() {
    this.visible = false
    if (this.win && !this.win.isDestroyed()) {
      this.win.hide()
    }
  }

  reposition(owner, rect) {
    if (!this.visible || !this.win || this.win.isDestroyed()) return
    const cb = owner.win.getContentBounds()
    const b = this.win.getBounds()
    try {
      this.win.setBounds({
        x: Math.round(cb.x + rect.x),
        y: Math.round(cb.y + rect.y + rect.height + 6),
        width: Math.max(360, Math.round(rect.width)),
        height: b.height
      })
    } catch {}
  }
}

module.exports = { Omnibox }
