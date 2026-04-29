// Symbolic expression tree.
//
// Design notes:
// - Add and Mul are n-ary so display matches how students read expressions
//   ("3 + x + 2x", not deeply nested binary trees).
// - Div is a separate node from Mul/Pow so we can render fractions and apply
//   the quotient rule without flattening.
// - Deriv is a placeholder for dy/dx used by implicit differentiation.

export type FnName =
  | 'sin' | 'cos' | 'tan' | 'sec' | 'csc' | 'cot'
  | 'asin' | 'acos' | 'atan'
  | 'ln' | 'log' | 'sqrt' | 'abs' | 'exp'

export type Expr =
  | { kind: 'num'; value: number }
  | { kind: 'const'; name: 'e' | 'pi' }
  | { kind: 'var'; name: string }
  | { kind: 'neg'; arg: Expr }
  | { kind: 'add'; terms: Expr[] }
  | { kind: 'mul'; factors: Expr[] }
  | { kind: 'div'; num: Expr; den: Expr }
  | { kind: 'pow'; base: Expr; exp: Expr }
  | { kind: 'fn'; name: FnName; arg: Expr }
  | { kind: 'deriv'; varName: string }
  // Un-evaluated d/dx[…] operator, used during step-by-step rewriting.
  // The walkthrough engine resolves these one at a time.
  | { kind: 'derivOp'; arg: Expr; varName: string }
  // Un-evaluated ∫ … dx operator, same idea.
  | { kind: 'intOp'; arg: Expr; varName: string }

// ─── constructors ─────────────────────────────────────────────────────────
export const num = (value: number): Expr => ({ kind: 'num', value })
export const cst = (name: 'e' | 'pi'): Expr => ({ kind: 'const', name })
export const v = (name: string): Expr => ({ kind: 'var', name })
export const neg = (arg: Expr): Expr => ({ kind: 'neg', arg })
export const add = (...terms: Expr[]): Expr =>
  terms.length === 1 ? terms[0]! : { kind: 'add', terms }
export const mul = (...factors: Expr[]): Expr =>
  factors.length === 1 ? factors[0]! : { kind: 'mul', factors }
export const div = (n: Expr, d: Expr): Expr => ({ kind: 'div', num: n, den: d })
export const pow = (base: Expr, exp: Expr): Expr => ({ kind: 'pow', base, exp })
export const fn = (name: FnName, arg: Expr): Expr => ({ kind: 'fn', name, arg })
export const deriv = (varName = 'y'): Expr => ({ kind: 'deriv', varName })
export const derivOp = (arg: Expr, varName = 'x'): Expr =>
  ({ kind: 'derivOp', arg, varName })
export const intOp = (arg: Expr, varName = 'x'): Expr =>
  ({ kind: 'intOp', arg, varName })

export const ZERO: Expr = num(0)
export const ONE: Expr = num(1)
export const NEG_ONE: Expr = num(-1)

// ─── predicates ───────────────────────────────────────────────────────────
export const isNum = (e: Expr): e is Extract<Expr, { kind: 'num' }> => e.kind === 'num'
export const isVar = (e: Expr): e is Extract<Expr, { kind: 'var' }> => e.kind === 'var'

export function isZero(e: Expr): boolean {
  return e.kind === 'num' && e.value === 0
}
export function isOne(e: Expr): boolean {
  return e.kind === 'num' && e.value === 1
}
export function isInt(e: Expr): e is Extract<Expr, { kind: 'num' }> {
  return e.kind === 'num' && Number.isInteger(e.value)
}

// Does the expression depend on the named variable?
export function dependsOn(e: Expr, name: string): boolean {
  switch (e.kind) {
    case 'num':
    case 'const':
      return false
    case 'var':
      return e.name === name
    case 'deriv':
      // dy/dx depends on x because y is a function of x
      return name === 'x' || e.varName === name
    case 'neg':
      return dependsOn(e.arg, name)
    case 'add':
      return e.terms.some(t => dependsOn(t, name))
    case 'mul':
      return e.factors.some(f => dependsOn(f, name))
    case 'div':
      return dependsOn(e.num, name) || dependsOn(e.den, name)
    case 'pow':
      return dependsOn(e.base, name) || dependsOn(e.exp, name)
    case 'fn':
      return dependsOn(e.arg, name)
    case 'derivOp':
    case 'intOp':
      return dependsOn(e.arg, name)
  }
}

// Structural equality. Used by simplifier and for "did anything change?" checks.
export function eq(a: Expr, b: Expr): boolean {
  if (a === b) return true
  if (a.kind !== b.kind) return false
  switch (a.kind) {
    case 'num': return a.value === (b as typeof a).value
    case 'const': return a.name === (b as typeof a).name
    case 'var': return a.name === (b as typeof a).name
    case 'deriv': return a.varName === (b as typeof a).varName
    case 'neg': return eq(a.arg, (b as typeof a).arg)
    case 'add': {
      const bb = b as typeof a
      if (a.terms.length !== bb.terms.length) return false
      return a.terms.every((t, i) => eq(t, bb.terms[i]!))
    }
    case 'mul': {
      const bb = b as typeof a
      if (a.factors.length !== bb.factors.length) return false
      return a.factors.every((f, i) => eq(f, bb.factors[i]!))
    }
    case 'div': {
      const bb = b as typeof a
      return eq(a.num, bb.num) && eq(a.den, bb.den)
    }
    case 'pow': {
      const bb = b as typeof a
      return eq(a.base, bb.base) && eq(a.exp, bb.exp)
    }
    case 'fn': {
      const bb = b as typeof a
      return a.name === bb.name && eq(a.arg, bb.arg)
    }
    case 'derivOp':
    case 'intOp': {
      const bb = b as typeof a
      return a.varName === bb.varName && eq(a.arg, bb.arg)
    }
  }
}

export function clone(e: Expr): Expr {
  switch (e.kind) {
    case 'num':
    case 'const':
    case 'var':
    case 'deriv':
      return { ...e }
    case 'neg':
      return { kind: 'neg', arg: clone(e.arg) }
    case 'add':
      return { kind: 'add', terms: e.terms.map(clone) }
    case 'mul':
      return { kind: 'mul', factors: e.factors.map(clone) }
    case 'div':
      return { kind: 'div', num: clone(e.num), den: clone(e.den) }
    case 'pow':
      return { kind: 'pow', base: clone(e.base), exp: clone(e.exp) }
    case 'fn':
      return { kind: 'fn', name: e.name, arg: clone(e.arg) }
    case 'derivOp':
      return { kind: 'derivOp', arg: clone(e.arg), varName: e.varName }
    case 'intOp':
      return { kind: 'intOp', arg: clone(e.arg), varName: e.varName }
  }
}
