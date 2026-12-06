'use strict'

const { PacServer } = require('./pac')

/** Chrome-овский ProxyServer → строка для Chromium */
function formatProxy(server) {
  if (!server || !server.host) return null
  const scheme = String(server.scheme || 'http').toLowerCase()
  let prefix = ''
  if (scheme === 'socks5') prefix = 'socks5://'
  else if (scheme === 'socks4') prefix = 'socks4://'
  else if (scheme === 'https') prefix = 'https://'
  const port = server.port || (scheme.startsWith('socks') ? 1080 : 80)
  return `${prefix}${server.host}:${port}`
}

function buildProxyRules(rules) {
  if (!rules) return null
  if (rules.singleProxy) return formatProxy(rules.singleProxy)
  const parts = []
  if (rules.proxyForHttp) parts.push(`http=${formatProxy(rules.proxyForHttp)}`)
  if (rules.proxyForHttps) parts.push(`https=${formatProxy(rules.proxyForHttps)}`)
  if (rules.proxyForFtp) parts.push(`ftp=${formatProxy(rules.proxyForFtp)}`)
  if (parts.length) return parts.join(';')
  if (rules.fallbackProxy) return formatProxy(rules.fallbackProxy)
  return null
}

/**
 * PAC: через прокси идём только на перечисленные домены, остальное — напрямую.
 * Так Ютуб можно пустить через прокси, не заворачивая весь трафик.
 */
function buildPac(proxyLine, hosts) {
  const list = hosts
    .map((h) => String(h || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''))
    .filter(Boolean)
  return `function FindProxyForURL(url, host) {
  var list = ${JSON.stringify(list)};
  for (var i = 0; i < list.length; i++) {
    var d = list[i];
    if (host === d || dnsDomainIs(host, "." + d)) return "${proxyLine}";
  }
  return "DIRECT";
}`
}

/**
 * Реализация chrome.proxy поверх session.setProxy.
 * Расширения-прокси (uBoost и подобные) задают PAC строкой — раздаём её локально.
 */
class ProxyManager {
  constructor(session, onChanged) {
    this.session = session
    this.pac = new PacServer()
    this.onChanged = onChanged
    this.current = {
      value: { mode: 'system' },
      levelOfControl: 'controlled_by_this_extension'
    }
    this.enabled = false
    this.source = 'settings'
  }

  /** Применить настройки из интерфейса браузера. */
  async applyFromSettings(settings) {
    this.source = 'settings'
    const mode = settings.get('proxyMode') || 'system'
    try {
      if (mode === 'direct') {
        await this.session.setProxy({ mode: 'direct' })
      } else if (mode === 'pac') {
        const url = String(settings.get('proxyPacUrl') || '').trim()
        if (url) await this.session.setProxy({ mode: 'pac_script', pacScript: url })
        else await this.session.setProxy({ mode: 'direct' })
      } else if (mode === 'manual') {
        const scheme = settings.get('proxyScheme') || 'http'
        const host = String(settings.get('proxyHost') || '').trim()
        const port = String(settings.get('proxyPort') || '').trim()
        const only = String(settings.get('proxyOnlySites') || '').trim()
        if (!host) {
          await this.session.setProxy({ mode: 'direct' })
        } else if (only) {
          // Прокси только для перечисленных сайтов (например, Ютуб):
          // Electron умеет лишь URL PAC-файла, поэтому раздаём его локально.
          const proxyLine =
            scheme === 'socks5'
              ? `SOCKS5 ${host}:${port || 1080}`
              : scheme === 'https'
                ? `HTTPS ${host}:${port || 443}`
                : `PROXY ${host}:${port || 80}`
          await this.pac.start()
          this.pac.set(buildPac(proxyLine, only.split(',')))
          await this.session.setProxy({
            mode: 'pac_script',
            pacScript: this.pac.url
          })
        } else {
          const prefix =
            scheme === 'socks5' ? 'socks5://' : scheme === 'https' ? 'https://' : ''
          await this.session.setProxy({
            mode: 'fixed_servers',
            proxyRules: `${prefix}${host}:${port || 80}`,
            proxyBypassRules: '<local>'
          })
        }
      } else {
        await this.session.setProxy({ mode: 'system' })
      }
      this.current = {
        value: { mode },
        levelOfControl: 'controlled_by_this_extension'
      }
      if (this.onChanged) this.onChanged(this.current)
    } catch (err) {
      console.error('[proxy] настройки не применились:', err.message)
    }
  }

  /** Проверка: реально ли работает сеть через текущий прокси. */
  async test() {
    const started = Date.now()
    try {
      const res = await this.session.fetch('https://www.youtube.com/generate_204', {
        cache: 'no-store'
      })
      return { ok: res.status < 400, status: res.status, ms: Date.now() - started }
    } catch (err) {
      return { ok: false, error: err.message, ms: Date.now() - started }
    }
  }

  /** Куда реально выходим: IP и страна (через Cloudflare trace). */
  async info() {
    const started = Date.now()
    try {
      const res = await this.session.fetch('https://www.cloudflare.com/cdn-cgi/trace', {
        cache: 'no-store'
      })
      const text = await res.text()
      const map = {}
      for (const line of text.split('\n')) {
        const i = line.indexOf('=')
        if (i > 0) map[line.slice(0, i)] = line.slice(i + 1).trim()
      }
      return {
        ok: true,
        ip: map.ip || '',
        country: map.loc || '',
        colo: map.colo || '',
        ms: Date.now() - started
      }
    } catch (err) {
      return { ok: false, error: err.message, ms: Date.now() - started }
    }
  }

  async set(value) {
    const clean = value && typeof value === 'object' ? value : { mode: 'system' }
    this.source = 'extension'
    this.current = { value: clean, levelOfControl: 'controlled_by_this_extension' }
    this.enabled = true
    await this.apply(clean)
    if (this.onChanged) this.onChanged(this.current)
    return this.current
  }

  async get() {
    return this.current
  }

  async clear() {
    this.current = { value: { mode: 'system' }, levelOfControl: 'controlled_by_this_extension' }
    this.enabled = false
    try {
      await this.session.setProxy({ mode: 'system' })
    } catch {}
    if (this.onChanged) this.onChanged(this.current)
    return this.current
  }

  async apply(value) {
    const mode = String(value.mode || 'system')
    try {
      if (mode === 'pac_script') {
        const pac = value.pacScript || {}
        if (pac.data) {
          this.pac.set(pac.data)
          await this.pac.start()
          await this.session.setProxy({ mode: 'pac_script', pacScript: this.pac.url })
        } else if (pac.url) {
          await this.session.setProxy({ mode: 'pac_script', pacScript: pac.url })
        } else {
          await this.session.setProxy({ mode: 'direct' })
        }
        return
      }
      if (mode === 'fixed_servers') {
        const rules = buildProxyRules(value.rules)
        if (!rules) {
          await this.session.setProxy({ mode: 'direct' })
          return
        }
        const bypass = (value.rules && value.rules.bypassList) || []
        await this.session.setProxy({
          mode: 'fixed_servers',
          proxyRules: rules,
          proxyBypassRules: bypass.join(',')
        })
        return
      }
      if (mode === 'direct') {
        await this.session.setProxy({ mode: 'direct' })
        return
      }
      if (mode === 'auto_detect') {
        await this.session.setProxy({ mode: 'auto_detect' })
        return
      }
      await this.session.setProxy({ mode: 'system' })
    } catch (err) {
      console.error('[proxy] не удалось применить настройки:', err.message)
    }
  }

  describe() {
    const v = this.current.value || {}
    if (v.mode === 'pac_script') return 'PAC'
    if (v.mode === 'fixed_servers') return buildProxyRules(v.rules) || 'direct'
    return v.mode || 'system'
  }

  stop() {
    this.pac.stop()
  }
}

module.exports = { ProxyManager, buildProxyRules, formatProxy }
