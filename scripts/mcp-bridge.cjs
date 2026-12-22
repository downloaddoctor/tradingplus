// Local bridge between the MCP server and the open Trading+ app (zero dependencies).
// App -> server: GET /events (Server-Sent Events). Server -> app results: POST /result. Both need ?token=.
// Binds to 127.0.0.1 only; accepts localhost origins plus TRADINGPLUS_ORIGINS (comma separated).
const http = require('http')
const crypto = require('crypto')

module.exports = function createBridge() {
  const token = process.env.TRADINGPLUS_TOKEN || crypto.randomBytes(12).toString('hex')
  const port = Number(process.env.TRADINGPLUS_PORT || 7391)
  const extra = (process.env.TRADINGPLUS_ORIGINS || '').split(',').filter(Boolean)
  const allowed = (o) =>
    !o || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o) || extra.includes(o)
  let client = null
  let n = 0
  const pending = new Map()
  const log = (s) => process.stderr.write('[bridge] ' + s + '\n')

  const server = http.createServer((req, res) => {
    const origin = req.headers.origin
    const u = new URL(req.url, 'http://127.0.0.1')
    if (!allowed(origin) || u.searchParams.get('token') !== token) {
      res.writeHead(403)
      return res.end()
    }
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Access-Control-Allow-Headers', 'content-type')
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      return res.end()
    }
    if (u.pathname === '/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
      })
      res.write(': connected\n\n')
      if (client && client !== res) client.end()
      client = res
      log('browser connected, event stream open (origin ' + (origin || 'none') + ')')
      const beat = setInterval(() => res.write(': ping\n\n'), 15000)
      res.on('close', () => {
        clearInterval(beat)
        if (client === res) {
          client = null
          log('browser disconnected')
        }
      })
      return
    }
    if (u.pathname === '/result' && req.method === 'POST') {
      let body = ''
      req.setEncoding('utf8')
      req.on('data', (c) => (body += c))
      req.on('end', () => {
        try {
          const m = JSON.parse(body)
          log('<- result #' + m.id + (m.ok ? ' ok' : ' error: ' + m.error))
          const p = pending.get(m.id)
          if (p) {
            pending.delete(m.id)
            clearTimeout(p.timer)
            if (m.ok) p.resolve(m.result)
            else p.reject(new Error(m.error || 'app error'))
          }
          res.writeHead(204)
        } catch {
          res.writeHead(400)
        }
        res.end()
      })
      return
    }
    res.writeHead(404)
    res.end()
  })
  server.on('error', (e) => process.stderr.write('bridge disabled: ' + e.message + '\n'))
  server.listen(port, '127.0.0.1', () => {
    process.stderr.write(
      'Trading+ bridge: open http://localhost:5173/?mcp=' + port + '.' + token + '\n'
    )
  })

  return {
    token,
    port,
    connected: () => !!client,
    call: (type, args, ms = 120000) =>
      new Promise((resolve, reject) => {
        if (!client)
          return reject(new Error('open the Trading+ app with ?mcp=' + port + '.' + token))
        const id = ++n
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(new Error('app did not answer in time (keep the tab visible)'))
        }, ms)
        pending.set(id, { resolve, reject, timer })
        log('-> event #' + id + ' ' + type)
        client.write('data: ' + JSON.stringify({ id, type, args }) + '\n\n')
      })
  }
}
