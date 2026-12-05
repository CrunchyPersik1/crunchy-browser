'use strict'

const { app, dialog, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { JsonStore } = require('./store')
const { uid } = require('./history')

function uniquePath(dir, filename) {
  let target = path.join(dir, filename)
  if (!fs.existsSync(target)) return target
  const ext = path.extname(filename)
  const base = path.basename(filename, ext)
  for (let i = 1; i < 500; i++) {
    target = path.join(dir, `${base} (${i})${ext}`)
    if (!fs.existsSync(target)) return target
  }
  return path.join(dir, `${base}-${Date.now()}${ext}`)
}

class Downloads {
  constructor(settings, notify) {
    this.settings = settings
    this.notify = notify
    this.live = new Map() // id -> запись с живым DownloadItem
    this.store = new JsonStore(path.join(app.getPath('userData'), 'downloads.json'), { items: [] })
    if (!Array.isArray(this.store.data.items)) this.store.data.items = []
  }

  attach(session) {
    session.on('will-download', (_event, item, wc) => this.handle(item, wc))
  }

  handle(item, wc) {
    const id = uid()
    const dir = this.settings.get('downloadDir') || app.getPath('downloads')
    const filename = item.getFilename()

    if (!this.settings.get('askWhereToSave')) {
      try {
        fs.mkdirSync(dir, { recursive: true })
        item.setSavePath(uniquePath(dir, filename))
      } catch {
        // оставляем диалог по умолчанию
      }
    }

    const rec = {
      id,
      filename,
      url: item.getURL(),
      path: '',
      total: item.getTotalBytes(),
      received: item.getReceivedBytes(),
      state: 'progressing',
      paused: false,
      canResume: false,
      startedAt: Date.now(),
      finishedAt: 0,
      speed: 0,
      origin: ''
    }
    try {
      rec.origin = new URL(item.getURL()).origin
    } catch {
      rec.origin = ''
    }

    this.live.set(id, { rec, item })
    this._emit()

    let lastBytes = rec.received
    let lastTick = Date.now()

    item.on('updated', (_e, state) => {
      rec.received = item.getReceivedBytes()
      rec.total = item.getTotalBytes() || rec.total
      rec.path = item.getSavePath() || rec.path
      rec.paused = item.isPaused()
      rec.canResume = item.canResume()
      rec.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing'

      const now = Date.now()
      const dt = (now - lastTick) / 1000
      if (dt >= 0.5) {
        rec.speed = Math.max(0, (rec.received - lastBytes) / dt)
        lastBytes = rec.received
        lastTick = now
      }
      this._throttled()
    })

    item.once('done', (_e, state) => {
      rec.received = item.getReceivedBytes()
      rec.path = item.getSavePath() || rec.path
      rec.finishedAt = Date.now()
      rec.paused = false
      rec.state = state // completed | cancelled | interrupted
      this.live.delete(id)
      if (state === 'completed') {
        this.store.data.items.unshift({ ...rec, speed: 0 })
        if (this.store.data.items.length > 200) this.store.data.items.length = 200
        this.store.schedule()
        if (this.settings.get('notifyDownloads', true) && !wc?.isDestroyed?.()) {
          // тихое уведомление в интерфейсе, без системных всплывашек
        }
      }
      this._emit()
    })
  }

  _throttled() {
    const now = Date.now()
    if (this._last && now - this._last < 200) {
      if (this._timer) return
      this._timer = setTimeout(() => {
        this._timer = null
        this._emit()
      }, 200)
      return
    }
    this._last = now
    this._emit()
  }

  _emit() {
    if (typeof this.notify === 'function') this.notify(this.list())
  }

  list() {
    const live = [...this.live.values()].map((v) => ({ ...v.rec }))
    const liveIds = new Set(live.map((l) => l.id))
    const history = this.store.data.items.filter((i) => !liveIds.has(i.id)).slice(0, 100)
    return [...live, ...history]
  }

  action(id, what) {
    const entry = this.live.get(id)
    if (entry) {
      const { item } = entry
      if (what === 'pause' && !item.isPaused()) item.pause()
      if (what === 'resume' && item.isPaused()) item.resume()
      if (what === 'cancel') item.cancel()
      this._emit()
      return true
    }
    const rec = this.store.data.items.find((i) => i.id === id)
    if (rec) {
      if (what === 'open') shell.openPath(rec.path)
      if (what === 'show') shell.showItemInFolder(rec.path)
      if (what === 'remove') {
        this.store.data.items = this.store.data.items.filter((i) => i.id !== id)
        this.store.schedule()
        this._emit()
      }
    }
    return true
  }

  open(id) {
    return this.action(id, 'open')
  }

  showInFolder(id) {
    return this.action(id, 'show')
  }

  cancel(id) {
    return this.action(id, 'cancel')
  }

  pause(id) {
    return this.action(id, 'pause')
  }

  resume(id) {
    return this.action(id, 'resume')
  }

  remove(id) {
    return this.action(id, 'remove')
  }

  clearFinished() {
    this.store.data.items = []
    this.store.schedule()
    this._emit()
    return true
  }

  flush() {
    this.store.flush()
  }
}

module.exports = { Downloads }
