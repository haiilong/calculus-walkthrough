// Light-touch simplifier: folds numeric arithmetic, drops identities (+0, *1),
// flattens nested add/mul, kills 0-multiplications, and combines like terms
// where it's obvious (e.g. x + x → 2x, x * x → x^2).
//
// We deliberately keep this conservative — it should make answers cleaner
// without rewriting them into a different form than the student would
// recognise. Big algebra (factoring, expansion, partial fractions) is not
// a goal here.

import type { Expr } from './ast'
import { add, div, eq, isOne, isZero, mul, neg, num, pow } from './ast'

function asNum(e: Expr): number | null {
  if (e.kind === 'num') return e.value
  if (e.kind === 'neg' && e.arg.kind === 'num') return -e.arg.value
  return null
}

function gcd(a: number, b: number): number {
  a = Math.abs(a); b = Math.abs(b)
  while (b) { const t = b; b = a % b; a = t }
  return a === 0 ? 1 : a
}

export function simplify(e: Expr): Expr {
  switch (e.kind) {
    case 'num':
    case 'const':
    case 'var':
    case 'deriv':
      return e

    case 'neg': {
      const inner = simplify(e.arg)
      if (inner.kind === 'num') return num(-inner.value)
      if (inner.kind === 'neg') return inner.arg          // --x = x
      return { kind: 'neg', arg: inner }
    }

    case 'add': {
      // Flatten and simplify each term.
      const flat: Expr[] = []
      for (const t of e.terms) {
        const s = simplify(t)
        if (s.kind === 'add') flat.push(...s.terms)
        else flat.push(s)
      }
      // Sum numeric terms.
      let constant = 0
      const others: Expr[] = []
      for (const t of flat) {
        if (t.kind === 'num') constant += t.value
        else if (t.kind === 'neg' && t.arg.kind === 'num') constant -= t.arg.value
        else others.push(t)
      }
      // Combine identical terms: x + x → 2x, x + 2x → 3x.
      const combined: Array<{ coef: number; rest: Expr }> = []
      for (const t of others) {
        const { coef, rest } = splitCoefficient(t)
        const existing = combined.find(c => eq(c.rest, rest))
        if (existing) existing.coef += coef
        else combined.push({ coef, rest })
      }
      const out: Expr[] = []
      for (const c of combined) {
        if (c.coef === 0) continue
        if (c.coef === 1) out.push(c.rest)
        else if (c.coef === -1) out.push(neg(c.rest))
        else out.push(simplify(mul(num(c.coef), c.rest)))
      }
      if (constant !== 0) out.push(num(constant))
      if (out.length === 0) return num(0)
      if (out.length === 1) return out[0]!
      return { kind: 'add', terms: out }
    }

    case 'mul': {
      const flat: Expr[] = []
      for (const f of e.factors) {
        const s = simplify(f)
        if (s.kind === 'mul') flat.push(...s.factors)
        else flat.push(s)
      }
      // Collect numeric coefficient as integer rational p/q.
      // Symbolic div factors are split into numerator/denominator groups so
      // that e.g. x^2 * (1/(x*sqrt(x^2+1))) * (1/x) cancels to 1/sqrt(x^2+1).
      let coefP = 1, coefQ = 1
      const numOthers: Expr[] = []
      const denOthers: Expr[] = []
      let signFlip = false
      for (const f of flat) {
        if (f.kind === 'num' && Number.isInteger(f.value)) {
          coefP *= f.value
        } else if (f.kind === 'neg') {
          signFlip = !signFlip
          numOthers.push(f.arg)
        } else if (f.kind === 'div') {
          const nv = asNum(f.num)
          const dv = asNum(f.den)
          if (nv !== null && dv !== null && dv !== 0 &&
              Number.isInteger(nv) && Number.isInteger(dv)) {
            coefP *= nv; coefQ *= dv
          } else {
            // Extract integer parts of num/den into the rational coef;
            // symbolic parts go into numOthers/denOthers for power-combining.
            if (nv !== null && Number.isInteger(nv)) {
              coefP *= nv
            } else if (f.num.kind === 'mul') {
              for (const x of f.num.factors) {
                const xv = asNum(x)
                if (xv !== null && Number.isInteger(xv)) coefP *= xv
                else numOthers.push(x)
              }
            } else if (!isOne(f.num)) {
              numOthers.push(f.num)
            }
            if (dv !== null && Number.isInteger(dv)) {
              coefQ *= dv
            } else if (f.den.kind === 'mul') {
              for (const x of f.den.factors) {
                const xv = asNum(x)
                if (xv !== null && Number.isInteger(xv)) coefQ *= xv
                else denOthers.push(x)
              }
            } else {
              denOthers.push(f.den)
            }
          }
        } else {
          numOthers.push(f)
        }
      }
      if (signFlip) coefP = -coefP
      // Reduce p/q by gcd.
      const g = gcd(Math.abs(coefP), Math.abs(coefQ))
      coefP = coefP / g; coefQ = coefQ / g
      if (coefQ < 0) { coefP = -coefP; coefQ = -coefQ }
      if (coefP === 0) return num(0)

      // Combine like bases by adding exponents (numerator and denominator separately).
      const combinePowers = (fs: Expr[]): Array<{ base: Expr; exp: Expr }> => {
        const c: Array<{ base: Expr; exp: Expr }> = []
        for (const f of fs) {
          const { base, exp } = splitPower(f)
          const ex = c.find(x => eq(x.base, base))
          if (ex) ex.exp = simplify(add(ex.exp, exp))
          else c.push({ base, exp })
        }
        return c
      }
      const numCombined = combinePowers(numOthers)
      const denCombined = combinePowers(denOthers)

      // Cancel matching bases: subtract denominator exponent from numerator exponent.
      const finalDen: Array<{ base: Expr; exp: Expr }> = []
      for (const dc of denCombined) {
        const nc = numCombined.find(c => eq(c.base, dc.base))
        if (nc) {
          const newExp = symDiff(nc.exp, dc.exp)
          const expN = asNum(newExp)
          if (expN !== null && expN < 0) {
            nc.exp = num(0)
            finalDen.push({ base: dc.base, exp: num(-expN) })
          } else {
            nc.exp = newExp
          }
        } else {
          finalDen.push(dc)
        }
      }

      // Build numerator and denominator factor lists.
      const factors: Expr[] = []
      for (const c of numCombined) {
        if (isZero(c.exp)) continue
        if (isOne(c.exp)) factors.push(c.base)
        else factors.push(pow(c.base, c.exp))
      }
      const denFactors: Expr[] = []
      for (const c of finalDen) {
        if (isZero(c.exp)) continue
        if (isOne(c.exp)) denFactors.push(c.base)
        else denFactors.push(pow(c.base, c.exp))
      }
      const hasDen = denFactors.length > 0
      const isCoefOne = coefP === 1 && coefQ === 1

      // Negative coefficient: always emit neg(inner) instead of mul(-n, ...) so
      // that add renders "a - n·f" rather than "a + -n·f".
      if (coefP < 0 && coefQ === 1) {
        if (coefP !== -1) factors.unshift(num(-coefP))
        const flat2: Expr[] = []
        for (const f of factors) {
          if (f.kind === 'mul') flat2.push(...f.factors)
          else flat2.push(f)
        }
        if (!hasDen) {
          if (flat2.length === 0) return num(coefP)
          if (flat2.length === 1 && flat2[0]!.kind === 'num') return num(-flat2[0]!.value)
          return neg(flat2.length === 1 ? flat2[0]! : { kind: 'mul', factors: flat2 })
        }
        const inner: Expr = flat2.length === 0 ? num(1)
          : flat2.length === 1 ? flat2[0]!
          : { kind: 'mul', factors: flat2 }
        const denExpr: Expr = denFactors.length === 1 ? denFactors[0]!
          : { kind: 'mul', factors: denFactors }
        return neg({ kind: 'div', num: inner, den: denExpr })
      }

      if (!isCoefOne) {
        factors.unshift(coefQ === 1 ? num(coefP) : div(num(coefP), num(coefQ)))
      }
      const numExpr: Expr = factors.length === 0 ? num(1)
        : factors.length === 1 ? factors[0]!
        : { kind: 'mul', factors }
      if (!hasDen) return numExpr
      const denExpr: Expr = denFactors.length === 1 ? denFactors[0]!
        : { kind: 'mul', factors: denFactors }
      return { kind: 'div', num: numExpr, den: denExpr }
    }

    case 'div': {
      const n = simplify(e.num)
      const d = simplify(e.den)
      if (isZero(n)) return num(0)
      if (isOne(d)) return n
      const numN = asNum(n)
      const denN = asNum(d)
      if (numN !== null && denN !== null && denN !== 0) {
        if (numN % denN === 0) return num(numN / denN)
      }
      // If numerator and denominator are equal, return 1.
      if (eq(n, d)) return num(1)
      return { kind: 'div', num: n, den: d }
    }

    case 'pow': {
      const b = simplify(e.base)
      const x = simplify(e.exp)
      if (isZero(x)) return num(1)
      if (isOne(x)) return b
      if (isZero(b)) return num(0)
      if (isOne(b)) return num(1)
      const bN = asNum(b)
      const xN = asNum(x)
      if (bN !== null && xN !== null && Number.isInteger(xN) && xN >= 0 && xN <= 6) {
        return num(Math.pow(bN, xN))
      }
      // (a^b)^c = a^(b*c)
      if (b.kind === 'pow') {
        return simplify(pow(b.base, mul(b.exp, x)))
      }
      return { kind: 'pow', base: b, exp: x }
    }

    case 'fn': {
      const a = simplify(e.arg)
      return { kind: 'fn', name: e.name, arg: a }
    }
    case 'derivOp':
      return { kind: 'derivOp', arg: simplify(e.arg), varName: e.varName }
    case 'intOp':
      return { kind: 'intOp', arg: simplify(e.arg), varName: e.varName }
  }
}

// Pull the leading numeric coefficient off a term, returning (coef, rest).
// 3x → (3, x); -x → (-1, x); 2sin(x) → (2, sin(x)); sin(x) → (1, sin(x)).
function splitCoefficient(e: Expr): { coef: number; rest: Expr } {
  if (e.kind === 'num') return { coef: e.value, rest: num(1) }
  if (e.kind === 'neg') {
    const inner = splitCoefficient(e.arg)
    return { coef: -inner.coef, rest: inner.rest }
  }
  if (e.kind === 'mul' && e.factors.length > 0 && e.factors[0]!.kind === 'num') {
    const [first, ...rest] = e.factors
    const coef = (first as Extract<Expr, { kind: 'num' }>).value
    if (rest.length === 0) return { coef, rest: num(1) }
    if (rest.length === 1) return { coef, rest: rest[0]! }
    return { coef, rest: { kind: 'mul', factors: rest } }
  }
  return { coef: 1, rest: e }
}

// Extract base and exponent: x → (x, 1); x^3 → (x, 3); 1/x → (x, -1) is NOT
// done — we only inspect the surface form, leaving Div untouched.
function splitPower(e: Expr): { base: Expr; exp: Expr } {
  if (e.kind === 'pow') return { base: e.base, exp: e.exp }
  return { base: e, exp: num(1) }
}

// Cheap pass that only removes obvious identities (0 addends, 1 multipliers,
// x^0 → 1, x^1 → x, -(-x) → x). Does NOT combine like terms. Used to clean
// up expressions between engine steps so intermediate states look tidy.
export function dropIdentities(e: Expr): Expr {
  switch (e.kind) {
    case 'num': case 'const': case 'var': case 'deriv': return e
    case 'neg': {
      const a = dropIdentities(e.arg)
      if (a.kind === 'neg') return a.arg
      if (a.kind === 'num') return num(-a.value)
      return { kind: 'neg', arg: a }
    }
    case 'add': {
      const terms = e.terms.map(dropIdentities).filter(t => !isZero(t))
      if (terms.length === 0) return num(0)
      if (terms.length === 1) return terms[0]!
      return { kind: 'add', terms }
    }
    case 'mul': {
      const factors = e.factors.map(dropIdentities)
      if (factors.some(isZero)) return num(0)
      const nonOne = factors.filter(f => !isOne(f))
      if (nonOne.length === 0) return num(1)
      if (nonOne.length === 1) return nonOne[0]!
      return { kind: 'mul', factors: nonOne }
    }
    case 'div': {
      const n = dropIdentities(e.num)
      const d = dropIdentities(e.den)
      if (isZero(n)) return num(0)
      if (isOne(d)) return n
      return { kind: 'div', num: n, den: d }
    }
    case 'pow': {
      const b = dropIdentities(e.base)
      const x = dropIdentities(e.exp)
      if (isZero(x)) return num(1)
      if (isOne(x)) return b
      if (isOne(b)) return num(1)
      return { kind: 'pow', base: b, exp: x }
    }
    case 'fn': return { kind: 'fn', name: e.name, arg: dropIdentities(e.arg) }
    case 'derivOp': return { kind: 'derivOp', arg: dropIdentities(e.arg), varName: e.varName }
    case 'intOp': return { kind: 'intOp', arg: dropIdentities(e.arg), varName: e.varName }
  }
}

// ─── common-factor cancellation in div ───────────────────────────────────────

// Get the multiplicative factors in a term (peek inside neg).
function getTermFactors(t: Expr): Expr[] {
  if (t.kind === 'mul') return t.factors
  if (t.kind === 'neg') return getTermFactors(t.arg)
  return [t]
}

// Remove one occurrence of `factor` from `t`. Returns unchanged `t` if absent.
// Also handles pow(base, n): removing `base` once gives pow(base, n-1).
function removeOneFactor(t: Expr, factor: Expr): Expr {
  if (eq(t, factor)) return num(1)
  if (t.kind === 'neg') {
    const inner = removeOneFactor(t.arg, factor)
    return eq(inner, t.arg) ? t : neg(inner)
  }
  if (t.kind === 'mul') {
    const idx = t.factors.findIndex(f => eq(f, factor))
    if (idx >= 0) {
      const rest = t.factors.filter((_, i) => i !== idx)
      if (rest.length === 0) return num(1)
      if (rest.length === 1) return rest[0]!
      return { kind: 'mul', factors: rest }
    }
    // factor might be the base of a power inside the mul
    const pidx = t.factors.findIndex(
      f => f.kind === 'pow' && eq(f.base, factor)
    )
    if (pidx >= 0) {
      const p = t.factors[pidx] as Extract<Expr, { kind: 'pow' }>
      const newExp = simplify(add(p.exp, num(-1)))
      const newFactor: Expr = isZero(newExp) ? num(1) : isOne(newExp) ? p.base : pow(p.base, newExp)
      const rest = [...t.factors.slice(0, pidx), newFactor, ...t.factors.slice(pidx + 1)]
      return simplify({ kind: 'mul', factors: rest })
    }
    return t
  }
  // Bare pow(base, n): removing base once gives pow(base, n-1)
  if (t.kind === 'pow' && eq(t.base, factor)) {
    const newExp = simplify(add(t.exp, num(-1)))
    if (isZero(newExp)) return num(1)
    if (isOne(newExp)) return t.base
    return pow(t.base, newExp)
  }
  return t
}

// Compute a - b symbolically.  Flattens neg(a+b) → -a + -b first so that
// simplify can combine like terms across the subtraction.
function symDiff(a: Expr, b: Expr): Expr {
  const terms: Expr[] = []
  const push = (e: Expr) => (e.kind === 'add' ? terms.push(...e.terms) : terms.push(e))
  push(a)
  if (b.kind === 'add') { for (const t of b.terms) push(neg(t)) }
  else push(neg(b))
  return simplify(terms.length === 1 ? terms[0]! : { kind: 'add', terms })
}

// Try to cancel `factor` (once) from `den`. Returns new denominator or null.
function cancelFromDen(factor: Expr, den: Expr): Expr | null {
  if (eq(den, factor)) return num(1)

  if (den.kind === 'mul') {
    const idx = den.factors.findIndex(f => eq(f, factor))
    if (idx >= 0) {
      const rest = den.factors.filter((_, i) => i !== idx)
      if (rest.length === 0) return num(1)
      if (rest.length === 1) return rest[0]!
      return { kind: 'mul', factors: rest }
    }
  }

  // pow(base, denExp) vs pow(base, factorExp) — cancel one copy of factorExp
  if (den.kind === 'pow') {
    const factorBase = factor.kind === 'pow' ? factor.base : factor
    const factorExp: Expr = factor.kind === 'pow' ? factor.exp : num(1)
    if (eq(factorBase, den.base)) {
      const newExp = symDiff(den.exp, factorExp)
      if (isZero(newExp)) return num(1)
      return pow(den.base, newExp)
    }
  }

  return null
}

// True if `factor` divides term `t` (directly or as a base of a power).
function termContainsFactor(t: Expr, factor: Expr): boolean {
  const factors = getTermFactors(t)
  if (factors.some(f => eq(f, factor))) return true
  // Also accept factor as the base of any power factor: x divides x^n
  return factors.some(f => f.kind === 'pow' && eq(f.base, factor))
}

// Cancel factors common to ALL numerator terms against the denominator.
// Only activates on div(add(...), den); safe to call on any Expr.
function cancelCommonNumFactors(e: Expr): Expr {
  if (e.kind !== 'div' || e.num.kind !== 'add') return e
  const terms = e.num.terms
  // Collect candidates from the first term: both direct factors and power bases.
  const firstFactors = getTermFactors(terms[0]!).filter(f => f.kind !== 'num')
  const candidates: Expr[] = []
  for (const f of firstFactors) {
    candidates.push(f)
    // pow(base, n) → also try base itself as a candidate
    if (f.kind === 'pow' && f.exp.kind === 'num' && f.exp.value > 1) {
      candidates.push(f.base)
    }
  }

  for (const candidate of candidates) {
    if (!terms.every(t => termContainsFactor(t, candidate))) continue
    const newDen = cancelFromDen(candidate, e.den)
    if (newDen === null) continue

    const newTerms = terms.map(t => removeOneFactor(t, candidate))
    const simpNum = simplify({ kind: 'add', terms: newTerms })
    const simpDen = simplify(newDen)
    if (isOne(simpDen)) return simpNum
    // Recurse in case multiple factors can be cancelled.
    return cancelCommonNumFactors({ kind: 'div', num: simpNum, den: simpDen })
  }
  return e
}

// Walk the entire tree and apply cancelCommonNumFactors at every div node.
function deepCancelFactors(e: Expr): Expr {
  switch (e.kind) {
    case 'num': case 'const': case 'var': case 'deriv': return e
    case 'neg': return { kind: 'neg', arg: deepCancelFactors(e.arg) }
    case 'fn':  return { kind: 'fn',  name: e.name, arg: deepCancelFactors(e.arg) }
    case 'add': return { kind: 'add', terms:   e.terms.map(deepCancelFactors) }
    case 'mul': return { kind: 'mul', factors: e.factors.map(deepCancelFactors) }
    case 'pow': return { kind: 'pow', base: deepCancelFactors(e.base), exp: deepCancelFactors(e.exp) }
    case 'derivOp': return { kind: 'derivOp', arg: deepCancelFactors(e.arg), varName: e.varName }
    case 'intOp':   return { kind: 'intOp',   arg: deepCancelFactors(e.arg), varName: e.varName }
    case 'div': {
      const n = deepCancelFactors(e.num)
      const d = deepCancelFactors(e.den)
      return cancelCommonNumFactors({ kind: 'div', num: n, den: d })
    }
  }
}

// Distribute multiplication over addition: a*(b+c) → a*b + a*c.
// Also pushes neg through add: -(a+b) → -a + -b, so that like terms from
// both sides of a subtraction can be combined by the simplifier.
// Called repeatedly by expandAndSimplify.
function distributeOnce(e: Expr): Expr {
  switch (e.kind) {
    case 'num': case 'const': case 'var': case 'deriv': return e
    case 'neg': {
      const inner = distributeOnce(e.arg)
      // -(a + b + ...) → -a + -b + ...  so simplify can combine like terms
      if (inner.kind === 'add') {
        return { kind: 'add', terms: inner.terms.map(t => neg(t)) }
      }
      return { kind: 'neg', arg: inner }
    }
    case 'fn': return { kind: 'fn', name: e.name, arg: distributeOnce(e.arg) }
    case 'pow': return { kind: 'pow', base: distributeOnce(e.base), exp: distributeOnce(e.exp) }
    case 'div': return { kind: 'div', num: distributeOnce(e.num), den: distributeOnce(e.den) }
    case 'add': return { kind: 'add', terms: e.terms.map(distributeOnce) }
    case 'derivOp': return { kind: 'derivOp', arg: distributeOnce(e.arg), varName: e.varName }
    case 'intOp': return { kind: 'intOp', arg: distributeOnce(e.arg), varName: e.varName }
    case 'mul': {
      const factors = e.factors.map(distributeOnce)
      // Find the first factor that is an add and distribute over it.
      for (let i = 0; i < factors.length; i++) {
        const f = factors[i]!
        if (f.kind !== 'add') continue
        const rest = [...factors.slice(0, i), ...factors.slice(i + 1)]
        const restExpr: Expr = rest.length === 0
          ? num(1)
          : rest.length === 1
            ? rest[0]!
            : { kind: 'mul', factors: rest }
        return {
          kind: 'add',
          terms: f.terms.map(t => distributeOnce({ kind: 'mul', factors: [restExpr, t] })),
        }
      }
      return { kind: 'mul', factors }
    }
  }
}

// Aggressive simplifier: distribute multiplication, then combine. Runs until
// stable (up to 12 passes). Used for the optional "Further simplification" step.
export function expandAndSimplify(e: Expr): Expr {
  let cur = simplify(e)
  for (let i = 0; i < 12; i++) {
    const expanded = distributeOnce(cur)
    const s = simplify(expanded)
    if (eq(s, cur)) break
    cur = s
  }
  // Cancel common factors shared by all numerator terms against the denominator.
  const cancelled = deepCancelFactors(cur)
  if (!eq(cancelled, cur)) cur = simplify(cancelled)
  return cur
}
