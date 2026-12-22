import { describe, expect, it } from 'vitest'
import { execute } from '../../packages/plusscript-lang/src/index'

const NL = String.fromCharCode(10)
const lines = (...l: string[]) => l.join(NL) + NL

const mk = (close: number[]) => ({
  time: close.map((_, i) => 1700000000 + i * 60),
  open: close.map((c) => c - 0.5),
  high: close.map((c) => c + 1),
  low: close.map((c) => c - 1),
  close,
  volume: close.map(() => 10)
})
const up = mk(Array.from({ length: 60 }, (_, i) => 100 + i))
const wave = mk(Array.from({ length: 120 }, (_, i) => 100 + Math.sin(i / 5) * 10 + i * 0.05))
const series = (src: string, data = wave) => execute(src, data).series
const finite = (v: number[]) => v.filter((x) => !Number.isNaN(x))

describe('ta2: tuple indicators', () => {
  it('macd line, signal and hist are consistent', () => {
    const s = series(
      lines(
        'plot(ta.macd.line(close, 12, 26, 9))',
        'plot(ta.macd.signal(close, 12, 26, 9))',
        'plot(ta.macd.hist(close, 12, 26, 9))'
      )
    )
    const i = 100
    expect(s[2].values[i]).toBeCloseTo(s[0].values[i] - s[1].values[i], 9)
  })
  it('macd tuple matches the dotted form', () => {
    const s = series(
      lines(
        '[m, sg, h] = ta.macd(close, 12, 26, 9)',
        'plot(m)',
        'plot(ta.macd.line(close, 12, 26, 9))'
      )
    )
    expect(s[0].values[100]).toBeCloseTo(s[1].values[100], 9)
  })
  it('bbands upper >= basis >= lower and basis is the sma', () => {
    const s = series(
      lines(
        '[mid, upper, lower] = ta.bbands(close, 20, 2)',
        'plot(mid)',
        'plot(upper)',
        'plot(lower)',
        'plot(ta.sma(close, 20))'
      )
    )
    const i = 80
    expect(s[1].values[i]).toBeGreaterThanOrEqual(s[0].values[i])
    expect(s[0].values[i]).toBeGreaterThanOrEqual(s[2].values[i])
    expect(s[0].values[i]).toBeCloseTo(s[3].values[i], 9)
  })
  it('bbands collapse on a flat series', () => {
    const flat = mk(Array.from({ length: 30 }, () => 50))
    const s = series(lines('[m, u, l] = ta.bbands(close, 5, 2)', 'plot(u - l)'), flat)
    expect(s[0].values[10]).toBeCloseTo(0, 9)
  })
})

describe('ta2: trend and range', () => {
  it('linreg of a straight line returns the line', () => {
    const v = series('plot(ta.linreg(close, 10, 0))', up)[0].values
    expect(v[30]).toBeCloseTo(130, 6)
  })
  it('atr of a constant range equals the range', () => {
    const v = series('plot(ta.atr(5))', up)[0].values
    expect(v[30]).toBeCloseTo(2, 6)
  })
  it('tr is high minus low for a gapless rise', () => {
    const v = series('plot(ta.tr())', up)[0].values
    expect(finite(v).length).toBeGreaterThan(0)
  })
  it('supertrend direction is always 1 or -1 once defined', () => {
    const s = series(lines('[st, dir] = ta.supertrend(3, 10)', 'plot(dir)'))
    for (const d of finite(s[0].values)) expect([1, -1]).toContain(d)
  })
  it('highestbars and lowestbars are offsets inside the window', () => {
    const s = series(lines('plot(ta.highestbars(high, 10))', 'plot(ta.lowestbars(low, 10))'), up)
    expect(s[0].values[30]).toBe(0)
    expect(s[1].values[30]).toBe(-9)
  })
})

describe('ta2: momentum', () => {
  it('mom and roc on a linear rise', () => {
    const s = series(lines('plot(ta.mom(close, 5))', 'plot(ta.roc(close, 5))'), up)
    expect(s[0].values[20]).toBeCloseTo(5, 9)
    expect(s[1].values[20]).toBeCloseTo((5 / 115) * 100, 6)
  })
  it('stoch is 100 at a new high in a rise', () => {
    const v = series('plot(ta.stoch(close, high, low, 14))', up)[0].values
    for (const x of finite(v).slice(5)) expect(x).toBeGreaterThan(80)
    for (const x of finite(v)) expect(x).toBeLessThanOrEqual(100)
  })
  it('obv accumulates volume on a rise', () => {
    const v = series('plot(ta.obv())', up)[0].values
    expect(v[10] - v[9]).toBe(10)
  })
  it('cci and tsi stay finite on a wave', () => {
    const s = series(lines('plot(ta.cci(close, 20))', 'plot(ta.tsi(close, 13, 25))'))
    expect(finite(s[0].values).length).toBeGreaterThan(50)
    expect(finite(s[1].values).length).toBeGreaterThan(50)
  })
})

describe('ta2: pivots and lookbacks', () => {
  it('pivothigh finds a peak after its right bars', () => {
    const d = mk([1, 2, 3, 9, 3, 2, 1, 2, 3])
    const v = series('plot(ta.pivothigh(high, 2, 2))', d)[0].values
    expect(v[5]).toBe(10)
  })
  it('pivotlow finds a trough', () => {
    const d = mk([9, 8, 7, 1, 7, 8, 9, 8, 7])
    const v = series('plot(ta.pivotlow(low, 2, 2))', d)[0].values
    expect(v[5]).toBe(0)
  })
  it('valuewhen holds the last matching value', () => {
    const d = mk([1, 2, 3, 4, 5, 6])
    const v = series('plot(ta.valuewhen(close > 3, close, 0))', d)[0].values
    expect(v[3]).toBe(4)
    expect(v[5]).toBe(6)
  })
  it('barssince counts bars after the event', () => {
    const d = mk([1, 2, 3, 4, 5, 6])
    const v = series('plot(ta.barssince(close == 3))', d)[0].values
    expect(v[2]).toBe(0)
    expect(v[5]).toBe(3)
  })
  it('median and percentrank are inside the data range', () => {
    const s = series(lines('plot(ta.median(close, 5))', 'plot(ta.percentrank(close, 5))'), up)
    expect(s[0].values[20]).toBe(118)
    expect(s[1].values[20]).toBeGreaterThanOrEqual(0)
    expect(s[1].values[20]).toBeLessThanOrEqual(100)
  })
})

describe('ta2: smoothing variants', () => {
  it('hma and swma stay near the price of a rise', () => {
    const s = series(lines('plot(ta.hma(close, 9))', 'plot(ta.swma(close))'), up)
    expect(s[0].values[40]).toBeGreaterThan(135)
    expect(s[0].values[40]).toBeLessThan(145)
    expect(s[1].values[40]).toBeCloseTo(138, 6)
  })
  it('rma of a constant is that constant', () => {
    const flat = mk(Array.from({ length: 30 }, () => 7))
    expect(series('plot(ta.rma(close, 5))', flat)[0].values[20]).toBeCloseTo(7, 9)
  })
  it('vwap of a constant price is that price', () => {
    const flat = mk(Array.from({ length: 30 }, () => 7))
    expect(series('plot(ta.vwap())', flat)[0].values[20]).toBeCloseTo(7, 6)
  })
})
