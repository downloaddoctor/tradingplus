import crypto from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import tls from 'node:tls'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Duplex } from 'node:stream'
import type { Plugin } from 'vite'

// Dumb forwarding proxy for dev/preview. It has no provider knowledge: the app (data-adapters/src/api.ts) requests
// /proxy/<host>/<path>?<query>&__px=<base64url JSON {set, remove, scheme}>; the proxy strips __px, copies the browser
// headers, deletes the names in `remove`, applies the headers in `set`, calls <scheme>://<host>/<path> (or a WebSocket
// upgrade on it) and streams the answer back. New providers, headers or hosts never touch this file.
// Safety: only same-origin pages may use it, and loopback/private targets are refused.
const ROUTE = /^\/proxy\/([^/?]+)(\/[^?]*)?(\?.*)?$/
const CTRL = /(^|[?&])__px=([^&]*)&?/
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
const PRIVATE =
  /^(localhost|.*\.local|.*\.internal|\[.*\]|127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/

interface Ctl {
  set?: Record<string, string>
  remove?: string[]
  scheme?: 'http' | 'https'
}
interface Target {
  host: string
  path: string
  ctl: Ctl
}

function parse(url: string | undefined): Target | null {
  const m = ROUTE.exec(url ?? '')
  if (!m) return null
  let query = m[3] ?? ''
  let ctl: Ctl = {}
  const c = CTRL.exec(query)
  if (c) {
    try {
      ctl = JSON.parse(Buffer.from(c[2], 'base64url').toString('utf8')) as Ctl
    } catch {
      ctl = {}
    }
    query = query.replace(CTRL, (_all, lead: string) => lead).replace(/[?&]$/, '')
  }
  return { host: m[1].toLowerCase(), path: (m[2] ?? '/') + query, ctl }
}

function allowed(req: IncomingMessage, t: Target): boolean {
  const o = req.headers.origin
  if (o) {
    try {
      if (new URL(o).host !== req.headers.host) return false
    } catch {
      return false
    }
  }
  return !PRIVATE.test(t.host)
}

// browser headers minus hop-by-hop, minus ctl.remove, plus ctl.set
function build(req: IncomingMessage, t: Target): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {}
  const rm = new Set((t.ctl.remove ?? []).map((h) => h.toLowerCase()))
  for (const [k, v] of Object.entries(req.headers)) {
    if (v != null && !HOP.has(k) && !rm.has(k)) out[k] = v
  }
  for (const [k, v] of Object.entries(t.ctl.set ?? {})) out[k.toLowerCase()] = v
  out.host = t.host
  return out
}

function forward(req: IncomingMessage, res: ServerResponse, t: Target): void {
  const lib = t.ctl.scheme === 'http' ? http : https
  const up = lib.request(
    {
      host: t.host.replace(/:\d+$/, ''),
      port: /:(\d+)$/.exec(t.host)?.[1],
      path: t.path,
      method: req.method,
      headers: build(req, t)
    },
    (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers)
      r.pipe(res)
    }
  )
  up.on('error', () => {
    if (!res.headersSent) res.writeHead(502)
    res.end()
  })
  req.pipe(up)
}

function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer, t: Target): void {
  const secure = t.ctl.scheme !== 'http'
  const name = t.host.replace(/:\d+$/, '')
  const port = Number(/:(\d+)$/.exec(t.host)?.[1] ?? (secure ? 443 : 80))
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
      'Sec-WebSocket-Key: ' + String(req.headers['sec-websocket-key']),
      'Sec-WebSocket-Version: ' + String(req.headers['sec-websocket-version'] ?? '13')
    )
    up.write(lines.join('\r\n') + '\r\n\r\n')
    if (head.length) up.write(head)
    up.pipe(socket)
    socket.pipe(up)
  })
}

// Completes a bare WebSocket handshake and keeps the socket open; it closes when the server stops.
function link(req: IncomingMessage, socket: Duplex): void {
  const key = req.headers['sec-websocket-key']
  const o = req.headers.origin
  let same = !o
  try {
    same = same || (o !== undefined && new URL(o).host === req.headers.host)
  } catch {
    same = false
  }
  if (typeof key !== 'string' || !same) {
    socket.destroy()
    return
  }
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
  // a close frame from the browser ends the link; anything else is ignored
  socket.on('data', (d: Buffer) => {
    if (d.length > 0 && (d[0] & 0x0f) === 8) socket.end()
  })
}

interface Hooks {
  middlewares: {
    use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void
  }
  httpServer: {
    on: (ev: 'upgrade', fn: (req: IncomingMessage, socket: Duplex, head: Buffer) => void) => void
  } | null
}

function attach(s: Hooks): void {
  s.middlewares.use((req, res, next) => {
    // REST liveness probe (api.ts checkProxy, polled while not connected)
    if ((req.url ?? '').split('?')[0] === '/proxy/__ping') {
      res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' })
      res.end('tradingplus-proxy')
      return
    }
    const t = parse(req.url)
    if (!t) return next()
    if (!allowed(req, t)) {
      res.writeHead(403)
      res.end('forbidden')
      return
    }
    forward(req, res, t)
  })
  s.httpServer?.on('upgrade', (req, socket, head) => {
    // link socket: open = proxy alive; the app watches it (api.ts openLink)
    if ((req.url ?? '').split('?')[0] === '/proxy/__link') {
      link(req, socket)
      return
    }
    const t = parse(req.url)
    // anything else (Vite HMR) is left to its own upgrade handler
    if (!t) return
    if (!allowed(req, t)) {
      socket.destroy()
      return
    }
    upgrade(req, socket, head, t)
  })
}

export function hostProxy(): Plugin {
  return {
    name: 'tradingplus-host-proxy',
    configureServer: (s) => attach(s as unknown as Hooks),
    configurePreviewServer: (s) => attach(s as unknown as Hooks)
  }
}
