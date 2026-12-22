// Downloads 1m candles from Yahoo Finance (max ~30 days, 7-day windows) into
// .tradingplus/<name>-1m.json (gitignored personal samples; import them through the app) as [time,open,high,low,close,volume][].
// Usage: node scripts/fetch-yahoo.mjs [name=symbol ...]   default: btcusd=BTC-USD ethusd=ETH-USD gold=GC=F
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const DIR = fileURLToPath(new URL('../.tradingplus/', import.meta.url))
const DAY = 86400
const targets = (
  process.argv.length > 2
    ? process.argv.slice(2)
    : ['btcusd=BTC-USD', 'ethusd=ETH-USD', 'gold=GC=F']
).map((a) => {
  const i = a.indexOf('=')
  return { name: a.slice(0, i), symbol: a.slice(i + 1) }
})
mkdirSync(DIR, { recursive: true })

for (const { name, symbol } of targets) {
  const now = Math.floor(Date.now() / 1000)
  const rows = new Map()
  for (let end = now; end > now - 29 * DAY; end -= 7 * DAY) {
    const start = Math.max(end - 7 * DAY, now - 29 * DAY)
    const url =
      'https://query1.finance.yahoo.com/v8/finance/chart/' +
      encodeURIComponent(symbol) +
      '?interval=1m&includePrePost=false&period1=' +
      start +
      '&period2=' +
      end
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } })
    if (!res.ok) {
      console.error(symbol + ': HTTP ' + res.status + ' for window ' + start + '-' + end)
      continue
    }
    const json = await res.json()
    const r = json.chart && json.chart.result && json.chart.result[0]
    if (!r || !r.timestamp) continue
    const q = r.indicators.quote[0]
    for (let i = 0; i < r.timestamp.length; i++) {
      const o = q.open[i]
      const h = q.high[i]
      const l = q.low[i]
      const c = q.close[i]
      if (o == null || h == null || l == null || c == null) continue
      rows.set(r.timestamp[i], [
        r.timestamp[i],
        +o.toFixed(2),
        +h.toFixed(2),
        +l.toFixed(2),
        +c.toFixed(2),
        Math.round(q.volume[i] || 0)
      ])
    }
    console.log(symbol + ': window ok, total ' + rows.size)
  }
  const out = [...rows.values()].sort((a, b) => a[0] - b[0])
  if (out.length === 0) {
    console.error(symbol + ': no data fetched; keeping existing file')
    continue
  }
  const file = DIR + name + '-1m.json'
  writeFileSync(file, JSON.stringify(out) + '\n')
  console.log(symbol + ': wrote ' + out.length + ' bars to ' + file)
}
