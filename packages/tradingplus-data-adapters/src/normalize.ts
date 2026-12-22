import type { Bar, ParseResult } from './types'

// Seconds since epoch. Values above 1e11 are treated as milliseconds.
export function toSeconds(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v > 1e11 ? Math.floor(v / 1000) : v
  if (typeof v !== 'string') return null
  const s = v.trim()
  if (s === '') return null
  if (/^-?\d+(\.\d+)?$/.test(s)) return toSeconds(Number(s))
  const ms = Date.parse(s.includes(' ') && !s.includes('T') ? s.replace(' ', 'T') : s)
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null
}

function num(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string' || v.trim() === '') return null
  const n = Number(v.replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}

export function toBar(
  t: unknown,
  o: unknown,
  h: unknown,
  l: unknown,
  c: unknown,
  v?: unknown
): Bar | null {
  const time = toSeconds(t)
  const open = num(o)
  const high = num(h)
  const low = num(l)
  const close = num(c)
  if (time === null || open === null || high === null || low === null || close === null) return null
  const vol = v === undefined ? null : num(v)
  const bar: Bar = { time, open, high, low, close }
  if (vol !== null) bar.volume = vol
  return bar
}

// Sort ascending, drop duplicate timestamps (last wins), report issues.
export function finalize(bars: Bar[], skipped: number, warnings: string[] = []): ParseResult {
  let ordered = true
  for (let i = 1; i < bars.length; i++) {
    if (bars[i].time < bars[i - 1].time) {
      ordered = false
      break
    }
  }
  const sorted = ordered ? bars : bars.slice().sort((a, b) => a.time - b.time)
  const out: Bar[] = []
  let dups = 0
  for (const b of sorted) {
    if (out.length && out[out.length - 1].time === b.time) {
      out[out.length - 1] = b
      dups++
    } else out.push(b)
  }
  if (dups) warnings.push(dups + ' duplicate timestamps replaced')
  if (skipped) warnings.push(skipped + ' invalid rows skipped')
  return { bars: out, skipped, warnings }
}
