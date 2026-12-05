'use strict'

/**
 * Google отказывает во входе, если браузер не похож на Chrome:
 * в navigator.userAgentData нет бренда «Google Chrome».
 * Electron отдаёт только Chromium, поэтому на страницах Google
 * подменяем этот объект — заголовки sec-ch-ua подставляет main.js.
 */

const GOOGLE_HOSTS = [
  'google.com',
  'google.ru',
  'google.co.uk',
  'google.de',
  'google.fr',
  'google.co.jp',
  'google.com.br',
  'google.com.ua',
  'google.kz',
  'google.by',
  'youtube.com',
  'accounts.google.com',
  'gstatic.com',
  'googleusercontent.com'
]

function isGoogleUrl(url) {
  try {
    const parsed = new URL(String(url))
    if (parsed.protocol !== 'https:') return false
    const host = parsed.hostname.toLowerCase()
    return GOOGLE_HOSTS.some((g) => host === g || host.endsWith(`.${g}`))
  } catch {
    return false
  }
}

function patchScript(chromeVersion, platform) {
  const full = chromeVersion || '120.0.0.0'
  const major = full.split('.')[0]
  const platformName =
    platform === 'win32' ? 'Windows' : platform === 'darwin' ? 'macOS' : 'Linux'
  const platformVersion = platform === 'win32' ? '15.0.0' : '6.5.0'

  return `(() => {
  try {
    if (!window.navigator) return
    const brands = [
      { brand: 'Google Chrome', version: '${major}' },
      { brand: 'Chromium', version: '${major}' },
      { brand: 'Not?A_Brand', version: '99' }
    ]
    const fullVersionList = [
      { brand: 'Google Chrome', version: '${full}' },
      { brand: 'Chromium', version: '${full}' },
      { brand: 'Not?A_Brand', version: '99.0.0.0' }
    ]
    const highEntropy = {
      brands,
      fullVersionList,
      mobile: false,
      platform: '${platformName}',
      platformVersion: '${platformVersion}',
      architecture: 'x86',
      bitness: '64',
      model: '',
      uaFullVersion: '${full}',
      wow64: false,
      formFactors: ['Desktop']
    }
    const data = {
      brands,
      mobile: false,
      platform: '${platformName}',
      getHighEntropyValues: () => Promise.resolve(Object.assign({}, highEntropy)),
      toJSON: () => ({ brands, mobile: false, platform: '${platformName}' })
    }
    Object.defineProperty(Navigator.prototype, 'userAgentData', {
      get: () => data,
      configurable: true
    })
    // Google после подмены начинает «тихо» просить пасккей, и Windows
    // вываливает окно про ключ безопасности. Оставляем только явный вход.
    try {
      const creds = navigator.credentials
      if (creds && typeof creds.get === 'function') {
        const original = creds.get.bind(creds)
        creds.get = (options) => {
          if (options && options.mediation === 'conditional') {
            return Promise.reject(new DOMException('Отменено', 'NotAllowedError'))
          }
          return original(options)
        }
      }
    } catch (e) {}
  } catch (e) {}
})()`
}

module.exports = { isGoogleUrl, patchScript }
