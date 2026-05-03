// Render an Expr as LaTeX. Keeps parens minimal by tracking the precedence
// of the parent context.

import type { Expr } from './ast'

// Precedence levels (higher binds tighter)
const P_ADD = 1
const P_MUL = 2
const P_NEG = 3
const P_POW = 4
const P_ATOM = 5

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

// Does the LaTeX rendering of e begin with a digit? Needed by the multiplication
// renderer to decide whether to insert \cdot between adjacent factors.
function startsWithDigit(e: Expr): boolean {
  switch (e.kind) {
    case 'num': return e.value >= 0
    case 'mul': return e.factors.length > 0 && startsWithDigit(e.factors[0]!)
    case 'pow': return startsWithDigit(e.base)
    default: return false
  }
}
// Does the LaTeX rendering of e end with a visible digit?
// Note: pow renders as `x^{n}` ending with `}` so it doesn't qualify.
function endsWithDigit(e: Expr): boolean {
  switch (e.kind) {
    case 'num': return true
    case 'mul': return e.factors.length > 0 && endsWithDigit(e.factors[e.factors.length - 1]!)
    default: return false
  }
}

function fmtNum(value: number): string {
  if (Number.isInteger(value)) return String(value)
  // Strip trailing zeros for nicer display.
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

export function toLatex(e: Expr, parentPrec = 0): string {
  const prec = precedence(e)
  const wrap = (s: string) => prec < parentPrec ? paren(s) : s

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
      // Use P_MUL as threshold: only add-nodes need parens (-（a+b) is ambiguous,
      // but -(2x) is not — "-2x" reads fine without brackets).
      return wrap(`-${toLatex(e.arg, P_MUL)}`)
    case 'add': {
      let out = ''
      e.terms.forEach((t, i) => {
        if (t.kind === 'neg') {
          // Force parens when negating a sum, otherwise -(a+b) renders as -a+b.
          const inner = t.arg.kind === 'add'
            ? paren(toLatex(t.arg, 0))
            : toLatex(t.arg, P_MUL)
          out += i === 0 ? `-${inner}` : ` - ${inner}`
        } else if (t.kind === 'num' && t.value < 0) {
          out += i === 0 ? fmtNum(t.value) : ` - ${fmtNum(-t.value)}`
        } else {
          out += i === 0 ? toLatex(t, P_ADD) : ` + ${toLatex(t, P_ADD)}`
        }
      })
      return wrap(out)
    }
    case 'mul': {
      // Insert \cdot whenever juxtaposition would create a digit-digit
      // collision — otherwise "3 \cdot 2 x" reads as "32x" to the eye.
      // We walk into nested muls because (3, mul(2, x)) is structurally
      // different from (3, 2, x) but visually identical.
      const parts = e.factors.map(f => toLatex(f, P_MUL))
      let out = ''
      e.factors.forEach((f, i) => {
        if (i === 0) { out += parts[i]; return }
        const prev = e.factors[i - 1]!
        const needsCdot = endsWithDigit(prev) && startsWithDigit(f)
        out += needsCdot ? ` \\cdot ${parts[i]}` : ` ${parts[i]}`
      })
      return wrap(out)
    }
    case 'div':
      return `\\frac{${toLatex(e.num, 0)}}{${toLatex(e.den, 0)}}`
    case 'pow': {
      // Special-case: e^x, sqrt-as-power, etc.
      const baseStr = toLatex(e.base, P_ATOM)
      const expStr = toLatex(e.exp, 0)
      // Wrap base in parens if it's a compound expression.
      const baseNeedsParens =
        e.base.kind !== 'num' && e.base.kind !== 'var' &&
        e.base.kind !== 'const' && e.base.kind !== 'fn'
      const baseRendered = baseNeedsParens ? paren(toLatex(e.base, 0)) : baseStr
      return wrap(`${baseRendered}^{${expStr}}`)
    }
    case 'fn': {
      if (e.name === 'sqrt') return `\\sqrt{${toLatex(e.arg, 0)}}`
      if (e.name === 'abs') return `\\left|${toLatex(e.arg, 0)}\\right|`
      const cmd = FN_TO_LATEX[e.name] ?? `\\operatorname{${e.name}}`
      // Trig/log functions: render with a thin space then the argument in parens.
      return `${cmd}\\!${paren(toLatex(e.arg, 0))}`
    }
    case 'derivOp':
      return `\\frac{d}{d${e.varName}}\\!${paren(toLatex(e.arg, 0))}`
    case 'intOp':
      return `\\int ${toLatex(e.arg, P_MUL)}\\,d${e.varName}`
  }
}
