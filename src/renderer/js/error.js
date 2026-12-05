'use strict'

const api = window.crunchy
const $ = (id) => document.getElementById(id)

const params = new URLSearchParams(location.search)
const failedUrl = params.get('url') || ''
const code = Number(params.get('code') || 0)
const desc = params.get('desc') || ''

const REASONS = {
  '-2': 'Сервер не отвечает',
  '-6': 'Файл не найден',
  '-7': 'Не удалось подключиться к серверу',
  '-21': 'Слишком много перенаправлений',
  '-100': 'Соединение неожиданно закрылось',
  '-102': 'Соединение прервано',
  '-105': 'Не удалось найти адрес сервера',
  '-106': 'Нет интернета',
  '-109': 'Сервер не найден',
  '-118': 'Превышено время ожидания',
  '-137': 'Не удалось найти адрес',
  '-200': 'Ошибка сертификата безопасности',
  '-201': 'Сертификат сайта не совпадает с адресом',
  '-202': 'Сертификат сайта отозван',
  '-300': 'Слишком много перенаправлений',
  '-324': 'Сервер ничего не ответил',
  '-501': 'Небезопасное соединение отклонено'
}

$('url').textContent = failedUrl
$('title').textContent = REASONS[String(code)] || 'Страница не открылась'
$('desc').textContent =
  desc && desc !== 'ERR_FAILED'
    ? desc
    : 'Проверьте адрес и подключение к интернету, затем попробуйте снова.'
$('code').textContent = code ? `Код ошибки: ${code}` : ''

$('retry').addEventListener('click', () => {
  if (failedUrl) api.nav.go(failedUrl)
})

$('home').addEventListener('click', () => api.nav.go('crunchy://newtab'))

api.on('theme', (theme) => {
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark'
})

api.state.theme().then((t) => {
  document.documentElement.dataset.theme = t === 'light' ? 'light' : 'dark'
})
