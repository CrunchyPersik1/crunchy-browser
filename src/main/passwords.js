'use strict'

const { app, safeStorage } = require('electron')
const path = require('node:path')
const { JsonStore } = require('./store')
const { uid } = require('./history')

/**
 * Пароли шифруются ключом Windows (DPAPI) через safeStorage.
 * На диск попадает только base64 шифротекста — привязан к учётке Windows.
 */
class Passwords {
  constructor() {
    const file = path.join(app.getPath('userData'), 'passwords.json')
    this.store = new JsonStore(file, { entries: [] })
    if (!Array.isArray(this.store.data.entries)) this.store.data.entries = []
  }

  get available() {
    try {
      return safeStorage.isEncryptionAvailable()
    } catch {
      return false
    }
  }

  get entries() {
    return this.store.data.entries
  }

  _encrypt(value) {
    if (this.available) {
      return { v: safeStorage.encryptString(value).toString('base64'), enc: true }
    }
    return { v: Buffer.from(value, 'utf8').toString('base64'), enc: false }
  }

  _decrypt(entry) {
    try {
      const buf = Buffer.from(entry.password, 'base64')
      if (entry.enc) return safeStorage.decryptString(buf)
      return buf.toString('utf8')
    } catch {
      return ''
    }
  }

  find(origin, username) {
    return this.entries.find(
      (e) => e.origin === origin && (username === undefined || e.username === username)
    )
  }

  /** Сохранить или обновить пароль. Возвращает 'added' | 'updated' | 'same' */
  save(origin, username, password) {
    if (!origin || !password) return 'same'
    const existing = this.find(origin, username || '')
    if (existing) {
      if (this._decrypt(existing) === password) return 'same'
      const enc = this._encrypt(password)
      existing.password = enc.v
      existing.enc = enc.enc
      existing.ts = Date.now()
      this.store.schedule()
      return 'updated'
    }
    const enc = this._encrypt(password)
    this.entries.unshift({
      id: uid(),
      origin,
      username: username || '',
      password: enc.v,
      enc: enc.enc,
      ts: Date.now()
    })
    this.store.schedule()
    return 'added'
  }

  list() {
    return this.entries.map((e) => ({
      id: e.id,
      origin: e.origin,
      username: e.username,
      ts: e.ts,
      encrypted: !!e.enc
    }))
  }

  /** Пароли для автозаполнения конкретного сайта */
  forOrigin(origin) {
    return this.entries
      .filter((e) => e.origin === origin)
      .map((e) => ({ id: e.id, username: e.username, password: this._decrypt(e) }))
      .filter((e) => e.password)
  }

  reveal(id) {
    const e = this.entries.find((x) => x.id === id)
    return e ? this._decrypt(e) : ''
  }

  remove(id) {
    const i = this.entries.findIndex((e) => e.id === id)
    if (i >= 0) this.entries.splice(i, 1)
    this.store.schedule()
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

module.exports = { Passwords }
