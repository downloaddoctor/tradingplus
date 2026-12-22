import { afterAll, describe, expect, it } from 'vitest'
import { columnsFor, disposeColumns } from '../packages/tradingplus-ui/src/bars/barColumns'

const bar = (i: number, close = i) => ({
  time: 60 * i,
  open: i,
  high: i + 1,
  low: i - 1,
  close,
  volume: 1
})

// the shared columns must match the bars after every kind of update
const closes = (bars: ReturnType<typeof bar>[]) =>
  Array.from(columnsFor('t', bars).close.subarray(0, bars.length))

describe('columnsFor', () => {
  afterAll(() => disposeColumns('t'))

  it('builds the first time', () => {
    const bars = [bar(1), bar(2), bar(3)]
    expect(closes(bars)).toEqual([1, 2, 3])
  })
  it('follows a tick on the forming bar', () => {
    expect(closes([bar(1), bar(2), bar(3, 3.5)])).toEqual([1, 2, 3.5])
  })
  it('follows an append that also finalizes the previous bar', () => {
    expect(closes([bar(1), bar(2), bar(3, 9), bar(4)])).toEqual([1, 2, 9, 4])
  })
  it('follows a shrink (replay step back)', () => {
    expect(closes([bar(1), bar(2)])).toEqual([1, 2])
  })
  it('follows prepended history', () => {
    expect(closes([bar(0), bar(1), bar(2)])).toEqual([0, 1, 2])
  })
})
