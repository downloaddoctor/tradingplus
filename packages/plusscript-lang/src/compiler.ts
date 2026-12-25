import { Expr, FnStmt, ForStmt, Program, Stmt } from './ast'
import { CANDLE_FIELDS, MATH_BUILTINS, METHOD_NAMESPACES, TA_BUILTINS } from './builtins'
import { type Op, SERIES_NAMES, FIELD_NS, BARSTATE_NAMES, type Instruction } from './bytecode'

export * from './bytecode'
import { COLORS, hexOf, withAlpha } from './compilerColors'
import { createInputCompiler } from './compileInput'
import { compileObjects } from './compileObjects'
import { compileStrategy } from './compileStrategy'

export function compile(program: Program): Instruction[] {
  const code: Instruction[] = []
  const emit = (op: Op, arg?: number | string | boolean) => code.push({ op, arg })
  // User functions: addr is -1 until the body is compiled; forward calls are patched at the end.
  const fns = new Map<string, { argc: number; addr: number }>()
  const fnMeta = new Map<string, FnStmt>()
  const pending: Array<{ idx: number; name: string }> = []
  let inFn = false
  let taSites = 0
  let plotSites = 0
  const plotHandles = new Map<string, number>()
  const DISPLAY: Record<string, number> = {
    'display.none': 0,
    'display.pane': 1,
    'display.data_window': 2,
    'display.price_scale': 4,
    'display.status_line': 8,
    'display.all': 15
  }
  // Pine size.* → pixel half-extent for plotshape/plotchar markers (default 5 ≈ normal).
  const SIZE_PX: Record<string, number> = {
    'size.tiny': 3,
    'size.small': 4,
    'size.normal': 5,
    'size.large': 7,
    'size.huge': 9
  }
  const PALETTE = ['#2962ff', '#f23645', '#089981', '#f5c542', '#9c27b0', '#ff9800']
  const enumConsts = new Set<string>()

  const compileInput = createInputCompiler(program, emit, (x) => compileExpr(x), enumConsts)

  const compileExpr = (e: Expr): void => {
    switch (e.kind) {
      case 'number':
        emit('PUSH', e.value)
        break
      case 'string':
        emit('PUSH', e.value)
        break
      case 'member':
        compileExpr(e.target)
        emit('GETF', e.field)
        break
      case 'ident':
        if (SERIES_NAMES.includes(e.name)) {
          emit('PUSH', 0)
          emit('SER', e.name)
        } else if (BARSTATE_NAMES.includes(e.name)) {
          emit('BSTATE', e.name)
        } else if (e.name === 'strategy.long' || e.name === 'strategy.short') {
          emit('PUSH', e.name === 'strategy.long' ? 1 : -1)
        } else if (e.name === 'syminfo.mintick') {
          emit('BSTATE', 'syminfo.mintick')
        } else if (e.name === 'syminfo.ticker' || e.name === 'syminfo.tickerid') {
          emit('BSTATE', e.name)
        } else if (/^timeframe\.(isintraday|isdaily|period)$/.test(e.name)) {
          emit('BSTATE', e.name)
        } else if (enumConsts.has(e.name)) {
          emit('LOAD', e.name)
        } else if (e.name === 'timenow') {
          emit('BSTATE', 'timenow')
        } else if (e.name === 'na') {
          emit('PUSH', NaN)
        } else if (e.name in COLORS) {
          emit('PUSH', COLORS[e.name])
        } else if (e.name in DISPLAY) {
          emit('PUSH', DISPLAY[e.name])
        } else if (
          /^(size|yloc|xloc|label|line|box|extend|location|shape|text|font|position|alert|order)\./.test(
            e.name
          )
        ) {
          emit('PUSH', e.name)
        } else if (e.name.includes('.') && !FIELD_NS.test(e.name)) {
          const parts = e.name.split('.')
          emit('LOAD', parts[0])
          for (const f of parts.slice(1)) emit('GETF', f)
        } else {
          emit('LOAD', e.name)
        }
        break
      case 'call':
        {
          // Method-call sugar: arr.reverse() -> array.reverse(arr)
          const mm = /^([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z]+)$/.exec(e.callee)
          if (
            mm &&
            !METHOD_NAMESPACES.has(mm[1]) &&
            !enumConsts.has(e.callee) &&
            'array.' + mm[2] in MATH_BUILTINS
          ) {
            compileExpr({
              kind: 'call',
              callee: 'array.' + mm[2],
              args: [{ kind: 'ident', name: mm[1] }, ...e.args],
              named: e.named
            })
            break
          }
        }
        if (e.callee === 'log') {
          // log(...) is variadic: push every argument, then emit a single
          // LOGN that pops them all and joins them into one output line.
          e.args.forEach(compileExpr)
          emit('LOGN', e.args.length)
          break
        }
        if (e.callee === 'bars') {
          if (e.args.length !== 0) {
            throw new Error('bars() takes no arguments')
          }
          emit('BARS')
          break
        }
        if (e.callee === 'fill') {
          const fa = e.args[0]
          const fb = e.args[1]
          if (e.args.length < 2 || fa.kind !== 'ident' || fb.kind !== 'ident') {
            throw new Error('fill(h1, h2, ...) takes two plot handles')
          }
          const sa = plotHandles.get(fa.name)
          const sb = plotHandles.get(fb.name)
          if (sa === undefined || sb === undefined) {
            throw new Error('fill() arguments must be handles from earlier plot() calls')
          }
          const fc = e.named?.color
          let fcol = '#2962ff33'
          if (fc && fc.kind === 'ident' && COLORS[fc.name]) fcol = withAlpha(COLORS[fc.name], 80)
          else if (fc && fc.kind === 'string') fcol = fc.value
          else if (fc && fc.kind === 'call' && fc.callee === 'color.new' && fc.args.length === 2) {
            const b0 = fc.args[0]
            const t0 = fc.args[1]
            const base =
              b0.kind === 'ident' ? COLORS[b0.name] : b0.kind === 'string' ? b0.value : ''
            if (base && t0.kind === 'number') fcol = withAlpha(base, t0.value)
          }
          const fd = e.named?.display
          const fdyn = (!!fc && fcol === '#2962ff33') || !!fd
          if (fdyn) {
            if (fc && fcol === '#2962ff33') compileExpr(fc)
            else emit('PUSH', fcol)
            if (fd) compileExpr(fd)
            else emit('PUSH', 15)
            emit('FILL', `${sa}|${sb}|${fcol}|dyn`)
          } else {
            emit('FILL', `${sa}|${sb}|${fcol}`)
          }
          emit('PUSH', 0)
          break
        }
        if (e.callee.endsWith('.new') && types.has(e.callee.slice(0, -4))) {
          const tf = types.get(e.callee.slice(0, -4)) ?? []
          tf.forEach((f, i) => {
            if (i < e.args.length) compileExpr(e.args[i])
            else if (f.init) compileExpr(f.init)
            else emit('PUSH', NaN)
          })
          emit('NEWOBJ', tf.map((f) => f.name).join(','))
          break
        }
        if (compileObjects(e, emit, compileExpr)) break
        if (e.callee === 'array.new') {
          e.args.forEach(compileExpr)
          emit('PUSH', e.args.length)
          emit('CALLN', 'array.new')
          break
        }
        if (
          e.named &&
          !fns.has(e.callee) &&
          e.callee !== 'indicator' &&
          e.callee !== 'alertcondition' &&
          e.callee !== 'strategy' &&
          !e.callee.startsWith('strategy.') &&
          e.callee !== 'plotshape' &&
          e.callee !== 'plotchar' &&
          e.callee !== 'barcolor' &&
          !e.callee.startsWith('input.')
        ) {
          throw new Error(`${e.callee}() does not support named arguments yet`)
        }
        const candleField = CANDLE_FIELDS.find((f) => f === e.callee)
        if (candleField) {
          if (e.args.length !== 1) {
            throw new Error(`${e.callee}() takes exactly one index argument`)
          }
          compileExpr(e.args[0])
          emit('AT', candleField)
          break
        }
        if (compileInput(e)) break
        if (e.callee === 'color.new') {
          if (e.args.length !== 2)
            throw new Error('color.new(color, transparency) takes 2 arguments')
          const c = e.args[0]
          const t = e.args[1]
          const base =
            c.kind === 'ident' ? COLORS[c.name] : c.kind === 'string' ? c.value : undefined
          if (base !== undefined && t.kind === 'number') {
            emit('PUSH', withAlpha(base, t.value))
            break
          }
          compileExpr(c)
          compileExpr(t)
          emit('CALLN', 'color.new')
          break
        }
        if (e.callee === 'indicator') {
          // Pine-style header; overlay= flag is reported via RunResult.overlay.
          const tn = e.named?.title
          if (
            !(e.args.length >= 1 && e.args[0].kind === 'string') &&
            !(tn && tn.kind === 'string')
          ) {
            throw new Error('indicator("title") takes a title string')
          }
          const ov = e.named?.overlay
          emit(
            'META',
            ov && ov.kind === 'number' ? (ov.value ? 'overlay=1' : 'overlay=0') : 'overlay=1'
          )
          emit('PUSH', 0)
          break
        }
        if (e.callee === 'plotshape' || e.callee === 'plotchar') {
          if (e.args.length < 1) throw new Error(`${e.callee}(condition, ...) needs a condition`)
          compileExpr(e.args[0])
          const nl = e.named?.location
          let loc = 'above'
          if (nl && nl.kind === 'ident') {
            if (/belowbar/.test(nl.name)) loc = 'below'
            else if (/absolute/.test(nl.name)) loc = 'abs'
          }
          if (loc === 'abs') compileExpr(e.args[0])
          const nc = e.named?.color
          let cc = '#f5c542'
          if (nc && nc.kind === 'string') cc = nc.value
          else if (nc && nc.kind === 'ident' && COLORS[nc.name]) cc = COLORS[nc.name]
          else if (nc && !(nc.kind === 'ident' && nc.name.startsWith('color.'))) {
            compileExpr(nc)
            cc = 'dyn'
          }
          const ns = e.named?.style
          const shp = ns && ns.kind === 'ident' ? ns.name.replace(/^shape\./, '') : 'circle'
          // size= accepts size.* constants or an int pixel half-extent (default 5).
          const nsz = e.named?.size
          let sz: number | string = 5
          if (nsz && nsz.kind === 'ident') {
            if (nsz.name === 'size.auto') sz = 'auto'
            else if (nsz.name in SIZE_PX) sz = SIZE_PX[nsz.name]
          } else if (nsz && nsz.kind === 'number') sz = Math.max(1, Math.round(nsz.value))
          emit('SHAPE', `${cc}|${loc}|${shp}|${sz}`)
          emit('PUSH', 0)
          break
        }
        if (compileStrategy(e, emit, compileExpr)) break
        if (e.callee === 'alert') {
          if (e.args.length < 1) throw new Error('alert(message, freq?) needs a message')
          emit('PUSH', 1)
          const m = e.args[0]
          if (m.kind === 'string') emit('ALERT', m.value)
          else {
            // runtime message (variable / concatenation): stack = [cond, message]
            compileExpr(m)
            emit('ALERT', '\u0000dyn')
          }
          emit('PUSH', 0)
          break
        }
        if (e.callee === 'alertcondition') {
          if (e.args.length < 1)
            throw new Error('alertcondition(condition, title?) needs a condition')
          compileExpr(e.args[0])
          // Pine: alertcondition(cond, title, message); the message is what the toast should show
          const t = e.args[2] ?? e.named?.message ?? e.args[1] ?? e.named?.title
          if (t && t.kind !== 'string') {
            compileExpr(t)
            emit('ALERT', '\u0000dyn')
          } else emit('ALERT', t && t.kind === 'string' ? t.value : 'Alert')
          emit('PUSH', 0)
          break
        }
        if (e.callee === 'barcolor') {
          // barcolor(color, offset=...) is not rendered: no-op
          emit('PUSH', 0)
          break
        }
        if (e.callee === 'bgcolor') {
          if (e.args.length < 1 || e.args.length > 2) {
            throw new Error('bgcolor(condition, color?) takes 1 or 2 arguments')
          }
          if (e.args.length === 1) {
            // Pine form bgcolor(color): the single arg is the runtime color (na = no band)
            compileExpr(e.args[0])
            emit('BGCOLOR', 'dyn')
            emit('PUSH', 0)
            break
          }
          compileExpr(e.args[0])
          const c = e.args[1]
          const col =
            c && c.kind === 'ident'
              ? (COLORS[c.name] ?? c.name)
              : c && c.kind === 'string'
                ? c.value
                : '#2962ff'
          emit('BGCOLOR', col)
          emit('PUSH', 0)
          break
        }
        if (e.callee === 'hline') {
          if (e.args.length !== 1) throw new Error('hline() takes exactly one price argument')
          compileExpr(e.args[0])
          emit('HLINE')
          emit('PUSH', 0)
          break
        }
        if (e.callee in TA_BUILTINS) {
          const want = TA_BUILTINS[e.callee]
          if (e.args.length !== want) {
            throw new Error(`${e.callee}() takes exactly ${want} argument(s)`)
          }
          e.args.forEach(compileExpr)
          emit('CALLTA', `${e.callee}@${taSites++}@${want}`)
          break
        }
        if (e.callee === 'timestamp' && (e.args.length === 1 || e.args.length === 5)) {
          e.args.forEach(compileExpr)
          emit('CALLN', e.args.length === 1 ? 'timestamp1' : 'timestamp5')
          break
        }
        if (e.callee === 'str.tostring' && e.args.length === 2) {
          e.args.forEach(compileExpr)
          emit('CALLN', 'str.tostring2')
          break
        }
        if (e.callee in MATH_BUILTINS) {
          const want = MATH_BUILTINS[e.callee]
          if (e.args.length !== want) {
            throw new Error(`${e.callee}() takes exactly ${want} argument(s)`)
          }
          e.args.forEach(compileExpr)
          emit('CALLN', e.callee)
          break
        }
        {
          const fn = fns.get(e.callee)
          if (fn) {
            const decl = fnMeta.get(e.callee)
            if (e.args.length > fn.argc) {
              throw new Error(`${e.callee}() takes at most ${fn.argc} argument(s)`)
            }
            const slots: Array<Expr | undefined> = []
            for (let k = 0; k < fn.argc; k++) slots.push(e.args[k])
            if (decl && e.named) {
              for (const [key, val] of Object.entries(e.named)) {
                const idx = decl.params.indexOf(key)
                if (idx < 0) throw new Error(`${e.callee}() has no parameter "${key}"`)
                slots[idx] = val
              }
            }
            slots.forEach((s, k) => {
              const x = s ?? decl?.defaults?.[k]
              if (!x) throw new Error(`${e.callee}() missing argument "${decl?.params[k]}"`)
              compileExpr(x)
            })
            emit('CALL', `${fn.addr}:${fn.argc}`)
            if (fn.addr < 0) pending.push({ idx: code.length - 1, name: e.callee })
            break
          }
        }
        throw new Error(`Unknown function "${e.callee}"`)
      case 'array':
        e.items.forEach(compileExpr)
        emit('MKARR', e.items.length)
        break
      case 'ternary': {
        compileExpr(e.cond)
        emit('JZ', -1)
        const jz = code.length - 1
        compileExpr(e.then)
        emit('JMP', -1)
        const jmp = code.length - 1
        code[jz].arg = code.length
        compileExpr(e.else)
        code[jmp].arg = code.length
        break
      }
      case 'ifexpr': {
        compileExpr(e.cond)
        emit('JZ', -1)
        const jz = code.length - 1
        compileBlockValue(e.then)
        emit('JMP', -1)
        const jmp = code.length - 1
        code[jz].arg = code.length
        if (e.else) compileBlockValue(e.else)
        else emit('PUSH', NaN)
        code[jmp].arg = code.length
        break
      }
      case 'forexpr': {
        const tmp = `$for${code.length}`
        emit('PUSH', NaN)
        emit('STORE', tmp)
        compileExpr(e.from)
        emit('STORE', e.name)
        const loopStart = code.length
        emit('LOAD', e.name)
        compileExpr(e.to)
        emit('GT')
        emit('JMPIF', -1)
        const jmpIdx = code.length - 1
        const ctx = { breaks: [] as number[], continues: [] as number[] }
        loops.push(ctx)
        compileBlockValue(e.body)
        emit('STORE', tmp)
        loops.pop()
        const incrementAt = code.length
        emit('LOAD', e.name)
        emit('PUSH', 1)
        emit('ADD')
        emit('STORE', e.name)
        emit('JMP', loopStart)
        const end = code.length
        code[jmpIdx].arg = end
        for (const b of ctx.breaks) code[b].arg = end
        for (const c of ctx.continues) code[c].arg = incrementAt
        emit('LOAD', tmp)
        break
      }
      case 'index':
        if (e.target.kind === 'ident' && SERIES_NAMES.includes(e.target.name)) {
          compileExpr(e.index)
          emit('SER', e.target.name)
          break
        }
        compileExpr(e.target)
        compileExpr(e.index)
        if (e.target.kind === 'ident' && !e.target.name.includes('.')) {
          emit('HIST', e.target.name)
        } else emit('IDX')
        break
      case 'unary':
        compileExpr(e.expr)
        emit('NOT')
        break
      case 'binary': {
        // Pine v6 short-circuit; a right side with calls stays eager so ta.* history runs every bar
        if (
          (e.op === 'and' || e.op === 'or') &&
          !JSON.stringify(e.right).includes('"kind":"call"')
        ) {
          const isOr = e.op === 'or'
          const exits: number[] = []
          for (const side of [e.left, e.right]) {
            compileExpr(side)
            emit(isOr ? 'JMPIF' : 'JZ', -1)
            exits.push(code.length - 1)
          }
          emit('PUSH', isOr ? 0 : 1)
          emit('JMP', -1)
          const jmp = code.length - 1
          for (const x of exits) code[x].arg = code.length
          emit('PUSH', isOr ? 1 : 0)
          code[jmp].arg = code.length
          break
        }
        compileExpr(e.left)
        compileExpr(e.right)
        switch (e.op) {
          case '+':
            emit('ADD')
            break
          case '-':
            emit('SUB')
            break
          case '*':
            emit('MUL')
            break
          case '/':
            emit('DIV')
            break
          case '%':
            emit('MOD')
            break
          case '==':
            emit('EQ')
            break
          case '!=':
            emit('NE')
            break
          case '<':
            emit('LT')
            break
          case '<=':
            emit('LE')
            break
          case '>':
            emit('GT')
            break
          case '>=':
            emit('GE')
            break
          case 'and':
            emit('AND')
            break
          case 'or':
            emit('OR')
            break
          default:
            throw new Error(`Unknown operator ${e.op}`)
        }
        break
      }
    }
  }

  // Loop context: break jumps patch to loop end, continue jumps patch to the
  // loop's continue target (increment for `for`, condition for `while`).
  const loops: Array<{ breaks: number[]; continues: number[] }> = []

  const compileBlock = (body: Stmt[]): void => {
    for (const inner of body) compileStmt(inner)
  }

  // Value of a block used as an expression: last statement's value, else na.
  const compileBlockValue = (body: Stmt[]): void => {
    if (body.length === 0) {
      emit('PUSH', NaN)
      return
    }
    for (let k = 0; k < body.length - 1; k++) compileStmt(body[k])
    const last = body[body.length - 1]
    if (last.kind === 'expr') compileExpr(last.expr)
    else if (last.kind === 'assign') {
      compileStmt(last)
      emit('LOAD', last.name)
    } else {
      compileStmt(last)
      emit('PUSH', NaN)
    }
  }

  const compileStmt = (s: Stmt): void => {
    switch (s.kind) {
      case 'setindex':
        emit('LOAD', s.name)
        compileExpr(s.index)
        compileExpr(s.expr)
        emit('SETIDX')
        break
      case 'fn':
        throw new Error('Functions must be declared at top level')
      case 'return':
        if (!inFn) throw new Error('"return" outside of a function')
        if (s.expr) compileExpr(s.expr)
        else emit('PUSH', 0)
        emit('RET')
        break
      case 'if': {
        compileExpr(s.cond)
        emit('JZ', -1)
        const jzIdx = code.length - 1
        compileBlock(s.then)
        if (s.else) {
          emit('JMP', -1)
          const jmpIdx = code.length - 1
          code[jzIdx].arg = code.length
          compileBlock(s.else)
          code[jmpIdx].arg = code.length
        } else {
          code[jzIdx].arg = code.length
        }
        break
      }
      case 'while': {
        const loopStart = code.length
        compileExpr(s.cond)
        emit('JZ', -1)
        const jzIdx = code.length - 1
        const ctx = { breaks: [] as number[], continues: [] as number[] }
        loops.push(ctx)
        compileBlock(s.body)
        loops.pop()
        emit('JMP', loopStart)
        const end = code.length
        code[jzIdx].arg = end
        for (const b of ctx.breaks) code[b].arg = end
        for (const c of ctx.continues) code[c].arg = loopStart
        break
      }
      case 'break': {
        const ctx = loops[loops.length - 1]
        if (!ctx) throw new Error('"break" outside of a loop')
        emit('JMP', -1)
        ctx.breaks.push(code.length - 1)
        break
      }
      case 'continue': {
        const ctx = loops[loops.length - 1]
        if (!ctx) throw new Error('"continue" outside of a loop')
        emit('JMP', -1)
        ctx.continues.push(code.length - 1)
        break
      }
      case 'var':
        if (s.init) {
          compileExpr(s.init)
        } else {
          emit('PUSH', 0)
        }
        emit(inFn || loops.length > 0 ? 'STORE' : 'STOREV', s.name)
        break
      case 'tuple': {
        const e = s.expr
        const groups: Record<string, string[]> = {
          'ta.macd': ['ta.macd.line', 'ta.macd.signal', 'ta.macd.hist'],
          'ta.supertrend': ['ta.supertrend.line', 'ta.supertrend.dir'],
          'ta.bbands': ['ta.bbands.basis', 'ta.bbands.upper', 'ta.bbands.lower'],
          'ta.dmi': ['ta.dmi.plus', 'ta.dmi.minus', 'ta.dmi.adx'],
          'ta.kc': ['ta.kc.basis', 'ta.kc.upper', 'ta.kc.lower']
        }
        if (e.kind !== 'call' || !(e.callee in groups)) {
          compileExpr(e)
          const tmp = `$tup${code.length}`
          emit('STORE', tmp)
          s.names.forEach((n, i) => {
            emit('LOAD', tmp)
            emit('PUSH', i)
            emit('IDX')
            emit('STORE', n)
          })
          break
        }
        const parts = groups[e.callee]
        if (s.names.length > parts.length) {
          throw new Error(`${e.callee}() returns ${parts.length} values`)
        }
        const want = TA_BUILTINS[parts[0]]
        if (e.args.length !== want) {
          throw new Error(`${e.callee}() takes exactly ${want} argument(s)`)
        }
        s.names.forEach((n, i) => {
          e.args.forEach(compileExpr)
          emit('CALLTA', `${parts[i]}@${taSites++}@${want}`)
          emit('STORE', n)
        })
        break
      }
      case 'type':
        break
      case 'enum':
        s.members.forEach((m, i) => {
          enumConsts.add(s.name + '.' + m)
          emit('PUSH', i)
          emit('STORE', s.name + '.' + m)
        })
        break
      case 'assign':
        if (s.name.includes('.')) {
          const parts = s.name.split('.')
          emit('LOAD', parts[0])
          for (const f of parts.slice(1, -1)) emit('GETF', f)
          compileExpr(s.expr)
          emit('SETF', parts[parts.length - 1])
          break
        }
        compileExpr(s.expr)
        emit('STORE', s.name)
        break
      case 'expr':
        compileExpr(s.expr)
        // register form needs a static stack depth, so a statement's unused value is dropped
        if (!(s.expr.kind === 'call' && s.expr.callee === 'log')) emit('DROP')
        break
      case 'plot': {
        const site = plotSites++
        if (s.offsetExpr) compileExpr(s.offsetExpr)
        if (s.colorExpr) compileExpr(s.colorExpr)
        compileExpr(s.expr)
        if (s.display) {
          compileExpr(s.display)
          emit('CALLN', 'plot.gate')
        }
        let col = s.color ? hexOf(s.color) : PALETTE[site % PALETTE.length]
        if (s.color && s.color.startsWith('color.new|')) {
          const [, base, tr] = s.color.split('|')
          col = withAlpha(hexOf(base), Number(tr))
        }
        emit(
          'PLOT',
          `${site}|${s.title ?? 'plot ' + site}|${col}|${s.width ?? 1.5}|${s.colorExpr ? 'dyn' : ''}|${s.offset ?? 0}|${s.offsetExpr ? 'off' : ''}|${s.style ?? ''}|${s.level ?? 1}|${s.autoSize ? 'auto' : (s.size ?? '')}`
        )
        if (s.handle) {
          plotHandles.set(s.handle, site)
          emit('PUSH', site)
          emit('STORE', s.handle)
        }
        break
      }
      case 'for': {
        const stmt = s as ForStmt
        const toName = `$to${code.length}`
        const stepName = `$step${code.length}`
        compileExpr(stmt.from)
        emit('STORE', stmt.name)
        compileExpr(stmt.to)
        emit('STORE', toName)
        if (stmt.step) compileExpr(stmt.step)
        else {
          emit('PUSH', 1)
          emit('PUSH', 2)
          emit('LOAD', toName)
          emit('LOAD', stmt.name)
          emit('LT')
          emit('MUL')
          emit('SUB')
        }
        emit('STORE', stepName)

        const loopStart = code.length
        emit('LOAD', stmt.name)
        emit('LOAD', toName)
        emit('SUB')
        emit('LOAD', stepName)
        emit('MUL')
        emit('PUSH', 0)
        emit('GT')
        emit('JMPIF', -1)
        const jmpIdx = code.length - 1

        const ctx = { breaks: [] as number[], continues: [] as number[] }
        loops.push(ctx)
        compileBlock(stmt.body)
        loops.pop()

        const incrementAt = code.length
        emit('LOAD', stmt.name)
        emit('LOAD', stepName)
        emit('ADD')
        emit('STORE', stmt.name)
        emit('JMP', loopStart)
        const end = code.length
        code[jmpIdx].arg = end
        for (const b of ctx.breaks) code[b].arg = end
        for (const c of ctx.continues) code[c].arg = incrementAt
        break
      }
    }
  }

  const types = new Map<string, Array<{ name: string; init?: Expr }>>()
  for (const s of program.body) if (s.kind === 'type') types.set(s.name, s.fields)
  for (const s of program.body) {
    if (s.kind === 'enum') for (const m of s.members) enumConsts.add(s.name + '.' + m)
  }
  const fnDecls = program.body.filter((s): s is FnStmt => s.kind === 'fn')
  for (const f of fnDecls) {
    fnMeta.set(f.name, f)
    if (fns.has(f.name)) throw new Error(`Function "${f.name}" is already defined`)
    fns.set(f.name, { argc: f.params.length, addr: -1 })
  }
  if (fnDecls.length > 0) {
    emit('JMP', -1)
    const skip = code.length - 1
    for (const f of fnDecls) {
      const rec = fns.get(f.name)
      if (rec) rec.addr = code.length
      const savedLoops = loops.splice(0)
      inFn = true
      for (let k = f.params.length - 1; k >= 0; k--) emit('STORE', f.params[k])
      compileBlock(f.body)
      emit('PUSH', 0)
      emit('RET')
      inFn = false
      loops.push(...savedLoops)
    }
    code[skip].arg = code.length
    code[skip].a2 = 1
  }
  for (const s of program.body) if (s.kind !== 'fn') compileStmt(s)
  for (const p of pending) {
    const fn = fns.get(p.name)
    if (!fn) continue
    code[p.idx].arg = `${fn.addr}:${fn.argc}`
  }
  emit('HALT')
  return code
}
