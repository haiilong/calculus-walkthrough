<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'

type Theme = 'light' | 'dark'
const STORAGE_KEY = 'calc-walkthrough-theme'

function detectInitial(): Theme {
  if (typeof window === 'undefined') return 'dark'
  const saved = localStorage.getItem(STORAGE_KEY) as Theme | null
  if (saved === 'light' || saved === 'dark') return saved
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

const theme = ref<Theme>(detectInitial())

function apply(t: Theme) {
  document.documentElement.setAttribute('data-theme', t)
  localStorage.setItem(STORAGE_KEY, t)
}

onMounted(() => apply(theme.value))
watch(theme, apply)

function setTheme(t: Theme) { theme.value = t }
</script>

<template>
  <div class="theme-toggle" role="radiogroup" aria-label="Theme">
    <button
      class="opt"
      :class="{ active: theme === 'light' }"
      role="radio"
      :aria-checked="theme === 'light'"
      type="button"
      @click="setTheme('light')"
      title="Light mode"
    >
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <circle cx="12" cy="12" r="4.5" fill="currentColor" />
        <g stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
          <line x1="12" y1="2" x2="12" y2="4.5" />
          <line x1="12" y1="19.5" x2="12" y2="22" />
          <line x1="2" y1="12" x2="4.5" y2="12" />
          <line x1="19.5" y1="12" x2="22" y2="12" />
          <line x1="4.93" y1="4.93" x2="6.7" y2="6.7" />
          <line x1="17.3" y1="17.3" x2="19.07" y2="19.07" />
          <line x1="4.93" y1="19.07" x2="6.7" y2="17.3" />
          <line x1="17.3" y1="6.7" x2="19.07" y2="4.93" />
        </g>
      </svg>
      <span>Light</span>
    </button>
    <button
      class="opt"
      :class="{ active: theme === 'dark' }"
      role="radio"
      :aria-checked="theme === 'dark'"
      type="button"
      @click="setTheme('dark')"
      title="Dark mode"
    >
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <path d="M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z" fill="currentColor" />
      </svg>
      <span>Dark</span>
    </button>
  </div>
</template>

<style scoped>
.theme-toggle {
  display: inline-flex;
  background: var(--input-bg);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 3px;
  gap: 2px;
}
.opt {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border: none;
  background: transparent;
  color: var(--text-dim);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
  border-radius: 999px;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}
.opt:hover { color: var(--text); }
.opt.active {
  background: var(--bg-elev);
  color: var(--accent);
  box-shadow: var(--shadow-sm);
}
.opt svg { display: block; }
</style>
