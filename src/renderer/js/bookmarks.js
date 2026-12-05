'use strict'

const api = window.crunchy
const $ = (id) => document.getElementById(id)

let items = []

function render() {
  const list = $('list')
  list.innerHTML = ''
  $('summary').textContent = items.length
    ? `${items.length} ${UI.plural(items.length, 'закладка', 'закладки', 'закладок')}`
    : 'Пусто'

  if (!items.length) {
    list.innerHTML = `<div class="empty-state">
      <div class="big">Закладок пока нет</div>
      <div>Нажмите звёздочку в адресной строке или Ctrl+D на нужной странице</div>
    </div>`
    return
  }

  for (const item of items) {
    const row = document.createElement('div')
    row.className = 'row clickable'

    const icon = document.createElement('div')
    icon.className = 'icon'
    if (item.favicon && item.favicon.startsWith('data:')) {
      const img = document.createElement('img')
      img.src = item.favicon
      icon.appendChild(img)
    } else {
      icon.textContent = UI.letter(item.title || UI.host(item.url))
    }
    row.appendChild(icon)

    const grow = document.createElement('div')
    grow.className = 'grow'
    const title = document.createElement('div')
    title.className = 'title'
    title.textContent = item.title || item.url
    const sub = document.createElement('div')
    sub.className = 'sub'
    sub.textContent = item.url
    grow.appendChild(title)
    grow.appendChild(sub)
    row.appendChild(grow)

    const actions = document.createElement('div')
    actions.className = 'actions'

    const openNew = document.createElement('button')
    openNew.className = 'icon-btn'
    openNew.title = 'Открыть в новой вкладке'
    openNew.innerHTML = UI.icon('open')
    openNew.addEventListener('click', (e) => {
      e.stopPropagation()
      api.tabs.create(item.url)
    })
    actions.appendChild(openNew)

    const del = document.createElement('button')
    del.className = 'icon-btn'
    del.title = 'Удалить закладку'
    del.innerHTML = UI.icon('trash')
    del.addEventListener('click', async (e) => {
      e.stopPropagation()
      await api.bookmarks.remove(item.id)
      items = items.filter((x) => x.id !== item.id)
      render()
    })
    actions.appendChild(del)

    row.appendChild(actions)
    row.addEventListener('click', () => api.nav.go(item.url))
    list.appendChild(row)
  }
}

$('toNewTab').addEventListener('click', () => api.nav.go('crunchy://newtab'))

api.on('theme', (theme) => {
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark'
})

async function boot() {
  items = (await api.bookmarks.list()) || []
  render()
}

boot()
