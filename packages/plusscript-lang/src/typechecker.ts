import { Expr, Program, Stmt } from './ast'
import { BARSTATE_NAMES, SERIES_NAMES } from './compiler'

export function check(program: Program): void {
  const vars = new Set<string>()
  const fns = new Map<string, number>()
  for (const s of program.body) {
    if (s.kind === 'fn') {
      if (fns.has(s.name)) throw new Error(`Function "${s.name}" is already defined`)
      fns.set(s.name, s.params.length)
    }
  }

  const visitExpr = (e: Expr): void => {
    switch (e.kind) {
      case 'ident':
        if (
          !vars.has(e.name) &&
          !(e.name.includes('.') && vars.has(e.name.split('.')[0])) &&
          e.name !== 'bar_index' &&
          e.name !== 'timenow' &&
          e.name !== 'na' &&
          !e.name.startsWith('color.') &&
          e.name !== 'strategy.long' &&
          e.name !== 'strategy.short' &&
          !/^(syminfo|timeframe)\.(mintick|ticker|tickerid|isintraday|isdaily|period)$/.test(
            e.name
          ) &&
          !/^(size|yloc|xloc|label|line|box|extend|location|shape|text|font|position|alert|order)\./.test(
            e.name
          ) &&
          !e.name.startsWith('display.') &&
          !SERIES_NAMES.includes(e.name) &&
          !BARSTATE_NAMES.includes(e.name)
        ) {
          throw new Error(`Undefined variable "${e.name}"`)
        }
        break
      case 'binary':
        visitExpr(e.left)
        visitExpr(e.right)
        break
      case 'unary':
        visitExpr(e.expr)
        break
      case 'ternary':
        visitExpr(e.cond)
        visitExpr(e.then)
        visitExpr(e.else)
        break
      case 'ifexpr':
        visitExpr(e.cond)
        e.then.forEach(visitStmt)
        e.else?.forEach(visitStmt)
        break
      case 'forexpr':
        vars.add(e.name)
        visitExpr(e.from)
        visitExpr(e.to)
        e.body.forEach(visitStmt)
        break
      case 'array':
        e.items.forEach(visitExpr)
        break
      case 'member':
        visitExpr(e.target)
        break
      case 'index':
        visitExpr(e.target)
        visitExpr(e.index)
        break
      case 'call': {
        const want = fns.get(e.callee)
        if (want !== undefined && e.args.length > want) {
          throw new Error(`${e.callee}() takes at most ${want} argument(s)`)
        }
        e.args.forEach(visitExpr)
        break
      }
      default:
        break
    }
  }

  const visitStmt = (s: Stmt): void => {
    switch (s.kind) {
      case 'var':
        vars.add(s.name)
        if (s.init) visitExpr(s.init)
        break
      case 'tuple':
        visitExpr(s.expr)
        s.names.forEach((n) => vars.add(n))
        break
      case 'assign':
        // Pine-style: `x = expr` declares x on first use (recomputed every bar)
        visitExpr(s.expr)
        vars.add(s.name)
        break
      case 'for':
        vars.add(s.name)
        visitExpr(s.from)
        visitExpr(s.to)
        s.body.forEach(visitStmt)
        break
      case 'plot':
        visitExpr(s.expr)
        if (s.colorExpr) visitExpr(s.colorExpr)
        if (s.display) visitExpr(s.display)
        if (s.offsetExpr) visitExpr(s.offsetExpr)
        if (s.handle) vars.add(s.handle)
        break
      case 'expr':
        visitExpr(s.expr)
        break
      case 'if':
        visitExpr(s.cond)
        s.then.forEach(visitStmt)
        s.else?.forEach(visitStmt)
        break
      case 'while':
        visitExpr(s.cond)
        s.body.forEach(visitStmt)
        break
      case 'fn': {
        const saved = new Set(vars)
        s.params.forEach((p) => vars.add(p))
        s.body.forEach(visitStmt)
        vars.clear()
        saved.forEach((v) => vars.add(v))
        break
      }
      case 'return':
        if (s.expr) visitExpr(s.expr)
        break
      case 'setindex':
        if (!vars.has(s.name)) throw new Error(`Undefined variable "${s.name}"`)
        visitExpr(s.index)
        visitExpr(s.expr)
        break
      case 'enum':
        s.members.forEach((m) => vars.add(s.name + '.' + m))
        break
      case 'break':
      case 'continue':
        break
    }
  }

  program.body.forEach(visitStmt)
}
