'use strict'

const {
  app,
  BrowserWindow,
  protocol,
  session,
  net,
  Menu,
  dialog,
  shell,
  nativeTheme
} = require('electron')
const path = require('node:path')
const fs = require('node:fs')

const { Settings } = require('./settings')
const { History, Bookmarks, uid } = require('./history')
const { Passwords } = require('./passwords')
const { Downloads } = require('./downloads')
const { Extensions } = require('./extensions')
const { WindowController, resolveInput } = require('./window-controller')
const { registerIpc } = require('./ipc')
const { buildAppMenu } = require('./menu')
const { attachAdblock } = require('./adblock')
const { Omnibox } = require('./omnibox')
const { ProxyManager } = require('./proxy')
const { decryptSecret } = require('./secret')
const defaultBrowser = require('./default-browser')
const { PARTITION, PAGES_DIR, RENDERER_DIR, PAGES, PRELOAD_DIR } = require('./config')

app.setName('CrunchyBrowser')
app.setPath('userData', path.join(app.getPath('appData'), 'CrunchyBrowser'))
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
app.setAppUserModelId('com.crunchy.browser')

if (process.argv.includes('--verbose')) {
  app.on('web-contents-created', (_event, wc) => {
    wc.on('console-message', (...args) => {
      const d = args[1]
      if (d && typeof d === 'object') console.log('[console]', d.sourceId || '', d.message)
      else console.log('[console]', args[4] || '', args[2])
    })
    wc.on('did-fail-load', (_e, code, desc, url) => console.log('[fail]', code, desc, url))
    wc.on('preload-error', (_e, file, err) => console.log('[preload-error]', file, err.message))
  })
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'crunchy',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
])

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon'
}

class App {
  constructor() {
    this.settings = new Settings()
    this.history = new History()
    this.bookmarks = new Bookmarks()
    this.passwords = new Passwords()
    this.downloads = new Downloads(this.settings, (list) => this.broadcast('downloads:changed', list))
    this.windows = new Set()
    this.tabsByWc = new Map()
    this.focused = null
    this.closedTabs = []
    // ссылка, с которой нас запустили (клик по ссылке в другом приложении)
    this.launchUrl = defaultBrowser.urlFromArgv(process.argv)
    this.pendingPasswords = new Map()
    this.extensions = null
    this.omnibox = new Omnibox(this)
    this._extCache = []
    this._savedSession = undefined
    this._suggest = { q: '', items: [] }
    this.adblockStats = { blocked: 0 }
    this.sessionFile = path.join(app.getPath('userData'), 'session.json')
  }

  get ses() {
    return session.fromPartition(PARTITION)
  }

  async init() {
    await app.whenReady()
    this.userAgent = this.ses
      .getUserAgent()
      .replace(/\sElectron\/[\d.]+/i, '')
      .replace(/\sCrunchyBrowser\/[\d.]+/i, '')
      // настоящий Chrome с версии 110 пишет в UA только мажорную версию
      // (Chrome/156.0.0.0), полная версия выдаёт подделку
      .replace(/Chrome\/[\d.]+/i, (m) => {
        const major = String(process.versions.chrome || '120').split('.')[0]
        return `Chrome/${major}.0.0.0`
      })
    this.ses.setUserAgent(this.userAgent)

    this.configureSession()
    this.registerProtocol()
    this.downloads.attach(this.ses)
    attachAdblock(this.ses, this.settings, this.adblockStats, (headers) => {
      const hints = this.clientHints
      if (!hints) return
      for (const key of Object.keys(headers)) {
        if (key !== key.toLowerCase()) {
          headers[key.toLowerCase()] = headers[key]
          delete headers[key]
        }
      }
      headers['sec-ch-ua'] = hints.brands
      headers['sec-ch-ua-mobile'] = '?0'
      headers['sec-ch-ua-platform'] = `"${hints.platformName}"`
      headers['sec-ch-ua-full-version'] = `"${hints.chromeVersion}"`
      headers['sec-ch-ua-full-version-list'] = hints.brandsFull
    })
    this.proxy = new ProxyManager(this.ses, (state) => {
      if (process.env.CRUNCHY_DEBUG) console.log('[proxy] применено:', this.proxy.describe())
      this.broadcast('proxy:changed', { mode: state.value && state.value.mode })
    })
    await this.proxy.applyFromSettings(this.settings)
    this.registerExtensionPreloads()

    this.extensions = new Extensions({
      session: this.ses,
      hooks: this.extensionHooks(),
      onChanged: (list) => {
        this._extCache = list
        this.broadcastState()
      }
    })
    this._extCache = this.extensions.list()
    // расширения поднимаем до первого окна, иначе контент-скрипты не успеют
    await this.extensions.restore().catch((err) => console.error('extensions restore:', err.message))
    this._extCache = this.extensions.list()

    registerIpc(this)
    Menu.setApplicationMenu(buildAppMenu(this.menuContext()))
    this.applyTheme(this.settings.get('theme'))

    this.createWindow()

    // ссылка из командной строки (клик по ссылке в другом приложении)
    if (this.launchUrl) {
      const c = this.focused
      const url = this.launchUrl
      this.launchUrl = null
      if (c) c.navigate(url)
    }

    // регистрируемся в системе, чтобы браузер был виден в списке приложений
    defaultBrowser.register().catch(() => {})
  }

  /** Открыть внешнюю ссылку в текущем окне (или новом, если окон нет). */
  openExternalUrl(url) {
    if (!url) return
    let c = this.focused || [...this.windows][0]
    if (!c) {
      c = this.createWindow({ restore: false })
    }
    if (c.win.isMinimized()) c.win.restore()
    c.win.focus()
    c.createTab(url, { active: true })
  }

  /** preload с недостающими chrome.* API (chrome.proxy) для расширений */
  registerExtensionPreloads() {
    const file = path.join(PRELOAD_DIR, 'ext-api.js')
    for (const type of ['frame', 'service-worker']) {
      try {
        this.ses.registerPreloadScript({
          id: `crunchy-ext-api-${type}`,
          type,
          filePath: file
        })
      } catch (err) {
        console.error(`[ext-api] preload ${type}:`, err.message)
      }
    }
  }

  configureSession() {
    const ses = this.ses
    try {
      ses.setSpellCheckerLanguages(['ru', 'en-US'])
    } catch {}

    // Google отказывает во входе, если в client hints нет бренда «Google Chrome».
    // Electron эти заголовки вообще не отправляет, поэтому добавляем их сами:
    // UA у нас выглядит как Chrome, и без client hints это выглядит как подделка.
    const chromeVersion = process.versions.chrome || ''
    const chromeMajor = chromeVersion.split('.')[0] || '120'
    const platformName =
      process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux'
    const brands = `"Chromium";v="${chromeMajor}", "Google Chrome";v="${chromeMajor}", "Not?A_Brand";v="99"`
    const brandsFull =
      `"Chromium";v="${chromeVersion}", "Google Chrome";v="${chromeVersion}", ` +
      `"Not?A_Brand";v="99.0.0.0"`
    // сами заголовки ставим в обработчике блокировщика: Electron держит
    // только один onBeforeSendHeaders на сессию
    this.clientHints = { brands, brandsFull, platformName, chromeVersion }

    const autoAllow = new Set([
      'fullscreen',
      'clipboard-sanitized-write',
      'pointerLock',
      'keyboardLock',
      'accessibility-events'
    ])

    ses.setPermissionRequestHandler((wc, permission, callback, details) => {
      if (autoAllow.has(permission)) return callback(true)
      if (permission === 'clipboard-read') return callback(true)
      this.askPermission(permission, details).then(callback).catch(() => callback(false))
    })

    ses.setPermissionCheckHandler((wc, permission) => autoAllow.has(permission))
  }

  async askPermission(permission, details) {
    const names = {
      media: 'камеру и микрофон',
      geolocation: 'геолокацию',
      notifications: 'уведомления',
      midi: 'MIDI-устройства',
      'clipboard-read': 'буфер обмена',
      'display-capture': 'запись экрана'
    }
    const origin = details?.requestingUrl ? new URL(details.requestingUrl).origin : 'Сайт'
    const { response } = await dialog.showMessageBox({
      type: 'question',
      buttons: ['Разрешить', 'Запретить'],
      defaultId: 1,
      cancelId: 1,
      title: 'CrunchyBrowser',
      message: `${origin} запрашивает ${names[permission] || permission}`,
      detail: 'Разрешение можно отозвать, перезагрузив страницу.'
    })
    return response === 0
  }

  registerProtocol() {
    // обработчик нужен в каждой сессии: хром-панель живёт в default,
    // вкладки — в persist:crunchy
    const handler = async (request) => {
      try {
        const url = new URL(request.url)
        const host = url.hostname || 'newtab'
        let file
        if (host === 'assets') {
          const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '')
          file = path.resolve(RENDERER_DIR, rel)
          if (!file.startsWith(path.resolve(RENDERER_DIR))) {
            return new Response('Forbidden', { status: 403 })
          }
        } else {
          const page = PAGES[host] || PAGES.newtab
          file = path.join(PAGES_DIR, page)
        }
        const data = await fs.promises.readFile(file)
        return new Response(data, {
          headers: { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' }
        })
      } catch (err) {
        return new Response(`Не найдено: ${err.message}`, { status: 404 })
      }
    }

    protocol.handle('crunchy', handler)
    try {
      this.ses.protocol.handle('crunchy', handler)
    } catch (err) {
      console.error('protocol in partition:', err.message)
    }
  }

  extensionHooks() {
    const pick = () => this.focused || [...this.windows][0]
    return {
      createTab: async (details) => {
        const c = pick()
        if (!c) throw new Error('нет окна')
        const tab = c.createTab(details.url || 'crunchy://newtab', {
          active: details.active !== false
        })
        return [tab.wc, c.win]
      },
      selectTab: (wc) => {
        const tab = this.tabsByWc.get(wc.id)
        if (tab) tab.controller.activateTab(tab.id)
      },
      removeTab: (wc) => {
        const tab = this.tabsByWc.get(wc.id)
        if (tab) tab.controller.closeTab(tab.id)
      },
      createWindow: async (details) => {
        const c = this.createWindow()
        if (details && details.url) {
          c.activeTab?.loadURL(details.url)
        }
        return c.win
      },
      removeWindow: () => {},
      requestPermissions: async () => true
    }
  }

  menuContext() {
    return {
      controller: () => this.focused || [...this.windows][0] || null,
      newTab: () => {
        const c = this.focused || [...this.windows][0]
        if (!c) return
        c.createTab('crunchy://newtab')
        c.focusChrome()
        c.send('focus-omnibox')
      },
      newWindow: () => this.createWindow(),
      openPage: (name) => this.openPage(name),
      reopenClosedTab: () => this.reopenClosedTab()
    }
  }

  createWindow(options = {}) {
    const controller = new WindowController(this, {
      restore: this.windows.size === 0,
      ...options
    })
    this.windows.add(controller)
    this.focused = controller
    return controller
  }

  onWindowClosed(controller) {
    this.windows.delete(controller)
    if (this.focused === controller) this.focused = [...this.windows][0] || null
    if (this.windows.size === 0 && !this.quitting) app.quit()
  }

  openPage(name) {
    const c = this.focused || [...this.windows][0]
    if (!c) return null
    const tab = c.createTab(`crunchy://${name}`)
    return tab
  }

  reopenClosedTab() {
    const c = this.focused || [...this.windows][0]
    const last = this.closedTabs.pop()
    if (!last || !c) return
    c.createTab(last.url)
  }

  searchUrl(text) {
    return this.settings.engine.search.replace('%s', encodeURIComponent(String(text).trim()))
  }

  registerTab(tab) {
    this.tabsByWc.set(tab.wc.id, tab)
  }

  unregisterTab(tab) {
    this.tabsByWc.delete(tab.wc.id)
    if (tab.url && tab.url.startsWith('http')) {
      this.closedTabs.push({ url: tab.url, title: tab.title })
      if (this.closedTabs.length > 25) this.closedTabs.shift()
    }
  }

  extensionActions() {
    return this._extCache.filter((e) => e.hasAction)
  }

  broadcast(channel, payload) {
    for (const c of this.windows) {
      c.send(channel, payload)
      for (const tab of c.tabs.values()) {
        if (tab.isDestroyed) continue
        if (!tab.url.startsWith('crunchy://')) continue
        try {
          tab.wc.send(channel, payload)
        } catch {}
      }
    }
  }

  broadcastState() {
    for (const c of this.windows) c.pushState()
  }

  applyTheme(theme) {
    nativeTheme.themeSource = theme === 'light' ? 'light' : 'dark'
    for (const c of this.windows) c.applyTheme(theme)
    this.broadcast('theme', theme)
  }

  takeSavedSession() {
    if (this._savedSession !== undefined) return this._savedSession
    try {
      const raw = JSON.parse(fs.readFileSync(this.sessionFile, 'utf8'))
      this._savedSession = raw && Array.isArray(raw.urls) ? raw : null
    } catch {
      this._savedSession = null
    }
    return this._savedSession
  }

  saveSession() {
    try {
      const c = this.focused || [...this.windows][0]
      if (!c || !this.settings.get('restoreSession')) {
        fs.rmSync(this.sessionFile, { force: true })
        return
      }
      const data = c.saveSession()
      if (!data.urls.length) {
        fs.rmSync(this.sessionFile, { force: true })
        return
      }
      fs.writeFileSync(this.sessionFile, JSON.stringify(data), 'utf8')
    } catch {}
  }

  async suggest(rawQuery) {
    const q = String(rawQuery || '').trim()
    if (!q) return []
    const engine = this.settings.engine
    const items = []
    const looksUrl = /^[a-z]+:\/\//i.test(q)

    if (!looksUrl) {
      items.push({
        kind: 'search',
        title: q,
        subtitle: `Поиск в ${engine.name}`,
        url: engine.search.replace('%s', encodeURIComponent(q))
      })

      if (this.settings.get('suggest') && engine.suggest) {
        const suggestions = await this.fetchSuggest(q)
        for (const s of suggestions.slice(0, 5)) {
          items.push({
            kind: 'suggest',
            title: s,
            subtitle: `Поиск в ${engine.name}`,
            url: engine.search.replace('%s', encodeURIComponent(s))
          })
        }
      }

      for (const h of this.history.search(q, 4)) {
        items.push({
          kind: 'history',
          title: h.title || h.url,
          subtitle: h.url,
          url: h.url
        })
      }
    }

    const direct = resolveInput(q, engine)
    if (direct && (looksUrl || /^[\w-]+(\.[\w-]+)+/.test(q)) && direct !== items[0]?.url) {
      items.unshift({ kind: 'url', title: q, subtitle: 'Перейти по адресу', url: direct })
    }

    return items.slice(0, 9)
  }

  async fetchSuggest(q) {
    const engine = this.settings.engine
    if (!engine.suggest) return []
    if (this._suggest.q === q) return this._suggest.items
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 900)
    try {
      const url = engine.suggest.replace('%s', encodeURIComponent(q))
      const res = await net.fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': this.userAgent, Accept: 'application/json' }
      })
      if (!res.ok) return []
      const text = await res.text()
      let parsed
      try {
        parsed = JSON.parse(text)
      } catch {
        return []
      }
      let list = []
      if (Array.isArray(parsed) && Array.isArray(parsed[1])) {
        list = parsed[1].map((x) => (typeof x === 'string' ? x : x.phrase || '')).filter(Boolean)
      } else if (Array.isArray(parsed)) {
        list = parsed.map((x) => (typeof x === 'string' ? x : x.phrase || '')).filter(Boolean)
      }
      this._suggest = { q, items: list }
      return list
    } catch {
      return []
    } finally {
      clearTimeout(timer)
    }
  }

  capturePassword(controller, { origin, username, password }) {
    if (!this.settings.get('savePasswords')) return { action: 'ignore' }
    if (!origin || !password || origin === 'null') return { action: 'ignore' }
    const existing = this.passwords.forOrigin(origin)
    if (existing.some((c) => c.username === (username || '') && c.password === password)) {
      return { action: 'ignore' }
    }
    const id = uid()
    this.pendingPasswords.set(id, { origin, username: username || '', password, ts: Date.now() })
    controller?.send('password:offer', { id, origin, username: username || '' })
    return { action: 'ask' }
  }

  resolvePassword(id, save) {
    const pending = this.pendingPasswords.get(id)
    this.pendingPasswords.delete(id)
    if (!pending || !save) return { ok: true }
    const result = this.passwords.save(pending.origin, pending.username, pending.password)
    this.broadcast('password:saved', { origin: pending.origin, result })
    return { ok: true, result }
  }

  info() {
    return {
      app: app.getVersion(),
      chrome: process.versions.chrome,
      electron: process.versions.electron,
      node: process.versions.node,
      v8: process.versions.v8,
      platform: `${process.platform} ${process.arch}`,
      userData: app.getPath('userData'),
      blocked: this.adblockStats.blocked
    }
  }

  shutdown() {
    this.quitting = true
    this.saveSession()
    this.settings.flush()
    this.history.flush()
    this.bookmarks.flush()
    this.passwords.flush()
    this.downloads.flush()
  }
}

// Отдельный профиль для тестов и отладки: --user-data-dir=путь
// (нужно, чтобы проверки не мешали рабочему профилю пользователя).
// Обязательно до создания App: хранилища берут путь при конструировании.
const userDataArg = process.argv.find((a) => a.startsWith('--user-data-dir='))
if (userDataArg) {
  try {
    app.setPath('userData', userDataArg.slice('--user-data-dir='.length))
  } catch (err) {
    console.error('user-data-dir:', err.message)
  }
}

const crunchy = new App()

// Прокси просит логин/пароль — отдаём сохранённые в настройках
app.on('login', (event, _webContents, _details, authInfo, callback) => {
  if (!authInfo || !authInfo.isProxy) return
  const user = crunchy.settings.get('proxyUser')
  const pass = decryptSecret(crunchy.settings.get('proxyPass'))
  if (user) {
    event.preventDefault()
    callback(user, pass)
  }
})

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    // второй экземпляр запустили из-за клика по ссылке — открываем её вкладкой
    const url = defaultBrowser.urlFromArgv(argv)
    if (url) {
      crunchy.openExternalUrl(url)
      return
    }
    const c = crunchy.focused || [...crunchy.windows][0]
    if (c && !c.win.isDestroyed()) {
      if (c.win.isMinimized()) c.win.restore()
      c.win.focus()
    }
  })

  app.whenReady().then(() => {
    crunchy.init().catch((err) => {
      console.error('Не удалось запустить CrunchyBrowser:', err)
      dialog.showErrorBox('CrunchyBrowser', `Ошибка запуска:\n${err.stack || err.message}`)
      app.quit()
    })

    if (process.argv.some((a) => a.startsWith('--shot'))) {
      try {
        require('../../tools/devshot.js')(app, crunchy, Number(process.env.SHOT_DELAY || 3500))
      } catch (err) {
        console.error('devshot:', err.message)
      }
    }
  })

  app.on('before-quit', () => {
    try {
      crunchy.shutdown()
    } catch {}
  })

  app.on('window-all-closed', () => {
    app.quit()
  })

  app.on('activate', () => {
    if (crunchy.windows.size === 0) crunchy.createWindow()
  })
}

module.exports = { crunchy }
