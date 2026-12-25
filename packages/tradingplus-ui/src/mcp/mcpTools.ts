import { COLOR } from '../state/tokens'
import type { Bar } from '@tradingplus/data-adapters'
import { BoundedMap, detectGaps } from '@tradingplus/data-adapters'
import { aggregateBars } from '@tradingplus/chart-engine'
import type { SeriesData } from '@tradingplus/lang'
import { runBacktest, monteCarlo } from '@tradingplus/backtester'
import type { Grid, ScoreKey, Summary } from '@tradingplus/backtester'
import { startOptimize } from '../script/optimizerPool'
import { listDatasets, loadDataset } from '../data/datasetStore'
import { loadKv, saveKv } from '../data/storage'
import { useStore } from '../state/store'
import type { Drawing } from '../state/store'

// MCP tool host. Every tool runs here, on the app's own data; scripts/mcp-server.cjs only relays calls.
// Rails: the last 30% of every dataset is a holdout no tool reads except final_holdout (once per script),
// strategies must set commission_value and slippage, seeds default to 1.
export interface Host {
  getBars(): Bar[]
  getSymbol(): string
  select(name: string): Promise<void>
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Args = Record<string, any>

const HOLDOUT_FRAC = 0.3
const SEED = 1
const KV_HOLD = 'mcp.holdout'
const KV_EXP = 'mcp.experiments'

const hash = (s: string): string => {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0
  return h.toString(36)
}
const round = (v: unknown): unknown =>
  JSON.parse(
    JSON.stringify(v, (_k, x) =>
      typeof x === 'number' && Number.isFinite(x) && !Number.isInteger(x)
        ? Math.round(x * 1e4) / 1e4
        : x
    )
  )

const toSeries = (bars: Bar[]): SeriesData => ({
  time: bars.map((b) => b.rt ?? b.time),
  open: bars.map((b) => b.open),
  high: bars.map((b) => b.high),
  low: bars.map((b) => b.low),
  close: bars.map((b) => b.close),
  volume: bars.map((b) => b.volume ?? 0)
})

interface Held {
  label: string
  tf: number
  bars: Bar[]
  trainBars: Bar[]
  cut: number
  train: SeriesData
  holdout: SeriesData
}
const cache = new BoundedMap<string, Held>(4)

async function resolve(host: Host, a: Args): Promise<Held> {
  const name = String(a.dataset || 'current')
  const tf = Number(a.timeframe) || 0
  let label = name
  let bars: Bar[]
  if (name === 'current') {
    bars = host.getBars()
    label = host.getSymbol()
  } else {
    const d = await loadDataset(name)
    if (!d) throw new Error('unknown dataset "' + name + '"; call datasets')
    bars = d.bars
  }
  if (tf) bars = aggregateBars(bars, tf)
  if (bars.length < 50) throw new Error('too few bars: ' + bars.length)
  const key = [label, tf, bars.length, bars[0].time, bars[bars.length - 1].time].join('|')
  const hit = cache.get(key)
  if (hit) return hit
  const cut = Math.floor(bars.length * (1 - HOLDOUT_FRAC))
  const held: Held = {
    label,
    tf,
    bars,
    trainBars: bars.slice(0, cut),
    cut,
    train: toSeries(bars.slice(0, cut)),
    holdout: toSeries(bars.slice(cut))
  }
  cache.set(key, held)
  return held
}

function needSource(a: Args): string {
  const s = String(a.source ?? '')
  if (!s) throw new Error('pass source (PlusScript text)')
  if (!/commission_value\s*=/.test(s) || !/slippage\s*=/.test(s))
    throw new Error(
      'safety rail: strategy(...) must set commission_value= and slippage= (fees and slippage are always on)'
    )
  return s
}
const numGrid = (g: unknown): Grid => {
  const out: Grid = {}
  for (const [k, v] of Object.entries((g ?? {}) as Record<string, unknown[]>))
    out[k] = v.map(Number)
  if (!Object.keys(out).length) throw new Error('grid needs at least one input')
  return out
}
const pick = (m: Summary) => ({
  trades: m.trades,
  netPnl: m.netPnl,
  winRate: m.winRate,
  profitFactor: m.profitFactor,
  sharpe: m.sharpe,
  maxDrawdown: m.maxDrawdown
})
const lowerBound = (bars: Bar[], t: number): number => {
  let l = 0
  let r = bars.length
  while (l < r) {
    const m = (l + r) >> 1
    if (bars[m].time < t) l = m + 1
    else r = m
  }
  return l
}
const workers = (): number => Math.min(8, navigator.hardwareConcurrency || 4)

function capture(maxW: number) {
  return new Promise<string>((resolveUrl, reject) => {
    const t = setTimeout(() => reject(new Error('chart canvas not available')), 3000)
    window.dispatchEvent(
      new CustomEvent('tradingplus:capture', {
        detail: {
          done: (url: string) => {
            clearTimeout(t)
            resolveUrl(url)
          }
        }
      })
    )
  }).then(async (url) => {
    const img = new Image()
    await new Promise<void>((ok, bad) => {
      img.onload = () => ok()
      img.onerror = () => bad(new Error('capture failed'))
      img.src = url
    })
    const w = Math.min(maxW, img.width)
    const h = Math.round((img.height * w) / img.width)
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    c.getContext('2d')!.drawImage(img, 0, 0, w, h)
    return {
      image: c.toDataURL('image/png').split(',')[1],
      mimeType: 'image/png',
      width: w,
      height: h
    }
  })
}

type Tool = (host: Host, a: Args) => Promise<unknown> | unknown

const tools: Record<string, Tool> = {
  datasets: async (host) => {
    const cur = host.getBars()
    return {
      current: {
        name: host.getSymbol(),
        bars: cur.length,
        first: cur[0]?.time,
        last: cur[cur.length - 1]?.time
      },
      stored: (await listDatasets()).map((d) => ({ name: d.name, bars: d.count }))
    }
  },
  use_dataset: async (host, a) => {
    await host.select(String(a.name))
    await new Promise((r) => setTimeout(r, 200))
    return { active: host.getSymbol(), bars: host.getBars().length }
  },
  dataset_info: async (host, a) => {
    const h = await resolve(host, a)
    const tr = h.trainBars
    let lo = Infinity
    let hi = -Infinity
    for (const b of tr) {
      lo = Math.min(lo, b.low)
      hi = Math.max(hi, b.high)
    }
    return round({
      dataset: h.label,
      timeframe: h.tf || 'base',
      bars: h.bars.length,
      trainBars: h.cut,
      holdoutBars: h.bars.length - h.cut,
      trainFirst: tr[0].time,
      trainLast: tr[tr.length - 1].time,
      holdoutStarts: h.bars[h.cut].time,
      lastTrainClose: tr[tr.length - 1].close,
      trainLow: lo,
      trainHigh: hi,
      gaps: detectGaps(tr)
    })
  },
  get_bars: async (host, a) => {
    const h = await resolve(host, a)
    const tr = h.trainBars
    const ok = ['time', 'open', 'high', 'low', 'close', 'volume']
    const fields = String(a.fields ?? 'time,open,high,low,close')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    for (const f of fields) if (!ok.includes(f)) throw new Error('unknown field ' + f)
    const limit = Math.min(500, Math.max(1, Number(a.limit) || 50))
    const lo = a.from != null ? lowerBound(tr, Number(a.from)) : 0
    const hi = a.to != null ? lowerBound(tr, Number(a.to) + 1) : tr.length
    const start = a.from != null ? lo : Math.max(lo, hi - limit)
    const end = Math.min(hi, start + limit)
    const rows = tr
      .slice(start, end)
      .map((b) => fields.map((f) => (b as unknown as Record<string, number>)[f] ?? 0))
    return round({
      fields,
      rows,
      inRange: hi - lo,
      returned: rows.length,
      next: end < hi ? tr[end].time : undefined
    })
  },
  summarize: async (host, a) => {
    const h = await resolve(host, a)
    const tr = h.trainBars
    const lo = a.from != null ? lowerBound(tr, Number(a.from)) : 0
    const hi = a.to != null ? lowerBound(tr, Number(a.to) + 1) : tr.length
    const seg = tr.slice(lo, hi)
    if (seg.length < 2) throw new Error('window has fewer than 2 bars')
    const n = Math.min(100, Math.max(1, Number(a.buckets) || 20))
    const size = Math.ceil(seg.length / n)
    const rows: number[][] = []
    for (let i = 0; i < seg.length; i += size) {
      const g = seg.slice(i, i + size)
      rows.push([
        g[0].time,
        g[0].open,
        Math.max(...g.map((b) => b.high)),
        Math.min(...g.map((b) => b.low)),
        g[g.length - 1].close,
        g.reduce((s, b) => s + (b.volume ?? 0), 0)
      ])
    }
    let peak = seg[0].close
    let dd = 0
    let rangeSum = 0
    const rets: number[] = []
    for (let i = 0; i < seg.length; i++) {
      peak = Math.max(peak, seg[i].close)
      dd = Math.max(dd, (peak - seg[i].close) / peak)
      rangeSum += (seg[i].high - seg[i].low) / seg[i].close
      if (i) rets.push(Math.log(seg[i].close / seg[i - 1].close))
    }
    const mean = rets.reduce((s, r) => s + r, 0) / rets.length
    const vol = Math.sqrt(
      rets.reduce((s, r) => s + (r - mean) ** 2, 0) / Math.max(1, rets.length - 1)
    )
    return round({
      columns: ['time', 'open', 'high', 'low', 'close', 'volume'],
      rows,
      stats: {
        bars: seg.length,
        changePct: (seg[seg.length - 1].close / seg[0].open - 1) * 100,
        meanRangePct: (rangeSum / seg.length) * 100,
        volPerBarPct: vol * 100,
        maxDrawdownPct: dd * 100
      }
    })
  },
  run_backtest: async (host, a) => {
    const h = await resolve(host, a)
    const r = runBacktest(needSource(a), h.train, { inputs: a.inputs || {} })
    if (!r.ok || !r.metrics) throw new Error(r.error ?? 'run failed')
    const { equity: _e, drawdown: _d, ...metrics } = r.metrics
    const n = Math.max(0, Math.min(200, Number(a.trades) || 0))
    return round({
      bars: r.bars,
      ms: r.ms,
      metrics,
      inputs: (r.inputs ?? [])
        .filter((i) => i.group !== 'Strategy')
        .map((i) => ({ name: i.name, def: i.def })),
      trades: n
        ? (r.trades ?? []).slice(-n).map((t) => ({
            dir: t.dir,
            entryTime: h.train.time[t.entryBar],
            entryPrice: t.entryPrice,
            exitTime: h.train.time[t.exitBar],
            exitPrice: t.exitPrice,
            pnl: t.pnl
          }))
        : undefined,
      logs: a.logs ? r.logs : undefined
    })
  },
  sweep: async (host, a) => {
    const h = await resolve(host, a)
    const o = await startOptimize(
      {
        source: needSource(a),
        data: h.train,
        grid: numGrid(a.grid),
        mode: 'sweep',
        by: (a.by || 'netPnl') as ScoreKey,
        minTrades: a.minTrades ?? 5,
        samples: a.samples,
        seed: a.seed ?? SEED,
        trainFrac: a.trainFrac ?? 0.7,
        trainBars: 0,
        testBars: 0,
        workers: workers()
      },
      () => {}
    ).promise
    const top = Math.min(20, Number(a.top) || 5)
    return round({
      combos: o.combos,
      ms: o.ms,
      top: o.top
        .slice(0, top)
        .map((t) => ({ inputs: t.inputs, score: t.score, ...pick(t.metrics) })),
      best: o.best && {
        inputs: o.best.inputs,
        train: pick(o.best.train),
        validation: pick(o.best.holdout)
      }
    })
  },
  walk_forward: async (host, a) => {
    const h = await resolve(host, a)
    const o = await startOptimize(
      {
        source: needSource(a),
        data: h.train,
        grid: numGrid(a.grid),
        mode: 'walk',
        by: (a.by || 'netPnl') as ScoreKey,
        minTrades: a.minTrades ?? 5,
        samples: a.samples,
        seed: a.seed ?? SEED,
        trainFrac: 0.7,
        trainBars: Number(a.trainBars),
        testBars: Number(a.testBars),
        workers: workers()
      },
      () => {}
    ).promise
    const w = o.windows ?? []
    return round({
      combos: o.combos,
      ms: o.ms,
      windows: w.length,
      outOfSample: o.oos,
      list: w.slice(0, 20).map((x) => ({
        trainFrom: x.trainFrom,
        inputs: x.inputs,
        trainNet: x.train.netPnl,
        testNet: x.test.netPnl,
        testTrades: x.test.trades
      }))
    })
  },
  monte_carlo: async (host, a) => {
    const h = await resolve(host, a)
    const r = runBacktest(needSource(a), h.train, { inputs: a.inputs || {} })
    if (!r.ok) throw new Error(r.error)
    return round(
      monteCarlo(r.trades ?? [], Math.min(Number(a.runs) || 1000, 20000), a.seed ?? SEED)
    )
  },
  final_holdout: async (host, a) => {
    const h = await resolve(host, a)
    const src = needSource(a)
    const key = h.label + '|' + h.tf + '|' + hash(src)
    const used = await loadKv<Record<string, string>>(KV_HOLD, {})
    if (used[key])
      throw new Error(
        'holdout already scored for this dataset and script (' +
          used[key] +
          '); use a new hypothesis/script or a different dataset'
      )
    const r = runBacktest(src, h.holdout, { inputs: a.inputs || {} })
    if (!r.ok || !r.metrics) throw new Error(r.error ?? 'run failed')
    used[key] = new Date().toISOString()
    await saveKv(KV_HOLD, used)
    const { equity: _e, drawdown: _d, ...metrics } = r.metrics
    return round({ holdoutBars: h.bars.length - h.cut, metrics })
  },
  save_experiment: async (_host, a) => {
    const list = await loadKv<Args[]>(KV_EXP, [])
    const code = String(a.source ?? '')
    const id = (list[list.length - 1]?.id ?? 0) + 1
    list.push({
      id,
      at: new Date().toISOString(),
      name: a.name,
      hypothesis: a.hypothesis,
      dataset: a.dataset ?? null,
      inputs: a.inputs ?? {},
      metrics: a.metrics ?? {},
      verdict: a.verdict ?? '',
      codeHash: code ? hash(code) : null,
      code
    })
    await saveKv(KV_EXP, list)
    return { saved: id }
  },
  list_experiments: async (_host, a) => {
    const list = await loadKv<Args[]>(KV_EXP, [])
    return round(
      list.slice(-Math.min(100, Number(a.limit) || 20)).map((e) => ({
        id: e.id,
        name: e.name,
        hypothesis: e.hypothesis,
        verdict: e.verdict,
        metrics: e.metrics
      }))
    )
  },
  get_experiment: async (_host, a) => {
    const e = (await loadKv<Args[]>(KV_EXP, [])).find((x) => x.id === a.id)
    if (!e) throw new Error('no experiment ' + a.id)
    return round(a.code ? e : { ...e, code: undefined })
  },
  compare_experiments: async (_host, a) => {
    const list = await loadKv<Args[]>(KV_EXP, [])
    const rows = (a.ids as number[])
      .map((i) => list.find((e) => e.id === i))
      .filter(Boolean) as Args[]
    const keys = [...new Set(rows.flatMap((r) => Object.keys(r.metrics ?? {})))]
    return round({
      experiments: rows.map((r) => ({
        id: r.id,
        name: r.name,
        hypothesis: r.hypothesis,
        inputs: r.inputs,
        verdict: r.verdict,
        codeHash: r.codeHash
      })),
      metrics: Object.fromEntries(keys.map((k) => [k, rows.map((r) => r.metrics?.[k] ?? null)]))
    })
  },
  annotate: (host, a) => {
    const mine = (): Drawing[] =>
      useStore.getState().drawings.filter((d) => d.id.startsWith('mcp-'))
    if (a.action === 'clear') {
      const ids = mine().map((d) => d.id)
      useStore.getState().removeDrawings(ids)
      return { cleared: ids.length }
    }
    if (a.action === 'list')
      return round(mine().map((d) => ({ id: d.id, tool: d.tool, points: d.points, text: d.text })))
    const bars = host.getBars()
    const last = bars[bars.length - 1].rt ?? bars[bars.length - 1].time
    let n = 0
    for (const it of (a.items ?? []) as Args[]) {
      const color = it.color || COLOR.warn
      const id = 'mcp-' + Date.now() + '-' + n
      let d: Drawing | null = null
      if (it.type === 'hline' && it.price != null)
        d = { id, tool: 'hline', color, text: it.text, points: [{ time: last, price: it.price }] }
      else if (it.type === 'vline' && it.time != null)
        d = {
          id,
          tool: 'vline',
          color,
          text: it.text,
          points: [{ time: it.time, price: it.price ?? 0 }]
        }
      else if (it.type === 'marker' && it.time != null && it.price != null)
        d = {
          id,
          tool: 'rect',
          color,
          text: it.text,
          points: [
            { time: it.time - 60, price: it.price * 0.9995 },
            { time: it.time + 60, price: it.price * 1.0005 }
          ]
        }
      if (d) {
        useStore.getState().addDrawing(d)
        n++
      }
    }
    return { drawn: n, total: mine().length }
  },
  render_chart: (_host, a) => capture(Math.min(2000, Math.max(200, Number(a.width) || 900)))
}

export const toolNames = (): string[] => Object.keys(tools)

export async function callTool(host: Host, name: string, args: Args): Promise<unknown> {
  const t = tools[name]
  if (!t) throw new Error('unknown tool: ' + name)
  return t(host, args)
}
