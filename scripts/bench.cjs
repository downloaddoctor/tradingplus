// Repeatable PlusScript VM benchmark. Run pnpm lang:build first, then: node --expose-gc scripts/bench.cjs [bars=50000]
const fs = require('fs')
const path = require('path')
// SMOKE_DIR points at another build of the VM, for before/after comparisons
const { execute } = require(
  path.resolve(process.env.SMOKE_DIR || path.join(__dirname, '..', '.smoke'), 'index.js')
)

const bars = Number(process.argv[2]) || 50000

function makeData(n) {
  const d = { time: [], open: [], high: [], low: [], close: [], volume: [] }
  let seed = 1
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  let p = 100
  for (let i = 0; i < n; i++) {
    const o = p
    const c = o + (rnd() - 0.5) * 2
    d.time.push(1700000000 + i * 60)
    d.open.push(o)
    d.high.push(Math.max(o, c) + rnd())
    d.low.push(Math.min(o, c) - rnd())
    d.close.push(c)
    d.volume.push(100 + (i % 10))
    p = c
  }
  return d
}

const mb = (b) => (b / 1048576).toFixed(1)
const data = makeData(bars)
const files = ['examples']
  .map((d) => path.join(__dirname, '..', 'docs', d))
  .flatMap((dir) =>
    fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.ops'))
      .sort()
      .map((f) => path.join(dir, f))
  )

const results = []
let peakHeap = 0
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8')
  const t = process.hrtime.bigint()
  let note = ''
  try {
    execute(src, data)
  } catch (e) {
    note = ' (error: ' + e.message + ')'
  }
  results.push({ f: path.basename(file) + note, ms: Number(process.hrtime.bigint() - t) / 1e6 })
  peakHeap = Math.max(peakHeap, process.memoryUsage().heapUsed)
}
const total = results.reduce((a, r) => a + r.ms, 0)
console.log('bars=' + bars + ' scripts=' + files.length + ' totalMs=' + total.toFixed(0))
for (const r of results.sort((a, b) => b.ms - a.ms).slice(0, 8)) {
  console.log('  ' + r.ms.toFixed(1) + ' ms ' + r.f)
}
console.log(
  'peakHeapMB=' + mb(peakHeap) + ' peakRssMB=' + mb(process.resourceUsage().maxRSS * 1024)
)

if (global.gc) {
  const src = fs.readFileSync(files[files.length - 1], 'utf8')
  const sample = []
  for (let i = 0; i < 60; i++) {
    execute(src, data)
    if (i % 20 === 19) {
      global.gc()
      sample.push(mb(process.memoryUsage().heapUsed))
    }
  }
  console.log('retainedHeapMB after 20/40/60 runs=' + sample.join('/'))
}
