'use strict'

const { contextBridge, ipcRenderer } = require('electron')

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args)
const listen = (channel, cb) => {
  const handler = (_event, payload) => cb(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const isInternal = location.protocol === 'crunchy:'

if (isInternal) {
  // ---------- внутренние страницы браузера ----------
  const api = {
    on: listen,
    page: location.hostname,
    state: {
      theme: () => invoke('state:theme'),
      request: () => invoke('state:request')
    },
    tabs: {
      create: (url, opts) => invoke('tabs:new', url, opts),
      close: (id) => invoke('tabs:close', id),
      activate: (id) => invoke('tabs:activate', id)
    },
    nav: {
      go: (input) => invoke('nav:go', input),
      back: () => invoke('nav:back'),
      forward: () => invoke('nav:forward'),
      reload: () => invoke('nav:reload'),
      home: () => invoke('nav:home')
    },
    ui: {
      chromeExtra: (px) => invoke('ui:chrome-extra', px),
      focusPage: () => invoke('ui:focus-page'),
      menu: (point) => invoke('ui:menu', point)
    },
    settings: {
      all: () => invoke('settings:all'),
      set: (key, value) => invoke('settings:set', key, value)
    },
    proxy: {
      test: () => invoke('proxy:test'),
      state: () => invoke('proxy:state'),
      info: () => invoke('net:info')
    },

    importData: {
      yandex: () => invoke('import:yandex'),
      passwordsCsv: () => invoke('import:passwords-csv')
    },

    defaultBrowser: {
      status: () => invoke('default:status'),
      make: () => invoke('default:make')
    },
    history: {
      list: (q) => invoke('history:list', q),
      remove: (id) => invoke('history:remove', id),
      clear: () => invoke('history:clear')
    },
    bookmarks: {
      list: () => invoke('bookmarks:list'),
      toggle: (payload) => invoke('bookmarks:toggle', payload),
      remove: (id) => invoke('bookmarks:remove', id)
    },
    downloads: {
      list: () => invoke('downloads:list'),
      action: (id, what) => invoke('downloads:action', id, what),
      clear: () => invoke('downloads:clear'),
      openFolder: () => invoke('downloads:open-folder'),
      chooseFolder: () => invoke('downloads:choose-folder')
    },
    passwords: {
      list: () => invoke('passwords:list'),
      remove: (id) => invoke('passwords:remove', id),
      reveal: (id) => invoke('passwords:reveal', id),
      clear: () => invoke('passwords:clear'),
      available: () => invoke('passwords:available')
    },
    extensions: {
      list: () => invoke('extensions:list'),
      installFolder: () => invoke('extensions:install-folder'),
      installCrx: () => invoke('extensions:install-crx'),
      installById: (id) => invoke('extensions:install-id', id),
      remove: (id) => invoke('extensions:remove', id),
      setEnabled: (id, enabled) => invoke('extensions:set-enabled', id, enabled),
      open: (id, page) => invoke('extensions:open', id, page),
      reveal: (id) => invoke('extensions:reveal', id)
    },
    app: {
      info: () => invoke('app:info'),
      openPage: (name) => invoke('app:open-page', name),
      openProfile: () => invoke('app:open-profile'),
      openExternal: (url) => invoke('app:open-external', url)
    },
    data: {
      clearCache: () => invoke('data:clear-cache'),
      clearCookies: () => invoke('data:clear-cookies'),
      clearAll: () => invoke('data:clear-all')
    }
  }
  contextBridge.exposeInMainWorld('crunchy', api)
} else {
  // ---------- автозаполнение паролей на обычных сайтах ----------
  const origin = () => location.origin

  function setValue(el, value) {
    try {
      const proto =
        el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set
      setter.call(el, value)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    } catch {
      el.value = value
    }
  }

  function inputType(el) {
    return (el.getAttribute('type') || 'text').toLowerCase()
  }

  function usernameFieldFor(pw) {
    const scope = pw.form || pw.parentElement
    if (!scope) return null
    const inputs = [...scope.querySelectorAll('input')]
    const idx = inputs.indexOf(pw)
    for (let i = idx - 1; i >= 0; i--) {
      const el = inputs[i]
      const t = inputType(el)
      if (t === 'text' || t === 'email' || t === 'tel') {
        const hint = `${el.name || ''} ${el.id || ''} ${el.autocomplete || ''}`
        if (/user|login|email|mail|phone|tel|account|логин|почт/i.test(hint)) return el
      }
    }
    for (let i = idx - 1; i >= 0; i--) {
      const el = inputs[i]
      const t = inputType(el)
      if (t === 'text' || t === 'email' || t === 'tel') return el
    }
    return null
  }

  function reportPassword(form) {
    try {
      const pw = form.querySelector('input[type="password"]')
      if (!pw || !pw.value || pw.value.length < 1) return
      const user = usernameFieldFor(pw)
      invoke('pw:capture', {
        origin: origin(),
        username: user ? user.value : '',
        password: pw.value
      }).catch(() => {})
    } catch {}
  }

  document.addEventListener(
    'submit',
    (event) => {
      const form = event.target
      if (form instanceof HTMLFormElement) reportPassword(form)
    },
    true
  )

  // формы без <form> (SPA): Enter в поле пароля
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Enter') return
      const el = event.target
      if (!(el instanceof HTMLInputElement) || inputType(el) !== 'password') return
      const form = el.form || el.closest('form') || el.parentElement
      if (form) setTimeout(() => reportPassword(form), 350)
    },
    true
  )

  const asked = new WeakSet()

  document.addEventListener(
    'focusin',
    async (event) => {
      const el = event.target
      if (!(el instanceof HTMLInputElement)) return
      const t = inputType(el)
      const isPw = t === 'password'
      const isUser = t === 'text' || t === 'email' || t === 'tel'
      if (!isPw && !isUser) return
      if (asked.has(el)) return
      asked.add(el)
      try {
        const creds = await invoke('pw:for-origin', origin())
        if (!creds || !creds.length) return
        const cred = creds[0]
        const pwField = isPw ? el : (el.form || el.parentElement)?.querySelector('input[type="password"]')
        if (!pwField) return
        const userField = isPw ? usernameFieldFor(el) : el
        if (userField && !userField.value) setValue(userField, cred.username || '')
        if (pwField && !pwField.value) setValue(pwField, cred.password || '')
      } catch {}
    },
    true
  )

  // ---------- пропуск рекламы на YouTube ----------
  const isYouTube = /(^|\.)youtube\.com$/i.test(location.hostname)

  function startYoutubeAdSkip() {
    let mutedByUs = false
    setInterval(() => {
      const player = document.querySelector('.html5-video-player')
      if (!player) return
      const adShowing =
        player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting')
      const video = player.querySelector('video.html5-main-video') || player.querySelector('video')

      if (!adShowing) {
        if (mutedByUs && video) {
          video.muted = false
          mutedByUs = false
        }
        return
      }

      const skip = player.querySelector(
        '.ytp-ad-skip-button, .ytp-skip-ad-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button-slot button'
      )
      if (skip) {
        skip.click()
        return
      }

      if (video) {
        if (!video.muted) {
          video.muted = true
          mutedByUs = true
        }
        const duration = video.duration
        if (Number.isFinite(duration) && duration > 0) {
          video.currentTime = Math.max(0, duration - 0.15)
        } else {
          video.currentTime = 9999
        }
      }

      const overlay = player.querySelector('.ytp-ad-overlay-close-button')
      if (overlay) overlay.click()
    }, 400)
  }

  if (isYouTube) {
    invoke('settings:all')
      .then((all) => {
        if (all && all.skipYoutubeAds) startYoutubeAdSkip()
      })
      .catch(() => {})
  }
}
