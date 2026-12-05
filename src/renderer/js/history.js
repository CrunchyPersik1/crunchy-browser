'use strict'

const api = window.crunchy
const $ = (id) => document.getElementById(id)

let all = []

function groupByDay(entries) {
  const groups = []
  let current = null
  for (const entry of entries) {
    const label = UI.dayLabel(entry.ts)
    if (!current || current.label !== label) {
      current = { label, items: [] }
      groups.push(current)
    }
    current.items.push(entry)
  }
  return groups
}

function renderRow(entry) {
  const row = document.createElement('div')
  row.className = 'row clickable'

  const icon = document.createElement('div')
  icon.className = 'icon'
  icon.textContent = UI.letter(entry.title || UI.host(entry.url))
  row.appendChild(icon)

  const grow = document.createElement('div')
  grow.className = 'grow'

  const title = document.createElement('div')
  title.className = 'title'
  title.textContent = entry.title || entry.url
  grow.appendChild(title)

  const sub = document.createElement('div')
  sub.className = 'sub'
  sub.textContent = entry.url
  grow.appendChild(sub)

  row.appendChild(grow)

  const time = document.createElement('div')
  time.className = 'tag'
  time.textContent = UI.date(entry.ts)
  row.appendChild(time)

  const actions = document.createElement('div')
  actions.className = 'actions'
  const del = document.createElement('button')
  del.className = 'icon-btn'
  del.title = 'Удалить из истории'
  del.innerHTML = UI.icon('trash')
  del.addEventListener('click', async (e) => {
    e.stopPropagation()
    await api.history.remove(entry.id)
    all = all.filter((x) => x.id !== entry.id)
    render()
  })
  actions.appendChild(del)
  row.appendChild(actions)

  row.addEventListener('click', () => api.nav.go(entry.url))
  return row
}

function render() {
  const content = $('content')
  content.innerHTML = ''
  $('summary').textContent = all.length
    ? `${all.length} ${UI.plural(all.length, 'запись', 'записи', 'записей')}`
    : 'Пусто'

  if (!all.length) {
    content.innerHTML = `<div class="empty-state">
      <div class="big">История пуста</div>
      <div>Здесь появятся страницы, которые вы открываете</div>
    </div>`
    return
  }

  for (const group of groupByDay(all)) {
    const section = document.createElement('div')
    section.className = 'section'
    const h2 = document.createElement('h2')
    h2.textContent = group.label
    section.appendChild(h2)

    const list = document.createElement('div')
    list.className = 'list'
    for (const entry of group.items) list.appendChild(renderRow(entry))
    section.appendChild(list)
    content.appendChild(section)
  }
}

let searchTimer = null

$('q').addEventListener('input', () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(async () => {
    all = (await api.history.list($('q').value)) || []
    render()
  }, 120)
})

$('clear').addEventListener('click', () => {
  const backdrop = document.createElement('div')
  backdrop.className = 'modal-backdrop'
  backdrop.innerHTML = `
    <div class="modal">
      <h3>Очистить всю историю?</h3>
      <div class="muted" style="font-size:13px">Записи о посещённых страницах будут удалены. Закладки и пароли останутся.</div>
      <div class="modal-actions">
        <button class="btn ghost" id="hCancel">Отмена</button>
        <button class="btn danger" id="hOk">Очистить</button>
      </div>
    </div>`
  document.body.appendChild(backdrop)
  backdrop.querySelector('#hCancel').addEventListener('click', () => backdrop.remove())
  backdrop.querySelector('#hOk').addEventListener('click', async () => {
    await api.history.clear()
    backdrop.remove()
    all = []
    render()
    UI.toast('История очищена')
  })
})

api.on('theme', (theme) => {
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark'
})

async function boot() {
  all = (await api.history.list('')) || []
  render()
}

boot()
