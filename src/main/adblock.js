'use strict'

const { isBlockedHost } = require('./blocklist')

function hostOf(url) {
  const proto = url.indexOf('://')
  if (proto < 0) return ''
  let start = proto + 3
  let end = url.length
  for (let i = start; i < url.length; i++) {
    const c = url.charCodeAt(i)
    if (c === 47 || c === 63 || c === 35) {
      end = i
      break
    }
  }
  let host = url.slice(start, end)
  const at = host.lastIndexOf('@')
  if (at >= 0) host = host.slice(at + 1)
  const colon = host.lastIndexOf(':')
  if (colon > 0 && host.indexOf(']') < 0) host = host.slice(0, colon)
  return host.toLowerCase()
}

function attachAdblock(ses, settings, stats, extraHeaders) {
  const state = stats || { blocked: 0 }

  ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
    if (!settings.get('adblock')) return callback({})
    if (details.resourceType === 'mainFrame') return callback({})
    const host = hostOf(details.url)
    if (host && isBlockedHost(host)) {
      state.blocked++
      return callback({ cancel: true })
    }
    return callback({})
  })

  ses.webRequest.onBeforeSendHeaders({ urls: ['*://*/*'] }, (details, callback) => {
    const requestHeaders = details.requestHeaders
    if (settings.get('doNotTrack')) {
      requestHeaders.DNT = '1'
      requestHeaders['Sec-GPC'] = '1'
    }
    // Electron разрешает только один обработчик на событие, поэтому
    // подмена client hints для Google живёт здесь, а не отдельно.
    if (typeof extraHeaders === 'function') {
      try {
        extraHeaders(requestHeaders, details)
      } catch {}
    }
    callback({ requestHeaders })
  })

  return state
}

module.exports = { attachAdblock, hostOf }
