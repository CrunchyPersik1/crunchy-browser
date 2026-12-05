'use strict'

/**
 * Дополняет chrome.* тем, чего нет в Electron: chrome.proxy.
 *
 * Реальность: MV3-воркер расширения Electron не отдаёт preload'ам, поэтому
 * расширения-прокси (uBoost и подобные), которые настраивают туннель из воркера,
 * всё равно не заработают. Шим полезен для расширений, дергающих chrome.proxy
 * со своих страниц (popup/options), и как заготовка на будущее.
 *
 * Скрипт подключается к каждой сессии, но на обычных сайтах сразу выходит,
 * не подтягивая даже electron.
 */

const isExtension = (() => {
  try {
    const loc = typeof self !== 'undefined' && self.location ? self.location : location
    return !!loc && loc.protocol === 'chrome-extension:'
  } catch {
    return false
  }
})()

if (isExtension) {
  const { contextBridge, ipcRenderer, webFrame } = require('electron')

  const DEBUG = false
  const log = (...args) => {
    if (!DEBUG) return
    try {
      ipcRenderer.send('crx-proxy:debug', args.map((a) => String(a)).join(' '))
    } catch {}
  }

  /**
   * Функция сериализуется в строку и выполняется в главном мире страницы
   * расширения, поэтому не должна ссылаться ни на что снаружи.
   */
  function makeProxyShim(api) {
    const listeners = new Set()

    const settings = {
      get(details, callback) {
        const promise = api.get().then((res) => {
          if (!res || !res.value) return { value: {}, levelOfControl: 'controlled_by_this_extension' }
          return res
        })
        if (typeof details === 'function') {
          promise.then(details)
          return undefined
        }
        if (typeof callback === 'function') {
          promise.then(callback)
          return undefined
        }
        return promise
      },
      set(details, callback) {
        const value = details && details.value !== undefined ? details.value : details
        const promise = api.set(value).then(() => undefined)
        if (typeof callback === 'function') {
          promise.then(() => callback()).catch(() => callback())
          return undefined
        }
        return promise
      },
      clear(details, callback) {
        const promise = api.clear().then(() => undefined)
        if (typeof callback === 'function') {
          promise.then(() => callback()).catch(() => callback())
          return undefined
        }
        return promise
      },
      onChange: {
        addListener(fn) {
          if (typeof fn === 'function') listeners.add(fn)
        },
        removeListener(fn) {
          listeners.delete(fn)
        },
        hasListener(fn) {
          return listeners.has(fn)
        }
      }
    }

    return {
      settings,
      onProxyError: {
        addListener() {},
        removeListener() {},
        hasListener() {
          return false
        }
      }
    }
  }

  const bridge = {
    set: (value) => ipcRenderer.invoke('crx-proxy:set', value),
    get: () => ipcRenderer.invoke('crx-proxy:get'),
    clear: () => ipcRenderer.invoke('crx-proxy:clear')
  }

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    try {
      contextBridge.exposeInMainWorld('__crunchyProxy', bridge)
    } catch (err) {
      log('exposeInMainWorld:', err.message)
    }

    const source = `(() => {
      try {
        if (!window.chrome) window.chrome = {};
        if (!window.__crunchyProxy) return 'no-bridge';
        window.chrome.proxy = (${makeProxyShim.toString()})(window.__crunchyProxy);
        return 'ok';
      } catch (e) { return 'fail:' + e.message; }
    })()`

    try {
      const result = webFrame.executeJavaScript(source)
      if (result && result.then) result.then((r) => log('страница расширения →', r)).catch(() => {})
    } catch (err) {
      log('executeJavaScript:', err.message)
    }
  } else {
    // Воркер: preload сюда не доходит в Electron 45, но попытку оставляем —
    // если Electron научится, шим подхватится сам.
    try {
      const target = typeof self !== 'undefined' ? self : globalThis
      let tries = 0
      const install = () => {
        const chromeObject = target.chrome
        if (!chromeObject) return false
        if (chromeObject.proxy && chromeObject.proxy.settings) return true
        try {
          chromeObject.proxy = makeProxyShim(bridge)
          log('service worker: chrome.proxy установлен')
          return true
        } catch {
          return true
        }
      }
      if (install()) return
      const timer = setInterval(() => {
        tries++
        if (install() || tries > 300) clearInterval(timer)
      }, 10)
    } catch {}
  }
}
