import type { Expr } from './ast'
import type { CallExpr, CompileExpr, Emit } from './compilerTypes'

// strategy() and strategy.* calls. Returns false when the call is something else.
export function compileStrategy(e: CallExpr, emit: Emit, compileExpr: CompileExpr): boolean {
  if (e.callee === 'strategy') {
    // strategy('t', commission_value=<percent per side>, slippage=<price units>,
    // volume_limit_pct=<max % of a bar's volume one entry fills per bar>)
    // Each setting is registered as an input (group 'Strategy'), so it appears in the
    // indicator's settings dialog; the strategy() argument is its default.
    const strat = (
      name: string,
      expr: Expr | undefined,
      def: number,
      min: string,
      max: string,
      step: string,
      tip: string
    ) => {
      if (expr) compileExpr(expr)
      else emit('PUSH', def)
      emit(
        'INPUT',
        ['float', name, '', 'Strategy', '', name, '', tip, min, max, step, ''].join('|')
      )
    }
    const dqt = e.named?.default_qty_type
    const pctSize = dqt && dqt.kind === 'ident' && /percent_of_equity/.test(dqt.name)
    strat(
      'Initial capital',
      e.named?.initial_capital,
      10000,
      '0',
      '',
      '100',
      'Starting account balance'
    )
    strat(
      'Order size % of equity',
      pctSize ? e.named?.default_qty_value : undefined,
      0,
      '0',
      '100',
      '1',
      'Percent of equity invested per entry; 0 = use the quantity written in strategy.entry'
    )
    strat(
      'Max % of bar volume',
      e.named?.volume_limit_pct,
      0,
      '0',
      '100',
      '1',
      'Max share of a bar volume one entry may fill; 0 = unlimited'
    )
    strat(
      'Commission % per side',
      e.named?.commission_value ?? e.named?.commission_percent,
      0,
      '0',
      '',
      '0.01',
      'Fee charged on each entry and exit'
    )
    strat(
      'Slippage',
      e.named?.slippage,
      0,
      '0',
      '',
      '0.01',
      'Worse fill in price units on every entry and exit'
    )
    emit('STRAT', 'config')
    emit('PUSH', 0)
    return true
  }
  {
    const sm = /^strategy\.(entry|close|close_all|exit)$/.exec(e.callee)
    if (sm && sm[1] === 'exit') {
      // strategy.exit(id, from_entry, stop=, limit=) — stop/limit are absolute prices
      const from = e.args[1] ?? e.named?.from_entry
      const stop = e.named?.stop
      const limit = e.named?.limit
      if (from) compileExpr(from)
      else emit('PUSH', '')
      if (stop) compileExpr(stop)
      else emit('PUSH', NaN)
      if (limit) compileExpr(limit)
      else emit('PUSH', NaN)
      emit('STRAT', 'exit')
      emit('PUSH', 0)
      return true
    }
    if (sm) {
      const kind = sm[1]
      const id = e.args[0] ?? e.named?.id
      if (kind === 'close_all') emit('PUSH', '')
      else if (id) compileExpr(id)
      else throw new Error(`${e.callee}() needs an id`)
      const dir = kind === 'entry' ? (e.args[1] ?? e.named?.direction) : undefined
      const qty = kind === 'entry' ? (e.args[2] ?? e.named?.qty) : undefined
      if (dir) compileExpr(dir)
      else emit('PUSH', 1)
      if (qty) compileExpr(qty)
      else emit('PUSH', 1)
      const lim = kind === 'entry' ? (e.args[3] ?? e.named?.limit) : undefined
      const stp = kind === 'entry' ? (e.args[4] ?? e.named?.stop) : undefined
      if (lim || stp) {
        if (lim) compileExpr(lim)
        else emit('PUSH', NaN)
        if (stp) compileExpr(stp)
        else emit('PUSH', NaN)
        emit('STRAT', 'entryx')
      } else emit('STRAT', kind)
      emit('PUSH', 0)
      return true
    }
  }
  return false
}
