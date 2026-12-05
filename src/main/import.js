'use strict'

const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

/** Время Chromium: микросекунды с 1601-01-01. */
function chromiumTime(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return Date.now()
  return Math.round(n / 1000 - 11644473600000)
}

/** Где лежат профили Яндекс.Браузера на этой системе. */
function yandexProfiles() {
  const roots = []
  if (process.platform === 'win32') {
    if (process.env.LOCALAPPDATA) {
      roots.push(path.join(process.env.LOCALAPPDATA, 'Yandex', 'YandexBrowser', 'User Data'))
    }
  } else if (process.platform === 'darwin') {
    roots.push(path.join(os.homedir(), 'Library', 'Application Support', 'Yandex', 'YandexBrowser'))
  } else {
    roots.push(path.join(os.homedir(), '.config', 'yandex-browser'))
  }

  const found = []
  for (const root of roots) {
    let entries = []
    try {
      entries = fs.readdirSync(root, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      if (entry.name !== 'Default' && !/^Profile \d+$/.test(entry.name)) continue
      const dir = path.join(root, entry.name)
      found.push({ root, dir, name: entry.name })
    }
  }
  return found
}

function readBookmarks(dir) {
  const file = path.join(dir, 'Bookmarks')
  if (!fs.existsSync(file)) return []
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  const out = []
  const walk = (node) => {
    if (!node) return
    if (node.type === 'url' && node.url) {
      out.push({ url: node.url, title: node.name || node.url })
    }
    if (Array.isArray(node.children)) node.children.forEach(walk)
  }
  const roots = raw.roots || {}
  walk(roots.bookmark_bar)
  walk(roots.other)
  walk(roots.synced)
  return out
}

let sqlPromise = null
function loadSql() {
  if (!sqlPromise) {
    const initSqlJs = require('sql.js')
    const wasmBinary = fs.readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm'))
    sqlPromise = initSqlJs({ wasmBinary })
  }
  return sqlPromise
}

async function readHistory(dir) {
  const file = path.join(dir, 'History')
  if (!fs.existsSync(file)) return []
  const SQL = await loadSql()
  const db = new SQL.Database(fs.readFileSync(file))
  try {
    const result = db.exec(
      'SELECT url, title, last_visit_time, visit_count FROM urls ' +
        'WHERE hidden = 0 ORDER BY last_visit_time DESC LIMIT 8000'
    )
    if (!result.length) return []
    const { columns, values } = result[0]
    const at = (row, name) => row[columns.indexOf(name)]
    return values.map((row) => ({
      url: String(at(row, 'url') || ''),
      title: String(at(row, 'title') || at(row, 'url') || ''),
      ts: chromiumTime(at(row, 'last_visit_time')),
      visits: Number(at(row, 'visit_count')) || 1
    }))
  } finally {
    db.close()
  }
}

/** Простой разбор CSV из экспорта паролей (Chrome, Яндекс, Bitwarden). */
function parseCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          quoted = false
        }
      } else {
        field += ch
      }
      continue
    }
    if (ch === '"') {
      quoted = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (ch !== '\r') {
      field += ch
    }
  }
  if (field.length || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((cell) => String(cell).trim()))
}

function originOf(url) {
  try {
    return new URL(url).origin
  } catch {
    return ''
  }
}

/**
 * Импорт из Яндекс.Браузера: закладки и история.
 * Пароли туда не лезут — они зашифрованы ключом Windows, который Electron
 * не отдаёт побайтово, поэтому их берём из CSV-экспорта.
 */
async function importYandex(app) {
  const profiles = yandexProfiles()
  if (!profiles.length) {
    return { ok: false, error: 'Профиль Яндекс.Браузера не найден' }
  }

  let bookmarks = 0
  let history = 0
  const errors = []

  for (const profile of profiles) {
    try {
      for (const item of readBookmarks(profile.dir)) {
        const added = app.bookmarks.add({ url: item.url, title: item.title })
        if (added) bookmarks++
      }
    } catch (err) {
      errors.push(`закладки (${profile.name}): ${err.message}`)
    }

    try {
      const entries = await readHistory(profile.dir)
      history += app.history.importEntries(entries)
    } catch (err) {
      errors.push(`история (${profile.name}): ${err.message}`)
    }
  }

  return { ok: true, profiles: profiles.length, bookmarks, history, errors }
}

/** Импорт паролей из CSV-файла экспорта. */
function importPasswordsCsv(app, file) {
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (err) {
    return { ok: false, error: err.message }
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)

  const rows = parseCsv(text)
  if (!rows.length) return { ok: false, error: 'Файл пустой' }

  const header = rows[0].map((h) => String(h).trim().toLowerCase())
  const urlIndex = header.findIndex((h) => h === 'url' || h === 'origin' || h === 'login_uri')
  const userIndex = header.findIndex((h) => h === 'username' || h === 'login_username' || h === 'login')
  const passIndex = header.findIndex((h) => h === 'password' || h === 'login_password')

  const start = urlIndex >= 0 ? 1 : 0
  if (urlIndex < 0 || passIndex < 0) {
    return { ok: false, error: 'Не нашёл колонки url и password' }
  }

  let added = 0
  let skipped = 0
  for (let i = start; i < rows.length; i++) {
    const row = rows[i]
    const origin = originOf(String(row[urlIndex] || '').trim())
    const password = String(row[passIndex] || '')
    const username = userIndex >= 0 ? String(row[userIndex] || '') : ''
    if (!origin || !password) {
      skipped++
      continue
    }
    const result = app.passwords.save(origin, username, password)
    if (result === 'added' || result === 'updated') added++
    else skipped++
  }

  return { ok: true, added, skipped }
}

module.exports = { importYandex, importPasswordsCsv, yandexProfiles }
