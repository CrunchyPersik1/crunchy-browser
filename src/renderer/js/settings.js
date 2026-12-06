'use strict'

const api = window.crunchy
const $ = (id) => document.getElementById(id)

let settings = {}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark'
}

function paint() {
  applyTheme(settings.theme)
  for (const sw of document.querySelectorAll('.switch[data-key]')) {
    sw.setAttribute('aria-checked', settings[sw.dataset.key] ? 'true' : 'false')
  }
  $('engine').value = settings.engine || 'google'
  $('downloadDir').textContent = settings.downloadDir || '—'
  for (const btn of $('themeSwitch').querySelectorAll('button')) {
    btn.classList.toggle('on', btn.dataset.value === settings.theme)
  }
  paintProxy()
}

function paintProxy() {
  const mode = settings.proxyMode || 'system'
  for (const btn of $('proxyMode').querySelectorAll('button')) {
    btn.classList.toggle('on', btn.dataset.value === mode)
  }
  $('proxyPacRow').style.display = mode === 'pac' ? 'flex' : 'none'
  $('proxyManualRow').style.display = mode === 'manual' ? 'flex' : 'none'
  $('proxyPacUrl').value = settings.proxyPacUrl || ''
  $('proxyScheme').value = settings.proxyScheme || 'http'
  $('proxyHost').value = settings.proxyHost || ''
  $('proxyPort').value = settings.proxyPort || ''
  $('proxyOnly').value = settings.proxyOnlySites || ''
  $('proxyUser').value = settings.proxyUser || ''
  $('proxyPass').value = ''
  $('proxyPass').placeholder = settings.proxyPass ? 'пароль сохранён' : 'пароль'
}

async function setKey(key, value) {
  settings = await api.settings.set(key, value)
  paint()
}

for (const sw of document.querySelectorAll('.switch[data-key]')) {
  sw.addEventListener('click', () => {
    setKey(sw.dataset.key, !settings[sw.dataset.key])
  })
}

for (const btn of $('themeSwitch').querySelectorAll('button')) {
  btn.addEventListener('click', () => setKey('theme', btn.dataset.value))
}

$('engine').addEventListener('change', () => setKey('engine', $('engine').value))

// --- прокси ---
for (const btn of $('proxyMode').querySelectorAll('button')) {
  btn.addEventListener('click', () => setKey('proxyMode', btn.dataset.value))
}

$('proxyPacUrl').addEventListener('change', () => setKey('proxyPacUrl', $('proxyPacUrl').value.trim()))
$('proxyScheme').addEventListener('change', () => setKey('proxyScheme', $('proxyScheme').value))
$('proxyHost').addEventListener('change', () => setKey('proxyHost', $('proxyHost').value.trim()))
$('proxyPort').addEventListener('change', () => setKey('proxyPort', $('proxyPort').value.trim()))
$('proxyOnly').addEventListener('change', () => setKey('proxyOnlySites', $('proxyOnly').value.trim()))
$('proxyUser').addEventListener('change', () => setKey('proxyUser', $('proxyUser').value.trim()))
$('proxyPass').addEventListener('change', () => setKey('proxyPass', $('proxyPass').value))

async function refreshNet() {
  const out = $('netInfo')
  if (!out) return
  out.textContent = 'Проверяю…'
  out.style.color = ''
  const info = await api.proxy.info()
  if (!info || !info.ok) {
    out.textContent = `Не удалось проверить: ${(info && info.error) || 'нет сети'}`
    out.style.color = 'var(--danger)'
    return
  }
  const country = info.country || '??'
  const where = country === 'RU' ? 'российский выход' : 'выход за пределами РФ'
  out.textContent = `${info.ip} · ${country} · ${where} · ${info.ms} мс`
  out.style.color = country === 'RU' ? '' : 'var(--ok)'
}

$('netRefresh').addEventListener('click', refreshNet)

// --- браузер по умолчанию ---
let defaultPlatform = ''

async function refreshDefault() {
  const state = $('defaultState')
  const hint = $('defaultHint')
  const btn = $('makeDefault')
  if (!state) return
  const res = await api.defaultBrowser.status()
  defaultPlatform = (res && res.platform) || ''
  if (res && res.isDefault) {
    state.textContent = 'CrunchyBrowser — основной браузер'
    hint.textContent = 'Ссылки из других программ открываются здесь'
    btn.style.display = 'none'
  } else {
    state.textContent = 'Основной браузер — другой'
    hint.textContent =
      defaultPlatform === 'win32'
        ? 'Windows не даёт назначить молча: открою настройки, выбери CrunchyBrowser в списке'
        : 'Нажми кнопку — назначу автоматически'
    btn.style.display = ''
  }
}

$('makeDefault').addEventListener('click', async () => {
  const state = $('defaultState')
  const hint = $('defaultHint')
  state.textContent = 'Настраиваю…'
  const res = await api.defaultBrowser.make()
  if (!res || !res.ok) {
    state.textContent = 'Не получилось'
    hint.textContent = (res && res.error) || 'Попробуй ещё раз'
    return
  }
  if (res.needsConfirm) {
    state.textContent = 'Открыл настройки Windows'
    hint.textContent = 'Найди CrunchyBrowser в списке и выбери его. Потом вернись сюда — статус обновится сам'
  } else if (res.isDefault) {
    state.textContent = 'CrunchyBrowser — основной браузер'
    hint.textContent = 'Готово, ссылки теперь открываются здесь'
  }
})

// вернулся из настроек Windows — перепроверяем статус
window.addEventListener('focus', () => {
  if (document.visibilityState === 'visible') refreshDefault()
})

// --- перенос данных ---
$('importYandex').addEventListener('click', async () => {
  const btn = $('importYandex')
  const out = $('importYandexResult')
  btn.disabled = true
  out.textContent = 'Читаю профиль Яндекса…'
  const res = await api.importData.yandex()
  btn.disabled = false
  if (!res || !res.ok) {
    out.textContent = `Не вышло: ${(res && res.error) || 'неизвестная ошибка'}`
    return
  }
  let text = `Закладок: ${res.bookmarks} · истории: ${res.history}`
  if (res.errors && res.errors.length) text += ` · ${res.errors[0]}`
  out.textContent = text
})

$('importPass').addEventListener('click', async () => {
  const btn = $('importPass')
  const out = $('importPassResult')
  btn.disabled = true
  const res = await api.importData.passwordsCsv()
  btn.disabled = false
  if (!res || res.canceled) return
  if (!res.ok) {
    out.textContent = `Не вышло: ${res.error || 'ошибка'}`
    return
  }
  out.textContent = `Добавлено паролей: ${res.added}, пропущено: ${res.skipped}`
})

$('proxyTest').addEventListener('click', async () => {
  const btn = $('proxyTest')
  const out = $('proxyTestResult')
  btn.disabled = true
  out.textContent = 'Проверяю…'
  const res = await api.proxy.test()
  btn.disabled = false
  if (res && res.ok) {
    out.textContent = `Соединение есть: HTTP ${res.status}, ${res.ms} мс`
  } else {
    out.textContent = `Не прошло: ${(res && (res.error || 'HTTP ' + res.status)) || 'ошибка'}`
  }
})

$('clearCache').addEventListener('click', async () => {
  await api.data.clearCache()
  UI.toast('Кэш очищен')
})

$('clearCookies').addEventListener('click', async () => {
  await api.data.clearCookies()
  UI.toast('Cookies и данные сайтов удалены')
})

$('clearAll').addEventListener('click', () => {
  const backdrop = document.createElement('div')
  backdrop.className = 'modal-backdrop'
  backdrop.innerHTML = `
    <div class="modal">
      <h3>Удалить все данные?</h3>
      <div class="muted" style="font-size:13px;line-height:1.55">
        Пропадут история, закладки, сохранённые пароли, cookies, кэш и список загрузок.
        Отменить это будет нельзя.
      </div>
      <div class="modal-actions">
        <button class="btn ghost" id="wipeCancel">Отмена</button>
        <button class="btn danger" id="wipeOk">Удалить всё</button>
      </div>
    </div>`
  document.body.appendChild(backdrop)
  backdrop.querySelector('#wipeCancel').addEventListener('click', () => backdrop.remove())
  backdrop.querySelector('#wipeOk').addEventListener('click', async () => {
    await api.data.clearAll()
    backdrop.remove()
    UI.toast('Все данные удалены')
  })
})

$('chooseDir').addEventListener('click', async () => {
  const dir = await api.downloads.chooseFolder()
  if (typeof dir === 'string') {
    $('downloadDir').textContent = dir
    UI.toast('Папка загрузок изменена')
  }
})

$('openPasswords').addEventListener('click', () => api.app.openPage('passwords'))
$('openExtensions').addEventListener('click', () => api.app.openPage('extensions'))
$('openAbout').addEventListener('click', () => api.app.openPage('about'))
$('toNewTab').addEventListener('click', () => api.nav.go('crunchy://newtab'))

async function boot() {
  settings = await api.settings.all()
  paint()
  refreshNet()
  refreshDefault()

  const available = await api.passwords.available()
  if (!available) {
    $('pwWarning').innerHTML = `
      <div class="banner" style="margin-bottom:12px">
        <div>
          Шифрование Windows недоступно в этой сессии, поэтому пароли не сохраняются.
          Обычно это значит, что система не может выдать ключ DPAPI.
        </div>
      </div>`
  }

  const info = await api.app.info()
  $('versionLabel').textContent = `CrunchyBrowser ${info.app}`
  $('engineLabel').textContent = `Chromium ${info.chrome} · Electron ${info.electron}`
}

api.on('settings:changed', (next) => {
  settings = next
  paint()
})

api.on('theme', (theme) => applyTheme(theme))

boot()
