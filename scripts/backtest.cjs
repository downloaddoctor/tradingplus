// Headless backtest CLI: prints one JSON object (metrics, trades, inputs) for  PlusScript file.
// Usage: node scripts/backtest.cjs <file.ops> [--data=path.json] [--bars=N] [--input=name=value]... [--full]
// Default output is a compact summary; --full adds trades, equity and drawdown arrays.
// Needs: pnpm bt:build. --data accepts [time,o,h,l,c,v][] (see scripts/fetch-yahoo.mjs); default is a synthetic walk.
const fs = require('fs')
require('./smoke-alias.cjs')
const { runBacktest } = require('../.smoke-bt/tradingplus-backtester/src/index.js')

const args = process.argv.slice(2)
const file = args.find((a) => !a.startsWith('--'))
if (!file) {
  console.log(
    'usage: node scripts/backtest.cjs <file.ops> [--data=path.json] [--bars=N] [--input=k=v]'
  )
  process.exit(2)
}
const opt = (name) =>
  args.filter((a) => a.startsWith('--' + name + '=')).map((a) => a.slice(name.length + 3))
const dataPath = opt('data')[0]
const bars = Number(opt('bars')[0] || 2000)
const inputs = {}
for (const kv of opt('input')) {
  const i = kv.indexOf('=')
  const v = kv.slice(i + 1)
  inputs[kv.slice(0, i)] = v !== '' && Number.isFinite(Number(v)) ? Number(v) : v
}

const d = { time: [], open: [], high: [], low: [], close: [], volume: [] }
if (dataPath) {
  for (const [t, o, h, l, c, v] of JSON.parse(fs.readFileSync(dataPath, 'utf8'))) {
    d.time.push(t)
    d.open.push(o)
    d.high.push(h)
    d.low.push(l)
    d.close.push(c)
    d.volume.push(v ?? 0)
  }
} else {
  let p = 100
  for (let i = 0; i < bars; i++) {
    const c = p + Math.sin(i / 7) + (i % 3) * 0.1
    d.time.push(1700000000 + i * 60)
    d.open.push(p)
    d.high.push(Math.max(p, c) + 0.5)
    d.low.push(Math.min(p, c) - 0.5)
    d.close.push(c)
    d.volume.push(100 + (i % 10))
    p = c
  }
}

const res = runBacktest(fs.readFileSync(file, 'utf8'), d, { inputs })
if (!process.argv.includes('--full') && res.metrics) {
  delete res.trades
  delete res.metrics.equity
  delete res.metrics.drawdown
}
console.log(JSON.stringify(res))
process.exitCode = res.ok ? 0 : 1
