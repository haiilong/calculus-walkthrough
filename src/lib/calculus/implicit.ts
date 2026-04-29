// Implicit differentiation.
//
// Strategy:
// 1. Differentiate both sides of the equation w.r.t. x, with y declared as
//    a dependent variable (so y' becomes dy/dx and chain-rule factors of
//    dy/dx appear automatically).
// 2. Collect all dy/dx terms onto the LHS, everything else onto the RHS.
// 3. Factor out dy/dx and divide.
//
// We assume the equation is linear in dy/dx (the standard A-level case).
// Higher-order or non-linear-in-y' equations get an honest "out of scope"
// message rather than a wrong answer.

import type { Expr } from './ast'
import { add, deriv, div, eq, isZero, mul, neg, num } from './ast'
import { differentiate } from './differentiate'
import { simplify } from './simplify'
import type { Step } from './step'

// One-pass distribution of multiplication over addition. Needed because the
// general simplifier is conservative and won't expand 6·(y + x·y′) into
// 6y + 6x·y′ — but for solving for dy/dx we need that expansion so each
// dy/dx term is its own top-level summand.
function expand(e: Expr): Expr {
  switch (e.kind) {
    case 'num':
    case 'const':
    case 'var':
    case 'deriv':
      return e
    case 'neg': {
      const inner = expand(e.arg)
      // Distribute negation over a sum so terms become individually-signed
      // and splitByDydx can see each one at the top level.
      if (inner.kind === 'add') {
        return expand({ kind: 'add', terms: inner.terms.map(t => neg(t)) })
      }
      return neg(inner)
    }
    case 'add':
      return { kind: 'add', terms: e.terms.map(expand) }
    case 'mul': {
      const factors = e.factors.map(expand)
      const sumIdx = factors.findIndex(f => f.kind === 'add')
      if (sumIdx === -1) return { kind: 'mul', factors }
      const sumE = factors[sumIdx]! as Extract<Expr, { kind: 'add' }>
      const others = factors.filter((_, i) => i !== sumIdx)
      const otherProd = others.length === 0
        ? num(1)
        : others.length === 1 ? others[0]! : { kind: 'mul' as const, factors: others }
      return expand(add(...sumE.terms.map(t => mul(t, otherProd))))
    }
    case 'div':
      return { kind: 'div', num: expand(e.num), den: expand(e.den) }
    case 'pow':
      return { kind: 'pow', base: expand(e.base), exp: expand(e.exp) }
    case 'fn':
      return { kind: 'fn', name: e.name, arg: expand(e.arg) }
    case 'derivOp':
      return { kind: 'derivOp', arg: expand(e.arg), varName: e.varName }
    case 'intOp':
      return { kind: 'intOp', arg: expand(e.arg), varName: e.varName }
  }
}

export interface ImplicitWalkthrough {
  lhs: Expr
  rhs: Expr
  result: Expr            // the expression for dy/dx
  steps: Step[]
}

// Split an expression (assumed to be a sum) into terms that contain dy/dx
// and terms that don't.
function splitByDydx(e: Expr, depVar: string): { withD: Expr[]; without: Expr[] } {
  const terms = e.kind === 'add' ? e.terms : [e]
  const withD: Expr[] = []
  const without: Expr[] = []
  for (const t of terms) {
    if (containsDeriv(t, depVar)) withD.push(t)
    else without.push(t)
  }
  return { withD, without }
}

function containsDeriv(e: Expr, depVar: string): boolean {
  switch (e.kind) {
    case 'deriv': return e.varName === depVar
    case 'num':
    case 'const':
    case 'var':
      return false
    case 'neg':
      return containsDeriv(e.arg, depVar)
    case 'add':
      return e.terms.some(t => containsDeriv(t, depVar))
    case 'mul':
      return e.factors.some(f => containsDeriv(f, depVar))
    case 'div':
      return containsDeriv(e.num, depVar) || containsDeriv(e.den, depVar)
    case 'pow':
      return containsDeriv(e.base, depVar) || containsDeriv(e.exp, depVar)
    case 'fn':
      return containsDeriv(e.arg, depVar)
    case 'derivOp':
    case 'intOp':
      return containsDeriv(e.arg, depVar)
  }
}

// Factor out dy/dx from a list of terms, each known to contain exactly one
// dy/dx as a multiplicative factor. Returns the coefficient sum.
// e.g. [2y * dy/dx, x * dy/dx] → 2y + x.
function factorOutDydx(terms: Expr[], depVar: string): Expr | null {
  const coefs: Expr[] = []
  for (const t of terms) {
    const c = removeDydxFactor(t, depVar)
    if (c === null) return null
    coefs.push(c)
  }
  return add(...coefs)
}

// Strip a dy/dx factor from a term. If the term IS just dy/dx, returns 1.
// If a multiplication contains dy/dx as a factor, returns the rest. Returns
// null if the term has dy/dx in a non-removable position (e.g. inside a
// function or in a denominator).
function removeDydxFactor(t: Expr, depVar: string): Expr | null {
  if (t.kind === 'deriv' && t.varName === depVar) return num(1)
  if (t.kind === 'neg') {
    const inner = removeDydxFactor(t.arg, depVar)
    return inner === null ? null : neg(inner)
  }
  if (t.kind === 'mul') {
    const idx = t.factors.findIndex(f =>
      f.kind === 'deriv' && f.varName === depVar,
    )
    if (idx === -1) {
      // Maybe one factor contains dy/dx deeper inside (then we can't pull it
      // out cleanly). Verify there's exactly one factor with dy/dx anywhere
      // and recurse.
      const idxDeep = t.factors.findIndex(f => containsDeriv(f, depVar))
      if (idxDeep === -1) return null
      const others = t.factors.filter((_, i) => i !== idxDeep)
      const inner = removeDydxFactor(t.factors[idxDeep]!, depVar)
      if (inner === null) return null
      return others.length === 0 ? inner : mul(...others, inner)
    }
    const others = t.factors.filter((_, i) => i !== idx)
    if (others.length === 0) return num(1)
    if (others.length === 1) return others[0]!
    return { kind: 'mul', factors: others }
  }
  return null
}

export function differentiateImplicit(
  lhs: Expr, rhs: Expr, x = 'x', y = 'y',
): ImplicitWalkthrough {
  const steps: Step[] = []
  const depVars = new Set([y])

  // Step 1: differentiate both sides.
  const dLhs = differentiate(lhs, x, { depVars, skipFinalSimplify: true })
  const dRhs = differentiate(rhs, x, { depVars, skipFinalSimplify: true })

  // Frame each step in the original LHS=RHS context. We render the equation
  // implicitly: each step shows just one side rewriting, but the UI adds the
  // = side from the running pair. To keep the engine output simple we just
  // emit the steps from each side in order with their existing before/after.
  for (const s of dLhs.steps) steps.push(s)
  for (const s of dRhs.steps) steps.push(s)

  // Step 2: simplify each side.
  const lhsD = simplify(dLhs.result)
  const rhsD = simplify(dRhs.result)
  if (!eq(lhsD, dLhs.result) || !eq(rhsD, dRhs.result)) {
    steps.push({
      ruleId: 'a/simplify',
      before: { kind: 'add', terms: [dLhs.result, neg(dRhs.result)] },
      after: { kind: 'add', terms: [lhsD, neg(rhsD)] },
    })
  }

  // Step 3: move all dy/dx terms to LHS and the rest to RHS, then solve.
  // Combined: lhsD - rhsD = 0 → split.
  const combined = simplify(expand(simplify(add(lhsD, neg(rhsD)))))
  const { withD, without } = splitByDydx(combined, y)
  // Now: (sum of withD) = -(sum of without)
  const lhsCollected = simplify(add(...withD))
  const rhsCollected = simplify(neg(add(...without)))
  steps.push({
    ruleId: 'i/solve',
    before: combined,
    after: { kind: 'add', terms: [lhsCollected, neg(rhsCollected)] },
    detail: 'Move every term containing dy/dx to one side, the rest to the other.',
  })

  // Factor dy/dx out of LHS.
  const coef = factorOutDydx(withD, y)
  if (coef === null) {
    // Couldn't isolate cleanly.
    return {
      lhs, rhs, result: deriv(y),
      steps: [...steps, {
        ruleId: 'a/unsupported',
        before: combined, after: combined,
        detail: 'Equation is not linear in dy/dx — can\'t isolate it with these rules.',
      }],
    }
  }
  const coefS = simplify(coef)

  if (isZero(coefS)) {
    return {
      lhs, rhs, result: deriv(y),
      steps: [...steps, {
        ruleId: 'a/unsupported',
        before: combined, after: combined,
        detail: 'No dy/dx appears in the differentiated equation.',
      }],
    }
  }

  // Final: dy/dx = rhsCollected / coefS.
  const result = simplify(div(rhsCollected, coefS))
  steps.push({
    ruleId: 'i/solve',
    before: { kind: 'add', terms: [mul(coefS, deriv(y)), neg(rhsCollected)] },
    after: { kind: 'add', terms: [deriv(y), neg(result)] },
    detail: 'Divide both sides by the coefficient of dy/dx.',
  })

  return { lhs, rhs, result, steps }
}
