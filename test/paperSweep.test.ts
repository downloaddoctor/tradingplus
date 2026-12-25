import { describe, expect, it } from 'vitest'
import { emptyPaper, fill, sweepBar } from '../packages/tradingplus-ui/src/trading/paperEngine'
import type { PaperState } from '../packages/tradingplus-ui/src/trading/paperEngine'

const withOrder = (side: 'BUY' | 'SELL', type: 'LIMIT' | 'STOP', price: number): PaperState => ({
  ...emptyPaper(),
  orders: [{ id: 'o1', sym: 'a', side, type, qty: 10, price }]
})

describe('paperEngine: sweepBar (candles the app did not see)', () => {
  it('a buy limit touched inside a candle fills at its own price', () => {
    const s = sweepBar(withOrder('BUY', 'LIMIT', 100), 'a', 99, 105)
    expect(s.orders).toHaveLength(0)
    expect(s.positions.a.qty).toBe(10)
    expect(s.positions.a.avg).toBe(100)
  })
  it('a candle that never reaches the order changes nothing', () => {
    const s = withOrder('BUY', 'LIMIT', 100)
    expect(sweepBar(s, 'a', 101, 105)).toBe(s)
  })
  it('a sell limit fills when the high reaches it', () => {
    const s = sweepBar(withOrder('SELL', 'LIMIT', 110), 'a', 100, 111)
    expect(s.positions.a.qty).toBe(-10)
    expect(s.positions.a.avg).toBe(110)
  })
  it('a sell stop fills when the low reaches it', () => {
    const s = sweepBar(withOrder('SELL', 'STOP', 95), 'a', 94, 100)
    expect(s.positions.a.qty).toBe(-10)
  })
  it('other symbols are left alone', () => {
    const s = withOrder('BUY', 'LIMIT', 100)
    expect(sweepBar(s, 'b', 1, 1000)).toBe(s)
  })
  it('a long hits its stop at the stop price, and the stop wins when the candle holds both levels', () => {
    const open = fill(emptyPaper(), 'a', 'BUY', 10, 100, 95, 110)
    const s = sweepBar(open, 'a', 94, 111)
    expect(s.positions.a).toBeUndefined()
    expect(s.realized).toBe(-50)
  })
  it('a long takes its target at the target price', () => {
    const open = fill(emptyPaper(), 'a', 'BUY', 10, 100, 95, 110)
    const s = sweepBar(open, 'a', 99, 112)
    expect(s.realized).toBe(100)
  })
  it('a short hits its stop above and its target below', () => {
    const open = fill(emptyPaper(), 'a', 'SELL', 10, 100, 105, 90)
    expect(sweepBar(open, 'a', 99, 106).realized).toBe(-50)
    expect(sweepBar(open, 'a', 89, 101).realized).toBe(100)
  })
})
