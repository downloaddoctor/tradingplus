import type { Instruction } from './bytecode'
import type { SeriesData } from './vmTypes'
import { emaAt, rmaAt } from './taMath'

export interface TaState {
  h: number[]
  h2: number[]
  o: number[]
  g: number[]
  l: number[]
  og: number[]
  ol: number[]
}

export interface TaCtx {
  stack: Array<number | string | number[]>
  taState: Map<string, TaState>
  data?: SeriesData
  spl: (i: number, a: string, sep: string) => string[]
  meta: Array<{ name: string; site: string; argc: number; isLenFn: boolean } | undefined>
}

// Series (ta.*) builtins: per-call-site history lives in ctx.taState, cur = bar being evaluated.
export function callTA(ctx: TaCtx, cur: number, ins: Instruction, at: number, path = ''): void {
  const { stack, taState, data, spl } = ctx
  let meta = ctx.meta[at]
  if (!meta) {
    const [n, s, a] = spl(at, ins.arg as string, '@')
    const ac = Number(a)
    meta = ctx.meta[at] = {
      name: n,
      site: s,
      argc: ac,
      isLenFn:
        n === 'ta.atr' ||
        (n !== 'ta.sar' && !n.startsWith('ta.cross') && n !== 'ta.valuewhen' && ac >= 2)
    }
  }
  const { name, site, argc, isLenFn } = meta
  const fourth = argc === 4 ? (stack.pop() as number) : NaN
  const third = argc >= 3 ? (stack.pop() as number) : NaN
  const second = argc >= 2 ? (stack.pop() as number) : NaN
  const first = argc === 0 ? NaN : (stack.pop() as number)
  const key = path ? site + path : site
  let st = taState.get(key)
  if (!st) {
    st = { h: [], h2: [], o: [], g: [], l: [], og: [], ol: [] }
    taState.set(key, st)
  }
  const len = Math.floor(
    name === 'ta.atr' || name === 'ta.adx'
      ? first
      : name === 'ta.stoch'
        ? fourth
        : name === 'ta.tsi'
          ? third
          : second
  )
  // highest/lowest return na for an unset (0/NaN) length so field defaults don't abort the run
  if (isLenFn && !(len >= 1) && name !== 'ta.highest' && name !== 'ta.lowest') {
    throw new Error(`${name}() length must be >= 1`)
  }
  st.h[cur] = first
  // one-argument series never read h2, so skip a per-bar array of NaN (tsi, adx and sar write their own)
  if (argc >= 2) st.h2[cur] = second
  let res = NaN
  switch (name) {
    case 'ta.sma':
    case 'ta.stdev':
    case 'ta.bbands.upper':
    case 'ta.bbands.lower':
    case 'ta.bbands.basis': {
      if (cur + 1 >= len) {
        let s = 0
        for (let k = cur - len + 1; k <= cur; k++) s += st.h[k]
        const m = s / len
        if (name === 'ta.sma' || name === 'ta.bbands.basis') res = m
        else {
          let v = 0
          for (let k = cur - len + 1; k <= cur; k++) v += (st.h[k] - m) * (st.h[k] - m)
          const sd = Math.sqrt(v / len)
          if (name === 'ta.stdev') res = sd
          else res = name === 'ta.bbands.upper' ? m + third * sd : m - third * sd
        }
      }
      break
    }
    case 'ta.ema': {
      const a = 2 / (len + 1)
      const n = cur + 1
      if (n < len) st.o[cur] = NaN
      else if (n === len || Number.isNaN(st.o[cur - 1])) {
        let s = 0
        for (let k = cur - len + 1; k <= cur; k++) s += st.h[k]
        st.o[cur] = s / len
      } else st.o[cur] = first * a + st.o[cur - 1] * (1 - a)
      res = st.o[cur]
      break
    }
    case 'ta.linreg': {
      if (cur + 1 >= len) {
        let sx = 0
        let sy = 0
        let sxy = 0
        let sxx = 0
        for (let k = 0; k < len; k++) {
          const y = st.h[cur - len + 1 + k]
          sx += k
          sy += y
          sxy += k * y
          sxx += k * k
        }
        const den = len * sxx - sx * sx
        const slope = den === 0 ? 0 : (len * sxy - sx * sy) / den
        const icpt = (sy - slope * sx) / len
        res = icpt + slope * (len - 1 - Math.floor(third))
      }
      break
    }
    case 'ta.rma':
      res = rmaAt(st.h, st.o, 0, cur, len)
      break
    case 'ta.macd.line':
    case 'ta.macd.signal':
    case 'ta.macd.hist': {
      const fast = Math.floor(second)
      const slow = Math.floor(third)
      const sig = Math.floor(fourth)
      if (!(fast >= 1 && slow >= 1 && sig >= 1)) {
        throw new Error(`${name}() lengths must be >= 1`)
      }
      const f = emaAt(st.h, st.o, fast, 0, cur)
      const s = emaAt(st.h, st.g, slow, 0, cur)
      st.l[cur] = f - s
      const sg = emaAt(st.l, st.og, sig, slow - 1, cur)
      if (name === 'ta.macd.line') res = st.l[cur]
      else if (name === 'ta.macd.signal') res = sg
      else res = st.l[cur] - sg
      break
    }
    case 'ta.rsi': {
      const ch = cur > 0 ? first - st.h[cur - 1] : NaN
      st.g[cur] = Math.max(ch, 0)
      st.l[cur] = Math.max(-ch, 0)
      const up = rmaAt(st.g, st.og, 1, cur, len)
      const dn = rmaAt(st.l, st.ol, 1, cur, len)
      res = Number.isNaN(up) || Number.isNaN(dn) ? NaN : dn === 0 ? 100 : 100 - 100 / (1 + up / dn)
      break
    }
    case 'ta.supertrend.line':
    case 'ta.supertrend.dir': {
      if (!data) throw new Error('ta.supertrend() needs candle data')
      const hi = data.high[cur]
      const lo = data.low[cur]
      const cl = data.close[cur]
      const pcl = cur > 0 ? data.close[cur - 1] : NaN
      st.g[cur] = cur > 0 ? Math.max(hi - lo, Math.abs(hi - pcl), Math.abs(lo - pcl)) : hi - lo
      const atr = rmaAt(st.g, st.og, 0, cur, len)
      if (!Number.isNaN(atr)) {
        const mid = (hi + lo) / 2
        let up = mid + first * atr
        let dn = mid - first * atr
        const pu = cur > 0 ? st.o[cur - 1] : undefined
        const pl = cur > 0 ? st.ol[cur - 1] : undefined
        const has = pu !== undefined && pl !== undefined && !Number.isNaN(pu)
        if (has) {
          if (!(up < pu || pcl > pu)) up = pu
          if (!(dn > pl || pcl < pl)) dn = pl
        }
        st.o[cur] = up
        st.ol[cur] = dn
        const pd = has ? st.l[cur - 1] : 1
        const dir = pd === 1 ? (cl > up ? -1 : 1) : cl < dn ? 1 : -1
        st.l[cur] = dir
        res = name === 'ta.supertrend.dir' ? dir : dir === -1 ? dn : up
      }
      break
    }
    case 'ta.highest':
    case 'ta.lowest': {
      if (len >= 1 && cur + 1 >= len) {
        res = first
        if (name === 'ta.highest') {
          for (let k = cur - len + 1; k < cur; k++) res = Math.max(res, st.h[k])
        } else {
          for (let k = cur - len + 1; k < cur; k++) res = Math.min(res, st.h[k])
        }
      }
      break
    }
    case 'ta.change':
      res = cur > 0 ? first - st.h[cur - 1] : NaN
      break
    case 'ta.cum':
      res = (cur > 0 ? st.o[cur - 1] : 0) + (Number.isNaN(first) ? 0 : first)
      st.o[cur] = res
      break
    case 'ta.sum': {
      if (cur + 1 >= len) {
        let s = 0
        for (let k = cur - len + 1; k <= cur; k++) s += st.h[k]
        res = s
      }
      break
    }
    case 'ta.wma': {
      if (cur + 1 >= len) {
        let s = 0
        for (let k = 0; k < len; k++) s += st.h[cur - len + 1 + k] * (k + 1)
        res = s / ((len * (len + 1)) / 2)
      }
      break
    }
    case 'ta.highestbars':
    case 'ta.lowestbars': {
      if (cur + 1 >= len) {
        let best = cur
        for (let k = cur - len + 1; k <= cur; k++) {
          if (name === 'ta.highestbars' ? st.h[k] >= st.h[best] : st.h[k] <= st.h[best]) best = k
        }
        res = best - cur
      }
      break
    }
    case 'ta.barssince': {
      const prev = cur > 0 ? st.o[cur - 1] : NaN
      st.o[cur] = first !== 0 && !Number.isNaN(first) ? 0 : Number.isNaN(prev) ? NaN : prev + 1
      res = st.o[cur]
      break
    }
    case 'ta.tr': {
      if (!data) throw new Error('ta.tr() needs candle data')
      const hi = data.high[cur]
      const lo = data.low[cur]
      const pcl = cur > 0 ? data.close[cur - 1] : NaN
      res = cur > 0 ? Math.max(hi - lo, Math.abs(hi - pcl), Math.abs(lo - pcl)) : hi - lo
      break
    }
    case 'ta.atr': {
      if (!data) throw new Error('ta.atr() needs candle data')
      const hi = data.high[cur]
      const lo = data.low[cur]
      const pc = cur > 0 ? data.close[cur - 1] : NaN
      st.g[cur] = cur > 0 ? Math.max(hi - lo, Math.abs(hi - pc), Math.abs(lo - pc)) : hi - lo
      res = rmaAt(st.g, st.og, 0, cur, len)
      break
    }
    case 'ta.stoch': {
      st.g[cur] = third
      if (cur + 1 >= len) {
        let hh = -Infinity
        let ll = Infinity
        for (let k = cur - len + 1; k <= cur; k++) {
          if (st.h2[k] > hh) hh = st.h2[k]
          if (st.g[k] < ll) ll = st.g[k]
        }
        res = hh === ll ? NaN : (100 * (first - ll)) / (hh - ll)
      }
      break
    }
    case 'ta.obv': {
      if (!data) throw new Error('ta.obv() needs candle data')
      const dc = cur > 0 ? data.close[cur] - data.close[cur - 1] : 0
      const prev = cur > 0 ? st.o[cur - 1] : 0
      st.o[cur] = prev + Math.sign(dc) * (data.volume[cur] ?? 0)
      res = st.o[cur]
      break
    }
    case 'ta.median': {
      if (cur + 1 >= len) {
        const w = st.h.slice(cur - len + 1, cur + 1).sort((x, y) => x - y)
        res = len % 2 ? w[(len - 1) / 2] : (w[len / 2 - 1] + w[len / 2]) / 2
      }
      break
    }
    case 'ta.percentrank': {
      if (cur >= len) {
        let c = 0
        for (let k = cur - len; k < cur; k++) if (st.h[k] <= first) c++
        res = (c / len) * 100
      }
      break
    }
    case 'ta.roc':
    case 'ta.mom': {
      if (cur >= len) {
        const base = st.h[cur - len]
        res = name === 'ta.mom' ? first - base : base === 0 ? NaN : ((first - base) / base) * 100
      }
      break
    }
    case 'ta.vwap': {
      if (!data) throw new Error('ta.vwap() needs candle data')
      const tp = (data.high[cur] + data.low[cur] + data.close[cur]) / 3
      const vol = data.volume[cur] ?? 0
      const day = Math.floor(data.time[cur] / 86400)
      const pd = cur > 0 ? Math.floor(data.time[cur - 1] / 86400) : -1
      const pv = cur > 0 && pd === day ? st.o[cur - 1] : 0
      const vv = cur > 0 && pd === day ? st.ol[cur - 1] : 0
      st.o[cur] = pv + tp * vol
      st.ol[cur] = vv + vol
      res = st.ol[cur] === 0 ? tp : st.o[cur] / st.ol[cur]
      break
    }
    case 'ta.cci': {
      if (cur + 1 >= len) {
        let s = 0
        for (let k = cur - len + 1; k <= cur; k++) s += st.h[k]
        const m = s / len
        let dev = 0
        for (let k = cur - len + 1; k <= cur; k++) dev += Math.abs(st.h[k] - m)
        dev /= len
        res = dev === 0 ? 0 : (first - m) / (0.015 * dev)
      }
      break
    }
    case 'ta.pivothigh':
    case 'ta.pivotlow': {
      const right = Math.max(0, Math.floor(third))
      const c = cur - right
      if (c - len >= 0) {
        const hi = name === 'ta.pivothigh'
        const v = st.h[c]
        let ok = !Number.isNaN(v)
        for (let k = c - len; ok && k <= c + right; k++) {
          if (k === c) continue
          const w = st.h[k]
          const strict = k < c
          if (hi ? (strict ? w >= v : w > v) : strict ? w <= v : w < v) ok = false
        }
        if (ok) res = v
      }
      break
    }
    case 'ta.valuewhen': {
      if (first !== 0 && !Number.isNaN(first)) st.g.push(second)
      const occ = Math.max(0, Math.floor(third))
      const idx = st.g.length - 1 - occ
      res = idx >= 0 ? st.g[idx] : NaN
      break
    }
    case 'ta.crossover':
      res = cur > 0 && first > second && st.h[cur - 1] <= st.h2[cur - 1] ? 1 : 0
      break
    case 'ta.cross':
      res =
        cur > 0 &&
        first !== second &&
        (st.h[cur - 1] <= st.h2[cur - 1]
          ? first > second
          : st.h[cur - 1] >= st.h2[cur - 1] && first < second)
          ? 1
          : 0
      break
    case 'ta.crossunder':
      res = cur > 0 && first < second && st.h[cur - 1] >= st.h2[cur - 1] ? 1 : 0
      break
    case 'ta.swma': {
      const n = cur + 1
      if (n < 5) break
      let s = 0
      let wsum = 0
      for (let k = 0; k < 5; k++) {
        const v = st.h[cur - 4 + k]
        if (Number.isNaN(v)) continue
        const wgt = Math.min(k + 1, 5 - k, 3)
        s += wgt * v
        wsum += wgt
      }
      res = wsum ? s / wsum : NaN
      break
    }
    case 'ta.hma': {
      const half = Math.max(1, Math.floor(len / 2))
      const sqrtLen = Math.max(1, Math.floor(Math.sqrt(len)))
      const wma = (from: number, p: number): number => {
        if (from - p + 1 < 0) return NaN
        let s = 0
        let ws = 0
        for (let k = 0; k < p; k++) {
          const v = st.h[from - p + 1 + k]
          if (Number.isNaN(v)) return NaN
          s += v * (k + 1)
          ws += k + 1
        }
        return s / ws
      }
      if (cur + 1 < len) break
      const a = wma(cur, half)
      const b = wma(cur, len)
      if (Number.isNaN(a) || Number.isNaN(b)) break
      st.g[cur] = 2 * a - b
      if (cur + 1 < sqrtLen) break
      let s = 0
      let ws = 0
      for (let k = 0; k < sqrtLen; k++) {
        const v = st.g[cur - sqrtLen + 1 + k]
        if (Number.isNaN(v)) {
          s = NaN
          break
        }
        s += v * (k + 1)
        ws += k + 1
      }
      if (Number.isNaN(s)) break
      res = s / ws
      break
    }
    case 'ta.tsi': {
      const r = Math.floor(second)
      const sPeriod = Math.floor(third)
      if (!(r >= 1 && sPeriod >= 1)) throw new Error('ta.tsi() lengths must be >= 1')
      const ch = cur > 0 ? first - st.h[cur - 1] : NaN
      st.g[cur] = Number.isNaN(ch) ? 0 : ch
      st.l[cur] = Number.isNaN(ch) ? 0 : Math.abs(ch)
      const pc = emaAt(st.g, st.o, r, 1, cur)
      const pa = emaAt(st.l, st.og, r, 1, cur)
      if (Number.isNaN(pc) || Number.isNaN(pa)) break
      const pc2 = emaAt(st.o, st.ol, sPeriod, 1, cur)
      const pa2 = emaAt(st.og, st.h2, sPeriod, 1, cur)
      if (Number.isNaN(pc2) || Number.isNaN(pa2) || pa2 === 0) break
      res = 100 * (pc2 / pa2)
      break
    }
    case 'ta.dmi.plus':
    case 'ta.dmi.minus':
    case 'ta.dmi.adx':
    case 'ta.adx': {
      if (!data) throw new Error('ta.dmi() needs candle data')
      const hi = data.high[cur]
      const lo = data.low[cur]
      const pcl = cur > 0 ? data.close[cur - 1] : NaN
      const tr = cur > 0 ? Math.max(hi - lo, Math.abs(hi - pcl), Math.abs(lo - pcl)) : hi - lo
      const up = cur > 0 ? hi - data.high[cur - 1] : 0
      const dn = cur > 0 ? data.low[cur - 1] - lo : 0
      const pdm = up > dn && up > 0 ? up : 0
      const ndm = dn > up && dn > 0 ? dn : 0
      const period = Math.max(1, Math.floor(first))
      st.g[cur] = pdm
      st.l[cur] = ndm
      st.h[cur] = tr
      const spdm = rmaAt(st.g, st.o, 0, cur, period)
      const sndm = rmaAt(st.l, st.og, 0, cur, period)
      const str = rmaAt(st.h, st.ol, 0, cur, period)
      let plus = 0
      let minus = 0
      if (!Number.isNaN(spdm) && !Number.isNaN(sndm) && !Number.isNaN(str) && str > 0) {
        plus = 100 * (spdm / str)
        minus = 100 * (sndm / str)
      }
      if (name === 'ta.dmi.plus') res = plus
      else if (name === 'ta.dmi.minus') res = minus
      else {
        const sum = plus + minus
        const dx = sum > 0 ? (100 * Math.abs(plus - minus)) / sum : 0
        const prev = st.h2[cur - 1]
        st.h2[cur] =
          cur + 1 <= period ? dx : Number.isNaN(prev) ? dx : (prev * (period - 1) + dx) / period
        res = st.h2[cur]
      }
      break
    }
    case 'ta.sar': {
      if (!data) throw new Error('ta.sar() needs candle data')
      const step = Math.max(0.0001, first)
      const maxStep = Math.max(step, third)
      const hi = data.high[cur]
      const lo = data.low[cur]
      if (cur === 0) {
        st.o[cur] = lo
        st.l[cur] = hi
        st.g[cur] = 0.02
        st.h2[cur] = 1
        res = lo
        break
      }
      const prevSar = st.o[cur - 1]
      const prevEp = st.l[cur - 1]
      const prevAf = st.g[cur - 1]
      const prevTrend = st.h2[cur - 1]
      const prevHi = data.high[cur - 1]
      const prevLo = data.low[cur - 1]
      let trend = prevTrend
      let ep = prevEp
      let af = prevAf
      let sar: number
      if (trend === 1) {
        if (hi > ep) {
          ep = hi
          af = Math.min(maxStep, af + step)
        }
        sar = prevSar + prevAf * (ep - prevSar)
        if (lo < sar) {
          trend = -1
          sar = ep
          ep = lo
          af = step
        }
      } else {
        if (lo < ep) {
          ep = lo
          af = Math.min(maxStep, af + step)
        }
        sar = prevSar + prevAf * (ep - prevSar)
        if (hi > sar) {
          trend = 1
          sar = ep
          ep = hi
          af = step
        }
      }
      if (trend === 1) {
        if (sar < prevHi) sar = prevHi
        if (sar < hi) sar = hi
      } else {
        if (sar > prevLo) sar = prevLo
        if (sar > lo) sar = lo
      }
      st.o[cur] = sar
      st.l[cur] = ep
      st.g[cur] = af
      st.h2[cur] = trend
      res = sar
      break
    }
    case 'ta.kc.basis':
    case 'ta.kc.upper':
    case 'ta.kc.lower': {
      if (!data) throw new Error('ta.kc() needs candle data')
      const src = first
      const mult = third
      const hi = data.high[cur]
      const lo = data.low[cur]
      const pcl = cur > 0 ? data.close[cur - 1] : NaN
      st.g[cur] = src
      const tr = cur > 0 ? Math.max(hi - lo, Math.abs(hi - pcl), Math.abs(lo - pcl)) : hi - lo
      st.l[cur] = tr
      if (cur < len) break
      const ema = (idx: number): number => {
        if (idx === len) {
          let s = 0
          for (let k = idx - len + 1; k <= idx; k++) s += st.g[k]
          return s / len
        }
        if (Number.isNaN(st.o[idx - 1])) {
          let s = 0
          for (let k = idx - len + 1; k <= idx; k++) s += st.g[k]
          return s / len
        }
        return st.g[idx] * (2 / (len + 1)) + st.o[idx - 1] * (1 - 2 / (len + 1))
      }
      const basis = ema(cur)
      const atr = rmaAt(st.l, st.og, 0, cur, len)
      if (Number.isNaN(basis)) break
      st.o[cur] = basis
      if (name === 'ta.kc.basis') res = basis
      else if (Number.isNaN(atr)) break
      else res = name === 'ta.kc.upper' ? basis + mult * atr : basis - mult * atr
      break
    }
    default:
      throw new Error(`Unknown series function "${name}"`)
  }
  stack.push(res)
}
