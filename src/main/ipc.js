'use strict'

const { ipcMain, BrowserWindow, Menu, shell, app, clipboard, dialog } = require('electron')
const { encryptSecret } = require('./secret')
const { importYandex, importPasswordsCsv } = require('./import')
const defaultBrowser = require('./default-browser')

function registerIpc(A) {
  const controllerOf = (event) => {
    const wc = event.sender
    const tab = A.tabsByWc.get(wc.id)
    if (tab) return tab.controller
    const win = BrowserWindow.fromWebContents(wc)
    if (!win) return null
    return [...A.windows].find((c) => c.win === win) || null
  }

  const h = (channel, fn) => {
    ipcMain.handle(channel, async (event, ...args) => {
      try {
        return await fn(event, ...args)
      } catch (err) {
        console.error('[ipc]', channel, err)
        return { error: err.message || String(err) }
      }
    })
  }

  // ---------- chrome.proxy для расширений ----------
  ipcMain.on('crx-proxy:debug', (_event, message) => {
    console.log('[ext-api]', message)
  })

  const fromExtension = (event) => {
    const frame = event.senderFrame
    if (!frame) return true // service worker — у него нет frame
    return String(frame.url || '').startsWith('chrome-extension://')
  }

  h('crx-proxy:set', (event, value) => {
    if (!fromExtension(event)) return null
    if (process.env.CRUNCHY_DEBUG) console.log('[proxy] расширение задало режим:', value && value.mode)
    return A.proxy.set(value)
  })

  h('crx-proxy:get', (event) => {
    if (!fromExtension(event)) return null
    return A.proxy.get()
  })

  h('crx-proxy:clear', (event) => {
    if (!fromExtension(event)) return null
    return A.proxy.clear()
  })

  // ---------- состояние ----------
  h('state:request', (event) => {
    const c = controllerOf(event)
    if (c) {
      // сбрасываем кэш, чтобы иконки расширений точно ушли в свежий рендерер
      c._lastExtJson = ''
      c.pushState()
    }
    return true
  })

  h('state:theme', () => A.settings.get('theme'))

  // ---------- вкладки ----------
  h('tabs:new', (event, url, opts = {}) => {
    const c = controllerOf(event)
    if (!c) return null
    const tab = c.createTab(url || 'crunchy://newtab', { active: opts.active !== false })
    return tab.id
  })

  h('tabs:close', (event, id) => {
    const c = controllerOf(event)
    c?.closeTab(id)
    return true
  })

  h('tabs:activate', (event, id) => {
    const c = controllerOf(event)
    c?.activateTab(id)
    return true
  })

  h('tabs:move', (event, id, index) => {
    const c = controllerOf(event)
    c?.moveTab(id, index)
    return true
  })

  h('tabs:tear-off', (event, id, x, y) => {
    const c = controllerOf(event)
    if (!c) return false
    return c.tearOff(id, x, y)
  })

  h('tabs:menu', (event, id, point) => {
    const c = controllerOf(event)
    const tab = c?.tabs.get(id)
    if (!c || !tab) return false
    const menu = Menu.buildFromTemplate([
      {
        label: 'Обновить',
        click: () => tab.reload()
      },
      {
        label: 'Дублировать',
        click: () => c.createTab(tab.url, { index: c.order.indexOf(id) + 1 })
      },
      { type: 'separator' },
      {
        label: 'Закрыть',
        click: () => c.closeTab(id)
      },
      {
        label: 'Закрыть другие',
        click: () => {
          for (const other of [...c.order]) if (other !== id) c.closeTab(other)
        }
      },
      {
        label: 'Закрыть вкладки справа',
        click: () => {
          const from = c.order.indexOf(id)
          for (const other of c.order.slice(from + 1)) c.closeTab(other)
        }
      },
      { type: 'separator' },
      {
        label: 'Копировать адрес',
        click: () => clipboard.writeText(tab.url)
      }
    ])
    menu.popup({ window: c.win, x: Math.round(point?.x || 0), y: Math.round(point?.y || 0) })
    return true
  })

  // ---------- навигация ----------
  h('nav:go', (event, input) => {
    const c = controllerOf(event)
    c?.navigate(input)
    return true
  })

  h('nav:back', (event) => {
    controllerOf(event)?.goBack()
    return true
  })

  h('nav:forward', (event) => {
    controllerOf(event)?.goForward()
    return true
  })

  h('nav:reload', (event) => {
    controllerOf(event)?.reload()
    return true
  })

  h('nav:stop', (event) => {
    controllerOf(event)?.activeTab?.stop()
    return true
  })

  h('nav:home', (event) => {
    controllerOf(event)?.navigate('crunchy://newtab')
    return true
  })

  // ---------- интерфейс ----------
  h('ui:chrome-extra', (event, px) => {
    controllerOf(event)?.setExtraChrome(px)
    return true
  })

  h('ui:focus-page', (event) => {
    controllerOf(event)?.activeTab?.wc.focus()
    return true
  })

  h('ui:focus-chrome', (event) => {
    controllerOf(event)?.focusChrome()
    return true
  })

  h('ui:menu', (event, point) => {
    const c = controllerOf(event)
    if (!c) return false
    const { buildMainMenu } = require('./menu')
    buildMainMenu(A.menuContext()).popup({
      window: c.win,
      x: Math.round(point?.x || 0),
      y: Math.round(point?.y || 0)
    })
    return true
  })

  h('window:minimize', (event) => {
    controllerOf(event)?.win.minimize()
    return true
  })

  h('window:maximize', (event) => {
    const c = controllerOf(event)
    if (!c) return false
    if (c.win.isMaximized()) c.win.unmaximize()
    else c.win.maximize()
    return c.win.isMaximized()
  })

  h('window:close', (event) => {
    controllerOf(event)?.win.close()
    return true
  })

  // ---------- омнибокс ----------
  h('omni:query', async (event, text, rect) => {
    const c = controllerOf(event)
    if (!c) return { items: [] }
    const items = await A.suggest(text)
    if (items.length && String(text).trim()) {
      await A.omnibox.show(c, rect || { x: 0, y: 0, width: 600, height: 40 }, items, text)
    } else {
      A.omnibox.hide()
    }
    return { items }
  })

  h('omni:highlight', (event, index) => {
    A.omnibox.highlight(index)
    return true
  })

  h('omni:commit', (event, payload) => {
    const c = controllerOf(event)
    A.omnibox.hide()
    if (!c) return false
    const item = payload?.item
    if (item && item.url) {
      c.navigate(item.url)
    } else if (payload?.text) {
      c.navigate(payload.text)
    }
    return true
  })

  h('omni:hide', () => {
    A.omnibox.hide()
    return true
  })

  h('omni:reposition', (event, rect) => {
    const c = controllerOf(event)
    if (c) A.omnibox.reposition(c, rect)
    return true
  })

  // ---------- поиск на странице ----------
  h('find:start', (event, text, forward) => {
    const c = controllerOf(event)
    c?.find(text, { forward: forward !== false })
    return true
  })

  h('find:next', (event, text, forward) => {
    const c = controllerOf(event)
    c?.find(text, { forward: forward !== false, findNext: true })
    return true
  })

  h('find:stop', (event) => {
    controllerOf(event)?.stopFind()
    return true
  })

  // ---------- настройки ----------
  h('settings:all', () => A.settings.all)

  h('settings:set', (event, key, value) => {
    let finalValue = value
    if (key === 'proxyPass') finalValue = encryptSecret(value)
    A.settings.set(key, finalValue)
    if (key === 'theme') A.applyTheme(value)
    if (key === 'engine') A._suggest = { q: '', items: [] }
    if (String(key).startsWith('proxy')) {
      A.proxy.applyFromSettings(A.settings).catch(() => {})
    }
    A.broadcast('settings:changed', A.settings.all)
    return A.settings.all
  })

  h('proxy:test', () => A.proxy.test())
  h('net:info', () => A.proxy.info())

  // ---------- браузер по умолчанию ----------
  h('default:status', async () => ({
    isDefault: await defaultBrowser.isDefault(),
    platform: process.platform
  }))

  h('default:make', async () => {
    const res = await defaultBrowser.makeDefault()
    const isDefault = await defaultBrowser.isDefault()
    return { ...res, isDefault }
  })

  // ---------- перенос данных ----------
  h('import:yandex', () => importYandex(A))

  h('import:passwords-csv', async () => {
    const res = await dialog.showOpenDialog({
      title: 'CSV-файл с паролями',
      properties: ['openFile'],
      filters: [{ name: 'CSV', extensions: ['csv'] }]
    })
    if (res.canceled || !res.filePaths[0]) return { ok: false, canceled: true }
    return importPasswordsCsv(A, res.filePaths[0])
  })
  h('proxy:state', () => ({
    describe: A.proxy.describe(),
    source: A.proxy.source,
    mode: A.proxy.current.value && A.proxy.current.value.mode
  }))

  // ---------- история ----------
  h('history:list', (event, query) => A.history.list(query || '', 400))
  h('history:remove', (event, id) => {
    A.history.remove(id)
    return true
  })
  h('history:clear', () => {
    A.history.clear()
    return true
  })

  // ---------- закладки ----------
  h('bookmarks:list', () => A.bookmarks.items)
  h('bookmarks:toggle', (event, payload) => {
    const { url, title, favicon } = payload || {}
    if (!url) return { added: false }
    if (A.bookmarks.has(url)) {
      A.bookmarks.removeByUrl(url)
      A.broadcastState()
      return { added: false }
    }
    const item = A.bookmarks.add({ url, title, favicon })
    A.broadcastState()
    return { added: true, item }
  })
  h('bookmarks:remove', (event, id) => {
    A.bookmarks.remove(id)
    return true
  })

  // ---------- загрузки ----------
  h('downloads:list', () => A.downloads.list())
  h('downloads:action', (event, id, what) => A.downloads.action(id, what))
  h('downloads:clear', () => A.downloads.clearFinished())
  h('downloads:open-folder', () => {
    shell.openPath(A.settings.get('downloadDir') || app.getPath('downloads'))
    return true
  })
  h('downloads:choose-folder', async (event) => {
    const c = controllerOf(event)
    const res = await require('electron').dialog.showOpenDialog(c?.win, {
      title: 'Куда сохранять файлы',
      properties: ['openDirectory', 'createDirectory']
    })
    if (res.canceled || !res.filePaths[0]) return A.settings.get('downloadDir')
    A.settings.set('downloadDir', res.filePaths[0])
    return res.filePaths[0]
  })

  // ---------- пароли ----------
  h('passwords:list', () => A.passwords.list())
  h('passwords:remove', (event, id) => {
    A.passwords.remove(id)
    return true
  })
  h('passwords:reveal', (event, id) => A.passwords.reveal(id))
  h('passwords:clear', () => {
    A.passwords.clear()
    return true
  })
  h('passwords:available', () => A.passwords.available)

  h('pw:capture', (event, payload) => {
    const c = controllerOf(event)
    return A.capturePassword(c, payload || {})
  })

  h('pw:for-origin', (event, origin) => {
    if (!A.settings.get('autofill')) return []
    return A.passwords.forOrigin(origin)
  })

  h('pw:resolve', (event, id, save) => A.resolvePassword(id, save))

  // ---------- расширения ----------
  h('extensions:list', () => ({
    installed: A.extensions.list(),
    disabled: A.extensions.disabledList()
  }))
  h('extensions:install-folder', () => A.extensions.installFromFolder())
  h('extensions:install-crx', () => A.extensions.installFromCrx())
  h('extensions:install-id', (event, id) => A.extensions.installById(id))
  h('extensions:remove', (event, id) => A.extensions.remove(id))
  h('extensions:set-enabled', (event, id, enabled) => A.extensions.setEnabled(id, enabled))
  h('extensions:open', (event, id, page) => {
    const c = controllerOf(event)
    if (!c) return false
    const target = page ? `chrome-extension://${id}/${String(page).replace(/^\//, '')}` : `chrome-extension://${id}/`
    c.createTab(target)
    return true
  })
  h('extensions:reveal', (event, id) => {
    const list = A.extensions.list()
    const ext = list.find((e) => e.id === id)
    if (ext) shell.showItemInFolder(ext.path)
    return true
  })

  // ---------- приложение ----------
  h('app:info', () => A.info())
  h('app:open-page', (event, name) => {
    A.openPage(name)
    return true
  })
  h('app:open-profile', () => {
    shell.openPath(app.getPath('userData'))
    return true
  })
  h('app:open-external', (event, url) => {
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return true
  })

  h('data:clear-cache', async () => {
    await A.ses.clearCache()
    return true
  })
  h('data:clear-cookies', async () => {
    await A.ses.clearStorageData({
      storages: ['cookies', 'localstorage', 'indexdb', 'websql', 'serviceworkers', 'cachestorage']
    })
    return true
  })
  h('data:clear-all', async () => {
    A.history.clear()
    A.bookmarks.items.length = 0
    A.passwords.clear()
    A.downloads.clearFinished()
    await A.ses.clearStorageData()
    await A.ses.clearCache()
    A.broadcastState()
    return true
  })

  // клик по подсказке в отдельном окне
  ipcMain.on('omni:pick', (_event, index) => {
    const c = A.omnibox.owner
    const item = A.omnibox.items[index]
    A.omnibox.hide()
    if (c && item) {
      c.navigate(item.url)
      c.activeTab?.wc.focus()
    }
  })
}

module.exports = { registerIpc }
