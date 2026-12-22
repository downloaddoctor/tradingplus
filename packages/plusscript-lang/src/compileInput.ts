import type { Expr, Program } from './ast'
import type { CallExpr, CompileExpr, Emit } from './compilerTypes'

// input.* calls of one program: unique names, settings metadata and active= links.
export function createInputCompiler(
  program: Program,
  emit: Emit,
  compileExpr: CompileExpr,
  enumConsts: Set<string>
): (e: CallExpr) => boolean {
  const inputNames = new Map<string, number>()
  const constStrings = new Map<string, string>()
  for (const s of program.body) {
    if (s.kind === 'var' && s.init && s.init.kind === 'string')
      constStrings.set(s.name, s.init.value)
    else if (s.kind === 'assign' && s.expr.kind === 'string') constStrings.set(s.name, s.expr.value)
  }
  const strOf = (x?: Expr): string => {
    const v = !x
      ? ''
      : x.kind === 'string'
        ? x.value
        : x.kind === 'ident'
          ? (constStrings.get(x.name) ?? '')
          : ''
    return v.split('|').join(' ')
  }
  const INPUT_ORDER: Record<string, string[]> = {
    bool: ['defval', 'title', 'tooltip', 'inline', 'group'],
    int: ['defval', 'title', 'minval', 'maxval', 'step', 'tooltip', 'inline', 'group'],
    float: ['defval', 'title', 'minval', 'maxval', 'step', 'tooltip', 'inline', 'group'],
    color: ['defval', 'title', 'tooltip', 'inline', 'group'],
    enum: ['defval', 'title', 'options', 'tooltip', 'inline', 'group'],
    time: ['defval', 'title', 'tooltip', 'inline', 'group']
  }
  // variable name that receives each input call, so active=<var> can point at another input
  const callVar = new Map<Expr, string>()
  for (const s of program.body) {
    if (s.kind === 'var' && s.init && s.init.kind === 'call') callVar.set(s.init, s.name)
    else if (s.kind === 'assign' && s.expr.kind === 'call') callVar.set(s.expr, s.name)
  }
  const varKey = new Map<string, string>()
  const noteKey = (e: Expr, key: string) => {
    const vn = callVar.get(e)
    if (vn) varKey.set(vn, key)
  }
  const metaOf = (
    e: { args: Expr[]; named?: Record<string, Expr> },
    kind: string,
    positional = true
  ) => {
    const order = INPUT_ORDER[kind] ?? []
    const g = (n: string): Expr | undefined =>
      e.named?.[n] ?? (positional ? e.args[order.indexOf(n)] : undefined)
    const num = (x?: Expr): string => (x && x.kind === 'number' ? String(x.value) : '')
    let active = ''
    const a = e.named?.active
    if (a && a.kind === 'ident') active = a.name === 'false' ? 'false' : (varKey.get(a.name) ?? '')
    else if (a && a.kind === 'number' && !a.value) active = 'false'
    return {
      group: strOf(g('group')),
      inline: strOf(g('inline')),
      tooltip: strOf(g('tooltip')),
      min: num(g('minval')),
      max: num(g('maxval')),
      step: num(g('step')),
      active
    }
  }
  return (e: CallExpr): boolean => {
    if (e.callee === 'input.enum' || e.callee === 'input.time') {
      if (e.args.length < 1) throw new Error(e.callee + ' needs a default value')
      compileExpr(e.args[0])
      const t0 = e.args[1]
      const title = t0 && t0.kind === 'string' ? t0.value : strOf(e.named?.title)
      const kind = e.callee.slice(6)
      const base = title || kind
      const cn = (inputNames.get(kind + ':' + base) ?? 0) + 1
      inputNames.set(kind + ':' + base, cn)
      const key = cn > 1 ? base + ' #' + cn : base
      let opts = ''
      const d0 = e.args[0]
      if (kind === 'enum' && d0.kind === 'ident' && d0.name.includes('.')) {
        const prefix = d0.name.slice(0, d0.name.indexOf('.') + 1)
        opts = [...enumConsts]
          .filter((c) => c.startsWith(prefix))
          .map((c) => c.slice(prefix.length))
          .join(',')
      }
      const m = metaOf(e, kind)
      noteKey(e, key)
      emit(
        'INPUT',
        [
          kind,
          key,
          '',
          m.group,
          m.inline,
          title,
          opts,
          m.tooltip,
          m.min,
          m.max,
          m.step,
          m.active
        ].join('|')
      )
      return true
    }
    if (e.callee === 'input.string') {
      if (e.args.length < 1) throw new Error(`${e.callee} needs a default value`)
      compileExpr(e.args[0])
      return true
    }
    if (e.callee === 'input.color') {
      if (e.args.length < 1) throw new Error(`${e.callee} needs a default value`)
      compileExpr(e.args[0])
      const t0 = e.args[1]
      const title = t0 && t0.kind === 'string' ? t0.value : strOf(e.named?.title)
      const base = title || 'color'
      const cn = (inputNames.get(base) ?? 0) + 1
      inputNames.set(base, cn)
      const key = cn > 1 ? `${base} #${cn}` : base
      const m = metaOf(e, 'color')
      noteKey(e, key)
      emit(
        'INPUT',
        ['color', key, '', m.group, m.inline, title, '', m.tooltip, '', '', '', m.active].join('|')
      )
      return true
    }
    if (e.callee === 'input.int' || e.callee === 'input.float' || e.callee === 'input.bool') {
      const kind = e.callee.slice(6)
      const a0 = e.args[0]
      const a1 = e.args[1]
      let name: string
      let def: number | string
      if (a0 && a0.kind === 'string' && a1 && a1.kind === 'number') {
        // PlusScript form: input.int('name', default)
        name = a0.value
        def = a1.value
      } else if (a0 && a0.kind === 'number') {
        // Pine form: input.int(default, 'Title', ...named)
        def = a0.value
        const t = e.named?.title
        name = a1 && a1.kind === 'string' ? a1.value : t && t.kind === 'string' ? t.value : kind
      } else if (a0 && a0.kind !== 'string') {
        // Non-literal default (e.g. a constant variable): evaluated at runtime, VM pops it
        compileExpr(a0)
        def = ''
        const t = e.named?.title
        name = a1 && a1.kind === 'string' ? a1.value : t && t.kind === 'string' ? t.value : kind
      } else {
        throw new Error(e.callee + " needs a default: ('name', default) or (default, 'title')")
      }
      const title0 = name.split('|').join(' ')
      if (!name) name = kind
      const n = (inputNames.get(name) ?? 0) + 1
      inputNames.set(name, n)
      if (n > 1 && !(a0 && a0.kind === 'string')) name = `${name} #${n}`
      const m = metaOf(e, kind, !(a0 && a0.kind === 'string'))
      noteKey(e, name)
      emit(
        'INPUT',
        [
          kind,
          name,
          String(def),
          m.group,
          m.inline,
          title0,
          '',
          m.tooltip,
          m.min,
          m.max,
          m.step,
          m.active
        ].join('|')
      )
      return true
    }
    return false
  }
}
