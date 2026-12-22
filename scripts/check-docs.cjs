// Doc drift check (node scripts/check-docs.cjs): every src/... file path named in an AGENTS.md must exist.
const fs = require('fs')
const path = require('path')
const root = path.join(__dirname, '..')
const pk = path.join(root, 'packages')
const guides = [path.join(root, 'AGENTS.md')]
for (const d of fs.readdirSync(pk)) {
  const g = path.join(pk, d, 'AGENTS.md')
  if (fs.existsSync(g)) guides.push(g)
}
let fail = 0
for (const g of guides) {
  const pkgDir = path.dirname(g) === root ? null : path.dirname(g)
  const text = fs.readFileSync(g, 'utf8')
  const seen = new Set()
  const re =
    /(?<![A-Za-z0-9_.\/-])((?:packages\/[a-z-]+\/)?src\/[A-Za-z0-9_\/.-]+\.(?:tsx?|cjs|mjs))/g
  let m
  while ((m = re.exec(text))) {
    const rel = m[1]
    if (seen.has(rel)) continue
    seen.add(rel)
    let ok
    if (rel.startsWith('packages/')) ok = fs.existsSync(path.join(root, rel))
    else if (pkgDir) ok = fs.existsSync(path.join(pkgDir, rel))
    else ok = fs.readdirSync(pk).some((d) => fs.existsSync(path.join(pk, d, rel)))
    if (!ok) {
      fail++
      console.log('STALE ' + path.relative(root, g) + ': ' + rel)
    }
  }
}
// every 'pnpm <script>' named in a guide must exist in the root package.json (pnpm built-ins excepted)
const known = new Set(
  Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts)
)
const builtin = new Set([
  'exec',
  'install',
  'add',
  'ls',
  'outdated',
  'run',
  'dlx',
  'update',
  'remove'
])
for (const g of guides) {
  const text = fs.readFileSync(g, 'utf8')
  const seen = new Set()
  for (const m of text.matchAll(/\bpnpm ([a-z][a-z0-9:-]*)/g)) {
    if (known.has(m[1]) || builtin.has(m[1]) || seen.has(m[1])) continue
    seen.add(m[1])
    fail++
    console.log('STALE ' + path.relative(root, g) + ': pnpm ' + m[1])
  }
  // one fact per line: very long lines are reported, not failed
  const long = text.split('\n').filter((l) => l.length > 2000).length
  if (long) console.log('WARN ' + path.relative(root, g) + ': ' + long + ' lines over 2000 chars')
}
console.log(fail ? 'DOCS FAIL (' + fail + ')' : 'DOCS OK (' + guides.length + ' guides)')
process.exit(fail ? 1 : 0)
