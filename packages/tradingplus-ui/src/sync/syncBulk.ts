import { create } from 'zustand'
import { parseInstrument } from '@tradingplus/data-adapters'
import type { Bar } from '@tradingplus/data-adapters'
import { listDatasets, loadDataset, mergeDataset } from '../data/datasetStore'

// Copies stored candles and the downloaded AI model from a linked device. The receiver pulls one page or chunk at a
// time over the keyed sync channel, so nothing piles up in memory and every message stays below the hub's limit.
// sync.ts wires the send path and passes incoming 'bulk' messages to handleBulk.

const PAGE = 20000
const CHUNK = 768 * 1024
const WAIT = 60000
// web-llm keeps its model in these Cache API caches; wllama has its own file cache
const SCOPES = ['webllm/model', 'webllm/config', 'webllm/wasm']
const WLLAMA = 'wllama'

export type ModelKind = 'webgpu' | 'wasm'
type Req =
  | { op: 'list'; what: 'data' | 'model' }
  | { op: 'bars'; name: string; before: number | null; after: number | null; offset: number }
  | { op: 'file'; scope: string; id: string; offset: number }
interface Msg {
  rid?: unknown
  req?: Req
  res?: unknown
  err?: unknown
}
interface Head {
  name: string
  first?: number
  last?: number
}
interface ModelFile {
  scope: string
  id: string
  size: number
  meta: unknown
}

let send: (to: string, msg: object) => void = () => undefined
export const setBulkSend = (fn: typeof send): void => {
  send = fn
}

// ---- model cache ----

const wllamaCache = async () => new (await import('@wllama/wllama')).CacheManager()

async function modelFiles(): Promise<ModelFile[]> {
  const out: ModelFile[] = []
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      'getDirectory' in navigator.storage
    )
      for (const e of await (await wllamaCache()).list())
        // unfinished downloads are left out
        if (e.metadata.originalURL && e.size === e.metadata.originalSize)
          out.push({ scope: WLLAMA, id: e.name, size: e.size, meta: e.metadata })
  } catch {
    // no file cache on this page
  }
  if (typeof caches === 'undefined') return out
  for (const scope of SCOPES) {
    if (!(await caches.has(scope))) continue
    const c = await caches.open(scope)
    for (const request of await c.keys()) {
      const r = await c.match(request)
      if (!r) continue
      const type = r.headers.get('content-type') ?? 'application/octet-stream'
      out.push({ scope, id: request.url, size: (await r.blob()).size, meta: type })
    }
  }
  return out
}

async function blobOf(scope: string, id: string): Promise<Blob> {
  if (scope === WLLAMA) {
    const b = await (await wllamaCache()).open(id)
    if (b) return b
  } else if (SCOPES.includes(scope)) {
    const r = await (await caches.open(scope)).match(id)
    if (r) return r.blob()
  }
  throw new Error('The file is no longer there')
}

const encode = (a: Uint8Array): string => {
  let s = ''
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000))
  return btoa(s)
}
const decode = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

// ---- serving side ----

let held: { key: string; bars: Bar[] } | null = null

async function serve(req: Req): Promise<unknown> {
  if (req.op === 'list') {
    held = null
    if (req.what === 'model') return modelFiles()
    // '~' blocks are set-aside stale windows
    return (await listDatasets())
      .filter((d) => !d.name.includes('~'))
      .map(({ name, first, last }) => ({ name, first, last }))
  }
  if (req.op === 'file') {
    const blob = await blobOf(req.scope, req.id)
    const part = blob.slice(req.offset, req.offset + CHUNK)
    return encode(new Uint8Array(await part.arrayBuffer()))
  }
  const key = [req.name, req.before, req.after].join('|')
  if (held?.key !== key) {
    const all = (await loadDataset(req.name))?.bars ?? []
    const { before, after } = req
    const bars =
      before === null || after === null ? all : all.filter((b) => b.time < before || b.time > after)
    held = { key, bars }
  }
  const end = req.offset + PAGE
  const rows = held.bars
    .slice(req.offset, end)
    .map((b) => [b.time, b.open, b.high, b.low, b.close, b.volume ?? 0])
  const next = end < held.bars.length ? end : 0
  if (!next) held = null
  return { rows, next }
}

// ---- messages ----

const waiting = new Map<string, { peer: string; done: (m: Msg) => void }>()

export function handleBulk(from: string, msg: unknown, allowed: boolean): void {
  const m = msg as Msg | undefined
  if (!m || typeof m.rid !== 'string') return
  const rid = m.rid
  if (!m.req) {
    const w = waiting.get(rid)
    if (w?.peer === from) w.done(m)
    return
  }
  if (!allowed) {
    send(from, { rid, err: 'The other device syncs chosen items only. Set it to All or Public.' })
    return
  }
  serve(m.req).then(
    (res) => send(from, { rid, res }),
    (e: unknown) => send(from, { rid, err: e instanceof Error ? e.message : 'Could not read' })
  )
}

let count = 0
function ask<T>(peer: string, req: Req, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error('Cancelled'))
    const rid = Date.now().toString(36) + '-' + ++count
    const end = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      waiting.delete(rid)
    }
    const stop = () => {
      end()
      reject(new Error('Cancelled'))
    }
    const timer = setTimeout(() => {
      end()
      reject(new Error('The other device stopped answering'))
    }, WAIT)
    signal.addEventListener('abort', stop)
    waiting.set(rid, {
      peer,
      done: (m) => {
        end()
        if (typeof m.err === 'string') reject(new Error(m.err))
        else resolve(m.res as T)
      }
    })
    send(peer, { rid, req })
  })
}

// ---- receiving side ----

type Progress = (text: string) => void

/** Adds the candles this device lacks. Stored bars are never replaced; imported files only when asked for. */
export async function copyCandles(
  peer: string,
  imported: boolean,
  signal: AbortSignal,
  progress: Progress
): Promise<string> {
  const theirs = await ask<Head[]>(peer, { op: 'list', what: 'data' }, signal)
  const mine = new Map((await listDatasets()).map((d) => [d.name, d]))
  const wanted = theirs.filter(
    (h) =>
      typeof h.name === 'string' &&
      !h.name.includes('~') &&
      (imported || parseInstrument(h.name.replace(/@\d+$/, '')))
  )
  let added = 0
  let apart = 0
  for (let i = 0; i < wanted.length; i++) {
    const h = wanted[i]
    progress('Candles ' + (i + 1) + ' of ' + wanted.length)
    const l = mine.get(h.name)
    if (l) {
      if (
        l.first === undefined ||
        l.last === undefined ||
        h.first === undefined ||
        h.last === undefined
      )
        continue
      if (h.first >= l.first && h.last <= l.last) continue
      // joining two ranges that do not touch would leave a hole in the history
      if (h.first > l.last || h.last < l.first) {
        apart++
        continue
      }
    }
    const bars: Bar[] = []
    let offset = 0
    do {
      const page: { rows: number[][]; next: number } = await ask(
        peer,
        {
          op: 'bars',
          name: h.name,
          before: l?.first ?? null,
          after: l?.last ?? null,
          offset
        },
        signal
      )
      for (const r of page.rows)
        if (r.length === 6 && r.every((x) => Number.isFinite(x)))
          bars.push({ time: r[0], open: r[1], high: r[2], low: r[3], close: r[4], volume: r[5] })
      offset = page.next
    } while (offset > 0)
    if (bars.length > 0) added += await mergeDataset(h.name, bars)
  }
  return (
    'Added ' +
    added.toLocaleString() +
    ' candles.' +
    (apart ? ' ' + apart + ' skipped: their dates do not meet yours.' : '')
  )
}

/** Copies the model files of the kind this device runs; files already complete here are skipped. */
export async function copyModel(
  peer: string,
  kind: ModelKind,
  signal: AbortSignal,
  progress: Progress
): Promise<string> {
  const usable = kind === 'wasm' ? [WLLAMA] : SCOPES
  if (kind === 'webgpu' ? typeof caches === 'undefined' : !navigator.storage?.getDirectory)
    return 'This page cannot store a model: open it over https or on localhost.'
  progress('Looking for the model')
  const theirs = (await ask<ModelFile[]>(peer, { op: 'list', what: 'model' }, signal)).filter(
    (f) => usable.includes(f.scope) && typeof f.id === 'string' && f.size >= 0
  )
  if (theirs.length === 0) return 'The other device has no downloaded model this device can use.'
  const have = await modelFiles()
  const todo = theirs.filter(
    (f) => !have.some((h) => h.scope === f.scope && h.id === f.id && h.size === f.size)
  )
  if (todo.length === 0) return 'The model is already on this device.'
  const total = todo.reduce((n, f) => n + f.size, 0)
  const room = await navigator.storage?.estimate?.()
  if (room?.quota && room.quota - (room.usage ?? 0) < total)
    return 'Not enough free space for the model.'
  const mb = (n: number) => Math.round(n / 1048576)
  let got = 0
  for (const f of todo) {
    let offset = 0
    const stream = new ReadableStream<Uint8Array>({
      async pull(c) {
        if (offset >= f.size) return c.close()
        const data = await ask<string>(
          peer,
          { op: 'file', scope: f.scope, id: f.id, offset },
          signal
        )
        const bytes = decode(data)
        if (bytes.length === 0) throw new Error('The file changed on the other device')
        offset += bytes.length
        got += bytes.length
        progress('Model ' + mb(got) + ' of ' + mb(total) + ' MB')
        c.enqueue(bytes)
      }
    })
    if (f.scope === WLLAMA) {
      const cm = await wllamaCache()
      try {
        await cm.write(f.id, stream, f.meta as Parameters<typeof cm.write>[2])
      } catch (e) {
        await cm.delete(f.id)
        throw e
      }
    } else {
      // put() stores nothing when the stream fails
      const headers = { 'content-type': String(f.meta), 'content-length': String(f.size) }
      await (await caches.open(f.scope)).put(f.id, new Response(stream, { headers }))
    }
  }
  return 'Model copied (' + mb(total) + ' MB).'
}

// ---- the running job (kept outside the dialog, so closing it does not stop a long copy) ----

interface Job {
  peer: string
  text: string
  busy: boolean
}
export const useBulk = create<Job>(() => ({ peer: '', text: '', busy: false }))
let control: AbortController | null = null

export async function startCopy(
  peer: string,
  run: (signal: AbortSignal, progress: Progress) => Promise<string>
): Promise<void> {
  if (useBulk.getState().busy) return
  control = new AbortController()
  useBulk.setState({ peer, text: 'Asking the other device', busy: true })
  try {
    const text = await run(control.signal, (t) => useBulk.setState({ text: t }))
    useBulk.setState({ text, busy: false })
  } catch (e) {
    useBulk.setState({ text: e instanceof Error ? e.message : 'Copy failed', busy: false })
  }
}

export const cancelCopy = (): void => control?.abort()
