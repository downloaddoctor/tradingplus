import { describe, expect, it } from 'vitest'
import { sideStats } from '../packages/tradingplus-ui/src/script/strategyStats'

const t = (pnl: number, bars: number, fee?: number) =>
  ({ pnl, entryBar: 0, exitBar: bars, fee }) as never

describe('sideStats', () => {
  it('counts wins, losses and totals', () => {
    const s = sideStats([t(10, 2), t(6, 1), t(-4, 4)])
    expect(s.n).toBe(3)
    expect(s.wins).toBe(2)
    expect(s.losses).toBe(1)
    expect(s.net).toBe(12)
    expect(s.gw).toBe(16)
    expect(s.gl).toBe(4)
    expect(s.pf).toBe(4)
    expect(s.winRate).toBeCloseTo((2 / 3) * 100)
  })
  it('averages, extremes and holding time', () => {
    const s = sideStats([t(10, 2), t(6, 1), t(-4, 4)])
    expect(s.avgWin).toBe(8)
    expect(s.avgLoss).toBe(-4)
    expect(s.ratio).toBe(2)
    expect(s.largestWin).toBe(10)
    expect(s.largestLoss).toBe(-4)
    expect(s.avgBars).toBeCloseTo(7 / 3)
    expect(s.avgBarsWin).toBe(1.5)
    expect(s.avgBarsLoss).toBe(4)
  })
  it('tracks the longest winning and losing runs', () => {
    const s = sideStats([t(1, 1), t(2, 1), t(-1, 1), t(-1, 1), t(-1, 1), t(3, 1)])
    expect(s.maxConsWins).toBe(2)
    expect(s.maxConsLosses).toBe(3)
  })
  it('sums fees', () => {
    expect(sideStats([t(1, 1, 0.5), t(-1, 1), t(2, 1, 1)]).fees).toBe(1.5)
  })
  it('an empty list gives NaN ratios and zero runs', () => {
    const s = sideStats([])
    expect(s.n).toBe(0)
    expect(s.winRate).toBeNaN()
    expect(s.pf).toBeNaN()
    expect(s.avgWin).toBeNaN()
    expect(s.maxConsWins).toBe(0)
  })
  it('all wins give an infinite profit factor', () => {
    expect(sideStats([t(1, 1), t(2, 1)]).pf).toBe(Infinity)
  })
})
