import { describe, expect, it } from 'vitest'
import { computeMetrics } from '../packages/tradingplus-backtester/src/metrics'

const trade = (pnl: number, exitBar: number, fee?: number) =>
  ({ pnl, exitBar, entryBar: exitBar - 1, entryPrice: 100, qty: 1, fee }) as never

describe('computeMetrics', () => {
  it('scores an empty list without dividing by zero', () => {
    const m = computeMetrics([])
    expect(m.trades).toBe(0)
    expect(m.netPnl).toBe(0)
    expect(m.winRate).toBe(0)
    expect(m.profitFactor).toBeNull()
    expect(m.sharpe).toBeNull()
    expect(m.sortino).toBeNull()
    expect(m.equity).toEqual([0])
  })
  it('orders by exit bar and builds the equity and drawdown curves', () => {
    const m = computeMetrics([trade(10, 2), trade(-5, 1), trade(20, 3)])
    expect(m.equity).toEqual([0, -5, 5, 25])
    expect(m.drawdown.map((d) => d + 0)).toEqual([0, -5, 0, 0])
    expect(m.maxDrawdown).toBe(5)
    expect(m.netPnl).toBe(25)
    expect(m.avgTrade).toBeCloseTo(25 / 3)
  })
  it('computes win rate, profit factor and fees', () => {
    const m = computeMetrics([trade(10, 2, 1), trade(-5, 1), trade(20, 3, 2)])
    expect(m.winRate).toBeCloseTo((2 / 3) * 100)
    expect(m.profitFactor).toBe(6)
    expect(m.fees).toBe(3)
  })
  it('has no profit factor without a losing trade', () => {
    expect(computeMetrics([trade(5, 1), trade(7, 2)]).profitFactor).toBeNull()
  })
  it('gives a sharpe only when returns vary, and a sortino only with losses', () => {
    expect(computeMetrics([trade(5, 1), trade(5, 2)]).sharpe).toBeNull()
    const m = computeMetrics([trade(5, 1), trade(-3, 2), trade(8, 3)])
    expect(m.sharpe).not.toBeNull()
    expect(m.sortino).not.toBeNull()
    expect(computeMetrics([trade(5, 1), trade(8, 2)]).sortino).toBeNull()
  })
})
