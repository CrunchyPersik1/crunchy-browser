'use strict'

const http = require('node:http')

/**
 * Локальный сервер PAC-файла.
 * Расширения отдают PAC строкой (chrome.proxy.settings.set → pacScript.data),
 * а Electron умеет только URL. Поэтому раздаём строку по http://127.0.0.1:порт.
 */
class PacServer {
  constructor() {
    this.text = ''
    this.server = null
    this.port = 0
    this._starting = null
  }

  async start() {
    if (this.port) return this.port
    if (this._starting) return this._starting
    this._starting = new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        if (!req.url || !req.url.startsWith('/proxy.pac')) {
          res.writeHead(404)
          res.end('not found')
          return
        }
        const body =
          this.text && this.text.trim()
            ? this.text
            : 'function FindProxyForURL(url, host) { return "DIRECT"; }'
        res.writeHead(200, {
          'content-type': 'application/x-ns-proxy-autoconfig',
          'cache-control': 'no-store'
        })
        res.end(body)
      })
      server.on('error', (err) => {
        this._starting = null
        reject(err)
      })
      server.listen(0, '127.0.0.1', () => {
        this.server = server
        this.port = server.address().port
        resolve(this.port)
      })
    })
    return this._starting
  }

  set(text) {
    this.text = String(text || '')
  }

  get url() {
    return `http://127.0.0.1:${this.port}/proxy.pac`
  }

  stop() {
    if (this.server) {
      try {
        this.server.close()
      } catch {}
      this.server = null
      this.port = 0
      this._starting = null
    }
  }
}

module.exports = { PacServer }
