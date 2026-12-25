import { describe, expect, it } from 'vitest'
import {
  amount,
  count,
  f2,
  fixed,
  fmtStamp,
  fp,
  fs,
  plain,
  quotePrice,
  signed,
  volumeText
} from '../packages/tradingplus-ui/src/format/format'
import { ccyOf } from '../packages/tradingplus-ui/src/trading/format'

describe('trading format', () => {
  it('fixed and signed decimals', () => {
    expect(fixed(3.14159)).toBe('3.14')
    expect(fixed(2, 0)).toBe('2')
    expect(signed(1.5)).toBe('+1.50')
    expect(signed(-1.5)).toBe('-1.50')
    expect(signed(0)).toBe('+0.00')
  })
  it('non-finite numbers show a dash', () => {
    expect(f2(NaN)).toBe('—')
    expect(fs(Infinity)).toBe('—')
    expect(fp(NaN)).toBe('—')
    expect(f2(1.234)).toBe('1.23')
    expect(fp(12.5)).toBe('12.50%')
    expect(fs(2)).toBe('+2.00')
  })
  it('plain keeps whole numbers whole', () => {
    expect(plain(3)).toBe('3')
    expect(plain(3.5)).toBe('3.50')
  })
  it('quote price gains decimals as the price shrinks', () => {
    expect(quotePrice(150)).toBe('150.00')
    expect(quotePrice(5)).toBe('5.000')
    expect(quotePrice(0.5)).toBe('0.50000')
  })
  it('grouping and volume', () => {
    expect(amount(-1234.5)).toBe('1,234.50')
    expect(count(1234567)).toBe('1,234,567')
    expect(volumeText(999)).toBe('999')
    expect(volumeText(1500)).toBe('1.5K')
  })
  it('a stamp is UTC', () => {
    expect(fmtStamp(0)).toBe('1970-01-01 00:00')
    expect(fmtStamp(86400 + 3600 * 5 + 60 * 7)).toBe('1970-01-02 05:07')
  })
  it('the currency follows the symbol', () => {
    expect(ccyOf('RELIANCE.NS')).toBe('INR')
    expect(ccyOf('AAPL')).toBe('USD')
  })
})
