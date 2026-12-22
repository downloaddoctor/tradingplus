import { finalize, toBar } from './normalize'
import type { Bar, ParseResult } from './types'

// Accepts [[t,o,h,l,c,v?],...] or [{time|t|timestamp|date, open|o, high|h, low|l, close|c, volume|v},...].
export function parseJson(text: string): ParseResult {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch (e) {
    return { bars: [], skipped: 0, warnings: ['invalid JSON: ' + (e as Error).message] }
  }
  if (!Array.isArray(data) && data && typeof data === 'object') {
    const inner = Object.values(data as Record<string, unknown>).find(Array.isArray)
    if (inner) data = inner
  }
  if (!Array.isArray(data)) return { bars: [], skipped: 0, warnings: ['no array of bars found'] }
  const bars: Bar[] = []
  let skipped = 0
  for (const row of data) {
    let b: Bar | null = null
    if (Array.isArray(row)) b = toBar(row[0], row[1], row[2], row[3], row[4], row[5])
    else if (row && typeof row === 'object') {
      const r = row as Record<string, unknown>
      const pick = (...k: string[]) => k.map((x) => r[x]).find((v) => v !== undefined)
      b = toBar(
        pick('time', 't', 'timestamp', 'date', 'datetime'),
        pick('open', 'o'),
        pick('high', 'h'),
        pick('low', 'l'),
        pick('close', 'c'),
        pick('volume', 'v', 'vol')
      )
    }
    if (b) bars.push(b)
    else skipped++
  }
  return finalize(bars, skipped)
}
