'use strict'

const api = window.crunchy
const $ = (id) => document.getElementById(id)

const CHIPS = [
  { id: 'google', name: 'Google' },
  { id: 'ddg', name: 'DuckDuckGo' },
  { id: 'youtube', name: 'YouTube' }
]

let settings = {}
let tiles = []

function normalizeUrl(input) {
  const text = String(input || '').trim()
  if (!text) return ''
  if (/^[a-z]+:\/\//i.test(text)) return text
  if (/^[\w-]+(\.[\w-]+)+/.test(text)) return `https://${text}`
  return ''
}

function renderChips() {
  const box = $('chips')
  box.innerHTML = ''
  for (const chip of CHIPS) {
    const btn = document.createElement('button')
    btn.className = 'chip' + (settings.engine === chip.id ? ' on' : '')
    btn.type = 'button'
    btn.innerHTML = '<span class="dot"></span>'
    const label = document.createElement('span')
    label.textContent = chip.name
    btn.appendChild(label)
    btn.addEventListener('click', async () => {
      settings = await api.settings.set('engine', chip.id)
      renderChips()
      $('q').focus()
    })
    box.appendChild(btn)
  }
}

function renderTiles() {
  const box = $('tiles')
  box.innerHTML = ''
  tiles = Array.isArray(settings.tiles) ? settings.tiles.slice() : []

  tiles.forEach((tile, index) => {
    const node = document.createElement('div')
    node.className = 'tile'
    node.title = tile.url

    const glyph = document.createElement('div')
    glyph.className = 'glyph'
    glyph.textContent = UI.letter(tile.title || UI.host(tile.url))
    node.appendChild(glyph)

    const label = document.createElement('div')
    label.className = 'label'
    label.textContent = tile.title || UI.host(tile.url)
    node.appendChild(label)

    const del = document.createElement('button')
    del.className = 'del'
    del.type = 'button'
    del.title = 'Удалить'
    del.innerHTML =
      '<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'
    del.addEventListener('click', async (e) => {
      e.stopPropagation()
      const next = tiles.filter((_, i) => i !== index)
      settings = await api.settings.set('tiles', next)
      renderTiles()
    })
    node.appendChild(del)

    node.addEventListener('click', () => {
      if (tile.url) api.nav.go(tile.url)
    })
    box.appendChild(node)
  })

  const add = document.createElement('div')
  add.className = 'tile add'
  add.innerHTML = '<div class="glyph">+</div><div class="label">Добавить</div>'
  add.addEventListener('click', openTileModal)
  box.appendChild(add)
}

function openTileModal() {
  const backdrop = document.createElement('div')
  backdrop.className = 'modal-backdrop'
  backdrop.innerHTML = `
    <div class="modal">
      <h3>Новая плитка</h3>
      <div class="field">
        <label>Название</label>
        <input class="input" id="tileTitle" placeholder="Например, YouTube" />
      </div>
      <div class="field">
        <label>Адрес</label>
        <input class="input" id="tileUrl" placeholder="youtube.com" />
      </div>
      <div class="modal-actions">
        <button class="btn ghost" id="tileCancel">Отмена</button>
        <button class="btn primary" id="tileSave">Добавить</button>
      </div>
    </div>`

  document.body.appendChild(backdrop)
  const title = backdrop.querySelector('#tileTitle')
  const url = backdrop.querySelector('#tileUrl')
  title.focus()

  const close = () => backdrop.remove()
  const save = async () => {
    const rawUrl = url.value.trim()
    const finalUrl = normalizeUrl(rawUrl) || (rawUrl ? `https://${rawUrl}` : '')
    if (!finalUrl) {
      url.focus()
      return
    }
    const name = title.value.trim() || UI.host(finalUrl)
    const next = [...tiles, { title: name, url: finalUrl }]
    settings = await api.settings.set('tiles', next)
    close()
    renderTiles()
  }

  backdrop.querySelector('#tileCancel').addEventListener('click', close)
  backdrop.querySelector('#tileSave').addEventListener('click', save)
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) close()
  })
  backdrop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close()
    if (e.key === 'Enter') save()
  })
}

async function renderHints() {
  const box = $('hints')
  box.innerHTML = ''
  const history = (await api.history.list('')) || []
  const recent = history.filter((h) => !h.url.startsWith('crunchy://')).slice(0, 3)

  if (recent.length) {
    for (const item of recent) {
      const node = document.createElement('div')
      node.className = 'hint'
      node.innerHTML = `<span class="ico">${UI.icon('clock')}</span><span class="t"></span><span class="u"></span>`
      node.querySelector('.t').textContent = item.title || item.url
      node.querySelector('.u').textContent = UI.host(item.url)
      node.addEventListener('click', () => api.nav.go(item.url))
      box.appendChild(node)
    }
    return
  }

  const quick = [
    { title: 'Настройки браузера', hint: 'Ctrl+,', icon: 'star', page: 'settings' },
    { title: 'История посещений', hint: 'Ctrl+H', icon: 'clock', page: 'history' },
    { title: 'Загрузки', hint: 'Ctrl+J', icon: 'download', page: 'downloads' }
  ]
  for (const q of quick) {
    const node = document.createElement('div')
    node.className = 'hint'
    node.innerHTML = `<span class="ico">${UI.icon(q.icon)}</span><span class="t"></span><span class="u"></span>`
    node.querySelector('.t').textContent = q.title
    node.querySelector('.u').textContent = q.hint
    node.addEventListener('click', () => api.nav.go(`crunchy://${q.page}`))
    box.appendChild(node)
  }
}

$('searchForm').addEventListener('submit', (e) => {
  e.preventDefault()
  const value = $('q').value.trim()
  if (!value) return
  api.nav.go(value)
})

document.addEventListener('keydown', (e) => {
  const input = $('q')
  const active = document.activeElement
  // не перехватываем ввод, если фокус уже в поле (например, в окне «Новая плитка»)
  if (active === input) return
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) {
    return
  }
  if (document.querySelector('.modal-backdrop')) return
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (e.key.length === 1 && !e.key.match(/[\u0000-\u001f]/)) {
    input.focus()
  }
})

async function boot() {
  settings = await api.settings.all()
  document.documentElement.dataset.theme = settings.theme === 'light' ? 'light' : 'dark'
  renderChips()
  renderTiles()
  renderHints()
  const input = $('q')
  input.focus()
}

api.on('settings:changed', (next) => {
  settings = next
  document.documentElement.dataset.theme = settings.theme === 'light' ? 'light' : 'dark'
  renderChips()
  renderTiles()
})

api.on('theme', (theme) => {
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark'
})

boot()
