'use strict'

const { app } = require('electron')
const path = require('node:path')
const { JsonStore } = require('./store')

const MAX_ENTRIES = 5000

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
}

class History {
  constructor() {
    const file = path.join(app.getPath('userData'), 'history.json')
    this.store = new JsonStore(file, { entries: [] })
    if (!Array.isArray(this.store.data.entries)) this.store.data.entries = []
  }

  get entries() {
    return this.store.data.entries
  }

  add(url, title) {
    if (!url || url.startsWith('crunchy://')) return null
    const now = Date.now()
    const last = this.entries[0]
    // схлопываем повторные заходы на ту же страницу в течение получаса
    if (last && last.url === url && now - last.ts < 30 * 60 * 1000) {
      last.ts = now
      last.visits = (last.visits || 1) + 1
      if (title) last.title = title
      this.store.schedule()
      return last
    }
    const entry = { id: uid(), url, title: title || url, ts: now, visits: 1 }
    this.entries.unshift(entry)
    if (this.entries.length > MAX_ENTRIES) this.entries.length = MAX_ENTRIES
    this.store.schedule()
    return entry
  }

  /** Массовый импорт (из другого браузера): сохраняем исходные даты. */
  importEntries(items) {
    if (!Array.isArray(items) || !items.length) return 0
    const seen = new Set(this.entries.map((e) => e.url))
    let added = 0
    for (const item of items) {
      const url = String(item.url || '')
      if (!url || url.startsWith('crunchy://') || seen.has(url)) continue
      seen.add(url)
      this.entries.push({
        id: uid(),
        url,
        title: item.title || url,
        ts: item.ts || Date.now(),
        visits: item.visits || 1
      })
      added++
    }
    if (added) {
      this.entries.sort((a, b) => b.ts - a.ts)
      if (this.entries.length > MAX_ENTRIES) this.entries.length = MAX_ENTRIES
      this.store.schedule()
    }
    return added
  }

  updateTitle(url, title) {
    if (!url || !title) return
    const entry = this.entries.find((e) => e.url === url)
    if (entry) {
      entry.title = title
      this.store.schedule()
    }
  }

  list(query = '', limit = 300) {
    const q = String(query || '').trim().toLowerCase()
    const src = q
      ? this.entries.filter(
          (e) => e.url.toLowerCase().includes(q) || (e.title || '').toLowerCase().includes(q)
        )
      : this.entries
    return src.slice(0, limit)
  }

  search(query, limit = 6) {
    const q = String(query || '').trim().toLowerCase()
    if (!q) return []
    const out = []
    for (const e of this.entries) {
      const url = e.url.toLowerCase()
      const title = (e.title || '').toLowerCase()
      if (url.includes(q) || title.includes(q)) {
        out.push(e)
        if (out.length >= limit) break
      }
    }
    return out
  }

  remove(id) {
    const i = this.entries.findIndex((e) => e.id === id)
    if (i >= 0) {
      this.entries.splice(i, 1)
      this.store.schedule()
    }
    return true
  }

  clear() {
    this.entries.length = 0
    this.store.schedule()
    this.store.flush()
  }

  flush() {
    this.store.flush()
  }
}

class Bookmarks {
  constructor() {
    const file = path.join(app.getPath('userData'), 'bookmarks.json')
    this.store = new JsonStore(file, { items: [] })
    if (!Array.isArray(this.store.data.items)) this.store.data.items = []
  }

  get items() {
    return this.store.data.items
  }

  has(url) {
    return this.items.some((b) => b.url === url)
  }

  add({ url, title, favicon }) {
    if (!url) return null
    const existing = this.items.find((b) => b.url === url)
    if (existing) return existing
    const item = { id: uid(), url, title: title || url, favicon: favicon || null, ts: Date.now() }
    this.items.unshift(item)
    this.store.schedule()
    return item
  }

  remove(id) {
    const i = this.items.findIndex((b) => b.id === id)
    if (i >= 0) this.items.splice(i, 1)
    this.store.schedule()
    return true
  }

  removeByUrl(url) {
    const i = this.items.findIndex((b) => b.url === url)
    if (i >= 0) this.items.splice(i, 1)
    this.store.schedule()
    return true
  }

  flush() {
    this.store.flush()
  }
}

module.exports = { History, Bookmarks, uid }
