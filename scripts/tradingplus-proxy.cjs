'use strict'
// Trading+ offline server: serves the app and proxies market-data providers on one local port. One file, no dependencies, Node 20+.
// First run: downloads the website into the 'web' folder next to this file. After that it serves 'web' with no
// internet needed and also acts as the provider proxy on the same local port. Once the server is up it checks the site
// in the background (4 s limit, never blocks) and downloads a newer build when there is one; offline it keeps the
// saved copy (--no-update skips the check).
// Usage: node tradingplus-proxy.cjs [port] [--update]   (--update downloads the site again)
const http = require('node:http')
const https = require('node:https')
const net = require('node:net')
const tls = require('node:tls')
const fs = require('node:fs')
const crypto = require('node:crypto')
const path = require('node:path')

// the device sync hub (scripts/sync-hub.cjs, generated from syncHub.ts); optional when that file is missing
let hub = null
try {
  hub = require('./sync-hub.cjs')
} catch {
  hub = null
}
const hubMw = []
// --lan (or TRADINGPLUS_LAN=1) opens the port to the local network so other devices can reach the sync hub
let LAN = process.argv.includes('--lan') || process.env.TRADINGPLUS_LAN === '1'

const SITE = process.env.TRADINGPLUS_SITE || '__SITE__'
const ROOT = path.join(__dirname, 'web')
const PORT = Number(process.argv.find((a) => /^\d+$/.test(a)) || 24730)
const UPDATE = process.argv.includes('--update')
const NO_AUTO = process.argv.includes('--no-update') || process.env.TRADINGPLUS_NO_UPDATE === '1'
// set when TRADINGPLUS_SITE is a Vite dev server: no site is downloaded, only the proxy runs for that page
let PROXY_ONLY = false
// no port given: 24730, and 24731 when that one is taken
const EXPLICIT = process.argv.some((a) => /^\d+$/.test(a))

// ---- console output: plain ASCII so every console looks the same; colour only on a real terminal ----
const TTY = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR
const paint = (code, s) =>
  TTY ? String.fromCharCode(27) + '[' + code + 'm' + s + String.fromCharCode(27) + '[0m' : s
const bold = (s) => paint('1', s)
const dim = (s) => paint('2', s)
const red = (s) => paint('31', s)
const green = (s) => paint('32', s)
const yellow = (s) => paint('33', s)
const cyan = (s) => paint('36', s)
const stamp = () => new Date().toTimeString().slice(0, 8)
function say(tag, color, text) {
  console.log(color('[' + tag + ']') + ' ' + text)
}
const info = (t) => say('INFO', cyan, t)
const ok = (t) => say('OK', green, t)
const warn = (t) => say('WARN', yellow, t)
const fail = (t) => say('FAIL', red, t)
function head(t) {
  console.log('')
  console.log(cyan('[ ' + t + ' ]'))
}

// the same boxed logo as the launcher (skipped when the launcher already showed it)
function logo() {
  console.log('')
  // boxed name, 19 columns wide
  const art = ['+-----------------+', '| T R A D I N G + |', '+-----------------+']
  for (const line of art) console.log(cyan(line))
  console.log('  ' + dim('local charts server'))
}

// label/value rows under a section header
function table(rows) {
  for (const r of rows) console.log('  ' + dim(r[0].padEnd(10)) + r[1])
}

// each provider host is announced once, so the window shows what is being reached without flooding it
const hosts = new Set()
function seeHost(host, kind) {
  if (hosts.has(host)) return
  hosts.add(host)
  info('Provider ' + bold(host) + dim(' (' + kind + ')'))
}

function openBrowser(port) {
  const url = 'http://localhost:' + port
  const cmd =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]]
  try {
    require('node:child_process')
      .spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true })
      .on('error', () => {})
      .unref()
  } catch {
    // no browser launcher available: the address is printed anyway
  }
}
const ROUTE = /^\/proxy\/([^/?]+)(\/[^?]*)?(\?.*)?$/
const CTRL = /(^|[?&])__px=([^&]*)&?/
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/
const PRIVATE =
  /^(localhost|.*\.local|.*\.internal|\[.*\]|127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01]))/
const HOP = new Set([
  'host',
  'connection',
  'upgrade',
  'keep-alive',
  'transfer-encoding',
  'sec-websocket-key',
  'sec-websocket-version',
  'sec-websocket-extensions'
])
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm'
}
const TEXT = /\.(html|js|css|json|webmanifest)$/
const REF =
  /["'`(]((?:\.{1,2}\/)*[\w@.\-/]+\.(?:js|css|svg|png|json|webmanifest|woff2?|ico|wasm))["'`)]/g

// ---- download the website into ./web ----
async function download() {
  if (!/^https?:\/\//.test(SITE))
    throw new Error('Site address unknown: set TRADINGPLUS_SITE=https://your-site/path/')
  const base = new URL(SITE.endsWith('/') ? SITE : SITE + '/')
  const tmp = ROOT + '.tmp'
  fs.rmSync(tmp, { recursive: true, force: true })
  const seen = new Set()
  const queue = [
    'index.html',
    'sw.js',
    'manifest.webmanifest',
    'icons/icon.svg',
    'icons/icon-192.png',
    'icons/icon-512.png',
    'icons/icon-maskable-512.png',
    'icons/providers/binance.png',
    'icons/providers/yahoo.png',
    'icons/providers/upstox.png',
    'icons/providers/navia.png'
  ]
  let count = 0
  head('Setup - website')
  info('Downloading ' + bold(base.href))
  while (queue.length && seen.size < 2000) {
    const rel = queue.shift()
    if (seen.has(rel)) continue
    seen.add(rel)
    const url = new URL(rel, base)
    let res
    try {
      res = await fetch(url)
    } catch (e) {
      if (rel === 'index.html') throw e
      continue
    }
    const type = res.headers.get('content-type') || ''
    // a missing file on an SPA host answers with index.html: not the file
    if (!res.ok || (type.includes('text/html') && rel !== 'index.html')) {
      if (rel === 'index.html') throw new Error('index.html: HTTP ' + res.status)
      continue
    }
    const buf = Buffer.from(await res.arrayBuffer())
    if (rel === 'index.html' && buf.includes('/@vite/client')) {
      // a dev server has no build to copy: run as the proxy only for that page (allowed through SITE_ORIGIN)
      warn(
        'That address is a Vite dev server, not a build. Nothing is downloaded; only the proxy runs for it.'
      )
      PROXY_ONLY = true
      return
    }
    const file = path.join(tmp, rel)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, buf)
    count++
    if (TTY)
      process.stdout.write(
        '\r' +
          dim(stamp()) +
          '  ' +
          cyan('[GET]') +
          '  ' +
          count +
          ' files  ' +
          dim(rel.slice(-40).padEnd(40))
      )
    if (!TEXT.test(rel)) continue
    for (const m of buf.toString('utf8').matchAll(REF)) {
      let u
      try {
        u = new URL(m[1], url)
      } catch {
        continue
      }
      if (u.origin !== base.origin || !u.pathname.startsWith(base.pathname)) continue
      queue.push(decodeURIComponent(u.pathname.slice(base.pathname.length)))
    }
  }
  fs.rmSync(ROOT, { recursive: true, force: true })
  fs.renameSync(tmp, ROOT)
  if (TTY) process.stdout.write('\r' + ' '.repeat(90) + '\r')
  ok('Saved ' + count + ' files' + dim(' (offline ready)'))
}

// ---- auto update: one quick look at the site's index.html (it names the hashed assets, so a change = a new build) ----
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
async function autoUpdate() {
  if (NO_AUTO || !/^https?:\/\//.test(SITE)) return
  try {
    const url = new URL('index.html', SITE.endsWith('/') ? SITE : SITE + '/')
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) })
    const type = res.headers.get('content-type') || ''
    if (!res.ok || !type.includes('text/html')) throw new Error('HTTP ' + res.status)
    const remote = Buffer.from(await res.arrayBuffer())
    // a dev server is not a build to copy
    if (remote.includes('/@vite/client')) return
    const local = fs.readFileSync(path.join(ROOT, 'index.html'))
    if (sha(remote) === sha(local)) return ok('Up to date')
    info('Updating in background...')
    await download()
    ok('Updated. Reload the page.')
  } catch (e) {
    warn(
      'Could not check for updates (' +
        (e instanceof Error ? e.message : e) +
        '). Using the saved copy.'
    )
  }
}

// ---- proxy ----
function parse(url) {
  const m = ROUTE.exec(url || '')
  if (!m) return null
  let query = m[3] || ''
  let ctl = {}
  const c = CTRL.exec(query)
  if (c) {
    try {
      ctl = JSON.parse(Buffer.from(c[2], 'base64url').toString('utf8'))
    } catch {
      ctl = {}
    }
    query = query.replace(CTRL, (_a, lead) => lead).replace(/[?&]$/, '')
  }
  return { host: m[1].toLowerCase(), path: (m[2] || '/') + query, ctl }
}

// same-origin pages on a loopback Host only (blocks other sites and DNS rebinding); private targets refused
function allowed(req, t) {
  if (!LOCAL.test(req.headers.host || '')) return false
  return originOk(req) && !PRIVATE.test(t.host)
}

// the page may be this server's own copy or the live website this file was downloaded from (TRADINGPLUS_SITE)
const SITE_ORIGIN = (() => {
  try {
    return new URL(SITE).origin
  } catch {
    return ''
  }
})()

function originOk(req) {
  const o = req.headers.origin
  if (!o) return true
  try {
    const u = new URL(o)
    return u.host === req.headers.host || (SITE_ORIGIN !== '' && u.origin === SITE_ORIGIN)
  } catch {
    return false
  }
}

// CORS + Private Network Access answer, only for an allowed page origin, never a wildcard
function cors(req, res) {
  const o = req.headers.origin
  if (!o || !originOk(req)) return
  res.setHeader('access-control-allow-origin', o)
  res.setHeader('vary', 'Origin')
  res.setHeader('access-control-allow-private-network', 'true')
  res.setHeader('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
  res.setHeader(
    'access-control-allow-headers',
    req.headers['access-control-request-headers'] || '*'
  )
  res.setHeader('access-control-max-age', '600')
}

function build(req, t) {
  const out = {}
  const rm = new Set((t.ctl.remove || []).map((h) => h.toLowerCase()))
  for (const [k, v] of Object.entries(req.headers))
    if (v != null && !HOP.has(k) && !rm.has(k)) out[k] = v
  for (const [k, v] of Object.entries(t.ctl.set || {})) out[k.toLowerCase()] = v
  out.host = t.host
  return out
}

function forward(req, res, t) {
  seeHost(t.host, 'request')
  const lib = t.ctl.scheme === 'http' ? http : https
  const up = lib.request(
    {
      host: t.host.replace(/:\d+$/, ''),
      port: (/:(\d+)$/.exec(t.host) || [])[1],
      path: t.path,
      method: req.method,
      headers: build(req, t)
    },
    (r) => {
      // the provider's own CORS headers must not override ours
      const h = { ...r.headers }
      for (const k of Object.keys(h)) if (k.startsWith('access-control-')) delete h[k]
      res.writeHead(r.statusCode || 502, h)
      r.pipe(res)
    }
  )
  up.on('error', () => {
    warn(bold(t.host) + ' did not answer')
    if (!res.headersSent) res.writeHead(502)
    res.end()
  })
  req.pipe(up)
}

function upgrade(req, socket, head, t) {
  seeHost(t.host, 'live stream')
  const secure = t.ctl.scheme !== 'http'
  const name = t.host.replace(/:\d+$/, '')
  const port = Number((/:(\d+)$/.exec(t.host) || [])[1] || (secure ? 443 : 80))
  const up = secure
    ? tls.connect({ host: name, port, servername: name })
    : net.connect({ host: name, port })
  const kill = () => {
    up.destroy()
    socket.destroy()
  }
  up.on('error', kill)
  socket.on('error', kill)
  up.on(secure ? 'secureConnect' : 'connect', () => {
    const h = build(req, t)
    if (!h.origin) h.origin = (secure ? 'https://' : 'http://') + t.host
    const lines = ['GET ' + t.path + ' HTTP/1.1']
    for (const [k, v] of Object.entries(h))
      lines.push(k + ': ' + (Array.isArray(v) ? v.join(', ') : v))
    lines.push(
      'Upgrade: websocket',
      'Connection: Upgrade',
      'Sec-WebSocket-Key: ' + req.headers['sec-websocket-key'],
      'Sec-WebSocket-Version: ' + (req.headers['sec-websocket-version'] || '13')
    )
    up.write(lines.join('\r\n') + '\r\n\r\n')
    if (head.length) up.write(head)
    up.pipe(socket)
    socket.pipe(up)
  })
}

// ---- static files from ./web ----
function serve(req, res) {
  let rel
  try {
    rel = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  } catch {
    res.writeHead(400)
    return res.end()
  }
  let file = path.join(ROOT, rel)
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
    res.writeHead(403)
    return res.end()
  }
  fs.stat(file, (e, s) => {
    if (!e && s.isDirectory()) file = path.join(file, 'index.html')
    else if (e) file = path.join(ROOT, 'index.html')
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'
    const rs = fs.createReadStream(file)
    rs.on('error', () => {
      res.writeHead(404)
      res.end('not found')
    })
    rs.on('open', () => {
      res.writeHead(200, {
        'content-type': type,
        'service-worker-allowed': '/',
        'cross-origin-opener-policy': 'same-origin',
        'cross-origin-embedder-policy': 'credentialless',
        'cache-control': 'no-cache'
      })
      rs.pipe(res)
    })
  })
}

async function main() {
  // the first download (or --update) must finish before serving; the automatic check runs after the server is up
  const fresh = UPDATE || !fs.existsSync(path.join(ROOT, 'index.html'))
  if (fresh) await download()
  const server = http.createServer((req, res) => {
    const route = (req.url || '').split('?')[0]
    if (route.startsWith('/sync/') && hubMw.length)
      return hubMw[0](req, res, () => {
        res.writeHead(404)
        res.end()
      })
    // other devices (LAN mode) may only use the sync hub, never the proxy or the files
    if (!LOCAL.test(req.headers.host || '')) {
      res.writeHead(403)
      return res.end('forbidden')
    }
    cors(req, res)
    if (req.method === 'OPTIONS' && originOk(req)) {
      res.writeHead(204)
      return res.end()
    }
    // REST liveness probe (api.ts checkProxy, polled while not connected)
    if ((req.url || '').split('?')[0] === '/proxy/__ping') {
      res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' })
      return res.end('tradingplus-proxy')
    }
    const t = parse(req.url)
    if (!t) return serve(req, res)
    if (!allowed(req, t)) {
      warn('Blocked ' + bold(t.host))
      res.writeHead(403)
      return res.end('forbidden')
    }
    forward(req, res, t)
  })
  if (hub)
    hub.attach({
      middlewares: { use: (f) => hubMw.push(f) },
      httpServer: server,
      // the live website this file came from counts as the server's own page for the hub
      site: SITE_ORIGIN,
      // asked from the sync dialog: listen on the local network too, same port, no restart
      lan: (done) => {
        if (LAN) return done()
        const addr = server.address()
        const port = addr && typeof addr === 'object' ? addr.port : 0
        if (!port) return
        LAN = true
        server.close()
        server.once('error', () => {
          LAN = false
          server.listen(port, '127.0.0.1')
        })
        server.listen(port, '0.0.0.0', () => {
          server.removeAllListeners('error')
          console.log('Sync hub: LAN port ' + port)
          done()
        })
      }
    })
  server.on('upgrade', (req, socket, head) => {
    // the sync hub answers its own upgrades (its listener is registered above)
    if ((req.url || '').startsWith('/sync/')) return
    // link socket: open = proxy alive; the app watches it (api.ts openLink)
    if ((req.url || '').split('?')[0] === '/proxy/__link') {
      const key = req.headers['sec-websocket-key']
      if (!LOCAL.test(req.headers.host || '') || !originOk(req) || typeof key !== 'string')
        return socket.destroy()
      const accept = crypto
        .createHash('sha1')
        .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
        .digest('base64')
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' +
          accept +
          '\r\n\r\n'
      )
      socket.on('error', () => socket.destroy())
      ok('App connected')
      socket.on('close', () => warn('App disconnected'))
      socket.on('data', (d) => {
        if (d.length > 0 && (d[0] & 0x0f) === 8) socket.end()
      })
      return
    }
    const t = parse(req.url)
    if (!t || !allowed(req, t)) return socket.destroy()
    upgrade(req, socket, head, t)
  })
  const start = (port, retry) => {
    server.once('error', (e) => {
      if (e.code === 'EADDRINUSE' && retry) return start(port + 1, false)
      fail(
        e.code === 'EADDRINUSE'
          ? 'Port ' +
              port +
              ' is already in use. Close the other Trading+ window, or pass another port.'
          : e.message
      )
      process.exit(1)
    })
    server.listen(port, LAN ? '0.0.0.0' : '127.0.0.1', () => {
      server.removeAllListeners('error')
      const rows = [
        ['Mode', PROXY_ONLY ? 'proxy only (dev page ' + SITE + ')' : 'offline app + proxy'],
        ['Address', 'http://localhost:' + port],
        ['Proxy', 'ready for market-data providers'],
        ['Updates', NO_AUTO ? 'automatic check off' : 'checked in the background after start'],
        ['Sync', hub ? (LAN ? 'open to the local network' : 'this device only') : 'not installed']
      ]
      if (!PROXY_ONLY) rows.splice(2, 0, ['Serving', ROOT])
      if (!process.env.TRADINGPLUS_LAUNCHER) logo()
      if (!process.env.TRADINGPLUS_LAUNCHER) head('Start - tradingplus-proxy')
      table(rows)
      console.log('')
      if (LAN) warn('Sync hub on LAN port ' + port)
      ok('Ready. Keep this window open.')
      if (!PROXY_ONLY) openBrowser(port)
      // background: never delays the start; offline it only prints a warning
      if (!fresh && !PROXY_ONLY) void autoUpdate()
    })
  }
  start(PORT, !EXPLICIT)
}

main().catch((e) => {
  fail(e instanceof Error ? e.message : String(e))
  process.exit(1)
})
