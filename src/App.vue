<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { parse, parseEquation, ParseError } from './lib/calculus/parser'
import { differentiate } from './lib/calculus/differentiate'
import { integrate, integrateDefinite } from './lib/calculus/integrate'
import { differentiateImplicit } from './lib/calculus/implicit'
import { toLatex } from './lib/calculus/latex'
import type { Walkthrough } from './lib/calculus/step'
import type { ImplicitWalkthrough } from './lib/calculus/implicit'
import { readHash, writeHash, loadHistory, pushHistory, saveHistory } from './lib/permalink'
import type { Tab } from './lib/permalink'

import ExpressionInput from './components/ExpressionInput.vue'
import StepCard from './components/StepCard.vue'
import RulesSidebar from './components/RulesSidebar.vue'
import RulesReference from './components/RulesReference.vue'
import MathTex from './components/MathTex.vue'
import ThemeToggle from './components/ThemeToggle.vue'

const tab = ref<Tab>('diff')

// Handler for "Try it" buttons in the rules reference.
function runExampleFromRules(payload: { mode: 'diff' | 'int' | 'implicit'; input: string; lower?: string; upper?: string }) {
  if (payload.mode === 'diff') {
    diffInput.value = payload.input
    tab.value = 'diff'
  } else if (payload.mode === 'int') {
    intInput.value = payload.input
    if (payload.lower !== undefined && payload.upper !== undefined) {
      intDefinite.value = true
      intLower.value = payload.lower
      intUpper.value = payload.upper
    } else {
      intDefinite.value = false
    }
    tab.value = 'int'
  } else {
    implInput.value = payload.input
    tab.value = 'implicit'
  }
  // Scroll to top so the user sees the loaded input + result.
  if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' })
}

// ─── Differentiate tab ────────────────────────────────────────────────
const diffInput = ref('3x^2 + sin(2x)')
const diffExamples = [
  '3x^2 + sin(2x)',
  'x^3 ln(x)',
  '(x^2 + 1)/(x - 1)',
  'e^(x^2)',
  'sqrt(1 + x^2)',
  'tan(3x)',
]

// ─── Integrate tab ────────────────────────────────────────────────────
const intInput = ref('cos(3x + 1)')
const intExamples = [
  'x^3',
  'cos(3x + 1)',
  '1/(2x + 5)',
  'x e^x',
  'x^2 sin(x)',
  'ln(x)',
]
const intDefinite = ref(false)
const intLower = ref('0')
const intUpper = ref('1')

// ─── Implicit tab ─────────────────────────────────────────────────────
const implInput = ref('x^2 + y^2 = 1')
const implExamples = [
  'x^2 + y^2 = 1',
  'x y + y^2 = 4',
  'sin(x y) = x',
  'x^3 + y^3 = 6 x y',
]

// ─── Computed walkthroughs ────────────────────────────────────────────
interface Outcome {
  ok: boolean
  walkthrough?: Walkthrough | ImplicitWalkthrough
  error?: string
}

const diffOutcome = computed<Outcome>(() => {
  const src = diffInput.value.trim()
  if (!src) return { ok: false, error: 'enter an expression above' }
  try {
    const e = parse(src)
    return { ok: true, walkthrough: differentiate(e, 'x') }
  } catch (e) {
    return { ok: false, error: e instanceof ParseError ? e.message : String(e) }
  }
})

const intOutcome = computed<Outcome>(() => {
  const src = intInput.value.trim()
  if (!src) return { ok: false, error: 'enter an expression above' }
  try {
    const e = parse(src)
    if (intDefinite.value) {
      const a = parse(intLower.value || '0')
      const b = parse(intUpper.value || '1')
      return { ok: true, walkthrough: integrateDefinite(e, 'x', a, b) }
    }
    return { ok: true, walkthrough: integrate(e, 'x') }
  } catch (e) {
    return { ok: false, error: e instanceof ParseError ? e.message : String(e) }
  }
})

const implOutcome = computed<Outcome>(() => {
  const src = implInput.value.trim()
  if (!src) return { ok: false, error: 'enter an equation above' }
  try {
    const { lhs, rhs } = parseEquation(src)
    return { ok: true, walkthrough: differentiateImplicit(lhs, rhs, 'x', 'y') }
  } catch (e) {
    return { ok: false, error: e instanceof ParseError ? e.message : String(e) }
  }
})

const activeOutcome = computed(() =>
  tab.value === 'diff' ? diffOutcome.value
  : tab.value === 'int' ? intOutcome.value
  : implOutcome.value
)

const usedRuleIds = computed(() => {
  const set = new Set<string>()
  const wt = activeOutcome.value.walkthrough
  if (wt) for (const s of wt.steps) {
    set.add(s.ruleId)
    if (s.subRuleId) set.add(s.subRuleId)
  }
  return set
})

const resultLatex = computed(() => {
  const wt = activeOutcome.value.walkthrough
  if (!wt) return ''
  if (tab.value === 'implicit') {
    const iw = wt as ImplicitWalkthrough
    return `\\frac{dy}{dx} = ${toLatex(iw.result)}`
  }
  if (tab.value === 'int' && !intDefinite.value) {
    return `${toLatex((wt as Walkthrough).result)} + C`
  }
  return toLatex((wt as Walkthrough).result)
})

const headerExpression = computed(() => {
  const wt = activeOutcome.value.walkthrough
  if (!wt) return ''
  if (tab.value === 'diff') {
    return `\\frac{d}{dx}\\!\\left(${toLatex((wt as Walkthrough).input)}\\right)`
  }
  if (tab.value === 'int') {
    const w = wt as Walkthrough
    if (intDefinite.value) {
      return `\\int_{${intLower.value || '0'}}^{${intUpper.value || '1'}} ${toLatex(w.input)}\\,dx`
    }
    return `\\int ${toLatex(w.input)}\\,dx`
  }
  const iw = wt as ImplicitWalkthrough
  return `${toLatex(iw.lhs)} = ${toLatex(iw.rhs)}`
})

const sidebarCategory = computed<'diff' | 'int' | 'implicit'>(() =>
  tab.value === 'int' ? 'int' : tab.value === 'implicit' ? 'implicit' : 'diff',
)

// ─── Permalink (URL hash) ─────────────────────────────────────────────
// Restore tab + input from the hash on mount so bookmarks and shared links
// land on the right state.
onMounted(() => {
  const restored = readHash()
  if (!restored) return
  if (restored.tab) tab.value = restored.tab
  if (restored.diffInput !== undefined) diffInput.value = restored.diffInput
  if (restored.intInput !== undefined) intInput.value = restored.intInput
  if (restored.intDefinite !== undefined) intDefinite.value = restored.intDefinite
  if (restored.intLower !== undefined) intLower.value = restored.intLower
  if (restored.intUpper !== undefined) intUpper.value = restored.intUpper
  if (restored.implInput !== undefined) implInput.value = restored.implInput
})

// Keep the hash in sync as the user types or switches tabs. This persists
// state across reload and lets her bookmark or share a specific question.
watch(
  [tab, diffInput, intInput, intDefinite, intLower, intUpper, implInput],
  () => writeHash({
    tab: tab.value,
    diffInput: diffInput.value,
    intInput: intInput.value,
    intDefinite: intDefinite.value,
    intLower: intLower.value,
    intUpper: intUpper.value,
    implInput: implInput.value,
  }),
  { deep: false },
)

// ─── Recent history (localStorage) ────────────────────────────────────
const diffHistory = ref<string[]>(loadHistory('diff'))
const intHistory  = ref<string[]>(loadHistory('int'))
const implHistory = ref<string[]>(loadHistory('implicit'))

// Add the *current* input to history when it produced a successful walkthrough.
// We debounce by waiting until the input has been stable for a moment via the
// watcher firing only when the outcome is OK.
function rememberSuccess(t: Exclude<Tab, 'rules'>, input: string) {
  const trimmed = input.trim()
  if (!trimmed) return
  const next = pushHistory(t, trimmed)
  if (t === 'diff') diffHistory.value = next
  else if (t === 'int') intHistory.value = next
  else implHistory.value = next
}

// Debounce: only push to history after the input has been stable for 1.2s
// AND it parsed successfully. Using a per-tab timer.
const histTimers: Record<Exclude<Tab, 'rules'>, number | null> = {
  diff: null, int: null, implicit: null,
}
function scheduleRemember(t: Exclude<Tab, 'rules'>, input: string, ok: boolean) {
  const w = window as unknown as { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout }
  if (histTimers[t] !== null) w.clearTimeout(histTimers[t]!)
  if (!ok) return
  histTimers[t] = w.setTimeout(() => rememberSuccess(t, input), 1200)
}
watch([diffInput, () => diffOutcome.value.ok], ([s, ok]) => scheduleRemember('diff', s, ok))
watch([intInput,  () => intOutcome.value.ok],  ([s, ok]) => scheduleRemember('int',  s, ok))
watch([implInput, () => implOutcome.value.ok], ([s, ok]) => scheduleRemember('implicit', s, ok))

// ─── Copy permalink ───────────────────────────────────────────────────
const copyState = ref<'idle' | 'copied'>('idle')
async function copyPermalink() {
  if (typeof window === 'undefined') return
  try {
    await navigator.clipboard.writeText(window.location.href)
    copyState.value = 'copied'
    window.setTimeout(() => (copyState.value = 'idle'), 1500)
  } catch {
    // Clipboard may not be available — silently ignore.
  }
}
</script>

<template>
  <div class="app">
    <header class="app-header">
      <div class="brand">
        <h1>Calculus Walkthrough</h1>
        <p class="subtitle">Type an expression. See every rule that gets applied, and how the numbers change.</p>
      </div>
      <div class="header-controls">
        <nav class="tabs">
          <button :class="{ active: tab === 'diff' }" @click="tab = 'diff'">Differentiate</button>
          <button :class="{ active: tab === 'int' }" @click="tab = 'int'">Integrate</button>
          <button :class="{ active: tab === 'implicit' }" @click="tab = 'implicit'">Implicit</button>
          <button :class="{ active: tab === 'rules' }" @click="tab = 'rules'">Rules</button>
        </nav>
        <ThemeToggle />
      </div>
    </header>

    <div class="layout" :class="{ 'layout-wide': tab === 'rules' }">
      <main class="main">
        <!-- Rules reference tab -->
        <RulesReference
          v-if="tab === 'rules'"
          @try-it="runExampleFromRules"
        />

        <!-- Input panel -->
        <section v-else class="panel">
          <ExpressionInput
            v-if="tab === 'diff'"
            v-model="diffInput"
            label="Expression to differentiate"
            placeholder="e.g. 3x^2 + sin(2x)"
            :examples="diffExamples"
            :recent="diffHistory"
            @remove-recent="(s) => { diffHistory = diffHistory.filter(x => x !== s); saveHistory('diff', diffHistory) }"
          />
          <template v-else-if="tab === 'int'">
            <ExpressionInput
              v-model="intInput"
              label="Expression to integrate"
              placeholder="e.g. cos(3x + 1)"
              :examples="intExamples"
              :recent="intHistory"
              @remove-recent="(s) => { intHistory = intHistory.filter(x => x !== s); saveHistory('int', intHistory) }"
            />
            <div class="definite-row">
              <label class="checkbox">
                <input type="checkbox" v-model="intDefinite" />
                <span>Definite integral</span>
              </label>
              <template v-if="intDefinite">
                <label class="limit">
                  <span>Lower</span>
                  <input v-model="intLower" type="text" />
                </label>
                <label class="limit">
                  <span>Upper</span>
                  <input v-model="intUpper" type="text" />
                </label>
              </template>
            </div>
          </template>
          <ExpressionInput
            v-else
            v-model="implInput"
            label="Equation in x and y"
            placeholder="e.g. x^2 + y^2 = 1"
            :equation="true"
            :examples="implExamples"
            :recent="implHistory"
            @remove-recent="(s) => { implHistory = implHistory.filter(x => x !== s); saveHistory('implicit', implHistory) }"
          />
        </section>

        <!-- Result + walkthrough panel -->
        <section v-if="tab !== 'rules' && activeOutcome.ok && activeOutcome.walkthrough" class="panel result-panel">
          <div class="result-flow">
            <div class="result-question">
              <span class="micro-label">Question</span>
              <MathTex :tex="headerExpression" :display="true" />
            </div>
            <div class="result-answer">
              <span class="micro-label answer-label">Answer</span>
              <MathTex :tex="resultLatex" :display="true" />
            </div>
          </div>

          <div class="walkthrough-bar">
            <h2 class="walkthrough-title">
              Walkthrough
              <span class="step-count">{{ activeOutcome.walkthrough.steps.length }} step<template v-if="activeOutcome.walkthrough.steps.length !== 1">s</template></span>
            </h2>
            <button
              class="copy-link"
              type="button"
              @click="copyPermalink"
              :title="copyState === 'copied' ? 'Copied to clipboard' : 'Copy a shareable link to this question'"
            >
              <svg v-if="copyState === 'idle'" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                <path d="M9 4h7l4 4v9a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z" stroke="currentColor" stroke-width="1.6" fill="none"/>
                <path d="M14 4v4h4" stroke="currentColor" stroke-width="1.6" fill="none"/>
                <path d="M3 10v9a3 3 0 0 0 3 3h7" stroke="currentColor" stroke-width="1.6" fill="none" opacity="0.55"/>
              </svg>
              <svg v-else viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                <path d="M5 12l5 5L20 7" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              <span>{{ copyState === 'copied' ? 'Copied' : 'Copy link' }}</span>
            </button>
          </div>

          <div v-if="activeOutcome.walkthrough.steps.length === 0" class="no-steps">
            No transformation needed — the expression is already in its simplest form.
          </div>
          <div v-else class="steps">
            <StepCard
              v-for="(step, i) in activeOutcome.walkthrough.steps"
              :key="i"
              :step="step"
              :index="i"
            />
          </div>
        </section>
        <section v-else-if="tab !== 'rules' && !activeOutcome.ok" class="panel error-panel">
          <span class="error-icon">!</span>
          <div>
            <div class="error-title">Cannot parse</div>
            <div class="error-text">{{ activeOutcome.error }}</div>
          </div>
        </section>
      </main>

      <RulesSidebar
        v-if="tab !== 'rules'"
        class="sidebar"
        :category="sidebarCategory"
        :used-rule-ids="usedRuleIds"
      />
    </div>

    <footer class="app-footer">
      <span>O / A-level scope · supports polynomials, trig, exp, log, products, quotients, chain rule, by parts, linear u-sub.</span>
      <span class="syntax-hint">
        Syntax: <code>x^2</code>, <code>sin(2x)</code>, <code>e^x</code>, <code>ln(x)</code>, <code>sqrt(x)</code>, <code>pi</code>. Implicit multiplication OK (<code>2x</code>, <code>x sin(x)</code>).
      </span>
    </footer>
  </div>
</template>

<style scoped>
.app {
  max-width: 1400px;
  margin: 0 auto;
  padding: 24px 24px 64px;
}
.app-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
  margin-bottom: 24px;
  border-bottom: 1px solid var(--border);
  padding-bottom: 16px;
}
.brand h1 {
  margin: 0;
  font-size: 24px;
  font-weight: 700;
  letter-spacing: -0.015em;
}
.subtitle {
  margin: 4px 0 0;
  color: var(--text-dim);
  font-size: 13px;
}
.header-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.tabs {
  display: flex;
  gap: 2px;
  background: var(--panel-bg);
  padding: 3px;
  border-radius: 8px;
  border: 1px solid var(--border);
}
.tabs button {
  padding: 8px 14px;
  background: transparent;
  border: none;
  color: var(--text-dim);
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.01em;
  border-radius: 5px;
  cursor: pointer;
}
.tabs button:hover { color: var(--text); }
.tabs button.active {
  background: var(--accent-soft);
  color: var(--accent);
}

.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  gap: 24px;
  align-items: flex-start;
}
.layout.layout-wide {
  grid-template-columns: minmax(0, 1fr);
}

.main {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}

.panel {
  background: var(--panel-bg);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 20px;
}

.definite-row {
  display: flex;
  align-items: flex-end;
  gap: 16px;
  margin-top: 12px;
  flex-wrap: wrap;
}
.checkbox {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--text-dim);
  cursor: pointer;
}
.limit {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--text-dim);
}
.limit input {
  padding: 6px 8px;
  background: var(--input-bg);
  border: 1px solid var(--border);
  border-radius: 4px;
  color: var(--text);
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 13px;
  width: 80px;
}

.result-panel { display: flex; flex-direction: column; gap: 24px; }
.result-flow {
  display: grid;
  grid-template-columns: 1fr 1.15fr;
  gap: 16px;
  align-items: stretch;
}
.result-question, .result-answer {
  border-radius: 8px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.result-question {
  background: var(--bg);
  border: 1px solid var(--border-soft);
}
.result-answer {
  background: var(--accent-soft);
  border: 1px solid var(--cat-diff-border);
  position: relative;
}
.result-answer::before {
  content: '';
  position: absolute;
  left: -8px;
  top: 50%;
  transform: translateY(-50%);
  width: 0;
  height: 0;
  border-top: 8px solid transparent;
  border-bottom: 8px solid transparent;
  border-right: 8px solid var(--cat-diff-border);
  display: none;
}
.micro-label {
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-muted);
  font-weight: 600;
}
.answer-label { color: var(--accent); }
.result-answer .katex-display { font-size: 1.1em; }

.walkthrough-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.walkthrough-title {
  margin: 0;
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-dim);
  font-weight: 600;
  display: flex;
  align-items: baseline;
  gap: 12px;
}
.copy-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  background: transparent;
  color: var(--text-dim);
  border: 1px solid var(--border);
  border-radius: 5px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: color 0.12s, border-color 0.12s, background-color 0.12s;
}
.copy-link:hover {
  color: var(--accent);
  border-color: var(--accent);
  background: var(--accent-soft);
}
.copy-link svg { display: block; }
.step-count {
  font-size: 12px;
  color: var(--text-muted);
  text-transform: none;
  letter-spacing: 0;
  font-weight: 400;
}
.steps { display: flex; flex-direction: column; gap: 8px; }
.no-steps {
  background: var(--bg);
  border: 1px dashed var(--border);
  border-radius: 6px;
  padding: 16px;
  text-align: center;
  color: var(--text-dim);
  font-size: 14px;
}

.error-panel {
  display: flex;
  align-items: center;
  gap: 14px;
  border-color: var(--error);
}
.error-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  background: rgba(248, 113, 113, 0.15);
  color: var(--error);
  border-radius: 50%;
  font-weight: 700;
  font-size: 18px;
  flex-shrink: 0;
}
.error-title {
  font-weight: 600;
  margin-bottom: 2px;
  color: var(--error);
}
.error-text {
  font-size: 13px;
  color: var(--text-dim);
  font-family: 'JetBrains Mono', ui-monospace, monospace;
}

.app-footer {
  margin-top: 32px;
  padding-top: 16px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--text-muted);
}
.syntax-hint code {
  background: var(--chip-bg);
  padding: 1px 6px;
  border-radius: 3px;
  font-size: 11px;
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  margin: 0 1px;
  color: var(--text-dim);
}

@media (max-width: 1000px) {
  .layout {
    grid-template-columns: 1fr;
  }
  .result-header {
    grid-template-columns: 1fr;
  }
}
</style>
