<script setup lang="ts">
const props = defineProps<{ text: string }>()
const feedback = ref('')
let timer: ReturnType<typeof setTimeout> | undefined

async function copy() {
  try {
    await navigator.clipboard.writeText(props.text)
    feedback.value = '복사됨'
  } catch {
    feedback.value = '복사 실패 · 직접 선택해 복사하세요'
  }

  clearTimeout(timer)
  timer = setTimeout(() => { feedback.value = '' }, 3000)
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <button type="button" class="btn" aria-live="polite" @click="copy">{{ feedback || '복사' }}</button>
</template>
