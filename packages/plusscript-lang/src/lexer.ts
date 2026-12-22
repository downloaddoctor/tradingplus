export enum TokenType {
  Number,
  Ident,
  String,
  LParen,
  RParen,
  LBrace,
  RBrace,
  LBracket,
  RBracket,
  Assign,
  Plus,
  Minus,
  Star,
  Slash,
  Percent,
  Bang,
  Comma,
  Lt,
  Gt,
  Le,
  Ge,
  Eq,
  Ne,
  Var,
  For,
  To,
  Plot,
  If,
  Else,
  While,
  Break,
  Continue,
  Fn,
  Return,
  True,
  False,
  And,
  Or,
  Log,
  ColonAssign,
  PlusAssign,
  MinusAssign,
  StarAssign,
  SlashAssign,
  PercentAssign,
  Question,
  Colon,
  Arrow,
  Dot,
  Eof
}

export interface Token {
  type: TokenType
  value: string
  pos: number
}

const KEYWORDS: Record<string, TokenType> = {
  var: TokenType.Var,
  for: TokenType.For,
  to: TokenType.To,
  plot: TokenType.Plot,
  if: TokenType.If,
  else: TokenType.Else,
  while: TokenType.While,
  break: TokenType.Break,
  continue: TokenType.Continue,
  fn: TokenType.Fn,
  return: TokenType.Return,
  true: TokenType.True,
  false: TokenType.False,
  not: TokenType.Bang,
  and: TokenType.And,
  or: TokenType.Or,
  log: TokenType.Log
}

export function tokenize(src: string): Token[] {
  const tokens: Token[] = []
  let i = 0

  while (i < src.length) {
    const ch = src[i]

    if (ch === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++
      continue
    }

    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2)
      if (end === -1) throw new Error(`Unterminated comment at ${i}`)
      i = end + 2
      continue
    }

    if (/\s/.test(ch) || ch === ';') {
      i++
      continue
    }

    if (/[0-9]/.test(ch)) {
      let j = i
      while (j < src.length && /[0-9.]/.test(src[j])) j++
      if (/[eE]/.test(src[j] ?? '') && /[0-9]|[+-][0-9]/.test(src.slice(j + 1, j + 3))) {
        j += 2
        while (j < src.length && /[0-9]/.test(src[j])) j++
      }
      tokens.push({ type: TokenType.Number, value: src.slice(i, j), pos: i })
      i = j
      continue
    }

    if (/[A-Za-z_]/.test(ch)) {
      let j = i
      // Dotted names (ta.sma, input.int) lex as one identifier.
      while (
        j < src.length &&
        (/[A-Za-z0-9_]/.test(src[j]) || (src[j] === '.' && /[A-Za-z_]/.test(src[j + 1] ?? '')))
      )
        j++
      const word = src.slice(i, j)
      tokens.push({
        type: KEYWORDS[word] ?? TokenType.Ident,
        value: word,
        pos: i
      })
      i = j
      continue
    }

    if (ch === '#') {
      let j = i + 1
      while (j < src.length && /[0-9A-Fa-f]/.test(src[j])) j++
      const n = j - i - 1
      if (n !== 6 && n !== 8) throw new Error(`Invalid hex color at ${i}`)
      tokens.push({ type: TokenType.String, value: src.slice(i, j), pos: i })
      i = j
      continue
    }

    if (ch === '"' || ch === "'") {
      const quote = ch
      let j = i + 1
      let sv = ''
      const BS = String.fromCharCode(92)
      while (j < src.length && src[j] !== quote) {
        if (src[j] === BS && j + 1 < src.length) {
          const nx = src[j + 1]
          if (nx === 'n') sv += '\n'
          else if (nx === 't') sv += '\t'
          else if (nx === BS || nx === '"' || nx === "'") sv += nx
          else sv += BS + nx
          j += 2
          continue
        }
        sv += src[j]
        j++
      }
      if (j >= src.length) throw new Error(`Unterminated string at ${i}`)
      tokens.push({
        type: TokenType.String,
        value: sv,
        pos: i
      })
      i = j + 1
      continue
    }

    const two = src.slice(i, i + 2)
    if (two === ':=') {
      tokens.push({ type: TokenType.ColonAssign, value: two, pos: i })
      i += 2
      continue
    }
    if (two === '+=') {
      tokens.push({ type: TokenType.PlusAssign, value: two, pos: i })
      i += 2
      continue
    }
    if (two === '-=') {
      tokens.push({ type: TokenType.MinusAssign, value: two, pos: i })
      i += 2
      continue
    }
    if (two === '*=') {
      tokens.push({ type: TokenType.StarAssign, value: two, pos: i })
      i += 2
      continue
    }
    if (two === '/=') {
      tokens.push({ type: TokenType.SlashAssign, value: two, pos: i })
      i += 2
      continue
    }
    if (two === '%=') {
      tokens.push({ type: TokenType.PercentAssign, value: two, pos: i })
      i += 2
      continue
    }
    if (two === '=>') {
      tokens.push({ type: TokenType.Arrow, value: two, pos: i })
      i += 2
      continue
    }
    if (two === '<=') {
      tokens.push({ type: TokenType.Le, value: two, pos: i })
      i += 2
      continue
    }
    if (two === '>=') {
      tokens.push({ type: TokenType.Ge, value: two, pos: i })
      i += 2
      continue
    }
    if (two === '==') {
      tokens.push({ type: TokenType.Eq, value: two, pos: i })
      i += 2
      continue
    }
    if (two === '!=') {
      tokens.push({ type: TokenType.Ne, value: two, pos: i })
      i += 2
      continue
    }

    switch (ch) {
      case '(':
        tokens.push({ type: TokenType.LParen, value: ch, pos: i })
        break
      case ')':
        tokens.push({ type: TokenType.RParen, value: ch, pos: i })
        break
      case '[':
        tokens.push({ type: TokenType.LBracket, value: ch, pos: i })
        break
      case ']':
        tokens.push({ type: TokenType.RBracket, value: ch, pos: i })
        break
      case '{':
        tokens.push({ type: TokenType.LBrace, value: ch, pos: i })
        break
      case '}':
        tokens.push({ type: TokenType.RBrace, value: ch, pos: i })
        break
      case '=':
        tokens.push({ type: TokenType.Assign, value: ch, pos: i })
        break
      case '+':
        tokens.push({ type: TokenType.Plus, value: ch, pos: i })
        break
      case '-':
        tokens.push({ type: TokenType.Minus, value: ch, pos: i })
        break
      case '*':
        tokens.push({ type: TokenType.Star, value: ch, pos: i })
        break
      case '/':
        tokens.push({ type: TokenType.Slash, value: ch, pos: i })
        break
      case '%':
        tokens.push({ type: TokenType.Percent, value: ch, pos: i })
        break
      case '!':
        tokens.push({ type: TokenType.Bang, value: ch, pos: i })
        break
      case '?':
        tokens.push({ type: TokenType.Question, value: ch, pos: i })
        break
      case ':':
        tokens.push({ type: TokenType.Colon, value: ch, pos: i })
        break
      case '.':
        tokens.push({ type: TokenType.Dot, value: ch, pos: i })
        break
      case ',':
        tokens.push({ type: TokenType.Comma, value: ch, pos: i })
        break
      case '<':
        tokens.push({ type: TokenType.Lt, value: ch, pos: i })
        break
      case '>':
        tokens.push({ type: TokenType.Gt, value: ch, pos: i })
        break
      default:
        throw new Error(`Unexpected character "${ch}" at ${i}`)
    }
    i++
  }

  tokens.push({ type: TokenType.Eof, value: '', pos: src.length })
  return applyLayout(tokens, src)
}

// Pine-style indentation blocks: a line that opens a block (if/else/for/while, ends with '=>',
// or 'type Name') followed by a deeper-indented line gets synthetic braces around that body.
// Multi-line conditions (e.g. `if a or` / `b` / `c`) keep the block open until the first
// deeper line that does not continue the expression.
function applyLayout(tokens: Token[], src: string): Token[] {
  const out: Token[] = []
  const stack: number[] = []
  let depth = 0
  let lineStart = 0
  let lineCol = 0
  let deferredCol: number | null = null

  const CONTINUE_END = new Set<number>([
    TokenType.Or,
    TokenType.And,
    TokenType.Plus,
    TokenType.Minus,
    TokenType.Star,
    TokenType.Slash,
    TokenType.Percent,
    TokenType.Eq,
    TokenType.Ne,
    TokenType.Lt,
    TokenType.Gt,
    TokenType.Le,
    TokenType.Ge,
    TokenType.Comma,
    TokenType.LParen,
    TokenType.LBracket,
    TokenType.Dot,
    TokenType.Question,
    TokenType.Colon,
    TokenType.Assign,
    TokenType.ColonAssign,
    TokenType.PlusAssign,
    TokenType.MinusAssign,
    TokenType.StarAssign,
    TokenType.SlashAssign,
    TokenType.PercentAssign,
    TokenType.Bang
  ])

  const isOpener = (line: Token[]): boolean => {
    if (line.length === 0) return false
    const first = line[0]
    const last = line[line.length - 1]
    if (last.type === TokenType.LBrace) return false
    if (last.type === TokenType.Arrow) return true
    if (
      first.type === TokenType.If ||
      first.type === TokenType.Else ||
      first.type === TokenType.For ||
      first.type === TokenType.While
    )
      return true
    if (first.type === TokenType.Ident && first.value === 'switch' && line.length >= 2) return true
    return (
      first.type === TokenType.Ident &&
      (first.value === 'type' || first.value === 'enum') &&
      line.length === 2 &&
      line[1].type === TokenType.Ident
    )
  }
  for (let k = 0; k < tokens.length; k++) {
    const tok = tokens[k]
    const prev = k > 0 ? tokens[k - 1] : undefined
    const nl = !prev || src.slice(prev.pos, tok.pos).includes('\n')
    if (nl && depth === 0) {
      const col = tok.pos - (src.lastIndexOf('\n', tok.pos - 1) + 1)
      const lineTokens = out.slice(lineStart)
      const prevOpener = isOpener(lineTokens)
      const prevCont = CONTINUE_END.has(lineTokens[lineTokens.length - 1]?.type ?? -1)

      if (tok.type === TokenType.Eof) {
        while (stack.length) {
          stack.pop()
          out.push({ type: TokenType.RBrace, value: '}', pos: tok.pos })
        }
      } else {
        while (stack.length && col < stack[stack.length - 1]) {
          stack.pop()
          out.push({ type: TokenType.RBrace, value: '}', pos: tok.pos })
        }
        if (!prevCont) {
          if (prevOpener && col > lineCol) {
            stack.push(col)
            out.push({ type: TokenType.LBrace, value: '{', pos: tok.pos })
          } else if (deferredCol !== null && col > deferredCol) {
            stack.push(col)
            out.push({ type: TokenType.LBrace, value: '{', pos: tok.pos })
          }
          deferredCol = null
        } else {
          if (prevOpener && deferredCol === null) deferredCol = lineCol
        }
      }
      lineStart = out.length
      lineCol = col
    }
    if (tok.type === TokenType.LParen || tok.type === TokenType.LBracket) depth++
    else if (tok.type === TokenType.RParen || tok.type === TokenType.RBracket)
      depth = Math.max(0, depth - 1)
    out.push(tok)
  }
  return out
}
