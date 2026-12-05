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
    // У Electron window.chrome — пустой объект, у настоящего Chrome в нём
    // есть app/csi/loadTimes/runtime. Это тоже заметный признак.
    try {
      const chromeObj = window.chrome || {}
      if (!chromeObj.app) {
        chromeObj.app = {
          isInstalled: false,
          InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
          RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' },
          getDetails: () => null,
          getIsInstalled: () => false
        }
      }
      if (!chromeObj.csi) {
        chromeObj.csi = () => ({
          startE: Date.now(),
          onloadT: Date.now(),
          pageT: 120,
          tran: 15
        })
      }
      if (!chromeObj.loadTimes) {
        chromeObj.loadTimes = () => {
          const now = Date.now() / 1000
          return {
            requestTime: now,
            startLoadTime: now,
            commitLoadTime: now,
            finishDocumentLoadTime: now,
            finishLoadTime: now,
            firstPaintTime: now,
            firstPaintAfterLoadTime: 0,
            navigationType: 'Other',
            wasFetchedViaSpdy: true,
            wasNpnNegotiated: true,
            npnNegotiatedProtocol: 'h2',
            wasAlternateProtocolAvailable: false,
            connectionInfo: 'h2'
          }
        }
      }
      if (!chromeObj.runtime) {
        chromeObj.runtime = { id: undefined, connect: () => null, sendMessage: () => null }
      }
      if (!window.chrome) window.chrome = chromeObj
    } catch (e) {}
  } catch (e) {}
})()`
}

module.exports = { isGoogleUrl, patchScript }
