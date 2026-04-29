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
}

export interface Walkthrough {
  input: Expr
  result: Expr
  steps: Step[]
}
