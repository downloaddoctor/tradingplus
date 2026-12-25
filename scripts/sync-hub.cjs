'use strict'
// GENERATED from packages/tradingplus-ui/syncHub.ts by scripts/gen-sync-hub.mjs. Do not edit by hand.
const { createHash, randomBytes } = require('node:crypto')
const { createSocket } = require('node:dgram')
const { networkInterfaces } = require('node:os')
// Same-network device hub for dev/preview (run with --host so other devices on the LAN can open the page).
// It only relays: devices connect with a WebSocket (/sync/ws) and send messages on it. Fallback when a WebSocket
// cannot open: Server-Sent Events (/sync/events) plus POST /sync/send. It stores nothing. Presence = every connected
// device with its 'sharing' flag. 'sync' payloads are relayed only when BOTH devices have sharing on; link
// requests/accepts are decided by the users.
const MAX = 8 * 1024 * 1024
const ID = /^[\w-]{6,64}$/
const BEAT = 2e4
// reported by the device itself; clients that send none count as a computer
const kindOf = (x) => (x === 'phone' || x === 'tablet' ? x : 'computer')
const devices = new Map()
// origin of the live website the offline server was downloaded from; its page counts as the server's own (set by attach)
let siteOrigin = ''
const plainHost = (h) =>
  h === 'localhost' ||
  h.endsWith('.local') ||
  h.startsWith('[') ||
  /^\d{1,3}(\.\d{1,3}){3}$/.test(h)
function sameOrigin(req) {
  const o = req.headers.origin
  if (!o) return true
  try {
    const u = new URL(o)
    return (
      (u.host === req.headers.host && plainHost(u.hostname)) ||
      (siteOrigin !== '' && u.origin === siteOrigin)
    )
  } catch {
    return false
  }
}
const mine = () =>
  [...devices.values()].map((d) => ({
    id: d.id,
    name: d.name,
    kind: d.kind,
    sharing: d.sharing
  }))
// ---- server to server ----
// A device types the 6-character code of another server (the code is its LAN ip, see encode/decode); this server then
// dials ws://ip:24730/sync/bridge. Each side lists the other's devices as its own peers and routes messages through
// the link. Only each server's own devices are shared, never a third server's. Linking still needs the users' consent.
const HUB = randomBytes(8).toString('hex')
const HUB_PORT = 24730
const bridges = new Set()
const remote = new Map()
/** Tells this server's devices who is around: its own devices and those of linked servers. */
function tell() {
  const list = [
    ...mine(),
    ...[...remote.values()].map((f) => ({
      id: f.id,
      name: f.name,
      kind: f.kind,
      sharing: f.sharing
    }))
  ]
  for (const d of devices.values()) d.send('peers', list)
}
function presence() {
  tell()
  const list = mine()
  for (const b of bridges)
    b.send({
      t: 'peers',
      list
    })
}
/** Private LAN ip to 6 characters (0-9, A-Z): 192.168/16, 172.16/12 and 10/8 ranges. Empty when not encodable. */
function encode(ip) {
  const p = ip.split('.').map(Number)
  let n = -1
  if (p[0] === 192 && p[1] === 168) n = p[2] * 256 + p[3]
  else if (p[0] === 172 && p[1] >= 16 && p[1] <= 31)
    n = 65536 + (p[1] - 16) * 65536 + p[2] * 256 + p[3]
  else if (p[0] === 10) n = 65536 + 1048576 + p[1] * 65536 + p[2] * 256 + p[3]
  return n < 0 ? '' : n.toString(36).toUpperCase().padStart(6, '0')
}
/** The reverse of encode: 'ip:24730', or empty for a bad code. */
function decode(code) {
  if (!/^[0-9A-Za-z]{6}$/.test(code)) return ''
  const n = parseInt(code, 36)
  let ip
  if (n < 65536) ip = [192, 168, n >> 8, n & 255]
  else if (n < 65536 + 1048576) {
    const k = n - 65536
    ip = [172, 16 + (k >> 16), (k >> 8) & 255, k & 255]
  } else {
    const k = n - 65536 - 1048576
    if (k >= 16777216) return ''
    ip = [10, k >> 16, (k >> 8) & 255, k & 255]
  }
  return ip.join('.') + ':' + HUB_PORT
}
/** One connection to another server, from either end; the handlers it returns are fed by the transport. */
function linkUp(link) {
  link.raw(
    JSON.stringify({
      t: 'hello',
      hub: HUB
    })
  )
  const drop = (b) => {
    bridges.delete(b)
    for (const [id, f] of remote) if (f.via === b) remote.delete(id)
  }
  return {
    message: (text) => {
      let m
      try {
        m = JSON.parse(text)
      } catch {
        return
      }
      if (!m || typeof m !== 'object') return
      if (m.t === 'hello' && typeof m.hub === 'string' && !link.bridge) {
        if (m.hub === HUB) return link.end()
        const initiator = link.out ? HUB : m.hub
        const have = [...bridges].find((b) => b.hub === m.hub)
        if (have) {
          if (have.initiator <= initiator) return link.end()
          drop(have)
          have.close()
        }
        const b = {
          hub: m.hub,
          initiator,
          send: (x) => link.raw(JSON.stringify(x)),
          close: link.end
        }
        link.bridge = b
        bridges.add(b)
        presence()
        return
      }
      const b = link.bridge
      if (!b) return
      if (m.t === 'peers' && Array.isArray(m.list)) {
        for (const [id, f] of remote) if (f.via === b) remote.delete(id)
        for (const x of m.list) {
          const p = x ?? {}
          if (typeof p.id !== 'string' || !ID.test(p.id) || devices.has(p.id)) continue
          const name = typeof p.name === 'string' ? p.name.slice(0, 40) : 'Device'
          const kind = kindOf(p.kind)
          remote.set(p.id, {
            id: p.id,
            name,
            kind,
            sharing: p.sharing === true,
            via: b
          })
        }
        tell()
      } else if (m.t === 'msg' && typeof m.to === 'string' && typeof m.type === 'string') {
        const to = devices.get(m.to)
        const far = typeof m.from === 'string' ? remote.get(m.from) : undefined
        if (!to || !far || far.via !== b) return
        if (m.type === 'sync' && !(far.sharing && to.sharing)) return
        to.send('msg', {
          from: far.id,
          name: far.name,
          type: m.type,
          data: m.data
        })
      }
    },
    down: () => {
      const b = link.bridge
      if (!b) return
      drop(b)
      tell()
    }
  }
}
/** Dials another server and redials (1 s to 30 s) until the returned stop function is called. */
function dial(addr) {
  let delay = 1e3
  let stopped = false
  let sock
  const later = () => {
    if (stopped) return
    setTimeout(go, delay).unref()
    delay = Math.min(delay * 2, 3e4)
  }
  const go = () => {
    if (stopped) return
    let ws
    try {
      ws = new WebSocket('ws://' + addr + '/sync/bridge')
    } catch {
      return later()
    }
    sock = ws
    let handler
    ws.onopen = () => {
      delay = 1e3
      handler = linkUp({
        out: true,
        raw: (t) => {
          if (ws.readyState === 1) ws.send(t)
        },
        end: () => ws.close()
      })
    }
    ws.onmessage = (e) => handler?.message(String(e.data))
    ws.onerror = () => undefined
    ws.onclose = () => {
      handler?.down()
      later()
    }
  }
  go()
  return () => {
    stopped = true
    sock?.close()
  }
}
let webPort = () => 0
// set by the offline server: re-opens its port to the local network without a restart
let lanHook
/** This server's addresses on the local network (ip:port); the sync dialog shows them so another device can open this server. */
function lanAddrs() {
  const port = webPort()
  if (!port) return []
  const out = []
  for (const list of Object.values(networkInterfaces()))
    for (const i of list ?? [])
      if (i.family === 'IPv4' && !i.internal) out.push(i.address + ':' + port)
  return out
}
// servers linked by code from the sync dialog (ip:port -> stop function)
const manual = new Map()
const codeOf = (addr) => encode(addr.split(':')[0])
const hubStatus = () => ({
  addrs: lanAddrs(),
  codes: lanAddrs()
    .map((a) => codeOf(a))
    .filter(Boolean),
  linked: [...manual.keys()].map(codeOf),
  auto: [...auto.keys()].map(codeOf).filter(Boolean),
  // true while the server is local-only and can be opened to the network from the dialog
  lan: lanHook !== undefined && webPort() === 0
})
function announce() {
  for (const d of devices.values()) d.send('hub', hubStatus())
}
// ---- discovery ----
// Servers on the same network find each other by themselves: each one broadcasts a small UDP beacon and dials the
// servers whose beacons it hears. Linking devices still needs the users' consent. Nothing is stored.
const DISCO_PORT = 24731
const auto = new Map()
let discovering = false
function beaconTargets() {
  const out = ['255.255.255.255']
  for (const list of Object.values(networkInterfaces()))
    for (const i of list ?? [])
      if (i.family === 'IPv4' && !i.internal) {
        const a = i.address.split('.').map(Number)
        const m = i.netmask.split('.').map(Number)
        out.push(a.map((x, k) => x | (~m[k] & 255)).join('.'))
      }
  return out
}
function discover() {
  if (discovering) return
  discovering = true
  const sock = createSocket({
    type: 'udp4',
    reuseAddr: true
  })
  sock.on('error', () => undefined)
  sock.on('message', (buf, rinfo) => {
    let m
    try {
      m = JSON.parse(buf.toString('utf8'))
    } catch {
      return
    }
    if (!m || typeof m !== 'object' || m.app !== 'tradingplus') return
    if (typeof m.hub !== 'string' || m.hub === HUB) return
    if (typeof m.port !== 'number' || m.port < 1 || m.port > 65535) return
    const addr = rinfo.address + ':' + m.port
    const have = auto.get(addr)
    if (have) {
      have.seen = Date.now()
      return
    }
    if (manual.has(addr)) return
    auto.set(addr, {
      stop: dial(addr),
      seen: Date.now()
    })
    announce()
  })
  const beat = () => {
    const port = webPort()
    if (!port) return
    const msg = Buffer.from(
      JSON.stringify({
        app: 'tradingplus',
        hub: HUB,
        port
      })
    )
    for (const t of beaconTargets()) sock.send(msg, DISCO_PORT, t, () => undefined)
  }
  const sweep = () => {
    let changed = false
    for (const [addr, a] of auto)
      if (Date.now() - a.seen > 15e3) {
        a.stop()
        auto.delete(addr)
        changed = true
      }
    if (changed) announce()
  }
  sock.bind(DISCO_PORT, () => {
    try {
      sock.setBroadcast(true)
    } catch {
      return
    }
    setInterval(() => {
      beat()
      sweep()
    }, 2e3).unref()
    beat()
  })
}
function join(q, trusted, send, close) {
  const id = q.get('id') ?? ''
  devices.get(id)?.close()
  const dev = {
    id,
    name: (q.get('name') ?? 'Device').slice(0, 40),
    kind: kindOf(q.get('kind')),
    sharing: q.get('sharing') === '1',
    trusted,
    send,
    close
  }
  devices.set(id, dev)
  presence()
  dev.send('hub', hubStatus())
  return dev
}
function leave(dev) {
  if (devices.get(dev.id) !== dev) return
  devices.delete(dev.id)
  presence()
}
/** Handles one message of a connected device; returns the HTTP status used by the REST fallback. */
function relay(from, m) {
  if (typeof m.type !== 'string') return 403
  if (m.type === 'state') {
    const d = m.data ?? {}
    if (typeof d.sharing === 'boolean') from.sharing = d.sharing
    if (typeof d.name === 'string') from.name = d.name.slice(0, 40)
    presence()
    return 204
  }
  // these change what the server itself does, so another site's page may not send them
  if ((m.type === 'lan' || m.type === 'connect') && !from.trusted) return 403
  if (m.type === 'lan') {
    if (lanHook && webPort() === 0) lanHook(() => announce())
    return 204
  }
  if (m.type === 'connect') {
    const d = m.data ?? {}
    const addr = typeof d.code === 'string' ? decode(d.code.trim()) : ''
    if (!addr) return 403
    if (d.on === true) {
      if (!manual.has(addr)) manual.set(addr, dial(addr))
    } else {
      manual.get(addr)?.()
      manual.delete(addr)
    }
    announce()
    return 204
  }
  const to = m.to ? devices.get(m.to) : undefined
  if (!to) {
    const far = m.to ? remote.get(m.to) : undefined
    if (!far) return 404
    if (m.type === 'sync' && !(from.sharing && far.sharing)) return 403
    far.via.send({
      t: 'msg',
      to: far.id,
      from: from.id,
      type: m.type,
      data: m.data
    })
    return 204
  }
  if (m.type === 'sync' && !(from.sharing && to.sharing)) return 403
  to.send('msg', {
    from: from.id,
    name: from.name,
    type: m.type,
    data: m.data
  })
  return 204
}
// ---- WebSocket (RFC 6455, text messages only) ----
function frame(opcode, payload) {
  const n = payload.length
  const head = Buffer.alloc(n < 126 ? 2 : n < 65536 ? 4 : 10)
  head[0] = 128 | opcode
  if (n < 126) head[1] = n
  else if (n < 65536) {
    head[1] = 126
    head.writeUInt16BE(n, 2)
  } else {
    head[1] = 127
    head.writeBigUInt64BE(BigInt(n), 2)
  }
  return Buffer.concat([head, payload])
}
/** Feeds raw socket chunks in; calls back once per complete message or control frame. */
function reader(onFrame, fail) {
  let chunks = []
  let have = 0
  let need = 2
  let parts = []
  let size = 0
  let kind = 0
  return (chunk) => {
    chunks.push(chunk)
    have += chunk.length
    // wait for a whole frame before joining the chunks, so a large message is not re-copied per packet
    while (have >= need) {
      const buf = Buffer.concat(chunks)
      chunks = [buf]
      const short = buf[1] & 127
      const at = short === 126 ? 4 : short === 127 ? 10 : 2
      // client frames must be masked
      if (!(buf[1] & 128)) return fail()
      if (buf.length < at + 4) {
        need = at + 4
        return
      }
      const len =
        short === 126 ? buf.readUInt16BE(2) : short === 127 ? Number(buf.readBigUInt64BE(2)) : short
      if (len + size > MAX) return fail()
      const end = at + 4 + len
      if (buf.length < end) {
        need = end
        return
      }
      const mask = buf.subarray(at, at + 4)
      const data = Buffer.from(buf.subarray(at + 4, end))
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3]
      const fin = (buf[0] & 128) !== 0
      const opcode = buf[0] & 15
      chunks = [buf.subarray(end)]
      have = buf.length - end
      need = 2
      if (opcode >= 8) {
        onFrame(opcode, data)
        continue
      }
      if (opcode !== 0) kind = opcode
      parts.push(data)
      size += data.length
      if (!fin) continue
      const whole = Buffer.concat(parts)
      parts = []
      size = 0
      onFrame(kind, whole)
    }
  }
}
/** The server side of a server link (RFC 6455); only servers connect here, never browser pages. */
function bridgeIn(req, socket, head) {
  const key = req.headers['sec-websocket-key']
  if (!key || req.headers.origin) {
    socket.end('HTTP/1.1 403 Forbidden\r\nconnection: close\r\n\r\n')
    return
  }
  const accept = createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64')
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\n' +
      'sec-websocket-accept: ' +
      accept +
      '\r\n\r\n'
  )
  const write = (opcode, payload) => {
    if (socket.writable) socket.write(frame(opcode, payload))
  }
  const link = linkUp({
    out: false,
    raw: (t) => write(1, Buffer.from(t)),
    end: () => {
      write(8, Buffer.alloc(0))
      socket.end()
    }
  })
  let alive = true
  const beat = setInterval(() => {
    if (!alive) return void socket.destroy()
    alive = false
    write(9, Buffer.alloc(0))
  }, BEAT)
  const read = reader(
    (opcode, payload) => {
      if (opcode === 8) {
        if (socket.writable) socket.end(frame(8, payload.subarray(0, 2)))
        return
      }
      if (opcode === 9) return write(10, payload)
      if (opcode === 1) link.message(payload.toString('utf8'))
    },
    () => socket.destroy()
  )
  socket.on('data', (chunk) => {
    alive = true
    read(chunk)
  })
  socket.on('error', () => socket.destroy())
  socket.on('close', () => {
    clearInterval(beat)
    link.down()
  })
  if (head.length > 0) read(head)
}
function upgrade(req, socket, head) {
  const url = new URL(req.url ?? '', 'http://x')
  if (url.pathname === '/sync/bridge') return bridgeIn(req, socket, head)
  // other upgrades (Vite HMR) belong to someone else
  if (url.pathname !== '/sync/ws') return
  const key = req.headers['sec-websocket-key']
  // any page origin may connect (a hosted page uses this server by its ip); linking still needs the users' consent
  if (!key || !ID.test(url.searchParams.get('id') ?? '')) {
    socket.end('HTTP/1.1 403 Forbidden\r\nconnection: close\r\n\r\n')
    return
  }
  const accept = createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64')
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\n' +
      'sec-websocket-accept: ' +
      accept +
      '\r\n\r\n'
  )
  const write = (opcode, payload) => {
    if (socket.writable) socket.write(frame(opcode, payload))
  }
  let alive = true
  const dev = join(
    url.searchParams,
    sameOrigin(req),
    (ev, data) =>
      write(
        1,
        Buffer.from(
          JSON.stringify({
            ev,
            data
          })
        )
      ),
    // another connection took this id: close code 4001 tells the client not to reconnect
    () => {
      write(8, Buffer.from([4001 >> 8, 4001 & 255]))
      socket.end()
    }
  )
  const beat = setInterval(() => {
    if (!alive) return void socket.destroy()
    alive = false
    write(9, Buffer.alloc(0))
  }, BEAT)
  const read = reader(
    (opcode, payload) => {
      if (opcode === 8) {
        if (socket.writable) socket.end(frame(8, payload.subarray(0, 2)))
        return
      }
      if (opcode === 9) return write(10, payload)
      if (opcode !== 1 || devices.get(dev.id) !== dev) return
      try {
        relay(dev, JSON.parse(payload.toString('utf8')))
      } catch {}
    },
    () => socket.destroy()
  )
  const onData = (chunk) => {
    alive = true
    read(chunk)
  }
  socket.on('data', onData)
  socket.on('error', () => socket.destroy())
  socket.on('close', () => {
    clearInterval(beat)
    leave(dev)
  })
  if (head.length > 0) onData(head)
}
// ---- REST fallback ----
function body(req) {
  return new Promise((resolve) => {
    const parts = []
    let size = 0
    req.on('data', (c) => {
      size += c.length
      if (size > MAX) {
        resolve(null)
        req.destroy()
        return
      }
      parts.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')))
    req.on('error', () => resolve(null))
  })
}
function events(req, res) {
  const q = new URL(req.url ?? '', 'http://x').searchParams
  if (!ID.test(q.get('id') ?? '')) {
    res.writeHead(400)
    res.end()
    return
  }
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-store',
    connection: 'keep-alive',
    'x-accel-buffering': 'no'
  })
  res.write('retry: 3000\n\n')
  const beat = setInterval(() => res.write(': ping\n\n'), BEAT)
  const dev = join(
    q,
    // the request passed the same-origin check of the middleware
    true,
    (ev, data) => res.write('event: ' + ev + '\ndata: ' + JSON.stringify(data) + '\n\n'),
    () => {
      clearInterval(beat)
      res.end('event: replaced\ndata: {}\n\n')
    }
  )
  req.on('close', () => {
    clearInterval(beat)
    leave(dev)
  })
}
async function send(req, res) {
  const text = await body(req)
  let m
  try {
    m = JSON.parse(text ?? '')
    // 'null' and other non-objects parse, but reading a field of null would reject unhandled and stop the server
    if (!m || typeof m !== 'object') throw new Error('not a message')
  } catch {
    res.writeHead(400)
    res.end()
    return
  }
  const from = m.from ? devices.get(m.from) : undefined
  res.writeHead(from ? relay(from, m) : 403)
  res.end()
}
function attach(s) {
  webPort = () => {
    const a = s.httpServer?.address()
    if (!a || typeof a !== 'object') return 0
    const { port = 0, address = '' } = a
    // bound to this device only: nobody else can reach it, so nothing is advertised
    return address === '127.0.0.1' || address === '::1' ? 0 : port
  }
  lanHook = s.lan
  siteOrigin = s.site ?? ''
  s.httpServer?.on('upgrade', upgrade)
  discover()
  s.middlewares.use((req, res, next) => {
    const path = (req.url ?? '').split('?')[0]
    if (path !== '/sync/events' && path !== '/sync/send') return next()
    if (!sameOrigin(req)) {
      res.writeHead(403)
      res.end('forbidden')
      return
    }
    if (path === '/sync/events' && req.method === 'GET') return events(req, res)
    if (path === '/sync/send' && req.method === 'POST') {
      void send(req, res)
      return
    }
    res.writeHead(405)
    res.end()
  })
}
function syncHub() {
  return {
    name: 'tradingplus-sync-hub',
    configureServer: (s) => attach(s),
    configurePreviewServer: (s) => attach(s)
  }
}

exports.attach = attach
exports.syncHub = syncHub
