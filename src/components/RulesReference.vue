<script setup lang="ts">
import { computed } from 'vue'
import { RULES } from '../lib/calculus/rules'
import type { RuleMeta } from '../lib/calculus/rules'
import { parse, parseEquation } from '../lib/calculus/parser'
import { differentiate } from '../lib/calculus/differentiate'
import { integrate, integrateDefinite } from '../lib/calculus/integrate'
import { differentiateImplicit } from '../lib/calculus/implicit'
import { toLatex } from '../lib/calculus/latex'
import MathTex from './MathTex.vue'

const emit = defineEmits<{
  'try-it': [{ mode: 'diff' | 'int' | 'implicit'; input: string; lower?: string; upper?: string }]
}>()

interface Section {
  key: 'diff' | 'int' | 'implicit' | 'algebra'
  title: string
  blurb: string
  rules: RuleMeta[]
}

const sections = computed<Section[]>(() => [
  {
    key: 'diff',
    title: 'Differentiation',
    blurb: 'Rules for finding rates of change. The chain rule, product rule, and standard derivatives are everything you need for the syllabus.',
    rules: Object.values(RULES).filter(r => r.category === 'diff'),
  },
  {
    key: 'int',
    title: 'Integration',
    blurb: 'Antiderivatives and how to compute them. Linear substitution covers most "function of (ax+b)" cases; by parts handles products like x·sin(x).',
    rules: Object.values(RULES).filter(r => r.category === 'int'),
  },
  {
    key: 'implicit',
    title: 'Implicit differentiation',
    blurb: 'When y is defined by an equation rather than y = f(x). Differentiate both sides treating y as a function of x, then solve for dy/dx.',
    rules: Object.values(RULES).filter(r => r.category === 'implicit'),
  },
  {
    key: 'algebra',
    title: 'Cleanup',
    blurb: 'Bookkeeping steps the engine emits between rule applications.',
    rules: Object.values(RULES).filter(r => r.category === 'algebra'),
  },
])

interface Worked {
  inputTex: string
  resultTex: string
}

function workedFor(rule: RuleMeta): Worked | null {
  if (!rule.example) return null
  const ex = rule.example
  const mode = ex.mode ?? (rule.category === 'int' ? 'int' : rule.category === 'implicit' ? 'implicit' : 'diff')
  try {
    if (mode === 'implicit') {
      const { lhs, rhs } = parseEquation(ex.input)
      const wt = differentiateImplicit(lhs, rhs, 'x', 'y')
      return {
        inputTex: `${toLatex(lhs)} = ${toLatex(rhs)}`,
        resultTex: `\\frac{dy}{dx} = ${toLatex(wt.result)}`,
      }
    }
    if (mode === 'int') {
      const e = parse(ex.input)
      if (ex.lower !== undefined && ex.upper !== undefined) {
        const a = parse(ex.lower), b = parse(ex.upper)
        const wt = integrateDefinite(e, 'x', a, b)
        return {
          inputTex: `\\int_{${ex.lower}}^{${ex.upper}} ${toLatex(e)}\\,dx`,
          resultTex: toLatex(wt.result),
        }
      }
      const wt = integrate(e, 'x')
      return {
        inputTex: `\\int ${toLatex(e)}\\,dx`,
        resultTex: `${toLatex(wt.result)} + C`,
      }
    }
    // diff
    const e = parse(ex.input)
    const wt = differentiate(e, 'x')
    return {
      inputTex: `\\frac{d}{dx}\\!\\left(${toLatex(e)}\\right)`,
      resultTex: toLatex(wt.result),
    }
  } catch {
    return null
  }
}

function runExample(rule: RuleMeta) {
  if (!rule.example) return
  const mode = rule.example.mode ?? (rule.category === 'int' ? 'int' : rule.category === 'implicit' ? 'implicit' : 'diff')
  emit('try-it', {
    mode,
    input: rule.example.input,
    lower: rule.example.lower,
    upper: rule.example.upper,
  })
}

</script>

<template>
  <div class="rules-reference">
    <header class="ref-intro">
      <h2>The full rule book</h2>
      <p>
        Every rule the tutor uses, organised by topic. Each one shows the general
        form, a one-line explanation, and a worked example you can load straight
        into the calculator with a click.
      </p>
    </header>

    <section v-for="section in sections" :key="section.key" class="ref-section">
      <header class="section-head">
        <h3 :class="`heading-${section.key}`">{{ section.title }}</h3>
        <p class="section-blurb">{{ section.blurb }}</p>
      </header>
      <div class="rule-grid">
        <article
          v-for="rule in section.rules"
          :key="rule.id"
          class="ref-card"
        >
          <header class="ref-card-head">
            <span class="rule-name">{{ rule.name }}</span>
          </header>
          <div v-if="rule.formula" class="ref-formula">
            <MathTex :tex="rule.formula" :display="true" />
          </div>
          <p class="ref-plain">{{ rule.plain }}</p>
          <template v-if="workedFor(rule)">
            <div class="ref-example">
              <span class="ex-label">Worked example</span>
              <div class="ex-line">
                <span class="ex-side"><MathTex :tex="workedFor(rule)!.inputTex" /></span>
                <span class="ex-arrow">=</span>
                <span class="ex-side ex-result"><MathTex :tex="workedFor(rule)!.resultTex" /></span>
              </div>
            </div>
            <button class="try-btn" type="button" @click="runExample(rule)">
              Try it in the calculator
              <span class="arrow">→</span>
            </button>
          </template>
        </article>
      </div>
    </section>
  </div>
</template>

<style scoped>
.rules-reference {
  display: flex;
  flex-direction: column;
  gap: 32px;
}

.ref-intro {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ref-intro h2 {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.015em;
}
.ref-intro p {
  margin: 0;
  color: var(--text-dim);
  font-size: 14px;
  line-height: 1.55;
  max-width: 640px;
}

.ref-section {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.section-head { display: flex; flex-direction: column; gap: 4px; }
.section-head h3 {
  margin: 0;
  font-size: 13px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  font-weight: 700;
}
.heading-diff     { color: var(--cat-diff-fg); }
.heading-int      { color: var(--cat-int-fg); }
.heading-implicit { color: var(--cat-implicit-fg); }
.heading-algebra  { color: var(--cat-algebra-fg); }
.section-blurb {
  margin: 0;
  font-size: 13px;
  color: var(--text-dim);
  line-height: 1.55;
  max-width: 640px;
}

.rule-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 12px;
}

.ref-card {
  background: var(--panel-bg);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  transition: border-color 0.15s, transform 0.15s;
}
.ref-card:hover {
  border-color: var(--border);
  /* subtle lift only — don't translate so KaTeX stays sharp */
}

.ref-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.rule-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--text);
}
.ref-formula {
  background: var(--bg);
  border: 1px solid var(--border-soft);
  border-radius: 6px;
  padding: 10px 12px;
  font-size: 16px;
}

.ref-plain {
  margin: 0;
  font-size: 13px;
  color: var(--text-dim);
  line-height: 1.55;
}

.ref-example {
  background: var(--panel-bg-soft);
  border: 1px dashed var(--border);
  border-radius: 6px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.ex-label {
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-muted);
  font-weight: 600;
}
.ex-line {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 14px;
}
.ex-side { display: inline-flex; }
.ex-arrow { color: var(--text-muted); font-weight: 600; }
.ex-result { color: var(--accent); }

.try-btn {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  background: var(--accent-soft);
  color: var(--accent);
  border: 1px solid transparent;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.12s, border-color 0.12s;
}
.try-btn:hover {
  background: var(--accent);
  color: var(--bg);
}
.try-btn .arrow {
  transition: transform 0.12s;
}
.try-btn:hover .arrow { transform: translateX(2px); }
</style>
