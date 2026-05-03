<script setup lang="ts">
import { computed } from 'vue'
import type { Step } from '../lib/calculus/step'
import { eq as astEq } from '../lib/calculus/ast'
import { RULES } from '../lib/calculus/rules'
import { toLatex } from '../lib/calculus/latex'
import MathTex from './MathTex.vue'

const props = defineProps<{
  step: Step
  index: number
}>()

const meta = computed(() => RULES[props.step.ruleId] ?? {
  id: props.step.ruleId,
  name: props.step.ruleId,
  formula: '',
  plain: '',
  category: 'algebra' as const,
})
const subMeta = computed(() => props.step.subRuleId ? RULES[props.step.subRuleId] ?? null : null)

const beforeTex = computed(() => toLatex(props.step.before))
const afterTex = computed(() => toLatex(props.step.after))
const categoryClass = computed(() => `cat-${meta.value.category}`)
const subCategoryClass = computed(() => subMeta.value ? `cat-${subMeta.value.category}` : '')

// Focus highlight: show the specific sub-expression that changed, but only
// when it differs from the full before/after (otherwise redundant).
const focusTex = computed(() => {
  const { focusBefore, focusAfter } = props.step
  if (!focusBefore || !focusAfter) return null
  if (astEq(focusBefore, props.step.before) && astEq(focusAfter, props.step.after)) return null
  return { before: toLatex(focusBefore), after: toLatex(focusAfter) }
})
</script>

<template>
  <article class="step-card">
    <header class="step-head">
      <span class="step-num">{{ index + 1 }}</span>
      <span class="rule-chip" :class="categoryClass">{{ meta.name }}</span>
      <template v-if="subMeta">
        <span class="chip-sep" aria-hidden="true">+</span>
        <span class="rule-chip rule-chip-sub" :class="subCategoryClass">{{ subMeta.name }}</span>
      </template>
      <span v-if="meta.formula" class="rule-formula">
        <MathTex :tex="meta.formula" />
      </span>
    </header>

    <p v-if="meta.plain" class="rule-plain">{{ meta.plain }}</p>
    <div v-if="subMeta && subMeta.formula" class="sub-rule-line">
      <span class="sub-rule-label">uses</span>
      <MathTex :tex="subMeta.formula" />
    </div>

    <div v-if="focusTex" class="focus-highlight">
      <MathTex :tex="focusTex.before" />
      <span class="focus-arrow" aria-hidden="true">→</span>
      <MathTex :tex="focusTex.after" />
    </div>

    <div class="transform">
      <div class="state state-before">
        <MathTex :tex="beforeTex" :display="true" />
      </div>
      <div class="arrow" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="18" height="18">
          <path d="M12 4v14m0 0l-5-5m5 5l5-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
        </svg>
      </div>
      <div class="state state-after">
        <MathTex :tex="afterTex" :display="true" />
      </div>
    </div>

    <p v-if="step.detail" class="step-detail">{{ step.detail }}</p>
  </article>
</template>

<style scoped>
.step-card {
  background: var(--panel-bg);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.step-head {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.step-num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  height: 24px;
  padding: 0 8px;
  background: var(--chip-bg);
  color: var(--text-dim);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  border-radius: 999px;
  flex-shrink: 0;
}
.rule-chip {
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.01em;
  flex-shrink: 0;
}
.rule-chip.cat-diff     { background: var(--cat-diff-bg);     color: var(--cat-diff-fg);     border: 1px solid var(--cat-diff-border); }
.rule-chip.cat-int      { background: var(--cat-int-bg);      color: var(--cat-int-fg);      border: 1px solid var(--cat-int-border); }
.rule-chip.cat-implicit { background: var(--cat-implicit-bg); color: var(--cat-implicit-fg); border: 1px solid var(--cat-implicit-border); }
.rule-chip.cat-algebra  { background: var(--cat-algebra-bg);  color: var(--cat-algebra-fg);  border: 1px solid var(--cat-algebra-border); }

.rule-formula {
  font-size: 14px;
  color: var(--text-dim);
  flex: 1;
  min-width: 0;
}
.chip-sep {
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 400;
  user-select: none;
}
.rule-chip-sub {
  /* visual differentiation: outlined rather than filled */
  background: transparent !important;
}
.sub-rule-line {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  background: var(--panel-bg-soft);
  border: 1px solid var(--border-soft);
  border-radius: 6px;
  padding: 8px 12px;
}
.sub-rule-label {
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  font-weight: 600;
  color: var(--text-muted);
  flex-shrink: 0;
}
.rule-plain {
  margin: 0;
  font-size: 13px;
  color: var(--text-dim);
  line-height: 1.5;
}

.transform {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  margin-top: 4px;
}
.state {
  width: 100%;
  background: var(--bg);
  border-radius: 8px;
  padding: 16px;
  border: 1px solid var(--border-soft);
  font-size: 18px;
}
.state-after {
  border-color: rgba(74, 222, 128, 0.35);
  background: var(--ok-soft);
}
:root[data-theme='light'] .state-after {
  border-color: rgba(22, 163, 74, 0.30);
}
.arrow {
  color: var(--text-muted);
  display: flex;
  align-items: center;
  justify-content: center;
  height: 20px;
}

.focus-highlight {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  background: var(--accent-soft);
  border: 1px solid rgba(96, 165, 250, 0.25);
  border-radius: 6px;
  font-size: 15px;
  flex-wrap: wrap;
}
:root[data-theme='light'] .focus-highlight {
  border-color: rgba(37, 99, 235, 0.20);
}
.focus-arrow {
  color: var(--text-muted);
  font-size: 13px;
  flex-shrink: 0;
}

.step-detail {
  margin: 0;
  font-size: 12px;
  color: var(--text-dim);
  padding: 8px 12px;
  background: var(--panel-bg-soft);
  border-radius: 6px;
  line-height: 1.5;
}
</style>
