<script setup lang="ts">
import { onMounted, ref, watchEffect } from 'vue'
import katex from 'katex'

const props = withDefaults(defineProps<{
  tex: string
  display?: boolean
}>(), { display: false })

const el = ref<HTMLElement | null>(null)

function render() {
  if (!el.value) return
  try {
    katex.render(props.tex, el.value, {
      throwOnError: false,
      displayMode: props.display,
      output: 'html',
    })
  } catch {
    el.value.textContent = props.tex
  }
}

onMounted(render)
watchEffect(render)
</script>

<template>
  <span ref="el" :class="display ? 'mathtex display' : 'mathtex'" />
</template>

<style scoped>
.mathtex.display {
  display: block;
  text-align: center;
}
</style>
