<script setup lang="ts">
import { issueCsv, type SpatialCheck } from '#shared/spatial-quality'

const props = defineProps<{ name: string; check: SpatialCheck }>()
const total = computed(() => props.check.rows.length + props.check.issues.length)

function download() {
  const link = document.createElement('a')
  const blob = new Blob([issueCsv(props.check.issues)], { type: 'text/csv;charset=utf-8' })

  link.href = URL.createObjectURL(blob)
  link.download = props.name.replace(/\.[^.]+$/, '') + '-오류.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
</script>

<template>
  <section class="quality" :aria-label="name + ' 품질 검사'" :class="{ warn: check.issues.length }">
    <div class="summary">
      <strong>좌표·도형 검사</strong>
      <span>전체 {{ total.toLocaleString('ko-KR') }}건 · 정상 {{ check.rows.length.toLocaleString('ko-KR') }}건 · 오류 {{ check.issues.length.toLocaleString('ko-KR') }}건</span>
    </div>
    <template v-if="check.issues.length">
      <p v-for="item in check.issues.slice(0, 3)" :key="item.row">{{ item.row }}{{ /\.(csv|xlsx)$/i.test(name) ? '행' : '번째 객체' }} · {{ item.reason }}</p>
      <button class="btn" type="button" :aria-label="name + ' 오류 목록 CSV 받기'" @click="download">오류 목록 CSV 받기</button>
    </template>
  </section>
</template>

<style scoped>
.quality { padding: 12px 14px; border-radius: var(--r-control); background: #edf7f2; color: #155d44; font-size: var(--fs-0); overflow-wrap: anywhere; }
.summary { display: flex; flex-wrap: wrap; gap: 4px 12px; justify-content: space-between; }
.warn { background: #fff6e6; color: #784509; }
p { margin: 6px 0; }
.btn { margin-top: 6px; background: white; min-height: 38px; }
</style>
