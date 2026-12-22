import { describe, expect, it } from 'vitest'
import { buildReport } from '../packages/tradingplus-ui/src/script/strategyStats'
import type { TradeUi } from '../packages/tradingplus-ui/src/state/store'

const trade = (o: Partial<TradeUi>): TradeUi =>
  ({
    id: 'x',
    dir: 1,
    qty: 1,
    entryBar: 0,
    entryPrice: 100,
    exitBar: 1,
    exitPrice: 100,
    pnl: 0,
    ...o
  }) as TradeUi

const bars = [100, 101, 110, 108, 104, 107, 112, 115].map((close) => ({ close }))

describe('buildReport', () => {
  const trades = [
    trade({ id: 'c', exitBar: 6, pnl: 6 }),
    trade({ id: 'a', exitBar: 2, pnl: 10 }),
    trade({ id: 'b', dir: -1, exitBar: 4, pnl: -4 })
  ]
  const r = buildReport(trades, bars, 1000)

  it('orders trades by exit bar and builds the equity curve', () => {
    expect(r.sorted.map((t) => t.id)).toEqual(['a', 'b', 'c'])
    expect(r.equity).toEqual([0, 10, 6, 12])
  })

  it('tracks the drawdown below the equity peak', () => {
    expect(r.dd).toEqual([0, 0, -4, 0])
    expect(r.maxDd).toBe(4)
    expect(r.maxDdPct).toBeCloseTo((4 / 1010) * 100)
  })

  it('splits the sides', () => {
    expect(r.all.n).toBe(3)
    expect(r.long.n).toBe(2)
    expect(r.short.n).toBe(1)
  })

  it('computes buy and hold at every trade exit', () => {
    expect(r.hold).toHaveLength(r.equity.length)
    expect(r.hold[1]).toBeCloseTo(100)
    expect(r.buyHold).toBeCloseTo(150)
  })

  it('puts every trade in a distribution bucket', () => {
    expect(r.buckets.reduce((a, b) => a + b.n, 0)).toBe(3)
    expect(r.buckets[0].lo).toBe(-4)
    expect(r.buckets[r.buckets.length - 1].hi).toBe(10)
  })

  it('handles no trades', () => {
    const e = buildReport([], bars, 1000)
    expect(e.all.n).toBe(0)
    expect(e.equity).toEqual([0])
    expect(e.hold).toEqual([])
    expect(e.buckets).toEqual([])
  })

  it('uses one bucket when every trade has the same P&L', () => {
    const e = buildReport([trade({ pnl: 5 }), trade({ pnl: 5, exitBar: 2 })], bars, 1000)
    expect(e.buckets).toEqual([{ lo: 5, hi: 5, n: 2 }])
  })
})
