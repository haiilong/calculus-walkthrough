import { build } from 'esbuild'
import { writeFileSync, unlinkSync } from 'fs'
const driver = `
import { parseEquation } from '../src/lib/calculus/parser.ts'
import { differentiate } from '../src/lib/calculus/differentiate.ts'
import { differentiateImplicit } from '../src/lib/calculus/implicit.ts'
import { simplify } from '../src/lib/calculus/simplify.ts'
import { toLatex } from '../src/lib/calculus/latex.ts'

const { lhs, rhs } = parseEquation('x^3 + y^3 = 6 x y')
console.log('LHS:', toLatex(lhs))
console.log('RHS:', toLatex(rhs))

const wt = differentiateImplicit(lhs, rhs, 'x', 'y')
console.log('\\nResult:', toLatex(wt.result))
console.log('\\nSteps:')
wt.steps.forEach((s, i) => {
  console.log('  ' + (i+1) + '. [' + s.ruleId + ']')
  console.log('     before: ' + toLatex(s.before))
  console.log('     after:  ' + toLatex(s.after))
  if (s.detail) console.log('     detail: ' + s.detail)
})
`
writeFileSync('scripts/.debug.ts', driver)
await build({ entryPoints: ['scripts/.debug.ts'], bundle: true, platform: 'node', format: 'esm', outfile: 'scripts/.debug.mjs', logLevel: 'silent' })
unlinkSync('scripts/.debug.ts')
try { await import('./.debug.mjs') } finally { try { unlinkSync('scripts/.debug.mjs') } catch {} }
