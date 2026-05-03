// Rule registry. Each entry has:
//   id        – stable identifier used by the engines and the UI
//   name      – short label shown on the step card
//   formula   – LaTeX of the general form (the rule itself, not the example)
//   plain     – plain-English explanation aimed at a 16 year old learner
//   example   – an input the engine can run to demonstrate the rule
//
// Engines emit step.ruleId; the UI looks up the metadata here to render the
// rule chip. Keep the language calm and concrete, no jargon stack-up.

export interface RuleMeta {
  id: string
  name: string
  formula: string
  plain: string
  category: 'diff' | 'int' | 'algebra' | 'implicit'
  example?: {
    input: string                       // expression for diff/int, equation for implicit
    mode?: 'diff' | 'int' | 'implicit'  // defaults to category if 'diff'/'int'/'implicit'
    lower?: string                      // optional definite-integral lower limit
    upper?: string                      // optional definite-integral upper limit
  }
}

export const RULES: Record<string, RuleMeta> = {
  // ─── differentiation ──────────────────────────────────────────────────
  'd/constant': {
    id: 'd/constant', category: 'diff',
    name: 'Constant rule',
    formula: '\\frac{d}{dx}(c) = 0',
    plain: 'A constant doesn’t change as x changes, so its rate of change is zero.',
    example: { input: '7' },
  },
  'd/variable': {
    id: 'd/variable', category: 'diff',
    name: 'Identity rule',
    formula: '\\frac{d}{dx}(x) = 1',
    plain: 'x grows at a steady rate of 1 with itself.',
    example: { input: 'x' },
  },
  'd/power': {
    id: 'd/power', category: 'diff',
    name: 'Power rule',
    formula: '\\frac{d}{dx}\\bigl(x^{n}\\bigr) = n\\,x^{n-1}',
    plain: 'Bring the exponent down as a multiplier, then subtract 1 from the exponent.',
    example: { input: 'x^4' },
  },
  'd/sum': {
    id: 'd/sum', category: 'diff',
    name: 'Sum rule',
    formula: "\\frac{d}{dx}\\bigl(f + g\\bigr) = f' + g'",
    plain: 'Differentiate each piece of the sum independently and add the results.',
    example: { input: '3x^2 + 5x + 2' },
  },
  'd/const-mul': {
    id: 'd/const-mul', category: 'diff',
    name: 'Constant multiple',
    formula: "\\frac{d}{dx}\\bigl(c\\,f\\bigr) = c\\,f'",
    plain: 'A constant factor passes through differentiation untouched.',
    example: { input: '7 x^3' },
  },
  'd/product': {
    id: 'd/product', category: 'diff',
    name: 'Product rule',
    formula: "\\frac{d}{dx}\\bigl(u\\,v\\bigr) = u' v + u\\,v'",
    plain: 'Differentiate the first times the second, plus the first times the differentiated second.',
    example: { input: 'x sin(x)' },
  },
  'd/quotient': {
    id: 'd/quotient', category: 'diff',
    name: 'Quotient rule',
    formula: "\\frac{d}{dx}\\!\\left(\\frac{u}{v}\\right) = \\frac{u' v - u\\,v'}{v^{2}}",
    plain: '"Low d-high minus high d-low, over the square of what’s below."',
    example: { input: '(x^2 + 1)/(x - 1)' },
  },
  'd/chain': {
    id: 'd/chain', category: 'diff',
    name: 'Chain rule',
    formula: "\\frac{d}{dx}\\bigl(f(g(x))\\bigr) = f'(g(x))\\cdot g'(x)",
    plain: 'Differentiate the outer function (leaving the inner alone), then multiply by the derivative of the inner.',
    example: { input: 'sin(2x)' },
  },
  'd/sin':   { id: 'd/sin',   category: 'diff', name: 'Derivative of sin', formula: '\\frac{d}{dx}\\sin x = \\cos x', plain: 'sin differentiates to cos.', example: { input: 'sin(x)' } },
  'd/cos':   { id: 'd/cos',   category: 'diff', name: 'Derivative of cos', formula: '\\frac{d}{dx}\\cos x = -\\sin x', plain: 'cos differentiates to -sin (note the sign flip).', example: { input: 'cos(x)' } },
  'd/tan':   { id: 'd/tan',   category: 'diff', name: 'Derivative of tan', formula: '\\frac{d}{dx}\\tan x = \\sec^{2} x', plain: 'tan differentiates to sec².', example: { input: 'tan(x)' } },
  'd/sec':   { id: 'd/sec',   category: 'diff', name: 'Derivative of sec', formula: '\\frac{d}{dx}\\sec x = \\sec x\\,\\tan x', plain: 'sec differentiates to sec⋅tan.', example: { input: 'sec(x)' } },
  'd/csc':   { id: 'd/csc',   category: 'diff', name: 'Derivative of csc', formula: '\\frac{d}{dx}\\csc x = -\\csc x\\,\\cot x', plain: 'csc differentiates to -csc⋅cot.', example: { input: 'csc(x)' } },
  'd/cot':   { id: 'd/cot',   category: 'diff', name: 'Derivative of cot', formula: '\\frac{d}{dx}\\cot x = -\\csc^{2} x', plain: 'cot differentiates to -csc².', example: { input: 'cot(x)' } },
  'd/asin':  { id: 'd/asin',  category: 'diff', name: 'Derivative of arcsin', formula: '\\frac{d}{dx}\\arcsin x = \\frac{1}{\\sqrt{1 - x^{2}}}', plain: 'Standard inverse-trig derivative.', example: { input: 'asin(x)' } },
  'd/acos':  { id: 'd/acos',  category: 'diff', name: 'Derivative of arccos', formula: '\\frac{d}{dx}\\arccos x = -\\frac{1}{\\sqrt{1 - x^{2}}}', plain: 'Standard inverse-trig derivative; note the minus.', example: { input: 'acos(x)' } },
  'd/atan':  { id: 'd/atan',  category: 'diff', name: 'Derivative of arctan', formula: '\\frac{d}{dx}\\arctan x = \\frac{1}{1 + x^{2}}', plain: 'Standard inverse-trig derivative.', example: { input: 'atan(x)' } },
  'd/exp':   { id: 'd/exp',   category: 'diff', name: 'Derivative of e^x',  formula: '\\frac{d}{dx}e^{x} = e^{x}', plain: 'e^x is its own derivative — the special case where the rate of change matches the value.', example: { input: 'e^x' } },
  'd/expb':  { id: 'd/expb',  category: 'diff', name: 'Derivative of a^x',  formula: '\\frac{d}{dx}\\bigl(a^{x}\\bigr) = a^{x}\\ln a', plain: 'For a constant base a, you keep a^x and multiply by ln(a).', example: { input: '2^x' } },
  'd/ln':    { id: 'd/ln',    category: 'diff', name: 'Derivative of ln',   formula: '\\frac{d}{dx}\\ln x = \\frac{1}{x}', plain: 'The natural log differentiates to the reciprocal of x.', example: { input: 'ln(x)' } },
  'd/log':   { id: 'd/log',   category: 'diff', name: 'Derivative of log_a', formula: '\\frac{d}{dx}\\log_{a} x = \\frac{1}{x \\ln a}', plain: 'For a different base, divide the natural-log result by ln(a).', example: { input: 'log(x)' } },
  'd/sqrt':  { id: 'd/sqrt',  category: 'diff', name: 'Derivative of √', formula: '\\frac{d}{dx}\\sqrt{x} = \\frac{1}{2\\sqrt{x}}', plain: 'Apply the power rule with n = 1/2 and tidy up.', example: { input: 'sqrt(x)' } },
  'd/abs':   { id: 'd/abs',   category: 'diff', name: 'Derivative of |x|', formula: '\\frac{d}{dx}|x| = \\frac{x}{|x|}', plain: 'Equals +1 for x > 0 and -1 for x < 0; undefined at 0.' },

  // ─── implicit ────────────────────────────────────────────────────────
  'i/dydx-tag': {
    id: 'i/dydx-tag', category: 'implicit',
    name: 'Treat y as y(x)',
    formula: "\\frac{d}{dx}\\bigl(f(y)\\bigr) = f'(y)\\,\\frac{dy}{dx}",
    plain: 'Because y depends on x, differentiating any function of y produces a chain-rule factor of dy/dx.',
    example: { input: 'x^2 + y^2 = 1', mode: 'implicit' },
  },
  'i/solve': {
    id: 'i/solve', category: 'implicit',
    name: 'Solve for dy/dx',
    formula: '\\text{Group all }\\tfrac{dy}{dx}\\text{ terms, then divide.}',
    plain: 'Move every term containing dy/dx to one side, the rest to the other, then factor and divide.',
    example: { input: 'x y + y^2 = 4', mode: 'implicit' },
  },

  // ─── integration ─────────────────────────────────────────────────────
  'i/power': {
    id: 'i/power', category: 'int',
    name: 'Power rule',
    formula: '\\int x^{n}\\,dx = \\frac{x^{n+1}}{n+1} + C\\;\\;(n \\neq -1)',
    plain: 'Add 1 to the exponent and divide by the new exponent. The +C captures any constant of integration.',
    example: { input: 'x^3' },
  },
  'i/recip': {
    id: 'i/recip', category: 'int',
    name: 'Integral of 1/x',
    formula: '\\int \\frac{1}{x}\\,dx = \\ln|x| + C',
    plain: 'The exception to the power rule — when n = -1 the antiderivative is ln|x|.',
    example: { input: '1/x' },
  },
  'i/sum': {
    id: 'i/sum', category: 'int',
    name: 'Sum rule',
    formula: '\\int (f + g)\\,dx = \\int f\\,dx + \\int g\\,dx',
    plain: 'Integrate each piece independently and add.',
    example: { input: 'x^2 + sin(x)' },
  },
  'i/const-mul': {
    id: 'i/const-mul', category: 'int',
    name: 'Constant multiple',
    formula: '\\int c\\,f\\,dx = c\\int f\\,dx',
    plain: 'Constants slide outside the integral.',
    example: { input: '5 x^2' },
  },
  'i/exp':  { id: 'i/exp',  category: 'int', name: 'Integral of e^x', formula: '\\int e^{x}\\,dx = e^{x} + C', plain: 'e^x is its own antiderivative.', example: { input: 'e^x' } },
  'i/sin':  { id: 'i/sin',  category: 'int', name: 'Integral of sin', formula: '\\int \\sin x\\,dx = -\\cos x + C', plain: 'Watch the minus sign.', example: { input: 'sin(x)' } },
  'i/cos':  { id: 'i/cos',  category: 'int', name: 'Integral of cos', formula: '\\int \\cos x\\,dx = \\sin x + C', plain: 'Direct antiderivative.', example: { input: 'cos(x)' } },
  'i/sec2': { id: 'i/sec2', category: 'int', name: 'Integral of sec²', formula: '\\int \\sec^{2} x\\,dx = \\tan x + C', plain: 'Reverse of d/dx tan.', example: { input: 'sec(x)^2' } },

  'i/linear-sub': {
    id: 'i/linear-sub', category: 'int',
    name: 'Linear substitution',
    formula: '\\int f(ax+b)\\,dx = \\tfrac{1}{a}F(ax+b) + C',
    plain: 'When the inner function is just ax + b, antidifferentiate the outer and divide by a.',
    example: { input: 'cos(3x + 1)' },
  },
  'i/u-sub': {
    id: 'i/u-sub', category: 'int',
    name: 'u-substitution',
    formula: "\\int f(g(x))\\,g'(x)\\,dx = F(g(x)) + C",
    plain: 'Spot an inner function whose derivative is also present — substitute u = g(x).',
  },
  'i/by-parts': {
    id: 'i/by-parts', category: 'int',
    name: 'Integration by parts',
    formula: '\\int u\\,dv = u\\,v - \\int v\\,du',
    plain: 'Pick u (something that simplifies when differentiated, by LIATE) and dv (the rest), then apply the formula.',
    example: { input: 'x e^x' },
  },
  'i/definite': {
    id: 'i/definite', category: 'int',
    name: 'Evaluate definite integral',
    formula: '\\int_{a}^{b} f(x)\\,dx = F(b) - F(a)',
    plain: 'Find the antiderivative, then substitute the upper and lower limits and subtract.',
    example: { input: 'x^2', lower: '0', upper: '1' },
  },

  // ─── algebra / cleanup ────────────────────────────────────────────────
  'a/simplify': {
    id: 'a/simplify', category: 'algebra',
    name: 'Simplify',
    formula: '',
    plain: 'Tidy the expression: combine like terms, fold constants, drop redundant 1’s and 0’s.',
  },
  'a/rewrite': {
    id: 'a/rewrite', category: 'algebra',
    name: 'Rewrite',
    formula: '',
    plain: 'Algebraic rewrite to put the expression in a form a rule expects (e.g. √x = x^{1/2}, 1/x = x^{-1}).',
  },
  'a/unsupported': {
    id: 'a/unsupported', category: 'algebra',
    name: 'Out of scope',
    formula: '',
    plain: 'No rule in this tutor handles this form. Try rewriting it by hand, or break it into smaller pieces.',
  },
  'a/expand': {
    id: 'a/expand', category: 'algebra',
    name: 'Further simplification',
    formula: '',
    plain: 'Expand brackets, distribute multiplication over addition, and combine all like terms.',
  },
}
