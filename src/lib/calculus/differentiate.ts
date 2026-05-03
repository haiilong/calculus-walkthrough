// Step-by-step symbolic differentiation.
//
// Strategy:
// 1. Wrap the input in d/dx[...] (a derivOp node).
// 2. Repeatedly find the leftmost-outermost derivOp and apply ONE rule to
//    it — sum, product, chain, power, etc. The result may contain new
//    derivOp nodes (e.g. chain rule produces d/dx(inner)).
// 3. Continue until no derivOp remains. This produces a walkthrough where
//    each step rewrites one operator and shows the full expression around it.
// 4. End with a simplification pass.
//
// Each rule owns a small rewrite that produces the "after" subtree; the
// engine reconstructs the surrounding expression and records the global
// before/after snapshots in the Step list.

import type { Expr, FnName } from './ast'
import {
  add, clone, cst, dependsOn as astDependsOn, deriv, derivOp, div, eq, fn,
  mul, neg, num, pow,
} from './ast'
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

// In implicit differentiation we treat e.g. y as a function of x. The set
// passed in tells the engine which extra variables behave that way.
let _depVars: Set<string> = new Set()

// dependsOn used by the engine — extends the AST helper with our implicit
// variables.
function dependsOn(e: Expr, x: string): boolean {
  if (astDependsOn(e, x)) return true
  for (const v of _depVars) if (astDependsOn(e, v)) return true
  return false
}

// Try to apply one rule somewhere in `e`. Returns null if there is no
// derivOp anywhere to rewrite. `path` tracks the position of the current node
// in the tree so the caller can record exactly which sub-expression changed.
function rewriteFirst(e: Expr, x: string, path: number[] = []): Rewrite | null {
  if (e.kind === 'derivOp') {
    const r = rewriteDerivOp(e.arg, e.varName || x)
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
    case 'intOp': {
      const r = rewriteFirst(e.arg, x, [...path, 0])
      return r ? { ...r, rewritten: { kind: 'intOp', arg: r.rewritten, varName: e.varName } } : null
    }
  }
}

// Apply one rule to d/dx[arg]. Returns the rewritten subtree (which may
// still contain inner derivOps).
function rewriteDerivOp(arg: Expr, x: string): Rewrite {
  switch (arg.kind) {
    case 'num':
    case 'const':
      return { rewritten: num(0), ruleId: 'd/constant' }
    case 'var':
      if (arg.name === x) return { rewritten: num(1), ruleId: 'd/variable' }
      if (_depVars.has(arg.name)) {
        return {
          rewritten: deriv(arg.name),
          ruleId: 'i/dydx-tag',
          detail: `${arg.name} is a function of x, so its derivative is d${arg.name}/dx.`,
        }
      }
      return { rewritten: num(0), ruleId: 'd/constant' }
    case 'deriv':
      // Already a derivative placeholder (dy/dx). Leave unchanged.
      return { rewritten: arg, ruleId: 'a/rewrite' }
    case 'neg': {
      const inner = arg.arg
      // If inner is a product, merge -1 so the sign and any numeric multipliers
      // are pulled out in a single step instead of two.
      if (inner.kind === 'mul') {
        return rewriteMul([num(-1), ...inner.factors], x)
      }
      return {
        rewritten: neg(derivOp(inner, x)),
        ruleId: 'd/const-mul',
        detail: 'The leading minus sign is a constant factor and stays put.',
      }
    }
    case 'add':
      return {
        rewritten: add(...arg.terms.map(t => derivOp(t, x))),
        ruleId: 'd/sum',
      }
    case 'mul':
      return rewriteMul(arg.factors, x)
    case 'div':
      return rewriteQuotient(arg.num, arg.den, x)
    case 'pow':
      return rewritePow(arg.base, arg.exp, x)
    case 'fn':
      return rewriteFn(arg.name, arg.arg, x)
    default:
      return { rewritten: derivOp(arg, x), ruleId: 'a/rewrite' }
  }
}

function rewriteMul(factors: Expr[], x: string): Rewrite {
  const constFactors = factors.filter(f => !dependsOn(f, x))
  const depFactors = factors.filter(f => dependsOn(f, x))

  // No factor depends on x → constant rule.
  if (depFactors.length === 0) {
    return { rewritten: num(0), ruleId: 'd/constant' }
  }
  // Some constant factors and some dependent factors → const-multiple rule.
  if (constFactors.length > 0) {
    const rest = depFactors.length === 1
      ? depFactors[0]!
      : { kind: 'mul' as const, factors: depFactors }
    // Fold multiple constant factors (e.g. -1 and 2) into one numeric coefficient.
    const constExpr: Expr = constFactors.length === 1
      ? constFactors[0]!
      : simplify({ kind: 'mul' as const, factors: constFactors })
    return {
      rewritten: mul(constExpr, derivOp(rest, x)),
      ruleId: 'd/const-mul',
      detail: constFactors.length === 1
        ? `${describe(constFactors[0]!)} is a constant factor — pull it outside d/dx.`
        : 'The constant factors stay outside d/dx.',
    }
  }
  // All depend on x. Apply the binary product rule with u = first, v = rest.
  const u = depFactors[0]!
  const v = depFactors.length === 2
    ? depFactors[1]!
    : { kind: 'mul' as const, factors: depFactors.slice(1) }
  return {
    rewritten: add(
      mul(derivOp(u, x), v),
      mul(u, derivOp(v, x)),
    ),
    ruleId: 'd/product',
  }
}

function rewriteQuotient(u: Expr, v: Expr, x: string): Rewrite {
  // (u/v)' = (u' v - u v') / v^2.
  const result = div(
    add(mul(derivOp(u, x), v), neg(mul(u, derivOp(v, x)))),
    pow(v, num(2)),
  )
  return { rewritten: result, ruleId: 'd/quotient' }
}

function rewritePow(base: Expr, exponent: Expr, x: string): Rewrite {
  const baseDep = dependsOn(base, x)
  const expDep = dependsOn(exponent, x)

  if (baseDep && !expDep) {
    // Power rule (with chain when base is more than just x).
    if (base.kind === 'var' && base.name === x) {
      const nMinus1 = simplify(add(exponent, num(-1)))
      const after = mul(exponent, pow(base, nMinus1))
      return {
        rewritten: after,
        ruleId: 'd/power',
        detail: exponent.kind === 'num'
          ? `With n = ${exponent.value}: bring ${exponent.value} down, new exponent is ${exponent.value - 1}.`
          : 'Bring the exponent down as a multiplier; subtract 1 from the exponent.',
      }
    }
    // u^n with non-trivial inner: chain rule with the power rule for the outer.
    const nMinus1 = simplify(add(exponent, num(-1)))
    return {
      rewritten: mul(exponent, pow(base, nMinus1), derivOp(base, x)),
      ruleId: 'd/chain',
      subRuleId: 'd/power',
      detail: 'Outer function is the power; inner function is the base.',
    }
  }

  if (!baseDep && expDep) {
    // Exponential. Special case: base = e.
    if (base.kind === 'const' && base.name === 'e') {
      if (exponent.kind === 'var' && exponent.name === x) {
        return { rewritten: pow(base, exponent), ruleId: 'd/exp' }
      }
      return {
        rewritten: mul(pow(base, exponent), derivOp(exponent, x)),
        ruleId: 'd/chain',
        subRuleId: 'd/exp',
        detail: 'e raised to anything is its own derivative; multiply by the derivative of the exponent.',
      }
    }
    // a^x or a^u for general constant a.
    const lnA = fn('ln', base)
    if (exponent.kind === 'var' && exponent.name === x) {
      return { rewritten: mul(pow(base, exponent), lnA), ruleId: 'd/expb' }
    }
    return {
      rewritten: mul(pow(base, exponent), lnA, derivOp(exponent, x)),
      ruleId: 'd/chain',
      subRuleId: 'd/expb',
      detail: 'Outer is a^u; multiply by ln(a) and by the derivative of the exponent.',
    }
  }

  if (baseDep && expDep) {
    // f^g with both varying: rewrite as e^(g ln f) and continue.
    return {
      rewritten: derivOp(pow(cst('e'), mul(exponent, fn('ln', base))), x),
      ruleId: 'a/rewrite',
      detail: 'Rewrite f(x)^{g(x)} as e^{g(x) ln f(x)} so we can apply standard rules.',
    }
  }

  // Neither side depends on x.
  return { rewritten: num(0), ruleId: 'd/constant' }
}

function rewriteFn(name: FnName, inner: Expr, x: string): Rewrite {
  const innerIsX = inner.kind === 'var' && inner.name === x
  const innerDep = dependsOn(inner, x)
  if (!innerDep) return { rewritten: num(0), ruleId: 'd/constant' }

  const u = inner
  const directs: Partial<Record<FnName, { f: (u: Expr) => Expr; rule: string }>> = {
    sin:  { f: u => fn('cos', u), rule: 'd/sin' },
    cos:  { f: u => neg(fn('sin', u)), rule: 'd/cos' },
    tan:  { f: u => pow(fn('sec', u), num(2)), rule: 'd/tan' },
    sec:  { f: u => mul(fn('sec', u), fn('tan', u)), rule: 'd/sec' },
    csc:  { f: u => neg(mul(fn('csc', u), fn('cot', u))), rule: 'd/csc' },
    cot:  { f: u => neg(pow(fn('csc', u), num(2))), rule: 'd/cot' },
    asin: { f: u => div(num(1), fn('sqrt', add(num(1), neg(pow(u, num(2)))))), rule: 'd/asin' },
    acos: { f: u => neg(div(num(1), fn('sqrt', add(num(1), neg(pow(u, num(2))))))), rule: 'd/acos' },
    atan: { f: u => div(num(1), add(num(1), pow(u, num(2)))), rule: 'd/atan' },
    ln:   { f: u => div(num(1), u), rule: 'd/ln' },
    log:  { f: u => div(num(1), mul(u, fn('ln', num(10)))), rule: 'd/log' },
    sqrt: { f: u => div(num(1), mul(num(2), fn('sqrt', u))), rule: 'd/sqrt' },
    exp:  { f: u => fn('exp', u), rule: 'd/exp' },
    // d/dx |x| = x/|x| (sign(x), undefined at 0). Gives d/dx ln|x| = 1/x via chain.
    abs:  { f: u => div(u, fn('abs', u)), rule: 'd/abs' },
  }
  const entry = directs[name]
  if (!entry) return { rewritten: derivOp(fn(name, inner), x), ruleId: 'a/rewrite' }

  if (innerIsX) {
    return { rewritten: entry.f(u), ruleId: entry.rule }
  }
  // Chain rule wrap. The "sub-rule" is the standard derivative of the outer
  // function — essential for the student to see ("chain rule, with d/du ln u
  // = 1/u plugged in for the outer").
  return {
    rewritten: mul(entry.f(u), derivOp(u, x)),
    ruleId: 'd/chain',
    subRuleId: entry.rule,
    detail: `Outer function is ${name}; inner function is the argument inside.`,
  }
}

function describe(e: Expr): string {
  if (e.kind === 'num') return String(e.value)
  if (e.kind === 'const') return e.name === 'pi' ? 'π' : 'e'
  if (e.kind === 'var') return e.name
  return 'the constant'
}

export function differentiate(
  input: Expr,
  x = 'x',
  opts: { depVars?: Set<string>; skipFinalSimplify?: boolean } = {},
): Walkthrough {
  const prevDepVars = _depVars
  _depVars = opts.depVars ?? new Set()
  try {
    const steps: Step[] = []
    let current: Expr = derivOp(clone(input), x)

    for (let i = 0; i < 300; i++) {
      const r = rewriteFirst(current, x)
      if (!r) break
      // Keep raw result as step's `after` so focusAfter points into the visible
      // expression. Then advance `current` with identities dropped so subsequent
      // steps start clean.
      const rawNext = r.rewritten
      const cleanNext = dropIdentities(rawNext)
      if (eq(cleanNext, current)) break
      steps.push({
        ruleId: r.ruleId,
        before: current,
        after: rawNext,
        detail: r.detail,
        subRuleId: r.subRuleId,
        focusBefore: r.focusBefore,
        focusAfterPath: r.focusAfterPath,
      })
      current = cleanNext
    }

    if (!opts.skipFinalSimplify) {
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
    }

    return { input, result: current, steps }
  } finally {
    _depVars = prevDepVars
  }
}
