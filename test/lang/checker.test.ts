import { describe, expect, it } from 'vitest'
import { parse } from '../../packages/plusscript-lang/src/parser'
import { check } from '../../packages/plusscript-lang/src/typechecker'

const NL = String.fromCharCode(10)
const lines = (...l: string[]) => l.join(NL) + NL
const run = (src: string) => check(parse(src))

describe('checker: names', () => {
  it('accepts a name assigned earlier', () => {
    expect(() => run(lines('x = 1', 'y = x + 1'))).not.toThrow()
  })
  it('accepts a var declaration', () => {
    expect(() => run(lines('var s = 0', 's = s + 1'))).not.toThrow()
  })
  it('rejects an undefined name', () => {
    expect(() => run('y = x + 1')).toThrow('Undefined variable "x"')
  })
  it('rejects use before assignment', () => {
    expect(() => run(lines('y = x', 'x = 1'))).toThrow('Undefined variable "x"')
  })
  it.each(['close', 'high', 'bar_index', 'na', 'color.red', 'strategy.long'])(
    'accepts the built-in %s',
    (name) => {
      expect(() => run('y = ' + name)).not.toThrow()
    }
  )
  it('declares the loop variable of a for loop', () => {
    expect(() => run(lines('for i = 1 to 3', '  x = i'))).not.toThrow()
  })
  it('declares tuple names', () => {
    expect(() => run(lines('[a, b] = f()', 'x = a + b'))).not.toThrow()
  })
  it('rejects assigning an element of an undefined array', () => {
    expect(() => run('a[0] = 1')).toThrow('Undefined variable "a"')
  })
})

describe('checker: functions', () => {
  it('rejects a duplicate function', () => {
    expect(() => run(lines('fn f(a) { return a }', 'fn f(b) { return b }'))).toThrow(
      'Function "f" is already defined'
    )
  })
  it('rejects too many arguments', () => {
    expect(() => run(lines('fn f(a) { return a }', 'x = f(1, 2)'))).toThrow(
      'f() takes at most 1 argument(s)'
    )
  })
  it('allows fewer arguments than parameters', () => {
    expect(() => run(lines('fn f(a, b) { return a }', 'x = f(1)'))).not.toThrow()
  })
  it('lets a function use its parameters', () => {
    expect(() => run('fn f(a) { return a * 2 }')).not.toThrow()
  })
  it('keeps parameters out of the outer scope', () => {
    expect(() => run(lines('fn f(a) { return a }', 'x = a'))).toThrow('Undefined variable "a"')
  })
})
