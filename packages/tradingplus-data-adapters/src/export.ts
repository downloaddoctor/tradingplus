import type { Bar } from './types'

export function toCsv(bars: Bar[]): string {
  const rows = ['time,open,high,low,close,volume']
  for (const b of bars) rows.push([b.time, b.open, b.high, b.low, b.close, b.volume ?? 0].join(','))
  return rows.join('\n') + '\n'
}

// Same compact shape as public/data/btcusd-1m.json: [time,o,h,l,c,v][]
export function toJson(bars: Bar[]): string {
  return JSON.stringify(bars.map((b) => [b.time, b.open, b.high, b.low, b.close, b.volume ?? 0]))
}
