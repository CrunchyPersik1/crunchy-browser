'use strict'

const api = window.crunchy
const $ = (id) => document.getElementById(id)

let items = []

const STATE_TEXT = {
  progressing: 'Загружается',
  paused: 'Приостановлено',
  completed: 'Готово',
  cancelled: 'Отменено',
  interrupted: 'Прервано'
}

function iconFor(name) {
  const ext = String(name || '').split('.').pop().toLowerCase()
  const map = {
    zip: '📦',
    rar: '📦',
    '7z': '📦',
    exe: '⚙️',
    msi: '⚙️',
    pdf: '📄',
    doc: '📄',
    docx: '📄',
    txt: '📄',
    mp3: '🎵',
    wav: '🎵',
    flac: '🎵',
    mp4: '🎬',
    mkv: '🎬',
    avi: '🎬',
    png: '🖼️',
    jpg: '🖼️',
    jpeg: '🖼️',
    gif: '🖼️',
    webp: '🖼️',
    svg: '🖼️'
  }
  return map[ext] || '📄'
}

function subtitle(item) {
  const total = item.total ? UI.bytes(item.total) : ''
  if (item.state === 'progressing') {
    const got = UI.bytes(item.received)
    const speed = item.speed > 0 ? ` · ${UI.bytes(item.speed)}/с` : ''
    return `${got}${total ? ` из ${total}` : ''}${speed}`
  }
  if (item.state === 'paused') return `Пауза · ${UI.bytes(item.received)}${total ? ` из ${total}` : ''}`
  if (item.state === 'completed') return `${total || UI.bytes(item.received)} · ${UI.date(item.finishedAt || item.startedAt)}`
  if (item.state === 'interrupted') return 'Соединение прервано'
  if (item.state === 'cancelled') return 'Отменено'
  return ''
}

function actionButton(label, id, what, extraClass) {
  const btn = document.createElement('button')
  btn.className = `btn small ${extraClass || ''}`
  btn.textContent = label
  btn.addEventListener('click', () => api.downloads.action(id, what))
  return btn
}

function render() {
  const list = $('list')
  list.innerHTML = ''

  if (!items.length) {
    list.innerHTML = `<div class="empty-state">
      <div class="big">Пока ничего не скачано</div>
      <div>Файлы, которые вы скачаете, появятся здесь</div>
    </div>`
    $('summary').textContent = 'Пусто'
    return
  }

  const active = items.filter((i) => i.state === 'progressing').length
  $('summary').textContent = active ? `${active} в процессе · всего ${items.length}` : `Всего ${items.length}`

  for (const item of items) {
    const row = document.createElement('div')
    row.className = 'row'

    const icon = document.createElement('div')
    icon.className = 'icon'
    icon.textContent = iconFor(item.filename)
    icon.style.fontSize = '15px'
    row.appendChild(icon)

    const grow = document.createElement('div')
    grow.className = 'grow'
    const title = document.createElement('div')
    title.className = 'title'
    title.textContent = item.filename || 'Файл'
    grow.appendChild(title)

    const sub = document.createElement('div')
    sub.className = 'sub'
    sub.textContent = subtitle(item)
    grow.appendChild(sub)

    if (item.state === 'progressing' || item.state === 'paused') {
      const progress = document.createElement('div')
      progress.className = 'progress'
      const bar = document.createElement('i')
      const pct = item.total ? Math.min(100, (item.received / item.total) * 100) : 6
      bar.style.width = `${pct}%`
      progress.appendChild(bar)
      grow.appendChild(progress)
    }

    row.appendChild(grow)

    const actions = document.createElement('div')
    actions.className = 'actions'
    actions.style.opacity = '1'

    if (item.state === 'progressing') {
      actions.appendChild(actionButton('Пауза', item.id, 'pause'))
      actions.appendChild(actionButton('Отмена', item.id, 'cancel', 'ghost'))
    } else if (item.state === 'paused') {
      actions.appendChild(actionButton('Продолжить', item.id, 'resume', 'primary'))
      actions.appendChild(actionButton('Отмена', item.id, 'cancel', 'ghost'))
    } else if (item.state === 'completed') {
      actions.appendChild(actionButton('Открыть', item.id, 'open'))
      actions.appendChild(actionButton('В папке', item.id, 'show', 'ghost'))
      actions.appendChild(actionButton('Убрать', item.id, 'remove', 'ghost'))
    } else {
      actions.appendChild(actionButton('Убрать', item.id, 'remove', 'ghost'))
    }

    row.appendChild(actions)
    list.appendChild(row)
  }
}

async function load() {
  items = (await api.downloads.list()) || []
  render()
}

$('openFolder').addEventListener('click', () => api.downloads.openFolder())
$('clearList').addEventListener('click', async () => {
  await api.downloads.clear()
  load()
})

api.on('downloads:changed', (list) => {
  items = list || []
  render()
})

api.on('theme', (theme) => {
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark'
})

load()
setInterval(() => {
  if (items.some((i) => i.state === 'progressing')) load()
}, 900)
