import { describe, expect, it } from 'vitest'
import { execute } from '../../packages/plusscript-lang/src/index'

const NL = String.fromCharCode(10)
const lines = (...l: string[]) => l.join(NL) + NL

const mk = (close: number[]) => ({
  time: close.map((_, i) => 1700000000 + i * 60),
  open: close,
  high: close.map((c) => c + 0.5),
  low: close.map((c) => c - 0.5),
  close,
  volume: close.map(() => 1)
})

const header = "strategy('t', overlay=true)"

describe('strategy: orders', () => {
  it('opens a long and leaves it open without an exit', () => {
    const r = execute(
      lines(header, 'if bar_index == 1', "  strategy.entry('L', strategy.long, 1)"),
      mk([10, 11, 12, 13])
    )
    expect(r.trades).toHaveLength(0)
    expect(r.openPos).toMatchObject({ id: 'L', dir: 1, qty: 1 })
  })
  it('records a closed trade with pnl when an opposite entry flips the position', () => {
    const src = lines(
      header,
      'if bar_index == 0',
      "  strategy.entry('L', strategy.long, 1)",
      'if bar_index == 2',
      "  strategy.entry('S', strategy.short, 1)"
    )
    const r = execute(src, mk([10, 11, 12, 13, 14]))
    expect(r.trades.length).toBeGreaterThanOrEqual(1)
    const t = r.trades[0]
    expect(t.id).toBe('L')
    expect(t.dir).toBe(1)
    expect(t.pnl).toBeCloseTo((t.exitPrice - t.entryPrice) * t.qty, 9)
    expect(t.exitBar).toBeGreaterThan(t.entryBar)
  })
  it('closes a position with strategy.close', () => {
    const src = lines(
      header,
      'if bar_index == 0',
      "  strategy.entry('L', strategy.long, 1)",
      'if bar_index == 2',
      "  strategy.close('L')"
    )
    const r = execute(src, mk([10, 11, 12, 13, 14]))
    expect(r.trades).toHaveLength(1)
    expect(r.trades[0].pnl).toBeGreaterThan(0)
    expect(r.openPos ?? null).toBeNull()
  })
  it('exits at a stop level', () => {
    const src = lines(
      header,
      'if bar_index == 0',
      "  strategy.entry('L', strategy.long, 1)",
      "strategy.exit('x', 'L', stop=close * 0.99)"
    )
    const r = execute(src, mk([100, 100, 95, 95, 95]))
    expect(r.trades).toHaveLength(1)
    expect(r.trades[0].pnl).toBeLessThan(0)
  })
  it('profits on a short in a falling market', () => {
    const src = lines(
      header,
      'if bar_index == 0',
      "  strategy.entry('S', strategy.short, 1)",
      'if bar_index == 3',
      "  strategy.close('S')"
    )
    const r = execute(src, mk([20, 19, 18, 17, 16]))
    expect(r.trades[0].dir).toBe(-1)
    expect(r.trades[0].pnl).toBeGreaterThan(0)
  })
})

describe('strategy: result shape', () => {
  it('returns empty trades for a script with no orders', () => {
    const r = execute(lines(header, 'plot(close)'), mk([1, 2, 3]))
    expect(r.trades).toEqual([])
  })
  it('keeps plots alongside trades', () => {
    const r = execute(lines(header, 'plot(close)'), mk([1, 2, 3]))
    expect(r.series[0].values).toEqual([1, 2, 3])
  })
})
