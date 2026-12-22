import { describe, expect, it } from 'vitest'
import {
  emptyPaper,
  fill,
  levelError,
  restingType,
  tick
} from '../packages/tradingplus-ui/src/trading/paperEngine'

describe('paperEngine: stops and targets', () => {
  it('a long closes at its stop and realizes the loss', () => {
    let s = fill(emptyPaper(), 'a', 'BUY', 10, 100, 95, 110)
    expect(tick(s, 'a', 100)).toBe(s)
    s = tick(s, 'a', 94)
    expect(s.positions.a).toBeUndefined()
    expect(s.realized).toBe(-60)
  })
  it('a short closes at its target and realizes the gain', () => {
    let s = fill(emptyPaper(), 'a', 'SELL', 5, 100, 105, 90)
    s = tick(s, 'a', 89)
    expect(s.realized).toBe(55)
  })
})

describe('paperEngine: fills', () => {
  it('a sell larger than the long flips the position', () => {
    const s = fill(fill(emptyPaper(), 'a', 'BUY', 10, 100), 'a', 'SELL', 15, 110)
    expect(s.positions.a.qty).toBe(-5)
    expect(s.positions.a.avg).toBe(110)
    expect(s.realized).toBe(100)
  })
  it('a resting limit order fills only when the price reaches it', () => {
    const s = {
      ...emptyPaper(),
      orders: [
        { id: '1', sym: 'a', side: 'BUY' as const, type: 'LIMIT' as const, qty: 1, price: 90 }
      ]
    }
    expect(tick(s, 'a', 91)).toBe(s)
    expect(tick(s, 'a', 89).positions.a.avg).toBe(89)
  })
})

describe('paperEngine: level checks', () => {
  it('rejects a stop above a buy and a target below a sell', () => {
    expect(levelError('BUY', 100, 101)).toBeTruthy()
    expect(levelError('SELL', 100, undefined, 101)).toBeTruthy()
    expect(levelError('BUY', 100, 99, 101)).toBeNull()
  })
  it('picks LIMIT or STOP by side and price', () => {
    expect(restingType('BUY', 90, 100)).toBe('LIMIT')
    expect(restingType('BUY', 110, 100)).toBe('STOP')
    expect(restingType('SELL', 110, 100)).toBe('LIMIT')
    expect(restingType('SELL', 90, 100)).toBe('STOP')
  })
})
