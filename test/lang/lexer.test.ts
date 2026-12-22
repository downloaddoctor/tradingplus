import { describe, expect, it } from 'vitest'
import { tokenize, TokenType } from '../../packages/plusscript-lang/src/lexer'

const NL = String.fromCharCode(10)
const BS = String.fromCharCode(92)
const lines = (...l: string[]) => l.join(NL) + NL
const kinds = (s: string) => tokenize(s).map((t) => TokenType[t.type])
const values = (s: string) => tokenize(s).map((t) => t.value)

describe('lexer: numbers', () => {
  it.each(['42', '3.14', '1e5', '2.5e-3', '1E+2'])('lexes %s as one Number', (n) => {
    expect(kinds(n)).toEqual(['Number', 'Eof'])
    expect(values(n)[0]).toBe(n)
  })
  it('splits a number from a following name', () => {
    expect(kinds('1 x')).toEqual(['Number', 'Ident', 'Eof'])
  })
})

describe('lexer: keywords and identifiers', () => {
  it.each([
    ['var', 'Var'],
    ['for', 'For'],
    ['to', 'To'],
    ['plot', 'Plot'],
    ['if', 'If'],
    ['else', 'Else'],
    ['while', 'While'],
    ['break', 'Break'],
    ['continue', 'Continue'],
    ['fn', 'Fn'],
    ['return', 'Return'],
    ['true', 'True'],
    ['false', 'False'],
    ['not', 'Bang'],
    ['and', 'And'],
    ['or', 'Or'],
    ['log', 'Log']
  ])('keyword %s is %s', (word, kind) => {
    expect(kinds(word)).toEqual([kind, 'Eof'])
  })
  it('keeps keyword prefixes as identifiers', () => {
    expect(kinds('variable format')).toEqual(['Ident', 'Ident', 'Eof'])
  })
  it('lexes dotted names as one identifier', () => {
    expect(kinds('ta.sma')).toEqual(['Ident', 'Eof'])
    expect(values('input.int')[0]).toBe('input.int')
  })
  it('lexes a trailing dot separately', () => {
    expect(kinds('a.')).toEqual(['Ident', 'Dot', 'Eof'])
  })
  it('allows underscores and digits after the first character', () => {
    expect(values('_a1_b')[0]).toBe('_a1_b')
  })
})

describe('lexer: operators', () => {
  it.each([
    [':=', 'ColonAssign'],
    ['+=', 'PlusAssign'],
    ['-=', 'MinusAssign'],
    ['*=', 'StarAssign'],
    ['/=', 'SlashAssign'],
    ['%=', 'PercentAssign'],
    ['=>', 'Arrow'],
    ['<=', 'Le'],
    ['>=', 'Ge'],
    ['==', 'Eq'],
    ['!=', 'Ne'],
    ['=', 'Assign'],
    ['+', 'Plus'],
    ['-', 'Minus'],
    ['*', 'Star'],
    ['/', 'Slash'],
    ['%', 'Percent'],
    ['!', 'Bang'],
    ['?', 'Question'],
    [':', 'Colon'],
    ['<', 'Lt'],
    ['>', 'Gt'],
    [',', 'Comma']
  ])('operator %s is %s', (op, kind) => {
    expect(kinds(op)).toEqual([kind, 'Eof'])
  })
  it('lexes brackets', () => {
    expect(kinds('()[]{}')).toEqual([
      'LParen',
      'RParen',
      'LBracket',
      'RBracket',
      'LBrace',
      'RBrace',
      'Eof'
    ])
  })
})

describe('lexer: strings and colors', () => {
  it('lexes double and single quoted strings', () => {
    expect(values('"ab"')[0]).toBe('ab')
    expect(values("'cd'")[0]).toBe('cd')
    expect(kinds('"ab"')).toEqual(['String', 'Eof'])
  })
  it('decodes escapes', () => {
    expect(values('"a' + BS + 'nb"')[0]).toBe('a' + NL + 'b')
    expect(values('"a' + BS + 'tb"')[0]).toBe('a\tb')
    expect(values('"a' + BS + BS + 'b"')[0]).toBe('a' + BS + 'b')
    expect(values('"a' + BS + '"b"')[0]).toBe('a"b')
  })
  it('keeps an unknown escape verbatim', () => {
    expect(values('"' + BS + 'q"')[0]).toBe(BS + 'q')
  })
  it.each(['#ff0000', '#FF000080'])('lexes hex color %s as a String', (c) => {
    expect(kinds(c)).toEqual(['String', 'Eof'])
    expect(values(c)[0]).toBe(c)
  })
})

describe('lexer: trivia', () => {
  it('skips line comments', () => {
    expect(kinds('a // note' + NL + 'b')).toEqual(['Ident', 'Ident', 'Eof'])
  })
  it('skips block comments', () => {
    expect(kinds('a /* x ' + NL + ' y */ b')).toEqual(['Ident', 'Ident', 'Eof'])
  })
  it('skips semicolons and whitespace', () => {
    expect(kinds('a; b')).toEqual(['Ident', 'Ident', 'Eof'])
  })
  it('records token positions', () => {
    expect(tokenize('ab  cd').map((t) => t.pos)).toEqual([0, 4, 6])
  })
})

describe('lexer: errors', () => {
  it('rejects an unterminated string', () => {
    expect(() => tokenize('"abc')).toThrow('Unterminated string at 0')
  })
  it('rejects an unterminated block comment', () => {
    expect(() => tokenize('a /* x')).toThrow('Unterminated comment at 2')
  })
  it('rejects a short hex color', () => {
    expect(() => tokenize('#fff')).toThrow('Invalid hex color at 0')
  })
  it.each(['@', '$', '~'])('rejects the character %s', (c) => {
    expect(() => tokenize(c)).toThrow('Unexpected character "' + c + '" at 0')
  })
})

describe('lexer: indentation layout', () => {
  it('wraps a deeper block after if in braces', () => {
    expect(kinds(lines('if a', '  b'))).toEqual(['If', 'Ident', 'LBrace', 'Ident', 'RBrace', 'Eof'])
  })
  it('does not open a block when the next line is not deeper', () => {
    expect(kinds(lines('if a', 'b'))).toEqual(['If', 'Ident', 'Ident', 'Eof'])
  })
  it('closes nested blocks when indentation drops', () => {
    expect(kinds(lines('if a', '  if b', '    x = 1', '  y = 2', 'z = 3'))).toEqual([
      'If',
      'Ident',
      'LBrace',
      'If',
      'Ident',
      'LBrace',
      'Ident',
      'Assign',
      'Number',
      'RBrace',
      'Ident',
      'Assign',
      'Number',
      'RBrace',
      'Ident',
      'Assign',
      'Number',
      'Eof'
    ])
  })
  it('opens a block after an arrow', () => {
    expect(kinds(lines('f(a) =>', '  a + 1'))).toEqual([
      'Ident',
      'LParen',
      'Ident',
      'RParen',
      'Arrow',
      'LBrace',
      'Ident',
      'Plus',
      'Number',
      'RBrace',
      'Eof'
    ])
  })
  it('ignores indentation inside parentheses', () => {
    expect(kinds(lines('f(a,', '  b)'))).toEqual([
      'Ident',
      'LParen',
      'Ident',
      'Comma',
      'Ident',
      'RParen',
      'Eof'
    ])
  })
  it('does not add braces when the line already ends with one', () => {
    expect(kinds(lines('if a {', '  b', '}'))).toEqual([
      'If',
      'Ident',
      'LBrace',
      'Ident',
      'RBrace',
      'Eof'
    ])
  })
})
