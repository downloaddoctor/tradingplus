// Runs one PlusScript/Pine file through the compiled toolchain (needs pnpm lang:build first).
// Usage: node scripts/run-script.cjs <file> [bars=300]
const fs = require('fs')
const { execute } = require('../.smoke/index.js')

const file = process.argv[2]
const n = Number(process.argv[3] || 300)
if (!file) {
  console.log('usage: node scripts/run-script.cjs <file> [bars]')
  process.exit(2)
}
const d = { time: [], open: [], high: [], low: [], close: [], volume: [] }
let p = 100
for (let i = 0; i < n; i++) {
  const c = p + Math.sin(i / 7) + (i % 3) * 0.1
  d.time.push(
    (process.env.REAL ? Math.floor(Date.now() / 1000) - (n - i) * 60 : 1700000000) +
      (process.env.REAL ? 0 : i * 60)
  )
  d.open.push(p)
  d.high.push(Math.max(p, c) + 0.5)
  d.low.push(Math.min(p, c) - 0.5)
  d.close.push(c)
  d.volume.push(100 + (i % 10))
  p = c
}
try {
  const t0 = Date.now()
  const r = execute(
    fs.readFileSync(file, 'utf8'),
    d,
    process.env.LIVE ? { live: true, snapshot: true } : undefined
  )
  console.log('ms=' + (Date.now() - t0))
  const kinds = {}
  for (const x of r.draws) kinds[x.kind] = (kinds[x.kind] || 0) + 1
  console.log('kinds=' + JSON.stringify(kinds))
  console.log('inputs=' + (r.inputs ? r.inputs.length : 'none'))
  if (process.env.INPUTS) {
    for (const i of r.inputs) console.log(JSON.stringify(i))
  }
  if (process.env.LIVE) {
    const { ResumeRing } = require('../.smoke/index.js')
    const ring = new ResumeRing()
    for (let k = 0; k < 3; k++) {
      const t1 = Date.now()
      const hit = ring.take('k', d)
      const r2 = execute(fs.readFileSync(file, 'utf8'), d, {
        live: true,
        snapshot: !hit || d.close.length > hit.n,
        resume: hit && hit.snap
      })
      if (r2.session) ring.put('k', d, r2.session)
      console.log(
        'tick' + k + ' ms=' + (Date.now() - t1) + ' hit=' + !!hit + ' draws=' + r2.draws.length
      )
    }
  }
  console.log(
    'OK series=' + r.series.length + ' draws=' + r.draws.length + ' bgcolors=' + r.bgcolors.length
  )
} catch (e) {
  console.log('ERR ' + e.message)
  process.exitCode = 1
}
