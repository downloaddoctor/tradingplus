import { Instruction } from './compiler'
import type {
  PlotSeries,
  FillDef,
  ShapeMark,
  AlertHit,
  BgColor,
  RunResult,
  SeriesData,
  RunOptions,
  InputDef
} from './vmTypes'
import { HOT_CALLN, OPN, MAX_STEPS } from './opcodes'
import { callTA } from './taFuncs'
import { callGeneric } from './builtinCalls'
import {
  brokerScalars,
  configureBroker,
  createBroker,
  fillOrders,
  openPosition,
  restoreScalars,
  submitOrder
} from './vmBroker'
import type { TaState } from './taFuncs'

export type * from './vmTypes'

export function run(src: Instruction[], data?: SeriesData, opts: RunOptions = {}): RunResult {
  const G: Array<number | string | number[] | undefined> = []
  const stack: Array<number | string | number[]> = []
  const results: string[] = []
  const plots: number[] = []
  const hlines: number[] = []
  const series: PlotSeries[] = []
  const fills: FillDef[] = []
  const bgcolors: BgColor[] = []
  const alerts: AlertHit[] = []
  const shapes: ShapeMark[] = []
  const draws: Array<Record<string, unknown>> = []
  const tableByKey = new Map<string, Record<string, unknown>>()
  let overlay = true
  const bk = createBroker()
  const { trades, orders, exits } = bk
  const inputs: InputDef[] = []
  const inputNames = new Set<string>()
  const taCache = new Map<string, number[]>()
  const taState = new Map<string, TaState>()
  const frames: Array<{
    loc: Array<number | string | number[] | undefined>
    ret: number
    sp: number
    path: string
  }> = []
  let pc = 0
  let steps = 0
  const deadline = Date.now() + 60000
  // Slot resolution: names -> global slots (G) or per-call local slots (frame.loc).
  const gidx = new Map<string, number>()
  const gi = (n: string): number => {
    let i = gidx.get(n)
    if (i === undefined) {
      i = gidx.size
      gidx.set(n, i)
    }
    return i
  }
  const fnEnd =
    src.length > 0 && src[0].op === 'JMP' && src[0].a2 === 1 ? (src[0].arg as number) : 0
  const starts = new Set<number>([1])
  for (const c of src) {
    if (c.op !== 'CALL') continue
    const a = Number((c.arg as string).split(':')[0])
    if (a >= 1 && a < fnEnd) starts.add(a)
  }
  const bounds = [...starts].sort((a, b) => a - b)
  const rangeAt = (i: number): number => {
    let r = 0
    while (r + 1 < bounds.length && bounds[r + 1] <= i) r++
    return r
  }
  const locals: Array<Map<string, number>> = bounds.map(() => new Map())
  for (let i = 1; i < fnEnd; i++) {
    if (src[i].op !== 'STORE') continue
    const m = locals[rangeAt(i)]
    const n = src[i].arg as string
    if (!m.has(n)) m.set(n, m.size)
  }
  const code: Instruction[] = src.map((ins, i) => {
    const inFn = i >= 1 && i < fnEnd
    if (ins.op === 'LOAD' || ins.op === 'STORE') {
      const n = ins.arg as string
      if (inFn) {
        const li = locals[rangeAt(i)].get(n)
        if (ins.op === 'STORE') return { op: 'STOREL', arg: li }
        if (li !== undefined) return { op: 'LOADL', arg: li, a2: gi(n) }
      }
      return { op: ins.op === 'LOAD' ? 'LOADG' : 'STOREG', arg: gi(n) }
    }
    if (ins.op === 'STOREV') return { op: 'STOREVG', arg: gi(ins.arg as string) }
    if (ins.op === 'CALL') {
      const a = Number((ins.arg as string).split(':')[0])
      const r = bounds.indexOf(a)
      return { op: 'CALL', arg: ins.arg, a2: r >= 0 ? locals[r].size : 0 }
    }
    return ins
  })
  for (const c of code) {
    c.n = OPN[c.op] ?? -1
    if (c.op === 'CALLN') c.a2 = HOT_CALLN[c.arg as string] ?? 0
  }
  // Uniform instruction shape (op, n, arg, a2) so the hot loop sees one hidden class.
  for (let i = 0; i < code.length; i++) {
    const c = code[i]
    code[i] = { op: c.op, n: c.n, arg: c.arg, a2: c.a2 }
  }
  // Bar mode (Pine-style): when the script reads series (close, close[1]...) the
  // whole body re-runs once per bar; `var` declarations initialise only on bar 0.
  const barMode = code.some((c) => c.op === 'SER' || c.op === 'BSTATE' || c.op === 'CALLTA')
  const histNames = [...new Set(code.filter((c) => c.op === 'HIST').map((c) => c.arg as string))]
  const histStore = new Map<string, unknown[]>()
  const isLast = () => !!data && cur === data.close.length - 1
  let cur = 0

  const pop = () => stack.pop() as number
  const splitCache: Array<string[] | undefined> = []
  const spl = (i: number, a: string, sep: string): string[] =>
    splitCache[i] ?? (splitCache[i] = a.split(sep))

  const pipeCache = new Map<string, string[]>()
  const pipeSplit = (s: string): string[] => {
    let r = pipeCache.get(s)
    if (r === undefined) pipeCache.set(s, (r = s.split('|')))
    return r
  }
  const taCtx = { stack, taState, data, spl, meta: [] }
  // reused for every non-hot builtin call, so the loop allocates no context objects
  const genCtx = { stack, data, cur: 0, draws, taCache }

  let snap: unknown = undefined
  // First bar index that may still hold holes: on a light resume everything below it was already NaN-filled
  let fillFrom = 0
  /* eslint-disable @typescript-eslint/no-explicit-any */
  // Light snapshot: keeps references to the big per-bar arrays plus their lengths instead of deep-cloning.
  // Bar mode writes by index at cur or pushes, so restoring = truncating to the saved lengths.
  // Returns null when state holds mutable objects (arrays in globals, draws, exits): caller deep-clones.
  const snapshotState = (): unknown => {
    let deepNeeded = draws.length > 0 || exits.length > 0
    for (const v of G) if (typeof v === 'object' && v !== null) deepNeeded = true
    if (deepNeeded && histNames.length > 0) return null
    const deep = deepNeeded ? structuredClone({ G, draws, exits }) : null
    const ta: Array<[string, any, number[]]> = []
    for (const [k, v] of taState) {
      ta.push([
        k,
        v,
        [v.h.length, v.h2.length, v.o.length, v.g.length, v.l.length, v.og.length, v.ol.length]
      ])
    }
    // Positive plot offsets write ahead of cur; the end-of-run truncation drops those values, so the overhang is copied here and re-appended on restore.
    const sm: Array<[number, number, unknown[], unknown[]] | null> = []
    for (let i = 0; i < series.length; i++) {
      const p = series[i]
      sm.push(
        p
          ? [
              p.values.length,
              p.colors ? p.colors.length : -1,
              p.values.length > cur ? p.values.slice(cur) : [],
              p.colors && p.colors.length > cur ? p.colors.slice(cur) : []
            ]
          : null
      )
    }
    const fm = fills.map((f) => [f.colors ? f.colors.length : -1, f.shown ? f.shown.length : -1])
    const hist: Array<[string, unknown[], number]> = []
    for (const [k, v] of histStore) hist.push([k, v, v.length])
    return {
      light: true,
      deep,
      G: G.slice(),
      results,
      rl: results.length,
      plots,
      pl: plots.length,
      hlines: hlines.slice(),
      series: series.slice(),
      sm,
      fills: fills.slice(),
      fm,
      bgcolors,
      bl: bgcolors.length,
      alerts,
      al: alerts.length,
      shapes,
      sl: shapes.length,
      trades,
      tl: trades.length,
      orders: orders.slice(),
      inputs: inputs.slice(),
      ta,
      hist,
      ...brokerScalars(bk),
      overlay,
      cur
    }
  }
  const restoreLight = (r: unknown): boolean => {
    const s = r as any
    if (!s || !s.light) return false
    const cp = (dst: unknown[], src: unknown[], n: number): void => {
      dst.length = n
      for (let i = 0; i < n; i++) dst[i] = src[i]
    }
    const cut = (a: unknown[], n: number): void => {
      if (a.length > n) a.length = n
    }
    cp(G, s.G, s.G.length)
    cp(results, s.results, s.rl)
    cp(plots, s.plots, s.pl)
    cp(hlines, s.hlines, s.hlines.length)
    cp(series, s.series, s.series.length)
    for (let i = 0; i < series.length; i++) {
      const p = series[i]
      const m = s.sm[i]
      if (!p || !m) continue
      cut(p.values, m[0])
      if (m[1] < 0) delete p.colors
      else if (p.colors) cut(p.colors, m[1])
      if (m[2].length > 0) {
        cut(p.values, s.cur)
        for (let j = 0; j < m[2].length; j++) p.values[s.cur + j] = m[2][j] as number
      }
      if (m[3].length > 0 && p.colors) {
        cut(p.colors, s.cur)
        for (let j = 0; j < m[3].length; j++) p.colors[s.cur + j] = m[3][j] as string
      }
    }
    cp(fills, s.fills, s.fills.length)
    for (let i = 0; i < fills.length; i++) {
      const f = fills[i]
      const m = s.fm[i]
      if (!f || !m) continue
      if (m[0] < 0) delete f.colors
      else if (f.colors) cut(f.colors, m[0])
      if (m[1] < 0) delete f.shown
      else if (f.shown) cut(f.shown, m[1])
    }
    cp(bgcolors, s.bgcolors, s.bl)
    cp(alerts, s.alerts, s.al)
    cp(shapes, s.shapes, s.sl)
    cp(trades, s.trades, s.tl)
    cp(orders, s.orders, s.orders.length)
    if (s.deep) {
      const c = structuredClone(s.deep) as any
      cp(G, c.G, c.G.length)
      cp(draws, c.draws, c.draws.length)
      cp(exits, c.exits, c.exits.length)
    } else cp(exits, [], 0)
    cp(inputs, s.inputs, s.inputs.length)
    taState.clear()
    for (const [k, v, m] of s.ta as Array<[string, any, number[]]>) {
      cut(v.h, m[0])
      cut(v.h2, m[1])
      cut(v.o, m[2])
      cut(v.g, m[3])
      cut(v.l, m[4])
      cut(v.og, m[5])
      cut(v.ol, m[6])
      taState.set(k, v)
    }
    taCache.clear()
    histStore.clear()
    for (const [k, v, n] of s.hist as Array<[string, unknown[], number]>) {
      cut(v, n)
      histStore.set(k, v)
    }
    restoreScalars(bk, s)
    overlay = s.overlay
    cur = s.cur
    // Series whose saved length is below cur have holes (conditional plots) that the previous run's end-fill added and the truncation just removed, so they must be refilled from there.
    let ff = Math.max(0, s.cur - 1)
    for (const m of s.sm as Array<[number, number, unknown[], unknown[]] | null>) {
      if (m && m[0] < ff) ff = m[0]
    }
    fillFrom = ff
    return true
  }
  /* eslint-enable @typescript-eslint/no-explicit-any */
  if (opts.resume && restoreLight(opts.resume)) {
    // light resume: nothing else to restore
  } else if (opts.resume) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const s = structuredClone(opts.resume) as { [k: string]: any }
    const fillArr = (dst: unknown[], src: unknown[]): void => {
      dst.length = src.length
      for (let i = 0; i < src.length; i++) dst[i] = src[i]
    }
    fillArr(G, s.G)
    fillArr(results, s.results)
    fillArr(plots, s.plots)
    fillArr(hlines, s.hlines)
    fillArr(series, s.series)
    fillArr(fills, s.fills)
    fillArr(bgcolors, s.bgcolors)
    fillArr(alerts, s.alerts)
    fillArr(shapes, s.shapes)
    fillArr(draws, s.draws)
    fillArr(trades, s.trades)
    fillArr(orders, s.orders)
    fillArr(exits, s.exits ?? [])
    fillArr(inputs, s.inputs)
    taState.clear()
    for (const [k, v] of s.taState) taState.set(k, v)
    // taCache is a pure function of the data, which may have grown since the snapshot: recompute lazily
    taCache.clear()
    histStore.clear()
    for (const [k, v] of s.histStore) histStore.set(k, v)
    restoreScalars(bk, s)
    overlay = s.overlay
    cur = s.cur
  }

  // PLOT and INPUT run on every bar, so their packed arguments are decoded only once
  const inputHead = (p: string[]) => ({ title: p[5] ?? '', group: p[3] ?? '', inline: p[4] ?? '' })
  const inputTail = (p: string[]) => ({
    tooltip: p[7] || undefined,
    min: p[8] ? Number(p[8]) : undefined,
    max: p[9] ? Number(p[9]) : undefined,
    step: p[10] ? Number(p[10]) : undefined,
    active: p[11] || undefined
  })
  const decodePlot = (arg: string) => {
    const [site, title, color, width, dyn, off, offDyn, style, level, size] = arg.split('|')
    return {
      site: Number(site),
      title,
      color,
      width: Number(width) || 1.5,
      dyn: dyn === 'dyn',
      off: Number(off) || 0,
      offDyn: offDyn === 'off',
      style: style || undefined,
      level: Number(level) || 1,
      size: size && size !== 'auto' ? Number(size) || undefined : undefined,
      autoSize: size === 'auto' ? true : undefined
    }
  }
  const plotMeta: Array<ReturnType<typeof decodePlot> | undefined> = []

  for (const i of inputs) inputNames.add(i.name)
  while (pc < code.length) {
    if (++steps > MAX_STEPS) {
      throw new Error(
        `Step limit exceeded on bar ${cur} (a loop never ends or one bar is too heavy)`
      )
    }
    if ((steps & 0xfffff) === 0 && Date.now() > deadline) {
      throw new Error(`Script timed out (60s) at bar ${cur}`)
    }

    const ins = code[pc++]
    switch (ins.n as number) {
      case 0 /* OP_PUSH */:
        stack.push(ins.arg as number)
        break
      case 1 /* OP_LOADG */: {
        const gv = G[ins.arg as number]
        stack.push(gv === undefined ? 0 : gv)
        break
      }
      case 2 /* OP_LOADL */: {
        let lv = frames[frames.length - 1].loc[ins.arg as number]
        if (lv === undefined) lv = G[ins.a2 as number]
        stack.push(lv === undefined ? 0 : lv)
        break
      }
      case 51 /* OP_DROP */:
        stack.pop()
        break
      case 3 /* OP_STOREG */:
        G[ins.arg as number] = pop()
        break
      case 4 /* OP_STOREL */:
        frames[frames.length - 1].loc[ins.arg as number] = pop()
        break
      case 5 /* OP_CALLTA */:
        callTA(taCtx, cur, ins, pc - 1, frames.length ? frames[frames.length - 1].path : '')
        break
      case 6 /* OP_STOREVG */: {
        const v = pop()
        const sx = ins.arg as number
        if (barMode && cur > 0 && G[sx] !== undefined) break
        G[sx] = v
        break
      }
      case 7 /* OP_BSTATE */: {
        const live = !!opts.live && isLast()
        switch (ins.arg) {
          case 'bar_index':
            stack.push(cur)
            break
          case 'barstate.isfirst':
            stack.push(cur === 0 ? 1 : 0)
            break
          case 'barstate.islast':
            stack.push(isLast() ? 1 : 0)
            break
          case 'barstate.isrealtime':
            stack.push(live ? 1 : 0)
            break
          case 'timeframe.isintraday':
          case 'timeframe.isdaily':
          case 'timeframe.period': {
            const s = data && data.time.length > 1 ? data.time[1] - data.time[0] : 60
            if (ins.arg === 'timeframe.isintraday') stack.push(s < 86400 ? 1 : 0)
            else if (ins.arg === 'timeframe.isdaily') stack.push(s === 86400 ? 1 : 0)
            else stack.push(s >= 86400 ? 'D' : (String(Math.round(s / 60)) as unknown as number))
            break
          }
          case 'timeframe.in_seconds':
            stack.push(data && data.time.length > 1 ? data.time[1] - data.time[0] : 60)
            break
          case 'syminfo.mintick':
            stack.push(opts.syminfo?.mintick ?? 0.01)
            break
          case 'syminfo.ticker':
          case 'syminfo.tickerid':
            stack.push((opts.syminfo?.ticker ?? 'SYMBOL') as unknown as number)
            break
          case 'timenow':
            stack.push(Date.now())
            break
          case 'barstate.isconfirmed':
            stack.push(live ? 0 : 1)
            break
          default:
            stack.push(live ? 0 : 1)
        }
        break
      }
      case 8 /* OP_SER */: {
        const off = Math.floor(pop())
        const field = ins.arg as keyof SeriesData
        if (!data) throw new Error(`Cannot read ${field}: no candle data loaded`)
        const idx = cur - off
        stack.push(
          idx < 0 || idx >= data[field].length
            ? NaN
            : field === 'time'
              ? data[field][idx] * 1000
              : data[field][idx]
        )
        break
      }
      case 9 /* OP_NEWOBJ */: {
        const names = spl(pc - 1, ins.arg as string, ',')
        const o: Record<string, unknown> = {}
        for (let k = names.length - 1; k >= 0; k--) o[names[k]] = stack.pop()
        stack.push(o as unknown as number)
        break
      }
      case 10 /* OP_GETF */: {
        const o = stack.pop() as unknown as Record<string, unknown>
        if (o === null || typeof o !== 'object' || Array.isArray(o)) {
          throw new Error(`Cannot read field "${ins.arg}" of a non-object value`)
        }
        stack.push(o[ins.arg as string] as number)
        break
      }
      case 11 /* OP_SETF */: {
        const v = stack.pop()
        const o = stack.pop() as unknown as Record<string, unknown>
        if (o === null || typeof o !== 'object' || Array.isArray(o)) {
          throw new Error(`Cannot set field "${ins.arg}" of a non-object value`)
        }
        o[ins.arg as string] = v
        break
      }
      case 12 /* OP_MKARR */: {
        const n = ins.arg as number
        const items: number[] = new Array(n)
        for (let k = n - 1; k >= 0; k--) items[k] = pop()
        stack.push(items)
        break
      }
      case 13 /* OP_HIST */: {
        const hi = Math.floor(pop())
        const cv = stack.pop() as unknown
        if (Array.isArray(cv)) {
          if (hi < 0 || hi >= cv.length) {
            throw new Error(`Array index ${hi} out of range (0..${cv.length - 1})`)
          }
          stack.push(cv[hi] as number)
          break
        }
        if (hi <= 0) {
          stack.push(cv as number)
          break
        }
        const hs = histStore.get(ins.arg as string)
        const hv = hs && cur - hi >= 0 ? hs[cur - hi] : undefined
        stack.push((hv === undefined ? NaN : hv) as number)
        break
      }
      case 14 /* OP_IDX */: {
        const i = Math.floor(pop())
        const arr = stack.pop() as unknown as number[]
        if (!Array.isArray(arr)) {
          // history reference on a plain variable (x[1]): not tracked yet, yields na
          if (barMode) {
            stack.push(NaN)
            break
          }
          throw new Error('Cannot index a non-array value')
        }
        if (i < 0 || i >= arr.length) {
          throw new Error(`Array index ${i} out of range (0..${arr.length - 1})`)
        }
        stack.push(arr[i])
        break
      }
      case 15 /* OP_SETIDX */: {
        const v = pop()
        const i = Math.floor(pop())
        const arr = stack.pop() as unknown as number[]
        if (!Array.isArray(arr)) throw new Error('Cannot index a non-array value')
        if (i < 0 || i >= arr.length) {
          throw new Error(`Array index ${i} out of range (0..${arr.length - 1})`)
        }
        arr[i] = v
        break
      }
      case 16 /* OP_CALL */: {
        if (frames.length >= 200) throw new Error('Call stack overflow')
        const cp = spl(pc - 1, ins.arg as string, ':')
        const addr = Number(cp[0])
        frames.push({
          loc: new Array(ins.a2 ?? 0),
          ret: pc,
          sp: stack.length - Number(cp[1]),
          path: (frames.length ? frames[frames.length - 1].path : '') + '/' + (pc - 1)
        })
        pc = addr
        break
      }
      case 17 /* OP_RET */: {
        const f = frames.pop()
        if (!f) throw new Error('RET outside of a function')
        // expression statements inside the body leave values behind; drop them under the result
        const rv = stack.pop() as number
        if (stack.length > f.sp) stack.length = Math.max(0, f.sp)
        stack.push(rv)
        pc = f.ret
        break
      }
      case 18 /* OP_ADD */: {
        const b = pop()
        const a = pop()
        stack.push(a + b)
        break
      }
      case 19 /* OP_SUB */: {
        const b = pop()
        const a = pop()
        stack.push(a - b)
        break
      }
      case 20 /* OP_MUL */: {
        const b = pop()
        const a = pop()
        stack.push(a * b)
        break
      }
      case 21 /* OP_DIV */: {
        const b = pop()
        const a = pop()
        stack.push(a / b)
        break
      }
      case 22 /* OP_MOD */: {
        const b = pop()
        const a = pop()
        stack.push(a % b)
        break
      }
      case 23 /* OP_NOT */: {
        stack.push(pop() === 0 ? 1 : 0)
        break
      }
      case 24 /* OP_JZ */: {
        const cond = pop()
        if (cond === 0) pc = ins.arg as number
        break
      }
      case 25 /* OP_CALLN */: {
        const hid = ins.a2 as number
        if (hid > 0) {
          if (hid === 1) {
            const i = Math.floor(pop())
            const arr = stack.pop() as unknown as number[]
            if (!Array.isArray(arr)) throw new Error('array.get() needs an array')
            const gi = i < 0 ? i + arr.length : i
            if (gi < 0 || gi >= arr.length) throw new Error(`array.get() index ${i} out of range`)
            stack.push(arr[gi])
          } else if (hid === 2) {
            const arr = stack.pop() as unknown as number[]
            if (!Array.isArray(arr)) throw new Error('array.size() needs an array')
            stack.push(arr.length)
          } else if (hid === 3) {
            stack.push(Math.abs(pop()))
          } else if (hid === 4) {
            const d = pop()
            const v = pop()
            stack.push(Math.floor(d) & 1 ? v : NaN)
          } else if (hid === 5) {
            const f = stack.pop() as unknown as string
            const v = stack.pop()
            const o = stack.pop() as unknown as Record<string, unknown>
            if (o && typeof o === 'object' && !Array.isArray(o) && 'kind' in o) o[f] = v
            stack.push(0)
          } else if (hid === 6) {
            const fs = pipeSplit(stack.pop() as unknown as string)
            const v2 = stack.pop()
            const v1 = stack.pop()
            const o = stack.pop() as unknown as Record<string, unknown>
            if (o && typeof o === 'object' && !Array.isArray(o) && 'kind' in o) {
              o[fs[0]] = v1
              o[fs[1]] = v2
            }
            stack.push(0)
          } else if (hid === 7) {
            const v = stack.pop() as unknown as number
            const arr = stack.pop() as unknown as number[]
            if (!Array.isArray(arr)) throw new Error('array.push() needs an array')
            if (arr.length >= 10000) throw new Error('Array size limit exceeded')
            arr.push(v)
            stack.push(arr.length)
          } else if (hid === 8) {
            const arr = stack.pop() as unknown as number[]
            if (!Array.isArray(arr)) throw new Error('array.last() needs an array')
            stack.push(arr.length ? arr[arr.length - 1] : NaN)
          } else if (hid === 9) {
            const v = stack.pop() as unknown as number
            const i = Math.floor(pop())
            const arr = stack.pop() as unknown as number[]
            if (!Array.isArray(arr)) throw new Error('array.set() needs an array')
            const si = i < 0 ? i + arr.length : i
            if (si < 0 || si >= arr.length) throw new Error(`array.set() index ${i} out of range`)
            arr[si] = v
            stack.push(v)
          } else if (hid === 10) {
            const a = pop()
            stack.push(Number.isNaN(a) ? 0 : a)
          } else if (hid === 11) {
            const b = pop()
            const a = pop()
            stack.push(Math.min(a, b))
          } else {
            const b = pop()
            const a = pop()
            stack.push(Math.max(a, b))
          }
          break
        }
        genCtx.cur = cur
        callGeneric(genCtx, ins.arg as string)
        break
      }
      case 26 /* OP_EQ */: {
        const b = pop()
        const a = pop()
        stack.push(a === b ? 1 : 0)
        break
      }
      case 27 /* OP_NE */: {
        const b = pop()
        const a = pop()
        stack.push(a !== b ? 1 : 0)
        break
      }
      case 28 /* OP_LT */: {
        const b = pop()
        const a = pop()
        stack.push(a < b ? 1 : 0)
        break
      }
      case 29 /* OP_LE */: {
        const b = pop()
        const a = pop()
        stack.push(a <= b ? 1 : 0)
        break
      }
      case 30 /* OP_GT */: {
        const b = pop()
        const a = pop()
        stack.push(a > b ? 1 : 0)
        break
      }
      case 31 /* OP_GE */: {
        const b = pop()
        const a = pop()
        stack.push(a >= b ? 1 : 0)
        break
      }
      case 32 /* OP_AND */: {
        const b = pop()
        const a = pop()
        stack.push(a !== 0 && b !== 0 ? 1 : 0)
        break
      }
      case 33 /* OP_OR */: {
        const b = pop()
        const a = pop()
        stack.push(a !== 0 || b !== 0 ? 1 : 0)
        break
      }
      case 34 /* OP_JMP */:
        pc = ins.arg as number
        break
      case 35 /* OP_JMPIF */: {
        const cond = pop()
        if (cond !== 0) pc = ins.arg as number
        break
      }
      case 36 /* OP_HLINE */: {
        const price = pop()
        // Bar mode: hline is evaluated every bar; only the last bar's value is kept.
        if (barMode && data && cur < data.close.length - 1) break
        if (hlines.length >= 100) throw new Error('hline limit (100) exceeded')
        hlines.push(price)
        break
      }
      case 37 /* OP_INPUT */: {
        const p = spl(pc - 1, ins.arg as string, '|')
        const kind = p[0]
        const name = p[1]
        const defStr = p[2]
        const ov = opts.inputs?.[name]
        const known = inputNames.has(name)
        if (!known) inputNames.add(name)
        if (kind === 'color') {
          const dv = stack.pop()
          const cdef = typeof dv === 'string' ? dv : '#2962ff'
          if (!known) {
            inputs.push({ name, kind: 'color', def: cdef, ...inputHead(p), ...inputTail(p) })
          }
          stack.push(typeof ov === 'string' ? ov : cdef)
          break
        }
        if (kind === 'time' || kind === 'enum') {
          const dv = Number(stack.pop())
          if (!known) {
            inputs.push({
              name,
              kind: kind as InputDef['kind'],
              def: dv,
              ...inputHead(p),
              options: p[6] ? p[6].split(',') : undefined,
              ...inputTail(p)
            })
          }
          stack.push(typeof ov === 'number' && Number.isFinite(ov) ? ov : dv)
          break
        }
        const def = defStr === '' ? Number(stack.pop()) : Number(defStr)
        if (!known) {
          inputs.push({
            name,
            kind: kind as InputDef['kind'],
            def,
            ...inputHead(p),
            ...inputTail(p)
          })
        }
        let v = typeof ov === 'number' && Number.isFinite(ov) ? ov : def
        if (kind === 'int') v = Math.round(v)
        else if (kind === 'bool') v = v ? 1 : 0
        stack.push(v)
        break
      }
      case 38 /* OP_FILL */: {
        const [fa, fb, fcol, fdyn] = spl(pc - 1, ins.arg as string, '|')
        const a = Number(fa)
        const b = Number(fb)
        let color = fcol
        let shown = true
        if (fdyn === 'dyn') {
          const disp = pop() as unknown as number
          const c = pop() as unknown as string
          if (typeof c === 'string') color = c
          shown = typeof disp === 'number' && (Math.floor(disp) & 1) !== 0
        }
        let fd = fills.find((f) => f.a === a && f.b === b)
        if (!fd) {
          fd = { a, b, color: fcol }
          fills.push(fd)
        }
        if (fdyn === 'dyn') {
          ;(fd.colors ??= [])[cur] = color
          ;(fd.shown ??= [])[cur] = shown
        }
        break
      }
      case 39 /* OP_META */:
        if (ins.arg === 'overlay=0') overlay = false
        break
      case 40 /* OP_DRAW */: {
        const [kind, list] = spl(pc - 1, ins.arg as string, '|')
        const names = spl(code.length + pc - 1, list, ',')
        const o: Record<string, unknown> = { kind, bar: cur }
        for (let k = names.length - 1; k >= 0; k--) o[names[k]] = stack.pop()
        if (kind === 'table') {
          // 'var t = table.new(...)' re-evaluates its initializer every bar: reuse the identical table.
          const tk = names.map((n) => String(o[n])).join('|')
          const prev = tableByKey.get(tk)
          if (prev) {
            stack.push(prev as unknown as number)
            break
          }
          tableByKey.set(tk, o)
        }
        if (kind === 'polyline' && Array.isArray(o.points)) o.points = o.points.slice()
        if (draws.length >= 50000) throw new Error('drawing limit exceeded')
        draws.push(o)
        stack.push(o as unknown as number)
        break
      }
      case 41 /* OP_SHAPE */: {
        const sa = spl(pc - 1, ins.arg as string, '|')
        const cv = sa[0] === 'dyn' ? (pop() as unknown) : undefined
        const yv = sa[1] === 'abs' ? pop() : NaN
        const cond = pop()
        if (cond !== 0 && !Number.isNaN(cond)) {
          if (shapes.length >= 100000) throw new Error('shape limit exceeded')
          const [color0, loc, shape, size] = sa
          const color = color0 === 'dyn' ? (typeof cv === 'string' ? cv : '#f5c542') : color0
          shapes.push({
            bar: cur,
            color,
            loc,
            y: loc === 'abs' ? yv : undefined,
            shape,
            size: size === 'auto' ? 'auto' : Number(size) || 5
          })
        }
        break
      }
      case 50 /* OP_STRAT */: {
        let lim = NaN
        let stp = NaN
        if (ins.arg === 'entryx') {
          stp = pop()
          lim = pop()
        }
        const qty = pop()
        const dir = pop()
        const id = stack.pop() as unknown as string
        if (ins.arg === 'config') {
          const sizePct = pop()
          const capital = pop()
          // id = volume limit, dir = commission, qty = slippage
          configureBroker(bk, id, dir, qty, capital, sizePct)
        } else submitOrder(bk, ins.arg as string, String(id), dir, qty, lim, stp)
        break
      }
      case 42 /* OP_ALERT */: {
        const dyn = ins.arg === '\u0000dyn'
        const msg = dyn ? String(stack.pop()) : (ins.arg as string)
        const cond = pop()
        if (cond !== 0 && !Number.isNaN(cond)) {
          if (alerts.length >= 10000) throw new Error('alert limit exceeded')
          alerts.push({ bar: cur, title: msg })
        }
        break
      }
      case 43 /* OP_BGCOLOR */: {
        const cv = stack.pop() as unknown
        let bcol: string | undefined
        if (ins.arg === 'dyn') {
          if (typeof cv === 'string') bcol = cv
          else if (typeof cv === 'number' && cv !== 0 && !Number.isNaN(cv)) bcol = '#2962ff'
        } else if (cv !== 0 && !Number.isNaN(cv as number)) bcol = ins.arg as string
        if (bcol) {
          if (bgcolors.length >= 100000) throw new Error('bgcolor limit exceeded')
          bgcolors.push({ bar: cur, color: bcol })
        }
        break
      }
      case 44 /* OP_PLOT */: {
        const v = pop()
        const m = (plotMeta[pc - 1] ??= decodePlot((ins.arg as string) ?? '0|plot|#2962ff|1.5'))
        const dynColor = m.dyn ? (pop() as unknown as string) : undefined
        const off = m.offDyn ? Math.trunc(pop()) || 0 : m.off
        const ps = (series[m.site] ??= {
          title: m.title,
          color: m.color,
          width: m.width,
          values: [],
          style: m.style,
          level: m.level,
          size: m.size,
          autoSize: m.autoSize
        })
        const pIdx = cur + off
        if (barMode) {
          if (pIdx >= 0) ps.values[pIdx] = v
        } else {
          ps.values.push(v)
          // flat list for scripts without series access; bar mode would only duplicate `series`
          plots.push(v)
        }
        if (dynColor !== undefined) {
          const cs = (ps.colors ??= [])
          if (barMode) {
            if (pIdx >= 0) cs[pIdx] = dynColor
          } else cs.push(dynColor)
        }
        break
      }
      case 45 /* OP_LOG */: {
        results.push(String(pop()))
        break
      }
      case 46 /* OP_LOGN */: {
        const n = ins.arg as number
        const vals: Array<number | string> = []
        for (let i = 0; i < n; i++) vals.unshift(pop())
        results.push(vals.join(' '))
        break
      }
      case 47 /* OP_BARS */: {
        stack.push(data ? data.close.length : 0)
        break
      }
      case 48 /* OP_AT */: {
        const i = pop()
        const field = ins.arg as keyof SeriesData
        if (!data) {
          throw new Error(`Cannot access ${field}(i): no candle data loaded`)
        }
        const idx = Math.floor(i)
        if (idx < 0 || idx >= data[field].length) {
          throw new Error(`${field}(i) index ${i} out of range (0..${data[field].length - 1})`)
        }
        stack.push(field === 'time' ? data[field][idx] * 1000 : data[field][idx])
        break
      }
      case 49 /* OP_HALT */:
        if (barMode && data && cur < data.close.length - 1) {
          for (const hn of histNames) {
            let hs = histStore.get(hn)
            if (!hs) histStore.set(hn, (hs = []))
            hs[cur] = G[gidx.get(hn) ?? -1]
          }
          cur++
          fillOrders(bk, data, cur)
          steps = 0
          if (Date.now() > deadline) throw new Error(`Script timed out (60s) at bar ${cur}`)
          pc = 0
          stack.length = 0
          frames.length = 0
          if (opts.snapshot && cur === data.close.length - 1) {
            snap =
              snapshotState() ??
              structuredClone({
                G,
                results,
                plots,
                hlines,
                series,
                fills,
                bgcolors,
                alerts,
                shapes,
                draws,
                trades,
                orders,
                exits,
                inputs,
                taState,
                histStore,
                ...brokerScalars(bk),
                overlay,
                cur
              })
          }
          break
        }
        if (barMode && data) {
          for (const s of series) {
            if (!s) continue
            for (let i = fillFrom; i < data.close.length; i++) {
              if (s.values[i] === undefined) s.values[i] = NaN
            }
            s.values.length = data.close.length
            if (s.colors) s.colors.length = data.close.length
          }
        }
        return {
          results,
          plots,
          hlines,
          series,
          fills,
          bgcolors,
          inputs,
          alerts,
          shapes,
          draws,
          overlay,
          trades,
          openPos: openPosition(bk),
          session: snap
        }
    }
  }

  return {
    results,
    plots,
    hlines,
    series,
    fills,
    bgcolors,
    inputs,
    alerts,
    shapes,
    draws,
    overlay,
    trades,
    openPos: openPosition(bk)
  }
}
