import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyUpdate,
  closeGaps,
  createGapCloser,
  detectGaps,
  flattradeBar,
  flattradePlaceOrder,
  flattradeStep,
  getProvider,
  guarded,
  listApis,
  listBrokers,
  market,
  mergeBars,
  parseCsv,
  parseJson,
  ProviderUnavailableError,
  resetBreaker,
  setCredential,
  toCsv,
  toJson
} from '../packages/tradingplus-data-adapters/src/index'

const mk = (ts: number[], c = 1) => ts.map((t) => ({ time: t, open: c, high: c, low: c, close: c }))
const times = (bars: { time: number }[]) => bars.map((b) => b.time)

const folders = (rel: string) =>
  readdirSync(fileURLToPath(new URL(rel, import.meta.url)), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort()

beforeEach(() => {
  const store: Record<string, string> = {}
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => (store[k] = v)
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  resetBreaker()
})

describe('broker contract', () => {
  it('has a folder in both packages and a provider and connect flow per broker', () => {
    const ids = listBrokers()
      .map((b) => b.id)
      .sort()
    expect(folders('../packages/tradingplus-data-adapters/src/brokers/')).toEqual(ids)
    expect(folders('../packages/tradingplus-ui/src/trading/brokers/')).toEqual(ids)
    for (const b of listBrokers()) {
      expect(getProvider(b.id), b.id + ': no data provider').toBeTruthy()
      expect(
        listApis().find((a) => a.id === b.id)?.connect,
        b.id + ': no connect flow'
      ).toBeTruthy()
      expect(b.slots[0], b.id + ': the token slot comes first').toBe(b.id)
    }
  })
})

describe('csv and json', () => {
  const c = parseCsv(
    'Date,Open,High,Low,Close,Volume\n2024-01-01 00:00:00,1,2,0.5,1.5,10\n2024-01-01 00:00:00,1,2,0.5,1.6,11\nbad,row\n'
  )
  it('drops duplicates (last wins) and counts skipped rows', () => {
    expect(c.bars.length).toBe(1)
    expect(c.bars[0].close).toBe(1.6)
    expect(c.skipped).toBe(1)
  })
  it('reads headerless millisecond rows sorted', () => {
    const c2 = parseCsv('1700000000000;1;2;0.5;1.5;7\n1699999940000;1;2;0.5;1.4;6')
    expect(times(c2.bars)).toEqual([1699999940, 1700000000])
  })
  it('round-trips json and csv', () => {
    const j = parseJson(
      '[[1700000000,1,2,0.5,1.5,10],{"t":1700000060,"o":1,"h":2,"l":0.5,"c":1.2}]'
    )
    expect(j.bars.length).toBe(2)
    expect(j.bars[1].volume).toBeUndefined()
    expect(parseJson(toJson(j.bars)).bars).toEqual(
      j.bars.map((b) => ({ ...b, volume: b.volume ?? 0 }))
    )
    expect(parseCsv(toCsv(c.bars)).bars).toEqual(c.bars)
  })
})

describe('gaps', () => {
  it('detects gaps', () => {
    const g = detectGaps(mk([60, 120, 180, 420, 480]))
    expect(g.gaps).toBe(1)
    expect(g.missingBars).toBe(3)
    expect(g.largest).toEqual({ from: 180, to: 420 })
  })
  it('closes gaps idempotently', () => {
    const cg = closeGaps(mk([60, 120, 180, 420, 480, 1080]))
    expect(times(cg)).toEqual([60, 120, 180, 240, 300, 360])
    expect(closeGaps(cg)).toEqual(cg)
  })
  it('the incremental closer matches a full pass', () => {
    const closer = createGapCloser()
    let series = Array.from({ length: 1500 }, (_, i) => ({
      time: 60 * (i + 1) + (i >= 700 ? 3600 : 0),
      open: 1,
      high: 1,
      low: 1,
      close: 1
    }))
    const first = closer(series)
    expect(first).toEqual(closeGaps(series))
    const last = series[series.length - 1]
    series = [...series.slice(0, -1), { ...last, close: 2 }, { ...last, time: last.time + 7200 }]
    const ticked = closer(series)
    expect(ticked).toEqual(closeGaps(series))
    expect(ticked[1000]).toBe(first[1000])
    series = [{ ...series[0], time: 0 }, ...series]
    expect(closer(series)).toEqual(closeGaps(series))
  })
  it('returns a gapless series uncopied', () => {
    const bar = (i: number) => ({ time: 60 * (i + 1), open: 1, high: 1, low: 1, close: 1 })
    const flat = Array.from({ length: 1500 }, (_, i) => bar(i))
    const closer = createGapCloser()
    closer(flat)
    const next = [...flat, bar(1500)]
    expect(closer(next)).toBe(next)
  })
  it('trusts the applyUpdate patch link', () => {
    const closer = createGapCloser()
    let live = Array.from({ length: 1500 }, (_, i) => ({
      time: 60 * (i + 1) + (i >= 700 ? 3600 : 0),
      open: 1,
      high: 1,
      low: 1,
      close: 1
    }))
    const before = closer(live)
    for (const dt of [1, 60, 61]) {
      const next = applyUpdate(live, { price: 3, time: live[live.length - 1].time + dt }, 60)
      if (!Array.isArray(next)) throw new Error('unexpected ' + next)
      live = next
      expect(closer(live)).toEqual(closeGaps(live))
    }
    expect(closer(live)[1000]).toBe(before[1000])
  })
})

describe('mergeBars and applyUpdate', () => {
  it('append keeps old bars', () => {
    expect(times(mergeBars(mk([1, 2, 3], 1), mk([2, 3, 4, 5], 2), 'append'))).toEqual([
      1, 2, 3, 4, 5
    ])
    expect(mergeBars(mk([1, 2, 3], 1), mk([3, 4], 2), 'append')[2].close).toBe(1)
  })
  it('merge lets incoming win and replace swaps', () => {
    expect(mergeBars(mk([1, 2, 3], 1), mk([3, 4], 2), 'merge').map((b) => b.close)).toEqual([
      1, 1, 2, 2
    ])
    expect(times(mergeBars(mk([1], 1), mk([9], 2), 'replace'))).toEqual([9])
  })
  it('applies ticks and bars', () => {
    const base = Object.freeze(mk([60], 5)) as ReturnType<typeof mk>
    const tickOnto = (price: number, time: number) => applyUpdate(base, { price, time }, 60)
    expect((tickOnto(7, 90) as ReturnType<typeof mk>)[0].high).toBe(7)
    expect(times(tickOnto(7, 125) as ReturnType<typeof mk>)).toEqual([60, 120])
    expect(tickOnto(7, 300)).toBe('resync')
    expect(tickOnto(7, 30)).toBeNull()
    expect(
      times(applyUpdate(base, { bar: mk([120], 6)[0], closed: false }, 60) as ReturnType<typeof mk>)
    ).toEqual([60, 120])
    expect(applyUpdate(base, { bar: mk([240], 6)[0], closed: false }, 60)).toBe('resync')
  })
})

describe('upstox', () => {
  it('sorts newest-first rows and moves daily stamps to UTC midnight', async () => {
    const urls: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url)
      const candles = [
        ['2025-01-02T00:00:00+05:30', 2, 2, 2, 2, 1, 0],
        ['2025-01-01T00:00:00+05:30', 1, 1, 1, 1, 1, 0]
      ]
      return new Response(JSON.stringify({ data: { candles } }))
    })
    setCredential('upstox', 'test')
    const day = (d: string) => Date.parse(d) / 1000
    const bars = await getProvider('upstox')!.fetchBars({
      symbol: 'NSE_EQ|INE002A01018',
      from: day('2025-01-01'),
      to: day('2025-01-03'),
      interval: 86400
    })
    expect(times(bars)).toEqual([day('2025-01-01'), day('2025-01-02')])
    expect(urls).toEqual([
      'https://api.upstox.com/v3/historical-candle/NSE_EQ%7CINE002A01018/days/1/2025-01-03/2025-01-01'
    ])
  })
  it('labels an instrument from the quote key', async () => {
    setCredential('upstox', 'test')
    vi.stubGlobal(
      'fetch',
      async () => new Response(JSON.stringify({ data: { 'NSE_EQ:NHPC': { last_price: 1 } } }))
    )
    const i = await getProvider('upstox')!.info!('NSE_EQ|INE848E01016')
    expect(i.label).toBe('NHPC')
  })
})

describe('partial and young histories', () => {
  const day = 86400
  const rows = (from: number, n: number) =>
    Array.from({ length: n }, (_, i) => [(from + i) * day * 1000, 1, 2, 0.5, 1.5, 1])
  const range = { symbol: 'BTCUSDT', from: 0, to: 6000 * day, interval: day }

  it('a failed older page keeps the newer bars when partial', async () => {
    let calls = 0
    vi.stubGlobal('fetch', async () => {
      if (calls++ > 0) throw new Error('down')
      return new Response(JSON.stringify(rows(5000, 1000)))
    })
    const got = await getProvider('binance')!.fetchBars({ ...range, partial: true })
    expect(got.length).toBe(1000)
  })
  it('a strict fetch throws when a later page fails', async () => {
    let calls = 0
    vi.stubGlobal('fetch', async () => {
      if (calls++ > 0) throw new Error('down')
      return new Response(JSON.stringify(rows(0, 1000)))
    })
    await expect(getProvider('binance')!.fetchBars(range)).rejects.toThrow()
  })
  it('a young listing is returned as it is', async () => {
    const listed = Math.floor(Date.now() / 1000 / day) - 50
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(rows(listed, 50))))
    expect((await market.latest('binance:NEWUSDT', day, 3000)).length).toBe(50)
  })
  it('an empty page is the history start', async () => {
    let end: unknown
    vi.stubGlobal('fetch', async () => new Response('[]'))
    await getProvider('binance')!.fetchBars({
      ...range,
      partial: true,
      onEnd: (e: unknown) => (end = e)
    } as never)
    expect(end).toBe('start')
  })
  it('a long closure does not end the search', async () => {
    const now = Math.floor(Date.now() / 1000)
    const minutes = (end: number, n: number) =>
      Array.from({ length: n }, (_, i) => [(end - (n - i) * 60) * 1000, 1, 2, 0.5, 1.5, 1])
    vi.stubGlobal(
      'fetch',
      async () => new Response(JSON.stringify([...minutes(now - day, 100), ...minutes(now, 10)]))
    )
    expect((await market.latest('binance:GAPUSDT', 60, 100)).length).toBe(100)
  })
})

describe('reliability', () => {
  let t = 0
  const deps = { now: () => t, sleep: async () => {}, random: () => 0.5 }
  const reply = (status: number) => new Response('x', { status })
  beforeEach(() => {
    t = 0
  })

  it('retries idempotent calls until ok', async () => {
    let calls = 0
    const flaky = async () => (++calls < 3 ? reply(503) : reply(200))
    expect((await guarded('r1', 'GET', flaky, null, deps)).status).toBe(200)
    expect(calls).toBe(3)
  })
  it('sends writes once and does not retry 4xx', async () => {
    let calls = 0
    expect(
      (await guarded('r2', 'POST', async () => (calls++, reply(503)), null, deps)).status
    ).toBe(503)
    expect(calls).toBe(1)
    calls = 0
    expect((await guarded('r3', 'GET', async () => (calls++, reply(404)), null, deps)).status).toBe(
      404
    )
    expect(calls).toBe(1)
  })
  it('a failing provider trips its own breaker only, then probes half-open', async () => {
    const dead = async () => {
      throw new TypeError('network')
    }
    for (let i = 0; i < 5; i++) await guarded('r4', 'GET', dead, null, deps).catch(() => undefined)
    await expect(guarded('r4', 'GET', async () => reply(200), null, deps)).rejects.toBeInstanceOf(
      ProviderUnavailableError
    )
    expect((await guarded('r5', 'GET', async () => reply(200), null, deps)).status).toBe(200)
    t += 20000
    expect((await guarded('r4', 'GET', async () => reply(200), null, deps)).status).toBe(200)
  })
  it('does not retry a caller abort', async () => {
    const ctl = new AbortController()
    ctl.abort()
    let calls = 0
    await guarded(
      'r6',
      'GET',
      async () => (calls++, Promise.reject(new Error('aborted'))),
      ctl.signal,
      deps
    ).catch(() => undefined)
    expect(calls).toBe(1)
  })
})

describe('flattrade', () => {
  it('maps steps and candle rows', () => {
    expect(flattradeStep(2700)).toBe(900)
    expect(flattradeStep(604800)).toBe(86400)
    const row = {
      time: '02-06-2020 15:46:00',
      into: '1',
      inth: '3',
      intl: '1',
      intc: '2',
      intv: '9'
    }
    expect(flattradeBar(row).time).toBe(1591092960)
    expect(flattradeBar(JSON.stringify({ ...row, ssboe: '1663718400' })).close).toBe(2)
  })
  it('builds the order request', async () => {
    setCredential('flattrade', 'T')
    setCredential('flattrade:account', JSON.stringify({ uid: 'U', actid: 'U' }))
    const sent: [string, string][] = []
    vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
      sent.push([url, init.body])
      return new Response(JSON.stringify({ stat: 'Ok', norenordno: '1' }))
    })
    await flattradePlaceOrder({
      exch: 'NSE',
      tsym: 'M&M-EQ',
      qty: 2,
      trantype: 'B',
      prd: 'C',
      prctyp: 'LMT',
      prc: 10
    } as never)
    expect(sent[0][0].endsWith('/PiConnectAPI/PlaceOrder')).toBe(true)
    expect(sent[0][1].startsWith('jData={"uid":"U"')).toBe(true)
    expect(sent[0][1]).toContain('"tsym":"M%26M-EQ"')
    expect(sent[0][1].endsWith('&jKey=T')).toBe(true)
  })
})
