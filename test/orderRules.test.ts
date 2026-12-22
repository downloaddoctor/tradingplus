import { describe, expect, it } from 'vitest'
import { estimateCharges, ruleError } from '../packages/tradingplus-ui/src/trading/orderRules'

const rules = { tick: 0.05, lot: 5, maxQty: 100, minPrice: 1, maxPrice: 500 }

describe('ruleError', () => {
  it('accepts a valid order, with or without a price', () => {
    expect(ruleError(rules, 10, 100)).toBeNull()
    expect(ruleError(rules, 10)).toBeNull()
  })
  it('names the first broken rule', () => {
    expect(ruleError(rules, 3, 100)).toBe('Minimum quantity is 5')
    expect(ruleError(rules, 12, 100)).toBe('Quantity must be a multiple of 5')
    expect(ruleError(rules, 105, 100)).toBe('Maximum quantity is 100')
    expect(ruleError(rules, 10, 0.5)).toBe('Minimum price is 1')
    expect(ruleError(rules, 10, 600)).toBe('Maximum price is 500')
  })
  it('a market order skips the price limits', () => {
    expect(ruleError(rules, 10, undefined)).toBeNull()
  })
})

describe('estimateCharges', () => {
  it('is zero for an empty or invalid value', () => {
    expect(estimateCharges('intraday', 'BUY', 0, 20)).toBe(0)
    expect(estimateCharges('intraday', 'BUY', -5, 20)).toBe(0)
    expect(estimateCharges('intraday', 'BUY', NaN, 20)).toBe(0)
  })
  it('an intraday buy pays brokerage, exchange, stamp, sebi and gst', () => {
    expect(estimateCharges('intraday', 'BUY', 100000, 20)).toBeCloseTo(30.32, 2)
  })
  it('intraday brokerage is capped by its percentage of the value', () => {
    const capped = estimateCharges('intraday', 'BUY', 1000, 20)
    const flat = estimateCharges('delivery', 'BUY', 1000, 20)
    expect(capped).toBeLessThan(flat)
  })
  it('a delivery sell pays the depository fee that a buy does not', () => {
    expect(estimateCharges('delivery', 'BUY', 10000, 0)).toBeCloseTo(11.87, 2)
    expect(estimateCharges('delivery', 'SELL', 10000, 0)).toBeCloseTo(33.97, 2)
  })
  it('rounds to two decimals', () => {
    const c = estimateCharges('option', 'SELL', 12345.67, 20)
    expect(Math.round(c * 100) / 100).toBe(c)
  })
})
