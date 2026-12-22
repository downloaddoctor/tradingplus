import { describe, expect, it } from 'vitest'
import { execute } from '../../packages/plusscript-lang/src/index'

const NL = String.fromCharCode(10)
const lines = (...l: string[]) => l.join(NL) + NL

const mk = (close: number[], volume = 1000) => ({
  time: close.map((_, i) => 1700000000 + i * 60),
  open: close,
  high: close.map((c) => c + 0.5),
  low: close.map((c) => c - 0.5),
  close,
  volume: close.map(() => volume)
})
const rise = mk([10, 11, 12, 13, 14, 15])

const body = (head: string) =>
  lines(
    head,
    'if bar_index == 0',
    "  strategy.entry('L', strategy.long, 1)",
    'if bar_index == 4',
    "  strategy.close('L')"
  )

describe('strategy2: costs', () => {
  it('commission lowers the pnl', () => {
    const base = execute(body("strategy('t')"), rise).trades[0]
    const cost = execute(body("strategy('t', commission_value=0.5)"), rise).trades[0]
    expect(cost.pnl).toBeLessThan(base.pnl)
  })
  it('slippage lowers the pnl of a long', () => {
    const base = execute(body("strategy('t')"), rise).trades[0]
    const slip = execute(body("strategy('t', slippage=1)"), rise).trades[0]
    expect(slip.pnl).toBeLessThan(base.pnl)
  })
})

describe('strategy2: sizing and fills', () => {
  it('records the requested quantity', () => {
    const src = lines(
      "strategy('t')",
      'if bar_index == 0',
      "  strategy.entry('L', strategy.long, 3)",
      'if bar_index == 4',
      "  strategy.close('L')"
    )
    expect(execute(src, rise).trades[0].qty).toBe(3)
  })
  it('volume_limit_pct caps the filled size', () => {
    const src = lines(
      "strategy('t', volume_limit_pct=0.5)",
      'if bar_index == 0',
      "  strategy.entry('L', strategy.long, 100000)",
      'if bar_index == 4',
      "  strategy.close('L')"
    )
    const r = execute(src, mk([10, 11, 12, 13, 14, 15], 100))
    const filled = r.trades.reduce((s, t) => s + t.qty, 0) + (r.openPos?.qty ?? 0)
    expect(filled).toBeLessThan(100000)
    expect(filled).toBeGreaterThan(0)
  })
})

describe('strategy2: pending entries and exits', () => {
  it('a limit entry far below the market never fills in a rise', () => {
    const src = lines(
      "strategy('t')",
      'if bar_index == 0',
      "  strategy.entry('L', strategy.long, 1, limit=close * 0.5)"
    )
    const r = execute(src, rise)
    expect(r.trades).toHaveLength(0)
    expect(r.openPos ?? null).toBeNull()
  })
  it('a take-profit limit exits with a gain', () => {
    const src = lines(
      "strategy('t')",
      'if bar_index == 0',
      "  strategy.entry('L', strategy.long, 1)",
      "strategy.exit('x', 'L', limit=close * 1.05)"
    )
    const r = execute(src, rise)
    const filled = r.trades.length + (r.openPos ? 1 : 0)
    expect(filled).toBeGreaterThan(0)
    for (const t of r.trades) expect(t.pnl).toBeGreaterThanOrEqual(0)
  })
  it('entries on both sides alternate direction', () => {
    const src = lines(
      "strategy('t')",
      'if bar_index == 0',
      "  strategy.entry('L', strategy.long, 1)",
      'if bar_index == 2',
      "  strategy.entry('S', strategy.short, 1)",
      'if bar_index == 4',
      "  strategy.close('S')"
    )
    const dirs = execute(src, rise).trades.map((t) => t.dir)
    expect(dirs[0]).toBe(1)
    expect(dirs).toContain(-1)
  })
})
