import { describe, expect, it } from 'vitest'
import { toSeriesData } from '../packages/tradingplus-ui/src/bars/seriesData'

const bar = (time: number, close: number, extra: object = {}) => ({
  time,
  open: close - 1,
  high: close + 1,
  low: close - 2,
  close,
  ...extra
})

describe('toSeriesData', () => {
  const bars = [bar(10, 5), bar(20, 6, { rt: 25, volume: 7 }), bar(30, 7)]

  it('builds typed columns in wall-clock time with volume defaulting to 0', () => {
    const s = toSeriesData(bars)
    expect(s.time).toBeInstanceOf(Float64Array)
    expect(Array.from(s.time)).toEqual([10, 25, 30])
    expect(Array.from(s.close)).toEqual([5, 6, 7])
    expect(Array.from(s.volume)).toEqual([0, 7, 0])
  })

  it('slices a range without touching the input', () => {
    const s = toSeriesData(bars, 1, 3)
    expect(Array.from(s.time)).toEqual([25, 30])
    expect(toSeriesData(bars, 2).close.length).toBe(1)
    expect(toSeriesData(bars, 5).close.length).toBe(0)
    expect(toSeriesData([]).time.length).toBe(0)
  })
})
