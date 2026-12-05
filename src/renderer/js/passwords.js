'use strict'

const api = window.crunchy
const $ = (id) => document.getElementById(id)

let items = []
const revealedValues = new Map()

function render() {
  const list = $('list')
  list.innerHTML = ''
  $('summary').textContent = items.length
    ? `${items.length} ${UI.plural(items.length, 'сохранённый вход', 'сохранённых входа', 'сохранённых входов')}`
    : 'Пусто'

  if (!items.length) {
    list.innerHTML = `<div class="empty-state">
      <div class="big">Паролей пока нет</div>
      <div>После входа на сайт браузер предложит сохранить пароль</div>
    </div>`
    return
  }

  for (const item of items) {
    const row = document.createElement('div')
    row.className = 'row'

    const icon = document.createElement('div')
    icon.className = 'icon'
    icon.textContent = UI.letter(UI.host(item.origin) || item.origin)
    row.appendChild(icon)

    const grow = document.createElement('div')
    grow.className = 'grow'
    const title = document.createElement('div')
    title.className = 'title'
    title.textContent = UI.host(item.origin) || item.origin
    const sub = document.createElement('div')
    sub.className = 'sub'
    sub.textContent = item.username || 'без логина'
    grow.appendChild(title)
    grow.appendChild(sub)
    row.appendChild(grow)

    const pass = document.createElement('div')
    pass.className = 'mono'
    pass.style.minWidth = '130px'
    pass.style.textAlign = 'right'
    const shown = revealedValues.get(item.id)
    pass.textContent = shown || '••••••••'
    if (!shown) pass.classList.add('muted')
    row.appendChild(pass)

    const actions = document.createElement('div')
    actions.className = 'actions'
    actions.style.opacity = '1'

    const eye = document.createElement('button')
    eye.className = 'icon-btn'
    eye.title = shown ? 'Скрыть пароль' : 'Показать пароль'
    eye.innerHTML = UI.icon('eye')
    eye.addEventListener('click', async () => {
      if (revealedValues.has(item.id)) {
        revealedValues.delete(item.id)
        render()
        return
      }
      const value = await api.passwords.reveal(item.id)
      revealedValues.set(item.id, value || '—')
      render()
    })
    actions.appendChild(eye)

    const del = document.createElement('button')
    del.className = 'icon-btn'
    del.title = 'Удалить'
    del.innerHTML = UI.icon('trash')
    del.addEventListener('click', async () => {
      await api.passwords.remove(item.id)
      items = items.filter((x) => x.id !== item.id)
      revealedValues.delete(item.id)
      render()
    })
    actions.appendChild(del)

    row.appendChild(actions)
    list.appendChild(row)
  }
}

$('clear').addEventListener('click', () => {
  const backdrop = document.createElement('div')
  backdrop.className = 'modal-backdrop'
  backdrop.innerHTML = `
    <div class="modal">
      <h3>Удалить все пароли?</h3>
      <div class="muted" style="font-size:13px">Восстановить их будет невозможно.</div>
      <div class="modal-actions">
        <button class="btn ghost" id="pCancel">Отмена</button>
        <button class="btn danger" id="pOk">Удалить</button>
      </div>
    </div>`
  document.body.appendChild(backdrop)
  backdrop.querySelector('#pCancel').addEventListener('click', () => backdrop.remove())
  backdrop.querySelector('#pOk').addEventListener('click', async () => {
    await api.passwords.clear()
    backdrop.remove()
    items = []
    render()
    UI.toast('Пароли удалены')
  })
})

api.on('theme', (theme) => {
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark'
})

async function boot() {
  items = (await api.passwords.list()) || []
  render()
}

boot()
