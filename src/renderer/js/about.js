'use strict'

const api = window.crunchy
const $ = (id) => document.getElementById(id)

async function boot() {
  const info = await api.app.info()
  $('version').textContent = `Версия ${info.app}`
  $('userData').textContent = info.userData
  $('blocked').textContent = info.blocked

  const rows = [
    ['Chromium', info.chrome],
    ['Electron', info.electron],
    ['Node.js', info.node],
    ['V8', info.v8],
    ['Платформа', info.platform]
  ]
  $('kv').innerHTML = rows
    .map(
      ([k, v]) =>
        `<div class="k">${UI.esc(k)}</div><div class="v">${UI.esc(v)}</div>`
    )
    .join('')
}

$('openProfile').addEventListener('click', () => api.app.openProfile())

api.on('theme', (theme) => {
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark'
})

boot()
