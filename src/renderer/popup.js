'use strict'

const list = document.getElementById('list')
let items = []
let active = -1

const ICONS = {
  search:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>',
  suggest:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>',
  history:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4.5v4.8h4.8"/><path d="M12 8v4.3l3 1.8"/></svg>',
  url: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg>'
}

const KIND_LABEL = {
  search: 'Поиск',
  suggest: 'Подсказка',
  history: 'История',
  url: 'Адрес'
}

function render() {
  list.innerHTML = ''
  items.forEach((item, index) => {
    const row = document.createElement('div')
    row.className = 'row' + (index === active ? ' active' : '')
    row.innerHTML = `
      <span class="ico">${ICONS[item.kind] || ICONS.search}</span>
      <span class="txt">
        <span class="title"></span>
        <span class="sub"></span>
      </span>
      <span class="kind">${KIND_LABEL[item.kind] || ''}</span>`
    row.querySelector('.title').textContent = item.title || ''
    row.querySelector('.sub').textContent = item.subtitle || ''
    row.addEventListener('click', () => window.omni.pick(index))
    // только переключаем класс: полная перерисовка убивала элемент под курсором
    // и click не срабатывал (mousedown был, а mouseup уже по другому узлу)
    row.addEventListener('mouseenter', () => setActive(index))
    list.appendChild(row)
  })
}

function setActive(index) {
  active = index
  const rows = list.children
  for (let i = 0; i < rows.length; i++) {
    rows[i].classList.toggle('active', i === index)
  }
}

window.omni.onData((data) => {
  items = data.items || []
  active = items.length ? 0 : -1
  if (data.theme) document.documentElement.dataset.theme = data.theme === 'light' ? 'light' : 'dark'
  render()
})

window.omni.onHighlight((index) => setActive(index))

window.omni.onTheme((theme) => {
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark'
})

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.omni.hide()
})
