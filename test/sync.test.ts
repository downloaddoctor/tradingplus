import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import http from 'node:http'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import type { AddressInfo, Socket } from 'node:net'

const { attach } = createRequire(import.meta.url)('../scripts/sync-hub.cjs')

type Hub = { linked: string[] }
type HubSocket = Socket & { hubs: Hub[] }

let lanCalls = 0
let middleware: (req: http.IncomingMessage, res: http.ServerResponse, next: () => void) => void
const server = http.createServer((req, res) => middleware(req, res, () => res.end()))
const port = () => (server.address() as AddressInfo).port

// a masked client text frame (short payloads only)
function frame(text: string) {
  const data = Buffer.from(text)
  const mask = randomBytes(4)
  const body = Buffer.from(data.map((b, i) => b ^ mask[i & 3]))
  return Buffer.concat([Buffer.from([0x81, 0x80 | data.length]), mask, body])
}

function open(id: string, origin: string, host = '') {
  return new Promise<HubSocket>((resolve, reject) => {
    const headers: Record<string, string> = {
      connection: 'Upgrade',
      upgrade: 'websocket',
      'sec-websocket-key': randomBytes(16).toString('base64'),
      'sec-websocket-version': '13'
    }
    if (origin) headers.origin = origin
    if (host) headers.host = host
    const req = http.request({
      host: '127.0.0.1',
      port: port(),
      path: '/sync/ws?id=' + id,
      headers
    })
    req.on('upgrade', (_res, raw, head) => {
      const socket = raw as HubSocket
      socket.hubs = []
      let buf: Buffer = Buffer.alloc(0)
      socket.on('data', (chunk: Buffer) => {
        buf = Buffer.concat([buf, chunk])
        for (;;) {
          if (buf.length < 2) return
          const short = buf[1] & 0x7f
          const at = short === 126 ? 4 : 2
          if (buf.length < at) return
          const len = short === 126 ? buf.readUInt16BE(2) : short
          if (buf.length < at + len) return
          if ((buf[0] & 0x0f) === 1) {
            const m = JSON.parse(buf.subarray(at, at + len).toString('utf8'))
            if (m.ev === 'hub') socket.hubs.push(m.data)
          }
          buf = buf.subarray(at + len)
        }
      })
      // the first frame (the hub status) often arrives together with the 101 response
      if (head.length > 0) socket.emit('data', head)
      resolve(socket)
    })
    req.on('error', reject)
    req.end()
  })
}

const wait = () => new Promise((resolve) => setTimeout(resolve, 200))

async function sendLan(id: string, origin: string) {
  const socket = await open(id, origin)
  socket.write(frame(JSON.stringify({ type: 'lan' })))
  await wait()
  socket.destroy()
}

// links (on) or unlinks the server with code 000001; returns the codes the hub reports as linked
async function sendConnect(id: string, origin: string, on: boolean) {
  const socket = await open(id, origin)
  await wait()
  socket.write(frame(JSON.stringify({ type: 'connect', data: { code: '000001', on } })))
  await wait()
  socket.destroy()
  return socket.hubs.at(-1)?.linked
}

// the REST fallback: an event stream registers the device, a POST carries the message
function sendLanRest(id: string) {
  const base = 'http://127.0.0.1:' + port()
  return new Promise<number>((resolve, reject) => {
    const events = http.get(base + '/sync/events?id=' + id, (stream) => {
      stream.once('data', async () => {
        const res = await fetch(base + '/sync/send', {
          method: 'POST',
          body: JSON.stringify({ from: id, type: 'lan' })
        })
        events.destroy()
        resolve(res.status)
      })
    })
    events.on('error', reject)
  })
}

beforeAll(async () => {
  attach({
    middlewares: { use: (fn: typeof middleware) => (middleware = fn) },
    httpServer: server,
    site: 'https://site.example',
    lan: () => lanCalls++
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
})
afterAll(() => {
  server.closeAllConnections()
  server.close()
})

describe('sync hub: only the own page opens or links the server', () => {
  it('ignores a lan request from another origin', async () => {
    const before = lanCalls
    await sendLan('foreign-page', 'http://example.com')
    expect(lanCalls).toBe(before)
  })
  it('opens the server for the own page, the live site and a non-browser client', async () => {
    const before = lanCalls
    await sendLan('own-page-1', 'http://127.0.0.1:' + port())
    expect(lanCalls).toBe(before + 1)
    await sendLan('site-page', 'https://site.example')
    expect(lanCalls).toBe(before + 2)
    await sendLan('no-origin', '')
    expect(lanCalls).toBe(before + 3)
  })
  it('links and unlinks servers only for allowed origins', async () => {
    expect(await sendConnect('foreign-link', 'http://example.com', true)).toEqual([])
    expect(await sendConnect('own-link-1', 'http://127.0.0.1:' + port(), true)).toEqual(['000001'])
    expect(await sendConnect('foreign-unlink', 'http://example.com', false)).toEqual(['000001'])
    expect(await sendConnect('own-link-2', '', false)).toEqual([])
  })
  it('ignores a lan request whose Host is a hostname (DNS rebinding)', async () => {
    const before = lanCalls
    const s = await open('rebind-page', 'http://evil.example:' + port(), 'evil.example:' + port())
    s.write(frame(JSON.stringify({ type: 'lan' })))
    await wait()
    s.destroy()
    expect(lanCalls).toBe(before)
  })
  it('delivers through the REST fallback', async () => {
    const before = lanCalls
    expect(await sendLanRest('rest-page')).toBe(204)
    expect(lanCalls).toBe(before + 1)
  })
})
