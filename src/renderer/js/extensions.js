'use strict'

const api = window.crunchy
const $ = (id) => document.getElementById(id)

let installed = []
let disabled = []

function renderRow(ext, isDisabled) {
  const row = document.createElement('div')
  row.className = 'row'

  const icon = document.createElement('div')
  icon.className = 'icon'
  if (ext.icon) {
    const img = document.createElement('img')
    img.src = ext.icon
    icon.appendChild(img)
  } else {
    icon.textContent = UI.letter(ext.name)
  }
  row.appendChild(icon)

  const grow = document.createElement('div')
  grow.className = 'grow'

  const titleLine = document.createElement('div')
  titleLine.className = 'title'
  titleLine.style.display = 'flex'
  titleLine.style.alignItems = 'center'
  titleLine.style.gap = '8px'

  const name = document.createElement('span')
  name.textContent = ext.name || ext.id
  titleLine.appendChild(name)

  if (ext.version) {
    const v = document.createElement('span')
    v.className = 'tag'
    v.textContent = `v${ext.version}`
    titleLine.appendChild(v)
  }
  if (ext.manifestVersion === 3) {
    const mv = document.createElement('span')
    mv.className = 'tag'
    mv.textContent = 'MV3'
    titleLine.appendChild(mv)
  }
  if (isDisabled) {
    const off = document.createElement('span')
    off.className = 'tag warn'
    off.textContent = 'выключено'
    titleLine.appendChild(off)
  }

  grow.appendChild(titleLine)

  const sub = document.createElement('div')
  sub.className = 'sub'
  sub.textContent = ext.description || ext.id
  grow.appendChild(sub)
  row.appendChild(grow)

  const actions = document.createElement('div')
  actions.className = 'actions'
  actions.style.opacity = '1'

  const toggle = document.createElement('div')
  toggle.className = 'switch'
  toggle.setAttribute('aria-checked', isDisabled ? 'false' : 'true')
  toggle.title = isDisabled ? 'Включить' : 'Выключить'
  toggle.addEventListener('click', async () => {
    const res = await api.extensions.setEnabled(ext.id, isDisabled)
    if (res && res.ok === false) UI.toast(res.error || 'Не получилось')
    load()
  })
  actions.appendChild(toggle)

  if (!isDisabled) {
    if (ext.optionsPage) {
      const opts = document.createElement('button')
      opts.className = 'icon-btn'
      opts.title = 'Настройки расширения'
      opts.innerHTML = UI.icon('star')
      opts.addEventListener('click', () => api.extensions.open(ext.id, ext.optionsPage))
      actions.appendChild(opts)
    }

    const folder = document.createElement('button')
    folder.className = 'icon-btn'
    folder.title = 'Показать папку'
    folder.innerHTML = UI.icon('folder')
    folder.addEventListener('click', () => api.extensions.reveal(ext.id))
    actions.appendChild(folder)
  }

  const del = document.createElement('button')
  del.className = 'icon-btn'
  del.title = 'Удалить'
  del.innerHTML = UI.icon('trash')
  del.addEventListener('click', async () => {
    await api.extensions.remove(ext.id)
    load()
  })
  actions.appendChild(del)

  row.appendChild(actions)
  return row
}

function render() {
  const list = $('list')
  list.innerHTML = ''
  const total = installed.length + disabled.length
  $('summary').textContent = total
    ? `${total} ${UI.plural(total, 'расширение', 'расширения', 'расширений')}`
    : 'Пусто'

  if (!total) {
    list.innerHTML = `<div class="empty-state">
      <div class="big">Расширений нет</div>
      <div>Поставьте из Chrome Web Store по ID, из .crx или распакованной папкой</div>
    </div>`
    return
  }

  for (const ext of installed) list.appendChild(renderRow(ext, false))
  for (const ext of disabled) list.appendChild(renderRow(ext, true))
}

async function load() {
  const data = (await api.extensions.list()) || {}
  installed = data.installed || []
  disabled = data.disabled || []
  render()
}

$('fromFolder').addEventListener('click', async () => {
  const res = await api.extensions.installFolder()
  if (res && res.ok) UI.toast(`Установлено: ${res.name || res.id}`)
  else if (res && res.error) UI.toast(res.error)
  load()
})

$('fromFile').addEventListener('click', async () => {
  const res = await api.extensions.installCrx()
  if (res && res.ok) UI.toast(`Установлено: ${res.name || res.id}`)
  else if (res && res.error) UI.toast(res.error)
  load()
})

$('installById').addEventListener('click', async () => {
  const value = $('extId').value.trim()
  if (!value) return
  const btn = $('installById')
  btn.disabled = true
  btn.textContent = 'Ставлю…'
  const res = await api.extensions.installById(value)
  btn.disabled = false
  btn.textContent = 'Установить'
  if (res && res.ok) {
    UI.toast(`Установлено: ${res.name || res.id}`)
    $('extId').value = ''
  } else {
    UI.toast((res && res.error) || 'Не удалось установить')
  }
  load()
})

$('extId').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') $('installById').click()
})

api.on('theme', (theme) => {
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark'
})

load()
