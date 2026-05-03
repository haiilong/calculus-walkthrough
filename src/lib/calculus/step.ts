import type { Expr } from './ast'

// One transformation in a walkthrough.
//
// before/after are full expression snapshots so the UI can show the whole
// state at every stage (no merging, no diffing in the renderer).
//
// detail is an optional plain-English line that names the *specific* numbers
// used in this step ("with n = 3, brought 3 down and reduced exponent to 2"),
// distinct from the general rule description in rules.ts.

export interface Step {
  ruleId: string
  before: Expr
  after: Expr
  detail?: string
  // Optional secondary rule that the primary rule "uses". For chain rule, this
  // is the standard derivative of the outer function (e.g. d/du ln u = 1/u).
  // For linear substitution, it's the antiderivative of the outer function
  // before the 1/a adjustment. The UI shows this as a paired chip so the
  // student sees both the structural rule and the library derivative it
  // invokes.
  subRuleId?: string
  // The specific sub-expression that was rewritten by this step (e.g. the
  // derivOp or intOp node that fired). Used by the UI to soft-highlight what
  // changed within the larger expression.
  focusBefore?: Expr
  focusAfter?: Expr
  // Path from the root of `after` down to the highlighted sub-expression,
  // encoded as child indices (add/mul → index into terms/factors; neg/fn/
  // derivOp/intOp → 0; div → 0=num 1=den; pow → 0=base 1=exp).
  // Preferred over focusAfter because it survives duplicate literals.
  focusAfterPath?: number[]
}

export interface Walkthrough {
  input: Expr
  result: Expr
  steps: Step[]
}
