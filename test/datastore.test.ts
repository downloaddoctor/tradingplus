import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mergeBars } from '../packages/tradingplus-data-adapters/src/index'
import * as store from '../packages/tradingplus-ui/src/data/datasetStore'
import { bus } from '../packages/tradingplus-ui/src/data/events'
import * as repo from '../packages/tradingplus-ui/src/bars/barRepo'
import * as bulk from '../packages/tradingplus-ui/src/sync/syncBulk'
import { runChecks } from '../packages/tradingplus-ui/src/dev/testLab'

const h = vi.hoisted(() => ({
  files: new Map<string, ArrayBuffer>(),
  kv: new Map<string, unknown>(),
  mem: new Map<string, string>(),
  budget: { n: Infinity }
}))

vi.mock('../packages/tradingplus-ui/src/data/storage', () => ({
  loadKv: async (key: string, fallback: unknown) =>
    h.kv.has(key) ? structuredClone(h.kv.get(key)) : fallback,
  saveKv: async (key: string, value: unknown) => {
    if (h.budget.n <= 0) return false
    h.budget.n--
    h.kv.set(key, structuredClone(value))
    return true
  }
}))

vi.mock('../packages/tradingplus-ui/src/data/index', () => ({
  local: {
    getObject: (k: string, f: unknown) => (h.mem.has(k) ? JSON.parse(h.mem.get(k)!) : f),
    setObject: (k: string, v: unknown) => void h.mem.set(k, JSON.stringify(v)),
    getString: (k: string, f: unknown) => (h.mem.has(k) ? h.mem.get(k) : f),
    setString: (k: string, v: string) => void h.mem.set(k, v),
    remove: (k: string) => void h.mem.delete(k)
  }
}))

const spend = () => {
  if (h.budget.n <= 0) throw new Error('killed')
  h.budget.n--
}

const dir = {
  async getFileHandle(name: string, opts?: { create?: boolean }) {
    if (!h.files.has(name) && !opts?.create) throw new Error('missing ' + name)
    return {
      async getFile() {
        const data = h.files.get(name)!
        return { arrayBuffer: async () => data.slice(0) }
      },
      async createWritable() {
        let data = new ArrayBuffer(0)
        return {
          async write(v: ArrayBuffer | ArrayBufferView) {
            data = ArrayBuffer.isView(v) ? (v.buffer.slice(0) as ArrayBuffer) : v.slice(0)
          },
          async close() {
            spend()
            h.files.set(name, data)
          }
        }
      }
    }
  },
  async removeEntry(name: string) {
    spend()
    h.files.delete(name)
  }
}

const bars = (from: number, to: number, c = 1) =>
  Array.from({ length: to - from }, (_, i) => ({
    time: (from + i) * 60,
    open: c,
    high: c + 1,
    low: c - 1,
    close: c + ((from + i) % 7),
    volume: (from + i) % 11
  }))
const read = async (name: string) => (await store.loadDataset(name))?.bars
const digest = (b?: ReturnType<typeof bars>) => {
  if (!b) return 'none'
  let x = 0
  for (const r of b)
    x =
      (x * 31 + r.time + r.open * 3 + r.high * 5 + r.low * 7 + r.close * 11 + r.volume * 13) %
      2147483647
  return b.length + ':' + x
}

const snapshot = () => ({ files: new Map(h.files), kv: new Map(h.kv), mem: new Map(h.mem) })
const restore = (s: ReturnType<typeof snapshot>) => {
  for (const key of ['files', 'kv', 'mem'] as const) {
    h[key].clear()
    for (const [k, v] of s[key] as Map<string, never>) (h[key] as Map<string, unknown>).set(k, v)
  }
}

let seed = 7
const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n

beforeEach(() => {
  h.files.clear()
  h.kv.clear()
  h.mem.clear()
  h.budget.n = Infinity
  vi.stubGlobal('navigator', { storage: { getDirectory: async () => dir } })
})

describe('datasetStore: incremental writes', () => {
  it('append and prepend sequences equal a full save', async () => {
    let lo = 1000000
    let hi = lo + 30000
    let model = bars(lo, hi)
    await store.saveDataset('a', model, true)
    for (let step = 0; step < 12; step++) {
      const n = 1 + rand(20000)
      if (rand(2)) {
        const add = bars(hi - 1, hi + n, 2 + step)
        await store.appendBars('a', add)
        model = mergeBars(model, add, 'merge') as typeof model
        hi += n
      } else {
        const add = bars(lo - n, lo, 2 + step)
        const chunkFiles = () => [...h.files].filter(([f]) => !f.includes('#p'))
        const stored = chunkFiles()
        await store.prependBars('a', add)
        expect(chunkFiles().every(([f, v], i) => stored[i][0] === f && stored[i][1] === v)).toBe(
          true
        )
        model = add.concat(model)
        lo -= n
      }
      expect(digest(await read('a'))).toBe(digest(model))
      const w = await store.loadDatasetBefore('a', model.length - 5, 40000)
      expect(digest(w!.bars)).toBe(digest(model.slice(w!.start, model.length - 5)))
    }
    await store.saveDataset('a', model.slice(1))
    expect(digest(await read('a'))).toBe(digest(model.slice(1)))
    expect([...h.files.keys()].some((f) => f.startsWith('ds-a#p'))).toBe(false)
  })
})

describe('datasetStore: cut off mid-write', () => {
  const cutOff = async (
    write: () => Promise<unknown>,
    expected: (b: ReturnType<typeof bars>) => unknown
  ) => {
    const before = bars(100000, 170000)
    await store.saveDataset('c', before, true)
    const allowed = [digest(before), digest(expected(before) as typeof before)]
    const snap = snapshot()
    for (let cut = 0; cut < 12; cut++) {
      restore(snap)
      h.budget.n = cut
      await write().catch(() => {})
      h.budget.n = Infinity
      const got = await read('c')
      expect(allowed, 'cut ' + cut).toContain(digest(got))
    }
  }
  it('a cut prepend leaves the old or the new data', async () => {
    const older = bars(60000, 100000, 3)
    await cutOff(
      () => store.prependBars('c', older),
      (b) => older.concat(b)
    )
  })
  it('a cut rewrite leaves the old or the new data', async () => {
    const next = bars(100000, 170000, 4)
    await cutOff(
      () => store.saveDataset('c', next),
      () => next
    )
  })
  it('a cut append keeps history and appending again completes it', async () => {
    const before = bars(100000, 170000)
    const add = bars(169999, 210000, 5)
    const full = mergeBars(before, add, 'merge')
    await store.saveDataset('c', before, true)
    const snap = snapshot()
    for (let cut = 0; cut < 6; cut++) {
      restore(snap)
      h.budget.n = cut
      await store.appendBars('c', add).catch(() => {})
      h.budget.n = Infinity
      expect(digest((await read('c'))!.slice(0, before.length - 1)), 'cut ' + cut).toBe(
        digest(before.slice(0, -1))
      )
      await store.appendBars('c', add)
      expect(digest(await read('c')), 'recover ' + cut).toBe(digest(full as typeof before))
    }
  })
  it('a prepend merging into a segment stays whole, and delete leaves no files', async () => {
    const base = bars(100000, 170000)
    const first = bars(99000, 100000, 3)
    const second = bars(98000, 99000, 4)
    const before = first.concat(base)
    const after = second.concat(before)
    await store.saveDataset('c', base, true)
    await store.prependBars('c', first)
    const snap = snapshot()
    for (let cut = 0; cut < 6; cut++) {
      restore(snap)
      h.budget.n = cut
      await store.prependBars('c', second).catch(() => {})
      h.budget.n = Infinity
      expect([digest(before), digest(after)], 'cut ' + cut).toContain(digest(await read('c')))
      await store.prependBars('c', second)
      expect(digest(await read('c')), 'recover ' + cut).toBe(digest(after))
    }
    await store.deleteDataset('c')
    expect([...h.files.keys()].some((f) => f.startsWith('ds-c#p'))).toBe(false)
  })
  it('a failed candle write reaches the storage warning', async () => {
    await store.saveDataset('c', bars(1000, 2000), true)
    const seen: string[] = []
    const off = bus.error.on((e: { op: string }) => seen.push(e.op))
    h.budget.n = 0
    await store.appendBars('c', bars(2000, 2100)).catch(() => {})
    await store.prependBars('c', bars(900, 1000)).catch(() => {})
    h.budget.n = Infinity
    off()
    expect(seen).toEqual(['write', 'write'])
  })
})

describe('bar repository and device copy', () => {
  it('sets a stale cache aside, then joins it when panning back reaches it', async () => {
    const remote = { id: 'x:y', key: 'x:y', step: 60 } as never
    const { market } = await import('../packages/tradingplus-data-adapters/src/index')
    vi.spyOn(market, 'latest').mockResolvedValue(bars(9000, 9100))
    await store.saveDataset('x:y', bars(1000, 2000))
    expect(await repo.openWindow(remote, 100)).toEqual(bars(9000, 9100))
    expect(await read('x:y~60000')).toEqual(bars(1000, 2000))
    const got = await repo.olderBars(
      remote,
      540000,
      100,
      async () => ({ bars: bars(1999, 9000) }) as never
    )
    expect(got.bars).toEqual(bars(8900, 9000))
    expect(await read('x:y')).toEqual(bars(1000, 9100))
    expect(await read('x:y~60000')).toBeUndefined()
    vi.restoreAllMocks()
  })

  it('copies only missing candles from a linked device, stored ones win', async () => {
    await store.saveDataset('binance:X', bars(2000, 3000, 9), true)
    await store.saveDataset('mine', bars(1, 5), true)
    const theirs = bars(1000, 50000)
    const remoteStore = {
      listDatasets: async () => [
        { name: 'binance:X', first: theirs[0].time, last: theirs[theirs.length - 1].time }
      ],
      loadDataset: async (name: string) => ({ name, bars: theirs })
    }
    // the sender is a second instance of syncBulk reading the remote store
    vi.resetModules()
    vi.doMock('../packages/tradingplus-ui/src/data/datasetStore', () => remoteStore)
    const sender = await import('../packages/tradingplus-ui/src/sync/syncBulk')
    vi.doUnmock('../packages/tradingplus-ui/src/data/datasetStore')
    const receiver = bulk
    const wire = (to: typeof bulk, from: string) => (_: unknown, msg: unknown) =>
      void setImmediate(() => to.handleBulk(from, JSON.parse(JSON.stringify(msg)), true))
    receiver.setBulkSend(wire(sender, 'r'))
    sender.setBulkSend(wire(receiver, 's'))
    await receiver.copyCandles('s', false, new AbortController().signal, () => {})
    const want = mergeBars(theirs, bars(2000, 3000, 9), 'merge')
    expect(await read('binance:X')).toEqual(want)
    expect(await store.getActiveDataset()).toBe('mine')
    // messages from other devices are ignored, and the copy can be cancelled
    sender.setBulkSend((_: unknown, msg: unknown) =>
      receiver.handleBulk('other', msg as never, true)
    )
    const stop = new AbortController()
    const pending = receiver.copyCandles('s', false, stop.signal, () => {})
    setTimeout(() => stop.abort(), 20)
    await expect(pending).rejects.toThrow('Cancelled')
  })
})

describe('test lab', () => {
  it('passes its own checks', async () => {
    for (const r of await runChecks()) expect(r.ok, 'lab: ' + r.name).toBe(true)
  })
})
