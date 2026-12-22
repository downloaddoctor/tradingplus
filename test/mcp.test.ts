import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { spawn, type ChildProcess } from 'node:child_process'
import http from 'node:http'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any

const schemas = createRequire(import.meta.url)('../scripts/mcp-schemas.cjs') as { name: string }[]
const server = fileURLToPath(new URL('../scripts/mcp-server.cjs', import.meta.url))
const base = 'http://127.0.0.1:7399'

let p: ChildProcess
let n = 0
const waiting = new Map<number, (m: Json) => void>()

const rpc = (method: string, params: Json): Promise<Json> =>
  new Promise((res) => {
    const id = ++n
    waiting.set(id, res)
    p.stdin!.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  })
const call = async (name: string, args: Json) =>
  (await rpc('tools/call', { name, arguments: args })).result

beforeAll(() => {
  p = spawn(process.execPath, [server], {
    stdio: ['pipe', 'pipe', 'inherit'],
    env: { ...process.env, TRADINGPLUS_PORT: '7399', TRADINGPLUS_TOKEN: 'test' }
  })
  let buf = ''
  p.stdout!.setEncoding('utf8')
  p.stdout!.on('data', (c: string) => {
    buf += c
    let i: number
    while ((i = buf.indexOf('\n')) >= 0) {
      const m = JSON.parse(buf.slice(0, i))
      buf = buf.slice(i + 1)
      const w = waiting.get(m.id)
      if (w) {
        waiting.delete(m.id)
        w(m)
      }
    }
  })
})
afterAll(() => {
  p.kill()
})

describe('mcp relay', () => {
  const seen: Json[] = []

  it('initializes and lists the schema tools', async () => {
    const init = await rpc('initialize', { protocolVersion: '2024-11-05' })
    expect(init.result.serverInfo.name).toBe('tradingplus')
    const list = await rpc('tools/list', {})
    expect(list.result.tools.length).toBe(schemas.length)
    const names = list.result.tools.map((x: { name: string }) => x.name)
    for (const t of [
      'datasets',
      'get_bars',
      'summarize',
      'run_backtest',
      'sweep',
      'final_holdout',
      'render_chart'
    ]) {
      expect(names).toContain(t)
    }
  })

  it('reports an error when no app is connected, and for unknown tools', async () => {
    const none = await call('datasets', {})
    expect(none.isError).toBe(true)
    expect(none.content[0].text).toMatch(/open the Trading\+ app/)
    expect((await rpc('tools/call', { name: 'nope', arguments: {} })).error).toBeTruthy()
  })

  it('relays calls to a connected app and returns images', async () => {
    // fake app: answers every relayed call with an echo; render_chart answers with an image
    const connected = new Promise<void>((resolve) => {
      http.get(base + '/events?token=test', (res) => {
        res.setEncoding('utf8')
        res.on('error', () => {})
        res.req.on('error', () => {})
        let b = ''
        res.on('data', (c: string) => {
          b += c
          if (b.includes(': connected')) resolve()
          let i: number
          while ((i = b.indexOf('\n\n')) >= 0) {
            const ev = b.slice(0, i)
            b = b.slice(i + 2)
            if (!ev.startsWith('data: ')) continue
            const m = JSON.parse(ev.slice(6))
            seen.push(m)
            const result =
              m.type === 'render_chart'
                ? { image: 'AAAA', mimeType: 'image/png', width: 1, height: 1 }
                : { echo: m.type, args: m.args }
            const rq = http.request(base + '/result?token=test', { method: 'POST' })
            rq.on('error', () => {})
            rq.end(JSON.stringify({ id: m.id, ok: true, result }))
          }
        })
      })
    })
    await connected
    const a = await call('get_bars', { limit: 3, fields: 'time,close' })
    expect(a.isError).toBeFalsy()
    expect(JSON.parse(a.content[0].text).echo).toBe('get_bars')
    expect(seen[0].args).toMatchObject({ limit: 3, fields: 'time,close' })
    const img = await call('render_chart', {})
    expect(img.content[0]).toMatchObject({ type: 'image', data: 'AAAA' })
  })

  it('rejects a bad token and a foreign origin', async () => {
    expect((await fetch(base + '/events?token=wrong')).status).toBe(403)
    const bo = await fetch(base + '/events?token=test', {
      headers: { Origin: 'https://evil.example' }
    })
    expect(bo.status).toBe(403)
  })
})
