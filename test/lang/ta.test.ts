import { describe, expect, it } from 'vitest'
import { execute } from '../../packages/plusscript-lang/src/index'

const NL = String.fromCharCode(10)
const lines = (...l: string[]) => l.join(NL) + NL

const mk = (close: number[]) => ({
  time: close.map((_, i) => 1700000000 + i * 60),
  open: close,
  high: close.map((c) => c + 1),
  low: close.map((c) => c - 1),
  close,
  volume: close.map(() => 1)
})
const C = mk([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
const vals = (src: string, data = C) => execute(src, data).series[0].values
const near = (got: number[], want: number[]) => {
  expect(got).toHaveLength(want.length)
  want.forEach((w, i) => {
    if (Number.isNaN(w)) expect(got[i]).toBeNaN()
    else expect(got[i]).toBeCloseTo(w, 9)
  })
}
const N = NaN

describe('ta: moving averages', () => {
  it('sma', () => near(vals('plot(ta.sma(close, 3))'), [N, N, 2, 3, 4, 5, 6, 7, 8, 9]))
  it('ema seeds with the sma then smooths', () => {
    const a = 2 / 4
    const e3 = 2
    const e4 = 4 * a + e3 * (1 - a)
    const got = vals('plot(ta.ema(close, 3))')
    expect(got[1]).toBeNaN()
    expect(got[2]).toBeCloseTo(2, 9)
    expect(got[3]).toBeCloseTo(e4, 9)
  })
  it('sum', () => near(vals('plot(ta.sum(close, 3))'), [N, N, 6, 9, 12, 15, 18, 21, 24, 27]))
  it('wma weights recent bars more', () => {
    expect(vals('plot(ta.wma(close, 3))')[2]).toBeCloseTo((1 + 4 + 9) / 6, 9)
  })
})

describe('ta: windows and changes', () => {
  it('highest', () => near(vals('plot(ta.highest(close, 3))').slice(0, 4), [N, N, 3, 4]))
  it('lowest', () => near(vals('plot(ta.lowest(close, 3))').slice(0, 4), [N, N, 1, 2]))
  it('change', () => near(vals('plot(ta.change(close))').slice(0, 3), [N, 1, 1]))
  it('cum', () => near(vals('plot(ta.cum(close))').slice(0, 4), [1, 3, 6, 10]))
  it('stdev of a flat window is zero', () => {
    const flat = mk([5, 5, 5, 5])
    near(vals('plot(ta.stdev(close, 3))', flat), [N, N, 0, 0])
  })
  it('stdev of 1,2,3 is sqrt(2/3)', () => {
    expect(vals('plot(ta.stdev(close, 3))')[2]).toBeCloseTo(Math.sqrt(2 / 3), 9)
  })
  it('rejects a length below 1', () => {
    expect(() => execute('plot(ta.sma(close, 0))', C)).toThrow('length must be >= 1')
  })
})

describe('ta: oscillators', () => {
  it('rsi of a rising series is 100', () => {
    const got = vals('plot(ta.rsi(close, 3))')
    expect(got[3]).toBeCloseTo(100, 9)
    expect(got[9]).toBeCloseTo(100, 9)
  })
  it('rsi stays within 0 and 100', () => {
    const zig = mk([1, 3, 2, 4, 3, 5, 4, 6, 5, 7])
    for (const v of vals('plot(ta.rsi(close, 3))', zig)) {
      if (!Number.isNaN(v)) {
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(100)
      }
    }
  })
})

describe('ta: crosses', () => {
  it('crossover fires once when the series passes a level', () => {
    const got = vals('plot(ta.crossover(close, 3.5) ? 1 : 0)')
    expect(got.slice(0, 5)).toEqual([0, 0, 0, 1, 0])
  })
  it('crossunder fires once when the series falls through', () => {
    const down = mk([5, 4, 3, 2, 1])
    const got = vals('plot(ta.crossunder(close, 3.5) ? 1 : 0)', down)
    expect(got).toEqual([0, 0, 1, 0, 0])
  })
})

describe('ta: bar mode helpers', () => {
  it('keeps one history per call site', () => {
    const r = execute(lines('plot(ta.sma(close, 2))', 'plot(ta.sma(close, 3))'), C)
    expect(r.series).toHaveLength(2)
    expect(r.series[0].values[1]).toBeCloseTo(1.5, 9)
    expect(r.series[1].values[1]).toBeNaN()
  })
})
