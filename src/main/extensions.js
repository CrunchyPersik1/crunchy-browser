'use strict'

const { app, dialog, net } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const AdmZip = require('adm-zip')
const { ElectronChromeExtensions } = require('electron-chrome-extensions')

const CRX_MAGIC = 'Cr24'

function mimeFor(file) {
  const ext = path.extname(file).toLowerCase()
  if (ext === '.png') return 'image/png'
  if (ext === '.svg') return 'image/svg+xml'
  if (ext === '.gif') return 'image/gif'
  if (ext === '.webp') return 'image/webp'
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  return 'image/png'
}

class Extensions {
  constructor({ session, hooks, onChanged }) {
    this.session = session
    this.onChanged = onChanged
    this.dir = path.join(app.getPath('userData'), 'extensions')
    fs.mkdirSync(this.dir, { recursive: true })
    this.iconCache = new Map()
    this.disabledFile = path.join(app.getPath('userData'), 'extensions-disabled.json')
    this.disabled = this._readDisabled()

    this.ecx = new ElectronChromeExtensions({
      session,
      license: 'GPL-3.0',
      createTab: hooks.createTab,
      selectTab: hooks.selectTab,
      removeTab: hooks.removeTab,
      createWindow: hooks.createWindow,
      removeWindow: hooks.removeWindow,
      requestPermissions: hooks.requestPermissions
    })

    this.session.extensions.on('extension-loaded', () => this._changed())
    this.session.extensions.on('extension-unloaded', () => this._changed())
  }

  _readDisabled() {
    try {
      const list = JSON.parse(fs.readFileSync(this.disabledFile, 'utf8'))
      return Array.isArray(list) ? list : []
    } catch {
      return []
    }
  }

  _writeDisabled() {
    try {
      fs.writeFileSync(this.disabledFile, JSON.stringify(this.disabled, null, 2), 'utf8')
    } catch {}
  }

  _changed() {
    this.iconCache.clear()
    if (typeof this.onChanged === 'function') this.onChanged(this.list())
  }

  /** Загрузить все расширения из папки профиля (Electron сам их не помнит). */
  async restore() {
    let dirs = []
    try {
      dirs = fs
        .readdirSync(this.dir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => path.join(this.dir, d.name))
    } catch {
      return
    }
    for (const dir of dirs) {
      if (!fs.existsSync(path.join(dir, 'manifest.json'))) continue
      if (this.disabled.some((d) => d.path === dir)) continue
      try {
        await this.session.extensions.loadExtension(dir, { allowFileAccess: true })
      } catch (err) {
        console.error('[ext] не удалось загрузить', path.basename(dir), err.message)
      }
    }
    this._changed()
  }

  iconFor(ext) {
    if (this.iconCache.has(ext.id)) return this.iconCache.get(ext.id)
    let result = null
    try {
      const manifest = ext.manifest || {}
      const action = manifest.action || manifest.browser_action || {}
      const candidates = []
      const push = (icons) => {
        if (!icons) return
        if (typeof icons === 'string') candidates.push(icons)
        else if (typeof icons === 'object') {
          for (const [size, p] of Object.entries(icons)) candidates.push({ size: Number(size) || 0, p })
        }
      }
      push(action.default_icon)
      push(manifest.icons)
      const files = candidates
        .map((c) => (typeof c === 'string' ? { size: 0, p: c } : c))
        .sort((a, b) => (b.size || 0) - (a.size || 0))
      for (const c of files) {
        const file = path.join(ext.path, c.p)
        if (fs.existsSync(file)) {
          const buf = fs.readFileSync(file)
          if (buf.length < 300 * 1024) {
            result = `data:${mimeFor(file)};base64,${buf.toString('base64')}`
            break
          }
        }
      }
    } catch {}
    this.iconCache.set(ext.id, result)
    return result
  }

  list() {
    let exts = []
    try {
      exts = this.session.extensions.getAllExtensions()
    } catch {
      exts = []
    }
    return exts.map((e) => {
      const manifest = e.manifest || {}
      const action = manifest.action || manifest.browser_action || null
      return {
        id: e.id,
        name: e.name || manifest.name || e.id,
        version: manifest.version || '',
        description: manifest.description || '',
        icon: this.iconFor(e),
        path: e.path,
        hasAction: !!action,
        hasPopup: !!(action && action.default_popup),
        popup: action && action.default_popup ? action.default_popup : null,
        optionsPage: manifest.options_page || (manifest.options_ui && manifest.options_ui.page) || null,
        homepage: manifest.homepage_url || '',
        manifestVersion: manifest.manifest_version || 2
      }
    })
  }

  async loadPath(dir) {
    const manifestFile = path.join(dir, 'manifest.json')
    if (!fs.existsSync(manifestFile)) throw new Error('В папке нет manifest.json')
    const ext = await this.session.extensions.loadExtension(dir, { allowFileAccess: true })
    const idx = this.disabled.findIndex((d) => d.path === dir)
    if (idx >= 0) {
      this.disabled.splice(idx, 1)
      this._writeDisabled()
    }
    this._changed()
    return { id: ext.id, name: ext.name }
  }

  async installFromFolder() {
    const res = await dialog.showOpenDialog({
      title: 'Выберите папку с расширением (распакованное)',
      properties: ['openDirectory']
    })
    if (res.canceled || !res.filePaths[0]) return { ok: false, canceled: true }
    const src = res.filePaths[0]
    try {
      // копируем в профиль, иначе расширение пропадёт после перезапуска
      let target = src
      if (!path.resolve(src).startsWith(path.resolve(this.dir))) {
        target = path.join(this.dir, path.basename(src))
        fs.rmSync(target, { recursive: true, force: true })
        fs.cpSync(src, target, { recursive: true })
      }
      const info = await this.loadPath(target)
      return { ok: true, ...info }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  }

  async installFromCrx() {
    const res = await dialog.showOpenDialog({
      title: 'Выберите файл расширения',
      properties: ['openFile'],
      filters: [{ name: 'Расширения Chrome', extensions: ['crx', 'zip'] }]
    })
    if (res.canceled || !res.filePaths[0]) return { ok: false, canceled: true }
    try {
      const info = await this.installCrxFile(res.filePaths[0])
      return { ok: true, ...info }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  }

  async installCrxFile(file) {
    const buf = fs.readFileSync(file)
    const id = path.basename(file).replace(/\.(crx|zip)$/i, '')
    const dest = path.join(this.dir, id)
    this._unpack(buf, dest)
    return this.loadPath(dest)
  }

  _unpack(buf, dest) {
    let zipBuf = buf
    // 'Cr24' в начале файла — это CRX, а не zip
    if (buf.length > 16 && buf.toString('latin1', 0, 4) === CRX_MAGIC) {
      const version = buf.readUInt32LE(4)
      if (version === 3) {
        const headerSize = buf.readUInt32LE(8)
        zipBuf = buf.subarray(12 + headerSize)
      } else if (version === 2) {
        const pkLen = buf.readUInt32LE(8)
        const sigLen = buf.readUInt32LE(12)
        zipBuf = buf.subarray(16 + pkLen + sigLen)
      } else {
        throw new Error(`Неизвестная версия CRX: ${version}`)
      }
    }
    if (zipBuf.length < 22 || zipBuf[0] !== 0x50 || zipBuf[1] !== 0x4b) {
      throw new Error('Файл не похож на расширение (ожидался zip внутри CRX)')
    }
    fs.rmSync(dest, { recursive: true, force: true })
    fs.mkdirSync(dest, { recursive: true })
    const zip = new AdmZip(zipBuf)
    zip.extractAllTo(dest, true)
    if (!fs.existsSync(path.join(dest, 'manifest.json'))) {
      throw new Error('В архиве нет manifest.json')
    }
  }

  async installById(rawId) {
    const id = String(rawId || '').trim()
    if (!/^[a-p]{32}$/.test(id)) {
      return { ok: false, error: 'ID расширения — 32 символа из букв a–p' }
    }
    const url =
      'https://clients2.google.com/service/update2/crx?response=redirect&prodversion=132.0.0.0&acceptformat=crx2,crx3&x=id%3D' +
      id +
      '%26installsource%3Dondemand%26uc'
    try {
      const res = await net.fetch(url, { redirect: 'follow' })
      if (res.status === 204) {
        throw new Error('Магазин не отдал файл: проверьте ID — расширение удалено или недоступно')
      }
      if (!res.ok) throw new Error(`Chrome Web Store ответил ${res.status}`)
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length < 1000) {
        throw new Error('Магазин вернул пустой файл — скорее всего, неверный ID')
      }
      const dest = path.join(this.dir, id)
      this._unpack(buf, dest)
      const info = await this.loadPath(dest)
      return { ok: true, ...info }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  }

  async remove(id) {
    const ext = this.session.extensions.getExtension(id)
    const extPath = ext ? ext.path : path.join(this.dir, id)
    try {
      this.session.extensions.removeExtension(id)
    } catch {}
    try {
      if (extPath && extPath.startsWith(this.dir)) fs.rmSync(extPath, { recursive: true, force: true })
    } catch {}
    this._changed()
    return { ok: true }
  }

  async setEnabled(id, enabled) {
    if (enabled) {
      const rec = this.disabled.find((d) => d.id === id)
      if (!rec) return { ok: true }
      try {
        await this.loadPath(rec.path)
        return { ok: true }
      } catch (err) {
        return { ok: false, error: err.message }
      }
    }
    const ext = this.session.extensions.getExtension(id)
    if (!ext) return { ok: true }
    this.disabled = this.disabled.filter((d) => d.id !== id)
    this.disabled.push({ id, path: ext.path, name: ext.name })
    this._writeDisabled()
    try {
      this.session.extensions.removeExtension(id)
    } catch {}
    this._changed()
    return { ok: true }
  }

  disabledList() {
    return this.disabled.slice()
  }

  async restoreDisabled() {
    // отключённые расширения не грузим, но помним — показываем в списке
    return this.disabled
  }
}

module.exports = { Extensions }
