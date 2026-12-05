'use strict'

const path = require('node:path')

const APP_ROOT = path.join(__dirname, '..', '..')
const RENDERER_DIR = path.join(APP_ROOT, 'src', 'renderer')
const PAGES_DIR = path.join(RENDERER_DIR, 'pages')
const PRELOAD_DIR = path.join(APP_ROOT, 'src', 'preload')

// Высота хром-панели: полоса вкладок + панель инструментов.
const TABBAR_HEIGHT = 40
const TOOLBAR_HEIGHT = 46
const CHROME_HEIGHT = TABBAR_HEIGHT + TOOLBAR_HEIGHT

const PARTITION = 'persist:crunchy'

const ENGINES = {
  google: {
    id: 'google',
    name: 'Google',
    search: 'https://www.google.com/search?q=%s',
    suggest: 'https://suggestqueries.google.com/complete/search?client=firefox&hl=ru&q=%s'
  },
  ddg: {
    id: 'ddg',
    name: 'DuckDuckGo',
    search: 'https://duckduckgo.com/?q=%s',
    suggest: 'https://duckduckgo.com/ac/?type=list&q=%s'
  },
  yandex: {
    id: 'yandex',
    name: 'Яндекс',
    search: 'https://yandex.ru/search/?text=%s',
    suggest: 'https://suggest.yandex.ru/suggest-ff.cgi?part=%s'
  },
  bing: {
    id: 'bing',
    name: 'Bing',
    search: 'https://www.bing.com/search?q=%s',
    suggest: ''
  },
  youtube: {
    id: 'youtube',
    name: 'YouTube',
    search: 'https://www.youtube.com/results?search_query=%s',
    suggest: ''
  },
  github: {
    id: 'github',
    name: 'GitHub',
    search: 'https://github.com/search?q=%s',
    suggest: ''
  }
}

const DEFAULT_SETTINGS = {
  theme: 'dark',
  engine: 'google',
  suggest: true,
  adblock: true,
  savePasswords: true,
  autofill: true,
  restoreSession: true,
  turbo: true,
  doNotTrack: true,
  downloadDir: '',
  askWhereToSave: false,
  zoomLevel: 0,
  tiles: [],
  // сеть
  proxyMode: 'system', // system | direct | pac | manual
  proxyPacUrl: '',
  proxyScheme: 'http', // http | https | socks5
  proxyHost: '',
  proxyPort: '',
  proxyUser: '',
  proxyPass: '',
  skipYoutubeAds: true
}

// Внутренние страницы браузера
const PAGES = {
  newtab: 'newtab.html',
  settings: 'settings.html',
  downloads: 'downloads.html',
  history: 'history.html',
  bookmarks: 'bookmarks.html',
  extensions: 'extensions.html',
  passwords: 'passwords.html',
  about: 'about.html',
  error: 'error.html'
}

module.exports = {
  APP_ROOT,
  RENDERER_DIR,
  PAGES_DIR,
  PRELOAD_DIR,
  TABBAR_HEIGHT,
  TOOLBAR_HEIGHT,
  CHROME_HEIGHT,
  PARTITION,
  ENGINES,
  DEFAULT_SETTINGS,
  PAGES
}
