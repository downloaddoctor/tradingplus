import { market, registerProvider } from '@tradingplus/data-adapters'
import type { Bar, DataProvider, FetchRange } from '@tradingplus/data-adapters'
import { olderBars, openWindow, savedOlder } from '../bars/barRepo'
import { local } from '../data'
import { LAB } from '../data/lab'
import {
  deleteDataset,
  getActiveDataset,
  listDatasets,
  loadDataset,
  saveDataset,
  setActiveDataset
} from '../data/datasetStore'

// Test lab (?demo=true): a fake offline provider whose symbols each reproduce one data case, plus self checks.
// Its datasets are all named 'demo:*' and are removed on every start, with or without the lab.

export { LAB }

export const lab = { offline: false }

/** Filled in by the app on each 'tradingplus:lab-pan' step. */
export interface LabView {
  key?: string
  first?: number
  done?: boolean
  atStart?: boolean
}

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms))

// shows the set-aside candles once per gap, one after the other
async function showSaved(gaps: number, stopped: () => boolean): Promise<void> {
  for (let n = gaps; n > 0 && !stopped(); n--) {
    window.dispatchEvent(new Event('tradingplus:lab-saved'))
    await sleep(1000)
  }
}

/** Opens a case on fresh data, pans back fast until it stops, then holds the view for 3 s. */
export async function playScenario(id: string, stopped: () => boolean): Promise<void> {
  lab.offline = false
  await setupTestLab(true)
  window.dispatchEvent(new CustomEvent('tradingplus:lab-open', { detail: 'demo:' + id }))
  await sleep(1000)
  const began = Date.now()
  let changed = began
  let first = 0
  while (!stopped() && Date.now() - began < 60000) {
    const view: LabView = {}
    window.dispatchEvent(new CustomEvent('tradingplus:lab-pan', { detail: view }))
    if (view.key === 'demo:' + id) {
      if (view.first !== first) {
        first = view.first ?? 0
        changed = Date.now()
      }
      // the oldest candle is in view and nothing older has arrived for a while
      if (view.atStart && Date.now() - changed > (view.done ? 500 : 2500)) break
    }
    await sleep(60)
  }
  // out of reach: add the saved candles, so the roadblock at the seam is on screen
  if (!stopped()) await showSaved(id === 'gap' ? 1 : id === 'gaps' ? 2 : 0, stopped)
  if (!stopped()) await sleep(3000)
}

interface Scenario {
  id: string
  label: string
  expect: string
  // 1m candles the fake provider has before the current one
  back: number
  end: 'start' | 'limit'
}

export const SCENARIOS: Scenario[] = [
  {
    id: 'young',
    label: 'Young listing',
    expect: '55 candles, then the beginning marker on the left',
    back: 54,
    end: 'start'
  },
  {
    id: 'deep',
    label: 'Long history',
    expect: 'Pan left: older candles load until the beginning marker',
    back: 8000,
    end: 'start'
  },
  {
    id: 'limit',
    label: 'Provider limit',
    expect: 'Pan left: stops with the free data marker',
    back: 4000,
    end: 'limit'
  },
  {
    id: 'flaky',
    label: 'Older requests fail',
    expect: 'The newest 1000 candles stay, with no end marker',
    back: 8000,
    end: 'start'
  },
  {
    id: 'sessions',
    label: 'Market with closures',
    expect: 'Weekday sessions only, with no empty chart',
    back: 60000,
    end: 'start'
  },
  {
    id: 'join',
    label: 'Old cache, reachable',
    expect: 'Pan left: the old cache joins with no hole',
    back: 8000,
    end: 'start'
  },
  {
    id: 'gap',
    label: 'Old cache, out of reach',
    expect: 'Pan left to the marker, show older saved data: a roadblock marks the gap',
    back: 4000,
    end: 'limit'
  },
  {
    id: 'gaps',
    label: 'Old caches, two gaps',
    expect: 'Pan left to the marker, show older saved data twice: a roadblock marks each gap',
    back: 4000,
    end: 'limit'
  }
]

const nowMinute = () => Math.floor(Date.now() / 60000) * 60

function candle(time: number): Bar {
  const price = (t: number) => 100 + 10 * Math.sin(t / 20000) + 2 * Math.sin(t / 700)
  const open = price(time - 60)
  const close = price(time)
  return {
    time,
    open,
    high: Math.max(open, close) + 0.4,
    low: Math.min(open, close) - 0.4,
    close,
    volume: 100 + (time % 977)
  }
}

// weekdays, 04:00 to 10:00 UTC
function inSession(time: number): boolean {
  const d = new Date(time * 1000)
  return d.getUTCDay() % 6 !== 0 && d.getUTCHours() >= 4 && d.getUTCHours() < 10
}

function range(from: number, to: number, session = false): Bar[] {
  const out: Bar[] = []
  for (let t = Math.ceil(from / 60) * 60; t <= to; t += 60) {
    if (!session || inSession(t)) out.push(candle(t))
  }
  return out
}

async function fetchBars(r: FetchRange): Promise<Bar[]> {
  const s = SCENARIOS.find((x) => x.id === r.symbol)
  if (!s || lab.offline) throw new Error('lab: offline')
  const now = nowMinute()
  const floor = now - s.back * 60
  let from = Math.max(r.from, floor)
  if (s.id === 'flaky' && from < now - 999 * 60) {
    if (!r.partial || r.to < now - 999 * 60) throw new Error('lab: request failed')
    from = now - 999 * 60
  } else if (r.from <= floor) r.onEnd?.(s.end)
  return range(from, Math.min(r.to, now), s.id === 'sessions')
}

const provider: DataProvider = {
  id: 'demo',
  name: 'Test lab',
  symbols: SCENARIOS.map((s) => ({ id: s.id, label: 'LAB ' + s.label })),
  fetchBars,
  nativeInterval: () => 60
}

async function seed(name: string, endAgo: number, count = 2000, block = false): Promise<void> {
  const end = nowMinute() - endAgo * 60
  const first = end - (count - 1) * 60
  await saveDataset(block ? name + '~' + first : name, range(first, end))
}

/** Removes lab data; with the lab on, registers its provider and writes the old caches again. */
export async function setupTestLab(on: boolean = LAB): Promise<void> {
  for (const d of await listDatasets()) {
    if (d.name.startsWith('demo:')) await deleteDataset(d.name)
  }
  const endsKey = 'historyEnd'
  const ends = Object.entries(local.getObject<Record<string, unknown>>(endsKey, {}))
  local.setObject(endsKey, Object.fromEntries(ends.filter(([k]) => !k.startsWith('demo:'))))
  if (!on) return
  registerProvider(provider)
  const active = await getActiveDataset()
  await seed('demo:join', 4000)
  await seed('demo:gap', 10000)
  // two set-aside blocks with a hole between them and another before the newest window
  await seed('demo:gaps', 10000, 500, true)
  await seed('demo:gaps', 20000, 500, true)
  await setActiveDataset(active)
}

// Startup: the lab remembers the user's dataset and gives it back on the next start without ?demo=true
export async function startTestLab(): Promise<void> {
  const RETURN = 'labReturn'
  const active = await getActiveDataset()
  if (LAB && active && !active.startsWith('demo:')) local.setString(RETURN, active)
  await setupTestLab()
  if (LAB) return
  const back = local.getString(RETURN, '')
  if (!back) return
  await setActiveDataset(back)
  local.remove(RETURN)
}

const remote = (id: string) => ({ id: 'demo:' + id, step: 60, key: 'demo:' + id, done: false })

/** Runs the data cases through the real market and repository code. */
export async function runChecks(): Promise<Array<{ name: string; ok: boolean }>> {
  lab.offline = false
  await setupTestLab(true)
  const active = await getActiveDataset()
  const out: Array<{ name: string; ok: boolean }> = []
  const check = async (name: string, test: () => Promise<boolean>) => {
    out.push({ name, ok: await test().catch(() => false) })
  }
  await check('young listing keeps all its candles', async () => {
    return (await market.latest('demo:young', 60, 3000)).length === 55
  })
  await check('empty older reply is the history start', async () => {
    const got = await market.older('demo:young', 60, nowMinute() - 54 * 60, 1000)
    return got.bars.length === 0 && got.end === 'start'
  })
  await check('provider limit is reported', async () => {
    return (await market.older('demo:limit', 60, nowMinute() - 3500 * 60, 1000)).end === 'limit'
  })
  await check('failed request keeps loaded candles', async () => {
    return (await market.latest('demo:flaky', 60, 3000)).length === 1000
  })
  await check('old cache joins on pan back', async () => {
    const r = remote('join')
    let first = (await openWindow(r, 3000))[0].time
    for (let n = 0; n < 3; n++) {
      const got = await olderBars(r, first, 1000, (f, c) => market.older(r.id, 60, f, c))
      first = got.bars[0]?.time ?? first
    }
    const all = (await loadDataset(r.key))?.bars ?? []
    const whole = all.every((b, i) => i === 0 || b.time - all[i - 1].time === 60)
    const blocks = (await listDatasets()).filter((d) => d.name.startsWith(r.key + '~'))
    return blocks.length === 0 && whole && all.length >= 6000
  })
  await check('out of reach cache is offered', async () => {
    const r = remote('gap')
    const first = (await openWindow(r, 3000))[0].time
    return (await savedOlder(r.key, first)).length === 2000
  })
  await check('two out of reach caches are offered one by one', async () => {
    const r = remote('gaps')
    const first = (await openWindow(r, 3000))[0].time
    const near = await savedOlder(r.key, first)
    if (near.length !== 500) return false
    return (await savedOlder(r.key, near[0].time)).length === 500
  })
  await setupTestLab(true)
  await setActiveDataset(active)
  return out
}

/** A small CSV for trying the import dialog. */
export function sampleCsv(): string {
  const rows = range(nowMinute() - 499 * 60, nowMinute()).map((b) =>
    [b.time, b.open, b.high, b.low, b.close, b.volume].join(',')
  )
  return ['time,open,high,low,close,volume', ...rows].join('\n')
}
