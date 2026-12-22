// Parameter sweep / walk-forward CLI: prints one JSON object. Tunes on train only; holdout is scored once for the best candidate.
// Usage: node scripts/sweep.cjs <file.ops> --grid=name=a,b,c [--grid=...] [--data=path.json] [--bars=N]
//        [--mode=sweep|walk] [--train=0.7] [--trainbars=N --testbars=N] [--by=netPnl|sharpe|sortino|profitFactor|winRate|avgTrade] [--min=5] [--top=10] [--samples=N --seed=1 → random search over N grid points]
// Needs: pnpm bt:build. Grid names must match the script's input() titles.
const fs = require('fs')
require('./smoke-alias.cjs')
const { sweep, walkForward } = require('../.smoke-bt/tradingplus-backtester/src/index.js')

const args = process.argv.slice(2)
const file = args.find((a) => !a.startsWith('--'))
const opt = (name) =>
  args.filter((a) => a.startsWith('--' + name + '=')).map((a) => a.slice(name.length + 3))
if (!file || !opt('grid').length) {
  console.log(
    'usage: node scripts/sweep.cjs <file.ops> --grid=name=a,b,c [--mode=sweep|walk] [--data=path.json]'
  )
  process.exit(2)
}
const grid = {}
for (const g of opt('grid')) {
  const i = g.indexOf('=')
  grid[g.slice(0, i)] = g
    .slice(i + 1)
    .split(',')
    .map(Number)
}
const d = { time: [], open: [], high: [], low: [], close: [], volume: [] }
const dataPath = opt('data')[0]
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
  const n = Number(opt('bars')[0] || 3000)
  for (let i = 0; i < n; i++) {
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
const src = fs.readFileSync(file, 'utf8')
const o = {
  by: opt('by')[0] || 'netPnl',
  minTrades: Number(opt('min')[0] || 5),
  top: Number(opt('top')[0] || 10),
  samples: opt('samples')[0] ? Number(opt('samples')[0]) : undefined,
  seed: Number(opt('seed')[0] || 1)
}
const t0 = Date.now()
let res
if ((opt('mode')[0] || 'sweep') === 'walk') {
  res = walkForward(
    src,
    d,
    grid,
    Number(opt('trainbars')[0] || 2000),
    Number(opt('testbars')[0] || 500),
    o
  )
} else {
  res = sweep(src, d, grid, Number(opt('train')[0] || 0.7), o)
}
res.ms = Date.now() - t0
console.log(JSON.stringify(res))
process.exitCode = res.ok ? 0 : 1
