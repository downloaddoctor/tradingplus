import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { execute } from '../packages/plusscript-lang/src/index'

const lang = (f: string) =>
  readFileSync(
    fileURLToPath(new URL('../packages/plusscript-lang/src/' + f, import.meta.url)),
    'utf8'
  )

function makeData(n: number) {
  const d = {
    time: [] as number[],
    open: [] as number[],
    high: [] as number[],
    low: [] as number[],
    close: [] as number[],
    volume: [] as number[]
  }
  let p = 100
  for (let i = 0; i < n; i++) {
    const o = p
    const c = o + Math.sin(i / 7) + (i % 3) * 0.1
    d.time.push(1700000000 + i * 60)
    d.open.push(o)
    d.high.push(Math.max(o, c) + 0.5)
    d.low.push(Math.min(o, c) - 0.5)
    d.close.push(c)
    d.volume.push(100 + (i % 10))
    p = c
  }
  return d
}

// vm.ts switches on literal opcodes (V8 only builds a jump table for literals): keep them in sync
describe('opcodes', () => {
  it('vm.ts literals match opcodes.ts', () => {
    const pairs = (re: RegExp, text: string) => [...text.matchAll(re)].map((m) => [m[1], m[2]])
    const defined = new Map(pairs(/const (OP_\w+) = (\d+)/g, lang('opcodes.ts')))
    const used = pairs(/case (\d+) \/\* (OP_\w+) \*\//g, lang('vm.ts'))
    expect(used.filter(([n, name]) => defined.get(name) !== n)).toEqual([])
    expect(used.length).toBe(defined.size)
  })
})

const dir = fileURLToPath(new URL('../docs/examples/', import.meta.url))
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.ops'))
  .sort()

describe('docs/examples run', () => {
  it('finds the example files', () => {
    expect(files.length).toBeGreaterThan(0)
  })
  for (const bars of [300, 5000]) {
    const data = makeData(bars)
    for (const f of files) {
      it(f + ' on ' + bars + ' bars', () => {
        const r = execute(readFileSync(dir + f, 'utf8'), data)
        expect(
          r.series.length + r.hlines.length + r.shapes.length + r.draws.length
        ).toBeGreaterThan(0)
      })
    }
  }
})
