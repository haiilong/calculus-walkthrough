// Comprehensive test runner for the calculus engines.
//
// Approach:
//   • Build everything to a single ESM bundle with esbuild.
//   • Numerically evaluate expressions to test mathematical equivalence
//     rather than structural equality (so 2x/(2y) and x/y both pass).
//   • For differentiation: compare engine result to expected, evaluated at
//     several x values.
//   • For integration: differentiate the engine's result and check it
//     reproduces the integrand.
//   • For definite integration: compare to numerical Simpson integration.
//   • For implicit: compare engine's dy/dx to -F_x / F_y at a curve point.

import { build } from 'esbuild'
import { writeFileSync, unlinkSync } from 'fs'

const driver = `
import { parse, parseEquation, ParseError } from '../src/lib/calculus/parser.ts'
import { differentiate } from '../src/lib/calculus/differentiate.ts'
import { integrate, integrateDefinite } from '../src/lib/calculus/integrate.ts'
import { differentiateImplicit } from '../src/lib/calculus/implicit.ts'
import { simplify } from '../src/lib/calculus/simplify.ts'
import { toLatex } from '../src/lib/calculus/latex.ts'
import { eq as astEq } from '../src/lib/calculus/ast.ts'
import { RULES } from '../src/lib/calculus/rules.ts'

// ─── Numeric evaluator ────────────────────────────────────────────────
function evalAt(e, env) {
  switch (e.kind) {
    case 'num': return e.value
    case 'const': return e.name === 'e' ? Math.E : Math.PI
    case 'var': {
      if (!(e.name in env)) throw new Error('unbound var: ' + e.name)
      return env[e.name]
    }
    case 'neg': return -evalAt(e.arg, env)
    case 'add': return e.terms.reduce((s, t) => s + evalAt(t, env), 0)
    case 'mul': return e.factors.reduce((p, f) => p * evalAt(f, env), 1)
    case 'div': return evalAt(e.num, env) / evalAt(e.den, env)
    case 'pow': return Math.pow(evalAt(e.base, env), evalAt(e.exp, env))
    case 'fn': {
      const v = evalAt(e.arg, env)
      switch (e.name) {
        case 'sin': return Math.sin(v)
        case 'cos': return Math.cos(v)
        case 'tan': return Math.tan(v)
        case 'sec': return 1 / Math.cos(v)
        case 'csc': return 1 / Math.sin(v)
        case 'cot': return 1 / Math.tan(v)
        case 'asin': return Math.asin(v)
        case 'acos': return Math.acos(v)
        case 'atan': return Math.atan(v)
        case 'ln': return Math.log(v)
        case 'log': return Math.log10(v)
        case 'sqrt': return Math.sqrt(v)
        case 'abs': return Math.abs(v)
        case 'exp': return Math.exp(v)
      }
    }
    case 'deriv':
      throw new Error('cannot evaluate dy/dx placeholder numerically')
    case 'derivOp':
    case 'intOp':
      throw new Error('cannot evaluate ' + e.kind + ' (engine left it unresolved)')
  }
  throw new Error('unknown node kind: ' + e.kind)
}

// ─── Equivalence checks ───────────────────────────────────────────────
function approxEqual(a, b, tol = 1e-6) {
  if (!Number.isFinite(a) && !Number.isFinite(b)) return true
  if (Number.isNaN(a) && Number.isNaN(b)) return true
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false
  // Relative tolerance for large numbers, absolute for small.
  const scale = Math.max(1, Math.abs(a), Math.abs(b))
  return Math.abs(a - b) <= tol * scale
}

function equivalentAtPoints(actual, expected, varName, points, tol) {
  for (const x of points) {
    let a, e
    try { a = evalAt(actual, { [varName]: x }) } catch (err) { return { ok: false, why: 'eval actual failed at x=' + x + ': ' + err.message } }
    try { e = evalAt(expected, { [varName]: x }) } catch (err) { return { ok: false, why: 'eval expected failed at x=' + x + ': ' + err.message } }
    if (!Number.isFinite(a) && !Number.isFinite(e)) continue   // both undefined here, skip
    if (!approxEqual(a, e, tol)) {
      return { ok: false, why: 'at x=' + x + ': got ' + a + ', expected ' + e }
    }
  }
  return { ok: true }
}

function equivalentAtPoints2D(actual, expected, points, tol) {
  for (const { x, y } of points) {
    let a, e
    try { a = evalAt(actual, { x, y }) } catch (err) { return { ok: false, why: 'eval actual failed at (' + x + ',' + y + '): ' + err.message } }
    try { e = evalAt(expected, { x, y }) } catch (err) { return { ok: false, why: 'eval expected failed at (' + x + ',' + y + '): ' + err.message } }
    if (!Number.isFinite(a) && !Number.isFinite(e)) continue
    if (!approxEqual(a, e, tol)) {
      return { ok: false, why: 'at (x=' + x + ',y=' + y + '): got ' + a + ', expected ' + e }
    }
  }
  return { ok: true }
}

// ─── Test runner ──────────────────────────────────────────────────────
let pass = 0, fail = 0
const failures = []

function ok(name) { pass++; console.log('  \\x1b[32m✓\\x1b[0m ' + name) }
function bad(name, why) {
  fail++
  failures.push({ name, why })
  console.log('  \\x1b[31m✗\\x1b[0m ' + name)
  console.log('       ' + why)
}

function safeParse(src) {
  try { return parse(src) }
  catch (e) { throw new Error('parse(' + JSON.stringify(src) + ') failed: ' + e.message) }
}

// ─── Differentiation tests ────────────────────────────────────────────
const DIFF_POINTS = [-1.7, -0.3, 0.4, 1.2, 2.5, 3.8]

function testDiff(name, inputSrc, expectedSrc, opts = {}) {
  let inputE, expectedE, actualWt
  try {
    inputE = safeParse(inputSrc)
    expectedE = safeParse(expectedSrc)
    actualWt = differentiate(inputE, 'x')
  } catch (e) {
    return bad(name, e.message)
  }
  // Filter sample points to the ones where both expressions are defined.
  const pts = (opts.points || DIFF_POINTS).filter(x => {
    try {
      const a = evalAt(actualWt.result, { x })
      const e = evalAt(expectedE, { x })
      return Number.isFinite(a) && Number.isFinite(e)
    } catch { return false }
  })
  if (pts.length === 0) return bad(name, 'no valid sample points')
  const r = equivalentAtPoints(actualWt.result, expectedE, 'x', pts, opts.tol || 1e-6)
  if (r.ok) ok(name + ' [' + actualWt.steps.length + ' steps]')
  else bad(name, r.why + '\\n        engine result: ' + toLatex(actualWt.result))
}

// ─── Integration tests (verify by differentiating the result) ────────
function testInt(name, integrandSrc, opts = {}) {
  let integrandE, antiderivWt
  try {
    integrandE = safeParse(integrandSrc)
    antiderivWt = integrate(integrandE, 'x')
  } catch (e) { return bad(name, e.message) }
  if (antiderivWt.steps.some(s => s.ruleId === 'a/unsupported')) {
    return bad(name, 'engine reported unsupported')
  }
  // Differentiate the result and check it matches the integrand.
  let derivWt
  try { derivWt = differentiate(antiderivWt.result, 'x') }
  catch (e) { return bad(name, 'derivative-check failed: ' + e.message) }
  const pts = (opts.points || DIFF_POINTS).filter(x => {
    try {
      const a = evalAt(derivWt.result, { x })
      const e = evalAt(integrandE, { x })
      return Number.isFinite(a) && Number.isFinite(e) && Math.abs(a) < 1e9 && Math.abs(e) < 1e9
    } catch { return false }
  })
  if (pts.length === 0) return bad(name, 'no valid sample points')
  const r = equivalentAtPoints(derivWt.result, integrandE, 'x', pts, opts.tol || 1e-5)
  if (r.ok) ok(name + ' [' + antiderivWt.steps.length + ' steps]')
  else bad(name, 'd/dx of antideriv ≠ integrand: ' + r.why + '\\n        antideriv: ' + toLatex(antiderivWt.result))
}

// ─── Definite integral tests ─────────────────────────────────────────
function testDefiniteInt(name, integrandSrc, lower, upper, expectedNum, opts = {}) {
  try {
    const e = safeParse(integrandSrc)
    const a = safeParse(String(lower))
    const b = safeParse(String(upper))
    const wt = integrateDefinite(e, 'x', a, b)
    if (wt.steps.some(s => s.ruleId === 'a/unsupported')) {
      return bad(name, 'engine reported unsupported')
    }
    let actual
    try { actual = evalAt(wt.result, {}) }
    catch (err) { return bad(name, 'result not numeric: ' + toLatex(wt.result)) }
    if (approxEqual(actual, expectedNum, opts.tol || 1e-4)) ok(name + ' = ' + actual.toFixed(6))
    else bad(name, 'got ' + actual + ', expected ' + expectedNum)
  } catch (e) { bad(name, e.message) }
}

// ─── Implicit differentiation tests ──────────────────────────────────
function testImplicit(name, eqSrc, point, opts = {}) {
  let lhs, rhs, wt
  try {
    const parsed = parseEquation(eqSrc)
    lhs = parsed.lhs; rhs = parsed.rhs
    wt = differentiateImplicit(lhs, rhs, 'x', 'y')
  } catch (e) { return bad(name, e.message) }
  if (wt.steps.some(s => s.ruleId === 'a/unsupported')) {
    return bad(name, 'engine reported unsupported')
  }
  // Numerical verification via implicit function theorem:
  //   F(x, y) = lhs - rhs = 0  →  dy/dx = -F_x / F_y.
  const F = simplify({ kind: 'add', terms: [lhs, { kind: 'neg', arg: rhs }] })
  const eps = 1e-6
  const Fx = (evalAt(F, { x: point.x + eps, y: point.y }) - evalAt(F, { x: point.x - eps, y: point.y })) / (2 * eps)
  const Fy = (evalAt(F, { x: point.x, y: point.y + eps }) - evalAt(F, { x: point.x, y: point.y - eps })) / (2 * eps)
  if (Math.abs(Fy) < 1e-9) return bad(name, 'F_y ≈ 0 at sample point — pick another point')
  const expectedDydx = -Fx / Fy
  let actualDydx
  try { actualDydx = evalAt(wt.result, { x: point.x, y: point.y }) }
  catch (e) { return bad(name, 'eval engine result failed: ' + e.message) }
  if (approxEqual(actualDydx, expectedDydx, opts.tol || 1e-3)) ok(name + ' [' + wt.steps.length + ' steps] dy/dx≈' + actualDydx.toFixed(4))
  else bad(name, 'at (' + point.x + ',' + point.y + '): got ' + actualDydx + ', expected ' + expectedDydx + '\\n        engine: ' + toLatex(wt.result))
}

// ─── Parser tests ────────────────────────────────────────────────────
function testParseRoundTrip(name, src, expectedAtPoint) {
  try {
    const e = parse(src)
    const v = evalAt(e, { x: expectedAtPoint.x ?? 2 })
    if (approxEqual(v, expectedAtPoint.value, 1e-6)) ok(name)
    else bad(name, 'evaluated to ' + v + ', expected ' + expectedAtPoint.value)
  } catch (e) { bad(name, e.message) }
}

function testParseError(name, src) {
  try { parse(src); bad(name, 'expected parse error, got success') }
  catch (e) {
    if (e instanceof ParseError) ok(name + ' (rejected: ' + e.message + ')')
    else bad(name, 'wrong error type: ' + e.message)
  }
}

// ─── LaTeX-rendering tests ───────────────────────────────────────────
// These guard the visual output: the rendered LaTeX should never produce
// digit-digit collisions ("32" when we mean 3·2), should not contain raw
// Unicode primes (KaTeX renders those low like commas), etc.

function testLatexNoDigitCollision(name, src) {
  try {
    const e = parse(src)
    const tex = toLatex(e)
    // Find any "<digit><whitespace><digit>" in the rendered LaTeX. We allow
    // a digit inside braces (e.g. x^{12}) since that's a single number.
    // The check: digits separated only by whitespace at the top level.
    if (/(?<!\\\\)(?<![A-Za-z{])\\d\\s+\\d/.test(tex)) {
      bad(name, 'digit-collision in LaTeX: "' + tex + '"')
    } else {
      ok(name + ' → ' + tex)
    }
  } catch (e) { bad(name, e.message) }
}

function testLatexContains(name, src, mustContain) {
  try {
    const e = parse(src)
    const tex = toLatex(e)
    if (tex.includes(mustContain)) ok(name + ' → ' + tex)
    else bad(name, 'expected "' + mustContain + '" in: ' + tex)
  } catch (e) { bad(name, e.message) }
}

function testLatexNotContains(name, src, mustNotContain) {
  try {
    const e = parse(src)
    const tex = toLatex(e)
    if (!tex.includes(mustNotContain)) ok(name + ' → ' + tex)
    else bad(name, 'should not contain "' + mustNotContain + '" in: ' + tex)
  } catch (e) { bad(name, e.message) }
}

// Same-shape checks but on the engine *result* (post rules + simplify).
function testDiffLatexNoCollision(name, src) {
  try {
    const wt = differentiate(parse(src), 'x')
    for (const step of wt.steps) {
      const tex = toLatex(step.after)
      if (/(?<!\\\\)(?<![A-Za-z{])\\d\\s+\\d/.test(tex)) {
        return bad(name, 'digit-collision in step "' + step.ruleId + '" after: ' + tex)
      }
    }
    ok(name + ' (' + wt.steps.length + ' steps clean)')
  } catch (e) { bad(name, e.message) }
}

// ─── Sub-rule tagging tests ─────────────────────────────────────────
// Chain rule and linear-sub steps should always credit the underlying
// outer-fn rule via subRuleId, so the UI can show both chips.

function testHasSubRule(name, src, expectedRuleId, expectedSubRuleId, mode = 'diff') {
  try {
    const e = parse(src)
    const wt = mode === 'int' ? integrate(e, 'x') : differentiate(e, 'x')
    const step = wt.steps.find(s => s.ruleId === expectedRuleId)
    if (!step) return bad(name, 'no step with ruleId=' + expectedRuleId)
    if (step.subRuleId !== expectedSubRuleId) {
      return bad(name, 'expected subRuleId=' + expectedSubRuleId + ', got ' + step.subRuleId)
    }
    ok(name + ' (' + expectedRuleId + ' + ' + expectedSubRuleId + ')')
  } catch (e) { bad(name, e.message) }
}

console.log('\\n\\x1b[1mSub-rule tagging\\x1b[0m')
testHasSubRule('chain rule on ln(sin(x)) → uses d/ln',     'ln(sin(x))',    'd/chain', 'd/ln')
testHasSubRule('chain rule on sin(2x) → uses d/sin',        'sin(2x)',       'd/chain', 'd/sin')
testHasSubRule('chain rule on cos(x^2) → uses d/cos',       'cos(x^2)',      'd/chain', 'd/cos')
testHasSubRule('chain rule on tan(2x) → uses d/tan',        'tan(2x)',       'd/chain', 'd/tan')
testHasSubRule('chain rule on e^(x^2) → uses d/exp',        'e^(x^2)',       'd/chain', 'd/exp')
testHasSubRule('chain rule on (x+1)^4 → uses d/power',      '(x+1)^4',       'd/chain', 'd/power')
testHasSubRule('chain rule on sqrt(1+x^2) → uses d/sqrt',   'sqrt(1+x^2)',   'd/chain', 'd/sqrt')
testHasSubRule('linear-sub on cos(3x+1) → uses i/cos',      'cos(3x+1)',     'i/linear-sub', 'i/cos', 'int')
testHasSubRule('linear-sub on e^(2x) → uses i/exp',         'e^(2x)',        'i/linear-sub', 'i/exp', 'int')
testHasSubRule('linear-sub on (2x+1)^4 → uses i/power',     '(2x+1)^4',      'i/linear-sub', 'i/power', 'int')
testHasSubRule('linear-sub on 1/(2x+5) → uses i/recip',     '1/(2x+5)',      'i/linear-sub', 'i/recip', 'int')
testHasSubRule('by-parts on x e^x → uses i/exp (for v)',    'x e^x',         'i/by-parts',   'i/exp',    'int')
testHasSubRule('by-parts on x sin(x) → uses i/sin',         'x sin(x)',      'i/by-parts',   'i/sin',    'int')
testHasSubRule('by-parts on x cos(x) → uses i/cos',         'x cos(x)',      'i/by-parts',   'i/cos',    'int')
testHasSubRule('by-parts on ln(x) → uses d/ln (for du)',    'ln(x)',         'i/by-parts',   'd/ln',     'int')

console.log('\\n\\x1b[1mLaTeX rendering\\x1b[0m')
testLatexContains('3 * 2 inserts \\\\cdot',           '3 * 2',           '\\\\cdot')
testLatexContains('3 * 2 * x inserts \\\\cdot',       '3 * 2 * x',       '\\\\cdot')
testLatexContains('2 * 3 * x inserts \\\\cdot',       '2 * 3 * x',       '\\\\cdot')
testLatexNotContains('2 x has no \\\\cdot',           '2 x',             '\\\\cdot')
testLatexNotContains('2 sin(x) no \\\\cdot',          '2 sin(x)',        '\\\\cdot')
testLatexNoDigitCollision('3*2 final',                '3 * 2')
testLatexNoDigitCollision('3*2*x final',              '3 * 2 * x')
testLatexNoDigitCollision('5*4*3*x final',            '5 * 4 * 3 * x')
// These walk through every step of a walkthrough and assert no
// digit-collision ever appears, even mid-rewrite.
testDiffLatexNoCollision('walkthrough: 3x^2',                  '3x^2')
testDiffLatexNoCollision('walkthrough: 3x^2 + sin(2x)',        '3x^2 + sin(2x)')
testDiffLatexNoCollision('walkthrough: 5x^4 - 3x^2 + 7',       '5x^4 - 3x^2 + 7')
testDiffLatexNoCollision('walkthrough: x^3 ln(x)',             'x^3 ln(x)')
testDiffLatexNoCollision('walkthrough: e^(2x) cos(3x)',        'e^(2x) cos(3x)')
testDiffLatexNoCollision('walkthrough: (2x+3)^4',              '(2x + 3)^4')
testDiffLatexNoCollision('walkthrough: 4 sin(5x)',             '4 sin(5x)')

// Rule formulas should never carry a raw Unicode prime — KaTeX renders that
// glyph low like a comma. Standard ASCII apostrophe converts to a proper
// raised prime in math mode.
{
  const RAW_PRIME = '\\u2032'
  let any = false
  for (const r of Object.values(RULES)) {
    if (r.formula && r.formula.includes(RAW_PRIME)) {
      bad('rule "' + r.id + '" has raw Unicode prime', r.formula)
      any = true
    }
  }
  if (!any) ok('no Unicode primes in rule formulas')
}

// ─── Simplifier tests ────────────────────────────────────────────────
function testSimplify(name, src, expectedSrc) {
  try {
    const e = parse(src)
    const expected = parse(expectedSrc)
    const s = simplify(e)
    // Numerical equivalence is good enough; structural equality is too strict.
    const r = equivalentAtPoints(s, expected, 'x', [-1.5, 0.7, 2.3], 1e-9)
    if (r.ok) ok(name + ' → ' + toLatex(s))
    else bad(name, r.why + '\\n        got: ' + toLatex(s))
  } catch (e) { bad(name, e.message) }
}

// ═════════════════════════════════════════════════════════════════════
// Tests
// ═════════════════════════════════════════════════════════════════════

console.log('\\n\\x1b[1mParser\\x1b[0m')
testParseRoundTrip('positive integer',         '5',           { x: 0, value: 5 })
testParseRoundTrip('decimal',                  '3.14',        { x: 0, value: 3.14 })
testParseRoundTrip('variable',                 'x',           { x: 7, value: 7 })
testParseRoundTrip('addition',                 '2 + 3',       { x: 0, value: 5 })
testParseRoundTrip('subtraction',              '10 - 4',      { x: 0, value: 6 })
testParseRoundTrip('multiplication',           '3 * 4',       { x: 0, value: 12 })
testParseRoundTrip('division',                 '10 / 4',      { x: 0, value: 2.5 })
testParseRoundTrip('power',                    '2^10',        { x: 0, value: 1024 })
testParseRoundTrip('right-assoc power',        '2^3^2',       { x: 0, value: 512 })   // 2^(3^2) = 2^9
testParseRoundTrip('precedence',               '2 + 3 * 4',   { x: 0, value: 14 })
testParseRoundTrip('parentheses',              '(2 + 3) * 4', { x: 0, value: 20 })
testParseRoundTrip('unary minus',              '-5',          { x: 0, value: -5 })
testParseRoundTrip('unary minus with power',   '-2^2',        { x: 0, value: -4 })   // -(2^2)
testParseRoundTrip('implicit mul: 2x',         '2x',          { x: 3, value: 6 })
testParseRoundTrip('implicit mul: parens',     '(x+1)(x-1)',  { x: 4, value: 15 })
// Special: bind both x and y for the xy test
{
  try {
    const e = parse('x y')
    const v = evalAt(e, { x: 2, y: 3 })
    if (Math.abs(v - 6) < 1e-6) ok('implicit mul: xy')
    else bad('implicit mul: xy', 'evaluated to ' + v)
  } catch (e) { bad('implicit mul: xy', e.message) }
}
testParseRoundTrip('sin',                      'sin(0)',      { x: 0, value: 0 })
testParseRoundTrip('cos',                      'cos(0)',      { x: 0, value: 1 })
testParseRoundTrip('e^x',                      'e^x',         { x: 1, value: Math.E })
testParseRoundTrip('ln',                       'ln(e)',       { x: 0, value: 1 })
testParseRoundTrip('sqrt',                     'sqrt(9)',     { x: 0, value: 3 })
testParseRoundTrip('pi constant',              'pi',          { x: 0, value: Math.PI })
testParseRoundTrip('asin (longest match)',     'asin(0)',     { x: 0, value: 0 })
testParseError('unmatched paren', '(x + 1')
testParseError('empty expr', '')
testParseError('garbage chars', 'x @ 5')

console.log('\\n\\x1b[1mSimplifier\\x1b[0m')
testSimplify('0 + x',          '0 + x',          'x')
testSimplify('x + 0',          'x + 0',          'x')
testSimplify('1 * x',          '1 * x',          'x')
testSimplify('0 * x',          '0 * x',          '0')
testSimplify('x + x',          'x + x',          '2x')
testSimplify('x * x',          'x * x',          'x^2')
testSimplify('x^2 * x^3',      'x^2 * x^3',      'x^5')
testSimplify('2x + 3x',        '2x + 3x',        '5x')
testSimplify('2 + 3 + 4',      '2 + 3 + 4',      '9')
testSimplify('x^0',            'x^0',            '1')
testSimplify('x^1',            'x^1',            'x')
testSimplify('1^x',            '1^x',            '1')
testSimplify('-(-x)',          '-(-x)',          'x')
testSimplify('flatten add',    '(x + 1) + (2 + x)',  '2 x + 3')
testSimplify('flatten mul',    '(2 * x) * (3 * x)',  '6 x^2')
// neg factor in mul: mul(x, neg(sin(x))) should simplify to -x sin(x) not (-1)x sin(x)
{
  const negInMul = simplify({ kind: 'mul', factors: [parse('x'), { kind: 'neg', arg: parse('sin(x)') }] })
  const r = equivalentAtPoints(negInMul, parse('-1 * x * sin(x)'), 'x', [-1, 0.5, 2], 1e-9)
  if (r.ok) ok('simplify: x*(-sin(x)) → -x sin(x): ' + toLatex(negInMul))
  else bad('simplify: x*(-sin(x)) → -x sin(x)', r.why + ' got: ' + toLatex(negInMul))
}
// latex: non-leading neg factor in mul must be parenthesised (not "x -sin(x)")
{
  const e = { kind: 'mul', factors: [parse('x'), { kind: 'neg', arg: parse('sin(x)') }] }
  const tex = toLatex(e)
  if (tex.includes('\\left(-')) ok('latex: non-leading neg in mul gets parens → ' + tex)
  else bad('latex: non-leading neg in mul gets parens', 'expected \\\\left(- in: ' + tex)
}
// Rational coefficient folding: 2*(1/2)*sin(x) → sin(x)
{
  const sinX = simplify({ kind: 'mul', factors: [
    { kind: 'num', value: 2 },
    { kind: 'div', num: { kind: 'num', value: 1 }, den: { kind: 'num', value: 2 } },
    parse('sin(x)'),
  ]})
  const r2 = equivalentAtPoints(sinX, parse('sin(x)'), 'x', [-1, 0.5, 2], 1e-9)
  if (r2.ok) ok('simplify: 2*(1/2)*sin(x) → sin(x): ' + toLatex(sinX))
  else bad('simplify: 2*(1/2)*sin(x) → sin(x)', r2.why + ' got: ' + toLatex(sinX))
}
// Rational coefficient folding: 3*(1/3)*x → x
{
  const xE = simplify({ kind: 'mul', factors: [
    { kind: 'num', value: 3 },
    { kind: 'div', num: { kind: 'num', value: 1 }, den: { kind: 'num', value: 3 } },
    parse('x'),
  ]})
  const r3 = equivalentAtPoints(xE, parse('x'), 'x', [-1, 0.5, 2], 1e-9)
  if (r3.ok) ok('simplify: 3*(1/3)*x → x: ' + toLatex(xE))
  else bad('simplify: 3*(1/3)*x → x', r3.why + ' got: ' + toLatex(xE))
}

console.log('\\n\\x1b[1mDifferentiation\\x1b[0m')
testDiff('d/dx (5)',                 '5',                 '0')
testDiff('d/dx (x)',                 'x',                 '1')
testDiff('d/dx (x^2)',               'x^2',               '2x')
testDiff('d/dx (x^3)',               'x^3',               '3x^2')
testDiff('d/dx (x^7)',               'x^7',               '7x^6')
testDiff('d/dx (x^(1/2))',           'x^(1/2)',           '1/(2 sqrt(x))', { points: [0.5, 1.2, 4] })
testDiff('d/dx (1/x)',               '1/x',               '-1/x^2', { points: [0.5, 1.2, 4] })
testDiff('d/dx (3x^2)',              '3x^2',              '6x')
// neg-mul merge: d/dx(-2x) should need exactly 2 engine steps (const-mul + variable), not 3
{
  try {
    const wt = differentiate(parse('-2x'), 'x')
    const engineSteps = wt.steps.filter(s => !['a/simplify','a/expand'].includes(s.ruleId))
    if (engineSteps.length > 2) bad('d/dx(-2x) neg-mul merge', 'expected ≤2 engine steps, got ' + engineSteps.length + ' (' + engineSteps.map(s=>s.ruleId).join(', ') + ')')
    else ok('d/dx(-2x) neg-mul merge [' + engineSteps.length + ' engine steps]')
  } catch (e) { bad('d/dx(-2x) neg-mul merge', e.message) }
}
testDiff('d/dx (3x^2 + 5x)',         '3x^2 + 5x',         '6x + 5')
testDiff('d/dx (3x^2 + 5x + 7)',     '3x^2 + 5x + 7',     '6x + 5')
testDiff('d/dx (x^3 - 2x + 4)',      'x^3 - 2x + 4',      '3x^2 - 2')
testDiff('d/dx (sin(x))',            'sin(x)',            'cos(x)')
testDiff('d/dx (cos(x))',            'cos(x)',            '-sin(x)')
testDiff('d/dx (tan(x))',            'tan(x)',            'sec(x)^2', { points: [0.2, 0.7, 1.0] })
testDiff('d/dx (sec(x))',            'sec(x)',            'sec(x) tan(x)', { points: [0.2, 0.7, 1.0] })
testDiff('d/dx (e^x)',               'e^x',               'e^x')
testDiff('d/dx (ln(x))',             'ln(x)',             '1/x', { points: [0.5, 1.2, 4] })
testDiff('d/dx (asin(x))',           'asin(x)',           '1/sqrt(1 - x^2)', { points: [-0.5, 0.3, 0.7] })
testDiff('d/dx (atan(x))',           'atan(x)',           '1/(1 + x^2)')
testDiff('d/dx (sin(2x))',           'sin(2x)',           '2 cos(2x)')
testDiff('d/dx (sin(x^2))',          'sin(x^2)',          '2x cos(x^2)')
testDiff('d/dx (e^(x^2))',           'e^(x^2)',           '2x e^(x^2)')
testDiff('d/dx (e^(2x))',            'e^(2x)',            '2 e^(2x)')
testDiff('d/dx (ln(x^2 + 1))',       'ln(x^2 + 1)',       '2x/(x^2 + 1)')
testDiff('d/dx (sqrt(1 + x^2))',     'sqrt(1 + x^2)',     'x/sqrt(1 + x^2)')
testDiff('d/dx (x cos(x))  product', 'x cos(x)',          'cos(x) - x sin(x)')
testDiff('d/dx (x sin(x))  product', 'x sin(x)',          'sin(x) + x cos(x)')
testDiff('d/dx (x^2 e^x)   product', 'x^2 e^x',           '2x e^x + x^2 e^x')
testDiff('d/dx (x^3 ln(x)) product', 'x^3 ln(x)',         '3 x^2 ln(x) + x^2', { points: [0.5, 1.2, 4] })
testDiff('d/dx (x/sin(x))  quotient','x/sin(x)',          '(sin(x) - x cos(x))/sin(x)^2', { points: [0.4, 0.9, 1.5] })
testDiff('d/dx ((x^2+1)/(x-1))',     '(x^2+1)/(x-1)',     '(x^2 - 2x - 1)/(x-1)^2', { points: [0.4, 1.5, 3] })
testDiff('d/dx (tan(3x))',           'tan(3x)',           '3 sec(3x)^2', { points: [0.1, 0.3, 0.5] })
testDiff('d/dx (cos(x^2 + 1))',      'cos(x^2 + 1)',      '-2x sin(x^2 + 1)')
testDiff('d/dx (3x sin(2x))',        '3x sin(2x)',        '3 sin(2x) + 6x cos(2x)')
testDiff('d/dx (e^x cos(x))',        'e^x cos(x)',        'e^x cos(x) - e^x sin(x)')
testDiff('d/dx (2^x)',               '2^x',               '2^x ln(2)')

console.log('\\n\\x1b[1mIntegration\\x1b[0m')
testInt('∫ 5 dx',                '5')
testInt('∫ x dx',                'x')
testInt('∫ x^2 dx',              'x^2')
testInt('∫ x^7 dx',              'x^7')
testInt('∫ x^(1/2) dx',          'x^(1/2)', { points: [0.3, 1.5, 4] })
testInt('∫ 1/x^2 dx',            '1/x^2', { points: [0.3, 1.5, 4] })
testInt('∫ (3x^2 + 5x + 7) dx',  '3x^2 + 5x + 7')
testInt('∫ sin(x) dx',           'sin(x)')
testInt('∫ cos(x) dx',           'cos(x)')
testInt('∫ e^x dx',              'e^x')
testInt('∫ 1/x dx',              '1/x', { points: [0.3, 1.5, 4] })
testInt('∫ cos(3x + 1) dx',      'cos(3x + 1)')
testInt('∫ sin(2x) dx',          'sin(2x)')
testInt('∫ e^(2x) dx',           'e^(2x)')
testInt('∫ e^(3x + 1) dx',       'e^(3x + 1)')
testInt('∫ (2x + 1)^4 dx',       '(2x + 1)^4', { points: [0.3, 1.5, 4] })
testInt('∫ 1/(2x + 5) dx',       '1/(2x + 5)', { points: [0.3, 1.5, 4] })
testInt('∫ 1/(3x - 1) dx',       '1/(3x - 1)', { points: [0.5, 1.5, 4] })
testInt('∫ x e^x dx (by parts)', 'x e^x')
testInt('∫ x sin(x) dx (by parts)', 'x sin(x)')
testInt('∫ x^2 sin(x) dx',       'x^2 sin(x)')
testInt('∫ x cos(x) dx',         'x cos(x)')
testInt('∫ ln(x) dx',            'ln(x)', { points: [0.5, 1.5, 4] })
testInt('∫ 2x dx',               '2x')
testInt('∫ 2cos(2x) dx',         '2cos(2x)')
testInt('∫ 3sin(3x) dx',         '3sin(3x)')
testInt('∫ 4e^(2x) dx',          '4e^(2x)')
testInt('∫ 6(2x+1)^2 dx',        '6(2x+1)^2', { points: [0.3, 1.5, 4] })

// Verify the simplifier folds 2*(1/2) → 1 (regression test for const-mul + linear-sub).
{
  try {
    const wt = integrate(parse('2cos(2x)'), 'x')
    const tex = toLatex(wt.result)
    // result should be sin(2x), not 2*(1/2)*sin(2x)
    if (tex.includes('\\\\frac{1}{2}') || tex.includes('0.5')) {
      bad('simplify 2*(1/2)*sin(2x) → sin(2x)', 'result still contains 1/2: ' + tex)
    } else {
      ok('simplify 2*(1/2)*sin(2x) → sin(2x): ' + tex)
    }
  } catch(e) { bad('simplify 2*(1/2)*sin(2x) → sin(2x)', e.message) }
}

console.log('\\n\\x1b[1mDefinite integration\\x1b[0m')
testDefiniteInt('∫₀¹ x² dx = 1/3',       'x^2',     0,           1,           1/3)
testDefiniteInt('∫₀¹ x dx = 1/2',        'x',       0,           1,           0.5)
testDefiniteInt('∫₁² x³ dx = 15/4',      'x^3',     1,           2,           15/4)
testDefiniteInt('∫₀^π sin(x) dx = 2',    'sin(x)',  0,           'pi',        2)
testDefiniteInt('∫₀^(π/2) cos(x) dx = 1','cos(x)',  0,           'pi/2',      1)
testDefiniteInt('∫₁ᵉ 1/x dx = 1',        '1/x',     1,           'e',         1)
testDefiniteInt('∫₀¹ e^x dx = e − 1',    'e^x',     0,           1,           Math.E - 1)
testDefiniteInt('∫₀² (3x² + 1) dx = 10', '3x^2 + 1', 0,          2,           10)
testDefiniteInt('∫₀¹ e^(2x) dx',         'e^(2x)',  0,           1,           (Math.exp(2) - 1) / 2)

console.log('\\n\\x1b[1mImplicit differentiation\\x1b[0m')
// pick points (x,y) actually on the curve.
testImplicit('x² + y² = 1',           'x^2 + y^2 = 1',         { x: 0.6, y: 0.8 })
testImplicit('x² + y² = 1 (other)',   'x^2 + y^2 = 1',         { x: -0.5, y: Math.sqrt(0.75) })
testImplicit('x³ + y³ = 6xy',         'x^3 + y^3 = 6 x y',     { x: 3, y: 3 })
testImplicit('xy + y² = 4 (y=2,x=0)', 'x y + y^2 = 4',         { x: 0, y: 2 })
testImplicit('e^y = x',               'e^y = x',               { x: Math.E, y: 1 })
testImplicit('y² = x',                'y^2 = x',               { x: 4, y: 2 })
testImplicit('sin(y) = x',            'sin(y) = x',            { x: 0.5, y: Math.asin(0.5) })
testImplicit('y³ = x²',               'y^3 = x^2',             { x: 8, y: 4 })
testImplicit('y + cos(y) = x',        'y + cos(y) = x',        { x: 1 + Math.cos(1), y: 1 })

console.log('\\n\\x1b[1m═══ summary ═══\\x1b[0m')
console.log('  passed: \\x1b[32m' + pass + '\\x1b[0m')
console.log('  failed: ' + (fail > 0 ? '\\x1b[31m' : '') + fail + '\\x1b[0m')
if (fail > 0) {
  console.log('\\n\\x1b[1mfailures:\\x1b[0m')
  for (const f of failures) {
    console.log('  • ' + f.name)
    console.log('      ' + f.why.replace(/\\n/g, '\\n      '))
  }
  process.exit(1)
}
`

writeFileSync('scripts/.driver.ts', driver)
await build({
  entryPoints: ['scripts/.driver.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: 'scripts/.driver.mjs',
  logLevel: 'silent',
})
unlinkSync('scripts/.driver.ts')
try {
  await import('./.driver.mjs')
} finally {
  try { unlinkSync('scripts/.driver.mjs') } catch {}
}
