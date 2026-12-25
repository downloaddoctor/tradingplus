import { afterEach, describe, expect, it } from 'vitest'
import {
  chartTime,
  realTime,
  setTimeShiftsFromBars
} from '../packages/tradingplus-chart-engine/src/scale'

const bar = (time: number, rt?: number) =>
  ({ time, rt, open: 1, high: 2, low: 0.5, close: 1.5, volume: 1 }) as never

// real time: 100, 160 | gap | 1000, 1060 | gap | 5000; chart time closes both gaps
const gapped = [bar(100, 100), bar(160, 160), bar(220, 1000), bar(280, 1060), bar(340, 5000)]

afterEach(() => setTimeShiftsFromBars([]))

describe('time shifts: chartTime is the inverse of realTime', () => {
  it('without gaps both maps are the identity', () => {
    setTimeShiftsFromBars([bar(1), bar(2), bar(3)])
    expect(realTime(2)).toBe(2)
    expect(chartTime(2)).toBe(2)
  })
  it('every bar round-trips between chart time and wall-clock time', () => {
    setTimeShiftsFromBars(gapped as never[])
    for (const b of gapped as unknown as { time: number; rt: number }[]) {
      expect(realTime(b.time)).toBe(b.rt)
      expect(chartTime(b.rt)).toBe(b.time)
    }
  })
  it('a time between two bars after a gap keeps its offset in both directions', () => {
    setTimeShiftsFromBars(gapped as never[])
    expect(realTime(250)).toBe(1030)
    expect(chartTime(1030)).toBe(250)
  })
  it('a wall-clock time inside a closed gap is left unshifted', () => {
    setTimeShiftsFromBars(gapped as never[])
    expect(chartTime(500)).toBe(500)
  })
  it('a drawing stored in wall-clock time keeps its span when the gaps differ', () => {
    // 3m-like bars gap at a different place than 1m-like bars: the same wall-clock point maps to its own chart time
    const fine = [bar(10, 10), bar(70, 70), bar(130, 1000), bar(190, 1060)]
    setTimeShiftsFromBars(gapped as never[])
    const rt = realTime(280)
    setTimeShiftsFromBars(fine as never[])
    expect(chartTime(rt)).toBe(190)
  })
  it('appending bars to the same history rescans only the tail and stays consistent', () => {
    const base = gapped.slice(0, 4)
    setTimeShiftsFromBars(base as never[])
    const grown = [...base, bar(340, 5000)]
    setTimeShiftsFromBars(grown as never[])
    expect(realTime(340)).toBe(5000)
    expect(chartTime(5000)).toBe(340)
    expect(realTime(280)).toBe(1060)
  })
})
