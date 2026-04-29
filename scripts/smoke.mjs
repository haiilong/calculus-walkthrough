// Quick smoke test: imports the calculus engines via Vite's SSR-style
// transpile by leveraging the dev server. Simpler approach: build a tiny
// node-runnable bundle with esbuild on the fly.
import { build } from 'esbuild'
import { writeFileSync, readFileSync, unlinkSync } from 'fs'

const driver = `
import { parse, parseEquation } from './src/lib/calculus/parser.ts'
import { differentiate } from './src/lib/calculus/differentiate.ts'
import { integrate, integrateDefinite } from './src/lib/calculus/integrate.ts'
import { differentiateImplicit } from './src/lib/calculus/implicit.ts'
import { toLatex } from './src/lib/calculus/latex.ts'

function show(label, w) {
  console.log('=== ' + label + ' ===')
  console.log('  steps:', w.steps.length)
  w.steps.forEach((s, i) => {
    console.log('   ' + (i+1) + '. [' + s.ruleId + ']')
    console.log('       before: ' + toLatex(s.before))
    console.log('       after:  ' + toLatex(s.after))
  })
  if (w.result) console.log('  result: ' + toLatex(w.result))
  console.log('')
}

show('d/dx (3x^2 + sin(2x))', differentiate(parse('3x^2 + sin(2x)'), 'x'))
show('d/dx (x^3 ln(x))', differentiate(parse('x^3 ln(x)'), 'x'))
show('d/dx (x^2 + 1)/(x - 1)', differentiate(parse('(x^2 + 1)/(x - 1)'), 'x'))
show('d/dx e^(x^2)', differentiate(parse('e^(x^2)'), 'x'))
show('integral cos(3x+1)', integrate(parse('cos(3x + 1)'), 'x'))
show('integral x e^x', integrate(parse('x e^x'), 'x'))
show('integral x^2 sin(x)', integrate(parse('x^2 sin(x)'), 'x'))
show('integral 1/(2x+5)', integrate(parse('1/(2x + 5)'), 'x'))
show('definite int 0..1 of x^2', integrateDefinite(parse('x^2'), 'x', parse('0'), parse('1')))
const eq = parseEquation('x^2 + y^2 = 1')
show('implicit x^2 + y^2 = 1', differentiateImplicit(eq.lhs, eq.rhs, 'x', 'y'))
const eq2 = parseEquation('x y + y^2 = 4')
show('implicit x y + y^2 = 4', differentiateImplicit(eq2.lhs, eq2.rhs, 'x', 'y'))
`
writeFileSync('smoke-driver.ts', driver)
await build({
  entryPoints: ['smoke-driver.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: '.smoke-out.mjs',
  logLevel: 'silent',
})
unlinkSync('smoke-driver.ts')
await import('./.smoke-out.mjs')
unlinkSync('.smoke-out.mjs')
