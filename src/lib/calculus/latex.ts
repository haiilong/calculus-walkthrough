// Render an Expr as LaTeX. Keeps parens minimal by tracking the precedence
// of the parent context.
//
// Pass `highlightPath` to colour a specific sub-expression in accent blue
// (\textcolor). The path is a sequence of child indices from the root:
//   add/mul  → index into terms/factors
//   neg/fn/derivOp/intOp → 0 (into arg)
//   div      → 0 = num, 1 = den
//   pow      → 0 = base, 1 = exp
// This gives exact, position-based identification so duplicate literals
// (like num(1)) never get the wrong node highlighted.

import type { Expr } from './ast'

// Precedence levels (higher binds tighter)
const P_ADD = 1
const P_MUL = 2
const P_NEG = 3
const P_POW = 4
const P_ATOM = 5

const HIGHLIGHT_COLOR = '#3b82f6'

function precedence(e: Expr): number {
  switch (e.kind) {
    case 'add': return P_ADD
    case 'mul': return P_MUL
    case 'div': return P_ATOM   // \frac{}{} renders as a self-contained box
    case 'neg': return P_NEG
    case 'pow': return P_POW
    default: return P_ATOM
  }
}

function paren(s: string): string { return `\\left(${s}\\right)` }

function startsWithDigit(e: Expr): boolean {
  switch (e.kind) {
    case 'num': return e.value >= 0
    case 'mul': return e.factors.length > 0 && startsWithDigit(e.factors[0]!)
    case 'pow': return startsWithDigit(e.base)
    default: return false
  }
}
function endsWithDigit(e: Expr): boolean {
  switch (e.kind) {
    case 'num': return true
    case 'mul': return e.factors.length > 0 && endsWithDigit(e.factors[e.factors.length - 1]!)
    default: return false
  }
}

function fmtNum(value: number): string {
  if (Number.isInteger(value)) return String(value)
  return parseFloat(value.toFixed(10)).toString()
}

const FN_TO_LATEX: Record<string, string> = {
  sin: '\\sin', cos: '\\cos', tan: '\\tan',
  sec: '\\sec', csc: '\\csc', cot: '\\cot',
  asin: '\\arcsin', acos: '\\arccos', atan: '\\arctan',
  ln: '\\ln', log: '\\log',
  exp: '\\exp',
  sqrt: '\\sqrt',  // handled specially below
  abs: '',         // handled specially below
}

export function toLatex(e: Expr, parentPrec = 0, highlightPath?: number[]): string {
  function pathEq(p: number[]): boolean {
    if (!highlightPath) return false
    if (p.length !== highlightPath.length) return false
    return p.every((v, i) => v === highlightPath[i])
  }

  // Render node `e` at tree position `path`. Wraps with highlight colour when
  // path matches highlightPath (exact position, not value search).
  function go(e: Expr, p: number, path: number[]): string {
    const s = render(e, p, path)
    return pathEq(path) ? `\\textcolor{${HIGHLIGHT_COLOR}}{${s}}` : s
  }

  function render(e: Expr, p: number, path: number[]): string {
    const prec = precedence(e)
    const wrap = (s: string) => prec < p ? paren(s) : s

    switch (e.kind) {
      case 'num':
        return e.value < 0 ? wrap(fmtNum(e.value)) : fmtNum(e.value)
      case 'const':
        return e.name === 'pi' ? '\\pi' : 'e'
      case 'var':
        return e.name
      case 'deriv':
        return `\\frac{d${e.varName}}{dx}`
      case 'neg':
        return wrap(`-${go(e.arg, P_MUL, [...path, 0])}`)
      case 'add': {
        let out = ''
        e.terms.forEach((t, i) => {
          const ti = [...path, i]
          if (t.kind === 'neg') {
            // Render as subtraction: pass path into the neg's arg
            const inner = t.arg.kind === 'add'
              ? paren(go(t.arg, 0, [...ti, 0]))
              : go(t.arg, P_MUL, [...ti, 0])
            out += i === 0 ? `-${inner}` : ` - ${inner}`
          } else if (t.kind === 'num' && t.value < 0) {
            out += i === 0 ? fmtNum(t.value) : ` - ${fmtNum(-t.value)}`
          } else {
            out += i === 0 ? go(t, P_ADD, ti) : ` + ${go(t, P_ADD, ti)}`
          }
        })
        return wrap(out)
      }
      case 'mul': {
        let out = ''
        e.factors.forEach((f, i) => {
          const fi = [...path, i]
          // Non-leading neg(...) factors must be parenthesised so they don't
          // look like subtraction: "x (-sin x)" not "x -sin x".
          const part = i > 0 && f.kind === 'neg'
            ? paren(go(f, 0, fi))
            : go(f, P_MUL, fi)
          if (i === 0) { out += part; return }
          const prev = e.factors[i - 1]!
          const needsCdot = endsWithDigit(prev) && startsWithDigit(f)
          out += needsCdot ? ` \\cdot ${part}` : ` ${part}`
        })
        return wrap(out)
      }
      case 'div':
        return `\\frac{${go(e.num, 0, [...path, 0])}}{${go(e.den, 0, [...path, 1])}}`
      case 'pow': {
        const baseNeedsParens =
          e.base.kind !== 'num' && e.base.kind !== 'var' &&
          e.base.kind !== 'const' && e.base.kind !== 'fn'
        const baseStr = baseNeedsParens
          ? paren(go(e.base, 0, [...path, 0]))
          : go(e.base, P_ATOM, [...path, 0])
        const expStr = go(e.exp, 0, [...path, 1])
        return wrap(`${baseStr}^{${expStr}}`)
      }
      case 'fn': {
        if (e.name === 'sqrt') return `\\sqrt{${go(e.arg, 0, [...path, 0])}}`
        if (e.name === 'abs')  return `\\left|${go(e.arg, 0, [...path, 0])}\\right|`
        const cmd = FN_TO_LATEX[e.name] ?? `\\operatorname{${e.name}}`
        return `${cmd}\\!${paren(go(e.arg, 0, [...path, 0]))}`
      }
      case 'derivOp':
        return `\\frac{d}{d${e.varName}}\\!${paren(go(e.arg, 0, [...path, 0]))}`
      case 'intOp':
        return `\\int ${go(e.arg, P_MUL, [...path, 0])}\\,d${e.varName}`
    }
  }

  return go(e, parentPrec, [])
}
