'use strict'
const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const write = process.argv.includes('--write')
const all = process.argv.includes('--all') || Boolean(process.env.CI)

const git = (args) =>
  execFileSync('git', ['-c', 'core.quotepath=false', ...args], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)

let files
if (all) {
  files = ['.']
} else {
  const set = new Set([
    ...git(['diff', '--name-only', '--diff-filter=ACMR', 'HEAD']),
    ...git(['ls-files', '--others', '--exclude-standard'])
  ])
  files = [...set].filter((f) => fs.existsSync(path.join(root, f)))
}

if (!files.length) {
  console.log('prettier: no changed files')
  process.exit(0)
}

const bin = require.resolve('prettier/bin/prettier.cjs', { paths: [root] })
const args = [
  bin,
  write ? '--write' : '--check',
  '--log-level',
  'warn',
  '--ignore-unknown',
  ...files
]
const r = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' })
process.exit(r.status === null ? 1 : r.status)
