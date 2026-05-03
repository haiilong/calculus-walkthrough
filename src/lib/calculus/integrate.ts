// Step-by-step symbolic integration.
//
// Engine works the same way as differentiation: wrap the input in an intOp
// node, then repeatedly find the leftmost-outermost intOp and apply ONE rule.
//
// Coverage (A-level scope):
//   • sum rule           ∫(f+g) = ∫f + ∫g
//   • constant multiple  ∫cf = c∫f
//   • power rule         ∫x^n dx = x^(n+1)/(n+1) (n ≠ -1)
//   • ∫1/x dx = ln|x|
//   • ∫e^x dx, ∫sin x dx, ∫cos x dx, ∫sec² x dx, ∫a^x dx
//   • linear substitution: ∫f(ax+b) dx = (1/a)F(ax+b)
//   • integration by parts with LIATE heuristic
//
// Anything outside this set returns an "unsupported" step so the UI can
// say so honestly rather than producing a wrong answer.

import type { Expr } from './ast'
import {
  add, clone, dependsOn, derivOp, div, eq, fn, intOp, isOne, mul,
  neg, num, pow,
} from './ast'
import { differentiate } from './differentiate'
import { dropIdentities, expandAndSimplify, simplify } from './simplify'
import type { Step, Walkthrough } from './step'

interface Rewrite {
  rewritten: Expr
  ruleId: string
  detail?: string
  subRuleId?: string
  focusBefore?: Expr
  focusAfter?: Expr
  focusAfterPath?: number[]
}

const UNSUPPORTED_RULE = 'a/unsupported'

function rewriteFirst(e: Expr, x: string, path: number[] = []): Rewrite | null {
  if (e.kind === 'intOp') {
    const r = rewriteIntOp(e.arg, e.varName || x)
    return { ...r, focusBefore: e, focusAfter: r.rewritten, focusAfterPath: path }
  }

  switch (e.kind) {
    case 'num':
    case 'const':
    case 'var':
    case 'deriv':
      return null
    case 'neg': {
      const r = rewriteFirst(e.arg, x, [...path, 0])
      return r ? { ...r, rewritten: neg(r.rewritten) } : null
    }
    case 'add': {
      for (let i = 0; i < e.terms.length; i++) {
        const r = rewriteFirst(e.terms[i]!, x, [...path, i])
        if (r) {
          const newTerms = [...e.terms]
          newTerms[i] = r.rewritten
          return { ...r, rewritten: { kind: 'add', terms: newTerms } }
        }
      }
      return null
    }
    case 'mul': {
      for (let i = 0; i < e.factors.length; i++) {
        const r = rewriteFirst(e.factors[i]!, x, [...path, i])
        if (r) {
          const newFactors = [...e.factors]
          newFactors[i] = r.rewritten
          return { ...r, rewritten: { kind: 'mul', factors: newFactors } }
        }
      }
      return null
    }
    case 'div': {
      const rN = rewriteFirst(e.num, x, [...path, 0])
      if (rN) return { ...rN, rewritten: { kind: 'div', num: rN.rewritten, den: e.den } }
      const rD = rewriteFirst(e.den, x, [...path, 1])
      if (rD) return { ...rD, rewritten: { kind: 'div', num: e.num, den: rD.rewritten } }
      return null
    }
    case 'pow': {
      const rB = rewriteFirst(e.base, x, [...path, 0])
      if (rB) return { ...rB, rewritten: { kind: 'pow', base: rB.rewritten, exp: e.exp } }
      const rE = rewriteFirst(e.exp, x, [...path, 1])
      if (rE) return { ...rE, rewritten: { kind: 'pow', base: e.base, exp: rE.rewritten } }
      return null
    }
    case 'fn': {
      const r = rewriteFirst(e.arg, x, [...path, 0])
      return r ? { ...r, rewritten: { kind: 'fn', name: e.name, arg: r.rewritten } } : null
    }
    case 'derivOp': {
      const r = rewriteFirst(e.arg, x, [...path, 0])
      return r ? { ...r, rewritten: { kind: 'derivOp', arg: r.rewritten, varName: e.varName } } : null
    }
  }
}

// Apply one rule to ∫arg dx.
function rewriteIntOp(arg: Expr, x: string): Rewrite {
  // 1. Sum rule.
  if (arg.kind === 'add') {
    return {
      rewritten: add(...arg.terms.map(t => intOp(t, x))),
      ruleId: 'i/sum',
    }
  }
  // Push leading minus sign through.
  if (arg.kind === 'neg') {
    return {
      rewritten: neg(intOp(arg.arg, x)),
      ruleId: 'i/const-mul',
      detail: 'A leading minus sign factors out of the integral.',
    }
  }
  // 2. Constant multiple — pull constant factors out of a product.
  if (arg.kind === 'mul') {
    const constFactors = arg.factors.filter(f => !dependsOn(f, x))
    const depFactors = arg.factors.filter(f => dependsOn(f, x))
    if (constFactors.length > 0 && depFactors.length > 0) {
      const rest = depFactors.length === 1
        ? depFactors[0]!
        : { kind: 'mul' as const, factors: depFactors }
      return {
        rewritten: mul(...constFactors, intOp(rest, x)),
        ruleId: 'i/const-mul',
      }
    }
    if (depFactors.length === 0) {
      // ∫c dx = c·x  (treat as power rule with n=0 conceptually, but cleaner as direct)
      return {
        rewritten: mul(arg, { kind: 'var', name: x }),
        ruleId: 'i/power',
        detail: '∫c dx = cx (constant integrated against dx gives a linear term).',
      }
    }
  }

  // 3. Direct antiderivatives — try them in order.

  // ∫c dx = c·x (when arg is a constant)
  if (!dependsOn(arg, x)) {
    if (isOne(arg)) {
      return {
        rewritten: { kind: 'var', name: x },
        ruleId: 'i/power',
        detail: '∫1 dx = x.',
      }
    }
    return {
      rewritten: mul(arg, { kind: 'var', name: x }),
      ruleId: 'i/power',
      detail: '∫c dx = cx.',
    }
  }

  // ∫x dx = x²/2  (treat as power rule n=1)
  if (arg.kind === 'var' && arg.name === x) {
    return {
      rewritten: div(pow(arg, num(2)), num(2)),
      ruleId: 'i/power',
      detail: 'Power rule with n = 1: x^{n+1}/(n+1) = x²/2.',
    }
  }

  // ∫x^n dx — and the special case n = -1.
  if (arg.kind === 'pow' && arg.base.kind === 'var' && arg.base.name === x &&
      !dependsOn(arg.exp, x)) {
    const n = arg.exp
    const isNegOne = n.kind === 'num' && n.value === -1
    if (isNegOne) {
      return {
        rewritten: fn('ln', fn('abs', { kind: 'var', name: x })),
        ruleId: 'i/recip',
      }
    }
    const nPlus1 = simplify(add(n, num(1)))
    return {
      rewritten: div(pow(arg.base, nPlus1), nPlus1),
      ruleId: 'i/power',
      detail: n.kind === 'num'
        ? `With n = ${n.value}: new exponent is ${n.value + 1}, divide by ${n.value + 1}.`
        : 'Add 1 to the exponent and divide by the new exponent.',
    }
  }

  // ∫1/x dx — when arg is the literal Div(1, x).
  if (arg.kind === 'div' && isOne(arg.num) &&
      arg.den.kind === 'var' && arg.den.name === x) {
    return {
      rewritten: fn('ln', fn('abs', arg.den)),
      ruleId: 'i/recip',
    }
  }
  // ∫c/x^n dx — rewrite as ∫c·x^(-n) dx so the power rule applies.
  if (arg.kind === 'div' && !dependsOn(arg.num, x) &&
      arg.den.kind === 'pow' &&
      arg.den.base.kind === 'var' && arg.den.base.name === x &&
      !dependsOn(arg.den.exp, x)) {
    const negExp = simplify(neg(arg.den.exp))
    const rewritten = mul(arg.num, pow(arg.den.base, negExp))
    return {
      rewritten: intOp(rewritten, x),
      ruleId: 'a/rewrite',
      detail: `Rewrite 1/x^n as x^{-n} so the power rule applies.`,
    }
  }
  // ∫c/x dx — also fold to ∫c·(1/x) so const-mul kicks in next step.
  if (arg.kind === 'div' && !dependsOn(arg.num, x) && !isOne(arg.num) &&
      arg.den.kind === 'var' && arg.den.name === x) {
    return {
      rewritten: mul(arg.num, intOp(div(num(1), arg.den), x)),
      ruleId: 'i/const-mul',
    }
  }

  // ∫e^x dx
  if (arg.kind === 'pow' && arg.base.kind === 'const' && arg.base.name === 'e' &&
      arg.exp.kind === 'var' && arg.exp.name === x) {
    return { rewritten: arg, ruleId: 'i/exp' }
  }

  // ∫a^x dx = a^x / ln(a)  for constant base a.
  if (arg.kind === 'pow' && !dependsOn(arg.base, x) &&
      arg.exp.kind === 'var' && arg.exp.name === x) {
    return {
      rewritten: div(arg, fn('ln', arg.base)),
      ruleId: 'i/exp',
      detail: '∫a^x dx = a^x / ln(a).',
    }
  }

  // Trig with bare x.
  if (arg.kind === 'fn' && arg.arg.kind === 'var' && arg.arg.name === x) {
    if (arg.name === 'sin') return { rewritten: neg(fn('cos', arg.arg)), ruleId: 'i/sin' }
    if (arg.name === 'cos') return { rewritten: fn('sin', arg.arg), ruleId: 'i/cos' }
  }
  // sec²(x) → tan(x)
  if (arg.kind === 'pow' && arg.base.kind === 'fn' && arg.base.name === 'sec' &&
      arg.exp.kind === 'num' && arg.exp.value === 2 &&
      arg.base.arg.kind === 'var' && arg.base.arg.name === x) {
    return { rewritten: fn('tan', arg.base.arg), ruleId: 'i/sec2' }
  }

  // ∫ ln(x) dx = x ln(x) - x   (well-known by-parts result; surface directly for cleanliness)
  if (arg.kind === 'fn' && arg.name === 'ln' &&
      arg.arg.kind === 'var' && arg.arg.name === x) {
    return {
      rewritten: add(mul({ kind: 'var', name: x }, arg), neg({ kind: 'var', name: x })),
      ruleId: 'i/by-parts',
      subRuleId: 'd/ln',
      detail: 'By parts with u = ln x, dv = dx. Then v = x and du = (1/x) dx, giving x ln x − x.',
    }
  }

  // 4. Linear substitution: arg is f(ax+b) for an outer that has a known
  //    antiderivative in our table, and the inner is linear in x.
  const linear = tryLinearSub(arg, x)
  if (linear) return linear

  // 5. Integration by parts (when arg is a product of dependent factors).
  if (arg.kind === 'mul') {
    const depFactors = arg.factors.filter(f => dependsOn(f, x))
    if (depFactors.length >= 2) {
      const r = tryByParts(depFactors, x)
      if (r) return r
    }
  }
  // Single-factor by-parts case: ∫ ln(x) handled above; arctan, etc. could go here.
  if (arg.kind === 'fn' && (arg.name === 'asin' || arg.name === 'acos' || arg.name === 'atan') &&
      arg.arg.kind === 'var' && arg.arg.name === x) {
    const r = tryByParts([num(1), arg], x)
    if (r) return r
  }

  // 6. Out of tricks.
  return {
    rewritten: intOp(arg, x),  // unchanged — engine will halt
    ruleId: UNSUPPORTED_RULE,
    detail: 'No known rule applies. Try rewriting the expression by hand.',
  }
}

// Detect ax + b form. Returns coefficients if linear in x, else null.
function linearCoefficients(e: Expr, x: string): { a: number; b: number } | null {
  if (e.kind === 'var' && e.name === x) return { a: 1, b: 0 }
  if (e.kind === 'num') return { a: 0, b: e.value }
  if (e.kind === 'const') return null     // symbolic constant — can't reduce to a number
  if (e.kind === 'neg') {
    const r = linearCoefficients(e.arg, x)
    return r ? { a: -r.a, b: -r.b } : null
  }
  if (e.kind === 'mul') {
    let b = 1
    let foundX = false
    for (const f of e.factors) {
      if (f.kind === 'var' && f.name === x) {
        if (foundX) return null  // x*x → x², not linear
        foundX = true
      } else if (f.kind === 'num') {
        b *= f.value
      } else {
        return null  // contains a non-numeric non-x factor
      }
    }
    return foundX ? { a: b, b: 0 } : { a: 0, b }
  }
  if (e.kind === 'add') {
    let a = 0, b = 0
    for (const t of e.terms) {
      const r = linearCoefficients(t, x)
      if (!r) return null
      a += r.a; b += r.b
    }
    return { a, b }
  }
  return null
}

// Try linear substitution: ∫ f(ax+b) dx = (1/a) F(ax+b).
// We attempt this when arg has the shape f(linear_in_x) where f has a direct
// antiderivative in our table.
function tryLinearSub(arg: Expr, x: string): Rewrite | null {
  // Cases we recognise: fn(name, inner), pow(inner, n), pow(e, inner).
  const inner = innerOfLinearCandidate(arg, x)
  if (!inner) return null
  const lin = linearCoefficients(inner.expr, x)
  if (!lin || lin.a === 0) return null
  // Compute the antiderivative as if the inner were just x, then substitute
  // back and divide by a.
  const xNode: Expr = { kind: 'var', name: x }
  const formAtX = inner.replaceInner(xNode)
  // Recursively integrate this new (simpler) expression — its inner is just x.
  // We do *not* call into our walkthrough here; we just want the result.
  const sub = directAntiderivative(formAtX, x)
  if (!sub) return null
  const innerNode = inner.expr
  const F_innerNode = substituteVar(sub.expr, x, innerNode)
  const factor = lin.a === 1 ? null : div(num(1), num(lin.a))
  const result = factor ? mul(factor, F_innerNode) : F_innerNode
  return {
    rewritten: result,
    ruleId: 'i/linear-sub',
    subRuleId: sub.ruleId,
    detail: `Inner is ${formatLinear(lin)}. Antidifferentiate the outer, substitute the linear back, divide by ${lin.a}.`,
  }
}

function formatLinear(l: { a: number; b: number }): string {
  if (l.b === 0) return `${l.a}x`
  if (l.a === 1) return `x + ${l.b}`
  if (l.a === -1) return `-x + ${l.b}`
  return l.b >= 0 ? `${l.a}x + ${l.b}` : `${l.a}x − ${-l.b}`
}

// If `e` is "f(g)" or "g^n" or "e^g" where g is the inner expression we'd
// run linearity-check on, return both the inner and a function to rebuild
// the same shape with a different inner.
interface InnerHandle {
  expr: Expr
  replaceInner: (newInner: Expr) => Expr
}
function innerOfLinearCandidate(e: Expr, x: string): InnerHandle | null {
  if (e.kind === 'fn' && dependsOn(e.arg, x)) {
    return { expr: e.arg, replaceInner: ni => fn(e.name, ni) }
  }
  if (e.kind === 'pow' && !dependsOn(e.base, x) && dependsOn(e.exp, x)) {
    return { expr: e.exp, replaceInner: ni => pow(e.base, ni) }
  }
  if (e.kind === 'pow' && dependsOn(e.base, x) && !dependsOn(e.exp, x)) {
    return { expr: e.base, replaceInner: ni => pow(ni, e.exp) }
  }
  // c / (inner) where inner depends on x and c doesn't.
  if (e.kind === 'div' && !dependsOn(e.num, x) && dependsOn(e.den, x)) {
    return { expr: e.den, replaceInner: ni => div(e.num, ni) }
  }
  return null
}

// Closed-form antiderivative when the integrand has a direct match.
// Returns both the expression and the rule that supplied it, so callers
// (especially linear-sub) can credit the underlying rule on the step card.
interface DirectAnti { expr: Expr; ruleId: string }
function directAntiderivative(e: Expr, x: string): DirectAnti | null {
  const xNode: Expr = { kind: 'var', name: x }
  if (e.kind === 'var' && e.name === x) {
    return { expr: div(pow(xNode, num(2)), num(2)), ruleId: 'i/power' }
  }
  if (e.kind === 'pow' && e.base.kind === 'var' && e.base.name === x &&
      !dependsOn(e.exp, x)) {
    if (e.exp.kind === 'num' && e.exp.value === -1) {
      return { expr: fn('ln', fn('abs', xNode)), ruleId: 'i/recip' }
    }
    const nPlus1 = simplify(add(e.exp, num(1)))
    return { expr: div(pow(xNode, nPlus1), nPlus1), ruleId: 'i/power' }
  }
  if (e.kind === 'pow' && e.base.kind === 'const' && e.base.name === 'e' &&
      e.exp.kind === 'var' && e.exp.name === x) {
    return { expr: e, ruleId: 'i/exp' }
  }
  if (e.kind === 'fn' && e.arg.kind === 'var' && e.arg.name === x) {
    if (e.name === 'sin') return { expr: neg(fn('cos', xNode)), ruleId: 'i/sin' }
    if (e.name === 'cos') return { expr: fn('sin', xNode), ruleId: 'i/cos' }
    if (e.name === 'ln') return { expr: add(mul(xNode, fn('ln', xNode)), neg(xNode)), ruleId: 'i/by-parts' }
  }
  // c / x  →  c · ln|x|.
  if (e.kind === 'div' && !dependsOn(e.num, x) &&
      e.den.kind === 'var' && e.den.name === x) {
    return { expr: mul(e.num, fn('ln', fn('abs', xNode))), ruleId: 'i/recip' }
  }
  return null
}

// Substitute newE for the variable named `name` in expression `e`.
function substituteVar(e: Expr, name: string, newE: Expr): Expr {
  switch (e.kind) {
    case 'num':
    case 'const':
    case 'deriv':
      return e
    case 'var':
      return e.name === name ? clone(newE) : e
    case 'neg':
      return neg(substituteVar(e.arg, name, newE))
    case 'add':
      return { kind: 'add', terms: e.terms.map(t => substituteVar(t, name, newE)) }
    case 'mul':
      return { kind: 'mul', factors: e.factors.map(f => substituteVar(f, name, newE)) }
    case 'div':
      return div(substituteVar(e.num, name, newE), substituteVar(e.den, name, newE))
    case 'pow':
      return pow(substituteVar(e.base, name, newE), substituteVar(e.exp, name, newE))
    case 'fn':
      return fn(e.name, substituteVar(e.arg, name, newE))
    case 'derivOp':
      return derivOp(substituteVar(e.arg, name, newE), e.varName)
    case 'intOp':
      return intOp(substituteVar(e.arg, name, newE), e.varName)
  }
}

// LIATE classification — lower index = better choice for u.
function liateClass(e: Expr): number {
  if (e.kind === 'fn') {
    if (e.name === 'ln' || e.name === 'log') return 0       // L
    if (e.name === 'asin' || e.name === 'acos' || e.name === 'atan') return 1  // I
    if (['sin', 'cos', 'tan', 'sec', 'csc', 'cot'].includes(e.name)) return 3  // T
  }
  // Algebraic: variables, polynomials, products of those.
  if (e.kind === 'var' || e.kind === 'num') return 2
  if (e.kind === 'pow' && (e.base.kind === 'var' || e.base.kind === 'num')) {
    if (e.exp.kind === 'num') return 2
  }
  // Exponentials.
  if (e.kind === 'pow' && e.base.kind === 'const' && e.base.name === 'e') return 4
  if (e.kind === 'fn' && e.name === 'exp') return 4
  return 2  // fallback: treat as algebraic
}

// Try integration by parts for a list of factors that all depend on x.
function tryByParts(depFactors: Expr[], x: string): Rewrite | null {
  // Sort by LIATE class (stable). Pick the lowest-class factor as u.
  const indexed = depFactors.map((f, i) => ({ f, i, c: liateClass(f) }))
  indexed.sort((a, b) => a.c - b.c)
  const u = indexed[0]!.f
  const dvFactors = depFactors.filter((_, i) => i !== indexed[0]!.i)
  const dv = dvFactors.length === 1
    ? dvFactors[0]!
    : (dvFactors.length === 0 ? num(1) : { kind: 'mul' as const, factors: dvFactors })
  // v = ∫dv. Try a direct antiderivative first so we can credit which rule
  // supplied v (for the sub-rule chip on the step card). Fall back to other
  // paths if the integrand needs more work.
  let v: Expr | null = null
  let vRuleId: string | undefined
  const directV = directAntiderivative(dv, x)
  if (directV) {
    v = directV.expr
    vRuleId = directV.ruleId
  } else {
    v = tryDirectIntegrate(dv, x)
  }
  if (!v) return null
  // du = u' dx; compute u' symbolically.
  const du = differentiate(u, x).result

  // Result: u·v − ∫(v·du) dx.
  const remaining = simplify(mul(v, du))
  const result = add(mul(u, v), neg(intOp(remaining, x)))
  return {
    rewritten: result,
    ruleId: 'i/by-parts',
    subRuleId: vRuleId,
    detail: `By LIATE: u = ${shortLabel(u)}, dv = ${shortLabel(dv)} dx. Then v = ${shortLabel(v)}, du = (${shortLabel(du)}) dx.`,
  }
}

// Compute an antiderivative without producing steps. Used by by-parts to
// compute v without exposing its inner walkthrough.
function tryDirectIntegrate(e: Expr, x: string): Expr | null {
  const direct = directAntiderivative(e, x)
  if (direct) return direct.expr
  // Try linear-sub one level deep.
  const linear = tryLinearSub(e, x)
  if (linear && linear.ruleId !== UNSUPPORTED_RULE) return linear.rewritten
  // Fall back: full walkthrough, take its result if it terminated.
  const wt = integrate(e, x)
  if (wt.steps.some(s => s.ruleId === UNSUPPORTED_RULE)) return null
  return wt.result
}

function shortLabel(e: Expr): string {
  if (e.kind === 'var') return e.name
  if (e.kind === 'num') return String(e.value)
  if (e.kind === 'fn') return `${e.name}(${shortLabel(e.arg)})`
  if (e.kind === 'pow') return `${shortLabel(e.base)}^${shortLabel(e.exp)}`
  if (e.kind === 'neg') return `−${shortLabel(e.arg)}`
  return '...'
}

export function integrate(input: Expr, x = 'x'): Walkthrough {
  const steps: Step[] = []
  let current: Expr = intOp(clone(input), x)

  for (let i = 0; i < 300; i++) {
    const r = rewriteFirst(current, x)
    if (!r) break
    if (r.ruleId === UNSUPPORTED_RULE) {
      steps.push({
        ruleId: r.ruleId, before: current, after: current,
        detail: r.detail, subRuleId: r.subRuleId,
      })
      break
    }
    // Keep raw result as step's `after` so focusAfter points into the visible
    // expression. Then advance `current` with identities dropped so subsequent
    // steps start clean.
    const rawNext = r.rewritten
    const cleanNext = dropIdentities(rawNext)
    if (eq(cleanNext, current)) break  // safety
    steps.push({
      ruleId: r.ruleId, before: current, after: rawNext,
      detail: r.detail, subRuleId: r.subRuleId,
      focusBefore: r.focusBefore,
      focusAfterPath: r.focusAfterPath,
    })
    current = cleanNext
  }

  const simplified = simplify(current)
  if (!eq(simplified, current)) {
    steps.push({ ruleId: 'a/simplify', before: current, after: simplified })
    current = simplified
  }
  const expanded = expandAndSimplify(current)
  if (!eq(expanded, current)) {
    steps.push({ ruleId: 'a/expand', before: current, after: expanded })
    current = expanded
  }

  return { input, result: current, steps }
}

// Definite integral wrapper.
export function integrateDefinite(
  input: Expr, x: string, lower: Expr, upper: Expr,
): Walkthrough {
  const indef = integrate(input, x)
  // If indefinite failed, propagate.
  if (indef.steps.some(s => s.ruleId === UNSUPPORTED_RULE)) return indef

  const F = indef.result
  const F_upper = simplify(substituteVar(F, x, upper))
  const F_lower = simplify(substituteVar(F, x, lower))
  const evaluated = simplify(add(F_upper, neg(F_lower)))

  const finalStep: Step = {
    ruleId: 'i/definite',
    before: F,
    after: evaluated,
    detail: 'Substitute the upper limit, subtract the result of substituting the lower limit.',
  }
  return {
    input,
    result: evaluated,
    steps: [...indef.steps, finalStep],
  }
}
