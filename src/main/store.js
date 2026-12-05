'use strict'

const fs = require('node:fs')
const path = require('node:path')

/**
 * Маленькое JSON-хранилище с атомарной записью.
 * Намеренно без нативных модулей: сборка под Electron не требует пересборки.
 */
class JsonStore {
  constructor(file, defaults = {}) {
    this.file = file
    this.defaults = defaults
    this.data = { ...defaults }
    this._timer = null
    this._dirty = false
    this.load()
  }

  load() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8')
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') {
        this.data = Array.isArray(this.defaults) ? parsed : { ...this.defaults, ...parsed }
      }
    } catch {
      // первый запуск или битый файл — работаем на дефолтах
    }
    return this.data
  }

  get(key, fallback) {
    const v = this.data[key]
    if (v === undefined || v === null) {
      return fallback !== undefined ? fallback : this.defaults[key]
    }
    return v
  }

  set(key, value) {
    this.data[key] = value
    this.schedule()
    return value
  }

  patch(obj) {
    Object.assign(this.data, obj)
    this.schedule()
    return this.data
  }

  schedule() {
    this._dirty = true
    if (this._timer) clearTimeout(this._timer)
    this._timer = setTimeout(() => this.flush(), 300)
  }

  flush() {
    if (this._timer) {
      clearTimeout(this._timer)
      this._timer = null
    }
    if (!this._dirty) return
    this._dirty = false
    try {
      const dir = path.dirname(this.file)
      fs.mkdirSync(dir, { recursive: true })
      const tmp = `${this.file}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8')
      fs.renameSync(tmp, this.file)
    } catch (err) {
      console.error('[store] не смог записать', this.file, err.message)
    }
  }
}

module.exports = { JsonStore }
