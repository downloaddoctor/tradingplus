import { Token, TokenType } from './lexer'
import type { Expr } from './ast'

export class ParserBase {
  protected pos = 0

  constructor(
    protected tokens: Token[],
    protected source: string
  ) {}

  protected newlineBeforeCurrent(): boolean {
    if (this.pos === 0) return false
    const prev = this.tokens[this.pos - 1]
    return this.source.slice(prev.pos, this.peek().pos).includes('\n')
  }

  protected peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)]
  }

  protected next(): Token {
    return this.tokens[this.pos++]
  }

  protected check(type: TokenType): boolean {
    return this.peek().type === type
  }

  protected match(type: TokenType): Token | null {
    if (!this.check(type)) return null
    return this.next()
  }
}

// Expression grammar. Switch, if and for as expressions need statement parsing, so Parser supplies them.
export abstract class ExprParser extends ParserBase {
  protected abstract parseSwitch(): Expr
  protected abstract parseIfExpr(): Expr
  protected abstract parseForExpr(): Expr

  protected parseExpr(): Expr {
    const cond = this.parseOr()
    if (this.match(TokenType.Question)) {
      const then = this.parseExpr()
      if (!this.match(TokenType.Colon)) throw new Error('Expected ":" in ternary expression')
      const els = this.parseExpr()
      return { kind: 'ternary', cond, then, else: els }
    }
    return cond
  }

  protected parseOr(): Expr {
    let left = this.parseAnd()
    while (this.match(TokenType.Or)) {
      const right = this.parseAnd()
      left = { kind: 'binary', op: 'or', left, right }
    }
    return left
  }

  protected parseAnd(): Expr {
    let left = this.parseEquality()
    while (this.match(TokenType.And)) {
      const right = this.parseEquality()
      left = { kind: 'binary', op: 'and', left, right }
    }
    return left
  }

  protected parseEquality(): Expr {
    let left = this.parseRelational()
    while (this.check(TokenType.Eq) || this.check(TokenType.Ne)) {
      const op = this.next().type === TokenType.Eq ? '==' : '!='
      const right = this.parseRelational()
      left = { kind: 'binary', op, left, right }
    }
    return left
  }

  protected parseRelational(): Expr {
    let left = this.parseAdditive()
    while (
      this.check(TokenType.Lt) ||
      this.check(TokenType.Gt) ||
      this.check(TokenType.Le) ||
      this.check(TokenType.Ge)
    ) {
      const type = this.next().type
      const op =
        type === TokenType.Lt
          ? '<'
          : type === TokenType.Gt
            ? '>'
            : type === TokenType.Le
              ? '<='
              : '>='
      const right = this.parseAdditive()
      left = { kind: 'binary', op, left, right }
    }
    return left
  }

  protected parseAdditive(): Expr {
    let left = this.parseMultiplicative()
    while (this.check(TokenType.Plus) || this.check(TokenType.Minus)) {
      const op = this.next().type === TokenType.Plus ? '+' : '-'
      const right = this.parseMultiplicative()
      left = { kind: 'binary', op, left, right }
    }
    return left
  }

  protected parseMultiplicative(): Expr {
    let left = this.parseUnary()
    while (
      this.check(TokenType.Star) ||
      this.check(TokenType.Slash) ||
      this.check(TokenType.Percent)
    ) {
      const t = this.next().type
      const op = t === TokenType.Star ? '*' : t === TokenType.Slash ? '/' : '%'
      const right = this.parseUnary()
      left = { kind: 'binary', op, left, right }
    }
    return left
  }

  protected parseUnary(): Expr {
    if (this.match(TokenType.Bang)) {
      return { kind: 'unary', op: 'not', expr: this.parseUnary() }
    }
    if (this.match(TokenType.Minus)) {
      return {
        kind: 'binary',
        op: '*',
        left: { kind: 'number', value: -1 },
        right: this.parseUnary()
      }
    }
    return this.parsePostfix()
  }

  protected parsePostfix(): Expr {
    let expr = this.parsePrimary()
    if (
      expr.kind === 'ident' &&
      this.check(TokenType.Lt) &&
      this.peek(1).type === TokenType.Ident &&
      this.peek(2).type === TokenType.Gt &&
      this.peek(3).type === TokenType.LParen
    ) {
      this.next()
      this.next()
      this.next() // generic argument: array.new<T>(...)
    }
    while (this.check(TokenType.LParen) && expr.kind === 'ident') {
      const callee = expr.name
      this.next()
      const args: Expr[] = []
      const named: Record<string, Expr> = {}
      const one = () => {
        if (this.check(TokenType.Ident) && this.peek(1).type === TokenType.Assign) {
          const key = this.next().value
          this.next()
          named[key] = this.parseExpr()
        } else args.push(this.parseExpr())
      }
      if (!this.check(TokenType.RParen)) {
        one()
        while (this.match(TokenType.Comma)) one()
      }
      if (!this.match(TokenType.RParen)) throw new Error('Expected ")" after call arguments')
      let callee2 = callee
      const mm = /^(.*)\.(get|set|push|size|last|remove|pop|first)$/.exec(callee)
      const dm = /^(.*)\.(set_\w+|delete)$/.exec(callee)
      if (mm && mm[1] !== 'array') {
        callee2 = 'array.' + mm[2]
        args.unshift({ kind: 'ident', name: mm[1] })
      } else if (
        dm &&
        dm[1] !== 'box' &&
        dm[1] !== 'line' &&
        dm[1] !== 'label' &&
        dm[1] !== 'polyline'
      ) {
        callee2 = 'draw.' + dm[2]
        args.unshift({ kind: 'ident', name: dm[1] })
      } else if (/^array\.new_\w+$/.test(callee)) callee2 = 'array.new'
      else if (callee.startsWith('math.') && callee !== 'math.log') callee2 = callee.slice(5)
      expr = {
        kind: 'call',
        callee: callee2,
        args,
        named: Object.keys(named).length ? named : undefined
      }
    }
    for (;;) {
      if (this.check(TokenType.Dot)) {
        expr = this.parseDot(expr)
        continue
      }
      if (!this.check(TokenType.LBracket) || this.newlineBeforeCurrent()) break
      this.next()
      const index = this.parseExpr()
      if (!this.match(TokenType.RBracket)) throw new Error('Expected "]" after index')
      expr = { kind: 'index', target: expr, index }
    }
    return expr
  }

  protected parseDot(target: Expr): Expr {
    this.next()
    const t = this.next()
    if (t.type !== TokenType.Ident) throw new Error(`Expected a name after "." at ${t.pos}`)
    if (!this.check(TokenType.LParen)) {
      let e: Expr = target
      for (const f of t.value.split('.')) e = { kind: 'member', target: e, field: f }
      return e
    }
    this.next()
    const args: Expr[] = [target]
    const named: Record<string, Expr> = {}
    const one = () => {
      if (this.check(TokenType.Ident) && this.peek(1).type === TokenType.Assign) {
        const key = this.next().value
        this.next()
        named[key] = this.parseExpr()
      } else args.push(this.parseExpr())
    }
    if (!this.check(TokenType.RParen)) {
      one()
      while (this.match(TokenType.Comma)) one()
    }
    if (!this.match(TokenType.RParen)) throw new Error('Expected ")" after call arguments')
    const name = t.value
    let callee: string
    if (
      /^(get|set|push|size|last|remove|pop|first|shift|clear|sum|avg|min|max|includes|indexof|insert|unshift|reverse|copy|slice|concat)$/.test(
        name
      )
    )
      callee = 'array.' + name
    else if (/^(set_\w+|delete)$/.test(name)) callee = 'draw.' + name
    else throw new Error(`Unknown method "${name}" at ${t.pos}`)
    return {
      kind: 'call',
      callee,
      args,
      named: Object.keys(named).length ? named : undefined
    }
  }

  protected parsePrimary(): Expr {
    const tok = this.next()
    switch (tok.type) {
      case TokenType.Number:
        return { kind: 'number', value: parseFloat(tok.value) }
      case TokenType.String:
        return { kind: 'string', value: tok.value }
      case TokenType.Ident:
        if (
          tok.value === 'switch' &&
          this.peek().type !== TokenType.LParen &&
          this.peek().type !== TokenType.Assign
        )
          return this.parseSwitch()
        return { kind: 'ident', name: tok.value }
      case TokenType.True:
        return { kind: 'number', value: 1 }
      case TokenType.False:
        return { kind: 'number', value: 0 }
      case TokenType.Log: {
        this.match(TokenType.LParen)
        const args: Expr[] = []
        if (!this.check(TokenType.RParen)) {
          args.push(this.parseExpr())
          while (this.match(TokenType.Comma)) args.push(this.parseExpr())
        }
        if (!this.match(TokenType.RParen)) throw new Error('Expected ")" after log arguments')
        return { kind: 'call', callee: 'log', args }
      }
      case TokenType.LParen: {
        const expr = this.parseExpr()
        if (!this.match(TokenType.RParen)) throw new Error('Expected ")" to close parenthesis')
        return expr
      }
      case TokenType.If:
        return this.parseIfExpr()
      case TokenType.For:
        return this.parseForExpr()
      case TokenType.LBracket: {
        const items: Expr[] = []
        if (!this.check(TokenType.RBracket)) {
          items.push(this.parseExpr())
          while (this.match(TokenType.Comma)) items.push(this.parseExpr())
        }
        if (!this.match(TokenType.RBracket)) throw new Error('Expected "]" to close array')
        return { kind: 'array', items }
      }
      default:
        throw new Error(`Unexpected token "${tok.value}" at ${tok.pos}`)
    }
  }
}
