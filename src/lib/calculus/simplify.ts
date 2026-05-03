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
        else out.push(mul(num(c.coef), c.rest))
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
      // Collect numeric coefficient as integer rational p/q so that patterns
      // like 2 * (1/2) * sin(x) reduce to sin(x) rather than staying messy.
      let coefP = 1, coefQ = 1
      const others: Expr[] = []
      let signFlip = false
      for (const f of flat) {
        if (f.kind === 'num' && Number.isInteger(f.value)) {
          coefP *= f.value
        } else if (f.kind === 'neg') {
          signFlip = !signFlip
          others.push(f.arg)
        } else if (f.kind === 'div') {
          const nv = asNum(f.num)
          const dv = asNum(f.den)
          if (nv !== null && dv !== null && dv !== 0 &&
              Number.isInteger(nv) && Number.isInteger(dv)) {
            coefP *= nv; coefQ *= dv
          } else {
            others.push(f)
          }
        } else {
          others.push(f)
        }
      }
      if (signFlip) coefP = -coefP
      // Reduce p/q by gcd.
      const g = gcd(Math.abs(coefP), Math.abs(coefQ))
      coefP = coefP / g; coefQ = coefQ / g
      if (coefQ < 0) { coefP = -coefP; coefQ = -coefQ }
      if (coefP === 0) return num(0)

      // Combine like factors into powers: x*x → x^2, x*x^2 → x^3.
      const combined: Array<{ base: Expr; exp: Expr }> = []
      for (const f of others) {
        const { base, exp } = splitPower(f)
        const existing = combined.find(c => eq(c.base, base))
        if (existing) existing.exp = simplify(add(existing.exp, exp))
        else combined.push({ base, exp })
      }
      const factors: Expr[] = []
      for (const c of combined) {
        if (isZero(c.exp)) continue
        if (isOne(c.exp)) factors.push(c.base)
        else factors.push(pow(c.base, c.exp))
      }
      const isCoefOne = coefP === 1 && coefQ === 1
      if (!isCoefOne) {
        factors.unshift(coefQ === 1 ? num(coefP) : div(num(coefP), num(coefQ)))
      }
      if (factors.length === 0) return coefQ === 1 ? num(coefP) : div(num(coefP), num(coefQ))
      if (factors.length === 1) return factors[0]!
      return { kind: 'mul', factors }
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

// Distribute multiplication over addition: a*(b+c) → a*b + a*c.
// Called repeatedly by expandAndSimplify.
function distributeOnce(e: Expr): Expr {
  switch (e.kind) {
    case 'num': case 'const': case 'var': case 'deriv': return e
    case 'neg': return { kind: 'neg', arg: distributeOnce(e.arg) }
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
  return cur
}
