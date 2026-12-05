'use strict'

const { app } = require('electron')
const path = require('node:path')
const { JsonStore } = require('./store')
const { DEFAULT_SETTINGS, ENGINES } = require('./config')

class Settings {
  constructor() {
    const file = path.join(app.getPath('userData'), 'settings.json')
    this.store = new JsonStore(file, DEFAULT_SETTINGS)
    if (!this.store.get('downloadDir')) {
      this.store.set('downloadDir', app.getPath('downloads'))
      this.store.flush()
    }
  }

  get all() {
    return { ...this.store.data }
  }

  get(key) {
    return this.store.get(key)
  }

  set(key, value) {
    this.store.set(key, value)
    return this.all
  }

  patch(obj) {
    this.store.patch(obj)
    return this.all
  }

  get engine() {
    return ENGINES[this.get('engine')] || ENGINES.google
  }

  flush() {
    this.store.flush()
  }
}

module.exports = { Settings }
