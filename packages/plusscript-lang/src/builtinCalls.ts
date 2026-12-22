import { tzParts, tzTimestamp } from './timezone'
import type { SeriesData } from './vmTypes'

export interface GenericCtx {
  stack: Array<number | string | number[]>
  data?: SeriesData
  cur: number
  draws: Array<Record<string, unknown>>
  taCache: Map<string, number[]>
}

// Non-hot CALLN builtins (str/math/array/color/draw/table); ctx.cur = bar being evaluated.
export function callGeneric(ctx: GenericCtx, name: string): void {
  const { stack, data, taCache } = ctx
  const pop = () => stack.pop() as number
  switch (name) {
    case 'str.tostring':
      stack.push(String(stack.pop()) as unknown as number)
      break
    case 'str.length':
      stack.push(String(stack.pop()).length)
      break
    case 'str.tostring2': {
      const fmt = String(stack.pop())
      const v = pop()
      const dot = fmt.indexOf('.')
      const intPart = dot >= 0 ? fmt.slice(0, dot) : fmt
      const dec = dot >= 0 ? fmt.length - dot - 1 : 0
      const minInt = (intPart.match(/0/g) ?? []).length
      const neg = v < 0
      const s = Math.abs(v).toFixed(dec)
      const [i, f] = s.split('.')
      stack.push(
        ((neg ? '-' : '') + i.padStart(minInt, '0') + (f ? '.' + f : '')) as unknown as number
      )
      break
    }
    case 'array.sort': {
      const ord = String(stack.pop())
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error('array.sort() needs an array')
      arr.sort((a, b) => (ord === 'order.descending' ? b - a : a - b))
      stack.push(0)
      break
    }
    case 'table.cell': {
      const bg = stack.pop()
      const ts = stack.pop()
      const tc = stack.pop()
      const text = stack.pop()
      const row = pop()
      const col = pop()
      const t = stack.pop() as unknown as Record<string, unknown>
      if (t && typeof t === 'object' && t.kind === 'table') {
        const cells = (t.cells ??= {}) as Record<string, unknown>
        cells[col + ',' + row] = {
          text: String(text),
          text_color: tc,
          text_size: ts,
          bgcolor: bg
        }
      }
      stack.push(0)
      break
    }
    case 'table.clear': {
      const t = stack.pop() as unknown as Record<string, unknown>
      if (t && typeof t === 'object' && t.kind === 'table') t.cells = {}
      stack.push(0)
      break
    }
    case 'str.tonumber':
      stack.push(parseFloat(String(stack.pop())))
      break
    case 'year':
    case 'month':
    case 'dayofmonth': {
      const tz = String(stack.pop())
      const p = tzParts(pop() / 1000, tz)
      stack.push(name === 'year' ? p.y : name === 'month' ? p.mo : p.d)
      break
    }
    case 'timestamp1': {
      const m = /(\d+)-(\d+)-(\d+)(?:[ T](\d+):(\d+))?/.exec(String(stack.pop()))
      stack.push(
        m ? tzTimestamp('UTC', +m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0)) * 1000 : NaN
      )
      break
    }
    case 'timestamp5': {
      const mi = pop()
      const h = pop()
      const d = pop()
      const mo = pop()
      const y = pop()
      stack.push(tzTimestamp('UTC', y, mo, d, h, mi) * 1000)
      break
    }
    case 'timestamp': {
      const mi = pop()
      const h = pop()
      const d = pop()
      const mo = pop()
      const y = pop()
      stack.push(tzTimestamp(String(stack.pop()), y, mo, d, h, mi) * 1000)
      break
    }
    case 'str.upper':
      stack.push(String(stack.pop()).toUpperCase() as unknown as number)
      break
    case 'str.lower':
      stack.push(String(stack.pop()).toLowerCase() as unknown as number)
      break
    case 'str.contains': {
      const sub = String(stack.pop())
      stack.push(String(stack.pop()).includes(sub) ? 1 : 0)
      break
    }
    case 'str.split': {
      const sep = String(stack.pop())
      const s = String(stack.pop())
      const arr = s.split(sep)
      if (arr.length > 10000) throw new Error('Array size limit exceeded')
      stack.push(arr as unknown as number)
      break
    }
    case 'str.replace': {
      const repl = String(stack.pop())
      const pat = String(stack.pop())
      const s = String(stack.pop())
      stack.push(s.split(pat).join(repl) as unknown as number)
      break
    }
    case 'str.substring': {
      const to = Math.floor(pop())
      const from = Math.floor(pop())
      const s = String(stack.pop())
      const start = from >= 0 ? from : s.length + from
      const end = to >= 0 ? to : s.length + to
      stack.push(s.substring(start, end) as unknown as number)
      break
    }
    case 'abs':
      stack.push(Math.abs(pop()))
      break
    case 'sqrt':
      stack.push(Math.sqrt(pop()))
      break
    case 'floor':
      stack.push(Math.floor(pop()))
      break
    case 'ceil':
      stack.push(Math.ceil(pop()))
      break
    case 'round':
      stack.push(Math.round(pop()))
      break
    case 'min': {
      const b = pop()
      const a = pop()
      stack.push(Math.min(a, b))
      break
    }
    case 'max': {
      const b = pop()
      const a = pop()
      stack.push(Math.max(a, b))
      break
    }
    case 'pow': {
      const b = pop()
      const a = pop()
      stack.push(Math.pow(a, b))
      break
    }
    case 'na': {
      const a = pop()
      stack.push(typeof a === 'number' && Number.isNaN(a) ? 1 : 0)
      break
    }
    case 'math.log':
      stack.push(Math.log(pop()))
      break
    case 'exp':
      stack.push(Math.exp(pop()))
      break
    case 'sign':
      stack.push(Math.sign(pop()))
      break
    case 'sin':
      stack.push(Math.sin(pop()))
      break
    case 'cos':
      stack.push(Math.cos(pop()))
      break
    case 'tan':
      stack.push(Math.tan(pop()))
      break
    case 'atan':
      stack.push(Math.atan(pop()))
      break
    case 'array.pop': {
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error('array.pop() needs an array')
      stack.push(arr.length ? (arr.pop() as number) : NaN)
      break
    }
    case 'array.shift': {
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error('array.shift() needs an array')
      stack.push(arr.length ? (arr.shift() as number) : NaN)
      break
    }
    case 'array.sum':
    case 'array.avg':
    case 'array.min':
    case 'array.max': {
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error(`${name}() needs an array`)
      if (name === 'array.sum' || name === 'array.avg') {
        let s = 0
        for (const v of arr) s += v
        stack.push(name === 'array.avg' ? (arr.length ? s / arr.length : NaN) : s)
      } else {
        let r = NaN
        for (const v of arr) if (Number.isNaN(r) || (name === 'array.min' ? v < r : v > r)) r = v
        stack.push(r)
      }
      break
    }
    case 'array.includes':
    case 'array.indexof': {
      const x = stack.pop() as unknown
      const arr = stack.pop() as unknown as unknown[]
      if (!Array.isArray(arr)) throw new Error(`${name}() needs an array`)
      const ix = arr.indexOf(x)
      stack.push(name === 'array.includes' ? (ix >= 0 ? 1 : 0) : ix)
      break
    }
    case 'array.insert': {
      const v = stack.pop() as unknown as number
      const i = Math.floor(pop())
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error('array.insert() needs an array')
      if (arr.length >= 10000) throw new Error('Array size limit exceeded')
      arr.splice(i < 0 ? i + arr.length : i, 0, v)
      stack.push(0)
      break
    }
    case 'array.unshift': {
      const v = stack.pop() as unknown as number
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error('array.unshift() needs an array')
      if (arr.length >= 10000) throw new Error('Array size limit exceeded')
      arr.unshift(v)
      stack.push(arr.length)
      break
    }
    case 'array.reverse': {
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error('array.reverse() needs an array')
      arr.reverse()
      stack.push(0)
      break
    }
    case 'array.copy': {
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error('array.copy() needs an array')
      stack.push(arr.slice() as unknown as number)
      break
    }
    case 'array.slice': {
      const to = Math.floor(pop())
      const from = Math.floor(pop())
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error('array.slice() needs an array')
      stack.push(arr.slice(from, to) as unknown as number)
      break
    }
    case 'array.concat': {
      const b = stack.pop() as unknown as number[]
      const a = stack.pop() as unknown as number[]
      if (!Array.isArray(a) || !Array.isArray(b)) throw new Error('array.concat() needs arrays')
      a.push(...b)
      stack.push(a as unknown as number)
      break
    }
    case 'array.clear': {
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error('array.clear() needs an array')
      arr.length = 0
      stack.push(0)
      break
    }
    case 'array.first': {
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error('array.first() needs an array')
      stack.push(arr.length ? arr[0] : NaN)
      break
    }
    case 'color.r':
    case 'color.g':
    case 'color.b': {
      const c = stack.pop() as unknown as string
      if (typeof c !== 'string') throw new Error(`${name}() needs a color value`)
      const at = name === 'color.r' ? 1 : name === 'color.g' ? 3 : 5
      stack.push(parseInt(c.slice(at, at + 2), 16))
      break
    }
    case 'color.rgb': {
      const b = Math.min(255, Math.max(0, Math.round(pop())))
      const g = Math.min(255, Math.max(0, Math.round(pop())))
      const r = Math.min(255, Math.max(0, Math.round(pop())))
      const hx = (n: number) => n.toString(16).padStart(2, '0')
      stack.push(('#' + hx(r) + hx(g) + hx(b)) as unknown as number)
      break
    }
    case 'int':
      stack.push(Math.trunc(pop()))
      break
    case 'float':
      stack.push(pop())
      break
    case 'array.remove': {
      const i = Math.floor(pop())
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error('array.remove() needs an array')
      const ri = i < 0 ? i + arr.length : i
      if (ri < 0 || ri >= arr.length) throw new Error(`array.remove() index ${i} out of range`)
      stack.push(arr.splice(ri, 1)[0])
      break
    }
    case 'draw.set': {
      const f = stack.pop() as unknown as string
      const v = stack.pop()
      const o = stack.pop() as unknown as Record<string, unknown>
      if (o && typeof o === 'object' && !Array.isArray(o) && 'kind' in o) o[f] = v
      stack.push(0)
      break
    }
    case 'draw.set2': {
      const fs = (stack.pop() as unknown as string).split('|')
      const v2 = stack.pop()
      const v1 = stack.pop()
      const o = stack.pop() as unknown as Record<string, unknown>
      if (o && typeof o === 'object' && !Array.isArray(o) && 'kind' in o) {
        o[fs[0]] = v1
        o[fs[1]] = v2
      }
      stack.push(0)
      break
    }
    case 'draw.delete': {
      stack.pop()
      const o = stack.pop() as unknown as Record<string, unknown>
      if (o && typeof o === 'object' && !Array.isArray(o)) o.deleted = true
      stack.push(0)
      break
    }
    case 'nz': {
      const a = pop()
      stack.push(Number.isNaN(a) ? 0 : a)
      break
    }
    case 'plot.gate': {
      const d = pop()
      const v = pop()
      stack.push(Math.floor(d) & 1 ? v : NaN)
      break
    }
    case 'color.new': {
      const t = pop()
      const c = pop() as unknown as string
      if (typeof c !== 'string') throw new Error('color.new() needs a color value')
      const a = Math.round((1 - Math.min(100, Math.max(0, t)) / 100) * 255)
      stack.push((c.slice(0, 7) + a.toString(16).padStart(2, '0')) as unknown as number)
      break
    }
    case 'ta.sma':
    case 'ta.ema':
    case 'ta.highest':
    case 'ta.lowest': {
      const idx = Math.floor(pop())
      const period = Math.floor(pop())
      if (!data) throw new Error(`${name}() needs candle data`)
      if (period < 1) throw new Error(`${name}() period must be >= 1`)
      if (idx < 0 || idx >= data.close.length) {
        throw new Error(`${name}() index ${idx} out of range`)
      }
      if (idx < period - 1) {
        stack.push(NaN)
        break
      }
      if (name === 'ta.sma') {
        let sum = 0
        for (let k = idx - period + 1; k <= idx; k++) sum += data.close[k]
        stack.push(sum / period)
      } else if (name === 'ta.ema') {
        const key = 'ema:' + period
        let series = taCache.get(key)
        if (!series) {
          series = new Array<number>(data.close.length).fill(NaN)
          const k = 2 / (period + 1)
          let prev = 0
          for (let n = 0; n < period; n++) prev += data.close[n]
          prev /= period
          series[period - 1] = prev
          for (let n = period; n < data.close.length; n++) {
            prev = data.close[n] * k + prev * (1 - k)
            series[n] = prev
          }
          taCache.set(key, series)
        }
        stack.push(series[idx])
      } else {
        const src = name === 'ta.highest' ? data.high : data.low
        let best = src[idx]
        for (let k = idx - period + 1; k < idx; k++) {
          best = name === 'ta.highest' ? Math.max(best, src[k]) : Math.min(best, src[k])
        }
        stack.push(best)
      }
      break
    }
    case 'array.new': {
      const n = pop()
      const a: unknown[] = []
      for (let i = 0; i < n; i++) a.unshift(stack.pop())
      const size = n > 0 ? Math.max(0, Math.floor(a[0] as number)) : 0
      if (size > 10000) throw new Error('Array size limit exceeded')
      stack.push(new Array(size).fill(n > 1 ? a[1] : NaN) as unknown as number)
      break
    }
    case 'array.size': {
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error('array.size() needs an array')
      stack.push(arr.length)
      break
    }
    case 'array.push': {
      const v = stack.pop() as unknown as number
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error('array.push() needs an array')
      if (arr.length >= 10000) throw new Error('Array size limit exceeded')
      arr.push(v)
      stack.push(arr.length)
      break
    }
    case 'array.get': {
      const i = Math.floor(pop())
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error('array.get() needs an array')
      const gi = i < 0 ? i + arr.length : i
      if (gi < 0 || gi >= arr.length) throw new Error(`array.get() index ${i} out of range`)
      stack.push(arr[gi])
      break
    }
    case 'array.set': {
      const v = stack.pop() as unknown as number
      const i = Math.floor(pop())
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error('array.set() needs an array')
      const si = i < 0 ? i + arr.length : i
      if (si < 0 || si >= arr.length) throw new Error(`array.set() index ${i} out of range`)
      arr[si] = v
      stack.push(v)
      break
    }
    case 'array.last': {
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error('array.last() needs an array')
      stack.push(arr.length ? arr[arr.length - 1] : NaN)
      break
    }
    case 'len': {
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error('len() needs an array')
      stack.push(arr.length)
      break
    }
    case 'push': {
      const v = pop()
      const arr = stack.pop() as unknown as number[]
      if (!Array.isArray(arr)) throw new Error('push() needs an array')
      if (arr.length >= 10000) throw new Error('Array size limit exceeded')
      arr.push(v)
      stack.push(arr.length)
      break
    }
    default:
      throw new Error(`Unknown builtin "${name}"`)
  }
}
