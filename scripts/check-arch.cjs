// Architecture check (node scripts/check-arch.cjs [--matrix]): static import cycles and module dependency rules.
// Rules live in docs/architecture/modules.json (module -> allowed dependencies); lazy import() edges are code-split
// boundaries, so they do not count as cycles. Run by pnpm test:arch.
const fs = require('fs')
const path = require('path')
const root = path.join(__dirname, '..')
const pk = path.join(root, 'packages')
const rulesFile = path.join(root, 'docs', 'architecture', 'modules.json')
const matrixOnly = process.argv.includes('--matrix')

const pkgs = fs.readdirSync(pk).filter((d) => fs.existsSync(path.join(pk, d, 'package.json')))
const alias = {}
for (const d of pkgs) {
  alias[JSON.parse(fs.readFileSync(path.join(pk, d, 'package.json'), 'utf8')).name] = path.join(
    pk,
    d,
    'src'
  )
}
const files = []
const skip = new Set(['node_modules', 'dist', '.vite', 'public'])
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(e.name) || e.name.startsWith('.')) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p)
    else if (/\.(ts|tsx)$/.test(e.name) && !e.name.endsWith('.d.ts')) files.push(path.normalize(p))
  }
}
for (const d of pkgs) walk(path.join(pk, d))
const set = new Set(files)
const tryFile = (b) => {
  for (const s of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
    const c = path.normalize(b + s)
    if (set.has(c)) return c
  }
  return null
}
function resolve(from, spec) {
  spec = spec.split('?')[0]
  if (spec.startsWith('.')) return tryFile(path.resolve(path.dirname(from), spec))
  for (const n of Object.keys(alias)) {
    if (spec === n) return tryFile(path.join(alias[n], 'index'))
    if (spec.startsWith(n + '/')) return tryFile(path.join(alias[n], spec.slice(n.length + 1)))
  }
  return null
}
const rel = (f) => path.relative(root, f).split(path.sep).join('/')
// module id: package name without the tradingplus- prefix; tradingplus-ui is split by its first folder under src
function moduleOf(f) {
  const r = rel(f).split('/')
  const pkg = r[1]
  if (pkg !== 'tradingplus-ui') return pkg.replace(/^tradingplus-/, '')
  if (r[2] !== 'src') return 'ui/tooling'
  return r.length > 4 ? 'ui/' + r[3] : 'ui/app'
}
const re =
  /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|(?:^|[^.\w])import\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s*['"]([^'"]+)['"]/gm
const stat = new Map()
const edgeFiles = new Map()
for (const f of files) {
  const t = fs.readFileSync(f, 'utf8')
  const s = new Set()
  let m
  re.lastIndex = 0
  while ((m = re.exec(t))) {
    const r = resolve(f, m[1] || m[2] || m[3])
    if (!r || r === f) continue
    // type-only imports are erased at build time: they carry no runtime dependency
    if (/^\s*(import|export)\s+type\b/.test(m[0])) continue
    if (m[1] || m[3]) s.add(r)
    const a = moduleOf(f)
    const b = moduleOf(r)
    if (a !== b) {
      const k = a + ' -> ' + b
      if (!edgeFiles.has(k)) edgeFiles.set(k, [])
      edgeFiles.get(k).push(rel(f) + ' -> ' + rel(r))
    }
  }
  stat.set(f, s)
}
// static cycles (Tarjan)
let idx = 0
const st = []
const on = new Set()
const ix = new Map()
const low = new Map()
const cycles = []
function sc(v) {
  ix.set(v, idx)
  low.set(v, idx++)
  st.push(v)
  on.add(v)
  for (const w of stat.get(v)) {
    if (!ix.has(w)) {
      sc(w)
      low.set(v, Math.min(low.get(v), low.get(w)))
    } else if (on.has(w)) low.set(v, Math.min(low.get(v), ix.get(w)))
  }
  if (low.get(v) === ix.get(v)) {
    const c = []
    let w
    do {
      w = st.pop()
      on.delete(w)
      c.push(w)
    } while (w !== v)
    if (c.length > 1) cycles.push(c)
  }
}
for (const v of stat.keys()) if (!ix.has(v)) sc(v)

const why = process.argv.find((a) => a.startsWith('--why='))
if (why) {
  const want = why.slice(6).split('|')
  for (const [k, v] of edgeFiles) if (want.includes(k)) console.log(k + '\n  ' + v.join('\n  '))
  process.exit(0)
}
if (matrixOnly) {
  console.log('FILES ' + files.length + ' STATIC_CYCLES ' + cycles.length)
  const byFrom = {}
  for (const [k, v] of edgeFiles) {
    const [a, b] = k.split(' -> ')
    ;(byFrom[a] = byFrom[a] || []).push(b + '(' + v.length + ')')
  }
  for (const a of Object.keys(byFrom).sort()) console.log(a + ': ' + byFrom[a].sort().join(' '))
  process.exit(0)
}

let fail = 0
// theme state on the document root is written only through state/themeValues.ts (it resets the cached values)
for (const f of files) {
  if (rel(f) === 'packages/tradingplus-ui/src/state/themeValues.ts') continue
  const t = fs.readFileSync(f, 'utf8')
  if (t.includes('documentElement.style') || t.includes('dataset.theme =')) {
    fail++
    console.log(
      'THEME WRITE outside state/themeValues.ts (use setRootVar/removeRootVar/setRootTheme): ' +
        rel(f)
    )
  }
}
// components reach brokers and the paper engine only through the unified layer (useAccount / adapter, or trading/tradingApi.ts)
for (const f of files) {
  if (!rel(f).startsWith('packages/tradingplus-ui/src/components/')) continue
  const t = fs.readFileSync(f, 'utf8')
  const bad =
    /^(?:import|export)\s(?!type\b)[^'"]*?from\s*['"]\.\.\/trading\/(brokers\/|paperEngine|paperData|exitLinks|liveExits)[^'"]*['"]/m
  if (bad.test(t)) {
    fail++
    console.log('LAYER BYPASS (use useAccount, the adapter or trading/tradingApi.ts): ' + rel(f))
  }
}
for (const c of cycles) {
  fail++
  console.log('CYCLE: ' + c.map(rel).join(' -> '))
}
if (!fs.existsSync(rulesFile)) {
  console.log('missing ' + rel(rulesFile))
  process.exit(1)
}
const rules = JSON.parse(fs.readFileSync(rulesFile, 'utf8')).modules
for (const [k, v] of edgeFiles) {
  const [a, b] = k.split(' -> ')
  if (!rules[a]) {
    fail++
    console.log('UNKNOWN MODULE ' + a + ' (add it to docs/architecture/modules.json): ' + v[0])
  } else if (!rules[a].allow.includes(b)) {
    fail++
    console.log(
      'FORBIDDEN ' +
        k +
        ' (' +
        v.length +
        ' import' +
        (v.length > 1 ? 's' : '') +
        ', e.g. ' +
        v[0] +
        ')'
    )
  }
}
for (const m of Object.keys(rules)) {
  if (!files.some((f) => moduleOf(f) === m)) {
    fail++
    console.log('STALE RULE ' + m + ' matches no files')
  }
}
console.log(
  fail
    ? 'ARCH FAIL (' + fail + ')'
    : 'ARCH OK (' + files.length + ' files, ' + Object.keys(rules).length + ' modules)'
)
process.exit(fail ? 1 : 0)
