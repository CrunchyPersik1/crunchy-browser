'use strict'

const api = window.crunchy
const $ = (id) => document.getElementById(id)

// платформа нужна CSS: на Linux нет накладки с кнопками окна
document.body.dataset.platform = api.platform || ''

// в полноэкранном режиме панель убираем целиком — иначе она висит поверх видео
api.on('fullscreen', (on) => {
  document.body.classList.toggle('fullscreen', !!on)
})

const el = {
  tabs: $('tabs'),
  newTab: $('newTab'),
  back: $('back'),
  forward: $('forward'),
  reload: $('reload'),
  reloadIcon: $('reloadIcon'),
  stopIcon: $('stopIcon'),
  home: $('home'),
  omnibox: $('omnibox'),
  url: $('url'),
  sec: $('sec'),
  star: $('star'),
  extList: $('extList'),
  downloads: $('downloads'),
  menu: $('menu'),
  extra: $('extra')
}

let state = { tabs: [], activeId: null, active: null, extensions: [] }
let lastExtensions = []
let lastExtJson = ''
let lastSecHtml = ''
let omni = { items: [], index: -1, open: false }
let findState = { open: false, text: '', matches: 0, active: 0 }
let pwOffer = null
let editing = false
let toastTimer = null

/* ---------------- утилиты ---------------- */

function prettyUrl(url) {
  if (!url) return ''
  if (url === 'crunchy://newtab') return ''
  return url
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function toast(text) {
  let node = document.querySelector('.toast')
  if (!node) {
    node = document.createElement('div')
    node.className = 'toast'
    document.body.appendChild(node)
  }
  node.textContent = text
  requestAnimationFrame(() => node.classList.add('show'))
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => node.classList.remove('show'), 2200)
}

function debounce(fn, ms) {
  let t
  return (...args) => {
    clearTimeout(t)
    t = setTimeout(() => fn(...args), ms)
  }
}

/* ---------------- вкладки ---------------- */

function createTabNode(tab) {
  const node = document.createElement('div')
  node.className = 'tab'
  node.dataset.id = tab.id
  node.innerHTML = `
    <img class="fav" alt="" />
    <div class="fav-fallback" style="display:none"></div>
    <div class="t-spinner spinner" style="display:none"></div>
    <span class="t-title"></span>
    <button class="t-close" title="Закрыть вкладку">
      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>`
  node.querySelector('.t-close').addEventListener('click', (e) => {
    e.stopPropagation()
    api.tabs.close(tab.id)
  })
  node.addEventListener('mousedown', (e) => {
    if (e.button === 1) {
      e.preventDefault()
      api.tabs.close(tab.id)
      return
    }
    if (e.button === 0) startDrag(e, tab.id)
  })
  node.addEventListener('click', () => api.tabs.activate(tab.id))
  node.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    api.tabs.menu(tab.id, { x: e.clientX, y: e.clientY })
  })
  return node
}

function updateTabNode(node, tab) {
  node.classList.toggle('active', tab.id === state.activeId)
  node.classList.toggle('audible', !!tab.audible)
  node.title = tab.title || tab.url

  const fav = node.querySelector('.fav')
  const fb = node.querySelector('.fav-fallback')
  const spinner = node.querySelector('.t-spinner')

  if (tab.loading) {
    spinner.style.display = 'block'
    fav.style.display = 'none'
    fb.style.display = 'none'
  } else if (tab.favicon) {
    spinner.style.display = 'none'
    fav.style.display = 'block'
    fb.style.display = 'none'
    if (fav.src !== tab.favicon) fav.src = tab.favicon
  } else {
    spinner.style.display = 'none'
    fav.style.display = 'none'
    fb.style.display = 'grid'
    fb.textContent = (hostOf(tab.url) || tab.title || '?').charAt(0)
  }

  const title = node.querySelector('.t-title')
  if (title.textContent !== tab.title) title.textContent = tab.title || 'Новая вкладка'
}

function renderTabs() {
  const existing = new Map()
  for (const node of [...el.tabs.children]) existing.set(node.dataset.id, node)

  for (const tab of state.tabs) {
    let node = existing.get(tab.id)
    if (!node) {
      node = createTabNode(tab)
      // появление: стартуем с нуля и на следующем кадре отпускаем в естественный вид
      node.classList.add('tab-enter')
      requestAnimationFrame(() => {
        requestAnimationFrame(() => node.classList.remove('tab-enter'))
      })
      existing.delete(tab.id)
    } else {
      existing.delete(tab.id)
    }
    updateTabNode(node, tab)
    el.tabs.appendChild(node)
  }

  // исчезновение: сначала анимация, потом убираем из DOM
  for (const node of existing.values()) {
    if (node.classList.contains('tab-leave')) continue
    node.classList.add('tab-leave')
    node.classList.remove('active')
    setTimeout(() => node.remove(), 160)
  }
}

/* перетаскивание вкладок */
let drag = null

function startDrag(event, id) {
  if (event.button !== 0) return
  const node = event.currentTarget
  const strip = el.tabs.getBoundingClientRect()
  drag = { id, startX: event.clientX, moved: false, torn: false }

  const onMove = (e) => {
    if (!drag || drag.torn) return
    if (!drag.moved && Math.abs(e.clientX - drag.startX) > 6) drag.moved = true

    // утащили вниз за пределы полосы — отрываем вкладку в новое окно
    if (drag.moved && e.clientY > strip.bottom + 18) {
      drag.torn = true
      node.classList.add('torn')
      api.tabs.tearOff(drag.id, e.screenX, e.screenY)
      cleanup()
      drag = null
      return
    }

    if (!drag.moved) return
    node.classList.add('dragging')
    const nodes = [...el.tabs.children]
    const index = nodes.indexOf(node)
    for (const other of nodes) {
      if (other === node) continue
      const rect = other.getBoundingClientRect()
      const mid = rect.left + rect.width / 2
      const otherIndex = nodes.indexOf(other)
      if (e.clientX < mid && otherIndex < index) {
        el.tabs.insertBefore(node, other)
        break
      }
      if (e.clientX > mid && otherIndex > index) {
        el.tabs.insertBefore(node, other.nextSibling)
        break
      }
    }
  }

  const cleanup = () => {
    document.removeEventListener('mousemove', onMove)
    document.removeEventListener('mouseup', onUp)
    node.classList.remove('dragging')
  }

  const onUp = () => {
    cleanup()
    if (drag && drag.moved && !drag.torn) {
      const index = [...el.tabs.children].indexOf(node)
      api.tabs.move(drag.id, index)
    }
    drag = null
  }

  document.addEventListener('mousemove', onMove)
  document.addEventListener('mouseup', onUp)
}

/* ---------------- панель ---------------- */

function renderToolbar() {
  const a = state.active
  el.back.disabled = !a || !a.canBack
  el.forward.disabled = !a || !a.canForward
  const loading = !!(a && a.loading)
  el.reloadIcon.style.display = loading ? 'none' : 'block'
  el.stopIcon.style.display = loading ? 'block' : 'none'
  el.reload.title = loading ? 'Остановить' : 'Обновить (Ctrl+R)'

  el.star.classList.toggle('on', !!(a && a.bookmarked))
  el.star.title = a && a.bookmarked ? 'Убрать из закладок' : 'Добавить в закладки (Ctrl+D)'

  if (a) {
    const secure = a.secure
    el.sec.classList.toggle('insecure', !secure && !a.internal)
    el.sec.title = a.internal
      ? 'Внутренняя страница'
      : secure
        ? 'Соединение защищено'
        : 'Соединение не защищено'
    const secHtml = a.internal
      ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M4 12h16"/><path d="M12 4a14 14 0 0 1 0 16 14 14 0 0 1 0-16"/></svg>`
      : secure
        ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="10" width="14" height="10" rx="2.5"/><path d="M8.5 10V8a3.5 3.5 0 0 1 7 0v2"/></svg>`
        : `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4.5l8.5 15H3.5z"/><path d="M12 10v4"/><path d="M12 17.2v.1"/></svg>`
    if (secHtml !== lastSecHtml) {
      lastSecHtml = secHtml
      el.sec.innerHTML = secHtml
    }
  }

  if (!editing && document.activeElement !== el.url) {
    el.url.value = a ? prettyUrl(a.url) : ''
  }
}

function renderExtensions() {
  const list = state.extensions || []
  if (!list.length) {
    el.extList.innerHTML = ''
    return
  }
  el.extList.innerHTML = ''
  for (const ext of list) {
    const btn = document.createElement('button')
    btn.className = 'ext-btn'
    btn.title = ext.name
    if (ext.icon) {
      const img = document.createElement('img')
      img.src = ext.icon
      img.alt = ''
      btn.appendChild(img)
    } else {
      const span = document.createElement('span')
      span.className = 'ext-fallback'
      span.textContent = (ext.name || '?').charAt(0)
      btn.appendChild(span)
    }
    btn.addEventListener('click', () => {
      const rect = btn.getBoundingClientRect()
      if (window.browserAction && window.browserAction.activate) {
        window.browserAction.activate('persist:crunchy', {
          eventType: 'click',
          extensionId: ext.id,
          tabId: -1,
          anchorRect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
        })
      } else {
        api.app.openPage('extensions')
      }
    })
    el.extList.appendChild(btn)
  }
}

/* ---------------- омнибокс ---------------- */

async function queryOmni(text) {
  if (!text.trim()) {
    omni.items = []
    omni.index = -1
    api.omni.hide()
    return
  }
  const rect = el.omnibox.getBoundingClientRect()
  const res = await api.omni.query(text, {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height)
  })
  omni.items = (res && res.items) || []
  omni.index = omni.items.length ? 0 : -1
  omni.open = omni.items.length > 0
  if (omni.index >= 0) api.omni.highlight(omni.index)
}

function hideOmni() {
  omni.open = false
  omni.items = []
  omni.index = -1
  api.omni.hide()
}

function commitOmni() {
  const item = omni.index >= 0 ? omni.items[omni.index] : null
  const text = el.url.value
  hideOmni()
  el.url.blur()
  if (item) api.omni.commit({ item })
  else if (text.trim()) api.omni.commit({ text })
  api.ui.focusPage()
}

el.url.addEventListener('focus', () => {
  editing = true
  el.omnibox.classList.add('focused')
  el.url.select()
})

el.url.addEventListener('blur', () => {
  editing = false
  el.omnibox.classList.remove('focused')
  // пауза, чтобы клик по строке подсказки успел дойти до окна-попапа
  setTimeout(() => {
    if (document.activeElement !== el.url) hideOmni()
  }, 220)
  renderToolbar()
})

el.url.addEventListener('input', debounce(() => queryOmni(el.url.value), 90))

el.url.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    if (!omni.items.length) return
    omni.index = Math.min(omni.items.length - 1, omni.index + 1)
    api.omni.highlight(omni.index)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    if (!omni.items.length) return
    omni.index = Math.max(0, omni.index - 1)
    api.omni.highlight(omni.index)
  } else if (e.key === 'Enter') {
    e.preventDefault()
    commitOmni()
  } else if (e.key === 'Escape') {
    e.preventDefault()
    hideOmni()
    el.url.blur()
  }
})

/* ---------------- кнопки ---------------- */

el.back.addEventListener('click', () => api.nav.back())
el.forward.addEventListener('click', () => api.nav.forward())
el.reload.addEventListener('click', () => {
  if (state.active && state.active.loading) api.nav.stop()
  else api.nav.reload()
})
el.home.addEventListener('click', () => api.nav.home())

el.newTab.addEventListener('click', async () => {
  await api.tabs.create('crunchy://newtab')
  el.url.focus()
})

el.star.addEventListener('click', async () => {
  const a = state.active
  if (!a || !a.url) return
  const res = await api.bookmarks.toggle({
    url: a.url,
    title: a.title,
    favicon: (state.tabs.find((t) => t.id === state.activeId) || {}).favicon
  })
  toast(res && res.added ? 'Добавлено в закладки' : 'Убрано из закладок')
})

el.downloads.addEventListener('click', () => api.app.openPage('downloads'))

el.menu.addEventListener('click', () => {
  const rect = el.menu.getBoundingClientRect()
  api.ui.menu({ x: Math.round(Math.max(8, rect.right - 250)), y: Math.round(rect.bottom + 2) })
})

window.addEventListener('resize', () => {
  if (omni.open) {
    const rect = el.omnibox.getBoundingClientRect()
    api.omni.reposition({
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height)
    })
  }
})

/* ---------------- доп. полоса ---------------- */

function syncExtra() {
  const h = el.extra.offsetHeight
  api.ui.chromeExtra(h)
}

function renderExtra() {
  el.extra.innerHTML = ''

  if (findState.open) {
    const bar = document.createElement('div')
    bar.className = 'bar find-bar'
    bar.innerHTML = `
      <input class="find-input" id="findInput" placeholder="Найти на странице" />
      <span class="find-count" id="findCount">0/0</span>
      <button class="icon-btn" id="findPrev" title="Предыдущее (Shift+Enter)">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 14l6-6 6 6"/></svg>
      </button>
      <button class="icon-btn" id="findNext" title="Следующее (Enter)">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 10l6 6 6-6"/></svg>
      </button>
      <button class="icon-btn" id="findClose" title="Закрыть (Esc)">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </button>`
    el.extra.appendChild(bar)

    const input = bar.querySelector('#findInput')
    input.value = findState.text
    input.addEventListener('input', () => {
      findState.text = input.value
      if (input.value) api.find.start(input.value, true)
      else api.find.stop()
    })
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        api.find.next(findState.text, !e.shiftKey)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        closeFind()
      }
    })
    bar.querySelector('#findPrev').addEventListener('click', () => api.find.next(findState.text, false))
    bar.querySelector('#findNext').addEventListener('click', () => api.find.next(findState.text, true))
    bar.querySelector('#findClose').addEventListener('click', () => closeFind())
    setTimeout(() => {
      input.focus()
      input.select()
    }, 0)
  }

  if (pwOffer) {
    const bar = document.createElement('div')
    bar.className = 'bar info'
    const origin = (() => {
      try {
        return new URL(pwOffer.origin).hostname.replace(/^www\./, '')
      } catch {
        return pwOffer.origin
      }
    })()
    bar.innerHTML = `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="5" y="10" width="14" height="10" rx="2.5"/><path d="M8.5 10V8a3.5 3.5 0 0 1 7 0v2"/>
      </svg>
      <span class="bar-text">Сохранить пароль для <b class="pw-origin"></b><span class="pw-user"></span>?</span>
      <button class="btn small primary" id="pwSave">Сохранить</button>
      <button class="btn small ghost" id="pwDismiss">Не сейчас</button>`
    // текст из страницы — только через textContent, никакого innerHTML
    bar.querySelector('.pw-origin').textContent = origin
    bar.querySelector('.pw-user').textContent = pwOffer.username ? ` (${pwOffer.username})` : ''
    el.extra.appendChild(bar)
    bar.querySelector('#pwSave').addEventListener('click', async () => {
      await api.passwords.resolve(pwOffer.id, true)
      pwOffer = null
      renderExtra()
      toast('Пароль сохранён')
    })
    bar.querySelector('#pwDismiss').addEventListener('click', async () => {
      await api.passwords.resolve(pwOffer.id, false)
      pwOffer = null
      renderExtra()
    })
  }

  syncExtra()
}

function openFind() {
  findState.open = true
  renderExtra()
}

function closeFind() {
  findState.open = false
  findState.text = ''
  api.find.stop()
  renderExtra()
  api.ui.focusPage()
}

/* ---------------- события из главного процесса ---------------- */

api.on('state', (payload) => {
  if (payload.extensions) {
    lastExtensions = payload.extensions
    const json = JSON.stringify(lastExtensions)
    if (json !== lastExtJson) {
      lastExtJson = json
      state.extensions = lastExtensions
      renderExtensions()
    }
  }
  state = { ...payload, extensions: lastExtensions }
  renderTabs()
  renderToolbar()
  el.downloads.classList.toggle('badge-dot', payload.downloadsActive > 0)
})

api.on('theme', (theme) => {
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark'
})

api.on('focus-omnibox', () => {
  el.url.focus()
  el.url.select()
})

api.on('find:open', () => openFind())

api.on('find:result', (result) => {
  findState.matches = result.matches || 0
  findState.active = result.active || 0
  const node = document.getElementById('findCount')
  if (node) node.textContent = `${findState.active}/${findState.matches}`
})

api.on('bookmark:add', async () => {
  const a = state.active
  if (!a || !a.url) return
  const res = await api.bookmarks.toggle({ url: a.url, title: a.title })
  toast(res && res.added ? 'Добавлено в закладки' : 'Убрано из закладок')
})

api.on('password:offer', (payload) => {
  pwOffer = payload
  renderExtra()
})

api.on('password:saved', () => {})

api.on('escape', () => {
  if (findState.open) closeFind()
  else if (omni.open) hideOmni()
})

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && findState.open) {
    e.preventDefault()
    closeFind()
  }
})

/* старт */
api.state.theme().then((t) => {
  document.documentElement.dataset.theme = t === 'light' ? 'light' : 'dark'
})
api.state.request()
renderExtra()
