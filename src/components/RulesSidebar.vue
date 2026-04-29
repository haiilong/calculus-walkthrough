<script setup lang="ts">
import { computed, ref } from 'vue'
import { RULES } from '../lib/calculus/rules'
import MathTex from './MathTex.vue'

const props = defineProps<{
  category: 'diff' | 'int' | 'implicit'
  usedRuleIds: Set<string>
}>()

const visibleRules = computed(() => {
  return Object.values(RULES).filter(r => {
    if (props.category === 'implicit') return r.category === 'diff' || r.category === 'implicit' || r.category === 'algebra'
    return r.category === props.category || r.category === 'algebra'
  })
})

const usedRules = computed(() =>
  visibleRules.value.filter(r => props.usedRuleIds.has(r.id)),
)

const showUsed = ref(true)
</script>

<template>
  <aside class="rules-sidebar">
    <div class="section">
      <button class="section-title section-toggle" @click="showUsed = !showUsed" type="button">
        <span>Rules used here</span>
        <span class="toggle-row">
          <span class="count">{{ usedRules.length }}</span>
          <span class="chevron" :class="{ open: showUsed }">▾</span>
        </span>
      </button>
      <template v-if="showUsed">
        <div v-if="usedRules.length === 0" class="empty-hint">
          Type an expression — the rules that fire will appear here.
        </div>
        <div v-else class="rules-list">
          <div v-for="rule in usedRules" :key="rule.id" class="rule-card used">
            <div class="rule-name">{{ rule.name }}</div>
            <div v-if="rule.formula" class="rule-formula"><MathTex :tex="rule.formula" /></div>
            <div v-if="rule.plain" class="rule-plain">{{ rule.plain }}</div>
          </div>
        </div>
      </template>
    </div>

    <p class="reference-hint">
      Looking for the full rule book? Visit the
      <strong>Rules</strong> tab.
    </p>
  </aside>
</template>

<style scoped>
.rules-sidebar {
  display: flex;
  flex-direction: column;
  gap: 24px;
  position: sticky;
  top: 16px;
  max-height: calc(100vh - 32px);
  overflow-y: auto;
  padding-right: 12px;
  scrollbar-width: thin;
  scrollbar-color: var(--border) transparent;
}
.rules-sidebar::-webkit-scrollbar { width: 8px; }
.rules-sidebar::-webkit-scrollbar-track { background: transparent; }
.rules-sidebar::-webkit-scrollbar-thumb {
  background: var(--border);
  border-radius: 999px;
}
.rules-sidebar::-webkit-scrollbar-thumb:hover { background: var(--text-muted); }

.section { display: flex; flex-direction: column; gap: 12px; }

.section-title {
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-dim);
  font-weight: 600;
}
.section-toggle {
  background: transparent;
  border: none;
  padding: 0;
  cursor: pointer;
  color: var(--text-dim);
  font-family: inherit;
  font-size: inherit;
  letter-spacing: inherit;
  text-transform: inherit;
  font-weight: inherit;
  width: 100%;
}
.section-toggle:hover { color: var(--text); }
.toggle-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 18px;
  padding: 0 6px;
  background: var(--chip-bg);
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  border-radius: 999px;
  letter-spacing: 0;
  text-transform: none;
}
.chevron {
  display: inline-block;
  font-size: 10px;
  transition: transform 0.15s;
  color: var(--text-muted);
}
.chevron.open { transform: rotate(180deg); }

.empty-hint {
  font-size: 12px;
  color: var(--text-muted);
  background: var(--panel-bg-soft);
  border: 1px dashed var(--border);
  border-radius: 6px;
  padding: 12px;
  line-height: 1.5;
  font-style: italic;
}

.rules-list { display: flex; flex-direction: column; gap: 8px; }

.rule-card {
  background: var(--panel-bg);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 10px 12px;
}
.rule-card.used {
  border-color: var(--accent);
  background: var(--accent-soft);
}
.rule-card .rule-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
  margin-bottom: 6px;
}
.rule-card .rule-formula {
  font-size: 13px;
  background: var(--bg);
  padding: 6px 8px;
  border-radius: 4px;
  margin-bottom: 6px;
  text-align: center;
}
.rule-card .rule-plain {
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-dim);
}

.reference-hint {
  margin: 0;
  padding: 12px;
  background: var(--panel-bg-soft);
  border: 1px solid var(--border-soft);
  border-radius: 6px;
  font-size: 12px;
  color: var(--text-dim);
  line-height: 1.5;
}
.reference-hint strong { color: var(--accent); font-weight: 600; }
</style>
