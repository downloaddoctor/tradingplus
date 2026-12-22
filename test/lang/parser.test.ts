import { describe, expect, it } from 'vitest'
import { parse } from '../../packages/plusscript-lang/src/parser'
import { execute } from '../../packages/plusscript-lang/src/index'
import type { Expr, Stmt } from '../../packages/plusscript-lang/src/ast'

const NL = String.fromCharCode(10)
const lines = (...l: string[]) => l.join(NL) + NL
const stmts = (src: string): Stmt[] => parse(src).body
const rhs = (src: string): Expr => {
  const s = stmts(src)[0]
  if (s.kind !== 'assign') throw new Error('expected an assignment, got ' + s.kind)
  return s.expr
}
const num = (value: number) => ({ kind: 'number', value })
const id = (name: string) => ({ kind: 'ident', name })
const bin = (op: string, left: unknown, right: unknown) => ({ kind: 'binary', op, left, right })

describe('parser: expressions and precedence', () => {
  it('parses a number literal', () => {
    expect(stmts('x = 5')).toEqual([{ kind: 'assign', name: 'x', expr: num(5) }])
  })
  it('multiplies before adding', () => {
    expect(rhs('x = 1 + 2 * 3')).toEqual(bin('+', num(1), bin('*', num(2), num(3))))
  })
  it('groups with parentheses', () => {
    expect(rhs('x = (1 + 2) * 3')).toEqual(bin('*', bin('+', num(1), num(2)), num(3)))
  })
  it('is left associative', () => {
    expect(rhs('x = a - b - c')).toEqual(bin('-', bin('-', id('a'), id('b')), id('c')))
    expect(rhs('x = a / b % c')).toEqual(bin('%', bin('/', id('a'), id('b')), id('c')))
  })
  it('compares after arithmetic', () => {
    expect(rhs('x = a + 1 < b')).toEqual(bin('<', bin('+', id('a'), num(1)), id('b')))
  })
  it('checks equality below relational operators', () => {
    expect(rhs('x = a < b == c')).toEqual(bin('==', bin('<', id('a'), id('b')), id('c')))
  })
  it('binds and tighter than or', () => {
    expect(rhs('x = a or b and c')).toEqual(bin('or', id('a'), bin('and', id('b'), id('c'))))
  })
  it.each(['<', '>', '<=', '>=', '==', '!='])('parses the operator %s', (op) => {
    expect(rhs('x = a ' + op + ' b')).toEqual(bin(op, id('a'), id('b')))
  })
  it('turns unary minus into a multiplication by -1', () => {
    expect(rhs('x = -y')).toEqual(bin('*', num(-1), id('y')))
  })
  it('parses not', () => {
    expect(rhs('x = not a')).toEqual({ kind: 'unary', op: 'not', expr: id('a') })
  })
  it('maps true and false to 1 and 0', () => {
    expect(rhs('x = true')).toEqual(num(1))
    expect(rhs('x = false')).toEqual(num(0))
  })
  it('parses a string literal', () => {
    expect(rhs("x = 'hi'")).toEqual({ kind: 'string', value: 'hi' })
  })
  it('parses a ternary', () => {
    expect(rhs('x = a ? 1 : 2')).toEqual({
      kind: 'ternary',
      cond: id('a'),
      then: num(1),
      else: num(2)
    })
  })
  it('parses an index', () => {
    expect(rhs('x = close[1]')).toEqual({ kind: 'index', target: id('close'), index: num(1) })
  })
  it('parses an array literal', () => {
    expect(rhs('x = [1, 2]')).toEqual({ kind: 'array', items: [num(1), num(2)] })
  })
})

describe('parser: calls', () => {
  it('parses positional arguments', () => {
    const e = rhs('x = ta.sma(close, 20)')
    expect(e).toMatchObject({ kind: 'call', callee: 'ta.sma', args: [id('close'), num(20)] })
  })
  it('parses named arguments', () => {
    const e = rhs('x = f(a, k = 2)')
    expect(e).toMatchObject({ kind: 'call', callee: 'f', args: [id('a')], named: { k: num(2) } })
  })
  it('parses a call with no arguments', () => {
    expect(rhs('x = f()')).toMatchObject({ kind: 'call', callee: 'f', args: [] })
  })
  it('strips the math prefix but keeps math.log', () => {
    expect(rhs('x = math.abs(y)')).toMatchObject({ callee: 'abs' })
    expect(rhs('x = math.log(y)')).toMatchObject({ callee: 'math.log' })
  })
  it('normalises typed array constructors', () => {
    expect(rhs('x = array.new_float(3)')).toMatchObject({ callee: 'array.new' })
  })
  it('rewrites a method call into an array call with the receiver first', () => {
    const s = stmts('a.push(1)')[0]
    expect(s).toMatchObject({
      kind: 'expr',
      expr: { kind: 'call', callee: 'array.push', args: [id('a'), num(1)] }
    })
  })
})

describe('parser: statements', () => {
  it('parses := as an assignment', () => {
    expect(stmts('x := 1')).toEqual([{ kind: 'assign', name: 'x', expr: num(1) }])
  })
  it.each([
    ['+=', '+'],
    ['-=', '-'],
    ['*=', '*'],
    ['/=', '/'],
    ['%=', '%']
  ])('desugars %s', (op, bop) => {
    expect(stmts('x ' + op + ' 2')).toEqual([
      { kind: 'assign', name: 'x', expr: bin(bop, id('x'), num(2)) }
    ])
  })
  it('parses a var declaration', () => {
    expect(stmts('var x = 1')[0]).toMatchObject({ kind: 'var', name: 'x' })
  })
  it('parses a tuple assignment', () => {
    expect(stmts('[a, b] = f()')[0]).toMatchObject({ kind: 'tuple', names: ['a', 'b'] })
  })
  it('parses an element assignment', () => {
    expect(stmts('a[0] = 5')[0]).toMatchObject({ kind: 'setindex', name: 'a' })
  })
  it('parses a function declaration', () => {
    const s = stmts(lines('fn add(a, b) {', '  return a + b', '}'))[0]
    expect(s).toMatchObject({ kind: 'fn', name: 'add', params: ['a', 'b'] })
  })
  it('parses if and else blocks from indentation', () => {
    const s = stmts(lines('if a', '  x = 1', 'else', '  x = 2'))[0]
    expect(s).toMatchObject({
      kind: 'if',
      cond: id('a'),
      then: [{ kind: 'assign', name: 'x' }],
      else: [{ kind: 'assign', name: 'x' }]
    })
  })
  it('parses a while loop', () => {
    expect(stmts(lines('while a', '  x = 1'))[0]).toMatchObject({ kind: 'while', cond: id('a') })
  })
  it('parses break and continue', () => {
    const s = stmts(lines('while a', '  if b', '    break', '  continue'))[0]
    expect(s).toMatchObject({ kind: 'while' })
  })
  it('does not treat a bracket on a new line as an index', () => {
    const body = stmts(lines('x = a', '[b, c] = f()'))
    expect(body).toHaveLength(2)
    expect(body[1]).toMatchObject({ kind: 'tuple' })
  })
})

describe('parser: errors', () => {
  it('reports a missing closing parenthesis with the position', () => {
    expect(() => parse('x = (1')).toThrow('Expected ")" to close parenthesis at 6')
  })
  it('reports an unexpected token', () => {
    expect(() => parse('x = )')).toThrow('Unexpected token ")" at 4')
  })
  it('reports a ternary without a colon', () => {
    expect(() => parse('x = a ? b')).toThrow('Expected ":" in ternary expression at 9')
  })
  it('reports a missing closing bracket in an index', () => {
    expect(() => parse('x = a[1')).toThrow('Expected "]" after index')
  })
  it('reports a missing closing bracket in an array literal', () => {
    expect(() => parse('x = [1, 2')).toThrow('Expected "]" to close array')
  })
  it('reports unclosed call arguments', () => {
    expect(() => parse('x = f(1')).toThrow('Expected ")" after call arguments')
  })
  it('converts the position into line and column through execute', () => {
    expect(() => execute('a = 1' + NL + 'x = (1')).toThrow('line 2, col 7')
  })
})
