// Builds scripts/sync-hub.cjs (plain CommonJS, no dependencies) from packages/tradingplus-ui/syncHub.ts, so the offline
// server (tradingplus-proxy.cjs) runs the same device hub as the Vite plugin. Run: node scripts/gen-sync-hub.mjs
// Types are stripped with vite's own transform (TypeScript 7 has no JS API); the output is ESM, so the few
// import/export lines are rewritten to require/exports here. Run pnpm format afterwards (double quotes, no semicolon style).
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { readFileSync, writeFileSync } from 'node:fs'

const ui = new URL('../packages/tradingplus-ui/', import.meta.url)
const vite = await import(
  pathToFileURL(createRequire(new URL('package.json', ui)).resolve('vite')).href
)
const out = await vite.transformWithOxc(
  readFileSync(new URL('syncHub.ts', ui), 'utf8'),
  'syncHub.ts',
  {
    lang: 'ts',
    target: 'es2022'
  }
)

const names = []
let code = out.code
  .replace(/^import \{([^}]*)\} from (["'][^"']+["']);?$/gm, 'const {$1} = require($2);')
  .replace(
    /^export (async )?function (\w+)/gm,
    (_, a, n) => (names.push(n), (a ?? '') + 'function ' + n)
  )
if (/^\s*(import|export)\b/m.test(code))
  throw new Error('syncHub.ts uses an import or export form this script does not rewrite')
if (!names.length) throw new Error('syncHub.ts exports nothing')
code += '\n' + names.map((n) => 'exports.' + n + ' = ' + n + ';').join('\n') + '\n'

const banner =
  "'use strict'\n// GENERATED from packages/tradingplus-ui/syncHub.ts by scripts/gen-sync-hub.mjs. Do not edit by hand.\n"
writeFileSync(new URL('sync-hub.cjs', import.meta.url), banner + code)
console.log('sync-hub.cjs written')
