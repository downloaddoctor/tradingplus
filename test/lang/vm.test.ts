import { describe, expect, it } from 'vitest'
import { execute } from '../../packages/plusscript-lang/src/index'

const NL = String.fromCharCode(10)
const lines = (...l: string[]) => l.join(NL) + NL
const plots = (src: string) => execute(src).plots

const bars = {
  time: [1, 2, 3],
  open: [1, 1, 1],
  high: [5, 9, 7],
  low: [1, 2, 0],
  close: [10, 20, 30],
  volume: [1, 1, 1]
}

describe('vm: arithmetic and logic', () => {
  it.each([
    ['1 + 2 * 3', 7],
    ['(1 + 2) * 3', 9],
    ['10 / 4', 2.5],
    ['7 % 3', 1],
    ['-4', -4],
    ['3 > 2', 1],
    ['2 > 3', 0],
    ['1 == 1', 1],
    ['1 != 1', 0],
    ['1 > 2 ? 10 : 20', 20],
    ['max(abs(-3), pow(2, 3))', 8]
  ])('plot(%s) gives %d', (expr, want) => {
    expect(plots('plot(' + expr + ')')).toEqual([want])
  })
})

describe('vm: variables and control flow', () => {
  it('applies compound assignment', () => {
    expect(plots(lines('var x = 1', 'x += 2', 'x *= 4', 'plot(x)'))).toEqual([12])
  })
  it('accumulates in a for loop', () => {
    expect(plots(lines('var s = 0', 'for i = 1 to 5 {', '  s = s + i', '  plot(s)', '}'))).toEqual([
      1, 3, 6, 10, 15
    ])
  })
  it('runs while with continue and break', () => {
    const src = lines(
      'var n = 0',
      'var evens = 0',
      'while n < 10 {',
      '  n = n + 1',
      '  if n % 2 == 1 { continue }',
      '  if n > 8 { break }',
      '  evens = evens + 1',
      '}',
      'plot(evens)'
    )
    expect(plots(src)).toEqual([4])
  })
  it('takes the else branch', () => {
    expect(plots(lines('if 1 > 2 { plot(1) } else { plot(2) }'))).toEqual([2])
  })
  it('calls user functions, including recursion', () => {
    const src = lines(
      'fn fact(n) {',
      '  if n <= 1 { return 1 }',
      '  return n * fact(n - 1)',
      '}',
      'plot(fact(5))'
    )
    expect(plots(src)).toEqual([120])
  })
})

describe('vm: bar mode series', () => {
  it('reads candle fields through the accessors', () => {
    const src = lines('for i = 0 to bars() - 1', '  plot(close(i))')
    expect(execute(src, bars).plots).toEqual([10, 20, 30])
  })
  it('plots a series with one value per bar', () => {
    expect(execute('plot(close)', bars).series[0].values).toEqual([10, 20, 30])
  })
  it('reads history with an index', () => {
    expect(execute('plot(close[1])', bars).series[0].values).toEqual([NaN, 10, 20])
  })
  it('computes ta.sma with na before the window fills', () => {
    expect(execute('plot(ta.sma(close, 2))', bars).series[0].values).toEqual([NaN, 15, 25])
  })
  it('computes ta.highest', () => {
    expect(execute('plot(ta.highest(high, 3))', bars).series[0].values).toEqual([NaN, NaN, 9])
  })
})

describe('vm: errors', () => {
  it('rejects an undefined variable at run time of execute', () => {
    expect(() => execute('plot(zzz)')).toThrow('Undefined variable "zzz"')
  })
})
