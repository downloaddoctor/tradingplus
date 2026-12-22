import { finalize, toBar } from './normalize'
import type { ParseResult } from './types'

function splitLine(line: string, sep: string): string[] {
  const out: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"'
        i++
      } else if (ch === '"') q = false
      else cur += ch
    } else if (ch === '"') q = true
    else if (ch === sep) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out
}

const ALIASES: Record<string, string[]> = {
  time: ['time', 'timestamp', 'date', 'datetime', 'date time', 'ts', 'open time'],
  open: ['open', 'o'],
  high: ['high', 'h'],
  low: ['low', 'l'],
  close: ['close', 'c', 'adj close', 'price', 'last'],
  volume: ['volume', 'vol', 'v']
}

export function parseCsv(text: string): ParseResult {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
  if (lines.length === 0) return { bars: [], skipped: 0, warnings: ['empty file'] }
  const head = lines[0]
  const sep = [',', ';', '\t'].reduce(
    (best, s) => (head.split(s).length > head.split(best).length ? s : best),
    ','
  )
  let cols = splitLine(head, sep).map((c) => c.trim().toLowerCase())
  let start = 1
  const idx: Record<string, number> = {}
  for (const k of Object.keys(ALIASES)) idx[k] = cols.findIndex((c) => ALIASES[k].includes(c))
  if (idx.time < 0 || idx.open < 0 || idx.high < 0 || idx.low < 0 || idx.close < 0) {
    // No usable header: assume time,open,high,low,close[,volume] and treat line 1 as data.
    start = 0
    cols = splitLine(head, sep)
    idx.time = 0
    idx.open = 1
    idx.high = 2
    idx.low = 3
    idx.close = 4
    idx.volume = cols.length > 5 ? 5 : -1
  }
  const bars = []
  let skipped = 0
  for (let i = start; i < lines.length; i++) {
    const p = splitLine(lines[i], sep)
    const b = toBar(
      p[idx.time],
      p[idx.open],
      p[idx.high],
      p[idx.low],
      p[idx.close],
      idx.volume >= 0 ? p[idx.volume] : undefined
    )
    if (b) bars.push(b)
    else skipped++
  }
  return finalize(bars, skipped, start === 0 ? ['no header row, assumed time,o,h,l,c,v'] : [])
}
