'use strict'

const { BrowserWindow, WebContentsView, Menu, clipboard, shell, nativeTheme, screen } = require('electron')
const path = require('node:path')
const {
  PRELOAD_DIR,
  RENDERER_DIR,
  CHROME_HEIGHT,
  TABBAR_HEIGHT,
  PARTITION,
  ENGINES
} = require('./config')
const { uid } = require('./history')
const { isGoogleUrl, patchScript } = require('./google-hints')

const PRELOAD_BRIDGE = path.join(PRELOAD_DIR, 'bridge.js')
const PRELOAD_CHROME = path.join(PRELOAD_DIR, 'chrome.js')

const THEME_COLORS = {
  dark: { bg: '#17161a', fg: '#f3e9e3' },
  light: { bg: '#fff8f3', fg: '#3a2b26' }
}

/** crunchy://newtab/ → crunchy://newtab */
function normalizeUrl(url) {
  if (!url) return url
  if (url.startsWith('crunchy://') && url.endsWith('/')) return url.slice(0, -1)
  return url
}

/** Превращает ввод адресной строки в URL или поисковый запрос. */
function resolveInput(input, engine) {
  const text = String(input || '').trim()
  if (!text) return null
  if (/^(https?|file|crunchy|chrome-extension|about|view-source|data):/i.test(text)) return text
  if (text.startsWith('//')) return `https:${text}`
  if (text.startsWith('localhost') || /^[\d.]+(:\d+)?(\/|$)/.test(text)) return `http://${text}`
  const hostLike = /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#].*)?$/i.test(text)
  if (hostLike && !text.includes(' ')) return `https://${text}`
  return engine.search.replace('%s', encodeURIComponent(text))
}

class Tab {
  constructor(controller, { id, url } = {}) {
    this.controller = controller
    this.app = controller.app
    this.id = id || uid()
    this.title = 'Новая вкладка'
    this.url = url || 'crunchy://newtab'
    this.displayUrl = this.url
    this.favicon = null
    this.loading = false
    this.secure = this.url.startsWith('https://')
    this.failed = null
    this.audible = false
    this.zoomLevel = this.app.settings.get('zoomLevel') || 0
    this.crashes = 0

    this.view = new WebContentsView({
      webPreferences: {
        preload: PRELOAD_BRIDGE,
        partition: PARTITION,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
        spellcheck: true,
        backgroundThrottling: true,
        safeDialogs: true
      }
    })
    this.wc = this.view.webContents
    this.wc.setZoomLevel(this.zoomLevel)
    controller.win.contentView.addChildView(this.view)
    this.view.setVisible(false)
    this._wire()
    this.wc.loadURL(this.url).catch(() => {})
  }

  get isDestroyed() {
    return !this.wc || this.wc.isDestroyed()
  }

  _wire() {
    const wc = this.wc
    // Прокси, а не прямая ссылка: вкладку можно перетащить в другое окно,
    // и все обработчики должны идти уже в новый контроллер.
    const c = new Proxy(
      {},
      {
        get: (_target, prop) => {
          const controller = this.controller
          const value = controller[prop]
          return typeof value === 'function' ? value.bind(controller) : value
        }
      }
    )

    wc.on('page-title-updated', (_e, title) => {
      this.title = title
      this.app.history.updateTitle(this.url, title)
      c.scheduleState()
    })

    wc.on('page-favicon-updated', (_e, favs) => {
      if (favs && favs.length) this.favicon = favs[0]
      c.scheduleState()
    })

    wc.on('did-start-loading', () => {
      this.loading = true
      c.scheduleState()
    })

    // на страницах Google подменяем userAgentData: иначе Google считает
    // браузер небезопасным и не даёт войти в аккаунт
    const applyGoogleHints = () => {
      const script = patchScript(process.versions.chrome, process.platform)
      const frames = []
      try {
        frames.push(wc.mainFrame)
        for (const frame of wc.mainFrame.framesInSubtree) frames.push(frame)
      } catch {}
      for (const frame of frames) {
        try {
          if (!frame || !frame.url || !isGoogleUrl(frame.url)) continue
          frame.executeJavaScript(script).catch(() => {})
        } catch {}
      }
    }
    wc.on('dom-ready', applyGoogleHints)
    wc.on('did-finish-load', applyGoogleHints)

    wc.on('did-stop-loading', () => {
      this.loading = false
      // страница реально открылась — счётчик падений больше не актуален
      if (!String(this.url).startsWith('crunchy://error')) this.crashes = 0
      this._syncFromWc()
      c.scheduleState()
    })

    wc.on('did-navigate', (_e, url) => this._afterNavigate(url))
    wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (isMainFrame) this._afterNavigate(url)
    })

    wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
      if (!isMainFrame || code === -3) return // -3 = ERR_ABORTED, это норма
      // сама страница ошибки не должна перезагружать сама себя
      if (String(url || '').startsWith('crunchy://error')) return
      this.loading = false
      this.failed = { url: url || this.url, code, desc: desc || 'Ошибка загрузки' }
      // адресная строка должна показать тот адрес, который не открылся
      this.url = this.failed.url
      this.displayUrl = this.failed.url
      const q = new URLSearchParams({
        url: this.failed.url,
        code: String(code),
        desc: this.failed.desc
      })
      this.wc.loadURL(`crunchy://error?${q.toString()}`).catch(() => {})
      this.controller.scheduleState()
    })

    wc.on('render-process-gone', (_e, details) => {
      this.crashes = (this.crashes || 0) + 1
      this.loading = false
      this.failed = { url: this.url, code: 0, desc: `Страница упала (${details.reason})` }
      // Страница ошибки живёт в том же самом рендерере. Если он падает снова,
      // повторная загрузка даёт бесконечное мерцание — показываем один раз и останавливаемся.
      if (this.crashes <= 1) {
        const q = new URLSearchParams({
          url: this.failed.url,
          code: '0',
          desc: this.failed.desc
        })
        this.wc.loadURL(`crunchy://error?${q.toString()}`).catch(() => {})
      }
      this.controller.scheduleState()
    })

    wc.on('found-in-page', (_e, result) => {
      c.send('find:result', {
        matches: result.matches,
        active: result.activeMatchOrdinal,
        final: result.finalUpdate
      })
    })

    wc.on('audio-state-changed', () => {
      this.audible = wc.isCurrentlyAudible()
      c.scheduleState()
    })

    wc.on('zoom-changed', (_e, direction) => {
      this.zoom(direction === 'in' ? 1 : -1)
    })

    wc.on('context-menu', (_e, params) => this._contextMenu(params))
    wc.on('before-input-event', (e, input) => c._onInput(e, input))

    wc.setWindowOpenHandler(({ url, disposition, features }) => {
      if (url === 'about:blank') return { action: 'deny' }
      if (features && features !== '' && disposition === 'new-window') {
        this.controller.openPopupWindow(url)
      } else {
        this.controller.createTab(url, { active: true })
      }
      return { action: 'deny' }
    })

    wc.on('will-navigate', () => {})
  }

  _syncFromWc() {
    const raw = this.wc.getURL()
    if (!raw) return
    if (raw.startsWith('crunchy://error')) return
    const url = normalizeUrl(raw)
    this.displayUrl = url
    if (!this.failed) this.url = url
    this.secure = url.startsWith('https://') || url.startsWith('crunchy://')
  }

  _afterNavigate(rawUrl) {
    if (rawUrl.startsWith('crunchy://error')) {
      this.controller.scheduleState()
      return
    }
    const url = normalizeUrl(rawUrl)
    const changed = this.url !== url
    this.url = url
    this.displayUrl = url
    this.secure = url.startsWith('https://') || url.startsWith('crunchy://')
    this.failed = null
    if (changed) this.app.history.add(url, this.title)
    this.controller.scheduleState()
  }

  navigate(input) {
    const url = resolveInput(input, this.app.settings.engine)
    if (!url) return
    this.failed = null
    this.loading = true
    this.wc.loadURL(url).catch(() => {})
    this.controller.scheduleState()
  }

  loadURL(url) {
    this.failed = null
    this.wc.loadURL(url).catch(() => {})
  }

  goBack() {
    const h = this.wc.navigationHistory
    if (h.canGoBack()) h.goBack()
  }

  goForward() {
    const h = this.wc.navigationHistory
    if (h.canGoForward()) h.goForward()
  }

  reload() {
    if (this.failed) {
      this.loadURL(this.failed.url)
      return
    }
    this.wc.reload()
  }

  stop() {
    this.wc.stop()
    this.loading = false
    this.controller.scheduleState()
  }

  zoom(delta) {
    const next = Math.max(-3, Math.min(5, (this.zoomLevel || 0) + delta * 0.5))
    this.zoomLevel = next
    this.wc.setZoomLevel(next)
    this.app.settings.set('zoomLevel', next)
    this.controller.scheduleState()
  }

  resetZoom() {
    this.zoomLevel = 0
    this.wc.setZoomLevel(0)
    this.app.settings.set('zoomLevel', 0)
    this.controller.scheduleState()
  }

  find(text, { forward = true, findNext = false } = {}) {
    if (!text) {
      this.wc.stopFindInPage('clearSelection')
      return
    }
    this.wc.findInPage(text, { forward, findNext })
  }

  _contextMenu(params) {
    const wc = this.wc
    const c = this.controller
    const items = []
    const sep = () => {
      if (items.length && items[items.length - 1].type !== 'separator') items.push({ type: 'separator' })
    }

    if (params.misspelledWord) {
      for (const suggestion of (params.dictionarySuggestions || []).slice(0, 5)) {
        items.push({ label: suggestion, click: () => wc.replaceMisspelling(suggestion) })
      }
      items.push({
        label: 'Добавить в словарь',
        click: () => wc.session.addWordToSpellCheckerDictionary(params.misspelledWord)
      })
      sep()
    }

    if (params.linkURL) {
      items.push({
        label: 'Открыть в новой вкладке',
        click: () => c.createTab(params.linkURL, { active: false })
      })
      items.push({
        label: 'Открыть в новом окне',
        click: () => c.openPopupWindow(params.linkURL, { plain: true })
      })
      items.push({ label: 'Копировать ссылку', click: () => clipboard.writeText(params.linkURL) })
      sep()
    }

    if (params.mediaType === 'image' && params.srcURL) {
      items.push({
        label: 'Открыть картинку в новой вкладке',
        click: () => c.createTab(params.srcURL, { active: false })
      })
      items.push({ label: 'Сохранить картинку', click: () => wc.downloadURL(params.srcURL) })
      items.push({ label: 'Копировать адрес картинки', click: () => clipboard.writeText(params.srcURL) })
      sep()
    }

    if (params.selectionText) {
      items.push({ label: 'Копировать', role: 'copy' })
      const snippet = params.selectionText.trim().slice(0, 48)
      items.push({
        label: `Найти «${snippet}»`,
        click: () => c.createTab(this.app.searchUrl(params.selectionText), { active: true })
      })
      sep()
    }

    if (params.isEditable) {
      items.push({ label: 'Вырезать', role: 'cut' })
      items.push({ label: 'Копировать', role: 'copy' })
      items.push({ label: 'Вставить', role: 'paste' })
      items.push({ label: 'Выделить всё', role: 'selectAll' })
      sep()
    }

    items.push({
      label: 'Назад',
      enabled: wc.navigationHistory.canGoBack(),
      click: () => this.goBack()
    })
    items.push({
      label: 'Вперёд',
      enabled: wc.navigationHistory.canGoForward(),
      click: () => this.goForward()
    })
    items.push({ label: 'Обновить', click: () => this.reload() })
    sep()
    items.push({ label: 'Сохранить страницу', click: () => wc.downloadURL(wc.getURL()) })
    items.push({ label: 'Печать', click: () => wc.print() })
    sep()
    items.push({
      label: 'Проверить элемент',
      click: () => {
        wc.inspectElement(params.x, params.y)
        if (wc.isDevToolsOpened()) wc.devToolsWebContents?.focus()
      }
    })

    Menu.buildFromTemplate(items).popup({ window: c.win })
  }

  destroy() {
    if (this.isDestroyed) return
    try {
      this.wc.close()
    } catch {}
  }
}

class WindowController {
  constructor(app, { restore = true, position = null, bare = false } = {}) {
    this.app = app
    this.tabs = new Map()
    this.order = []
    this.activeId = null
    this.extraChrome = 0
    this._stateTimer = null
    this._layoutTimer = null
    this.destroyed = false

    const theme = app.settings.get('theme') || 'dark'
    const colors = THEME_COLORS[theme] || THEME_COLORS.dark

    // окно не должно вылезать за пределы экрана на слабых ноутбуках
    let area = { width: 1440, height: 900 }
    try {
      area = screen.getPrimaryDisplay().workAreaSize
    } catch {}
    const width = Math.min(1280, Math.max(900, area.width - 60))
    const height = Math.min(840, Math.max(560, area.height - 60))

    // На Linux накладка с кнопками окна ведёт себя по-разному в зависимости от DE,
    // поэтому там честная системная рамка — иначе окно не закрыть и не перетащить.
    const useOverlay = process.platform !== 'linux'

    this.win = new BrowserWindow({
      width,
      height,
      ...(position ? { x: Math.round(position.x), y: Math.round(position.y) } : {}),
      minWidth: 640,
      minHeight: 460,
      show: false,
      backgroundColor: colors.bg,
      titleBarStyle: useOverlay ? 'hidden' : 'default',
      ...(useOverlay
        ? { titleBarOverlay: { color: colors.bg, symbolColor: colors.fg, height: TABBAR_HEIGHT } }
        : {}),
      autoHideMenuBar: true,
      webPreferences: {
        preload: PRELOAD_CHROME,
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
        backgroundThrottling: false
      }
    })

    this.win.setMenuBarVisibility(false)
    this.win.loadFile(path.join(RENDERER_DIR, 'index.html'))

    this.win.once('ready-to-show', () => {
      this.win.show()
      this.layout()
      this.pushState()
    })

    this.win.on('resize', () => this._scheduleLayout())
    this.win.on('maximize', () => this._scheduleLayout())
    this.win.on('unmaximize', () => this._scheduleLayout())
    this.win.on('enter-full-screen', () => {
      this.send('fullscreen', true)
      this._scheduleLayout()
    })
    this.win.on('leave-full-screen', () => {
      this.send('fullscreen', false)
      this._scheduleLayout()
    })

    this.win.on('focus', () => {
      this.app.focused = this
    })

    // сохраняем сессию до уничтожения окна, иначе последняя вкладка теряется
    this.win.on('close', () => {
      try {
        this.app.saveSession()
      } catch {}
    })

    this.win.on('closed', () => {
      this.destroyed = true
      this.app.onWindowClosed(this)
    })

    this.win.webContents.on('before-input-event', (e, input) => this._onInput(e, input))

    // Первая вкладка
    if (bare) {
      // окно под оторванную вкладку — её добавят снаружи через adoptTab
    } else if (restore) {
      const saved = this.app.takeSavedSession()
      if (saved && saved.urls && saved.urls.length) {
        saved.urls.forEach((u, i) => this.createTab(u, { active: false, index: i, silent: true }))
        const idx = Math.min(saved.active || 0, this.order.length - 1)
        this.activateTab(this.order[idx])
      } else {
        this.createTab('crunchy://newtab')
      }
    } else {
      this.createTab('crunchy://newtab')
    }
  }

  /** Перетаскивание вкладки за пределы полосы — новое окно под курсором. */
  tearOff(tabId, screenX, screenY) {
    const tab = this.tabs.get(tabId)
    if (!tab) return false
    const target = this.app.createWindow({
      restore: false,
      bare: true,
      position: { x: (screenX || 0) - 160, y: (screenY || 0) - 14 }
    })
    if (!target) return false
    target.adoptTab(tab)
    return true
  }

  /** Принять вкладку из другого окна, сохранив её историю и состояние страницы. */
  adoptTab(tab) {
    const from = tab.controller
    if (from && from !== this) {
      try {
        from.win.contentView.removeChildView(tab.view)
      } catch {}
      from.tabs.delete(tab.id)
      from.order = from.order.filter((id) => id !== tab.id)
      if (from.activeId === tab.id) from.activeId = from.order[0] || null
    }

    tab.controller = this
    this.win.contentView.addChildView(tab.view)
    this.tabs.set(tab.id, tab)
    this.order.push(tab.id)
    this.activateTab(tab.id)
    this._scheduleLayout()

    if (from && from !== this) {
      if (from.tabs.size === 0) {
        from.close()
      } else if (from.activeId) {
        // пересчитать раскладку: оставшаяся вкладка должна снова стать видимой
        from.activateTab(from.activeId)
      } else {
        from.scheduleState()
      }
    }
  }

  get activeTab() {
    return this.activeId ? this.tabs.get(this.activeId) : null
  }

  _scheduleLayout() {
    if (this._layoutTimer) return
    this._layoutTimer = setTimeout(() => {
      this._layoutTimer = null
      this.layout()
    }, 16)
  }

  layout() {
    if (this.destroyed || this.win.isDestroyed()) return
    const [w, h] = this.win.getContentSize()
    // в полноэкранном режиме панель браузера скрыта — страница занимает всё окно
    const full = this.win.isFullScreen()
    const top = full ? 0 : CHROME_HEIGHT + (this.extraChrome || 0)
    const height = Math.max(0, h - top)
    for (const tab of this.tabs.values()) {
      if (tab.isDestroyed) continue
      if (tab.id === this.activeId) {
        tab.view.setBounds({ x: 0, y: top, width: w, height })
        tab.view.setVisible(true)
      } else {
        tab.view.setVisible(false)
      }
    }
  }

  setExtraChrome(px) {
    this.extraChrome = Math.max(0, Math.min(240, Number(px) || 0))
    this.layout()
  }

  createTab(url, { active = true, index, silent = false, id } = {}) {
    const tab = new Tab(this, { url: url || 'crunchy://newtab', id })
    this.tabs.set(tab.id, tab)
    if (index === undefined || index < 0 || index > this.order.length) this.order.push(tab.id)
    else this.order.splice(index, 0, tab.id)
    this.app.registerTab(tab)
    try {
      this.app.extensions.ecx.addTab(tab.wc, this.win)
    } catch {}
    if (active) {
      this.activateTab(tab.id)
    } else {
      this.layout()
      this.scheduleState()
    }
    return tab
  }

  closeTab(id) {
    const tab = this.tabs.get(id)
    if (!tab) return
    const idx = this.order.indexOf(id)
    this.tabs.delete(id)
    this.order = this.order.filter((t) => t !== id)
    this.app.unregisterTab(tab)
    try {
      this.app.extensions.ecx.removeTab(tab.wc)
    } catch {}
    try {
      this.win.contentView.removeChildView(tab.view)
    } catch {}
    tab.destroy()

    if (this.order.length === 0) {
      this.activeId = null
      this.createTab('crunchy://newtab')
      return
    }
    if (this.activeId === id) {
      const next = this.order[Math.min(idx, this.order.length - 1)]
      this.activateTab(next)
    } else {
      this.scheduleState()
    }
  }

  activateTab(id) {
    const tab = this.tabs.get(id)
    if (!tab) return
    this.activeId = id
    this.layout()
    try {
      this.app.extensions.ecx.selectTab(tab.wc)
    } catch {}
    this.pushState()
    tab.wc.focus()
  }

  cycleTab(delta) {
    if (this.order.length < 2) return
    const i = this.order.indexOf(this.activeId)
    const next = (i + delta + this.order.length) % this.order.length
    this.activateTab(this.order[next])
  }

  selectTabAt(index) {
    if (this.order[index]) this.activateTab(this.order[index])
  }

  moveTab(id, toIndex) {
    const from = this.order.indexOf(id)
    if (from < 0) return
    this.order.splice(from, 1)
    const idx = Math.max(0, Math.min(this.order.length, toIndex))
    this.order.splice(idx, 0, id)
    this.scheduleState()
  }

  openPopupWindow(url, { plain = false } = {}) {
    const w = new BrowserWindow({
      width: plain ? 1000 : 520,
      height: plain ? 720 : 680,
      parent: plain ? undefined : this.win,
      autoHideMenuBar: true,
      backgroundColor: THEME_COLORS[this.app.settings.get('theme') || 'dark'].bg,
      webPreferences: {
        partition: PARTITION,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    })
    w.loadURL(url).catch(() => {})
    return w
  }

  find(text, opts) {
    this.activeTab?.find(text, opts)
  }

  stopFind() {
    this.activeTab?.find('')
  }

  reload() {
    this.activeTab?.reload()
  }

  goBack() {
    this.activeTab?.goBack()
  }

  goForward() {
    this.activeTab?.goForward()
  }

  navigate(input) {
    const tab = this.activeTab
    if (tab) tab.navigate(input)
    else this.createTab(resolveInput(input, this.app.settings.engine))
  }

  focusChrome() {
    this.win.webContents.focus()
  }

  applyTheme(theme) {
    const colors = THEME_COLORS[theme] || THEME_COLORS.dark
    nativeTheme.themeSource = theme === 'light' ? 'light' : 'dark'
    try {
      this.win.setBackgroundColor(colors.bg)
      if (process.platform !== 'linux') {
        this.win.setTitleBarOverlay({
          color: colors.bg,
          symbolColor: colors.fg,
          height: TABBAR_HEIGHT
        })
      }
    } catch {}
    this.send('theme', theme)
  }

  scheduleState() {
    if (this._stateTimer || this.destroyed) return
    this._stateTimer = setTimeout(() => {
      this._stateTimer = null
      this.pushState()
    }, 40)
  }

  pushState() {
    if (this.destroyed || this.win.isDestroyed()) return
    const tab = this.activeTab
    const tabs = this.order.map((id) => {
      const t = this.tabs.get(id)
      return {
        id: t.id,
        title: t.title || 'Новая вкладка',
        url: t.displayUrl,
        favicon: t.favicon,
        loading: t.loading,
        secure: t.secure,
        error: !!t.failed,
        audible: t.audible
      }
    })
    const payload = {
      tabs,
      activeId: this.activeId,
      active: tab
        ? {
            url: tab.displayUrl,
            title: tab.title,
            canBack: !tab.isDestroyed && tab.wc.navigationHistory.canGoBack(),
            canForward: !tab.isDestroyed && tab.wc.navigationHistory.canGoForward(),
            loading: tab.loading,
            secure: tab.secure,
            zoom: tab.zoomLevel,
            bookmarked: this.app.bookmarks.has(tab.url),
            failed: tab.failed,
            internal: tab.url.startsWith('crunchy://')
          }
        : null,
      downloadsActive: this.app.downloads.list().filter((d) => d.state === 'progressing').length
    }

    // иконки расширений — тяжёлые base64, шлём только когда реально изменились
    const extJson = JSON.stringify(this.app.extensionActions())
    if (extJson !== this._lastExtJson) {
      this._lastExtJson = extJson
      payload.extensions = JSON.parse(extJson)
    }
    this.send('state', payload)
  }

  send(channel, payload) {
    if (this.destroyed || this.win.isDestroyed()) return
    try {
      this.win.webContents.send(channel, payload)
    } catch {}
  }

  _onInput(event, input) {
    if (input.type !== 'keyDown') return
    const ctrl = input.control || input.meta
    const shift = input.shift
    const alt = input.alt
    const key = input.key
    const lower = typeof key === 'string' ? key.toLowerCase() : ''
    const stop = () => event.preventDefault()

    if (ctrl && key === 'Tab') {
      stop()
      this.cycleTab(shift ? -1 : 1)
      return
    }
    if (ctrl && /^[1-9]$/.test(key)) {
      stop()
      this.selectTabAt(Number(key) - 1)
      return
    }
    if (ctrl && shift && lower === 't') {
      stop()
      this.app.reopenClosedTab()
      return
    }
    if (ctrl && lower === 't') {
      stop()
      this.createTab('crunchy://newtab')
      this.focusChrome()
      this.send('focus-omnibox')
      return
    }
    if (ctrl && lower === 'w') {
      stop()
      if (this.activeId) this.closeTab(this.activeId)
      return
    }
    if (ctrl && lower === 'n') {
      stop()
      this.app.createWindow()
      return
    }
    if (ctrl && lower === 'l') {
      stop()
      this.focusChrome()
      this.send('focus-omnibox')
      return
    }
    if (ctrl && lower === 'r') {
      stop()
      const tab = this.activeTab
      if (tab) {
        if (shift) tab.wc.reloadIgnoringCache()
        else tab.reload()
      }
      return
    }
    if (key === 'F5') {
      stop()
      this.activeTab?.reload()
      return
    }
    if (ctrl && lower === 'f') {
      stop()
      this.send('find:open')
      return
    }
    if (ctrl && lower === 'd') {
      stop()
      this.send('bookmark:add')
      return
    }
    if (ctrl && lower === 'h') {
      stop()
      this.app.openPage('history')
      return
    }
    if (ctrl && lower === 'j') {
      stop()
      this.app.openPage('downloads')
      return
    }
    if (ctrl && (key === ',' || key === 'б')) {
      stop()
      this.app.openPage('settings')
      return
    }
    if (ctrl && (key === '=' || key === '+')) {
      stop()
      this.activeTab?.zoom(1)
      return
    }
    if (ctrl && key === '-') {
      stop()
      this.activeTab?.zoom(-1)
      return
    }
    if (ctrl && key === '0') {
      stop()
      this.activeTab?.resetZoom()
      return
    }
    if (ctrl && shift && lower === 'i') {
      stop()
      const tab = this.activeTab
      if (tab) {
        if (tab.wc.isDevToolsOpened()) tab.wc.closeDevTools()
        else tab.wc.openDevTools({ mode: 'detach' })
      }
      return
    }
    if (key === 'F12') {
      stop()
      const tab = this.activeTab
      if (tab) {
        if (tab.wc.isDevToolsOpened()) tab.wc.closeDevTools()
        else tab.wc.openDevTools({ mode: 'detach' })
      }
      return
    }
    if (alt && key === 'ArrowLeft') {
      stop()
      this.goBack()
      return
    }
    if (alt && key === 'ArrowRight') {
      stop()
      this.goForward()
      return
    }
    if (alt && key === 'Home') {
      stop()
      this.navigate('crunchy://newtab')
      return
    }
    if (key === 'Escape') {
      this.send('escape')
    }
  }

  saveSession() {
    return {
      urls: this.order.map((id) => this.tabs.get(id)?.url).filter((u) => u && u !== 'crunchy://newtab'),
      active: Math.max(0, this.order.indexOf(this.activeId))
    }
  }

  close() {
    if (!this.win.isDestroyed()) this.win.close()
  }
}

module.exports = { WindowController, Tab, resolveInput, THEME_COLORS, ENGINES }
