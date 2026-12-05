// Готовит фейковый профиль Яндекс.Браузера для проверки импорта
const fs = require('node:fs')
const path = require('node:path')
const initSqlJs = require('sql.js')

const root = process.argv[2]
const profile = path.join(root, 'Yandex', 'YandexBrowser', 'User Data', 'Default')
fs.mkdirSync(profile, { recursive: true })

const bookmarks = {
  roots: {
    bookmark_bar: {
      type: 'folder',
      name: 'Панель',
      children: [
        { type: 'url', name: 'Хабр', url: 'https://habr.com/ru/' },
        { type: 'url', name: 'GitHub', url: 'https://github.com/' },
        {
          type: 'folder',
          name: 'Папка',
          children: [{ type: 'url', name: 'YouTube', url: 'https://www.youtube.com/' }]
        }
      ]
    },
    other: {
      type: 'folder',
      name: 'Другое',
      children: [{ type: 'url', name: 'Погода', url: 'https://yandex.ru/pogoda/' }]
    }
  }
}
fs.writeFileSync(path.join(profile, 'Bookmarks'), JSON.stringify(bookmarks, null, 2))

function chromiumTime(date) {
  return Math.round((date.getTime() + 11644473600000) * 1000)
}

initSqlJs().then((SQL) => {
  const db = new SQL.Database()
  db.run('CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, last_visit_time INTEGER, hidden INTEGER DEFAULT 0)')
  const rows = [
    ['https://habr.com/ru/articles/1/', 'Статья на Хабре', 7, new Date('2026-11-20T10:00:00Z')],
    ['https://github.com/CrunchyPersik1/crunchy-browser', 'crunchy-browser', 3, new Date('2026-12-01T15:30:00Z')],
    ['https://www.youtube.com/watch?v=abc', 'Видео', 12, new Date('2026-12-04T20:15:00Z')]
  ]
  for (const [url, title, visits, date] of rows) {
    db.run('INSERT INTO urls (url, title, visit_count, last_visit_time) VALUES (?, ?, ?, ?)', [
      url,
      title,
      visits,
      chromiumTime(date)
    ])
  }
  fs.writeFileSync(path.join(profile, 'History'), Buffer.from(db.export()))
  db.close()
  console.log('FIXTURE_OK', profile)
  console.log('bookmarks: 4, history: 3')
})
