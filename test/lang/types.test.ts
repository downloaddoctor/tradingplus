import { describe, expect, it } from 'vitest'
import { execute } from '../../packages/plusscript-lang/src/index'

const NL = String.fromCharCode(10)
const lines = (...l: string[]) => l.join(NL) + NL

describe('types: objects and short-circuit', () => {
  it('and short-circuits on na', () => {
    const src = lines(
      'type Flag',
      '    bool on = true',
      'Flag f = na',
      'a = not na(f) and f.on',
      'b = na(f) or f.on',
      'plot(float(a ? 1 : 0) + float(b ? 1 : 0))'
    )
    expect(execute(src).plots).toEqual([1])
  })
  it('creates an object with defaults and reads a field', () => {
    const src = lines(
      'type P',
      '    int x = 3',
      '    float y = 1.5',
      'p = P.new()',
      'plot(p.x)',
      'plot(p.y)'
    )
    expect(execute(src).plots).toEqual([3, 1.5])
  })
  it('creates an object with positional arguments and mutates a field', () => {
    const src = lines(
      'type P',
      '    int x',
      '    int y',
      'p = P.new(1, 2)',
      'p.x := 10',
      'plot(p.x + p.y)'
    )
    expect(execute(src).plots).toEqual([12])
  })
  it('enums expose their members', () => {
    const src = lines('enum Mode', '    fast', '    slow', 'plot(Mode.fast == Mode.slow ? 1 : 0)')
    expect(execute(src).plots).toEqual([0])
  })
  it('reads syminfo from the run options', () => {
    const d = {
      time: [1, 2],
      open: [1, 1],
      high: [2, 2],
      low: [0, 0],
      close: [1, 1],
      volume: [1, 1]
    }
    const r = execute('plot(syminfo.mintick)', d, { syminfo: { mintick: 0.25 } })
    expect(r.series[0].values).toEqual([0.25, 0.25])
  })
})
