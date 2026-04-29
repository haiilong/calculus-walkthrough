// Recursive-descent parser for math expressions.
//
// Grammar (loosely):
//   expr    := term (('+' | '-') term)*
//   term    := unary (implicit-mul | ('*' | '/') unary)*
//   unary   := ('-' | '+')? power
//   power   := atom ('^' unary)?           // right-associative
//   atom    := number | var | const | func '(' expr ')' | '(' expr ')'
//
// Implicit multiplication is inserted between two atoms with no operator
// between them: 2x, 2sin(x), (x+1)(x-1), x sin(x).

import type { Expr, FnName } from './ast'
import { add, cst, div, fn, mul, neg, num, pow, v } from './ast'

const FUNC_NAMES: FnName[] = [
  'asin', 'acos', 'atan',
  'sin', 'cos', 'tan', 'sec', 'csc', 'cot',
  'sqrt', 'abs', 'exp', 'ln', 'log',
]
// sort longest first so the longest match wins (asin before sin)
const FUNC_NAMES_SORTED = [...FUNC_NAMES].sort((a, b) => b.length - a.length)

const CONSTS = ['pi', 'e'] as const
const CONSTS_SORTED = [...CONSTS].sort((a, b) => b.length - a.length)

type TokenKind =
  | 'num' | 'var' | 'fn' | 'const'
  | '+' | '-' | '*' | '/' | '^'
  | '(' | ')' | ',' | '=' | 'eof'

interface Token {
  kind: TokenKind
  value: string
  start: number
}

export class ParseError extends Error {
  position: number
  constructor(message: string, position: number) {
    super(message)
    this.position = position
  }
}

function tokenize(src: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  const n = src.length
  const isDigit = (c: string) => c >= '0' && c <= '9'
  const isAlpha = (c: string) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')

  while (i < n) {
    const c = src[i]!
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue }

    // numbers (with optional decimal)
    if (isDigit(c) || (c === '.' && i + 1 < n && isDigit(src[i + 1]!))) {
      const start = i
      while (i < n && isDigit(src[i]!)) i++
      if (i < n && src[i] === '.') {
        i++
        while (i < n && isDigit(src[i]!)) i++
      }
      tokens.push({ kind: 'num', value: src.slice(start, i), start })
      continue
    }

    if (isAlpha(c)) {
      const start = i
      // Try longest match against function names first.
      let matched: string | null = null
      for (const name of FUNC_NAMES_SORTED) {
        if (src.startsWith(name, i)) {
          // ensure boundary: next char isn't a letter (so 'sinh' won't match 'sin')
          const next = src[i + name.length]
          if (next === undefined || !isAlpha(next)) {
            matched = name
            break
          }
        }
      }
      if (matched) {
        tokens.push({ kind: 'fn', value: matched, start })
        i += matched.length
        continue
      }
      // Then constants.
      let matchedConst: string | null = null
      for (const name of CONSTS_SORTED) {
        if (src.startsWith(name, i)) {
          const next = src[i + name.length]
          if (next === undefined || !isAlpha(next)) {
            matchedConst = name
            break
          }
        }
      }
      if (matchedConst) {
        tokens.push({ kind: 'const', value: matchedConst, start })
        i += matchedConst.length
        continue
      }
      // Otherwise: single-letter variable. This makes "xy" parse as x*y,
      // matching standard math convention.
      tokens.push({ kind: 'var', value: c, start })
      i++
      continue
    }

    if ('+-*/^()=,'.includes(c)) {
      tokens.push({ kind: c as TokenKind, value: c, start: i })
      i++
      continue
    }

    throw new ParseError(`Unexpected character "${c}"`, i)
  }
  tokens.push({ kind: 'eof', value: '', start: n })
  return tokens
}

class Parser {
  private pos = 0
  constructor(private tokens: Token[]) {}

  private peek(offset = 0): Token { return this.tokens[this.pos + offset]! }
  private eat(kind: TokenKind): Token {
    const t = this.peek()
    if (t.kind !== kind) {
      throw new ParseError(`Expected "${kind}" but got "${t.value || t.kind}"`, t.start)
    }
    this.pos++
    return t
  }
  private match(...kinds: TokenKind[]): Token | null {
    const t = this.peek()
    if (kinds.includes(t.kind)) { this.pos++; return t }
    return null
  }

  parseTopLevel(): { lhs: Expr; rhs?: Expr } {
    const lhs = this.parseExpr()
    if (this.peek().kind === '=') {
      this.eat('=')
      const rhs = this.parseExpr()
      this.eat('eof')
      return { lhs, rhs }
    }
    this.eat('eof')
    return { lhs }
  }

  private parseExpr(): Expr {
    let left = this.parseTerm()
    while (true) {
      const t = this.peek()
      if (t.kind === '+') {
        this.pos++
        const right = this.parseTerm()
        left = add(left, right)
      } else if (t.kind === '-') {
        this.pos++
        const right = this.parseTerm()
        left = add(left, neg(right))
      } else break
    }
    return left
  }

  private parseTerm(): Expr {
    let left = this.parseUnary()
    while (true) {
      const t = this.peek()
      if (t.kind === '*') {
        this.pos++
        left = mul(left, this.parseUnary())
      } else if (t.kind === '/') {
        this.pos++
        left = div(left, this.parseUnary())
      } else if (this.startsAtom(t)) {
        // implicit multiplication: 2x, 2sin(x), (x+1)(x-1)
        left = mul(left, this.parseUnary())
      } else break
    }
    return left
  }

  private startsAtom(t: Token): boolean {
    return t.kind === 'num' || t.kind === 'var' || t.kind === 'fn'
        || t.kind === 'const' || t.kind === '('
  }

  private parseUnary(): Expr {
    if (this.match('+')) return this.parseUnary()
    if (this.match('-')) return neg(this.parseUnary())
    return this.parsePower()
  }

  private parsePower(): Expr {
    const base = this.parseAtom()
    if (this.match('^')) {
      const exp = this.parseUnary()  // right-associative
      return pow(base, exp)
    }
    return base
  }

  private parseAtom(): Expr {
    const t = this.peek()
    if (t.kind === 'num') {
      this.pos++
      return num(parseFloat(t.value))
    }
    if (t.kind === 'var') {
      this.pos++
      return v(t.value)
    }
    if (t.kind === 'const') {
      this.pos++
      return cst(t.value as 'e' | 'pi')
    }
    if (t.kind === 'fn') {
      this.pos++
      this.eat('(')
      const arg = this.parseExpr()
      this.eat(')')
      return fn(t.value as FnName, arg)
    }
    if (t.kind === '(') {
      this.pos++
      const e = this.parseExpr()
      this.eat(')')
      return e
    }
    throw new ParseError(`Unexpected "${t.value || t.kind}"`, t.start)
  }
}

export function parse(src: string): Expr {
  const tokens = tokenize(src)
  const p = new Parser(tokens)
  const r = p.parseTopLevel()
  if (r.rhs !== undefined) {
    throw new ParseError('Use parseEquation() for "=" inputs', 0)
  }
  return r.lhs
}

export function parseEquation(src: string): { lhs: Expr; rhs: Expr } {
  const tokens = tokenize(src)
  const p = new Parser(tokens)
  const r = p.parseTopLevel()
  if (r.rhs === undefined) {
    throw new ParseError('Equation must contain "="', 0)
  }
  return { lhs: r.lhs, rhs: r.rhs }
}
