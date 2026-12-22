import { TokenType, tokenize } from './lexer'
import { ExprParser } from './exprParser'

/** Compound assignment tokens → their binary operator. */
const COMPOUND_OP: Partial<Record<TokenType, string>> = {
  [TokenType.PlusAssign]: '+',
  [TokenType.MinusAssign]: '-',
  [TokenType.StarAssign]: '*',
  [TokenType.SlashAssign]: '/',
  [TokenType.PercentAssign]: '%'
}
import {
  AssignStmt,
  Expr,
  ExprStmt,
  FnStmt,
  ForStmt,
  IfStmt,
  PlotStmt,
  Program,
  Stmt,
  TypeStmt,
  VarDeclStmt,
  WhileStmt
} from './ast'

export function parse(source: string): Program {
  const tokens = tokenize(source)
  const p = new Parser(tokens, source)
  return p.parseProgram()
}

const PLOT_SIZE_PX: Record<string, number> = {
  'size.tiny': 2,
  'size.small': 3,
  'size.normal': 4,
  'size.large': 6,
  'size.huge': 9
}

class Parser extends ExprParser {
  parseProgram(): Program {
    const body: Stmt[] = []
    try {
      while (!this.check(TokenType.Eof)) {
        body.push(this.parseStatement())
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (/ at \d+$/.test(msg)) throw err
      throw new Error(`${msg} at ${this.peek().pos}`, { cause: err })
    }
    return { body }
  }

  private parseStatement(): Stmt {
    if (this.match(TokenType.Var)) return this.parseVarDecl()
    if (this.match(TokenType.For)) return this.parseFor()
    if (this.match(TokenType.Plot)) return this.parsePlot()
    if (this.match(TokenType.If)) return this.parseIf()
    if (this.match(TokenType.While)) return this.parseWhile()
    if (this.match(TokenType.Break)) return { kind: 'break' }
    if (this.match(TokenType.Continue)) return { kind: 'continue' }
    if (this.match(TokenType.Fn)) return this.parseFn()
    if (this.check(TokenType.LBracket)) {
      let j = 1
      const names: string[] = []
      while (this.peek(j).type === TokenType.Ident) {
        names.push(this.peek(j).value)
        j++
        if (this.peek(j).type === TokenType.Comma) j++
        else break
      }
      if (
        names.length > 0 &&
        this.peek(j).type === TokenType.RBracket &&
        this.peek(j + 1).type === TokenType.Assign
      ) {
        for (let k = 0; k < j + 2; k++) this.next()
        return { kind: 'tuple', names, expr: this.parseExpr() }
      }
    }
    if (
      this.check(TokenType.Ident) &&
      this.peek().value === 'type' &&
      this.peek(1).type === TokenType.Ident &&
      this.peek(2).type === TokenType.LBrace
    )
      return this.parseTypeDecl()
    if (
      this.check(TokenType.Ident) &&
      this.peek().value === 'enum' &&
      this.peek(1).type === TokenType.Ident &&
      this.peek(2).type === TokenType.LBrace
    )
      return this.parseEnumDecl()
    if (this.isArrowFn()) return this.parseArrowFn()
    const tl = this.typeLen()
    if (
      tl > 0 &&
      (this.peek(tl + 1).type === TokenType.Assign ||
        this.peek(tl + 1).type === TokenType.ColonAssign)
    )
      for (let k = 0; k < tl; k++) this.next() // Pine typed declaration: int x = ...
    if (this.match(TokenType.Return)) {
      if (this.check(TokenType.RBrace) || this.check(TokenType.Eof)) return { kind: 'return' }
      return { kind: 'return', expr: this.parseExpr() }
    }

    const compound = this.check(TokenType.Ident) ? COMPOUND_OP[this.peek(1).type] : undefined
    if (compound) {
      const name = this.next().value
      this.next() // '+=' / '-=' / '*=' / '/=' / '%='
      const right = this.parseExpr()
      return {
        kind: 'assign',
        name,
        expr: { kind: 'binary', op: compound, left: { kind: 'ident', name }, right }
      } satisfies AssignStmt
    }

    if (
      this.check(TokenType.Ident) &&
      (this.peek(1).type === TokenType.Assign || this.peek(1).type === TokenType.ColonAssign)
    ) {
      const name = this.next().value
      this.next() // '=' or ':='
      if (this.match(TokenType.Plot)) {
        const ps = this.parsePlot()
        ps.handle = name
        return ps
      }
      const expr = this.parseExpr()
      this.match(TokenType.Comma)
      return { kind: 'assign', name, expr } satisfies AssignStmt
    }

    const expr = this.parseExpr()
    if (expr.kind === 'index') {
      const cop = COMPOUND_OP[this.peek().type] ?? (this.check(TokenType.Assign) ? '=' : undefined)
      if (cop) {
        if (expr.target.kind !== 'ident') {
          throw new Error('Can only assign to an element of a named array')
        }
        this.next()
        const right = this.parseExpr()
        return {
          kind: 'setindex',
          name: expr.target.name,
          index: expr.index,
          expr: cop === '=' ? right : { kind: 'binary', op: cop, left: expr, right }
        }
      }
    }
    return { kind: 'expr', expr } satisfies ExprStmt
  }

  private parseFn(): FnStmt {
    const nameTok = this.next()
    if (nameTok.type !== TokenType.Ident) throw new Error('Expected function name after "fn"')
    if (!this.match(TokenType.LParen)) throw new Error('Expected "(" after function name')
    const params: string[] = []
    if (!this.check(TokenType.RParen)) {
      do {
        const p = this.next()
        if (p.type !== TokenType.Ident) throw new Error('Expected parameter name')
        params.push(p.value)
      } while (this.match(TokenType.Comma))
    }
    if (!this.match(TokenType.RParen)) throw new Error('Expected ")" after parameters')
    return { kind: 'fn', name: nameTok.value, params, body: this.parseBlock() }
  }

  private parseTypeDecl(): TypeStmt {
    this.next() // 'type'
    const name = this.next().value
    this.next() // '{'
    const fields: Array<{ name: string; init?: Expr }> = []
    while (!this.check(TokenType.RBrace) && !this.check(TokenType.Eof)) {
      let fname = this.next().value
      if (this.check(TokenType.Lt)) {
        while (!this.check(TokenType.Gt) && !this.check(TokenType.Eof)) this.next()
        this.next()
      }
      if (this.check(TokenType.LBracket) && this.peek(1).type === TokenType.RBracket) {
        this.next()
        this.next()
      }
      if (this.check(TokenType.Ident) && !this.newlineBeforeCurrent()) fname = this.next().value
      let init: Expr | undefined
      if (this.match(TokenType.Assign)) init = this.parseExpr()
      fields.push({ name: fname, init })
    }
    if (!this.match(TokenType.RBrace)) throw new Error('Expected "}" to close type')
    return { kind: 'type', name, fields }
  }

  // enum Name { A B C } -> constants Name.A = 0, Name.B = 1 ... as dotted assigns
  private parseEnumDecl(): Stmt {
    this.next() // 'enum'
    const name = this.next().value
    this.next() // '{'
    const fields: Array<{ name: string; init?: Expr }> = []
    while (!this.check(TokenType.RBrace) && !this.check(TokenType.Eof)) {
      const f = this.next()
      if (f.type !== TokenType.Ident) throw new Error('Expected enum member name')
      fields.push({ name: f.value })
      this.match(TokenType.Comma)
    }
    if (!this.match(TokenType.RBrace)) throw new Error('Expected "}" to close enum')
    return { kind: 'enum', name, members: fields.map((f) => f.name) }
  }

  private isArrowFn(): boolean {
    if (!this.check(TokenType.Ident) || this.peek(1).type !== TokenType.LParen) return false
    let d = 0
    let j = 1
    for (;;) {
      const t = this.peek(j).type
      if (t === TokenType.Eof) return false
      if (t === TokenType.LParen) d++
      else if (t === TokenType.RParen) {
        d--
        if (d === 0) break
      }
      j++
    }
    return this.peek(j + 1).type === TokenType.Arrow
  }

  private parseArrowFn(): FnStmt {
    const name = this.next().value
    this.next() // '('
    const params: string[] = []
    const defaults: Array<Expr | undefined> = []
    while (!this.check(TokenType.RParen)) {
      let last = ''
      let def: Expr | undefined
      while (!this.check(TokenType.Comma) && !this.check(TokenType.RParen)) {
        const tok = this.next()
        if (tok.type === TokenType.Ident) last = tok.value
        else if (tok.type === TokenType.Assign) {
          def = this.parseExpr()
          break
        }
      }
      if (last) {
        params.push(last)
        defaults.push(def)
      }
      this.match(TokenType.Comma)
    }
    this.next() // ')'
    this.next() // '=>'
    const body = this.parseBlock()
    this.tailReturn(body)
    return { kind: 'fn', name, params, defaults, body }
  }

  private tailReturn(body: Stmt[]): void {
    const t = body[body.length - 1]
    if (!t) return
    if (t.kind === 'expr') body[body.length - 1] = { kind: 'return', expr: t.expr }
    else if (t.kind === 'if') {
      this.tailReturn(t.then)
      if (t.else) this.tailReturn(t.else)
    }
  }

  private parseBlock(): Stmt[] {
    const body: Stmt[] = []
    if (this.match(TokenType.LBrace)) {
      while (!this.check(TokenType.RBrace) && !this.check(TokenType.Eof)) {
        body.push(this.parseStatement())
      }
      if (!this.match(TokenType.RBrace)) throw new Error('Expected "}" to close block')
    } else {
      body.push(this.parseStatement())
    }
    return body
  }

  private parseIf(): IfStmt {
    const cond = this.parseExpr()
    const then = this.parseBlock()
    let elseBody: Stmt[] | undefined
    if (this.match(TokenType.Else)) {
      if (this.match(TokenType.If)) elseBody = [this.parseIf()]
      else elseBody = this.parseBlock()
    }
    return { kind: 'if', cond, then, else: elseBody }
  }

  // switch subject { pat => value ... => default } desugared to nested if-expressions
  protected parseSwitch(): Expr {
    const subject = this.parseExpr()
    if (!this.match(TokenType.LBrace)) throw new Error('Expected switch cases')
    const cases: Array<{ pat?: Expr; value: Expr }> = []
    while (!this.check(TokenType.RBrace) && !this.check(TokenType.Eof)) {
      let pat: Expr | undefined
      if (!this.check(TokenType.Arrow)) pat = this.parseExpr()
      if (!this.match(TokenType.Arrow)) throw new Error('Expected "=>" in switch case')
      cases.push({ pat, value: this.parseExpr() })
      this.match(TokenType.Comma)
    }
    if (!this.match(TokenType.RBrace)) throw new Error('Expected "}" to close switch')
    let result: Expr = { kind: 'number', value: NaN }
    for (let i = cases.length - 1; i >= 0; i--) {
      const c = cases[i]
      if (!c.pat) {
        result = c.value
        continue
      }
      result = {
        kind: 'ifexpr',
        cond: { kind: 'binary', op: '==', left: subject, right: c.pat },
        then: [{ kind: 'expr', expr: c.value }],
        else: [{ kind: 'expr', expr: result }]
      }
    }
    return result
  }

  protected parseIfExpr(): Expr {
    const cond = this.parseExpr()
    const then = this.parseBlock()
    let elseBody: Stmt[] | undefined
    if (this.match(TokenType.Else)) {
      if (this.match(TokenType.If)) elseBody = [{ kind: 'expr', expr: this.parseIfExpr() }]
      else elseBody = this.parseBlock()
    }
    return { kind: 'ifexpr', cond, then, else: elseBody }
  }

  protected parseForExpr(): Expr {
    const f = this.parseFor()
    return { kind: 'forexpr', name: f.name, from: f.from, to: f.to, body: f.body }
  }

  private parseWhile(): WhileStmt {
    const cond = this.parseExpr()
    return { kind: 'while', cond, body: this.parseBlock() }
  }

  // Token count of a Pine type (name, <generics>, []) that is followed by an identifier; else 0.
  private typeLen(): number {
    if (this.peek(0).type !== TokenType.Ident) return 0
    let j = 1
    if (this.peek(j).type === TokenType.Lt) {
      let depth = 1
      j++
      while (depth > 0) {
        const t = this.peek(j).type
        if (t === TokenType.Ident || t === TokenType.Comma) j++
        else if (t === TokenType.Lt) {
          depth++
          j++
        } else if (t === TokenType.Gt) {
          depth--
          j++
        } else return 0
      }
    }
    while (this.peek(j).type === TokenType.LBracket && this.peek(j + 1).type === TokenType.RBracket)
      j += 2
    return this.peek(j).type === TokenType.Ident ? j : 0
  }

  private parseVarDecl(): VarDeclStmt {
    // Optional Pine type qualifier: var color x = ...
    for (;;) {
      const n = this.typeLen()
      if (!n) break
      for (let k = 0; k < n; k++) this.next()
    }
    const name = this.next().value
    let init: Expr | undefined
    if (this.match(TokenType.Assign)) init = this.parseExpr()
    return { kind: 'var', name, init }
  }

  private parseFor(): ForStmt {
    const name = this.next().value
    this.next() // '='
    const from = this.parseExpr()
    if (!this.match(TokenType.To)) throw new Error('Expected "to" in for loop')
    const to = this.parseExpr()
    let step: Expr | undefined
    if (this.check(TokenType.Ident) && this.peek().value === 'by') {
      this.next()
      step = this.parseExpr()
    }
    const body = this.parseBlock()
    return { kind: 'for', name, from, to, step, body }
  }

  private parsePlot(): PlotStmt {
    this.match(TokenType.LParen)
    const expr = this.parseExpr()
    let title: string | undefined
    let color: string | undefined
    let width: number | undefined
    let colorExpr: Expr | undefined
    let display: Expr | undefined
    let offset: number | undefined
    let offsetExpr: Expr | undefined
    let style: string | undefined
    let level: number | undefined
    let size: number | undefined
    let autoSize = false
    let pos = 0
    while (this.match(TokenType.Comma)) {
      pos++
      if (this.check(TokenType.Ident) && this.peek(1).type === TokenType.Assign) {
        const key = this.next().value
        this.next()
        if (key === 'color' && this.peek().value === 'color.new') {
          const ce = this.parseExpr()
          const b = ce.kind === 'call' ? ce.args[0] : undefined
          const base =
            b && b.kind === 'ident' && b.name.startsWith('color.')
              ? b.name
              : b && b.kind === 'string'
                ? b.value
                : ''
          if (ce.kind === 'call' && ce.args.length === 2 && ce.args[1].kind === 'number' && base) {
            color = `color.new|${base}|${ce.args[1].value}`
          } else colorExpr = ce
          continue
        }
        const v = this.peek()
        const simple =
          this.peek(1).type === TokenType.Comma || this.peek(1).type === TokenType.RParen
        if (simple && key === 'title' && v.type === TokenType.String) title = this.next().value
        else if (
          simple &&
          key === 'color' &&
          (v.type === TokenType.String || v.value.startsWith('color.'))
        )
          color = this.next().value
        else if (simple && key === 'linewidth' && v.type === TokenType.Number)
          width = Math.min(8, Math.max(0.5, parseFloat(this.next().value)))
        else if (simple && key === 'level' && v.type === TokenType.Number)
          level = Math.trunc(parseFloat(this.next().value))
        else {
          const ex = this.parseExpr()
          if (key === 'color') colorExpr = ex
          else if (key === 'display') display = ex
          else if (key === 'level' && ex.kind === 'number') level = Math.trunc(ex.value)
          else if (key === 'size') {
            if (ex.kind === 'number') size = Math.max(0.5, ex.value)
            else if (ex.kind === 'ident' && ex.name === 'size.auto') autoSize = true
            else if (ex.kind === 'ident' && ex.name in PLOT_SIZE_PX) size = PLOT_SIZE_PX[ex.name]
          } else if (key === 'style' && ex.kind === 'ident')
            style = ex.name.replace(/^plot\.style_/, '')
          else if (key === 'offset') {
            offsetExpr = ex
            if (ex.kind === 'number') offset = Math.trunc(ex.value)
            else if (
              ex.kind === 'binary' &&
              ex.op === '*' &&
              ex.left.kind === 'number' &&
              ex.left.value === -1 &&
              ex.right.kind === 'number'
            )
              offset = Math.trunc(-ex.right.value)
            else if (ex.kind === 'binary' && ex.op === '-' && ex.right.kind === 'number') {
              const l = ex.left.kind === 'number' ? ex.left.value : 0
              offset = Math.trunc(l - ex.right.value)
            }
          }
        }
        continue
      }
      const ex = this.parseExpr()
      const folded = ((): number | undefined => {
        if (ex.kind === 'number') return ex.value
        if (ex.kind === 'binary' && ex.left.kind === 'number' && ex.right.kind === 'number') {
          if (ex.op === '+') return ex.left.value + ex.right.value
          if (ex.op === '-') return ex.left.value - ex.right.value
          if (ex.op === '*') return ex.left.value * ex.right.value
        }
        return undefined
      })()
      if (folded !== undefined) {
        width = Math.min(8, Math.max(0.5, folded))
      } else if (ex.kind === 'string' || ex.kind === 'ident') {
        const val = ex.kind === 'string' ? ex.value : ex.name
        if (val.startsWith('color.') || val.startsWith('#')) color = val
        else if (ex.kind === 'string') {
          if (title === undefined) title = val
        } else if (val.startsWith('plot.')) {
          style = val.replace(/^plot\.style_/, '')
        } else if (pos === 2) colorExpr = ex
      } else if (pos === 2) {
        colorExpr = ex
      }
    }
    if (!this.match(TokenType.RParen)) throw new Error('Expected ")" to close plot(')
    if (offset !== undefined) offsetExpr = undefined
    return {
      kind: 'plot',
      expr,
      title,
      color,
      size,
      autoSize,
      width,
      colorExpr,
      level,
      display,
      offset,
      offsetExpr,
      style
    }
  }
}
