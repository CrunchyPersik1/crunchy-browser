// Тестовый HTTP-прокси: проверяем, что браузер реально ходит через прокси
const http = require('node:http')
const net = require('node:net')

let count = 0
const server = http.createServer((req, res) => {
  count++
  console.log('HTTP', req.method, req.url)
  try {
    const u = new URL(req.url)
    const p = http.request(
      { host: u.hostname, port: u.port || 80, path: u.pathname + u.search, method: req.method, headers: req.headers },
      (r) => {
        res.writeHead(r.statusCode || 502, r.headers)
        r.pipe(res)
      }
    )
    p.on('error', () => {
      res.writeHead(502)
      res.end('proxy error')
    })
    req.pipe(p)
  } catch {
    res.writeHead(400)
    res.end('bad request')
  }
})

server.on('connect', (req, socket, head) => {
  count++
  console.log('CONNECT', req.url)
  const [host, port] = req.url.split(':')
  const upstream = net.connect(Number(port) || 443, host, () => {
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    if (head && head.length) upstream.write(head)
    upstream.pipe(socket)
    socket.pipe(upstream)
  })
  upstream.on('error', () => socket.destroy())
  socket.on('error', () => upstream.destroy())
})

server.listen(18080, '127.0.0.1', () => console.log('PROXY_READY 127.0.0.1:18080'))
