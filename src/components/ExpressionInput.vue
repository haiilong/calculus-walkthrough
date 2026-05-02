<script setup lang="ts">
import { computed } from 'vue'
import { parse, parseEquation, ParseError } from '../lib/calculus/parser'
import { toLatex } from '../lib/calculus/latex'
import MathTex from './MathTex.vue'

const props = defineProps<{
  modelValue: string
  label: string
  placeholder?: string
  equation?: boolean
  examples?: string[]
  recent?: string[]
}>()
const emit = defineEmits<{
  'update:modelValue': [value: string]
  'remove-recent': [value: string]
}>()

const parsed = computed(() => {
  const src = props.modelValue.trim()
  if (!src) return { ok: false as const, error: '' }
  try {
    if (props.equation) {
      const { lhs, rhs } = parseEquation(src)
      return {
        ok: true as const,
        latex: `${toLatex(lhs)} = ${toLatex(rhs)}`,
      }
    }
    return { ok: true as const, latex: toLatex(parse(src)) }
  } catch (e) {
    if (e instanceof ParseError) {
      return { ok: false as const, error: e.message }
    }
    return { ok: false as const, error: String(e) }
  }
})

function pickExample(ex: string) {
  emit('update:modelValue', ex)
}
function removeRecent(ex: string, e: MouseEvent) {
  e.stopPropagation()
  emit('remove-recent', ex)
}
</script>

<template>
  <div class="expr-input">
    <label class="label">{{ label }}</label>
    <input
      class="textbox"
      type="text"
      autocomplete="off"
      autocorrect="off"
      autocapitalize="off"
      spellcheck="false"
      :value="modelValue"
      :placeholder="placeholder"
      @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
    />
    <div class="preview">
      <span v-if="!modelValue.trim()" class="hint">preview appears here</span>
      <MathTex v-else-if="parsed.ok" :tex="parsed.latex" :display="true" />
      <span v-else class="error">{{ parsed.error || 'parse error' }}</span>
    </div>
    <div v-if="recent && recent.length" class="examples examples-recent">
      <span class="examples-label">recent:</span>
      <span v-for="ex in recent" :key="ex" class="recent-chip-wrap">
        <button
          class="example-chip recent-chip"
          type="button"
          @click="pickExample(ex)"
          :title="`Reload: ${ex}`"
        >{{ ex }}</button>
        <button
          class="recent-remove"
          type="button"
          @click="(e) => removeRecent(ex, e)"
          title="Remove from history"
          aria-label="Remove from history"
        >×</button>
      </span>
    </div>
    <div v-if="examples && examples.length" class="examples">
      <span class="examples-label">try:</span>
      <button
        v-for="ex in examples"
        :key="ex"
        class="example-chip"
        type="button"
        @click="pickExample(ex)"
      >{{ ex }}</button>
    </div>
  </div>
</template>

<style scoped>
.expr-input {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.label {
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-muted);
  font-weight: 600;
}
.textbox {
  width: 100%;
  padding: 10px 14px;
  font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, monospace;
  font-size: 16px;
  background: var(--input-bg);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 6px;
  outline: none;
  box-sizing: border-box;
}
.textbox:focus {
  border-color: var(--accent);
}
.preview {
  min-height: 56px;
  padding: 12px 14px;
  background: var(--panel-bg);
  border: 1px dashed var(--border);
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.hint {
  color: var(--text-dim);
  font-style: italic;
  font-size: 14px;
}
.error {
  color: var(--error);
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 13px;
}
.examples {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.examples-label {
  font-size: 12px;
  color: var(--text-dim);
}
.example-chip {
  padding: 3px 8px;
  background: var(--chip-bg);
  border: 1px solid var(--border-soft);
  border-radius: 4px;
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 11px;
  color: var(--text-dim);
  cursor: pointer;
  transition: color 0.12s, border-color 0.12s, background-color 0.12s;
}
.example-chip:hover {
  background: var(--chip-bg-hover);
  border-color: var(--accent);
  color: var(--text);
}

.examples-recent { margin-bottom: -2px; }
.recent-chip-wrap {
  display: inline-flex;
  align-items: stretch;
  border-radius: 4px;
  overflow: hidden;
  border: 1px solid var(--border-soft);
}
.recent-chip-wrap:hover { border-color: var(--accent); }
.recent-chip-wrap .recent-chip {
  border: none;
  border-radius: 0;
  border-right: 1px solid var(--border-soft);
}
.recent-chip-wrap:hover .recent-chip { border-right-color: var(--accent); }
.recent-remove {
  padding: 0 6px;
  background: var(--chip-bg);
  border: none;
  color: var(--text-muted);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  transition: color 0.12s, background-color 0.12s;
}
.recent-remove:hover {
  background: var(--chip-bg-hover);
  color: var(--error);
}
</style>
