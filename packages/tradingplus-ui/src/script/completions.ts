type CompletionKind = 'keyword' | 'function' | 'const' | 'variable'

export interface Completion {
  label: string
  kind: CompletionKind
  detail?: string
}

const kw = (label: string): Completion => ({ label, kind: 'keyword' })
const fn = (label: string, detail: string): Completion => ({ label, kind: 'function', detail })
const cn = (label: string, detail?: string): Completion => ({ label, kind: 'const', detail })
const vr = (label: string, detail?: string): Completion => ({ label, kind: 'variable', detail })

const COLOR_NAMES = [
  'red',
  'green',
  'blue',
  'orange',
  'yellow',
  'aqua',
  'teal',
  'purple',
  'fuchsia',
  'lime',
  'maroon',
  'black',
  'white',
  'gray',
  'silver',
  'navy',
  'olive'
]

const COMPLETIONS: Completion[] = [
  ...[
    'var',
    'for',
    'to',
    'by',
    'if',
    'else',
    'while',
    'break',
    'continue',
    'true',
    'false',
    'and',
    'or',
    'not',
    'fn',
    'return',
    'type',
    'na'
  ].map(kw),
  fn('plot', '(series, title, color, linewidth, style)'),
  fn('plotshape', '(cond, title, style, location, color, size)'),
  fn('plotchar', '(cond, title, char, location, color, size)'),
  fn('hline', '(price)'),
  fn('fill', '(plot1, plot2, color)'),
  fn('bgcolor', '(cond, color)'),
  fn('alertcondition', '(cond, title)'),
  fn('alert', '(message, freq)'),
  fn('indicator', '(title, overlay=true)'),
  fn('strategy', '(title, overlay=true)'),
  fn('log', '(values...)'),
  fn('nz', '(x)'),
  fn('bars', '()'),
  fn('open', '(i)'),
  fn('high', '(i)'),
  fn('low', '(i)'),
  fn('close', '(i)'),
  fn('volume', '(i)'),
  fn('time', '(i)'),
  vr('bar_index', 'current bar index'),
  vr('close', 'series'),
  vr('open', 'series'),
  vr('high', 'series'),
  vr('low', 'series'),
  vr('volume', 'series'),
  fn('ta.sma', '(source, length)'),
  fn('ta.ema', '(source, length)'),
  fn('ta.rma', '(source, length)'),
  fn('ta.wma', '(source, length)'),
  fn('ta.hma', '(source, length)'),
  fn('ta.swma', '(source)'),
  fn('ta.rsi', '(source, length)'),
  fn('ta.highest', '(source, length)'),
  fn('ta.lowest', '(source, length)'),
  fn('ta.highestbars', '(source, length)'),
  fn('ta.lowestbars', '(source, length)'),
  fn('ta.stdev', '(source, length)'),
  fn('ta.change', '(source)'),
  fn('ta.cum', '(source)'),
  fn('ta.sum', '(source, length)'),
  fn('ta.barssince', '(cond)'),
  fn('ta.atr', '(length)'),
  fn('ta.tr', '()'),
  fn('ta.macd', '(source, fast, slow, signal) -> [macd, signal, hist]'),
  fn('ta.bbands', '(source, length, mult) -> [basis, upper, lower]'),
  fn('ta.linreg', '(source, length, offset)'),
  fn('ta.stoch', '(close, high, low, length)'),
  fn('ta.obv', '()'),
  fn('ta.median', '(source, length)'),
  fn('ta.percentrank', '(source, length)'),
  fn('ta.roc', '(source, length)'),
  fn('ta.mom', '(source, length)'),
  fn('ta.vwap', '()'),
  fn('ta.cci', '(source, length)'),
  fn('ta.pivothigh', '(source, left, right)'),
  fn('ta.pivotlow', '(source, left, right)'),
  fn('ta.valuewhen', '(cond, source, occurrence)'),
  fn('ta.crossover', '(a, b)'),
  fn('ta.crossunder', '(a, b)'),
  fn('ta.cross', '(a, b)'),
  fn('ta.tsi', '(source, short, long)'),
  fn('ta.adx', '(length)'),
  fn('ta.dmi', '(length) -> [plus, minus, adx]'),
  fn('ta.sar', '(start, increment, max)'),
  fn('ta.kc', '(source, length, mult) -> [basis, upper, lower]'),
  fn('ta.supertrend', '(factor, atrLength) -> [line, dir]'),
  fn('math.abs', '(x)'),
  fn('math.sqrt', '(x)'),
  fn('math.floor', '(x)'),
  fn('math.ceil', '(x)'),
  fn('math.round', '(x)'),
  fn('math.min', '(a, b)'),
  fn('math.max', '(a, b)'),
  fn('math.pow', '(base, exp)'),
  fn('math.log', '(x)'),
  fn('math.exp', '(x)'),
  fn('math.sign', '(x)'),
  fn('math.sin', '(x)'),
  fn('math.cos', '(x)'),
  fn('math.tan', '(x)'),
  fn('math.atan', '(x)'),
  fn('abs', '(x)'),
  fn('sqrt', '(x)'),
  fn('floor', '(x)'),
  fn('ceil', '(x)'),
  fn('round', '(x)'),
  fn('min', '(a, b)'),
  fn('max', '(a, b)'),
  fn('pow', '(base, exp)'),
  fn('array.new', '(size, initial)'),
  fn('array.from', '(values...)'),
  fn('array.size', '(arr)'),
  fn('array.get', '(arr, index)'),
  fn('array.set', '(arr, index, value)'),
  fn('array.push', '(arr, value)'),
  fn('array.pop', '(arr)'),
  fn('array.first', '(arr)'),
  fn('array.last', '(arr)'),
  fn('array.shift', '(arr)'),
  fn('array.unshift', '(arr, value)'),
  fn('array.remove', '(arr, index)'),
  fn('array.clear', '(arr)'),
  fn('array.sum', '(arr)'),
  fn('array.avg', '(arr)'),
  fn('array.min', '(arr)'),
  fn('array.max', '(arr)'),
  fn('array.includes', '(arr, value)'),
  fn('array.indexof', '(arr, value)'),
  fn('array.insert', '(arr, index, value)'),
  fn('array.reverse', '(arr)'),
  fn('array.copy', '(arr)'),
  fn('array.slice', '(arr, from, to)'),
  fn('array.concat', '(a, b)'),
  fn('str.tostring', '(x)'),
  fn('str.length', '(s)'),
  fn('str.upper', '(s)'),
  fn('str.lower', '(s)'),
  fn('str.contains', '(s, sub)'),
  fn('str.split', '(s, sep)'),
  fn('str.replace', '(s, from, to)'),
  fn('str.substring', '(s, from, to)'),
  fn('input.int', '(default, title, group, inline)'),
  fn('input.float', '(default, title, group, inline)'),
  fn('input.bool', '(default, title, group, inline)'),
  fn('input.color', '(default, title)'),
  fn('input.string', '(default, title)'),
  fn('color.new', '(color, transp)'),
  fn('color.rgb', '(r, g, b)'),
  fn('color.r', '(color)'),
  fn('color.g', '(color)'),
  fn('color.b', '(color)'),
  ...COLOR_NAMES.map((c) => cn('color.' + c)),
  ...[
    'line',
    'histogram',
    'columns',
    'area',
    'stepline',
    'circles',
    'cross',
    'triangleup',
    'triangledown',
    'diamond',
    'arrowup',
    'arrowdown'
  ].map((s) => cn('plot.style_' + s)),
  ...['none', 'pane', 'data_window', 'price_scale', 'status_line', 'all'].map((d) =>
    cn('display.' + d)
  ),
  ...['tiny', 'small', 'normal', 'large', 'huge', 'auto'].map((s) => cn('size.' + s)),
  ...['abovebar', 'belowbar', 'top', 'bottom'].map((l) => cn('location.' + l)),
  ...['isfirst', 'islast', 'isrealtime', 'isconfirmed', 'ishistory'].map((b) =>
    vr('barstate.' + b)
  ),
  vr('syminfo.mintick'),
  vr('syminfo.ticker'),
  vr('syminfo.tickerid'),
  vr('timeframe.isintraday'),
  vr('timeframe.isdaily'),
  vr('timeframe.period'),
  fn('timeframe.in_seconds', '()'),
  fn('box.new', '(left, top, right, bottom, ...)'),
  fn('line.new', '(x1, y1, x2, y2, ...)'),
  fn('label.new', '(x, y, text, xloc, yloc, color, style, textcolor, size)'),
  fn('polyline.new', '(points, curved, closed, xloc, line_color, fill_color)'),
  fn('chart.point.from_index', '(x, y)'),
  fn('strategy.entry', '(id, direction, qty, limit=, stop=)'),
  fn('strategy.exit', '(id, from_entry, stop=, limit=)'),
  fn('strategy.close', '(id)'),
  fn('strategy.close_all', '()'),
  cn('strategy.long'),
  cn('strategy.short')
]

function isWordChar(c: string): boolean {
  return (
    (c >= 'a' && c <= 'z') ||
    (c >= 'A' && c <= 'Z') ||
    (c >= '0' && c <= '9') ||
    c === '_' ||
    c === '.'
  )
}

/** Start index and text of the identifier (dotted) that ends at the caret. */
export function wordBefore(text: string, caret: number): { start: number; word: string } {
  let i = caret
  while (i > 0 && isWordChar(text[i - 1])) i--
  return { start: i, word: text.slice(i, caret) }
}

export interface Signature {
  name: string
  params: string[]
  ret: string
  arg: number
  /** Index in the text where the called name starts. */
  start: number
}

/** Enclosing call at the caret (e.g. ta.sma(close, |) → name, params, active argument index), or null. */
export function signatureAt(text: string, caret: number, user?: Completion[]): Signature | null {
  let depth = 0
  let p = -1
  for (let i = caret - 1; i >= Math.max(0, caret - 2000); i--) {
    const c = text[i]
    if (c === ')') depth++
    else if (c === '(') {
      if (depth === 0) {
        p = i
        break
      }
      depth--
    }
  }
  if (p < 0) return null
  const name = wordBefore(text, p).word
  if (!name) return null
  const hit = [...(user ?? userSymbols(text)), ...COMPLETIONS].find(
    (c) => c.kind === 'function' && c.label === name && c.detail
  )
  const m = hit?.detail ? /^\((.*?)\)\s*(->.*)?/.exec(hit.detail) : null
  if (!m) return null
  const params = m[1]
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  let arg = 0
  let nest = 0
  let quote = ''
  for (let i = p + 1; i < caret; i++) {
    const c = text[i]
    if (quote) {
      if (c === quote && text.charCodeAt(i - 1) !== 92) quote = ''
    } else if (c === "'" || c === '"') quote = c
    else if (c === '(' || c === '[') nest++
    else if (c === ')' || c === ']') nest--
    else if (c === ',' && nest === 0) arg++
  }
  return { name, params, ret: m[2] ?? '', arg, start: wordBefore(text, p).start }
}

const MAX_ITEMS = 8

/** Names the script itself declares (variables, tuple parts, fn, type, enum), for completion. */
export function userSymbols(source: string): Completion[] {
  const out = new Map<string, Completion>()
  const add = (label: string, kind: CompletionKind, detail: string) => {
    if (label && !out.has(label)) out.set(label, { label, kind, detail })
  }
  let m: RegExpExecArray | null
  const fnRe = /\bfn\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/g
  while ((m = fnRe.exec(source))) add(m[1], 'function', '(' + m[2].trim() + ') · user fn')
  const arrowRe =
    /^[ \t]*(?:export[ \t]+)?(?:(?:method|function)[ \t]+)?([A-Za-z_]\w*)[ \t]*\(([^()]*)\)[ \t]*=>/gm
  while ((m = arrowRe.exec(source))) {
    const ps = m[2]
      .split(',')
      .map((p) =>
        p
          .replace(/\s+/g, ' ')
          .trim()
          .replace(/^(?:[A-Za-z_][\w.<>[\]]*[ \t]+)+(?=[A-Za-z_]\w*\s*(?:=|$))/, '')
      )
      .filter(Boolean)
      .join(', ')
    add(m[1], 'function', '(' + ps + ') · user fn')
  }
  const typeRe = /\b(?:type|enum)\s+([A-Za-z_]\w*)/g
  while ((m = typeRe.exec(source))) add(m[1], 'variable', 'user type')
  const tupleRe = /\[\s*([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*\]\s*=(?!=)/g
  while ((m = tupleRe.exec(source))) {
    for (const n of m[1].split(',')) add(n.trim(), 'variable', 'variable')
  }
  const varRe = /^[ \t]*(?:var\s+(?:[A-Za-z_][\w.<>[\]]*\s+)?)?([A-Za-z_]\w*)\s*:?=(?!=)/gm
  while ((m = varRe.exec(source))) add(m[1], 'variable', 'variable')
  const forRe = /\bfor\s+([A-Za-z_]\w*)\s*=/g
  while ((m = forRe.exec(source))) add(m[1], 'variable', 'loop variable')
  return [...out.values()]
}

/**
 * Completions for the prefix. Built-ins and the script's own symbols; prefix matches first,
 * then (only for plain words of 3+ chars) substring matches.
 */
export function completionsFor(prefix: string, source = '', userSyms?: Completion[]): Completion[] {
  if (prefix.length === 0) return []
  const seen = new Set<string>()
  const starts: Completion[] = []
  const contains: Completion[] = []
  const user = userSyms ?? (source ? userSymbols(source) : [])
  for (const c of [...user, ...COMPLETIONS]) {
    if (c.label === prefix) continue
    if (c.label.startsWith(prefix)) {
      if (!seen.has(c.label + c.kind)) {
        seen.add(c.label + c.kind)
        starts.push(c)
      }
    } else if (prefix.length >= 3 && !prefix.includes('.') && c.label.includes(prefix)) {
      if (!seen.has(c.label + c.kind)) {
        seen.add(c.label + c.kind)
        contains.push(c)
      }
    }
  }
  return [...starts, ...contains].slice(0, MAX_ITEMS)
}
