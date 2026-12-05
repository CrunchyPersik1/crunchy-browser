'use strict'

const { app, shell } = require('electron')
const { execFile } = require('node:child_process')
const path = require('node:path')
const fs = require('node:fs')

const PROG_ID = 'CrunchyBrowser'
const CAPABILITIES = 'Software\\CrunchyBrowser\\Capabilities'

function run(file, args) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: String(stdout || ''), err: String(stderr || err?.message || '') })
    })
  })
}

/** Путь к запускаемому файлу: в упакованном виде — CrunchyBrowser.exe. */
function exePath() {
  if (app.isPackaged) return app.getPath('exe')
  // в разработке регистрировать нечего: путь ведёт на electron.exe
  return process.execPath
}

/* ---------------- Windows ---------------- */

async function registerWindows() {
  const exe = exePath()
  const command = `"${exe}" "%1"`
  const icon = `"${exe}",0`

  const entries = [
    // ProgID — то, чем Windows открывает ссылку
    [`HKCU\\Software\\Classes\\${PROG_ID}\\shell\\open\\command`, '', command],
    [`HKCU\\Software\\Classes\\${PROG_ID}\\DefaultIcon`, '', icon],
    // чтобы приложение появилось в списке «Открыть с помощью»
    [`HKCU\\Software\\Classes\\Applications\\CrunchyBrowser.exe\\shell\\open\\command`, '', command],
    // возможности: именно их читает «Приложения по умолчанию»
    [`HKCU\\${CAPABILITIES}`, 'ApplicationName', 'CrunchyBrowser'],
    [`HKCU\\${CAPABILITIES}`, 'ApplicationDescription', 'Браузер на Chromium'],
    [`HKCU\\${CAPABILITIES}`, 'ApplicationIcon', icon],
    [`HKCU\\${CAPABILITIES}\\URLAssociations`, 'http', PROG_ID],
    [`HKCU\\${CAPABILITIES}\\URLAssociations`, 'https', PROG_ID],
    [`HKCU\\${CAPABILITIES}\\FileAssociations`, '.htm', PROG_ID],
    [`HKCU\\${CAPABILITIES}\\FileAssociations`, '.html', PROG_ID],
    // регистрация в общем списке приложений
    ['HKCU\\Software\\RegisteredApplications', PROG_ID, CAPABILITIES]
  ]

  for (const [key, name, value] of entries) {
    const args = ['add', key, '/f']
    if (name) args.push('/v', name, '/t', 'REG_SZ', '/d', value)
    else args.push('/ve', '/t', 'REG_SZ', '/d', value)
    await run('reg', args)
  }
  return true
}

async function isDefaultWindows() {
  const res = await run('reg', [
    'query',
    'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http\\UserChoice',
    '/v',
    'ProgId'
  ])
  if (!res.ok) return false
  return res.out.includes(PROG_ID)
}

async function makeDefaultWindows() {
  await registerWindows()
  // Windows не даёт назначать себя молча — открываем нужную страницу настроек
  const uris = [
    'ms-settings:defaultapps?registeredAppUser=CrunchyBrowser',
    'ms-settings:defaultapps'
  ]
  for (const uri of uris) {
    try {
      await shell.openExternal(uri)
      return { ok: true, needsConfirm: true }
    } catch {}
  }
  return { ok: true, needsConfirm: true }
}

/* ---------------- Linux ---------------- */

function desktopFileNames() {
  const names = ['CrunchyBrowser.desktop', 'crunchy-browser.desktop']
  return names
}

async function findDesktopFile() {
  const dirs = [
    path.join(process.env.HOME || '', '.local/share/applications'),
    '/usr/share/applications',
    '/usr/local/share/applications'
  ]
  for (const name of desktopFileNames()) {
    for (const dir of dirs) {
      try {
        if (fs.existsSync(path.join(dir, name))) return name
      } catch {}
    }
  }
  return null
}

async function registerLinux() {
  const desktop = await findDesktopFile()
  if (!desktop) return false
  await run('xdg-mime', ['default', desktop, 'x-scheme-handler/http'])
  await run('xdg-mime', ['default', desktop, 'x-scheme-handler/https'])
  await run('update-desktop-database', [path.join(process.env.HOME || '', '.local/share/applications')])
  return true
}

async function isDefaultLinux() {
  const res = await run('xdg-settings', ['get', 'default-web-browser'])
  if (!res.ok) return false
  const current = res.out.trim()
  return desktopFileNames().some((name) => current === name)
}

async function makeDefaultLinux() {
  const desktop = await findDesktopFile()
  if (!desktop) {
    return { ok: false, error: 'Не нашёл .desktop-файл — браузер не установлен пакетом?' }
  }
  await run('xdg-settings', ['set', 'default-web-browser', desktop])
  await run('xdg-mime', ['default', desktop, 'x-scheme-handler/http'])
  await run('xdg-mime', ['default', desktop, 'x-scheme-handler/https'])
  return { ok: true, needsConfirm: false }
}

/* ---------------- общее ---------------- */

/** В разработке путь ведёт на electron.exe — регистрируемся только в собранном виде. */
function canRegister() {
  return app.isPackaged || process.env.CRUNCHY_ALLOW_REGISTER === '1'
}

let registeredOnce = false

async function register() {
  if (!canRegister()) return false
  if (process.platform === 'win32') {
    if (registeredOnce) return true
    registeredOnce = true
    return registerWindows()
  }
  if (process.platform === 'linux') return registerLinux()
  return false
}

async function isDefault() {
  try {
    if (process.platform === 'win32') return await isDefaultWindows()
    if (process.platform === 'linux') return await isDefaultLinux()
  } catch {}
  return false
}

async function makeDefault() {
  if (process.platform === 'win32') return makeDefaultWindows()
  if (process.platform === 'linux') return makeDefaultLinux()
  return { ok: false, error: 'Платформа не поддерживается' }
}

/** Достаёт ссылку из аргументов командной строки (Windows передаёт её при клике). */
function urlFromArgv(argv) {
  if (!Array.isArray(argv)) return null
  for (const arg of argv.slice(1)) {
    if (/^(https?|file):\/\//i.test(arg)) return arg
    if (/^crunchy:\/\//i.test(arg)) return arg
  }
  return null
}

module.exports = { register, isDefault, makeDefault, urlFromArgv, PROG_ID }
